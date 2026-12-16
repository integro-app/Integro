const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const moduleJs = read("js/modules/configuracoes-unificadas.js");
const master = read("master-local.html");

test("Configurações possui roteador real para Empresa, Usuários, Financeiro e Regras", () => {
  assert.match(moduleJs, /global\.abrirAbaConfiguracoes/);
  assert.match(moduleJs, /global\.abrirPaginaConfiguracaoIntegro/);
  assert.match(moduleJs, /global\.renderConfiguracoesMasterLocal/);
  for (const page of ["empresa", "usuariosPermissoes", "catalogos", "regras"])
    assert.match(moduleJs, new RegExp(page));
  assert.match(master, /id="tabConfigEmpresa"/);
  assert.match(master, /id="tabConfigUsuariosPermissoes"/);
  assert.match(master, /id="tabConfigCatalogos"/);
  assert.match(master, /id="tabConfigRegras"/);
});

test("Configurações usa serviço oficial e respeita tenant atual", () => {
  assert.match(moduleJs, /IntegroConfiguracoesEmpresa/);
  assert.match(moduleJs, /service\(\)\.carregar\(tenantAtLoad\)/);
  assert.match(moduleJs, /service\(\)\.salvar\(tenantId, next, user\(\)\)/);
  assert.match(moduleJs, /if \(tenantAtLoad !== tenant\(\)\) return null/);
});

test("edição estrutural de Configurações fica restrita ao Master Local", () => {
  assert.match(moduleJs, /function canEdit\(\) \{ return access\(\)\.perfil === "master_local"; \}/);
  assert.match(moduleJs, /A edição destas regras é exclusiva do Master Local/);
});

test("Empresa salva dias e horários e Regras salva travas operacionais e atraso", () => {
  assert.match(moduleJs, /diasTrabalho:/);
  assert.match(moduleJs, /horarioInicio:/);
  assert.match(moduleJs, /horarioFim:/);
  assert.match(moduleJs, /data-cfg-rule/);
  assert.match(moduleJs, /amareloDias/);
  assert.match(moduleJs, /laranjaDias/);
  assert.match(moduleJs, /vermelhoDias/);
  assert.match(moduleJs, /inadimplenteDias/);
});

test("master local carrega o módulo unificado de Configurações após o serviço oficial", () => {
  const service = master.indexOf("js/services/configuracoes-empresa-service.js");
  const moduleIndex = master.indexOf("js/modules/configuracoes-unificadas.js?v=20261105-config-v1");
  assert.ok(service >= 0 && moduleIndex > service);
});

test("abrir Usuários e permissões restaura a visibilidade após a seleção de Empresa", () => {
  const empresa = { style: {} };
  const usuarios = { style: {} };
  const listeners = new Map();
  const document = {
    readyState: "loading",
    addEventListener: (name, listener) => listeners.set(name, listener),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: id => ({ configEmpresaBox: empresa, configUsuariosPermissoesBox: usuarios })[id] || null,
  };
  const context = vm.createContext({ window: {}, document, setTimeout: callback => callback() });
  vm.runInContext(moduleJs, context);
  context.window.abrirAbaConfiguracoes("empresa");
  assert.equal(usuarios.hidden, true);

  vm.runInContext(read("js/configuracoes-master-local.js"), context);
  context.window.abrirAbaConfiguracoes("usuariosPermissoes");
  assert.equal(usuarios.hidden, false);
  assert.equal(usuarios.style.display, "block");
  assert.equal(empresa.hidden, true);

  let renderCount = 0;
  context.window.renderConfiguracoesMasterLocal = () => { renderCount++; };
  listeners.get("integro-tela-alterada")({ detail: { tela: "configuracoes" } });
  assert.equal(renderCount, 1);
  assert.equal(usuarios.hidden, false);
});

