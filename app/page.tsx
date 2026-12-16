
"use client";

import MoneoAuthGate, { useMoneoToken, useMoneoSignOut } from "./moneo-auth-gate";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import CategoriesManager, { type Category } from "./categories-manager";
import { useTheme } from "./lib/theme";
import { GlassCategoryPicker, GlassSubcategoryPicker } from "./components/category-pickers";
import AccountLogo from "./components/account-logo";
import { mergeExcelCategories, classifyExcelTransaction, normalizeCategories, migrateTransactions } from "./lib/category-migration";
import { normalizeKey, normalizeLoose } from "./lib/text";
import { todayISO, displayDate } from "./lib/dates";

import CardsManager, { GlassSelect, type CardEntry } from "./cards-manager";
import CardInvoiceHistory from "./card-invoice-history";
import { sanitizeCards, invoiceDate, firstInvoiceMonth, cardColor, type CreditCard } from "./lib/cards";
import DriveSettings from "./drive-settings";
import { ofxImportKey, caixaImportId, isLegacyCaixaId } from "./lib/bank-import";
import { readLegacyMemory, sanitizeDestinationMemory, type DestinationMemory } from "./lib/file-analysis";
import MonthInput from "./lib/month-input";
import DuplicateNotice from "./duplicate-notice";
import Receivables from "./receivables";
import Reconcile, { type ReconcileResult } from "./reconcile";
import { useCloudState, type StoredState } from "./lib/use-cloud-state";
import UnifiedTransactions from "./unified-transactions";
import ReimbursementReview from "./reimbursement-review";
import MobilePreview from "./lib/mobile-preview";
import { isMobilePreview } from "./lib/preview";
import { cardEntriesForReports, sanitizeFamilyAssumptions, type FamilyAssumptions } from "./lib/report-items";
import { classifyForReport, monthReportTotals } from "./lib/report-classify";
import InvestmentsManager, { LEGACY_INVESTMENTS_KEY, type Investment } from "./investments-manager";
import MonthlyReport, { type ReportEditTarget } from "./monthly-report";
import DescriptionRules, {matchDescriptionRule, classifyCardByDescription, type DescriptionRule} from "./description-rules";
import TopExpenses from "./top-expenses";
import BudgetScreen from "./budget-screen";
import { sanitizeBudget, type Budget } from "./lib/budget";
import { installmentGroups } from "./lib/installments";
import { planShares } from "./lib/receivables";
import Subscriptions from "./subscriptions";
import { emptySubscriptions, sanitizeSubscriptions, subscriptionFor, applyToCharge, type SubscriptionState } from "./lib/subscriptions";
import { formatBalance, formatCents, parseMoneyToCents } from "./lib/money";
import {
  calculateTransactionTotals,
  classificationOk,
  type Transaction,
  type TransactionType,
  THIRD_PARTY_ACCOUNT_ID,
  THIRD_PARTY_LABEL,
} from "./transactions";
import {
  calculateAccountBalance,
  calculateTotalBalance,
} from "./account-balances";

type Account = {
  id: number;
  name: string;
  type: string;
  openingBalanceCents: number | null;
  openingBalanceDate: string | null;
  source: "manual" | "statement" | "pending";
  /** Dinheiro que não é seu (ex.: caixinha da família): aparece na conta, mas fica fora do saldo total. */
  excludeFromTotal?: boolean;
};


const initialAccounts: Account[] = [
  {
    id: 1,
    name: "Nubank",
    type: "Conta corrente",
    openingBalanceCents: 123456,
    openingBalanceDate: "2026-01-01",
    source: "manual",
  },
  {
    id: 2,
    name: "Inter",
    type: "Conta corrente",
    openingBalanceCents: null,
    openingBalanceDate: null,
    source: "pending",
  },
  {
    id: 3,
    name: "Caixa",
    type: "Conta corrente",
    openingBalanceCents: null,
    openingBalanceDate: null,
    source: "pending",
  },
];

const initialTransactions: Transaction[] = [];

const navigation = [
  { name: "Visão geral", icon: "▦" },
  { name: "Relatórios", icon: "▥" },
  { name: "Lançamentos", icon: "⇄" },
  { name: "Categorias", icon: "⌁" },
  { name: "Contas", icon: "▤" },
  { name: "Cartões", icon: "▣" },
  { name: "Assinaturas", icon: "↻" },
  { name: "Central de Importações", icon: "⇩" },
  { name: "Investimentos", icon: "◈" },
  { name: "Orçamento", icon: "◷" },
];

const initialCategories: Category[] = [
  { id: "expense-housing", name: "Moradia", type: "expense", subcategories: [{ id: "expense-housing-sub-0-aluguel", name: "Aluguel" }, { id: "expense-housing-sub-1-condominio", name: "Condomínio" }, { id: "expense-housing-sub-2-energia", name: "Energia" }, { id: "expense-housing-sub-3-agua", name: "Água" }, { id: "expense-housing-sub-4-internet", name: "Internet" }] },
  { id: "expense-food", name: "Alimentação", type: "expense", subcategories: [{ id: "expense-food-sub-0-supermercado", name: "Supermercado" }, { id: "expense-food-sub-1-restaurante", name: "Restaurante" }, { id: "expense-food-sub-2-delivery", name: "Delivery" }] },
  { id: "expense-transport", name: "Transporte", type: "expense", subcategories: [{ id: "expense-transport-sub-0-combustivel", name: "Combustível" }, { id: "expense-transport-sub-1-aplicativos", name: "Aplicativos" }, { id: "expense-transport-sub-2-transporte-publico", name: "Transporte público" }] },
  { id: "expense-health", name: "Saúde", type: "expense", subcategories: [{ id: "expense-health-sub-0-farmacia", name: "Farmácia" }, { id: "expense-health-sub-1-consultas", name: "Consultas" }, { id: "expense-health-sub-2-exames", name: "Exames" }] },
  { id: "expense-leisure", name: "Lazer", type: "expense", subcategories: [{ id: "expense-leisure-sub-0-viagens", name: "Viagens" }, { id: "expense-leisure-sub-1-entretenimento", name: "Entretenimento" }, { id: "expense-leisure-sub-2-assinaturas", name: "Assinaturas" }] },
  { id: "expense-other", name: "Outros", type: "expense", subcategories: [{ id: "expense-other-sub-0-compras-diversas", name: "Compras diversas" }, { id: "expense-other-sub-1-presentes", name: "Presentes" }, { id: "expense-other-sub-2-outros", name: "Outros" }] },
  { id: "income-salary", name: "Salário", type: "income", subcategories: [{ id: "income-salary-sub-0-salario-clt", name: "Salário CLT" }, { id: "income-salary-sub-1-royalties", name: "Royalties" }, { id: "income-salary-sub-2-adiantamento", name: "Adiantamento" }] },
  { id: "income-investments", name: "Investimentos", type: "income", subcategories: [{ id: "income-investments-sub-0-rendimentos", name: "Rendimentos" }, { id: "income-investments-sub-1-dividendos", name: "Dividendos" }, { id: "income-investments-sub-2-juros", name: "Juros" }] },
  { id: "income-other", name: "Outros", type: "income", subcategories: [{ id: "income-other-sub-0-reembolso", name: "Reembolso" }, { id: "income-other-sub-1-venda", name: "Venda" }, { id: "income-other-sub-2-outras-receitas", name: "Outras receitas" }] },
  { id: "transfer-general", name: "Transferência", type: "transfer", subcategories: [{ id: "transfer-general-sub-0-entre-contas", name: "Entre contas" }] },
];

function readLegacyInvestments(): Investment[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_INVESTMENTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed as Investment[] : [];
  } catch {
    return [];
  }
}

const PAGE_SUBTITLES: Record<string, string> = {
  "Visão geral": "Seu dinheiro hoje, em um só lugar.",
  "Relatórios": "Receitas e despesas mês a mês, por categoria.",
  "Lançamentos": "Contas e cartões juntos, mês a mês.",
  "Lançamentos · Extratos": "Editor completo das contas: conferência e transferências.",
  "Lançamentos · Cartões": "Editor completo do cartão: estornos, parcelas e classificação em lote.",
  "Lançamentos · Conciliação": "O que você lançou de um lado, o que veio do banco do outro.",
  "Categorias": "Categorias, subcategorias e regras de classificação automática.",
  "Contas": "Suas contas e o dinheiro disponível em cada uma.",
  "Cartões": "Faturas de cada cartão e compras parceladas.",
  "Assinaturas": "O que se repete todo mês, quem divide com você e quanto já está comprometido.",
  "Central de Importações": "Extratos e faturas do Google Drive ou por arquivo.",
  "Investimentos": "Sua carteira e a evolução do que está investido.",
  "Configurações": "Backup e restauração dos seus dados.",
  "Orçamento": "Tetos do mês e quanto ainda dá para gastar.",
};

const PAGE_SLUGS: Record<string, string> = {
  "Visão geral": "inicio",
  "Contas": "contas",
  "Lançamentos": "lancamentos",
  "Lançamentos · Extratos": "extratos",
  "Lançamentos · Cartões": "lancamentos-cartoes",
  "Lançamentos · Conciliação": "conciliacao",
  "Cartões": "cartoes",
  "Assinaturas": "assinaturas",
  "Categorias": "categorias",
  "Configurações": "configuracoes",
  "Central de Importações": "importacoes",
  "Investimentos": "investimentos",
  "Relatórios": "relatorios",
  "Orçamento": "orcamento",
};

/** Ícones de traço fino, no espírito dos SF Symbols. */
function NavIcon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    "Visão geral": "M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z",
    "Relatórios": "M5 19V11m5 8V6m5 13v-9m5 9V14",
    "Lançamentos": "M7 7h11l-3-3M17 17H6l3 3",
    "Conciliação": "M4 7h9M4 12h6M4 17h5M13.5 15.5l2.5 2.5 4.5-5.5",
    "Categorias": "M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h6v6h-6z",
    "Contas": "M4 9.5 12 5l8 4.5M5 10v8m4.7-8v8m4.6-8v8M19 10v8M4 19h16",
    "Cartões": "M3.5 7.5A1.5 1.5 0 0 1 5 6h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 18H5a1.5 1.5 0 0 1-1.5-1.5zM3.5 10h17M7 14.5h4",
    "Assinaturas": "M17 3l3 3-3 3M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20M7 21l-3-3 3-3M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4",
    "Central de Importações": "M12 4v10m0 0-4-4m4 4 4-4M5 16v2.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V16",
    "Investimentos": "M4 17l5-5 4 3 7-8M15 7h5v5",
    "Orçamento": "M12 4a8 8 0 1 0 8 8h-8z M14 4.3A8 8 0 0 1 19.7 10H14z",
    "Configurações": "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l1.8-1-1.6-2.8-2 .5a6.5 6.5 0 0 0-1.6-.9L15 5.8h-3.2l-.6 2a6.5 6.5 0 0 0-1.6.9l-2-.5L6 11l1.6 1-1.6 1 1.6 2.8 2-.5c.5.4 1 .7 1.6.9l.6 2H15l.6-2c.6-.2 1.1-.5 1.6-.9l2 .5L20.8 13z",
    "Sair": "M14 5h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h9",
    "Mais": "M6 12h.01M12 12h.01M18 12h.01",
    "Lua": "M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z",
    "Sol": "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
    "Celular": "M8 3.5h8A1.5 1.5 0 0 1 17.5 5v14a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19V5A1.5 1.5 0 0 1 8 3.5zM11 17.5h2",
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[19px] w-[19px] shrink-0" fill="none" stroke="currentColor" strokeWidth={name === "Mais" ? 3 : 1.7} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name] ?? paths["Visão geral"]} />
    </svg>
  );
}

/** Linha de lançamento: tom leve da cor do tipo e barra lateral; conciliados ficam neutros. */
function transactionRowStyle(type: TransactionType, locked: boolean): React.CSSProperties {
  const rgb = type === "expense" ? "186,70,82" : type === "income" ? "26,127,86" : "88,102,122";
  return {
    background: locked ? "var(--row-done)" : `linear-gradient(90deg, rgba(${rgb},0.09), rgba(${rgb},0.035) 60%, var(--row-fade))`,
    borderColor: locked ? "var(--row-done-border)" : `rgba(${rgb},0.16)`,
    boxShadow: `inset 3px 0 0 rgba(${rgb},${locked ? 0.28 : 0.75})`,
  };
}

/** Aviso de filtro vindo do relatório, com volta ao relatório e opção de ver tudo. */
function ReportFocusChip({ label, onBack, onClear, origin = "Relatórios" }: { label: string; onBack: () => void; onClear: () => void; origin?: string }) {
  const name = origin === "Orçamento" ? "orçamento" : "relatório";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[16px] border border-sky-200/80 bg-sky-50/80 px-3 py-2 text-sm text-ink">
      <span className="min-w-0 flex-1">Do {name}: <b>{label}</b></span>
      <button type="button" onClick={onBack} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium">‹ Voltar ao {name}</button>
      <button type="button" onClick={onClear} className="rounded-full px-3 py-1 text-xs font-medium text-muted hover:text-ink">Ver todos</button>
    </div>
  );
}

