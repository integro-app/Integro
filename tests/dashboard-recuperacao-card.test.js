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
