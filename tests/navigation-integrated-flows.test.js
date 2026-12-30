"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function navigation(options = {}) {
  let tenant = "A";
  const tasks = [], tabs = [], settings = [], events = {};
  const user = { authUid: "u", tipoUsuario: "master_local", clientePlataformaId: "A" };
  const window = {
    State: { getUsuario: () => user, getTenantId: () => tenant },
    IntegroAcesso: { acessoUsuario: () => ({ perfil: "master_local" }), pode: () => true },
    setTimeout: callback => tasks.push(callback),
    abrirModuloNavegacaoIntegro: () => options.routeResult ?? true,
    IntegroFinanceiroUnificado: { openTab: tab => tabs.push("operacional:" + tab) },
    IntegroControleFinanceiroUI: { openEnterpriseOwnsTab:options.ownsTab===true, openEnterprise: tab => {if(options.ownsTab&&options.enterpriseResult!==false)tabs.push("empresarial:"+tab);return options.enterpriseResult ?? true;}, openTab: tab => tabs.push("empresarial:" + tab) },
    abrirPaginaConfiguracaoIntegro: page => settings.push(page)
  };
  const document = { addEventListener: (name, handler) => { events[name] = handler; }, querySelectorAll: () => [] };
  vm.runInNewContext(source("js/unified-navigation.js"), { window, document, setTimeout: window.setTimeout });
  return { api: window.IntegroNavegacaoUnificada, tabs, settings, events,
    changeTenant: () => { tenant = "B"; user.clientePlataformaId = "B"; },
    flush: () => { while (tasks.length) tasks.shift()(); } };
}

for (const id of ["financeiro", "movimentacoes", "configuracoes"]) test("navegar para Dashboard cancela retorno atrasado de " + id, () => {
  const app = navigation();
  app.api.abrirPorId(id);
  app.api.abrirPorId("dashboard");
  app.flush();
  assert.deepEqual(app.tabs, []);
  assert.deepEqual(app.settings, []);
});

test("troca de empresa cancela a aba financeira agendada no contexto anterior", () => {
  const app = navigation();
  app.api.abrirPorId("financeiro");
  app.changeTenant();
  app.flush();
  assert.deepEqual(app.tabs, []);
});

test("evento de mudança de tela cancela callback da navegação anterior", () => {
  const app = navigation();
  app.api.abrirPorId("financeiro");
  app.events["integro-tela-alterada"]({ detail: { tela: "clientes" } });
  app.flush();
  assert.deepEqual(app.tabs, []);
});

test("falha explícita ao abrir financeiro não confirma navegação ou seleciona aba", () => {
  const app = navigation({ enterpriseResult: false, routeResult: false });
  assert.equal(app.api.abrirPorId("financeiro"), false);
  assert.equal(app.api.abrirPorId("movimentacoes"), false);
  app.flush();
  assert.deepEqual(app.tabs, []);
});

test("navegação vigente preserva abas aprovadas e retorno entre áreas financeiras", () => {
  const app = navigation();
  app.api.abrirPorId("relatorios");
  app.flush();
  assert.deepEqual(app.tabs, ["empresarial:relatorios"]);
  app.api.abrirPorId("movimentacoes");
  app.flush();
  assert.deepEqual(app.tabs, ["empresarial:relatorios", "operacional:lancamentos"]);
});

function classList() {
  const values = new Set();
  return { add: (...keys) => keys.forEach(key => values.add(key)), remove: (...keys) => keys.forEach(key => values.delete(key)), contains: key => values.has(key) };
}
function drawer(width, desktopDrawer = true) {
  const code = source("js/integro-mobile-navigation.js"), frames = [], tasks = [], handlers = {};
  let focused = 0;
  const buttons = [0, 1].map(() => ({ focus() { focused++; document.activeElement = this; }, hidden: false, disabled: false, getClientRects: () => [1], getAttribute: () => null }));
  const sidebar = { id: "sidebar", classList: classList(), inert: false, setAttribute() {}, querySelector: () => buttons[0], querySelectorAll: () => buttons };
  const trigger = { focus() {}, setAttribute() {} };
  let activeScreen = "dashboard";
  const body = { dataset: {integroPage:"master-local"}, classList: classList() }, overlay = { classList: classList() };
  const document = { activeElement: buttons[1], querySelector: selector => selector === "main .screen.active" ? {id:activeScreen} : trigger, querySelectorAll: () => [trigger], addEventListener: (name, handler) => { handlers[name] = handler; } };
  const window = { requestAnimationFrame: callback => frames.push(callback), setTimeout: callback => tasks.push(callback) };
  const SELECTORS = { trigger: "trigger", overlay: "overlay", menuItem: "item" };
  const ctx = vm.createContext({ window, document, body, desktopDrawer, SELECTORS,
    isMobile: () => width <= 980, primarySidebar: () => sidebar, overlays: () => [overlay],
    menuIsOpen: () => body.classList.contains("menu-mobile-open"), forceMenuVisualState() {}, resetMenuScrollTracking() {},
    isOnlySubmenuToggle: () => false });
  vm.runInContext("let sidebarCycle=0, shellReady=true, menuTriggerHiddenOnScroll=false, screenWhenMenuOpened='';\n" +
    code.slice(code.indexOf("  function setMenuAria("), code.indexOf("  function isOnlySubmenuToggle(")), ctx);
  vm.runInContext(code.slice(code.indexOf('  document.addEventListener("keydown"'), code.indexOf('  window.addEventListener("popstate"')), ctx);
  return { api: window.IntegroMobileNavigation, sidebar, buttons, document, handlers, ctx, SELECTORS, changeScreen: value => activeScreen=value,
    get focused() { return focused; }, frames: () => { while (frames.length) frames.shift()(); }, tasks: () => { while (tasks.length) tasks.shift()(); } };
}

