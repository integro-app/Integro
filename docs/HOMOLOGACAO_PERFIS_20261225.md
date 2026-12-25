# Homologação de perfis e experiência — 25/12/2026

Base publicada: `311ce2600c261223b675dc3f2b9b75782e5c9523`. Escopo autorizado: todos os tipos de acesso, navegação, layout, separação de permissões e correções comprovadas. Nenhuma conta ou dado de produção foi consultado ou alterado na auditoria.

## Matriz de acesso e navegação

Chromium em 390 × 844 e 1440 × 900, login pelo formulário real. Auth/Firestore/Storage emulados em projeto demo; o executor HTTP local chamou os handlers reais de Functions com identidade verificada no Auth emulado. Os cliques de cobertura de rotas usaram os eventos dos controles reais da interface; não equivalem à homologação física de toque nem a uma transação completa em cada tela.

| Perfil | Acesso autenticado | Visitas (inclui entrada e retornos) |
|---|---|---:|
| Master Global | Sim | 22 |
| Usuário ÍNTEGRO (atendimento piloto autorizado) | Sim | 14 |
| Master Local | Sim | 86 |
| Gerente | Sim | 32 |
| Supervisor | Sim | 34 |
| Financeiro | Sim | 50 |
| Administrativo | Sim | 32 |
| Captador | Sim | 12 |
| Auditor | Sim | 44 |
| Vendedor com caixa aberto | Sim | 18 |
| Gerente com matriz sem módulos | Sim, aviso sem acesso a dados | 2 |
| Gerente com autorização explícita de aprovações | Sim | 30 |
| Vendedor sem caixa | **Bloqueado corretamente** | 0 |

Total: 376 verificações de navegação/entrada em 12 contas fictícias e bloqueio de uma 13ª conta. Sem exceções JavaScript ou respostas HTTP inesperadas nessa rodada, salvo a tela Movimentações do vendedor que estava com display:none apesar de autorizada (falha visual, não do backend). O bloqueio do vendedor sem caixa foi confirmado com sessão encerrada. No reteste do perfil restrito a ação Sair retornou ao login.

## Achados e correções

1. **Conta sem módulos:** apresentava superfície vazia mesmo com autenticação válida. Estado visual explícito informa a ausência de autorização e permite sair. Removido ao restaurar permissões. Não altera a matriz de acesso.
2. **Aprovações operacionais:** Gerente/Supervisor com permissões padrão geravam chamadas negadas à fila de travas. O frontend agora exige a concessão explícita que o servidor já exige; a fila só é consultada se a aba estiver ativa. A aprovação legada de exceções de venda mantém seu fluxo anterior. Revalidação com perfil padrão sem erro HTTP e gerente explicitamente autorizado com fila de travas exibida. Sem ampliar privilégios.
3. **Vendedor — Movimentações:** uma regra CSS antiga ocultava toda a tela, inclusive quando ativa e autorizada. A tela visível foi recuperada; ocultação permanece para tela inativa ou marcada hidden. Navegação e botão Novo lançamento, abertura/fechamento de gaveta com formulário visível confirmados no navegador em 320/390/412/1440 px. Não houve gravação de lançamento.
4. **Vendedor — visual:** botão Novo lançamento era parcialmente arrastado para fora do viewport; título centralizado e botão em grade independente corrigem o recorte. Em telefones estreitos, KPIs em linhas compactas preservam os valores completos; no desktop a leitura também prevalece sobre reticências. Fixture de R$ 1.234.567,89 nos quatro indicadores, 320/390/412/1440 px, todos legíveis sem truncamento. Preserva paleta aprovada.
5. **Submenus no mobile:** o clique no grupo Clientes/Configurações executava antes um onclick legado, navegava e fechava a lateral, embora o grupo aparecesse expandido. Captura única do item unificado antes do callback legado; grupos somente expandem, destino direto/filho fecha. Reteste com clique físico do Chromium em 390/1440 px: ambos grupos expandiram dentro da viewport, e Consultar/Empresa abriram a tela esperada; no mobile o menu fechou apenas ao escolher o filho.

## Evidência e limite

1.197 testes gerais aprovados na revisão final, incluindo navegação, permissões, aprovação e layout; 75 testes focados de navegação e reteste Chromium com cliques em submenus. Verificação de HTML (9), scripts inline (91), superfície Hosting (157 arquivos) e testes focados de acesso, aprovações e shell. A publicação deve executar o conjunto integrado da revisão final.

A cobertura de navegação não prova todos os campos, transações e combinações de configurações, nem substitui validação Android/iOS reais (teclado, toque, redes lentas). As contas e os dados foram fictícios; as operações de caixa/vendas/cobrança e isolamento são cobertas também pelas suítes integradas existentes. Fornecedor de cobrança SaaS e aceite comercial permanecem decisões separadas. Não declarar todos os módulos 100% homologados sem validação de ações e aceite.
