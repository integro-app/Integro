"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"..");
const api=require("../js/integro-financial-colors");
const css=fs.readFileSync(path.join(root,"css/integro-financial-colors.css"),"utf8");
const roles=["master-global","master-local","vendedor","supervisor","financeiro","auditor","captador","usuario-integro"];
test("DS-01.1: cada indicador financeiro tem uma categoria independente e aliases exatos",()=>{
 const groups={carteira:["Carteira atual","Carteira FINAL"],caixa:["Caixa atual","Saldo atual do caixa"],vendas:["Vendas hoje","Renovações"],gastos:["Gastos","Despesas","Saídas"],retiros:["Retiros","Retiradas confirmadas"],recebido:["Recebido","Recolhido real","Recebimentos"],ingressos:["Ingressos aprovados","Ingresso"],inadimplencia:["Inadimplência"]};
 for(const [k,labels] of Object.entries(groups))for(const label of labels)assert.equal(api.labelTone(label),k,label);
 for(const label of ["Saldo devedor","Caixas abertos","Clientes ativos","Aprovações","Sem caixa","Cliente Carteira","Créditos no período","Saldo final","R$ 100,00"])assert.equal(api.labelTone(label),"",label);
});
test("Paleta de sete acentos suaves distintos e contraste marinho comum",()=>{
 const main={carteira:"#b2873e",caixa:"#5275a5",vendas:"#8270b6",gastos:"#b96872",retiros:"#a06a8f",recebido:"#4d9472",ingressos:"#508d91"};
 assert.equal(new Set(Object.values(main)).size,7);
 for(const [tone,hex] of Object.entries(main))assert.match(css,new RegExp('data-ds01-finance="'+tone+'"[^}]*--dsf-main:'+hex));
 assert.match(css,/--dsf-contrast:#11233d/);assert.match(css,/linear-gradient\(125deg,#ffffff 8%,var\(--dsf-light\) 100%\)/);assert.match(css,/inset 4px 0 0 var\(--dsf-main\)/);assert.match(css,/data-ds01-finance-mode="compact"/);
 assert.doesNotMatch(css,/\bdisplay\s*:/);assert.doesNotMatch(css,/\bz-index\s*:/);
 assert.doesNotMatch(css,/\.cx-approved-team\s*\{/);
});
test("Todos os oito painéis carregam uma vez a paleta DS-01.1, após a base DS-01",()=>{
 for(const role of roles){
  const source=fs.readFileSync(path.join(root,role+".html"),"utf8");
  const link="css/integro-financial-colors.css?v=20261225-ds01-2",script="js/integro-financial-colors.js?v=20261225-ds01-1";
  assert.equal(source.split(link).length-1,1,role);assert.equal(source.split(script).length-1,1,role);
  assert.ok(source.indexOf(link)>source.indexOf("css/integro-ds01.css"),role);
 }
 assert.doesNotMatch(fs.readFileSync(path.join(root,"index.html"),"utf8"),/integro-financial-colors/);
});
test("Dashboard Master Local mantém semântica explícita e ocultação de Inadimplência",()=>{
 const source=fs.readFileSync(path.join(root,"master-local.html"),"utf8");
 for(const [id,tone] of [["carteira-final","carteira"],["caixa-atual","caixa"],["recebido-hoje","recebido"],["vendas-hoje","vendas"],["gastos-hoje","gastos"],["inadimplentes-recuperacao","inadimplencia"]])
  assert.match(source,new RegExp('data-dashboard-card="'+id+'" data-ds01-finance="'+tone+'" data-ds01-finance-mode="full"'+(tone==="inadimplencia"?" hidden":"")));
});

test("cards dinâmicos recebem a cor no checkpoint da mutação, sem esperar um frame",()=>{
  const vm=require("node:vm");
  let observer,frames=0;
  const sandbox={MutationObserver:class {constructor(fn){observer=fn;} observe(){}},requestAnimationFrame(){frames++;}};
  sandbox.window=sandbox;sandbox.module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"js/integro-financial-colors.js"),"utf8"),sandbox);
  const body={dataset:{integroPage:"master-local"},matches:()=>false,querySelectorAll:()=>[]};
  assert.equal(sandbox.module.exports.initialize({body}),true);
  // Nó realista inserido por renderização posterior; o tipo é declarado no HTML.
  const card={nodeType:1,isConnected:true,dataset:{},matches:selector=>selector.includes("[data-dashboard-card]"),
    getAttribute:name=>name==="data-dashboard-card"?"caixa-atual":null,querySelectorAll:()=>[]};
  observer([{target:body,addedNodes:[card]}]);
  assert.equal(card.dataset.ds01Finance,"caixa");
  assert.equal(card.dataset.ds01FinanceMode,"full");
  assert.equal(frames,0,"não deve esperar requestAnimationFrame para aplicar a cor");
});

