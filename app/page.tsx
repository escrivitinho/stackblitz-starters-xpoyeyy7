
"use client";

import MoneoAuthGate, { useMoneoToken, useMoneoSignOut } from "./moneo-auth-gate";

import { useEffect, useMemo, useRef, useState } from "react";
import CategoriesManager, { type Category } from "./categories-manager";
import { useTheme } from "./lib/theme";
import { GlassCategoryPicker, GlassSubcategoryPicker } from "./components/category-pickers";
import AccountLogo from "./components/account-logo";
import { mergeExcelCategories, classifyExcelTransaction, normalizeCategories, migrateTransactions } from "./lib/category-migration";
import { keepSplits, moveSplits, scaleSplits, type CategorySplit } from "./lib/splits";
import SplitEditor, { draftToSplits, splitError, type SplitDraft } from "./split-editor";
import { sortCategories } from "./lib/sort-categories";
import { resolveClassification } from "./lib/category-resolve";
import { normalizeKey, normalizeLoose } from "./lib/text";
import { findPendingMatches } from "./lib/pending-match";
import { todayISO, displayDate } from "./lib/dates";

import { AnticipatePanel, GlassSelect, type CardEntry } from "./cards-manager";
import CardInvoiceHistory, { currentInvoicesTotal } from "./card-invoice-history";
import { sanitizeCards, invoiceDate, firstInvoiceMonth, cardColor, type CreditCard } from "./lib/cards";
import DriveSettings from "./drive-settings";
import { ofxImportKey, caixaImportId, isLegacyCaixaId } from "./lib/bank-import";
import { readLegacyMemory, sanitizeDestinationMemory, type DestinationMemory } from "./lib/file-analysis";
import DuplicateNotice from "./duplicate-notice";
import ToResolve from "./to-resolve";
import Receivables from "./receivables";
import Reconcile, { type ReconcileResult } from "./reconcile";
import { useCloudState, type StoredState } from "./lib/use-cloud-state";
import UnifiedTransactions from "./unified-transactions";
import ReimbursementReview from "./reimbursement-review";
import MobilePreview from "./lib/mobile-preview";
import { isMobilePreview } from "./lib/preview";
import { cardEntriesForReports, sanitizeFamilyAssumptions, FAMILY_CATEGORIES, type FamilyAssumptions } from "./lib/report-items";
import { classifyForReport, monthReportTotals, familyOpenBalance } from "./lib/report-classify";
import InvestmentsManager, { LEGACY_INVESTMENTS_KEY, type Investment } from "./investments-manager";
import MonthlyReport, { type ReportEditTarget } from "./monthly-report";
import DescriptionRules, {matchDescriptionRule, classifyCardByDescription, normalizeRuleText, type DescriptionRule} from "./description-rules";
import TopExpenses from "./top-expenses";
import MonthProjection from "./month-projection";
import { buildProjection } from "./lib/projection";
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
    "Configurações": "M10.69 5.43 L10.99 3.46 A8.6 8.6 0 0 1 13.01 3.46 L13.31 5.43 A6.7 6.7 0 0 1 15.72 6.43 L17.32 5.25 A8.6 8.6 0 0 1 18.75 6.68 L17.57 8.28 A6.7 6.7 0 0 1 18.57 10.69 L20.54 10.99 A8.6 8.6 0 0 1 20.54 13.01 L18.57 13.31 A6.7 6.7 0 0 1 17.57 15.72 L18.75 17.32 A8.6 8.6 0 0 1 17.32 18.75 L15.72 17.57 A6.7 6.7 0 0 1 13.31 18.57 L13.01 20.54 A8.6 8.6 0 0 1 10.99 20.54 L10.69 18.57 A6.7 6.7 0 0 1 8.28 17.57 L6.68 18.75 A8.6 8.6 0 0 1 5.25 17.32 L6.43 15.72 A6.7 6.7 0 0 1 5.43 13.31 L3.46 13.01 A8.6 8.6 0 0 1 3.46 10.99 L5.43 10.69 A6.7 6.7 0 0 1 6.43 8.28 L5.25 6.68 A8.6 8.6 0 0 1 6.68 5.25 L8.28 6.43 A6.7 6.7 0 0 1 10.69 5.43zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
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
      // Os antigos editores de Extratos e Cartões viraram parte de Lançamentos: endereços salvos continuam abrindo.
      const page = slug === "extratos" || slug === "lancamentos-cartoes" ? "Lançamentos" : Object.keys(PAGE_SLUGS).find((name) => PAGE_SLUGS[name] === slug);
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
  const [mobileAddOpen, setMobileAddOpen] = useState(false);
  const mobileTabIndex = mobileMenuOpen ? 3 : Math.max(0, ["Visão geral", "Lançamentos", "Cartões"].indexOf(active)) + (["Visão geral", "Lançamentos", "Cartões"].includes(active) ? 0 : 3);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  useEffect(() => { setPreviewMode(isMobilePreview()); }, []);

  const [accounts, setAccounts] = useState<Account[]>(initialAccounts);
  const [transactions, setTransactions] =
    useState<Transaction[]>(initialTransactions);
  const [lockedTransactionIds, setLockedTransactionIds] = useState<number[]>([]);
  const [selectedTransactionIds, setSelectedTransactionIds] = useState<number[]>([]);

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
          transactions: transactions.map(item => item.id === outgoing.id || item.id === incoming.id ? { ...item, categoryId: undefined, subcategoryId: undefined, splits: undefined, group: "Transferências", subcategory: "Transferência entre contas", isReimbursement: false } : item),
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
  /**
   * Transforma uma entrada ou saída de conta em transferência: para outra conta sua (vinculando à outra ponta,
   * quando ela existe, para não contar duas vezes) ou com terceiros. Devolve o erro, se houver. Com Desfazer.
   */
  function convertToTransfer(id: number, destination: string, counterpartId: string): string | null {
    const item = transactions.find((t) => t.id === id);
    if (!item || item.type === "transfer") return "Lançamento não encontrado.";
    if (item.internalTransferPairId) return "Este lançamento já está vinculado a outro como transferência.";
    const external = destination === "terceiros";
    const other = external ? THIRD_PARTY_ACCOUNT_ID : Number(destination);
    if (!external && (!accounts.some((a) => a.id === other) || other === item.accountId)) return "Escolha uma conta diferente da deste lançamento.";
    const matches = external ? [] : transactions.filter((t) => t.type !== "transfer" && t.type === (item.type === "income" ? "expense" : "income") && t.accountId === other && t.amountCents === item.amountCents && !t.internalTransferPairId && Math.abs(Date.parse(t.date + "T12:00:00Z") - Date.parse(item.date + "T12:00:00Z")) <= 3 * 86400000);
    if (matches.length && !counterpartId) return "Existe um lançamento correspondente na outra conta. Escolha-o para não contar o valor duas vezes.";
    const match = matches.find((t) => String(t.id) === counterpartId);
    if (counterpartId && !match) return "O lançamento correspondente não está mais disponível.";
    if (match && isTransactionLocked(match.id)) return "O lançamento correspondente já foi conferido. Reabra-o antes.";
    const name = (accountId: number) => accounts.find((a) => a.id === accountId)?.name ?? "conta";
    const locked = Array.from(new Set([...lockedTransactionIds, id, ...(match ? [match.id] : [])]));
    if (match) {
      const [outgoing, incoming] = item.type === "expense" ? [item, match] : [match, item];
      commitWithUndo(`Transferência de ${formatBalance(item.amountCents)} de ${name(item.type === "expense" ? item.accountId : other)} para ${name(item.type === "expense" ? other : item.accountId)} vinculada e conferida.`, { transactions: transactionsWithTransferPair(outgoing.id, incoming.id), locked });
      return null;
    }
    const [from, to] = item.type === "expense" ? [item.accountId, other] : [other, item.accountId];
    commitWithUndo(external ? (item.type === "expense" ? "Marcado como dinheiro que foi para terceiros: fica fora dos relatórios." : "Marcado como dinheiro de terceiros: fica fora dos relatórios.") : `Transferência de ${formatBalance(item.amountCents)} de ${name(from)} para ${name(to)} registrada e conferida.`, {
      transactions: transactions.map((t) => t.id === id ? { ...item, type: "transfer" as const, fromAccountId: from, toAccountId: to, group: "Transferência", subcategory: external ? THIRD_PARTY_LABEL : "Entre contas", categoryId: undefined, subcategoryId: undefined, splits: undefined, isReimbursement: false } as Transaction : t),
      locked,
    });
    return null;
  }
  /** Transferência com terceiros que não era: volta a ser despesa (saiu da sua conta) ou receita (entrou), a conferir. */
  function revertThirdParty(id: number) {
    const item = transactions.find((t) => t.id === id);
    if (!item || item.type !== "transfer" || (item.toAccountId !== THIRD_PARTY_ACCOUNT_ID && item.fromAccountId !== THIRD_PARTY_ACCOUNT_ID)) return;
    const outgoing = item.toAccountId === THIRD_PARTY_ACCOUNT_ID;
    const { fromAccountId, toAccountId, ...rest } = item;
    const back = { ...rest, type: outgoing ? "expense" : "income", accountId: outgoing ? fromAccountId : toAccountId, group: "", subcategory: "", categoryId: undefined, subcategoryId: undefined, splits: undefined } as Transaction;
    commitWithUndo(outgoing ? "Voltou a ser despesa: escolha a categoria." : "Voltou a ser receita: escolha a categoria.", {
      transactions: transactions.map((t) => t.id === id ? back : t),
      locked: lockedTransactionIds.filter((lockedId) => lockedId !== id),
    });
  }
  /** Desfaz o vínculo de transferência entre duas contas: os dois voltam a ser entrada e saída a conferir. */
  function unpairTransfer(id: number) {
    const pairId = transactions.find((t) => t.id === id)?.internalTransferPairId;
    if (!pairId) return;
    const members = new Set(transactions.filter((t) => t.internalTransferPairId === pairId).map((t) => t.id));
    commitWithUndo("Transferência desfeita: os dois lançamentos voltaram para a lista a conferir.", {
      transactions: transactions.map((t) => members.has(t.id) ? { ...t, internalTransferPairId: undefined, ...(t.categoryId ? {} : { group: "", subcategory: "" }) } : t),
      locked: lockedTransactionIds.filter((lockedId) => !members.has(lockedId)),
    });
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
        transactions: transactions.map(item => txIds.has(item.id) && item.type !== "transfer" ? { ...item, categoryId, subcategoryId, splits: undefined, group: category.name, subcategory: subcategory.name } : item),
        locked: Array.from(new Set([...lockedTransactionIds, ...transactionIds])),
      } : {}),
      ...(cardIds.length ? { cards: cardEntries.map(entry => ids.has(entry.id) ? { ...entry, categoryId, subcategoryId, splits: undefined, refundedPurchaseId: undefined, reviewed: true } : entry) } : {}),
    });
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
    // A divisão em categorias acompanha a classificação escolhida: vem do lançamento que tinha essa categoria principal.
    const splitsFrom = (r: ReconcileResult, cents: number): CategorySplit[] | undefined => {
      const find = (side: ReconcileResult["manual"]) => side.kind === "conta" ? transactions.find((t) => t.id === side.id) : cardEntries.find((e) => e.id === side.id);
      const source = [find(r.manual), find(r.imported)].find((item) => item?.splits?.length && item.categoryId === r.categoryId && item.subcategoryId === r.subcategoryId);
      if (!source?.splits) return undefined;
      // Diferença de valor fica na categoria principal; se não couber, tudo encolhe na mesma proporção.
      return source.splits.reduce((n, s) => n + s.cents, 0) < cents ? source.splits : scaleSplits(source.splits, source.amountCents, cents);
    };
    const nextTransactions = transactions.filter((item) => !removeTx.has(item.id)).map((original) => {
      const relinked = original.type !== "transfer" && original.reimbursesId && relink.has(original.reimbursesId) ? { ...original, reimbursesId: relink.get(original.reimbursesId) } : original;
      const item = relinked.type === "income" && relinked.reimbursesParts?.some((p) => relink.has(p.key)) ? { ...relinked, reimbursesParts: relinked.reimbursesParts.map((p) => relink.has(p.key) ? { ...p, key: relink.get(p.key)! } : p) } : relinked;
      const transferName = transferNames.get(item.id);
      if (transferName !== undefined) return { ...item, displayDescription: transferName !== item.description ? transferName : undefined };
      const r = txUpdates.get(item.id);
      if (!r || item.type === "transfer") return item;
      const category = names(r.categoryId, r.subcategoryId);
      return { ...item, date: r.date, ...(category ? { ...category, splits: splitsFrom(r, item.amountCents) } : {}), displayDescription: r.description !== item.description ? r.description : item.displayDescription, paidFor: r.paidFor || undefined, ...receivableFrom(r) };
    });
    const nextCards = cardEntries.filter((entry) => !removeCards.has(entry.id)).map((entry) => {
      const r = cardUpdates.get(entry.id);
      if (!r) return entry;
      return { ...entry, purchaseDate: r.date !== entry.date ? r.date : entry.purchaseDate, description: r.description, categoryId: r.categoryId ?? entry.categoryId, subcategoryId: r.subcategoryId ?? entry.subcategoryId, splits: r.categoryId ? splitsFrom(r, Math.abs(entry.amountCents)) : entry.splits, paidFor: r.paidFor || undefined, ...receivableFrom(r), reviewed: true };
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
    // Partes de lançamentos divididos também são movidas.
    const movePart=(part:{categoryId?:string;subcategoryId?:string})=>(sourceSubcategoryId?part.subcategoryId===sourceSubcategoryId:part.categoryId===sourceCategoryId||source.subcategories.some(x=>x.id===part.subcategoryId))
      ?{categoryId:target.id,subcategoryId:sub.id}:null;
    setTransactions(current=>current.map(t=>{
      const matches=sourceSubcategoryId
        ?t.subcategoryId===sourceSubcategoryId
        :t.categoryId===sourceCategoryId||source.subcategories.some(x=>x.id===t.subcategoryId);
      return moveSplits(matches?{...t,categoryId:target.id,subcategoryId:sub.id,group:target.name,subcategory:sub.name}:t,movePart);
    }));
    // Compras do cartão também são movidas: antes ficavam apontando para a categoria excluída.
    setCardEntries(current=>current.map(entry=>{
      const matches=sourceSubcategoryId
        ?entry.subcategoryId===sourceSubcategoryId
        :entry.categoryId===sourceCategoryId||source.subcategories.some(x=>x.id===entry.subcategoryId);
      return moveSplits(matches?{...entry,categoryId:target.id,subcategoryId:sub.id}:entry,movePart);
    }));
    setDescriptionRules(current=>current.map(rule=>{
      const matches=sourceSubcategoryId?rule.subcategoryId===sourceSubcategoryId:rule.categoryId===sourceCategoryId;
      return matches?{...rule,categoryId:target.id,subcategoryId:sub.id}:rule;
    }));
    setCategories(current=>sourceSubcategoryId?current.map(c=>c.id===sourceCategoryId?{...c,subcategories:c.subcategories.filter(x=>x.id!==sourceSubcategoryId)}:c):current.filter(c=>c.id!==sourceCategoryId));
  }

  function reclassifyByDescriptionRules(){
    const candidates=transactions.filter(t=>t.type!=="transfer"&&!t.internalTransferPairId&&t.source!=="manual"&&!t.splits?.length&&!lockedTransactionIds.includes(t.id));
    const updates=candidates.map(t=>{
      const rule=matchDescriptionRule(t.description,descriptionRules,categories,t.date);
      const category=categories.find(c=>c.id===rule?.categoryId);
      const subcategory=category?.subcategories.find(x=>x.id===rule?.subcategoryId);
      // Preserve the transaction type and its account linkage.
      if(!category||!subcategory||category.type!==t.type)return null;
      if(t.categoryId===category.id&&t.subcategoryId===subcategory.id)return null;
      return {id:t.id,categoryId:category.id,subcategoryId:subcategory.id,group:category.name,subcategory:subcategory.name};
    }).filter((x):x is NonNullable<typeof x>=>x!==null);
    const cardUpdates=cardEntries.filter(entry=>!entry.reviewed&&!entry.splits?.length).map(entry=>{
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
  /** Importações que parecem repetidas, abertas para revisão dentro de Lançamentos. */
  const [showPendingReview, setShowPendingReview] = useState(false);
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
      item.id === outgoingId || item.id === incomingId ? { ...item, internalTransferPairId: pairId, categoryId: undefined, subcategoryId: undefined, splits: undefined, group: "Transferências", subcategory: "Transferência entre contas", isReimbursement: false } : item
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

  // Vindo do relatório: mostra exatamente os lançamentos que compõem um valor.
  const [reportFocus, setReportFocus] = useState<{ label: string; transactionIds: number[]; cardIds: string[]; from?: "Relatórios" | "Orçamento" | "Cartões" | "Visão geral" } | null>(null);
  /** Edição feita direto na janela de lançamentos do relatório: classifica e marca como conferido. */
  function editFromReport(target: ReportEditTarget, changes: { categoryId: string; subcategoryId: string; displayDescription?: string }) {
    const category = categories.find((item) => item.id === changes.categoryId);
    const subcategory = category?.subcategories.find((item) => item.id === changes.subcategoryId);
    if (!category || !subcategory) return;
    if (target.kind === "cartao") {
      setCardEntries((current) => current.map((entry) => entry.id === target.id ? { ...entry, categoryId: category.id, subcategoryId: subcategory.id, splits: keepSplits(entry, category.id, subcategory.id), reviewed: true } : entry));
      return;
    }
    // Reembolso e repasse continuam como estão: a lista de categorias oferecida já é a do lado em que aparecem no relatório.
    setTransactions((current) => current.map((item) => item.id === target.id && item.type !== "transfer" ? {
      ...item, categoryId: category.id, subcategoryId: subcategory.id, splits: keepSplits(item, category.id, subcategory.id), group: category.name, subcategory: subcategory.name,
      displayDescription: changes.displayDescription && changes.displayDescription !== item.description ? changes.displayDescription : undefined,
    } : item));
    setLockedTransactionIds((current) => Array.from(new Set([...current, target.id])));
  }
  function openFromReport(_target: "all" | "transactions" | "cards", label: string, transactionIds: number[], cardIds: string[], from: "Relatórios" | "Orçamento" | "Cartões" | "Visão geral" = "Relatórios") {
    setReportFocus({ label, transactionIds, cardIds, from });
    setSelectedTransactionIds([]); setSelectedAccountId(null);
    setActive("Lançamentos");
    window.scrollTo({ top: 0 });
  }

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
        setTransactions(current => current.map(item => item.id === source.id ? { ...source, type: "transfer" as const, fromAccountId: origin, toAccountId: source.accountId, group: "Transferência", subcategory: external ? THIRD_PARTY_LABEL : "Entre contas", categoryId: undefined, subcategoryId: undefined, splits: undefined, isReimbursement: false, displayDescription: editDescription.trim() || undefined, paidFor: editPaidFor.trim() } : item));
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
        setTransactions(current => current.map(item => item.id === source.id ? { ...source, type: "transfer" as const, fromAccountId: source.accountId, toAccountId: destination, group: "Transferência", subcategory: external ? THIRD_PARTY_LABEL : "Entre contas", categoryId: undefined, subcategoryId: undefined, splits: undefined, displayDescription: editDescription.trim() || undefined, paidFor: editPaidFor.trim() } : item));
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
      categoryId: category?.id, subcategoryId: subcategory?.id, splits: keepSplits(item, category?.id, subcategory?.id),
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
  /** Divisão do novo lançamento em mais categorias. */
  const [newSplits, setNewSplits] = useState<SplitDraft[]>([]);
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
// Faturas atuais dos cartões: o "Livre depois das faturas" da Visão geral desconta do disponível.
const openInvoices = useMemo(() => currentInvoicesTotal(cardEntries, cards, new Date().toISOString().slice(0, 10)), [cardEntries, cards]);
const excludedAccountNames = accounts.filter((account) => account.excludeFromTotal).map((account) => account.name);

const accountsWithBalance = accounts.filter(
  (account) =>
    account.openingBalanceCents !== null &&
    account.openingBalanceDate !== null
).length;


  // Resumo de Extratos: só o que está na lista (filtros, mês e busca valem também para os totais).
  // Investimentos com valor atual informado (os que aguardam movimentações ainda não têm saldo).
  const investedCents = investments.reduce((sum, item) => sum + (item.awaitingMovements ? 0 : item.currentCents), 0);
  // Relatórios: extratos + compras do cartão (o pagamento da fatura continua como transferência, sem contar duas vezes).
  /** Partes de lançamentos divididos: também contam como uso da categoria (não dá para excluir sem mover). */
  const splitUses = useMemo(() => [...transactions, ...cardEntries].flatMap((item) => item.splits ?? []), [transactions, cardEntries]);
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
  const familyLegacy = useMemo(() => Object.fromEntries(FAMILY_CATEGORIES.map((name) => [name, familyOpenBalance(reportClassified, familyAssumptions, name)])), [reportClassified, familyAssumptions]);
  const projection = useMemo(() => buildProjection({ month: currentMonthKey, transactions, cardEntries, categories, reportClassified, familyAssumptions }), [currentMonthKey, transactions, cardEntries, categories, reportClassified, familyAssumptions]);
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

  function possibleMatches(item: Transaction) {
    return findPendingMatches(item, transactions, pendingTransactions);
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
    setNewSplits([]);
    setPaidFor("");
    setNewIsReimbursement(false);
    setNewReimbursesId("");
    setPaymentMethod("debit");
    setInstallmentCount(1);
    setInvoiceCompetenceOverride("");
    setIsInstallment(false);
    setTransactionError("");
  }

  function startNewTransaction(type: TransactionType) {
    resetTransactionForm();
    changeTransactionType(type);
    setShowTransactionForm(true);
    setActive("Lançamentos");
  }

  function changeTransactionType(type: TransactionType) {
    setTransactionType(type);
    setTransactionError("");
    setNewIsReimbursement(false);
    setNewReimbursesId("");
    setNewSplits([]);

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

    const splits = transactionType !== "transfer" && newSplits.length ? draftToSplits(newSplits) : undefined;
    if (splits) {
      const main = resolvedCategories.find((item) => item.type === categoryKind && normalizeKey(item.name) === normalizeKey(transactionGroup))?.subcategories.find((item) => normalizeKey(item.name) === normalizeKey(transactionSubcategory));
      const error = splitError(newSplits, amountCents, main?.id ?? "");
      if (error) { setTransactionError(error); return; }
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
        splits: scaleSplits(splits, amountCents, base + (index < remainder ? 1 : 0)),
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
      ...(splits ? { splits } : {}),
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
    const { group, subcategoryName } = resolveClassification(transaction, categories);
    return { group, subcategory: subcategoryName + (transaction.splits?.length ? " (e mais " + transaction.splits.length + ")" : "") };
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
                        onClick={() => { setNewIsReimbursement(value); setNewReimbursesId(""); setNewSplits([]); setTransactionGroup(""); setTransactionSubcategory(""); setTransactionError(""); }}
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
                          <div className="md:col-span-2"><SplitEditor drafts={newSplits} onChange={(next) => { setNewSplits(next); setTransactionError(""); }} categories={sortCategories(pool)} categoryId={picked?.id ?? ""} subcategoryId={pickedSub?.id ?? ""}
                            totalCents={(() => { try { return Math.max(0, parseMoneyToCents(transactionAmount)); } catch { return 0; } })()} disabled={!pickedSub} /></div>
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
                  {[{ name: "Todos", page: "Lançamentos" }, { name: "Conciliação", page: "Lançamentos · Conciliação" }].map((subitem) => (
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

      {/* Efeito de borda de rolagem (celular): o conteúdo esmaece e desfoca ao passar sob o topo da tela e sob a barra. */}
      <div aria-hidden="true" className="scroll-edge scroll-edge-top md:hidden" />
      <div aria-hidden="true" className="scroll-edge scroll-edge-bottom md:hidden" />
      {/* BARRA DE ABAS (celular): cápsula de vidro flutuante e, ao lado, o botão "+" para lançar. Relatórios fica em "Mais". */}
      <div className="fixed inset-x-3 z-[55] flex items-stretch gap-2.5 md:hidden" style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <nav aria-label="Menu principal" className="glass-strong glass-bar flex min-w-0 flex-1 items-stretch justify-around rounded-full p-1.5">
          <span aria-hidden="true" className="nav-item-active tab-lens pointer-events-none absolute bottom-1.5 left-1.5 top-1.5 w-[calc((100%-0.75rem)/4)] rounded-full"
            style={{ transform: `translateX(${mobileTabIndex * 100}%)` }} />
          {([["Visão geral","Início"],["Lançamentos","Lançamentos"],["Cartões","Cartões"]] as const).map(([page,label]) => (
            <button key={page} type="button" onClick={() => { setMobileMenuOpen(false); setMobileAddOpen(false); goToPage(page); }} aria-current={active === page ? "page" : undefined}
              className={`relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-1.5 text-[11px] font-medium ${active === page && !mobileMenuOpen ? "text-ink" : "text-muted"}`}>
              <NavIcon name={page} />
              <span className="truncate">{label}</span>
            </button>
          ))}
          <button type="button" aria-expanded={mobileMenuOpen} onClick={() => { setMobileAddOpen(false); setMobileMenuOpen((open) => !open); }}
            className={`relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-1.5 text-[11px] font-medium ${mobileTabIndex === 3 ? "text-ink" : "text-muted"}`}>
            <NavIcon name="Mais" />
            <span>Mais</span>
          </button>
        </nav>
        <button type="button" aria-label="Novo lançamento" aria-expanded={mobileAddOpen} onClick={() => { setMobileMenuOpen(false); setMobileAddOpen((open) => !open); }}
          className="glass-strong glass-bar flex w-[58px] shrink-0 items-center justify-center rounded-full text-ink">
          <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-6 w-6 transition-transform duration-200 ${mobileAddOpen ? "rotate-45" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </div>
      {mobileAddOpen && (
        <div className="fixed inset-0 z-[54] bg-[rgba(20,30,48,0.18)] backdrop-blur-[3px] md:hidden" onClick={() => setMobileAddOpen(false)}>
          <div role="menu" aria-label="Novo lançamento" className="glass-strong glass-pop absolute bottom-[88px] right-3 w-56 rounded-[24px] !bg-[rgba(250,251,253,0.9)] p-2" onClick={(event) => event.stopPropagation()}>
            {([["income", "Nova receita"], ["expense", "Nova despesa"], ["transfer", "Nova transferência"]] as [TransactionType, string][]).map(([type, label]) => (
              <button key={type} type="button" role="menuitem" onClick={() => { setMobileAddOpen(false); startNewTransaction(type); }}
                className="flex w-full items-center gap-3 rounded-[16px] px-3 py-3 text-left text-base text-ink">
                <span aria-hidden="true" className={`flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold text-white ${type === "income" ? "bg-income" : type === "expense" ? "bg-expense" : "bg-primary"}`}>{type === "transfer" ? "⇄" : "+"}</span>{label}
              </button>
            ))}
          </div>
        </div>
      )}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[54] bg-[rgba(20,30,48,0.18)] backdrop-blur-[3px] md:hidden" onClick={() => setMobileMenuOpen(false)}>
          <div className="glass-strong glass-pop glass-pop-left absolute inset-x-3 bottom-[88px] rounded-[24px] !bg-[rgba(250,251,253,0.9)] p-2" onClick={(event) => event.stopPropagation()}>
            {["Relatórios","Lançamentos · Conciliação","Assinaturas","Categorias","Contas","Central de Importações","Investimentos","Orçamento","Configurações"].map((page) => (
              <button key={page} type="button" onClick={() => { setMobileMenuOpen(false); goToPage(page); }} aria-current={active === page ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-[14px] px-3 py-3 text-left text-base ${active === page ? "nav-item-active font-semibold text-ink" : "text-ink"}`}>
                <NavIcon name={page === "Lançamentos · Conciliação" ? "Conciliação" : page} /> {page === "Lançamentos · Conciliação" ? "Conciliação" : page}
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

        {active === "Visão geral" && (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <div className="min-w-0 space-y-5">
            <div className="flex flex-wrap gap-2.5">
              {([["income", "Nova receita"], ["expense", "Nova despesa"], ["transfer", "Nova transferência"]] as [TransactionType, string][]).map(([type, label]) => (
                <button key={type} type="button" onClick={() => startNewTransaction(type)} className="glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-ink hover:bg-white/70">
                  <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full text-sm font-bold text-white ${type === "income" ? "bg-income" : type === "expense" ? "bg-expense" : "bg-primary"}`}>{type === "transfer" ? "⇄" : "+"}</span>{label}
                </button>
              ))}
            </div>
            <ToResolve transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} cards={cards}
              pendingImports={pendingTransactions.length} transferSuggestions={transferSuggestions.length} subscriptions={subscriptions}
              onOpenItems={(label, transactionIds, cardIds) => openFromReport("all", label, transactionIds, cardIds, "Visão geral")}
              onReconcile={(month) => { setReconcileMonth(month); setActive("Lançamentos · Conciliação"); }}
              onOpenImports={() => { setReportFocus(null); setShowPendingReview(true); setActive("Lançamentos"); window.scrollTo({ top: 0 }); }}
              onOpenTransfers={() => { setReportFocus(null); setActive("Lançamentos"); window.scrollTo({ top: 0 }); }}
              onOpenSubscriptions={() => setActive("Assinaturas")} />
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
              {openInvoices.total > 0 && (
                <button type="button" onClick={() => goToPage("Cartões")} className="group mt-4 w-full border-t border-line/70 pt-4 text-left">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-sm text-muted">Livre depois das faturas</span>
                    <span className={`text-xl font-semibold tracking-tight tabular-nums ${totalBalanceCents - openInvoices.total < 0 ? "text-expense" : "text-ink"}`}>{formatBalance(totalBalanceCents - openInvoices.total)}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-subtle">Disponível nas contas menos {openInvoices.count === 1 ? "a fatura atual" : "as " + openInvoices.count + " faturas atuais"} dos cartões ({formatBalance(openInvoices.total)}) ›</span>
                </button>
              )}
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
            <MonthProjection projection={projection} onOpenCards={() => goToPage("Cartões")} onOpenCategories={() => goToPage("Categorias")} />

            </div>
            <div className="min-w-0 space-y-5 xl:sticky xl:top-5">
              <TopExpenses transactions={reportTransactions} categories={categories} familyAssumptions={familyAssumptions} />
              <Receivables transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds}
                legacy={familyLegacy} onAssumeLegacy={(person, cents) => { const month = new Date().toISOString().slice(0, 7); setFamilyAssumptions((current) => ({ ...current, [person]: { ...(current[person] ?? {}), [month]: (current[person]?.[month] ?? 0) + cents } })); }}
                onApply={commitWithUndo} onHowTo={() => goToPage("Lançamentos")} />
            </div>
          </div>
        )}

        {/* ================================== */}
        {/* LANÇAMENTOS */}
        {/* ================================== */}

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
                        {Boolean(transaction.splits?.length)&&<p className="text-xs text-subtle">Dividido em {transaction.splits!.length+1} categorias. Para mudar as partes, abra em Lançamentos; trocar a categoria aqui desfaz a divisão.</p>}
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
          {showPendingReview && pendingTransactions.length > 0 && <div className="surface p-5 md:p-6">
              <div className="flex items-start justify-between gap-3"><h3 className="font-semibold text-ink">Importações que parecem repetidas</h3><button type="button" onClick={() => setShowPendingReview(false)} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-muted">Fechar</button></div>
              <p className="mt-1 text-xs text-muted">Compare o lançamento recebido com os registros semelhantes. Nenhuma pendência altera saldos ou relatórios antes da aprovação.</p>
              {pendingTransactions.length === 0 ? <p className="mt-5 text-sm text-muted">Nenhuma movimentação aguardando verificação.</p> :
                <div className="mt-4 space-y-5">{pendingTransactions.map((item) => {
                  const matches = possibleMatches(item);
                  const accountName = item.type === "transfer" ? "Transferência" : accounts.find((a) => a.id === item.accountId)?.name || "Conta não encontrada";
                  return <div key={item.id} className="rounded-2xl border border-line bg-white/75 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-ink">Conferência de movimentação</p>
                      <span className="text-xs text-muted">{matches.length === 0 ? "Original não encontrado" : matches.length === 1 ? "1 possível original" : matches.length + " possíveis originais"}</span>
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
                        {matches.length ? <div className="space-y-3">{matches.map(({ transaction: candidate, location, label }) => <div key={location + candidate.id} className="border-b border-line pb-3 last:border-0 last:pb-0">
                          <p className="text-[11px] font-semibold text-muted">{location} · {label}</p>
                          <p className="mt-1 break-words text-sm font-medium text-ink">{candidate.description}</p>
                          <p className="mt-2 text-xs text-muted">Data: {displayDate(candidate.date)}</p>
                          {candidate.type === "transfer"
                            ? <p className="text-xs text-muted">De {candidate.fromAccountId === THIRD_PARTY_ACCOUNT_ID ? THIRD_PARTY_LABEL : accounts.find((a) => a.id === candidate.fromAccountId)?.name || "Conta não encontrada"} para {candidate.toAccountId === THIRD_PARTY_ACCOUNT_ID ? THIRD_PARTY_LABEL : accounts.find((a) => a.id === candidate.toAccountId)?.name || "Conta não encontrada"}</p>
                            : <p className="text-xs text-muted">Banco: {accounts.find((a) => a.id === candidate.accountId)?.name || "Conta não encontrada"}</p>}
                          <p className="text-xs text-muted">Tipo: {candidate.type === "income" ? "Receita" : candidate.type === "expense" ? "Despesa" : "Transferência"}{candidate.type !== "transfer" && candidate.group ? " · " + candidate.group + (candidate.subcategory ? " › " + candidate.subcategory : "") : ""}</p>
                          <p className="mt-2 text-sm font-semibold">{candidate.type === "expense" || (candidate.type === "transfer" && item.type === "expense") ? "−" : "+"}{formatBalance(candidate.amountCents)}</p>
                        </div>)}</div> : <p className="text-xs leading-5 text-muted">Nenhum lançamento desta conta com o mesmo valor até 3 dias antes ou depois. O original pode ter sido excluído ou ter o valor alterado; se não reconhecer um igual em Lançamentos, aprove.</p>}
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
            importPending={{ count: pendingTransactions.length, onReview: () => { setShowPendingReview(true); window.scrollTo({ top: 0, behavior: "smooth" }); } }}
            transferSuggestions={{ count: transferSuggestions.length, list: transferSuggestions.map(renderTransferSuggestion) }} onCreateCategory={createCategory} onCreateSubcategory={createSubcategory} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds}
            focus={reportFocus} onClearFocus={() => setReportFocus(null)} onBackToReport={() => { const back = reportFocus?.from ?? "Relatórios"; setReportFocus(null); setActive(back); }}
            onClassifyTransaction={(id, categoryId, subcategoryId, isReimbursement, reimbursesId, splits) => {
              const category = categories.find((item) => item.id === categoryId);
              const subcategory = category?.subcategories.find((item) => item.id === subcategoryId);
              if (!category || !subcategory) return;
              setTransactions((current) => current.map((item) => item.id === id && item.type !== "transfer" ? { ...item, categoryId, subcategoryId, splits, group: category.name, subcategory: subcategory.name, isReimbursement: item.type === "income" ? isReimbursement : false, reimbursesId: item.type === "income" && isReimbursement ? reimbursesId : undefined, reimbursesParts: item.type === "income" && isReimbursement && reimbursesId === item.reimbursesId ? item.reimbursesParts : undefined, isPassThrough: item.type === "expense" && category.type === "income" ? true : undefined } : item));
              setLockedTransactionIds((current) => Array.from(new Set([...current, id])));
            }}
            onToggleLock={(id, locked) => setLockedTransactionIds((current) => locked ? Array.from(new Set([...current, id])) : current.filter((item) => item !== id))}
            onClassifyCard={(id, categoryId, subcategoryId, splits, alsoIds) => setCardEntries((current) => {
              const amount = current.find((entry) => entry.id === id)?.amountCents ?? 0;
              const also = new Set(alsoIds);
              // Outras parcelas da mesma compra: mesma divisão, na proporção do valor de cada uma, sem marcar como conferidas.
              return current.map((entry) => entry.id === id ? { ...entry, categoryId, subcategoryId, splits, reviewed: true }
                : also.has(entry.id) ? { ...entry, categoryId, subcategoryId, splits: scaleSplits(splits, amount, entry.amountCents) } : entry);
            })}
            descriptionRules={descriptionRules}
            onCreateRule={(term, categoryId, subcategoryId, except) => {
              const category = categories.find((item) => item.id === categoryId);
              const subcategory = category?.subcategories.find((item) => item.id === subcategoryId);
              if (!category || !subcategory) return;
              // Mesmo termo (sem intervalo de dias) troca a regra; senão, cria uma nova.
              const rule: DescriptionRule = { id: "rule-" + Date.now(), term, categoryId, subcategoryId };
              const sameTerm = (r: DescriptionRule) => normalizeRuleText(r.term) === normalizeRuleText(term) && r.minDay === undefined && r.maxDay === undefined;
              setDescriptionRules((current) => [...current.filter((r) => !sameTerm(r)), rule]);
              // Os outros sem categoria que batem com o termo já ficam classificados, mas continuam a conferir.
              const hits = (description: string) => normalizeRuleText(description).includes(normalizeRuleText(term));
              const locked = new Set(lockedTransactionIds);
              let count = 0;
              const openTx = transactions.filter((t) => t.type === category.type && !t.internalTransferPairId && !t.ignored && "t:" + t.id !== except && !locked.has(t.id) && !(t.type === "income" ? t.isReimbursement : t.isPassThrough) && !classificationOk(t, categories) && hits(t.description));
              const openCards = category.type === "expense" ? cardEntries.filter((e) => (e.kind ?? (e.amountCents < 0 ? "credit" : "purchase")) === "purchase" && "c:" + e.id !== except && !e.reviewed && !e.ignored && !(e.categoryId && categories.some((c) => c.id === e.categoryId && c.subcategories.some((x) => x.id === e.subcategoryId))) && hits(e.description)) : [];
              const txIds = new Set(openTx.map((t) => t.id));
              const cardIds = new Set(openCards.map((e) => e.id));
              count = txIds.size + cardIds.size;
              if (txIds.size) setTransactions((current) => current.map((t) => txIds.has(t.id) && t.type !== "transfer" && !locked.has(t.id) ? { ...t, categoryId, subcategoryId, group: category.name, subcategory: subcategory.name } : t));
              if (cardIds.size) setCardEntries((current) => current.map((e) => cardIds.has(e.id) && !e.reviewed ? { ...e, categoryId, subcategoryId } : e));
              notify("Regra criada: “" + term + "” vira " + subcategory.name + (count ? ". " + count + (count === 1 ? " outro lançamento classificado, falta conferir." : " outros lançamentos classificados, falta conferir.") : "."));
            }}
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
            onSetCardCredit={(id, nature, purchaseId) => commitWithUndo(nature === "payment" ? "Marcado como pagamento da fatura." : nature === "cashback" ? "Marcado como cashback e conferido." : nature === "refund" ? "Estorno ligado à compra e conferido." : "Marcado como ajuste de fatura e conferido.", {
              cards: cardEntries.map((entry) => entry.id !== id ? entry : nature === "refund"
                ? (() => { const purchase = cardEntries.find((item) => item.id === purchaseId); return { ...entry, kind: "credit" as const, creditNature: "refund" as const, refundedPurchaseId: purchaseId, categoryId: purchase?.categoryId, subcategoryId: purchase?.subcategoryId, splits: undefined, reviewed: true }; })()
                : nature === "payment"
                ? { ...entry, kind: "payment" as const, creditNature: undefined, refundedPurchaseId: undefined, categoryId: undefined, subcategoryId: undefined, splits: undefined }
                : { ...entry, kind: "credit" as const, creditNature: nature, refundedPurchaseId: undefined, categoryId: undefined, subcategoryId: undefined, splits: undefined, reviewed: true }),
            })}
            onConfirmMany={(transactionIds, cardIds) => {
              const ids = new Set(cardIds);
              commitWithUndo((transactionIds.length + cardIds.length) + " lançamento(s) conferido(s).", {
                ...(transactionIds.length ? { locked: Array.from(new Set([...lockedTransactionIds, ...transactionIds])) } : {}),
                ...(cardIds.length ? { cards: cardEntries.map((entry) => ids.has(entry.id) ? { ...entry, reviewed: true } : entry) } : {}),
              });
            }}
            onRename={(id, text) => setTransactions((current) => current.map((item) => item.id === id ? { ...item, displayDescription: text && text !== item.description ? text : undefined } : item))}
            onConvertToTransfer={convertToTransfer}
            onUnpairTransfer={(id) => transactions.find((t) => t.id === id)?.type === "transfer" ? revertThirdParty(id) : unpairTransfer(id)}
            onSetCardKind={(id, kind) => commitWithUndo(kind === "purchase" ? "Agora é uma compra: escolha a categoria." : kind === "payment" ? "Marcado como pagamento da fatura." : "Agora é um crédito: diga o que ele é.", {
              cards: cardEntries.map((entry) => entry.id === id ? { ...entry, kind, creditNature: undefined, refundedPurchaseId: undefined, categoryId: undefined, subcategoryId: undefined, splits: undefined, reviewed: kind === "payment" ? entry.reviewed : false } : entry),
            })}
            renderAnticipate={(id) => { const entry = cardEntries.find((item) => item.id === id); return entry ? <AnticipatePanel key={id} entry={entry} entries={cardEntries} onChange={(next) => commitWithUndo("Parcelas movidas de fatura.", { cards: next })} /> : null; }}
          />
          </div>
        )}

        {active === "Lançamentos · Conciliação" && (
          <Reconcile key={reconcileMonth ?? "auto"} initialMonth={reconcileMonth ?? undefined} transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} onReconcile={reconcile} />
        )}

        {active === "Assinaturas" && <Subscriptions transactions={transactions} cardEntries={cardEntries} accounts={accounts} categories={categories} lockedTransactionIds={lockedTransactionIds} state={subscriptions} onStateChange={setSubscriptions} onApply={commitWithUndo} />}
        {active === "Cartões" && <CardInvoiceHistory entries={cardEntries} cards={cards} onCardsChange={changeCards} categories={categories} transactions={transactions} accounts={accounts} lockedTransactionIds={lockedTransactionIds} onApply={commitWithUndo} onOpenInvoice={(label, ids) => openFromReport("cards", label, [], ids, "Cartões")} />}

        {active === "Central de Importações" && <DriveSettings transactions={transactions} pendingTransactions={pendingTransactions} dismissedImportKeys={dismissedImportKeys} accounts={accounts} categories={categories} cardEntries={cardEntries} cards={cards} importDestinations={importDestinations} onImportDestinations={setImportDestinations}
          onImport={addImportedTransactions} onCardImport={addImportedCards} onPending={addPendingTransactions} />}
        {active === "Categorias" && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={()=>setCategoryScreen("categories")} className={`rounded-full px-5 py-3 text-sm font-semibold ${categoryScreen==="categories"?"bg-white/90 text-ink shadow-sm":"bg-white/40 text-muted"}`}>Categorias e subcategorias</button>
              <button type="button" onClick={()=>setCategoryScreen("rules")} className={`rounded-full px-5 py-3 text-sm font-semibold ${categoryScreen==="rules"?"bg-white/90 text-ink shadow-sm":"bg-white/40 text-muted"}`}>Classificação por descrição</button>
            </div>
            {categoryScreen==="categories"?<CategoriesManager onDeleteWithTransfer={deleteCategoryWithTransfer} categories={categories} onChange={setCategories} usedCategoryIds={[...transactions,...cardEntries,...descriptionRules,...splitUses].map(t=>t.categoryId).filter((id):id is string=>Boolean(id))} usedSubcategoryIds={[...transactions,...cardEntries,...descriptionRules,...splitUses].map(t=>t.subcategoryId).filter((id):id is string=>Boolean(id))}/>:<DescriptionRules rules={descriptionRules} onChange={setDescriptionRules} categories={categories} onReclassify={reclassifyByDescriptionRules}/>}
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


        {!["Visão geral", "Contas", "Lançamentos", "Lançamentos · Conciliação", "Cartões", "Assinaturas", "Categorias", "Configurações", "Central de Importações", "Investimentos", "Relatórios", "Orçamento"].includes(active) && (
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
