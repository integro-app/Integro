"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("../functions/node_modules/firebase-admin");
const {criarOperacoesFinanceiras}=require("../functions/financial-callables");
const {criarCancelamentosVendaV27}=require("../functions/v27-sales-cancellation");
const core=require("../functions/financial-core");

if(!process.env.FIRESTORE_EMULATOR_HOST||!process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("Teste exclusivo do Firebase Emulator: produção proibida.");
if(!admin.apps.length)admin.initializeApp({projectId:"integro-novo"});
const db=admin.firestore();
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const options={admin,db,functions:{https:{HttpsError}}};
const sales=criarOperacoesFinanceiras(options);
const cancellation=criarCancelamentosVendaV27(options);
const uid={};
// Data relativa à execução em São Paulo: a regra de cobrança retroativa continua intacta.
const primeiraCobrancaTeste=core.hojeSP(new Date(Date.now()+86400000));
const context=async email=>({auth:{uid:uid[email] ||= (await admin.auth().getUserByEmail(email+"@homologacao.integro.test")).uid}});
const rejection=code=>error=>error?.code===code;
let saleId="",principal=9000,caixaId="caixa-estorno-fase3",clienteId="cliente-estorno-fase3";
const request=(operation,extra={})=>({
  caixaId,clienteId,clienteOperacionalId:clienteId,operacaoId:operation,
  valorEmprestadoCentavos:principal,taxaJuros:20,quantidadeParcelas:3,
  primeiraCobranca:primeiraCobrancaTeste,frequencia:"MENSAL",tipoVenda:"NOVA",...extra
});
const cancelPayload=(extra={})=>({
  vendaId:saleId,devolucaoIntegralConfirmada:true,
  principalDevolvidoCentavos:principal,
  motivo:"Devolução integral confirmada pelo responsável",...extra
});

test("preparar venda independente: debitar caixa, gerar parcelas e ledger",async()=>{
  const seller=await context("vendedor.1.a");
  await db.collection("caixas").doc(caixaId).set({
    clientePlataformaId:"tenant-a",vendedorAuthUid:seller.auth.uid,
    vendedorId:seller.auth.uid,equipeId:"equipe-a1",status:"ABERTO",
    saldoInicialCentavos:18000,saldoAtualCentavos:18000
  });
  const baseline=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  await db.collection("clientes_operacionais").doc(clienteId).set({
    ...baseline,clientePlataformaId:"tenant-a",
    vendedorAuthUid:seller.auth.uid,vendedorId:seller.auth.uid,
    saldoDevedorCentavos:0,saldoDevedor:0,ativo:true
  });
  const saved=await sales.registrarVenda(request("venda_estorno_a"),seller);
  assert.equal(saved.modo,"CRIACAO");
  saleId=saved.vendaId;
  assert.equal((await db.collection("caixas").doc(caixaId).get()).data().saldoAtualCentavos,principal);
  assert.equal((await db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(saleId)).get()).data().natureza,"DEBITO");
  assert.equal((await db.collection("parcelas").where("vendaId","==",saleId).get()).size,3);
});

