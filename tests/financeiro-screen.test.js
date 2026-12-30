const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const financeiroLegado = fs.readFileSync(path.join(root, "financeiro.html"), "utf8");
const financeiroUnificado = fs.readFileSync(path.join(root, "js", "modules", "financeiro-unificado.js"), "utf8");
const financeiroService = fs.readFileSync(path.join(root, "js", "services", "financial-operations.js"), "utf8");
const masterLocalAtual = fs.readFileSync(path.join(root, "master-local.html"), "utf8");
const navegacao = fs.readFileSync(path.join(root, "js", "unified-navigation.js"), "utf8");

/*
 * Desde a migração para o painel unificado, a implementação operacional oficial
 * é js/modules/financeiro-unificado.js. financeiro.html permanece apenas como
 * fallback legado e não deve ser a fonte de verdade dos testes funcionais.
 */
test("pagina financeira legada continua como fallback e carrega o servico operacional", () => {
  assert.match(financeiroLegado, /redirect-to-master-local/);
  assert.match(financeiroLegado, /js\/services\/financial-operations\.js/);
  assert.match(financeiroLegado, /getElementById\("pageTitle"\)\.innerText = titulos\[tela\]/);
  assert.doesNotMatch(financeiroLegado, /getElementById\("pageSubtitle"\)/);
});

test("dashboard operacional usa resumo oficial por periodo e tenant", () => {
  assert.match(financeiroUnificado, /calcularResumoFinanceiroPeriodo/);
  assert.match(financeiroUnificado, /clientePlataformaId:\s*tenant/);
  assert.match(financeiroUnificado, /Créditos no período/);
  assert.match(financeiroUnificado, /Débitos no período/);
  assert.match(financeiroUnificado, /Relatório de movimentações/);
  assert.match(financeiroUnificado, /Resultado líquido das movimentações/);
});

test("filtros operacionais cobrem tipo vendedor caixa origem natureza valor e busca", () => {
  for (const id of ["finBusca", "finTipo", "finNatureza", "finOrigem", "finCaixa", "finVendedor", "finValorMin", "finValorMax"])
    assert.match(financeiroUnificado, new RegExp(id));
  assert.match(financeiroUnificado, /function readFilters/);
  assert.match(financeiroUnificado, /state\.filters\.type/);
  assert.match(financeiroUnificado, /state\.filters\.seller/);
  assert.match(financeiroUnificado, /state\.filters\.box/);
  assert.match(financeiroUnificado, /state\.filters\.search/);
});

