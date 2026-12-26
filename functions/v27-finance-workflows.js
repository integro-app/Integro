"use strict";

const core = require("./financial-core");

function criarFluxosFinanceirosV27({ admin, functions, db, pagamentosFinanceirosEmpresariais = null }) {
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const text = core.texto;
  const norm = core.normalizarStatus;
  const nowText = () => new Date().toISOString();
  const idSafe = value => text(value).replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 300);
  const error = (code, message) => { throw new functions.https.HttpsError(code, message); };

  function role(user = {}) { return norm(user.tipoUsuario || user.tipo || user.role || user.perfil || user.cargoChave || user.cargo); }
  function controlFinance(user = {}) {
    return (user.usarPermissoesPersonalizadas===true ? user.permissoesUsuario : user.permissoes)?.controleFinanceiro || {};
  }
  function active(user = {}) {
    return user.acessoLiberado === true && !["INATIVO","BLOQUEADO","SUSPENSO"].includes(norm(user.status));
  }
  function canRead(user = {}) { return role(user)==="MASTER_LOCAL" || controlFinance(user).ver===true; }
  function action(user,key,legacy=false) {
    const m=controlFinance(user);
    return canRead(user) && (role(user)==="MASTER_LOCAL" || m[key]===true ||
      (user.usarPermissoesPersonalizadas!==true && !Object.prototype.hasOwnProperty.call(m,key) && legacy));
  }
  function canEdit(user={}) { return action(user,"editar",["GERENTE","FINANCEIRO","SUPERVISOR_FINANCEIRO"].includes(role(user))); }
  function canApprove(user={}) { return action(user,"aprovar",["GERENTE","SUPERVISOR_FINANCEIRO"].includes(role(user))||user.responsavelFinanceiro===true); }
  function canReverse(user={}) { return ["MASTER_LOCAL","GERENTE"].includes(role(user)) && action(user,"estornar",true); }

  async function userByUid(uid, reader = { get: ref => ref.get() }) {
    const direct = await reader.get(db.collection("usuarios").doc(uid));
    if (direct.exists) return { id: direct.id, ...direct.data() };
    const query = await reader.get(db.collection("usuarios").where("authUid", "==", uid).limit(1));
    if (!query.empty) return { id: query.docs[0].id, ...query.docs[0].data() };
    return null;
  }
  async function session(context) {
    const uid = text(context?.auth?.uid); if (!uid) error("unauthenticated", "Sessão não autenticada.");
    const user = await userByUid(uid); if (!user || !active(user) || text(user.authUid || uid) !== uid) error("permission-denied", "Usuário sem acesso ao ÍNTEGRO.");
    const tenantId = text(user.clientePlataformaId); if (!tenantId) error("failed-precondition", "Usuário sem empresa vinculada.");
    return { uid, user, tenantId };
  }
  async function listAssignedUsers(_data,context) {
    const {user,tenantId}=await session(context);
    if(!canEdit(user))error("permission-denied","Sem permissão para selecionar responsáveis.");
    const snap=await db.collection("usuarios").where("clientePlataformaId","==",tenantId).limit(1001).get();
    if(snap.size>1000)error("resource-exhausted","A lista de funcionários excede o limite de consulta.");
    const responsaveis=snap.docs.map(d=>d.data()).filter(u=>active(u)&&text(u.clientePlataformaId)===tenantId&&text(u.authUid))
      .map(u=>({authUid:text(u.authUid),nome:text(u.nome||u.nomeCompleto||"Funcionário")}));
    return {ok:true,responsaveis:[...new Map(responsaveis.map(u=>[u.authUid,u])).values()]};
  }
  async function targetUser(uid, tenantId, reader) {
    const target = await userByUid(text(uid), reader);
    if (!target || text(target.clientePlataformaId) !== tenantId || text(target.authUid || target.id)!==text(uid) || !active(target)) error("failed-precondition", "Responsável selecionado está inativo ou fora da empresa.");
    return target;
  }
  async function accountById(id, tenantId, transaction = null) {
    const accountId = text(id); if (!accountId || accountId.includes("/")) error("invalid-argument", "Conta inválida.");
    const ref = db.collection("financeiro_contas").doc(accountId);
    const snap = await (transaction ? transaction.get(ref) : ref.get());
    if (!snap.exists) error("not-found", "Conta financeira não encontrada.");
    const account = { id: accountId, ...snap.data() };
    if (text(account.clientePlataformaId) !== tenantId) error("permission-denied", "Conta fora da empresa atual.");
    return account;
  }
  function notifyRef(uid, eventId) { return db.collection("notificacoes").doc(`v272_${idSafe(eventId)}_${idSafe(uid)}`); }
  function notification(tenantId, uid, data = {}) {
    if (!uid) return null;
    return {
      clientePlataformaId: tenantId, destinatarioAuthUid: uid, usuarioAuthUid: uid, usuarioUid: uid,
      tipo: data.tipo || "FINANCEIRO", titulo: data.titulo || "Controle Financeiro", mensagem: data.mensagem || "Existe uma atualização financeira.",
      prioridade: data.prioridade || "NORMAL", origemModulo: "FINANCEIRO_EMPRESARIAL", entidadeTipo: data.entidadeTipo || "CONTA", entidadeId: data.entidadeId || "",
      rota: data.rota || { tela:"financeiro", aba:"contas", entidadeId:data.entidadeId || "" }, lida:false, naLixeira:false,
      criadoEmTexto: nowText(), criadoEm: ts()
    };
  }
  async function approvers(tx, tenantId) {
    const snap = await tx.get(db.collection("usuarios").where("clientePlataformaId", "==", tenantId).limit(1000));
    const targets = snap.docs.map(doc => ({ id:doc.id, ...doc.data() })).filter(u => active(u) && canApprove(u))
      .map(u => text(u.authUid || u.id)).filter(Boolean);
    if (targets.length > 497) error("resource-exhausted", "Muitos aprovadores para registrar uma solicitação atômica.");
    return [...new Set(targets)];
  }
  function notifyApprovers(tx, targets, tenantId, requestId, title, message) {
    targets.forEach(uid => tx.set(notifyRef(uid, `${requestId}_approval`), notification(tenantId, uid, {
      tipo:"FINANCEIRO_APROVACAO", titulo:title, mensagem:message, entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId,
      rota:{tela:"financeiro",aba:"aprovacoes",entidadeId:requestId} }), { merge:true }));
  }

  async function requestAssignment(data, context) {
    const { uid, user, tenantId } = await session(context);
    if (!canEdit(user)) error("permission-denied", "Sem permissão para atribuir lançamento.");
    const nonce = db.collection("financeiro_solicitacoes").doc().id, now = Date.now();
    return db.runTransaction(async tx => {
      const account = await accountById(data?.contaId, tenantId, tx);
      const target = await targetUser(data?.responsavelAuthUid, tenantId, tx);
      const targetUid = text(target.authUid || target.id);
      if (targetUid === uid) {
        tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelAuthUid:uid, responsavelNome:text(target.nome || target.nomeCompleto || target.email), responsavelSolicitadoAuthUid:"", responsavelSolicitadoNome:"", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
        return { ok:true, aprovado:true };
      }
      const targets = await approvers(tx, tenantId);
      const requestId = `fa_${idSafe(account.id)}_${now}_${nonce}`;
      const request = {
        clientePlataformaId:tenantId, tipo:"ATRIBUICAO", status:"PENDENTE", contaId:account.id,
        solicitanteAuthUid:uid, solicitanteNome:text(user.nome || user.nomeCompleto || user.email),
        responsavelAtualAuthUid:text(account.responsavelAuthUid || account.criadoPorAuthUid), responsavelAtualNome:text(account.responsavelNome || account.criadoPorNome),
        responsavelNovoAuthUid:targetUid, responsavelNovoNome:text(target.nome || target.nomeCompleto || target.email),
        criadoEmTexto:nowText(), criadoEm:ts(), atualizadoEmTexto:nowText(), atualizadoEm:ts()
      };
      tx.set(db.collection("financeiro_solicitacoes").doc(requestId), request);
      tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelSolicitadoAuthUid:targetUid, responsavelSolicitadoNome:request.responsavelNovoNome, atribuicaoStatus:"PENDENTE_APROVACAO", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
      notifyApprovers(tx, targets, tenantId, requestId, "Aprovação financeira pendente", `${request.solicitanteNome} solicitou atribuição de ${account.descricao || "uma conta"} para ${request.responsavelNovoNome}.`);
      return { ok:true, aprovado:false, solicitacaoId:requestId };
    });
  }

  const EDIT_FIELDS = new Set(["tipoMovimento","descricao","empresaId","empresaNome","fornecedorId","fornecedorNome","categoriaId","categoriaNome","centroCustoId","centroCustoNome","vencimento","competencia","formaPagamentoPrevista","bancoContaId","linhaDigitavel","chavePix","observacao","valorCentavos"]);
  function safePatch(patch = {}) {
    const out = {}; Object.entries(patch || {}).forEach(([key,value]) => { if (EDIT_FIELDS.has(key)) out[key] = typeof value === "string" ? text(value) : value; });
    if (("categoriaId" in out || "categoriaNome" in out) && !text(out.categoriaId) && !text(out.categoriaNome)) error("invalid-argument", "Categoria é obrigatória.");
    if (out.tipoMovimento && !["PAGAR","RECEBER"].includes(norm(out.tipoMovimento))) error("invalid-argument", "Tipo de lançamento inválido.");
    if (out.valorCentavos !== undefined && (!Number.isInteger(Number(out.valorCentavos)) || Number(out.valorCentavos) <= 0)) error("invalid-argument", "Valor inválido.");
    return out;
  }
  function sameBusinessDay(iso) { return text(iso).slice(0,10) === core.hojeSP(); }

  async function requestChange(data, context) {
    const { uid, user, tenantId } = await session(context); if (!canEdit(user)) error("permission-denied", "Sem permissão para alterar lançamento.");
    const requestType = norm(data?.tipo || "EDICAO"), safe = safePatch(data?.patch || {});
    const isCancellation = ["CANCELAMENTO","EXCLUSAO"].includes(requestType);
    if (!isCancellation && !Object.keys(safe).length) error("invalid-argument", "Nenhuma alteração válida informada.");
    const now = Date.now(), nonce = db.collection("financeiro_solicitacoes").doc().id;
    return db.runTransaction(async tx => {
      const account = await accountById(data?.contaId, tenantId, tx);
      const patch = { ...safe }; // reconstruir após cada retry da transação
      if (["PAGA","PAGO","CANCELADA"].includes(norm(account.status))) error("failed-precondition", "Lançamento efetivado ou cancelado não pode ser editado.");
      if (isCancellation && Number(account.valorPagoCentavos || 0) > 0) error("failed-precondition", "Lançamento com pagamento não pode ser cancelado.");
      const isCreator = text(account.criadoPorAuthUid) === uid;
      if (isCreator && sameBusinessDay(account.criadoEmTexto)) {
        if (!isCancellation && patch.valorCentavos !== undefined) {
          const paid = Number(account.valorPagoCentavos || 0);
          if (Number(patch.valorCentavos) < paid) error("failed-precondition", "Valor não pode ser menor que o já pago.");
          patch.saldoCentavos = Number(patch.valorCentavos) - paid;
        }
        const direct = isCancellation
          ? {status:"CANCELADA",statusV27:"CANCELADA",motivoCancelamento:text(data?.motivo || "Cancelamento pelo criador no mesmo dia"),canceladoPorAuthUid:uid,canceladoEm:ts(),canceladoEmTexto:nowText(),atualizadoEm:ts(),atualizadoEmTexto:nowText()}
          : { ...patch, atualizadoEm:ts(), atualizadoEmTexto:nowText() };
        tx.set(db.collection("financeiro_contas").doc(account.id),direct,{merge:true});
        tx.set(db.collection("financeiro_auditoria").doc(), { clientePlataformaId:tenantId, acao:isCancellation?"CANCELAR_CONTA_MESMO_DIA":"EDITAR_CONTA_MESMO_DIA", entidadeTipo:"CONTA", entidadeId:account.id, antes:account, depois:{...account,...direct}, usuarioAuthUid:uid, usuarioNome:text(user.nome || user.email), criadoEmTexto:nowText(), criadoEm:ts() });
        return { ok:true, aprovado:true };
      }
      const targets = await approvers(tx, tenantId);
      const requestId = `fe_${idSafe(account.id)}_${now}_${nonce}`;
      const request = { clientePlataformaId:tenantId, tipo:requestType, status:"PENDENTE", contaId:account.id, patch, motivo:text(data?.motivo), solicitanteAuthUid:uid, solicitanteNome:text(user.nome || user.email), criadoEmTexto:nowText(), criadoEm:ts(), atualizadoEmTexto:nowText(), atualizadoEm:ts() };
      tx.set(db.collection("financeiro_solicitacoes").doc(requestId),request);
      notifyApprovers(tx, targets, tenantId, requestId, "Alteração financeira pendente", `${request.solicitanteNome} solicitou alteração em ${account.descricao || "um lançamento"}.`);
      return { ok:true, aprovado:false, solicitacaoId:requestId };
    });
  }

  async function decide(data, context) {
    const { uid, user, tenantId } = await session(context); if (!canApprove(user)) error("permission-denied", "Usuário sem permissão de aprovação financeira.");
    const requestId = text(data?.solicitacaoId); if (!requestId || requestId.includes("/")) error("invalid-argument", "Solicitação inválida.");
    const decision = norm(data?.decisao); if (!["APROVAR","REJEITAR"].includes(decision)) error("invalid-argument", "Decisão inválida.");
    const reason = text(data?.motivo); if (decision === "REJEITAR" && reason.length < 3) error("invalid-argument", "Informe o motivo da rejeição.");
    const ref = db.collection("financeiro_solicitacoes").doc(requestId);
    return db.runTransaction(async tx => {
      const snap = await tx.get(ref); if (!snap.exists) error("not-found", "Solicitação não encontrada.");
      const req = { id:requestId, ...snap.data() }; if (text(req.clientePlataformaId) !== tenantId) error("permission-denied", "Solicitação fora da empresa atual."); if (norm(req.status) !== "PENDENTE") error("failed-precondition", "Solicitação já foi decidida.");
      const account = await accountById(req.contaId, tenantId, tx);
      const assigned = decision==="APROVAR" && norm(req.tipo)==="ATRIBUICAO" ? await targetUser(req.responsavelNovoAuthUid,tenantId,tx) : null;
      const requestActor = req.solicitanteAuthUid?await userByUid(req.solicitanteAuthUid,tx):null;
      let pagamentoAprovado = null;
      const retroativo = norm(req.tipo) === "PAGAMENTO_RETROATIVO";
      if (retroativo && decision === "REJEITAR") {
        const aplicado = await tx.get(db.collection("financeiro_pagamentos").where("aprovacaoSolicitacaoId", "==", requestId).limit(1));
        if (!aplicado.empty) error("failed-precondition", "Já existe uma baixa vinculada. Confira a solicitação antes de rejeitar.");
      }
      if (decision === "APROVAR" && retroativo) {
        if (text(req.pagamentoEntrada?.contaId) !== text(req.contaId)) error("failed-precondition", "Conta da baixa não corresponde à solicitação.");
        if (!pagamentosFinanceirosEmpresariais?.registrarPagamentoAprovado) error("failed-precondition", "Serviço de pagamento aprovado indisponível.");
        pagamentoAprovado = await pagamentosFinanceirosEmpresariais.registrarPagamentoAprovado(req.pagamentoEntrada || {}, context, {
          transaction:tx, aprovacaoSolicitacaoId:requestId, solicitanteOriginalAuthUid:text(req.solicitanteAuthUid), solicitanteOriginalNome:text(req.solicitanteNome),
          aprovadoPorAuthUid:uid, aprovadoPorNome:text(user.nome || user.nomeCompleto || user.email)
        });
      }
      if (decision === "APROVAR") {
        if (norm(req.tipo) === "ATRIBUICAO") tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelAuthUid:req.responsavelNovoAuthUid, responsavelNome:req.responsavelNovoNome, responsavelSolicitadoAuthUid:"", responsavelSolicitadoNome:"", atribuicaoStatus:"APROVADA", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
        else if (["CANCELAMENTO","EXCLUSAO"].includes(norm(req.tipo))) {
          if(Number(account.valorPagoCentavos||0)>0)error("failed-precondition","Lançamento com pagamento não pode ser cancelado.");
          tx.set(db.collection("financeiro_contas").doc(account.id),{status:"CANCELADA",statusV27:"CANCELADA",motivoCancelamento:text(req.motivo||"Cancelamento aprovado"),canceladoPorAuthUid:uid,canceladoEm:ts(),canceladoEmTexto:nowText(),atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
        } else if (norm(req.tipo) === "PAGAMENTO_RETROATIVO") {
          // O pagamento foi preparado na mesma transação pelo serviço acima.
        } else {
          const patch = safePatch(req.patch || {}); if (patch.valorCentavos !== undefined) { const paid=Number(account.valorPagoCentavos||0); if(Number(patch.valorCentavos)<paid) error("failed-precondition","Valor não pode ser menor que o já pago."); patch.saldoCentavos=Number(patch.valorCentavos)-paid; }
          tx.set(db.collection("financeiro_contas").doc(account.id), { ...patch, atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
        }
      } else if (norm(req.tipo) === "ATRIBUICAO") tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelSolicitadoAuthUid:"", responsavelSolicitadoNome:"", atribuicaoStatus:"REJEITADA", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
      tx.set(ref, { status:decision === "APROVAR" ? "APROVADA" : "REJEITADA", decisaoPorAuthUid:uid, decisaoPorNome:text(user.nome || user.email), motivoDecisao:reason, pagamentoId:text(pagamentoAprovado?.pagamentoId), decididoEmTexto:nowText(), decididoEm:ts(), atualizadoEmTexto:nowText(), atualizadoEm:ts() }, { merge:true });
      const requester = text(req.solicitanteAuthUid); if (requester && requestActor && active(requestActor) && text(requestActor.clientePlataformaId)===tenantId) tx.set(notifyRef(requester, `${requestId}_decision`), notification(tenantId, requester, canRead(requestActor)?{ tipo:decision === "APROVAR" ? "FINANCEIRO_APROVADO" : "FINANCEIRO_REJEITADO", titulo:decision === "APROVAR" ? "Solicitação aprovada" : "Solicitação rejeitada", mensagem:decision === "APROVAR" ? `A solicitação sobre ${account.descricao || "o lançamento"} foi aprovada.` : `A solicitação foi rejeitada: ${reason}`, entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId }:{tipo:"COMPROMISSO_ATUALIZADO",titulo:"Compromisso atualizado",mensagem:"Uma solicitação foi atualizada. Consulte o responsável da empresa.",entidadeTipo:"COMPROMISSO",rota:{}}), { merge:false });
      if (assigned) tx.set(notifyRef(req.responsavelNovoAuthUid, `${requestId}_assigned`), notification(tenantId, req.responsavelNovoAuthUid, canRead(assigned)?{ tipo:"FINANCEIRO_ATRIBUIDO", titulo:"Lançamento atribuído a você", mensagem:"Existe um compromisso sob sua responsabilidade.", entidadeId:account.id }:{tipo:"COMPROMISSO_ATRIBUIDO",titulo:"Compromisso atribuído",mensagem:"Você tem um compromisso atribuído. Consulte o responsável da empresa.",entidadeTipo:"COMPROMISSO",rota:{}}), { merge:false });
      tx.set(db.collection("financeiro_auditoria").doc(`audit_${idSafe(requestId)}_${Date.now()}`), { clientePlataformaId:tenantId, acao:`SOLICITACAO_${decision}`, entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId, antes:req, depois:{...req,status:decision === "APROVAR" ? "APROVADA" : "REJEITADA"}, usuarioAuthUid:uid, usuarioNome:text(user.nome || user.email), criadoEmTexto:nowText(), criadoEm:ts() });
      return { ok:true, status:decision === "APROVAR" ? "APROVADA" : "REJEITADA" };
    });
  }

  async function reversePayment(data, context) {
    const { uid, user, tenantId } = await session(context); if (!canReverse(user)) error("permission-denied", "Somente Gerente ou Master Local pode estornar pagamento.");
    const paymentId = text(data?.pagamentoId), reason = text(data?.motivo); if (!paymentId || paymentId.includes("/")) error("invalid-argument", "Pagamento inválido."); if (reason.length < 3) error("invalid-argument", "Motivo do estorno é obrigatório.");
    const paymentRef = db.collection("financeiro_pagamentos").doc(paymentId); let result;
    await db.runTransaction(async tx => {
      const paySnap = await tx.get(paymentRef); if (!paySnap.exists) error("not-found", "Pagamento não encontrado."); const pay = paySnap.data(); if (text(pay.clientePlataformaId) !== tenantId) error("permission-denied", "Pagamento fora da empresa atual."); if (pay.estornado === true) error("failed-precondition", "Pagamento já foi estornado.");
      const accountRef = db.collection("financeiro_contas").doc(text(pay.contaId)); const accSnap = await tx.get(accountRef); if (!accSnap.exists) error("not-found", "Conta vinculada não encontrada."); const account=accSnap.data(); if(text(account.clientePlataformaId)!==tenantId)error("permission-denied","Conta fora da empresa atual.");
      const linkedId=text(pay.saldoReprogramadoContaId); let linked=null, linkedRef=null; if(linkedId){linkedRef=db.collection("financeiro_contas").doc(linkedId);const linkedSnap=await tx.get(linkedRef);if(linkedSnap.exists){linked=linkedSnap.data();if(Number(linked.valorPagoCentavos||0)>0)error("failed-precondition","O saldo reprogramado já recebeu pagamento e precisa ser tratado antes do estorno.");}}
      const amount=Number(pay.valorPagoCentavos||0), paidAfter=Math.max(0,Number(account.valorPagoCentavos||0)-amount); const balanceBefore=Number(pay.valorPrevistoSaldoCentavos||0); const restoredBalance=Math.max(balanceBefore, Number(account.saldoCentavos||0)+amount); const status=paidAfter>0?"PARCIALMENTE_PAGA":"A_VENCER";
      tx.set(accountRef,{valorPagoCentavos:paidAfter,saldoCentavos:restoredBalance,status,statusV27:paidAfter>0?"PAGAMENTO_PARCIAL":"AGUARDANDO_VENCIMENTO",atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
      if(linkedRef&&linked)tx.set(linkedRef,{status:"CANCELADA",statusV27:"CANCELADA",motivoCancelamento:`Estorno do pagamento ${paymentId}`,canceladoPorAuthUid:uid,canceladoEm:ts(),canceladoEmTexto:nowText(),atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
      tx.set(paymentRef,{estornado:true,status:"ESTORNADO",motivoEstorno:reason,estornadoPorAuthUid:uid,estornadoPorNome:text(user.nome||user.email),estornadoEm:ts(),estornadoEmTexto:nowText(),atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
      result={contaId:text(pay.contaId),saldoCentavos:restoredBalance,status};
      tx.set(db.collection("financeiro_auditoria").doc(),{clientePlataformaId:tenantId,acao:"ESTORNAR_PAGAMENTO",entidadeTipo:"PAGAMENTO",entidadeId:paymentId,depois:{...result,motivo:reason},usuarioAuthUid:uid,usuarioNome:text(user.nome||user.email),criadoEmTexto:nowText(),criadoEm:ts()});
    });
    return {ok:true,...result};
  }

  return { listarResponsaveis:listAssignedUsers, solicitarAtribuicao:requestAssignment, solicitarAlteracao:requestChange, decidirSolicitacao:decide, estornarPagamento:reversePayment };
}

module.exports = { criarFluxosFinanceirosV27 };
