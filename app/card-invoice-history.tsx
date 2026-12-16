"use client";

import { useState } from "react";
import type { CardEntry } from "./cards-manager";
import CardRegistry from "./card-registry";
import InstallmentPurchases from "./installment-purchases";
import type { Category } from "./categories-manager";
import type { Transaction } from "./transactions";
import { swatchStyle, type CreditCard } from "./lib/cards";
import { formatCents } from "./lib/money";

export function invoiceTotal(entries: CardEntry[]): number {
  return entries.reduce((total, entry) => {
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    if (kind === "payment") return total;
    return total + (kind === "credit" ? -Math.abs(entry.amountCents) : Math.abs(entry.amountCents));
  }, 0);
}

function monthLabel(month: string): string {
  return new Date(month + "-01T12:00:00Z").toLocaleDateString("pt-BR", {
    month: "long", year: "numeric", timeZone: "UTC",
  });
}

export default function CardInvoiceHistory({ entries, cards, onCardsChange, categories, transactions, accounts, lockedTransactionIds, onApply, onOpenInvoice }: { onOpenInvoice?: (label: string, ids: string[]) => void; entries: CardEntry[]; cards: CreditCard[]; onCardsChange: (cards: CreditCard[], entries?: CardEntry[]) => void; categories: Category[]; transactions: Transaction[]; accounts: Array<{ id: number; name: string }>; lockedTransactionIds: number[]; onApply: (message: string, next: { transactions?: Transaction[]; cards?: CardEntry[]; locked?: number[] }) => void }) {
  const [showRegistry, setShowRegistry] = useState(false);
  const [tab, setTab] = useState<"faturas" | "parceladas">("faturas");
  const tabs = (
    <div className="flex gap-1" role="tablist" aria-label="Cartões">
      {([["faturas", "Faturas"], ["parceladas", "Compras parceladas"]] as const).map(([value, label]) => (
        <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
          className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${tab === value ? "nav-item-active text-ink" : "text-muted hover:text-ink"}`}>{label}</button>
      ))}
    </div>
  );
  if (tab === "parceladas") return <div className="space-y-5">{tabs}<InstallmentPurchases entries={entries} cards={cards} categories={categories} transactions={transactions} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onApply={onApply} /></div>;
  return (
    <div className="space-y-6">
      {tabs}
      <div className="surface p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1"><h3 className="text-xl font-semibold text-ink">Histórico de faturas</h3>
          <p className="mt-2 text-sm text-subtle">Acompanhe os valores mensais de cada cartão. Toque numa fatura para ver e classificar as compras dela.</p></div>
          <button type="button" aria-expanded={showRegistry} onClick={() => setShowRegistry((current) => !current)} className="self-start rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90">Cadastro de cartões</button>
        </div>
      </div>
      {showRegistry && <CardRegistry cards={cards} entries={entries} onChange={onCardsChange} onClose={() => setShowRegistry(false)} />}
      {cards.map(({ name: card, color }) => {
        const cardEntries = entries.filter((entry) => entry.card === card && /^\d{4}-\d{2}/.test(entry.date));
        const months = Array.from(new Set(cardEntries.map((entry) => entry.date.slice(0, 7)))).sort().reverse();
        return (
          <section key={card} className="surface p-5 sm:p-6">
            <h3 className="mb-4 flex items-center gap-2.5 text-lg font-semibold text-ink"><span aria-hidden="true" className="h-5 w-8 rounded-[5px]" style={swatchStyle(color)} />{card}</h3>
            {months.length ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {months.map((month) => {
                  const invoice = cardEntries.filter((entry) => entry.date.startsWith(month));
                  const total = invoiceTotal(invoice);
                  return (
                    <button type="button" key={month} disabled={!onOpenInvoice} onClick={() => onOpenInvoice?.(card + ", fatura de " + monthLabel(month), invoice.map((entry) => entry.id))}
                      className="group rounded-2xl border border-white/90 bg-white/75 p-5 text-left shadow-sm backdrop-blur-xl transition enabled:hover:shadow-[0_10px_30px_rgba(28,42,66,0.10)]">
                      <p className="flex items-center justify-between text-sm text-subtle"><span className="first-letter:uppercase">{monthLabel(month)}</span>{onOpenInvoice && <span aria-hidden className="transition group-hover:translate-x-0.5">›</span>}</p>
                      <p className="mt-3 text-2xl font-semibold text-ink">{formatCents(total)}</p>
                      <p className="mt-2 text-xs text-subtle">Total da fatura · {invoice.length} {invoice.length === 1 ? "lançamento" : "lançamentos"}</p>
                    </button>
                  );
                })}
              </div>
            ) : <p className="rounded-2xl bg-white/65 p-5 text-sm text-subtle">Nenhuma fatura cadastrada para este cartão.</p>}
          </section>
        );
      })}
    </div>
  );
}
