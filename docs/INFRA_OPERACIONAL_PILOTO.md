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

O script cria um diretório temporário e usa somente o projeto fictício `demo-integro-backup` com portas locais exclusivas. Semeia uma identidade de teste, cinco documentos fictícios e um comprovante textual, exporta os três emuladores, encerra o processo, inicia novo emulador do snapshot e verifica autenticação, claims, saldo, caixa, bytes e metadados.
O snapshot temporário é descartado. Nunca contém dados reais. A rotina de CI `Infraestrutura - ensaio isolado de recuperação` não usa secrets, serviços pagos ou produção.

## Produção: pré-requisitos a decidir antes de ativar

- Responsável de plantão e autorização para execução/configuração de backup, IAM e custo estimado. Nenhum serviço pago deve ser ativado por este documento.
- Meta proposta para piloto: RPO diário de até 24 horas e RTO até 4 horas, a confirmar pelo resultado real. Para dados de caixa, reduzir a janela caso custo/capacidade permitam.
- Confirmar local/região do banco e bucket; escolher repositório privado de backup com acesso mínimo, criptografia, retenção definida (proposta inicial: 30 dias) e auditoria. Não usar GitHub, chat pessoal ou diretório público para backups.
- Exportações gerenciadas de Firestore não incluem Auth, Storage ou configurações/regras. Cada componente precisa de cópia separada. Para Firestore, avaliar backup gerenciado e/ou PITR; observar custos e limitações do plano.
- Para Auth, preservar UIDs e claims; exportar/importar de acordo com documentação do Firebase e configuração de algoritmo de senha. Credenciais, parâmetros de hash e exportações são secretos. Não imprimir ou compartilhar arquivos.
- Para Storage, preservar nomes de objetos, bytes, metadados, permissões e versões conforme política. Inventariar validação por hash em destino isolado.
- Para infraestrutura, registrar SHA de GitHub, versão das Functions, Rules/índices vigentes, Hosting release ID e configuração necessária sem valores de secrets.
- Exigir evidência de backup concluído, restaurar primeiro em **projeto de recuperação descartável**, nunca importar diretamente em `integro-novo`. Desativar gatilhos, pagamentos e comunicações externas no ambiente de restauração.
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
