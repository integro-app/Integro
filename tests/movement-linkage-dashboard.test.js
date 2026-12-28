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
  assert.match(master, /movimentosLedgerPorTipo\(\["GASTO","RETIRADA","RECOLHIMENTO"\]/);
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
  for (const nome of ["dataMovimentoDashboard","itemNoEscopoDashboard","vendasNoPeriodo"]) vm.runInContext(pagina(nome),ctx);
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
 assert.match(html,/function caixasAbertosNoPeriodo\(periodo=periodoAtual\(\)\)[\s\S]*selecaoCaixasDashboard\(periodo,false\)/);
 assert.match(html,/id="kpiCaixasAntigosAviso"[^>]*hidden/);
 assert.match(html,/const antigas=pendenciasCaixasAnteriores\(\)/);
 assert.match(html,/Nenhum saldo desses caixas foi incluído no total de hoje/);
});

test("dashboard: venda registrada no dia 25 em caixa operacional de 22 não aparece no dia 25",()=>{
  const M=require("../js/services/master-local-metrics");
  const extract=name=>{
    const start=master.indexOf("  function "+name+"(",master.indexOf('<script id="integro-dashboard-fase5-dados-reais-js">'));
    const end=master.indexOf("\n  }",start);
    assert.ok(start>=0&&end>start);
    return master.slice(start,end+4);
  };
  const today={inicio:"2026-12-25",fim:"2026-12-25"},old={inicio:"2026-12-22",fim:"2026-12-22"};
  const caixaOld={id:"caixa_empresa_1_seller_1_2026-12-22",clientePlataformaId:"empresa_1",dataOperacional:old.inicio,status:"FECHADO",vendedorId:"seller_1"};
  const sale={id:"venda1",clientePlataformaId:"empresa_1",caixaId:caixaOld.id,vendedorId:"seller_1",dataVenda:today.inicio,valorTotalVendaCentavos:330000};
  let cacheCaixas=[caixaOld],ledger=[];
  const ctx=vm.createContext({window:{IntegroMasterLocalMetrics:M},cache:n=>n==="caixas"?cacheCaixas:[sale],
    idOf:x=>x.id,tenantOf:x=>x.clientePlataformaId,tenantPrincipal:()=>"empresa_1",caixaDataISO:x=>M.diaCaixa(x),
    isoLocal:()=>"",toDate:()=>null,usarEscopoCaixaAtual:()=>false,estaNoPeriodo:(d,p)=>d>=p.inicio&&d<=p.fim,
    movimentosLedgerPorTipo:(_,p)=>ledger.filter(x=>ctx.itemNoEscopoDashboard(x,p)),isCancelado:()=>false,
    valorVenda:x=>x.valorTotalVendaCentavos/100,valorLancamentoDashboard:x=>x.valorCentavos/100,clienteIdOf:()=>"cliente1"});
  for(const name of ["dataMovimentoDashboard","itemNoEscopoDashboard","vendasNoPeriodo"])vm.runInContext(extract(name),ctx);
  assert.equal(ctx.vendasNoPeriodo(today).total,0);
  assert.equal(ctx.vendasNoPeriodo(old).total,3300);
  ledger=[{...sale,id:"lancamento",dataOperacional:today.inicio,valorCentavos:330000}];
  assert.equal(ctx.vendasNoPeriodo(today).total,0);
  assert.equal(ctx.vendasNoPeriodo(old).total,3300);
  assert.equal(ctx.vendasNoPeriodo(old).fonte,"ledger");
  cacheCaixas=[];
  assert.equal(ctx.dataMovimentoDashboard(sale),old.inicio,"ID canônico confirma data quando histórico não está no cache");
  assert.equal(ctx.dataMovimentoDashboard({...sale,caixaId:"caixa_desconhecido"}),"","não imputar data de venda a caixa desconhecido");
});

