import type { Transaction } from "../transactions";
import type { CardEntry } from "../cards-manager";
import { installmentGroups, installmentOf } from "./installments";

/**
 * Falta receber: gastos marcados "por conta de" alguém (campo `paidFor`), menos os reembolsos já vinculados
 * a eles (`reimbursesId`). Nada é gravado à parte: tudo sai dos lançamentos.
 */
export type Share = { person: string; cents: number };

export type Receivable = {
  key: string; // "t:<id>" (conta) ou "c:<id>" (cartão), o mesmo formato de reimbursesId
  kind: "conta" | "cartao"; id: number | string;
  person: string; date: string; description: string; origin: string;
  expenseCents: number; owedCents: number; receivedCents: number; remainingCents: number;
  categoryId?: string; subcategoryId?: string;
  /** Compra parcelada: todas as parcelas viram um item só. Chaves e ids de cada parcela (a 1ª é `key`/`id`). */
  memberKeys: string[]; memberIds: Array<number | string>; installments?: number;
  /** Outras pessoas que dividem o mesmo gasto. */
  sharedWith: string[];
};
export type ReceiptCandidate = { id: number; date: string; description: string; origin: string; amountCents: number; flagged: boolean };

const day = (date: string) => Date.parse(date + "T12:00:00Z") / 86400000;
export const personKey = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

