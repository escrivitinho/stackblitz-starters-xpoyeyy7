import type { Category } from "../categories-manager";
import type { Transaction } from "../transactions";
import { parseNubankCsv, type CardEntry } from "../cards-manager";
import { extractPdfItems, parseCaixaAppPdf, caixaPdfKey, type CaixaPdfResult } from "./caixa-pdf";
import { normalizeLoose } from "./text";

/**
 * Leitura de arquivos do banco (OFX de conta, PDF do extrato da Caixa, CSV da fatura Nubank) e separação do que é novo.
 * Usada pela varredura do Google Drive, pelo envio de arquivos na Central de Importações e pela caixa de entrada do Atalho.
 * Nada aqui altera o estado: as funções devolvem o que deve entrar, e quem chama aplica.
 */

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** O que a importação precisa saber do estado atual do MONEO. */
export type ImportData = {
  transactions: Transaction[];
  pendingTransactions: Transaction[];
  dismissedImportKeys: string[];
  accounts: Array<{ id: number; name: string }>;
  categories: Category[];
  cardEntries: CardEntry[];
};

/** Chave estável de um lançamento de extrato. Usada para não importar de novo nem ressuscitar o que foi descartado. */
export function ofxImportKey(accountId: number, fitid: string) { return "ofx:" + accountId + "|" + fitid; }

/**
 * A Caixa manda como identificador (FITID) só a hora da transação, que se repete entre dias,
 * e usa 000000 para todos os lançamentos automáticos (juros, correção, tarifas, abono).
 * O identificador passa a juntar data, número, valor e a ordem de repetição no arquivo.
 */
export function caixaImportId(date: string, fitid: string, amountCents: number, occurrence: number) {
  return date.replace(/-/g, "") + "-" + fitid + "-" + amountCents + "-" + occurrence;
}
/** Lançamentos da Caixa importados antes da mudança guardam só o número de 6 dígitos. */
export const isLegacyCaixaId = (externalId: string | undefined) => Boolean(externalId && /^\d{6}$/.test(externalId));

export type ImportSummary = {
  dryRun: boolean;
  years: string[];
  missingFolders: string[];
  files: Array<{ id: string; name: string; path: string; modifiedTime?: string }>;
  ofxNew: number;
  ofxExisting: number;
  ofxPending: number;
  ofxDismissed: number;
  emptyFiles: string[];
  cardNew: number;
  cardExisting: number;
  problems: string[];
  /** Nomes dos arquivos enviados à mão (vazio na varredura do Drive). */
  sent?: string[];
  /** Resultado de cada arquivo enviado à mão, na mesma ordem de `sent`. */
  perFile?: string[];
};

export const emptySummary = (dryRun = false): ImportSummary => ({ dryRun, years: [], missingFolders: [], files: [], ofxNew: 0, ofxExisting: 0, ofxPending: 0, ofxDismissed: 0, emptyFiles: [], cardNew: 0, cardExisting: 0, problems: [] });

/** Bancos brasileiros gravam OFX e CSV ora em UTF-8, ora em Windows-1252. */
export function decodeText(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** Código do banco (BANKID) no OFX para o nome da conta no MONEO. */
const OFX_BANK_CODES: Record<number, string> = { 104: "CAIXA", 77: "INTER", 260: "NUBANK" };
export function ofxBankName(raw: string) {
  const code = raw.match(/<BANKID>\s*(\d+)/i)?.[1];
  return code ? OFX_BANK_CODES[Number(code)] : undefined;
}

type OfxEntry = { date: string; description: string; amount: number; fitid: string };
export function parseOfx(raw: string): OfxEntry[] {
  const entries: OfxEntry[] = [];
  const blocks = raw.match(/<STMTTRN\b[^>]*>[\s\S]*?(?:<\/STMTTRN>|(?=<STMTTRN\b)|$)/gi) || [];
  const field = (block: string, tag: string) => {
    const match = block.match(new RegExp("<" + tag + ">\\s*([^<\\r\\n]+)", "i"));
    return match?.[1]?.trim() || "";
  };
  for (const block of blocks) {
    const rawDate = field(block, "DTPOSTED");
    const rawAmount = field(block, "TRNAMT").replace(/\s/g, "");
    // Alguns OFX da Caixa usam ponto tanto para milhar quanto para decimal: 1.683.00.
    // Aceitar apenas formatos numéricos conhecidos, sem arredondar valores ambíguos.
    let normalizedAmount = rawAmount;
    if (/^[+-]?\d{1,3}(?:\.\d{3})+\.\d{2}$/.test(rawAmount)) normalizedAmount = rawAmount.replace(/\./g, "").replace(/(\d{2})$/, ".$1");
    else if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d{2}$/.test(rawAmount)) normalizedAmount = rawAmount.replace(/\./g, "").replace(",", ".");
    else if (/^[+-]?\d+,\d{1,2}$/.test(rawAmount)) normalizedAmount = rawAmount.replace(",", ".");
    const amount = /^[+-]?\d+(?:\.\d{1,2})?$/.test(normalizedAmount) ? Number(normalizedAmount) : NaN;
    const date = rawDate.slice(0, 8);
    if (!/^\d{8}$/.test(date) || !Number.isFinite(amount) || !rawAmount) continue;
    const description = field(block, "MEMO") || field(block, "NAME") || field(block, "TRNTYPE") || "Sem descrição";
    entries.push({ date: date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6, 8), description, amount, fitid: field(block, "FITID") });
  }
  return entries;
}

