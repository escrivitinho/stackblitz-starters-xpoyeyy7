// Cadastro de cartões de crédito. Os lançamentos (CardEntry.card) guardam o nome do cartão;
// renomear aqui renomeia também os lançamentos.

export type CardColor = "roxo" | "laranja" | "azul" | "verde" | "vermelho" | "preto" | "amarelo" | "cinza";

export type CreditCard = {
  name: string;
  /** Banco emissor, para reconhecer arquivos e agrupar em Lançamentos. */
  bank: string;
  /** Dia do vencimento: é a data que o MONEO usa para a fatura das compras lançadas à mão. */
  dueDay: number;
  /** Dia do fechamento (opcional): compra feita a partir desse dia vai para a fatura seguinte. */
  closingDay?: number;
  color: CardColor;
};

export const CARD_COLORS: Record<CardColor, { label: string; hex: string; tone: "violet" | "orange" | "sky" | "teal" }> = {
  roxo: { label: "Roxo", hex: "#820AD1", tone: "violet" },
  laranja: { label: "Laranja", hex: "#FF7A00", tone: "orange" },
  azul: { label: "Azul", hex: "#1D5FD1", tone: "sky" },
  verde: { label: "Verde", hex: "#0E9F6E", tone: "teal" },
  vermelho: { label: "Vermelho", hex: "#D0102F", tone: "orange" },
  preto: { label: "Preto", hex: "#1F2430", tone: "sky" },
  amarelo: { label: "Amarelo", hex: "#F2B705", tone: "orange" },
  cinza: { label: "Cinza", hex: "#8A94A6", tone: "teal" },
};

/** Os dois cartões que existiam fixos antes do cadastro. */
export const DEFAULT_CARDS: CreditCard[] = [
  { name: "Nubank Crédito", bank: "Nubank", dueDay: 8, color: "roxo" },
  { name: "Inter Crédito", bank: "Inter", dueDay: 7, color: "laranja" },
];

export const bankFromCardName = (name: string) => name.replace(/\s+Cr[ée]dito$/i, "").trim() || name;

function guessColor(bank: string): CardColor {
  const b = bank.toLowerCase();
  if (b.includes("nubank") || b.includes("nu ")) return "roxo";
  if (b.includes("inter") || b.includes("itau") || b.includes("itaú")) return "laranja";
  if (b.includes("bradesco") || b.includes("santander")) return "vermelho";
  if (b.includes("c6") || b.includes("xp")) return "preto";
  if (b.includes("brasil") || b.includes("bb")) return "amarelo";
  if (b.includes("caixa")) return "azul";
  return "cinza";
}

export function newCard(name: string, bank: string, dueDay: number, color?: CardColor, closingDay?: number): CreditCard {
  const card: CreditCard = { name: name.trim(), bank: bank.trim() || bankFromCardName(name), dueDay: clampDay(dueDay), color: color ?? guessColor(bank || name) };
  if (validDay(closingDay)) card.closingDay = closingDay;
  return card;
}

const validDay = (day: unknown): day is number => typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 31;

const clampDay = (day: number) => (Number.isInteger(day) && day >= 1 && day <= 31 ? day : 10);

/**
 * Lê o cadastro gravado. Sem cadastro (dados de antes desta versão), começa pelos dois cartões de sempre.
 * Todo cartão citado em algum lançamento entra no cadastro, para nenhuma compra ficar sem cartão.
 */
export function sanitizeCards(raw: unknown, usedNames: string[]): CreditCard[] {
  const list: CreditCard[] = [];
  const source = Array.isArray(raw) ? raw : DEFAULT_CARDS;
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    if (typeof c.name !== "string" || !c.name.trim() || list.some((card) => card.name === c.name)) continue;
    const color = typeof c.color === "string" && c.color in CARD_COLORS ? (c.color as CardColor) : guessColor(String(c.bank ?? c.name));
    const card: CreditCard = { name: c.name, bank: typeof c.bank === "string" && c.bank.trim() ? c.bank : bankFromCardName(c.name), dueDay: clampDay(Number(c.dueDay)), color };
    if (validDay(c.closingDay)) card.closingDay = c.closingDay;
    list.push(card);
  }
  for (const name of usedNames) {
    if (typeof name === "string" && name && !list.some((card) => card.name === name)) {
      list.push(DEFAULT_CARDS.find((card) => card.name === name) ?? newCard(name, bankFromCardName(name), 10));
    }
  }
  return list;
}

/** Data da fatura (vencimento) de um mês, ajustada para meses curtos. `monthIndex` pode passar de 11. */
export function invoiceDate(card: CreditCard | undefined, year: number, monthIndex: number): string {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(card?.dueDay ?? 10, last);
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day)).toISOString().slice(0, 10);
}

/**
 * Mês da primeira fatura (vencimento) de uma compra, como `{ year, monthIndex }`.
 * Com fechamento cadastrado: compra antes do dia do fechamento entra na fatura que fecha naquele mês; no dia
 * do fechamento ou depois, na seguinte. A fatura vence no mesmo mês do fechamento quando o vencimento é depois
 * dele (fecha 1, vence 8), ou no mês seguinte (fecha 28, vence 5).
 * Sem fechamento: o mês seguinte ao da compra, como antes.
 */
export function firstInvoiceMonth(card: CreditCard | undefined, purchaseDate: string): { year: number; monthIndex: number } | null {
  const [year, month, day] = purchaseDate.split("-").map(Number);
  if (!Number.isInteger(year) || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null;
  const monthIndex = month - 1;
  if (!card?.closingDay) return normalize(year, monthIndex + 1);
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const closingMonth = day >= Math.min(card.closingDay, lastDay) ? monthIndex + 1 : monthIndex;
  return normalize(year, card.dueDay > card.closingDay ? closingMonth : closingMonth + 1);
}
const normalize = (year: number, monthIndex: number) => { const d = new Date(Date.UTC(year, monthIndex, 1)); return { year: d.getUTCFullYear(), monthIndex: d.getUTCMonth() }; };

/** O cartão do Nubank no cadastro (pelo nome de sempre ou pelo banco), para o CSV da fatura do Nubank. */
export function nubankCard(cards: CreditCard[]): CreditCard | undefined {
  return cards.find((card) => card.name === "Nubank Crédito") ?? cards.find((card) => /nubank|\bnu\b/i.test(card.bank + " " + card.name));
}

/** Fundo da amostra de cor, com contorno leve para o preto aparecer no modo escuro. */
export const swatchStyle = (color: CardColor) => ({ backgroundColor: CARD_COLORS[color].hex, boxShadow: "inset 0 0 0 1px rgba(160,170,190,0.35)" });

export const cardColor = (cards: CreditCard[], name: string) => CARD_COLORS[cards.find((card) => card.name === name)?.color ?? guessColor(name)];
