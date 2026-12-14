"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("../functions/node_modules/firebase-admin");
const {criarFluxosFinanceirosV27}=require("../functions/v27-finance-workflows");
const {criarPagamentosFinanceirosEmpresariais}=require("../functions/enterprise-finance-payments");

if(!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||""))
  throw new Error("Este teste exige Firestore emulado no próprio computador.");
const app=admin.initializeApp({projectId:"integro-novo"},"qa-aprovacoes-atomicas");
const db=app.firestore();
test.after(async()=>app.delete());
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const functions={https:{HttpsError}};
const pagamentosFinanceirosEmpresariais=criarPagamentosFinanceirosEmpresariais({admin,functions,db});
const workflow=criarFluxosFinanceirosV27({admin,functions,db,pagamentosFinanceirosEmpresariais});
const tenant="tenant-aprovacao-atomica";
const profiles={gerente:"GERENTE",master:"MASTER_LOCAL",vendedor:"VENDEDOR",externo:"GERENTE"};
test.before(async()=>{
  await Promise.all(Object.entries(profiles).map(([name,tipoUsuario])=>{
    const authUid="qa-aprovacao-"+name;
    return db.collection("usuarios").doc(authUid).set({authUid,tipoUsuario,acessoLiberado:true,status:"ATIVO",clientePlataformaId:name==="externo"?"tenant-isolado-"+tenant:tenant});
  }));
});
const context=name=>({auth:{uid:"qa-aprovacao-"+name}});
async function seed(key,tipo,amount=3000){
  const contaId="qa-aprovacao-conta-"+key, solicitacaoId="qa-aprovacao-solicitacao-"+key;
  const conta=db.collection("financeiro_contas").doc(contaId);
  const request=db.collection("financeiro_solicitacoes").doc(solicitacaoId);
  await Promise.all([
    conta.set({clientePlataformaId:tenant,descricao:"Original QA",tipoMovimento:"PAGAR",status:"A_VENCER",valorCentavos:10000,saldoCentavos:10000,valorPagoCentavos:0}),
    request.set({clientePlataformaId:tenant,tipo,status:"PENDENTE",contaId,solicitanteAuthUid:context("vendedor").auth.uid,
      patch:{descricao:"Alterado QA",valorCentavos:12000},pagamentoEntrada:{contaId,operacaoId:"qa-operacao-"+key,valorPagoCentavos:amount,dataPagamento:"2026-11-30"}})
  ]);
  return {conta,request,decide:(decisao,name="master")=>workflow.decidirSolicitacao({solicitacaoId,decisao,motivo:decisao==="REJEITAR"?"Motivo de teste":""},context(name))};
}
async function race(f){
  const results=await Promise.allSettled([f.decide("APROVAR"),f.decide("REJEITAR","gerente")]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.find(r=>r.status==="rejected")?.reason?.code,"failed-precondition");
  const result=results.find(r=>r.status==="fulfilled").value;
  const current=(await f.request.get()).data();
  assert.equal(current.status,result.status);
  const audit=await db.collection("financeiro_auditoria").where("entidadeId","==",f.request.id).get();
  assert.equal(audit.size,1);
  const notification=await db.collection("notificacoes").where("entidadeId","==",f.request.id).get();
  assert.equal(notification.size,1);
  assert.equal(notification.docs[0].data().tipo,result.status==="APROVADA"?"FINANCEIRO_APROVADO":"FINANCEIRO_REJEITADO");
  return current;
}
test("duas decisões opostas produzem uma única atualização de lançamento e auditoria",async()=>{
  const f=await seed("edicao","EDICAO");
  const current=await race(f);
  const account=(await f.conta.get()).data();
  assert.equal(account.saldoCentavos,current.status==="APROVADA"?12000:10000);
  assert.equal(account.descricao,current.status==="APROVADA"?"Alterado QA":"Original QA");
});
test("aprovação ou rejeição de baixa retroativa fica coerente com pagamento e saldo",async()=>{
  const f=await seed("retroativo-concorrente","PAGAMENTO_RETROATIVO");
  const current=await race(f);
  const account=(await f.conta.get()).data();
  const payment=await db.collection("financeiro_pagamentos").where("contaId","==",f.conta.id).get();
  const approved=current.status==="APROVADA";
  assert.equal(payment.size,approved?1:0);
  assert.equal(account.saldoCentavos,approved?7000:10000);
  if(approved)assert.equal(payment.docs[0].id,current.pagamentoId);
});
test("baixa inválida ou fora do perfil não confirma solicitação nem mexe no saldo",async()=>{
  const f=await seed("retroativo-invalido","PAGAMENTO_RETROATIVO",15000);
  for(const role of ["vendedor","externo"])await assert.rejects(f.decide("APROVAR",role),{code:"permission-denied"});
  await assert.rejects(f.decide("APROVAR"),{code:"failed-precondition"});
  assert.equal((await f.request.get()).data().status,"PENDENTE");
  assert.equal((await f.conta.get()).data().saldoCentavos,10000);
  assert.equal((await db.collection("financeiro_pagamentos").where("contaId","==",f.conta.id).get()).size,0);
});
test("baixa retroativa válida grava decisão e pagamento uma vez",async()=>{
  const f=await seed("retroativo-aprovado","PAGAMENTO_RETROATIVO");
  assert.deepEqual(await f.decide("APROVAR"),{ok:true,status:"APROVADA"});
  const current=(await f.request.get()).data();
  const account=(await f.conta.get()).data();
  assert.equal(account.saldoCentavos,7000);
  assert.equal((await db.collection("financeiro_pagamentos").doc(current.pagamentoId).get()).data().aprovacaoSolicitacaoId,f.request.id);
  await assert.rejects(f.decide("APROVAR","gerente"),{code:"failed-precondition"});
  assert.equal((await f.conta.get()).data().saldoCentavos,7000);
});
