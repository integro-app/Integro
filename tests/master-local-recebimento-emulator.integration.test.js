"use strict";
const {test}=require("node:test"), assert=require("node:assert/strict"),{randomUUID}=require("node:crypto");
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
const admin=require("../functions/node_modules/firebase-admin");
admin.initializeApp({projectId:"integro-novo"});
const db=admin.firestore(), dia="2026-12-21";
const functions={https:{HttpsError:class extends Error{constructor(code,msg){super(msg);this.code=code;}}}};
const receber=require("../functions/master-local-operational-receipts").criarRecebimentoMasterLocal({db,admin,functions,diaAtual:()=>dia});
const fila=require("../functions/v27-credit-recovery").criarRecuperacaoCredito({db,admin,functions,diaAtual:()=>dia}).executar;
const core=require("../functions/financial-core");
const r=(col,id)=>db.collection(col).doc(id);
const actor=uid=>({auth:{uid}});
const erro=code=>e=>e.code===code;
async function f(id){
 const tenant=id+"-org", ml=id+"-ml", seller=id+"-vend", wrong=id+"-outro", clienteId=id+"-cli", vendaId=id+"-venda", caixaId=id+"-cx";
 const left=id+"-p1",right=id+"-p2";
 const who={acessoLiberado:true,ativo:true,status:"ATIVO"};
 const base={clientePlataformaId:tenant}, ownership={...base,vendedorId:seller,vendedorAuthUid:seller};
 const cliente=r("clientes_operacionais",clienteId), venda=r("vendas",vendaId), caixa=r("caixas",caixaId),
   p1=r("parcelas",left),p2=r("parcelas",right);
 await Promise.all([
  r("usuarios",ml).set({...who,...base,authUid:ml,tipoUsuario:"master_local",nome:"Operador teste"}),
  r("usuarios",seller).set({...who,...base,authUid:seller,cargoChave:"vendedor",nome:"Vendedor teste"}),
  r("usuarios",wrong).set({...who,clientePlataformaId:"outra-empresa",authUid:wrong,tipoUsuario:"master_local"}),
  cliente.set({...ownership,nome:"Cliente teste",saldoDevedorCentavos:56000,vendaAtivaId:vendaId,ativo:true}),
  venda.set({...ownership,clienteId,clienteOperacionalId:clienteId,saldoDevedorCentavos:56000,totalPagoCentavos:0,caixaId:id+"-anterior",ativo:true,statusVenda:"ATIVA"}),
  caixa.set({...ownership,status:"ABERTO",dataOperacional:dia,saldoInicialCentavos:40000,saldoAtualCentavos:40000,carteiraFinalCentavos:56000}),
  r("caixas",id+"-anterior").set({...ownership,status:"FECHADO",dataOperacional:"2026-12-20",saldoAtualCentavos:20000}),
  p1.set({...ownership,clienteId,vendaId,statusParcela:"VENCIDA",numeroParcela:1,valorCentavos:20000,valorPagoCentavos:0,vencimento:"2026-12-18"}),
  p2.set({...ownership,clienteId,vendaId,statusParcela:"PENDENTE",numeroParcela:2,valorCentavos:36000,valorPagoCentavos:0,vencimento:"2026-12-24"}),
 ]);
 const input={clienteId,vendaId};
 const payload=opts=>({...input,acao:"RECEBER",modo:"PARCELA",parcelaId:right,caixaEsperadoId:caixaId,saldoEsperadoCentavos:56000,operacaoId:randomUUID(),...opts});
 return {tenant,ml,seller,wrong,input,payload,cliente,venda,caixa,caixaId,p1,p2,left,right};
}
test.after(()=>admin.app().delete());
test("parcela selecionada, valor incremental e quitação creditam apenas o caixa do vendedor",async()=>{
 const a=await f("ml-rec-ciclo");
 const preview=await receber({...a.input,acao:"CONSULTAR"},actor(a.ml));
 assert.deepEqual(preview.parcelas.map(p=>p.restante),[20000,36000]);
 assert.equal(preview.caixaId,a.caixaId);
 const operation=a.payload({});
 const receipt=await Promise.all([receber(operation,actor(a.ml)),receber(operation,actor(a.ml))]);
 assert.deepEqual(receipt.map(r=>r.repetido).sort(),[false,true]);
 assert.equal((await a.p1.get()).get("valorPagoCentavos"),0);
 assert.equal((await a.p2.get()).get("valorPagoCentavos"),36000);
 assert.equal((await a.caixa.get()).get("saldoAtualCentavos"),76000);
 const partial=a.payload({modo:"VALOR",parcelaId:"",valorCentavos:3000,saldoEsperadoCentavos:20000});
 await receber(partial,actor(a.ml));
 assert.equal((await a.p1.get()).get("valorPagoCentavos"),3000);
 assert.equal((await a.cliente.get()).get("saldoDevedorCentavos"),17000);
 assert.equal((await a.caixa.get()).get("saldoAtualCentavos"),79000);
 await receber(a.payload({modo:"TOTAL",parcelaId:"",saldoEsperadoCentavos:17000}),actor(a.ml));
 assert.equal((await a.venda.get()).get("statusVenda"),"QUITADO");
 assert.equal((await a.cliente.get()).get("saldoDevedorCentavos"),0);
 assert.equal((await a.caixa.get()).get("saldoAtualCentavos"),96000);
 assert.equal((await a.caixa.get()).get("carteiraFinalCentavos"),0);
 const sales=await db.collection("pagamentos").where("vendaId","==",a.input.vendaId).get();
 assert.deepEqual(sales.docs.map(d=>d.get("valorCentavos")).sort((x,y)=>x-y),[20000,36000]);
 for(const p of sales.docs){
   assert.equal(p.get("vendedorAuthUid"),a.seller);
   assert.equal(p.get("caixaId"),a.caixaId);
   assert.equal(p.get("ultimaBaixaPorAuthUid"),a.ml);
   const ledger=await r("lancamentos_financeiros",core.lancamentoPagamentoId(p.id)).get();
   assert.equal(ledger.get("valorCentavos"),p.get("valorCentavos"));
   assert.equal(ledger.get("natureza"),"CREDITO");
 }
 assert.equal((await db.collection("recuperacao_credito").where("vendaId","==",a.input.vendaId).get()).size,0);
 assert.equal((await db.collection("logs").where("usuarioAuthUid","==",a.ml).get()).size,3);
 const {calcularConferencia}=require("../functions/box-reconciliation");
 const row=doc=>({id:doc.id,...doc.data()});
 const entries=await db.collection("lancamentos_financeiros").where("caixaId","==",a.caixaId).get();
 const closed=calcularConferencia({box:row(await a.caixa.get()),sales:[row(await a.venda.get())],
   clients:[row(await a.cliente.get())],installments:[row(await a.p1.get()),row(await a.p2.get())],
   payments:sales.docs.map(row),ledger:entries.docs.map(row),requests:[],visits:[],ownerUid:a.seller,
   fail:(_code,msg)=>{throw Error(msg);}});
 assert.deepEqual(closed.inconsistencias,[]);
 assert.equal(closed.caixaFinalEsperadoCentavos,96000);
 assert.equal(closed.carteiraFinalCentavos,0);

 await assert.rejects(fila({...a.input,acao:"ENCAMINHAR",motivo:"Cliente de teste",saldoEsperadoCentavos:56000},actor(a.ml)),erro("failed-precondition"));
});
test("bloqueia acesso externo, caixa arbitrário, saldo desatualizado e caixa fechado; inadimplência não lança dinheiro",async()=>{
 const a=await f("ml-rec-guard");
 await assert.rejects(receber(a.payload({}),actor(a.seller)),erro("permission-denied"));
 await assert.rejects(receber(a.payload({}),actor(a.wrong)),erro("not-found"));
 await assert.rejects(receber(a.payload({caixaId:"outro"}),actor(a.ml)),erro("invalid-argument"));
 await assert.rejects(receber(a.payload({caixaEsperadoId:"outro"}),actor(a.ml)),erro("failed-precondition"));
 await assert.rejects(receber(a.payload({saldoEsperadoCentavos:55999}),actor(a.ml)),erro("failed-precondition"));
 await assert.rejects(receber(a.payload({modo:"VALOR",parcelaId:"",valorCentavos:56001}),actor(a.ml)),erro("failed-precondition"));
 await a.caixa.update({status:"FECHADO"});
 assert.equal((await receber({...a.input,acao:"CONSULTAR"},actor(a.ml))).caixaId,"");
 await assert.rejects(receber(a.payload({}),actor(a.ml)),erro("failed-precondition"));
 const before=(await a.caixa.get()).data();
 const request={clienteId:a.input.clienteId,vendaEsperadaId:a.input.vendaId,acao:"ENCAMINHAR",saldoEsperadoCentavos:56000,motivo:"Cliente não pagou"};
 const forwarded=await fila(request,actor(a.ml));
 assert.equal((await fila(request,actor(a.ml))).id,forwarded.id);
 assert.equal(forwarded.saldoDevedorCentavos,56000);
 assert.equal((await a.venda.get()).get("statusVenda"),"EM_RECUPERACAO");
 assert.deepEqual((await a.caixa.get()).data(),before);
 assert.equal((await db.collection("pagamentos").where("vendaId","==",a.input.vendaId).get()).size,0);
});