test("vendedor de outra venda, outra empresa, valor errado e caixa original fechado não podem estornar",async()=>{
  await assert.rejects(()=>context("vendedor.2.a").then(c=>cancellation.cancelar(cancelPayload(),c)),rejection("permission-denied"));
  await assert.rejects(()=>context("vendedor.1.b").then(c=>cancellation.cancelar(cancelPayload(),c)),rejection("permission-denied"));
  await assert.rejects(()=>context("master.local.b").then(c=>cancellation.cancelar(cancelPayload(),c)),rejection("permission-denied"));
  await assert.rejects(()=>context("master.local.a").then(c=>cancellation.cancelar(cancelPayload({
    principalDevolvidoCentavos:principal-100
  }),c)),rejection("failed-precondition"));
  await db.collection("caixas").doc(caixaId).update({status:"FECHADO"});
  const seller=await context("vendedor.1.a");
  const novoCaixaId=caixaId+"-outro";
  await db.collection("caixas").doc(novoCaixaId).set({
    clientePlataformaId:"tenant-a",vendedorAuthUid:seller.auth.uid,
    vendedorId:seller.auth.uid,equipeId:"equipe-a1",status:"ABERTO",saldoAtualCentavos:100
  });
  await assert.rejects(()=>cancellation.cancelar(cancelPayload({caixaId:novoCaixaId}),seller),rejection("failed-precondition"));
  await assert.rejects(()=>context("master.local.a").then(c=>cancellation.cancelar(cancelPayload(),c)),rejection("failed-precondition"));
  await db.collection("caixas").doc(caixaId).update({status:"ABERTO",vendedorAuthUid:(await context("vendedor.2.a")).auth.uid});
  await assert.rejects(()=>cancellation.cancelar(cancelPayload(),seller),rejection("permission-denied"));
  await db.collection("caixas").doc(caixaId).update({vendedorAuthUid:seller.auth.uid,fechado:true});
  await assert.rejects(()=>cancellation.cancelar(cancelPayload(),seller),rejection("failed-precondition"));
  await db.collection("caixas").doc(caixaId).update({fechado:false});
  const other=(await context("vendedor.2.a")).auth.uid;
  const clientRef=db.collection("clientes_operacionais").doc(clienteId);
  const ownerBefore=(await clientRef.get()).data();
  await clientRef.update({vendedorAuthUid:other,vendedorUid:other,vendedorId:other});
  await assert.rejects(()=>cancellation.cancelar(cancelPayload(),seller),rejection("permission-denied"));
  await clientRef.set(ownerBefore);
  assert.equal((await db.collection("vendas").doc(saleId).get()).data().statusVenda,"ATIVA");
});

test("vendedor da própria venda confirma devolução integral e estorna atomicamente",async()=>{
  const manager=await context("master.local.a");
  const seller=await context("vendedor.1.a");
  const result=await cancellation.cancelar(cancelPayload(),seller);
  assert.equal(result.ok,true);
  assert.equal(result.modo,"CANCELAMENTO");
  assert.equal(result.parcelasCanceladas,3);
  assert.equal(result.saldoCaixaCentavos,18000);
  assert.equal(result.saldoClienteCentavos,0);
  const sale=(await db.collection("vendas").doc(saleId).get()).data();
  assert.equal(sale.statusVenda,"CANCELADA");
  assert.equal(sale.saldoDevedorCentavos,0);
  assert.equal(sale.cancelamentoLancamentoId,result.lancamentoEstornoId);
  const parcelas=await db.collection("parcelas").where("vendaId","==",saleId).get();
  assert.ok(parcelas.docs.every(x=>x.data().statusParcela==="CANCELADA"));
  assert.equal((await db.collection("clientes_operacionais").doc(clienteId).get()).data().saldoDevedorCentavos,0);
  assert.equal((await db.collection("caixas").doc(caixaId).get()).data().saldoAtualCentavos,18000);
  const ledger=(await db.collection("lancamentos_financeiros").doc(result.lancamentoEstornoId).get()).data();
  assert.equal(ledger.natureza,"CREDITO");
  assert.equal(ledger.tipoLancamento,"ESTORNO");
  assert.equal(ledger.valorCentavos,principal);
  assert.equal(ledger.reversaoDeId,core.lancamentoVendaId(saleId));
  const original=(await db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(saleId)).get()).data();
  assert.equal(original.statusLancamento,"CONFIRMADO");
  assert.equal(original.valorCentavos,principal);
  const history=await db.collection("logs").where("vendaId","==",saleId).get();
  assert.ok(history.docs.some(x=>x.data().tipoAcao==="VENDA_CANCELADA_ESTORNO_INTEGRAL"));
  assert.equal(ledger.criadoPorId,seller.auth.uid);
  assert.equal((await cancellation.cancelar(cancelPayload(),seller)).modo,"IDEMPOTENTE");
  const retry=await cancellation.cancelar(cancelPayload(),manager);
  assert.equal(retry.modo,"IDEMPOTENTE");
  assert.equal((await db.collection("caixas").doc(caixaId).get()).data().saldoAtualCentavos,18000);
  await assert.rejects(()=>sales.registrarPagamento({
    caixaId,vendaId:saleId,parcelaId:parcelas.docs[0].id,valorCentavos:100
  },seller),rejection("failed-precondition"));
  await assert.rejects(()=>sales.registrarNaoPagamento({
    caixaId,vendaId:saleId,motivo:"Não pago"
  },seller),rejection("failed-precondition"));
});