function Home() {
  const cloudToken = useMoneoToken();
  const signOut = useMoneoSignOut();
  const { theme, toggle: toggleTheme } = useTheme();
  const [active, setActive] = useState("Visão geral");
  /** Mês aberto na Conciliação quando se chega pelo aviso de duplicatas; volta ao automático ao sair da tela. */
  const [reconcileMonth, setReconcileMonth] = useState<string | null>(null);
  useEffect(() => { if (active !== "Lançamentos · Conciliação") setReconcileMonth(null); }, [active]);
  // A tela atual fica no endereço (ex.: #extratos): F5, favoritos e o botão voltar do navegador mantêm a tela.
  useEffect(() => {
    const fromHash = () => {
      const slug = decodeURIComponent(window.location.hash.slice(1));
      const page = Object.keys(PAGE_SLUGS).find((name) => PAGE_SLUGS[name] === slug);
      setActive(page ?? "Visão geral");
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const pageFromHashRead = useRef(false);
  useEffect(() => {
    // Na primeira execução a tela ainda não foi lida do endereço; não sobrescrever o # nesse momento.
    if (!pageFromHashRead.current) { pageFromHashRead.current = true; return; }
    const slug = PAGE_SLUGS[active];
    if (!slug) return;
    const hash = slug === PAGE_SLUGS["Visão geral"] ? "" : "#" + slug;
    if (window.location.hash !== hash) window.history.pushState(null, "", window.location.pathname + window.location.search + hash);
  }, [active]);
  const [launchMenuOpen, setLaunchMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  useEffect(() => { setPreviewMode(isMobilePreview()); }, []);
  const [showColumnFilters, setShowColumnFilters] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>(initialAccounts);
  const [transactions, setTransactions] =
    useState<Transaction[]>(initialTransactions);
  const [lockedTransactionIds, setLockedTransactionIds] = useState<number[]>([]);
  const [selectedTransactionIds, setSelectedTransactionIds] = useState<number[]>([]);
  const [bulkCategoryOpen, setBulkCategoryOpen] = useState(false);
  const [bulkCategoryId, setBulkCategoryId] = useState("");
  const [bulkSubcategoryId, setBulkSubcategoryId] = useState("");

  const [reconciliationFilter, setReconciliationFilter] = useState<"all" | "open" | "locked">("all");
  // Conjunto para consultas rápidas: com milhares de lançamentos, procurar na lista a cada linha travava o app.
  const lockedSet = useMemo(() => new Set(lockedTransactionIds), [lockedTransactionIds]);
  const isTransactionLocked = (id: number) => lockedSet.has(id);
  function pairSelectedAsTransfer() { pairAsTransfer(selectedTransactionIds); }
  function pairAsTransfer(pairIds: number[]) {
    if (pairIds.length !== 2) { notify("Selecione exatamente dois lançamentos: uma saída e uma entrada."); return; }
    const pair = pairIds.map(id => transactions.find(item => item.id === id));
    if (pair.some(item => !item)) { notify("Um dos lançamentos não foi encontrado."); return; }
    const outgoing = pair.find(item => item?.type === "expense");
    const incoming = pair.find(item => item?.type === "income");
    if (!outgoing || !incoming || outgoing.type !== "expense" || incoming.type !== "income") { notify("A transferência precisa ter uma despesa (saída) e uma receita (entrada)."); return; }
    if (outgoing.accountId === incoming.accountId) { notify("Selecione movimentações de duas contas diferentes."); return; }
    if (outgoing.amountCents !== incoming.amountCents) { notify("Os valores precisam ser iguais para vincular a transferência."); return; }
    if (pair.some(item => item && isTransactionLocked(item.id))) { notify("Um dos lançamentos já foi conferido. Reabra-o antes de vincular uma transferência."); return; }
    const existingOutgoingPair = outgoing.internalTransferPairId;
    const existingIncomingPair = incoming.internalTransferPairId;
    if (existingOutgoingPair || existingIncomingPair) {
      const expectedPairId = "internal:" + transferPairKey(outgoing.id, incoming.id);
      if (existingOutgoingPair === expectedPairId && existingIncomingPair === expectedPairId) {
        commitWithUndo("Os dois já eram uma transferência; agora estão conferidos.", {
          transactions: transactions.map(item => item.id === outgoing.id || item.id === incoming.id ? { ...item, categoryId: undefined, subcategoryId: undefined, group: "Transferências", subcategory: "Transferência entre contas", isReimbursement: false } : item),
          locked: Array.from(new Set([...lockedTransactionIds, outgoing.id, incoming.id])),
        });
        setSelectedTransactionIds([]);
        return;
      }
      notify("Um dos lançamentos já está vinculado a outra transferência. É necessário revisar esse vínculo antes de criar outro; nenhuma movimentação foi alterada.");
      return;
    }
    const from = accounts.find(account => account.id === outgoing.accountId)?.name || "Origem";
    const to = accounts.find(account => account.id === incoming.accountId)?.name || "Destino";
    commitWithUndo(`Transferência de ${formatBalance(outgoing.amountCents)} de ${from} para ${to} vinculada e conferida.`, {
      transactions: transactionsWithTransferPair(outgoing.id, incoming.id),
      locked: Array.from(new Set([...lockedTransactionIds, outgoing.id, incoming.id])),
    });
    setSelectedTransactionIds([]);
    setEditId(null);
  }
  /** Conferir ou reabrir contas e cartões juntos (tela Lançamentos), com Desfazer. */
  function bulkReview(transactionIds: number[], cardIds: string[], reviewed: boolean) {
    const ids = new Set(cardIds);
    const total = transactionIds.length + cardIds.length;
    if (!total) return;
    commitWithUndo(total + (reviewed ? " lançamento(s) conferido(s)." : " lançamento(s) reaberto(s)."), {
      ...(transactionIds.length ? { locked: reviewed ? Array.from(new Set([...lockedTransactionIds, ...transactionIds])) : lockedTransactionIds.filter(id => !transactionIds.includes(id)) } : {}),
      ...(cardIds.length ? { cards: cardEntries.map(entry => ids.has(entry.id) ? { ...entry, reviewed } : entry) } : {}),
    });
  }
  /** Categoriza e confere contas e cartões juntos (tela Lançamentos), com Desfazer. */
  function bulkClassify(transactionIds: number[], cardIds: string[], categoryId: string, subcategoryId: string, skipped: number) {
    const category = categories.find(item => item.id === categoryId);
    const subcategory = category?.subcategories.find(item => item.id === subcategoryId);
    if (!category || !subcategory) { notify("Escolha uma subcategoria."); return; }
    const txIds = new Set(transactionIds);
    const ids = new Set(cardIds);
    const total = transactionIds.length + cardIds.length;
    commitWithUndo(`${total} lançamento(s) em ${category.name} → ${subcategory.name} e conferido(s).${skipped ? ` ${skipped} ficaram de fora (já conferidos ou transferências).` : ""}`, {
      ...(transactionIds.length ? {
        transactions: transactions.map(item => txIds.has(item.id) && item.type !== "transfer" ? { ...item, categoryId, subcategoryId, group: category.name, subcategory: subcategory.name } : item),
        locked: Array.from(new Set([...lockedTransactionIds, ...transactionIds])),
      } : {}),
      ...(cardIds.length ? { cards: cardEntries.map(entry => ids.has(entry.id) ? { ...entry, categoryId, subcategoryId, refundedPurchaseId: undefined, reviewed: true } : entry) } : {}),
    });
  }
  function applyBulkCategory() {
    const category = categories.find(item => item.id === bulkCategoryId);
    const subcategory = category?.subcategories.find(item => item.id === bulkSubcategoryId);
    if (!category || !subcategory) { notify("Escolha uma categoria e uma subcategoria."); return; }
    const eligible = transactions.filter(item => selectedTransactionIds.includes(item.id) && !lockedTransactionIds.includes(item.id) && !item.internalTransferPairId && item.type === category.type && item.type !== "transfer");
    if (!eligible.length) { notify("Nenhum lançamento selecionado pode receber esta classificação. Confira o tipo e se já foram conferidos."); return; }
    const excluded = selectedTransactionIds.length - eligible.length;
    const ids = new Set(eligible.map(item => item.id));
    commitWithUndo(`${eligible.length} lançamento(s) em ${category.name} → ${subcategory.name}.${excluded ? ` ${excluded} ficaram de fora (conferidos, vinculados ou de outro tipo).` : ""}`, { transactions: transactions.map(item => ids.has(item.id) ? { ...item, categoryId: category.id, subcategoryId: subcategory.id, group: category.name, subcategory: subcategory.name } : item) });
    setSelectedTransactionIds([]);
    setBulkCategoryOpen(false);
    setBulkCategoryId("");
    setBulkSubcategoryId("");
  }
  /**
   * Junta cada lançamento feito à mão com o do arquivo do banco: o do banco fica (com data e valor dele,
   * ou a data que você escolheu) e recebe sua descrição, categoria e "pago para"; o seu é removido.
   */
  function reconcile(results: ReconcileResult[]) {
    const names = (categoryId?: string, subcategoryId?: string) => {
      const category = categories.find((item) => item.id === categoryId);
      const subcategory = category?.subcategories.find((item) => item.id === subcategoryId);
      return category && subcategory ? { categoryId: category.id, subcategoryId: subcategory.id, group: category.name, subcategory: subcategory.name } : null;
    };
    // Transferência manual: ela sai e as movimentações do banco ficam como estão, só com a descrição escolhida.
    const transferNames = new Map(results.flatMap((r) => (r.transferIds ?? []).map((id) => [id, r.description] as const)));
    const txUpdates = new Map(results.filter((r) => r.imported.kind === "conta" && !r.transferIds).map((r) => [r.imported.id as number, r]));
    const cardUpdates = new Map(results.filter((r) => r.imported.kind === "cartao").map((r) => [r.imported.id as string, r]));
    const removeTx = new Set(results.filter((r) => r.manual.kind === "conta").map((r) => r.manual.id as number));
    const removeCards = new Set(results.filter((r) => r.manual.kind === "cartao").map((r) => r.manual.id as string));
    // Reembolsos ligados ao lançamento manual passam a apontar para o lançamento do banco que ficou.
    const linkKey = (side: ReconcileResult["manual"]) => (side.kind === "conta" ? "t:" : "c:") + side.id;
    const relink = new Map(results.map((r) => [linkKey(r.manual), linkKey(r.imported)]));
    // Valores a receber acompanham a pessoa escolhida: vêm do lançamento (manual ou do banco) que tinha esse "pago por".
    const receivableFrom = (r: ReconcileResult) => {
      const find = (side: ReconcileResult["manual"]) => side.kind === "conta" ? transactions.find((t) => t.id === side.id) : cardEntries.find((e) => e.id === side.id);
      const source = [find(r.manual), find(r.imported)].find((item) => item && r.paidFor && item.paidFor === r.paidFor);
      return { receivableCents: source?.receivableCents, receivableShares: source?.receivableShares };
    };
    const nextTransactions = transactions.filter((item) => !removeTx.has(item.id)).map((original) => {
      const item = original.type !== "transfer" && original.reimbursesId && relink.has(original.reimbursesId) ? { ...original, reimbursesId: relink.get(original.reimbursesId) } : original;
      const transferName = transferNames.get(item.id);
      if (transferName !== undefined) return { ...item, displayDescription: transferName !== item.description ? transferName : undefined };
      const r = txUpdates.get(item.id);
      if (!r || item.type === "transfer") return item;
      const category = names(r.categoryId, r.subcategoryId);
      return { ...item, date: r.date, ...(category ?? {}), displayDescription: r.description !== item.description ? r.description : item.displayDescription, paidFor: r.paidFor || undefined, ...receivableFrom(r) };
    });
    const nextCards = cardEntries.filter((entry) => !removeCards.has(entry.id)).map((entry) => {
      const r = cardUpdates.get(entry.id);
      if (!r) return entry;
      return { ...entry, purchaseDate: r.date !== entry.date ? r.date : entry.purchaseDate, description: r.description, categoryId: r.categoryId ?? entry.categoryId, subcategoryId: r.subcategoryId ?? entry.subcategoryId, paidFor: r.paidFor || undefined, ...receivableFrom(r), reviewed: true };
    });
    commitWithUndo(results.length === 1 ? "Lançamento conciliado." : results.length + " lançamentos conciliados.", {
      transactions: nextTransactions,
      cards: nextCards,
      locked: Array.from(new Set([...lockedTransactionIds.filter((id) => !removeTx.has(id)), ...Array.from(txUpdates.keys())])),
    });
  }
  function setTransactionLock(ids: number[], locked: boolean) {
    const next = locked ? Array.from(new Set([...lockedTransactionIds, ...ids])) : lockedTransactionIds.filter(id => !ids.includes(id));
    if (ids.length > 1) commitWithUndo(ids.length + (locked ? " lançamento(s) conferido(s)." : " lançamento(s) reaberto(s)."), { locked: next });
    else setLockedTransactionIds(next);
    setSelectedTransactionIds([]);
    setEditId(null);
  }
  const [categories, setCategories] = useState<Category[]>(mergeExcelCategories(initialCategories));
  const [descriptionRules,setDescriptionRules]=useState<DescriptionRule[]>([]);
  const [categoryScreen,setCategoryScreen]=useState<"categories"|"rules">("categories");
  function deleteCategoryWithTransfer(sourceCategoryId:string,sourceSubcategoryId:string|null,targetCategoryId:string,targetSubcategoryId:string){
    const target=categories.find(c=>c.id===targetCategoryId);
    const sub=target?.subcategories.find(x=>x.id===targetSubcategoryId);
    const source=categories.find(c=>c.id===sourceCategoryId);
    if(!target||!sub||!source||target.type!==source.type)return;
    setTransactions(current=>current.map(t=>{
      const matches=sourceSubcategoryId
        ?t.subcategoryId===sourceSubcategoryId
        :t.categoryId===sourceCategoryId||source.subcategories.some(x=>x.id===t.subcategoryId);
      return matches?{...t,categoryId:target.id,subcategoryId:sub.id,group:target.name,subcategory:sub.name}:t;
    }));
    // Compras do cartão também são movidas: antes ficavam apontando para a categoria excluída.
    setCardEntries(current=>current.map(entry=>{
      const matches=sourceSubcategoryId
        ?entry.subcategoryId===sourceSubcategoryId
        :entry.categoryId===sourceCategoryId||source.subcategories.some(x=>x.id===entry.subcategoryId);
      return matches?{...entry,categoryId:target.id,subcategoryId:sub.id}:entry;
    }));
    setDescriptionRules(current=>current.map(rule=>{
      const matches=sourceSubcategoryId?rule.subcategoryId===sourceSubcategoryId:rule.categoryId===sourceCategoryId;
      return matches?{...rule,categoryId:target.id,subcategoryId:sub.id}:rule;
    }));
    setCategories(current=>sourceSubcategoryId?current.map(c=>c.id===sourceCategoryId?{...c,subcategories:c.subcategories.filter(x=>x.id!==sourceSubcategoryId)}:c):current.filter(c=>c.id!==sourceCategoryId));
  }

  function reclassifyByDescriptionRules(){
    const candidates=transactions.filter(t=>t.type!=="transfer"&&!t.internalTransferPairId&&t.source!=="manual"&&!lockedTransactionIds.includes(t.id));
    const updates=candidates.map(t=>{
      const rule=matchDescriptionRule(t.description,descriptionRules,categories,t.date);
      const category=categories.find(c=>c.id===rule?.categoryId);
      const subcategory=category?.subcategories.find(x=>x.id===rule?.subcategoryId);
      // Preserve the transaction type and its account linkage.
      if(!category||!subcategory||category.type!==t.type)return null;
      if(t.categoryId===category.id&&t.subcategoryId===subcategory.id)return null;
      return {id:t.id,categoryId:category.id,subcategoryId:subcategory.id,group:category.name,subcategory:subcategory.name};
    }).filter((x):x is NonNullable<typeof x>=>x!==null);
    const cardUpdates=cardEntries.filter(entry=>!entry.reviewed).map(entry=>{
      const classified=classifyCardByDescription(entry,descriptionRules,categories);
      return classified.categoryId!==entry.categoryId || classified.subcategoryId!==entry.subcategoryId ? classified : null;
    }).filter((entry):entry is CardEntry=>entry!==null);
    if(!updates.length && !cardUpdates.length){window.alert("Nenhum lançamento ou compra de cartão precisa de reclassificação pelas regras atuais.");return;}
    if(!window.confirm("Reclassificar "+updates.length+" lançamentos bancários e "+cardUpdates.length+" compras de cartão com as regras atuais? As categorias anteriores serão substituídas quando houver regra válida. Valores, contas e transferências serão preservados."))return;
    const byId=new Map(updates.map(x=>[x.id,x]));
    if(updates.length)setTransactions(current=>current.map(t=>{
      const update=byId.get(t.id);
      return update?{...t,...update}:t;
    }));
    if(cardUpdates.length){
      const cardById=new Map(cardUpdates.map(entry=>[entry.id,entry]));
      setCardEntries(current=>current.map(entry=>cardById.get(entry.id)??entry));
    }
    window.alert(updates.length+" lançamentos bancários e "+cardUpdates.length+" compras de cartão reclassificados. Aguarde a confirmação de salvamento no Supabase.");
  }

  const [cardEntries, setCardEntries] = useState<CardEntry[]>([]);
  const [cards, setCards] = useState<CreditCard[]>(() => sanitizeCards(undefined, []));
  const [importDestinations, setImportDestinations] = useState<DestinationMemory>({});
  /** Cadastro de cartões: um cartão renomeado leva junto os lançamentos (já em nextEntries) e o destino lembrado na Central. */
  function changeCards(nextCards: CreditCard[], nextEntries?: CardEntry[]) {
    if (nextCards.length === cards.length) {
      const renames = new Map(cards.map((card, index) => [card.name, nextCards[index].name] as const).filter(([from, to]) => from !== to));
      if (renames.size) setImportDestinations((memory) => Object.fromEntries(Object.entries(memory).map(([key, value]) => [key, value.startsWith("c:") && renames.has(value.slice(2)) ? "c:" + renames.get(value.slice(2)) : value])));
    }
    setCards(nextCards);
    if (nextEntries) setCardEntries(nextEntries);
  }
  const [pendingTransactions, setPendingTransactions] = useState<Transaction[]>([]);
  const [transactionTab, setTransactionTab] = useState<"all" | "pending" | "transfers">("all");
  const [transactionTypeFilter, setTransactionTypeFilter] = useState<"all" | "income" | "expense" | "transfer" | "uncategorized">("all");
  const [transactionMonthFilter, setTransactionMonthFilter] = useState("");
  const [rejectedTransferPairs, setRejectedTransferPairs] = useState<string[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const legacyInvestmentsPending = useRef(false);
  // Itens de extrato excluídos ou descartados por você: a importação do Drive não os traz de volta.
  const [dismissedImportKeys, setDismissedImportKeys] = useState<string[]>([]);
  const [familyAssumptions, setFamilyAssumptions] = useState<FamilyAssumptions>({});
  /** Tetos do Orçamento; null enquanto você não edita (a tela mostra os valores sugeridos). */
  const [budget, setBudget] = useState<Budget | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionState>(emptySubscriptions);
  function dismissImported(item: Transaction) {
    const key = importDismissKey(item);
    if (key) setDismissedImportKeys((current) => current.includes(key) ? current : [...current, key]);
  }
  /** Chave que impede o lançamento importado excluído de voltar na próxima importação. */
  function importDismissKey(item: Transaction): string | undefined {
    if (item.type === "transfer" || item.source !== "ofx") return undefined;
    const isCaixa = accounts.find((account) => account.id === item.accountId)?.name.toLocaleUpperCase("pt-BR") === "CAIXA";
    const externalId = isCaixa && isLegacyCaixaId(item.externalId) ? caixaImportId(item.date, item.externalId!, item.amountCents, 1) : item.externalId;
    return externalId ? ofxImportKey(item.accountId, externalId) : item.importHash?.startsWith("ofx-sem-id:") || item.importHash?.startsWith("caixa-pdf:") ? item.importHash : undefined;
  }
  function classifyImported(item: Transaction): Transaction {
    if (item.type === "transfer") return item;
    const rule = matchDescriptionRule(item.description, descriptionRules, categories, item.date);
    const category = categories.find((c) => c.id === rule?.categoryId);
    const subcategory = category?.subcategories.find((x) => x.id === rule?.subcategoryId);
    if (category && subcategory && category.type === item.type) return { ...item, categoryId: category.id, subcategoryId: subcategory.id, group: category.name, subcategory: subcategory.name };
    return classifyExcelTransaction(item, categories);
  }
  const transferPairKey = (a: number, b: number) => [a, b].sort((x, y) => x - y).join(":");
  function transactionsWithTransferPair(outgoingId: number, incomingId: number) {
    const pairId = "internal:" + transferPairKey(outgoingId, incomingId);
    return transactions.map((item) =>
      item.id === outgoingId || item.id === incomingId ? { ...item, internalTransferPairId: pairId, categoryId: undefined, subcategoryId: undefined, group: "Transferências", subcategory: "Transferência entre contas", isReimbursement: false } : item
    );
  }
  function confirmTransferPair(outgoingId: number, incomingId: number) {
    commitWithUndo("Transferência vinculada.", { transactions: transactionsWithTransferPair(outgoingId, incomingId) });
  }
  function rejectTransferPair(outgoingId: number, incomingId: number) {
    setRejectedTransferPairs((current) => [...current, transferPairKey(outgoingId, incomingId)]);
  }
  // Pares de Pix/TED entre suas contas: indexados por valor, e só recalculados quando os lançamentos mudam.
  const transferSuggestions = useMemo(() => {
    const isTransferText = (text: string) => /transfer[eê]ncia|\bpix\b|ted|doc/i.test(text);
    const day = (date: string) => Date.parse(date + "T12:00:00Z");
    const near = (a: string, b: string) => Math.abs(day(a) - day(b)) <= 3 * 86400000;
    const byAmount = (type: "income" | "expense") => {
      const map = new Map<number, Transaction[]>();
      for (const item of transactions) if (item.type === type && !item.internalTransferPairId && isTransferText(item.description)) map.set(item.amountCents, [...(map.get(item.amountCents) ?? []), item]);
      return map;
    };
    const incomes = byAmount("income"), expenses = byAmount("expense");
    const rejected = new Set(rejectedTransferPairs);
    const out: { outgoing: Extract<Transaction, { type: "expense" }>; incoming: Extract<Transaction, { type: "income" }> }[] = [];
    for (const list of Array.from(expenses.values())) for (const outgoing of list) {
      if (outgoing.type !== "expense") continue;
      const candidates = (incomes.get(outgoing.amountCents) ?? []).filter((incoming) => incoming.type === "income" && incoming.accountId !== outgoing.accountId && near(incoming.date, outgoing.date));
      if (candidates.length !== 1 || candidates[0].type !== "income") continue;
      const incoming = candidates[0];
      if (rejected.has(transferPairKey(outgoing.id, incoming.id))) continue;
      if ((expenses.get(incoming.amountCents) ?? []).filter((item) => item.type === "expense" && item.accountId !== incoming.accountId && near(item.date, incoming.date)).length !== 1) continue;
      out.push({ outgoing, incoming });
    }
    // Mesma ordem de antes: a dos lançamentos.
    const order = new Map(transactions.map((item, index) => [item.id, index]));
    return out.sort((a, b) => order.get(a.outgoing.id)! - order.get(b.outgoing.id)!);
  }, [transactions, rejectedTransferPairs]);

  const [transactionColumnFilters, setTransactionColumnFilters] = useState({ date: "", description: "", category: "", amount: "" });
  const [transactionSearch, setTransactionSearch] = useState("");
  // Vindo do relatório: mostra exatamente os lançamentos que compõem um valor.
  const [reportFocus, setReportFocus] = useState<{ label: string; transactionIds: number[]; cardIds: string[]; from?: "Relatórios" | "Orçamento" } | null>(null);
  /** Edição feita direto na janela de lançamentos do relatório: classifica e marca como conferido. */
  function editFromReport(target: ReportEditTarget, changes: { categoryId: string; subcategoryId: string; displayDescription?: string }) {
    const category = categories.find((item) => item.id === changes.categoryId);
    const subcategory = category?.subcategories.find((item) => item.id === changes.subcategoryId);
    if (!category || !subcategory) return;
    if (target.kind === "cartao") {
      setCardEntries((current) => current.map((entry) => entry.id === target.id ? { ...entry, categoryId: category.id, subcategoryId: subcategory.id, reviewed: true } : entry));
      return;
    }
    // Reembolso e repasse continuam como estão: a lista de categorias oferecida já é a do lado em que aparecem no relatório.
    setTransactions((current) => current.map((item) => item.id === target.id && item.type !== "transfer" ? {
      ...item, categoryId: category.id, subcategoryId: subcategory.id, group: category.name, subcategory: subcategory.name,
      displayDescription: changes.displayDescription && changes.displayDescription !== item.description ? changes.displayDescription : undefined,
    } : item));
    setLockedTransactionIds((current) => Array.from(new Set([...current, target.id])));
  }
  function openFromReport(target: "all" | "transactions" | "cards", label: string, transactionIds: number[], cardIds: string[], from: "Relatórios" | "Orçamento" = "Relatórios") {
    setReportFocus({ label, transactionIds, cardIds, from });
    setReconciliationFilter("all"); setTransactionTypeFilter("all"); setTransactionMonthFilter("");
    setTransactionColumnFilters({ date: "", description: "", category: "", amount: "" });
    setTransactionTab("all"); setSelectedTransactionIds([]); setSelectedAccountId(null);
    setActive(target === "all" ? "Lançamentos" : target === "transactions" ? "Lançamentos · Extratos" : "Lançamentos · Cartões");
    window.scrollTo({ top: 0 });
  }
  const [transactionSort, setTransactionSort] = useState<"date" | "description" | "category" | "amount">("date");
  const [transactionSortDirection, setTransactionSortDirection] = useState<"asc" | "desc">("desc");
  function changeTransactionSort(column: "date" | "description" | "category" | "amount") {
    if (transactionSort === column) setTransactionSortDirection(current => current === "asc" ? "desc" : "asc");
    else { setTransactionSort(column); setTransactionSortDirection(column === "date" ? "desc" : "asc"); }
  }
  // A busca filtra numa prioridade mais baixa: digitar não espera a lista inteira se refazer.
  const deferredTransactionSearch = useDeferredValue(transactionSearch);
  // Lista mais leve: 100 por vez; qualquer mudança de filtro, busca ou ordem volta para os primeiros 100.
  const [extratosLimit, setExtratosLimit] = useState({ key: "", count: 100 });
  // Texto de busca de cada lançamento, montado uma vez quando os lançamentos ou as categorias mudam (não a cada letra).
  const transactionSearchText = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    return new Map(transactions.map((item) => {
      const category = item.categoryId ? byId.get(item.categoryId) : undefined;
      return [item.id, normalizeKey([item.displayDescription || item.description, item.description, category?.name || item.group, category?.subcategories.find(sub => sub.id === item.subcategoryId)?.name || item.subcategory, item.paidFor, displayDate(item.date), formatCents(Math.abs(item.amountCents))].filter(Boolean).join(" "))];
    }));
  }, [transactions, categories]);
  const filteredTransactions = useMemo(() => {
  const focusIds = reportFocus ? new Set(reportFocus.transactionIds) : null;
  const searchText = transactionSearchText;
  const searchWords = deferredTransactionSearch.trim() ? normalizeKey(deferredTransactionSearch.trim()).split(/\s+/) : [];
  return transactions.filter((item) =>
    (!focusIds || focusIds.has(item.id)) &&
    (reconciliationFilter === "all" || (reconciliationFilter === "locked" ? lockedSet.has(item.id) : !lockedSet.has(item.id))) &&
    (transactionTypeFilter === "all" || (transactionTypeFilter === "uncategorized" ? (!classificationOk(item, categories) || normalizeKey(item.group) === "outros" || normalizeKey(item.subcategory) === "outros") : transactionTypeFilter === "transfer" ? (item.type === "transfer" || Boolean(item.internalTransferPairId)) : item.type === transactionTypeFilter)) &&
    (!transactionMonthFilter || item.date.startsWith(transactionMonthFilter)) &&
    // Pesquisa única, igual à dos cartões: descrição, categoria, subcategoria, data (DD/MM) e valor, todas as palavras.
    (!searchWords.length || searchWords.every(word => (searchText.get(item.id) ?? "").includes(word))) &&
    (!transactionColumnFilters.date || displayDate(item.date).toLocaleLowerCase("pt-BR").includes(transactionColumnFilters.date.toLocaleLowerCase("pt-BR")) || item.date.includes(transactionColumnFilters.date)) &&
    (!transactionColumnFilters.description || normalizeKey(item.displayDescription || item.description).includes(normalizeKey(transactionColumnFilters.description))) &&
    (!transactionColumnFilters.category || normalizeKey([categories.find(c => c.id === item.categoryId)?.name || item.group, categories.find(c => c.id === item.categoryId)?.subcategories.find(sub => sub.id === item.subcategoryId)?.name || item.subcategory].join(" ")).includes(normalizeKey(transactionColumnFilters.category))) &&
    (!transactionColumnFilters.amount.trim() || (() => { const raw = transactionColumnFilters.amount.trim().replace(/\s|R\$/gi, ""); const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw; if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) return false; const cents = Math.abs(item.amountCents); const formatted = (cents / 100).toFixed(2).replace(".", ","); const input = raw.replace(/\./g, ""); return formatted.startsWith(input) || (input.includes(",") && cents === Math.round(Number(normalized) * 100)); })())
  ).sort((a, b) => {
    const direction = transactionSortDirection === "asc" ? 1 : -1;
    if (transactionSort === "amount") return (a.amountCents - b.amountCents || a.id - b.id) * direction;
    // Data AAAA-MM-DD compara direto como texto, bem mais rápido que a comparação por idioma.
    if (transactionSort === "date") return (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id) * direction;
    const value = (item: Transaction) => transactionSort === "description" ? (item.displayDescription || item.description) : [categories.find(c => c.id === item.categoryId)?.name || item.group, categories.find(c => c.id === item.categoryId)?.subcategories.find(sub => sub.id === item.subcategoryId)?.name || item.subcategory].join(" ");
    return (value(a).localeCompare(value(b), "pt-BR", { sensitivity: "base" }) || a.id - b.id) * direction;
  });
  }, [transactions, transactionSearchText, reportFocus, reconciliationFilter, lockedSet, transactionTypeFilter, transactionMonthFilter, deferredTransactionSearch, categories, transactionColumnFilters, transactionSort, transactionSortDirection]);
  const extratosKey = [reportFocus?.label, reconciliationFilter, transactionTypeFilter, transactionMonthFilter, deferredTransactionSearch, JSON.stringify(transactionColumnFilters), transactionSort, transactionSortDirection].join("|");
  const extratosShown = extratosLimit.key === extratosKey ? extratosLimit.count : 100;

  const [editId, setEditId] = useState<number | null>(null);
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editSubcategoryId, setEditSubcategoryId] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPaidFor, setEditPaidFor] = useState("");
  const [editIsReimbursement, setEditIsReimbursement] = useState(false);
  const [editIsPassThrough, setEditIsPassThrough] = useState(false);
  const [editAsTransfer, setEditAsTransfer] = useState(false);
  const [editTransferDestination, setEditTransferDestination] = useState("");
  const [editTransferMatchingIncome, setEditTransferMatchingIncome] = useState("");
  const [editTransferError, setEditTransferError] = useState("");
  const editItem = transactions.find((item) => item.id === editId);
  // Receita comum e repasse (despesa que abate uma receita) usam categorias de receita; despesa e reembolso, de despesa.
  const editCategories = categories.filter((item) => item.type === ((editItem?.type === "income" && !editIsReimbursement) || (editItem?.type === "expense" && editIsPassThrough) ? "income" : "expense"));
  /** Tipo das categorias oferecidas no editor (receita comum ou repasse: receita; despesa ou reembolso: despesa). */
  const editCategoryType: "income" | "expense" = (editItem?.type === "income" && !editIsReimbursement) || (editItem?.type === "expense" && editIsPassThrough) ? "income" : "expense";
  /** Cria (ou reaproveita, se já existir com outro nome de caixa) uma categoria e devolve o id. */
  function createCategory(name: string, type: "income" | "expense"): string {
    const existing = categories.find((item) => item.type === type && normalizeKey(item.name) === normalizeKey(name));
    if (existing) return existing.id;
    const id = "category-" + crypto.randomUUID();
    setCategories((current) => [...current, { id, name, type, subcategories: [] }]);
    return id;
  }
  /** Cria (ou reaproveita) uma subcategoria e devolve o id. */
  function createSubcategory(name: string, categoryId: string): string {
    const existing = categories.find((item) => item.id === categoryId)?.subcategories.find((item) => normalizeKey(item.name) === normalizeKey(name));
    if (existing) return existing.id;
    const id = "subcategory-" + crypto.randomUUID();
    setCategories((current) => current.map((item) => item.id === categoryId ? { ...item, subcategories: [...item.subcategories, { id, name }] } : item));
    return id;
  }
  const editCategory = editCategories.find((item) => item.id === editCategoryId);
  function startEdit(item: Transaction) {
    if (isTransactionLocked(item.id)) return;
    setEditId(item.id);
    setEditCategoryId(item.categoryId || "");
    setEditSubcategoryId(item.subcategoryId || "");
    setEditDescription(item.displayDescription || item.description);
    setEditPaidFor(item.paidFor || "");
    setEditIsReimbursement(item.type === "income" && item.isReimbursement === true);
    setEditIsPassThrough(item.type === "expense" && item.isPassThrough === true);
    setEditAsTransfer(item.type === "transfer");
    setEditTransferDestination(item.type === "transfer" ? String(item.toAccountId) : "");
    setEditTransferMatchingIncome("");
    setEditTransferError("");
  }
  function saveEdit() {
    if (editId === null || isTransactionLocked(editId)) { setEditId(null); return; }
    if ((editItem?.type === "income" || editItem?.type === "expense") && editAsTransfer && editItem.internalTransferPairId) {
      setEditTransferError("Este lançamento já está vinculado a outro como transferência. Desfaça o vínculo antes de convertê-lo, para não descontar o valor duas vezes.");
      return;
    }
    if (editItem?.type === "income" && editAsTransfer) {
      const external = editTransferDestination === "terceiros";
      const origin = external ? THIRD_PARTY_ACCOUNT_ID : Number(editTransferDestination);
      if (!external && (!accounts.some(account => account.id === origin) || origin === editItem.accountId)) { setEditTransferError("Selecione uma conta de origem diferente da conta de entrada."); return; }
      const matches = external ? [] : transactions.filter(item => item.type === "expense" && item.accountId === origin && item.amountCents === editItem.amountCents && !item.internalTransferPairId && Math.abs(Date.parse(item.date + "T12:00:00Z") - Date.parse(editItem.date + "T12:00:00Z")) <= 3 * 86400000);
      if (matches.length && !editTransferMatchingIncome) { setEditTransferError("Existe uma saída correspondente na conta de origem. Selecione-a para evitar duplicar o saldo."); return; }
      const outgoing = matches.find(item => String(item.id) === editTransferMatchingIncome);
      if (editTransferMatchingIncome && !outgoing) { setEditTransferError("A saída selecionada não está disponível."); return; }
      if (outgoing && isTransactionLocked(outgoing.id)) { setEditTransferError("Reabra a saída correspondente antes de conciliá-la."); return; }
      if (outgoing) {
        const pairId = "internal:" + transferPairKey(outgoing.id, editItem.id);
        setTransactions(current => current.map(item => item.id === outgoing.id || item.id === editItem.id ? { ...item, internalTransferPairId: pairId, isReimbursement: false } : item));
      } else {
        const source = editItem;
        setTransactions(current => current.map(item => item.id === source.id ? { ...source, type: "transfer" as const, fromAccountId: origin, toAccountId: source.accountId, group: "Transferência", subcategory: external ? THIRD_PARTY_LABEL : "Entre contas", categoryId: undefined, subcategoryId: undefined, isReimbursement: false, displayDescription: editDescription.trim() || undefined, paidFor: editPaidFor.trim() } : item));
      }
      setLockedTransactionIds(current => Array.from(new Set([...current, editId, ...(outgoing ? [outgoing.id] : [])])));
      setEditId(null);
      return;
    }
    if (editItem?.type === "expense" && editAsTransfer) {
      const external = editTransferDestination === "terceiros";
      const destination = external ? THIRD_PARTY_ACCOUNT_ID : Number(editTransferDestination);
      if (!external && (!accounts.some(account => account.id === destination) || destination === editItem.accountId)) { setEditTransferError("Selecione uma conta de destino diferente da origem."); return; }
      const matches = external ? [] : transactions.filter(item => item.type === "income" && item.accountId === destination && item.amountCents === editItem.amountCents && !item.internalTransferPairId && Math.abs(Date.parse(item.date + "T12:00:00Z") - Date.parse(editItem.date + "T12:00:00Z")) <= 3 * 86400000);
      if (matches.length && !editTransferMatchingIncome) { setEditTransferError("Existe uma entrada correspondente na conta de destino. Selecione-a para evitar duplicar o saldo."); return; }
      const incoming = matches.find(item => String(item.id) === editTransferMatchingIncome);
      if (editTransferMatchingIncome && !incoming) { setEditTransferError("A entrada selecionada não está mais disponível."); return; }
      if (incoming && isTransactionLocked(incoming.id)) { setEditTransferError("Reabra a entrada correspondente antes de conciliá-la."); return; }
      if (incoming) {
        const pairId = "internal:" + transferPairKey(editItem.id, incoming.id);
        setTransactions(current => current.map(item => item.id === editItem.id || item.id === incoming.id ? { ...item, internalTransferPairId: pairId } : item));
      } else {
        const source = editItem;
        setTransactions(current => current.map(item => item.id === source.id ? { ...source, type: "transfer" as const, fromAccountId: source.accountId, toAccountId: destination, group: "Transferência", subcategory: external ? THIRD_PARTY_LABEL : "Entre contas", categoryId: undefined, subcategoryId: undefined, displayDescription: editDescription.trim() || undefined, paidFor: editPaidFor.trim() } : item));
      }
      setLockedTransactionIds(current => Array.from(new Set([...current, editId, ...(incoming ? [incoming.id] : [])])));
      setEditId(null);
      return;
    }
    const category = editCategories.find((item) => item.id === editCategoryId);
    const subcategory = category?.subcategories.find((item) => item.id === editSubcategoryId);
    setTransactions((current) => current.map((item) => item.id === editId && !lockedTransactionIds.includes(item.id) ? { ...item,
      displayDescription: editDescription.trim() && editDescription.trim() !== item.description ? editDescription.trim() : undefined, paidFor: editPaidFor.trim(),
      isReimbursement: item.type === "income" ? editIsReimbursement : false,
      isPassThrough: item.type === "expense" && category?.type === "income" ? true : undefined,
      categoryId: category?.id, subcategoryId: subcategory?.id,
      group: category?.name || item.group, subcategory: subcategory?.name || (category ? "" : item.subcategory)
    } : item));
    setLockedTransactionIds(current => Array.from(new Set([...current, editId])));
    setEditId(null);
  }

  // Fonte única: Supabase. O localStorage só é lido uma vez para migrar investimentos antigos.
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");

  /** Aplica o estado vindo do Supabase. Retorna true quando a carga precisa ser gravada de volta (migração). */
  function applyLoadedState(stored: StoredState): boolean {
    let needsSave = false;
    const loadedCategories = mergeExcelCategories(normalizeCategories(stored.categories as Category[]));
    setAccounts(stored.accounts as Account[]);
    setCategories(loadedCategories);
    const migratedTransactions = migrateTransactions(stored.transactions as Transaction[], loadedCategories);
    if (migratedTransactions.some((item, index) => JSON.stringify(item) !== JSON.stringify((stored.transactions as Transaction[])[index]))) needsSave = true;
    setTransactions(migratedTransactions);
    setLockedTransactionIds(Array.isArray(stored.lockedTransactionIds) ? (stored.lockedTransactionIds as unknown[]).filter((id): id is number => typeof id === "number") : []);
    setDescriptionRules(Array.isArray(stored.descriptionRules) ? stored.descriptionRules as DescriptionRule[] : []);
    const loadedCardEntries = Array.isArray(stored.cardEntries) ? stored.cardEntries as CardEntry[] : [];
    setCardEntries(loadedCardEntries);
    setCards(sanitizeCards(stored.cards, loadedCardEntries.map((entry) => entry.card)));
    // Destinos da Central de Importações: os gravados valem; os que só este aparelho lembrava entram junto.
    const storedDestinations = sanitizeDestinationMemory(stored.importDestinations);
    const localOnly = Object.entries(readLegacyMemory()).filter(([key]) => !(key in storedDestinations));
    setImportDestinations(localOnly.length ? { ...storedDestinations, ...Object.fromEntries(localOnly) } : storedDestinations);
    if (localOnly.length) needsSave = true;
    setPendingTransactions(Array.isArray(stored.pendingTransactions) ? stored.pendingTransactions as Transaction[] : []);
    setRejectedTransferPairs(Array.isArray(stored.rejectedTransferPairs) ? stored.rejectedTransferPairs as string[] : []);
    setFamilyAssumptions(sanitizeFamilyAssumptions(stored.familyAssumptions));
    setBudget(sanitizeBudget(stored.budget));
    setSubscriptions(sanitizeSubscriptions(stored.subscriptions));
    setDismissedImportKeys(Array.isArray(stored.dismissedImportKeys) ? (stored.dismissedImportKeys as unknown[]).filter((key): key is string => typeof key === "string") : []);
    const cloudInvestments = Array.isArray(stored.investments) ? stored.investments as Investment[] : [];
    const legacyInvestments = readLegacyInvestments();
    if (!cloudInvestments.length && legacyInvestments.length) {
      // Migração única: investimentos que estavam só neste navegador vão para o Supabase.
      setInvestments(legacyInvestments);
      legacyInvestmentsPending.current = true;
      needsSave = true;
    } else {
      setInvestments(cloudInvestments);
    }
    return needsSave;
  }

  function afterCloudSave() {
    if (legacyInvestmentsPending.current) {
      // Já confirmados no banco: arquiva a cópia local para não ser migrada de novo.
      legacyInvestmentsPending.current = false;
      try { const raw = window.localStorage.getItem(LEGACY_INVESTMENTS_KEY); if (raw) { window.localStorage.setItem(LEGACY_INVESTMENTS_KEY + "-migrado", raw); window.localStorage.removeItem(LEGACY_INVESTMENTS_KEY); } } catch {}
    }
  }

  const cloudPayload = JSON.stringify({accounts,transactions,categories,descriptionRules,cardEntries,cards,importDestinations,pendingTransactions,rejectedTransferPairs,lockedTransactionIds,investments,dismissedImportKeys,familyAssumptions,...(budget?{budget}:{}),...(subscriptions.items.length||subscriptions.dismissed.length?{subscriptions}:{})});
  const cloud = useCloudState({ token: cloudToken, payload: cloudPayload, applyLoaded: applyLoadedState, onSaved: afterCloudSave });
  const { loaded: storageLoaded, status: cloudStatus, setStatus: setCloudStatus, error: cloudError, blocked: cloudBlocked } = cloud;

  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
  const selectedAccount = accounts.find((account) => account.id === selectedAccountId) ?? null;

  // Formulário de contas
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState("Conta corrente");
  const [accountExcludeFromTotal, setAccountExcludeFromTotal] = useState(false);
  const [balanceMethod, setBalanceMethod] = useState("manual");
  const [initialBalance, setInitialBalance] = useState("");
  const [openingBalanceDate, setOpeningBalanceDate] = useState(todayISO());
  const [accountError, setAccountError] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);

  // Formulário de lançamentos
  const [showTransactionForm, setShowTransactionForm] = useState(false);
  const [transactionType, setTransactionType] =
    useState<TransactionType>("expense");
  const [transactionDate, setTransactionDate] = useState(todayISO());
  const [transactionDescription, setTransactionDescription] = useState("");
  const [transactionAmount, setTransactionAmount] = useState("");
  const [transactionAccount, setTransactionAccount] = useState("1");
  const [transferDestination, setTransferDestination] = useState("2");
  const [transactionGroup, setTransactionGroup] = useState("");
  const [transactionSubcategory, setTransactionSubcategory] = useState("");
  const [paidFor, setPaidFor] = useState("");
  /** Novo lançamento de receita marcado como reembolso: usa categorias de despesa e pode apontar a despesa reembolsada. */
  const [newIsReimbursement, setNewIsReimbursement] = useState(false);
  const [newReimbursesId, setNewReimbursesId] = useState("");
  const [transactionError, setTransactionError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"debit" | "credit">("debit");
  const [selectedCreditCard, setSelectedCreditCard] = useState<CardEntry["card"]>("Nubank Crédito");
  const creditCard = cards.find((card) => card.name === selectedCreditCard) ?? cards[0];
  const [installmentCount, setInstallmentCount] = useState(1);
  const [invoiceCompetenceOverride, setInvoiceCompetenceOverride] = useState("");
  const [isInstallment, setIsInstallment] = useState(false);
  // Fatura sugerida: pelo dia do fechamento do cartão, quando cadastrado; senão, o mês seguinte ao da compra.
  const suggestedInvoice = firstInvoiceMonth(creditCard, transactionDate);
  const suggestedCompetence = suggestedInvoice ? String(suggestedInvoice.monthIndex + 1).padStart(2, "0") + String(suggestedInvoice.year) : "";
  const invoiceCompetence = invoiceCompetenceOverride || suggestedCompetence;


// Contas marcadas como "não somar no meu saldo" (dinheiro de outras pessoas) ficam fora do total.
const totalBalanceCents = calculateTotalBalance(
  accounts.filter((account) => !account.excludeFromTotal),
  transactions
);
const excludedAccountNames = accounts.filter((account) => account.excludeFromTotal).map((account) => account.name);

const accountsWithBalance = accounts.filter(
  (account) =>
    account.openingBalanceCents !== null &&
    account.openingBalanceDate !== null
).length;


  // Resumo de Extratos: só o que está na lista (filtros, mês e busca valem também para os totais).
  const totals = useMemo(() => calculateTransactionTotals(filteredTransactions), [filteredTransactions]);
  // Investimentos com valor atual informado (os que aguardam movimentações ainda não têm saldo).
  const investedCents = investments.reduce((sum, item) => sum + (item.awaitingMovements ? 0 : item.currentCents), 0);
  // Relatórios: extratos + compras do cartão (o pagamento da fatura continua como transferência, sem contar duas vezes).
  const reportTransactions = useMemo(() => [...transactions.filter((item) => !item.ignored), ...cardEntriesForReports(cardEntries, categories)], [transactions, cardEntries, categories]);
  const reportClassified = useMemo(() => classifyForReport(reportTransactions, categories), [reportTransactions, categories]);
  const currentMonthKey = (() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); })();
  const [overviewMonth, setOverviewMonth] = useState(currentMonthKey);
  /** Aviso no rodapé com "Desfazer": guarda o estado anterior das fatias alteradas e só desfaz se nada mudou depois. */
  type UndoSlices = { transactions?: Transaction[]; locked?: number[]; cards?: CardEntry[]; dismissed?: string[] };
  const [toast, setToast] = useState<{ key: number; message: string; before?: UndoSlices; after?: UndoSlices } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(current => current?.key === toast.key ? null : current), toast.after ? 9000 : 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const notify = (message: string) => setToast({ key: Date.now(), message });
  function commitWithUndo(message: string, after: UndoSlices) {
    const before: UndoSlices = {};
    if (after.transactions) { before.transactions = transactions; setTransactions(after.transactions); }
    if (after.locked) { before.locked = lockedTransactionIds; setLockedTransactionIds(after.locked); }
    if (after.cards) { before.cards = cardEntries; setCardEntries(after.cards); }
    if (after.dismissed) { before.dismissed = dismissedImportKeys; setDismissedImportKeys(after.dismissed); }
    setToast({ key: Date.now(), message, before, after });
  }
  function undoLast() {
    if (!toast?.before || !toast.after) return;
    const { before, after } = toast;
    const untouched = (!after.transactions || after.transactions === transactions) && (!after.locked || after.locked === lockedTransactionIds) && (!after.cards || after.cards === cardEntries) && (!after.dismissed || after.dismissed === dismissedImportKeys);
    if (!untouched) { notify("Não deu para desfazer: houve outra alteração depois desta. Ajuste à mão."); return; }
    if (before.transactions) setTransactions(before.transactions);
    if (before.locked) setLockedTransactionIds(before.locked);
    if (before.cards) setCardEntries(before.cards);
    if (before.dismissed) setDismissedImportKeys(before.dismissed);
    notify("Desfeito.");
  }

  // Importações (Central de Importações e Drive): só entra o que ainda não existe.
  function addImportedTransactions(items: Transaction[]) { setTransactions((current) => { const known = new Set(current.map((t) => t.importHash).filter(Boolean)); return [...current, ...items.filter((item) => !known.has(item.importHash)).map(classifyImported).map(withSubscription)]; }); }
  /** Cobrança nova de assinatura ativa já chega com a categoria e a divisão da assinatura. */
  function withSubscription<T extends Transaction | CardEntry>(item: T): T {
    const isCard = "card" in item;
    if (!isCard && (item as Transaction).type !== "expense") return item;
    const sub = subscriptionFor(isCard ? "cartao" : "conta", item.description, item.date.slice(0, 7), subscriptions);
    if (!sub) return item;
    const next = applyToCharge(item, { ...sub, people: sub.people?.length ? sub.people : undefined }, item.date.slice(0, 7), Boolean(sub.categoryId));
    if (isCard || !sub.categoryId) return next;
    const category = categories.find((c) => c.id === sub.categoryId);
    const subName = category?.subcategories.find((x) => x.id === sub.subcategoryId)?.name;
    return category && subName ? { ...next, group: category.name, subcategory: subName } : next;
  }
  function addPendingTransactions(items: Transaction[]) { setPendingTransactions((current) => { const known = new Set(current.map((t) => t.importHash)); return [...current, ...items.filter((item) => !known.has(item.importHash))]; }); }
  function addImportedCards(items: CardEntry[]) { setCardEntries(current=>[...current,...items.filter(item=>!current.some(entry=>entry.importKey===item.importKey)).map(item=>withSubscription(classifyCardByDescription(item,descriptionRules,categories)))]); }
  const overviewTotals = useMemo(() => monthReportTotals(reportClassified, overviewMonth, familyAssumptions), [reportClassified, overviewMonth, familyAssumptions]);
  const shiftOverviewMonth = (delta: number) => setOverviewMonth(current => { const [y, m] = current.split("-").map(Number); const d = new Date(y, m - 1 + delta, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); });
  const overviewMonthLabel = (() => { const [y, m] = overviewMonth.split("-").map(Number); const text = new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return text.charAt(0).toUpperCase() + text.slice(1); })();


  function exportBackup() {
    if (!storageLoaded) return;
    const payload = {
      app: "moneo-finance",
      version: 2,
      exportedAt: new Date().toISOString(),
      accounts,
      transactions,
      categories,
      cardEntries,
      cards,
      importDestinations,
      pendingTransactions,
      descriptionRules,
      rejectedTransferPairs,
      lockedTransactionIds,
      investments,
      dismissedImportKeys,
      familyAssumptions,
      ...(budget ? { budget } : {}),
      ...(subscriptions.items.length || subscriptions.dismissed.length ? { subscriptions } : {}),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `moneo-backup-${todayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setBackupError("");
    setBackupMessage("Backup gerado com conferências, regras e investimentos. Guarde o arquivo em um local seguro.");
  }

  async function importBackup(file: File | undefined) {
    if (!file || !storageLoaded) return;
    setBackupError("");
    setBackupMessage("");
    try {
      cloud.assertCanRestore();
      if (file.size > 10 * 1024 * 1024) throw new Error("O arquivo excede 10 MB.");
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object") throw new Error("Arquivo inválido.");
      const data = parsed as Record<string, unknown>;
      // Formatos aceitos: backup do app (versões 1 e 2) e backup da tela de migração (cópia do navegador).
      const isAppBackup = data.app === "moneo-finance" && (data.version === 1 || data.version === 2);
      const isMigrationBackup = data.format === "moneo-finance-v1" && data.payload !== null && typeof data.payload === "object";
      if (isMigrationBackup) Object.assign(data, data.payload as Record<string, unknown>);
      if ((!isAppBackup && !isMigrationBackup) ||
          !Array.isArray(data.accounts) || !Array.isArray(data.transactions) ||
          !Array.isArray(data.categories)) {
        throw new Error("Este arquivo não é um backup compatível do MONEO.");
      }
      const validAccounts = data.accounts.every((item: unknown) => {
        if (!item || typeof item !== "object") return false;
        const a = item as Record<string, unknown>;
        return typeof a.id === "number" && typeof a.name === "string" &&
          (a.openingBalanceCents === null || typeof a.openingBalanceCents === "number") &&
          (a.openingBalanceDate === null || typeof a.openingBalanceDate === "string");
      });
      const validCategories = data.categories.every((item: unknown) => {
        if (!item || typeof item !== "object") return false;
        const c = item as Record<string, unknown>;
        return typeof c.id === "string" && typeof c.name === "string" &&
          ["income", "expense", "transfer"].includes(String(c.type)) &&
          Array.isArray(c.subcategories) && c.subcategories.every((sub: unknown) =>
            typeof sub === "string" ||
            (sub !== null && typeof sub === "object" &&
              typeof (sub as { id?: unknown }).id === "string" &&
              typeof (sub as { name?: unknown }).name === "string")
          );
      });
      const validTransactions = data.transactions.every((item: unknown) => {
        if (!item || typeof item !== "object") return false;
        const t = item as Record<string, unknown>;
        return typeof t.id === "number" && typeof t.date === "string" &&
          typeof t.description === "string" && typeof t.amountCents === "number" &&
          Number.isFinite(t.amountCents) && t.amountCents >= 0 &&
          ["income", "expense", "transfer"].includes(String(t.type)) &&
          typeof t.group === "string" && typeof t.subcategory === "string" &&
          (t.type === "transfer"
            ? typeof t.fromAccountId === "number" && typeof t.toAccountId === "number"
            : typeof t.accountId === "number");
      });
      const validCardEntries = data.cardEntries === undefined || (Array.isArray(data.cardEntries) && data.cardEntries.every((item: unknown) => {
        if (!item || typeof item !== "object") return false;
        const c = item as Record<string, unknown>;
        return typeof c.id === "string" && typeof c.card === "string" && c.card.trim() !== "" &&
          typeof c.date === "string" && typeof c.description === "string" &&
          typeof c.amountCents === "number" && Number.isSafeInteger(c.amountCents) && typeof c.importKey === "string";
      }));
      const validRules = data.descriptionRules === undefined || (Array.isArray(data.descriptionRules) && data.descriptionRules.every((item: unknown) => {
        if (!item || typeof item !== "object") return false;
        const r = item as Record<string, unknown>;
        return typeof r.id === "string" && typeof r.term === "string" && typeof r.categoryId === "string" && typeof r.subcategoryId === "string";
      }));
      const validRejected = data.rejectedTransferPairs === undefined || (Array.isArray(data.rejectedTransferPairs) && data.rejectedTransferPairs.every((item: unknown) => typeof item === "string"));
      const validLocked = data.lockedTransactionIds === undefined || (Array.isArray(data.lockedTransactionIds) && data.lockedTransactionIds.every((item: unknown) => typeof item === "number"));
      const validPending = data.pendingTransactions === undefined || Array.isArray(data.pendingTransactions);
      const validInvestments = data.investments === undefined || Array.isArray(data.investments);
      if (!validAccounts || !validCategories || !validTransactions || !validCardEntries || !validRules || !validRejected || !validLocked || !validPending || !validInvestments) {
        throw new Error("O backup contém registros inválidos.");
      }
      const missing = [
        data.lockedTransactionIds === undefined && "conferências",
        data.descriptionRules === undefined && "regras por descrição",
        data.rejectedTransferPairs === undefined && "transferências recusadas",
      ].filter(Boolean);
      const warning = missing.length ? `\n\nAtenção: este arquivo não contém ${missing.join(", ")}. Esses itens ficarão vazios após a restauração.` : "";
      const investmentsNote = data.investments === undefined ? "\n\nO arquivo não tem investimentos; os investimentos atuais serão mantidos." : "";
      if (!window.confirm(`Restaurar este backup? Isso substituirá TODOS os dados do MONEO no Supabase (contas, categorias, lançamentos, cartões e conferências). Baixe um backup atual antes de continuar.${warning}${investmentsNote}`)) return;
      const restoredCategories = mergeExcelCategories(normalizeCategories(data.categories as Category[]));
      const restoredTransactions = migrateTransactions(data.transactions as Transaction[], restoredCategories);
      const restored = {
        accounts: data.accounts as Account[],
        transactions: restoredTransactions,
        categories: restoredCategories,
        descriptionRules: (data.descriptionRules ?? []) as DescriptionRule[],
        cardEntries: (data.cardEntries ?? []) as CardEntry[],
        cards: sanitizeCards(data.cards, ((data.cardEntries ?? []) as CardEntry[]).map((entry) => entry.card)),
        importDestinations: data.importDestinations === undefined ? importDestinations : sanitizeDestinationMemory(data.importDestinations),
        pendingTransactions: (data.pendingTransactions ?? []) as Transaction[],
        rejectedTransferPairs: (data.rejectedTransferPairs ?? []) as string[],
        lockedTransactionIds: (data.lockedTransactionIds ?? []) as number[],
        investments: (Array.isArray(data.investments) ? data.investments : investments) as Investment[],
        dismissedImportKeys: (Array.isArray(data.dismissedImportKeys) ? data.dismissedImportKeys.filter((key: unknown): key is string => typeof key === "string") : []) as string[],
        familyAssumptions: sanitizeFamilyAssumptions(data.familyAssumptions),
        ...(sanitizeBudget(data.budget) ? { budget: sanitizeBudget(data.budget) as Budget } : {}),
        ...(sanitizeSubscriptions(data.subscriptions).items.length || sanitizeSubscriptions(data.subscriptions).dismissed.length ? { subscriptions: sanitizeSubscriptions(data.subscriptions) } : {}),
      };
      const restoredPayload = JSON.stringify(restored);
      // Grava no Supabase primeiro; a tela só muda depois da confirmação do banco.
      await cloud.saveRestored(restored, restoredPayload);
      setAccounts(restored.accounts);
      setCategories(restored.categories);
      setTransactions(restored.transactions);
      setDescriptionRules(restored.descriptionRules);
      setCardEntries(restored.cardEntries);
      setCards(restored.cards);
      setImportDestinations(restored.importDestinations);
      setPendingTransactions(restored.pendingTransactions);
      setRejectedTransferPairs(restored.rejectedTransferPairs);
      setLockedTransactionIds(restored.lockedTransactionIds);
      setInvestments(restored.investments);
      setDismissedImportKeys(restored.dismissedImportKeys);
      setFamilyAssumptions(restored.familyAssumptions);
      setBudget("budget" in restored ? (restored.budget as Budget) : null);
      setSubscriptions("subscriptions" in restored ? (restored.subscriptions as SubscriptionState) : emptySubscriptions);
      setSelectedTransactionIds([]);
      setSelectedAccountId(null);
      setEditId(null);
      setCloudStatus("Salvo no Supabase");
      setBackupMessage("Backup restaurado e confirmado pelo Supabase.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Não foi possível restaurar o backup.");
    }
  }

  function possibleMatches(item: Transaction): Array<{ transaction: Transaction; location: string }> {
    if (item.type === "transfer") return [];
    const matches = (candidate: Transaction) =>
      candidate.type !== "transfer" &&
      candidate.accountId === item.accountId &&
      candidate.date === item.date &&
      candidate.type === item.type &&
      candidate.amountCents === item.amountCents &&
      normalizeLoose(candidate.description) === normalizeLoose(item.description);
    const confirmed = transactions.filter(matches).map((transaction) => ({ transaction, location: "Já registrado em Lançamentos" }));
    const otherPending = pendingTransactions.filter((candidate) => candidate.id !== item.id && matches(candidate))
      .map((transaction) => ({ transaction, location: "Outra pendência" }));
    return [...confirmed, ...otherPending];
  }

  function goToPage(page: string) {
    setReportFocus(null);
    setActive(page);
    setSelectedAccountId(null);
    setShowAccountForm(false);
    setShowTransactionForm(false);
  }

  // -----------------------------------------
  // CONTAS
  // -----------------------------------------

  function closeAccountForm() {
    setShowAccountForm(false);
    setAccountName("");
    setAccountType("Conta corrente");
    setAccountExcludeFromTotal(false);
    setBalanceMethod("manual");
    setInitialBalance("");
    setOpeningBalanceDate(todayISO());
    setAccountError("");
    setEditingId(null);
  }

  function saveAccount() {
    setAccountError("");

    if (!accountName.trim()) {
      setAccountError("Informe o nome da instituição financeira.");
      return;
    }

let openingBalanceCents: number | null = null;
    if (balanceMethod === "manual") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(openingBalanceDate) ||
          Number.isNaN(new Date(`${openingBalanceDate}T12:00:00`).getTime()) ||
          new Date(`${openingBalanceDate}T12:00:00`).toISOString().slice(0, 10) !== openingBalanceDate) {
        setAccountError("Informe uma data válida para o saldo inicial.");
        return;
      }
      if (!initialBalance.trim()) {
        setAccountError("Informe o saldo inicial da conta.");
        return;
      }

     try {
openingBalanceCents = parseMoneyToCents(initialBalance);
} catch (error) {
  setAccountError(
    error instanceof Error
      ? error.message
      : "Não foi possível validar o saldo inicial."
  );
  return;
}
    }


  
const newAccount: Account = {
  id: editingId ?? Date.now(),
  name: accountName.trim(),
  type: accountType,
  openingBalanceCents,
  openingBalanceDate:
    openingBalanceCents !== null
      ? openingBalanceDate
      : null,
  source:
    balanceMethod === "manual" ? "manual" : "pending",
  ...(accountExcludeFromTotal ? { excludeFromTotal: true } : {}),
};


    if (editingId !== null) {
      setAccounts((current) =>
        current.map((account) =>
          account.id === editingId ? newAccount : account
        )
      );

    } else {
      setAccounts((current) => [...current, newAccount]);
    }

    closeAccountForm();
  }

  function editAccount(account: Account) {
    setAccountName(account.name);
    setAccountType(account.type);
    setAccountExcludeFromTotal(account.excludeFromTotal === true);
    setBalanceMethod("manual");

    setInitialBalance(
      account.openingBalanceCents === null
        ? ""
        : (account.openingBalanceCents / 100).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
    );

    setOpeningBalanceDate(account.openingBalanceDate ?? todayISO());
    setEditingId(account.id);
    setAccountError("");
    setShowAccountForm(true);
  }

  function removeAccount(id: number) {
    const hasTransactions = transactions.some((transaction) => {
      if (transaction.type === "transfer") {
        return (
          transaction.fromAccountId === id ||
          transaction.toAccountId === id
        );
      }

      return transaction.accountId === id;
    });

    if (hasTransactions) {
      alert(
        "Esta conta possui lançamentos vinculados. Remova ou transfira esses lançamentos antes de excluir a conta."
      );
      return;
    }

    if (confirm("Deseja realmente excluir esta conta?")) {
      setAccounts((current) =>
        current.filter((account) => account.id !== id)
      );

      if (selectedAccount?.id === id) {
        setSelectedAccountId(null);
      }
    }
  }

  // -----------------------------------------
  // LANÇAMENTOS
  // -----------------------------------------

  function resetTransactionForm() {
    setShowTransactionForm(false);
    setTransactionType("expense");
    setTransactionDate(todayISO());
    setTransactionDescription("");
    setTransactionAmount("");
    setTransactionAccount(String(accounts[0]?.id ?? ""));
    setTransferDestination(
      String(accounts[1]?.id ?? accounts[0]?.id ?? "")
    );
    // Começa sem categoria, como na edição: evita salvar com a primeira da lista sem perceber.
    setTransactionGroup("");
    setTransactionSubcategory("");
    setPaidFor("");
    setNewIsReimbursement(false);
    setNewReimbursesId("");
    setPaymentMethod("debit");
    setInstallmentCount(1);
    setInvoiceCompetenceOverride("");
    setIsInstallment(false);
    setTransactionError("");
  }

  function changeTransactionType(type: TransactionType) {
    setTransactionType(type);
    setTransactionError("");
    setNewIsReimbursement(false);
    setNewReimbursesId("");

    setTransactionGroup("");
    setTransactionSubcategory("");
  }

  function saveTransaction() {
    setTransactionError("");

    if (!transactionDate) {
      setTransactionError("Informe a data do lançamento.");
      return;
    }

    if (!transactionDescription.trim()) {
      setTransactionError("Informe a descrição do lançamento.");
      return;
    }

    // Confirma e cadastra novas classificações antes de salvar o lançamento.
    let resolvedCategories=categories;
    // Reembolso é uma receita classificada na categoria de despesa que ele abate.
    const categoryKind: TransactionType = transactionType === "income" && newIsReimbursement ? "expense" : transactionType;
    if(transactionType!=="transfer"){
      const group=transactionGroup.trim();
      const sub=transactionSubcategory.trim();
      if(!group||!sub){setTransactionError("Informe a categoria e a subcategoria.");return;}
      let category=resolvedCategories.find(c=>c.type===categoryKind&&normalizeKey(c.name)===normalizeKey(group));
      if(!category){
        if(!window.confirm(`A categoria "${group}" não existe. Quer criar uma categoria nova?`))return;
        category={id:"category-"+crypto.randomUUID(),name:group,type:categoryKind,subcategories:[]};
        resolvedCategories=[...resolvedCategories,category];
      }
      if(!category.subcategories.some(x=>normalizeKey(x.name)===normalizeKey(sub))){
        if(!window.confirm(`A subcategoria "${sub}" não existe em "${category.name}". Quer criar uma subcategoria nova?`))return;
        resolvedCategories=resolvedCategories.map(c=>c.id===category!.id?{...c,subcategories:[...c.subcategories,{id:"subcategory-"+crypto.randomUUID(),name:sub}]}:c);
      }
    }

    let amountCents: number;

try {
  amountCents = parseMoneyToCents(transactionAmount);
} catch (error) {
  setTransactionError(
    error instanceof Error
      ? error.message
      : "Não foi possível validar o valor informado."
  );
  return;
}

if (amountCents <= 0) {
  setTransactionError(
    "Informe um valor maior que zero. Ex.: 150,00."
  );
  return;
}

    if (transactionType === "expense" && paymentMethod === "credit") {
      const installments = isInstallment ? installmentCount : 1;
      if (!/^\d{6}$/.test(invoiceCompetence) || Number(invoiceCompetence.slice(0, 2)) < 1 || Number(invoiceCompetence.slice(0, 2)) > 12 || Number(invoiceCompetence.slice(2)) < 2000) {
        setTransactionError("Informe uma competência válida no formato MMAAAA."); return;
      }
      if (!Number.isInteger(installments) || installments < 1 || installments > 48) {
        setTransactionError("Escolha entre 1 e 48 parcelas."); return;
      }
      const year = Number(invoiceCompetence.slice(2));
      const month = Number(invoiceCompetence.slice(0, 2));
      const groupId = crypto.randomUUID();
      const base = Math.floor(amountCents / installments);
      const remainder = amountCents % installments;
      const category = resolvedCategories.find((item) => item.type === "expense" && normalizeKey(item.name) === normalizeKey(transactionGroup));
      const created: CardEntry[] = Array.from({ length: installments }, (_, index) => ({
        id: crypto.randomUUID(), card: creditCard?.name ?? selectedCreditCard,
        purchaseDate: transactionDate,
        paidFor: paidFor.trim() || undefined,
        date: invoiceDate(creditCard, year, month - 1 + index),
        description: transactionDescription.trim() + (installments > 1 ? " - Parcela " + (index + 1) + "/" + installments : ""),
        amountCents: base + (index < remainder ? 1 : 0),
        importKey: "manual-card:" + groupId + ":" + (index + 1),
        categoryId: category?.id,
        subcategoryId: category?.subcategories.find((item) => normalizeKey(item.name) === normalizeKey(transactionSubcategory))?.id,
        kind: "purchase" as const,
      }));
      if(resolvedCategories!==categories)setCategories(resolvedCategories);
      setCardEntries((current) => [...current, ...created]);
      resetTransactionForm();
      return;
    }
    const accountId = Number(transactionAccount);

    if (!accounts.some((account) => account.id === accountId)) {
      setTransactionError("Selecione uma conta válida.");
      return;
    }

    const common = {
      id: Date.now(),
      date: transactionDate,
      amountCents,
      description: transactionDescription.trim(),
      group:
        transactionType === "transfer"
          ? "Transferência"
          : transactionGroup,
      subcategory:
        transactionType === "transfer"
          ? "Entre contas"
          : transactionSubcategory,
      source: "manual" as const,
      categoryId: resolvedCategories.find((category) => category.type === categoryKind && normalizeKey(category.name) === normalizeKey(transactionType === "transfer" ? "Transferência" : transactionGroup))?.id,
      subcategoryId: resolvedCategories.find((category) => category.type === categoryKind && normalizeKey(category.name) === normalizeKey(transactionType === "transfer" ? "Transferência" : transactionGroup))?.subcategories.find((subcategory) => normalizeKey(subcategory.name) === normalizeKey(transactionType === "transfer" ? "Entre contas" : transactionSubcategory))?.id,
      ...(paidFor.trim() ? { paidFor: paidFor.trim() } : {}),
    };

    let newTransaction: Transaction;

    if (transactionType === "transfer") {
      const destinationId = Number(transferDestination);

      if (
        !accounts.some((account) => account.id === destinationId) ||
        destinationId === accountId
      ) {
        setTransactionError(
          "Escolha uma conta de destino diferente da conta de origem."
        );
        return;
      }

      newTransaction = {
        ...common,
        type: "transfer",
        fromAccountId: accountId,
        toAccountId: destinationId,
      };
    } else if (transactionType === "income") {
      newTransaction = {
        ...common,
        type: "income",
        accountId,
        ...(newIsReimbursement ? { isReimbursement: true, reimbursesId: newReimbursesId || undefined } : {}),
      };
    } else {
      newTransaction = {
        ...common,
        type: "expense",
        accountId,
      };
    }

    if(resolvedCategories!==categories)setCategories(resolvedCategories);
    setTransactions((current) => [
      newTransaction,
      ...current,
    ]);

    resetTransactionForm();
  }

  function deleteTransaction(id: number) {
    if (isTransactionLocked(id)) return;
    const removed = transactions.find((transaction) => transaction.id === id);
    if (!removed) return;
    const key = importDismissKey(removed);
    commitWithUndo(`"${removed.displayDescription || removed.description}" excluído.`, {
      transactions: transactions.filter((transaction) => transaction.id !== id),
      ...(key && !dismissedImportKeys.includes(key) ? { dismissed: [...dismissedImportKeys, key] } : {}),
    });
  }

  function getCategoryNames(transaction: Transaction) {
    const category = categories.find((item) => item.id === transaction.categoryId)
      ?? categories.find((item) => item.type === transaction.type && item.name === transaction.group);
    const subcategory = category?.subcategories.find((item) => item.id === transaction.subcategoryId)
      ?? category?.subcategories.find((item) => item.name === transaction.subcategory);
    return {
      group: category?.name ?? transaction.group,
      subcategory: subcategory?.name ?? transaction.subcategory,
    };
  }

  function getTransactionAccountName(transaction: Transaction) {
    if (transaction.type === "transfer") {
      const from = accounts.find(
        (account) => account.id === transaction.fromAccountId
      );
      const to = accounts.find(
        (account) => account.id === transaction.toAccountId
      );

      const side = (id: number, account?: Account) => account?.name || (id === THIRD_PARTY_ACCOUNT_ID ? THIRD_PARTY_LABEL : "Conta");
      return `${side(transaction.fromAccountId, from)} → ${side(transaction.toAccountId, to)}`;
    }

    return (
      accounts.find(
        (account) => account.id === transaction.accountId
      )?.name || "Conta não encontrada"
    );
  }

  // -----------------------------------------
  // DETALHES DA CONTA
  // -----------------------------------------

  const accountTransactions = selectedAccount
    ? transactions.filter((transaction) => {
        if (transaction.type === "transfer") {
          return (
            transaction.fromAccountId === selectedAccount.id ||
            transaction.toAccountId === selectedAccount.id
          );
        }

        return transaction.accountId === selectedAccount.id;
      })
    : [];

  const accountTotals = calculateTransactionTotals(
    accountTransactions
  );

  if (!storageLoaded || cloudBlocked) {
    return <main className="moneo-app flex min-h-screen items-center justify-center p-6 text-ink">
      <div className="surface w-full max-w-md p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-primary text-base font-semibold text-white">M</div>
          <h1 className="text-base font-semibold tracking-tight">MONEO</h1>
        </div>
        {cloudError ? <>
          <p className="mt-6 text-base font-semibold text-expense">{cloudStatus}</p>
          <p className="mt-2 text-sm leading-6 text-muted">{cloudError}</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-6 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white">Recarregar</button>
        </> : <p className="mt-6 flex items-center gap-2 text-sm text-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-primary" />{cloudStatus}</p>}
      </div>
    </main>;
  }

  const renderTransferSuggestion = ({ outgoing, incoming }: (typeof transferSuggestions)[number]) => (
    <div key={String(outgoing.id) + ":" + String(incoming.id)} className="flex flex-col gap-3 rounded-2xl border border-line bg-white/75 p-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-amber-700">{formatBalance(outgoing.amountCents)} · possível transferência</p>
                      <p className="mt-2 break-words text-xs text-muted"><span className="font-semibold text-rose-600">Saída:</span> {displayDate(outgoing.date)} · {accounts.find((account) => account.id === outgoing.accountId)?.name || "Conta desconhecida"} · {outgoing.description}</p>
                      <p className="mt-2 break-words text-xs text-muted"><span className="font-semibold text-emerald-600">Entrada:</span> {displayDate(incoming.date)} · {accounts.find((account) => account.id === incoming.accountId)?.name || "Conta desconhecida"} · {incoming.description}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button type="button" onClick={() => confirmTransferPair(outgoing.id, incoming.id)} className="rounded-full border border-amber-300/80 bg-amber-300/45 px-4 py-2.5 text-xs font-semibold text-amber-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_4px_16px_rgba(245,158,11,0.12)] backdrop-blur-xl transition-all hover:bg-amber-300/65">Confirmar transferência</button>
                      <button type="button" onClick={() => rejectTransferPair(outgoing.id, incoming.id)} className="rounded-full border border-rose-300/80 bg-rose-300/35 px-4 py-2.5 text-xs font-semibold text-rose-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_4px_16px_rgba(244,63,94,0.10)] backdrop-blur-xl transition-all hover:bg-rose-300/55">Não é transferência</button>
                    </div>
                  </div>
  );
  /** Formulário de novo lançamento: aparece em Lançamentos e no editor de Extratos. */
  const transactionFormBlock = (
              <div className="surface p-6">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-ink">Novo lançamento</h3>
                    <p className="mt-1 text-xs text-subtle">
                      Preencha os dados da movimentação.
                    </p>
                  </div>
                  <button onClick={resetTransactionForm} className="text-xl text-subtle">×</button>
                </div>

                {/* TIPO */}
                <div className="mb-6 grid grid-cols-3 gap-2">
                  {([
                    ["income", "Receita"],
                    ["expense", "Despesa"],
                    ["transfer", "Transferência"],
                  ] as [TransactionType, string][]).map(([type, label]) => (
                    <button
                      key={type}
                      onClick={() => changeTransactionType(type)}
                      className={`rounded-full border px-3 py-3 text-sm font-medium transition ${
                        transactionType === type
                          ? "border-subtle bg-white/70 text-ink"
                          : "border-line bg-white/60 text-[#8290A2] hover:bg-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                  {transactionType === "expense" && (
                    <div className="mb-5 space-y-2">
                      <span className="text-xs font-medium text-muted">Forma de pagamento</span>
                      <div className="grid grid-cols-2 gap-3">
                        <button type="button" onClick={() => setPaymentMethod("debit")} className={paymentMethod === "debit" ? "rounded-2xl border border-sky-300 bg-sky-100/70 px-4 py-3 text-sm backdrop-blur-xl" : "rounded-2xl border border-white/80 bg-white/60 px-4 py-3 text-sm backdrop-blur-xl"}>Débito / Pix</button>
                        <button type="button" onClick={() => setPaymentMethod("credit")} className={paymentMethod === "credit" ? "rounded-2xl border border-sky-300 bg-sky-100/70 px-4 py-3 text-sm backdrop-blur-xl" : "rounded-2xl border border-white/80 bg-white/60 px-4 py-3 text-sm backdrop-blur-xl"}>Crédito</button>
                      </div>
                    </div>
                  )}

                  <div className="mb-5 space-y-2">
                    <span className="text-xs font-medium text-muted">{transactionType === "expense" && paymentMethod === "credit" ? "Cartão" : "Conta"}</span>
                    <div className="flex flex-wrap justify-center gap-3">
                      {(transactionType === "expense" && paymentMethod === "credit" ? cards.map((card) => card.name) : [...accounts].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")).map((account) => account.name)).map((name, index) => {
                        const account = transactionType === "expense" && paymentMethod === "credit" ? null : accounts.find((item) => item.name === name);
                        const selected = account ? transactionAccount === String(account.id) : creditCard?.name === name;
                        const tone = !account ? cardColor(cards, name).tone : name.toLowerCase().includes("nubank") ? "violet" : name.toLowerCase().includes("inter") ? "orange" : name.toLowerCase().includes("caixa") ? "sky" : "teal";
                        const palette = {
                          violet: selected ? "border-violet-400/80 bg-violet-200/75 text-violet-950 shadow-[0_6px_22px_rgba(139,92,246,0.18)]" : "border-violet-200/80 bg-violet-100/55 text-violet-800",
                          orange: selected ? "border-orange-400/80 bg-orange-200/75 text-orange-950 shadow-[0_6px_22px_rgba(249,115,22,0.18)]" : "border-orange-200/80 bg-orange-100/55 text-orange-800",
                          sky: selected ? "border-sky-400/80 bg-sky-200/75 text-sky-950 shadow-[0_6px_22px_rgba(14,165,233,0.18)]" : "border-sky-200/80 bg-sky-100/55 text-sky-800",
                          teal: selected ? "border-teal-400/80 bg-teal-200/75 text-teal-950 shadow-[0_6px_22px_rgba(20,184,166,0.18)]" : "border-teal-200/80 bg-teal-100/55 text-teal-800",
                        };
                        return <button key={account?.id ?? name} type="button" aria-pressed={selected} onClick={() => account ? setTransactionAccount(String(account.id)) : setSelectedCreditCard(name as CardEntry["card"])} className={`flex min-h-12 w-44 items-center justify-center rounded-full border px-4 py-3 text-center text-sm font-semibold backdrop-blur-xl transition-all hover:-translate-y-0.5 hover:shadow-lg ${palette[tone]}`}>{name}{selected ? " ✓" : ""}</button>;
                      })}
                    </div>
                  </div>
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {/* Linha 1: descrição */}
                  <label className="space-y-2 md:col-span-2">
                    <span className="text-xs font-medium text-muted">Descrição</span>
                    <input
                      value={transactionDescription}
                      onChange={(e) => {
                        const description=e.target.value;
                        setTransactionDescription(description);
                        const rule=matchDescriptionRule(description,descriptionRules,categories,transactionDate);
                        const category=categories.find(c=>c.id===rule?.categoryId);
                        const subcategory=category?.subcategories.find(sub=>sub.id===rule?.subcategoryId);
                        // Num reembolso, só vale regra de despesa: o tipo continua Receita.
                        if(category&&subcategory&&(!newIsReimbursement||category.type==="expense")){
                          if(!newIsReimbursement)setTransactionType(category.type);
                          setTransactionGroup(category.name);
                          setTransactionSubcategory(subcategory.name);
                        }
                      }}
                      placeholder="Ex.: Supermercado"
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle"
                    />
                  </label>

                  {/* Linha 2: valor e data */}
                  <label className="space-y-2">
                    <span className="text-xs font-medium text-muted">Valor (R$)</span>
                    <input value={transactionAmount} onChange={(e) => setTransactionAmount(e.target.value)} placeholder="Ex.: 150,00" inputMode="decimal" className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle" />
                  </label>
                  <label className="space-y-2">
                    <span className="text-xs font-medium text-muted">{transactionType === "expense" && paymentMethod === "credit" ? "Data da compra" : "Data"}</span>
                    <input type="date" value={transactionDate} onChange={(e) => { setTransactionDate(e.target.value); setInvoiceCompetenceOverride(""); }} className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle" />
                  </label>

                  {/* Cartão: competência da fatura e parcelas */}
                  {transactionType === "expense" && paymentMethod === "credit" && <>
                    <label className="space-y-2">
                      <span className="text-xs font-medium text-muted">Competência da fatura (MM/AAAA)</span>
                      <input value={invoiceCompetence.length > 2 ? invoiceCompetence.slice(0, 2) + "/" + invoiceCompetence.slice(2) : invoiceCompetence}
                        onChange={(e) => setInvoiceCompetenceOverride(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        inputMode="numeric" maxLength={7} placeholder="MMAAAA"
                        className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle" />
                      <span className="block text-xs text-subtle">{creditCard?.closingDay ? "Sugerida pelo fechamento (dia " + String(creditCard.closingDay).padStart(2, "0") + "): compra a partir desse dia vai para a fatura seguinte." : "Sugerida para o mês seguinte. Cadastre o fechamento do cartão para acertar sozinho."}</span>
                    </label>
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-muted">Parcelado?</span>
                      <div className="flex gap-2">
                        {([false, true] as const).map((choice) => <button type="button" key={String(choice)} onClick={() => { setIsInstallment(choice); setInstallmentCount(choice ? 2 : 1); }} aria-pressed={isInstallment === choice}
                          className={`flex-1 rounded-full border px-3 py-3 text-sm backdrop-blur-xl ${isInstallment === choice ? "border-sky-300 bg-sky-100/80 text-sky-900" : "border-white/80 bg-white/60 text-muted"}`}>{choice ? "Sim" : "Não"}</button>)}
                      </div>
                      {isInstallment && <label className="block space-y-1"><span className="text-xs text-muted">Quantidade de parcelas</span><input type="number" min={2} max={48} value={installmentCount < 2 ? 2 : installmentCount} onChange={(e) => setInstallmentCount(Number(e.target.value))} className="w-full rounded-xl border border-line bg-white/80 px-3 py-2 text-sm" /></label>}
                    </div>
                  </>}

                  {/* Receita: comum ou reembolso de uma despesa */}
                  {transactionType === "income" && <div className="space-y-2 md:col-span-2">
                    <span className="block text-xs font-medium text-muted">Tipo de receita</span>
                    <div className="flex flex-wrap gap-2">
                      {([[false, "Receita comum"], [true, "Reembolso"]] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={newIsReimbursement === value}
                        onClick={() => { setNewIsReimbursement(value); setNewReimbursesId(""); setTransactionGroup(""); setTransactionSubcategory(""); setTransactionError(""); }}
                        className={`rounded-full border px-4 py-2 text-sm font-medium ${newIsReimbursement === value ? "border-sky-300 bg-sky-100/80 text-sky-900" : "border-white/80 bg-white/60 text-muted"}`}>{label}</button>)}
                    </div>
                    {newIsReimbursement && <p className="text-xs text-subtle">Abate a despesa na categoria escolhida, em vez de contar como receita.</p>}
                  </div>}
                  {transactionType === "income" && newIsReimbursement && (() => {
                    // Despesas dos 90 dias anteriores (e até 3 dias depois), de contas e do cartão, da mais recente para a mais antiga.
                    const from = new Date(Date.parse(transactionDate + "T12:00:00Z") - 90 * 86400000).toISOString().slice(0, 10);
                    const to = new Date(Date.parse(transactionDate + "T12:00:00Z") + 3 * 86400000).toISOString().slice(0, 10);
                    const accountName = (id: number) => accounts.find((account) => account.id === id)?.name ?? "Conta";
                    const candidates = [
                      ...transactions.filter((item) => item.type === "expense" && !item.internalTransferPairId && item.date >= from && item.date <= to)
                        .map((item) => ({ key: "t:" + item.id, date: item.date, description: item.displayDescription || item.description, origin: item.type === "expense" ? accountName(item.accountId) : "", cents: item.amountCents, categoryId: item.categoryId, subcategoryId: item.subcategoryId })),
                      ...cardEntries.filter((entry) => (entry.kind ?? (entry.amountCents < 0 ? "credit" : "purchase")) === "purchase" && (entry.purchaseDate || entry.date) >= from && (entry.purchaseDate || entry.date) <= to)
                        .map((entry) => ({ key: "c:" + entry.id, date: entry.purchaseDate || entry.date, description: entry.description, origin: entry.card, cents: entry.amountCents, categoryId: entry.categoryId, subcategoryId: entry.subcategoryId })),
                    ].sort((x, y) => y.date.localeCompare(x.date));
                    return <div className="md:col-span-2">
                      <GlassSelect label="Reembolsa qual despesa? (opcional)" value={newReimbursesId}
                        options={[{ value: "", label: "Nenhuma em especial" }, ...candidates.map((item) => ({ value: item.key, label: item.description, detail: displayDate(item.date) + " · " + item.origin + " · " + formatBalance(item.cents) }))]}
                        onChange={(value) => {
                          setNewReimbursesId(value);
                          // Escolher a despesa já traz a categoria dela.
                          const target = candidates.find((item) => item.key === value);
                          const category = categories.find((item) => item.type === "expense" && item.id === target?.categoryId);
                          const subcategory = category?.subcategories.find((item) => item.id === target?.subcategoryId);
                          if (category && subcategory) { setTransactionGroup(category.name); setTransactionSubcategory(subcategory.name); setTransactionError(""); }
                        }} />
                    </div>;
                  })()}
                  {transactionType === "transfer" ? (
                    <label className="space-y-2 md:col-span-2">
                      <span className="text-xs font-medium text-muted">Conta de destino</span>
                      <select
                        value={transferDestination}
                        onChange={(e) => setTransferDestination(e.target.value)}
                        className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none"
                      >
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <>
                      {(() => {
                        // Mesmos seletores da edição; o formulário guarda nomes, então traduzimos id ⇄ nome.
                        const pool = categories.filter((category) => category.type === (transactionType === "income" && newIsReimbursement ? "expense" : transactionType));
                        const picked = pool.find((category) => normalizeKey(category.name) === normalizeKey(transactionGroup));
                        const pickedSub = picked?.subcategories.find((item) => normalizeKey(item.name) === normalizeKey(transactionSubcategory));
                        return <>
                          <GlassCategoryPicker categories={pool} categoryId={picked?.id ?? ""} onPick={(id) => { setTransactionGroup(pool.find((category) => category.id === id)?.name ?? ""); setTransactionSubcategory(""); setTransactionError(""); }} onCreate={(name) => { createCategory(name, transactionType === "income" && !newIsReimbursement ? "income" : "expense"); setTransactionGroup(name); setTransactionSubcategory(""); setTransactionError(""); }} />
                          <GlassSubcategoryPicker categories={pool} categoryId={picked?.id ?? ""} subcategoryId={pickedSub?.id ?? ""}
                            onPick={(categoryId, subcategoryId) => { const category = pool.find((item) => item.id === categoryId); setTransactionGroup(category?.name ?? ""); setTransactionSubcategory(category?.subcategories.find((item) => item.id === subcategoryId)?.name ?? ""); setTransactionError(""); }}
                            onCreate={(name, categoryId) => { const category = categories.find((item) => item.id === categoryId); if (!category) return; if (!category.subcategories.some((item) => normalizeKey(item.name) === normalizeKey(name))) { const id = "subcategory-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7); setCategories((current) => current.map((item) => item.id === categoryId ? { ...item, subcategories: [...item.subcategories, { id, name }] } : item)); } setTransactionSubcategory(name); setTransactionError(""); }} />
                        </>;
                      })()}

                      <label className="space-y-2 md:col-span-2">
                        <span className="text-xs font-medium text-muted">
                          Por conta de quem? (opcional)
                        </span>
                        <input
                          value={paidFor}
                          onChange={(e) => setPaidFor(e.target.value)}
                          placeholder="Ex.: João — compra que será reembolsada"
                          className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle"
                        />
                      </label>
                    </>
                  )}
                </div>

                {transactionError && (
                  <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    {transactionError}
                  </div>
                )}

                {transactionType === "transfer" && (
                  <p className="mt-5 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-xs leading-5 text-[#617B9B]">
                    Transferências não entram nos totais de receitas e despesas.
                    O valor será registrado como saída da conta de origem e entrada
                    na conta de destino quando implementarmos a atualização dos saldos.
                  </p>
                )}

                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <button
                    onClick={resetTransactionForm}
                    className="rounded-full border border-line bg-white/70 px-5 py-3 text-sm text-muted"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={saveTransaction}
                    className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-6 py-3 text-sm font-semibold text-white"
                  >
                    Salvar lançamento
                  </button>
                </div>
              </div>
  );

  return (
    <main className="moneo-app min-h-screen text-ink md:flex">

      {toast && <div role="status" aria-live="polite" className="glass-strong fixed bottom-[92px] left-4 right-16 z-[60] flex items-center gap-3 rounded-[18px] px-4 py-3 text-sm text-ink shadow-lg md:bottom-5 md:left-1/2 md:right-auto md:w-max md:max-w-[560px] md:-translate-x-1/2">
        <span className="min-w-0 flex-1">{toast.message}</span>
        {toast.after && <button type="button" onClick={undoLast} className="shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-white">Desfazer</button>}
        <button type="button" aria-label="Fechar aviso" onClick={() => setToast(null)} className="shrink-0 px-1 text-muted hover:text-ink">×</button>
      </div>}

      {/* Indicador de salvamento: só aparece enquanto grava no Supabase (erros têm tela própria). */}
      {cloudStatus.startsWith("Salvando") && <div role="status" aria-label={cloudStatus} title={cloudStatus} className="glass fixed bottom-[92px] right-4 z-50 flex h-9 w-9 items-center justify-center rounded-full md:bottom-5 md:right-5">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 animate-pulse text-income"><path d="M13.2 2.6c.5-.6 1.4-.2 1.4.6v7.1h5.2c.8 0 1.3 1 .7 1.6l-9.7 9.5c-.5.6-1.4.2-1.4-.6v-7.1H4.2c-.8 0-1.3-1-.7-1.6z" fill="currentColor"/></svg>
      </div>}

      {/* MENU LATERAL (desktop): painel de vidro flutuante */}
      <aside className="glass fixed inset-y-3 left-3 z-40 hidden w-[236px] flex-col overflow-y-auto overscroll-contain rounded-[26px] px-3 py-5 md:flex">
        <div className="mb-7 flex items-center gap-3 px-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-primary text-base font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_4px_12px_rgba(36,56,87,0.25)]">M</div>
          <div className="leading-tight">
            <h1 className="text-base font-semibold tracking-tight">MONEO</h1>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-subtle">Finance</p>
          </div>
        </div>

        <nav className="flex flex-col gap-0.5" aria-label="Menu principal">
          {navigation.map((item) => {
            const isActive = active === item.name || (item.name === "Lançamentos" && active.startsWith("Lançamentos ·"));
            return (
            <div key={item.name} className="flex w-full flex-col">
              <button
                type="button"
                aria-expanded={item.name === "Lançamentos" ? launchMenuOpen : undefined}
                aria-current={isActive ? "page" : undefined}
                onClick={() => { if (item.name === "Lançamentos") setLaunchMenuOpen(true); goToPage(item.name); }}
                className={`flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left text-sm ${isActive ? "nav-item-active font-semibold text-ink" : "text-muted hover:bg-white/50 hover:text-ink"}`}
              >
                <NavIcon name={item.name} />
                <span className="flex-1">{item.name}</span>
                {item.name === "Lançamentos" && <svg aria-hidden="true" viewBox="0 0 16 16" className={`h-3.5 w-3.5 text-subtle transition-transform ${launchMenuOpen ? "rotate-180" : ""}`}><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>}
              </button>
              {item.name === "Lançamentos" && launchMenuOpen && (
                <div className="ml-[22px] mt-0.5 flex flex-col gap-0.5 border-l border-line/80 pl-2">
                  {[{ name: "Todos", page: "Lançamentos" }, { name: "Conciliação", page: "Lançamentos · Conciliação" }, { name: "Extratos (editor)", page: "Lançamentos · Extratos" }, { name: "Cartões (editor)", page: "Lançamentos · Cartões" }].map((subitem) => (
                    <button key={subitem.page} type="button" onClick={() => goToPage(subitem.page)} aria-current={active === subitem.page ? "page" : undefined}
                      className={`w-full rounded-[10px] px-3 py-2 text-left text-sm ${active === subitem.page ? "nav-item-active font-semibold text-ink" : "text-muted hover:bg-white/50 hover:text-ink"}`}>
                      {subitem.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );})}
        </nav>

        <div className="mt-auto border-t border-white/70 pt-3">
          <button onClick={() => goToPage("Configurações")} aria-current={active === "Configurações" ? "page" : undefined}
            className={`flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left text-sm ${active === "Configurações" ? "nav-item-active font-semibold text-ink" : "text-muted hover:bg-white/50 hover:text-ink"}`}>
            <NavIcon name="Configurações" /> Configurações
          </button>
          <button type="button" onClick={toggleTheme} aria-pressed={theme === "dark"} className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left text-sm text-muted hover:bg-white/50 hover:text-ink">
            <NavIcon name={theme === "dark" ? "Sol" : "Lua"} /> {theme === "dark" ? "Modo claro" : "Modo noturno"}
          </button>
          <button type="button" onClick={() => setMobilePreviewOpen(true)} className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left text-sm text-muted hover:bg-white/50 hover:text-ink">
            <NavIcon name="Celular" /> Ver como celular
          </button>
          <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left text-sm text-muted hover:bg-white/50 hover:text-ink">
            <NavIcon name="Sair" /> Sair da conta
          </button>
        </div>
      </aside>

      {mobilePreviewOpen && <MobilePreview onClose={() => setMobilePreviewOpen(false)} />}
      {previewMode && <div role="status" className="glass-strong pointer-events-none fixed left-1/2 top-2 z-[70] -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold text-muted">Pré-visualização · nada é salvo</div>}

      {/* BARRA DE ABAS (celular): vidro flutuante na base da tela */}
      <nav aria-label="Menu principal" className="glass-strong fixed inset-x-3 bottom-3 z-[55] flex items-stretch justify-around rounded-[24px] px-1.5 py-1.5 md:hidden" style={{ paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))" }}>
        {([["Visão geral","Início"],["Lançamentos","Lançamentos"],["Lançamentos · Conciliação","Conciliar"],["Relatórios","Relatórios"]] as const).map(([page,label]) => (
          <button key={page} type="button" onClick={() => { setMobileMenuOpen(false); goToPage(page); }} aria-current={active === page ? "page" : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[18px] px-1 py-1.5 text-[11px] font-medium ${active === page && !mobileMenuOpen ? "nav-item-active text-ink" : "text-muted"}`}>
            <NavIcon name={page === "Lançamentos · Conciliação" ? "Conciliação" : page} />
            <span className="truncate">{label}</span>
          </button>
        ))}
        <button type="button" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)}
          className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-[18px] px-1 py-1.5 text-[11px] font-medium ${mobileMenuOpen || !["Visão geral","Lançamentos","Lançamentos · Conciliação","Relatórios"].includes(active) ? "nav-item-active text-ink" : "text-muted"}`}>
          <NavIcon name="Mais" />
          <span>Mais</span>
        </button>
      </nav>
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[54] bg-[rgba(20,30,48,0.18)] backdrop-blur-[3px] md:hidden" onClick={() => setMobileMenuOpen(false)}>
          <div className="glass-strong absolute inset-x-3 bottom-[88px] rounded-[24px] !bg-[rgba(250,251,253,0.9)] p-2" onClick={(event) => event.stopPropagation()}>
            {["Cartões","Assinaturas","Lançamentos · Extratos","Lançamentos · Cartões","Categorias","Contas","Central de Importações","Investimentos","Orçamento","Configurações"].map((page) => (
              <button key={page} type="button" onClick={() => { setMobileMenuOpen(false); goToPage(page); }} aria-current={active === page ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-[14px] px-3 py-3 text-left text-base ${active === page ? "nav-item-active font-semibold text-ink" : "text-ink"}`}>
                <NavIcon name={page === "Lançamentos · Extratos" || page === "Lançamentos · Conciliação" ? "Lançamentos" : page === "Lançamentos · Cartões" ? "Cartões" : page} /> {page === "Lançamentos · Conciliação" ? "Conciliação" : page === "Lançamentos · Extratos" ? "Extratos (editor)" : page === "Lançamentos · Cartões" ? "Cartões (editor)" : page}
              </button>
            ))}
            <button type="button" onClick={toggleTheme} aria-pressed={theme === "dark"} className="flex w-full items-center gap-3 rounded-[14px] px-3 py-3 text-left text-base text-ink"><NavIcon name={theme === "dark" ? "Sol" : "Lua"} /> {theme === "dark" ? "Modo claro" : "Modo noturno"}</button>
            <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-[14px] px-3 py-3 text-left text-base text-muted"><NavIcon name="Sair" /> Sair da conta</button>
          </div>
        </div>
      )}

      {/* CONTEÚDO PRINCIPAL */}
      <section className="min-w-0 flex-1 px-4 pb-28 pt-6 md:ml-[252px] md:px-9 md:pb-12 md:pt-9 lg:px-12">

        {/* CABEÇALHO */}
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-[34px]">
              {selectedAccount ? selectedAccount.name : active}
            </h2>
            <p className="mt-1 text-base text-muted">
              {selectedAccount ? "Saldo e movimentações desta conta." : PAGE_SUBTITLES[active] ?? "Acompanhe suas finanças em um só lugar."}
            </p>
          </div>
        </header>

        {/* ================================== */}
        {/* VISÃO GERAL */}
        {/* ================================== */}

        {active === "Visão geral" && <div className="mb-5 empty:hidden"><DuplicateNotice transactions={transactions} cardEntries={cardEntries} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onOpen={(month) => { setReconcileMonth(month); setActive("Lançamentos · Conciliação"); }} /></div>}
        {active === "Visão geral" && (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <div className="min-w-0 space-y-5">
            <div className="flex flex-wrap gap-2.5">
              {([["income", "Nova receita"], ["expense", "Nova despesa"], ["transfer", "Nova transferência"]] as [TransactionType, string][]).map(([type, label]) => (
                <button key={type} type="button" onClick={() => {
                  resetTransactionForm();
                  changeTransactionType(type);
                  setShowTransactionForm(true);
                  setActive("Lançamentos");
                }} className="glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-ink hover:bg-white/70">
                  <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full text-sm font-bold text-white ${type === "income" ? "bg-income" : type === "expense" ? "bg-expense" : "bg-primary"}`}>{type === "transfer" ? "⇄" : "+"}</span>{label}
                </button>
              ))}
            </div>
            <div className="surface p-6">
              <p className="text-sm font-medium text-muted">Patrimônio total</p>
              <p className="mt-1 text-[40px] font-bold leading-tight tracking-[-0.03em] text-ink tabular-nums">{formatBalance(totalBalanceCents + investedCents)}</p>
              <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line/70 pt-4">
                <div>
                  <p className="text-sm text-muted">Disponível nas contas</p>
                  <p className="mt-0.5 text-xl font-semibold tracking-tight text-ink tabular-nums">{formatBalance(totalBalanceCents)}</p>
                </div>
                <button type="button" onClick={() => goToPage("Investimentos")} className="text-left">
                  <p className="text-sm text-muted">Investido</p>
                  <p className="mt-0.5 text-xl font-semibold tracking-tight text-ink tabular-nums">{formatBalance(investedCents)}</p>
                </button>
              </div>
            </div>
            <div className="surface p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-muted">Resultado do mês</p>
                  <p className="text-base font-semibold text-ink">{overviewMonthLabel}{overviewMonth === currentMonthKey && <span className="ml-1.5 text-sm font-normal text-subtle">(até hoje)</span>}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="Mês anterior" onClick={() => shiftOverviewMonth(-1)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-white/70">‹</button>
                  {overviewMonth !== currentMonthKey && <button type="button" onClick={() => setOverviewMonth(currentMonthKey)} className="rounded-full px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-white/70">Hoje</button>}
                  <button type="button" aria-label="Próximo mês" disabled={overviewMonth >= currentMonthKey} onClick={() => shiftOverviewMonth(1)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-white/70 disabled:opacity-30">›</button>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-sm text-muted"><span className="h-2 w-2 rounded-full bg-income" />Receitas</p>
                  <p className="mt-1 text-base font-semibold tracking-tight text-income tabular-nums sm:text-xl">{formatBalance(overviewTotals.income)}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-sm text-muted"><span className="h-2 w-2 rounded-full bg-expense" />Despesas</p>
                  <p className="mt-1 text-base font-semibold tracking-tight text-expense tabular-nums sm:text-xl">{formatBalance(overviewTotals.expense)}</p>
                </div>
                <div>
                  <p className="text-sm text-muted">Saldo</p>
                  <p className={`mt-1 text-base font-semibold tracking-tight tabular-nums sm:text-xl ${overviewTotals.balance < 0 ? "text-expense" : "text-ink"}`}>{formatBalance(overviewTotals.balance)}</p>
                </div>
              </div>
              <button type="button" onClick={() => goToPage("Relatórios")} className="mt-3 text-left text-sm text-subtle hover:text-ink">Mesma conta do Relatório: contas e cartões, sem transferências nem faturas. Ver relatório ›</button>
            </div>

            </div>
            <div className="min-w-0 space-y-5 xl:sticky xl:top-5">
              <TopExpenses transactions={reportTransactions} categories={categories} familyAssumptions={familyAssumptions} />
              <Receivables transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds}
                onApply={commitWithUndo} onHowTo={() => goToPage("Lançamentos")} />
            </div>
          </div>
        )}

        {/* ================================== */}
        {/* LANÇAMENTOS */}
        {/* ================================== */}

        {active === "Lançamentos · Extratos" && (
          <div className="space-y-6">

            {/* RESUMO */}
            <div className="grid grid-cols-3 gap-2.5 md:gap-4">
              <div className="surface p-3.5 md:p-5">
                <p className="text-xs text-muted md:text-sm">Receitas</p>
                <h3 className="mt-1.5 text-base font-semibold tracking-tight tabular-nums md:mt-3 md:text-2xl text-income">
                  {formatBalance(totals.incomeCents)}
                </h3>
              </div>
              <div className="surface p-3.5 md:p-5">
                <p className="text-xs text-muted md:text-sm">Despesas</p>
                <h3 className="mt-1.5 text-base font-semibold tracking-tight tabular-nums md:mt-3 md:text-2xl text-expense">
                  {formatBalance(totals.expenseCents)}
                </h3>
              </div>
              <div className="surface p-3.5 md:p-5">
                <p className="text-xs text-muted md:text-sm">Resultado</p>
                <h3 className="mt-1.5 text-base font-semibold tracking-tight tabular-nums md:mt-3 md:text-2xl text-ink">
                  {formatBalance(totals.incomeCents - totals.expenseCents)}
                </h3>
              </div>
            </div>
            <p className="-mt-3 text-xs text-subtle">{filteredTransactions.length === transactions.length ? "Totais de todos os lançamentos. Escolha um mês ou filtro abaixo para ver só uma parte." : "Totais só da lista abaixo: " + filteredTransactions.length + " de " + transactions.length + " lançamentos."} Transferências entre suas contas não entram.</p>

            {/* TÍTULO E BOTÃO */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-ink">Movimentações</h3>
                <p className="mt-1 text-sm text-subtle">
                  Consulte, registre e organize suas movimentações.
                </p>
              </div>
              <button
                onClick={() => {
                  resetTransactionForm();
                  setShowTransactionForm(true);
                }}
                className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white transition"
              >
                + Novo lançamento
              </button>
            </div>

            {/* FORMULÁRIO */}
            {showTransactionForm && transactionFormBlock}

            <div className="glass flex w-full gap-0.5 rounded-full p-1 sm:w-fit sm:flex-wrap sm:gap-1" role="tablist" aria-label="Visualização dos lançamentos">
              {([
                ["all", "Todos os lançamentos", "Todos", transactions.length],
                ["pending", "Pendentes verificação", "Pendentes", pendingTransactions.length],
                ["transfers", "Possíveis transferências", "Transferências", transferSuggestions.length],
              ] as const).map(([tab, label, shortLabel, count]) => (
                <button key={tab} type="button" onClick={() => setTransactionTab(tab)}
                  role="tab" aria-selected={transactionTab === tab} aria-label={label + " (" + count + ")"}
                  className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-2 text-xs font-semibold sm:flex-none sm:gap-1.5 sm:px-4 sm:text-sm ${transactionTab === tab ? "nav-item-active text-ink" : "text-muted hover:text-ink"}`}>
                  {/* No celular, rótulo curto; o número vira um selo. */}
                  <span className="min-w-0 truncate sm:hidden">{shortLabel}</span><span className="hidden sm:inline">{label}</span>
                  <span className={`shrink-0 rounded-full px-1.5 text-[11px] tabular-nums ${transactionTab === tab ? "bg-primary/10 text-ink" : "bg-[rgba(28,42,66,0.06)] text-muted"}`}>{count}</span>
                </button>
              ))}
            </div>
            {transactionTab === "pending" && <div className="surface p-5 md:p-6">
              <h3 className="font-semibold text-ink">Pendentes verificação</h3>
              <p className="mt-1 text-xs text-muted">Compare o lançamento recebido com os registros semelhantes. Nenhuma pendência altera saldos ou relatórios antes da aprovação.</p>
              {pendingTransactions.length === 0 ? <p className="mt-5 text-sm text-muted">Nenhuma movimentação aguardando verificação.</p> :
                <div className="mt-4 space-y-5">{pendingTransactions.map((item) => {
                  const matches = possibleMatches(item);
                  const accountName = item.type === "transfer" ? "Transferência" : accounts.find((a) => a.id === item.accountId)?.name || "Conta não encontrada";
                  return <div key={item.id} className="rounded-2xl border border-line bg-white/75 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-ink">Conferência de movimentação</p>
                      <span className="text-xs text-muted">{matches.length} registro(s) semelhante(s)</span>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                        <p className="mb-2 text-xs font-semibold text-amber-900">Pendente — recebido do extrato</p>
                        <p className="break-words text-sm font-medium text-ink">{item.description}</p>
                        <p className="mt-2 text-xs text-muted">Data: {displayDate(item.date)}</p>
                        <p className="text-xs text-muted">Banco: {accountName}</p>
                        <p className="text-xs text-muted">Tipo: {item.type === "income" ? "Receita" : item.type === "expense" ? "Despesa" : "Transferência"}</p>
                        <p className="mt-2 text-sm font-semibold">{item.type === "expense" ? "−" : "+"}{formatBalance(item.amountCents)}</p>
                      </div>
                      <div className="rounded-xl border border-line bg-[#F7F9FC] p-3">
                        <p className="mb-2 text-xs font-semibold text-muted">Possível duplicidade — comparação</p>
                        {matches.length ? <div className="space-y-3">{matches.map(({ transaction: candidate, location }) => <div key={location + candidate.id} className="border-b border-line pb-3 last:border-0 last:pb-0">
                          <p className="text-[11px] font-semibold text-muted">{location}</p>
                          <p className="mt-1 break-words text-sm font-medium text-ink">{candidate.description}</p>
                          <p className="mt-2 text-xs text-muted">Data: {displayDate(candidate.date)}</p>
                          <p className="text-xs text-muted">Banco: {accounts.find((a) => a.id === (candidate.type === "transfer" ? candidate.fromAccountId : candidate.accountId))?.name || "Conta não encontrada"}</p>
                          <p className="text-xs text-muted">Tipo: {candidate.type === "income" ? "Receita" : candidate.type === "expense" ? "Despesa" : "Transferência"}</p>
                          <p className="mt-2 text-sm font-semibold">{candidate.type === "expense" ? "−" : "+"}{formatBalance(candidate.amountCents)}</p>
                        </div>)}</div> : <p className="text-xs leading-5 text-muted">Nenhum registro correspondente foi encontrado entre os lançamentos atuais ou outras pendências. A suspeita pode ter sido identificada durante a leitura dos extratos, ou o registro original pode ter sido alterado.</p>}
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button type="button" className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-4 py-2 text-xs font-semibold text-white" onClick={() => {
                        if (!window.confirm("Você verificou os registros semelhantes e confirma que esta movimentação é nova? Aprovar adicionará um lançamento e afetará seus saldos.")) return;
                        setTransactions((current) => [...current, { ...item, id: Math.max(Date.now(), ...current.map((t) => t.id + 1)) }]);
                        setPendingTransactions((current) => current.filter((t) => t.id !== item.id));
                      }}>Aprovar lançamento</button>
                      <button type="button" className="rounded-full border border-line px-4 py-2 text-xs font-semibold" onClick={() => {
                        if (window.confirm("Descartar somente esta pendência? Nenhum lançamento confirmado será excluído. Ela não voltará nas próximas importações do Drive.")) { dismissImported(item); setPendingTransactions((current) => current.filter((t) => t.id !== item.id)); }
                      }}>Descartar pendência</button>
                    </div>
                  </div>;
                })}</div>}
            </div>}
            {transactionTab === "transfers" && <div className="surface p-4 md:p-5">
              <h3 className="text-sm font-semibold text-ink">Possíveis transferências entre contas</h3>
              <p className="mt-1 text-xs text-muted">{transferSuggestions.length} par(es) aguardando sua decisão. Confirme apenas movimentações entre suas próprias contas.</p>
              <div className="mt-4 space-y-3">
                {transferSuggestions.length === 0 ? <p className="text-sm text-muted">Nenhuma sugestão pendente de análise.</p> :
                  transferSuggestions.map(renderTransferSuggestion)}
              </div>
            </div>}
                        {transactionTab === "all" && <>
            {/* LISTA */}
            <div className="surface p-5 md:p-6">
              <div className="mb-5">
                <h3 className="font-semibold text-ink">Todos os lançamentos</h3>
                <p className="mt-1 text-xs text-subtle">
                  Exibindo {filteredTransactions.length} de {transactions.length} movimentação(ões)
                </p>
                {reportFocus && <ReportFocusChip label={reportFocus.label} origin={reportFocus.from} onBack={() => { const back = reportFocus.from ?? "Relatórios"; setReportFocus(null); setActive(back); }} onClear={() => setReportFocus(null)} />}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">{(["all", "open", "locked"] as const).map(status => <button key={status} type="button" onClick={() => { setReconciliationFilter(status); setSelectedTransactionIds([]); }} aria-pressed={reconciliationFilter === status} className={`rounded-full border px-3 py-2 text-xs font-semibold ${reconciliationFilter === status ? "border-[#B9CBE1] bg-white text-ink" : "border-white/80 bg-white/40 text-subtle"}`}>{status === "all" ? "Todos" : status === "open" ? "A conferir" : "Conferidos"}</button>)}</div>
                  <input type="search" aria-label="Pesquisar lançamentos" value={transactionSearch} onChange={event => { setTransactionSearch(event.target.value); setSelectedTransactionIds([]); }} placeholder="Descrição, categoria, data ou valor"
                    className="w-full rounded-full border border-line bg-white px-4 py-2 text-sm outline-none sm:w-80" />
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    {([
                      ["all", "Todos"],
                      ["income", "Receitas"],
                      ["expense", "Despesas"],
                      ["transfer", "Transferências"],
                      ["uncategorized", "Sem categoria"],
                    ] as const).map(([filter, label]) => (
                      <button key={filter} type="button" onClick={() => setTransactionTypeFilter(filter)}
                        aria-pressed={transactionTypeFilter === filter}
                        className={`rounded-full border px-4 py-2.5 text-sm font-semibold backdrop-blur-xl transition-all ${transactionTypeFilter === filter
                          ? filter === "income" ? "border-emerald-300/80 bg-emerald-300/45 text-emerald-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]" : filter === "expense" ? "border-rose-300/80 bg-rose-300/45 text-rose-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]" : "border-slate-300 bg-white/90 text-ink shadow-sm"
                          : "border-white/90 bg-white/55 text-muted hover:bg-white/85"}`}>{label}</button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 rounded-2xl border border-white/90 bg-white/65 px-3 py-2 backdrop-blur-xl">
                    <span className="text-xs font-medium text-muted">Mês</span>
                    <MonthInput value={transactionMonthFilter} onChange={setTransactionMonthFilter}
                      aria-label="Filtrar lançamentos por mês (MM/AAAA)" className="w-[76px] min-w-0 bg-transparent text-sm text-ink outline-none" />
                    {transactionMonthFilter && <button type="button" onClick={() => setTransactionMonthFilter("")} className="text-xs font-medium text-subtle hover:text-ink">Limpar</button>}
                  </label>
                </div>
              </div>

              {filteredTransactions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D5DFEA] bg-white/40 px-5 py-12 text-center">
                  <div className="text-3xl text-[#91A9C8]">⇄</div>
                  <h4 className="mt-3 font-medium text-[#43536A]">
                    Nenhum lançamento corresponde aos filtros
                  </h4>
                  <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-subtle">
                    Seus lançamentos continuam cadastrados. Ajuste a pesquisa abaixo ou limpe os filtros para vê-los novamente.
                  </p>
                  <label className="mx-auto mt-5 flex max-w-md flex-col gap-2 text-left text-xs font-semibold text-muted">
                    Pesquisar
                    <input type="search" value={transactionSearch}
                      onChange={event => setTransactionSearch(event.target.value)}
                      placeholder="Digite ou apague a descrição pesquisada"
                      className="w-full rounded-xl border border-white/90 bg-white/80 px-4 py-3 text-sm font-normal text-ink outline-none focus:border-[#A7BBD6]" />
                  </label>
                  <button type="button"
                    onClick={() => { setTransactionColumnFilters({ date: "", description: "", category: "", amount: "" }); setTransactionSearch(""); setTransactionTypeFilter("all"); setReconciliationFilter("all"); setTransactionMonthFilter(""); }}
                    className="mt-4 rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">
                    Limpar todos os filtros
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="sticky top-0 z-40 mb-3 flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-white/85 bg-[#F1F3F8]/95 px-3 py-2 text-xs text-muted shadow-[0_6px_20px_rgba(65,85,115,0.10)] backdrop-blur-2xl">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={filteredTransactions.length > 0 && filteredTransactions.every(t => selectedTransactionIds.includes(t.id))} onChange={event => setSelectedTransactionIds(event.target.checked ? filteredTransactions.map(t => t.id) : [])} /> Selecionar visíveis</label>
                    {selectedTransactionIds.length > 0 && <span>{selectedTransactionIds.length} selecionado(s)</span>}
                    {selectedTransactionIds.length > 1 && <>
                    <button type="button" disabled={!selectedTransactionIds.some(id => !lockedTransactionIds.includes(id))} onClick={() => setTransactionLock(selectedTransactionIds.filter(id => !lockedTransactionIds.includes(id)), true)} className="rounded-full bg-white/90 px-3 py-1.5 font-semibold disabled:opacity-40">Conferir selecionados</button>
                    <button type="button" disabled={!selectedTransactionIds.some(id => lockedTransactionIds.includes(id))} onClick={() => setTransactionLock(selectedTransactionIds.filter(id => lockedTransactionIds.includes(id)), false)} className="rounded-full bg-white/90 px-3 py-1.5 font-semibold disabled:opacity-40">Reabrir selecionados</button>
                <button type="button" disabled={!selectedTransactionIds.length} onClick={() => setBulkCategoryOpen(open => !open)} className="rounded-full border border-indigo-200 bg-indigo-50/85 px-3 py-2 font-semibold text-ink disabled:opacity-40">Editar categoria em lote</button>
                <button type="button" disabled={selectedTransactionIds.length !== 2} onClick={pairSelectedAsTransfer} className="rounded-full border border-sky-200 bg-sky-50/85 px-3 py-2 font-semibold text-ink disabled:opacity-40">Vincular como transferência</button>
                    </>}
                  </div>
                  {bulkCategoryOpen && selectedTransactionIds.length > 1 && (
                    <div className="relative z-40 mb-3 flex flex-wrap items-end gap-3 rounded-2xl border border-white/90 bg-white/85 p-4 shadow-lg backdrop-blur-2xl">
                      <div className="relative z-50 min-w-[240px] flex-[2]">
                        <GlassSubcategoryPicker categories={categories.filter(category => category.type === "income" || category.type === "expense")} categoryId={bulkCategoryId} subcategoryId={bulkSubcategoryId} onPick={(categoryId, subcategoryId) => { setBulkCategoryId(categoryId); setBulkSubcategoryId(subcategoryId); }} />
                        <p className="mt-1 text-xs text-subtle">Digite a subcategoria; a categoria será identificada automaticamente.</p>
                      </div>
                      {bulkCategoryId && <div className="min-w-[160px] rounded-xl border border-line bg-white/65 px-3 py-2 text-sm text-ink"><span className="block text-xs text-subtle">Categoria identificada</span><strong>{categories.find(category => category.id === bulkCategoryId)?.name}</strong></div>}
                      <button type="button" onClick={applyBulkCategory} disabled={!bulkCategoryId || !bulkSubcategoryId} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">Aplicar aos selecionados</button>
                      <button type="button" onClick={() => setBulkCategoryOpen(false)} className="rounded-full border border-line bg-white px-4 py-2.5 text-sm">Cancelar</button>
                      <p className="w-full text-xs text-subtle">Lançamentos conferidos, transferências vinculadas e tipos incompatíveis não serão alterados.</p>
                    </div>
                  )}
                  <div className="sticky top-12 z-30 mb-2 hidden grid-cols-[32px_120px_88px_minmax(170px,2fr)_minmax(130px,1.2fr)_minmax(100px,1fr)_120px] items-start gap-3 rounded-xl border border-white/75 bg-[#F1F3F8]/95 px-4 py-3 shadow-[0_6px_20px_rgba(65,85,115,0.10)] backdrop-blur-2xl xl:grid">
                    <span aria-label="Seleção" />
                    <span className="text-xs font-semibold uppercase tracking-wide text-subtle">Situação</span>
                    {(["date", "description", "category"] as const).map(column => (
                      <div key={column} className="min-w-0 space-y-2">
                        <button type="button" onClick={() => changeTransactionSort(column)} className="flex items-center gap-1 text-left text-xs font-semibold uppercase tracking-wide text-subtle">{({date:"Data",description:"Descrição",category:"Categoria"} as const)[column]} {transactionSort === column ? (transactionSortDirection === "asc" ? "↑" : "↓") : "↕"}</button>
                        {showColumnFilters && <input value={transactionColumnFilters[column]} onChange={event => setTransactionColumnFilters(current => ({...current,[column]:event.target.value}))} placeholder="Filtrar..." aria-label={`Filtrar ${column}`} className="w-full min-w-0 rounded-lg border border-line bg-white/80 px-2 py-2 text-xs outline-none" />}
                      </div>
                    ))}
                    <span className="text-xs font-semibold uppercase tracking-wide text-subtle">Conta</span>
                    <div className="min-w-0 space-y-2 text-right">
                      <button type="button" onClick={() => changeTransactionSort("amount")} className="ml-auto flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-subtle">Valor {transactionSort === "amount" ? (transactionSortDirection === "asc" ? "↑" : "↓") : "↕"}</button>
                      {showColumnFilters && <input value={transactionColumnFilters.amount} onChange={event => setTransactionColumnFilters(current => ({...current,amount:event.target.value}))} placeholder="Ex.: 25,90" aria-label="Filtrar amount" className="w-full min-w-0 rounded-lg border border-line bg-white/80 px-2 py-2 text-xs outline-none" />}
                    </div>
                  </div>
                  {showColumnFilters && <div className="mb-3 grid grid-cols-2 gap-2 xl:hidden">{(["date","description","category","amount"] as const).map(column => <label key={column} className="space-y-1 text-xs text-muted">{({date:"Data",description:"Descrição",category:"Categoria",amount:"Valor"} as const)[column]}<input value={transactionColumnFilters[column]} onChange={event => setTransactionColumnFilters(current => ({...current,[column]:event.target.value}))} placeholder="Filtrar..." className="w-full rounded-lg border border-line bg-white/80 px-2 py-2" /></label>)}</div>}
                  {filteredTransactions.slice(0, extratosShown).map((transaction) => (
                    <div key={transaction.id} style={transactionRowStyle(transaction.type, isTransactionLocked(transaction.id))} onClick={(event) => { if ((event.target as HTMLElement).closest("button, input, select, textarea, a, label, [role='combobox'], [role='listbox']")) return; if (isTransactionLocked(transaction.id)) return; editId === transaction.id ? setEditId(null) : startEdit(transaction); }} className={`relative my-1.5 rounded-[16px] border py-3 pl-5 pr-4 transition-shadow hover:shadow-[0_6px_20px_rgba(28,42,66,0.08)] ${isTransactionLocked(transaction.id) ? "cursor-default" : "cursor-pointer"} ${editId === transaction.id ? "z-30 overflow-visible ring-1 ring-[#A7BBD6] shadow-md" : "z-0 overflow-hidden"}`}>
                      <div className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 xl:grid-cols-[32px_120px_88px_minmax(170px,2fr)_minmax(130px,1.2fr)_minmax(100px,1fr)_120px] xl:items-start">
                        <input type="checkbox" aria-label={`Selecionar lançamento ${transaction.id}`} checked={selectedTransactionIds.includes(transaction.id)} onChange={event => setSelectedTransactionIds(current => event.target.checked ? [...current,transaction.id] : current.filter(id => id !== transaction.id))} className="mt-1" />
                        <div className="col-start-2 flex flex-wrap items-center gap-2 xl:col-start-2">
                          {isTransactionLocked(transaction.id) ? <button type="button" title="Clique para reabrir este lançamento" onClick={() => setTransactionLock([transaction.id], false)} className="relative after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full md:h-7 bg-[rgba(28,42,66,0.06)] px-2.5 text-xs font-medium text-muted hover:bg-[rgba(28,42,66,0.1)]"><svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3"><path d="M4.5 7V5.5a3.5 3.5 0 0 1 7 0V7M3.5 7h9v6.5h-9z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg>Conferido</button> : transaction.categoryId && transaction.subcategoryId ? <button type="button" title="Clique para marcar como conferido" onClick={() => setTransactionLock([transaction.id], true)} className="relative after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full md:h-7 bg-amber-100/80 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-200/80"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />Conferir</button> : <span className="relative after:absolute after:-inset-x-1 after:-inset-y-2 after:content-[''] inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full md:h-7 bg-amber-100/80 px-2.5 text-xs font-semibold text-amber-800"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />Sem categoria</span>}
                          {!isTransactionLocked(transaction.id) && <button type="button" onClick={() => deleteTransaction(transaction.id)} className="text-xs font-medium text-muted transition-colors hover:text-rose-700" title="Excluir lançamento">Excluir</button>}
                          {transaction.ignored && <span title="Fora dos relatórios e totais; continua no saldo" className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-[rgba(28,42,66,0.06)] px-2.5 text-[11px] font-medium text-muted">Ignorada</span>}
                        </div>
                        <span className="col-start-2 text-xs text-muted xl:col-start-3 xl:pt-1">{displayDate(transaction.date)}</span>
                        <button type="button" disabled={isTransactionLocked(transaction.id)} aria-expanded={editId === transaction.id} onClick={() => editId === transaction.id ? setEditId(null) : startEdit(transaction)} className="col-start-2 min-w-0 whitespace-normal break-words text-left text-sm font-medium leading-relaxed text-ink disabled:cursor-default xl:col-start-4">{transaction.displayDescription || transaction.description}</button>
                        <span className="col-start-2 min-w-0 whitespace-normal break-words text-xs leading-relaxed text-muted xl:col-start-5 xl:pt-1">{getCategoryNames(transaction).group}{getCategoryNames(transaction).subcategory ? " → " + getCategoryNames(transaction).subcategory : ""}</span>
                        <span className="col-start-2 min-w-0 whitespace-normal break-words text-xs text-muted xl:col-start-6 xl:pt-1">{getTransactionAccountName(transaction)}</span>
                        <button type="button" disabled={isTransactionLocked(transaction.id)} aria-expanded={editId === transaction.id} onClick={() => editId === transaction.id ? setEditId(null) : startEdit(transaction)} className={`col-start-2 whitespace-nowrap text-left text-sm font-semibold disabled:cursor-default xl:col-start-7 xl:text-right ${transaction.type === "income" ? "text-emerald-700" : transaction.type === "expense" ? "text-expense" : "text-muted"}`}>{transaction.type === "income" ? "+" : transaction.type === "expense" ? "−" : ""}{formatBalance(transaction.amountCents)} {!isTransactionLocked(transaction.id) && <span className="text-[#7A8BA4]">{editId === transaction.id ? "⌃" : "⌄"}</span>}</button>
                      </div>
                      {editId === transaction.id && editItem && !isTransactionLocked(transaction.id) && <div className="mt-4 space-y-3 border-t border-line pt-4">
                        <label className="block space-y-1"><span className="text-xs text-muted">Descrição exibida</span><input value={editDescription} onChange={(event) => setEditDescription(event.target.value)} className="w-full rounded-xl border border-line bg-white p-2.5 text-sm" /></label>
                        {(editItem.type === "income" || editItem.type === "expense") && <div className="flex flex-wrap gap-2" role="group" aria-label="Natureza da movimentação">
                          {(editItem.type === "income" ? [{value:"income",label:"Receita"},{value:"reimbursement",label:"Reembolso"},{value:"transfer",label:"Transferência"}] : [{value:"expense",label:"Despesa"},{value:"passthrough",label:"Repasse"},{value:"transfer",label:"Transferência"}]).map(option => {
                            const selected = editAsTransfer ? option.value === "transfer" : editItem.type === "income" ? (editIsReimbursement ? option.value === "reimbursement" : option.value === "income") : (editIsPassThrough ? option.value === "passthrough" : option.value === "expense");
                            return <button key={option.value} type="button" aria-pressed={selected} onClick={() => { const transfer = option.value === "transfer"; setEditAsTransfer(transfer); setEditIsReimbursement(option.value === "reimbursement"); setEditIsPassThrough(option.value === "passthrough"); setEditTransferError(""); setEditTransferDestination(""); setEditTransferMatchingIncome(""); if (!selected) {setEditCategoryId("");setEditSubcategoryId("");} }} className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${selected ? "border-[#9DB4D2] bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 text-white" : "border-white/80 bg-white/60 text-muted"}`}>{option.label}</button>;
                          })}
                        </div>}
                        {editItem.type === "expense" && editIsPassThrough && !editAsTransfer && <p className="text-xs text-muted">Repasse é a parte de uma receita que vai para outra pessoa: escolha a categoria da receita, que fica com o valor líquido.</p>}
                        {editItem.type === "income" && editIsReimbursement && !editAsTransfer && <p className="text-xs text-muted">Reembolso reduz as despesas da categoria escolhida sem alterar o saldo bancário.</p>}
                        {(editItem.type === "income" || editItem.type === "expense") && editAsTransfer && <div className="space-y-3 rounded-xl border border-line bg-white/65 p-3">
                          <label className="block space-y-1"><span className="text-xs text-muted">{editItem.type === "income" ? "Conta de origem" : "Conta de destino"}</span><select value={editTransferDestination} onChange={event => {setEditTransferDestination(event.target.value);setEditTransferMatchingIncome("");setEditTransferError("");}} className="w-full rounded-xl border border-line bg-white p-2.5 text-sm"><option value="">Selecione a conta</option>{accounts.filter(account => account.id !== editItem.accountId).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}<option value="terceiros">{THIRD_PARTY_LABEL} (fora das minhas contas)</option></select></label>
                          {editTransferDestination === "terceiros" && <p className="text-xs text-muted">{editItem.type === "income" ? "Dinheiro de outras pessoas que entrou na sua conta" : "Dinheiro que saiu da sua conta para outras pessoas"}: muda o saldo da conta, mas fica fora das suas receitas e despesas.</p>}
                          {editTransferDestination !== "terceiros" && (() => { const matches = transactions.filter(item => item.type === (editItem.type === "income" ? "expense" : "income") && item.accountId === Number(editTransferDestination) && item.amountCents === editItem.amountCents && !item.internalTransferPairId && Math.abs(Date.parse(item.date + "T12:00:00Z") - Date.parse(editItem.date + "T12:00:00Z")) <= 3 * 86400000); return matches.length > 0 ? <label className="block space-y-1"><span className="text-xs text-muted">{editItem.type === "income" ? "Saída correspondente" : "Entrada correspondente"} (obrigatória quando encontrada)</span><select value={editTransferMatchingIncome} onChange={event => {setEditTransferMatchingIncome(event.target.value);setEditTransferError("");}} className="w-full rounded-xl border border-line bg-white p-2.5 text-sm"><option value="">Selecione a movimentação</option>{matches.map(item => <option key={item.id} value={item.id}>{displayDate(item.date)} · {item.description} · {formatBalance(item.amountCents)}{isTransactionLocked(item.id) ? " (reabra antes)" : ""}</option>)}</select></label> : <p className="text-xs text-amber-800">Nenhuma movimentação correspondente encontrada (mesmo valor, até 3 dias). A transferência movimentará os saldos das duas contas. Confira se a outra movimentação já foi importada.</p>; })()}
                          {editTransferError && <p role="alert" className="text-xs font-semibold text-rose-700">{editTransferError}</p>}
                        </div>}
                        {editItem.type !== "transfer" && !editAsTransfer && <div className="grid gap-3 sm:grid-cols-2">
                          <GlassCategoryPicker categories={editCategories} categoryId={editCategoryId} onPick={(categoryId) => {setEditCategoryId(categoryId);setEditSubcategoryId("");}} onCreate={(name) => {setEditCategoryId(createCategory(name, editCategoryType));setEditSubcategoryId("");}} />
                          <GlassSubcategoryPicker categories={editCategories} categoryId={editCategoryId} subcategoryId={editSubcategoryId} onPick={(categoryId, subcategoryId) => {setEditCategoryId(categoryId);setEditSubcategoryId(subcategoryId);}} onCreate={(name, categoryId) => { const category=categories.find(item=>item.id===categoryId); if(!category)return; const existing=category.subcategories.find(item=>item.name.trim().toLocaleLowerCase("pt-BR")===name.toLocaleLowerCase("pt-BR")); if(existing){setEditSubcategoryId(existing.id);return;} const id="subcategory-"+Date.now()+"-"+Math.random().toString(36).slice(2,7);setCategories(current=>current.map(item=>item.id===categoryId?{...item,subcategories:[...item.subcategories,{id,name}]}:item));setEditSubcategoryId(id); }} />
                        </div>}
                        <label className="block space-y-1"><span className="text-xs text-muted">Por conta de quem? (opcional)</span><input value={editPaidFor} onChange={(event) => setEditPaidFor(event.target.value)} className="w-full rounded-xl border border-line bg-white p-2.5 text-sm" /></label>
                        <p className="text-xs text-subtle">A edição não altera valor, data, conta nem o texto original do extrato.</p>
                        <div className="flex justify-end gap-2"><button type="button" onClick={() => setEditId(null)} className="rounded-full border border-line bg-white px-4 py-2 text-xs font-semibold text-muted">Cancelar</button><button type="button" onClick={saveEdit} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-4 py-2 text-xs font-semibold text-white">{editAsTransfer ? "Confirmar transferência" : "Salvar e conferir"}</button></div>
                      </div>}
                    </div>
                  ))}
                  {filteredTransactions.length > extratosShown && <div className="flex flex-col items-center gap-1 py-4"><button type="button" onClick={() => setExtratosLimit({ key: extratosKey, count: extratosShown + 100 })} className="rounded-full border border-line bg-white/80 px-5 py-2.5 text-sm font-semibold text-ink">Mostrar mais 100</button><span className="text-xs text-subtle">Mostrando {extratosShown} de {filteredTransactions.length}</span></div>}
                  </div>
              )}
            </div>

            </>}

          </div>
        )}

        {/* ================================== */}
        {/* CONTAS */}
        {/* ================================== */}

        {active === "Contas" && selectedAccount && (
          <div className="space-y-6">
            <button
              onClick={() => setSelectedAccountId(null)}
              className="flex items-center gap-2 rounded-full border border-white/90 bg-white/60 px-4 py-2.5 text-sm font-medium text-muted shadow-sm backdrop-blur-xl hover:bg-white"
            >
              ← Voltar para minhas contas
            </button>

            <div className="relative isolate overflow-hidden surface p-7 md:p-9">
              <div className="pointer-events-none absolute -right-12 -top-20 -z-10 h-64 w-64 rounded-full bg-sky-200/70 blur-[75px]" />
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <AccountLogo name={selectedAccount.name} />
                  <div>
                    <p className="font-semibold text-[#354B68]">{selectedAccount.name}</p>
                    <p className="text-xs text-subtle">{selectedAccount.type}</p>
                  </div>
                </div>
                <button
                  onClick={() => editAccount(selectedAccount)}
                  className="rounded-full border border-white bg-white/70 px-4 py-2 text-xs font-medium text-muted shadow-sm hover:bg-white"
                >
                  Editar conta
                </button>
              </div>

              <p className="mt-8 text-xs font-medium uppercase tracking-wider text-subtle">Saldo atual</p>
              <h3 className={`mt-2 text-4xl font-semibold tracking-tight ${calculateAccountBalance(selectedAccount, transactions) !== null && calculateAccountBalance(selectedAccount, transactions)! < 0 ? "text-rose-700" : "text-ink"}`}>
                {formatBalance(calculateAccountBalance(selectedAccount, transactions))}
              </h3>
              {calculateAccountBalance(selectedAccount, transactions) !== null && calculateAccountBalance(selectedAccount, transactions)! < 0 && (
                <p className="mt-2 text-xs font-medium text-rose-700">⚠ Saldo negativo</p>
              )}
              <p className="mt-3 text-xs text-subtle">
                {selectedAccount.source === "manual"
                  ? "Saldo calculado a partir do saldo inicial"
                  : selectedAccount.source === "statement"
                  ? "Saldo calculado por extrato"
                  : "Aguardando informação de saldo"}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="surface p-5">
                <p className="text-sm text-subtle">Total de entradas</p>
                <h3 className="mt-4 text-2xl font-semibold text-income">
                  {formatBalance(accountTotals.incomeCents)}
                </h3>
              </div>
              <div className="surface p-5">
                <p className="text-sm text-subtle">Total de saídas</p>
                <h3 className="mt-4 text-2xl font-semibold text-expense">
                  {formatBalance(accountTotals.expenseCents)}
                </h3>
              </div>
            </div>

            <div className="surface p-5 md:p-6">
              <h3 className="font-semibold text-ink">Histórico de movimentações</h3>
              <p className="mt-1 text-xs text-subtle">Entradas, saídas e transferências desta conta</p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">{accountTransactions.length} movimentação(ões)</span>
                <button type="button" onClick={() => setSelectedTransactionIds(accountTransactions.filter(item=>!isTransactionLocked(item.id)).map(item=>item.id))} className="rounded-full border border-white/90 bg-white/65 px-3 py-2 text-xs text-muted">Selecionar a conferir</button>
                <button type="button" onClick={() => setSelectedTransactionIds([])} className="rounded-full border border-white/90 bg-white/65 px-3 py-2 text-xs text-muted">Limpar seleção</button>
              </div>
              {accountTransactions.filter(item=>selectedTransactionIds.includes(item.id)).length > 1 && (
              <div className="glass sticky top-2 z-40 mt-3 flex items-center gap-2 overflow-x-auto whitespace-nowrap rounded-[14px] px-3 py-2 text-[11px] md:flex-wrap md:text-xs">
                <span className="text-muted">{accountTransactions.filter(item=>selectedTransactionIds.includes(item.id)).length} selecionado(s)</span>
                <button type="button" disabled={!accountTransactions.some(item=>selectedTransactionIds.includes(item.id)&&!isTransactionLocked(item.id))} onClick={() => setTransactionLock(accountTransactions.filter(item=>selectedTransactionIds.includes(item.id)&&!isTransactionLocked(item.id)).map(item=>item.id),true)} className="rounded-full bg-white/90 px-3 py-2 font-semibold text-muted disabled:opacity-40">Conferir</button>
                <button type="button" disabled={!accountTransactions.some(item=>selectedTransactionIds.includes(item.id)&&isTransactionLocked(item.id))} onClick={() => setTransactionLock(accountTransactions.filter(item=>selectedTransactionIds.includes(item.id)&&isTransactionLocked(item.id)).map(item=>item.id),false)} className="rounded-full bg-white/90 px-3 py-2 font-semibold text-muted disabled:opacity-40">Reabrir selecionados</button>
                <button type="button" disabled={selectedTransactionIds.length !== 2} onClick={pairSelectedAsTransfer} className="rounded-full border border-sky-200 bg-sky-50/85 px-3 py-2 font-semibold text-ink disabled:opacity-40">Vincular como transferência</button>
              </div>
              )}
              <div className="sticky top-12 z-30 mt-3 hidden gap-3 rounded-xl border border-white/80 bg-[#F1F3F8]/95 px-3 py-3 text-[11px] font-semibold uppercase tracking-wider text-subtle backdrop-blur-2xl md:grid md:grid-cols-[28px_110px_105px_minmax(0,2fr)_minmax(0,1fr)_105px]">
                <span>✓</span><span>Situação</span><span>Data</span><span>Descrição</span><span>Categoria</span><span className="text-right">Valor</span>
              </div>
              {accountTransactions.length===0 ? <p className="py-10 text-center text-sm text-subtle">Nenhuma movimentação registrada nesta conta.</p> :
                <div className="mt-2 space-y-1">
                  {accountTransactions.map(transaction => {
                    const locked=isTransactionLocked(transaction.id);
                    const incoming=transaction.type==="income"||(transaction.type==="transfer"&&transaction.toAccountId===selectedAccount.id);
                    const names=getCategoryNames(transaction);
                    return <div key={transaction.id} onClick={(event) => { if ((event.target as HTMLElement).closest("button, input, select, textarea, a, label, [role='combobox'], [role='listbox']")) return; if (isTransactionLocked(transaction.id)) return; editId === transaction.id ? setEditId(null) : startEdit(transaction); }} style={transactionRowStyle(incoming?"income":"expense", locked)} className={`relative rounded-[16px] border py-3 pl-4 pr-3 md:pl-5 ${editId===transaction.id?"z-20 overflow-visible":"overflow-hidden"}`}>
                      {/* Celular: descrição em largura total, com data, categoria e situação abaixo. Computador: colunas. */}
                      <div className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 md:grid-cols-[28px_110px_105px_minmax(0,2fr)_minmax(0,1fr)_105px] md:gap-3">
                        <input aria-label="Selecionar lançamento" type="checkbox" checked={selectedTransactionIds.includes(transaction.id)} onChange={event=>setSelectedTransactionIds(current=>event.target.checked?[...current,transaction.id]:current.filter(id=>id!==transaction.id))} className="mt-1" />
                        <div className="hidden md:block"><button type="button" onClick={()=>locked?setTransactionLock([transaction.id],false):setTransactionLock([transaction.id],true)} title={locked?"Clique para reabrir":"Clique para conferir"} className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs ${locked?"bg-[rgba(28,42,66,0.06)] font-medium text-muted":"bg-amber-100/80 font-semibold text-amber-800"}`}>{!locked&&<span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />}{locked?"Conferido":(transaction.categoryId && transaction.subcategoryId ? "Conferir" : "Sem categoria")}</button></div>
                        <span className="hidden pt-1 text-xs text-muted md:block">{displayDate(transaction.date)}</span>
                        <button type="button" onClick={()=>{if(locked)return;editId===transaction.id?setEditId(null):startEdit(transaction)}} className="min-w-0 break-words text-left text-sm font-medium leading-snug text-ink">{transaction.displayDescription||transaction.description}
                          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-normal text-muted md:hidden">
                            <span>{displayDate(transaction.date)}</span><span aria-hidden="true">·</span><span className="break-words">{names.group}{names.subcategory?" → "+names.subcategory:""}</span>
                          </span>
                        </button>
                        <span className="hidden break-words text-xs leading-5 text-muted md:block">{names.group} {names.subcategory?"→ "+names.subcategory:""}</span>
                        <div className="flex flex-col items-end whitespace-nowrap text-right"><div><span className={`text-sm font-semibold tabular-nums ${incoming?"text-income":"text-expense"}`}>{incoming?"+":"−"}{formatBalance(transaction.amountCents)}</span>{!locked&&<button type="button" onClick={()=>editId===transaction.id?setEditId(null):startEdit(transaction)} className="ml-1 text-xs text-muted" aria-label="Editar lançamento">⌄</button>}</div>
                          <button type="button" onClick={()=>locked?setTransactionLock([transaction.id],false):setTransactionLock([transaction.id],true)} className={`mt-1.5 inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] md:hidden ${locked?"bg-[rgba(28,42,66,0.06)] text-muted":"bg-amber-100/80 font-semibold text-amber-800"}`}>{locked?"Conferido":(transaction.categoryId && transaction.subcategoryId ? "Conferir" : "Sem categoria")}</button>
                        </div>
                      </div>
                      {editId===transaction.id&&!locked&&<div className="mt-4 space-y-4 border-t border-white/60 pt-4">
                        <label className="block text-xs text-muted">Descrição exibida<input value={editDescription} onChange={event=>setEditDescription(event.target.value)} className="mt-1 w-full rounded-xl border border-white/80 bg-white/75 p-3 text-sm text-ink" /></label>
                        {transaction.type==="expense"&&<div className="flex gap-2">{["Despesa","Repasse"].map((label,index)=><button key={label} type="button" onClick={()=>{setEditIsPassThrough(index===1);setEditCategoryId("");setEditSubcategoryId("");}} className={`rounded-full border px-4 py-2 text-xs font-semibold ${editIsPassThrough===(index===1)?"bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 text-white":"bg-white/65 text-muted"}`}>{label}</button>)}</div>}
                        {transaction.type==="income"&&<div className="flex gap-2">{["Receita","Reembolso"].map((label,index)=><button key={label} type="button" onClick={()=>{setEditIsReimbursement(index===1);setEditCategoryId("");setEditSubcategoryId("");}} className={`rounded-full border px-4 py-2 text-xs font-semibold ${editIsReimbursement===(index===1)?"bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 text-white":"bg-white/65 text-muted"}`}>{label}</button>)}</div>}
                        {transaction.type!=="transfer"&&<div className="grid gap-3 md:grid-cols-2"><GlassCategoryPicker categories={editCategories} categoryId={editCategoryId} onPick={id=>{setEditCategoryId(id);setEditSubcategoryId("");}} onCreate={(name) => {setEditCategoryId(createCategory(name, editCategoryType));setEditSubcategoryId("");}}/><GlassSubcategoryPicker categories={editCategories} categoryId={editCategoryId} subcategoryId={editSubcategoryId} onPick={(cat,sub)=>{setEditCategoryId(cat);setEditSubcategoryId(sub);}} onCreate={(name, categoryId) => { const category=categories.find(item=>item.id===categoryId); if(!category)return; const existing=category.subcategories.find(item=>item.name.trim().toLocaleLowerCase("pt-BR")===name.toLocaleLowerCase("pt-BR")); if(existing){setEditSubcategoryId(existing.id);return;} const id="subcategory-"+Date.now()+"-"+Math.random().toString(36).slice(2,7);setCategories(current=>current.map(item=>item.id===categoryId?{...item,subcategories:[...item.subcategories,{id,name}]}:item));setEditSubcategoryId(id); }}/></div>}
                        <label className="block text-xs text-muted">Por conta de quem? (opcional)<input value={editPaidFor} onChange={event=>setEditPaidFor(event.target.value)} className="mt-1 w-full rounded-xl border border-white/80 bg-white/75 p-3 text-sm text-ink" /></label>
                        <div className="flex justify-end gap-2"><button type="button" onClick={()=>setEditId(null)} className="rounded-full bg-white/70 px-4 py-2 text-xs">Cancelar</button><button type="button" onClick={saveEdit} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-4 py-2 text-xs font-semibold text-white">Salvar e conferir</button></div>
                      </div>}
                    </div>;
                  })}
                </div>}

            </div>
          </div>
        )}

        {active === "Contas" && !selectedAccount && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="relative isolate overflow-hidden surface p-5">
                <div className="pointer-events-none absolute -right-10 -top-16 -z-10 h-36 w-36 rounded-full bg-sky-200/70 blur-[60px]" />
                <p className="text-sm text-subtle">Saldo consolidado</p>
                <h3 className="mt-3 text-2xl font-semibold text-ink">{formatBalance(totalBalanceCents)}</h3>
                <p className="mt-2 text-xs text-subtle">{excludedAccountNames.length ? "Sem " + excludedAccountNames.join(", ") : "Saldos iniciais e movimentações"}</p>
              </div>
              <div className="surface p-5">
                <p className="text-sm text-subtle">Contas cadastradas</p>
                <h3 className="mt-3 text-2xl font-semibold text-ink">{accounts.length}</h3>
                <p className="mt-2 text-xs text-subtle">Instituições financeiras</p>
              </div>
              <div className="surface p-5">
                <p className="text-sm text-subtle">Saldos informados</p>
                <h3 className="mt-3 text-2xl font-semibold text-ink">{accountsWithBalance} de {accounts.length}</h3>
                <p className="mt-2 text-xs text-subtle">Contas com saldo cadastrado</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-ink">Minhas contas</h3>
                <p className="mt-1 text-sm text-subtle">Clique em uma conta para consultar os detalhes.</p>
              </div>
              <button
                onClick={() => {
                  setShowAccountForm(true);
                  setAccountError("");
                }}
                className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white"
              >
                + Adicionar conta
              </button>
            </div>

            {showAccountForm && editingId === null && (
              <div className="surface p-6">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-ink">
                      {editingId !== null ? "Editar conta" : "Nova conta"}
                    </h3>
                    <p className="mt-1 text-xs text-subtle">Informe os dados da sua conta bancária.</p>
                  </div>
                  <button onClick={closeAccountForm} className="text-xl text-subtle">×</button>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <label className="space-y-2">
                    <span className="text-xs font-medium text-muted">Instituição financeira</span>
                    <input
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="Ex.: Nubank, Inter, Caixa..."
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-xs font-medium text-muted">Tipo de conta</span>
                    <select
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value)}
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none"
                    >
                      <option>Conta corrente</option>
                      <option>Conta poupança</option>
                      <option>Conta de pagamento</option>
                      <option>Conta salário</option>
                      <option>Outra</option>
                    </select>
                  </label>
                  <label className="flex items-start gap-2.5 text-sm text-ink sm:col-span-2">
                    <input type="checkbox" checked={accountExcludeFromTotal} onChange={(e) => setAccountExcludeFromTotal(e.target.checked)} className="mt-0.5 h-4 w-4" />
                    <span>Não somar no meu saldo total<span className="block text-xs text-subtle">Para dinheiro que não é seu, como uma caixinha da família. O saldo da conta continua aparecendo.</span></span>
                  </label>
                </div>

                {balanceMethod === "manual" && (
                  <label className="mt-5 block space-y-2">
                    <span className="text-xs font-medium text-muted">Saldo inicial (R$)</span>
                    <input
                      value={initialBalance}
                      onChange={(e) => {
                        setInitialBalance(e.target.value);
                        setAccountError("");
                      }}
                      placeholder="Ex.: 1.500,00"
                      inputMode="decimal"
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle md:max-w-sm"
                    />
                  </label>
                )}

                {balanceMethod === "manual" && (
                  <label className="mt-5 block space-y-2">
                    <span className="text-xs font-medium text-muted">Data do saldo inicial</span>
                    <input
                      type="date"
                      value={openingBalanceDate}
                      onChange={(e) => { setOpeningBalanceDate(e.target.value); setAccountError(""); }}
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle md:max-w-sm"
                    />
                  </label>
                )}

                {accountError && (
                  <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    {accountError}
                  </div>
                )}

                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <button onClick={closeAccountForm} className="rounded-full border border-line bg-white/70 px-5 py-3 text-sm text-muted">
                    Cancelar
                  </button>
                  <button onClick={saveAccount} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-6 py-3 text-sm font-semibold text-white">
                    Salvar conta
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {accounts.map((account) => (
                <div key={account.id} className="group relative overflow-hidden surface p-5 transition hover:shadow-[0_12px_38px_rgba(80,110,150,0.13)]">
                  <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-sky-100/70 blur-[60px]" />
                  <div className="relative flex items-start justify-between gap-3">
                    <button onClick={() => setSelectedAccountId(account.id)} className="flex items-center gap-3 text-left">
                      <AccountLogo name={account.name} />
                      <div>
                        <h4 className="font-semibold text-[#2D405A]">{account.name}</h4>
                        <p className="mt-1 text-xs text-subtle">{account.type}</p>
                      </div>
                    </button>
                    <button onClick={() => editAccount(account)} className="rounded-full px-3 py-2 text-xs text-[#71839A] hover:bg-white/80">
                      Editar
                    </button>
                  </div>
            {showAccountForm && editingId === account.id && (
              <div className="surface p-6">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-semibold text-ink">
                      {editingId !== null ? "Editar conta" : "Nova conta"}
                    </h3>
                    <p className="mt-1 text-xs text-subtle">Informe os dados da sua conta bancária.</p>
                  </div>
                  <button onClick={closeAccountForm} className="text-xl text-subtle">×</button>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <label className="space-y-2">
                    <span className="text-xs font-medium text-muted">Instituição financeira</span>
                    <input
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="Ex.: Nubank, Inter, Caixa..."
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-xs font-medium text-muted">Tipo de conta</span>
                    <select
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value)}
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none"
                    >
                      <option>Conta corrente</option>
                      <option>Conta poupança</option>
                      <option>Conta de pagamento</option>
                      <option>Conta salário</option>
                      <option>Outra</option>
                    </select>
                  </label>
                  <label className="flex items-start gap-2.5 text-sm text-ink sm:col-span-2">
                    <input type="checkbox" checked={accountExcludeFromTotal} onChange={(e) => setAccountExcludeFromTotal(e.target.checked)} className="mt-0.5 h-4 w-4" />
                    <span>Não somar no meu saldo total<span className="block text-xs text-subtle">Para dinheiro que não é seu, como uma caixinha da família. O saldo da conta continua aparecendo.</span></span>
                  </label>
                </div>

                {balanceMethod === "manual" && (
                  <label className="mt-5 block space-y-2">
                    <span className="text-xs font-medium text-muted">Saldo inicial (R$)</span>
                    <input
                      value={initialBalance}
                      onChange={(e) => {
                        setInitialBalance(e.target.value);
                        setAccountError("");
                      }}
                      placeholder="Ex.: 1.500,00"
                      inputMode="decimal"
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle md:max-w-sm"
                    />
                  </label>
                )}

                {balanceMethod === "manual" && (
                  <label className="mt-5 block space-y-2">
                    <span className="text-xs font-medium text-muted">Data do saldo inicial</span>
                    <input
                      type="date"
                      value={openingBalanceDate}
                      onChange={(e) => { setOpeningBalanceDate(e.target.value); setAccountError(""); }}
                      className="w-full rounded-xl border border-line bg-white/80 px-4 py-3 text-sm outline-none focus:border-subtle md:max-w-sm"
                    />
                  </label>
                )}

                {accountError && (
                  <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    {accountError}
                  </div>
                )}

                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <button onClick={closeAccountForm} className="rounded-full border border-line bg-white/70 px-5 py-3 text-sm text-muted">
                    Cancelar
                  </button>
                  <button onClick={saveAccount} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-6 py-3 text-sm font-semibold text-white">
                    Salvar conta
                  </button>
                </div>
              </div>
            )}


                  <div className="relative mt-7 border-t border-[#E9EEF4] pt-5">
                    <p className="text-xs text-subtle">Saldo da conta{account.excludeFromTotal ? " · fora do saldo total" : ""}</p>
                    <p className={`mt-2 text-2xl font-semibold tracking-tight ${calculateAccountBalance(account, transactions) !== null && calculateAccountBalance(account, transactions)! < 0 ? "text-rose-700" : "text-ink"}`}>
                      {formatBalance(calculateAccountBalance(account, transactions))}
                    </p>
                    {calculateAccountBalance(account, transactions) !== null && calculateAccountBalance(account, transactions)! < 0 && (
                      <p className="mt-2 text-xs font-medium text-rose-700">⚠ Saldo negativo</p>
                    )}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full border border-blue-100 bg-blue-50/70 px-3 py-1.5 text-[11px] font-medium text-blue-700">
                        {account.source === "manual" ? "Saldo calculado a partir do saldo inicial" : account.source === "statement" ? "Saldo calculado por extrato" : "Saldo ainda não informado"}
                      </span>
                      <button onClick={() => removeAccount(account.id)} className="text-xs text-subtle hover:text-rose-600">
                        Excluir conta
                      </button>
                    </div>
                    <button onClick={() => setSelectedAccountId(account.id)} className="mt-5 w-full rounded-full border border-line bg-white/60 px-4 py-3 text-xs font-semibold text-muted transition hover:bg-white">
                      Ver detalhes da conta →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================================== */}
        {/* OUTROS MÓDULOS */}
        {/* ================================== */}

        {active === "Investimentos" && <InvestmentsManager accounts={accounts.map(({ id, name }) => ({ id, name }))} items={investments} onChange={setInvestments} />}

        {active === "Lançamentos" && (
          <div className="space-y-4">
          {showTransactionForm && transactionFormBlock}
          {!reportFocus && <DuplicateNotice transactions={transactions} cardEntries={cardEntries} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onOpen={(month) => { setReconcileMonth(month); setActive("Lançamentos · Conciliação"); }} />}
          {!reportFocus && <ReimbursementReview transactions={transactions} cardEntries={cardEntries} categories={categories} accounts={accounts} lockedTransactionIds={lockedTransactionIds}
            onApply={(next, locked, message) => commitWithUndo(message, { transactions: next, locked })}
            onOpen={(id) => openFromReport("transactions", "entrada em Reembolso", [id], [])} />}
          <UnifiedTransactions onNew={() => { resetTransactionForm(); setShowTransactionForm(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}
            onBulkReview={bulkReview} onBulkClassify={bulkClassify} onPairTransfer={pairAsTransfer} onDelete={deleteTransaction}
            onSetIgnored={(transactionIds, cardIds, ignored) => {
              const tIds = new Set(transactionIds), cIds = new Set(cardIds);
              const total = transactionIds.length + cardIds.length;
              commitWithUndo(ignored ? (total === 1 ? "1 lançamento ignorado: saiu dos relatórios." : total + " lançamentos ignorados: saíram dos relatórios.") : (total === 1 ? "1 lançamento voltou a contar nos relatórios." : total + " lançamentos voltaram a contar nos relatórios."), {
                ...(transactionIds.length ? { transactions: transactions.map((item) => tIds.has(item.id) ? { ...item, ignored: ignored || undefined } : item) } : {}),
                ...(cardIds.length ? { cards: cardEntries.map((entry) => cIds.has(entry.id) ? { ...entry, ignored: ignored || undefined } : entry) } : {}),
              });
            }}
            importPending={{ count: pendingTransactions.length, onReview: () => { setActive("Lançamentos · Extratos"); setTransactionTab("pending"); } }}
            transferSuggestions={{ count: transferSuggestions.length, list: transferSuggestions.map(renderTransferSuggestion) }} onCreateCategory={createCategory} onCreateSubcategory={createSubcategory} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds}
            focus={reportFocus} onClearFocus={() => setReportFocus(null)} onBackToReport={() => { const back = reportFocus?.from ?? "Relatórios"; setReportFocus(null); setActive(back); }}
            onClassifyTransaction={(id, categoryId, subcategoryId, isReimbursement, reimbursesId) => {
              const category = categories.find((item) => item.id === categoryId);
              const subcategory = category?.subcategories.find((item) => item.id === subcategoryId);
              if (!category || !subcategory) return;
              setTransactions((current) => current.map((item) => item.id === id && item.type !== "transfer" ? { ...item, categoryId, subcategoryId, group: category.name, subcategory: subcategory.name, isReimbursement: item.type === "income" ? isReimbursement : false, reimbursesId: item.type === "income" && isReimbursement ? reimbursesId : undefined, isPassThrough: item.type === "expense" && category.type === "income" ? true : undefined } : item));
              setLockedTransactionIds((current) => Array.from(new Set([...current, id])));
            }}
            onToggleLock={(id, locked) => setLockedTransactionIds((current) => locked ? Array.from(new Set([...current, id])) : current.filter((item) => item !== id))}
            onClassifyCard={(id, categoryId, subcategoryId) => setCardEntries((current) => current.map((entry) => entry.id === id ? { ...entry, categoryId, subcategoryId, reviewed: true } : entry))}
            onToggleCardReview={(id, reviewed) => setCardEntries((current) => current.map((entry) => entry.id === id ? { ...entry, reviewed } : entry))}
            onSetReceivable={(kind, id, people) => {
              if (kind === "conta") setTransactions((current) => current.map((item) => item.id === id && item.type === "expense" ? { ...item, ...planShares([item], people).get(item.id) } : item));
              // Compra parcelada: a marcação vale para todas as parcelas, e os valores são da compra toda, repartidos entre elas.
              else setCardEntries((current) => {
                const members = installmentGroups(current).get(id as string) ?? current.filter((entry) => entry.id === id);
                const plan = planShares(members, people);
                return current.map((entry) => plan.has(entry.id) ? { ...entry, ...plan.get(entry.id) } : entry);
              });
            }}
            onSetCardCredit={(id, nature) => commitWithUndo(nature === "payment" ? "Marcado como pagamento da fatura." : nature === "cashback" ? "Marcado como cashback e conferido." : "Marcado como ajuste de fatura e conferido.", {
              cards: cardEntries.map((entry) => entry.id !== id ? entry : nature === "payment"
                ? { ...entry, kind: "payment" as const, creditNature: undefined, refundedPurchaseId: undefined, categoryId: undefined, subcategoryId: undefined }
                : { ...entry, kind: "credit" as const, creditNature: nature, refundedPurchaseId: undefined, categoryId: undefined, subcategoryId: undefined, reviewed: true }),
            })}
            onConfirmMany={(transactionIds, cardIds) => {
              const ids = new Set(cardIds);
              commitWithUndo((transactionIds.length + cardIds.length) + " lançamento(s) conferido(s).", {
                ...(transactionIds.length ? { locked: Array.from(new Set([...lockedTransactionIds, ...transactionIds])) } : {}),
                ...(cardIds.length ? { cards: cardEntries.map((entry) => ids.has(entry.id) ? { ...entry, reviewed: true } : entry) } : {}),
              });
            }}
            onOpenFull={(kind, id) => openFromReport(kind === "conta" ? "transactions" : "cards", "lançamento selecionado", kind === "conta" ? [id as number] : [], kind === "cartao" ? [id as string] : [])}
          />
          </div>
        )}

        {active === "Lançamentos · Conciliação" && (
          <Reconcile key={reconcileMonth ?? "auto"} initialMonth={reconcileMonth ?? undefined} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} onReconcile={reconcile} />
        )}

        {active === "Lançamentos · Cartões" && (
          <CardsManager entries={cardEntries} onChange={setCardEntries} onUndoableChange={(next, message) => commitWithUndo(message, { cards: next })} categories={categories} onCategoriesChange={setCategories} cards={cards} onCardsChange={changeCards}
            focusIds={reportFocus?.cardIds} focusNotice={reportFocus && <ReportFocusChip label={reportFocus.label} origin={reportFocus.from} onBack={() => { const back = reportFocus.from ?? "Relatórios"; setReportFocus(null); setActive(back); }} onClear={() => setReportFocus(null)} />} />
        )}
        {active === "Assinaturas" && <Subscriptions transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} state={subscriptions} onStateChange={setSubscriptions} onApply={commitWithUndo} />}
        {active === "Cartões" && <CardInvoiceHistory entries={cardEntries} cards={cards} onCardsChange={changeCards} categories={categories} transactions={transactions} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onApply={commitWithUndo} />}

        {active === "Central de Importações" && <DriveSettings transactions={transactions} pendingTransactions={pendingTransactions} dismissedImportKeys={dismissedImportKeys} accounts={accounts} categories={categories} cardEntries={cardEntries} cards={cards} importDestinations={importDestinations} onImportDestinations={setImportDestinations}
          onImport={addImportedTransactions} onCardImport={addImportedCards} onPending={addPendingTransactions} />}
        {active === "Categorias" && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={()=>setCategoryScreen("categories")} className={`rounded-full px-5 py-3 text-sm font-semibold ${categoryScreen==="categories"?"bg-white/90 text-ink shadow-sm":"bg-white/40 text-muted"}`}>Categorias e subcategorias</button>
              <button type="button" onClick={()=>setCategoryScreen("rules")} className={`rounded-full px-5 py-3 text-sm font-semibold ${categoryScreen==="rules"?"bg-white/90 text-ink shadow-sm":"bg-white/40 text-muted"}`}>Classificação por descrição</button>
            </div>
            {categoryScreen==="categories"?<CategoriesManager onDeleteWithTransfer={deleteCategoryWithTransfer} categories={categories} onChange={setCategories} usedCategoryIds={[...transactions,...cardEntries,...descriptionRules].map(t=>t.categoryId).filter((id):id is string=>Boolean(id))} usedSubcategoryIds={[...transactions,...cardEntries,...descriptionRules].map(t=>t.subcategoryId).filter((id):id is string=>Boolean(id))}/>:<DescriptionRules rules={descriptionRules} onChange={setDescriptionRules} categories={categories} onReclassify={reclassifyByDescriptionRules}/>}
          </div>
        )}

        {active === "Orçamento" && <BudgetScreen transactions={reportTransactions} categories={categories} familyAssumptions={familyAssumptions} budget={budget} onBudgetChange={setBudget} onOpenItems={(label, transactionIds, cardIds) => openFromReport("all", label, transactionIds, cardIds, "Orçamento")} />}

        {active === "Relatórios" && <div className="mb-5 empty:hidden"><DuplicateNotice transactions={transactions} cardEntries={cardEntries} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onOpen={(month) => { setReconcileMonth(month); setActive("Lançamentos · Conciliação"); }} /></div>}
        {active === "Relatórios" && <MonthlyReport transactions={reportTransactions} categories={categories} familyAssumptions={familyAssumptions} onFamilyAssumptionsChange={setFamilyAssumptions} onOpenItems={openFromReport} onEditItem={editFromReport} onCreateCategory={createCategory} onCreateSubcategory={createSubcategory} />}

        {active === "Configurações" && (
          <div className="surface p-6">
            <h2 className="text-xl font-semibold text-ink">Backup e restauração</h2>
            <p className="mt-2 text-sm text-subtle">Exporte seus dados para levar o MONEO entre navegadores e dispositivos. O arquivo contém informações financeiras pessoais: guarde-o em local seguro.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" disabled={!storageLoaded} onClick={exportBackup}
                className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
                Baixar backup (.json)
              </button>
              <label className="cursor-pointer rounded-full border border-line bg-white/80 px-5 py-3 text-sm font-medium text-ink">
                Restaurar backup
                <input type="file" accept=".json,application/json" className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    void importBackup(file);
                  }} />
              </label>
            </div>
            <p className="mt-4 text-xs text-subtle">A restauração substitui todos os dados do MONEO no Supabase. Aceita backups deste botão e da tela de migração.</p>
            {backupMessage && <p role="status" className="mt-4 text-sm text-emerald-700">{backupMessage}</p>}
            {backupError && <p role="alert" className="mt-4 text-sm text-rose-600">{backupError}</p>}
          </div>
        )}


        {!["Visão geral", "Contas", "Lançamentos", "Lançamentos · Extratos", "Lançamentos · Cartões", "Lançamentos · Conciliação", "Cartões", "Assinaturas", "Categorias", "Configurações", "Central de Importações", "Investimentos", "Relatórios", "Orçamento"].includes(active) && (
          <div className="flex min-h-[420px] flex-col items-center justify-center surface p-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E7EEF7] text-3xl text-muted">✧</div>
            <h3 className="mt-5 text-xl font-semibold text-ink">{active}</h3>
            <p className="mt-2 max-w-sm text-sm leading-6 text-subtle">
              Este módulo está no nosso planejamento e será desenvolvido nas próximas etapas do MONEO.
            </p>
            <button onClick={() => goToPage("Visão geral")} className="mt-6 rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">
              Voltar à visão geral
            </button>
          </div>
        )}

      </section>
    </main>
  );
}


export default function Page() {
  return <MoneoAuthGate><Home /></MoneoAuthGate>;
}
