# ÍNTEGRO — contrato visual único DS-01

Referência: atlas visual de 25/12/2026 e atualização aprovada da paleta financeira. O padrão é transversal, independente do cargo, preservando fluxos, permissões, status, formatação monetária e informações necessárias à operação.

## Cobertura e critérios

| Grupo do atlas | Fonte compartilhada / critério de aceite | Evidência atual |
|---|---|---|
| Identidade e tipografia | Tokens DS-01 (marinho, laranja, neutros); títulos legíveis e coerentes | Base comum nos oito HTML; auditoria de títulos reais ainda necessária |
| Botões e ações | Primário laranja, secundário neutro, variante semântica e foco; não sobrescrever abas ou controles específicos | Testes de tokens/estados DS-01; abas verificadas visualmente |
| Formulários | Um contorno por campo, foco laranja, contraste e resposta de erro, escala mobile | Campo simples e seis composições verificados por contrato; teclado físico pendente |
| Status | Verde/azul/amarelo/laranja/vermelho e neutro conforme regra de negócio | Testes semânticos existentes; não deduz status de cliente por aparência |
| Busca, filtros e abas | Busca composta sem borda dupla; aba selecionada creme #FFF1E0 com texto #13263E e indicador inferior #FF8A00; inativa #F1F5F9 com texto #50647A, sem sombra; gaveta secundária com degradê âmbar #FFBF3C → #FFAA24, faixa diagonal marinho no canto direito, títulos marinho e controles marinho/branco com contraste AA | Contrato DS-01.6 em 32 combinações |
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
