"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const M=require("../js/services/master-local-metrics");

const tenant="empresa-a", dia="2026-11-20";
const venda=(id,overrides={})=>({id,clientePlataformaId:tenant,statusVenda:"ATIVA",
  saldoDevedorCentavos:20000,valorTotalVendaCentavos:28000,dataVenda:dia,...overrides});
const pagamento=(id,overrides={})=>({id,clientePlataformaId:tenant,status:"CONFIRMADO",
  valorCentavos:10000,data:dia,...overrides});
const cliente=(id,overrides={})=>({id,clientePlataformaId:tenant,statusCliente:"ATIVO",
  saldoDevedorCentavos:20000,...overrides});

test("horário do Brasil prevalece sobre UTC para cálculos de dia",()=>{
 assert.equal(M.hojeSP(new Date("2026-11-21T01:30:00Z")),"2026-11-20");
 assert.equal(M.diaSP("2026-11-20"),dia);
 assert.equal(M.diaSP("20/11/2026"),dia);
 assert.equal(M.diaSP({seconds:Date.parse("2026-11-21T01:30:00Z")/1000}),dia);
 assert.equal(M.diaSP({toDate:()=>new Date("2026-11-21T01:30:00Z")}),dia);
});
test("centavos têm precedência sobre reais e formato BR não multiplica por 100 de novo",()=>{
 assert.equal(M.centavos({valorCentavos:12345,valor:"999,00"},["valorCentavos"],["valor"]),12345);
 assert.equal(M.centavos({valor:"1.234,56"},["valorCentavos"],["valor"]),123456);
 assert.equal(M.saldoVenda({saldoDevedorCentavos:500,saldoDevedor:700}),500);
 assert.equal(M.valorPagamento({valorCentavos:10550,valorRecebido:105.50}),10550);
});
test("dashboard não mistura empresas ou pagamentos cancelados e não duplica carteira",()=>{
 const dados={tenantId:tenant,
   clientes:[cliente("c1"),cliente("c2",{statusCliente:"QUITADO",saldoDevedorCentavos:0}),
     cliente("out",{clientePlataformaId:"empresa-b",saldoDevedorCentavos:200000})],
   vendas:[venda("v1"),venda("v2",{statusVenda:"QUITADO",saldoDevedorCentavos:99999}),
     venda("v3",{statusVenda:"CANCELADO",saldoDevedorCentavos:999999}),
     venda("v4",{clientePlataformaId:"empresa-b",saldoDevedorCentavos:70000})],
   pagamentos:[pagamento("p1"),pagamento("p2",{status:"PENDENTE"}),
     pagamento("p3",{status:"CONFIRMADO",data:"2026-11-19"}),
     pagamento("p4",{clientePlataformaId:"empresa-b"})],
   caixas:[{id:"box1",clientePlataformaId:tenant,status:"ABERTO"},
     {id:"box2",clientePlataformaId:tenant,status:"REABERTO"},
     {id:"box3",clientePlataformaId:"empresa-b",status:"ABERTO"}],
   usuarios:[{id:"u1",clientePlataformaId:tenant},{id:"u2",clientePlataformaId:"empresa-b"}],
   solicitacoes:[{id:"s1",clientePlataformaId:tenant,status:"PENDENTE"},
     {id:"s2",clientePlataformaId:"empresa-b",status:"PENDENTE"}]
 };
 const k=M.calcular(dados,dia);
 assert.equal(k.carteiraCentavos,20000);
 assert.equal(k.recebidoHojeCentavos,10000);
 assert.equal(k.vendasHoje,2,"venda quitada no dia conta como venda realizada");
 assert.equal(k.clientesAtivos,1);
 assert.equal(k.caixasAbertos,2);
 assert.equal(k.usuarios,1);
 assert.equal(k.solicitacoesPendentes,1);
});
test("inadimplência só considera dívida em aberto de venda vigente",()=>{
 const k=M.calcular({tenantId:tenant,vendas:[
   venda("atrasada",{diasAtrasoAtual:4}),
   venda("inad",{statusVenda:"INADIMPLENTE",saldoDevedorCentavos:10000}),
   venda("quitada",{statusVenda:"QUITADO",diasAtrasoAtual:90,saldoDevedorCentavos:8000}),
   venda("normal",{statusVenda:"ATIVA",diasAtrasoAtual:0,saldoDevedorCentavos:20000})]},dia);
 assert.equal(k.inadimplenciaCentavos,30000);
 assert.equal(k.carteiraCentavos,50000);
});
test("renderDashboardMasterLocal exibe quantidades financeiras isoladas por empresa",()=>{
 const origem=fs.readFileSync(path.join(__dirname,"..","js/master-local.js"),"utf8");
 const ids=new Map();
 const State={usuario:{authUid:"uid-a"},tenantId:tenant,getUsuario(){return this.usuario},
   getTenantId(){return this.tenantId},getClientes:()=>[cliente("c1")],
   getCaixas:()=>[],getVendas:()=>[venda("v1")],
   getPagamentos:()=>[pagamento("p1"),pagamento("p2",{clientePlataformaId:"empresa-b"})],
   getSolicitacoes:()=>[],getUsuarios:()=>[],getLogs:()=>[]};
 const document={addEventListener(){},getElementById(id){if(!ids.has(id))ids.set(id,{innerText:""});return ids.get(id)},
   querySelector(){return null},querySelectorAll(){return []}};
 const context={State,document,window:{IntegroMasterLocalMetrics:{...M,calcular:entrada=>M.calcular(entrada,dia)}},console,
   moeda:v=>v.toFixed(2),CustomEvent:class{},Date,Map,Set,setTimeout,clearTimeout};
 vm.runInNewContext(origem,context,{filename:"master-local.js"});
 context.renderDashboardMasterLocal();
 assert.equal(ids.get("kpiCarteira").innerText,"200.00");
 assert.equal(ids.get("kpiRecebidoHoje").innerText,"100.00");
 assert.equal(ids.get("kpiClientes").innerText,1);
});
test("Master Local vincula núcleo de métricas antes do bootstrap e invalida o cache",()=>{
 const source=fs.readFileSync(path.join(__dirname,"..","js/master-local.js"),"utf8");
 assert.match(source,/sessaoMasterLocalValida\(escopo\)/);
 assert.match(source,/cacheKey=escopo\+":"\+chave/);
 assert.match(source,/carregarCategoriasMovimentacaoMasterLocal\(true\)/);
 assert.match(source,/escaparMasterLocal\(c.nome\)/);
 const usuarios=fs.readFileSync(path.join(__dirname,"..","js/usuarios.js"),"utf8");
 assert.match(usuarios,/await carregarUsuarios\(true\);/);
});

