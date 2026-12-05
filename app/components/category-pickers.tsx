"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type Category } from "../categories-manager";
import { sortCategories } from "../lib/sort-categories";
import { foldText } from "../lib/text";

/** Abre a lista para cima quando falta espaço embaixo e sobra em cima (mesma regra do GlassSelect). */
function opensAbove(element: HTMLElement | null) {
  const bounds = element?.getBoundingClientRect();
  if (!bounds) return false;
  const below = window.innerHeight - bounds.bottom;
  return below < 280 && bounds.top > below;
}

/** Enter num texto que não existe na lista: pergunta se quer criar. */
function askToCreate(kind: "categoria" | "subcategoria", name: string, where?: string) {
  return window.confirm(`A ${kind} "${name}" não existe${where ? ` em "${where}"` : ""}. Quer criar?`);
}

export function GlassCategoryPicker({ categories, categoryId, onPick, onCreate }: { categories: Category[]; categoryId: string; onPick: (categoryId: string) => void; onCreate?: (name: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(0);
  const [above, setAbove] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pickerId = useId();
  const selected = categories.find(item => item.id === categoryId);
  const filtered = sortCategories(categories).filter(item => foldText(item.name).includes(foldText(query)));
  const choose = (id: string) => { onPick(id); setQuery(""); setOpen(false); setFocused(0); };
  useEffect(() => { if (!open) return; setAbove(opensAbove(root.current)); }, [open]);
  useEffect(() => { if (!open) return; const listener = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setQuery(""); } }; document.addEventListener("mousedown", listener); return () => document.removeEventListener("mousedown", listener); }, [open]);
  return <div ref={root} className="relative min-w-0 space-y-1">
    <label htmlFor="glass-category-search" className="block text-xs text-muted">Categoria</label>
    <div className="flex items-center rounded-xl border border-white/85 bg-white/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_5px_18px_rgba(80,110,150,0.07)] backdrop-blur-xl focus-within:ring-2 focus-within:ring-[#A7BBD6]">
      <input id="glass-category-search" role="combobox" aria-expanded={open} aria-controls="glass-category-options" aria-autocomplete="list" value={open ? query : (selected?.name ?? "")} placeholder="Pesquisar categoria..." onFocus={() => {setOpen(true);setQuery("");setFocused(0);}} onChange={event => {setQuery(event.target.value);setOpen(true);setFocused(0);}} onKeyDown={event => {if (event.key === "Escape") {setOpen(false);setQuery("");(event.target as HTMLInputElement).blur();} if (event.key === "ArrowDown") {event.preventDefault();setFocused(index => Math.min(index+1,filtered.length-1));} if (event.key === "ArrowUp") {event.preventDefault();setFocused(index => Math.max(index-1,0));} if (event.key === "Enter" && open && filtered[focused]) {event.preventDefault();choose(filtered[focused].id);(event.target as HTMLInputElement).blur();}
        else if (event.key === "Enter" && open && onCreate && query.trim()) {event.preventDefault();const name = query.trim();setOpen(false);setQuery("");(event.target as HTMLInputElement).blur();if (askToCreate("categoria", name)) onCreate(name);}}} className="min-w-0 w-full bg-transparent px-3 py-2.5 text-sm text-ink outline-none placeholder:text-subtle" />
      <button type="button" aria-label="Mostrar categorias" onClick={() => {setOpen(!open);setQuery("");setFocused(0);}} className="px-3 text-muted">⌄</button>
    </div>
    {open && <div id="glass-category-options" role="listbox" className={`absolute left-0 right-0 z-50 ${above ? "bottom-full mb-2" : "top-full mt-2"} max-h-64 overflow-y-auto rounded-2xl border border-white/90 bg-[#F4F7FC]/95 p-1.5 shadow-[0_16px_45px_rgba(55,75,110,0.22)] backdrop-blur-2xl`}>
      <button type="button" role="option" aria-selected={!categoryId} onClick={() => choose("")} className="w-full rounded-xl px-3 py-2 text-left text-sm text-muted hover:bg-white/85">Não classificada</button>
      {filtered.length === 0 && <p className="px-3 py-3 text-sm text-muted">Nenhuma categoria encontrada.</p>}
      {filtered.map((item,index) => <button key={item.id} type="button" role="option" aria-selected={item.id === categoryId} onMouseEnter={() => setFocused(index)} onClick={() => choose(item.id)} className={`block w-full rounded-xl px-3 py-2 text-left text-sm font-medium text-ink transition-colors ${index === focused ? "bg-white/90 shadow-sm" : "hover:bg-white/65"}`}>{item.name}</button>)}
    </div>}
  </div>;
}

