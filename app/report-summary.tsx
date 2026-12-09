"use client";
import { useMemo } from "react";
import type { Transaction } from "./transactions";
import { formatCents } from "./lib/money";
import { FAMILY_CATEGORIES, ASSUMED_SUBCATEGORY, type FamilyAssumptions } from "./lib/report-items";
import { normalizeKey } from "./lib/text";

/** Lançamento já classificado pelo Relatório (mesma regra das outras abas). */
export type SummaryItem = {
  transaction: Transaction;
  type: string;
  signedAmount: number;
  group: string;
  subcategory: string;
  family?: string;
};

const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const money = (cents: number) => formatCents(cents);
const short = (key: string) => MONTH_SHORT[Number(key.slice(5, 7)) - 1] ?? key;
const span = (keys: string[]) => (keys.length === 0 ? "" : keys.length === 1 ? short(keys[0]) : short(keys[0]) + " a " + short(keys[keys.length - 1]));
const fromCard = (t: Transaction) => t.source === "csv" && "accountId" in t && t.accountId === 0;
/** Salário de carteira: categoria Salário (ou Renda) com subcategoria Salário. */
const isSalary = (item: SummaryItem) => ["salario", "renda"].includes(normalizeKey(item.group || "")) && normalizeKey(item.subcategory || "").startsWith("salario");
/** Mês com receita pelo menos 25% acima do salário de sempre: projeto, salário a mais, 13º. */
const BOOST_FACTOR = 1.25;
/** Subcategorias com média menor que isto nos dois períodos ficam fora da tendência. */
const TREND_MIN_CENTS = 3000;

type Month = { key: string; income: number; salary: number; expense: number; balance: number; hasCard: boolean; count: number; complete: boolean; boosted: boolean };

