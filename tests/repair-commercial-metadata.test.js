"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {plan}=require("../functions/scripts/repair-commercial-metadata");
const core=require("../functions/financial-core");
const map=o=>new Map(Object.entries(o));
function fixture(){
 const p=core.pagamentoIdDeterministico({tenantId:"a",caixaId:"box",vendaId:"s",parcelaId:"p"});
 const common={clientePlataformaId:"a",clienteId:"c"};
 return {p,rows:{clientes_integro:map({a:{},b:{}}),clientes_plataforma:map({}),clientes_operacionais:map({c:{clientePlataformaId:"a"}}),clientes:map({}),vendas:map({s:{...common,valorTotalVendaCentavos:10000,totalPagoCentavos:3000,saldoDevedorCentavos:7000}}),parcelas:map({p:{...common,vendaId:"s",ultimoPagamentoId:p,valorCentavos:10000,valorPagoCentavos:3000}}),pagamentos:map({[p]:{...common,vendaId:"s",caixaId:"box",status:"CONFIRMADO",valorCentavos:3000}}),caixas:map({box:{clientePlataformaId:"a"}})}};
}
test("comprova vínculo determinístico e saldo derivado, sem alterar original",()=>{
 const {rows,p}=fixture(),result=plan(rows);
 assert.equal(result.patches.length,2);
 assert.deepEqual(result.patches[0].patch,{parcelaId:"p"});
 assert.deepEqual(result.patches[1].patch,{saldoParcelaCentavos:7000,saldoParcela:70});
 assert.equal(rows.pagamentos.get(p).parcelaId,undefined);
 for(const x of result.patches)Object.assign(rows[x.collection].get(x.document),x.patch);
 assert.equal(plan(rows).patches.length,0);
});
test("divergência, tenant errado, alias monetário e ponteiro ambíguo bloqueiam toda a venda",()=>{
 for(const change of [
  (r,p)=>r.pagamentos.get(p).clientePlataformaId="b",
  r=>r.vendas.get("s").totalPagoCentavos=3100,
  (r,p)=>r.pagamentos.get(p).valorPago=1,
  (r,p)=>r.parcelas.set("other",{...r.parcelas.get("p"),ultimoPagamentoId:p,vendaId:"other"}),
  r=>r.parcelas.get("p").saldoParcelaCentavos=2,
  r=>delete r.parcelas.get("p").ultimoPagamentoId
 ]){const {rows,p}=fixture();change(rows,p);assert.equal(plan(rows).patches.length,0);}
});
test("saldo derivado pode ser preenchido quando pagamento já tem vínculo",()=>{
 const {rows,p}=fixture();rows.pagamentos.get(p).parcelaId="p";
 const result=plan(rows);assert.equal(result.counts.paymentLinks,0);assert.equal(result.counts.derivedParcelBalances,1);
});
