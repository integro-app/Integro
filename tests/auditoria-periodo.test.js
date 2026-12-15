"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");

function panel(annotations){
  const elements=Object.fromEntries(["auditoriaUnificadaRoot","audTitle","audContent","audType","audStart","audEnd"].map(id=>[id,{value:"",innerHTML:""}]));
  const document={getElementById:id=>elements[id],querySelectorAll:()=>[],addEventListener(){}};
  const window={IntegroAcesso:{acessoUsuario:()=>({perfil:"auditor"}),pode:()=>true}};
  const context=vm.createContext({window,document,console});
  for(const script of ["unified-module-utils.js","auditoria-unificada.js"])
    vm.runInContext(fs.readFileSync(path.join(__dirname,"../js/modules",script),"utf8"),context);
  const api=window.IntegroAuditoriaUnificada;
  api.state.lastLoadedAt=Date.now();
  api.state.data.logs=annotations;
  return {elements, async period(from,to){
    elements.audStart.value=from;
    elements.audEnd.value=to;
    assert.equal(await api.load(),true);
    return elements.audContent.innerHTML;
  }};
}

test("Auditoria usa dia de São Paulo para filtrar e exibir eventos na virada UTC", async()=>{
  const app=panel([
    {id:"antes-da-meia-noite",criadoEm:{seconds:Date.parse("2026-12-15T01:30:00Z")/1000}},
    {id:"depois-da-meia-noite",criadoEmTexto:"2026-12-15T00:30:00-03:00"},
    {id:"data-legada-local",dataHora:"14/12/2026 23:45"}
  ]);
  const dia14=await app.period("2026-12-14","2026-12-14");
  assert.match(dia14,/antes-da-meia-noite/);
  assert.match(dia14,/14\/12\/2026[^<]*22:30/);
  assert.match(dia14,/data-legada-local/);
  assert.doesNotMatch(dia14,/depois-da-meia-noite/);
  const dia15=await app.period("2026-12-15","2026-12-15");
  assert.match(dia15,/depois-da-meia-noite/);
  assert.doesNotMatch(dia15,/antes-da-meia-noite|data-legada-local/);
});

test("Auditoria limpa os dois limites do período sem recarregar o painel", async()=>{
  const app=panel([{id:"primeiro-evento",dataOperacional:"2026-12-14"},{id:"segundo-evento",dataOperacional:"2026-12-15"}]);
  assert.doesNotMatch(await app.period("2026-12-15","2026-12-15"),/primeiro-evento/);
  const aberto=await app.period("","");
  assert.match(aberto,/primeiro-evento/);
  assert.match(aberto,/segundo-evento/);
});
