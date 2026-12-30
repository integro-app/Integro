const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("menu lateral usa icones disponíveis sem chamar função ausente", () => {
  const categorias = read("js/integro-menu-categorias.js");
  assert.doesNotMatch(categorias, /navigation\(\)\.iconeSvg/);
  assert.match(categorias, /icon\.textContent\s*=\s*item\.icon/);
  assert.match(categorias, /material-symbols-rounded/);
});

test("menu mobile e legado compartilham controlador e não disputam fechamento", () => {
  const app = read("js/app.js");
  const mobile = read("js/integro-mobile-navigation.js");
  assert.match(mobile, /window\.IntegroMobileNavigation\s*=\s*Object\.freeze/);
  assert.match(mobile, /isReady:\s*\(\)\s*=>\s*shellReady/);
  assert.match(app, /mobile\?\.isReady\?\.\(\)/);
  assert.match(app, /mobile\.closeSidebar\(/);
});

test("grupo abre submenu e item comum navega; renderizações não duplicam listeners", () => {
  const listeners = {};
  let captureClick=false,stopCount=0,closed=0;
  const user = { tipoUsuario: "master_local" };
  const host = {
    dataset: {},
    innerHTML: "",
    className: "",
    setAttribute() {},
    addEventListener(name, fn, capture) { (listeners[name] ||= []).push(fn); if(name==="click")captureClick=capture; },
    querySelectorAll() { return []; },
    contains() { return true; }
  };
  const sidebar = {
    children: [host],
    appendChild() {},
    querySelector() { return null; }
  };
  let alternancias = 0;
  let navegacoes = 0;
  const document = {
    getElementById(id) {
      return id === "sidebar" ? sidebar : id === "integroSidebarMenu" ? host : null;
    },
    querySelectorAll() { return []; },
    createElement() { return host; },
    addEventListener() {},
    dispatchEvent() {},
  };
  const window = {
    document,
    State: { getUsuario: () => user },
    IntegroAcesso: { acessoUsuario: () => ({perfil: "master_local"}), pode: () => true },
    IntegroMenuCategorias: { alternar: botao => { if(!botao.classList.contains("integro-sidebar-group-trigger")) return false; alternancias++; return true; } },
    abrirModuloNavegacaoIntegro: () => { navegacoes++; return true; },
    matchMedia:()=>({matches:true}),IntegroMobileNavigation:{isOpen:()=>true,closeSidebar:()=>closed++},
    setTimeout() {}
  };
  window.window = window;
  const context = vm.createContext({
    window, document, CustomEvent: class { constructor(name) { this.type = name; } }
  });
  vm.runInContext(read("js/unified-navigation.js"), context);
  assert.equal(window.IntegroNavegacaoUnificada.renderizar(user), true);
  assert.equal(window.IntegroNavegacaoUnificada.renderizar(user), true);
  assert.equal(listeners.click.length, 1);
  assert.equal(captureClick,true,"interceptar antes de onclick legado no destino");

  const group = { dataset: {modulo: "clientes"}, classList: {contains: v => v === "integro-sidebar-group-trigger"} };
  const leaf = { dataset: {modulo: "dashboard"}, classList: {contains: () => false} };
  let prevented = false;
  listeners.click[0]({
    target: { closest: () => group },
    preventDefault() { prevented = true; },stopImmediatePropagation(){stopCount++;}
  });
  assert.equal(alternancias, 1);
  assert.equal(navegacoes, 0);
  assert.equal(prevented, true);
  assert.equal(stopCount,1);assert.equal(closed,0,"grupo permanece aberto");
  listeners.click[0]({ target: {closest: () => leaf}, preventDefault() {},stopImmediatePropagation(){stopCount++;} });
  assert.equal(navegacoes, 1);assert.equal(stopCount,2);assert.equal(closed,1,"destino direto fecha o menu mobile");
});


test("desktop e mobile preservam nós do menu quando acesso não muda, isolando contas e empresas", () => {
  let tenant = "empresa-a";
  const user = { authUid: "usuario-a", clientePlataformaId: tenant, tipoUsuario: "master_local" };
  let renderizacoes = 0, eventos = 0, listeners = 0;
  let elementosMenu = [];
  let htmlAtual = "";
  const host = {
    dataset: {},
    className: "integro-sidebar-menu-unificado",
    get innerHTML() { return htmlAtual; },
    set innerHTML(valor) {
      renderizacoes++;
      htmlAtual = valor;
      elementosMenu = [...valor.matchAll(/data-modulo="([^"]+)"/g)].map(match => ({
        dataset: { modulo: match[1] },
        classList: { toggle() {} }
      }));
    },
    setAttribute() {},
    querySelectorAll(selector) {
      if (selector === ":scope > [data-menu-unificado]") return elementosMenu;
      return [];
    },
    addEventListener(evento) { if (evento === "click") listeners++; },
    contains() { return true; }
  };
  const sidebar = { children: [host], querySelector: () => null };
  const document = {
    getElementById: id => id === "sidebar" ? sidebar : id === "integroSidebarMenu" ? host : null,
    querySelectorAll: () => [],
    addEventListener() {},
    dispatchEvent() { eventos++; }
  };
  const window = {
    document,
    State: { getUsuario: () => user, getTenantId: () => tenant },
    IntegroAcesso: { acessoUsuario: () => ({ perfil: "master_local" }), pode: () => true },
    setTimeout() {}
  };
  vm.runInNewContext(read("js/unified-navigation.js"), {
    window, document,
    CustomEvent: class { constructor(type) { this.type = type; } }
  });
  const nav = window.IntegroNavegacaoUnificada;
  assert.equal(nav.renderizar(user), true);
  assert.equal(renderizacoes, 1);
  assert.equal(listeners, 1);
  const primeiroBotao = elementosMenu[0];
  primeiroBotao.estadoLocal = "expandidos e foco";
  assert.equal(nav.renderizar(user), true);
  assert.equal(renderizacoes, 1, "mesmas permissões e mesmo tenant não remontam menu");
  assert.equal(elementosMenu[0], primeiroBotao, "preserva elementos, foco e estado dinâmico");
  assert.equal(elementosMenu[0].estadoLocal, "expandidos e foco");
  assert.equal(eventos, 2, "avisos de atualização para outros módulos permanecem");

  tenant = "empresa-b";
  user.clientePlataformaId = tenant;
  nav.renderizar(user);
  assert.equal(renderizacoes, 2, "troca de empresa invalida nós e badges");

  user.authUid = "usuario-b";
  nav.renderizar(user);
  assert.equal(renderizacoes, 3, "troca de usuário invalida nós e badges");

  elementosMenu.shift();
  nav.renderizar(user);
  assert.equal(renderizacoes, 4, "se o menu foi alterado por fora, reconstrói");
  assert.equal(listeners, 1, "um único listener delegado");
});


