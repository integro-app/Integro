"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const admin = require("../functions/node_modules/firebase-admin");

const local = /^(127\.0\.0\.1|localhost):\d+$/;
const firestore = process.env.FIRESTORE_EMULATOR_HOST || "";
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST || "";
assert.match(firestore, local, "Firestore deve ser o emulador local");
assert.match(auth, local, "Auth deve ser o emulador local");
const project = "demo-integro-primeira-empresa";
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: project });
const functions = require("../functions/index");
const db = admin.firestore();
test.after(() => admin.app().delete());

const pw = () => "Qa-" + randomUUID() + "a9!";
const doc = (colecao, id) => db.collection(colecao).doc(id);
const negar = erro => ["permission-denied", "failed-precondition"].includes(erro?.code);

async function authRequest(acao, data) {
  const response = await fetch("http://" + auth + "/identitytoolkit.googleapis.com/v1/accounts:" + acao + "?key=demo", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...data, returnSecureToken: true })
  });
  const json = await response.json();
  assert.ok(response.ok, json?.error?.message || "Auth de teste");
  return json;
}

async function call(action, data, token) {
  const claims = await admin.auth().verifyIdToken(token);
  return functions[action].run(data, { auth: { uid: claims.uid, token: claims },
    rawRequest: { headers: { authorization: "Bearer " + token } } });
}

const primeiroAcesso = (novaSenha, token) => call("solicitarCadastroDuplicadoV27", {
  __integroRota: "PRIMEIRO_ACESSO_V1", novaSenha
}, token);

function fields(data) {
  return Object.fromEntries(Object.entries(data).map(([k, value]) =>
    [k, typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }]));
}
async function request(path, token, data) {
  const r = await fetch("http://" + firestore + "/v1/projects/" + project + "/databases/(default)/documents/" + path,
    { method: data ? "PATCH" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      ...(data ? { body: JSON.stringify({ fields: fields(data) }) } : {}) });
  await r.arrayBuffer();
  return r.status;
}

test("Auth sem convite não pode provisionar o próprio perfil nem concluir primeiro acesso", async () => {
  for (const tipoUsuario of ["master_global", "usuario_integro", "master_local", "vendedor"]) {
    const { localId, idToken } = await authRequest("signUp", {
      email: randomUUID() + "@seguranca.test", password: pw() });
    const perfilFalso = {
      authUid: localId, tipoUsuario, tipoUsuarioOficial: tipoUsuario, status: "ATIVO",
      acessoLiberado: false, trocaSenhaObrigatoria: true, provisionamentoAuth: "PROVISIONADO",
      clientePlataformaId: tipoUsuario === "master_local" || tipoUsuario === "vendedor" ? "empresa-a" : ""
    };
    const status = await request("usuarios/" + localId, idToken, perfilFalso);
    assert.equal(status, 403, "Criação de perfil Auth pelo SDK/REST deve ser proibida");
    assert.equal((await doc("usuarios", localId).get()).exists, false);
    await assert.rejects(primeiroAcesso(pw(), idToken), negar);
    await assert.rejects(call("iniciarSessaoV27", { sessionId: randomUUID() }, idToken), negar);
  }
});

test("Conta provisionada pelo servidor mantém primeiro acesso, isolamento e revogação", async () => {
  const inicial = pw(), definitiva = pw();
  const email = randomUUID() + "@seguranca.test";
  const user = await admin.auth().createUser({ email, password: inicial });
  const fimTeste = Date.now() + 120000;
  await Promise.all([
    doc("clientes_integro", "empresa-a").set({ nome: "Empresa QA A", status: "ATIVO", acessoLiberado: true,
      testeAtivo: true, dataFimTeste: new Date(fimTeste).toISOString() }),
    doc("clientes_integro", "empresa-b").set({ nome: "Empresa QA B", status: "ATIVO", acessoLiberado: true }),
    doc("usuarios", user.uid).set({ authUid: user.uid, email, nome: "Master QA", tipoUsuario: "master_local",
      cargoChave: "master_local", status: "ATIVO", ativo: true, acessoLiberado: false,
      clientePlataformaId: "empresa-a", provisionamentoAuth: "PROVISIONADO", trocaSenhaObrigatoria: true })
  ]);
  const temp = await authRequest("signInWithPassword", { email, password: inicial });
  assert.equal(await request("usuarios/" + user.uid, temp.idToken), 200);
  assert.equal(await request("clientes_integro/empresa-a", temp.idToken), 403);
  assert.equal((await primeiroAcesso(definitiva, temp.idToken)).ok, true);
  const login = await authRequest("signInWithPassword", { email, password: definitiva });
  const session = await call("iniciarSessaoV27", { sessionId: randomUUID(), forceReplace: true }, login.idToken);
  assert.equal(session.expiresAtMs, fimTeste);
  const { idToken } = await authRequest("signInWithCustomToken", { token: session.customToken });
  assert.equal(await request("clientes_integro/empresa-a", idToken), 200);
  assert.equal(await request("clientes_integro/empresa-b", idToken), 403);
  const heartbeat = await call("validarSessaoV27", { sessionId: session.sessionId }, idToken);
  assert.equal(heartbeat.expiresAtMs, fimTeste);
  // A segunda sessão substitui a primeira.
  const nova = await call("iniciarSessaoV27", { sessionId: randomUUID(), forceReplace: true }, login.idToken);
  const atual = await authRequest("signInWithCustomToken", { token: nova.customToken });
  assert.equal(await request("clientes_integro/empresa-a", idToken), 403);
  assert.equal(await request("clientes_integro/empresa-a", atual.idToken), 200);
  // Bloqueio/expiração da cópia legada deve prevalecer, mesmo se a principal
  // e o perfil estiverem ativos. O guard não deixa chamar módulos nem renovar.
  await doc("clientes_plataforma", "empresa-a").set({
    acessoLiberado: true, status: "ATIVO", testeAtivo: true, dataFimTesteEm: admin.firestore.Timestamp.fromMillis(1)
  });
  await assert.rejects(call("validarSessaoV27", { sessionId: nova.sessionId }, atual.idToken), negar);
  await assert.rejects(call("solicitarCadastroDuplicadoV27", {
    __integroRota: "MASTER_GLOBAL_ONBOARDING_V1", acao: "listarEmpresasVinculadasMasterLocal"
  }, atual.idToken), e => e.code === "permission-denied" && e.details?.code === "SESSION_INVALID");
  await assert.rejects(call("iniciarSessaoV27", { sessionId: randomUUID(), forceReplace: true }, login.idToken), negar);
  await doc("usuarios", user.uid).set({ empresaBloqueada: true }, { merge: true });
  assert.equal(await request("clientes_integro/empresa-a", atual.idToken), 403);
});
