"use client";

import { useState } from "react";
import type { CardEntry } from "./cards-manager";
import { CARD_COLORS, swatchStyle, newCard, type CardColor, type CreditCard } from "./lib/cards";

type Draft = { name: string; bank: string; dueDay: string; closingDay: string; color: CardColor };
const toDraft = (card: CreditCard): Draft => ({ name: card.name, bank: card.bank, dueDay: String(card.dueDay), closingDay: card.closingDay ? String(card.closingDay) : "", color: card.color });
const emptyDraft: Draft = { name: "", bank: "", dueDay: "10", closingDay: "", color: "cinza" };

const input = "mt-1 block w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm";

/** Cadastro de cartões: incluir, renomear, mudar vencimento e cor, excluir quando não há lançamentos. */
export default function CardRegistry({ cards, entries, onChange, onClose }: {
  cards: CreditCard[];
  entries: CardEntry[];
  onChange: (cards: CreditCard[], entries?: CardEntry[]) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const count = (name: string) => entries.filter((entry) => entry.card === name).length;

  function start(name: string | null) {
    setError(""); setNotice("");
    setEditing(name);
    setDraft(name === null || name === "" ? emptyDraft : toDraft(cards.find((card) => card.name === name)!));
  }

  function save() {
    setError("");
    const name = draft.name.trim().replace(/\s+/g, " ");
    const day = Number(draft.dueDay);
    if (!name) { setError("Dê um nome ao cartão, como \"Itaú Crédito\"."); return; }
    if (!Number.isInteger(day) || day < 1 || day > 31) { setError("O vencimento é um dia entre 1 e 31."); return; }
    const closing = draft.closingDay.trim() ? Number(draft.closingDay) : undefined;
    if (closing !== undefined && (!Number.isInteger(closing) || closing < 1 || closing > 31)) { setError("O fechamento é um dia entre 1 e 31, ou deixe em branco."); return; }
    if (closing === day) { setError("O fechamento e o vencimento não podem cair no mesmo dia."); return; }
    const original = editing ? cards.find((card) => card.name === editing) : undefined;
    if (cards.some((card) => card !== original && card.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) { setError("Já existe um cartão com esse nome."); return; }
    const card = newCard(name, draft.bank, day, draft.color, closing);
    if (original) {
      const renamed = original.name !== card.name;
      const nextEntries = renamed ? entries.map((entry) => entry.card === original.name ? { ...entry, card: card.name } : entry) : undefined;
      onChange(cards.map((item) => item === original ? card : item), nextEntries);
      const moved = count(original.name);
      setNotice(renamed ? (moved ? `Cartão renomeado. ${moved === 1 ? "1 lançamento passou" : moved + " lançamentos passaram"} para "${card.name}".` : "Cartão renomeado.") : "Cartão atualizado.");
    } else {
      onChange([...cards, card]);
      setNotice(`Cartão "${card.name}" cadastrado. Na Central de Importações ele já aparece como destino das faturas.`);
    }
    setEditing(null);
  }

  function remove(card: CreditCard) {
    setNotice(""); setError("");
    if (count(card.name)) return;
    if (!window.confirm(`Excluir o cartão "${card.name}"? Ele não tem lançamentos.`)) return;
    onChange(cards.filter((item) => item !== card));
    if (editing === card.name) setEditing(null);
    setNotice("Cartão excluído.");
  }

  const form = <div className="mt-3 rounded-2xl border border-white/90 bg-white/70 p-4 backdrop-blur-xl">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-xs font-medium text-muted sm:col-span-1">Nome<input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Ex.: Itaú Crédito" className={input} /></label>
      <label className="text-xs font-medium text-muted">Banco<input value={draft.bank} onChange={(e) => setDraft({ ...draft, bank: e.target.value })} placeholder="Ex.: Itaú" className={input} /></label>
      <label className="text-xs font-medium text-muted">Dia do vencimento<input type="number" inputMode="numeric" min={1} max={31} value={draft.dueDay} onChange={(e) => setDraft({ ...draft, dueDay: e.target.value })} className={input} /></label>
      <label className="text-xs font-medium text-muted">Dia do fechamento <span className="font-normal text-subtle">(opcional)</span><input type="number" inputMode="numeric" min={1} max={31} value={draft.closingDay} onChange={(e) => setDraft({ ...draft, closingDay: e.target.value })} placeholder="Ex.: 1" className={input} /></label>
    </div>
    <p className="mt-2 text-xs text-subtle">O fechamento aparece na fatura do banco (às vezes como “melhor dia de compra”). Com ele, o MONEO sugere a fatura certa das compras lançadas à mão: a partir desse dia, a compra vai para a fatura seguinte.</p>
    <div className="mt-3">
      <p className="text-xs font-medium text-muted">Cor</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Cor do cartão">
        {(Object.keys(CARD_COLORS) as CardColor[]).map((color) => <button key={color} type="button" role="radio" aria-checked={draft.color === color} aria-label={CARD_COLORS[color].label} title={CARD_COLORS[color].label} onClick={() => setDraft({ ...draft, color })}
          className={`h-8 w-11 rounded-[7px] transition ${draft.color === color ? "ring-2 ring-[#A7BBD6] ring-offset-2" : "opacity-80 hover:opacity-100"}`} style={swatchStyle(color)} />)}
      </div>
    </div>
    <p className="mt-3 text-[11px] text-subtle">O banco ajuda a Central de Importações a reconhecer a fatura. O vencimento é a data em que o MONEO coloca as compras lançadas à mão.</p>
    {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={save} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90">{editing ? "Salvar" : "Cadastrar cartão"}</button>
      <button type="button" onClick={() => { setEditing(null); setError(""); }} className="rounded-full border border-line bg-white/80 px-5 py-2.5 text-sm font-medium text-muted">Cancelar</button>
    </div>
  </div>;

  return <section className="surface p-6">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1"><h3 className="text-lg font-semibold text-ink">Cadastro de cartões</h3><p className="mt-1 text-sm text-subtle">Inclua os cartões que você usa. Mudar o nome muda também os lançamentos dele.</p></div>
      <button type="button" onClick={onClose} className="shrink-0 rounded-full border border-white/90 bg-white/70 px-4 py-2 text-sm font-medium text-muted backdrop-blur-xl hover:bg-white">Fechar</button>
    </div>
    {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50/90 p-3 text-sm text-emerald-700">{notice}</p>}
    <ul className="mt-4 space-y-2">
      {cards.map((card) => {
        const used = count(card.name);
        return <li key={card.name}>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/90 bg-white/65 px-4 py-3 backdrop-blur-xl">
            <span aria-hidden="true" className="h-6 w-9 shrink-0 rounded-[6px]" style={swatchStyle(card.color)} />
            <span className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-auto"><span className="block font-semibold text-ink">{card.name}</span><span className="block text-xs text-subtle">{card.bank} · {card.closingDay ? "fecha dia " + String(card.closingDay).padStart(2, "0") + ", " : ""}vence dia {String(card.dueDay).padStart(2, "0")} · {used} {used === 1 ? "lançamento" : "lançamentos"}</span></span>
            <span className="flex w-full justify-end gap-2 sm:w-auto"><button type="button" onClick={() => start(card.name)} className="rounded-full border border-line bg-white/80 px-3.5 py-1.5 text-xs font-medium text-muted">Editar</button>
            <button type="button" onClick={() => remove(card)} disabled={used > 0} title={used ? "Só dá para excluir um cartão sem lançamentos" : undefined} className="rounded-full border border-rose-200/70 bg-rose-50/70 px-3.5 py-1.5 text-xs font-medium text-rose-700 disabled:opacity-40">Excluir</button></span>
          </div>
          {editing === card.name && form}
        </li>;
      })}
    </ul>
    {editing === "" ? form : <button type="button" onClick={() => start("")} className="mt-4 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(36,56,87,0.22)] hover:bg-primary/90">+ Novo cartão</button>}
    {cards.some((card) => count(card.name) > 0) && <p className="mt-3 text-[11px] text-subtle">Cartão com lançamentos não pode ser excluído. Se ele deixou de ser usado, mantenha para o histórico.</p>}
  </section>;
}
