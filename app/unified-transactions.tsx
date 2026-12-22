"use client";
import { useMemo, useState, type ReactNode } from "react";
import { type Transaction, THIRD_PARTY_ACCOUNT_ID, THIRD_PARTY_LABEL, classificationOk } from "./transactions";
import type { Category } from "./categories-manager";
import { GlassSelect, type CardEntry } from "./cards-manager";
import { formatCents } from "./lib/money";
import { sortCategories } from "./lib/sort-categories";
import { foldText } from "./lib/text";
import { matchDescriptionRule, normalizeRuleText, type DescriptionRule } from "./description-rules";
import { installmentGroups } from "./lib/installments";
import PeopleEditor, { amountText, peopleError, peopleKey, peopleToShares, type PersonDraft } from "./people-editor";
import SplitEditor, { draftToSplits, splitError, splitsToDraft, type SplitDraft } from "./split-editor";
import { splitParts, type CategorySplit } from "./lib/splits";
import { findReceivables, personKey, splitPeople, type Receivable } from "./lib/receivables";

/**
 * Lista única de lançamentos do mês: contas (débito, Pix, transferências) e compras no cartão juntas,
 * com filtro por banco. Tudo se resolve aqui: classificar, conferir em lote, transferência entre contas ou com
 * terceiros, estorno ligado à compra, tipo do lançamento do cartão, antecipação de parcelas, ignorar e excluir.
 */

type Row = {
  key: string;
  kind: "conta" | "cartao";
  id: number | string;
  date: string;
  /** Data da compra no cartão, quando difere da data da fatura (`date`): é a que aparece na linha. */
  purchaseDate?: string;
  description: string;
  /** Texto original do banco (as regras por descrição comparam com ele). */
  rawDescription: string;
  bank: string;
  origin: string;
  /** Positivo entra, negativo sai. */
  signedCents: number;
  categoryId?: string;
  subcategoryId?: string;
  group: string;
  subcategory: string;
  /** Dividido em várias categorias: todas as partes, com o nome (vazio quando não é dividido). */
  parts: Array<{ name: string; category: string; cents: number }>;
  splits?: CategorySplit[];
  /** Devolução repartida entre gastos: cada parte já segue a categoria do gasto, não se divide aqui. */
  fixedParts?: boolean;
  status: "a-tratar" | "concluido" | "neutro";
  statusLabel: string;
  /** Já tem categoria (ou natureza do crédito) e só falta você conferir. */
  complete?: boolean;
  editable: boolean;
  /** Crédito no cartão ainda sem natureza ou já com uma: o editor rápido pergunta o que ele é. */
  cardCredit?: boolean;
  /** Fora dos totais do mês: transferência entre contas ou pagamento de fatura. */
  internal: boolean;
  /** Saída e entrada de conta vinculadas como transferência: abre só para desfazer o vínculo. */
  pairedTransfer?: boolean;
  /** Transferência com terceiros (dinheiro que não é seu): abre só para voltar a ser despesa ou receita. */
  thirdParty?: boolean;
  isIncome: boolean;
  isReimbursement: boolean;
  /** Despesa de conta que é repasse de uma receita. */
  isPassThrough?: boolean;
  /** Reembolso: a despesa que ele paga ("t:<id>" ou "c:<id>"). */
  reimbursesId?: string;
  /** Reembolso de gasto dividido: quem pagou. */
  reimbursesPerson?: string;
  /** Gasto por conta de alguém (fica a receber) e quanto dele a pessoa devolve. */
  paidFor?: string;
  receivableCents?: number;
  /** Fora de relatórios e totais por escolha sua (continua no extrato e na fatura). */
  ignored?: boolean;
};

