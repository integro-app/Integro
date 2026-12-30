"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../functions/financial-core");
const { criarOperacoesFinanceiras } = require("../functions/financial-callables");
const fs = require("node:fs");
const { createRequire } = require("node:module");
// Executa o ciclo real; somente os sentinelas do Admin são substituídos.
// npm test continua independente da instalação das dependências de functions/.
const lifecyclePath = require.resolve("../functions/box-lifecycle");
const lifecycleRequire = createRequire(lifecyclePath);
const lifecycleModule = { exports: {} };
new Function("require", "module", "exports", fs.readFileSync(lifecyclePath, "utf8"))(
  name => name === "firebase-admin/firestore"
    ? { FieldValue: { serverTimestamp: () => "TS", delete: () => null } }
    : lifecycleRequire(name), lifecycleModule, lifecycleModule.exports);
const { criarCicloCaixa } = lifecycleModule.exports;
const { calcularConferencia } = require("../functions/box-reconciliation");

function ambiente(options = {}) {
  const rows = new Map(), versions = new Map();
  let sequence = 0;
  const put = (path, value) => {
    rows.set(path, structuredClone(value));
    for (const key of [path, path.split("/")[0]]) versions.set(key, (versions.get(key) || 0) + 1);
  };
  function ref(path) {
    return { path, id: path.split("/").at(-1), get: async () => snapshot(path) };
  }
  function snapshot(path) {
    return { ref: ref(path), id: path.split("/").at(-1), exists: rows.has(path), data: () => structuredClone(rows.get(path)) };
  }
  function query(collection, filters = [], max = Infinity) {
    return {
      collection,
      where: (field, op, value) => query(collection, [...filters, [field, op, value]], max),
      limit: value => query(collection, filters, value),
      async get() {
        const docs = [...rows.keys()].filter(path => path.startsWith(collection + "/") && filters.every(([field, op, value]) => {
          assert.ok(["==", "in"].includes(op));
          return op === "in" ? value.includes(rows.get(path)[field]) : rows.get(path)[field] === value;
        })).slice(0, max).map(snapshot);
        return { docs, empty: !docs.length };
      }
    };
  }
  const db = {
    collection: name => ({ ...query(name), doc: id => ref(name + "/" + (id || "auto-" + ++sequence)) }),
    async runTransaction(callback) {
      options.beforeTransaction?.(put, rows);
      for (let attempt = 0; attempt < 8; attempt++) {
        const reads = new Map(), writes = [];
        const tx = {
          async get(target) {
            assert.equal(writes.length, 0, "leituras devem anteceder gravações");
            const key = target.path || target.collection;
            reads.set(key, versions.get(key) || 0);
            return target.get();
          },
          set: (target, value, config) => writes.push({ target, value, merge: config?.merge }),
          update: (target, value) => writes.push({ target, value, merge: true, update: true }),
          create: (target, value) => writes.push({ target, value, create: true })
        };
        const result = await callback(tx);
        if ([...reads].some(([key, version]) => version !== (versions.get(key) || 0))) continue;
        for (const write of writes) {
          if (write.create && rows.has(write.target.path)) throw Error("already-exists");
          if (write.update && !rows.has(write.target.path)) throw Error("not-found");
          if (options.failWrite?.(write.target.path)) throw Error("Falha simulada de gravação");
        }
        for (const { target, value, merge } of writes) put(target.path, merge ? { ...rows.get(target.path), ...value } : value);
        return result;
      }
      throw Error("Concorrência não resolvida");
    }
  };
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const functions = { https: { HttpsError } };
  const api = criarOperacoesFinanceiras({ db, functions, admin: { firestore: { FieldValue: { serverTimestamp: () => "TS" } } } });
  const boxes = criarCicloCaixa({ db, functions });
  const shared = { clientePlataformaId: "tenant", vendedorId: "seller", vendedorAuthUid: "seller" };
  put("usuarios/seller", { ...shared, authUid: "seller", cargoChave: "VENDEDOR", status: "ATIVO", acessoLiberado: true });
  put("usuarios/master", { clientePlataformaId: "tenant", authUid: "master", cargoChave: "MASTER_LOCAL", status: "ATIVO", acessoLiberado: true });
  put("caixas/box", { ...shared, status: "ABERTO", ativo: true, dataOperacional: core.hojeSP(), saldoInicialCentavos: 50000, saldoAtualCentavos: 50000 });
  put("vendas/sale", { ...shared, caixaId: "old-box", clienteId: "client", saldoDevedorCentavos: 12000, totalPagoCentavos: 0, status: "ATIVA" });
  put("parcelas/part", { ...shared, vendaId: "sale", clienteId: "client", valorCentavos: 12000, valorPagoCentavos: 0, vencimento: core.hojeSP(), status: "PENDENTE" });
  put("clientes_operacionais/client", { ...shared, saldoDevedorCentavos: 12000, vendaAtivaId: "sale" });
  const input = { caixaId: "box", vendaId: "sale", parcelaId: "part", valorCentavos: 3000 };
  return { db, api, boxes, rows, put, input, ctx: { auth: { uid: "seller" } }, master: { auth: { uid: "master" } },
    list: col => [...rows.entries()].filter(([path]) => path.startsWith(col + "/")) };
}