export function GlassSubcategoryPicker({ categories, categoryId, subcategoryId, onPick, onCreate }: { categories: Category[]; categoryId: string; subcategoryId: string; onPick: (categoryId: string, subcategoryId: string) => void; onCreate?: (name: string, categoryId: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(0);
  const [above, setAbove] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pickerId = useId();
  const options = sortCategories(categories).flatMap(category => category.subcategories.map(subcategory => ({ category, subcategory })));
  const selected = options.find(item => item.category.id === categoryId && item.subcategory.id === subcategoryId);
  // Mostra todas as subcategorias (as da categoria escolhida primeiro): escolher qualquer uma já define a categoria.
  const filtered = options.filter(item => !query || foldText(item.subcategory.name + " " + item.category.name).includes(foldText(query)))
    .sort((a, b) => Number(b.category.id === categoryId) - Number(a.category.id === categoryId) || (query || categoryId ? a.subcategory.name.localeCompare(b.subcategory.name, "pt-BR") : 0));
  const choose = (item: typeof options[number]) => { onPick(item.category.id, item.subcategory.id); setQuery(""); setOpen(false); setFocused(0); };
  useEffect(() => { if (!open) return; setAbove(opensAbove(root.current)); }, [open]);
  useEffect(() => { if (!open) return; const listener = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setQuery(""); } }; document.addEventListener("mousedown", listener); return () => document.removeEventListener("mousedown", listener); }, [open]);
  return <div ref={root} className="relative space-y-1">
    <label htmlFor={pickerId + "-search"} className="block text-xs text-muted">Subcategoria</label>
    <div className="flex items-center rounded-xl border border-white/85 bg-white/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_5px_18px_rgba(80,110,150,0.07)] backdrop-blur-xl focus-within:ring-2 focus-within:ring-[#A7BBD6]">
      <input id={pickerId + "-search"} name="moneo-subcategory-lookup" autoComplete="off" autoCorrect="off" spellCheck={false} role="combobox" aria-expanded={open} aria-controls={pickerId + "-options"} aria-autocomplete="list" value={open ? query : (selected?.subcategory.name ?? "")} placeholder="Pesquisar subcategoria..." onFocus={() => {setOpen(true);setQuery("");setFocused(0);}} onChange={event => {setQuery(event.target.value);setOpen(true);setFocused(0);}} onKeyDown={event => {if (event.key === "Escape") {setOpen(false);setQuery("");(event.target as HTMLInputElement).blur();} if (event.key === "ArrowDown") {event.preventDefault();setFocused(index => Math.min(index+1,filtered.length-1));} if (event.key === "ArrowUp") {event.preventDefault();setFocused(index => Math.max(index-1,0));} if (event.key === "Enter" && open && filtered[focused]) {event.preventDefault();choose(filtered[focused]);(event.target as HTMLInputElement).blur();}
        else if (event.key === "Enter" && open && onCreate && query.trim()) {event.preventDefault();const name = query.trim();setOpen(false);setQuery("");(event.target as HTMLInputElement).blur();const category = categories.find(item => item.id === categoryId);if (!category) {window.alert("Escolha a categoria antes de criar a subcategoria \"" + name + "\".");return;}if (askToCreate("subcategoria", name, category.name)) onCreate(name, category.id);}}} className="min-w-0 w-full bg-transparent px-3 py-2.5 text-sm text-ink outline-none placeholder:text-subtle" />
      <button type="button" aria-label="Mostrar subcategorias" onClick={() => {setOpen(!open);setQuery("");setFocused(0);}} className="px-3 text-muted">⌄</button>
    </div>
    {open && <div id={pickerId + "-options"} role="listbox" className={`absolute left-0 right-0 z-50 ${above ? "bottom-full mb-2" : "top-full mt-2"} max-h-64 overflow-y-auto rounded-2xl border border-white/90 bg-[#F4F7FC]/95 p-1.5 shadow-[0_16px_45px_rgba(55,75,110,0.22)] backdrop-blur-2xl`}>
      {filtered.length === 0 && <p className="px-3 py-3 text-sm text-muted">Nenhuma subcategoria encontrada.</p>}
      {filtered.map((item,index) => <button key={item.category.id + ":" + item.subcategory.id} type="button" role="option" aria-selected={selected?.category.id === item.category.id && selected?.subcategory.id === item.subcategory.id} onMouseEnter={() => setFocused(index)} onClick={() => choose(item)} className={`flex w-full flex-col rounded-xl px-3 py-2 text-left transition-colors ${index === focused ? "bg-white/90 shadow-sm" : "hover:bg-white/65"}`}><span className="text-sm font-medium text-ink">{item.subcategory.name}</span><span className="text-xs text-subtle">{item.category.name}</span></button>)}
      {onCreate && categoryId && query.trim() && !categories.find(category => category.id === categoryId)?.subcategories.some(item => foldText(item.name) === foldText(query.trim())) && <button type="button" className="mt-1 w-full rounded-xl bg-sky-50/90 px-3 py-3 text-left text-sm font-semibold text-ink hover:bg-sky-100" onClick={() => {onCreate(query.trim(), categoryId);setQuery("");setOpen(false);setFocused(0);}}>＋ Cadastrar subcategoria “{query.trim()}”</button>}
    </div>}
  </div>;
}
