"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { criarProtecaoSessao } = require("../functions/session-authorization");
const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
function access() {
  const window = {};
  vm.runInNewContext(source("js/services/access-control.js"), { window, document: {} });
  return window.IntegroAcesso;
}
const local = (extra = {}) => ({ tipoUsuario: "financeiro", authUid: "u", id: "doc-u", clientePlataformaId: "A", ...extra });

test("permissão de leitura não concede escrita, estorno ou aprovação", () => {
  const api = access(), user = local({ permissoes: { financeiro: { ver: true } } });
  assert.equal(api.pode(user, "financeiro.ver", { clientePlataformaId: "A" }), true);
  for (const action of ["financeiro.estornar", "financeiro.regularizar", "financeiro.aprovar"])
    assert.equal(api.pode(user, action, { clientePlataformaId: "A" }), false, action);
});

test("negativas de qualquer matriz prevalecem e chaves com ponto são reconhecidas", () => {
  const api = access();
  const user = local({ permissoesUsuario: { financeiro: { estornar: true } }, permissoesCargo: { financeiro: { estornar: false } } });
  assert.equal(api.pode(user, "financeiro.estornar"), false);
  const dotted = local({ permissoes: { "financeiro.estornar": false, "financeiro.ver": true } });
  assert.equal(api.pode(dotted, "financeiro.estornar"), false);
  assert.equal(api.pode(dotted, "financeiro.ver"), true);
});

test("matriz vazia não esconde a matriz de cargo e ausência explícita não herda padrão", () => {
  const api = access(), user = local({ permissoesUsuario: {}, permissoesCargo: { financeiro: { ver: true } } });
  assert.equal(api.pode(user, "financeiro.ver"), true);
  assert.equal(api.pode(user, "financeiro.estornar"), false);
});

test("auditor continua somente leitura mesmo com concessão indevida de escrita", () => {
  const api = access(), user = local({ tipoUsuario: "auditor", permissoes: { financeiro: true } });
  assert.equal(api.pode(user, "financeiro.ver"), true);
  assert.equal(api.pode(user, "financeiro.estornar"), false);
});

test("usuário bloqueado, inativo ou excluído e perfil desconhecido não recebem acesso explícito", () => {
  const api = access();
  for (const change of [{ status: "BLOQUEADO" }, { status: "INATIVO" }, { ativo: false }, { excluido: true }, { acessoLiberado: false }, { empresaBloqueada: true }, { tipoUsuario: "desconhecido" }])
    assert.equal(api.pode(local({ ...change, permissoes: { financeiro: true } }), "financeiro.ver"), false, JSON.stringify(change));
});

test("UID canônico de outro vendedor não é liberado por coincidência de ID legado", () => {
  const api = access(), user = local({ tipoUsuario: "vendedor" });
  assert.equal(api.pode(user, "cobrancas.receber", { clientePlataformaId: "A", vendedorId: "doc-u", vendedorAuthUid: "outro" }), false);
  assert.equal(api.pode(user, "cobrancas.receber", { clientePlataformaId: "A", vendedorId: "legado", vendedorAuthUid: "u" }), true);
});

test("matriz de perfis locais preserva isolamento entre empresas", () => {
  const api = access();
  for (const role of ["master_local", "gerente", "supervisor", "vendedor", "financeiro", "administrativo", "captador", "auditor"])
    assert.equal(api.pode(local({ tipoUsuario: role, permissoes: { clientes: true } }), "clientes.ver", { clientePlataformaId: "B" }), false, role);
});

test("captador respeita autoria canônica e supervisor verifica origem e destino", () => {
  const api = access();
  const captador = local({ tipoUsuario: "captador" });
  assert.equal(api.pode(captador, "indicacoes.ver_proprio", { captadorId: "doc-u", captadorAuthUid: "other" }), false);
  assert.equal(api.pode(captador, "indicacoes.ver_proprio", { captadorAuthUid: "u" }), true);
  const supervisor = local({ tipoUsuario: "supervisor", equipeIds: ["eq-a"] });
  assert.equal(api.pode(supervisor, "clientes.direcionar", { equipeId: "eq-a", equipeDestinoId: "eq-b" }), false);
  assert.equal(api.pode(supervisor, "clientes.direcionar", { equipeId: "eq-a", equipeDestinoId: "eq-a" }), true);
});

