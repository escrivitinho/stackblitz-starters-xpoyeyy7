import type { Transaction } from "../transactions";
import { normalizeLoose } from "./text";

/** Por que um lançamento pode ser o original de uma importação que parece repetida. Ordem = força da suspeita. */
export type PendingMatchReason = "same-bank-id" | "same" | "became-transfer" | "renamed" | "near-date";

export type PendingMatch = { transaction: Transaction; location: string; reason: PendingMatchReason; label: string };

const LABELS: Record<PendingMatchReason, string> = {
  "same-bank-id": "Mesmo identificador do banco",
  same: "Mesma data, valor e descrição",
  "became-transfer": "Mesma data e valor, convertido em transferência",
  renamed: "Mesma data e valor, descrição alterada",
  "near-date": "Mesmo valor, data próxima",
};
const ORDER: PendingMatchReason[] = ["same-bank-id", "same", "became-transfer", "renamed", "near-date"];
const NEAR_DAYS = 3;

/** Igual à chave da importação (`detailKey` em bank-import.ts): o PDF da Caixa traz "Tipo · Nome" e vale só o tipo. */
const descriptionKey = (value: string) => normalizeLoose(value.split(" · ")[0]);
const dayDistance = (a: string, b: string) => Math.abs(Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86_400_000;

/**
 * Lançamentos que podem ser o original de uma pendência de importação. A importação só manda para pendência o que
 * bate em conta, data, tipo, valor e descrição com algo já existente; depois disso o original pode ter sido
 * renomeado, convertido em transferência ou ter a data trocada, então a busca vai afrouxando em etapas.
 */
export function findPendingMatches(item: Transaction, transactions: Transaction[], pending: Transaction[], limit = 3): PendingMatch[] {
  if (item.type === "transfer") return [];
  const sameSide = (candidate: Transaction) => candidate.type === "transfer"
    ? (item.type === "expense" ? candidate.fromAccountId === item.accountId : candidate.toAccountId === item.accountId)
    : candidate.accountId === item.accountId && candidate.type === item.type;
  const reasonFor = (candidate: Transaction): PendingMatchReason | null => {
    if (candidate.id === item.id || candidate.amountCents !== item.amountCents || !sameSide(candidate)) return null;
    if (item.externalId && candidate.externalId === item.externalId) return "same-bank-id";
    const days = dayDistance(candidate.date, item.date);
    if (days === 0) {
      if (candidate.type === "transfer") return "became-transfer";
      return descriptionKey(candidate.description) === descriptionKey(item.description) ? "same" : "renamed";
    }
    return days <= NEAR_DAYS ? "near-date" : null;
  };
  const found: Array<PendingMatch & { days: number }> = [];
  for (const transaction of transactions) {
    const reason = reasonFor(transaction);
    if (reason) found.push({ transaction, location: "Já registrado em Lançamentos", reason, label: LABELS[reason], days: dayDistance(transaction.date, item.date) });
  }
  for (const transaction of pending) {
    const reason = reasonFor(transaction);
    if (reason === "same" || reason === "same-bank-id") found.push({ transaction, location: "Outra pendência", reason, label: LABELS[reason], days: 0 });
  }
  found.sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason) || a.days - b.days);
  // Achou algo forte: não polui com os de data próxima.
  const strong = found.filter((match) => match.reason !== "near-date");
  return (strong.length ? strong : found).slice(0, limit).map(({ days: _days, ...match }) => match);
}
