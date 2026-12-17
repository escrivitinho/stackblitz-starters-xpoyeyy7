// Estado fictício para testes e prints (nunca usar dados reais).
// Uso: import { demoState } from "./demo-state.mjs"; demoState({ hoje: "2026-12-17" }) e altere o que precisar.
export function demoState({ hoje = new Date().toISOString().slice(0, 10) } = {}) {
  const ym = (offset) => { const [y, m] = hoje.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 7); };
  const categories = [
    { id: "ef", name: "Alimentação", type: "expense", subcategories: [{ id: "ef1", name: "Mercado" }, { id: "ef2", name: "Restaurante" }] },
    { id: "el", name: "Lazer", type: "expense", subcategories: [{ id: "el1", name: "Streaming" }] },
    { id: "ec", name: "Casa", type: "expense", subcategories: [{ id: "ec1", name: "Aluguel" }] },
    { id: "is", name: "Salário", type: "income", subcategories: [{ id: "is1", name: "Mensal" }] },
  ];
  const cls = (c, s, g, sub) => ({ categoryId: c, subcategoryId: s, group: g, subcategory: sub });
  let tid = 1;
  const T = (accountId, date, description, amountCents, type, o = {}) => ({ id: tid++, accountId, date, description, amountCents, type, categoryId: "", subcategoryId: "", group: "", subcategory: "", source: "ofx", ...o });
  const transactions = [], locked = [];
  for (let i = -5; i <= 0; i++) {
    const m = ym(i);
    transactions.push(T(1, m + "-05", "SALARIO EXEMPLO", 800000, "income", cls("is", "is1", "Salário", "Mensal")));
    transactions.push(T(1, m + "-10", "ALUGUEL EXEMPLO", 250000, "expense", cls("ec", "ec1", "Casa", "Aluguel")));
    transactions.push(T(1, m + "-12", "MERCADO EXEMPLO", 40000 + i * 1500, "expense", cls("ef", "ef1", "Alimentação", "Mercado")));
    if (i < 0) locked.push(tid - 3, tid - 2, tid - 1);
  }
  const m0 = ym(0);
  transactions.push(T(1, m0 + "-11", "PADARIA EXEMPLO", 3200, "expense")); // a conferir
  transactions.push(T(1, m0 + "-09", "TED ENVIADA", 50000, "expense"), T(2, m0 + "-09", "TED RECEBIDA", 50000, "income")); // possível transferência
  transactions.push(T(1, m0 + "-08", "Feira do sábado", 8000, "expense", { ...cls("ef", "ef1", "Alimentação", "Mercado"), source: "manual" }),
    T(1, m0 + "-08", "COMPRA FEIRA 123", 8000, "expense", cls("ef", "ef1", "Alimentação", "Mercado"))); // manual repetido
  locked.push(tid - 1);
  let cid = 1;
  const C = (card, date, description, amountCents, o = {}) => ({ id: "c" + cid++, card, date, description, amountCents, importKey: "csv:" + cid, kind: "purchase", categoryId: "ef", subcategoryId: "ef2", reviewed: true, ...o });
  const cardEntries = [];
  for (let i = -12; i <= 0; i++) {
    const m = ym(i);
    cardEntries.push(C("Cartão Roxo", m + "-18", "RESTAURANTE EXEMPLO", 120000 + ((i * 37) % 9) * 9000));
    cardEntries.push(C("Cartão Roxo", m + "-18", "Streaming.com", i >= -1 ? 5590 : 4990, { categoryId: "el", subcategoryId: "el1" }));
    if (i % 2 === 0) cardEntries.push(C("Cartão Laranja", m + "-03", "LOJA EXEMPLO", 60000 + i * 1000));
  }
  cardEntries.push(C("Cartão Roxo", m0 + "-18", "FARMACIA EXEMPLO", 8900, { categoryId: "", reviewed: false }));
  for (let k = 1; k <= 6; k++) cardEntries.push(C("Cartão Roxo", ym(k - 2) + "-18", `NOTEBOOK EXEMPLO ${k}/6`, 62000, { reviewed: k <= 2 }));
  return {
    accounts: [
      { id: 1, name: "Banco A", type: "Conta corrente", openingBalanceCents: 300000, openingBalanceDate: ym(-6) + "-01", source: "manual" },
      { id: 2, name: "Banco B", type: "Conta corrente", openingBalanceCents: 100000, openingBalanceDate: ym(-6) + "-01", source: "manual" },
    ],
    categories, transactions, lockedTransactionIds: locked, cardEntries,
    pendingTransactions: [{ ...T(1, m0 + "-13", "COMPRA FEIRA 123", 8000, "expense") }],
    cards: [
      { name: "Cartão Roxo", bank: "Roxo", dueDay: 18, closingDay: 11, color: "roxo" },
      { name: "Cartão Laranja", bank: "Laranja", dueDay: 3, color: "laranja" },
    ],
    subscriptions: { items: [{ id: "s1", name: "Streaming", key: "streaming com", kind: "cartao", amountCents: 5590, categoryId: "el", subcategoryId: "el1" }], dismissed: [] },
  };
}
