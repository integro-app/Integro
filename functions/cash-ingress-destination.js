"use strict";
const crypto=require("node:crypto");
const core=require("./financial-core");
const txt=core.texto,up=core.normalizarStatus;
const closed=new Set(["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA","EXCLUIDO","EXCLUIDA"]);
function calcularLedger(box, entries, fail){
 const safe=(n,m)=>{if(!Number.isSafeInteger(n))fail("failed-precondition",m);return n;};
 const initial=safe(box.saldoInicialCentavos,"Saldo inicial sem precisão em centavos.");
 const byId=new Map(entries.map(l=>[l.id,l]));
 let saldo=initial,ingressos=0;
 for(const l of entries){
  if(l.excluido===true||l.cancelado===true||l.estornado===true||closed.has(up(l.statusLancamento)))continue;
  if(up(l.statusLancamento)!=="CONFIRMADO")fail("failed-precondition","Extrato contém lançamento não confirmado.");
  const tipo=up(l.tipoLancamento),natureza=up(l.natureza);
  const v=safe(l.valorCentavos,"Lançamento sem precisão em centavos.");
  if(v<0||!["CREDITO","DEBITO"].includes(natureza))fail("failed-precondition","Lançamento inválido.");
  if(tipo==="DIVERGENCIA_ACEITA")continue;
  if(tipo==="ESTORNO"){
   const orig=byId.get(txt(l.reversaoDeId));
   if(!orig||orig.estornoId!==l.id||orig.valorCentavos!==v||up(orig.natureza)===natureza)fail("failed-precondition","Estorno sem vínculo íntegro.");
   if(up(orig.statusLancamento)==="ESTORNADO")continue;
  }
  saldo=safe(saldo+(natureza==="CREDITO"?v:-v),"Saldo fora do limite.");
  if(tipo==="INGRESSO")ingressos=safe(ingressos+v,"Ingressos fora do limite.");
 }
 if(safe(box.saldoAtualCentavos,"Saldo atual inválido.")!==saldo||safe(box.totalIngressosCentavos??0,"Ingressos inválidos.")!==ingressos)
  fail("failed-precondition","Saldo ou ingressos não reconciliados com o extrato. Revise antes de corrigir.");
 for(const campo of ["saldoAtual","valorAtual","caixaAtual","saldo"])if(box[campo]!==undefined&&Math.round(Number(box[campo])*100)!==saldo)
  fail("failed-precondition","Campos de saldo divergentes.");
 return {saldo,ingressos};
}
async function corrigirDestinoIngresso({db,tx,uid,u,perfil,tenant,input,fail,id,ts,same}){
 if(perfil!=="MASTER_LOCAL"||up(u.tipoUsuario)!=="MASTER_LOCAL")fail("permission-denied","Somente o Master Local pode corrigir destino de ingresso.");
 const originalId=id(input.lancamentoOriginalId,"Lançamento original"),destId=id(input.caixaDestinoId,"Caixa de destino");
 const motivo=txt(input.motivo);const valorConfirmado=input.valorCentavos;
 if(motivo.length<5||motivo.length>500||!Number.isSafeInteger(valorConfirmado)||valorConfirmado<=0)
  fail("invalid-argument","Confirme o valor e informe o motivo da correção.");
 const lr=db.collection("lancamentos_financeiros"),cr=db.collection("caixas"),ur=db.collection("usuarios");
 const origRef=lr.doc(originalId),originalSnap=await tx.get(origRef),original=originalSnap.exists?originalSnap.data():null;
 if(!same(original))fail("permission-denied","Lançamento original não pertence à empresa.");
 if(up(original.tipoLancamento)!=="INGRESSO"||up(original.natureza)!=="CREDITO"||original.valorCentavos!==valorConfirmado||
  original.metadados?.solicitacaoId||original.solicitacaoId||original.excluido===true||original.cancelado===true||
  original.criadoPorCargo!=="MASTER_LOCAL"||up(original.origem)!=="INGRESSO")
  fail("failed-precondition","Somente ingresso administrativo direto de Master Local pode ser corrigido.");
 const srcId=id(original.caixaId,"Caixa de origem");
 if(srcId===destId)fail("invalid-argument","Selecione outro caixa.");
 const hash=crypto.createHash("sha256").update(tenant+":"+originalId).digest("hex").slice(0,32),
  auditId="correcao_destino_ingresso_"+hash,reversalId="lf_estorno_"+hash,newId="lf_ingresso_corrigido_"+hash;
 const auditRef=db.collection("regularizacoes_caixa").doc(auditId),auditSnap=await tx.get(auditRef);
 if(auditSnap.exists){
  const a=auditSnap.data();
  if(!same(a)||a.originalId!==originalId||a.caixaOrigem!==srcId||a.caixaDestino!==destId||a.valorCentavos!==valorConfirmado||up(original.statusLancamento)!=="ESTORNADO"||original.estornoId!==reversalId||original.lancamentoCorrigidoId!==newId)
   fail("already-exists","Ingresso já corrigido com dados diferentes.");
  const [rev,novo]=await Promise.all([tx.get(lr.doc(reversalId)),tx.get(lr.doc(newId))]);
  if(!rev.exists||!novo.exists||!same(rev.data())||!same(novo.data())||rev.data().reversaoDeId!==originalId||novo.data().caixaId!==destId||novo.data().valorCentavos!==valorConfirmado)
   fail("failed-precondition","Trilha de correção incompleta. Consulte a auditoria.");
  return {ok:true,modo:"IDEMPOTENTE",correcaoId:auditId,lancamentoId:newId,origemSaldoCentavos:a.origemDepoisCentavos,destinoSaldoCentavos:a.destinoDepoisCentavos};
 }
 if(up(original.statusLancamento)!=="CONFIRMADO"||original.estornoId||original.estornado||original.correcaoDestinoId)
  fail("failed-precondition","Ingresso já estornado ou alterado.");
 const srcRef=cr.doc(srcId),dstRef=cr.doc(destId);
 const [srcDoc,dstDoc]=await Promise.all([tx.get(srcRef),tx.get(dstRef)]);
 const src=srcDoc.exists?srcDoc.data():null,dst=dstDoc.exists?dstDoc.data():null;
 const open=b=>same(b)&&b.ativo!==false&&b.excluido!==true&&["ABERTO","REABERTO"].includes(up(b.status));
 if(!open(src)||!open(dst))fail("failed-precondition","Os dois caixas precisam estar abertos e na mesma empresa.");
 const dia=b=>txt(b.dataOperacional||b.dataCaixa);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dia(src))||dia(src)!==dia(dst)||dia(src)!==txt(original.dataOperacional))
  fail("failed-precondition","Caixas de datas operacionais diferentes.");
 const suid=id(src.vendedorAuthUid,"Vendedor de origem"),duid=id(dst.vendedorAuthUid,"Vendedor de destino");
 if(suid===duid||suid!==original.vendedorAuthUid||txt(src.vendedorId)!==txt(original.vendedorId)||txt(src.equipeId)!==txt(original.equipeId))
  fail("failed-precondition","Vínculo do ingresso com o caixa de origem não confere.");
 const [sourceUser,destUser,srcLedger,dstLedger]=await Promise.all([
  tx.get(ur.doc(suid)),tx.get(ur.doc(duid)),
  tx.get(lr.where("caixaId","==",srcId).limit(501)),tx.get(lr.where("caixaId","==",destId).limit(501))
 ]);
 const validUser=(snap,box,owner)=>{const d=snap.exists?snap.data():null;return same(d)&&d.authUid===owner&&txt(d.equipeId)===txt(box.equipeId)&&d.acessoLiberado===true&&d.ativo!==false&&d.excluido!==true&&!["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(d.status))&&[d.tipoUsuario,d.cargoChave,d.perfil,d.cargo].map(up).includes("VENDEDOR");};
 if(!validUser(sourceUser,src,suid)||!validUser(destUser,dst,duid))fail("failed-precondition","Vínculo operacional dos vendedores não confere.");
 const readLedger=(snap,boxId)=>{if(snap.size>=501)fail("failed-precondition","Extrato excede limite seguro para correção.");return snap.docs.map(d=>{const v=d.data();if(!same(v)||v.caixaId!==boxId)fail("permission-denied","Extrato de caixa divergente.");return {...v,id:d.id};});};
 const sl=readLedger(srcLedger,srcId),dl=readLedger(dstLedger,destId);
 if(!sl.some(l=>l.id===originalId)||sl.some(l=>l.reversaoDeId===originalId)||dl.some(l=>l.metadados?.lancamentoOriginalId===originalId))
  fail("failed-precondition","Origem ausente ou já vinculada a correção.");
 const a=calcularLedger(src,sl,fail),b=calcularLedger(dst,dl,fail),v=valorConfirmado;
 if(a.saldo!==input.saldoOrigemEsperadoCentavos||b.saldo!==input.saldoDestinoEsperadoCentavos)
  fail("failed-precondition","Os saldos mudaram. Atualize a tela e confirme novamente.");
 const na=a.saldo-v,nb=b.saldo+v;
 if(![na,nb,a.ingressos-v,b.ingressos+v].every(Number.isSafeInteger)||na<0||a.ingressos<v)
  fail("failed-precondition","Saldo ou ingressos insuficientes para corrigir a operação.");
 const nome=txt(u.nome||u.nomeCompleto||u.email);
 const actor={criadoPorId:uid,criadoPorNome:nome,criadoPorCargo:perfil};
 const common={...actor,clientePlataformaId:tenant,valorCentavos:v,valor:v/100,dataOperacional:dia(src),statusLancamento:"CONFIRMADO",observacao:motivo,operacaoId:auditId,versao:1,criadoEm:ts()};
 const tag=(box,owner,usr)=>({vendedorAuthUid:owner,vendedorId:txt(box.vendedorId)||owner,vendedorNome:txt(usr.data().nome||usr.data().nomeCompleto),equipeId:txt(box.equipeId),equipeNome:txt(box.equipeNome)});
 const rev={...common,...tag(src,suid,sourceUser),caixaId:srcId,lancamentoId:reversalId,tipoLancamento:"ESTORNO",natureza:"DEBITO",origem:"ESTORNO",origemId:originalId,reversaoDeId:originalId,descricao:"Estorno por correção do destino",metadados:{lancamentoOriginalId:originalId,correcaoDestinoId:auditId,tipoOriginal:"INGRESSO"}};
 const corrected={...common,...tag(dst,duid,destUser),caixaId:destId,lancamentoId:newId,tipoLancamento:"INGRESSO",natureza:"CREDITO",origem:"INGRESSO",origemId:auditId,categoriaId:txt(original.categoriaId),categoriaNome:txt(original.categoriaNome),categoriaTipo:"INGRESSO",descricao:"Ingresso corrigido (sem novo aporte)",metadados:{lancamentoOriginalId:originalId,correcaoDestinoId:auditId,caixaOrigem:srcId}};
 const patch=(box,saldo,ingressos)=>({...(Object.hasOwn(box,"saldo")?{saldo:saldo/100}:{}),saldoAtualCentavos:saldo,saldoAtual:saldo/100,valorAtual:saldo/100,caixaAtual:saldo/100,caixaNegativo:saldo<0,totalIngressosCentavos:ingressos,atualizadoEm:ts()});
 const audit={clientePlataformaId:tenant,tipoAcao:"CORRECAO_DESTINO_INGRESSO",correcaoId:auditId,originalId,estornoId:reversalId,lancamentoCorrigidoId:newId,caixaOrigem:srcId,caixaDestino:destId,valorCentavos:v,dataOperacional:dia(src),origemAntesCentavos:a.saldo,origemDepoisCentavos:na,destinoAntesCentavos:b.saldo,destinoDepoisCentavos:nb,usuarioAuthUid:uid,usuarioNome:nome,motivo,criadoEm:ts()};
 tx.update(srcRef,patch(src,na,a.ingressos-v));tx.update(dstRef,patch(dst,nb,b.ingressos+v));
 tx.update(origRef,{statusLancamento:"ESTORNADO",estornoId:reversalId,correcaoDestinoId:auditId,lancamentoCorrigidoId:newId,estornadoPorId:uid,estornadoPorNome:nome,motivoEstorno:motivo,estornadoEm:ts(),atualizadoEm:ts()});
 tx.create(lr.doc(reversalId),rev);tx.create(lr.doc(newId),corrected);tx.create(auditRef,audit);tx.create(db.collection("logs").doc(auditId),audit);
 return {ok:true,modo:"CRIACAO",correcaoId:auditId,lancamentoId:newId,origemSaldoCentavos:na,destinoSaldoCentavos:nb};
}
module.exports={corrigirDestinoIngresso,calcularLedger};
