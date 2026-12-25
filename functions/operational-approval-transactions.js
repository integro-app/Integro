"use strict";
const crypto = require("node:crypto");
const policy = require("./operational-approval-policy");

// Coleções privadas: nenhuma gravação pelo navegador. O espelho de leitura
// não decide nem autoriza um lançamento. A ativação só deve ser adicionada
// depois de TODAS as rotas de venda/gasto/quitação serem protegidas.
const POLICY_COLLECTION = "politicas_aprovacao_operacional";
const REQUEST_COLLECTION = "aprovacoes_operacionais";
const text = value => String(value ?? "").trim();
const upper = value => text(value).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const validId = value => typeof value === "string" && value.length > 0 && value.length <= 180 && !value.includes("/");
const validOperationId = value => typeof value === "string" && value.length>0 && value.length<=1400 && !value.includes("/");
const sameTenant = (row, tenant) => row && text(row.clientePlataformaId) === tenant && (!row.tenantId || row.tenantId === tenant);
const active = user => user?.acessoLiberado === true && user?.ativo !== false && user?.excluido !== true &&
  user?.trocaSenhaObrigatoria !== true && user?.empresaBloqueada !== true && !["BLOQUEADO","SUSPENSO","INATIVO"].includes(upper(user.status));
const role = user => [user.tipoUsuario,user.cargoChave,user.perfil].map(upper).find(r=>["MASTER_LOCAL","GERENTE","SUPERVISOR","VENDEDOR","FINANCEIRO","ADMINISTRATIVO","AUDITOR","CAPTADOR","MASTER_GLOBAL","USUARIO_INTEGRO"].includes(r)) || "";
const teams = user => [user.equipeId, ...(Array.isArray(user.equipeIds) ? user.equipeIds : []), ...(Array.isArray(user.equipesIds) ? user.equipesIds : [])].filter(Boolean).map(text);
const canApprove = user => {
  if (!active(user)) return false;
  if (role(user) === "MASTER_LOCAL") return true;
  if (!["GERENTE","SUPERVISOR"].includes(role(user))) return false;
  const p = user.permissoes || {};
  return p["solicitacoes.aprovar"] === true || p.solicitacoes?.aprovar === true || p.financeiro?.aprovar === true;
};
const stable = input => {
  if (input === null || typeof input === "boolean" || typeof input === "string") return input;
  if (typeof input === "number" && Number.isFinite(input)) return input;
  if (Array.isArray(input)) return input.map(stable);
  if (input && Object.getPrototypeOf(input) === Object.prototype) return Object.fromEntries(Object.keys(input).sort().map(key => {
    if (["__proto__","constructor","prototype"].includes(key)) throw Error("Dados inválidos.");
    return [key,stable(input[key])];
  }));
  throw Error("Dados da operação inválidos.");
};
const digest = value => crypto.createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");