test("revisão: supervisor recebe parcela antiga no caixa atual, auditoria e saldo histórico intacto",async()=>{
 const a=await f("ml-rec-revisao");
 const old=r("caixas","ml-rec-revisao-anterior"),sup="sup-revisao",bad="sup-outro";
 await Promise.all([
  old.update({revisaoAtiva:true,ultimaRevisaoId:"auditoria-inicio",equipeId:"equipe-x"}),
  a.caixa.update({equipeId:"equipe-x"}),
  r("usuarios",a.seller).update({revisaoCaixaId:old.id,equipeId:"equipe-x"}),
  r("usuarios",sup).set({authUid:sup,clientePlataformaId:a.tenant,cargoChave:"supervisor",status:"ATIVO",acessoLiberado:true,ativo:true,equipeId:"equipe-x"}),
  r("usuarios",bad).set({authUid:bad,clientePlataformaId:a.tenant,cargoChave:"supervisor",status:"ATIVO",acessoLiberado:true,ativo:true,equipeId:"equipe-y"})
 ]);
 const before=(await old.get()).data();
 const preview=await receber({...a.input,acao:"CONSULTAR",revisaoCaixaOrigemId:old.id},actor(sup));
 assert.equal(preview.caixaId,a.caixaId);
 assert.equal(preview.revisao.dataOrigem,"2026-12-20");
 const request=a.payload({parcelaId:a.left,revisaoCaixaOrigemId:old.id,observacao:"Pagamento confirmado em extrato da jornada anterior"});
 await assert.rejects(receber(request,actor(bad)),erro("permission-denied"));
 await assert.rejects(receber({...request,observacao:""},actor(sup)),erro("invalid-argument"));
 await assert.rejects(receber({...request,revisaoCaixaOrigemId:a.caixaId},actor(sup)),erro("failed-precondition"));
 await assert.rejects(receber({...request,revisaoCaixaOrigemId:""},actor(sup)),erro("permission-denied"));
 const result=await Promise.all([receber(request,actor(sup)),receber(request,actor(sup))]);
 assert.deepEqual(result.map(v=>v.repetido).sort(),[false,true]);
 assert.equal((await a.caixa.get()).get("saldoAtualCentavos"),60000);
 assert.equal((await a.cliente.get()).get("saldoDevedorCentavos"),36000);
 assert.deepEqual((await old.get()).data(),before);
 const log=await db.collection("logs").where("usuarioAuthUid","==",sup).get();
 assert.equal(log.size,1);
 assert.equal(log.docs[0].get("tipoAcao"),"PAGAMENTO_REVISAO_REGISTRADO");
 assert.equal(log.docs[0].get("revisao.caixaOrigemId"),old.id);
 assert.equal(log.docs[0].get("revisao.dataOrigem"),"2026-12-20");
 assert.equal(log.docs[0].get("caixaId"),a.caixaId);
 assert.equal(log.docs[0].get("valorCentavos"),20000);
});
