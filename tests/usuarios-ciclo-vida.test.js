"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function ambiente(options = {}) {
  const session = { tenant: "tenant-a", uid: "gestor" }, calls = [], writes = [], alerts = [], records = new Map();
  let queries = 0, invalidations = 0;
  const target = { id: "vendedor-a", authUid: "vendedor-a", clientePlataformaId: "tenant-a", tipoUsuario: "vendedor", status: "ATIVO", acessoLiberado: true };
  records.set("usuarios/vendedor-a", target);
  function query(name, filters = [], max = Infinity, after = "") {
    return {
      where: (field, operator, value) => {
        assert.equal(operator, "==");
        return query(name, [...filters, [field, value]], max, after);
      },
      orderBy: () => query(name, filters, max, after),
      limit: size => query(name, filters, size, after),
      startAfter: doc => query(name, filters, max, doc.id),
      async get() {
        queries++;
        if (options.failRead) throw new Error("Leitura indisponível");
        const docs = [...records].filter(([path, value]) => path.startsWith(name + "/") &&
          path.slice(name.length + 1) > after && filters.every(([field, wanted]) => value[field] === wanted))
          .sort(([a], [b]) => a.localeCompare(b)).slice(0, max)
          .map(([path, value]) => ({ id: path.slice(name.length + 1), data: () => ({ ...value }) }));
        return { docs, size: docs.length, empty: docs.length === 0 };
      }
    };
  }
  const db = { collection: name => ({
    ...query(name),
    doc: id => ({
      async get() { return { id, exists: records.has(name + "/" + id), data: () => records.get(name + "/" + id) }; },
      async set(value, config) {
        writes.push({ name, id, value });
        records.set(name + "/" + id, config?.merge ? { ...records.get(name + "/" + id), ...value } : value);
      }
    })
  }) };
  const firestore = () => db;
  firestore.FieldPath = { documentId: () => "__name__" };
  firestore.FieldValue = { serverTimestamp: () => "TS" };
  const window = {
    db, State: {
      getTenantId: () => session.tenant,
      getUsuario: () => ({ authUid: session.uid, tipoUsuario: "master_local", clientePlataformaId: session.tenant })
    },
    IntegroAcesso: { acessoUsuario: () => ({ perfil: "master_local", authUid: session.uid }) },
    IntegroV27Session: { invalidateUserSessions: async () => { invalidations++; } },
    UIHelpers: { alerta: message => alerts.push(message) },
    abrirDrawer() {},
    firebase: { firestore, auth: () => ({ currentUser: { uid: session.uid } }),
      app: () => ({ functions: () => ({ httpsCallable: name => async payload => {
        calls.push({ name, payload });
        return { data: options.call ? await options.call(name, payload, session) : { ok: true } };
      } }) }) }
  };
  const document = { addEventListener() {}, getElementById: () => null };
  const context = vm.createContext({ window, document, console, setTimeout });
  for (const file of ["../js/modules/unified-module-utils.js", "../js/services/v27-user-lifecycle.js"])
    vm.runInContext(fs.readFileSync(require.resolve(file), "utf8"), context);
  Object.assign(context, { State: window.State, db, firebase: window.firebase,
    CONFIG: { COLECOES: { USUARIOS: "usuarios" }, STATUS_USUARIO: { INATIVO: "INATIVO" },
      ERROS: { USUARIO_BLOQUEADO: "Bloqueado", USUARIO_INATIVO: "Inativo", ACESSO_BLOQUEADO: "Sem acesso" } } });
  vm.runInContext(fs.readFileSync(require.resolve("../js/services/firestore.js"), "utf8"), context);
  return { api: window.IntegroV27UserLifecycle, firestore: window.FirestoreService, window, session, calls, writes, alerts, records, target,
    get queries() { return queries; }, get invalidations() { return invalidations; } };
}

test("consulta de inativação encontra dívida depois dos primeiros 2500 clientes", async () => {
  const app = ambiente();
  for (let index = 0; index < 2502; index++) app.records.set("clientes_operacionais/" + String(index).padStart(5, "0"), {
    clientePlataformaId: "tenant-a", vendedorAuthUid: "vendedor-a", saldoDevedorCentavos: index === 2501 ? 100 : 0
  });
  const pending = await app.api.obligations(app.target);
  assert.equal(pending.blocked, true);
  assert.equal(pending.clients.length, 1);
  assert.equal(pending.clients[0].id, "02501");
});

test("inativação direta pela API da tela também exige redistribuir dívida e lead", async () => {
  const app = ambiente();
  app.records.set("clientes_operacionais/cliente-a", { clientePlataformaId: "tenant-a", vendedorAuthUid: "vendedor-a", saldoDevedorCentavos: 200 });
  await assert.rejects(app.api.finalizeInactivation(app.target), /Redistribua/);
  assert.equal(app.writes.length, 0);
  assert.equal(app.invalidations, 0);
});

