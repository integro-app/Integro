"use strict";

const { texto } = require("./financial-core");
const { createHash } = require("node:crypto");

const DESTINO = "CAIXA_RECUPERACAO";
const {prepararRepasseVendedor,DESTINO:REPASSE_VENDEDOR}=require("./recovery-seller-receipts");
const habilitados=[DESTINO,REPASSE_VENDEDOR];
const validId = val => typeof val==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(val);
const accountKey = (tenant,destino) => createHash("sha256").update(JSON.stringify([tenant,destino])).digest("hex");
const tenantOf = data => texto(data?.clientePlataformaId);
const receiptSummary = (ref,d) => ({
  id:ref.id,parcela:d.parcela,valorCentavos:d.valorCentavos,dia:d.dia,destino:d.destino,meio:d.meio,
  estornado:d.estornado===true,motivoEstorno:d.motivoEstorno||""
});

function criarRecebimentosRecuperacao({db,fail,timestamp,diaAtual}) {
  const configRef=tenant=>db.collection("configuracoes_empresas").doc(tenant);
  const wallet=tenant=>db.collection("recuperacao_caixas").doc(accountKey(tenant,DESTINO));
  const validCents=value=>Number.isSafeInteger(value)&&value>=0;
  async function destino(tx,tenant){
    const config=(await tx.get(configRef(tenant))).data();
    const dest=config?.destinosRecebimento?.recuperacao;
    return tenantOf(config)===tenant&&habilitados.includes(dest)?dest:"NAO_DEFINIDO";
  }
  async function details(tx,ref,tenant,cursor){
    const dest=await destino(tx,tenant);
    const records=ref.collection("recebimentos");
    // O snapshot inclui o ID como desempate mesmo com vários recibos no mesmo instante.
    let query=records.orderBy("criadoEm","desc");
    if(cursor!==undefined && cursor!==null){
      if(!validId(cursor))fail("invalid-argument","Página de recebimentos inválida.");
      const after=await tx.get(records.doc(cursor));
      if(!after.exists||tenantOf(after.data())!==tenant||after.data().casoId!==ref.id||!after.data().criadoEm)
        fail("not-found","Página de recebimentos não encontrada.");
      query=query.startAfter(after);
    }
    const snaps=await tx.get(query.limit(41));
    if(snaps.docs.some(s=>tenantOf(s.data())!==tenant||s.data().casoId!==ref.id))
      fail("failed-precondition","O histórico de recebimentos contém registros inconsistentes.");
    const page=snaps.docs.slice(0,40);
    return {destinoRecebimento:dest,recebimentos:page.map(s=>receiptSummary(s.ref,s.data())),
      recebimentosCursor:snaps.docs.length>40?page[page.length-1].id:null};
  }
  async function accountBalances(tenant){
    const data=(await wallet(tenant).get()).data();
    if(data && (tenantOf(data)!==tenant||data.destino!==DESTINO||!validCents(data.saldoCentavos)))
      fail("failed-precondition","Saldo de recuperação inconsistente.");
    return {[DESTINO]:data?.saldoCentavos??0};
  }
  async function executar({tx,ref,item,actor,data,publicCase}){
    const reverse=data.acao==="ESTORNAR_RECEBIMENTO", today=diaAtual(), plan=item.parcelasAcordo;
    const id=reverse?data.recebimentoId:data.operacaoId;
    if(!validId(id))fail("invalid-argument","Identificador de recebimento inválido.");
    const rec=ref.collection("recebimentos").doc(id), snap=await tx.get(rec), previous=snap.data();
    if(snap.exists&&tenantOf(previous)!==actor.tenant)fail("not-found","Recebimento não encontrado.");
    const motivo=typeof data.motivo==="string"?data.motivo.trim():"";
    if(reverse){
      if(motivo.length<3||motivo.length>500)fail("invalid-argument","Informe o motivo do estorno.");
      if(!previous)fail("not-found","Recebimento não encontrado.");
      if(previous.estornado)return {caso:publicCase(ref.id,item),recebimento:receiptSummary(rec,previous)};
    }else{
      if(!["PIX","DINHEIRO","TRANSFERENCIA","OUTRO"].includes(data.meio)||!Number.isSafeInteger(data.parcela)||
         !Number.isSafeInteger(data.valorCentavos)||data.valorCentavos<=0||!habilitados.includes(data.destinoEsperado))
        fail("invalid-argument","Confira parcela, valor, forma de recebimento e destino.");
      if(previous){
        if(previous.parcela!==data.parcela||previous.valorCentavos!==data.valorCentavos||
           previous.meio!==data.meio||previous.destino!==data.destinoEsperado)fail("already-exists","Identificador usado para outra baixa.");
        return {caso:publicCase(ref.id,item),recebimento:receiptSummary(rec,previous)};
      }
    }
    if(!Array.isArray(plan)||!plan.length||!validCents(item.saldoOriginalCentavos)||!["ACORDO_FORMALIZADO","ACORDO_QUITADO"].includes(item.status))
      fail("failed-precondition","Este acordo não tem um cronograma de recebimento aprovado.");
    const position=plan.findIndex(p=>p.numero===(reverse?previous.parcela:data.parcela));
    const parcel=plan[position];
    const value=reverse?previous.valorCentavos:data.valorCentavos;
    if(!parcel||!validCents(value)||value<1||!validCents(parcel.pagoCentavos)||!validCents(parcel.valorCentavos)||
       parcel.pagoCentavos>parcel.valorCentavos||(reverse?value>parcel.pagoCentavos:value>parcel.valorCentavos-parcel.pagoCentavos))
      fail("failed-precondition","O valor não confere com o saldo da parcela. Atualize o acordo.");
    const dest=reverse?previous.destino:await destino(tx,actor.tenant);
    if(!habilitados.includes(dest)||(!reverse&&dest!==data.destinoEsperado))
      fail("failed-precondition","O destino do recebimento mudou ou não está disponível. Confira a configuração da empresa.");
    const now=timestamp();
    const movimentoId="recup_"+accountKey(ref.id,id+(reverse?":estorno":""));
    let cash;
    if(dest===REPASSE_VENDEDOR){
      cash=await prepararRepasseVendedor({db,tx,ref,item,actor,id,value,today,reverse,previous,motivo,now,fail});
    }else{
      const account=wallet(actor.tenant);
      if(reverse&&previous.caixaId!==account.id)
        fail("failed-precondition","Caixa original do recebimento não confere.");
      const current=(await tx.get(account)).data();
      if((reverse&&!current)||(current&&(tenantOf(current)!==actor.tenant||current.destino!==dest)))
        fail("failed-precondition","Caixa próprio da Recuperação indisponível.");
      const balance=current?.saldoCentavos??0;
      const nextBalance=balance+(reverse?-value:value);
      if(!validCents(balance)||!validCents(nextBalance))
        fail("failed-precondition","Saldo indisponível ou insuficiente no caixa do recebimento.");
      const movement={clientePlataformaId:actor.tenant,origem:"RECUPERACAO_CREDITO",origemId:id,casoId:ref.id,
        natureza:reverse?"DEBITO":"CREDITO",valorCentavos:value,valor:value/100,dataOperacional:today,
        criadoPorId:actor.uid,criadoPorCargo:"MASTER_LOCAL",criadoEm:now,atualizadoEm:now,statusLancamento:"CONFIRMADO",
        descricao:reverse?"Estorno de recebimento de Recuperação":"Recebimento de Recuperação de Crédito",versao:1};
      cash={caixaId:account.id,movimentoId,estornoMovimentoId:reverse?movimentoId:null,apply(){
        tx.set(account,{clientePlataformaId:actor.tenant,destino:dest,saldoCentavos:nextBalance,atualizadoEm:now},{merge:true});
        tx.create(account.collection("movimentos").doc(movimentoId),{...movement,...(reverse?{motivoEstorno:motivo}:{})});
      }};
    }
    const updated=plan.map((p,i)=>i===position?{...p,pagoCentavos:p.pagoCentavos+(reverse?-value:value)}:p);
    if(updated.some(p=>!validCents(p.pagoCentavos)||!validCents(p.valorCentavos)||p.pagoCentavos>p.valorCentavos))
      fail("failed-precondition","Cronograma inconsistente.");
    const paid=updated.reduce((sum,p)=>sum+p.pagoCentavos,0);
    const agreementTotal=updated.reduce((sum,p)=>sum+p.valorCentavos,0);
    if(!validCents(paid)||agreementTotal!==item.acordo.valorCentavos||agreementTotal>item.saldoOriginalCentavos)
      fail("failed-precondition","O saldo não concilia com o acordo.");
    const settled=agreementTotal===paid;
    const previousDue=item.lembreteAcordoDia;
    const nextDue=updated.find(p=>p.pagoCentavos<p.valorCentavos&&p.dia>=(previousDue||today))?.dia??null;
    const patch={parcelasAcordo:updated,saldoDevedorCentavos:settled?0:item.saldoOriginalCentavos-paid,
      saldoAcordoCentavos:agreementTotal-paid,recebidoCentavos:paid,
      status:settled?"ACORDO_QUITADO":"ACORDO_FORMALIZADO",lembreteAcordoDia:nextDue,atualizadoEm:now};
    cash.apply();
    const record=reverse?{...previous,estornado:true,motivoEstorno:motivo}:{
      clientePlataformaId:actor.tenant,casoId:ref.id,parcela:parcel.numero,valorCentavos:value,meio:data.meio,dia:today,destino:dest,
      caixaId:cash.caixaId,movimentoId:cash.movimentoId,criadoEm:now,criadoPorAuthUid:actor.uid,estornado:false};
    if(reverse)tx.update(rec,{estornado:true,motivoEstorno:motivo,estornadoEm:now,estornadoPorAuthUid:actor.uid,estornoMovimentoId:cash.estornoMovimentoId});
    else tx.create(rec,record);
    tx.update(ref,patch);
    return {caso:publicCase(ref.id,{...item,...patch}),recebimento:receiptSummary(rec,record)};
  }
  return { details, accountBalances, executar };
}
module.exports={criarRecebimentosRecuperacao};
