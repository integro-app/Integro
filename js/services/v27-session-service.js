(function (global) {
  "use strict";
  if (global.__INTEGRO_V27_SESSION_SERVICE_INSTALLED__ && global.IntegroV27Session) return;
  global.__INTEGRO_V27_SESSION_SERVICE_INSTALLED__ = true;

  const STORAGE_KEY = "integro:v27:session-id";
  const LAST_ACTIVITY_KEY = "integro:v27:last-activity";
  let heartbeatTimer = null;
  let inactivityTimer = null;
  let stopProfileWatch = null;
  let installed = false;
  let functionLoader = null;
  let localActivity = Date.now();
  let caixaIdValidado = "";
  let modoRevisaoValidado = false;

  function text(value) { return String(value ?? "").trim(); }
  function randomId() {
    if (global.crypto?.randomUUID) return global.crypto.randomUUID().replace(/-/g, "");
    const bytes = new Uint8Array(24);
    global.crypto?.getRandomValues?.(bytes);
    return Array.from(bytes).map(v => v.toString(16).padStart(2, "0")).join("") || `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }
  function currentUser() { return global.firebase?.auth?.().currentUser || null; }
  function inactivityMinutes() {
    return 30;
  }
  function sessionId() { return text(global.localStorage?.getItem(STORAGE_KEY)); }
  function setSessionId(value) {
    if (value) global.localStorage?.setItem(STORAGE_KEY, value);
    else global.localStorage?.removeItem(STORAGE_KEY);
  }
  function device() {
    const ua = String(global.navigator?.userAgent || "");
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    return {
      tipo: mobile ? "Celular/Tablet" : "Computador",
      navegador: ua.slice(0, 100),
      plataforma: String(global.navigator?.platform || "").slice(0, 100)
    };
  }

  function ensureFunctionsSdk() {
    if (global.firebase?.functions) return Promise.resolve();
    if (functionLoader) return functionLoader;
    functionLoader = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-integro-v27-functions-sdk="1"]');
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", reject, { once: true });
        if (global.firebase?.functions) resolve();
        return;
      }
      const script = document.createElement("script");
      script.src = "https://www.gstatic.com/firebasejs/9.22.0/firebase-functions-compat.js";
      script.async = false;
      script.dataset.integroV27FunctionsSdk = "1";
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
    return functionLoader;
  }

  async function callable(name, payload = {}) {
    await ensureFunctionsSdk();
    if (!global.firebase?.functions || typeof global.firebase.app !== "function" || typeof global.firebase.app().functions !== "function") {
      throw new Error("Firebase Functions indisponível.");
    }
    return (await global.firebase.app().functions("southamerica-east1").httpsCallable(name)(payload)).data || {};
  }

  function persistStartedSession(id) {
    setSessionId(id);
    localActivity = Date.now();
    global.localStorage?.setItem(LAST_ACTIVITY_KEY, String(localActivity));
  }

  function isActiveSessionError(error) {
    const details = error?.details || error?.customData?.details || {};
    return details?.code === "SESSION_ALREADY_ACTIVE" || /sessão ativa|sessao ativa/i.test(String(error?.message || ""));
  }

  async function bindServerSession(result, expectedUid, fallbackId) {
    if (currentUser()?.uid !== expectedUid) throw new Error("Autenticação alterada durante a criação da sessão.");
    const serverId = text(result?.sessionId || fallbackId);
    if (!serverId) throw new Error("Servidor não retornou uma sessão válida.");
    if (result?.customToken) {
      const credential = await global.firebase.auth().signInWithCustomToken(result.customToken);
      if (!credential?.user || credential.user.uid !== expectedUid) {
        try { await global.firebase.auth().signOut(); } catch (_) {}
        throw new Error("Token de sessão retornado para outro usuário.");
      }
    }
    if (currentUser()?.uid !== expectedUid) throw new Error("Autenticação alterada durante a criação da sessão.");
    persistStartedSession(serverId);
    caixaIdValidado = text(result?.caixaId);
    modoRevisaoValidado = result?.modoRevisao === true;
    return { ...result, sessionId: serverId };
  }

  async function start(options = {}) {
    const user = currentUser();
    if (!user) throw new Error("Usuário não autenticado.");
    const expectedUid = user.uid;
    const id = options.sessionId || randomId();
    const payload = { sessionId: id, dispositivo: device() };
    try {
      const result = await callable("iniciarSessaoV27", payload);
      return await bindServerSession(result, expectedUid, id);
    } catch (error) {
      if (currentUser()?.uid !== expectedUid) throw error;
      if (!isActiveSessionError(error)) throw error;
      const result = await callable("iniciarSessaoV27", { ...payload, forceReplace: true });
      const bound = await bindServerSession(result, expectedUid, id);
      return { ...bound, substituiuSessaoAnterior: true };
    }
  }

  async function heartbeat() {
    const id = sessionId();
    const uid = currentUser()?.uid;
    if (!id || !uid) return false;
    let result;
    try {
      result = await callable("validarSessaoV27", { sessionId: id });
    } catch (error) {
      if (currentUser()?.uid !== uid || sessionId() !== id) return null;
      throw error;
    }
    if (currentUser()?.uid !== uid || sessionId() !== id) return null;
    if (result?.ok === true) { caixaIdValidado = text(result.caixaId); modoRevisaoValidado = result.modoRevisao === true; }
    return result?.ok === true;
  }

  async function end(options = {}) {
    const id = sessionId();
    const uid = currentUser()?.uid;
    try {
      if (!options.localOnly && id && currentUser()) await callable("encerrarSessaoV27", { sessionId: id });
    } catch (error) {
      if (!options.silent) console.warn("[ÍNTEGRO V27] Não foi possível encerrar a sessão no servidor.", error);
    } finally {
      if (currentUser()?.uid === uid && sessionId() === id) {
        setSessionId("");
        caixaIdValidado = "";
        modoRevisaoValidado = false;
        global.localStorage?.removeItem(LAST_ACTIVITY_KEY);
        clearTimers();
      }
    }
    return true;
  }

  function clearTimers() {
    stopProfileWatch?.();
    stopProfileWatch = null;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (inactivityTimer) clearInterval(inactivityTimer);
    heartbeatTimer = inactivityTimer = null;
  }

  async function expireNow(options = {}) {
    if (!currentUser()) return;
    const uid = currentUser().uid;
    await end({ silent: true, localOnly: options.localOnly === true });
    if (currentUser()?.uid !== uid || sessionId()) return;
    try { await global.firebase.auth().signOut(); } catch (_) {}
    if (currentUser()) return;
    global.State?.limparSessao?.();
    if (!/index\.html$|\/$/.test(global.location.pathname)) global.location.href = "index.html?motivo=sessao_expirada";
  }

  function registerActivity() {
    localActivity = Date.now();
    global.localStorage?.setItem(LAST_ACTIVITY_KEY, String(localActivity));
  }

  function installActivityWatch() {
    ["pointerdown", "keydown", "touchstart", "scroll"].forEach(eventName => {
      document.addEventListener(eventName, registerActivity, { passive: true });
    });
    global.addEventListener("focus", registerActivity);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") registerActivity(); });
  }

  function watchProfileSession() {
    const uid = currentUser()?.uid;
    const id = sessionId();
    const profile = uid && id && global.firebase?.firestore?.()?.collection("usuarios").doc(uid);
    if (!profile?.onSnapshot) return;
    let previousAccess = null;
    stopProfileWatch = profile.onSnapshot({ includeMetadataChanges: true }, snapshot => {
      if (currentUser()?.uid !== uid || sessionId() !== id || !snapshot.exists ||
          snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites) return;
      const user = snapshot.data() || {};
      const sessao = user.segurancaSessao;
      const blocked = user.acessoLiberado === false || user.ativo === false || user.excluido === true ||
        user.trocaSenhaObrigatoria === true || user.empresaBloqueada === true || user.acessoEmpresaLiberado === false ||
        (user.authUid && user.authUid !== uid) || ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(String(user.status || "").trim().toUpperCase());
      const access = JSON.stringify(["clientePlataformaId", "tipoUsuario", "perfil", "cargo", "cargoId", "cargoChave", "cargoNome",
        "equipeId", "equipeIds", "equipesIds", "permissoes", "permissoesCargo", "permissoesUsuario", "responsavelFinanceiro"]
        .map(key => user[key] ?? null));
      if (blocked || (previousAccess !== null && access !== previousAccess)) {
        expireNow({ localOnly: true }).catch(console.warn);
        return;
      }
      previousAccess = access;
      const reviewId=text(user.revisaoCaixaId);
      if (Boolean(reviewId)!==modoRevisaoValidado || (reviewId&&reviewId!==caixaIdValidado)) {
        modoRevisaoValidado=Boolean(reviewId);
        if(reviewId) caixaIdValidado=reviewId;
        // Perfil confirmado pelo servidor; permissões e dados da escrita
        // continuam controlados pelas Rules e pelo backend.
        if(typeof global.CustomEvent==="function") global.dispatchEvent(new global.CustomEvent("integro-caixa-revisao",{detail:{ativo:modoRevisaoValidado}}));
      }
      // Perfis ainda não vinculados continuam sob a validação periódica.
      if (sessao && (sessao.encerrada === true || (sessao.id && sessao.id !== id))) {
        expireNow({ localOnly: true }).catch(console.warn);
      }
    }, () => {
      // Sem confirmação do servidor, a validação periódica continua ativa.
    });
  }

  function runTimers() {
    clearTimers();
    watchProfileSession();
    heartbeatTimer = setInterval(() => {
      heartbeat().then(async valid => {
        if (valid === false) await expireNow();
      }).catch(error => {
        // Falha de rede/indisponibilidade temporária não comprova revogação.
        // A próxima validação verificará a sessão; chamadas protegidas continuam no servidor.
        const code = String(error?.code || "");
        const details = String(error?.details?.code || error?.customData?.details?.code || "");
        if (["functions/permission-denied", "functions/unauthenticated", "functions/failed-precondition"].includes(code) ||
            ["SESSION_INVALID", "SESSION_MISSING"].includes(details)) {
          expireNow().catch(console.warn);
        } else {
          console.warn("[ÍNTEGRO V27] Validação temporariamente indisponível; será repetida.", error);
        }
      });
    }, 4 * 60 * 1000);
    inactivityTimer = setInterval(() => {
      const last = Math.max(localActivity, Number(global.localStorage?.getItem(LAST_ACTIVITY_KEY) || 0));
      if (Date.now() - last >= inactivityMinutes() * 60 * 1000) expireNow();
    }, 15000);
  }

  async function resume() {
    if (!currentUser()) return false;
    if (!sessionId()) return false;
    try {
      if (!(await heartbeat())) return false;
    } catch (error) {
      // Uma sessão antiga pode estar vinculada a outro token após o login.
      // Nunca ignorar a validação: registrar nova sessão no servidor e validá-la.
      const unbound = error?.code === "functions/permission-denied" &&
        /sessão não vinculada ao token|sessao nao vinculada ao token/i.test(String(error?.message || ""));
      if (!unbound) throw error;
      await start();
      if (!(await heartbeat())) return false;
    }
    registerActivity();
    runTimers();
    return true;
  }

  async function invalidateUserSessions(targetUid = "") {
    return callable("invalidarSessoesUsuarioV27", { targetUid });
  }
  async function resetPassword(targetUid, novaSenha) {
    return callable("redefinirSenhaUsuarioV27", { targetUid, novaSenha });
  }
  async function blockUser(targetUid) { return callable("bloquearUsuarioV27", { targetUid }); }
  async function unblockUser(targetUid) { return callable("desbloquearUsuarioV27", { targetUid }); }

  function install() {
    if (installed) return;
    installed = true;
    installActivityWatch();
    document.addEventListener("usuario-validado", () => {
      if (sessionId()) resume().catch(expireNow);
    });
  }

  // Resultado do backend, nunca salvo em localStorage e nunca utilizado como
  // autorização de transações: o servidor valida novamente cada ação.
  const caixaId = () => caixaIdValidado;
  const api = Object.freeze({ start, heartbeat, end, resume, expireNow, resetPassword, blockUser, unblockUser, invalidateUserSessions, sessionId, caixaId, emRevisao: () => modoRevisaoValidado, device, inactivityMinutes, install });
  global.IntegroV27Session = api;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true }); else install();
})(window);

