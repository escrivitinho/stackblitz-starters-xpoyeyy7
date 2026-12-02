"use client";
import { useEffect, useRef, useState } from "react";
import { PREVIEW_PARAM, PREVIEW_VALUE } from "./preview";

const WIDTH = 390, HEIGHT = 844, BEZEL = 14;

/** Moldura de celular com o próprio MONEO dentro, para ver o layout de celular sem sair do computador. */
export default function MobilePreview({ onClose }: { onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const frame = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() => window.location.pathname + "?" + PREVIEW_PARAM + "=" + PREVIEW_VALUE + window.location.hash);
  useEffect(() => {
    const fit = () => setScale(Math.min(1, (window.innerHeight - 110) / (HEIGHT + BEZEL * 2)));
    fit();
    window.addEventListener("resize", fit);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("resize", fit); window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-4 bg-[rgba(20,30,48,0.35)] backdrop-blur-[6px]" onClick={onClose} role="dialog" aria-modal="true" aria-label="Pré-visualização do celular">
      <div className="glass-strong flex items-center gap-2 rounded-full p-1.5 pl-4 text-[13px] text-ink" onClick={(event) => event.stopPropagation()}>
        <span className="font-semibold">Visualização de celular</span>
        <span className="text-muted">· só para olhar, nada é salvo</span>
        <button type="button" onClick={() => frame.current?.contentWindow?.location.reload()} className="rounded-full border border-line bg-white/80 px-3 py-1.5 text-[12px] font-medium">Recarregar</button>
        <button type="button" onClick={onClose} className="rounded-full bg-primary px-4 py-1.5 text-[12px] font-semibold text-white">Fechar</button>
      </div>
      <div onClick={(event) => event.stopPropagation()} style={{ width: (WIDTH + BEZEL * 2) * scale, height: (HEIGHT + BEZEL * 2) * scale }}>
        <div className="origin-top-left rounded-[58px] bg-[#1c2230] shadow-[0_30px_80px_rgba(20,30,48,0.45),inset_0_0_0_2px_rgba(255,255,255,0.08)]" style={{ width: WIDTH + BEZEL * 2, height: HEIGHT + BEZEL * 2, padding: BEZEL, transform: `scale(${scale})` }}>
          <iframe ref={frame} src={src} title="MONEO no celular" className="h-full w-full rounded-[44px] bg-white" style={{ width: WIDTH, height: HEIGHT }} />
        </div>
      </div>
    </div>
  );
}
