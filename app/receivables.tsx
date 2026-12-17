"use client";

import { useMemo, useState } from "react";
import type { Transaction } from "./transactions";
import { GlassSelect, type CardEntry } from "./cards-manager";
import type { Category } from "./categories-manager";
import { formatCents } from "./lib/money";
import type { ReimbursementPart } from "./transactions";
import { parseMoneyToCents } from "./lib/money";
import { findReceivables, receiptCandidates, personKey, joinPeople, distributeOldestFirst, leftoverOf, personLedger, type Receivable } from "./lib/receivables";

const show = (date: string) => date.split("-").reverse().join("/");

/**
 * Falta receber, na Visão geral: gastos marcados "por conta de" alguém que ainda não foram devolvidos, por pessoa.
 * Cada pessoa tem o saldo acumulado (com o saldo antigo das categorias Mainha/Painho), o extrato e "Registrar devolução",
 * que reparte uma entrada entre vários gastos.
 */
export default function Receivables({ transactions, cardEntries, accounts, categories, lockedTransactionIds, legacy = {}, onApply, onAssumeLegacy, onHowTo }: {
  transactions: Transaction[]; cardEntries: CardEntry[]; accounts: Array<{ id: number; name: string }>; categories: Category[]; lockedTransactionIds: number[];
  /** Saldo em aberto nas categorias antigas da família, por pessoa (aba Família do Relatório). */
  legacy?: Record<string, { cents: number; date: string }>;
  onApply: (message: string, next: { transactions?: Transaction[]; cards?: CardEntry[]; locked?: number[] }) => void;
  /** Assume o saldo antigo da pessoa (grava em "assumido por você" da aba Família, no mês atual). */
  onAssumeLegacy?: (person: string, cents: number) => void;
  /** Leva a Lançamentos, onde se marca um gasto como "a receber". */
  onHowTo: () => void;
}) {
  const all = useMemo(() => findReceivables(transactions, cardEntries, accounts), [transactions, cardEntries, accounts]);
  const pending = all.filter((item) => item.remainingCents > 0);
  const people = useMemo(() => {
    const names = new Map<string, string>();
    for (const item of all) names.set(personKey(item.person), names.get(personKey(item.person)) ?? item.person);
    // Mainha e Painho aparecem sempre que têm histórico nas categorias antigas, mesmo em dia, para registrar devolução e ver o extrato.
    for (const [name, value] of Object.entries(legacy)) if (value.cents || value.date) names.set(personKey(name), names.get(personKey(name)) ?? name);
    return Array.from(names.values()).map((person) => {
      const k = personKey(person);
      const items = pending.filter((i) => personKey(i.person) === k);
      const oldRaw = Object.entries(legacy).find(([n]) => personKey(n) === k)?.[1];
      const old = Math.max(0, oldRaw?.cents ?? 0);
      const credit = transactions.reduce((n, t) => n + (t.type === "income" && t.reimbursesPerson && personKey(t.reimbursesPerson) === k ? leftoverOf(t) : 0), 0);
      const total = items.reduce((n, i) => n + i.remainingCents, 0) + (oldRaw?.cents ?? 0) - credit;
      return { person, items, old, credit: credit + Math.max(0, -(oldRaw?.cents ?? 0)), total, family: Boolean(oldRaw) };
    }).filter((p) => p.total > 0 || p.items.length || p.family).sort((a, b) => b.total - a.total);
  }, [all, pending, legacy, transactions]);
  const total = people.reduce((n, p) => n + Math.max(0, p.total), 0);
  const [open, setOpen] = useState<string | null>(null);
  const oldOf = (person: string) => Object.entries(legacy).find(([n]) => personKey(n) === personKey(person))?.[1].cents ?? 0;

  return (
    <section className="surface p-5 sm:p-6" aria-label="Falta receber">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">Falta receber</p>
          <p className="mt-1 text-[26px] font-bold tracking-tight text-ink tabular-nums">{formatCents(total)}</p>
          <p className="mt-0.5 text-xs text-subtle">{(() => { const owing = people.filter((p) => p.total > 0).length; return owing === 0 ? "Nada pendente." : owing === 1 ? "1 pessoa te deve." : owing + " pessoas te devem."; })()}</p>
        </div>
      </div>
      {people.length > 0 && (
        <ul className="mt-4 divide-y divide-line/60">
          {people.map((p) => (
            <li key={p.person} className="py-2">
              <button type="button" aria-expanded={open === p.person} onClick={() => setOpen(open === p.person ? null : p.person)} className="flex w-full items-center justify-between gap-3 rounded-[12px] px-1 py-1.5 text-left hover:bg-white/60">
                <span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink">{p.person}</span><span className="block text-xs text-subtle">{[p.items.length === 1 ? "1 gasto" : p.items.length ? p.items.length + " gastos" : "", p.old ? "saldo antigo " + formatCents(p.old) : "", p.credit ? "crédito " + formatCents(p.credit) : "", p.total === 0 && !p.items.length ? "em dia" : ""].filter(Boolean).join(" · ")}</span></span>
                <span className="flex shrink-0 items-center gap-2 text-sm font-semibold tabular-nums text-ink">{formatCents(Math.max(0, p.total))}<span aria-hidden className="text-subtle">{open === p.person ? "▴" : "▾"}</span></span>
              </button>
              {open === p.person && <PersonPanel person={p.person} items={p.items} old={p.old} opening={oldOf(p.person)} all={all} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds}
                legacyDate={Object.entries(legacy).find(([n]) => personKey(n) === personKey(p.person))?.[1].date} onApply={onApply} onAssumeLegacy={onAssumeLegacy} />}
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

const today = () => new Date().toISOString().slice(0, 10);
const LEGACY = "legado";

/** Uma pessoa aberta no Falta receber: ações, devolução repartida, extrato e os gastos em aberto. */
function PersonPanel({ person, items, old, opening, all, transactions, cardEntries, accounts, categories, lockedTransactionIds, legacyDate, onApply, onAssumeLegacy }: {
  person: string; items: Receivable[]; old: number; opening: number; all: Receivable[]; transactions: Transaction[]; cardEntries: CardEntry[]; accounts: Array<{ id: number; name: string }>; categories: Category[];
  lockedTransactionIds: number[]; legacyDate?: string; onApply: Apply; onAssumeLegacy?: (person: string, cents: number) => void;
}) {
  const [mode, setMode] = useState<"" | "devolucao" | "extrato">("");
  const slot = (item: Receivable) => item.key + "|" + personKey(item.person);
  const ledger = useMemo(() => personLedger(person, all, transactions, legacyDate ? { date: legacyDate, cents: opening } : undefined), [person, all, transactions, opening, legacyDate]);
  function waiveAll() {
    const mark = <T extends { receivableWaived?: Array<{ person: string; cents: number; date: string }> }>(x: T, cents: number): T => ({ ...x, receivableWaived: [...(x.receivableWaived ?? []), { person, cents, date: today() }] });
    const byFirst = new Map(items.map((i) => [i.memberKeys[0], i.remainingCents]));
    onApply(`Não vai mais cobrar ${formatCents(items.reduce((n, i) => n + i.remainingCents, 0) + old)} de ${person}.`, {
      transactions: transactions.map((t) => byFirst.has("t:" + t.id) ? mark(t, byFirst.get("t:" + t.id)!) : t),
      cards: cardEntries.map((e) => byFirst.has("c:" + e.id) ? mark(e, byFirst.get("c:" + e.id)!) : e),
    });
    if (old) onAssumeLegacy?.(person, old);
  }
  const pill = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-primary bg-primary text-white" : "border-line bg-white/70 text-muted hover:text-ink"}`;
  return (
    <div className="mt-2 space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={mode === "devolucao"} onClick={() => setMode(mode === "devolucao" ? "" : "devolucao")} className={pill(mode === "devolucao")}>Registrar devolução</button>
        <button type="button" aria-pressed={mode === "extrato"} onClick={() => setMode(mode === "extrato" ? "" : "extrato")} className={pill(mode === "extrato")}>Extrato</button>
        {(items.length > 0 || old > 0) && <button type="button" onClick={waiveAll} className="rounded-full px-3 py-1.5 text-xs font-medium text-muted hover:text-ink">Não cobrar o restante</button>}
      </div>
      {mode === "devolucao" && !items.length && !old && <p className="rounded-[14px] border border-line/70 bg-white/70 p-3 text-xs text-muted">Nada em aberto com {person} para abater. Quando marcar um gasto com “A receber de” {person}, a devolução pode ser registrada aqui.</p>}
      {mode === "devolucao" && (items.length > 0 || old > 0) && <SplitReceipt person={person} items={items} old={old} legacyDate={legacyDate} transactions={transactions} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} onApply={onApply} onDone={() => setMode("extrato")} />}
      {mode === "extrato" && !ledger.length && <p className="rounded-[14px] border border-line/70 bg-white/70 p-3 text-xs text-muted">Nada em aberto com {person}: o saldo das categorias antigas está zerado e ainda não há gasto novo marcado com “A receber de”.</p>}
      {mode === "extrato" && ledger.length > 0 && (
        <div className="overflow-x-auto rounded-[14px] border border-line/70 bg-white/70 p-3">
          <table className="w-full min-w-[420px] text-xs tabular-nums">
            <thead><tr className="border-b border-line text-left text-subtle"><th className="py-1.5">Data</th><th>Lançamento</th><th className="text-right">Valor</th><th className="text-right">Saldo</th></tr></thead>
            <tbody>{ledger.map((l, i) => (
              <tr key={i} className="border-b border-line/60 last:border-0">
                <td className="whitespace-nowrap py-1.5 pr-2">{show(l.date)}</td>
                <td className="pr-2">{l.description}{l.kind === "devolucao" ? <span className="text-subtle"> · devolução</span> : null}</td>
                <td className={`whitespace-nowrap text-right ${l.cents < 0 ? (l.kind === "nao-cobrado" ? "text-muted" : "text-income") : "text-ink"}`}>{l.cents < 0 ? "− " : "+ "}{formatCents(Math.abs(l.cents))}</td>
                <td className={`whitespace-nowrap text-right font-semibold ${l.balanceCents > 0 ? "text-amber-700" : "text-subtle"}`}>{formatCents(l.balanceCents)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 0 && <ul className="space-y-2">{items.map((item) => <ReceivableItem key={slot(item)} item={item} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} onApply={onApply} />)}</ul>}
    </div>
  );
}

/** Uma entrada repartida entre os gastos em aberto da pessoa: começa pelos mais antigos e cada valor pode ser trocado. */
function SplitReceipt({ person, items, old, legacyDate, transactions, accounts, categories, lockedTransactionIds, onApply, onDone }: {
  person: string; items: Receivable[]; old: number; legacyDate?: string; transactions: Transaction[]; accounts: Array<{ id: number; name: string }>; categories: Category[];
  lockedTransactionIds: number[]; onApply: Apply; onDone: () => void;
}) {
  const rows = useMemo(() => [...(old ? [{ key: LEGACY, date: legacyDate ?? "0000-00-00", description: "Saldo antigo (categoria " + person + ")", remainingCents: old, ok: true }] : []),
    ...items.map((i) => ({ key: i.key, date: i.date, description: i.description, remainingCents: i.remainingCents, ok: Boolean(classOf(i, categories)) }))].sort((a, b) => a.date.localeCompare(b.date)), [items, old, legacyDate, person, categories]);
  const oldest = rows[0]?.date ?? today();
  const candidates = useMemo(() => transactions
    .filter((t) => t.type === "income" && !t.reimbursesId && !t.reimbursesParts?.length && !t.internalTransferPairId && !t.ignored && t.date >= oldest)
    .sort((a, b) => Number(b.isReimbursement === true) - Number(a.isReimbursement === true) || b.date.localeCompare(a.date)).slice(0, 40), [transactions, oldest]);
  const [incomeId, setIncomeId] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const income = transactions.find((t) => String(t.id) === incomeId);
  function pick(value: string) {
    setIncomeId(value);
    const t = transactions.find((x) => String(x.id) === value);
    if (!t) return setAmounts({});
    const split = distributeOldestFirst(t.amountCents, rows.filter((r) => r.ok));
    setAmounts(Object.fromEntries(split.map(({ item, cents }) => [item.key, cents ? (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""])));
  }
  const cents = (key: string) => { try { return amounts[key]?.trim() ? parseMoneyToCents(amounts[key]) : 0; } catch { return NaN; } };
  const used = rows.reduce((n, r) => n + (cents(r.key) || 0), 0);
  const invalid = rows.some((r) => Number.isNaN(cents(r.key)) || cents(r.key) < 0 || cents(r.key) > r.remainingCents);
  const leftover = income ? income.amountCents - used : 0;
  function save() {
    if (!income || income.type !== "income" || invalid || leftover < 0 || !used) return;
    const parts: ReimbursementPart[] = rows.filter((r) => cents(r.key) > 0).map((r) => {
      if (r.key === LEGACY) return { key: "f:" + person, person, cents: cents(r.key) };
      const c = classOf(items.find((i) => i.key === r.key)!, categories)!;
      return { key: r.key, person, cents: cents(r.key), ...c };
    });
    const first = parts.find((p) => !p.key.startsWith("f:"));
    onApply(`Devolução de ${formatCents(income.amountCents)} repartida em ${parts.length} ${parts.length === 1 ? "gasto" : "gastos"} de ${person}.`, {
      transactions: transactions.map((t) => t.id === income.id && t.type === "income" ? { ...t, isReimbursement: true, reimbursesParts: parts, reimbursesId: first?.key, reimbursesPerson: person,
        ...(first ? { categoryId: first.categoryId!, subcategoryId: first.subcategoryId!, group: first.group!, subcategory: first.subcategory! } : {}) } : t),
      locked: Array.from(new Set([...lockedTransactionIds, income.id])),
    });
    onDone();
  }
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "Conta";
  return (
    <div className="rounded-[14px] border border-line/70 bg-white/70 p-3">
      <GlassSelect label="Entrada recebida" value={incomeId}
        options={[{ value: "", label: "Escolher a entrada que " + person + " mandou" }, ...candidates.map((t) => ({ value: String(t.id), label: formatCents(t.amountCents) + " · " + (t.displayDescription || t.description), detail: show(t.date) + " · Conta " + accountName((t as { accountId: number }).accountId) + (t.isReimbursement ? " · já marcada como reembolso" : "") }))]}
        onChange={pick} />
      {income && <>
        <p className="mt-3 text-xs text-muted">Repartido do gasto mais antigo para o mais novo. Troque os valores se ela pagou outra coisa.</p>
        <ul className="mt-2 space-y-1.5">{rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0"><span className="block truncate font-medium text-ink">{r.description}</span><span className="text-subtle">{r.key === LEGACY ? "aba Família" : show(r.date)} · falta {formatCents(r.remainingCents)}{r.ok ? "" : " · classifique antes"}</span></span>
            <input inputMode="decimal" aria-label={"Valor para " + r.description} disabled={!r.ok} placeholder="0,00" value={amounts[r.key] ?? ""} onChange={(e) => setAmounts({ ...amounts, [r.key]: e.target.value })}
              className={`w-24 shrink-0 rounded-lg border px-2 py-1 text-right ${Number.isNaN(cents(r.key)) || cents(r.key) > r.remainingCents ? "border-rose-400 bg-rose-50" : "border-line bg-white"} disabled:opacity-40`} />
          </li>))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5">
          <p className="text-xs text-muted">{leftover < 0 ? <span className="text-rose-700">Passou {formatCents(-leftover)} do valor da entrada.</span>
            : leftover > 0 ? <>Sobram <b className="text-ink">{formatCents(leftover)}</b>: ficam como crédito de {person} e abatem o próximo gasto.</> : <>Entrada usada por inteiro.</>}</p>
          <button type="button" disabled={invalid || leftover < 0 || !used} onClick={save} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Confirmar</button>
        </div>
      </>}
    </div>
  );
}

const classOf = (item: Receivable, categories: Category[]) => {
  const category = categories.find((c) => c.id === item.categoryId && c.type === "expense");
  const sub = category?.subcategories.find((s) => s.id === item.subcategoryId);
  return category && sub ? { categoryId: category.id, subcategoryId: sub.id, group: category.name, subcategory: sub.name } : null;
};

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
  // Não vou cobrar: grava quanto deixou de cobrar desta pessoa (o gasto continua marcado, para o extrato dela). As outras continuam devendo a parte delas.
  function forgive() {
    const mark = <T extends { receivableWaived?: Array<{ person: string; cents: number; date: string }> }>(x: T): T =>
      ({ ...x, receivableWaived: [...(x.receivableWaived ?? []), { person: item.person, cents: item.remainingCents, date: new Date().toISOString().slice(0, 10) }] });
    onApply(`${item.description}: não fica mais a receber de ${item.person}.`, item.kind === "conta"
      ? { transactions: transactions.map((t) => t.id === item.id ? mark(t) : t) }
      : { cards: cardEntries.map((e) => e.id === item.memberIds[0] ? mark(e) : e) });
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
          {item.waivedCents > 0 && <p className="text-[11px] text-muted">não cobrado {formatCents(item.waivedCents)}</p>}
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