function server() {
  const user = { authUid: "u", clientePlataformaId: "A", cargo: "gerente", acessoLiberado: true, status: "ATIVO" };
  const session = { uid: "u", sessionId: "s", clientePlataformaId: "A", expiresAtMs: Date.now() + 60000 };
  const writes = [], empresas = new Map();
  const snap = ref => {
    const value = ref.path.startsWith("usuarios/") ? user :
      ref.path.startsWith("sessoes_usuarios/") ? session : empresas.get(ref.path);
    return { exists: Boolean(value), data: () => structuredClone(value) };
  };
  const db = {
    batch: () => ({}),
    collection: col => ({ doc: id => ({ path: col + "/" + id, get: async function () { return snap(this); } }) }),
    runTransaction: async fn => {
      const pending = [];
      const result = await fn({ get: async ref => snap(ref), set: (...args) => pending.push(args) });
      writes.push(...pending);
      return result;
    }
  };
  class HttpsError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
  const guard = criarProtecaoSessao({ db, functions: { https: { HttpsError } } });
  return { user, session, writes, empresas, guard, ctx: { auth: { uid: "u", token: { integroSessionId: "s" } } } };
}

test("sessão válida executa transação e sessão de outra empresa ou revogada é negada", async () => {
  const app = server();
  const action = app.guard.protect(() => app.guard.db.runTransaction(tx => tx.set({ path: "registros/r" }, { ok: true })));
  await action({}, app.ctx);
  assert.equal(app.writes.length, 1);
  app.session.clientePlataformaId = "B";
  await assert.rejects(action({}, app.ctx), error => error.details?.code === "SESSION_INVALID");
  app.session.clientePlataformaId = "A";
  app.session.encerrada = true;
  await assert.rejects(action({}, app.ctx), /revogada/);
  assert.equal(app.writes.length, 1);
});

test("teste expirado em uma cópia da empresa bloqueia chamada e corrida transacional", async () => {
  const app = server();
  app.empresas.set("clientes_integro/A", { acessoLiberado: true, testeAtivo: true, dataFimTeste: new Date(Date.now() + 60000).toISOString() });
  await app.guard.protect(() => true)({}, app.ctx);
  app.empresas.set("clientes_plataforma/A", { acessoLiberado: true, testeAtivo: true, dataFimTeste: new Date(1).toISOString() });
  await assert.rejects(app.guard.protect(() => true)({}, app.ctx), /teste expirado/);
  app.empresas.delete("clientes_plataforma/A");
  const action = app.guard.protect(async () => {
    app.empresas.set("clientes_integro/A", { acessoLiberado: false });
    return app.guard.db.runTransaction(tx => tx.set({}, { ok: true }));
  });
  await assert.rejects(action({}, app.ctx), /Empresa bloqueada/);
  assert.equal(app.writes.length, 0);
});

test("mudança de cargo legado durante operação invalida a transação", async () => {
  const app = server();
  const action = app.guard.protect(async () => {
    app.user.cargo = "auditor";
    return app.guard.db.runTransaction(tx => tx.set({}, { ok: true }));
  });
  await assert.rejects(action({}, app.ctx), /Permissões ou vínculos alterados/);
  assert.equal(app.writes.length, 0);
});

test("bloqueio administrativo é negado pela proteção de sessão", async () => {
  for (const change of [{ empresaBloqueada: true }, { acessoEmpresaLiberado: false }]) {
    const app = server();
    Object.assign(app.user, change);
    await assert.rejects(app.guard.protect(() => true)({}, app.ctx), error => error.code === "permission-denied");
  }
});

test("expiração, token sem sessão e identidade conflitante são negados no backend", async () => {
  for (const change of [app => { app.session.expiresAtMs = 0; }, app => { app.ctx.auth.token = {}; }, app => { app.user.authUid = "other"; }]) {
    const app = server();
    change(app);
    await assert.rejects(app.guard.protect(() => true)({}, app.ctx), error => error.code === "permission-denied");
  }
});

test("negativa ou mudança de equipe durante lote impede todas as gravações", async () => {
  for (const change of [{ permissoes: { usuarios: false } }, { equipeId: "other" }]) {
    const app = server();
    const action = app.guard.protect(async () => {
      const batch = app.guard.db.batch().set({}, { ok: true });
      Object.assign(app.user, change);
      return batch.commit();
    });
    await assert.rejects(action({}, app.ctx), /Permissões ou vínculos alterados/);
    assert.equal(app.writes.length, 0);
  }
});

