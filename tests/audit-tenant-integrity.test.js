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

test("distingue destino sem tenant, conflito real e ausência de vínculo", () => {
  const report = audit({
    clientes_integro: map([["a",{}],["b",{}]]),
    clientes_operacionais: map([["ca",{clientePlataformaId:"a"}]]),
    caixas: map([["box",{clientePlataformaId:"a"}]]),
    vendas: map([["sale",{clientePlataformaId:"a",clienteId:"ca",caixaId:"box"}]]),
    parcelas: map([["missing",{vendaId:"sale",clienteId:"ca"}],["other",{clientePlataformaId:"b",vendaId:"sale",clienteId:"ca"}]]),
    pagamentos: map([["p1",{clientePlataformaId:"a",vendaId:"sale",clienteId:"ca",parcelaId:"missing",caixaId:"box"}],["p2",{clientePlataformaId:"a",vendaId:"sale",clienteId:"ca",parcelaId:"other"}]])
  });
  const s = summarize(report);
  assert.equal(s.details.pagamentos.REFERENCIA_SEM_EMPRESA.parcelas,1);
  assert.equal(s.details.pagamentos.REFERENCIA_OUTRA_EMPRESA.parcelas,1);
  assert.equal(s.details.pagamentos.VINCULO_AUSENTE.caixas,1);
  assert.equal(s.details.parcelas.EMPRESA_AUSENTE.EVIDENCIA_TENANT_UNICA,1);
  assert.equal(s.documentsRead,9);
});
test("não confunde alias de Auth com canônico de outra empresa nem escolhe cliente ambíguo", () => {
  const report = audit({
    clientes_integro: map([["a",{}],["b",{}]]),
    usuarios: map([["u",{authUid:"u",clientePlataformaId:"a",acessoLiberado:true}],["alias",{authUid:"u",clientePlataformaId:"a",acessoLiberado:true}],["other",{authUid:"u",clientePlataformaId:"b",acessoLiberado:true}]]),
    clientes_operacionais: map([["same",{clientePlataformaId:"a"}]]),
    clientes: map([["same",{clientePlataformaId:"b"}]]),
    vendas: map([["s",{clientePlataformaId:"a",clienteId:"same"}]])
  });
  const s = summarize(report);
  assert.equal(s.details.usuarios.AUTH_UID_DIVERGENTE.ALIAS_MESMO_TENANT,1);
  assert.equal(s.details.usuarios.AUTH_UID_DIVERGENTE.CANONICO_OUTRA_EMPRESA,1);
  assert.equal(s.details.vendas.REFERENCIA_CLIENTE_AMBIGUA.cliente,1);
});

const {planRegularization,summarizePlan} = require("../functions/scripts/audit-tenant-integrity");
function fixture() {
  const common={clientePlataformaId:"a",clienteId:"client-secret"};
  return {
    clientes_integro:map([["a",{}],["b",{}]]),
    clientes_operacionais:map([["client-secret",{clientePlataformaId:"a"}]]),
    clientes:map([]),
    caixas:map([["box",{clientePlataformaId:"a"}]]),
    vendas:map([["sale",{...common,caixaId:"box"}]]),
    parcelas:map([["parcel-secret",{...common,vendaId:"sale"}]]),
    pagamentos:map([["payment-secret",{...common,vendaId:"sale",caixaId:"box",status:"CONFIRMADO",valorCentavos:3000}]]),
    lancamentos_financeiros:map([["l",{clientePlataformaId:"a",origemId:"payment-secret",tipoLancamento:"PAGAMENTO",origem:"PAGAMENTO",natureza:"CREDITO",statusLancamento:"CONFIRMADO",caixaId:"box",valorCentavos:3000,metadados:{vendaId:"sale",parcelaId:"parcel-secret"}}]])
  };
}
test("plano recupera exclusivamente a parcela explícita no ledger e simula sem gravar",()=>{
  const rows=fixture();
  const plan=planRegularization(rows);
  assert.equal(plan.candidateDocuments,1);
  assert.equal(plan.simulatedIssues,0);
  assert.deepEqual(plan.proposals[0].patch,{parcelaId:"parcel-secret"});
  assert.equal(rows.pagamentos.get("payment-secret").parcelaId,undefined);
  assert.equal(rows.pagamentos.get("payment-secret").valorCentavos,3000);
  assert.doesNotMatch(JSON.stringify(summarizePlan(plan)),/secret/);
});
test("plano não inventa parcela por venda, data ou valor e rejeita divergências",()=>{
  for(const mutate of [
    r=>delete r.lancamentos_financeiros.get("l").metadados.parcelaId,
    r=>r.lancamentos_financeiros.get("l").valorCentavos=3001,
    r=>r.parcelas.get("parcel-secret").clientePlataformaId="b",
    r=>r.lancamentos_financeiros.set("duplicate",{...r.lancamentos_financeiros.get("l")}),
    r=>r.pagamentos.get("payment-secret").status="ESTORNADO",
    r=>r.lancamentos_financeiros.get("l").metadados.vendaId="different",
    r=>r.clientes.set("client-secret",{clientePlataformaId:"b"})
  ]){
    const rows=fixture();mutate(rows);
    assert.equal(planRegularization(rows).candidateDocuments,0);
  }
});
