"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {audit,summarize} = require("../functions/scripts/audit-tenant-integrity");
const map = entries => new Map(entries);
test("auditoria aceita clientes com mesmo CPF em empresas distintas e vínculos corretos", () => {
  const report = audit({
    clientes_integro: map([["a",{}],["b",{}]]),
    clientes_operacionais: map([["ca",{clientePlataformaId:"a",documentoNormalizado:"12345678909"}],["cb",{clientePlataformaId:"b",documentoNormalizado:"12345678909"}]]),
    caixas: map([["box",{clientePlataformaId:"a"}]]),
    vendas: map([["sale",{clientePlataformaId:"a",clienteOperacionalId:"ca",caixaId:"box"}]]),
    parcelas: map([["p",{clientePlataformaId:"a",vendaId:"sale",clienteOperacionalId:"ca"}]]),
    pagamentos: map([["pay",{clientePlataformaId:"a",vendaId:"sale",clienteOperacionalId:"ca",parcelaId:"p",caixaId:"box"}]])
  });
  assert.equal(report.ok,true);
});
test("auditoria denuncia vínculos cruzados e não divulga identificadores no relatório agregado", () => {
  const report = audit({
    clientes_integro: map([["a",{}],["b",{}]]),
    clientes_operacionais: map([["cliente-secreto",{clientePlataformaId:"b"}]]),
    caixas: map([["caixa-secreto",{clientePlataformaId:"a"}]]),
    vendas: map([["venda-secreta",{clientePlataformaId:"a",clienteOperacionalId:"cliente-secreto",caixaId:"caixa-secreto"}]])
  });
  const summary = summarize(report);
  assert.equal(summary.ok,false);
  assert.equal(summary.groups.vendas.REFERENCIA_OUTRA_EMPRESA,1);
  assert.doesNotMatch(JSON.stringify(summary),/secreto|secreta/);
});