test("calculo de credito debito e saldo usa valorCentavos", () => {
  assert.match(financeiroUnificado, /totalCreditosCentavos/);
  assert.match(financeiroUnificado, /totalDebitosCentavos/);
  assert.match(financeiroUnificado, /saldoCentavos/);
  assert.match(financeiroUnificado, /Math\.abs\(Number\(item\.valorCentavos/);
  assert.match(financeiroUnificado, /moneyCents\(summary\.saldoCentavos\)/);
});

test("estorno operacional usa servico oficial com lock e bloqueia estorno de estorno", () => {
  assert.match(financeiroUnificado, /registrarEstornoFinanceiro/);
  assert.match(financeiroUnificado, /state\.locks\.has\(`reverse:\$\{id\}`\)/);
  assert.match(financeiroUnificado, /type\s*!==\s*"ESTORNO"/);
  assert.match(financeiroUnificado, /ESTORNADO/);
  assert.match(financeiroUnificado, /CANCELADO/);
});

test("regularizacao operacional usa fluxo oficial e exige natureza valor e motivo", () => {
  assert.match(financeiroUnificado, /registrarRegularizacaoFinanceiraCaixa/);
  assert.match(financeiroUnificado, /Natureza da regularização: CREDITO ou DEBITO/);
  assert.match(financeiroUnificado, /Valor da regularização em reais/);
  assert.match(financeiroUnificado, /Motivo da regularização/);
  assert.match(financeiroUnificado, /state\.locks\.add\(`regularize:\$\{id\}`\)/);
});

test("permissoes operacionais bloqueiam acoes sensiveis por perfil e permissao", () => {
  assert.match(financeiroUnificado, /function can\(permission\)/);
  assert.match(financeiroUnificado, /function canManageMovements/);
  assert.match(financeiroUnificado, /function canApproveRequests/);
  assert.match(financeiroUnificado, /can\("estornar"\)/);
  assert.match(financeiroUnificado, /can\("regularizar"\)/);
  assert.match(financeiroUnificado, /\["financeiro",\s*"gerente",\s*"supervisor"\]/);
});

test("reconciliacao operacional usa leitura oficial e informa resultado", () => {
  assert.match(financeiroUnificado, /reconciliarLedgerCaixaSomenteLeitura/);
  assert.match(financeiroUnificado, /Sem divergências detectadas/);
  assert.match(financeiroUnificado, /saldoLedgerCentavos/);
  assert.match(financeiroUnificado, /saldoCaixaCentavos/);
  assert.match(financeiroUnificado, /Lançamentos consultados/);
});

test("diagnostico legado permanece somente leitura no servico operacional", () => {
  assert.match(financeiroService, /mapearLancamentosLegadosSomenteLeitura/);
  assert.match(financeiroService, /reconciliarLedgerCaixaSomenteLeitura/);
  assert.doesNotMatch(financeiroService, /mapearLancamentosLegadosSomenteLeitura[\s\S]{0,800}\.set\(/);
});

test("financeiro operacional exibe estados vazios profissionais", () => {
  assert.match(financeiroUnificado, /Nenhum lançamento financeiro real encontrado/);
  assert.match(financeiroUnificado, /Nenhum caixa real encontrado/);
  assert.match(financeiroUnificado, /Nenhuma divergência real encontrada/);
  assert.match(financeiroUnificado, /Nenhuma solicitação financeira encontrada/);
});

test("ordenacao busca e carregamento progressivo estao conectados", () => {
  assert.match(financeiroUnificado, /pageSize:\s*50/);
  assert.match(financeiroUnificado, /sort:\s*"recentes"/);
  assert.match(financeiroUnificado, /function setSort/);
  assert.match(financeiroUnificado, /function loadMore/);
  assert.match(financeiroUnificado, /Carregar mais/);
  assert.match(financeiroUnificado, /function applyFilters/);
});

test("financeiro administrativo unifica aprovacoes lancamentos caixas divergencias e relatorios", () => {
  for (const tuple of [
    /\["aprovacoes","task_alt","Aprovações"\]/,
    /\["lancamentos","receipt_long","Lançamentos"\]/,
    /\["caixas","point_of_sale","Caixas"\]/,
    /\["divergencias","warning","Divergências"\]/,
    /\["relatorios","monitoring","Relatórios"\]/
  ]) assert.match(financeiroUnificado, tuple);
  assert.match(financeiroUnificado, /queryTenant\("solicitacoes"/);
  assert.match(financeiroUnificado, /registrarLancamentoSolicitacaoFinanceiraTransacional/);
  assert.match(financeiroUnificado, /recusarSolicitacaoFinanceiraTransacional/);
});

test("administrativo cria edita e cancela movimento somente pelo servico transacional", () => {
  assert.match(financeiroUnificado, /criarLancamentoFinanceiroTransacional/);
  assert.match(financeiroUnificado, /editarLancamentoFinanceiroAdministrativoTransacional/);
  assert.match(financeiroUnificado, /cancelarLancamentoFinanceiroCaixaAbertoTransacional/);
  assert.match(financeiroUnificado, /O caixa precisa estar aberto ou reaberto/);
  assert.match(financeiroUnificado, /Observação <small>\(opcional\)<\/small>/);
});

test("v27.2 separa explicitamente financeiro empresarial do operacional", () => {
  const nav = navegacao;
  const empresarial = fs.readFileSync(path.join(root, "js", "modules", "controle-financeiro-empresarial.js"), "utf8");
  assert.match(nav, /abrirFinanceiroOperacional/);
  assert.match(nav, /abrirFinanceiroEmpresarial/);
  assert.match(empresarial, /Independente dos caixas operacionais|independente dos caixas/i);
});

test("atalhos legados redirecionam ao financeiro operacional sem gravacao direta", () => {
  assert.match(masterLocalAtual, /integro-financeiro-admin-unificado-router/);
  assert.match(masterLocalAtual, /__abrirFinanceiroUnificado\("aprovacoes"/);
  assert.match(masterLocalAtual, /__abrirFinanceiroUnificado\("lancamentos"/);
  assert.doesNotMatch(masterLocalAtual, /window\.__lancarMovEquipe\s*=\s*async function[\s\S]*?collection\(COL\.solicitacoes\)\.add/);
});

test("caixa operacional e contas empresariais possuem DOM, rotas e dados próprios",()=>{
 const enterprise=fs.readFileSync(path.join(root,"js/modules/controle-financeiro-empresarial.js"),"utf8");
 const panel=fs.readFileSync(path.join(root,"js/painel-unificado.js"),"utf8");
 const mov=fs.readFileSync(path.join(root,"js/modules/movimentacoes-unificadas.js"),"utf8");
 assert.match(masterLocalAtual,/<section id="financeiroOperacional"[^>]*>\s*<div[^>]*><div id="financeiroUnificadoRoot"/);
 assert.match(masterLocalAtual,/<section id="financeiro"[^>]*>\s*<div[^>]*><div id="controleFinanceiroEmpresarialRoot"/);
 assert.doesNotMatch(enterprise,/getElementById\("financeiroUnificadoRoot"\)/);
 assert.match(masterLocalAtual,/window\.trocarTela\("financeiroOperacional", null\)/);
 assert.match(panel,/financeiro: "controleFinanceiro.ver"/);
 assert.match(panel,/financeiroOperacional: "financeiro.ver"/);
 assert.match(financeiroUnificado,/event\.detail\?\.tela === "financeiroOperacional"/);
 assert.match(mov,/!r\.solicitacaoRecursoId/);
 assert.match(financeiroUnificado,/!item\.solicitacaoRecursoId/);
 assert.match(enterprise,/S\(\)\.listarContas\(\)/);
});

// Executa a função real acionada pelo botão, não apenas busca texto no código.
test("formulário administrativo envia categoria escolhida para ingresso, gasto e retiro", async()=>{
 const vm=require("node:vm");
 for(const type of ["INGRESSO","GASTO","RETIRADA"]){
  const calls=[],notices=[];
  const fields={finMovCaixa:{value:"caixa-teste"},finMovTipo:{value:type},finMovCategoria:{value:"cat-teste"},finMovValor:{value:"500"},finMovObservacao:{value:""},finMovMotivoEdicao:{value:"correção"}};
  const document={getElementById:id=>fields[id]||null,addEventListener(){}};
  const window={document,IntegroModuloUtils:{
   access:()=>({perfil:"master_local"}),tenant:()=>"tenant-teste",user:()=>({authUid:"gestor"}),
   upper:v=>String(v||"").toUpperCase(),notify:(message,status)=>notices.push({message,status}),closeDrawer(){}
  },IntegroFinanceiroOperacional:{
   criarLancamentoFinanceiroTransacional:async p=>{calls.push(p);return {ok:true};},
   editarLancamentoFinanceiroAdministrativoTransacional:async p=>{calls.push(p);return {ok:true};}
  }};
  vm.runInNewContext(financeiroUnificado,{window,document,console,setTimeout:()=>0});
  const ui=window.IntegroFinanceiroUnificado;
  ui.state.boxes=[{id:"caixa-teste",status:"ABERTO",vendedorId:"vendedor",vendedorAuthUid:"vendedor",equipeId:"equipe"}];
  ui.state.categories=[{id:"cat-teste",nome:"Categoria teste",tipo:type,ativo:true}];
  await ui.saveMovement();
  await ui.saveMovement("mov-existente");
  assert.equal(calls.length,2);
  for(const p of calls){
   assert.equal(p.categoriaId,"cat-teste");
   assert.equal(p.metadados.categoriaId,"cat-teste");
   assert.equal(p.tipoLancamento,type);
   assert.equal(p.valorCentavos,50000);
   assert.equal(p.caixaId,"caixa-teste");
   assert.equal(p.clientePlataformaId,"tenant-teste");
   assert.equal(p.natureza,type==="INGRESSO"?"CREDITO":"DEBITO");
  }
  assert.equal(calls[1].lancamentoId,"mov-existente");
  assert.ok(notices.every(n=>n.status==="ok"),JSON.stringify(notices));
 }
});

test("caixa valida valores em reais e repete o mesmo identificador após falha de comunicação", async () => {
  const vm = require("node:vm");
  const fields = {
    finMovCaixa: { value: "caixa" },
    finMovTipo: { value: "INGRESSO" },
    finMovCategoria: { value: "categoria" },
    finMovValor: { value: "" }
  };
  const calls = [], notices = [];
  let online = false;
  const document = { getElementById: id => fields[id], addEventListener() {} };
  const window = { document, IntegroModuloUtils: {
    access: () => ({ perfil: "master_local" }), tenant: () => "empresa", user: () => ({}),
    upper: value => String(value || "").toUpperCase(), closeDrawer() {},
    notify: (message, status) => notices.push({ message, status })
  }, IntegroFinanceiroOperacional: {
    criarLancamentoFinanceiroTransacional: async payload => {
      calls.push(payload);
      if (!online) throw Error("Resposta não recebida.");
    }
  }};
  vm.runInNewContext(financeiroUnificado, { window, document, console: { error() {} }, setTimeout });
  const ui = window.IntegroFinanceiroUnificado;
  ui.state.boxes = [{ id: "caixa", status: "ABERTO" }];
  ui.state.categories = [{ id: "categoria", tipo: "INGRESSO" }, { id: "despesa", tipo: "GASTO" }];
  for (const value of ["-1", "1e3", "1,234", "0", "9".repeat(25)]) {
    fields.finMovValor.value = value;
    await ui.saveMovement();
  }
  fields.finMovValor.value = "1.000,50";
  fields.finMovCategoria.value = "despesa";
  await ui.saveMovement();
  assert.equal(calls.length, 0);
  assert.ok(notices.every(notice => notice.status === "err"));
  fields.finMovCategoria.value = "categoria";
  await ui.saveMovement();
  online = true;
  await ui.saveMovement();
  assert.equal(calls[0].valorCentavos, 100050);
  assert.equal(calls[0].operacaoId, calls[1].operacaoId);
  assert.equal(calls[0].origemId, calls[1].origemId);
  fields.finMovValor = { value: "1.000" };
  await ui.saveMovement();
  assert.equal(calls[2].valorCentavos, 100000);
  assert.notEqual(calls[2].operacaoId, calls[1].operacaoId);
});

test("caixa do Administrativo carrega movimentos sem listar perfis não autorizados", () => {
  assert.match(financeiroUnificado, /perfilAdministrativo\s*=\s*U\(\)\.access\(\)\.perfil\s*===\s*"administrativo"/);
  assert.match(financeiroUnificado, /perfilAdministrativo\s*\?\s*\[\]\s*:\s*U\(\)\.queryTenant\(global\.CONFIG\?\.COLECOES\?\.USUARIOS/);
  assert.match(financeiroUnificado, /responsaveisDosRegistros\(state\.entries, state\.boxes, requests \|\| \[\]\)/);
});

test("CSV do relatório operacional concilia com a tela apesar do filtro de lançamentos", async () => {
  const vm = require("node:vm");
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  };
  const download = {};
  const today = "2026-12-13";
  const upper = value => String(value ?? "").toUpperCase();
  const context = vm.createContext({
    Blob, setTimeout() {}, CustomEvent: class {},
    URL: { createObjectURL(blob) { download.blob = blob; return "blob:test"; }, revokeObjectURL() {} },
    document: {
      addEventListener() {}, dispatchEvent() {}, getElementById: node, querySelectorAll: () => [],
      createElement: () => ({ click() { download.filename = this.download; } })
    },
    IntegroModuloUtils: {
      today: () => today, db: () => ({}), tenant: () => "tenant-qa", access: () => ({ perfil: "master_local" }),
      can: () => true, upper, key: value => String(value ?? "").toLowerCase(),
      dateValue: item => item.dataOperacional, dateLabel: item => item.dataOperacional,
      esc: value => String(value ?? ""), moneyCents: value => String(value),
      queryTenant: async name => name === "caixas" ? [{ id: "qa", saldoInicialCentavos: 50000, saldoAtualCentavos: 51751 }] : []
    }
  });
  context.window = context;
  vm.runInContext(financeiroService, context);
  const base = { clientePlataformaId: "tenant-qa", dataOperacional: today, caixaId: "qa", natureza: "DEBITO", tipoLancamento: "GASTO", statusLancamento: "CONFIRMADO" };
  context.IntegroFinanceiroOperacional.listarLancamentosPorPeriodo = async () => [
    { ...base, origemId: "baixa-valida", tipoLancamento: "PAGAMENTO", natureza: "CREDITO", valorCentavos: 3000 },
    { ...base, id:"gasto-valido", origemId: "gasto-valido", valorCentavos: 1249 },
    { ...base, id:"pendente", origemId: "pendente", valorCentavos: 9900, statusLancamento: "PENDENTE" },
    { ...base, id:"estornado", origemId: "estornado", valorCentavos: 7700, statusLancamento: "ESTORNADO" },
    { ...base, origemId: "estorno-efetivo", tipoLancamento: "ESTORNO", natureza: "CREDITO", valorCentavos: 1 },
    { ...base, id:"ajuste-debito", origemId: "ajuste-debito", valorCentavos: 1 }
  ];
  vm.runInContext(financeiroUnificado, context);
  const app = context.IntegroFinanceiroUnificado;
  assert.equal(await app.load(), true);
  node("finNatureza").value = "DEBITO";
  app.readFilters();
  assert.equal(app.state.filtered.length, 4);
  app.openTab("relatorios");
  assert.match(node("finViewRelatorios").innerHTML, /Resultado líquido das movimentações<\/h4><strong>-1250<\/strong>/);
  assert.match(node("finViewRelatorios").innerHTML, /2 registro\(s\) não incluído/);
  app.exportMovementCsv();
  const movements=(await download.blob.text()).trim().split("\n");assert.equal(movements.length,5);assert.doesNotMatch(movements.join("\n"),/PAGAMENTO|ESTORNO;/);
  app.selectMovementReportBox("outro");assert.match(node("finViewRelatorios").innerHTML,/Nenhuma movimentação confirmada/);app.selectMovementReportBox("qa");assert.match(node("finViewRelatorios").innerHTML,/Resultado líquido das movimentações<\/h4><strong>-1250<\/strong>/);
  app.exportCsv();
  assert.equal(download.filename, "integro-financeiro-2026-12-01-2026-12-13.csv");
  const rows = (await download.blob.text()).trim().split("\n").slice(1).map(line => line.split(";").map(v => v.replace(/^"|"$/g, "")));
  assert.deepEqual(rows.map(row => row[3]), ["baixa-valida", "gasto-valido", "estorno-efetivo", "ajuste-debito"]);
  const saldoCsv = rows.reduce((s, row) => s + (row[2] === "CREDITO" ? 1 : -1) * Number(row[6]), 0);
  assert.equal(rows.filter(row => row[2] === "CREDITO").reduce((sum, row) => sum + Number(row[6]), 0), app.state.summary.totalCreditosCentavos);
  assert.equal(rows.filter(row => row[2] === "DEBITO").reduce((sum, row) => sum + Number(row[6]), 0), app.state.summary.totalDebitosCentavos);
  assert.equal(saldoCsv, app.state.summary.saldoCentavos);
  assert.equal(saldoCsv + app.state.boxes[0].saldoInicialCentavos, app.state.boxes[0].saldoAtualCentavos);
});

test("gaveta de lançamentos entrega os filtros à tela sem depender do texto do botão Buscar", async () => {
  const vm = require("node:vm");
  const file = fs.readFileSync(path.join(root, "js", "integro-filter-drawer.js"), "utf8");
  const seller = { id: "finVendedor", value: "" };
  const search = { id: "finBusca", value: "" };
  let used;
  const window = { IntegroFinanceiroUnificado: { readFilters: () => { used = [seller.value, search.value]; } } };
  const instrumented = file.replace("global.IntegroFilterDrawer={scan,close,apply,", "global.IntegroFilterDrawer={scan,close,apply,execute,");
  vm.runInNewContext(instrumented, {
    window,
    document: { readyState: "loading", addEventListener() {}, querySelectorAll: () => [] },
    requestAnimationFrame() {}
  });
  const source = { matches: () => false, querySelectorAll: () => [{ textContent: "searchBuscar" }] };
  await window.IntegroFilterDrawer.execute({ sources: [source] }, [
    { original: seller, initial: { value: "" }, value: { value: "qa-alfa" } },
    { original: search, initial: { value: "" }, value: { value: "despesa" } }
  ]);
  assert.deepEqual(used, ["qa-alfa", "despesa"]);
});

test("consulta administrativa não habilita estorno no detalhe nem no comando da tela", () => {
  const vm = require("node:vm");
  const window = {
    IntegroModuloUtils: { access: () => ({ perfil }), can: () => true }
  };
  let perfil = "administrativo";
  const code = financeiroUnificado.replace("  function canManageMovements()", "  global.canReverseLedger = canReverseLedger;\n  function canManageMovements()");
  vm.runInNewContext(code, { window, document: { addEventListener() {} } });
  assert.equal(window.canReverseLedger(), false);
  perfil = "master_local";
  assert.equal(window.canReverseLedger(), true);
  assert.match(financeiroUnificado, /const canReverse = canReverseLedger\(\)/);
  assert.match(financeiroUnificado, /if \(!canReverseLedger\(\) \|\| state\.locks\.has/);
});

test("detalhe da conciliação histórica mostra o caixa gravado separado do saldo dos lançamentos", async () => {
  const vm = require("node:vm");
  let dados;
  const foto = { caixaFinalEsperadoCentavos: 13300 };
  const window = {
    IntegroModuloUtils: {
      db: () => ({}), tenant: () => "tenant_1", detailsHtml: valor => { dados = valor; return ""; },
      esc: String, moneyCents: valor => (valor/100).toLocaleString("pt-BR", {style:"currency",currency:"BRL"}), access: () => ({ perfil: "master_local" }), openDrawer() {}
    },
    IntegroFinanceiroOperacional: {
      reconciliarLedgerCaixaSomenteLeitura: async () => ({
        saldoCaixaCentavos: 13299, saldoLedger: { saldoLedgerCentavos: 13300 },
        snapshot: foto, lancamentos: [{}, {}], divergencias: [{ tipo: "CAIXA_DIFERENTE_DO_LEDGER" }]
      })
    }
  };
  vm.runInNewContext(financeiroUnificado, { window, document: { addEventListener() {} } });
  const ui = window.IntegroFinanceiroUnificado;
  ui.state.boxes = [{ id: "qa-caixa-antigo", status: "FECHADO", saldoAtual: 132.99 }];
  await ui.openBox("qa-caixa-antigo");
  assert.match(dados["Saldo do caixa"], /R\$\s*132,99/);
  assert.match(dados["Saldo dos lançamentos"], /R\$\s*133,00/);
  assert.match(dados["Diferença (caixa menos lançamentos)"], /-R\$\s*0,01/);
});

test("diagnóstico distingue valor informado de zero e de fechamento que não existe", async () => {
  const vm = require("node:vm");
  let html;
  let result;
  const window = {
    IntegroModuloUtils: {
      db: () => ({}), tenant: () => "tenant_1", detailsHtml: () => "",
      moneyCents: valor => (valor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
      upper: valor => String(valor).toUpperCase(), esc: String, access: () => ({ perfil: "master_local" }),
      openDrawer: (_titulo, _subtitulo, corpo) => { html = corpo; }
    },
    IntegroFinanceiroOperacional: { reconciliarLedgerCaixaSomenteLeitura: async () => result }
  };
  vm.runInNewContext(financeiroUnificado, { window, document: { addEventListener() {} } });
  const ui = window.IntegroFinanceiroUnificado;
  ui.state.boxes = [{ id: "historico", status: "FECHADO" }];
  result = {
    fechamentoHistorico: { saldoEsperadoCentavos: 13300, saldoInformadoCentavos: 0 },
    divergencias: []
  };
  await ui.openBox("historico");
  assert.match(html, /Valor esperado: <strong>R\$\s*133,00/);
  assert.match(html, /Valor informado: <strong>R\$\s*0,00/);
  assert.match(html, /Diferença \(informado menos esperado\): <strong>-R\$\s*133,00/);
  assert.match(html, /Revisar comprovantes/);
  assert.doesNotMatch(html, /class="unified-badge ok">Conferido/);
  result = {
    saldoCaixaCentavos: 13300, saldoLedger: {saldoLedgerCentavos: 13300},
    fechamentoHistorico: { saldoEsperadoCentavos: 13300, saldoInformadoCentavos: 13299, situacaoDiferenca:"ACEITA_COMPROVADA" },
    divergencias: []
  };
  await ui.openBox("historico");
  assert.match(html, />Divergência aceita<\/span>/);
  assert.doesNotMatch(html, /class="unified-badge ok">Conferido/);
  result = {
    fechamentoHistorico: { saldoEsperadoCentavos: null, saldoInformadoCentavos: null },
    divergencias: [{ tipo: "FECHAMENTO_HISTORICO_AUSENTE" }]
  };
  await ui.openBox("historico");
  assert.match(html, /Valor informado: <strong>Não registrado/);
  assert.match(html, /Registro de fechamento não encontrado/);
  assert.doesNotMatch(html, /class="unified-badge ok">Conferido/);
});

test("gaveta de ingresso identifica a equipe de cada caixa e não oferece registros excluídos ou inativos",async()=>{
 const vm=require("node:vm");
 let html="",notices=[],calls=[];
 const fields={finMovCaixa:{value:"inativo"},finMovTipo:{value:"INGRESSO"},finMovCategoria:{value:"cat"},finMovValor:{value:"30"},finMovObservacao:{value:""}};
 const document={getElementById:id=>fields[id]||null,addEventListener(){}};
 const window={document,IntegroModuloUtils:{access:()=>({perfil:"master_local"}),tenant:()=>"a",user:()=>({authUid:"gestor"}),
   upper:v=>String(v||"").toUpperCase(),esc:v=>String(v??""),notify:(message)=>notices.push(message),
   openDrawer:(_title,_sub,body)=>{html=body;},closeDrawer(){}},
   IntegroFinanceiroOperacional:{criarLancamentoFinanceiroTransacional:async p=>{calls.push(p);return {ok:true};}}};
 vm.runInNewContext(financeiroUnificado,{window,document,console,setTimeout:()=>0});
 const ui=window.IntegroFinanceiroUnificado;
 ui.state.teams=[{id:"n",nome:"Norte"},{id:"s",nome:"Sul"}];
 ui.state.boxes=[
  {id:"caixa-n",equipeId:"n",vendedorNome:"Vendedor 1",status:"ABERTO",ativo:true,dataOperacional:"2026-12-22"},
  {id:"caixa-s",equipeId:"s",vendedorNome:"Vendedor 2",status:"REABERTO",ativo:true,dataOperacional:"2026-12-22"},
  {id:"inativo",equipeId:"n",vendedorNome:"Vendedor inativo",status:"ABERTO",ativo:false},
  {id:"excluido",equipeId:"s",vendedorNome:"Vendedor excluído",status:"ABERTO",excluido:true}];
 ui.state.categories=[{id:"cat",nome:"Caixa",tipo:"INGRESSO",ativo:true}];
 ui.openNewMovement();
 assert.match(html,/Norte • Vendedor 1 • 2026-12-22 • ABERTO/);
 assert.match(html,/Sul • Vendedor 2 • 2026-12-22 • REABERTO/);
 assert.doesNotMatch(html,/value="inativo"|value="excluido"/);
 await ui.saveMovement();
 assert.equal(calls.length,0);
 assert.match(notices.at(-1),/caixa precisa estar ativo/);
});

test("rota Lançamentos do caixa do Master Local corrige destino pela nova função, com confirmação", async()=>{
  const vm=require("node:vm");
  let role="master_local",drawer="",calls=[],notices=[];
  const fields={finCorrectBox:{value:"destino"},finCorrectReason:{value:"Ingresso no caixa errado"},finCorrectConfirm:{checked:false},finCorrectPreview:{textContent:""}};
  const document={getElementById:id=>fields[id]||null,addEventListener(){}};
  const window={document,IntegroModuloUtils:{access:()=>({perfil:role}),tenant:()=> "tenant-a",user:()=>({authUid:"master"}),can:()=>true,upper:v=>String(v||"").toUpperCase(),esc:v=>String(v||""),moneyCents:v=>String(v),detailsHtml:()=>"",openDrawer:(t,s,html)=>{drawer=html;},closeDrawer(){},notify:(m,s)=>notices.push({m,s})},IntegroFinanceiroOperacional:{corrigirDestinoIngresso:async p=>{calls.push(p);return {ok:true};}}};
  vm.runInNewContext(financeiroUnificado,{window,document,console,setTimeout(){}});
  const ui=window.IntegroFinanceiroUnificado,day="2026-12-20";
  ui.state.entries=[{id:"ingresso",caixaId:"origem",dataOperacional:day,valorCentavos:30000,tipoLancamento:"INGRESSO",natureza:"CREDITO",origem:"INGRESSO",criadoPorCargo:"MASTER_LOCAL",statusLancamento:"CONFIRMADO"}];
  const b=(id,uid,tenant,date,status,saldo)=>({id,vendedorAuthUid:uid,vendedorId:uid,clientePlataformaId:tenant,dataOperacional:date,status,saldoAtualCentavos:saldo,equipeId:"norte"});
  ui.state.boxes=[b("origem","usuario-a","tenant-a",day,"ABERTO",34000),b("destino","usuario-b","tenant-a",day,"ABERTO",-2000),b("outra-data","usuario-c","tenant-a","2026-12-19","ABERTO",0),b("outra-empresa","usuario-d","tenant-b",day,"ABERTO",0),b("fechado","usuario-e","tenant-a",day,"FECHADO",0)];
  ui.state.users=[{authUid:"usuario-a",nome:"Origem QA"},{authUid:"usuario-b",nome:"Destino QA"}];ui.state.teams=[{id:"norte",nome:"Norte"}];
  ui.openEntry("ingresso");assert.match(drawer,/Corrigir caixa de destino/);
  ui.openCorrectDestination("ingresso");assert.match(drawer,/Destino QA/);assert.doesNotMatch(drawer,/outra-data|outra-empresa|fechado/);
  fields.finCorrectConfirm.checked=true;ui.previewDestination("ingresso");assert.equal(fields.finCorrectConfirm.checked,false);assert.match(fields.finCorrectPreview.textContent,/34000 → 4000/);assert.match(fields.finCorrectPreview.textContent,/-2000 → 28000/);
  await ui.correctDestination("ingresso");assert.equal(calls.length,0);
  fields.finCorrectConfirm.checked=true;await ui.correctDestination("ingresso");assert.equal(calls.length,1);
  assert.equal(calls[0].caixaDestinoId,"destino");assert.equal(calls[0].saldoOrigemEsperadoCentavos,34000);assert.equal(calls[0].saldoDestinoEsperadoCentavos,-2000);assert.equal(calls[0].valorCentavos,30000);
  role="gerente";ui.openEntry("ingresso");assert.doesNotMatch(drawer,/Corrigir caixa de destino/);await ui.correctDestination("ingresso");assert.equal(calls.length,1);
});

test("diagnóstico comercial apresenta reais e mantém dados técnicos recolhidos; ausência não vira zero", async()=>{
  const vm=require("node:vm");
  let html="",dados,result;
  const window={IntegroModuloUtils:{db:()=>({}),tenant:()=>"tenant_1",access:()=>({perfil:"master_local"}),esc:String,upper:v=>String(v||"").toUpperCase(),
    detailsHtml:v=>{dados=v;return "<div>Resumo financeiro</div>";},
    moneyCents:v=>(v/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}),
    openDrawer:(_t,_s,b)=>{html=b;}},
    IntegroFinanceiroOperacional:{reconciliarLedgerCaixaSomenteLeitura:async()=>result}};
  vm.runInNewContext(financeiroUnificado,{window,document:{addEventListener(){}}});
  const ui=window.IntegroFinanceiroUnificado;
  ui.state.boxes=[{id:"caixa-qa",status:"ABERTO"}];
  result={saldoCaixaCentavos:260000,saldoLedger:{saldoLedgerCentavos:260000},lancamentos:[{}],divergencias:[]};
  await ui.openBox("caixa-qa");
  assert.match(dados["Saldo do caixa"],/R\$\s*2\.600,00/);
  assert.match(dados["Saldo dos lançamentos"],/R\$\s*2\.600,00/);
  assert.match(dados["Diferença (caixa menos lançamentos)"],/R\$\s*0,00/);
  assert.equal(dados["Situação"],"Aberto");
  assert.equal(dados["Lançamentos consultados"],1);
  assert.match(html,/unified-badge ok">Conferido/);
  assert.match(html,/<details[^>]*><summary>Referência do caixa/);
  result={saldoCaixaCentavos:0,lancamentos:[],divergencias:[]};
  await ui.openBox("caixa-qa");
  assert.match(dados["Saldo do caixa"],/R\$\s*0,00/);
  assert.equal(dados["Saldo dos lançamentos"],"Não registrado");
  assert.match(html,/Revisar comprovantes/);
  assert.doesNotMatch(html,/unified-badge ok">Conferido/);
  result={saldoCaixaCentavos:99,saldoLedger:{saldoLedgerCentavos:100},divergencias:[{tipo:"CAIXA_DIFERENTE_DO_LEDGER",caixaCentavos:99,ledgerCentavos:100}]};
  await ui.openBox("caixa-qa");
  assert.match(html,/Saldo gravado diferente dos lançamentos/);
  assert.match(html,/Saldo do caixa: <strong>R\$\s*0,99/);
  assert.match(html,/<details><summary>Referência de auditoria/);
  assert.doesNotMatch(html,/unified-badge ok">Conferido/);
});

test("fila de travas operacionais exige concessão explícita e só consulta quando a aba está visível",async()=>{
  const vm=require("node:vm");
  const start=financeiroUnificado.indexOf("  function canSeeLegacySalesApprovals()");
  const end=financeiroUnificado.indexOf("  function renderLegacySalesApprovals(",start);
  assert.ok(start>=0&&end>start);
  let perfil="gerente",permissoes={},active=false,calls=0,context="uid-a:tenant-a";
  const state={activeTab:"resumo",users:[],teams:[]};
  const panel={isConnected:true,textContent:"",innerHTML:""};
  const sandbox={
    U:()=>({access:()=>({perfil}),can:()=>true,user:()=>({permissoes}),tenant:()=>"tenant-a"}),
    canApproveRequests:()=>true,context:()=>context,state,document:{getElementById:()=>({classList:{contains:()=>active}})},
    operationalApprovalCall:async()=>{calls++;return {ok:true,clientePlataformaId:"tenant-a",itens:[]};},
    empty:message=>message,global:{}
  };
  vm.runInNewContext(financeiroUnificado.slice(start,end),sandbox);
  assert.equal(sandbox.canSeeLegacySalesApprovals(),true,"não retirar fluxo legado");
  assert.equal(sandbox.canSeeOperationalApprovals(),false,"cargo padrão não basta para travas");
  state.activeTab="aprovacoes";active=true;
  await sandbox.renderOperationalApprovals(panel,{});
  assert.equal(calls,0);
  permissoes={solicitacoes:{aprovar:true}};
  assert.equal(sandbox.canSeeOperationalApprovals(),true);
  state.activeTab="resumo";await sandbox.renderOperationalApprovals(panel,{});
  state.activeTab="aprovacoes";active=false;await sandbox.renderOperationalApprovals(panel,{});
  assert.equal(calls,0,"não consultar aba que não está aberta");
  active=true;await sandbox.renderOperationalApprovals(panel,{});
  assert.equal(calls,1);assert.match(panel.innerHTML,/Nenhuma solicitação por limite/);
  perfil="auditor";assert.equal(sandbox.canSeeOperationalApprovals(),false);
  perfil="master_local";permissoes={};assert.equal(sandbox.canSeeOperationalApprovals(),true);
});

test("aceite de divergência encerrada usa callable oficial, exige justificativa e não duplica", async () => {
  const vm=require("node:vm");
  const trecho=financeiroUnificado.slice(financeiroUnificado.indexOf("  function divergenceAccepted("),financeiroUnificado.indexOf("  function renderDivergences("));
  const action=financeiroUnificado.slice(financeiroUnificado.indexOf("  async function acceptDivergence("),financeiroUnificado.indexOf("  async function regularize("));
  const U=()=>({upper:v=>String(v??"").toUpperCase(),access:()=>({perfil:"master_local"}),tenant:()=>"demo",user:()=>({}),notify:()=>{}});
  const box={id:"box",status:"DIVERGENTE",ativo:false,fechado:true};
  let calls=0,input,reason="";
  const state={boxes:[box],locks:new Set()};
  const global={IntegroCaixa:{registrarTratamentoDivergenciaCaixa:async payload=>{calls++;input=payload;return {statusTratamento:"ACEITA"}}}};
  const api=vm.runInNewContext(trecho+action+";({acceptDivergence,canAcceptBox,divergentBoxes})",{U,state,global,document:{getElementById:id=>id==="finAceiteDivergenciaMotivo"?{value:reason}:null},context:()=>"same",load:async()=>{},can:()=>false,Date});
  assert.equal(api.canAcceptBox(box),true);
  await api.acceptDivergence("box");assert.equal(calls,0);
  reason="Saldo fictício confirmado";
  await api.acceptDivergence("box");assert.equal(calls,1);
  assert.equal(input.decisao,"ACEITAR_DIVERGENCIA");
  assert.equal(input.justificativa,reason);
  assert.equal(input.valorCentavos,undefined);
  assert.equal(api.canAcceptBox({...box,regularizacaoFinanceiraId:"existing"}),false);
  Object.assign(box,{divergenciaAceita:true,statusTratamentoDivergencia:"ACEITA",tratamentoDivergenciaId:"tratamento"});
  assert.equal(api.divergentBoxes().length,0);
  await api.acceptDivergence("box");assert.equal(calls,1);
});

test("movimentação em lote exige confirmação, mostra resultado por caixa e reutiliza operação após resposta perdida",async()=>{
 const vm=require("node:vm"),calls=[],notices=[];
 const fields={finMovCaixa:{selectedOptions:[{value:"n"},{value:"s"}]},finMovTipo:{value:"INGRESSO"},finMovCategoria:{value:"cat"},finMovValor:{value:"30"},finMovObservacao:{value:"aporte"},finBulkPreview:{},finBulkResults:{},finBulkConfirm:{},finBulkAccepted:{checked:false},finBulkClose:{},finBulkReview:{}};
 const document={getElementById:id=>fields[id]||null,addEventListener(){}};
 let fail=true;
 const window={document,IntegroModuloUtils:{access:()=>({perfil:"master_local"}),tenant:()=>"tenant",user:()=>({authUid:"gestor"}),upper:v=>String(v||"").toUpperCase(),esc:v=>String(v??""),moneyCents:v=>"R$ "+v/100,notify:(m,s)=>notices.push([m,s])},IntegroFinanceiroOperacional:{criarLancamentoFinanceiroTransacional:async p=>{calls.push(p);if(p.caixaId==="s"&&fail)throw Error("Resposta perdida");return {ok:true};}}};
 vm.runInNewContext(financeiroUnificado,{window,document,console,setTimeout:()=>0});const ui=window.IntegroFinanceiroUnificado;
 ui.state.boxes=[{id:"n",status:"ABERTO",equipeNome:"Norte"},{id:"s",status:"REABERTO",equipeNome:"Sul"}];ui.state.categories=[{id:"cat",nome:"Aporte",tipo:"INGRESSO"}];
 ui.reviewBulkMovement();assert.match(fields.finBulkPreview.innerHTML,/Total R\$ 60/);
 await ui.confirmBulkMovement();assert.equal(calls.length,0);
 fields.finBulkAccepted.checked=true;await ui.confirmBulkMovement();assert.equal(calls.length,2);
 assert.match(fields.finBulkResults.innerHTML,/1 de 2 respostas confirmadas/);assert.match(fields.finBulkResults.innerHTML,/Lote incompleto/);
 fail=false;await ui.confirmBulkMovement();assert.equal(calls.length,3);assert.equal(calls[2].caixaId,"s");assert.equal(calls[2].operacaoId,calls[1].operacaoId);assert.notEqual(calls[0].operacaoId,calls[1].operacaoId);assert.match(fields.finBulkResults.innerHTML,/2 de 2/);
 assert.ok(calls.every(p=>p.valorCentavos===3000&&p.clientePlataformaId==="tenant"));
});

test("conferência imutável é atômica, idempotente e não modifica caixas nem expõe outra equipe",async()=>{
 const {conferenciaCaixa}=require("../functions/cash-conference"),day=require("../functions/financial-core").hojeSP();
 const docs=new Map(),put=(p,d)=>docs.set(p,d);
 const user=(uid,role,team,permissions={})=>({authUid:uid,clientePlataformaId:"tenant",tipoUsuario:role,acessoLiberado:true,ativo:true,equipeId:team,nome:uid,usarPermissoesPersonalizadas:true,permissoesUsuario:{caixas:permissions}});
 put("usuarios/master",user("master","master_local",""));put("usuarios/sup",user("sup","supervisor","n",{ver:true,fechar:true}));put("usuarios/read",user("read","supervisor","n",{ver:true,fechar:false}));
 put("caixas/n",{clientePlataformaId:"tenant",equipeId:"n",dataOperacional:day,saldoAtualCentavos:1234});put("caixas/s",{clientePlataformaId:"tenant",equipeId:"s",dataOperacional:day,saldoAtualCentavos:5678});put("caixas/out",{clientePlataformaId:"outro",equipeId:"n",dataOperacional:day});
 const ref=path=>({path,id:path.split("/").at(-1),get:async()=>({exists:docs.has(path),id:path.split("/").at(-1),data:()=>docs.get(path)})});
 const query=(name,filters=[])=>({doc:id=>ref(name+"/"+id),where:(key,op,value)=>query(name,[...filters,[key,op,value]]),limit(){return this;},get:async()=>{const paths=[...docs.keys()].filter(p=>p.startsWith(name+"/")&&filters.every(([k,op,v])=>op==="=="?docs.get(p)[k]===v:op===">="?docs.get(p)[k]>=v:op==="<="?docs.get(p)[k]<=v:false));return {size:paths.length,docs:paths.map(p=>({id:p.split("/").at(-1),data:()=>docs.get(p)}))};}});
 const db={collection:name=>query(name),runTransaction:async cb=>{const pending=[];const result=await cb({get:r=>r.get(),set:(r,d)=>pending.push([r.path,d])});for(const [p,d] of pending)put(p,d);return result;}};
 const deps={db,admin:{firestore:{FieldValue:{serverTimestamp:()=>"ts"}}},functions:{https:{HttpsError:class extends Error{constructor(c,m){super(m);this.code=c;}}}}};
 const input={acaoConferenciaCaixa:"REGISTRAR",inicio:day,fim:day,caixasIds:["n","s"],operacaoId:"unique123",observacoes:"Ajuste recomendado"};
 const call=(uid,p)=>conferenciaCaixa(deps,p,{auth:{uid}});
 await assert.rejects(call("sup",input),/fora da empresa/);await assert.rejects(call("read",{...input,caixasIds:["n"]}),/Sem permissão/);await assert.rejects(call("master",{...input,caixasIds:["out"]}),/fora da empresa/);
 const result=await call("master",input);assert.equal(result.quantidade,2);assert.equal((await call("master",input)).grupoId,result.grupoId);
 assert.equal([...docs.keys()].filter(k=>k.startsWith("conferencias_caixa/")).length,2);assert.equal([...docs.keys()].filter(k=>k.startsWith("logs/")).length,2);
 assert.equal(docs.get("caixas/n").saldoAtualCentavos,1234);assert.equal(docs.get("caixas/s").saldoAtualCentavos,5678);
 await assert.rejects(call("master",{...input,observacoes:"alterado"}),/já utilizado/);
 const history=await call("sup",{acaoConferenciaCaixa:"LISTAR",inicio:day,fim:day});assert.equal(history.rows.length,1);assert.equal(history.rows[0].caixaId,"n");assert.doesNotMatch(history.rows[0].observacoes,/Ajuste recomendado/);
 const full=await call("master",{acaoConferenciaCaixa:"LISTAR",inicio:day,fim:day});assert.equal(full.rows.length,2);assert.equal(full.rows[0].observacoes,"Ajuste recomendado");
});
