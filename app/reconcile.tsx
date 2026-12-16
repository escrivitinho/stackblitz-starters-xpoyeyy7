"use client";
import { useMemo, useState } from "react";
import type { Transaction } from "./transactions";
import type { Category } from "./categories-manager";
import { GlassSelect, type CardEntry } from "./cards-manager";
import { formatCents } from "./lib/money";
import { sortCategories } from "./lib/sort-categories";

/**
 * Conciliação: de um lado o que você lançou à mão durante o mês, do outro o que veio dos arquivos do banco.
 * Pares óbvios (mesma conta ou cartão, mesmo valor, data próxima, um único candidato de cada lado) são
 * sugeridos; os outros você junta escolhendo um de cada lado. O valor final é sempre o do banco, para o
 * saldo bater. Ao conciliar, o lançamento do banco recebe as informações escolhidas e o seu é removido.
 */

type Account = { id: number; name: string };
type Kind = "conta" | "cartao";
export type ReconcileItem = {
  kind: Kind; id: number | string; key: string;
  date: string; description: string; amountCents: number; type: "income" | "expense" | "transfer";
  side: string; sideLabel: string;
  /** Bancos para o filtro; a transferência aparece nos dois. */
  banks: string[];
  /** Seu lançamento marcado como ignorado (não conta nos relatórios, então não pesa no aviso de duplicata). */
  ignored?: boolean;
  /** Do banco e já conferido: aparece só porque repete um lançamento seu. */
  settled?: boolean;
  /** Transferência do banco já em pares (saída numa conta, entrada na outra): ids das duas movimentações. */
  transferIds?: number[];
  categoryId?: string; subcategoryId?: string; paidFor?: string;
  /** Compra manual parcelada no cartão: data da compra original (a parcela usa a data do mês dela em `date`). */
  purchaseDate?: string;
};
export type ReconcileResult = {
  manual: { kind: Kind; id: number | string };
  imported: { kind: Kind; id: number | string };
  date: string; description: string; categoryId?: string; subcategoryId?: string; paidFor?: string;
  /** Transferência manual: ela sai e ficam as movimentações do banco (ids), só com a descrição escolhida. */
  transferIds?: number[];
};

const DAY = 86400000;
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / DAY;
const shortDate = (date: string) => date.slice(8, 10) + "/" + date.slice(5, 7);
const monthLabel = (month: string) => month.slice(5) + "/" + month.slice(0, 4);
const shiftMonth = (month: string, delta: number) => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1)); return d.toISOString().slice(0, 7); };
const bankOfCard = (card: string) => card.replace(/\s*Cr[ée]dito$/i, "");
const installment = (text: string) => text.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*$/)?.slice(1).join("/") ?? null;

/** Mesma data N meses depois; dia 31 vira o último dia do mês quando ele não existe. */
function addMonths(date: string, months: number) {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
}

/**
 * Data de uma compra manual no cartão para conciliar: a parcela k/N cai k-1 meses depois da compra,
 * como na fatura. Sem isso, todas as parcelas apareciam juntas no mês da compra.
 */
function manualCardDate(entry: CardEntry) {
  const purchase = entry.purchaseDate || entry.date;
  const part = installment(entry.description);
  const index = part ? Number(part.split("/")[0]) : 1;
  const natural = index > 1 ? addMonths(purchase, index - 1) : purchase;
  // Parcela antecipada (Cartões › Antecipar parcelas): a fatura dela ficou antes do mês natural.
  // O banco lança a antecipação perto do mês anterior a essa fatura, então a data para conciliar segue a fatura.
  if (entry.purchaseDate && index > 1 && entry.date < natural) return addMonths(entry.date, -1);
  return natural;
}

/** Candidatos automáticos: mesma conta ou cartão, mesmo tipo e valor exato, data próxima (ou a mesma parcela). */
function isCandidate(manual: ReconcileItem, imported: ReconcileItem) {
  if (manual.side !== imported.side || manual.type !== imported.type || manual.amountCents !== imported.amountCents) return false;
  if (manual.type === "transfer") return dayDiff(manual.date, imported.date) <= 5;
  const part = installment(manual.description), importedPart = installment(imported.description);
  // Parcelas diferentes da mesma compra nunca formam par, mesmo com valor e data iguais.
  if (part && importedPart && part !== importedPart) return false;
  if (dayDiff(manual.date, imported.date) <= (manual.kind === "conta" ? 3 : 5)) return true;
  if (!part || part === "1/" + part.split("/")[1] || importedPart !== part) return false;
  // A mesma parcela: perto do mês dela ou, se o banco repetir a data da compra em todas as parcelas, perto da compra.
  return dayDiff(manual.date, imported.date) <= 45 || (manual.purchaseDate !== undefined && dayDiff(manual.purchaseDate, imported.date) <= 5);
}

