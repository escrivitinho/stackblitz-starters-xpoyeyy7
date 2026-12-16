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

/** Parcela de compra parcelada lida da descrição ("… Parcela 2/6" ou "… 2/6"), importada ou manual. */
export function installmentOf(entry: CardEntry): { base: string; label: string; index: number; total: number } | null {
  const match = entry.description.match(/^(.*?)[\s\-–:]*(?:parcela\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i);
  if (!match) return null;
  const index = Number(match[2]), total = Number(match[3]);
  const base = match[1].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  if (!base || total < 2 || index < 1 || index > total) return null;
  return { base, label: match[1].trim(), index, total };
}

const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/**
 * Compras parceladas no cartão, venham do banco ou digitadas: mesmo cartão, mesma descrição, mesmo total de parcelas
 * e a mesma 1ª fatura (com 1 mês de folga, porque o fechamento pode empurrar uma delas). A mesma parcela repetida
 * abre outra compra, a não ser que uma seja manual e a outra do banco (ainda não conciliadas).
 * Cada compra vem com as parcelas lançadas, em ordem.
 */
export function installmentPurchases(entries: CardEntry[]): Array<{ card: string; label: string; total: number; members: Array<{ entry: CardEntry; index: number }> }> {
  const buckets = new Map<string, Array<{ entry: CardEntry; index: number; start: number; label: string; total: number }>>();
  for (const entry of entries) {
    if ((entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase")) !== "purchase") continue;
    const info = installmentOf(entry);
    if (!info) continue;
    const key = entry.card + "|" + info.base + "|" + info.total;
    buckets.set(key, [...(buckets.get(key) ?? []), { entry, index: info.index, start: monthNumber(entry.date) - info.index, label: info.label, total: info.total }]);
  }
  const out: ReturnType<typeof installmentPurchases> = [];
  const isManual = (entry: CardEntry) => entry.importKey.startsWith(MANUAL);
  for (const list of Array.from(buckets.values())) {
    list.sort((a, b) => a.start - b.start || a.index - b.index || Number(isManual(a.entry)) - Number(isManual(b.entry)));
    let cluster: typeof list = [];
    const flush = () => {
      if (cluster.length) {
        const members = [...cluster].sort((a, b) => a.index - b.index || Number(isManual(a.entry)) - Number(isManual(b.entry)));
        const named = members.find((m) => !isManual(m.entry)) ?? members[0];
        out.push({ card: named.entry.card, label: named.label, total: named.total, members: members.map(({ entry, index }) => ({ entry, index })) });
      }
      cluster = [];
    };
    for (const item of list) {
      const same = cluster.filter((c) => c.index === item.index);
      const repeated = same.length > 0 && (same.length > 1 || isManual(same[0].entry) === isManual(item.entry));
      if (cluster.length && (item.start - cluster[0].start > 1 || repeated)) flush();
      cluster.push(item);
    }
    flush();
  }
  return mergeRenamed(out);
}

/**
 * O banco às vezes muda o nome no meio da compra (ex.: passa a mandar "Boleto no Crédito - " antes da descrição).
 * Junta compras do mesmo cartão e mesmo total de parcelas quando um nome contém o outro, as parcelas se completam
 * (nenhuma repetida), a 1ª fatura bate (1 mês de folga) e o valor da parcela é o mesmo (até 2 centavos).
 */
function mergeRenamed(list: ReturnType<typeof installmentPurchases>): ReturnType<typeof installmentPurchases> {
  const norm = (label: string) => label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const start = (p: (typeof list)[number]) => Math.min(...p.members.map((m) => monthNumber(m.entry.date) - m.index));
  const amount = (p: (typeof list)[number]) => p.members[p.members.length - 1].entry.amountCents;
  const out = [...list];
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      const [na, nb] = [norm(a.label), norm(b.label)];
      if (a.card !== b.card || a.total !== b.total || na === nb || !(na.endsWith(nb) || nb.endsWith(na) || na.startsWith(nb) || nb.startsWith(na))) continue;
      if (Math.abs(start(a) - start(b)) > 1 || Math.abs(amount(a) - amount(b)) > 2) continue;
      const indexes = new Set(a.members.map((m) => m.index));
      if (b.members.some((m) => indexes.has(m.index))) continue;
      const label = na.length <= nb.length ? a.label : b.label;
      out[i] = { ...a, label, members: [...a.members, ...b.members].sort((x, y) => x.index - y.index) };
      out.splice(j, 1);
      j = i;
    }
  }
  return out;
}

/** Para cada parcela de uma compra com mais de uma parcela lançada, a lista da compra em ordem. */
export function installmentGroups(entries: CardEntry[]): Map<string, CardEntry[]> {
  const out = new Map<string, CardEntry[]>();
  for (const purchase of installmentPurchases(entries)) {
    if (purchase.members.length < 2) continue;
    const members = purchase.members.map((m) => m.entry);
    for (const m of members) out.set(m.id, members);
  }
  return out;
}
