const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const moduleJs = read("js/modules/configuracoes-unificadas.js");
const master = read("master-local.html");

function telaConfiguracoes(options = {}) {
  const session = { tenant: "tenant-a", uid: "admin-a", role: "master_local" };
  const elements = new Map(), writes = [], messages = [], events = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: "", innerHTML: "", style: {}, isConnected: true,
      classList: { add() {}, remove() {} }, setAttribute() {}
    });
    return elements.get(id);
  };
  const config = tenant => ({ clientePlataformaId: tenant, empresa: { nomeExibicao: "Empresa " + tenant }, operacao: {}, clientes: {} });
  const window = {
    State: { getTenantId: () => session.tenant, getUsuario: () => ({ authUid: session.uid }) },
    IntegroAcesso: { acessoUsuario: () => ({ perfil: session.role, authUid: session.uid }) },
    UIHelpers: { alerta: message => messages.push(message) },
    IntegroConfiguracoesEmpresa: {
      carregar: tenant => options.load ? options.load(tenant) : Promise.resolve(config(tenant)),
      salvar: async (tenant, value, actor) => {
        writes.push({ tenant, value, actor });
        if (options.save) await options.save(tenant);
        return { ...value, clientePlataformaId: tenant };
      }
    }
  };
  const document = { getElementById: element, querySelectorAll: () => [], addEventListener() {}, dispatchEvent: event => events.push(event) };
  vm.runInNewContext(moduleJs, {
    window, document, console, setTimeout,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } }
  });
  return { api: window.IntegroConfiguracoesUnificadas, session, element, writes, messages, events, config };
}

test("Configurações não grava o formulário da empresa anterior na empresa recém-selecionada", async () => {
  const app = telaConfiguracoes();
  await app.api.open("empresa");
  app.element("cfgEmpresaNome").value = "Nome antigo de A";
  app.session.tenant = "tenant-b";
  assert.equal(await app.api.saveEmpresa(), false);
  assert.equal(app.writes.length, 0);
  await app.api.open("empresa");
  app.element("cfgEmpresaNome").value = "Nome de B";
  assert.equal(await app.api.saveEmpresa(), true);
  assert.equal(app.writes[0].tenant, "tenant-b");
  assert.equal(app.writes[0].value.empresa.nomeExibicao, "Empresa tenant-b");
  assert.match(app.element("configEmpresaBox").innerHTML,/cfgEmpresaNome[^>]*readonly/);
});

test("cargas de Configurações de empresas distintas não compartilham a mesma promessa", async () => {
  const pending = new Map(), calls = [];
  const app = telaConfiguracoes({ load: tenant => { calls.push(tenant); return new Promise(resolve => pending.set(tenant, resolve)); } });
  const first = app.api.load();
  app.session.tenant = "tenant-b";
  const second = app.api.load();
  pending.get("tenant-a")(app.config("tenant-a"));
  assert.equal(await first, null);
  const third = app.api.load();
  assert.deepEqual(calls, ["tenant-a", "tenant-b"]);
  pending.get("tenant-b")(app.config("tenant-b"));
  assert.equal((await second).clientePlataformaId, "tenant-b");
  assert.equal((await third).clientePlataformaId, "tenant-b");
});

test("erro atrasado de Configurações não substitui o formulário da empresa atual", async () => {
  let rejectOld;
  const app = telaConfiguracoes({ load: tenant => tenant === "tenant-a" ? new Promise((resolve, reject) => { rejectOld = reject; }) : Promise.resolve({ empresa: { nomeExibicao: "Empresa atual" } }) });
  const first = app.api.open("empresa");
  app.session.tenant = "tenant-b";
  await app.api.open("empresa");
  rejectOld(new Error("Falha antiga"));
  assert.equal(await first, false);
  assert.match(app.element("configEmpresaBox").innerHTML, /Empresa atual/);
  assert.doesNotMatch(app.element("configEmpresaBox").innerHTML, /Falha antiga/);
});

