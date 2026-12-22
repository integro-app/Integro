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

// A mesma proteção de sessão usada pelos exports, sobre Firestore real emulado.
const { criarProtecaoSessao } = require("../functions/session-authorization");
const core = require("../functions/financial-core");
function protectedApi(database = db) {
  const guard = criarProtecaoSessao({ db: database, functions });
  const payments = criarPagamentosFinanceirosEmpresariais({ admin, functions, db: guard.db });
  const fluxo = criarFluxosFinanceirosV27({ admin, functions, db: guard.db, pagamentosFinanceirosEmpresariais: payments });
  return {
    pagamento: guard.protect(payments.registrarPagamento),
    atribuir: guard.protect(fluxo.solicitarAtribuicao),
    alterar: guard.protect(fluxo.solicitarAlteracao),
    decidir: guard.protect(fluxo.decidirSolicitacao),
    estornar: guard.protect(fluxo.estornarPagamento)
  };
}
async function sessaoFinanceira(name="master") {
  const uid=context(name).auth.uid, sid="sessao-qa-"+name;
  const ref=db.collection("sessoes_usuarios").doc(uid);
  await ref.set({uid,clientePlataformaId:tenant,sessionId:sid,encerrada:false,expiresAtMs:Date.now()+120000});
  return {ref,ctx:{auth:{uid,token:{integroSessionId:sid}}}};
}

test("os cinco handlers financeiros protegidos rejeitam sessão revogada antes de gravar",async()=>{
  const f=await seed("sessao-revogada","EDICAO"), {ref,ctx}=await sessaoFinanceira();
  const api=protectedApi();
  await ref.set({encerrada:true},{merge:true});
  const calls=[
    ()=>api.pagamento({contaId:f.conta.id,operacaoId:"revogada",valorPagoCentavos:3000},ctx),
    ()=>api.atribuir({contaId:f.conta.id,responsavelAuthUid:ctx.auth.uid},ctx),
    ()=>api.alterar({contaId:f.conta.id,patch:{descricao:"Indevida"}},ctx),
    ()=>api.decidir({solicitacaoId:f.request.id,decisao:"APROVAR"},ctx),
    ()=>api.estornar({pagamentoId:"invalidado",motivo:"Teste revogado"},ctx)
  ];
  for(const call of calls) await assert.rejects(call(),{code:"permission-denied"});
  assert.equal((await f.conta.get()).data().descricao,"Original QA");
  assert.equal((await f.conta.get()).data().saldoCentavos,10000);
  assert.equal((await f.request.get()).data().status,"PENDENTE");
});

test("revogação concorrente entre autorização inicial e alteração direta impede conta e auditoria",async()=>{
  const f=await seed("corrida-revogacao","EDICAO"),{ref,ctx}=await sessaoFinanceira();
  await f.conta.set({criadoPorAuthUid:ctx.auth.uid,criadoEmTexto:core.hojeSP()+"T12:00:00Z"},{merge:true});
  let disparou=false;
  const database=new Proxy(db,{
    get(target,prop) {
      if(prop==="runTransaction")return async(handler,...opts)=>{
        if(!disparou){disparou=true;await ref.set({encerrada:true},{merge:true});}
        return db.runTransaction(handler,...opts);
      };
      const val=Reflect.get(target,prop);
      return typeof val==="function"?val.bind(target):val;
    }
  });
  await assert.rejects(protectedApi(database).alterar({contaId:f.conta.id,patch:{descricao:"Indevida"}},ctx),{code:"permission-denied"});
  assert.equal(disparou,true);
  assert.equal((await f.conta.get()).data().descricao,"Original QA");
  assert.equal((await db.collection("financeiro_auditoria").where("entidadeId","==",f.conta.id).get()).size,0);
});

test("solicitação retroativa concorrente cria um pedido e notificação por aprovador; aceite e estorno auditáveis",async()=>{
  const f=await seed("retroativo-sessao","EDICAO"),{ctx}=await sessaoFinanceira();
  const api=protectedApi();
  await db.collection("configuracoes_empresas").doc(tenant).set({financeiro:{baixaRetroativaExigeAprovacao:true}},{merge:true});
  const entrada={contaId:f.conta.id,operacaoId:"retroativo-sessao",valorPagoCentavos:3000,dataPagamento:"2026-01-01"};
  const results=await Promise.all([api.pagamento(entrada,ctx),api.pagamento(entrada,ctx)]);
  assert.equal(results[0].solicitacaoId,results[1].solicitacaoId);
  const req=db.collection("financeiro_solicitacoes").doc(results[0].solicitacaoId);
  assert.equal((await req.get()).data().status,"PENDENTE");
  assert.equal((await f.conta.get()).data().saldoCentavos,10000);
  const notifications=await db.collection("notificacoes").where("entidadeId","==",req.id).get();
  assert.equal(notifications.size,1);
  const aprovador=await sessaoFinanceira("gerente");
  await api.decidir({solicitacaoId:req.id,decisao:"APROVAR"},aprovador.ctx);
  const paymentId=(await req.get()).data().pagamentoId;
  assert.equal((await f.conta.get()).data().saldoCentavos,7000);
  const reversals=await Promise.allSettled([
    api.estornar({pagamentoId:paymentId,motivo:"Estorno QA"},ctx),
    api.estornar({pagamentoId:paymentId,motivo:"Estorno QA"},aprovador.ctx)
  ]);
  assert.equal(reversals.filter(r=>r.status==="fulfilled").length,1);
  assert.equal((await f.conta.get()).data().saldoCentavos,10000);
  assert.equal((await db.collection("financeiro_auditoria").where("entidadeId","==",paymentId).where("acao","==","ESTORNAR_PAGAMENTO").get()).size,1);
});

