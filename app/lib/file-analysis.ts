import type { CardEntry } from "../cards-manager";
import type { Transaction } from "../transactions";
import { extractPdfItems, parseCaixaAppPdf, type CaixaPdfResult } from "./caixa-pdf";
import {
  MAX_FILE_BYTES, buildKnown, decodeText, emptySummary, ofxImportKey, parseOfx, stageCaixaPdf, stageNubankCsv, stageOfx, withNewIds,
  type ImportData, type ImportSummary,
} from "./bank-import";
import { nubankCard, type CreditCard } from "./cards";
import { foldText, normalizeLoose } from "./text";
import { parseLooseAmount } from "./money";

/**
 * Envio de arquivos na Central de Importações: reconhece o arquivo, sugere a conta ou o cartão de destino
 * e só importa depois que você confere. Aceita:
 * - OFX de conta de qualquer banco (o banco vem no próprio arquivo);
 * - OFX de fatura de cartão;
 * - CSV de qualquer banco, procurando as colunas de data, descrição e valor (ou débito e crédito);
 * - PDF do extrato da Caixa (PDF de outros bancos não tem formato padrão).
 * A escolha de destino de cada tipo de arquivo fica lembrada neste aparelho.
 */


/** Destino de um arquivo: "a:<id da conta>" ou "c:<nome do cartão>". */
export type Destination = string;
export const accountDestination = (id: number): Destination => "a:" + id;
export const cardDestination = (card: CardEntry["card"]): Destination => "c:" + card;

type Row = { date: string; description: string; amountCents: number; id?: string };

export type FileAnalysis = {
  name: string;
  /** O que o MONEO entendeu do arquivo, para você conferir. */
  label: string;
  /** Detalhe: quantas movimentações e de quando a quando. */
  detail: string;
  accepts: "account" | "card" | "both" | "none";
  suggestion?: Destination;
  /** Identifica o tipo de arquivo (banco e conta, ou cabeçalho do CSV) para lembrar o destino escolhido. */
  fingerprint?: string;
  error?: string;
  format: "pdf-caixa" | "ofx-conta" | "ofx-cartao" | "csv-nubank-cartao" | "csv" | "erro";
  raw?: string;
  rows?: Row[];
  pdf?: CaixaPdfResult;
  bankCode?: number;
};

const BANKS: Array<{ code: number; name: string; aliases: string[] }> = [
  { code: 1, name: "Banco do Brasil", aliases: ["banco do brasil", "bb"] },
  { code: 33, name: "Santander", aliases: ["santander"] },
  { code: 41, name: "Banrisul", aliases: ["banrisul"] },
  { code: 70, name: "BRB", aliases: ["brb"] },
  { code: 77, name: "Inter", aliases: ["inter"] },
  { code: 102, name: "XP", aliases: ["xp"] },
  { code: 104, name: "Caixa", aliases: ["caixa", "cef"] },
  { code: 121, name: "Agibank", aliases: ["agibank", "agi"] },
  { code: 197, name: "Stone", aliases: ["stone"] },
  { code: 208, name: "BTG Pactual", aliases: ["btg"] },
  { code: 212, name: "Banco Original", aliases: ["original"] },
  { code: 237, name: "Bradesco", aliases: ["bradesco"] },
  { code: 260, name: "Nubank", aliases: ["nubank", "nu"] },
  { code: 290, name: "PagBank", aliases: ["pagbank", "pagseguro"] },
  { code: 323, name: "Mercado Pago", aliases: ["mercado pago", "mercadopago"] },
  { code: 336, name: "C6 Bank", aliases: ["c6"] },
  { code: 341, name: "Itaú", aliases: ["itau"] },
  { code: 380, name: "PicPay", aliases: ["picpay"] },
  { code: 403, name: "Cora", aliases: ["cora"] },
  { code: 422, name: "Safra", aliases: ["safra"] },
  { code: 748, name: "Sicredi", aliases: ["sicredi"] },
  { code: 756, name: "Sicoob", aliases: ["sicoob"] },
];

