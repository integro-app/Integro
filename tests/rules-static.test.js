const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const rules = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8");

test("rules preservam bloqueio total como fallback", () => {
  assert.match(rules, /match \/\{document=\*\*\} \{[\s\S]*?allow read, write: if false;/);
  assert.doesNotMatch(rules, /allow read, write:\s*if true/);
});

test("rules reconhecem administrativo e gerente por cargo", () => {
  assert.match(rules, /function isAdministrativo\(\)/);
  assert.match(rules, /cargo\(\) == "administrativo"/);
  assert.match(rules, /function isGerente\(\)[\s\S]*?cargo\(\) == "gerente"/);
});

test("vendedor nao cria ingresso direto e pode criar gasto ou retirada propria", () => {
  const createLedger = rules.match(/function canCreateLedger\(data\)[\s\S]*?\n    \}/)?.[0] || "";
  assert.match(createLedger, /data\.tipoLancamento in \["VENDA", "PAGAMENTO", "GASTO", "RETIRADA"\]/);
  assert.doesNotMatch(createLedger, /"VENDA", "PAGAMENTO", "INGRESSO", "GASTO", "RETIRADA"/);
});

test("configuracoes empresariais incluem estrutura operacional completa", () => {
  const bloco = rules.match(/match \/configuracoes_empresas\/\{tenantId\} \{[\s\S]*?\n    \}/)?.[0] || "";
  ["empresa", "operacao", "financeiro", "relatorios", "regrasOperacionais", "clientes", "leads"].forEach(chave => assert.match(bloco, new RegExp(`"${chave}"`)));
  assert.match(bloco, /isMasterLocal\(\)/);
  assert.match(bloco, /allow delete:\s*if false/);
});

test("ledger financeiro nunca permite exclusao fisica", () => {
  const bloco = rules.match(/match \/lancamentos_financeiros\/\{id\} \{[\s\S]*?\n    \}/)?.[0] || "";
  assert.match(bloco, /allow delete:\s*if false/);
  assert.match(rules, /function adminCanCancelConfirmedLedger\(\)/);
});