test("desktop: reaplicar permissões não altera abas cuja visibilidade já está correta", () => {
  let permitido = false;
  const writes = { dashboard: 0, cobrancas: 0, vendas: 0, tela: 0 };
  function botao(id, chave = "") {
    let hidden = false;
    return {
      dataset: { dashboardView: chave },
      get hidden() { return hidden; },
      set hidden(novo) { writes[id]++; hidden = novo; }
    };
  }
  const dashboard = botao("dashboard", "visao-geral");
  const tela = botao("tela", "visao-geral");
  const cobrancas = botao("cobrancas");
  const vendas = botao("vendas");
  const document = {
    addEventListener() {},
    querySelectorAll(selector) {
      if (selector === "[data-dashboard-view]") return [dashboard, tela];
      return selector === "button[data-dashboard-view]" ? [dashboard] : [];
    },
    getElementById: id => ({ tabCobrancasBtn: cobrancas, tabVendasDiaBtn: vendas })[id] || null
  };
  const window = {
    document,
    IntegroAcesso: {
      acessoUsuario: () => ({ perfil: "supervisor" }),
      pode: () => permitido
    },
    setTimeout() {}
  };
  vm.runInNewContext(read("js/unified-navigation.js"), { window, document });
  const aplicar = window.IntegroNavegacaoUnificada.aplicarSubmodulos;
  const usuario = { tipoUsuario: "supervisor" };
  aplicar(usuario);
  assert.equal(dashboard.hidden, true);
  assert.equal(tela.hidden, false, "a seção usa o mesmo atributo para guardar a aba ativa");
  assert.equal(cobrancas.hidden, true);
  assert.equal(vendas.hidden, true);
  aplicar(usuario);
  assert.deepEqual(writes, { dashboard: 1, cobrancas: 1, vendas: 1, tela: 0 },
    "reaplicação não cria mutações sem mudança de permissões");

  permitido = true;
  aplicar(usuario);
  assert.equal(dashboard.hidden, false);
  assert.equal(cobrancas.hidden, false);
  assert.equal(vendas.hidden, false);
  assert.deepEqual(writes, { dashboard: 2, cobrancas: 2, vendas: 2, tela: 0 },
    "mudança real de permissões atualiza todas as abas");
});


test("vendedor organiza Chat destacado e Clientes/Cobranças/Vendas em Operação sem ampliar acesso", () => {
  const categorias=read("js/integro-menu-categorias.js"), navegacao=read("js/unified-navigation.js"), vendedor=read("js/vendedor-unificado.js");
  assert.match(navegacao,/ORDEM_VENDEDOR = Object.freeze\(\["chatInterno","dashboard","operacao","movimentacoes","minhaConta","sair"\]\)/);
  assert.match(navegacao,/=== "vendedor" && \["clientes","adicionarCliente","indicacoes","captacao"\]\.includes\(id\)\) return "operacao"/);
  assert.match(vendedor,/function abrirOperacao\(itemMenu, aba = "cobrancas"\)/);
  assert.match(vendedor,/abaAtual = abaDisponivelVendedor\(aba\)/);
  const actions=[]; const grants=new Set(["clientes.ver","cobrancas.ver","vendas.ver"]);
  const ctx=vm.createContext({document:{querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>null},
    global:{IntegroAcesso:{pode:(_u,p)=>grants.has(p)},abrirOperacaoVendedor:(_m,tab)=>actions.push(tab)},
    user:()=>({}),seller:()=>true,permitted:id=>id==="operacao"||id==="clientes"&&grants.has("clientes.ver"),
    navigation:()=>({abrirPorId:id=>actions.push(id)})});
  vm.runInContext(categorias.slice(categorias.indexOf("  function children(parent)"),categorias.indexOf("  function activate(")),ctx);
  const itens=ctx.children("operacao");
  assert.equal(itens.map(v=>v.label).join(","),"Clientes,Cobranças,Vendas");
  itens.forEach(v=>v.run());
  assert.deepEqual(actions,["clientes","cobrancas","vendas"]);
  grants.delete("vendas.ver");
  assert.equal(ctx.children("operacao").map(v=>v.label).join(","),"Clientes,Cobranças");
});