const bankOfCard = (card: string) => card.replace(/\s+Cr[ée]dito$/i, "");
const shiftMonth = (month: string, delta: number) => {
  const [year, mm] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, mm - 1 + delta, 1));
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
};
const monthLabel = (month: string) => month.slice(5) + "/" + month.slice(0, 4);
/** Gasto que pode ficar a receber: despesa de conta (não repasse) ou compra no cartão. */
const receivableField = (row: Row) => !row.isIncome && !row.internal && !row.cardCredit && !(row.kind === "conta" && row.isPassThrough);
const dateLabel = (date: string) => date.slice(8, 10) + "/" + date.slice(5, 7);
/** Descrição sem números e pontuação: "UBER *TRIP 1234" e "UBER *TRIP 5678" contam como a mesma. */
const sameDescriptionKey = (text: string) => foldText(text).replace(/[^a-z]+/g, " ").trim();
/** Termo proposto para a regra: o texto do banco até o primeiro número (ids e parcelas mudam a cada vez). */
const suggestedTerm = (text: string) => { const head = text.split(/\d/)[0].replace(/[\s*\-./#:]+$/, "").trim(); return head.length >= 3 ? head : text.trim(); };

type Props = {
  transactions: Transaction[];
  cardEntries: CardEntry[];
  accounts: Array<{ id: number; name: string }>;
  categories: Category[];
  lockedTransactionIds: number[];
  focus?: { label: string; transactionIds: number[]; cardIds: string[]; from?: string } | null;
  onClearFocus?: () => void;
  onBackToReport?: () => void;
  onClassifyTransaction: (id: number, categoryId: string, subcategoryId: string, isReimbursement: boolean, reimbursesId?: string, splits?: CategorySplit[]) => void;
  onToggleLock: (id: number, locked: boolean) => void;
  /** `alsoIds`: outras parcelas da compra que recebem a mesma categoria e divisão. */
  onClassifyCard: (id: string, categoryId: string, subcategoryId: string, splits?: CategorySplit[], alsoIds?: string[]) => void;
  /** Cria uma categoria ou subcategoria digitada no editor (Enter num nome que não existe) e devolve o id. */
  onCreateCategory?: (name: string, type: "income" | "expense") => string;
  onCreateSubcategory?: (name: string, categoryId: string) => string;
  /** Regras por descrição: sugerem a categoria no editor. */
  descriptionRules?: DescriptionRule[];
  /** "Classificar sempre assim": cria (ou troca) a regra do termo e classifica os outros sem categoria que batem com ela. */
  onCreateRule?: (term: string, categoryId: string, subcategoryId: string, except: string) => void;
  onToggleCardReview: (id: string, reviewed: boolean) => void;
  /** Define o que é um crédito no cartão: pagamento da fatura, cashback ou ajuste. */
  onSetCardCredit?: (id: string, nature: "payment" | "cashback" | "adjustment" | "refund", purchaseId?: string) => void;
  /** Marca o gasto como por conta de alguém (a receber) e, se for só uma parte, quanto. Sem pessoa, deixa de ser a receber. */
  onSetReceivable?: (kind: "conta" | "cartao", id: number | string, people: Array<{ person: string; cents?: number }>) => void;
  onConfirmMany: (transactionIds: number[], cardIds: string[]) => void;
  /** Descrição exibida de um lançamento de conta (vazio volta ao texto do banco). */
  onRename?: (id: number, text: string) => void;
  /** Transforma em transferência para outra conta sua (vinculando ao lançamento correspondente, se houver) ou com terceiros. Devolve o erro, se houver. */
  onConvertToTransfer?: (id: number, destination: string, counterpartId: string) => string | null;
  /** Desfaz o vínculo de transferência entre duas contas: os dois voltam a ser entrada e saída a conferir. */
  onUnpairTransfer?: (id: number) => void;
  /** Troca o tipo do lançamento do cartão (compra, crédito ou pagamento da fatura). */
  onSetCardKind?: (id: string, kind: "purchase" | "credit" | "payment") => void;
  /** Painel de antecipação de parcelas (só aparece em compra parcelada lançada à mão). */
  renderAnticipate?: (id: string) => ReactNode;
  /** Abre o formulário de novo lançamento. */
  onNew?: () => void;
  /** Ações em lote (com Desfazer na casca do app). */
  onBulkReview?: (transactionIds: number[], cardIds: string[], reviewed: boolean) => void;
  onBulkClassify?: (transactionIds: number[], cardIds: string[], categoryId: string, subcategoryId: string, skipped: number) => void;
  onPairTransfer?: (ids: number[]) => void;
  onDelete?: (id: number) => void;
  /** Ignorar nos relatórios (ou voltar a contar), com Desfazer na casca do app. */
  onSetIgnored?: (transactionIds: number[], cardIds: string[], ignored: boolean) => void;
  /** Pendências que vêm da casca do app e entram no mesmo bloco das conferências. */
  importPending?: { count: number; onReview: () => void };
  transferSuggestions?: { count: number; list: ReactNode };
};

export default function UnifiedTransactions(props: Props) {
  const { transactions, cardEntries, accounts, categories, lockedTransactionIds, focus } = props;
  const sorted = useMemo(() => sortCategories(categories), [categories]);
  const subOk = (categoryId?: string, subcategoryId?: string) => Boolean(categoryId && subcategoryId && categories.some((c) => c.id === categoryId && c.subcategories.some((s) => s.id === subcategoryId)));

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const lockedSet = new Set(lockedTransactionIds);
    const partsOf = (item: Transaction | CardEntry) => {
      const parts = item.splits?.length ? splitParts(item) : [];
      return parts.length < 2 ? [] : parts.map((p) => { const c = categories.find((x) => x.id === p.categoryId); return { name: c?.subcategories.find((s) => s.id === p.subcategoryId)?.name ?? "Sem categoria", category: c?.name ?? "", cents: p.cents }; });
    };
    for (const t of transactions) {
      const locked = lockedSet.has(t.id);
      if (t.type === "transfer") {
        const sideName = (id: number) => accounts.find((a) => a.id === id)?.name ?? (id === THIRD_PARTY_ACCOUNT_ID ? THIRD_PARTY_LABEL : "?");
        const from = sideName(t.fromAccountId);
        const to = sideName(t.toAccountId);
        // O lado de terceiros não é uma conta sua: só a linha da sua conta aparece.
        for (const [bank, sign] of ([[from, -1, t.fromAccountId], [to, 1, t.toAccountId]] as const).filter(([, , id]) => id !== THIRD_PARTY_ACCOUNT_ID)) {
          out.push({ key: "t" + t.id + bank, kind: "conta", id: t.id, date: t.date, description: t.displayDescription || t.description, rawDescription: t.description, bank, origin: "Conta " + bank, signedCents: sign * t.amountCents,
            parts: [], group: "Transferência", subcategory: from + " → " + to, status: "neutro", statusLabel: "Transferência", editable: false, internal: true, isIncome: sign > 0, isReimbursement: false,
            // Com terceiros dá para voltar atrás (vira despesa ou receita de novo).
            pairedTransfer: t.fromAccountId === THIRD_PARTY_ACCOUNT_ID || t.toAccountId === THIRD_PARTY_ACCOUNT_ID, thirdParty: t.fromAccountId === THIRD_PARTY_ACCOUNT_ID || t.toAccountId === THIRD_PARTY_ACCOUNT_ID });
        }
        continue;
      }
      const bank = accounts.find((a) => a.id === t.accountId)?.name ?? "Conta";
      const paired = Boolean(t.internalTransferPairId);
      const ignored = !paired && t.ignored === true;
      // Classificação que não fecha (subcategoria de outra categoria, ou categoria do tipo errado) volta a "Sem categoria", mesmo conferida.
      const broken = !paired && !classificationOk(t, categories);
      out.push({ key: "t" + t.id, kind: "conta", id: t.id, date: t.date, description: t.displayDescription || t.description, rawDescription: t.description, bank, origin: "Conta " + bank,
        signedCents: t.type === "income" ? t.amountCents : -t.amountCents, categoryId: t.categoryId, subcategoryId: t.subcategoryId, splits: t.splits, parts: paired ? [] : partsOf(t), fixedParts: t.type === "income" && Boolean(t.reimbursesParts?.length), group: t.group, subcategory: t.subcategory,
        status: paired || ignored ? "neutro" : locked && !broken ? "concluido" : "a-tratar", statusLabel: paired ? "Transferência" : ignored ? "Ignorada" : broken ? "Sem categoria" : locked ? "Conferido" : "Conferir",
        ignored, editable: !paired && (!locked || ignored || broken), internal: paired, pairedTransfer: paired, isIncome: t.type === "income", isReimbursement: t.type === "income" && t.isReimbursement === true, isPassThrough: t.type === "expense" && t.isPassThrough === true, reimbursesId: t.type === "income" && t.isReimbursement ? t.reimbursesId : undefined, reimbursesPerson: t.type === "income" && t.isReimbursement ? t.reimbursesPerson : undefined,
        paidFor: t.type === "expense" ? t.paidFor : undefined, receivableCents: t.type === "expense" ? t.receivableCents : undefined });
    }
    for (const entry of cardEntries) {
      const kind = entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase");
      const category = categories.find((c) => c.id === entry.categoryId);
      const sub = category?.subcategories.find((s) => s.id === entry.subcategoryId);
      const classified = subOk(entry.categoryId, entry.subcategoryId);
      const complete = kind === "credit" ? entry.creditNature === "cashback" || entry.creditNature === "adjustment" || (entry.creditNature === "refund" && classified) : classified;
      const done = entry.reviewed === true && complete;
      const ignored = kind !== "payment" && entry.ignored === true;
      out.push({ ignored, key: "c" + entry.id, kind: "cartao", id: entry.id, date: entry.date, purchaseDate: entry.purchaseDate && entry.purchaseDate !== entry.date ? entry.purchaseDate : undefined, description: entry.description, rawDescription: entry.description, bank: bankOfCard(entry.card), origin: entry.card,
        signedCents: -entry.amountCents, categoryId: entry.categoryId, subcategoryId: entry.subcategoryId, splits: entry.splits, parts: partsOf(entry), group: category?.name ?? "", subcategory: sub?.name ?? "",
        status: kind === "payment" || ignored ? "neutro" : done ? "concluido" : "a-tratar", complete,
        statusLabel: kind === "payment" ? "Pagamento" : ignored ? "Ignorada" : done ? "Conferido" : complete ? "Conferir" : "Sem categoria",
        editable: kind === "purchase" || kind === "credit" || ignored, cardCredit: kind === "credit", internal: kind === "payment", isIncome: entry.amountCents < 0, isReimbursement: false,
        paidFor: kind === "purchase" ? entry.paidFor : undefined, receivableCents: kind === "purchase" ? entry.receivableCents : undefined });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, cardEntries, accounts, categories, lockedTransactionIds]);

  const latestMonth = useMemo(() => {
    const today = new Date().toISOString().slice(0, 7);
    const months = rows.map((row) => row.date.slice(0, 7)).filter((m) => m <= today).sort();
    return months[months.length - 1] ?? today;
  }, [rows]);
  const [month, setMonth] = useState<string | null>(null);
  const currentMonth = month ?? latestMonth;
  const [bank, setBank] = useState("Todos");
  const [origin, setOrigin] = useState<"todos" | "conta" | "cartao">("todos");
  const [status, setStatus] = useState<"todos" | "a-tratar" | "concluido" | "ignorados">("todos");
  const [search, setSearch] = useState("");
  const [menu, setMenu] = useState<"origem" | "status" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ categoryId: string; subcategoryId: string; reimbursement: boolean; reimbursesId: string; people: PersonDraft[]; asTransfer: boolean; destination: string; counterpart: string; description: string; refund: boolean; refundOf: string; always: boolean; ruleTerm: string; splits: SplitDraft[]; splitAll: boolean }>({ categoryId: "", subcategoryId: "", reimbursement: false, reimbursesId: "", people: [], asTransfer: false, destination: "", counterpart: "", description: "", refund: false, refundOf: "", always: false, ruleTerm: "", splits: [], splitAll: true });
  /** Categoria sugerida ao abrir um lançamento sem categoria, e de onde ela veio. */
  const [suggestion, setSuggestion] = useState<{ categoryId: string; subcategoryId: string; source: string } | null>(null);
  const [editError, setEditError] = useState("");
  /** Busca em todos os meses (só enquanto há texto na busca). */
  const [allMonths, setAllMonths] = useState(false);
  const [shown, setShown] = useState(100);
  const [initialPeople, setInitialPeople] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showTransfers, setShowTransfers] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkValue, setBulkValue] = useState("");

  // Reembolsos vinculados: quanto cada despesa já recebeu de volta, e o nome da despesa para mostrar no reembolso.
  const targetKey = (row: Row) => (row.kind === "conta" ? "t:" : "c:") + row.id;
  const reimbursed = useMemo(() => {
    const total = new Map<string, number>();
    for (const row of rows) if (row.reimbursesId) total.set(row.reimbursesId, (total.get(row.reimbursesId) ?? 0) + row.signedCents);
    return total;
  }, [rows]);
  // Falta receber de cada gasto marcado (compra parcelada conta como uma só, em todas as parcelas).
  const receivableByKey = useMemo(() => {
    const map = new Map<string, Receivable[]>();
    for (const item of findReceivables(transactions, cardEntries, accounts)) for (const key of item.memberKeys) map.set(key, [...(map.get(key) ?? []), item]);
    return map;
  }, [transactions, cardEntries, accounts]);
  const groups = useMemo(() => installmentGroups(cardEntries), [cardEntries]);
  /** Base dos valores a receber: numa compra parcelada, o total da compra; senão, o próprio gasto. Diz também se há valor escolhido. */
  const receivableBase = (row: Row) => {
    const members = row.kind === "cartao" ? groups.get(row.id as string) : undefined;
    return members ? { total: members.reduce((n, m) => n + m.amountCents, 0), count: members.length, custom: members.some((m) => m.receivableCents || m.receivableShares?.length) }
      : { total: -row.signedCents, count: 1, custom: Boolean(row.receivableCents) || Boolean(row.kind === "cartao" ? cardEntries.find((e) => e.id === row.id)?.receivableShares?.length : transactions.find((t) => t.id === row.id)?.receivableShares?.length) };
  };
  const expenseByKey = useMemo(() => new Map(rows.filter((row) => !row.isIncome && !row.internal).map((row) => [targetKey(row), row])), [rows]);
  const banks = useMemo(() => Array.from(new Set([...accounts.map((a) => a.name), ...cardEntries.map((e) => bankOfCard(e.card))])).sort((a, b) => a.localeCompare(b, "pt-BR")), [accounts, cardEntries]);

  const searchAll = allMonths && Boolean(search.trim()) && !focus;
  // Em Ignorados e na busca em todos os meses aparecem vários meses e anos: a data ganha o ano.
  const longList = searchAll || Boolean(focus);
  const rowDate = (date: string) => status === "ignorados" || longList ? dateLabel(date) + "/" + date.slice(2, 4) : dateLabel(date);
  const visible = rows.filter((row) => {
    if (focus) return row.kind === "conta" ? focus.transactionIds.includes(row.id as number) : focus.cardIds.includes(row.id as string);
    // Ignorados: de todos os meses, para achar de uma vez o que saiu dos relatórios.
    if (status === "ignorados" ? !row.ignored : !searchAll && !row.date.startsWith(currentMonth)) return false;
    if (bank !== "Todos" && row.bank !== bank) return false;
    if (origin !== "todos" && row.kind !== origin) return false;
    if (status !== "todos" && status !== "ignorados" && row.status !== status) return false;
    if (search.trim() && !foldText([row.description, row.group, row.subcategory, ...row.parts.flatMap((p) => [p.name, p.category])].join(" ")).includes(foldText(search.trim()))) return false;
    return true;
  });
  const counted = visible.filter((row) => !row.internal && !row.ignored);
  const entradas = counted.filter((row) => row.signedCents > 0).reduce((n, row) => n + row.signedCents, 0);
  const saidas = -counted.filter((row) => row.signedCents < 0).reduce((n, row) => n + row.signedCents, 0);
  const pendentes = visible.filter((row) => row.status === "a-tratar").length;
  // Já têm categoria e só esperam você conferir: dá para confirmar todos os visíveis de uma vez.
  const readyToConfirm = visible.filter((row) => row.status === "a-tratar" && (row.kind === "conta" ? row.statusLabel === "Conferir" : row.complete));

  // Seleção: só lançamentos que você trata (transferências já vinculadas e pagamentos de fatura ficam de fora).
  const selectable = (row: Row) => !row.internal;
  const selectableVisible = visible.filter(selectable);
  const picked = selectableVisible.filter((row) => selected.includes(row.key));
  const ids = (list: Row[]) => [list.filter((row) => row.kind === "conta").map((row) => row.id as number), list.filter((row) => row.kind === "cartao").map((row) => row.id as string)] as const;
  const toConfirm = picked.filter((row) => row.status === "a-tratar" && (row.kind === "conta" ? row.statusLabel === "Conferir" : row.complete));
  const toReopen = picked.filter((row) => row.status === "concluido");
  const toIgnore = picked.filter((row) => !row.ignored);
  const toRestore = picked.filter((row) => row.ignored);
  // Categorizar em lote: não mexe no que já foi conferido nem em créditos do cartão (estornos têm editor próprio).
  const toClassify = picked.filter((row) => row.status !== "concluido" && (row.kind === "conta" || row.editable));
  const classifyType: "income" | "expense" | null = toClassify.length === 0 ? null : toClassify.every((row) => !row.isIncome) ? "expense" : toClassify.every((row) => row.kind === "conta" && row.isIncome) ? "income" : null;
  const bulkPool = sorted.filter((c) => c.type === classifyType);
  const pairable = picked.length === 2 && picked.every((row) => row.kind === "conta") && picked.some((row) => row.isIncome) && picked.some((row) => !row.isIncome);
  const clearSelection = () => { setSelected([]); setBulkOpen(false); setBulkValue(""); };
  const toggleRow = (row: Row, on: boolean) => setSelected((current) => on ? [...current.filter((key) => key !== row.key), row.key] : current.filter((key) => key !== row.key));
  const allVisibleSelected = selectableVisible.length > 0 && selectableVisible.every((row) => selected.includes(row.key));

  /** Sem categoria: sugere pela regra que bate com o texto do banco ou, sem regra, pela última vez que a mesma descrição foi classificada. */
  function suggestFor(row: Row): { categoryId: string; subcategoryId: string; source: string } | null {
    if (row.cardCredit || row.internal || row.isReimbursement || row.isPassThrough) return null;
    const type = row.isIncome ? "income" : "expense";
    const fits = (categoryId?: string, subcategoryId?: string) => subOk(categoryId, subcategoryId) && categories.some((c) => c.id === categoryId && c.type === type);
    const rule = props.descriptionRules?.length ? matchDescriptionRule(row.rawDescription, props.descriptionRules, categories, row.date) : undefined;
    if (rule && fits(rule.categoryId, rule.subcategoryId)) return { categoryId: rule.categoryId, subcategoryId: rule.subcategoryId, source: "pela regra “" + rule.term + "”" };
    const key = sameDescriptionKey(row.rawDescription);
    if (!key) return null;
    const last = rows.filter((other) => other.key !== row.key && other.isIncome === row.isIncome && !other.internal && !other.cardCredit && !other.isReimbursement && !other.isPassThrough
      && fits(other.categoryId, other.subcategoryId) && sameDescriptionKey(other.rawDescription) === key)
      .sort((a, b) => (b.purchaseDate ?? b.date).localeCompare(a.purchaseDate ?? a.date))[0];
    return last ? { categoryId: last.categoryId!, subcategoryId: last.subcategoryId!, source: "igual à última vez (" + dateLabel(last.purchaseDate ?? last.date) + ")" } : null;
  }
  function startEdit(row: Row) {
    if (!row.editable && !row.pairedTransfer) return;
    if (editing === row.key) { setEditing(null); return; }
    setEditing(row.key);
    setEditError("");
    const classified = subOk(row.categoryId, row.subcategoryId);
    const suggested = classified ? null : suggestFor(row);
    setSuggestion(suggested);
    setDraft({ categoryId: classified ? row.categoryId! : suggested?.categoryId ?? "", subcategoryId: classified ? row.subcategoryId! : suggested?.subcategoryId ?? "", reimbursement: row.isReimbursement || row.isPassThrough === true, reimbursesId: row.reimbursesId ?? "",
      people: [], asTransfer: false, destination: "", counterpart: "", description: row.description, refund: false, refundOf: "", always: false, ruleTerm: suggestedTerm(row.rawDescription), splits: classified ? splitsToDraft(row.splits) : [], splitAll: true });
    const items = receivableByKey.get(targetKey(row));
    const custom = receivableBase(row).custom;
    const people = items?.length ? items.map((i) => ({ name: i.person, amount: custom ? amountText(i.owedCents) : "" })) : splitPeople(row.paidFor).map((name) => ({ name, amount: "" }));
    setDraft((current) => ({ ...current, people }));
    setInitialPeople(peopleKey(people));
  }
  /** Outras parcelas já lançadas da mesma compra no cartão. */
  const otherInstallments = (row: Row) => row.kind === "cartao" ? (groups.get(row.id as string) ?? []).filter((m) => m.id !== row.id).map((m) => m.id) : [];
  function save(row: Row) {
    if (row.kind === "conta" && draft.asTransfer) {
      if (!props.onConvertToTransfer) return;
      const error = props.onConvertToTransfer(row.id as number, draft.destination, draft.counterpart);
      if (error) { setEditError(error); return; }
      setEditing(null);
      return;
    }
    if (!draft.categoryId || !draft.subcategoryId) return;
    if (splitError(draft.splits, Math.abs(row.signedCents), draft.subcategoryId)) return;
    const splits = draft.splits.length ? draftToSplits(draft.splits) : undefined;
    if (row.kind === "conta" && props.onRename && draft.description.trim() !== row.description) props.onRename(row.id as number, draft.description.trim());
    if (receivableField(row) && peopleError(draft.people, receivableBase(row).total)) return;
    if (row.kind === "conta") props.onClassifyTransaction(row.id as number, draft.categoryId, draft.subcategoryId, row.isIncome && draft.reimbursement, row.isIncome && draft.reimbursement ? draft.reimbursesId || undefined : undefined, splits);
    else props.onClassifyCard(row.id as string, draft.categoryId, draft.subcategoryId, splits, (splits || row.splits?.length) && draft.splitAll ? otherInstallments(row) : undefined);
    if (draft.always && !splits && !draft.reimbursement && draft.ruleTerm.trim() && props.onCreateRule) props.onCreateRule(draft.ruleTerm.trim(), draft.categoryId, draft.subcategoryId, targetKey(row));
    if (receivableField(row) && props.onSetReceivable) {
      if (peopleKey(draft.people) !== initialPeople)
        props.onSetReceivable(row.kind, row.id, peopleToShares(draft.people));
    }
    setEditing(null);
  }

  const chip = (active: boolean) => `whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold ${active ? "nav-item-active text-ink" : "text-muted hover:text-ink"}`;

  return (
    <div className="space-y-4">
      {focus ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-sky-200/80 bg-sky-50/80 px-3 py-2 text-sm text-ink">
          <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">{focus.from === "Cartões" ? "De Cartões" : focus.from === "Visão geral" ? "Da Visão geral" : focus.from === "Orçamento" ? "Do orçamento" : "Do relatório"}: <b>{focus.label}</b></span>
          {props.onBackToReport && <button type="button" onClick={props.onBackToReport} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium">‹ Voltar {focus.from === "Cartões" ? "a Cartões" : focus.from === "Visão geral" ? "à Visão geral" : focus.from === "Orçamento" ? "ao orçamento" : "ao relatório"}</button>}
          {props.onClearFocus && <button type="button" onClick={props.onClearFocus} className="rounded-full px-3 py-1 text-xs font-medium text-muted hover:text-ink">Ver o mês inteiro</button>}
        </div>
      ) : (
        <>
          {/* Mês */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="glass flex items-center gap-1 rounded-full p-1">
              <button type="button" onClick={() => { setMonth(shiftMonth(currentMonth, -1)); clearSelection(); }} aria-label="Mês anterior" className="rounded-full px-3 py-1.5 text-base font-semibold text-muted hover:text-ink">‹</button>
              <span className="min-w-[78px] text-center text-base font-semibold tabular-nums text-ink">{monthLabel(currentMonth)}</span>
              <button type="button" onClick={() => { setMonth(shiftMonth(currentMonth, 1)); clearSelection(); }} aria-label="Próximo mês" className="rounded-full px-3 py-1.5 text-base font-semibold text-muted hover:text-ink">›</button>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar descrição ou categoria" aria-label="Buscar" className="min-w-0 flex-1 rounded-full border border-line bg-white/80 px-4 py-2 text-sm outline-none sm:w-72 sm:flex-none" />
              {props.onNew && <button type="button" onClick={props.onNew} className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]"><span aria-hidden>+ </span>Novo<span className="hidden sm:inline"> lançamento</span></button>}
            </div>
          </div>
          {/* Banco e origem */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="glass flex max-w-full gap-0.5 overflow-x-auto rounded-full p-1" role="group" aria-label="Filtrar por banco">
              {["Todos", ...banks].map((name) => <button key={name} type="button" aria-pressed={bank === name} onClick={() => setBank(name)} className={chip(bank === name)}>{name}</button>)}
            </div>
            {/* Computador: origem e situação num vidro só, separados por um traço */}
            <div className="glass hidden items-center gap-0.5 rounded-full p-1 md:flex">
              <div className="flex gap-0.5" role="group" aria-label="Filtrar por origem">
              {([["todos", "Conta e cartão"], ["conta", "Conta"], ["cartao", "Cartão"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={origin === value} onClick={() => setOrigin(value)} className={chip(origin === value)}>{label}</button>)}
            </div>
              <span aria-hidden="true" className="mx-1 h-5 w-px bg-[rgb(var(--line))]" />
              <div className="flex gap-0.5" role="group" aria-label="Filtrar por situação">
              {([["todos", "Todos"], ["a-tratar", "A conferir"], ["concluido", "Conferidos"], ["ignorados", "Ignorados"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)} className={chip(status === value)}>{label}</button>)}
            </div>
            </div>
            {/* Celular: origem e status recolhidos em dois botões, dentro de um vidro só */}
            <div className={`glass flex items-center rounded-full p-1 md:hidden ${menu === "origem" || menu === "status" ? "z-50" : ""}`}>
            {([
              ["origem", "Origem", origin, [["todos", "Todos"], ["conta", "Conta"], ["cartao", "Cartão"]], (value: string) => setOrigin(value as typeof origin)],
              ["status", "Status", status, [["todos", "Todos"], ["a-tratar", "A conferir"], ["concluido", "Conferidos"], ["ignorados", "Ignorados"]], (value: string) => setStatus(value as typeof status)],
            ] as const).map(([key, title, current, options, pick]) => {
              const active = current !== "todos";
              const label = options.find(([value]) => value === current)?.[1];
              return (
                <div key={key} className="relative flex items-center">
                  {key === "status" && <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-[rgb(var(--line))]" />}
                  <button type="button" aria-haspopup="menu" aria-expanded={menu === key} onClick={() => setMenu(menu === key ? null : key)}
                    className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ${active ? "text-ink" : "text-muted"}`}>
                    {title}{active && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] text-white">{label}</span>}<span aria-hidden className="text-[11px]">▾</span>
                  </button>
                  {menu === key && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
                      <div role="menu" aria-label={title} className="glass-strong glass-pop glass-pop-down absolute left-0 top-full z-50 mt-2.5 min-w-[160px] rounded-[18px] !bg-[rgba(250,251,253,0.9)] p-1.5">
                        {options.map(([value, text]) => (
                          <button key={value} type="button" role="menuitemradio" aria-checked={current === value} onClick={() => { pick(value); setMenu(null); }}
                            className={`flex w-full items-center justify-between rounded-full px-3.5 py-2 text-left text-sm ${current === value ? "nav-item-active font-semibold text-ink" : "text-muted"}`}>
                            {text}{current === value && <span aria-hidden>✓</span>}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        </>
      )}

      {/* Resumo do que está filtrado, numa linha só */}
      <div className="glass flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[16px] px-3.5 py-2.5 text-sm text-muted md:gap-x-4 md:px-4">
        <span>Entradas <b className="font-semibold tabular-nums text-income">{formatCents(entradas)}</b></span>
        <span>Saídas <b className="font-semibold tabular-nums text-expense">{formatCents(saidas)}</b></span>
        {pendentes > 0
          ? <button type="button" onClick={() => setStatus(status === "a-tratar" ? "todos" : "a-tratar")} aria-pressed={status === "a-tratar"} className={`-mx-2 rounded-full px-2 py-0.5 ${status === "a-tratar" ? "bg-amber-100/80 text-amber-800" : "hover:text-ink"}`}><b className="font-semibold tabular-nums text-amber-700">{pendentes}</b> a conferir</button>
          : <span>Tudo conferido</span>}
        {search.trim() && !focus && status !== "ignorados" && (
          <button type="button" aria-pressed={allMonths} onClick={() => { setAllMonths(!allMonths); setShown(100); }} className={`-mx-1 ml-auto rounded-full px-2.5 py-0.5 text-sm ${allMonths ? "bg-primary/10 font-semibold text-ink" : "hover:text-ink"}`}>
            {allMonths ? "Buscando em todos os meses ✓" : "Buscar em todos os meses"}
          </button>
        )}
      </div>

      {/* Pendências: tudo o que espera uma decisão sua, num bloco só */}
      {(() => {
        const items: { key: string; text: ReactNode; action: ReactNode }[] = [];
        if (readyToConfirm.length > 0) items.push({ key: "ready", text: <>{readyToConfirm.length} com categoria, só falta conferir</>,
          action: <button type="button" onClick={() => props.onConfirmMany(readyToConfirm.filter((row) => row.kind === "conta").map((row) => row.id as number), readyToConfirm.filter((row) => row.kind === "cartao").map((row) => row.id as string))} className="rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-white">Conferir todos ({readyToConfirm.length})</button> });
        if (!focus && props.transferSuggestions && props.transferSuggestions.count > 0) items.push({ key: "transfers", text: <>{props.transferSuggestions.count} {props.transferSuggestions.count === 1 ? "possível transferência" : "possíveis transferências"} entre suas contas</>,
          action: <button type="button" aria-expanded={showTransfers} onClick={() => setShowTransfers((open) => !open)} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 text-sm font-semibold text-ink">{showTransfers ? "Fechar" : "Ver"}</button> });
        if (!focus && props.importPending && props.importPending.count > 0) items.push({ key: "imports", text: <>{props.importPending.count} {props.importPending.count === 1 ? "importação parece repetida" : "importações parecem repetidas"}</>,
          action: <button type="button" onClick={props.importPending.onReview} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 text-sm font-semibold text-ink">Revisar</button> });
        if (!items.length) return null;
        return (
          <div className="rounded-[16px] border border-amber-200/70 bg-amber-50/70 px-4 py-2 text-sm text-ink">
            <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-amber-800">Pendências</p>
            <ul className="divide-y divide-amber-200/60">
              {items.map((item) => <li key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 flex-1">{item.text}</span>{item.action}</li>)}
            </ul>
            {showTransfers && props.transferSuggestions && props.transferSuggestions.count > 0 && <div className="space-y-3 pb-2">{props.transferSuggestions.list}</div>}
          </div>
        );
      })()}

      {/* Seleção e ações em lote (aparecem com dois ou mais selecionados) */}
      {props.onBulkReview && selectableVisible.length > 1 && (
        <div className="glass sticky top-2 z-40 flex flex-wrap items-center gap-2 rounded-[16px] px-3 py-2 text-sm">
          <label className="flex items-center gap-2 text-muted"><input type="checkbox" checked={allVisibleSelected} onChange={(event) => { setSelected(event.target.checked ? selectableVisible.map((row) => row.key) : []); setBulkOpen(false); }} /> Selecionar visíveis</label>
          {picked.length > 0 && <span className="text-muted">{picked.length} selecionado(s)</span>}
          {picked.length > 1 && <>
            <button type="button" disabled={!toConfirm.length} title={toConfirm.length ? undefined : "Só dá para conferir o que já tem categoria"} onClick={() => { const [t, c] = ids(toConfirm); props.onBulkReview!(t, c, true); clearSelection(); }} className="rounded-full bg-primary px-3.5 py-1.5 font-semibold text-white disabled:opacity-40">Conferir{toConfirm.length && toConfirm.length !== picked.length ? ` (${toConfirm.length})` : ""}</button>
            <button type="button" disabled={!toReopen.length} onClick={() => { const [t, c] = ids(toReopen); props.onBulkReview!(t, c, false); clearSelection(); }} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 font-semibold text-muted disabled:opacity-40">Reabrir</button>
            {props.onBulkClassify && <button type="button" disabled={!classifyType} title={classifyType ? undefined : "Selecione só despesas ou só receitas que ainda não foram conferidas"} onClick={() => setBulkOpen((open) => !open)} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 font-semibold text-ink disabled:opacity-40">Categorizar</button>}
            {props.onSetIgnored && (toIgnore.length ? <button type="button" onClick={() => { const [t, c] = ids(toIgnore); props.onSetIgnored!(t, c, true); clearSelection(); }} title="Continuam no extrato e no saldo, mas saem dos relatórios" className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 font-semibold text-muted">Ignorar{toIgnore.length !== picked.length ? ` (${toIgnore.length})` : ""}</button>
              : <button type="button" onClick={() => { const [t, c] = ids(toRestore); props.onSetIgnored!(t, c, false); clearSelection(); }} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 font-semibold text-muted">Voltar a contar</button>)}
            {props.onPairTransfer && pairable && <button type="button" onClick={() => { props.onPairTransfer!(picked.map((row) => row.id as number)); clearSelection(); }} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 font-semibold text-ink">É transferência entre contas</button>}
            <button type="button" onClick={clearSelection} className="rounded-full px-2.5 py-1.5 text-muted hover:text-ink">Limpar</button>
          </>}
          {bulkOpen && picked.length > 1 && classifyType && (
            <div className="flex w-full flex-wrap items-end gap-2 pt-1">
              <div className="min-w-[220px] flex-1">
                <GlassSelect label={`Subcategoria para ${toClassify.length} lançamento(s)`} value={bulkValue}
                  options={[{ value: "", label: "Escolha a subcategoria" }, ...bulkPool.flatMap((c) => c.subcategories.map((sub) => ({ value: c.id + "::" + sub.id, label: sub.name, detail: c.name }))).sort((x, y) => x.label.localeCompare(y.label, "pt-BR"))]}
                  onChange={setBulkValue} />
              </div>
              <button type="button" disabled={!bulkValue} onClick={() => { const [categoryId, subcategoryId] = bulkValue.split("::"); const [t, c] = ids(toClassify); props.onBulkClassify!(t, c, categoryId, subcategoryId, picked.length - toClassify.length); clearSelection(); }} className="rounded-full bg-primary px-4 py-2 font-semibold text-white disabled:opacity-40">Aplicar e conferir</button>
            </div>
          )}
        </div>
      )}

      {/* Lista */}
      <datalist id="moneo-pessoas">{Array.from(new Set(rows.flatMap((row) => splitPeople(row.paidFor)))).sort((a, b) => a.localeCompare(b, "pt-BR")).map((name) => <option key={name} value={name} />)}</datalist>
      <div className="surface p-2 md:p-3">
        {status === "ignorados" && !focus && <p className="px-3 pb-2 pt-1 text-xs text-muted">Ignorados de todos os meses. Continuam no extrato, na fatura e no saldo, mas ficam fora de relatórios e totais. Para voltar a contar, abra o lançamento e toque em “Voltar a contar nos relatórios”, ou selecione vários.</p>}
        {visible.length === 0 ? <p className="px-3 py-10 text-center text-sm text-muted">{status === "ignorados" ? "Nenhum lançamento ignorado." : "Nenhum lançamento com esses filtros."}</p> :
          <ul className="divide-y divide-line/60">
            {(longList ? visible.slice(0, shown) : visible).map((row) => {
              const open = editing === row.key;
              // Na despesa de conta, "reimbursement" no rascunho quer dizer repasse: usa categorias de receita.
              const poolType = row.kind === "conta" && (row.isIncome ? !draft.reimbursement : draft.reimbursement) ? "income" : "expense";
              const pool = sorted.filter((c) => c.type === poolType);
              const sub = pool.find((c) => c.id === draft.categoryId)?.subcategories ?? [];
              return (
                <li key={row.key} className={`flex items-start rounded-[14px] ${open ? "bg-white/80" : ""} ${selected.includes(row.key) ? "bg-primary/10" : ""}`}>
                  {props.onBulkReview && <label className="flex w-8 shrink-0 cursor-pointer justify-center pt-[15px] md:pt-[18px]" onClick={(event) => event.stopPropagation()}>
                    {selectable(row) ? <input type="checkbox" aria-label={"Selecionar " + row.description} checked={selected.includes(row.key)} onChange={(event) => toggleRow(row, event.target.checked)} /> : <span aria-hidden className="h-3.5 w-3.5" />}
                  </label>}
                  <div className="min-w-0 flex-1">
                  <div role={row.editable || row.pairedTransfer ? "button" : undefined} tabIndex={row.editable || row.pairedTransfer ? 0 : undefined} onClick={() => startEdit(row)} onKeyDown={(event) => { if (event.key === "Enter") startEdit(row); }}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-3 py-3 md:grid-cols-[52px_minmax(0,1fr)_minmax(0,200px)_auto] md:items-center ${row.editable || row.pairedTransfer ? "cursor-pointer hover:bg-white/60" : ""} ${row.internal ? "opacity-70" : ""} ${row.ignored ? "opacity-60" : ""} rounded-[14px]`}>
                    <span className="hidden text-xs tabular-nums text-muted md:block" title={row.purchaseDate ? "Compra em " + rowDate(row.purchaseDate) + ", fatura de " + rowDate(row.date) : undefined}>{rowDate(row.purchaseDate ?? row.date)}</span>
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium leading-snug text-ink">{row.description}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                        <span className="md:hidden">{rowDate(row.purchaseDate ?? row.date)} ·</span>
                        <span className={`inline-flex items-center gap-1 ${row.kind === "cartao" ? "text-[#6b4fa3]" : ""}`}>{row.kind === "cartao" ? "▭" : "◦"} {row.origin}</span>
                        {row.group && !row.parts.length && <span className="basis-full md:hidden">{row.group + (row.subcategory ? " › " + row.subcategory : "")}</span>}
                      </p>
                      {row.parts.length > 0 && <p className="mt-0.5 text-xs text-muted">{row.parts.map((p, i) => <span key={i} title={p.category + " › " + p.name}>{i ? " · " : ""}{p.name} <span className="tabular-nums">{formatCents(p.cents)}</span></span>)}</p>}
                      {!row.isIncome && row.paidFor ? (() => {
                        const items = receivableByKey.get(targetKey(row));
                        if (!items?.length) return null;
                        const got = items.reduce((n, i) => n + i.receivedCents, 0);
                        const left = items.reduce((n, i) => n + i.remainingCents, 0);
                        const whole = items[0].installments ? " (compra em " + items[0].installments + " parcelas, " + formatCents(items[0].expenseCents) + ")" : "";
                        const cost = got ? " · seu custo " + formatCents(Math.max(0, items[0].expenseCents - got)) : "";
                        const text = items.length === 1
                          ? (left ? `A receber de ${items[0].person}: falta ${formatCents(left)}${got ? " (já devolveu " + formatCents(got) + ")" : ""}` : `${items[0].person} já devolveu ${formatCents(got)}`)
                          : left ? "A receber: " + items.map((i) => i.person + (i.remainingCents ? " falta " + formatCents(i.remainingCents) : " pagou")).join(" · ")
                          : "Devolvido: " + items.map((i) => i.person + " " + formatCents(i.receivedCents)).join(" · ");
                        return <p className={`mt-0.5 text-xs ${left ? "text-amber-700" : "text-income"}`}>{text}{whole}{cost}</p>;
                      })() : null}
                      {!row.isIncome && !row.paidFor && reimbursed.get(targetKey(row)) ? <p className="mt-0.5 text-xs text-income">Reembolsado {formatCents(reimbursed.get(targetKey(row))!)} · seu custo {formatCents(Math.max(0, -row.signedCents - reimbursed.get(targetKey(row))!))}</p> : null}
                      {row.reimbursesId && expenseByKey.get(row.reimbursesId) ? <p className="mt-0.5 text-xs text-muted">Reembolso de {receivableByKey.get(row.reimbursesId)?.[0]?.installments ? receivableByKey.get(row.reimbursesId)![0].description : expenseByKey.get(row.reimbursesId)!.description} ({dateLabel(expenseByKey.get(row.reimbursesId)!.date)}){row.reimbursesPerson ? " · pago por " + row.reimbursesPerson : ""}</p> : null}
                    </div>
                    <span className="hidden min-w-0 truncate text-xs text-muted md:block">{row.parts.length ? "Dividido em " + row.parts.length + " categorias" : row.group ? row.group + (row.subcategory ? " › " + row.subcategory : "") : <span className="text-subtle">—</span>}</span>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`whitespace-nowrap text-sm font-semibold tabular-nums ${row.ignored ? "text-muted line-through" : row.signedCents > 0 ? "text-income" : "text-expense"}`}>{row.signedCents > 0 ? "+" : "−"}{formatCents(Math.abs(row.signedCents))}</span>
                      {row.kind === "conta" && !row.internal && !row.ignored ? (
                        <button type="button" onClick={(event) => { event.stopPropagation(); props.onToggleLock(row.id as number, row.status !== "concluido"); }} title={row.status === "concluido" ? "Reabrir" : "Conferir sem mudar a categoria"}
                          className={`relative after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs md:h-6 md:px-2 md:text-[11px] ${row.status === "concluido" ? "bg-[rgba(28,42,66,0.06)] text-muted" : "bg-amber-100/80 font-semibold text-amber-800"}`}>{row.statusLabel}</button>
                      ) : row.kind === "cartao" && !row.internal && !row.ignored && (row.complete || row.status === "concluido") ? (
                        <button type="button" onClick={(event) => { event.stopPropagation(); props.onToggleCardReview(row.id as string, row.status !== "concluido"); }} title={row.status === "concluido" ? "Reabrir" : "Conferir sem mudar a categoria"}
                          className={`relative after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs md:h-6 md:px-2 md:text-[11px] ${row.status === "concluido" ? "bg-[rgba(28,42,66,0.06)] text-muted" : "bg-amber-100/80 font-semibold text-amber-800"}`}>{row.statusLabel}</button>
                      ) : (
                        <span className={`inline-flex h-8 items-center rounded-full px-3 text-xs md:h-6 md:px-2 md:text-[11px] ${row.status === "a-tratar" ? "bg-amber-100/80 font-semibold text-amber-800" : "bg-[rgba(28,42,66,0.06)] text-muted"}`}>{row.statusLabel}</span>
                      )}
                    </div>
                  </div>
                  {open && row.pairedTransfer && (
                    <div className="space-y-3 px-3 pb-4" onClick={(event) => event.stopPropagation()}>
                      <p className="text-xs text-muted">{row.thirdParty ? (row.isIncome ? "Dinheiro de outra pessoa que entrou na sua conta: muda o saldo, mas fica fora de receitas e despesas. Se não for isso, volte a ser receita." : "Dinheiro que foi para outra pessoa e não é despesa sua: muda o saldo, mas fica fora dos relatórios. Se não for isso, volte a ser despesa.") : "Saída e entrada entre suas contas, vinculadas como transferência: não entram nas receitas nem nas despesas. Se o vínculo estiver errado, desfaça e os dois voltam a ser lançamentos a conferir."}</p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => setEditing(null)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium">Fechar</button>
                        {props.onUnpairTransfer && <button type="button" onClick={() => { setEditing(null); props.onUnpairTransfer!(row.id as number); }} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-ink">{row.thirdParty ? (row.isIncome ? "Voltar a ser receita" : "Voltar a ser despesa") : "Desfazer transferência"}</button>}
                      </div>
                    </div>
                  )}
                  {open && !row.pairedTransfer && (
                    <div className="space-y-3 px-3 pb-4" onClick={(event) => event.stopPropagation()}>
                      {row.kind === "conta" && props.onRename && (
                        <label className="block text-xs text-muted">Descrição
                          <input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder={transactions.find((t) => t.id === row.id)?.description}
                            className="mt-1 block w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-primary/60" />
                          {(() => { const original = transactions.find((t) => t.id === row.id)?.description; return original && original !== draft.description.trim() ? <span className="mt-1 block text-[11px] text-subtle">No banco: {original}{draft.description.trim() ? "" : " (vazio volta a este)"}</span> : null; })()}
                        </label>
                      )}
                      {row.cardCredit && (
                        <div className="space-y-2">
                          <p className="text-xs text-muted">O que é este crédito no cartão?</p>
                          <div className="flex flex-wrap gap-1.5">
                            {props.onSetCardCredit && ([["payment", "Pagamento da fatura"], ["cashback", "Cashback / recompensa"], ["adjustment", "Ajuste de fatura"]] as const).map(([nature, label]) => (
                              <button key={nature} type="button" onClick={() => { setEditing(null); props.onSetCardCredit!(row.id as string, nature); }} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-primary">{label}</button>
                            ))}
                            {props.onSetCardCredit && <button type="button" aria-pressed={draft.refund} onClick={() => setDraft((current) => ({ ...current, refund: !current.refund }))} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${draft.refund ? "border-primary bg-primary text-white" : "border-line bg-white text-ink hover:border-primary"}`}>Estorno de compra</button>}
                          </div>
                          {draft.refund && (() => {
                            // Compras do mesmo cartão nos 180 dias anteriores, da mais recente para a mais antiga.
                            const from = new Date(Date.parse(row.date + "T12:00:00Z") - 180 * 86400000).toISOString().slice(0, 10);
                            const options = rows.filter((other) => other.kind === "cartao" && other.origin === row.origin && !other.isIncome && !other.internal && other.date >= from && other.date <= row.date)
                              .map((other) => ({ value: String(other.id), label: other.description, detail: dateLabel(other.date) + " · " + formatCents(-other.signedCents) + (other.group ? " · " + other.group : "") }));
                            return <div className="flex flex-wrap items-end gap-2">
                              <div className="min-w-[220px] flex-1"><GlassSelect label="Estorno de qual compra?" value={draft.refundOf} options={[{ value: "", label: options.length ? "Escolha a compra" : "Nenhuma compra deste cartão nos últimos 6 meses" }, ...options]} onChange={(value) => setDraft((current) => ({ ...current, refundOf: value }))} /></div>
                              <button type="button" disabled={!draft.refundOf} onClick={() => { setEditing(null); props.onSetCardCredit!(row.id as string, "refund", draft.refundOf); }} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)] disabled:opacity-40">Salvar estorno</button>
                            </div>;
                          })()}
                          <p className="text-xs text-subtle">Pagamento da fatura sai da lista a conferir e dos relatórios. Estorno fica com a categoria da compra e abate o gasto dela.</p>
                        </div>
                      )}
                      {row.kind === "conta" && (
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="O que é">{(row.isIncome ? [["Receita", "normal"], ["Reembolso (abate uma despesa)", "special"], ["Transferência", "transfer"]] : [["Despesa", "normal"], ["Repasse (abate uma receita)", "special"], ["Transferência", "transfer"]]).filter(([, value]) => value !== "transfer" || props.onConvertToTransfer).map(([label, value]) => {
                          const on = draft.asTransfer ? value === "transfer" : draft.reimbursement ? value === "special" : value === "normal";
                          return <button key={value} type="button" aria-pressed={on} onClick={() => { setEditError(""); setDraft((current) => ({ ...current, categoryId: "", subcategoryId: "", splits: [], reimbursement: value === "special", reimbursesId: "", asTransfer: value === "transfer", destination: "", counterpart: "" })); }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-primary bg-primary text-white" : "border-line bg-white text-muted"}`}>{label}</button>;
                        })}</div>
                      )}
                      {row.kind === "conta" && draft.asTransfer && (() => {
                        const tx = transactions.find((t) => t.id === row.id);
                        if (!tx || tx.type === "transfer") return null;
                        const destination = draft.destination && draft.destination !== "terceiros" ? Number(draft.destination) : null;
                        // A outra ponta: lançamento do lado oposto, na conta escolhida, mesmo valor, até 3 dias de diferença.
                        const matches = destination === null ? [] : transactions.filter((t) => t.type === (tx.type === "income" ? "expense" : "income") && t.accountId === destination && t.amountCents === tx.amountCents && !t.internalTransferPairId && Math.abs(Date.parse(t.date + "T12:00:00Z") - Date.parse(tx.date + "T12:00:00Z")) <= 3 * 86400000);
                        return <div className="space-y-2 rounded-xl border border-line bg-white/65 p-3">
                          <GlassSelect label={tx.type === "income" ? "Veio de onde?" : "Foi para onde?"} value={draft.destination}
                            options={[{ value: "", label: "Escolha a conta" }, ...accounts.filter((a) => a.id !== tx.accountId).map((a) => ({ value: String(a.id), label: a.name })), { value: "terceiros", label: "Outra pessoa (terceiros)", detail: "não é conta sua" }]}
                            onChange={(value) => { setEditError(""); setDraft((current) => ({ ...current, destination: value, counterpart: "" })); }} />
                          {matches.length > 0 && <GlassSelect label={tx.type === "income" ? "Saída correspondente nessa conta" : "Entrada correspondente nessa conta"} value={draft.counterpart}
                            options={[{ value: "", label: "Escolha para não contar duas vezes" }, ...matches.map((t) => ({ value: String(t.id), label: t.displayDescription || t.description, detail: dateLabel(t.date) + " · " + formatCents(t.amountCents) }))]}
                            onChange={(value) => { setEditError(""); setDraft((current) => ({ ...current, counterpart: value })); }} />}
                          <p className="text-xs text-subtle">{draft.destination === "terceiros" ? (tx.type === "income" ? "Dinheiro de outra pessoa que entrou na sua conta: muda o saldo, mas não é receita sua." : "Dinheiro seu que foi para outra pessoa e não é despesa sua: muda o saldo, mas fica fora dos relatórios.") : "Transferência entre suas contas não entra em receitas nem despesas."}</p>
                        </div>;
                      })()}
                      {row.kind === "conta" && row.isIncome && draft.reimbursement && !draft.asTransfer && (() => {
                        // Despesas dos 90 dias anteriores (e até 3 dias depois), da mais recente para a mais antiga.
                        const from = new Date(Date.parse(row.date + "T12:00:00Z") - 90 * 86400000).toISOString().slice(0, 10);
                        const to = new Date(Date.parse(row.date + "T12:00:00Z") + 3 * 86400000).toISOString().slice(0, 10);
                        const options = rows.filter((other) => !other.isIncome && !other.internal && other.date >= from && other.date <= to)
                          .map((other) => ({ value: targetKey(other), label: other.description, detail: dateLabel(other.date) + " · " + other.origin + " · " + formatCents(-other.signedCents) + (reimbursed.get(targetKey(other)) ? " · já reembolsado " + formatCents(reimbursed.get(targetKey(other))!) : "") }));
                        return <GlassSelect label="Reembolsa qual despesa? (opcional)" value={draft.reimbursesId}
                          options={[{ value: "", label: "Nenhuma em especial" }, ...options]}
                          onChange={(value) => { const target = expenseByKey.get(value); setDraft((current) => ({ ...current, reimbursesId: value, ...(target && subOk(target.categoryId, target.subcategoryId) ? { categoryId: target.categoryId!, subcategoryId: target.subcategoryId! } : {}) })); }} />;
                      })()}
                      {!row.cardCredit && !draft.asTransfer && <div className="grid gap-2 sm:grid-cols-2">
                        <GlassSelect label="Categoria" value={draft.categoryId} options={[{ value: "", label: "Categoria" }, ...pool.map((c) => ({ value: c.id, label: c.name }))]}
                          onCreate={props.onCreateCategory ? (name) => { const id = props.onCreateCategory!(name, poolType); setDraft((current) => ({ ...current, categoryId: id, subcategoryId: "" })); } : undefined}
                          onChange={(value) => setDraft((current) => ({ ...current, categoryId: value, subcategoryId: "" }))} />
                        {/* A subcategoria lista todas, com a categoria ao lado: escolher uma já preenche a categoria. As da categoria escolhida vêm primeiro. */}
                        <GlassSelect label="Subcategoria" value={draft.categoryId && draft.subcategoryId ? draft.categoryId + "::" + draft.subcategoryId : ""}
                          options={[{ value: "", label: "Subcategoria" }, ...[...sub.map((s) => ({ value: draft.categoryId + "::" + s.id, label: s.name, detail: pool.find((c) => c.id === draft.categoryId)?.name })),
                            ...pool.filter((c) => c.id !== draft.categoryId).flatMap((c) => c.subcategories.map((s) => ({ value: c.id + "::" + s.id, label: s.name, detail: c.name }))).sort((x, y) => x.label.localeCompare(y.label, "pt-BR"))]]}
                          createLabel="subcategoria"
                          onCreate={props.onCreateSubcategory ? (name) => { if (!draft.categoryId) { window.alert("Escolha a categoria antes de criar a subcategoria \"" + name + "\"."); return; } const id = props.onCreateSubcategory!(name, draft.categoryId); setDraft((current) => ({ ...current, subcategoryId: id })); } : undefined}
                          onChange={(value) => { const [categoryId, subcategoryId] = value ? value.split("::") : [draft.categoryId, ""]; setDraft((current) => ({ ...current, categoryId, subcategoryId })); }} />
                      </div>}
                      {!row.cardCredit && !draft.asTransfer && !row.fixedParts && (draft.splits.length > 0 || draft.subcategoryId) && <SplitEditor drafts={draft.splits} onChange={(splits) => setDraft((current) => ({ ...current, splits }))}
                        totalCents={Math.abs(row.signedCents)} categories={pool} categoryId={draft.categoryId} subcategoryId={draft.subcategoryId} />}
                      {(draft.splits.length > 0 || Boolean(row.splits?.length)) && otherInstallments(row).length > 0 && <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                        <input type="checkbox" checked={draft.splitAll} onChange={(event) => setDraft((current) => ({ ...current, splitAll: event.target.checked }))} className="h-4 w-4 accent-primary" />
                        {otherInstallments(row).length === 1 ? "Fazer o mesmo na outra parcela já lançada" : "Fazer o mesmo nas outras " + otherInstallments(row).length + " parcelas já lançadas"}
                      </label>}
                      {!row.cardCredit && !draft.asTransfer && suggestion && draft.categoryId === suggestion.categoryId && draft.subcategoryId === suggestion.subcategoryId && (
                        <p className="-mt-1 text-xs text-muted">Sugerida {suggestion.source}. Confira antes de salvar.</p>
                      )}
                      {!row.cardCredit && !draft.asTransfer && !draft.reimbursement && !draft.splits.length && props.onCreateRule && (() => {
                        const term = draft.ruleTerm.trim();
                        const others = term && draft.always ? rows.filter((other) => other.key !== row.key && other.status === "a-tratar" && !other.complete && !subOk(other.categoryId, other.subcategoryId) && !other.internal && !other.cardCredit && other.isIncome === row.isIncome && normalizeRuleText(other.rawDescription).includes(normalizeRuleText(term))).length : 0;
                        const termOk = !term || normalizeRuleText(row.rawDescription).includes(normalizeRuleText(term));
                        return <div className="space-y-2">
                          <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                            <input type="checkbox" checked={draft.always} onChange={(event) => setDraft((current) => ({ ...current, always: event.target.checked }))} className="h-4 w-4 accent-primary" />
                            Classificar sempre assim
                          </label>
                          {draft.always && <div className="space-y-1 rounded-xl border border-line bg-white/65 p-3">
                            <label className="block text-xs text-muted">Quando a descrição tiver
                              <input value={draft.ruleTerm} onChange={(event) => setDraft((current) => ({ ...current, ruleTerm: event.target.value }))} className="mt-1 block w-full rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-ink outline-none" />
                            </label>
                            <p className={`text-xs ${termOk ? "text-subtle" : "font-semibold text-expense"}`}>{!termOk ? "Esse trecho não aparece na descrição deste lançamento." : "Vale para as próximas importações" + (others ? " e já classifica " + others + (others === 1 ? " outro sem categoria (fica" : " outros sem categoria (ficam") + " para você conferir)" : "") + ". Para mudar depois: Categorias › Classificação por descrição."}</p>
                          </div>}
                        </div>;
                      })()}
                      {receivableField(row) && !draft.asTransfer && <PeopleEditor people={draft.people} onChange={(people) => setDraft((current) => ({ ...current, people }))} totalCents={receivableBase(row).total} installments={receivableBase(row).count} />}
                      {row.kind === "cartao" && props.renderAnticipate && !row.cardCredit && props.renderAnticipate(row.id as string)}
                      {row.kind === "cartao" && props.onSetCardKind && (
                        <p className="text-xs text-subtle">{row.cardCredit ? <>Não é crédito? <button type="button" onClick={() => { setEditing(null); props.onSetCardKind!(row.id as string, "purchase"); }} className="font-medium text-muted underline underline-offset-2 hover:text-ink">É uma compra</button></>
                          : <>Não é compra? Marcar como <button type="button" onClick={() => { setEditing(null); props.onSetCardKind!(row.id as string, "credit"); }} className="font-medium text-muted underline underline-offset-2 hover:text-ink">crédito ou estorno</button> ou <button type="button" onClick={() => { setEditing(null); props.onSetCardKind!(row.id as string, "payment"); }} className="font-medium text-muted underline underline-offset-2 hover:text-ink">pagamento da fatura</button>.</>}</p>
                      )}
                      {editError && <p role="alert" className="text-xs font-semibold text-expense">{editError}</p>}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {props.onSetIgnored && <button type="button" onClick={() => { setEditing(null); const [t, c] = ids([row]); props.onSetIgnored!(t, c, !row.ignored); }} title={row.ignored ? undefined : "Continua no extrato e no saldo, mas sai dos relatórios"} className="rounded-full px-3 py-1.5 text-xs font-medium text-muted hover:text-ink">{row.ignored ? "Voltar a contar nos relatórios" : "Ignorar nos relatórios"}</button>}
                          {row.kind === "conta" && props.onDelete && <button type="button" onClick={() => { setEditing(null); props.onDelete!(row.id as number); }} className="rounded-full px-3 py-1.5 text-xs font-medium text-expense hover:bg-expense/10">Excluir</button>}
                        </div>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setEditing(null)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium">Cancelar</button>
                          {!row.cardCredit && <button type="button" disabled={draft.asTransfer ? !draft.destination : !draft.categoryId || !draft.subcategoryId || Boolean(splitError(draft.splits, Math.abs(row.signedCents), draft.subcategoryId)) || (draft.always && !draft.splits.length && !draft.reimbursement && (!draft.ruleTerm.trim() || !normalizeRuleText(row.rawDescription).includes(normalizeRuleText(draft.ruleTerm.trim()))))} onClick={() => save(row)} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)] disabled:opacity-40">{draft.asTransfer ? "Salvar transferência" : "Salvar e conferir"}</button>}
                        </div>
                      </div>
                    </div>
                  )}
                  </div>
                </li>
              );
            })}
          </ul>}
        {longList && visible.length > shown && <div className="flex flex-col items-center gap-1 py-4"><button type="button" onClick={() => setShown(shown + 100)} className="rounded-full border border-line bg-white/80 px-5 py-2.5 text-sm font-semibold text-ink">Mostrar mais 100</button><span className="text-xs text-subtle">Mostrando {shown} de {visible.length}</span></div>}
      </div>
      {!focus && <p className="px-1 text-[11px] text-subtle">Transferências entre suas contas, pagamentos de fatura e lançamentos ignorados aparecem esmaecidos e não entram nas entradas e saídas. Toque num lançamento para classificar, transformar em transferência, ligar um estorno à compra ou excluir.</p>}
    </div>
  );
}
