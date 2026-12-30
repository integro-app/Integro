"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {canEdit,validPeriod,progress,actualFor,overlap,sameSeries,criarMetas}=require("../functions/team-goals");

test("Somente master local ou gerente com concessão individual explícita configura metas",()=>{
  assert.equal(canEdit("MASTER_LOCAL",{}),true);
  assert.equal(canEdit("GERENTE",{permissoes:{equipe:{configurar_metas:true}},usarPermissoesPersonalizadas:false}),false);
  assert.equal(canEdit("GERENTE",{usarPermissoesPersonalizadas:true,permissoesUsuario:{equipe:{ver:true}}}),false);
  assert.equal(canEdit("GERENTE",{usarPermissoesPersonalizadas:true,permissoesUsuario:{equipe:{configurar_metas:true}}}),true);
  assert.equal(canEdit("SUPERVISOR",{usarPermissoesPersonalizadas:true,permissoesUsuario:{equipe:{configurar_metas:true}}}),false);
});
test("Valida datas, semana, mês, inclusive fevereiro e intervalos customizados",()=>{
  assert(validPeriod("2026-12-30","2026-12-30","DIARIA"));
  assert(!validPeriod("2026-12-30","2026-12-31","DIARIA"));
  assert(validPeriod("2026-12-28","2027-01-03","SEMANAL"));
  assert(!validPeriod("2026-12-29","2027-01-04","SEMANAL"));
  assert(validPeriod("2028-02-01","2028-02-29","MENSAL"));
  assert(!validPeriod("2027-02-01","2027-02-29","MENSAL"));
  assert(!validPeriod("2027-01-01","2028-02-01","PERSONALIZADA"));
});
const g={indicador:"vendas",cadencia:"MENSAL",inicio:"2026-12-01",fim:"2026-12-31",valorCentavos:10000,vendedorAuthUid:""};
test("Acompanhamento não converte dados desconhecidos em zero; gastos são teto",()=>{
  assert.equal(progress(g,null,"2026-12-30").situacao,"SEM_CONFIRMACAO");
  assert.equal(progress(g,10000,"2026-12-30").situacao,"ATINGIDA");
  assert.equal(progress(g,8000,"2026-12-30").percentual,80);
  assert.equal(progress(g,8000,"2027-01-01").situacao,"NAO_ATINGIDA");
  assert.equal(progress(g,0,"2026-11-30").situacao,"AGENDADA");
  const cap={...g,indicador:"gastos"};
  assert.equal(progress(cap,10000,"2026-12-30").situacao,"DENTRO_DO_LIMITE");
  assert.equal(progress(cap,10001,"2026-12-30").situacao,"LIMITE_EXCEDIDO");
  assert.equal(progress(cap,10000,"2027-01-01").situacao,"LIMITE_RESPEITADO");
});
test("Metas individuais e equipe não são a mesma série; cadências também são independentes",()=>{
  assert(overlap(g,{...g,inicio:"2026-12-31",fim:"2027-01-31"}));
  assert(!overlap(g,{...g,inicio:"2027-01-01",fim:"2027-01-31"}));
  assert(!sameSeries(g,{...g,vendedorAuthUid:"v1"}));
  assert(!sameSeries(g,{...g,cadencia:"DIARIA"}));
  assert(sameSeries(g,{...g}));
});
const tenant="empresa",team="norte",dia="2026-12-30";
const box=(v,id)=>({id,clientePlataformaId:tenant,equipeId:team,dataOperacional:dia,vendedorAuthUid:v,status:"ABERTO"});
const entry=(id,v,caixaId,valorCentavos)=>({id,clientePlataformaId:tenant,equipeId:team,dataOperacional:dia,vendedorAuthUid:v,caixaId,valorCentavos,statusLancamento:"CONFIRMADO",tipoLancamento:"VENDA",natureza:"DEBITO"});
test("Realizado conta somente ledger confirmado dos caixas da origem, desduplica e respeita corte",()=>{
  const a=entry("a","v1","b1",3000),b=entry("b","v2","b2",2000);
  const sources={tenant,team,today:dia,boxes:[box("v1","b1"),box("v2","b2")],ledger:[a,a,b,{...a,id:"x",clientePlataformaId:"outro"},{...a,id:"y",statusLancamento:"ESTORNADO"},{...a,id:"z",dataOperacional:"2026-12-31"}]};
  assert.equal(actualFor(g,sources),5000);
  assert.equal(actualFor({...g,vendedorAuthUid:"v1"},sources),3000);
  assert.equal(actualFor(g,{...sources,boxes:[]}),null);
  assert.equal(actualFor(g,{...sources,ledger:[{...a,caixaId:"ausente"}]}),null);
});
test("Recuperação líquida de estornos por origem, sem atribuição individual inventada",()=>{
  const gR={...g,indicador:"recuperacao"};
  const cases=[{id:"c1",clientePlataformaId:tenant,equipeOrigemId:team,vendedorOrigemAuthUid:"v1"},{id:"c2",clientePlataformaId:tenant,equipeOrigemId:team,vendedorOrigemAuthUid:"v2"}];
  const r={id:"rec",casoId:"c1",clientePlataformaId:tenant,dia,valorCentavos:2000,estornado:false};
  const source={tenant,team,today:dia,cases,receipts:[r,r,{...r,id:"estorno",estornado:true},{...r,casoId:"c2",valorCentavos:1000}],recoveryComplete:true};
  assert.equal(actualFor(gR,source),3000);
  assert.equal(actualFor({...gR,vendedorAuthUid:"v1"},source),2000);
  assert.equal(actualFor(gR,{...source,recoveryComplete:false}),null);
  assert.equal(actualFor({...gR,vendedorAuthUid:"v1"},{...source,cases:[{...cases[0],vendedorOrigemAuthUid:""},cases[1]]}),null);
});
test("A rota rejeita gestor sem concessão e equipe fora do escopo sem consultar banco",async()=>{
  class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code;}}
  let reads=0;
  const run=criarMetas({functions:{https:{HttpsError}},db:{collection(){reads++;throw Error("Consulta inesperada");}},diaAtual:()=>dia});
  await assert.rejects(run({acao:"METAS_SALVAR",equipeId:"norte"},{uid:"g",role:"GERENTE",tenant,allowed:["norte"],profile:{}}),{code:"permission-denied"});
  await assert.rejects(run({acao:"METAS_ALVOS",equipeId:"sul"},{uid:"g",role:"GERENTE",tenant,allowed:["norte"],profile:{usarPermissoesPersonalizadas:true,permissoesUsuario:{equipe:{configurar_metas:true}}}}),{code:"permission-denied"});
  assert.equal(reads,0);
});
test("Interface e regras: persistência exclusivamente por callable, com permissão explícita e proteção transacional",()=>{
  const ui=fs.readFileSync("js/modules/supervisor-operacao-unificada.js","utf8");
  const permissions=fs.readFileSync("js/usuarios-permissoes-config.js","utf8");
  const server=fs.readFileSync("functions/team-goals.js","utf8");
  const rules=fs.readFileSync("firestore.rules","utf8");
  assert(ui.includes("METAS_PROGRESSO")&&ui.includes("METAS_SALVAR")&&ui.includes("scope()===key"));
  assert(permissions.includes('"configurar_metas"')&&permissions.includes('!=="configurar_metas"'));
  assert(server.includes("db.runTransaction")&&server.includes("tx.create(audit")&&server.includes("fingerprint"));
  assert(!rules.includes("match /metas_operacionais"));
  assert.match(rules,/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
});
