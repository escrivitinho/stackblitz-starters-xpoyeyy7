"use client";
import {useMemo,useState} from "react";
import type {Transaction} from "./transactions";
import type {Category} from "./categories-manager";
import {excelRules} from "./classification-preview";
import {formatCents} from "./lib/money";
import {familyMember,ASSUMED_SUBCATEGORY,type FamilyAssumptions} from "./lib/report-items";
import { normalizeKey } from "./lib/text";
import { classifyForReport, monthReportTotals } from "./lib/report-classify";

type Period="month"|"last3"|"last6"|"year"|"average";
const MONTH_SHORT=["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
/** Os N meses completos anteriores ao mês atual, em AAAA-MM (o mês corrente fica de fora por estar incompleto). */
const previousMonths=(now:Date,count:number)=>Array.from({length:count},(_,i)=>{const d=new Date(now.getFullYear(),now.getMonth()-count+i,1);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");});
type Level="category"|"subcategory";
export default function TopExpenses({transactions,categories,familyAssumptions={}}:{transactions:Transaction[];categories:Category[];familyAssumptions?:FamilyAssumptions}){
 const [period,setPeriod]=useState<Period>("month");
 const [level,setLevel]=useState<Level>("category");
 const now=new Date();
 const year=now.getFullYear();
 const month=String(now.getMonth()+1).padStart(2,"0");
 const expenseNames=useMemo(()=>new Set(excelRules.filter(rule=>rule[3]==="expense").map(rule=>normalizeKey(rule[1]))),[]);
 // Meses com algum lançamento (mesma regra do Relatório): a média mensal divide só por eles.
 const classified=useMemo(()=>classifyForReport(transactions,categories),[transactions,categories]);
 const hasEntries=(monthKey:string)=>monthReportTotals(classified,monthKey,familyAssumptions).count>0;
 const yearMonthsWithEntries=Array.from({length:now.getMonth()+1},(_,i)=>year+"-"+String(i+1).padStart(2,"0")).filter(hasEntries).length||1;
 const windowDivisor=(period==="last3"?previousMonths(now,3):period==="last6"?previousMonths(now,6):[]).filter(hasEntries).length||1;
 const ranked=useMemo(()=>{
  const windowMonths=period==="last3"?previousMonths(now,3):period==="last6"?previousMonths(now,6):[];
  const inWindow=(monthKey:string)=>windowMonths.includes(monthKey);
  const sums=new Map<string,{current:number,annual:number,window:number}>();
  for(const t of transactions){
   if(t.type==="transfer"||t.internalTransferPairId||(t.type==="expense"&&t.isPassThrough)||!(t.date.startsWith(String(year)+"-")||inWindow(t.date.slice(0,7))))continue;
   const byId=categories.find(c=>c.id===t.categoryId);
   const groupName=normalizeKey(t.group||"");
   const sameName=categories.filter(c=>normalizeKey(c.name)===groupName);
   const expenseCategory=sameName.find(c=>c.type==="expense");
   const expenseBySub=categories.find(c=>c.type==="expense"&&c.subcategories.some(sub=>sub.id===t.subcategoryId));
   const category=expenseBySub||(t.type==="income"&&expenseNames.has(groupName)?expenseCategory:undefined)||byId||expenseCategory||sameName.find(c=>c.type===t.type);
   const group=category?.name||t.group||"Sem categoria";
   const sub=category?.subcategories.find(x=>x.id===t.subcategoryId)?.name||t.subcategory||"Sem subcategoria";
   const transferText=[group,sub,t.group,t.description].map(normalizeKey);
   if(transferText.some(x=>/transferenc|entre contas|faturas|pagamento (?:de |da )?fatura|pagto (?:de |da )?fatura|fatura (?:cartao|nubank|inter|credito)/.test(x)))continue;
   if(normalizeKey(group)==="investimentos"&&/^(aplicacao|resgate)\b/.test(normalizeKey(sub)))continue;
   if(familyMember(group))continue; // Contas com Mainha e Painho têm aba própria no Relatório.
   if(!(category?.type==="expense"||expenseNames.has(normalizeKey(group))||t.type==="expense"))continue;
   const key=level==="category"?group:group+" / "+sub;
   const signed=t.type==="income"?-t.amountCents:t.amountCents;
   const existing=sums.get(key)||{current:0,annual:0,window:0};
   if(t.date.startsWith(String(year)+"-"))existing.annual+=signed;
   if(t.date.startsWith(year+"-"+month))existing.current+=signed;
   if(inWindow(t.date.slice(0,7)))existing.window+=signed;
   sums.set(key,existing);
  }
  // O que você assumiu de Mainha e Painho conta como gasto seu.
  for(const [person,months] of Object.entries(familyAssumptions)){
   const key=level==="category"?person:person+" / "+ASSUMED_SUBCATEGORY;
   for(const [monthKey,cents] of Object.entries(months)){
    if(!monthKey.startsWith(String(year)+"-")&&!inWindow(monthKey))continue;
    const existing=sums.get(key)||{current:0,annual:0,window:0};
    if(monthKey.startsWith(String(year)+"-"))existing.annual+=cents;
    if(monthKey===year+"-"+month)existing.current+=cents;
    if(inWindow(monthKey))existing.window+=cents;
    sums.set(key,existing);
   }
  }
  const elapsedMonths=yearMonthsWithEntries;
  const windowed=windowMonths.length>0;
  return Array.from(sums.entries()).map(([name,values])=>({name,amount:windowed?values.window:period==="month"?values.current:period==="year"?values.annual:Math.round(values.annual/elapsedMonths),average:windowed?Math.round(values.window/windowDivisor):Math.round(values.annual/elapsedMonths)})).filter(item=>item.amount>0).sort((a,b)=>b.amount-a.amount).slice(0,5);
 },[transactions,categories,familyAssumptions,period,level,year,month,expenseNames,yearMonthsWithEntries,windowDivisor]);
 const maximum=Math.max(1,...ranked.map(x=>x.amount));
 const windowLabel=(count:number)=>{const months=previousMonths(now,count);const first=months[0],last=months[months.length-1];return MONTH_SHORT[Number(first.slice(5))-1]+(first.slice(0,4)!==last.slice(0,4)?"/"+first.slice(2,4):"")+" a "+MONTH_SHORT[Number(last.slice(5))-1]+"/"+last.slice(2,4);};
 const periodText=period==="month"?"neste mês":period==="last3"?"nos últimos 3 meses ("+windowLabel(3)+")":period==="last6"?"nos últimos 6 meses ("+windowLabel(6)+")":period==="year"?"neste ano":"em média por mês";
 const amountSuffix=period==="month"?"neste mês":period==="last3"?"em 3 meses":period==="last6"?"em 6 meses":period==="year"?"no ano":"por mês";
 return <section className="surface p-5 sm:p-6">
  <div className="flex flex-wrap items-start justify-between gap-4">
   <div><h3 className="text-lg font-semibold text-ink">Para onde está indo seu dinheiro?</h3><p className="mt-1 text-sm text-muted">Estas são as 5 {level==="category"?"categorias":"subcategorias"} em que você mais gastou {periodText}.</p></div>
   <div className="flex flex-wrap gap-2">
    <div className="flex rounded-full border border-white/80 bg-white/35 p-1 backdrop-blur-xl">{([{id:"month",label:"Mês atual",short:"Mês"},{id:"last3",label:"3 meses",short:"3 meses"},{id:"last6",label:"6 meses",short:"6 meses"},{id:"year",label:"Ano",short:"Ano"},{id:"average",label:"Média mensal",short:"Média"}] as const).map(option=><button key={option.id} type="button" aria-pressed={period===option.id} onClick={()=>setPeriod(option.id)} className={`whitespace-nowrap rounded-full px-2.5 py-2 text-xs font-semibold transition sm:px-3 ${period===option.id?"bg-white/90 text-ink shadow-sm":"text-subtle hover:bg-white/50"}`}><span className="sm:hidden">{option.short}</span><span className="hidden sm:inline">{option.label}</span></button>)}</div>
    <div className="flex rounded-full border border-white/80 bg-white/35 p-1 backdrop-blur-xl">{([{id:"category",label:"Categorias"},{id:"subcategory",label:"Subcategorias"}] as const).map(option=><button key={option.id} type="button" aria-pressed={level===option.id} onClick={()=>setLevel(option.id)} className={`rounded-full px-3 py-2 text-xs font-semibold transition ${level===option.id?"bg-white/90 text-ink shadow-sm":"text-subtle hover:bg-white/50"}`}>{option.label}</button>)}</div>
   </div>
  </div>
  <div className="mt-6 space-y-4">{ranked.length?ranked.map((item,index)=><div key={item.name}>
   <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0 font-semibold text-muted" title={item.name}><span className="mr-2 text-xs text-subtle">{index+1}.</span>{item.name}</span><div className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="font-semibold tabular-nums text-[#B45360]">{formatCents(item.amount)} <span className="text-xs font-normal text-subtle">{amountSuffix}</span></span><span className="text-xs tabular-nums text-muted">Média mensal: <strong className="text-muted">{formatCents(item.average)}</strong></span></div></div>
   <div className="h-2.5 overflow-hidden rounded-full bg-white/60 shadow-inner"><div className="h-full rounded-full bg-gradient-to-r from-rose-300/85 via-rose-400/80 to-red-400/80 transition-all duration-300" style={{width:`${item.amount/maximum*100}%`}}/></div>
  </div>):<p className="rounded-xl border border-white/70 bg-white/40 p-5 text-sm text-subtle">Nenhuma despesa encontrada neste período.</p>}</div>
  <p className="mt-4 text-xs text-subtle">{period==="last3"||period==="last6"?<>Os últimos {period==="last3"?3:6} meses completos, sem o mês atual. A média mensal divide só pelos meses que têm lançamentos, como no Relatório.</>:<>Média mensal sobre os meses do ano que têm lançamentos ({yearMonthsWithEntries} {yearMonthsWithEntries===1?"mês":"meses"}), como no Relatório.</>} Inclui compras no cartão. Transferências e pagamentos de fatura não entram; de Mainha e Painho, só o que você assumiu.</p>
 </section>;
}
