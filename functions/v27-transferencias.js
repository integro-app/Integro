"use strict";
const core=require("./financial-core");
const crypto=require("node:crypto");
function criarTransferenciasV27({admin,functions,db}){
  const text=core.texto,norm=core.normalizarStatus,ts=()=>admin.firestore.FieldValue.serverTimestamp(),now=()=>new Date().toISOString();
  const err=(c,m)=>{throw new functions.https.HttpsError(c,m);};
  const role=u=>{
    const tipo=norm(u.tipoUsuario);
    // Contas de uma empresa usam tipo genérico e cargo operacional persistido.
    return !tipo || tipo === "USUARIO_CLIENTE"
      ? norm(u.cargoChave || u.perfil || u.cargo)
      : tipo;
  };
  const active=u=>u&&u.acessoLiberado===true&&!["INATIVO","BLOQUEADO","SUSPENSO"].includes(norm(u.status));
  const ids=u=>[u?.id,u?.authUid,u?.uid,u?.usuarioId].filter(Boolean).map(String);
  const teamIds=u=>[...(Array.isArray(u?.equipeIds)?u.equipeIds:[]),...(Array.isArray(u?.equipesIds)?u.equipesIds:[]),u?.equipeId].filter(Boolean).map(String);
  async function userByUid(uid, tx = null) {
    if (!text(uid)) return null;
    const ref = db.collection("usuarios").doc(uid);
    const snap = tx ? await tx.get(ref) : await ref.get();
    if (snap.exists) return { ...snap.data(), id: snap.id };
    const query = db.collection("usuarios").where("authUid", "==", uid).limit(1);
    const found = tx ? await tx.get(query) : await query.get();
    return found.empty ? null : { ...found.docs[0].data(), id: found.docs[0].id };
  }
  async function session(ctx, tx = null) {const uid=text(ctx?.auth?.uid);if(!uid)err("unauthenticated","Sessão não autenticada.");const u=await userByUid(uid,tx);if(!active(u)||text(u.authUid||uid)!==uid)err("permission-denied","Usuário sem acesso.");const tenant=text(u.clientePlataformaId);if(!tenant)err("failed-precondition","Empresa não identificada.");return{uid,u,tenant};}
  async function targetUser(uid,tenant,tx = null){const u=await userByUid(text(uid),tx);if(!active(u)||text(u.clientePlataformaId)!==tenant)err("failed-precondition","Responsável de destino inválido.");return u;}
  function canManager(u){return["MASTER_LOCAL","GERENTE"].includes(role(u));}
  function canSupervisor(u){return role(u)==="SUPERVISOR";}
  function notification(tenant,uid,data){return{clientePlataformaId:tenant,destinatarioAuthUid:uid,usuarioAuthUid:uid,usuarioUid:uid,tipo:data.tipo,titulo:data.titulo,mensagem:data.mensagem,prioridade:"NORMAL",origemModulo:"CLIENTES",entidadeTipo:data.entidadeTipo||"CARTEIRA",entidadeId:data.entidadeId||"",rota:data.rota||{tela:"clientes",aba:"clientes"},lida:false,naLixeira:false,criadoEmTexto:now(),criadoEm:ts()};}
  function notify(uid, tenant, key, data, tx) {
    if (!uid) return;
    const id = "tr_" + crypto.createHash("sha256").update(JSON.stringify([tenant, uid, key])).digest("hex");
    tx.create(db.collection("notificacoes").doc(id), notification(tenant, uid, data));
  }
  async function client(id,tenant){const s=await db.collection("clientes_operacionais").doc(text(id)).get();if(!s.exists)err("not-found","Cliente não encontrado.");const c={id:s.id,...s.data()};if(text(c.clientePlataformaId)!==tenant)err("permission-denied","Cliente fora da empresa.");return c;}
  async function lead(id,tenant){const s=await db.collection("indicacoes").doc(text(id)).get();if(!s.exists)err("not-found","Lead não encontrado.");const l={id:s.id,...s.data()};if(text(l.clientePlataformaId)!==tenant)err("permission-denied","Lead fora da empresa.");return l;}
  function responsibleUid(item){return text(item.vendedorAuthUid||item.vendedorUid||item.responsavelAuthUid||item.vendedorId);}
  async function applyClientTransfer({item,source,dest,actor,tenant,reason,batch}){if(item.recuperacaoCreditoId)err("failed-precondition","Cliente em Recuperação de Crédito.");const destUid=text(dest.authUid||dest.id),sourceUid=text(source?.authUid||source?.id||responsibleUid(item)),equipe=teamIds(dest)[0]||"";
    const devolvido=["AGUARDANDO_REDISTRIBUICAO","RETORNADO_LEADS","DEVOLVIDA"].includes(norm(item.statusAtendimento));
    batch.set(db.collection("clientes_operacionais").doc(item.id),{...(devolvido?{statusAtendimento:"AGUARDANDO_ATENDIMENTO"}:{}),vendedorAuthUid:destUid,vendedorUid:destUid,vendedorId:destUid,responsavelAuthUid:destUid,responsavelNome:text(dest.nome||dest.nomeCompleto||dest.email),vendedorNome:text(dest.nome||dest.nomeCompleto||dest.email),equipeId:equipe,transferidoDeAuthUid:sourceUid,transferidoParaAuthUid:destUid,transferidoEm:ts(),transferidoEmTexto:now(),transferidoPorAuthUid:text(actor.authUid||actor.id),motivoTransferencia:reason,seloTransferidoAte:core.adicionarDiasISO(core.hojeSP(),1),atualizadoEm:ts()},{merge:true});}
  async function applyLeadTransfer({item,source,dest,actor,reason,batch}){const destUid=text(dest.authUid||dest.id),equipe=teamIds(dest)[0]||"";batch.set(db.collection("indicacoes").doc(item.id),{vendedorAuthUid:destUid,vendedorDestinoAuthUid:destUid,vendedorUid:destUid,vendedorId:destUid,vendedorDestinoId:dest.id||destUid,vendedorNome:text(dest.nome||dest.email),vendedorDestinoNome:text(dest.nome||dest.email),equipeDestinoId:equipe,transferidoDeAuthUid:text(source?.authUid||source?.id||responsibleUid(item)),transferidoParaAuthUid:destUid,transferidoEm:ts(),transferidoEmTexto:now(),transferidoPorAuthUid:text(actor.authUid||actor.id),motivoTransferencia:reason,atualizadoEm:ts()},{merge:true});}

  async function transfer(data, ctx) {
    const { uid: initialUid, tenant } = await session(ctx);
    const type = norm(data?.tipo), itemId = text(data?.itemId), reason = text(data?.motivo);
    if (reason.length < 3) err("invalid-argument", "Motivo da transferência é obrigatório.");
    if (!["CLIENTE", "LEAD"].includes(type) || !itemId || itemId.includes("/"))
      err("invalid-argument", "Tipo ou item de transferência inválido.");
    const operationId = text(data?.operacaoId);
    if (operationId && !/^[A-Za-z0-9_-]{1,128}$/.test(operationId))
      err("invalid-argument", "Identificador da transferência inválido.");
    const collection = type === "CLIENTE" ? "clientes_operacionais" : "indicacoes";
    const itemRef = db.collection(collection).doc(itemId);
    const initial = type === "CLIENTE" ? await client(itemId, tenant) : await lead(itemId, tenant);
    const requestRef = db.collection("transferencias_solicitacoes").doc();
    const logs = db.collection("logs");
    const operationKey = operationId ? crypto.createHash("sha256").update(JSON.stringify([tenant, initialUid, operationId])).digest("hex") : "";
    const logRef = operationKey ? logs.doc("transfer_" + operationKey) : logs.doc();
    return db.runTransaction(async tx => {
      const { uid, u, tenant: currentTenant } = await session(ctx, tx);
      if (currentTenant !== tenant) err("permission-denied", "Empresa alterada durante a transferência.");
      const itemSnap = await tx.get(itemRef);
      if (!itemSnap.exists) err("not-found", "Item não encontrado.");
      const item = { ...itemSnap.data(), id: itemSnap.id };
      if (text(item.clientePlataformaId) !== tenant) err("permission-denied", "Item fora da empresa.");
      const dest = await targetUser(data?.destinoAuthUid, tenant, tx);
      const source = await userByUid(responsibleUid(item), tx);
      const destUid = text(dest.authUid || dest.id);
      const previous = operationId ? await tx.get(logRef) : null;
      if (source && text(source.clientePlataformaId) !== tenant)
        err("failed-precondition", "Responsável de origem fora da empresa.");
      if (!canManager(u) && !canSupervisor(u))
        err("permission-denied", "Transferência exige Gerente, Master Local ou Supervisor autorizado.");
      if (canSupervisor(u)) {
        const itemTeam = text(item.equipeId || item.equipeDestinoId);
        const sourceTeams = itemTeam ? [itemTeam] : teamIds(source || {});
        const own = teamIds(u);
        if (!own.some(team => sourceTeams.includes(team)) ||
            (type === "LEAD" && !own.some(team => teamIds(dest).includes(team))))
          err("permission-denied", "Supervisor só transfere itens da própria equipe.");
      }
      if (previous?.exists) {
        const prior = previous.data();
        if (prior.operacaoTipo !== type || prior.entidadeId !== itemId || prior.destinoAuthUid !== destUid || prior.motivo !== reason)
          err("already-exists", "Identificador já usado em outra transferência.");
        return { ok: true, pendente: Boolean(prior.solicitacaoId),
          ...(prior.solicitacaoId ? { solicitacaoId: prior.solicitacaoId } : {}), jaProcessada: true };
      }
      if (destUid === responsibleUid(item)) return { ok: true, pendente: false, jaProcessada: true };
      if (responsibleUid(initial) !== responsibleUid(item))
        err("failed-precondition", "O responsável de origem mudou. Atualize a carteira antes de transferir.");
      if (type === "CLIENTE" && canSupervisor(u)) {
        const managers = await tx.get(db.collection("usuarios").where("clientePlataformaId", "==", tenant).limit(1001));
        if (managers.docs.length > 1000) err("resource-exhausted", "Lista de gestores excede o limite seguro de transferência.");
        const recipients = managers.docs.map(doc => ({ ...doc.data(), id: doc.id })).filter(user => active(user) && canManager(user));
        const req = {
          clientePlataformaId: tenant, tipo: "TRANSFERENCIA_CLIENTE", status: "PENDENTE", itemId,
          origemAuthUid: responsibleUid(item), destinoAuthUid: destUid, destinoNome: text(dest.nome || dest.email),
          solicitanteAuthUid: uid, solicitanteNome: text(u.nome || u.email), motivo: reason,
          criadoEmTexto: now(), criadoEm: ts(), atualizadoEmTexto: now(), atualizadoEm: ts()
        };
        tx.create(requestRef, req);
        tx.create(logRef, {
          tipoAcao: "SOLICITAR_TRANSFERENCIA_CLIENTE", operacaoTipo: type, clientePlataformaId: tenant,
          usuarioId: uid, entidadeId: itemId, destinoAuthUid: destUid, motivo: reason,
          solicitacaoId: requestRef.id, criadoEm: ts()
        });
        recipients.forEach(manager => notify(text(manager.authUid || manager.id), tenant, requestRef.id + "_approval", {
          tipo: "TRANSFERENCIA_APROVACAO", titulo: "Transferência de cliente pendente",
          mensagem: req.solicitanteNome + " solicitou transferência de cliente.",
          entidadeTipo: "SOLICITACAO_TRANSFERENCIA", entidadeId: requestRef.id,
          rota: { tela: "configuracoes", aba: "usuarios", acao: "TRANSFERENCIAS" }
        }, tx));
        return { ok: true, pendente: true, solicitacaoId: requestRef.id };
      }
      if (type === "CLIENTE") await applyClientTransfer({ item, source, dest, actor: u, tenant, reason, batch: tx });
      else await applyLeadTransfer({ item, source, dest, actor: u, reason, batch: tx });
      tx.create(logRef, {
        tipoAcao: "TRANSFERENCIA_" + type, operacaoTipo: type, clientePlataformaId: tenant, usuarioId: uid,
        entidadeId: itemId, origemAuthUid: responsibleUid(item), destinoAuthUid: destUid, motivo: reason, criadoEm: ts()
      });
      notify(destUid, tenant, logRef.id, {
        tipo: "TRANSFERENCIA_RECEBIDA", titulo: "Transferido para você",
        mensagem: (type === "CLIENTE" ? "Um cliente" : "Um lead") + " foi transferido para você.", entidadeId: itemId
      }, tx);
      notify(text(source?.authUid || source?.id), tenant, logRef.id + "_source", {
        tipo: "TRANSFERENCIA_REALIZADA", titulo: "Responsabilidade transferida",
        mensagem: (type === "CLIENTE" ? "Um cliente" : "Um lead") + " saiu da sua carteira.", entidadeId: itemId
      }, tx);
      return { ok: true, pendente: false };
    });
  }

  async function decide(data, ctx) {
    const id = text(data?.solicitacaoId), decision = norm(data?.decisao), reason = text(data?.motivo);
    if (!id || id.includes("/") || !["APROVAR", "REJEITAR"].includes(decision))
      err("invalid-argument", "Solicitação ou decisão inválida.");
    if (decision === "REJEITAR" && reason.length < 3) err("invalid-argument", "Informe o motivo.");
    const ref = db.collection("transferencias_solicitacoes").doc(id);
    const logRef = db.collection("logs").doc();
    const status = decision === "APROVAR" ? "APROVADA" : "REJEITADA";
    return db.runTransaction(async tx => {
      const { uid, u, tenant } = await session(ctx, tx);
      if (!canManager(u)) err("permission-denied", "Somente Gerente ou Master Local aprova transferência de cliente.");
      const snap = await tx.get(ref);
      if (!snap.exists) err("not-found", "Solicitação não encontrada.");
      const req = snap.data();
      if (text(req.clientePlataformaId) !== tenant) err("permission-denied", "Solicitação fora da empresa.");
      if (norm(req.status) === status) return { ok: true, status, jaProcessada: true };
      if (norm(req.status) !== "PENDENTE") err("failed-precondition", "Solicitação já decidida.");
      let item, source, dest;
      if (decision === "APROVAR") {
        const itemSnap = await tx.get(db.collection("clientes_operacionais").doc(text(req.itemId)));
        if (!itemSnap.exists) err("not-found", "Cliente não encontrado.");
        item = { ...itemSnap.data(), id: itemSnap.id };
        if (text(item.clientePlataformaId) !== tenant) err("permission-denied", "Cliente fora da empresa.");
        if (responsibleUid(item) !== text(req.origemAuthUid))
          err("failed-precondition", "O responsável de origem mudou. Solicite uma nova transferência.");
        source = await userByUid(req.origemAuthUid, tx);
        dest = await targetUser(req.destinoAuthUid, tenant, tx);
        if (source && text(source.clientePlataformaId) !== tenant)
          err("failed-precondition", "Responsável de origem fora da empresa.");
      }
      if (decision === "APROVAR")
        await applyClientTransfer({ item, source, dest, actor: u, tenant, reason: req.motivo, batch: tx });
      tx.set(ref, {
        status, decisaoPorAuthUid: uid, decisaoPorNome: text(u.nome || u.email), motivoDecisao: reason,
        decididoEmTexto: now(), decididoEm: ts(), atualizadoEmTexto: now(), atualizadoEm: ts()
      }, { merge: true });
      tx.create(logRef, {
        tipoAcao: "TRANSFERENCIA_" + decision, clientePlataformaId: tenant, usuarioId: uid,
        entidadeId: req.itemId, solicitacaoId: id, origemAuthUid: req.origemAuthUid,
        destinoAuthUid: req.destinoAuthUid, motivo: reason || req.motivo, criadoEm: ts()
      });
      notify(req.solicitanteAuthUid, tenant, id + "_decision", {
        tipo: "TRANSFERENCIA_" + decision, titulo: decision === "APROVAR" ? "Transferência aprovada" : "Transferência rejeitada",
        mensagem: decision === "APROVAR" ? "A transferência solicitada foi executada." : "Transferência rejeitada: " + reason,
        entidadeTipo: "SOLICITACAO_TRANSFERENCIA", entidadeId: id
      }, tx);
      if (decision === "APROVAR") {
        notify(req.destinoAuthUid, tenant, id + "_dest", {
          tipo: "TRANSFERENCIA_RECEBIDA", titulo: "Transferido para você",
          mensagem: "Um cliente foi transferido para sua carteira.", entidadeId: req.itemId
        }, tx);
        const origemUid = text(source?.authUid || source?.id);
        if (origemUid && origemUid !== text(req.destinoAuthUid) && origemUid !== text(req.solicitanteAuthUid)) {
          notify(origemUid, tenant, id + "_source", {
            tipo: "TRANSFERENCIA_REALIZADA", titulo: "Responsabilidade transferida",
            mensagem: "Um cliente saiu da sua carteira após aprovação da transferência.", entidadeId: req.itemId
          }, tx);
        }
      }
      return { ok: true, status };
    });
  }
  return{transferir:transfer,decidir:decide};
}
module.exports={criarTransferenciasV27};