test("reconciliação aponta fichas legadas ativas fora da operação sem apagar contratos",()=>{
 const M=require("../js/services/master-local-metrics");
 const old=[
   cliente("legada-a",{nome:"Cliente A",statusCliente:"QUITADO",saldoDevedorCentavos:5000}),
   cliente("legada-b",{nome:"Cliente B",statusCliente:"ATIVO",saldoDevedorCentavos:10000}),
   cliente("migrado",{nome:"Cliente já migrado",documentoNormalizado:"12345678901"}),
   cliente("outro",{clientePlataformaId:"empresa-b",saldoDevedorCentavos:100000})
 ];
 const op=[cliente("operacional",{clienteLegadoId:"migrado",documentoNormalizado:"12345678901"})];
 const vs=[venda("a",{clienteId:"legada-a"}),venda("b",{clienteId:"legada-b"}),
   venda("outra",{clienteId:"outro",clientePlataformaId:"empresa-b"})];
 const a=M.auditarCarteira({tenantId:tenant,clientesLegados:old,clientesOperacionais:op,vendas:vs});
 assert.equal(a.total,2);
 assert.equal(a.contraditorios,1);
 assert.equal(a.comContratos,2);
 assert.equal(a.registros[0].motivo,"QUITADO_COM_SALDO");
 assert.equal(a.registros.find(c=>c.id==="legada-b").contratosAtivos,1);
});
test("cliente operacional com mesmo documento não aparece como legado duplicado",()=>{
 const M=require("../js/services/master-local-metrics");
 const a=M.auditarCarteira({tenantId:tenant,
   clientesLegados:[cliente("legacy",{documentoNormalizado:"12345678901"})],
   clientesOperacionais:[cliente("new",{documentoNormalizado:"12345678901"})],
   vendas:[venda("v1",{clienteId:"legacy"})]});
 assert.equal(a.total,0);
});
test("Dashboard inclui painel de conciliação e carrega carteira operacional isolada",()=>{
 const html=fs.readFileSync(path.join(__dirname,"..","master-local.html"),"utf8");
 const metrics=html.indexOf('js/services/master-local-metrics.js');
 const master=html.indexOf('js/master-local.js');
 assert.ok(metrics>0&&master>metrics);
 assert.match(html,/id="masterLocalConciliacaoCarteira"/);
 assert.match(html,/css\/master-local-auditoria\.css/);
 const js=fs.readFileSync(path.join(__dirname,"..","js/master-local.js"),"utf8");
 assert.match(js,/carregarCarteiraOperacionalMasterLocal/);
 assert.match(js,/renderAuditoriaCarteiraMasterLocal/);
});

