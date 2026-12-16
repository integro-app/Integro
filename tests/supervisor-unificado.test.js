const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const raiz = path.resolve(__dirname, "..");
const ler = arquivo => fs.readFileSync(path.join(raiz, arquivo), "utf8");

test("supervisor passa a entrar no painel unificado", () => {
  const config = ler("js/config.js");
  assert.match(config, /supervisor:\s*"master-local\.html"/);
});

test("master local carrega o adaptador unificado do supervisor", () => {
  const html = ler("master-local.html");
  assert.match(html, /js\/supervisor-unificado\.js/);
});

test("adaptador do supervisor consulta dados por tenant e equipe", () => {
  const codigo = ler("js/supervisor-unificado.js");
  assert.match(codigo, /where\("clientePlataformaId",\s*"=="/);
  assert.match(codigo, /where\("equipeId",\s*bloco\.length === 1 \? "==" : "in"/);
  assert.match(codigo, /ClientesService\.listarClientes/);
});

test("adaptador substitui carregamento amplo apenas para supervisor", () => {
  const codigo = ler("js/supervisor-unificado.js");
  assert.match(codigo, /acesso\(usuario\)\.perfil === "supervisor"/);
  assert.match(codigo, /window\.carregarTudoMasterLocal = carregarTudoSupervisorUnificado/);
  assert.match(codigo, /window\.iniciarCaixasTempoReal = carregarCaixasSupervisorEscopo/);
});

test("Supervisor autorizado em Caixas não depende de permissão de Vendas para ter um atalho", () => {
  const vm = require("node:vm");
  const destino = [];
  const host = { dataset: {}, innerHTML: "", querySelectorAll: () => [], addEventListener() {} };
  const sidebar = { children: [] };
  let itens = [];
  const document = {
    getElementById: id => id === "integroSidebarMenu" ? host : id === "sidebar" ? sidebar : null,
    querySelectorAll: () => itens,
    addEventListener() {}, dispatchEvent() {}
  };
  const window = { abrirModuloNavegacaoIntegro: id => { destino.push(id); return true; } };
  const ctx = { window, document, CustomEvent: class {} };
  for (const arquivo of ["js/services/access-control.js", "js/unified-navigation.js"])
    vm.runInNewContext(ler(arquivo), ctx);
  const nav = window.IntegroNavegacaoUnificada;
  const perfil = { perfil: "supervisor", clientePlataformaId: "tenant-qa", equipeId: "equipe-qa", permissoes: { caixas: { ver: true }, dashboard: { ver: true } } };
  nav.renderizar(perfil);
  assert.match(host.innerHTML, /data-modulo="caixas"/);
  assert.doesNotMatch(host.innerHTML, /data-modulo="operacao"/);
  assert.equal(nav.abrirPorId("operacao"), false);
  assert.equal(nav.abrirPorId("caixas"), true);
  assert.deepEqual(destino, ["caixas"]);
  let ativo = false;
  itens = [{ dataset: { modulo: "caixas" }, classList: { toggle: (k,v) => { if (k === "active") ativo = v; } } }];
  nav.ativarItem("caixas");
  assert.equal(ativo, true);

  nav.renderizar({ ...perfil, permissoes: { caixas: { ver: false }, dashboard: { ver: true } } });
  assert.doesNotMatch(host.innerHTML, /data-modulo="caixas"/);
  assert.equal(nav.abrirPorId("caixas"), false);

  nav.renderizar({ ...perfil, permissoes: { caixas: { ver: true }, vendas: { ver: true } } });
  assert.match(host.innerHTML, /data-modulo="operacao"/);
  assert.doesNotMatch(host.innerHTML, /data-modulo="caixas"/);
});
