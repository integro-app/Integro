"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),policy=require("../functions/operational-approval-policy");
const op={tipo:"VENDA",responsavelUid:"vendedor-a",equipeId:"norte",valorCentavos:10000};
const rule=(more={})=>({id:"r1",tipo:"VENDA",escopo:"EMPRESA",ativo:true,limiteOperacaoCentavos:10000,...more});
const config=(...regras)=>({versao:1,regras});
test("ausência de regras é neutra e limite exato permite a operação",()=>{
  assert.equal(policy.evaluatePolicy(null,op).exigeAprovacao,false);
  assert.equal(policy.evaluatePolicy(config(rule()),op).exigeAprovacao,false);
  assert.equal(policy.evaluatePolicy(config(rule()),{...op,valorCentavos:10001}).exigeAprovacao,true);
});
test("regras combinadas aplicam o limite mais restritivo sem sobrescrever empresa ou equipe",()=>{
  const c=config(rule({limiteOperacaoCentavos:20000}),rule({id:"r2",escopo:"EQUIPE",alvoId:"norte",limiteOperacaoCentavos:8000}),rule({id:"r3",escopo:"USUARIO",alvoId:"vendedor-a",limiteOperacaoCentavos:6000}));
  assert.deepEqual(policy.evaluatePolicy(c,op).motivos.map(m=>m.regraId),["r2","r3"]);
  assert.equal(policy.evaluatePolicy(c,{...op,responsavelUid:"vendedor-b",equipeId:"sul"}).exigeAprovacao,false);
});
test("zero exige aprovação para qualquer valor; regra desativada e outro tipo não afetam venda",()=>{
  assert.equal(policy.evaluatePolicy(config(rule({limiteOperacaoCentavos:0})),op).exigeAprovacao,true);
  assert.equal(policy.evaluatePolicy(config(rule({ativo:false,limiteOperacaoCentavos:0}),rule({id:"r2",tipo:"GASTO",limiteOperacaoCentavos:0})),op).exigeAprovacao,false);
});
test("nenhum acumulado diário é aceito: a política aprovada é por operação",()=>{
  assert.throws(()=>policy.normalizePolicy(config(rule({limiteDiarioCentavos:100000}))),/inválida/);
  for(let i=0;i<3;i++)assert.equal(policy.evaluatePolicy(config(rule()),op).exigeAprovacao,false);
});
test("rejeita valores imprecisos, escopos indevidos, regras duplicadas e campos inesperados",()=>{
  for(const r of [rule({limiteOperacaoCentavos:-1}),rule({limiteOperacaoCentavos:1.5}),rule({limiteOperacaoCentavos:"100"}),rule({limiteOperacaoCentavos:null}),rule({escopo:"OUTRO"}),rule({alvoId:"empresa-b"}),rule({escopo:"USUARIO",alvoId:""}),rule({foo:true})])assert.throws(()=>policy.normalizePolicy(config(r)));
  assert.throws(()=>policy.normalizePolicy(config(rule(),rule({id:"r2"}))),/duplicada/);
  assert.throws(()=>policy.evaluatePolicy(config(rule()),{...op,valorCentavos:0}));
});
test("gasto e quitação têm regras separadas e avaliam o valor exato em centavos",()=>{
  const rules=config(rule({tipo:"GASTO",limiteOperacaoCentavos:100}),rule({id:"r2",tipo:"QUITACAO",limiteOperacaoCentavos:200}));
  assert.equal(policy.evaluatePolicy(rules,{...op,tipo:"GASTO",valorCentavos:101}).exigeAprovacao,true);
  assert.equal(policy.evaluatePolicy(rules,{...op,tipo:"QUITACAO",valorCentavos:200}).exigeAprovacao,false);
  assert.equal(policy.evaluatePolicy(rules,{...op,tipo:"QUITACAO",valorCentavos:201}).exigeAprovacao,true);
});
