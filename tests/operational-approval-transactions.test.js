"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createApprovalWorkflow,POLICY_COLLECTION,REQUEST_COLLECTION}=require("../functions/operational-approval-transactions");
const context=uid=>({auth:{uid}});
function setup(){
 const map=new Map(), put=(c,id,data)=>map.set(c+"/"+id,structuredClone(data));
 let sequence=0;
 function query(c,filters){return {where:(field,op,value)=>query(c,[...filters,[field,value]]),limit:n=>({query:c,filters,n})};}
 function collection(c){return {doc:(id="log"+(++sequence))=>({path:c+"/"+id}),...query(c,[])};}
 const db={collection,async runTransaction(fn){
   const writes=new Map();let wrote=false;
   const tx={async get(ref){if(wrote)throw Error("read after write");if(ref.query){const docs=[...map.entries()].filter(([key,row])=>key.startsWith(ref.query+"/")&&ref.filters.every(([field,value])=>row[field]===value)).slice(0,ref.n).map(([key,row])=>({id:key.split("/").at(-1),data:()=>structuredClone(row)}));return {docs,size:docs.length};}const row=map.get(ref.path);return {exists:!!row,data:()=>structuredClone(row)};},
     set(ref,data,options){wrote=true;writes.set(ref.path,options?.merge?{...map.get(ref.path),...structuredClone(data)}:structuredClone(data));},
     create(ref,data){wrote=true;if(map.has(ref.path)||writes.has(ref.path))throw Error("already exists");writes.set(ref.path,structuredClone(data));},
     update(ref,data){wrote=true;if(!map.has(ref.path))throw Error("missing");writes.set(ref.path,{...map.get(ref.path),...structuredClone(data)});}
   };
   const result=await fn(tx);for(const [key,value]of writes)map.set(key,value);return result;
 }};
 const admin={firestore:{FieldValue:{serverTimestamp:()=>123}}},functions={https:{HttpsError:class extends Error{constructor(code,msg){super(msg);this.code=code;}}}};
 const api=createApprovalWorkflow({db,admin,functions});
 const user=(uid,tenant,role,extra={})=>put("usuarios",uid,{authUid:uid,clientePlataformaId:tenant,tipoUsuario:role,acessoLiberado:true,status:"ATIVO",...extra});
 user("master-a","empresa-a","master_local");user("master-b","empresa-b","master_local");user("seller","empresa-a","vendedor");
 user("supervisor-norte","empresa-a","usuario_cliente",{cargoChave:"supervisor",equipeId:"norte",permissoes:{solicitacoes:{aprovar:true}}});
 user("supervisor-sul","empresa-a","supervisor",{equipeId:"sul",permissoes:{solicitacoes:{aprovar:true}}});
 user("gerente-sem-permissao","empresa-a","gerente");
 put("equipes","norte",{clientePlataformaId:"empresa-a"});put("equipes","externa",{clientePlataformaId:"empresa-b"});put("caixas","cx",{clientePlataformaId:"empresa-a",saldoAtualCentavos:50000,status:"ABERTO"});
 const rule={id:"limite",tipo:"VENDA",escopo:"EMPRESA",ativo:true,limiteOperacaoCentavos:10000};
 const config={versao:1,regras:[rule]};
 const op={tenantId:"empresa-a",actorUid:"seller",responsavelUid:"seller",equipeId:"norte",caixaId:"cx",operacaoId:"op-1",tipo:"VENDA",valorCentavos:15000,payload:{principal:15000,clienteId:"cliente-a"}};
 const stage=(operation=op)=>db.runTransaction(tx=>api.stageIfRequired(tx,operation));
 const activate=()=>put(POLICY_COLLECTION,"empresa-a",{clientePlataformaId:"empresa-a",status:"ATIVA",politicaAtiva:config});
 const balance=()=>map.get("caixas/cx").saldoAtualCentavos;
 const execute=async(tx,request,actor)=>{
   assert.equal(request.actorUid,"seller");assert.equal(request.payload.principal,15000);assert.equal(actor.tenant,"empresa-a");
   const ref=collection("caixas").doc(request.caixaId),row=(await tx.get(ref)).data();
   if(row.status!=="ABERTO")throw Error("Caixa fechado.");
   tx.update(ref,{saldoAtualCentavos:row.saldoAtualCentavos-request.valorCentavos});return {ok:true,valorCentavos:request.valorCentavos};
 };
 return {map,db,api,put,user,rule,config,op,stage,activate,balance,execute};
}
test("rascunho não ativa regra; revisão e tenant são verificados antes de gravar",async()=>{
 const x=setup();const initial=await x.api.readDraft({clientePlataformaId:"empresa-a"},context("master-a")); assert.equal(initial.revisaoRascunho,0);assert.deepEqual(initial.equipes.map(e=>e.id),["norte"]);assert.equal(initial.membros.some(m=>m.id==="master-b"),false);
 await assert.rejects(x.api.saveDraft({clientePlataformaId:"empresa-b",politica:x.config,revisaoEsperada:0},context("master-a")),{code:"permission-denied"});
 await assert.rejects(x.api.saveDraft({clientePlataformaId:"empresa-a",politica:{versao:1,regras:[{...x.rule,escopo:"EQUIPE",alvoId:"externa"}]},revisaoEsperada:0},context("master-a")),{code:"permission-denied"});
 const result=await x.api.saveDraft({clientePlataformaId:"empresa-a",politica:x.config,revisaoEsperada:0},context("master-a"));assert.equal(result.ativa,false);assert.equal(result.revisaoRascunho,1);assert.equal((await x.stage()).pendente,false);
 await assert.rejects(x.api.saveDraft({clientePlataformaId:"empresa-a",politica:x.config,revisaoEsperada:0},context("master-a")),{code:"aborted"});
});
test("operação acima do limite aguarda sem saldo, retry não duplica nem troca valor",async()=>{
 const x=setup();x.activate();const a=await x.stage(),b=await x.stage();assert.equal(a.solicitacaoId,b.solicitacaoId);assert.equal(a.pendente,true);assert.equal(x.balance(),50000);
 assert.equal([...x.map.keys()].filter(k=>k.startsWith(REQUEST_COLLECTION+"/")).length,1);
 await assert.rejects(x.stage({...x.op,valorCentavos:16000}),{code:"already-exists"});
 x.put(POLICY_COLLECTION,"empresa-a",{clientePlataformaId:"empresa-a",status:"DESATIVADA"});assert.equal((await x.stage()).pendente,true);
});
test("aprovação executa uma vez e registra decisão e saldo na mesma transação",async()=>{
 const x=setup();x.activate();const {solicitacaoId}=await x.stage();
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"APROVAR"},context("master-b"),x.execute),{code:"not-found"});
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"APROVAR"},context("supervisor-sul"),x.execute),{code:"permission-denied"});
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"APROVAR"},context("gerente-sem-permissao"),x.execute),{code:"permission-denied"});
 x.user("seller","empresa-a","master_local");
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"APROVAR"},context("seller"),x.execute),{code:"permission-denied"});
 const result=await x.api.decide({solicitacaoId,decisao:"APROVAR"},context("supervisor-norte"),x.execute);
 assert.equal(result.status,"APROVADA");assert.equal(x.balance(),35000);
 const again=await x.api.decide({solicitacaoId,decisao:"APROVAR"},context("supervisor-norte"),x.execute);assert.equal(again.idempotente,true);assert.equal(x.balance(),35000);
});
test("falha da execução preserva caixa e solicitação pendente; recusa não lança nada",async()=>{
 const x=setup();x.activate();const {solicitacaoId}=await x.stage();
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"APROVAR"},context("master-a"),async(tx)=>{await tx.get(x.db.collection("caixas").doc("cx"));tx.update(x.db.collection("caixas").doc("cx"),{saldoAtualCentavos:1});throw Error("Falha após mudança local.");}),/Falha/);
 assert.equal(x.balance(),50000);assert.equal(x.map.get(REQUEST_COLLECTION+"/"+solicitacaoId).status,"PENDENTE");
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"REJEITAR",motivo:""},context("master-a")),{code:"invalid-argument"});
 assert.equal((await x.api.decide({solicitacaoId,decisao:"REJEITAR",motivo:"Conferir dados."},context("master-a"))).status,"RECUSADA");assert.equal(x.balance(),50000);
});

 test("lista privada filtra tenant/equipe, e proposta exata não pode mudar no executor",async()=>{
 const x=setup();x.activate();const {solicitacaoId}=await x.stage();
 const a=await x.api.listRequests({status:"PENDENTE"},context("supervisor-norte"));assert.equal(a.itens.length,1);assert.equal(a.itens[0].id,solicitacaoId);
 assert.equal((await x.api.listRequests({status:"PENDENTE"},context("supervisor-sul"))).itens.length,0);
 assert.equal((await x.api.listRequests({status:"PENDENTE"},context("master-b"))).itens.length,0);
 await assert.rejects(x.api.decide({solicitacaoId,decisao:"APROVAR"},context("master-a"),async(tx,request,approver)=>x.api.guard(tx,{...x.op,valorCentavos:14000},{tx,request,approver})),{code:"failed-precondition"});
 assert.equal(x.balance(),50000);
});

