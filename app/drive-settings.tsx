"use client";

import { useEffect, useRef, useState } from "react";
import type { Category } from "./categories-manager";
import type { Transaction } from "./transactions";
import { parseNubankCsv, type CardEntry } from "./cards-manager";
import { extractPdfItems, parseCaixaAppPdf, caixaPdfKey, type CaixaPdfResult } from "./lib/caixa-pdf";
import { normalizeLoose } from "./lib/text";

const CLIENT_ID = "268082285521-ibocgv8kmj8rsgvthd8svjlvp6cg8knm.apps.googleusercontent.com";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const TOKEN_KEY = "moneo-drive-token";

type TokenResponse = { access_token?: string; expires_in?: number; error?: string; error_description?: string };
type TokenClient = { requestAccessToken: (options?: { prompt?: string }) => void };
type GoogleIdentity = { accounts: { oauth2: { initTokenClient: (config: { client_id: string; scope: string; callback: (response: TokenResponse) => void; error_callback?: (error: { type: string }) => void }) => TokenClient; revoke: (token: string, callback: () => void) => void } } };
declare global { interface Window { google?: GoogleIdentity } }

// Estrutura esperada no Drive: FINANCEIRO / FINANCEIRO <ano> / EXTRATOS / <banco> e FINANCEIRO / FINANCEIRO <ano> / FATURAS.
// Todos os anos encontrados são varridos, então um novo ano entra sozinho quando a pasta for criada.
const ROOT_FOLDER = "FINANCEIRO";
const YEAR_FOLDER = /^FINANCEIRO (20\d{2})$/;
const BANKS = ["CAIXA", "INTER", "NUBANK"];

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

type DriveItem = { id: string; name: string; mimeType?: string; size?: string; modifiedTime?: string };
type SourceFolder = { id: string; path: string; kind: "ofx" | "csv"; bank?: string };
type FileKind = "ofx" | "csv" | "pdf";
type DriveFile = { id: string; name: string; size?: string; modifiedTime?: string; path: string; kind: FileKind; bank?: string };
type Summary = {
  dryRun: boolean;
  years: string[];
  missingFolders: string[];
  files: DriveFile[];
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
};

class DriveAuthError extends Error {}

async function driveList(token: string, query: string): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime)", pageSize: "200" });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await fetch("https://www.googleapis.com/drive/v3/files?" + params.toString(), { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (response.status === 401) throw new DriveAuthError("A autorização do Google Drive expirou.");
    if (!response.ok) throw new Error("Erro ao consultar o Drive (HTTP " + response.status + ").");
    const data = await response.json() as { files?: DriveItem[]; nextPageToken?: string };
    items.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return items;
}

const FOLDER_MIME = "application/vnd.google-apps.folder";
const childFolders = (token: string, parent: string) =>
  driveList(token, "'" + parent + "' in parents and mimeType = '" + FOLDER_MIME + "' and trashed = false");

async function downloadBytes(token: string, file: DriveFile): Promise<ArrayBuffer> {
  if (file.size && Number(file.size) > MAX_FILE_BYTES) throw new Error("arquivo acima de 5 MB");
  const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(file.id) + "?alt=media", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
  if (response.status === 401) throw new DriveAuthError("A autorização do Google Drive expirou.");
  if (!response.ok) throw new Error("falha na leitura (HTTP " + response.status + ")");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_FILE_BYTES) throw new Error("arquivo acima de 5 MB");
  return buffer;
}

async function downloadText(token: string, file: DriveFile): Promise<string> {
  if (file.size && Number(file.size) > MAX_FILE_BYTES) throw new Error("arquivo acima de 5 MB");
  const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(file.id) + "?alt=media", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
  if (response.status === 401) throw new DriveAuthError("A autorização do Google Drive expirou.");
  if (!response.ok) throw new Error("falha na leitura (HTTP " + response.status + ")");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_FILE_BYTES) throw new Error("arquivo acima de 5 MB");
  return decodeText(buffer);
}

