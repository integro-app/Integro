"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const admin = require("../functions/node_modules/firebase-admin");
const { criarRecuperacaoCredito } = require("../functions/v27-credit-recovery");
const { calcularConferencia } = require("../functions/box-reconciliation");
const local = /^(127\.0\.0\.1|localhost):\d+$/;
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", local);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || "", local);
if (!admin.apps.length) admin.initializeApp({projectId:"integro-novo"});
const db=admin.firestore(),func={https:{HttpsError:class extends Error{constructor(code,msg){super(msg);this.code=code;}}}};
const recovery=criarRecuperacaoCredito({db,admin,functions:func,diaAtual:()=>"2026-12-17"});
const a={auth:{uid:"rc-master-a"}}, b={auth:{uid:"rc-master-b"}}, seller={auth:{uid:"rc-seller-a"}};
const tenant="rc-company-a", foreign="rc-company-b";
const data=(client,overrides={})=>({acao:"ENCAMINHAR",clienteId:client,motivo:"Cliente parou de pagar",saldoEsperadoCentavos:12000,...overrides});
const denied=c=>e=>e.code===c;
const col=(n,id)=>db.collection(n).doc(id);
async function fixture(key,{due="2026-12-11",saldo=12000}={}){
 const client=key+"-cliente",sale=key+"-venda",box=key+"-caixa",parcel=key+"-parcela";
 const clientRef=col("clientes_operacionais",client),saleRef=col("vendas",sale),boxRef=col("caixas",box),parcelRef=col("parcelas",parcel);
 await Promise.all([
  clientRef.set({clientePlataformaId:tenant,nome:"Cliente QA",ativo:true,status:"INADIMPLENTE",vendedorAuthUid:seller.auth.uid,vendedorId:seller.auth.uid,equipeId:"equipe-qa",saldoDevedorCentavos:saldo,possuiVendaAtiva:true,vendaAtivaId:sale}),
  saleRef.set({clientePlataformaId:tenant,clienteId:client,clienteOperacionalId:client,caixaId:box,vendedorAuthUid:seller.auth.uid,ativo:true,status:"ATIVA",statusVenda:"ATIVA",saldoDevedorCentavos:12000,valorEmprestadoCentavos:10000}),
  boxRef.set({clientePlataformaId:tenant,status:"ABERTO",dataOperacional:"2026-12-17",saldoInicialCentavos:50000,saldoAtualCentavos:40000,vendedorAuthUid:seller.auth.uid}),
  parcelRef.set({clientePlataformaId:tenant,vendaId:sale,clienteId:client,vencimento:due,statusParcela:"PENDENTE",valorParcelaCentavos:12000,valorCentavos:12000,valorPagoCentavos:0}),
  col("lancamentos_financeiros",key+"-debito").set({clientePlataformaId:tenant,caixaId:box,tipoLancamento:"VENDA",origemId:sale,natureza:"DEBITO",statusLancamento:"CONFIRMADO",valorCentavos:10000})
 ]);
 return {client,sale,box,parcel,clientRef,saleRef,boxRef,parcelRef};
}
test.before(async()=>{
 await Promise.all([a,b,seller].map((x,i)=>col("usuarios",x.auth.uid).set({
   authUid:x.auth.uid,cargoChave:i===2?"vendedor":"master_local",
   clientePlataformaId:i===1?foreign:tenant,ativo:true,acessoLiberado:true,status:"ATIVO"
 })));
});
test.after(()=>admin.app().delete());
test("move R$120 uma vez, mantém caixa R$400 e preserva venda efetiva",async()=>{
 const f=await fixture("rc-valido");
 const before=(await f.boxRef.get()).data();
 const result=await Promise.all([recovery.executar(data(f.client),a),recovery.executar(data(f.client),a)]);
 assert.deepEqual(result.map(x=>x.repetido).sort(),[false,true]);
 assert.equal(result[0].id,result[1].id);
 const afterClient=(await f.clientRef.get()).data(),afterSale=(await f.saleRef.get()).data(),parcela=(await f.parcelRef.get()).data();
 assert.equal(afterSale.statusVenda,"EM_RECUPERACAO");
 assert.equal(afterSale.ativo,false);
 assert.equal(afterSale.saldoDevedorCentavos,12000);
 assert.equal(afterClient.vendedorAuthUid,"");
 assert.equal(afterClient.saldoDevedorCentavos,12000);
 assert.equal(parcela.statusParcela,"PENDENTE");
 assert.deepEqual((await f.boxRef.get()).data(),before);
 assert.equal((await db.collection("pagamentos").where("vendaId","==",f.sale).get()).size,0);
 const led=(await db.collection("lancamentos_financeiros").where("caixaId","==",f.box).get()).docs;
 assert.equal(led.length,1);
 const closing=calcularConferencia({box:{...before,id:f.box},sales:[{...afterSale,id:f.sale}],
  clients:[{...afterClient,id:f.client}],installments:[{...parcela,id:f.parcel}],payments:[],requests:[],visits:[],
  ledger:led.map(x=>({...x.data(),id:x.id})),ownerUid:seller.auth.uid,fail:(code,msg)=>{throw Error(code+":"+msg);}});
 assert.deepEqual(closing.inconsistencias,[]);
 assert.equal(closing.caixaFinalEsperadoCentavos,40000);
 assert.equal(closing.carteiraFinalCentavos,0);
 assert.equal(closing.pendenciasCobranca,0);
 assert.equal(closing.quantidadeVendas,1);
 const queue=await recovery.executar({acao:"LISTAR"},a);
 assert.equal(queue.itens.length,1);
 assert.equal(queue.itens[0].saldoDevedorCentavos,12000);
 assert.equal(queue.itens[0].parcelasVencidas,1);
 assert.equal((await recovery.executar({acao:"LISTAR"},b)).itens.length,0);
 await assert.rejects(recovery.executar({acao:"LISTAR"},seller),denied("permission-denied"));
 await assert.rejects(recovery.executar(data(f.client),b),denied("not-found"));
});
test("não cria caso para saldo divergente, prazo futuro ou vendedor",async()=>{
 for (const [name,opts] of [["diverge",{saldo:11900}],["futuro",{due:"2026-12-20"}]]){
   const f=await fixture("rc-"+name,opts);
   await assert.rejects(recovery.executar(data(f.client),a),denied("failed-precondition"));
   await assert.rejects(recovery.executar(data(f.client),seller),denied("permission-denied"));
   assert.equal((await f.saleRef.get()).data().status,"ATIVA");
   assert.equal((await f.clientRef.get()).data().recuperacaoCreditoId,undefined);
   assert.equal((await f.boxRef.get()).data().saldoAtualCentavos,40000);
 }
});
test("vendas simultâneas do cliente exigem revisão explícita",async()=>{
 const f=await fixture("rc-multi");
 await col("vendas","rc-multi-extra").set((await f.saleRef.get()).data());
 await assert.rejects(recovery.executar(data(f.client),a),denied("failed-precondition"));
 assert.equal((await f.saleRef.get()).data().status,"ATIVA");
});
test("painel: soma a fila inteira, filtra além da primeira página e não revela origem de outra empresa",async()=>{
 const scope={auth:{uid:"rc-dashboard-master"}}, org="rc-dashboard-org";
 await col("usuarios",scope.auth.uid).set({authUid:scope.auth.uid,cargoChave:"master_local",
   clientePlataformaId:org,ativo:true,acessoLiberado:true,status:"ATIVO"});
 const batch=db.batch();
 for(let i=0;i<80;i++){
   batch.set(col("recuperacao_credito","dash-"+String(i).padStart(3,"0")),{
     clientePlataformaId:org,clienteNome:i===77?"João do Sul":"Cliente "+i,
     saldoDevedorCentavos:i===77?24550:10000,clienteId:"dash-cliente-"+i,parcelasVencidas:i===77?3:1,
     equipeOrigemId:i===77?"dash-team":"",vendedorOrigemAuthUid:i===77?"dash-vendedor-fora":"",
     status:"A_NEGOCIAR",diaEncaminhamento:"2026-12-17"
   });
 }
 batch.set(col("equipes","dash-team"),{clientePlataformaId:org,nome:"Equipe Sul"});
 batch.set(col("usuarios","dash-vendedor-fora"),{clientePlataformaId:foreign,nome:"Não revelar"});
 await batch.commit();
 const summary=await recovery.executar({acao:"RESUMO"},scope);
 assert.deepEqual(summary,{clientes:80,saldoCentavos:814550,propostas:null,efetivados:0});
 assert.deepEqual(await recovery.executar({acao:"RESUMO"},b),{clientes:0,saldoCentavos:0,propostas:null,efetivados:0});
 await assert.rejects(recovery.executar({acao:"RESUMO"},seller),denied("permission-denied"));
 const normal=await recovery.executar({acao:"LISTAR"},scope);
 assert.equal(normal.itens.length,24);
 assert.ok(normal.cursor);
 const filters={acao:"LISTAR",busca:"joao",minimoCentavos:15000,minimoParcelas:2};
 const first=await recovery.executar(filters,scope);
 assert.equal(first.itens.length,0);
 assert.ok(first.cursor);
 const match=await recovery.executar({...filters,cursor:first.cursor},scope);
 assert.equal(match.itens.length,1);
 assert.equal(match.itens[0].clienteNome,"João do Sul");
 assert.equal(match.itens[0].equipeNome,"Equipe Sul");
 assert.equal(match.itens[0].vendedorNome,"");
 assert.equal(match.cursor,"");
 await assert.rejects(recovery.executar({acao:"LISTAR",minimoCentavos:2.5},scope),denied("invalid-argument"));
});
test("atalho de Vendas só encaminha o contrato selecionado e não contabiliza pagamento",async()=>{
 const f=await fixture("rc-atalho-venda");
 await assert.rejects(recovery.executar(data(f.client,{vendaEsperadaId:"venda-antiga"}),a),denied("failed-precondition"));
 assert.equal((await f.saleRef.get()).data().ativo,true);
 assert.equal((await f.clientRef.get()).data().recuperacaoCreditoId,undefined);
 const result=await recovery.executar(data(f.client,{vendaEsperadaId:f.sale}),a);
 assert.equal(result.saldoDevedorCentavos,12000);
 assert.equal((await f.saleRef.get()).data().statusVenda,"EM_RECUPERACAO");
 assert.equal((await f.boxRef.get()).data().saldoAtualCentavos,40000);
 assert.equal((await db.collection("pagamentos").where("vendaId","==",f.sale).get()).size,0);
 await assert.rejects(recovery.executar(data(f.client,{vendaEsperadaId:"venda-antiga"}),a),denied("failed-precondition"));
 const retry=await recovery.executar(data(f.client,{vendaEsperadaId:f.sale}),a);
 assert.equal(retry.id,result.id);assert.equal(retry.repetido,true);
});
test("índice de produção cobre a empresa e a ordem do somatório da fila",()=>{
 const {indexes}=require("../firestore.indexes.json");
 const summaryIndex=indexes.find(x=>x.collectionGroup==="recuperacao_credito" && x.queryScope==="COLLECTION");
 assert.deepEqual(summaryIndex?.fields,[
   {fieldPath:"clientePlataformaId",order:"ASCENDING"},
   {fieldPath:"saldoDevedorCentavos",order:"ASCENDING"}
 ]);
});