/**
 * Seus lançamentos manuais e os do banco que podem ser o mesmo. Os do banco já conferidos só aparecem
 * quando repetem um manual, para que conferir antes de conciliar não esconda a duplicata.
 */
export function buildReconcileItems(transactions: Transaction[], cardEntries: CardEntry[], accounts: Account[], lockedTransactionIds: number[]) {
  const manualItems: ReconcileItem[] = [], importedItems: ReconcileItem[] = [], settledItems: ReconcileItem[] = [];
  const lockedSet = new Set(lockedTransactionIds);
  const accountName = (id: number) => accounts.find((item) => item.id === id)?.name;
  const transferItem = (key: string, id: number, date: string, description: string, amountCents: number, from: number, to: number, transferIds?: number[]): ReconcileItem | null => {
    const fromName = accountName(from), toName = accountName(to);
    if (!fromName || !toName || from === to) return null; // Só entre as suas contas; dinheiro de terceiros é receita.
    return { kind: "conta", id, key, date, description, amountCents, type: "transfer", side: "x:" + from + ">" + to, sideLabel: fromName + " → " + toName, banks: [fromName, toName], transferIds };
  };
  // Transferências do banco: já registradas como transferência ou em pares (saída numa conta, entrada na outra).
  const pairGroups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (t.source === "manual" || !t.internalTransferPairId || t.type === "transfer") continue;
    pairGroups.set(t.internalTransferPairId, [...(pairGroups.get(t.internalTransferPairId) ?? []), t]);
  }
  const importedTransfers: ReconcileItem[] = [];
  for (const group of Array.from(pairGroups.values())) {
    const out = group.find((t) => t.type === "expense"), into = group.find((t) => t.type === "income");
    if (!out || !into || out.type === "transfer" || into.type === "transfer") continue;
    const item = transferItem("p" + out.id, out.id, out.date, out.displayDescription || out.description, out.amountCents, out.accountId, into.accountId, [out.id, into.id]);
    if (item) importedTransfers.push(item);
  }
  for (const t of transactions) {
    if (t.type !== "transfer") continue;
    const item = transferItem("t" + t.id, t.id, t.date, t.displayDescription || t.description, t.amountCents, t.fromAccountId, t.toAccountId, t.source === "manual" ? undefined : [t.id]);
    if (!item) continue;
    if (t.source === "manual") manualItems.push({ ...item, ignored: t.ignored });
    else importedTransfers.push(item);
  }
  // Transferências do banco só aparecem quando há uma manual parecida, para não encher a lista com o que já está certo.
  importedItems.push(...importedTransfers.filter((i) => manualItems.some((m) => m.side === i.side && m.amountCents === i.amountCents && dayDiff(m.date, i.date) <= 31)));
  for (const t of transactions) {
    if (t.type === "transfer" || t.internalTransferPairId) continue;
    const account = accounts.find((item) => item.id === t.accountId)?.name ?? "Conta";
    const item: ReconcileItem = { kind: "conta", id: t.id, key: "t" + t.id, date: t.date, description: t.displayDescription || t.description, amountCents: t.amountCents, type: t.type,
      side: "a:" + t.accountId, sideLabel: "Conta " + account, banks: [account], categoryId: t.categoryId, subcategoryId: t.subcategoryId, paidFor: t.paidFor };
    if (t.source === "manual") manualItems.push({ ...item, ignored: t.ignored });
    else if (!lockedSet.has(t.id)) importedItems.push(item);
    else settledItems.push({ ...item, settled: true });
  }
  for (const e of cardEntries) {
    const kind = e.kind ?? (e.amountCents < 0 ? "credit" : "purchase");
    if (kind === "payment") continue;
    const isManual = e.importKey.startsWith("manual-card:");
    const item: ReconcileItem = { kind: "cartao", id: e.id, key: "c" + e.id, date: isManual ? manualCardDate(e) : e.date, purchaseDate: isManual ? e.purchaseDate || e.date : undefined, description: e.description,
      amountCents: Math.abs(e.amountCents), type: e.amountCents < 0 ? "income" : "expense", side: "c:" + e.card, sideLabel: e.card, banks: [bankOfCard(e.card)],
      categoryId: e.categoryId, subcategoryId: e.subcategoryId, paidFor: e.paidFor };
    if (isManual) manualItems.push({ ...item, ignored: e.ignored });
    else if (e.reviewed) settledItems.push({ ...item, settled: true });
    else importedItems.push(item);
  }
  // Já conferidos do banco só entram quando repetem um lançamento seu: conferir antes de conciliar não esconde mais a duplicata.
  importedItems.push(...settledItems.filter((i) => manualItems.some((m) => isCandidate(m, i))));
  const byDate = (a: ReconcileItem, b: ReconcileItem) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key);
  return { manual: manualItems.sort(byDate), imported: importedItems.sort(byDate) };
}

