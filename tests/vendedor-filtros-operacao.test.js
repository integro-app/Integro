"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const vendedor = read("js/vendedor-unificado.js");
const cobrancas = read("js/vendedor-operacao.js");
const drawer = read("js/integro-filter-drawer.js");
const css = read("css/vendedor-operacao.css");

function trecho(source, inicio, fim) {
  const start = source.indexOf(inicio);
  assert.ok(start >= 0, "Início de função presente: " + inicio);
  const end = source.indexOf(fim, start + inicio.length);
  assert.ok(end > start, "Fim de função presente: " + fim);
  return source.slice(start, end);
}

test("filtros de Vendas: cada checkbox filtra status e tipo, respeitando dia e vendedor", () => {
  const input = Object.create(null);
  for (const key of ["filtroVendaAtiva", "filtroVendaQuitada", "filtroVendaCancelada", "filtroVendaNova", "filtroVendaRenovacao"]) {
    input[key] = { checked: false };
  }
  input.buscaVendaVendedorInput = { value: "" };
  const vendas = [
    { id: "ativa", vendedorId: "vendedor", data: "2026-11-07", statusVenda: "ATIVA", tipoVenda: "NOVA", clienteNome: "João" },
    { id: "emDia", vendedorId: "vendedor", data: "2026-11-07", statusVenda: "EM DIA", tipoVenda: "RENOVAÇÃO", clienteNome: "Maria" },
    { id: "atrasada", vendedorId: "vendedor", data: "2026-11-07", statusVenda: "EM ATRASO", tipoVenda: "NOVA", clienteNome: "Ana" },
    { id: "quitada", vendedorId: "vendedor", data: "2026-11-07", statusVenda: "QUITADO", tipoVenda: "NOVA", clienteNome: "Pedro" },
    { id: "cancelada", vendedorId: "vendedor", data: "2026-11-07", statusVenda: "CANCELADO", tipoVenda: "RENOVAÇÃO", clienteNome: "Bia" },
    { id: "outroVendedor", vendedorId: "outra-equipe", data: "2026-11-07", statusVenda: "ATIVA", tipoVenda: "NOVA" },
    { id: "outroDia", vendedorId: "vendedor", data: "2026-11-06", statusVenda: "ATIVA", tipoVenda: "NOVA" }
  ];
  const source = trecho(vendedor, "  function contextoVendasOperacionais() {", "\n  function renderVendasDia() {");
  const ctx = {
    document: { getElementById: id => input[id] || null },
    State: { getVendas: () => vendas, getClientes: () => [] },
    hoje: () => "2026-11-07",
    dataRegistro: venda => venda.dataVenda || venda.data, caixaAberto:()=>null,
    texto: value => String(value ?? "").trim(),
    pertenceAoVendedor: item => item.vendedorId === "vendedor",
    vinculosVendedorRegistro: item => item.vendedorId ? [item.vendedorId] : []
  };
  const filtrar = vm.runInNewContext(source + "\n;vendasFiltradas", ctx);
  const ids = () => Array.from(filtrar(), venda => venda.id).sort();
  const espera = expected => assert.deepEqual(ids(), [...expected].sort());
  espera(["ativa", "emDia", "atrasada", "quitada", "cancelada"]);
  input.filtroVendaAtiva.checked = true;
  espera(["ativa", "emDia", "atrasada"]);
  input.filtroVendaQuitada.checked = true;
  espera(["ativa", "emDia", "atrasada", "quitada"]);
  input.filtroVendaAtiva.checked = false;
  espera(["quitada"]);
  input.filtroVendaQuitada.checked = false;
  input.filtroVendaCancelada.checked = true;
  espera(["cancelada"]);
  input.filtroVendaCancelada.checked = false;
  input.filtroVendaNova.checked = true;
  espera(["ativa", "atrasada", "quitada"]);
  input.filtroVendaNova.checked = false;
  input.filtroVendaRenovacao.checked = true;
  espera(["emDia", "cancelada"]);
  input.filtroVendaAtiva.checked = true;
  espera(["emDia"]);
  input.buscaVendaVendedorInput.value = "maria";
  espera(["emDia"]);
  input.buscaVendaVendedorInput.value = "pedro";
  espera([]);
});

