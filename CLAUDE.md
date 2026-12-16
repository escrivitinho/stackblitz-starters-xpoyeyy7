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
- Caixa de entrada do Atalho do iPhone: tabelas `moneo_inbox` e `moneo_inbox_key` com funções em `supabase/caixa-de-entrada.sql` (já aplicado). O Atalho manda o arquivo cru para `moneo_inbox_upload` (chave no cabeçalho `x-moneo-chave`; `moneo_inbox_put` com JSON+Base64 também vale); `app/lib/inbox.ts` importa ao abrir/voltar ao app e só apaga da caixa depois de gravado. Cada envio (inclusive recusados) fica em `moneo_inbox_log` com o resultado; o usuário vê em Configurações › Atalho do iPhone › Últimos envios. A leitura dos arquivos (OFX, CSV Nubank, PDF Caixa) fica em `app/lib/bank-import.ts`, usada também pela Central de Importações e pelo Drive.
- `app/lib/save-state.ts` diz se há gravação pendente; `app/lib/update-notice.tsx` recarrega a página sozinho quando sai versão nova e não há edição em andamento.

## Arquivos principais
- `app/page.tsx`: casca do app, navegação, estado, gravação, handlers. Tela Extratos fica aqui.
- `app/unified-transactions.tsx`: tela Lançamentos (conta + cartão juntos), editor rápido, vínculo de reembolso.
- `app/cards-manager.tsx`: cartões, faturas, movimentação dos cartões. Exporta `GlassSelect`.
- `app/reconcile.tsx`: tela Conciliação. `app/monthly-report.tsx`: relatório analítico. `app/top-expenses.tsx`: "Para onde está indo seu dinheiro?" na tela inicial.

## Termos (não misturar)
- **Conferir/Conferido**: o usuário revisou o lançamento por inteiro. Conta: id em `lockedTransactionIds`. Cartão: `CardEntry.reviewed === true` e classificado. Status: "Sem categoria", "Conferir", "Conferido"; filtros "A conferir" e "Conferidos".
- **Conciliar**: só juntar um lançamento manual com o importado do banco (tela Conciliação). O valor final é sempre o do banco; data, descrição, categoria e "pago por" podem ser escolhidos.
- Lançamento manual: conta com `source: "manual"`; cartão com `importKey` começando com `manual-card:` (`date` = data da fatura, `purchaseDate` = data da compra). Manuais contam em dobro até serem conciliados.
- Reembolso: receita com `reimbursesId` = `"t:<id>"` (despesa de conta) ou `"c:<id>"` (compra no cartão).

## Ideias pendentes (só fazer se pedido)
- Lista mais leve em Extratos e Cartões: mostrar 100 por vez com "Mostrar mais" e esperar uma pausa na digitação da busca (hoje montam mais de 6 mil elementos).
- Formulário rápido "+" em Lançamentos; controle de "falta receber"; campo de reembolso no editor de Extratos.
- Corrigir classificações vistas no relatório (Royalties duplicado, Rendimentos espalhados, Outros › Reembolso contado como receita).
