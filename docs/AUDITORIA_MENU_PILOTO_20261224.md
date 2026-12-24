# Auditoria de superfícies e fluxos — 24/12/2026

**Base de produção auditada:** `3c8bb48ba7b8c71ae4f0b73cb6ed7bdad1da2725`.

## Método e limites

- Navegação autenticada pelo HTML oficial (login, menus e submenus), com Chromium em 1440 e 390 px; dez perfis fictícios: Master Global, Master Local, Gerente, Supervisor, Financeiro, Administrativo, Vendedor, Auditor, Captador e Usuário ÍNTEGRO.
- Auth, Firestore e Storage exclusivamente em emuladores de um projeto demo. As funções callable foram invocadas pelo código real do repositório através de um adaptador HTTP local que valida o token do Auth emulado; nenhuma chamada de produção. A rede externa foi bloqueada no navegador (inclusive fontes remotas), permitindo reproduzir a perda de ícones.
- Foram concluídas 149 verificações de navegação desktop na rodada inicial e 150 verificações mobile após correções, incluindo as diferentes abas de uma mesma área; cinco tentativas mobile exigiram reexecução; os retestes focados de Master Local e Gerente em 390 px concluíram 59 de 59 acessos. Em 320 px foi encontrada a duplicidade de ferramentas do Financeiro e preparada a correção. Contagens não são número de módulos homologados. Revisão visual e presença de controles não substituem teste de persistência de cada operação.

## Inconsistências reproduzidas e correções do lote

| Área | Evidência | Correção |
|---|---|---|
| Menu Captador | Ao sair da Captação, o perfil não tinha item para voltar. | Expor a rota já autorizada em seu menu, sem liberar Vendas ou clientes de outra equipe. |
| Leads | Gerente, supervisor e administrativo tinham duas opções de Leads; uma permanecia na consulta de clientes. Também aparecia para perfis sem acesso de captação. | Um único atalho de Captação para perfis autorizados; Master Local preserva sua área de gestão. |
| Auditor | Selecionar Usuários, Ledger, Caixas, Vendas e Leads podia permanecer em Logs. | Acionar a aba real do módulo, com título e seleção imediatos mesmo enquanto consulta. Seis abas distintas foram observadas no mobile, com dados prontos e somente leitura. |
| Configurações | Integrações exibida sem ações e sem conector homologado. | Retirar do piloto até o conector ser definido; atalhos antigos retornam à Empresa. Não ativar integrações ou cobrança. |
| Usuários e permissões | Largura interna de cerca de 749 px numa tela de 390 px, texto e botões cortados. | Limitar o grid ao espaço disponível; a tabela e abas conservam rolagem própria. |
| Cargos | A opção abria seção legada separada e podia ficar sem cabeçalho após mover o cartão para Configurações. | Usar a estrutura integrada de Usuários e Permissões, preservando autorização. |
| Financeiro empresarial | O grid de relatórios exigia no mínimo 350 px mesmo em áreas internas menores; catálogo exigia 320 px. | Colunas podem encolher até a largura disponível. |
| Financeiro empresarial (duplicidade) | Em 320 px, a barra premium legada sobrepunha busca, filtros, exportação e lançamento aos controles oficiais, cortando botões. | Preservar a consulta oficial e a barra única. KPIs oficiais prevalecem; o legado continua como fallback. |
| Ícones | Quando Google Fonts não carregava, nomes de ligaduras apareciam por cima dos botões e faziam várias telas excederem a largura. | Fonte Material Symbols Rounded estática hospedada no ÍNTEGRO, ligaduras contidas e CSS versionado para os oito painéis. Fonte oficial Apache-2.0 (`assets/fonts/LICENSE-material-symbols.txt`). |

Fonte dos ícones: [Google Fonts Material Symbols](https://developers.google.com/fonts/docs/material_symbols), Rounded v392, WOFF2 estática, SHA-256 `70e671f2cd4a02ee74044656693b7b1d4fd099d3d345a1d81d64c5fc66b6088d`.

## Estado para o lançamento

- **Núcleo operacional** — cadastro, convite, caixa, venda, cobrança, baixa, encaminhamento de inadimplentes, renegociação, transferências e fechamento: os testes integrados existentes exercitam o núcleo com fixtures; ainda requerem confirmação do fluxo real com os perfis autorizados no aparelho físico.
- **Superfícies avaliadas** — Global/clientes/usuários/departamentos/planos/relatórios/logs; operação e dashboards; clientes/leads/recuperação; caixa operacional (lançamentos, aprovações, resumo, conferência, divergências, relatórios, auditoria); financeiro empresarial (visão geral, lançamentos, calendário, fornecedores, cadastros, lembretes, relatórios, aprovações, histórico); parâmetros, perfis e segurança; conta e comunicação. A abertura de uma tela não comprova cadastro/edição/estorno/relatório de ponta a ponta.
- **Não comercializar como concluído** — Integrações externas, pagamento de assinatura (provedor não escolhido), contrato digital/monitoramento de campo/documentação reservada no HTML legado. A existência de um contêiner HTML não prova implementação. Verificar que nenhuma rota legada sem fluxo é oferecida nos menus efetivos antes de liberar cada extensão.
- **Portões restantes** — homologação física Android/iPhone, cobertura de todas as ações internas por perfil e permissão (inclusive nestes submenus), ativação/restore de backup real autorizados e documentos comerciais com aceite. Apenas dados fictícios foram usados nesta rodada; nenhum saldo real foi alterado.

## Testes de ação após a navegação

- Master Local: os nove submenus do Financeiro Empresarial foram acessados em 320 px sem extrapolar a área útil após retirar a duplicidade legada. Cadastro de fornecedor fictício pelo formulário oficial persistiu e apareceu na consulta.
- Usuário interno com delegação fictícia de Atendimento do Piloto: 12 acessos de menu, 6 por viewport (desktop e mobile), concluídos, incluindo o formulário de novo cliente e a área de cadastros. O teste não enviou convite a pessoa real.
- Captação: foi reproduzida uma falha real de gravação. O formulário enviava os campos em `dados`, enquanto o serviço esperava propriedades no argumento principal; a indicação aparecia sem nome e telefone, apesar da mensagem de sucesso. A correção normaliza o envelope legado, impede criação de cliente sem identificação, envia a carga correta e não afirma atualização da lista quando ela não pôde ser confirmada. No Chromium mobile (390 px), o cadastro fictício foi salvo, apareceu na aba Gerenciar leads com o nome preenchido e retornou confirmação de sucesso. Os dois novos testes de regressão verificam o vínculo/contato e bloqueiam gravação vazia. Nenhum registro real foi criado ou reparado.
