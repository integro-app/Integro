# Auditoria visual DS-01 — 28/12/2026 (homologação técnica)
Base 472e5fe2. Nenhuma conta real, Firebase ou dados de produção consultados. CSS compartilhado; não altera permissões, IDs, callbacks, estados ou regras financeiras.

## Inventário de rotas e níveis de verificação
O painel usado pelos perfis de empresas é master-local.html (ver js/config.js). Oito shells ainda entregues foram inspecionados; auditor, captador e interno usam superfícies próprias sem .screen nominal. O inventário estático não equivale a permissão nem a teste de operação autenticada. Gerente e administrativo usam o padrão compartilhado do Master Local; vendedor, supervisor, financeiro, captador e auditor também têm shells legados. As permissões variáveis por empresa nunca foram modificadas.

| Shell | Rotas estáticas inspecionadas por ID / área |
| --- | --- |
| Master Global | dashboard, clientes, usuarios, departamentos, planos, notificacoes, chat, relatorios, logs, config |
| Master Local | dashboard, conciliacao (legado), usuarios, recuperacaoCredito, clientes, movimentacoes, vendas, cargos, equipes, caixas, notificacoes, chatInterno, adicionarCliente, unidades, indicacoes, supervisao, captacao, financeiroOperacional, financeiro, relatorios, solicitacoes, auditoria, cobrancas, indicadores, minhaConta, documentacao, aprovacoesFinanceiro, aprovacoesComercial, monitoramento, contratosDigitais, configuracoes |
| Vendedor legado | dashboard, clientes, notificacoes, chatInterno, vendas, solicitacoes, indicacoes |
| Supervisor legado | dashboard, notificacoes, clientes, chatInterno |
| Financeiro legado | dashboard, contas, solicitacoes, caixas, fornecedores, relatorios, auditoria, chatInterno, configuracoes |
| Auditor legado | shell, filtros, logs/eventos e abas |
| Captador legado | shell, gerenciar leads, relatórios, criar lead |
| Usuário Íntegro | shell e áreas internas carregadas por JS |

64 destinos estáticos × 4 larguras (320/390/412/1440) = 256 combinações de inspeção no Chromium, removendo scripts externos e exibindo somente a marcação isolada de cada rota. 246 tinham área renderizável; 10 combinações correspondiam a superfícies vazias/legadas/dinâmicas (conciliação, recuperação, supervisão). Nenhuma largura global extravasou. Faixas horizontais intencionalmente roláveis devem ser diferenciadas de recortes. Corrigido o botão de nova venda legado (posição fixa) e criação móvel visível sem rolar a faixa.

## Submódulos e formulários dinâmicos — mapa de famílias
| Família | Superfícies e formulários | Verificação |
| --- | --- | --- |
| Plataforma | Cliente Íntegro PF/PJ, usuários/convite, departamentos, planos, logs, relatórios, configurações | Fonte e shell; não executada criação real |
| Clientes/Leads | Consultar, gerenciar/captar, relatórios, criação PF/PJ, referências/endereço/banco/documentação, Cliente 360 (resumo/vendas/parcelas/pagamentos/visitas/histórico), importação, atendimento, filtros, recuperação/acordos | Fonte; fluxo supervisor filtro/detalhe real isolado; ações vendedor/captador reais em markup |
| Operação | Cobranças (pagamento/não pagamento/correção), vendas/renovação/cancelamento; caixa abertura/revisão/reabertura/fechamento, detalhes; transferências, aprovações, gestão equipes | Fonte e regressão; fluxo transacional não reexecutado em produção |
| Financeiro empresarial | Visão geral (cards/lista/calendário), lançamentos, categoria, pagar/receber, comprovante, edição/estorno/cancelamento, recorrência, lembrete, cadastros, aprovações, relatórios/exportação | Fonte, contrato e regressões; nenhuma baixa real |
| Financeiro operacional | Resumo, aprovações, lançamentos, caixas, divergências/conferência, histórico, relatórios | Fonte e regressões de navegação |
| Configurações | Empresa, usuários/permissões, catálogos, regras, perfis, conta/segurança, sessões | Fonte e testes de navegação/permissão |
| Comunicação/auditoria | Chat, notificações (lista/filtros/lixeira/ações), auditoria (logs e detalhes) | Fonte, contrato e regressões; notificação real mantida sem alteração JS |

Perfis gerente/administrativo: herdam o Master Local conforme permissões atribuídas; nenhum menu foi ativado à força. A cobertura técnica não substitui login autenticado em cada função personalizada, histórico real, aparelho físico ou operação de gravação. Formulários condicionais e subrotas só comprovam comportamento real quando o teste exerce a respectiva entrada JS. Não se declara 100% homologado.

## Correções específicas comprovadas
- Supervisor legado: .cliente-modal-head de filtro e atendimento usava cabeçalho branco. Aplicada mesma inversão laranja/diagonal azul, título central, fechar funcional, foco de campo laranja, sem trocar handlers.
- Vendedor e captador: criar cliente/lead usavam fundo laranja com texto branco de baixo contraste, ou recebiam estilo de aba. Primário explícito com texto navy, estado escolhido e disabled distintos; em mobile, botão fora da rolagem horizontal, caixa de ação visível. Ajustada posição do botão flutuante Nova venda sem mudar regra de exibição.
- Demais componentes mantêm #250; sem transformar ícones, opções, botões destrutivos ou estados financeiros em ações primárias.

## Reproduzir regressões
python scripts/validate-ds01-visual.py --chromium /caminho/chromium (oito shells).
python scripts/validate-ds01-legacy-visual.py --chromium /caminho/chromium (Playwright e lxml; usa entradas de filtro/detalhe Supervisor e markup real das ações de vendedor/captador).

Complemento dinâmico: Gestão de Equipes reexecutada no conjunto integrado em 4 larguras com casos fictícios. Recuperação de Crédito aberta pela entrada JS e lista real com caso fictício; cabeçalho de detalhes branco/sem degradê comprovado, corrigido com o token DS-01 e foco do editor. Regressão de entrada/fechamento em 4 larguras incorporada ao script legado. Conciliação permanece tela legada fora do menu; não foi reativada.
