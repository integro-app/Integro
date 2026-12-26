"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const read=file=>fs.readFileSync(path.join(__dirname,"..",file),"utf8");
const metrics=require("../js/services/master-local-metrics");
const source=read("master-local.html").match(/<script id="integro-dashboard-fase5-dados-reais-js">([^]*?)<\/script>/)[1];
const today=metrics.hojeSP(), yesterday=metrics.hojeSP(Date.now()-86400000);
const money=v=>v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

function painel({vendas, clientes=[], caixas, perfil="master_local", dia=today}){
  const elements=Object.fromEntries(["dashboardDataInicio","dashboardDataFim","kpiCarteira","kpiCaixaAtual","kpiCaixaAtualSub","kpiCaixasAntigosAviso"]
    .map(id=>[id,{value:dia,dataset:{},style:{}}]));
  const window={usuarioLogado:{tipoUsuario:perfil,clientePlataformaId:"a",authUid:"uid-a"},State:{
    getVendas:()=>vendas,getClientes:()=>clientes,getCaixas:()=>caixas
  },IntegroMasterLocalMetrics:metrics};
  const document={getElementById:id=>elements[id],querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}};
  const ctx={window,document,firebase:{auth:()=>({currentUser:{uid:"uid-a"}})},localStorage:{getItem:()=>null},console,CustomEvent:class{},
    Intl,Date:class extends Date{constructor(...args){super(...(args.length?args:[today+"T12:00:00"]));}}};
  vm.runInNewContext(read("js/services/movement-view-service.js"),ctx);
  vm.runInNewContext(source,ctx);
  window.renderizarDashboardGerencialComCache();
  // O primeiro refresh inicializa o período padrão da sessão. A consulta
  // histórica representa a escolha do usuário após esta inicialização.
  elements.dashboardDataInicio.value=dia;
  elements.dashboardDataFim.value=dia;
  window.renderizarDashboardGerencialComCache();
  return elements;
}

test("Master Local usa carteira em aberto e soma caixas ativos pela data operacional",()=>{
  const vendas=[
    {clientePlataformaId:"a",equipeId:"a1",status:"ATIVA",saldoDevedorCentavos:9000,saldoDevedor:120},
    {clientePlataformaId:"a",equipeId:"a2",status:"ATIVA",saldoDevedor:75},
    {clientePlataformaId:"a",status:"QUITADA",saldoDevedorCentavos:40000},
    {clientePlataformaId:"a",status:"ESTORNADA",saldoDevedorCentavos:41000},
    {clientePlataformaId:"b",status:"ATIVA",saldoDevedorCentavos:71000}
  ];
  const caixas=[
    {id:"ontem1",clientePlataformaId:"a",equipeId:"a1",status:"FECHADO",dataCaixa:yesterday,carteiraFinal:195},
    {id:"hoje1",clientePlataformaId:"a",equipeId:"a1",status:"ABERTO",dataAbertura:yesterday,dataOperacional:today,saldoAtualCentavos:43000,calculado:400},
    {id:"hoje2",clientePlataformaId:"a",equipeId:"a2",status:"ABERTO",dataCaixa:today,saldoAtualCentavos:22500},
    {id:"arquivado",clientePlataformaId:"a",status:"ABERTO",ativo:false,dataCaixa:today,saldoAtualCentavos:49900}
  ];
  const atual=painel({vendas,caixas});
  assert.equal(atual.kpiCarteira.textContent,money(165));
  assert.equal(atual.kpiCaixaAtual.textContent,money(655));
  assert.match(atual.kpiCaixaAtualSub.textContent,/^2 caixa/);
  const passado=painel({vendas,caixas,dia:yesterday});
  assert.equal(passado.kpiCarteira.textContent,money(195));
});

test("saldo zero confirmado não restaura carteira antiga nem saldo legado",()=>{
  const vendas=[{clientePlataformaId:"a",status:"ATIVA",saldoDevedorCentavos:0,saldoDevedor:90}];
  const clientes=[{clientePlataformaId:"a",saldoDevedor:90}];
  const caixas=[
    {id:"fechado",clientePlataformaId:"a",status:"FECHADO",dataCaixa:yesterday,carteiraFinal:195},
    {id:"zerado",clientePlataformaId:"a",status:"ABERTO",dataOperacional:today,saldoAtualCentavos:0,valorAtual:99}
  ];
  const data=painel({vendas,clientes,caixas});
  assert.equal(data.kpiCarteira.textContent,money(0));
  assert.equal(data.kpiCaixaAtual.textContent,money(0));
});


