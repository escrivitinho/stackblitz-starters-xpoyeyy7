"use client";
import { useState } from "react";

/** Mês no formato AAAA-MM exibido como MM/AAAA. */
export const formatMonth = (value: string) => (/^\d{4}-\d{2}$/.test(value) ? value.slice(5) + "/" + value.slice(0, 4) : "");

/**
 * Campo de mês digitado como MM/AAAA (a barra entra sozinha).
 * Entrega AAAA-MM quando o mês está completo e válido, e "" quando o campo é apagado.
 */
export default function MonthInput({ value, onChange, className = "", ...rest }: { value: string; onChange: (value: string) => void; className?: string; "aria-label"?: string; id?: string }) {
  const [text, setText] = useState(formatMonth(value));
  const [lastValue, setLastValue] = useState(value);
  if (lastValue !== value) { setLastValue(value); setText(formatMonth(value)); }
  const digits = text.replace(/\D/g, "");
  const complete = digits.length === 6;
  const month = Number(digits.slice(0, 2));
  const invalid = (digits.length >= 2 && (month < 1 || month > 12)) || (complete && Number(digits.slice(2)) < 2000);
  function update(raw: string) {
    const only = raw.replace(/\D/g, "").slice(0, 6);
    const masked = only.length > 2 ? only.slice(0, 2) + "/" + only.slice(2) : only;
    setText(masked);
    if (!only) { onChange(""); return; }
    const mm = Number(only.slice(0, 2)), yyyy = Number(only.slice(2));
    if (only.length === 6 && mm >= 1 && mm <= 12 && yyyy >= 2000) onChange(only.slice(2) + "-" + only.slice(0, 2));
  }
  return <input {...rest} type="text" inputMode="numeric" autoComplete="off" placeholder="MM/AAAA" maxLength={7} value={text}
    onChange={(event) => update(event.target.value)}
    aria-invalid={invalid || undefined}
    className={`${className} tabular-nums ${invalid ? "text-expense" : ""}`} />;
}
