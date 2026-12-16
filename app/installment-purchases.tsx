"use client";

import { useDeferredValue, useMemo, useState } from "react";
import type { CardEntry } from "./cards-manager";
import { cardColor, type CreditCard } from "./lib/cards";
import { installmentPurchases } from "./lib/installments";
import { formatCents } from "./lib/money";
import { splitPeople, joinPeople } from "./lib/receivables";
import { foldText } from "./lib/text";

const MANUAL = "manual-card:";
const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthOf = (n: number) => Math.floor(n / 12) + "-" + String((n % 12) + 1).padStart(2, "0");
const showMonth = (month: string) => month.slice(5, 7) + "/" + month.slice(0, 4);
const shortMonth = (month: string) => new Date(month + "-01T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "") + "/" + month.slice(2, 4);

type Parcel = { index: number; month: string; amountCents: number; status: "paga" | "atual" | "futura"; estimated: boolean; manual: boolean; repeated: boolean; ignored: boolean };
type Purchase = {
  key: string; card: string; label: string; total: number; parcels: Parcel[];
  totalCents: number; paidCount: number; remainingCents: number; remainingCount: number;
  firstMonth: string; endMonth: string; next?: Parcel; purchaseDate?: string; estimated: boolean; people: string[]; ignored: boolean;
};

/** Monta a compra inteira: parcelas lançadas e, para as que ainda não chegaram, uma estimativa pelo valor da parcela conhecida mais próxima. */
function buildPurchases(entries: CardEntry[], currentMonth: string): Purchase[] {
  const now = monthNumber(currentMonth);
  return installmentPurchases(entries).map((purchase) => {
    const known = new Map<number, { entry: CardEntry; repeated: boolean }>();
    for (const { entry, index } of purchase.members) {
      const current = known.get(index);
      // Parcela manual e do banco ao mesmo tempo: vale a do banco (a manual ainda precisa ser conciliada).
      if (!current) known.set(index, { entry, repeated: false });
      else known.set(index, { entry: current.entry.importKey.startsWith(MANUAL) ? entry : current.entry, repeated: true });
    }
    const indexes = Array.from(known.keys()).sort((a, b) => a - b);
    const nearest = (i: number) => indexes.reduce((best, k) => (Math.abs(k - i) < Math.abs(best - i) || (Math.abs(k - i) === Math.abs(best - i) && k > best) ? k : best), indexes[0]);
    const parcels: Parcel[] = Array.from({ length: purchase.total }, (_, n) => {
      const index = n + 1;
      const hit = known.get(index);
      const base = hit ?? known.get(nearest(index))!;
      const month = hit ? hit.entry.date.slice(0, 7) : monthOf(monthNumber(base.entry.date.slice(0, 7)) + index - nearest(index));
      const m = monthNumber(month);
      return { index, month, amountCents: base.entry.amountCents, status: m < now ? "paga" : m === now ? "atual" : "futura", estimated: !hit, manual: Boolean(hit?.entry.importKey.startsWith(MANUAL)), repeated: Boolean(hit?.repeated), ignored: hit?.entry.ignored === true };
    });
    const remaining = parcels.filter((p) => p.status !== "paga");
    const members = purchase.members.map((m) => m.entry);
    const people = splitPeople(members.find((m) => m.paidFor)?.paidFor);
    const purchaseDate = members.map((m) => m.purchaseDate).filter((d): d is string => Boolean(d)).sort()[0];
    return {
      key: purchase.card + "|" + members.map((m) => m.id).join(","), card: purchase.card, label: purchase.label, total: purchase.total, parcels,
      totalCents: parcels.reduce((n, p) => n + p.amountCents, 0), paidCount: parcels.length - remaining.length,
      remainingCents: remaining.reduce((n, p) => n + p.amountCents, 0), remainingCount: remaining.length,
      firstMonth: parcels[0].month, endMonth: parcels[parcels.length - 1].month, next: remaining[0], purchaseDate,
      estimated: parcels.some((p) => p.estimated), people, ignored: members.every((m) => m.ignored),
    };
  });
}

/**
 * Compras parceladas no cartão, inteiras: quantas parcelas já foram pagas, quantas faltam e quanto ainda vai sair
 * nas próximas faturas. Parcela "paga" é a de fatura de mês anterior; a do mês atual está "nesta fatura".
 */
export default function InstallmentPurchases({ entries, cards }: { entries: CardEntry[]; cards: CreditCard[] }) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const all = useMemo(() => buildPurchases(entries, currentMonth), [entries, currentMonth]);
  const [view, setView] = useState<"andamento" | "quitadas" | "todas">("andamento");
  const [card, setCard] = useState("Todos");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [open, setOpen] = useState<string | null>(null);

  const cardNames = useMemo(() => Array.from(new Set(all.map((p) => p.card))).sort((a, b) => a.localeCompare(b, "pt-BR")), [all]);
  const active = all.filter((p) => p.remainingCount > 0 && !p.ignored);
  const scoped = (list: Purchase[]) => list.filter((p) => card === "Todos" || p.card === card);
  const shown = scoped(view === "andamento" ? all.filter((p) => p.remainingCount > 0) : view === "quitadas" ? all.filter((p) => p.remainingCount === 0) : all)
    .filter((p) => !deferredSearch.trim() || foldText(p.label + " " + p.card + " " + p.people.join(" ")).includes(foldText(deferredSearch.trim())))
    .sort((a, b) => view === "quitadas" ? b.endMonth.localeCompare(a.endMonth) : (a.remainingCount === 0 ? 1 : 0) - (b.remainingCount === 0 ? 1 : 0) || a.endMonth.localeCompare(b.endMonth) || a.label.localeCompare(b.label, "pt-BR"));

  // Quanto das parcelas cai em cada fatura daqui para a frente (só compras que contam nos relatórios).
  const upcoming = useMemo(() => {
    const totals = new Map<string, number>();
    for (const p of scoped(active)) for (const parcel of p.parcels) if (parcel.status !== "paga" && !parcel.ignored) totals.set(parcel.month, (totals.get(parcel.month) ?? 0) + parcel.amountCents);
    return Array.from(totals.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, card]);
  const peak = Math.max(1, ...upcoming.map(([, cents]) => cents));
  const owed = scoped(active).reduce((n, p) => n + p.remainingCents, 0);
  const thisInvoice = upcoming.find(([month]) => month === currentMonth)?.[1] ?? 0;
  const chip = (on: boolean) => `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold ${on ? "nav-item-active text-ink" : "text-muted hover:text-ink"}`;

  if (!all.length) return (
    <section className="surface p-6">
      <h3 className="text-xl font-semibold text-ink">Compras parceladas</h3>
      <p className="mt-2 text-sm text-subtle">Nenhuma compra parcelada encontrada. Elas aparecem aqui quando a fatura traz “Parcela 1/6” na descrição, ou quando você lança uma compra parcelada em Lançamentos → Cartões (editor).</p>
    </section>
  );

  return (
    <div className="space-y-5">
      <section className="surface p-5 sm:p-6" aria-label="Resumo das parceladas">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="grid grid-cols-2 gap-4 self-start">
            <div><p className="text-sm text-muted">Falta pagar</p><p className="mt-1 text-[26px] font-bold tracking-tight text-ink tabular-nums">{formatCents(owed)}</p><p className="text-xs text-subtle">em {scoped(active).length} {scoped(active).length === 1 ? "compra" : "compras"}, contando a fatura deste mês</p></div>
            <div><p className="text-sm text-muted">Nesta fatura</p><p className="mt-1 text-[26px] font-bold tracking-tight text-ink tabular-nums">{formatCents(thisInvoice)}</p><p className="text-xs text-subtle">em parcelas ({showMonth(currentMonth)})</p></div>
          </div>
          {upcoming.length > 0 && (
            <div>
              <p className="text-sm text-muted">Parcelas nas próximas faturas</p>
              <ul className="mt-2 space-y-1.5">
                {upcoming.map(([month, cents]) => (
                  <li key={month} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                    <span className="text-muted">{shortMonth(month)}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-[rgba(28,42,66,0.06)]"><span className="block h-full rounded-full bg-primary/70" style={{ width: Math.max(3, (cents / peak) * 100) + "%" }} /></span>
                    <span className="tabular-nums text-ink">{formatCents(cents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section className="surface p-5 sm:p-6" aria-label="Compras parceladas">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Situação">
            {([["andamento", "Em andamento"], ["quitadas", "Quitadas"], ["todas", "Todas"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} className={chip(view === value)}>{label}</button>)}
          </div>
          {cardNames.length > 1 && <div className="flex flex-wrap gap-1" role="group" aria-label="Cartão">
            {["Todos", ...cardNames].map((name) => <button key={name} type="button" aria-pressed={card === name} onClick={() => setCard(name)} className={chip(card === name)}>{name}</button>)}
          </div>}
          <input type="search" aria-label="Buscar compra parcelada" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar compra" className="min-w-[160px] flex-1 rounded-full border border-line bg-white px-4 py-2 text-sm outline-none" />
        </div>

        {shown.length === 0 ? <p className="mt-5 text-sm text-subtle">{view === "quitadas" ? "Nenhuma compra quitada." : view === "andamento" ? "Nenhuma compra parcelada em andamento." : "Nada encontrado."}</p> : (
          <ul className="mt-4 divide-y divide-line/60">
            {shown.map((p) => {
              const isOpen = open === p.key;
              const each = p.parcels[p.parcels.length - 1].amountCents;
              return (
                <li key={p.key} className="py-3">
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.key)} className="w-full rounded-[14px] px-1 py-1 text-left hover:bg-white/60">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-sm font-semibold text-ink"><span aria-hidden className="h-3 w-5 shrink-0 rounded-[3px]" style={{ backgroundColor: cardColor(cards, p.card).hex, boxShadow: "inset 0 0 0 1px rgba(160,170,190,0.35)" }} /><span className="break-words">{p.label}</span>
                          {p.ignored && <span className="rounded-full bg-[rgba(28,42,66,0.06)] px-2 py-0.5 text-[11px] font-medium text-muted">Ignorada</span>}</p>
                        <p className="mt-0.5 text-xs text-muted">{p.card} · {p.total}× de {formatCents(each)} · total {formatCents(p.totalCents)}{p.estimated ? "*" : ""}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        {p.remainingCount ? <><p className="text-sm font-semibold tabular-nums text-ink">{formatCents(p.remainingCents)}</p><p className="text-[11px] text-subtle">falta{p.remainingCount > 1 ? "m" : ""} {p.remainingCount} {p.remainingCount === 1 ? "parcela" : "parcelas"}</p></>
                          : <p className="text-sm font-semibold text-income">Quitada</p>}
                      </div>
                    </div>
                    <div className="mt-2 flex gap-1" aria-hidden>
                      {p.parcels.map((parcel) => <span key={parcel.index} className={`h-2 flex-1 rounded-full ${parcel.status === "paga" ? "bg-primary/75" : parcel.status === "atual" ? "bg-amber-400" : parcel.estimated ? "border border-dashed border-line bg-transparent" : "bg-[rgba(28,42,66,0.10)]"}`} />)}
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      {p.paidCount} de {p.total} pagas{p.next ? (p.next.status === "atual" ? " · parcela " + p.next.index + " nesta fatura" : " · próxima em " + showMonth(p.next.month)) : ""} · {p.remainingCount ? "termina em " : "terminou em "}{showMonth(p.endMonth)}
                      {p.people.length > 0 && <span className="text-amber-700"> · a receber de {joinPeople(p.people)}</span>}
                    </p>
                  </button>
                  {isOpen && (
                    <div className="mt-2 rounded-[14px] border border-line/70 bg-white/70 p-3">
                      <p className="mb-2 text-xs text-muted">{p.purchaseDate ? "Compra em " + p.purchaseDate.split("-").reverse().join("/") + " · " : ""}1ª parcela na fatura de {showMonth(p.firstMonth)}</p>
                      <ul className="space-y-1 text-xs">
                        {p.parcels.map((parcel) => (
                          <li key={parcel.index} className="grid grid-cols-[40px_64px_minmax(0,1fr)_auto] items-center gap-2">
                            <span className="tabular-nums text-muted">{parcel.index}/{p.total}</span>
                            <span className="tabular-nums text-muted">{showMonth(parcel.month)}</span>
                            <span className={parcel.status === "paga" ? "text-ink" : parcel.status === "atual" ? "font-medium text-amber-700" : "text-subtle"}>
                              {parcel.status === "paga" ? "Paga" : parcel.status === "atual" ? "Nesta fatura" : "A vencer"}
                              {parcel.estimated ? " · estimada, ainda não lançada" : parcel.repeated ? " · lançada à mão e no banco (concilie)" : parcel.manual ? " · lançada à mão" : ""}
                            </span>
                            <span className={`tabular-nums ${parcel.estimated ? "text-subtle" : "text-ink"}`}>{formatCents(parcel.amountCents)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-4 text-[11px] leading-relaxed text-subtle">
          Paga = parcela de fatura de mês anterior. As parcelas futuras só existem quando a compra parcelada é lançada à mão (Lançamentos → Cartões (editor) → + Novo lançamento) ou quando chegam na fatura do banco; as que faltam aparecem tracejadas e são estimadas pelo valor da parcela mais próxima (*).
        </p>
      </section>
    </div>
  );
}