test("caixas abertos antigos ficam no aviso, nunca no saldo do dia",()=>{
 const caixas=[
   {id:"a-hoje",clientePlataformaId:"a",vendedorId:"v1",status:"ABERTO",dataOperacional:today,saldoAtualCentavos:43000},
   {id:"a-ontem",clientePlataformaId:"a",vendedorId:"v2",status:"ABERTO",dataOperacional:yesterday,saldoAtualCentavos:30000},
   {id:"a-reaberto",clientePlataformaId:"a",vendedorId:"v3",status:"REABERTO",ativo:true,fechadoEm:yesterday,dataOperacional:yesterday,saldoAtualCentavos:25000},
   {id:"a-fechado",clientePlataformaId:"a",status:"FECHADO",dataOperacional:yesterday,saldoAtualCentavos:99900},
   {id:"a-inativo",clientePlataformaId:"a",status:"ABERTO",ativo:false,dataOperacional:yesterday,saldoAtualCentavos:99900},
   {id:"b-ontem",clientePlataformaId:"b",status:"ABERTO",dataOperacional:yesterday,saldoAtualCentavos:99900}
 ];
 const data=painel({vendas:[],caixas});
 assert.equal(data.kpiCaixaAtual.textContent,money(430));
 assert.equal(data.kpiCaixasAntigosAviso.hidden,false);
 assert.match(data.kpiCaixasAntigosAviso.textContent,/2 caixas de dias anteriores/);
 const semPendencias=painel({vendas:[],caixas:[caixas[0],caixas[3],caixas[5]]});
 assert.equal(semPendencias.kpiCaixasAntigosAviso.hidden,true);
});
test("pendência é tenant-scoped, deduplicada e REABERTO prevalece sobre fechadoEm",()=>{
 const rows=[
  {id:"reaberto",clientePlataformaId:"a",status:"REABERTO",dataOperacional:yesterday,fechadoEm:yesterday,ativo:true},
  {id:"reaberto",clientePlataformaId:"a",status:"REABERTO",dataOperacional:yesterday,fechadoEm:yesterday,ativo:true},
  {id:"antigo-fechado",clientePlataformaId:"a",status:"ABERTO",dataOperacional:yesterday},
  {id:"antigo-fechado",clientePlataformaId:"a",status:"FECHADO",dataOperacional:yesterday},
  {id:"hoje",clientePlataformaId:"a",status:"ABERTO",dataOperacional:today},
  {id:"outro-tenant",clientePlataformaId:"b",status:"ABERTO",dataOperacional:yesterday},
  {id:"sem-tenant",status:"ABERTO",dataOperacional:yesterday}
 ];
 assert.deepEqual(metrics.caixasAbertosAnteriores({tenantId:"a",caixas:rows,hoje:today}).map(c=>c.id),["reaberto"]);
 assert.equal(metrics.caixaAbertoOperacional(rows[0]),true);
});
test("aviso direciona aos caixas sem executar fechamento nem movimentar saldo",()=>{
 assert.match(source,/Nenhum saldo desses caixas foi incluído no total de hoje/);
 assert.match(source,/nav\?\.permitido\?\.\(currentUser\(\),nav\?\.itemPorId\?\.\("caixas"\)\)===true/);
 assert.match(source,/dashboardVerCaixasPendentes/);
 assert.match(source,/nav\?\.abrirPorId\?\.\("caixas"\)/);
 assert.match(source,/where\("clientePlataformaId","==",principal\)\.where\("status","==",st\)/);
});

// Os nomes estáveis e os IDs devem continuar compatíveis com o controlador
// de período e a navegação de cada KPI.
test("dashboard: os seis indicadores mantêm títulos simples e ícones próprios", () => {
  const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "../master-local.html"), "utf8");
  const grid = source.slice(source.indexOf('<div class="kpi-grid dashboard-kpis-clean dashboard-kpis-primary"'), source.indexOf('<div class="dashboard-hidden-kpis"'));
  const labels = Array.from(grid.matchAll(/class="kpi-label">([^<]+)</g), m => m[1]);
  assert.deepEqual(labels, ["Carteira", "Caixa", "Recolhido", "Vendas", "Saídas", "Inadimplência"]);
  assert.equal((grid.match(/class="kpi-icon" aria-hidden="true"><svg/g)||[]).length, 6);
  for(const id of ["kpiCarteira","kpiCaixaAtual","kpiRecebidoHoje","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas","kpiGastosHoje","dashboardRecuperacaoSaldo"])
    assert.match(grid, new RegExp('id="' + id + '"'));
  const start = source.indexOf("  function atualizarRotulosPeriodo(");
  const body = source.slice(start, source.indexOf("\n  }",start)+4);
  const result = {};
  const ctx = require("node:vm").createContext({
    byId: () => ({}), text: () => {}, rotuloPeriodo: p=>p.inicio,
    document: {querySelector: selector=>({set textContent(value){result[selector]=value;}})}
  });
  require("node:vm").runInContext(body,ctx);
  for(const p of [{inicio:"2026-12-25",fim:"2026-12-25"},{inicio:"2026-12-19",fim:"2026-12-25"}]){
    ctx.atualizarRotulosPeriodo(p);
    assert.deepEqual(Object.values(result),["Vendas","Recolhido","Saídas","Caixa"]);
  }
});
