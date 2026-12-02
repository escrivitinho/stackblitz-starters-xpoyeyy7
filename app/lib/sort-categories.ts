import type { Category } from "../categories-manager";

/** Compara nomes em ordem alfabética, ignorando maiúsculas e acentos. */
export const byName = (a: string, b: string) => a.localeCompare(b, "pt-BR", { sensitivity: "base" });

/** Cópia das categorias, e de suas subcategorias, em ordem alfabética. Só para exibição: os dados salvos não mudam. */
export function sortCategories<T extends Category>(categories: T[]): T[] {
  return [...categories]
    .sort((a, b) => byName(a.name, b.name))
    .map((category) => ({ ...category, subcategories: [...category.subcategories].sort((a, b) => byName(a.name, b.name)) }));
}
