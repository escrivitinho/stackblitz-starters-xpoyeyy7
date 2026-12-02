"use client";
import { useEffect, useState } from "react";

const CURRENT = process.env.NEXT_PUBLIC_APP_VERSION || "";

/**
 * Avisa quando uma versão nova do MONEO foi publicada enquanto esta aba estava aberta.
 * Confere ao voltar para a aba e a cada 10 minutos. Sem versão conhecida (ambiente local), não faz nada.
 */
export default function UpdateNotice() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!CURRENT) return;
    let stopped = false;
    async function check() {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        if (!response.ok) return;
        const { version } = await response.json() as { version?: string };
        if (version && version !== CURRENT) setAvailable(true);
      } catch { /* sem conexão: tenta de novo depois */ }
    }
    void check();
    const onVisible = () => { void check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const timer = window.setInterval(check, 10 * 60 * 1000);
    return () => { stopped = true; document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", onVisible); window.clearInterval(timer); };
  }, []);
  if (!available) return null;
  return (
    <div role="status" style={{ top: "max(12px, env(safe-area-inset-top))" }} className="glass-strong fixed left-1/2 z-[60] flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center gap-3 rounded-full py-2 pl-4 pr-2 text-[13px] text-ink">
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-primary" />
      <span className="min-w-0 flex-1">Nova versão do MONEO disponível.</span>
      <button type="button" onClick={() => window.location.reload()} className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-[13px] font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Atualizar</button>
    </div>
  );
}
