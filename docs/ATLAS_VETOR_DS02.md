# ÍNTEGRO — DS-02 Atlas + Vetor

Aprovado pelo proprietário em 29/12/2026 após as pranchas de 16 telas mobile/desktop. O DS-02 é acabamento transversal sobre a fundação DS-01, não uma reconstrução dos módulos.

- Marca: azul #071428 / #11233d, laranja #ff8a00, tela branca, borda #dce4ee.
- Cabeçalhos centrados e gavetas em azul com linha laranja; aba ativa laranja com texto azul escuro; aba inativa branca.
- Vetor: métricas semânticas com fundo suave, faixa lateral, tipografia numérica; carteira em azul com detalhe dourado. Desktop com três colunas quando há espaço, mobile com uma por linha.
- Atlas: formulários com campos brancos, cantos de 8 px, seções delimitadas com detalhes laranja; tabelas discretas, relatórios claros e indicadores com faixa superior.
- Cobranças: os comandos existentes **Pago** e **Não pago** continuam independentes, verde/vermelho, com estados ativo/inativo/desabilitado e ações originais. Não substituir por Cobrar. Preservar parcela prevista, saldo devedor, pago no dia e progresso.
- Caixa: demonstração por adição/subtração, resultado azul; não alterar cálculo ou autorização de fechamento.
- Clientes: ficha 360 com saldo devedor destacado e demais dados, abas, aprovações e histórico preservados.
- Financeiro: Pago hoje verde, Vence hoje laranja, Próximos 7 dias cinza, Vencido vermelho; cartões mobile uma coluna, desktop duas. Exportações, filtros e permissões intactos.
- Cobertura: master global, usuário Íntegro, master local e perfis unificados, vendedor, supervisor, financeiro, captador e auditor. Login preserva fluxo/identidade de acesso.

A camada é carregada depois dos estilos existentes em cada rota. Mockup não é autorização para remover controles ou informações úteis que não aparecem na ilustração. Nenhuma alteração de Firebase Rules, Functions ou dados reais.

## DS-02.1 — revisão estrutural após feedback de 29/12

A primeira entrega não substituiu suficientemente a aparência antiga. O CSS aplicado depois da montagem dos módulos e seletores legados muito específicos continuavam vencendo parte das regras. A revisão usa uma camada CSS de precedência explícita para os componentes reais (inclusive conteúdo montado depois do login), reorganiza o shell desktop, a identificação das cobranças/vendas, a ficha de cliente e o formulário real de cadastro, e retira wrappers decorativos sem descartar dados.

- Cabeçalhos navy com filete laranja, navegação e ações de notificação reutilizando controles existentes; nenhum novo acesso ao Firebase.
- Formulário do vendedor: documento primeiro, identificação/contato demarcados e todas as etapas existentes preservadas.
- Cards existentes: valores com contraste adequado, detalhes compactos, status semântico, dois botões Pago/Não pago independentes.
- Financeiro: prioridades em duas colunas no desktop e uma no mobile, ficha/relatórios e filtros com superfícies planas.
- Os oito painéis carregam a mesma versão, com cache-bust e a mesma lógica de navegação. O contrato de renderização acrescenta 16 combinações dos HTMLs reais e injeta deliberadamente CSS legado conflitante depois da folha aprovada.
- Fixtures usam dados fictícios, isoladas do Firebase. Não equivalem a homologação autenticada integral em dispositivos físicos. Aceite visual do proprietário permanece pendente.

## DS-02.2 — consolidação das fontes, sem tema concorrente

