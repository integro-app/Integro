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
  const elements=Object.fromEntries(["dashboardDataInicio","dashboardDataFim","kpiCarteira","kpiCaixaAtual","kpiCaixaAtualSub"]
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
