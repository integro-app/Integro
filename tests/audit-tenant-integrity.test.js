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

const {historicalPaymentEvidence,summarizeHistorical,readPaymentLogs} = require("../functions/scripts/audit-tenant-integrity");
function historicalFixture() {
  const rows=fixture();
  rows.lancamentos_financeiros.clear();
  rows.parcelas.get("parcel-secret").ultimoPagamentoId="payment-secret";
  rows.parcelas.get("parcel-secret").valorPagoCentavos=3000;
  const logs=map([["payment-secret",[{tipoAcao:"REGISTRAR_PAGAMENTO",clientePlataformaId:"a",pagamentoId:"payment-secret",parcelaId:"parcel-secret",vendaId:"sale",caixaId:"box",clienteId:"client-secret",valorNovoCentavos:3000}]]]);
  return {rows,logs};
}
test("histórico recupera candidato com log explícito e ponteiro corroborado, sem alterar saldo",()=>{
  const {rows,logs}=historicalFixture();
  const plan=historicalPaymentEvidence(rows,logs);
  assert.equal(plan.paymentsReviewed,1);
  assert.equal(plan.candidateDocuments,1);
  assert.equal(plan.simulatedIssues,0);
  assert.equal(rows.pagamentos.get("payment-secret").parcelaId,undefined);
  assert.equal(rows.parcelas.get("parcel-secret").valorPagoCentavos,3000);
  assert.doesNotMatch(JSON.stringify(summarizeHistorical(plan)),/secret/);
});
test("histórico rejeita ausência, conflito, valor divergente, não pagamento e duplicidade",()=>{
  for (const mutate of [
    (r,l)=>l.clear(),
    r=>delete r.parcelas.get("parcel-secret").ultimoPagamentoId,
    (r,l)=>l.get("payment-secret")[0].clientePlataformaId="b",
    (r,l)=>l.get("payment-secret")[0].valorNovoCentavos=1,
    r=>r.parcelas.get("parcel-secret").valorPagoCentavos=3001,
    (r,l)=>l.get("payment-secret").push({...l.get("payment-secret")[0],parcelaId:"other"}),
    r=>r.historicoCobrancas=map([["h",{clientePlataformaId:"a",pagamentoId:"payment-secret",parcelaId:"parcel-secret",tipo:"NAO_PAGAMENTO",vendaId:"sale",caixaId:"box",clienteId:"client-secret"}]]),
    r=>r.pagamentos.set("other",{...r.pagamentos.get("payment-secret"),parcelaId:"parcel-secret"})
  ]) {
    const {rows,logs}=historicalFixture();mutate(rows,logs);
    assert.equal(historicalPaymentEvidence(rows,logs).candidateDocuments,0);
  }
});
test("busca de logs por ID exato e limite de leitura sem gravar",async()=>{
  const {rows}=historicalFixture();
  const calls=[];
  const db={collection(c){calls.push(c);return {where(...a){calls.push(a);return {limit(n){calls.push(n);return {async get(){return {size:0,docs:[]}}}}}}}}};
  const result=await readPaymentLogs(db,audit(rows));
  assert.deepEqual(calls,["logs",["pagamentoId","==","payment-secret"],51]);
  assert.deepEqual(result.get("payment-secret"),[]);
});

const {reconcile}=require("../functions/scripts/audit-financial-reconciliation");
test("conciliação em centavos separa tenants e não duplica lançamento financeiro",()=>{
  const r=fixture(), sale=r.vendas.get("sale"), parcel=r.parcelas.get("parcel-secret"), pay=r.pagamentos.get("payment-secret");
  Object.assign(sale,{status:"ATIVA",valorTotalVendaCentavos:12000,totalPagoCentavos:3000,saldoDevedorCentavos:9000});
  Object.assign(parcel,{valorCentavos:12000,valorPagoCentavos:3000,saldoParcelaCentavos:9000});
  Object.assign(pay,{parcelaId:"parcel-secret"});
  Object.assign(r.clientes_operacionais.get("client-secret"),{saldoDevedorCentavos:9000});
  Object.assign(r.caixas.get("box"),{saldoInicialCentavos:10000,saldoAtualCentavos:13000});
  const result=reconcile(r);
  for(const k of ["vendas_equacao","vendas_recebimentos","vendas_parcelas","clientes_carteira","parcelas_baixas","parcelas_equacao","caixas_ledger_disponivel"])assert.equal(result.groups[k].COINCIDE,1,k);
  assert.equal(result.writes,0);
  assert.doesNotMatch(JSON.stringify(result),/secret/);
  pay.clientePlataformaId="b";
  const mismatch=reconcile(r);
  assert.equal(mismatch.groups.pagamentos.NAO_VERIFICAVEL,1);
  assert.equal(mismatch.groups.vendas_recebimentos.DIVERGENTE,1);
});
test("conciliação distingue saldo divergente de campo ausente e parcela sem vínculo",()=>{
  const r=fixture();
  Object.assign(r.vendas.get("sale"),{status:"ATIVA",valorTotalVendaCentavos:12000,totalPagoCentavos:3000,saldoDevedorCentavos:8000});
  Object.assign(r.parcelas.get("parcel-secret"),{valorPagoCentavos:3000});
  const result=reconcile(r);
  assert.equal(result.groups.vendas_equacao.DIVERGENTE,1);
  assert.equal(result.groups.parcelas_baixas.NAO_VERIFICAVEL,1);
  assert.equal(result.groups.caixas_ledger_disponivel.NAO_VERIFICAVEL,1);
});

const {diagnoseReceipts}=require("../functions/scripts/audit-financial-reconciliation");
test("diagnóstico localiza diferença de venda sem inventar pagamento ou transferir tenant",()=>{
  const r=fixture();
  Object.assign(r.vendas.get("sale"),{status:"ATIVA",totalPagoCentavos:4000});
  Object.assign(r.parcelas.get("parcel-secret"),{valorPagoCentavos:4000});
  const p=r.pagamentos.get("payment-secret");
  p.parcelaId="parcel-secret";
  r.pagamentos.set("legacy-secret",{...p,clientePlataformaId:"",valorCentavos:1000});
  const d=diagnoseReceipts(r);
  assert.equal(d.results.VENDAS_COM_DIFERENCA,1);
  assert.equal(d.results.PARCELAS_COINCIDEM_COM_TOTAL_GRAVADO,1);
  assert.equal(d.results.DIFERENCA_COINCIDE_COM_PAGAMENTOS_SEM_TENANT,1);
  assert.equal(d.candidateDocuments,0);
  assert.equal(d.writes,0);
  assert.doesNotMatch(JSON.stringify(d),/secret/);
});
test("diagnóstico não confunde valor divergente de alias com prova de regularização",()=>{
  const r=fixture();
  Object.assign(r.vendas.get("sale"),{status:"ATIVA",totalPagoCentavos:2000});
  Object.assign(r.pagamentos.get("payment-secret"),{valorPago:20});
  const d=diagnoseReceipts(r);
  assert.equal(d.results.TOTAL_GRAVADO_MENOR,1);
  assert.equal(d.results.ALIASES_VALOR_DIVERGENTES,1);
  assert.equal(d.candidateDocuments,0);
});