for (const field of ["ativo", "excluido"]) test("pagamento recusa caixa " + field + " incompatível sem gravar", async () => {
  const app = ambiente();
  app.put("caixas/box", { ...app.rows.get("caixas/box"), [field]: field === "excluido" });
  await assert.rejects(app.api.registrarPagamento(app.input, app.ctx), /caixa/i);
  assert.equal(app.list("pagamentos").length, 0);
  assert.equal(app.rows.get("caixas/box").saldoAtualCentavos, 50000);
});

test("revogação de acesso entre leitura inicial e transação impede baixa", async () => {
  const app = ambiente({ beforeTransaction: (put, rows) => put("usuarios/seller", { ...rows.get("usuarios/seller"), acessoLiberado: false }) });
  await assert.rejects(app.api.registrarPagamento(app.input, app.ctx), /acesso operacional/);
  assert.equal(app.list("pagamentos").length, 0);
});

test("retry concorrente grava uma baixa, um crédito e um log", async () => {
  const app = ambiente();
  const results = await Promise.all([app.api.registrarPagamento(app.input, app.ctx), app.api.registrarPagamento(app.input, app.ctx)]);
  assert.deepEqual(results.map(r => r.modo).sort(), ["CRIACAO", "IDEMPOTENTE"]);
  assert.equal(app.list("pagamentos").length, 1);
  assert.equal(app.list("lancamentos_financeiros").length, 1);
  assert.equal(app.list("logs").length, 1);
  assert.equal(app.rows.get("caixas/box").saldoAtualCentavos, 53000);
});

test("falha de ledger não deixa baixa, saldo ou parcela parcialmente gravados", async () => {
  const app = ambiente({ failWrite: path => path.startsWith("lancamentos_financeiros/") });
  await assert.rejects(app.api.registrarPagamento(app.input, app.ctx), /Falha simulada/);
  assert.equal(app.list("pagamentos").length, 0);
  assert.equal(app.rows.get("caixas/box").saldoAtualCentavos, 50000);
  assert.equal(app.rows.get("parcelas/part").valorPagoCentavos, 0);
});

test("baixa, fechamento idempotente, reabertura, correção e novo fechamento preservam histórico", async () => {
  const app = ambiente();
  await app.api.registrarPagamento(app.input, app.ctx);
  const conference = await app.boxes.conferir({ caixaId: "box" }, app.ctx);
  assert.deepEqual(conference.inconsistencias, []);
  assert.equal(conference.caixaFinalEsperadoCentavos, 53000);
  const input = { caixaId: "box", valorInformadoCentavos: 53000, conferenciaId: conference.conferenciaId };
  await app.boxes.fechar(input, app.ctx);
  assert.equal((await app.boxes.fechar(input, app.ctx)).modo, "IDEMPOTENTE");
  assert.equal(app.rows.get("caixas/box").status, "FECHADO");
  assert.equal(app.rows.get("caixas/box").carteiraFinalCentavos, 9000);
  assert.equal(app.rows.get("fechamentos_caixa/fechamento_box").carteiraFinalCentavos, 9000);
  await assert.rejects(app.api.registrarPagamento({ ...app.input, valorCentavos: 4000 }, app.ctx), /fechado/);
  await app.boxes.reabrir({ caixaId: "box", motivo: "Corrigir baixa", operacaoId: "reopen-1" }, app.master);
  await app.api.registrarPagamento({ ...app.input, valorCentavos: 4000 }, app.ctx);
  const updated = await app.boxes.conferir({ caixaId: "box" }, app.ctx);
  assert.deepEqual(updated.inconsistencias, []);
  await app.boxes.fechar({ ...input, conferenciaId: updated.conferenciaId, valorInformadoCentavos: 54000 }, app.ctx);
  assert.equal(app.rows.get("caixas/box").status, "FECHADO");
  assert.equal(app.rows.get("caixas/box").saldoAtualCentavos, 54000);
  assert.equal(app.rows.get("clientes_operacionais/client").saldoDevedorCentavos, 8000);
  assert.equal(app.list("historico_fechamentos_caixa").length, 2);
  assert.equal(app.list("pagamentos").length, 1);
});