test("pagamento existente impede cancelamento mesmo com devolução confirmada",async()=>{
  const seller=await context("vendedor.1.a");
  const outra=await sales.registrarVenda(request("venda_estorno_b"),seller);
  const ref=db.collection("pagamentos").doc("pag_fake_estorno");
  await ref.set({
    clientePlataformaId:"tenant-a",vendaId:outra.vendaId,status:"CONFIRMADO",
    parcelaId:"parcela-externa",valorCentavos:1
  });
  await assert.rejects(()=>context("master.local.a").then(c=>cancellation.cancelar(
    cancelPayload({vendaId:outra.vendaId}),c)),rejection("failed-precondition"));
  await assert.rejects(()=>cancellation.cancelar(cancelPayload({vendaId:outra.vendaId}),seller),rejection("failed-precondition"));
  assert.equal((await db.collection("vendas").doc(outra.vendaId).get()).data().statusVenda,"ATIVA");
});

test("cancelamento de renovação preserva venda anterior, dívida residual e vínculo ativo",async()=>{
  const seller=await context("vendedor.1.a");
  const gestor=await context("master.local.a");
  const novoCaixaId="caixa-estorno-renovacao-fase3";
  const novoClienteId="cliente-estorno-renovacao-fase3";
  const caixaBase=(await db.collection("caixas").doc("caixa-clientes-a1").get()).data();
  const clienteBase=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  await db.collection("caixas").doc(novoCaixaId).set({
    ...caixaBase,clientePlataformaId:"tenant-a",vendedorAuthUid:seller.auth.uid,
    vendedorId:seller.auth.uid,status:"ABERTO",saldoInicialCentavos:18000,saldoAtualCentavos:18000
  });
  const clienteRef=db.collection("clientes_operacionais").doc(novoClienteId);
  await clienteRef.set({
    ...clienteBase,clientePlataformaId:"tenant-a",vendedorAuthUid:seller.auth.uid,
    vendedorId:seller.auth.uid,saldoDevedorCentavos:0,saldoDevedor:0,
    vendaComSaldoAutorizada:false,vendaComSaldoAutorizacaoCondicoes:{}
  });
  const antigo=await sales.registrarVenda(request("venda_antiga_fase3",{
    caixaId:novoCaixaId,clienteId:novoClienteId,clienteOperacionalId:novoClienteId
  }),seller);
  assert.equal(antigo.modo,"CRIACAO");
  assert.equal((await clienteRef.get()).data().saldoDevedorCentavos,10800);
  await clienteRef.update({
    vendaComSaldoAutorizada:true,vendaComSaldoAutorizadaParaUid:seller.auth.uid,
    vendaComSaldoAutorizadaValorCentavos:principal,
    vendaComSaldoAutorizadaAteMs:Date.now()+3600000,
    vendaComSaldoAutorizacaoCondicoes:{
      taxaJuros:20,quantidadeParcelas:3,frequencia:"MENSAL",
      primeiraCobranca:primeiraCobrancaTeste,tipoVenda:"RENOVACAO"
    }
  });
  const renovacao=await sales.registrarVenda(request("renovacao_fase3",{
    caixaId:novoCaixaId,clienteId:novoClienteId,clienteOperacionalId:novoClienteId,
    tipoVenda:"RENOVACAO"
  }),seller);
  assert.equal(renovacao.modo,"CRIACAO");
  assert.equal((await clienteRef.get()).data().saldoDevedorCentavos,21600);
  const resultado=await cancellation.cancelar(cancelPayload({
    vendaId:renovacao.vendaId
  }),gestor);
  assert.equal(resultado.saldoClienteCentavos,10800);
  assert.equal(resultado.saldoCaixaCentavos,principal);
  const cliente=(await clienteRef.get()).data();
  assert.equal(cliente.saldoDevedorCentavos,10800);
  assert.equal(cliente.possuiVendaAtiva,true);
  assert.equal(cliente.vendaAtivaId,antigo.vendaId);
  assert.equal((await db.collection("vendas").doc(antigo.vendaId).get()).data().statusVenda,"ATIVA");
  assert.equal((await db.collection("vendas").doc(renovacao.vendaId).get()).data().statusVenda,"CANCELADA");
});


