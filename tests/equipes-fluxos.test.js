"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function ambiente(options = {}) {
  const session = { tenant: "tenant-a", uid: "admin-a" }, records = new Map();
  let sequence = 0, writes = 0, closes = 0, currentTeams = [], dropped = false;
  const alerts = [];
  const elements = {
    equipeNome: { value: "Equipe Norte" }, equipeDescricao: { value: "Operação" },
    equipeStatus: { value: "ATIVA" }, equipeCor: { value: "#ff8a00" },
    salvarEquipeBtn: { disabled: false, isConnected: true, addEventListener() {} }
  };
  const ref = id => ({
    id,
    async get() {
      if (options.denyMissing && !records.has(id)) throw Object.assign(new Error("Equipe inexistente sem leitura"), { code: "permission-denied" });
      return { exists: records.has(id), data: () => structuredClone(records.get(id)) };
    },
    async set(value, config) {
      records.set(id, structuredClone(config?.merge ? { ...records.get(id), ...value } : value));
      writes++;
    }
  });
  const context = {
    window: {}, console, setTimeout,
    State: {
      getTenantId: () => session.tenant, getUsuario: () => ({ authUid: session.uid }),
      getEquipes: () => currentTeams, setEquipes: teams => { currentTeams = teams; }, getUsuarios: () => []
    },
    document: { getElementById: id => elements[id] || null },
    abrirDrawer() {}, fecharDrawer() { closes++; }, notificarIntegro: message => alerts.push(message),
    firebase: { firestore: { FieldValue: { serverTimestamp: () => "TS" } } },
    db: {
      collection: () => ({
        doc: id => ref(id || "eq-" + ++sequence),
        where: (_field, _operator, tenant) => ({ get: async () => options.query ? options.query(tenant) : ({
          docs: [...records].filter(([, value]) => value.clientePlataformaId === tenant)
            .map(([id, value]) => ({ id, data: () => structuredClone(value) }))
        }) })
      }),
      async runTransaction(callback) {
        const pending = [];
        const result = await callback({
          get: async target => { if (options.beforeRead) await options.beforeRead(); return target.get(); },
          set: (target, value) => pending.push([target.id, value]),
          update: (target, value) => pending.push([target.id, { ...records.get(target.id), ...value }])
        });
        for (const [id, value] of pending) { records.set(id, structuredClone(value)); writes++; }
        if (options.afterCommit) await options.afterCommit();
        if (options.dropReply && !dropped) { dropped = true; throw new Error("Resposta perdida após gravação"); }
        return result;
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/equipes.js"), "utf8"), context);
  return { context, session, records, alerts, get writes() { return writes; }, get closes() { return closes; }, get teams() { return currentTeams; } };
}

test("clique duplo na criação de equipe executa uma única gravação", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const app = ambiente({ beforeRead: () => gate });
  app.context.abrirNovaEquipe();
  const first = app.context.salvarEquipe();
  assert.equal(await app.context.salvarEquipe(), false);
  release();
  assert.equal(await first, true);
  assert.equal(app.records.size, 1);
  assert.equal(app.writes, 1);
});

test("retentar criação após resposta perdida usa o mesmo documento e preserva vínculos", async () => {
  const app = ambiente({ dropReply: true });
  app.context.abrirNovaEquipe();
  assert.equal(await app.context.salvarEquipe(), false);
  const [id, record] = [...app.records][0];
  app.records.set(id, { ...record, vendedoresIds: ["vendedor-a"], quantidadeVendedores: 1 });
  assert.equal(await app.context.salvarEquipe(), true);
  assert.equal(app.records.size, 1);
  assert.deepEqual(app.records.get(id).vendedoresIds, ["vendedor-a"]);
});

test("formulário de equipe da empresa anterior não grava após troca de contexto", async () => {
  const app = ambiente();
  app.context.abrirNovaEquipe();
  app.session.tenant = "tenant-b";
  assert.equal(await app.context.salvarEquipe(), false);
  assert.equal(app.writes, 0);
});

test("resposta de criação anterior não fecha um formulário aberto depois", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const app = ambiente({ afterCommit: () => gate });
  app.context.abrirNovaEquipe();
  const first = app.context.salvarEquipe();
  await new Promise(resolve => setImmediate(resolve));
  app.context.abrirNovaEquipe();
  release();
  assert.equal(await first, true);
  assert.equal(app.closes, 0);
});

test("falha de carga da empresa anterior não limpa equipes da empresa atual", async () => {
  let rejectOld;
  const app = ambiente({ query: tenant => tenant === "tenant-a" ? new Promise((resolve, reject) => { rejectOld = reject; }) : Promise.resolve({ docs: [
    { id: "eq-b", data: () => ({ nome: "Equipe B", clientePlataformaId: "tenant-b" }) }
  ] }) });
  const first = app.context.carregarEquipes();
  app.session.tenant = "tenant-b";
  await app.context.carregarEquipes();
  rejectOld(new Error("Falha antiga"));
  await first;
  assert.equal(app.teams.length, 1);
  assert.equal(app.teams[0].id, "eq-b");
});

test("criação respeita Rules que negam leitura de documento ainda inexistente", async () => {
  const app = ambiente({ denyMissing: true });
  app.context.abrirNovaEquipe();
  assert.equal(await app.context.salvarEquipe(), true);
  assert.equal(app.records.size, 1);
  const record = [...app.records.values()][0];
  assert.equal(record.clientePlataformaId, "tenant-a");
  assert.equal(record.nome, "Equipe Norte");
});
