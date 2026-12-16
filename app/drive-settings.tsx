"use client";

import { useEffect, useRef, useState } from "react";
import type { Transaction } from "./transactions";
import type { CardEntry } from "./cards-manager";
import { analyzeFile, importAnalyzed, rememberDestinations, type DestinationMemory, accountDestination, cardDestination, type Destination, type FileAnalysis } from "./lib/file-analysis";
import { extractPdfItems, parseCaixaAppPdf } from "./lib/caixa-pdf";
import { nubankCard } from "./lib/cards";
import { MAX_FILE_BYTES, buildKnown, decodeText, stageCaixaPdf, stageNubankCsv, stageOfx, withNewIds, type ImportData, type ImportSummary as Summary } from "./lib/bank-import";

export { ofxImportKey, caixaImportId, isLegacyCaixaId } from "./lib/bank-import";

const CLIENT_ID = "268082285521-ibocgv8kmj8rsgvthd8svjlvp6cg8knm.apps.googleusercontent.com";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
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


type DriveItem = { id: string; name: string; mimeType?: string; size?: string; modifiedTime?: string };
type SourceFolder = { id: string; path: string; kind: "ofx" | "csv"; bank?: string };
type FileKind = "ofx" | "csv" | "pdf";
type DriveFile = { id: string; name: string; size?: string; modifiedTime?: string; path: string; kind: FileKind; bank?: string };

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



