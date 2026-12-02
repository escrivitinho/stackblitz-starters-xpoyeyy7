/**
 * Pré-visualização do celular: o próprio MONEO aberto numa moldura de celular dentro do computador.
 * Nesse modo ele só mostra: não grava no Supabase nem renova o login, para não atrapalhar a janela principal.
 */
export const PREVIEW_PARAM = "preview";
export const PREVIEW_VALUE = "celular";

export function isMobilePreview(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get(PREVIEW_PARAM) === PREVIEW_VALUE;
}
