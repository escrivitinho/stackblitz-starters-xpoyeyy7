"use client";
import { useMemo, useState } from "react";
import type { Transaction } from "./transactions";
import type { Category } from "./categories-manager";
import { formatCents, parseMoneyToCents } from "./lib/money";
import { classifyForReport } from "./lib/report-classify";
import { FAMILY_CATEGORIES, type FamilyAssumptions } from "./lib/report-items";
import { DEFAULT_BUDGET, budgetKey, type Budget } from "./lib/budget";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const money = (cents: number) => formatCents(cents);
const monthLabel = (key: string) => (MONTHS[Number(key.slice(5, 7)) - 1] ?? key) + " de " + key.slice(0, 4);
const fromCard = (t: Transaction) => t.source === "csv" && "accountId" in t && t.accountId === 0;
const toKey = (d: Date) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");

/** Campo de valor: grava ao sair do campo ou com Enter. */
function LimitInput({ value, onCommit, label }: { value: number; onCommit: (cents: number) => void; label: string }) {
  const format = (cents: number) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [text, setText] = useState(format(value));
  const [invalid, setInvalid] = useState(false);
  const [last, setLast] = useState(value);
  if (last !== value) { setLast(value); setText(format(value)); setInvalid(false); }
  const commit = () => {
    try { const cents = parseMoneyToCents(text || "0"); if (cents < 0) throw new Error(); setInvalid(false); if (cents !== value) onCommit(cents); else setText(format(value)); }
    catch { setInvalid(true); }
  };
  return <label className="flex items-center gap-1.5 text-xs text-subtle">Teto R$
    <input inputMode="decimal" aria-label={label} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      className={`w-24 rounded-lg border px-2 py-1 text-right text-xs tabular-nums text-ink ${invalid ? "border-rose-400 bg-rose-50" : "border-line bg-white/80"}`} />
  </label>;
}

function Bar({ spent, limit }: { spent: number; limit: number }) {
  const ratio = limit > 0 ? spent / limit : spent > 0 ? 2 : 0;
  const color = ratio > 1 ? "bg-rose-400" : ratio >= 0.8 ? "bg-amber-400" : "bg-emerald-500";
  return <div className="h-2.5 overflow-hidden rounded-full bg-white/60 shadow-inner"><div className={`h-full rounded-full ${color} transition-all duration-300`} style={{ width: Math.min(100, Math.round(ratio * 100)) + "%" }} /></div>;
}

