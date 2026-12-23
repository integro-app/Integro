"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const financeiroService = fs.readFileSync(require.resolve("../js/services/financial-operations.js"), "utf8");
const financeiroUnificado = fs.readFileSync(require.resolve("../js/modules/financeiro-unificado.js"), "utf8");

function relatorioOperacional(options = {}) {
  const nodes = new Map(), downloads = [];
  const session = { tenant: "tenant-a", uid: "admin-a", allowed: true };
  const node = id => { if (!nodes.has(id)) nodes.set(id, {}); return nodes.get(id); };
  const upper = value => String(value ?? "").toUpperCase();
  const context = vm.createContext({
    Blob, console, setTimeout() {}, CustomEvent: class {},
    URL: { createObjectURL(blob) { downloads.push({ blob }); return "blob:test"; }, revokeObjectURL() {} },
    document: { addEventListener() {}, dispatchEvent() {}, getElementById: node, querySelectorAll: () => [],
      createElement: () => ({ click() { downloads.at(-1).filename = this.download; } }) },
    IntegroModuloUtils: {
      today: () => "2026-12-16", db: () => ({}), tenant: () => session.tenant,
      access: () => ({ perfil: options.profile || "master_local", authUid: session.uid }),
      user: () => ({ authUid: session.uid }), can: () => session.allowed,
      upper, key: value => String(value ?? "").toLowerCase(),
      dateValue: item => item.dataOperacional, dateLabel: item => item.dataOperacional,
      esc: value => String(value ?? ""), moneyCents: value => String(value), queryTenant: async () => []
    }
  });
  context.window = context;
  vm.runInContext(financeiroService, context);
  context.IntegroFinanceiroOperacional.listarLancamentosPorPeriodo = async config => options.rows ? options.rows(config) : [
    { id: "ledger-a", clientePlataformaId: session.tenant, dataOperacional: "2026-12-16", natureza: "CREDITO", valorCentavos: 100, tipoLancamento: "INGRESSO" }
  ];
  vm.runInContext(financeiroUnificado, context);
  return { api: context.IntegroFinanceiroUnificado, session, context, node, downloads };
}

test("exportação espera a consulta do novo período terminar", async () => {
  let release, pending = false;
  const app = relatorioOperacional({ rows: async () => pending ? new Promise(resolve => { release = resolve; }) : [] });
  await app.api.load();
  pending = true;
  const loading = app.api.setPeriod("hoje");
  assert.equal(app.api.exportCsv(), false);
  assert.equal(app.downloads.length, 0);
  release([]);
  await loading;
  assert.equal(app.api.exportCsv(), true);
  assert.equal(app.downloads[0].filename, "integro-financeiro-2026-12-16-2026-12-16.csv");
});

test("Financeiro recusa exportação da empresa ou usuário anterior", async () => {
  const app = relatorioOperacional({ profile: "financeiro" });
  await app.api.load();
  app.session.tenant = "tenant-b";
  assert.equal(app.api.exportCsv(), false);
  await app.api.load();
  app.session.uid = "admin-b";
  assert.equal(app.api.exportCsv(), false);
  assert.equal(app.downloads.length, 0);
});

test("cache parcial em tempo real preserva histórico completo e rejeita outra empresa", async () => {
  const base = { clientePlataformaId: "tenant-a", dataOperacional: "2026-12-16", natureza: "CREDITO", tipoLancamento: "INGRESSO" };
  const app = relatorioOperacional({ rows: async () => [
    { ...base, id: "antigo", valorCentavos: 100 }, { ...base, id: "recente", valorCentavos: 200 }
  ] });
  await app.api.load();
  app.context.lancamentosFinanceirosCache = [
    { ...base, id: "recente", valorCentavos: 250 }, { ...base, id: "novo", valorCentavos: 300 },
    { ...base, id: "outra-empresa", clientePlataformaId: "tenant-b", valorCentavos: 99999 }
  ];
  assert.equal(app.api.applyRealtimeData({ tenantId: "tenant-a", vendedorAuthUid: "admin-a" }), true);
  assert.equal(app.api.state.entries.length, 3);
  assert.equal(app.api.state.summary.saldoCentavos, 650);
  app.context.lancamentosFinanceirosCache = [{ ...base, id: "recente", valorCentavos: 250, excluido: true }];
  app.api.applyRealtimeData({ tenantId: "tenant-a" });
  assert.equal(app.api.state.summary.saldoCentavos, 400);
  assert.equal(app.api.applyRealtimeData({ tenantId: "tenant-b" }), false);
});

