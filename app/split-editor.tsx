"use client";

import type { Category } from "./categories-manager";
import { GlassSelect } from "./cards-manager";
import { formatCents } from "./lib/money";
import type { CategorySplit } from "./lib/splits";
import { amountText, parseAmount } from "./people-editor";

/** Uma parte a mais: subcategoria ("categoria::subcategoria") e valor digitado. */
export type SplitDraft = { value: string; amount: string };

export const splitsToDraft = (splits?: CategorySplit[]): SplitDraft[] => (splits ?? []).map((s) => ({ value: s.categoryId + "::" + s.subcategoryId, amount: amountText(s.cents) }));
export const draftToSplits = (drafts: SplitDraft[]): CategorySplit[] => drafts.map((d) => {
  const [categoryId, subcategoryId] = d.value.split("::");
  return { categoryId, subcategoryId, cents: parseAmount(d.amount) ?? 0 };
});
const usedCents = (drafts: SplitDraft[]) => drafts.reduce((n, d) => n + (parseAmount(d.amount) || 0), 0);

/** O que falta para a divisão fechar, ou null. */
export function splitError(drafts: SplitDraft[], totalCents: number, mainSubcategoryId: string): string | null {
  if (!drafts.length) return null;
  if (drafts.some((d) => Number.isNaN(parseAmount(d.amount)))) return "Valor inválido na divisão.";
  const used = usedCents(drafts);
  if (used >= totalCents) return "As outras partes somam " + formatCents(used) + " e não sobra nada para a primeira categoria (o total é " + formatCents(totalCents) + ").";
  if (drafts.some((d) => !d.value || parseAmount(d.amount) === undefined)) return "Escolha a categoria e o valor de cada parte, ou tire a linha.";
  const subs = [mainSubcategoryId, ...drafts.map((d) => d.value.split("::")[1])];
  if (new Set(subs).size < subs.length) return "A mesma subcategoria aparece duas vezes: junte os valores numa linha só.";
  return null;
}

/** Divisão em mais categorias: a escolhida acima fica com o que sobra; cada linha tira uma parte. */
export default function SplitEditor({ drafts, onChange, totalCents, categories, categoryId, subcategoryId, disabled = false }: {
  drafts: SplitDraft[]; onChange: (drafts: SplitDraft[]) => void; totalCents: number;
  /** Só as categorias do lado do lançamento (despesa ou receita). */
  categories: Category[]; categoryId: string; subcategoryId: string; disabled?: boolean;
}) {
  const main = categories.find((c) => c.id === categoryId)?.subcategories.find((s) => s.id === subcategoryId);
  const options = categories.flatMap((c) => c.subcategories.map((s) => ({ value: c.id + "::" + s.id, label: s.name, detail: c.name }))).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  const set = (index: number, patch: Partial<SplitDraft>) => onChange(drafts.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  const error = splitError(drafts, totalCents, subcategoryId);
  const add = <button type="button" disabled={disabled} onClick={() => onChange([...drafts, { value: "", amount: "" }])}
    className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted hover:text-ink disabled:opacity-40">{drafts.length ? "+ outra categoria" : "+ dividir em mais categorias"}</button>;
  if (!drafts.length) return add;
  return (
    <div role="group" aria-label="Divisão em categorias" className="space-y-2 rounded-xl border border-line bg-white/65 p-3">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 break-words text-ink">{main?.name ?? "Primeira categoria"} <span className="text-xs text-subtle">fica com o que sobra</span></span>
        <b className="shrink-0 tabular-nums text-ink">{formatCents(Math.max(0, totalCents - usedCents(drafts)))}</b>
      </div>
      {drafts.map((draft, index) => (
        <div key={index} className="flex items-end gap-2">
          <div className="min-w-0 flex-1"><GlassSelect label={"Parte " + (index + 2)} value={draft.value} options={[{ value: "", label: "Subcategoria" }, ...options]} onChange={(value) => set(index, { value })} /></div>
          <input aria-label={"Valor da parte " + (index + 2)} value={draft.amount} onChange={(event) => set(index, { amount: event.target.value })} inputMode="decimal" placeholder="Valor"
            className="w-[5.5rem] shrink-0 rounded-xl border border-line bg-white px-3 py-2.5 text-right sm:w-40 text-sm tabular-nums" />
          <button type="button" aria-label={"Tirar a parte " + (index + 2)} onClick={() => onChange(drafts.filter((_, i) => i !== index))} className="shrink-0 rounded-full px-1 py-2.5 text-base sm:px-2 leading-none text-subtle hover:text-ink">×</button>
        </div>
      ))}
      {add}
      {error && <p className="text-xs font-medium text-amber-800">{error}</p>}
    </div>
  );
}