test("dashboard: observador de caixas substitui fotografia vazia com saldo confirmado sem contar histórico ou outro tenant",()=>{
  const M=require("../js/services/master-local-metrics");
  const a=master.indexOf("  const caixasLiveDashboard=");
  const b=master.indexOf("  async function confirmarCaixasAbertosDashboard(",a);
  const source=master.slice(a,b);
  const start=master.indexOf("  function fonteCaixasAbertosDashboard(");
  const end=master.indexOf("  function pendenciasCaixasAnteriores(",start);
  let ativo=true,tenant="empresa-a",uid="admin-a",updates=0,stops=0;
  const callbacks=new Map();
  const box=(id,status,valor,day="2026-12-25",t="empresa-a")=>({id,status,ativo:true,clientePlataformaId:t,dataOperacional:day,saldoAtualCentavos:valor});
  const win={IntegroRuntime:{contextoValidado:()=>true,permiteConsultaAmpla:()=>true},IntegroMasterLocalMetrics:M,
    __integroDashboardRealData:{tenantId:tenant,authUid:uid,caixasAbertosConfirmados:[],caixasAbertosConferencia:"CONFIRMADA"}};
  const q={where(field,op,v){assert.equal(field,"clientePlataformaId");assert.equal(v,tenant);return this;},limit(){return this;},onSnapshot(_,cb){callbacks.set("ALL",cb);return ()=>stops++;}};
  const ctx=vm.createContext({window:win,LOG_PREFIX:"dashboard",console:{warn(){}},tenantPrincipal:()=>tenant,authUid:()=>uid,role:()=>"MASTER_LOCAL",currentUser:()=>({authUid:uid,clientePlataformaId:tenant}),arr:x=>Array.isArray(x)?x:[],isVendedor:()=>false,
    byId:()=>({classList:{contains:()=>ativo}}),db:()=>({collection:()=>Object.create(q)}),COLLECTIONS:{caixas:["caixas"]},CACHES:{caixas:"caixasCache"},sincronizarPeriodoPadraoGerencial:()=>false,
    dadosDoEstadoPorEscopo:()=>({equipes:[],usuarios:[]}),computeAllowedEquipes:()=>[],idOf:c=>c.id,norm:v=>String(v),
    nomeEquipe:()=>"",tenantOf:c=>c.clientePlataformaId,userCanSeeRecord:c=>c.clientePlataformaId===tenant,
    mesclarRegistrosDashboard:(...ls)=>Array.from(new Map(ls.flat().map(x=>[x.id,x])).values()),updateCards:()=>updates++,
    exibirAvisoCaixasAnteriores:()=>{},cache:()=>[],belongsTenant:c=>c.clientePlataformaId===tenant,
    periodoAtual:()=>({inicio:"2026-12-25",fim:"2026-12-25"}),
    addDays:(iso,n)=>new Date(Date.parse(iso+"T12:00:00Z")+n*86400000).toISOString().slice(0,10),
    caixaDataISO:c=>M.diaCaixa(c),estaNoPeriodo:(d,p)=>d>=p.inicio&&d<=p.fim});
  vm.runInContext(source+master.slice(start,end),ctx);
  ctx.observarCaixasAbertosDashboard();
  const send=(status,items,fromCache=false)=>callbacks.get("ALL")({size:items.length,docs:items.map(item=>({id:item.id,data:()=>item})),metadata:{fromCache,hasPendingWrites:false}});
  send("ABERTO",[box("norte","ABERTO",0),box("sul","ABERTO",130000),box("externo","ABERTO",50000,"2026-12-25","empresa-b")],true);
  assert.equal(updates,0,"cache local não substitui leitura confirmada");
  send("ABERTO",[box("norte","ABERTO",0),box("sul","ABERTO",130000),box("antigo","ABERTO",40000,"2026-12-22"),box("externo","ABERTO",50000,"2026-12-25","empresa-b")]);
  assert.equal(updates,1);
  const day={inicio:"2026-12-25",fim:"2026-12-25"};
  assert.equal(ctx.caixasAbertosNoPeriodo(day).length,2);
  assert.equal(ctx.caixasAbertosNoPeriodo(day).reduce((s,c)=>s+c.saldoAtualCentavos,0),130000);
  send("ABERTO",[box("norte","ABERTO",0),box("sul","ABERTO",133000)]);
  assert.equal(ctx.caixasAbertosNoPeriodo(day).reduce((s,c)=>s+c.saldoAtualCentavos,0),133000);
  send("ALL",[box("norte","FECHADO",35800),box("sul","FECHADO",37200)]);
  assert.equal(ctx.selecaoCaixasDashboard(day,false).totalCentavos,73000,"fechar ambos não zera o consolidado");
  ativo=false;ctx.observarCaixasAbertosDashboard();assert.equal(stops,1);
  tenant="empresa-b";uid="admin-b";send("ABERTO",[box("sul","ABERTO",999999)]);
  assert.equal(ctx.fonteCaixasAbertosDashboard().length,0,"snapshot antigo nunca vaza para outra empresa");
});
