"use strict";
const core=require("./financial-core");
const {createApprovalWorkflow,POLICY_COLLECTION}=require("./operational-approval-transactions");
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
 if(!["CRIAR","APROVAR","CORRIGIR_DESTINO_INGRESSO","CANCELAR","EDITAR"].includes(acao))fail("invalid-argument","Ação de caixa inválida.");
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
  if(["CANCELAR","EDITAR"].includes(acao)){
   const originalId=id(input.lancamentoId,"Lançamento"), originalRef=db.collection("lancamentos_financeiros").doc(originalId);
   const originalSnap=await tx.get(originalRef),original=originalSnap.exists?originalSnap.data():null;
   if(!same(original))fail("not-found","Lançamento de caixa não encontrado nesta empresa.");
   const caixaId=id(original.caixaId,"Caixa"),boxRef=db.collection("caixas").doc(caixaId),boxSnap=await tx.get(boxRef),box=boxSnap.exists?boxSnap.data():null;
   if(!same(box)||input.caixaId&&input.caixaId!==caixaId)fail("permission-denied","Caixa incompatível.");
   if(box.excluido===true||box.ativo===false||!["ABERTO","REABERTO"].includes(up(box.status)))fail("failed-precondition","Reabra o caixa antes de corrigir o lançamento.");
   const seller=txt(box.vendedorAuthUid||box.vendedorUid),team=txt(box.equipeId),teams=[u.equipeId,...(Array.isArray(u.equipeIds)?u.equipeIds:[]),...(Array.isArray(u.equipesIds)?u.equipesIds:[])].filter(Boolean).map(txt);
   if(!seller||(perfil==="SUPERVISOR"||perfil==="GERENTE"&&teams.length)&&!teams.includes(team))fail("permission-denied","Caixa fora da equipe autorizada.");
   const priorType=tipo(original.tipoLancamento),priorValue=original.valorCentavos;
   if(!kinds.includes(priorType)||!Number.isSafeInteger(priorValue)||priorValue<=0||txt(original.vendedorAuthUid)!==seller)fail("failed-precondition","Apenas ingressos, gastos e retiradas operacionais identificados podem ser corrigidos aqui.");
   if(perfil==="VENDEDOR"){
    if(acao!=="CANCELAR"||seller!==uid||priorType==="INGRESSO"||txt(original.dataOperacional)!==core.hojeSP())fail("permission-denied","Vendedor pode cancelar apenas gastos e retiradas do seu caixa atual.");
   }else if(!["MASTER_LOCAL","FINANCEIRO"].includes(perfil)&&!has(u,["podeEstornarLancamento","podeCriarLancamentoFinanceiro","criarLancamento"]))fail("permission-denied","Sem autorização para corrigir lançamentos.");
   const reason=txt(input.motivo||input.motivoEdicao).slice(0,1000);
   if(!reason)fail("invalid-argument","Informe o motivo da correção.");
   if(acao==="CANCELAR"&&up(original.statusLancamento)==="CANCELADO"&&original.canceladoPorId===uid&&original.motivoCancelamento===reason&&!original.substituidoPorLancamentoId)return {ok:true,modo:"IDEMPOTENTE",status:"CANCELADO",lancamentoId:originalId,caixaId,novoSaldoCentavos:saldo(box)};
   let replacement=null, replacementRef=null, replacementId="", kind="", value=0;
   if(acao==="EDITAR"){
    kind=tipo(input.tipoLancamento||priorType);value=input.valorCentavos;
    if(!kinds.includes(kind)||!Number.isSafeInteger(value)||value<=0)fail("invalid-argument","Tipo ou valor inválido.");
    const operation=id(input.operacaoId,"Operação"),category=id(input.categoriaId||original.categoriaId,"Categoria");
    const catSnap=await tx.get(db.collection("categoriasMovimentacao").doc(category)),cat=catSnap.exists?catSnap.data():null;
    if(!same(cat)||cat.ativo===false||up(cat.status)==="INATIVO"||tipo(cat.tipo||cat.tipoCategoria||cat.categoriaTipo)!==kind)fail("failed-precondition","Categoria incompatível com a correção.");
    replacementId="lf_edicao_"+require("node:crypto").createHash("sha256").update(tenant+":"+originalId+":"+operation).digest("hex");
    replacementRef=db.collection("lancamentos_financeiros").doc(replacementId);
    const existing=await tx.get(replacementRef),obs=txt(input.observacao||reason).slice(0,1000);
    if(existing.exists){
     const e=existing.data();
     if(same(e)&&e.metadados?.substituiLancamentoId===originalId&&original.substituidoPorLancamentoId===replacementId&&e.valorCentavos===value&&e.tipoLancamento===kind&&e.categoriaId===category&&e.observacao===obs&&e.metadados?.motivoEdicao===reason&&e.criadoPorId===uid&&!internal)return {ok:true,modo:"IDEMPOTENTE",lancamentoId:replacementId,substituiLancamentoId:originalId,novoSaldoCentavos:saldo(box)};
     fail("already-exists","Correção já existente com outros dados.");
    }
    replacement={lancamentoId:replacementId,clientePlataformaId:tenant,caixaId,vendedorId:txt(box.vendedorId),vendedorAuthUid:seller,vendedorNome:txt(box.vendedorNome),equipeId:team,equipeNome:txt(box.equipeNome),categoriaId:category,categoriaNome:txt(cat.nome||cat.nomeCategoria||cat.descricao),categoriaTipo:kind,tipoLancamento:kind,natureza:kind==="INGRESSO"?"CREDITO":"DEBITO",origem:"EDICAO_ADMINISTRATIVA",origemId:originalId,operacaoId:operation,valorCentavos:value,valor:value/100,dataOperacional:txt(box.dataOperacional||box.dataCaixa),criadoPorId:uid,criadoPorNome:txt(u.nome||u.nomeCompleto||u.email),criadoPorCargo:perfil,statusLancamento:"CONFIRMADO",descricao:"Lançamento corrigido administrativamente",observacao:obs,metadados:{substituiLancamentoId:originalId,motivoEdicao:reason},versao:1};
   }
   if(up(original.statusLancamento)!=="CONFIRMADO")fail("failed-precondition","Somente lançamentos confirmados podem ser corrigidos.");
   const before=saldo(box),oldImpact=priorType==="INGRESSO"?priorValue:-priorValue,newImpact=replacement?(kind==="INGRESSO"?value:-value):0,next=before===null?null:before-oldImpact+newImpact;
   if(!Number.isSafeInteger(next)||next<0&&newImpact<oldImpact)fail("failed-precondition","Saldo insuficiente ou inválido.");
   const patch={saldoAtualCentavos:next,saldoAtual:next/100,valorAtual:next/100,caixaAtual:next/100,caixaNegativo:next<0,atualizadoEm:ts()};
   if(Object.hasOwn(box,"saldo"))patch.saldo=next/100;
   for(const k of kinds){
    const total=(box[maps[k]]??0)-(priorType===k?priorValue:0)+(kind===k?value:0);
    if(!Number.isSafeInteger(total)||total<0)fail("failed-precondition","Totais do caixa incompatíveis com a correção.");
    patch[maps[k]]=total;
   }
   if(replacement&&kind==="GASTO"){
    const proposta={rota:"GASTO_EDICAO",acaoMovimentacaoCaixa:"EDITAR",lancamentoId:originalId,caixaId,operacaoId:replacement.operacaoId,tipoLancamento:kind,valorCentavos:value,categoriaId:replacement.categoriaId,observacao:replacement.observacao,motivo:reason,valorAnteriorCentavos:priorValue,tipoAnterior:priorType,diaOperacional:txt(box.dataOperacional||box.dataCaixa)};
    const gate=await workflow.guard(tx,{tenantId:tenant,actorUid:uid,responsavelUid:seller,equipeId:team,caixaId,operacaoId:replacement.operacaoId,tipo:"GASTO",valorCentavos:value,payload:proposta},internal);
    if(gate.pendente)return gate;
   }else if(internal)fail("failed-precondition","A aprovação não corresponde a uma edição de gasto.");
   tx.update(boxRef,patch);
   tx.update(originalRef,{statusLancamento:"CANCELADO",...(replacement?{substituidoPorLancamentoId:replacementId}:{}),canceladoPorId:uid,canceladoPorNome:txt(u.nome||u.nomeCompleto||u.email),motivoCancelamento:reason,canceladoEm:ts(),atualizadoEm:ts()});
   if(replacement)tx.create(replacementRef,{...replacement,criadoEm:ts()});
   tx.create(db.collection("logs").doc(),{tipoAcao:replacement?"LANCAMENTO_FINANCEIRO_EDITADO":"LANCAMENTO_FINANCEIRO_CANCELADO",clientePlataformaId:tenant,caixaId,lancamentoOriginalId:originalId,novoLancamentoId:replacementId,motivo:reason,usuarioAuthUid:uid,saldoAntesCentavos:before,saldoDepoisCentavos:next,criadoEm:ts()});
   return {ok:true,modo:"CRIACAO",lancamentoId:replacementId||originalId,substituiLancamentoId:replacement?originalId:"",status:replacement?"CONFIRMADO":"CANCELADO",caixaId,novoSaldoCentavos:next};
  }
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
  // Despesas legadas não possuem a proposta imutável e a trilha da nova
  // aprovação. A futura ativação deve exigir resolução de pedidos antigos.
  if(req&&kind==="GASTO"){
   const policy=await tx.get(db.collection(POLICY_COLLECTION).doc(tenant));
   if(policy.exists&&policy.data().status==="ATIVA")fail("failed-precondition","Despesa legada pendente: regularize a solicitação antes de ativar as travas operacionais.");
  }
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
