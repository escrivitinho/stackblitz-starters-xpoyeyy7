/**
 * Leitura do "Extrato por Período" em PDF gerado pelo aplicativo da Caixa no celular.
 * Diferente do OFX, ele traz o nome de quem enviou ou recebeu cada Pix.
 *
 * O PDF não tem tabela: cada lançamento é um cartão com o tipo (ex.: "Deb Pix Chave"), o nome da
 * pessoa, o valor e o dia. As linhas são reconstruídas pela posição dos textos na página.
 * O arquivo só é aceito se o saldo anterior mais a soma dos lançamentos bater com o saldo final.
 */

export type PdfTextItem = { str: string; x: number; y: number };
export type CaixaPdfEntry = { date: string; type: string; name: string; description: string; amountCents: number };
export type CaixaPdfResult = { entries: CaixaPdfEntry[]; openingCents: number; closingCents: number; firstDate: string; lastDate: string };

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const plain = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const MONEY = /^R\$\s?(\d{1,3}(?:\.\d{3})*,\d{2})$/;
const toCents = (text: string) => Number(text.replace(/\./g, "").replace(",", ""));

/** Extrai os textos com posição. As páginas são empilhadas para manter a ordem de cima para baixo. */
export async function extractPdfItems(bytes: ArrayBuffer): Promise<PdfTextItem[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const items: PdfTextItem[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const offset = (doc.numPages - pageNumber) * 100000;
    const content = await page.getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      items.push({ str: item.str.trim(), x: item.transform[4], y: item.transform[5] + offset });
    }
  }
  return items;
}

export function looksLikeCaixaAppPdf(items: PdfTextItem[]) {
  return items.some((item) => /^Extrato por Per[ií]odo$/i.test(item.str)) && items.some((item) => /^Saldo Anterior$/i.test(item.str));
}

export function parseCaixaAppPdf(items: PdfTextItem[]): CaixaPdfResult {
  if (!looksLikeCaixaAppPdf(items)) throw new Error("não parece ser o extrato em PDF do aplicativo da Caixa");
  const byY = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const sameLine = (a: PdfTextItem, b: PdfTextItem) => Math.abs(a.y - b.y) <= 3;

  // Cabeçalhos de dia ("30 de Novembro de 2026, Segunda-feira"), à esquerda.
  const headers = byY.flatMap((item) => {
    const match = item.str.match(/^(\d{1,2}) de ([A-Za-zÀ-ú]+) de (\d{4})/);
    const month = match ? MONTHS.indexOf(plain(match[2])) : -1;
    return match && month >= 0 ? [{ y: item.y, date: match[3] + "-" + String(month + 1).padStart(2, "0") + "-" + match[1].padStart(2, "0") }] : [];
  });
  if (!headers.length) throw new Error("nenhum dia encontrado no extrato");
  const dateAbove = (y: number) => headers.filter((header) => header.y > y).sort((a, b) => a.y - b.y)[0]?.date;

  const amountItems = byY.filter((item) => item.x > 200 && MONEY.test(item.str));
  const labelOn = (amount: PdfTextItem) => byY.find((item) => item.x < 60 && sameLine(item, amount))?.str ?? "";

  // Saldos: "Saldo Anterior" e o "Saldo do dia" de cada dia.
  const opening = amountItems.find((amount) => /^Saldo Anterior$/i.test(labelOn(amount)));
  if (!opening) throw new Error("saldo anterior não encontrado");
  const dailyBalances = amountItems.filter((amount) => /^Saldo do dia$/i.test(labelOn(amount))).map((amount) => ({ date: dateAbove(amount.y), cents: toCents(amount.str.match(MONEY)![1]) }));

  // Textos dos cartões (coluna da esquerda), agrupados por proximidade vertical.
  // Só o que fica acima do "Saldo Anterior" (abaixo dele estão os botões "Compartilhar" e "Voltar").
  const cardTexts = byY.filter((item) => item.y > opening.y + 3 && item.x >= 60 && item.x <= 200 && !MONEY.test(item.str) && !/^\d{2}[A-Z]{3}$/.test(item.str));
  const blocks: PdfTextItem[][] = [];
  for (const item of cardTexts) {
    const current = blocks[blocks.length - 1];
    if (current && current[current.length - 1].y - item.y <= 35) current.push(item);
    else blocks.push([item]);
  }

  const entries: CaixaPdfEntry[] = [];
  for (const block of blocks) {
    const top = block[0].y, bottom = block[block.length - 1].y;
    const amount = amountItems.find((item) => item.y <= top + 3 && item.y >= bottom - 3 && !labelOn(item));
    if (!amount) throw new Error("valor não encontrado para \"" + block.map((item) => item.str).join(" ") + "\"");
    const negative = byY.some((item) => item.str === "-" && item.x > 200 && item.x < amount.x && sameLine(item, amount));
    const date = dateAbove(top);
    if (!date) throw new Error("dia não encontrado para \"" + block[0].str + "\"");
    // Tipo e nome: a primeira distância maior entre linhas separa um do outro.
    let split = block.length;
    for (let index = 1; index < block.length; index++) {
      if (block[index - 1].y - block[index].y > 24.5) { split = index; break; }
    }
    const type = block.slice(0, split).map((item) => item.str).join(" ").replace(/\s+/g, " ").trim();
    const name = block.slice(split).map((item) => item.str).join(" ").replace(/\s+/g, " ").trim();
    const cents = toCents(amount.str.match(MONEY)![1]);
    entries.push({ date, type, name, description: name ? type + " · " + name : type, amountCents: negative ? -cents : cents });
  }
  if (!entries.length) throw new Error("nenhuma movimentação encontrada");

  // Conferência: saldo anterior + lançamentos = saldo do último dia.
  const openingCents = toCents(opening.str.match(MONEY)![1]);
  const dates = entries.map((entry) => entry.date).sort();
  const lastDate = dates[dates.length - 1];
  const closing = dailyBalances.find((balance) => balance.date === lastDate);
  if (!closing) throw new Error("saldo do último dia não encontrado");
  const total = entries.reduce((sum, entry) => sum + entry.amountCents, 0);
  if (openingCents + total !== closing.cents) throw new Error("a soma dos lançamentos não bate com o saldo do extrato; nada foi importado deste arquivo");
  return { entries, openingCents, closingCents: closing.cents, firstDate: dates[0], lastDate };
}

/** Chave estável de um lançamento do PDF: não há identificador do banco, então usa data, valor, descrição e ordem no dia. */
export function caixaPdfKey(accountId: number, entry: CaixaPdfEntry, occurrence: number) {
  return "caixa-pdf:" + accountId + "|" + entry.date + "|" + entry.amountCents + "|" + plain(entry.description) + "|" + occurrence;
}
