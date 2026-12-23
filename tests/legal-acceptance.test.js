"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { criarAceiteLegal, digest, normalizarDocumentos, TIPOS, COLECOES } = require("../functions/legal-acceptance");
const { criarProtecaoSessao } = require("../functions/session-authorization");

const uid = "master-qa", tenant = "tenant-qa", sid = "session-qa", versaoId = "release-ficticio-1";
const ctx = { auth: { uid, token: { integroSessionId: sid } } };
const documentos = TIPOS.map((tipo, i) => ({
  tipo, versao: "teste-1", sha256: String(i+1).repeat(64), caminho: "/legal/" + tipo.toLowerCase() + "/teste-1.html"
}));
const digestManifesto = digest({ versaoId, documentos });
const cons = { acao: "CONSULTAR" };
const reg = {
  acao: "REGISTRAR", versaoId, digestManifesto,
  aceitoTermos: true, cientePrivacidade: true, aceitoAnexo: true, declaroRepresentacao: true
};
const registroPath = COLECOES.aceites + "/" + digest({ tenant, uid, versaoId });
const versaoPath = COLECOES.versoes + "/" + versaoId;
const manifestoPath = COLECOES.manifesto + "/atual";

function setup({ ativo = true } = {}) {
  const docs = new Map();
  let antesTransacao = () => {};
  let queue = Promise.resolve();
  let writes = 0;
  const data = () => ({
    masterLocalAuthUid: uid, masterLocalId: uid, acessoLiberado: true,
    status: "ATIVO", excluido: false, ativo: true
  });
  docs.set("usuarios/" + uid, {
    authUid: uid, tipoUsuario: "master_local", clientePlataformaId: tenant,
    acessoLiberado: true, status: "ATIVO", ativo: true, excluido: false
  });
  docs.set("sessoes_usuarios/" + uid, { uid, sessionId: sid,
    clientePlataformaId: tenant, expiresAtMs: Date.now() + 60_000 });
  docs.set("clientes_integro/" + tenant, data());
  docs.set("clientes_plataforma/" + tenant, data());
  if (ativo) {
    docs.set(manifestoPath, { habilitado: true, versaoId, digestManifesto });
    docs.set(versaoPath, { status: "PUBLICADO", digestManifesto, documentos: structuredClone(documentos) });
  }
  const snap = (key) => ({ exists: docs.has(key), data: () => structuredClone(docs.get(key)) });
  const raw = {
    collection: (name) => ({
      doc: id => ({ key: name + "/" + id, get: async () => snap(name + "/" + id) })
    }),
    runTransaction: (handler) => {
      const proceed = queue.then(async () => {
        antesTransacao(); antesTransacao = () => {};
        const staged = [];
        const tx = {
          get: async ref => snap(ref.key),
          create: (ref, value) => { staged.push([ref.key, value]); }
        };
        const out = await handler(tx);
        for (const [key, value] of staged) {
          if (docs.has(key)) throw new Error("create must not overwrite");
          docs.set(key, structuredClone(value));
          writes++;
        }
        return out;
      });
      queue = proceed.catch(() => {});
      return proceed;
    }
  };
  class HttpsError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
  const functions = { https: { HttpsError } };
  const admin = { firestore: { FieldValue: { serverTimestamp: () => "SERVER_TIME_FIXTURE" } } };
  const guard = criarProtecaoSessao({ db: raw, functions });
  const service = criarAceiteLegal({ db: guard.db, admin, functions });
  const call = (dados, contexto = ctx) => guard.protect(service.executar)(dados, contexto);
  const set = (key, patch) => docs.set(key, { ...docs.get(key), ...patch });
  return { docs, call, set, writes: () => writes,
    beforeTransaction: cb => { antesTransacao = cb; } };
}
const code = expected => err => err.code === expected;

test("manifesto ausente mantém consulta desabilitada sem gravar ou alterar sessão", async () => {
  const f = setup({ ativo: false });
  const before = structuredClone([...f.docs]);
  assert.deepEqual(await f.call(cons), { disponivel: false });
  await assert.rejects(f.call(reg), code("failed-precondition"));
  assert.deepEqual([...f.docs], before);
  assert.equal(f.writes(), 0);
});

test("consulta informa versão e hash somente publicados", async () => {
  const f = setup();
  assert.deepEqual(await f.call(cons), {
    disponivel: true, versaoId, digestManifesto, documentos, aceito: false
  });
  assert.equal(f.writes(), 0);
});

test("aceite expresso, escopo derivado e carimbo do servidor; nenhum saldo ou usuário alterado", async () => {
  const f = setup();
  const before = structuredClone([...f.docs]);
  const result = await f.call(reg);
  assert.deepEqual(result, { ok: true, aceito: true, versaoId, digestManifesto, jaRegistrado: false });
  const saved = f.docs.get(registroPath);
  assert.equal(saved.usuarioAuthUid, uid);
  assert.equal(saved.clientePlataformaId, tenant);
  assert.equal(saved.registradoEm, "SERVER_TIME_FIXTURE");
  assert.equal(saved.cientePrivacidade, true);
  assert.deepEqual(saved.documentos, documentos);
  assert.equal(saved.consentimentoGenerico, undefined);
  assert.deepEqual([...f.docs].filter(([path]) => path !== registroPath), before);
  assert.equal((await f.call(cons)).aceito, true);
});

