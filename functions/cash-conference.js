"use strict";
const {createHash}=require("node:crypto");
const {exigirEmpresaOperacional}=require("./company-access");
const core=require("./financial-core");
const txt=core.texto,up=core.normalizarStatus;
const hash=v=>createHash("sha256").update(v).digest("hex");
const COLLECTION="conferencias_caixa";
const validDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;

async function conferenciaCaixa({admin,functions,db},input,context){
 const fail=(code,message)=>{throw new functions.https.HttpsError(code,message);};
 const uid=txt(context?.auth?.uid);
 if(!uid)fail("unauthenticated","Sessão não autenticada.");
 const id=(v)=>{const s=txt(v);if(!s||s.includes("/")||s.length>500)fail("invalid-argument","Identificador inválido.");return s;};
 const start=txt(input.inicio),end=txt(input.fim);
 if(!validDay(start)||!validDay(end)||start>end||end>core.hojeSP())fail("invalid-argument","Período de conferência inválido.");
 const action=input.acaoConferenciaCaixa;
 if(!["REGISTRAR","LISTAR"].includes(action))fail("invalid-argument","Ação inválida.");
 const identity=async reader=>{
  const snap=await reader.get(db.collection("usuarios").doc(uid)),u=snap.data();
  const role=[u?.cargoChave,u?.perfil,u?.tipoUsuario,u?.cargo].map(up).find(x=>["MASTER_LOCAL","GERENTE","SUPERVISOR"].includes(x));
  const tenant=txt(u?.clientePlataformaId);
  if(!snap.exists||!tenant||!role||u.authUid!==uid||u.acessoLiberado!==true||u.ativo===false||u.excluido===true||u.trocaSenhaObrigatoria===true||["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(u.status)))fail("permission-denied","Perfil sem acesso à conferência.");
  const custom=u.usarPermissoesPersonalizadas===true,m=custom?u.permissoesUsuario:u.permissoes;
  const allows=k=>m?.caixas?.[k]===true||(!custom&&m?.caixas?.[k]!==false);
  if(role!=="MASTER_LOCAL"&&(!allows("ver")||action==="REGISTRAR"&&!allows("fechar")))fail("permission-denied","Sem permissão para a conferência.");
  await exigirEmpresaOperacional({db:{collection:c=>({doc:k=>({get:()=>reader.get(db.collection(c).doc(k))})})},functions,usuario:u,tenantId:tenant});
  const teams=[...new Set([u.equipeId,...(Array.isArray(u.equipeIds)?u.equipeIds:[]),...(Array.isArray(u.equipesIds)?u.equipesIds:[])].map(txt).filter(Boolean))];
  return {u,role,tenant,teams,allowed:team=>role==="MASTER_LOCAL"||role==="GERENTE"&&!teams.length||teams.includes(txt(team))};
 };
 if(action==="LISTAR"){
  const actor=await identity({get:ref=>ref.get()});
  // Filtrar no servidor por empresa, período e equipes permitidas; nunca
  // ler o histórico inteiro só para recortar a seleção no navegador.
  const base=db.collection(COLLECTION).where("clientePlataformaId","==",actor.tenant).where("dataCaixa",">=",start).where("dataCaixa","<=",end);
  const scoped=actor.role==="SUPERVISOR"||actor.role==="GERENTE"&&actor.teams.length>0;
  const groups=scoped?actor.teams:[null],docs=[];
  for(const team of groups){
    const q=team?base.where("equipeId","==",team):base;
    const snap=await q.limit(1001-docs.length).get();
    docs.push(...snap.docs);
    if(docs.length>1000)fail("resource-exhausted","Histórico do período excede o limite seguro; selecione um período menor.");
  }
  const rows=docs.map(d=>({...d.data(),id:d.id})).filter(r=>r.clientePlataformaId===actor.tenant&&actor.allowed(r.equipeId)&&r.dataCaixa>=start&&r.dataCaixa<=end).sort((a,b)=>String(b.criadoEmTexto).localeCompare(String(a.criadoEmTexto))).map(r=>Array.isArray(r.equipesRevisadas)&&r.equipesRevisadas.some(e=>!actor.allowed(e))?{id:r.id,caixaId:r.caixaId,equipeId:r.equipeId,equipeNome:r.equipeNome,vendedorNome:r.vendedorNome,dataCaixa:r.dataCaixa,periodoInicio:r.periodoInicio,periodoFim:r.periodoFim,responsavelNome:r.responsavelNome,criadoEmTexto:r.criadoEmTexto,observacoes:"Revisão coletiva: observações restritas aos gestores autorizados de todas as equipes."}:r);
  return {ok:true,rows};
 }
 const ids=Array.isArray(input.caixasIds)?[...new Set(input.caixasIds.map(id))].sort():[];
 if(!ids.length||ids.length>100)fail("invalid-argument","Selecione de 1 a 100 caixas.");
 const notes={};
 for(const field of ["acertos","erros","ajustes","pontosAtencao","observacoes"]){
  if(input[field]!=null&&typeof input[field]!=="string")fail("invalid-argument","Observação inválida.");
  const v=txt(input[field]);if(v.length>1200)fail("invalid-argument","Limite de 1.200 caracteres por campo.");
  notes[field]=v;
 }
 if(!Object.values(notes).some(Boolean))fail("invalid-argument","Registre ao menos uma observação da conferência.");
 const operation=id(input.operacaoId),signature=hash(JSON.stringify([ids,start,end,notes]));
 return db.runTransaction(async tx=>{
  const actor=await identity(tx),group=hash(actor.tenant+"|"+uid+"|"+operation),stamp=admin.firestore.FieldValue.serverTimestamp(),now=new Date().toISOString();
  const markerRef=db.collection("conferencias_caixa_operacoes").doc(group),marker=await tx.get(markerRef);
  if(marker.exists){if(marker.data().assinatura!==signature)fail("failed-precondition","Identificador já utilizado com dados diferentes.");return {ok:true,grupoId:group,quantidade:marker.data().quantidade};}
  const records=[];
  for(const caixaId of ids){
   const boxSnap=await tx.get(db.collection("caixas").doc(caixaId)),box=boxSnap.data(),day=txt(box?.dataOperacional||box?.dataCaixa||box?.data);
   if(!boxSnap.exists||box.clientePlataformaId!==actor.tenant||!actor.allowed(box.equipeId)||box.excluido===true||!validDay(day)||day<start||day>end)fail("permission-denied","Caixa fora da empresa, equipe ou período autorizado.");
   const recordId=group+"_"+hash(caixaId),ref=db.collection(COLLECTION).doc(recordId),prior=await tx.get(ref);
   if(prior.exists&&prior.data().assinatura!==signature)fail("failed-precondition","Identificador já utilizado com dados diferentes.");
   records.push({ref,prior,recordId,data:{clientePlataformaId:actor.tenant,caixaId,equipeId:txt(box.equipeId),equipeNome:txt(box.equipeNome),vendedorNome:txt(box.vendedorNome||box.nomeVendedor),dataCaixa:day,periodoInicio:start,periodoFim:end,grupoId:group,assinatura:signature,responsavelAuthUid:uid,responsavelNome:txt(actor.u.nome||actor.u.nomeCompleto||actor.u.email||uid),...notes,criadoEmTexto:now,criadoEm:stamp}});
  }
  for(const r of records)if(!r.prior.exists){
   tx.set(r.ref,{...r.data,equipesRevisadas:[...new Set(records.map(item=>item.data.equipeId))]});
   tx.set(db.collection("logs").doc("conferencia_"+r.recordId),{clientePlataformaId:actor.tenant,tipoAcao:"CONFERENCIA_CAIXA_REGISTRADA",origem:"conferencia_caixa",entidadeId:r.recordId,caixaId:r.data.caixaId,equipeId:r.data.equipeId,usuarioId:uid,usuarioNome:r.data.responsavelNome,criadoEm:stamp});
  }
  tx.set(markerRef,{clientePlataformaId:actor.tenant,responsavelAuthUid:uid,assinatura:signature,quantidade:records.length,criadoEm:stamp});
  return {ok:true,grupoId:group,quantidade:records.length};
 });
}
module.exports={conferenciaCaixa};
