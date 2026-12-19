"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const html=fs.readFileSync("master-local.html","utf8");
const start=html.indexOf("/* ===== ÍNTEGRO PATCH FINAL - MASTER LOCAL:");
const script=html.slice(start,html.indexOf("</script>",start));
const el=(extra={})=>({value:"",innerHTML:"",className:"",style:{},classList:{add(){},remove(){}},
 setAttribute(){},removeAttribute(){},...extra});
const sale=(id,more={})=>({id,clienteNome:id,clientePlataformaId:"empresa-a",equipeId:"norte",clienteId:"cliente-"+id,
 statusVenda:"ATIVA",ativo:true,saldoDevedorCentavos:12000,...more});
function app(rows){
 const selectors=new Map(),events=new Map(),teams=[],calls=[],redirects=[];
 const list=el({querySelector:()=>null}),search=el(),status=el(),begin=el(),end=el(),vendedor=el(),tipo=el();
 for(const [key,value] of Object.entries({"#vendaBuscaTexto":search,"#vendaFiltroStatus":status,"#vendaFiltroTipo":tipo,
  "#vendaFiltroDataInicio":begin,"#vendaFiltroDataFim":end,"#vendaFiltroVendedor":vendedor,"#listaVendas":list,
  "#resumoFiltrosVendas":el(),".vendas-filter-btn":el()}))selectors.set(key,value);
 const card=el({querySelector:key=>selectors.get(key)});
 selectors.set("#vendas",el({querySelector:()=>card}));
 const document={querySelector:key=>selectors.get(key),querySelectorAll:key=>key.includes('vendaEquipeFiltro')?teams:[],
  addEventListener:(event,cb)=>events.set(event,cb)};
 const api=()=>({collection(name){
  const trail={name};return {where(field,op,value){Object.assign(trail,{field,op,value});return this;},
   orderBy(sort){trail.sort=sort;return this;},startAfter(cursor){trail.cursor=cursor;return this;},
   limit(max){trail.max=max;return this;},async get(){
    calls.push(trail);
    const slice=rows.slice(trail.cursor?rows.findIndex(v=>v.id===trail.cursor)+1:0).slice(0,trail.max);
    return {docs:slice.map(({id,...v})=>({id,data:()=>v}))};
   }};
 }});
 api.FieldPath={documentId:()=>"__name__"};
 const window={State:{getUsuario:()=>({}),getTenantId:()=>"empresa-a"},firebase:{firestore:api,auth:()=>({currentUser:{uid:"master-a"}})},
  IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local",tenantId:"empresa-a"})},
  IntegroRecuperacaoCredito:{abrirDaVenda:args=>redirects.push(args)}};
 vm.runInNewContext(script,{window,document,Intl,Date,setTimeout(){},notificarIntegro(){}});
 function click(dataset,hasAttribute=()=>false){return events.get("click")({target:{closest:()=>({dataset,hasAttribute})}});}
 return {window,list,search,status,begin,end,teams,calls,redirects,click};
}
test("Vendas do Master Local combina equipe, faixa de dias de São Paulo e status",async()=>{
 const x=app([
  sale("Norte ativa dia 18",{dataVenda:"2026-12-19T02:59:00Z"}),
  sale("Norte ativa dia 19",{dataVenda:"2026-12-19T03:00:00Z"}),
  sale("Sul ativa",{equipeId:"sul",dataVenda:"2026-12-18"}),
  sale("Norte em recuperação",{ativo:false,status:"ATIVA",statusVenda:"EM_RECUPERACAO",dataVenda:"2026-12-18"}),
  sale("Norte quitada",{statusVenda:"QUITADA",dataVenda:"2026-12-18"}),
  sale("Outra empresa",{clientePlataformaId:"empresa-b",dataVenda:"2026-12-18"}),
 ]);
 x.teams.push({value:"norte",dataset:{nome:"Norte"}});
 x.begin.value=x.end.value="2026-12-18";x.status.value="ATIVA";
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Norte ativa dia 18/);
 assert.doesNotMatch(x.list.innerHTML,/dia 19|Sul ativa|recuperação|Norte quitada|Outra empresa/);
 x.status.value="INATIVA";
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Norte em recuperação/);
 assert.match(x.list.innerHTML,/Norte quitada/);
 assert.doesNotMatch(x.list.innerHTML,/Norte ativa/);
 assert.deepEqual(x.calls[0],{name:"vendas",field:"clientePlataformaId",op:"==",value:"empresa-a",sort:"__name__",max:81});
});
test("sem datas ou outros critérios consulta o histórico e pagina além de 80 registros",async()=>{
 const rows=Array.from({length:81},(_,i)=>sale("Venda "+i,{dataVenda:i===0?"2018-06-01":""}));
 const x=app(rows);
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Venda 0/);
 assert.match(x.list.innerHTML,/Buscar em mais vendas/);
 assert.doesNotMatch(x.list.innerHTML,/Venda 80/);
 x.click({},name=>name==="data-vendas-mais");
 for(let i=0;i<8;i++)await Promise.resolve();
 assert.match(x.list.innerHTML,/Venda 80/);
 assert.match(x.list.innerHTML,/Venda 0/);
 assert.equal(x.calls[1].cursor,"Venda 79");
});
test("ação de venda ativa prepara o encaminhamento da venda exata, sem dar baixa",async()=>{
 const x=app([sale("venda-norte"),sale("venda-inativa",{ativo:false})]);
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/data-vendas-inadimplente="venda-norte"/);
 assert.doesNotMatch(x.list.innerHTML,/data-vendas-inadimplente="venda-inativa"/);
 x.click({vendasInadimplente:"venda-norte"});
 assert.equal(x.redirects[0].clienteId,"cliente-venda-norte");
 assert.equal(x.redirects[0].vendaId,"venda-norte");
 assert.equal(x.redirects[0].saldoDevedorCentavos,12000);
});

test("Vendas conserva rótulos para a leitura dos cartões móveis",async()=>{
 const x=app([sale("Venda mobile")]);
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/<table class="vendas-table" role="table">/);
 for(const label of ["Cliente","Vendedor","Equipe","Status","Saldo","Data","Ações"]){
  assert.ok(x.list.innerHTML.includes('data-label="'+label+'"'));
 }
 assert.match(html,/<style id="integro-master-local-mobile-1219">\s*@media\(max-width:700px\)/);
});