type Props = ImportData & {
  onImport: (items: Transaction[]) => void;
  onPending: (items: Transaction[]) => void;
  onCardImport: (items: CardEntry[]) => void;
  /** Destino escolhido para cada tipo de arquivo, gravado com os dados. */
  importDestinations: DestinationMemory;
  onImportDestinations: (memory: DestinationMemory) => void;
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
  /** Arquivos lidos esperando você conferir o destino. */
  const [review, setReview] = useState<Array<{ analysis: FileAnalysis; destination?: Destination }> | null>(null);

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


  function applyImport(staged: Transaction[], pending: Transaction[], cardAdditions: CardEntry[], needsIds = true) {
    // Tudo é aplicado só no fim, de uma vez: uma falha no meio não deixa importação pela metade.
    const current = latest.current;
    const ready = needsIds ? withNewIds(current, staged, pending) : { staged, pending };
    if (ready.staged.length) current.onImport(ready.staged);
    if (ready.pending.length) current.onPending(ready.pending);
    if (cardAdditions.length) current.onCardImport(cardAdditions);
  }

  /**
   * Envio direto de arquivos do banco, pensado para o celular: OFX de conta, PDF do extrato da Caixa e CSV da fatura Nubank.
   * Usa as mesmas chaves da varredura do Drive, então reenviar o mesmo período só traz o que for novo.
   */
  async function importFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length || running) return;
    setRunning(true); setSummary(null); setSummarySource("files"); setError(""); setReview(null);
    try {
      const analyzed: Array<{ analysis: FileAnalysis; destination?: Destination }> = [];
      for (let index = 0; index < files.length; index++) {
        setProgress("Lendo " + (index + 1) + " de " + files.length + ": " + files[index].name);
        const analysis = await analyzeFile(files[index].name, await files[index].arrayBuffer(), latest.current.accounts, latest.current.cards, latest.current.importDestinations);
        analyzed.push({ analysis, destination: analysis.suggestion });
      }
      setReview(analyzed);
    } catch (cause) {
      setError("Não foi possível ler os arquivos: " + (cause instanceof Error ? cause.message : "erro de leitura") + ".");
    } finally {
      setRunning(false); setProgress("");
    }
  }

  /** Importa depois da conferência e lembra o destino escolhido para cada tipo de arquivo. */
  function confirmReview() {
    if (!review) return;
    const memory = rememberDestinations(latest.current.importDestinations, review.map((item) => ({ fingerprint: item.analysis.fingerprint, destination: item.destination })));
    if (memory !== latest.current.importDestinations) props.onImportDestinations(memory);
    const read = importAnalyzed(review.filter((item) => !item.analysis.error), latest.current);
    read.result.problems.push(...review.filter((item) => item.analysis.error).map((item) => item.analysis.name + ": " + item.analysis.error));
    applyImport(read.staged, read.pending, read.cardAdditions, false);
    setSummary(read.result);
    setReview(null);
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
        const nubank = nubankCard(data.cards);
        if (!nubank) { result.problems.push(file.path + " / " + file.name + ": cadastre o cartão do Nubank em Cartões"); continue; }
        try {
          stageNubankCsv(await downloadText(accessToken, file), knownCards, dismissed, result, cardAdditions, nubank.name);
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
      {s.sent ? (s.perFile?.length ? <ul className="mt-1 space-y-0.5">{s.perFile.map((line, index) => <li key={index} className="break-words text-xs text-subtle">{line}</li>)}</ul> : <p className="mt-1 break-words text-xs text-subtle">{s.sent.length === 1 ? s.sent[0] : s.sent.length + " arquivos enviados"}</p>)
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
          <input type="file" multiple className="sr-only" disabled={running} onChange={(event) => { const list = event.currentTarget.files; void importFiles(list).finally(() => { event.target.value = ""; }); }} />
        </label>
      </div>
      <p className="mt-2 text-xs text-subtle">Aceita OFX de qualquer banco (extrato de conta ou fatura de cartão), CSV de qualquer banco e o PDF do extrato da Caixa. Antes de importar, você confere de qual conta ou cartão é cada arquivo; a escolha fica lembrada neste aparelho. Movimentações iguais a algo já lançado vão para Pendentes verificação. O que você descartou ou excluiu não volta.</p>
      {review && <div className="mt-4 rounded-[16px] border border-line bg-white/90 p-4">
        <p className="text-sm font-semibold text-ink">Confira antes de importar</p>
        <ul className="mt-2 divide-y divide-line">
          {review.map((item, index) => (
            <li key={index} className="py-3">
              <p className="break-words text-xs text-muted">{item.analysis.name}</p>
              <p className="text-sm font-medium text-ink">{item.analysis.label}</p>
              {item.analysis.error ? <p className="mt-1 text-xs text-rose-600">Fica de fora: {item.analysis.error}.</p> : <>
                <p className="text-xs text-subtle">{item.analysis.detail}</p>
                <select aria-label={"Destino de " + item.analysis.name} value={item.destination ?? ""} onChange={(event) => { const value = event.target.value || undefined; setReview((current) => current && current.map((entry, position) => position === index ? { ...entry, destination: value } : entry)); }}
                  className={`mt-2 w-full max-w-sm rounded-full border bg-white/80 px-4 py-2.5 text-sm text-ink ${item.destination ? "border-line" : "border-amber-400"}`}>
                  <option value="">{item.analysis.accepts === "card" ? "De qual cartão é?" : item.analysis.accepts === "both" ? "De qual conta ou cartão é?" : "De qual conta é?"}</option>
                  {item.analysis.accepts !== "card" && <optgroup label="Contas">{[...props.accounts].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")).map((account) => <option key={account.id} value={accountDestination(account.id)}>{account.name}</option>)}</optgroup>}
                  {item.analysis.accepts !== "account" && <optgroup label="Cartões">{props.cards.map((card) => <option key={card.name} value={cardDestination(card.name)}>{card.name}</option>)}</optgroup>}
                </select>
              </>}
            </li>
          ))}
        </ul>
        {(() => {
          const readable = review.filter((item) => !item.analysis.error);
          const missing = readable.filter((item) => !item.destination).length;
          return <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={!readable.length || missing > 0} onClick={confirmReview} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
              {missing > 0 ? "Escolha o destino de " + missing + (missing === 1 ? " arquivo" : " arquivos") : "Importar " + readable.length + (readable.length === 1 ? " arquivo" : " arquivos")}
            </button>
            <button type="button" onClick={() => setReview(null)} className="text-sm font-medium text-muted">Cancelar</button>
          </div>;
        })()}
      </div>}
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
