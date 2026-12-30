"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const read=file=>fs.readFileSync(path.join(__dirname,"..",file),"utf8");

test("Inadimplentes: usa o resumo autenticado, sem misturar empresas ou transformar falha em zero", async()=>{
  const js=read("js/modules/recuperacao-credito.js");
  const snippet=js.slice(js.indexOf('    const dashboard=by("dashboard")'),js.indexOf("    async function abrirDaNotificacao"));
  const current=["u:a"], hooks={}, requests=[];
  const card={hidden:false,toggleAttribute(){},addEventListener:(name,fn)=>{hooks[name]=fn;}};
  const dashboard={classList:{contains:()=>true}};
  const saldo={},quantidade={},elements={dashboard,dashboardRecuperacaoCard:card,dashboardRecuperacaoSaldo:saldo,dashboardRecuperacaoQuantidade:quantidade};
  let opened=0, endpoint="";
  const context={
    by:id=>elements[id],scope:()=>current[0],money:x=>String(x/100),integer:String,
    abrirModulo:()=>{opened++;endpoint="recuperacaoCredito";},global:{
      MutationObserver:class{observe(){}},navegarModuloClientesMasterLocal:value=>{endpoint=value;},
      requestAnimationFrame:f=>f()
    },
    call:acao=>{assert.equal(acao,"RESUMO");return new Promise((ok,error)=>requests.push({ok,error}));}
  };
  vm.runInNewContext(snippet+"\nthis.update=atualizarCardDashboard;",context);
  context.update(); context.update();
  assert.equal(requests.length,1);
  assert.equal(saldo.textContent,"—");
  current[0]="u:b";context.update();
  requests[0].ok({clientes:1,saldoCentavos:56000});
  requests[1].ok({clientes:2,saldoCentavos:57234});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(saldo.textContent,"572.34");
  assert.equal(quantidade.textContent,"2 clientes com saldo em aberto");
  hooks.click();
  assert.equal(endpoint,"recuperacaoCredito");assert.equal(opened,1);
  current[0]="u:c";context.update();
  requests[2].error(new Error("falha"));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(saldo.textContent,"—");
  assert.match(quantidade.textContent,/indisponível/);
  current[0]="";context.update();hooks.click();
  assert.equal(opened,1,"sem Master Local autenticado não há atalho");
});

test("a ordem de leitura dos seis cards é a mesma na marcação e na grade visual",()=>{
  const html=read("master-local.html");
  const group=html.slice(html.indexOf('<div class="kpi-grid dashboard-kpis-clean dashboard-kpis-primary"'),html.indexOf('<div class="dashboard-hidden-kpis"'));
  assert.deepEqual(Array.from(group.matchAll(/data-dashboard-card="([^"]+)"/g),m=>m[1]),[
    "carteira-final","caixa-atual","recebido-hoje","vendas-hoje","gastos-hoje","inadimplentes-recuperacao",
  ]);
  assert.match(group,/<button[^>]*id="dashboardRecuperacaoCard"[^>]*type="button"/);
});