test("salvamento antigo não publica evento nem desbloqueia o salvamento da empresa atual", async () => {
  const pending = new Map();
  const app = telaConfiguracoes({ save: tenant => new Promise(resolve => pending.set(tenant, resolve)) });
  await app.api.open("empresa");
  const first = app.api.saveEmpresa();
  await new Promise(resolve => setImmediate(resolve));
  app.session.tenant = "tenant-b";
  await app.api.open("empresa");
  const second = app.api.saveEmpresa();
  await new Promise(resolve => setImmediate(resolve));
  pending.get("tenant-a")();
  await first;
  assert.equal(app.events.length, 0);
  assert.equal(await app.api.saveEmpresa(), false);
  assert.equal(app.writes.length, 2);
  pending.get("tenant-b")();
  await second;
  assert.equal(app.events.length, 1);
  assert.equal(app.events[0].detail.tenantId, "tenant-b");
});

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
  db.runTransaction = async fn => fn({get:ref=>ref.get(),set:(ref,...args)=>ref.set(...args)});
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
  let vendedor=false, caixas=[];
  const M=require("../js/services/master-local-metrics");
  const window={
    configuracoesEmpresa:{clientePlataformaId:"tenant-a",dashboard:{periodoPadrao:"7_DIAS"}},
    IntegroMasterLocalMetrics:{...M,hojeSP:()=>"2026-12-16"}
  };
  const context=vm.createContext({window,tenantPrincipal:()=>tenantId,authUid:()=>"qa",isVendedor:()=>vendedor,
    fonteCaixasAbertosDashboard:()=>caixas,tenantOf:c=>c.clientePlataformaId,caixaDataISO:M.diaCaixa,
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
  caixas=[
    {id:"b",clientePlataformaId:"tenant-b",dataOperacional:"2026-12-14",status:"FECHADO"},
    {id:"a",clientePlataformaId:"tenant-a",dataOperacional:"2026-12-16",status:"FECHADO"},
    {id:"futuro",clientePlataformaId:"tenant-b",dataOperacional:"2026-12-17",status:"ABERTO"}
  ];
  window.configuracoesEmpresa.dashboard.periodoPadrao="HOJE";
  assert.equal(window.sync(),true);
  assert.equal(elements.dashboardDataInicio.value,"2026-12-14");
  assert.equal(elements.dashboardDataFim.value,"2026-12-14");
  window.periodo.filtroManual=true;
  elements.dashboardDataInicio.value="2026-12-15";
  assert.equal(window.sync(),false);
  assert.equal(elements.dashboardDataInicio.value,"2026-12-15");
  vendedor=true;
  assert.equal(window.sync(),false);
});

test("piloto não oferece Integrações sem conector homologado e redireciona atalho antigo", () => {
  const source = read("js/configuracoes-master-local.js");
  const empresa = {style:{}}, integracoes={style:{}}, host={innerHTML:""};
  const document = {readyState:"loading",addEventListener(){},querySelector:s=>s.includes("[data-config-navigation-host]")?host:null,
    querySelectorAll:()=>[],getElementById:id=>({configEmpresaBox:empresa,configIntegracoesBox:integracoes})[id]||null};
  const context=vm.createContext({window:{},document,setTimeout:fn=>fn()});
  vm.runInContext(source,context);
  context.window.abrirAbaConfiguracoes("integracoes");
  assert.equal(empresa.hidden,false);
  assert.equal(integracoes.hidden,true);
  assert.doesNotMatch(host.innerHTML,/tabConfigIntegracoes|>Integrações</);
  assert.match(host.innerHTML,/tabConfigEmpresa/);
});

test("Clientes e Leads são subabas de Operacional sem perder deep links ou formulários",()=>{
 const source=fs.readFileSync(path.join(__dirname,"../js/configuracoes-master-local.js"),"utf8");
 assert.match(source,/ABAS\.filter\(\(\[id\]\)=>!\["clientes","leads","movimentacoes"\]\.includes\(id\)\)/);
 assert.match(source,/configOperacionalNav\("clientes"\)/);assert.match(source,/configOperacionalNav\("leads"\)/);
 assert.match(source,/clientes:"configClientesBox"/);assert.match(source,/leads:"configLeadsBox"/);
 assert.match(source,/operacionalSubabas\.includes\(aba\)\?"operacional":aba/);
 assert.match(source,/salvarConfiguracoesClientes\(event\)/);assert.match(source,/salvarConfiguracoesLeads\(event\)/);
});

test("Cadastros financeiros estão no Controle Financeiro, inclusive usuário com Configurações",()=>{
 const dir=path.join(__dirname,".."),menu=fs.readFileSync(path.join(dir,"js/integro-menu-categorias.js"),"utf8"),nav=fs.readFileSync(path.join(dir,"js/unified-navigation.js"),"utf8"),ui=fs.readFileSync(path.join(dir,"js/modules/controle-financeiro-empresarial.js"),"utf8");
 assert.match(menu,/\['cadastros','Cadastros','tune',\['cadastros','fornecedores'\]\]/);
 assert.doesNotMatch(menu,/configuracoes:cadastros-financeiros/);
 assert.doesNotMatch(nav,/id==="financeiro"&&\["cadastros","fornecedores"\]/);
 assert.match(ui,/settingsCatalog=\(\)=>false/);
});
