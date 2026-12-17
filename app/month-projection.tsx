"use client";

import { useState } from "react";
import { formatCents } from "./lib/money";
import { normalizeKey } from "./lib/text";
import type { Projection, ProjectionSettings } from "./lib/projection";

const monthName = (month: string, style: "long" | "short" = "long") => new Date(month + "-01T12:00:00Z").toLocaleDateString("pt-BR", { month: style, timeZone: "UTC" }).replace(".", "");

/**
 * Projeção do mês, na Visão geral: renda esperada (média de 3 meses), despesas fixas esperadas (média de 3 meses das
 * subcategorias marcadas), cartão (faturas que vencem no mês menos o que é de outras pessoas) e o saldo esperado.
 */
export default function MonthProjection({ projection, onChange, onOpenCards }: {
  projection: Projection; onChange: (next: ProjectionSettings | null) => void; onOpenCards: () => void;
}) {
  const [open, setOpen] = useState<"" | "renda" | "fixas" | "cartao">("");
  const { income, fixed, card, balanceCents, months } = projection;
  const period = monthName(months[0], "short") + " a " + monthName(months[2], "short");
  const chosen = new Set(fixed.items.map((i) => normalizeKey(i.label)));
  const toggle = (label: string) => {
    const next = new Set(fixed.items.map((i) => i.label));
    if (chosen.has(normalizeKey(label))) next.delete(label); else next.add(label);
    onChange({ fixed: Array.from(next) });
  };
  const row = (key: "renda" | "fixas" | "cartao", label: string, detail: string, cents: number, sign: "+" | "−") => (
    <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? "" : key)} className="flex w-full items-center justify-between gap-3 rounded-[12px] px-1 py-2 text-left hover:bg-white/60">
      <span className="min-w-0"><span className="block text-sm font-medium text-ink">{label}</span><span className="block text-xs text-subtle">{detail}</span></span>
      <span className={`flex shrink-0 items-center gap-2 text-base font-semibold tabular-nums ${sign === "+" ? "text-income" : "text-expense"}`}>{sign} {formatCents(cents)}<span aria-hidden className="text-xs text-subtle">{open === key ? "▴" : "▾"}</span></span>
    </button>
  );
  const box = "mt-1 mb-2 rounded-[14px] border border-line/70 bg-white/70 p-3 text-xs";
  return (
    <section className="surface p-5" aria-label="Projeção do mês">
      <p className="text-sm font-medium text-muted">Projeção do mês</p>
      <p className="text-base font-semibold text-ink">{monthName(projection.month).replace(/^./, (c) => c.toUpperCase())}</p>
      <div className="mt-3 divide-y divide-line/60">
        <div>
          {row("renda", "Renda esperada", "Média das receitas de " + period, income.averageCents, "+")}
          {open === "renda" && (
            <div className={box}>
              <ul className="space-y-1 tabular-nums">{months.map((m, i) => <li key={m} className="flex justify-between"><span className="text-muted">{monthName(m)}</span><span className="text-ink">{formatCents(income.byMonth[i])}</span></li>)}</ul>
              <p className="mt-2 text-subtle">Mesma regra do Relatório: devoluções de gastos não contam como renda.</p>
            </div>
          )}
        </div>
        <div>
          {row("fixas", "Despesas fixas esperadas", (fixed.items.length === 1 ? "1 despesa" : fixed.items.length + " despesas") + ", média de " + period + (fixed.automatic ? " · sugestão automática" : ""), fixed.averageCents, "−")}
          {open === "fixas" && (
            <div className={box}>
              <p className="text-muted">Marque o que é fixo. Entram só as despesas pagas pelas contas; o que é do cartão já está na fatura.{fixed.automatic ? " Por enquanto, estão marcadas as que apareceram nos 3 meses." : ""}</p>
              {fixed.candidates.length === 0 && <p className="mt-2 text-subtle">Nenhuma despesa nas contas de {period}.</p>}
              <ul className="mt-2 max-h-72 space-y-0.5 overflow-y-auto">
                {fixed.candidates.map((c) => (
                  <li key={c.label}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-[10px] px-1 py-1 hover:bg-white">
                      <input type="checkbox" checked={chosen.has(normalizeKey(c.label))} onChange={() => toggle(c.label)} className="h-4 w-4 shrink-0 accent-[var(--color-ink,#111)]" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-ink">{c.label}</span><span className="block text-subtle tabular-nums">{c.byMonth.map((v) => formatCents(v)).join(" · ")}</span></span>
                      <span className="shrink-0 font-semibold tabular-nums text-ink">{formatCents(c.averageCents)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {!fixed.automatic && <button type="button" onClick={() => onChange(null)} className="mt-2 text-subtle hover:text-ink">Voltar para a sugestão automática</button>}
            </div>
          )}
        </div>
        <div>
          {row("cartao", "Cartão", card.invoiceCents ? "Faturas de " + monthName(projection.month) + (card.othersCents ? " sem " + formatCents(card.othersCents) + " de outras pessoas" : "") : "Nenhuma fatura vence neste mês", card.netCents, "−")}
          {open === "cartao" && (
            <div className={box}>
              {card.cards.length === 0 && <p className="text-subtle">Nenhum lançamento de cartão com fatura em {monthName(projection.month)}.</p>}
              <ul className="space-y-1 tabular-nums">
                {card.cards.map((c) => (
                  <li key={c.card} className="flex justify-between gap-3"><span className="min-w-0 truncate text-muted">{c.card}</span>
                    <span className="shrink-0 text-ink">{formatCents(c.invoiceCents)}{c.othersCents ? <span className="text-subtle"> − {formatCents(c.othersCents)}</span> : null}</span></li>
                ))}
              </ul>
              <p className="mt-2 text-subtle">“De outras pessoas” são as compras com “A receber de” (menos o que você decidiu não cobrar) e as das categorias Mainha e Painho. Faturas ainda abertas vão crescer até o fechamento.</p>
              <button type="button" onClick={onOpenCards} className="mt-2 text-subtle hover:text-ink">Ver faturas em Cartões ›</button>
            </div>
          )}
        </div>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line/70 pt-3">
        <span className="text-sm font-semibold text-ink">Saldo esperado</span>
        <span className={`text-xl font-bold tracking-tight tabular-nums ${balanceCents < 0 ? "text-expense" : "text-ink"}`}>{formatCents(balanceCents)}</span>
      </div>
    </section>
  );
}
