// Normalização de texto para buscas e comparações (sem acentos, minúsculas).
// Cada variante preserva exatamente o comportamento dos pontos que a usam.

/** Remove acentos e diacríticos. */
export function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Sem acentos e em minúsculas. Não mexe em espaços (usado em buscas por trecho). */
export function foldText(value: string): string {
  return stripAccents(value).toLowerCase();
}

/** Sem acentos, minúsculas e sem espaços nas pontas. */
export function normalizeKey(value: string): string {
  return foldText(value).trim();
}

/** Sem acentos, minúsculas, espaços repetidos reduzidos a um e sem espaços nas pontas. */
export function normalizeLoose(value: string): string {
  return foldText(value).replace(/\s+/g, " ").trim();
}
