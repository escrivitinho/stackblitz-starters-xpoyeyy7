"use client";

import { useEffect, useState } from "react";
import { cloudKey, inboxUploadEndpoint, inboxRpc, newInboxKey } from "./lib/inbox";

type Status = { key_created_at: string | null; pending: number };
type LogRow = { id: string; filename: string; size_bytes: number | null; kind: string | null; received_at: string; imported_at: string | null; outcome: string | null; error: string | null; waiting: boolean };

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Situação de um envio no histórico: chegou e foi importado, chegou e espera, ou foi recusado. */
function LogItem({ row }: { row: LogRow }) {
  const state = row.error ? { label: "Recusado", tone: "border-rose-200/70 bg-rose-50/70 text-rose-700" }
    : row.imported_at ? { label: "Importado", tone: "border-emerald-200/70 bg-emerald-50/90 text-emerald-700" }
    : row.waiting ? { label: "Esperando", tone: "border-amber-200/70 bg-amber-50/70 text-amber-800" }
    : { label: "Sem resultado", tone: "border-line bg-white/80 text-muted" };
  const detail = row.error ? "Motivo: " + row.error
    : row.imported_at ? (row.outcome || "importado") + " · importado em " + when(row.imported_at)
    : row.waiting ? "Chegou. Será importado quando você abrir o MONEO."
    : "Saiu da caixa sem resultado anotado.";
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span className={`mt-0.5 shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${state.tone}`}>{state.label}</span>
      <div className="min-w-0">
        <p className="text-sm text-ink">{when(row.received_at)}{row.kind ? " · " + row.kind : ""}{row.size_bytes ? " · " + Math.max(1, Math.round(row.size_bytes / 1024)) + " KB" : ""}</p>
        <p className="break-words text-xs text-muted">{detail}</p>
      </div>
    </li>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  }
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-muted">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-xl border border-line bg-white/80 px-3 py-2 text-xs text-ink">{value}</code>
        <button type="button" onClick={copy} className="shrink-0 rounded-full border border-line bg-white/80 px-4 py-2 text-xs font-medium text-ink">{copied ? "Copiado" : "Copiar"}</button>
      </div>
    </div>
  );
}