const words = (value: string) => " " + normalizeLoose(value).replace(/[^a-z0-9]+/g, " ").trim() + " ";
/** A conta do MONEO cujo nome cita o banco (ex.: "Itaú PF" para o banco 341). Só se houver uma. */
function accountForBank(code: number | undefined, accounts: ImportData["accounts"]) {
  const bank = BANKS.find((item) => item.code === code);
  if (!bank) return undefined;
  const found = accounts.filter((account) => bank.aliases.some((alias) => words(account.name).includes(" " + alias + " ")));
  return found.length === 1 ? found[0] : undefined;
}
/** O cartão cadastrado cujo banco (ou primeira palavra do nome) aparece no texto. Só se houver um. */
function cardForText(text: string, cards: CreditCard[]) {
  const folded = words(text);
  const found = cards.filter((card) => [card.bank, card.name.split(" ")[0]].some((term) => { const w = words(term).trim(); return w.length > 1 && folded.includes(" " + w + " "); }));
  return found.length === 1 ? found[0].name : undefined;
}

// ---------- Memória dos destinos ----------
// Gravada com os dados (`importDestinations` no estado), para valer em todos os aparelhos.
// Versões antigas guardavam só neste aparelho; a carga junta o que houver aqui (ver page.tsx).
export type DestinationMemory = Record<string, Destination>;
export const LEGACY_MEMORY_KEY = "moneo-import-destinos-v1";

export function sanitizeDestinationMemory(raw: unknown): DestinationMemory {
  const out: DestinationMemory = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) if (key && typeof value === "string" && /^[ac]:./.test(value)) out[key] = value;
  }
  return out;
}

export function readLegacyMemory(): DestinationMemory {
  try { return sanitizeDestinationMemory(JSON.parse(window.localStorage.getItem(LEGACY_MEMORY_KEY) || "{}")); } catch { return {}; }
}

/** Memória com as escolhas novas. Devolve a mesma referência se nada mudou. */
export function rememberDestinations(memory: DestinationMemory, choices: Array<{ fingerprint?: string; destination?: Destination }>): DestinationMemory {
  let next = memory;
  for (const choice of choices) {
    if (!choice.fingerprint || !choice.destination || next[choice.fingerprint] === choice.destination) continue;
    if (next === memory) next = { ...memory };
    next[choice.fingerprint] = choice.destination;
  }
  return next;
}

// ---------- Leitura ----------
const formatDay = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);
function describeRows(rows: Array<{ date: string }>) {
  if (!rows.length) return "sem movimentações";
  const dates = rows.map((row) => row.date).sort();
  return rows.length + (rows.length === 1 ? " movimentação" : " movimentações") + ", de " + formatDay(dates[0]) + " a " + formatDay(dates[dates.length - 1]);
}

/** Data em dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa ou aaaa-mm-dd (com hora opcional). */
export function parseLooseDate(raw: string): string | undefined {
  const value = raw.trim();
  let match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let year: number, month: number, day: number;
  if (match) { year = +match[1]; month = +match[2]; day = +match[3]; }
  else {
    match = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/);
    if (!match) return undefined;
    day = +match[1]; month = +match[2]; year = +match[3]; if (year < 100) year += 2000;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return date.toISOString().slice(0, 10);
}

function splitCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  const source = text.replace(/^﻿/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') { if (quoted && source[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (c === delimiter && !quoted) { row.push(field); field = ""; }
    else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

const HEADERS = {
  date: ["data", "date", "dt", "data lancamento", "data de lancamento", "data da compra", "data compra", "data movimento", "data mov", "data transacao", "data da transacao", "data operacao"],
  description: ["descricao", "historico", "lancamento", "title", "titulo", "estabelecimento", "detalhe", "detalhes", "memo", "nome", "descricao/historico", "historico/descricao", "transacao", "description"],
  amount: ["valor", "amount", "valor (r$)", "valor r$", "valor em r$", "quantia", "valor da transacao", "valor final", "valor brl"],
  debit: ["debito", "debitos", "saida", "saidas", "valor debito", "debito (r$)"],
  credit: ["credito", "creditos", "entrada", "entradas", "valor credito", "credito (r$)"],
  id: ["identificador", "id", "codigo", "codigo da transacao", "id da transacao", "documento", "n documento", "numero do documento"],
  sign: ["d/c", "c/d", "tipo", "natureza", "debito/credito"],
};
const headerKey = (cell: string) => foldText(cell).replace(/\s+/g, " ").replace(/[:.]+$/, "").trim();
const findColumn = (header: string[], names: string[]) => header.findIndex((cell) => names.includes(headerKey(cell)));
/** Nome exato conhecido; se não houver, o primeiro que passar no critério de reserva (ex.: "Data de Compra", "Valor (em R$)"). */
function columnOr(header: string[], names: string[], fallback: (key: string) => boolean) {
  const exact = findColumn(header, names);
  if (exact >= 0) return exact;
  const inReais = header.findIndex((cell) => fallback(headerKey(cell)) && /r\$/.test(headerKey(cell)));
  return inReais >= 0 ? inReais : header.findIndex((cell) => fallback(headerKey(cell)));
}

/** CSV de qualquer banco: acha a linha de cabeçalho e as colunas pelo nome. */
export function parseGenericCsv(text: string): { rows: Row[]; header: string[] } {
  const firstLines = text.replace(/^﻿/, "").split(/\r?\n/).slice(0, 20).join("\n");
  const delimiter = [";", ",", "\t"].map((d) => ({ d, n: firstLines.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const table = splitCsv(text, delimiter);
  const headerIndex = table.slice(0, 20).findIndex((row) => columnOr(row, HEADERS.date, (key) => key.startsWith("data")) >= 0
    && (columnOr(row, HEADERS.amount, (key) => key.startsWith("valor") && !/us\$|usd|dolar|saldo/.test(key)) >= 0 || findColumn(row, HEADERS.debit) >= 0 || findColumn(row, HEADERS.credit) >= 0));
  if (headerIndex < 0) throw new Error("não encontrei as colunas de data e valor neste CSV");
  const header = table[headerIndex];
  const col = {
    date: columnOr(header, HEADERS.date, (key) => key.startsWith("data")),
    amount: columnOr(header, HEADERS.amount, (key) => key.startsWith("valor") && !/us\$|usd|dolar|saldo/.test(key)), debit: findColumn(header, HEADERS.debit),
    credit: findColumn(header, HEADERS.credit), id: findColumn(header, HEADERS.id), sign: findColumn(header, HEADERS.sign),
    // Pode haver mais de uma (ex.: "Histórico" = Pix enviado e "Descrição" = nome da pessoa): juntamos.
    descriptions: header.map((cell, index) => HEADERS.description.includes(headerKey(cell)) ? index : -1).filter((index) => index >= 0),
  };
  const rows: Row[] = [];
  for (const cells of table.slice(headerIndex + 1)) {
    const date = parseLooseDate(cells[col.date] ?? "");
    if (!date) continue;
    let description = col.descriptions.map((index) => (cells[index] ?? "").trim()).filter(Boolean).join(" · ");
    // Sem coluna de descrição conhecida: junta os textos das outras colunas.
    if (!description) description = cells.filter((_, index) => ![col.date, col.amount, col.debit, col.credit, col.id, col.sign].includes(index)).map((cell) => cell.trim()).filter((cell) => cell && parseLooseAmount(cell) === undefined).join(" · ");
    if (/^saldo\b/i.test(foldText(description)) || /\bsaldo (anterior|do dia|final|disponivel)\b/i.test(foldText(description))) continue;
    let amount: number | undefined;
    if (col.amount >= 0) {
      amount = parseLooseAmount(cells[col.amount] ?? "");
      const sign = col.sign >= 0 ? foldText(cells[col.sign] ?? "").trim() : "";
      if (amount !== undefined && /^(d|debito|saida)$/.test(sign)) amount = -Math.abs(amount);
      if (amount !== undefined && /^(c|credito|entrada)$/.test(sign)) amount = Math.abs(amount);
    } else {
      const debit = parseLooseAmount(cells[col.debit] ?? "");
      const credit = parseLooseAmount(cells[col.credit] ?? "");
      if (debit) amount = -Math.abs(debit); else if (credit) amount = Math.abs(credit);
    }
    if (amount === undefined || amount === 0) continue;
    const id = col.id >= 0 ? (cells[col.id] ?? "").trim() || undefined : undefined;
    rows.push({ date, description: description || "Sem descrição", amountCents: amount, id });
  }
  if (!rows.length) throw new Error("não encontrei movimentações com data e valor neste CSV");
  return { rows, header };
}

/** Lê o arquivo e diz o que é, sem importar nada. */
export async function analyzeFile(name: string, buffer: ArrayBuffer, accounts: ImportData["accounts"], cards: CreditCard[], memory: DestinationMemory): Promise<FileAnalysis> {
  const analysis = await analyzeRaw(name, buffer, accounts, cards, memory);
  // Um destino lembrado pode ter sido excluído ou renomeado depois.
  const s = analysis.suggestion;
  if (s && !(s.startsWith("a:") ? accounts.some((a) => accountDestination(a.id) === s) : cards.some((c) => cardDestination(c.name) === s))) analysis.suggestion = undefined;
  return analysis;
}

async function analyzeRaw(name: string, buffer: ArrayBuffer, accounts: ImportData["accounts"], cards: CreditCard[], memory: DestinationMemory): Promise<FileAnalysis> {
  const fail = (error: string, label = "Arquivo não reconhecido"): FileAnalysis => ({ name, label, detail: "", accepts: "none", format: "erro", error });
  try {
    if (buffer.byteLength > MAX_FILE_BYTES) return fail("arquivo acima de 5 MB");
    const bytes = new Uint8Array(buffer.slice(0, 8));
    const head = new TextDecoder("latin1").decode(bytes);
    if (head.startsWith("%PDF-")) {
      let pdf: CaixaPdfResult;
      try { pdf = parseCaixaAppPdf(await extractPdfItems(buffer)); }
      catch { return fail("por enquanto só o PDF do extrato da Caixa é lido; deste banco, baixe o extrato em OFX ou CSV", "PDF"); }
      const caixa = accountForBank(104, accounts);
      return { name, format: "pdf-caixa", label: "Extrato da Caixa (PDF)", detail: describeRows(pdf.entries), accepts: "account", pdf,
        fingerprint: "pdf-caixa", suggestion: memory["pdf-caixa"] ?? (caixa ? accountDestination(caixa.id) : undefined) };
    }
    if (head.startsWith("PK") || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) return fail("planilha do Excel ainda não é lida; no app ou site do banco, baixe em OFX ou CSV", "Planilha do Excel");
    const text = decodeText(buffer);
    if (/<OFX>/i.test(text)) {
      const entries = parseOfx(text);
      const blocks = (text.match(/<STMTTRN\b/gi) || []).length;
      if (entries.length !== blocks) return fail("OFX lido pela metade (" + entries.length + " de " + blocks + " movimentações)", "Extrato OFX");
      const rows = entries.map((entry) => ({ date: entry.date, description: entry.description, amountCents: Math.round(entry.amount * 100), id: entry.fitid || undefined }));
      const accountId = text.match(/<ACCTID>\s*([^<\r\n]+)/i)?.[1]?.trim() ?? "";
      if (/<CCSTMTRS>/i.test(text)) {
        const org = text.match(/<ORG>\s*([^<\r\n]+)/i)?.[1]?.trim() ?? "";
        const fingerprint = "ofx-cartao:" + org + "|" + accountId.slice(-4);
        const card = cardForText(org, cards);
        return { name, format: "ofx-cartao", label: "Fatura de cartão (OFX)" + (org ? " · " + org : "") + (accountId ? " · final " + accountId.slice(-4) : ""), detail: describeRows(rows), accepts: "card", raw: text, rows,
          fingerprint, suggestion: memory[fingerprint] ?? (card ? cardDestination(card) : undefined) };
      }
      const code = Number(text.match(/<BANKID>\s*(\d+)/i)?.[1] ?? NaN);
      const bank = BANKS.find((item) => item.code === code);
      const fingerprint = "ofx-conta:" + (Number.isFinite(code) ? code : "?") + "|" + accountId;
      const account = accountForBank(code, accounts);
      return { name, format: "ofx-conta", label: "Extrato OFX · " + (bank ? bank.name : Number.isFinite(code) ? "banco " + code : "banco não informado") + (accountId ? " · conta " + accountId : ""), detail: describeRows(rows), accepts: "account", raw: text, rows,
        bankCode: Number.isFinite(code) ? code : undefined, fingerprint, suggestion: memory[fingerprint] ?? (account ? accountDestination(account.id) : undefined) };
    }
    if (/^﻿?\s*date\s*,\s*title\s*,\s*amount/i.test(text)) {
      const rows = parseGenericCsv(text).rows;
      return { name, format: "csv-nubank-cartao", label: "Fatura do Nubank (CSV)", detail: describeRows(rows), accepts: "card", raw: text, rows, fingerprint: "csv-nubank-cartao", suggestion: memory["csv-nubank-cartao"] ?? (nubankCard(cards) ? cardDestination(nubankCard(cards)!.name) : undefined) };
    }
    if (/[;,\t]/.test(text.slice(0, 2000))) {
      const { rows, header } = parseGenericCsv(text);
      const fingerprint = "csv:" + header.map(headerKey).join("|");
      // Extrato da conta Nubank: cabeçalho próprio (Data, Valor, Identificador, Descrição).
      const nubankAccount = fingerprint === "csv:data|valor|identificador|descricao";
      const bankInText = nubankAccount ? BANKS.find((bank) => bank.code === 260)
        : BANKS.find((bank) => bank.aliases.some((alias) => alias.length > 2 && words(name + " " + text.slice(0, 300)).includes(" " + alias + " ")));
      const account = bankInText ? accountForBank(bankInText.code, accounts) : undefined;
      return { name, format: "csv", label: nubankAccount ? "Extrato da conta Nubank (CSV)" : "Planilha CSV" + (bankInText ? " · " + bankInText.name + "?" : ""), detail: describeRows(rows), accepts: "both", raw: text, rows,
        fingerprint, suggestion: memory[fingerprint] ?? (account ? accountDestination(account.id) : undefined) };
    }
    return fail("formato não reconhecido; envie OFX, CSV ou o PDF da Caixa");
  } catch (cause) {
    return fail(cause instanceof Error ? cause.message : "erro de leitura");
  }
}

// ---------- Importação ----------
function fallbackCategory(categories: ImportData["categories"], type: "income" | "expense") {
  return categories.find((item) => item.type === type && item.name === "Outros") || categories.find((item) => item.type === type);
}

/** Lançamentos de conta vindos de CSV. Com identificador do banco, a chave é a mesma do OFX (não duplica entre os dois). */
function stageAccountRows(rows: Row[], accountId: number, known: ReturnType<typeof buildKnown>, data: ImportData, result: ImportSummary, staged: Transaction[], pending: Transaction[]) {
  const occurrences = new Map<string, number>();
  for (const row of rows) {
    const type = row.amountCents >= 0 ? "income" : "expense";
    const amountCents = Math.abs(row.amountCents);
    const details = known.detailKey(accountId, row.date, type, amountCents, row.description);
    let key: string;
    if (row.id) key = ofxImportKey(accountId, row.id);
    else {
      const occurrence = (occurrences.get(details) ?? 0) + 1;
      occurrences.set(details, occurrence);
      key = "csv:" + details + "|" + occurrence;
    }
    if (known.dismissed.has(key)) { result.ofxDismissed++; continue; }
    if (known.knownIds.has(key)) { result.ofxExisting++; continue; }
    const category = fallbackCategory(data.categories, type);
    const draft: Transaction = {
      id: 0, date: row.date, type, accountId, amountCents, description: row.description,
      group: category?.name || "Outros", subcategory: category?.subcategories[0]?.name || "Outros",
      categoryId: category?.id, subcategoryId: category?.subcategories[0]?.id,
      source: "ofx", externalId: row.id, importHash: key,
    };
    // Igual a algo já lançado (por exemplo, vindo de outro arquivo do mesmo mês): vai para Pendentes verificação.
    if (known.knownDetails.has(details)) { pending.push(draft); result.ofxPending++; }
    else { staged.push(draft); result.ofxNew++; }
    known.knownIds.add(key);
    known.knownDetails.add(details);
  }
}

const CARD_PAYMENT = /pagamento recebido|pagamento (de |da )?fatura|pagto (de |da )?fatura|pgto (de |da )?fatura|pagamento efetuado|pagamento online|pagamento em conta/;

/**
 * Compras de cartão vindas de OFX ou CSV. No MONEO, compra é valor positivo e pagamento/estorno é negativo.
 * Uma compra igual (mesmo cartão, data, valor e descrição) que já exista, por exemplo importada antes por outro formato, não entra de novo.
 */
function stageCardRows(rows: Row[], card: CardEntry["card"], source: string, data: ImportData, knownCards: Set<string>, dismissed: Set<string>, result: ImportSummary, cardAdditions: CardEntry[]) {
  // OFX de cartão e alguns CSV trazem a compra como valor negativo: se a maioria é negativa, inverte.
  const negatives = rows.filter((row) => row.amountCents < 0).length;
  const invert = negatives > rows.length / 2;
  const detail = (date: string, cents: number, description: string) => [card, date, cents, normalizeLoose(description)].join("|");
  const existing = new Map<string, number>();
  for (const entry of [...data.cardEntries, ...cardAdditions]) if (entry.card === card) existing.set(detail(entry.date, entry.amountCents, entry.description), (existing.get(detail(entry.date, entry.amountCents, entry.description)) ?? 0) + 1);
  const occurrences = new Map<string, number>();
  for (const row of rows) {
    const amountCents = invert ? -row.amountCents : row.amountCents;
    const signature = detail(row.date, amountCents, row.description);
    const occurrence = (occurrences.get(signature) ?? 0) + 1;
    occurrences.set(signature, occurrence);
    const importKey = row.id ? source + ":" + card + "|" + row.id : source + ":" + signature + "|" + occurrence;
    if (knownCards.has(importKey) || dismissed.has(importKey)) { result.cardExisting++; continue; }
    const same = existing.get(signature) ?? 0;
    if (same > 0) { existing.set(signature, same - 1); result.cardExisting++; continue; }
    knownCards.add(importKey);
    // Pagamento da fatura (ex.: "Pagamento recebido" no OFX do Nubank) não é estorno: entra como pagamento, fora dos relatórios.
    const payment = amountCents < 0 && CARD_PAYMENT.test(normalizeLoose(row.description));
    cardAdditions.push({ id: crypto.randomUUID(), card, date: row.date, description: row.description, amountCents, importKey, ...(payment ? { kind: "payment" as const } : {}) });
    result.cardNew++;
  }
}

/** Importa os arquivos conferidos. Cada um precisa de destino; os sem destino ou com erro ficam de fora. */
export function importAnalyzed(items: Array<{ analysis: FileAnalysis; destination?: Destination }>, data: ImportData) {
  const known = buildKnown(data);
  const knownCards = new Set(data.cardEntries.map((entry) => entry.importKey));
  const result: ImportSummary = { ...emptySummary(), sent: items.map((item) => item.analysis.name), perFile: [] };
  const staged: Transaction[] = [], pending: Transaction[] = [], cardAdditions: CardEntry[] = [];
  for (const { analysis, destination } of items) {
    const before = { ofx: result.ofxNew, pend: result.ofxPending, exist: result.ofxExisting + result.cardExisting, card: result.cardNew, dism: result.ofxDismissed, empty: result.emptyFiles.length };
    let target = "";
    try {
      if (analysis.error) throw new Error(analysis.error);
      if (!destination) throw new Error("sem conta ou cartão escolhido");
      if (destination.startsWith("a:")) {
        const account = data.accounts.find((item) => item.id === Number(destination.slice(2)));
        if (!account) throw new Error("conta não encontrada");
        target = account.name;
        if (analysis.format === "pdf-caixa") stageCaixaPdf(analysis.pdf!, account.id, known, data.categories, result, staged, pending);
        else if (analysis.format === "ofx-conta") stageOfx(analysis.raw!, account.id, analysis.bankCode === 104 || account.name.toLocaleUpperCase("pt-BR") === "CAIXA", known, data.categories, result, staged, pending, analysis.name);
        else if (analysis.format === "csv") stageAccountRows(analysis.rows!, account.id, known, data, result, staged, pending);
        else throw new Error("este arquivo é de cartão, escolha um cartão");
      } else {
        const card = destination.slice(2) as CardEntry["card"];
        if (!data.cards.some((item) => item.name === card)) throw new Error("cartão não encontrado");
        target = card;
        // O CSV do Nubank mantém as chaves de sempre, para não duplicar o que já veio dele.
        if (analysis.format === "csv-nubank-cartao" && card === nubankCard(data.cards)?.name) stageNubankCsv(analysis.raw!, knownCards, known.dismissed, result, cardAdditions, card);
        else if (analysis.format === "ofx-cartao" || analysis.format === "csv" || analysis.format === "csv-nubank-cartao") stageCardRows(analysis.rows!, card, analysis.format === "ofx-cartao" ? "ofx-cartao" : "csv-cartao", data, knownCards, known.dismissed, result, cardAdditions);
        else throw new Error("este arquivo é de conta, escolha uma conta");
      }
      const parts: string[] = [];
      const fresh = result.ofxNew - before.ofx + result.cardNew - before.card;
      const existing = result.ofxExisting + result.cardExisting - before.exist;
      if (fresh) parts.push(fresh + (fresh === 1 ? " nova" : " novas"));
      if (result.ofxPending - before.pend) parts.push(result.ofxPending - before.pend + " para verificar em Pendentes");
      if (existing) parts.push(existing + " já estavam no MONEO");
      if (result.ofxDismissed - before.dism) parts.push(result.ofxDismissed - before.dism + " descartadas antes por você");
      if (result.emptyFiles.length > before.empty) parts.push("sem movimentações");
      result.perFile!.push(analysis.name + " → " + target + ": " + (parts.join(", ") || "nada novo"));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "erro de leitura";
      result.problems.push(analysis.name + ": " + message);
      result.perFile!.push(analysis.name + ": não importado (" + message + ")");
    }
  }
  return { result, ...withNewIds(data, staged, pending), cardAdditions };
}
