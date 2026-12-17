import type { Transaction } from "../transactions";
import type { Category } from "../categories-manager";
import type { CardEntry } from "../cards-manager";
import { classifyForReport, monthReportTotals } from "./report-classify";
import { familyMember, type FamilyAssumptions } from "./report-items";
import { sharesOf } from "./receivables";
import { invoiceTotal } from "../card-invoice-history";
import { normalizeKey } from "./text";

/** Despesas que entram na projeção do mês: "Categoria › Subcategoria". null = sugestão automática. */
export type ProjectionSettings = { fixed: string[] };

export function sanitizeProjection(value: unknown): ProjectionSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fixed = (value as Record<string, unknown>).fixed;
  if (!Array.isArray(fixed)) return null;
  return { fixed: fixed.filter((s): s is string => typeof s === "string" && s.length > 0) };
}

const fixedKey = (label: string) => normalizeKey(label);

/** Os 3 meses completos antes do mês informado (AAAA-MM). */
export function previousThree(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  return [3, 2, 1].map((n) => { const d = new Date(Date.UTC(y, m - 1 - n, 1)); return d.toISOString().slice(0, 7); });
}

export type FixedCandidate = { label: string; byMonth: number[]; averageCents: number; everyMonth: boolean };

export type Projection = {
  month: string;
  months: string[];
  income: { averageCents: number; byMonth: number[] };
  fixed: { averageCents: number; items: FixedCandidate[]; candidates: FixedCandidate[]; automatic: boolean };
  card: { invoiceCents: number; othersCents: number; netCents: number; cards: Array<{ card: string; invoiceCents: number; othersCents: number }> };
  balanceCents: number;
};

/**
 * Projeção do mês:
 * renda = média das receitas dos 3 meses completos anteriores (regra do Relatório);
 * despesas fixas = média, nos mesmos 3 meses, das subcategorias marcadas como fixas, só o que saiu das contas
 * (o que é do cartão já está na fatura); cartão = faturas que vencem no mês menos o que é de outras pessoas.
 */
export function buildProjection(args: {
  month: string; transactions: Transaction[]; cardEntries: CardEntry[]; categories: Category[];
  reportClassified: ReturnType<typeof classifyForReport>; familyAssumptions: FamilyAssumptions; settings: ProjectionSettings | null;
}): Projection {
  const { month, transactions, cardEntries, categories, reportClassified, familyAssumptions, settings } = args;
  const months = previousThree(month);

  const incomeByMonth = months.map((m) => monthReportTotals(reportClassified, m, familyAssumptions).income);
  const incomeAverage = Math.round(incomeByMonth.reduce((n, c) => n + c, 0) / months.length);

  // Despesas das contas por subcategoria, mês a mês (reembolsos na mesma categoria abatem).
  const accountItems = classifyForReport(transactions.filter((t) => !t.ignored), categories);
  const sums = new Map<string, { label: string; byMonth: number[] }>();
  for (const item of accountItems) {
    const t = item.transaction;
    const index = months.indexOf(t.date.slice(0, 7));
    if (index < 0 || item.type !== "expense" || t.type === "transfer" || t.internalTransferPairId || familyMember(item.group)) continue;
    const label = (item.group || "Sem categoria") + " › " + (item.subcategory || "Sem subcategoria");
    const key = fixedKey(label);
    const entry = sums.get(key) ?? { label, byMonth: [0, 0, 0] };
    entry.byMonth[index] += item.signedAmount;
    sums.set(key, entry);
  }
  const candidates: FixedCandidate[] = Array.from(sums.values())
    .map((e) => ({ label: e.label, byMonth: e.byMonth, averageCents: Math.round(e.byMonth.reduce((n, c) => n + c, 0) / months.length), everyMonth: e.byMonth.every((c) => c > 0) }))
    .filter((c) => c.averageCents > 0)
    .sort((a, b) => b.averageCents - a.averageCents);
  const automatic = settings === null;
  const chosen = automatic ? new Set(candidates.filter((c) => c.everyMonth).map((c) => fixedKey(c.label))) : new Set(settings.fixed.map(fixedKey));
  const items = candidates.filter((c) => chosen.has(fixedKey(c.label)));
  const fixedAverage = items.reduce((n, c) => n + c.averageCents, 0);

  // Faturas que vencem no mês (a data do lançamento do cartão é a da fatura).
  const byCard = new Map<string, { card: string; invoiceCents: number; othersCents: number }>();
  const inMonth = cardEntries.filter((e) => e.date.startsWith(month));
  for (const card of Array.from(new Set(inMonth.map((e) => e.card)))) {
    const list = inMonth.filter((e) => e.card === card);
    let others = 0;
    for (const e of list) {
      const kind = e.kind ?? (e.amountCents < 0 ? "credit" : "purchase");
      if (kind !== "purchase" || e.amountCents <= 0 || e.ignored) continue;
      const categoryName = categories.find((c) => c.id === e.categoryId)?.name;
      if (familyMember(categoryName)) { others += e.amountCents; continue; } // Mainha e Painho nas categorias antigas
      const waived = (e.receivableWaived ?? []).reduce((n, w) => n + w.cents, 0);
      others += Math.max(0, sharesOf(e).reduce((n, s) => n + s.cents, 0) - waived);
    }
    byCard.set(card, { card, invoiceCents: invoiceTotal(list), othersCents: others });
  }
  const cards = Array.from(byCard.values()).filter((c) => c.invoiceCents !== 0).sort((a, b) => b.invoiceCents - a.invoiceCents);
  const invoiceCents = cards.reduce((n, c) => n + c.invoiceCents, 0);
  const othersCents = cards.reduce((n, c) => n + c.othersCents, 0);
  const netCents = invoiceCents - othersCents;

  return {
    month, months,
    income: { averageCents: incomeAverage, byMonth: incomeByMonth },
    fixed: { averageCents: fixedAverage, items, candidates, automatic },
    card: { invoiceCents, othersCents, netCents, cards },
    balanceCents: incomeAverage - fixedAverage - netCents,
  };
}
