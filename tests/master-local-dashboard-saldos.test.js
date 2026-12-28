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

function painel({vendas, clientes=[], caixas, pagamentos=[], lancamentos=[], perfil="master_local", dia=today}){
  const elements=Object.fromEntries(["dashboardDataInicio","dashboardDataFim","kpiCarteira","kpiCaixaAtual","kpiCaixaAtualSub","kpiCaixasAntigosAviso","kpiRecebidoHoje","kpiVendasHoje","kpiGastosHoje"]
    .map(id=>[id,{value:dia,dataset:{},style:{}}]));
  const window={usuarioLogado:{tipoUsuario:perfil,clientePlataformaId:"a",authUid:"uid-a"},State:{
    getVendas:()=>vendas,getClientes:()=>clientes,getCaixas:()=>caixas,getPagamentos:()=>pagamentos,getLancamentosFinanceiros:()=>lancamentos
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
 assert.match(source,/where\("clientePlataformaId","==",principal\)\.limit\(limiteCaixasDashboard\)/);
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

test("Master Local consolida Norte e Sul fechados no dia: R$ 730, carteira R$ 5.670",()=>{
  const tenant="a";
  const caixas=[
    {id:"norte",clientePlataformaId:tenant,vendedorAuthUid:"v1",equipeId:"norte",status:"FECHADO",ativo:false,dataOperacional:today,saldoAtualCentavos:35000,valorRealFechamentoCentavos:35800,carteiraFinalCentavos:324200},
    {id:"sul",clientePlataformaId:tenant,vendedorAuthUid:"v2",equipeId:"sul",status:"FECHADO",ativo:false,dataOperacional:today,saldoAtualCentavos:37000,valorRealFechamento:372,carteiraFinalCentavos:242800},
    {id:"norte-antigo",clientePlataformaId:tenant,vendedorAuthUid:"v1",status:"FECHADO",dataOperacional:yesterday,saldoAtualCentavos:90000},
    {id:"externo",clientePlataformaId:"b",status:"FECHADO",dataOperacional:today,saldoAtualCentavos:999000}
  ];
  const vendas=[{id:"vn",clientePlataformaId:tenant,status:"ATIVA",saldoDevedorCentavos:324200},{id:"vs",clientePlataformaId:tenant,status:"ATIVA",saldoDevedorCentavos:242800}];
  const lancamentos=[
    {id:"ln",clientePlataformaId:tenant,caixaId:"norte",tipoLancamento:"PAGAMENTO",status:"CONFIRMADO",natureza:"CREDITO",valorCentavos:35800,dataOperacional:today},
    {id:"ls",clientePlataformaId:tenant,caixaId:"sul",tipoLancamento:"PAGAMENTO",status:"CONFIRMADO",natureza:"CREDITO",valorCentavos:37200,dataOperacional:today},
    {id:"sale",clientePlataformaId:tenant,caixaId:"sul",tipoLancamento:"VENDA",status:"CONFIRMADO",natureza:"DEBITO",valorCentavos:130000,dataOperacional:today}
  ];
  const d=painel({vendas,caixas,lancamentos});
  assert.equal(d.kpiCaixaAtual.textContent,money(730));
  assert.equal(d.kpiCarteira.textContent,money(5670));
  assert.equal(d.kpiRecebidoHoje.textContent,money(730));
  assert.equal(d.kpiVendasHoje.textContent,money(1300));
  assert.match(d.kpiCaixaAtualSub.textContent,/2 fechado\(s\)/);
});

test("Últimas sessões: uma por vendedor, mantém distintos na mesma equipe, zero real e saldo anterior encerrado",()=>{
 const rows=[
  {id:"antiga",clientePlataformaId:"a",vendedorAuthUid:"u1",equipeId:"x",status:"FECHADO",dataOperacional:yesterday,saldoAtualCentavos:20000},
  {id:"nova",clientePlataformaId:"a",vendedorAuthUid:"u1",equipeId:"x",status:"ABERTO",dataOperacional:today,saldoAtualCentavos:0,valorAtual:90},
  {id:"segunda",clientePlataformaId:"a",vendedorAuthUid:"u2",equipeId:"x",status:"FECHADO",dataOperacional:today,valorRealFechamentoCentavos:37200},
  {id:"terceira",clientePlataformaId:"a",vendedorAuthUid:"u3",status:"FECHADO",dataOperacional:yesterday,saldoAtualCentavos:35800},
  {id:"anterior-pendente",clientePlataformaId:"a",vendedorAuthUid:"u4",status:"ABERTO",dataOperacional:yesterday,saldoAtualCentavos:40000},
  {id:"futuro",clientePlataformaId:"a",vendedorAuthUid:"u5",status:"ABERTO",dataOperacional:"2099-01-01",saldoAtualCentavos:98000}
 ];
 const padrao=metrics.selecionarSessoesCaixa({tenantId:"a",caixas:rows,inicio:today,fim:today,ultimas:true});
 assert.equal(padrao.totalCentavos,73000);
 assert.equal(padrao.anteriores,1);
 assert.deepEqual(padrao.sessoes.map(c=>c.id).sort(),["nova","segunda","terceira"]);
 const manual=metrics.selecionarSessoesCaixa({tenantId:"a",caixas:rows,inicio:today,fim:today});
 assert.equal(manual.totalCentavos,37200);
 assert.equal(metrics.caixasAbertosAnteriores({tenantId:"a",caixas:rows,hoje:today}).length,1);
});

test("Caixa divergente sem aceite, duplicidade no mesmo dia e valor não confirmado não viram zero",()=>{
 const base={clientePlataformaId:"a",vendedorAuthUid:"u",dataOperacional:today};
 const calc=caixas=>metrics.selecionarSessoesCaixa({tenantId:"a",caixas,inicio:today,fim:today});
 assert.equal(calc([{...base,id:"d",status:"DIVERGENTE",saldoAtualCentavos:10000}]).totalCentavos,null);
 assert.equal(calc([{...base,id:"d",status:"DIVERGENTE",ativo:false,fechado:true,divergenciaAceita:true,statusTratamentoDivergencia:"ACEITA",tratamentoDivergenciaId:"ok",saldoAtualCentavos:10000}]).totalCentavos,10000);
 assert.equal(calc([{...base,id:"a",status:"ABERTO",saldoAtualCentavos:10000},{...base,id:"b",status:"FECHADO",saldoAtualCentavos:10000}]).totalCentavos,null);
 assert.equal(calc([{...base,id:"sem-saldo",status:"FECHADO"}]).totalCentavos,null);
});

test("alias de UID não duplica sessão e abertura anterior pendente não ressuscita caixa fechado mais antigo",()=>{
 const date="2026-12-25",old="2026-12-24",older="2026-12-22";
 const tenant="a",usuarios=[{id:"legado",authUid:"uid",clientePlataformaId:tenant,status:"ATIVO"}];
 const caixas=[
  {id:"c1",clientePlataformaId:tenant,vendedorId:"legado",dataOperacional:older,status:"FECHADO",saldoAtualCentavos:50000},
  {id:"c2",clientePlataformaId:tenant,vendedorAuthUid:"uid",dataOperacional:old,status:"ABERTO",saldoAtualCentavos:60000},
  {id:"c3",clientePlataformaId:tenant,vendedorAuthUid:"outro",dataOperacional:date,status:"FECHADO",saldoAtualCentavos:73000}
 ];
 const res=metrics.selecionarSessoesCaixa({tenantId:tenant,usuarios,caixas,inicio:date,fim:date,ultimas:true});
 assert.deepEqual(res.sessoes.map(c=>c.id),["c3"]);assert.equal(res.totalCentavos,73000);
});

test("Dashboard renderiza os valores dos fechamentos confirmados e não a previsão bruta da carteira",async()=>{
 const dia=today,tenant="a",uid="uid-a";
 const caixas=[
  {id:"norte",clientePlataformaId:tenant,vendedorAuthUid:"gu",dataOperacional:dia,status:"FECHADO",valorRealFechamentoCentavos:4800,carteiraFinalCentavos:383200,fechamentoId:"fechamento_norte"},
  {id:"sul",clientePlataformaId:tenant,vendedorAuthUid:"leo",dataOperacional:dia,status:"FECHADO",valorRealFechamentoCentavos:400,carteiraFinalCentavos:355600,fechamentoId:"fechamento_sul"}
 ];
 const snap=(c,novas,renovadas,recebido,previsto)=>({caixaId:c.id,clientePlataformaId:tenant,vendedorAuthUid:c.vendedorAuthUid,dataOperacional:dia,statusFechamento:"FECHADO",conferenciaId:"conf-"+c.id,versaoCalculo:"fechamento_backend_v1",
  totalVendasCentavos:novas+renovadas,totalVendasNovasCentavos:novas,totalVendasRenovadasCentavos:renovadas,totalPagamentosCentavos:recebido,totalPrevistoCentavos:previsto,totalGastosCentavos:0,totalRetiradasCentavos:0,totalRecolhimentosCentavos:0});
 const docs={fechamento_norte:snap(caixas[0],30000,0,28500,19300),fechamento_sul:snap(caixas[1],0,90000,80500,7700)};
 let reads=[];
 const database={collection:name=>{assert.equal(name,"fechamentos_caixa");return {doc:id=>({get:async opts=>{assert.equal(opts.source,"server");reads.push(id);return {exists:!!docs[id],data:()=>docs[id]};}})};}};
 const elements=Object.fromEntries(["dashboardDataInicio","dashboardDataFim","kpiCarteira","kpiCaixaAtual","kpiCaixaAtualSub","kpiRecebidoHoje","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas","kpiGastosHoje","recebidoProgressFill","recebidoProgressPct","recebidoProgressLabel","recebidoProgressSub"].map(id=>[id,{value:dia,dataset:{},style:{}}]));
 const vendas=[{id:"v1",clientePlataformaId:tenant,caixaId:"norte",tipoVenda:"NOVA"},{id:"v2",clientePlataformaId:tenant,caixaId:"sul",tipoVenda:"RENOVACAO"}];
 const ledger=[{id:"l1",clientePlataformaId:tenant,caixaId:"norte",origemId:"v1",tipoLancamento:"VENDA",valorCentavos:30000,dataOperacional:dia},{id:"l2",clientePlataformaId:tenant,caixaId:"sul",origemId:"v2",tipoLancamento:"VENDA",valorCentavos:90000,dataOperacional:dia}];
 const firebase={auth:()=>({currentUser:{uid}}),firestore:()=>database};
 const window={firebase,usuarioLogado:{tipoUsuario:"master_local",clientePlataformaId:tenant,authUid:uid},State:{
  getVendas:()=>vendas,getClientes:()=>[],getCaixas:()=>caixas,getPagamentos:()=>[],getLancamentosFinanceiros:()=>ledger,getParcelas:()=>[{clientePlataformaId:tenant,dataVencimento:dia,valor:4730}]
 },IntegroMasterLocalMetrics:metrics,IntegroRuntime:{contextoValidado:()=>true,permiteConsultaAmpla:()=>true},
 __integroDashboardRealData:{tenantId:tenant,authUid:uid,caixasAbertosConferencia:"CONFIRMADA",caixasAbertosConfirmados:caixas}};
 const document={getElementById:id=>elements[id],querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}};
 const ctx={window,document,firebase,localStorage:{getItem:()=>null},console,CustomEvent:class{},Intl,Date:class extends Date{constructor(...args){super(...(args.length?args:[dia+"T12:00:00"]));}}};
 vm.runInNewContext(read("js/services/movement-view-service.js"),ctx);
 const instrumentado=source.replace(/\}\)\(\);\s*$/, "window.__testConferir=atualizarConferenciasDashboard;window.__testRender=updateCards;})();");
 assert.notEqual(instrumentado,source);
 vm.runInNewContext(instrumentado,ctx);
 window.renderizarDashboardGerencialComCache();
 assert.match(elements.recebidoProgressLabel.textContent,/aguardando conferência/);
 await window.__testConferir();
 window.__testRender();
 assert.deepEqual(reads.sort(),["fechamento_norte","fechamento_sul"]);
 assert.equal(elements.kpiRecebidoHoje.textContent,money(1090));
 assert.equal(elements.kpiCaixaAtual.textContent,money(52));
 assert.equal(elements.kpiVendasHoje.textContent,money(1200));
 assert.equal(elements.kpiVendasNovas.textContent,money(300));
 assert.equal(elements.kpiVendasRenovadas.textContent,money(900));
 assert.equal(elements.recebidoProgressLabel.textContent,"Recolhimento pretendido: "+money(270));
 assert.equal(elements.recebidoProgressPct.textContent,"404%");
 assert.equal(elements.recebidoProgressFill.style.width,"100.0%");
 await window.__testConferir();
 assert.equal(reads.length,2);
});
