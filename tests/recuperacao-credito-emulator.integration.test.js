"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const admin = require("../functions/node_modules/firebase-admin");
const { criarRecuperacaoCredito } = require("../functions/v27-credit-recovery");
const { vendaIdDeterministica } = require("../functions/financial-core");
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
async function fixture(key,{due="2026-12-11",saldo=12000,gerarVendaId}={}){
 const client=key+"-cliente",sale=gerarVendaId?.(key+"-cliente")||key+"-venda",box=key+"-caixa",parcel=key+"-parcela";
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
 const jornada={acao:"JORNADA_EQUIPE",equipeId:"equipe-qa",dia:"2026-12-17"};
 const encaminhados=await recovery.executar(jornada,a);
 assert.equal(encaminhados.itens.length,1);
 assert.equal(encaminhados.itens[0].valorEncaminhadoCentavos,12000);
 assert.equal((await recovery.executar(jornada,b)).itens.length,0);
 assert.equal((await recovery.executar({...jornada,dia:"2026-12-16"},a)).itens.length,0);
 assert.equal((await recovery.executar({...jornada,equipeId:"outra-equipe"},a)).itens.length,0);
 await assert.rejects(recovery.executar(jornada,seller),denied("permission-denied"));
 assert.equal((await recovery.executar({acao:"LISTAR"},b)).itens.length,0);
 await assert.rejects(recovery.executar({acao:"LISTAR"},seller),denied("permission-denied"));
 await assert.rejects(recovery.executar(data(f.client),b),denied("not-found"));
});