export default function BudgetScreen({ transactions, categories, familyAssumptions = {}, budget, onBudgetChange, onOpenItems }: {
  transactions: Transaction[]; categories: Category[]; familyAssumptions?: FamilyAssumptions; budget: Budget | null; onBudgetChange: (value: Budget | null) => void;
  /** Abre Lançamentos mostrando só estes lançamentos (conta por id, cartão pelo id da compra). */
  onOpenItems?: (label: string, transactionIds: number[], cardIds: string[]) => void;
}) {
  const plan = budget ?? DEFAULT_BUDGET;
  const now = new Date();
  const currentKey = toKey(now);
  const monthOptions = Array.from({ length: 12 }, (_, i) => toKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  const [month, setMonth] = useState(currentKey);
  const classified = useMemo(() => classifyForReport(transactions, categories), [transactions, categories]);

  const data = useMemo(() => {
    const items = classified.filter(({ transaction: t, type, family }) => t.date.startsWith(month) && !t.internalTransferPairId && t.type !== "transfer" && type === "expense" && !family);
    const assumed = FAMILY_CATEGORIES.reduce((n, person) => n + (familyAssumptions[person]?.[month] ?? 0), 0);
    const total = items.reduce((n, item) => n + item.signedAmount, 0) + assumed;
    const groups = plan.groups.map((group) => {
      const keys = new Set(group.subcategories.map((s) => { const [c, sub] = s.split(" › "); return budgetKey(c ?? "", sub ?? ""); }));
      const mine = items.filter((item) => keys.has(budgetKey(item.group || "", item.subcategory || "")));
      return { ...group, spent: mine.reduce((n, item) => n + item.signedAmount, 0), times: mine.filter((item) => item.signedAmount > 0).length,
        transactionIds: mine.filter((item) => !fromCard(item.transaction)).map((item) => item.transaction.id),
        cardIds: mine.filter((item) => fromCard(item.transaction)).map((item) => String(item.transaction.externalId)) };
    });
    const inGroups = groups.reduce((n, g) => n + g.spent, 0);
    const groupKeys = new Set(plan.groups.flatMap((group) => group.subcategories.map((s) => { const [c, sub] = s.split(" › "); return budgetKey(c ?? "", sub ?? ""); })));
    const restRefunds = items.filter((item) => item.signedAmount < 0 && !groupKeys.has(budgetKey(item.group || "", item.subcategory || ""))).reduce((n, item) => n + item.signedAmount, 0);
    // Parcelas lançadas à mão têm data de fatura futura: só conta o que já aconteceu.
    const todayIso = new Date().toLocaleDateString("en-CA");
    const lastCard = classified.filter(({ transaction: t }) => fromCard(t) && t.date <= todayIso).map(({ transaction: t }) => t.date).sort().pop() ?? null;
    return { total, groups, rest: total - inGroups, restRefunds, lastCard };
  }, [classified, month, plan, familyAssumptions]);

  const isCurrent = month === currentKey;
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const today = now.getDate();
  const daysLeft = isCurrent ? daysInMonth - today + 1 : 0;
  const projection = isCurrent && today > 0 ? Math.round((data.total / today) * daysInMonth) : data.total;
  const left = plan.monthlyLimitCents - data.total;
  const perDay = isCurrent && daysLeft > 0 ? Math.max(0, Math.round(left / daysLeft)) : 0;
  const cardMissing = !data.lastCard || data.lastCard < month + "-01";
  const cardPartial = !cardMissing && isCurrent;

  const edit = (change: (draft: Budget) => void) => { const draft: Budget = JSON.parse(JSON.stringify(plan)); change(draft); onBudgetChange(draft); };
  const lastCardText = data.lastCard ? data.lastCard.split("-").reverse().join("/") : "";

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-2xl text-sm text-subtle">Tetos para o mês. Conta e cartão, já sem reembolsos, com a mesma classificação do Relatório. Mainha e Painho ficam fora, exceto o que você assumiu.</p>
      <label className="flex items-center gap-2 text-sm text-muted">Mês <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl border border-line bg-white px-4 py-2">{monthOptions.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}</select></label>
    </div>

    {(cardMissing || cardPartial) && <div className="rounded-2xl border border-line bg-white/70 p-4 text-sm leading-relaxed text-muted"><b className="text-amber-700">Atenção: </b>
      {cardMissing
        ? <>As compras do cartão de {MONTHS[Number(month.slice(5, 7)) - 1]} ainda não entraram no MONEO{data.lastCard ? <> (a última é de {lastCardText})</> : null}. Por enquanto, os valores abaixo mostram só a conta.</>
        : <>Compras do cartão importadas até {lastCardText}. O que foi comprado depois só aparece quando a fatura entrar.</>}
      {" "}Para acompanhar durante o mês, lance as compras do cartão à mão em Cartões ou importe a fatura aberta.
    </div>}

    <section className="surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-semibold text-ink">Gasto do mês</h3><p className="mt-0.5 text-xs text-subtle">{monthLabel(month)}{isCurrent ? " · faltam " + daysLeft + (daysLeft === 1 ? " dia" : " dias") : ""}</p></div>
        <LimitInput label="Teto do mês" value={plan.monthlyLimitCents} onCommit={(cents) => edit((d) => { d.monthlyLimitCents = cents; })} />
      </div>
      <p className="mt-4 text-2xl font-semibold tabular-nums text-ink">{money(data.total)} <span className="text-sm font-normal text-subtle">de {money(plan.monthlyLimitCents)}</span></p>
      <div className="mt-3"><Bar spent={data.total} limit={plan.monthlyLimitCents} /></div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span className={left >= 0 ? "text-income" : "text-expense"}>{left >= 0 ? "Sobram " + money(left) : "Passou " + money(-left)}</span>
        {isCurrent && left > 0 && <span className="text-muted">Dá para gastar {money(perDay)} por dia até o fim do mês</span>}
        {isCurrent && today > 3 && <span className={projection > plan.monthlyLimitCents ? "text-expense" : "text-muted"}>No ritmo atual, o mês fecha em {money(projection)}</span>}
      </div>
    </section>

    <section className="surface p-5 sm:p-6">
      <h3 className="font-semibold text-ink">Tetos por categoria</h3>
      <div className="mt-4 space-y-5">{data.groups.map((group) => <div key={group.id}>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="min-w-0"><p className="text-sm font-semibold text-ink">{group.name}</p><p className="text-xs text-subtle">{onOpenItems && group.times > 0
            ? <button type="button" onClick={() => onOpenItems(group.name + " · " + monthLabel(month), group.transactionIds, group.cardIds)} title="Ver em Lançamentos" className="font-medium text-muted underline underline-offset-4 hover:text-ink">{group.times} {group.times === 1 ? "compra" : "compras"} ›</button>
            : <>{group.times} {group.times === 1 ? "compra" : "compras"}</>}{group.note ? " · " + group.note : ""}</p></div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold tabular-nums text-ink">{money(group.spent)}{group.limitCents !== null && <span className="font-normal text-subtle"> de {money(group.limitCents)}</span>}</span>
            {group.limitCents !== null && <LimitInput label={"Teto de " + group.name} value={group.limitCents} onCommit={(cents) => edit((d) => { const g = d.groups.find((x) => x.id === group.id); if (g) g.limitCents = cents; })} />}
          </div>
        </div>
        {group.limitCents !== null
          ? <>
              <Bar spent={group.spent} limit={group.limitCents} />
              <p className={`mt-1 text-xs ${group.spent > group.limitCents ? "text-expense" : "text-subtle"}`}>{group.spent > group.limitCents ? "Passou " + money(group.spent - group.limitCents) : "Sobram " + money(group.limitCents - group.spent)}</p>
            </>
          : <p className="text-xs text-subtle">Sem teto: entra no gasto do mês, mas não fica vermelho.</p>}
      </div>)}</div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-sm">
        <span className="text-muted">Todo o resto do gasto, sem teto próprio</span>
        <span className="font-semibold tabular-nums text-ink">{money(data.rest)}</span>
      </div>
      {data.restRefunds < 0 && <p className="mt-1 text-xs text-subtle">Já descontados {money(-data.restRefunds)} de reembolsos e estornos deste mês{data.rest < 0 ? ", que passaram do resto do gasto. Isso costuma acontecer quando o reembolso chega num mês e a compra foi em outro" : ""}.</p>}
    </section>

    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-subtle">
      <p>{budget ? "Valores seus." : "Valores sugeridos a partir da sua média de jan a nov de 2026. Edite qualquer um e eles passam a ser seus."}</p>
      {budget && <button type="button" onClick={() => onBudgetChange(null)} className="rounded-full border border-line bg-white/75 px-3 py-1.5 font-medium text-muted hover:bg-white">Voltar aos valores sugeridos</button>}
    </div>
  </div>;
}