/** O que já existe no MONEO: lançamentos, pendências e itens descartados ou excluídos por você. */
export function buildKnown(data: ImportData) {
  const dismissed = new Set(data.dismissedImportKeys);
  const caixaAccountId = data.accounts.find((item) => item.name.toLocaleUpperCase("pt-BR") === "CAIXA")?.id;
  const knownIds = new Set<string>();
  const knownDetails = new Set<string>();
  // A descrição do PDF da Caixa traz "Tipo · Nome"; para comparar com o OFX vale só o tipo.
  const detailKey = (accountId: number, date: string, type: string, cents: number, description: string) => [accountId, date, type, cents, normalizeLoose(description.split(" · ")[0])].join("|");
  for (const item of [...data.transactions, ...data.pendingTransactions]) {
    if (item.importHash) knownIds.add(item.importHash);
    // Lançamentos convertidos em transferência mantêm o identificador do banco: não podem voltar como novos.
    if (item.type === "transfer") {
      if (item.externalId) { knownIds.add(ofxImportKey(item.fromAccountId, item.externalId)); knownIds.add(ofxImportKey(item.toAccountId, item.externalId)); }
      if (isLegacyCaixaId(item.externalId)) for (const side of [item.fromAccountId, item.toAccountId]) if (side === caixaAccountId) knownIds.add(ofxImportKey(side, caixaImportId(item.date, item.externalId!, item.amountCents, 1)));
      continue;
    }
    if (item.externalId) knownIds.add(ofxImportKey(item.accountId, item.externalId));
    if (item.accountId === caixaAccountId && isLegacyCaixaId(item.externalId)) knownIds.add(ofxImportKey(item.accountId, caixaImportId(item.date, item.externalId!, item.amountCents, 1)));
    knownDetails.add(detailKey(item.accountId, item.date, item.type, item.amountCents, item.description));
  }
  return { dismissed, caixaAccountId, knownIds, knownDetails, detailKey };
}

/** Lançamentos de um extrato em PDF da Caixa: sem identificador do banco, a chave é data, valor, descrição e ordem. */
export function stageCaixaPdf(parsed: CaixaPdfResult, accountId: number, known: ReturnType<typeof buildKnown>, categories: Category[], result: ImportSummary, staged: Transaction[], pending: Transaction[]) {
  const occurrences = new Map<string, number>();
  for (const entry of parsed.entries) {
    const type = entry.amountCents >= 0 ? "income" : "expense";
    const amountCents = Math.abs(entry.amountCents);
    const base = entry.date + "|" + entry.amountCents + "|" + normalizeLoose(entry.description);
    const occurrence = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, occurrence);
    const key = caixaPdfKey(accountId, entry, occurrence);
    if (known.dismissed.has(key)) { result.ofxDismissed++; continue; }
    if (known.knownIds.has(key)) { result.ofxExisting++; continue; }
    const details = known.detailKey(accountId, entry.date, type, amountCents, entry.description);
    const category = categories.find((item) => item.type === type && item.name === "Outros") || categories.find((item) => item.type === type);
    const draft: Transaction = {
      id: 0, date: entry.date, type, accountId, amountCents, description: entry.description,
      group: category?.name || "Outros", subcategory: category?.subcategories[0]?.name || "Outros",
      categoryId: category?.id, subcategoryId: category?.subcategories[0]?.id,
      source: "ofx", importHash: key,
    };
    // Igual a algo já lançado (por exemplo, vindo do OFX do mesmo mês): vai para Pendentes verificação.
    if (known.knownDetails.has(details)) { pending.push(draft); result.ofxPending++; }
    else { staged.push(draft); result.ofxNew++; }
    known.knownIds.add(key);
    known.knownDetails.add(details);
  }
}

