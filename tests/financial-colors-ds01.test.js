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