test("grava preferências do Dashboard somente na empresa do administrador", async () => {
  const { criarConfiguracoesV27 } = require("../functions/v27-config");
  const profiles = {
    adminA: {perfil:"master_local", clientePlataformaId:"tenant-a"},
    adminB: {perfil:"master_local", clientePlataformaId:"tenant-b"},
    vendedor: {perfil:"vendedor", clientePlataformaId:"tenant-a"}
  };
  const configs = { "tenant-a":{dashboard:{periodoPadrao:"HOJE", legado:true}}, "tenant-b":{dashboard:{periodoPadrao:"MES_ATUAL"}} };
  const writes = [];
  class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
  const db = {collection(name){return {doc(id){return {
    async get(){const data=(name==="usuarios"?profiles:configs)[id];return {id,exists:!!data,data:()=>data};},
    async set(patch){writes.push(id);configs[id]={...configs[id],...patch};}
  };}};}};
  const salvar = criarConfiguracoesV27({db,functions:{https:{HttpsError}},admin:{firestore:{FieldValue:{serverTimestamp:()=>null}}}}).salvar;
  const response = await salvar({config:{dashboard:{periodoPadrao:"7_DIAS",insightsAtivos:false}}},{auth:{uid:"adminA"}});
  assert.equal(response.config.dashboard.periodoPadrao,"7_DIAS");
  assert.equal(configs["tenant-a"].dashboard.insightsAtivos,false);
  assert.equal(configs["tenant-a"].dashboard.legado,true);
  assert.equal(configs["tenant-b"].dashboard.periodoPadrao,"MES_ATUAL");
  assert.deepEqual(writes,["tenant-a"]);
  await assert.rejects(salvar({config:{dashboard:{periodoPadrao:"QUALQUER"}}},{auth:{uid:"adminA"}}), {code:"invalid-argument"});
  await assert.rejects(salvar({config:{dashboard:{periodoPadrao:"HOJE"}}},{auth:{uid:"vendedor"}}), {code:"permission-denied"});
  assert.deepEqual(writes,["tenant-a"]);
});

test("o Dashboard aplica o período salvo da empresa sem substituir filtros manuais", () => {
  const start=master.indexOf("  const DASHBOARD_PERIODO = {");
  const end=master.indexOf("  function normalizarPeriodo(",start);
  assert.ok(start>=0&&end>start);
  const elements={dashboardDataInicio:{},dashboardDataFim:{}};
  let tenantId="tenant-a";
  let vendedor=false;
  const window={
    configuracoesEmpresa:{clientePlataformaId:"tenant-a",dashboard:{periodoPadrao:"7_DIAS"}},
    IntegroMasterLocalMetrics:{hojeSP:()=>"2026-12-16"}
  };
  const context=vm.createContext({window,tenantPrincipal:()=>tenantId,authUid:()=>"qa",isVendedor:()=>vendedor,
    todayISO:()=>"2026-12-17",addDays:(x,n)=>{const d=new Date(x);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);},
    byId:id=>elements[id],atualizarRotulosPeriodo:()=>{}});
  vm.runInContext(master.slice(start,end)+"\nwindow.sync=sincronizarPeriodoPadraoGerencial;window.periodo=DASHBOARD_PERIODO;",context);
  assert.equal(window.sync(),true);
  assert.equal(elements.dashboardDataInicio.value,"2026-12-10");
  assert.equal(elements.dashboardDataFim.value,"2026-12-16");
  window.periodo.filtroManual=true;
  elements.dashboardDataInicio.value="2026-12-12";
  assert.equal(window.sync(),false);
  assert.equal(elements.dashboardDataInicio.value,"2026-12-12");
  tenantId="tenant-b";
  assert.equal(window.sync(),true);
  assert.equal(elements.dashboardDataInicio.value,"2026-12-16");
  window.configuracoesEmpresa={clientePlataformaId:"tenant-b",dashboard:{periodoPadrao:"MES_ATUAL"}};
  assert.equal(window.sync(),true);
  assert.equal(elements.dashboardDataInicio.value,"2026-12-01");
  vendedor=true;
  assert.equal(window.sync(),false);
});
