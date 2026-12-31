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

test("Master Local não usa a carteira de cache parcial e soma caixas ativos pela data operacional",()=>{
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
  assert.equal(atual.kpiCarteira.textContent,"—");
  assert.equal(atual.kpiCaixaAtual.textContent,money(655));
  assert.match(atual.kpiCaixaAtualSub.textContent,/^2 caixa/);
  const passado=painel({vendas,caixas,dia:yesterday});
  assert.equal(passado.kpiCarteira.textContent,"—");
});

test("saldo zero no cache não comprova carteira ou restaura saldo legado",()=>{
  const vendas=[{clientePlataformaId:"a",status:"ATIVA",saldoDevedorCentavos:0,saldoDevedor:90}];
  const clientes=[{clientePlataformaId:"a",saldoDevedor:90}];
  const caixas=[
    {id:"fechado",clientePlataformaId:"a",status:"FECHADO",dataCaixa:yesterday,carteiraFinal:195},
    {id:"zerado",clientePlataformaId:"a",status:"ABERTO",dataOperacional:today,saldoAtualCentavos:0,valorAtual:99}
  ];
  const data=painel({vendas,clientes,caixas});
  assert.equal(data.kpiCarteira.textContent,"—");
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

test("Master Local consolida Norte e Sul fechados no dia: R$ 730; carteira parcial aguarda confirmação",()=>{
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
  assert.equal(d.kpiCarteira.textContent,"—");
  assert.equal(d.kpiRecebidoHoje.textContent,money(730));
  assert.equal(d.kpiVendasHoje.textContent,money(1300));
  assert.match(d.kpiCaixaAtualSub.textContent,/2 fec\./);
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
 const dia=today,tenant="a";let uid="uid-a",sessao="sessao-a";
 // Divisão de carteira fictícia para reproduzir o total de R$ 7.388.
 const caixas=[
  {id:"norte",clientePlataformaId:tenant,vendedorAuthUid:"gu",dataOperacional:dia,status:"FECHADO",valorRealFechamentoCentavos:4800,carteiraFinalCentavos:383200,fechamentoId:"fechamento_norte"},
  {id:"sul",clientePlataformaId:tenant,vendedorAuthUid:"leo",dataOperacional:dia,status:"FECHADO",valorRealFechamentoCentavos:400,carteiraFinalCentavos:355600,fechamentoId:"fechamento_sul"}
 ];
 const snap=(c,novas,renovadas,recebido,previsto)=>({caixaId:c.id,clientePlataformaId:tenant,vendedorAuthUid:c.vendedorAuthUid,dataOperacional:c.dataOperacional,statusFechamento:c.status,conferenciaId:"conf-"+c.id,versaoCalculo:"fechamento_backend_v1",
  carteiraFinalCentavos:c.carteiraFinalCentavos,totalVendasCentavos:novas+renovadas,totalVendasNovasCentavos:novas,totalVendasRenovadasCentavos:renovadas,totalPagamentosCentavos:recebido,totalPrevistoCentavos:previsto,totalGastosCentavos:0,totalRetiradasCentavos:0,totalRecolhimentosCentavos:0});
 const docs={fechamento_norte:snap(caixas[0],30000,0,28500,19300),fechamento_sul:snap(caixas[1],0,90000,80500,7700)};
 let reads=[];
 const database={collection:name=>{assert.equal(name,"fechamentos_caixa");return {doc:id=>({get:async opts=>{assert.equal(opts.source,"server");reads.push(id);return {exists:!!docs[id],data:()=>docs[id]};}})};}};
 const elements=Object.fromEntries(["dashboardDataInicio","dashboardDataFim","kpiCarteira","kpiCarteiraFonte","kpiCaixaAtual","kpiCaixaAtualSub","kpiRecebidoHoje","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas","kpiGastosHoje","recebidoProgressFill","recebidoProgressPct","recebidoProgressLabel","recebidoProgressSub"].map(id=>[id,{value:dia,dataset:{},style:{}}]));
 const vendas=[{id:"v1",clientePlataformaId:tenant,caixaId:"norte",tipoVenda:"NOVA"},{id:"v2",clientePlataformaId:tenant,caixaId:"sul",tipoVenda:"RENOVACAO"}];
 const ledger=[{id:"l1",clientePlataformaId:tenant,caixaId:"norte",origemId:"v1",tipoLancamento:"VENDA",valorCentavos:30000,dataOperacional:dia},{id:"l2",clientePlataformaId:tenant,caixaId:"sul",origemId:"v2",tipoLancamento:"VENDA",valorCentavos:90000,dataOperacional:dia}];
 const firebase={auth:()=>({currentUser:{uid}}),firestore:()=>database};
 const window={firebase,usuarioLogado:{tipoUsuario:"master_local",clientePlataformaId:tenant,authUid:uid},State:{
  getVendas:()=>vendas,getClientes:()=>[],getCaixas:()=>caixas,getPagamentos:()=>[],getLancamentosFinanceiros:()=>ledger,getParcelas:()=>[{clientePlataformaId:tenant,dataVencimento:dia,valor:4730}]
 },IntegroMasterLocalMetrics:metrics,IntegroRuntime:{contextoValidado:()=>true,permiteConsultaAmpla:()=>true},IntegroV27Session:{sessionId:()=>sessao},
 __integroDashboardRealData:{tenantId:tenant,authUid:uid,caixasAbertosConferencia:"CONFIRMADA",caixasAbertosConfirmados:caixas}};
 const document={getElementById:id=>elements[id],querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}};
 const ctx={window,document,firebase,localStorage:{getItem:()=>null},console,CustomEvent:class{},Intl,Date:class extends Date{constructor(...args){super(...(args.length?args:[dia+"T12:00:00"]));}}};
 vm.runInNewContext(read("js/services/movement-view-service.js"),ctx);
 const instrumentado=source.replace(/\}\)\(\);\s*$/, "window.__testConferir=atualizarConferenciasDashboard;window.__testRender=updateCards;window.__testSeries=insightSeries;})();");
 assert.notEqual(instrumentado,source);
 vm.runInNewContext(instrumentado,ctx);
 window.renderizarDashboardGerencialComCache();
 assert.equal(elements.recebidoProgressLabel.textContent,"—");
 assert.match(elements.recebidoProgressSub.textContent,/Aguardando confirmação/);
 assert.equal(elements.kpiCarteira.textContent,"—");
 assert.equal(elements.kpiRecebidoHoje.textContent,"—");
 assert.equal(elements.kpiCarteiraFonte.textContent,"Aguardando conferência da carteira");
 await window.__testConferir();
 window.__testRender();
 assert.deepEqual(reads.sort(),["fechamento_norte","fechamento_sul"]);
 assert.equal(elements.kpiRecebidoHoje.textContent,money(1090));
 assert.equal(elements.kpiCaixaAtual.textContent,money(52));
 assert.equal(elements.kpiCarteira.textContent,money(7388));
 assert.equal(elements.kpiCarteiraFonte.hidden,true);
 assert.equal(elements.kpiVendasHoje.textContent,money(1200));
 assert.equal(elements.kpiVendasNovas.textContent,money(300));
 assert.equal(elements.kpiVendasRenovadas.textContent,money(900));
 assert.equal(elements.recebidoProgressLabel.textContent,money(270));
 assert.equal(elements.recebidoProgressPct.textContent,"404%");
 assert.equal(elements.recebidoProgressFill.style.width,"100.0%");
 await window.__testConferir();
 assert.equal(reads.length,2);
 // Duas sessões na jornada: um caixa aberto conferido, outro já fechado.
 const ontem={...caixas[0],id:"norte-ontem",dataOperacional:yesterday,fechamentoId:"fechamento_ontem",carteiraFinalCentavos:400000};
 caixas.push(ontem);docs.fechamento_ontem=snap(ontem,0,0,0,0);
 const hojeAberto={...caixas[0],status:"ABERTO",carteiraFinalCentavos:380000,atualizadoEm:"rev1"};
 caixas[0]=hojeAberto;
 let chamadasAbertas=0, fixtureAbertas=null;
 // Executa a implementação real do serviço — não inventar um método em
 // IntegroFinanceiroOperacional que não existe no navegador de produção.
 firebase.functions=()=>({});
 firebase.app=()=>({functions:region=>{
  assert.equal(region,"southamerica-east1");
  return {httpsCallable:nome=>{
   assert.equal(nome,"conferirCaixaOperacional");
   return async({entrada})=>{
    chamadasAbertas++;
    const c=caixas.find(item=>item.id===entrada.caixaId);assert.ok(c);
    if(fixtureAbertas){
      assert.ok(fixtureAbertas[entrada.caixaId]);
      return {data:{...fixtureAbertas[entrada.caixaId],caixa:{...c}}};
    }
    assert.equal(entrada.caixaId,"norte");
    const {caixaId,clientePlataformaId,vendedorAuthUid,statusFechamento,...totais}=snap(c,30000,0,28500,19300);
    return {data:{...totais,caixa:{...c}}};
   };
  }};
 }});
 vm.runInNewContext(read("js/services/financial-operations.js"),ctx);
 assert.equal(typeof window.IntegroCaixa.prepararSnapshotFechamentoCaixa,"function");
 assert.equal(window.IntegroFinanceiroOperacional.prepararSnapshotFechamentoCaixa,undefined);
 window.renderizarDashboardGerencialComCache();
 await window.__testConferir();window.__testRender();
 assert.equal(elements.kpiCarteira.textContent,money(7356));
 assert.equal(chamadasAbertas,1);
 caixas[0]={...hojeAberto,carteiraFinalCentavos:379000,atualizadoEm:"rev2"};
 window.renderizarDashboardGerencialComCache();
 await window.__testConferir();window.__testRender();
 assert.equal(elements.kpiCarteira.textContent,money(7346));
 assert.equal(chamadasAbertas,2);
 // Consulta ontem não usa dados atuais, e intervalo não soma estoque de dias.
 elements.dashboardDataInicio.value=yesterday;elements.dashboardDataFim.value=yesterday;
 window.__testRender();await window.__testConferir();window.__testRender();
 assert.equal(elements.kpiCarteira.textContent,money(4000));
 elements.dashboardDataFim.value=dia;
 window.__testRender();await window.__testConferir();window.__testRender();
 assert.equal(elements.kpiCarteira.textContent,money(7346));
 // Reprodução do relato: duas jornadas abertas, sem vendas ou baixas,
 // projeção legada da carteira zero, saldos oficiais do servidor disponíveis.
 const anteriorSul={...caixas[1],id:"sul-ontem",dataOperacional:yesterday,fechamentoId:"fechamento_sul_ontem",carteiraFinalCentavos:339500};
 caixas.push(anteriorSul);docs.fechamento_sul_ontem=snap(anteriorSul,0,0,0,0);
 caixas[0]={...caixas[0],status:"ABERTO",ativo:true,saldoAtualCentavos:17700,carteiraFinalCentavos:0,atualizadoEm:"rev3"};
 caixas[1]={...caixas[1],status:"ABERTO",ativo:true, saldoAtualCentavos:16500,carteiraFinalCentavos:0,atualizadoEm:"rev3"};
 fixtureAbertas=Object.fromEntries(caixas.slice(0,2).map((c,i)=>{
   const {caixaId,clientePlataformaId,vendedorAuthUid,statusFechamento,...totais}=snap(c,0,0,0,i===0?25400:16100);
   return [c.id,{...totais,carteiraFinalCentavos:i===0?370300:339500}];
 }));
 elements.dashboardDataInicio.value=dia;elements.dashboardDataFim.value=dia;
 window.renderizarDashboardGerencialComCache();
 await window.__testConferir();window.__testRender();
 assert.equal(elements.kpiCaixaAtual.textContent,money(342));
 assert.equal(elements.kpiCarteira.textContent,money(7098));
 assert.equal(elements.kpiRecebidoHoje.textContent,money(0));
 assert.equal(elements.kpiVendasHoje.textContent,money(0));
 assert.equal(elements.recebidoProgressLabel.textContent,money(415));
 // Comparação usa exclusivamente os cortes escolhidos, não o dia
 // anterior ao intervalo nem totais acumulados dos fluxos.
 const diaAnterior=new Date(Date.parse(yesterday+"T12:00:00Z")-86400000).toISOString().slice(0,10);
 const historicos=[{...ontem,id:"norte-historico",dataOperacional:diaAnterior,fechamentoId:"fechamento_norte_historico",carteiraFinalCentavos:320000,valorRealFechamentoCentavos:10000},{...anteriorSul,id:"sul-historico",dataOperacional:diaAnterior,fechamentoId:"fechamento_sul_historico",carteiraFinalCentavos:320000,valorRealFechamentoCentavos:20000}];
 for(const c of historicos){caixas.push(c);docs[c.fechamentoId]=snap(c,0,0,100,200);}
 docs.fechamento_ontem=snap(ontem,8000,2000,3000,4000);
 docs.fechamento_sul_ontem=snap(anteriorSul,2000,0,1200,1500);
 caixas[2]={...caixas[2],atualizadoEm:"novo-fechamento"};caixas[3]={...caixas[3],atualizadoEm:"novo-fechamento"};
 elements.dashboardDataInicio.value=yesterday;elements.dashboardDataFim.value=dia;
 window.renderizarDashboardGerencialComCache();await window.__testConferir();window.__testRender();
 const comparativo=window.obterComparativoOperacionalDashboard();
 assert.equal(comparativo.dataInicial,yesterday);assert.equal(comparativo.dataFinal,dia);
 assert.equal(comparativo.atual.wallet,7098);assert.equal(comparativo.anterior.wallet,7395);
 assert.equal(comparativo.anterior.cash,52);assert.equal(comparativo.atual.cash,342);
 assert.equal(comparativo.anterior.received,42);assert.equal(comparativo.anterior.sales,120);
 assert.equal(comparativo.atual.received,0);assert.equal(comparativo.atual.sales,0);
 // Data específica usa a última jornada realmente trabalhada.
 elements.dashboardDataInicio.value=dia;elements.dashboardDataFim.value=dia;
 window.__testRender();await window.__testConferir();window.__testRender();
 assert.equal(window.obterComparativoOperacionalDashboard().dataInicial,yesterday);
 // Período entre datas históricas compara ambos os fechamentos.
 elements.dashboardDataInicio.value=diaAnterior;elements.dashboardDataFim.value=yesterday;
 window.__testRender();await window.__testConferir();window.__testRender();
 const passado=window.obterComparativoOperacionalDashboard();
 assert.equal(passado.anterior.wallet,6400);assert.equal(passado.atual.wallet,7395);
 assert.equal(passado.anterior.received,2);assert.equal(passado.atual.received,42);
 // Uma data sem sessão não gera valores artificiais nem escolhe outra data.
 elements.dashboardDataInicio.value=new Date(Date.parse(diaAnterior+"T12:00:00Z")-86400000).toISOString().slice(0,10);
 window.__testRender();await window.__testConferir();window.__testRender();
 assert.equal(window.obterComparativoOperacionalDashboard().anterior.situacao,"SEM_CAIXA");
 assert.equal(window.obterComparativoOperacionalDashboard().anterior.wallet,null);
 // Fechamento histórico com uma métrica acessória ausente não apaga
 // recolhimentos, vendas e saídas confirmados, nem gera previsão fictícia.
 delete docs.fechamento_ontem.totalPrevistoCentavos;
 delete docs.fechamento_ontem.totalVendasNovasCentavos;
 docs.fechamento_ontem.totalGastosCentavos=2500;
 caixas[2]={...caixas[2],atualizadoEm:"historico-sem-previsao"};
 elements.dashboardDataInicio.value=yesterday;elements.dashboardDataFim.value=yesterday;
 window.__testRender();await window.__testConferir();window.__testRender();
 assert.equal(elements.kpiRecebidoHoje.textContent,money(42));
 assert.equal(elements.kpiVendasHoje.textContent,money(120));
 assert.equal(elements.kpiGastosHoje.textContent,money(25));
 assert.equal(elements.recebidoProgressLabel.textContent,"—");
 assert.equal(elements.kpiVendasNovas.textContent,"—");
 const serieHistorica=window.__testSeries({inicio:yesterday,fim:yesterday});
 assert.equal(serieHistorica[0].vendas,120);
 assert.equal(serieHistorica[0].recebido,42);
 assert.equal(serieHistorica[0].gastos,25);
 assert.equal(serieHistorica[0].previsto,null);
 assert.equal(serieHistorica[0].novas,null);
 // Mesmo UID, nova sessão: não reutiliza carteira confirmada de outra sessão.
 sessao="sessao-b";window.__testRender();
 assert.equal(elements.kpiCarteira.textContent,"—");
 uid="uid-b";window.usuarioLogado={...window.usuarioLogado,authUid:uid,clientePlataformaId:"b"};
 window.__testRender();assert.equal(elements.kpiCarteira.textContent,"—");
});