async function prepararCenarioRevisao(nome) {
  const seller=await context("vendedor.1.a");
  const caixaIdRevisao="caixa-revisao-"+nome;
  const clienteIdRevisao="cliente-revisao-"+nome;
  const baseCaixa=(await db.collection("caixas").doc("caixa-clientes-a1").get()).data()||{};
  const baseCliente=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data()||{};
  await db.collection("caixas").doc(caixaIdRevisao).set({
    ...baseCaixa,clientePlataformaId:"tenant-a",vendedorId:seller.auth.uid,
    vendedorAuthUid:seller.auth.uid,status:"ABERTO",saldoInicialCentavos:18000,
    saldoAtualCentavos:18000,saldoAtual:180,valorAtual:180,caixaAtual:180
  });
  await db.collection("clientes_operacionais").doc(clienteIdRevisao).set({
    ...baseCliente,clientePlataformaId:"tenant-a",vendedorId:seller.auth.uid,
    vendedorAuthUid:seller.auth.uid,saldoDevedorCentavos:0,saldoDevedor:0,saldo:0,
    possuiVendaAtiva:false,vendaAtivaId:"",vendaComSaldoAutorizada:false,
    vendaComSaldoAutorizacaoCondicoes:{}
  });
  return {seller,caixaId:caixaIdRevisao,clienteId:clienteIdRevisao};
}

test("revisão assistida de venda com pagamento só registra solicitação, sem tocar caixa ou saldo",async()=>{
  const {seller,caixaId,clienteId}=await prepararCenarioRevisao("com-pagamento");
  const manager=await context("master.local.a");
  const sale=await sales.registrarVenda(request("venda_estorno_revisao_paga",{
    caixaId,clienteId,clienteOperacionalId:clienteId
  }),seller);
  assert.equal(sale.modo,"CRIACAO");
  const pagamentoId="pagamento_homologacao_revisao_venda";
  await db.collection("pagamentos").doc(pagamentoId).set({
    clientePlataformaId:"tenant-a",vendaId:sale.vendaId,
    valorCentavos:500,status:"CONFIRMADO",parcelaId:"parcela_teste"
  });
  const caixaAntes=(await db.collection("caixas").doc(caixaId).get()).data().saldoAtualCentavos;
  const clienteAntes=(await db.collection("clientes_operacionais").doc(clienteId).get()).data().saldoDevedorCentavos;
  const vendaAntes=(await db.collection("vendas").doc(sale.vendaId).get()).data();
  const ledgerAntes=(await db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(sale.vendaId)).get()).data();

  await assert.rejects(()=>cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"ESTORNO_ASSISTIDO",motivo:"É necessária conferência financeira do contrato."
  },seller),rejection("permission-denied"));
  await assert.rejects(()=>context("master.local.b").then(c=>cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"ESTORNO_ASSISTIDO",motivo:"É necessária conferência financeira do contrato."
  },c)),rejection("permission-denied"));
  await assert.rejects(()=>cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"ESTORNO_ASSISTIDO",motivo:"Curto"
  },manager),rejection("invalid-argument"));

  const protocolo=await cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"ESTORNO_ASSISTIDO",
    motivo:"Solicito conferência dos recebimentos antes de eventual estorno."
  },manager);
  assert.equal(protocolo.ok,true);
  assert.equal(protocolo.modo,"SOLICITACAO_CRIADA");
  const snap=(await db.collection("solicitacoes").doc(protocolo.solicitacaoId).get()).data();
  assert.equal(snap.tipo,"REVISAO_VENDA_COM_PAGAMENTO");
  assert.equal(snap.status,"PENDENTE");
  assert.equal(snap.revisaoSomenteAnalise,true);
  assert.equal(snap.alteraFinanceiroAutomaticamente,false);
  assert.equal(snap.snapshot.registroPagamentoEncontrado,true);
  const repeat=await cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"ESTORNO_ASSISTIDO",
    motivo:"Solicito conferência dos recebimentos antes de eventual estorno."
  },manager);
  assert.equal(repeat.modo,"IDEMPOTENTE");
  assert.equal((await db.collection("logs").where("solicitacaoId","==",protocolo.solicitacaoId).get()).size,1);

  assert.equal((await db.collection("caixas").doc(caixaId).get()).data().saldoAtualCentavos,caixaAntes);
  assert.equal((await db.collection("clientes_operacionais").doc(clienteId).get()).data().saldoDevedorCentavos,clienteAntes);
  assert.deepEqual((await db.collection("vendas").doc(sale.vendaId).get()).data(),vendaAntes);
  assert.deepEqual((await db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(sale.vendaId)).get()).data(),ledgerAntes);
  assert.equal((await db.collection("lancamentos_financeiros").where("tipoLancamento","==","ESTORNO").where("origemId","==",sale.vendaId).get()).size,0);
});