test("detalhe, score, promessa e acordo ficam vinculados à empresa sem mudar caixa, carteira ou parcelas",async()=>{
 const f=await fixture("rc-acordo");
 await f.clientRef.update({telefonePrincipal:"5550100",email:"qa@example.test",scoreAtual:73});
 const item=await recovery.executar(data(f.client),a);
 const caseRef=col("recuperacao_credito",item.id);
 const snapshot=async()=>Promise.all([f.boxRef,f.saleRef,f.clientRef,f.parcelRef].map(async ref=>(await ref.get()).data()));
 const before=await snapshot();
 const request=(acao,more={})=>({acao,casoId:item.id,...more});
 const detail=await recovery.executar(request("DETALHE"),a);
 assert.deepEqual(detail.cliente,{nome:"Cliente QA",telefone:"5550100",email:"qa@example.test",score:73});
 await assert.rejects(recovery.executar(request("DETALHE"),b),denied("not-found"));
 await assert.rejects(recovery.executar(request("DETALHE"),seller),denied("permission-denied"));
 const promise=(dia,versaoEsperada)=>request("REGISTRAR_PROMESSA",{dia,versaoEsperada,observacao:"Retorno combinado"});
 const deal=request("FORMALIZAR_ACORDO",{dia:"2026-12-20",valorCentavos:10000,condicoes:"Pagamento de R$100 na data"});
 await assert.rejects(recovery.executar(promise("2026-02-31",0),a),denied("invalid-argument"));
 await assert.rejects(recovery.executar(promise("2026-12-16",0),a),denied("invalid-argument"));
 await assert.rejects(recovery.executar(promise("2026-12-19",0),b),denied("not-found"));
 assert.equal((await recovery.executar(promise("2026-12-19",0),a)).promessa.versao,1);
 assert.equal((await recovery.executar(promise("2026-12-19",0),a)).promessa.versao,1);
 await assert.rejects(recovery.executar(promise("2026-12-21",0),a),denied("failed-precondition"));
 assert.equal((await recovery.executar(promise("2026-12-21",1),a)).promessa.versao,2);
 await assert.rejects(recovery.executar({...deal,valorCentavos:12001},a),denied("invalid-argument"));
 await assert.rejects(recovery.executar(deal,b),denied("not-found"));
 const saved=await Promise.all([recovery.executar(deal,a),recovery.executar(deal,a)]);
 assert.equal(saved[0].status,"ACORDO_FORMALIZADO");
 assert.deepEqual(saved[0],saved[1]);
 await assert.rejects(recovery.executar({...deal,valorCentavos:9999},a),denied("already-exists"));
 const stored=(await caseRef.get()).data();
 assert.equal(stored.lembretePromessaDia,"2026-12-21");
 assert.equal(stored.lembreteAcordoDia,"2026-12-20");
 assert.equal((await caseRef.collection("eventos").get()).size,3);
 assert.equal((await recovery.executar({acao:"RESUMO"},a)).efetivados,1);
 assert.deepEqual(await snapshot(),before);
 assert.equal((await db.collection("pagamentos").where("vendaId","==",f.sale).get()).size,0);

 const process=(day)=>criarRecuperacaoCredito({db,admin,functions:func,diaAtual:()=>day}).processarLembretes();
 const notices=()=>db.collection("notificacoes").where("destinatarioAuthUid","==",a.auth.uid).get();
 assert.deepEqual(await process("2026-12-19"),{enviados:0});
 const concurrent=await Promise.all([process("2026-12-20"), process("2026-12-20")]);
 assert.equal(concurrent[0].enviados+concurrent[1].enviados,1);
 const first=(await notices()).docs[0];
 assert.equal(first.data().rota.entidadeId,item.id);
 assert.equal(first.data().rota.aba,"acordo");
 assert.equal(first.data().clientePlataformaId,tenant);
 assert.equal(first.data().lida,false);
 await first.ref.update({lida:true,excluida:true});
 assert.deepEqual(await process("2026-12-20"),{enviados:0});
 assert.equal((await first.ref.get()).data().lida,true);
 assert.equal((await first.ref.get()).data().excluida,true);
 assert.deepEqual(await process("2026-12-21"),{enviados:1});
 assert.deepEqual((await notices()).docs.map(d=>d.data().rota.aba).sort(),["acordo","promessa"]);
 assert.equal((await db.collection("notificacoes").where("destinatarioAuthUid","==",b.auth.uid).get()).size,0);
 assert.deepEqual(await snapshot(),before);
});