test("lead operacional sem indicação nem dívida continua sendo responsabilidade pendente", async () => {
  const app = ambiente();
  app.records.set("clientes_operacionais/lead-a", {
    clientePlataformaId: "tenant-a", vendedorAuthUid: "vendedor-a", statusCliente: "LEAD",
    statusAtendimento: "AGUARDANDO_ATENDIMENTO", saldoDevedorCentavos: 0
  });
  await assert.rejects(app.api.finalizeInactivation(app.target), /Redistribua/);
  assert.equal((await app.api.obligations(app.target)).clients[0].id, "lead-a");
  assert.equal(app.writes.length, 0);
});

test("caixa aberto do usuário impede inativação; caixa fechado preserva o histórico", async () => {
  const app = ambiente();
  const box = { clientePlataformaId: "tenant-a", vendedorAuthUid: "vendedor-a", status: "ABERTO", ativo: true };
  app.records.set("caixas/caixa-a", box);
  await assert.rejects(app.api.finalizeInactivation(app.target), /Feche os caixas/);
  assert.equal(app.writes.length, 0);
  app.records.set("caixas/caixa-a", { ...box, status: "FECHADO" });
  assert.equal(await app.api.finalizeInactivation(app.target), true);
  assert.equal(app.records.get("caixas/caixa-a").status, "FECHADO");
});

test("falha de leitura não vira ausência de obrigações nem permite inativação", async () => {
  const app = ambiente({ failRead: true });
  await assert.rejects(app.api.finalizeInactivation(app.target), /Leitura indisponível/);
  assert.equal(app.writes.length, 0);
  assert.equal(app.invalidations, 0);
});

test("inativação bloqueia empresa diferente e a própria conta", async () => {
  const app = ambiente();
  await assert.rejects(app.api.finalizeInactivation({ ...app.target, clientePlataformaId: "tenant-b" }), /empresa/);
  await assert.rejects(app.api.finalizeInactivation({ ...app.target, authUid: "gestor" }), /atualmente autenticada/);
  assert.equal(app.writes.length, 0);
});

test("inativação sem pendências preserva o cadastro e o histórico", async () => {
  const app = ambiente();
  app.records.set("logs/historico", { clientePlataformaId: "tenant-a", usuarioId: "vendedor-a" });
  assert.equal(await app.api.finalizeInactivation(app.target), true);
  const target = app.records.get("usuarios/vendedor-a");
  assert.equal(target.status, "INATIVO");
  assert.equal(target.acessoLiberado, false);
  assert.equal(app.records.has("logs/historico"), true);
  assert.equal(app.invalidations, 1);
});

test("troca de empresa interrompe as próximas transferências do saneamento", async () => {
  const app = ambiente({ call: async (_name, _payload, session) => { session.tenant = "tenant-b"; return { ok: true }; } });
  await assert.rejects(app.api.transferBatch({
    sourceUser: app.target, destinationUser: { ...app.target, id: "destino", authUid: "destino" },
    clients: [{ id: "c1" }, { id: "c2" }], reason: "Redistribuir carteira"
  }), /próximas transferências/);
  assert.equal(app.calls.length, 1);
});

test("clique duplo na decisão de transferência envia uma única chamada", async () => {
  let release;
  const app = ambiente({ call: () => new Promise(resolve => { release = resolve; }) });
  const first = app.api.decidirTransferencia("sol-1", "APROVAR");
  await app.api.decidirTransferencia("sol-1", "REJEITAR", "Sem autorização");
  assert.equal(app.calls.length, 1);
  release({ ok: true, status: "APROVADA" });
  assert.equal((await first).status, "APROVADA");
});

test("decisão confirmada não falha novamente quando só a releitura da fila está indisponível", async () => {
  const app = ambiente({ failRead: true });
  assert.equal((await app.api.decidirTransferencia("sol-1", "APROVAR")).ok, true);
  assert.equal(app.calls.length, 1);
  assert.ok(app.alerts.some(message => message.includes("Decisão confirmada")));
});

test("editor e exclusão legada usam a mesma verificação de responsabilidades", async () => {
  const app = ambiente();
  app.records.set("clientes_operacionais/cliente-a", { clientePlataformaId: "tenant-a", vendedorAuthUid: "vendedor-a", saldoDevedorCentavos: 200 });
  await assert.rejects(app.firestore.atualizarUsuario("vendedor-a", { nome: "Vendedor", status: "INATIVO" }), /Redistribua/);
  await assert.rejects(app.firestore.excluirUsuarioLogico("vendedor-a"), /Redistribua/);
  assert.equal(app.writes.length, 0);
});

test("editor não inativa quando a validação operacional ainda não carregou", async () => {
  const app = ambiente();
  app.window.IntegroV27UserLifecycle = undefined;
  await assert.rejects(app.firestore.excluirUsuarioLogico("vendedor-a"), /Aguarde o carregamento/);
  assert.equal(app.writes.length, 0);
});