test("revisão só é aceita para venda com recebimentos; não substitui cancelamento simples",async()=>{
  const manager=await context("master.local.a");
  const {seller,caixaId,clienteId}=await prepararCenarioRevisao("sem-pagamento");
  const sale=await sales.registrarVenda(request("venda_sem_pagamento_para_revisao",{
    caixaId,clienteId,clienteOperacionalId:clienteId
  }),seller);
  assert.equal(sale.modo,"CRIACAO");
  await assert.rejects(()=>cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"DIVERGENCIA",
    motivo:"Solicito analisar este contrato sem pagamento registrado."
  },manager),rejection("failed-precondition"));
});

test("revisão paga só muda protocolo e log; pagamentos, caixa e venda ficam intocados",async()=>{
  const {seller,caixaId,clienteId}=await prepararCenarioRevisao("desfecho");
  const manager=await context("master.local.a");
  const sale=await sales.registrarVenda(request("venda_revisao_desfecho",{
    caixaId,clienteId,clienteOperacionalId:clienteId
  }),seller);
  await db.collection("pagamentos").doc("pag_revisao_desfecho").set({
    clientePlataformaId:"tenant-a",vendaId:sale.vendaId,
    status:"CONFIRMADO",valorCentavos:500,parcelaId:"p-teste"
  });
  const abertura=await cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"ESTORNO_ASSISTIDO",
    motivo:"Solicito a conferência dos pagamentos antes de tomar providência."
  },manager);
  const refs=[["vendas",sale.vendaId],["caixas",caixaId],
    ["clientes_operacionais",clienteId],["lancamentos_financeiros",core.lancamentoVendaId(sale.vendaId)]];
  const antes=await Promise.all(refs.map(([c,id])=>db.collection(c).doc(id).get().then(s=>s.data())));
  const payload={solicitacaoId:abertura.solicitacaoId,decisao:"CONCLUIR_SEM_AJUSTE",
    justificativa:"Todos os documentos conferidos; não há ajuste financeiro."};
  await assert.rejects(()=>cancellation.tratarRevisao(payload,seller),rejection("permission-denied"));
  await assert.rejects(()=>context("master.local.b").then(c=>
    cancellation.tratarRevisao(payload,c)),rejection("permission-denied"));
  await assert.rejects(()=>cancellation.tratarRevisao({...payload,justificativa:"curto"},manager),
    rejection("invalid-argument"));
  const tratado=await cancellation.tratarRevisao(payload,manager);
  assert.equal(tratado.status,"CONCLUIDA_SEM_AJUSTE");
  assert.equal((await cancellation.tratarRevisao(payload,manager)).modo,"IDEMPOTENTE");
  await assert.rejects(()=>cancellation.tratarRevisao({
    ...payload,decisao:"ENCAMINHAR_AUDITORIA"
  },manager),rejection("failed-precondition"));
  assert.equal((await db.collection("solicitacoes").doc(abertura.solicitacaoId).get()).data().alteraFinanceiroAutomaticamente,false);
  const depois=await Promise.all(refs.map(([c,id])=>db.collection(c).doc(id).get().then(s=>s.data())));
  assert.deepEqual(depois,antes);
  const logs=await db.collection("logs").where("solicitacaoId","==",abertura.solicitacaoId).get();
  assert.equal(logs.docs.filter(x=>x.data().tipoAcao==="REVISAO_FINANCEIRA_VENDA_TRATADA").length,1);
});



