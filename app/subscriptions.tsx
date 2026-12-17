"use client";

import { useMemo, useState } from "react";
import { GlassSelect, type CardEntry } from "./cards-manager";
import type { Category } from "./categories-manager";
import type { Transaction } from "./transactions";
import { formatCents } from "./lib/money";
import { findReceivables, joinPeople, splitPeople, type Receivable } from "./lib/receivables";
import { ReceivableItem } from "./receivables";
import PeopleEditor, { amountText, parseAmount, peopleError, peopleToShares, type PersonDraft } from "./people-editor";
import { buildPurchases } from "./installment-purchases";
import {
  allCharges, chargesOf, detectCandidates, timeline, alertsOf, subscriptionForecast, ownShare, applyToCharge, dismissKey, monthNumber, monthOf, prettyName,
  type Subscription, type SubscriptionState, type Candidate, type Charge,
} from "./lib/subscriptions";

const showMonth = (month: string) => month.slice(5, 7) + "/" + month.slice(0, 4);
const shortMonth = (month: string) => new Date(month + "-01T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "") + "/" + month.slice(2, 4);
type Apply = (message: string, next: { transactions?: Transaction[]; cards?: CardEntry[]; locked?: number[] }) => void;
type Draft = { name: string; amount: string; classification: string; people: PersonDraft[]; since: string; cancelled: boolean; cancelledFrom: string };

/**
 * Assinaturas: o que se repete todo mês no cartão ou na conta. Reconhece as cobranças que vêm do banco (nada é lançado
 * à mão), mostra quanto já está comprometido nos próximos meses (com as parcelas) e, nas que você divide, quem já pagou
 * cada mês. A divisão vai para cada cobrança, então o Falta receber e o vínculo de recebimento funcionam como nas parceladas.
 */
export default function Subscriptions({ transactions, cardEntries, accounts, categories, lockedTransactionIds, state, onStateChange, onApply }: {
  transactions: Transaction[]; cardEntries: CardEntry[]; accounts: Array<{ id: number; name: string }>; categories: Category[]; lockedTransactionIds: number[];
  state: SubscriptionState; onStateChange: (next: SubscriptionState) => void; onApply: Apply;
}) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const charges = useMemo(() => allCharges(transactions, cardEntries, accounts), [transactions, cardEntries, accounts]);
  const candidates = useMemo(() => detectCandidates(charges, state, currentMonth), [charges, state, currentMonth]);
  const receivables = useMemo(() => {
    const map = new Map<string, Receivable[]>();
    for (const item of findReceivables(transactions, cardEntries, accounts)) for (const key of item.memberKeys) map.set(key, [...(map.get(key) ?? []), item]);
    return map;
  }, [transactions, cardEntries, accounts]);
  const active = state.items.filter((s) => !s.cancelledFrom || s.cancelledFrom > currentMonth);
  const monthly = active.reduce((n, s) => n + s.amountCents, 0);
  const mine = active.reduce((n, s) => n + ownShare(s), 0);

  // Comprometido: parcelas que faltam + assinaturas ativas, mês a mês.
  const forecast = useMemo(() => {
    const now = monthNumber(currentMonth);
    const parcels = new Map<string, number>();
    for (const p of buildPurchases(cardEntries, currentMonth)) if (!p.ignored) for (const parcel of p.parcels) if (parcel.status !== "paga" && !parcel.ignored) parcels.set(parcel.month, (parcels.get(parcel.month) ?? 0) + parcel.amountCents);
    const subs = subscriptionForecast(state.items, charges, currentMonth);
    return Array.from({ length: 12 }, (_, i) => { const month = monthOf(now + i); return { month, parcels: parcels.get(month) ?? 0, subs: subs.get(month) ?? 0 }; });
  }, [cardEntries, state.items, charges, currentMonth]);
  const peak = Math.max(1, ...forecast.map((f) => f.parcels + f.subs));

  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [showDismissed, setShowDismissed] = useState(false);
  const [allMonths, setAllMonths] = useState(false);

  const expense = useMemo(() => categories.filter((c) => c.type === "expense"), [categories]);
  const classificationOptions = useMemo(() => [{ value: "", label: "Sem categoria" }, ...expense.flatMap((c) => c.subcategories.map((sub) => ({ value: c.id + "::" + sub.id, label: sub.name, detail: c.name })))], [expense]);
  const recentOptions = useMemo(() => {
    const now = monthNumber(currentMonth);
    const taken = new Set(state.items.map((s) => dismissKey(s.kind, s.key)));
    const seen = new Map<string, Charge>();
    for (const c of charges) if (now - monthNumber(c.month) <= 3 && !taken.has(dismissKey(c.kind, c.key))) seen.set(dismissKey(c.kind, c.key), c);
    return Array.from(seen.entries()).map(([value, c]) => ({ value, label: c.description, detail: c.origin + " · " + formatCents(c.amountCents) + " · " + showMonth(c.month) })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }, [charges, state.items, currentMonth]);

  function create(c: Candidate | Charge, name: string) {
    const last = "charges" in c ? c.charges[c.charges.length - 1] : c;
    const sub: Subscription = { id: "sub-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6), name, key: c.key, kind: c.kind, amountCents: last.amountCents,
      ...(last.categoryId && last.subcategoryId ? { categoryId: last.categoryId, subcategoryId: last.subcategoryId } : {}) };
    onStateChange({ ...state, items: [...state.items, sub] });
    return sub;
  }
  const originOf = (sub: Subscription) => { const own = chargesOf(sub, charges); return own.length ? own[own.length - 1].origin : sub.kind === "cartao" ? "Cartão" : "Conta"; };

  function toggle(sub: Subscription) {
    if (open === sub.id) { setOpen(null); setDraft(null); return; }
    setOpen(sub.id); setLinking(null); setAllMonths(false);
    const own = chargesOf(sub, charges);
    setDraft({
      name: sub.name, amount: amountText(sub.amountCents), classification: sub.categoryId && sub.subcategoryId ? sub.categoryId + "::" + sub.subcategoryId : "",
      people: (sub.people ?? []).map((p) => ({ name: p.person, amount: p.cents ? amountText(p.cents) : "" })),
      since: sub.peopleSince ?? (own.length ? own[own.length - 1].month : currentMonth), cancelled: Boolean(sub.cancelledFrom), cancelledFrom: sub.cancelledFrom ?? currentMonth,
    });
  }
  function save(sub: Subscription) {
    if (!draft) return;
    const amount = parseAmount(draft.amount);
    if (!amount || Number.isNaN(amount) || peopleError(draft.people, amount)) return;
    const [categoryId, subcategoryId] = draft.classification ? draft.classification.split("::") : [undefined, undefined];
    const people = peopleToShares(draft.people);
    const next: Subscription = { ...sub, name: draft.name.trim() || sub.name, amountCents: amount, categoryId, subcategoryId, people, peopleSince: draft.since, cancelledFrom: draft.cancelled ? draft.cancelledFrom : undefined };
    onStateChange({ ...state, items: state.items.map((s) => (s.id === sub.id ? next : s)) });
    // Leva categoria e divisão para as cobranças já lançadas (a divisão só a partir do mês escolhido).
    const own = chargesOf(next, charges);
    const ids = new Set(own.map((c) => c.kind + ":" + c.id));
    const peopleChanged = JSON.stringify(sub.people ?? []) !== JSON.stringify(people) || sub.peopleSince !== draft.since;
    const categoryChanged = sub.categoryId !== categoryId || sub.subcategoryId !== subcategoryId;
    if (!own.length || (!peopleChanged && !categoryChanged)) { setOpen(null); return; }
    const category = categories.find((c) => c.id === categoryId);
    const subName = category?.subcategories.find((s) => s.id === subcategoryId)?.name;
    const target = { ...next, people: peopleChanged ? people : undefined };
    const touched = own.filter((c) => categoryChanged || c.month >= draft.since).length;
    onApply(`${next.name}: ${touched} ${touched === 1 ? "cobrança atualizada" : "cobranças atualizadas"}.`, {
      ...(own.some((c) => c.kind === "cartao") ? { cards: cardEntries.map((e) => ids.has("cartao:" + e.id) ? applyToCharge(e, target, e.date.slice(0, 7), categoryChanged) : e) } : {}),
      ...(own.some((c) => c.kind === "conta") ? { transactions: transactions.map((t) => t.type === "expense" && ids.has("conta:" + t.id) ? { ...applyToCharge(t, target, t.date.slice(0, 7), categoryChanged), ...(categoryChanged && category && subName ? { group: category.name, subcategory: subName } : {}) } : t) } : {}),
    });
    setOpen(null);
  }
  function stopTracking(sub: Subscription) {
    onStateChange({ items: state.items.filter((s) => s.id !== sub.id), dismissed: Array.from(new Set([...state.dismissed, dismissKey(sub.kind, sub.key)])) });
    setOpen(null);
  }

  const chip = "rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted hover:text-ink";
  return (
    <div className="space-y-5">
      <datalist id="moneo-pessoas">{Array.from(new Set([...cardEntries, ...transactions].flatMap((e) => splitPeople(e.paidFor)))).sort((a, b) => a.localeCompare(b, "pt-BR")).map((name) => <option key={name} value={name} />)}</datalist>

      <section className="surface p-5 sm:p-6" aria-label="Comprometido">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <div className="grid grid-cols-2 gap-4 self-start">
            <div><p className="text-sm text-muted">Assinaturas por mês</p><p className="mt-1 text-[26px] font-bold tracking-tight text-ink tabular-nums">{formatCents(monthly)}</p><p className="text-xs text-subtle">{formatCents(monthly * 12)} por ano · {active.length} {active.length === 1 ? "ativa" : "ativas"}</p></div>
            <div><p className="text-sm text-muted">Sua parte</p><p className="mt-1 text-[26px] font-bold tracking-tight text-ink tabular-nums">{formatCents(mine)}</p><p className="text-xs text-subtle">por mês, tirando o que outras pessoas devolvem</p></div>
          </div>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm text-muted">Já comprometido nos próximos meses</p>
              <p className="flex gap-3 text-[11px] text-subtle"><span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-3 rounded-sm bg-primary/70" />Parcelas</span><span className="inline-flex items-center gap-1"><span aria-hidden className="h-2 w-3 rounded-sm bg-[#8a9bb8]" />Assinaturas</span></p>
            </div>
            <ul className="mt-2 space-y-1.5">
              {forecast.map((f) => (
                <li key={f.month} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                  <span className="text-muted">{shortMonth(f.month)}</span>
                  <span className="flex h-2.5 overflow-hidden rounded-full bg-[rgba(28,42,66,0.06)]" title={"Parcelas " + formatCents(f.parcels) + " · Assinaturas " + formatCents(f.subs)}>
                    <span className="block h-full bg-primary/70" style={{ width: (f.parcels / peak) * 100 + "%" }} />
                    <span className="block h-full bg-[#8a9bb8]" style={{ width: (f.subs / peak) * 100 + "%" }} />
                  </span>
                  <span className="tabular-nums text-ink">{formatCents(f.parcels + f.subs)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {candidates.length > 0 && (
        <section className="surface p-5 sm:p-6" aria-label="Parecem assinaturas">
          <h3 className="text-base font-semibold text-ink">Parecem assinaturas</h3>
          <p className="mt-1 text-xs text-subtle">Cobranças que se repetem todo mês com valor parecido. Confirme as que são; as outras somem daqui.</p>
          <ul className="mt-3 divide-y divide-line/60">
            {candidates.map((c) => (
              <li key={dismissKey(c.kind, c.key)} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0"><p className="break-words text-sm font-medium text-ink">{c.name}</p><p className="text-xs text-muted">{c.origin} · {formatCents(c.amountCents)} · cobrada em {c.months} meses, a última em {showMonth(c.lastMonth)}</p></div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={() => create(c, c.name)} className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-white">É assinatura</button>
                  <button type="button" onClick={() => onStateChange({ ...state, dismissed: [...state.dismissed, dismissKey(c.kind, c.key)] })} className={chip}>Não é</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="surface p-5 sm:p-6" aria-label="Assinaturas">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-base font-semibold text-ink">Suas assinaturas</h3>
          <div className="flex min-w-[240px] flex-1 items-end gap-2 sm:max-w-md">
            <div className="min-w-0 flex-1"><GlassSelect label="Adicionar a partir de uma cobrança" value={adding} options={[{ value: "", label: "Escolher cobrança dos últimos meses" }, ...recentOptions]} onChange={setAdding} /></div>
            <button type="button" disabled={!adding} onClick={() => { const c = charges.filter((x) => dismissKey(x.kind, x.key) === adding).sort((a, b) => a.date.localeCompare(b.date)).pop(); if (c) { const sub = create(c, prettyName(c.description)); setAdding(""); setOpen(null); setTimeout(() => toggle(sub), 0); } }} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Adicionar</button>
          </div>
        </div>
        {!state.items.length ? <p className="mt-4 text-sm text-subtle">Nenhuma assinatura ainda. Confirme uma sugestão acima ou adicione a partir de uma cobrança.</p> : (
          <ul className="mt-4 divide-y divide-line/60">
            {[...state.items].sort((a, b) => Number(Boolean(a.cancelledFrom)) - Number(Boolean(b.cancelledFrom)) || b.amountCents - a.amountCents).map((sub) => {
              const isOpen = open === sub.id;
              const alerts = alertsOf(sub, charges, currentMonth);
              const people = (sub.people ?? []).map((p) => p.person);
              const rows = isOpen ? timeline(sub, charges, currentMonth) : [];
              return (
                <li key={sub.id} className="py-3">
                  <button type="button" aria-expanded={isOpen} onClick={() => toggle(sub)} className="w-full rounded-[14px] px-1 py-1 text-left hover:bg-white/60">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-ink">{sub.name}{sub.cancelledFrom && <span className="ml-2 rounded-full bg-[rgba(28,42,66,0.06)] px-2 py-0.5 text-[11px] font-medium text-muted">Cancelada em {showMonth(sub.cancelledFrom)}</span>}</p>
                        <p className="mt-0.5 text-xs text-muted">{originOf(sub)}{people.length ? " · dividida com " + joinPeople(people) + " (sua parte " + formatCents(ownShare(sub)) + ")" : ""}</p>
                      </div>
                      <div className="shrink-0 text-right"><p className="text-sm font-semibold tabular-nums text-ink">{formatCents(sub.amountCents)}</p><p className="text-[11px] text-subtle">por mês</p></div>
                    </div>
                  </button>
                  {alerts.map((a) => (
                    <div key={a.text} className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
                      <p className="text-xs text-amber-700">{a.text}</p>
                      {a.seenKey && <button type="button" aria-label={"Marcar como ciente o aviso de preço de " + sub.name} onClick={() => onStateChange({ ...state, items: state.items.map((s) => (s.id === sub.id ? { ...s, priceAlertSeen: a.seenKey } : s)) })} className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[11px] font-semibold text-muted hover:text-ink">Ciente</button>}
                    </div>
                  ))}
                  {isOpen && draft && (
                    <div className="mt-2 space-y-3 rounded-[14px] border border-line/70 bg-white/70 p-3">
                      <div role="group" aria-label={"Meses de " + sub.name}>
                        <p className="mb-1.5 text-xs font-semibold text-ink">Mês a mês</p>
                        <ul className="space-y-1">
                          {(allMonths ? rows : rows.slice(0, 7)).map((row) => {
                            const pending = row.charges.flatMap((c) => (receivables.get((c.kind === "cartao" ? "c:" : "t:") + c.id) ?? []));
                            return (
                              <li key={row.month} className="rounded-[10px] px-1 py-1 text-xs">
                                <div className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2">
                                  <span className="tabular-nums text-muted">{showMonth(row.month)}</span>
                                  <span className="flex flex-wrap gap-1.5">
                                    {row.status !== "cobrada" ? <span className="text-subtle">{row.status === "prevista" ? "Prevista" : "Sem cobrança"}</span>
                                      : pending.length === 0 ? <span className="text-subtle">{people.length && row.month < (sub.peopleSince ?? "") ? "Antes da divisão" : "Cobrada"}</span>
                                      : pending.map((r) => {
                                        const slot = row.month + "|" + r.key + "|" + r.person;
                                        return r.remainingCents > 0
                                          ? <button key={slot} type="button" aria-expanded={linking === slot} onClick={() => setLinking(linking === slot ? null : slot)} className="rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800">{r.person}: falta {formatCents(r.remainingCents)}</button>
                                          : <span key={slot} className="rounded-full bg-[rgba(22,128,90,0.10)] px-2.5 py-0.5 font-medium text-income">{r.person} pagou ✓</span>;
                                      })}
                                  </span>
                                  <span className={`tabular-nums ${row.status === "cobrada" ? "text-ink" : "text-subtle"}`}>{row.status === "sem cobrança" ? "—" : formatCents(row.amountCents)}</span>
                                </div>
                                {pending.filter((r) => linking === row.month + "|" + r.key + "|" + r.person).map((r) => (
                                  <ul key={r.key + r.person} className="mt-1.5"><ReceivableItem item={r} showDescription={false} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} onApply={(m, n) => { onApply(m, n); setLinking(null); }} /></ul>
                                ))}
                              </li>
                            );
                          })}
                        </ul>
                        {rows.length > 7 && <button type="button" onClick={() => setAllMonths(!allMonths)} className="mt-1 text-xs text-subtle hover:text-ink">{allMonths ? "Mostrar só os recentes" : "Ver os " + (rows.length - 7) + " meses anteriores"} ›</button>}
                      </div>
                      <div className="space-y-3 border-t border-line/60 pt-3" role="group" aria-label={"Editar " + sub.name}>
                        <p className="text-xs font-semibold text-ink">Editar a assinatura</p>
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                          <label className="block text-xs text-muted">Nome<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm" /></label>
                          <label className="block text-xs text-muted">Valor por mês<input value={draft.amount} inputMode="decimal" onChange={(e) => setDraft({ ...draft, amount: e.target.value })} className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm" /></label>
                        </div>
                        <GlassSelect label="Categoria" value={draft.classification} options={classificationOptions} onChange={(value) => setDraft({ ...draft, classification: value })} />
                        <PeopleEditor people={draft.people} onChange={(next) => setDraft({ ...draft, people: next })} totalCents={parseAmount(draft.amount) || sub.amountCents} />
                        {draft.people.some((p) => p.name.trim()) && (
                          <label className="block text-xs text-muted">A divisão vale a partir de
                            <select value={draft.since} onChange={(e) => setDraft({ ...draft, since: e.target.value })} className="mt-1 block rounded-xl border border-line bg-white px-3 py-2 text-sm">
                              {Array.from(new Set([...chargesOf(sub, charges).map((c) => c.month), currentMonth])).sort().reverse().slice(0, 13).map((m) => <option key={m} value={m}>{showMonth(m)}</option>)}
                            </select>
                            <span className="mt-1 block text-[11px] text-subtle">Os valores são por mês, e cada cobrança desse mês em diante fica a receber de quem divide. As que ainda vão chegar do banco já entram divididas.</span>
                          </label>
                        )}
                        <label className="flex flex-wrap items-center gap-2 text-xs text-muted"><input type="checkbox" checked={draft.cancelled} onChange={(e) => setDraft({ ...draft, cancelled: e.target.checked })} /> Cancelei a partir de
                          <select disabled={!draft.cancelled} value={draft.cancelledFrom} onChange={(e) => setDraft({ ...draft, cancelledFrom: e.target.value })} className="rounded-xl border border-line bg-white px-2 py-1 text-xs disabled:opacity-50">
                            {Array.from({ length: 15 }, (_, i) => monthOf(monthNumber(currentMonth) + 2 - i)).map((m) => <option key={m} value={m}>{showMonth(m)}</option>)}
                          </select>
                        </label>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button type="button" onClick={() => { if (window.confirm(`Parar de acompanhar ${sub.name}? As cobranças continuam como estão.`)) stopTracking(sub); }} className="rounded-full px-3 py-2 text-xs font-medium text-muted hover:text-ink">Não é assinatura</button>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => toggle(sub)} className="rounded-full px-3 py-2 text-xs font-medium text-muted hover:text-ink">Cancelar</button>
                            <button type="button" disabled={!parseAmount(draft.amount) || Number.isNaN(parseAmount(draft.amount)) || Boolean(peopleError(draft.people, parseAmount(draft.amount) || 0))} onClick={() => save(sub)} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Salvar</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {state.dismissed.length > 0 && (
          <div className="mt-4">
            <button type="button" onClick={() => setShowDismissed(!showDismissed)} className="text-xs text-subtle hover:text-ink">{showDismissed ? "Esconder" : "Ver"} as {state.dismissed.length} que você disse que não são assinatura ›</button>
            {showDismissed && <ul className="mt-2 space-y-1">{state.dismissed.map((k) => <li key={k} className="flex items-center justify-between gap-2 text-xs text-muted"><span className="break-words">{k.split("|")[1]} <span className="text-subtle">({k.startsWith("cartao") ? "cartão" : "conta"})</span></span><button type="button" onClick={() => onStateChange({ ...state, dismissed: state.dismissed.filter((d) => d !== k) })} className={chip}>Voltar a sugerir</button></li>)}</ul>}
          </div>
        )}
        <p className="mt-4 text-[11px] leading-relaxed text-subtle">As cobranças vêm da importação do banco: nada é lançado à mão, então nada conta em dobro. A assinatura reconhece as cobranças pela descrição (sem números e códigos); os meses futuros são previsões pelo valor por mês.</p>
      </section>
    </div>
  );
}