test("filtros de Cobranças: baixa combina por OU, situação financeira combina por E", () => {
  const input = Object.create(null);
  for (const id of [
    "filtroCobrancaPendente", "filtroCobrancaPago", "filtroCobrancaNaoPago",
    "filtroCobrancaAtrasado", "filtroCobrancaEmDia", "filtroCobrancaAdiantado"
  ]) input[id] = { checked: false };
  input.buscaCobrancaInput = { value: "" };
  const linhas = [
    { clienteNome: "Ana", clienteApelido: "Ana", telefone: "", documento: "", comCobrancaHoje: true, pendenteHoje: true, situacao: "EM_DIA" },
    { clienteNome: "Beto", clienteApelido: "Beto", telefone: "", documento: "", comCobrancaHoje: true, pagoHoje: true, situacao: "ATRASADO" },
    { clienteNome: "Cleo", clienteApelido: "Cleo", telefone: "", documento: "", comCobrancaHoje: true, naoPagoHoje: true, situacao: "ADIANTADO" },
    { clienteNome: "Davi", clienteApelido: "Davi", telefone: "", documento: "", comCobrancaHoje: true, pendenteHoje: true, situacao: "ATRASADO" },
    { clienteNome: "Eli", clienteApelido: "Eli", telefone: "", documento: "", comCobrancaHoje: false, pendenteHoje: true, situacao: "ATRASADO" }
  ];
  const source = trecho(cobrancas, "  function baixaVisual(", "  function situacaoVisual(")+trecho(cobrancas, "  function filtrosAtivos() {", "\n  // Quantidades independentes");
  const operacoes=new Map();
  const ctx = {
    global: { document: { getElementById: id => input[id] || null },IntegroVendedorAsync:{statusDaCobranca:item=>operacoes.get(item.clienteNome)} },
    texto: value => String(value ?? "").trim()
  };
  const filtrar = vm.runInNewContext(source + "\n;aplicarFiltros", ctx);
  const nomes = () => Array.from(filtrar(linhas), item => item.clienteNome).sort();
  const espera = expected => assert.deepEqual(nomes(), [...expected].sort());
  espera(["Ana", "Beto", "Cleo", "Davi"]);
  input.filtroCobrancaPago.checked = true;
  espera(["Beto"]);
  input.filtroCobrancaNaoPago.checked = true;
  espera(["Beto", "Cleo"]);
  input.filtroCobrancaAtrasado.checked = true;
  espera(["Beto"]);
  input.filtroCobrancaPago.checked = false;
  espera([]);
  input.filtroCobrancaNaoPago.checked = false;
  input.filtroCobrancaPendente.checked = true;
  espera(["Davi"]);
  input.filtroCobrancaPendente.checked = false;
  input.filtroCobrancaAtrasado.checked = false;
  input.filtroCobrancaAdiantado.checked = true;
  espera(["Cleo"]);
  input.filtroCobrancaAdiantado.checked = false;
  input.buscaCobrancaInput.value = "ana";
  espera(["Ana"]);
  input.buscaCobrancaInput.value="";input.filtroCobrancaPendente.checked=true;
  espera(["Ana","Davi"]);
  operacoes.set("Ana",{status:"QUEUED",tipo:"PAGAMENTO"});
  operacoes.set("Davi",{status:"PROCESSING",tipo:"NAO_PAGAMENTO"});
  espera([]);
  input.filtroCobrancaPendente.checked=false;input.filtroCobrancaPago.checked=true;
  espera(["Ana","Beto"]);
  input.filtroCobrancaPago.checked=false;input.filtroCobrancaNaoPago.checked=true;
  espera(["Cleo","Davi"]);
  operacoes.set("Ana",{status:"FAILED",tipo:"PAGAMENTO"});operacoes.delete("Davi");
  input.filtroCobrancaNaoPago.checked=false;input.filtroCobrancaPendente.checked=true;
  espera(["Ana","Davi"]);
});