test("pagamento após conferência impede fechamento com saldo antigo", async () => {
  const app = ambiente();
  const old = await app.boxes.conferir({ caixaId: "box" }, app.ctx);
  await app.api.registrarPagamento(app.input, app.ctx);
  await assert.rejects(app.boxes.fechar({ caixaId: "box", valorInformadoCentavos: 50000, conferenciaId: old.conferenciaId }, app.ctx), /alteradas durante/);
  assert.equal(app.rows.get("caixas/box").status, "ABERTO");
  assert.equal(app.list("fechamentos_caixa").length, 0);
});

function conferenceInput() {
  return { box: { id: "box", dataOperacional: core.hojeSP(), saldoInicialCentavos: 10000, saldoAtualCentavos: 16000 },
    sales: [{ id: "sale", caixaId: "old", clienteId: "client", saldoDevedorCentavos: 9000 }],
    installments: [{ id: "part", vendaId: "sale", valorCentavos: 12000, valorPagoCentavos: 3000 }],
    payments: ["p1", "p2"].map(id => ({ id, vendaId: "sale", parcelaId: "part", valorCentavos: 3000, status: "CONFIRMADO" })),
    ledger: ["p1", "p2"].map(id => ({ id: "lf-" + id, origemId: id, tipoLancamento: "PAGAMENTO", natureza: "CREDITO", valorCentavos: 3000, statusLancamento: "CONFIRMADO" })),
    requests: [], visits: [], fail: (code, message) => { throw Error(code + ": " + message); } };
}

test("conferência bloqueia soma de pagamentos maior que baixa persistida na parcela", () => {
  const result = calcularConferencia(conferenceInput());
  assert.ok(result.inconsistencias.includes("PAGAMENTOS_PARCELA_DIVERGENTES:part"));
});

test("pagamentos parciais distintos cuja soma está persistida são aceitos", () => {
  const input = conferenceInput();
  input.installments[0].valorPagoCentavos = 6000;
  assert.deepEqual(calcularConferencia(input).inconsistencias, []);
});

test("estorno exige original, mesmo valor, natureza inversa e compensação única", () => {
  for (const change of [{ valorCentavos: 200 }, { natureza: "DEBITO" }, { reversaoDeId: "missing" }, { duplicate: true }]) {
    const input = conferenceInput();
    input.installments[0].valorPagoCentavos = 6000;
    input.ledger.push({ id: "expense", tipoLancamento: "GASTO", valorCentavos: 300, natureza: "DEBITO", statusLancamento: "ESTORNADO", estornoId: "reversal" });
    const reversal = { id: "reversal", tipoLancamento: "ESTORNO", valorCentavos: 300, natureza: "CREDITO", statusLancamento: "CONFIRMADO", reversaoDeId: "expense", ...change };
    input.ledger.push(reversal);
    if (change.duplicate) input.ledger.push({ ...reversal, id: "reversal2" });
    assert.ok(calcularConferencia(input).inconsistencias.some(s => /^ESTORNO_(ORFAO|INCONSISTENTE):/.test(s)));
  }
});

test("gasto aprovado não pode ser conciliado com crédito em vez de débito", () => {
  const input = conferenceInput();
  input.installments[0].valorPagoCentavos = 6000;
  input.requests.push({ id: "expense", tipo: "GASTO", status: "APROVADO", valorCentavos: 100 });
  input.ledger.push({ id: "lf-expense", origemId: "expense", tipoLancamento: "GASTO", natureza: "CREDITO", valorCentavos: 100 });
  input.box.saldoAtualCentavos += 100;
  assert.ok(calcularConferencia(input).inconsistencias.includes("MOVIMENTO_LEDGER:expense"));
});

