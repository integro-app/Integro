"use strict";

const core=require("./financial-core");
const txt=core.texto,norm=core.normalizarStatus;
const cancelled=r=>["CANCELADO","CANCELADA"].includes(norm(r?.status||r?.statusPagamento||r?.statusLancamento));
const amount=(r)=>core.centavosDe(r,"valorCentavos",["valorPago","valorRecebido","valor"]);

// Resolve a chave original por identidade exata. O registro truncado de
// outra parcela nunca é reutilizado nem substituído. Um lançamento legado
// legítimo continua válido, sem recriação ou crédito em duplicidade.
async function resolverLancamentoPagamento({transaction,db,pagamentoId,anterior,tenantId,caixaId,uid,fail,permitirAusencia=false}){
  let ids;
  try{ids=core.chavesLancamentoPagamento(pagamentoId);}
  catch(e){fail("failed-precondition",e.message);}
  const refs=ids.map(id=>db.collection("lancamentos_financeiros").doc(id));
  const snaps=await Promise.all(refs.map(ref=>transaction.get(ref)));
  if(snaps[0].exists&&txt(snaps[0].data()?.origemId)!==pagamentoId)
    fail("failed-precondition","Chave contábil em conflito. Nenhum saldo foi alterado.");
  const matches=snaps.map((snap,i)=>({snap,ref:refs[i]})).filter(({snap})=>snap.exists&&txt(snap.data()?.origemId)===pagamentoId);
  if(matches.length>1)fail("failed-precondition","Pagamento com lançamentos duplicados. Exige conciliação.");
  const match=matches[0];
  if(!match){
    if(anterior&&!permitirAusencia)fail("failed-precondition","Pagamento anterior sem lançamento correspondente. Exige conciliação; nenhum saldo foi alterado.");
    return {ref:refs[0],snap:snaps[0],id:ids[0],ausente:true};
  }
  if(!anterior)fail("failed-precondition","Lançamento de pagamento sem registro de origem. Exige conciliação.");
  const row=match.snap.data();
  const status=norm(anterior.status||anterior.statusPagamento), statusLedger=norm(row.statusLancamento);
  if(txt(row.clientePlataformaId)!==tenantId||txt(row.caixaId)!==caixaId||
     txt(row.vendedorAuthUid||row.vendedorUid)!==uid||
     norm(row.tipoLancamento)!=="PAGAMENTO"||norm(row.natureza)!=="CREDITO"||
     norm(row.origem)!=="PAGAMENTO"||amount(row)!==amount(anterior)||
     (cancelled(anterior)?statusLedger!=="CANCELADO"&&statusLedger!=="CANCELADA":
       status!=="CONFIRMADO"||statusLedger!=="CONFIRMADO"||row.cancelado===true||row.estornado===true))
    fail("failed-precondition","Pagamento e lançamento financeiro divergentes. Nenhum saldo foi alterado.");
  return {...match,id:match.ref.id,ausente:false};
}
module.exports={resolverLancamentoPagamento};
