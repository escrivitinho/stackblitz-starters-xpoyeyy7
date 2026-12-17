"use client";
import {useMemo,useState} from "react";
import type {Category} from "./categories-manager";
import { sortCategories } from "./lib/sort-categories";
import { normalizeKey } from "./lib/text";
/** minDay/maxDay (opcionais): a regra só vale para lançamentos cujo dia do mês esteja no intervalo. */
export type DescriptionRule={id:string;term:string;categoryId:string;subcategoryId:string;minDay?:number;maxDay?:number};
const dayOf=(date?:string)=>date&&/^\d{4}-\d{2}-\d{2}/.test(date)?Number(date.slice(8,10)):undefined;
const hasDayRange=(r:DescriptionRule)=>r.minDay!==undefined||r.maxDay!==undefined;
export const dayRangeLabel=(r:DescriptionRule)=>hasDayRange(r)?" (dias "+(r.minDay??1)+" a "+(r.maxDay??31)+")":"";
export const normalizeRuleText=normalizeKey;
export function matchDescriptionRule(description:string,rules:DescriptionRule[],categories:Category[],date?:string){
 const text=normalizeRuleText(description);
 const day=dayOf(date);
 const fitsDay=(r:DescriptionRule)=>!hasDayRange(r)||(day!==undefined&&day>=(r.minDay??1)&&day<=(r.maxDay??31));
 // Termo mais longo vence; com o mesmo termo, a regra com intervalo de dias vence a geral.
 return [...rules].filter(r=>r.term.trim()&&text.includes(normalizeRuleText(r.term))&&fitsDay(r)&&categories.some(c=>c.id===r.categoryId&&c.subcategories.some(s=>s.id===r.subcategoryId))).sort((a,b)=>b.term.length-a.term.length||Number(hasDayRange(b))-Number(hasDayRange(a)))[0];
}
export function classifyCardByDescription<T extends {description:string;date?:string;amountCents:number;kind?:"purchase"|"credit"|"payment";categoryId?:string;subcategoryId?:string}>(entry:T,rules:DescriptionRule[],categories:Category[]):T{
 if(entry.amountCents<=0 || (entry.kind && entry.kind!=="purchase"))return entry;
 const rule=matchDescriptionRule(entry.description,rules,categories,entry.date);
 const category=categories.find(c=>c.id===rule?.categoryId && c.type==="expense");
 if(!category || !category.subcategories.some(sub=>sub.id===rule?.subcategoryId))return entry;
 return {...entry,categoryId:rule!.categoryId,subcategoryId:rule!.subcategoryId};
}
type BulkRow={line:number;term:string;category:string;subcategory:string;categoryId?:string;subcategoryId?:string;issue?:string};
function parseBulk(text:string):Array<{line:number;term:string;category:string;subcategory:string}> {
 return text.split(/\r?\n/).flatMap((raw,index)=>{
  const line=raw.trim();
  if(!line || /^\|?\s*:?-{3,}/.test(line))return [];
  let parts:string[];
  if(line.startsWith("|"))parts=line.replace(/^\|/,"").replace(/\|$/,"").split("|").map(x=>x.trim().replace(/^\*\*(.*)\*\*$/,"$1"));
  else if(line.includes("\t"))parts=line.split("\t").map(x=>x.trim());
  else if(line.includes(";"))parts=line.split(";").map(x=>x.trim());
  else return [{line:index+1,term:line,category:"",subcategory:""}];
  if(normalizeRuleText(parts[0]||"").replace(/[_\s]/g,"")==="palavrachave")return [];
  return [{line:index+1,term:parts[0]||"",category:parts[1]||"",subcategory:parts[2]||""}];
 });
}
export default function DescriptionRules({rules,onChange,categories:savedCategories,onReclassify}:{rules:DescriptionRule[];onChange:(rules:DescriptionRule[])=>void;categories:Category[];onReclassify:()=>void}){
 const categories=sortCategories(savedCategories);
 const [editingId,setEditingId]=useState<string|null>(null);
 const [editCategoryId,setEditCategoryId]=useState("");
 const [editSubcategoryId,setEditSubcategoryId]=useState("");
 const [term,setTerm]=useState("");
 const [categoryId,setCategoryId]=useState("");
 const [subcategoryId,setSubcategoryId]=useState("");
 const [minDay,setMinDay]=useState("");
 const [maxDay,setMaxDay]=useState("");
 const [error,setError]=useState("");
 const [bulkText,setBulkText]=useState("");
 const [bulkMessage,setBulkMessage]=useState("");
 const bulkRows=useMemo(()=>{
  const parsed=parseBulk(bulkText);
  const grouped=new Map<string,Set<string>>();
  for(const row of parsed){
   const key=normalizeRuleText(row.term);
   if(!key)continue;
   if(!grouped.has(key))grouped.set(key,new Set());
   grouped.get(key)!.add(normalizeRuleText(row.category)+"|"+normalizeRuleText(row.subcategory));
  }
  const seen=new Set<string>();
  return parsed.map(row=>{
   const key=normalizeRuleText(row.term);
   // Há categorias com o mesmo nome em tipos diferentes ("Outros" de receita e de despesa): vale a que tem a subcategoria.
   const sameName=categories.filter(c=>normalizeRuleText(c.name)===normalizeRuleText(row.category));
   const subOf=(c:Category)=>c.subcategories.find(x=>normalizeRuleText(x.name)===normalizeRuleText(row.subcategory));
   const withSub=sameName.filter(c=>subOf(c));
   const cat=withSub.length===1?withSub[0]:withSub.length>1?undefined:sameName[0];
   const sub=cat?subOf(cat):undefined;
   let issue="";
   if(!row.term||!row.category)issue="Descrição ou categoria ausente";
   else if((grouped.get(key)?.size||0)>1)issue="Classificações conflitantes para a mesma descrição";
   else if(seen.has(key))issue="Descrição repetida na lista";
   else if(rules.some(r=>normalizeRuleText(r.term)===key))issue="Regra já cadastrada";
   else if(withSub.length>1)issue="Categoria e subcategoria existem em mais de um tipo; cadastre esta regra pelo formulário";
   else if(!cat)issue="Categoria não encontrada";
   else if(!row.subcategory)issue="Subcategoria não informada";
   else if(!sub)issue="Subcategoria não encontrada nesta categoria";
   seen.add(key);
   return {...row,categoryId:cat?.id,subcategoryId:sub?.id,issue};
  });
 },[bulkText,categories,rules]);
 const validBulk=bulkRows.filter(r=>!r.issue);
 function importBulk(){
  if(!validBulk.length)return;
  onChange([...rules,...validBulk.map((r,i)=>({id:"rule-bulk-"+Date.now()+"-"+i,term:r.term,categoryId:r.categoryId!,subcategoryId:r.subcategoryId!}))]);
  setBulkText("");
  setBulkMessage(validBulk.length+" regras adicionadas. Aguarde a confirmação 'Salvo no Supabase' antes de sair.");
 }

 const category=categories.find(c=>c.id===categoryId);
 function add(){
  const clean=term.trim();
  if(!clean||!categoryId||!subcategoryId){setError("Informe a descrição, a categoria e a subcategoria.");return;}
  const parseDay=(v:string)=>v.trim()?Number(v):undefined;
  const from=parseDay(minDay),to=parseDay(maxDay);
  if([from,to].some(d=>d!==undefined&&(!Number.isInteger(d)||d<1||d>31))||(from!==undefined&&to!==undefined&&from>to)){setError("Os dias precisam estar entre 1 e 31, com o início antes do fim.");return;}
  const ranged=from!==undefined||to!==undefined;
  const sameTerm=rules.filter(r=>normalizeRuleText(r.term)===normalizeRuleText(clean));
  if(sameTerm.some(r=>!ranged&&!hasDayRange(r))||sameTerm.some(r=>ranged&&hasDayRange(r)&&(r.minDay??1)<=(to??31)&&(from??1)<=(r.maxDay??31))){setError("Essa descrição já possui uma regra para esses dias.");return;}
  onChange([...rules,{id:"rule-"+Date.now(),term:clean,categoryId,subcategoryId,...(from!==undefined?{minDay:from}:{}),...(to!==undefined?{maxDay:to}:{})}]);
  setTerm("");setMinDay("");setMaxDay("");setError("");
 }
 return <div className="space-y-5">
  <div className="surface p-5">
   <h3 className="text-lg font-semibold text-ink">Importar regras em lote</h3>
   <p className="mt-1 text-sm text-muted">Cole três colunas: Palavra_Chave, Categoria e Subcategoria. Aceita tabela Markdown, texto separado por tabulação (Excel/Sheets) ou ponto e vírgula. A importação não cria categorias novas.</p>
   <textarea value={bulkText} onChange={e=>{setBulkText(e.target.value);setBulkMessage("");}} rows={7} placeholder={"Palavra_Chave\\tCategoria\\tSubcategoria\\nNetflix\\tAssinaturas\\tStreaming"} className="mt-4 w-full rounded-xl border border-line bg-white/90 p-3 font-mono text-xs outline-none" />
   {bulkRows.length>0&&<div className="mt-3 space-y-2">
    <p className="text-sm font-semibold text-ink">{validBulk.length} prontas para importar · {bulkRows.length-validBulk.length} precisam de revisão</p>
    <div className="max-h-64 overflow-auto rounded-xl border border-line bg-white/70">
     <table className="w-full text-left text-xs"><thead><tr className="border-b"><th className="p-2">Linha</th><th className="p-2">Descrição</th><th className="p-2">Categoria / Subcategoria</th><th className="p-2">Resultado</th></tr></thead><tbody>
     {bulkRows.map((row,i)=><tr key={i} className="border-b border-slate-100"><td className="p-2">{row.line}</td><td className="p-2">{row.term}</td><td className="p-2">{row.category} / {row.subcategory||"—"}</td><td className={"p-2 "+(row.issue?"text-amber-700":"text-emerald-700")}>{row.issue||"Pronta"}</td></tr>)}
     </tbody></table>
    </div>
   </div>}
   <button type="button" disabled={!validBulk.length} onClick={importBulk} className="mt-4 rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white disabled:opacity-40">Cadastrar {validBulk.length} regras válidas</button>
   {bulkMessage&&<p role="status" className="mt-3 text-sm text-emerald-700">{bulkMessage}</p>}
   <p className="mt-2 text-xs text-muted">Linhas conflitantes, repetidas ou sem correspondência são ignoradas e exibidas na prévia. Ajuste os nomes ou cadastre a subcategoria antes de importar.</p>
  </div>
  <div className="surface p-5">
   <h3 className="text-lg font-semibold text-ink">Classificação automática por descrição</h3>
   <p className="mt-1 text-sm text-muted">Cadastre uma palavra ou expressão que apareça na descrição. Ao digitá-la em um novo lançamento, a categoria e a subcategoria serão preenchidas automaticamente.</p>
   <div className="mt-5 grid gap-3 md:grid-cols-3">
    <label className="space-y-1 text-sm text-muted">Descrição contém<input value={term} onChange={e=>setTerm(e.target.value)} placeholder="Ex.: Netflix" className="w-full rounded-xl border border-line bg-white/80 p-3 outline-none"/></label>
    <label className="space-y-1 text-sm text-muted">Categoria<select value={categoryId} onChange={e=>{setCategoryId(e.target.value);setSubcategoryId("");}} className="w-full rounded-xl border border-line bg-white/80 p-3"><option value="">Selecione</option>{categories.filter(c=>c.type!=="transfer").map(c=><option key={c.id} value={c.id}>{c.name} ({c.type==="income"?"Receita":"Despesa"})</option>)}</select></label>
    <label className="space-y-1 text-sm text-muted">Subcategoria<select value={subcategoryId} onChange={e=>setSubcategoryId(e.target.value)} className="w-full rounded-xl border border-line bg-white/80 p-3"><option value="">Selecione</option>{category?.subcategories.map(sub=><option key={sub.id} value={sub.id}>{sub.name}</option>)}</select></label>
   </div>
   <div className="mt-3 flex flex-wrap items-end gap-3 text-sm text-muted"><span className="pb-2">Só entre os dias (opcional):</span><label className="space-y-1">de<input inputMode="numeric" value={minDay} onChange={e=>setMinDay(e.target.value)} placeholder="1" className="ml-2 w-16 rounded-lg border border-line bg-white/80 p-2"/></label><label className="space-y-1">até<input inputMode="numeric" value={maxDay} onChange={e=>setMaxDay(e.target.value)} placeholder="31" className="ml-2 w-16 rounded-lg border border-line bg-white/80 p-2"/></label><span className="pb-2 text-xs text-subtle">Útil quando a mesma descrição aparece duas vezes no mês para destinos diferentes.</span></div>
   {error&&<p className="mt-3 text-sm text-rose-700">{error}</p>}
   <button type="button" onClick={add} className="mt-4 rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-5 py-3 text-sm font-semibold text-white">+ Cadastrar regra</button>
  </div>
  <div className="surface p-5">
   <h4 className="font-semibold text-ink">Regras cadastradas ({rules.length})</h4>
   <div className="mt-3 rounded-xl border border-line bg-white/70 p-3">
     <p className="text-sm text-muted">Depois de editar as regras, você pode aplicá-las novamente aos lançamentos importados. A operação não altera valores, contas nem transferências internas.</p>
     <button type="button" onClick={onReclassify} className="mt-2 rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-4 py-2 text-sm font-semibold text-white">Reclassificar lançamentos com as regras atuais</button>
   </div>
   <div className="mt-3 space-y-2">{rules.length?rules.map(rule=>{const cat=categories.find(c=>c.id===rule.categoryId);const sub=cat?.subcategories.find(x=>x.id===rule.subcategoryId);return <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/80 bg-white/60 p-3 text-sm"><div className="min-w-0 flex-1"><strong className="text-ink">{rule.term}</strong>{hasDayRange(rule)&&<span className="ml-1 text-xs text-muted">{dayRangeLabel(rule)}</span>}<span className="ml-2 text-muted">→ {cat?.name||"Categoria removida"} / {sub?.name||"Subcategoria removida"}</span>
     {editingId===rule.id&&<div className="mt-3 grid gap-2 sm:grid-cols-2">
       <label className="text-xs text-muted">Categoria<select value={editCategoryId} onChange={e=>{setEditCategoryId(e.target.value);setEditSubcategoryId("");}} className="mt-1 w-full rounded-lg border border-line bg-white p-2"><option value="">Selecione</option>{categories.filter(c=>c.type!=="transfer").map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
       <label className="text-xs text-muted">Subcategoria<select value={editSubcategoryId} onChange={e=>setEditSubcategoryId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-white p-2"><option value="">Selecione</option>{categories.find(c=>c.id===editCategoryId)?.subcategories.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
       <div className="flex gap-2 sm:col-span-2"><button type="button" disabled={!editCategoryId||!editSubcategoryId} onClick={()=>{onChange(rules.map(x=>x.id===rule.id?{...x,categoryId:editCategoryId,subcategoryId:editSubcategoryId}:x));setEditingId(null);}} className="rounded-full bg-primary shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90 px-3 py-2 text-white disabled:opacity-40">Salvar alteração</button><button type="button" onClick={()=>setEditingId(null)} className="rounded-full border px-3 py-2">Cancelar</button></div>
     </div>}
   </div><div className="flex gap-2"><button type="button" onClick={()=>{setEditingId(rule.id);setEditCategoryId(rule.categoryId);setEditSubcategoryId(rule.subcategoryId);}} className="rounded-full px-3 py-2 text-ink hover:bg-slate-100">Editar</button><button type="button" onClick={()=>onChange(rules.filter(x=>x.id!==rule.id))} className="rounded-full px-3 py-2 text-rose-700 hover:bg-rose-50">Excluir</button></div></div>}):<p className="text-sm text-muted">Nenhuma regra cadastrada ainda.</p>}</div>
  </div>
 </div>;
}
