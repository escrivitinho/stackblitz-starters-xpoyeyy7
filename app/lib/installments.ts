import type { CardEntry } from "../cards-manager";

/** Parcela de uma compra parcelada lançada à mão (importKey "manual-card:<grupo>:<k>"). */
export type ManualInstallment = { entry: CardEntry; index: number; total: number };

const MANUAL = "manual-card:";

/** Id do grupo de uma compra manual parcelada, ou null. */
export function manualGroupId(entry: CardEntry): string | null {
  if (!entry.importKey.startsWith(MANUAL)) return null;
  const parts = entry.importKey.slice(MANUAL.length).split(":");
  return parts.length === 2 && /^\d+$/.test(parts[1]) ? parts[0] : null;
}

/** Todas as parcelas da mesma compra manual, da 1ª à última. Vazio se não for parcelada. */
export function manualInstallments(entries: CardEntry[], entry: CardEntry): ManualInstallment[] {
  const group = manualGroupId(entry);
  if (!group) return [];
  const list = entries
    .filter((item) => manualGroupId(item) === group)
    .map((item) => {
      const index = Number(item.importKey.split(":").pop());
      const total = Number(item.description.match(/Parcela\s+\d+\s*\/\s*(\d+)\s*$/i)?.[1] ?? 0);
      return { entry: item, index, total };
    })
    .sort((a, b) => a.index - b.index);
  return list.length > 1 ? list : [];
}

/** Soma meses a uma data AAAA-MM-DD mantendo o dia (limitado ao último dia do mês). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** Data original da parcela k: a da 1ª parcela mais k-1 meses. */
export function originalDate(list: ManualInstallment[], item: ManualInstallment): string {
  const first = list.find((x) => x.index === 1) ?? list[0];
  return addMonths(first.entry.date, item.index - first.index);
}

/** Parcelas que ainda podem ir para a fatura escolhida: as que vencem depois dela. */
export function anticipable(list: ManualInstallment[], invoiceDate: string): ManualInstallment[] {
  return list.filter((item) => item.entry.date > invoiceDate);
}

/**
 * Antecipa as últimas `count` parcelas para a fatura `invoiceDate`, como o banco faz.
 * Só muda a data dessas parcelas; valores e classificação ficam iguais.
 */
export function anticipateInstallments(entries: CardEntry[], list: ManualInstallment[], invoiceDate: string, count: number): CardEntry[] {
  const moving = new Set(anticipable(list, invoiceDate).sort((a, b) => b.index - a.index).slice(0, Math.max(0, count)).map((item) => item.entry.id));
  return entries.map((entry) => (moving.has(entry.id) ? { ...entry, date: invoiceDate } : entry));
}

/** Volta cada parcela para a fatura original dela. */
export function restoreInstallments(entries: CardEntry[], list: ManualInstallment[]): CardEntry[] {
  const dates = new Map(list.map((item) => [item.entry.id, originalDate(list, item)]));
  return entries.map((entry) => (dates.has(entry.id) ? { ...entry, date: dates.get(entry.id)! } : entry));
}
