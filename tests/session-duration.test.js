"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const config = require("../js/services/configuracoes-empresa-service");
const policy = require("../js/services/v27-policy-service");
const { criarConfiguracoesV27 } = require("../functions/v27-config");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const duration = 30 * 60 * 1000;

for (const minutes of [15, 45, 720, "invalid"]) test("configuração legada " + minutes + " não altera a regra de 30 minutos", () => {
  const input = { seguranca: { sessaoInatividadeMinutos: minutes }, operacao: { sessaoMinutos: minutes } };
  const normalized = config.normalizar(input);
  assert.equal(normalized.seguranca.sessaoInatividadeMinutos, 30);
  assert.equal(normalized.operacao.sessaoMinutos, 30);
  assert.equal(policy.sessionConfig(input).inactivityMinutes, 30);
});

function browser(minutes = 15) {
  let now = 1000, signedOut = 0, user = { uid: "u" };
  const storage = new Map([["integro:v27:session-id", "sid"]]), timers = new Map();
  const auth = { get currentUser() { return user; }, signOut: async () => { user = null; signedOut++; } };
  class Clock extends Date { static now() { return now; } }
  const document = { readyState: "loading", addEventListener() {} };
  const window = { document, console, location: { pathname: "/index.html" },
    configuracoesEmpresa: { seguranca: { sessaoInatividadeMinutos: minutes } },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    firebase: { auth: () => auth, functions() {}, app: () => ({ functions: () => ({ httpsCallable: () => async () => ({ data: { ok: true } }) }) }) } };
  vm.runInNewContext(read("js/services/v27-session-service.js"), { window, document, Date: Clock, console,
    setInterval: (fn, delay) => { timers.set(delay, fn); return delay; }, clearInterval: id => timers.delete(id) });
  return { api: window.IntegroV27Session, timers, setTime: value => { now = value; }, get signedOut() { return signedOut; } };
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test("navegador ignora configuração antiga de 15 e expira exatamente após 30 minutos de inatividade", async () => {
  const app = browser();
  assert.equal(app.api.inactivityMinutes(), 30);
  await app.api.resume();
  app.setTime(1000 + duration - 1);app.timers.get(15000)();await flush();
  assert.equal(app.signedOut, 0);
  app.setTime(1000 + duration);app.timers.get(15000)();await flush();
  assert.equal(app.signedOut, 1);
});

function backend(existing = null, legacyMinutes = 15) {
  const now = 10000000, rows = new Map();
  const user = { id: "u", authUid: "u", tipoUsuario: "master_local", clientePlataformaId: "A" };
  if (existing) rows.set("sessoes_usuarios/u", existing);
  const db = { collection: col => ({ doc: id => ({ path: col + "/" + id }) }), runTransaction: async callback => {
    const writes = [];
    const result = await callback({ get: async ref => ({ exists: rows.has(ref.path), data: () => rows.get(ref.path) }),
      set: (ref, data) => writes.push([ref.path, data]) });
    writes.forEach(([key, data]) => rows.set(key, { ...rows.get(key), ...data }));return result;
  } };
  const ctx = vm.createContext({ db, actorContext: async () => user, currentActor: async () => user,
    exigirCaixaVendedor: async () => null, consultarAcessoEmpresaLogin: async () => ({}),
    prazoTesteEmpresaSessao: async () => Infinity, functions: {},
    configForTenant: async () => ({ seguranca: { sessaoInatividadeMinutos: legacyMinutes } }),
    tenant: () => "A", text: value => String(value ?? "").trim(), lower: value => String(value || "").toLowerCase(),
    error: (code, message) => { const error = new Error(message);error.code = code;throw error; },
    crypto: { randomBytes: () => ({ toString: () => "server-session" }) },
    admin: { auth: () => ({ createCustomToken: async () => "custom-token" }) }, nowMs: () => now,
    serverTimestamp: () => "TS", deviceLabel: () => ({}) });
  const code = read("functions/v27-admin.js");
  vm.runInContext(code.slice(code.indexOf("  async function iniciarSessao("), code.indexOf("  async function encerrarSessao(")), ctx);
  return { ctx, now, rows, auth: { auth: { uid: "u", token: { integroSessionId: "sid" } } } };
}

test("início de sessão no servidor aplica 30 minutos apesar da configuração antiga", async () => {
  const app = backend();
  const result = await app.ctx.iniciarSessao({ sessionId: "requested-session" }, { auth: { uid: "u", token: {} } });
  assert.equal(result.inactivityMinutes, 30);
  assert.equal(result.expiresAtMs, app.now + duration);
  assert.equal(app.rows.get("sessoes_usuarios/u").inactivityMinutes, 30);
});

for (const minutes of [15, undefined, 720, "invalid"]) test("renovação de sessão ativa com prazo antigo " + minutes + " passa a 30 minutos", async () => {
  const app = backend({ sessionId: "sid", clientePlataformaId: "A", expiresAtMs: 10000001, inactivityMinutes: minutes });
  const result = await app.ctx.validarSessao({ sessionId: "sid" }, app.auth);
  assert.equal(result.inactivityMinutes, 30);
  assert.equal(result.expiresAtMs, app.now + duration);
  assert.equal(app.rows.get("sessoes_usuarios/u").inactivityMinutes, 30);
});

test("padronização não reativa sessão já expirada", async () => {
  const app = backend({ sessionId: "sid", clientePlataformaId: "A", expiresAtMs: 10000000, inactivityMinutes: 15 });
  await assert.rejects(app.ctx.validarSessao({ sessionId: "sid" }, app.auth), error => error.code === "failed-precondition");
  assert.equal(app.rows.get("sessoes_usuarios/u").expiresAtMs, app.now);
});

test("salvamento autorizado normaliza os dois campos e preserva outras configurações", async () => {
  const rows = new Map([
    ["usuarios/u", { authUid: "u", tipoUsuario: "master_local", clientePlataformaId: "A", acessoLiberado: true, status: "ATIVO" }],
    ["configuracoes_empresas/A", { operacao: { horarioInicio: "08:00" }, seguranca: { maxTentativasLogin: 5 } }]
  ]);
  const db = { collection: col => ({ doc: id => ({
    get: async () => ({ exists: rows.has(col + "/" + id), data: () => rows.get(col + "/" + id) }),
    set: async patch => rows.set(col + "/" + id, { ...rows.get(col + "/" + id), ...patch })
  }) }) };
  db.runTransaction = async fn => fn({get:ref=>ref.get(),set:(ref,...args)=>ref.set(...args)});
  class HttpsError extends Error {}
  const api = criarConfiguracoesV27({ db, functions: { https: { HttpsError } }, admin: { firestore: { FieldValue: { serverTimestamp: () => "TS" } } } });
  const result = await api.salvar({ config: { operacao: { sessaoMinutos: 15 }, seguranca: { sessaoInatividadeMinutos: 720 } } }, { auth: { uid: "u" } });
  assert.equal(result.config.operacao.sessaoMinutos, 30);
  assert.equal(result.config.seguranca.sessaoInatividadeMinutos, 30);
  assert.equal(result.config.operacao.horarioInicio, "08:00");
  assert.equal(result.config.seguranca.maxTentativasLogin, 5);
});
