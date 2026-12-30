"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function ambiente(options = {}) {
  let tenant = "tenant-a", uid = "uid-a";
  const calls = [], records = options.records || [];
  const access = () => ({
    perfil: options.profile || "vendedor", tenantId: tenant,
    authUid: uid, usuarioId: "perfil-a", equipeIds: options.teams || []
  });
  function query(filters = [], size = 1000, after = "") {
    return {
      where: (field, operator, value) => query([...filters, [field, operator, value]], size, after),
      orderBy: () => query(filters, size, after),
      limit: value => query(filters, value, after),
      startAfter: doc => query(filters, size, doc.id),
      async get() {
        calls.push(filters);
        const error = options.failure?.(filters, calls.length);
        if (error) throw error;
        const docs = records.filter(record => record.id > after && filters.every(([field, operator, value]) =>
          operator === "in" ? value.includes(record[field]) : record[field] === value))
          .sort((a, b) => a.id.localeCompare(b.id)).slice(0, size)
          .map(record => ({ id: record.id, data: () => ({ ...record }) }));
        if(options.waitForRead) await options.waitForRead();
        options.afterRead?.({ setTenant: value => { tenant = value; }, setUid: value => { uid = value; } });
        return { docs, size: docs.length };
      }
    };
  }
  const window = {
    State: { getTenantId: () => tenant, getUsuario: () => ({ authUid: uid }) },
    IntegroAcesso: { acessoUsuario: access },
    db: { collection: () => query() },
    firebase: { firestore: { FieldPath: { documentId: () => "__name__" } } }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/modules/unified-module-utils.js"), "utf8"), { window, console });
  return { utils: window.IntegroModuloUtils, calls };
}

test("Cliente 360 mantém clienteId ao aplicar o escopo do vendedor", async () => {
  const app = ambiente({ records: [
    { id: "a", clientePlataformaId: "tenant-a", vendedorAuthUid: "uid-a", clienteId: "cliente-a" },
    { id: "b", clientePlataformaId: "tenant-a", vendedorAuthUid: "uid-a", clienteId: "cliente-b" },
    { id: "c", clientePlataformaId: "tenant-a", vendedorId: "perfil-a", clienteId: "cliente-a" }
  ] });
  const rows = await app.utils.queryScope("vendas", { where: [["clienteId", "==", "cliente-a"]] });
  assert.deepEqual(Array.from(rows, row => row.id), ["a", "c"]);
  assert.ok(app.calls.every(filters => filters.some(([field, , value]) => field === "clienteId" && value === "cliente-a")));
});

test("supervisor sem equipe não abre consulta da empresa inteira", async () => {
  const app = ambiente({ profile: "supervisor" });
  assert.equal((await app.utils.queryScope("solicitacoes")).length, 0);
  assert.equal(app.calls.length, 0);
});

test("falha de rede em alias interrompe a consulta sem devolver lista parcial", async () => {
  const app = ambiente({
    records: [{ id: "a", clientePlataformaId: "tenant-a", vendedorAuthUid: "uid-a" }],
    failure: (_filters, count) => count === 2 ? Object.assign(new Error("Sem conexão"), { code: "unavailable" }) : null
  });
  await assert.rejects(app.utils.queryScope("vendas"), /Sem conexão/);
});

test("todas as variantes negadas não são apresentadas como carteira vazia", async () => {
  const app = ambiente({ failure: () => Object.assign(new Error("Sem permissão"), { code: "permission-denied" }) });
  await assert.rejects(app.utils.queryScope("vendas"), /Sem permissão/);
});

test("alias legado negado permite consulta canônica e deduplica resultados", async () => {
  const app = ambiente({
    records: [{ id: "a", clientePlataformaId: "tenant-a", vendedorAuthUid: "uid-a", vendedorUid: "uid-a" }],
    failure: filters => filters.some(([field]) => field === "uid") ? Object.assign(new Error("Alias negado"), { code: "firestore/permission-denied" }) : null
  });
  const rows = await app.utils.queryScope("vendas");
  assert.deepEqual(Array.from(rows, row => row.id), ["a"]);
});

test("falha de permissão em um lote de equipes impede totais parciais do supervisor", async () => {
  const app = ambiente({
    profile: "supervisor", teams: Array.from({ length: 11 }, (_, i) => "eq-" + i),
    failure: (_filters, count) => count === 2 ? Object.assign(new Error("Equipe negada"), { code: "permission-denied" }) : null
  });
  await assert.rejects(app.utils.queryScope("solicitacoes"), /Equipe negada/);
});

test("captador preserva filtros adicionais e restringe os dois identificadores de autoria", async () => {
  const app = ambiente({ profile: "captador", records: [
    { id: "a", clientePlataformaId: "tenant-a", captadorId: "perfil-a", status: "NOVO" },
    { id: "b", clientePlataformaId: "tenant-a", criadoPor: "uid-a", status: "CONVERTIDO" },
    { id: "c", clientePlataformaId: "tenant-b", captadorId: "perfil-a", status: "NOVO" }
  ] });
  const rows = await app.utils.queryScope("indicacoes", { where: [["status", "==", "NOVO"]] });
  assert.deepEqual(Array.from(rows, row => row.id), ["a"]);
});

test("troca de usuário interrompe as variantes antes de consultar outro perfil", async () => {
  const app = ambiente({ afterRead: session => session.setUid("uid-b") });
  await assert.rejects(app.utils.queryScope("vendas"), /Sessão|empresa/);
  assert.equal(app.calls.length, 1);
});

test("troca de empresa durante paginação rejeita o resultado e não busca outra página", async () => {
  const app = ambiente({
    profile: "master_local",
    records: [{ id: "a", clientePlataformaId: "tenant-a" }],
    afterRead: session => session.setTenant("tenant-b")
  });
  await assert.rejects(app.utils.queryTenant("logs", { paginate: true, pageSize: 1 }), /Sessão|empresa/);
  assert.equal(app.calls.length, 1);
});


test("aliases independentes avançam três por vez sem esperar cinco viagens de rede", async () => {
  const pending=[];
  const app=ambiente({waitForRead:()=>new Promise(resolve=>pending.push(resolve))});
  const result=app.utils.queryScope("vendas");
  assert.equal(app.calls.length,3);
  pending.splice(0).forEach(resolve=>resolve());
  await new Promise(setImmediate);
  assert.equal(app.calls.length,5);
  pending.splice(0).forEach(resolve=>resolve());
  assert.equal((await result).length,0);
});