test("Recuperação usa sua própria tela e preserva os indicadores principais de Clientes",()=>{
  const html=read("master-local.html"), module=read("js/modules/recuperacao-credito.js");
  const css=read("css/cliente-gestao-final.css");
  assert.match(html,/<section id="recuperacaoCredito" class="screen/);
  assert.match(module,/const screen=by\("recuperacaoCredito"\)/);
  assert.match(module,/trocarTela\("recuperacaoCredito"\)/);
  assert.doesNotMatch(html,/id="rcOpen"/);
  assert.match(html,/id="clientesEmpresaMasterResumo"/);
  assert.match(css,/html\[data-perfil-integro="master_local"\] #clientes #resumoClientes\s*\{\s*display: none !important/);
});

test("Recuperação reabre o filtro inválido no reenvio e não recarrega os totais numa busca normal",()=>{
  const html=read("master-local.html");
  assert.match(html,/<form id="rcSearchForm" novalidate>/);
  assert.match(html,/<button[^>]+id="rcApplyFilters" type="submit">Aplicar filtros/);
  const js=read("js/modules/recuperacao-credito.js");
  const snippet=js.slice(js.indexOf('    searchForm.addEventListener("submit"'),js.indexOf('    forward.addEventListener("toggle"'));
  let submit,summary=0,loads=0,focus=0,validation=0;
  const expanded=[],min={value:"inválido",setCustomValidity(v){assert.match(v,/Informe um valor/);},reportValidity(){validation++;}};
  const context={searchForm:{addEventListener(_,fn){submit=fn;}},min,cents:v=>v==="inválido"?null:20000,
    text:String,setFilters:v=>expanded.push(v),toggle:{focus(){focus++;}},search:{value:"Caso"},
    installments:{value:"2"},stage:{value:"ACORDO"},activeFilters:{},retrySummary:false,
    loadSummary(){summary++;},load(reset){assert.equal(reset,true);loads++;}};
  vm.runInNewContext(snippet,context);
  const evt={preventDefault(){},submitter:{id:"rcApplyFilters"}};
  submit(evt);submit(evt);
  assert.deepEqual(expanded,[true,true]);assert.equal(validation,2);assert.equal(loads,0);
  min.value="200";
  submit(evt);
  assert.deepEqual(expanded,[true,true,false]);assert.equal(focus,1);assert.equal(loads,1);assert.equal(summary,0);
  assert.equal(context.activeFilters.minimoCentavos,20000);
  assert.equal(context.activeFilters.minimoParcelas,2);
  assert.equal(context.activeFilters.etapa,"ACORDO");
  context.retrySummary=true;
  submit({preventDefault(){}});
  assert.equal(summary,0,"relatórios não consultam na busca da gestão");assert.equal(loads,2);
});

test("Dashboard mantém o último saldo na mesma sessão enquanto atualiza e limpa ao trocar de sessão", async()=>{
  const js=read("js/modules/recuperacao-credito.js");
  const snippet=js.slice(js.indexOf('    const dashboard=by("dashboard")'),js.indexOf("    async function abrirDaNotificacao"));
  let active=true, session="sessao-1";
  const requests=[], changes=[];
  const card={hidden:false,toggleAttribute(){},addEventListener(){}};
  const tracked=()=>{
    let value="";
    return {get textContent(){return value;},set textContent(next){value=next;changes.push(next);}};
  };
  const saldo=tracked(),quantidade=tracked(),dashboard={classList:{contains:()=>active}};
  const elements={dashboard,dashboardRecuperacaoCard:card,dashboardRecuperacaoSaldo:saldo,dashboardRecuperacaoQuantidade:quantidade};
  const context={
    by:id=>elements[id],scope:()=>"uid:empresa",money:x=>String(x/100),integer:String,
    global:{MutationObserver:class{observe(){}},IntegroV27Session:{sessionId:()=>session}},
    call:()=>new Promise((ok,error)=>requests.push({ok,error}))
  };
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  vm.runInNewContext(snippet+"\nthis.update=atualizarCardDashboard;",context);
  context.update();
  requests[0].ok({clientes:1,saldoCentavos:56000});
  await flush();
  assert.equal(saldo.textContent,"560");
  const beforeChanges=changes.length;
  active=false;context.update();
  active=true;context.update();
  assert.equal(requests.length,2);
  assert.equal(saldo.textContent,"560");
  requests[1].ok({clientes:1,saldoCentavos:56000});
  await flush();
  assert.equal(changes.length,beforeChanges,"nenhuma reescrita durante retorno com saldo igual");
  active=false;context.update();
  active=true;context.update();
  requests[2].error(new Error("offline"));
  await flush();
  assert.equal(saldo.textContent,"560");
  assert.match(quantidade.textContent,/Último valor confirmado/);
  active=false;context.update();
  active=true;context.update();
  session="sessao-2";context.update();
  assert.equal(saldo.textContent,"—");
  requests[3].ok({clientes:1,saldoCentavos:59900});
  await flush();
  assert.equal(saldo.textContent,"—","sessão anterior já não pode repintar");
  requests[4].ok({clientes:1,saldoCentavos:58000});
  await flush();
  assert.equal(saldo.textContent,"580");
  card.hidden=true;context.update();
  assert.equal(saldo.textContent,"—","card não autorizado não retém o valor");
});

test("Dashboard não exibe saldo atual de recuperação como fechamento histórico",async()=>{
  const js=read("js/modules/recuperacao-credito.js");
  const snippet=js.slice(js.indexOf('    const dashboard=by("dashboard")'),js.indexOf("    async function abrirDaNotificacao"));
  const hooks={},requests=[],saldo={},quantidade={},recuperado={};
  const card={hidden:false,toggleAttribute(){},addEventListener(){}},dashboard={classList:{contains:()=>true}};
  const elements={dashboard,dashboardRecuperacaoCard:card,dashboardRecuperacaoSaldo:saldo,dashboardRecuperacaoQuantidade:quantidade,dashboardRecuperacaoTotal:recuperado};
  const ctx={by:id=>elements[id],scope:()=>"uid:empresa",money:String,integer:String,
    global:{MutationObserver:class{observe(){}},IntegroMasterLocalMetrics:{hojeSP:()=>"2026-12-30"},document:{addEventListener:(name,fn)=>hooks[name]=fn}},
    call:()=>new Promise(ok=>requests.push(ok))};
  vm.runInNewContext(snippet+"\nthis.update=atualizarCardDashboard;",ctx);ctx.update();
  hooks["integro-dashboard-periodo-aplicado"]({detail:{fim:"2026-12-29"}});
  requests[0]({clientes:1,saldoCentavos:56000,recuperadoCentavos:10000});
  await new Promise(r=>setImmediate(r));
  assert.equal(saldo.textContent,"—");assert.match(quantidade.textContent,/posição histórica/);
  requests[1]({serie:[{dia:"2026-12-29",saldoCentavos:60000,recuperadoCentavos:6000}]});
  await new Promise(r=>setImmediate(r));assert.equal(saldo.textContent,"60000");assert.equal(recuperado.textContent,"6000");
  hooks["integro-dashboard-periodo-aplicado"]({detail:{fim:"2026-12-30"}});
  requests[2]({clientes:1,saldoCentavos:56000,recuperadoCentavos:10000});
  await new Promise(r=>setImmediate(r));assert.equal(saldo.textContent,"56000");assert.equal(recuperado.textContent,"10000");
});

// A versão mobile não pode reintroduzir as duas colunas nem o logotipo no cabeçalho.
test("dashboard do master local: cabeçalho de ponta a ponta e cards em uma coluna",()=>{
  const src=require("node:fs").readFileSync(require("node:path").join(__dirname,"../css/dashboard-master-local.css"),"utf8");
  const mobile=src.slice(src.indexOf("@media (max-width: 760px)"));
  assert.match(mobile,/\.dashboard-page-title \{[\s\S]*?justify-self: center;[\s\S]*?width: 100vw !important/);
  assert.match(mobile,/\.dashboard-heading-wordmark \{\s*display: none !important/);
  assert.match(mobile,/#m02AbrirVisaoConsolidada \{\s*display: none !important/);
  assert.match(mobile,/\.dashboard-kpis-primary \{\s*grid-template-columns: minmax\(0, 1fr\) !important/);
});

test("Recuperação: cortes diários preservam dívida, desconto na quitação e data efetiva do estorno",()=>{
 const {calcularCortesRecuperacao}=require("../functions/recovery-dashboard-cuts");
 const base={id:"c",diaEncaminhamento:"2026-12-25",saldoOriginalCentavos:10000,acordo:{valorCentavos:8000},saldoDevedorCentavos:7000,recebidoCentavos:3000,status:"ACORDO_FORMALIZADO"};
 const recebido={id:"r1",casoId:"c",dia:"2026-12-26",valorCentavos:3000};
 const estornado={id:"r2",casoId:"c",dia:"2026-12-27",valorCentavos:5000,estornado:true,estornadoEm:{toDate:()=>new Date("2026-12-29T15:00:00Z")}};
 const params={casos:[base],receipts:[recebido,estornado],inicio:"2026-12-25",fim:"2026-12-30",hoje:"2026-12-30"};
 const serie=calcularCortesRecuperacao(params);
 assert.deepEqual(serie.map(r=>[r.saldoCentavos,r.recuperadoCentavos]),[[10000,0],[7000,3000],[0,8000],[0,8000],[7000,3000],[7000,3000]]);
 assert.throws(()=>calcularCortesRecuperacao({...params,receipts:[recebido,{...estornado,estornadoEm:null}]}),/Estorno/);
 assert.throws(()=>calcularCortesRecuperacao({...params,casos:[{...base,saldoDevedorCentavos:9999}]}),/não concilia/);
 assert.throws(()=>calcularCortesRecuperacao({...params,receipts:[recebido,{...estornado,casoId:"fora"}]}),/vínculo/);
});