/** Lançamentos de um OFX de conta. Lança erro se o arquivo não for OFX ou vier lido pela metade. */
export function stageOfx(raw: string, accountId: number, isCaixa: boolean, known: ReturnType<typeof buildKnown>, categories: Category[], result: ImportSummary, staged: Transaction[], pending: Transaction[], label: string) {
  const { dismissed, knownIds, knownDetails, detailKey } = known;
  const account = { id: accountId };
  const fallbackCategory = (type: "income" | "expense") => categories.find((item) => item.type === type && item.name === "Outros") || categories.find((item) => item.type === type);
  if (!/<OFX>/i.test(raw)) throw new Error("não parece ser um OFX válido");
  const entries = parseOfx(raw);
  const blockCount = (raw.match(/<STMTTRN\b/gi) || []).length;
  if (blockCount === 0) { result.emptyFiles.push(label); return; }
  // Arquivo lido pela metade não entra: melhor nada do que um extrato incompleto.
  if (entries.length !== blockCount) throw new Error("leitura incompleta (" + entries.length + " de " + blockCount + " movimentações)");
  const occurrences = new Map<string, number>();
  const caixaOccurrences = new Map<string, number>();
  for (const original of entries) {
    const type = original.amount >= 0 ? "income" : "expense";
    const amountCents = Math.round(Math.abs(original.amount) * 100);
    let entry = original;
    if (isCaixa && original.fitid) {
      const base = original.date + "|" + original.fitid + "|" + amountCents;
      const occurrence = (caixaOccurrences.get(base) ?? 0) + 1;
      caixaOccurrences.set(base, occurrence);
      entry = { ...original, fitid: caixaImportId(original.date, original.fitid, amountCents, occurrence) };
    }
    const details = detailKey(account.id, entry.date, type, amountCents, entry.description);
    let key: string;
    if (entry.fitid) key = ofxImportKey(account.id, entry.fitid);
    else {
      const occurrence = (occurrences.get(details) ?? 0) + 1;
      occurrences.set(details, occurrence);
      key = "ofx-sem-id:" + details + "|" + occurrence;
    }
    if (dismissed.has(key)) { result.ofxDismissed++; continue; }
    if (knownIds.has(key)) { result.ofxExisting++; continue; }
    const category = fallbackCategory(type);
    const draft: Transaction = {
      id: 0, date: entry.date, type, accountId: account.id, amountCents, description: entry.description,
      group: category?.name || "Outros", subcategory: category?.subcategories[0]?.name || "Outros",
      categoryId: category?.id, subcategoryId: category?.subcategories[0]?.id,
      source: "ofx", externalId: entry.fitid || undefined, importHash: key,
    };
    // Sem identificador do banco, ou igual a algo já lançado: vai para Pendentes verificação, nunca direto.
    if (!entry.fitid || knownDetails.has(details)) { pending.push(draft); result.ofxPending++; }
    else { staged.push(draft); result.ofxNew++; }
    knownIds.add(key);
    knownDetails.add(details);
  }
}

/** Compras de uma fatura CSV do Nubank que ainda não estão no MONEO. */
export function stageNubankCsv(text: string, knownCards: Set<string>, dismissed: Set<string>, result: ImportSummary, cardAdditions: CardEntry[]) {
  for (const item of parseNubankCsv(text)) {
    if (knownCards.has(item.importKey) || dismissed.has(item.importKey)) { result.cardExisting++; continue; }
    knownCards.add(item.importKey);
    cardAdditions.push({ ...item, id: crypto.randomUUID() });
    result.cardNew++;
  }
}
/** Lançamentos prontos para entrar, com ids novos e sem colidir com os existentes. */
export function withNewIds(data: ImportData, staged: Transaction[], pending: Transaction[]) {
  const baseId = Math.max(Date.now(), ...data.transactions.map((item) => item.id + 1), ...data.pendingTransactions.map((item) => item.id + 1));
  return {
    staged: staged.map((item, index) => ({ ...item, id: baseId + index })),
    pending: pending.map((item, index) => ({ ...item, id: baseId + staged.length + index })),
  };
}

