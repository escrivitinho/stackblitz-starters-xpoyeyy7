"use client";
import { useMemo, type ReactNode } from "react";
import { classificationOk, type Transaction } from "./transactions";
import type { Category } from "./categories-manager";
import type { CardEntry } from "./cards-manager";
import { findLikelyDuplicates } from "./reconcile";
import { invoiceTotal } from "./card-invoice-history";
import type { CreditCard } from "./lib/cards";
import { alertsOf, allCharges, type SubscriptionState } from "./lib/subscriptions";
import { formatCents } from "./lib/money";

/**
 * "Para resolver", no topo da Visão geral: tudo o que espera uma decisão sua, do mais urgente ao menos urgente,
 * cada linha com o botão que leva direto ao lugar de resolver. Some quando não há nada (fica só um "tudo em dia").
 */
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];
const isoDay = (date: Date) => date.toLocaleDateString("en-CA");

export default function ToResolve(props: {
  transactions: Transaction[]; cardEntries: CardEntry[]; accounts: { id: number; name: string }[]; categories: Category[];
  lockedTransactionIds: number[]; cards: CreditCard[]; pendingImports: number; transferSuggestions: number; subscriptions: SubscriptionState;
  onOpenItems: (label: string, transactionIds: number[], cardIds: string[]) => void;
  onReconcile: (month: string) => void;
  onOpenImports: () => void;
  onOpenTransfers: () => void;
  onOpenSubscriptions: () => void;
}) {
  const { transactions, cardEntries, accounts, categories, lockedTransactionIds, cards, subscriptions } = props;
  const today = isoDay(new Date());

  // Faturas que vencem nos próximos 7 dias (o valor é o da fatura do mês do vencimento, como na tela Cartões).
  const invoices = useMemo(() => {
    const now = new Date(today + "T12:00:00");
    return cards.flatMap((card) => {
      const due = new Date(now.getFullYear(), now.getMonth(), card.dueDay, 12);
      if (due < now && isoDay(due) !== today) due.setMonth(due.getMonth() + 1);
      const days = Math.round((due.getTime() - now.getTime()) / 86400000);
      if (days > 7) return [];
      const month = isoDay(due).slice(0, 7);
      const entries = cardEntries.filter((entry) => entry.card === card.name && entry.date.startsWith(month));
      const total = invoiceTotal(entries);
      return total > 0 ? [{ card: card.name, month, days, day: card.dueDay, total, ids: entries.map((entry) => entry.id) }] : [];
    });
  }, [cards, cardEntries, today]);

  const duplicates = useMemo(() => findLikelyDuplicates(transactions, cardEntries, accounts, lockedTransactionIds), [transactions, cardEntries, accounts, lockedTransactionIds]);

  // A conferir até hoje. No cartão vale a fatura: entra tudo até a fatura deste mês (a data do lançamento é a do
  // vencimento, que pode ser depois de hoje); parcelas de faturas futuras ficam para quando chegarem.
  const review = useMemo(() => {
    const locked = new Set(lockedTransactionIds);
    const subOk = (categoryId?: string, subcategoryId?: string) => Boolean(categoryId && subcategoryId && categories.some((c) => c.id === categoryId && c.subcategories.some((s) => s.id === subcategoryId)));
    const tIds = transactions.filter((t) => t.date <= today && t.type !== "transfer" && !t.internalTransferPairId && !t.ignored && (!locked.has(t.id) || !classificationOk(t, categories))).map((t) => t.id);
    const cIds = cardEntries.filter((entry) => {
      const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
      if (entry.date.slice(0, 7) > today.slice(0, 7) || kind === "payment" || entry.ignored) return false;
      const complete = kind === "credit" ? entry.creditNature === "cashback" || entry.creditNature === "adjustment" || (entry.creditNature === "refund" && subOk(entry.categoryId, entry.subcategoryId)) : subOk(entry.categoryId, entry.subcategoryId);
      return !(entry.reviewed === true && complete);
    }).map((entry) => entry.id);
    const tSet = new Set(tIds), cSet = new Set(cIds);
    const dates = [...transactions.filter((t) => tSet.has(t.id)).map((t) => t.date), ...cardEntries.filter((e) => cSet.has(e.id)).map((e) => e.date)].sort();
    return { tIds, cIds, months: Array.from(new Set(dates.map((d) => d.slice(0, 7)))) };
  }, [transactions, cardEntries, lockedTransactionIds, categories, today]);

  const subscriptionAlerts = useMemo(() => {
    if (!subscriptions.items.length) return [];
    const charges = allCharges(transactions, cardEntries, accounts);
    return subscriptions.items.flatMap((sub) => alertsOf(sub, charges, today.slice(0, 7)).map((alert) => ({ name: sub.name, text: alert.text })));
  }, [subscriptions, transactions, cardEntries, accounts, today]);

  const items: { key: string; tone: "urgent" | "normal"; title: ReactNode; detail?: ReactNode; action: string; onClick: () => void }[] = [];
  for (const invoice of invoices) items.push({ key: "fatura-" + invoice.card, tone: invoice.days <= 2 ? "urgent" : "normal",
    title: <>Fatura do {invoice.card}: <b className="tabular-nums">{formatCents(invoice.total)}</b></>,
    detail: <>Vence {invoice.days === 0 ? "hoje" : invoice.days === 1 ? "amanhã" : "em " + invoice.days + " dias"} (dia {String(invoice.day).padStart(2, "0")}), fatura de {monthName(invoice.month)}.</>,
    action: "Ver fatura", onClick: () => props.onOpenItems(invoice.card + ", fatura de " + monthName(invoice.month), [], invoice.ids) });
  if (duplicates.length) {
    const months = Array.from(new Set(duplicates.map((item) => item.date.slice(0, 7)))).sort();
    items.push({ key: "duplicatas", tone: "urgent", title: <>{duplicates.length === 1 ? "1 lançamento seu parece repetir o do banco" : duplicates.length + " lançamentos seus parecem repetir os do banco"}</>,
      detail: <>Somam {formatCents(duplicates.reduce((n, item) => n + item.amountCents, 0))} e contam em dobro até serem conciliados.</>,
      action: "Conciliar", onClick: () => props.onReconcile(months[months.length - 1]) });
  }
  if (props.pendingImports) items.push({ key: "importacoes", tone: "normal", title: <>{props.pendingImports === 1 ? "1 importação parece repetida" : props.pendingImports + " importações parecem repetidas"}</>,
    detail: <>Não entram nos saldos até você aprovar ou descartar.</>, action: "Revisar", onClick: props.onOpenImports });
  const toReview = review.tIds.length + review.cIds.length;
  if (toReview) items.push({ key: "conferir", tone: "normal", title: <>{toReview === 1 ? "1 lançamento a conferir" : toReview + " lançamentos a conferir"}</>,
    detail: <>{review.months.length === 1 ? "De " + monthName(review.months[0]) + "." : "De " + review.months.length + " meses, desde " + monthName(review.months[0]) + " de " + review.months[0].slice(0, 4) + "."}</>,
    action: "Conferir", onClick: () => props.onOpenItems("lançamentos a conferir", review.tIds, review.cIds) });
  if (props.transferSuggestions) items.push({ key: "transferencias", tone: "normal", title: <>{props.transferSuggestions === 1 ? "1 possível transferência entre suas contas" : props.transferSuggestions + " possíveis transferências entre suas contas"}</>,
    detail: <>Enquanto não forem confirmadas, contam como receita e despesa.</>, action: "Ver", onClick: props.onOpenTransfers });
  if (subscriptionAlerts.length) items.push({ key: "assinaturas", tone: "normal", title: <>{subscriptionAlerts.length === 1 ? "1 aviso nas assinaturas" : subscriptionAlerts.length + " avisos nas assinaturas"}</>,
    detail: <>{subscriptionAlerts[0].name}: {subscriptionAlerts[0].text}{subscriptionAlerts.length > 1 ? " E mais " + (subscriptionAlerts.length - 1) + "." : ""}</>, action: "Ver assinaturas", onClick: props.onOpenSubscriptions });

  if (!items.length) return (
    <section aria-label="Para resolver" className="glass flex items-center gap-3 rounded-[20px] px-4 py-3 text-sm text-muted">
      <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-income/15 text-income">✓</span> Nada para resolver: tudo conferido até hoje.
    </section>
  );
  return (
    <section aria-label="Para resolver" className="surface p-5 sm:p-6">
      <h2 className="text-base font-semibold text-ink">Para resolver</h2>
      <ul className="mt-2 divide-y divide-line/60">
        {items.map((item) => (
          <li key={item.key} className="flex items-center gap-3 py-3">
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${item.tone === "urgent" ? "bg-expense" : "bg-amber-400"}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">{item.title}</p>
              {item.detail && <p className="mt-0.5 text-xs text-subtle">{item.detail}</p>}
            </div>
            <button type="button" onClick={item.onClick} className="shrink-0 rounded-full border border-line bg-white/80 px-3.5 py-1.5 text-sm font-semibold text-ink hover:border-primary">{item.action}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
