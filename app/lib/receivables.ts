import type { Transaction } from "../transactions";
import type { CardEntry } from "../cards-manager";
import { installmentGroups, installmentOf } from "./installments";

/**
 * Falta receber: gastos marcados "por conta de" alguém (campo `paidFor`), menos os reembolsos já vinculados
 * a eles (`reimbursesId`). Nada é gravado à parte: tudo sai dos lançamentos.
 */
export type Receivable = {
  key: string; // "t:<id>" (conta) ou "c:<id>" (cartão), o mesmo formato de reimbursesId
  kind: "conta" | "cartao"; id: number | string;
  person: string; date: string; description: string; origin: string;
  expenseCents: number; owedCents: number; receivedCents: number; remainingCents: number;
  categoryId?: string; subcategoryId?: string;
  /** Compra parcelada: todas as parcelas viram um item só. Chaves e ids de cada parcela (a 1ª é `key`/`id`). */
  memberKeys: string[]; memberIds: Array<number | string>; installments?: number;
};
export type ReceiptCandidate = { id: number; date: string; description: string; origin: string; amountCents: number; flagged: boolean };

const day = (date: string) => Date.parse(date + "T12:00:00Z") / 86400000;

export function findReceivables(transactions: Transaction[], cardEntries: CardEntry[], accounts: Array<{ id: number; name: string }>): Receivable[] {
  const received = new Map<string, number>();
  for (const t of transactions) if (t.type === "income" && t.isReimbursement && t.reimbursesId) received.set(t.reimbursesId, (received.get(t.reimbursesId) ?? 0) + t.amountCents);
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "Conta";
  const out: Receivable[] = [];
  const owedOf = (amount: number, receivable?: number) => receivable && receivable > 0 ? Math.min(receivable, amount) : amount;
  const push = (base: Omit<Receivable, "owedCents" | "receivedCents" | "remainingCents" | "memberKeys" | "memberIds">, receivable?: number) => {
    const owed = owedOf(base.expenseCents, receivable);
    const got = received.get(base.key) ?? 0;
    out.push({ ...base, memberKeys: [base.key], memberIds: [base.id], owedCents: owed, receivedCents: got, remainingCents: Math.max(0, owed - got) });
  };
  for (const t of transactions) {
    if (t.type !== "expense" || !t.paidFor?.trim() || t.ignored || t.isPassThrough || t.internalTransferPairId) continue;
    push({ key: "t:" + t.id, kind: "conta", id: t.id, person: t.paidFor.trim(), date: t.date, description: t.displayDescription || t.description, origin: "Conta " + accountName(t.accountId), expenseCents: t.amountCents, categoryId: t.categoryId, subcategoryId: t.subcategoryId }, t.receivableCents);
  }
  const groups = installmentGroups(cardEntries);
  const done = new Set<string>();
  for (const e of cardEntries) {
    const kind = e.kind ?? (e.amountCents < 0 ? "credit" : "purchase");
    if (kind !== "purchase" || e.amountCents <= 0 || !e.paidFor?.trim() || e.ignored || done.has(e.id)) continue;
    // Compra parcelada: as parcelas marcadas para a mesma pessoa somam num item só, e um recebimento vinculado a qualquer uma abate o total.
    const person = e.paidFor.trim();
    const members = (groups.get(e.id) ?? []).filter((m) => m.paidFor?.trim() === person && !m.ignored);
    if (members.length > 1) {
      for (const m of members) done.add(m.id);
      const first = members[0];
      const keys = members.map((m) => "c:" + m.id);
      const expense = members.reduce((n, m) => n + m.amountCents, 0);
      const owed = members.reduce((n, m) => n + owedOf(m.amountCents, m.receivableCents), 0);
      const got = keys.reduce((n, k) => n + (received.get(k) ?? 0), 0);
      const total = installmentOf(first)?.total ?? members.length;
      const classified = members.find((m) => m.categoryId && m.subcategoryId) ?? first;
      const date = members.map((m) => m.purchaseDate || m.date).sort()[0];
      out.push({ key: keys[0], kind: "cartao", id: first.id, person, date, description: (installmentOf(first)?.label || first.description) + " · " + total + " parcelas", origin: first.card,
        expenseCents: expense, categoryId: classified.categoryId, subcategoryId: classified.subcategoryId, memberKeys: keys, memberIds: members.map((m) => m.id), installments: members.length,
        owedCents: owed, receivedCents: got, remainingCents: Math.max(0, owed - got) });
      continue;
    }
    push({ key: "c:" + e.id, kind: "cartao", id: e.id, person: e.paidFor.trim(), date: e.purchaseDate || e.date, description: e.description, origin: e.card, expenseCents: e.amountCents, categoryId: e.categoryId, subcategoryId: e.subcategoryId }, e.receivableCents);
  }
  return out.sort((a, b) => a.person.localeCompare(b.person, "pt-BR") || b.date.localeCompare(a.date));
}

/**
 * Entradas que podem ser o pagamento de um gasto a receber: receitas ainda não vinculadas a nenhum gasto,
 * de 3 dias antes até 180 dias depois. Primeiro as já marcadas como reembolso e as de valor exato.
 */
export function receiptCandidates(item: Receivable, transactions: Transaction[], accounts: Array<{ id: number; name: string }>): ReceiptCandidate[] {
  const start = day(item.date) - 3, end = day(item.date) + 180;
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "Conta";
  return transactions
    .filter((t): t is Extract<Transaction, { type: "income" }> => t.type === "income" && !t.reimbursesId && !t.internalTransferPairId && !t.ignored && day(t.date) >= start && day(t.date) <= end)
    .map((t) => ({ id: t.id, date: t.date, description: t.displayDescription || t.description, origin: "Conta " + accountName(t.accountId), amountCents: t.amountCents, flagged: t.isReimbursement === true }))
    .sort((a, b) => Number(b.amountCents === item.remainingCents) - Number(a.amountCents === item.remainingCents) || Number(b.flagged) - Number(a.flagged) || Math.abs(day(a.date) - day(item.date)) - Math.abs(day(b.date) - day(item.date)));
}
