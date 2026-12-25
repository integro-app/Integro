const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

const helperSource = read("js/services/movement-view-service.js");
const master = read("master-local.html");
const vendor = read("js/vendedor-unificado.js");
const financial = read("js/services/financial-operations.js");
const navigation = read("js/unified-navigation.js");

function helper() {
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(helperSource, sandbox, { filename: "movement-view-service.js" });
  return sandbox.window.IntegroMovimentacoesView;
}

test("tipo oficial do ledger prevalece sobre categoria e natureza", () => {
  const view = helper();
  const expense = {
    tipoLancamento: "GASTO",
    categoriaNome: "Alimentação",
    categoria: "Alimentação",
    natureza: "DEBITO",
    statusLancamento: "CONFIRMADO",
    valorCentavos: 5000,
    dataOperacional: "2026-08-05"
  };
  assert.equal(view.type(expense), "GASTO");
  assert.equal(view.dateISO(expense), "2026-08-05");
  assert.equal(view.value(expense), 50);
  assert.equal(view.isEffective(expense), true);
});

test("datas operacionais e locais confirmadas entram no período do dashboard", () => {
  const view = helper();
  const entries = [
    { id: "a", tipoLancamento: "GASTO", valorCentavos: 5000, dataOperacional: "2026-08-05", statusLancamento: "CONFIRMADO" },
    { id: "b", tipoLancamento: "RETIRADA", valorCentavos: 2000, criadoEmTexto: "2026-08-05T14:00:00-03:00", statusLancamento: "CONFIRMADO" },
    { id: "c", tipoLancamento: "GASTO", valorCentavos: 9000, dataOperacional: "2026-08-04", statusLancamento: "CONFIRMADO" }
  ];
  const day = view.entriesByType(entries, ["GASTO", "RETIRADA"], { inicio: "2026-08-05", fim: "2026-08-05" });
  assert.deepEqual(day.map(item => item.id), ["a", "b"]);
  assert.equal(view.sum(day), 70);
});

