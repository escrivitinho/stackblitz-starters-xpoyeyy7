"use client";

import { useEffect, useRef, useState } from "react";
import { isMobilePreview } from "./preview";
import { saveState } from "./save-state";

/**
 * Sincronização do estado do MONEO com o Supabase.
 *
 * Todo o estado é um JSON único na tabela `moneo_app_state`, gravado pela RPC
 * `moneo_save_app_state` com controle de revisão: o banco só aceita a gravação
 * se a revisão esperada for a atual, o que impede sobrescrever alterações feitas
 * em outra sessão. Este módulo cuida só do transporte (carregar, gravar em fila,
 * bloquear após erro). O significado de cada campo fica em `app/page.tsx`.
 */

export type StoredState = Record<string, unknown>;

const cloudUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const cloudKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** O banco recusou a gravação (revisão desatualizada, permissão, etc.). */
class SaveRejected extends Error {
  constructor(public status: number, public details: string) {
    super("HTTP " + status);
  }
}

async function saveRemote(token: string, expectedRevision: number | null, payload: unknown): Promise<number> {
  const response = await fetch(cloudUrl + "/rest/v1/rpc/moneo_save_app_state", {
    method: "POST",
    headers: { apikey: cloudKey || "", Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ p_expected_revision: expectedRevision, p_payload: payload }),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new SaveRejected(response.status, details.message || "");
  }
  return await response.json() as number;
}

type Options = {
  /** Token de acesso do usuário. No login, carrega o estado; a cada renovação, recarrega só se nada estiver pendente. */
  token: string;
  /** Estado atual serializado. Cada mudança agenda uma gravação. */
  payload: string;
  /** Aplica o estado vindo do banco. Retorna true se a carga mudou dados e precisa ser gravada de volta. */
  applyLoaded: (stored: StoredState) => boolean;
  /** Chamado após cada gravação automática confirmada pelo banco. */
  onSaved: () => void;
};

