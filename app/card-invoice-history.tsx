"use client";

import { useMemo, useState } from "react";
import type { CardEntry } from "./cards-manager";
import CardRegistry from "./card-registry";
import InstallmentPurchases from "./installment-purchases";
import type { Category } from "./categories-manager";
import type { Transaction } from "./transactions";
import { CARD_COLORS, swatchStyle, type CreditCard } from "./lib/cards";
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
  const summaries = useMemo(() => buildSummaries(entries, cards, categories, new Date().toISOString().slice(0, 10)), [entries, cards, categories]);
  const overview = useMemo(() => summaries.reduce((acc, s) => s.current ? { total: acc.total + s.current.total, count: acc.count + 1, toReview: acc.toReview + s.current.toReview } : acc, { total: 0, count: 0, toReview: 0 }), [summaries]);
  if (tab === "parceladas") return <div className="space-y-5">{tabs}<InstallmentPurchases entries={entries} cards={cards} categories={categories} transactions={transactions} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onApply={onApply} /></div>;
  return (
    <div className="space-y-6">
      {tabs}
      <div className="surface p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h3 className="text-xl font-semibold text-ink">Faturas</h3>
            {overview.count > 0
              ? <p className="mt-1 text-sm text-subtle">Faturas atuais somam <strong className="font-semibold text-ink">{formatCents(overview.total)}</strong> em {overview.count} {overview.count === 1 ? "cartão" : "cartões"}{overview.toReview > 0 ? `; ${overview.toReview} ${overview.toReview === 1 ? "lançamento" : "lançamentos"} a conferir` : ""}.</p>
              : <p className="mt-1 text-sm text-subtle">Nenhuma fatura em aberto.</p>}
          </div>
          <button type="button" aria-expanded={showRegistry} onClick={() => setShowRegistry((current) => !current)} className="self-start rounded-full border border-line bg-white/80 px-4 py-2 text-sm font-semibold text-ink hover:border-primary sm:self-center">Cadastro de cartões</button>
        </div>
      </div>
      {showRegistry && <CardRegistry cards={cards} entries={entries} onChange={onCardsChange} onClose={() => setShowRegistry(false)} />}
      {summaries.map((summary) => <CardInvoices key={summary.card.name} summary={summary} onOpen={onOpenInvoice} />)}
    </div>
  );
}

type Invoice = { month: string; total: number; entries: CardEntry[]; toReview: number };
type CardSummary = { card: CreditCard; invoices: Invoice[]; current?: Invoice; currentMonth: string; future: Invoice[]; past: Invoice[] };

const shortMonth = (month: string) => new Date(month + "-01T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "");
const addMonths = (month: string, n: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const dueDate = (month: string, dueDay: number) => { const [y, m] = month.split("-").map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return `${month}-${String(Math.min(dueDay, last)).padStart(2, "0")}`; };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);

/** Soma das faturas atuais (a primeira que ainda não venceu, de cada cartão), a mesma conta do topo da tela Cartões. */
export function currentInvoicesTotal(entries: CardEntry[], cards: CreditCard[], today: string): { total: number; count: number } {
  return buildSummaries(entries, cards, [], today).reduce((acc, s) => s.current && s.current.total > 0 ? { total: acc.total + s.current.total, count: acc.count + 1 } : acc, { total: 0, count: 0 });
}

function buildSummaries(entries: CardEntry[], cards: CreditCard[], categories: Category[], today: string): CardSummary[] {
  const subOk = (categoryId?: string, subcategoryId?: string) => Boolean(categoryId && subcategoryId && categories.find((c) => c.id === categoryId)?.subcategories.some((s) => s.id === subcategoryId));
  return cards.map((card) => {
    const byMonth = new Map<string, CardEntry[]>();
    for (const entry of entries) {
      if (entry.card !== card.name || !/^\d{4}-\d{2}/.test(entry.date)) continue;
      const month = entry.date.slice(0, 7);
      byMonth.set(month, [...(byMonth.get(month) ?? []), entry]);
    }
    const invoices: Invoice[] = Array.from(byMonth.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, list]) => ({
      month, entries: list, total: invoiceTotal(list),
      toReview: list.filter((entry) => {
        const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
        if (kind === "payment" || entry.ignored) return false;
        const complete = kind === "credit" ? entry.creditNature === "cashback" || entry.creditNature === "adjustment" || (entry.creditNature === "refund" && subOk(entry.categoryId, entry.subcategoryId)) : subOk(entry.categoryId, entry.subcategoryId);
        return !(entry.reviewed === true && complete);
      }).length,
    }));
    // Fatura atual: a primeira que ainda não venceu (a deste mês até o vencimento, depois a do mês seguinte).
    const thisMonth = today.slice(0, 7);
    const currentMonth = today <= dueDate(thisMonth, card.dueDay) ? thisMonth : addMonths(thisMonth, 1);
    return { card, invoices, currentMonth, current: invoices.find((i) => i.month === currentMonth), future: invoices.filter((i) => i.month > currentMonth), past: invoices.filter((i) => i.month < currentMonth).reverse() };
  });
}