test("dashboard usa o ledger para gasto, retirada, venda e pagamento", () => {
  assert.match(master, /movement-view-service\.js\?v=20260805-dashboard-caixa-v8/);
  assert.match(master, /movimentosLedgerPorTipo\(\["GASTO","RETIRADA"\]/);
  assert.match(master, /movimentosLedgerPorTipo\("PAGAMENTO"/);
  assert.match(master, /movimentosLedgerPorTipo\("VENDA"/);
  assert.match(master, /item\?\.dataOperacional/);
  assert.match(master, /item\?\.criadoEmTexto/);
});

test("movimento confirmado atualiza State e dispara atualização imediata da interface", () => {
  assert.match(vendor, /State\.setLancamentosFinanceiros/);
  assert.match(vendor, /integro-operacoes-tempo-real-atualizadas/);
  assert.match(vendor, /localConfirmado: true/);
  assert.match(vendor, /equipeId: texto\(caixa\.equipeId[\s\S]*usuario\.equipesIds\?\.\[0\]/);
});

test("payload oficial grava vínculos de vendedor e equipe em toda movimentação", () => {
  assert.match(financial, /vendedorNome: texto\(entrada\.vendedorNome/);
  assert.match(financial, /equipeId: texto\(entrada\.equipeId[\s\S]*usuario\.equipesIds\?\.\[0\]/);
  assert.match(financial, /equipeNome: texto\(entrada\.equipeNome/);
  assert.match(financial, /supervisorId:/);
  assert.match(financial, /gerenteId:/);
});

test("menu Movimentações aparece para perfis hierárquicos e abre o ledger", () => {
  assert.match(navigation, /\["gerente", "financeiro", "administrativo", "supervisor", "auditor"\]/);
  assert.match(navigation, /abrirFinanceiroOperacional\("lancamentos"/);
  assert.match(navigation, /id: "movimentacoes", rotulo: "Movimentações"/);
  assert.match(navigation, /\["gerente", "financeiro", "administrativo", "supervisor", "auditor"\]\.includes\(perfilAtual\)/);
});

test("resumo e KPI compartilham data operacional, centavos e vendas válidas", () => {
  const date = "2026-12-13";
  const venda = (id, extra) => ({ id, clientePlataformaId: "tenant-a", statusVenda: "ATIVA", valorTotalVendaCentavos: 3000, ...extra });
  let vendas = [
    venda("operacional-hoje", { dataOperacional: date, dataVenda: "2026-12-12" }),
    venda("operacional-ontem", { dataOperacional: "2026-12-12", dataVenda: date, valorTotalVendaCentavos: 7000 }),
    venda("legada-hoje", { data: date, valorTotalVendaCentavos: 105 }),
    venda("cancelada", { dataOperacional: date, statusVenda: "CANCELADA" }),
    venda("outro-tenant", { dataOperacional: date, clientePlataformaId: "tenant-b" })
  ];
  const metrics = require("../js/services/master-local-metrics");
  const cells = new Map();
  const document = {
    addEventListener() {}, getElementById(id) {
      if (!cells.has(id)) cells.set(id, { innerText: "", innerHTML: "" });
      return cells.get(id);
    }, querySelector() { return null; }, querySelectorAll() { return []; }
  };
  const State = { getUsuario: () => ({ authUid: "gestor-a" }), getTenantId: () => "tenant-a", getVendas: () => vendas };
  const context = { State, document, moeda: n => n.toFixed(2), window: { IntegroMasterLocalMetrics: { ...metrics, hojeSP: () => date, calcular: payload => metrics.calcular(payload, date) } } };
  vm.runInNewContext(read("js/vendas.js"), context, { filename: "vendas.js" });
  vm.runInNewContext(read("js/master-local.js"), context, { filename: "master-local.js" });
  context.renderDashboardMasterLocal();
  assert.equal(cells.get("kpiVendasHoje").innerText, "31.05");
  assert.doesNotThrow(() => context.renderResumoVendas(), "os dois scripts compartilham a página");
  const summary = cells.get("resumoVendas").innerHTML;
  assert.match(summary, /Vendas carregadas<\/small><strong>4<\/strong><small>Hoje: 2 · 31\.05<\/small>/);
  assert.match(summary, /Valor emprestado/);
  vendas = [venda("ontem", { dataOperacional: "2026-12-12", dataVenda: date })];
  context.renderDashboardMasterLocal();
  context.renderResumoVendas();
  assert.equal(cells.get("kpiVendasHoje").innerText, "0.00");
  assert.match(cells.get("resumoVendas").innerHTML, /Hoje: 0 · 0\.00/);
});

test("KPI ativo usa data operacional e centavos na ausência do ledger, e preserva o ledger", () => {
  const metricas = require("../js/services/master-local-metrics");
  const pagina = nome => {
    const inicio = master.indexOf(`  function ${nome}(`);
    const fim = master.indexOf("\n  }", inicio);
    assert.ok(inicio >= 0 && fim > inicio);
    return master.slice(inicio, fim + 4);
  };
  let ledger = [];
  const hoje = "2026-12-13";
  const vendas = [
    { id:"hoje", dataOperacional:hoje, dataVenda:"2026-12-12", valorTotalVendaCentavos:3105, valorEmprestado:25, clienteId:"a" },
    { id:"ontem", dataOperacional:"2026-12-12", dataVenda:hoje, valorTotalVendaCentavos:7000, valorEmprestado:30, clienteId:"b" }
  ];
  const ctx = vm.createContext({
    window:{IntegroMasterLocalMetrics:metricas},
    cache:()=>vendas, movimentosLedgerPorTipo:()=>ledger, isCancelado:()=>false,
    usarEscopoCaixaAtual:()=>false, estaNoPeriodo:(data,periodo)=>data>=periodo.inicio && data<=periodo.fim,
    dateISO:d=>d.dataVenda, valorVenda:v=>v.valorEmprestado, valorLancamentoDashboard:l=>l.valor,
    clienteIdOf:v=>v.clienteId
  });
  for (const nome of ["itemNoEscopoDashboard","vendasNoPeriodo"]) vm.runInContext(pagina(nome),ctx);
  const periodo={inicio:hoje,fim:hoje};
  assert.equal(ctx.vendasNoPeriodo(periodo).total,31.05);
  assert.equal(ctx.vendasNoPeriodo(periodo).vendas[0].id,"hoje");
  vendas.push({id:"legado",dataVenda:hoje,valorTotal:"7,50",clienteId:"c"});
  assert.equal(ctx.vendasNoPeriodo(periodo).total,38.55);
  ledger=[{id:"l1",valor:25}];
  assert.equal(ctx.vendasNoPeriodo(periodo).fonte,"ledger");
  assert.equal(ctx.vendasNoPeriodo(periodo).total,25);
});

test("Caixa do dia permanece distinto dos caixas anteriores ainda abertos",()=>{
 const m=require("../js/services/master-local-metrics");
 const date="2026-12-25",old="2026-12-24";
 const base=[
  {id:"aberto",clientePlataformaId:"a",status:"ABERTO",dataOperacional:old,saldoAtualCentavos:30000},
  {id:"reaberto",clientePlataformaId:"a",status:"REABERTO",dataOperacional:old,ativo:true,fechadoEm:old,saldoAtualCentavos:5000},
  {id:"hoje",clientePlataformaId:"a",status:"ABERTO",dataOperacional:date,saldoAtualCentavos:200000},
  {id:"fechado",clientePlataformaId:"a",status:"FECHADO",dataOperacional:old},
  {id:"externo",clientePlataformaId:"b",status:"ABERTO",dataOperacional:old}
 ];
 assert.deepEqual(m.caixasAbertosAnteriores({tenantId:"a",caixas:base,hoje:date}).map(c=>c.id),["aberto","reaberto"]);
 const html=read("master-local.html");
 assert.match(html,/function caixasAbertosNoPeriodo\(periodo=periodoAtual\(\)\)[\s\S]*estaNoPeriodo\(caixaDataISO\(c\), periodo\)/);
 assert.match(html,/id="kpiCaixasAntigosAviso"[^>]*hidden/);
 assert.match(html,/const antigas=pendenciasCaixasAnteriores\(\)/);
 assert.match(html,/Nenhum saldo desses caixas foi incluído no total de hoje/);
});
