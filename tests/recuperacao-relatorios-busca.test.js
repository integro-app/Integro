"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {criarRecuperacaoCredito}=require("../functions/v27-credit-recovery");
const tenant="empresa",dia="2026-12-30",pessoa=(clienteId,clienteNome,extra={})=>({clientePlataformaId:tenant,clienteId,clienteNome,...extra});
const cases=[
  {id:"caso-a",...pessoa("a","Alice",{diaEncaminhamento:dia,status:"ACORDO_FORMALIZADO",saldoOriginalCentavos:10000,saldoDevedorCentavos:7000,parcelasAcordo:[{dia,valorCentavos:10000,pagoCentavos:3000}]})},
  {id:"caso-b",...pessoa("b","Bruno",{diaEncaminhamento:dia,status:"ACORDO_FORMALIZADO",saldoOriginalCentavos:20000,saldoDevedorCentavos:15000,parcelasAcordo:[{dia,valorCentavos:20000,pagoCentavos:5000}]})}
];
const clients=[{id:"a",clientePlataformaId:tenant,nome:"Alice",documentoNormalizado:"11122233344",telefone:"11999990000"},
  {id:"b",clientePlataformaId:tenant,nome:"Bruno",documentoNormalizado:"22233344455"}];
const sales=[pessoa("a","Alice",{dataVenda:dia,recuperacaoCreditoId:"caso-a",statusVenda:"EM_RECUPERACAO"}),
  pessoa("a","Alice",{dataVenda:dia,statusVenda:"QUITADO"}),pessoa("b","Bruno",{dataVenda:dia,recuperacaoCreditoId:"caso-b",statusVenda:"EM_RECUPERACAO"})];
const receipts=[{id:"r-a",...pessoa("a","Alice",{dia,casoId:"caso-a",valorCentavos:3000})},{id:"r-b",...pessoa("b","Bruno",{dia,casoId:"caso-b",valorCentavos:5000})},
  {id:"r-estorno",...pessoa("a","Alice",{dia,casoId:"caso-a",valorCentavos:9000,estornado:true})}];
function fixture(extra={}){
  const calls=[],profile={authUid:"uid",clientePlataformaId:tenant,cargoChave:"MASTER_LOCAL",acessoLiberado:true};
  const data={usuarios:[{id:"uid",...profile}],recuperacao_credito:cases,clientes_operacionais:clients,vendas:sales,recebimentos:receipts,...extra};
  const docs=rows=>rows.map((row,i)=>({id:row.id||"venda-"+i,data:()=>row,ref:{parent:{parent:{id:row.casoId,parent:{id:"recuperacao_credito"}}}}}));
  const compare=(row,[key,op,val])=>op==="=="?row[key]===val:op===">="?row[key]>=val:op==="<="?row[key]<=val:op==="in"&&val.includes(row[key]);
  const query=(name,filters=[],limit=Infinity)=>({where:(...f)=>query(name,[...filters,f],limit),limit:n=>query(name,filters,n),
    get:async()=>{calls.push({name,filters});const result=docs((data[name]||[]).filter(row=>filters.every(f=>compare(row,f))).slice(0,limit));return {docs:result,size:result.length};},
    doc:key=>({get:async()=>{calls.push({name,key});const row=(data[name]||[]).find(v=>v.id===key);return {data:()=>row};}})});
  const db={collection:name=>query(name),collectionGroup:name=>query(name)};
  const functions={https:{HttpsError:class extends Error{constructor(code,message){super(message);this.code=code;}}}};
  const run=criarRecuperacaoCredito({db,functions,admin:{firestore:{}},diaAtual:()=>dia}).executar;
  return {calls,run:busca=>run({acao:"RELATORIOS",inicio:dia,fim:dia,...(busca?{busca}:{})},{auth:{uid:"uid"}})};
}
test("pesquisa de Relatórios filtra os numeradores e denominadores pelo mesmo cliente, sem novas varreduras",async()=>{
  const f=fixture();
  const all=await f.run();
  assert.equal(all.recuperadoCentavos,8000);assert.equal(all.encaminhadoCentavos,30000);assert.equal(all.vendas,3);
  f.calls.length=0;
  const only=await f.run("111.222.333-44");
  assert.equal(only.clientesEncontrados,1);
  assert.equal(only.recuperadoCentavos,3000);assert.equal(only.recuperadoCoorteCentavos,3000);
  assert.equal(only.encaminhadoCentavos,10000);assert.equal(only.previstoCentavos,7000);
  assert.equal(only.taxaRecuperacao,30);assert.equal(only.vendas,2);assert.equal(only.vendasInadimplentes,1);
  assert.equal(only.taxaInadimplencia,50);
  assert.equal(f.calls.filter(x=>x.name==="clientes_operacionais").length,2,"fichas pontuais reutilizadas também nos perfis");
  assert.ok(f.calls.filter(x=>!x.key).every(x=>x.filters.some(([field,op,value])=>field==="clientePlataformaId"&&op==="=="&&value===tenant)));
  const empty=await f.run("Inexistente");
  assert.equal(empty.clientesEncontrados,0);assert.equal(empty.vendas,0);assert.equal(empty.taxaInadimplencia,null);
  assert.equal(empty.recuperadoCentavos,0);assert.equal(empty.taxaRecuperacao,null);
});
test("pesquisa não apresenta total parcial quando ficha de documento não é verificável",async()=>{
  await assert.rejects(fixture({clientes_operacionais:[clients[0]]}).run("11122233344"),{code:"failed-precondition"});
  const tooMany=Array.from({length:251},(_,i)=>pessoa("c"+i,"Cliente "+i,{dataVenda:dia,statusVenda:"QUITADO"}));
  await assert.rejects(fixture({vendas:tooMany}).run("Cliente"),{code:"failed-precondition"});
});

