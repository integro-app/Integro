"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");

function panel(annotations,options={}){
  const elements=Object.fromEntries(["auditoriaUnificadaRoot","audTitle","audContent","audType","audStart","audEnd","audSearch","audApprovalStatus","audStatus","audKpiLogs","audKpiUsuarios","audKpiFinanceiro","audKpiCaixas"].map(id=>[id,{value:"",innerHTML:""}]));
  const session={tenant:"tenant-a",uid:"auditor-a",allowed:true},downloads=[],drawers=[];
  const document={getElementById:id=>elements[id],querySelectorAll:()=>[],addEventListener(){},
    body:{appendChild(){}},createElement:()=>({click(){downloads.push(this.download);},remove(){}})};
  const window={State:{getTenantId:()=>session.tenant,getUsuario:()=>({authUid:session.uid})},
    IntegroAcesso:{acessoUsuario:()=>({perfil:"auditor",authUid:session.uid}),pode:()=>session.allowed},
    abrirDrawer:(...args)=>drawers.push(args)};
  const context=vm.createContext({window,document,console,Blob,URL:{createObjectURL:()=>"blob:export",revokeObjectURL(){}},setTimeout:fn=>fn()});
  for(const script of ["unified-module-utils.js","auditoria-unificada.js"])
    vm.runInContext(fs.readFileSync(path.join(__dirname,"../js/modules",script),"utf8"),context);
  const api=window.IntegroAuditoriaUnificada;
  window.IntegroModuloUtils={...window.IntegroModuloUtils,
    queryTenant:async name=>options.query?options.query(name,session):name==="logs"?annotations:[]};
  return {elements,api,session,downloads,drawers, async period(from,to){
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

test("Auditor troca empresa sem reutilizar nem exportar registros do cache anterior",async()=>{
  const app=panel([],{query:async(name,session)=>name==="logs"?[{id:"evento-"+session.tenant}]:[]});
  await app.api.load();
  assert.match(app.elements.audContent.innerHTML,/evento-tenant-a/);
  app.session.tenant="tenant-b";
  app.api.exportCsv();
  assert.equal(app.downloads.length,0);
  assert.equal(app.api.state.data.logs.length,0);
  assert.doesNotMatch(app.elements.audContent.innerHTML,/evento-tenant-a/);
  await app.api.load();
  assert.match(app.elements.audContent.innerHTML,/evento-tenant-b/);
});

test("resposta antiga do Auditor não substitui dados nem limpa a nova consulta em andamento",async()=>{
  const pending=new Map();
  const app=panel([],{query:(name,session)=>name==="logs"?new Promise(resolve=>pending.set(session.tenant,resolve)):[]});
  const first=app.api.load();
  app.session.tenant="tenant-b";
  const second=app.api.load();
  const current=app.api.state.loading;
  pending.get("tenant-a")([{id:"evento-antigo"}]);
  assert.equal(await first,false);
  assert.equal(app.api.state.loading,current);
  pending.get("tenant-b")([{id:"evento-atual"}]);
  assert.equal(await second,true);
  assert.equal(app.api.state.data.logs[0].id,"evento-atual");
  assert.doesNotMatch(app.elements.audContent.innerHTML,/evento-antigo/);
});

test("permissão revogada remove registros da tela, do detalhe e da exportação",async()=>{
  const app=panel([{id:"evento-privado"}]);
  await app.api.load();
  app.session.allowed=false;
  app.api.openDetail(0);
  app.api.exportCsv();
  assert.equal(app.downloads.length,0);
  assert.equal(app.drawers.length,0);
  assert.equal(app.api.state.data.logs.length,0);
  assert.doesNotMatch(app.elements.audContent.innerHTML,/evento-privado/);
});

test("falha ao atualizar Auditor bloqueia exportação antiga e permite nova tentativa imediata",async()=>{
  let failure=false;
  const app=panel([],{query:async name=>{
    if(failure)throw new Error("Consulta indisponível");
    return name==="logs"?[{id:"evento-validado"}]:[];
  }});
  await app.api.load();
  failure=true;
  assert.equal(await app.api.load(true),false);
  app.api.exportCsv();
  assert.equal(app.downloads.length,0);
  failure=false;
  assert.equal(await app.api.load(),true);
  app.api.exportCsv();
  assert.equal(app.downloads.length,1);
});

test("Auditoria limpa os dois limites do período sem recarregar o painel", async()=>{
  const app=panel([{id:"primeiro-evento",dataOperacional:"2026-12-14"},{id:"segundo-evento",dataOperacional:"2026-12-15"}]);
  assert.doesNotMatch(await app.period("2026-12-15","2026-12-15"),/primeiro-evento/);
  const aberto=await app.period("","");
  assert.match(aberto,/primeiro-evento/);
  assert.match(aberto,/segundo-evento/);
});


test("Histórico de aprovações usa apenas decisões auditadas com autor e referência, sem ações",async()=>{
  const app=panel([],{query:async name=>name==="logs"?[
    {id:"log-pendente",tipoAcao:"OPERACAO_AGUARDANDO_APROVACAO",solicitacaoId:"pendente",criadoEmTexto:"2026-12-30T17:00:00Z"},
    {id:"log-aprovada",tipoAcao:"OPERACAO_APROVADA_EXECUTADA",tipoOperacao:"VENDA",solicitacaoId:"req-aprovada",usuarioAuthUid:"uid-gestor",criadoEmTexto:"2026-12-30T17:10:00Z"},
    {id:"log-recusada",tipoAcao:"SOLICITACAO_FINANCEIRA_RECUSADA",tipoSolicitacao:"GASTO",solicitacaoId:"req-recusada",usuarioNome:"Gestor B",motivo:"Conferência",criadoEmTexto:"2026-12-30T17:20:00Z"},
    {id:"log-ingresso",tipoAcao:"SOLICITACAO_FINANCEIRA_LANCADA",tipoLancamento:"INGRESSO",lancamentoId:"lanc-1",usuarioAuthUid:"uid-gestor",criadoEmTexto:"2026-12-30T17:30:00Z"}
  ]:name==="usuarios"?[{id:"u1",authUid:"uid-gestor",nome:"Gestor A"}]:name==="lancamentos_financeiros"?[{id:"lanc-1",metadados:{solicitacaoId:"req-ingresso"}}]:[]});
  await app.api.load();
  app.api.openTab("aprovacoes");
  let html=app.elements.audContent.innerHTML;
  assert.match(html,/req-aprovada/);assert.match(html,/req-recusada/);assert.match(html,/req-ingresso/);assert.match(html,/Gestor A/);assert.match(html,/Gestor B/);
  assert.doesNotMatch(html,/pendente|Aprovar e|Recusar<\/button>/);
  app.elements.audApprovalStatus.value="RECUSADA";app.api.readFilters();
  html=app.elements.audContent.innerHTML;assert.match(html,/req-recusada/);assert.doesNotMatch(html,/req-aprovada|req-ingresso/);
  app.api.openDetail(0);assert.match(app.drawers[0][2],/Conferência/);
});
