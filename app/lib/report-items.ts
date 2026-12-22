import type { Transaction } from "../transactions";
import type { Category } from "../categories-manager";
import type { CardEntry } from "../cards-manager";
import { isSplit } from "./splits";
import { normalizeKey } from "./text";

/**
 * Converte compras e estornos do cartão em lançamentos só para os relatórios.
 * Compra vira despesa na sua categoria; estorno classificado abate a despesa da categoria.
 * Pagamentos de fatura e estornos sem categoria ficam de fora (o pagamento já sai do extrato como transferência).
 */
export function cardEntriesForReports(entries: CardEntry[], categories: Category[]): Transaction[] {
  const items: Transaction[] = [];
  const purchases = new Map(entries.filter((entry) => isSplit(entry)).map((entry) => [entry.id, entry]));
  entries.forEach((entry, index) => {
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    if (kind === "payment" || entry.amountCents === 0 || entry.ignored) return;
    if (kind === "credit" && !entry.categoryId) return;
    const category = categories.find((item) => item.id === entry.categoryId);
    const subcategory = category?.subcategories.find((item) => item.id === entry.subcategoryId);
    items.push({
      id: -(index + 1),
      date: entry.date,
      type: kind === "purchase" ? "expense" : "income",
      accountId: 0,
      amountCents: Math.abs(entry.amountCents),
      description: entry.description,
      group: category?.name ?? "Sem categoria",
      subcategory: subcategory?.name ?? "Sem subcategoria",
      categoryId: category?.id,
      subcategoryId: subcategory?.id,
      // Estorno de compra dividida abate cada categoria na mesma proporção (ver expandForReport).
      splits: entry.splits,
      reimbursesId: !entry.splits?.length && entry.refundedPurchaseId && purchases.has(entry.refundedPurchaseId) ? "c:" + entry.refundedPurchaseId : undefined,
      source: "csv",
      externalId: entry.id,
    });
  });
  return items;
}


/** Categorias de contas com a família: o que você paga por eles e o que eles devolvem. Ficam fora dos seus gastos e receitas. */
export const FAMILY_CATEGORIES = ["Mainha", "Painho"];
export function familyMember(categoryName: string | undefined): string | undefined {
  if (!categoryName) return undefined;
  return FAMILY_CATEGORIES.find((name) => normalizeKey(name) === normalizeKey(categoryName));
}

/** Valores que você decidiu assumir como despesa sua, por pessoa e mês: { "Painho": { "2026-09": 28000 } }. */
export type FamilyAssumptions = Record<string, Record<string, number>>;
export const ASSUMED_SUBCATEGORY = "Despesas assumidas";

export function sanitizeFamilyAssumptions(value: unknown): FamilyAssumptions {
  const result: FamilyAssumptions = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [person, months] of Object.entries(value as Record<string, unknown>)) {
    if (!familyMember(person) || !months || typeof months !== "object" || Array.isArray(months)) continue;
    for (const [month, cents] of Object.entries(months as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}$/.test(month) && typeof cents === "number" && Number.isSafeInteger(cents) && cents > 0) {
        (result[person] ??= {})[month] = cents;
      }
    }
  }
  return result;
}
