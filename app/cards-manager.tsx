"use client";

import { manualInstallments, anticipable, anticipateInstallments, restoreInstallments, originalDate } from "./lib/installments";
import { useDeferredValue, useEffect, useRef, useState, type ReactNode } from "react";
import { sortCategories } from "./lib/sort-categories";
import { formatCents } from "./lib/money";
import type { Category } from "./categories-manager";
import { classifyCardByDescription, type DescriptionRule } from "./description-rules";
import { foldText, normalizeLoose } from "./lib/text";

export type CardEntry = {
  id: string;
  card: "Nubank Crédito" | "Inter Crédito";
  date: string;
  purchaseDate?: string;
  paidFor?: string;
  description: string;
  amountCents: number;
  importKey: string;
  categoryId?: string;
  subcategoryId?: string;
  kind?: "purchase" | "credit" | "payment";
  creditNature?: "refund" | "cashback" | "adjustment";
  refundedPurchaseId?: string;
  /** Conferido por você. Só assim a compra deixa de estar "a conferir". */
  reviewed?: boolean;
};

type Draft = Omit<CardEntry, "id">;

export function GlassSelect({ label, value, options, onChange, disabled = false, onCreate, createLabel = "categoria" }: {label:string;value:string;options:{value:string;label:string;detail?:string}[];onChange:(value:string)=>void;disabled?:boolean;onCreate?:(name:string)=>void;createLabel?:string}) {
 const [open,setOpen]=useState(false); const [openAbove,setOpenAbove]=useState(false); const [search,setSearch]=useState(""); const [active,setActive]=useState(0); const root=useRef<HTMLDivElement>(null);
 const shown=options.filter(o=>foldText(o.label+" "+(o.detail||"")).includes(foldText(search)));
 const showDropdown = () => {
   const bounds = root.current?.getBoundingClientRect();
   if (bounds) setOpenAbove(window.innerHeight - bounds.bottom < 280 && bounds.top > window.innerHeight - bounds.bottom);
   setOpen(true);
 };
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent)=>{if(!root.current?.contains(e.target as Node)){setOpen(false);setSearch("");}};document.addEventListener("mousedown",close);return()=>document.removeEventListener("mousedown",close)},[open]);
 return <div ref={root} className="relative min-w-0"><span className="block text-xs text-muted">{label}</span>
 <div className="mt-1 flex items-center rounded-xl border border-white/85 bg-white/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_5px_18px_rgba(80,110,150,0.07)] backdrop-blur-xl focus-within:ring-2 focus-within:ring-[#A7BBD6]">
 <input disabled={disabled} role="combobox" aria-label={label} aria-expanded={open} aria-autocomplete="list" value={open?search:(options.find(o=>o.value===value)?.label||"")} placeholder="Pesquisar..." onFocus={()=>{showDropdown();setSearch("");setActive(0)}} onChange={e=>{setSearch(e.target.value);setActive(0);showDropdown()}} onKeyDown={e=>{if(e.key==="Escape"){setOpen(false);setSearch("");(e.target as HTMLInputElement).blur()}if(e.key==="ArrowDown"){e.preventDefault();setActive(i=>Math.min(i+1,shown.length-1))}if(e.key==="ArrowUp"){e.preventDefault();setActive(i=>Math.max(i-1,0))}if(e.key==="Enter"&&open&&shown[active]){e.preventDefault();onChange(shown[active].value);setOpen(false);setSearch("");(e.target as HTMLInputElement).blur()}else if(e.key==="Enter"&&open&&onCreate&&search.trim()){e.preventDefault();const name=search.trim();setOpen(false);setSearch("");(e.target as HTMLInputElement).blur();if(window.confirm(`A ${createLabel} "${name}" não existe. Quer criar?`))onCreate(name)}}} className="min-w-0 w-full bg-transparent px-3 py-2.5 text-sm text-ink outline-none disabled:opacity-40"/>
 <button type="button" disabled={disabled} aria-label={"Mostrar "+label} onClick={()=>{if(open)setOpen(false);else showDropdown();setSearch("");setActive(0)}} className="px-3 text-muted">⌄</button></div>
 {open&&!disabled&&<div role="listbox" className={`absolute left-0 right-0 z-50 max-h-64 overflow-y-auto rounded-2xl border border-white/90 bg-[#F4F7FC]/95 p-1.5 shadow-[0_16px_45px_rgba(55,75,110,0.22)] backdrop-blur-2xl ${openAbove ? "bottom-full mb-2" : "top-full mt-2"}`}>{shown.length===0&&<p className="px-3 py-3 text-sm text-muted">Nenhuma opção encontrada</p>}{onCreate && search.trim() && !disabled && !options.some(o=>o.label.trim().toLocaleLowerCase("pt-BR")===search.trim().toLocaleLowerCase("pt-BR")) && <button type="button" className="w-full rounded-xl bg-sky-50/90 px-3 py-3 text-left text-sm font-semibold text-ink hover:bg-sky-100" onClick={()=>{onCreate(search.trim());setOpen(false);setSearch("")}}>＋ Cadastrar {createLabel} “{search.trim()}”</button>}{shown.map((o,i)=><button key={o.value} type="button" role="option" aria-selected={o.value===value} onMouseEnter={()=>setActive(i)} onClick={()=>{onChange(o.value);setOpen(false);setSearch("")}} className={`block w-full rounded-xl px-3 py-2 text-left transition-colors ${i===active?"bg-white/90 shadow-sm":"hover:bg-white/65"}`}><span className="block text-sm font-medium text-ink">{o.label}</span>{o.detail&&<span className="block text-xs text-subtle">{o.detail}</span>}</button>)}</div>}</div>
}


// Regras locais baseadas apenas em classificações confirmadas pelo usuário.
// Não removemos números nem partes de nomes para evitar associar lojas diferentes.
function merchantKey(description: string): string {
  return normalizeLoose(description);
}