test("fila consulta ficha e vínculo de documento sem aguardar equipe ou vendedor",async()=>{
  const calls=[],releases=[];
  const caseRow={...cases[0],equipeNome:"",vendedorNome:"",equipeOrigemId:"norte",vendedorOrigemAuthUid:"vendedor",
    primeiroVencimentoEmAberto:"2026-12-28",status:"A_NEGOCIAR",acordo:null,parcelasAcordo:[],parcelasVencidas:2};
  const ficha={...clients[0],recuperacaoCreditoId:caseRow.id};
  const data={usuarios:[{id:"uid",authUid:"uid",clientePlataformaId:tenant,cargoChave:"MASTER_LOCAL",acessoLiberado:true},{id:"vendedor",nome:"Vendedor A",clientePlataformaId:tenant}],
    recuperacao_credito:[caseRow],clientes_operacionais:[ficha],equipes:[{id:"norte",nome:"Norte",clientePlataformaId:tenant}]};
  const query=(name,filters=[],limit=Infinity)=>({where:(...f)=>query(name,[...filters,f],limit),orderBy:()=>query(name,filters,limit),limit:n=>query(name,filters,n),
    get:async()=>{calls.push("query:"+name);return {docs:(data[name]||[]).filter(row=>filters.every(([k,op,v])=>op==="=="&&row[k]===v)).slice(0,limit).map(row=>({id:row.id,data:()=>row}))};},
    doc:key=>({get:()=>{calls.push("doc:"+name+":"+key);const value={data:()=>data[name]?.find(v=>v.id===key)};
      if(key==="vendedor"||key==="norte")return new Promise(resolve=>releases.push(()=>resolve(value)));
      return Promise.resolve(value);
    }})});
  const db={collection:name=>query(name)};
  const functions={https:{HttpsError:class extends Error{constructor(code,message){super(message);this.code=code;}}}};
  const run=criarRecuperacaoCredito({db,functions,admin:{firestore:{FieldPath:{documentId:()=>"__name__"}}},diaAtual:()=>dia}).executar;
  const pending=run({acao:"LISTAR"},{auth:{uid:"uid"}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(calls.includes("doc:clientes_operacionais:a"));
  assert.ok(calls.includes("query:clientes_operacionais"),"vínculo de documento aloja-se na sequência da ficha, não da origem");
  assert.equal(releases.length,2);
  releases.forEach(resolve=>resolve());
  const result=await pending,card=result.itens[0];
  assert.equal(card.vendedorNome,"Vendedor A");assert.equal(card.equipeNome,"Norte");
  assert.deepEqual(card.vendedores,["Vendedor A"]);
  assert.equal(card.documento,"11122233344");assert.equal(card.diasAtraso,2);assert.equal(card.saldoDevedorCentavos,7000);
});
