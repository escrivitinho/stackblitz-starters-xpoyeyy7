"use client";

import { useEffect, useState } from "react";

/**
 * Modo noturno. A escolha fica neste aparelho (localStorage), não no estado gravado no Supabase.
 * O script em app/layout.tsx aplica o tema antes da primeira pintura, para a tela não piscar clara.
 */
export const THEME_KEY = "moneo-theme";
export type Theme = "light" | "dark";

/** Roda no <head>, antes do React. O padrão é o modo noturno: só fica claro quem escolheu "Modo claro" neste aparelho. */
export const themeBootScript = `try{if(localStorage.getItem("${THEME_KEY}")!=="light")document.documentElement.dataset.theme="dark"}catch(e){document.documentElement.dataset.theme="dark"}`;

function readTheme(): Theme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => setTheme(readTheme()), []);
  function toggle() {
    const next: Theme = readTheme() === "dark" ? "light" : "dark";
    if (next === "dark") document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* aba privada: vale só até recarregar */ }
    setTheme(next);
  }
  return { theme, toggle };
}
