"use client";
import { Fragment, useMemo, useState } from "react";
import type { Transaction } from "./transactions";
import type { Category } from "./categories-manager";
import { excelRules } from "./classification-preview";
import { formatCents, parseMoneyToCents } from "./lib/money";
import { familyMember, FAMILY_CATEGORIES, ASSUMED_SUBCATEGORY, type FamilyAssumptions } from "./lib/report-items";
import { normalizeKey } from "./lib/text";
import { GlassCategoryPicker, GlassSubcategoryPicker } from "./components/category-pickers";
import ReportSummary from "./report-summary";

const monthNames=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const money=(n:number)=>formatCents(n);
/** Valor da tabela do analítico: em reais inteiros e sem "R$", para os 12 meses caberem na tela. O valor exato aparece ao clicar. */
const num=(n:number)=>formatCents(n).replace(/R\$\s?/,"");
/** Campo de valor assumido: grava ao sair do campo ou com Enter. Vazio ou zero remove. */
function AssumedInput({value,onCommit}:{value:number;onCommit:(cents:number)=>void}){
 const format=(cents:number)=>cents?(cents/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}):"";
 const [text,setText]=useState(format(value));
 const [invalid,setInvalid]=useState(false);
 const [lastValue,setLastValue]=useState(value);
 if(lastValue!==value){setLastValue(value);setText(format(value));setInvalid(false);}
 const commit=()=>{
  if(!text.trim()){setInvalid(false);if(value)onCommit(0);return;}
  try{const cents=parseMoneyToCents(text);if(cents<0)throw new Error();setInvalid(false);if(cents!==value)onCommit(cents);}catch{setInvalid(true);}
 };
 return <input inputMode="decimal" aria-label="Valor assumido" placeholder="0,00" value={text} onChange={e=>setText(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==="Enter")(e.target as HTMLInputElement).blur();}} className={`w-24 rounded-lg border px-2 py-1 text-right text-xs ${invalid?"border-rose-400 bg-rose-50":"border-line bg-white"}`}/>;
}

/** Alvo de uma edição feita na janela de lançamentos do relatório. */
export type ReportEditTarget={kind:"conta";id:number}|{kind:"cartao";id:string};

