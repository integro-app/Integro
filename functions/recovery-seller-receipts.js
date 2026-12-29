"use strict";

// Repasse de dinheiro já recebido: ingresso no caixa operacional do vendedor
// de origem, NÃO é pagamento da venda antiga nem reatribuição da carteira.
const { texto, normalizarStatus } = require("./financial-core");
const { createHash } = require("node:crypto");
const DESTINO = "REPASSE_VENDEDOR";
const validId = val => typeof val==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(val);
const cents = x => Number.isSafeInteger(x)&&x>=0;
const owner = d => texto(d?.vendedorAuthUid||d?.vendedorUid);
const day = d => texto(d?.dataOperacional||d?.dataCaixa).slice(0,10);
const same = (d,tenant) => !!d&&texto(d.clientePlataformaId)===tenant&&(!texto(d.tenantId)||texto(d.tenantId)===tenant);
const open = d => !!d&&d.ativo!==false&&d.excluido!==true&&["ABERTO","REABERTO"].includes(normalizarStatus(d.status));
function balanceOf(d){
  if(d.saldoAtualCentavos!==undefined&&d.saldoAtualCentavos!==null)
    return Number.isSafeInteger(d.saldoAtualCentavos)?d.saldoAtualCentavos:null;
  for(const key of ["saldoAtual","valorAtual","caixaAtual","saldo"]){
    const raw=d[key];if(raw===undefined||raw===null||raw==="")continue;
    const n=Number(raw), value=Math.round(n*100);
    return Number.isSafeInteger(value)&&Math.abs(n-value/100)<1e-8?value:null;
  }
  return null;
}
const stableMovement=(tenant,caseId,id)=>"rc_repasse_"+createHash("sha256").update(JSON.stringify([tenant,caseId,id])).digest("hex");