test("Revisão bloqueia o vendedor sem reabrir nem mutar saldo; encerramento auditado e idempotente", async () => {
  const app=ambiente();
  app.put("caixas/box",{...app.rows.get("caixas/box"),status:"FECHADO",ativo:false,fechado:true});
  const before=app.rows.get("caixas/box");
  const start={caixaId:"box",decisao:"INICIAR_REVISAO",operacaoId:"review-1",motivo:"Conferir extrato"};
  await assert.rejects(app.boxes.tratar(start,app.ctx),{code:"permission-denied"});
  const opened=await app.boxes.tratar(start,app.master);
  assert.equal(opened.revisaoAtiva,true);
  assert.equal(app.rows.get("usuarios/seller").revisaoCaixaId,"box");
  assert.equal(app.rows.get("caixas/box").status,"FECHADO");
  assert.equal(app.rows.get("caixas/box").saldoAtualCentavos,before.saldoAtualCentavos);
  const audit=app.rows.get("historico_estados_caixa/"+opened.auditoriaId);
  assert.equal(audit.motivo,"Conferir extrato");
  assert.equal(audit.autorId,"master");
  assert.equal((await app.boxes.tratar(start,app.master)).modo,"IDEMPOTENTE");
  assert.equal(app.list("lancamentos_financeiros").length,0);
  await assert.rejects(app.boxes.tratar({...start,operacaoId:"review-2"},app.master),{code:"failed-precondition"});
  const end={...start,decisao:"ENCERRAR_REVISAO",operacaoId:"review-end",motivo:"Conferência concluída"};
  const closed=await app.boxes.tratar(end,app.master);
  assert.equal(closed.revisaoAtiva,false);
  assert.equal(app.rows.get("usuarios/seller").revisaoCaixaId,"");
  assert.equal(app.rows.get("caixas/box").status,"FECHADO");
  assert.equal(app.list("logs").length,2);
});
test("Revisão não admite caixa de outra empresa ou supervisor fora da equipe",async()=>{
  const app=ambiente();
  app.put("usuarios/sup",{clientePlataformaId:"tenant",authUid:"sup",cargoChave:"SUPERVISOR",status:"ATIVO",acessoLiberado:true,equipeId:"outra"});
  const start={caixaId:"box",decisao:"INICIAR_REVISAO",operacaoId:"review-3",motivo:"Conferir"};
  await assert.rejects(app.boxes.tratar(start,{auth:{uid:"sup"}}),{code:"permission-denied"});
  app.put("caixas/box",{...app.rows.get("caixas/box"),clientePlataformaId:"other"});
  await assert.rejects(app.boxes.tratar(start,app.master),{code:"permission-denied"});
  assert.equal(app.list("logs").length,0);
});

function prepararCarteiraAnterior(app, overrides={}) {
  const ontem=new Date(Date.parse(core.hojeSP()+"T12:00:00Z")-86400000).toISOString().slice(0,10);
  const anterior={clientePlataformaId:"tenant",vendedorId:"seller",vendedorAuthUid:"seller",status:"FECHADO",dataOperacional:ontem,carteiraFinalCentavos:0,fechamentoId:"fechamento_old-box"};
  app.put("caixas/old-box",anterior);
  app.put("fechamentos_caixa/fechamento_old-box",{
    ...anterior,caixaId:"old-box",carteiraFinalCentavos:12000,snapshotAuditoria:{carteiraFinalCentavos:12000},
    ...overrides
  });
  app.put("caixas/box",{...app.rows.get("caixas/box"),ultimoCaixaFechadoId:"old-box",carteiraInicialCentavos:0});
}

test("conferência herda carteira oficial anterior mesmo quando projeção legada é zero",async()=>{
  const app=ambiente();
  prepararCarteiraAnterior(app);
  const before=structuredClone(app.rows.get("caixas/box"));
  const snap=await app.boxes.conferir({caixaId:"box"},app.ctx);
  assert.equal(snap.carteiraInicialCentavos,12000);
  assert.equal(snap.carteiraFinalCentavos,12000);
  assert.deepEqual(app.rows.get("caixas/box"),before);
  await app.api.registrarPagamento(app.input,app.ctx);
  const paid=await app.boxes.conferir({caixaId:"box"},app.ctx);
  assert.equal(paid.carteiraInicialCentavos,12000);
  assert.equal(paid.carteiraFinalCentavos,9000);
  await app.boxes.fechar({caixaId:"box",valorInformadoCentavos:53000,conferenciaId:paid.conferenciaId},app.ctx);
  assert.equal(app.rows.get("caixas/box").carteiraInicialCentavos,12000);
  assert.equal(app.rows.get("caixas/box").carteiraFinalCentavos,9000);
  assert.equal(app.rows.get("caixas/old-box").carteiraFinalCentavos,0);
  assert.equal(app.rows.get("fechamentos_caixa/fechamento_old-box").carteiraFinalCentavos,12000);
});

for(const bad of [
  {clientePlataformaId:"outro-tenant"},
  {vendedorAuthUid:"outro-vendedor"},
  {snapshotAuditoria:{carteiraFinalCentavos:100}},
  {reaberto:true}
]) test("conferência bloqueia fechamento anterior inconsistente "+JSON.stringify(bad),async()=>{
  const app=ambiente();
  prepararCarteiraAnterior(app,bad);
  await assert.rejects(app.boxes.conferir({caixaId:"box"},app.ctx),/Fechamento anterior com carteira ou vínculo inconsistente/);
  assert.equal(app.rows.get("caixas/box").carteiraInicialCentavos,0);
});
