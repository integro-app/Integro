# ÍNTEGRO — plano de continuidade operacional e publicação do piloto

**Status:** procedimento e ensaio local de restauração. A cobertura de backups em produção, IAM, retenção e recuperação real requer configuração e validação separadas.
Não exportar dados de clientes reais nem executar importações em produção por meio destes testes.

## Critérios de aceite

| Controle | Evidência exigida |
|---|---|
| Publicação | CI aprovado, revisão main atual, fila única para Hosting, verificação dos arquivos estáticos publicados por hash |
| Dados operacionais | Backup de Firestore e restauração isolada, documentos, saldos e trilha financeira conciliados |
| Identidades | Backup Auth preservado com proteção equivalente a credenciais; usuários, claims e login conferidos em ambiente de recuperação |
| Anexos | Backup Storage preservando bytes, metadados e acesso; validar cópia e restaurar objeto em destino isolado |
| Identificação de falhas | Código de erro, data, área afetada e versão, sem mensagem bruta, CPF, senha, token ou dados financeiros |
| Resiliência | Testar restauração em novo destino e registrar duração; RPO/RTO confirmados pelo responsável |

## Ensaio seguro (sem credenciais e sem escrita real)

```bash
npm ci
npm --prefix functions ci
node --test tests/infra-release.test.mjs
node scripts/infra-backup-rehearsal.cjs
```

O script cria um diretório temporário e usa somente o projeto fictício `demo-integro-backup` com portas locais exclusivas. Semeia duas empresas fictícias, duas identidades, dez documentos e dois comprovantes textuais; exporta os três emuladores, encerra o processo e restaura em um novo processo. Confere contagem por coleção, autenticação, claims, campos exatos, conciliação independente de carteira/caixa/ledger, bytes e metadados. Com o SDK cliente autenticado, ambos os vendedores conseguem acessar venda, ledger, caixa e comprovante próprios e são bloqueados ao acessar os da outra empresa.
O snapshot temporário é descartado. Nunca contém dados reais. A rotina de CI `Infraestrutura - ensaio isolado de recuperação` não usa secrets, serviços pagos ou produção.

## Produção: pré-requisitos a decidir antes de ativar

- Responsável de plantão e autorização para execução/configuração de backup, IAM e custo estimado. Nenhum serviço pago deve ser ativado por este documento.
- Meta proposta para piloto: RPO diário de até 24 horas e RTO até 4 horas, a confirmar pelo resultado real. Para dados de caixa, reduzir a janela caso custo/capacidade permitam.
- Confirmar local/região do banco e bucket; escolher repositório privado de backup com acesso mínimo, criptografia, retenção definida (proposta inicial: 30 dias) e auditoria. Não usar GitHub, chat pessoal ou diretório público para backups.
- Exportações gerenciadas de Firestore não incluem Auth, Storage ou configurações/regras. Cada componente precisa de cópia separada. Para Firestore, avaliar backup gerenciado e/ou PITR; observar custos e limitações do plano.
- Para Auth, preservar UIDs e claims; exportar/importar de acordo com documentação do Firebase e configuração de algoritmo de senha. Credenciais, parâmetros de hash e exportações são secretos. Não imprimir ou compartilhar arquivos.
- Para Storage, preservar nomes de objetos, bytes, metadados, permissões e versões conforme política. Inventariar validação por hash em destino isolado.
- Para infraestrutura, registrar SHA de GitHub, versão das Functions, Rules/índices vigentes, Hosting release ID e configuração necessária sem valores de secrets.
- Exigir evidência de backup concluído, restaurar primeiro em **destino segregado, sem ligação à aplicação pública**. O backup gerenciado Firestore só permite restaurar em um novo banco (ID ainda inexistente), dentro do mesmo projeto e região; não permite restaurar diretamente em outro projeto ou no banco ativo. Para recuperação em projeto separado, preparar exportação/importação gerenciada via bucket privado, com IAM e custos aprovados. Antes de conectar qualquer cliente ao banco de recuperação, conferir IAM, aplicar regras restritivas, revisar TTL, desativar gatilhos e impedir pagamentos e comunicações externas.
- Validar integridade por empresa e totais de documentos, ledger, carteiras, caixas e permissões; conferir Auth e anexos. Emita somente métricas agregadas de conferência.
- Se as metas falharem, manter piloto bloqueado até recuperação confiável. Restauração/corte de produção só com aprovação expressa, janela acordada, bloqueio de escritas, snapshot final e plano de retorno.

## Publicação e rollback

