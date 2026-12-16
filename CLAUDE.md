# MONEO

App pessoal de finanças do dono do repositório. Next.js 15 (app router), React 19, Tailwind, Supabase, Vercel.

## Como trabalhar
- Responder em português do Brasil, de forma objetiva e crítica: apontar premissas erradas, sem concordar por concordar. Evitar travessões.
- O branch `correcoes-base` vai direto para produção no Vercel. Pedidos pequenos e claros: fazer, testar e publicar (commit + push).
- Mudanças grandes de visual ou estrutura: protótipo em branch local, prints com dados fictícios e publicar só depois de um "pode publicar".
- Testar com Playwright e Supabase simulado: `NEXT_PUBLIC_SUPABASE_URL=https://mock.supabase.test NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=x npx next dev -p 3123`, interceptando `https://mock.supabase.test/**` (`is_moneo_owner` → true, `moneo_app_state` → `[{payload,revision:1}]`, `moneo_save_app_state` → 2) e gravando uma sessão falsa em `localStorage['moneo-auth-session-v1']`.
- Toda correção feita pelo Claude (dados no banco, regras, classificações) deve vir com uma forma de o usuário fazer o mesmo sozinho pelo MONEO no futuro: dizer onde isso já existe no app ou propor a tela/ação que falta. Ele pode deixar de ter acesso ao Claude.
- Nunca usar dados reais em prints. Navegador do usuário fica em zoom de 80%.
- O usuário costuma estar com o MONEO aberto enquanto publicamos. Cada publicação recarrega a aba dele sozinha quando é seguro (tudo salvo, nada em edição, 90 s parado), sem risco para os dados; não precisa avisar. Avisar ANTES de publicar, pedindo para ele terminar e parar de mexer, quando a mudança alterar o formato do estado gravado, as migrações da carga (`applyLoadedState`, `migrateTransactions`, `mergeExcelCategories`) ou a gravação em `app/lib/use-cloud-state.ts`: uma aba na versão antiga com edição pendente pode ter a gravação recusada e travar em "Erro ao salvar".

## Dados
- Todo o estado é um JSON único na tabela `moneo_app_state`, gravado pela RPC `moneo_save_app_state` com controle de revisão (ver `app/page.tsx`, efeito do `cloudPayload`).
- Importação de arquivos: `app/lib/file-analysis.ts` reconhece OFX (conta e cartão) e CSV de qualquer banco e o PDF da Caixa, sugere o destino e importa depois que o usuário confere na Central de Importações (destino escolhido para cada tipo de arquivo gravado no estado em `importDestinations`, que vale em todos os aparelhos; a carga junta a memória antiga do `localStorage`). `app/lib/bank-import.ts` tem as chaves de duplicata e a leitura usada também pelo Drive. Cartões vêm do cadastro (`cards` no estado, `app/lib/cards.ts`, tela `app/card-registry.tsx` aberta em Cartões e no editor de cartões); `CardEntry.card` guarda o nome, e renomear no cadastro renomeia os lançamentos. Sem `cards` gravado, a carga começa com Nubank e Inter e inclui todo nome usado em lançamentos. Cartão pode ter `closingDay` (opcional): `firstInvoiceMonth` em `app/lib/cards.ts` decide a fatura das compras manuais (compra no dia do fechamento ou depois vai para a seguinte; vence no mesmo mês do fechamento se `dueDay > closingDay`); sem ele, mês seguinte à compra.
- `app/lib/save-state.ts` diz se há gravação pendente; `app/lib/update-notice.tsx` recarrega a página sozinho quando sai versão nova e não há edição em andamento.

## Desempenho
- Extratos e Cartões mostram 100 por vez ("Mostrar mais 100") e a busca usa `useDeferredValue`. A casca (`app/page.tsx`) re-renderiza a cada toque em qualquer tela: cálculo sobre todos os lançamentos ali precisa de `useMemo`, e consulta de conferidos usa `lockedSet` (Set), nunca `lockedTransactionIds.includes` dentro de laço. `formatCents` reaproveita um único `Intl.NumberFormat`. Medido em 16/12/2026 com 6 mil lançamentos fictícios: trocar de tela 0,04 a 0,25 s, busca de Extratos cerca de 40 ms por letra.

