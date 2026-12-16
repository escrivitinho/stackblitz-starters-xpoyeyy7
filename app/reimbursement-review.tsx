"use client";

import { useMemo, useState } from "react";
import type { Transaction } from "./transactions";
import type { CardEntry } from "./cards-manager";
import type { Category } from "./categories-manager";
import { formatCents } from "./lib/money";
import { normalizeKey } from "./lib/text";

/** Despesa que uma entrada pode estar devolvendo (conta "t:<id>" ou compra no cartão "c:<id>"). */
type Target = { key: string; date: string; description: string; origin: string; amountCents: number; categoryId?: string; subcategoryId?: string; days: number };
type Item = { income: Transaction; targets: Target[] };

const WINDOW_DAYS = 45;
const dayDiff = (a: string, b: string) => Math.round(Math.abs(Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000);
const show = (date: string) => date.split("-").reverse().join("/");

/**
 * Entradas classificadas numa subcategoria "Reembolso" sem a marcação de reembolso.
 * Elas contam como receita no relatório; marcadas como reembolso, abatem a despesa que devolvem.
 */
export function findUnmarkedReimbursements(transactions: Transaction[], cardEntries: CardEntry[], categories: Category[], accounts: Array<{ id: number; name: string }>): Item[] {
  const subName = (t: Transaction) => categories.find((c) => c.id === t.categoryId)?.subcategories.find((s) => s.id === t.subcategoryId)?.name ?? t.subcategory;
  const incomes = transactions.filter((t) => t.type === "income" && !t.isReimbursement && !t.internalTransferPairId && normalizeKey(subName(t) ?? "") === "reembolso");
  if (!incomes.length) return [];
  const taken = new Set(transactions.map((t) => (t.type === "income" ? t.reimbursesId : undefined)).filter(Boolean));
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "Conta";
  const pool: Omit<Target, "days">[] = [
    ...transactions.filter((t) => t.type === "expense" && !t.isPassThrough && !t.internalTransferPairId)
      .map((t) => ({ key: "t:" + t.id, date: t.date, description: t.displayDescription || t.description, origin: t.type === "expense" ? accountName(t.accountId) : "", amountCents: t.amountCents, categoryId: t.categoryId, subcategoryId: t.subcategoryId })),
    ...cardEntries.filter((e) => (e.kind ?? (e.amountCents < 0 ? "credit" : "purchase")) === "purchase" && e.amountCents > 0)
      .map((e) => ({ key: "c:" + e.id, date: e.purchaseDate || e.date, description: e.description, origin: e.card, amountCents: e.amountCents, categoryId: e.categoryId, subcategoryId: e.subcategoryId })),
  ].filter((target) => !taken.has(target.key));
  return incomes
    .map((income) => ({
      income,
      targets: pool.filter((target) => target.amountCents === income.amountCents && dayDiff(target.date, income.date) <= WINDOW_DAYS)
        .map((target) => ({ ...target, days: dayDiff(target.date, income.date) }))
        .sort((a, b) => a.days - b.days || a.date.localeCompare(b.date)),
    }))
    .sort((a, b) => b.income.date.localeCompare(a.income.date));
}

/** Revisão em Lançamentos: vincula cada entrada à despesa que ela devolve, ou abre no editor. */
export default function ReimbursementReview({ transactions, cardEntries, categories, accounts, lockedTransactionIds, onApply, onOpen }: {
  transactions: Transaction[];
  cardEntries: CardEntry[];
  categories: Category[];
  accounts: Array<{ id: number; name: string }>;
  lockedTransactionIds: number[];
  onApply: (transactions: Transaction[], locked: number[], message: string) => void;
  onOpen: (id: number) => void;
}) {
  const items = useMemo(() => findUnmarkedReimbursements(transactions, cardEntries, categories, accounts), [transactions, cardEntries, categories, accounts]);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Record<number, string>>({});
  if (!items.length) return null;

  const usable = (target?: Target) => {
    const category = categories.find((c) => c.id === target?.categoryId && c.type === "expense");
    const sub = category?.subcategories.find((s) => s.id === target?.subcategoryId);
    return category && sub ? { category, sub } : null;
  };
  const chosen = (item: Item) => item.targets.find((t) => t.key === (choice[item.income.id] ?? item.targets[0]?.key));
  const ready = items.filter((item) => usable(chosen(item)));

  function link(list: Item[]) {
    const changes = new Map<number, Transaction>();
    const usedTargets = new Set<string>();
    for (const item of list) {
      const target = chosen(item);
      const classification = usable(target);
      if (!target || !classification || usedTargets.has(target.key) || item.income.type !== "income") continue;
      usedTargets.add(target.key);
      changes.set(item.income.id, { ...item.income, isReimbursement: true, reimbursesId: target.key, categoryId: classification.category.id, subcategoryId: classification.sub.id, group: classification.category.name, subcategory: classification.sub.name });
    }
    if (!changes.size) return;
    onApply(transactions.map((t) => changes.get(t.id) ?? t), Array.from(new Set([...lockedTransactionIds, ...Array.from(changes.keys())])),
      changes.size === 1 ? "1 entrada marcada como reembolso e vinculada à despesa." : changes.size + " entradas marcadas como reembolso e vinculadas às despesas.");
  }

  return <section className="surface p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h3 className="text-base font-semibold text-ink">{items.length === 1 ? "1 entrada em Reembolso conta como receita" : items.length + " entradas em Reembolso contam como receita"}</h3>
        <p className="mt-1 text-sm text-subtle">Estão na subcategoria Reembolso, mas sem a marcação de reembolso. Vinculadas à despesa que devolvem, saem da receita e abatem o gasto.</p>
      </div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="rounded-full border border-line bg-white/80 px-4 py-2 text-sm font-semibold text-muted">{open ? "Fechar" : "Revisar"}</button>
    </div>
    {open && <>
      <ul className="mt-4 space-y-3">
        {items.map((item) => {
          const target = chosen(item);
          const ok = usable(target);
          return <li key={item.income.id} className="rounded-2xl border border-white/90 bg-white/65 p-4 backdrop-blur-xl">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="min-w-0 flex-1 font-medium text-ink">{item.income.displayDescription || item.income.description}</p>
              <p className="font-semibold tabular-nums text-income">{formatCents(item.income.amountCents)}</p>
            </div>
            <p className="mt-0.5 text-xs text-subtle">{show(item.income.date)} · {(() => { const t = item.income; return t.type === "transfer" ? "" : accounts.find((a) => a.id === t.accountId)?.name; })()}</p>
            {item.targets.length ? <label className="mt-3 block text-xs font-medium text-muted">Devolve qual despesa? <span className="font-normal text-subtle">(mesmo valor, até {WINDOW_DAYS} dias antes ou depois)</span>
              <select value={target?.key ?? ""} onChange={(e) => setChoice((c) => ({ ...c, [item.income.id]: e.target.value }))} className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
                {item.targets.map((t) => <option key={t.key} value={t.key}>{show(t.date)} · {t.description} · {t.origin}</option>)}
              </select>
            </label> : <p className="mt-3 text-xs text-subtle">Nenhuma despesa de mesmo valor perto dessa data. Abra no editor: marque como reembolso e escolha a categoria, ou, se for receita, mude a subcategoria.</p>}
            {target && !ok && <p className="mt-2 text-xs text-amber-800">Essa despesa ainda não tem categoria. Classifique-a primeiro ou abra a entrada no editor.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {ok && <button type="button" onClick={() => link([item])} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white">Vincular como reembolso</button>}
              <button type="button" onClick={() => onOpen(item.income.id)} className="rounded-full border border-line bg-white/80 px-4 py-2 text-xs font-medium text-muted">Abrir no editor</button>
            </div>
          </li>;
        })}
      </ul>
      {ready.length > 1 && <button type="button" onClick={() => link(ready)} className="mt-4 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white">Vincular as {ready.length} com despesa escolhida</button>}
      <p className="mt-3 text-[11px] text-subtle">Para não repetir: ao lançar uma devolução, use “Reembolso (abate uma despesa)” no editor de Lançamentos, em vez da subcategoria Reembolso.</p>
    </>}
  </section>;
}