test("auditoria paga é finalizada sem mutação de caixa, parcelas, recibos e ledger",async()=>{
  const {seller,caixaId,clienteId}=await prepararCenarioRevisao("auditoria-final");
  const manager=await context("master.local.a");
  const sale=await sales.registrarVenda(request("venda_auditoria_final",{
    caixaId,clienteId,clienteOperacionalId:clienteId
  }),seller);
  await db.collection("pagamentos").doc("pag_auditoria_final").set({
    clientePlataformaId:"tenant-a",vendaId:sale.vendaId,
    status:"CONFIRMADO",valorCentavos:300,parcelaId:"p-teste"
  });
  const pedido=await cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"DIVERGENCIA",
    motivo:"Revisão documental do contrato com recebimento registrado."
  },manager);
  await cancellation.tratarRevisao({
    solicitacaoId:pedido.solicitacaoId,decisao:"ENCAMINHAR_AUDITORIA",
    justificativa:"Encaminhar à auditoria para conferir documentos e saldos."
  },manager);
  const refs=[["vendas",sale.vendaId],["caixas",caixaId],
    ["clientes_operacionais",clienteId],
    ["lancamentos_financeiros",core.lancamentoVendaId(sale.vendaId)],
    ["pagamentos","pag_auditoria_final"]];
  const antes=await Promise.all(refs.map(([col,id])=>db.collection(col).doc(id).get().then(s=>s.data())));
  const dados={solicitacaoId:pedido.solicitacaoId,resultado:"SEM_AJUSTE",
    relatorio:"Conferência dos registros e do lançamento original sem necessidade de ajuste.",
    referencia:"Comprovante de conferência interna",conferenciaConfirmada:true};
  await assert.rejects(()=>cancellation.finalizarAuditoria(dados,seller),rejection("permission-denied"));
  await assert.rejects(()=>context("master.local.b").then(c=>
    cancellation.finalizarAuditoria(dados,c)),rejection("permission-denied"));
  await assert.rejects(()=>cancellation.finalizarAuditoria({...dados,conferenciaConfirmada:false},manager),
    rejection("invalid-argument"));
  await assert.rejects(()=>cancellation.finalizarAuditoria({...dados,relatorio:"curto"},manager),
    rejection("invalid-argument"));
  const resposta=await cancellation.finalizarAuditoria(dados,manager);
  assert.equal(resposta.modo,"AUDITORIA_FINALIZADA");
  assert.equal(resposta.status,"AUDITORIA_CONCLUIDA_SEM_AJUSTE");
  assert.equal(resposta.conciliacaoBasicaOk,true);
  assert.equal((await cancellation.finalizarAuditoria(dados,manager)).modo,"IDEMPOTENTE");
  await assert.rejects(()=>cancellation.finalizarAuditoria({...dados,resultado:"REGULARIZACAO_PENDENTE"},
    manager),rejection("failed-precondition"));
  const depois=await Promise.all(refs.map(([col,id])=>db.collection(col).doc(id).get().then(s=>s.data())));
  assert.deepEqual(depois,antes);
  const registro=(await db.collection("solicitacoes").doc(pedido.solicitacaoId).get()).data();
  assert.equal(registro.alteraFinanceiroAutomaticamente,false);
  const logs=await db.collection("logs").where("solicitacaoId","==",pedido.solicitacaoId).get();
  assert.equal(logs.docs.filter(d=>d.data().tipoAcao==="AUDITORIA_FINANCEIRA_VENDA_FINALIZADA").length,1);
});

test("divergência de saldo bloqueia auditoria sem ajuste e permite registrar pendência",async()=>{
  const {seller,caixaId,clienteId}=await prepararCenarioRevisao("auditoria-divergencia");
  const manager=await context("master.local.a");
  const sale=await sales.registrarVenda(request("venda_auditoria_divergencia",{
    caixaId,clienteId,clienteOperacionalId:clienteId
  }),seller);
  await db.collection("pagamentos").doc("pag_auditoria_divergencia").set({
    clientePlataformaId:"tenant-a",vendaId:sale.vendaId,
    status:"CONFIRMADO",valorCentavos:200,parcelaId:"p-teste"
  });
  const pedido=await cancellation.solicitarRevisao({
    vendaId:sale.vendaId,categoria:"REVISAO_PAGAMENTO",
    motivo:"Apuração de diferença entre recebimentos declarados e saldo de contrato."
  },manager);
  await cancellation.tratarRevisao({
    solicitacaoId:pedido.solicitacaoId,decisao:"ENCAMINHAR_AUDITORIA",
    justificativa:"Auditoria necessária para analisar uma possível divergência."
  },manager);
  const vendaRef=db.collection("vendas").doc(sale.vendaId);
  await vendaRef.update({saldoDevedorCentavos:999});
  const payload={solicitacaoId:pedido.solicitacaoId,resultado:"SEM_AJUSTE",
    relatorio:"A documentação foi conferida, mas a soma de valores é divergente.",
    conferenciaConfirmada:true,referencia:""};
  await assert.rejects(()=>cancellation.finalizarAuditoria(payload,manager),
    rejection("failed-precondition"));
  const result=await cancellation.finalizarAuditoria({
    ...payload,resultado:"REGULARIZACAO_PENDENTE",
    relatorio:"Divergência documentada. A regularização dependerá de fluxo financeiro independente."
  },manager);
  assert.equal(result.status,"AUDITORIA_CONCLUIDA_COM_PENDENCIA");
  assert.equal(result.conciliacaoBasicaOk,false);
  assert.equal((await vendaRef.get()).data().saldoDevedorCentavos,999);
});

