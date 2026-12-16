"use client";

import { useMemo, useState } from "react";
import type { Transaction } from "./transactions";
import { GlassSelect, type CardEntry } from "./cards-manager";
import type { Category } from "./categories-manager";
import { formatCents } from "./lib/money";
import { findReceivables, receiptCandidates, sharesOf, encodeShares, personKey, joinPeople, type Receivable } from "./lib/receivables";

const show = (date: string) => date.split("-").reverse().join("/");

/**
 * Falta receber, na Visão geral: gastos marcados "por conta de" alguém que ainda não foram devolvidos.
 * Vincular uma entrada como recebimento marca a entrada como reembolso do gasto (abate a despesa no relatório).
 */
export default function Receivables({ transactions, cardEntries, accounts, categories, lockedTransactionIds, onApply, onHowTo }: {
  transactions: Transaction[]; cardEntries: CardEntry[]; accounts: Array<{ id: number; name: string }>; categories: Category[]; lockedTransactionIds: number[];
  onApply: (message: string, next: { transactions?: Transaction[]; cards?: CardEntry[]; locked?: number[] }) => void;
  /** Leva a Lançamentos, onde se marca um gasto como "a receber". */
  onHowTo: () => void;
}) {
  const all = useMemo(() => findReceivables(transactions, cardEntries, accounts), [transactions, cardEntries, accounts]);
  const pending = all.filter((item) => item.remainingCents > 0);
  const people = useMemo(() => {
    const map = new Map<string, Receivable[]>();
    for (const item of pending) map.set(item.person, [...(map.get(item.person) ?? []), item]);
    return Array.from(map.entries()).map(([person, items]) => ({ person, items, total: items.reduce((n, i) => n + i.remainingCents, 0) })).sort((a, b) => b.total - a.total);
  }, [pending]);
  const total = pending.reduce((n, item) => n + item.remainingCents, 0);
  const [open, setOpen] = useState<string | null>(null);
  const slot = (item: Receivable) => item.key + "|" + personKey(item.person);

  return (
    <section className="surface p-5 sm:p-6" aria-label="Falta receber">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">Falta receber</p>
          <p className="mt-1 text-[26px] font-bold tracking-tight text-ink tabular-nums">{formatCents(total)}</p>
          <p className="mt-0.5 text-xs text-subtle">{(() => { const count = new Set(pending.map((item) => item.key)).size; return count === 0 ? "Nada pendente." : count === 1 ? "1 gasto que alguém vai te devolver." : count + " gastos que outras pessoas vão te devolver."; })()}</p>
        </div>
      </div>
      {people.length > 0 && (
        <ul className="mt-4 divide-y divide-line/60">
          {people.map(({ person, items, total: owed }) => (
            <li key={person} className="py-2">
              <button type="button" aria-expanded={open === person} onClick={() => setOpen(open === person ? null : person)} className="flex w-full items-center justify-between gap-3 rounded-[12px] px-1 py-1.5 text-left hover:bg-white/60">
                <span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink">{person}</span><span className="block text-xs text-subtle">{items.length === 1 ? "1 gasto" : items.length + " gastos"}</span></span>
                <span className="flex shrink-0 items-center gap-2 text-sm font-semibold tabular-nums text-ink">{formatCents(owed)}<span aria-hidden className="text-subtle">{open === person ? "▴" : "▾"}</span></span>
              </button>
              {open === person && (
                <ul className="mt-2 space-y-2">
                  {items.map((item) => <ReceivableItem key={slot(item)} item={item} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} onApply={onApply} />)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onHowTo} className="mt-3 text-left text-xs text-subtle hover:text-ink">
        Para marcar um gasto que alguém vai te devolver, abra-o em Lançamentos e preencha “A receber de”. ›
      </button>
    </section>
  );
}

type Apply = (message: string, next: { transactions?: Transaction[]; cards?: CardEntry[]; locked?: number[] }) => void;

/**
 * Um gasto a receber de uma pessoa: quanto falta, a entrada que pagou (vincular) e "Não vou cobrar".
 * Usado no cartão Falta receber e em Cartões → Compras parceladas.
 */
export function ReceivableItem({ item, transactions, cardEntries, accounts, categories, lockedTransactionIds, onApply, showDescription = true }: {
  item: Receivable; transactions: Transaction[]; cardEntries: CardEntry[]; accounts: Array<{ id: number; name: string }>; categories: Category[]; lockedTransactionIds: number[];
  onApply: Apply; showDescription?: boolean;
}) {
  const [picked, setPicked] = useState("");
  const category = categories.find((c) => c.id === item.categoryId && c.type === "expense");
  const sub = category?.subcategories.find((s) => s.id === item.subcategoryId);
  const classification = category && sub ? { categoryId: category.id, subcategoryId: sub.id, group: category.name, subcategory: sub.name } : null;
  const candidates = useMemo(() => receiptCandidates(item, transactions, accounts), [item, transactions, accounts]);

  function link(incomeId: number) {
    if (!classification) return;
    const income = transactions.find((t) => t.id === incomeId);
    if (!income || income.type !== "income") return;
    const left = Math.max(0, item.remainingCents - income.amountCents);
    onApply(left === 0 ? `Recebido de ${item.person}: gasto quitado.` : `Recebimento vinculado. Ainda falta ${formatCents(left)} de ${item.person}.`, {
      transactions: transactions.map((t) => t.id === incomeId && t.type === "income" ? { ...t, isReimbursement: true, reimbursesId: item.key, reimbursesPerson: item.person, ...classification } : t),
      locked: Array.from(new Set([...lockedTransactionIds, incomeId])),
    });
    setPicked("");
  }
  // Tira só esta pessoa; as outras continuam devendo a parte delas.
  function forgive() {
    const without = <T extends { amountCents: number; paidFor?: string; receivableCents?: number; receivableShares?: Array<{ person: string; cents: number }> }>(x: T): T =>
      ({ ...x, ...encodeShares(x.amountCents, sharesOf(x).filter((s) => personKey(s.person) !== personKey(item.person))) });
    onApply(`${item.description}: não fica mais a receber de ${item.person}.`, item.kind === "conta"
      ? { transactions: transactions.map((t) => t.id === item.id ? without(t) : t) }
      : { cards: cardEntries.map((e) => item.memberIds.includes(e.id) ? without(e) : e) });
  }

  return (
    <li className="rounded-[14px] border border-line/70 bg-white/70 p-3" aria-label={"A receber de " + item.person}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-ink">{showDescription ? item.description : item.person}</p>
          <p className="mt-0.5 text-xs text-muted">{showDescription ? show(item.date) + " · " + item.origin + " · " : ""}{item.sharedWith.length ? "dividido com " + joinPeople(item.sharedWith) + " (total " + formatCents(item.expenseCents) + ")" : item.owedCents < item.expenseCents ? "parte de " + formatCents(item.expenseCents) : item.installments ? "total da compra" : "valor inteiro"}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular-nums text-ink">{formatCents(item.remainingCents)}</p>
          {item.receivedCents > 0 && <p className="text-[11px] text-income">já recebido {formatCents(item.receivedCents)}</p>}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-end gap-2">
        {classification ? (candidates.length ? <>
          <div className="min-w-[200px] flex-1">
            <GlassSelect label="Entrada que pagou" value={picked}
              options={[{ value: "", label: "Escolher entrada recebida" }, ...candidates.map((c) => ({ value: String(c.id), label: formatCents(c.amountCents) + " · " + c.description, detail: show(c.date) + " · " + c.origin + (c.flagged ? " · já marcada como reembolso" : "") }))]}
              onChange={setPicked} />
          </div>
          <button type="button" disabled={!picked} onClick={() => link(Number(picked))} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Vincular</button>
        </> : <p className="flex-1 text-xs text-subtle">Nenhuma entrada recebida até 180 dias depois. Quando o dinheiro cair na conta, ela aparece aqui.</p>)
          : <p className="flex-1 text-xs text-amber-800">Classifique este gasto antes de vincular o recebimento (o reembolso usa a mesma categoria).</p>}
        <button type="button" onClick={forgive} className="rounded-full px-3 py-2 text-xs font-medium text-muted hover:text-ink">Não vou cobrar</button>
      </div>
    </li>
  );
}
