import { keepSplits, type CategorySplit } from "./splits";
import type { Transaction } from "../transactions";
import type { CardEntry } from "../cards-manager";
import { installmentOf } from "./installments";
import { planShares } from "./receivables";

/**
 * Assinaturas: cobranças que se repetem todo mês (no cartão ou na conta). Nada é lançado à mão: as cobranças vêm
 * do banco e a assinatura só as reconhece pela descrição, prevê os próximos meses e leva a divisão com outras
 * pessoas ("A receber de") para cada cobrança.
 */
export type Subscription = {
  id: string;
  name: string;
  /** Descrição normalizada (chargeKey) que identifica as cobranças. */
  key: string;
  kind: "cartao" | "conta";
  /** Valor mensal esperado (o da última cobrança, ou o que você escolheu). */
  amountCents: number;
  categoryId?: string;
  subcategoryId?: string;
  /** Quem divide e quanto por mês (vazio = só você). */
  people?: Array<{ person: string; cents?: number }>;
  /** Mês (AAAA-MM) a partir do qual a divisão vale nas cobranças. */
  peopleSince?: string;
  /** Mês (AAAA-MM) em que você cancelou. */
  cancelledFrom?: string;
  /** Aviso de mudança de preço que você marcou como ciente ("AAAA-MM:centavos" da cobrança nova). */
  priceAlertSeen?: string;
};
export type SubscriptionState = { items: Subscription[]; dismissed: string[] };
export const emptySubscriptions: SubscriptionState = { items: [], dismissed: [] };

export type Charge = { kind: "cartao" | "conta"; id: number | string; key: string; month: string; date: string; amountCents: number; origin: string; description: string; categoryId?: string; subcategoryId?: string };
export type Candidate = { key: string; kind: "cartao" | "conta"; name: string; origin: string; months: number; lastMonth: string; amountCents: number; charges: Charge[] };

export const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export const monthOf = (n: number) => Math.floor(n / 12) + "-" + String((n % 12) + 1).padStart(2, "0");

/** Descrição sem números, códigos e pontuação: "Spotify P2F45" e "SPOTIFY" viram "spotify". */
export function chargeKey(description: string): string {
  return description.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/^boleto no credito\s*-\s*/, "")
    .split(/[^a-z0-9]+/).filter((token) => token.length > 1 && !/\d/.test(token)).join(" ");
}
export const dismissKey = (kind: "cartao" | "conta", key: string) => kind + "|" + key;

/** Todas as cobranças que podem ser de assinatura: compras à vista no cartão e despesas de conta (sem parcelas, transferências ou ignoradas). */
export function allCharges(transactions: Transaction[], cardEntries: CardEntry[], accounts: Array<{ id: number; name: string }>): Charge[] {
  const out: Charge[] = [];
  for (const e of cardEntries) {
    if ((e.kind ?? (e.amountCents < 0 ? "credit" : "purchase")) !== "purchase" || e.amountCents <= 0 || e.ignored || installmentOf(e)) continue;
    const key = chargeKey(e.description);
    if (key) out.push({ kind: "cartao", id: e.id, key, month: e.date.slice(0, 7), date: e.purchaseDate || e.date, amountCents: e.amountCents, origin: e.card, description: e.description, categoryId: e.categoryId, subcategoryId: e.subcategoryId });
  }
  for (const t of transactions) {
    if (t.type !== "expense" || t.internalTransferPairId || t.ignored || t.isPassThrough) continue;
    const key = chargeKey(t.description);
    if (key) out.push({ kind: "conta", id: t.id, key, month: t.date.slice(0, 7), date: t.date, amountCents: t.amountCents, origin: "Conta " + (accounts.find((a) => a.id === t.accountId)?.name ?? ""), description: t.displayDescription || t.description, categoryId: t.categoryId, subcategoryId: t.subcategoryId });
  }
  return out;
}

export function chargesOf(sub: Pick<Subscription, "kind" | "key">, charges: Charge[]): Charge[] {
  return charges.filter((c) => c.kind === sub.kind && c.key === sub.key).sort((a, b) => a.date.localeCompare(b.date));
}