test("falha na atualização financeira bloqueia exportação do resultado anterior", async () => {
  let fail = false;
  const app = relatorioOperacional({ rows: async () => { if (fail) throw new Error("Falha de rede"); return []; } });
  await app.api.load();
  fail = true;
  assert.equal(await app.api.load(), false);
  assert.equal(app.api.exportCsv(), false);
  assert.equal(app.downloads.length, 0);
});

test("CSV financeiro trata referências que seriam executadas como fórmula", async () => {
  const app = relatorioOperacional({ rows: async () => [{
    id: "a", clientePlataformaId: "tenant-a", dataOperacional: "2026-12-16", origemId: "=1+1",
    natureza: "CREDITO", valorCentavos: 100, tipoLancamento: "INGRESSO"
  }] });
  await app.api.load();
  app.api.exportCsv();
  assert.match(await app.downloads[0].blob.text(), /"'=1\+1"/);
});

test("período personalizado invertido não dispara consulta financeira", async () => {
  let calls = 0;
  const app = relatorioOperacional({ rows: async () => { calls++; return []; } });
  await app.api.load();
  app.api.setPeriod("custom");
  app.node("finDataInicio").value = "2026-12-17";
  app.node("finDataFim").value = "2026-12-16";
  assert.equal(app.api.applyCustomPeriod(), false);
  assert.equal(calls, 1);
});

test("snapshot antigo do cache não substitui lançamento mais recente lido no servidor", async () => {
  const entry = { id: "a", clientePlataformaId: "tenant-a", dataOperacional: "2026-12-16", natureza: "CREDITO", tipoLancamento: "INGRESSO" };
  const app = relatorioOperacional({ rows: async () => [{ ...entry, valorCentavos: 200, atualizadoEmTexto: "2026-12-16T18:00:00Z" }] });
  await app.api.load();
  app.context.lancamentosFinanceirosCache = [{ ...entry, valorCentavos: 100, atualizadoEmTexto: "2026-12-16T17:00:00Z" }];
  app.api.applyRealtimeData({ tenantId: "tenant-a" });
  assert.equal(app.api.state.summary.saldoCentavos, 200);
  app.context.lancamentosFinanceirosCache = [{ ...entry, valorCentavos: 300, atualizadoEmTexto: "2026-12-16T19:00:00Z" }];
  app.api.applyRealtimeData({ tenantId: "tenant-a" });
  assert.equal(app.api.state.summary.saldoCentavos, 300);
});

test("correção de ingresso mantém total e CSV após atualização em tempo real, sem contar estorno duas vezes", async()=>{
 const base={clientePlataformaId:"tenant-a",dataOperacional:"2026-12-16",natureza:"CREDITO",tipoLancamento:"INGRESSO"};
 const original={...base,id:"orig",valorCentavos:30000};
 const app=relatorioOperacional({rows:async()=>[original]});
 await app.api.load();
 app.context.lancamentosFinanceirosCache=[
  {...original,statusLancamento:"ESTORNADO",estornoId:"reversal"},
  {...base,id:"reversal",tipoLancamento:"ESTORNO",natureza:"DEBITO",valorCentavos:30000,statusLancamento:"CONFIRMADO",reversaoDeId:"orig"},
  {...base,id:"new",valorCentavos:30000,statusLancamento:"CONFIRMADO"}
 ];
 assert.equal(app.api.applyRealtimeData({tenantId:"tenant-a",vendedorAuthUid:"admin-a"}),true);
 assert.equal(app.api.state.summary.totalCreditosCentavos,30000);
 assert.equal(app.api.state.summary.totalDebitosCentavos,0);
 assert.equal(app.api.state.summary.saldoCentavos,30000);
 assert.equal(app.api.exportCsv(),true);
 const csv=await app.downloads[0].blob.text();
 assert.equal(csv.split("\n").length,2);
 assert.doesNotMatch(csv,/ESTORNO/);
});