for (const width of [390, 980, 1440]) test("menu em " + width + "px não move foco para gaveta já fechada", () => {
  const app = drawer(width);
  app.api.openSidebar();
  app.api.closeSidebar();
  app.frames();
  assert.equal(app.focused, 0);
});

for (const width of [390, 1440]) test("fechamento atrasado em " + width + "px não fecha menu reaberto", () => {
  const app = drawer(width);
  app.api.openSidebar();
  app.handlers.click({ target: { closest: selector => selector === app.SELECTORS.menuItem ? { textContent: "Dashboard" } : null } });
  app.api.closeSidebar();
  app.api.openSidebar();
  app.tasks();
  assert.equal(app.api.isOpen(), true);
});

test("menu fechado não mantém botões fora da tela acessíveis por teclado", () => {
  const app = drawer(390);
  app.api.openSidebar();
  assert.equal(app.sidebar.inert, false);
  app.api.closeSidebar();
  assert.equal(app.sidebar.inert, true);
});

for (const width of [390, 1440]) test("Tab e Shift+Tab permanecem na gaveta aberta em " + width + "px", () => {
  const app = drawer(width);
  app.api.openSidebar();
  let prevented = 0;
  app.document.activeElement = app.buttons[1];
  app.handlers.keydown({ key: "Tab", preventDefault: () => prevented++, shiftKey: false });
  assert.equal(prevented, 1);
  assert.equal(app.document.activeElement, app.buttons[0]);
  app.handlers.keydown({ key: "Tab", preventDefault: () => prevented++, shiftKey: true });
  assert.equal(app.document.activeElement, app.buttons[1]);
});

test("sidebar permanente no desktop preserva navegação por teclado", () => {
  const app = drawer(1440, false);
  app.api.closeSidebar();
  assert.equal(app.sidebar.inert, false);
});

test("fechamento legado delega ao controlador já instalado em vez de duplicar timer", () => {
  const code = source("master-local.html").match(/document\.addEventListener\('click', function\(ev\)\{\s*if\(!isMobile\(\)\) return;\s*const item = ev\.target\.closest[^]*?window\.toggleSidebar\(false\);[^]*?\n  \}\);/);
  assert.ok(code);
  let handler, closed = 0;
  vm.runInNewContext(code[0], {
    window: { IntegroMobileNavigation: { isReady: () => true }, setTimeout: fn => fn(), toggleSidebar: () => closed++ },
    document: { addEventListener: (_, fn) => { handler = fn; } }, isMobile: () => true
  });
  handler({ target: { closest: selector => selector.includes("#sidebar") ? {} : null } });
  assert.equal(closed, 0);
});

test("abertura do menu ignora ação oculta ao escolher o foco inicial", () => {
  const app = drawer(390);
  app.buttons[0].hidden = true;
  app.api.openSidebar();
  app.frames();
  assert.equal(app.document.activeElement, app.buttons[1]);
  assert.equal(app.focused, 1);
});