test("validação periódica não renova prazo inválido ou infinito de sessão", async () => {
  const code = source("functions/v27-admin.js");
  for (const expiry of [Infinity, NaN, "60000", "invalid"]) {
    let writes = 0;
    const ctx = vm.createContext({
      actorContext: async () => ({}), currentActor: async () => {}, exigirCaixaVendedor: async () => null,
      text: v => String(v || "").trim(), tenant: () => "A", nowMs: () => 1000,
      error: (code, message) => { throw Error(code + ": " + message); }, serverTimestamp: () => "TS",
      db: { collection: () => ({ doc: () => ({}) }), runTransaction: fn => fn({
        get: async () => ({ exists: true, data: () => ({ sessionId: "s", clientePlataformaId: "A", expiresAtMs: expiry }) }),
        set: () => writes++
      }) }
    });
    vm.runInContext(code.slice(code.indexOf("  async function validarSessao("), code.indexOf("  async function encerrarSessao(")), ctx);
    await assert.rejects(ctx.validarSessao({ sessionId: "s" }, { auth: { uid: "u", token: { integroSessionId: "s" } } }), /Sessão expirada/);
    assert.equal(writes, 0);
  }
});

test("negação administrativa não pode ser encoberta por outra matriz no backend", () => {
  const code = source("functions/v27-admin.js");
  const ctx = vm.createContext({ text: v => String(v || "").trim(), lower: v => String(v || "").toLowerCase() });
  vm.runInContext(code.slice(code.indexOf("  function tenant("), code.indexOf("  async function currentActor(")), ctx);
  const actor = local({ tipoUsuario: "master_local", permissoesUsuario: {}, permissoesCargo: { usuarios: { bloquear: false } } });
  assert.equal(ctx.canManage(actor, local({ tipoUsuario: "vendedor" }), "bloquear"), false);
  for (const permissions of [{ usuarios: { ver: false, bloquear: true } }, { "usuarios.ver": false }])
    assert.equal(ctx.canManage(local({ tipoUsuario: "master_local", permissoes: permissions }), local({ tipoUsuario: "vendedor" }), "bloquear"), false);
  assert.equal(ctx.canManage(local({ tipoUsuario: "master_local" }), local({ tipoUsuario: "vendedor", clientePlataformaId: "B" }), "bloquear"), false);
});

function browser() {
  const storage = new Map([["integro:v27:session-id", "old"]]), pending = [];
  let user = { uid: "u" }, signsOut = 0;
  const auth = { get currentUser() { return user; }, signOut: async () => { signsOut++; user = null; } };
  const document = { readyState: "loading", addEventListener() {} };
  const window = { document, console, location: { pathname: "/master-local.html" },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    firebase: { auth: () => auth, functions() {}, app: () => ({ functions: () => ({ httpsCallable: name => () => new Promise((resolve, reject) => pending.push({ name, resolve: data => resolve({ data }), reject })) }) }) } };
  vm.runInNewContext(source("js/services/v27-session-service.js"), { window, document, console, setInterval: () => 1, clearInterval() {}, Uint8Array });
  return { api: window.IntegroV27Session, pending, storage, get signsOut() { return signsOut; }, change: (uid, sid) => { user = { uid }; storage.set("integro:v27:session-id", sid); } };
}
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test("heartbeat atrasado não altera caixa da sessão mais recente", async () => {
  const app = browser();
  const pending = app.api.heartbeat();
  await flush();
  app.change("other", "new");
  app.pending[0].resolve({ ok: true, caixaId: "caixa-old" });
  await pending;
  assert.equal(app.api.caixaId(), "");
});

test("rejeição atrasada de heartbeat não invalida a sessão mais recente", async () => {
  const app = browser();
  const pending = app.api.heartbeat();
  await flush();
  app.change("other", "new");
  app.pending[0].reject({ code: "functions/permission-denied" });
  assert.equal(await pending, null);
  assert.equal(app.api.sessionId(), "new");
});

test("início de sessão atrasado não vincula token à conta recém-trocada", async () => {
  const app = browser();
  const pending = app.api.start({ sessionId: "requested" });
  await flush();
  app.change("other", "new");
  app.pending[0].resolve({ sessionId: "requested" });
  await assert.rejects(pending, /Autenticação alterada/);
  assert.equal(app.api.sessionId(), "new");
});