1. Toda PR deve passar CI e aprovação do lote. O deploy Hosting em main roda testes e verifica índices prontos. O deploy manual fica restrito ao main e ao SHA exato, na mesma fila de Hosting, para não sobrescrever uma versão com branch antiga.
2. Ambos comparam bytes dos arquivos estáticos públicos com o checkout. Sucesso exige SHA correspondente; rede ou conteúdo antigo falham e permitem investigar propagação/versão. Este teste não confirma Rules, Functions ou dados reais.
3. Registrar release de Hosting anterior e SHA candidato antes de publicar. Para rollback em incidente, utilizar Console Firebase → Hosting → histórico de releases → rollback da versão anterior após autorização. Confirmar a compatibilidade das Functions e Rules com o frontend anterior. Nunca restaurar banco apenas para reverter frontend.
4. Functions e Rules possuem workflows próprios: verificar respectivos testes e execução, não deduzir publicação a partir do Hosting. Para reverter, preparar conjunto anterior compatível e publicar somente componentes necessários mediante aprovação; conferir índices e auditoria.

Verificação pública, somente leitura, dos arquivos da revisão atual:
```bash
GITHUB_SHA="$(git rev-parse HEAD)" node scripts/verify-hosting-release.mjs
```

## Incidentes e registro de erros

- Na aplicação compartilhada, `I9-EXEC` e `I9-ASYNC` identificam falhas globais sem copiar conteúdo potencialmente privado. Não enviam telemetria externa.
- No backend, investigar Cloud Functions/Cloud Logging pelo nome da função e intervalo de tempo. Registrar somente código/classificação, horário, componente, versão e severidade em chamado privado. Não anexar cargas de requisição, autenticação ou dados de clientes.
- Em incidente financeiro ou isolamento de empresas: interromper o fluxo afetado, preservar dados e logs necessários, registrar impacto agregado e verificar saldo/ledger; não corrigir valores ou apagar histórico sem autorização.
- Monitoramento/alertas centralizados, retenção e acesso ao Cloud Logging ainda exigem validação específica pelo responsável. Nada neste lote cria monitoramento externo ou agenda automática.
- Antes do piloto, realizar exercício de incidente fictício com responsável definido e registrar tempo de detecção e de restauração.