async function prepararRepasseVendedor({db,tx,ref,item,actor,id,value,today,reverse,previous,motivo,now,fail,vendedorDestinoAuthUid="",saldosReservados}){
  const seller=texto(reverse?(previous.vendedorDestinoAuthUid||item.vendedorOrigemAuthUid):(vendedorDestinoAuthUid||item.vendedorOrigemAuthUid));
  // O destino é derivado do caso, nunca escolhido pelo navegador.
  if(!validId(seller))fail("failed-precondition","O vendedor de origem não está identificado; confira o cadastro.");
  let boxRef, box;
  const ledgerId=stableMovement(actor.tenant,ref.id,id), ledgerRef=db.collection("lancamentos_financeiros").doc(ledgerId);
  const estornoId=ledgerId+"_estorno", estornoRef=db.collection("lancamentos_financeiros").doc(estornoId);
  if(reverse){
    // Estorno somente no caixa original. Fechado = bloqueia, nunca redireciona
    // a saída para a equipe atual ou reescreve um fechamento histórico.
    if(!validId(previous.caixaId)||previous.movimentoId!==ledgerId)
      fail("failed-precondition","O caixa original do repasse não confere.");
    boxRef=db.collection("caixas").doc(previous.caixaId);
    box=(await tx.get(boxRef)).data();
    if(!same(box,actor.tenant)||owner(box)!==seller||!open(box))
      fail("failed-precondition","Reabra o caixa original para estornar este repasse; nenhum saldo foi alterado.");
    const [original,rev]=(await Promise.all([tx.get(ledgerRef),tx.get(estornoRef)]));
    const l=original.data();
    if(rev.exists||!same(l,actor.tenant)||l.caixaId!==boxRef.id||l.vendedorAuthUid!==seller||
       l.tipoLancamento!=="INGRESSO"||l.natureza!=="CREDITO"||l.origem!=="RECUPERACAO_CREDITO"||
       l.casoRecuperacaoId!==ref.id||l.recebimentoRecuperacaoId!==id||
       l.valorCentavos!==value||l.statusLancamento!=="CONFIRMADO"||l.estornoId)
      fail("failed-precondition","Lançamento original inconsistente; confira o extrato antes do estorno.");
  }else{
    const perfil=(await tx.get(db.collection("usuarios").doc(seller))).data();
    const role=[perfil?.tipoUsuario,perfil?.cargoChave,perfil?.perfil,perfil?.cargo].map(normalizarStatus)
      .find(r=>["VENDEDOR","MASTER_GLOBAL","USUARIO_INTEGRO","MASTER_LOCAL","GERENTE","SUPERVISOR","FINANCEIRO","ADMINISTRATIVO","AUDITOR","CAPTADOR"].includes(r));
    if(!same(perfil,actor.tenant)||perfil.authUid!==seller||role!=="VENDEDOR"||
       perfil.ativo===false||perfil.excluido===true||perfil.empresaBloqueada===true||
       perfil.trocaSenhaObrigatoria===true||perfil.acessoLiberado!==true||
       ["INATIVO","BLOQUEADO","SUSPENSO"].includes(normalizarStatus(perfil.status)))
      fail("failed-precondition","O vendedor de origem não possui acesso ativo nesta empresa.");
    // Data operacional canônica. Se há caixa duplicado, não escolhe um arbitrariamente.
    const q=db.collection("caixas").where("clientePlataformaId","==",actor.tenant)
      .where("vendedorAuthUid","==",seller).where("dataOperacional","==",today).limit(5);
    const snap=await tx.get(q), candidates=snap.docs.filter(d=>open(d.data()));
    if(snap.size>=5||candidates.length!==1)
      fail("failed-precondition","O vendedor de origem precisa ter um único caixa aberto do dia para receber o repasse.");
    boxRef=candidates[0].ref;box=candidates[0].data();
    if(!same(box,actor.tenant)||owner(box)!==seller||day(box)!==today||
       (texto(perfil.equipeId)&&texto(perfil.equipeId)!==texto(box.equipeId)))
      fail("failed-precondition","O caixa aberto do vendedor não corresponde ao cadastro atual.");
    if((await tx.get(ledgerRef)).exists)
      fail("already-exists","O lançamento já existe sem o comprovante; confira o extrato.");
  }
  const reservado=saldosReservados?.get(boxRef.id);
  const current=reservado?.saldo??balanceOf(box), total=reservado?.ingressos??box.totalIngressosCentavos??0;
  const next=current===null?null:current+(reverse?-value:value), ingressos=total+(reverse?-value:value);
  if(!Number.isSafeInteger(current)||!Number.isSafeInteger(next)||!cents(total)||!cents(ingressos)||
     (reverse&&next<0)||!day(box))
    fail("failed-precondition","Saldo indisponível ou insuficiente no caixa do recebimento.");
  saldosReservados?.set(boxRef.id,{saldo:next,ingressos});
  const mov={clientePlataformaId:actor.tenant,clienteId:item.clienteId,clienteNome:texto(item.clienteNome),origemDescricao:"Acordo",caixaId:boxRef.id,vendedorId:texto(box.vendedorId||seller),
    vendedorAuthUid:seller,vendedorNome:texto(box.vendedorNome),equipeId:texto(box.equipeId),equipeNome:texto(box.equipeNome),
    tipoLancamento:reverse?"ESTORNO":"INGRESSO",natureza:reverse?"DEBITO":"CREDITO",
    origem:"RECUPERACAO_CREDITO",origemId:ledgerId,operacaoId:ledgerId,casoRecuperacaoId:ref.id,
    recebimentoRecuperacaoId:id,valorCentavos:value,valor:value/100,dataOperacional:day(box),
    criadoPorId:actor.uid,criadoPorCargo:"MASTER_LOCAL",criadoEm:now,atualizadoEm:now,
    statusLancamento:"CONFIRMADO",descricao:reverse?"Estorno de acordo – "+texto(item.clienteNome):"Acordo – "+texto(item.clienteNome),versao:1};
  return {caixaId:boxRef.id,vendedorDestinoAuthUid:seller,movimentoId:ledgerId,estornoMovimentoId:reverse?estornoId:null,apply(){
    const patch={saldoAtualCentavos:next,saldoAtual:next/100,valorAtual:next/100,caixaAtual:next/100,
      caixaNegativo:next<0,totalIngressosCentavos:ingressos,atualizadoEm:now};
    if(Object.hasOwn(box,"saldo"))patch.saldo=next/100;
    tx.update(boxRef,patch);
    if(reverse){
      tx.update(ledgerRef,{statusLancamento:"ESTORNADO",estornado:true,estornoId,estornadoEm:now,
        estornadoPorAuthUid:actor.uid,motivoEstorno:motivo,atualizadoEm:now});
      tx.create(estornoRef,{...mov,lancamentoId:estornoId,origemId:estornoId,operacaoId:estornoId,
        reversaoDeId:ledgerId,motivoEstorno:motivo});
    }else tx.create(ledgerRef,{...mov,lancamentoId:ledgerId,categoriaTipo:"INGRESSO",categoriaNome:"Acordo"});
    tx.create(db.collection("logs").doc(),{tipoAcao:reverse?"RECUPERACAO_REPASSE_ESTORNADO":"RECUPERACAO_REPASSE_RECEBIDO",
      clientePlataformaId:actor.tenant,caixaId:boxRef.id,casoRecuperacaoId:ref.id,recebimentoId:id,
      lancamentoId:reverse?estornoId:ledgerId,usuarioAuthUid:actor.uid,valorCentavos:value,
      saldoAntesCentavos:current,saldoDepoisCentavos:next,criadoEm:now});
  }};
}
module.exports={prepararRepasseVendedor,DESTINO};