test("ativação explícita exige revisão, dupla autorização e resolução de gastos anteriores",async()=>{
 const x=setup(),tenant="empresa-a",ctx=context("master-a");
 await x.api.saveDraft({clientePlataformaId:tenant,politica:x.config,revisaoEsperada:0},ctx);
 const command={clientePlataformaId:tenant,acao:"ATIVAR",motivo:"Ativar no piloto",revisaoEsperada:1,revisaoSituacaoEsperada:0};
 await assert.rejects(x.api.changeStatus(command,context("master-b")),{code:"permission-denied"});
 await assert.rejects(x.api.changeStatus(command,ctx),{code:"failed-precondition"});
 x.user("gerente-geral",tenant,"gerente",{permissoes:{solicitacoes:{aprovar:true}}});
 x.put("solicitacoes","legacy",{clientePlataformaId:tenant,tipo:"GASTO",status:"PENDENTE"});
 await assert.rejects(x.api.changeStatus(command,ctx),{code:"failed-precondition"});
 x.put("solicitacoes","legacy",{clientePlataformaId:tenant,tipo:"GASTO",status:"RECUSADA"});
 assert.equal((await x.api.changeStatus(command,ctx)).ativa,true);
 assert.equal((await x.api.readDraft({clientePlataformaId:tenant},ctx)).revisaoAtiva,1);
 await assert.rejects(x.api.changeStatus(command,ctx),{code:"aborted"});
 const waiting=await x.stage();assert.equal(waiting.pendente,true);
 assert.equal((await x.api.changeStatus({...command,acao:"DESATIVAR",revisaoSituacaoEsperada:1},ctx)).ativa,false);
 assert.equal((await x.stage()).solicitacaoId,waiting.solicitacaoId);
 assert.equal((await x.stage({...x.op,operacaoId:"novo"})).pendente,false);
});