/** Lançamentos manuais (fora os ignorados) que têm um par provável vindo do banco: contam em dobro até conciliar. */
export function findLikelyDuplicates(transactions: Transaction[], cardEntries: CardEntry[], accounts: Account[], lockedTransactionIds: number[]) {
  const { manual, imported } = buildReconcileItems(transactions, cardEntries, accounts, lockedTransactionIds);
  return manual.filter((m) => !m.ignored && imported.some((i) => isCandidate(m, i)));
}

export default function Reconcile(props: {
  transactions: Transaction[]; cardEntries: CardEntry[]; accounts: Account[]; categories: Category[]; lockedTransactionIds: number[];
  /** Mês aberto ao entrar (ex.: vindo do aviso de duplicatas). */
  initialMonth?: string;
  onReconcile: (results: ReconcileResult[]) => void;
}) {
  const { transactions, cardEntries, accounts, categories, lockedTransactionIds } = props;
  const sorted = useMemo(() => sortCategories(categories), [categories]);
  const catName = (categoryId?: string, subcategoryId?: string) => {
    const category = categories.find((item) => item.id === categoryId);
    const sub = category?.subcategories.find((item) => item.id === subcategoryId);
    return category && sub ? category.name + " › " + sub.name : "";
  };

  const { manual, imported } = useMemo(() => buildReconcileItems(transactions, cardEntries, accounts, lockedTransactionIds), [transactions, cardEntries, accounts, lockedTransactionIds]);

  // Pares automáticos: só quando há um único candidato de cada lado, para não juntar compras iguais por engano.
  const pairs = useMemo(() => {
    const out: { manual: ReconcileItem; imported: ReconcileItem }[] = [];
    for (const m of manual) {
      const candidates = imported.filter((i) => isCandidate(m, i));
      if (candidates.length !== 1) continue;
      if (manual.filter((other) => isCandidate(other, candidates[0])).length !== 1) continue;
      out.push({ manual: m, imported: candidates[0] });
    }
    return out;
  }, [manual, imported]);
  const paired = new Set(pairs.flatMap((pair) => [pair.manual.key, pair.imported.key]));

  const latest = [...manual, ...imported].map((item) => item.date.slice(0, 7)).filter((month) => month <= new Date().toISOString().slice(0, 7)).sort().pop() ?? new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState<string | null>(props.initialMonth ?? null);
  const currentMonth = month ?? latest;
  const [bank, setBank] = useState("Todos");
  const banks = Array.from(new Set([...manual, ...imported].flatMap((item) => item.banks))).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const shown = (item: ReconcileItem) => item.date.startsWith(currentMonth) && (bank === "Todos" || item.banks.includes(bank));

  const monthPairs = pairs.filter((pair) => shown(pair.manual) || shown(pair.imported));
  const left = manual.filter((item) => shown(item) && !paired.has(item.key));
  const right = imported.filter((item) => shown(item) && !paired.has(item.key));

  // Seleção manual de um par e as informações finais.
  const [pickLeft, setPickLeft] = useState<string | null>(null);
  const [pickRight, setPickRight] = useState<string | null>(null);
  const [final, setFinal] = useState<{ date: "manual" | "banco"; description: "manual" | "banco"; categoryKey: string; paidFor: "manual" | "banco" | "nenhum" }>({ date: "banco", description: "manual", categoryKey: "", paidFor: "manual" });
  const selectedManual = [...manual].find((item) => item.key === pickLeft);
  const selectedImported = [...imported].find((item) => item.key === pickRight);
  const sameType = selectedManual && selectedImported && selectedManual.type === selectedImported.type;

  function openPair(m: ReconcileItem | undefined, i: ReconcileItem | undefined) {
    const source = m && m.categoryId && m.subcategoryId ? m : i;
    setFinal({ date: "banco", description: "manual", categoryKey: source?.categoryId && source.subcategoryId ? source.categoryId + "::" + source.subcategoryId : "", paidFor: m?.paidFor ? "manual" : i?.paidFor ? "banco" : "nenhum" });
  }
  function pick(side: "left" | "right", item: ReconcileItem) {
    const nextLeft = side === "left" ? (pickLeft === item.key ? null : item.key) : pickLeft;
    const nextRight = side === "right" ? (pickRight === item.key ? null : item.key) : pickRight;
    setPickLeft(nextLeft); setPickRight(nextRight);
    if (nextLeft && nextRight) setTimeout(() => document.getElementById("painel-conciliacao")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    openPair(manual.find((x) => x.key === nextLeft), imported.find((x) => x.key === nextRight));
  }
  /** Resultado padrão de um par sugerido: data e valor do banco, sua descrição, sua categoria (ou a do banco). */
  function defaultResult(m: ReconcileItem, i: ReconcileItem): ReconcileResult {
    const source = m.categoryId && m.subcategoryId ? m : i;
    return { manual: { kind: m.kind, id: m.id }, imported: { kind: i.kind, id: i.id }, date: i.date, description: m.description, categoryId: source.categoryId, subcategoryId: source.subcategoryId, paidFor: m.paidFor || i.paidFor, transferIds: i.transferIds };
  }
  function confirmManualPair() {
    if (!selectedManual || !selectedImported || !sameType) return;
    const [categoryId, subcategoryId] = final.categoryKey ? final.categoryKey.split("::") : [undefined, undefined];
    props.onReconcile([{
      manual: { kind: selectedManual.kind, id: selectedManual.id }, imported: { kind: selectedImported.kind, id: selectedImported.id },
      date: final.date === "manual" ? selectedManual.date : selectedImported.date,
      description: final.description === "manual" ? selectedManual.description : selectedImported.description,
      categoryId, subcategoryId,
      paidFor: final.paidFor === "manual" ? selectedManual.paidFor : final.paidFor === "banco" ? selectedImported.paidFor : undefined,
      transferIds: selectedImported.transferIds,
    }]);
    setPickLeft(null); setPickRight(null);
  }

  const chip = (active: boolean) => `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium ${active ? "nav-item-active text-ink" : "text-muted hover:text-ink"}`;
  const money = (item: ReconcileItem) => <span className={`whitespace-nowrap font-semibold tabular-nums ${item.type === "income" ? "text-income" : item.type === "transfer" ? "text-ink" : "text-expense"}`}>{item.type === "income" ? "+" : item.type === "transfer" ? "⇄ " : "−"}{formatCents(item.amountCents)}</span>;
  const Line = ({ item, compact = false }: { item: ReconcileItem; compact?: boolean }) => (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <p className={`truncate text-ink ${compact ? "text-sm" : "text-sm"}`}>{item.description}</p>
        <p className="mt-0.5 text-xs text-muted md:truncate">{shortDate(item.date)} · {item.sideLabel}{catName(item.categoryId, item.subcategoryId) ? " · " + catName(item.categoryId, item.subcategoryId) : ""}{item.paidFor ? " · pago para " + item.paidFor : ""}{item.settled ? " · já conferido" : ""}</p>
      </div>
      <span className="shrink-0 text-sm">{money(item)}</span>
    </div>
  );
  const pool = sorted.filter((c) => c.type === (selectedImported?.type ?? "expense"));
  const choice = (active: boolean) => `max-w-full truncate rounded-full border px-3 py-1.5 text-left text-xs ${active ? "border-primary bg-primary text-white" : "border-line bg-white text-muted hover:text-ink"}`;

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="glass flex items-center gap-1 rounded-full p-1">
          <button type="button" onClick={() => setMonth(shiftMonth(currentMonth, -1))} aria-label="Mês anterior" className="rounded-full px-3 py-1.5 text-base font-semibold text-muted hover:text-ink">‹</button>
          <span className="min-w-[78px] text-center text-base font-semibold tabular-nums text-ink">{monthLabel(currentMonth)}</span>
          <button type="button" onClick={() => setMonth(shiftMonth(currentMonth, 1))} aria-label="Próximo mês" className="rounded-full px-3 py-1.5 text-base font-semibold text-muted hover:text-ink">›</button>
        </div>
        <div className="glass flex max-w-full gap-0.5 overflow-x-auto rounded-full p-1" role="group" aria-label="Filtrar por banco">
          {["Todos", ...banks].map((name) => <button key={name} type="button" aria-pressed={bank === name} onClick={() => setBank(name)} className={chip(bank === name)}>{name}</button>)}
        </div>
      </div>

      {/* Pares encontrados */}
      <section className="surface p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-ink">Pares encontrados</h3>
            <p className="mt-0.5 text-xs text-muted">Mesma conta ou cartão, mesmo valor e data próxima. Ao conciliar, ficam a data e o valor do banco, e a sua descrição e categoria. Transferências entre suas contas também entram: a sua sai e ficam as do banco.</p>
          </div>
          {monthPairs.length > 1 && <button type="button" onClick={() => props.onReconcile(monthPairs.map((pair) => defaultResult(pair.manual, pair.imported)))} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Conciliar todos ({monthPairs.length})</button>}
        </div>
        {monthPairs.length === 0 ? <p className="mt-3 text-sm text-subtle">Nenhum par encontrado neste mês.</p> : (
          <ul className="mt-3 divide-y divide-line/60">
            {monthPairs.map((pair) => (
              <li key={pair.manual.key} className="grid grid-cols-1 items-center gap-2 py-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] md:gap-4">
                <div className="min-w-0 rounded-[14px] bg-white/70 px-3 py-2"><p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">Seu lançamento</p><Line item={pair.manual} compact /></div>
                <span aria-hidden className="hidden text-subtle md:block">⇄</span>
                <div className="min-w-0 rounded-[14px] bg-white/70 px-3 py-2"><p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">Do banco</p><Line item={pair.imported} compact /></div>
                <div className="flex gap-2 md:flex-col">
                  <button type="button" onClick={() => props.onReconcile([defaultResult(pair.manual, pair.imported)])} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white">Conciliar</button>
                  <button type="button" onClick={() => { setPickLeft(pair.manual.key); setPickRight(pair.imported.key); openPair(pair.manual, pair.imported); setTimeout(() => document.getElementById("painel-conciliacao")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-muted">Ajustar</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Painel do par escolhido */}
      {selectedManual && selectedImported && (
        <section id="painel-conciliacao" className="surface scroll-mt-4 space-y-4 border-primary/30 p-4 md:p-5" aria-label="Conciliar par escolhido">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-base font-semibold text-ink">Como fica o lançamento</h3>
            <button type="button" onClick={() => { setPickLeft(null); setPickRight(null); }} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium">Cancelar</button>
          </div>
          {!sameType ? <p className="rounded-[14px] bg-amber-50 px-3 py-2 text-sm text-amber-800">{selectedManual.type === "transfer" || selectedImported.type === "transfer" ? "Uma transferência só se junta com outra transferência. Escolha um par do mesmo tipo." : "Um é entrada e o outro é saída. Escolha um par do mesmo tipo."}</p> : selectedImported.type === "transfer" ? <>
            <p className="text-sm text-muted">A sua transferência sai e ficam as movimentações do banco, com o valor e a data delas{selectedImported.transferIds && selectedImported.transferIds.length > 1 ? " (a saída em uma conta e a entrada na outra)" : ""}. Os saldos deixam de contar o valor duas vezes.</p>
            {(selectedManual.side !== selectedImported.side || selectedManual.amountCents !== selectedImported.amountCents) && <p className="text-xs text-amber-700">Atenção: você lançou {formatCents(selectedManual.amountCents)} de {selectedManual.sideLabel}; o banco registrou {formatCents(selectedImported.amountCents)} de {selectedImported.sideLabel}.</p>}
            <div><p className="mb-1 text-xs text-muted">Descrição</p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setFinal((f) => ({ ...f, description: "manual" }))} className={choice(final.description === "manual")}>A sua · {selectedManual.description}</button>
                <button type="button" onClick={() => setFinal((f) => ({ ...f, description: "banco" }))} className={choice(final.description === "banco")}>Do banco · {selectedImported.description}</button>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={confirmManualPair} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Conciliar</button>
            </div>
          </> : <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div><p className="mb-1 text-xs text-muted">Valor (sempre o do banco)</p><p className="text-base">{money(selectedImported)}</p>
                {selectedManual.amountCents !== selectedImported.amountCents && <p className="mt-1 text-xs text-amber-700">Você lançou {formatCents(selectedManual.amountCents)}. Vai ficar o valor do banco.</p>}
                {selectedManual.side !== selectedImported.side && <p className="mt-1 text-xs text-amber-700">Você lançou em {selectedManual.sideLabel}; vai ficar em {selectedImported.sideLabel}, onde o banco registrou.</p>}
              </div>
              <div><p className="mb-1 text-xs text-muted">{selectedImported.kind === "cartao" ? "Data da compra" : "Data"}</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => setFinal((f) => ({ ...f, date: "manual" }))} className={choice(final.date === "manual")}>A sua · {shortDate(selectedManual.date)}</button>
                  <button type="button" onClick={() => setFinal((f) => ({ ...f, date: "banco" }))} className={choice(final.date === "banco")}>Do banco · {shortDate(selectedImported.date)}</button>
                </div>
              </div>
            </div>
            <div><p className="mb-1 text-xs text-muted">Descrição</p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setFinal((f) => ({ ...f, description: "manual" }))} className={choice(final.description === "manual")}>A sua · {selectedManual.description}</button>
                <button type="button" onClick={() => setFinal((f) => ({ ...f, description: "banco" }))} className={choice(final.description === "banco")}>Do banco · {selectedImported.description}</button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <GlassSelect label="Categoria e subcategoria" value={final.categoryKey}
                  options={[{ value: "", label: "Sem categoria" }, ...pool.flatMap((c) => c.subcategories.map((s) => ({ value: c.id + "::" + s.id, label: s.name, detail: c.name }))).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"))]}
                  onChange={(value) => setFinal((f) => ({ ...f, categoryKey: value }))} />
              </div>
              {(selectedManual.paidFor || selectedImported.paidFor) && <div><p className="mb-1 text-xs text-muted">Pago para</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedManual.paidFor && <button type="button" onClick={() => setFinal((f) => ({ ...f, paidFor: "manual" }))} className={choice(final.paidFor === "manual")}>{selectedManual.paidFor}</button>}
                  {selectedImported.paidFor && selectedImported.paidFor !== selectedManual.paidFor && <button type="button" onClick={() => setFinal((f) => ({ ...f, paidFor: "banco" }))} className={choice(final.paidFor === "banco")}>{selectedImported.paidFor}</button>}
                  <button type="button" onClick={() => setFinal((f) => ({ ...f, paidFor: "nenhum" }))} className={choice(final.paidFor === "nenhum")}>Ninguém</button>
                </div>
              </div>}
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={confirmManualPair} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Conciliar</button>
            </div>
          </>}
        </section>
      )}

      {/* Sem par: escolha um de cada lado */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {([["left", "Seus lançamentos", "Lançados por você e ainda sem par no extrato ou na fatura.", left, pickLeft], ["right", "Dos arquivos do banco", "Importados e ainda não conferidos, e transferências do banco parecidas com as suas.", right, pickRight]] as const).map(([side, title, hint, items, picked]) => (
          <section key={side} className="surface min-w-0 p-3 md:p-4">
            <div className="px-1 pb-2">
              <h3 className="text-base font-semibold text-ink">{title} <span className="text-sm font-normal text-muted">({items.length})</span></h3>
              <p className="text-xs text-muted">{hint}</p>
            </div>
            {items.length === 0 ? <p className="px-1 py-6 text-center text-sm text-subtle">Nada aqui neste mês.</p> : (
              <ul className="space-y-1.5">
                {items.map((item) => (
                  <li key={item.key}>
                    <button type="button" aria-pressed={picked === item.key} onClick={() => pick(side, item)}
                      className={`w-full rounded-[14px] border px-3 py-2.5 text-left ${picked === item.key ? "border-primary bg-sky-50/80 shadow-[0_0_0_2px_rgba(36,56,87,0.18)]" : "border-transparent bg-white/60 hover:bg-white/90"}`}>
                      <Line item={item} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <p className="px-1 text-xs text-subtle">Para juntar um par que o Moneo não achou, toque em um lançamento de cada lado. O que fica só do lado do banco pode ser conferido direto na tela Lançamentos.</p>
    </div>
  );
}