export default function ReportSummary({ items, year, familyAssumptions = {} }: { items: SummaryItem[]; year: number; familyAssumptions?: FamilyAssumptions }) {
  const data = useMemo(() => {
    const now = new Date();
    const currentKey = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    const inYear = items.filter(({ transaction: t, type, family }) => t.date.startsWith(year + "-") && !t.internalTransferPairId && t.type !== "transfer" && type !== "transfer" && !family);
    const monthKeys = Array.from({ length: 12 }, (_, i) => year + "-" + String(i + 1).padStart(2, "0"));
    const yearHasCard = inYear.some((item) => fromCard(item.transaction));
    const months: Month[] = monthKeys.map((key) => {
      const list = inYear.filter((item) => item.transaction.date.startsWith(key));
      const income = list.filter((item) => item.type === "income").reduce((n, item) => n + item.signedAmount, 0);
      const salary = list.filter((item) => item.type === "income" && isSalary(item)).reduce((n, item) => n + item.signedAmount, 0);
      const assumed = FAMILY_CATEGORIES.reduce((n, person) => n + (familyAssumptions[person]?.[key] ?? 0), 0);
      const expense = list.filter((item) => item.type === "expense").reduce((n, item) => n + item.signedAmount, 0) + assumed;
      const hasCard = list.some((item) => fromCard(item.transaction));
      // Completo: já terminou e, se o ano tem cartão, a fatura daquele mês já foi importada.
      const complete = key < currentKey && list.length > 0 && (!yearHasCard || hasCard);
      return { key, income, salary, expense, balance: income - expense, hasCard, count: list.length, complete, boosted: false };
    });
    const complete = months.filter((m) => m.complete);
    const salaries = complete.map((m) => m.salary).filter((v) => v > 0).sort((a, b) => a - b);
    const median = salaries.length ? (salaries.length % 2 ? salaries[(salaries.length - 1) / 2] : Math.round((salaries[salaries.length / 2 - 1] + salaries[salaries.length / 2]) / 2)) : 0;
    complete.forEach((m) => { m.boosted = median > 0 && m.income >= median * BOOST_FACTOR; });
    const n = complete.length;
    const income = complete.reduce((s, m) => s + m.income, 0);
    const expense = complete.reduce((s, m) => s + m.expense, 0);
    const avgExpense = n ? Math.round(expense / n) : 0;
    const coverage = avgExpense ? Math.round((median / avgExpense) * 100) : 0;
    const negative = complete.filter((m) => m.balance < 0).length;
    const positive = complete.filter((m) => m.balance >= 0);
    const positiveBoosted = positive.filter((m) => m.boosted).length;
    const plain = complete.filter((m) => !m.boosted);
    const plainAvgBalance = plain.length ? Math.round(plain.reduce((s, m) => s + m.balance, 0) / plain.length) : 0;
    const left = months.filter((m) => !m.complete && m.count > 0);

    // Subcategorias de gasto nos meses completos: total, quantas compras e média de cada uma.
    const completeKeys = new Set(complete.map((m) => m.key));
    const half = Math.ceil(n / 2);
    const firstKeys = complete.slice(0, half).map((m) => m.key);
    const secondKeys = complete.slice(half).map((m) => m.key);
    const subs = new Map<string, { category: string; sub: string; total: number; times: number; first: number; second: number }>();
    for (const item of inYear) {
      const key = item.transaction.date.slice(0, 7);
      if (item.type !== "expense" || !completeKeys.has(key)) continue;
      const category = (item.group || "Sem categoria").trim() || "Sem categoria";
      const sub = (item.subcategory || "Sem subcategoria").trim() || "Sem subcategoria";
      const id = category + " › " + sub;
      const row = subs.get(id) ?? { category, sub, total: 0, times: 0, first: 0, second: 0 };
      row.total += item.signedAmount;
      if (item.signedAmount > 0) row.times += 1; // Reembolsos e estornos abatem o total, mas não são compras.
      if (firstKeys.includes(key)) row.first += item.signedAmount; else row.second += item.signedAmount;
      subs.set(id, row);
    }
    for (const [person, byMonth] of Object.entries(familyAssumptions)) {
      for (const [key, cents] of Object.entries(byMonth)) {
        if (!completeKeys.has(key)) continue;
        const id = person + " › " + ASSUMED_SUBCATEGORY;
        const row = subs.get(id) ?? { category: person, sub: ASSUMED_SUBCATEGORY, total: 0, times: 0, first: 0, second: 0 };
        row.total += cents; row.times += 1;
        if (firstKeys.includes(key)) row.first += cents; else row.second += cents;
        subs.set(id, row);
      }
    }
    const rows = Array.from(subs.values());
    const top = rows.filter((r) => r.total > 0).sort((a, b) => b.total - a.total).slice(0, 12);
    const trend = secondKeys.length && firstKeys.length
      ? rows.map((r) => ({ ...r, firstAvg: Math.round(r.first / firstKeys.length), secondAvg: Math.round(r.second / secondKeys.length) }))
          .filter((r) => Math.max(r.firstAvg, r.secondAvg) >= TREND_MIN_CENTS)
          .map((r) => ({ ...r, diff: r.secondAvg - r.firstAvg }))
          // Só mudanças que importam: pelo menos R$ 10 e 10% por mês.
          .filter((r) => Math.abs(r.diff) >= Math.max(1000, Math.round(Math.max(r.firstAvg, r.secondAvg) * 0.1)))
      : [];
    const rising = trend.filter((r) => r.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 5);
    const falling = trend.filter((r) => r.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 3);
    return { months, complete, n, income, expense, balance: income - expense, avgExpense, median, coverage, negative, positive: positive.length, positiveBoosted, plain: plain.length, plainAvgBalance, left, currentKey, top, rising, falling, firstKeys, secondKeys };
  }, [items, year, familyAssumptions]);

  if (data.n === 0) {
    return <section className="surface p-5 sm:p-6"><h3 className="font-semibold text-ink">Resumo de {year}</h3><p className="mt-2 text-sm text-subtle">Ainda não há meses completos em {year}. Um mês entra no resumo depois que termina e a fatura do cartão dele é importada.</p></section>;
  }

  const period = span(data.complete.map((m) => m.key));
  const maxAbs = Math.max(1, ...data.months.map((m) => Math.abs(m.balance)));
  const cards = [
    { label: "Receita", value: data.income, note: "Salário, projetos e outras entradas", color: "text-income" },
    { label: "Gasto", value: data.expense, note: "Conta e cartão, já sem reembolsos", color: "text-expense" },
    { label: "Receita menos gasto", value: data.balance, note: "Soma de " + period, color: data.balance >= 0 ? "text-income" : "text-expense" },
    { label: "Gasto médio por mês", value: data.avgExpense, note: "Média de " + data.n + (data.n === 1 ? " mês" : " meses"), color: "text-ink" },
  ];

  return <div className="space-y-6">
    <section className="surface p-5 sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-subtle">{period} de {year}</p>
      <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-ink">
        A diferença entre o que entrou e o que você gastou foi de <b className={data.balance >= 0 ? "text-income" : "text-expense"}>{money(data.balance)}</b>, e {data.negative === 0 ? <>nenhum dos {data.n} meses fechou no vermelho.</> : <><b>{data.negative}</b> dos {data.n} meses {data.negative === 1 ? "fechou" : "fecharam"} no vermelho.</>}
        {data.median > 0 && <> Seu salário de sempre, de <b>{money(data.median)}</b>, cobre <b className={data.coverage >= 100 ? "text-income" : "text-expense"}>{data.coverage}%</b> do gasto médio de um mês ({money(data.avgExpense)}).</>}
      </p>
      {data.median > 0 && data.positive > 0 && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
        {data.positiveBoosted === data.positive
          ? <>{data.positive === 1 ? "O único mês positivo teve" : "Todos os " + data.positive + " meses positivos tiveram"} receita bem acima do salário, como projeto ou salário a mais.</>
          : <>{data.positiveBoosted} dos {data.positive} meses positivos tiveram receita bem acima do salário, como projeto ou salário a mais.</>}
        {data.plain > 0 && <> Nos {data.plain} meses só com o salário, o saldo médio foi de <b className={data.plainAvgBalance >= 0 ? "text-income" : "text-expense"}>{money(data.plainAvgBalance)}</b>.</>}
      </p>}
    </section>

    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{cards.map((card) => <div key={card.label} className="rounded-2xl border border-white bg-white/70 p-4 shadow-sm sm:p-5">
      <p className="text-sm text-subtle">{card.label}</p>
      <p className={`mt-2 text-lg font-semibold tabular-nums sm:text-xl ${card.color}`}>{money(card.value)}</p>
      <p className="mt-1 text-xs text-subtle">{card.note}</p>
    </div>)}</div>

    <section className="surface p-5 sm:p-6">
      <h3 className="font-semibold text-ink">Quanto sobrou ou faltou em cada mês</h3>
      <p className="mt-1 text-xs text-subtle">O selo <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">+ extra</span> marca os meses com receita pelo menos 25% acima do salário de sempre. Meses mais claros ficam fora das médias.</p>
      <div className="mt-5 space-y-2">{data.months.filter((m) => m.count > 0).map((m) => {
        const width = Math.max(2, Math.round((Math.abs(m.balance) / maxAbs) * 100));
        return <div key={m.key} className={`grid grid-cols-[4.5rem_1fr_6.5rem] items-center gap-3 text-sm sm:grid-cols-[6rem_1fr_8rem] ${m.complete ? "" : "opacity-40"}`} title={`Receita ${money(m.income)} · Gasto ${money(m.expense)}`}>
          <span className="flex items-center gap-1.5 font-medium text-muted">{short(m.key)}{m.boosted && <span className="whitespace-nowrap rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">+ extra</span>}</span>
          <div className="grid grid-cols-2 items-center">
            <div className="flex justify-end">{m.balance < 0 && <div className="h-3.5 rounded-l-md bg-rose-400" style={{ width: width + "%" }} />}</div>
            <div className="flex items-center gap-2 border-l border-line">{m.balance >= 0 && <div className="h-3.5 rounded-r-md bg-emerald-500" style={{ width: width + "%" }} />}</div>
          </div>
          <span className={`text-right font-semibold tabular-nums ${m.balance >= 0 ? "text-income" : "text-expense"}`}>{money(m.balance)}</span>
        </div>;
      })}</div>
    </section>

    <section className="surface p-5 sm:p-6">
      <h3 className="font-semibold text-ink">Onde o dinheiro vai, compra a compra</h3>
      <p className="mt-1 text-xs text-subtle">As 12 subcategorias que mais pesaram em {period}, com quantas compras houve e o valor médio de cada uma. Gasto pequeno e frequente costuma pesar mais do que parece.</p>
      <ul className="mt-4 divide-y divide-line/70 sm:hidden">{data.top.map((row) => <li key={row.category + row.sub} className="py-2.5 text-sm">
        <div className="flex items-baseline justify-between gap-3"><span><span className="text-ink">{row.sub}</span> <span className="text-xs text-subtle">{row.category}</span></span><b className="whitespace-nowrap tabular-nums text-ink">{money(row.total)}</b></div>
        <p className="mt-0.5 text-xs tabular-nums text-muted">{row.times} {row.times === 1 ? "compra" : "compras"}{row.times ? " · média de " + money(Math.round(row.total / row.times)) : ""} · {money(Math.round(row.total / data.n))} por mês</p>
      </li>)}</ul>
      <div className="mt-4 hidden overflow-x-auto sm:block"><table className="w-full min-w-[560px] text-sm tabular-nums">
        <thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="py-2">Subcategoria</th><th className="py-2 text-right">Total</th><th className="py-2 text-right">Por mês</th><th className="py-2 text-right">Compras</th><th className="py-2 text-right">Média por compra</th></tr></thead>
        <tbody>{data.top.map((row) => <tr key={row.category + row.sub} className="border-b border-line/70 last:border-0">
          <td className="py-2.5 pr-3"><span className="text-ink">{row.sub}</span> <span className="text-xs text-subtle">{row.category}</span></td>
          <td className="py-2.5 text-right font-semibold text-ink">{money(row.total)}</td>
          <td className="py-2.5 text-right text-muted">{money(Math.round(row.total / data.n))}</td>
          <td className="py-2.5 text-right text-muted">{row.times}</td>
          <td className="py-2.5 text-right text-muted">{row.times ? money(Math.round(row.total / row.times)) : "—"}</td>
        </tr>)}</tbody>
      </table></div>
    </section>

    {data.secondKeys.length > 0 && (data.rising.length > 0 || data.falling.length > 0) && <section className="surface p-5 sm:p-6">
      <h3 className="font-semibold text-ink">O que mudou ao longo do ano</h3>
      <p className="mt-1 text-xs text-subtle">Média por mês de {span(data.firstKeys)} comparada com a de {span(data.secondKeys)}. Ficam de fora as subcategorias abaixo de {money(TREND_MIN_CENTS)} por mês.</p>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        {[{ title: "Subiu", list: data.rising, color: "text-expense" }, { title: "Caiu", list: data.falling, color: "text-income" }].filter((g) => g.list.length).map((group) => <div key={group.title}>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-subtle">{group.title}</p>
          <ul className="space-y-2">{group.list.map((row) => <li key={row.category + row.sub} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-line/60 pb-2 text-sm last:border-0">
            <span><span className="text-ink">{row.sub}</span> <span className="text-xs text-subtle">{row.category}</span></span>
            <span className="tabular-nums text-muted">{money(row.firstAvg)} → {money(row.secondAvg)} <b className={group.color}>{row.diff > 0 ? "+" : "−"}{money(Math.abs(row.diff))}</b></span>
          </li>)}</ul>
        </div>)}
      </div>
    </section>}

    {data.left.length > 0 && <p className="text-xs text-subtle">Fora do resumo: {data.left.map((m) => short(m.key) + (m.key >= data.currentKey ? " (mês em andamento)" : " (fatura do cartão ainda não importada)")).join(", ")}. Valores assumidos de Mainha e Painho entram como gasto, como nas outras abas.</p>}
  </div>;
}
