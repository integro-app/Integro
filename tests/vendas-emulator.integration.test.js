"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("../functions/node_modules/firebase-admin");
const {criarOperacoesFinanceiras}=require("../functions/financial-callables");
const core=require("../functions/financial-core");
if(!process.env.FIRESTORE_EMULATOR_HOST||!process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("Este teste exige os emuladores Firestore e Auth; execução contra produção proibida.");
if(!admin.apps.length)admin.initializeApp({projectId:"integro-novo"});
const db=admin.firestore();
class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
const operacoes=criarOperacoesFinanceiras({
  admin,db,functions:{https:{HttpsError}}
});
const caixaIsoladoId="caixa-vendas-basico-emulator";
let uidVendedor="";
const uid=async()=>uidVendedor ||= (await admin.auth().getUserByEmail("vendedor.1.a@homologacao.integro.test")).uid;
const entrada=(clienteId,operacaoId,extra={})=>({
  caixaId:caixaIsoladoId,clienteId,clienteOperacionalId:clienteId,operacaoId,
  valorEmprestadoCentavos:10000,valorTotalCentavos:12000,taxaJuros:20,
  quantidadeParcelas:4,primeiraCobranca:"2026-12-31",frequencia:"MENSAL",
  tipoVenda:"NOVA",...extra
});
const registrar=async e=>operacoes.registrarVenda(e,{auth:{uid:await uid()}});
const falhaCodigo=expected=>error=>error?.code===expected;

test("vendedor usuario_cliente cria venda mensal atomica e retry nao duplica ledger",async()=>{
  const pessoa=await uid();
  const base=(await db.collection("caixas").doc("caixa-clientes-a1").get()).data();
  await db.collection("caixas").doc(caixaIsoladoId).set({
    ...base,clientePlataformaId:"tenant-a",vendedorAuthUid:pessoa,vendedorId:pessoa,
    status:"ABERTO",saldoInicialCentavos:0,saldoAtualCentavos:0,saldoAtual:0,
    valorAtual:0,caixaAtual:0
  });
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-1","sem_saldo")),e=>e.code==="failed-precondition"&&/Saldo insuficiente/.test(e.message));
  assert.equal((await db.collection("vendas").where("operacaoId","==","sem_saldo").get()).size,0);
  assert.equal((await db.collection("caixas").doc(caixaIsoladoId).get()).data().saldoAtualCentavos,0);
  const gestor=(await admin.auth().getUserByEmail("master.local.a@homologacao.integro.test")).uid;
  const cat=await db.collection("categoriasMovimentacao").doc("cat-e2e-ingresso").set({clientePlataformaId:"tenant-a",tipo:"INGRESSO",nome:"Capital",ativo:true});
  const movement={acaoMovimentacaoCaixa:"CRIAR",caixaId:caixaIsoladoId,tipoLancamento:"INGRESSO",categoriaId:"cat-e2e-ingresso",origemId:"ingresso-e2e",valorCentavos:20000};
  await assert.rejects(()=>registrar(movement),falhaCodigo("permission-denied"));
  const credit=await operacoes.registrarVenda(movement,{auth:{uid:gestor}});
  assert.equal(credit.saldoCaixaCentavos,20000);
  assert.equal((await operacoes.registrarVenda(movement,{auth:{uid:gestor}})).modo,"IDEMPOTENTE");
  const result=await registrar(entrada("cliente-vendedor-1","venda_homol_1"));
  assert.equal(result.ok,true);
  assert.equal(result.modo,"CRIACAO");
  const venda=(await db.collection("vendas").doc(result.vendaId).get()).data();
  assert.equal(venda.vendedorAuthUid,pessoa);
  assert.equal(venda.tipoVenda,"NOVA");
  assert.equal(venda.saldoDevedorCentavos,12000);
  const parcelas=await db.collection("parcelas").where("vendaId","==",result.vendaId).get();
  assert.equal(parcelas.size,4);
  assert.deepEqual(parcelas.docs.map(x=>x.data()).sort((a,b)=>a.numeroParcela-b.numeroParcela).map(x=>x.vencimento),
    ["2026-12-31","2027-01-31","2027-02-28","2027-03-31"]);
  assert.equal(parcelas.docs.reduce((s,d)=>s+d.data().valorParcelaCentavos,0),12000);
  const cliente=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  assert.equal(cliente.saldoDevedorCentavos,12000);
  assert.equal((await db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(result.vendaId)).get()).data().valorCentavos,10000);
  const caixa=(await db.collection("caixas").doc(caixaIsoladoId).get()).data();
  assert.equal(caixa.saldoAtualCentavos,10000);
  const retry=await registrar(entrada("cliente-vendedor-1","venda_homol_1"));
  assert.equal(retry.modo,"IDEMPOTENTE");
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-1","venda_homol_1",{
    taxaJuros:30,valorTotalCentavos:13000
  })),falhaCodigo("already-exists"));
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-1","venda_homol_1",{
    primeiraCobranca:"2026-12-30"
  })),falhaCodigo("already-exists"));
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-1","venda_homol_1",{
    quantidadeParcelas:5
  })),falhaCodigo("already-exists"));
  assert.equal((await db.collection("caixas").doc(caixaIsoladoId).get()).data().saldoAtualCentavos,10000);
  assert.equal((await db.collection("parcelas").where("vendaId","==",result.vendaId).get()).size,4);
});


