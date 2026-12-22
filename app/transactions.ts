
import type { CategorySplit } from "./lib/splits";

export type ReimbursementPart = { key: string; person?: string; cents: number; categoryId?: string; subcategoryId?: string; group?: string; subcategory?: string };
export type WaivedShare = { person: string; cents: number; date: string };

export type TransactionType = "income" | "expense" | "transfer";

export type TransactionSource = "manual" | "ofx" | "csv";

type TransactionBase = {
  id: number;
  date: string; // AAAA-MM-DD
  amountCents: number; // Sempre positivo
  description: string;
  displayDescription?: string; // Nome exibido; a descrição original do extrato permanece intacta.
  group: string;
  subcategory: string;
  categoryId?: string;
  subcategoryId?: string;
  /** Dividido em várias categorias: as outras partes; a categoria acima fica com o que sobra (lib/splits.ts). */
  splits?: CategorySplit[];
  /** Só nos relatórios: este item é uma parte de um lançamento dividido, que vale isto por inteiro. Nunca é gravado. */
  splitOfCents?: number;
  /** Pessoa(s) por conta de quem foi o gasto ("Claris e Ana"): o gasto fica "a receber" até os reembolsos vinculados cobrirem o valor. */
  paidFor?: string;
  /** Quanto dessa despesa vai voltar, quando é só uma parte. Sem ele, o valor inteiro (dividido igualmente entre as pessoas). */
  receivableCents?: number;
  /** Quanto cada pessoa devolve, quando não é dividido igualmente (só com duas pessoas ou mais). */
  receivableShares?: Array<{ person: string; cents: number }>;
  isReimbursement?: boolean;
  /** Despesa que este reembolso paga: "t:<id>" (conta) ou "c:<id>" (cartão). */
  reimbursesId?: string;
  /** Quem pagou este reembolso, quando o gasto é dividido entre várias pessoas. */
  reimbursesPerson?: string;
  /** Devolução que cobre vários gastos: quanto vai para cada um, com a classificação do gasto (o Relatório abate cada parte na categoria dele).
   *  `reimbursesId` continua apontando para o primeiro, para o que só conhece um. Chave "f:<Pessoa>" = saldo antigo da aba Família. */
  reimbursesParts?: ReimbursementPart[];
  /** "Não vou cobrar": quanto deixou de ser cobrado de cada pessoa, e quando. O gasto continua marcado, para o extrato da pessoa. */
  receivableWaived?: WaivedShare[];
  /** Despesa que é repasse (ex.: parte do ingresso que vai para outra pessoa): fica numa categoria de receita e abate essa receita. */
  isPassThrough?: boolean;
  internalTransferPairId?: string;
  /** Ignorada: continua no extrato e no saldo da conta, mas fica fora de relatórios, totais e orçamento. */
  ignored?: boolean;
  source: TransactionSource;
  externalId?: string;
  importHash?: string;
};

export type IncomeTransaction = TransactionBase & {
  type: "income";
  accountId: number;
};

export type ExpenseTransaction = TransactionBase & {
  type: "expense";
  accountId: number;
};

export type TransferTransaction = TransactionBase & {
  type: "transfer";
  /** THIRD_PARTY_ACCOUNT_ID quando o dinheiro veio de fora das suas contas (ex.: Pix da família). */
  fromAccountId: number;
  toAccountId: number;
};

export type Transaction =
  | IncomeTransaction
  | ExpenseTransaction
  | TransferTransaction;

export type TransactionTotals = {
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
};

/**
 * Calcula receitas, despesas e resultado financeiro.
 *
 * Transferências são ignoradas nos totais de receitas e despesas.
 * amountCents é sempre positivo; o tipo determina o sentido.
 */
export function calculateTransactionTotals(
  transactions: Transaction[]
): TransactionTotals {
  return transactions.reduce(
    (totals, transaction) => {
      if (transaction.internalTransferPairId || transaction.ignored) return totals;
      if (transaction.type === "income") {
        if (transaction.isReimbursement) totals.expenseCents -= transaction.amountCents;
        else totals.incomeCents += transaction.amountCents;
      }

      if (transaction.type === "expense") {
        if (transaction.isPassThrough) totals.incomeCents -= transaction.amountCents;
        else totals.expenseCents += transaction.amountCents;
      }

      return totals;
    },
    {
      incomeCents: 0,
      expenseCents: 0,
      balanceCents: 0,
    }
  );
}

/** Lado de uma transferência que fica fora das suas contas: dinheiro de outras pessoas que só passa por você. */
export const THIRD_PARTY_ACCOUNT_ID = 0;
export const THIRD_PARTY_LABEL = "Terceiros";

/**
 * A classificação fecha: a subcategoria pertence à categoria, e a categoria é do tipo certo para o lançamento
 * (despesa em categoria de despesa; receita em categoria de receita; reembolso em despesa; repasse em receita).
 * Quando não fecha, o lançamento conta como "Sem categoria", mesmo se já estiver conferido.
 */
export function classificationOk(
  transaction: Transaction,
  categories: { id: string; type: string; subcategories: { id: string }[] }[]
): boolean {
  if (transaction.type === "transfer" || transaction.internalTransferPairId) return true;
  const category = categories.find((item) => item.id === transaction.categoryId);
  if (!category || !category.subcategories.some((sub) => sub.id === transaction.subcategoryId)) return false;
  const expected = transaction.type === "income"
    ? (transaction.isReimbursement ? "expense" : "income")
    : (transaction.isPassThrough ? "income" : "expense");
  return category.type === expected;
}