Documentação oficial: [Firebase Emulator Suite](https://firebase.google.com/docs/emulator-suite/install_and_configure), [backup Firestore](https://firebase.google.com/docs/firestore/backups), [exportação/importação Firestore](https://firebase.google.com/docs/firestore/manage-data/export-import), [Firebase Auth: exportar/importar](https://firebase.google.com/docs/cli/auth), [Firebase Hosting: gerenciar releases](https://firebase.google.com/docs/hosting/manage-hosting-resources).

## Evidência local de 22/12/2026

- Base: `583b5698395e3d567516555b14d7e9094e37cefc`.
- Duas execuções completas do ensaio; última com HOME/config descartáveis, portas dedicadas e tráfego externo do CLI bloqueado. Firestore Emulator 1.19.8, Storage Emulator 1.1.3 e Firebase CLI 13.35.1. Seed, exportação, novo processo e importação concluídos com código 0.
- Auth: UID, e-mail de teste, estado de verificação, claims e autenticação com senha fictícia recuperados.
- Firestore: cinco documentos e campos de tenant, vendedor, venda, saldo (R$ 90) e caixa (R$ 430) idênticos à fixture.
- Storage: bytes, tipo de conteúdo e metadado fictício recuperados.
- Sete testes unitários de publicação/diagnóstico passaram; sete regressões pré-existentes de inicialização e configuração Firebase passaram. Superfície de Hosting aprovada (152 arquivos); três YAMLs analisados com parser.
- Ambiente de teste isolado; nenhum dado real, serviço pago, backup ou publicação de produção alterado. A infraestrutura não pode ser marcada como 100% fechada antes da comprovação de restauração real, monitoramento e aceite.

## Metadados de backup Firestore — verificação privada e somente leitura

Após autorização do responsável, execute no Cloud Shell **privado**, com identidade de leitura (permissões `datastore.databases.get`, `datastore.backupSchedules.list`, `datastore.backups.list`) e checkout da revisão aprovada. Não execute em Actions públicas, não copie tokens, logs ou relatórios para GitHub.

```bash
set -o pipefail
gcloud auth print-access-token | node scripts/firestore-backup-preflight.mjs --auditar-producao
```

O comando usa exclusivamente três GETs administrativos do Firestore: banco padrão de `integro-novo`, agenda de backup e metadados dos backups do UID confirmado (não inclui documentos). Relata agenda diária, retenção, idade do último snapshot READY não expirado e PITR; não exibe IDs de recursos, resposta bruta ou token. Códigos de saída: 0 = atende aos critérios propostos de backup Firestore (24h/30 dias); 2 = lacuna identificada; 1 = consulta inconclusiva. Agenda e backup atual não certificam restauração. Auth e Storage continuam pendentes; não tratar PITR como substituto de backup separado. Nenhuma gravação, configuração ou exportação de produção é realizada.

Referências: [Database](https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases), [agendas](https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.backupSchedules/list), [metadados de backups](https://cloud.google.com/firestore/docs/reference/rest/v1/projects.locations.backups/list).

Teste local sem credenciais: `node --test tests/firestore-backup-preflight.test.mjs`.

## Configuração inicial econômica (proposta, não ativada)

| Componente | Frequência/retensão sugerida para piloto | Verificação |
|---|---|---|
| Firestore | Diária, 7 dias como opção econômica; 30 dias diários como meta de referência do piloto já documentada | Agenda confirmada; backup READY recente; restauração em novo banco com ID inédito e acesso administrativo restrito |
| Firebase Auth | Exportação diária, 7 dias; cópia de UID, claims e demais atributos, configuração de hash em cofre segregado (nunca em logs ou GitHub) | Importação restrita em destino de recuperação, autenticação e claims conferidos; não solicitar nem copiar credenciais sem aprovação |
| Storage | Verificar primeiro proteção soft delete/versões do bucket por metadados; cópia privada diária, 7 dias, com inventário, tamanho, hash e metadados | Restaurar amostra segregada, conferir bytes, metadados e autorização de acesso |
| Código, regras, índices e configuração de infraestrutura | SHA e release registrados em cada publicação | Validar revisão e compatibilidade; restaurar regras e TTL explicitamente, sem segredos no repositório |

O aceite de retenção de 7 dias reduz a janela de descoberta de erro e não satisfaz automaticamente a proposta de retenção de 30 dias testada no preflight atual. Se o responsável escolher 7 dias, atualizar formalmente o critério antes de considerar o controle homologado. A agenda diária do Firestore não tem horário exato configurável. Confirmar a idade do snapshot e largura da janela pela observação de backups reais.

O Google Cloud cobra armazenamento de backups e cada restauração; não há franquia grátis para tais operações, que exigem faturamento (Blaze). Para um banco com tamanho estável D GiB e retenção diária de N dias, a capacidade de backup em regime é aproximadamente N×D GiB; a cobrança mensal estimada usa esse volume e o preço de backup da região/edição (consultar [preços oficiais](https://cloud.google.com/firestore/pricing?hl=pt-br), selecionando São Paulo). Sete dias representam ~77% menos volume retido que 30 dias. Uma restauração cobra o tamanho restaurado e o banco de recuperação gera custos adicionais de armazenamento/uso; Auth e Storage têm custos próprios. Não inferir custo sem volume real agregado e SKU regional; alerta de orçamento não equivale a bloqueio de despesas.

### Sequência de homologação em produção (somente após aprovações separadas)

1. Confirmar identidade, projeto, banco e região; obter metadados de tamanho/cobertura em leitura autorizada, sem consultar registros pessoais. Confirmar IAM e custo.
2. Com autorização expressa para despesas e configuração, criar somente a agenda escolhida no banco padrão e registrar a retenção decidida. Reconsultar metadados e aguardar primeiro snapshot READY.
3. Com autorização separada para o exercício de restauração real, criar banco novo, restrito, no mesmo projeto da origem do backup e na mesma região. Não apagar, substituir ou conectar o banco ativo. Reaplicar/validar IAM, Rules e TTL antes de qualquer cliente.
4. Conferir integridade por tenant e ledger apenas por totais agregados, sem logs de registros; verificar Auth/Storage no destino segregado e registrar RPO/RTO. Encerrar o ambiente de teste conforme política de retenção e autorização para evitar custo recorrente.
5. A segurança local não prova capacidade ou custos reais. Sem backup READY e restauração real homologada, o item de continuidade continua **pendente de produção**, mesmo com o ensaio local aprovado.

Documentação oficial: [backup e periodicidade](https://firebase.google.com/docs/firestore/backups), [limite de restauração no mesmo projeto e região](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases/restore), [backup não contém Rules nem TTL](https://cloud.google.com/firestore/native/docs/backups), [exportação/importação de contas](https://firebase.google.com/docs/auth/import-export-users-cli), [proteção e restauração do Storage](https://cloud.google.com/storage/docs/protection-backup-recovery-overview).

## Evidência de 23/12/2026 — ensaio ampliado

- Revisão de base: `481e153ae76831945bf70a94758db34ec641ccfa`. Execução de referência aprovada e duas execuções ampliadas aprovadas, com saída 0.
- Exportação dos emuladores Auth/Firestore/Storage e importação em novos processos locais: 2 logins, 2 claims vinculadas a empresas distintas, 10 documentos com contagem exata por coleção, 2 comprovantes com bytes/metadados recuperados.
- Conciliações: A = carteira R$120 − R$30 = R$90; caixa R$400 + R$30 = R$430. B = carteira R$200 − R$50 = R$150; caixa R$800 + R$50 = R$850.
- O SDK cliente autenticado confirmou 8 acessos próprios e 8 acessos cruzados negados (venda, ledger, caixa e Storage, para cada vendedor).
- Pré-verificação de backup e publicação: 14 de 14 testes aprovados.
- Somente fixtures sintéticas; snapshot local descartado. Nenhuma configuração, credencial, registro ou backup real usado. O ensaio não substitui a homologação de restauração real, controles de IAM, monitoramento ou aceite.
