"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname,"..");
const source = name => fs.readFileSync(path.join(root,name),"utf8");

function telaBase() {
  const lista = {innerHTML:"",onclick:null,contains:()=>true};
  const indicadores = {innerHTML:""};
  const contador = {textContent:""};
  const resumo = {textContent:""};
  return {
    lista,indicadores,contador,resumo,
    getElementById(id) {
      return ({listaCargos:lista,cargosIndicadores:indicadores,cargosContador:contador,
        cargosFiltroResumo:resumo,listaUsuarios:lista,usuariosIndicadores:indicadores,
        usuariosContador:contador,usuariosFiltroResumo:resumo})[id] || null;
    }
  };
}

test("cargos não consultam o Firestore sem tenant e limpam os dados da empresa anterior",async()=>{
  const t=telaBase();let chamadas=0,cargos=[{id:"anterior",clientePlataformaId:"tenant-b"}];
  const state={
    getTenantId:()=>"",getCargos:()=>cargos,getUsuarios:()=>[],
    setCargos:novos=>{cargos=novos;}
  };
  const ctx={
    window:{},State:state,document:t,
    db:{collection(){chamadas++;throw Error("Consulta sem tenant");}},
    console, setTimeout:()=>{}
  };
  vm.runInNewContext(source("js/cargos.js"),ctx);
  await ctx.carregarCargos();
  assert.equal(chamadas,0);
  assert.equal(cargos.length,0);
  assert.match(t.lista.innerHTML,/Nenhum cargo encontrado/);
});