test("carga legada não reinicia indicadores do período exibido pelo dashboard principal",()=>{
  const vm=require("node:vm"),M=require("../js/services/master-local-metrics");
  const original=fs.readFileSync(path.join(root,"js/master-local.js"),"utf8");
  const ids=new Map(), writes=[];
  const el=id=>{
    if(!ids.has(id)){
      let value=id==="recebidoProgressPct"?"75%":id==="kpiCarteira"?"500.00":"valor existente";
      ids.set(id,{style:{width:"75%"},get innerText(){return value;},set innerText(v){writes.push([id,v]);value=v;}});
    }
    return ids.get(id);
  };
  const State={getUsuario:()=>({authUid:"uid-a"}),getTenantId:()=>"empresa-a",
    getClientes:()=>[],getCaixas:()=>[],getVendas:()=>[],getPagamentos:()=>[],
    getSolicitacoes:()=>[],getUsuarios:()=>[],getLogs:()=>[]};
  const window={IntegroMasterLocalMetrics:M,renderizarDashboardGerencialComCache(){},atualizarDashboardGerencialReal(){}};
  const document={addEventListener(){},getElementById:el,querySelector(){return null;},querySelectorAll(){return [];}};
  const ctx={window,document,State,console,moeda:v=>v.toFixed(2),Date,Map,Set,setTimeout,clearTimeout};
  vm.runInNewContext(original,ctx);
  ctx.renderDashboardMasterLocal();
  ctx.renderDashboardMasterLocal();
  assert.equal(el("kpiCarteira").innerText,"500.00");
  assert.equal(el("recebidoProgressPct").innerText,"75%");
  assert.equal(el("recebidoProgressFill").style.width,"75%");
  assert.equal(writes.filter(([id])=>id==="kpiClientes").length,1,"não reescrever texto idêntico");
  assert.equal(writes.filter(([id])=>id==="kpiCarteira").length,0);
  // O renderer legado continua funcional quando o controlador principal não existe.
  delete window.renderizarDashboardGerencialComCache;
  ctx.renderDashboardMasterLocal();
  assert.equal(el("kpiCarteira").innerText,"0.00");
  assert.equal(el("recebidoProgressFill").style.width,"0%");
});

test("Dashboard do vendedor usa paleta clara e comparações com contraste legível",()=>{
  const css=fs.readFileSync(path.join(root,"css/integro-financial-colors.css"),"utf8");
  assert.match(css,/\.perfil-vendedor #dashboard\.dashboard-vendedor-pro[^\n]+\[data-ds01-finance-mode="full"\]\{\s*background:linear-gradient\(125deg,#fff 8%,var\(--dsf-light\)/);
  assert.match(css,/\.perfil-vendedor[^\n]+\.kpi-workday-compare\{color:#50647a!important/);
  assert.match(css,/\.perfil-vendedor[^\n]+\.kpi-workday-compare\.up\{color:#27674b!important/);
  assert.match(css,/\.perfil-vendedor[^\n]+\.kpi-workday-compare\.down\{color:#8e3d50!important/);
  const firebase=JSON.parse(fs.readFileSync(path.join(root,"firebase.json"),"utf8"));
  assert.ok(firebase.hosting.headers.some(entry=>entry.source==="/css/integro-financial-colors.css"&&entry.headers.some(header=>header.key==="Cache-Control"&&header.value.includes("no-cache"))));
});