test("mobile do vendedor não reserva faixa global e coloca título com menu acima das abas", () => {
  const visual = read("css/integro-visual.css");
  const master = read("master-local.html");
  const nav = read("js/unified-navigation.js");
  const css = visual.split("/* Vendedor mobile: sem faixa global vazia;")[1] || "";

  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /\.perfil-vendedor \.layout > main\.main > \.integro-global-header\s*\{\s*display: none !important;/);
  assert.match(css, /\.perfil-vendedor \.layout > main\.main\s*\{\s*padding-top: max\(8px, env\(safe-area-inset-top\)\) !important;/);
  assert.match(css, /\.perfil-vendedor #cobrancas\.screen \.vendedor-operacao-header\s*\{[\s\S]*?justify-content: center !important;/);
  assert.match(css, /#vendedorOperacaoTitulo\s*\{[\s\S]*?text-align: center !important;/);
  assert.match(css, /\.vendedor-operacao-tabs\s*\{\s*display: grid !important;[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/);
  assert.match(master, /css\/integro-visual\.css\?v=20261112-m22-correcoes-v1/);
  assert.match(nav, /item\.id !== "notificacoes"/);
  assert.match(read("js/modules/notification-center.js"), /scope > :is\(\.brand,\.logo,\.sidebar-brand\)/);
});


test("menu prioriza Chat no topo, seguido de Dashboard e Operação nos dois perfis", () => {
  function itensParaPerfil(nome) {
    const host = {
      dataset: {}, className: "integro-sidebar-menu-unificado", innerHTML: "",
      setAttribute() {}, querySelectorAll() { return []; },
      addEventListener() {}, contains() { return true; }
    };
    const sidebar = { children: [host], appendChild() {}, querySelector() { return null; } };
    const document = {
      getElementById: id => id === "sidebar" ? sidebar : id === "integroSidebarMenu" ? host : null,
      querySelectorAll: () => [], addEventListener() {}, dispatchEvent() {}
    };
    const user = { tipoUsuario: nome };
    const window = {
      document, State: { getUsuario: () => user },
      IntegroAcesso: { acessoUsuario: () => ({perfil: nome}), pode: () => true },
      setTimeout() {}
    };
    vm.runInNewContext(read("js/unified-navigation.js"), {
      window, document, CustomEvent: class { constructor(type) { this.type = type; } }
    });
    assert.equal(window.IntegroNavegacaoUnificada.renderizar(user), true);
    return [...host.innerHTML.matchAll(/data-modulo="([^"]+)"/g)].map(match => match[1]);
  }
  const vendedor = itensParaPerfil("vendedor");
  const local = itensParaPerfil("master_local");
  assert.ok(vendedor.indexOf("dashboard") < vendedor.indexOf("operacao"), "Dashboard aparece primeiro no vendedor");
  assert.deepEqual(vendedor,["chatInterno","dashboard","operacao","movimentacoes","minhaConta","sair"]);
  assert.deepEqual(local,["chatInterno","dashboard","operacao","clientes","movimentacoes","financeiro","auditoria","configuracoes","sair"]);
  const supervisor=itensParaPerfil("supervisor");
  assert.equal(supervisor[0],"operacao","ordem de perfis não envolvidos fica preservada");
  assert.ok(supervisor.includes("minhaConta"));
});

test("Operação do vendedor seleciona apenas abas permitidas e preserva a conferência", () => {
  const fonte = read("js/vendedor-unificado.js");
  const inicioAbas = fonte.indexOf("  function abaDisponivelVendedor(");
  const fimAbas = fonte.indexOf("  function modalBase(", inicioAbas);
  const inicioAbrir = fonte.indexOf("  function abrirOperacao(");
  const fimAbrir = fonte.indexOf("  function abrirDashboardInicial(", inicioAbrir);
  assert.ok(inicioAbas >= 0 && fimAbas > inicioAbas && inicioAbrir >= 0 && fimAbrir > inicioAbrir);

  function testarPermissoes(permissoes) {
    const eventos = [];
    const usuario = { authUid: "vendedor-teste" };
    const elementos = {cobrancas:{classList:{contains:classe=>classe==="active"}}};
    for (const id of [
      "abaCobrancas", "abaVendasDia", "abaFechamentoCaixa",
      "tabCobrancasBtn", "tabVendasDiaBtn", "btnFecharCaixaCobrancas",
      "vendedorOperacaoTitulo", "vendedorOperacaoSubtitulo"
    ]) {
      elementos[id] = {
        style: {}, textContent: "",
        classList: { toggle(classe, ativo) { eventos.push([id, classe, ativo]); } },
        setAttribute(chave, valor) { this[chave] = valor; }
      };
    }
    const window = {
      IntegroAcesso: { pode: (_usuario, chave) => permissoes.includes(chave) },
      trocarTela: tela => eventos.push(["trocarTela", tela]),
      IntegroVendedorOperacao: { instalar: () => eventos.push(["instalar"]) },
      renderCobrancas: () => eventos.push(["renderCobrancas"]),
      IntegroVendedorFechamentoCaixa: {
        abrirResumoFechamento: opcoes => eventos.push(["conferencia", opcoes.inline])
      }
    };
    const codigo = [
      'let abaAtual = "cobrancas";',
      'const usuarioAtual = { authUid: "vendedor-teste" };',
      fonte.slice(inicioAbas, fimAbas),
      fonte.slice(inicioAbrir, fimAbrir),
      '({ abrirAba, abrirOperacao, selecionada: () => abaAtual });'
    ].join("\n");
    const api = vm.runInNewContext(codigo, {
      window, document: { getElementById: id => elementos[id] || null },
      State: { getUsuario: () => usuario },
      renderVendasDia: () => eventos.push(["renderVendasDia"]),
      atualizarVendasDiaServidor: async () => {},
      setTimeout: callback => callback()
    });
    api.abrirOperacao();
    return { api, elementos, eventos };
  }

  const soVendas = testarPermissoes(["vendas.ver"]);
  assert.equal(soVendas.api.selecionada(), "vendas");
  assert.equal(soVendas.elementos.abaCobrancas.style.display, "none");
  assert.equal(soVendas.elementos.abaVendasDia.style.display, "block");
  assert.ok(soVendas.eventos.some(item => item[0] === "renderVendasDia"));
  soVendas.api.abrirAba("cobrancas");
  assert.equal(soVendas.api.selecionada(), "vendas", "não expõe cobranças sem permissão");

  const soCobrancas = testarPermissoes(["cobrancas.ver"]);
  assert.equal(soCobrancas.api.selecionada(), "cobrancas");
  soCobrancas.api.abrirAba("vendas");
  assert.equal(soCobrancas.api.selecionada(), "cobrancas", "não expõe vendas sem permissão");

  const ambas = testarPermissoes(["cobrancas.ver", "vendas.ver"]);
  assert.equal(ambas.api.selecionada(), "cobrancas", "padrão homologado preservado");
  ambas.api.abrirAba("fechamento");
  assert.equal(ambas.api.selecionada(), "fechamento");
  assert.ok(ambas.eventos.some(item => item[0] === "conferencia" && item[1] === true));

  const nenhuma = testarPermissoes([]);
  assert.equal(nenhuma.api.selecionada(), "");
  assert.equal(nenhuma.elementos.abaCobrancas.style.display, "none");
  assert.equal(nenhuma.elementos.abaVendasDia.style.display, "none");
  assert.equal(nenhuma.elementos.abaFechamentoCaixa.style.display, "none");
  assert.equal(nenhuma.elementos.vendedorOperacaoTitulo.textContent, "Operação indisponível");
  assert.ok(!nenhuma.eventos.some(item => item[0] === "renderCobrancas" || item[0] === "renderVendasDia"));
});


test("menu desktop retrátil: alterna, persiste e devolve o controle ao drawer mobile", () => {
  const style = read("css/integro-desktop-navigation.css");
  const shared = read("js/integro-mobile-navigation.js");
  assert.match(style, /@media \(min-width: 981px\)/);
  assert.match(style, /--integro-desktop-rail-width: 78px/);
  assert.match(style, /\.integro-desktop-trigger/, "o gatilho extra nunca deve aparecer no mobile");
  assert.match(read("js/integro-desktop-navigation.js"), /"aria-current", "page"/,
    "o módulo ativo informa sua posição aos leitores de tela");
  assert.match(style, /\.integro-desktop-nav-unified\.integro-desktop-nav-ready \.sidebar > \.menu-section/);
  assert.match(style, /button\[hidden\]/, "botões ocultos não podem reaparecer no menu");
  assert.ok(style.includes("#integroSidebarMenu > button[hidden]"), "regra hidden deve superar o botão com ID");
  assert.match(shared, /js\/integro-desktop-navigation\.js\?v=/);

  const flags = new Set(["sidebar-desktop-fechada"]);
  const classes = {
    add(...values) { values.forEach(v => flags.add(v)); },
    remove(...values) { values.forEach(v => flags.delete(v)); },
    contains(value) { return flags.has(value); },
    toggle(value, enabled) {
      if (enabled === undefined) enabled = !flags.has(value);
      enabled ? flags.add(value) : flags.delete(value);
      return enabled;
    }
  };
  const element = () => ({
    dataset: {}, attrs: {}, events: {},
    classList: { remove() {}, add() {} },
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name] ?? null; },
    removeAttribute(name) { delete this.attrs[name]; },
    addEventListener(name, handler) { this.events[name] = handler; },
    appendChild(node) { (this.children ||= []).push(node); },
    insertBefore(node) { (this.children ||= []).unshift(node); },
    contains() { return true; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  });
  const body = element(), sidebar = element(), topbar = element(), button = element();
  const overlay = element();
  let unifiedMenuRendered = false;
  sidebar.querySelector = selector => selector === "#integroSidebarMenu [data-menu-unificado]" && unifiedMenuRendered ? {} : null;
  body.dataset.integroPage = "vendedor";
  body.classList = classes;
  topbar.querySelector = () => button;
  let onclick;
  const document = {
    body, readyState: "complete",
    getElementById: () => null,
    createElement: () => element(),
    querySelector(selector) {
      if (selector.includes("[data-integro-sidebar]")) return sidebar;
      if (selector.includes(".topbar")) return topbar;
      if (selector === ".main") return {};
      return null;
    },
    querySelectorAll: selector => selector.includes("overlay") ? [overlay] : [],
    addEventListener(type, callback, capture) {
      if (type === "click" && capture) onclick = callback;
    }
  };
  body.appendChild = node => { node.sheet = {}; node.events.load?.(); };
  const storage = new Map();
  const media = { matches: true, addEventListener(_name, callback) { this.callback = callback; } };
  const window = {
    matchMedia: () => media,
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value)
    },
    addEventListener() {}
  };

  vm.runInNewContext(read("js/integro-desktop-navigation.js"), { window, document });
  assert.equal(flags.has("integro-desktop-nav-ready"), true);
  assert.equal(flags.has("sidebar-desktop-fechada"), false);
  assert.equal(flags.has("integro-desktop-nav-unified"), false);
  unifiedMenuRendered = true;
  window.IntegroDesktopNavigation.sync();
  assert.equal(flags.has("integro-desktop-nav-unified"), true, "remove menu legado quando menu autorizado está disponível");
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.ok(sidebar.children.some(el => el.className === "integro-desktop-brand"), "logo empresarial premium");
  assert.ok(sidebar.children.some(el => el.className === "integro-desktop-profile"), "perfil fixo no rodapé");
  assert.ok(style.includes(".integro-desktop-profile"));
  assert.match(style, /#integroDesktopRailTooltip/);

  let blocked = false;
  onclick({
    target: { closest: selector => selector === "[data-integro-desktop-rail-toggle]" ? button : null },
    preventDefault() {},
    stopImmediatePropagation() { blocked = true; }
  });
  assert.equal(blocked, true, "não executa o onclick legado do hambúrguer");
  assert.equal(flags.has("integro-desktop-nav-compact"), true);
  assert.equal(storage.get("integro.desktop.sidebar.mode.v1"), "compact");
  assert.equal(button.getAttribute("aria-expanded"), "false");

  media.matches = false;
  media.callback();
  assert.equal(flags.has("integro-desktop-nav-ready"), false, "não interfere no mobile");
  assert.equal(flags.has("integro-desktop-nav-unified"), false, "não oculta menus mobile");
  media.matches = true;
  media.callback();
  assert.equal(flags.has("integro-desktop-nav-compact"), true, "restaura estado desktop");
});


test("menu desktop: novo gatilho não cria hambúrguer extra no mobile", () => {
  const element = () => ({
    dataset: {}, attrs: {}, children: [], events: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name] ?? null; },
    removeAttribute(name) { delete this.attrs[name]; },
    hasAttribute(name) { return name in this.attrs; },
    appendChild(child) { this.children.push(child); if (child.rel === "stylesheet") child.events.load?.(); },
    insertBefore(child) { this.children.unshift(child); },
    addEventListener(name, callback) { this.events[name] = callback; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  });
  const classes = new Set();
  const body = element(), sidebar = element(), bar = element();
  body.dataset.integroPage = "master-local";
  body.classList = {
    add(...values) { values.forEach(value => classes.add(value)); },
    remove(...values) { values.forEach(value => classes.delete(value)); },
    toggle(value, on) { on ? classes.add(value) : classes.delete(value); },
    contains(value) { return classes.has(value); }
  };
  const media = { matches: true, addEventListener(_event, callback) { this.callback = callback; } };
  const document = {
    body, readyState: "complete",
    getElementById() { return null; },
    createElement: element,
    addEventListener() {},
    querySelector(selector) {
      if (selector.includes("[data-integro-sidebar]")) return sidebar;
      if (selector.includes(".topbar")) return bar;
      if (selector === ".main") return {};
      return null;
    },
    querySelectorAll() { return []; }
  };
  const window = {
    matchMedia: () => media,
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {}
  };
  vm.runInNewContext(read("js/integro-desktop-navigation.js"), {window,document});
  const own = bar.children.find(node => node.className === "integro-desktop-trigger");
  assert.ok(own, "cria gatilho quando cabeçalho não possui botão nativo");
  assert.equal(own.dataset.integroDesktopRailToggle, "true");
  assert.equal(own.className.includes("hamburger"), false,
    "não entra nos seletores globais de hambúrguer mobile");
  assert.equal(own.getAttribute("aria-expanded"), "true");
  media.matches = false;
  media.callback();
  assert.equal(classes.has("integro-desktop-nav-ready"), false);
  assert.match(read("css/integro-desktop-navigation.css"),
    /\.integro-desktop-profile,\s*\.integro-desktop-trigger,\s*#integroDesktopRailTooltip\s*\{\s*display:\s*none !important;/,
    "CSS oculta gatilho extra fora do breakpoint desktop");
});


test("Master Local: sidebar recolhível mantém o cabeçalho aprovado de Caixas", () => {
  const page = read("master-local.html");
  const script = read("js/integro-desktop-navigation.js");
  const style = read("css/integro-desktop-navigation.css");

  assert.doesNotMatch(page, /class="integro-global-header"/, "preserva a retirada do cabeçalho global");
  assert.ok(script.includes('const host = bar || sidebar();'));
  assert.match(script, /bar\.classList\.remove\("collapsed"\)/, "não disputa classe collapsed legada");
  assert.match(style, /\.sidebar > :is\(\.logo,\.brand,\.brand-premium,\.sidebar-brand\)/,
    "oculta logo legado para não mostrar duas marcas");
  assert.match(style, /\.layout > aside#sidebar\.sidebar \+ main\.main/,
    "geometria deve vencer as regras antigas de margem do Master Local");
  assert.match(style, /\.sidebar > \[data-integro-desktop-rail-toggle\]/,
    "botão recebe estilo dentro do menu lateral do Master Local");
  assert.match(style, /\.integro-desktop-nav-ready > \.mobile-menu-btn/,
    "gatilho mobile externo não pode reaparecer no desktop");
  assert.match(style, /border-bottom: 0 !important/,
    "cabeçalho não deve receber borda decorativa");
});

test("todos os perfis carregam o estilo do sino no cabeçalho", () => {
  for (const perfil of ["master-local", "master-global", "vendedor", "supervisor", "financeiro", "captador", "auditor", "usuario-integro"]) {
    assert.match(read(perfil + ".html"), /css\/integro-sidebar-notifications\.css\?v=20261126-topo/, perfil);
  }
  const center = read("js/modules/notification-center.js");
  assert.match(center, /bell\.dataset\.integroSidebarBell = ""/);
  assert.match(center, /aria-controls", "integroNotificationCenter"/);
  assert.match(center, /renderSidebarBadge\(count\)/);
  const internal = read("usuario-integro.html");
  assert.match(internal, /<button[^>]*data-integro-sidebar-bell data-aba="avisos"/);
  assert.doesNotMatch(internal, /<button data-aba="avisos"/);
  for (const perfil of ["vendedor", "captador", "auditor"]) {
    assert.match(read(perfil + ".html"), /<div class="(?:app|layout)">\s*<div[^>]+data-integro-sidebar-overlay[^>]*><\/div>\s*(?:<!--.*?-->\s*)?<aside[^>]+data-integro-sidebar/, perfil);
  }
});

test("o controlador desktop reposiciona o sino pela central ao mudar de modo", () => {
  const vm = require("node:vm");
  const element = () => ({
    dataset: {}, attrs: {}, events: {}, children: [], style: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    setAttribute(key, value) { this.attrs[key] = String(value); },
    getAttribute(key) { return this.attrs[key] ?? null; },
    hasAttribute(key) { return key in this.attrs; },
    removeAttribute(key) { delete this.attrs[key]; },
    addEventListener(type, callback) { this.events[type] = callback; },
    insertBefore(child) { child.parentElement = this; this.children.unshift(child); },
    appendChild(child) { child.parentElement = this; this.children.push(child); },
    remove() {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      const idx = siblings.indexOf(this);
      if (idx >= 0) siblings.splice(idx, 1);
      this.parentElement = null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    matches() { return false; }
  });
  const flags = new Set();
  const body = element(), sidebar = element(), header = element(), host = element();
  const profileSource = element();
  const syncs = [];
  profileSource.querySelector = selector => {
    if (selector === "strong, .profile-name") return { textContent: "Vendedor Teste" };
    if (selector.includes("#empresaNome")) return { textContent: "Empresa Teste" };
    return null;
  };
  sidebar.querySelector = selector => {
    if (selector === "#integroSidebarMenu") return host;
    if (selector === "#integroSidebarMenu [data-menu-unificado]") return {};
    if (selector === ".user-card, .sidebar-profile-card, .user-card-premium") return profileSource;
    if (selector === ".integro-desktop-profile") return sidebar.children.find(child => child.className === "integro-desktop-profile") || null;
    if (selector === ".integro-desktop-brand") return sidebar.children.find(child => child.className === "integro-desktop-brand") || null;
    return null;
  };
  header.matches = selector => selector === ".integro-global-header";
  body.dataset.integroPage = "master-local";
  body.classList = {
    add(...names) { names.forEach(name => flags.add(name)); },
    remove(...names) { names.forEach(name => flags.delete(name)); },
    contains(name) { return flags.has(name); },
    toggle(name, enabled) { enabled ? flags.add(name) : flags.delete(name); }
  };
  const originalAppend = body.appendChild;
  body.appendChild = node => {
    originalAppend.call(body, node);
    if (node.rel === "stylesheet") { node.sheet = {}; node.events.load?.(); }
  };
  const document = {
    body, readyState: "complete",
    getElementById() { return null; },
    createElement: element,
    addEventListener() {},
    querySelector(selector) {
      if (selector.includes("[data-integro-sidebar]")) return sidebar;
      if (selector.includes(".integro-global-header")) return header;
      if (selector === ".main") return {};
      return null;
    },
    querySelectorAll: () => []
  };
  const media = { matches: true, addEventListener(_type, callback) { this.callback = callback; } };
  const window = {
    matchMedia: () => media,
    innerHeight: 850,
    IntegroNotificationCenter: { syncSidebar: () => syncs.push(flags.has("integro-desktop-nav-ready")) },
    localStorage: { getItem() { return null; }, setItem() {} },
    addEventListener() {}
  };
  vm.runInNewContext(read("js/integro-desktop-navigation.js"), {window, document});
  assert.equal(flags.has("integro-desktop-nav-ready"), true);
  assert.ok(header.children.some(child => child.dataset.integroDesktopRailToggle),
    "gatilho deve aparecer no cabeçalho verdadeiro do Master Local");

  assert.deepEqual(syncs, [true]);
  assert.equal(host.children.length, 0, "não cria outro botão na lista");

  media.matches = false;
  media.callback();
  assert.equal(flags.has("integro-desktop-nav-ready"), false);
  assert.deepEqual(syncs, [true, false]);
  media.matches = true;
  media.callback();
  assert.deepEqual(syncs, [true, false, true]);
});

test("a classe legada collapsed não esconde submenus controlados pelo menu desktop", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "../css/integro-visual.css"), "utf8");
  assert.match(css, /body\[data-integro-page\]:not\(\.integro-desktop-nav-ready\) \.sidebar\.collapsed #integroSidebarMenu \.iv-sidebar-children\s*\{\s*display:none !important/);
  assert.doesNotMatch(css, /body\[data-integro-page\] \.sidebar\.collapsed #integroSidebarMenu \.iv-sidebar-children/);
  assert.match(css, /\.iv-sidebar-children\[hidden\]\s*\{\s*display:none !important/);
});

test("Configurações oferece Cargos com a autorização e a rota existentes", () => {
  const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "../js/integro-menu-categorias.js"), "utf8");
  assert.match(source, /perfil\(\)==='master_local'&&permitted\('minhaConta'\)/);
  assert.match(source, /if\(parent==='configuracoes'\)\{[\s\S]*?temAcessoModuloIntegro\?\.\('cargos'\)===true[\s\S]*?key:'configuracoes:cargos'[\s\S]*?navegarEstruturaConfiguracoesIntegro\('cargos'\)/);
});

test("o fechamento legado do menu no master preserva expansão e mantém o fechamento de rotas", () => {
  const script = read("master-local.html").match(/document\.addEventListener\('click', function\(ev\)\{\s*if\(!isMobile\(\)\) return;\s*const item = ev\.target\.closest[^]*?window\.toggleSidebar\(false\);[^]*?\n  \}\);/);
  assert.ok(script);
  let handler;
  let closed = 0;
  const window = { setTimeout: fn => fn(), toggleSidebar(value) { assert.equal(value, false); closed++; } };
  vm.runInNewContext(script[0], { window, document: { addEventListener: (_, fn) => { handler = fn; } }, isMobile: () => true });
  const target = { closest: selector => selector.includes("#sidebar") ? {} : null };
  handler({ target, defaultPrevented: true });
  assert.equal(closed, 0);
  handler({ target, defaultPrevented: false });
  assert.equal(closed, 1);
});

test("Master Local carrega a rail no cabeçalho e reserva o controle desktop desde a primeira pintura", () => {
  const page = read("master-local.html");
  const head = page.slice(0, page.indexOf("</head>"));
  const desktop = read("js/integro-desktop-navigation.js");
  const mobile = read("js/integro-mobile-navigation.js");
  assert.match(head, /<link id="integroDesktopNavigationCss" rel="stylesheet"/);
  assert.match(head, /<script id="integroDesktopNavigationScript" defer src="js\/integro-desktop-navigation\.js/);
  assert.equal((page.match(/data-integro-rail-heading>/g) || []).length, 1);
  assert.match(page, /data-integro-desktop-rail-toggle aria-controls="sidebar"/);
  assert.match(desktop, /trigger = fixed \|\| host\.querySelector/);
  assert.match(desktop, /bar\.inert = false/);
  assert.match(desktop, /requestAnimationFrame\(\(\) => global\.requestAnimationFrame/);
  assert.match(mobile, /!document\.getElementById\("integroDesktopNavigationScript"\)/);
});

test("Master Local não recolhe a barra moderna por fora ao carregar ou redimensionar", () => {
  const html = read("master-local.html");
  const js = html.split('<script id="integro-menu-padrao-corrigido-final-js">')[1].split("</script>")[0];
  const cls = (...init) => {
    const set = new Set(init);
    return { contains: x => set.has(x), add: (...items) => items.forEach(x => set.add(x)), remove: (...items) => items.forEach(x => set.delete(x)) };
  };
  const sidebar = { classList: cls() };
  const body = { classList: cls("integro-desktop-nav-ready") };
  const callbacks = {}, frames = [], timers = [], modes = [];
  const document = {
    body, getElementById: id => id === "sidebar" ? sidebar : null, querySelector: () => null,
    addEventListener: (name, fn) => { callbacks[name] = fn; }
  };
  const win = {
    innerWidth: 1919, matchMedia: () => ({matches: true}),
    requestAnimationFrame: fn => frames.push(fn), setTimeout: fn => timers.push(fn),
    addEventListener: (name, fn) => { callbacks["window:" + name] = fn; },
    IntegroDesktopNavigation: { isCompact: () => false, setCompact: value => modes.push(value) }
  };
  vm.runInNewContext(js, { document, window: win });
  callbacks.DOMContentLoaded();
  frames.forEach(fn => fn());
  callbacks["window:resize"]();
  assert.equal(timers.length, 0);
  assert.equal(sidebar.classList.contains("collapsed"), false);
  assert.equal(body.classList.contains("sidebar-hidden"), false);
  assert.deepEqual(modes, []);
  win.toggleSidebar(false);
  assert.deepEqual(modes, [true]);
  assert.equal(sidebar.classList.contains("collapsed"), false);
});

test("captador com leads próprios pode retornar à Captação sem liberar Operação ou venda",()=>{
 const user={authUid:"captador-a",clientePlataformaId:"a",tipoUsuario:"usuario_cliente",cargoChave:"captador"};
 let route="",allowLead=true;
 const host={dataset:{},innerHTML:"",querySelectorAll:()=>[],addEventListener(){},contains:()=>true};
 const sidebar={children:[host],appendChild(){}};
 const document={getElementById:id=>({sidebar,integroSidebarMenu:host})[id]||null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}};
 const window={State:{getUsuario:()=>user,getTenantId:()=>"a"},
   IntegroAcesso:{acessoUsuario:()=>({perfil:"captador"}),pode:(_,p)=>["dashboard.ver","minha_conta.ver","chat_interno.ver"].includes(p)||(allowLead&&p==="indicacoes.ver_proprio")},
   abrirModuloNavegacaoIntegro:id=>{route=id;return true;},setTimeout(){}};
 vm.runInNewContext(read("js/unified-navigation.js"),{window,document,setTimeout(){},CustomEvent:class{}});
 const nav=window.IntegroNavegacaoUnificada;nav.renderizar(user);
 assert.match(host.innerHTML,/data-modulo="captacao"/);
 assert.doesNotMatch(host.innerHTML,/data-modulo="operacao"|data-modulo="financeiro"/);
 assert.equal(nav.abrirPorId("captacao"),true);assert.equal(route,"captacao");
 assert.equal(nav.moduloPai("captacao"),"captacao");
 allowLead=false;nav.renderizar(user);
 assert.doesNotMatch(host.innerHTML,/data-modulo="captacao"/);
 assert.equal(nav.abrirPorId("captacao"),false);
});

test("Cargos usa a área integrada de Usuários e Permissões, não a tela legada vazia",()=>{
 const code=read("js/integro-menu-categorias.js");
 assert.match(code,/key:'configuracoes:cargos'[\s\S]{0,400}global\.IntegroUsuariosPermissoes\.abrir\('cargos'\)/);
 assert.match(code,/estrutura && !estrutura\.hidden && global\.IntegroUsuariosPermissoes\?\.abaAtual==='cargos'/);
});

test("Leads tem uma única rota autorizada e auditoria chama a aba real, sem espelho de botão obsoleto",()=>{
 const code=read("js/integro-menu-categorias.js");
 assert.match(code,/mirrored\(parent\)\.filter\(item=>!\['leads','leads e captação','captação','indicações'\]/);
 assert.match(code,/if\(!permitted\('captacao'\)\)return current/);
 assert.match(code,/if\(parent==='auditoria'\)\{[\s\S]{0,800}ui\.openTab\(id\)/);
});


test("Master Local delega fechamento legado ao controlador mobile e fecha após navegar",()=>{
  const html=read("master-local.html"),mobile=read("js/integro-mobile-navigation.js");
  const legacy=html.match(/<script id="integro-menu-padrao-corrigido-final-js">([\s\S]*?)<\/script>/)[1];
  assert.match(legacy,/window\.toggleSidebar = function\(forceOpen\)\{\s*const mobile = window\.IntegroMobileNavigation/);
  assert.match(legacy,/mobile\.closeSidebar\(\{restoreFocus:false\}\)/);
  assert.match(mobile,/document\.addEventListener\("integro-tela-alterada", \(event\) => \{[\s\S]*?!isMobile\(\)[\s\S]*?closeSidebar\(\{ restoreFocus: false \}\)/);
});

test("Master Local: Movimentações tem lançamento e relatório, conferência está em Operação", () => {
  const menu = read("js/integro-menu-categorias.js");
  const source = menu.slice(menu.indexOf("if(parent==='movimentacoes')"), menu.indexOf("return mirrored(parent);", menu.indexOf("if(parent==='movimentacoes')")));
  const master = source.slice(source.indexOf("if(perfil()==='master_local')"), source.indexOf("      return [['lancamentos'"));
  assert.deepEqual([...master.matchAll(/\['(\w+)','([^']+)','\w+',\[/g)].map(m=>m[1]), ["lancamentos","relatorios"]);
  assert.match(menu,/label:'Conferência de caixas'[\s\S]*?abrirFinanceiroOperacional\('caixas',null,'operacao'\)/);
  assert.match(master,/\['relatorios','resumo'\]/);
  assert.match(menu,/key:'auditoria:operacional'[\s\S]*?abrirFinanceiroOperacional\('auditoria',null,'auditoria'\)/);
  assert.match(menu,/id==='aprovacoesFinanceiro'&&active==='financeiroOperacional'/);
  assert.match(menu,/perfil\(\)!=='master_local'&&global\.IntegroAcesso\?\.pode.*Extrato operacional/);
  assert.match(menu,/if\(result===false\)return;activate\(parent,item.key\);if\(perfil\(\)==='master_local'\)global\.IntegroMobileNavigation\?\.closeSidebar/);
});

test("abas de contexto de caixa e relatório não ocultam as funções no Master Local nem mudam outros perfis", () => {
  const tabs=["resumo","aprovacoes","lancamentos","caixas","divergencias","relatorios","auditoria"];
  const buttons=tabs.map(finTab=>({dataset:{finTab},hidden:false}));
  const nav={dataset:{},hidden:false,querySelectorAll:()=>buttons};
  const root={querySelector:()=>nav};
  let role="master_local",active=[];
  const document={getElementById:id=>id==="financeiroUnificadoRoot"?root:id==="financeiroOperacional"?{classList:{contains:()=>true}}:null};
  const global={IntegroNavegacaoUnificada:{ativarItem:id=>active.push(id)}};
  const source=read("js/modules/financeiro-unificado.js");
  const start=source.indexOf("  function syncOperationalTabs(tab)");
  const end=source.indexOf("  function openTab(tab)",start);
  const run=vm.runInNewContext(source.slice(start,end)+"\nsyncOperationalTabs;",{document,global,U:()=>({access:()=>({perfil:role})}),root:()=>root});
  run("divergencias");assert.deepEqual(buttons.filter(b=>!b.hidden).map(b=>b.dataset.finTab),["caixas","divergencias"]);assert.equal(nav.hidden,false);
  run("resumo");assert.deepEqual(buttons.filter(b=>!b.hidden).map(b=>b.dataset.finTab),["resumo","relatorios"]);
  run("aprovacoes");assert.equal(nav.hidden,true);assert.equal(active.at(-1),"operacao");
  run("auditoria");assert.equal(active.at(-1),"auditoria");
  role="gerente";run("lancamentos");assert.equal(nav.hidden,false);assert.deepEqual(buttons.filter(b=>!b.hidden).map(b=>b.dataset.finTab),tabs);
});