test("gaveta aplica rascunho apenas após confirmação, e caixas têm layout mobile isolado", () => {
  assert.match(drawer, /write\(draft,read\(original\)\)/);
  assert.match(drawer, /const values=session\.pairs\.map\(pair=>\(\{\.\.\.pair,value:read\(pair\.draft\)\}\)\)/);
  assert.match(drawer, /values\.forEach\(pair=>write\(pair\.original,pair\.value\)\)/);
  assert.match(drawer, /else if\(action\)action\.click\(\)/);
  assert.match(drawer, /if\(\/limpar\/\.test\(label\)\)/);
  for (const id of ["filtroVendaAtiva", "filtroVendaQuitada", "filtroVendaCancelada", "filtroVendaNova", "filtroVendaRenovacao", "filtroCobrancaPendente", "filtroCobrancaPago", "filtroCobrancaNaoPago"]) {
    assert.ok(vendedor.includes('id="' + id + '"'), "controle existente " + id);
  }
  for (const title of ["Baixas do dia", "Situação financeira", "Ordenação", "Situação das vendas", "Tipo de operação"]) {
    assert.ok(vendedor.includes(">" + title + "</div>"), "título de grupo " + title);
  }
  assert.match(css, /Gaveta de filtros do vendedor: checkboxes compactos/);
  assert.match(css, /label\.vendedor-check > input\[type="checkbox"\]/);
  assert.match(css, /flex: 0 0 20px !important/);
  assert.match(css, /\.vendedor-filtro-contagem\s*\{/);
});


test("Vendas mantém busca visível e Nova venda no canto inferior direito", () => {
  const sales = trecho(vendedor, '        <div id="abaVendasDia" role="tabpanel" aria-labelledby="tabVendasDiaBtn" style="display:none">', '\n        <div id="abaFechamentoCaixa"');
  assert.match(sales, /id="buscaVendaVendedorInput"/);
  assert.match(sales, /oninput="renderVendasDia\(\)"/);
  assert.doesNotMatch(sales, /onclick="buscarVendasVendedor\(\)"/);
  assert.match(sales, /onclick="toggleFiltrosVendasVendedor\(\)"/);
  const toolbar = sales.split('class="vendedor-operacao-barra vendedor-vendas-barra">')[1]?.split('</div>')[0] || "";
  assert.ok(toolbar, "barra de consulta Vendas montada");
  assert.doesNotMatch(toolbar, /btnNovaVendaOperacao/, "criação fora da barra compacta");
  assert.doesNotMatch(toolbar, /vendedor-buscar-btn/, "não há botão Buscar em Vendas");
  assert.equal((sales.match(/id="btnNovaVendaOperacao"/g) || []).length, 1);
  assert.match(sales, /id="listaVendasDia"[\s\S]*class="vendedor-nova-venda-acoes"/);
  assert.match(sales, /id="btnNovaVendaOperacao"[\s\S]*onclick="abrirListaNovaVendaVendedor\(\)"/);
  assert.match(drawer, /if\(first\.id==='filtrosVendasVendedor'\)/);
  assert.match(drawer, /toolbar\?\.querySelector\('label\[for="buscaVendaVendedorInput"\]'\)/);
  assert.match(drawer, /if\(!isDynamicQuery\)bar\.append\(submit\)/);
  assert.match(drawer, /input\.addEventListener\('input',pesquisaInstantanea\)/);
  assert.match(drawer, /original\.dispatchEvent\(new Event\('input'/);
  assert.match(drawer, /\['filtrosCobrancasVendedor','filtrosVendasVendedor'\]\.includes/);
  assert.match(drawer, /isSales\?'vendas-query-action':'cobrancas-query-action'/);
  assert.match(css, /Vendedor \/ Vendas: mesma barra de Cobranças/);
  assert.match(css, /#abaVendasDia \.vendedor-vendas-barra > \.ig-querybar/);
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) 42px !important/);
  assert.match(css, /#abaVendasDia \.vendedor-nova-venda-acoes \{\s*position: fixed !important;/);
  assert.match(css, /right: max\(18px, calc\(12px \+ env\(safe-area-inset-right\)\)\) !important/);
  assert.match(css, /top: auto !important/);
  assert.match(css, /left: auto !important/);
  const original = read("master-local.html");
  assert.match(original, /js\/integro-filter-drawer\.js\?v=[^"]+/);
  assert.match(original, /css\/vendedor-operacao\.css\?v=20261112-vendas-busca-instantanea-v1/);
  assert.match(original, /js\/vendedor-unificado\.js\?v=20261120-m06-global-header-fix5/);
});


test("Vendas sem resultados exibe área vazia e preserva ação Nova venda no mobile", () => {
  const render = trecho(vendedor, "  function renderVendasDia() {", "\n  function abrirAba(");
  const lista = { innerHTML: "conteúdo anterior" };
  const contador = { innerHTML: "" };
  const ctx = {
    document: { getElementById: id =>
      id === "listaVendasDia" ? lista :
      id === "contadorVendasDia" ? contador : null },
    vendasFiltradas: () => [], contextoVendasOperacionais:()=>({modo:"hoje",hojeCivil:"2026-11-07"}),
    hoje: () => "2026-11-07",
    numero: value => Number(value) || 0,
    moeda: () => "R$ 0,00",
    texto: value => String(value ?? "").trim(),
    esc: value => String(value ?? "").replace(/&/g, "&amp;")
  };
  const executar = vm.runInNewContext(render + "\nrenderVendasDia", ctx);
  executar();
  assert.match(lista.innerHTML, /Nenhuma venda registrada hoje/, "estado vazio deve explicar ausência de vendas");
  assert.match(contador.innerHTML, /Vendas exibidas/, "painel mantém indicadores zerados");
  assert.match(contador.innerHTML, /<strong>0<\/strong>/);
  assert.doesNotMatch(lista.innerHTML, /<article class="vendedor-venda-card"/);
  const painel = trecho(vendedor, '        <div id="abaVendasDia" role="tabpanel" aria-labelledby="tabVendasDiaBtn" style="display:none">', '\n        <div id="abaFechamentoCaixa"');
  assert.match(painel, /id="btnNovaVendaOperacao"/);
  assert.match(painel, /onclick="abrirListaNovaVendaVendedor\(\)"/);
  assert.match(css, /#abaVendasDia \.vendedor-nova-venda-acoes \{\s*position: fixed !important;/);
});

test("busca de Cobranças aceita nome sem acento e telefone ou documento com ou sem máscara", () => {
  const busca = { value: "" };
  const ctx = {
    global: { document: { getElementById: id => id === "buscaCobrancaInput" ? busca : null } },
    texto: value => String(value ?? "").trim()
  };
  const source = trecho(cobrancas, "  function filtrosAtivos() {", "\n  // Quantidades independentes");
  const filtrar = vm.runInNewContext(source + "\n;aplicarFiltros", ctx);
  const atual = { clienteNome: "João da Conceição", clienteApelido:"Dê", telefone:"11999999999", documento:"123.456.789-09", comCobrancaHoje:true };
  const outroDia = { ...atual, comCobrancaHoje:false };
  for (const termo of ["Joao da Conceicao", "joao   da conceicao", "de", "(11) 99999-9999", "12345678909", "123.456.789-09"]) {
    busca.value = termo;
    assert.deepEqual(Array.from(filtrar([atual,outroDia])), [atual], termo);
  }
  for(const termo of ["sem correspondência","9999999123","+-."]){
    busca.value=termo;
    assert.deepEqual(Array.from(filtrar([atual])),[],termo);
  }
});

test("Cobranças combina texto instantâneo e filtros sem botão Buscar nem alterar posição da operação",()=>{
  const cobrancas=trecho(vendedor,'        <div id="abaCobrancas"','        <div id="abaVendasDia"');
  const toolbar=cobrancas.split('class="vendedor-operacao-barra"')[1]?.split('</div>')[0]||"";
  assert.match(toolbar,/oninput="buscarCobrancasVendedor\(\)"/);
  assert.doesNotMatch(toolbar,/vendedor-buscar-btn|aria-label="Buscar cobranças"/);
  assert.match(cobrancas,/Aplicar filtros/);
  assert.match(drawer,/isDynamicQuery=isSalesQuery\|\|isCollectionQuery/);
  assert.match(drawer,/if\(!isDynamicQuery\)bar\.append\(submit\)/);
  assert.match(drawer,/input\.addEventListener\('input',pesquisaInstantanea\)/);
  assert.match(css,/#abaCobrancas \.ig-querybar\s*\{\s*grid-template-columns: minmax\(0,1fr\) 44px !important/);
  assert.match(read("css/integro-visual.css"),/A área de Operação do vendedor não muda de posição entre abas/);
});

test("Refino visual vendedor mantém o foco laranja, aba ativa legível e status na lateral do card",()=>{
  assert.match(css,/\.vendedor-operacao-topbar \.tab-operacao-clean\[aria-selected="true"\][^{]*\{[^}]*background:#11233d!important/);
  assert.match(css,/:is\(\.ig-query-field,\.vendedor-operacao-busca\)>input\[type="search"\]\s*\{[^}]*border:0!important/);
  assert.match(css,/:is\(\.ig-query-field,\.vendedor-operacao-busca\):focus-within\s*\{[^}]*border-color:#ff8a00!important/);
  assert.match(css,/\.vendedor-venda-card:is\(\[data-venda-status="ativa"\],\[data-venda-status="emdia"\]\)\{--seller-sale-tone:#4d9472;/);
  assert.match(css,/\.vendedor-operacao-header::before\s*\{[^}]*width:100vw/);
});

test("o FAB de Vendas usa viewport real e cabeçalhos das telas operacionais conservam a identidade",()=>{
  assert.match(css,/#cobrancas\.screen\.active \.vendedor-operacao-unificada\{transform:none!important;\}/);
  assert.match(vendedor,/class="section-header vendedor-clientes-heading vendedor-clientes-header"><div><h2>Clientes<\/h2>/);
});

test("cadastro no cabeçalho mobile do vendedor permanece dentro da coluna",()=>{
  const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"..","css/vendedor-operacao.css"),"utf8");
  assert.match(source,/\.vendedor-clientes-header:has\(\.clientes-header-create\)\{\s*display:grid!important;grid-template-columns:minmax\(0,1fr\)!important;grid-template-rows:48px auto!important/);
  assert.match(source,/\.vendedor-clientes-header \.clientes-header-create\{\s*position:static!important;inset:auto!important;transform:none!important;width:100%!important;max-width:100%!important/);
});