/** Pessoas de "A receber de": separadas por vírgula, ";", "/", "&" ou " e " ("Claris e Ana"). */
export function splitPeople(text?: string): string[] {
  const seen = new Set<string>();
  return (text ?? "").split(/\s*(?:,|;|\/|&|\s+e\s+)\s*/i).map((name) => name.trim().replace(/\s+/g, " ")).filter((name) => {
    const key = personKey(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export const joinPeople = (names: string[]) => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " e " + names[names.length - 1];

/** Divide em partes iguais; os centavos que sobram vão para as primeiras. */
function equalSplit(total: number, count: number): number[] {
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => base + (i < total - base * count ? 1 : 0));
}

type Owing = { amountCents: number; paidFor?: string; receivableCents?: number; receivableShares?: Share[] };

/** Quanto cada pessoa deve deste gasto: os valores escolhidos, ou o total (ou a parte marcada) dividido igualmente. */
export function sharesOf(item: Owing): Share[] {
  const people = splitPeople(item.paidFor);
  if (!people.length) return [];
  const custom = item.receivableShares;
  if (custom?.length && custom.length === people.length && people.every((p) => custom.some((s) => personKey(s.person) === personKey(p))))
    return people.map((p) => ({ person: p, cents: Math.max(0, Math.min(item.amountCents, custom.find((s) => personKey(s.person) === personKey(p))!.cents)) }));
  const owed = item.receivableCents && item.receivableCents > 0 ? Math.min(item.receivableCents, item.amountCents) : item.amountCents;
  const parts = equalSplit(owed, people.length);
  return people.map((p, i) => ({ person: p, cents: parts[i] }));
}

/** Campos gravados no gasto para estas partes (uma pessoa usa só paidFor e receivableCents, como antes). */
export function encodeShares(amountCents: number, shares: Share[]): { paidFor?: string; receivableCents?: number; receivableShares?: Share[] } {
  if (!shares.length) return { paidFor: undefined, receivableCents: undefined, receivableShares: undefined };
  const paidFor = joinPeople(shares.map((s) => s.person));
  if (shares.length === 1) return { paidFor, receivableCents: shares[0].cents < amountCents ? Math.max(1, shares[0].cents) : undefined, receivableShares: undefined };
  return { paidFor, receivableCents: shares.reduce((n, s) => n + s.cents, 0), receivableShares: shares };
}

/**
 * Marcação feita no editor, aplicada a um gasto (ou a todas as parcelas de uma compra). Valores são da compra toda;
 * pessoa sem valor fica com o que sobra, dividido igualmente. Sem nenhum valor, o gasto inteiro é dividido igualmente.
 */
export function planShares<Id>(entries: Array<{ id: Id; amountCents: number }>, people: Array<{ person: string; cents?: number }>) {
  const out = new Map<Id, ReturnType<typeof encodeShares>>();
  const names = splitPeople(people.map((p) => p.person).join(","));
  const given = new Map(people.filter((p) => p.cents !== undefined && p.cents > 0).map((p) => [personKey(p.person), p.cents!]));
  if (!names.length || !given.size) {
    for (const e of entries) out.set(e.id, { paidFor: names.length ? joinPeople(names) : undefined, receivableCents: undefined, receivableShares: undefined });
    return out;
  }
  const total = entries.reduce((n, e) => n + e.amountCents, 0);
  const open = names.filter((n) => !given.has(personKey(n)));
  const rest = equalSplit(Math.max(0, total - Array.from(given.values()).reduce((n, c) => n + c, 0)), Math.max(1, open.length));
  const whole = names.map((n) => ({ person: n, cents: given.get(personKey(n)) ?? rest[open.indexOf(n)] }));
  const used = whole.map(() => 0);
  entries.forEach((e, i) => {
    const last = i === entries.length - 1;
    const shares = whole.map((w, j) => {
      const cents = last ? w.cents - used[j] : Math.floor(w.cents * e.amountCents / total);
      used[j] += cents;
      return { person: w.person, cents };
    });
    out.set(e.id, encodeShares(e.amountCents, shares));
  });
  return out;
}

type Unit = { kind: "conta" | "cartao"; members: Array<Owing & { key: string; id: number | string }>; date: string; description: string; origin: string; categoryId?: string; subcategoryId?: string; installments?: number };

export function findReceivables(transactions: Transaction[], cardEntries: CardEntry[], accounts: Array<{ id: number; name: string }>): Receivable[] {
  const receipts = new Map<string, Array<{ person?: string; cents: number }>>();
  for (const t of transactions) if (t.type === "income" && t.isReimbursement && t.reimbursesId)
    receipts.set(t.reimbursesId, [...(receipts.get(t.reimbursesId) ?? []), { person: t.reimbursesPerson ? personKey(t.reimbursesPerson) : undefined, cents: t.amountCents }]);
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "Conta";
  const units: Unit[] = [];
  for (const t of transactions) {
    if (t.type !== "expense" || !splitPeople(t.paidFor).length || t.ignored || t.isPassThrough || t.internalTransferPairId) continue;
    units.push({ kind: "conta", members: [{ ...t, key: "t:" + t.id }], date: t.date, description: t.displayDescription || t.description, origin: "Conta " + accountName(t.accountId), categoryId: t.categoryId, subcategoryId: t.subcategoryId });
  }
  const groups = installmentGroups(cardEntries);
  const done = new Set<string>();
  for (const e of cardEntries) {
    const kind = e.kind ?? (e.amountCents < 0 ? "credit" : "purchase");
    const people = splitPeople(e.paidFor);
    if (kind !== "purchase" || e.amountCents <= 0 || !people.length || e.ignored || done.has(e.id)) continue;
    // Compra parcelada: as parcelas marcadas para as mesmas pessoas somam num item só, e um recebimento vinculado a qualquer uma abate o total.
    const sameKey = people.map(personKey).sort().join("|");
    const group = (groups.get(e.id) ?? []).filter((m) => !m.ignored && splitPeople(m.paidFor).map(personKey).sort().join("|") === sameKey);
    const members = group.length > 1 ? group : [e];
    for (const m of members) done.add(m.id);
    const first = members[0];
    const classified = members.find((m) => m.categoryId && m.subcategoryId) ?? first;
    units.push({ kind: "cartao", members: members.map((m) => ({ ...m, key: "c:" + m.id })), date: members.map((m) => m.purchaseDate || m.date).sort()[0], origin: first.card,
      description: members.length > 1 ? (installmentOf(first)?.label || first.description) + " · " + (installmentOf(first)?.total ?? members.length) + " parcelas" : first.description,
      categoryId: classified.categoryId, subcategoryId: classified.subcategoryId, installments: members.length > 1 ? members.length : undefined });
  }
  const out: Receivable[] = [];
  for (const unit of units) {
    const people = splitPeople(unit.members[0].paidFor);
    const owed = new Map(people.map((p) => [personKey(p), 0]));
    for (const m of unit.members) for (const s of sharesOf(m)) owed.set(personKey(s.person), (owed.get(personKey(s.person)) ?? 0) + s.cents);
    // Recebimento com a pessoa marcada vai para ela; sem pessoa (vinculado antes, ou pelo editor), cobre as pessoas na ordem.
    const got = new Map(people.map((p) => [personKey(p), 0]));
    let loose = 0;
    for (const m of unit.members) for (const r of receipts.get(m.key) ?? []) {
      if (!r.person) loose += r.cents;
      else if (got.has(r.person)) got.set(r.person, got.get(r.person)! + r.cents);
    }
    for (const p of people) {
      const k = personKey(p);
      const take = Math.min(loose, Math.max(0, owed.get(k)! - got.get(k)!));
      got.set(k, got.get(k)! + take); loose -= take;
    }
    const expense = unit.members.reduce((n, m) => n + m.amountCents, 0);
    for (const p of people) {
      const k = personKey(p);
      out.push({ key: unit.members[0].key, kind: unit.kind, id: unit.members[0].id, person: p, date: unit.date, description: unit.description, origin: unit.origin, expenseCents: expense,
        owedCents: owed.get(k)!, receivedCents: got.get(k)!, remainingCents: Math.max(0, owed.get(k)! - got.get(k)!), categoryId: unit.categoryId, subcategoryId: unit.subcategoryId,
        memberKeys: unit.members.map((m) => m.key), memberIds: unit.members.map((m) => m.id), installments: unit.installments, sharedWith: people.filter((q) => q !== p) });
    }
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