function findSuggestion(entry: CardEntry, entries: CardEntry[], categories: Category[]) {
  if (entry.categoryId || entry.amountCents <= 0 || (entry.kind && entry.kind !== "purchase")) return null;
  const matches = entries.filter((candidate) =>
    candidate.id !== entry.id &&
    candidate.categoryId &&
    candidate.amountCents > 0 &&
    (candidate.kind ?? "purchase") === "purchase" &&
    merchantKey(candidate.description) === merchantKey(entry.description) &&
    categories.some((category) => category.type === "expense" && category.id === candidate.categoryId &&
      (!candidate.subcategoryId || category.subcategories.some((sub) => sub.id === candidate.subcategoryId)))
  );
  if (!matches.length) return null;
  const counts = new Map<string, { count: number; categoryId: string; subcategoryId?: string }>();
  for (const match of matches) {
    const key = JSON.stringify([match.categoryId, match.subcategoryId ?? ""]);
    const prior = counts.get(key);
    counts.set(key, { count: (prior?.count ?? 0) + 1, categoryId: match.categoryId!, subcategoryId: match.subcategoryId });
  }
  const ranked = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  if (ranked.length > 1 && ranked[0].count === ranked[1].count) return null;
  return ranked[0];
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      if (quoted && source[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (c === "," && !quoted) { row.push(field); field = ""; }
    else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  if (quoted) throw new Error("CSV com aspas não fechadas.");
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

function parseAmount(raw: string): number {
  const cleaned = raw.trim().replace(/\s/g, "").replace(/^R\$/, "");
  const normalized = cleaned.replace(/\./g, "").replace(",", ".");
  if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error("Valor inválido: " + raw);
  const cents = Math.round(Number(normalized) * 100);
  if (!Number.isSafeInteger(cents)) throw new Error("Valor fora do limite.");
  return cents;
}

export function parseNubankCsv(text: string): Draft[] {
  const rows = parseCsv(text);
  const header = rows.shift()?.map((cell) => cell.trim().toLowerCase());
  if (!header) throw new Error("Arquivo vazio.");
  const dateIndex = header.indexOf("date"), titleIndex = header.indexOf("title"), amountIndex = header.indexOf("amount");
  if (dateIndex < 0 || titleIndex < 0 || amountIndex < 0) throw new Error("Este CSV não possui as colunas date, title e amount do Nubank.");
  const occurrences = new Map<string, number>();
  return rows.map((row, index) => {
    const date = (row[dateIndex] ?? "").trim();
    const description = (row[titleIndex] ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date + "T12:00:00Z").toISOString().slice(0, 10) !== date) throw new Error("Data inválida na linha " + (index + 2));
    if (!description) throw new Error("Descrição vazia na linha " + (index + 2));
    const amountCents = parseAmount(row[amountIndex] ?? "");
    const signature = JSON.stringify([date, description, amountCents]);
    const occurrence = (occurrences.get(signature) ?? 0) + 1;
    occurrences.set(signature, occurrence);
    return { card: "Nubank Crédito" as const, date, description, amountCents, importKey: "nubank-csv:" + signature + ":" + occurrence };
  });
}

/** Antecipação de parcelas de uma compra parcelada lançada à mão: move as últimas para a fatura escolhida. */
function AnticipatePanel({ entry, entries, onChange }: { entry: CardEntry; entries: CardEntry[]; onChange: (entries: CardEntry[]) => void }) {
  const list = manualInstallments(entries, entry);
  const invoices = Array.from(new Set(list.map((item) => item.entry.date))).sort();
  const today = new Date().toISOString().slice(0, 10);
  const choices = invoices.filter((date) => anticipable(list, date).length > 0);
  const [invoice, setInvoice] = useState(() => choices.find((date) => date >= today) ?? choices[0] ?? "");
  const available = invoice ? anticipable(list, invoice) : [];
  const [count, setCount] = useState(1);
  const [notice, setNotice] = useState("");
  if (!list.length) return null;
  const safeCount = Math.min(Math.max(1, count), Math.max(1, available.length));
  const preview = invoice && available.length ? anticipateInstallments(entries, list, invoice, safeCount) : entries;
  const previewList = manualInstallments(preview, entry);
  const byInvoice = Array.from(previewList.reduce((map, item) => { const row = map.get(item.entry.date) ?? { count: 0, cents: 0 }; row.count += 1; row.cents += item.entry.amountCents; map.set(item.entry.date, row); return map; }, new Map<string, { count: number; cents: number }>())).sort((a, b) => a[0].localeCompare(b[0]));
  const moved = list.some((item) => item.entry.date !== originalDate(list, item));
  const show = (date: string) => date.split("-").reverse().join("/");
  return <details onClick={(event) => event.stopPropagation()} className="group rounded-xl border border-white/80 bg-white/45 p-3">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
      <span>Antecipar parcelas{moved ? <span className="ml-2 text-xs font-normal text-subtle">· parcelas antecipadas</span> : null}</span>
      <span aria-hidden="true" className="text-xs text-subtle transition group-open:rotate-180">⌄</span>
    </summary>
    <div className="mt-3 space-y-3">
    <div>
      <p className="text-xs text-muted">Compra em {list.length} parcelas. Antecipou no banco? Escolha quantas e em qual fatura elas entraram: as últimas parcelas mudam para essa fatura, como o banco faz.</p>
    </div>
    {choices.length === 0
      ? <p className="text-xs text-subtle">Todas as parcelas já estão na mesma fatura.</p>
      : <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-muted">Fatura que recebeu as parcelas
            <select value={invoice} onChange={(e) => { setInvoice(e.target.value); setCount(1); setNotice(""); }} className="mt-1 block rounded-xl border border-line bg-white px-3 py-2 text-sm">{choices.map((date) => <option key={date} value={date}>{show(date)}</option>)}</select>
          </label>
          <label className="text-xs font-medium text-muted">Quantas parcelas
            <select value={safeCount} onChange={(e) => { setCount(Number(e.target.value)); setNotice(""); }} className="mt-1 block rounded-xl border border-line bg-white px-3 py-2 text-sm">{available.map((_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select>
          </label>
          <button type="button" onClick={() => { onChange(preview); setNotice(safeCount + (safeCount === 1 ? " parcela antecipada" : " parcelas antecipadas") + " para a fatura de " + show(invoice) + "."); }} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Antecipar</button>
        </div>}
    {choices.length > 0 && <div className="text-xs text-muted">
      <p className="mb-1 font-medium text-subtle">Como as faturas ficam:</p>
      <ul className="space-y-0.5 tabular-nums">{byInvoice.map(([date, row]) => <li key={date}>{show(date)} · {row.count} {row.count === 1 ? "parcela" : "parcelas"} · {formatCents(row.cents)}</li>)}</ul>
    </div>}
    {notice && <p role="status" className="text-xs font-medium text-emerald-700">{notice}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[11px] text-subtle">Ao importar a fatura, concilie as parcelas em Conciliação. O valor final é o do banco, então um desconto da antecipação entra por lá.</p>
      {moved && <button type="button" onClick={() => { onChange(restoreInstallments(entries, list)); setNotice("Parcelas de volta às faturas originais."); }} className="rounded-full border border-line bg-white/80 px-3 py-1.5 text-xs font-medium text-muted">Voltar às datas originais</button>}
    </div>
    </div>
  </details>;
}

export default function CardsManager({ entries, onChange, onUndoableChange, categories, onCategoriesChange, descriptionRules = [], importOnly = false, driveFile, focusIds, focusNotice }: { focusIds?: string[]; focusNotice?: ReactNode;  entries: CardEntry[]; onChange: (entries: CardEntry[]) => void; onUndoableChange?: (entries: CardEntry[], message: string) => void; categories: Category[]; onCategoriesChange?: (categories: Category[]) => void; descriptionRules?: DescriptionRule[]; importOnly?: boolean; driveFile?: File | null }) {
  const [openedCard, setOpenedCard] = useState<CardEntry["card"] | null>(null);
  const [openedInvoice, setOpenedInvoice] = useState<string | null>(null);
  const [showManualPurchase, setShowManualPurchase] = useState(false);
  const [manualCard, setManualCard] = useState<CardEntry["card"]>("Nubank Crédito");
  const [manualDate, setManualDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [manualDescription, setManualDescription] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualInstallments, setManualInstallments] = useState(1);
  const [manualInvoiceOffset, setManualInvoiceOffset] = useState<1 | 2>(1);
  const [manualError, setManualError] = useState("");
  const [manualSuccess, setManualSuccess] = useState("");
  function addManualPurchase() {
    setManualError(""); setManualSuccess("");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(manualDate) || new Date(manualDate + "T12:00:00Z").toISOString().slice(0, 10) !== manualDate) {
      setManualError("Informe uma data válida."); return;
    }
    if (!manualDescription.trim()) { setManualError("Informe a descrição da compra."); return; }
    let total: number;
    try { total = parseAmount(manualAmount); }
    catch { setManualError("Informe um valor válido, como 700,00."); return; }
    if (total <= 0) { setManualError("O valor precisa ser maior que zero."); return; }
    if (!Number.isInteger(manualInstallments) || manualInstallments < 1 || manualInstallments > 48) {
      setManualError("Escolha entre 1 e 48 parcelas."); return;
    }
    const [year, month] = manualDate.split("-").map(Number);
    const groupId = crypto.randomUUID();
    const base = Math.floor(total / manualInstallments);
    const remainder = total % manualInstallments;
    const created: CardEntry[] = Array.from({ length: manualInstallments }, (_, index) => ({
      id: crypto.randomUUID(), card: manualCard,
      date: new Date(Date.UTC(year, month + manualInvoiceOffset - 1 + index, manualCard === "Inter Crédito" ? 7 : 8)).toISOString().slice(0, 10),
      description: manualDescription.trim() + (manualInstallments > 1 ? " - Parcela " + (index + 1) + "/" + manualInstallments : ""),
      amountCents: base + (index < remainder ? 1 : 0),
      importKey: "manual-card:" + groupId + ":" + (index + 1),
      kind: "purchase" as const,
    }));
    onChange([...entries, ...created]);
    setManualSuccess(manualInstallments === 1 ? "Compra registrada." : manualInstallments + " parcelas registradas.");
    setManualDescription(""); setManualAmount(""); setManualInstallments(1);
    setShowManualPurchase(false);
  }
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [cardFilter, setCardFilter] = useState("Todos");
  const [monthFilter, setMonthFilter] = useState("Todos");
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  const [bulkCategoryId, setBulkCategoryId] = useState("");
  const [bulkSubcategoryId, setBulkSubcategoryId] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkNotice, setBulkNotice] = useState("");
  const [treatmentFilter, setTreatmentFilter] = useState<"all" | "treated" | "untreated">("all");
  const [cardSearch, setCardSearch] = useState("");
  const expenseCategories = sortCategories(categories.filter((category) => category.type === "expense"));
  const hasCompleteClassification = (entry: CardEntry) => {
    const category = expenseCategories.find(item => item.id === entry.categoryId);
    return Boolean(category && category.subcategories.some(subcategory => subcategory.id === entry.subcategoryId));
  };
  const creditIsTreated = (entry: CardEntry) =>
    entry.creditNature === "cashback" ||
    entry.creditNature === "adjustment" ||
    (entry.creditNature === "refund" && hasCompleteClassification(entry));
  const entryIsTreated = (entry: CardEntry) => {
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    return kind === "payment" || (entry.reviewed === true && (kind === "credit" ? creditIsTreated(entry) : hasCompleteClassification(entry)));
  };
  const entryIsComplete = (entry: CardEntry) => {
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    return kind === "credit" ? creditIsTreated(entry) : hasCompleteClassification(entry);
  };
  const months = Array.from(new Set(entries.map((entry) => entry.date.slice(0, 7)))).sort().reverse();
  type CardSortColumn = "status" | "date" | "description" | "category" | "card" | "amount";
  const [cardSort, setCardSort] = useState<CardSortColumn>("date");
  const [cardSortDirection, setCardSortDirection] = useState<"asc" | "desc">("desc");
  function changeCardSort(column: CardSortColumn) {
    if (cardSort === column) setCardSortDirection(direction => direction === "asc" ? "desc" : "asc");
    else { setCardSort(column); setCardSortDirection(column === "date" || column === "amount" ? "desc" : "asc"); }
  }
  const cardSortValue = (entry: CardEntry, column: CardSortColumn): string | number => {
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    const category = expenseCategories.find(item => item.id === entry.categoryId);
    switch (column) {
      case "status": return kind === "payment" ? "Pagamento" : entryIsTreated(entry) ? "Conferido" : entryIsComplete(entry) ? "Conferir" : "Sem categoria";
      case "date": return entry.date;
      case "description": return entry.description;
      case "category": return category?.name ?? "";
      case "card": return entry.card;
      case "amount": return entry.amountCents;
    }
  };
  // A busca filtra numa prioridade mais baixa e a lista mostra 100 por vez.
  const deferredCardSearch = useDeferredValue(cardSearch);
  const filtered = entries.filter((entry) => {
    if (focusIds && !focusIds.includes(entry.id)) return false;
    if (cardFilter !== "Todos" && entry.card !== cardFilter) return false;
    if (monthFilter !== "Todos" && !entry.date.startsWith(monthFilter)) return false;
    if (deferredCardSearch.trim()) {
      // Busca por descrição, categoria, subcategoria, quem pagou, data (DD/MM) ou valor (ex.: 39,99).
      const category = categories.find(item => item.id === entry.categoryId);
      const subcategory = category?.subcategories.find(item => item.id === entry.subcategoryId);
      const haystack = foldText([entry.description, category?.name, subcategory?.name, entry.paidFor, entry.date.split("-").reverse().join("/"), formatCents(Math.abs(entry.amountCents))].filter(Boolean).join(" "));
      if (!foldText(deferredCardSearch.trim()).split(/\s+/).every(word => haystack.includes(word))) return false;
    }
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    const treated = entryIsTreated(entry);
    return treatmentFilter === "all" || (treatmentFilter === "treated" ? treated : !treated);
  }).sort((a, b) => {
    const av = cardSortValue(a, cardSort), bv = cardSortValue(b, cardSort);
    const comparison = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), "pt-BR", { sensitivity: "base", numeric: true });
    return (cardSortDirection === "asc" ? comparison : -comparison) || b.date.localeCompare(a.date) || a.id.localeCompare(b.id);
  });
  const eligibleForBulk = (entry: CardEntry) => {
    const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
    return kind === "purchase" || (kind === "credit" && entry.creditNature === "refund");
  };
  const [cardsLimit, setCardsLimit] = useState({ key: "", count: 100 });
  const cardsKey = [focusIds?.join(","), cardFilter, monthFilter, treatmentFilter, deferredCardSearch, cardSort, cardSortDirection].join("|");
  const cardsShown = cardsLimit.key === cardsKey ? cardsLimit.count : 100;
  const visibleEligibleIds = filtered.filter(eligibleForBulk).map(entry => entry.id);
  const selectedEligible = entries.filter(entry => selectedEntryIds.includes(entry.id) && eligibleForBulk(entry));
  /** Ações em lote: com aviso "Desfazer" da casca do app quando disponível; senão, aviso local. */
  const commitBulk = (next: CardEntry[], message: string) => {
    if (onUndoableChange) { onUndoableChange(next, message); setBulkNotice(""); }
    else { onChange(next); setBulkNotice(message); }
  };
  function applyBulkCategory() {
    const category = expenseCategories.find(item => item.id === bulkCategoryId);
    if (!category || !category.subcategories.some(item => item.id === bulkSubcategoryId) || selectedEligible.length === 0) return;
    const ids = new Set(selectedEligible.map(entry => entry.id));
    commitBulk(entries.map(entry => ids.has(entry.id) ? {...entry,categoryId:bulkCategoryId,subcategoryId:bulkSubcategoryId,refundedPurchaseId:undefined,reviewed:true} : entry), selectedEligible.length + " lançamento(s) categorizado(s) e conferido(s).");
    setSelectedEntryIds([]);
    setBulkOpen(false);
    setBulkCategoryId("");
    setBulkSubcategoryId("");
  }
  function updateEntry(id: string, changes: Partial<CardEntry>) { onChange(entries.map((entry) => entry.id === id ? { ...entry, ...changes } : entry)); }
  const [preview, setPreview] = useState<Draft[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const existing = new Set(entries.map((entry) => entry.importKey));
  const newEntries = preview.filter((entry) => !existing.has(entry.importKey));
  async function loadFile(file?: File) {
    setError(""); setMessage(""); setPreview([]); setFileName("");
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error("O CSV excede 3 MB.");
      const parsed = parseNubankCsv(await file.text());
      if (!parsed.length) throw new Error("Nenhuma movimentação encontrada.");
      setPreview(parsed); setFileName(file.name);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível ler o CSV."); }
  }
  useEffect(()=>{
    if(driveFile)void loadFile(driveFile);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[driveFile]);
  function confirmImport() {
    if (!newEntries.length) return;
    onChange([...entries, ...newEntries.map((entry) => classifyCardByDescription({ ...entry, id: crypto.randomUUID() },descriptionRules,categories))]);
    setMessage(newEntries.length + " movimentações importadas para Nubank Crédito.");
    setPreview([]); setFileName("");
  }
  if (importOnly) return <div className="space-y-5">      <section className="surface p-6">
        <h3 className="text-lg font-semibold text-ink">Importar fatura de cartão (CSV Nubank)</h3>
        <p className="mt-2 text-sm text-subtle">Alternativa com prévia: selecione uma fatura CSV do Nubank, confira as compras e só então confirme.</p>
        <label className="mt-5 inline-flex cursor-pointer rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">
          Selecionar CSV
          <input className="sr-only" type="file" accept=".csv,text/csv" onChange={(event) => { void loadFile(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
        {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
        {preview.length > 0 && <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-medium text-ink">Prévia: {fileName}</p><p className="text-sm text-subtle">{preview.length} registros · {newEntries.length} novos · {preview.length - newEntries.length} já importados</p></div>
            <button type="button" disabled={!newEntries.length} onClick={confirmImport} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-40">Confirmar {newEntries.length} lançamentos</button>
          </div>
          <div className="mt-4 max-h-96 overflow-auto rounded-2xl border border-line">
            <table className="w-full min-w-[540px] text-left text-sm"><thead className="sticky top-0 bg-[#F4F7FA] text-muted"><tr><th className="p-3">Data</th><th className="p-3">Descrição</th><th className="p-3 text-right">Valor</th><th className="p-3">Situação</th></tr></thead><tbody>
              {preview.map((entry) => <tr key={entry.importKey} className="border-t border-line"><td className="whitespace-nowrap p-3">{entry.date.split("-").reverse().join("/")}</td><td className="p-3">{entry.description}</td><td className={`whitespace-nowrap p-3 text-right ${entry.amountCents < 0 ? "text-emerald-700" : "text-expense"}`}>{entry.amountCents < 0 ? "−" : ""}{formatCents(Math.abs(entry.amountCents))}</td><td className="p-3 text-xs">{existing.has(entry.importKey) ? "Já importado" : "Novo"}</td></tr>)}
            </tbody></table>
          </div>
          <p className="mt-3 text-xs text-subtle">Valores negativos são preservados como créditos. Revise estornos e pagamentos: esta etapa não classifica despesas nem altera o saldo das contas.</p>
        </>}
      </section>
</div>;
  return (
    <div className="space-y-5">
      {openedCard ? (
        <section className="surface p-6">
          <button type="button" onClick={() => { if (openedInvoice) setOpenedInvoice(null); else setOpenedCard(null); }} className="mb-5 rounded-full border border-white/90 bg-white/70 px-4 py-2 text-sm font-medium text-muted backdrop-blur-xl hover:bg-white">← {openedInvoice ? "Voltar às faturas" : "Voltar aos cartões"}</button>
          <h3 className="text-xl font-semibold text-ink">{openedCard}</h3>
          {!openedInvoice ? (
            <>
              <p className="mt-2 text-sm text-subtle">Selecione uma fatura para consultar as compras e os demais lançamentos.</p>
              <div className="mt-5 space-y-3">
                {Array.from(new Set(entries.filter((entry) => entry.card === openedCard).map((entry) => entry.date.slice(0, 7)))).sort().reverse().map((month) => {
                  const invoiceEntries = entries.filter((entry) => entry.card === openedCard && entry.date.startsWith(month));
                  const purchases = invoiceEntries.filter((entry) => (entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase")) === "purchase");
                  const credits = invoiceEntries.filter((entry) => (entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase")) === "credit");
                  const purchaseTotal = purchases.reduce((sum, entry) => sum + Math.abs(entry.amountCents), 0);
                  const creditTotal = credits.reduce((sum, entry) => sum + Math.abs(entry.amountCents), 0);
                  const label = new Date(month + "-01T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
                  return <button type="button" key={month} onClick={() => setOpenedInvoice(month)} className="flex w-full items-center justify-between gap-4 rounded-2xl border border-white/90 bg-white/65 px-5 py-4 text-left shadow-sm backdrop-blur-xl transition hover:-translate-y-0.5 hover:bg-white/85">
                    <span><span className="block font-semibold capitalize text-ink">{label}</span><span className="mt-1 block text-xs text-subtle">{purchases.length} compras · {credits.length} créditos/estornos</span></span>
                    <span className="text-right"><span className="block font-semibold text-expense">{formatCents(purchaseTotal - creditTotal)}</span><span className="text-xs text-subtle">Compras − créditos ›</span></span>
                  </button>;
                })}
                {!entries.some((entry) => entry.card === openedCard) && <p className="rounded-2xl bg-white/65 p-5 text-sm text-subtle">Nenhuma fatura com lançamentos cadastrados.</p>}
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm capitalize text-subtle">Fatura de {new Date(openedInvoice + "-01T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })}</p>
              {(() => {
                const invoiceEntries = entries.filter((entry) => entry.card === openedCard && entry.date.startsWith(openedInvoice)).sort((a, b) => b.date.localeCompare(a.date));
                const purchases = invoiceEntries.filter((entry) => (entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase")) === "purchase");
                const credits = invoiceEntries.filter((entry) => (entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase")) === "credit");
                const payments = invoiceEntries.filter((entry) => entry.kind === "payment");
                const total = purchases.reduce((sum, entry) => sum + Math.abs(entry.amountCents), 0) - credits.reduce((sum, entry) => sum + Math.abs(entry.amountCents), 0);
                return <>
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-2xl border border-rose-100 bg-rose-50/65 p-4 backdrop-blur-xl"><p className="text-xs text-subtle">Compras</p><p className="mt-2 font-semibold text-expense">{formatCents(purchases.reduce((sum, entry) => sum + Math.abs(entry.amountCents), 0))}</p></div>
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/65 p-4 backdrop-blur-xl"><p className="text-xs text-subtle">Créditos / estornos</p><p className="mt-2 font-semibold text-emerald-700">{formatCents(credits.reduce((sum, entry) => sum + Math.abs(entry.amountCents), 0))}</p></div>
                    <div className="rounded-2xl border border-sky-100 bg-sky-50/65 p-4 backdrop-blur-xl"><p className="text-xs text-subtle">Total após créditos</p><p className="mt-2 font-semibold text-ink">{formatCents(total)}</p></div>
                  </div>
                  <div className="mt-5 space-y-3">
                    {invoiceEntries.map((entry) => {
                      const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
                      const category = categories.find((item) => item.id === entry.categoryId);
                      const subcategory = category?.subcategories.find((item) => item.id === entry.subcategoryId);
                      return <div key={entry.id} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-white/90 bg-white/70 p-4 backdrop-blur-xl">
                        <div><p className="font-medium text-ink">{entry.description}</p><p className="mt-1 text-xs text-subtle">{entry.date.split("-").reverse().join("/")} · {kind === "purchase" ? "Compra" : kind === "payment" ? "Pagamento da fatura" : "Crédito / estorno"}{category ? " · " + category.name : ""}{subcategory ? " → " + subcategory.name : ""}</p></div>
                        <p className={`font-semibold ${kind === "purchase" ? "text-expense" : "text-emerald-700"}`}>{kind === "purchase" ? "" : "−"}{formatCents(Math.abs(entry.amountCents))}</p>
                      </div>;
                    })}
                    {!invoiceEntries.length && <p className="text-sm text-subtle">Nenhum lançamento nesta fatura.</p>}
                  </div>
                  {payments.length > 0 && <p className="mt-4 text-xs text-subtle">Pagamentos identificados são exibidos para consulta, mas não reduzem o total de compras desta fatura.</p>}
                </>;
              })()}
            </>
          )}
          <p className="mt-5 text-xs text-subtle">Agrupamento provisório pelo mês da data registrada. O ciclo de fechamento e vencimento será configurado depois; valores não representam necessariamente a fatura oficial do banco.</p>
        </section>
      ) : <div className="grid gap-4 sm:grid-cols-2">
        {(["Nubank Crédito", "Inter Crédito"] as const).map((card) => {
          const cardEntries = entries.filter((entry) => entry.card === card);
          const violet = card === "Nubank Crédito";
          return <button type="button" key={card} onClick={() => { setOpenedCard(card); setOpenedInvoice(null); }} className="surface group p-6 text-left transition hover:shadow-[0_10px_30px_rgba(28,42,66,0.10)]">
            <p className="flex items-center gap-2.5 text-sm font-semibold text-ink"><span aria-hidden="true" className={`h-6 w-9 rounded-[6px] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] ${violet ? "bg-[#820AD1]" : "bg-[#FF7A00]"}`} />{card}<span className="ml-auto text-subtle transition group-hover:translate-x-0.5">›</span></p>
            <p className="mt-4 text-[26px] font-bold tracking-tight text-ink tabular-nums">{cardEntries.length} <span className="text-base font-medium text-muted">movimentações</span></p>
            <p className="mt-1 text-xs text-subtle">Consultar faturas</p>
          </button>;
        })}
      </div>}
      <div className="flex justify-end"><button type="button" aria-expanded={showManualPurchase} onClick={() => {setShowManualPurchase(current => !current);setManualError("");setManualSuccess("");}} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">{showManualPurchase ? "Fechar novo lançamento" : "+ Novo lançamento"}</button></div>
      {showManualPurchase && <section className="surface p-6">
        <h3 className="text-lg font-semibold text-ink">Registrar compra no cartão</h3>
        <p className="mt-2 text-sm text-subtle">À vista ou parcelada. Cada parcela aparece no mês de sua fatura, sem alterar o saldo bancário.</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-muted">Cartão<select value={manualCard} onChange={(e) => setManualCard(e.target.value as CardEntry["card"])} className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-3 text-sm"><option>Nubank Crédito</option><option>Inter Crédito</option></select></label>
          <label className="text-xs font-medium text-muted">Data da compra<input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-3 text-sm" /></label>
          <label className="text-xs font-medium text-muted">Descrição<input value={manualDescription} onChange={(e) => setManualDescription(e.target.value)} placeholder="Ex.: Mercado" className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-3 text-sm" /></label>
          <label className="text-xs font-medium text-muted">Valor total (R$)<input value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} inputMode="decimal" placeholder="700,00" className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-3 text-sm" /></label>
          <label className="text-xs font-medium text-muted">Parcelas (1 a 48)<input type="number" min={1} max={48} step={1} value={manualInstallments} onChange={(e) => setManualInstallments(Number(e.target.value))} className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-3 text-sm" /></label>
        </div>
        <div className="mt-4 space-y-2">
          <p className="text-xs font-medium text-muted">Primeira fatura</p>
          <div className="flex flex-wrap justify-center gap-3">
            {([1, 2] as const).map((offset) => {
              const [year, month] = manualDate.split("-").map(Number);
              const valid = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12;
              const invoiceDate = valid ? new Date(Date.UTC(year, month + offset - 1, 1)) : null;
              const label = invoiceDate ? String(invoiceDate.getUTCMonth() + 1).padStart(2, "0") + "/" + invoiceDate.getUTCFullYear() : offset === 1 ? "Próxima fatura" : "Fatura posterior";
              return <button key={offset} type="button" aria-pressed={manualInvoiceOffset === offset} onClick={() => setManualInvoiceOffset(offset)}
                className={`min-h-12 w-44 rounded-full border px-4 py-3 text-sm font-semibold backdrop-blur-xl ${manualInvoiceOffset === offset ? "border-sky-400/80 bg-sky-200/75 text-sky-950 shadow-md" : "border-white/80 bg-white/60 text-muted"}`}>{label}{manualInvoiceOffset === offset ? " ✓" : ""}</button>;
            })}
          </div>
        </div>
        <p className="mt-3 text-xs text-subtle">A primeira fatura é sugerida para o mês seguinte à compra, com opção de adiar um mês. Vencimento: Nubank dia 08 e Inter dia 07. Confirme com a fatura oficial; a regra de corte é aproximada.</p>
        {manualError && <p role="alert" className="mt-3 text-sm text-rose-700">{manualError}</p>}
        {manualSuccess && <p role="status" className="mt-3 text-sm text-emerald-700">{manualSuccess}</p>}
        <button type="button" onClick={addManualPurchase} className="mt-4 rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">Registrar compra</button>
      </section>}
      {importOnly && <>
      <section className="surface p-6">
        <h3 className="text-lg font-semibold text-ink">Importar fatura de cartão (CSV Nubank)</h3>
        <p className="mt-2 text-sm text-subtle">Alternativa com prévia: selecione uma fatura CSV do Nubank, confira as compras e só então confirme.</p>
        <label className="mt-5 inline-flex cursor-pointer rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">
          Selecionar CSV
          <input className="sr-only" type="file" accept=".csv,text/csv" onChange={(event) => { void loadFile(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
        {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
        {preview.length > 0 && <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-medium text-ink">Prévia: {fileName}</p><p className="text-sm text-subtle">{preview.length} registros · {newEntries.length} novos · {preview.length - newEntries.length} já importados</p></div>
            <button type="button" disabled={!newEntries.length} onClick={confirmImport} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-40">Confirmar {newEntries.length} lançamentos</button>
          </div>
          <div className="mt-4 max-h-96 overflow-auto rounded-2xl border border-line">
            <table className="w-full min-w-[540px] text-left text-sm"><thead className="sticky top-0 bg-[#F4F7FA] text-muted"><tr><th className="p-3">Data</th><th className="p-3">Descrição</th><th className="p-3 text-right">Valor</th><th className="p-3">Situação</th></tr></thead><tbody>
              {preview.map((entry) => <tr key={entry.importKey} className="border-t border-line"><td className="whitespace-nowrap p-3">{entry.date.split("-").reverse().join("/")}</td><td className="p-3">{entry.description}</td><td className={`whitespace-nowrap p-3 text-right ${entry.amountCents < 0 ? "text-emerald-700" : "text-expense"}`}>{entry.amountCents < 0 ? "−" : ""}{formatCents(Math.abs(entry.amountCents))}</td><td className="p-3 text-xs">{existing.has(entry.importKey) ? "Já importado" : "Novo"}</td></tr>)}
            </tbody></table>
          </div>
          <p className="mt-3 text-xs text-subtle">Valores negativos são preservados como créditos. Revise estornos e pagamentos: esta etapa não classifica despesas nem altera o saldo das contas.</p>
        </>}
      </section>
      </>}
      {entries.length > 0 && <section className="surface p-6">
        <h3 className="text-lg font-semibold text-ink">Movimentações dos cartões</h3>
        {focusNotice}
        <p className="mt-2 text-sm text-subtle">Consulte as movimentações e suas classificações. Clique em um lançamento para editar tipo, categoria e subcategoria. Pagamentos e estornos não recebem sugestões. As alterações são salvas automaticamente.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <label className="text-xs text-muted">Cartão<select aria-label="Filtrar cartão" className="mt-1 block rounded-xl border border-line bg-white px-3 py-2 text-sm" value={cardFilter} onChange={(e) => setCardFilter(e.target.value)}><option>Todos</option><option>Nubank Crédito</option><option>Inter Crédito</option></select></label>
          <label className="text-xs text-muted">Mês<select aria-label="Filtrar mês" className="mt-1 block rounded-xl border border-line bg-white px-3 py-2 text-sm" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}><option>Todos</option>{months.map((month) => <option key={month} value={month}>{month.slice(5)}/{month.slice(0, 4)}</option>)}</select></label>
          <label className="min-w-[220px] flex-1 text-xs text-muted">Pesquisar<input type="search" aria-label="Pesquisar movimentações do cartão" value={cardSearch} onChange={(e) => setCardSearch(e.target.value)} placeholder="Descrição, categoria, data ou valor" className="mt-1 block w-full rounded-full border border-line bg-white px-4 py-2 text-sm outline-none" /></label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar lançamentos por tratamento">
          {([["all", "Todos"], ["untreated", "A conferir"], ["treated", "Conferidos"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={treatmentFilter === value} onClick={() => setTreatmentFilter(value)} className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${treatmentFilter === value ? "border-[#A7BBD6] bg-white/90 text-ink shadow-sm" : "border-white/80 bg-white/45 text-subtle hover:bg-white/70"}`}>{label}</button>
          ))}
        </div>
        <div className="sticky top-0 z-50 mt-4 rounded-2xl border border-white/85 bg-[#F4F7FC]/95 p-3 shadow-[0_8px_28px_rgba(55,75,110,0.12)] backdrop-blur-2xl">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-muted"><input type="checkbox" checked={visibleEligibleIds.length > 0 && visibleEligibleIds.every(id=>selectedEntryIds.includes(id))} onChange={event=>setSelectedEntryIds(current=>event.target.checked?Array.from(new Set([...current,...visibleEligibleIds])):current.filter(id=>!visibleEligibleIds.includes(id)))} /> Selecionar elegíveis visíveis</label>
          {selectedEligible.length > 0 && <span className="text-sm text-muted">{selectedEligible.length} selecionado(s)</span>}{selectedEligible.length > 1 && <><button type="button" onClick={()=>{setBulkOpen(value=>!value);setBulkNotice("");}} className="rounded-full border border-[#A7BBD6] bg-white/85 px-3 py-2 text-sm font-semibold text-ink">Categorizar em lote</button><button type="button" disabled={!selectedEligible.some(entry => !entry.reviewed && entryIsComplete(entry))} onClick={()=>{const ids=new Set(selectedEligible.filter(entry=>!entry.reviewed&&entryIsComplete(entry)).map(entry=>entry.id));commitBulk(entries.map(entry=>ids.has(entry.id)?{...entry,reviewed:true}:entry),ids.size+" lançamento(s) conferido(s)."+(selectedEligible.length-ids.size>0?" Os sem categoria ficaram de fora.":""));setSelectedEntryIds([]);}} className="rounded-full bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Conferir selecionados</button><button type="button" disabled={!selectedEligible.some(entry => entry.reviewed)} onClick={()=>{const ids=new Set(selectedEligible.filter(entry=>entry.reviewed).map(entry=>entry.id));commitBulk(entries.map(entry=>ids.has(entry.id)?{...entry,reviewed:false}:entry),ids.size+" lançamento(s) reaberto(s).");setSelectedEntryIds([]);}} className="rounded-full border border-line bg-white/85 px-3 py-2 text-sm font-semibold text-muted disabled:opacity-40">Reabrir</button><button type="button" onClick={()=>{setSelectedEntryIds([]);setBulkOpen(false);}} className="rounded-full px-3 py-2 text-sm text-muted">Limpar seleção</button></>}
        </div>
        {bulkOpen && selectedEligible.length > 1 && <div className="relative mt-3 max-h-[65vh] space-y-3 overflow-y-auto rounded-2xl border border-white/90 bg-white/80 p-4 shadow-sm">
          <p className="text-sm font-semibold text-ink">Categorizar {selectedEligible.length} lançamento(s) em lote</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <GlassSelect label="Categoria" value={bulkCategoryId} options={[{value:"",label:"Selecionar categoria"},...expenseCategories.map(category=>({value:category.id,label:category.name}))]} onChange={value=>{setBulkCategoryId(value);setBulkSubcategoryId("");}} />
            <GlassSelect label="Subcategoria" disabled={!bulkCategoryId} value={bulkSubcategoryId} options={[{value:"",label:"Selecionar subcategoria"},...(expenseCategories.find(category=>category.id===bulkCategoryId)?.subcategories??[]).map(item=>({value:item.id,label:item.name}))]} onChange={setBulkSubcategoryId}/>
          </div>
          <p className="text-xs text-muted">Aplica a mesma categoria e subcategoria às compras e estornos de compra selecionados. Pagamentos, cashbacks e ajustes não serão alterados.</p>
          <div className="flex justify-end gap-2"><button type="button" onClick={()=>setBulkOpen(false)} className="rounded-full bg-white/70 px-4 py-2 text-sm">Cancelar</button><button type="button" disabled={!bulkSubcategoryId} onClick={applyBulkCategory} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Aplicar classificação</button></div>
        </div>}
        {bulkNotice && <p role="status" className="mt-2 text-sm text-emerald-700">{bulkNotice}</p>}
        </div>
        <div className="mt-5 space-y-2">
          <div className="sticky top-0 z-30 hidden grid-cols-[120px_100px_minmax(240px,2fr)_minmax(170px,1.2fr)_130px_130px] gap-3 rounded-xl border border-white/80 bg-[#F1F3F8]/95 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-subtle shadow-sm backdrop-blur-2xl lg:grid">
            {([["status", "Situação"], ["date", "Data"], ["description", "Descrição"], ["category", "Categoria"], ["card", "Cartão"], ["amount", "Valor"]] as const).map(([column, label]) => (
              <button key={column} type="button" onClick={() => changeCardSort(column)} aria-label={`Ordenar por ${label}`} aria-pressed={cardSort === column} className={`flex items-center gap-1 text-left transition-colors hover:text-ink focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 ${column === "amount" ? "justify-end text-right" : ""} ${cardSort === column ? "text-ink" : ""}`}>
                {label}<span aria-hidden="true">{cardSort === column ? (cardSortDirection === "asc" ? "↑" : "↓") : "↕"}</span>
              </button>
            ))}
          </div>
          {filtered.slice(0, cardsShown).map((entry) => {
            const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
            const category = expenseCategories.find(item => item.id === entry.categoryId);
            const subcategory = category?.subcategories.find(item => item.id === entry.subcategoryId);
            const suggestion = kind === "purchase" ? findSuggestion(entry, entries, categories) : null;
            const suggestedCategory = suggestion ? expenseCategories.find(item => item.id === suggestion.categoryId) : undefined;
            const suggestedSubcategory = suggestedCategory?.subcategories.find(item => item.id === suggestion?.subcategoryId);
            const editing = editingEntryId === entry.id;
            const credit = kind === "credit" || entry.amountCents < 0;
            const classified = entryIsTreated(entry);
            const toneRgb = kind === "payment" ? "88,102,122" : credit ? "26,127,86" : "186,70,82";
            const rowStyle = { background: kind === "payment" || classified ? "var(--row-done)" : `linear-gradient(90deg, rgba(${toneRgb},0.09), rgba(${toneRgb},0.035) 60%, var(--row-fade))`, borderColor: kind === "payment" || classified ? "var(--row-done-border)" : `rgba(${toneRgb},0.16)`, boxShadow: `inset 3px 0 0 rgba(${toneRgb},${kind === "payment" || classified ? 0.28 : 0.75})` };
            return <div key={entry.id} onClick={(event) => { if ((event.target as HTMLElement).closest("button, input, select, textarea, label, a, [role=combobox], [role=listbox]")) return; setEditingEntryId(current => current === entry.id ? null : entry.id); }} style={rowStyle} className={`relative cursor-pointer overflow-visible rounded-[16px] border py-3 pl-5 pr-4 transition-shadow hover:shadow-[0_6px_20px_rgba(28,42,66,0.08)] ${editing ? "z-40 ring-1 ring-[#A7BBD6]" : "z-0"}`}>
              {eligibleForBulk(entry) && <label className="mb-2 inline-flex cursor-pointer items-center gap-2 text-xs text-muted" onClick={event=>event.stopPropagation()}><input type="checkbox" checked={selectedEntryIds.includes(entry.id)} onChange={event=>{setBulkNotice("");setSelectedEntryIds(current=>event.target.checked?[...current.filter(id=>id!==entry.id),entry.id]:current.filter(id=>id!==entry.id));}} /> Selecionar</label>}
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-[120px_100px_minmax(240px,2fr)_minmax(170px,1.2fr)_130px_130px] lg:gap-3">
                {kind === "payment" ? <span className="inline-flex h-7 w-fit items-center whitespace-nowrap rounded-full bg-[rgba(28,42,66,0.06)] px-2.5 text-xs font-medium text-muted">Pagamento</span>
                  : <button type="button" disabled={!classified && !entryIsComplete(entry)} onClick={(event) => { event.stopPropagation(); updateEntry(entry.id, { reviewed: !classified }); }} title={classified ? "Reabrir" : entryIsComplete(entry) ? "Marcar como conferido" : "Classifique antes de conferir"}
                    className={`inline-flex h-7 w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs ${classified ? "bg-[rgba(28,42,66,0.06)] font-medium text-muted" : "bg-amber-100/80 font-semibold text-amber-800"} disabled:cursor-default`}>{!classified && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />}{classified ? "Conferido" : entryIsComplete(entry) ? "Conferir" : "Sem categoria"}</button>}
                <span className="text-xs text-muted lg:pt-1">{entry.date.split("-").reverse().join("/")}</span>
                <button type="button" aria-expanded={editing} aria-label={(editing ? "Fechar edição de " : "Editar ") + entry.description} onClick={() => setEditingEntryId(editing ? null : entry.id)} className="min-w-0 whitespace-normal break-words text-left text-sm font-medium leading-relaxed text-ink">{entry.description}</button>
                <span className="min-w-0 whitespace-normal break-words text-xs leading-relaxed text-muted lg:pt-1">{kind === "purchase" ? (category?.name ?? "Não classificada") + (subcategory ? " → " + subcategory.name : "") : kind === "credit" ? (entry.creditNature === "refund" ? "Estorno" + (category ? " · " + category.name + (subcategory ? " → " + subcategory.name : "") : "") : entry.creditNature === "cashback" ? "Cashback / recompensa" : entry.creditNature === "adjustment" ? "Ajuste de fatura" : "Crédito / estorno") : "Pagamento da fatura"}</span>
                <span className="text-xs text-muted lg:pt-1">{entry.card}</span>
                <button type="button" onClick={() => setEditingEntryId(editing ? null : entry.id)} className={`whitespace-nowrap text-left text-sm font-semibold lg:text-right ${credit ? "text-emerald-700" : "text-expense"}`}>{credit ? "−" : ""}{formatCents(Math.abs(entry.amountCents))} <span className="text-[#7A8BA4]">{editing ? "⌃" : "⌄"}</span></button>
              </div>
              {editing && <div className="mt-4 space-y-3 border-t border-white/65 pt-4">
                {suggestion && suggestedCategory && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/80 px-3 py-2">
                  <p className="text-xs text-[#395D7A]">Sugestão: <strong>{suggestedCategory.name}{suggestedSubcategory ? " → " + suggestedSubcategory.name : ""}</strong></p>
                  <button type="button" onClick={() => updateEntry(entry.id, { categoryId: suggestion.categoryId, subcategoryId: suggestion.subcategoryId })} className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-ink shadow-sm ring-1 ring-sky-200">Aplicar sugestão</button>
                </div>}
                {kind === "credit" && <div className="space-y-3 rounded-xl border border-white/80 bg-white/45 p-3">
                  <GlassSelect label="Natureza do crédito" value={entry.creditNature ?? ""} options={[{value:"",label:"Selecionar natureza"},{value:"refund",label:"Estorno de compra"},{value:"cashback",label:"Cashback / recompensa"},{value:"adjustment",label:"Ajuste de fatura"}]} onChange={value=>updateEntry(entry.id,{creditNature:value as CardEntry["creditNature"] || undefined,refundedPurchaseId:undefined,categoryId:undefined,subcategoryId:undefined})}/>
                  {entry.creditNature === "refund" && <>
                    <GlassSelect label="Vincular compra original (opcional)" value={entry.refundedPurchaseId ?? ""} options={[{value:"",label:"Selecionar compra ou classificar manualmente"},...entries.filter(candidate=>candidate.id!==entry.id && candidate.card===entry.card && (candidate.kind??(candidate.amountCents<0?"credit":"purchase"))==="purchase").map(candidate=>({value:candidate.id,label:candidate.date.split("-").reverse().join("/")+" · "+candidate.description+" · "+formatCents(candidate.amountCents)}))]} onChange={value=>{const purchase=entries.find(candidate=>candidate.id===value);updateEntry(entry.id,{refundedPurchaseId:value||undefined,categoryId:purchase?.categoryId,subcategoryId:purchase?.subcategoryId})}}/>
                    <p className="text-xs text-muted">Vincule a compra original para herdar sua classificação ou escolha a categoria e subcategoria abaixo. O crédito continua reduzindo a fatura.</p>
                  </>}
                  {entry.creditNature === "cashback" && <p className="text-xs text-muted">Benefício registrado separadamente, sem gerar entrada na conta bancária.</p>}
                  {entry.creditNature === "adjustment" && <p className="text-xs text-muted">Ajuste da operadora, sem criar receita ou despesa fictícia.</p>}
                </div>}
                <div className="grid gap-2 sm:grid-cols-3">
                  <GlassSelect label="Tipo" value={kind} options={[{value:"purchase",label:"Compra"},{value:"credit",label:"Crédito / estorno"},{value:"payment",label:"Pagamento da fatura"}]} onChange={value=>updateEntry(entry.id,{kind:value as CardEntry["kind"],categoryId:undefined,subcategoryId:undefined,creditNature:undefined,refundedPurchaseId:undefined})}/>
                  <GlassSelect label="Categoria" onCreate={onCategoriesChange ? (name) => { const existing=categories.find(item=>item.type==="expense" && item.name.trim().toLocaleLowerCase("pt-BR")===name.toLocaleLowerCase("pt-BR")); if(existing){updateEntry(entry.id,{categoryId:existing.id,subcategoryId:undefined});return;} const id="category-"+Date.now()+"-"+Math.random().toString(36).slice(2,7);onCategoriesChange([...categories,{id,name,type:"expense",subcategories:[]}]);updateEntry(entry.id,{categoryId:id,subcategoryId:undefined}); } : undefined} disabled={kind!=="purchase" && !(kind==="credit" && entry.creditNature==="refund")} value={entry.categoryId??""} options={[{value:"",label:"Não classificada"},...expenseCategories.map(item=>({value:item.id,label:item.name}))]} onChange={value=>updateEntry(entry.id,{categoryId:value||undefined,subcategoryId:undefined})}/>
                  <GlassSelect label="Subcategoria" createLabel="subcategoria" onCreate={onCategoriesChange ? (name) => { const target=expenseCategories.find(item=>item.id===entry.categoryId); if(!target){return;} const existing=target.subcategories.find(item=>item.name.trim().toLocaleLowerCase("pt-BR")===name.toLocaleLowerCase("pt-BR")); if(existing){updateEntry(entry.id,{subcategoryId:existing.id});return;} const id="subcategory-"+Date.now()+"-"+Math.random().toString(36).slice(2,7);onCategoriesChange(categories.map(item=>item.id===target.id?{...item,subcategories:[...item.subcategories,{id,name}]}:item));updateEntry(entry.id,{subcategoryId:id}); } : undefined} disabled={kind!=="purchase" && !(kind==="credit" && entry.creditNature==="refund")} value={entry.subcategoryId??""} options={[{value:"",label:"Não selecionada"},...(category ? category.subcategories.map(item=>({value:item.id,label:item.name})) : expenseCategories.flatMap(cat=>cat.subcategories.map(item=>({value:cat.id+"::"+item.id,label:item.name,detail:cat.name}))))]} onChange={value=>{if(value.includes("::")){const [catId,subId]=value.split("::");updateEntry(entry.id,{categoryId:catId,subcategoryId:subId})}else updateEntry(entry.id,{subcategoryId:value||undefined})}}/>
                </div>
                {kind === "purchase" && <AnticipatePanel key={entry.id} entry={entry} entries={entries} onChange={onChange} />}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {/* As alterações já são salvas ao mudar cada campo; aqui você só fecha, ou fecha e marca como conferido. */}
                  {kind !== "payment" && !entry.importKey.startsWith("manual-card:") && !entry.reviewed && !entryIsComplete(entry) && <span className="text-xs text-subtle">Classifique para poder conferir.</span>}
                  <button type="button" onClick={() => setEditingEntryId(null)} className="rounded-full border border-white/80 bg-white/65 px-4 py-2 text-xs font-semibold text-muted">Concluir</button>
                  {kind !== "payment" && !entry.importKey.startsWith("manual-card:") && !entry.reviewed && <button type="button" disabled={!entryIsComplete(entry)} onClick={() => { updateEntry(entry.id, { reviewed: true }); setEditingEntryId(null); }} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)] disabled:opacity-40">Concluir e conferir</button>}
                </div>
              </div>}
            </div>;
          })}
          {filtered.length > cardsShown && <div className="flex flex-col items-center gap-1 py-4"><button type="button" onClick={() => setCardsLimit({ key: cardsKey, count: cardsShown + 100 })} className="rounded-full border border-line bg-white/80 px-5 py-2.5 text-sm font-semibold text-ink">Mostrar mais 100</button><span className="text-xs text-subtle">Mostrando {cardsShown} de {filtered.length}</span></div>}
          {filtered.length === 0 && <p className="py-5 text-sm text-subtle">Nenhuma movimentação neste filtro.</p>}
        </div>
        <p className="mt-4 text-xs text-subtle">Os registros originais e seus identificadores de importação são preservados.</p>
      </section>}
    </div>
  );
}
