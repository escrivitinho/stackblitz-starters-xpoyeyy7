# MONEO

App pessoal de finanças do dono do repositório. Next.js 15 (app router), React 19, Tailwind, Supabase, Vercel.

## Como trabalhar
- Responder em português do Brasil, de forma objetiva e crítica: apontar premissas erradas, sem concordar por concordar. Evitar travessões.
- O branch `correcoes-base` vai direto para produção no Vercel. Pedidos pequenos e claros: fazer, testar e publicar. Mudanças grandes de visual ou estrutura: branch local, prints com dados fictícios, publicar só depois de um "pode publicar".
- Toda correção feita pelo Claude (dados no banco, regras, classificações) deve vir com uma forma de o usuário fazer o mesmo sozinho pelo MONEO: dizer onde isso já existe no app ou propor a tela que falta. Ele pode deixar de ter acesso ao Claude.
- Nunca usar dados reais em prints. Navegador do usuário fica em zoom de 80%.
- Publicar recarrega a aba aberta do usuário sozinha quando é seguro; não precisa avisar. Avisar ANTES, pedindo para ele parar de mexer, só quando mudar o formato do estado gravado, as migrações da carga (`applyLoadedState`, `migrateTransactions`, `mergeExcelCategories`) ou a gravação em `app/lib/use-cloud-state.ts`.

## Economia (seguir sempre)
- Mapa do código e regras de cada tela: `docs/arquitetura.md`. Ler só a seção necessária com `grep -n`; nunca ler `app/page.tsx` (2.400 linhas) inteiro, só trechos com `sed -n`.
- Testar sem escrever harness: `node scripts/moneo-test.mjs <hash> [cel] [claro] [saida.png]` sobe o servidor simulado na porta 3123 (se preciso), abre a tela com o estado fictício de `scripts/demo-state.mjs` e imprime o texto da tela e se transborda. Para interações, importar `openMoneo` (aceita `state`, `mobile`, `theme`, `saves` para capturar o que foi gravado) num script curto no scratchpad.
- Conferir pelo texto impresso; abrir imagem só para julgar visual, e print só da janela, não da página inteira.
- Publicar: `scripts/publish.sh <branch>` (tsc, lint com os 2 avisos conhecidos, build, merge fast-forward e push). Sem argumento, só valida. Depois, uma consulta ao Vercel (`list_deployments`, team `team_BEWmWYFaMEIRiGbWrdK6HmAy`, projeto `moneo-finance`, branch `correcoes-base`, limit 1) cerca de 2 minutos depois, para ver READY.
- Ao terminar uma mudança, atualizar a linha correspondente em `docs/arquitetura.md` (não aqui).
- Resposta final curta: o que mudou, decisão discutível, pergunta. Sem repetir o que os prints já mostram.

## Termos (não misturar)
- **Conferido**: o usuário revisou por inteiro. Conta: id em `lockedTransactionIds`. Cartão: `CardEntry.reviewed === true` e classificado.
- **Conciliar**: só juntar lançamento manual com o importado do banco (tela Conciliação); o valor final é o do banco.
- **Manual**: conta com `source: "manual"`; cartão com `importKey` começando com `manual-card:` (`date` = data da fatura). Conta em dobro até conciliar.
- **Ignorar**: `ignored: true`; fica no extrato, fatura e saldo, sai de relatórios e totais.
- **Reembolso**: receita com `reimbursesId` = `"t:<id>"` ou `"c:<id>"`. **Falta receber**: gasto com `paidFor` (detalhes em `docs/arquitetura.md`).
- Todo o estado é um JSON único em `moneo_app_state`, gravado pela RPC `moneo_save_app_state` com controle de revisão.
