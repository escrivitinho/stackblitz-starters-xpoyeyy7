"use client";
import { useEffect, useState } from "react";
import { saveState } from "./save-state";

const CURRENT = process.env.NEXT_PUBLIC_APP_VERSION || "";

/**
 * Quando uma versão nova do MONEO é publicada com esta aba aberta, a página se atualiza sozinha assim
 * que for seguro: tudo salvo no Supabase, nenhum campo em edição e um tempo sem mexer (ou ao voltar
 * para a aba). Enquanto não for seguro, mostra o aviso com o botão. Confere a cada minuto e ao voltar
 * para a aba. Sem versão conhecida (ambiente local), não faz nada.
 */
const IDLE_MS = 90 * 1000;
export default function UpdateNotice() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!CURRENT) return;
    let stopped = false, found = "", lastActivity = Date.now();
    // Uma tentativa automática por versão: se a página recarregada ainda vier antiga (cache), fica só o aviso.
    const triedFor = () => { try { return sessionStorage.getItem("moneo-auto-update") || ""; } catch { return ""; } };
    const editing = () => {
      const el = document.activeElement as HTMLElement | null;
      return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
    };
    const safe = (returning: boolean) => !saveState.pending && !saveState.error && !editing() && (returning || Date.now() - lastActivity >= IDLE_MS);
    const tryReload = (returning = false) => {
      if (!found || triedFor() === found || !safe(returning)) return;
      try { sessionStorage.setItem("moneo-auto-update", found); } catch { return; }
      window.location.reload();
    };
    async function check(returning = false) {
      if (stopped || document.visibilityState !== "visible") return;
      if (!found) {
        try {
          const response = await fetch("/api/version", { cache: "no-store" });
          if (!response.ok) return;
          const { version } = await response.json() as { version?: string };
          if (version && version !== CURRENT) { found = version; setAvailable(true); }
        } catch { /* sem conexão: tenta de novo depois */ return; }
      }
      tryReload(returning);
    }
    void check();
    const activity = () => { lastActivity = Date.now(); };
    const onVisible = () => { if (document.visibilityState === "visible") void check(true); };
    document.addEventListener("visibilitychange", onVisible);
    for (const name of ["pointerdown", "keydown", "input", "wheel", "touchstart"]) window.addEventListener(name, activity, { passive: true });
    const timer = window.setInterval(() => { void check(); }, 60 * 1000);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      for (const name of ["pointerdown", "keydown", "input", "wheel", "touchstart"]) window.removeEventListener(name, activity);
      window.clearInterval(timer);
    };
  }, []);
  if (!available) return null;
  return (
    <div role="status" style={{ top: "max(12px, env(safe-area-inset-top))" }} className="glass-strong fixed left-1/2 z-[60] flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center gap-3 rounded-full py-2 pl-4 pr-2 text-[13px] text-ink">
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-primary" />
      <span className="min-w-0 flex-1">Nova versão do MONEO. Atualiza sozinho quando você parar de editar.</span>
      <button type="button" onClick={() => window.location.reload()} className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-[13px] font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Atualizar agora</button>
    </div>
  );
}
