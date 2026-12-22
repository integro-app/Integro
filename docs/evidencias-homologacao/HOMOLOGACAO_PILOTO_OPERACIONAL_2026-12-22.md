# Homologação dirigida do piloto — Operação e interface
Data: 22/12/2026. Base validada: `583b5698395e3d567516555b14d7e9094e37cefc`.

## Resultados verificáveis

- Auditoria CI do mesmo commit: [job Vendas e Financeiro](https://github.com/integro-app/Integro/actions/runs/50908211788/job/157145825754), 28/28 integrações de Vendas e Financeiro e 4/4 do ciclo operacional, todas aprovadas.
- Reexecução local Auth/Firestore Emulator com projeto fictício e seed definido pelo repositório: 4/4 cenários do ciclo operacional passaram.
- Reexecução local Auth/Firestore Emulator com dados fictícios e portas locais: 30/30 integrações de vendas, aprovações, cancelamento, financeiro e recebimento Master Local passaram (inclui dois cenários de recebimento Master Local adicionais ao CI anterior).
- 75/75 verificações de conciliação, ledger, operação do vendedor e layout responsivo por testes de código/DOM.

### Critérios operacionais comprovados nos testes
- Abertura com R$500,00, venda de R$100,00 com 20% de juros: caixa R$400,00, carteira R$120,00; recebimento de R$30,00: caixa R$430,00 e carteira R$90,00. Reenvio não duplica. Fechamento com R$429,99 é recusado; R$430,00 fecha.
- Supervisor autorizado encerra cobranças pendentes como não pagas, sem entrada e sem visita falsa; reabertura cancela a baixa gerencial para nova conferência sem reescrever saldo.
- Abertura simultânea e nova tentativa após encerramento não duplicam caixa; vendedor sem caixa aberto não inicia sessão.
- Estorno integral autorizado reconcilia contrato, parcelas, cliente, caixa e ledger em uma operação. Vendedor, outra empresa e caixa fechado não podem estornar.
- Master Local recebe parcela selecionada, valor incremental e quitação; R$560 de dívida total quitados em operações distintas acreditam no caixa do vendedor, de R$400 para R$960, com ledger e auditoria. Encaminhamento como inadimplente não lança dinheiro.
- A transferência de responsabilidade mantém caixa histórico, autoria de venda e parcelas de origem. O vendedor de destino pode registrar não pagamento, corrigir a baixa e receber a parcela; carteira de destino R$120 → R$85, caixa de destino R$200 → R$235, caixa de origem R$400 sem alteração; ambos fecham corretamente.

## Reprodução
Com dependências instaladas, Java e Firebase CLI local:
```bash
node --test tests/caixa-pagamento-conciliacao.test.js tests/current-box-ledger.test.js tests/vendedor-unificado-operacao.test.js tests/master-local-caixas-equipes.test.js tests/mobile-shell.test.js tests/master-local-confiabilidade-mobile.test.js tests/layout-perfis-padrao.test.js
npm run test:ciclo-operacional
npm exec -- firebase emulators:exec --only auth,firestore --project integro-novo 'node scripts/seed-homologacao-clientes.js && node --test --test-concurrency=1 --test-timeout=60000 tests/vendas-emulator.integration.test.js tests/vendas-aprovacoes-emulator.integration.test.js tests/vendas-cancelamento-emulator.integration.test.js tests/financeiro-aprovacoes-emulator.integration.test.js tests/master-local-recebimento-emulator.integration.test.js'
```
Todos os testes usam dados sintéticos e somente emuladores locais. Sem alteração de dados reais ou publicação.

## Limites
Testes de backend/DOM não substituem a aceitação real do piloto, em dispositivos físicos Android/iOS com teclado e toque. A homologação física e aceite do proprietário permanecem obrigatórios. Os testes comprovam critérios operacionais específicos, não a inexistência de problemas em todo o sistema.

## Navegador e correção do ledger
Chromium 151 headless, Firebase SDK 9.22.0 original do app, Auth/Firestore locais e bridge de homologação que invoca os exports reais das Cloud Functions e verifica o token Auth. Nenhum acesso ao Firebase real. Login do vendedor em 1440×900; tela Operação, Nova venda, seleção de ficha fictícia, valor R$100 com juros de 20% e quatro parcelas. Venda criada uma única vez; caixa R$400. Mudança à aba Cobranças mostrou saldo R$120 e parcela esperada R$30. Redimensionamento para 390×844 sem overflow horizontal. Registro de R$30 pelo botão Pago, uma baixa, caixa R$430 e saldo R$90 persistidos; transição Vendas/Cobranças manteve a baixa. Fechamento com R$429,99 ficou desabilitado; R$430 confirmou. Firestore comprovou status FECHADO, caixa R$430 e dois lançamentos no ledger. A função de encerramento de sessão retornou sucesso, mas a espera automatizada pelo redirecionamento final da página abortou em navegação concorrente; o redirecionamento visual não foi certificado. Zero erros JavaScript não tratados; houve avisos de permissões de consultas distintas, que não impediram o percurso.

Problema reproduzido antes da correção: as consultas e listeners do ledger do vendedor não aplicavam o filtro de tipos exigido pelas Rules e geravam permission-denied. Corrigido ao incluir os cinco tipos permitidos nas consultas pontuais e em tempo real, sem ampliar Rules nem alterar gravações/saldos. O teste em navegador confirmou consulta de uma venda pelos três vínculos (vendedorAuthUid, vendedorId e caixaId) e ausência dos avisos de ledger no ciclo posterior. Incluídos índices compostos correspondentes; o deploy deles não foi executado. Regressões: 28/28 testes focados; 1/1 integração de Rules com documentos mistos (lançamento próprio aprovado, ajuste e outro tenant negados, consulta sem filtro negada), novos testes incorporados ao CI. HTML e sintaxe verificados. Layout físico, teclado real, os outros avisos de consulta e aceite expresso permanecem por homologar.

## Solicitações do vendedor: consulta compatível com as Rules
Durante o navegador, duas consultas paralelas de solicitações eram rejeitadas com limite de 1.000 expressões. A causa foi reproduzida em teste Auth-context/Firestore: filtrar exclusivamente pelos aliases `solicitanteAuthUid` ou `solicitanteId` não satisfaz a autorização vigente, que verifica vendedor/criador operacional. Mantida união de `vendedorAuthUid`, `vendedorId` e `criadoPorId`, inclusive solicitação legada vinculada apenas ao criador. Um registro de outro vendedor com solicitante homônimo e um de outro tenant permanecem inacessíveis. Sem mudar Rules nem associação de registros. Integração 1/1 e testes focados 17/17 passaram; novo teste incluído na auditoria integrada. Não era bloqueio do ciclo de venda/baixa/caixa, mas gerava ruído e consultas desnecessárias.
