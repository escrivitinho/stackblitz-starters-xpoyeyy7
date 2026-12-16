import type { Transaction } from "../transactions";
import type { Category } from "../categories-manager";
import { excelRules } from "../classification-preview";
import { familyMember, FAMILY_CATEGORIES, type FamilyAssumptions } from "./report-items";
import { normalizeKey } from "./text";

/** Lançamento classificado como o Relatório entende: tipo efetivo, valor com sinal e categoria. */
export type ReportItem = { transaction: Transaction; type: "income" | "expense" | "transfer"; signedAmount: number; group: string; subcategory: string; family?: string };

/**
 * Regra única de classificação dos relatórios (Relatório e Orçamento).
 * Transferências, faturas e aplicações/resgates viram "transfer"; repasses abatem a receita;
 * estornos classificados em despesa abatem a despesa.
 */
export function classifyForReport(transactions: Transaction[], categories: Category[]): ReportItem[] {

  // A planilha é a fonte da natureza das categorias: algumas entradas OFX
  // foram importadas como "income" apesar de serem estornos de despesas.
  const expenseNames=new Set(excelRules.filter(rule=>rule[3]==="expense").map(rule=>normalizeKey(rule[1])));
  return transactions.map(t=>{
   const byId=categories.find(c=>c.id===t.categoryId);
   const groupName=normalizeKey(t.group||"");
   const sameName=categories.filter(c=>normalizeKey(c.name)===groupName);
   const expenseCategory=sameName.find(c=>c.type==="expense");
   const expenseBySubcategory=categories.find(c=>c.type==="expense"&&c.subcategories.some(sub=>sub.id===t.subcategoryId));
   const category=expenseBySubcategory || (t.type==="income"&&expenseNames.has(groupName)?expenseCategory:undefined) || byId || expenseCategory || sameName.find(c=>c.type===t.type);
   const categoryName=category?.name||t.group;
   const subcategory=category?.subcategories.find(sub=>sub.id===t.subcategoryId)?.name||t.subcategory;
   const isExpense=t.type!=="transfer"&&(expenseNames.has(normalizeKey(categoryName))||category?.type==="expense");
   const normalizedGroup=normalizeKey(t.group||"");
   const normalizedCategory=normalizeKey(categoryName);
   const normalizedSubcategory=normalizeKey(subcategory||"");
   // A importação OFX pode marcar como receita uma transferência entre contas.
   // Respeitar a categoria/subcategoria original mesmo quando a categoria foi
   // associada a um tipo "income" na migração.
   const normalizedDescription=normalizeKey(t.description||"");
   const transferCategory=/transferenc|transferencias|transfer entre contas|entre contas|faturas/.test(normalizedGroup)||
    /transferenc|transferencias|transfer entre contas|entre contas|faturas/.test(normalizedCategory)||
    /transferenc|transferencias|transfer entre contas|entre contas|faturas/.test(normalizedSubcategory);
   const cardPayment=/pagamento (?:de |da )?fatura|pagto (?:de |da )?fatura|pgt[o.]? (?:de |da )?fatura|fatura (?:cartao|nubank|inter|credito)|pagamento (?:cartao|cartao de credito)|debito automatico (?:cartao|fatura)/.test(normalizedDescription)||
    /pagamento (?:de |da )?fatura|pagto (?:de |da )?fatura|fatura do cartao/.test(normalizedSubcategory);
   const isTransfer=t.type==="transfer"||category?.type==="transfer"||transferCategory||cardPayment;
   const isInvestmentMovement=normalizeKey(categoryName)==="investimentos"&&/^(aplicacao|resgate)\b/.test(normalizeKey(subcategory||""));
   // Repasse: despesa que abate a receita da categoria escolhida (ex.: parte do ingresso que vai para outra pessoa).
   const isPassThrough=t.type==="expense"&&t.isPassThrough===true;
   const type=isTransfer||isInvestmentMovement?"transfer":isPassThrough?"income":isExpense?"expense":category?.type==="income"?"income":t.type;
   const direction=t.type==="income"?1:t.type==="expense"?-1:0;
   const signedAmount=type==="income"?direction*t.amountCents:type==="expense"?-direction*t.amountCents:0;
   return {transaction:t,type,signedAmount,group:categoryName,subcategory,family:type==="transfer"?undefined:familyMember(categoryName)};
  });

}

/** Receitas, despesas e quantidade de itens de um mês (AAAA-MM), com a mesma regra do Relatório. */
export function monthReportTotals(classified: ReportItem[], prefix: string, familyAssumptions: FamilyAssumptions = {}) {
  const items = classified.filter(({ transaction: t, type, family }) => t.date.startsWith(prefix) && !t.internalTransferPairId && t.type !== "transfer" && type !== "transfer" && !family);
  const income = items.filter(t => t.type === "income").reduce((sum, t) => sum + t.signedAmount, 0);
  const assumed = FAMILY_CATEGORIES.reduce((sum, person) => sum + (familyAssumptions[person]?.[prefix] ?? 0), 0);
  const expense = items.filter(t => t.type === "expense").reduce((sum, t) => sum + t.signedAmount, 0) + assumed;
  return { income, expense, balance: income - expense, count: items.length + (assumed ? 1 : 0) };
}
