import type { Transaction } from "../transactions";
import type { Category } from "../categories-manager";
import { excelRules } from "../classification-preview";
import { familyMember, FAMILY_CATEGORIES, type FamilyAssumptions } from "./report-items";
import { normalizeKey } from "./text";
import { resolveCategory } from "./category-resolve";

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
<<<<<<< HEAD
  return transactions.map(t=>{
=======
  // Devolução que cobre vários gastos: cada parte abate a categoria do gasto dela; parte "f:<Pessoa>" volta para a aba Família; a sobra fica na classificação da própria entrada.
  const split=(t:Transaction):Transaction[]=>{
   if(t.type!=="income"||!t.reimbursesParts?.length)return [t];
   const parts=t.reimbursesParts.map(p=>p.key.startsWith("f:")?{...t,amountCents:p.cents,categoryId:"",subcategoryId:"",group:p.key.slice(2),subcategory:"Devolução"}
    :{...t,amountCents:p.cents,categoryId:p.categoryId??t.categoryId,subcategoryId:p.subcategoryId??t.subcategoryId,group:p.group??t.group,subcategory:p.subcategory??t.subcategory});
   const left=t.amountCents-t.reimbursesParts.reduce((n,p)=>n+p.cents,0);
   return left>0?[...parts,{...t,amountCents:left}]:parts;
  };
  return transactions.flatMap(split).map(t=>{
   const byId=categories.find(c=>c.id===t.categoryId);
>>>>>>> 8083b5b (Falta receber: devolução repartida entre vários gastos, extrato por pessoa com saldo antigo da família e 'não vou cobrar' registrado)
   const groupName=normalizeKey(t.group||"");
   // Categoria pelo id/subcategoria; o nome só no lado certo (há "Outros" de receita e de despesa).
   // Sem id (lançamento antigo), receita com nome de despesa da planilha é estorno: vai para a despesa.
   const category=resolveCategory(t,categories)
    ||(expenseNames.has(groupName)?categories.find(c=>c.type==="expense"&&normalizeKey(c.name)===groupName):undefined);
   const categoryName=category?.name||t.group;
   const subcategory=category?.subcategories.find(sub=>sub.id===t.subcategoryId)?.name||t.subcategory;
   const isExpense=t.type!=="transfer"&&(category?category.type==="expense":expenseNames.has(groupName));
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

/** Saldo em aberto de uma pessoa nas categorias antigas da família (Mainha, Painho): pago por você − devolvido − assumido, de todos os tempos. */
export function familyOpenBalance(classified: ReportItem[], familyAssumptions: FamilyAssumptions, name: string) {
  let cents = 0, date = "";
  for (const item of classified) {
    if (item.family !== name || item.transaction.internalTransferPairId) continue;
    if (item.transaction.type === "expense") cents += item.transaction.amountCents;
    else if (item.transaction.type === "income") cents -= item.transaction.amountCents;
    // A data é a do último lançamento antigo; devolução repartida pelo Falta receber não conta.
    if (!item.transaction.reimbursesParts?.length && (!date || item.transaction.date > date)) date = item.transaction.date;
  }
  for (const v of Object.values(familyAssumptions[name] ?? {})) cents -= v;
  return { cents, date };
}