/** Configurações › Atalho do iPhone: liga a caixa de entrada e explica como montar o Atalho. */
export default function ShortcutSettings({ token, onCheckNow }: { token: string; onCheckNow: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [newKey, setNewKey] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [log, setLog] = useState<LogRow[] | null>(null);

  async function refresh() {
    try {
      const [nextStatus, nextLog] = await Promise.all([inboxRpc<Status>(token, "moneo_inbox_status"), inboxRpc<LogRow[]>(token, "moneo_inbox_log_list")]);
      setStatus(nextStatus); setLog(nextLog ?? []); setError("");
    }
    catch (cause) { setError("Não deu para consultar a caixa de entrada: " + (cause instanceof Error ? cause.message : "erro") + "."); }
  }
  useEffect(() => {
    if (!token) return;
    void refresh();
    // Com a tela aberta, o histórico se atualiza sozinho (por exemplo, logo depois de um envio pelo iPhone).
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15_000);
    return () => window.clearInterval(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function generate() {
    if (status?.key_created_at && !confirmReplace) { setConfirmReplace(true); return; }
    setBusy(true); setError(""); setConfirmReplace(false);
    try {
      const { key, hash } = await newInboxKey();
      await inboxRpc(token, "moneo_inbox_set_key", { p_key_hash: hash });
      setNewKey(key);
      await refresh();
    } catch (cause) { setError("Não deu para gerar a chave: " + (cause instanceof Error ? cause.message : "erro") + "."); }
    finally { setBusy(false); }
  }
  async function revoke() {
    setBusy(true); setError("");
    try { await inboxRpc(token, "moneo_inbox_revoke_key"); setNewKey(""); await refresh(); }
    catch (cause) { setError("Não deu para desligar: " + (cause instanceof Error ? cause.message : "erro") + "."); }
    finally { setBusy(false); }
  }

  const on = Boolean(status?.key_created_at);
  return (
    <div className="surface p-6">
      <h2 className="text-xl font-semibold text-ink">Atalho do iPhone</h2>
      <p className="mt-2 max-w-2xl text-sm text-subtle">Mande o extrato ou a fatura direto do app do banco pelo menu Compartilhar. O arquivo fica na caixa de entrada do MONEO e é importado na próxima vez que você abrir o app, com as mesmas regras da Central de Importações.</p>
      <p className="mt-4 text-sm text-ink">
        {status === null ? "Consultando…" : on ? <>Ligado desde {new Date(status.key_created_at!).toLocaleDateString("pt-BR")}.</> : "Desligado: nenhuma chave gerada."}
        {status && status.pending > 0 && <> {status.pending} arquivo(s) esperando na caixa de entrada.</>}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || status === null} onClick={generate} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
          {confirmReplace ? "Confirmar: a chave atual para de funcionar" : on ? "Gerar nova chave" : "Gerar chave do Atalho"}
        </button>
        {confirmReplace && <button type="button" onClick={() => setConfirmReplace(false)} className="text-sm font-medium text-muted">Cancelar</button>}
        {on && !confirmReplace && <button type="button" disabled={busy} onClick={revoke} className="rounded-full border border-line bg-white/80 px-5 py-3 text-sm font-medium text-ink disabled:opacity-50">Desligar Atalho</button>}
        <button type="button" onClick={() => { onCheckNow(); setTimeout(() => void refresh(), 4000); }} className="rounded-full border border-line bg-white/80 px-5 py-3 text-sm font-medium text-ink">Importar caixa de entrada agora</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
      {newKey && <div className="mt-4 rounded-[16px] border border-amber-200/70 bg-amber-50/70 p-4">
        <p className="text-sm font-semibold text-ink">Sua chave, mostrada só agora</p>
        <p className="mt-1 text-xs text-muted">Copie para o Atalho (passo 3, cabeçalho x-moneo-chave). O MONEO não guarda a chave, só uma impressão dela: se perder, gere outra. Quem tiver a chave consegue mandar arquivos para a sua caixa de entrada, mas não consegue ler nada.</p>
        <CopyField label="Chave do Atalho" value={newKey} />
      </div>}
      <div className="mt-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-ink">Últimos envios</h3>
          <button type="button" onClick={() => void refresh()} className="text-xs font-medium text-muted">Atualizar</button>
        </div>
        {log === null ? <p className="mt-2 text-sm text-muted">Consultando…</p>
          : log.length === 0 ? <p className="mt-2 text-sm text-muted">Nenhum envio registrado ainda. Cada envio pelo Atalho aparece aqui, inclusive os recusados, com o motivo.</p>
          : <ul className="mt-1 divide-y divide-line">{log.map((row) => <LogItem key={row.id} row={row} />)}</ul>}
      </div>
      <details className="mt-5 text-sm text-ink">
        <summary className="cursor-pointer font-semibold">Como montar o Atalho (uma vez só)</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted">
          <li>No iPhone, abra o app <b className="text-ink">Atalhos</b>, toque em <b className="text-ink">+</b> e dê o nome <b className="text-ink">Enviar ao MONEO</b>.</li>
          <li>Nos detalhes do atalho (ícone <b className="text-ink">ⓘ</b>), ligue <b className="text-ink">Mostrar na Folha de Compartilhamento</b> e deixe aceitar <b className="text-ink">Arquivos</b> e <b className="text-ink">PDFs</b>.</li>
          <li>Adicione a ação <b className="text-ink">Obter Conteúdo do URL</b> e cole o endereço abaixo. Toque em <b className="text-ink">Mostrar Mais</b>:
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>Método: <b className="text-ink">POST</b>.</li>
              <li>Cabeçalhos, três (nome e valor abaixo): <b className="text-ink">apikey</b>, <b className="text-ink">x-moneo-chave</b> com a sua chave e <b className="text-ink">Content-Type</b>.</li>
              <li>Corpo da Solicitação: <b className="text-ink">Arquivo</b>, e escolha <b className="text-ink">Entrada do Atalho</b>.</li>
            </ul>
          </li>
          <li>Adicione <b className="text-ink">Mostrar Notificação</b> com o <b className="text-ink">Conteúdo do URL</b>. Deve aparecer &quot;Recebido pelo MONEO&quot;. Se aparecer &quot;Não recebido&quot;, o motivo vem junto e também fica em Últimos envios.</li>
          <li>Para usar: no app do banco, gere o extrato (OFX, PDF da Caixa ou CSV da fatura Nubank), toque em Compartilhar e escolha <b className="text-ink">Enviar ao MONEO</b>. Um arquivo por vez.</li>
        </ol>
        <CopyField label="Endereço (URL)" value={inboxUploadEndpoint} />
        <CopyField label="Cabeçalho 1: apikey (chave pública do app, não é segredo)" value={cloudKey} />
        <CopyField label="Cabeçalho 2: nome" value="x-moneo-chave" />
        <p className="mt-1 text-xs text-subtle">O valor do cabeçalho 2 é a sua chave, mostrada só quando você a gera. Se não tiver mais, gere outra e troque no Atalho.</p>
        <CopyField label="Cabeçalho 3: Content-Type, valor" value="application/octet-stream" />
      </details>
    </div>
  );
}