test("conferências oficiais conciliam os dois caixas de um dia sem classificar toda venda como nova",()=>{
  const tenant="empresa-a",dia="2026-12-27";
  const norte={id:"norte",clientePlataformaId:tenant,vendedorAuthUid:"gu",dataOperacional:dia,status:"FECHADO"};
  const sul={id:"sul",clientePlataformaId:tenant,vendedorAuthUid:"leo",dataOperacional:dia,status:"FECHADO"};
  const confirmar=(caixa,novas,renovadas,pago,previsto)=>({
    caixaId:caixa.id,clientePlataformaId:tenant,vendedorAuthUid:caixa.vendedorAuthUid,dataOperacional:dia,statusFechamento:"FECHADO",
    conferenciaId:"snapshot-"+caixa.id,versaoCalculo:"fechamento_backend_v1",
    totalVendasCentavos:novas+renovadas,totalVendasNovasCentavos:novas,totalVendasRenovadasCentavos:renovadas,
    totalPagamentosCentavos:pago,totalPrevistoCentavos:previsto,totalGastosCentavos:0,totalRetiradasCentavos:0,totalRecolhimentosCentavos:0
  });
  const n=confirmar(norte,30000,0,28500,19300),s=confirmar(sul,0,90000,80500,7700);
  const total=M.somarConferenciasDashboard([norte,sul],{norte:n,sul:s},tenant);
  assert.equal(total.totalVendasCentavos,120000);
  assert.equal(total.totalVendasNovasCentavos,30000);
  assert.equal(total.totalVendasRenovadasCentavos,90000);
  assert.equal(total.totalPagamentosCentavos,109000);
  assert.equal(total.totalPrevistoCentavos,27000);
  assert.equal(M.somarConferenciasDashboard([norte,sul],{norte:n},tenant),null);
  assert.equal(M.somarConferenciasDashboard([norte,sul],{norte:n,sul:{...s,clientePlataformaId:"outra"}},tenant),null);
  assert.equal(M.somarConferenciasDashboard([norte,sul],{norte:n,sul:{...s,totalVendasRenovadasCentavos:0}},tenant),null);
  assert.equal(M.somarConferenciasDashboard([norte,norte],{norte:n},tenant),null);
  assert.equal(M.validarConferenciaDashboard(norte,{...n,dataOperacional:"2026-12-26"},tenant),null);
  assert.equal(M.validarConferenciaDashboard(norte,{...n,totalPrevistoCentavos:undefined},tenant),null);
  const reaberto={...norte,status:"REABERTO"};
  assert.ok(M.validarConferenciaDashboard(reaberto,{...n,statusFechamento:undefined,caixa:{...reaberto}},tenant));
});

test("tipos de venda do ledger são resolvidos pelo contrato, nunca pelo tipo genérico VENDA",()=>{
 const base={clientePlataformaId:"a",caixaId:"c",tipoLancamento:"VENDA"};
 const registros=[{id:"v1",clientePlataformaId:"a",caixaId:"c",tipoVenda:"NOVA"},{id:"v2",clientePlataformaId:"a",caixaId:"c",tipoVenda:"RENOVACAO"}];
 assert.equal(M.classificarVendaLedgerDashboard({...base,origemId:"v1"},registros,"a"),"nova");
 assert.equal(M.classificarVendaLedgerDashboard({...base,origemId:"v2"},registros,"a"),"renovada");
 assert.equal(M.classificarVendaLedgerDashboard({...base,origemId:"v2",caixaId:"outra"},registros,"a"),null);
 assert.equal(M.classificarVendaLedgerDashboard({...base,origemId:"inexistente"},registros,"a"),null);
 assert.equal(M.classificarVendaLedgerDashboard({...base,origemId:"v2",clientePlataformaId:"b"},registros,"a"),null);
});
