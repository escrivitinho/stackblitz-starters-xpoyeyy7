"use client";

import { useCallback, useEffect, useRef } from "react";
import { isMobilePreview } from "./preview";
import { saveState } from "./save-state";
import type { BankFile } from "./bank-import";

/**
 * Caixa de entrada do Atalho do iPhone (tabelas e funções em supabase/caixa-de-entrada.sql).
 * O Atalho manda o arquivo do banco para `moneo_inbox_upload` com a chave gerada em Configurações.
 * Ao abrir o MONEO, ou ao voltar para ele, os arquivos são importados com as regras de sempre
 * e só saem da caixa depois que a importação foi gravada no banco.
 */

export const cloudUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") || "";
export const cloudKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
/** O Atalho manda o arquivo cru para cá, com a chave no cabeçalho x-moneo-chave. (`moneo_inbox_put`, com JSON e Base64, continua valendo.) */
export const inboxUploadEndpoint = cloudUrl + "/rest/v1/rpc/moneo_inbox_upload";

export async function inboxRpc<T>(token: string, name: string, body: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(cloudUrl + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: cloudKey, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({})) as { message?: string };
    throw new Error(details.message || "HTTP " + response.status);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Chave nova para o Atalho: 32 bytes aleatórios em hexadecimal. O banco guarda só o SHA-256. */
export async function newInboxKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { key, hash };
}

function base64ToBuffer(content: string): ArrayBuffer {
  try {
    const binary = atob(content.replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  } catch {
    // Conteúdo estragado vira arquivo vazio: a importação o lista como "formato não reconhecido".
    return new ArrayBuffer(0);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Espera a gravação no Supabase terminar. false se deu erro ou demorou demais. */
async function waitUntilSaved() {
  await sleep(1500);
  for (let waited = 0; waited < 120_000; waited += 500) {
    if (saveState.error) return false;
    if (!saveState.pending) return true;
    await sleep(500);
  }
  return false;
}

type Row = { id: string; filename: string; content: string; created_at: string };

type Options = {
  token: string;
  /** Estado carregado e gravação funcionando. */
  ready: boolean;
  /** Importa os arquivos e devolve a mensagem para o aviso e o resultado de cada arquivo, na mesma ordem. */
  importFiles: (files: BankFile[]) => Promise<{ message: string; results: string[] }>;
  notify: (message: string) => void;
};

export function useInbox({ token, ready, importFiles, notify }: Options) {
  const running = useRef(false);
  const lastCheck = useRef(0);
  const latest = useRef({ token, ready, importFiles, notify });
  latest.current = { token, ready, importFiles, notify };

  const check = useCallback(async (force = false) => {
    const current = latest.current;
    if (!current.token || !current.ready || !cloudUrl || isMobilePreview() || running.current || saveState.error) return;
    if (!force && Date.now() - lastCheck.current < 20_000) return;
    running.current = true;
    lastCheck.current = Date.now();
    try {
      const rows = await inboxRpc<Row[]>(current.token, "moneo_inbox_claim");
      if (!rows?.length) { if (force) current.notify("Caixa de entrada vazia."); return; }
      const files = rows.map((row) => ({ name: row.filename, buffer: base64ToBuffer(row.content) }));
      const { message, results } = await current.importFiles(files);
      current.notify(message);
      // Só apaga da caixa depois de gravado. Se não gravar, os arquivos voltam em 10 minutos e as chaves evitam duplicar.
      // O resultado de cada arquivo fica no histórico (Configurações › Atalho do iPhone).
      const p_results = Object.fromEntries(rows.map((row, index) => [row.id, results[index] ?? "importado"]));
      if (await waitUntilSaved()) await inboxRpc(latest.current.token, "moneo_inbox_done", { p_ids: rows.map((row) => row.id), p_results });
    } catch (cause) {
      if (force) current.notify("Não deu para ler a caixa de entrada: " + (cause instanceof Error ? cause.message : "erro") + ".");
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    if (!token || !ready) return;
    void check();
    // Ao voltar para o MONEO depois de compartilhar um extrato no app do banco.
    const onReturn = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => { document.removeEventListener("visibilitychange", onReturn); window.removeEventListener("focus", onReturn); };
  }, [token, ready, check]);

  return { checkNow: () => check(true) };
}
