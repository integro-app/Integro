"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const admin=require("../functions/node_modules/firebase-admin");
const {criarOperacoesFinanceiras}=require("../functions/financial-callables");
const core=require("../functions/financial-core");
const hostLocal=/^(localhost|127\.0\.0\.1):\d+$/;
if(!hostLocal.test(process.env.FIRESTORE_EMULATOR_HOST||"")||!hostLocal.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||""))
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
const vendedorFechamentoId="homol-vendedor-fechamento-isolado";
async function criarVendedorFechamento(){
  const email="vendedor.fechamento@homologacao.integro.test";
  await admin.auth().createUser({uid:vendedorFechamentoId,email,displayName:"Vendedor Fechamento (teste)"});
  await db.collection("usuarios").doc(vendedorFechamentoId).set({
    id:vendedorFechamentoId,authUid:vendedorFechamentoId,email,nome:"Vendedor Fechamento (teste)",
    clientePlataformaId:"tenant-a",equipeId:"equipe-a1",equipesIds:["equipe-a1"],
    tipoUsuario:"usuario_cliente",cargoChave:"vendedor",acessoLiberado:true,ativo:true,status:"ATIVO"
  });
  return vendedorFechamentoId;
}
// Calendário móvel, sem perder o cenário mensal de fim de mês nem testar
// uma cobrança que já ficou retroativa após a virada do dia em São Paulo.
const [anoTeste,mesTeste]=core.hojeSP().split("-").map(Number);
let mesInicioTeste=mesTeste+1;
while(new Date(Date.UTC(anoTeste,mesInicioTeste,0)).getUTCDate()!==31)mesInicioTeste++;
const fimMesTeste=offset=>new Date(Date.UTC(anoTeste,mesInicioTeste+offset,0)).toISOString().slice(0,10);
const primeiraMensalTeste=fimMesTeste(0);
const datasMensaisTeste=Array.from({length:4},(_,i)=>fimMesTeste(i));
const dataAlternativaTeste=new Date(Date.UTC(anoTeste,mesInicioTeste,1)).toISOString().slice(0,10);
const entrada=(clienteId,operacaoId,extra={})=>({
  caixaId:caixaIsoladoId,clienteId,clienteOperacionalId:clienteId,operacaoId,
  valorEmprestadoCentavos:10000,valorTotalCentavos:12000,taxaJuros:20,
  quantidadeParcelas:4,primeiraCobranca:primeiraMensalTeste,frequencia:"MENSAL",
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
  const {criadoEm,atualizadoEm,...persistido}=venda;
  assert.deepEqual(result.vendaConfirmada,{...persistido,id:result.vendaId});
  assert.equal(venda.tipoVenda,"NOVA");
  assert.equal(venda.saldoDevedorCentavos,12000);
  const parcelas=await db.collection("parcelas").where("vendaId","==",result.vendaId).get();
  assert.equal(parcelas.size,4);
  assert.deepEqual(parcelas.docs.map(x=>x.data()).sort((a,b)=>a.numeroParcela-b.numeroParcela).map(x=>x.vencimento),
    datasMensaisTeste);
  assert.equal(parcelas.docs.reduce((s,d)=>s+d.data().valorParcelaCentavos,0),12000);
  const cliente=(await db.collection("clientes_operacionais").doc("cliente-vendedor-1").get()).data();
  assert.equal(cliente.saldoDevedorCentavos,12000);
  assert.equal((await db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(result.vendaId)).get()).data().valorCentavos,10000);
  const caixa=(await db.collection("caixas").doc(caixaIsoladoId).get()).data();
  assert.equal(caixa.saldoAtualCentavos,10000);
  const retry=await registrar(entrada("cliente-vendedor-1","venda_homol_1"));
  assert.equal(retry.modo,"IDEMPOTENTE");
  assert.equal(retry.vendaConfirmada,undefined,"retry não deve reapresentar snapshot histórico como nova venda");
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-1","venda_homol_1",{
    taxaJuros:30,valorTotalCentavos:13000
  })),falhaCodigo("already-exists"));
  await assert.rejects(()=>registrar(entrada("cliente-vendedor-1","venda_homol_1",{
    primeiraCobranca:dataAlternativaTeste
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
  // A rota do dia contém as vendas de todos os caixas deste vendedor.
  // Outro arquivo da auditoria pode criar cobranças no mesmo dia operacional.
  const seller=await criarVendedorFechamento();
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
  const seller=vendedorFechamentoId,contexto={auth:{uid:seller}};
  const boxId="caixa-correcao-e2e";
  const boxRef=db.collection("caixas").doc(boxId);
  const box=(await boxRef.get()).data();
  assert.ok(box&&box.status==="ABERTO","caixa de integração permanece aberto até fechamento");
  const caixas=await db.collection("caixas").where("clientePlataformaId","==","tenant-a")
    .where("vendedorAuthUid","==",seller).get();
  assert.deepEqual(caixas.docs.filter(doc=>["ABERTO","REABERTO"].includes(doc.data().status)).map(doc=>doc.id),
    [boxId],"o vendedor do fechamento deve ter somente o caixa deste cenário");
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

test("quitação de dez parcelas com IDs longos mantém dez lançamentos, retry e reparo histórico sem crédito duplicado",async()=>{
 const vendedor="homol-ledger-longo-2512";
 await admin.auth().createUser({uid:vendedor,email:"ledger.longo@homologacao.integro.test"});
 const userRef=db.collection("usuarios").doc(vendedor);
 await userRef.set({id:vendedor,authUid:vendedor,nome:"Vendedor Ledger",clientePlataformaId:"tenant-a",equipeId:"equipe-a1",
    equipesIds:["equipe-a1"],tipoUsuario:"usuario_cliente",cargoChave:"vendedor",acessoLiberado:true,ativo:true,status:"ATIVO"});
 const contexto={auth:{uid:vendedor}};
 const caixaId="caixa_tenant-a_"+vendedor+"_2026-12-25_"+"x".repeat(35);
 const caixaRef=db.collection("caixas").doc(caixaId);
 const dia=core.hojeSP();
 await caixaRef.set({clientePlataformaId:"tenant-a",vendedorId:vendedor,vendedorAuthUid:vendedor,equipeId:"equipe-a1",
   status:"ABERTO",ativo:true,excluido:false,dataOperacional:dia,saldoInicialCentavos:130000,saldoAtualCentavos:130000,carteiraFinalCentavos:0});
 const clienteId="cad_"+"c".repeat(64);
 const clienteRef=db.collection("clientes_operacionais").doc(clienteId);
 await clienteRef.set({id:clienteId,clienteOperacionalId:clienteId,clienteId,clientePlataformaId:"tenant-a",vendedorAuthUid:vendedor,
   vendedorId:vendedor,equipeId:"equipe-a1",saldoDevedorCentavos:0,saldoDevedor:0,status:"ATIVO",ativo:true,nome:"Cliente teste ledger"});
 const v=await operacoes.registrarVenda(entrada(clienteId,"nova_venda_"+ "d".repeat(32),{caixaId,valorEmprestadoCentavos:20000,
   valorTotalCentavos:28000,taxaJuros:40,quantidadeParcelas:10,frequencia:"DIARIA",primeiraCobranca:dia}),contexto);
 const vendaRef=db.collection("vendas").doc(v.vendaId);
 const parcelas=(await db.collection("parcelas").where("vendaId","==",v.vendaId).get()).docs.sort((a,b)=>a.data().numeroParcela-b.data().numeroParcela);
 assert.equal(parcelas.length,10);
 const ids=parcelas.map(p=>core.pagamentoIdDeterministico({tenantId:"tenant-a",caixaId,vendaId:v.vendaId,parcelaId:p.id}));
 assert.ok(ids.every(id=>id.length>500),"fixture reproduz identificadores truncados em produção");
 assert.equal(new Set(ids.map(core.lancamentoPagamentoIdLegado)).size,1);
 const corrigir=require("../functions/seller-collection-corrections").criarCorrecoesBaixaVendedor({admin,db,functions:{https:{HttpsError}}}).corrigir;
 const primeira=await operacoes.registrarPagamento({caixaId,vendaId:v.vendaId,parcelaId:parcelas[0].id,clienteId,valorCentavos:2800},contexto);
 assert.equal(primeira.deltaCentavos,2800);
 const payload={acao:"PAGAMENTO",caixaId,vendaId:v.vendaId,parcelaId:parcelas[0].id,clienteId,valorCentavos:28000};
 const quitado=await corrigir(payload,contexto);
 assert.equal(quitado.deltaCentavos,25200);
 assert.equal(quitado.saldoVendaCentavos,0);
 assert.equal(quitado.saldoCaixaCentavos,138000);
 const ledger=()=>db.collection("lancamentos_financeiros").where("caixaId","==",caixaId).get();
 const pagamentos=()=>db.collection("pagamentos").where("caixaId","==",caixaId).get();
 const pagamentosAtuais=await pagamentos();
 assert.equal(pagamentosAtuais.size,10);
 let entries=(await ledger()).docs.filter(d=>d.data().tipoLancamento==="PAGAMENTO");
 assert.equal(entries.length,10);
 assert.equal(entries.reduce((sum,d)=>sum+d.data().valorCentavos,0),28000);
 assert.equal(new Set(entries.map(d=>d.data().origemId)).size,10);
 assert.equal((await corrigir(payload,contexto)).deltaCentavos,0);
 assert.equal((await caixaRef.get()).data().saldoAtualCentavos,138000);
 // Simula a versão antiga: as dez baixas e os saldos permanecem, porém
 // todos os lançamentos colidem em uma única chave legada.
 const last=entries.find(d=>d.data().origemId===ids.at(-1));
 const batch=db.batch();
 for(const entry of entries)batch.delete(entry.ref);
 const oldKey=core.lancamentoPagamentoIdLegado(ids.at(-1));
 batch.set(db.collection("lancamentos_financeiros").doc(oldKey),{...last.data(),lancamentoId:oldKey});
 await batch.commit();
 const antesCaixa=(await caixaRef.get()).data(),antesVenda=(await vendaRef.get()).data(),antesCliente=(await clienteRef.get()).data();
 await assert.rejects(()=>corrigir(payload,contexto),falhaCodigo("failed-precondition"));
 const repair=require("../functions/payment-ledger-repair").criarReparoLedgerPagamento({admin,db,functions:{https:{HttpsError}}});
 const master={auth:{uid:(await admin.auth().getUserByEmail("master.local.a@homologacao.integro.test")).uid}};
 await assert.rejects(()=>repair({acao:"CONFERIR_LEDGER",vendaId:v.vendaId},contexto),falhaCodigo("permission-denied"));
 const preview=await repair({acao:"CONFERIR_LEDGER",vendaId:v.vendaId},master);
 assert.equal(preview.valorAusenteCentavos,25200); assert.equal(preview.quantidade,9);
 const repairPayload={acao:"RECONSTRUIR_LEDGER",vendaId:v.vendaId,caixaId,conferenciaId:preview.conferenciaId,
   valorEsperadoCentavos:25200,confirmarRecomposicao:true};
 await assert.rejects(()=>repair({...repairPayload,valorEsperadoCentavos:25199},master),falhaCodigo("failed-precondition"));
 assert.equal((await ledger()).docs.filter(d=>d.data().tipoLancamento==="PAGAMENTO").length,1);
 const rebuilt=await repair(repairPayload,master);
 assert.equal(rebuilt.valorAusenteCentavos,25200);
 entries=(await ledger()).docs.filter(d=>d.data().tipoLancamento==="PAGAMENTO");
 assert.equal(entries.length,10);assert.equal(entries.reduce((sum,d)=>sum+d.data().valorCentavos,0),28000);
 assert.equal((await db.collection("lancamentos_financeiros").doc(oldKey).get()).data().origemId,ids.at(-1));
 assert.deepEqual((await caixaRef.get()).data(),antesCaixa);
 assert.deepEqual((await vendaRef.get()).data(),antesVenda);
 assert.deepEqual((await clienteRef.get()).data(),antesCliente);
 assert.equal((await pagamentos()).size,10);
 assert.equal((await repair(repairPayload,master)).modo,"IDEMPOTENTE");
 assert.equal((await corrigir(payload,contexto)).deltaCentavos,0,"retry preserva também o lançamento legado exato");
 assert.equal((await ledger()).docs.filter(d=>d.data().tipoLancamento==="PAGAMENTO").length,10);
 const snapshot=await require("../functions/box-lifecycle").criarCicloCaixa({admin,db,functions:{https:{HttpsError}}}).conferir({caixaId},contexto);
 assert.equal(snapshot.caixaFinalEsperadoCentavos,138000);
 assert.equal(snapshot.totalPagamentosCentavos,28000);
 assert.deepEqual(snapshot.inconsistencias,[]);
});
