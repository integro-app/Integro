"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function ambiente(options = {}) {
  const session = { tenant: "tenant-a", uid: "gestor" }, nodes = new Map(), calls = [], alerts = [];
  let closes = 0;
  const node = id => {
    if (["dashboard", "gestaoContent", "gestaoFinal"].includes(id) && !nodes.has(id)) return null;
    if (!nodes.has(id)) nodes.set(id, { value: "", disabled: false, dataset: {}, textContent: "", addEventListener(type, callback) { this[type] = callback; } });
    return nodes.get(id);
  };
  const window = {
    document: { getElementById: node, addEventListener() {} },
    State: { getUsuarios: () => [{ id: "destino", authUid: "destino", tipoUsuario: "vendedor", acessoLiberado: true, status: "ATIVO", clientePlataformaId: session.tenant }] },
    IntegroModuloUtils: {
      access: () => ({ perfil: "master_local", authUid: session.uid }), tenant: () => session.tenant,
      user: () => ({ nome: "Gestor" }), today: () => "2026-12-16", can: () => true,
      moneyCents: value => String(value || 0), esc: value => String(value || ""),
      openDrawer() {}, notify: message => alerts.push(message),
      closeDrawer() { if (options.failClose) throw new Error("Erro ao atualizar a interface"); closes++; }
    },
    IntegroCliente360: {
      confirmed: () => true, date: value => String(value || ""), operationalDay: value => String(value || ""),
      cents: (item, field) => Number(item[field] || 0), refresh: async () => {}
    },
    firebase: { app: () => ({ functions: () => ({ httpsCallable: name => async payload => {
      calls.push({ name, payload });
      return { data: options.call ? await options.call() : { ok: true, pendente: false } };
    } }) }) }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/modules/central-gestao.js"), "utf8"), { window, console });
  node("gestaoTransferReason").value = "Redistribuir carteira";
  node("gestaoTransferDestination").value = "destino";
  return { api: window.IntegroCentralGestao, session, node, nodes, calls, alerts, get closes() { return closes; } };
}

test("transferência aberta na empresa anterior não é enviada após mudar de contexto", async () => {
  const app = ambiente();
  app.api.openTransfer({ id: "cliente-a", vendedorAuthUid: "origem" });
  app.session.tenant = "tenant-b";
  await app.node("gestaoConfirmTransfer").click();
  assert.equal(app.calls.length, 0);
  assert.ok(app.alerts.some(message => /Reabra a transferência/.test(message)));
});

test("resposta antiga de transferência não fecha nem confirma a tela da nova empresa", async () => {
  let release;
  const app = ambiente({ call: () => new Promise(resolve => { release = resolve; }) });
  app.api.openTransfer({ id: "cliente-a", vendedorAuthUid: "origem" });
  const sending = app.node("gestaoConfirmTransfer").click();
  app.session.tenant = "tenant-b";
  release({ ok: true, pendente: false });
  await sending;
  assert.equal(app.closes, 0);
  assert.equal(app.alerts.length, 0);
});

test("transferência concluída mostra retorno em português e mantém a operação estável", async () => {
  const app = ambiente();
  app.api.openTransfer({ id: "cliente-a", vendedorAuthUid: "origem" });
  await app.node("gestaoConfirmTransfer").click();
  assert.equal(app.node("gestaoTransferStatus").textContent, "Transferência confirmada.");
  assert.ok(app.calls[0].payload.operacaoId);
  assert.equal(app.closes, 1);
});

test("decisão de outra empresa não aparece como ação autorizada", async () => {
  const app = ambiente();
  const request = { source: "transfer", id: "sol-b", clientePlataformaId: "tenant-b" };
  assert.equal(app.api.canDecide(request), false);
  await app.api.decide(request, "APROVAR");
  assert.equal(app.calls.length, 0);
});

test("decisão gravada mantém confirmação quando falha apenas o fechamento da interface", async () => {
  const app = ambiente({ failClose: true });
  app.node("gestaoDecisionReason").value = "Conferido";
  await app.api.decide({ source: "transfer", id: "sol-a", clientePlataformaId: "tenant-a" }, "APROVAR");
  assert.equal(app.calls.length, 1);
  assert.equal(app.node("gestaoConfirmDecision").dataset.operationState, "CONFIRMED");
  assert.equal(app.node("gestaoConfirmDecision").disabled, true);
  assert.match(app.node("gestaoDecisionStatus").textContent, /Decisão confirmada/);
});

test("consulta de aprovações incompleta não informa zero pendências", () => {
  const app = ambiente();
  const button = { dataset: {} }, attention = {};
  app.nodes.set("gestaoFinal", { querySelector: () => button, querySelectorAll: () => [attention] });
  app.api.state.loadedAt = Date.now();
  app.api.state.errors = ["Consulta indisponível"];
  app.api.updatePendingCount();
  assert.match(button.textContent, /consulta incompleta/);
  assert.equal(button.dataset.pendingCount, "");
  assert.equal(attention.hidden, false);
});
