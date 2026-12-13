const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("movimentações do caixa e contas empresariais mantêm entradas separadas", () => {
  const navigation = source("js/unified-navigation.js");
  assert.match(navigation, /if \(item\.id === "movimentacoes"[^]*?return abrirFinanceiroOperacional\("lancamentos"/);
  assert.match(navigation, /if \(item\.id === "financeiro"\)[^]*?return abrirFinanceiroEmpresarial\(elemento, "dashboard"\)/);
  const loader = source("js/modules/unified-module-utils.js");
  assert.doesNotMatch(loader, /enterprise-finance-operation-(bridge|approval-guard)\.js|controle-financeiro-operacao-bridge\.js/);
});

test("baixa de conta empresarial não grava caixa ou ledger operacional", () => {
  const backend = source("functions/enterprise-finance-payments.js");
  assert.match(backend, /collection\("financeiro_contas"\)/);
  assert.match(backend, /collection\("financeiro_pagamentos"\)/);
  assert.doesNotMatch(backend, /collection\("(caixas|lancamentos_financeiros)"\)/);
  const index = source("functions/index.js");
  assert.match(index, /exports\.registrarPagamentoFinanceiroEmpresarial\s*=/);
  assert.doesNotMatch(index, /exports\.aprovarRetiradaRecursoEmpresa\s*=/);
});
