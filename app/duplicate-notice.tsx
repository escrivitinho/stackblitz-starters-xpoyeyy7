"use client";
import { useMemo } from "react";
import type { Transaction } from "./transactions";
import type { CardEntry } from "./cards-manager";
import { findLikelyDuplicates } from "./reconcile";
import { formatCents } from "./lib/money";

/**
 * Aviso de lançamentos manuais que parecem repetir o que veio do banco: até serem conciliados, contam em dobro
 * em relatórios, totais e saldos. Some sozinho quando não há nenhum.
 */
export default function DuplicateNotice(props: {
  transactions: Transaction[]; cardEntries: CardEntry[]; accounts: { id: number; name: string }[]; lockedTransactionIds: number[];
  onOpen: (month: string) => void;
}) {
  const items = useMemo(() => findLikelyDuplicates(props.transactions, props.cardEntries, props.accounts, props.lockedTransactionIds),
    [props.transactions, props.cardEntries, props.accounts, props.lockedTransactionIds]);
  if (items.length === 0) return null;
  const total = items.reduce((sum, item) => sum + item.amountCents, 0);
  const months = Array.from(new Set(items.map((item) => item.date.slice(0, 7)))).sort();
  const latest = months[months.length - 1];
  const monthLabel = (m: string) => m.slice(5) + "/" + m.slice(0, 4);
  return (
    <section className="surface flex flex-wrap items-center justify-between gap-3 border-amber-200/80 p-4 sm:p-5" role="status">
      <div className="min-w-0 flex-1">
        <h3 className="text-base font-semibold text-ink">{items.length === 1 ? "1 lançamento seu parece repetir o do banco" : items.length + " lançamentos seus parecem repetir os do banco"}</h3>
        <p className="mt-1 text-sm text-subtle">Somam {formatCents(total)} e contam em dobro até serem conciliados{months.length > 1 ? " (" + months.map(monthLabel).join(", ") + ")" : " (" + monthLabel(latest) + ")"}.</p>
      </div>
      <button type="button" onClick={() => props.onOpen(latest)} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Conciliar</button>
    </section>
  );
}
