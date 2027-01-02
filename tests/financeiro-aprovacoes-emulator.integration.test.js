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
const financeAdmin={auth:()=>admin.auth(app),firestore:admin.firestore};
const workflow=criarFluxosFinanceirosV27({admin:financeAdmin,functions,db,pagamentosFinanceirosEmpresariais});
const tenant="tenant-aprovacao-atomica";
const qaPassword="Senha-teste-isolada-2026";
const profiles={gerente:"GERENTE",master:"MASTER_LOCAL",vendedor:"VENDEDOR",externo:"GERENTE"};
test.before(async()=>{
  await Promise.all(Object.entries(profiles).map(([name,tipoUsuario])=>{
    const authUid="qa-aprovacao-"+name;
    return Promise.all([admin.auth(app).createUser({uid:authUid,email:authUid+"@example.test",password:qaPassword}),db.collection("usuarios").doc(authUid).set({authUid,tipoUsuario,permissoes:{controleFinanceiro:{ver:true}},acessoLiberado:true,status:"ATIVO",clientePlataformaId:name==="externo"?"tenant-isolado-"+tenant:tenant})]);
  }));
});
const context=name=>({auth:{uid:"qa-aprovacao-"+name}});
async function proof(name="master"){
  const host=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if(!/^(localhost|127\.0\.0\.1):\d+$/.test(host||""))throw Error("Auth Emulator local obrigatório.");
  const response=await fetch("http://"+host+"/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:context(name).auth.uid+"@example.test",password:qaPassword,returnSecureToken:true})});
  const payload=await response.json();assert.ok(payload.idToken,JSON.stringify(payload));return payload.idToken;
}

async function seed(key,tipo,amount=3000){
  const contaId="qa-aprovacao-conta-"+key, solicitacaoId="qa-aprovacao-solicitacao-"+key;
  const conta=db.collection("financeiro_contas").doc(contaId);
  const request=db.collection("financeiro_solicitacoes").doc(solicitacaoId);
  await Promise.all([
    conta.set({clientePlataformaId:tenant,descricao:"Original QA",tipoMovimento:"PAGAR",status:"A_VENCER",valorCentavos:10000,saldoCentavos:10000,valorPagoCentavos:0}),
    request.set({clientePlataformaId:tenant,tipo,status:"PENDENTE",contaId,solicitanteAuthUid:context("vendedor").auth.uid,
      patch:{descricao:"Alterado QA",valorCentavos:12000},pagamentoEntrada:{contaId,operacaoId:"qa-operacao-"+key,valorPagoCentavos:amount,dataPagamento:"2026-11-30"}})
  ]);
  return {conta,request,decide:async(decisao,name="master")=>workflow.decidirSolicitacao({solicitacaoId,decisao,motivo:decisao==="REJEITAR"?"Motivo de teste":"",...(tipo==="EDICAO"&&decisao==="APROVAR"?{confirmacaoToken:await proof(name)}:{})},context(name))};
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
  const fluxo = criarFluxosFinanceirosV27({ admin:financeAdmin, functions, db: guard.db, pagamentosFinanceirosEmpresariais: payments });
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
  await assert.rejects(protectedApi(database).alterar({contaId:f.conta.id,patch:{descricao:"Indevida"},operacaoId:"qa-revogacao-01",confirmacaoToken:await proof()},ctx),{code:"permission-denied"});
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

test("travas operacionais executam venda, gasto e quitação uma única vez após aprovação",async()=>{
  const {createApprovalWorkflow,POLICY_COLLECTION,REQUEST_COLLECTION}=require("../functions/operational-approval-transactions");
  const {criarOperacoesFinanceiras}=require("../functions/financial-callables");
  const {movimentarCaixa}=require("../functions/cash-movements");
  const {criarRecebimentoMasterLocal}=require("../functions/master-local-operational-receipts");
  const {criarCorrecoesBaixaVendedor}=require("../functions/seller-collection-corrections");
  const core=require("../functions/financial-core");
  const deps={admin,functions,db},guard=createApprovalWorkflow(deps),finance=criarOperacoesFinanceiras(deps);
  const receipt=criarRecebimentoMasterLocal(deps),flexible=criarCorrecoesBaixaVendedor(deps);
  const tid="qa-travas-operacionais", seller="qa-travas-vendedor",master="qa-travas-master",manager="qa-travas-gerente", outside="qa-travas-externo",team="qa-travas-norte",box="qa-travas-caixa",cat="qa-travas-gasto",today=core.hojeSP();
  const person=(uid,role,tenant=tid,permissoes={})=>db.collection("usuarios").doc(uid).set({authUid:uid,id:uid,tipoUsuario:role,cargoChave:role,acessoLiberado:true,ativo:true,status:"ATIVO",clientePlataformaId:tenant,equipeId:team,permissoes});
  const operations=["VENDA","GASTO","QUITACAO"].map((tipo,i)=>({id:"r"+i,tipo,escopo:"EMPRESA",alvoId:"",ativo:true,limiteOperacaoCentavos:1000}));
  await Promise.all([person(seller,"vendedor"),person(master,"master_local"),person(manager,"gerente",tid,{solicitacoes:{aprovar:true}}),person(outside,"master_local","outro-travas"),
    db.collection("equipes").doc(team).set({clientePlataformaId:tid,nome:"Norte",ativo:true}),
    db.collection("caixas").doc(box).set({clientePlataformaId:tid,vendedorAuthUid:seller,vendedorId:seller,equipeId:team,status:"ABERTO",ativo:true,dataOperacional:today,saldoInicialCentavos:80000,saldoAtualCentavos:80000,saldoAtual:800,carteiraFinalCentavos:0}),
    db.collection("categoriasMovimentacao").doc(cat).set({clientePlataformaId:tid,tipo:"GASTO",status:"ATIVO",ativo:true,nome:"Despesa QA"}),
    db.collection(POLICY_COLLECTION).doc(tid).delete()]);
  const ctx=uid=>({auth:{uid}});
  const saved=await guard.saveDraft({clientePlataformaId:tid,revisaoEsperada:0,politica:{versao:1,regras:operations}},ctx(master));
  assert.equal(saved.ativa,false);
  const activation={clientePlataformaId:tid,acao:"ATIVAR",revisaoEsperada:1,revisaoSituacaoEsperada:0,motivo:"Ativação fictícia QA"};
  await assert.rejects(guard.changeStatus(activation,ctx(master)),{code:"failed-precondition"});
  await db.collection("usuarios").doc(manager).update({equipeId:""});
  assert.equal((await guard.changeStatus(activation,ctx(master))).ativa,true);
  await assert.rejects(guard.changeStatus(activation,ctx(master)),{code:"aborted"});
  const saldo=async()=> (await db.collection("caixas").doc(box).get()).data().saldoAtualCentavos;
  const execute=(approver,decision,sid)=>guard.decide({solicitacaoId:sid,decisao:decision},ctx(approver),(tx,request,actor)=>{
    const internal={tx,request,approver:actor},context=ctx(approver);
    if(request.payload.rota==="VENDA")return finance.registrarVenda(request.payload,context,internal);
    if(["GASTO","GASTO_EDICAO"].includes(request.payload.rota))return movimentarCaixa(deps,request.payload,context,internal);
    if(request.payload.rota==="QUITACAO_MASTER")return receipt(request.payload,context,internal);
    if(request.payload.rota==="QUITACAO_FLEXIVEL")return flexible.corrigir(request.payload,context,internal);
    return finance.registrarPagamento(request.payload,context,internal);
  });
  async function sale(key,principal=10000,parcelas=1){
    const clienteId="qa-travas-cliente-"+key,operacaoId="qa-travas-venda-"+key;
    await db.collection("clientes_operacionais").doc(clienteId).set({clientePlataformaId:tid,vendedorAuthUid:seller,vendedorId:seller,equipeId:team,nome:"Cliente QA",saldoDevedorCentavos:0,saldoDevedor:0,ativo:true,status:"ATIVO"});
    const payload={caixaId:box,clienteId,clienteOperacionalId:clienteId,operacaoId,valorEmprestadoCentavos:principal,valorTotalCentavos:principal,taxaJuros:0,quantidadeParcelas:parcelas,primeiraCobranca:today,frequencia:"DIARIA",tipoVenda:"NOVA"};
    const before=await saldo(),pending=await finance.registrarVenda(payload,ctx(seller));
    assert.equal(pending.pendente,true);assert.equal(await saldo(),before);
    assert.equal((await db.collection("vendas").where("operacaoId","==",operacaoId).get()).size,0);
    assert.equal((await finance.registrarVenda(payload,ctx(seller))).solicitacaoId,pending.solicitacaoId);
    await assert.rejects(execute(outside,"APROVAR",pending.solicitacaoId),{code:"not-found"});
    const results=await Promise.all([execute(master,"APROVAR",pending.solicitacaoId),execute(master,"APROVAR",pending.solicitacaoId)]);
    assert.equal(results.filter(r=>r.idempotente).length,1);assert.equal(await saldo(),before-principal);
    return {clienteId,vendaId:results[0].resultado.vendaId};
  }
  const first=await sale("simples");
  const beforeGasto=await saldo(),gasto=await movimentarCaixa(deps,{acaoMovimentacaoCaixa:"CRIAR",caixaId:box,tipoLancamento:"GASTO",valorCentavos:2000,categoriaId:cat,origemId:"qa-travas-gasto-op"},ctx(seller));
  assert.equal(gasto.pendente,true);assert.equal(await saldo(),beforeGasto);
  const gastoApproved=await execute(master,"APROVAR",gasto.solicitacaoId);assert.equal(await saldo(),beforeGasto-2000);
  const oldLedger=gastoApproved.resultado.lancamentoId;
  const editPayload={acaoMovimentacaoCaixa:"EDITAR",lancamentoId:oldLedger,caixaId:box,operacaoId:"qa-travas-edicao",tipoLancamento:"GASTO",valorCentavos:2500,categoriaId:cat,observacao:"QA ajuste",motivo:"QA ajuste"};
  const edit=await movimentarCaixa(deps,editPayload,ctx(master));assert.equal(edit.pendente,true);assert.equal(await saldo(),beforeGasto-2000);
  assert.equal((await movimentarCaixa(deps,editPayload,ctx(master))).solicitacaoId,edit.solicitacaoId);
  await assert.rejects(execute(master,"APROVAR",edit.solicitacaoId),{code:"permission-denied"});
  await assert.rejects(execute(outside,"APROVAR",edit.solicitacaoId),{code:"not-found"});
  const edited=await execute(manager,"APROVAR",edit.solicitacaoId);assert.equal(await saldo(),beforeGasto-2500);
  assert.equal((await db.collection("lancamentos_financeiros").doc(oldLedger).get()).data().statusLancamento,"CANCELADO");
  const cancelPayload={acaoMovimentacaoCaixa:"CANCELAR",lancamentoId:edited.resultado.lancamentoId,caixaId:box,motivo:"QA cancelamento"};
  await movimentarCaixa(deps,cancelPayload,ctx(master));assert.equal(await saldo(),beforeGasto);
  assert.equal((await movimentarCaixa(deps,cancelPayload,ctx(master))).modo,"IDEMPOTENTE");assert.equal(await saldo(),beforeGasto);
  const legado="qa-travas-gasto-legado";
  await db.collection("solicitacoes").doc(legado).set({clientePlataformaId:tid,caixaId:box,vendedorAuthUid:seller,vendedorId:seller,equipeId:team,tipoSolicitacao:"GASTO",status:"PENDENTE",valorCentavos:2000,categoriaId:cat});
  await assert.rejects(movimentarCaixa(deps,{acaoMovimentacaoCaixa:"APROVAR",solicitacaoId:legado},ctx(master)),{code:"failed-precondition"});
  assert.equal(await saldo(),beforeGasto);
  assert.equal((await db.collection("solicitacoes").doc(legado).get()).data().status,"PENDENTE");
  const p=(await db.collection("parcelas").where("vendaId","==",first.vendaId).get()).docs[0].id;
  const beforeQuit=await saldo(),quit=await finance.registrarPagamento({caixaId:box,vendaId:first.vendaId,parcelaId:p,valorCentavos:10000,clienteId:first.clienteId},ctx(seller));
  assert.equal(quit.pendente,true);assert.equal(await saldo(),beforeQuit);
  await execute(master,"APROVAR",quit.solicitacaoId);assert.equal(await saldo(),beforeQuit+10000);
  assert.equal((await db.collection("vendas").doc(first.vendaId).get()).data().saldoDevedorCentavos,0);
  const second=await sale("flexivel",6000,2);
  const p2=(await db.collection("parcelas").where("vendaId","==",second.vendaId).get()).docs[0].id;
  const beforeFlex=await saldo(),flex=await flexible.corrigir({acao:"PAGAMENTO",caixaId:box,vendaId:second.vendaId,parcelaId:p2,clienteId:second.clienteId,valorCentavos:6000},ctx(seller));
  assert.equal(flex.pendente,true);assert.equal(await saldo(),beforeFlex);await execute(master,"APROVAR",flex.solicitacaoId);assert.equal(await saldo(),beforeFlex+6000);
  const third=await sale("master",4000,1);
  const beforeML=await saldo(),ml=await receipt({acao:"RECEBER",clienteId:third.clienteId,vendaId:third.vendaId,modo:"TOTAL",saldoEsperadoCentavos:4000,caixaEsperadoId:box,operacaoId:"11111111-1111-1111-1111-111111111111"},ctx(master));
  assert.equal(ml.pendente,true);assert.equal(await saldo(),beforeML);
  await assert.rejects(execute(master,"APROVAR",ml.solicitacaoId),{code:"permission-denied"});
  await db.collection("caixas").doc(box).update({status:"FECHADO"});
  await assert.rejects(execute(manager,"APROVAR",ml.solicitacaoId),{code:"failed-precondition"});
  assert.equal((await db.collection(REQUEST_COLLECTION).doc(ml.solicitacaoId).get()).data().status,"PENDENTE");assert.equal(await saldo(),beforeML);
  await db.collection("caixas").doc(box).update({status:"ABERTO"});
  await execute(manager,"APROVAR",ml.solicitacaoId);assert.equal(await saldo(),beforeML+4000);
});

test("M13 ciclo pagar e receber: serviço cria, handler baixa/estorna e caixa operacional permanece intacto",async()=>{
  const vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
  const {ctx}=await sessaoFinanceira();
  const uid=ctx.auth.uid;
  const window={db,usuarioLogado:{clientePlataformaId:tenant,authUid:uid,nome:"Master QA",id:uid},
    firebase:{auth:()=>({currentUser:{uid}}),firestore:{FieldValue:admin.firestore.FieldValue}}};
  vm.runInThisContext("(function(window){"+fs.readFileSync(path.join(__dirname,"../js/services/enterprise-finance-service.js"),"utf8")+"\n})")(window);
  const browser=window.IntegroControleFinanceiro;
  const data={descricao:"QA obrigação",categoriaId:"qa-categoria",valorCentavos:10000,vencimento:core.hojeSP(),tipoMovimento:"PAGAR"};
  const payable=await browser.criarConta(data,{id:"qa-m13-pagar"});
  const receivable=await browser.criarConta({...data,descricao:"QA receita",tipoMovimento:"RECEBER",valorCentavos:8000},{id:"qa-m13-receber"});
  const operational=db.collection("caixas").doc("qa-m13-caixa-preservado"),cash={clientePlataformaId:tenant,saldoAtualCentavos:45600};
  await operational.set(cash);
  const api=protectedApi();
  const entrada={contaId:payable.id,operacaoId:"qa-m13-baixa-pagar",valorPagoCentavos:3333,dataPagamento:core.hojeSP()};
  const paid=await api.pagamento(entrada,ctx);
  const retry=await api.pagamento(entrada,ctx);
  assert.equal(paid.pagamentoId,retry.pagamentoId);
  assert.equal((await db.collection("financeiro_contas").doc(payable.id).get()).data().saldoCentavos,6667);
  const received=await api.pagamento({contaId:receivable.id,operacaoId:"qa-m13-receber",valorPagoCentavos:8000,dataPagamento:core.hojeSP()},ctx);
  assert.equal((await db.collection("financeiro_contas").doc(receivable.id).get()).data().saldoCentavos,0);
  let result=browser.resumoRelatorios(
    [(await db.collection("financeiro_contas").doc(payable.id).get()).data(),(await db.collection("financeiro_contas").doc(receivable.id).get()).data()],
    [(await db.collection("financeiro_pagamentos").doc(paid.pagamentoId).get()).data(),(await db.collection("financeiro_pagamentos").doc(received.pagamentoId).get()).data()]);
  assert.equal(result.aPagarCentavos,6667);assert.equal(result.aReceberCentavos,0);assert.equal(result.totalPagoCentavos,11333);
  await api.estornar({pagamentoId:received.pagamentoId,motivo:"Estorno de recebimento QA"},ctx);
  const reopened=(await db.collection("financeiro_contas").doc(receivable.id).get()).data();
  assert.equal(reopened.saldoCentavos,8000);
  const reversal=(await db.collection("financeiro_pagamentos").doc(received.pagamentoId).get()).data();
  assert.equal(reversal.estornado,true);
  assert.deepEqual((await operational.get()).data(),cash);
  assert.equal((await db.collection("financeiro_auditoria").where("acao","==","ESTORNAR_PAGAMENTO").where("entidadeId","==",received.pagamentoId).get()).size,1);
});

test("atribuição a funcionário sem acesso notifica genericamente, revalida destino e não autoriza pagamento",async()=>{
  const uid="qa-atribuicao-sem-financeiro",target=db.collection("usuarios").doc(uid);
  await target.set({authUid:uid,tipoUsuario:"VENDEDOR",acessoLiberado:true,status:"ATIVO",clientePlataformaId:tenant,nome:"QA"});
  const f=await seed("atribuicao-sem-financeiro","ATRIBUICAO");
  const req=await workflow.solicitarAtribuicao({contaId:f.conta.id,responsavelAuthUid:uid},context("master"));
  await target.update({status:"INATIVO"});
  await assert.rejects(workflow.decidirSolicitacao({solicitacaoId:req.solicitacaoId,decisao:"APROVAR"},context("master")),{code:"failed-precondition"});
  await target.update({status:"ATIVO"});
  await workflow.decidirSolicitacao({solicitacaoId:req.solicitacaoId,decisao:"APROVAR"},context("master"));
  assert.equal((await f.conta.get()).data().responsavelAuthUid,uid);
  const snap=await db.collection("notificacoes").where("destinatarioAuthUid","==",uid).get();
  const notice=snap.docs.map(d=>d.data()).find(d=>d.tipo==="COMPROMISSO_ATRIBUIDO");
  assert.ok(notice);assert.equal(notice.entidadeId,"");assert.deepEqual(notice.rota,{});
  await assert.rejects(pagamentosFinanceirosEmpresariais.registrarPagamento({contaId:f.conta.id,valorPagoCentavos:100,operacaoId:"sem-autorizacao",dataPagamento:require("../functions/financial-core").hojeSP(),formaPagamento:"PIX"},{auth:{uid}}),{code:"permission-denied"});
});

test("personalização com ver somente bloqueia edição, pagamento por atribuição e aprovação; diretório mínimo",async()=>{
  const uid="qa-gerente-ver",ref=db.collection("usuarios").doc(uid);
  await ref.set({authUid:uid,tipoUsuario:"GERENTE",clientePlataformaId:tenant,status:"ATIVO",acessoLiberado:true,nome:"QA",email:"privado@example.test",usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true,editar:false,baixar:false,aprovar:false}}});
  const f=await seed("personalizado-ver","EDICAO"),ctx={auth:{uid}};
  await f.conta.update({responsavelAuthUid:uid});
  await assert.rejects(workflow.solicitarAlteracao({contaId:f.conta.id,patch:{descricao:"Bloqueado"}},ctx),{code:"permission-denied"});
  await assert.rejects(workflow.decidirSolicitacao({solicitacaoId:f.request.id,decisao:"APROVAR"},ctx),{code:"permission-denied"});
  await assert.rejects(workflow.listarResponsaveis({},ctx),{code:"permission-denied"});
  await assert.rejects(pagamentosFinanceirosEmpresariais.registrarPagamento({contaId:f.conta.id,operacaoId:"somente-ver",valorPagoCentavos:100,dataPagamento:require("../functions/financial-core").hojeSP(),formaPagamento:"PIX"},ctx),{code:"permission-denied"});
  const list=await workflow.listarResponsaveis({},context("master"));
  const row=list.responsaveis.find(u=>u.authUid===uid);assert.deepEqual(row,{authUid:uid,nome:"QA"});
  assert.ok(!list.responsaveis.some(u=>u.authUid===context("externo").auth.uid));
});

