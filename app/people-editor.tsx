"use client";

import { formatCents } from "./lib/money";
import { personKey } from "./lib/receivables";

/** Uma linha de "A receber de": nome e valor digitado (vazio = parte igual do que sobra). */
export type PersonDraft = { name: string; amount: string };

/** Valor digitado: vazio = undefined; texto inválido = NaN. */
export function parseAmount(text: string): number | undefined {
  const raw = text.trim().replace(/\s|R\$/gi, "");
  if (!raw) return undefined;
  const cents = Math.round(Number(raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw) * 100);
  return Number.isFinite(cents) && cents > 0 ? cents : NaN;
}
export const amountText = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const named = (people: PersonDraft[]) => people.filter((p) => p.name.trim());

/** Prévia de quanto cada pessoa devolve: o valor digitado, ou o que sobra dividido igualmente. */
function previewShares(people: PersonDraft[], totalCents: number): number[] {
  const parsed = people.map((p) => parseAmount(p.amount));
  const fixed = parsed.reduce<number>((n, c) => n + (c && !Number.isNaN(c) ? c : 0), 0);
  const open = parsed.filter((c) => c === undefined || Number.isNaN(c)).length;
  const each = open ? Math.max(0, totalCents - fixed) / open : 0;
  return parsed.map((c) => (c && !Number.isNaN(c) ? c : Math.round(each)));
}

/** Erro nos valores, ou null. */
export function peopleError(people: PersonDraft[], totalCents: number): string | null {
  const list = named(people);
  if (list.some((p) => Number.isNaN(parseAmount(p.amount)))) return "Valor inválido em “A receber de”.";
  const fixed = list.reduce((n, p) => n + (parseAmount(p.amount) ?? 0), 0);
  if (fixed > totalCents) return "Os valores somam " + formatCents(fixed) + ", mais que o gasto (" + formatCents(totalCents) + ").";
  if (list.some((p) => parseAmount(p.amount) === undefined) && list.some((p) => parseAmount(p.amount) !== undefined) && fixed >= totalCents) return "Não sobra nada para quem ficou sem valor.";
  return null;
}
/** Chave para saber se a lista mudou. */
export const peopleKey = (people: PersonDraft[]) => JSON.stringify(named(people).map((p) => [personKey(p.name), parseAmount(p.amount) ?? null]));
/** Lista pronta para gravar (planShares). */
export const peopleToShares = (people: PersonDraft[]) => named(people).map((p) => ({ person: p.name.trim().replace(/\s+/g, " "), cents: parseAmount(p.amount) }));

/** "A receber de": uma linha por pessoa, com valor opcional. */
export default function PeopleEditor({ people, onChange, totalCents, installments = 1 }: { people: PersonDraft[]; onChange: (people: PersonDraft[]) => void; totalCents: number; installments?: number }) {
  const preview = previewShares(named(people), totalCents);
  const count = named(people).length;
  const error = peopleError(people, totalCents);
  const setPerson = (index: number, patch: Partial<PersonDraft>) => onChange(people.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  let shown = 0;
  return (
    <div className="space-y-2" role="group" aria-label="A receber de">
      <p className="text-xs text-muted">A receber de <span className="text-subtle">(opcional: quem vai te devolver)</span></p>
      {people.map((person, index) => {
        const slot = person.name.trim() ? preview[shown++] : undefined;
        return (
          <div key={index} className="flex items-center gap-2">
            <input list="moneo-pessoas" aria-label={"Pessoa " + (index + 1)} value={person.name} onChange={(event) => setPerson(index, { name: event.target.value })} placeholder="Nome"
              className="min-w-0 flex-[2] rounded-xl border border-line bg-white px-3 py-2.5 text-sm" />
            <input aria-label={"Valor de " + (person.name.trim() || "pessoa " + (index + 1))} value={person.amount} disabled={!person.name.trim()} onChange={(event) => setPerson(index, { amount: event.target.value })} inputMode="decimal"
              placeholder={slot !== undefined ? formatCents(slot) : "Valor"} className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2.5 text-sm disabled:opacity-50" />
            <button type="button" aria-label={"Tirar " + (person.name.trim() || "pessoa")} onClick={() => onChange(people.filter((_, i) => i !== index))}
              className="shrink-0 rounded-full px-2 py-1 text-base leading-none text-subtle hover:text-ink">×</button>
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...people, { name: "", amount: "" }])} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted hover:text-ink">
        {people.length ? "+ outra pessoa" : "+ alguém vai te devolver"}
      </button>
      {count > 0 && <p className="text-[11px] text-subtle">{count > 1 ? "Sem valor, a pessoa fica com o que sobra, dividido igualmente." : "Sem valor, a pessoa devolve tudo."}{installments > 1 ? ` Compra parcelada: vale para as ${installments} parcelas lançadas (${formatCents(totalCents)}); um recebimento vinculado a qualquer parcela abate o total.` : ""}</p>}
      {error && <p className="text-xs font-medium text-amber-800">{error}</p>}
    </div>
  );
}
