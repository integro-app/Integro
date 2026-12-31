# ÍNTEGRO — CONTROLE OFICIAL DE FECHAMENTO DOS MÓDULOS

### 26/12/2026 — M12: acabamento dos cards expandidos (em homologação)
- Nome da equipe como link textual direto, sem aparência de botão ou grupo cinza, preservando navegação por clique/teclado. Situação, data e última sincronização dividem a mesma linha; detalhes e menu ficam junto ao nome. Contagem de caixas no histórico dentro do indicador de caixa.
- Subtotais de caixa inicial, carteira inicial e vendas não são mais mini-cards coloridos (evita classificador DS-01 em elementos div filhos). Recolhido inclui Pretendido, com base no indicador previsto do modelo confirmado; falta de dado é explicitada. Gastos e retiros compartilham um único card, com soma e composição separada; se qualquer componente faltar, a soma não é exibida como zero. Nenhuma mudança de cálculo de saldo ou regra financeira.
- 92 testes locais focados, 91 scripts inline e nove telas HTML; Chromium com renderização real, CSS e classificador DS-01 aplicados, dados fictícios em 320/390/412/1440 px. Sem overflow interno, sublinhas transparentes e card de saídas único. Publicação e teste físico pendentes.

### 26/12/2026 — M12: abertura rápida de jornada e detalhe individual (em homologação)
- A jornada exibe a estrutura imediatamente enquanto o histórico é reconfirmado; antecipa os registros dos caixas já verificados do dia conhecido. Consultas independentes de carteira e vendas vinculadas executam em paralelo. A ficha individual reaproveita fotografia integral confirmada há menos de 30 segundos, no mesmo contexto e caixa, identificada como última consulta enquanto revalida no servidor. Nenhum valor parcial é tratado como zero; ações financeiras ficam indisponíveis até a confirmação.
- Leituras simultâneas do mesmo detalhe compartilham a requisição; consultas físicas idênticas do supervisor são deduplicadas dentro da requisição. Para caixa autenticado e conhecido, registro e documento do caixa são consultados em paralelo; se situação, vínculo ou versão mudar, descarta a antecipação. Atualização estrita após fechamento não reaproveita leitura anterior. Troca de usuário/empresa invalida a resposta.
- Padrão para próximos refinamentos: entrada visual imediata, dados oficiais em prioridade, consultas independentes paralelas, sem duplicação, distinção clara de atualização e confirmação, falha explícita em vez de zero e escopo de sessão obrigatório; medir cada fluxo antes de alegar tempo real.
- Regressões de jornada e detalhe, troca de sessão, fechamento durante leitura e deduplicação em base simulada; nenhuma alteração de saldos, dados, regras ou layout aprovado. Latência da rede física ainda não aferida; CI, publicação específica e aceite físico pendentes.

### 26/12/2026 — M12: refino da ficha individual de caixa (em homologação)
- Identificação com equipe, responsável, situação e data, seleção de caixas anteriores, quatro KPIs em paleta DS-01.1, desempenho de cobranças e seções de composição, carteira e auditoria. Ações de abertura/fechamento/reabertura/revisão agrupadas em Opções do caixa; baixa em revisão em destaque. Valores e regras preservados.
- Aba Movimentações com pesquisa local, classificação, contagens por tipo, ordem recente, estados, datas da jornada/registro e cartões no celular; tabela no desktop. Cada registro continua vinculado ao caixa confirmado. Nenhum dado ou regra alterado.
- 111 regressões focadas; Chromium confirmou Resumo e Movimentações em 320/390/412/1440 px com dados fictícios, sem overflow, KPIs visíveis e ações acessíveis. 91 scripts inline e nove telas HTML válidos. Publicação e validação física pendentes.

### 26/12/2026 — M12: indicadores de jornada visíveis e acesso direto à revisão (em homologação)
- A ação de detalhe dos indicadores ocupava toda a superfície dos três cartões por posicionamento absoluto, ocultando o conteúdo com a camada global de botões. Agora chevron limitado a 36×36 px, conteúdo e contraste preservados, clique no cartão mantido e botão acessível. Chromium com renderizador e CSS reais (dados fictícios) confirmou antes sobreposição e depois títulos/valores visíveis em 320/390/412/1440 px.
- Revisão de caixa disponível em Ações, menu do cartão e na jornada selecionada; candidatos confirmados pelo servidor, escolha individual se houver múltiplos e justificativa/auditoria existentes. Histórico mostra data do caixa, momento de registro e alerta de data operacional divergente, sem reclassificar registros nem alterar saldos.
- 110 regressões focadas aprovadas, 91 scripts inline e 9 telas HTML válidos. Publicação e validação física pendentes.

### 25/12/2026 — M12: revisão gerencial com consulta do vendedor e baixa auditada (candidato)
- Em revisão, o vendedor tem sessão válida e consulta o caixa selecionado, mas as gravações via Firestore/Storage e callables mutáveis são bloqueadas. O bloqueio é transacional no perfil canônico, uma revisão por vendedor, motivo obrigatório e histórico/log a cada início e encerramento; sem reabertura ou modificação do saldo pela mudança de modo.
- Master Local, gerente e supervisor autorizados, restritos ao tenant/equipes, podem consultar clientes/vendas ativos do vendedor em revisão e registrar parcela, valor ou quitação confirmada no caixa vigente do vendedor. Cada ajuste informa o identificador e a data do caixa de origem, motivo, executor, parcelas e valor; fechamentos anteriores permanecem intactos. Sem caixa atual aberto, a operação é bloqueada até abertura/reabertura gerencial correspondente às regras do dia. Política de aprovação de quitação permanece aplicável.
- Modo revisão integra o painel consolidado (rota do vendedor), painel legado e sessão; faixa lateral laranja na listagem. Testes de regressão do bloqueio, consulta, histórico, escopo, idempotência e fluxo financeiro de revisão adicionados. Publicação dependente de auditoria integrada, emuladores e autorização; sem ativar revisões ou alterar dados reais.

### 25/12/2026 — M12: nome livre e faixa lateral por situação (em homologação)
- Título clicável diretamente no cabeçalho, sem contêiner de mini-card; status à esquerda seguido da data na segunda linha. Verde aberto, vermelho fechado, laranja conferência/parcial; faixa neutra quando indefinido, independente de foco/expansão. Metadados e quatro KPIs preservados; nenhuma mudança financeira.
- 108 testes focados aprovados, 91 scripts inline e nove telas HTML íntegros. Chromium local indisponível; aceite visual físico pendente.



### 25/12/2026 — M12: abertura e reabertura coerentes com a jornada (em homologação)
- Abertura de nova jornada fica visível e desabilitada quando o dia já está fechado ou todos os vendedores já têm caixa. Jornada parcialmente aberta conserva a abertura apenas de vendedores sem sessão, com pré-conferência transacional. Dia anterior aberto, divergência pendente e jornada futura bloqueiam nova abertura. Usa calendário São Paulo e histórico confirmado.
- Nova ação para reabrir os últimos caixas fechados nas equipes selecionadas e no detalhe. Mostra responsáveis/datas, exige motivo, confirma o documento REABERTO e o ID de auditoria, trata já reaberto e falhas parciais. Backend já impede nova abertura para a mesma data e reabre apenas a última sessão, com motivo, trilha e log. Nenhuma alteração nas regras ou documentos reais.
- 108 regressões focadas: seleção, dia já utilizado, parcial, novo dia, pendência anterior, motivo obrigatório, cancelamento sem escrita, reabertura auditada e confirmação remota simulada. Publicação e aceite físico pendentes.


### 25/12/2026 — M12: cabeçalho dos cards de equipe (em homologação)
- Nome da equipe sem fundo de mini card, ao lado da seleção. Data e status luminoso na segunda linha; ações continuam à direita. Nome longo pode quebrar a linha sem colidir com os indicadores. Mantidos quatro KPIs, expansão, seleção e navegação do card.
- 85 verificações focadas aprovadas; aceite visual em dispositivo e publicação pendentes. Sem alteração nos dados ou regras.


### 25/12/2026 — M12/M02: consolidação do saldo de caixas abertos e encerrados (em homologação)
- Corrige o Dashboard que descartava os caixas fechados. Uma fotografia confirmada da coleção de caixas no tenant inclui sessões abertas e encerradas, seleciona uma sessão por responsável e usa o saldo oficial do fechamento. O modo padrão usa a última data disponível; saldo final anterior de responsável sem sessão mais recente pode ser incluído com indicação, sem misturar movimentos de datas diferentes. Filtro manual restringe sessões e movimentos ao intervalo escolhido; caixa antigo ainda aberto permanece em aviso.
- Preserva zero confirmado e identifica saldo ausente, duplicidades e divergência não aceita como conferência pendente, nunca como zero. Consulta do saldo limitada a 3.500 documentos por empresa; acima desse limite, ou se a consulta falhar, exibe pendência em vez de total parcial. Sessão do vendedor e documentos reais não alterados.
- Simulação dos números relatados: Norte R$ 358, Sul R$ 372, total R$ 730; carteira R$ 5.670, recolhido R$ 730 e vendas R$ 1.300. 139 testes focados aprovados, incluindo encerramento simultâneo, isolamento, zero, alias e histórico. Publicação e aceite físico pendentes.


### 25/12/2026 — M12: jornada mobile e nomenclatura financeira (em homologação)
- Os botões sobre indicadores da jornada permanecem transparentes, com foco visível. Lista mobile de movimentos usa três linhas: tipo/valor, cliente/descrição, data; remove posicionamento absoluto que encobria nomes. Desktop preservado. A consulta de clientes conclui independentemente da recuperação de crédito, com guarda de contexto.
- Os rótulos de pagamentos de clientes ficam “Recolhido” nas telas operacionais, sem renomear campos financeiros ou IDs. Recolhimento de dinheiro do caixa é uma saída distinta; no fechamento, o card único Retiros reúne retirada e recolhimento de caixa, com discriminativo se houver, e o card Recolhido mostra somente pagamentos. Nenhum saldo, cálculo do servidor ou registro real modificado.
- 114 regressões focadas aprovadas; integridade e sintaxe HTML verificadas. Sem homologação visual em dispositivo físico.


### 25/12/2026 — M12: indicador luminoso do status de caixa (em homologação)
- A lista de caixas, jornada e estados da tabela passam a exibir texto com ponto luminoso, sem fundo de mini card. Aberto em verde, fechado em vermelho e parcial/em conferência em laranja ÍNTEGRO. Animação suave apenas no halo; respeita a preferência por movimento reduzido.
- Estado operacional, seleção, cor lateral, consultas e valores preservados. 86 testes focados aprovados; homologação visual no aparelho e publicação pendentes.


### 25/12/2026 — M03: confirmação de saída transversal (em homologação)
- Os oito painéis carregam o diálogo de logout compartilhado. O botão Sair pergunta “Deseja encerrar a sessão?”; Não cancela sem alterar a sessão, Sim exibe loading antes do encerramento, impede reentrância e redireciona após o logout confirmado.
- Limpeza local e encerramento remoto existentes preservados; expiração e bloqueio operacional continuam autônomos. Se houver falha após confirmação, permite repetir a saída, sem retornar à sessão potencialmente revogada.
- 127 regressões focadas aprovadas, incluindo quatro novos cenários de contrato/fluxo; integridade das nove telas e sintaxe dos 91 scripts inline aprovadas. A validação visual em Chromium ficou indisponível nesta execução; aceite físico e publicação pendentes.

### 25/12/2026 — M02/M12: saldo e vendas do Dashboard pelo caixa operacional (em homologação)
- Corrige fotografia congelada dos caixas abertos: observação autenticada por tenant e status enquanto Dashboard está ativo, com descarte ao sair/trocar sessão. Resposta de servidor atualiza saldo sem escritas; falha de conferência não é apresentada como zero definitivo.
- Venda/movimento vinculados a caixa pertencem à sua data operacional, não à data de registro/edição. Total, composição, ranking e gaveta respeitam a seleção. Teste sintético: dois caixas abertos, R$ 0 e R$ 1.300, e vendas de R$ 3.300 vinculadas a jornada anterior, zeradas no período atual. Publicação e aceite físico pendentes.

### 25/12/2026 — M12: situação parcial de equipe (em homologação)
- Diagnóstico somente leitura: dois caixas distintos na mesma equipe/data, um fechado e outro aberto. O agregado anterior mostrava apenas Aberto. Agora mostra Parcial, identifica os responsáveis e mantém ações restritas aos caixas abertos. O saldo atual em jornada parcial exclui saldos de caixas fechados; valores históricos e demais indicadores preservados. Nenhum documento real alterado.
- Complemento: fechamento de caixa divergente com valor físico informado de zero e justificativa registrada; divergência aceita pelo backend pode ser tratada como caixa encerrado, mantendo documentos e trilhas. Botão de aceite exige justificativa, perfil autorizado e confirmação do servidor, e não duplica lançamento. Gatilho de teste em dados fictícios. Publicação e aceite pendentes.

### 25/12/2026 — DS-01.1: paleta semântica financeira (candidato para publicação)
- Decisão do proprietário: cada grupo monetário deve manter sua própria cor em todos os cards e minicards. Proposta inicial de cores saturadas rejeitada pelo proprietário. Revisão premium: Carteira ouro fosco #B2873E, Caixa azul ardósia #5275A5, Vendas lavanda #8270B6, Gastos rosa queimado #B96872, Retiros ameixa #A06A8F, Recebido/Recolhido verde sálvia #4D9472, Ingressos petróleo suave #508D91, Inadimplência cobre #B97841. Card principal com gradiente branco-matizado, faixa e ícone tonal, valores marinho; minicard suave na mesma família.
- CSS e marcação visual compartilhados nos oito painéis, com identificadores explícitos no dashboard Master Local, classes estáveis de caixas e movimentações e lista exata de rótulos dos componentes de indicadores. Cards adicionados/reutilizados são marcados localmente, sem consulta de dados, sem tocar status do cliente/caixa, badges, filtros, permissões, saldos, cálculos ou eventos. Login preservado.
- Evidências: 79 regressões direcionadas e 91 inline scripts; Chromium em 320/390/412/1440 px nos oito perfis (32 combinações), 7 cores em card cheio/compacto, dashboard e caixas com fixtures fictícias, alteração dinâmica de rótulo, registro comum não confundido com indicador, contraste dos minicards e faixa de status preservada. Nova revisão testada nas mesmas 32 combinações e preview desktop/mobile. CI e autorização de publicação pendentes; não houve teste em aparelho físico nem alteração de dados reais.

### 25/12/2026 — Design System DS-01 v1.0 (publicação autorizada)
- Atlas visual aprovado: paleta oficial (marinho #071428, laranja #FF8A00, canvas #F4F6FA), escala de controles e tipografia, estados semânticos, cards responsivos e exemplos de desktop/mobile. Camada `css/integro-ds01.css` carregada após o CSS existente nos oito painéis principais; preserva login/loader, navegação, caixa, permissões, APIs e dados; não substitui DOM nem esconde informações.
- Botões de ação com contraste e foco, campos de 44 px (16 px no celular) com validação e transição sem deslocamento, badge/alerta/superfície/tabela/gavetas e cabeçalho do chat. Dashboard Master Local: cinco KPIs marinho, inadimplência em laranja, ordem e acesso original; no mobile valor e rótulo na mesma linha mantendo progressos, detalhes e ocultação sem permissão. Minicards financeiros e status especializados mantêm semântica.
- Homologação: 75 regressões direcionadas, 91 scripts inline válidos, Chromium com CSS real dos oito perfis em 320/390/412/1440 px (32 combinações de componentes), cards reais do Dashboard Master Local com dados fictícios e permissão simulada, foco sem deslocamento, cores/estados e ocultação. Não equivale a homologação manual completa de cada fluxo ou aparelho físico. Publicação aguarda auditoria integrada e confirmação remota; nenhum dado real alterado.

### 25/12/2026 — publicação combinada de Aprovações e menu Movimentações
- Proprietário autorizou ambos os lotes; as políticas permanecem inativas por padrão, sem ativação de nenhuma empresa na implantação. Conciliação das duas revisões preserva ambos os módulos e seus cache-busters. 89 regressões direcionadas aprovadas em conjunto; auditoria integrada da revisão combinada e publicação ainda pendentes. Sem alteração de dados reais.

### 24/12/2026 — Aprovações operacionais por limite (candidato em homologação, não publicado)
- Decisão do proprietário: limites somente por operação (sem acumulado diário), configuráveis por empresa, equipe e membro, para vendas, gastos e quitações. Quando múltiplas regras se aplicam, prevalece a mais restritiva. Ao aprovar, executar automaticamente a proposta original, com revalidação de caixa/saldo/condições e sem autoaprovação.
- Base implementada: avaliação em centavos, políticas e solicitações privadas (sem acesso direto do navegador), rascunho com revisão e validação de tenant/alvo, pedido idempotente e assinatura de dados imutáveis, executor transacional obrigatório, decisão/auditoria atômicas. 10 testes de política e transação simulada: limites, isolamento, reenvio sem duplicação, negativa, recusa e rollback de execução. Configurações: editor inicial de rascunho em Regras operacionais, opções de equipe/membro consultadas no servidor e revisão otimista. 31 testes focados incluindo configurações; Chromium 320/390/1440 confirmou edição, valor R$ 250,50 e gravação do rascunho em fixture.
- Integração em desenvolvimento: venda, gasto, baixa integral simples, flexível e Master Local passam pelo guard da proposta e executor da decisão na mesma transação; aprovação revalida identidade, caixa, saldo, data e condições, sem creditar pendência. Central consulta pedidos autorizados e permite aprovar/recusar com motivo; notificações e trilha auditável. Regras privadas e bloqueio de SDK foram preparados para futuras políticas ativas. Testes locais: 1.165 gerais, 10 integrações Firestore de operações reais fictícias. A regressão de limite de expressões das Rules foi corrigida: 69/69 testes Firestore/Storage emulados, incluindo pagamentos legados e bloqueio de bypass com política ativa.
- Ativação e desativação explícitas por Master Local, por revisão salva, com motivo/auditoria, sem ativar automaticamente no deploy. Exige outro aprovador autorizado e nenhum gasto legado pendente; rascunho nunca muda regras ativas. Desativação preserva solicitações já criadas. Edição de gasto passa pela mesma regra; cancelamento/edição transacionais verificam caixa e vínculo, preservam histórico, e divergência usa callable já existente. Gasto legado não contorna política ativa.
- Emuladores: 10/10 integrações vendas/financeiro (incluindo edição, cancelamento, concorrência, quitações, tentativa cruzada e caixa fechado); 69/69 regras Firestore/Storage; ciclo Auth/Firestore com ativação fictícia, venda aguardando aprovação, confirmação, recebimento, fechamento, revalidação e desativação, 7/7 integrações aprovadas. Configuração em Chromium 320/390/1440 passou edição, gravação, ativação/desativação com dados fictícios. Nenhum dado real acessado; política não ativada em nenhuma empresa. Fila em Chromium 320/390/1440: leitura, aprovação/recusa, botão de autoaprovação ausente e acesso à exceção de saldo anterior. 1.166 testes gerais. Pendente CI combinado com últimas publicações, aceite e autorização de publicação.

### 24/12/2026 — Menu mobile: categorias permanecem abertas (em homologação)
- Seleção do grupo apenas expande/recolhe os filhos. Eventos repetidos da tela já ativa não fecham nem recolhem o menu; o clique no destino ou mudança de tela fecha a gaveta. Evita timer legado concorrente e reconhecimento tardio do grupo. Chromium em 320/390/412 px: Operação, Clientes, Movimentações, Controle Financeiro, Auditoria e Configurações abriram os filhos e permaneceram acessíveis, ao escolher filho fecharam; Chat fechou diretamente; 53 testes focados aprovados. Permissões e desktop preservados. Publicação pendente.

### 24/12/2026 — Foto de perfil e seleção dos cartões de Caixas (em homologação)
- Minha Conta, avatar do menu e Chat usam a mesma foto de perfil persistida. Após atualizar o perfil, o menu é sincronizado; contatos autorizados mostram a imagem na lista, cabeçalho e seleção de grupo. Só aceita objetos de avatar da identidade/empresa esperadas no Storage; iniciais se não há foto ou se falhar. Sem mudanças em permissões e regras. 61 testes focados, Chromium com perfis fictícios e imagens simuladas.
- Caixas: checkbox à esquerda do status na mesma linha do nome centralizado, mantendo área clicável, detalhes e faixa lateral estável. Chromium em 320/390/412/1440 px confirmou seleção sem deslocamento, quatro indicadores preservados; 68 testes de Caixas. Publicação pendente.

### 24/12/2026 — Vendas e navegação mobile (em homologação)
- Vendas: somente pesquisa, Filtros e Buscar na barra (nessa ordem); estado inicial sem cartão informativo. Limpar filtros continua na gaveta, resultados, mensagens de erro e pesquisa explícita preservados. Testes: 48 de Vendas/interface; Chromium em 320/390/412/1440 px confirmou pesquisa, filtro, limpeza e aplicação.
- Menu: fechamento legado deixava estilos inline, overlay e bloqueio de rolagem ativos. Agora delega ao controlador mobile e a navegação confirmada fecha o drawer. Grupo ainda expande sem fechar. Chromium reproduziu a falha anterior e confirmou fechamento em 320/390/412/850 px; 51 testes de navegação aprovados. Sem alteração de permissões, dados ou desktop. Publicação pendente.

### 24/12/2026 — Caixas: status e nome da equipe (em homologação)
- Cabeçalho mobile com status à esquerda, nome centralizado em colunas simétricas e ações à direita. Seleção e data na segunda linha, quatro indicadores preservados. Layout desktop e lógica financeira inalterados.
- Renderizador original e CSS em Chromium com equipes fictícias: 320/390/412/1440 px, seleção sem deslocamento do título, estados aberto, fechado, conferência e sem caixa; 67 testes de Caixas aprovados. Publicação e validação física pendentes.
- Correção complementar: o foco de expansão alterava a borda lateral de situação. Foco agora muda apenas topo, direita e base. Chromium confirmou a cor estável nos quatro estados em 320/390/412 px, ao expandir e recolher; 68 testes de Caixas aprovados.

### 24/12/2026 — M09: consulta avançada de vendas (em homologação)
- Master Local: busca explícita com critérios combinados (equipe, vendedor, situação, tipo, data/hora São Paulo, CPF/CNPJ e telefone), consulta das fichas por ID exato e tenant autenticado, paginação de até cinco lotes por busca seletiva, sem consulta cruzada.
- Gaveta de filtros com equipes carregadas do servidor, sem controles duplicados, layout compacto e ações fixas. Card com faixa de situação e valores centavos canônicos. Ficha de venda abre condições, datas, score registrado, parcelas e pagamentos confirmados pelo servidor; campos históricos ausentes são sinalizados.
- Testes locais: busca e segurança de escopo, regressões da interface, Chromium em 320/390/1440, integridade HTML. Publicação e aceite em aparelhos físicos pendentes; sem alteração de dados ou regras.

### 24/12/2026 — Caixas: seleção estável e quatro indicadores no resumo (em homologação)
- Contador de seleção tem lugar reservado ao lado da sincronização, separado de Equipes e Selecionar todos; a grade mobile tem colunas e altura estáveis. A lista e os rótulos ficaram na mesma posição ao alternar 0, 1, 2 e 20 equipes fictícias em 320, 390 e 412 px.
- Resumo em grade 2×2: Caixa atual, Carteira atual, Recebido e Vendas. A expansão mantém os quatro e revela saldos iniciais, novas/renovações, ingressos, gastos, retiros e metadados; sete indicadores permanecem íntegros. Larguras verificadas, incluindo valores longos. Quadrado da seleção reduzido de 29 para 23 px visuais sem reduzir o rótulo clicável; status alinhado com a data, sem mudar os dados. Desktop preservado.
- Teste de geometria com renderizador original, fixtures e CSS, sem operações reais. Homologação física e publicação pendentes.

### 24/12/2026 — Caixas e Vendas: barras compactas no mobile (em homologação)
- Caixas: pesquisa, filtros e ações em uma linha, dois botões de 44 px com rótulos acessíveis, folga abaixo do cabeçalho. Equipes e Selecionar todos na mesma linha; sincronização e avisos preservados. Ordenação passou para o filtro nativo e é restaurada ao limpar os filtros.
- Vendas: cabeçalho de ponta a ponta, pesquisa com três ações compactas (Buscar, Limpar, Filtros), estado inicial sem texto redundante. A pesquisa explícita e a execução dos filtros permanecem iguais; sem carregamento automático.
- Chromium com HTML/CSS e módulos reais da interface, callbacks locais e fixtures, em 320/390/412/1440 px: alinhamento, abertura de filtros e ações, alteração da ordenação, pesquisa, limpeza e gaveta de vendas verificadas. Sem alterações nos indicadores, regras financeiras ou registros reais. Aceite físico após publicação pendente.

### 24/12/2026 — Segunda revisão mobile por feedback no aparelho (em homologação)
- Chat: cabeçalho Chat independente; retorno explícito abaixo da barra de menu, sem sobreposição. Voltar encerra a assinatura, invalida eventos atrasados e preserva rascunho de texto por conversa. Em 320/390/412 px foram abertas duas conversas fictícias, enviadas mensagens separadas, testado o retorno, rascunho e compositor a 380 px de altura.
- Caixas: vista resumida mobile padrão por equipe; caixa e carteira, situação e data visíveis. Botão expande os sete indicadores e metadados de cada equipe sem abrir as demais. Renderizador original testado com 20 equipes fictícias: ~189 px por card resumido em 390 px (56% menor que a revisão anterior de ~431 px); cifras longas sem corte. Desktop apresenta os sete indicadores.
- Clientes, Leads, Captação, Recuperação: cabeçalhos mobile padronizados, indicadores compactos, ações e pesquisas alinhadas. Leads e Captação usam busca nativa, excluídas da transformação da gaveta genérica; listagem sem larguras de colunas desktop. Recuperação preserva fila, edição/baixa/encaminhamento e filtros. Testes de layout em 320/390/412 px com HTML/CSS originais e fixtures; sem gravação real. Aceite físico após publicação ainda necessário.

### 24/12/2026 — Refinamento mobile: Dashboard, filtros, Chat e Caixas (em homologação)
- Dashboard do Master Local: barra azul/laranja ocupa a largura física (320, 390 e 412 px), título centralizado, sem marca duplicada; seis indicadores em uma coluna na versão móvel, Visão Consolidada ocultada no mobile (consulta desktop preservada).
- Filtro de período: remove cabeçalho/rodapé interno redundante e rótulos técnicos; atalhos selecionados com estado acessível, datas personalizadas, foco inicial no botão fechar. Em Chromium 320/390/412/1440 px, aplicar e cancelar funcionaram com o HTML oficial e callback local; a gaveta não apresentou rolagem horizontal.
- Chat: reproduzida barra de digitação 58 px abaixo do viewport pela transformação do contêiner pai. Correção isolada ao host ativo; compositor integralmente visível com 700 px e 380 px de altura em três larguras, navegação e envio de texto fictício verificados com serviço de teste (sem Firestore real). Lista por recência e bolhas compactas.
- Caixas: cabeçalho ocupa toda a largura e informa somente o título; card de equipe passou de ~558 para ~431 px a 390 px (23% menor), sem ocultar os sete indicadores nem os metadados; cifras grandes não extravasam a 320 px. Desktop preservado.
- Testes focados e verificação geral executados; testes visuais usaram HTML/CSS originais com dados sintéticos, sem autenticação ou alterações de produção. Aceite em celular físico e publicação pendentes. Dois testes avulsos de saldos legados falham na base também por fixture sem Firebase Auth; não foram alteradas as regras de negócio.

### 22/12/2026 — Lote visual mobile: carregamento, Dashboard, menus e Operação (em homologação)
- Loading centralizado pela altura dinâmica da área visível, sem mínimo de 100vh. O estilo compartilhado foi atualizado nas seis telas que o carregam.
- Dashboard vendedor: título no topo centralizado, atalho Operação oculto no mobile (menu preservado), dois cards por linha e último card de saídas na largura completa. Os cinco indicadores ficaram visíveis no primeiro viewport de 320×568, 390×844 e 408×700 simulados; desktop preservado.
- Menu mobile: mesmo padrão visual do vendedor no Master Local, Chat em destaque no topo e no vendedor Operação agrupa Clientes/Cobranças/Vendas, com checagens de permissão por subárea.
- Cobranças/Vendas/Fechamento: retirados textos informativos redundantes e card explicativo de conciliação automática no painel de fechamento, mantendo a conferência, os valores, as ações e os alertas de erro/bloqueio. Busca instantânea combinada com filtros, sem botão Buscar em Cobranças, cabeçalho sem deslocamento ao mudar de aba.
- Evidência: 1.114 testes gerais, navegador Chromium com conteúdo do projeto isolado e dados fictícios; menu e rotas por perfil, combinação de texto/filtro, centralização e deslocamento vertical zero verificados. Sem dados reais, alteração de cálculos, Rules ou Functions. Aceite físico e publicação pendentes.


### 22/12/2026 — M12/M14: elegibilidade de abertura e vínculo do caixa do vendedor (em homologação)
- Relato do proprietário: duas equipes ativas no dashboard, três caixas individuais no seletor de ingresso. Também relatou ingresso que não refletiu no vendedor. Não foi realizada leitura autenticada dos registros reais.
- O servidor consultava só o cadastro Firestore para elegibilidade. Agora exige perfil ativo, não excluído e conta Auth existente/habilitada; acesso por data e em lote usam a mesma validação. Confirmação em lote identifica cada vendedor/equipe, e a gaveta de ingresso mostra a equipe e não oferece caixas excluídos/inativos.
- O vendedor passa a consultar diretamente, no servidor, o caixa indicado pela sessão validada antes de operar, evitando cache obsoleto ou vínculo de autoria confundido com propriedade. Não altera valores nem regulariza históricos.
- Evidência local: 1.111 testes gerais, 132 testes focados, ciclo operacional 6/6. Caso sintético reproduz registro órfão e conta desabilitada; abre dois caixas válidos, registra ingresso administrativo idempotente, reconcilia e permite venda no caixa correto. Dados reais preservados. Pendentes: identificar o terceiro registro real e conciliar ingressos já lançados; publicação somente autorizada e aceite físico.


### 22/12/2026 — Piloto: revogação do Atendimento (M01, em homologação)
- Base publicada e confirmada: `c03ba8d1bc76b026ca3bda087272b73685b49cce` (PR #166). Auditoria e implantação de Functions/Hosting aprovadas.
- Novo teste integrado: concessão e revogação pelo Master Global, sessão interna com token já emitido, fila vazia após revogação, bloqueio de cadastro/criação de Master Local/ativação, ausência de novos registros, nova autorização e trilha de auditoria. A empresa previamente ativada manteve seu acesso.
- `npm run test:ciclo-operacional`: cinco cenários passaram em Auth/Firestore fictícios, inclusive operação integral após revogação. Nenhuma alteração de regra de negócio, interface, dados reais ou serviços pagos.
- M01 continua em homologação: aceite em aparelhos físicos, piloto acompanhado, backup/restauração de produção e monetização permanecem pendentes. O teste adicional será integrado ao CI após revisão.


**Criado em:** 06/11/2026  
**Referência funcional obrigatória:** [ESPECIFICACAO_MESTRA_INTEGRO.md](ESPECIFICACAO_MESTRA_INTEGRO.md)  
**Propósito:** conduzir o projeto por **um tópico ativo de cada vez**; não sair do tópico sem 100% de aceite verificável.

> **Marco inicial: 0 de 22 módulos formalmente fechados segundo o novo protocolo.** Isso **não** significa que o código de todos esteja incompleto. Significa que nenhum dos 22 recebeu, nesta nova matriz, um dossiê completo de testes, publicação, homologação real e aceite registrado.

## 1. Estado de execução

- **Tópico ativo:** **M02 — Empresas/multiempresa**, com prioridade no isolamento entre empresas e no vínculo de usuários. **M01 permanece preservada em homologação**, com entrega operacional aprovada e testes reais pendentes. M22 continua com pendências próprias, sem aceite formal. Histórico anterior: **M22 — Navegação do vendedor / Operação: Cobranças e Vendas**. Em 12/11/2026, correções adicionais estão na branch `fix/m22-operacao-vendedor-permissoes-abas-20261112` com CI aprovado (59/59 testes focados e 596/596 gerais). Faltam revisão, publicação autorizada e homologação real desktop/mobile; **NÃO FECHADO**.
- **Próxima prioridade sugerida pela auditoria:** **M12 — Caixas operacionais**, começando pelo fechamento, persistência do status e disponibilidade dos botões. Risco crítico para uso real.
- **Dependências críticas:** M03 Login, M02 Multiempresa, M05 Permissões, M11 Pagamentos e M13 Ledger. Podem ser inspecionadas para validar M12, mas não serão declaradas concluídas automaticamente.
- **Mudanças de escopo:** só por solicitação do proprietário ou bloqueador P0 evidenciado no tópico ativo.
- **Política de regressão:** 'não mexer no que já funciona'; mudanças mínimas, integradas, com verificação técnica e funcional antes de concluir.

### Marco M02 — Segurança multiempresa publicada (16/11/2026)

- **Produção:** PR #49 incorporado no commit `27cff25d383aad7e9ef729ed1f1b34263a9c5ead`. Workflow [#43994254475](https://github.com/integro-app/Integro/actions/runs/43994254475) concluiu com sucesso a publicação de `firestore.rules` no Firebase `integro-novo`.
- **Confirmação remota:** release `cloud.firestore` atualizada para o ruleset `projects/integro-novo/rulesets/effcd088-f8c4-46ac-b221-7d9e9a3054be`, SHA-256 `190a6e3c7fb3ba5574cd8dd49fb8650c83add5e57779fc7a057d5451f8523ad7`, com leitura de volta da release ativa e conteúdo validado.
- **Testes:** 718/718 testes de código e 59/59 regras no emulador aprovados no fluxo de publicação. Integrações de Clientes e Vendas/Financeiro aprovadas no PR #49.
- **Correção da causa:** 72 helpers específicos foram movidos do escopo compartilhado para seus blocos `match`, reduzindo 131 funções globais para 59, sem modificar nenhuma das 131 expressões de funções nem as 166 instruções de permissão.
- **Não fechar formalmente M02 ainda:** faltam homologação autenticada de múltiplos perfis/empresas, teste de revogação em tempo real, comprovação do isolamento operacional e conferência de indicadores reais com estornos/atrasos. Evitar operações financeiras reais para homologar.
- **Histórico:** menções anteriores neste documento a “sem deploy” ou “HTTP 503” descrevem etapas passadas, já superadas neste marco.

### 13/12/2026 — M02/M03: revogação de sessão no Firestore

- **Em homologação, não publicado:** [PR #121](https://github.com/integro-app/Integro/pull/121). Firestore exige sessão V27 válida nos perfis vinculados e mantém leitura do próprio perfil para autenticação e primeira senha. Storage não foi alterado.
- **Evidência:** 65/65 testes emulando regras. Em navegador autenticado, primeira senha, troca de aparelho e redefinição por Master Local passaram. Requisição nova ao Firestore pelo aparelho anterior foi negada após revogação; exibição imediata de dados já carregados não foi certificada. Validar perfis legados e revisar antes de publicar.

- **14/12 — candidato #126 sobre a base do CSV:** mantém a consulta ao próprio perfil no primeiro acesso e, ao receber confirmação do servidor de que outra sessão assumiu, encerra a tela anterior. Não altera as regras de Storage nem configurações de cobrança. Publicação pendente de aceite; conferir o Hosting e as regras de Firestore separadamente.

## 2. Mapa de todos os módulos

Estado formal inicial **A HOMOLOGAR** = existe especificação e indícios de implementação, mas ainda não há fechamento pelo protocolo atual. A coluna "situação observada" é uma triagem, não uma certificação.

| ID | Módulo | Situação observada / necessidade principal | Estado formal |
|---|---|---|---|
| M01 | Master Global | CPF/CNPJ e criação de empresa/Master Local confirmados pelo proprietário. Senha inicial aleatória com exibição única, primeiro acesso obrigatório e recuperação administrativa publicados em Hosting e três Cloud Functions; 663/663 testes automatizados. Falta homologação em conta real e demais fluxos administrativos. | EM HOMOLOGAÇÃO |
| M02 | Empresas/multiempresa | Master Global concede/revoga vínculos privados; Master Local tem Visão Consolidada somente leitura e conferência financeira sob demanda com bloqueio de totais parciais. Código da M02 publicado; isolamento Firestore em produção confirmado no workflow #43994254475 após otimização do escopo das 72 funções. **Ainda pendente: homologação autenticada desktop/mobile com dados reais, conciliação financeira e aceite do proprietário.** | EM HOMOLOGAÇÃO |
| M03 | Login/sessão | Prazo único de 30 minutos definido em 16/12/2026; D-01 resolvida. Demais critérios de login/sessão mantidos. | A HOMOLOGAR |
| M04 | Usuários | Cadastro/convites e ciclo de vida; testar provisionamento e saneamento | A HOMOLOGAR |
| M05 | Cargos/permissões | Regras/guardas; provar cada permissão em UI, backend e Rules | A HOMOLOGAR |
| M06 | Dashboard | Ajustes visuais; PR #31 aberta; conferir indicadores e referências | A HOMOLOGAR |
| M07 | Equipes | Verificar vínculo, contagem e limites de supervisor | A HOMOLOGAR |
| M08 | Clientes | Deduplicação/políticas; homologar cadastro e status | A HOMOLOGAR |
| M09 | Vendas | Núcleo transacional; homologar exceção, parcelas e persistência | A HOMOLOGAR |
| M10 | Cobranças | Visita/não pagamento; testar atualização sem sumir ao navegar | A HOMOLOGAR |
| M11 | Pagamentos | Idempotência prevista; confirmar baixa persistente e latência real | A HOMOLOGAR |
| M12 | Caixas | Duplicidade e layout corrigidos em commits; fechar fluxos reais pendentes | A HOMOLOGAR |
| M13 | Financeiro | Relatórios PDF/Excel confirmados; criação/parcelamento/recorrência atômicos, com chave estável e auditoria; geração continuada em Cadastros (até 120 por lote), vencimento real, status e retry sem duplicidade. Baixa/edição/cancelamento só backend, anexos sob escopo. CI pré-teclado 1.259/1.259 e 73 Rules, integrações 42+17+7. Chromium: 36/36 abas, 78/78 focos/pan e gestão de recorrência 4/4 sem corte. Ciclo continuado emulado incluído na CI. Teste físico e contratação comercial pendentes; nenhuma mudança em caixa operacional ou dados reais. | EM HOMOLOGAÇÃO |
| M14 | Leads | Emissão segura no backend; confirmar rollout frontend e fluxo completo | A HOMOLOGAR |
| M15 | Solicitações/transferências | Confirmar autorizações, motivo, atualização de saldo e avisos | A HOMOLOGAR |
| M16 | Notificações | Deduplicação/sino corrigidos; testar chegada e navegação real | A HOMOLOGAR |
| M17 | Chat | Editor recuperado em commits; envio/anexo/contador aguardam teste real | A HOMOLOGAR |
| M18 | Relatórios | Resumo e CSV operacional conciliados com dados sintéticos; manter validação autenticada e publicação do CSV pendentes. | EM HOMOLOGAÇÃO |
| M19 | Auditoria | Trilhas em código; conferir integridade e somente leitura | A HOMOLOGAR |
| M20 | Configurações | Conjunto v27.2; testar persistência e efeito em módulos | A HOMOLOGAR |
| M21 | Assinaturas SaaS | Issue #14 aberta; integração comercial ainda não homologada | A HOMOLOGAR |
| M22 | Interface/performance/offline | Padronização parcial; mobile, cache, latência e fila exigem prova | A HOMOLOGAR |


### M18 — Exportação empresarial por período (13/12/2026)

- PDF e Excel usam o mesmo recorte do relatório e identificam empresa, responsável, período e horário de emissão. Ambos mostram os totais em aberto, a pagar, a receber e pagos no período. O detalhamento distingue baixa acumulada da baixa contabilizada no período.
- A exportação é registrada antes do download e não é emitida se a sessão ou empresa ativa mudar. Nenhuma alteração nos cálculos do caixa, no layout das telas, nos acessos ou no provedor de pagamento.
- Em homologação: arquivos gerados e reabertos com dados sintéticos. Não publicado; aceite em ambiente real e demais relatórios continuam pendentes.
- Comparativo: as baixas são somadas nas datas do respectivo intervalo; estornos não entram. Sem movimento no período anterior, a interface informa que não há base, sem exibir percentual enganoso.

### M22 — Abertura de submenus no desktop (13/12/2026)

- A regra do menu antigo escondia os submenus mesmo quando o menu atual marcava o grupo como expandido. A interface passa a respeitar o controle desktop atual, mantendo a regra antiga onde ele não está ativo. Sem alterações a dados, permissões ou ações de menu.

### M22 — Padrão da operação do vendedor (13/12/2026)

- Cobranças, Vendas e Fechar caixa mantêm os mesmos nomes, ordem e estado selecionado no celular e no desktop. Ícones independentes de fontes externas, orientação breve por aba e foco visível. Setas, Home e End mudam apenas o foco; Enter, Espaço e clique ativam a aba.
- Regras de caixa e venda, IDs e fluxos aprovados preservados. Busca de vendas continua instantânea; filtros e conferência continuam funcionando. Navegador em homologação com dados simulados, de 320 a 1440 px; celular físico e publicação pendentes.

### M18 — Escopo da fila de aprovações (13/12/2026)

- O perfil Financeiro sem permissão de aprovar carregava a fila da empresa inteira; a consulta bloqueada pelas regras interrompia o restante do painel. Agora o serviço consulta apenas solicitações próprias ou atribuídas e deduplica; quem pode aprovar continua com visão da empresa autorizada.
- Firestore mantém os mesmos critérios de permissão e tenant. Teste com regras emuladas cobre consulta própria, atribuída, aprovada pelo gestor e negativas para consulta indevida, outra empresa e usuário bloqueado. Publicação depende dos índices compostos e da validação da versão final.

### M22 — Acesso a Cargos e permissões (14/12/2026)

- O menu novo reaproveitava as abas de Configurações, mas não trazia o acesso da Estrutura a Cargos. Adicionada a opção apenas quando o mesmo controle de acesso já permite abrir o módulo. Mantida a rota existente, sem modificar permissões ou dados.

### Caixa Operacional — acesso do Administrativo (14/12/2026)

- A consulta de perfis, não permitida para o Administrativo, interrompia a tela inteira. Esse acesso agora usa somente nomes já presentes nos movimentos, caixas e solicitações autorizados, sem ampliar permissões.
- Homologado no navegador com R$12,49 de gasto da empresa ativa; lançamento de outra empresa não apareceu no extrato ou no filtro. Não publicado.

### M06 — Dashboard do Vendedor: experiência desktop/mobile (20/11/2026)

- **Correção de causa-raiz (20/11):** o master-local.html ainda reservava 54px e margem de 14px para o cabeçalho global contendo apenas o sino, além de forçar display:grid para o vendedor. O cabeçalho passa a ficar oculto nesse perfil, preservando notificações no menu, e o Dashboard tem padding superior de 16px no desktop, mantendo a distância de segurança do cabeçalho mobile. A versão do vendedor-unificado.js foi renovada no HTML principal. Pendente homologação visual autenticada.


- **Referência visual aprovada (20/11, ajuste):** título alinhado à esquerda, ação “Ir para operação” à direita e KPIs em cinco colunas iguais já a partir de 1350px (imagem enviada em 20/11), faixa intermediária responsiva até 1349px, cabeçalho compacto no mobile sem deslocar o conteúdo. Correção apenas de CSS/carregamento e testes de regressão, sem alterar cálculos ou regras do caixa. Pendente comprovação do workflow e homologação visual no navegador autenticado.
- **Correção complementar (20/11):** cabeçalho centralizado com prioridade sobre a regra compartilhada; espaço superior removido apenas no Dashboard do vendedor, respeitando a navegação fixa no mobile; sino duplicado fora do menu lateral ocultado. Testes estáticos direcionados atualizados. Pendente verificar workflow de Hosting e homologação visual autenticada.

- **Estado:** implementação em branch de homologação `feat/m06-dashboard-vendedor-desktop-mobile-20261120`; **NÃO FECHADO**, **NÃO PUBLICADO**.
- **Problema observado:** KPIs em linhas assimétricas e gráfico de série temporal com um único ponto produziam área vazia desproporcional; havia excesso de bordas, tipografia pequena e pouca adaptação mobile.
- **Solução isolada:** camada CSS/JS exclusiva de `body.perfil-vendedor #dashboard`; grade equilibrada de cinco KPIs, cabeçalho limpo, CTA da Operação, detalhamento via cards com teclado, painel diário compacto usando exclusivamente valores já renderizados pelo dashboard autorizado. Para períodos maiores, preserva o gráfico histórico original.
- **Arquivos:** `css/dashboard-vendedor-pro.css`, `js/dashboard-vendedor-pro.js`, `js/vendedor-unificado.js`, `tests/seller-dashboard-expense-sync.test.js`.
- **Regressão focada:** sintaxe dos dois scripts JS validada; seis cenários em DOM simulado passaram (dia com movimento, dia sem movimento, múltiplos dias, isolamento por perfil, carregamento e breakpoint). Os testes integrados de Node e a homologação visual/autenticada em navegador ainda **não** foram executados.
- **Sem alterações** de cálculo, Firebase, permissões, ledger, regras do Firestore ou perfil Master Local.
- **Aceite pendente:** testar em desktop 1440px, tablet 768px e celular 390px/360px; abrir cada card e a Operação, cruzar valores e período com ledger/caixa real, verificar ausência de rolagem horizontal e aprovar a interface.


### M06 — Refinamento de alinhamento do Dashboard do Vendedor (20/11/2026)

- **PR #75:** título deslocado para cima, cinco cards padronizados em largura/altura pela grade responsiva e versões de CSS/JS atualizadas para evitar exibição de arquivos antigos em cache.
- **Escopo preservado:** não altera banco, cálculos, coleções, regras, permissões, outros perfis ou valores exibidos.
- **Conferência:** regressões CSS/M06 adicionadas; a homologação visual autenticada em desktop e mobile e a conciliação de valores continuam necessárias antes do fechamento formal do módulo.

### M06 — Acabamento visual do Dashboard do Master Local (23/11/2026)

- **Layout.** Cabeçalho mobile inspirado em Caixas, indicadores mais compactos, filtro de período acessível no celular e superfícies de gráfico e ranking ajustadas à largura da tela.
- **Visibilidade.** A aplicação de permissões seleciona somente os botões das abas internas. A seção principal também guarda a aba ativa nesse atributo e era ocultada durante a validação de usuário. As permissões das abas e os cálculos do painel foram preservados.
- **Verificação.** Passaram 119 testes direcionados, a validação das nove páginas HTML e a validação da superfície de Hosting. O layout foi verificado no Chromium com login no emulador entre 320 e 1920 px.
- **Estado.** A homologar visualmente com uma conta Master Local em celular e desktop. O módulo segue aberto.

### 24/12/2026 — M07: Gestão de Equipes / desempenho (em homologação)
- Tela em Operação → Gestão de Equipes com comparação entre dois dias, ranking selecionável de vendas, recebimentos, recolhimentos, retiradas, gastos, ingressos, novos encaminhamentos e recuperação recebida. Resumo compacto e detalhes expandíveis, com contexto de número de caixas, valor médio por caixa e pontos de atenção comparativos.
- Consulta somente leitura, por empresa autenticada e equipes autorizadas. O ledger confirmado do tipo/natureza corretos é a fonte exclusiva dos indicadores de caixa; vendas registradas pelo principal (sem dedução de estornos separados), recebimentos de clientes distintos de recolhimentos e retiradas. Inadimplência considera o saldo original encaminhado naquele dia (saldo devedor antes do acordo) e recuperação os recebimentos não estornados atribuídos à equipe original. Não confunde encaminhamento com dinheiro recebido. Números ausentes e consulta de recuperação acima de 200 casos são indisponíveis, nunca zeros parciais.
- Chromium com dados fictícios em 320/390/412/1440 px: entrada via evento de navegação, consulta, ranking maior/menor, alerta e layout sem overflow. Testes de agregação e escopo aprovados. Pendem CI integrado e teste físico em empresa de homologação, inclusive bases antigas. Sem publicação, mudança de saldos, alteração de regras ou acesso a dados reais.

### M07 — Acabamento visual da consulta de Equipes (24/11/2026)

- **Escopo.** Equipes em Configurações → Usuários e permissões no Master Local. Indicadores compactos, busca e filtro reorganizados, tabela em áreas largas e cartões quando o espaço é reduzido.
- **Visibilidade.** A navegação sincroniza a exibição das abas de Configurações e chama a implementação ativa ao trocar de tela. Isso evita que a implementação anterior volte à aba Empresa depois de abrir Usuários e permissões.
- **Comportamento preservado.** A consulta continua restrita à empresa ativa. Os controles reutilizam as ações, filtros e formulários existentes.
- **Verificação.** Passaram 60 testes direcionados e as verificações de integridade HTML e da superfície de Hosting. A barra nativa da tela evita que a adaptação global gere outro botão Buscar.
- **Navegador.** Login e navegação conferidos no Chromium em dez larguras entre 320 e 1920 px. Busca, estado vazio, limpeza, filtro e abertura do editor conferidos com registros de teste em memória devido à instabilidade da leitura do Firestore no emulador.
- **Estado.** Em homologação. Ainda falta conferir a consulta com dados reais de homologação em celular e desktop.

### M11 — Retorno imediato ao registrar baixa (24/11/2026)

- Ao confirmar pagamento ou não pagamento na operação do vendedor, o modal fecha e o card mostra a sincronização. Os saldos e o resultado da cobrança são atualizados após a confirmação do servidor.
- A mesma cobrança fica bloqueada durante o envio. Baixas de clientes diferentes entram na fila do caixa. Em caso de falha, a cobrança volta a aceitar nova tentativa e a tela mostra a mensagem do servidor.
- Passaram 61 testes direcionados. No Chromium, o modal fechou em 3 ms no cenário com servidor simulado em 5 s, e o card confirmou o valor após a resposta.
- **Revalidação em 25/11/2026.** A produção ainda carregava o fluxo que espera o servidor. Atualizada a prévia sobre a versão atual do sistema. No Chromium, com 6 s de espera simulada, o modal da versão de produção levou cerca de 6 s para fechar. A correção fechou em 1–2 ms, exibiu a sincronização, tratou a rejeição e permitiu nova tentativa sem saldo duplicado. Passaram 128 testes direcionados.
- **Retorno visual da escolha.** Ao confirmar, botão e lateral do card assumem verde em Pago ou vermelho em Não pagamento, com o aviso Sincronizando. A confirmação do servidor atualiza os valores e, se houver rejeição, o destaque volta à baixa anterior e os botões são liberados. No Chromium, as cores mudaram em até 5 ms com 6 s de latência simulada. Verificados pagamento, não pagamento e retorno de vermelho para verde após rejeição de uma correção. Passaram 128 testes direcionados.
- **Celular, 26/11/2026.** O toque em Confirmar atualiza o cartão da cobrança e devolve o controle à lista na mesma posição. A atualização de saldos e filtros ocorre na confirmação do servidor. Em 320 e 390 px, uma rota simulada com 120 cobranças mostrou o retorno visual em até 21 ms com 6 s de latência no primeiro envio. Validamos a segunda baixa enquanto a primeira aguardava, a recuperação de uma rejeição e a nova tentativa. Passaram 70 testes direcionados.
- **Rolagem na prévia de baixas, 26/11/2026.** A folha de estilo do vendedor anulava a rolagem da área principal nessa prévia. Aplicada a correção do shell no próprio [PR #99](https://github.com/integro-app/Integro/pull/99), com atualização do cache. No Chromium com toque, a lista de 120 cobranças rolou até o último cartão em 320 e 390 px. Os cenários de baixa simultaneamente em espera, rejeição e nova tentativa passaram com latência simulada. Passaram 70 testes direcionados.
- O fluxo segue em homologação com baixas reais do vendedor.

### M16 — Consulta e triagem na central de notificações (26/11/2026)

- Busca por título e mensagem, filtro por categoria e contagem de Todas, Não lidas, Lidas e Lixeira. A gaveta lateral no desktop vira uma tela inteira com lista rolável no celular.
- A seleção fica restrita aos avisos visíveis. Ações em lote exibem o resultado e mantêm selecionados os avisos que precisam de nova tentativa. Trocar de usuário ou empresa descarta a seleção e cancela os próximos envios do lote anterior.
- Passaram 49 testes direcionados. No Chromium, com dados simulados a 320, 390, 768 e 1440 px, foram verificados leitura, lixeira, restauração, navegação à origem, badge e falha parcial. Também foram verificados rolagem por toque e bloqueio do lote após troca de empresa.
- **Sino no cabeçalho lateral.** Ícone único com contador de não lidas nos perfis do painel unificado, nas páginas dedicadas e no portal da equipe interna. O portal abre os avisos globais na própria página. Nos demais perfis, o botão abre a central. Navegação e notificações passaram em 102 testes direcionados.
- Em homologação. Pendente conferir a chegada de um aviso com conta autorizada, a abertura da origem e a persistência da leitura.

### M12 — Lista de equipes em Caixas no desktop (24/11/2026)

- **Layout.** Um cartão horizontal por equipe, com indicadores mais baixos e acesso ao histórico junto ao resumo. Recebimentos e Recolhimentos foram incluídos no desktop e usam os dados conferidos da jornada.
- **Filtros.** Ativas, Inativas e Todas ficam dentro de Filtros, junto da seleção de equipe e do estado do caixa. Limpar filtros retorna à consulta inicial de equipes ativas.
- **Verificação.** Passaram os 848 testes de `npm run verify`. No Chromium autenticado no emulador, a lista ficou em uma coluna em nove larguras entre 320 e 1920 px. Foram conferidos os filtros de situação, a limpeza, a busca e a abertura do histórico.
- **Estado.** Em homologação. Conferir os valores com jornadas reais no Master Local.

### M12 — Resumo da jornada no cartão de Caixas (24/11/2026)

- **Saldos e movimentações.** Caixa Atual em destaque, com Inicial e Final no mesmo bloco. O Final usa o valor de fechamento quando a jornada está fechada. Vendas, recebimentos, gastos, retiros, ingressos e recolhimentos usam os lançamentos conferidos da jornada exibida.
- **Acompanhamento.** O card mostra o estado do caixa, a quantidade de caixas confirmados no histórico da equipe e o horário da última consulta bem-sucedida ao servidor. O progresso é calculado sobre as cobranças tratadas e previstas da jornada.
- **Refinamento visual.** Caixa Atual ganha hierarquia tipográfica, as seis movimentações compartilham um painel e o rodapé alinha contagens, sincronização, progresso e histórico. A leitura foi conferida em 11 larguras entre 320 e 1920 px no Chromium, com registros simulados, valores longos e progresso visível.
- **Ajuste de composição.** O cabeçalho do cartão exibe o nome da equipe. No desktop, o bloco de saldo acompanha a altura das movimentações e do rodapé. A data operacional aparece imediatamente antes de Caixas no histórico. A posição da data e a leitura do cartão foram conferidas no Chromium em 11 larguras com registros simulados.
- **Verificação.** Passaram os 848 testes de `npm run verify`. Os testes do cartão cobrem jornada aberta e fechada, valores ausentes em histórico parcial e progresso ponderado por cobranças. No Chromium, layout e filtros passaram em nove larguras de 320 a 1920 px. A leitura individual dos caixas no emulador ficou em conferência, com contagem, status e sincronização da listagem verificados.
- **Estado.** Em homologação. A conferência com jornadas reais permanece pendente.

### M12 — Detalhe da jornada da equipe em Caixas (24/11/2026)

- **Layout.** Saldo atual ou final em azul-marinho, com painéis de carteira e desempenho de cobranças. Entradas e saídas têm indicadores coloridos. Caixas dos vendedores e movimentações aparecem lado a lado quando há espaço.
- **Movimentações.** A data selecionada delimita os registros. O filtro separa vendas, recebimentos, não pagamentos registrados, ingressos, saídas e outros lançamentos. Jornadas fechadas carregam os lançamentos ao abrir o detalhe.
- **Verificação.** Passaram os 848 testes de `npm run verify`. No Chromium, a apresentação foi conferida com registros simulados em 12 larguras entre 320 e 1920 px, incluindo o filtro de não pagamentos e a exibição de uma jornada fechada.
- **Estado.** Em homologação com jornadas reais no Master Local.

### M12 — Indicadores e clientes clicáveis na jornada de Caixas (24/11/2026)

- **Indicadores.** Saldo e carteira abrem a composição e o detalhamento. Desempenho leva aos clientes da data. Cada indicador financeiro abre seu tipo de lançamento, com retiradas e recolhimentos em consultas próprias.
- **Clientes.** Recebidos, Não pagos e Pendentes substituem a lista de caixas por vendedor. A situação acompanha a data selecionada. Cada card mostra o número do empréstimo calculado pelo histórico autorizado, venda com e sem juros, pagamento da jornada e do contrato, saldo devedor e atraso atuais. O histórico abre na própria tela.
- **Consulta.** Caixas encerrados usam recebimentos, não pagamentos e pendências registrados no caixa selecionado. Caixas abertos usam a carteira da equipe para localizar cobranças previstas. As leituras preservam o escopo de empresa e, para supervisores, de equipe.
- **Verificação.** Passaram 58 testes direcionados. No Chromium, foram conferidos os nove indicadores, as três situações de cobrança e um histórico de 33 empréstimos com registros simulados, incluindo navegação por teclado, troca para uma jornada encerrada e layout entre 320 e 1920 px.
- **Estado.** Em homologação com jornadas reais do Master Local.

### M12 — Clientes em lista e score de pagamento na jornada (24/11/2026)

- **Layout.** Um cliente por linha em Recebidos, Não pagos e Pendentes, com o score atual no card e o cálculo no histórico de vendas.
- **Cálculo.** Compara os dias corridos entre a contratação e o último vencimento do cronograma com os dias até a quitação confirmada. Quitação até o prazo vale 100. O atraso reduz a nota na proporção dos dias de atraso sobre o prazo contratado, com piso de zero. Para contratos em aberto, conta o maior atraso entre as parcelas em aberto. A média inclui os contratos quitados e os contratos com atraso confirmado. O histórico mostra quantos contratos foram avaliados.
- **Atualização.** O cálculo usa a data de São Paulo, ao consultar a jornada e à virada do dia para uma jornada que permaneça aberta. Usa as parcelas e o histórico disponíveis no escopo autorizado, sem gravar no Firebase.
- **Verificação.** Passaram 60 testes direcionados. O Chromium confirmou a coluna única em 12 larguras, a comparação entre prazo e quitação no histórico e a mudança do score após a meia-noite, com dados simulados.
- **Estado.** Em homologação com contratos reais no Master Local.

### M12 — Atualização do fechamento na lista de equipes (24/11/2026)

- A lista e o detalhe observam o estado dos caixas abertos enquanto a tela está ativa. Uma alteração confirmada no Firestore atualiza a jornada e descarta o resumo anterior. Ao voltar à tela, o Master Local consulta o servidor novamente.
- O teste de regressão cobre fechamento em outra sessão, rejeição de snapshots locais e encerramento da observação ao sair. O fluxo segue em homologação com caixas reais.

### M12 — Elegibilidade de abertura e situação do caixa (25/11/2026)

- Lista, filtros e detalhes exibem Aberto, Fechado ou Em conferência. A situação acompanha a jornada consultada. Um caixa aberto de data anterior permanece Aberto, e uma divergência histórica de outra data não altera a situação exibida.
- Quando existe um caixa aberto que impede a abertura, a tela informa a data confirmada pelo servidor no lote e no calendário. A confirmação do lote exibe as datas que serão abertas. As validações transacionais de elegibilidade permanecem vigentes.
- O calendário começa no mês do dia operacional ou da abertura parcial. A confirmação usa os vendedores retornados pelo servidor e a lista é consultada novamente depois da abertura.
- Passaram 62 testes direcionados. No Chromium, o detalhe alternou Aberto e Fechado por data e o calendário completou a abertura após a liberação simulada do servidor.
- A conferência dos caixas reais da Norte e Sul segue em homologação.

### M12 — Seleção em lote na lista de Caixas (25/11/2026)

- **Selecionar todos** marca as equipes ativas exibidas pela busca e pelos filtros. A lista mostra quantas equipes estão selecionadas e quantos caixas abertos foram incluídos. O mesmo controle desmarca a seleção completa.
- Em **Ações**, a abertura consulta a elegibilidade das equipes selecionadas no servidor. O fechamento apresenta na conferência somente os caixas abertos da jornada exibida nos cartões selecionados ou os caixas marcados individualmente.
- Passaram 63 testes direcionados. O Chromium verificou o controle por teclado, os filtros e os dois fluxos até a confirmação, com dados simulados e larguras de 320 a 1920 px. A etapa seguinte é o aceite em homologação.

### M12 — Barra compacta acima da lista de Caixas (25/11/2026)

- Contagem de equipes, seleção em lote, sincronização e ordenação ficaram na mesma barra. A confirmação ocupa o espaço do indicador de sincronização. Em telas estreitas, os avisos ficam abaixo dos controles e preservam o texto completo.
- Os 63 testes direcionados passaram. O Chromium verificou a lista, seleção, ordenação, busca e avisos entre 320 e 1920 px. Com uma confirmação de abertura, o primeiro cartão subiu 141 px a 1440 px de largura e 90 px a 390 px. Em homologação.

## M02 — Evidências de execução (etapa 1: fronteira de tenant)

- **Achado:** o backend `functions/company-access.js` dispensava `usuario_integro` da verificação de empresa operacional, como se fosse `master_global`.
- **Correção gravada:** `813e519ff6fda04e91fd09e83672423dbfc28d46` — mantém exceção exclusivamente para `master_global`; usuários internos da plataforma ficam sem acesso operacional direto por essa função.
- **Regressões acrescentadas:** `ecea1d1f7174820e9d5b17cb43d0353ac8f623c1` — 4 novos testes em `tests/access-control.test.js` para funcionário interno, tenant correto/incorreto, bloqueio na cópia e Master Global.
- **Validação nesta etapa:** 6/6 cenários simulados executados sobre o código real da função com mocks de banco e erros HTTPS; **a suíte Node completa e o deploy das Functions não foram executados/confirmados aqui**.
- **Preservação:** nenhum arquivo M01 nem regra Firestore alterados nesta etapa.
- **Pendências para avançar:** identificar implantação da seleção de empresa pós-login para usuários multiempresa; impedir alteração de tenant via armazenamento do navegador; homologar read/write de dois tenants e consolidado somente leitura, com Auth/Firestore real; publicar a Function alterada de modo controlado e validar o acesso negado em produção.

### M02 — Etapa 2: hierarquia e consulta delegada (14/11/2026)

- **Hierarquia preservada:** Master Global possui gestão administrativa completa; funcionários ÍNTEGRO não herdam a autoridade global; clientes e seus usuários continuam isolados.
- **Backend:** `functions/master-global-management.js` adiciona `salvarClientesConsultaFuncionario` (somente master global, auditoria, validação de IDs e existência) e `listarClientesConsultaFuncionario` (somente funcionário interno autenticado, consulta de metadados de empresas previamente autorizadas).
- **Rota protegida:** `functions/index.js` usa o callable `solicitarCadastroDuplicadoV27`, protegido por sessão V27.
- **Master Global:** `master-global.html` incorpora ação *Empresas autorizadas* em usuários internos para definir/revogar delegações; a tela interna `usuario-integro.html` mostra somente empresas autorizadas.
- **Escopo:** delegação é **apenas leitura administrativa de identificação e situação da empresa**, não permite escrever ou consultar dados financeiros/operação dos clientes; controles de empresa e perfil seguem aplicáveis.
- **Testes:** 3 cenários adicionados a `tests/master-global-management.test.js`, incluindo negação de autoconcessão, limite por tenant, revogação e IDs inválidos; não há homologação com sessão real registrada nesta etapa.
- **Commits:** `cb127c3` (backend), `58059dc` (rotas), `a7025a6` (campos seguros), `967ed87` (Master Global), `9eaadbb` (painel interno), `1c78b92` (testes).
- **Hosting:** workflow #716 do Firebase Hosting reportou sucesso. **Functions:** workflow específico `deploy-m02-callable.yml` (#1, commit `be71b9c`) concluiu com sucesso no GitHub Actions: `solicitarCadastroDuplicadoV27(southamerica-east1)` atualizada em `integro-novo`, com `Deploy complete!`. Mantida publicação futura somente por acionamento manual.
- **Pendente M02:** segurança e UX da seleção de múltiplas empresas para Master Local quando legalmente vinculado, acesso delegado de funcionários a outros módulos apenas mediante permissão expressa, testes reais de isolamento e leitura cruzada, controle de versões e aceite.

### M02 — Etapa 3: seleção segura de empresa delegada e publicação (14/11/2026)

- **Funcionalidade:** equipe ÍNTEGRO pode selecionar uma empresa da lista delegada na tela `usuario-integro.html` e consultar apenas nome, tipo, situação e liberação administrativa.
- **Autorização real:** `consultarClienteAutorizadoFuncionario` relê `usuarios/{Auth UID}`, valida `clientesLeituraAutorizada` e lê somente `clientes_integro/{clienteId}`; IDs do browser ou armazenamento local não delegam escopo. Consultas fora da lista e após revogação são negadas.
- **Integridade dos indicadores:** `empresaLiberada` considera bloqueio, inatividade e prazo de teste expirado. Tela protege contra resposta antiga sobrescrevendo a nova seleção.
- **Regressões:** 3 novos testes em `tests/master-global-management.test.js`. CI `Auditoria integrada - Integro` execução #424: código/telas/sintaxe, Rules, integração de clientes e integração de vendas/financeiro concluídos com sucesso. `npm run verify`: **646/646 testes aprovados, zero falhas**.
- **Publicação Hosting:** execução #722 do workflow `firebase-hosting-merge.yml` concluída com sucesso. **Cloud Function:** execução #2 do workflow `deploy-m02-callable.yml` ([run 43639117317](https://github.com/integro-app/Integro/actions/runs/43639117317)) concluiu `solicitarCadastroDuplicadoV27(southamerica-east1)` com `Successful update operation` e `Deploy complete!`. Apenas a callable existente foi implantada; nenhuma Rules foi alterada.
- **Controle de publicação:** workflow de Function restaurado para `workflow_dispatch` após deploy, evitando atualizações automáticas de backend em pushes futuros.
- **Commits da etapa:** `89c54f3` (backend), `37c293d` (roteamento), `92cb6e9` (interface), `f80bd3b` (regressões), `de69ed4` (disparo do deploy), `2f3c4fb` (deploy manual).
- **Limites:** mudança de empresa para Master Local com múltiplos vínculos **não está implementada**; cada usuário de cliente permanece vinculado ao tenant individual. Não foi realizada homologação autenticada de produção com funcionários e dados reais neste ciclo. M01 preservada.

### M02 — Etapa 4: isolamento do funcionário no Firestore (16/11/2026)

- **Falha identificada:** as Rules atribuíam bypass geral a `usuario_integro` em leituras/gravações operacionais (vendas, caixas, ledger, parcelas, solicitações, notificações, cargos/equipes e cadastro de empresas), ainda que o backend de consulta administrativa exigisse delegação.
- **Implementado:** removidas as autorizações globais implícitas de `usuario_integro` em `firestore.rules`. `hasTenant()` passa a negar escopo de cliente a funcionário interno mesmo se `clientePlataformaId` for indevidamente informado. Consulta administrativa delegada via callable não foi alterada; notificações diretamente endereçadas ao próprio funcionário e autoridade do `master_global` foram preservadas.
- **Testes adicionados:** dois cenários em `tests/firestore-rules.test.js`: acesso interno delegado sem tenant não consulta dados via SDK; funcionário com tenant preenchido indevidamente também não atravessa fronteiras, incluindo dados financeiros, configurações, logs e catálogos, preservando consultas legítimas do Master Global/Master Local.
- **Evidência:** auditoria integrada `#480`, [run 43939191331](https://github.com/integro-app/Integro/actions/runs/43939191331), todos os quatro jobs aprovados. `npm run verify`: **663/663**; `npm run test:rules` em emulador: **58/58**; integração Clientes: **8/8**; integração Vendas e Financeiro: **23/23**.
- **Commits:** `74911df` e `7dc20fa` (Rules), `7a68ab7` e `bd383d7` (testes/escopo de tenant), `c323d18` (guarda central `hasTenant`).
- **Hosting:** workflow `firebase-hosting-merge.yml` #786 publicado com sucesso, mas Hosting não implanta Rules. `deploy-m02-firestore-rules.yml` preparado somente para acionamento **manual** e implantação isolada das Rules, com testes antes do deploy e sem alteração de Functions. **A publicação das Rules foi tentada em 16/11/2026 e falhou nas três chamadas ao endpoint de verificação remota do Google com HTTP 503.** O comportamento em produção ainda depende da publicação e homologação autenticada.
- **Outros limites de M02:** seleção multiempresa para Master Local e visão consolidada somente leitura ainda pendentes; não declarar módulo fechado.

### M02 — Etapa 8: reconciliação contra ledger sem somar lançamentos duas vezes (branch, SEM DEPLOY)

- **Revisão e correção:** `functions/m02-ledger-audit.js` confronta as `vendas` e os `pagamentos` canônicos com os lançamentos de `lancamentos_financeiros` de chaves determinísticas `lf_venda_...` e `lf_pagamento_...`, conforme `functions/financial-core.js`. Confere tenant, tipo `VENDA/PAGAMENTO`, origem, natureza `DEBITO/CREDITO`, status `CONFIRMADO`, valor em centavos e existência. **O ledger é apenas prova de reconciliação; os lançamentos NÃO são somados novamente ao caixa, carteira ou recebimentos.**
- **Casos bloqueados:** venda ou pagamento sem contrapartida, lançamentos órfãos, documento com ID duplicado/clonado, pagamento cancelado com ledger confirmado, valores divergentes, ausência de balanço `valorTotalVenda = saldoDevedor + totalPago` e registros pertencentes a outro tenant. Venda cancelada não entra na carteira; estorno e cancelamento de pagamento exigem status contábil correspondente.
- **Backend:** `listarIndicadoresFinanceirosConsolidadosMasterLocal` consulta até **1.000 vendas, 1.000 pagamentos e 3.000 lançamentos de ledger por empresa**; acima desses tetos falha com `resource-exhausted`, nunca com total parcial. Faz consultas por lotes de até **3 empresas** para limitar simultaneidade; revalida o acesso às empresas ao fim. Uma divergência de ledger invalida todos os cinco KPIs consolidados (campos `null` e avisos técnicos sem dados pessoais).
- **Estados indefinidos:** `functions/m02-financial-consolidation.js` invalida KPIs afetados caso uma venda ou pagamento tenha status não reconhecido, em vez de ignorar silenciosamente a operação. `functions/m02-ledger-audit.js` trata cancelamento em qualquer um dos campos de status como cancelamento.
- **Interface:** a seção financeira do `js/m02-visao-consolidada.js` mantém a ocultação de valores parciais e traduz até três códigos de divergência em mensagens legíveis, sem mostrar CPF/CNPJ, nomes de devedores, IDs de cobrança ou valores específicos de outras empresas.
- **Testes:** `tests/m02-ledger-audit.test.js` inclui 14 cenários de ledger/estorno/erro/isolamento; `tests/m02-financial-consolidation.test.js` acrescentou 2 cenários de status desconhecido; `tests/master-global-management.test.js` acrescentou 3 cenários de conciliação de endpoint e limite de ledger; `tests/m02-visao-consolidada.test.js` acrescentou 1 cenário de diagnóstico na interface. [Auditoria integrada #524](https://github.com/integro-app/Integro/actions/runs/43968088077) **aprovada integralmente**: **715/715 código, 59/59 regras Firestore/Storage, 8/8 clientes, 23/23 vendas e financeiro**. [Prévia do PR #352](https://github.com/integro-app/Integro/actions/runs/43968087894) aprovada; **sem atualização do Hosting de produção**.
- **Escopo não concluído:** continua faltando snapshot/materialização auditada e escalável por empresa para volumes acima do limite, além de validação dos atrasos contra as parcelas e homologação sobre dados reais. A leitura entre três coleções e diversas empresas não é transação/snapshot atômico; **não representar como fechamento contábil certificado**. Nenhum merge ou deploy de produção autorizado nesta etapa.

### M02 — Etapa 7: Indicadores financeiros consolidados de leitura (branch, SEM DEPLOY)

- **Fonte financeira examinada:** `functions/financial-callables.js`, `functions/seller-collection-corrections.js`, `functions/v27-sales-cancellation.js`, `functions/box-reconciliation.js` e o Dashboard local. Os registros canônicos são `vendas` (saldo `saldoDevedorCentavos`, emprestado `valorEmprestadoCentavos`, datas e sinalização de atraso) e `pagamentos` (`valorCentavos`, status `CONFIRMADO`, sincronização e data operacional). **Não somar pagamentos + ledger + caixa; isso duplicaria recebimentos.**
- **Cálculo puro:** `functions/m02-financial-consolidation.js` calcula carteira atual, saldo sinalizado em atraso, recebido hoje, valor emprestado hoje e quantidade de vendas hoje. Valores são inteiros em centavos; cancelamentos e estornos não contam, correção de pagamento usa o valor atual em vez de somar `deltaCentavos`. Datas observam `America/Sao_Paulo`.
- **Integridade:** IDs e operações duplicadas geram erro; documento sem tenant canônico falha; valores ausentes/invalidos ou status/tempo inconsistentes produzem `null` para indicador afetado, nunca zero inventado. Um valor consolidado só pode aparecer completo se todos os tenants estiverem coerentes. Limite defensivo de **1.000 vendas + 1.000 pagamentos por empresa** (consulta com `limit(1001)`); acima disso, o endpoint falha fechado e exige agregação auditada escalável.
- **Backend privado:** `listarIndicadoresFinanceirosConsolidadosMasterLocal` deriva os tenants exclusivamente da coleção de vínculos privada, **sem aceitar IDs do navegador**. Verifica perfil, estado contratual e vínculos antes **e após** ler os registros. Revogação/alteração de vínculos durante leitura é recusada. A resposta inclui somente os indicadores agregados em centavos, IDs das empresas autorizadas para conferência de escopo e códigos técnicos de pendências; não devolve linhas de vendas, pagamentos ou dados pessoais.
- **Tela:** `js/m02-visao-consolidada.js` traz seção **Conferência financeira do grupo**, ativada somente por botão, sem consulta financeira automática. Exibe cinco KPIs exclusivamente quando `completo=true`, todos os indicadores têm valores válidos e os IDs de empresas são exatamente os mesmos da listagem autorizada; na ausência de integridade mostra mensagem de validação pendente **sem números parciais**. Não altera a empresa operacional nem permite lançamento.
- **Testes:** `tests/m02-financial-consolidation.test.js` adicionou 9 cenários para centavos, correções, cancelamentos/estornos, duplicidades, valores ausentes, overflow, fuso horário e consolidação de múltiplos tenants. `tests/master-global-management.test.js` adicionou 4 cenários de endpoint, tenant adversário, revogação, bloqueio e limite. `tests/m02-visao-consolidada.test.js` adicionou 3 cenários de conferência sob demanda e ocultação de números inconsistentes. CI [auditoria #508](https://github.com/integro-app/Integro/actions/runs/43956446059): **695/695 testes de código, 59/59 Firestore/Storage Rules, 8/8 Clientes e 23/23 Vendas/Financeiro aprovados**, todos os jobs verdes; prévia de PR aprovada, sem publicação em produção.
- **Limites de negócio:** é uma **consulta operacional**, não fechamento contábil certificado nem fotografia atômica de múltiplas empresas. Para escala e apuração definitiva, faltam snapshots agregados e versionados por tenant, conciliação transacional completa de todos os movimentos além da conferência básica de ledger da etapa 8, verificação de atualização de atrasos e homologação contra dados reais com correções/estornos. **NÃO PUBLICADO na produção.**

### M02 — Etapa 6: Visão Consolidada no Dashboard Master Local (branch, SEM DEPLOY)

- **Tela entregue em branch:** botão **Visão Consolidada** inserido no cabeçalho existente do Dashboard do Master Local por um módulo isolado, sem alterar o HTML grande nem os módulos aprovados. O módulo `js/m02-visao-consolidada.js` é carregado sob demanda por `js/master-local.js` somente após perfil Master Local validado.
- **Experiência:** painel premium responsivo com busca por nome, empresas vinculadas, empresa principal, situação contratual e três indicadores (total autorizado, liberadas, indisponíveis). Informa explicitamente que indicadores financeiros consolidados ainda precisam ser homologados. Não exibe saldo, carteira, vendas, pagamentos, CPF/CNPJ, e-mails nem operações.
- **Fonte única:** callable protegida `solicitarCadastroDuplicadoV27` com `__integroRota=MASTER_GLOBAL_ONBOARDING_V1` e `acao=listarEmpresasVinculadasMasterLocal`. Cada abertura/atualização revalida no backend o próprio UID, a empresa principal, os vínculos em coleção privada e os bloqueios atuais dos tenants.
- **Segurança do navegador:** sanitização estrita da resposta para cinco campos permitidos; renderização dos nomes com `textContent` (não `innerHTML`), limpeza da lista após erro/revogação, proteção contra respostas assíncronas antigas, limpeza quando muda a identidade ou perfil, negação de navegação operacional entre empresas. A UI **não altera `State.tenantId`**.
- **Testes:** `tests/m02-visao-consolidada.test.js` integrado ao `npm run verify`, com **9 novos casos de validação/integração**: payload autenticado, tipagem, campos sensíveis, perfis proibidos, empresa revogada, erro, troca de identidade e preservação dos módulos. CI de [auditoria #494](https://github.com/integro-app/Integro/actions/runs/43952095436) aprovado: **679/679 testes de código; 59/59 Rules; 8/8 Clientes; 23/23 Vendas e Financeiro**, sem falhas. Prévia do PR [#322](https://github.com/integro-app/Integro/actions/runs/43952095153) concluída com sucesso, **sem deploy de produção**.
- **Limitação consciente:** esta primeira Visão Consolidada apresenta **somente empresas e contratos**, não somas financeiras. A consolidação de carteira, recebido, vendas e inadimplência exige definir fontes contábeis autoritativas, agregação no backend e testes contra duplicidade/estornos; não exibir valores incompletos ou inventados.
- **Publicação:** NÃO REALIZADA em produção. Branch `feat/m02-master-local-vinculos-leitura-20261116` / [PR #46](https://github.com/integro-app/Integro/pull/46). Implantação somente após autorização posterior do proprietário.

### M02 — Etapa 5: preparação de vínculos multiempresa para Master Local (branch, SEM DEPLOY)

- **Branch de desenvolvimento:** `feat/m02-master-local-vinculos-leitura-20261116`, derivada de `main`, aguardando revisão e autorização explícita de merge/publicação. Nenhuma alteração feita na produção nesta etapa.
- **Master Global:** nova ação “Empresas vinculadas” para Master Local provisionado; seleciona empresas para futura visão consolidada de consulta. A empresa principal é obrigatória e não pode ser removida.
- **Backend (fonte de autorização privada):** `salvarVinculosMasterLocal` valida Master Global autenticado, Master Local com UID canônico, até 25 IDs válidos e únicos, existência das empresas e manutenção da principal; grava em transação auditada na coleção **`vinculos_multiempresa_master_local/{authUid}`**. A coleção é inacessível pelo SDK do navegador nas Firestore Rules atuais (negação padrão). **Não grava permissões em `usuarios/{authUid}`**, pois o perfil do tenant admite edição de certos campos pelos gestores e não pode ser usado como fonte de autorização multiempresa.
- **Leitura Master Local:** `listarEmpresasVinculadasMasterLocal` verifica o próprio UID, status, bloqueios, empresa principal e vínculos atuais; devolve apenas id/nome/situação/empresa principal/disponibilidade, sem CPF, e-mail, caixa, parcelas, saldo, clientes operacionais ou vendas. Empresas revogadas deixam de aparecer na consulta seguinte.
- **Segurança preservada:** `clientePlataformaId` continua a única empresa operacional da sessão. Não há seletor operacional, acesso cruzado a caixas/vendas ou bypass das Rules. O Master Global consulta os vínculos via callable `consultarVinculosMasterLocal`; o Master Local consulta **somente os próprios metadados** pela callable `listarEmpresasVinculadasMasterLocal`. Ambas leem o documento privado em cada chamada, inclusive após revogação. Funcionários internos não podem gerenciar nem consumir vínculos locais.
- **Testes:** sete cenários em `tests/master-global-management.test.js` abrangem concessão, revogação, empresa principal obrigatória, dados sanitizados, bloqueios, tentativas de forjar o perfil do tenant, integridade do documento privado e ausência de troca operacional. Teste de Rules em `tests/firestore-rules.test.js` confirma negação de leitura, listagem e escrita via SDK **inclusive para Master Global**, pois a coleção é exclusiva do backend Admin SDK. PR #46 em rascunho para CI, sem merge/deploy em produção.
- **Pendente:** implementação de visão consolidada somente leitura no painel do Master Local; decisão e implementação posterior de troca segura de empresa operacional com validação de sessão, Firestore Rules e backend, mais homologação real. **NÃO PUBLICADO.**

### M02 — Segunda tentativa de publicação (16/11/2026)

- **Solicitação do proprietário:** “tente novamente” após falha anterior do Firebase Rules.
- **Workflow acionado:** [run 43944097654](https://github.com/integro-app/Integro/actions/runs/43944097654), `deploy-m02-firestore-rules.yml`, exclusivamente `firestore:rules` em `integro-novo`.
- **Validação:** `npm run test:rules` no emulador concluído com **58/58 testes aprovados e zero falhas**.
- **Implantação remota:** três tentativas, todas recusadas com `HTTP 503` no endpoint `firebaserules.googleapis.com/v1/projects/integro-novo:test` (compilação remota); job concluído como `failure`. **Não declarar Rules publicadas.**
- **Ação posterior:** gatilho temporário por push removido; workflow restaurado a `workflow_dispatch`, commit `33cd896`. Nenhuma Cloud Function ou dado operacional foi alterado.
- **Situação:** aguardando funcionamento do serviço Firebase Rules para implantação e testes com usuários reais. M02 permanece **BLOQUEADO PARA PUBLICAÇÃO**.

### M02 — Tentativa de publicação das Rules (16/11/2026)

- **Autorização:** proprietário solicitou expressamente **“publique”**, referente às Firestore Rules da M02; objetivo era publicar somente `firestore:rules` no projeto `integro-novo`, sem alterações de Functions ou dados.
- **CI/deploy:** execução `deploy-m02-firestore-rules.yml`, [run 43940463547](https://github.com/integro-app/Integro/actions/runs/43940463547). Validação em emulador aprovada: **58/58 testes**.
- **Bloqueio remoto confirmado:** Firebase CLI v14.23.0 fez três tentativas no endpoint `firebaserules.googleapis.com/v1/projects/integro-novo:test` e recebeu **HTTP 503** em todas. Workflow encerrou com **failure** na etapa de publicação. **Não há evidência de implantação bem-sucedida das novas Rules**; considerar o projeto de produção com as regras anteriores.
- **Prevenção:** trigger temporário por push foi removido; workflow devolvido a `workflow_dispatch` no commit `532d124`. Não executar novos retries automáticos sem nova verificação da disponibilidade do serviço.
- **Próximo passo:** assim que a API Firebase Rules voltar a funcionar, executar novamente o deploy manual controlado e homologar em produção com funcionário interno, Master Global e Master Local; **M02 segue bloqueada para publicação, não fechada**.

### M01 — Cadastro progressivo por CPF/CNPJ (14/11/2026, BRT)

- **Novo fluxo:** selecionar PF/PJ, digitar CPF/CNPJ com máscara, consultar automaticamente ao completar os dígitos ou sair do campo; dados complementares permanecem ocultos e desabilitados até verificação positiva. Cadastro existente e documento inválido são barrados antecipadamente.
- **Servidor:** `consultarDocumento` em `functions/master-global-onboarding.js` verifica autenticação Master Global, checksum, reserva `documentos_clientes_integro`, `clientes_integro` e `clientes_plataforma`. Resposta expõe apenas disponibilidade e motivo; operação de salvar mantém reserva transacional contra corrida.
- **Regressão:** 3 testes adicionados no arquivo `tests/master-global-onboarding.test.js`, incluindo documento legado, reserva, perfil proibido, fluxo da tela e bloqueio após mudança do documento.
- **Verificação:** execução `Auditoria integrada` #430 aprovada em todos os jobs; `npm run verify` com **651/651 testes aprovados, zero falhas**.
- **Deploy:** Firebase Hosting #729 concluiu com sucesso; Cloud Function `solicitarCadastroDuplicadoV27` atualizada pela execução #3 ([run 43661380149](https://github.com/integro-app/Integro/actions/runs/43661380149)), tentativa 2 concluída com `Successful update operation` e `Deploy complete!`. A tentativa 1 falhou na atualização da Cloud Function, mas o retry teve êxito. Workflow devolvido ao acionamento manual.
- **Aceite parcial do proprietário (15/11/2026):** usuário respondeu **“Validado!”** após testar o fluxo publicado de seleção PF/PJ, máscara, pré-consulta automática e bloqueio/liberação por documento. **Este subfluxo está homologado pelo usuário.** Não há confirmação explícita, nesta etapa, de persistência pós-cadastro, criação de Master Local, bloqueios completos e demais áreas administrativas; **M01 permanece EM HOMOLOGAÇÃO**.

### M01 — Contas Master Local, senha e recuperação (14/11/2026, BRT)

- **Homologação informada pelo proprietário:** empresa ÍNTEGRO e respectivo Master Local criados com sucesso. Considerar criação validada; persistência após novo login, verificação do e-mail de acesso e testes completos de bloqueio ainda não confirmados.
- **Senha inicial:** Firebase Auth já cria uma credencial randômica exclusiva (36 bytes criptográficos + sufixo) e a interface envia link de definição de senha para o e-mail cadastrado. **Não foi implementada senha fixa `123456` em produção**, pois permitiria tentativa previsível de acesso às contas dos clientes.
- **Alteração pelo usuário:** `js/minha-conta.js` exibe formulário de senha atual, nova e confirmação; exige reautenticação no Firebase, mínimo 12 caracteres com letras e números, e encerra sessão após alteração.
- **Recuperação sem e-mail do Master Local:** `master-global.html` adiciona ação `Recuperar acesso` em Masters Locais provisionados; operador Master Global confirma manualmente identidade, gera senha randômica com `crypto.getRandomValues`, invoca callable `redefinirSenhaUsuarioV27`, mostra senha provisória somente uma vez e limpa o conteúdo ao fechar o drawer. Compartilhamento deve ocorrer por canal privado e verificado; não envolve e-mail perdido.
- **Redefinição de subordinados:** Master Local mantém permissões da rotina V27 para usuários da sua própria empresa; o backend `functions/v27-admin.js` agora exige senha de 12 a 128 caracteres com letras e números. Conta Master Global e outro Master Local não podem ser redefinidos por Master Local.
- **Testes:** `tests/password-recovery-m01.test.js` (4 novos testes) incluído no `npm test`; auditoria integrada #437: todas as etapas aprovadas, **655/655 testes unitários aprovados e zero falhas**. Teste funcional com conta real ainda pendente.
- **Publicação:** Firebase Hosting #738 concluiu com sucesso; Cloud Function `redefinirSenhaUsuarioV27(southamerica-east1)` publicada isoladamente no projeto `integro-novo`, workflow `deploy-password-m01.yml` #1 ([run 43662894967](https://github.com/integro-app/Integro/actions/runs/43662894967)) `Deploy complete!`. Workflow restaurado a disparo manual.
- **Risco operacional restante:** recuperação de identidade sem e-mail depende da verificação fora do sistema pelo Master Global; a caixa de seleção apenas registra a declaração, não é prova automática de identidade. Não há declaração de M01 100% fechada.

### M01 — Etapa adicional: guarda de acesso do Master Local (14/11/2026 BRT)

- **Achado:** `criarMasterLocal` podia provisionar conta Auth para cliente com teste expirado, porque verificava apenas `status` e `acessoLiberado`; também não conferia bloqueio divergente entre `clientes_integro` e `clientes_plataforma`.
- **Correção:** reutilizar `empresaLiberada` nas duas coleções, antes de criar usuário no Firebase Auth e novamente dentro da transação, protegendo contra mudança do estado de acesso entre a leitura inicial e a persistência. Clientes ativos permanecem atendidos.
- **Regressões:** `tests/master-global-onboarding.test.js` ganhou 3 cenários: teste expirado, cópia legada bloqueada, reativação que preserva bloqueio manual por usuário e não ressuscita vendedor. `npm run verify`: **658/658 testes** sem falha; auditoria integrada workflow #440 com 4 jobs aprovados; Hosting workflow #742 com sucesso.
- **Publicação da Cloud Function:** workflow `deploy-m02-callable.yml` #4, [run 43663662362](https://github.com/integro-app/Integro/actions/runs/43663662362) **concluído com sucesso** no projeto `integro-novo`, região `southamerica-east1`, função `solicitarCadastroDuplicadoV27`: logs registraram `Successful update operation` e `Deploy complete!`. Apenas essa callable foi atualizada. O workflow foi restaurado ao disparo manual para futuras atualizações de backend.
- **Status:** código, testes e publicação em produção concluídos; validação com conta real de empresa expirada/bloqueada e login do Master Local permanece pendente. **M01 não está fechada**.

### M01 — Senha provisória exibida e troca obrigatória (14/11/2026 BRT)

- **Decisão:** senha inicial individual e aleatória, não `123456` compartilhada. Exibida somente uma vez no popup após criar Master Local, funcionário ÍNTEGRO ou subordinado. Pode ser copiada e compartilhada em canal privado, sem depender do e-mail fictício; link por e-mail continua opcional.
- **Provisionamento:** `functions/master-global-onboarding.js`, `functions/master-global-management.js` e `functions/index.js` retornam senha provisória somente na resposta de criação de conta Auth nova; senha nunca armazenada em Firestore ou logs. Novos perfis canônicos ficam com `trocaSenhaObrigatoria: true` e **`acessoLiberado: false`** até concluírem a troca. Usuários já existentes não são alterados.
- **Primeiro acesso:** `js/primeiro-acesso.js` / `js/auth.js` pedem senha provisória, nova e confirmação, reautenticando no Firebase. `js/services/firestore.js` permite resolver somente a identidade de contas pendentes; os demais acessos seguem bloqueados. A callable existente `solicitarCadastroDuplicadoV27` atende a rota `PRIMEIRO_ACESSO_V1`, verifica próprio UID e tenant, altera a senha no Firebase Auth, libera acesso no perfil, revoga refresh tokens e força novo login.
- **Segurança:** as Rules **já publicadas anteriormente** exigem `acessoLiberado: true` para dados operacionais, portanto o novo cadastro sem acesso não exige alteração das Rules em produção. Backend `iniciarSessaoV27` e `session-authorization.js` também respeitam o estado pendente. Mudanças adicionais de Rules foram testadas no emulador, mas **não publicadas**, devido HTTP 503 do serviço Firebase Rules; não são pré-requisito para o novo bloqueio.
- **Testes:** novos cenários em `tests/primeiro-acesso-m01.test.js`, `tests/auth-diagnostics.test.js`, `tests/master-global-management.test.js` e `tests/master-global-onboarding.test.js`. `npm run verify`: **663/663 testes aprovados, zero falhas**. `npm run test:rules` no emulador passou preservando supervisor, ledger e caixa.
- **Publicações comprovadas:** Firebase Hosting `#780` (e `#777`) com sucesso; as três Cloud Functions `provisionarUsuario`, `solicitarCadastroDuplicadoV27`, `iniciarSessaoV27` atualizadas em `southamerica-east1` no projeto `integro-novo`, workflow `deploy-m01-primeiro-acesso-functions.yml` #3 [run 43666820433](https://github.com/integro-app/Integro/actions/runs/43666820433), com `Successful update operation` e `Deploy complete!`. Workflow de Functions restaurado para acionamento manual após deploy.
- **Pendente de aceite real:** criar conta com e-mail fictício, copiar senha única, entrar, informar senha antiga e criar/confirmar nova, verificar sessão bloqueada antes da troca e novo login funcionando depois. **M01 permanece EM HOMOLOGAÇÃO**, sem declaração de fechamento formal.

### M22 — Padronização da navegação e dos componentes (23/11/2026)

- Branch `feat/padronizacao-global-integro-20261123` e [PR #94](https://github.com/integro-app/Integro/pull/94). Navegação desktop/mobile, componentes compartilhados e telas do Master Global integrados a partir da versão de Caixas da `main`.
- Corrigida a disputa entre as camadas de visibilidade do painel, que ocultava Caixas mesmo quando o módulo estava autorizado. Corrigida também a inicialização do serviço do Vendedor enquanto o caixa ainda carrega.
- **Em homologação.** A matriz, as capturas e as pendências da auditoria integrada estão no [registro de validação](evidencias-homologacao/2026-11-23-padronizacao/README.md).

## 3. Protocolo de avanço (sem pular tópicos)

1. **ALINHAMENTO:** congelar o escopo exato do tópico ativo, regras do proprietário, perfis, botões e comportamento esperado; resolver divergências pertinentes.
2. **INSPEÇÃO:** conferir código real no GitHub, branch e ambiente; listar inconsistências e riscos entre os requisitos e a implementação atual.
3. **CORREÇÃO:** implementar diretamente no fluxo do repositório; preservar o que já funciona e não incluir mudanças desconectadas.
4. **VERIFICAÇÃO:** executar testes de sintaxe, unitários, regressão, integração/Rules/Functions quando cabível; reportar quantidade/resultado **executados de fato**.
5. **PUBLICAÇÃO:** commit, PR/merge quando aplicável, deploy controlado **somente com autorização e pré-requisitos comprovados**; registrar hash e destino.
6. **HOMOLOGAÇÃO:** testar fluxos completos com dados e perfis reais de homologação, interface desktop e celular, persistência no Firestore/ledger e cenários negativos.
7. **ACEITE:** confrontar cada requisito/cenário, registrar evidências, corrigir todos os defeitos críticos/altos e pedir/registrar aprovação do usuário. Só então declarar **100% FECHADO**.

**Importante:** se publicar não for autorizado/possível e a publicação for necessária para provar uma regra, o tópico fica **BLOQUEADO** ou **EM HOMOLOGAÇÃO**, não 100%.

## 4. Condições objetivas para o selo '100% FECHADO'

- [ ] Todos os requisitos do tópico (IDs na especificação) avaliados; divergências pertinentes encerradas ou explicitamente excluídas pelo proprietário.
- [ ] Botões, campos, menus, estados, cálculos, filtros e mensagens do escopo funcionam com dados reais de homologação.
- [ ] Autorizações válidas e proibidas testadas por perfil, empresa e equipe; testes negativos de acesso cruzado.
- [ ] Criação e persistência confirmadas em banco e UI após recarregar/trocar tela/logar novamente.
- [ ] Corridas, duplicidade, idempotência, reexecução/estorno e falhas de rede cobertas quando o tópico tem impacto financeiro.
- [ ] Testes automáticos aplicáveis executados, com resultado e limitações registrados.
- [ ] Teste visual/funcional desktop e mobile para todas as interfaces afetadas.
- [ ] Versão e publicação de Hosting/Rules/Functions/Indexes compatíveis e comprovadas, onde necessário.
- [ ] Sem erros P0/P1 no tópico e sem regressão conhecida em módulo dependente.
- [ ] Evidências registradas (IDs sem dados sensíveis, logs, captura de tela, resultado esperado/obtido, commit/PR, deployment).
- [ ] **Aceite expresso do proprietário** após homologação real.

## 5. Ficha obrigatória de um tópico

Copiar/atualizar esta seção **na mesma ficha ativa** a cada rodada. Não criar uma nova lista concorrente para a mesma pendência.

```md
### TÓPICO ATIVO — Mxx / nome do subfluxo
- Estado: EM ALINHAMENTO | EM DESENVOLVIMENTO | EM HOMOLOGAÇÃO | BLOQUEADO | 100% FECHADO
- Início: AAAA-MM-DD
- Objetivo de negócio:
- Requisitos vinculados: Mxx-Rxx, ...
- Fluxos e perfis:
- Versão inicial / branch / commit:
- Achados reproduzidos:
- Alterações efetuadas:
- Testes realmente executados (com resultados):
- Deploy realmente executado (projeto, componentes, versão, data):
- Homologação manual (desktop/mobile, usuário/perfil, resultado):
- Persistência em Firestore/ledger:
- Regressões verificadas:
- Pendências P0/P1:
- Pendências P2/P3:
- Critérios de aceite comprovados:
- Evidências (links/IDs não sensíveis):
- Aceite do proprietário, data e mensagem:
- Veredito: NÃO FECHADO | 100% FECHADO
```

## 6. Log inicial de evidências e bloqueios

| Data | Escopo | Evidência consultada | Consequência |
|---|---|---|---|
| 06/11/2026 | Geral | `docs/MATRIZ-HOMOLOGACAO-v27.2.md` e documentos históricos | Indícios de código não equivalem a homologação operacional |
| 06/11/2026 | Caixas | Commits recentes de correção de duplicidades, status e botões; issue #15 | Prioridade sugerida para fechamento real |
| 06/11/2026 | Caixa supervisionado | [PR #2](https://github.com/integro-app/Integro/pull/2) aberta | Não tratar a regra de conversão auditável como lançada |
| 06/11/2026 | Dashboard | [PR #31](https://github.com/integro-app/Integro/pull/31) aberta | Layout de referência não pode ser marcado entregue |
| 06/11/2026 | SaaS comercial | [Issue #14](https://github.com/integro-app/Integro/issues/14) aberta | Faturamento Pix/assinatura não homologado |
| 06/11/2026 | Notificações de leads | Commit `374b552` na main; PR #35 inclui etapa backend | Confirmar workflow/Function, integração do navegador e notificação real |
| 06/11/2026 | Chat | Commits de reparo do editor, anexos e não lidas | Ainda exige envio e recebimento real nos dispositivos |
| 12/11/2026 | M22 / Operação vendedor | [CI 43239829227](https://github.com/integro-app/Integro/actions/runs/43239829227) na branch de correção: 59/59 focados, 596/596 gerais, integridade HTML/JS/Hosting/Functions aprovada | Correções só na branch; sem merge, deploy ou homologação visual autenticada |

## 7. Tópico ativo — M22 / Navegação do vendedor (06/11/2026)

- **Escopo pedido:** vendedor padrão sem filhos Cobranças/Vendas na sidebar. Clique em **Operação** abre diretamente cobranças e expõe duas abas **Cobranças** e **Vendas** na parte superior da tela.
- **Implementação em branch:** `fix/vendedor-operacao-abas-topo-20261106`; ajuste localizado em `js/integro-menu-categorias.js` e `css/integro-visual.css`; tela `js/vendedor-unificado.js` preservada.
- **Regressão adicionada:** `tests/sidebar-navigation-regression.test.js` (valida ausência de submenu para vendedor, rota de Operação e visibilidade das abas).
- **Testes executados até aqui:** comparação estática de trechos gravados no GitHub; **suite Node e teste em navegador ainda não executados nesta rodada**.
- **Deploy:** não executado; aplicação publicada não foi alterada.
- **Aceite pendente:** testes de regressão/CI e, após publicação autorizada, clique em Operação, alternância das duas abas, esconder menu, desktop/mobile, e preservação das permissões.
- **Veredito:** EM DESENVOLVIMENTO / HOMOLOGAÇÃO PENDENTE — **NÃO FECHADO**.

## 8. Definição de continuidade

- A instrução **"avance"** significa prosseguir **no tópico ativo**, primeiro corrigindo o que ainda o impede de passar.
- Não mudar de módulo por conveniência nem declarar 'concluído' em razão de commit.
- Se um tópico aparentar estar perfeito, executar seus testes negativos e regressões antes de fechar.
- Depois do **100% FECHADO**, iniciar o próximo tópico definido na sequência priorizada sem reabrir o anterior, salvo regressão comprovada ou nova regra do proprietário.
- Conservar histórico de versões e decisões, sem apagar o que foi estabelecido antes.

**Este é o controle oficial de acompanhamento.** O código-fonte continua sendo prova da implementação; o dossiê de aceite é prova da conclusão operacional.

### M22 — Conciliação de carteira e fechamento (20/11/2026)
- **Estado: EM HOMOLOGAÇÃO, NÃO PUBLICADO, NÃO FECHADO.** PR [#78](https://github.com/integro-app/Integro/pull/78), branch `fix/m22-conciliacao-carteira-caixa-20261120`.
- **Causa comprovada no código:** conferência contabilizava a autoria histórica da venda em vez do responsável atual do cliente; transferência de carteira atualiza cliente, não a autoria da venda.
- **Alterações isoladas:** rota no servidor consulta proprietário canônico do cliente e suas vendas referenciadas; tela Cobranças e regra de leitura priorizam o proprietário atual; testes para cliente transferido, venda antiga e legados. Nenhuma baixa, ajuste financeiro ou migração de dados reais executada.
- **Testes:** CI de código inicial: 761/761 aprovados; auditoria completa e emuladores devem ser confirmados para o último SHA da PR. Publicação em produção depende de autorização e homologação com o caso real das cinco pendências.
- **Risco/dependência:** pagamentos de vendas anteriores após transferência podem exigir evolução de autorização operacional e conciliação da migração; verificar antes de declarar o fluxo completo.
- **Próximo aceite:** conferir, no Firebase real, as cinco vendas e seus clientes canônicos e comparar Cobranças × Conferência do caixa para vendedor e gestor. Não forçar fechamento sem confirmação.

### M22 — Quitados indevidamente cobrados no fechamento (20/11/2026)
- **Estado:** correção em branch `fix/m22-quitados-nao-bloqueiam-rota-20261120`; NÃO publicado, NÃO homologado.
- **Causa técnica:** a rota no backend não descartava vendas com `statusVenda=QUITADO`, enquanto a tela do vendedor as oculta; histórico de parcelas pendentes e saldos residuais podia produzir cobranças invisíveis.
- **Solução:** filtrar vendas encerradas e clientes quitados da rota, preservar pagamentos do caixa; se venda/cliente marcado QUITADO ainda conserva saldo contraditório, mostrar aviso detalhado e bloquear por conciliação financeira, nunca por visita não realizada. Sem alterar dados, saldos ou históricos reais.
- **Teste obrigatório:** reconsultar as cinco vendas apontadas no fechamento e verificar situação, saldos e propriedade em Firestore; confirmar que cobranças reais permanecem e que casos quitados não geram pendência.
- **Auditoria de produção (somente leitura, 20/11/2026):** os cinco IDs completos exibidos no bloqueio (Maria do Carmo, Henrique Soares Muniz, Rafael dos Santos, Pizzaria, Francisco Almeida) são vendas antigas com `ATIVA`, saldos não zerados, vendedor histórico comum e caixas de origem já `FECHADO`. Os cinco clientes foram localizados apenas em `clientes` (legado), sem ficha correspondente encontrada em `clientes_operacionais`. A ficha legada de Maria consta `QUITADO` com saldo contraditório; as outras constam `ATIVO`. Não houve escrita na base.
- **Causa específica comprovada:** a tela do vendedor usa só `clientes_operacionais`, mas a conferência incluía contratos de `clientes` legados de caixas antigos como visitas obrigatórias no caixa atual. A mera troca de status QUITADO não resolveria os cinco casos.
- **Tratamento proposto no PR:** separar contratos históricos sem ficha operacional e sem movimentação no caixa atual em alertas de conciliação não bloqueantes; preservar a dívida e os registros originais sem baixa fictícia. Fichas canônicas com parcelas vencidas continuam bloqueando. Caixa de origem atual ou movimentações reais do caixa atual não recebem exclusão automática.
- **Próximo passo:** verificar CI na versão final, publicar código quando autorizado, repetir fechamento autenticado e elaborar migração auditável das fichas legadas para `clientes_operacionais` sem alterar contratos financeiros.

## 9. Atualização — M22 / Operação do Vendedor (12/11/2026)

- **Base:** `main` em `45019b73d732d3eef10c128452c088e2904b1e0b`.
- **Branch isolada:** `fix/m22-operacao-vendedor-permissoes-abas-20261112`. **Sem merge na main**.
- **Achado 1:** a abertura sempre ativava Cobranças mesmo quando o vendedor tinha somente permissão de Vendas. `js/vendedor-unificado.js` agora seleciona somente abas autorizadas, incluindo negação sem permissão, sem alterar ações de pagamento ou caixa.
- **Achado 2:** `css/integro-visual.css` ainda especificava duas colunas para três ações do topo (Cobranças, Vendas e Fechar caixa). Ajustada a declaração mobile para três colunas, respeitando o restante da estilização.
- **Regressões:** `tests/sidebar-navigation-regression.test.js` exercita quatro perfis de permissão usando o código real extraído em VM e verifica três colunas. `tests/vendedor-unificado-operacao.test.js` foi adaptado à nova guarda de autorização.
- **Primeira rodada CI:** [43239304725](https://github.com/integro-app/Integro/actions/runs/43239304725), 58/59 testes focados; 1 asserção estática antiga incompatível com a nova guarda. Corrigida a expectativa do teste, sem restaurar comportamento inseguro.
- **Rodada CI válida:** [43239829227](https://github.com/integro-app/Integro/actions/runs/43239829227), 59/59 testes focados e 596/596 gerais aprovados; `npm run verify` concluiu também HTML, scripts inline, sintaxe JS, superfície Hosting e sintaxe Functions.
- **Execução de CI:** workflow temporário limitado à branch, sem execução de deploy, removido ao final dos testes.
- **Não executado nesta rodada:** teste manual com login no Hosting, comparação visual em celular/desktop, persistência real Firestore, teste offline/rede, auditoria de permissões nas Rules/Functions. Esses itens não podem ser inferidos do CI.
- **Publicação:** não executada; nenhuma PR foi aberta, pois o workflow existente de PR aciona deploy de prévia Firebase automaticamente.
- **Próximo passo para homologação:** revisar alterações, publicar apenas sob autorização, testar Operação → Cobranças/Vendas/Fechar caixa com perfil vendedor e credenciais de homologação, confirmar permissões restritas, layout no celular, alternância e ausência de regressão de baixas.
- **Veredito:** **EM HOMOLOGAÇÃO PENDENTE / NÃO FECHADO**. A aprovação automatizada não equivale a aceite operacional nem encerra o M22 transversal.

## 10. Frente comercial integrada M08/M09/M12 — 12/11/2026

- **Branch de apresentação:** `feat/demo-cliente-venda-caixa-20261112`, derivada da correção M22. **Sem merge na main.**
- **Novo cadastro (M08):** seller consulta CPF/CNPJ antes de cadastrar; callable `consultarDocumentoClienteV27` acessa somente dados do tenant no servidor, permite reencontrar cliente próprio sem expor documentos de outra carteira.
- **Duplicidade:** bloqueia CPF/CNPJ existente em `clientes_operacionais` e na coleção legada `clientes`. Solicitação passa por `solicitarCadastroDuplicadoV27` e supervisor/gerente pode decidir por `decidirCadastroDuplicadoV27`; autorização expira e é consumida no primeiro cadastro autorizado.
- **Escrita:** `cadastrarClienteOperacionalV27` exige sessão/tenant/ator vendedor/equipe, confere documento e telefone no Firestore dentro de transação, vincula `clientes_operacionais` e `clientes`, reserva documento e audita. Novo fluxo não grava baixa de caixa fictícia.
- **Venda (M09):** `Nova venda` consulta documento e apresenta ficha de cliente próprio ou novo cadastro. Após cadastro seguro, continua na simulação de principal, juros, total e parcela. Confirmação mantém `IntegroVenda.registrarVendaTransacional` com autorização/caixa/ledger existentes, sem simular quitação nem aprovação.
- **Caixa (M12):** tela de conferência evidencia snapshot oficial e permite atualizar valores. Continua bloqueada a confirmação sem baixas e conferência e continua exigindo backend `registrarFechamentoCaixaTransacional`; nenhuma movimentação financeira alterada neste ajuste.
- **UI:** alterações localizadas no vendedor e CSS responsivo, incluindo controle de permissões das abas já tratado no M22.
- **Índices:** foram acrescentados três índices compostos de CPF/CNPJ e telefone por tenant no `firestore.indexes.json`. **Ainda dependem de deploy de índices.**
- **Teste:** suíte focada, suíte geral e verificadores HTML/JS/Hosting/Functions via workflow temporário da branch; registrar link e contagem da execução final aprovada nesta ficha.
- **Pendente obrigatoriamente:** confirmar índice ativo, implantação autorizada das duas Functions e do Hosting, teste Firebase Auth/Firestore real com dois tenants e vendedores diferentes, disparo/decisão de solicitação, cadastro/duplo clique/rede, atualização de carteira/venda/parcelas/ledger e fechamento de caixa real em dispositivo móvel.
- **Importante:** anexos do formulário nesta fase são apenas nomes de arquivo; upload efetivo para Storage não está incluído neste escopo.
- **Veredito:** **EM DESENVOLVIMENTO/HOMOLOGAÇÃO**. Não há autorização para considerar concluído ou apresentado como produção.

## 12. M01 / Master Global — cadastro do cliente ÍNTEGRO e Master Local (13/11/2026)

- **Estado:** EM DESENVOLVIMENTO / HOMOLOGAÇÃO PENDENTE. Branch `feat/m01-master-global-onboarding-20261113`, [PR #43](https://github.com/integro-app/Integro/pull/43). **Sem merge/deploy em produção.**
- **Achado:** `master-global.html` tentava gravar `clientes_integro` diretamente apesar de `firestore.rules` proibir create/update; Master Local era salvo como convite sem Auth funcional.
- **Implementação:** quatro callables `salvarClienteIntegroGlobal`, `alterarAcessoClienteIntegroGlobal`, `ativarTesteClienteIntegroGlobal` e `criarMasterLocalGlobal`, todas protegidas por sessão e perfil. Backend valida CPF/CNPJ, verifica duplicidade, reserva documento, sincroniza `clientes_integro`/`clientes_plataforma`, registra logs e cria usuário canônico no Firebase Auth/Firestore com rollback. UI orienta cadastro do Master Local e envio de link para definir senha, sem compartilhar senha.
- **Segurança:** login global não aceita associação por e-mail sem UID; operações administrativas críticas não usam gravação direta do navegador. **Bloqueio integral no Firestore/Storage NÃO homologado:** duas tentativas de Rules causaram regressão por limite de 1000 expressões no emulador; alterações de Rules revertidas integralmente. O backend financeiro já verifica bloqueio/expiração, mas leituras diretas ainda exigem correção posterior sem regressão.
- **Testes adicionados:** `tests/master-global-onboarding.test.js` e inclusão no `npm test`; sintaxe do novo backend incluída em `test:functions:syntax`.
- **Pendente:** CI do último commit, deploy autorizado de Functions/Hosting e testes reais com Master Global, documento duplicado, Master Local provisionado, entrega de e-mail, primeiro login, bloqueio de tenant e isolamento entre empresas. **Não marcar 100% sem evidências.**

## 13. M01 — Contingência de implantação por IAM (13/11/2026)

- **Hosting:** publicado no Firebase após merge da PR #43 (`313c9a12`).
- **Functions novas:** falha confirmada no [run 43487654006](https://github.com/integro-app/Integro/actions/runs/43487654006): erro interno de criação Gen1 em três endpoints e falta de permissão IAM para definir invoker no quarto. Não declarar onboarding funcional neste estado.
- **Correção:** PR de contingência `fix/m01-master-global-deploy-existing-callable-20261113` passa as quatro ações por `solicitarCadastroDuplicadoV27` (endpoint existente e invoker já aprovado), sob rota `MASTER_GLOBAL_ONBOARDING_V1`, sessão V27 obrigatória e autorização de Master Global validada no servidor. Remove exports das quatro novas Functions para não exigir IAM adicional.
- **Deploy:** workflow `master-global-functions-deploy.yml` atualizado para publicar exclusivamente a callable existente. Homologar CI, deploy e cadastro real antes de fechar M01.

## 14. Auditoria de fechamento M01 — Master Global (13/11/2026)

- **Escopo prioritário solicitado:** conferir e concluir telas, botões, formulários, dados, vínculos, usuários, planos, departamentos, notificações, chat, configurações, auditoria e relatórios.
- **PR:** [#45 — Fechamento M01](https://github.com/integro-app/Integro/pull/45); branch `feat/m01-master-global-complete-20261113`. **Estado nesta atualização:** implementação submetida à CI; **não considerar publicada antes de workflow concluído**.
- **Achados confirmados no código:** usuários internos eram criados sem Auth; planos/departamentos/configuração tentavam gravação direta em coleções sem Rules; logs globais eram ilegíveis diretamente; notificações globais não podiam ser marcadas lidas; botões editar ignoravam IDs; configurações não eram recuperadas; relatórios ausentes; chat exigia tenant que Master Global não possui.
- **Implementação:** backend `master-global-management.js` sob callable existente `solicitarCadastroDuplicadoV27`, sessão V27 e perfil global; criação/edição de usuário interno com Auth e UID canônico; edição de Master Local; planos/departamentos com estado e validação; configuração persistente; avisos globais com leitura por usuário; listagem de logs; relatórios CSV com distinção explícita entre mensalidade potencial e receita recebida; chat administrativo isolado; erros de consulta não viram zeros.
- **Segurança:** bloqueio do cliente ÍNTEGRO revoga `acessoLiberado` e marca `empresaBloqueada` em seus usuários de forma transacional (limite explícito de 350 usuários); reativação restaura o estado individual anterior, sem liberar usuários já bloqueados. As Rules e a sessão existentes já exigem `acessoLiberado=true`. Tentativa de acrescentar expressão de Rules para flag adicional causou regressão no emulador (limite de 1000 expressões) e foi **revertida integralmente**; nenhuma alteração em Rules será publicada neste escopo.
- **Testes:** `tests/master-global-management.test.js`, ampliação de `tests/master-global-onboarding.test.js` e `tests/firestore-rules.test.js`. CI inclui regressões financeiras, clientes, Auth/Firestore e Rules.
- **Portal interno:** `usuario-integro.html` criado e rota de login do perfil `usuario_integro` corrigida; `Validators.validarUsuario` passa a permitir usuários internos sem tenant, mantendo a exigência para operadores. Portal mostra somente perfil, avisos e chat autorizados, sem CRUD do Master Global. O endpoint `provisionarUsuario` existente passa a exigir sessão válida e empresa operacional ativa.
- **Saneamento legado:** usuários internos criados anteriormente sem Auth recebem ação explícita `Provisionar Auth`, que cria perfil canônico, inativa o registro legado e gera link de senha; conflitos com Auth preexistente exigem reconciliação manual, sem assumir identidades por e-mail.
- **Dependências que impedem 100% nesta fase:** testes manuais com Master Global e usuário interno reais, e-mail de ativação, primeiro login, inspeção visual desktop/mobile, bloqueio/reativação real do tenant, verificação de expiração automática de testes no acesso direto Firestore/Storage, integração de faturamento efetivamente recebido (M21), escala/paginação além de limites seguros, validação do chat por usuários internos fora da tela Master Global e aceite do proprietário.
- **Veredito:** **NÃO FECHADO** até conclusão das evidências de homologação; não confundir deploy/CI com 100% operacional.

## 15. M01 — Evidências de publicação e homologação técnica (13/11/2026)

- **Merge:** [PR #45](https://github.com/integro-app/Integro/pull/45), commit de produção `28ad161a77bcf7944a638a6a6ec8b3f3f8871309`.
- **CI da versão aprovada:** [Auditoria integrada 43512447208](https://github.com/integro-app/Integro/actions/runs/43512447208): **636/636 testes de código aprovados**, integridade de 9 HTML, scripts inline, sintaxe JS, Hosting, integrações Auth/Firestore de Clientes, Vendas/Financeiro e Rules/Storage aprovadas.
- **Hosting:** [deploy 43512820209](https://github.com/integro-app/Integro/actions/runs/43512820209) **sucesso**; inclui `master-global.html` e novo `usuario-integro.html`.
- **Backend Master Global:** [deploy 43512820602](https://github.com/integro-app/Integro/actions/runs/43512820602) **sucesso**; callable existente `solicitarCadastroDuplicadoV27` atualizada, seguida de `provisionarUsuario`; **636/636 testes gerais e 11/11 testes de onboarding aprovados**.
- **Smoke test externo sem login:** `usuario-integro.html` retornou HTTP 200, encaminhou usuário não autenticado ao login e não exibiu conteúdo interno.
- **Regras:** `firestore.rules` e `storage.rules` não foram alteradas no merge. O bloqueio de tenant passa a revogar `acessoLiberado` dos usuários por transação, respeitando as Rules existentes.
- **Pendências impeditivas de 100%:** ainda não foram realizados testes autenticados reais de cadastro de cliente, plano, Master Local, usuário interno, e-mail, login, bloqueio/reativação, avisos, chat, relatório CSV, nem validação visual com sessão real em desktop/mobile. A expiração automática do teste em acesso direto a dados, o suporte a empresas com mais de 350 usuários e faturamento efetivamente recebido (M21) seguem pendentes.
- **Estado formal:** **EM HOMOLOGAÇÃO / NÃO FECHADO**. Publicação e testes automatizados concluídos; o aceite operacional exige evidências com contas reais e aprovação do proprietário.


### M03 — Card único de carregamento de login (19/11/2026)

- **Diagnóstico:** duas estruturas de loading com CSS e logos distintos entre `index.html` e painéis, criando troca perceptível de tamanho/posição. Master Global ainda mostrava `ÍNTEGRO.` em vez de `ÍNTE` branco + `GRO` laranja; alguns perfis reiniciavam a porcentagem da etapa visual em zero após navegação.
- **Correção em homologação:** um conjunto de estilos autoritativo em `css/integro-loading.css` para login e boot dos perfis (mesmas dimensões, centralização, cores, spinner e posição da barra); cache atualizado em login/Master Local/Master Global/Vendedor; logos e títulos unificados; `js/integro-loading-handoff.js` restaura imediatamente o percentual do login e `master-global.html`/`vendedor.html` respeitam a progressão contínua; `js/auth.js` atualiza ARIA.
- **Regressão:** `tests/production-shell.test.js` verifica consistência do HTML/CSS e progresso monotônico na troca de rota. Sem alterações nas regras Firebase, contas, sessão e negócio.
- **Status:** em desenvolvimento/homologação, sem merge/deploy em produção; falta CI e conferência visual/autenticada de login, transição e mobile para aceite final. M03 permanece aberto.

### M02 — Fechamento: isolamento e atendimento auditado (05/12/2026)
- PR #111: auditoria 47529432239 confirmou 867/867 código, 23/23 financeiro, 62/63 Rules e 7/8 clientes. Dois bloqueios: reinicialização indevida do SDK no teste de apropriação de tenant e alteração direta de statusAtendimento pelo vendedor sem evento do backend.
- Correção pontual: reutilizar uma instância Firestore por contexto no teste, verificar que o registro original permanece íntegro e impedir a alteração direta de statusAtendimento no caminho genérico do vendedor, preservando a regra específica de devolução de lead.
- Estado: homologação pendente da nova CI; PR #112 ainda exige validação e reconciliação com #111. Sem merge, deploy de produção ou alteração de dados reais. Próximo passo: verificar as duas suítes e, se verdes, validar vínculos legados em ambiente autorizado.

### M02 — Auditoria integrada aprovada e diagnóstico de vínculos (05/12/2026)
- CI do commit ce1bdac: 867/867 código, 63/63 Rules, 8/8 Clientes e 23/23 Vendas/Financeiro. [Execução](https://github.com/integro-app/Integro/actions/runs/47529939680). Preview aprovado; sem deploy de produção.
- Incorporada proteção complementar de aliases reservados de perfil do PR #112, com regressão em autopromoção e subordinados. Nova CI obrigatória antes de merge.
- Diagnóstico de vínculos: script existente de leitura, saída agregada sem identificadores, limite de 5000 registros por coleção (excesso aborta, não certifica), teste sintético e workflow dedicado à branch de auditoria. Nenhuma alteração automática de registros. Inconsistências são indícios para revisão, não autorização de correção. Resultado da leitura real ainda pendente. Não fechar M02 sem evidências e aceite.

### M02 — Classificação dos vínculos de produção (05/12/2026)
- Auditoria integrada e preview do commit dce5614 aprovados. Leitura real 47530577370 concluída: 885 documentos em 14 coleções; 42 ocorrências (30 pagamentos, 4 vendas, 4 parcelas, 3 usuários, 1 caixa). Exit 2 indica inconsistências, não falha de acesso.
- Diagnóstico refinado distingue destino sem tenant de referência realmente cruzada, cliente ambíguo, alias Auth e documento canônico divergente; apresenta contagens por tipo de vínculo e documentos afetados, sem IDs. Evidência única de tenant não autoriza migração. Nova execução de leitura com testes sintéticos, sem alteração de dados reais.
- Próximo passo: avaliar a classificação e preparar plano de regularização verificável; não executar gravações sem autorização específica. M02 não fechado.

### M02 — Plano de regularização conservador (05/12/2026)
- Leitura 47531153771: 885 documentos, 36 afetados, 42 ocorrências. Nenhuma referência explicitamente cruzada confirmada pelo auditor; cinco destinos sem tenant, três aliases Auth do mesmo tenant, 24 pagamentos sem parcela. Um tenant ausente com evidência única e seis sem evidência suficiente. CI integrada 47531157136 aprovada.
- Plano somente leitura: recuperar parcela apenas quando ledger único contém ID explícito, venda, caixa, cliente, tenant, valor em centavos e estado confirmado coerentes. Simula patch exclusivamente de parcelaId em memória; nunca grava nem escolhe por valor/data. Demais casos seguem revisão documental, aliases preservados. Saída agregada e testes de rejeição; nova execução obrigatória. Nenhum saldo, usuário ou registro de produção alterado.

### M02 — Fechamento da etapa de simulação de regularização (13/12/2026)
- Evidência de 05/12/2026: [auditoria somente leitura 47531603199](https://github.com/integro-app/Integro/actions/runs/47531603199), commit fa6aba1. Testes específicos 6/6; leitura autenticada concluída, 885 documentos, 36 afetados, 42 ocorrências. Exit 2 sinaliza pendências de dados, não interrupção da simulação.
- Resultado: 24/24 pagamentos sem parcela classificados como LEDGER_AUSENTE pelo critério de tipo PAGAMENTO e origemId; 0 candidatos à correção automática, 42 ocorrências antes/depois da simulação, 0 gravações. Não se conclui inexistência de outras evidências históricas. Três aliases Auth preservados; 15 ocorrências restantes requerem revisão documental. Não atribuir parcela por valor ou data.
- [Auditoria integrada 47531607387](https://github.com/integro-app/Integro/actions/runs/47531607387): 867/867 código, 63/63 Rules, 8/8 Clientes, 23/23 Vendas/Financeiro. Total 961/961, além de 6/6 testes específicos acima. Preview aprovado. Nenhum merge ou deploy de produção.
- Etapa de simulação concluída com resultado negativo de elegibilidade, não equivale à regularização do banco nem ao aceite formal de M02. Dados refletem leitura de 05/12, não fotografia de 13/12. Próxima etapa: identificar evidências explícitas alternativas em histórico de cobranças e registros legados; reconciliar por tenant e venda, validar ausência de duplicidade e preservar histórico. Atualizar leitura antes de qualquer proposta de gravação. Não gravar sem autorização específica e evidências suficientes.

### M02 — Rastreio histórico dos pagamentos (13/12/2026)
- Fonte confirmada no código: logs REGISTRAR_PAGAMENTO/CORRIGIR_PAGAMENTO têm pagamentoId, parcelaId, vendaId, clienteId, caixaId, tenant e valorNovoCentavos; parcelas guardam ultimoPagamentoId. Histórico de não pagamento não é prova de pagamento.
- Implementado rastreio direcionado por pagamentoId, até 50 logs por pagamento e 500 pagamentos, saída agregada. Candidato exige log e ponteiro concordantes, tenant/cliente/venda/caixa consistentes, estado confirmado e soma das baixas igual ao valor pago da parcela. Evidência conflitante, parcial ou ambígua permanece pendente. Simulação somente em memória; nenhuma gravação e nenhuma atribuição por aproximação de valor/data.
- Nova leitura real e testes necessários para fechar esta etapa; não declarar regularização efetiva ou aceite M02 antes de evidência. Preservar saldos, históricos e regras de produção.

### M02 — Rastreio histórico concluído (13/12/2026)
- [Auditoria real 49129714765](https://github.com/integro-app/Integro/actions/runs/49129714765), commit 4de453b: testes específicos 9/9, leitura autenticada concluída, 24/24 pagamentos sem parcela avaliados. 16 referências explícitas sem corroboração, 5 sem referência explícita e 3 evidências conflitantes. 19 pagamentos têm ponteiro em parcela; nenhum log, histórico de cobrança ou ledger correspondente localizado pelos critérios explícitos empregados.
- Resultado: 0 candidatos à regularização pelos critérios conservadores; 42 ocorrências antes/depois; zero gravações. Exit 2 mantém a indicação de pendências reais. Rastreio concluído, recuperação efetiva não concluída: não atribuir parcelas por suposição nem excluir documentos. O conflito ainda não comprova cruzamento de empresas; pode ser mais de um ponteiro ou divergência de tenant.
- Próximo passo: conciliar os saldos e os totais por empresa/venda/parcela com as fontes persistidas e classificar os registros legados como confirmados, inconsistentes ou não verificáveis; obter documentação original para os casos sem corroboração. Nenhuma alteração real sem autorização específica, evidências e plano reversível. M02 permanece aberto.

### M02 — Fechamento financeiro e desempenho (13/12/2026)
- Rastreio histórico: 24/24 investigados, zero candidatos com prova suficiente; 42 ocorrências em 36 documentos. Não regularizar por suposição.
- Adicionado diagnóstico aritmético em centavos por empresa/venda/parcela/cliente/caixa, com distinção entre coincidência, divergência e ausência de prova. O saldo de caixa comparado ao ledger disponível não certifica completude; estornos exigem conferência específica. Relatório agregado, sem escrita.
- Otimização pontual de calcularConferencia: índices locais de ledger/origem, parcela e IDs de pagamentos/vendas, preservando multiplicidade e ordem. Não altera layout, regra de negócio ou consultas de produção; ganho de latência precisa ser medido.
- Etapas 8–11: execução de auditoria e testes necessária. Regularização e publicação bloqueadas enquanto inconsistências reais não forem esclarecidas; nenhuma gravação, merge ou deploy live. Não declarar fechamento integral.

### M02 — Resultado da conciliação de produção (13/12/2026)
- [Auditoria 49130855398](https://github.com/integro-app/Integro/actions/runs/49130855398), commit 0f0d2ab: 11/11 testes específicos, leitura de 885 documentos, 42 ocorrências em 36 documentos. Sem gravação. Comparação aritmética: venda/equação 30 coincidem, 4 não verificáveis; venda/recebimentos 31 coincidem, 1 diverge, 2 não verificáveis; venda/parcelas 30 coincidem, 4 não verificáveis; carteira/clientes 53 coincidem; parcela/baixas 242 coincidem, 84 não verificáveis; parcela/equação 107 coincidem, 219 não verificáveis; pagamentos ativos 112 com vínculo/valor presentes, 26 não verificáveis; caixa/ledger disponível 1 coincide, 2 não verificáveis (3 caixas não excluídos pelo filtro de atividade; não certifica os outros 63). Contagens não provam completude das fontes nem fechamento de valores reais.
- Bloqueio concreto: uma divergência no total recebido da venda e ausência de comprovação nos registros legados; 24 pagamentos sem parcela continuam sem prova suficiente. Etapa 8 executada, mas não conciliada integralmente; etapa 9 bloqueada; etapa 10 otimização pontual implementada, auditoria integrada 49130860255 ainda em execução e sem benchmark de latência real; etapa 11 não publicada. Hosting preview não é produção. A autorização de publicar não elimina a exigência de integridade.
- Próximo passo único: diagnosticar a venda cujo recebido diverge, mediante fontes persistidas e documentação original; não realizar ajuste contábil por diferença ou estimativa. Validar testes de caixa da otimização antes de qualquer release. Nenhum merge/deploy/gravação.

### M02 — Diagnóstico dirigido da divergência de recebimentos (13/12/2026)
- Comparação adicional por venda com recebimentos divergentes: totais de parcelas, ledger, pagamentos sem tenant, excluídos/inválidos e aliases monetários. Identificadores e valores individuais não são publicados; não há escrita. Somente candidato de revisão se existir prova explícita independente de parcela, caixa, cliente e ledger. Diferença coincidente com valor não autoriza migração. Aguardar leitura real e testes antes de concluir causa ou corrigir produção.

### M02 — Diagnóstico de recebimentos concluído (13/12/2026)
- [Auditoria 49131089095](https://github.com/integro-app/Integro/actions/runs/49131089095), commit 201685f: 13/13 testes específicos aprovados. Uma venda divergente: totalPago gravado menor que a soma dos pagamentos confirmados; soma de valores pagos das parcelas coincide com totalPago da venda; ledger correspondente não verificável. Nenhuma evidência suficiente para ajuste automático (0 candidatos, 0 gravações). Não é prova de pagamento duplicado, nem autoriza aumentar totalPago ou estornar créditos.
- [Auditoria integrada da otimização 49130860255](https://github.com/integro-app/Integro/actions/runs/49130860255) concluída com sucesso: 867/867 código, 63/63 Rules, 8/8 Clientes, 23/23 Vendas/Financeiro. Ganho de latência ainda não medido em ambiente operacional. A nova versão permanece em branch.
- Bloqueio de fechamento: comprovação independente dos recebimentos originais da venda divergente (comprovantes/registro de caixa ou exportação histórica). Não repetir auditorias genéricas sem nova evidência. Regularização e publicação não realizadas; preservar saldos e histórico. M02 permanece aberto.

### Caixa — trava de saldo e movimentações operacionais (13/12/2026)
- Identificada venda sem saldo: subtração do principal sem trava no backend. Nova trava dentro da transação, antes de gravar venda, parcela, ledger ou saldo. Repetição idempotente preservada. Não alterar a venda de teste existente nem criar crédito fictício.
- Ingresso administrativo, aprovação de ingresso, gasto e retirada encaminhados à callable operacional existente com ação explícita e sessão protegida (restrição IAM a novos endpoints). Backend valida tenant, perfil, equipe, dono do caixa, categoria e saldo; ledger, caixa, aprovação e log na mesma transação. Vendedor não credita o próprio caixa sem aprovação. Editar/cancelar legado mantém fluxo existente, com proteção de débito no serviço; revisão de segurança desses caminhos permanece separada.
- Testes em emulador agora financiam os caixas de teste; acrescentada regressão sem saldo e conciliação de ingressos/gastos/retiradas. Validação e publicação pendentes até confirmação dos jobs.

### Caixa Operacional — separação do Controle Financeiro Empresarial (13/12/2026)
- Proprietário confirmou: contas a pagar/receber constituem módulo adicional; ingressos, gastos e retiros do vendedor pertencem ao produto operacional principal.
- Corrigida disputa pela raiz DOM financeiroUnificadoRoot: tela financeiroOperacional exclusiva de caixa/ledger/aprovações e tela financeiro exclusiva de contas empresariais. Atalhos de caixas e aprovações não abrem o empresarial. Perfil financeiro inicia no operacional. Menu empresarial identificado como Controle Financeiro. Sem migração ou alteração de registros.
- Permissões operacionais separadas de controleFinanceiro.ver; solicitações empresariais excluídas das listas operacionais. Contratação comercial e enforcement de planos no backend dependem de cadastro de entitlement existente ou definição posterior; não inventar campo. Validação integrada e deploy pendentes.

### Caixa Operacional — correção do limite de consulta em produção (13/12/2026)
- Evidência do proprietário: tela publicada retorna "Limit value in the structured query is over the maximum value of 10000". Causa localizada: listarLancamentosPorPeriodo envia limit(10001), rejeitado mesmo sem lançamentos.
- Consulta paginada por ID documental, páginas de até 1000, sempre com filtro de tenant; preservado teto de segurança de 10000 registros com leitura adicional de 1 para detectar excedente. Falha ou duplicidade interrompe o resumo em vez de exibir valores parciais. Asset versionado. Sem alterar dados, regras ou layout.
- Regressões de caixa vazio, leitura compartilhada, múltiplas páginas, limite exato, excedente e falha de leitura. Publicação e aceite dependem das evidências de execução.

### 13/12/2026 — M06: conciliação do resumo de vendas

- **Em homologação, não publicado:** [PR #120](https://github.com/integro-app/Integro/pull/120). Resumo e KPI do Master Local usam a mesma data operacional e o mesmo conjunto de vendas válidas, em centavos; sem mudança de layout ou gravação de dados.
- **Evidência:** 7 testes focados passaram, incluindo casos legados, cancelados, de outra empresa e sem vendas no dia; 9 telas passaram na validação HTML. Falta validação visual autenticada e aceite.

- **Navegador autenticado:** o recálculo da página ainda priorizava a data legada e o valor emprestado sem ledger. Corrigida a data operacional e o valor canônico em centavos no caminho alternativo; o ledger continua prioritário. A comparação sintética passou de KPI R$ 25,00 versus resumo R$ 31,05 para R$ 31,05 nos dois.

### Caixa Operacional — envio de lançamento administrativo (13/12/2026)
- Print em produção: `categoriaId is not defined`. Causa: saveMovement declarava categoryId e usava categoriaId como variável não declarada no payload e metadados. Corrigidos ambos os campos, sem alteração de regra financeira ou layout.
- Regressão executa a função real de envio para ingresso, gasto, retirada e edição, valida categoria, centavos, caixa, tenant e natureza. Serviço transacional simulado; não certifica gravação autenticada em produção. Publicação pendente de evidência.

### 13/12/2026 — M12: ingresso autenticado e reenvio em homologação

- **Em homologação, não publicado:** [PR #117](https://github.com/integro-app/Integro/pull/117). Master Local registrou um ingresso de R$ 30 no desktop e no Android simulado. Saldos do caixa foram lidos após cada clique e subiram exatamente R$ 30 por operação. O teste desktop descartou a resposta após a gravação e reenviou a mesma operação, sem novo débito/crédito nem duplicação.
- **Ambiente:** navegador Chromium, Firebase Auth/Firestore/Hosting locais e código real dos endpoints chamado por transporte HTTP local autenticado. Nenhum cliente ou dado de produção. Testes não equivalem a aceite do dispositivo físico nem homologação integral do ciclo do vendedor.

### 13/12/2026 — M12/M22: cobrar imediatamente após criar venda

- **Reproduzido em homologação:** após confirmar uma nova venda, a aba Cobranças exibia a venda, mas recusava a baixa dizendo que não havia parcela disponível. A atualização parcial reutilizava a lista de parcelas lida antes da venda.
- **Correção:** recarregar as parcelas sem cache no fluxo de confirmação da venda e atualizar Cobranças se o vendedor tiver mudado de aba durante a leitura. Permissões, transações e layout preservados.
- **Evidência:** 20 testes focados passaram. No desktop com dados sintéticos: venda de R$ 100 com 20% de juros deixou carteira em R$ 120 e caixa em R$ 400; baixa de R$ 30 deixou carteira em R$ 90 e caixa em R$ 430; divergência de R$ 0,01 foi bloqueada e fechamento de R$ 430 persistiu. Não houve gravação ou aceite em produção.

### 14/12/2026 — Caixa operacional: lançamentos do perfil Administrativo

- **Em homologação, sem publicação:** Movimentações mantém o submenu aberto no celular, a gaveta aplica os filtros ao extrato e a consulta de Administrativo não apresenta ação de estorno. Nenhuma mudança de layout, regra do Firestore ou registro real.
- **Evidência:** Chromium desktop e Android simulado, com autenticação e dados sintéticos nos emuladores. O menu abriu o extrato, exibiu R$ 12,49 de gasto e R$ 30,00 de ingresso, excluiu os R$ 99,00 de outra empresa, filtrou por responsável e abriu o detalhe sem edição, exclusão ou estorno. 39 regressões focadas e 888 testes automatizados aprovados. Pendente aceite e publicação.

### 14/12/2026 — Caixa operacional: saldo exibido na conciliação histórica

- **Em homologação, sem publicação:** o detalhe do diagnóstico de caixas legados podia exibir o saldo esperado no lugar do saldo gravado. O detalhe usa agora o saldo gravado normalizado pelo mesmo serviço que calcula a divergência. Não altera regras, fórmulas, permissões ou registros.
- **Evidência:** dois testes de regressão reproduziram a falha antes da correção e passaram depois: caixa encerrado com R$ 132,99 gravados em formato legado contra R$ 133,00 de lançamentos, divergência de R$ 0,01 visível e caixa preservado. 97 testes direcionados aprovados. A conciliação do histórico real e o teste físico permanecem pendentes.

### 14/12/2026 — Clientes do vendedor: busca na carteira e nos leads

- **Em homologação, sem publicação:** o filtro por nome aceita pesquisa sem acentos; o filtro numérico encontra documento e telefone com ou sem máscara, inclusive em leads sem ficha. Preservados escopo existente, filtros, layout e gravações.
- **Evidência:** os dois testes novos falharam na versão anterior e passaram com a correção. Renderização da tabela e dos cards testada com dados sintéticos; cliente de outro vendedor ausente. 52 testes direcionados aprovados. Falta aceite em aparelho físico.

### 14/12/2026 — Clientes: redistribuir lead devolvido sem vendedor

- **Em homologação, sem publicação:** a transferência partia de um vendedor mesmo quando o lead devolvido não tinha mais vínculo, impedindo a redistribuição. A ausência de vendedor de origem agora é tratada, e a transferência do cadastro devolvido reabre o atendimento para o novo responsável. O fluxo de publicação existente observará o arquivo correspondente.
- **Evidência:** regressão nova falhou na versão anterior com a origem vazia e passou após o ajuste. Nove integrações Auth/Firestore passaram com dados fictícios. Na nova integração, Master Local redistribuiu o lead, o novo vendedor recebeu o cadastro e um aviso, e o vendedor anterior e a outra empresa não conseguiram ler o cadastro. Sem alterações de dados reais.

### 14/12/2026 — Clientes: devolver lead sem indicação vinculada e redistribuir

- **Em homologação, sem publicação:** a devolução deixava o identificador do responsável anterior. O serviço da tela passa a usar a operação autenticada de Clientes, que remove os vínculos ativos e registra o motivo na mesma transação. Preservados os fluxos de indicação e as regras do Firestore.
- **Evidência:** o teste do serviço da tela com Auth/Firestore locais falhou no código anterior com o vínculo ainda preenchido. Com a correção, o vendedor devolveu o lead fictício, o gestor o redistribuiu e o novo vendedor recebeu um aviso. Validados motivo obrigatório, bloqueio por histórico sinalizado, acesso do vendedor anterior no cenário testado e separação entre empresas. Nove integrações aprovadas, sem acesso a dados reais.
- **Próximo passo:** publicar serviço da tela e callable em conjunto, após autorização específica; a validação do menu em celular físico segue pendente.

### 14/12/2026 — Caixa operacional: fechamento histórico sem depender da carteira atual

- **Em homologação, sem publicação:** o diagnóstico de caixa encerrado chamava a conferência operacional do vendedor, o que podia impedir a leitura de caixas antigos ou comparar com a carteira atual. O diagnóstico histórico consulta o fechamento gravado, confronta com os lançamentos e distingue valor esperado, informado, diferença e ausência de registro. Para caixa aberto, o fluxo de conferência continua o mesmo.
- **Evidência:** três regressões financeiras falharam no código anterior (vendedor antigo indisponível, fechamento ausente e valor zero); passaram após a correção. A tela também foi testada: R$ 0,00 não vira ausência e fechamento ausente não é exibido como conferido. 101 verificações direcionadas passaram. Somente dados fictícios; não houve alteração de saldo, fechamento, permissão ou lançamento.
- **Próximo passo:** publicar a correção e, em etapa separada e autorizada, conferir caixas reais de uma empresa e período definidos, somente em leitura.

### 14/12/2026 — M15: decisão única de aprovação no servidor

- Em homologação: duas decisões concorrentes podiam ser aceitas para a mesma solicitação. Agora a decisão, efeitos sobre lançamento, auditoria, notificação e eventual baixa retroativa são gravados na mesma transação. Uma rejeição não substitui baixa legada já vinculada. Permissões, regras do Firestore e caixa operacional não foram alterados.
- Antes da correção, dois cenários concorrentes falharam no emulador. Depois, 28 integrações de Financeiro/Vendas e os 896 testes do verificador passaram, com dados fictícios. No teste de saldo, uma baixa de R$ 30 deixou R$ 70 dos R$ 100 iniciais, sem duplicação.
- Pendente: revisão de CI, autorização específica de publicação, verificação da função publicada e aceite conjunto. Não houve leitura, conciliação ou ajuste de registros reais.

### 14/12/2026 — M15: retorno de aprovação no Financeiro Empresarial

- Em homologação: a tela de Aprovações não bloqueava reenvio enquanto a decisão era processada, e o contador podia ficar desatualizado após a carga. Agora mostra envio em andamento, atualiza o contador e não reabre uma solicitação confirmada quando falha a releitura da fila. Rejeição sem motivo não é enviada. Permissões e transações de servidor ficam inalteradas.
- Evidência: a regressão reproduziu a falha no código anterior e passou após a correção. 31 verificações focadas e 897 testes do verificador do projeto aprovados. Sem alterações de configuração, pagamentos ou registros reais.
- Pendente: publicação da versão autorizada e aceite conjunto com os demais fluxos. Confirmação simultânea em sessões diferentes não faz parte deste ajuste de tela.
- Em Chromium com respostas simuladas, a aba permaneceu aberta após falha de atualização: clique de aprovação em 1440 px e rejeição por toque em 390 px aprovados. Sem teste em aparelho físico.

### 14/12/2026 — M06: Carteira vigente e Caixa do Master Local

- Em homologação: o saldo histórico do último caixa fechado prevalecia no visor atual, ocultando baixas do dia. A data operacional em YYYY-MM-DD também podia virar o dia anterior em São Paulo, zerando o Caixa do dia. O painel e as gavetas agora usam o saldo em aberto atual, preservam a referência histórica, somam apenas caixas ativos da data e priorizam centavos.
- Em Chromium desktop (1440 px) e mobile simulado (390 px), com sessão Master Local no Auth emulado e documentos Firestore fictícios, uma baixa real do handler de R$ 30,00 mudou Carteira de R$ 195,00 para R$ 165,00 e Caixa de R$ 625,00 para R$ 655,00. O recebido exibiu R$ 30,00; as duas gavetas bateram com os cartões e o histórico anterior continuou em R$ 195,00. Registro de outra empresa não compôs os valores. A interface isolada usou o componente real do painel, não uma navegação completa após login.
- Regressões direcionadas: 19 aprovadas; incluem saldo zerado, caixa inativo, centavos e data operacional. Sem alteração em Firestore Rules, Functions, dados reais ou produção. Próximo: CI, publicação autorizada e validação final no aparelho.

### 14/12/2026 — M16: sino, contador e leitura de avisos

- Homologação isolada com os componentes reais do sino e da gaveta no Chromium (1440 px e 390 px), Auth e Firestore emulados: Master Local de duas empresas fictícias abriu a gaveta com um clique/toque e viu só o aviso da própria conta. «Marcar lidas» atualizou o registro no Firestore e removeu o badge; fechar devolveu foco ao sino e um novo aviso reapareceu no contador sem atualizar a página.
- 27 regressões automatizadas de notificações passaram. Nenhuma mudança no produto ou na produção. Não equivale a teste de rotas, lixeira, aparelhos físicos ou do histórico real.

### 14/12/2026 — M16: abertura do aviso de solicitação de venda

- Ao abrir um aviso `SOLICITACAO_VENDA` de origem indisponível, a lista podia abrir sem a solicitação e o aviso sumia da contagem de não lidos. O roteador agora só confirma a abertura se a Central de Gestão destacar o cartão da solicitação indicada; sem cartão ou sem ID, não registra a leitura. Links gerais de Aprovações continuam abrindo a lista.
- Chromium com Auth e Firestore emulados, sino e Central reais em página de teste: a solicitação correta recebeu foco e a leitura ficou salva (1440 e 390 px). Com origem inexistente, a interface avisou da falha e preservou o aviso como não lido. 28 regressões direcionadas passaram.
- Em homologação, sem publicação. Escopo: abertura de aviso já recebido, não emissão. Não foram usados dados reais nem aparelhos físicos. Próximo passo: validar a prévia da correção após autorização.

### 15/12/2026 — M10: permanência de Não pago na Operação do vendedor

- Com o histórico já em cache, o servidor registrava «Não pago», mas o cartão voltava a exibir a baixa como pendente ao alternar Cobranças → Vendas → Cobranças. A confirmação agora força nova consulta do histórico, mesmo quando existe uma atualização anterior em andamento, e repõe o cache.
- No Chromium, com módulos reais do cartão e das abas, conta de vendedor e Firestore emulados, o estado permaneceu ao trocar abas no desktop (1440 px) e ao reabrir em sessão móvel simulada (390 px). Houve um histórico e nenhum pagamento; o caixa manteve R$400,00 e a carteira R$120,00, sem novo lançamento no ledger. Passaram 42 regressões focadas.
- A correção é de exibição/atualização, sem mudar cálculo, regras, dados reais ou produção. Próximo passo: publicar após autorização específica.

### 15/12/2026 — M12: isola o cenário de fechamento na auditoria integrada

- A auditoria conjunta do PR #154 contabilizava uma cobrança fictícia a mais quando a aprovação concorrente terminava em aprovação. Os testes de aprovação e fechamento compartilhavam o vendedor; a venda de aprovação no outro caixa gerava primeira parcela pendente em 15/12. Reproduzido localmente selecionando temporariamente esse desfecho válido, sem retirar a concorrência do teste final.
- O cenário de fechamento tem agora vendedor sintético exclusivo. Continua a conferir zero pendências de cobrança e zero diferenças financeiras antes de fechar; não fecha caixas de outros cenários nem altera qualquer regra do sistema.
- Os quatro arquivos da auditoria passaram juntos (28 testes) tanto no desfecho controlado quanto após restaurar o teste concorrente original. Nenhum código de produção, permissão, cálculo ou dado real foi alterado. O próximo passo é validar a correção no CI do repositório antes de considerar a auditoria integrada resolvida no GitHub.

- **16/12:** a repetição com Auth, Firestore e Storage emulados detectou um segundo problema de teste: a data fixa de primeira cobrança no cenário de aprovações virou retroativa. A fixture agora calcula o próximo dia no fuso de São Paulo, sem mudar a validação de negócio. Os quatro arquivos passaram (28/28) com as duas correções. Nenhuma mudança em produto ou produção.

### 14/12/2026 — M07: vínculo no editor de Equipes

- Homologação local: o editor confirmou a associação de um vendedor à equipe principal, mas o perfil operacional do vendedor manteve a equipe anterior. O documento da equipe e a fonte de autorização ficaram divergentes.
- O supervisor consultou a equipe e a operação atribuídas, e as listas filtradas pelos dois gestores retornaram as respectivas empresas. Isso não comprova a política inteira de leitura de equipes fora da tela; a regra da coleção precisa de revisão defensiva para compatibilidade com M07-R02.
- Cenários com função real do editor, Auth e Firestore emulados: 1 passou e 1 reproduziu a divergência; a gravação foi fictícia. Nenhuma migração, mudança de escopo real, merge ou publicação.
- Próximo passo: localizar o fluxo oficial de mudança de equipe para integrar o editor sem mover caixa, carteira, leads ou histórico implicitamente; bloquear a confirmação enganosa caso não exista transferência segura no escopo.

- **Correção em homologação (14/12):** a seleção é de um vendedor já registrado na equipe, não uma transferência. O editor mostra apenas vínculos compatíveis; o salvamento relê o perfil e a equipe na mesma transação e não confirma seleções incompatíveis. A seleção ou retirada do destaque preserva a lista de demais vendedores. Não foram alterados perfis, permissões, caixa, carteira ou histórico.
- **Verificação:** 2 integrações no Auth/Firestore locais, 10 testes focados de equipes/perfis e validação de HTML/scripts. As integrações entraram na auditoria de Clientes. A publicação depende de autorização; transferência operacional e o escopo integral da listagem do supervisor seguem como pendências distintas.

- **Revalidação sobre a versão publicada (14/12, horário de Brasília):** “Vendedor em destaque” distingue exibição de transferência. No editor real isolado em Chromium (1440 e 390 px), com Auth/Firestore emulados, o vínculo legado divergente foi rejeitado; a escolha válida persistiu ao reabrir e não mudou os demais membros nem o perfil do vendedor. Duas integrações e 27 regressões direcionadas passaram. Sem publicação, sem uso de dados reais. Próximo passo: publicar só após autorização explícita para Equipes.

### 14/12/2026 — M17: primeira mensagem em conversa direta

- Em Chromium com contas sintéticas Master Local e Gerente da mesma empresa, a primeira abertura falhou: o cliente tentava ler, antes de criar, um documento ainda sem participantes. Ajustado apenas o cliente: quando essa leitura é negada, a criação segue pelas regras existentes; se a outra sessão já tiver criado a conversa, o cliente tenta reabri-la sem limpar o histórico. Erro de conexão não dispara criação.
- Passaram 19 testes focados. A primeira abertura passou a carregar o compositor no Chromium, mas o envio e a confirmação da leitura nas duas contas não passaram de forma consistente: o emulador retornou negação na consulta e, em outra rodada, na gravação. A correção não altera Rules, não foi publicada e não fecha o M17.
- Próximo passo: isolar, no emulador, a negação do caminho legítimo para as mesmas contas e só avançar a publicação quando a primeira mensagem, o recebimento e o contador persistido passarem juntos. Anexos, outros perfis e aparelhos físicos não foram testados.

### 15/12/2026 — M17: envio direto e leitura confirmados em homologação

- Revalidação do mesmo candidato, sem afrouxar regras. Com duas sessões sintéticas independentes do Master Local e do Gerente, ambas da mesma empresa, o chat abriu conversa nova e exibiu a mesma mensagem para os dois. Em Chromium a 1440 e 390 px, o clique duplo deixou só um registro, a leitura do destinatário baixou o contador de um para zero e reabrir em outra sessão preservou histórico e leitura.
- 19 regressões focadas e a nova integração com Auth/Firestore emulados passaram. O teste isolou a autenticação das duas sessões e aguardou a abertura/consulta antes de enviar. A negação observada na rodada anterior não reapareceu nesses cenários. Executar a integração em emulador recém-semeado com `node --test tests/chat-direto-emulator.integration.test.js`.
- Escopo: texto direto e leitura; anexos, grupos, outros perfis, celulares físicos e produção não validados. A alteração de abertura e os testes aguardam publicação autorizada.

### 14/12/2026 — M19: período e detalhe no painel do Auditor

- O filtro cortava o dia em UTC, enquanto os eventos são operacionais em São Paulo. Assim, um evento às 22h30 de 14/12 podia sumir do dia 14. Apagar as datas também não limpava o filtro. A consulta agora usa o dia de São Paulo para exibir e filtrar eventos e aceita campos vazios para remover os limites.
- Chromium com Auth e Firestore emulados, perfil Auditor e componentes reais na página de teste: 1440 e 390 px, com fusos do navegador diferentes. A consulta exibiu os dois eventos da empresa fictícia, separou corretamente as duas datas, limpou o recorte e abriu o detalhe sem controles de edição. Duas regressões focadas passaram.
- Em homologação, sem alterar regras de acesso, registros reais, exportação ou produção. Próximo passo: publicar mediante autorização específica, sem confundir este teste com a validação de todas as abas ou aparelhos físicos.

### 16/12/2026 — M17: troca de conversa, envio e confirmação de leitura

- Estado: implementação corrigida e validada localmente na branch `codex/fechamento-integro-20261216`, sobre `ed4e8a8`. Publicação pendente.
- Rascunhos de texto ficam separados por conversa em memória e são descartados ao trocar empresa/usuário. A troca de conversa remove o anexo e o histórico anterior enquanto carrega o próximo.
- Respostas atrasadas de assinaturas canceladas são ignoradas. O envio bloqueia o compositor e sua conclusão preserva o rascunho da conversa atual; falhas mantêm o texto da conversa de origem.
- O contador só é baixado depois de confirmar a leitura das mensagens no servidor. Falhas de consulta ou callable são propagadas à interface, que preserva o contador.
- Versões dos scripts atualizadas nas entradas e no bootstrap existentes. Layouts e regras de acesso preservados. O teste de visibilidade do menu aceita quebras de linha LF e CRLF.
- Evidência local: 400/400 regressões direcionadas aprovadas em Node.js 22.24.0, incluindo dez cenários novos do chat. Integridade HTML e superfície de Hosting aprovadas.
- A validação automatizada usa cenários simulados e não certifica o fechamento integral do sistema. Sem execução de homologação, emuladores ou deploy nesta tarefa.
- Próximo passo: revisar e publicar o conjunto autorizado de correções do chat. Assinatura SaaS/provedor, divergências de produto e demais pendências do registro permanecem fora desta entrega.

### 16/12/2026 — Correções operacionais integradas em execução contínua

- Orientação atual do proprietário registrada nesta entrega. Assinatura SaaS adiada, continuidade entre módulos e validação automatizada local, sem etapa de homologação. O AGENTS.md e o histórico das especificações foram preservados.
- Estado da entrega local implementado na branch `codex/fechamento-integro-20261216`, sobre o commit `1b06c96`. Os estados formais históricos de aceite não foram substituídos por estimativas de percentual.
- M15 e M08. Transferência, decisão, avisos e trilha são gravados na mesma transação. A origem e os participantes são relidos, decisões opostas concorrentes são bloqueadas e o reenvio preserva a operação e as notificações já lidas. Supervisor fica restrito à sua equipe. As duas entradas existentes passam pela proteção de sessão.
- M04. Responsabilidades são consultadas com paginação, incluindo dívida além dos primeiros 2500 clientes, leads operacionais sem indicação e caixas abertos. Inativação, editor e exclusão legada usam a mesma consulta. Falha de leitura, empresa diferente e própria conta impedem a ação. O saneamento para os próximos envios ao mudar de sessão ou empresa.
- M07. Criação de equipe bloqueia clique duplo, mantém o ID na retentativa e preserva vínculos existentes. Resposta antiga não fecha outro formulário, altera a empresa atual ou limpa a consulta nova. A criação continua compatível com as regras que negam leitura de documento inexistente.
- M08, M13 e M15. O helper compartilhado mantém os filtros de cliente/venda junto ao escopo, recusa consulta geral de supervisor sem equipe e propaga falha de rede ou índice. Aliases legados negados continuam compatíveis quando existe outra consulta autorizada.
- M13 e M18. CSV usa empresa, usuário e período da consulta concluída. Alteração de período e falha de atualização bloqueiam exportação antiga. Cache parcial é incorporado ao histórico completo, registros de outra empresa são descartados e versões antigas não substituem dados mais recentes. Referências de planilha são protegidas contra fórmulas.
- M19 e M20. Auditor e Configurações isolam cache, formulários, promessas e respostas por contexto. Permissão revogada remove os registros do Auditor. Formulário anterior não grava na empresa recém-selecionada nem publica confirmação de uma gravação antiga na tela atual.
- M22. Padrões de layout existentes preservados. Retorno das transferências em português, confirmação preservada quando falha apenas a atualização da interface e contador indica consulta incompleta em vez de zero pendências. Versões dos scripts atualizadas nas entradas HTML e no bootstrap.
- Evidência local final em Node.js 22.24.0. Suíte oficial ampliada com 979/979 testes aprovados, zero falhas e zero testes ignorados. Integridade de 9 HTML, sintaxe de 91 scripts inline, JS alterados e superfície de Hosting com 147 arquivos aprovadas. Testes transacionais usam banco simulado, sem gravações reais, emuladores ou validação autenticada em produção.
- Próximo passo único para disponibilizar o conjunto em produção. Revisar o commit e autorizar a publicação conjunta de Hosting e das Functions existentes `transferirResponsabilidadeV27` e `decidirTransferenciaClienteV27`. Nenhuma publicação foi realizada nesta execução.

### 16/12/2026 — Publicação autorizada do commit 9bdf54c
- Autorização expressa do proprietário para publicar Hosting e somente `transferirResponsabilidadeV27` e `decidirTransferenciaClienteV27`; assinatura SaaS permanece adiada.
- Projeto de produção `integro-novo`. Firebase CLI concluiu `Deploy complete!`, com atualização bem-sucedida das duas Functions em `southamerica-east1` e liberação da versão do Hosting.
- Verificação posterior: as duas Functions estão `ACTIVE`, runtime `nodejs22`, hash de código `4b3ef70427fa8d099eba4d27ba486550d83c4a31`.
- Hosting https://integro-novo.web.app: os 21 arquivos HTML/JS alterados desde a base `ed4e8a8` responderam HTTP 200 e tiveram SHA-256 idêntico ao conteúdo local de `9bdf54c`.
- Não foram executadas homologações, operações de negócio em dados reais, emuladores, alterações de Rules/índices ou nova suíte completa. Evidência anterior: 979 testes locais aprovados.
- Aviso não bloqueante: o Firebase CLI falhou na limpeza automática de imagens de build; os artefatos residuais podem gerar cobrança de armazenamento. Nenhuma imagem foi apagada nesta publicação.
- Resultado: atualização autorizada publicada em produção. Verificação da publicação não equivale a validação integral dos fluxos autenticados. Registro mantido localmente; nenhum merge ou push realizado.

### 16/12/2026 — M11/M12/M13: correções de pagamento e conciliação do caixa
- Escopo autorizado: corrigir pendências de caixas, pagamentos e conciliação, executar testes necessários, sem homologações e sem assinatura SaaS. Preservados layouts, AGENTS.md, Rules, índices e registros reais.
- Falhas reproduzidas antes da correção: baixa em caixa ABERTO marcado inativo/excluído; revogação de acesso entre a leitura inicial e a transação; soma de pagamentos da mesma parcela superior à baixa persistida; crédito pendente aceito como prova; origem com créditos duplicados; valor/natureza do crédito não comparados com a origem; aceite de divergência somado como caixa físico; efeito de estorno contado duas vezes.
- Backend de pagamento relê o perfil na transação e recusa mudança de empresa ou perda de acesso. Validação compartilhada impede operar caixa inativo/excluído. Não altera política de preços, assinatura, saldos históricos nem permissões aprovadas.
- Conferência do fechamento soma os recebimentos da mesma parcela, valida natureza de ingressos/gastos/retiradas/recolhimentos e exige estorno único, valor correspondente, natureza inversa e original presente. Inconsistências impedem fechamento; não há ajuste automático.
- Conciliação somente leitura compara valores e natureza com as origens, aponta lançamentos pendentes e múltiplos lançamentos da mesma origem, além de estornos órfãos/inconsistentes. Cálculo do caixa e resumo passam a seguir a convenção já existente no servidor para aceite de divergência e original ESTORNADO.
- Versão do serviço financeiro renovada nas quatro entradas que o carregam. Novo teste integrado usa as implementações reais de pagamento, conferência, fechamento e reabertura com banco transacional simulado e sentinelas de timestamp, sem depender de credenciais ou emuladores.
- Evidência final em Node.js 22.24.0: 248/248 testes focados aprovados, zero falhas e zero ignorados. Inclui clique/reenvio concorrente, atomicidade sob falha no ledger, baixa/fechamento/reabertura/correção/novo fechamento com dois históricos preservados e rejeição da conferência anterior a uma baixa. HTML: 9 telas, zero avisos; superfície Hosting: 147 arquivos; sintaxe dos três JS alterados aprovada; git diff --check aprovado.
- Limite concreto preservado: divergência histórica da venda e 24 pagamentos sem parcela continuam sem evidência independente suficiente, conforme registro de 13/12. Não foram consultados novamente, corrigidos por estimativa ou migrados. Isso impede declarar o histórico integralmente conciliado.
- Estado: correções implementadas e verificadas localmente; não publicadas. A autorização anterior era específica ao commit 9bdf54c. Publicação futura deve combinar Hosting com registrarPagamentoOperacional, registrarVendaOperacional, registrarNaoPagamentoOperacional (validação compartilhada) e conferirCaixaOperacional/fecharCaixaOperacional (conferência compartilhada). Sem necessidade de publicar Rules, índices ou SaaS nesta entrega.

### 16/12/2026 — Publicação autorizada de d5ffd4f em produção
- Autorização expressa do proprietário para Hosting e Functions necessárias; dados históricos preservados e SaaS adiado.
- Commit publicado: d5ffd4f5fbb5c8d14ede0e5f6bcac087ddc19361. Projeto integro-novo; Firebase CLI confirmou Successful update operation nas cinco Functions e Deploy complete, seguido de release complete do Hosting.
- Functions verificadas após deploy: registrarPagamentoOperacional, registrarVendaOperacional, registrarNaoPagamentoOperacional, conferirCaixaOperacional e fecharCaixaOperacional. Todas ACTIVE, nodejs22, southamerica-east1, hash 8237a5323aec37fa02f7a2c6de079d761f003da4.
- Hosting https://integro-novo.web.app: financeiro.html, master-local.html, supervisor.html, vendedor.html e js/services/financial-operations.js responderam HTTP 200 e SHA-256 idêntico ao commit autorizado. Superfície publicada com 147 arquivos.
- Nenhuma homologação, operação de negócio, migração, regularização ou escrita em registros históricos foi executada. Rules, índices e SaaS não foram publicados. A divergência histórica e os pagamentos sem comprovação permanecem preservados e pendentes de documentos originais.
- Aviso não bloqueante do Firebase: limpeza automática de imagens de build falhou; possíveis artefatos residuais com custo de armazenamento. Não houve exclusão manual ou redeploy desnecessário.
- Resultado: atualização autorizada disponível em produção. Evidência anterior de implementação: 248 testes focados aprovados. Verificação de deploy não representa aceite integral dos dados históricos ou execução de fluxos autenticados reais. Registro salvo localmente, sem push ou merge.

### 16/12/2026 — M02/M03/M05: acessos, sessões e permissões
- Escopo autorizado: corrigir pendências de acessos/sessões/permissões entre empresas e perfis, com testes automatizados e sem homologações ou alterações no SaaS. Não foi realizada auditoria geral; investigação limitada ao controle compartilhado, proteção de sessão e ações administrativas diretamente dependentes.
- Falhas reproduzidas nos testes antes da correção: permissão de leitura concedendo escrita; negativas de cargo ocultadas por outra matriz (inclusive vazia); chaves com ponto ignoradas; Auditor recebendo escrita explícita; perfil bloqueado/desconhecido recebendo concessão; UID de outro vendedor contornado por ID legado; mudança do campo cargo sem invalidar a transação; bloqueio administrativo não aplicado pela proteção; respostas tardias de heartbeat/encerramento/expiração afetando login posterior.
- Interface: leitura não concede escrita, negativas prevalecem entre as três matrizes, permissões pontuadas e aninhadas são reconhecidas, matriz configurada não herda ações ausentes e Auditor permanece somente leitura. Bloqueios explícitos e perfis desconhecidos falham fechados. UID canônico prevalece sobre ID legado em Vendedor/Captador; Supervisor verifica equipe de origem e destino. Concessões locais não atravessam tenant.
- Backend: proteção de sessão inclui cargo legado e bloqueios administrativos na validação/comparação transacional. Ações administrativas respeitam negativas de todas as matrizes, inclusive ausência de acesso ao módulo Usuários; hierarquia e fronteira entre empresas preservadas. Validação periódica recusa prazo inválido/infinito antes de renovar a sessão.
- Navegador: criação e retorno de sessão exigem a identidade esperada; respostas tardias de heartbeat não atualizam caixa nem invalidam novo login; encerramento/expiração não apagam sessão posterior. Bloqueio ou mudança de empresa, cargo, equipe ou permissões confirmados pelo servidor encerram a tela anterior. Eventos de cache/gravação pendente não comprovam revogação; perfil legado continua sob validação periódica existente.
- Versões renovadas no carregador da sessão e nas seis entradas que usam auth.js; controle de acesso renovado em master-local.html. AGENTS.md, especificação mestra, Rules, índices, credenciais, dados históricos e prazo de inatividade preservados. O conflito documental histórico de 15/30 minutos não foi transformado em nova política nesta entrega.
- Evidência em Node.js 22.24.0: 134/134 testes focados aprovados, zero falhas e zero ignorados, incluindo 21 cenários de isolamento/sessão, testes negativos por perfil/empresa, transação/lote após mudança de acesso, primeiro acesso, senha, consultas e ciclo do caixa. HTML: 9 telas, zero avisos; inline: 91 scripts; Hosting: 147 arquivos; sintaxe dos JS alterados e git diff --check aprovados. Testes usam cenários em memória e implementações reais; não foram executados emuladores, homologação ou chamadas de negócio em produção.
- Estado: implementação corrigida e verificada localmente, sem deploy, merge ou push. Não certifica todos os perfis legados ou a matriz integral de Rules/Storage em produção. Publicação futura precisa combinar Hosting com as Functions que usam session-authorization.js e as rotas administrativas/validarSessaoV27 afetadas; a autorização anterior era específica a d5ffd4f. Não publicar Rules, índices, rotinas SaaS ou agendamentos indiscriminadamente.

### 16/12/2026 — Publicação autorizada de d6690c7: acessos e sessões
- Autorização expressa do proprietário para Hosting e Functions necessárias, preservando dados, Rules e SaaS adiado. Commit publicado: d6690c711bb42334bcd53a0bd7835ed0605e9b2c, projeto integro-novo.
- Dependências identificadas no index.js: 21 endpoints com protegerSessao/validate, mais validarSessaoV27. Todos já existiam em produção; nenhuma Function nova foi criada. Publicação em três lotes de 8/8/6, todos com Successful update operation e Deploy complete. Hosting liberado após os três lotes.
- Functions atualizadas: provisionarUsuario, corrigirBaixaCobrancaOperacional, registrarVendaOperacional, registrarPagamentoOperacional, registrarNaoPagamentoOperacional, redefinirSenhaUsuarioV27, desbloquearUsuarioV27, bloquearUsuarioV27, invalidarSessoesUsuarioV27, transferirResponsabilidadeV27, decidirTransferenciaClienteV27, decidirVendaComSaldoV27, operarClienteV27, solicitarCadastroDuplicadoV27, emitirNotificacaoLeadV27, abrirCaixaOperacional, tratarDivergenciaCaixaOperacional, conferirCaixaOperacional, fecharCaixaOperacional, reabrirCaixaOperacional, consultarDatasCaixaEquipe e validarSessaoV27.
- Verificação posterior: 22/22 endpoints ACTIVE, nodejs22, southamerica-east1, hash único 0509f84f7faf480219b6e567111d58b4d6b154ef. Hosting https://integro-novo.web.app: os nove arquivos HTML/JS alterados responderam HTTP 200 e SHA-256 idêntico ao commit autorizado. Release complete confirmado; superfície de 147 arquivos.
- Não foram publicadas Rules, índices, rotinas agendadas ou endpoints exclusivos de assinatura SaaS. Nenhuma operação de negócio, homologação, migração, regularização ou alteração de dados históricos foi executada. Nenhum push ou merge realizado.
- Aviso não bloqueante repetido pelo Firebase: limpeza automática das imagens de build falhou; possíveis artefatos residuais podem gerar custo de armazenamento. Sem exclusão manual ou redeploy adicional.
- Resultado: atualização autorizada disponível em produção, com publicação conferida. Evidência anterior preservada: 134 testes focados aprovados. Esta verificação não certifica a matriz integral de acessos/Rules/Storage ou o uso autenticado em produção. Registro salvo localmente.

### 16/12/2026 — M22: navegação integrada e interação desktop/mobile
- Escopo autorizado: corrigir fluxos integrados e preservar layouts aprovados, com testes necessários, sem homologações nem SaaS. Autorização adicional do proprietário: continuar e publicar esta entrega. Não foi feita auditoria geral de módulos.
- Falhas reproduzidas: callbacks atrasados de Financeiro, Movimentações e Configurações executavam após mudar de tela/empresa; erro explícito de abertura ainda retornava sucesso; foco agendado alcançava menu já fechado; timer antigo fechava menu reaberto; controles fora da tela continuavam disponíveis ao teclado; fechamento legado duplicava o controlador atual.
- Navegação compartilhada cancela callbacks por geração e contexto de UID/empresa, respeita retorno falso das rotas, mantém separação operacional/empresarial e preserva abas e itens aprovados. Menu descarta foco/fechamento de ciclos antigos, ignora ações ocultas no foco inicial, mantém Tab/Shift+Tab na gaveta aberta e usa inert no menu fechado. Sidebar permanente de desktop continua navegável. Handler legado do Master Local delega ao controlador instalado.
- Dependência direta corrigida no carregamento empresarial: preferência pelo usuário atual de State, assinatura de contexto, limpeza de contas/filtros ao mudar acesso/empresa, descarte de resposta/erro antigo e compartilhamento da consulta em andamento disparada por abertura e evento de tela. Resposta após sair do módulo não redesenha a tela. Sem alterar cálculos, transações, permissões de backend ou dados reais.
- Layouts, cores, dimensões e estrutura CSS aprovados preservados. Entradas HTML e bootstrap tiveram versões dos scripts renovadas. Novo teste incluído no comando oficial npm test. AGENTS.md, especificação mestra, Rules, índices, Functions, credenciais, dados históricos e assinatura SaaS não foram alterados.
- Evidência em Node.js 22.24.0: 203/203 testes focados, zero falhas e ignorados; incluem 23 cenários novos de navegação/carregamento, regressões dos layouts existentes, financeiro, sessões e ciclo do caixa. Contextos de controlador com 390/980/1440 px em DOM simulado; não são comparação visual renderizada nem teste de aparelho físico. HTML: 9 telas, zero avisos; inline: 91 scripts; Hosting: 147 arquivos; sintaxe de JS alterados e git diff --check aprovados.
- Sem homologação, emuladores ou operações de negócio em produção. Testes não certificam fechamento integral de todos os fluxos/perfis/dispositivos ou conciliação dos dados históricos. Próximo passo já autorizado: publicar exclusivamente Hosting do commit resultante e conferir conteúdo servido. Não há Functions novas ou alteradas nesta entrega.

### 16/12/2026 — Publicação autorizada de 51c787e: navegação e menus responsivos
- Autorização do proprietário durante a execução: continuar e publicar. Commit publicado 51c787ec43121c2eb4d7d4f472f767ea7e9cf6f5 no projeto integro-novo, exclusivamente Firebase Hosting.
- Firebase CLI confirmou release complete e Deploy complete, com superfície de 147 arquivos. Verificação posterior de nove HTML e cinco JS alterados: 14/14 respostas HTTP 200 e SHA-256 idêntico ao commit autorizado em https://integro-novo.web.app.
- Evidência local: 203 testes focados aprovados; HTML, 91 scripts inline, sintaxe de JS e superfície Hosting aprovados. Testes de desktop/mobile usaram DOM simulado; não foram executadas homologações, comparação visual renderizada, aparelho físico ou operações de negócio em produção.
- Dados históricos, Rules, índices, Functions, rotinas agendadas e assinatura SaaS preservados. Nenhum merge ou push realizado. Publicação de Hosting não apresentou aviso de limpeza de imagens de Functions.
- Resultado: correções de navegação, menus e carregamento empresarial disponíveis em produção. Registros históricos sem comprovação e limitações de certificação integral do sistema permanecem conforme fichas anteriores; esta publicação não faz ajuste financeiro nem declara 100% fechado.

### 16/12/2026 — Sincronização autorizada do código publicado com GitHub/main
- Solicitação expressa: sincronizar commits já publicados com o GitHub e main, preservando correções em produção e dados históricos; sem homologações e sem alterações no SaaS.
- Estado remoto conferido antes da integração: origin/main em ed4e8a8892bbf466ccc14e417c6d7c3bb7b8b1d1, ancestral direto da branch codex/fechamento-integro-20261216. Nove commits locais pendentes, sem divergências ou conflitos. Integração prevista por fast-forward, preservando os hashes originais e sem force push.
- Commits funcionais publicados preservados: 1b06c96, 9bdf54c, d5ffd4f, d6690c7 e 51c787e; registros de publicação d243ecf, be0e480, 94b0131 e d9a9d78 incluídos no histórico.
- Conteúdo HTML/JS/Functions/configuração/Rules conferido sem diferenças em relação a 51c787e, última entrega publicada. Esta sincronização acrescenta apenas este registro documental, sem novo código, ajustes financeiros ou alterações em arquivos de workflows.
- Os workflows existentes de push/main disparariam testes com emuladores e republicações. Commit de registro com [skip ci] para manter esta operação limitada ao GitHub e evitar execução desses fluxos, preservando suas configurações e os testes anteriores documentados. Não alterar proteções de branch ou forçar a atualização se o GitHub recusar.
- Verificação final prevista: conferir main e branch remotas no mesmo commit e os cinco commits funcionais como ancestrais; confirmar ausência de execuções de push e preservação dos arquivos publicados. Nenhum deploy, homologação, migração, operação de negócio, alteração de dados históricos, Rules, índices ou assinatura SaaS faz parte desta tarefa.

### 16/12/2026 — M03/D-01: prazo único de 30 minutos
- Decisão expressa do proprietário: padronizar sessão em 30 minutos, atualizar documentação, testar e publicar; sem homologações, dados históricos ou SaaS. D-01 resolvida na especificação mestra e na matriz V27; registros históricos anteriores preservados.
- Navegador, política compartilhada, normalização da configuração, Minha Conta e telas de segurança passam a usar 30 minutos. Campo legado de duração fica fixo/desabilitado; não permite prometer um prazo diferente. Valores antigos de 15, 45, 720 ou inválidos não substituem a regra aprovada.
- IniciarSessaoV27 define 30 minutos sem depender de configuração antiga. ValidarSessaoV27 aplica 30 minutos na renovação normal de sessão ainda válida e atualiza a duração nos metadados ativos. Sessões expiradas, revogadas ou substituídas continuam recusadas; não foram reativadas nem migradas em lote.
- SalvarConfiguracoesEmpresaV27 normaliza os dois campos de duração ao salvar Operação/Segurança e preserva os demais campos dessas seções. Nenhum salvamento real de configuração, alteração em massa de sessões, migração ou operação financeira foi executado nesta preparação.
- Evidência em Node.js 22.24.0: 128/128 testes focados aprovados, zero falhas ou ignorados. Inclui 12 casos novos com relógio controlado: imediatamente antes de 30 minutos não expira, ao completar o prazo encerra, criação/renovação usam 1800000 ms e sessão já expirada não é reativada. Regressões de acesso, primeiro acesso, senha e configurações preservadas.
- Integridade de 9 HTML, 91 scripts inline, sintaxe dos JS alterados e superfície Hosting de 147 arquivos aprovadas; git diff --check aprovado. Sem emuladores ou homologações; testes usam banco/relógio simulados. AGENTS.md, Rules, índices, dados históricos e SaaS não foram alterados.
- Publicação já autorizada: Hosting mais iniciarSessaoV27, validarSessaoV27 e salvarConfiguracoesEmpresaV27. Scripts versionados para recarregamento; abas já abertas precisam recarregar o código. Sincronizar o resultado no GitHub/main, mantendo [skip ci] para evitar novos deploys/testes automáticos fora do escopo.

### 16/12/2026 — Publicação da política de sessão de 30 minutos
- Commit publicado: 910272e163a84cd9d052b57935f8ebd05531ab16, projeto integro-novo. Firebase CLI confirmou Successful update operation nas três Functions e release complete/Deploy complete no Hosting.
- Functions verificadas após publicação: iniciarSessaoV27, validarSessaoV27 e salvarConfiguracoesEmpresaV27, todas ACTIVE, nodejs22, southamerica-east1, hash 53a3b09439c9531e3d72a8cdd4cd514c343d73e1.
- Hosting https://integro-novo.web.app: nove HTML e nove JS alterados, 18/18 respostas HTTP 200 e SHA-256 idêntico ao commit autorizado. Superfície de 147 arquivos. Novas sessões/renovações válidas usam 30 minutos; abas abertas precisam recarregar o código. Sessões expiradas continuam inválidas.
- D-01 resolvida por decisão do proprietário; especificação mestra, matriz V27 e registro atualizados. Evidência local: 128 testes focados aprovados; prazo medido com relógio simulado, sem esperar/operar sessões reais.
- Sem homologações, emuladores, migrações, alteração manual/em lote de sessões ou configurações reais, dados históricos, Rules, índices ou SaaS. Renovação de metadados de sessão ocorre apenas no uso normal das rotas publicadas. Nenhum teste de negócio foi executado em produção.
- Aviso não bloqueante do Firebase: limpeza automática de imagens de build falhou; artefatos residuais podem gerar custo de armazenamento. Não foram apagados manualmente.
- Sincronização do commit e deste registro com GitHub/main sem force push; [skip ci] mantém os workflows existentes sem executar nova homologação/deploy automático. Estado da implementação: política publicada e verificada quanto à versão servida; não representa certificação integral do sistema.

### 17/12/2026 — M12: fechamento gerencial respeita veto na interface
- A tela oferecia fechamento a perfis gerenciais mesmo com revogação explícita; o servidor já recusava a operação. Ação individual e seleção em lote passaram a seguir o mesmo veto para cargo, perfil ou usuário. Sem mudanças em abertura, Functions, Rules, saldos ou dados reais.
- Evidência local: 96 testes focados e 1.054 regressões gerais aprovados. Com Firebase emulado e Chromium: Master Local da empresa B não viu equipes de A e perdeu o botão de fechamento após a correção; Supervisor em Android simulado viu só sua equipe; Gerente, no desktop, precisou justificar o fechamento com pendências, encerrou dois caixas e registrou uma baixa gerencial Não pago, sem visita, efeito financeiro ou mudança nos caixas fora do lote.
- Publicação autorizada apenas para este lote de Hosting, após testes. Não certifica aparelhos físicos, conciliação histórica ou os outros módulos.
- Dependência direta da publicação: a auditoria no GitHub não iniciou com firebase-tools@latest, que agora exige Java 25. Os três jobs de emuladores passam a usar o Firebase CLI já travado pelo lockfile, compatível com Java 21; preservados todos os testes e escopos. Nenhum workflow de deploy, runtime de produção ou dependência do produto mudou.
- O canal de prévia também falhava antes de publicar: a versão mais recente do CLI não aceita o Node 20 do Hosting. Prévia e produção passam a usar a mesma versão já travada (13.35.1), mantendo o projeto, verificação de índices e destino originais.

### 18/12/2026 — Recuperação de Crédito: integração visual do primeiro lote
- Em homologação: painel de Acordos integrado à tela Clientes do Master Local. Usa cabeçalho, botões e superfícies do painel, sem janela separada, com retorno à consulta.
- Chromium com Auth e Firestore emulados: no Android simulado, o caso de R$120 entrou na fila sem alterar o caixa de R$400; no desktop, outra empresa não viu o mesmo caso. Retorno para Clientes verificado nos dois tamanhos. Nenhum dado real usado.
- Publicação pendente: o lote completo depende de Functions, Firestore Rules e Hosting; não publicar só o HTML. Negociação e refinanciamento são etapas separadas.

### 18/12/2026 — Primeiro lote de Recuperação de Crédito publicado
- Publicação explícita do encaminhamento de inadimplente e da fila, para Master Local. Nove endpoints atualizados, regras de Firestore confirmadas no release ativo e Hosting liberado em seguida. Execução GitHub 50303719928.
- Evidências: 1.054 regressões e 80 testes de emulador passaram. A comparação automática dos arquivos públicos indicou diferença de fim de linha; conferência independente comparou os dois arquivos publicados com o commit homologado após normalizar CRLF, sem outras diferenças. Dados reais não foram consultados nem gravados nos testes.
- O encaminhamento não quita a dívida nem mexe no caixa. Negociação e refinanciamento seguem fora deste lote. Sincronização de main sem disparar novos deploys gerais.

### 18/12/2026 — Recuperação de Crédito: painel de inadimplência
- Em homologação: total do saldo em aberto e contagem dos clientes encaminhados no mesmo cartão, sem depender da página de resultados. Propostas e acordos efetivados aparecem como indisponíveis até existir o fluxo de registro.
- Busca pelo nome sem distinção de acentos, filtros de saldo mínimo e parcelas vencidas e cartões com cliente, origem, valor, vencimentos, data e observação. O servidor lista e agrega exclusivamente para o Master Local da empresa autenticada.
- Os indicadores cobrem a fila de recuperação, não os inadimplentes ainda não encaminhados nem a parcela vencida isoladamente. Este lote não muda o caixa, o encaminhamento nem as regras de acesso.

### 18/12/2026 — Dashboard de inadimplência publicado
- Publicação autorizada do painel de Recuperação de Crédito. Somente a callable existente transferirResponsabilidadeV27 e o Hosting foram publicados, nessa ordem, pelo GitHub Actions 50412563403.
- 1.054 regressões e 4 testes específicos no emulador passaram. Os dois arquivos públicos correspondem à versão homologada após normalizar finais de linha. Nenhum saldo, registro real, regra de Firestore ou índice foi alterado.
- Indicadores de propostas e acordos efetivados seguem indisponíveis até a implantação dos respectivos registros.

### 18/12/2026 — Vendas do Master Local: filtros e encaminhamento
- Em homologação: consulta manual combina equipes selecionadas, status e período. Datas vazias não limitam o histórico e a leitura por empresa é paginada. Datas com horário são comparadas no calendário de São Paulo.
- Vendas ativas podem abrir o formulário de Recuperação de Crédito com o cliente já escolhido. Confirmação exige motivo, saldo conferido e vínculo com a venda exata; usa o encaminhamento existente, sem dar baixa de pagamento nem alterar caixa.
- Quitadas, canceladas e em recuperação não voltam à carteira ativa. Nenhuma alteração de regras de acesso, caixa ou dados reais.

### 18/12/2026 — Filtros e encaminhamento pelo módulo Vendas publicados
- Publicação autorizada para Master Local pelo GitHub Actions 50415414081. A callable transferirResponsabilidadeV27 entrou primeiro; os dois arquivos do Hosting foram comparados e conferidos depois.
- Passaram 1.057 regressões e 5 testes no emulador. O fluxo em Android simulado preservou o caixa e não criou pagamento. Nenhuma regra de Firestore, dado real ou saldo de produção foi alterado nos testes.

### 18/12/2026 — Clientes: consulta por venda ativa e atalho
- Em homologação: Clientes → Filtros oferece Todos os períodos e Com venda ativa. O período normal continua sendo o de cadastro; sem limite de data, um cadastro antigo pode ser encontrado pela venda ativa da equipe.
- O atalho Encaminhar como inadimplente aparece para Master Local quando uma única venda ativa está vinculada à ficha canônica. Reutiliza a confirmação de Recuperação de Crédito, sem lançar pagamento, sem alterar caixa e sem modificar regras do servidor.
- A consulta não reaproveita o cache bruto que o Dashboard publica sem vínculos de venda. O botão de filtros nativo de Clientes não é duplicado pela gaveta genérica.

### 18/12/2026 — Consulta por venda ativa em Clientes publicada
- Publicação autorizada somente no Hosting, GitHub Actions 50417388514. O HTML publicado foi comparado com a versão validada; sem alteração de Functions, Firestore Rules, índices ou dados reais.
- Todos os períodos e Com venda ativa foram testados com um cadastro fictício antigo; o encaminhamento reutiliza a função já publicada e não representa pagamento.

### 19/12/2026 — Layout móvel do Master Local: Clientes, Vendas e Recuperação
- Vendas mostra os registros em cartões com rótulos e ações acessíveis na tela estreita; acima de 700 px, a mesma listagem continua em tabela.
- Clientes reorganiza os indicadores e a busca. A gaveta nativa de filtros usa a altura da tela e mantém Aplicar filtros acessível.
- Recuperação de Crédito dá destaque ao saldo, organiza os indicadores secundários e mantém botões e campos legíveis. Sem alteração de regras, dados ou cálculo.

- Publicado apenas no Hosting, GitHub Actions 50437310987. 1.060 regressões passaram. Com dados fictícios e Chromium, conferidos Vendas, Clientes, filtros e Recuperação a 320, 390 e 430 px; a tabela desktop se manteve. Conferência independente do HTML público concluída.

### 19/12/2026 — Busca de clientes do Master Local: cadastro sem venda e período inicial
- Publicado somente no Firebase Hosting; o fluxo permanece em homologação do proprietário. A consulta e a limpeza de filtros passam a iniciar em Todos os períodos no Master Local. A busca inclui cadastros da empresa sem venda, exceto quando o filtro Com venda ativa ou a configuração existente de carteira restringe a lista.
- Não altera a visibilidade dos demais perfis, Firebase Rules, consultas por empresa, dados, cobrança ou critérios de encaminhamento para Recuperação de Crédito.
- 50 regressões focadas aprovadas, incluindo cadastro antigo sem venda, filtro de data explícito, equipe com venda ativa e preservação do filtro restrito.
- Chromium autenticado via emuladores no desktop e no perfil Pixel 7: consulta inicial localizou um cadastro antigo sem venda, a busca por nome manteve um único resultado, outro tenant não apareceu, Hoje continuou filtrando e Limpar filtros restaurou Todos os períodos. Venda e saldo fictícios preservados.

- GitHub Actions 50489290980: 1.060 testes aprovados. O HTML no ar foi comparado com a versão testada. Nenhum cadastro real foi consultado ou alterado.

### 19/12/2026 — Clientes / Master Local: situação por saldo e encaminhamento pela coluna
- Publicado no Hosting; segue em homologação do proprietário. Ativo: saldo a partir de um centavo, confirmado pelo proprietário; inativo: saldo zero; encaminhado para Recuperação de Crédito: inadimplente, separado da carteira operacional. Saldo inconsistente não é tratado como zero.
- Clicar no saldo da venda elegível oferece confirmação separada de encaminhamento sem recebimento e reutiliza a transação auditada. A dívida segue em aberto e nenhum pagamento é criado. A consulta é atualizada depois do encaminhamento.
- Pagamento de parcelas e quitação efetiva pelo Master Local ainda não habilitados: a função existente valida o vínculo do vendedor autenticado. Definir o caixa de destino antes de implementar uma autorização gerencial separada, com auditoria própria e sem relaxar a validação do vendedor.
- A renegociação e os recebimentos da Recuperação também não fazem parte deste candidato. Nenhuma regra do Firebase, autorização financeira ou dado de produção foi alterado.
- 50 testes focados aprovados. Chromium desktop e Pixel 7 simulado validaram o filtro por saldo e o clique na coluna. No desktop, um encaminhamento fictício passou de Ativo para Inadimplente, sem criar pagamento e preservando o caixa em R$ 400,00.

### 19/12/2026 — Destinos de recebimento por empresa
- Publicado; segue em homologação do proprietário. Em Configurações → Financeiro, Master Local grava separadamente a preferência de destino para baixa/quitação normal e para recebimento após recuperação. Ambos começam em A definir; encaminhamento sem recebimento não é afetado.
- A rota de gravação exige sessão protegida e Master Local da empresa, aceita somente opções enumeradas e preserva os demais ajustes. O valor recuperado pode ser destinado a repasse ao vendedor de origem, caixa geral ou caixa próprio da Recuperação. Repasse não reabre a venda nem devolve o cliente à carteira.
- São preferências: o candidato não cria caixas, não efetua lançamentos ou baixas, não modifica carteira e não escolhe um destino para nenhuma empresa real. A próxima etapa é ligar cada destino ao caixa/conta autorizado, com conciliação e trilha de auditoria.
- 48 testes focados aprovados, incluindo isolamento de empresas, rejeição de perfis sem autorização e preservação da preferência em salvamentos não relacionados.
- Fluxo autenticado em Chromium desktop e celular simulado: duas empresas de teste salvaram e reabriram escolhas distintas sem cruzamento; o caixa sintético não mudou.

- Publicação autorizada via GitHub Actions 50491985918: somente salvarConfiguracoesEmpresaV27 e Hosting. Os quatro arquivos públicos corresponderam à versão testada. Nenhum dado real foi lido ou alterado na verificação.

### 19/12/2026 — Recuperação de Crédito: confirmação visível e atualização da fila
- Publicado; segue em homologação do proprietário. A seleção do cliente e do saldo prepara o formulário, mas não encaminha. A interface indica que o motivo é obrigatório e explica por que o botão está desativado.
- Só depois de receber sucesso da transação, a interface limpa filtros antigos, mostra o caso confirmado e recarrega a fila sem duplicar o card. Se a atualização da fila falhar, o caso confirmado continua visível. Nenhuma regra de encaminhamento, pagamento ou caixa foi afrouxada.
- Foi declarado o índice composto da empresa e do saldo, com ordenação explícita usada apenas no resumo. Antes do deploy de código, criar o índice e confirmar que está pronto; o emulador não comprova que o índice existe em produção.
- 33 testes focados e 6 integrações de Recuperação aprovados. Chromium desktop e Pixel 7 simulado: o formulário exigiu motivo; após encaminhamento fictício, o card apareceu uma vez mesmo com busca anterior incompatível, o total passou para um cliente e o caixa permaneceu R$ 400,00. Nenhum registro real foi consultado ou alterado.

- GitHub Actions 50494006021: índice composto da Recuperação confirmado em READY, depois foram publicados somente `transferirResponsabilidadeV27` e Hosting. HTML e JS conferidos na versão pública, sem acessar registros de clientes.

### 19/12/2026 — Recuperação de Crédito: ações por caso e lembretes
- Em homologação. No card do caso, Master Local pode consultar dados de contato e o score já registrado, registrar/reagendar uma promessa e formalizar um acordo com valor, data e condições. As operações preservam o contrato, o saldo, as parcelas e o caixa; nenhuma baixa ou cobrança externa é criada. Formalizar não é dar quitação nem refinanciar.
- A promessa e o acordo têm histórico por autor e empresa. Lembrete é entregue no sino ao autor ainda autorizado, na data de São Paulo, sem duplicidade. O clique abre o caso; lembretes não são SMS ou e-mail.
- Dependências diretas: índice composto do contador de acordos, função existente de Recuperação, rotina agendada de lembretes e Hosting. Nenhuma mudança de Rules ou dados reais. Publicação condicionada à aprovação.
- Evidência: 1.062 verificações automatizadas e 8 integrações do fluxo em Firebase Emulator. Chromium desktop e Pixel 7 simulado abriram cliente, score e acordo pelo card; a promessa e o acordo fictícios geraram avisos no sino e o aviso de vencimento abriu o caso correto. Caixa R$400 e saldo devedor R$120 permaneceram intactos.

- Publicação autorizada e confirmada no Firebase Hosting pelo GitHub Actions 50504127460. Somente o novo índice composto, as funções de Recuperação/lembretes e Hosting foram implantados. Sem alterações manuais em dados reais.

### 19/12/2026 — Recuperação de Crédito: busca no topo em telas móveis
- Em homologação. Em até 700 px, campo de busca, Filtros e Buscar ficam acima dos indicadores e dos dados; no desktop, a posição anterior é preservada.
- O atalho de saldo esclarece que marcar a opção não conclui o encaminhamento. A tela mantém a venda selecionada enquanto abre a confirmação; após confirmação do servidor, exibe a fila e o caso. Não dá baixa, reabre ou regulariza dívida antiga.
- Chromium desktop e Pixel 7 simulado: posição conferida; filtro de saldo aplicado e limpo; encaminhamento fictício confirmou um único caso, caixa intacto e nenhum pagamento criado. O print de produção mostra zero casos no total, mas não permite identificar a ação anterior. Nenhum cliente real foi consultado ou alterado.

- Publicado somente no Hosting, com aceite do proprietário. GitHub Actions 50535508707; HTML e módulo conferidos. Nenhum registro de cliente foi consultado ou alterado.

### 19/12/2026 — Recuperação de Crédito: negociação antes do acordo
- Em homologação. Proposta tem valor em centavos, data e condições. Pode ser atualizada ou retirada com motivo. O acordo aceita a versão vigente, sem mudar silenciosamente os termos. Revisões ficam nos eventos do caso; comandos concorrentes não substituem propostas mais novas.
- O painel conta propostas pendentes; filtro da fila combina etapa, busca, saldo e parcelas vencidas. As ações não notificam externamente nem registram dinheiro. Mantém o lembrete interno do acordo já publicado.
- Dez integrações com Firebase Emulator e 34 regressões direcionadas aprovadas. Transição, reenvio, isolamento, saldo e caixa preservados com dados fictícios.
- Pendente para operação completa: plano de parcelas de refinanciamento, baixa parcial/integral com idempotência e destino de recebimento da empresa, comprovante e estorno com histórico; validar cenários ponta a ponta. O encaminhamento anterior de cliente específico não foi confirmado. Este lote não regulariza registros históricos.
- Chromium desktop e Pixel 7 simulado: registrar e retirar proposta, formalizar termos aceitos e filtrar por acordo. Caixa fictício R$400, saldo R$120 e nenhum pagamento criado.

### 19/12/2026 — Recuperação de Crédito: cronograma e recebimentos
- Candidato de homologação, ainda não publicado. Acordo pode gerar de 1 a 60 parcelas à vista, semanais, quinzenais ou mensais, com soma exata em centavos; mês curto ajusta o vencimento sem alterar o dia-base dos meses seguintes. Acordo legado exige cadastrar explicitamente o cronograma já aceito, sem migração em massa.
- Baixa parcial ou integral de uma parcela, confirmação de dinheiro já recebido, comprovante interno e estorno motivado. Operações transacionais com chave de reenvio, isolamento por empresa e verificação da versão/rota. Saldo de vendas e parcelas de origem preservados; do acordo, o desconto só é reconhecido na quitação integral e o estorno recompõe os saldos.
- Repasse ao caixa aberto do vendedor de origem gera ingresso operacional; estorno só debita caixa válido e aberto do mesmo dia, sem reescrever caixa fechado. O caixa próprio da Recuperação mantém saldo e movimentos privados por empresa. Sem destino confirmado, a baixa é bloqueada.
- Antes de publicar: aguardar decisão do proprietário sobre criar Caixa Geral operacional separado, pois o indicador existente soma os caixas das equipes e não é destino de lançamento. O Financeiro Empresarial não é misturado ao operacional. Não alterar o cadastro do cliente relatado anteriormente nem reverter baixa real.
- Chromium desktop e Pixel 7 simulado: proposta, calendário, baixa, comprovante, estorno e filtro percorridos com dados fictícios. As funções e o Hosting continuam inalterados em produção.
- Evidência complementar: 13 testes de integração aprovados em emulador limpo (separado do navegador, para não misturar os lembretes das duas baterias); 1.062 testes gerais aprovados. Cenários cobriram caixa em R$400 → R$450 → R$400 com repasse e estorno, recebimento sem duplicar e bloqueio de estorno em caixa fechado.

### 21/12/2026 — Recuperação de Crédito: fechamento com caixa próprio
- Recorte aprovado: baixas novas somente no caixa próprio da Recuperação, quando selecionado na configuração da empresa. Sem caixa central, repasse ou troca automática de preferências; destinos indisponíveis não permitem baixa. O estorno usa a conta original, mesmo se a preferência mudar.
- Firebase Emulator: 13 integrações passaram. Encaminhar não movimentou caixa; o caixa da Recuperação foi de R$0 a R$100 e voltou a R$0 com os estornos, sem duplicidade. O caixa do vendedor permaneceu em R$400; outra empresa não viu o saldo. As 1.062 verificações gerais passaram.
- Sem migração ou alteração manual em dados de clientes. Este recorte não inclui a conciliação de um encaminhamento histórico específico nem habilita outros destinos.

- Conferência em Chromium desktop e Pixel 7 simulado: parcelamento, recebimentos e estornos; a interface não autoriza baixa quando a empresa mantém Caixa Geral como preferência. Execução de publicação: https://github.com/integro-app/Integro/actions/runs/50788149292.

### 21/12/2026 — Homologação do ciclo operacional por perfil
- Base publicada da Recuperação mantida. Nova regressão reproduz o ciclo de caixa, venda, pagamento e fechamento no projeto fictício `demo-integro-ciclo`, executando as funções exportadas com tokens verificados do Auth Emulator e transações no Firestore Emulator.
- Master Local abre caixa de R$500 uma vez; venda de R$100 a 20% cria quatro parcelas, caixa de R$400 e carteira de R$120. Baixa de R$30 resulta em R$430 no caixa e R$90 na carteira, sem duplicidade. A conferência vencida e o fechamento a R$429,99 sem justificativa são recusados; R$430 fecha com histórico, e não é possível entrar novamente com caixa fechado.
- Master Local, Gerente e Financeiro conferem o caixa da empresa. Supervisor de outra equipe, Auditor sem acesso a este caixa operacional e Master Local de outra empresa são bloqueados nessa função. Supervisor autorizado, com motivo, registra pendência como não paga, sem recebimento, visita ou alteração de dívida.
- Executar com `npm run test:ciclo-operacional`. A bateria foi incluída na auditoria automatizada. Esta etapa não muda o sistema publicado, não usa dados reais e não substitui testar a interface em dispositivos físicos.

### 21/12/2026 — Operação do vendedor pela interface: desktop e celular simulado
- Corrigido em homologação: no desktop, o menu lateral podia cobrir a aba Cobranças quando a classe de menu legado reaparecia. Conteúdo e menu usam agora a mesma medida do menu atual; o modo legado continua como fallback, sem alterações no drawer móvel.
- Corrigido no pós-venda: a atualização dos dados não força de volta a aba Vendas depois de o vendedor selecionar Cobranças; a seleção inicial acontece uma vez, sem temporizador.
- Chromium desktop (1440 px) e Pixel 7 simulado passaram pelo login, venda de R$100 (carteira de R$120), cobrança de R$30 (carteira R$90 e caixa R$430), bloqueio de fechamento em R$429,99, fechamento em R$430 e retorno ao login. Operações em Auth/Firestore emulados; nenhum dado de produção consultado ou alterado.
- 1.063 verificações gerais aprovadas. Sem deploy. Ainda não substitui teste em Android/iPhone físicos nem homologação comercial e de assinaturas.

### 21/12/2026 — M01: entrada da primeira empresa para o piloto
- Cadastro PF/PJ, unicidade de CPF/CNPJ, provisionamento de Master Local, senha provisória exibida uma vez, troca obrigatória e novo login validados em Auth/Firestore emulados. O Master Local liberado leu apenas sua empresa; empresa bloqueada não operou nem concluiu primeiro acesso. Reativação da empresa não dispensou a troca ainda pendente.
- Corrigida a área rolável do formulário de troca de senha em telas baixas. Na reprodução Chromium 390 × 320, antes o topo estava a −134 px e não era alcançável; com a correção ficou a 18 px e todas as ações puderam ser alcançadas. O caminho de troca e novo login funcionou em desktop e Pixel 7 simulado.
- `npm run test:primeira-empresa` adiciona o fluxo de ponta a ponta à auditoria, usando um projeto fictício; 1.064 verificações gerais aprovadas. Sem publicação, envio de e-mail, escolha de provedor ou dados reais.
- Para o piloto, ainda é necessário validar a configuração inicial pelo Master Local (equipe, usuário, permissão e primeiro caixa), além de revisar em aparelhos físicos. Assinaturas continuam fora deste lote.

### 21/12/2026 — M12: jornada única da equipe e caixa único por vendedor
- A abertura transacional oficial já usa a identidade do vendedor e o dia de São Paulo, com controle da jornada da equipe. A regra antiga ainda permitia criação direta no Firestore. A correção reserva a criação à abertura do servidor, sem alterar cálculo de saldo, leitura, fechamento ou reabertura.
- Quatro pedidos simultâneos para dois vendedores da mesma equipe resultaram em dois caixas, um por vendedor. Repetição devolveu o mesmo ID. Caixa fechado não foi aberto como novo e, depois do último fechamento, a equipe não iniciou outra jornada na mesma data.
- 3 testes do ciclo operacional, 67 testes de regras e 1.064 verificações gerais aprovadas. A publicação aprovada é rastreada em https://github.com/integro-app/Integro/actions/runs/50815467571. Escopo exclusivo de regras, sem consulta a caixas reais nem regularização histórica.

### 21/12/2026 — M04/M07: primeiro vínculo em empresa vazia
- Base 5facd0e. Cadastro inicial, primeira equipe e primeiro cargo persistiram em homologação; a abertura imediata do convite exibiu a lista de equipes vazia. O recarregamento explícito dos dados do módulo recuperou a equipe.
- Pendente de correção: manter a lista atualizada ao concluir o cadastro e evitar formulário desatualizado enquanto a consulta é carregada. Critério: vendedor vinculado sem recarregar e primeiro caixa funcional no mesmo fluxo.
- Regressão geral: 1.064 testes e integridade de nove telas aprovados. Cenários isolados também confirmaram ciclo operacional, recuperação, chat direto, vínculos, aprovações financeiras e renovação. Nenhum dado real, release ou configuração foi alterado.
- Correção em homologação: Usuários ganhou ação explícita para abrir o convite; o formulário espera cargos e equipes do escopo atual e não reabre após cancelamento ou mudança de sessão. A limpeza atrasada da gaveta anterior não apaga o novo formulário.
- Cenário com empresas PF e PJ recém-cadastradas: Chromium desktop e Pixel 7 simulado criaram equipe/cargo e provisionaram o vendedor pelo formulário com a equipe disponível sem recarregar. O servidor bloqueou o login sem caixa e liberou após a primeira abertura com R$ 0,00. Sem produção ou aparelho físico.

### 21/12/2026 — M15: transferência aprovada de cliente com contrato ativo
- **Homologação, sem deploy:** o aviso ao vendedor de origem faltava no caminho de aprovação. A decisão agora avisa origem e destino e preserva o aviso ao solicitante, na mesma transação; repetir a decisão não duplica lançamentos, trilha ou notificações.
- **Prova no Auth/Firestore emulados:** Supervisor pediu, Master Local aprovou, o saldo a receber de R$ 120,00 saiu da carteira de origem e entrou na do destino. A venda manteve sua autoria e os caixas permaneceram em R$ 400,00 e R$ 200,00. Quatro integrações operacionais e 16 testes específicos passaram.
- **Pendente:** homologar a baixa do contrato anterior no caixa do novo responsável, preservando a autoria e conciliando os dois caixas. O código atual da baixa verifica o vendedor original da venda e da parcela; a transferência altera o responsável do cliente. Não considerar M15 fechado, não fazer migração em produção.

### 21/12/2026 — M15/M11: cobrança da venda transferida
- Supervisor com perfil operacional cadastrado pode solicitar; Master Local aprova. O vendedor de destino consulta somente contratos vinculados ao seu cliente transferido e à mesma empresa. O contrato mantém vendedor e caixa de origem; não há mudança de Firebase Rules nem migração.
- Na aprovação e na consulta de carteira em Auth/Firestore emulados, o cliente mudou de responsável sem alterar os dois caixas. A baixa simples, a visita sem pagamento e o recebimento corrigido usaram o novo caixa. Reenvio não duplicou a parcela ou o crédito; a autoria do contrato e das parcelas foi preservada.
- As duas conferências e os dois fechamentos passaram no servidor com dados fictícios: origem R$ 400,00; destino R$ 235,00 após receber R$ 35,00; dívida R$ 85,00. Nenhuma inconsistência reportada. Versão em homologação, sem deploy.

### 21/12/2026 — M12: diagnóstico somente leitura do fechamento histórico
- Foi reproduzido um falso “Conferido”: R$ 133,00 no caixa gravado e no extrato, mas R$ 132,99 informados no fechamento, sem tratamento comprovado. Agora o diagnóstico sinaliza a diferença mesmo quando caixa e extrato coincidem. Saldo gravado ausente é “não registrado”, não R$ 0,00.
- Uma diferença aceita mantém esse rótulo, sem virar conferência limpa ou crédito/débito. O aceite precisa de justificativa e de exatamente um lançamento confirmado do fechamento, com valor e sentido correspondentes. Arquivos históricos, saldos, permissões e fórmulas de cálculo não foram alterados.
- Homologação com dados fictícios; revalidação automatizada cobre valores de um centavo, falta de informação, aceite documentado e aceite incompatível. A auditoria histórica já publicada nos registros de 13/12 segue uma evidência separada: é necessário cotejar comprovantes ou o extrato original antes de regularizar valores reais.

### 21/12/2026 — Piloto / primeiro cliente do vendedor recém-provisionado
- Em empresa fictícia criada do zero, o vendedor criado pelo Master Local consultava o CPF, mas a primeira ficha era recusada: o cadastro tratava o tipo genérico da conta como cargo. O ajuste é restrito ao cadastro de cliente e reconhece o cargo de vendedor no perfil autenticado, sem mudar quem pode aprovar duplicidade ou cadastrar em outra empresa.
- Nova regressão reproduziu a recusa antes do ajuste. Depois, perfil de vendedor recém-provisionado passou e supervisor, perfil de plataforma e identidade divergente continuaram recusados. Suíte geral: 1.070 testes passaram.
- Ciclo de homologação: configuração inicial, ingresso, cliente, venda, cobrança, baixa e conferência. A baixa de R$ 30,00 levou carteira de R$ 120,00 para R$ 90,00 e caixa de R$ 400,00 para R$ 430,00. Fechamento inferior em um centavo foi recusado; valor correto fechou e bloqueou nova sessão sem caixa.
- Ressalva do extrato: o caixa e os lançamentos somam corretamente R$ 430,00, mas o diagnóstico procura uma solicitação para o ingresso direto, que tem trilha de auditoria e não exige solicitação prévia. Não ignorar o alerta em produção até distinguir os dois tipos de origem. Sem deploy, aparelhos físicos ou alteração de dados reais.

### 21/12/2026 — M12: vínculo do ingresso direto no diagnóstico de caixa
- O diagnóstico buscava uma solicitação para todo ingresso. O fluxo de lançamento direto gera trilha de criação própria, não uma solicitação. Agora um lançamento direto só deixa de ser órfão se houver um evento correspondente da mesma empresa e caixa, com autor, data, valor e variação de saldo compatíveis. Solicitações sem origem, registros divergentes, ambíguos e consultas incompletas continuam sinalizados.
- Consulta somente leitura, limitada ao caixa e à empresa. Nenhum ajuste de saldo, reprocessamento, mudança de Rules, função ou cadastro. A comprovação é de coerência dos registros consultados, não uma certificação bancária ou regularização de lançamentos antigos.

### 21/12/2026 — Interface comercial: formulários e teclado (etapa 1)
- Homologação: os nove pontos de entrada carregam uma camada visual compartilhada para foco amarelo-laranja, com transição curta e respeito à preferência de movimento reduzido. A borda de validação existente não é substituída em campos inválidos. No login móvel, rótulos ficam maiores e campos usam fonte de 16 px.
- Compensação de teclado usa a área visível no celular e só desloca um campo editável se estiver encoberto. O primeiro acesso passa a usar a área acima do teclado quando aberto. Em Convites, as ações acompanham a rolagem enquanto o teclado está aberto, sem cobrir a digitação. A camada não muda valores, submits, IDs, permissões nem cálculos.
- Sem publicação. Não equivale a certificar todos os módulos visualmente. Próxima revisão por tela: alinhamento e hierarquia de cabeçalhos, filtros, tabelas e cards nos painéis operacionais, além da checagem do teclado real no Android e iPhone.

### 21/12/2026 — Recuperação de Crédito: vínculo da venda no encaminhamento
- Em Clientes → Saldo devedor, o envio podia retornar “Venda de origem inválida” para uma venda legítima. O identificador composto por empresa, caixa, cliente e operação ultrapassava o limite genérico de 128 caracteres. A validação agora aceita o identificador completo de venda, sem truncar, normalizar ou remover a exigência de igualdade com a venda ativa.
- Preservados os controles de empresa, perfil, origem, parcelas vencidas e saldo em centavos. O encaminhamento não é quitação: a venda sai da operação do vendedor, a dívida permanece em Acordos e não se altera o caixa, o histórico de parcelas ou o registro de pagamentos. Venda já quitada de verdade não vira novo débito.
- Candidato para homologação e publicação especificamente da função `transferirResponsabilidadeV27`; sem migração, alteração de layout ou reprocessamento de cliente real.

### 21/12/2026 — Clientes / Master Local: gaveta de recebimento e inadimplência
- A coluna Saldo devedor abre uma gaveta no padrão do vendedor. Pode baixar uma parcela escolhida, receber um valor (distribuição incremental por ordem das parcelas) ou quitar o saldo. O servidor resolve o caixa aberto do dia do vendedor responsável e valida a empresa, a venda, as parcelas, a versão do saldo e o identificador da tentativa. Auditoria identifica separadamente o Master Local que confirmou.
- Inadimplência é uma ação distinta, com motivo, na mesma gaveta: não registra recebimento nem quitação nem entrada de caixa; torna a venda inativa na carteira e encaminha o saldo real para Acordos. Inclui a correção do identificador composto da venda. Não reprocessa casos reais.
- Candidato sem publicação. Exige liberação coordenada de `corrigirBaixaCobrancaOperacional`, `transferirResponsabilidadeV27` e do Hosting. Não abre caixa automaticamente, não substitui o caixa de destino por outro e não altera regras do vendedor.

### 21/12/2026 — Dashboard do Master Local: card Inadimplentes
- Na Visão geral e em Carteira, mostra a quantidade de clientes com saldo em aberto e o saldo total em Recuperação de Crédito. Usa o mesmo resumo autenticado de Acordos e reflete a situação atual, independentemente do filtro de período.
- O botão leva à fila de Acordos. Mantém zero distinto de consulta indisponível, descarta respostas de outro escopo e não altera carteira, caixa, pagamentos ou permissões. Candidato de Hosting, sem publicação.

### 21/12/2026 — Dashboard do Master Local: ordem e alinhamento dos cards
- Ordem da grade e da leitura: Carteira, Caixa, Recebido, Vendas, Saídas, Inadimplência. No desktop a grade evita uma fileira com um único card quando há espaço para duas fileiras de três; no celular preserva a ordem em pares. O card de Inadimplência alinha rótulo e valor no topo, com a mesma faixa inferior e atalho de Acordos no conteúdo.
- Ajuste visual em homologação; não muda consultas, indicadores, filtros nem destinos.

### 21/12/2026 — Master Local: primeira abertura do menu lateral
- Estilo e controlador de desktop passam a carregar junto com a página. O controle fica numa posição fixa junto ao rótulo Navegação; a barra e o conteúdo compartilham a mesma medida, e o desenho inicial não anima a margem. O cartão legado de perfil não ocupa uma segunda linha no topo. Recolher/expandir depois mantém a preferência e a animação aprovada.
- Ao retornar do celular ao desktop, a barra sai do estado inerte; no celular permanece o único hambúrguer existente, oculto enquanto o menu está aberto. Sino, acesso, links e submenus foram preservados. Ajuste em homologação; sem publicação.

### 21/12/2026 — Menu do Master Local: prioridades
- Chat fica destacado acima da navegação principal. Ordem dos módulos: Dashboard, Operação, Clientes, Movimentações, Controle Financeiro, Auditoria e Configurações. Minha conta fica dentro de Configurações.
- Conciliação sai apenas do menu lateral; tela, dados e permissões permanecem. Não alterada a ordem dos outros perfis. Candidato sem publicação.

### 21/12/2026 — Clientes / Master Local: Leads, Captação e Recuperação
- O submenu Clientes tem Consultar, Leads e Captação, e Recuperação de Crédito. Leads entra direto na gestão; Relatórios e Captação navegam a partir de botões dentro da tela, sem o menu flutuante que podia aparecer no canto da barra lateral.
- Recuperação tem uma tela própria. O Dashboard, encaminhamento e notificações apontam para ela; voltar abre Consulta de Clientes. A operação financeira e as permissões permanecem como estavam.
- Em Consultar, foram ocultados só os cinco cards legados (Clientes, Ativos, Quitados, Inadimplentes e Recebidos como lead); os indicadores principais e a tabela foram preservados. Candidato de Hosting, sem publicação.

### 21/12/2026 — Master Local: fluidez dos filtros em Recuperação de Crédito
- Corrigido o reenvio quando o valor mínimo inválido estava escondido: a busca abre o filtro e leva o foco para o campo. O painel agora tem Aplicar filtros e Limpar filtros junto dos campos, com controles maiores e grade que se adapta à largura.
- Busca e filtros atualizam apenas a fila, sem apagar ou consultar novamente os totais gerais. Buscar ainda tenta recuperar o resumo se ele falhou. Sem mudanças nas consultas do servidor, permissões ou regras financeiras.
- Candidato em homologação, sem publicação.

### 21/12/2026 — Vendedor: busca e controles em Cobranças
- A consulta encontra nomes e apelidos mesmo sem acento e compara telefone ou documento sem depender da máscara, mantendo o recorte da rota e as opções de baixa.
- Na tela estreita, Buscar e Filtros têm área mínima de 44 px, com a barra de busca alinhada também no carregamento inicial. A operação financeira não foi alterada.
- Candidato em homologação, sem publicação.

### 21/12/2026 — Master Local: nomes do menu lateral na abertura
- Reproduzido no desktop: a barra aparecia com 268 px e os nove rótulos sumiam porque o controle antigo recolhia o menu durante o carregamento, depois da ativação da barra nova.
- A inicialização antiga não roda novamente ao terminar o carregamento, não interfere no controlador moderno e mantém o desktop largo expandido no modo de contingência. Preferência explícita de recolher e comportamento móvel preservados.
- Candidato em homologação, sem publicação.

### 21/12/2026 — Master Local: atualizar Inadimplência sem apagar o indicador
- Ao voltar de Clientes para o Dashboard, o indicador de Inadimplência mostrava um traço até concluir a nova consulta. Agora mantém o último valor confirmado da sessão e substitui apenas o que mudou.
- O resumo segue consultando o servidor ao retornar. Erro de atualização é sinalizado sem virar R$ 0,00; troca de conta, empresa, sessão ou perda de acesso descarta o resultado anterior.
- Candidato em homologação, sem publicação. Sem alteração de regras financeiras.

### 21/12/2026 — Piloto: situação dos contratantes e limite do atendimento interno
- No Dashboard do Master Global, os estados de acesso são separados: ativo, em teste, a vencer, inativo, teste expirado e bloqueado/restrito. As categorias levam à lista correspondente, sem filtros antigos de plano ou pesquisa. O painel não transforma bloqueio ou teste expirado em inadimplência de assinatura.
- Ciclo autenticado com dados fictícios: o Master Global cria o usuário Comercial ÍNTEGRO que troca senha no primeiro acesso; só consulta empresa delegada, perde a consulta ao revogar vínculo, não cadastra empresa, não cria Master Local e não libera teste. O Master Global consegue liberar o teste e consultá-lo no painel. Cadastro PF/PJ, primeiro login e isolamento do Master Local também foram verificados.
- O piloto operado pelos funcionários depende da permissão específica de atendimento. Delimitação proposta: Master Global concede/revoga; funcionário autorizado cadastra o próprio atendimento, provisiona o Master Local e ativa o teste inicial no prazo configurado; sem acesso financeiro, sem trocar de empresa e sem bloquear/reativar empresas existentes livremente. Inadimplência comercial depende de dados de cobrança verificáveis; nenhum provedor foi selecionado.
- Painel candidato em homologação, sem publicação, alterações de permissões ou dados de produção.

### 21/12/2026 — M12: equipes e vendedores no primeiro acesso a Caixas

- **Em homologação:** a pré-carga podia guardar a lista anterior ao cadastro de uma equipe. Ao entrar em Operação → Caixas, o painel agora consulta equipes e vendedores da empresa antes de conferir seus caixas, sem depender do botão Atualizar dados.
- **Regressão:** 67 testes focados; percurso autenticado com Auth/Firestore emuladores, Master Local PF desktop e PJ Pixel 7 simulado. Em ambos, a equipe e o vendedor apareceram sem atualização manual; abertura, bloqueio de duplicidade e acesso do vendedor foram conferidos com dados fictícios.
- Sem mudanças em permissões, regras financeiras, backend ou dados reais. Homologação em aparelho físico e aceite do piloto ainda não registrados.

### 22/12/2026 — Recuperação de Crédito: histórico integral de recebimentos

- **Em homologação:** o detalhe do acordo limitava a exibição aos últimos 40 comprovantes, embora o cronograma aceite até 60 parcelas e pagamentos parciais. Agora o botão de recebimentos anteriores pagina por snapshot, com desempate por ID, validação de pertencimento ao caso/empresa e estorno dos registros antigos.
- **Evidência:** 15 integrações em Firebase Emulator com dados fictícios, incluindo encaminhamento sem crédito no caixa operacional, proposta, acordo, lembretes, baixas, caixa próprio, estornos e 41 recebimentos com a mesma data; sete regressões de interface e dashboard aprovadas. As suítes passaram a integrar a auditoria contínua.
- Os destinos caixa geral e retorno ao vendedor continuam indisponíveis até definição do fluxo financeiro; não houve alterações de saldo real, regras de acesso ou implantação. Homologação autenticada em navegador com dispositivo físico e aceite do proprietário ainda pendentes.
### 22/12/2026 — M15: cobrança de contratos anteriores após transferência
- A consulta transferida agora encontra vendas pelo vínculo canônico persistido, inclusive quando a ficha antiga perdeu `vendaAtivaId`, `ultimaVendaId` ou `vendaId`, sem aceitar aliases ou outra empresa. Contratos duplicados na consulta são deduplicados. Havendo vários contratos transferidos, cada cobrança aparece com seu próprio identificador e parcela.
- A consulta é somente leitura; a baixa mantém a transação, a autoria e o caixa original da venda, registrando dinheiro somente no caixa aberto do responsável atual.
- Evidências em dados fictícios: 61 testes focados e ciclo Auth/Firestore 4/4 aprovados. Com atalhos ausentes na ficha, R$120 de dívida transferida; recebimentos de R$30 e R$5 deixam R$85 em aberto. Caixa anterior permaneceu R$400; caixa novo R$200 → R$235; ambas as conferências e fechamentos foram confirmados.
- Estado: EM HOMOLOGAÇÃO. Alteração isolada, sem deploy de produção. Falta aceite no navegador autenticado e no aparelho físico, além de CI da versão integrada final.
### 22/12/2026 — M02/M03/M05: reforço de provisionamento, papéis e sessão em homologação
- Auth + Firestore emulados reproduziram criação indevida de perfil canônico vinculado ao próprio Auth (HTTP 200 sem convite). A regra agora permite exclusivamente convites pendentes do Master Local; criação de perfil provisionado permanece backend-only. Sem migração ou alteração de dados reais.
- A proteção de papéis abrange aliases efetivamente interpretados pelo backend; campos compostos e variantes de caixa/espaço não permitem promoção local a papel de plataforma.
- Storage acompanha vínculo e expiração de sessão, bloqueios e escopo, inclusive Master Global; funcionário interno legado não herda acesso operacional de tenant.
- Sessões novas e renovadas são limitadas ao fim mais restritivo entre as duas fichas de teste; guard genérico revalida inclusive na transação. Não modifica cobrança/assinatura. Sessões pré-existentes podem manter o prazo anterior de até 30 min no acesso direto pelas Rules até renovar/expirar; fase de transição, não certificada em produção.
- Evidência: 68/68 testes Firestore/Storage, 57/57 testes focados de perfil/sessão/regras e 3/3 integrações Auth+Firestore (primeira empresa, tentativa de autoprovimento, revogação, bloqueio e fim do teste), com dados fictícios. Sem deploy. Necessários aceite expresso, publicação controlada das Rules do Firestore e Storage/Functions e verificação pós-publicação.

### 22/12/2026 — Atendimento do piloto e primeiro acesso

- Funcionário ativo e provisionado recebe delegação individual concedida/revogada pelo Master Global. Grant fica em coleção exclusiva do servidor; escrita e leitura direta pelo cliente negadas. Somente cadastro novo PF/PJ próprio sem cobrança/plano, criação de um primeiro Master Local e liberação do único teste com duração da configuração global. Empresa não é liberada até ativação; Master Local continua obrigado a trocar senha. Revogação é revalidada dentro das transações. Sem permissão financeira, alteração de empresas existentes, renovação ou reativação de bloqueio.
- Menu de atendimento e fila paginada para funcionário autorizado, e opção de concessão/ revogação no Master Global. Dashboard separa primeiro teste pendente de bloqueio. Primeiro acesso revalida perfil e empresa em transação após alteração de credencial para que bloqueio concorrente não seja revertido.
- Evidência: 46 testes de primeiro acesso/onboarding, 15 de Dashboard/listagem/usuários, 1 integração completa Auth/Firestore (inclui grant negado ao SDK, cadastro próprio, pré-ativação negada, duplicidade, revogação, ativação concorrente única e acesso exclusivo ao tenant). Chromium real com SDK Firebase local, Auth e Firestore emulados e callable autenticada: concessão via Master Global em 1440px; funcionário cadastra cliente, cria Master Local, oculta senha, libera teste em 390px; 390/1440 sem overflow e sem page errors. Não houve teste físico Android/iOS nem aplicação em produção.
- M21: reaproveitada a base isolada e testada de cálculo de snapshot semanal (#119); proposta de preços em código apenas para simulação. Não há chamada de pagamento, persistência de assinatura ou bloqueio financeiro. Provedor e condições comerciais aguardam aprovação do proprietário.
- Estado: HOMOLOGAÇÃO, sem publicação, sem testes com dados reais. Não declarar 100% antes de evidências e aceite especificado.

### 22/12/2026 — M17/M20: proteção concorrente de Chat e Configurações
- Confirmação e exclusão de mensagens, configurações gerais e destinos de recebimento passam por transações que revalidam sessão, perfil, empresa, participantes e mensagens antes das gravações. A versão integrada deve usar a DB protegida e os wrappers de sessão para as callables.
- Testes focados: 85/85. Auth/Firestore emulados: Chat direto e Chat/Configurações com token de sessão real, 2/2 aprovados. Sessão revogada, troca de cargo/participante, mensagem de outra empresa e mensagem excluída não geram gravações indevidas. Nenhum dado ou saldo operacional real utilizado.
- Outros complementares: 167/167 testes focados atuais (Financeiro Empresarial, relatórios, auditoria, leads, Chat, configurações e notificações). Financeiro Empresarial 4/4 integrações de aprovação/retroativa, concorrência, recusa e saldo; Chat direto 1/1 antes da alteração. Os sete testes legados que esperavam reativar a ponte entre Financeiro e Caixa estão fora da suíte oficial e não representam funcionalidade aprovada; a separação deve permanecer.
- EM HOMOLOGAÇÃO. Sem deploy. Faltam teste físico mobile/desktop autenticado, aceite dos módulos adicionais e comprovação do job de manutenção em ambiente controlado.

### 22/12/2026 — Infraestrutura: fila única de publicação do Firebase

- Causa evidenciada após o PR #159: workflows antigos de Master Global, clientes, sessão e caixas dispararam atualizações simultâneas; o serviço retornou erro interno embora o release coordenado já tivesse sido confirmado. O PR #160 havia corrigido separadamente a incompatibilidade Java/Firebase CLI.
- A única publicação de produção passa a ser o workflow `firebase-hosting-merge.yml`: execução automática na main ou manual pelo mesmo fluxo. Usa fila exclusiva, não cancela implantação em andamento, confere SHA atual antes de cada etapa de escrita e publica Hosting somente após os componentes necessários do backend. As entradas antigas são atalhos históricos sem escrita em produção. A trilha de auditoria e a homologação de Clientes/Vendas permanecem independentes e sem deploy de produção.
- O planejamento considera a última publicação bem-sucedida, inclusive quando o GitHub substitui uma execução pendente por um commit mais recente; nenhuma alteração pendente é esquecida. Workflow/documentação/testes isolados não republicam recursos idênticos. Índices adicionais são exclusivamente aditivos; remoção ou alteração de fieldOverrides exige decisão explícita.
- Para publicar manualmente: Actions → ÍNTEGRO - publicação única de produção → Run workflow na main. Usar republicar_tudo somente quando for necessário atualizar a mesma revisão. Não disparar branches históricas de publicação.
- Evidência local: 26 testes direcionados aprovados, incluindo simulação de fila, seleção do último sucesso, plano por componente, proteção de índices e verificação de writer único; 17 arquivos YAML validados. O fechamento da infraestrutura comercial completa ainda exige backup e restauração em produção e homologação física. Nenhum dado real foi alterado.

### 22/12/2026 — Recuperação de Crédito: repasse ao caixa do vendedor de origem

- Novo destino operacional configurável pelo Master Local: recebimento efetivo do acordo pode gerar um ingresso no caixa único aberto do vendedor de origem na data operacional. O vínculo vem do caso de recuperação, não do navegador. Não reativa a venda anterior, não altera o saldo da carteira do vendedor e não gera baixa operacional fictícia.
- Caixa e extrato, comprovante do acordo, parcelas, saldo da recuperação e auditoria são transacionais. Nova tentativa usa o mesmo identificador; alteração concorrente da configuração, caixa fechado, duplicidade de caixa, saldo incompatível, vendedor inativo ou de outra empresa bloqueiam sem gravação parcial.
- Estorno preserva o destino e caixa originais mesmo depois de mudança da preferência. Exige caixa original aberto/reaberto e saldo suficiente; grava a reversão auditável sem alterar vencimentos, pagamentos ou venda original. Carteira do vendedor permanece separada da recuperação.
- Homologação sintética do repasse: ingresso R$30, caixa operacional R$400→430, carteira R$0, fechamento conciliado; estorno R$430→400. Testes de repetição e bloqueios aprovados. O destino Caixa Geral separado ainda depende de confirmação da política comercial/operacional; não lançar dinheiro no agregado das equipes.
- Não houve acesso a dados reais. Publicação deve passar por índices, CI e verificação da fila única.

### 22/12/2026 — Infraestrutura: verificação de backup Firestore sem leitura de clientes
- Preparado comando administrativo privado de leitura, delimitado ao banco padrão de produção: confirma UID, agenda diária, retenção e existência de snapshot READY não vencido nas últimas 24h; PITR é mostrado à parte. Não lista documentos, não cria agendamento, não exporta, não altera IAM e não imprime tokens ou IDs de backup.
- Consulta parcial, negativa de permissão, falha de rede, UID divergente e resposta inválida não resultam em certificação; snapshot antigo, expirado ou de outro banco não passa. Sete testes sintéticos concluídos com sucesso; nenhuma requisição ao ambiente real.
- PENDENTE: executar a consulta privada com autorização e identidade de leitura. Cobertura de Auth/Storage, restauração real em destino isolado, custo e retenção ainda exigem comprovação e decisão. Não marcar infraestrutura 100% fechada.

### 22/12/2026 — Master Local: descarte de respostas de sessão anterior
- Reproduzido em teste: consulta iniciada antes de logout não repovoava o cache, mas ainda entregava dados ao código chamador; snapshot já enfileirado podia chamar um consumidor encerrado. O runtime agora exige UID do Firebase Auth, revalida a identidade e a geração da sessão antes e após a leitura; descarta callbacks obsoletos, inclusive retorno da mesma conta após troca de empresa.
- State encerra listeners, consultas pendentes e cache na troca de identidade/empresa e no logout. Sem mudança de Rules, permissões, rotas, cálculos ou gravações; cache e deduplicação permanecem ativos na mesma sessão.
- Evidência: 15 testes do runtime, incluindo State real em ambiente JavaScript isolado, retorno tardio, logout, ausência de Auth e troca de empresa; 30 testes iniciais de runtime/performance e 73 de sessão, operações e onboarding passaram em rodadas específicas. Suíte geral: 1.108 testes passaram. Homologação em dispositivo físico e implantação ainda pendentes.

### 22/12/2026 — Piloto integrado: cliente operacional com espelho cadastral legado
- A homologação com empresa criada pelo atendimento delegado, Master Local provisionado e vendedor convidado pela regra de produção reproduziu um bloqueio: o cadastro seguro cria ficha canônica em clientes_operacionais e um espelho recíproco em clientes; o encaminhamento recusava a ficha canônica apenas por conter clienteLegadoId distinto.
- Agora a transação admite somente o espelho recíproco existente da mesma empresa, sem exclusão ou vínculo conflitante. Referência ausente, outra empresa, ficha diferente ou espelho excluído continuam recusados sem gravações. Não alterada a ficha legada, autorização, regra de encaminhamento, caixa ou histórico.
- Novo ciclo integrado contínuo com Auth e Firestore emulados: delegação, primeiro acesso, equipe/cargo e convite via Rules, caixa único, cadastro do cliente, venda R$100/total R$120, recebimento R$30 (caixa R$430/devedor R$90), encaminhamento sem dinheiro, proposta e acordo R$90, R$30 no caixa da recuperação e R$60 no operacional, fechamento R$490 com carteira R$0. Tentativa concorrente/repetida, diferença de R$0,01, vínculo incorreto e acesso a outra empresa rejeitados conforme o fluxo. Para exercer atraso na mesma execução, somente a data de uma parcela fictícia foi ajustada na fixture local após comprovar recusa sem vencimento; nenhuma alteração de saldo.
- Cinco integrações de ciclo e 17 de recuperação aprovadas, além de 31 regressões de layout/DOM e fluxo móvel; suíte geral 1.108 testes aprovados. O teste integrado foi incluído no comando de ciclo executado pelo CI. Testes físicos Android/iPhone e aceite do proprietário ainda pendentes. Candidato sem publicação; nenhum dado real acessado.

### 22/12/2026 — Configurações / Recuperação de Crédito: somente destinos operacionais
- A tela ainda oferecia Caixa Geral indisponível e dizia que o repasse não recebia lançamentos, apesar dos dois destinos homologados e aprovados. Mostra agora caixa próprio e caixa do vendedor de origem, com explicações coerentes; A definir permanece sem autorização de recebimento. Caixa Geral da baixa normal não foi alterado.
- Configuração antiga de recuperação para Caixa Geral é exibida como indisponível, sem substituição automática; exige escolha explícita antes de salvar. Backend rejeita novas seleções desse destino, preservando a preferência antiga até revisão. Nenhum dado, caixa ou histórico foi alterado.
- Componente renderizado em Chromium isolado, com CSS do projeto e serviço de salvamento fictício: 1440 px (duas colunas), 390 e 320 px (uma coluna), sem overflow; escolha legada não envia gravação, ambos destinos válidos salvam, atualização elimina o alerta. 26 regressões de configuração, 1.109 testes gerais e ciclo piloto Auth/Firestore emulado com tentativa de Caixa Geral rejeitada e dois destinos válidos aprovados. Sem aparelho físico ou publicação.

- Jornada da equipe: cabeçalho mobile integral sem sobreposição ao menu; retorno e atualização alinhados, data/status e ações de 44 px; caixas individuais acessíveis por vendedor na data escolhida. Desktop mantém visão extensa, com entradas/saídas, clientes, cobranças e lançamentos. Nova consulta somente leitura da recuperação por empresa/equipe/data de encaminhamento (Master Local), separada de recebimentos; valores encaminhados e saldo atual distinguidos. Testes locais: 67 verificações focadas, layout 320/390/412 e desktop 1440, HTML íntegro; teste de emulator acrescentado para CI. Sem alteração de saldos reais. Publicação e homologação física pendentes.

### 24/12/2026 — M08 Cadastro operacional: teclado mobile (homologação)
- Reproduzido no Chromium com o formulário real de cadastro e visualViewport simulado de 302 px e deslocamento de 120 px: rolagem dupla e área principal recortada em 120 px, formando faixa vazia acima do teclado. Cadastro mobile utiliza uma única rolagem, sincroniza o deslocamento do teclado e mantém a área principal até o limite visível; desktop e dados preservados.
- Campo telefone totalmente visível antes da borda do teclado, observações acessíveis; área normal restaurada ao fechar e texto digitado preservado. 24 regressões direcionadas e sintaxe de 91 scripts inline aprovadas. Não houve acesso ao Firebase real, submissão de cadastro ou homologação em dispositivo físico. PR para revisão e próximo passo: testar teclado Android/iOS.
- Complemento do mesmo formulário: consulta de duplicidade explicitamente no servidor, prazo de 12 s apenas na etapa somente leitura (nenhuma gravação após timeout); distingue consulta, confirmação e anexos. Em commit demorado, não reenvia a mesma combinação empresa/documento durante a sessão; somente marca sucesso após confirmação. Se houver anexos, conserva os originais e a empresa de origem. 49 testes direcionados, incluindo respostas atrasadas, commit pendente e remontagem do formulário. Causa exata do atraso real não comprovada; validar no dispositivo com conexão real, sem repetir cadastro possivelmente recebido.

### 24/12/2026 — Movimentações: simplificação da navegação Master Local (homologação)
- Três destinos no menu: Lançamentos do caixa, Conferência de caixas (abas Caixas/Divergências) e Relatórios operacionais (abas Relatórios/Resumo). Aprovações permanecem no fluxo Operação → Aprovações; Auditoria operacional passa a integrar Auditoria. Sem atalhos duplicados da operação no menu lateral Master Local; outros perfis preservados. As rotas, consultas, permissões, diagnóstico, regularização, exportação CSV e aprovações originais são reaproveitados, sem alterações financeiras ou dados reais.
- Verificação: 85 regressões direcionadas aprovadas; Chromium com CSS real, serviços fictícios em 320/390/1440 px, percorreu conferência → divergências → relatórios → resumo → aprovações → auditoria operacional → auditoria geral → lançamentos; menu mobile fechou inclusive quando os destinos compartilham a mesma tela. 9 HTML e 91 scripts inline válidos. Pendente CI e dispositivo físico.

### 25/12/2026 — Fluidez visual: atualização de indicadores (em homologação)
- Reproduzido no código: o renderizador legado do Master Local reiniciava os KPIs e o progresso de recebimento após o controlador de período, inclusive com uma segunda renderização na entrada do Dashboard. Mantém-se o controlador de período como dono exclusivo dos indicadores compartilhados; o legado conserva os contadores exclusivos e o fallback quando não há controlador. Escritas de texto idêntico são evitadas.
- A paleta DS-01.1, comum aos oito painéis, passa a marcar os cards inseridos no checkpoint de mutação antes da pintura, sem um frame intermediário com a cor anterior. Revalidação do cache dos dois scripts no Hosting. Sem mudança em cálculos, consultas, permissões ou dados.
- 76 regressões direcionadas aprovadas (incluindo dois testes novos de preservação de valores/cores e a fixture do dashboard histórico atualizada para representar uma sessão autenticada e seleção após o período inicial); 9 HTML, 91 scripts inline e superfície Hosting aprovados. Publicação e aceite físico pendentes.
- Chromium isolado com markup real do Dashboard, renderizador oficial e dados fictícios, 320/390/412/1440 px: R$ 90 permaneceu durante duas cargas legadas, barra 75% não foi reiniciada, mudança efetiva para R$ 60 foi exibida e novo card de ingresso recebeu a cor antes do próximo frame. Sem erros JS nesses cenários; não substitui celular físico.

### 25/12/2026 — Homologação por perfil: acesso, navegação e consistência visual (em homologação)
- Base publicada 311ce260. 10 tipos de login autenticados; 376 visitas a telas/abas/retornos em 390/1440 px, incluindo perfil sem módulos e gerente autorizado na fila de travas; vendedor sem caixa bloqueado. Auth/Firestore/Storage emulados e handlers Functions reais via executor HTTP local, sem acesso a produção.
- Corrigidos: tela vazia da conta sem módulos, consulta indevida de travas por operação sem concessão explícita, Movimentações vendedor ocultada por CSS legado, botão de novo lançamento fora da tela, truncamento de montantes e submenu mobile que fechava ao tocar no grupo (callback legado concorrente). 1.197 testes gerais. Clique real em Clientes/Configurações a 390/1440 px confirmou grupo expandido e fechamento só no filho em mobile. Teste real da gaveta 320/390/412/1440, fixture financeira com R$ 1.234.567,89 sem corte. Sem ampliar permissões nem mudar saldos ou regras.
- Evidência detalhada: [HOMOLOGACAO_PERFIS_20261225.md](HOMOLOGACAO_PERFIS_20261225.md). Testes novos de regressão em painel, aprovação e layout do vendedor. Publicação autorizada; aguarda CI e confirmação do Hosting. Validação física e transações específicas de cada combinação de função permanecem necessárias.

### 25/12/2026 — Painel Vendedor: refinamento visual (em homologação)
- Reproduzidas na tela autenticada de Vendas: cabeçalho branco, aba ativa indistinta, borda dupla da consulta, nome duplicado, ID de gravação exposto e botão Nova venda deslocado pelo transform do contêiner. Cabeçalho mobile navy/laranja, aba ativa contrastante, foco laranja, card com faixa por status e botão fixo no viewport. Identificador comercial explícito continua visível quando válido; busca preserva ID original. Nenhuma regra de negócio alterada.
- Aplicadas a mesma identidade aos cabeçalhos de Cobranças, Fechamento, Dashboard, Clientes, Movimentações e Minha Conta. Indicadores financeiros do vendedor usam paleta clara DS-01 com contrastes legíveis; os dez valores monetários do fechamento usam categorias explícitas, sem mudar fórmulas. Contadores de visita seguem neutros. Revalidação do cache da folha financeira.
- 1.202 testes gerais; 9 HTML, 91 scripts inline, scripts JS/Functions e superfície Hosting aprovados. Chromium autenticado com dados fictícios via Auth/Firestore/Storage emulados, real CSS e handlers locais; Vendas em 320/390/412/1440, pesquisa dinâmica, filtros, abertura da nova venda sem envio; três abas operacionais acessíveis e demais telas no mobile 390. Sem acesso a dados reais, sem submissões e sem homologação de aparelho físico. Candidato aguarda publicação específica e CI.

### 25/12/2026 — DS-01.2: contrato visual transversal (em homologação)
- Revisão solicitada em escala de todo o sistema, a partir da comunicação do proprietário após o refino de Vendedor. A decoração genérica de botões sobrescrevia as abas selecionadas; a moldura de campos sobrepunha a das buscas compostas. Corrigido no CSS compartilhado, sem duplicar classes por perfil; busca única com foco/erro no invólucro, aba marinho com faixa laranja, gavetas com identidade visual comum. Nenhuma mudança de dados, permissões, ações ou visibilidade.
- Contrato automatizado com a ordem real de estilos dos oito painéis, componentes fictícios e 320/390/412/1440 px: 32 combinações aprovadas, incluindo foco e erro. Suíte geral 1.203 testes, HTML/inline/Hosting verificados. Nova verificação visual para PRs de CSS/HTML e matriz de cobertura do atlas em [CONTRATO_VISUAL_DS01.md](CONTRATO_VISUAL_DS01.md). Não é uma nova homologação de cada operação real ou de todos os títulos dinâmicos; CI e publicação específicos pendentes.

### 25/12/2026 — DS-01.3 e alerta de fechamento anterior no Dashboard
- Revisão autenticada com contas fictícias de dez tipos de acesso em Chromium/Auth/Firestore/Storage emulados: Master Global 10 destinos, Usuário Íntegro 6, Master Local 42, Gerente 15, Supervisor 16, Financeiro 24, Administrativo 15, Auditor 21, Captador 5, Vendedor 8; 162 destinos × mobile 390 e desktop 1440 = 324 visitas. Nenhum erro JS, overflow horizontal, botão recortado ou busca composta detectada com borda dupla na segunda rodada. Reteste direcionado em 18 visitas depois de completar cabeçalhos administrativos e contraste do Global. Evidências são de interfaces autenticadas fictícias, não de todos os diálogos/transações nem de aparelho físico.
- Corrigida a identidade compartilhada das telas Caixa Operacional, Controle Financeiro, Gestão de Equipes, Auditoria, Configurações e Minha Conta nos perfis que usam o shell Master Local; cabeçalhos do Master Global e equipe interna; contraste de indicadores principais do Global e comparativos da paleta clara; borda dupla em Clientes, Caixas e Chat; botões de segurança de Minha Conta e menu de ações de Leads. Alterações somente visual, sem ampliar acesso ou regras de negócio.
- Regra final expressamente definida pelo proprietário: todos os movimentos respeitam o dia/período selecionado. No Dashboard de hoje, Caixa Atual soma somente caixas do dia. Sessões ABERTO/REABERTO de dias anteriores aparecem em aviso separado e, ao clicar no card, lista com vendedor/equipe/data/status e botão para Caixas se autorizado. Não somar antigo ao atual, não fechar/reabrir automaticamente, não movimentar dinheiro. Em caso de falha de consulta canônica de abertos, informar que é preciso conferir; preservar escopo de empresa e equipe, e distinguir data operacional de data antiga de fechamento.
- Fixture emulada: R$2.000,00 em caixa de hoje e R$3.000,00 em caixa anterior reaberto; KPI permaneceu R$2.000,00 e aviso de um caixa antigo. A gaveta exibe a pendência e navega para Caixas; sem submissão de fechamento. Testes direcionados 49, gerais 1.205, validação HTML/inline/Hosting e contrato visual DS-01.2 em 32 combinações. Publicação depende do CI e da autorização específica; homologação física permanece a cargo do aceite do proprietário.

### 25/12/2026 — Dashboard Master Local: hierarquia visual dos seis KPIs (em homologação)
- Carteira, Caixa, Recebido, Vendas, Saídas e Inadimplência: nomes estáveis, ícone vetorial próprio junto do título, valor principal em destaque, composição de vendas novas/renovações e gastos/retiros em duas colunas leves. Mantidos cores, IDs, ações, autorização de Recuperação e filtro de período. Não altera cálculos, consultas nem dados financeiros.
- 41 regressões direcionadas; Chromium isolado com HTML/CSS e paleta reais, seis cards fictícios em 320/390/412/1440 px (24 verificações), incluindo R$ 1.234.567,89, sem corte/overflow. No desktop de largura intermediária, duas linhas de três cards preservam legibilidade. Validação HTML/Hosting; publicação específica e aceite físico pendentes.

### 25/12/2026 — Baixas do vendedor e teclado de venda (em homologação)
- O registro inicial de não pagamento, que só grava histórico, pode confirmar sem aguardar a fila de recebimentos de outros clientes. Pagamentos e correções que modificam saldos continuam serializados, com bloqueio por venda e contexto de sessão; fechar caixa continua aguardando operações pendentes. Visita simples não regrava nem cancela pagamentos. Uma pintura após confirmação, sem renderização duplicada. O servidor mantém validação do perfil na própria transação de pagamento, executando em paralelo leituras independentes de perfil, caixa, venda, parcela e pagamento; sem alterar cálculos, autorização, ledger ou idempotência.
- Modal de nova venda/renovação no mobile acompanha a altura e o deslocamento real da área visível com teclado; card único rolável, cabeçalho e ações no fluxo da página e campo selecionado sempre trazido à área visível. Preservados valores digitados e layout desktop.
- 187 regressões direcionadas, incluindo visita confirmada durante pagamento ainda pendente, correção aguardando a fila financeira, falha/retry e saldo preservado. Chromium isolado, markup e CSS reais, 320/390/412 px e teclado simulado 302 px com deslocamento 120→175: 9/9 focos visíveis e conteúdo preservado. 9 HTML, Hosting e sintaxe do backend verificados. Tempo de rede/servidor e validação física não comprovados; a confirmação financeira não pode ser antecipada. Publicação depende de CI e autorização explícita.

### 25/12/2026 — Cabeçalho mobile e fluxo de renovação (em homologação)
- Acionador compartilhado do menu móvel com área de toque 44×44, cápsula visual 32×32 e traços finos. Títulos do vendedor centralizados na faixa azul; preservados ocultação ao abrir menu, gestos, foco, rotas e desktop. Chromium isolado: Dashboard Vendedor, Vendas Vendedor e Dashboard Master Local em 320/390/412 (9 checks), centro do título no eixo do botão/barra e menu ocultado ao abrir. Contrato DS-01 em 32 combinações.
- Renovação: histórico válido por IDs e empresa determina tipo mesmo quando ficha legada não contém metadados. Nova confirmação só declara sucesso mediante resposta com ID; retry mantém a mesma chave/tipo e confirmação idempotente não se confunde com novo contrato. Leitura após venda não reaproveita consulta anterior. Quando quitado no dia e renovação ativa coexistem, cada contrato tem sua própria situação e baixa na carteira; contrato anterior permanece quitado.
- 132 regressões direcionadas, HTML e Hosting verificados. No caso real solicitado, leitura específica confirmou somente o contrato original quitado; nenhuma nova venda ou solicitação de análise de saldo ativo localizada. Não foi feita alteração em dados reais, nem comprovada a causa da tentativa não persistida. Publicação e homologação física pendentes.

### 25/12/2026 — Vendedor: cancelamento de venda pelo card (em homologação)
- Card de Vendas abre detalhes e permite cancelamento da venda própria, com principal integral conferido e justificativa, enquanto o caixa original permanece aberto/reaberto, sem pagamentos. Ação reutiliza o estorno transacional já existente: cancela venda/parcelas, recompõe saldo do cliente e do caixa e mantém ledger original, estorno e auditoria. Sem exclusão física.
- Backend confere sessão, tenant, titularidade inequívoca da venda, caixa, cliente da carteira atual e lançamento original; bloqueia caixa fechado mesmo que outro esteja aberto, vínculos divergentes, pagamentos, divergência de saldo ou devolução incorreta. Retry não duplica estorno. Vendedor não altera caixa fechado; gerência/Master Local mantêm fluxo de revisão/conciliação autorizado; não foi inventado estorno direto em caixa fechado. A regra de destino do principal recuperado após fechamento precisa ser definida antes de liberar cancelamento direto por superiores nesse caso.
- 75 regressões locais aprovadas; testes de integração do cancelamento foram ampliados em base fictícia para titularidade, estorno, pagamentos, caixa original fechado, transferência e idempotência; aguarda execução do Emulator no CI. Nenhum dado real foi alterado.

### 25/12/2026 — Vendedor: início das cobranças e confirmação de venda (em homologação)
- A data contratada da primeira cobrança, ou o vencimento mais antigo na ausência do campo legado, impede a exibição prematura em Cobranças, inclusive nos filtros e indicadores de fechamento. A venda continua ativa na carteira e em Vendas. O card da venda abre o fluxo existente de recebimento, inclusive antecipado, com parcelas confirmadas e caixa aberto. Antecipação movimenta caixa e carteira sem gerar visita ou previsão antes do vencimento.
- Registro de venda: feedback e trava de duplo clique antes da rede; sessão válida e caixa correspondente evitam consulta redundante (backend continua validando tudo). O retorno da criação confirmada usa os dados gravados para mostrar a venda sem nova leitura bloqueante; retries idempotentes continuam conferindo o contrato real. Atualização de carteira e parcelas após commit preservada; falha de exibição não transforma uma venda confirmada em erro de gravação.
- Ação do cliente com histórico: “Renovar crédito” no card e gaveta, mantendo o tipo RENOVACAO no novo contrato. Vendas com baixa confirmada continuam inelegíveis para cancelamento; caixa fechado exige conciliação por cargo superior, sem alteração direta de saldo histórico.
- Testes locais focados aprovados; integração com Firebase emulado incluída no CI. Nenhum saldo real alterado. Tempo de rede real e homologação física ainda não aferidos; publicação específica pendente.

### 25/12/2026 — Estorno gerencial entre caixas e Dashboard do vendedor (em homologação)
- Decisão do proprietário: venda própria sem recebimentos pode ser cancelada pelo vendedor com caixa original aberto; após fechamento, somente supervisor, gerente ou Master Local da empresa, respeitando equipes autorizadas. A devolução integral entra no único caixa atual aberto do vendedor original; caixa histórico e débito original permanecem imutáveis, sem criar caixa automaticamente. Não cancela venda com qualquer pagamento vinculado.
- Em Vendas → Ver → Conferir estorno, o servidor identifica venda, proprietário, caixa de destino, principal e data; requer confirmação física do dinheiro devolvido, valor exato e motivo. Transação revalida os vínculos, cargo, equipe, saldos, parcelas, caixa e ausência de pagamentos; rejeita destino trocado, múltiplos caixas, carteira transferida e inconsistências. Estorno credita caixa atual, cancela contrato/parcelas, reduz carteira, vincula as duas sessões e o log, sem duplicar no retry. Consultas de supervisores validam equipe histórica pelo caixa original, inclusive vendas legadas sem equipeId; novos contratos/parcelas recebem a equipe canônica. A conferência de caixa valida o débito histórico separadamente sem somá-lo ao atual.
- Dashboard do vendedor: valores do cache não são apresentados como confirmação. Primeira carga usa estado neutro até receber conferência oficial, identificada por sessão, empresa, UID, caixa e dia operacional. Atualização mantém somente última conferência do mesmo escopo, rotulada; retorno antigo de outra sessão não substitui dados atuais. Indicadores de saídas seguem composição de gastos e retiros, e alertas de inconsistência permanecem explícitos.
- 1.230 testes gerais locais; 11/11 integrações Auth/Firestore emuladas de cancelamento, incluindo estorno gerencial de R$90,00 no caixa atual, caixa original/ledger preservados, escopo de supervisor, pagamento impeditivo, destino incorreto, caixa duplicado e retry. Nenhuma informação real foi consultada ou alterada. CI, publicação específica e aceite físico pendentes.

### 25/12/2026 — Cadastro de cliente no fluxo de Vendas (em homologação)
- A resposta confirmada do backend fornece ID canônico. Elimina a espera pela carteira inteira e consulta só a ficha no servidor, validando empresa, vendedor, sessão e registro antes de abrir a venda. Se leitura demorar, avisa que o cadastro já foi confirmado e permite continuar a consulta sem criar ficha novamente. Para cliente já existente, a consulta por documento também busca diretamente a própria ficha.
- Feedback imediato e proteção por documento/sessão contra cliques repetidos. Envio ainda pendente permanece bloqueado; resposta indeterminada exige nova consulta oficial do documento (backend mantém reserva transacional e valida novamente duplicidade). Não confundir falha de leitura com falha de criação. Validação local e integração do lote antes de publicar; sem dados reais.

### 25/12/2026 — M15/M12: identidade contábil de pagamentos flexíveis (em homologação)
- Diagnóstico somente leitura (Leonardo, caixa operacional de 25/12): inicial R$1.300, vendas R$1.300 (R$800 novas e R$500 renovação), pagamentos confirmados R$330 (dez de R$28 e um de R$50), saldo registrado R$330 e carteira R$2.470 em quatro contratos; extrato contabilizou somente R$78 em dois créditos, divergência R$252. Causa reproduzida: a função compartilhada de ID de ledger truncava em 500 caracteres; o sufixo da parcela desaparecia, fazendo créditos de parcelas diferentes sobrescreverem o mesmo documento.
- Corrigida a identidade completa dos lançamentos de pagamento em backend simples, flexível, Master Local e fallback local, sem truncar nem normalizar a origem. Antes de escrever, validar identidade, empresa, caixa, vendedor, natureza, status, valor, ausência de duplicatas e existência recíproca. Lançamento legado válido com origem exata é preservado; chave truncada de outra parcela nunca é reutilizada. Retry não dá nova baixa; inconsistência impede alteração de saldos e exige conciliação.
- Master Local → Vendas → Ver → Conferir lançamentos: recomposição assistida somente para venda selecionada e caixa aberto, após conferência de todos os pagamentos/ledger do caixa, parcelas da venda, vínculos e diferença exata entre extrato e saldo registrado. Requer autorização e identificador da conferência; transação cria apenas os lançamentos contábeis faltantes com origem confirmada, histórico e log. Nenhum pagamento, caixa, cliente ou contrato é regravado. Divergências adicionais, órfãos, ajustes/estornos, caixa fechado ou trocado bloqueiam a ação.
- Emulator: quitação real fictícia de dez parcelas de R$28 com ID superior a 500 caracteres produz dez créditos distintos (R$280), retry idempotente e fechamento conciliado. Simulação da condição antiga com apenas um crédito: correção usual bloqueia; Master Local recompõe exatamente nove registros (R$252) e retry não duplica, preservando documentos de caixa, venda e cliente byte a byte. 12/12 integrações (Vendas e recebimento Master Local); teste de auditoria aceita chave legada exata e detecta duplicada. Nenhuma alteração de dados reais; publicação e recomposição de produção dependem de autorização específica.

### 26/12/2026 — M12: abertura da listagem de Caixas (em homologação)
- Relato mobile: tela permanecia em “Consultando equipes no servidor”. Identificada ausência de prazo nas leituras de estrutura e sequência desnecessária entre a consulta de vendedores e caixas. Equipes autorizadas agora iniciam a consulta de caixas em paralelo com vendedores, reutilizando a mesma leitura (lotes de três); a confirmação e as ações continuam exigindo consultas completas.
- Prazo de 12 segundos por consulta inicial; falhas interrompem novos lotes, exibem mensagem e tentativa novamente, não convertem ausência de resposta em lista vazia. Escopo real da sessão e revisão descartam respostas tardias. Nenhuma alteração de saldo, regra de negócio ou dado de produção.
- 81 testes direcionados, incluindo consulta de caixas iniciada antes da resposta de usuários, nenhuma consulta repetida, bloqueio de ações enquanto incompleto, escopo e timeout. A causa exata da lentidão na rede física não foi confirmada; publicação/autorização e teste no aparelho pendentes.


### 26/12/2026 — M13: fornecedores, cadastros e orçamento (em homologação)
- Cadastros auxiliares e orçamento agora exibem cards responsivos e ação explícita de edição; formulário de fornecedor preserva WhatsApp, banco, agência, conta, categoria padrão e observações antes ausentes. Categorias, empresas, centros e bancos têm edição dos campos já suportados e estado ativo/inativo sem excluir registros. Orçamento mantém alertas informativos e valida período/limite.
- Serviço empresarial unifica campos completos, vínculo de empresa/categoria/centro conferido no tenant, gravação + auditoria atômicas, preserva campos omitidos em edição, protege retries com chave estável e evita hierarquia circular de categorias. Sem tocar caixa operacional, políticas de contratação ou dados existentes.
- Chromium isolado: 6/6 cards de fornecedor/cadastros/orçamento por largura em 320/390/412/1440, edição dos seis fluxos, preenchimento e retry do fornecedor preservados. SDK/Rules reais emulados: criação/edição/retry, vínculo externo negado e auditoria íntegra. Publicação específica e aceite físico pendentes.

### 26/12/2026 — M13: lembretes e aprovações (em homologação)
- Configuração acessível na gaveta de lançamentos, com dias selecionados, avisos entregues preservados e cancelamento dos pendentes desmarcados. Gravação e auditoria na mesma transação, retry com chave estável. Rules negam reativação ou falsificação de aviso enviado. O job de notificações já existente não foi alterado nem acionado em ambiente real.
- Fila de aprovações usa cards compactos no lugar da tabela que interceptava o clique de rejeição no desktop. Permissões e decisão confirmada pelo servidor continuam iguais; rejeição exige motivo.
- SDK/Rules locais: configuração, repetição, cancelamento, preservação/imutabilidade de entregues, escopo e saldo intacto. Chromium isolado 320/390/412/1440: 36/36 abas, ações de lembretes, aprovar/rejeitar e motivo obrigatório, cadastro/retry, recorrência e baixa simulados, sem exceções JS. Suite focada 74/74. Homologação física, CI e publicação ainda pendentes.

### 26/12/2026 — M13: índice da abertura do Controle Financeiro (em homologação)
- Erro observado no Android em produção: Firestore exigia índice da coleção financeiro_orcamentos. A abertura consulta orçamento com igualdade por clientePlataformaId e ordenação periodoInicio DESC; o manifesto não declarava a combinação. A consulta de orçamento faz parte da confirmação integral da tela, por isso o erro impedia toda a abertura.
- Adicionado somente o índice composto requerido, sem alterar documentos, consultas, segurança, permissões ou saldos. O pipeline oficial aguarda estado READY e reconfirma os índices antes de concluir a revisão.
- A regressão agora executa os métodos reais de leitura da abertura (incluindo ambas as modalidades de aprovações) com SDK simulado e valida os 15 formatos de consulta contra campos e direção efetivamente declarados; falhou especificamente em orçamento antes da alteração e passou após. Testes direcionados aprovados. A disponibilidade em produção exige publicação e confirmação remota de READY.

### 26/12/2026 — M13: visualizações dos lançamentos e calendário (em homologação)
- Grade de sete colunas com todos os dias do mês, navegação mensal, zoom explícito e agenda diária com todos os lançamentos; novo lançamento abre com vencimento selecionado. Cores semânticas automáticas por vencimento e pagamento, sem gravar atributos novos.
- Alternância Lista/Calendário/Gráficos; lista em cartões com saldo, valor previsto e status e gráfico de saldos a pagar × receber. Lista/calendário preservam filtros não temporais; seleção do mês é aplicada à lista e aos gráficos. Dados sem confirmação não são apresentados como zero nas novas visualizações.
- Menu empresarial agrupado em seis destinos; Calendário/Relatórios permanecem dentro de Lançamentos e Fornecedores em Cadastros. Sem alterações em dados, permissões, regras financeiras ou backend.
- Validação: testes de regressão com dados fictícios, grade e ações em Chromium 320/390/412/1440. Acesso real e publicação aguardam autorização/homologação.

### 26/12/2026 — M13: Visão geral, Cadastros e Relatórios (em homologação)
- Visão geral reúne Resumo, Lista e Calendário; Novo lançamento fica disponível nessas três visualizações, conforme permissão. Relatórios permanece destino próprio com cards, gráficos, comparativos e filtros, incluindo baixas discriminadas entre pagamentos e recebimentos.
- Cadastros exibe fornecedores, categorias, centros, empresas, bancos, recorrências e orçamento; abertura direta preserva a aba selecionada mesmo no primeiro carregamento. Sem alterações financeiras ou de permissões.
- Regressão direcionada: 97 testes passaram, incluindo abertura inicial retardada, navegação e visibilidade do botão. Publicação aguarda autorização.
- Chromium com CSS real do Master Local em 320/390/412/1440 reproduziu que o estilo global mantinha Novo lançamento visível apesar de hidden. Correção localizada preserva hidden em botão e abas. Cadastros, fornecedores, resumo, lista, calendário e relatórios passaram nas quatro larguras.

### 27/12/2026 — M13: homologação da edição de lançamento (em homologação)
- A edição convertia o ponto decimal como separador de milhares mesmo quando a criação aceitava ponto decimal: R$ 12.34 era enviado como 123400 centavos. Reprodução no controlador real com chamada de edição capturada; falha confirmada antes do ajuste.
- A edição reutiliza a conversão validada do formulário em centavos inteiros positivos e seguros; parcelamento usa a mesma validação. Sem alterações em backend, regras ou dados reais. Regressão com 12.34, 12,34, 1.234,56 e 0,01; 41/41 testes empresariais/premium passaram.
- A suíte legada da ponte empresarial (fora do fluxo oficial) ainda espera sua reativação, incompatível com a separação V27 aprovada; 8 falhas dessa suíte não serão corrigidas reativando a ponte. Homologação física e publicação da correção pendentes.

### 27/12/2026 — M13: planejamento na Visão geral (em homologação)
- Resumo começa no dia civil real (America/Sao_Paulo); Hoje, próximos sete dias (incluindo hoje), mês corrente ou período personalizado. Indicadores de contas a pagar/receber pelo vencimento e saldo em aberto, vencidas até ontem (ou no recorte personalizado), pagas pela última baixa não estornada e valor efetivo no recorte. Vencidos não ficam ocultos pelo padrão Hoje.
- Filtros combináveis por movimento, situação, datas, categoria, responsável, empresa, fornecedor, centro de custo e busca. Cards compactos acionam lista correspondente no próprio resumo; Lista e Calendário recebem filtros do resumo, calendário continua exibindo mês completo. Até dez compromissos no resumo com Exibir todos; sem carregar lançamentos futuros para Hoje.
- 42/42 testes empresariais/premium, incluindo virada de dia São Paulo, virada do ano, atrasadas parciais, estornos, filtros, navegação e isolamento de sessão. Chromium em 320/390/412/1440 com CSS real, dados fictícios, cliques de períodos, filtros e cards sem overflow/erro JS. Não alterados backend, permissões, dados reais ou outros módulos. Publicação e teste físico pendentes.

### 27/12/2026 — M13: gaveta de lançamento e recorrência por calendário (em homologação)
- Gaveta isolada do Controle Financeiro com cabeçalho centralizado no mobile, fechar identificado, hambúrguer oculto durante edição, rádio compacto, campos em uma coluna no celular e duas no desktop, dados principais/recorrência/detalhes opcionais separados. Botões Cancelar/Criar visíveis; teclado continua com viewport e rolagem já aprovados.
- Recorrência mensal permite selecionar dia 1–31, preserva âncora nominal embora o primeiro mês seja curto (31 → fevereiro 28/29 → março 31 → abril 30); semanal permite selecionar domingo a sábado, inicia no primeiro dia escolhido a partir da data inicial e respeita intervalo. Frequências diária, quinzena e anual mantidas. Por padrão da nova gaveta, conserva data escolhida; ajustes de dia útil disponíveis. Mostra primeiro vencimento e valida limites.
- Campos de recorrência aditivos, sem migração de registros antigos. Geração usa mesma transação/identidade nominal/auditoria; adicionada regressão integrada para persistência, retomada e repetição. 44/44 testes direcionados e Chromium 320/390/412/1440 (dados fictícios): campos, cabeçalho, mês curto e semana sem corte. Emulador integrado e publicação ainda pendentes.
- CI inicial identificou cinco fixtures de navegação que extraíam o controlador de carga até a antiga função summary, removida pelo novo resumo. Corrigido o delimitador do teste com verificação explícita e o reset de filtros do planejamento após revogação; 69/69 testes focados passaram, sem mudança de lógica de produção. Segurança do primeiro CI, incluindo recorrência persistida, passou; nova execução integrada necessária.

### 27/12/2026 — M13: Visão geral única, listas e calendário como visualizações (em homologação)
- Removidas as telas redundantes Resumo/Lista/Calendário; Visão geral mantém indicadores e um único conjunto de filtros e resultados. O botão Opções alterna Lista ou Calendário no mesmo local; Novo lançamento compacto na mesma linha, Relatórios/exportação permanecem separados e permissionados. Rotas antigas redirecionam para o modo equivalente sem duplicar tela.
- Calendário conserva grade, zoom, seleção diária e novo lançamento com data; usa o mesmo conjunto de contas do resumo (pagas na última baixa), indica quantas ficam fora do mês, e navegação mensal aplica o mês escolhido. Seleção de indicador retorna à lista específica. Sem novo download ou gravação ao trocar visualização.
- 1.272/1.272 testes gerais, verificação HTML/JS/Hosting e 69 focados passaram. Chromium 320/390/412/1440 com estilos do Master Local e dados fictícios confirmou opções, período, filtros e indicadores estáveis, novo lançamento visível só a quem pode editar, sem exceção JS. Nenhum backend, regra, saldo ou dado real modificado. Publicação e homologação física pendentes.

### 27/12/2026 — M13: consulta independente dos lançamentos e categoria no formulário (em homologação)
- Visão geral exclusivamente consultiva: indicadores, filtros compartilhados, Lista/Calendário/Gráficos e acesso aos relatórios. Detalhes e pagamentos somente leitura; sem criação/baixa/edição/estorno a partir da consulta. Lançamentos é a área de trabalho separada, com busca, situação, tipo, vencimentos e paginação, exibida somente a quem possui permissão operacional do financeiro.
- Categoria continua obrigatória. Novo cadastro de categoria dentro do formulário só para quem pode editar e configurar; reutiliza serviço auditado com chave estável de confirmação, seleciona categoria confirmada e preserva descrição, valores, responsável e recorrência digitados. Sem alteração de regras, permissões, contas existentes ou caixa operacional.
- 70/70 testes focados e 1.273/1.273 gerais; publicação e homologação física pendentes.

### 27/12/2026 — M13: Visão geral por prioridade (em homologação)
- Quatro indicadores únicos: Pago hoje (baixas efetivas não estornadas, inclusive parciais), Vence hoje, Próximos 7 dias (amanhã até D+7) e Vencido (saldo em aberto anterior a hoje). Sem duplicação premium. Critérios de conta filtram todos; datas alteram a exibição, preservando a referência diária dos indicadores.
- Toque em indicador abre gaveta no mobile e exibe resultados abaixo no desktop. Filtros completos em gaveta, Cards/Lista/Calendário no mesmo espaço, Relatórios separados, Novo lançamento abre o formulário na área de lançamentos. Sem mudanças em regras, dados reais ou saldos.
- Testes 70/70 focados e 1.273/1.273 gerais; Chromium 320/390/412/1440 com estilos do Master Local, conta fictícia R$25.200,00 sem corte e camada premium ativa. Publicação e homologação física pendentes.
- Segurança reforçada para edição/cancelamento e edição em massa futura constitui etapa distinta, sem implantação nesta revisão.

### 27/12/2026 — M13: refino da Visão geral e gaveta de filtros (em homologação)
- Fundo contínuo sem moldura externa; cards Pago hoje verde, Vence hoje laranja, Próximos 7 dias cinza e Vencido vermelho. Data civil acima dos indicadores, pesquisa direta normalizada por nome, data de vencimento/baixa e situação, combinada com filtros. Busca explícita no recorte padrão consulta todas as datas já carregadas; períodos escolhidos na gaveta restringem os resultados.
- Barra compacta com pesquisa, Filtros, Novo lançamento autorizado e um seletor de Cards/Lista/Calendário. Relatórios continuam no destino próprio. Gaveta com cabeçalho azul/laranja, título centralizado e fechar ×; atalhos de período, datas em pares, movimento com seleção de entradas/saídas, sem busca duplicada.
- Validação local: 70/70 regressões focadas e Chromium 320/390/412/1440 com dados fictícios, conferindo cores, moldura, pesquisa sem perder foco, visualizações, gaveta e filtro de movimento. Sem mudanças em regras, backend, permissões, valores ou dados reais. Publicação e homologação física pendentes.
- Detalhes da conta: nome no cabeçalho padrão, status semântico e vencimento, valores separados, informações em grade, histórico compacto e ações autorizadas; cancelamento lógico quando não houve baixa. Validação da consulta sem ações e da área de lançamentos com ações em quatro larguras.

### 27/12/2026 — M13: dupla conferência por senha e edição de contas futuras (em homologação)
- Edição, cancelamento e aprovação de mudança exigem nova autenticação Firebase por senha em instância temporária separada (sem substituir a sessão principal); servidor verifica UID, provedor, validade de 120 segundos, revogação e uso único. Sem armazenar/enviar senha à função. Repetição com mesma chave e conteúdo não duplica mudança; cancelamento lógico e aprovação anterior preservados.
- Edição em lote de até 120 ocorrências futuras já geradas, com prévia de descrição, observação, valor individual e deslocamento das datas. Identidade de recorrência/parcelamento e empresa conferidas no servidor; saldo pago, registros pagos/parciais/cancelados e datas anteriores protegidos. Alterações posteriores ao dia de criação seguem aprovação existente, com revalidação da prévia e transação única. Auditoria individual registra antes/depois e ator; pedido registra solicitante e aprovador. A regra de geração de ocorrências ainda não emitidas não é modificada neste lote.
- 88/88 testes focados, 1.274/1.274 gerais; 16/16 testes de Auth+Firestore emuladores e teste adicional 1/1 de aprovação atômica com divergência interveniente. Runner concluiu testes, CLI apresentou aviso de atualização no encerramento local. Chromium 320/390/412/1440, senha falsa não envia alteração, campos preservados, lote de duas futuras sem alterar parcialmente paga. Nenhum dado real ou permissão alterados; publicação condicionada à CI integrada e autorização.

### 27/12/2026 — M13: baixa com comprovante, lembretes e notificações (em homologação)
- Registro de baixa com título da conta, data efetiva padrão hoje, tipo de baixa explicado e retorno aos detalhes. A configuração existente Comprovante obrigatório na baixa é validada também no servidor, com o arquivo enviado e confirmado antes de movimentar saldo/receber aprovação retroativa. A evidência é imutável no Storage e vinculada à empresa, conta, operação e remetente; a baixa idempotente registra os metadados de forma atômica. Política opcional permite baixa sem comprovante. Nenhuma configuração de empresa foi alterada automaticamente.
- Definir lembrete dentro do formulário novo, com antecedência de 0 a 365 dias, hora cheia de Brasília e destinatário; criação de conta/parcelas/recorrências inclui lembrete na mesma gravação e auditoria. As ocorrências futuras geradas usam a regra da série. Lembretes de contas existentes continuam configuráveis no detalhe e avisos enviados não são rearmados. Alteração/cancelamento de vencimento reprograma/cancela avisos pendentes na mesma transação, preservando histórico.
- O agendamento existente continua horário (cron na hora cheia), sem aumento de frequência; notificações internas revalidam empresa, destinatário e permissão; destinatários sem acesso financeiro recebem aviso genérico. Envio idempotente preserva leitura existente. Sino com contador vermelho e áudio curto para nova notificação após interação com navegador, sem popup nem repetição na primeira carga.
- Testes locais de UI, regras de negócio e backend simulado; validação final integrada de Auth/Firestore/Storage e implantação remota ainda necessárias. Sem pagamentos, mudanças de saldo ou dados reais efetuados.
- Validação consolidada local: 1.279/1.279 testes gerais, sintaxe JS/HTML e Hosting aprovados; Chromium 320/390/412/1440 validou busca e gavetas, baixa, lembretes e formulário com antecedência/horário. Os emuladores não iniciaram neste computador por falha no download do Firestore; CI integrada requerida. Envio ao GitHub bloqueado por HTTP 403 de endereço de e-mail não verificado, sem merge/implantação.

### 27/12/2026 — M13: alinhamento da Visão geral e ações da conta (em homologação)
- O scanner de filtros compartilhado recriava a pesquisa nativa e inseria Buscar, separando filtros e ações em linhas desalinhadas. Barra marcada como consulta nativa, mantendo busca dinâmica, filtros próprios, visualização e atalho de cadastro no submódulo Lançamentos. Controles de 44 px na mesma linha.
- KPIs com gradiente suave e acento DS-01 por situação (verde/laranja/cinza/vermelho), valores em azul-marinho e ícones; removida a moldura redundante dos resultados, itens com faixa lateral semântica e valor destacado. Consulta, lista, cards e calendário preservados.
- Detalhe de uma conta existente na Visão geral oferece as mesmas ações autorizadas de Lançamentos, sem duplicar o cadastro. Acesso somente consulta continua sem ações de escrita. Não houve alteração de permissões, regras, cálculos, backend ou dados.
- Validação: 81/81 testes focados; Chromium 320/390/412/1440 com módulo real, scanner compartilhado, busca, filtros e detalhe de Master Local/consulta; dados fictícios e sem Firebase. Publicação e homologação física pendentes.

### 27/12/2026 — M13: desempenho da abertura e da baixa (em homologação)
- Visão geral prioriza as duas leituras integrais de contas e pagamentos confirmadas no servidor; não espera pelos 13 conjuntos anteriores. Catálogos, bancos, responsáveis e fila são antecipados depois da renderização, sem bloquear. Histórico, recorrências, orçamento e lembretes somente quando necessários. Somente a tela ativa é montada; gavetas esperam suas dependências, e respostas antigas são descartadas ao trocar empresa, sessão ou tela. A consulta não exibe totais truncados ou não confirmados.
- Formatação civil e classificação reaproveitam formatadores e estado local de cada renderização. Benchmark local sem rede, 3.000 contas fictícias, mesmos quatro totais e 10 linhas renderizadas: 1.031 ms na versão anterior versus 17 ms nesta execução. O limite de consulta integral de 3.000 documentos permanece como proteção; para volumes superiores, a evolução é consulta paginada e agregação consistente no servidor, ainda não implantada.
- Baixa confirma somente após resposta do backend, evita duplo envio, avisa imediatamente, e atualiza contas/pagamentos sem reler catálogos; caso falhe a atualização, informa baixa confirmada sem pedir duplicação. Leitura da conta, chave idempotente e política de comprovante em um único lote transacional no backend; mesmas validações, gravações e auditoria.
- QA: 102/102 testes focados, inclusive carregamento progressivo, isolamento, 3.000 contas, confirmação de baixa e lote transacional; Chromium 320/390/412/1440 com busca, filtros, detalhes e abertura do formulário de baixa; sem dados reais. Auditoria geral inicial identificou quatro dublês antigos do controlador de carga; adaptados ao novo contrato e revalidados nos testes focados. CI integrada e homologação física pendentes.

### 27/12/2026 — M06: formulário de cliente do vendedor no DS-01 (em homologação)
- Cadastro e edição com cabeçalho azul/laranja, voltar por ícone, sem moldura branca redundante ou menu sobreposto. Cinco abas com rótulos, ícones, seleção destacada e painéis preservados. Campos compactos, foco laranja, documento/telefone e checagem da empresa mantidos; seletor de foto/documentos no padrão visual com identificação do arquivo escolhido, sem alterar o fluxo de armazenamento.
- Mobile: título de ponta a ponta, campos legíveis, seleção PF/PJ e CPF/CNPJ lado a lado quando há espaço, teclado não é aberto automaticamente na entrada, abas/ações não ficam fixadas quando o teclado está aberto. Desktop: duas colunas e alinhamento DS-01.
- 89/89 testes focados, Chromium 320/390/412/1440 com entrada real do controlador em DOM fictício, navegação das cinco abas, preservação de campos, arquivos, bloqueio antes da consulta, foco e teclado simulado; sem dados reais. Publicação e teste físico pendentes.

### 27/12/2026 — M06: cadastro e consulta de clientes do vendedor (refino)
- Dados com seleção de CPF/CNPJ, máscara e limite por tipo, consulta automática do documento dentro da própria empresa e confirmação de identidade da sessão; duplicidade exige autorização do supervisor conferida no servidor. Campos complementares e ação de cadastro liberados após a consulta válida. Score fica fora do novo cadastro; referências, endereço e dados bancários preservados na edição.
- Documentos por categoria, foto/selfie em imagem, identidade/residência/outros em imagem ou PDF; limite de 8 MB por arquivo. Envio protegido no Storage somente após identidade confirmada do cliente; tentativas repetidas reconciliam arquivos sem duplicar cadastro. Persistência das autorizações e regras de isolamento mantidas. A consulta paraleliza leituras independentes.
- Tela de clientes com navegação Carteira/Leads, pesquisa, filtros e novo cadastro compactos. 96/96 regressões focadas e Chromium 320/390/412/1440, com documento duplicado, atraso de resposta, seleção de arquivos, navegação e teclado simulado. Dados fictícios, sem alteração de dados reais ou de permissões. Publicação e teste físico pendentes.

### 27/12/2026 — M12/M22: conferência do vendedor em formato de demonstrativo (em homologação)
- Composição visual única: caixa inicial + ingressos + recolhido − vendas novas − renovações − gastos − retiros; recolhimento do caixa permanece em retiros. Caixa atual é o saldo oficial do servidor; carteira final fica separada. Campos não confirmados aparecem como traço e igualdade só aparece quando todos os valores oficiais da composição conferem com o saldo. Ajustes/outros movimentos oficiais não são omitidos silenciosamente nem estimados.
- Visitas/baixas exibidas apenas na barra de progresso. Preservados valor físico contado, divergência, regras de impedimento, sessão e fechamento transacional.
- 90/90 testes de regressão focados; Chromium isolado 320/390/412/1440, snapshot fictício, confirmação com diferença de um centavo bloqueada e valor exato liberado, sem envio da transação. Sem alteração de saldo, dados reais, lógica de negócio ou permissões.
- Próximo aceite: validar o demonstrativo no aparelho após publicação autorizada. Não publicado nesta etapa.

### 27/12/2026 — M09: primeira cobrança de nova venda e renovação no caixa histórico (em homologação)
- Causa: o formulário do vendedor iniciava a primeira cobrança na data operacional do caixa (que pode ser anterior ao dia civil), em desacordo com a validação já existente. Agora inicia e limita à data civil atual de São Paulo; data futura é selecionável, e confirmação rejeita data vazia, inexistente ou anterior a hoje com mensagem específica, inclusive se o formulário permanece aberto na virada do dia.
- Data, identidade, saldo do caixa, backend transacional, juros, parcelas, idempotência e regra de renovação preservados. Nenhum dado real modificado.
- 159/159 testes focados (incluindo caixa histórico em 26/12 e data civil 27/12 às 22h18 BRT, data impossível e tentativa no dia seguinte). Próximo aceite: homologar a renovação no dispositivo após publicação autorizada.

- Lote integrado de cadastro, fechamento e renovação autorizado pelo proprietário: 1.288/1.288 testes gerais, HTML, JavaScript, Hosting e sintaxe Functions aprovados localmente. CI remota e implantação ainda pendentes.

### 27/12/2026 — M10/M11: gavetas de baixa e seleção de parcelas (em homologação)
- Gavetas de pagamento e não pagamento com cabeçalho DS-01, título centrado, fechamento discreto, ações lado a lado, nomes sem repetição, valor em destaque e corpo rolável adaptado ao teclado.
- Recebimento pré-preenche parcela em aberto, mantém valor livre e permite selecionar quantidade de parcelas confirmadas quando a composição em centavos coincide com o saldo da venda. Quitação integral usa saldo confirmado; desmarcar restaura valor/seleção; digitação libera seleção. Com dados incompletos, não estima quantidade. Durante correção de baixa do dia, valor editável substitui o já lançado, sem tratar como incremento; quitação respeita o limite do backend.
- Mantidos handlers de confirmação, alocação/validação oficial, operações idempotentes e regra de não pagamento sem lançamento monetário.
- 85/85 regressões focadas aprovadas, incluindo parcelas desiguais, parciais, última, soma exata, dados incompletos, divergência, edição e interatividade das opções. Chromium 320/390/412/1440 aprovado para ambas as gavetas e o seletor novo, inclusive viewport reduzido pelo teclado, valor parcial, seleção de duas parcelas, quitação, restauração de escolha, digitação livre, rejeição de excesso e confirmação com stub em centavos. Nenhuma gravação em produção. Próximo aceite: validar após publicação autorizada.
- Validação integrada local após compatibilizar o teste do viewport compartilhado com as duas novas gavetas: 1.291/1.291 testes, HTML/JS/Hosting e sintaxe Functions aprovados. Preservado o comportamento das gavetas de venda e financeiro.

### 27/12/2026 — M09: distinguir sessão de caixa da data civil das vendas
- Investigação somente leitura: a venda de R$ 400 em 27/12 às 22h12 estava vinculada ao caixa operacional anterior de 26/12. Fechamento confirmado às 22h17: R$ 358 + R$ 105 − R$ 400 = R$ 63, diferença zero. Caixa de 27/12 iniciou com R$ 63; a venda já foi descontada, sem divergência contábil. Não alterar nenhum registro nem deduzir duas vezes.
- Lista padrão do vendedor usa o ID exato da sessão de caixa, com filtro alternativo Hoje (data real), indicação explícita de outro caixa ou vínculo ausente e data civil separada. Fechamento exibe a data operacional. Não presume associação de vendas legadas sem caixa. Sem alterações no ledger, regras financeiras, segurança ou transações.
- Venda diária pré-preenche dia seguinte da jornada operacional, limitado à data civil atual de São Paulo para respeitar validação de data retroativa. A data continua editável; frequência diária permanece padrão. Testes focados: 79/79, incluindo venda civil de hoje no caixa anterior, filtro, data operacional, caixa fechado e virada de dia.
- Validação integrada local: 1.292/1.292 testes gerais, HTML/JS/Hosting/Functions aprovados; homologação física e implantação pendentes.

- Calendário da primeira cobrança: atributo mínimo e validação de confirmação usam a maior entre a data civil e a operacional; não é possível confirmar datas anteriores à jornada nem retroativas no calendário real.

### 27/12/2026 — Dashboard Master Local: indicadores por conferência oficial
- Causa comprovada: o gráfico e os subtotais classificavam lançamentos genéricos de tipo VENDA como venda nova, sem resolver o contrato de origem. O pretendido somava parcelas por data genérica e fontes da carteira, em vez de usar a previsão operacional das sessões. O ledger e o saldo dos fechamentos não precisavam ser modificados.
- Para cada dia selecionado, usar IDs de caixas já autorizados, sem duplicação por vendedor. Sessão fechada lê documento oficial de fechamento no servidor; sessão aberta usa a consulta transacional de conferência existente (somente leitura). Valida tenant, dono, ID, data, versão, centavos e conciliação dos subtotais. Exibe previsão e subtotais oficiais, compara recolhido e mostra progresso real (barra limitada a 100%); quando faltam dados, mostra aguardando/traço, sem inventar zero ou tipo de venda. Fallback do ledger resolve a origem e a empresa.
- Reaproveitamento por revisão do caixa e contexto autenticado, concorrência limitada a seis; descarta respostas de empresa/sessão/período antigos. Nenhuma alteração no ledger, fechamentos, regras ou dados reais.
- Testes com dois caixas fictícios reproduzem totais e subtotais, documento ausente, divergência, outro tenant, sessão antiga, confirmação de leitura e renderização dos KPIs. 33 regressões focadas e 1.292/1.292 testes gerais, sintaxe HTML/JS/Hosting/Functions aprovados. Implantação e homologação real pendentes.

### 27/12/2026 — M13: retirar atalho de novo lançamento da Visão geral
- Barra da Visão geral exibe somente pesquisa, filtros e visualização. O cadastro de novas contas/valores permanece no submódulo Lançamentos; ações de contas existentes e permissões preservadas. 53/53 testes focados e Chromium 320/390/412/1440 sem overflow. Nenhum dado real ou regra financeira alterados.

### 27/12/2026 — M13: cards expansíveis, lista tabular e exportação da Visão geral
- Conforme modelo aprovado, pesquisa/filtros/visualização no topo, sem atalho de novo lançamento. Cards horizontais em uma linha por indicador mobile, desktop em grade, expansão de um grupo por vez com contas clicáveis na gaveta existente. Busca e filtros mantêm resultados fora dos grupos; visualização Lista em tabela rolável, calendário preservado.
- Exportar PDF/Excel pelo menu Visualização, prévia explícita de período, filtros, recorte e quantidade completa antes de gerar. Reutiliza dados confirmados do servidor e auditoria existentes, revalida tenant/UID/sessão/filtros antes/depois da auditoria; nenhum envio externo. Permissão exportar isolada pode gravar apenas auditoria correspondente a nova exportação no mesmo batch; outras ações continuam negadas.
- 66/66 testes focados e Chromium 320/390/412/1440, PDF e XLSX reais com todas as contas filtradas, sem limite de página; troca de sessão e filtros bloqueada. Emuladores Firestore + Storage: 1/1 teste export-only, incluindo todas as negações de auditoria solta, vínculo errado e ações financeiras não permitidas; regressão completa Firestore + Storage (81/81) e verificação integrada local (1.293/1.293) aprovadas. CI remota obrigatória antes publicação. Nenhum dado real alterado.

### 28/12/2026 — M22: padrão DS-01 Executivo 01 e abas (em homologação)
- Modelo Executivo 01 implantado via CSS comum aos oito painéis; KPIs com valor dominante e detalhe alinhado, cards de registro com tipografia e contornos compatíveis, status e ações preservados. Sem alterações a serviços, permissões, dados, IDs, regras, filtros, gráficos ou accordion financeiro.
- Abas reconhecidas em navegação, formulários e gavetas: ativa fundo #FFF1E0/ink #13263E/faixa inferior #FF8A00; inativas cinza-azulado sem sombra. Estados e ícones preservados, sem afetar botões de ação nem status do Financeiro; transições desativadas com preferência de movimento reduzido.
- Validação após reconstrução e proteção remota do lote: npm run verify 1.294/1.294, HTML/JS/Hosting/Functions aprovados. Chromium isolado 36/36 combinações (8 painéis + vendedor unificado × 320/390/412/1440), com dados fictícios, incluindo 11 grupos de abas/formulários/gavetas, paleta exata, faixa inferior, ícones, hidden/disabled, tabindex, preferência de movimento reduzido, valor à direita, cards em coluna mobile, borda de status e estado financeiro de seleção/accordion. Não são testes autenticados completos nem homologação física. Sem publicação.

- CI visual DS-01.6: o artefato da execução 52212856919 registrou todas as 256 verificações de abas com as novas cores aprovadas, mas comparava o contrato DS-01.2 (marinho/transparente). Atualizada somente a expectativa visual de abas e adicionada conferência do indicador laranja e ausência de sombra inativa; demais verificações permanecem. Reexecução Chromium do mesmo script: 32/32 combinações, sem falhas.

### 27/12/2026 — Cobranças: renderização após baixa confirmada (em homologação)
- A carteira é recalculada a partir dos registros confirmados, inclusive indicadores, contagens, filtros e ordenação. A lista reaproveita somente elementos de conteúdo integral idêntico na mesma sessão/empresa/vendedor/caixa; o cartão alterado pela fila é invalidado e recomposto. Não altera transação, ledger, regras ou latência do Firebase.
- Chromium isolado (dados fictícios, 12 baixas: seis pagamentos de R$30 e seis não pagamentos): 100 cartões/390px, mediana local de renderização 19,05→5,40ms (revisão final: 37,60→5,20ms); 300 cartões/1440px, 62,60→13,75ms (revisão final: 58,50→13,80ms). Cartões recriados por baixa: 100/300→1, foco preservado, R$180 e 12 visitas em ambas versões. Regressão focada 182/182. Filtro pago, retorno de baixa pendente e troca de sessão conferidos. Teste físico em produção após publicação autorizada permanece pendente.

### 28/12/2026 — Dashboard Master Local: estoque de carteira por jornada (em homologação)
- Removido o fallback de vendas/clientes em cache parcial que exibia zero e ignorava o saldo final dos caixas. A carteira usa carteiraFinalCentavos da última conferência de cada vendedor no recorte, com fechamento oficial para histórico (data operacional, inclusive confirmação civil após meia-noite) e sessão aberta conferida ou última fechada para hoje. Sem soma de estoques diários, sem data futura, sem deduplicação por equipe; sessão ambígua/incompleta ou sem histórico exibe pendência, zero oficial permanece zero.
- A consulta reaproveita as conferências dos demais KPIs, buscando somente sessões adicionais; movimentos permanecem somados no intervalo próprio. Card, tendência, gráfico e comparativo usam a mesma fonte confirmada e a sessão/tenant/equipe do acesso, sem reutilizar confirmação de outra sessão. Fixture fictícia reproduz carteira R$ 7.388, caixa R$ 52, recolhido R$ 1.090, pretendido R$ 270 e vendas R$ 1.200 (testes não consultam produção); atualização de sessão aberta, consulta de ontem/intervalo, fechamento civil posterior, ausência e zero, aliases/equipes e troca de acesso conferidos. Não alterou saldo nem registros reais.
- Regressão focada de KPIs, caixas, ledger e DS01: 138/138. Chromium isolado 390/1440 com controlador e clique no card/gaveta: carteira, caixa, recolhido, pretendido, recorte, sessão e ausência de histórico conferidos. Homologação física e CI após integração permanecem pendentes.

### 28/12/2026 — Controle Financeiro: calendário e lançamento pelo dia (em homologação)
- Calendário preserva busca, filtros, data real, legenda, navegação/zoom e eventos; remove título/contagem redundantes, subtítulo e instrução extensa, compacta a navegação em uma linha e usa a largura disponível no mobile.
- Gaveta do dia, inclusive vazio, oferece Novo lançamento só para perfil com permissão de editar; reutiliza formulário existente com vencimento pré-preenchido, sem alterar fluxo de gravação, validações, regras ou dados reais.
- 54/54 testes focados; Chromium isolado em 320/390/412/1440 com dados fictícios: navegação mensal, zoom, dia com conta e vazio, data pré-preenchida e perfil somente leitura, sem rolagem horizontal da página. Homologação física e publicação aguardam autorização.

### 28/12/2026 — Controle Financeiro: cabeçalho da gaveta do dia (em homologação)
- Gaveta de compromissos passa a usar o cabeçalho já aprovado, título/data centralizados, botão × funcional, sem sobreposição do menu. Fechar restaura foco na data e cancela abertura assíncrona pendente. Estado vazio compacto; lançamento pelo dia e acesso de consulta preservados.
- 54 testes focados e Chromium isolado com construtor real de gaveta Master Local em 320/390/412/1440: geometria central, menu oculto, fechamento e retorno ao calendário, novo lançamento e ausência de overflow. Dados fictícios, sem mudança de regras ou publicação.

- Variante de cabeçalho secundário aprovada pelo proprietário: âmbar #FFF1E0, texto marinho #13263E, detalhe #FF8A00. DS-01 cobre gavetas reconhecidas e filtros dos oito painéis; sobrescritas locais do Financeiro usam os mesmos tokens. Cabeçalho principal permanece marinho, sem alterações em ações, geometria ou dados. Contrato visual Chromium 32/32 (8 perfis × 4 larguras) e gaveta real em 4 larguras; regressão focada 63/63.

### 28/12/2026 — M13: data, minutos e múltiplos destinatários (em homologação)
- Novo lançamento aceita data explícita, convertida em antecedência civil de 0–365 dias (mantida para parcelas/recorrência), e hora HH:mm de Brasília. Configuração de lançamento existente permite data adicional, minutos e escolha múltipla de funcionários ativos. Cada combinação tem registro próprio; IDs legados e avisos enviados são preservados, reenvio idempotente, destinatários revalidados no servidor e aviso genérico sem acesso financeiro.
- Frequência de 5 minutos autorizada pelo proprietário: 24→288 invocações/dia (12× frequência); selecione HH:mm livre, com atraso esperado de até cerca de 5 minutos mais processamento. A consulta status/data existente pode reler pendentes antes do horário, até 1.000 registros/run; custo depende da quantidade e duração, não mensurado em produção. Nenhum job foi ativado. Lotes grandes respeitam limites de escrita atômica; não altera caixa, saldo ou dados reais.

### 28/12/2026 — Vendas Master Local: recorte diário e seleção compacta de equipes (em homologação)
- Data inicial/final iniciam na data civil de São Paulo; limpar filtros restaura hoje, mudança de perfil/sessão reinicia o padrão, consulta histórica segue disponível sob demanda. A busca padrão usa igualdade tenant + dataVenda canônica do dia no servidor (índice aditivo), reduzindo leitura de histórico; datas históricas/sem datas mantêm o fluxo legado e filtros completos. Não altera dados de venda ou permissões.
- Gaveta de equipes usa multisseletor recolhível com resumo (todas, nome ou quantidade), checkboxes e lista rolável, preservando seleção/aplicar/limpar; só a busca de vendas Master Local é alterada.
- 52/52 testes focados; Chromium isolado 320/390/412/1440, 24 equipes fictícias, seleção múltipla, reabertura/reset, duas vendas do dia e histórico excluído da query padrão. Índice remoto e homologação física após autorização de publicação.

### 28/12/2026 — Gestão de Equipes: comparabilidade e layout Executivo (em homologação)
- Cards mais compactos, indicadores detalhados e método recolhido; filtros e ranking existentes preservados. Comparação e tendência apenas em jornadas encerradas e com valores confirmados. Sem posição em dias correntes, sem caixa ou fechamento não comprovado; exibe valores confirmados disponíveis sem inferir produtividade. Recomendações específicas sobre os indicadores e cobertura de caixas, sem qualificar a equipe por um único dia.
- API de consulta acrescenta apenas quantidade de caixas fechados, calculada nas mesmas sessões autorizadas; não altera ledger, permissões, valores ou documentos. 15 testes focados e Chromium 320/390/412/1440 com 3 equipes fictícias e entrada real por IntegroGestaoEquipes.load, incluindo dia parcial, ranking, detalhes, troca de indicador, estado sem caixa e sem overflow. Publicação e teste físico pendentes.

### 28/12/2026 — M08 Clientes / Consultar: Executivo 01 (homologação)
- Master Local: indicadores compactos, valor monetário em linha única, três contadores e saldo integral no mobile. Consulta com busca, filtros, buscar e exportar alinhados, ações de toque 44px; nome sem chip, faixa lateral por status, dados e perfil/saldo existentes preservados.
- Criar cliente removido de Consultar e disponibilizado apenas na navegação Leads e Captação, com proteção de perfil/contexto e retorno à origem. Preserva o cadastro completo existente, incluindo validação de duplicidade, e ação separada Novo lead; demais perfis, venda e segurança não alterados.
- 69 testes direcionados aprovados e Chromium 320/390/412/1440 com funções reais de montagem/render e dados fictícios: R$ 7.388,00 sem quebra, sem transbordamento horizontal, ações acionadas. Permissões e rotas simuladas; sem dados reais, não publicado. Próximo passo: homologação física após autorização.

### 28/12/2026 — Notificações: índice, reconexão e confirmação (em homologação)
- A consulta oficial (empresa + destinatário Auth UID + criadoEm DESC) usada pela lista e pelo listener não possuía índice composto no manifesto. Declarado índice aditivo, sem afrouxar filtros/Rules; pipeline deve aguardar READY antes de publicar. Emulador não exige índices compostos, por isso há teste contratual do manifesto e teste de Rules com a consulta real.
- Erro terminal do listener libera nova assinatura ao atualizar; preserva a última fotografia confirmada, informa falha e não apresenta 0 como confirmado se nenhuma leitura válida. Ignora cache/escritas pendentes, mantém escopo UID/empresa e som já integrado só após interação, no lote novo confirmado, sem replay ou popup; silenciamento respeitado.
- Scheduler financeiro continua */5, sem alteração de frequência ou registros reais. Verificação da entrega real depende da publicação e teste físico/logs; nenhum acesso a produção nesta tarefa.

### 28/12/2026 — DS-01: cabeçalhos de gavetas em laranja intenso (em homologação)
- Substituído fundo pastel por degradê #C04F00 → #A23A00 com faixa diagonal marinho #11233D → #071428 no canto direito, invertendo a identidade do cabeçalho principal; títulos e subtítulos brancos, botão fechar #8F3000 e contorno de foco branco, preservando geometria/ações. Contraste WCAG AA de texto normal: 4,82:1 no extremo mais claro, 6,68:1 no mais escuro e 8,11:1 no botão. A barra principal marinho e as abas mantêm sua paleta.
- Contrato Chromium 32/32 (oito painéis × 320/390/412/1440), sete classes de cabeçalhos, inclusive filtros e gavetas de pagamento/correção do vendedor; fluxo real do módulo Financeiro exercitado nos quatro tamanhos com fixtures fictícias, detalhe e filtros. Sem Firebase, dados ou permissão alterados; inspeção física e publicação pendentes.
- Ampliação transversal: cabeçalhos adicionais da central de notificações, movimentações, gavetas operacionais e quatro perfis dedicados mobile; primários explícitos em laranja mais vivo e texto marinho, inclusive botão legado de exportação. Sem promover ações destrutivas, secundários ou estados desabilitados/consulta. Contrato nos oito perfis, quatro resoluções, cabeçalhos reais isolados dos quatro perfis e central #249 com serviços fictícios, foco e fechamento. A barra principal dos demais perfis mantém paleta original; não é homologação autenticada de cada tela.

### 28/12/2026 — Lembretes: correção de rota para destinatário autorizado
- Teste encadeado da criação de conta e processamento no próximo tick confirmou erro de referência no payload com acesso financeiro: variável local `entityId` era referida como `entidadeId`. Corrigido para mapear a propriedade da rota ao ID já validado. Sem alteração de frequência, escopo, idempotência ou dados.
- Teste local em memória com duas pessoas (financeiro com acesso e vendedor sem acesso), 18/01/2027 14:27 BRT: 0 às 14:25, 2 às 14:30, 0 no retry; rota para conta correta, aviso genérico sem detalhes ou rota. Emulador integrado adicional não executado por bloqueio de rede; sem dados reais.

### 28/12/2026 — Desempenho transversal: primeira etapa mensurada (homologação)
- Dashboard Master Local: consultas independentes em lotes de até quatro (8 fontes em 2 ondas, antes 8); reaproveitamento do bootstrap, confirmação real dos caixas e escopo UID/tenant preservados. Fixture comparativa com latências artificiais iguais (30ms/leitura e 10ms/confirmar, 3 execuções): base 252/252/252ms, candidato 71/74/70ms. Não representa latência real em produção.
- Navegação: eventos concorrentes para mesmo módulo compartilham carga; atualização forçada continua nova consulta. Refresh do Dashboard usa um único bootstrap em vez de dois; listas Clientes/Conciliação montadas quando ativas, resumo permanece. Caixas não dispara o controlador nativo duas vezes. Chat: clique + evento não repetem lista de contatos; resposta atrasada não abre presença após sair e a próxima abertura consulta novamente.
- Inventário verificado: runtime já deduplica leituras/listeners exatos, invalida após alterações e isola sessão; Master Local e perfis (vendedor, supervisor, gerente, financeiro, administrativo, auditor, captador) já paralelizam dependências. Caixa usa saldo essencial no bootstrap e estrutura sob demanda. Cobranças/baixas e vendas preservam transações/idempotência, confirmação e vínculos; cadastro da venda usa ficha individual após confirmação. Recuperação já pagina casos/candidatos/recebimentos por cursor e geração. Financeiro operacional já compartilha ledger e consulta fontes paralelas; Controle Financeiro carrega contas/baixas essenciais antes dos auxiliares e relatórios sob demanda. Master Global usa fonte administrativa única sem inferir indicadores. Chat já tem um resumo persistente e encerrar mensagens/presença.
- Oportunidades a medir no piloto: chamadas concorrentes do Financeiro operacional por rotas externas, custos reais por consulta/índice, memória e itens renderizados em bases grandes, divisão da carga de perfis, rede e FPS physical/mobile/desktop. Não remover confirmação de caixa/recebimento, histórico, filtros de tenant, callable de autorização, nem persistir ou alongar cache financeiro para simular velocidade. Nenhum backend, Rules, CSS, saldo ou gravação em produção alterados.
- 286 regressões direcionadas (incluindo baixa, venda/cadastro, caixa, recuperação, financeiro, Master Global, sessão, runtime e chat) aprovadas; 91 scripts inline validados. Ambiente de testes com fixtures, não homologação Android/iOS físicos. Próximo passo: publicar após autorização e medir indicadores de desempenho reais no piloto.

### 28/12/2026 — DS-01.8 auditoria transversal (homologação técnica)
- Inventário de 64 destinos em oito shells, 256 combinações de inspeção estática (246 renderizáveis) e mapa de subfluxos/perfis em docs/AUDITORIA_VISUAL_DS01_20261228.md. Sem autenticar em produção nem tratar marcação estática como execução real.
- Ajustados cabeçalhos e formulários legados do Supervisor, CTA Criar cliente/Criar lead (contraste, seleção e disabled preservados, ação sempre alcançável no mobile) e posicionamento legado de Nova venda. Testes de entrada real do Supervisor e markup dos dois CTAs em 320/390/412/1440, regressões do contrato comum. Sem alteração de dados ou permissões.
- Complemento: revalidada Gestão de Equipes na integração; Recuperação abriu detalhes por entrada real com dados fictícios, comprovando cabeçalho legado sem a paleta. Corrigido modal/editor e testado abrir/fechar em quatro larguras; Conciliação legada continua fora do menu.

### 28/12/2026 — M12 Caixas: confirmação de abertura em lote e pré-consulta
- A rota real Ações → Abrir caixas selecionados exibe imediatamente diálogo Íntegro com Não/Sim, consulta somente leitura e resumo por equipe/vendedor/data; Não/Esc cancela, Sim só habilita após elegibilidade confirmada. Justificativa retroativa permanece obrigatória no mesmo diálogo. Após Sim, progresso existente e bloqueio de dupla execução; cada caixa só entra na confirmação após leitura oficial, com tenant, equipe, vendedor e data operacional conferidos. Escritas transacionais continuam sequenciais; sem alteração de backend/Rules, auditoria ou saldos.
- Pré-consultas de equipes distintas agora são concorrentes em lotes de até 4 e cancelamento interrompe os lotes seguintes. Teste de seis equipes confirmou concorrência máxima 4, escritas 1, troca de sessão bloqueada e retry sem documentos duplicados; 128 testes focados. Chromium 320/390/412/1440 com 4 equipes fictícias: 0 gravações em Não, 4 após Sim e releitura; 0 diálogos nativos; clique→plano 191–218 ms com quatro consultas simuladas de 120 ms (espera serial teórica de pelo menos 480 ms). Não é medida de rede/produção; homologação física pendente.

### 28/12/2026 — DS-01.9: paleta dourada e refino da Central de Notificações
- Em substituição à paleta laranja queimada de DS-01 anterior, cabeçalhos de gavetas em âmbar #FFBF3C → #FFAA24, diagonal azul preservada, título #13263E (9,29:1/8,02:1) e controles marinho/branco (15,28:1). Mantém barra principal, abas, status, ações e geometria funcional; Financeiro consome token de tinta do botão fechar.
- Central de Notificações: ícones visuais de 32px em alvos 44px, contador sem quebrar nas abas, campos/seleção mais compactos, cards Executivo com faixa semântica não lida. Estilos para Esvaziar lixeira e confirmação destrutiva de outro lote, sem JS nem regras de remoção alterados neste patch.
- Contrato visual 32/32, legados 16/16, Financeiro real com dados fictícios 4/4, central real com mocks de serviço 4/4, sem dados reais; funcionamento efetivo de esvaziamento é validado no lote de lógica correspondente.

### 28/12/2026 — Notificações: Esvaziar lixeira
- Na aba Lixeira, ação independente de seleção/filtro (inclusive itens fora dos 100 recentes). Confirmação própria Não/Sim avisa irreversibilidade. Paginação por ID/tenant/Auth UID, servidor, transações de até 10 com revalidação de item já excluído; marcadores de descarte, timestamp e ator autenticado preservam histórico/chave idempotente até o expurgo previsto. Ativos, avisos de plataforma e chat, outros destinatários/empresas e Master Global não são incluídos. Sem delete pelo cliente, sem restaurar marcado ou modificar marcador. Legados já excluídos são normalizados para excluida=true e timestamp somente se ausente; nenhuma mudança no job de retenção anterior de 30 dias, na frequência ou em notificações agendadas. Não se promete exclusão física imediata.
- Regressões 87/87 e Chromium 320/390/412/1440 com 125 notificações fictícias, filtro sem resultados, cancelamento, falha parcial e retry; nenhuma duplicação ou alteração de 4 documentos protegidos. Teste de Rules adicional integrado ao CI; execução em emulador local adicional não realizada devido a bloqueio anterior do Firebase CLI pelo sandbox. Nenhum dado real acessado ou descartado.
- Gate CI: avaliação do ramo normal de edição legada atingiu o limite de 1.000 expressões. A regra agora separa o descarte por um guard de marcador, testa primeiro o ramo de edição própria, consulta IDs legados uma vez e elimina a duplicação da condição de imutabilidade já garantida pela lista fechada de campos. Mesmas verificações de atividade/sessão, tenant, UID/aliases, timestamp e marcador; nenhum afrouxamento. Teste de integração nomeia cada etapa e inclui o lote transacional real de 10 avisos. Publicação depende do novo CI.

### 28/12/2026 — Clientes Master Local: identidade e foto após edição
- Diagnóstico: o Dashboard compartilha e sobrescreve o cache global dos clientes; a edição zerava esse cache e relia a lista/histórico antes de abrir a ficha. O campo id armazenado também podia sobrepor o ID autoritativo do snapshot e ser copiado ao espelho.
- A consulta mantém identidade da ficha visível em escopo tenant + Auth UID + usuário, rejeita resultado obsoleto após gravação e mantém o card acessível se o Dashboard atualizar seu próprio cache. Foto/arquivos são capturados antes do upload, alterações do formulário são comparadas à versão exibida, e o serviço só grava mudanças solicitadas, com auditoria atômica. A edição confirma vínculo recíproco e tenant do espelho legado; não recria registro ausente, não troca UID/ID e não reescreve campos financeiros.
- A ficha é atualizada após confirmação do batch, sem nova leitura integral de vendas/consulta; conclusão atrasada não substitui outra ficha aberta ou sessão diferente. Não se trata de migração/correção de documentos reais.
- Regressões: testes de clientes operacionais e fechamento; fixture Chromium usando formulário e serviço reais, armazenamento/Firestore fictícios isolados, nas larguras 320/390/412/1440. A homologação física e da rede real segue pendente.
- Ampliação solicitada: alteração de nome/apelido/CPF/telefones e referências/CEP/endereço/observação, anexo de documento e reabertura; dados bancários existentes permanecem intactos (não há campo bancário nesta ficha). Corrigido índice de telefone removido para não permanecer ligado após a substituição. Duplicidade de CPF/telefone bloqueada sem gravação. Fixture exercita falha de confirmação, nova tentativa e preservação de documentação anterior.
- Evidência: 38/38 focados e Chromium 4/4; verify pré-ampliação 1309/1311, duas expectativas estáticas de Rules da base #256 de notificações, fora do patch. Verificar novamente após integração.

### 28/12/2026 — M08 Clientes / Consultar: hoje civil e rolagem (homologação)
- O período já significava cadastro. Master Local inicia e limpa para Hoje, conforme data civil de São Paulo, inclusive se virar o dia com o atalho ativo. Datas manuais e Todos os períodos continuam escolhas explícitas. A consulta por datas usa exclusivamente o campo canônico `criadoEm` (Timestamp, já gravado pelos cadastros atuais); registros sem data canônica ficam disponíveis em Todos os períodos, com aviso na interface. Nenhuma migração de dados.
- Consulta oficial no servidor com empresa e limites de data inclusivo/exclusivo, paginação por cursor de 100 registros e índices compostos aditivos nas duas coleções. Nenhuma leitura da carteira inteira de clientes ao entrar na rota por período; cruzamento do histórico de vendas existente permanece quando há clientes encontrados, sem alterar saldo, recebimentos ou filtros. Espelhos legados são conferidos por vínculo/documento quando necessário. Sem retorno vazio falso em erro, sessão/geração/período conferidos.
- Lista renderiza inicialmente 20, acrescenta lotes preservando os cards anteriores, informa exibidos/total e mantém rolagem única da área principal. 89 testes direcionados e 91 scripts inline aprovados. Chromium 320/390/412/1440 px com 58 clientes fictícios: lotes 20+20+18, último card visível e clicável, sem transbordamento horizontal. Sem acesso a cliente real ou aparelho físico; não comprovada a causa específica da trava relatada. Próximo passo: publicação do lote autorizado e teste em Android físico.
- Integração com edição de cadastro: fotografia de consulta por sessão/revisão mantém os registros confirmados e suas ações; o resultado do dia não substitui a carteira global do Dashboard. Atrasos anteriores a uma edição confirmada não substituem a ficha atual.

### 28/12/2026 — UX transversal: busca principal única e filtros compactos
- Ocorrência comprovada no adaptador compartilhado: em consultas com barra principal gerada, o mesmo campo era clonado dentro da gaveta (Cobranças/Vendas vendedor, Vendas Master Local, auditoria, módulos unificados). Agora o termo fica somente na barra; a aplicação mantém o rascunho do termo e combina os demais critérios originais. CPF/CNPJ, telefone, vendedor, equipe, período, status e outros critérios específicos continuam disponíveis.
- A busca permanece dinâmica no vendedor; a busca com botão continua nos módulos que já usavam consulta explícita. Limpar filtros preserva o termo e o padrão de data do módulo quando definido; em Vendas Master Local mantém hoje. Demais datas não são ampliadas sem critério. Fechar/Escape não aplica e devolve foco ao gatilho. Filtro independente em gaveta/consulta nativa não é interceptado. Barras genéricas compartilhadas ficam em uma linha no mobile, ícones com nomes acessíveis e alvo 44px; no desktop permanecem ícone e texto. Não foram removidos formulários, menus, permissões, filtros ou dados.
- Auditoria por fonte abrangeu os sete shells, componentes compartilhados e rotas com busca específica. Fixture Chromium utilizou marcação real e adaptador real, callbacks fictícios: Vendas Master Local, Cobranças/Vendas vendedor, Auditor/Auditoria unificada, Captador unificado e Financeiro unificado × 320/390/412/1440 (28/28), 76 regressões focadas. Financeiro Visão geral, Caixas, Clientes/Leads nativos e Gestão de Equipes possuem controles próprios e são preservados. Nenhuma alegação de homologação integral autenticada ou física; análises de formulários completos, posição de ações por tarefa e testes de acessibilidade ampliados permanecem etapas futuras independentes.

- Homologação Clientes / Consultar mobile (28/12): reprodução com 58 registros fictícios detectou altura global de tabela de 68dvh no wrapper real, deixando o rodapé sobrepor os cards. O wrapper da consulta Master Local agora acompanha a altura integral da lista, sem rolagem aninhada; CSS versionada para evitar reaproveitamento anterior. Paginação em blocos preservada; sem dados reais. Aceite físico iOS pendente.

### 28/12/2026 — DS-01: títulos centralizados e menu de fundo nas gavetas
- Reprodução em ficha de cliente Master Local: cabeçalho usando flex alinhado à esquerda, X reduzido e menu global fixo sobreposto no mobile. Cabeçalhos simples com título/subtítulo e ação de fechar usam colunas simétricas, título inteiro com quebra, zona lateral de 72px sem texto sobre a diagonal azul, subtítulo compacto e X de 44px (mesmos handlers). Estados reais de abertura ocultam somente gatilho do menu de fundo, restauração automática ao fechar; nenhuma alteração nos campos/área de formulário ou permissão.
- Cobertura por família: drawer Master Global/Local, Auditor, Captador, Financeiro legado/empresarial, Importação, vendedor modal/filtros/movimentações, filtros compartilhados, supervisão, recuperação e central de notificações (mantém atualizar + fechar). Rótulos de fechar existentes normalizados sem trocar callbacks; paleta dourada/diagonal e barra principal mantidas. A central conserva grade própria de duas ações; formulários complexos e dialogs não pertencentes às famílias explicitamente identificadas não receberam regra genérica.
- Chromium com fixtures fictícias e funções/template reais: 4/4 ficha (nome longo, foto existente, scroll, campo ativo em viewport reduzida e salvar alcançável, X restaura o menu), 48/48 outras famílias, 28/28 filtros compartilhados, 16/16 legado (supervisor/recuperação/CTAs), 32/32 contrato DS-01 nos oito shells; larguras 320/390/412/1440. Redução de viewport e foco simulam teclado, não substituem homologação física iOS/Android. Não houve dados reais ou publicação.

### 28/12/2026 — Governança visual DS-01, regressão antes da publicação
- O CI visual de PR verificava apenas a fixture de tokens; agora o contrato único agrega 10 suítes/148 combinações nas quatro larguras e é acionado também quando JS gera a interface. Garante regressão de busca duplicada, cabeçalho/menu, edição de foto/dados, rolagem de 58 clientes, cards/valores/cores, formulários e Visão geral. Artefatos e logs por suíte; qualquer falha/timeout/ausência de evidência reprova. Nenhum serviço de produção, alteração de regra financeira ou modificação do pipeline de deploy. Atualizada a matriz de componentização no contrato DS-01.
- Duas fixtures antigas estavam divergentes das aprovações posteriores (aba navy vs creme; layout lista antigo vs cards prioritários). O teste agora reproduz a navegação aprovada, mantém a validação de controles, valores, acessibilidade e permissões. Nenhum novo defeito de produção comprovado na amostra; não foram criadas regras CSS arbitrárias. Homologação autenticada integral e teste físico permanecem pendentes.

- Homologação Clientes / Consultar (28/12, iOS): corrigida dependência do formato de apresentação en-CA do navegador; data civil SP construída por Intl.formatToParts e consulta sem data válida falha fechada, sem leitura ampla. Fixture simulou apresentação MM/DD/YYYY e passagem de dia UTC. Sem evidência de erro real/aceite iOS; Rules e índices preservados.

- Consulta Clientes / índice indisponível (28/12): diagnóstico por etapa estática (cadastro canônico, legado, vínculo legado/documento); a UI identifica o índice necessário sem mostrar URL extensa nem dados, e o erro SDK integral fica no console local. Manifesto já possui os 4 índices compostos usados pela consulta e sem fieldOverrides. Não se adicionam índices duplicados nem muda escopo; conferir índice efetivo no projeto e erro de etapa. Sem afirmar correção de provisionamento até confirmação.

- Gate aditivo de release passa a exigir os quatro índices da consulta de clientes em toda publicação: vínculos por ID/documento e cadastro por data nas duas coleções. O índice documentoNormalizado já estava no manifesto, mas não na lista fixa do script e não foi confirmado no log da publicação anterior. Sem exclusão de índices, mudança de Rules ou dados; aguardar READY do Firebase antes de Hosting.

- Consulta Clientes / índice legado (28/12): relatório iOS identificou especificamente clientes · período de cadastro apesar de gate READY. Corrigida verificação de assinatura do índice para incluir a direção final __name__ implícita ou explícita; a API remota será comparada integralmente e registrará seus metadados de índice sem dados pessoais. A consulta continua obrigatoriamente tenant + data civil SP no servidor, sem consulta ampla alternativa. Causa exata no índice remoto depende da confirmação do log da próxima validação; nenhuma alteração de Rules, dados ou manifesto duplicado.

- Além de metadados READY, a publicação confirma avaliação de consulta por intervalo em ambas as coleções no Firestore real usando exclusivamente um identificador sintético aleatório, limite 1 e leitura REST sem dados reais. Se a consulta não for aceita, a publicação falha antes de Hosting. Não há fallback amplo.

- Clientes / Consultar (28/12): Master Local abre filtros de cadastro com data civil atual, mas não executa consulta automática ao entrar ou limpar; somente Consultar/Enter/Aplicar, ou atualização após operação explícita. Indicadores sem contagem antes de consulta, sessão diferente limpa fotografia. Falha de índice permite copiar somente token técnico create_composite sem parâmetros ou URL; sem fallback amplo. Gate anterior valida índices no Firestore antes Hosting.

- Causa comprovada do bloqueio de Clientes no Firebase (28/12): a listagem REST de índices retornou recursos de múltiplos collection groups; o gate anterior reconheceu uma assinatura tenant+criadoEm idêntica da coleção errada como índice READY de clientes. Filtra agora cada recurso pelo caminho exato projeto, database e collection group; confirma/cria somente índices declarados e registra nome do recurso READY. Mantém prova sintética da consulta efetiva antes Hosting. Sem fallback amplo, sem alteração de dados e Rules; aguardando publicação com índice real de clientes confirmado.

### 28/12/2026 — Consulta de Vendas gerenciais por período
- Master Local, Gerente e Supervisor iniciam consulta e Limpar filtros com ambas as datas no dia civil de São Paulo; campos esvaziados não ampliam a consulta e uma data isolada delimita o mesmo dia. A listagem padrão aplica `dataVenda` no servidor (índice tenant + dataVenda existente); histórico exige período explicitamente selecionado e mantém a compatibilidade legada. Escopo tenant/equipe, validação do caixa e fluxos de cancelamento permanecem intactos. Minha Carteira do vendedor, Cobranças, Financeiro Lançamentos e relatórios históricos não recebem restrição imprópria.
- Verificação focada da consulta: 12/12 e sintaxe JS; regressão de integração do callable existente `decidirVendaComSaldoV27` preparada para o CI obrigatório. Necessária publicação das Functions e Hosting; CI/provisionamento ainda pendentes. Nenhuma alteração de dados reais.

- Clientes / filtros (28/12): removido subtítulo solicitado e evitada triplicação dos atalhos de período. O enhancer global de datas reconhece a região nativa, inclusive após movê-la para a gaveta; mantém exclusivamente Período de cadastro com Hoje/Ontem/7 dias/Este mês/Todos e datas inicial/final logo abaixo. Sem mudanças de consulta, regras ou dados; alterações de layout em lote sem publicação ou novos testes locais conforme orientação do proprietário.

- Ajuste visual dos filtros Clientes: atalhos nativos selecionados com aria-pressed e contraste navy/âmbar; datas preenchidas e critérios marcados com destaque âmbar suave, estado de foco visível. Sem alteração de valores, escopo ou consultas.

- Complemento autorizado: removido o card informativo Filtros combinados e sua explicação redundante da gaveta Clientes. Período, datas, critérios e ações continuam presentes.

- Clientes / Consultar (28/12): nova orientação do proprietário, consulta automática na entrada do submenu com data civil de hoje, usando a mesma ação oficial de Consultar, sem leitura ampla. Datas juntas na gaveta e seleção em âmbar vivo, com especificidade sobre o tema global. Alteração de código sem testes locais a pedido do proprietário; publicação pelo fluxo oficial.

- Leads e Captação / Master Local: navegação superior com três abas na ordem Criar cliente, Gerenciar leads e Relatórios. Reutilizados cadastro autorizado e abas de gestão/relatórios; rota e recursos de captação preservados no menu Mais ações de Gerenciar leads. Sem alteração de permissões, dados ou lógica de leads.

- Complemento de Leads: os seis indicadores existentes foram transferidos de Gerenciar leads para Relatórios, acima dos gráficos, mantendo cálculo/IDs originais e a consulta operacional independente.

- Gerenciar leads: somente barra de busca, Filtros e Buscar na linha superior; resultados logo abaixo; ações anteriores preservadas no menu secundário após os resultados. Mobile compactado com ícones e rótulos acessíveis.

- Cards/linhas Gerenciar leads: faixa lateral semântica por status normalizado (recebida/atribuída azul, atendimento laranja, convertida verde, devolvida amarelo, recusada/cancelada vermelho, não convertida/duplicada cinza), preservando badges e ações.

- Gerenciar leads: campo Produto no card/lista ordenável, exibe nome de segmentação atribuído ou Não definido quando ausente. Não inferir produto de CPF/CNPJ nem preencher valores históricos.

- Produtos de clientes: catálogo por tenant em Configurações > Empresa, cadastro exclusivo Master Local, nomes únicos e log atômico. Seleção na ficha do lead usa apenas produtos ativos e atualiza indicação e cliente vinculado em mesma transação com auditoria. Sem preencher históricos ou alterar status, vendas, permissões ou Rules.

- Leads / venda: primeira venda confirmada converte lead atribuído ao vendedor no mesmo commit financeiro, validando tenant, cliente canônico e documento; cliente convertido impede outra ficha mesmo com autorização anterior. Notificação abre ficha canônica por ID sem baixar toda carteira. Relatórios distinguem criador de direcionador; último direcionamento identificado por lead, históricos sem autoria explícita não inventados.

- Recuperação de Crédito: abas Gerenciar e Relatórios. Indicadores e saldo da recuperação transferidos para Relatórios; consulta em linha compacta, filtros e busca, fila com faixa lateral coerente com status. Encaminhamento permanece disponível após a lista e na origem da venda.

- Recuperação de Crédito: card com documento, telefone, vendedor(es) de casos com mesmo CPF/CNPJ no tenant, saldo individual e atraso verificável. Clique abre ficha em abas Dados, Histórico e score, Acordo, com propostas, refinanciamento inicial pelo fluxo oficial de acordo e lembrete. Casos vinculados são consultáveis separadamente; não somar nem misturar recebimentos. Sem alteração das regras financeiras existentes.

- Relatórios Recuperação: período real selecionável; recebido líquido de estornos, taxa de recuperação da coorte, média diária recebida e saldo previsto nos acordos, taxa das vendas do período encaminhadas à Recuperação. Comparativo agregado por contrato de idade registrada, sexo declarado, região, faixa de principal e produto; não inferir valores, omitir grupos <5, excluir status desconhecido e limitar análise de perfis a 250 clientes por período. Sem decisão automática de crédito por características pessoais.

- Recebimentos de acordos: baixa integral ou parcial distribuída pelas parcelas pendentes, repasse de origem ou vendedor selecionado ativo (caixa único aberto), rateio proporcional entre acordos do mesmo documento e tenant em transação única. Cada caso mantém recibo, caixa, estorno individual e vínculo do rateio; lançamento de origem Recuperação com identificação Acordo e cliente. Não alterar carteira nem duplicar o recebimento.

- Política opcional por empresa: penalidade do score no encaminhamento (apenas score existente), bloqueio por data civil, recuperação gradual proporcional ao valor efetivamente recebido em relação à dívida original. Com política ativa, quitação libera cadastro e reassocia vendedor de origem quando ativo; empresas sem política mantêm fluxo anterior até liberação expressa; histórico preservado em ultimaRecuperacaoCreditoId. Origem inativa exige escolha auditada de vendedor. Estorno após nova venda bloqueado; sem nova venda, reanexa caso e reverte progresso do score. Nenhuma política ativada em empresa real.

- Recuperação de crédito / regra por empresa: configuração `clientes.inadimplenciaRecuperacao` opt-in inativa por padrão (30 pontos / 30 dias sugeridos; permitir autorização). Guarda de venda no callable usa data civil SP inclusiva, distingue recuperação ativa de liberação confirmada, verifica documento na mesma empresa e impede bypass por ficha duplicada. Exceções pelo fluxo existente de solicitações com justificativa, aprovação Supervisor da equipe/Gerente/Master Local, validade 24h, vínculo exato cliente/documento/vendedor/último caso/prazo/termos, consumo atômico; regras impedem escrita direta de campos privados e autorização forjada. Sem ativar empresas reais. Testes contratuais adicionados para CI; não executados localmente conforme orientação. Integração depende do encaminhamento/score/quitação em lote separado.

### 28/12/2026 — Cabeçalhos Íntegro unificados em azul
- Por nova orientação do proprietário, cabeçalhos de gavetas, formulários e telas seguem o marinho #11233D → #071428 e diagonal laranja #FFB25C → #FF8A00; títulos brancos, ação de fechar/voltar contrastante. Tokens compartilhados substituem a variante âmbar anterior; cabeçalhos principais já aprovados são preservados. Detalhamento de venda recebe o mesmo eixo central e cor, mantendo o fechamento nativo. Botões institucionais, foco laranja, abas e status semânticos permanecem. Sem alteração de dados, lógica ou permissão. Expectativas de cor do CI atualizadas; sem execução local adicional a pedido do proprietário.

### 28/12/2026 — M13 Lançamentos exclusivamente para cadastro (em homologação)
- Submódulo Lançamentos apresenta somente Novo lançamento (conta a pagar/receber, único, parcelado ou recorrente). Consulta, detalhes, baixas, edição e demais ações de contas existentes permanecem na Visão geral, sujeitas às permissões já configuradas. Acesso ao cadastro requer permissão de edição. Sem alteração de regras, backend ou dados.
- Teste de contrato atualizado para CI. Conforme orientação, não foram executados testes locais nem QA; publicação depende dos checks obrigatórios.

### 28/12/2026 — M13 Cadastros financeiros em Configurações (em homologação)
- A rota única de Cadastros passa à categoria Configurações para perfis com acesso a ambas as áreas; perfis exclusivamente financeiros mantêm o acesso anterior sem ganhar acesso às demais configurações. Cabeçalho contextual, grade compacta e ações agrupadas; mantém fornecedores, empresas, categorias, centros de custo, bancos, recorrência e orçamento, seus formulários e permissões. Sem mudança de backend ou dados. CI obrigatório, sem testes locais conforme orientação.

- Criação e edição de fornecedores, categorias, centros de custo, empresas e contas/bancos usam a mesma estrutura de seções, grade responsiva e ações Salvar/Cancelar da gaveta financeira; fechamento protegido durante a confirmação. Cabeçalho herda o padrão transversal DS01; nenhum campo ou fluxo de gravação alterado.

- Configurações / Empresa (28/12): ficha real Master Local reformulada no padrão Executivo Íntegro: cabeçalho navy, campos compactos, ações identificadas, aviso único dados protegidos e catálogo Produtos acessível pela mesma ficha. Cadastro usa exclusivamente o método transacional `adicionarProdutoCliente` e a lista `clientes.produtos`; ação Master Local, trava de envio concorrente e preservação do formulário/dados entre operações. Sem novos testes locais conforme orientação; CI e publicação pendentes.

- Configurações / subáreas: refinamento compartilhado de navegação, seções, formulários, switches, ações e notas em Dashboard, Operação, Clientes, Leads, Movimentações, Financeiro, Chat, Notificações, Segurança e Usuários/permissões. Remove frases genéricas repetidas, preserva instruções de negócio e navegação/handlers existentes; matriz de cargos/permissões não alterada. Integrações seguem ocultas até conector autorizado/homologado. Sem testes locais por orientação.

### 28/12/2026 — Controle Financeiro: histórico individual da conta
- Ficha da conta mostra histórico cronológico inverso dos eventos imutáveis vinculados à conta, pagamentos/estornos, solicitações e decisões, inclusive vínculos aprovados de edição em lote e saldo reprogramado. Exibe autor, data/hora real em São Paulo, ação e mudanças registradas de campos pertinentes, sem inventar dados nem expor snapshots completos. Consultas específicas ao tenant e vínculo, confirmação no servidor, permissões de solicitações preservadas, descarte de resposta atrasada e nova tentativa em caso de falha. Não exibe a ausência de eventos como prova de ausência de alterações: registros legados sem trilha permanecem sem registro. Histórico isolado retirado da navegação do módulo; rota legada e Auditoria central/exportações e trilha de dados preservados. Sem alteração de regras, permissão ou saldo; CI obrigatório pendente, sem testes locais adicionais.

### 30/12/2026 — Atlas + Vetor, migração por rotas
- Em homologação: ajuste das entradas reais dos oito painéis, consulta de clientes, vendas, leads, recuperação, prioridades financeiras e componentes de gestão/relatórios/formulários. Mantidas regras, permissões, cálculos e ações Pago/Não pago.
- Matriz offline de 73 rotas em mobile e desktop; fixtures de módulos dinâmicos separadas. A matriz não representa homologação física nem aceite definitivo de todas as operações e telas.
- Próximo passo: testar a publicação no dispositivo do proprietário.

### 30/12/2026 — Atlas + Vetor, acesso e encerramento (em homologação)
- Pranchas de login, carregamento, diálogo de saída e encerramento aprovadas pelo proprietário. Login responsivo com marca e formulário; fonte única de carregamento branco com fundo marinho, indicador real e handoff existentes; confirmação de saída em marinho/branco com Não, Sim e X (mesmo cancelamento); encerramento indeterminado e recuperação de falhas. URLs de cache atualizadas nos perfis; nenhuma alteração de autenticação, permissões ou dados.
- Validação local focada: 51 testes de contrato/comportamento, 30 combinações visuais offline (login em quatro dimensões, boot nos cinco painéis que possuem loader e saída em oito perfis), sem Firebase. CI/publicação e avaliação física ainda pendentes.


### 2026-12-30 — refino de acesso Atlas + Vetor
- Login mobile: cabeçalho compacto e formulário centralizado; rolagem preservada com teclado/telas baixas.
- Acesso e bootstrap: composição minimalista sobre fundo azul, logo institucional, status e barra fina de progresso real; sem alteração em autenticação, dados ou permissões.
- Estado: em homologação pelo proprietário.

### 30/12/2026 — Caixa Operacional: movimentações individuais e em lote
- Em homologação: lançamento individual existente preservado; lote seleciona caixas abertos/reabertos, revisa valor por caixa e total, confirma explicitamente e executa o mesmo serviço transacional por caixa. Resultado individual e aprovação pendente são diferenciados; reenvio apenas de não confirmados reutiliza identificadores. Nenhum dado real alterado ou nova regra financeira criada.
- 30 regressões de financeiro-screen passaram; teste sintético de confirmação, falha parcial e reenvio sem duplicidade lógica. Pendente homologação do CI e aceite físico.

### 30/12/2026 — Relatórios de Movimentações e localização da Conferência
- Em homologação: relatório exclusivo de ingressos, gastos e retiros confirmados, filtro por período/caixa, grupo por caixa, detalhamento e CSV do recorte, registros não incluídos separados. Não confunde resultado líquido dessas movimentações com saldo global.
- Conferência de caixas do Master Local passa ao submenu Operação; telas e regras preservadas. Registro de revisão auditável é subfluxo pendente independente.
- 30 regressões de financeiro-screen passaram (dados fictícios); nenhuma gravação real, publicação ou aceite físico.

### 30/12/2026 — Conferência auditável
- Em homologação: revisão por período e caixas, responsável confirmado no servidor, campos de acertos/erros/ajustes/pontos/observações, trilha imutável de registro sem movimentar saldo. Master Local e gerente/supervisor com permissões de caixa, escopo de empresa/equipe revalidado pelo backend; notas coletivas restritas ao gestor com acesso a todas as equipes. Reenvio idempotente por operação.
- Histórico somente via callable, leitura direta e escritas SDK negadas. Limite de 100 caixas por registro e 1.000 registros consultados (erro explícito se excedido). 31 regressões focadas passaram (mock, incluindo negação de tenant/equipe e saldo intacto). CI e validação física pendentes.

### 30/12/2026 — Configurações da empresa e preferências do Dashboard
- Em homologação: identidade/fuso cadastral somente leitura para o tenant; serviço e callable preservam dados oficiais, Rules bloqueiam edição direta e criação de identidade arbitrária. Produtos, horários e regras continuam configuráveis.
- Preferências de Dashboard: período inicial existente preservado; insights controlam as variações nos cards gerenciais, comparativo controla detalhes dos indicadores. Checkbox compacto responsivo. Formato preferido de exportação é aplicado à opção destacada na gaveta PDF/Excel (patch separado).
- 27 regressões focadas passaram, inclusive tentativa de alteração de identidade por callable; cobertura de Rules adicionada, ainda pendente CI. Nenhum dado real alterado ou deploy.

### 30/12/2026 — Configurações Operacional/Vendas
- Em homologação: dias e horários em layout compacto; nova opção desativada por padrão, para restringir novas aberturas do dia real conforme jornada configurada e relógio oficial de São Paulo. Validação na transação após retorno idempotente, sem alcançar login, fechamento, reabertura ou retroativa autorizada. Escala legada preservada.
- Regras obrigatórias e limitações explicadas sem novos toggles cosméticos; editor oficial de limites de aprovação, categorias e Gestão de equipes acessíveis. Nenhum limite ou regra ativados.
- 28 regressões de configurações e 83 de caixas (111/111) aprovadas. CI e homologação em dispositivo físico pendentes.

### 30/12/2026 — Subabas Clientes e Leads em Operacional
- Em homologação: Operacional/Vendas agrega Clientes e Leads na navegação interna; menu principal sem duplicidade. Destinos antigos e formulários/IDs permanecem válidos, nenhuma política alterada.
- Switches, títulos e status (chave, nome, cor, ativo) compactados de forma escopada às Configurações, com reorganização mobile.
- 29/29 regressões focadas passaram. Validação física e CI pendentes; nenhuma publicação.

### 30/12/2026 — Movimentações e Financeiro em Configurações
- Em homologação: Movimentações passa a subaba de Operacional (categorias e destinos de recebimento preservados); regras e limites existentes acessíveis, sem criar novas políticas.
- Financeiro empresarial permanece separado: regras de lançamento, baixas/aprovações, orçamento, formas e acesso ao cadastro/permissões próprios, sem duplicar cadastros ou misturar destinos operacionais.
- 29/29 regressões focadas passaram. Nenhum valor ou política real alterado.

### 30/12/2026 — Preferências de Chat, Notificações e Segurança
- Em homologação: organização em grupos com controles efetivamente usados (modo de exclusão no backend, som, fechar ao clicar fora, limite de tentativas). Retenção da lixeira (30 dias), lembretes por conta e proteção de sessão aparecem como informação, não switches sem consumidor. Valores anteriormente armazenados permanecem no payload e não são redefinidos por esses formulários.
- 29 regressões focadas aprovadas; nenhum valor de tenant alterado ou publicação efetuada.

### 30/12/2026 — Cadastros de volta ao Controle Financeiro
- Em homologação: Cadastros volta ao próprio módulo empresarial, sem submenu/link duplicado em Configurações. Fornecedores, categorias, centros, contas e bancos usam os mesmos formulários, acessos e destinos legados.
- 66 regressões focadas passaram. Nenhuma alteração de dado ou publicação.

### 30/12/2026 — M22: abertura progressiva e custo de renderização (homologação técnica)
- Formulário do Controle Financeiro abre imediatamente, habilita digitação local e mantém seleção de cadastros/confirmar bloqueados até confirmação dos dados; hidratação apenas dos campos dependentes, sem apagar alterações. Consulta auxiliar de filtros, pagamentos e lembretes mostra a gaveta antes do retorno. Removida segunda abertura automática da aba financeira.
- Filtro de Vendas mostra a gaveta enquanto consulta equipes; fechar ou navegar cancela o rascunho pendente. Histórico do supervisor exibe a ficha antes de consultar histórico; resposta tardia ou falha não reabre a gaveta nem simula ausência de registros.
- Consultas independentes com escopo de vendedor/captador/supervisor executam até três por onda, mantêm filtros, deduplicação e segurança; falhas bloqueiam totais parciais. Formatação monetária e de datas reutiliza objetos Intl. Scanner de filtros reage a mudanças de filtros, e atualizações de texto isoladas não reprocessam todos os componentes. Animações de gavetas DS-02 ficam em 80ms.
- Evidência: regressões direcionadas e Chromium isolado com consultas bloqueadas (formulário montado em aproximadamente 3–5ms nos viewports 390/1440, digitação mantida e botão bloqueado; filtro 390 cancela sem retorno tardio). Nenhum dado real, regra ou serviço financeiro alterado. Sem comprovação de latência real ou de todos os fluxos autenticados. Próximo passo: publicar com autorização e medir no dispositivo do piloto.

### 30/12/2026 — M22: consolidação da identidade Atlas + Vetor (homologação)
- A pedido do proprietário, quatro folhas compartilhadas foram consolidadas em uma fundação Atlas + Vetor com ordem de cascata preservada; retirados cinco arquivos antigos da publicação (quatro substituídos, um sem referências). Camada final e fundação constituem um único padrão, sem seletor de tema. Nomes históricos de seletores permanecem por compatibilidade funcional.
- Inspeção das 73 entradas dos oito painéis em 390/1440 (146 combinações) e controles estáticos encontrou abas de 34–38px, atalhos Global/Calendário menores; alvos ajustados a 44px. Contrato preserva estados e ações. Verificações locais das rotas e 28 testes focados aprovados. CI abrangente e aceite real ainda necessários, sem alterações de dados/regras/permissões.

### 30/12/2026 — M22/M13: refinamento de abas e custo visual das baixas
- Configurações reais: onze seções nos viewports 320/390/1440, 33 combinações incluindo subabas de Usuários/Equipes/Cargos. Corrigidas seleções com cores divergentes em Configurações, Aprovações e Ficha; ações de confirmação mantêm azul, Pago e Não pago mantêm cores semânticas.
- Baixas do vendedor: evita montar carteira para fallback quando existe controlador oficial, não recalcula pendências enquanto há envios em processamento, elimina segunda varredura de DOM após montagem consolidada, ordena grupos de vendas uma vez e reutiliza formatação monetária dentro de cada pintura. Confirmação do servidor, idempotência, sequência dos pagamentos, bloqueio de fechamento e reconciliação são mantidos; nenhum valor é inventado ou dado real alterado.
- 84 testes focados e 33 jornadas isoladas de Configurações aprovados. A latência de rede e de transação permanece dependente do Firebase; medir em dispositivo real após publicação.

### 30/12/2026 — Cabeçalho mobile (homologação técnica)
- Correção do acionador: ícone SVG único centralizado, mesma moldura do sino; botão legado invisível preserva o acionamento original.
- Cabeçalho no contêiner rolável, sem posição fixa e sem sobreposição a cartões; desktop e dados preservados.
- Validação isolada: 16 combinações de painéis/viewport, 146 entradas de rota (incluindo rota técnica retirada); rolagem real simulada e alinhamento verificados. Aceite em dispositivo físico pendente.
- Filtro de período: lista suspensa única, com os atalhos existentes e datas lado a lado. Rascunho só se aplica após confirmação; consulta ampla apenas quando já permitida pelo módulo. Validação isolada em 390/1440 px (seleção, cancelamento, aplicação e personalização), sem Firebase; aceite físico pendente.

### 30/12/2026 — Correções do Dashboard, navegação e Caixas (homologação técnica)
- Indicadores históricos validados individualmente após confirmar vínculo, versão, identidade e data do caixa; ausência de um campo não invalida os demais e nunca vira zero. Intervalo personalizado na gaveta compara a data com o valor correto; atualização pendente respeita o período e a sessão.
- Cabeçalho acompanha a rota realmente visível, inclusive a navegação legada que muda display sem trocar a classe ativa. Reproduzida a transição Caixas → Vendas sem evento.
- Abas de Equipes com ícones e seleção âmbar; card de caixa sem olhinho, uma única faixa semântica e situação/data alinhadas em uma linha. Abertura pelo card ou pelo nome e opções preservadas.
- 95 testes focados de Dashboard e Caixas passaram; 146 entradas de rotas e 3 larguras simuladas para abas/cards passaram. Nenhum dado real alterado; aceite físico pendente.
