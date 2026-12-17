import type { Transaction } from "../transactions";
import type { Category } from "../categories-manager";
import { normalizeKey } from "./text";

/**
 * Lado das categorias que um lançamento usa: receita comum e repasse (despesa que abate receita) usam
 * categorias de receita; despesa comum e reembolso (receita que abate despesa), de despesa.
 */
export function categorySide(t: Pick<Transaction, "type"> & { isPassThrough?: boolean; isReimbursement?: boolean }): "income" | "expense" | "transfer" {
  if (t.type === "transfer") return "transfer";
  if (t.type === "expense") return t.isPassThrough ? "income" : "expense";
  return t.isReimbursement ? "expense" : "income";
}

/**
 * Categoria de um lançamento. Há nomes repetidos entre tipos ("Outros" de receita e de despesa,
 * "Investimentos" em três tipos), então o nome é o último recurso, e só no lado certo:
 * 1. a categoria do id, quando a subcategoria gravada é dela;
 * 2. a categoria que contém a subcategoria gravada (ids de subcategoria não se repetem);
 * 3. a categoria do id, mesmo sem a subcategoria;
 * 4. pelo nome gravado em `group`, só entre as categorias do lado certo.
 */
export function resolveCategory(t: Transaction, categories: Category[]): Category | undefined {
  const byId = t.categoryId ? categories.find((c) => c.id === t.categoryId) : undefined;
  if (byId && t.subcategoryId && byId.subcategories.some((s) => s.id === t.subcategoryId)) return byId;
  const holder = t.subcategoryId ? categories.find((c) => c.subcategories.some((s) => s.id === t.subcategoryId)) : undefined;
  if (holder) return holder;
  if (byId) return byId;
  const name = normalizeKey(t.group || "");
  if (!name) return undefined;
  const side = categorySide(t);
  return categories.find((c) => c.type === side && normalizeKey(c.name) === name);
}

/** Categoria e subcategoria de um lançamento, com os nomes gravados como reserva. */
export function resolveClassification(t: Transaction, categories: Category[]) {
  const category = resolveCategory(t, categories);
  const subcategory = category?.subcategories.find((s) => s.id === t.subcategoryId)
    ?? category?.subcategories.find((s) => normalizeKey(s.name) === normalizeKey(t.subcategory || ""));
  return { category, subcategory, group: category?.name ?? t.group, subcategoryName: subcategory?.name ?? t.subcategory };
}