## Arquivos principais
- `app/page.tsx`: casca do app, navegação, estado, gravação, handlers. Tela Extratos fica aqui.
- `app/unified-transactions.tsx`: tela Lançamentos (conta + cartão juntos), editor rápido, vínculo de reembolso.
- `app/cards-manager.tsx`: cartões, faturas, movimentação dos cartões. Exporta `GlassSelect`.
- `app/reconcile.tsx`: tela Conciliação. `app/monthly-report.tsx`: relatório analítico. `app/top-expenses.tsx`: "Para onde está indo seu dinheiro?" na tela inicial.

## Termos (não misturar)
- **Conferir/Conferido**: o usuário revisou o lançamento por inteiro. Conta: id em `lockedTransactionIds`. Cartão: `CardEntry.reviewed === true` e classificado. Status: "Sem categoria", "Conferir", "Conferido"; filtros "A conferir" e "Conferidos".
- **Conciliar**: só juntar um lançamento manual com o importado do banco (tela Conciliação). O valor final é sempre o do banco; data, descrição, categoria e "pago por" podem ser escolhidos. Transferência manual entre contas também concilia com a do banco (par saída/entrada ou `type: "transfer"` importado): a manual sai e as do banco ficam, só com a descrição escolhida.
- Lançamento manual: conta com `source: "manual"`; cartão com `importKey` começando com `manual-card:` (`date` = data da fatura, `purchaseDate` = data da compra). Manuais contam em dobro até serem conciliados. Os que têm par provável no banco (`findLikelyDuplicates` em `app/reconcile.tsx`, mesma regra dos pares, incluindo os do banco já conferidos) aparecem no aviso `app/duplicate-notice.tsx` na Visão geral, Relatórios e Lançamentos, com botão para a Conciliação no mês.
- **Ignorar**: `ignored: true` no lançamento de conta ou do cartão. Continua no extrato, na fatura e no saldo, mas sai de relatórios, Visão geral, orçamento e totais (filtro único em `reportTransactions`, `cardEntriesForReports` e `calculateTransactionTotals`). Liga e desliga em Lançamentos (editor rápido e ação em lote). O filtro "Ignorados" em Lançamentos lista os de todos os meses (data com ano).
- Reembolso: receita com `reimbursesId` = `"t:<id>"` (despesa de conta) ou `"c:<id>"` (compra no cartão).
- **Falta receber**: gasto (conta ou compra no cartão) com `paidFor` = pessoa que vai devolver; `receivableCents` opcional quando é só uma parte. Recebido = soma dos reembolsos com `reimbursesId` dele. Cálculo em `app/lib/receivables.ts`, cartão na Visão geral (`app/receivables.tsx`, vincula entrada como reembolso ou "Não vou cobrar", que limpa `paidFor`), marcação no editor rápido de Lançamentos ("A receber de" e "Quanto"). Compra parcelada no cartão (parcelas do banco e manuais com mesma descrição, cartão, total de parcelas e 1ª fatura; `installmentGroups` em `app/lib/installments.ts`) vira um item só: marcar uma parcela marca todas, "Quanto" é da compra toda (repartido entre as parcelas) e um recebimento vinculado a qualquer parcela abate o total.

## Ideias pendentes (só fazer se pedido)
- Ler PDF e Excel de outros bancos (cada banco precisa de um exemplo).
- Formulário rápido "+" em Lançamentos; campo de reembolso no editor de Extratos.
- Classificações: Royalties e Rendimentos conferidos em 16/12/2026, sem problema. Entradas em subcategoria "Reembolso" sem a marcação aparecem em Lançamentos num aviso (`app/reimbursement-review.tsx`) que vincula à despesa de mesmo valor. Classificação que não fecha (subcategoria de outra categoria, ou categoria do tipo errado; `classificationOk` em `app/transactions.ts`) aparece como "Sem categoria" em Lançamentos e no filtro de Extratos, mesmo conferida. Em 16/12/2026 eram só 5 repasses de março (categoria Outros de despesa com subcategoria Outras receitas), para o usuário corrigir pelo editor.