test("senha secundária é obrigatória, vinculada ao próprio UID e consumida uma vez; edição idempotente e auditoria",async()=>{
  const f=await seed("senha-dupla","EDICAO"),ctx=context("master");
  await f.conta.set({criadoPorAuthUid:ctx.auth.uid,criadoEmTexto:core.hojeSP()+"T12:00:00Z"},{merge:true});
  const data={contaId:f.conta.id,patch:{descricao:"Confirmada QA"},operacaoId:"qa-edicao-senha-01"};
  await assert.rejects(workflow.solicitarAlteracao(data,ctx),{code:"failed-precondition"});
  await assert.rejects(workflow.solicitarAlteracao({...data,confirmacaoToken:await proof("gerente")},ctx),{code:"permission-denied"});
  const token=await proof("master");
  const result=await workflow.solicitarAlteracao({...data,confirmacaoToken:token},ctx);
  assert.deepEqual(result,{ok:true,aprovado:true});
  assert.deepEqual(await workflow.solicitarAlteracao({...data,confirmacaoToken:token},ctx),result);
  await assert.rejects(workflow.solicitarAlteracao({...data,operacaoId:"qa-edicao-senha-02",confirmacaoToken:token},ctx),{code:"failed-precondition"});
  const account=(await f.conta.get()).data();assert.equal(account.descricao,"Confirmada QA");
  const logs=await db.collection("financeiro_auditoria").where("entidadeId","==",f.conta.id).get();
  assert.equal(logs.size,1);assert.equal(logs.docs[0].data().metadados.confirmacao,"SENHA");assert.equal(logs.docs[0].data().antes.descricao,"Original QA");assert.equal(logs.docs[0].data().depois.descricao,"Confirmada QA");
  assert.doesNotMatch(JSON.stringify(logs.docs[0].data()),/confirmacaoToken|Senha-teste/);
});
test("aprovação de edição de conta já paga é bloqueada; senha não autoriza reescrita histórica",async()=>{
  const f=await seed("paga-apos-pedido","EDICAO");await f.conta.set({status:"PAGA",statusV27:"PAGO",valorPagoCentavos:10000,saldoCentavos:0},{merge:true});
  await assert.rejects(workflow.decidirSolicitacao({solicitacaoId:f.request.id,decisao:"APROVAR"},context("master")),{code:"failed-precondition"});
  await new Promise(r=>setTimeout(r,1100));
  await assert.rejects(f.decide("APROVAR"),{code:"failed-precondition"});
  assert.equal((await f.conta.get()).data().saldoCentavos,0);assert.equal((await f.request.get()).data().status,"PENDENTE");
});
test("lote futuro atômico respeita série, tenant, saldo pago, alterações concorrentes e auditoria",async()=>{
  const ctx=context("master"),group="qa-grupo-lote",now=core.hojeSP();
  const day=n=>{const d=new Date(now+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  const refs=["a","b","paid","external"].map(id=>db.collection("financeiro_contas").doc("qa-lote-"+id));
  const data={clientePlataformaId:tenant,recorrenciaId:group,descricao:"Original série",observacao:"Antiga",tipoMovimento:"PAGAR",status:"A_VENCER",valorCentavos:10000,saldoCentavos:10000,valorPagoCentavos:0,criadoPorAuthUid:ctx.auth.uid,criadoEmTexto:now+"T12:00:00Z",atualizadoEmTexto:now+"T12:00:00Z"};
  await Promise.all([refs[0].set({...data,vencimento:day(1)}),refs[1].set({...data,vencimento:day(2)}),refs[2].set({...data,vencimento:day(3),valorPagoCentavos:100,saldoCentavos:9900,status:"PARCIALMENTE_PAGA"}),refs[3].set({...data,clientePlataformaId:"externo",vencimento:day(4)})]);
  const fp=(ref,n)=>({id:ref.id,vencimento:day(n),descricao:data.descricao,observacao:data.observacao,valorCentavos:10000,valorPagoCentavos:0,atualizadoEmTexto:data.atualizadoEmTexto});
  const request={contaId:refs[0].id,tipo:"EDICAO_LOTE",aPartirDe:day(1),deslocamentoDias:3,patch:{descricao:"Nova série",valorCentavos:13000,observacao:"Nova obs"},alvos:[fp(refs[0],1),fp(refs[1],2)],operacaoId:"qa-edicao-lote-01"};
  await new Promise(r=>setTimeout(r,1100));const token=await proof();
  await assert.rejects(workflow.solicitarAlteracao({...request,alvos:[request.alvos[0]],confirmacaoToken:token},ctx),{code:"failed-precondition"});
  const result=await workflow.solicitarAlteracao({...request,confirmacaoToken:token},ctx);assert.equal(result.aprovado,true);
  for(let i=0;i<2;i++){const row=(await refs[i].get()).data();assert.equal(row.valorCentavos,13000);assert.equal(row.saldoCentavos,13000);assert.equal(row.descricao,"Nova série");assert.equal(row.vencimento,day(i+4));assert.equal(row.recorrenciaId,group);}
  assert.equal((await refs[2].get()).data().saldoCentavos,9900);assert.equal((await refs[3].get()).data().descricao,"Original série");
  const logs=await db.collection("financeiro_auditoria").where("entidadeId","==",refs[0].id).get();assert.equal(logs.size,1);assert.equal(logs.docs[0].data().acao,"EDITAR_CONTA_LOTE");
});

test("lote de série histórica segue aprovação existente e exige nova senha, com trilha por conta",async()=>{
  const ctx=context("master"),group="qa-grupo-lote-antigo",now=core.hojeSP();
  const day=n=>{const d=new Date(now+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  const refs=["a","b"].map(id=>db.collection("financeiro_contas").doc("qa-lote-antigo-"+id));
  const base={clientePlataformaId:tenant,parcelamentoId:group,descricao:"Original antigo",observacao:"",tipoMovimento:"PAGAR",status:"A_VENCER",valorCentavos:20000,saldoCentavos:20000,valorPagoCentavos:0,criadoPorAuthUid:ctx.auth.uid,criadoEmTexto:day(-1)+"T12:00:00Z",atualizadoEmTexto:day(-1)+"T12:00:00Z"};
  await Promise.all(refs.map((ref,i)=>ref.set({...base,vencimento:day(i+1)})));
  const alvos=refs.map((ref,i)=>({id:ref.id,vencimento:day(i+1),descricao:base.descricao,observacao:"",valorCentavos:20000,valorPagoCentavos:0,atualizadoEmTexto:base.atualizadoEmTexto}));
  await new Promise(r=>setTimeout(r,1100));
  const result=await workflow.solicitarAlteracao({contaId:refs[0].id,tipo:"EDICAO_LOTE",aPartirDe:day(1),deslocamentoDias:0,patch:{valorCentavos:21000},alvos,operacaoId:"qa-lote-antigo-01",confirmacaoToken:await proof()},ctx);
  assert.equal(result.aprovado,false);assert.equal((await refs[0].get()).data().valorCentavos,20000);
  const approve={solicitacaoId:result.solicitacaoId,decisao:"APROVAR"};
  await assert.rejects(workflow.decidirSolicitacao(approve,context("gerente")),{code:"failed-precondition"});
  const token=await proof("gerente");
  await refs[1].set({valorPagoCentavos:500,saldoCentavos:19500,status:"PARCIALMENTE_PAGA"},{merge:true});
  await assert.rejects(workflow.decidirSolicitacao({...approve,confirmacaoToken:token},context("gerente")),{code:"failed-precondition"});
  assert.equal((await refs[0].get()).data().valorCentavos,20000);
  // Reproduz somente no emulador retorno ao estado originalmente revisado.
  await refs[1].set({valorPagoCentavos:0,saldoCentavos:20000,status:"A_VENCER"},{merge:true});
  assert.deepEqual(await workflow.decidirSolicitacao({...approve,confirmacaoToken:token},context("gerente")),{ok:true,status:"APROVADA"});
  assert.equal((await refs[0].get()).data().valorCentavos,21000);assert.equal((await refs[1].get()).data().valorCentavos,21000);
  const audit=await db.collection("financeiro_auditoria").where("entidadeId","==",refs[0].id).get();assert.equal(audit.size,1);assert.equal(audit.docs[0].data().usuarioAuthUid,context("gerente").auth.uid);assert.equal(audit.docs[0].data().metadados.solicitacaoId,result.solicitacaoId);
  const req=(await db.collection("financeiro_solicitacoes").doc(result.solicitacaoId).get()).data();assert.equal(req.solicitanteAuthUid,ctx.auth.uid);assert.equal(req.decisaoPorAuthUid,context("gerente").auth.uid);assert.equal(req.confirmacaoDecisao,"SENHA");
});

test("lead atribuído: ficha básica, espera/recusa, documento travado, cadastro único e conversão real",async()=>{
  const {criarOperacoesFinanceiras}=require("../functions/financial-callables");
  const core=require("../functions/financial-core");
  const api=criarAprovacoesClientesV27({admin,functions,db});
  const finance=criarOperacoesFinanceiras({admin,functions,db});
  const tid="qa-lead-fluxo",seller="qa-lead-vendedor",other="qa-lead-outro",creator="qa-lead-captador",team="qa-lead-equipe";
  const ctx=uid=>({auth:{uid}});
  const profile=(id,role,tenant=tid)=>db.collection("usuarios").doc(id).set({
    authUid:id,id,tipoUsuario:"usuario_cliente",cargoChave:role,acessoLiberado:true,ativo:true,status:"ATIVO",clientePlataformaId:tenant,equipeId:team
  });
  const documento="52998224725",clienteId="qa-lead-ficha",legadoId="qa-lead-espelho",leadId="qa-lead-atribuido",recusaId="qa-lead-recusar",caixaId="qa-lead-caixa";
  await Promise.all([profile(seller,"vendedor"),profile(other,"vendedor","qa-lead-outra-empresa"),profile(creator,"captador"),
    db.collection("equipes").doc(team).set({clientePlataformaId:tid,nome:"Equipe fictícia",ativo:true}),
    // A ficha completa criada na captação não possui status financeiro;
    // criarClienteComLegado cria o espelho QUITADO antes de existir venda.
    db.collection("clientes_operacionais").doc(clienteId).set({clientePlataformaId:tid,nome:"Lead exemplo",documentoNormalizado:documento,documento,
      telefonePrincipal:"11999998888",statusAtendimento:"AGUARDANDO_ATENDIMENTO",origem:"WHATSAPP",clienteLegadoId:legadoId,
      vendedorAuthUid:seller,equipeId:team,ativo:true,excluido:false}),
    db.collection("clientes").doc(legadoId).set({clientePlataformaId:tid,clienteOperacionalId:clienteId,documentoNormalizado:documento,documento,
      status:"QUITADO",statusCliente:"QUITADO",saldoDevedor:0,saldo:0,ativo:true,excluido:false}),
    db.collection("indicacoes").doc(leadId).set({clientePlataformaId:tid,clienteOperacionalId:clienteId,documentoNormalizado:documento,nomeClienteSnapshot:"Lead exemplo",
      vendedorAuthUid:seller,vendedorDestinoAuthUid:seller,vendedorDestinoId:seller,equipeDestinoId:team,indicadoPorAuthUid:creator,status:"ATRIBUIDA",statusIndicacao:"ATRIBUIDA",statusLead:"NOVO_LEAD"}),
    db.collection("indicacoes").doc(recusaId).set({clientePlataformaId:tid,vendedorAuthUid:seller,equipeDestinoId:team,nome:"Recusa exemplo",status:"ATRIBUIDA",statusIndicacao:"ATRIBUIDA"}),
    db.collection("caixas").doc(caixaId).set({clientePlataformaId:tid,vendedorAuthUid:seller,vendedorId:seller,equipeId:team,status:"ABERTO",ativo:true,dataOperacional:core.hojeSP(),saldoInicialCentavos:80000,saldoAtualCentavos:80000,saldoAtual:800})
  ]);
  const ler=()=>api.atendimentoLead({acao:"CONSULTAR",indicacaoId:leadId},ctx(seller));
  const ficha=await ler();
  assert.equal(ficha.ficha.documento,documento);assert.equal(ficha.editavel,true);assert.equal(ficha.documentoTravado,true);
  assert.equal((await db.collection("indicacoes").doc(leadId).get()).data().status,"ATRIBUIDA","abrir não modifica status");
  await assert.rejects(api.atendimentoLead({acao:"CONSULTAR",indicacaoId:leadId},ctx(other)),{code:"permission-denied"});
  await assert.rejects(api.atendimentoLead({acao:"RECUSADA",indicacaoId:recusaId,observacao:" "},ctx(seller)),{code:"invalid-argument"});
  await api.atendimentoLead({acao:"RECUSADA",indicacaoId:recusaId,observacao:"Sem interesse"},ctx(seller));
  assert.equal((await db.collection("indicacoes").doc(recusaId).get()).data().motivoRecusa,"Sem interesse");
  await api.atendimentoLead({acao:"AGUARDANDO_RETORNO",indicacaoId:leadId},ctx(seller));
  assert.equal((await db.collection("indicacoes").doc(leadId).get()).data().statusLead,"AGUARDANDO_RETORNO");
  const cadastro={indicacaoId:leadId,dados:{documento,nome:"Lead completo",telefonePrincipal:"11999998888"}};
  await assert.rejects(api.consultarDocumento({indicacaoId:leadId,documento:"12345678909"},ctx(seller)),{code:"failed-precondition"});
  const consulta=await api.consultarDocumento({indicacaoId:leadId,documento},ctx(seller));
  assert.equal(consulta.existe,false,"a ficha vinculada não é uma duplicidade");
  await assert.rejects(api.cadastrarCliente({...cadastro,dados:{...cadastro.dados,documento:"12345678909"}},ctx(seller)),{code:"failed-precondition"});
  const resultados=await Promise.all([api.cadastrarCliente(cadastro,ctx(seller)),api.cadastrarCliente(cadastro,ctx(seller))]);
  assert.ok(resultados.every(r=>r.clienteOperacionalId===clienteId&&r.clienteLegadoId===legadoId),"reutiliza cadastro e espelho canônicos");
  assert.equal((await db.collection("clientes").where("clientePlataformaId","==",tid).where("documentoNormalizado","==",documento).get()).size,1);
  const dados=(await db.collection("clientes_operacionais").doc(clienteId).get()).data();
  assert.equal(dados.documentoLeadTravado,true);assert.equal(dados.vendedorAuthUid,seller);
  assert.equal((await db.collection("clientes_operacionais").where("clientePlataformaId","==",tid).where("documentoNormalizado","==",documento).get()).size,1);
  assert.equal((await db.collection("indicacoes").doc(leadId).get()).data().status,"EM_ATENDIMENTO","cadastro não é venda");
  const venda={caixaId,clienteId,clienteOperacionalId:clienteId,operacaoId:"qa-lead-venda",valorEmprestadoCentavos:10000,valorTotalCentavos:12000,taxaJuros:20,quantidadeParcelas:4,primeiraCobranca:core.hojeSP(),frequencia:"DIARIA",tipoVenda:"NOVA"};
  const resultado=await finance.registrarVenda(venda,ctx(seller));
  const indicacao=(await db.collection("indicacoes").doc(leadId).get()).data();
  assert.equal(indicacao.status,"CONVERTIDA");assert.equal(indicacao.vendaId,resultado.vendaId);
  assert.equal((await db.collection("clientes_operacionais").doc(clienteId).get()).data().bloqueioDuplicidadePosConversao,true);
  const avisos=()=>db.collection("notificacoes").where("clientePlataformaId","==",tid).where("origemId","==",leadId).get();
  assert.equal((await avisos()).size,1);assert.equal((await avisos()).docs[0].data().destinatarioAuthUid,creator);
  await finance.registrarVenda(venda,ctx(seller));
  assert.equal((await avisos()).size,1,"retry não duplica aviso nem venda");
  await assert.rejects(api.cadastrarCliente({dados:cadastro.dados},ctx(seller)),{code:"failed-precondition"});
});