/** Uma linha por arquivo para o histórico do Atalho: "Fatura Nubank (CSV): 3 novas, 38 já estavam". */
function describeFile(kind: string, before: Omit<ImportSummary, "problems"> & { problems: number }, after: ImportSummary) {
  if (after.problems.length > before.problems) return (kind ? kind + ": " : "") + "não importado (" + after.problems[after.problems.length - 1].replace(/^[^:]*: /, "") + ")";
  const parts: string[] = [];
  const delta = (key: "ofxNew" | "ofxExisting" | "ofxPending" | "ofxDismissed" | "cardNew" | "cardExisting") => after[key] - before[key];
  if (delta("ofxNew") + delta("cardNew")) parts.push(delta("ofxNew") + delta("cardNew") + " nova(s)");
  if (delta("ofxPending")) parts.push(delta("ofxPending") + " para verificar em Pendentes");
  if (delta("ofxExisting") + delta("cardExisting")) parts.push(delta("ofxExisting") + delta("cardExisting") + " já estavam no MONEO");
  if (delta("ofxDismissed")) parts.push(delta("ofxDismissed") + " descartada(s) antes por você");
  if (after.emptyFiles.length > before.emptyFiles.length) parts.push("sem movimentações");
  return (kind || "Arquivo") + ": " + (parts.join(", ") || "nada novo");
}

export type BankFile = { name: string; buffer: ArrayBuffer };

/**
 * Lê vários arquivos do banco de uma vez. O tipo é reconhecido pelo conteúdo (o Atalho do iPhone nem sempre manda a extensão).
 * Arquivo com problema não impede os outros: o motivo vai para `result.problems`.
 */
export async function readBankFiles(files: BankFile[], data: ImportData, options: { ofxAccountId?: number; onProgress?: (text: string) => void } = {}) {
  const known = buildKnown(data);
  const knownCards = new Set(data.cardEntries.map((entry) => entry.importKey));
  const result: ImportSummary = { ...emptySummary(), sent: files.map((file) => file.name), perFile: [] };
  const staged: Transaction[] = [], pending: Transaction[] = [], cardAdditions: CardEntry[] = [];
  const findAccount = (bank: string) => data.accounts.find((item) => item.name.toLocaleUpperCase("pt-BR") === bank);
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    options.onProgress?.("Lendo " + (index + 1) + " de " + files.length + ": " + file.name);
    const before = { ...result, problems: result.problems.length };
    let kind = "";
    try {
      if (file.buffer.byteLength > MAX_FILE_BYTES) throw new Error("arquivo acima de 5 MB");
      const head = new TextDecoder("latin1").decode(new Uint8Array(file.buffer.slice(0, 5)));
      if (head === "%PDF-") {
        kind = "Extrato da Caixa (PDF)";
        const account = findAccount("CAIXA");
        if (!account) throw new Error("nenhuma conta chamada Caixa no MONEO");
        stageCaixaPdf(parseCaixaAppPdf(await extractPdfItems(file.buffer)), account.id, known, data.categories, result, staged, pending);
        continue;
      }
      const text = decodeText(file.buffer);
      if (/<OFX>/i.test(text)) {
        kind = "Extrato OFX";
        if (/<CCSTMTRS>/i.test(text)) throw new Error("fatura de cartão em OFX ainda não é aceita; envie o CSV da fatura do Nubank");
        const chosen = options.ofxAccountId === undefined ? undefined : data.accounts.find((item) => item.id === options.ofxAccountId);
        const bank = ofxBankName(text);
        const account = chosen ?? (bank ? findAccount(bank) : undefined);
        if (!account) throw new Error(bank ? "nenhuma conta chamada " + bank + " no MONEO; escolha a conta em Central de Importações e envie de novo" : "não deu para saber de que banco é; escolha a conta em Central de Importações e envie de novo");
        kind = "Extrato OFX " + account.name;
        stageOfx(text, account.id, account.name.toLocaleUpperCase("pt-BR") === "CAIXA", known, data.categories, result, staged, pending, file.name);
        continue;
      }
      if (/^\uFEFF?\s*date\s*,\s*title\s*,\s*amount/i.test(text)) { kind = "Fatura Nubank (CSV)"; stageNubankCsv(text, knownCards, known.dismissed, result, cardAdditions); continue; }
      throw new Error("formato não reconhecido; envie OFX, CSV do Nubank ou PDF da Caixa");
    } catch (cause) {
      result.problems.push(file.name + ": " + (cause instanceof Error ? cause.message : "erro de leitura"));
    } finally {
      // No finally: os "continue" acima também passam por aqui, e cada arquivo ganha exatamente uma linha.
      result.perFile!.push(describeFile(kind, before, result));
    }
  }
  return { result, ...withNewIds(data, staged, pending), cardAdditions };
}
