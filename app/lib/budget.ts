import { normalizeKey } from "./text";

/** Um grupo do orçamento: uma ou mais subcategorias ("Categoria › Subcategoria") com teto mensal, ou sem teto (gasto fixo). */
export type BudgetGroup = {
  id: string;
  name: string;
  subcategories: string[];
  /** null = gasto fixo, acompanhado sem teto. */
  limitCents: number | null;
  note?: string;
};

export type Budget = {
  /** Teto do gasto total do mês, em centavos. */
  monthlyLimitCents: number;
  groups: BudgetGroup[];
};

/** Valores sugeridos a partir da média de jan a nov de 2026. Valem até você editar algum. */
export const DEFAULT_BUDGET: Budget = {
  monthlyLimitCents: 210000,
  groups: [
    { id: "bebidas", name: "Bebidas", subcategories: ["Alimentação › Bebidas"], limitCents: 13000 },
    { id: "lanches", name: "Lanches, fast food e delivery", subcategories: ["Alimentação › Lanches", "Alimentação › Fast Food", "Alimentação › Delivery"], limitCents: 18000 },
    { id: "corrida", name: "Corrida de aplicativo", subcategories: ["Transporte › Aplicativo de Corrida"], limitCents: 14000 },
    { id: "almoco", name: "Almoço", subcategories: ["Alimentação › Almoço"], limitCents: null, note: "Gasto fixo: contrapartida do ticket, que fica em casa e rende mais." },
  ],
};

/** Chave para comparar "Categoria › Subcategoria" sem acento nem caixa. */
export const budgetKey = (category: string, subcategory: string) => normalizeKey(category) + " › " + normalizeKey(subcategory);

const isCents = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Lê o orçamento gravado; null quando não há (a tela usa o sugerido). */
export function sanitizeBudget(value: unknown): Budget | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!isCents(raw.monthlyLimitCents) || !Array.isArray(raw.groups)) return null;
  const groups: BudgetGroup[] = [];
  for (const item of raw.groups) {
    if (!item || typeof item !== "object") continue;
    const g = item as Record<string, unknown>;
    if (typeof g.id !== "string" || typeof g.name !== "string" || !Array.isArray(g.subcategories)) continue;
    if (g.limitCents !== null && !isCents(g.limitCents)) continue;
    groups.push({
      id: g.id,
      name: g.name,
      subcategories: g.subcategories.filter((s): s is string => typeof s === "string"),
      limitCents: g.limitCents as number | null,
      ...(typeof g.note === "string" && g.note ? { note: g.note } : {}),
    });
  }
  return { monthlyLimitCents: raw.monthlyLimitCents as number, groups };
}