test("resposta tardia ao encerrar sessão não apaga o login mais recente", async () => {
  const app = browser();
  const pending = app.api.end();
  await flush();
  app.change("other", "new");
  app.pending[0].resolve({ ok: true });
  await pending;
  assert.equal(app.api.sessionId(), "new");
});

test("expiração atrasada não desconecta outro usuário recém-autenticado", async () => {
  const app = browser();
  const pending = app.api.expireNow();
  await flush();
  app.change("other", "new");
  app.pending[0].resolve({ ok: true });
  await pending;
  assert.equal(app.signsOut, 0);
  assert.equal(app.api.sessionId(), "new");
});

test("bloqueio e mudança de permissões confirmados no servidor encerram a tela anterior", () => {
  const code = source("js/services/v27-session-service.js");
  let listener;
  const expired = [];
  const ctx = vm.createContext({
    currentUser: () => ({ uid: "u" }), sessionId: () => "s", stopProfileWatch: null, console, text: value=>String(value||"").trim(), modoRevisaoValidado:false, caixaIdValidado:"",
    expireNow: async options => expired.push(options.localOnly),
    global: { firebase: { firestore: () => ({ collection: () => ({ doc: () => ({ onSnapshot: (_, handler) => { listener = handler; return () => {}; } }) }) }) } }
  });
  vm.runInContext(code.slice(code.indexOf("  function watchProfileSession()"), code.indexOf("  function runTimers()")), ctx);
  ctx.watchProfileSession();
  const snap = (user, metadata = {}) => ({ exists: true, metadata, data: () => user });
  listener(snap({ acessoLiberado: false }, { fromCache: true }));
  listener(snap({ acessoLiberado: false }, { hasPendingWrites: true }));
  assert.equal(expired.length, 0);
  listener(snap({ authUid: "u", clientePlataformaId: "A", permissoes: { clientes: true } }));
  listener(snap({ authUid: "u", clientePlataformaId: "A", permissoes: { clientes: false } }));
  assert.deepEqual(expired, [true]);
  ctx.watchProfileSession();
  listener(snap({ authUid: "u", acessoLiberado: false }));
  assert.deepEqual(expired, [true, true]);
});

test("Perfil em revisão mantém consulta protegida e bloqueia todos os callables mutáveis",async()=>{
  const a=server();a.user.revisaoCaixaId="caixa-antigo";
  let chamadas=0;
  const write=a.guard.protect(async()=>{chamadas++;return "gravado"});
  const read=a.guard.protect(async()=>{chamadas++;return "consulta"},{leituraEmRevisao:true});
  await assert.rejects(write({},a.ctx),e=>e.details?.code==="CAIXA_EM_REVISAO");
  assert.equal(chamadas,0);
  assert.equal(await read({},a.ctx),"consulta");
  a.user.revisaoCaixaId="";
  assert.equal(await write({},a.ctx),"gravado");
});

test("Modo revisão na interface bloqueia cliques mutáveis, preserva menu, detalhes e consulta",()=>{
  const eventos={},windowEvents={};let revisao=true,reload=0;
  const window={IntegroV27Session:{emRevisao:()=>revisao},location:{reload:()=>reload++},addEventListener:(k,fn)=>windowEvents[k]=fn};
  const document={addEventListener:(k,fn)=>eventos[k]=fn};
  vm.runInNewContext(source("js/services/caixa-revisao-ui.js"),{window,document,MutationObserver:function(){}});
  const acao=(label,onclick="",data=false)=>{
    let bloqueio=false;
    const el={textContent:label,getAttribute:k=>k==="onclick"?onclick:null,matches:selector=>data&&selector.includes("data-integro-menu-trigger"),closest:selector=>selector.includes("nav")?null:el};
    eventos.click({target:el,preventDefault:()=>bloqueio=true,stopImmediatePropagation:()=>{}});
    return bloqueio;
  };
  for(const label of ["Criar cliente","Editar cliente","Excluir venda","Cancelar venda","Pagar","Dar baixa","Fechar caixa","Enviar"])
    assert.equal(acao(label),true,label);
  assert.equal(acao("Abrir menu","toggleSidebar(true)",true),false);
  assert.equal(acao("Ver cliente","abrirDetalheCliente('id')"),false);
  assert.equal(acao("Buscar"),false);
  assert.equal(acao("Sair"),false);
  revisao=false;assert.equal(acao("Criar cliente"),false);
  windowEvents["integro-caixa-revisao"]();assert.equal(reload,1);
});
