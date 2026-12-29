# ÍNTEGRO — contrato visual único DS-01

Referência: atlas visual de 25/12/2026 e atualização aprovada da paleta financeira. O padrão é transversal, independente do cargo, preservando fluxos, permissões, status, formatação monetária e informações necessárias à operação.

## Cobertura e critérios

| Grupo do atlas | Fonte compartilhada / critério de aceite | Evidência atual |
|---|---|---|
| Identidade e tipografia | Tokens DS-01 (marinho, laranja, neutros); títulos legíveis e coerentes | Base comum nos oito HTML; auditoria de títulos reais ainda necessária |
| Botões e ações | Primário laranja, secundário neutro, variante semântica e foco; não sobrescrever abas ou controles específicos | Testes de tokens/estados DS-01; abas verificadas visualmente |
| Formulários | Um contorno por campo, foco laranja, contraste e resposta de erro, escala mobile | Campo simples e seis composições verificados por contrato; teclado físico pendente |
| Status | Verde/azul/amarelo/laranja/vermelho e neutro conforme regra de negócio | Testes semânticos existentes; não deduz status de cliente por aparência |
| Busca, filtros e abas | Busca composta sem borda dupla; aba selecionada creme #FFF1E0 com texto #13263E e indicador inferior #FF8A00; inativa #F1F5F9 com texto #50647A, sem sombra; gaveta com degradê marinho #11233D → #071428, faixa diagonal laranja #FFB25C → #FF8A00 no canto direito, títulos brancos e controles marinho/branco com contraste AA | Contrato DS-01.6 em 32 combinações |
| Indicadores | Paleta DS-01.1 por categoria, números marinho, sem saturação | Testes financeiros; vendedor autenticado na revisão #195, master local em homologação anterior |
| Cards de registros | Identidade legível, faixa semântica, ações acessíveis, sem IDs técnicos | Vendedor na revisão #195; restante precisa conferência de superfície real |
| Caixas compactos | Resumo compacto e expansão sem mudar status/posição | Regressões da jornada de equipe já existentes; verificação física pendente |
| Tabelas | Cabeçalho legível, conteúdo/ações acessíveis e rolagem contida | Base comum e verificações de navegação anteriores |
| Gavetas e confirmação | Cabeçalho, ações, filtros, foco e close padronizados | Dois cabeçalhos de filtro exercitados em todos os shells |
| Feedback e estados | Alerta semântico e carregamento sem piscar | Testes DS-01 e regressão de atualização |
| Mensagens e notificações | Conversas, voltar, entrada de texto e foco | Testes existentes; teclado físico pendente |
| Composição desktop/mobile | Título central quando aplicável, menu responsivo, sem recorte | Auditoria de navegação anterior e refino vendedor #195; ainda não equivale a aceite visual completo |
| Homologação | Nenhum módulo é declarado visualmente concluído sem evidência | Separar teste de contrato, tela autenticada e aparelho físico |

## Regra de evolução

Componentes novos devem consumir a camada de tokens e variantes existente, sem criar outra paleta. Corrigir conflitos de componentes compartilhados em `css/integro-ds01.css`, não copiando a regra em cada módulo. Manter as adaptações de geometria e semântica exclusivamente onde são indispensáveis ao fluxo. Não mudar permissões, dados, callbacks, visibilidade ou fórmulas para obter uniformidade.

Verificação automática: `npm test` cobre o contrato estático. `scripts/validate-ds01-visual.py` carrega a ordem real de estilos de cada painel, sem scripts e sem Firebase, e verifica seis classes de busca, oito grupos de abas, duas gavetas, campo simples e foco/erro em 320, 390, 412 e 1440 px. Deve rodar em PRs de CSS/HTML; resultado separado de teste funcional em login real e de aparelho físico.

Com Playwright Python instalado:
```sh
python scripts/validate-ds01-visual.py --chromium /caminho/para/chromium --output /tmp/ds01-result.json
```

Os oito shells são Master Global, Master Local (também utilizado por gerente e administrativo), Vendedor, Supervisor, Financeiro, Auditor, Captador e Usuário ÍNTEGRO. Variantes de acesso não autorizam leitura de outros tenants. O teste não certifica todas as telas dinâmicas nem a usabilidade de cada operação: é uma garantia objetiva dos componentes transversais exercitados.

## DS-01 — governança de componentes, prevenção de regressão (28/12/2026)