const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
/** Nome para mostrar: sem o prefixo "Boleto no Crédito - " e sem os pedaços com números (códigos que mudam a cada mês). */
export const prettyName = (description: string) => description.replace(/^boleto no cr[eé]dito\s*-\s*/i, "").split(/\s+/).filter((token) => !/\d/.test(token)).join(" ").trim() || description.trim();

/**
 * Parece assinatura: 3 meses ou mais com cobrança nos últimos 13, a última nos últimos 2 meses, no máximo uma por mês
 * em média (corrida de aplicativo não entra), quase todo mês desde a primeira e valor estável (até 30% da mediana).
 */
export function detectCandidates(charges: Charge[], state: SubscriptionState, currentMonth: string): Candidate[] {
  const now = monthNumber(currentMonth);
  const taken = new Set([...state.items.map((s) => dismissKey(s.kind, s.key)), ...state.dismissed]);
  const groups = new Map<string, Charge[]>();
  for (const c of charges) if (now - monthNumber(c.month) <= 12 && !taken.has(dismissKey(c.kind, c.key))) groups.set(dismissKey(c.kind, c.key), [...(groups.get(dismissKey(c.kind, c.key)) ?? []), c]);
  const out: Candidate[] = [];
  for (const list of Array.from(groups.values())) {
    const months = Array.from(new Set(list.map((c) => c.month))).sort();
    if (months.length < 3) continue;
    const last = months[months.length - 1];
    if (now - monthNumber(last) > 2) continue;
    if (list.length / months.length > 1.5) continue;
    const span = monthNumber(last) - monthNumber(months[0]) + 1;
    if (months.length / span < 0.6) continue;
    const mid = median(list.map((c) => c.amountCents));
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const latest = sorted[sorted.length - 1];
    if (Math.abs(latest.amountCents - mid) / mid > 0.3) continue;
    out.push({ key: latest.key, kind: latest.kind, name: prettyName(latest.description), origin: latest.origin, months: months.length, lastMonth: last, amountCents: latest.amountCents, charges: sorted });
  }
  return out.sort((a, b) => b.lastMonth.localeCompare(a.lastMonth) || b.amountCents - a.amountCents);
}

export type MonthRow = { month: string; charges: Charge[]; amountCents: number; status: "cobrada" | "prevista" | "sem cobrança" };

/** Linha do tempo: meses com cobrança (até 12 para trás) e os próximos `ahead` meses previstos enquanto ativa. */
export function timeline(sub: Subscription, charges: Charge[], currentMonth: string, ahead = 3): MonthRow[] {
  const now = monthNumber(currentMonth);
  const own = chargesOf(sub, charges);
  const first = Math.max(now - 11, own.length ? monthNumber(own[0].month) : now);
  const cancelled = sub.cancelledFrom ? monthNumber(sub.cancelledFrom) : Infinity;
  const rows: MonthRow[] = [];
  for (let m = first; m <= now + ahead; m++) {
    const month = monthOf(m);
    const list = own.filter((c) => c.month === month);
    if (list.length) rows.push({ month, charges: list, amountCents: list.reduce((n, c) => n + c.amountCents, 0), status: "cobrada" });
    else if (m >= now && m < cancelled) rows.push({ month, charges: [], amountCents: sub.amountCents, status: "prevista" });
    else if (m < cancelled) rows.push({ month, charges: [], amountCents: 0, status: "sem cobrança" });
  }
  return rows.reverse();
}

export type SubscriptionAlert = { text: string; /** Só no aviso de preço: chave para marcar como ciente. */ seenKey?: string };