As folhas que continham o desenho Executivo/DS-01 foram migradas diretamente para os tokens Atlas + Vetor (não apenas cobertas com uma nova regra): paleta sólida das métricas, abas laranja e brancas, raios 8/10 px, superfície branca e cabeçalhos navy com filete horizontal. Foram retiradas dez declarações de ornamento diagonal nos cabeçalhos de dashboard, clientes, cobrança, chat, caixas e perfis dedicados. Os cartões de Master Global e Master Local tiveram seus fundos antigos substituídos na própria fonte. Os arquivos continuam existindo como compatibilidade de seletores, geometria responsiva, acessibilidade e estados, e não como opção de tema antigo. Os caches das folhas alteradas têm uma nova revisão. O teste de fonte rejeita reintrodução das diagonais/degradês legados conhecidos; o teste de navegador protege contra estilos tardios e valida navegação e gavetas.

Não se deve apagar as declarações de dimensões, visibilidade, foco, desabilitado, animação de estado e acessibilidade para remover estética antiga. Nenhuma alteração de lógica ou de dados.

## DS-02.3 — migração por telas reais (30/12)
- 73 entradas dos oito HTMLs (146 combinações mobile/desktop) declaradas e exercitadas sem autenticação, com componentes de gestão compartilhados. Esta matriz não é prova de que todas as interações de cada submódulo foram homologadas com usuários reais.
- Master Local: identidade real e hierarquia das linhas de Clientes, Vendas e Leads; fichas de Recuperação com avatar e valor, relatórios, grupos de configuração e gavetas; cards financeiros expandem como componente único com seus registros, preservando acesso, valores, filtros e handlers.
- Os outros painéis herdam os componentes de origem e seus cabeçalhos são vinculados à rota em uso. Nenhum dado real, política, regra financeira ou botão de pagamento alterado.
- Login, load e logout ficam fora deste lote visual; novas pranchas devem ser aprovadas antes de integração.

## DS-02.5 — fonte visual única e revisão transversal (30/12)

- Atlas + Vetor é o único padrão de produto. Consolidados, na ordem de cascata original, os quatro arquivos compartilhados de controles, cores semânticas, cards e abas em `css/integro-atlas-vetor-base.css`; oito painéis importam a fundação uma única vez e `css/integro-atlas-vetor.css` contém a camada final de composição (login usa apenas a camada aplicável).
- Retirados os cinco arquivos de apresentação antigos, inclusive a folha mobile sem referência. Mantidos nomes históricos de tokens/classes usados por componentes e testes, comportamento, geometria responsiva, foco, status semântico e acessibilidade; não são opções de tema.
- Revisão de entrada de 73 rotas (72 utilizáveis + Conciliação técnica retirada), 390/1440: inspeção de botões e campos visíveis, alvo de toque das abas e atalhos. Identificadas abas Dashboard e Clientes com 34–38 px e atalhos Global/Calendário financeiro menores; padronizado mínimo de 44 px, mantendo links secundários de 40 px. O teste da rota verifica as alturas e alinhamento dos cabeçalhos. A suíte de jornadas também cobre gavetas, filtros, cadastro e edição de cliente, detalhes financeiros, cobranças e estados de carregamento/vazio.
- Arquivos históricos de documentação, componentes funcionais e auditoria não são removidos. Testes por fixtures, sem sessão de empresa nem gravações reais; a cobertura dos fluxos gerados a partir de dados depende das jornadas específicas e homologação no dispositivo. Não afirmar 100% de aceite físico.

## DS-02.6 — estados ativos e formulário real de Configurações
- Corrigidos estados concorrentes (azul ou âmbar pálido) em abas de Configurações, subtabs operacionais, Usuários/Equipes/Cargos, Aprovações e Ficha do cliente: seleção âmbar #ff8a00 e texto marinho #071428, mantendo ações de confirmação em azul. Acessos sem permissão e desabilitados mantêm seus bloqueios.
- Exercitado o módulo real de Configurações com serviço fictício, onze seções em 320/390/1440, incluindo navegação dos três subfluxos Usuários/Equipes/Cargos, visibilidade exclusiva e ausência de transbordamento horizontal. 33 combinações; não equivale à aplicação de alterações em uma empresa real.