export function useCloudState({ token, payload, applyLoaded, onSaved }: Options) {
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState("Conectando ao banco online…");
  const [error, setError] = useState("");
  const revision = useRef<number | null>(null);
  const saving = useRef(false);
  const queued = useRef<string | null>(null);
  const blocked = useRef(false);
  /** Último estado enviado ou confirmado. null = carga inicial ainda não comparada. */
  const lastPayload = useRef<string | null>(null);

  /** Estado atual, lido por tarefas assíncronas que precisam saber se algo mudou enquanto esperavam. */
  const currentPayload = useRef(payload);
  currentPayload.current = payload;
  /** Nada esperando para ser gravado nem sendo gravado, e nenhum erro. */
  const isIdle = () => !blocked.current && !saving.current && !queued.current && lastPayload.current === currentPayload.current;

  useEffect(() => {
    if (!token || !cloudUrl || !cloudKey) return;
    // A primeira carga acontece no login. Depois, o token muda a cada renovação da sessão (cerca de 1 h):
    // aproveitamos para trazer alterações feitas em outro aparelho, mas só se não houver nada pendente aqui.
    const isRefresh = revision.current !== null;
    if (isRefresh && !isIdle()) return;
    const startPayload = currentPayload.current;
    const startRevision = revision.current;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(cloudUrl + "/rest/v1/moneo_app_state?select=payload,revision", { headers: { apikey: cloudKey || "", Authorization: "Bearer " + token }, cache: "no-store" });
        if (!response.ok) throw new Error("Falha ao carregar estado online (HTTP " + response.status + ").");
        const rows = await response.json();
        if (cancelled) return;
        // Se você editou algo enquanto a recarga esperava o banco, vale o que está na tela:
        // a gravação seguinte usa a revisão conhecida e o banco recusa se houver conflito.
        if (isRefresh && (!isIdle() || currentPayload.current !== startPayload || revision.current !== startRevision)) return;
        if (rows.length !== 1) throw new Error("Estado online não inicializado. Use o botão de preparação do backup antes de continuar.");
        const stored = rows[0].payload as StoredState;
        if (!stored || typeof stored !== "object" || !Array.isArray(stored.accounts) || !Array.isArray(stored.transactions) || !Array.isArray(stored.categories))
          throw new Error("Estado online incompleto. Nenhuma alteração foi feita.");
        if (applyLoaded(stored)) lastPayload.current = "migration-pending";
        revision.current = rows[0].revision;
        setStatus("Dados carregados do Supabase");
        setLoaded(true);
      } catch (e) {
        // Falha numa recarga de rotina (rede instável, por exemplo) não trava o app: os dados da tela continuam válidos.
        if (isRefresh) return;
        if (!cancelled) { blocked.current = true; setError(e instanceof Error ? e.message : "Não foi possível carregar dados online."); setStatus("Conexão interrompida"); }
      }
    }
    void load();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    // Na pré-visualização do celular nada é gravado: quem salva é a janela principal.
    if (!loaded || blocked.current || !cloudUrl || !cloudKey || revision.current === null || isMobilePreview()) return;
    // A carga inicial não deve disparar gravação.
    if (lastPayload.current === null) { lastPayload.current = payload; return; }
    if (lastPayload.current === payload) return;
    lastPayload.current = payload;
    queued.current = payload;
    saveState.pending = true;
    const timer = window.setTimeout(() => { void flush(); }, 600);
    return () => window.clearTimeout(timer);
    async function flush() {
      if (saving.current || blocked.current) return;
      saving.current = true;
      try {
        while (queued.current && !blocked.current) {
          const next = queued.current;
          queued.current = null;
          setStatus("Salvando no Supabase…");
          try {
            revision.current = await saveRemote(token, revision.current, JSON.parse(next));
          } catch (e) {
            if (e instanceof SaveRejected) throw new Error("Alterações não confirmadas no banco (HTTP " + e.status + "). " + e.details);
            throw e;
          }
          onSaved();
          setStatus("Salvo no Supabase");
        }
        if (!queued.current) saveState.pending = false;
      } catch (e) {
        blocked.current = true;
        saveState.error = true;
        setStatus("Erro ao salvar");
        setError((e instanceof Error ? e.message : "Falha ao salvar") + ". Não continue editando; preserve esta aba e recarregue somente após conferir os dados.");
      } finally { saving.current = false; }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, loaded]);

  /** Lança um erro explicando por que não dá para restaurar um backup agora. */
  function assertCanRestore() {
    if (isMobilePreview()) throw new Error("Na pré-visualização do celular nada é salvo. Restaure o backup na janela principal.");
    if (!cloudUrl || !cloudKey || revision.current === null) throw new Error("Banco online não carregado. Recarregue a página antes de restaurar.");
    if (blocked.current) throw new Error("O salvamento online está interrompido por um erro anterior. Recarregue a página e confira os dados antes de restaurar.");
    if (saving.current || queued.current || lastPayload.current !== payload) throw new Error("Há alterações sendo salvas no Supabase. Aguarde a mensagem \"Salvo no Supabase\" e tente de novo.");
  }

  /**
   * Grava um backup restaurado. Só retorna depois da confirmação do banco;
   * a tela deve ser atualizada pelo chamador em seguida, com o mesmo conteúdo de `restoredPayload`.
   */
  async function saveRestored(restored: unknown, restoredPayload: string) {
    saving.current = true;
    setStatus("Salvando no Supabase…");
    try {
      try {
        revision.current = await saveRemote(token, revision.current, restored);
      } catch (e) {
        if (e instanceof SaveRejected) throw new Error("O Supabase não confirmou a restauração (HTTP " + e.status + "). " + e.details + " Nenhum dado foi alterado.");
        throw e;
      } finally {
        saving.current = false;
      }
    } catch (e) {
      setStatus("Restauração não aplicada");
      throw e;
    }
    lastPayload.current = restoredPayload;
  }

  return {
    loaded,
    status,
    setStatus,
    error,
    /** Lido durante a renderização: o erro que bloqueia também muda `error`, o que força nova renderização. */
    blocked: blocked.current,
    assertCanRestore,
    saveRestored,
  };
}