test("ficha operacional aceita espelho legado recíproco; vínculos incompletos ou externos são recusados",async()=>{
 const valid=await fixture("rc-legado-reciproco"), legacyId="rc-legado-reciproco-espelho";
 await valid.clientRef.update({clienteLegadoId:legacyId});
 await col("clientes",legacyId).set({clientePlataformaId:tenant,clienteOperacionalId:valid.client,ativo:true,excluido:false});
 const before=(await valid.boxRef.get()).data();
 assert.ok((await recovery.executar(data(valid.client),a)).id);
 assert.deepEqual((await valid.boxRef.get()).data(),before);
 for(const [key,mirror] of [
  ["faltante",null],
  ["externo",{clientePlataformaId:foreign}],
  ["errado",{clientePlataformaId:tenant,clienteOperacionalId:valid.client}],
  ["excluido",{clientePlataformaId:tenant,excluido:true}]
 ]){
  const f=await fixture("rc-legado-"+key), leg="rc-legado-"+key+"-espelho";
  await f.clientRef.update({clienteLegadoId:leg});
  if(mirror) await col("clientes",leg).set({clienteOperacionalId:f.client,...mirror});
  const boxBefore=(await f.boxRef.get()).data();
  await assert.rejects(recovery.executar(data(f.client),a),denied("failed-precondition"));
  assert.equal((await f.saleRef.get()).get("ativo"),true);
  assert.equal((await f.clientRef.get()).get("recuperacaoCreditoId"),undefined);
  assert.deepEqual((await f.boxRef.get()).data(),boxBefore);
 }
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
 assert.deepEqual(summary,{clientes:80,saldoCentavos:814550,propostas:0,efetivados:0,caixasRecuperacao:{CAIXA_RECUPERACAO:0},recuperadoCentavos:0});
 assert.deepEqual(await recovery.executar({acao:"RESUMO"},b),{clientes:0,saldoCentavos:0,propostas:0,efetivados:0,caixasRecuperacao:{CAIXA_RECUPERACAO:0},recuperadoCentavos:0});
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
test("encaminha o ID composto da venda real e não aceita origem inválida ou desatualizada",async()=>{
 const gerarVendaId=clienteId=>vendaIdDeterministica({tenantId:tenant,
   caixaId:"subcaixa_"+tenant+"_2026-12-17_"+"A".repeat(28)+"_"+"B".repeat(28),
   clienteId,operacaoId:"9b5f49c1-d357-44ba-ae18-33e1bf884f62"});
 const f=await fixture("rc-venda-longa",{gerarVendaId});
 assert.ok(f.sale.length>128);
 const before=await Promise.all([f.saleRef,f.clientRef,f.parcelRef,f.boxRef].map(async ref=>(await ref.get()).data()));
 for(const malformed of [f.sale+"/origem","",23,"x".repeat(1401),"é".repeat(751)]){
   await assert.rejects(recovery.executar(data(f.client,{vendaEsperadaId:malformed}),a),denied("invalid-argument"));
 }
 await assert.rejects(recovery.executar(data(f.client,{vendaEsperadaId:f.sale+"-outra"}),a),denied("failed-precondition"));
 assert.deepEqual(await Promise.all([f.saleRef,f.clientRef,f.parcelRef,f.boxRef].map(async ref=>(await ref.get()).data())),before);
 const payload=data(f.client,{vendaEsperadaId:f.sale});
 const result=await recovery.executar(payload,a),retry=await recovery.executar(payload,a);
 assert.equal(result.saldoDevedorCentavos,12000);
 assert.equal(retry.id,result.id);assert.equal(retry.repetido,true);
 const record=(await col("recuperacao_credito",result.id).get()).data();
 assert.equal(record.vendaId,f.sale);
 assert.equal((await f.saleRef.get()).get("statusVenda"),"EM_RECUPERACAO");
 assert.equal((await f.clientRef.get()).get("recuperacaoCreditoId"),result.id);
 assert.deepEqual((await f.parcelRef.get()).data(),before[2]);
 assert.deepEqual((await f.boxRef.get()).data(),before[3]);
 assert.equal((await db.collection("pagamentos").where("vendaId","==",f.sale).get()).size,0);
 const visible=await recovery.executar({acao:"LISTAR"},a);
 assert.equal(visible.itens.filter(item=>item.id===result.id).length,1);
 assert.equal((await recovery.executar({acao:"LISTAR"},b)).itens.some(item=>item.id===result.id),false);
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
 assert.deepEqual(detail.cliente,{nome:"Cliente QA",telefone:"5550100",email:"qa@example.test",score:73,documento:""});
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
 const saved=[await recovery.executar(deal,a),await recovery.executar(deal,a)];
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
 // Run successive deliveries to check retries without triggering the emulator's transaction lock timeouts.
 assert.equal((await process("2026-12-20")).enviados,1);
 assert.equal((await process("2026-12-20")).enviados,0);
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
   await scheduled.processarLembretes();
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

test("Proposta versionada pode ser retirada ou virar acordo aceito sem gerar caixa",async()=>{
 const f=await fixture("rc-negociacao");
 const item=await recovery.executar(data(f.client),a), casoId=item.id;
 const caixa=(await f.boxRef.get()).data(), signed={dia:"2026-12-23",valorCentavos:9900,condicoes:"Pagamento combinado"};
 const execute=(acao,more={},user=a)=>recovery.executar({acao,casoId,...more},user);
 const offer=(expected,more={})=>execute("REGISTRAR_PROPOSTA",{...signed,versaoPropostaEsperada:expected,...more});
 const before=(await recovery.executar({acao:"RESUMO"},a));
 const initial=await offer(0);
 assert.equal(initial.proposta.versao,1);
 assert.equal((await offer(0)).proposta.versao,1);
 assert.equal((await recovery.executar({acao:"RESUMO"},a)).propostas,before.propostas+1);
 assert.ok((await recovery.executar({acao:"LISTAR",etapa:"PROPOSTA",busca:"Cliente QA"},a)).itens.some(x=>x.id===casoId));
 await assert.rejects(execute("REGISTRAR_PROPOSTA",{...signed,versaoPropostaEsperada:0},b),denied("not-found"));
 await assert.rejects(offer(0,{valorCentavos:11000}),denied("failed-precondition"));
 const remove={observacao:"Cliente recusou",versaoPropostaEsperada:1};
 assert.equal((await execute("RETIRAR_PROPOSTA",remove)).proposta,null);
 assert.equal((await execute("RETIRAR_PROPOSTA",remove)).propostaVersao,2);
 assert.equal((await recovery.executar({acao:"RESUMO"},a)).propostas,before.propostas);
 const draft=await offer(2);
 assert.equal(draft.proposta.versao,3);
 await assert.rejects(execute("FORMALIZAR_ACORDO",{...signed,versaoPropostaEsperada:1}),denied("failed-precondition"));
 await assert.rejects(execute("FORMALIZAR_ACORDO",{...signed,valorCentavos:10000,versaoPropostaEsperada:3}),denied("failed-precondition"));
 const deal=await execute("FORMALIZAR_ACORDO",{...signed,versaoPropostaEsperada:3});
 assert.equal(deal.proposta,null);
 assert.equal(deal.acordo.valorCentavos,9900);
 assert.equal((await recovery.executar({acao:"RESUMO"},a)).efetivados,before.efetivados+1);
 assert.equal((await recovery.executar({acao:"RESUMO"},a)).propostas,before.propostas);
 assert.ok((await recovery.executar({acao:"LISTAR",etapa:"ACORDO"},a)).itens.some(x=>x.id===casoId));
 await assert.rejects(offer(3),denied("failed-precondition"));
 assert.equal((await col("recuperacao_credito",casoId).collection("eventos").get()).size,4);
 assert.equal((await db.collection("pagamentos").where("vendaId","==",f.sale).get()).size,0);
 assert.deepEqual((await f.boxRef.get()).data(),caixa);
 assert.equal((await f.clientRef.get()).get("saldoDevedorCentavos"),12000);
});

test("Plano divide centavos exatamente e respeita calendário de fevereiro",()=>{
 const {criarParcelasRecuperacao}=require("../functions/recovery-installments");
 const plan=criarParcelasRecuperacao({dia:"2027-01-31",valorCentavos:10000,quantidade:3,frequencia:"MENSAL"});
 assert.deepEqual(plan.map(p=>p.dia),["2027-01-31","2027-02-28","2027-03-31"]);
 assert.deepEqual(plan.map(p=>p.valorCentavos),[3334,3333,3333]);
 assert.throws(()=>criarParcelasRecuperacao({dia:"2027-02-29",valorCentavos:10000,quantidade:3,frequencia:"MENSAL"}));
 assert.throws(()=>criarParcelasRecuperacao({dia:"2027-01-01",valorCentavos:2,quantidade:3,frequencia:"SEMANAL"}));
});

test("Baixas de acordo são atômicas, seguem a configuração e estornam sem tocar a venda original", async()=>{
 const f=await fixture("rc-baixa");await f.boxRef.update({vendedorId:seller.auth.uid,equipeId:"equipe-qa"});
 const item=await recovery.executar(data(f.client),a), casoId=item.id;
 const execute=(acao,more={},user=a)=>recovery.executar({acao,casoId,...more},user);
 const deal={dia:"2026-12-17",valorCentavos:10000,condicoes:"Duas parcelas semanais",quantidade:2,frequencia:"SEMANAL"};
 await execute("FORMALIZAR_ACORDO",deal);
 const historical=await Promise.all([f.saleRef,f.clientRef,f.parcelRef].map(async x=>(await x.get()).data()));
 const details=await execute("DETALHE");
 assert.deepEqual(details.parcelas.map(p=>[p.dia,p.valorCentavos]),[["2026-12-17",5000],["2026-12-24",5000]]);
 const payment=(id,parcela,valor,destino,who=a)=>execute("REGISTRAR_RECEBIMENTO",{operacaoId:id,parcela,
   valorCentavos:valor,meio:"PIX",destinoEsperado:destino},who);
 const config=col("configuracoes_empresas",tenant);
 const setDest=dest=>config.set({clientePlataformaId:tenant,destinosRecebimento:{recuperacao:dest}});
 await assert.rejects(payment("qa-1",1,3000,"CAIXA_RECUPERACAO"),denied("failed-precondition"));
 await setDest("CAIXA_RECUPERACAO");
 await assert.rejects(payment("qa-outro",1,3000,"CAIXA_RECUPERACAO",b),denied("not-found"));
 await assert.rejects(payment("qa-vend",1,3000,"CAIXA_RECUPERACAO",seller),denied("permission-denied"));
 await assert.rejects(payment("qa-alto",1,5001,"CAIXA_RECUPERACAO"),denied("failed-precondition"));
 const one=await payment("qa-1",1,3000,"CAIXA_RECUPERACAO"), retry=await payment("qa-1",1,3000,"CAIXA_RECUPERACAO");
 assert.deepEqual(one,retry);
 assert.equal(one.caso.saldoAcordoCentavos,7000);
 assert.equal(one.caso.saldoDevedorCentavos,9000);
 assert.equal((await recovery.executar({acao:"RESUMO"},a)).caixasRecuperacao.CAIXA_RECUPERACAO,3000);
 assert.equal((await f.boxRef.get()).get("saldoAtualCentavos"),40000);
 await assert.rejects(payment("qa-1",1,2000,"CAIXA_RECUPERACAO"),denied("already-exists"));

 for(const unavailable of ["CAIXA_GERAL"]){
   await setDest(unavailable);
   assert.equal((await execute("DETALHE")).destinoRecebimento,"NAO_DEFINIDO");
   await assert.rejects(payment("qa-2",1,2000,"CAIXA_RECUPERACAO"),denied("failed-precondition"));
   await assert.rejects(payment("qa-2",1,2000,unavailable),denied("invalid-argument"));
 }
 await setDest("REPASSE_VENDEDOR");
 assert.equal((await execute("DETALHE")).destinoRecebimento,"REPASSE_VENDEDOR");
 await assert.rejects(payment("qa-2",1,2000,"CAIXA_RECUPERACAO"),denied("failed-precondition"));
 assert.equal((await execute("DETALHE")).caso.saldoAcordoCentavos,7000);
 const balances=async(user=a)=>(await recovery.executar({acao:"RESUMO"},user)).caixasRecuperacao;
 assert.deepEqual(await balances(),{CAIXA_RECUPERACAO:3000});
 assert.deepEqual(await balances(b),{CAIXA_RECUPERACAO:0});
 await setDest("CAIXA_RECUPERACAO");
 await payment("qa-2",1,2000,"CAIXA_RECUPERACAO");
 const full=await payment("qa-3",2,5000,"CAIXA_RECUPERACAO");
 assert.equal(full.caso.status,"ACORDO_QUITADO");assert.equal(full.caso.saldoDevedorCentavos,0);
 assert.deepEqual(await balances(),{CAIXA_RECUPERACAO:10000});
 const undo=(id)=>execute("ESTORNAR_RECEBIMENTO",{recebimentoId:id,motivo:"Comprovante corrigido"});
 await setDest("NAO_DEFINIDO");
 assert.equal((await undo("qa-3")).caso.saldoAcordoCentavos,5000);
 await undo("qa-3");
 assert.deepEqual(await balances(),{CAIXA_RECUPERACAO:5000});
 await undo("qa-2");
 await undo("qa-1");
 assert.deepEqual(await balances(),{CAIXA_RECUPERACAO:0});
 assert.equal((await f.boxRef.get()).get("saldoAtualCentavos"),40000);
 assert.equal((await db.collection("lancamentos_financeiros").where("caixaId","==",f.box).get()).size,1);
 const accounts=await db.collection("recuperacao_caixas").where("clientePlataformaId","==",tenant).get();
 assert.equal(accounts.size,1);
 const ledger=(await accounts.docs[0].ref.collection("movimentos").get()).docs.map(d=>d.data());
 assert.equal(ledger.length,6);
 assert.equal(ledger.reduce((sum,m)=>sum+(m.natureza==="CREDITO"?1:-1)*m.valorCentavos,0),0);
 assert.deepEqual(await Promise.all([f.saleRef,f.clientRef,f.parcelRef].map(async x=>(await x.get()).data())),historical);
 assert.equal((await execute("DETALHE")).recebimentos.filter(r=>r.estornado).length,3);
});

test("Acordo legado só ganha cronograma após confirmação e preserva o valor original",async()=>{
 const f=await fixture("rc-acordo-legado");
 const item=await recovery.executar(data(f.client),a);
 const caseRef=col("recuperacao_credito",item.id);
 await caseRef.update({status:"ACORDO_FORMALIZADO",acordo:{dia:"2026-12-16",valorCentavos:9999,
   condicoes:"Termos históricos mantidos",registradoPorAuthUid:a.auth.uid}});
 const schedule=(confirmed=true,quantidade=2)=>recovery.executar({acao:"CADASTRAR_CRONOGRAMA",casoId:item.id,
   confirmo:confirmed,quantidade,frequencia:"SEMANAL"},a);
 await assert.rejects(schedule(false),denied("failed-precondition"));
 await schedule();
 await schedule();
 await assert.rejects(schedule(true,3),denied("already-exists"));
 const after=(await caseRef.get()).data();
 assert.deepEqual(after.parcelasAcordo.map(p=>[p.dia,p.valorCentavos]),[["2026-12-16",5000],["2026-12-23",4999]]);
 assert.equal(after.acordo.condicoes,"Termos históricos mantidos");
 assert.equal(after.lembreteAcordoDia,"2026-12-23");
 assert.equal((await f.boxRef.get()).get("saldoAtualCentavos"),40000);
});

test("Todos os comprovantes ficam acessíveis, inclusive acima de 40 e na mesma data",async()=>{
 const f=await fixture("rc-recibos-paginados"), {id:casoId}=await recovery.executar(data(f.client),a);
 const execute=(acao,more={},actor=a)=>recovery.executar({acao,casoId,...more},actor);
 await execute("FORMALIZAR_ACORDO",{dia:"2026-12-17",valorCentavos:12000,condicoes:"Recebimentos parciais"});
 await col("configuracoes_empresas",tenant).set({clientePlataformaId:tenant,destinosRecebimento:{recuperacao:"CAIXA_RECUPERACAO"}});
 for(let i=0;i<41;i++)await execute("REGISTRAR_RECEBIMENTO",{operacaoId:"paging-"+String(i).padStart(2,"0"),
  parcela:1,valorCentavos:1,meio:"PIX",destinoEsperado:"CAIXA_RECUPERACAO"});
 const records=col("recuperacao_credito",casoId).collection("recebimentos");
 const batch=db.batch(), sameTimestamp=admin.firestore.Timestamp.fromMillis(Date.parse("2026-12-17T12:00:00Z"));
 for(const receipt of (await records.get()).docs)batch.update(receipt.ref,{criadoEm:sameTimestamp});
 await batch.commit();
 const first=await execute("DETALHE");
 assert.equal(first.recebimentos.length,40);
 assert.equal(first.recebimentosCursor,"paging-01");
 const last=await execute("DETALHE",{recebimentosCursor:first.recebimentosCursor});
 assert.deepEqual(last.recebimentos.map(r=>r.id),["paging-00"]);
 assert.equal(last.recebimentosCursor,null);
 assert.equal(new Set([...first.recebimentos,...last.recebimentos].map(r=>r.id)).size,41);
 // A página é scoped ao caso e ao tenant. Não serve como atalho para outro documento.
 await assert.rejects(execute("DETALHE",{recebimentosCursor:"not-in-this-case"}),denied("not-found"));
 await assert.rejects(execute("DETALHE",{recebimentosCursor:"../x"}),denied("invalid-argument"));
 await assert.rejects(execute("DETALHE",{recebimentosCursor:first.recebimentosCursor},b),denied("not-found"));
 const reverse=await execute("ESTORNAR_RECEBIMENTO",{recebimentoId:last.recebimentos[0].id,motivo:"Estorno comprovante anterior"});
 assert.equal(reverse.recebimento.estornado,true);
 assert.equal(reverse.caso.saldoAcordoCentavos,11960);
 assert.equal((await f.boxRef.get()).get("saldoAtualCentavos"),40000);
 assert.equal((await execute("DETALHE",{recebimentosCursor:first.recebimentosCursor})).recebimentos[0].estornado,true);
});

test("Repasse credita o caixa único aberto do vendedor de origem, não a carteira, e estorna no caixa original",async()=>{
 const f=await fixture("rc-repasse"), originalSeller="rc-repasse-vendedor";
 const ownerFields={vendedorAuthUid:originalSeller,vendedorId:originalSeller,equipeId:"rc-repasse-equipe"};
 await Promise.all([
  col("usuarios",originalSeller).set({authUid:originalSeller,cargoChave:"vendedor",clientePlataformaId:tenant,equipeId:ownerFields.equipeId,ativo:true,acessoLiberado:true,status:"ATIVO"}),
  f.clientRef.update(ownerFields),f.saleRef.update(ownerFields),f.boxRef.update({...ownerFields,carteiraFinalCentavos:0,totalIngressosCentavos:0})
 ]);
 const item=await recovery.executar(data(f.client),a),casoId=item.id;
 const execute=(acao,more={},who=a)=>recovery.executar({acao,casoId,...more},who);
 await execute("FORMALIZAR_ACORDO",{dia:"2026-12-17",valorCentavos:12000,condicoes:"À vista",quantidade:1,frequencia:"UNICA"});
 const history=await Promise.all([f.saleRef,f.clientRef,f.parcelRef].map(async x=>(await x.get()).data()));
 const config=col("configuracoes_empresas",tenant);
 const setDest=dest=>config.set({clientePlataformaId:tenant,destinosRecebimento:{recuperacao:dest}});
 await setDest("REPASSE_VENDEDOR");
 const payment=(id,valor=3000,destinoEsperado="REPASSE_VENDEDOR",who=a)=>execute("REGISTRAR_RECEBIMENTO",{operacaoId:id,parcela:1,valorCentavos:valor,meio:"PIX",destinoEsperado},who);
 await assert.rejects(payment("fora",3000,"REPASSE_VENDEDOR",b),denied("not-found"));
 await assert.rejects(payment("troca",3000,"CAIXA_RECUPERACAO"),denied("failed-precondition"));
 // Abertura duplicada não seleciona um caixa arbitrário.
 const duplicate=col("caixas","rc-repasse-duplicado");
 await duplicate.set((await f.boxRef.get()).data());
 await assert.rejects(payment("duplicado"),denied("failed-precondition"));
 await duplicate.delete();
 await f.boxRef.update({status:"FECHADO"});
 await assert.rejects(payment("fechado"),denied("failed-precondition"));
 await f.boxRef.update({status:"ABERTO"});
 const [first,retry]=await Promise.all([payment("recebido"),payment("recebido")]);
 assert.deepEqual(first,retry);assert.equal(first.caso.saldoAcordoCentavos,9000);
 assert.equal(first.recebimento.destino,"REPASSE_VENDEDOR");
 assert.equal((await f.boxRef.get()).get("saldoAtualCentavos"),43000);
 assert.equal((await f.boxRef.get()).get("totalIngressosCentavos"),3000);
 assert.equal((await f.boxRef.get()).get("carteiraFinalCentavos"),0);
 const getLedger=async()=>(await db.collection("lancamentos_financeiros").where("caixaId","==",f.box).get()).docs.map(x=>({id:x.id,...x.data()}));
 const check=async(expected)=>{
   const close=calcularConferencia({box:{id:f.box,...(await f.boxRef.get()).data()},sales:[{id:f.sale,...history[0]}],clients:[{id:f.client,...history[1]}],
    installments:[{id:f.parcel,...history[2]}],payments:[],requests:[],visits:[],ledger:await getLedger(),ownerUid:originalSeller,fail:(code,msg)=>{throw Error(code+":"+msg);}});
   assert.deepEqual(close.inconsistencias,[]);assert.equal(close.caixaFinalEsperadoCentavos,expected);assert.equal(close.carteiraFinalCentavos,0);
 };
 await check(43000);
 const undo=()=>execute("ESTORNAR_RECEBIMENTO",{recebimentoId:"recebido",motivo:"Comprovante corrigido"});
 // Estorno usa a origem, mesmo depois de a empresa trocar sua configuração.
 await setDest("CAIXA_RECUPERACAO");await f.boxRef.update({status:"FECHADO"});
 await assert.rejects(undo(),denied("failed-precondition"));
 await f.boxRef.update({status:"REABERTO",saldoAtualCentavos:2000});
 await assert.rejects(undo(),denied("failed-precondition"));
 await f.boxRef.update({saldoAtualCentavos:43000});
 const reversed=await undo(), idem=await undo();
 assert.deepEqual(reversed,idem);
 assert.equal(reversed.caso.saldoAcordoCentavos,12000);
 assert.equal((await f.boxRef.get()).get("saldoAtualCentavos"),40000);
 assert.equal((await f.boxRef.get()).get("totalIngressosCentavos"),0);
 await check(40000);
 const ledger=await getLedger();
 assert.equal(ledger.filter(x=>x.origem==="RECUPERACAO_CREDITO").length,2);
 assert.equal(ledger.find(x=>x.tipoLancamento==="INGRESSO").statusLancamento,"ESTORNADO");
 assert.equal(ledger.find(x=>x.tipoLancamento==="ESTORNO").natureza,"DEBITO");
 assert.deepEqual(await Promise.all([f.saleRef,f.clientRef,f.parcelRef].map(async x=>(await x.get()).data())),history);
});
