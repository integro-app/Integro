"use strict";
const { exigirEmpresaOperacional, prazoTesteEmpresaSessao } = require("./company-access");

const crypto = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");
const { persistNotification } = require("./notification-core");

function criarAdministracaoV27({ admin, functions, db }) {
  const serverTimestamp = () => FieldValue.serverTimestamp();
  const nowMs = () => Date.now();
  const text = value => String(value ?? "").trim();
  const upper = value => text(value).toUpperCase();
  const lower = value => text(value).toLowerCase();

  function error(code, message, details) {
    throw new functions.https.HttpsError(code, message, details);
  }

  async function userProfile(uid) {
    if (!uid) return null;
    const direct = await db.collection("usuarios").doc(uid).get();
    if (direct.exists) return direct.data().authUid === uid ? { ...direct.data(), id: direct.id } : null;
    const query = await db.collection("usuarios").where("authUid", "==", uid).limit(2).get();
    if (query.docs.length !== 1) return null;
    const doc = query.docs[0];
    return { ...doc.data(), id: doc.id };
  }

  async function userProfileByEmail(email) {
    const normalized = lower(email);
    if (!normalized || !normalized.includes("@")) return null;
    let query = await db.collection("usuarios").where("emailNormalizado", "==", normalized).limit(2).get();
    if (query.empty) query = await db.collection("usuarios").where("email", "==", normalized).limit(2).get();
    if (query.empty) return null;
    const doc = query.docs[0];
    return { ...doc.data(), id: doc.id };
  }

  function tenant(user = {}) {
    return text(user.clientePlataformaId || user.tenantId || user.empresaId);
  }

  function role(user = {}) {
    const values = [user.perfil, user.tipoUsuario, user.cargoChave, user.cargoNome, user.cargo].map(lower);
    if (values.includes("master_global")) return "master_global";
    if (values.includes("usuario_integro")) return "usuario_integro";
    if (values.some(v => v === "master_local" || v.includes("master local"))) return "master_local";
    if (values.some(v => v === "gerente" || v.includes("gerente"))) return "gerente";
    if (values.some(v => v === "supervisor" || v.includes("supervisor"))) return "supervisor";
    if (values.some(v => v === "financeiro" || v.includes("finance"))) return "financeiro";
    if (values.includes("vendedor")) return "vendedor";
    return values.find(Boolean) || "";
  }

  function teams(user = {}) {
    return [...new Set([user.equipeId, ...(user.equipesIds || []), ...(user.equipeIds || [])].filter(Boolean).map(String))];
  }

  function sameTeam(a = {}, b = {}) {
    const bTeams = new Set(teams(b));
    return teams(a).some(id => bTeams.has(id));
  }

  function active(user = {}) {
    return user.excluido !== true && user.ativo !== false && user.acessoLiberado !== false && !["INATIVO", "BLOQUEADO", "SUSPENSO"].includes(upper(user.status || "ATIVO"));
  }

  async function actorContext(context, somenteSessao = false) {
    if (!context.auth?.uid) error("unauthenticated", "Sessão não autenticada.");
    const actor = await userProfile(context.auth.uid);
    if (!actor || !active(actor) || actor.acessoLiberado !== true || text(actor.authUid) !== context.auth.uid) error("permission-denied", "Usuário sem acesso administrativo válido.");
    if (!somenteSessao && tenant(actor)) await exigirEmpresaOperacional({db,functions,usuario:actor,tenantId:tenant(actor)});
    return actor;
  }

  function canManage(actor, target, action = "") {
    if (!actor || !target) return false;
    const matrices = [actor.permissoesCargo, actor.permissoes, actor.permissoesUsuario].filter(Boolean);
    if (matrices.some(permissions => permissions.usuarios === false || permissions["usuarios.ver"] === false ||
        permissions.usuarios?.ver === false || permissions[`usuarios.${action}`] === false || permissions.usuarios?.[action] === false)) return false;
    const r = role(actor), targetRole = role(target);
    if (r === "master_global") return ["master_local", "usuario_integro"].includes(targetRole);
    if (!tenant(actor) || tenant(actor) !== tenant(target) || ["master_global", "usuario_integro"].includes(targetRole)) return false;
    if (r === "master_local") return true;
    if (targetRole === "master_local") return false;
    if (r === "gerente") return targetRole !== "gerente";
    if (r === "supervisor") return !["gerente", "supervisor"].includes(targetRole) && sameTeam(actor, target);
    return false;
  }

  async function currentActor(tx, actor, uid) {
    const snap = await tx.get(db.collection("usuarios").doc(actor.id));
    const current = snap.exists ? { ...snap.data(), id: snap.id } : null;
    if (!current || current.authUid !== uid || !active(current) || current.acessoLiberado !== true || tenant(current) !== tenant(actor) || role(current) !== role(actor)) {
      error("permission-denied", "Acesso alterado. Entre novamente.");
    }
    return current;
  }

  async function managedTarget(tx, actor, target, uid, targetUid, action) {
    const current = await currentActor(tx, actor, uid);
    if (tenant(current)) await exigirEmpresaOperacional({
      db: { collection: name => ({ doc: key => ({ get: () => tx.get(db.collection(name).doc(key)) }) }) },
      functions, usuario: current, tenantId: tenant(current)
    });
    const snap = await tx.get(db.collection("usuarios").doc(target.id));
    const fresh = snap.exists ? { ...snap.data(), id: snap.id } : null;
    if (!fresh || fresh.authUid !== targetUid || !canManage(current, fresh, action)) error("permission-denied", "Acesso administrativo alterado.");
    return fresh;
  }

  async function configForTenant(tenantId) {
    if (!tenantId) return {};
    const snap = await db.collection("configuracoes_empresas").doc(tenantId).get();
    return snap.exists ? snap.data() || {} : {};
  }

  function deviceLabel(data = {}) {
    return {
      tipo: text(data.tipo || data.deviceType || "Navegador").slice(0, 80),
      navegador: text(data.navegador || data.browser).slice(0, 100),
      plataforma: text(data.plataforma || data.platform).slice(0, 100)
    };
  }

  // Fonte única de autorização do caixa: a mesma verificação é usada na
  // criação e na retomada da sessão. Exibir ABERTO em uma tela administrativa
  // não autoriza operação se o documento estiver inativo ou vinculado a outro UID.
  async function exigirCaixaVendedor(actor, uid) {
    if (role(actor) !== "vendedor") return null;
    const tenantId = tenant(actor);
    if (!uid || !tenantId || text(actor.authUid) !== uid)
      error("permission-denied", "Identidade do vendedor ou empresa não confirmada.");

    if (actor.revisaoCaixaId) {
      const revisaoId=text(actor.revisaoCaixaId);
      if(revisaoId.includes("/")) error("failed-precondition","Vínculo de revisão inválido.");
      const snap=await db.collection("caixas").doc(revisaoId).get();
      const caixa=snap.exists?snap.data():null;
      const aliases=[uid,actor.id,actor.usuarioId,actor.vendedorId].map(text);
      if(!caixa||tenant(caixa)!==tenantId||caixa.excluido===true||caixa.revisaoAtiva!==true||
        (caixa.vendedorAuthUid ? text(caixa.vendedorAuthUid)!==uid : !aliases.includes(text(caixa.vendedorId))))
        error("failed-precondition","Não foi possível confirmar a revisão. Solicite conferência ao supervisor.");
      return {caixaId:revisaoId,modoRevisao:true};
    }

    const statusAbertos = ["ABERTO", "REABERTO", "aberto", "reaberto"];
    const consultas = [["vendedorAuthUid", uid]];
    const aliases = [...new Set([actor.id, actor.usuarioId, actor.vendedorId].map(text).filter(Boolean))];
    aliases.forEach(id => consultas.push(["vendedorId", id]));
    const encontrados = new Map();

    for (const [campo, valor] of consultas) {
      const base = db.collection("caixas").where("clientePlataformaId", "==", tenantId)
        .where(campo, "==", valor);
      let docs = [];
      try {
        const snap = await base.where("status", "in", statusAbertos).limit(30).get();
        docs = snap.docs || [];
        if (docs.length === 30)
          error("failed-precondition", "Há caixas abertos demais para conferir o acesso.", { code: "CAIXAS_MULTIPLOS" });
      } catch (erro) {
        if (erro?.details?.code === "CAIXAS_MULTIPLOS") throw erro;
        // Índices legados podem não admitir o filtro por status. Nunca
        // interpretar uma falha de consulta como caixa fechado.
        try {
          let pagina = base.limit(200), paginaNumero = 0;
          while (true) {
            const snap = await pagina.get();
            const lote = snap.docs || [];
            docs.push(...lote.filter(doc => statusAbertos.includes(text(doc.data()?.status))));
            if (lote.length < 200) break;
            if (++paginaNumero >= 20)
              error("unavailable", "Consulta de caixas excedeu o limite de segurança.");
            pagina = base.startAfter(lote[lote.length - 1]).limit(200);
          }
        } catch (falha) {
          if (falha?.code === "unavailable") throw falha;
          error("unavailable", "Não foi possível confirmar o caixa no servidor. Tente novamente.");
        }
      }
      docs.forEach(doc => encontrados.set(doc.id, { ...doc.data(), id: doc.id }));
    }

    const abertos = [...encontrados.values()].filter(caixa =>
      tenant(caixa) === tenantId && ["ABERTO", "REABERTO"].includes(upper(caixa.status)) &&
      caixa.excluido !== true);
    const acessiveis = abertos.filter(caixa => {
      if (caixa.ativo === false) return false;
      const uidPrincipal = text(caixa.vendedorAuthUid);
      const uidLegado = text(caixa.vendedorUid);
      if ((uidPrincipal && uidPrincipal !== uid) || (uidLegado && uidLegado !== uid)) return false;
      if (uidPrincipal || uidLegado) return true;
      return aliases.includes(text(caixa.vendedorId));
    });

    if (acessiveis.length > 1)
      error("failed-precondition", "Há mais de um caixa aberto para este vendedor. Solicite regularização ao supervisor.", { code: "CAIXAS_MULTIPLOS" });
    if (acessiveis.length === 1) return { caixaId: acessiveis[0].id };

    if (abertos.some(caixa => caixa.ativo === false))
      error("failed-precondition", "Existe caixa com status aberto, mas inativo. Solicite conferência ao supervisor.", { code: "CAIXA_INATIVO" });
    if (abertos.length)
      error("failed-precondition", "Existe caixa aberto com vínculo de usuário inconsistente. Solicite conferência ao supervisor.", { code: "CAIXA_VINCULO_INCONSISTENTE" });
    error("failed-precondition", "Caixa fechado. Solicite a abertura ou reabertura ao supervisor para entrar no sistema.", { code: "CAIXA_FECHADO" });
  }

  // Consulta segura antes da sessao V27: alguns tenants legados nao podem
  // ler clientes_plataforma pelo SDK enquanto o token ainda nao esta vinculado.
  // Nunca confia no tenant informado pelo navegador nem concede nova permissao.
  async function consultarAcessoEmpresaLogin(data, context) {
    const actor = await actorContext(context, true);
    const tenantId = tenant(actor);
    const requested = text(data?.tenantId);
    if (requested !== tenantId || requested.includes("/")) error("permission-denied", "Empresa diferente da identidade autenticada.");
    if (["master_global", "usuario_integro"].includes(role(actor))) return { ok: true, acessoRestritoAssinatura: false };
    if (!tenantId || actor.empresaBloqueada === true || actor.acessoEmpresaLiberado === false ||
        ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(upper(actor.clientePlataformaStatus || actor.empresaStatus))) {
      error("permission-denied", "Empresa sem acesso operacional.");
    }
    const snaps = await Promise.all(["clientes_integro", "clientes_plataforma"].map(
      nome => db.collection(nome).doc(tenantId).get()
    ));
    const empresas = snaps.filter(doc => doc.exists).map(doc => doc.data() || {});
    const toMs = value => value?.toMillis ? value.toMillis() : Date.parse(value);
    const now = nowMs();
    for (const company of empresas) {
      if (company.acessoLiberado === false || company.ativo === false ||
          ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(upper(company.status || company.situacao))) {
        error("permission-denied", "Empresa sem acesso operacional.");
      }
      if (company.testeAtivo === true && company.dataFimTeste &&
          (!Number.isFinite(toMs(company.dataFimTeste)) || toMs(company.dataFimTeste) <= now)) {
        error("permission-denied", "Período de teste expirado.");
      }
    }
    const assinaturaBloqueada = empresas.some(company => company.bloqueioAssinaturaEm &&
      toMs(company.bloqueioAssinaturaEm) <= now);
    const perfis = [actor.tipoUsuario, actor.cargoChave].map(lower);
    const podeVerAssinatura = perfis.some(p => ["master_local", "financeiro", "administrativo", "adm"].includes(p)) ||
      actor.responsavelFinanceiro === true || actor.permissoes?.assinatura?.ver === true;
    if (assinaturaBloqueada && !podeVerAssinatura) error("permission-denied", "Empresa sem acesso operacional.");
    return { ok: true, acessoRestritoAssinatura: Boolean(assinaturaBloqueada) };
  }

  async function iniciarSessao(data, context) {
    // Prechecagem somente leitura, anterior ao token de sessao V27. Mantem
    // a callable existente (invoker ja autorizado), sem abrir nova IAM policy.
    if (data?.verificarEmpresa === true) return consultarAcessoEmpresaLogin(data, context);
    const actor = await actorContext(context, true);
    if (actor.trocaSenhaObrigatoria === true) error("failed-precondition", "Altere a senha provisoria antes de acessar os modulos.");
    const uid = context.auth.uid;
    const tenantId = tenant(actor);
    if (!tenantId && !["master_global", "usuario_integro"].includes(lower(actor.tipoUsuario))) error("failed-precondition", "Empresa não identificada.");
    const caixaAcesso = await exigirCaixaVendedor(actor, uid);
    const inactivity = 30;
    if (Number(actor.tentativasLoginFalhas || 0) > 0) {
      await db.collection("usuarios").doc(actor.id || uid).set({ tentativasLoginFalhas:0, ultimaAutenticacaoValidaEm:serverTimestamp() }, { merge:true });
    }
    const requestedId = text(data?.sessionId);
    if (!requestedId || requestedId.length < 12) error("invalid-argument", "Identificador de sessão inválido.");
    const sessionId = crypto.randomBytes(24).toString("base64url");
    const ref = db.collection("sessoes_usuarios").doc(uid);
    const boundSession = text(context.auth.token?.integroSessionId);
    if (boundSession) {
      const previous = await ref.get(), current = previous.exists ? previous.data() : {};
      if (current.sessionId !== boundSession || current.encerrada === true || Number(current.expiresAtMs || 0) <= nowMs()) error("permission-denied", "Sessão inválida. Autentique-se novamente.");
    }
    const bearer = text(context.rawRequest?.headers?.authorization).replace(/^Bearer /i, "");
    if (bearer) await admin.auth().verifyIdToken(bearer, true);
    // Assinar antes da gravação: falha de assinatura não substitui sessão válida.
    const customToken = await admin.auth().createCustomToken(uid, { integroSessionId: sessionId });
    const now = nowMs();
    let expiresAtMs = now + inactivity * 60 * 1000;
    let existing = null;
    await db.runTransaction(async tx => {
      const atual = await currentActor(tx, actor, uid);
      const prazoTeste = await prazoTesteEmpresaSessao({ db, functions, usuario: atual, reader: tx, agora: nowMs() });
      expiresAtMs = Math.min(now + inactivity * 60 * 1000, prazoTeste);
      const snap = await tx.get(ref);
      existing = snap.exists ? snap.data() || {} : null;
      const existingAlive = existing && Number(existing.expiresAtMs || 0) > now && existing.encerrada !== true;
      const replacingActiveSession = existingAlive && text(existing.sessionId) !== sessionId && data?.forceReplace === true;
      if (existingAlive && text(existing.sessionId) !== sessionId && !replacingActiveSession) {
        error("failed-precondition", "Usuário já possui uma sessão ativa.", {
          code: "SESSION_ALREADY_ACTIVE",
          ultimoLoginEmTexto: text(existing.iniciadoEmTexto),
          dispositivo: existing.dispositivo || {}
        });
      }
      tx.set(db.collection("usuarios").doc(actor.id), { segurancaSessao: { id: sessionId, clientePlataformaId: tenant(actor), expiresAtMs, encerrada: false } }, { merge: true });
      tx.set(ref, {
        uid,
        usuarioDocumentoId: actor.id,
        clientePlataformaId: tenantId,
        sessionId,
        dispositivo: deviceLabel(data?.dispositivo || {}),
        inactivityMinutes: inactivity,
        iniciadoEmTexto: replacingActiveSession || !existingAlive ? new Date(now).toISOString() : existing.iniciadoEmTexto,
        ultimaAtividadeEmTexto: new Date(now).toISOString(),
        substituiuSessaoAnterior: replacingActiveSession,
        sessaoAnteriorEncerradaEmTexto: replacingActiveSession ? new Date(now).toISOString() : (existing?.sessaoAnteriorEncerradaEmTexto || ""),
        expiresAtMs,
        encerrada: false,
        atualizadoEm: serverTimestamp()
      }, { merge: true });
    });
    return { ok: true, customToken, sessionId, caixaId: caixaAcesso?.caixaId || null, modoRevisao:caixaAcesso?.modoRevisao===true, inactivityMinutes: inactivity, expiresAtMs, substituiuSessaoAnterior: Boolean(data?.forceReplace) };
  }

  async function validarSessao(data, context) {
    const actor = await actorContext(context, true);
    const uid = context.auth.uid;
    const sessionId = text(data?.sessionId);
    if (context.auth.token?.integroSessionId !== sessionId) error("permission-denied", "Sessão não vinculada ao token.");
    const ref = db.collection("sessoes_usuarios").doc(uid);
    const caixaAcesso = await exigirCaixaVendedor(actor, uid);
    const sessao = await db.runTransaction(async tx => {
      const atual = await currentActor(tx, actor, uid);
      const snap = await tx.get(ref);
      if (!snap.exists) error("failed-precondition", "Sessão não registrada.", { code: "SESSION_MISSING" });
      const current = snap.data() || {}, now = nowMs();
      if (current.encerrada === true || text(current.sessionId) !== sessionId || !Number.isFinite(current.expiresAtMs) || current.expiresAtMs <= now ||
          text(current.clientePlataformaId) !== tenant(actor)) {
        error("failed-precondition", "Sessão expirada ou substituída.", { code: "SESSION_INVALID" });
      }
      const inactivity = 30;
      const prazoTeste = await prazoTesteEmpresaSessao({ db, functions, usuario: atual, reader: tx, agora: now });
      const expiresAtMs = Math.min(now + inactivity * 60 * 1000, prazoTeste);
      tx.set(db.collection("usuarios").doc(actor.id), { segurancaSessao: { id: sessionId, clientePlataformaId: tenant(actor), expiresAtMs, encerrada: false } }, { merge: true });
      tx.set(ref, { ultimaAtividadeEmTexto: new Date(now).toISOString(), inactivityMinutes: inactivity, expiresAtMs, atualizadoEm: serverTimestamp() }, { merge: true });
      return { ok: true, expiresAtMs, inactivityMinutes: inactivity };
    });
    return { ...sessao, caixaId: caixaAcesso?.caixaId || null, modoRevisao:caixaAcesso?.modoRevisao===true };
  }

  async function encerrarSessao(data, context) {
    if (!context.auth?.uid) return { ok: true };
    const ref = db.collection("sessoes_usuarios").doc(context.auth.uid);
    return db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: true };
      const current = snap.data() || {}, sessionId = text(data?.sessionId);
      if (!sessionId || context.auth.token?.integroSessionId !== sessionId || text(current.sessionId) !== sessionId) return { ok: true };
      tx.set(db.collection("usuarios").doc(current.usuarioDocumentoId || context.auth.uid), { segurancaSessao: { id: sessionId, expiresAtMs: 0, encerrada: true } }, { merge: true });
      tx.set(ref, { encerrada: true, expiresAtMs: 0, encerradaEmTexto: new Date().toISOString(), atualizadoEm: serverTimestamp() }, { merge: true });
      return { ok: true };
    });
  }

  async function registrarFalhaLogin(data) {
    const email = lower(data?.email);
    if (!email || !email.includes("@")) return { ok:true, bloqueado:false };
    const target = await userProfileByEmail(email);
    // Resposta deliberadamente genérica para não revelar se o e-mail existe.
    if (!target || !target.authUid || !tenant(target)) return { ok:true, bloqueado:false };
    const config = await configForTenant(tenant(target));
    const max = Math.max(1, Math.min(Number(config?.seguranca?.maxTentativasLogin || 5), 20));
    const ref = db.collection("usuarios").doc(target.id);
    let attempts = 0; let blocked = false;
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref); if (!snap.exists) return;
      const current = snap.data() || {};
      if (["INATIVO","SUSPENSO"].includes(upper(current.status))) return;
      attempts = Number(current.tentativasLoginFalhas || 0) + 1;
      blocked = attempts >= max;
      tx.set(ref, {
        tentativasLoginFalhas:attempts, ultimaFalhaLoginEm:serverTimestamp(),
        ...(blocked ? { status:"BLOQUEADO", acessoLiberado:false, segurancaSessao:{encerrada:true,expiresAtMs:0}, bloqueioMotivo:"TENTATIVAS_LOGIN", bloqueadoEm:serverTimestamp() } : {})
      }, { merge:true });
    });
    if (blocked) {
      await admin.auth().updateUser(text(target.authUid), { disabled:true }).catch(() => {});
      await admin.auth().revokeRefreshTokens(text(target.authUid)).catch(() => {});
      await db.collection("sessoes_usuarios").doc(text(target.authUid)).set({ encerrada:true, expiresAtMs:0, motivoEncerramento:"TENTATIVAS_LOGIN", atualizadoEm:serverTimestamp() }, { merge:true });
      await notifySecurity({ ...target, authUid:text(target.authUid) }, null, "USUARIO_BLOQUEADO", `Seu acesso foi bloqueado após ${max} tentativas inválidas de login. Solicite o desbloqueio a um superior autorizado.`);
    }
    return { ok:true, bloqueado:blocked, tentativasRestantes:Math.max(0,max-attempts) };
  }

  async function notifySecurity(target, actor, kind, message) {
    if (!target?.authUid || !tenant(target)) return;
    const eventId = `${kind}_${target.authUid}_${Date.now()}`;
    await persistNotification(db, {
      destinatarioAuthUid: target.authUid,
      tenantId: tenant(target),
      tipo: kind,
      categoria: "SEGURANCA",
      prioridade: "ALTA",
      titulo: "Segurança da conta",
      mensagem: message,
      eventoId: eventId,
      origemModulo: "MINHA_CONTA",
      entidadeTipo: "USUARIO",
      entidadeId: target.authUid,
      criadoPorAuthUid: actor?.authUid || actor?.id || "",
      criadoPorNome: actor?.nome || actor?.nomeCompleto || actor?.email || "Sistema",
      rota: { tela: "minhaConta", aba: "seguranca" }
    }, serverTimestamp);
  }

  async function resetPassword(data, context) {
    const actor = await actorContext(context);
    const targetUid = text(data?.targetUid);
    const password = text(data?.novaSenha);
    if (!targetUid || password.length < 12 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) error("invalid-argument", "Informe uma senha forte de 12 a 128 caracteres, com letras e números.");
    const target = await userProfile(targetUid);
    if (!target || !canManage(actor, target, "redefinir_senha")) error("permission-denied", "Sem permissão para redefinir a senha deste usuário.");
    await db.runTransaction(async tx => {
      await managedTarget(tx, actor, target, context.auth.uid, targetUid, "redefinir_senha");
      tx.set(db.collection("usuarios").doc(target.id), { segurancaSessao: { encerrada: true, expiresAtMs: 0 } }, { merge: true });
      tx.set(db.collection("sessoes_usuarios").doc(targetUid), { encerrada: true, expiresAtMs: 0, motivoEncerramento: "RESET_SENHA", atualizadoEm: serverTimestamp() }, { merge: true });
    });
    await admin.auth().updateUser(targetUid, { password });
    await admin.auth().revokeRefreshTokens(targetUid);
    await db.collection("usuarios").doc(target.id).set({ senhaRedefinidaEm: serverTimestamp(), senhaRedefinidaPorUid: context.auth.uid }, { merge: true });
    await notifySecurity({ ...target, authUid: targetUid }, actor, "SENHA_ALTERADA", "Sua senha de acesso foi alterada por um superior autorizado. Todas as sessões anteriores foram encerradas.");
    return { ok: true };
  }

  async function desbloquearUsuario(data, context) {
    const actor = await actorContext(context);
    const targetUid = text(data?.targetUid);
    const target = await userProfile(targetUid);
    if (!target || !canManage(actor, target, "desbloquear")) error("permission-denied", "Sem permissão para desbloquear este usuário.");
    if (target.excluido === true || target.convitePendente === true) error("failed-precondition", "Usuário excluído ou ainda não provisionado.");
    await db.runTransaction(tx => managedTarget(tx, actor, target, context.auth.uid, targetUid, "desbloquear"));
    await admin.auth().updateUser(targetUid, { disabled: false });
    await db.runTransaction(async tx => {
      const fresh = await managedTarget(tx, actor, target, context.auth.uid, targetUid, "desbloquear");
      if (fresh.excluido === true || fresh.convitePendente === true) error("failed-precondition", "Usuário excluído ou ainda não provisionado.");
      tx.set(db.collection("usuarios").doc(fresh.id), {
        status: "ATIVO", ativo: true, acessoLiberado: true, tentativasLoginFalhas: 0, segurancaSessao: { encerrada: true, expiresAtMs: 0 },
        desbloqueadoPorUid: context.auth.uid, desbloqueadoEm: serverTimestamp()
      }, { merge: true });
      tx.set(db.collection("sessoes_usuarios").doc(targetUid), { encerrada: true, expiresAtMs: 0, motivoEncerramento: "DESBLOQUEIO_ADMIN", atualizadoEm: serverTimestamp() }, { merge: true });
    });
    await notifySecurity({ ...target, authUid: targetUid }, actor, "USUARIO_DESBLOQUEADO", "Seu acesso ao ÍNTEGRO foi desbloqueado por um superior autorizado.");
    return { ok: true };
  }

  async function bloquearUsuario(data, context) {
    const actor = await actorContext(context);
    const targetUid = text(data?.targetUid);
    const target = await userProfile(targetUid);
    if (!target || !canManage(actor, target, "bloquear")) error("permission-denied", "Sem permissão para bloquear este usuário.");
    if (targetUid === context.auth.uid) error("failed-precondition", "Você não pode bloquear o próprio usuário por este fluxo.");
    // Firestore nega operações imediatamente, mesmo se Auth estiver indisponível.
    await db.runTransaction(async tx => {
      const fresh = await managedTarget(tx, actor, target, context.auth.uid, targetUid, "bloquear");
      tx.set(db.collection("usuarios").doc(fresh.id), { status: "BLOQUEADO", acessoLiberado: false, segurancaSessao: { encerrada: true, expiresAtMs: 0 }, bloqueadoPorUid: context.auth.uid, bloqueadoEm: serverTimestamp() }, { merge: true });
      tx.set(db.collection("sessoes_usuarios").doc(targetUid), { encerrada: true, expiresAtMs: 0, motivoEncerramento: "BLOQUEIO_ADMIN", atualizadoEm: serverTimestamp() }, { merge: true });
    });
    await admin.auth().updateUser(targetUid, { disabled: true });
    await admin.auth().revokeRefreshTokens(targetUid);
    await notifySecurity({ ...target, authUid: targetUid }, actor, "USUARIO_BLOQUEADO", "Seu acesso ao ÍNTEGRO foi bloqueado por um superior autorizado.");
    return { ok: true };
  }

  async function invalidarSessoes(data, context) {
    const actor = await actorContext(context);
    const targetUid = text(data?.targetUid || context.auth.uid);
    const target = await userProfile(targetUid);
    if (!target || (targetUid !== context.auth.uid && !canManage(actor, target, "encerrar_sessoes"))) error("permission-denied", "Sem permissão para encerrar estas sessões.");
    await db.runTransaction(async tx => {
      if (targetUid === context.auth.uid) await currentActor(tx, actor, context.auth.uid);
      else await managedTarget(tx, actor, target, context.auth.uid, targetUid, "encerrar_sessoes");
      tx.set(db.collection("usuarios").doc(target.id), { segurancaSessao: { encerrada: true, expiresAtMs: 0 } }, { merge: true });
      tx.set(db.collection("sessoes_usuarios").doc(targetUid), { encerrada: true, expiresAtMs: 0, motivoEncerramento: "ENCERRAR_SESSOES", atualizadoEm: serverTimestamp() }, { merge: true });
    });
    await admin.auth().revokeRefreshTokens(targetUid);
    return { ok: true };
  }

  async function gerarTokenOperacao() {
    return crypto.randomBytes(18).toString("base64url");
  }

  return { iniciarSessao, validarSessao, encerrarSessao, consultarAcessoEmpresaLogin, registrarFalhaLogin, resetPassword, desbloquearUsuario, bloquearUsuario, invalidarSessoes, gerarTokenOperacao };
}

module.exports = { criarAdministracaoV27 };
