const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ler = arquivo => fs.readFileSync(path.join(__dirname, "..", arquivo), "utf8");
const master = ler("master-local.html");
const masterJs = ler("js/master-local.js");
const caixas = ler("js/caixas.js");
const perfis = ler("js/perfis-unificados.js");
const chat = ler("js/chat-ui.js");
const runtime = ler("js/data-runtime.js");
const config = ler("js/configuracoes-master-local.js");
const firestoreService = ler("js/services/firestore.js");

test("runtime de dados carrega antes dos modulos operacionais", () => {
  const runtimePos = master.indexOf('js/data-runtime.js');
  const caixasPos = master.indexOf('js/caixas.js');
  const perfisPos = master.indexOf('js/perfis-unificados.js');
  assert.ok(runtimePos > 0);
  assert.ok(runtimePos < caixasPos);
  assert.ok(runtimePos < perfisPos);
  assert.match(runtime, /consultasDeduplicadas/);
  assert.match(runtime, /pararEscopo/);
});

test("master local faz bootstrap essencial e carrega modulos sob demanda", () => {
  assert.match(masterJs, /async function carregarModuloMasterLocal/);
  assert.match(masterJs, /integro-tela-alterada/);
  assert.doesNotMatch(masterJs.match(/async function carregarTudoMasterLocal[\s\S]*?async function carregarModuloMasterLocal/)?.[0] || "", /carregarLogs\(/);
  assert.doesNotMatch(masterJs.match(/async function carregarTudoMasterLocal[\s\S]*?async function carregarModuloMasterLocal/)?.[0] || "", /carregarCategoriasMovimentacao/);
});

test("caixas e chat encerram listeners fora da tela", () => {
  assert.match(caixas, /pararCaixasTempoReal/);
  assert.match(caixas, /escopo:\s*"tela:caixas"/);
  assert.match(caixas, /controladorCaixasExternoAtivo/);
  assert.match(chat, /encerrarDetalhesChat/);
  assert.match(chat, /if \(!chatEstaAtivo\(\)\) return/);
});

test("consultas do vendedor priorizam caixa deterministico e fallback legado tardio", () => {
  assert.match(perfis, /caixaIdDeterministico/);
  assert.match(perfis, /Compatibilidade legada executada somente/);
  assert.match(perfis, /carregarLancamentosVendedor\(caixas/);
});

test("configuracoes empresariais cobrem os 12 módulos aprovados da V27.2", () => {
  for (const label of ["Empresa","Dashboard","Operacional/Vendas","Clientes","Leads","Movimentações","Financeiro","Chat","Notificações","Usuários e Permissões","Segurança","Integrações"])
    assert.match(config, new RegExp(label));
  assert.match(config, /renderEmpresa/);
  assert.match(config, /renderFinanceiro/);
  assert.match(config, /renderDashboard/);
});


test("controlador legado de caixas nao abre listeners paralelos", () => {
  const legado = master.match(/function iniciarTempoRealCaixas\(\)\{[\s\S]*?\n  \}/)?.[0] || "";
  assert.match(legado, /Controlador legado preservado/);
  assert.doesNotMatch(legado, /onSnapshot/);
  assert.doesNotMatch(legado, /configs\.forEach/);
});

test("configuracoes salvam cada seção com uma única gravação normalizada", () => {
  const patch = config.match(/async function savePatch[\s\S]*?\n  }/)?.[0] || "";
  assert.match(patch, /IntegroConfiguracoesEmpresa\.salvar/);
  assert.equal((patch.match(/IntegroConfiguracoesEmpresa\.salvar/g) || []).length, 1);
  assert.match(config, /salvarConfiguracoesEmpresaGeral/);
  assert.match(config, /salvarConfiguracoesOperacionais/);
});

test("servico de acesso reconhece o cargo administrativo", () => {
  assert.match(firestoreService, /cargosCliente = \[.*"administrativo"/);
  assert.match(firestoreService, /administrativo:\s*"Administrativo"/);
});


test("dashboard reutiliza o bootstrap e consulta apenas dados ausentes", () => {
  assert.match(masterJs, /__integroCoreColecoesCarregadas/);
  const carga = master.match(/async function loadAllRealData\(geracao=dashboardConsultaGeracao\)[\s\S]*?return publicarDadosDashboard\(result\);/)?.[0] || "";
  assert.match(carga, /podeReusarCore/);
  assert.match(carga, /pagamentoHojeCompleto/);
  assert.match(carga, /listarLancamentosPorPeriodo/);
  assert.match(master, /cacheMs:\s*45000/);
});


test("runtime v27.3 expõe prefetch cache-first e métrica de interação", () => {
  assert.ok(runtime.includes("function prefetch(opcoes = {})"));
  assert.match(runtime, /cacheMs:\s*45000/);
  assert.match(runtime, /function medirInteracao/);
  assert.match(runtime, /feedback|interacoes/);
  assert.match(runtime, /prefetches/);
});


test("conectividade bloqueia operações financeiras até confirmação segura", () => {
  const guard = ler("js/integro-connectivity-guard.js");
  const vendedor = ler("js/vendedor-operacao.js");
  assert.match(guard, /integro-connectivity-offline/);
  assert.match(guard, /aguardandoServidor/);
  assert.match(guard, /integro-conectividade-validada/);
  assert.match(vendedor, /Sincronizando/);
  assert.match(vendedor, /IntegroVendedorAsync/);
});


test("perfil unificado executa consultas paralelas e vincula pagamentos ao caixa ativo", () => {
  const source = ler("js/perfis-unificados.js");
  assert.match(source, /const clientesPromise = seguro/);
  assert.match(source, /const caixasPromise = seguro/);
  assert.match(source, /const pagamentosPromise = caixasPromise\.then\(caixasCarregados/);
  assert.match(source, /carregarPagamentosHojePorPerfil\(caixasCarregados\)/);
  assert.match(source, /clientesPromise\.then\(clientesCarregados/);
  assert.match(source, /caixasPromise\.then\(caixasCarregados/);
  assert.match(source, /await Promise\.all\(\[/);
  assert.doesNotMatch(source, /const clientes = await carregarClientesPorPerfil\(\)/);
});


test("vendedor: badge e menu não fazem escrita redundante durante verificações periódicas", () => {
  const vm = require("node:vm");
  const vendedor = ler("vendedor.html");
  function trecho(inicio, fim) {
    const pos = vendedor.indexOf(inicio);
    assert.ok(pos >= 0, "Função de início ausente: " + inicio);
    const end = vendedor.indexOf(fim, pos + inicio.length);
    assert.ok(end > pos, "Limite de função ausente: " + fim);
    return vendedor.slice(pos, end);
  }

  let escritasTexto = 0, escritasExibicao = 0;
  let textoBadge = "", exibicaoBadge = "";
  const badgeMobile = {
    get innerText() { return textoBadge; },
    set innerText(valor) { escritasTexto++; textoBadge = String(valor); },
    style: {
      get display() { return exibicaoBadge; },
      set display(valor) { escritasExibicao++; exibicaoBadge = valor; }
    }
  };
  const badgeMenu = { innerText: "3" };
  const badge = {
    byId: id => ({ badgeNotificacoesMobile: badgeMobile, badgeNotificacoes: badgeMenu })[id] || null
  };
  vm.runInNewContext(trecho("  function atualizarBadgeMobile() {", "\n  function garantirHeaderDesktopOperacao()"), badge);
  badge.atualizarBadgeMobile();
  assert.equal(textoBadge, "3");
  assert.equal(exibicaoBadge, "inline-flex");
  badge.atualizarBadgeMobile();
  assert.equal(escritasTexto, 1, "sem alteração de dados, badge não deve reescrever o texto");
  assert.equal(escritasExibicao, 1, "sem alteração de dados, badge não deve reescrever estilo");
  badgeMenu.innerText = "0";
  badge.atualizarBadgeMobile();
  assert.equal(textoBadge, "0");
  assert.equal(exibicaoBadge, "none");
  assert.equal(escritasTexto, 2);
  assert.equal(escritasExibicao, 2);

  let menuFechado = false, alteracoesMenu = 0, exibicaoMenu = "";
  const menu = {
    style: {
      get display() { return exibicaoMenu; },
      set display(valor) { alteracoesMenu++; exibicaoMenu = valor; }
    }
  };
  const contextoMenu = {
    byId: id => id === "desktopMenuToggleIntegro" ? menu : null,
    document: { body: { classList: { contains: classe => classe === "sidebar-desktop-fechada" && menuFechado } } }
  };
  vm.runInNewContext(trecho("  function garantirMenuToggleOcultoQuandoAberto() {", "\n  function aplicarHeaderLimpo()"), contextoMenu);
  contextoMenu.garantirMenuToggleOcultoQuandoAberto();
  assert.equal(exibicaoMenu, "none");
  contextoMenu.garantirMenuToggleOcultoQuandoAberto();
  assert.equal(alteracoesMenu, 1, "verificação repetida não deve alterar DOM");
  menuFechado = true;
  contextoMenu.garantirMenuToggleOcultoQuandoAberto();
  assert.equal(exibicaoMenu, "inline-flex");
  assert.equal(alteracoesMenu, 2, "mudança real deve atualizar o menu");
});


test("vendedor: retries de inicialização não acumulam listeners nos botões do menu", () => {
  const vm = require("node:vm");
  const vendedor = ler("vendedor.html");
  const inicio = vendedor.indexOf("  function associarCliqueAjustes11(elemento) {");
  const fim = vendedor.indexOf("\n  if (document.readyState === \"loading\")", inicio);
  assert.ok(inicio > 0 && fim > inicio, "bloco dos ajustes de menu precisa estar disponível");

  let registrados = 0, renderizacoes = 0;
  const elemento = () => ({
    dataset: {},
    addEventListener(nome) {
      assert.equal(nome, "click");
      registrados++;
    }
  });
  const overlay = elemento(), hamburger = elemento(), desktop = elemento();
  const contexto = {
    byId: id => id === "overlay" ? overlay : null,
    document: { querySelectorAll: () => [hamburger, desktop] },
    garantirOrdenacaoNoFiltro() {},
    garantirMenuToggleOcultoQuandoAberto() {},
    aplicarHeaderLimpo() {},
    window: {
      renderCobrancas() { renderizacoes++; },
      renderVendasDia() { renderizacoes++; }
    },
    setTimeout() {}
  };
  vm.runInNewContext(vendedor.slice(inicio, fim), contexto);
  contexto.inicializarAjustes11Validados();
  contexto.inicializarAjustes11Validados();
  contexto.inicializarAjustes11Validados();
  assert.equal(registrados, 3, "cada controle recebe exatamente um listener");
  assert.equal(renderizacoes, 6, "ações de renderização permanecem disponíveis a cada inicialização");

  const botaoNovo = elemento();
  contexto.document.querySelectorAll = () => [botaoNovo, desktop];
  contexto.inicializarAjustes11Validados();
  assert.equal(registrados, 4, "controle substituído recebe seu próprio listener");
});


test("vendedor mantém ordenação escolhida após reinicializações dos patches", () => {
  const vm = require("node:vm");
  const vendedor = ler("vendedor.html");
  function funcao(inicio, fim) {
    const pos = vendedor.indexOf(inicio);
    const final = vendedor.indexOf(fim, pos + inicio.length);
    assert.ok(pos >= 0 && final > pos, "função não encontrada: " + inicio);
    return vendedor.slice(pos, final);
  }

  let escritasHtml = 0;
  let escritasEstilo = 0;
  let display = "";
  let valor = "nome_az";
  let opcoes = [{ value: "prioridade_rota", textContent: "Prioridade da rota" }, { value: "nome_az", textContent: "Ordem alfabética" }];
  const select = {
    dataset: {},
    style: {
      get display() { return display; },
      set display(novo) { escritasEstilo++; display = novo; }
    },
    get options() { return opcoes; },
    get value() { return valor; },
    set value(novo) { valor = novo; },
    set innerHTML(html) {
      escritasHtml++;
      opcoes = Array.from(html.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g),
        match => ({ value: match[1], textContent: match[2] }));
      valor = opcoes[0]?.value || "";
    }
  };

  const contexto = {
    byId: id => id === "ordenarCobrancas" ? select : null,
    document: {
      createElement() { return { value: "", textContent: "" }; }
    }
  };
  const codigo = [
    funcao("  function garantirOrdenacaoPrioridade() {", "\n  function garantirBotaoDesktopMenu()"),
    funcao("  function garantirOrdenacaoNoFiltro() {", "\n  function ordenarListaCobrancasFinal(")
  ].join("\n");
  vm.runInNewContext(codigo, contexto);

  // Primeira execução preserva o padrão histórico da rota.
  contexto.garantirOrdenacaoPrioridade();
  contexto.garantirOrdenacaoNoFiltro();
  assert.equal(select.value, "prioridade_rota");
  assert.equal(display, "none");
  assert.equal(opcoes.length, 8);
  assert.equal(escritasHtml, 1);
  assert.equal(escritasEstilo, 1);

  // Ao escolher outra ordenação, retries não recriam opções nem apagam a escolha.
  select.value = "saldo_maior";
  for (let i = 0; i < 4; i++) {
    contexto.garantirOrdenacaoNoFiltro();
    contexto.garantirOrdenacaoPrioridade();
  }
  assert.equal(select.value, "saldo_maior");
  assert.equal(escritasHtml, 1);
  assert.equal(escritasEstilo, 1);

  // A antiga correção convertia indevidamente a escolha alfabética em prioridade.
  select.value = "nome_az";
  contexto.garantirOrdenacaoPrioridade();
  assert.equal(select.value, "nome_az");

  // Se outro módulo alterar as opções, a lista é recuperada sem perder a escolha.
  opcoes = [{ value: "nome_az", textContent: "Ordem alfabética" }];
  contexto.garantirOrdenacaoNoFiltro();
  assert.equal(escritasHtml, 2);
  assert.equal(select.value, "nome_az");
});


test("vendedor só atualiza o ícone do menu quando o estado muda", () => {
  const vm = require("node:vm");
  const vendedor = ler("vendedor.html");
  const inicio = vendedor.indexOf("  function atualizarBotaoDesktopMenu() {");
  const fim = vendedor.indexOf("\n  function patchToggleSidebarFinal()", inicio);
  assert.ok(inicio >= 0 && fim > inicio, "controlador de menu esperado");

  let fechado = false, renderizacoes = 0, atributosAtualizados = 0, html = "";
  const atributos = new Map();
  const botao = {
    get innerHTML() { return html; },
    set innerHTML(valor) { renderizacoes++; html = valor; },
    getAttribute(nome) { return atributos.get(nome) || null; },
    setAttribute(nome, valor) { atributosAtualizados++; atributos.set(nome, valor); }
  };
  const ctx = {
    byId: id => id === "desktopMenuToggleIntegro" ? botao : null,
    document: { body: { classList: { contains: classe => classe === "sidebar-desktop-fechada" && fechado } } }
  };
  vm.runInNewContext(vendedor.slice(inicio, fim), ctx);

  for (let i = 0; i < 4; i++) ctx.atualizarBotaoDesktopMenu();
  assert.equal(renderizacoes, 1);
  assert.equal(atributosAtualizados, 2);
  assert.match(html, /close/);

  fechado = true;
  ctx.atualizarBotaoDesktopMenu();
  assert.equal(renderizacoes, 2);
  assert.equal(atributosAtualizados, 4);
  assert.match(html, /menu/);
  assert.equal(atributos.get("aria-label"), "Abrir menu lateral");

  ctx.atualizarBotaoDesktopMenu();
  assert.equal(renderizacoes, 2);
  assert.equal(atributosAtualizados, 4);
});

test("Dashboard consulta coleções independentes em lotes de quatro sem mudar confirmação ou filtros", async()=>{
  const vm=require("node:vm"),ctx={};
  const colecoes={equipes:["equipes"],usuarios:["usuarios"],caixas:["caixas"],vendas:["vendas"],pagamentos:["pagamentos"],clientes:["clientes"],cobrancas:["parcelas"],lancamentos:["lancamentos"]};
  const pendentes=[], chamadas=[], publicado=[], eventos=[];
  const scope={value:"tenant-a:usuario-a"};
  const dadosRetorno=(name)=>[{id:name,clientePlataformaId:"tenant-a",valor:name==="pagamentos"?30:0},{id:"fora",clientePlataformaId:"tenant-b",valor:500}];
  Object.assign(ctx,{window:{IntegroRuntime:{contextoValidado:()=>true,permiteConsultaAmpla:()=>true},IntegroFinanceiroOperacional:{}},
    COLLECTIONS:colecoes,chaveCaixasLiveDashboard:()=>scope.value,dadosDoEstadoPorEscopo:()=>({}),isVendedor:()=>false,caixaAtualIdDashboard:()=>null,
    periodoAtual:()=>({inicio:"2026-12-28",fim:"2026-12-28"}),todayISO:()=>"2026-12-28",
    queryCollection:(name,key)=>new Promise(resolve=>{chamadas.push(name);pendentes.push(()=>resolve(dadosRetorno(name)));}),
    computeAllowedEquipes:list=>list.filter(x=>x.clientePlataformaId==="tenant-a"),idOf:x=>x.id,norm:x=>String(x||""),nomeEquipe:x=>x.id,userCanSeeRecord:x=>x.clientePlataformaId==="tenant-a",
    isMasterLike:()=>false,authUid:()=>"usuario-a",confirmarCaixasAbertosDashboard:async result=>{eventos.push("confirmar");result.caixasAbertosConferencia="CONFIRMADA";},
    publicarDadosDashboard:result=>{eventos.push("publicar");publicado.push(result);return result},console
  });
  ctx.window.window=ctx.window;
  vm.createContext(ctx);
  vm.runInContext(master.slice(master.indexOf("  let dashboardConsultaGeracao=0,dashboardRefreshEmCurso=null;"),master.indexOf("  function computeAllowedEquipes("))+"\nthis.carregar=loadAllRealData;",ctx);
  const carregar=ctx.carregar();
  await Promise.resolve();
  assert.equal(chamadas.length,4,"primeiras quatro consultas iniciadas juntas, em vez de uma");
  pendentes.splice(0,4).forEach(f=>f());
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(chamadas.length,8,"segundo lote, sem chamadas extras");
  pendentes.splice(0,4).forEach(f=>f());
  const v=await carregar;
  assert.equal(v.pagamentos.length,1,"tenant externo não chega aos KPIs");
  assert.equal(v.pagamentos[0].valor,30);
  assert.deepEqual(eventos,["confirmar","publicar"]);
  assert.equal(v.caixasAbertosConferencia,"CONFIRMADA");
  const velha=ctx.carregar();
  await Promise.resolve();
  scope.value="tenant-b:usuario-b";
  pendentes.splice(0,4).forEach(f=>f());
  assert.equal(await velha,null,"troca de sessão impede próximos lotes ou publicação");
  assert.equal(publicado.length,1);
  assert.equal(chamadas.length,12);
  // Uma troca de período na mesma sessão também torna a consulta anterior
  // obsoleta: ela não inicia outro lote nem publica dados de outro recorte.
  const periodoVelho=ctx.carregar();
  await Promise.resolve();
  vm.runInContext("dashboardConsultaGeracao++",ctx);
  pendentes.splice(0,4).forEach(f=>f());
  assert.equal(await periodoVelho,null);
  assert.equal(publicado.length,1);
  assert.equal(chamadas.length,16);
});

test("rotas Master Local unem leituras concorrentes e preservam atualização forçada", async()=>{
  const vm=require("node:vm"),pendentes=[],contagem={clientes:0,carteira:0,render:0};
  let scope="a:u",sessao="a:u";
  const ctx={window:{IntegroConciliacaoUI:{renderClientesOperacionais(){}}},console,
    modulosMasterLocalCarregados:new Map(),modulosMasterLocalPendentes:new Map(),escopoMasterLocal:()=>scope,
    sessaoMasterLocalValida:escopo=>escopo===sessao,
    carregarClientes:()=>{contagem.clientes++;return new Promise(resolve=>pendentes.push(resolve))},
    carregarCarteiraOperacionalMasterLocal:()=>{contagem.carteira++;return Promise.resolve()},
    renderClientes:()=>contagem.render++
  };
  vm.createContext(ctx);
  vm.runInContext(masterJs.slice(masterJs.indexOf("async function carregarModuloMasterLocal("),masterJs.indexOf("window.carregarModuloMasterLocal ="))+"\nthis.carregar=carregarModuloMasterLocal;",ctx);
  const p1=ctx.carregar("clientes"),p2=ctx.carregar("clientes"),p3=ctx.carregar("clientes");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(contagem.clientes,1);
  assert.equal(contagem.carteira,1);
  pendentes.shift()();
  await Promise.all([p1,p2,p3]);
  assert.equal(contagem.render,1);
  await ctx.carregar("clientes");
  assert.equal(contagem.clientes,1);
  const forcado=ctx.carregar("clientes",true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(contagem.clientes,2,"forçar precisa consultar novamente");
  pendentes.shift()();await forcado;
  assert.equal(contagem.render,2);
  scope=sessao="b:v";
  const outra=ctx.carregar("clientes");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(contagem.clientes,3,"outra empresa/usuário não reaproveita consulta");
  pendentes.shift()();await outra;
});

test("refresh manual Dashboard não repete bootstrap de oito fontes", async()=>{
  const vm=require("node:vm"),eventos=[];
  let tela="dashboard";
  const ctx={window:{IntegroDataRuntime:{invalidar:()=>eventos.push("invalidar")}},
    carregarTudoMasterLocal:async f=>eventos.push("core:"+f),carregarModuloMasterLocal:async(t,f)=>eventos.push(t+":"+f),
    document:{querySelector:()=>({id:tela})}};
  vm.createContext(ctx);
  vm.runInContext(masterJs.slice(masterJs.indexOf("async function recarregarMasterLocal()"),masterJs.indexOf("window.carregarTudo = recarregarMasterLocal"))+"\nthis.recarregar=recarregarMasterLocal;",ctx);
  await ctx.recarregar();
  assert.deepEqual(eventos,["invalidar","core:true"]);
  eventos.length=0;tela="financeiro";
  await ctx.recarregar();
  assert.deepEqual(eventos,["invalidar","core:true","financeiro:true"]);
});