function createApprovalWorkflow({ db, admin, functions }) {
  const ref = (collection, id) => db.collection(collection).doc(id);
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const fail = (code, message) => { throw new functions.https.HttpsError(code,message); };
  const getActor = async (tx, uid) => {
    if (!validId(uid)) fail("unauthenticated","Sessão não autenticada.");
    const snapshot = await tx.get(ref("usuarios",uid)), user = snapshot.exists ? snapshot.data() : null;
    if (!active(user) || user.authUid !== uid || !validId(text(user.clientePlataformaId))) fail("permission-denied","Usuário sem acesso operacional.");
    return user;
  };

  async function readDraft(data, context) {
    return db.runTransaction(async tx => {
      const actor = await getActor(tx,context.auth?.uid), tenant = text(actor.clientePlataformaId);
      if (role(actor) !== "MASTER_LOCAL" || data?.clientePlataformaId !== tenant) fail("permission-denied","Somente o Master Local da empresa pode consultar as regras.");
      const snap = await tx.get(ref(POLICY_COLLECTION,tenant)), row = snap.exists ? snap.data() : {};
      if (snap.exists && !sameTenant(row,tenant)) fail("failed-precondition","Configuração sem vínculo consistente.");
      const [equipes,usuarios] = await Promise.all(["equipes","usuarios"].map(collection=>tx.get(db.collection(collection).where("clientePlataformaId","==",tenant).limit(501))));
      if (equipes.size>500 || usuarios.size>500) fail("resource-exhausted","Quantidade de equipes ou membros excede o limite da tela.");
      const options=(query,isUser)=>query.docs.map(doc=>({id:doc.id,row:doc.data()}))
        .filter(item=>sameTenant(item.row,tenant) && (!isUser || item.row.authUid===item.id))
        .map(({id,row})=>({id,nome:text(row.nome||row.nomeCompleto||row.descricao||id).slice(0,120),ativo:isUser?active(row):row.ativo!==false&&upper(row.status)!=="INATIVO"}));
      return { ok:true, clientePlataformaId:tenant, revisaoRascunho:row.revisaoRascunho || 0, rascunho:policy.normalizePolicy(row.rascunho), ativa:row.status === "ATIVA", revisaoAtiva:row.revisaoAtiva||0, revisaoSituacao:row.revisaoSituacao||0, equipes:options(equipes,false), membros:options(usuarios,true) };
    });
  }

  async function saveDraft(data, context) {
    return db.runTransaction(async tx => {
      const uid = context.auth?.uid, actor = await getActor(tx,uid), tenant = text(actor.clientePlataformaId);
      if (role(actor) !== "MASTER_LOCAL" || data?.clientePlataformaId !== tenant) fail("permission-denied","Somente o Master Local da empresa pode configurar limites.");
      let normalized;
      try { normalized = policy.normalizePolicy(data?.politica); } catch (error) { fail("invalid-argument",error.message); }
      if (!data?.politica || !Number.isSafeInteger(data.revisaoEsperada) || data.revisaoEsperada < 0) fail("invalid-argument","Informe a política e a revisão atual.");
      const configRef = ref(POLICY_COLLECTION,tenant), snap = await tx.get(configRef), row = snap.exists ? snap.data() : {};
      if (snap.exists && !sameTenant(row,tenant)) fail("failed-precondition","Configuração sem vínculo consistente.");
      const previousRevision = row.revisaoRascunho || 0;
      if (data.revisaoEsperada !== previousRevision) fail("aborted","A política mudou. Atualize antes de salvar.");
      for (const rule of normalized.regras) {
        if (rule.escopo === "EMPRESA") continue;
        const target = await tx.get(ref(rule.escopo === "EQUIPE" ? "equipes" : "usuarios",rule.alvoId));
        const targetRow = target.exists ? target.data() : null;
        if (!sameTenant(targetRow,tenant) || (rule.escopo === "USUARIO" && targetRow.authUid !== rule.alvoId)) fail("permission-denied","Equipe ou membro fora da empresa.");
      }
      const revisaoRascunho = previousRevision + 1;
      // Rascunho não ativa uma política nem muda a política ativa anterior.
      tx.set(configRef,{clientePlataformaId:tenant,rascunho:normalized,revisaoRascunho,rascunhoAtualizadoPor:uid,rascunhoAtualizadoEm:ts()}, {merge:true});
      tx.create(db.collection("logs").doc(),{clientePlataformaId:tenant,tipoAcao:"RASCUNHO_POLITICA_APROVACAO_SALVO",usuarioAuthUid:uid,revisaoRascunho,quantidadeRegras:normalized.regras.length,criadoEm:ts()});
      return {ok:true,clientePlataformaId:tenant,revisaoRascunho,rascunho:normalized,ativa:row.status === "ATIVA",revisaoAtiva:row.revisaoAtiva||0,revisaoSituacao:row.revisaoSituacao||0};
    });
  }

  async function changeStatus(data,context){
    return db.runTransaction(async tx=>{
      const uid=context.auth?.uid,actor=await getActor(tx,uid),tenant=text(actor.clientePlataformaId);
      if(role(actor)!=="MASTER_LOCAL"||data?.clientePlataformaId!==tenant)fail("permission-denied","Somente o Master Local pode mudar as travas operacionais.");
      const action=upper(data?.acao),reason=text(data?.motivo);
      if(!["ATIVAR","DESATIVAR"].includes(action)||reason.length<3||reason.length>500||!Number.isSafeInteger(data.revisaoEsperada)||!Number.isSafeInteger(data.revisaoSituacaoEsperada))fail("invalid-argument","Informe a ação, as revisões atuais e o motivo.");
      const configRef=ref(POLICY_COLLECTION,tenant),snap=await tx.get(configRef),row=snap.exists?snap.data():null;
      if(!sameTenant(row,tenant))fail("failed-precondition","Salve uma política antes de alterar sua situação.");
      if(row.revisaoRascunho!==data.revisaoEsperada||(row.revisaoSituacao||0)!==data.revisaoSituacaoEsperada)fail("aborted","A situação das regras mudou. Atualize antes de continuar.");
      const nextRevision=(row.revisaoSituacao||0)+1,patch={status:action==="ATIVAR"?"ATIVA":"INATIVA",revisaoSituacao:nextRevision,situacaoAtualizadaPor:uid,situacaoAtualizadaEm:ts(),motivoSituacao:reason};
      if(action==="ATIVAR"){
        let normalized;
        try{normalized=policy.normalizePolicy(row.rascunho);}catch(error){fail("failed-precondition",error.message);}
        const rules=normalized.regras.filter(r=>r.ativo);
        if(!rules.length)fail("failed-precondition","Prepare ao menos uma regra ativa.");
        const people=await tx.get(db.collection("usuarios").where("clientePlataformaId","==",tenant).limit(501));
        if(people.size>500)fail("resource-exhausted","Não foi possível verificar todos os aprovadores.");
        const approvers=people.docs.map(d=>({id:d.id,u:d.data()})).filter(({id,u})=>u.authUid===id&&sameTenant(u,tenant)&&canApprove(u));
        // A operação iniciada pelo Master Local precisa de um segundo
        // aprovador; as regras não devem criar uma fila sem responsável.
        if(approvers.length<2)fail("failed-precondition","Cadastre outro aprovador ativo antes de ativar as travas.");
        for(const rule of rules){
          if(rule.escopo==="EMPRESA"){
            if(!approvers.some(({id,u})=>id!==uid&&(role(u)==="MASTER_LOCAL"||role(u)==="GERENTE"&&!teams(u).length)))fail("failed-precondition","Regra geral requer outro aprovador com acesso a toda a empresa.");
            continue;
          }
          const target=await tx.get(ref(rule.escopo==="EQUIPE"?"equipes":"usuarios",rule.alvoId)),r=target.exists?target.data():null;
          if(!sameTenant(r,tenant)||r.ativo===false||upper(r.status)==="INATIVO"||(rule.escopo==="USUARIO"&&(!active(r)||r.authUid!==rule.alvoId)))fail("failed-precondition","Há uma regra com equipe ou membro inválido/inativo.");
          const affected=rule.escopo==="EQUIPE"?[rule.alvoId]:teams(r);
          if(!affected.length||!affected.every(t=>approvers.some(({id,u})=>id!==uid&&id!==rule.alvoId&&withinTeam(u,t))))fail("failed-precondition","Não há outro aprovador autorizado para uma das regras.");
        }
        const legacy=await Promise.all(["status","statusSolicitacao"].map(k=>tx.get(db.collection("solicitacoes").where("clientePlataformaId","==",tenant).where(k,"==","PENDENTE").limit(501))));
        if(legacy.some(s=>s.size>500||s.docs.some(d=>["GASTO","GASTOS","DESPESA","DESPESAS"].includes(upper(d.data().tipoSolicitacao||d.data().tipo)))))fail("failed-precondition","Resolva as solicitações legadas de gastos pendentes antes de ativar.");
        patch.politicaAtiva=normalized;patch.revisaoAtiva=row.revisaoRascunho;
      }
      tx.update(configRef,patch);
      tx.create(db.collection("logs").doc(),{clientePlataformaId:tenant,usuarioAuthUid:uid,tipoAcao:action==="ATIVAR"?"POLITICA_APROVACAO_ATIVADA":"POLITICA_APROVACAO_DESATIVADA",motivo:reason,revisaoRascunho:row.revisaoRascunho,revisaoSituacao:nextRevision,criadoEm:ts()});
      return {ok:true,clientePlataformaId:tenant,ativa:action==="ATIVAR",revisaoRascunho:row.revisaoRascunho,revisaoAtiva:patch.revisaoAtiva||row.revisaoAtiva||0,revisaoSituacao:nextRevision};
    });
  }

  function withinTeam(actor, team) {
    const allowed=teams(actor);
    return role(actor)!=="SUPERVISOR" && (role(actor)!=="GERENTE" || !allowed.length) || allowed.includes(team);
  }
  async function listRequests(data,context){
    const wanted=data?.status||"PENDENTE";
    if(!["PENDENTE","APROVADA","RECUSADA","TODAS"].includes(wanted))fail("invalid-argument","Situação inválida.");
    return db.runTransaction(async tx=>{
      const uid=context.auth?.uid,actor=await getActor(tx,uid),tenant=text(actor.clientePlataformaId);
      if(!canApprove(actor))fail("permission-denied","Sem permissão para consultar aprovações.");
      let base=db.collection(REQUEST_COLLECTION).where("clientePlataformaId","==",tenant);
      if(wanted!=="TODAS")base=base.where("status","==",wanted);
      const allowed=[...new Set(teams(actor))], scoped=role(actor)==="SUPERVISOR"||(role(actor)==="GERENTE"&&allowed.length);
      if(allowed.length>100)fail("resource-exhausted","Escopo excede o limite de equipes.");
      const groups=scoped?allowed:[null], docs=[];
      for(const team of groups){
        const query=team?base.where("equipeId","==",team):base;
        const snap=await tx.get(query.limit(201-docs.length));
        docs.push(...snap.docs);
        if(docs.length>200)fail("resource-exhausted","Muitas solicitações. Selecione uma situação.");
      }
      const items=docs.map(doc=>({id:doc.id,...doc.data()})).filter(r=>sameTenant(r,tenant)&&withinTeam(actor,r.equipeId)).map(r=>({
        id:r.id,tipo:r.tipo,status:r.status,actorUid:r.actorUid,responsavelUid:r.responsavelUid,equipeId:r.equipeId,
        caixaId:r.caixaId,valorCentavos:r.valorCentavos,motivos:r.motivos||[],
        detalhes:Object.fromEntries(["clienteId","clienteNome","vendaId","parcelaId","categoriaId","observacao","taxaJuros","quantidadeParcelas","frequencia","primeiraCobranca","valorTotalCentavos","diaOperacional","modo"].filter(k=>Object.hasOwn(r.payload||{},k)).map(k=>[k,r.payload[k]])),
        propria:r.actorUid===uid||r.responsavelUid===uid,
        decisaoPorAuthUid:r.decisaoPorAuthUid||"",motivoRecusa:r.motivoRecusa||""
      }));
      return {ok:true,clientePlataformaId:tenant,itens:items};
    });
  }

  // Chamada DENTRO da transação de execução, após validar caixa, vínculo,
  // valor e idempotência. O payload aqui deve ser a proposta já normalizada
  // pelo servidor, jamais um objeto arbitrário entregue pelo navegador.
  async function stageIfRequired(tx, operation) {
    const {tenantId,actorUid,responsavelUid,equipeId,caixaId,operacaoId,tipo,valorCentavos,payload} = operation;
    if (![tenantId,actorUid].every(validId) || !validOperationId(operacaoId)) fail("invalid-argument","Contexto operacional inválido.");
    const requestId = "apop_"+digest([tenantId,actorUid,tipo,operacaoId]).slice(0,48);
    const immutable = {clientePlataformaId:tenantId,actorUid,responsavelUid,equipeId,caixaId,operacaoId,tipo,valorCentavos,payload:stable(payload)};
    const assinatura = digest(immutable), requestRef = ref(REQUEST_COLLECTION,requestId);
    const [existing,snapshot] = await Promise.all([tx.get(requestRef),tx.get(ref(POLICY_COLLECTION,tenantId))]);
    if (existing.exists) {
      const request = existing.data();
      if (!sameTenant(request,tenantId) || request.assinatura !== assinatura) fail("already-exists","Esta solicitação possui dados diferentes.");
      if (request.status !== "PENDENTE") fail("failed-precondition","Solicitação já decidida; consulte o resultado.");
      return {ok:true,pendente:true,modo:"APROVACAO_OPERACIONAL",solicitacaoId:requestId};
    }
    if (!snapshot.exists) return {pendente:false};
    const configured = snapshot.data();
    if (!sameTenant(configured,tenantId)) fail("failed-precondition","Política sem vínculo consistente.");
    if (configured.status !== "ATIVA") return {pendente:false};
    if (!configured.politicaAtiva) fail("failed-precondition","Política de aprovação ativa indisponível.");
    if (![responsavelUid,equipeId].every(validId) || !validOperationId(caixaId)) fail("failed-precondition","Equipe, vendedor ou caixa sem vínculo confirmado.");
    let result;
    try { result = policy.evaluatePolicy(configured.politicaAtiva,{tipo,valorCentavos,responsavelUid,equipeId}); }
    catch (error) { fail("failed-precondition","Política de aprovação indisponível: "+error.message); }
    if (!result.exigeAprovacao) return {pendente:false};
    const recipients=await tx.get(db.collection("usuarios").where("clientePlataformaId","==",tenantId).limit(301));
    if(recipients.size>300)fail("resource-exhausted","Quantidade de usuários excede o limite de notificação.");
    const approvers=recipients.docs.map(doc=>({id:doc.id,...doc.data()})).filter(u=>u.authUid===u.id&&sameTenant(u,tenantId)&&canApprove(u)&&withinTeam(u,equipeId)&&![actorUid,responsavelUid].includes(u.id));
    if(!approvers.length)fail("failed-precondition","Nenhum outro gestor autorizado para aprovar esta operação.");
    tx.create(requestRef,{...immutable,assinatura,status:"PENDENTE",motivos:result.motivos,versao:1,criadoEm:ts()});
    for(const approver of approvers)tx.set(ref("notificacoes","apop_"+digest([requestId,approver.id]).slice(0,48)),{
      clientePlataformaId:tenantId,destinatarioAuthUid:approver.id,tipo:"APROVACAO_OPERACIONAL_PENDENTE",titulo:"Operação aguardando aprovação",
      mensagem:tipo+" aguarda decisão por limite de segurança.",origemModulo:"OPERACAO",entidadeId:requestId,entidadeTipo:"SOLICITACAO",
      rota:{tela:"financeiroOperacional",aba:"aprovacoes"},lida:false,naLixeira:false,criadoEm:ts()
    },{merge:true});
    tx.create(db.collection("logs").doc(),{clientePlataformaId:tenantId,tipoAcao:"OPERACAO_AGUARDANDO_APROVACAO",usuarioAuthUid:actorUid,solicitacaoId:requestId,tipoOperacao:tipo,valorCentavos,criadoEm:ts()});
    return {ok:true,pendente:true,modo:"APROVACAO_OPERACIONAL",solicitacaoId:requestId};
  }

  async function guard(tx, operation, internal) {
    if(!internal)return stageIfRequired(tx,operation);
    const request=internal.request;
    const immutable={clientePlataformaId:operation.tenantId,actorUid:operation.actorUid,responsavelUid:operation.responsavelUid,
      equipeId:operation.equipeId,caixaId:operation.caixaId,operacaoId:operation.operacaoId,tipo:operation.tipo,
      valorCentavos:operation.valorCentavos,payload:stable(operation.payload)};
    if(internal.tx!==tx || internal.approver?.tenant!==operation.tenantId || !request || digest(request)!==digest(immutable))
      fail("failed-precondition","A operação aprovada não corresponde às condições atuais. Solicite nova análise.");
    return {pendente:false};
  }

  // A aprovação executa exatamente o payload privado. O executor fornecido
  // pelo servidor deve usar a transação recebida, nunca uma segunda transação.
  // Se caixa/saldo/condições mudarem, qualquer erro reverte a decisão inteira.
  async function decide(data, context, execute) {
    const id=data?.solicitacaoId, decision=upper(data?.decisao);
    if (!validId(id) || !["APROVAR","REJEITAR"].includes(decision)) fail("invalid-argument","Decisão inválida.");
    if(decision==="APROVAR" && typeof execute !== "function") fail("failed-precondition","Execução automática ainda não integrada.");
    const reason=text(data.motivo);
    if (decision==="REJEITAR" && (reason.length<3 || reason.length>500)) fail("invalid-argument","Informe o motivo da recusa.");
    return db.runTransaction(async tx=>{
      const uid=context.auth?.uid,actor=await getActor(tx,uid),tenant=text(actor.clientePlataformaId);
      if (!canApprove(actor)) fail("permission-denied","Sem permissão para decidir.");
      const requestRef=ref(REQUEST_COLLECTION,id),snap=await tx.get(requestRef),request=snap.exists?snap.data():null;
      if(!sameTenant(request,tenant))fail("not-found","Solicitação não encontrada nesta empresa.");
      if(request.actorUid===uid || request.responsavelUid===uid)fail("permission-denied","Autoaprovação ou autorrecusa não permitida.");
      if(!withinTeam(actor,request.equipeId))fail("permission-denied","Solicitação fora da equipe autorizada.");
      const status=decision==="APROVAR"?"APROVADA":"RECUSADA";
      if(request.status!=="PENDENTE"){
        if(request.status===status && request.decisaoPorAuthUid===uid)return {ok:true,status,idempotente:true,resultado:request.resultado||null};
        fail("failed-precondition","Solicitação já decidida.");
      }
      const immutable={clientePlataformaId:request.clientePlataformaId,actorUid:request.actorUid,responsavelUid:request.responsavelUid,equipeId:request.equipeId,caixaId:request.caixaId,operacaoId:request.operacaoId,tipo:request.tipo,valorCentavos:request.valorCentavos,payload:request.payload};
      if(digest(immutable)!==request.assinatura)fail("failed-precondition","Dados originais da solicitação não conferem.");
      let resultado=null;
      if(decision==="APROVAR"){
        resultado=await execute(tx,Object.freeze(immutable),Object.freeze({uid,tenant,perfil:role(actor)}));
        if(!resultado?.ok||resultado.pendente)fail("failed-precondition","Operação não foi confirmada.");
        resultado=stable(resultado);
      }
      tx.update(requestRef,{status,decisaoPorAuthUid:uid,decisaoEm:ts(),motivoRecusa:decision==="REJEITAR"?reason:"",resultado});
      for(const recipient of new Set([request.actorUid,request.responsavelUid]))tx.set(ref("notificacoes","apop_dec_"+digest([id,recipient]).slice(0,48)),{
        clientePlataformaId:tenant,destinatarioAuthUid:recipient,tipo:"APROVACAO_OPERACIONAL_"+status,titulo:decision==="APROVAR"?"Operação aprovada e executada":"Operação recusada",
        mensagem:decision==="APROVAR"?"A operação original foi confirmada pelo servidor.":reason,
        origemModulo:"OPERACAO",entidadeId:id,entidadeTipo:"SOLICITACAO",lida:false,naLixeira:false,criadoEm:ts()
      },{merge:true});
      tx.create(db.collection("logs").doc(),{clientePlataformaId:tenant,tipoAcao:decision==="APROVAR"?"OPERACAO_APROVADA_EXECUTADA":"OPERACAO_RECUSADA",usuarioAuthUid:uid,solicitacaoId:id,tipoOperacao:request.tipo,valorCentavos:request.valorCentavos,criadoEm:ts()});
      return {ok:true,status,resultado};
    });
  }

  return {readDraft,saveDraft,changeStatus,listRequests,stageIfRequired,guard,decide};
}
module.exports={createApprovalWorkflow,POLICY_COLLECTION,REQUEST_COLLECTION};