function enterpriseLoad() {
  let user = { authUid: "u", clientePlataformaId: "A", tipoUsuario: "financeiro" }, active = true, allowed = true;
  const pending = [], statuses = [], state = { accounts: [], filters: { search: "old" }, tab: "dashboard" }, host = { innerHTML: "old" };
  let rendered = 0, mounted = 0;
  const service = Object.fromEntries(["listarPagamentos", "listarFornecedores", "listarCategorias", "listarCentrosCusto", "listarEmpresas", "listarContasBancarias", "listarRecorrencias", "listarLembretes", "listarAuditoria", "listarSolicitacoes", "listarOrcamentos", "listarResponsaveis"].map(name => [name, async () => []]));
  service.listarContas = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
  const context = vm.createContext({
    global: { State: { getTenantId: () => user.clientePlataformaId } }, state, pendingApproval: null,
    currentUser: () => user, authUid: () => user.authUid, profile: () => user.tipoUsuario, permissions: () => ({}),
    access: () => ({ canView: allowed, canApprove: false }), root: () => host,
    isOperationalMode: () => !active, mount: () => { mounted++; return true; }, S: () => service,
    ensureWorkflow: async () => {}, renderActiveTab: () => {rendered++;return true;}, setStatus: message => statuses.push(message),
    renderDashboard(){},renderLaunches(){},renderReports(){},document: { dispatchEvent() {},getElementById(){return null;} }, CustomEvent: class {}, console: { error() {} }
  });
  const code = source("js/modules/controle-financeiro-empresarial.js");
  const start=code.indexOf('  let loadScope='),end=code.indexOf('  const kpi=');
  assert.ok(start>=0&&end>start,"trecho do controlador de carga");
  const overview=code.match(/  function newOverview\(\)\{[^\n]+\}/);
  assert.ok(overview,"estado inicial do planejamento");
  vm.runInContext(overview[0]+"\n"+code.slice(start,end), context);
  return { load: force => context.load(force), state, host, pending, statuses,
    change: () => { user = { ...user, clientePlataformaId: "B" }; }, leave: () => { active = false; }, deny: () => { allowed = false; },
    get rendered() { return rendered; }, get mounted() { return mounted; } };
}
async function flushPromises() { for (let i = 0; i < 5; i++) await Promise.resolve(); }

test("carga empresarial compartilha consulta disparada por abertura e evento de tela", async () => {
  const app = enterpriseLoad();
  const first = app.load(), second = app.load(true);
  await flushPromises();
  assert.equal(app.pending.length, 1);
  assert.equal(app.mounted, 1);
  app.pending[0].resolve([{ id: "A" }]);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(app.rendered, 1);
});

test("carga empresarial atrasada não mistura contas de outra empresa", async () => {
  const app = enterpriseLoad();
  const first = app.load();
  await flushPromises();
  app.change();
  const second = app.load();
  await flushPromises();
  app.pending[1].resolve([{ id: "B" }]);
  assert.equal(await second, true);
  app.pending[0].resolve([{ id: "A" }]);
  assert.equal(await first, false);
  assert.deepEqual(Array.from(app.state.accounts, row => row.id), ["B"]);
  assert.equal(app.rendered, 1);
});

test("carga empresarial com erro antigo preserva resultado e mensagens da empresa atual", async () => {
  const app = enterpriseLoad();
  const first = app.load();await flushPromises();app.change();
  const second = app.load();await flushPromises();
  app.pending[1].resolve([{ id: "B" }]);await second;
  app.pending[0].reject(Error("Falha antiga"));await first;
  assert.deepEqual(Array.from(app.state.accounts, row => row.id), ["B"]);
  assert.equal(app.statuses.at(-1), "");
});

test("carga empresarial que termina após sair da tela não redesenha o módulo", async () => {
  const app = enterpriseLoad();const pending = app.load();await flushPromises();
  app.leave();app.pending[0].resolve([{ id: "A" }]);
  assert.equal(await pending, false);assert.equal(app.rendered, 0);
});

test("carga empresarial limpa contas e filtros após revogação de acesso", async () => {
  const app = enterpriseLoad();const first = app.load();await flushPromises();
  app.pending[0].resolve([{ id: "A" }]);await first;
  app.state.filters.search = "antigo";app.state.overview.period="MES";app.state.overview.responsible="antigo";app.deny();
  assert.equal(await app.load(), false);
  assert.equal(app.state.accounts.length, 0);
  assert.equal(app.state.filters.search, "");
  assert.equal(app.state.overview.period,"HOJE");assert.equal(app.state.overview.responsible,"");
  assert.equal(app.host.innerHTML, "");
});


test("menu mobile fica aberto em evento redundante da mesma tela e fecha em navegação confirmada",()=>{
  const app=drawer(390);app.api.openSidebar();
  app.handlers["integro-tela-alterada"]({detail:{tela:"dashboard"}});assert.equal(app.api.isOpen(),true);
  app.changeScreen("caixas");app.handlers["integro-tela-alterada"]({detail:{tela:"caixas"}});assert.equal(app.api.isOpen(),false);
});

test("menu não fecha quando o clique abre um grupo montado durante a propagação",()=>{
  const app=drawer(390);app.api.openSidebar();
  const event={target:{closest:selector=>selector===app.SELECTORS.menuItem?{textContent:"Operação"}:null},defaultPrevented:false};
  app.handlers.click(event);event.defaultPrevented=true;app.tasks();assert.equal(app.api.isOpen(),true);
  event.defaultPrevented=false;app.handlers.click(event);app.tasks();assert.equal(app.api.isOpen(),false);
});


test("abertura financeira dedicada não recria formulário na tarefa seguinte", () => {
  const app=navigation({ownsTab:true});
  app.api.abrirPorId("relatorios");
  assert.deepEqual(app.tabs,["empresarial:relatorios"]);
  app.flush();
  assert.deepEqual(app.tabs,["empresarial:relatorios"]);
});