/** Bancos brasileiros gravam OFX e CSV ora em UTF-8, ora em Windows-1252. */
function decodeText(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** Código do banco (BANKID) no OFX para o nome da conta no MONEO. */
const OFX_BANK_CODES: Record<number, string> = { 104: "CAIXA", 77: "INTER", 260: "NUBANK" };
function ofxBankName(raw: string) {
  const code = raw.match(/<BANKID>\s*(\d+)/i)?.[1];
  return code ? OFX_BANK_CODES[Number(code)] : undefined;
}

type OfxEntry = { date: string; description: string; amount: number; fitid: string };
function parseOfx(raw: string): OfxEntry[] {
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


type Props = {
  transactions: Transaction[];
  pendingTransactions: Transaction[];
  dismissedImportKeys: string[];
  accounts: Array<{ id: number; name: string }>;
  categories: Category[];
  cardEntries: CardEntry[];
  onImport: (items: Transaction[]) => void;
  onPending: (items: Transaction[]) => void;
  onCardImport: (items: CardEntry[]) => void;
};

export default function DriveSettings(props: Props) {
  // A importação roda de forma assíncrona; a referência garante que ela compare com os dados mais recentes.
  const latest = useRef(props);
  latest.current = props;
  const [sdkReady, setSdkReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const token = useRef<{ value: string; expiresAt: number } | null>(null);
  const [connected, setConnected] = useState(false);
  const [summarySource, setSummarySource] = useState<"drive" | "files">("drive");
  const [ofxAccountId, setOfxAccountId] = useState<number | "">("");

  // A autorização do Google vale cerca de 1 hora. Guardada só nesta aba (sessionStorage), sobrevive a recarregar a página.
  useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(TOKEN_KEY) || "null") as { value?: unknown; expiresAt?: unknown } | null;
      if (saved && typeof saved.value === "string" && typeof saved.expiresAt === "number" && saved.expiresAt > Date.now() + 60_000) {
        token.current = { value: saved.value, expiresAt: saved.expiresAt };
        setConnected(true);
      }
    } catch {}
  }, []);
  function saveToken(value: { value: string; expiresAt: number } | null) {
    token.current = value;
    try { if (value) window.sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value)); else window.sessionStorage.removeItem(TOKEN_KEY); } catch {}
  }

  useEffect(() => {
    if (window.google?.accounts.oauth2) { setSdkReady(true); return; }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => setSdkReady(Boolean(window.google?.accounts.oauth2));
    script.onerror = () => setError("Não foi possível carregar a autenticação Google.");
    document.head.appendChild(script);
    return () => { script.remove(); };
  }, []);

  function start(dryRun: boolean) {
    if (running) return;
    setError("");
    setSummarySource("drive");
    const current = token.current;
    if (current && current.expiresAt > Date.now() + 60_000) { void run(current.value, dryRun); return; }
    if (!window.google?.accounts.oauth2) { setError("Autenticação Google indisponível. Recarregue a página."); return; }
    setRunning(true);
    setProgress("Aguardando autorização do Google Drive…");
    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: DRIVE_SCOPE,
        callback: (response) => {
          if (response.error || !response.access_token) {
            setRunning(false); setProgress("");
            setError(response.error_description || response.error || "Autorização não concluída.");
            return;
          }
          saveToken({ value: response.access_token, expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000 });
          setConnected(true);
          void run(response.access_token, dryRun);
        },
        error_callback: (failure) => {
          setRunning(false); setProgress("");
          if (failure.type !== "popup_closed") setError("Falha na autorização: " + failure.type);
        },
      });
      // Sem forçar a tela de consentimento: o Google só a mostra se a permissão ainda não foi dada.
      client.requestAccessToken({ prompt: "" });
    } catch {
      setRunning(false); setProgress("");
      setError("Não foi possível iniciar a autenticação Google.");
    }
  }

  function disconnect() {
    const value = token.current?.value;
    saveToken(null);
    setConnected(false);
    if (value && window.google?.accounts.oauth2) window.google.accounts.oauth2.revoke(value, () => {});
  }

  async function discover(accessToken: string) {
    const roots = (await childFolders(accessToken, "root")).filter((item) => item.name === ROOT_FOLDER);
    if (roots.length === 0) throw new Error("Pasta " + ROOT_FOLDER + " não encontrada na raiz do seu Drive.");
    if (roots.length > 1) throw new Error("Há mais de uma pasta " + ROOT_FOLDER + " na raiz do Drive. Renomeie ou remova a duplicada.");
    const yearFolders = (await childFolders(accessToken, roots[0].id)).filter((item) => YEAR_FOLDER.test(item.name)).sort((a, b) => a.name.localeCompare(b.name));
    if (!yearFolders.length) throw new Error("Nenhuma pasta \"FINANCEIRO <ano>\" encontrada dentro de " + ROOT_FOLDER + ".");
    const sources: SourceFolder[] = [];
    const missing: string[] = [];
    const pick = (items: DriveItem[], name: string, path: string) => {
      const found = items.filter((item) => item.name.toUpperCase() === name);
      if (found.length === 0) { missing.push(path); return undefined; }
      if (found.length > 1) { missing.push(path + " (nome duplicado)"); return undefined; }
      return found[0];
    };
    for (const year of yearFolders) {
      const base = ROOT_FOLDER + " / " + year.name;
      const children = await childFolders(accessToken, year.id);
      const statements = pick(children, "EXTRATOS", base + " / EXTRATOS");
      if (statements) {
        const banks = await childFolders(accessToken, statements.id);
        for (const bank of BANKS) {
          const folder = pick(banks, bank, base + " / EXTRATOS / " + bank);
          if (folder) sources.push({ id: folder.id, path: base + " / EXTRATOS / " + bank, kind: "ofx", bank });
        }
      }
      const invoices = pick(children, "FATURAS", base + " / FATURAS");
      if (invoices) sources.push({ id: invoices.id, path: base + " / FATURAS", kind: "csv" });
    }
    const files: DriveFile[] = [];
    for (const source of sources) {
      setProgress("Listando arquivos em " + source.path + "…");
      const collect = async (folderId: string, path: string, depth: number): Promise<void> => {
        for (const item of await driveList(accessToken, "'" + folderId + "' in parents and trashed = false")) {
          if (item.mimeType === FOLDER_MIME) {
            // Subpastas de ano dentro do banco (ex.: NUBANK / 2026) também são lidas.
            if (depth === 0 && /^20\d{2}$/.test(item.name)) await collect(item.id, path + " / " + item.name, 1);
            continue;
          }
          // Na pasta da Caixa também vale o extrato em PDF do aplicativo, que traz o nome das pessoas nos Pix.
          const extension = item.name.toLowerCase().split(".").pop();
          const isCaixaPdf = source.bank === "CAIXA" && extension === "pdf";
          if (!isCaixaPdf && extension !== source.kind) continue;
          files.push({ id: item.id, name: item.name, size: item.size, modifiedTime: item.modifiedTime, path, kind: isCaixaPdf ? "pdf" : source.kind, bank: source.bank });
        }
      };
      await collect(source.id, source.path, 0);
    }
    files.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
    return { years: yearFolders.map((item) => item.name.replace("FINANCEIRO ", "")), missing, files };
  }

  // O que já existe no MONEO: lançamentos, pendências e itens descartados ou excluídos por você.
  function buildKnown(data: Props) {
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
  function stageCaixaPdf(parsed: CaixaPdfResult, accountId: number, known: ReturnType<typeof buildKnown>, categories: Category[], result: Summary, staged: Transaction[], pending: Transaction[]) {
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
  function stageOfx(raw: string, accountId: number, isCaixa: boolean, known: ReturnType<typeof buildKnown>, categories: Category[], result: Summary, staged: Transaction[], pending: Transaction[], label: string) {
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
  function stageNubankCsv(text: string, knownCards: Set<string>, dismissed: Set<string>, result: Summary, cardAdditions: CardEntry[]) {
    for (const item of parseNubankCsv(text)) {
      if (knownCards.has(item.importKey) || dismissed.has(item.importKey)) { result.cardExisting++; continue; }
      knownCards.add(item.importKey);
      cardAdditions.push({ ...item, id: crypto.randomUUID() });
      result.cardNew++;
    }
  }

  function applyImport(staged: Transaction[], pending: Transaction[], cardAdditions: CardEntry[]) {
    // Tudo é aplicado só no fim, de uma vez: uma falha no meio não deixa importação pela metade.
    const current = latest.current;
    const baseId = Math.max(Date.now(), ...current.transactions.map((item) => item.id + 1), ...current.pendingTransactions.map((item) => item.id + 1));
    if (staged.length) current.onImport(staged.map((item, index) => ({ ...item, id: baseId + index })));
    if (pending.length) current.onPending(pending.map((item, index) => ({ ...item, id: baseId + staged.length + index })));
    if (cardAdditions.length) current.onCardImport(cardAdditions);
  }

  /**
   * Envio direto de arquivos do banco, pensado para o celular: OFX de conta, PDF do extrato da Caixa e CSV da fatura Nubank.
   * Usa as mesmas chaves da varredura do Drive, então reenviar o mesmo período só traz o que for novo.
   */
  async function importFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length || running) return;
    setRunning(true); setSummary(null); setSummarySource("files"); setError("");
    try {
      const data = latest.current;
      const known = buildKnown(data);
      const knownCards = new Set(data.cardEntries.map((entry) => entry.importKey));
      const result: Summary = { dryRun: false, years: [], missingFolders: [], files: [], ofxNew: 0, ofxExisting: 0, ofxPending: 0, ofxDismissed: 0, emptyFiles: [], cardNew: 0, cardExisting: 0, problems: [], sent: files.map((file) => file.name) };
      const staged: Transaction[] = [], pending: Transaction[] = [], cardAdditions: CardEntry[] = [];
      const findAccount = (bank: string) => data.accounts.find((item) => item.name.toLocaleUpperCase("pt-BR") === bank);
      for (let index = 0; index < files.length; index++) {
        const file = files[index];
        setProgress("Lendo " + (index + 1) + " de " + files.length + ": " + file.name);
        try {
          if (file.size > MAX_FILE_BYTES) throw new Error("arquivo acima de 5 MB");
          const extension = file.name.toLowerCase().split(".").pop();
          const buffer = await file.arrayBuffer();
          if (extension === "pdf") {
            const account = findAccount("CAIXA");
            if (!account) throw new Error("nenhuma conta chamada Caixa no MONEO");
            stageCaixaPdf(parseCaixaAppPdf(await extractPdfItems(buffer)), account.id, known, data.categories, result, staged, pending);
            continue;
          }
          const text = decodeText(buffer);
          if (/<OFX>/i.test(text)) {
            if (/<CCSTMTRS>/i.test(text)) throw new Error("fatura de cartão em OFX ainda não é aceita; envie o CSV da fatura do Nubank");
            const chosen = ofxAccountId === "" ? undefined : data.accounts.find((item) => item.id === ofxAccountId);
            const bank = ofxBankName(text);
            const account = chosen ?? (bank ? findAccount(bank) : undefined);
            if (!account) throw new Error(bank ? "nenhuma conta chamada " + bank + " no MONEO; escolha a conta no campo ao lado" : "não deu para saber de que banco é; escolha a conta no campo ao lado e envie de novo");
            stageOfx(text, account.id, account.name.toLocaleUpperCase("pt-BR") === "CAIXA", known, data.categories, result, staged, pending, file.name);
            continue;
          }
          if (extension === "csv") { stageNubankCsv(text, knownCards, known.dismissed, result, cardAdditions); continue; }
          throw new Error("formato não reconhecido; envie OFX, CSV do Nubank ou PDF da Caixa");
        } catch (cause) {
          result.problems.push(file.name + ": " + (cause instanceof Error ? cause.message : "erro de leitura"));
        }
      }
      applyImport(staged, pending, cardAdditions);
      setSummary(result);
    } catch (cause) {
      setError("Não foi possível importar: " + (cause instanceof Error ? cause.message : "erro de leitura") + ". Nada foi importado.");
    } finally {
      setRunning(false); setProgress("");
    }
  }

  async function run(accessToken: string, dryRun: boolean) {
    setRunning(true);
    setSummary(null);
    setSummarySource("drive");
    setError("");
    try {
      setProgress("Localizando pastas no Drive…");
      const found = await discover(accessToken);
      const data = latest.current;
      const result: Summary = { dryRun, years: found.years, missingFolders: found.missing, files: found.files, ofxNew: 0, ofxExisting: 0, ofxPending: 0, ofxDismissed: 0, emptyFiles: [], cardNew: 0, cardExisting: 0, problems: [] };

      const known = buildKnown(data);
      const { dismissed, caixaAccountId, knownIds, knownDetails, detailKey } = known;
      const { accounts, categories } = data;
      const staged: Transaction[] = [];
      const pending: Transaction[] = [];

      const ofxFiles = found.files.filter((file) => file.kind === "ofx");
      for (let index = 0; index < ofxFiles.length; index++) {
        const file = ofxFiles[index];
        setProgress("Lendo extrato " + (index + 1) + " de " + ofxFiles.length + ": " + file.name);
        const account = accounts.find((item) => item.name.toLocaleUpperCase("pt-BR") === file.bank);
        if (!account) { result.problems.push(file.path + " / " + file.name + ": nenhuma conta chamada " + file.bank + " no MONEO"); continue; }
        try {
          stageOfx(await downloadText(accessToken, file), account.id, file.bank === "CAIXA", known, categories, result, staged, pending, file.path + " / " + file.name);
        } catch (cause) {
          if (cause instanceof DriveAuthError) throw cause;
          result.problems.push(file.path + " / " + file.name + ": " + (cause instanceof Error ? cause.message : "erro de leitura"));
        }
      }

      const pdfFiles = found.files.filter((file) => file.kind === "pdf");
      for (let index = 0; index < pdfFiles.length; index++) {
        const file = pdfFiles[index];
        setProgress("Lendo extrato em PDF " + (index + 1) + " de " + pdfFiles.length + ": " + file.name);
        const account = accounts.find((item) => item.name.toLocaleUpperCase("pt-BR") === file.bank);
        if (!account) { result.problems.push(file.path + " / " + file.name + ": nenhuma conta chamada " + file.bank + " no MONEO"); continue; }
        try {
          const parsed = parseCaixaAppPdf(await extractPdfItems(await downloadBytes(accessToken, file)));
          stageCaixaPdf(parsed, account.id, { dismissed, caixaAccountId, knownIds, knownDetails, detailKey }, categories, result, staged, pending);
        } catch (cause) {
          if (cause instanceof DriveAuthError) throw cause;
          result.problems.push(file.path + " / " + file.name + ": " + (cause instanceof Error ? cause.message : "erro de leitura"));
        }
      }

      const knownCards = new Set(data.cardEntries.map((entry) => entry.importKey));
      const cardAdditions: CardEntry[] = [];
      const csvFiles = found.files.filter((file) => file.kind === "csv");
      for (let index = 0; index < csvFiles.length; index++) {
        const file = csvFiles[index];
        setProgress("Lendo fatura " + (index + 1) + " de " + csvFiles.length + ": " + file.name);
        if (!/^nubank[_ -]/i.test(file.name)) { result.problems.push(file.path + " / " + file.name + ": por enquanto só faturas CSV do Nubank são reconhecidas"); continue; }
        try {
          stageNubankCsv(await downloadText(accessToken, file), knownCards, dismissed, result, cardAdditions);
        } catch (cause) {
          if (cause instanceof DriveAuthError) throw cause;
          result.problems.push(file.path + " / " + file.name + ": " + (cause instanceof Error ? cause.message : "erro de leitura"));
        }
      }

      if (!dryRun) applyImport(staged, pending, cardAdditions);
      setSummary(result);
    } catch (cause) {
      if (cause instanceof DriveAuthError) { saveToken(null); setError("A autorização do Google Drive expirou. Clique de novo no botão para reautorizar. Nada foi importado."); }
      else setError((cause instanceof Error ? cause.message : "Falha na importação.") + " Nada foi importado.");
    } finally {
      setRunning(false);
      setProgress("");
    }
  }

  const s = summary;
  const nothingNew = s && s.ofxNew + s.ofxPending + s.cardNew === 0;
  const status = <>
    {progress && <p role="status" className="mt-3 text-sm text-muted">{progress}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
    {s && <div className="mt-4 rounded-2xl border border-line bg-white/90 p-4 text-sm text-ink">
      <p className="font-semibold">{s.dryRun ? "Verificação concluída (nada foi importado)" : nothingNew ? "Tudo em dia: nenhuma movimentação nova" : "Importação concluída"}</p>
      {s.sent ? <p className="mt-1 break-words text-xs text-subtle">{s.sent.length === 1 ? s.sent[0] : s.sent.length + " arquivos enviados"}</p>
        : <p className="mt-1 text-xs text-subtle">Anos varridos: {s.years.join(", ")} · {s.files.length} arquivos encontrados</p>}
      <ul className="mt-3 space-y-1">
        <li>Extratos: <b>{s.ofxNew}</b> {s.dryRun ? "a importar" : "importadas"} · {s.ofxExisting} já estavam no MONEO · <b>{s.ofxPending}</b> {s.dryRun ? "iriam" : "foram"} para Pendentes verificação{s.ofxDismissed ? " · " + s.ofxDismissed + " descartadas por você antes (ignoradas)" : ""}</li>
        <li>Faturas: <b>{s.cardNew}</b> {s.dryRun ? "a importar" : "importadas"} · {s.cardExisting} já estavam no MONEO</li>
        {s.emptyFiles.length > 0 && <li className="text-xs text-subtle">{s.emptyFiles.length} extratos sem movimentações</li>}
      </ul>
      {!s.dryRun && s.ofxNew + s.cardNew > 0 && <p className="mt-2 text-xs text-muted">As novas movimentações já foram classificadas pelas suas regras quando possível. Revise as demais em Lançamentos.</p>}
      {s.missingFolders.length > 0 && <div className="mt-3 text-xs text-amber-800"><p className="font-semibold">Pastas não encontradas (ignoradas):</p><ul className="mt-1 list-disc pl-5">{s.missingFolders.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {s.problems.length > 0 && <div className="mt-3 text-xs text-amber-800"><p className="font-semibold">Arquivos não processados:</p><ul className="mt-1 list-disc pl-5">{s.problems.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul></div>}
      {s.files.length > 0 && <details className="mt-3 text-xs text-muted"><summary className="cursor-pointer font-medium text-muted">Ver arquivos encontrados</summary>
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">{s.files.map((file) => <li key={file.id} className="break-words">{file.path} / <span className="font-medium text-ink">{file.name}</span>{file.modifiedTime ? " · " + new Date(file.modifiedTime).toLocaleDateString("pt-BR") : ""}</li>)}</ul>
      </details>}
    </div>}
  </>;
  return (
    <>
    <section className="mt-5 surface p-6">
      <h2 className="text-xl font-semibold text-ink">Enviar arquivos do banco</h2>
      <p className="mt-2 max-w-2xl text-sm text-subtle">Funciona pelo celular: baixe o extrato ou a fatura no app do banco e envie aqui, quantas vezes quiser durante o mês. O que já está no MONEO é ignorado, então reenviar o mesmo período só traz o que for novo.</p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className={`rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white ${running ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
          {running && summarySource === "files" ? "Importando…" : "Escolher arquivos"}
          <input type="file" multiple accept=".ofx,.csv,.pdf,application/pdf,text/csv,application/x-ofx,application/vnd.intu.qfx" className="sr-only" disabled={running} onChange={(event) => { const list = event.currentTarget.files; void importFiles(list).finally(() => { event.target.value = ""; }); }} />
        </label>
        <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <span className="whitespace-nowrap">Conta do OFX</span>
          <select value={ofxAccountId} onChange={(event) => setOfxAccountId(event.target.value === "" ? "" : Number(event.target.value))} className="rounded-full border border-line bg-white/80 px-4 py-2.5 text-sm text-ink">
            <option value="">Reconhecer pelo arquivo</option>
            {props.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-subtle">Aceita OFX de conta (Caixa, Inter e Nubank são reconhecidos sozinhos; de outro banco, escolha a conta), PDF do extrato da Caixa (Extrato por Período) e CSV da fatura do Nubank. Movimentações sem identificador do banco ou iguais a algo já lançado vão para Pendentes verificação. O que você descartou ou excluiu não volta.</p>
      {summarySource === "files" && status}
    </section>
    <section className="mt-5 surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ink">Importar do Google Drive</h2>
          <p className="mt-2 max-w-2xl text-sm text-subtle">Varre as pastas {ROOT_FOLDER} / FINANCEIRO &lt;ano&gt; / EXTRATOS (Caixa, Inter, Nubank) e FATURAS de todos os anos e traz só o que ainda não está no MONEO. Nada do que já foi lançado, classificado ou conciliado é alterado.</p>
        </div>
        {connected && <button type="button" onClick={disconnect} className="text-xs font-medium text-muted">Desconectar Drive</button>}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" disabled={!sdkReady || running} onClick={() => start(false)} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{running && summarySource === "drive" ? "Importando…" : "Importar do Drive"}</button>
        <button type="button" disabled={!sdkReady || running} onClick={() => start(true)} className="rounded-full border border-line bg-white/80 px-5 py-3 text-sm font-medium text-ink disabled:opacity-50">Só verificar, sem importar</button>
      </div>
      <p className="mt-2 text-xs text-subtle">Na pasta da Caixa, além do OFX, vale o extrato em PDF do aplicativo (Extrato por Período), que traz o nome das pessoas nos Pix. A permissão do Google é só de leitura.</p>
      {summarySource === "drive" && status}
    </section>
    </>
  );
}