export default function MonthlyReport({transactions,categories,familyAssumptions={},onFamilyAssumptionsChange,onOpenItems,onEditItem,onCreateCategory,onCreateSubcategory}:{transactions:Transaction[];categories:Category[];familyAssumptions?:FamilyAssumptions;onFamilyAssumptionsChange?:(value:FamilyAssumptions)=>void;onOpenItems?:(target:"all"|"transactions"|"cards",label:string,transactionIds:number[],cardIds:string[])=>void;
 /** Salva categoria, subcategoria e (só em conta) a descrição exibida, e marca como conferido. */
 onEditItem?:(target:ReportEditTarget,changes:{categoryId:string;subcategoryId:string;displayDescription?:string})=>void;
 onCreateCategory?:(name:string,type:"income"|"expense")=>string;
 onCreateSubcategory?:(name:string,categoryId:string)=>string}){
 const years=useMemo(()=>Array.from(new Set(transactions.filter(t=>/^\d{4}-\d{2}-\d{2}$/.test(t.date)).map(t=>Number(t.date.slice(0,4))))).sort((a,b)=>b-a),[transactions]);
 const [selectedYear,setSelectedYear]=useState<number|null>(null);
 const [reportTab,setReportTab]=useState<"summary"|"charts"|"analytic"|"monthly"|"family">("summary");
 const year=selectedYear!==null&&years.includes(selectedYear)?selectedYear:(years[0]??new Date().getFullYear());
 const classified=useMemo(()=>{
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
 },[transactions,categories]);
 const monthly=useMemo(()=>Array.from({length:12},(_,index)=>{
  const prefix=year+"-"+String(index+1).padStart(2,"0");
  const items=classified.filter(({transaction:t,type,family})=>t.date.startsWith(prefix)&&!t.internalTransferPairId&&t.type!=="transfer"&&type!=="transfer"&&!family);
  const income=items.filter(t=>t.type==="income").reduce((sum,t)=>sum+t.signedAmount,0);
  const assumed=FAMILY_CATEGORIES.reduce((sum,person)=>sum+(familyAssumptions[person]?.[prefix]??0),0);
  const expense=items.filter(t=>t.type==="expense").reduce((sum,t)=>sum+t.signedAmount,0)+assumed;
  return {month:monthNames[index],income,expense,balance:income-expense,count:items.length+(assumed?1:0)};
 }),[classified,year,familyAssumptions]);
 const categoryRows=useMemo(()=>{
  const data=classified.filter(({transaction:t,type,family})=>t.date.startsWith(String(year)+"-")&&!t.internalTransferPairId&&t.type!=="transfer"&&type!=="transfer"&&!family);
  return (["income","expense"] as const).map(type=>{
   const rows=new Map<string,{name:string;months:number[];subs:Map<string,number[]>}>();
   for(const t of data.filter(x=>x.type===type)){
    const month=Number(t.transaction.date.slice(5,7))-1;
    if(month<0||month>11)continue;
    const category=(t.group||"Sem categoria").trim()||"Sem categoria";
    const sub=(t.subcategory||"Sem subcategoria").trim()||"Sem subcategoria";
    if(!rows.has(category))rows.set(category,{name:category,months:Array(12).fill(0),subs:new Map()});
    const row=rows.get(category)!;
    row.months[month]+=t.signedAmount;
    if(!row.subs.has(sub))row.subs.set(sub,Array(12).fill(0));
    row.subs.get(sub)![month]+=t.signedAmount;
   }
   if(type==="expense")for(const person of FAMILY_CATEGORIES){
    const months=monthNames.map((_,index)=>familyAssumptions[person]?.[year+"-"+String(index+1).padStart(2,"0")]??0);
    if(!months.some(Boolean))continue;
    if(!rows.has(person))rows.set(person,{name:person,months:Array(12).fill(0),subs:new Map()});
    const row=rows.get(person)!;
    months.forEach((v,i)=>{row.months[i]+=v;});
    row.subs.set(ASSUMED_SUBCATEGORY,months);
   }
   return {type,rows:Array.from(rows.values()).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"))};
  });
 },[classified,year,familyAssumptions]);
 // Contas com a família, mês a mês: pago por você, devolvido, assumido por você e o que segue em aberto (acumulado).
 const family=useMemo(()=>FAMILY_CATEGORIES.map(name=>{
  const all=classified.filter(item=>item.family===name&&!item.transaction.internalTransferPairId);
  const assumedOf=(monthKey:string)=>familyAssumptions[name]?.[monthKey]??0;
  const sumFor=(predicate:(monthKey:string)=>boolean)=>{
   let paid=0,returned=0;
   for(const item of all){const key=item.transaction.date.slice(0,7);if(!predicate(key))continue;if(item.transaction.type==="expense")paid+=item.transaction.amountCents;else if(item.transaction.type==="income")returned+=item.transaction.amountCents;}
   const assumed=Object.entries(familyAssumptions[name]??{}).filter(([key])=>predicate(key)).reduce((n,[,v])=>n+v,0);
   return {paid,returned,assumed};
  };
  const before=sumFor(key=>key<year+"-01");
  let open=before.paid-before.returned-before.assumed;
  const openingBalance=open;
  const months=monthNames.map((month,index)=>{
   const key=year+"-"+String(index+1).padStart(2,"0");
   const {paid,returned}=sumFor(k=>k===key);
   const assumed=assumedOf(key);
   const openBeforeAssumption=open+paid-returned;
   open=openBeforeAssumption-assumed;
   return {month,key,paid,returned,assumed,openBeforeAssumption,open};
  });
  const total=sumFor(()=>true);
  const inYear=all.filter(item=>item.transaction.date.startsWith(year+"-"));
  return {name,openingBalance,months,paidYear:months.reduce((n,m)=>n+m.paid,0),returnedYear:months.reduce((n,m)=>n+m.returned,0),assumedYear:months.reduce((n,m)=>n+m.assumed,0),openAll:total.paid-total.returned-total.assumed,items:[...inYear].sort((x,y)=>y.transaction.date.localeCompare(x.transaction.date))};
 }),[classified,year,familyAssumptions]);
 const setAssumed=(person:string,monthKey:string,cents:number)=>{
  if(!onFamilyAssumptionsChange)return;
  const months={...(familyAssumptions[person]??{})};
  if(cents>0)months[monthKey]=cents;else delete months[monthKey];
  const next={...familyAssumptions};
  if(Object.keys(months).length)next[person]=months;else delete next[person];
  onFamilyAssumptionsChange(next);
 };
 // Detalhe de um valor do analítico: os lançamentos que somam aquele número (conta e cartão).
 type DrillQuery={type:"income"|"expense";category:string;sub:string|null;month:number|null;shown:number};
 type Drill={title:string;type:"income"|"expense";items:typeof classified;assumedCents:number;total:number};
 const [drillQuery,setDrillQuery]=useState<DrillQuery|null>(null);
 // Edição dentro da janela: chave do item aberto e rascunho.
 const [drillEdit,setDrillEdit]=useState<{key:string;categoryId:string;subcategoryId:string;description:string}|null>(null);
 const [drillNotice,setDrillNotice]=useState("");
 const openDrill=(type:"income"|"expense",category:string,sub:string|null,month:number|null,shown:number)=>{setDrillQuery({type,category,sub,month,shown});setDrillEdit(null);setDrillNotice("");};
 const setDrill=(value:null)=>{setDrillQuery(value);setDrillEdit(null);setDrillNotice("");};
 const buildDrill=({type,category,sub,month,shown}:DrillQuery):Drill=>{
  const inPeriod=(date:string)=>month===null?date.startsWith(year+"-"):date.startsWith(year+"-"+String(month+1).padStart(2,"0"));
  const items=classified.filter(item=>inPeriod(item.transaction.date)&&!item.transaction.internalTransferPairId&&item.transaction.type!=="transfer"&&item.type!=="transfer"&&!item.family&&item.type===type
   &&((item.group||"Sem categoria").trim()||"Sem categoria")===category&&(sub===null||((item.subcategory||"Sem subcategoria").trim()||"Sem subcategoria")===sub))
   .sort((a,b)=>a.transaction.date.localeCompare(b.transaction.date)||b.signedAmount-a.signedAmount);
  const person=type==="expense"&&FAMILY_CATEGORIES.includes(category)&&(sub===null||sub===ASSUMED_SUBCATEGORY)?category:null;
  const assumedCents=person?Object.entries(familyAssumptions[person]??{}).filter(([key])=>inPeriod(key+"-01")).reduce((n,[,v])=>n+v,0):0;
  const period=month===null?String(year):String(month+1).padStart(2,"0")+"/"+year;
  return {title:category+(sub?" › "+sub:"")+" · "+period,type,items,assumedCents,total:shown};
 };
 const drill=drillQuery?buildDrill(drillQuery):null;
 const cell=(value:number,open:()=>void,bold=false)=>value?<button type="button" onClick={open} title={money(value)+" · ver os lançamentos"} className={`rounded-md px-1 tabular-nums underline-offset-4 lg:px-0.5 hover:bg-white/80 hover:underline ${bold?"font-semibold":""}`}>{num(value)}</button>:"—";
 const [collapsedCategories,setCollapsedCategories]=useState<string[]>([]);
 const allCategoryKeys=categoryRows.flatMap(section=>section.rows.map(row=>section.type+"-"+row.name));
 const allCollapsed=allCategoryKeys.length>0&&allCategoryKeys.every(key=>collapsedCategories.includes(key));
 const totalFor=(values:number[])=>values.reduce((a,b)=>a+b,0);
 const monthsWithEntries=monthly.filter(m=>m.count>0).length||1;
 const totalIncome=monthly.reduce((n,m)=>n+m.income,0),totalExpense=monthly.reduce((n,m)=>n+m.expense,0);
 const max=Math.max(1,...monthly.flatMap(m=>[m.income,m.expense]));
 return <div className="space-y-6">
  <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="max-w-3xl text-sm text-subtle">Extratos bancários e compras no cartão. Transferências entre contas próprias, pagamentos de fatura e as contas com Mainha e Painho (aba Família) não entram nos totais, exceto o que você assumiu.</p></div><label className="flex items-center gap-2 text-sm text-muted">Ano <select value={year} onChange={e=>setSelectedYear(Number(e.target.value))} className="rounded-xl border border-line bg-white px-4 py-2">{(years.length?years:[year]).map(y=><option key={y} value={y}>{y}</option>)}</select></label></div>
  <div className="glass flex w-full max-w-full gap-0.5 rounded-full p-1 sm:w-fit sm:gap-1" role="tablist" aria-label="Visualização do relatório">{([{id:"summary",name:"Resumo",short:"Resumo"},{id:"analytic",name:"Analítico",short:"Analítico"},{id:"charts",name:"Gráficos",short:"Gráficos"},{id:"monthly",name:"Detalhamento mensal",short:"Mensal"},{id:"family",name:"Família",short:"Família"}] as const).map(tab=><button key={tab.id} type="button" role="tab" aria-selected={reportTab===tab.id} onClick={()=>setReportTab(tab.id)} className={`min-w-0 flex-1 whitespace-nowrap rounded-full px-2 py-2 text-[12.5px] font-semibold sm:flex-none sm:px-4 sm:text-[13px] ${reportTab===tab.id?"nav-item-active text-ink":"text-muted hover:text-ink"}`}><span className="sm:hidden">{tab.short}</span><span className="hidden sm:inline">{tab.name}</span></button>)}</div>
  {reportTab==="summary"&&<ReportSummary items={classified} year={year} familyAssumptions={familyAssumptions}/>}
  {reportTab==="charts"&&<>
  <div className="grid gap-4 sm:grid-cols-3">{[{name:"Receitas no ano",value:totalIncome,color:"text-emerald-700"},{name:"Despesas no ano",value:totalExpense,color:"text-rose-700"},{name:"Resultado no ano",value:totalIncome-totalExpense,color:totalIncome>=totalExpense?"text-emerald-700":"text-rose-700"}].map(item=><div key={item.name} className="rounded-2xl border border-white bg-white/70 p-5 shadow-sm"><p className="text-sm text-subtle">{item.name}</p><p className={`mt-2 text-xl font-semibold ${item.color}`}>{money(item.value)}</p></div>)}</div>
  <section className="surface p-5"><h3 className="font-semibold text-ink">Comparativo mensal</h3><div className="mt-2 flex gap-5 text-xs text-muted"><span>🟢 Receitas</span><span>🔴 Despesas</span></div><div className="mt-6 grid grid-cols-12 gap-1.5 sm:gap-3">{monthly.map(m=><div key={m.month} className="min-w-0 text-center" title={`${m.month}: receitas ${money(m.income)}; despesas ${money(m.expense)}`}><div className="flex h-40 items-end justify-center gap-0.5 sm:gap-1"><div className="w-2.5 rounded-t bg-emerald-500 sm:w-4" style={{height:`${m.income/max*100}%`}}/><div className="w-2.5 rounded-t bg-rose-400 sm:w-4" style={{height:`${m.expense/max*100}%`}}/></div><p className="mt-2 text-[10px] text-muted sm:text-xs">{m.month}</p></div>)}</div></section>
</>}
  {reportTab==="monthly"&&<>
  <section className="overflow-x-auto surface p-5"><h3 className="mb-4 font-semibold text-ink">Detalhamento por mês</h3><table className="w-full min-w-[550px] text-sm"><thead><tr className="border-b border-line text-left text-xs text-subtle"><th className="py-3">Mês</th><th className="py-3 text-right">Receitas</th><th className="py-3 text-right">Despesas</th><th className="py-3 text-right">Resultado</th></tr></thead><tbody>{monthly.map(m=><tr key={m.month} className="border-b border-line last:border-0"><td className="py-3 font-medium text-ink">{m.month}</td><td className="py-3 text-right text-emerald-700">{money(m.income)}</td><td className="py-3 text-right text-rose-700">{money(m.expense)}</td><td className={`py-3 text-right font-semibold ${m.balance>=0?"text-emerald-700":"text-rose-700"}`}>{money(m.balance)}</td></tr>)}</tbody><tfoot><tr className="border-t-2 border-line font-semibold"><td className="pt-4">Total</td><td className="pt-4 text-right">{money(totalIncome)}</td><td className="pt-4 text-right">{money(totalExpense)}</td><td className="pt-4 text-right">{money(totalIncome-totalExpense)}</td></tr></tfoot></table></section>
</>}
  {reportTab==="family"&&<div className="space-y-6">
   <p className="text-sm text-subtle">Compras feitas para Mainha e Painho (no cartão ou por Pix) e as devoluções deles. Fora dos seus gastos, exceto o que você marcar como <b>assumido</b>: esse valor entra no Relatório como despesa sua, na categoria da pessoa. “Em aberto” é o acumulado que ainda falta devolver.</p>
   {family.map(person=><section key={person.name} className="surface p-5">
    <h3 className="text-lg font-semibold text-ink">{person.name}</h3>
    <div className="mt-4 grid gap-3 sm:grid-cols-4">{[{label:"Você pagou em "+year,value:person.paidYear,color:"text-rose-700"},{label:"Devolvido em "+year,value:person.returnedYear,color:"text-emerald-700"},{label:"Assumido por você em "+year,value:person.assumedYear,color:"text-muted"},{label:"Em aberto hoje",value:person.openAll,color:person.openAll>0?"text-amber-700":"text-emerald-700"}].map(card=><div key={card.label} className="rounded-2xl border border-line bg-white/80 p-4"><p className="text-xs text-subtle">{card.label}</p><p className={`mt-1 text-lg font-semibold ${card.color}`}>{money(card.value)}</p></div>)}</div>
    <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[640px] text-xs"><thead><tr className="border-b border-line text-subtle"><th className="py-2 text-left">Mês</th><th className="py-2 text-right">Pago por você</th><th className="py-2 text-right">Devolvido</th><th className="py-2 text-right">Assumido por você</th><th className="py-2 text-right">Em aberto (acumulado)</th></tr></thead><tbody>
     {person.openingBalance!==0&&<tr className="border-b border-line text-subtle"><td className="py-2" colSpan={4}>Saldo vindo de anos anteriores</td><td className="py-2 text-right">{money(person.openingBalance)}</td></tr>}
     {person.months.map(m=>{const restante=Math.max(0,m.openBeforeAssumption);return <tr key={m.key} className="border-b border-line">
      <td className="py-2 font-medium text-ink">{m.month}</td>
      <td className="py-2 text-right text-rose-700">{m.paid?money(m.paid):"—"}</td>
      <td className="py-2 text-right text-emerald-700">{m.returned?money(m.returned):"—"}</td>
      <td className="py-2 text-right"><div className="flex items-center justify-end gap-2">{onFamilyAssumptionsChange&&restante>0&&m.assumed!==restante&&<button type="button" title={"Assumir os "+money(restante)+" em aberto até este mês"} onClick={()=>setAssumed(person.name,m.key,restante)} className="rounded-full border border-line px-2 py-1 text-[11px] font-medium text-muted hover:bg-white">Assumir restante</button>}{onFamilyAssumptionsChange?<AssumedInput value={m.assumed} onCommit={cents=>setAssumed(person.name,m.key,cents)}/>:money(m.assumed)}</div></td>
      <td className={`py-2 text-right font-semibold ${m.open>0?"text-amber-700":m.open<0?"text-emerald-700":"text-subtle"}`}>{money(m.open)}</td>
     </tr>;})}
    </tbody></table></div>
    {person.items.length>0&&<details className="mt-4"><summary className="cursor-pointer text-sm font-medium text-muted">Ver {person.items.length} lançamentos de {year}</summary>
     <div className="mt-2 max-h-96 overflow-y-auto"><table className="w-full min-w-[560px] text-xs"><thead><tr className="border-b border-line text-left text-subtle"><th className="py-2">Data</th><th>Origem</th><th>Descrição</th><th>Subcategoria</th><th className="text-right">Valor</th></tr></thead><tbody>{person.items.map(item=><tr key={item.transaction.source+":"+(item.transaction.externalId??item.transaction.id)} className="border-b border-line"><td className="py-2 whitespace-nowrap">{item.transaction.date.split("-").reverse().join("/")}</td><td>{item.transaction.source==="csv"?"Cartão":"Conta"}</td><td className="py-2 pr-2">{item.transaction.displayDescription||item.transaction.description}</td><td>{item.subcategory}</td><td className={`text-right whitespace-nowrap font-medium ${item.transaction.type==="income"?"text-emerald-700":"text-rose-700"}`}>{item.transaction.type==="income"?"+ ":"− "}{money(item.transaction.amountCents)}</td></tr>)}</tbody></table></div>
    </details>}
   </section>)}
  </div>}
  {reportTab==="analytic"&&<div className="space-y-6">
   <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-subtle">Categorias e subcategorias por mês, separadas por tipo de movimentação.</p><button type="button" onClick={()=>setCollapsedCategories(allCollapsed?[]:allCategoryKeys)} className="rounded-full border border-white/90 bg-white/75 px-4 py-2 text-xs font-semibold text-muted shadow-sm backdrop-blur-xl transition hover:bg-white">{allCollapsed?"Expandir todas as subcategorias":"Recolher todas as subcategorias"}</button></div>
   {categoryRows.map(section=>{ const totalFill=section.type==="income"?"var(--report-income-total)":"var(--report-expense-total)"; return <section key={section.type} className="surface p-4 md:p-5">
    <h3 className={`mb-1 text-lg font-semibold ${section.type==="income"?"text-income":"text-expense"}`}>{section.type==="income"?"Receitas":"Despesas"}</h3>
    <p className="mb-4 text-xs text-subtle">Valores em R$. Clique no nome da categoria para recolher ou expandir, e em um valor para ver os lançamentos que o compõem.</p>
   {/* Só a tabela rola para o lado; título e texto do cartão ficam parados. */}
   <div className="overflow-x-auto">
   <table className="w-full min-w-[980px] border-collapse whitespace-nowrap text-xs tabular-nums lg:min-w-0 lg:text-[11px]">
    <thead><tr className="border-b border-line text-muted"><th className="sticky left-0 z-10 w-[118px] min-w-[118px] max-w-[118px] bg-white py-3 pr-3 text-left md:w-auto md:min-w-[110px] md:max-w-[130px] md:whitespace-normal md:pr-4"><span className="md:hidden">Categoria</span><span className="hidden md:inline">Categoria / Subcategoria</span></th>{monthNames.map(m=><th key={m} className="px-2 py-3 lg:px-1 text-right">{m}</th>)}<th className="px-2 py-3 text-right lg:px-1">Total</th><th className="px-2 py-3 text-right lg:px-1">Média</th></tr></thead>

    <tbody>

     
     {section.rows.map(row=>{
      const key=section.type+"-"+row.name;const expanded=!collapsedCategories.includes(key);
      const categoryFill=section.type==="income"?"var(--report-income-fill)":"var(--report-expense-fill)";
      const subcategoryFill="var(--report-sub-fill)";
      const totalFill=section.type==="income"?"var(--report-income-total)":"var(--report-expense-total)";
      return <Fragment key={key}><tr key={key} className="border-b border-line/70 font-semibold text-ink">
       <td className="sticky left-0 z-[1] w-[118px] min-w-[118px] max-w-[118px] break-words py-2 pr-3 shadow-[6px_0_8px_-6px_rgba(28,42,66,0.18)] md:w-auto md:min-w-[110px] md:max-w-[130px] md:whitespace-normal md:pr-4" style={{backgroundColor:categoryFill}}><button type="button" className="text-left hover:text-blue-700" onClick={()=>setCollapsedCategories(current=>expanded?[...current,key]:current.filter(k=>k!==key))}>{expanded?"▾":"▸"} {row.name}</button></td>
       {row.months.map((v,i)=><td key={i} className="px-2 py-2 lg:px-1 text-right" style={{backgroundColor:categoryFill}}>{cell(v,()=>openDrill(section.type,row.name,null,i,v),true)}</td>)}<td className="px-2 py-2 lg:px-1 text-right" style={{backgroundColor:categoryFill}}>{cell(totalFor(row.months),()=>openDrill(section.type,row.name,null,null,totalFor(row.months)),true)}</td><td className="px-2 py-2 lg:px-1 text-right" style={{backgroundColor:categoryFill}}>{num(Math.round(totalFor(row.months)/monthsWithEntries))}</td>
      </tr>
      {expanded&&Array.from(row.subs.entries()).sort((a,b)=>a[0].localeCompare(b[0],"pt-BR")).map(([name,values])=><tr key={key+"-"+name} className="border-b border-line/50 text-muted"><td className="sticky left-0 z-[1] w-[118px] min-w-[118px] max-w-[118px] break-words py-2 pl-3 pr-3 shadow-[6px_0_8px_-6px_rgba(28,42,66,0.18)] md:w-auto md:min-w-[110px] md:max-w-[130px] md:whitespace-normal md:pl-5 md:pr-4" style={{backgroundColor:subcategoryFill}}>{name}</td>{values.map((v,i)=><td key={i} className="px-2 py-2 lg:px-1 text-right" style={{backgroundColor:subcategoryFill}}>{cell(v,()=>openDrill(section.type,row.name,name,i,v))}</td>)}<td className="px-2 py-2 lg:px-1 text-right" style={{backgroundColor:subcategoryFill}}>{cell(totalFor(values),()=>openDrill(section.type,row.name,name,null,totalFor(values)))}</td><td className="px-2 py-2 lg:px-1 text-right" style={{backgroundColor:subcategoryFill}}>{num(Math.round(totalFor(values)/monthsWithEntries))}</td></tr>)}</Fragment>;
     })}
     <tr key={section.type+"-total"} className={`font-bold ${section.type==="income"?"text-income":"text-expense"}`}><td className="sticky left-0 z-[1] w-[118px] min-w-[118px] max-w-[118px] rounded-l-[10px] py-3 pl-3 shadow-[6px_0_8px_-6px_rgba(28,42,66,0.18)] md:w-auto md:min-w-[110px] md:max-w-[130px] md:whitespace-normal" style={{backgroundColor:totalFill}}><span className="md:hidden">TOTAL</span><span className="hidden md:inline">{section.type==="income"?"TOTAL RECEITAS":"TOTAL DESPESAS"}</span></td>{monthly.map((m,i)=><td key={i} className="px-2 py-3 lg:px-1 text-right" style={{backgroundColor:totalFill}}>{num(section.type==="income"?m.income:m.expense)}</td>)}<td className="px-2 py-3 lg:px-1 text-right" style={{backgroundColor:totalFill}}>{num(section.type==="income"?totalIncome:totalExpense)}</td><td className="px-2 py-3 lg:px-1 text-right" style={{backgroundColor:totalFill}}>{num(Math.round((section.type==="income"?totalIncome:totalExpense)/monthsWithEntries))}</td></tr>

    </tbody>
   </table>
   </div>
   </section>})}
  </div>}
  {drill&&<div className="fixed inset-0 z-[75] flex items-end justify-center bg-[rgba(20,30,48,0.28)] backdrop-blur-[3px] md:items-center" onClick={()=>setDrill(null)} role="dialog" aria-modal="true" aria-label={"Lançamentos de "+drill.title}>
   <div className="glass-strong flex max-h-[85vh] w-full max-w-2xl flex-col rounded-t-[28px] !bg-[rgba(250,251,253,0.95)] p-5 md:rounded-[28px]" onClick={event=>event.stopPropagation()}>
    <div className="flex items-start justify-between gap-3"><div><h3 className="text-[17px] font-semibold text-ink">{drill.title}</h3><p className="mt-0.5 text-xs text-muted">{drill.items.length} lançamento(s){drill.assumedCents?" · inclui valor assumido por você":""}</p>{drillNotice&&<p role="status" className="mt-1 text-xs font-medium text-income">{drillNotice}</p>}</div><button type="button" onClick={()=>setDrill(null)} className="rounded-full border border-line bg-white/80 px-3 py-1.5 text-xs font-medium">Fechar</button></div>
    <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
     <table className="w-full text-xs"><tbody>
      {drill.items.map(item=>{const card=item.transaction.source==="csv";const key=(card?"c":"t")+(item.transaction.externalId??item.transaction.id);const editing=drillEdit?.key===key;const pool=categories.filter(category=>category.type===drill.type);return <Fragment key={key}><tr className={`border-b border-line/60 ${editing?"bg-white/40":""}`}>
       <td className="whitespace-nowrap py-2 pr-2 text-muted">{item.transaction.date.split("-").reverse().join("/")}</td>
       <td className="py-2 pr-2"><span className="block text-[13px] text-ink">{item.transaction.displayDescription||item.transaction.description}</span><span className="text-[11px] text-subtle">{card?"Cartão":"Conta"}{item.subcategory?" · "+item.subcategory:""}</span></td>
       <td className={`whitespace-nowrap py-2 text-right text-[13px] font-semibold tabular-nums ${item.signedAmount<0?"text-income":"text-ink"}`}>{money(item.signedAmount)}</td>
       {(onOpenItems||onEditItem)&&<td className="whitespace-nowrap py-2 pl-2 text-right">
        {onEditItem&&<button type="button" aria-expanded={editing} onClick={()=>{setDrillNotice("");setDrillEdit(editing?null:{key,categoryId:item.transaction.categoryId??"",subcategoryId:item.transaction.subcategoryId??"",description:item.transaction.displayDescription||item.transaction.description});}} className={`rounded-full px-2 py-1 text-[11px] font-medium hover:bg-white hover:text-ink ${editing?"text-ink":"text-muted"}`}>Editar</button>}
        {onOpenItems&&<button type="button" onClick={()=>{setDrill(null);onOpenItems("all",drill.title,card?[]:[item.transaction.id],card?[String(item.transaction.externalId)]:[]);}} className="rounded-full px-2 py-1 text-[11px] font-medium text-muted hover:bg-white hover:text-ink" title="Abrir em Lançamentos">Abrir ›</button>}
       </td>}
      </tr>
      {editing&&drillEdit&&onEditItem&&<tr className="border-b border-line/60 bg-white/40"><td colSpan={4} className="px-1 pb-4 pt-2">
       <div className="space-y-3">
        {!card&&<label className="block space-y-1"><span className="text-xs text-muted">Descrição exibida</span><input value={drillEdit.description} onChange={event=>setDrillEdit({...drillEdit,description:event.target.value})} className="w-full rounded-xl border border-line bg-white/80 px-3 py-2.5 text-sm text-ink outline-none focus:border-subtle"/></label>}
        <div className="grid gap-3 sm:grid-cols-2">
         <GlassCategoryPicker categories={pool} categoryId={drillEdit.categoryId} onPick={id=>setDrillEdit({...drillEdit,categoryId:id,subcategoryId:""})}
          onCreate={onCreateCategory?name=>setDrillEdit({...drillEdit,categoryId:onCreateCategory(name,drill.type),subcategoryId:""}):undefined}/>
         <GlassSubcategoryPicker categories={pool} categoryId={drillEdit.categoryId} subcategoryId={drillEdit.subcategoryId} onPick={(categoryId,subcategoryId)=>setDrillEdit({...drillEdit,categoryId,subcategoryId})}
          onCreate={onCreateSubcategory?(name,categoryId)=>setDrillEdit({...drillEdit,categoryId,subcategoryId:onCreateSubcategory(name,categoryId)}):undefined}/>
        </div>
        <div className="flex justify-end gap-2">
         <button type="button" onClick={()=>setDrillEdit(null)} className="rounded-full border border-line bg-white/80 px-3 py-1.5 text-xs font-medium text-muted">Cancelar</button>
         <button type="button" disabled={!drillEdit.categoryId||!drillEdit.subcategoryId} onClick={()=>{
          const target:ReportEditTarget=card?{kind:"cartao",id:String(item.transaction.externalId)}:{kind:"conta",id:item.transaction.id};
          const description=drillEdit.description.trim();
          onEditItem(target,{categoryId:drillEdit.categoryId,subcategoryId:drillEdit.subcategoryId,...(!card&&description?{displayDescription:description}:{})});
          const category=categories.find(c=>c.id===drillEdit.categoryId);const sub=category?.subcategories.find(x=>x.id===drillEdit.subcategoryId);
          const stays=category?.name===drillQuery?.category&&(drillQuery?.sub===null||sub?.name===drillQuery?.sub);
          setDrillNotice(stays?"Salvo e conferido.":"Salvo e conferido. O lançamento foi para "+(category?.name??"")+" › "+(sub?.name??"")+" e saiu desta lista.");
          setDrillEdit(null);
         }} className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Salvar e conferir</button>
        </div>
       </div>
      </td></tr>}
      </Fragment>;})}
      {drill.assumedCents>0&&<tr className="border-b border-line/60"><td className="py-2 pr-2 text-muted">—</td><td className="py-2 pr-2 text-[13px] text-ink">Assumido por você (aba Família)</td><td className="whitespace-nowrap py-2 text-right text-[13px] font-semibold tabular-nums">{money(drill.assumedCents)}</td>{onOpenItems&&<td />}</tr>}
     </tbody><tfoot><tr><td className="pt-3 text-[13px] font-semibold text-ink" colSpan={2}>Total</td><td className="pt-3 text-right text-[13px] font-bold tabular-nums text-ink">{money(drill.items.reduce((n,item)=>n+item.signedAmount,0)+drill.assumedCents)}</td>{onOpenItems&&<td />}</tr></tfoot></table>
     {drill.items.some(item=>item.signedAmount<0)&&<p className="mt-2 text-[11px] text-subtle">Valores em verde são reembolsos ou estornos, que abatem do total.</p>}
    </div>
    {onOpenItems&&<div className="mt-4 flex flex-wrap gap-2 border-t border-line/60 pt-4">
     {(()=>{const bank=drill.items.filter(item=>item.transaction.source!=="csv").map(item=>item.transaction.id);const cards=drill.items.filter(item=>item.transaction.source==="csv").map(item=>String(item.transaction.externalId));return <>
      <button type="button" onClick={()=>{setDrill(null);onOpenItems("all",drill.title,bank,cards);}} className="rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)]">Ver em Lançamentos ({bank.length+cards.length})</button>
     </>;})()}
    </div>}
   </div>
  </div>}
 </div>;
}
