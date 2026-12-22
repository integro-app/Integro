"use strict";

function criarConfiguracoesV27({ admin, functions, db }) {
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const text = value => String(value ?? "").trim();
  const lower = value => text(value).toLowerCase();
  const upper = value => text(value).toUpperCase();
  function fail(code, message) { throw new functions.https.HttpsError(code, message); }

  async function profile(uid, tx) {
    const direct = await tx.get(db.collection("usuarios").doc(uid));
    if (direct.exists) return { id: direct.id, ...direct.data() };
    const snap = await tx.get(db.collection("usuarios").where("authUid", "==", uid).limit(1));
    return snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() };
  }
  function role(user = {}) {
    const values = [user.tipoUsuario, user.perfil, user.cargoChave, user.cargoNome, user.cargo].map(lower);
    if (values.some(v => v === "master_local" || v.includes("master local"))) return "master_local";
    if (values.some(v => v === "gerente" || v.includes("gerente"))) return "gerente";
    return values.find(Boolean) || "";
  }
  function tenant(user = {}) { return text(user.clientePlataformaId || user.tenantId || user.empresaId); }
  function active(user = {}) { return user.acessoLiberado !== false && !["INATIVO", "BLOQUEADO", "SUSPENSO"].includes(upper(user.status || "ATIVO")); }
  function canEdit(user = {}) {
    if (role(user) === "master_local") return true;
    if (role(user) !== "gerente") return false;
    const p = user.permissoes || {};
    return p.configuracoesEmpresa === true || p.configuracoes === true || p?.configuracoes?.editar === true || p?.empresa?.configurar === true;
  }
  function plain(value, depth = 0) {
    if (depth > 8) return null;
    if (value === null || ["string", "boolean", "number"].includes(typeof value)) return value;
    if (Array.isArray(value)) return value.slice(0, 300).map(item => plain(item, depth + 1));
    if (typeof value !== "object") return null;
    const result = {};
    Object.entries(value).slice(0, 300).forEach(([key, item]) => {
      if (["__proto__", "prototype", "constructor"].includes(key)) return;
      result[key] = plain(item, depth + 1);
    });
    return result;
  }

  async function salvar(data, context) {
    const uid = text(context.auth?.uid);
    if (!uid) fail("unauthenticated", "Sessão não autenticada.");
    return db.runTransaction(async tx => {
      const actor = await profile(uid, tx);
      if (!actor || !active(actor) || !canEdit(actor)) fail("permission-denied", "Sem permissão para alterar as configurações da empresa.");
      const tenantId = tenant(actor);
      if (!tenantId) fail("failed-precondition", "Empresa não identificada.");
      const input = plain(data?.config || data || {});
      if (!input || typeof input !== "object") fail("invalid-argument", "Configuração inválida.");

      const currentRef = db.collection("configuracoes_empresas").doc(tenantId);
      const currentSnap = await tx.get(currentRef);
      const current = currentSnap.exists ? currentSnap.data() || {} : {};
      const allowed = ["operacao", "seguranca", "notificacoes", "chat", "financeiro", "relatorios", "regrasOperacionais", "clientes", "leads", "transferencias", "auditoria"];
      const patch = { versao: 27 };
      allowed.forEach(key => { if (input[key] && typeof input[key] === "object") patch[key] = input[key]; });
      // Prazo único aprovado; configurações antigas não substituem a política.
      if (patch.operacao || patch.seguranca) {
        patch.operacao = { ...(current.operacao || {}), ...(patch.operacao || {}), sessaoMinutos: 30 };
        patch.seguranca = { ...(current.seguranca || {}), ...(patch.seguranca || {}), sessaoInatividadeMinutos: 30 };
      }
      if (input.dashboard != null) {
        const dash = input.dashboard;
        if (typeof dash !== "object" || Array.isArray(dash))
          fail("invalid-argument", "Preferências do dashboard inválidas.");
        const periodo = dash.periodoPadrao;
        if (periodo !== undefined && !["HOJE", "7_DIAS", "MES_ATUAL"].includes(periodo))
          fail("invalid-argument", "Escolha Hoje, Últimos 7 dias ou Mês atual.");
        if (dash.insightsAtivos !== undefined && typeof dash.insightsAtivos !== "boolean")
          fail("invalid-argument", "Preferência de insights inválida.");
        patch.dashboard = { ...(current.dashboard || {}) };
        if (periodo !== undefined) patch.dashboard.periodoPadrao = periodo;
        if (dash.insightsAtivos !== undefined) patch.dashboard.insightsAtivos = dash.insightsAtivos;
      }

      // Dados cadastrais sensíveis continuam sob gestão do suporte ÍNTEGRO.
      const incomingCompany = input.empresa || {};
      patch.empresa = {
        ...(current.empresa || {}),
        fusoHorario: text(incomingCompany.fusoHorario || current?.empresa?.fusoHorario || "America/Sao_Paulo"),
        moeda: "BRL",
        idioma: "pt-BR",
        dadosSensiveisSomenteSuporte: true
      };
      patch.clientePlataformaId = tenantId;
      patch.atualizadoPorUid = uid;
      patch.atualizadoPorNome = text(actor.nome || actor.nomeCompleto || actor.email);
      patch.atualizadoEm = ts();
      patch.atualizadoEmTexto = new Date().toISOString();
      tx.set(currentRef, patch, { merge: true });
      return { ok: true, config: { ...current, ...patch, atualizadoEm: undefined } };
    });
  }

  async function salvarDestinosRecebimento(data, context) {
    const uid = text(context.auth?.uid);
    if (!uid) fail("unauthenticated", "Sessão não autenticada.");
    return db.runTransaction(async tx => {
      const actor = await profile(uid, tx);
      if (!actor || text(actor.authUid) !== uid || !active(actor) || actor.ativo === false ||
          actor.excluido === true || actor.empresaBloqueada === true || role(actor) !== "master_local") {
        fail("permission-denied", "Somente o Master Local pode definir os destinos dos recebimentos.");
      }
      const tenantId = tenant(actor);
      if (!tenantId || tenantId !== data?.clientePlataformaId)
        fail("permission-denied", "A empresa da configuração deve ser a da sessão.");
      const { recebimentoNormal, recuperacao } = data.destinos || {};
      if (!["NAO_DEFINIDO", "CAIXA_VENDEDOR", "CAIXA_GERAL"].includes(recebimentoNormal) ||
          !["NAO_DEFINIDO", "REPASSE_VENDEDOR", "CAIXA_RECUPERACAO"].includes(recuperacao))
        fail("invalid-argument", "Escolha os destinos válidos. Na Recuperação, selecione caixa próprio, vendedor de origem ou A definir.");

      // Preferência apenas: não autoriza baixa, não gera ingresso e não cria caixas.
      const destinosRecebimento = { recebimentoNormal, recuperacao };
      tx.set(db.collection("configuracoes_empresas").doc(tenantId), {
        clientePlataformaId: tenantId, versao: 27, destinosRecebimento,
        destinoRecebimentoAtualizadoPorUid: uid,
        destinoRecebimentoAtualizadoEm: ts()
      }, { merge: true });
      return { ok: true, clientePlataformaId: tenantId, destinosRecebimento };
    });
  }

  return { salvar, salvarDestinosRecebimento };
}

module.exports = { criarConfiguracoesV27 };
