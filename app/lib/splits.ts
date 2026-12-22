/**
 * Lançamento dividido em várias categorias (conta ou cartão). A categoria principal continua em
 * `categoryId`/`subcategoryId`; `splits` guarda só as OUTRAS partes. A principal fica com o que sobra,
 * então as partes sempre somam o valor do lançamento, mesmo quando ele muda (conciliação).
 */
export type CategorySplit = { categoryId: string; subcategoryId: string; cents: number };
type Splittable = { amountCents: number; categoryId?: string; subcategoryId?: string; splits?: CategorySplit[] };
export type SplitPart = { categoryId?: string; subcategoryId?: string; cents: number };

/** Reparte um total na proporção dos pesos, sem perder centavos. */
export function proportional(total: number, weights: number[]): number[] {
  const sum = weights.reduce((n, w) => n + w, 0);
  let seen = 0, given = 0;
  return weights.map((w) => {
    seen += w;
    const upTo = sum ? Math.round((total * seen) / sum) : 0;
    const part = upTo - given;
    given = upTo;
    return part;
  });
}

/** Todas as partes do lançamento, a principal primeiro. Sem divisão, uma parte só com o valor inteiro. */
export function splitParts(item: Splittable): SplitPart[] {
  const total = Math.abs(item.amountCents);
  const main = { categoryId: item.categoryId, subcategoryId: item.subcategoryId };
  const extras = item.categoryId ? (item.splits ?? []).filter((s) => s.cents > 0) : [];
  if (!extras.length) return [{ ...main, cents: total }];
  const used = extras.reduce((n, s) => n + s.cents, 0);
  if (used < total) return [{ ...main, cents: total - used }, ...extras];
  // Não deveria acontecer (a tela não deixa): as partes encolhem para caber no valor.
  const fitted = proportional(total, extras.map((s) => s.cents));
  return extras.map((s, i) => ({ ...s, cents: fitted[i] })).filter((s) => s.cents > 0);
}
export const isSplit = (item: Splittable) => splitParts(item).length > 1;

/** Leva a divisão de um lançamento para outro valor, na mesma proporção (parcelas da mesma compra). */
export function scaleSplits(splits: CategorySplit[] | undefined, fromCents: number, toCents: number): CategorySplit[] | undefined {
  if (!splits?.length) return undefined;
  const from = Math.abs(fromCents), to = Math.abs(toCents);
  if (from === to) return splits;
  const cents = proportional(to, [Math.max(0, from - splits.reduce((n, s) => n + s.cents, 0)), ...splits.map((s) => s.cents)]);
  const out = splits.map((s, i) => ({ ...s, cents: cents[i + 1] })).filter((s) => s.cents > 0);
  return out.length ? out : undefined;
}

/** Troca de categoria em massa (excluir uma categoria movendo os lançamentos): partes que caem na mesma subcategoria se juntam. */
export function moveSplits<T extends Splittable>(item: T, move: (part: { categoryId?: string; subcategoryId?: string }) => { categoryId: string; subcategoryId: string } | null): T {
  if (!item.splits?.length) return item;
  const merged = new Map<string, CategorySplit>();
  for (const s of item.splits) {
    const next = { ...s, ...(move(s) ?? {}) };
    if (next.subcategoryId === item.subcategoryId) continue; // volta para a parte principal
    const same = merged.get(next.subcategoryId);
    merged.set(next.subcategoryId, same ? { ...same, cents: same.cents + next.cents } : next);
  }
  const splits = Array.from(merged.values());
  return { ...item, splits: splits.length ? splits : undefined };
}

/** Mantém a divisão só se a categoria principal continuar a mesma. */
export const keepSplits = (item: Splittable, categoryId?: string, subcategoryId?: string) =>
  item.categoryId === categoryId && item.subcategoryId === subcategoryId ? item.splits : undefined;