test("Carteira é estoque por vendedor com última sessão até a data de corte; sem antecipar, duplicar ou ressuscitar saldos",()=>{
 const tenantId="a",hoje="2026-12-28",fim="2026-12-27";
 const usuarios=[{clientePlataformaId:"a",id:"legado",authUid:"uid1"}];
 const base={clientePlataformaId:"a",equipeId:"N",status:"FECHADO"};
 const caixas=[
  {...base,id:"norte26",vendedorId:"legado",dataOperacional:"2026-12-26"},
  {...base,id:"norte27",vendedorAuthUid:"uid1",dataOperacional:fim},
  {...base,id:"norte28",vendedorAuthUid:"uid1",dataOperacional:hoje,status:"ABERTO"},
  {...base,id:"sul27",vendedorAuthUid:"uid2",equipeId:"S",dataOperacional:fim},
  {...base,id:"sul27",vendedorAuthUid:"uid2",equipeId:"S",dataOperacional:fim},
  {...base,id:"sem-caixa-no-dia",vendedorAuthUid:"uid3",dataOperacional:"2026-12-25"},
  {...base,id:"extrat",vendedorAuthUid:"uid9",clientePlataformaId:"b",dataOperacional:fim},
  {...base,id:"futuro",vendedorAuthUid:"uid3",dataOperacional:"2026-12-29"}
 ];
 const valores={norte26:400000,norte27:383200,norte28:400000,sul27:355600,"sem-caixa-no-dia":0,futuro:500000};
 const snapshots=Object.fromEntries(caixas.filter(c=>c.clientePlataformaId===tenantId).map(c=>[c.id,{
  caixaId:c.id,clientePlataformaId:tenantId,vendedorAuthUid:c.vendedorAuthUid||c.vendedorId,dataOperacional:c.dataOperacional,
  statusFechamento:c.status,conferenciaId:"conf_"+c.id,versaoCalculo:"fechamento_backend_v1",carteiraFinalCentavos:valores[c.id],
  totalVendasCentavos:0,totalVendasNovasCentavos:0,totalVendasRenovadasCentavos:0,totalPagamentosCentavos:0,totalPrevistoCentavos:0,totalGastosCentavos:0,totalRetiradasCentavos:0,totalRecolhimentosCentavos:0
 }]));
 const select=(date,extra={})=>metrics.selecionarSessoesCarteira({tenantId,caixas,usuarios,fim:date,hoje,...extra});
 const total=(date,extra={})=>metrics.somarCarteirasConferidas(select(date,extra),snapshots,tenantId);
 assert.equal(total(fim),738800);
 assert.equal(total(hoje),755600);
 assert.equal(total("2026-12-26"),400000);
 assert.equal(total("2026-12-25"),0); // zero oficial
 assert.equal(total("2026-12-24"),null);
 assert.equal(total("2026-12-29"),null);
 assert.equal(total(fim,{equipeIds:["N"]}),383200);
 assert.equal(total(fim,{vendedorIds:["legado"]}),383200);
 assert.equal(total(hoje,{usuarios:[...usuarios,{clientePlataformaId:"a",authUid:"uid2",ativo:false}]}),400000);
 assert.equal(total(fim,{usuarios:[...usuarios,{clientePlataformaId:"a",authUid:"uid2",ativo:false}]}),738800);
 assert.equal(total(hoje,{caixas:caixas.map(c=>c.id==="norte28"?{...c,status:"EM_REVISAO"}:c)}),null);
 assert.equal(total(fim,{caixas:[...caixas,{...caixas[1],id:"duplicado"}]}),null);
 // Um caixa ainda aberto na data histórica não substitui o último fechamento.
 assert.equal(total(fim,{caixas:caixas.map(c=>c.id==="norte27"?{...c,status:"ABERTO"}:c)}),755600);
 assert.equal(total(fim,{caixas:caixas.filter(c=>c.id!=="norte26").map(c=>c.id==="norte27"?{...c,status:"ABERTO"}:c)}),null);
 // Fechamento civil dia 28 pertence à jornada 27.
 assert.equal(total(fim,{caixas:caixas.map(c=>c.id==="norte27"?{...c,fechadoEmTexto:"2026-12-28T04:00:00Z"}:c)}),738800);
 const snapshot=snapshots.norte27;delete snapshots.norte27;
 assert.equal(total(fim),null);
 snapshots.norte27={...snapshot,carteiraFinalCentavos:undefined};
 assert.equal(total(fim),null);
 snapshots.norte27={...snapshot,snapshotAuditoria:{carteiraFinalCentavos:1}};
 assert.equal(total(fim),null);
 snapshots.norte27={...snapshot,clientePlataformaId:"b"};
 assert.equal(total(fim),null);
 snapshots.norte27=snapshot;
 assert.equal(total(fim),738800);
});