test("supervisor estorna venda de caixa fechado exclusivamente no caixa atual do vendedor",async()=>{
  const sellerBase=await context("vendedor.1.a");
  const manager=await context("master.local.a");
  const supervisor=await context("supervisor.a");
  const uidNovo="vendedor-estorno-historico-2512";
  const userBase=(await db.collection("usuarios").doc(sellerBase.auth.uid).get()).data();
  const owner={...userBase,authUid:uidNovo,id:uidNovo,usuarioId:uidNovo,vendedorId:uidNovo,equipeId:"equipe-a1",clientePlataformaId:"tenant-a"};
  await db.collection("usuarios").doc(uidNovo).set(owner);
  const seller={auth:{uid:uidNovo}};
  const originalId="caixa-estorno-historico-2512",atualId="caixa-estorno-atual-2512",cliId="cliente-estorno-historico-2512";
  const originalRef=db.collection("caixas").doc(originalId),atualRef=db.collection("caixas").doc(atualId);
  const yesterday=core.hojeSP(new Date(Date.now()-86400000));
  const baseBox={clientePlataformaId:"tenant-a",vendedorAuthUid:uidNovo,vendedorId:uidNovo,equipeId:"equipe-a1",ativo:true,excluido:false};
  await originalRef.set({...baseBox,status:"REABERTO",dataOperacional:yesterday,saldoInicialCentavos:18000,saldoAtualCentavos:18000});
  const clientSource=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  await db.collection("clientes_operacionais").doc(cliId).set({...clientSource,clientePlataformaId:"tenant-a",clienteOperacionalId:cliId,clienteId:cliId,
    clienteLegadoId:"",vendedorAuthUid:uidNovo,vendedorUid:uidNovo,vendedorId:uidNovo,equipeId:"equipe-a1",saldoDevedorCentavos:0,saldoDevedor:0,ativo:true});
  const v=await sales.registrarVenda(request("venda_estorno_historica_2512",{caixaId:originalId,clienteId:cliId,clienteOperacionalId:cliId}),seller);
  const saleRef=db.collection("vendas").doc(v.vendaId);
  assert.equal((await saleRef.get()).data().equipeId,"equipe-a1");
  await saleRef.update({equipeId:admin.firestore.FieldValue.delete()}); // caso legado real: equipe só no caixa original
  await originalRef.update({status:"FECHADO",ativo:false,fechado:true});
  const antesOriginal=(await originalRef.get()).data(),ledgerRef=db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(v.vendaId));
  const antesLedger=(await ledgerRef.get()).data();
  const payload=cancelPayload({vendaId:v.vendaId,caixaDestinoEsperadoId:atualId});
  await assert.rejects(()=>cancellation.cancelar(payload,seller),rejection("failed-precondition"));
  await assert.rejects(()=>cancellation.cancelar(payload,manager),rejection("failed-precondition"),"sem caixa atual");
  await atualRef.set({...baseBox,status:"ABERTO",dataOperacional:core.hojeSP(),saldoInicialCentavos:25000,saldoAtualCentavos:25000});
  // Caixa reaberto de ontem não retroage a data da venda registrada hoje.
  // Para conferir a consulta histórica, usar um contrato fictício separado.
  const saleData=(await saleRef.get()).data();
  assert.equal(saleData.dataVenda,core.hojeSP());
  const historicalRef=db.collection("vendas").doc("qa-listagem-historica-2512");
  await historicalRef.set({...saleData,dataVenda:yesterday,data:yesterday});
  try {
    const listToday=await cancellation.cancelar({acao:"LISTAR"},supervisor);
    assert.ok(listToday.vendas.every(x=>x.dataVenda===core.hojeSP()&&x.equipeId==="equipe-a1"&&x.clientePlataformaId==="tenant-a"));
    assert.ok(listToday.vendas.some(x=>x.id===v.vendaId&&x.equipeId==="equipe-a1"),"venda criada hoje em caixa anterior pertence ao dia real");
    assert.ok(!listToday.vendas.some(x=>x.id===historicalRef.id),"consulta padrão não busca contrato histórico");
    const list=await cancellation.cancelar({acao:"LISTAR",dataInicio:yesterday,dataFim:yesterday},supervisor);
    assert.ok(list.vendas.some(x=>x.id===historicalRef.id&&x.equipeId==="equipe-a1"));
    assert.ok(list.vendas.every(x=>x.equipeId==="equipe-a1"&&x.clientePlataformaId==="tenant-a"));
  } finally {
    await historicalRef.delete();
  }
  const consulta=await cancellation.cancelar({acao:"CONSULTAR",vendaId:v.vendaId},supervisor);
  assert.equal(consulta.modo,"CONSULTA");
  assert.equal(consulta.caixaOriginalId,originalId);
  assert.equal(consulta.caixaDestinoId,atualId);
  assert.equal(consulta.originalFechado,true);
  assert.equal((await atualRef.get()).data().saldoAtualCentavos,25000);
  await assert.rejects(()=>cancellation.cancelar({...payload,caixaDestinoEsperadoId:"caixa-errado"},supervisor),rejection("failed-precondition"));
  const supervisorFora="supervisor-estorno-fora-2512";
  const supBase=(await db.collection("usuarios").doc(supervisor.auth.uid).get()).data();
  await db.collection("usuarios").doc(supervisorFora).set({...supBase,authUid:supervisorFora,equipeId:"equipe-a2",equipeIds:["equipe-a2"],equipesIds:["equipe-a2"]});
  await assert.rejects(()=>cancellation.cancelar(payload,{auth:{uid:supervisorFora}}),rejection("permission-denied"));
  const duplicado=db.collection("caixas").doc(atualId+"-duplicado");
  await duplicado.set({...baseBox,status:"ABERTO",dataOperacional:core.hojeSP(),saldoAtualCentavos:100});
  await assert.rejects(()=>cancellation.cancelar(payload,supervisor),rejection("failed-precondition"));
  await duplicado.update({status:"FECHADO",fechado:true});
  const fakePay=db.collection("pagamentos").doc("pag-estorno-historico-2512");
  await fakePay.set({clientePlataformaId:"tenant-a",vendaId:v.vendaId,status:"CONFIRMADO",valorCentavos:100});
  await assert.rejects(()=>cancellation.cancelar(payload,supervisor),rejection("failed-precondition"));
  await fakePay.delete();
  const result=await cancellation.cancelar(payload,supervisor);
  assert.equal(result.caixaDestinoId,atualId);
  assert.equal(result.saldoCaixaCentavos,34000);
  assert.equal(result.saldoClienteCentavos,0);
  assert.deepEqual((await originalRef.get()).data(),antesOriginal);
  assert.deepEqual((await ledgerRef.get()).data(),antesLedger);
  const estorno=(await db.collection("lancamentos_financeiros").doc(result.lancamentoEstornoId).get()).data();
  assert.equal(estorno.caixaId,atualId);
  assert.equal(estorno.metadados.caixaOriginalId,originalId);
  assert.equal(estorno.valorCentavos,9000);
  assert.equal((await saleRef.get()).data().statusVenda,"CANCELADA");
  assert.equal((await cancellation.cancelar(payload,supervisor)).modo,"IDEMPOTENTE");
  assert.equal((await atualRef.get()).data().saldoAtualCentavos,34000);
  const snapshot=require("../functions/box-reconciliation").calcularConferencia({
    box:{id:atualId,...(await atualRef.get()).data()},sales:[{id:v.vendaId,...(await saleRef.get()).data()}],
    clients:[],installments:[],payments:[],requests:[],visits:[],
    ledger:[{id:result.lancamentoEstornoId,...estorno}],origensEstorno:[{id:ledgerRef.id,...antesLedger}],
    ownerUid:uidNovo,sellerIds:[uidNovo],fail:(code,msg)=>{throw Error(code+":"+msg);}
  });
  assert.equal(snapshot.caixaFinalEsperadoCentavos,34000);
  assert.deepEqual(snapshot.inconsistencias,[]);
});