O atlas aprovado é obrigatório para novos destinos e para mudanças de um componente compartilhado. Antes de criar uma classe ou regra por tela, reutilize a família abaixo, valide a semântica e, se necessário, altere a família uma única vez. Não se infere status, valor, permissão, data ou comportamento pela cor. Uma tela específica só recebe exceção se for indispensável ao fluxo (por exemplo, central de notificações com duas ações, calendário, tabelas, aprovação e formulários com pé fixo).

| Componente | Regra compartilhada estável | Cobertura de regressão |
|---|---|---|
| Cabeçalho principal | faixa marinho/diagonal laranja, título no eixo central, menu posicionado sem sobreposição | contrato de oito shells e ficha vendedor |
| Gaveta/modal secundário | marinho/diagonal laranja, título branco; título inteiro central, X 44px, menu da tela de fundo oculto só em estado aberto; ações próprias preservadas | famílias reais de Master Global/Local, Auditor, Captador, Financeiro, Vendedor, importação, supervisão, recuperação, notificações, filtros; ficha com nome longo |
| KPI e card de registro | Executivo 01, valor marinho destacado, paleta semântica por indicador, faixa lateral e estado não confirmado; uma coluna de KPIs mobile, grade desktop | seis cards reais do Dashboard Master Local; cards de contas/expansão de Visão geral; testes semânticos já existentes |
| Toolbar e gaveta de filtros | pesquisa geral única na tela; filtro específico distinto preservado; aplicar combina; cancelar não muda; botões 44px e mobile compacto | sete consultas reais, quatro larguras |
| Formulários e campos | contorno único, foco âmbar, abas creme selecionadas, texto legível, feedback sem confirmação antecipada; teclado não encobre o campo | ficha Master Local com foto/edição/erro/retry; cadastro vendedor com documento, referências, bancários, anexos e viewport reduzida |
| Tabela e listas | wrapper sem rolagem vertical aninhada quando a lista mobile usa cards; paginação e última ação alcançáveis | consulta real com 58 clientes fictícios, 20/40/58 e último perfil clicável; touch CDP em 320/390/412 |
| Botões/abas/status | primário com identidade, ações destrutivas/positivas semânticas, bloqueio e somente leitura preservados; ativa #FFF1E0 com indicador #FF8A00 | contrato transversal oito shells, ações financeiras e permissões fictícias |
| Feedback | loader central, estado vazio legível, valor desconhecido representado por “—”, não por zero fictício | carregamento real e vazio de auditoria, valores do Dashboard, feedback de ficha |
| Acessibilidade | foco, nomes dos controles, alvos 44px, retorno ao fechar; não apagar texto, não duplicar ação | contrato e jornadas reais, com exceções explicitamente documentadas |

### Gate visual único de PR

`scripts/run-ds01-visual.py` é a entrada única: roda dez suítes, 148 combinações previstas, em Chromium 320/390/412/1440; cada fixture carrega código/CSS do repositório, usa dados fictícios e aborta rede externa. As suítes não usam credenciais, Firebase de produção ou ações irreversíveis. O runner recolhe logs/artefatos e relatório por suíte; falha, timeout ou artefato ausente reprova o gate, sem retry que mascare regressão.

Rodar localmente com o Chromium já instalado:
`python scripts/run-ds01-visual.py --chromium /caminho/chromium --output /tmp/ds01-visual-result`

O workflow existente Contrato visual DS-01 agora inclui alterações HTML, CSS, JavaScript gerador de interface e scripts de testes. Não duplica a suíte no deploy de produção nem altera permissões/segredos: revisar resultado do PR em sua revisão exata antes de aprovar publicação. O runner usa apenas Playwright e lxml, navegador instalado uma vez. Os testes antigos de formulário/financeiro foram sincronizados com **abas creme**, **quatro cards prioritários** e **três controles da barra** aprovados, mantendo testes de máscara, duplicidade, anexos, teclado, expansão, busca e permissão.

Essa cobertura é de invariantes transversais e jornadas representativas. Não é uma homologação autenticada de cada combinação de cargo/permissão, nem teste físico de teclado, câmera, rede, Safari/Android ou toda condição financeira. Aquelas verificações continuam separadas; não declarar “100%” sem evidência. Novos defeitos reproduzidos pelo operador entram nesta suíte em sua família de componente antes do próximo release.