test("baixa paga é persistida e reconstruível na data operacional do caixa",async()=>{
  const vendedor=await uid();
  const vendaSnap=await db.collection("vendas").where("operacaoId","==","venda_homol_1").limit(1).get();
  assert.equal(vendaSnap.size,1);
  const vendaId=vendaSnap.docs[0].id;
  const parcelas=await db.collection("parcelas").where("vendaId","==",vendaId).get();
  const parcela=parcelas.docs.find(doc=>doc.data().numeroParcela===1);
  assert.ok(parcela);
  await db.collection("caixas").doc(caixaIsoladoId).update({
    status:"REABERTO",dataOperacional:"2026-11-02"
  });
  const clienteA=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  const clienteBRef=db.collection("clientes_operacionais").doc("cliente-cpf-igual-tenant-b");
  const clienteB={clientePlataformaId:"tenant-b",documentoNormalizado:clienteA.documentoNormalizado||"12345678909",saldoDevedorCentavos:24000,ativo:true};
  await clienteBRef.set(clienteB);
  const caixaAntes=(await db.collection("caixas").doc(caixaIsoladoId).get()).data().saldoAtualCentavos;
  await assert.rejects(()=>operacoes.registrarPagamento({
    caixaId:caixaIsoladoId,vendaId,parcelaId:parcela.id,valorCentavos:3000,clienteId:clienteBRef.id
  },{auth:{uid:vendedor}}),falhaCodigo("failed-precondition"));
  await assert.rejects(()=>operacoes.registrarNaoPagamento({
    caixaId:caixaIsoladoId,vendaId,clienteId:clienteBRef.id,motivo:"Teste de isolamento"
  },{auth:{uid:vendedor}}),falhaCodigo("failed-precondition"));
  assert.equal((await db.collection("caixas").doc(caixaIsoladoId).get()).data().saldoAtualCentavos,caixaAntes);
  const resultado=await operacoes.registrarPagamento({
    caixaId:caixaIsoladoId,vendaId,parcelaId:parcela.id,valorCentavos:3000
  },{auth:{uid:vendedor}});
  assert.equal(resultado.ok,true);
  assert.deepEqual((await clienteBRef.get()).data(),clienteB);
  assert.equal(resultado.saldoCaixaCentavos,caixaAntes+3000);
  const carteiraDepois=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data().saldoDevedorCentavos;
  assert.equal(carteiraDepois,clienteA.saldoDevedorCentavos-3000);
  assert.equal((await db.collection("caixas").doc(caixaIsoladoId).get()).data().saldoAtualCentavos,caixaAntes+3000);

  const persistido=await db.collection("pagamentos").doc(resultado.pagamentoId).get();
  assert.equal(persistido.exists,true);
  assert.equal(persistido.data().status,"CONFIRMADO");
  assert.equal(persistido.data().clientePlataformaId,"tenant-a");
  assert.equal(persistido.data().vendedorAuthUid,vendedor);
  assert.equal(persistido.data().dataOperacional,"2026-11-02");
  const consultado=await db.collection("pagamentos")
    .where("vendedorAuthUid","==",vendedor).get();
  assert.ok(consultado.docs.some(doc=>doc.id===resultado.pagamentoId));
  const vendaAtualizada=(await db.collection("vendas").doc(vendaId).get()).data();
  assert.equal(vendaAtualizada.totalPagoCentavos,3000);
  assert.equal((await db.collection("parcelas").doc(parcela.id).get()).data().statusParcela,"PAGA");
  const repetido=await operacoes.registrarPagamento({
    caixaId:caixaIsoladoId,vendaId,parcelaId:parcela.id,valorCentavos:3000
  },{auth:{uid:vendedor}});
  assert.equal(repetido.modo,"IDEMPOTENTE");
  assert.equal(repetido.ok,true);
  assert.equal(repetido.pagamentoId,resultado.pagamentoId);
  assert.equal(repetido.deltaCentavos,0);
  assert.equal((await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data().saldoDevedorCentavos,carteiraDepois);
  assert.equal((await db.collection("caixas").doc(caixaIsoladoId).get()).data().saldoAtualCentavos,caixaAntes+3000);

  assert.equal(repetido.valorPagoParcelaCentavos,3000,
    "retry não pode apagar a parcela paga da interface");
  assert.equal(repetido.saldoVendaCentavos,9000);
  assert.equal(repetido.totalPagoVendaCentavos,3000);
  assert.equal(repetido.statusParcela,"PAGA");
  assert.equal(repetido.saldoCaixaCentavos,resultado.saldoCaixaCentavos);
  assert.equal((await db.collection("vendas").doc(vendaId).get()).data().totalPagoCentavos,3000);
  assert.equal((await db.collection("pagamentos").doc(resultado.pagamentoId).get()).data().valorCentavos,3000,
    "retry idempotente não deve duplicar ou zerar pagamento");
});

test("backend bloqueia venda de outra empresa, carteira e quantidade fracionaria",async()=>{
  await assert.rejects(()=>registrar(entrada("cliente-tenant-b","venda_homol_tenant")),falhaCodigo("permission-denied"));
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-2","venda_homol_owner")),falhaCodigo("permission-denied"));
  await assert.rejects(()=>registrar(entrada("cliente-tentativa","venda_homol_invalid",{quantidadeParcelas:1.5})),falhaCodigo("invalid-argument"));
  assert.equal((await db.collection("vendas").where("operacaoId","==","venda_homol_tenant").get()).size,0);
});

test("renovacao com saldo aprovado soma o saldo anterior sem apagar divida",async()=>{
  const vendedor=await uid();
  const clienteRef=db.collection("clientes_operacionais").doc("cliente-retorno");
  await clienteRef.update({
    saldoDevedorCentavos:15000,saldoDevedor:150,
    vendaComSaldoAutorizada:true,vendaComSaldoAutorizadaParaUid:vendedor,
    vendaComSaldoAutorizadaValorCentavos:9000,
    vendaComSaldoAutorizadaAteMs:Date.now()+3600000
  });
  const result=await registrar(entrada("cliente-retorno","venda_homol_renew",{
    valorEmprestadoCentavos:9000,valorTotalCentavos:9000,taxaJuros:0,
    tipoVenda:"RENOVACAO",quantidadeParcelas:3,frequencia:"SEMANAL"
  }));
  assert.equal(result.modo,"CRIACAO");
  assert.equal(result.saldoClienteCentavos,24000);
  const novo=(await clienteRef.get()).data();
  assert.equal(novo.saldoDevedorCentavos,24000);
  assert.equal(novo.vendaComSaldoAutorizada,false);
  const venda=(await db.collection("vendas").doc(result.vendaId).get()).data();
  assert.equal(venda.saldoDevedorCentavos,9000);
  assert.equal(venda.tipoVenda,"RENOVACAO");
});

test("botões de correção de pagamento e não pagamento preservam dados ao reler Firestore",async()=>{
  const {criarCorrecoesBaixaVendedor}=require("../functions/seller-collection-corrections");
  const corrigir=criarCorrecoesBaixaVendedor({db,functions:{https:{HttpsError}}}).corrigir;
  const seller=await uid();
  const baseCliente=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  const clienteId="cliente-correcao-e2e";
  const boxId="caixa-correcao-e2e";
  const clienteRef=db.collection("clientes_operacionais").doc(clienteId);
  const boxRef=db.collection("caixas").doc(boxId);
  const caixaBase=(await db.collection("caixas").doc("caixa-clientes-a1").get()).data();
  await clienteRef.set({...baseCliente,id:clienteId,clientePlataformaId:"tenant-a",
    vendedorId:seller,vendedorAuthUid:seller,saldoDevedor:0,saldoDevedorCentavos:0,
    saldoAtual:0,saldo:0,valorEmAberto:0,possuiVendaAtiva:false,vendaAtivaId:"",
    status:"ATIVO",statusCliente:"ATIVO"});
  await boxRef.set({...caixaBase,status:"ABERTO",ativo:true,clientePlataformaId:"tenant-a",
    vendedorId:seller,vendedorAuthUid:seller,
    dataOperacional:core.hojeSP(),dataCaixa:core.hojeSP(),
    saldoInicialCentavos:50000,saldoAtualCentavos:50000,saldoInicial:500,
    saldoAtual:500,valorAtual:500,caixaAtual:500,carteiraFinalCentavos:0});
  const nova=await operacoes.registrarVenda(entrada(clienteId,"venda_correcao_e2e",{
    caixaId:boxId,primeiraCobranca:core.hojeSP()}),{auth:{uid:seller}});
  assert.equal(nova.ok,true);
  const parts=await db.collection("parcelas").where("vendaId","==",nova.vendaId).get();
  assert.equal(parts.size,4);
  const parcela=parts.docs.find(d=>d.data().numeroParcela===1);
  assert.ok(parcela);
  const contexto={auth:{uid:seller}};
  const payload={acao:"PAGAMENTO",caixaId:boxId,vendaId:nova.vendaId,
    parcelaId:parcela.id,clienteId,valorCentavos:8000};
  const primeira=await corrigir(payload,contexto);
  assert.equal(primeira.ok,true);
  assert.equal(primeira.valorNovoCentavos,8000);
  assert.equal(primeira.deltaCentavos,8000);
  const releitura=await db.collection("pagamentos").where("caixaId","==",boxId).get();
  assert.equal(releitura.docs.filter(d=>d.data().status==="CONFIRMADO")
    .reduce((total,d)=>total+d.data().valorCentavos,0),8000);
  const duplicada=await corrigir(payload,contexto);
  assert.equal(duplicada.deltaCentavos,0);
  assert.equal((await boxRef.get()).data().saldoAtualCentavos,48000);
  const naoPago=await corrigir({...payload,acao:"NAO_PAGAMENTO"},contexto);
  assert.equal(naoPago.deltaCentavos,-8000);
  const cancelados=await db.collection("pagamentos").where("caixaId","==",boxId).get();
  assert.equal(cancelados.docs.filter(d=>d.data().status==="CONFIRMADO").length,0);
  assert.equal((await db.collection("vendas").doc(nova.vendaId).get()).data().saldoDevedorCentavos,12000);
  assert.equal((await boxRef.get()).data().saldoAtualCentavos,40000);
  const historico=await db.collection("historicoCobrancas").where("caixaId","==",boxId).get();
  assert.ok(historico.docs.some(d=>d.data().tipo==="NAO_PAGAMENTO"&&d.data().status==="REGISTRADO"));
  const invertido=await corrigir(payload,contexto);
  assert.equal(invertido.deltaCentavos,8000);
  const conferido=(await db.collection("pagamentos").where("caixaId","==",boxId).get()).docs;
  assert.equal(conferido.filter(d=>d.data().status==="CONFIRMADO").reduce((sum,d)=>sum+d.data().valorCentavos,0),8000);
  const depois=(await db.collection("historicoCobrancas").where("caixaId","==",boxId).get()).docs;
  assert.ok(depois.every(d=>d.data().status==="CANCELADO"));
});


test("fechamento do vendedor usa baixas persistidas, confere saldo e grava status FECHADO",async()=>{
  const {criarCicloCaixa}=require("../functions/box-lifecycle");
  const lifecycle=criarCicloCaixa({db,functions:{https:{HttpsError}}});
  const seller=await uid(),contexto={auth:{uid:seller}};
  const boxId="caixa-correcao-e2e";
  const boxRef=db.collection("caixas").doc(boxId);
  const box=(await boxRef.get()).data();
  assert.ok(box&&box.status==="ABERTO","caixa de integração permanece aberto até fechamento");
  // A seed de Vendas usa outros caixas abertos do mesmo vendedor para testar
  // cenários independentes. Isolar o caixa de fechamento sem relaxar a trava
  // real contra múltiplos caixas abertos.
  const outros=await db.collection("caixas").where("clientePlataformaId","==","tenant-a")
    .where("vendedorAuthUid","==",seller).get();
  const batch=db.batch();
  for(const doc of outros.docs) {
    if(doc.id!==boxId && ["ABERTO","REABERTO"].includes(doc.data().status))
      batch.update(doc.ref,{status:"FECHADO",ativo:false});
  }
  await batch.commit();
  const ultimoSaldo=box.saldoAtualCentavos;
  const conferencia=await lifecycle.conferir({caixaId:boxId},contexto);
  assert.equal(conferencia.caixa.id,boxId);
  assert.equal(conferencia.pendenciasCobranca,0,
    "baixas pagas e nao pagas do caixa precisam ser reconhecidas pelo servidor");
  assert.equal(conferencia.pagamentosPendentes,0);
  assert.equal(conferencia.aprovacoesPendentes,0);
  assert.deepEqual(conferencia.inconsistencias,[],
    "não deve haver divergência financeira após baixas transacionais");
  assert.equal(conferencia.caixaFinalEsperadoCentavos,ultimoSaldo);
  assert.ok(conferencia.conferenciaId);
  const finalizado=await lifecycle.fechar({
    caixaId:boxId,conferenciaId:conferencia.conferenciaId,
    valorInformadoCentavos:ultimoSaldo,encerramentoGerencial:false
  },contexto);
  assert.equal(finalizado.statusFechamento,"FECHADO");
  assert.equal((await boxRef.get()).data().status,"FECHADO");
  const registro=await db.collection("fechamentos_caixa").doc("fechamento_"+boxId).get();
  assert.equal(registro.exists,true);
  assert.equal(registro.data().statusFechamento,"FECHADO");
  await assert.rejects(()=>lifecycle.fechar({
    caixaId:boxId,conferenciaId:conferencia.conferenciaId,
    valorInformadoCentavos:ultimoSaldo+1,encerramentoGerencial:false
  },contexto),err=>err.code==="failed-precondition");
});


test("supervisor fecha caixa com baixa gerencial não paga, preserva saldo e reabre sem fingir visita",async()=>{
  const {criarCicloCaixa}=require("../functions/box-lifecycle");
  const ciclo=criarCicloCaixa({db,functions:{https:{HttpsError}}});
  const supervisor=(await admin.auth().getUserByEmail("supervisor.a@homologacao.integro.test")).uid;
  const vendedor=(await admin.auth().getUserByEmail("vendedor.2.a@homologacao.integro.test")).uid;
  const contexto={auth:{uid:supervisor}},caixaId="caixa-clientes-a2",vendaId="venda-supervisor-sem-baixa";
  const refCaixa=db.collection("caixas").doc(caixaId);
  const dia=core.hojeSP();
  await refCaixa.update({
    dataOperacional:dia,dataCaixa:dia,status:"ABERTO",ativo:true,
    saldoInicialCentavos:0,saldoAtualCentavos:0,saldoInicial:0,saldoAtual:0,
    valorAtual:0,caixaAtual:0
  });
  await db.collection("vendas").doc(vendaId).set({
    clientePlataformaId:"tenant-a",clienteId:"cliente-vendedor-2",
    clienteNome:"Cliente Vendedor Dois",vendedorId:vendedor,vendedorAuthUid:vendedor,
    equipeId:"equipe-a1",caixaId:"caixa-venda-anterior",
    dataPrimeiraCobranca:dia,valorParcelaCentavos:1500,
    saldoDevedorCentavos:4500,status:"ATIVA",tipoVenda:"NOVA"
  });
  const conferencia=await ciclo.conferir({caixaId},contexto);
  assert.equal(conferencia.pendenciasCobranca,1);
  assert.deepEqual(conferencia.pendenciasVendasIds,[vendaId]);
  assert.deepEqual(conferencia.inconsistencias,[]);
  const entrada={
    caixaId,conferenciaId:conferencia.conferenciaId,
    valorInformadoCentavos:0,encerramentoGerencial:true,
    justificativa:"Encerramento de rota autorizado pelo supervisor"
  };
  await assert.rejects(
    ()=>ciclo.fechar({...entrada,encerramentoGerencial:false},contexto),
    falhaCodigo("failed-precondition")
  );
  const fechado=await ciclo.fechar(entrada,contexto);
  assert.equal(fechado.statusFechamento,"FECHADO");
  assert.equal(fechado.quantidadeBaixasGerenciais,1);
  assert.equal((await refCaixa.get()).data().status,"FECHADO");
  assert.equal((await refCaixa.get()).data().ativo,false);
  const historico=await db.collection("historicoCobrancas").where("caixaId","==",caixaId).get();
  const gerencial=historico.docs.find(d=>d.data().vendaId===vendaId&&d.data().semBaixaGerencial===true);
  assert.ok(gerencial,"a baixa não paga automática deve estar gravada");
  assert.equal(gerencial.data().status,"REGISTRADO");
  assert.equal(gerencial.data().visitaRealizada,false);
  assert.equal((await db.collection("vendas").doc(vendaId).get()).data().saldoDevedorCentavos,4500);
  assert.equal((await db.collection("pagamentos").where("caixaId","==",caixaId).get()).size,0);
  const fechamento=(await db.collection("fechamentos_caixa").doc("fechamento_"+caixaId).get()).data();
  assert.equal(fechamento.quantidadeBaixasGerenciais,1);
  assert.equal(fechamento.statusFechamento,"FECHADO");
  const reaberto=await ciclo.reabrir({
    caixaId,operacaoId:"reabertura_gerencial_e2e",motivo:"Auditar encerramento gerencial"
  },contexto);
  assert.equal(reaberto.statusNovo,"REABERTO");
  assert.equal((await refCaixa.get()).data().status,"REABERTO");
  const baixaReaberta=(await gerencial.ref.get()).data();
  assert.equal(baixaReaberta.status,"CANCELADO");
  assert.equal(baixaReaberta.canceladoPorReabertura,true);
  assert.equal((await db.collection("vendas").doc(vendaId).get()).data().saldoDevedorCentavos,4500);
  const novaConferencia=await ciclo.conferir({caixaId},contexto);
  assert.equal(novaConferencia.pendenciasCobranca,1,
    "reabertura não pode reutilizar baixa gerencial anterior como visita");
});


test("abertura retroativa respeita a data escolhida, herança inicial e não duplica caixa",async()=>{
  const {criarCicloCaixa}=require("../functions/box-lifecycle");
  const ciclo=criarCicloCaixa({db,functions:{https:{HttpsError}}});
  const master=(await admin.auth().getUserByEmail("master.local.a@homologacao.integro.test")).uid;
  const seller=(await admin.auth().getUserByEmail("vendedor.3.a@homologacao.integro.test")).uid;
  const contexto={auth:{uid:master}};
  const hoje=core.hojeSP();
  const diaAnterior=new Date(Date.parse(hoje+"T12:00:00Z")-86400000).toISOString().slice(0,10);
  const doisDias=new Date(Date.parse(hoje+"T12:00:00Z")-172800000).toISOString().slice(0,10);
  const entrada={vendedorId:seller,dataOperacional:diaAnterior,
    motivoRetroativo:"Regularização de abertura por data",valorInicialCentavos:2500};
  const primeiro=await ciclo.abrir(entrada,contexto);
  assert.equal(primeiro.modo,"CRIACAO");
  const ref=db.collection("caixas").doc(primeiro.caixaId);
  const persistido=(await ref.get()).data();
  assert.equal(persistido.dataOperacional,diaAnterior);
  assert.equal(persistido.equipeId,"equipe-a2");
  assert.equal(persistido.vendedorAuthUid,seller);
  assert.equal(persistido.saldoInicialCentavos,2500);
  assert.equal(persistido.status,"ABERTO");
  const duplicado=await ciclo.abrir(entrada,contexto);
  assert.equal(duplicado.modo,"IDEMPOTENTE");
  assert.equal(duplicado.caixaId,primeiro.caixaId);
  await assert.rejects(
    ()=>ciclo.abrir({...entrada,dataOperacional:doisDias},contexto),
    error=>error.code==="failed-precondition"
  );
  const daDataErrada=await db.collection("caixas")
    .where("clientePlataformaId","==","tenant-a")
    .where("vendedorAuthUid","==",seller)
    .where("dataOperacional","==",doisDias).get();
  assert.equal(daDataErrada.size,0);

  // Um caixa existente com status ABERTO, porém ativo=false, jamais deve
  // produzir sucesso IDEMPOTENTE: o vendedor não conseguiria efetuar login.
  await ref.update({ativo:false});
  await assert.rejects(()=>ciclo.abrir(entrada,contexto),
    error=>error.code==="failed-precondition" && /inativo/i.test(error.message));
  await ref.update({ativo:true});

  // Histórico duplicado de outra equipe precisa ser detectado pela identidade
  // canônica, sem jamais criar um terceiro caixa ou alterar os saldos existentes.
  const refAntigo=db.collection("caixas").doc("caixa_duplicidade_legada_teste");
  await refAntigo.set({...persistido,ativo:true,status:"ABERTO",
    equipeId:"equipe-legada",vendedorId:seller,vendedorAuthUid:seller,
    dataOperacional:diaAnterior,dataCaixa:diaAnterior});
  try {
    await assert.rejects(()=>ciclo.abrir(entrada,contexto),
      error=>error.code==="failed-precondition" && /múltiplos caixas abertos/i.test(error.message));
    assert.equal((await ref.get()).data().status,"ABERTO");
    assert.equal((await refAntigo.get()).data().status,"ABERTO");
  } finally {
    await refAntigo.delete();
  }
});


test("movimentações confirmadas integram caixa e ledger sem duplicar ou permitir débito excedente",async()=>{
 const vendedor=await uid(),gestor=(await admin.auth().getUserByEmail("master.local.a@homologacao.integro.test")).uid;
 const boxId="caixa-mov-e2e",boxRef=db.collection("caixas").doc(boxId);
 await boxRef.set({clientePlataformaId:"tenant-a",vendedorAuthUid:vendedor,vendedorId:vendedor,equipeId:"equipe-a1",status:"ABERTO",ativo:true,saldoInicialCentavos:0,saldoAtualCentavos:0,dataOperacional:core.hojeSP()});
 for(const kind of ["INGRESSO","GASTO","RETIRADA"])await db.collection("categoriasMovimentacao").doc("e2e-cat-"+kind).set({clientePlataformaId:"tenant-a",tipo:kind,nome:kind,ativo:true});
 const request=db.collection("solicitacoes").doc("e2e-ingresso-pendente");
 await request.set({clientePlataformaId:"tenant-a",caixaId:boxId,vendedorId:vendedor,vendedorAuthUid:vendedor,equipeId:"equipe-a1",tipo:"INGRESSO",status:"PENDENTE",categoriaId:"e2e-cat-INGRESSO",valorCentavos:10000});
 const approve={acaoMovimentacaoCaixa:"APROVAR",solicitacaoId:request.id};
 await assert.rejects(()=>registrar(approve),falhaCodigo("permission-denied"));
 assert.equal((await boxRef.get()).data().saldoAtualCentavos,0);
 assert.equal((await operacoes.registrarVenda(approve,{auth:{uid:gestor}})).saldoCaixaCentavos,10000);
 assert.equal((await operacoes.registrarVenda(approve,{auth:{uid:gestor}})).modo,"IDEMPOTENTE");
 assert.equal((await request.get()).data().status,"APROVADA");
 const move=(kind,value,op)=>({acaoMovimentacaoCaixa:"CRIAR",caixaId:boxId,tipoLancamento:kind,categoriaId:"e2e-cat-"+kind,origemId:op,valorCentavos:value});
 assert.equal((await registrar(move("GASTO",2000,"e2e-gasto"))).saldoCaixaCentavos,8000);
 assert.equal((await registrar(move("RETIRADA",3000,"e2e-retirada"))).saldoCaixaCentavos,5000);
 await assert.rejects(()=>registrar(move("GASTO",5001,"e2e-sem-saldo")),falhaCodigo("failed-precondition"));
 const other=(await admin.auth().getUserByEmail("master.local.b@homologacao.integro.test")).uid;
 await assert.rejects(()=>operacoes.registrarVenda(move("INGRESSO",1000,"e2e-outro"),{auth:{uid:other}}),falhaCodigo("permission-denied"));
 const box=(await boxRef.get()).data();
 assert.equal(box.saldoAtualCentavos,5000);assert.equal(box.totalIngressosCentavos,10000);assert.equal(box.totalGastosCentavos,2000);assert.equal(box.totalRetiradasCentavos,3000);
 const ledger=await db.collection("lancamentos_financeiros").where("caixaId","==",boxId).get();
 assert.equal(ledger.size,3);assert.equal(ledger.docs.reduce((n,d)=>n+(d.data().natureza==="CREDITO"?1:-1)*d.data().valorCentavos,0),5000);
});

test("caixa operacional contabiliza gasto e retirada uma única vez e rejeita débito sem saldo",async()=>{
  const seller=await uid();
  const caixaId="caixa-saidas-operacionais-emulator";
  const caixas=db.collection("caixas");
  const ledger=db.collection("lancamentos_financeiros");
  const base=(await caixas.doc("caixa-clientes-a1").get()).data();
  const caixa=caixas.doc(caixaId);
  await caixa.set({...base,clientePlataformaId:"tenant-a",vendedorAuthUid:seller,vendedorId:seller,
    ativo:true,status:"ABERTO",saldoInicialCentavos:5000,saldoAtualCentavos:5000,
    saldoAtual:50,valorAtual:50,caixaAtual:50,totalGastosCentavos:0,totalRetiradasCentavos:0});
  for (const [id,tipo] of [["cat-e2e-gasto","GASTO"],["cat-e2e-retirada","RETIRADA"]]) {
    await db.collection("categoriasMovimentacao").doc(id).set({
      clientePlataformaId:"tenant-a",tipo,nome:tipo,ativo:true
    });
  }
  const gasto={acaoMovimentacaoCaixa:"CRIAR",caixaId,tipoLancamento:"GASTO",
    categoriaId:"cat-e2e-gasto",origemId:"gasto-operacional-e2e",valorCentavos:1250};
  const retirada={...gasto,tipoLancamento:"RETIRADA",categoriaId:"cat-e2e-retirada",
    origemId:"retirada-operacional-e2e",valorCentavos:750};
  for (const [movimento,saldoEsperado] of [[gasto,3750],[retirada,3000]]) {
    const primeira=await registrar(movimento);
    const repeticao=await registrar(movimento);
    assert.equal(primeira.modo,"CRIACAO");
    assert.equal(repeticao.modo,"IDEMPOTENTE");
    assert.equal(repeticao.lancamentoId,primeira.lancamentoId);
    assert.equal(repeticao.saldoCaixaCentavos,saldoEsperado);
    const registro=(await ledger.doc(primeira.lancamentoId).get()).data();
    assert.equal(registro.tipoLancamento,movimento.tipoLancamento);
    assert.equal(registro.natureza,"DEBITO");
    assert.equal(registro.valorCentavos,movimento.valorCentavos);
    assert.equal(registro.caixaId,caixaId);
  }
  await assert.rejects(()=>registrar({...retirada,origemId:"retirada-sem-saldo-e2e",valorCentavos:3001}),
    e=>e.code==="failed-precondition"&&/Saldo insuficiente/.test(e.message));
  const saldo=(await caixa.get()).data();
  assert.equal(saldo.saldoAtualCentavos,3000);
  assert.equal(saldo.totalGastosCentavos,1250);
  assert.equal(saldo.totalRetiradasCentavos,750);
  const registros=await ledger.where("caixaId","==",caixaId).get();
  assert.deepEqual(registros.docs.map(item=>item.data().tipoLancamento).sort(),["GASTO","RETIRADA"]);
});