const { criarAprovacoesClientesV27 } = require("../functions/v27-client-approvals");
const { criarAprovacoesVendaV27 } = require("../functions/v27-sales-approvals");
test("duplicidade: solicitação e decisão transacionais preservam notificação e autorização sob concorrência",async()=>{
  const guard=criarProtecaoSessao({db,functions});
  const api=criarAprovacoesClientesV27({admin,functions,db:guard.db});
  const solicitar=guard.protect(api.solicitar), decidir=guard.protect(api.decidir);
  const vendedor=await sessaoFinanceira("vendedor"),master=await sessaoFinanceira("master"),gerente=await sessaoFinanceira("gerente");
  await db.collection("clientes_operacionais").doc("qa-duplicidade").set({
    clientePlataformaId:tenant,documentoNormalizado:"52998224725",vendedorAuthUid:"vendedor-outro",excluido:false
  });
  const data={chaveDuplicidade:"doc_52998224725_tel_sem",documentoNormalizado:"52998224725"};
  const pedidos=await Promise.all([solicitar(data,vendedor.ctx),solicitar(data,vendedor.ctx)]);
  assert.equal(pedidos[0].solicitacaoId,pedidos[1].solicitacaoId);
  const id=pedidos[0].solicitacaoId;
  const req=db.collection("solicitacoes").doc(id);
  const aviso=await db.collection("notificacoes").where("entidadeId","==",id).get();
  assert.equal(aviso.size,2);
  await aviso.docs[0].ref.set({lida:true},{merge:true});
  await solicitar(data,vendedor.ctx);
  assert.equal((await aviso.docs[0].ref.get()).data().lida,true,"reenvio não reabre notificação lida");
  await master.ref.set({encerrada:true},{merge:true});
  await assert.rejects(decidir({solicitacaoId:id,decisao:"APROVAR"},master.ctx),{code:"permission-denied"});
  assert.equal((await req.get()).data().status,"PENDENTE");
  const masterAtual=await sessaoFinanceira("master");
  const results=await Promise.allSettled([
    decidir({solicitacaoId:id,decisao:"APROVAR"},masterAtual.ctx),
    decidir({solicitacaoId:id,decisao:"REJEITAR",motivo:"QA rejeitado"},gerente.ctx)
  ]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  const current=(await req.get()).data();
  const autorizacao=await db.collection("clientes_duplicidade_autorizacoes").doc("dup_"+vendedor.ctx.auth.uid+"_doc_52998224725_tel_sem").get();
  assert.equal(autorizacao.exists,current.status==="APROVADA");
  const decisoes=(await db.collection("notificacoes").where("entidadeId","==",id).get()).docs.filter(doc=>doc.id.startsWith("dup_dec_"));
  assert.equal(decisoes.length,1);
  assert.equal(decisoes[0].data().tipo,current.status==="APROVADA"?"CADASTRO_DUPLICADO_APROVADO":"CADASTRO_DUPLICADO_REJEITADO");
});

test("venda com saldo: sessão revogada não decide; concorrência preserva notificação com log e autorização",async()=>{
  const guard=criarProtecaoSessao({db,functions}),api=criarAprovacoesVendaV27({admin,functions,db:guard.db}),decidir=guard.protect(api.decidir);
  const master=await sessaoFinanceira("master"),gerente=await sessaoFinanceira("gerente");
  const id="qa-venda-com-saldo", vendedor=context("vendedor").auth.uid;
  const cliente=db.collection("clientes_operacionais").doc("qa-venda-saldo-cliente");
  await cliente.set({clientePlataformaId:tenant,vendedorAuthUid:vendedor,saldoDevedorCentavos:10000});
  await db.collection("solicitacoes").doc(id).set({clientePlataformaId:tenant,tipo:"VENDA_COM_SALDO_ATIVO",status:"PENDENTE",
    clienteOperacionalId:cliente.id,vendedorAuthUid:vendedor,valorEmprestadoCentavos:3000,saldoAtualCentavos:10000});
  await master.ref.set({encerrada:true},{merge:true});
  await assert.rejects(decidir({solicitacaoId:id,decisao:"APROVAR"},master.ctx),{code:"permission-denied"});
  const masterAtual=await sessaoFinanceira("master");
  const resultados=await Promise.allSettled([
    decidir({solicitacaoId:id,decisao:"APROVAR"},masterAtual.ctx),
    decidir({solicitacaoId:id,decisao:"REJEITAR",motivo:"QA rejeitado"},gerente.ctx)
  ]);
  assert.equal(resultados.filter(x=>x.status==="fulfilled").length,1);
  const pedido=(await db.collection("solicitacoes").doc(id).get()).data();
  assert.equal(Boolean((await cliente.get()).data().vendaComSaldoAutorizada),pedido.status==="APROVADA");
  assert.equal((await db.collection("logs").where("solicitacaoId","==",id).get()).size,1);
  const aviso=await db.collection("notificacoes").where("entidadeId","==",id).get();
  assert.equal(aviso.size,1);
  await aviso.docs[0].ref.set({lida:true},{merge:true});
  const retry=await decidir({solicitacaoId:id,decisao:pedido.status==="APROVADA"?"APROVAR":"REJEITAR",motivo:"QA rejeitado"},
    pedido.status==="APROVADA"?masterAtual.ctx:gerente.ctx);
  assert.equal(retry.idempotente,true);
  assert.equal((await aviso.docs[0].ref.get()).data().lida,true);
});
