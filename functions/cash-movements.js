"use strict";
const core=require("./financial-core");
const {createApprovalWorkflow}=require("./operational-approval-transactions");
const {exigirEmpresaOperacional}=require("./company-access");
const txt=core.texto, up=core.normalizarStatus;
const safeId=v=>txt(v).replace(/[^a-zA-Z0-9_-]+/g,"_").slice(0,500);
const kinds=["INGRESSO","GASTO","RETIRADA"];
const maps={INGRESSO:"totalIngressosCentavos",GASTO:"totalGastosCentavos",RETIRADA:"totalRetiradasCentavos"};
const tipo=v=>{const n=up(v);return ["DESPESA","DESPESAS","GASTOS"].includes(n)?"GASTO":["RETIRO","RETIROS","RETIRADAS"].includes(n)?"RETIRADA":["INGRESSOS","ENTRADA","ENTRADAS"].includes(n)?"INGRESSO":n;};
const role=u=>[u.tipoUsuario,u.cargoChave,u.perfil,u.cargo].map(up).find(x=>["MASTER_LOCAL","GERENTE","SUPERVISOR","FINANCEIRO","VENDEDOR"].includes(x));
const has=(u,keys)=>[u.permissoes,u.permissoesCargo,u.permissoesUsuario].some(p=>keys.some(k=>["financeiro","caixas","solicitacoes"].some(g=>p?.[g]?.[k]===true)||p?.[k]===true));
function saldo(c){
 if(c.saldoAtualCentavos!==undefined&&c.saldoAtualCentavos!==null)return Number.isSafeInteger(c.saldoAtualCentavos)?c.saldoAtualCentavos:null;
 for(const k of ["saldoAtual","valorAtual","caixaAtual","saldo"]){if(c[k]===undefined||c[k]===null||c[k]==="")continue;const n=Number(c[k]),v=Math.round(n*100);return Number.isSafeInteger(v)&&Math.abs(n-v/100)<1e-8?v:null;}
 return null;
}
async function movimentarCaixa({admin,functions,db},input,context,internal=null){
 const fail=(c,m)=>{throw new functions.https.HttpsError(c,m);};
 const id=(v,n)=>{const s=txt(v);if(!s||s.includes("/")||s.length>500)fail("invalid-argument",n+" inválido.");return s;};
 const uid=id(internal?.request.actorUid||context?.auth?.uid,"Usuário"),acao=input.acaoMovimentacaoCaixa;
 if(!["CRIAR","APROVAR","CORRIGIR_DESTINO_INGRESSO"].includes(acao))fail("invalid-argument","Ação de caixa inválida.");
 const ts=()=>admin.firestore.FieldValue.serverTimestamp();
 const workflow=createApprovalWorkflow({admin,functions,db});
 const run=internal?fn=>fn(internal.tx):fn=>db.runTransaction(fn);
 return run(async tx=>{
  const us=await tx.get(db.collection("usuarios").doc(uid)),u=us.exists?us.data():null;
  const perfil=u&&role(u),tenant=txt(u?.clientePlataformaId);
  if(!u||u.authUid!==uid||u.acessoLiberado!==true||u.ativo===false||u.excluido===true||u.trocaSenhaObrigatoria===true||["MASTER_GLOBAL","USUARIO_INTEGRO"].includes(up(u.tipoUsuario))||["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(u.status))||!perfil||!tenant)fail("permission-denied","Perfil sem acesso ao caixa.");
  await exigirEmpresaOperacional({db:{collection:c=>({doc:k=>({get:()=>tx.get(db.collection(c).doc(k))})})},functions,usuario:u,tenantId:tenant});
  const same=r=>r&&txt(r.clientePlataformaId)===tenant&&(!txt(r.tenantId)||txt(r.tenantId)===tenant);
  if(acao==="CORRIGIR_DESTINO_INGRESSO")return require("./cash-ingress-destination").corrigirDestinoIngresso({db,tx,uid,u,perfil,tenant,input,fail,id,ts,same});
  let req,reqRef,origin;
  if(acao==="APROVAR"){
   if(perfil==="VENDEDOR")fail("permission-denied","Vendedor não pode aprovar ingressos.");
   origin=id(input.solicitacaoId,"Solicitação");reqRef=db.collection("solicitacoes").doc(origin);
   const snap=await tx.get(reqRef);if(!snap.exists)fail("not-found","Solicitação não encontrada.");
   req=snap.data();if(!same(req)||up(req.origemModulo).includes("FINANCEIRO_EMPRESARIAL")||req.solicitacaoRecursoId)fail("permission-denied","Solicitação fora do caixa operacional.");
  }else origin=id(input.origemId||input.operacaoId,"Operação");
  const caixaId=id(req?req.caixaId:input.caixaId,"Caixa");
  const boxRef=db.collection("caixas").doc(caixaId),boxSnap=await tx.get(boxRef);
  if(!boxSnap.exists)fail("not-found","Caixa não encontrado.");
  const box=boxSnap.data();if(!same(box))fail("permission-denied","Caixa de outra empresa.");
  if(box.excluido===true||box.ativo===false||!["ABERTO","REABERTO"].includes(up(box.status)))fail("failed-precondition","Abra o caixa antes de movimentá-lo.");
  const seller=txt(box.vendedorAuthUid||box.vendedorUid);
  if(!seller)fail("failed-precondition","Caixa sem vendedor autenticável.");
  const teams=[u.equipeId,...(Array.isArray(u.equipeIds)?u.equipeIds:[]),...(Array.isArray(u.equipesIds)?u.equipesIds:[])].filter(Boolean).map(txt);
  if(perfil==="SUPERVISOR"&&!teams.includes(txt(box.equipeId)))fail("permission-denied","Caixa fora da equipe autorizada.");
  const kind=tipo(req?(req.tipoSolicitacao||req.tipo):input.tipoLancamento);
  if(!kinds.includes(kind))fail("invalid-argument","Tipo de movimentação não suportado.");
  if(perfil==="VENDEDOR"&&(seller!==uid||kind==="INGRESSO"))fail("permission-denied","Ingresso requer aprovação financeira; vendedor só lança gastos e retiradas do próprio caixa.");
  if(!["MASTER_LOCAL","VENDEDOR"].includes(perfil)){
   const allowed=acao==="APROVAR"?["aprovar","aprovarIngresso"]:["criarLancamento","podeCriarLancamentoFinanceiro","movimentacoes"];
   if(!has(u,allowed))fail("permission-denied","Sem permissão para movimentar este caixa.");
  }
  if(req&&((req.vendedorAuthUid&&txt(req.vendedorAuthUid)!==seller)||(req.vendedorId&&txt(req.vendedorId)!==txt(box.vendedorId))||(req.equipeId&&txt(req.equipeId)!==txt(box.equipeId))))fail("failed-precondition","Solicitação não corresponde ao caixa.");
  const valor=req?req.valorCentavos:input.valorCentavos;
  if(!Number.isSafeInteger(valor)||valor<=0)fail("invalid-argument","Valor em centavos inválido.");
  const category=id(req?req.categoriaId:input.categoriaId,"Categoria"),catSnap=await tx.get(db.collection("categoriasMovimentacao").doc(category));
  const cat=catSnap.exists?catSnap.data():null;
  if(!same(cat)||cat.ativo===false||up(cat.status)==="INATIVO"||tipo(cat.tipo||cat.tipoCategoria||cat.categoriaTipo)!==kind)fail("failed-precondition","Categoria inválida para esta movimentação.");
  const ledgerId="lf_"+kind.toLowerCase()+"_"+safeId(origin);
  const ledgerRef=db.collection("lancamentos_financeiros").doc(ledgerId),old=await tx.get(ledgerRef);
  const nature=kind==="INGRESSO"?"CREDITO":"DEBITO";
  const reqStatus=req?up(req.statusSolicitacao||req.status):"";
  if(old.exists){
   if(internal)fail("failed-precondition","A operação original já foi registrada; confira o lançamento.");
   const l=old.data();
   if(!same(l)||l.caixaId!==caixaId||l.origemId!==origin||l.tipoLancamento!==kind||l.natureza!==nature||l.valorCentavos!==valor||l.categoriaId!==category||up(l.statusLancamento)!=="CONFIRMADO"||(req&&!["APROVADA","APROVADO"].includes(reqStatus)))fail("already-exists","Movimentação já existente com dados diferentes.");
   return {ok:true,modo:"IDEMPOTENTE",lancamentoId:ledgerId,saldoCaixaCentavos:saldo(box)};
  }
  if(req&&reqStatus!=="PENDENTE")fail("failed-precondition","Solicitação já decidida.");
  const current=saldo(box),next=current===null?null:current+(nature==="CREDITO"?valor:-valor);
  const total=box[maps[kind]]??0;
  if(!Number.isSafeInteger(next)||!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(total+valor))fail("failed-precondition","Saldo do caixa inválido.");
  if(nature==="DEBITO"&&next<0)fail("failed-precondition","Saldo insuficiente no caixa.");
  const nome=txt(u.nome||u.nomeCompleto||u.email),obs=txt(input.observacao||req?.observacao||req?.motivo).slice(0,1000);
  if(kind==="GASTO"&&acao==="CRIAR"){
   const proposta={rota:"GASTO",acaoMovimentacaoCaixa:"CRIAR",caixaId,origemId:origin,tipoLancamento:kind,valorCentavos:valor,categoriaId:category,observacao:obs,diaOperacional:txt(box.dataOperacional||box.dataCaixa)};
   const gate=await workflow.guard(tx,{tenantId:tenant,actorUid:uid,responsavelUid:seller,equipeId:txt(box.equipeId),caixaId,operacaoId:origin,tipo:"GASTO",valorCentavos:valor,payload:proposta},internal);
   if(gate.pendente)return gate;
  }else if(internal)fail("failed-precondition","A aprovação não corresponde a um gasto.");

  const payload={lancamentoId:ledgerId,clientePlataformaId:tenant,caixaId,vendedorId:txt(box.vendedorId),vendedorAuthUid:seller,vendedorNome:txt(box.vendedorNome),equipeId:txt(box.equipeId),equipeNome:txt(box.equipeNome),categoriaId:category,categoriaNome:txt(cat.nome||cat.nomeCategoria||cat.descricao),categoriaTipo:kind,tipoLancamento:kind,natureza:nature,origem:kind,origemId:origin,operacaoId:origin,valorCentavos:valor,valor:valor/100,dataOperacional:txt(box.dataOperacional||box.dataCaixa),criadoPorId:uid,criadoPorNome:nome,criadoPorCargo:perfil,statusLancamento:"CONFIRMADO",descricao:kind+" confirmado",observacao:obs,metadados:req?{solicitacaoId:origin}: {},versao:1};
  tx.create(ledgerRef,{...payload,criadoEm:ts()});
  const patch={saldoAtualCentavos:next,saldoAtual:next/100,valorAtual:next/100,caixaAtual:next/100,caixaNegativo:next<0,[maps[kind]]:total+valor,atualizadoEm:ts()};
  if(Object.hasOwn(box,"saldo"))patch.saldo=next/100;
  tx.update(boxRef,patch);
  if(req){
   const response=txt(input.resposta||"Solicitação aprovada.").slice(0,1000);
   tx.update(reqRef,{status:"APROVADA",statusSolicitacao:"APROVADA",lancamentoFinanceiroId:ledgerId,aprovadoPor:uid,aprovadoPorNome:nome,analisadoPor:uid,analisadoPorNome:nome,respostaFinanceiro:response,analisadoEm:ts(),atualizadoEm:ts()});
   tx.set(db.collection("notificacoes").doc(safeId("solicitacao_"+origin+"_APROVADA").slice(0,220)),{clientePlataformaId:tenant,tenantId:tenant,tipo:"MOVIMENTACAO_APROVADA",categoria:"MOVIMENTACOES",titulo:"Movimentação aprovada",mensagem:response,origemModulo:"MOVIMENTACOES",entidadeTipo:"MOVIMENTACAO",entidadeId:origin,solicitacaoId:origin,caixaId,equipeId:txt(box.equipeId),destinatarioId:seller,destinatarioAuthUid:seller,usuarioId:seller,vendedorAuthUid:seller,vendedorId:txt(box.vendedorId),lida:false,excluida:false,ativo:true,status:"PENDENTE",rota:{tela:"movimentacoes",entidadeId:origin,acao:"ABRIR_DETALHE"},criadoEm:ts()},{merge:true});
  }
  tx.create(db.collection("logs").doc(),{tipoAcao:req?"SOLICITACAO_FINANCEIRA_LANCADA":"LANCAMENTO_FINANCEIRO_CRIADO",clientePlataformaId:tenant,caixaId,lancamentoId:ledgerId,tipoLancamento:kind,valorCentavos:valor,usuarioAuthUid:uid,saldoAntesCentavos:current,saldoDepoisCentavos:next,criadoEm:ts()});
  return {ok:true,modo:"CRIACAO",lancamentoId:ledgerId,lancamento:payload,solicitacaoId:req?origin:"",tipoLancamento:kind,saldoCaixaCentavos:next};
 });
}
module.exports={movimentarCaixa};