/** Avisos: mudou de preço (só nas ativas, até você marcar ciente), parou de ser cobrada, ou cobrada depois de cancelada. */
export function alertsOf(sub: Subscription, charges: Charge[], currentMonth: string): SubscriptionAlert[] {
  const own = chargesOf(sub, charges);
  const out: SubscriptionAlert[] = [];
  const now = monthNumber(currentMonth);
  // Última mudança de preço, se foi nos últimos 3 meses. Em cancelada não interessa mais.
  if (!sub.cancelledFrom) for (let i = own.length - 1; i > 0; i--) {
    const [prev, cur] = [own[i - 1], own[i]];
    if (Math.abs(cur.amountCents - prev.amountCents) <= 1) continue;
    const seenKey = cur.month + ":" + cur.amountCents;
    if (now - monthNumber(cur.month) <= 2 && sub.priceAlertSeen !== seenKey) out.push({ text: (cur.amountCents > prev.amountCents ? "Subiu" : "Baixou") + " de " + brl(prev.amountCents) + " para " + brl(cur.amountCents) + " em " + show(cur.month) + ".", seenKey });
    break;
  }
  const lastMonth = own.length ? own[own.length - 1].month : null;
  if (!sub.cancelledFrom && lastMonth && now - monthNumber(lastMonth) >= 2) out.push({ text: "Sem cobrança desde " + show(lastMonth) + ". Cancelou? Marque como cancelada." });
  if (sub.cancelledFrom) {
    const after = own.filter((c) => c.month >= sub.cancelledFrom!);
    if (after.length) out.push({ text: "Cancelada em " + show(sub.cancelledFrom) + ", mas ainda cobrada em " + after.map((c) => show(c.month)).join(", ") + "." });
  }
  return out;
}
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (cents: number) => BRL.format(cents / 100);
const show = (month: string) => month.slice(5, 7) + "/" + month.slice(0, 4);

/** Quanto das assinaturas ativas cai em cada mês daqui para a frente: a cobrança real quando já veio, senão o valor esperado. */
export function subscriptionForecast(items: Subscription[], charges: Charge[], currentMonth: string, months = 12): Map<string, number> {
  const now = monthNumber(currentMonth);
  const out = new Map<string, number>();
  for (const sub of items) {
    const cancelled = sub.cancelledFrom ? monthNumber(sub.cancelledFrom) : Infinity;
    const own = chargesOf(sub, charges);
    for (let m = now; m < now + months; m++) {
      const month = monthOf(m);
      const real = own.filter((c) => c.month === month).reduce((n, c) => n + c.amountCents, 0);
      const value = real || (m < cancelled ? sub.amountCents : 0);
      if (value) out.set(month, (out.get(month) ?? 0) + value);
    }
  }
  return out;
}

/** Sua parte por mês: o valor menos o que as outras pessoas devolvem. */
export function ownShare(sub: Subscription): number {
  const people = (sub.people ?? []).filter((p) => p.person.trim());
  if (!people.length) return sub.amountCents;
  const plan = planShares([{ id: 0, amountCents: sub.amountCents }], people).get(0);
  const others = plan?.receivableShares?.reduce((n, s) => n + s.cents, 0) ?? plan?.receivableCents ?? sub.amountCents;
  return Math.max(0, sub.amountCents - others);
}

/** Leva categoria e divisão da assinatura para uma cobrança (cartão ou conta). */
export function applyToCharge<T extends { amountCents: number; description: string; date: string; categoryId?: string; subcategoryId?: string; splits?: CategorySplit[] }>(item: T, sub: Subscription, month: string, withCategory: boolean): T {
  let next: T = item;
  if (withCategory && sub.categoryId && sub.subcategoryId) next = { ...next, categoryId: sub.categoryId, subcategoryId: sub.subcategoryId, splits: keepSplits(item, sub.categoryId, sub.subcategoryId) };
  if (sub.people && (!sub.peopleSince || month >= sub.peopleSince)) next = { ...next, ...planShares([{ id: 0, amountCents: item.amountCents }], sub.people ?? []).get(0) };
  return next;
}

/** Na importação: cobrança nova de assinatura ativa já chega com a categoria e a divisão dela. */
export function subscriptionFor(kind: "cartao" | "conta", description: string, month: string, state: SubscriptionState): Subscription | undefined {
  const key = chargeKey(description);
  return state.items.find((s) => s.kind === kind && s.key === key && (!s.cancelledFrom || month < s.cancelledFrom));
}

export function sanitizeSubscriptions(value: unknown): SubscriptionState {
  if (!value || typeof value !== "object") return emptySubscriptions;
  const raw = value as { items?: unknown; dismissed?: unknown };
  const items = Array.isArray(raw.items) ? (raw.items as Subscription[]).filter((s) => s && typeof s.id === "string" && typeof s.key === "string" && (s.kind === "cartao" || s.kind === "conta") && typeof s.amountCents === "number") : [];
  const dismissed = Array.isArray(raw.dismissed) ? (raw.dismissed as unknown[]).filter((k): k is string => typeof k === "string") : [];
  return { items, dismissed };
}
