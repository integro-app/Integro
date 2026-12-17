# Recuperação de Crédito — fila de acordos

Rascunho técnico do primeiro lote. Regra confirmada por Rique em 17/12/2026: ao encaminhar o inadimplente, **não entra dinheiro no caixa do vendedor**.

## Primeiro lote: encaminhar e acompanhar
- Na listagem de inadimplentes, oferecer **Encaminhar para Acordos**, com motivo/observação e confirmação do saldo. Reutilizar a elegibilidade da listagem existente; não inventar prazo nem automatizar o encaminhamento.
- O servidor recalcula o saldo em centavos das vendas alcançadas, no mesmo contexto do cliente e da empresa. Divergência ou saldo sem origem comprovada bloqueia o envio, sem baixa presumida. Uma confirmação repetida responde com o mesmo caso, sem duplicar a dívida.
- A venda encaminhada fica inativa na cobrança operacional, com estado específico de recuperação. Não é `QUITADA`, cancelada nem estornada. Preservar valores, parcelas, pagamentos anteriores, vendedor/equipe de origem e trilha de auditoria. O cliente deixa a carteira operacional do vendedor quando o encaminhamento cobre a dívida ativa; refletir o tratamento das demais vendas do mesmo cliente sem transferir outros contratos silenciosamente.
- Caixa e ledger operacional não recebem pagamento, ingresso, estorno nem ajuste pelo encaminhamento; a dívida fica fora da cobrança ativa do vendedor, mas continua em aberto para a empresa. Exibir carteira operacional e valor em recuperação separadamente. Histórico do caixa e transações financeiras anteriores seguem intactos.
- A fila **Recuperação de Crédito → Acordos** mostra cliente, saldo em aberto, parcelas vencidas, data e motivo, estado, responsável designado e histórico de contatos. Acesso só no próprio tenant; o usuário responsável ganha permissão específica, não acesso global. Vendedor de origem não mantém atribuição pela fila.
- Operação atômica, com auditoria e conflito seguro com baixa simultânea. Bloquear alteração direta e reativação por clientes legados dos campos controlados. Nenhuma comunicação externa automática.

## Dependências que precisam ser cobertas juntas
- A tela do vendedor também consulta o saldo agregado do cliente para inferir venda ativa; apenas trocar o rótulo da venda não resolve a remoção da carteira.
- Os serviços atuais bloqueiam pagamento de venda com `ativo:false`. Preservar as proteções no pagamento normal e assegurar que correção de baixa, relatórios históricos e conferência não tratem retirada operacional como quitação.
- As regras atuais permitem atualizações legadas de vendas/parcelas no escopo do vendedor; proteger explicitamente os campos e transições de recuperação sem abrir acesso adicional.

## Aceite mínimo com dados fictícios
1. R$120 de dívida e R$400 no caixa. Encaminhar → R$120 no card da fila, R$0 de contribuição daquela venda à carteira ativa e R$400 no caixa. Nenhum pagamento ou crédito criado. Histórico original íntegro.
2. Repetir, simular perda de resposta e concorrer com uma baixa legítima: uma única movimentação de responsabilidade, sem saldo duplicado ou perdido.
3. Caso da empresa A não abre nem é listado na B. Vendedor de origem não opera a cobrança ativa depois do envio. Responsável autorizado vê o caso; perfil sem autorização não vê.
4. Seleção/visualização consistente em desktop e celular simulado. Acordo, desconto, recebimento e refinanciamento serão lotes separados, ligados à dívida original e sem reatribuição automática ao vendedor.

## Fora deste primeiro lote
Condições do acordo, juros, descontos, destino de dinheiro efetivamente recebido, assinatura/emissão de novo contrato e política de cliente com múltiplas vendas em carteiras distintas. Nenhuma autorização de publicação está implícita neste rascunho.

## Implementação candidata do primeiro lote — 17/12/2026
- **Clientes → Recuperação de Crédito** para Master Local. Listagens autenticadas e paginadas por empresa; formulário com saldo, motivo e confirmação do servidor; card com saldo, vencimentos, origem e observação.
- A rota nova reaproveita a callable autenticada de responsabilidade, sem ampliar invoker. Escrita direta da fila é negada; venda/cliente enviados ficam protegidos contra reativação direta, nova baixa operacional, cancelamento pela via anterior e reatribuição comum.
- Delimitação: somente ficha canônica sem alias legado distinto, com uma venda ativa e saldo de cliente, venda e parcelas em centavos consistente. Pelo menos uma parcela deve estar vencida. Em casos fora desse limite o servidor recusa sem alterar registros.
- O caixa continua com o débito histórico da venda original. O saldo daquela venda deixa de compor cobrança/fechamento da carteira do vendedor, sem apagar parcelas, pagamentos ou lançamentos.
- Verificação: `npm run verify`; integração emulador: `npm exec -- firebase emulators:exec --only auth,firestore --project integro-novo 'node --test tests/recuperacao-credito-emulator.integration.test.js'`. As regras novas estão cobertas em `tests/firestore-rules.test.js`.
- Sem publicação. Ações de negociação, recebimento ou refinanciamento estão fora da versão candidata.