test("reenvio concorrente é idempotente e não substitui o aceite anterior", async () => {
  const f = setup();
  const result = await Promise.all([f.call(reg), f.call(reg)]);
  assert.equal(result.filter(x => x.jaRegistrado === false).length, 1);
  assert.equal(result.filter(x => x.jaRegistrado === true).length, 1);
  assert.equal(f.writes(), 1);
});

test("declarações falsas, campos extras, timestamp/tenant/UID do navegador não podem registrar", async () => {
  const f = setup();
  for (const patch of [
    { aceitoTermos: false }, { cientePrivacidade: false }, { aceitoAnexo: false },
    { declaroRepresentacao: false }, { registradoEm: "fabricado" },
    { clientePlataformaId: "outro" }, { usuarioAuthUid: "outro" },
    { aceite: true }, { versaoId: "../" }, { digestManifesto: "invalid" }
  ]) await assert.rejects(f.call({ ...reg, ...patch }), code("invalid-argument"));
  assert.equal(f.writes(), 0);
});

test("sem contexto autenticado ou com sessão substituída não registra", async () => {
  const f = setup();
  await assert.rejects(f.call(reg, {}), code("unauthenticated"));
  await assert.rejects(f.call(reg, { auth: { uid, token: { integroSessionId: "outro" } } }), code("permission-denied"));
  f.beforeTransaction(() => f.set("sessoes_usuarios/" + uid, { encerrada: true }));
  await assert.rejects(f.call(reg), code("permission-denied"));
  assert.equal(f.writes(), 0);
});

test("perfis internos/operacionais não aceitam em nome de empresa", async () => {
  for (const tipoUsuario of ["master_global", "usuario_integro", "usuario_cliente", "vendedor"]) {
    const f = setup();
    f.set("usuarios/" + uid, { tipoUsuario });
    await assert.rejects(f.call(reg), code("permission-denied"));
    assert.equal(f.writes(), 0);
  }
});

test("duplo vínculo do Master Local é obrigatório; não aceita por vínculo legado divergente", async () => {
  for (const broken of ["clientes_integro/", "clientes_plataforma/"]) {
    const f = setup();
    f.set(broken + tenant, { masterLocalAuthUid: "segundo-master" });
    await assert.rejects(f.call(reg), code("permission-denied"));
    assert.equal(f.writes(), 0);
  }
});

test("troca de empresa/permissões antes da transação é recusada pelo guard", async () => {
  const f = setup();
  f.beforeTransaction(() => f.set("usuarios/" + uid, { tipoUsuario: "usuario_cliente" }));
  await assert.rejects(f.call(reg), code("permission-denied"));
  assert.equal(f.writes(), 0);
});

test("versão desatualizada, hash incorreto ou manifesto inconsistente são recusados", async () => {
  const f = setup();
  for (const patch of [{ versaoId: "release-antigo" }, { digestManifesto: "a".repeat(64) }]) {
    await assert.rejects(f.call({ ...reg, ...patch }), code("failed-precondition"));
  }
  f.set(manifestoPath, { digestManifesto: "a".repeat(64) });
  await assert.rejects(f.call(cons), code("failed-precondition"));
  assert.equal(f.writes(), 0);
});

test("release incompleto, caminho externo ou documentos duplicados nunca são aceitáveis", async () => {
  for (const lista of [
    documentos.slice(1), [...documentos.slice(0, 2), documentos[0]],
    documentos.map((x, i) => i===0 ? { ...x, caminho: "https://externo.test/legal/teste-1.html" } : x),
    documentos.map((x, i) => i===0 ? { ...x, caminho: "/legal/../teste-1.html" } : x),
    documentos.map((x, i) => i===0 ? { ...x, caminho: documentos[1].caminho } : x)
  ]) assert.equal(normalizarDocumentos(lista), null);
  const f = setup();
  f.set(versaoPath, { status: "RASCUNHO" });
  await assert.rejects(f.call(reg), code("failed-precondition"));
  assert.equal(f.writes(), 0);
});

test("reuso de número de versão com hash de documentos alterado preserva aceite original", async () => {
  const f = setup();
  await f.call(reg);
  const before = structuredClone(f.docs.get(registroPath));
  const alterados = documentos.map((x, i) => i===0 ? { ...x, sha256: "a".repeat(64) } : x);
  const novoDigest = digest({ versaoId, documentos: alterados });
  f.set(manifestoPath, { digestManifesto: novoDigest });
  f.set(versaoPath, { digestManifesto: novoDigest, documentos: alterados });
  await assert.rejects(f.call({ ...reg, digestManifesto: novoDigest }), code("failed-precondition"));
  assert.deepEqual(f.docs.get(registroPath), before);
  assert.equal(f.writes(), 1);
});