function CardInvoices({ summary, onOpen }: { summary: CardSummary; onOpen?: (label: string, ids: string[]) => void }) {
  const { card, invoices, current, currentMonth, future, past } = summary;
  const [showAll, setShowAll] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const open = (invoice: Invoice) => onOpen?.(card.name + ", fatura de " + monthLabel(invoice.month), invoice.entries.map((entry) => entry.id));
  const today = new Date().toISOString().slice(0, 10);
  const due = dueDate(currentMonth, card.dueDay);
  const days = daysBetween(today, due);
  const last12 = past.slice(0, 12);
  const average = last12.length ? Math.round(last12.reduce((sum, i) => sum + i.total, 0) / last12.length) : 0;
  // Comparar com a média só quando a fatura já fechou; aberta, ela ainda vai crescer.
  const closing = card.closingDay ? (card.closingDay < card.dueDay ? `${currentMonth}-${String(card.closingDay).padStart(2, "0")}` : `${addMonths(currentMonth, -1)}-${String(card.closingDay).padStart(2, "0")}`) : null;
  const closed = closing ? today >= closing : days <= 7;
  const diff = closed && current && average > 0 ? Math.round(((current.total - average) / average) * 100) : null;
  // Gráfico: 12 meses até a fatura atual, mês sem fatura fica vazio.
  const chartMonths = Array.from({ length: 12 }, (_, i) => addMonths(currentMonth, i - 11));
  const byMonth = new Map(invoices.map((i) => [i.month, i]));
  const max = Math.max(1, ...chartMonths.map((m) => byMonth.get(m)?.total ?? 0));
  const color = CARD_COLORS[card.color]?.hex ?? "#8A94A6";
  const history = showAll ? past : past.slice(0, 6);
  return (
    <section className="surface p-5 sm:p-6" aria-label={card.name}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span aria-hidden="true" className="h-5 w-8 shrink-0 rounded-[5px]" style={swatchStyle(card.color)} />
        <h3 className="text-lg font-semibold text-ink">{card.name}</h3>
        <span className="text-xs text-subtle">{card.closingDay ? `Fecha dia ${card.closingDay} · ` : ""}Vence dia {card.dueDay}</span>
      </div>
      {!invoices.length ? <p className="mt-4 rounded-2xl bg-white/65 p-5 text-sm text-subtle">Nenhuma fatura deste cartão ainda.</p> : (
        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="space-y-4">
            <button type="button" disabled={!current || !onOpen} onClick={() => current && open(current)} className="group block w-full rounded-2xl border border-line/70 bg-white/70 p-5 text-left transition enabled:hover:border-primary">
              <p className="flex items-center justify-between text-sm text-subtle"><span>Fatura atual · <span className="first-letter:uppercase inline-block">{monthLabel(currentMonth)}</span></span>{current && onOpen && <span aria-hidden className="transition group-hover:translate-x-0.5">›</span>}</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-ink">{formatCents(current?.total ?? 0)}</p>
              <p className="mt-1 text-sm text-muted">{days === 0 ? "Vence hoje" : days === 1 ? "Vence amanhã" : `Vence em ${days} dias`} ({due.slice(8, 10)}/{due.slice(5, 7)})</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {current && (current.toReview > 0
                  ? <span className="rounded-full bg-amber-400/15 px-2.5 py-1 font-semibold text-amber-700">{current.toReview} a conferir</span>
                  : <span className="rounded-full bg-income/15 px-2.5 py-1 font-semibold text-income">Tudo conferido</span>)}
                {!closed && average > 0 && <span className="rounded-full bg-line/40 px-2.5 py-1 text-muted">{card.closingDay ? "Aberta" : "Provavelmente aberta"} · média {formatCents(average)}</span>}
                {diff !== null && <span className="rounded-full bg-line/40 px-2.5 py-1 text-muted">{diff === 0 ? "Na média" : `${Math.abs(diff)}% ${diff > 0 ? "acima" : "abaixo"} da média`} ({formatCents(average)})</span>}
              </div>
            </button>
            {future.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-subtle">Próximas, já lançado</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {future.slice(0, 6).map((invoice) => (
                    <button key={invoice.month} type="button" disabled={!onOpen} onClick={() => open(invoice)} className="rounded-xl border border-line/70 bg-white/60 px-3 py-2 text-left enabled:hover:border-primary">
                      <span className="block text-xs capitalize text-subtle">{shortMonth(invoice.month)}{invoice.month.slice(0, 4) !== currentMonth.slice(0, 4) ? " " + invoice.month.slice(2, 4) : ""}</span>
                      <span className="text-sm font-semibold text-ink">{formatCents(invoice.total)}</span>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-subtle">Parcelas e compras que já caíram nessas faturas; a fatura final costuma ser maior.</p>
              </div>
            )}
          </div>
          <div className="min-w-0 space-y-4">
            <div>
              <p className="flex items-baseline justify-between gap-2 text-xs"><span className="font-semibold uppercase tracking-wide text-subtle">Últimos 12 meses</span>
                {hover && <span className="truncate text-muted"><span className="inline-block first-letter:uppercase">{monthLabel(hover)}</span>: <strong className="font-semibold text-ink">{byMonth.get(hover) ? formatCents(byMonth.get(hover)!.total) : "sem fatura"}</strong></span>}</p>
              <div className="relative mt-3 flex h-32 items-end gap-1 sm:gap-1.5" role="list" aria-label={`Faturas de ${card.name} nos últimos 12 meses`}>
                {average > 0 && <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-subtle/50" style={{ bottom: `${(average / max) * 100}%` }} />}
                {chartMonths.map((month) => {
                  const invoice = byMonth.get(month);
                  const value = Math.max(0, invoice?.total ?? 0);
                  const isCurrent = month === currentMonth;
                  const label = `${monthLabel(month)}: ${invoice ? formatCents(invoice.total) : "sem fatura"}`;
                  return (
                    <button key={month} type="button" role="listitem" title={label} aria-label={label} disabled={!invoice || !onOpen} onClick={() => invoice && open(invoice)} onMouseEnter={() => setHover(month)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(month)} onBlur={() => setHover(null)}
                      className="group relative flex h-full min-w-0 flex-1 flex-col justify-end">
                      <span className="block w-full rounded-t-[4px] transition group-enabled:group-hover:opacity-100" style={{ height: value ? `max(2px, ${(value / max) * 100}%)` : "0", background: color, opacity: isCurrent || hover === month ? 1 : 0.45 }} />
                    </button>
                  );
                })}
              </div>
              <div aria-hidden className="mt-1.5 flex gap-1 sm:gap-1.5">
                {chartMonths.map((month) => <span key={month} className={`min-w-0 flex-1 truncate text-center text-[10px] capitalize ${month === currentMonth ? "font-semibold text-ink" : "text-subtle"}`}>{shortMonth(month).slice(0, 3)}</span>)}
              </div>
              {average > 0 && <p className="mt-2 text-xs text-subtle">Linha tracejada: média das faturas fechadas ({formatCents(average)}).</p>}
            </div>
            {past.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-subtle">Faturas anteriores</p>
                <ul className="mt-1 divide-y divide-line/60">
                  {history.map((invoice) => {
                    const previous = byMonth.get(addMonths(invoice.month, -1));
                    const change = previous && previous.total > 0 ? Math.round(((invoice.total - previous.total) / previous.total) * 100) : null;
                    return (
                      <li key={invoice.month}>
                        <button type="button" disabled={!onOpen} onClick={() => open(invoice)} className="group flex w-full items-center gap-3 py-2.5 text-left">
                          <span className="min-w-0 flex-1 text-sm text-ink"><span className="inline-block first-letter:uppercase">{monthLabel(invoice.month)}</span>
                            {invoice.toReview > 0 && <span className="ml-2 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{invoice.toReview} a conferir</span>}</span>
                          {change !== null && change !== 0 && <span className="hidden text-xs text-subtle sm:inline">{change > 0 ? "▲" : "▼"} {Math.abs(change)}%</span>}
                          <span className="text-sm font-semibold tabular-nums text-ink">{formatCents(invoice.total)}</span>
                          {onOpen && <span aria-hidden className="text-subtle transition group-hover:translate-x-0.5">›</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {past.length > 6 && <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 text-sm font-semibold text-primary hover:underline">{showAll ? "Mostrar menos" : `Ver todas (${past.length})`}</button>}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