test("cargos preservam layout, quatro ações e isolamento visual por empresa",()=>{
  const t=telaBase(),calls=[];
  const cargos=[
    {id:"cargo-'1",nome:'Supervisor <script>alert(1)</script>',
      descricao:'Equipe "Norte"',clientePlataformaId:"tenant-a",ativo:true},
    {id:"outro",nome:"CARGO DE OUTRA EMPRESA",
      clientePlataformaId:"tenant-b",ativo:true}
  ];
  const ctx={window:{},document:t,console,setTimeout:()=>{},
    State:{getTenantId:()=>"tenant-a",getCargos:()=>cargos,getUsuarios:()=>[]}};
  vm.runInNewContext(source("js/cargos.js"),ctx);
  ctx.renderCargos();
  assert.match(t.lista.innerHTML,/Supervisor &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(t.lista.innerHTML,/<script>|CARGO DE OUTRA EMPRESA|onclick=/);
  assert.match(t.lista.innerHTML,/data-cargo-id="cargo-&#39;1"/);
  for(const acao of ["editar","permissoes","status","excluir"])
    assert.ok(t.lista.innerHTML.includes('data-cargo-acao="'+acao+'"'),acao);
  assert.match(t.indicadores.innerHTML,/Total/);
  const form=ctx.formularioCargo(cargos[0]);
  assert.match(form,/value="Supervisor &lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
  assert.match(form,/id="salvarCargoBtn"/);
  assert.doesNotMatch(form,/onclick="salvarCargo/);
  for(const [acao,fn] of Object.entries({
    editar:"abrirEditarCargo",permissoes:"abrirPermissoesCargo",
    status:"alterarStatusCargo",excluir:"excluirCargo"})){
    ctx[fn]=(...args)=>calls.push([acao,...args]);
    t.lista.onclick({target:{closest:()=>({
      dataset:{cargoAcao:acao,cargoId:"cargo-'1",cargoAtivo:"false"}
    })}});
  }
  assert.deepEqual(calls,[
    ["editar","cargo-'1"],["permissoes","cargo-'1"],
    ["status","cargo-'1",false],["excluir","cargo-'1"]
  ]);
});

test("operações de cargo não gravam quando o identificador pertence a outro tenant",async()=>{
  const t=telaBase();let escritas=0;
  const ctx={window:{},document:t,console:{error:()=>{}},setTimeout:()=>{},
    State:{getTenantId:()=>"tenant-a",getCargos:()=>[
      {id:"c-outro",clientePlataformaId:"tenant-b",nome:"Outro"}],
      getUsuarios:()=>[],getUsuario:()=>({})},
    db:{collection(){escritas++;throw Error("Não pode acessar DB");}},
    notificarIntegro:()=>{}};
  vm.runInNewContext(source("js/cargos.js"),ctx);
  await ctx.alterarStatusCargo("c-outro",true);
  await ctx.salvarPermissoesCargo("c-outro");
  assert.equal(escritas,0);
});

test("usuários filtram tenant e escapam dados e identificadores no formulário",()=>{
  const t=telaBase();
  const usuarios=[
    {id:"u-'1",clientePlataformaId:"tenant-a",nome:'Nome <img src=x>',
      email:"teste@tenant-a.test",tipoUsuario:"vendedor",cargoId:"c-1",
      equipeId:"eq-1",status:"ATIVO",authUid:"u1"},
    {id:"outro",clientePlataformaId:"tenant-b",nome:"USUARIO OUTRA EMPRESA",
      tipoUsuario:"vendedor",authUid:"u2",status:"ATIVO"}
  ];
  const ctx={window:{},document:t,console, setTimeout:()=>{},
    State:{getTenantId:()=>"tenant-a",getUsuarios:()=>usuarios,
      getCargos:()=>[
        {id:"c-1",clientePlataformaId:"tenant-a",nome:'Cargo "Ativo"'},
        {id:"c-2",clientePlataformaId:"tenant-b",nome:"CARGO OUTRA EMPRESA"}],
      getEquipes:()=>[
        {id:"eq-1",clientePlataformaId:"tenant-a",nome:"Equipe <Sul>"},
        {id:"eq-2",clientePlataformaId:"tenant-b",nome:"EQUIPE OUTRA EMPRESA"}]}};
  vm.runInNewContext(source("js/usuarios.js"),ctx);
  ctx.renderUsuarios();
  assert.match(t.lista.innerHTML,/Nome &lt;img src=x&gt;/);
  assert.doesNotMatch(t.lista.innerHTML,/USUARIO OUTRA EMPRESA/);
  const form=ctx.formularioUsuario(usuarios[0]);
  assert.match(form,/Cargo &quot;Ativo&quot;/);
  assert.match(form,/Equipe &lt;Sul&gt;/);
  assert.doesNotMatch(form,/CARGO OUTRA EMPRESA|EQUIPE OUTRA EMPRESA/);
  assert.match(form,/data-user-id="u-&#39;1"/);
  assert.match(form,/salvarEdicaoUsuario\(this\.dataset\.userId\)/);
});

test("permissões individuais bloqueiam abertura e gravação fora da empresa",async()=>{
  let gravacoes=0,alertas=[];
  const doc={addEventListener(){},getElementById:()=>null};
  const win={
    State:{getTenantId:()=>"tenant-a",
      encontrarUsuarioPorId:()=>({id:"u-b",clientePlataformaId:"tenant-b",nome:"B"})},
    UIHelpers:{alerta:m=>alertas.push(m)},
    db:{collection(){gravacoes++;throw Error("Gravação não permitida");}},
    firebase:{firestore:()=>({})}
  };
  const context={window:win,document:doc,console:{error:()=>{}},
    setTimeout:()=>{},CustomEvent:class{}};
  vm.runInNewContext(source("js/usuarios-permissoes-config.js"),context);
  await win.IntegroUsuariosPermissoes.abrirPermissoesUsuario("u-b");
  await win.IntegroUsuariosPermissoes.salvarPermissoesUsuario("u-b");
  assert.equal(gravacoes,0);
  assert.ok(alertas.some(m=>/empresa|escopo/.test(m)));
});


test("excluir cargo arquiva documento sem DELETE físico e preserva permissões",async()=>{
  const t=telaBase();let atualizacoes=[],deletes=0,cargos=[
    {id:"cargo-a",nome:"Cargo temporário",clientePlataformaId:"tenant-a",ativo:true}
  ];
  const ctx={window:{},document:t,console,setTimeout:()=>{},
    State:{getTenantId:()=>"tenant-a",getCargos:()=>cargos,getUsuarios:()=>[],
      getUsuario:()=>({authUid:"admin-a"}),setCargos:v=>{cargos=v;}},
    firebase:{firestore:{FieldValue:{serverTimestamp:()=>({__serverTime:true})}}},
    notificarIntegro:()=>{},confirm:()=>true,
    db:{collection(nome){return {
      doc(id){return {
        async update(payload){atualizacoes.push({nome,id,payload});},
        async delete(){deletes++;}
      };},
      where(){return {async get(){return {docs:[]};}};}
    };}}
  };
  vm.runInNewContext(source("js/cargos.js"),ctx);
  await ctx.excluirCargo("cargo-a");
  assert.equal(deletes,0);
  assert.equal(atualizacoes.length,1);
  assert.equal(atualizacoes[0].payload.excluido,true);
  assert.equal(atualizacoes[0].payload.ativo,false);
  assert.equal(atualizacoes[0].payload.excluidoPorUid,"admin-a");
  assert.equal(cargos.length,0,"listagem deve ser reconstruída depois do arquivamento");
});

test("excluir equipe mantém o histórico e bloqueia exclusão com vínculo multi-equipe",async()=>{
  const t=telaBase();let atualizacoes=[],deletes=0,usuarios=[
    {id:"v1",clientePlataformaId:"tenant-a",equipesIds:["eq-a"]}
  ];
  let equipes=[{id:"eq-a",clientePlataformaId:"tenant-a",
    nome:"Equipe A",vendedoresIds:[]}];
  const ctx={window:{},document:t,console,setTimeout:()=>{},
    State:{getTenantId:()=>"tenant-a",getEquipes:()=>equipes,getUsuarios:()=>usuarios,
      getUsuario:()=>({authUid:"admin-a"}),setEquipes:v=>{equipes=v;}},
    firebase:{firestore:{FieldValue:{serverTimestamp:()=>({__serverTime:true})}}},
    notificarIntegro:()=>{},confirm:()=>true,
    db:{collection(nome){return {
      doc(id){return {
        async update(payload){atualizacoes.push({nome,id,payload});},
        async delete(){deletes++;}
      };},
      where(){return {async get(){return {docs:[]};}};}
    };}}
  };
  vm.runInNewContext(source("js/equipes.js"),ctx);
  await ctx.excluirEquipe("eq-a");
  assert.equal(atualizacoes.length,0,"vínculo em equipesIds deve impedir exclusão");
  usuarios=[];
  await ctx.excluirEquipe("eq-a");
  assert.equal(deletes,0);
  assert.equal(atualizacoes.length,1);
  assert.equal(atualizacoes[0].payload.excluido,true);
  assert.equal(atualizacoes[0].payload.ativo,false);
  assert.equal(atualizacoes[0].payload.status,"INATIVA");
  assert.equal(equipes.length,0);
});

test("convite de usuário espera cargos e primeira equipe antes de mostrar o formulário",async()=>{
  let liberarEquipes, equipes=[], tenant="tenant-a", drawerOpen=true;
  const espera={isConnected:true,closest:()=>drawerOpen?{}:null};
  const telas=[];
  const ctx={window:{},console,
    document:{getElementById:id=>id==="usuarioConviteCarregando"?espera:null},
    State:{getTenantId:()=>tenant,getUsuario:()=>({authUid:"gestor-a"}),getEquipes:()=>equipes,
      getCargos:()=>[{id:"cargo-v",clientePlataformaId:"tenant-a",nome:"Vendedor"}]},
    abrirDrawer:(titulo,subtitulo,html)=>telas.push(html),
    carregarCargos:async()=>{},
    carregarEquipes:()=>new Promise(resolve=>{liberarEquipes=()=>{
      equipes=[{id:"equipe-nova",nome:"Primeira equipe",clientePlataformaId:"tenant-a"},
        {id:"outra",nome:"Equipe de fora",clientePlataformaId:"tenant-b"}];
      resolve();
    }}),
  };
  vm.runInNewContext(source("js/usuarios.js"),ctx);
  ctx.sincronizarEquipesPermitidasUsuario=()=>{};
  ctx.atualizarCamposUsuarioPorPerfil=()=>{};
  const abrindo=ctx.abrirNovoUsuario();
  assert.equal(telas.length,1);
  assert.match(telas[0],/Carregando cargos e equipes/);
  assert.doesNotMatch(telas[0],/usuarioDrawerSalvar/);
  liberarEquipes();
  await abrindo;
  assert.equal(telas.length,2);
  assert.match(telas[1],/Primeira equipe/);
  assert.doesNotMatch(telas[1],/Equipe de fora|Nenhuma equipe cadastrada/);
  const cancelado=ctx.abrirNovoUsuario();
  drawerOpen=false;
  liberarEquipes();
  await cancelado;
  assert.equal(telas.length,3);
  drawerOpen=true;
  const troca=ctx.abrirNovoUsuario();
  tenant="tenant-b";
  liberarEquipes();
  await troca;
  assert.equal(telas.length,4);
});

test("limpeza agendada da gaveta anterior não apaga o convite recém-aberto",()=>{
  const script=source("js/app.js");
  const start=script.indexOf("function fecharDrawer()");
  const end=script.indexOf("// ===============================",start);
  assert.ok(start>=0 && end>start);
  const callbacks=[];
  let isOpen=true;
  const drawer={innerHTML:"formulário antigo",firstElementChild:{},
    classList:{remove:()=>{isOpen=false;},contains:()=>isOpen}};
  const ctx={document:{getElementById:()=>drawer},setTimeout:fn=>callbacks.push(fn)};
  vm.runInNewContext(script.slice(start,end),ctx);
  ctx.fecharDrawer();
  drawer.innerHTML="convite";
  drawer.firstElementChild={};
  isOpen=true;
  callbacks.shift()();
  assert.equal(drawer.innerHTML,"convite");
  ctx.fecharDrawer();
  callbacks.shift()();
  assert.equal(drawer.innerHTML,"");
});

test("configurações de usuário exibem e persistem permissão exclusiva do Controle Financeiro",async()=>{
  let html="",write,checked=true;
  const employee={id:"uid-v",clientePlataformaId:"tenant-a",nome:"QA",usarPermissoesPersonalizadas:true};
  const document={addEventListener(){},dispatchEvent(){},getElementById(id){return id==="upPersonalizarUsuario"?{checked:true}:null;},querySelectorAll(){return [{dataset:{upUserModule:"controleFinanceiro",upUserAction:"ver"},checked}];}};
  const window={State:{getTenantId:()=>"tenant-a",getUsuario:()=>({tipoUsuario:"master_local",clientePlataformaId:"tenant-a"}),encontrarUsuarioPorId:id=>id===employee.id?employee:null},db:{collection:()=>({doc:id=>({update:async d=>{assert.equal(id,employee.id);write=d;}})})},firebase:{firestore:{FieldValue:{serverTimestamp:()=>0}}},abrirDrawer:(title,subtitle,body)=>html=body,UIHelpers:{alerta(){}},fecharDrawer(){}};
  vm.runInNewContext(source("js/usuarios-permissoes-config.js"),{window,document,console,CustomEvent:class{}});
  await window.IntegroUsuariosPermissoes.abrirPermissoesUsuario(employee.id);
  assert.match(html,/data-up-user-module="controleFinanceiro" data-up-user-action="ver"/);
  await window.IntegroUsuariosPermissoes.salvarPermissoesUsuario(employee.id);assert.equal(write.permissoesUsuario.controleFinanceiro.ver,true);
  checked=false;await window.IntegroUsuariosPermissoes.salvarPermissoesUsuario(employee.id);assert.equal(write.permissoesUsuario.controleFinanceiro.ver,false);
});

test("permissões de usuário não concedem administração nem editam campos fora do catálogo verificável",async()=>{
  let writes=0,html="";
  const employee={id:"u",tipoUsuario:"vendedor",clientePlataformaId:"t",permissoesUsuario:{clientes:{ver:true},controleFinanceiro:{ver:true}},usarPermissoesPersonalizadas:true};
  const admin={tipoUsuario:"supervisor",clientePlataformaId:"t"};
  const document={addEventListener(){},dispatchEvent(){},getElementById:()=>({checked:true}),querySelectorAll:()=>[
    {dataset:{upUserModule:"usuarios",upUserAction:"criar"},checked:true},
    {dataset:{upUserModule:"controleFinanceiro",upUserAction:"ver"},checked:false}
  ]};
  let payload;
  const window={State:{getTenantId:()=>"t",getUsuario:()=>admin,encontrarUsuarioPorId:()=>employee},db:{collection:()=>({doc:()=>({update:async p=>{writes++;payload=p;}})})},firebase:{firestore:{FieldValue:{serverTimestamp:()=>0}}},UIHelpers:{alerta(){}},abrirDrawer:(a,b,c)=>html=c};
  vm.runInNewContext(source("js/usuarios-permissoes-config.js"),{window,document,console,CustomEvent:class{}});
  await window.IntegroUsuariosPermissoes.salvarPermissoesUsuario("u");assert.equal(writes,0);
  admin.tipoUsuario="master_local";
  await window.IntegroUsuariosPermissoes.abrirPermissoesUsuario("u");
  assert.match(html,/data-up-user-module="clientes" data-up-user-action="criar" disabled/);
  await window.IntegroUsuariosPermissoes.salvarPermissoesUsuario("u");
  assert.equal(writes,1);assert.equal(payload.permissoesUsuario.usuarios,undefined);
  assert.equal(payload.permissoesUsuario.clientes.ver,true);
  assert.equal(payload.permissoesUsuario.controleFinanceiro.ver,false);
});
