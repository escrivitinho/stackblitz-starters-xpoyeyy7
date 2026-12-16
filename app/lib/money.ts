
export function parseMoneyToCents(value: string): number {
  const cleaned = value
    .trim()
    .replace(/^R\$\s*/, "")
    .replace(/\s/g, "");

  // Aceita: 1500 | 1500,00 | 1.500,00 | -200,50
  const validFormat = /^-?\d+(?:,\d{1,2})?$|^-?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/;

  if (!cleaned || !validFormat.test(cleaned)) {
    throw new Error("Digite um valor válido. Exemplo: 1.500,00");
  }

  const normalized = cleaned
    .replace(/\./g, "")
    .replace(",", ".");

  const valueInCents = Math.round(Number(normalized) * 100);

  if (!Number.isSafeInteger(valueInCents)) {
    throw new Error("O valor informado é muito alto.");
  }
return valueInCents === 0 ? 0 : valueInCents;}
// Um formatador só, reaproveitado: criar um novo a cada valor deixava listas e buscas lentas.
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export function formatCents(cents: number): string {
  return BRL.format(cents / 100);
}

/** Valor formatado, ou aviso quando o saldo inicial ainda não foi informado. */
export function formatBalance(cents: number | null): string {
  if (cents === null) {
    return "Aguardando saldo inicial";
  }

  return formatCents(cents);
}

/** Valor em reais nos formatos dos bancos: "-1.234,56", "R$ 1.234,56 D", "(12,34)", "1234.56", "12,34-". Em centavos, com sinal. */
export function parseLooseAmount(raw: string): number | undefined {
  let value = raw.trim().replace(/\s|R\$| /gi, "");
  if (!value) return undefined;
  let negative = false;
  if (/^\(.*\)$/.test(value)) { negative = true; value = value.slice(1, -1); }
  if (/[-]$/.test(value)) { negative = true; value = value.slice(0, -1); }
  if (/D$/i.test(value)) { negative = true; value = value.slice(0, -1); } else if (/C$/i.test(value)) value = value.slice(0, -1);
  if (value.startsWith("-")) { negative = !negative; value = value.slice(1); } else if (value.startsWith("+")) value = value.slice(1);
  let normalized: string;
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(value) || /^\d+,\d{1,2}$/.test(value)) normalized = value.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(value)) normalized = value.replace(/\./g, "");
  else if (/^\d{1,3}(,\d{3})*\.\d{1,2}$/.test(value) || /^\d+(\.\d{1,2})?$/.test(value)) normalized = value.replace(/,/g, "");
  else return undefined;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isFinite(cents) ? (negative ? -cents : cents) : undefined;
}