test("leads: rules permitem payload operacional do vendedor sem abrir redistribuicao livre", () => {
  assert.match(rules, /function vendedorPodeAtualizarIndicacao\(\)/);
  assert.match(rules, /statusNovo == "EM_ATENDIMENTO"[\s\S]*?"dataInicioAtendimento"/);
  assert.match(rules, /statusNovo == "DEVOLVIDA"[\s\S]*?request\.resource\.data\.get\("vendedorDestinoId", ""\) == ""/);
  assert.match(rules, /statusNovo == "CONVERTIDA"[\s\S]*?"valorVendaCentavos"/);
  assert.match(rules, /function vendedorPodeDevolverClienteLead\(\)/);
  assert.match(rules, /statusAtendimento", ""\) == "AGUARDANDO_REDISTRIBUICAO"/);
});

test("notificacao direcionada nao usa publico como atalho para outro vendedor", () => {
  assert.match(rules, /function notificacaoDirecionada\(data\)/);
  assert.match(rules, /!notificacaoDirecionada\(data\)/);
  assert.match(rules, /isNonEmptyString\(destinatarioAuthUid\) && destinatarioAuthUid in ids/);
});

test("leads: operador autorizado pode atribuir e sincronizar cliente sem ampliar escopo", () => {
  assert.match(rules, /function operadorLeadsPodeAtualizarIndicacao\(\)/);
  assert.match(rules, /let indicacoes = permissoes\.get\("indicacoes", \{\}\)/);
  assert.match(rules, /indicacoes\.get\("podeRedistribuirIndicacao", false\) == true/);
  assert.match(rules, /function operadorLeadsPodeSincronizarCliente\(\)/);
  assert.match(rules, /alterados\.hasOnly\(camposDirecionamento\)/);
  assert.match(rules, /"vendedorAuthUid"/);
  assert.match(rules, /"statusAtendimento"/);
});

test("leads: operador com permissao indicacoes.criar pode criar cliente-base lead com invariantes", () => {
  assert.match(rules, /function canCreateLeadByPermission\(\)/);
  assert.match(rules, /hasPermission\("indicacoes\.criar"\)/);
  const bloco = rules.match(/function canCreateClienteLead\(data\) \{[\s\S]*?\n    \}/)?.[0] || "";
  assert.match(bloco, /!isVendedor\(\)/);
  assert.match(bloco, /statusCliente", ""\) == "LEAD"/);
  assert.match(bloco, /possuiVendaAtiva", false\) == false/);
  assert.match(bloco, /saldoDevedorCentavos", 0\) == 0/);
  assert.match(bloco, /data\.keys\(\)\.hasOnly/);
  assert.match(rules, /allow create: if revisaoPermiteEscrita\(\) && \(approvalSafeNewClient\(request\.resource\.data\) && !possuiCamposPrivadosRecuperacao\(request\.resource\.data\) && \(canCreateClienteLead\(request\.resource\.data\)/);
});

test("leads: indicacao nova aceita operador autorizado sem permitir criacao pelo vendedor", () => {
  const bloco = rules.match(/function canCreateIndicacao\(data\) \{[\s\S]*?\n    \}/)?.[0] || "";
  assert.match(bloco, /!isVendedor\(\)/);
  assert.match(bloco, /canCreateLeadByPermission\(\)/);
});

test("M02: deploy REST exclusivo do Firestore valida fonte e release antes de afirmar sucesso", () => {
  const publicador = path.join(__dirname, "..", "scripts", "deploy-m02-firestore-rules-rest.mjs");
  const source = fs.readFileSync(publicador, "utf8");
  const { spawnSync } = require("node:child_process");
  const syntax = spawnSync(process.execPath, ["--check", publicador], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr || "Publicador REST deve ter sintaxe valida");
  assert.match(source, /await install\('firestore\.rules','cloud\.firestore'\)/);
  assert.doesNotMatch(source, /await install\('storage\.rules'/);
  assert.match(source, /if \(current\.rulesetName !== previousName\)/);
  assert.match(source, /remote\.source\?\.files\?\.some/);
  assert.match(source, /verifiedActive\.source\?\.files\?\.some/);
  assert.match(source, /updateMask:'rulesetName'/);
});

test("M02: helpers especificos ficam nos matches para reduzir custo de compilacao", () => {
  const funcoesGlobais = (rules.match(/^    function [A-Za-z_]+\(/gm) || []).length;
  const funcoesTotais = (rules.match(/^\s+function [A-Za-z_]+\(/gm) || []).length;
  assert.equal(funcoesTotais, 142, "Dois helpers de recuperação protegem os campos e a política de venda; as demais travas permanecem.");
  // A validação de sexo reutiliza helpers existentes de cadastro e edição,
  // evitando acrescentar outro helper global ao orçamento de compilação.
  for(const assinatura of [/function approvalSafeNewClient\(data\) \{[\s\S]*?\n    \}/,/function canUpdateClienteOperacional\(clienteId\) \{[\s\S]*?\n    \}/]){
    const sexo=rules.match(assinatura)?.[0]||"";
    assert.match(sexo, /!data\.keys\(\)\.hasAny\(\["sexoDeclarado"\]\)/);
    assert.match(sexo, /data\.sexoDeclarado == "NAO_INFORMADO"/);
    assert.match(sexo, /data\.sexoDeclarado in \["FEMININO","MASCULINO","OUTRO"\]/);
    assert.match(sexo, /data\.get\("tipoCliente","PF"\) == "PF"/);
    assert.match(sexo, /data\.get\("documentoNormalizado",""\)\.matches\("\[0-9\]\{11\}"\)/);
  }
  assert.match(rules, /function possuiCamposPrivadosRecuperacao\(data\)/);
  assert.match(rules, /function politicaRecuperacaoAtiva\(tenantId\)/);
  assert.match(rules, /function validTenantProfile\(user\)/);
  assert.match(rules, /function isLocalProfile\(data\)/);
  assert.ok(funcoesGlobais <= 65, "Helpers especificos nao devem voltar ao escopo global");
  const trecho = (inicio, fim) => {
    const i = rules.indexOf("match " + inicio + " {");
    const j = rules.indexOf("match " + fim + " {", i + 1);
    assert.ok(i >= 0 && j > i, "Matches esperados precisam existir");
    return rules.slice(i, j);
  };
  const caixas = trecho("/caixas/{id}", "/fechamentos_caixa/{id}");
  assert.match(caixas, /function canReadCaixa\(/);
  assert.match(trecho("/notificacoes/{id}", "/presencas_chat/{uid}"), /function canDiscardOwnNotificacao\(/);
  assert.doesNotMatch(rules, /^    function canDiscardOwnNotificacao\(/m);
  const pagamentosEmpresa = trecho("/financeiro_pagamentos/{id}", "/financeiro_fornecedores/{id}");
  assert.match(pagamentosEmpresa, /allow create: if false;/);
  assert.doesNotMatch(pagamentosEmpresa, /validEnterprisePaymentCreate/);
  assert.match(caixas, /allow create: if false;/);
  assert.doesNotMatch(caixas, /canCreateCaixa/);
  assert.match(trecho("/lancamentos_financeiros/{id}", "/caixas/{id}"), /function canCreateLedger\(/);
  assert.match(trecho("/vendas/{id}", "/parcelas/{id}"), /function canCreateVenda\(/);
  assert.match(rules, /match \/conversas\/\{id\} \{[\s\S]*?function canReadMensagem\(/);
});