test("agendador não entrega a usuário bloqueado ou que mudou de empresa",async()=>{
 for(const [uid,changed] of [["rc-blocked",{acessoLiberado:false}],["rc-moved",{clientePlataformaId:foreign}]]){
   const profile=col("usuarios",uid);
   await profile.set({authUid:uid,cargoChave:"master_local",clientePlataformaId:tenant,ativo:true,acessoLiberado:true});
   const f=await fixture(uid);
   const item=await recovery.executar(data(f.client),a);
   const ref=col("recuperacao_credito",item.id);
   const detail=await recovery.executar({acao:"DETALHE",casoId:item.id},a);
   assert.equal(detail.cliente.score,null);
   await recovery.executar({acao:"REGISTRAR_PROMESSA",casoId:item.id,dia:"2026-12-22",versaoEsperada:0},{auth:{uid}});
   await profile.update(changed);
   const scheduled=criarRecuperacaoCredito({db,admin,functions:func,diaAtual:()=>"2026-12-22"});
   assert.equal((await scheduled.processarLembretes()).enviados,0);
   assert.equal((await ref.get()).data().lembretePromessaDia,null);
   assert.equal((await db.collection("notificacoes").where("destinatarioAuthUid","==",uid).get()).size,0);
 }
});

test("quitação já registrada não vira dívida na fila, nem reverte caixa", async()=>{
 const f=await fixture("rc-quitado");
 await f.clientRef.update({saldoDevedorCentavos:0,possuiVendaAtiva:false});
 await f.saleRef.update({saldoDevedorCentavos:0,ativo:false,statusVenda:"QUITADA",status:"QUITADA"});
 await f.parcelRef.update({valorPagoCentavos:12000,statusParcela:"PAGA"});
 const cash=(await f.boxRef.get()).data();
 await assert.rejects(recovery.executar(data(f.client,{vendaEsperadaId:f.sale}),a),denied("failed-precondition"));
 const queue=await recovery.executar({acao:"LISTAR"},a);
 assert.ok(queue.itens.every(x=>x.clienteId!==f.client));
 assert.equal((await f.clientRef.get()).get("recuperacaoCreditoId"),undefined);
 assert.deepEqual((await f.boxRef.get()).data(),cash);
});
