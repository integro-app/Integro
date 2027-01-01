"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "master-local.html"), "utf8");
const rotulosSituacaoCaixa={ABERTO:"Aberto",PARCIAL:"Parcial",FECHADO:"Fechado",CONFERENCIA:"Em conferência"};
const caixaFechado=require("node:vm").runInNewContext(fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8").split("  const caixaFechado =")[1].split("  const rotulosSituacaoCaixa")[0].trim().replace(/;$/,""),{upper:v=>String(v??"").toUpperCase()});

function trechoEntre(inicio, fim) {
  const start = html.indexOf(inicio);
  assert.notEqual(start, -1, `Trecho inicial não encontrado: ${inicio}`);
  const end = html.indexOf(fim, start);
  assert.notEqual(end, -1, `Trecho final não encontrado: ${fim}`);
  return html.slice(start, end);
}

test("card raiz de Caixas nunca é ocultado por CSS legado", () => {
  assert.doesNotMatch(
    html,
    /#caixas\s*>\s*\.section-card:not\(\.caixas-master-firebase\)\s*\{[^}]*display\s*:\s*none/i,
    "Uma regra legada voltou a ocultar o card principal da tela de Caixas."
  );

  assert.match(
    html,
    /<section id="caixas" class="screen" data-av-page="caixas">\s*<div class="section-card caixas-master-firebase"[^>]*>/,
    "O card inicial da tela de Caixas precisa carregar a classe canônica."
  );
});

test("controlador canônico estabiliza o card antes de renderizar a tabela", () => {
  const controlador = trechoEntre("function getCardCaixas()", "/* ===== ESTABILIZAÇÃO DE RENDERIZAÇÃO =====");

  assert.match(controlador, /card\.classList\.add\("caixas-master-firebase"\)/);
  assert.match(controlador, /card\.removeAttribute\("hidden"\)/);

  const render = trechoEntre("function renderTelaCaixas()", "function renderDetalheEquipe");
  assert.match(render, /data-caixas-view-panel="supervisao"/);
  assert.match(render, /class="caixas-table caixas-table-listview-oficial"/);
  assert.match(render, /class="caixas-history-view" data-caixas-view-panel="historico"/);
});

test("Master Local usa uma implementação final autorizada e carregamento real", () => {
  const final = trechoEntre(
    "window.renderCaixasPremium = function(force = false)",
    "window.__integroRenderCaixasCanonical = renderTelaCaixas"
  );

  assert.match(final, /podeGerirCaixasTela\(\)/);
  assert.match(final, /iniciarRealtime\(\)/);
  assert.match(final, /carregarDados\(force\)/);
  assert.match(final, /renderTelaCaixas\(\)/);

  assert.match(html, /\["master_local", "master local", "master", "gerente", "supervisor", "financeiro", "auditor", "administrador", "adm"\]/);
  assert.match(html, /CX\.caixas\s*=\s*caixas/);
});


test("abertura massiva usa resposta do backend e trata REABERTO como caixa existente", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "caixas.js"), "utf8");
  assert.match(source, /\["IDEMPOTENTE", "JA_ABERTO", "EXISTENTE"\]\.includes\(modo\)/);
  assert.match(source, /where\("status", "in", \["ABERTO", "REABERTO"\]\)/);
  assert.match(source, /ERRO_BACKEND_CAIXA_INDISPONIVEL/);
  assert.doesNotMatch(source, /const docRef = await db\.collection\(CONFIG\.COLECOES\.CAIXAS\)\.add/);
});

test("fechamento em massa gerencial confirma estado no servidor", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "master-local.html"), "utf8");
  assert.match(source, /encerramentoGerencial:\s*true/);
  assert.match(source, /master_local_fechamento_gerencial/);
  assert.match(source, /get\(\{ source: "server" \}\)/);
  assert.match(source, /falhas:\s*\[\]/);
  assert.match(source, /return resumoFechamento/);
  assert.match(source, /\["ABERTO","REABERTO"\]/);
});

test("módulo premium confirma fechamento individual e baixa gerencial", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "modules", "caixas-supervisao.js"), "utf8");
  assert.match(source, /encerramentoGerencial:managerial===true/);
  assert.match(source, /Cobranças sem baixa classificadas como não pagas/);
  assert.match(source, /get\(\{source:'server'\}\)/);
  assert.match(source, /NÃO PAGAS por decisão gerencial/);
});


test("painel local usa backend na abertura e módulo premium como renderer oficial", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "master-local.html"), "utf8");
  const inicio = source.indexOf("window.criarCaixaParaVendedor = async function");
  const fim = source.indexOf("window.abrirSelecionadas = async function", inicio);
  const abertura = source.slice(inicio, fim);
  assert.match(abertura, /registrarAberturaCaixaTransacional/);
  assert.match(abertura, /ERRO_BACKEND_CAIXA_INDISPONIVEL/);
  assert.doesNotMatch(abertura, /collection\(ICX\.collectionName\("CAIXAS"\)\)\.add/);
  assert.match(source, /id="integro-caixas-premium-bridge"/);
  assert.match(source, /IntegroCaixasSupervisao\?\.render/);
});


test("ações em lote da supervisão possuem handlers reais e seleção preservada",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/selected:new Set\(\)/);
  assert.match(source,/selected=ui\.selected/);
  assert.match(source,/function abrirSelecionados\(\)/);
  assert.match(source,/function fecharSelecionados\(caixaIdsSelecionados\)/);
  assert.match(source,/const result=await fecharSelecionados\(new Set\(/);
  assert.match(source,/prepararSnapshotFechamentoCaixa/);
  assert.match(source,/registrarFechamentoCaixaTransacional/);
  assert.match(source,/get\(\{source:'server'\}\)/);
  assert.match(source,/incorporarCaixaFechado\(fresh\)/);
  assert.doesNotMatch(source,/global\.atualizarCaixasIntegro/);
  assert.match(source,/Caixas atualizados com dados confirmados pelo servidor/);
  assert.doesNotMatch(source,/global\.fecharCaixasSelecionadasIntegro/);
  assert.doesNotMatch(source,/global\.abrirCaixasSelecionadasIntegro/);
});


test("reabertura premium é transacional e confirma REABERTO no documento remoto",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/registrarReaberturaCaixaTransacional/);
  assert.match(source,/statusNovo/);
  assert.match(source,/get\(\{source:'server'\}\)/);
  assert.match(source,/result\.reaberturaId&&upper\(fresh\.status\)==='REABERTO'/);
  assert.doesNotMatch(source,/global\.solicitarReaberturaCaixa\?\.\(/);
});

test("calendário de abertura mantém a data escolhida até o backend",()=>{
  const source=fs.readFileSync(path.join(root,"js/caixa-team-date-ui.js"),"utf8");
  assert.match(source,/registrarAberturaCaixaTransacional/);
  assert.match(source,/dataOperacional:day,motivoRetroativo:reason\.value\.trim\(\)/);
  assert.doesNotMatch(source,/await global\.criarCaixaParaVendedor\(seller,team/);
});


test("abertura em lote usa data consultada no backend e confirma os caixas no servidor",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/async function abrirSelecionados\(\)/);
  assert.match(source,/httpsCallable\('consultarDatasCaixaEquipe'\)/);
  assert.match(source,/registrarAberturaCaixaTransacional/);
  assert.match(source,/dataOperacional:proposta\.dia/);
  assert.match(source,/source:'server'/);
  assert.doesNotMatch(source,/return global\.abrirCaixaMassivo\(\)/);
});


test("master local invalida cache dos controladores do módulo Caixas",()=>{
  assert.match(html,/js\/caixa-team-date-ui\.js\?v=[^"\s]+/);
  assert.match(html,/js\/modules\/caixas-supervisao\.js\?v=[^"\s]+/);
});


test("abertura e fechamento permanecem no botão Ações antes da lista de equipes",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const overview=source.slice(source.indexOf("function render() {"),source.indexOf("async function query("));
  assert.doesNotMatch(overview,/<div class="cx-stats">/);
  assert.ok(overview.indexOf('<footer class="cx-footer">') > overview.indexOf('<div class="cx-query-row">'));
  assert.ok(overview.indexOf('<footer class="cx-footer">') < overview.indexOf('class="cx-box-grid"'));
  assert.ok(overview.indexOf('class="cx-list-heading"') < overview.indexOf('data-cx-all'));
  assert.ok(overview.indexOf('data-cx-all') < overview.indexOf('class="cx-box-grid"'));
  assert.match(overview,/selecionarTodos\.indeterminate=/);
  assert.match(overview,/id="btnAbrirCaixasSelecionadas"/);
  assert.match(overview,/id="btnFecharCaixasSelecionadas"/);
});

test("ações individuais antecedem o resumo longo do caixa no celular",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const detail=source.slice(source.indexOf("function renderDetail(host)"));
  assert.ok(detail.indexOf('<footer class="cx-footer">')>=0);
  assert.ok(detail.indexOf('<footer class="cx-footer">') < detail.indexOf("${ui.tab==='resumo'?summary(m,row):details(m)}"));
  assert.match(detail,/data-cx-open-date/);
  assert.match(detail,/data-cx-close/);
  assert.match(detail,/data-cx-reopen/);
});


test("supervisão diferencia dois vendedores com um caixa cada de dois caixas do mesmo vendedor", () => {
  const vm = require("node:vm");
  const source = fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function avisosDuplicidadePorVendedor(");
  const end=source.indexOf("  const option =",start);
  assert.ok(start>0 && end>start);
  const ctx={
    text:v=>String(v??"").trim(),
    openBox:b=>["ABERTO","REABERTO"].includes(String(b.status||"").toUpperCase()) && b.ativo!==false,
    id:b=>String(b?.id||""),
    boxDay:b=>String(b.dataOperacional||b.dataCaixa||"").slice(0,10),
    dateBR:day=>day.split("-").reverse().join("/")
  };
  const verificar=vm.runInNewContext(source.slice(start,end)+";avisosDuplicidadePorVendedor",ctx);
  const row={vendedores:[
    {id:"doc-gu",authUid:"uid-gu",nome:"Vendedor A"},
    {id:"doc-outro",authUid:"uid-outro",nome:"Vendedor B"}
  ]};
  const caixa=(id,vendedorId,uid,dia="2026-11-05")=>({
    id, vendedorId, vendedorAuthUid:uid, status:"ABERTO",ativo:true,dataOperacional:dia
  });
  assert.equal(verificar(row,[
    caixa("cx-1","doc-gu","uid-gu"),caixa("cx-2","doc-outro","uid-outro")
  ]).length,0,"dois caixas de vendedores diferentes numa equipe são válidos");
  const mesmoDia=verificar(row,[
    caixa("cx-1","doc-gu","uid-gu"),caixa("cx-2","doc-gu","uid-gu")
  ]);
  assert.equal(mesmoDia.length,1);
  assert.match(mesmoDia[0],/2 caixas abertos no mesmo dia/);
  assert.match(mesmoDia[0],/Vendedor A/);
  const diasDiferentes=verificar(row,[
    caixa("cx-1","doc-gu","uid-gu"),caixa("cx-2","doc-gu","uid-gu","2026-11-04")
  ]);
  assert.equal(diasDiferentes.length,1);
  assert.match(diasDiferentes[0],/dias diferentes/);
  assert.equal(verificar(row,[
    caixa("cx-1","doc-gu","uid-gu"),caixa("cx-1","doc-gu","uid-gu")
  ]).length,0,"mesmo documento duplicado em cache não é dois caixas");
});

test("supervisão não usa caixa inexistente no servidor para inflar indicador", () => {
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/caixasInexistentesServidor\.add\(key\)/);
  assert.match(source,/!caixasInexistentesServidor\.has\(id\(b\)\)/);
  assert.match(source,/const overviewConferido=m=>/);
  assert.match(source,/verifiedBoxes\.has\(id\(caixa\)\)/);
  assert.match(source,/avisosDuplicidadePorVendedor\(row,history\)/);
});


test("Ações da equipe respeitam o dia real e os vendedores pendentes",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function elegibilidadeAberturaEquipe(");
  const end=source.indexOf("  function render() {",start);
  assert.ok(start>=0&&end>start);
  let perfilContexto="master_local";
  const ctx={
    text:v=>String(v??"").trim(),
    id:box=>box.id,
    unique:boxes=>[...new Map(boxes.map(box=>[box.id,box])).values()],
    openBox:box=>["ABERTO","REABERTO"].includes(String(box.status||"").toUpperCase())&&box.ativo!==false,
    podeGerir:acao=>perfilContexto!=="financeiro"&&(acao==="abrir"||acao==="reabrir"||acao==="fechar"&&perfilContexto==="master_local"),
    upper:v=>String(v??"").toUpperCase(),boxDay:b=>b.dataOperacional||"",
    caixaFechado:b=>b.status==="FECHADO",identities:b=>new Set([b.vendedorId,b.vendedorAuthUid].filter(Boolean)),
    diaSaoPaulo:{format:()=>"2026-12-25"}
  };
  const helpers=vm.runInNewContext(source.slice(start,end)+
    ";({disponibilidadeAcoesEquipes,totalFalhasFechamento})",ctx);
  const dia="2026-12-25", anterior="2026-12-24";
  const aberto={id:"cx-1",status:"ABERTO",ativo:true,vendedorId:"v1",dataOperacional:dia};
  const outroAberto={id:"cx-2",status:"ABERTO",ativo:true,vendedorId:"v2",dataOperacional:dia};
  const fechado={id:"cx-3",status:"FECHADO",ativo:false,vendedorId:"v4",dataOperacional:dia};
  const entry=(id,ativa,boxes,vendedores,history=boxes)=>({row:{id,ativa,vendedores:vendedores.map(id=>({id}))},models:boxes.map(box=>({box})),history});
  const entries=[
    entry("equipe-mista",true,[aberto,outroAberto],["v1","v2","v3"]),
    entry("equipe-fechada",true,[fechado],["v4"]),
    entry("equipe-inativa",false,[{id:"cx-inativo",status:"ABERTO",ativo:true}],["v5"])
  ];
  const mista=helpers.disponibilidadeAcoesEquipes(entries,new Set(["equipe-mista"]),"master_local");
  assert.equal(mista.podeAbrir,true,"servidor decide quais vendedores podem abrir; a equipe parcialmente aberta não pode bloquear o botão");
  assert.equal(mista.podeFechar,true,"caixa aberto na equipe deve permitir conferência de fechamento");
  assert.equal(mista.todasSelecionadas,false);
  const todas=helpers.disponibilidadeAcoesEquipes(entries,new Set(["equipe-mista","equipe-fechada","equipe-filtrada","equipe-inativa"]),"master_local");
  assert.equal(todas.todasSelecionadas,true);
  assert.equal(todas.equipesSelecionadas,2);
  assert.deepEqual(Array.from(todas.caixasParaFechar,ctx.id),["cx-1","cx-2"]);
  const individual=helpers.disponibilidadeAcoesEquipes(entries,new Set(),"master_local",false,[outroAberto]);
  assert.equal(individual.podeAbrir,false);
  assert.equal(individual.podeFechar,true);
  assert.equal(individual.todasSelecionadas,false);
  assert.deepEqual(Array.from(individual.caixasParaFechar,ctx.id),["cx-2"]);
  const fechada=helpers.disponibilidadeAcoesEquipes(entries,new Set(["equipe-fechada"]),"master_local");
  assert.equal(fechada.podeAbrir,false,"jornada fechada hoje não permite nova abertura");
  assert.equal(fechada.podeReabrir,true);
  assert.deepEqual(Array.from(fechada.caixasParaReabrir,ctx.id),["cx-3"]);
  const anteriorFechada=entry("anterior",true,[{...fechado,dataOperacional:anterior}],["v4"]);
  assert.equal(helpers.disponibilidadeAcoesEquipes([anteriorFechada],new Set(["anterior"]),"master_local").podeAbrir,true,"dia diferente permite abrir hoje");
  const mesmaDataAberta=entry("completa",true,[aberto,outroAberto],["v1","v2"]);
  assert.equal(helpers.disponibilidadeAcoesEquipes([mesmaDataAberta],new Set(["completa"]),"master_local").podeAbrir,false,"todos já têm caixa hoje");
  const antigoAberto=entry("atrasado",true,[{...aberto,dataOperacional:anterior}],["v1"]);
  assert.equal(helpers.disponibilidadeAcoesEquipes([antigoAberto],new Set(["atrasado"]),"master_local").podeAbrir,false,"fechar dia anterior antes de abrir novo");
  assert.equal(fechada.podeFechar,false);
  const vazio=helpers.disponibilidadeAcoesEquipes(entries,new Set(),"master_local");
  assert.equal(vazio.podeAbrir,false);
  assert.equal(vazio.podeFechar,false);
  perfilContexto="financeiro";
  const semPermissao=helpers.disponibilidadeAcoesEquipes(entries,new Set(["equipe-mista"]),"financeiro");
  assert.equal(semPermissao.podeAbrir,false);
  assert.equal(semPermissao.podeFechar,false);
  assert.equal(semPermissao.podeSelecionar,false);
  perfilContexto="gerente";
  const vetoGerencial=helpers.disponibilidadeAcoesEquipes(entries,new Set(["equipe-mista"]),"gerente");
  assert.equal(vetoGerencial.podeFechar,false,"a permissão em lote deve respeitar o veto também para gestores");
  assert.equal(vetoGerencial.podeAbrir,true,"o veto ao fechamento não muda a abertura");
  const ocupado=helpers.disponibilidadeAcoesEquipes(entries,new Set(["equipe-mista"]),"gerente",true);
  assert.equal(ocupado.podeAbrir,false);
  assert.equal(ocupado.podeFechar,false);
  assert.equal(helpers.totalFalhasFechamento({erros:1,bloqueados:2,falhas:[1,2,3]}),3,
    "erros e bloqueados já estão contabilizados no array falhas");
  assert.equal(helpers.totalFalhasFechamento({erros:2,bloqueados:1}),3);
});

test("fechamento na interface respeita negativas nas três matrizes de permissão",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  let usuario={}, perfil="master_local", concessaoFinanceiro=false;
  const ctx={user:()=>usuario,access:()=>({perfil}),tenant:()=>"empresa-a",
    global:{IntegroAcesso:{pode:()=>concessaoFinanceiro}}};
  const vm=require("node:vm");
  const pode=vm.runInNewContext(source.slice(source.indexOf("  function temVetoAoFechamento("),
    source.indexOf("  const num ="))+";podeGerir",ctx);
  for(const cargo of ["master_local","gerente","supervisor"]){
    perfil=cargo;
    for(const veto of [{caixas:false},{"caixas.fechar":false},{caixas:{ver:false}},
      {caixas:{fechar:false}},{caixas:{podeFecharCaixa:false}}]){
      for(const origem of ["permissoesCargo","permissoes","permissoesUsuario"]){
        usuario={permissoes:{caixas:{fechar:true}},[origem]:veto};
        assert.equal(pode("fechar"),false,cargo+" "+origem);
        assert.equal(pode("abrir"),veto.caixas!==false&&veto.caixas?.ver!==false);
      }
    }
    usuario={permissoes:{caixas:{ver:true}}};
    assert.equal(pode("fechar"),true,"sem veto, mantém a política do servidor");
  }
  perfil="financeiro"; usuario={};
  assert.equal(pode("fechar"),false);
  concessaoFinanceiro=true;
  assert.equal(pode("fechar"),true);
  usuario={permissoesCargo:{caixas:{fechar:false}}};
  assert.equal(pode("fechar"),false);
  perfil="auditor";
  assert.equal(pode("fechar"),false);
});

test("ações de Caixas dependem da conferência no servidor e calendário não é bloqueado pelo caixa selecionado",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const overview=source.slice(source.indexOf("  function render() {"),source.indexOf("  async function query("));
  const detail=source.slice(source.indexOf("  function renderDetail(host)"),source.indexOf("  function confirmClosure("));
  assert.match(overview,/disponibilidadeAcoesEquipes\(entries,selected,access\(\)\.perfil,ui\.actionBusy\|\|!estrutura\.caixasChecked,caixasMarcados\)/);
  assert.match(overview,/id="btnAbrirCaixasSelecionadas"[^>]+\$\{acoes\.podeAbrir\?'':'disabled'\}/);
  assert.match(overview,/id="btnFecharCaixasSelecionadas"[^>]+\$\{acoes\.podeFechar\?'':'disabled'\}/);
  assert.match(source,/httpsCallable\('consultarDatasCaixaEquipe'\)/);
  assert.doesNotMatch(detail,/data-cx-open-date \$\{openBox\(box\)\?'disabled':''\}/);
  assert.match(detail,/data-cx-open-date title="Abrir calendário/);
  assert.match(detail,/Calendário de abertura indisponível/);
});

test("no celular, apenas a tabela de equipes vira cartões; tabela de detalhes preserva colunas",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-supervisao.css"),"utf8");
  const mobile=css.slice(css.indexOf("@media(max-width:760px){"));
  assert.match(mobile,/\.cx-overview-scroll tbody\{display:grid/);
  assert.match(mobile,/\.cx-overview-scroll tr\{display:grid/);
  assert.doesNotMatch(mobile,/\.cx-table-scroll tr\{display:grid/);
  assert.match(mobile,/\.cx-details \.cx-table-scroll table\{display:table/);
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/class="cx-table-scroll cx-overview-scroll"/);
  const firebase=JSON.parse(fs.readFileSync(path.join(root,"firebase.json"),"utf8"));
  assert.ok(firebase.hosting.headers.some(x=>x.source==="/css/caixas-supervisao.css"));
});


test("botões de Caixas são liberados ao final da ação, mesmo após atualização da tela",()=>{
  const src=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const overview=src.slice(src.indexOf("  function render() {"),src.indexOf("  async function query("));
  assert.match(overview,/abrirSelecionados\(\);[\s\S]*finally\{if\(contextoCaixas\(\)===contexto\)\{ui\.actionBusy=false;render\(\);\}\}/,
    "abertura deve redesenhar somente após liberar o estado em andamento");
  assert.match(overview,/fecharSelecionados\(new Set\(acoes\.caixasParaFechar\.map\(id\)\)\);[\s\S]*finally\s*\{ui\.actionBusy=false;render\(\);\}/,
    "fechamento deve redesenhar os botões após concluir");
  assert.doesNotThrow(()=>new (require("node:vm").Script)(src),
    "HTML de botões condicionais precisa manter JavaScript sintaticamente válido");
  const detail=src.slice(src.indexOf("  function renderDetail(host)"),src.indexOf("  function confirmClosure("));
  assert.equal((detail.match(/finally\{ui\.actionBusy=false;if\(button\.isConnected\)button\.disabled=false;render\(\);\}/g)||[]).length,1,
    "fechamento individual libera o botão");
  assert.match(src,/reabrirCaixasConfirmados[\s\S]*?finally\{\s*ui\.actionBusy=false;/);
  assert.match(detail,/await reabrirCaixasConfirmados\(\[box\]\)/);
  assert.match(detail,/data-cx-close \$\{ui\.actionBusy\?'disabled':''\}/);
  assert.match(detail,/data-cx-reopen \$\{ui\.actionBusy\?'disabled':''\}/);
});

test("M12: supervisão não inventa R$ 0,00 quando saldo do caixa falta na fonte oficial", () => {
  const vm = require("node:vm");
  const source = fs.readFileSync(path.join(root, "js/modules/caixas-supervisao.js"), "utf8");
  const fim = source.indexOf("  const overview = new Map()");
  assert.ok(fim > 0, "O cálculo de caixas precisa permanecer desacoplável");
  const runtime = { window: {}, console };
  vm.runInNewContext(source.slice(0, fim) + "\n global.modeloEmTeste = model;\n})(window);", runtime);
  const calcular = runtime.window.modeloEmTeste;
  const box = {
    id: "cx-um", clientePlataformaId: "empresa-um",
    vendedorId: "vendedor-um", vendedorAuthUid: "uid-um",
    status: "ABERTO", ativo: true
  };
  const naoRegistrado = calcular(box);
  assert.equal(naoRegistrado.initial, null, "Saldo inicial ausente não é zero");
  assert.equal(naoRegistrado.current, null, "Cache vazio não comprova caixa atual zero");
  assert.equal(naoRegistrado.calculated, null, "Sem saldo inicial não há cálculo válido");
  assert.equal(naoRegistrado.walletInitial, null, "Carteira inicial ausente não é zero");

  const inicialApenas = calcular({...box, saldoInicialCentavos: 12000});
  assert.equal(inicialApenas.initial, 12000);
  assert.equal(inicialApenas.calculated, 12000);
  assert.equal(inicialApenas.current, null, "Valor calculado não substitui saldo persistido");
  const confirmado = calcular({...box, saldoInicialCentavos: 12000, saldoAtualCentavos: 8000});
  assert.equal(confirmado.current, 8000, "Saldo autenticado do caixa deve prevalecer");

  const encerrado = calcular({...box, status: "FECHADO", ativo: false}, {
    closure: {
      caixaId: "cx-um", clientePlataformaId: "empresa-um",
      vendedorAuthUid: "uid-um", caixaInicialCentavos: 12000,
      caixaFinalInformadoCentavos: 9300
    }
  });
  assert.equal(encerrado.initial, 12000);
  assert.equal(encerrado.current, 9300, "Fechamento confirmado é fonte válida");
});

test("M12: total e linhas de supervisão propagam saldo desconhecido sem convertê-lo em zero", () => {
  const source = fs.readFileSync(path.join(root, "js/modules/caixas-supervisao.js"), "utf8");
  assert.match(source, /abertosNaTela\.length!==modelosAbertos\.length/);
  assert.match(source, /cash\(itens\.some\(m=>m\[k\]==null\)\?null:itens\.reduce/);
  assert.match(source, /const cash = v => v == null \? 'Não registrado'/);
});


test("master local: operação pesquisa vendedores em tempo real e preserva seleção durante carregamento",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/\[row\.nome,\.\.\.row\.vendedores\.flatMap/);
  assert.match(source,/querySelector\('\[data-cx-search\]'\)\.oninput/);
  assert.match(source,/if\(estrutura\.loaded\)\{/);
  assert.match(source,/idsPermitidos\.has\(selectedId\)/);
});

test("master local: indicador de caixa atual considera apenas caixas abertos",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/active=history\.filter\(openBox\)/);
  assert.match(source,/latest=active\[0\]\|\|history\[0\]/);
  assert.match(source,/modelosAbertos=entries\.flatMap/);
  assert.match(source,/abertosNaTela\.length!==modelosAbertos\.length/);
});


test("Master Local reconhece vínculos múltiplos, antigos e respeita isolamento da empresa",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  const equipeNomeNormalizado =");
  const end=source.indexOf("  async function carregarEstrutura(",start);
  assert.ok(start>=0&&end>start);
  const ctx={
    text:value=>String(value??"").trim(),
    upper:value=>String(value??"").trim().toUpperCase(),
    id:value=>String(value?.id||value?.docId||""),
    tenantOf:value=>String(value?.clientePlataformaId||value?.tenantId||value?.empresaId||"")
  };
  const helpers=vm.runInNewContext(source.slice(start,end)+";({vendedorPertenceEquipe,vendedorAtivo})",ctx);
  const alfa={id:"alfa",nome:"Equipe Alfa",clientePlataformaId:"tenant-a"};
  const beta={id:"beta",nome:"Equipe Beta",clientePlataformaId:"tenant-a"};
  const seller={id:"v1",tipoUsuario:"vendedor",clientePlataformaId:"tenant-a"};
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipeId:"alfa"},alfa,[alfa,beta]),true);
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipeIds:["alfa","beta"]},beta,[alfa,beta]),true);
  assert.equal(helpers.vendedorPertenceEquipe({...seller}, {...beta,vendedoresIds:["v1"]},[alfa,beta]),true,
    "O vínculo inverso no cadastro oficial da equipe é válido");
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipeId:"alfa"}, {...beta,vendedoresIds:["v1"]},[alfa,beta]),true,
    "Um vendedor pode estar em mais de uma equipe");
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipes:[{id:"beta"}]},beta,[alfa,beta]),true);
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipeNome:"Equipe Álfa"},alfa,[alfa,beta]),true);
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipeId:"beta",equipeNome:"Equipe Alfa"},alfa,[alfa,beta]),false);
  assert.equal(helpers.vendedorPertenceEquipe({...seller,clientePlataformaId:"tenant-b",equipeId:"alfa"},alfa,[alfa,beta]),false);
  assert.equal(helpers.vendedorPertenceEquipe({...seller,equipeNome:"Equipe Alfa"},alfa,[alfa,{...alfa,id:"duplicada"}]),false);
  assert.equal(helpers.vendedorAtivo({...seller,ativo:false}),false);
  assert.equal(helpers.vendedorAtivo({...seller,acessoLiberado:false}),false);
  assert.equal(helpers.vendedorAtivo({...seller,tipoUsuario:"usuario_cliente",cargoNome:"Vendedor"}),true);
});

test("Master Local usa filtros instantâneos e não opera equipes ocultas pela pesquisa",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const render=source.slice(source.indexOf("  function render() {"),source.indexOf("  async function query("));
  assert.match(render,/const allEntries=all\.map\(row=>/);
  assert.match(render,/const entries=searchedEntries\.filter/);
  assert.match(render,/if\(!exibidas\.has\(selectedId\)\)ui\.selected\.delete\(selectedId\)/);
  assert.match(render,/data-cx-status/);
  assert.match(render,/data-cx-team-situation/);
  assert.doesNotMatch(render,/data-cx-quick/);
  assert.match(render,/data-cx-search-clear/);
  assert.match(render,/class="cx-sellers"/);
  assert.match(render,/class="cx-operational-pulse"/);
  assert.match(render,/role="status"/);
});

test("Equipe sem caixa pode abrir calendário já associado à equipe autorizada",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const calendar=fs.readFileSync(path.join(root,"js/caixa-team-date-ui.js"),"utf8");
  assert.match(source,/class="cx-empty-state"/);
  assert.match(source,/Nenhum caixa registrado para esta equipe/);
  assert.match(source,/global\.IntegroCaixaDatas\.abrir\(\{equipeId:ui\.detail\}\)/);
  assert.match(calendar,/async function open\(options = \{\}\)/);
  assert.match(calendar,/teams\.some\(team=>String\(team\.id\)===equipeSolicitada\)/);
  assert.match(calendar,/void load\(\)/);
  assert.match(calendar,/httpsCallable\("consultarDatasCaixaEquipe"\)/);
});

test("Operação adota interface acessível e responsiva sem alterar tabela de detalhes",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-supervisao.css"),"utf8");
  assert.match(css,/\.cx-quickfilters button\.active/);
  assert.match(css,/\.cx-seller-chip\.is-open/);
  assert.match(css,/\.cx-operational-pulse/);
  assert.match(css,/\.cx-empty-state/);
  assert.match(css,/\.cx-details \.cx-table-scroll table\{display:table/);
});


test("Indicadores financeiros não confundem cache ou histórico incompleto com zero confirmado",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const render=source.slice(source.indexOf("  function render() {"),source.indexOf("  async function query("));
  assert.match(render,/const overviewConferido=m=>/);
  assert.match(render,/verifiedBoxes\.has\(id\(caixa\)\)/);
  assert.match(render,/registro\.fingerprint===fingerprint/);
  assert.match(render,/semResumoHistorico:models\.some\(m=>!openBox\(m\.box\).*\.data\?\.closure\)/);
  assert.match(render,/const valorAtual=/);
  assert.match(render,/const indicadorFinanceiro=key=>/);
  assert.match(render,/!totaisConferidos\?'Conferindo…'/);
  assert.match(source,/class="cx-approved-metric cx-approved-current cx-approved-balance"/);
  assert.match(source,/class="cx-approved-metric cx-approved-current cx-approved-balance cx-approved-wallet"/);
  assert.match(source,/cx-approved-sales-total/);
  assert.match(source,/\['saidas','Saídas','receipt_long','cx-approved-expenses cx-approved-saidas'\]/);
  assert.match(source,/valorIndicador\(jornadaFechada\?'final':'current'\)/);
  assert.match(source,/valorIndicador\(key\)/);
  assert.match(source,/valorIndicador\('wallet'\)/);
  assert.match(source,/valorIndicador\('walletInitial'\)/);
  assert.match(source,/class="cx-metric-state">Conferindo…/);
});


test("Abertura da tela Caixas consulta servidor por equipe sem depender apenas do cache",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/async function carregarCaixasServidor\(forcar=false\)/);
  assert.match(source,/query\('caixas','equipeId',text\(row\.id\),text\(row\.id\)\)/);
  assert.match(source,/if\(!atual\(\)\)return/);
  assert.match(source,/result\.caixas\.forEach\(caixa=>\{idsConsultados\.add\(id\(caixa\)\);rememberServerBox\(caixa\);\}\)/);
  assert.match(source,/estrutura\.caixasChecked=!falhas\.length/);
  assert.match(source,/estrutura\.caixasError=falhas\.length/);
  assert.match(source,/if\(estrutura\.loaded&&!estrutura\.loading&&!estrutura\.caixasAttempted\)void carregarCaixasServidor\(\)/);
  assert.match(source,/Situação a confirmar/);
  assert.match(source,/if\(estrutura\.caixasChecked\)unique\(entries\.flatMap/);
});

test("M12: abertura em lote informa a jornada anterior e libera a nova data após o fechamento",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const trecho=source.slice(source.indexOf("  function validarContextoOperacao("),source.indexOf("  function incorporarCaixaFechado("));
  const equipe={id:"norte",nome:"Norte"};
  let caixaAnterior={id:"outubro",equipeId:"norte",clientePlataformaId:"empresa",status:"ABERTO",dataOperacional:"2026-10-31"};
  const novaData="2026-11-25",aberturas=[],confirmacoes=[];
  const ui={context:"empresa|master",selected:new Set(["norte"])};
  const ctx={ui,contextoCaixas:()=>ui.context,tenant:()=>"empresa",tenantOf:b=>b.clientePlataformaId,id:b=>b.id,text:v=>String(v??""),
    upper:v=>String(v??"").toUpperCase(),dateBR:d=>d.split("-").reverse().join("/"),boxDay:b=>b.dataOperacional,
    openBox:b=>b.status==="ABERTO"&&b.ativo!==false,identities:b=>new Set([b.vendedorId]),
    rows:()=>[equipe],podeGerir:()=>true,allowed:()=>true,user:()=>({}),render:()=>{},actionFeedback:()=>{},
    query:async()=>[caixaAnterior],incorporarCaixaFechado:()=>{},global:{
      firebase:{app:()=>({functions:()=>({httpsCallable:()=>async()=>({data:{hoje:novaData,ultimaData:"2026-10-31",
        temCaixaAberto:caixaAnterior.status==="ABERTO",vendedores:[{id:"vendedor",nome:"Vendedor"}]}})})})},
      IntegroCaixa:{registrarAberturaCaixaTransacional:async dados=>{aberturas.push(dados);return {caixaId:"novembro"};}},
      IntegroAberturaCaixa:{executar:async tarefas=>{for(const tarefa of tarefas)await tarefa();return {concluidos:tarefas.length};},
        confirmar:async(_,preparar)=>{const plano=await preparar(()=>false);confirmacoes.push(plano.resumo.join("\n"));return {...plano,motivo:""};}},
      db:{collection:()=>({doc:()=>({get:async()=>({exists:true,id:"novembro",data:()=>({
        equipeId:"norte",clientePlataformaId:"empresa",status:"ABERTO",dataOperacional:novaData,vendedorId:"vendedor"
      })})})})}
    }};
  const {abrir,explicar}=vm.runInNewContext(trecho+"({abrir:abrirSelecionados,explicar:explicarBloqueioAbertura})",ctx);
  await assert.rejects(abrir(),/Norte: Há caixa em aberto em 31\/10\/2026\. Feche o caixa anterior/);
  assert.equal(aberturas.length,0);
  assert.match(await explicar("norte","2026-10-31"),/Já existe caixa aberto para 31\/10\/2026/);
  caixaAnterior={...caixaAnterior,ativo:false};
  assert.match(await explicar("norte",novaData),/inconsistência em 31\/10\/2026/);
  caixaAnterior={...caixaAnterior,status:"FECHADO"};
  assert.equal((await abrir()).abertos,1);
  assert.equal(aberturas[0].dataOperacional,novaData);
  assert.match(confirmacoes[0],/Norte · 25\/11\/2026 — Vendedor/);
});

test("Caixas incorpora fechamento vindo de outra sessão depois do snapshot confirmado",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const helpers=source.slice(source.indexOf("  const verifiedBoxes ="),source.indexOf("  function teamBoxes("));
  const open={id:"norte",equipeId:"eq-norte",clientePlataformaId:"empresa",status:"ABERTO",ativo:true,atualizadoEm:100};
  const ui={context:"empresa|master",box:"",history:[open]};
  const estrutura={caixasChecked:true,caixasIds:new Set()};
  const overview=new Map([["norte",{data:{}}]]);
  let entregar,cancelou=0,renderizou=0,visivel=true;
  const context={ui,estrutura,overview,id:box=>box.id,text:v=>String(v??""),
    tenantOf:v=>v.clientePlataformaId,tenant:()=>"empresa",allowed:()=>true,
    upper:v=>String(v??"").toUpperCase(),openBox:b=>b.status==="ABERTO"&&b.ativo,
    render:()=>{renderizou++;},global:{
      document:{getElementById:()=>({classList:{contains:()=>visivel}})},
      db:{collection:()=>({doc:()=>({onSnapshot(options,next){
        assert.equal(options.includeMetadataChanges,true);
        entregar=next;
        return ()=>cancelou++;
      }})})}
    }};
  const api=vm.runInNewContext(helpers+"\n;({rememberServerBox,observarFechamentos,verifiedBoxes})",context);
  api.rememberServerBox(open);
  api.observarFechamentos();
  const fechado={...open,status:"FECHADO",ativo:false,atualizadoEm:200,saldoAtualCentavos:1869100};
  const snapshot=(metadata,data=fechado)=>({id:"norte",exists:true,metadata,data:()=>data});
  entregar(snapshot({fromCache:true,hasPendingWrites:false}));
  entregar(snapshot({fromCache:false,hasPendingWrites:true}));
  entregar(snapshot({fromCache:false,hasPendingWrites:false},{...fechado,equipeId:"outra"}));
  assert.equal(api.verifiedBoxes.get("norte").status,"ABERTO");
  assert.equal(renderizou,0);
  entregar(snapshot({fromCache:false,hasPendingWrites:false}));
  assert.equal(api.verifiedBoxes.get("norte").status,"FECHADO");
  assert.equal(ui.history[0].status,"FECHADO");
  assert.equal(overview.has("norte"),false);
  assert.equal(renderizou,1);
  visivel=false;
  api.observarFechamentos();
  assert.equal(cancelou,1);
});

test("Fechamento em lote exige dinheiro físico informado separadamente e revalidação transacional",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/function confirmarFechamentoEmLote\(preparados,pendencias\)/);
  assert.match(source,/const conferencia=await confirmarFechamentoEmLote\(preparados,pendencias\)/);
  assert.match(source,/valorInformadoCentavos:conferencia\.valores\.get\(id\(box\)\)/);
  assert.doesNotMatch(source,/valorInformadoCentavos:snapshot\.caixaFinalEsperadoCentavos/);
  assert.match(source,/if\(\(pendencias\|\|divergiu\)&&!motivo\)/);
  assert.match(source,/Number\.isSafeInteger\(centavos\)/);
  assert.match(source,/registrarFechamentoCaixaTransacional/);
  assert.match(source,/get\(\{source:'server'\}\)/);
  assert.match(source,/name="actual-\$\{i\}".*required/);
  assert.doesNotMatch(source,/name="actual-\$\{i\}"[\s\S]{0,100}value="\$\{/);
});

test("Conferência em lote recusa valor ausente e divergência sem justificativa",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const begin=source.indexOf("  function confirmarFechamentoEmLote(");
  const end=source.indexOf("  async function fecharSelecionados(",begin);
  assert.ok(begin>0&&end>begin);
  const input={value:"",focus(){this.focused=true}};
  const reason={value:"",focus(){this.focused=true}};
  const error={textContent:""};
  const form={onsubmit:null};
  const cancel={onclick:null};
  const dialog={
    innerHTML:"",id:"",className:"",setAttribute(){},showModal(){this.open=true},
    close(){this.open=false},remove(){this.removed=true},addEventListener(){},
    querySelector(sel){
      if(sel==='form')return form;
      if(sel==='[data-cx-cancel]')return cancel;
      if(sel==='[data-cx-bulk-error]')return error;
      if(sel==='[name="actual-0"]')return input;
      if(sel==='[name="reason"]')return reason;
      return null;
    }
  };
  const mockGlobal={document:{getElementById(){return null},createElement(){return dialog},body:{appendChild(){}}}};
  const ctx={global:mockGlobal,id:v=>v.id,text:v=>String(v??"").trim(),esc:v=>String(v),
    dateBR:()=> "21/11/2026",boxDay:()=> "2026-11-21",cash:v=>String(v)};
  const fn=vm.runInNewContext(source.slice(begin,end)+";confirmarFechamentoEmLote",ctx);
  const promise=fn([{box:{id:"cx-1",vendedorNome:"Vendedor A"},snapshot:{caixaFinalEsperadoCentavos:10000}}],1);
  assert.equal(dialog.open,true);
  form.onsubmit({preventDefault(){}});
  assert.match(error.textContent,/valor físico válido/);
  input.value="90.00";
  form.onsubmit({preventDefault(){}});
  assert.match(error.textContent,/justificativa é obrigatória/);
  reason.value="Divergência física conferida na presença do gerente";
  form.onsubmit({preventDefault(){}});
  const confirmed=await promise;
  assert.equal(confirmed.valores.get("cx-1"),9000);
  assert.equal(confirmed.motivo,reason.value);
  assert.equal(dialog.removed,true);
});


test("Caixas antigos ausentes da consulta do servidor não reaparecem pelo cache",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/const idsConsultados=new Set\(\)/);
  assert.match(source,/idsConsultados\.add\(id\(caixa\)\)/);
  assert.match(source,/verifiedBoxes\.delete\(key\);overview\.delete\(key\)/);
  assert.match(source,/estrutura\.caixasIds=idsConsultados/);
  assert.match(source,/!estrutura\.caixasChecked\|\|estrutura\.caixasIds\.has\(id\(b\)\)/);
  assert.match(source,/disponibilidadeAcoesEquipes\(entries,selected,access\(\)\.perfil,ui\.actionBusy\|\|!estrutura\.caixasChecked,caixasMarcados\)/);
});


test("Troca de empresa ou usuário interrompe novas transações financeiras do Master Local",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function validarContextoOperacao(");
  const end=source.indexOf("  async function abrirSelecionados(",start);
  assert.ok(start>0&&end>start);
  const context={ui:{context:"empresa-1|usuario-1|master_local"},tenant:()=>"empresa-1",allowed:()=>true};
  const verificar=vm.runInNewContext(source.slice(start,end)+";validarContextoOperacao",context);
  assert.doesNotThrow(()=>verificar("empresa-1|usuario-1|master_local","empresa-1"));
  context.ui.context="empresa-2|usuario-2|master_local";
  assert.throws(()=>verificar("empresa-1|usuario-1|master_local","empresa-1"),/empresa ou o usuário mudou/);
  assert.match(source,/validarContextoOperacao\(contextoOperacao,tenantOperacao\)/);
  assert.match(source,/const tarefas=propostas\.map\(proposta=>async\(\)=>\{\s*validarAbertura/);
  assert.match(source,/for\(const \{box,snapshot\} of preparados\) \{\s*try \{\s*validarContextoOperacao/);
});


test("Caixas mobile remove sino do cabeçalho global sem remover notificações do menu",()=>{
  assert.doesNotMatch(html,/id="integroNotificationButton"/);
  assert.doesNotMatch(html,/<div class="integro-global-header" aria-label="Ações rápidas">/);
  assert.match(html,/js\/unified-navigation\.js/);
  assert.match(html,/js\/modules\/caixas-supervisao\.js\?v=20261127-caixas-status-nome-v5/);
  assert.match(html,/css\/caixas-layout-aprovado\.css\?v=20261127-caixas-status-nome-v5/);
  const calendar=fs.readFileSync(path.join(root,"js/caixa-team-date-ui.js"),"utf8");
  assert.doesNotMatch(calendar,/className = "primary-btn caixa-date-trigger"/);
  assert.doesNotMatch(calendar,/new MutationObserver\(schedule\)/);
});

test("Cabeçalho de Caixas concentra a situação das equipes dentro de Filtros",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function render() {"),end=source.indexOf("  async function query(",start);
  const overview=source.slice(start,end);
  const header=overview.indexOf('<header class="cx-head cx-approved-head">');
  const search=overview.indexOf('<div class="cx-query-row">');
  const actions=overview.indexOf('<footer class="cx-footer">');
  const filters=overview.indexOf('<details class="cx-filter-options"');
  const situation=overview.indexOf('data-cx-team-situation=');
  const filtersEnd=overview.indexOf('</details>',filters);
  const cards=overview.indexOf('class="cx-box-grid"');
  assert.ok(header>0&&header<search&&search<filters&&filters<situation&&situation<filtersEnd&&filtersEnd<actions&&actions<cards);
  assert.doesNotMatch(overview,/class="cx-team-tabs"/);
  assert.doesNotMatch(overview, /<div class="cx-stats">/);
  assert.match(overview,/class="cx-actions-dropdown"/);
  assert.match(overview,/data-cx-open-date-from-actions/);
  assert.match(overview,/data-cx-select-all-teams/);
  assert.match(overview,/data-cx-select-open-boxes/);
  assert.match(overview,/data-cx-clear-marks/);
  assert.match(overview,/data-cx-refresh/);
});

test("Cartões de caixas no mobile permitem seleção individual e abrem o documento correto",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function renderCardsCaixa("),end=source.indexOf("  function render() {",start);
  assert.ok(start>0&&end>start);
  const functions=vm.runInNewContext(source.slice(start,end)+";renderCardsCaixa",{
    rotulosSituacaoCaixa,caixaFechado,esc:v=>String(v??""),text:v=>String(v??"").trim(),id:v=>String(v?.id||""),
    openBox:box=>box.status==="ABERTO"&&box.ativo!==false,
    badge:box=>"<span>"+box.status+"</span>",
    dateBR:v=>v==="2026-11-21"?"21/11/2026":"—",
    boxDay:box=>box.dataOperacional,
    cash:v=>String(v),num:v=>Number(v)||0,
    upper:v=>String(v??"").toUpperCase(),podeGerir:()=>false,
    dateTime:()=>"—",estrutura:{caixasChecked:true,caixasIds:new Set()},
    ui:{selected:new Set(),selectedBoxes:new Set(["cx-001"]),expandedTeams:new Set(),summaryExpandedTeams:new Set()}
  });
  const cards=functions([{
    row:{id:"equipe-1",nome:"Equipe Norte",ativa:true,vendedores:[{id:"v-1",nome:"Vendedor Um"}]},
    history:[{id:"cx-001",status:"ABERTO",vendedorId:"v-1",dataOperacional:"2026-11-21"}],
    latest:{id:"cx-001",dataOperacional:"2026-11-21"},
    avisos:[],
    models:[{box:{id:"cx-001",status:"ABERTO",vendedorNome:"Vendedor Um",vendedorId:"v-1",
      dataOperacional:"2026-11-21"},current:120000,wallet:800000,received:12000,loans:23000,expenses:5000}]
  }],()=>true);
  assert.match(cards,/data-cx-open-box="cx-001"/);
  assert.match(cards,/data-cx-team="equipe-1"/);
  assert.match(cards,/data-cx-select-box="cx-001"/);
  assert.match(cards,/data-cx-card-team="equipe-1"/);
  assert.match(cards,/data-cx-open="equipe-1">Abrir equipe<\/button>/);
  assert.doesNotMatch(cards,/class="cx-team-day-detail"/);
  assert.match(cards,/data-cx-members="equipe-1"/);
  assert.match(cards,/class="cx-team-members cx-team-members-extra"/);
  assert.doesNotMatch(cards,/data-cx-members="equipe-1" open/,"vendedores recolhidos ao iniciar");
  assert.match(cards,/checked/);
  const mobile=fs.readFileSync(path.join(root,"css/caixas-supervisao.css"),"utf8");
  assert.match(mobile,/\[data-caixas-supervisao\] \.cx-box-grid\{display:grid/);
  assert.match(mobile,/\[data-caixas-supervisao\] \.cx-overview-scroll\{display:none!important/);
});

test("Fechamento em lote respeita caixa selecionado em vez de fechar toda equipe",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/selectedBoxes:new Set\(\)/);
  assert.match(source,/function fecharSelecionados\(caixaIdsSelecionados\)/);
  assert.match(source,/fecharSelecionados\(new Set\(acoes\.caixasParaFechar\.map\(id\)\)\)/);
  assert.match(source,/openBox\(box\)&&tenantOf\(box\)===tenant\(\)&&caixaIdsSelecionados\.has\(id\(box\)\)/);
  assert.match(source,/async function open\(teamId, boxId = '', jornada = ''\)/);
  assert.match(source,/ui\.teamDay=ui\.history\.some[\s\S]*?boxDay\(ui\.history\.find\(openBox\)\|\|ui\.history\[0\]\)/);
  assert.match(source,/if\(!solicitado\)\{ui\.box='';ui\.loading=false;render\(\);return;\}/);
  assert.match(source,/ui\.box=solicitado/);
});


test("Filtro global não injeta Buscar/Filtros redundantes no módulo Caixas",()=>{
  const shared=fs.readFileSync(path.join(root,"js/integro-filter-drawer.js"),"utf8");
  assert.match(shared,/!el\.closest\('\[data-caixas-supervisao\]'\)/);
  assert.match(shared,/if\(field\.closest\('\[data-caixas-supervisao\]'\)\)return/);
  assert.match(html,/js\/integro-filter-drawer\.js\?v=20261121-caixas-mobile-v2/);
  const modulo=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(modulo,/data-cx-search/);
  assert.match(modulo,/class="cx-filter-options"/);
});


test("Master Local apresenta uma jornada por equipe e filtro de situação ativo por padrão",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/equipesFiltro:'ativas'/);
  assert.match(source,/function equipeAtiva\(e\)/);
  assert.match(source,/function rows\(incluirInativas=false\)/);
  assert.match(source,/const todasEquipes=rows\(true\)/);
  assert.match(source,/const totalInativas=todasEquipes.length-totalAtivas/);
  assert.match(source,/data-cx-team-situation/);
  assert.match(source,/Ativas',totalAtivas/);
  assert.match(source,/Inativas',totalInativas/);
  assert.match(source,/Todas',todasEquipes.length/);
  assert.match(source,/class="cx-team-day-card/);
  assert.match(source,/const status=estrutura\.caixasChecked&&boxes\.every\(b=>verifiedBoxes\.has\(id\(b\)\)\)/);
  assert.match(source,/const teams=rows\(true\)\.filter/);
  assert.match(source,/const equipes=rows\(\)\.filter/);
  assert.match(source,/const overviewConferido=m=>/);
  assert.match(source,/class="cx-team-status-date"/);
  assert.match(source,/<small>Data:<\/small>/);
  assert.match(source,/Situação:/);
  assert.match(source,/Caixas no histórico/);
});

test("Reabertura é apenas individual e no backend exige motivo e último caixa",()=>{
  const client=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const backend=fs.readFileSync(path.join(root,"functions/box-lifecycle.js"),"utf8");
  assert.match(client,/data-cx-reopen/);
  assert.doesNotMatch(client,/btnReabrirCaixasSelecionados/);
  assert.match(backend,/Somente o caixa mais recente pode ser reaberto/);
  assert.match(backend,/Reabertura exige um responsável autorizado e motivo/);
  assert.match(backend,/Já existe outro caixa aberto/);
  assert.match(backend,/Reative a equipe antes de reabrir seu caixa/);
});

test("Backend impede abertura em equipes inativas e mantém travas entre dias",()=>{
  const backend=fs.readFileSync(path.join(root,"functions/box-lifecycle.js"),"utf8");
  assert.match(backend,/Equipe inativa ou bloqueada não pode iniciar nova jornada de caixa/);
  assert.match(backend,/Equipe inativa não pode iniciar jornada de caixa/);
  assert.match(backend,/Feche os caixas abertos da equipe antes de abrir outro dia/);
  assert.match(backend,/if \(latest === day && !teamBoxes\.some/);
  assert.match(backend,/A jornada desta equipe já foi encerrada nessa data\. Abra apenas no dia seguinte/);
  assert.match(backend,/Já existe caixa nessa data\. Apenas o mais recente pode ser reaberto/);
  assert.match(backend,/Existem múltiplos caixas abertos para o mesmo vendedor/);
  assert.match(backend,/if\(equipeSolicitada && equipeSolicitada!==teamId\)/);
  assert.match(backend,/Equipe solicitada não corresponde à equipe operacional do vendedor/);
});

test("Financeiro participa da abertura e fechamento com permissões, sem reabertura automática",()=>{
  const backend=fs.readFileSync(path.join(root,"functions/box-lifecycle.js"),"utf8");
  const client=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const calendar=fs.readFileSync(path.join(root,"js/caixa-team-date-ui.js"),"utf8");
  const acl=fs.readFileSync(path.join(root,"js/services/access-control.js"),"utf8");
  assert.match(backend,/if\(action==="reabrir"\)/);
  assert.match(backend,/Reabertura exige autorização específica do Financeiro/);
  assert.match(backend,/exigirPermissao\(who,"abrir"\)/);
  assert.match(client,/global\.IntegroAcesso\?\.pode\?\.\(user\(\),'caixas\.'\+acao/);
  assert.match(calendar,/perfil==="financeiro" && global\.IntegroAcesso\?\.pode/);
  assert.match(acl,/financeiro: \[[\s\S]*"caixas\.abrir", "caixas\.fechar"/);
});


test("Equipe abre jornada consolidada antes dos subcaixas individuais",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function renderTeamDay(");
  const end=source.indexOf("  function renderDetail(",start);
  assert.ok(start>0&&end>start);
  const detail=source.slice(start,end);
  assert.match(source,/if\s*\(ui\.detail\) \{if\(!ui\.box&&!ui\.error\)renderTeamDay\(host\);else renderDetail\(host\)/);
  assert.match(detail,/rows\(true\)\.find/);
  assert.match(detail,/<label>Caixas<select data-cx-team-day/);
  assert.match(detail,/optgroup label="Caixas individuais dos vendedores"/);
  assert.match(detail,/data-av-context-title="\$\{esc\(row.nome\)\}"/);
  assert.match(detail,/class="cx-team-action-menu"/);
  assert.match(detail,/Caixa inicial/);
  assert.match(detail,/encerrada\?'Caixa final':'Caixa atual'/);
  assert.match(detail,/Recolhido/);
  assert.match(detail,/Ingressos/);
  assert.match(detail,/Gastos/);
  assert.match(detail,/Retiros/);
  assert.match(detail,/Detalhes da jornada/);
  assert.match(detail,/class="cx-team-detail-metrics cx-team-primary-metrics"/);
  assert.match(detail,/class="cx-detail-accordion" data-cx-team-records/);
  assert.match(detail,/data-cx-accordion-content/);
  assert.match(detail,/Carteira da equipe/);
  assert.match(detail,/Desempenho de cobranças/);
  assert.match(detail,/data-cx-team-records/);
  assert.match(detail,/Clientes da jornada/);
  assert.doesNotMatch(detail,/Caixas dos vendedores/);
  assert.match(detail,/linkIndicadorJornada\('saldo'/);
  assert.match(detail,/data-cx-team-box/);
  assert.match(detail,/data-cx-team-close/);
  assert.match(detail,/const confirmado=estrutura\.caixasChecked&&items\.every/);
  assert.match(detail,/if\(estrutura\.caixasChecked\)boxes\.forEach\(box=>loadOverview\(box,true\)\)/);
  assert.match(source,/const podeAbrir=!ui\.loading&&row\.ativa&&podeGerir\('abrir'\)/);
});


test("Equipe com caixa ABERTO inativo ou divergente não aparece falsamente encerrada",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const codigo=source.slice(source.indexOf("  const openBox ="),source.indexOf("  function day("));
  const classificar=vm.runInNewContext(codigo+"estadoCaixasDoDia",{upper:v=>String(v??"").toUpperCase()});
  assert.equal(classificar([{status:"ABERTO",ativo:false}]),"CONFERENCIA");
  assert.equal(classificar([{status:"FECHADO"},{status:"DIVERGENTE"}]),"CONFERENCIA");
  assert.equal(classificar([{status:"FECHADO"},{status:"REABERTO",dataOperacional:"2026-10-31"}]),"PARCIAL");
  assert.equal(classificar([{status:"FECHADA"}]),"FECHADO");
  assert.equal(classificar([{status:"DIVERGENTE",ativo:false,fechado:true,divergenciaAceita:true,statusTratamentoDivergencia:"ACEITA",tratamentoDivergenciaId:"tratamento1"},{status:"FECHADO"}]),"FECHADO");
  assert.equal(classificar([{status:"DIVERGENTE",ativo:false,fechado:true,divergenciaAceita:true}]),"CONFERENCIA");
  assert.equal(classificar([{status:"FECHADO"},{status:"FECHADO",ativo:false}]),"FECHADO");
  assert.equal(classificar([{status:"ABERTO",ativo:true}]),"ABERTO");
  assert.equal(classificar([]),"");
  assert.ok(source.includes("estadoCaixasDoDia(boxes)"));
});

test("Layout aprovado: Caixas sem dashboard no topo, com barra única e cartões financeiros",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const overview=source.slice(source.indexOf("  function render() {"),source.indexOf("  async function query("));
  const title=overview.indexOf('<header class="cx-head cx-approved-head">');
  const query=overview.indexOf('class="cx-query-row"');
  const actions=overview.indexOf('<footer class="cx-footer">');
  const teamList=overview.indexOf('class="cx-box-grid"');
  assert.ok(title>=0&&title<query&&query<actions&&actions<teamList);
  assert.doesNotMatch(overview,/<div class="cx-stats">/);
  assert.match(source,/expandedTeams:new Set\(\)/);
  assert.match(source,/data-cx-members/);
  assert.match(source,/data-cx-team-card-menu|class="cx-team-card-menu"/);
  assert.match(source,/data-cx-order/);
  assert.match(css,/\.cx-approved-current/);
  assert.match(css,/\.cx-approved-team \.cx-approved-balances\{\s*display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/\.cx-approved-team \.cx-approved-movements\{\s*display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/\.cx-approved-sales/);
  assert.match(css,/\.cx-approved-expenses/);
  assert.match(css,/\.cx-box-grid\{\s*display:grid!important;grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(css,/@media\(max-width:760px\)\{\s*#caixas \[data-caixas-supervisao\] \.cx-approved-movements\{\s*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/@media\(max-width:760px\)/);
  assert.match(css,/@container caixa-jornada \(max-width:750px\)\{\s*#caixas \[data-caixas-supervisao\] \.cx-approved-metrics\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/\.cx-overview-scroll\{display:none!important/);
});

test("Busca sem resultados direciona para os filtros de equipe",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const css=fs.readFileSync(path.join(root,"css/caixas-supervisao.css"),"utf8");
  assert.match(source,/class="cx-mobile-empty"/);
  assert.match(source,/Nenhuma equipe ativa encontrada/);
  assert.match(source,/Nenhuma equipe inativa encontrada/);
  assert.match(source,/data-cx-open-filters>Abrir filtros/);
  assert.match(source,/ui\.filtersOpen=true;filters\.open=true/);
  assert.match(css,/\.cx-mobile-empty\{display:grid/);
});


test("Indicadores de equipe no layout aprovado são obtidos de caixas verificados, sem valores fictícios",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function renderCardsCaixa(");
  const end=source.indexOf("  function render() {",start);
  const context={
    Intl,Date,rotulosSituacaoCaixa,caixaFechado,esc:v=>String(v??""),text:v=>String(v??"").trim(),id:v=>String(v?.id||""),
    boxDay:box=>box.dataOperacional,dateBR:v=>v,
    openBox:box=>box.status==="ABERTO",upper:v=>String(v??"").toUpperCase(),
    num:v=>Number(v)||0,cash:v=>"T"+v,podeGerir:()=>false,
    dateTime:v=>v ? "24/11/2026, 09:30" : "—",
    estrutura:{caixasChecked:true,caixasIds:new Set(["box-1","box-2","antigo"]),caixasSincronizadosEm:1},
    ui:{selected:new Set(),selectedBoxes:new Set(),expandedTeams:new Set(),summaryExpandedTeams:new Set()}
  };
  const renderCards=vm.runInNewContext(source.slice(start,end)+";renderCardsCaixa",context);
  const box={id:"box-1",equipeId:"team-1",status:"ABERTO",dataOperacional:"2026-10-31",vendedorNome:"Vendedor Norte"};
  const box2={...box,id:"box-2"};
  const antigo={...box,id:"antigo",status:"FECHADO",dataOperacional:"2026-10-30"};
  const caixa={box,current:1234500,initial:1100000,wallet:2400000,walletInitial:2000000,loans:1850000,newSales:1500000,renewedSales:350000,expenses:614500,received:42000,
    collected:8000,income:10000,withdrawals:20000,expected:56000,clients:10,visited:5};
  const entry={
    row:{id:"team-1",nome:"Norte",ativa:true,vendedores:[{id:"v-1",nome:"Vendedor Norte"}]},
    latest:box,history:[box,box2,antigo,{id:"cache",equipeId:"team-1",status:"FECHADO"}],avisos:[],status:"ABERTO",
    models:[caixa,{...caixa,box:box2,current:0,initial:0,wallet:100000,walletInitial:50000,loans:0,newSales:0,renewedSales:0,expenses:0,received:0,
      collected:0,income:0,withdrawals:0,expected:12000,clients:2,visited:2}]
  };
  const cards=renderCards([entry],()=>true);
  const misto=renderCards([{...entry,status:"PARCIAL",models:[
    {...caixa,box:{...box,vendedorNome:"VENDEDOR"},current:40000},
    {...caixa,box:{...box2,status:"FECHADO",vendedorNome:"Gustavo"},current:25000,final:25000}
  ]}],()=>true);
  assert.match(misto,/aria-label="Parcial"/);
  assert.match(misto,/Aberto \(1\): VENDEDOR · Fechado \(1\): Gustavo/);
  assert.match(misto,/Caixa Atual<\/small>\s*<strong>T40000<\/strong>/);
  assert.doesNotMatch(misto,/Caixa Atual<\/small>\s*<strong>T65000/);
  assert.match(misto,/Gustavo<\/strong><small>Caixa fechado/);

  assert.match(cards,/Caixa Atual/);
  assert.match(cards,/Vendas/);
  assert.match(cards,/Gastos/);
  assert.match(cards,/T1234500/);
  assert.match(cards,/T1850000/);
  assert.match(cards,/T614500/);
  assert.match(cards,/<small>Recolhido<\/small>\s*<strong>T42000<\/strong>/);
  assert.match(cards,/<small>Caixa inicial<\/small>\s*<strong>T1100000<\/strong>/);
  assert.match(cards,/<small>Novas<\/small><strong>T1500000<\/strong>/);
  assert.match(cards,/<small>Renovações<\/small><strong>T350000<\/strong>/);
  assert.match(cards,/class="cx-team-name-link" href="#caixas" data-cx-open="team-1"/);
  assert.doesNotMatch(cards,/class="cx-team-detail-action"/);
  assert.equal((cards.match(/<small>Vendas<\/small>/g)||[]).length,1);
  assert.match(cards,/<small>Carteira atual<\/small>\s*<strong>T2500000<\/strong>/);
  assert.match(cards,/<small>Carteira inicial<\/small>\s*<strong>T2050000<\/strong>/);
  assert.doesNotMatch(cards,/<small>Caixa final<\/small>/);
  assert.doesNotMatch(cards,/class="cx-team-day-detail"/);
  assert.ok(cards.indexOf("<small>Vendas</small>")<cards.indexOf("<small>Recolhido</small>")&&cards.indexOf("<small>Recolhido</small>")<cards.indexOf("<small>Ingressos</small>")&&cards.indexOf("<small>Ingressos</small>")<cards.indexOf("<small>Gastos</small>")&&cards.indexOf("<small>Gastos</small>")<cards.indexOf("<small>Retiros</small>"));
  assert.match(cards,/<small>Ingressos<\/small>\s*<strong>T10000<\/strong>/);
  assert.match(cards,/<small>Retiros<\/small>\s*<strong>T20000<\/strong>/);
  assert.match(cards,/<small>Data:<\/small><strong>2026-10-31<\/strong>[\s\S]*<small>Caixas no histórico<\/small><strong>3<\/strong>/);
  assert.doesNotMatch(cards,/cx-team-open-date|Movimentações da jornada|<small>Na jornada<\/small>/);
  const jornadaVazia=renderCards([{...entry,latest:undefined,history:[],models:[],status:""}],()=>true);
  assert.match(jornadaVazia,/<small>Data:<\/small><strong>—<\/strong>/);
  assert.match(cards,/<small>Última sincronização<\/small><strong>24\/11\/2026, 09:30<\/strong>/);
  assert.doesNotMatch(cards,/<progress|<small>Recolhimentos<\/small>/);
  assert.match(cards,/cx-approved-inflow/);
  assert.match(cards,/cx-approved-sales-total/);
  assert.match(cards,/cx-approved-expenses/);
  assert.match(cards,/cx-approved-saidas/);
  assert.doesNotMatch(cards,/class="cx-approved-metric cx-approved-withdrawals"/);
  assert.match(cards,/<small>Saídas<\/small>\s*<strong>T634500<\/strong>/);
  assert.match(cards,/<small>Pretendido<\/small><strong>T68000<\/strong>/);
  const semPrevisto=renderCards([{...entry,models:[{...caixa,expected:null}]}],()=>true);
  assert.match(semPrevisto,/<small>Pretendido<\/small><strong class="cx-metric-state">Não registrado<\/strong>/);
  const semRetiro=renderCards([{...entry,models:[{...caixa,withdrawals:null}]}],()=>true);
  assert.match(semRetiro,/<small>Saídas<\/small>\s*<strong class="cx-metric-state">Não registrado<\/strong>/);
  assert.match(cards,/cx-approved-income/);
  const legado=renderCards([{...entry,latest:antigo,history:[antigo],
    models:[{...caixa,box:antigo,fechamento:{totalVendasCentavos:1850000}}]}],()=>true);
  assert.match(legado,/<small>Vendas<\/small>\s*<strong>T1850000<\/strong>/);
  assert.match(legado,/<small>Recolhido<\/small>\s*<strong class="cx-metric-state">Não registrado<\/strong>/);
  assert.doesNotMatch(legado,/<small>Recolhimentos<\/small>/);
  assert.doesNotMatch(renderCards([entry],()=>false),/T42000|T8000/);
  const fechado={...box,status:"FECHADO"};
  const encerrado=renderCards([{...entry,latest:fechado,history:[fechado,{...antigo,status:"DIVERGENTE"}],status:"FECHADO",
    models:[{...caixa,box:fechado,final:1200000,clients:null,visited:null}]}],()=>true);
  assert.match(encerrado,/aria-label="Fechado"/);
  assert.match(encerrado,/<small>Caixa final<\/small>\s*<strong>T1200000<\/strong>/);
  assert.match(encerrado,/<small>Carteira final<\/small>\s*<strong>T2400000<\/strong>/);
  assert.doesNotMatch(encerrado,/<progress/);
  const divergente={...box,status:"DIVERGENTE"};
  const emConferencia=renderCards([{...entry,latest:divergente,history:[divergente],status:"CONFERENCIA",
    models:[{...caixa,box:divergente}]}],()=>true);
  assert.match(emConferencia,/aria-label="Em conferência"/);
  assert.doesNotMatch(emConferencia,/<small>Caixa final<\/small>/);
  const semCarteira=renderCards([{...entry,models:[{...caixa,wallet:null,walletInitial:null}]}],()=>true);
  assert.match(semCarteira,/<small>Carteira atual<\/small>\s*<strong class="cx-metric-state">Não registrado<\/strong>/);
  assert.match(semCarteira,/<small>Carteira inicial<\/small>\s*<strong class="cx-metric-state">Não registrado<\/strong>/);
  assert.match(cards,/aria-label="Aberto"/);
  const selecaoEquipe=cards.indexOf('data-caixas-equipe="team-1"');
  const tituloEquipe=cards.indexOf('class="cx-team-name-link"');
  const statusEquipe=cards.indexOf('class="cx-team-day-status is-open"');
  const resumoEquipe=cards.indexOf('class="cx-team-head-meta-item cx-team-sync"');
  assert.ok(selecaoEquipe>=0&&tituloEquipe>selecaoEquipe&&statusEquipe>tituloEquipe&&resumoEquipe>statusEquipe,
    "Nome ao lado da seleção; status antes da data e metadados");
  assert.ok(statusEquipe<cards.indexOf('class="cx-team-head-meta-item cx-team-date"'));
  assert.match(cards,/data-cx-card-menu/);
  assert.match(cards,/data-cx-open="team-1"/);
  assert.match(cards,/data-caixas-equipe="team-1"/);
  assert.doesNotMatch(cards,/R\$ 18\.420,00/);
});


test("Caixas mobile preserva identidade sem sobrepor menu, e reduz altura dos componentes",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  assert.match(css,/height:66px!important;min-height:66px!important;max-height:66px!important/);
  assert.match(css,/margin-left:0!important;gap:0!important/);
  assert.match(css,/width:100vw!important;max-width:none!important/);
  assert.match(css,/\.cx-brand-wordmark\{\s*display:none!important/);
  assert.match(css,/min-height:82px!important/);
  assert.match(css,/min-height:52px!important/);
  assert.match(css,/width:43px!important;height:43px!important/);
  assert.match(css,/\.cx-approved-head::after\{width:34px!important\}/);
  assert.match(css,/\.cx-approved-metric\{\s*box-sizing:border-box!important;min-height:62px!important/);
  assert.match(css,/\.cx-approved-current\{\s*min-height:70px!important/);
  assert.match(css,/\.cx-team-day-detail\{\s*min-height:43px!important/);
  assert.match(css,/\.cx-team-select \.material-symbols-rounded\{opacity:0\}/);
  assert.match(css,/\.cx-team-select:has\(input:checked\) \.material-symbols-rounded\{opacity:1\}/);
  assert.match(html,/css\/caixas-layout-aprovado\.css\?v=20261127-caixas-status-nome-v5/);
  assert.match(html,/js\/modules\/caixas-supervisao\.js\?v=20261127-caixas-status-nome-v5/);
});

test("Caixa aberto de data anterior usa o mesmo rótulo no desktop e no mobile",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const begin=source.indexOf("  function renderCardsCaixa(");
  const end=source.indexOf("  function render() {",begin);
  assert.ok(begin>0&&end>begin);
  const context={
    Intl,Date,rotulosSituacaoCaixa,caixaFechado,esc:v=>String(v??""),text:v=>String(v??"").trim(),
    id:v=>String(v?.id||""),boxDay:box=>box.dataOperacional,
    dateBR:v=>v,openBox:box=>box.status==="ABERTO",
    upper:v=>String(v??"").toUpperCase(),
    num:v=>Number(v)||0,cash:v=>String(v),podeGerir:()=>false,
    dateTime:()=>"—",estrutura:{caixasChecked:true,caixasIds:new Set()},
    ui:{selected:new Set(),selectedBoxes:new Set(),expandedTeams:new Set(),summaryExpandedTeams:new Set()}
  };
  const render=vm.runInNewContext(source.slice(begin,end)+";renderCardsCaixa",context);
  const box={id:"cx1",status:"ABERTO",dataOperacional:"2026-10-31",vendedorNome:"Norte"};
  const htmlCard=render([{
    row:{id:"equipe-norte",nome:"Norte",ativa:true,vendedores:[]},
    latest:box,history:[box],models:[{box,current:100,loans:0,expenses:0}],avisos:[],status:"ABERTO"
  }],()=>true);
  assert.match(htmlCard,/aria-label="Aberto"/);
  assert.doesNotMatch(htmlCard,/PENDENTE DE FECHAMENTO|cx-status-mobile/);
  assert.match(htmlCard,/data-cx-summary-expanded="false"/);
  assert.doesNotMatch(htmlCard,/data-cx-summary-toggle|Ver indicadores|Recolher indicadores/);
  assert.match(htmlCard,/data-cx-open="equipe-norte"/);
  assert.match(source,/card\.addEventListener\('click',[\s\S]*?open\(card\.dataset\.cxCardTeam\)/);
});


test("M12: detalhe da jornada atualiza quando consultas dos caixas terminam no servidor",async()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  async function loadOverview("),end=source.indexOf("  async function selectBox(",start);
  assert.ok(start>0&&end>start);
  const vm=require("node:vm");
  const overview=new Map(),pending=new Set(),errors=new Set(),missing=new Set();
  const ui={context:"tenant-1|master-1",detail:"equipe-1",box:"",loading:false,history:[],teamDay:"2026-12-31"};
  let renders=0;
  const fetches=[];
  const ctx={
    overview,pending,caixasInexistentesServidor:missing,caixasFalhaConferencia:errors,
    assinaturaCaixa:box=>JSON.stringify([box.status,box.atualizadoEm,box.saldoAtualCentavos,box.ativo,box.revisaoAtiva,box.equipeId,box.vendedorAuthUid,box.vendedorId]),
    ui,id:box=>box.id,boxDay:b=>b.dataOperacional,text:v=>String(v??"").trim(),render:()=>{renders++},
    fetchBox:async(box,overviewOnly)=>{fetches.push(overviewOnly);return {fresh:{...box},data:{sales:[],payments:[],moves:[]}};}
  };
  const fn=vm.runInNewContext("let overviewLoads=0;\n"+source.slice(start,end)+"\nloadOverview",ctx);
  const box={id:"cx-1",status:"ABERTO",saldoAtualCentavos:12500,dataOperacional:"2026-12-31"};
  ui.history=[box];
  await fn(box);
  assert.deepEqual(fetches,[true]);
  assert.equal(renders,1,"Detalhe precisa renderizar ao finalizar a leitura");
  assert.ok(overview.get("cx-1")?.data);
  await fn(box);
  assert.deepEqual(fetches,[true],"Sem mudança no caixa, não repetir a consulta da lista");
  await fn(box,true);
  assert.deepEqual(fetches,[true,false],"Abrir a jornada completa o cache do caixa");
  assert.equal(overview.get("cx-1")?.comRegistros,true);
  await fn(box,true);
  assert.deepEqual(fetches,[true,false],"O cache completo atende novas renderizações da jornada");
  const antes=renders;
  await fn({id:"cx-outra",status:"FECHADO",dataOperacional:"2026-12-30"},true);
  assert.equal(renders,antes,"Resposta de outro dia não redesenha a jornada atual");
});

test("M12: detalhe apresenta falha real da conferência e permite tentar de novo",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const detail=source.slice(source.indexOf("  function renderTeamDay("),
    source.indexOf("  function renderDetail("));
  assert.match(detail,/falhasConferencia=items\.filter/);
  assert.match(detail,/falhasConferencia\.length\|\|estrutura\.caixasError\?'Não confirmado'/);
  assert.match(detail,/role="alert"/);
  assert.match(detail,/if\(!estrutura\.caixasChecked\|\|estrutura\.caixasError\)/);
  assert.match(detail,/await carregarCaixasServidor\(true\)/);
  assert.match(detail,/ui\.history\.forEach\(box=>overview\.delete\(id\(box\)\)\)/);
  assert.match(detail,/await open\(row\.id,'',selectedDay\)/);
});

test("M12: fechamento via jornada é restrito aos caixas abertos do dia selecionado",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function renderTeamDay("),end=source.indexOf("  function renderDetail(",start);
  assert.ok(start>0&&end>start);
  const prior={id:"anterior",equipeId:"equipe-1",vendedorNome:"A",status:"ABERTO",dataOperacional:"2025-01-02"};
  const selected={id:"selecionado",equipeId:"equipe-1",vendedorNome:"B",status:"ABERTO",dataOperacional:"2025-01-03"};
  const ui={detail:"equipe-1",box:"",teamDay:"2025-01-03",history:[prior,selected],
    selected:new Set(),selectedBoxes:new Set(),actionBusy:false,actionMessage:""};
  const overview=new Map(),verifiedBoxes=new Map();
  for(const box of ui.history){
    verifiedBoxes.set(box.id,box);
    overview.set(box.id,{fingerprint:JSON.stringify([box.status,box.atualizadoEm,box.saldoAtualCentavos,box.ativo,box.revisaoAtiva,box.equipeId,box.vendedorAuthUid,box.vendedorId]),comRegistros:true,
      data:{sales:[],payments:[],moves:[]}});
  }
  const handlers={};
  const host={
    innerHTML:"",
    querySelector:q=>({
      addEventListener:(type,fn)=>{handlers[q+"|"+type]=fn;},
      set onclick(fn){handlers[q+"|click"]=fn;},
      set onchange(fn){handlers[q+"|change"]=fn;}
    }),
    querySelectorAll:()=>[]
  };
  let captured=null,opened=null,historicoEscolhido=null;
  const ctx={
    Intl,Date,ui,overview,verifiedBoxes,estrutura:{caixasChecked:true,caixasError:""},
    assinaturaCaixa:box=>JSON.stringify([box.status,box.atualizadoEm,box.saldoAtualCentavos,box.ativo,box.revisaoAtiva,box.equipeId,box.vendedorAuthUid,box.vendedorId]),
    diaSaoPaulo:new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}),
    estadoCaixasDoDia:()=>"ABERTO",rotulosSituacaoCaixa,caixaFechado,
    rows:()=>[{id:"equipe-1",nome:"Equipe 1",ativa:true,vendedores:[]}],
    teamBoxes:(row,list)=>list.length?list:[prior,selected],boxDay:box=>box.dataOperacional,dateBR:x=>x,
    text:x=>String(x??"").trim(),id:box=>box.id,esc:x=>String(x??""),
    openBox:box=>box.status==="ABERTO",upper:x=>String(x??"").toUpperCase(),
    model:box=>({current:500,initial:100,wallet:1200,loans:0,received:0,income:0,expenses:0,withdrawals:0,collected:0,
      clients:10,visited:4,sales:[{id:`venda-${box.id}`,clienteNome:`Cliente da venda ${box.id}`}],visits:[{id:`visita-${box.id}`,clienteNome:`Cliente da visita ${box.id}`,tipo:"NAO_PAGAMENTO",motivo:"Sem retorno"}]}),
    cachedData:()=>({}),cash:x=>String(x),num:x=>Number(x)||0,
    amount:()=>0,stampMillis:()=>0,dateTime:()=>"",
    option:(a,b)=>"<option>"+b+"</option>",podeGerir:()=>true,
    elegibilidadeAberturaEquipe:()=>({nova:false,reabriveis:[]}),
    actionFeedback:()=>{},render:()=>{},loadOverview:()=>{},selectBox:id=>{historicoEscolhido=id;},
    estadoClientesJornada:()=>({clientes:[],rotas:new Map([[selected.id,{clients:10,visited:4}]])}),
    painelClientesJornada:()=>"",painelRecuperacaoJornada:()=>"",access:()=>({perfil:"master_local"}),linkIndicadorJornada:()=>"",naoPagamento:v=>v.tipo==="NAO_PAGAMENTO",
    vendaRef:v=>v.vendaId,
    abrirSelecionados:()=>{},carregarCaixasServidor:async()=>{},escolherCaixaRevisao:async caixas=>{captured=caixas.map(id=>id.id);},
    fecharSelecionados:async()=>{captured=[...ui.selectedBoxes];return {fechados:1,falhas:[]};},
    open:async id=>{opened=id;},global:{}
  };
  const helpers=source.slice(source.indexOf("  function dataRegistroJornada("),source.indexOf("  const identities ="));
  ctx.day=value=>String(value??"").slice(0,10);
  const fn=vm.runInNewContext(helpers+source.slice(start,end)+"\nrenderTeamDay",ctx);
  fn(host);
  assert.match(host.innerHTML,/class="cx-team-day-status is-open">Aberto</);
  assert.match(host.innerHTML,/<progress max="100" value="40"/);
  for(const cache of overview.values())cache.confirmadoEm=Date.now();
  ui.loading=true;fn(host);
  assert.match(host.innerHTML,/Conferindo histórico no servidor/);
  assert.doesNotMatch(host.innerHTML,/data-cx-team-close|data-cx-team-revisao|data-cx-team-calendar/);
  assert.match(host.innerHTML,/data-cx-journey-seller="selecionado" disabled/);
  ui.loading=false;fn(host);
  assert.match(host.innerHTML,/Não pagamentos <small>1 registros<\/small>/);
  assert.match(host.innerHTML,/Carteira final/);
  assert.match(host.innerHTML,/data-cx-statement-line="initial"/);
  assert.match(host.innerHTML,/data-cx-statement-line="loans"/);
  assert.doesNotMatch(host.innerHTML,/Cliente da venda selecionado/,"card fechado não monta registros");
  assert.match(host.innerHTML,/data-cx-journey-seller="anterior"/);
  handlers["[data-cx-team-day]|change"]({target:{selectedOptions:[{dataset:{cxJourneySeller:"anterior"}}],value:"caixa:anterior"}});
  assert.equal(historicoEscolhido,"anterior");
  ui.teamRecords="vendas";fn(host);
  assert.match(host.innerHTML,/Cliente da venda selecionado/);
  assert.match(host.innerHTML,/Caixa de 2025-01-03/);
  assert.doesNotMatch(host.innerHTML,/Cliente da venda anterior/);
  assert.match(host.innerHTML,/data-cx-team-revisao/);
  await handlers["[data-cx-team-revisao]|click"]({currentTarget:{disabled:false}});
  assert.deepEqual(captured,["selecionado"],"Revisão usa apenas o caixa da data escolhida");
  ui.teamRecords="nao-pagamentos";
  fn(host);
  assert.match(host.innerHTML,/Cliente da visita selecionado/);
  assert.match(host.innerHTML,/Sem retorno/);
  assert.doesNotMatch(host.innerHTML,/Cliente da venda selecionado/);
  const onClose=handlers["[data-cx-team-close]|click"];
  assert.equal(typeof onClose,"function");
  await onClose();
  assert.deepEqual(captured,["selecionado"],"Não fechar caixa anterior fora do dia selecionado");
  assert.equal(opened,"equipe-1");
});

function carregarJornadaClientes(window = {}) {
  const vm = require("node:vm");
  const source = fs.readFileSync(path.join(root, "js/modules/caixas-supervisao.js"), "utf8");
  const seller = fs.readFileSync(path.join(root, "js/vendedor-operacao.js"), "utf8");
  vm.runInNewContext(seller, { window });
  const withTests = source.replace("global.IntegroCaixasSupervisao = {", "global.IntegroCaixasSupervisao = {consultarClientesJornada,montarClientesJornada,registrosDeClientes,historicoClienteJornada,scoreClienteJornada,");
  vm.runInNewContext(withTests, { window });
  return window.IntegroCaixasSupervisao;
}

test("M12: clientes de caixa encerrado usam as baixas da jornada e o histórico real do contrato", () => {
  const {montarClientesJornada,registrosDeClientes,historicoClienteJornada} = carregarJornadaClientes();
  const vendasAntigas = Array.from({length:32}, (_, i) => ({id:`antiga-${i}`,clienteId:"legado-a",dataVenda:`2025-01-${String(i % 28 + 1).padStart(2,'0')}`,statusVenda:"QUITADA"}));
  const vendas = [...vendasAntigas, {id:"atual",clienteId:"legado-a",clienteOperacionalId:"a",clienteNome:"Alice",dataVenda:"2026-10-01",
    valorEmprestadoCentavos:100000,valorTotalVendaCentavos:120000,totalPagoCentavos:50000,saldoDevedorCentavos:70000},
    {id:"seguinte",clienteOperacionalId:"a",dataVenda:"2026-11-18"},
    {id:"b1",clienteId:"b",clienteNome:"Bruno",dataVenda:"2026-10-01"},
    {id:"c1",clienteId:"c",clienteNome:"Carla",dataVenda:"2026-10-01"}];
  const items = [{box:{id:"caixa-antigo",status:"FECHADO"},m:{
    payments:[{id:"p1",vendaId:"atual",valorRecebidoCentavos:12500},{id:"p2",vendaId:"atual",valorPagoCentavos:2500}],
    visits:[{vendaId:"atual",tipo:"NAO_PAGAMENTO"},{vendaId:"b1",semBaixaGerencial:true},
      {vendaId:"d1",tipo:"VISITA"}],
    fechamento:{snapshotAuditoria:{pendenciasCobrancas:[{vendaId:"c1",clienteId:"c"}]}}
  }}];
  const registros = registrosDeClientes(items);
  const {clientes} = montarClientesJornada({items,registros,clientes:[],vendas,parcelas:[
    {vendaId:"atual",vencimento:"2026-11-20",valorParcelaCentavos:6000,valorPagoCentavos:2000},
    {vendaId:"atual",vencimento:"2026-10-30",valorParcelaCentavos:6000,valorPagoCentavos:6000}
  ],data:"2026-10-30",hoje:"2026-11-24",historicoCompleto:true});
  const [alice,bruno,carla] = clientes;
  assert.deepEqual([alice.nome,alice.numero,alice.status,alice.pagoDia,alice.pagoContrato,alice.saldo,alice.atraso],
    ["Alice",33,"recebidos",15000,50000,70000,4]);
  assert.equal(alice.historico.length,34);
  assert.match(historicoClienteJornada(alice), /33º empréstimo · Jornada selecionada/);
  assert.equal(bruno.status,"nao-pagos");
  assert.equal(bruno.motivo,"Sem baixa gerencial");
  assert.equal(carla.status,"pendentes");
  assert.equal(clientes.length,3);
});

test("M12: consulta da carteira inclui somente cobranças previstas e mantém o histórico no escopo autorizado", async () => {
  const empresa = "empresa",equipe = "equipe",vendedor = "vendedor";
  const cliente = (id, nome) => ({id,nome,clientePlataformaId:empresa,equipeId:equipe,vendedorId:vendedor});
  const venda = (id, clienteId, dataPrimeiraCobranca) => ({id,clienteId,dataPrimeiraCobranca,clientePlataformaId:empresa,equipeId:equipe,
    dataVenda:"2026-11-01",statusVenda:"ATIVA",saldoDevedorCentavos:25000,valorParcelaCentavos:10000});
  const records = {
    clientes_operacionais:[cliente("a","Alice"),cliente("b","Bruno")],
    vendas:[venda("a1","a","2026-11-24"),venda("b1","b","2026-11-25"),
      {...venda("outra-equipe","a","2026-11-24"),equipeId:"outra"},
      {...venda("outra-empresa","a","2026-11-24"),clientePlataformaId:"outra"}],
    parcelas:[]
  };
  const consultas = [];
  const makeQuery = (colecao, where = []) => ({
    where: (...clause) => makeQuery(colecao,[...where,clause]),
    limit: () => makeQuery(colecao,where),
    get: async (options) => {
      consultas.push({colecao,where,options});
      const rows = records[colecao].filter(v => where.every(([campo,op,valor]) => op === "in" ? valor.includes(v[campo]) : v[campo] === valor));
      return {docs:rows.map(v => ({id:v.id,data:() => v}))};
    }
  });
  const window = { db:{collection:makeQuery}, State:{getTenantId:() => empresa}, IntegroAcesso:{acessoUsuario:() => ({perfil:"supervisor"})} };
  const {consultarClientesJornada} = carregarJornadaClientes(window);
  const box = {id:"caixa",status:"ABERTO",vendedorId:vendedor,clientePlataformaId:empresa};
  const {clientes,rotas} = await consultarClientesJornada([{box,m:{sales:[],payments:[],visits:[]}}],equipe,"2026-11-24","2026-11-24");
  assert.equal(clientes.length,1);
  assert.deepEqual([clientes[0].nome,clientes[0].status,clientes[0].numero,clientes[0].historico.length],["Alice","pendentes",0,1]);
  assert.equal(rotas.get("caixa").expected,10000);
  assert.equal(rotas.get("caixa").clients,1);
  assert.equal(clientes[0].score.historicoDaEquipe,true);
  assert.equal(clientes[0].score.nota,null);
  for (const {where,options} of consultas) {
    assert.equal(options.source,"server");
    assert.ok(where.some(([f,op,v]) => f === "clientePlataformaId" && op === "==" && v === empresa));
    assert.ok(where.some(([f,op,v]) => f === "equipeId" && op === "==" && v === equipe));
  }
});

test("M12: score confronta prazo e quitação e recalcula atraso em aberto a cada data", () => {
  const {scoreClienteJornada,historicoClienteJornada} = carregarJornadaClientes();
  const contrato = (id, saldo) => ({id,dataVenda:"2026-10-01",quantidadeParcelas:1,saldoDevedorCentavos:saldo});
  const parcela = (previsto, pago) => ({vencimento:previsto,valorCentavos:10000,valorPagoCentavos:pago?10000:0,
    statusParcela:pago?"PAGA":"PENDENTE",dataPagamento:pago});
  const vendas = [contrato("adiantado",0),contrato("atrasado",0),contrato("em-aberto",10000),contrato("em-dia",10000),
    {...contrato("sem-data",0),atualizadoEm:"2026-10-22"},contrato("incompleto",10000)];
  const parcelas = new Map([
    ["adiantado",[parcela("2026-10-21","2026-10-18")]],
    ["atrasado",[parcela("2026-10-21","2026-10-26T01:30:00Z")]],
    ["em-aberto",[parcela("2026-10-21")]],
    ["em-dia",[parcela("2026-11-21")]],
    ["sem-data",[{...parcela("2026-10-21"),statusParcela:"PAGA",valorPagoCentavos:10000}]]
  ]);
  const score = scoreClienteJornada(vendas,parcelas,"2026-10-29",false);
  assert.equal(score.nota,80);
  assert.equal(score.avaliados,3);
  assert.deepEqual(Array.from(score.prazos,([id,p])=>[id,p.previsto,p.real,p.decorridos,p.pontos]),[
    ["adiantado",20,17,null,100],["atrasado",20,24,null,80],["em-aberto",20,null,28,60],
    ["em-dia",51,null,28,null],["sem-data",20,null,null,null],["incompleto",null,null,28,null]
  ]);
  assert.equal(scoreClienteJornada(vendas,parcelas,"2026-10-30",false).nota,78);
  assert.equal(scoreClienteJornada(vendas,parcelas,"2026-12-01",false).prazos.get("em-aberto").pontos,0);
  const dialog = historicoClienteJornada({historico:vendas,historicoCompleto:true,score});
  assert.match(dialog,/Prazo previsto<\/dt><dd>20 dias/);
  assert.match(dialog,/Quitado em<\/dt><dd>17 dias/);
  assert.match(dialog,/3 de 6 contratos avaliados/);
});

test("M12: cronograma mantém parcelas pendentes e usa as parcelas dos contratos anteriores", async () => {
  const empresa = "empresa",equipe = "equipe";
  const venda = {id:"atual",clienteId:"cliente",clienteNome:"Alice",clientePlataformaId:empresa,equipeId:equipe,
    dataVenda:"2026-10-01",quantidadeParcelas:2,saldoDevedorCentavos:10000};
  const anterior = {...venda,id:"anterior",dataVenda:"2026-09-01",quantidadeParcelas:1,saldoDevedorCentavos:0};
  const parcela = (id,vendaId,vencimento,status,extras={})=>({id,vendaId,vencimento,status,valorCentavos:10000,
    clientePlataformaId:empresa,equipeId:equipe,...extras});
  const records = {vendas:[venda,anterior],clientes_operacionais:[{id:"cliente",clientePlataformaId:empresa,equipeId:equipe}],parcelas:[
    parcela("a","atual","2026-10-21","PAGA",{dataPagamento:"2026-10-21",valorPagoCentavos:10000}),
    parcela("b","atual","2026-10-31","PENDENTE",{valorPagoCentavos:0}),
    parcela("c","atual","2026-12-01","CANCELADA"),
    parcela("d","anterior","2026-09-21","PAGA",{dataPagamento:"2026-09-21",valorPagoCentavos:10000})]};
  const consulta = (colecao,criterios=[])=>({
    where:(...filtro)=>consulta(colecao,[...criterios,filtro]),limit:()=>consulta(colecao,criterios),
    get:async()=>({docs:records[colecao].filter(doc=>criterios.every(([campo,op,valor])=>
      op==="in"?valor.includes(doc[campo]):doc[campo]===valor)).map(doc=>({id:doc.id,data:()=>doc}))})
  });
  const window = {db:{collection:consulta},State:{getTenantId:()=>empresa},
    firebase:{firestore:{FieldPath:{documentId:()=>"id"}}},IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"})}};
  const {consultarClientesJornada} = carregarJornadaClientes(window);
  const items = [{box:{status:"FECHADO"},m:{sales:[venda],payments:[{vendaId:"atual",valorPagoCentavos:10000}],visits:[]}}];
  const {clientes:[cliente]} = await consultarClientesJornada(items,equipe,"2026-10-21","2026-11-06");
  assert.equal(cliente.score.nota,90);
  assert.equal(cliente.score.prazos.get("atual").previsto,30);
  assert.equal(cliente.score.prazos.get("anterior").real,20);
});


test("Card em faixa mantém títulos, cifras e rodapé no mesmo eixo visual",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(css,/Acabamento de alinhamento da faixa: ritmo vertical comum/);
  assert.match(css,/\.cx-approved-team \.cx-approved-balance\{\s*grid-template-rows:24px minmax\(32px,auto\) minmax\(35px,1fr\)/);
  assert.match(css,/\.cx-approved-team \.cx-approved-movements \.cx-approved-metric\{\s*display:grid!important;/);
  assert.match(css,/\.cx-approved-team \.cx-approved-movements \.cx-approved-value\{\s*display:contents!important/);
  assert.match(css,/\.cx-approved-team \.cx-approved-movements \.cx-approved-value strong\{\s*grid-column:1\/-1;grid-row:2/);
  assert.match(css,/@container caixa-jornada \(max-width:760px\)\{/);
  assert.match(source,/class="cx-team-head-meta-item cx-team-sync">\s*<span class="material-symbols-rounded" aria-hidden="true">sync<\/span>/);
  assert.match(html,/css\/caixas-layout-aprovado\.css\?v=20261127-caixas-status-nome-v5/);
  assert.match(html,/js\/modules\/caixas-supervisao\.js\?v=20261127-caixas-status-nome-v5/);
});

test("Resumo de equipe utiliza cabeçalho único e não mantém rodapé financeiro",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const begin=source.indexOf('  function renderCardsCaixa(');
  const end=source.indexOf('  function render() {',begin);
  const render=source.slice(begin,end);
  assert.doesNotMatch(render,/class="cx-team-head-main"/);
  assert.doesNotMatch(render,/class="cx-team-head-meta"/);
  assert.match(render,/class="cx-team-head-meta-item cx-team-sync"/);
  assert.ok(render.indexOf('class="cx-team-head-meta-item cx-team-sync"')<render.indexOf('class="cx-approved-metrics"'));
  assert.match(render,/class="cx-team-name-link" href="#caixas" data-cx-open/);
  assert.doesNotMatch(render,/class="cx-team-detail-action"/);
  assert.doesNotMatch(render,/class="cx-team-day-footer"/);
  assert.doesNotMatch(render,/class="cx-approved-meta"/);
  assert.match(css,/Cabeçalho informativo compacto — metadados deixam o rodapé/);
  assert.match(css,/@container caixa-jornada \(max-width:760px\)/);
  assert.match(html,/css\/caixas-layout-aprovado\.css\?v=20261127-caixas-status-nome-v5/);
  assert.match(html,/js\/modules\/caixas-supervisao\.js\?v=20261127-caixas-status-nome-v5/);
});


test("Nome da equipe não fica dentro de grupo; status precede a data",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const render=source.slice(source.indexOf("  function renderCardsCaixa("),source.indexOf("  function render() {"));
  const checkbox=render.indexOf('class="cx-team-select"');
  const title=render.indexOf('class="cx-team-name-link"');
  const row=render.indexOf('class="cx-team-status-date"');
  const badge=render.indexOf('class="cx-team-day-status ');
  const date=render.indexOf('class="cx-team-head-meta-item cx-team-date"');
  const metadata=render.indexOf('class="cx-team-head-meta-item cx-team-sync"');
  assert.ok(checkbox>=0&&checkbox<title&&title<row&&row<badge&&badge<date&&date<metadata);
  assert.match(render,/<a class="cx-team-name-link" href="#caixas" data-cx-open=/);
  assert.doesNotMatch(render,/class="cx-team-(?:title-row|head-main|open-title)"/);
});

test("Caixas mobile mantém busca, filtros e ações alinhados e ordenação dentro dos filtros",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const overview=source.slice(source.indexOf('host.innerHTML = `<div data-caixas-supervisao><header class="cx-head cx-approved-head"'));
  const filters=overview.indexOf('class="cx-filter-options"'),order=overview.indexOf('data-cx-order'),actions=overview.indexOf('class="cx-actions-dropdown"');
  assert.ok(filters>=0&&order>filters&&order<actions);
  assert.match(overview,/ui\.order='name';/);
  assert.match(css,/grid-template-columns:minmax\(0,1fr\) 44px 44px!important/);
  assert.match(css,/grid-template-areas:"equipes selecao" "avisos contagem"/);
  assert.match(css,/\.cx-list-toolbar>\.cx-list-selection\{\s*display:contents!important/);
  assert.match(css,/#caixasSelectionCount:empty\{\s*display:block!important;grid-area:contagem/);
  assert.match(css,/\.cx-filter-options>summary>\.material-symbols-rounded\{\s*display:inline-flex!important/);
});

test("Resumo mobile mantém quatro indicadores e reserva a posição do contador de seleção",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  assert.match(css,/grid-template-rows:38px minmax\(28px,auto\)/);
  assert.match(css,/grid-template-areas:"equipes selecao" "avisos contagem"/);
  assert.match(css,/#caixasSelectionCount:empty\{\s*display:block!important;grid-area:contagem/);
  assert.match(css,/\.cx-approved-team\[data-cx-summary-expanded="false"\] :is\(\.cx-approved-movements \.cx-approved-metric:not\(\.cx-approved-inflow\),\.cx-balance-breakdown,\.cx-sales-breakdown/);
  assert.match(css,/\.cx-approved-team \.cx-approved-wallet\{order:2\}/);
  assert.match(css,/\.cx-approved-team \.cx-approved-inflow\{order:3\}/);
  assert.match(css,/\.cx-approved-team \.cx-approved-sales-total\{order:4\}/);
  assert.match(css,/grid-template-columns:28px clamp\(54px,17vw,78px\) minmax\(0,1fr\) clamp\(54px,17vw,78px\) 28px!important/);
  assert.match(css,/\.cx-team-select::before\{[\s\S]*?width:23px;height:23px/);
  assert.match(css,/\.cx-team-head-meta-item\.cx-team-date\{\s*grid-column:1\/4!important;grid-row:2!important/);
  assert.match(css,/\.cx-team-day-top>\.cx-team-select\{\s*grid-column:1!important;grid-row:1!important/);
  assert.match(css,/\.cx-team-title-row>:is\(\.cx-team-day-status,\.cx-team-status-note\)\{\s*grid-column:2!important;grid-row:1!important/);
});

test("Jornada exibe caixas individuais, datas, histórico e recuperação sem mexer nos totais",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  assert.match(source,/cx-journey-mobile-header/);
  assert.match(source,/data-cx-journey-seller="\$\{esc\(id\(box\)\)\}"/);
  assert.match(source,/selectedOptions\[0\]\?\.dataset.cxJourneySeller/);
  assert.match(source,/selectBox\(caixaId\)/);
  assert.match(source,/acao:"JORNADA_EQUIPE",equipeId,dia:data/);
  assert.match(source,/não constitui recebimento no caixa/);
  assert.match(css,/cx-journey-mobile-header\{display:none!important\}/);
  assert.match(source,/<optgroup label="Caixas individuais dos vendedores"/);
  const atlas=fs.readFileSync(path.join(root,"css/integro-atlas-vetor.css"),"utf8");
  assert.match(atlas,/cx-team-history-toolbar>label>select\{[^}]*min-height:44px/);
});

test("Recuperação por jornada verifica autorização, tenant, equipe e data no servidor",async()=>{
  const {criarRecuperacaoCredito}=require("../functions/v27-credit-recovery");
  const team="norte",date="2026-12-24",tenant="empresa-a";
  const record={clientePlataformaId:tenant,equipeOrigemId:team,diaEncaminhamento:date,
    clienteNome:"Cliente QA",vendedorNome:"Vendedor QA",vendedorOrigemAuthUid:"v-1",
    saldoOriginalCentavos:56000,saldoDevedorCentavos:0,status:"ACORDO_QUITADO"};
  const records=[record,{...record,equipeOrigemId:"sul"},{...record,clientePlataformaId:"outra"},
    {...record,diaEncaminhamento:"2026-12-23"}];
  const reads=[];
  const profiles={"master":{authUid:"master",cargoChave:"MASTER_LOCAL",acessoLiberado:true,clientePlataformaId:tenant},
    "seller":{authUid:"seller",cargoChave:"VENDEDOR",acessoLiberado:true,clientePlataformaId:tenant}};
  const db={collection:name=>{
    if(name==="usuarios")return {doc:uid=>({get:async()=>({data:()=>profiles[uid]})})};
    assert.equal(name,"recuperacao_credito");
    const query=(filters=[])=>({where:(field,op,value)=>query([...filters,[field,op,value]]),
      limit:()=>({get:async()=>{
        reads.push(filters);
        const docs=records.filter(v=>filters.every(([k,op,value])=>op==="=="&&v[k]===value))
          .map((v,i)=>({id:"c"+i,data:()=>v}));
        return {size:docs.length,docs};
      }})});
    return query();
  }};
  const functions={https:{HttpsError:class extends Error{constructor(code,msg){super(msg);this.code=code;}}}};
  const service=criarRecuperacaoCredito({db,functions,admin:{firestore:{}}});
  const input={acao:"JORNADA_EQUIPE",equipeId:team,dia:date};
  const result=await service.executar(input,{auth:{uid:"master"}});
  assert.equal(result.itens.length,1);
  assert.equal(result.itens[0].valorEncaminhadoCentavos,56000);
  assert.equal(result.itens[0].saldoAtualCentavos,0);
  assert.deepEqual(reads[0],[["clientePlataformaId","==",tenant],["equipeOrigemId","==",team],["diaEncaminhamento","==",date]]);
  await assert.rejects(service.executar(input,{auth:{uid:"seller"}}),{code:"permission-denied"});
  await assert.rejects(service.executar({...input,dia:"2026-02-30"},{auth:{uid:"master"}}),{code:"invalid-argument"});
  assert.equal(reads.length,1);
});


test("Foco ao expandir indicadores preserva a faixa de situação do caixa",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const focus=css.match(/\.cx-approved-team:focus-within\{([^}]+)\}/);
  assert.ok(focus);
  assert.match(focus[1],/border-top-color:/);
  assert.match(focus[1],/border-right-color:/);
  assert.match(focus[1],/border-bottom-color:/);
  assert.doesNotMatch(focus[1],/border(?:-left)?-color\s*:/);
  assert.match(css,/\.cx-approved-team\.is-open\{border-left-color:#09b66d\}/);
  assert.match(css,/\.cx-approved-team\.is-warning\{border-left-color:#ff8a00\}/);
});

test("Status de caixa usa texto e ponto luminoso, sem mini card e sem alteração de estado",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const statusStyle=css.slice(css.indexOf("/* Status de caixa: o mesmo sinal luminoso"),css.indexOf("/* Jornada: ações transparentes"));
  assert.match(statusStyle,/background:transparent!important;border:0!important;border-radius:0!important;box-shadow:none!important/);
  assert.match(statusStyle,/\.cx-team-day-status\.is-open,\.cx-state\.open\)\{\s*--cx-status-dot-color:#2a9e70/);
  assert.match(statusStyle,/\.cx-team-day-status\.is-closed,\.cx-state\.closed\)\{\s*--cx-status-dot-color:#d94850/);
  assert.match(statusStyle,/\.cx-team-day-status\.is-warning,\.cx-state\.divergent\)\{\s*--cx-status-dot-color:#ff8a00/);
  assert.match(statusStyle,/\.cx-team-day-status>\.cx-status-dot/);
  assert.match(statusStyle,/\.cx-team-toolbar \.cx-team-day-status::before/);
  assert.match(statusStyle,/animation:cx-status-luz 2\.8s ease-in-out infinite/);
  assert.match(statusStyle,/@media\(prefers-reduced-motion:reduce\)[\s\S]*animation:none!important/);
  assert.doesNotMatch(statusStyle,/opacity:0|visibility:hidden|display:none/);
  assert.match(source,/\['CONFERENCIA','PARCIAL'\]\.includes\(status\)\?'is-warning':status==='ABERTO'\?'is-open':status==='FECHADO'\?'is-closed'/);
  assert.match(html,/caixas-layout-aprovado\.css[^"]*&luz=20261226/);
});

test("Jornada mobile: botão de detalhe não encobre KPI e tipo do lançamento não sobrepõe nome",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const journeyCss=css.slice(css.indexOf("/* Jornada: ações transparentes"));
  assert.match(journeyCss,/\.cx-journey-indicator-link\{\s*background:transparent!important;background-image:none!important;border:0!important/);
  assert.match(journeyCss,/position:absolute!important;inset:4px 4px auto auto!important/);
  assert.match(journeyCss,/width:36px!important;height:36px!important;min-width:0!important;max-width:36px!important/);
  assert.match(journeyCss,/max-height:36px!important/);
  assert.match(journeyCss,/\.cx-journey-records tbody tr>td\{\s*position:static!important;inset:auto!important/);
  assert.match(journeyCss,/tr>td:nth-child\(1\)\{\s*grid-column:1!important;grid-row:1!important/);
  assert.match(journeyCss,/tr>td:nth-child\(2\)\{\s*grid-column:1\/-1!important;grid-row:2!important/);
  assert.match(journeyCss,/tr>td:nth-child\(3\)\{\s*grid-column:2!important;grid-row:1!important/);
  assert.match(journeyCss,/tr>td:nth-child\(4\)\{\s*grid-column:1\/-1!important;grid-row:3!important/);
});

test("Jornada exibe pagamentos como Recolhido e saída de caixa com descrição distinta",()=>{
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  assert.match(source,/\['pagamentos','Recolhido','green'\]/);
  assert.match(source,/\['recolhimentos','Recolhimentos do caixa','rose'\]/);
  assert.match(source,/tipo:recolhimento\?'Recolhimento do caixa'/);
  assert.match(source,/consultarClientesJornada\(items,equipe,data,hoje\)[\s\S]{0,250}\.finally\(\(\)=>\{estado.loading=false;atualizar\(\);\}\)/);
});

test("Reabertura de equipes: cancelamento não chama servidor, motivo e IDs são enviados, estado auditado conferido",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const a=source.indexOf("  async function reabrirCaixasConfirmados("),b=source.indexOf("  function totalFalhasFechamento(",a);
  const caixas=[{id:"norte",clientePlataformaId:"a",dataOperacional:"2026-12-25",status:"FECHADO"},
    {id:"sul",clientePlataformaId:"a",dataOperacional:"2026-12-25",status:"FECHADO"}];
  let reason=null,empresa="a",calls=[],refresh=0,feedback="",confirmed=[];
  const ui={context:"ctx",detail:"",box:"",actionBusy:false};
  const context={ui,estrutura:{caixasChecked:true},verifiedBoxes:new Map(caixas.map(c=>[c.id,c])),
    podeGerir:()=>true,unique:ls=>[...new Map(ls.map(v=>[v.id,v])).values()],tenant:()=>empresa,tenantOf:v=>v.clientePlataformaId,
    caixaFechado:c=>c.status==="FECHADO",id:c=>c.id,boxDay:c=>c.dataOperacional,openBox:c=>c.status==="REABERTO",
    upper:v=>String(v??"").toUpperCase(),text:v=>String(v??""),user:()=>({id:"gestor"}),
    pedirMotivoReaberturaCaixas:async()=>reason,
    validarContextoOperacao:(c,t)=>{if(c!==ui.context||t!==empresa)throw Error("contexto mudou");},
    actionFeedback:v=>{feedback=v},render:()=>refresh++,open:async()=>{},incorporarCaixaFechado:c=>confirmed.push(c),
    global:{IntegroCaixa:{registrarReaberturaCaixaTransacional:async payload=>{
      calls.push(payload);return {modo:"REABERTURA",statusNovo:"REABERTO",reaberturaId:"audit-"+payload.caixaId};
    }},db:{collection:()=>({doc:key=>({get:async({source})=>{assert.equal(source,"server");return {exists:true,id:key,data:()=>({...caixas.find(c=>c.id===key),status:"REABERTO",ativo:true})}}})})}}
  };
  const reopen=vm.runInNewContext(source.slice(a,b)+";reabrirCaixasConfirmados",context);
  await reopen(caixas);
  assert.equal(calls.length,0);assert.match(feedback,/cancelada/);
  reason="Conferir movimento após fechamento";
  const result=await reopen(caixas);
  assert.equal(result.reabertos,2);assert.equal(result.falhas.length,0);assert.equal(ui.actionBusy,false);
  assert.deepEqual(calls.map(c=>[c.caixaId,c.motivo,c.clientePlataformaId]),[["norte",reason,"a"],["sul",reason,"a"]]);
  assert.equal(confirmed.length,2);assert.match(feedback,/2 caixa\(s\) reaberto\(s\) com auditoria/);
  assert.ok(refresh>=2);
});

test("UI de Caixas: nova abertura fica desabilitada e Reabrir exige motivo e auditoria",()=>{
 const src=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
 const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
 const backend=fs.readFileSync(path.join(root,"functions/box-lifecycle.js"),"utf8");
 assert.match(src,/id="btnReabrirCaixasSelecionadas"[^>]+\$\{acoes\.podeReabrir\?'':'disabled'\}/);
 assert.match(src,/data-cx-team-reopen \$\{estrutura\.caixasChecked&&!ui\.actionBusy&&elegibilidade\.reabriveis\.length\?'':'disabled'\}/);
 assert.match(src,/Justificativa obrigatória<textarea name="reason" rows="3" required/);
 assert.match(src,/motivo:reason,origem:'supervisao_reabertura_selecionados'/);
 assert.match(css,/button:disabled\{\s*opacity:\.42!important;cursor:not-allowed!important/);
 assert.match(backend,/A jornada desta equipe já foi encerrada nessa data/);
 assert.match(backend,/Somente o caixa mais recente pode ser reaberto/);
 assert.match(backend,/tipoAcao:"CAIXA_REABERTO"[^\n]*motivo:reason/);
});

test("Cabeçalho caixa: nome livre, status à esquerda e faixa lateral estável",()=>{
  const css=fs.readFileSync(path.join(root,"css/caixas-layout-aprovado.css"),"utf8");
  const novo=css.slice(css.indexOf("/* Cabeçalho limpo:"));
  assert.match(novo,/\.cx-team-day-top\{\s*display:grid!important;grid-template-columns:28px minmax\(0,1fr\) 38px!important/);
  assert.match(novo,/\.cx-team-day-top>\.cx-team-select\{\s*grid-column:1!important;grid-row:1!important/);
  assert.match(novo,/\.cx-team-day-top>\.cx-team-name-link\{\s*all:unset!important[\s\S]*?grid-column:2!important;grid-row:1!important[\s\S]*?background:transparent!important;[\s\S]*?border:0!important/);
  assert.match(novo,/\.cx-team-day-top>\.cx-team-status-date\{\s*grid-column:1\/3!important;grid-row:2!important;display:flex!important/);
  assert.match(novo,/\.cx-team-status-date>\.cx-team-date\{/);
  for(const [status,color] of [["open","2a9e70"],["closed","d94850"],["warning","ff8a00"]]){
    assert.ok(novo.includes(".cx-approved-team.is-"+status+"{border-left-color:#"+color+"!important}"));
  }
  assert.match(novo,/\.cx-team-day-top>\.cx-team-card-menu\{\s*grid-column:3!important;grid-row:1!important/);
  assert.match(novo,/\.cx-team-day-top>\.cx-team-detail-action\{\s*grid-column:3!important;grid-row:2!important/);
  assert.match(novo,/@media\(max-width:360px\)/);
  assert.match(html,/caixas-layout-aprovado\.css[^"]*&nome-livre=2/);
  assert.match(html,/caixas-supervisao\.js[^"]*&nome-livre=2/);
});

test("Movimento identifica jornada e registro em datas distintas, sem esconder divergência",()=>{
  const vm=require("node:vm"),source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const trecho=source.slice(source.indexOf("  function dataRegistroJornada("),source.indexOf("  const identities ="));
  const f=vm.runInNewContext(trecho+"\n(data, caixa)=>dataRegistroJornadaHtml(dataRegistroJornada(data,caixa))",{
    day:v=>String(v||"").slice(0,10),boxDay:b=>b.dataOperacional,dateBR:d=>String(d).slice(0,10),dateTime:d=>String(d),esc:String
  });
  const a=f({dataOperacional:"2026-12-22",criadoEm:"2026-12-25T17:40:00"},{dataOperacional:"2026-12-22"});
  assert.match(a,/Caixa de 2026-12-22/);
  assert.match(a,/Registrado em 2026-12-25T17:40:00/);
  assert.doesNotMatch(a,/conferir/);
  const b=f({dataOperacional:"2026-12-25"},{dataOperacional:"2026-12-22"});
  assert.match(b,/Data operacional informada: 2026-12-25 · conferir/);
});

test("Opções de revisão escolhem caixa confirmado, nunca iniciam revisão em massa",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const segment=source.slice(source.indexOf("  function alvosRevisaoEquipe("),source.indexOf("  async function alterarRevisaoCaixa("));
  const a={id:"a",clientePlataformaId:"tenant",status:"FECHADO",dataOperacional:"2026-12-25",vendedorNome:"A"};
  const b={...a,id:"b",vendedorNome:"B"},other={...a,id:"c",clientePlataformaId:"outra"};
  const alterados=[],select={value:""},form={},cancel={};
  let dialog;
  const ctx={
    unique:values=>[...new Map(values.map(v=>[v.id,v])).values()],tenant:()=>"tenant",
    tenantOf:v=>v.clientePlataformaId,id:v=>v.id,upper:v=>String(v).toUpperCase(),text:v=>String(v??""),
    verifiedBoxes:new Map([["a",a],["b",b],["c",other]]),podeGerir:()=>true,estrutura:{caixasChecked:true},
    ui:{context:"ctx",actionBusy:false},boxDay:v=>v.dataOperacional,dateBR:String,option:(a,b)=>`<option value="${a}">${b}</option>`,
    validarContextoOperacao:()=>{},alterarRevisaoCaixa:async c=>alterados.push(c.id),
    global:{document:{body:{appendChild:()=>{}},createElement:()=>dialog={
      querySelector:q=>q==="select"?select:q==="form"?form:cancel,addEventListener:()=>{},
      close:()=>{},remove:()=>{},showModal:()=>{}
    }}}
  };
  const api=vm.runInNewContext(segment+"\n({alvosRevisaoEquipe,escolherCaixaRevisao})",ctx);
  const only=api.alvosRevisaoEquipe({history:[],models:[{box:a},{box:other}]});
  assert.equal(only.length,1);assert.equal(only[0].id,"a");
  const choosing=api.escolherCaixaRevisao([a,b,other]);
  assert.equal(alterados.length,0);assert.match(dialog.innerHTML,/Selecione o caixa exato/);
  assert.doesNotMatch(dialog.innerHTML,/value="c"/);
  select.value="b";form.onsubmit({preventDefault:()=>{}});
  await choosing;assert.deepEqual(alterados,["b"]);
  const cancelled=api.escolherCaixaRevisao([a,b]);cancel.onclick();await cancelled;
  assert.deepEqual(alterados,["b"]);
  assert.match(source,/data-cx-revisao-from-actions/);
});

test("Detalhe individual agrupa KPIs, preserva informações e filtra movimentos por tipo",()=>{
  const vm=require("node:vm"),src=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const ui={records:'todos',recordsSearch:''};
  const helpers=src.slice(src.indexOf("  function dataRegistroJornada("),src.indexOf("  const identities ="));
  const ctx={global:{matchMedia:()=>({matches:false})},ui,
    openBox:b=>b.status==="ABERTO",cash:n=>n==null?"Não registrado":"R$"+n,
    esc:v=>String(v??""),text:v=>String(v??"").trim(),day:v=>String(v||"").slice(0,10),
    dateBR:v=>String(v??""),dateTime:v=>String(v??"—"),boxDay:b=>b.dataOperacional,id:b=>b.id,
    boxRef:v=>v.caixaId,tenantOf:v=>v.clientePlataformaId,upper:v=>String(v??"").toUpperCase(),stampMillis:v=>Date.parse(v)||0,
    estadoCaixasDoDia:boxes=>boxes[0].status,badge:estado=>"<span>"+estado+"</span>",
    amount:(v,fields)=>v.valorCentavos??0,tipoLancamentoCaixa:v=>"Saídas",naoPagamento:v=>v.tipo==="NAO_PAGAMENTO",
    metric:(label,value)=>"<div>"+label+"<strong>"+(value??"Não registrado")+"</strong></div>",
    option:(x,label,selected)=>"<option value='"+x+"' "+(x===selected?"selected":"")+">"+label+"</option>"};
  const api=vm.runInNewContext(helpers+src.slice(src.indexOf("  function summary(m,row)"),src.indexOf("  let entradaCaixas=null;"))+"\n({summary,details,normalizarBuscaDetalhe})",ctx);
  const m={box:{id:"cx1",status:"FECHADO",revisaoAtiva:true,vendedorNome:"Vendedor Teste",dataOperacional:"2026-12-25"},current:37200,initial:50000,wallet:242800,walletInitial:247000,received:4200,loans:130000,expected:4500,progress:90,visited:9,clients:10,paid:9,unpaid:1,semBaixaGerencial:0,newSales:80000,renewedSales:50000,income:0,expenses:0,withdrawals:0,collected:0,adjustments:0,salesCount:2,calculated:37200,sales:[{id:"v1",clienteNome:"Cliente A",valorCentavos:80000,criadoEm:"2026-12-25T10:00:00"}],payments:[{id:"p1",clienteNome:"Cliente B",valorCentavos:4200,criadoEm:"2026-12-25T12:00:00"}],moves:[{id:"r1",tipo:"RECOLHIMENTO",valorCentavos:1000}],visits:[{id:"np",tipo:"NAO_PAGAMENTO",clienteNome:"Cliente C"}]};
  const html=api.summary(m,{nome:"Equipe Teste"});
  assert.equal((html.match(/class="cx-individual-kpi is-/g)||[]).length,4);
  for(const label of ["Caixa final","Carteira final","Recolhido","Vendas","Composição do caixa","Carteira e desempenho","Identificação e auditoria"])assert.ok(html.includes(label),label);
  assert.match(html,/R\$37200/);assert.match(html,/R\$242800/);assert.match(html,/REVISAO/);
  const list=api.details(m);
  assert.ok(list.indexOf("Cliente B")<list.lastIndexOf("Cliente A"),"mais recentes primeiro");
  assert.match(list,/Recolhimentos do caixa/);assert.match(list,/Não pagamentos/);assert.match(list,/Caixa de 2026-12-25/);
  assert.match(list,/data-cx-record-search/);
  ui.records="Não pagamentos";const filtered=api.details(m);
  assert.match(filtered,/Cliente C/);assert.doesNotMatch(filtered,/Cliente A|Cliente B/);
  assert.equal(api.normalizarBuscaDetalhe("JOÃO"),"joao");
  assert.match(api.summary({...m,current:null},{nome:"Equipe Teste"}),/Não registrado/);
});

test("M12: leitura de detalhe antecipada, deduplicada e protegida por sessão", async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const assinatura=source.slice(source.indexOf("  const assinaturaCaixa ="),source.indexOf("  let overviewLoads"));
  const query=source.slice(source.indexOf("  async function query("),source.indexOf("  async function open(",source.indexOf("  async function query(")));
  const fetch=source.slice(source.indexOf("  async function fetchBox("),source.indexOf("  async function loadOverview("));
  const box={id:"c1",clientePlataformaId:"t1",equipeId:"e1",vendedorId:"v1",vendedorAuthUid:"u1",status:"ABERTO",saldoAtualCentavos:25000,atualizadoEm:10,ativo:true};
  const docs=[{id:"s1",clientePlataformaId:"t1",equipeId:"e1",caixaId:"c1",vendedorId:"v1",vendedorAuthUid:"u1"}];
  const verifiedBoxes=new Map([[box.id,box]]),leiturasCaixaEmCurso=new Map();
  const reads=[];
  let scope="t1|master",perfil="supervisor",docResolver;
  let documentData=box;
  const db={collection:name=>{
    const builder=(filters=[])=>({
      where:(field,op,value)=>builder([...filters,[field,op,value]]),
      limit:n=>({get:async({source})=>{
        assert.equal(source,"server");reads.push({name,filters,n});
        return {docs:docs.filter(v=>filters.every(([k,op,value])=>v[k]===value)).map(v=>({id:v.id,data:()=>v}))};
      }})
    });
    return {...builder(),doc:key=>({get:({source})=>{
      assert.equal(source,"server");reads.push({name,key});
      return new Promise(resolve=>{docResolver=()=>resolve({id:key,exists:true,data:()=>documentData});});
    }})};
  }};
  let conferencias=0;
  const ctx={global:{db,IntegroCaixa:{prepararSnapshotFechamentoCaixa:async input=>{assert.equal(input.caixaId,"c1");assert.equal(input.clientePlataformaId,"t1");conferencias++;return {conferenciaId:"oficial"};}}},ui:{context:scope},estrutura:{},contextoCaixas:()=>scope,allowed:()=>true,podeGerir:()=>true,console,
    access:()=>({perfil}),tenant:()=>"t1",tenantOf:v=>v.clientePlataformaId,
    id:v=>v.id,text:v=>String(v??""),openBox:v=>v.status==="ABERTO",
    unique:ls=>[...new Map(ls.map(x=>[x.id,x])).values()],verifiedBoxes,leiturasCaixaEmCurso,
    rememberServerBox:v=>{verifiedBoxes.set(v.id,v);return v;}};
  const get=vm.runInNewContext(assinatura+query+fetch+"\nfetchBox",ctx);
  const p1=get(box,true),p2=get(box,false);
  assert.equal(reads.filter(r=>r.key).length,1,"Resumo e detalhe abertos compartilham a leitura em curso");
  assert.equal(reads.filter(r=>r.filters).length,5,"Consultas de movimentos e carteira começaram antes da resposta do documento, sem repetir a varredura da equipe");
  for(const read of reads.filter(r=>r.filters)){
    assert.equal(read.filters[0][2],"t1");
    assert.equal(read.filters[1][0],"equipeId");
    assert.equal(read.filters[1][2],"e1");
  }
  docResolver();
  const [a,b]=await Promise.all([p1,p2]);
  assert.equal(a,b);
  assert.equal(a.data.sales[0].id,"s1");
  assert.equal(a.data.registrosCompletos,true);
  assert.equal(conferencias,1,"Resumo e detalhe compartilham a mesma conferência autorizada.");
  assert.equal(a.data.conferencia.conferenciaId,"oficial");
  assert.equal(leiturasCaixaEmCurso.size,0);
  reads.length=0;
  // Fechamento durante a leitura: não reutilizar a carteira aberta.
  documentData={...box,status:"FECHADO",ativo:false,atualizadoEm:11};
  const p3=get(box,false);
  docResolver();
  const closed=await p3;
  assert.equal(closed.fresh.status,"FECHADO");
  assert.equal(closed.data.portfolioReady,false);
  assert.equal(closed.data.portfolio.length,0);
  assert.ok(reads.some(r=>r.name==="fechamentos_caixa"));
  // Mesmo tenant, usuário trocado: descartar resultado, inclusive antes de
  // armazenar a confirmação em memória.
  const p4=get(closed.fresh,false);
  scope="t1|outro";
  docResolver();
  await assert.rejects(p4,/sessão mudou/);
  assert.equal(leiturasCaixaEmCurso.size,0);
});

test("M12: detalhe reaproveita somente fotografia completa recente, marcada em atualização",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const assinatura=source.slice(source.indexOf("  const assinaturaCaixa ="),source.indexOf("  let overviewLoads"));
  const select=source.slice(source.indexOf("  async function selectBox("),source.indexOf("  const metric ="));
  const box={id:"c1",equipeId:"e1",status:"ABERTO",saldoAtualCentavos:25000};
  const data={sales:[{id:"s1"}],payments:[]};
  const ui={history:[box],box:"",detail:"e1",context:"t1|master",revision:0};
  const overview=new Map(),verifiedBoxes=new Map([[box.id,box]]);
  const frames=[];
  let resolve,reject;
  const ctx={global:{},ui,overview,verifiedBoxes,contextoCaixas:()=>ui.context,allowed:()=>true,
    id:v=>v.id,text:v=>String(v??""),render:()=>frames.push({loading:ui.loading,data:ui.data,error:ui.error}),
    fetchBox:()=>new Promise((ok,fail)=>{resolve=ok;reject=fail;})};
  const selectBox=vm.runInNewContext(assinatura+select+"\nselectBox",ctx);
  const fingerprint=vm.runInNewContext(assinatura+"\nassinaturaCaixa",{})(box);
  overview.set(box.id,{fresh:box,data,fingerprint,comRegistros:true,confirmadoEm:Date.now()});
  const warming=selectBox(box.id);
  assert.equal(frames.at(-1).loading,true);
  assert.equal(frames.at(-1).data,data,"Sem aguardar a rede, mostrar a última fotografia completa");
  const novo={sales:[{id:"s2"}],payments:[]};
  resolve({fresh:box,data:novo});await warming;
  assert.equal(frames.at(-1).data,novo);
  assert.equal(frames.at(-1).loading,false);
  assert.equal(overview.get(box.id).data,novo);
  // Falha no servidor não exibe a fotografia como se fosse atual.
  const failing=selectBox(box.id);reject(Error("Servidor indisponível"));await failing;
  assert.equal(frames.at(-1).data,null);
  assert.equal(frames.at(-1).error,"Servidor indisponível");
  overview.get(box.id).confirmadoEm=Date.now()-31000;
  const old=selectBox(box.id);assert.equal(frames.at(-1).data,null);
  resolve({fresh:box,data:novo});await old;
  overview.get(box.id).comRegistros=false;
  const incomplete=selectBox(box.id);assert.equal(frames.at(-1).data,null);
  resolve({fresh:box,data:novo});await incomplete;
  const strict=selectBox(box.id,true);assert.equal(frames.at(-1).data,null);
  resolve({fresh:box,data:novo});await strict;
  const render=source.slice(source.indexOf("  function renderDetail("),source.indexOf("  function confirmClosure("));
  assert.match(render,/Última consulta confirmada · atualizando no servidor/);
  assert.match(render,/acoesRevisao&&m&&!ui.loading/);
  assert.match(render,/!ui.loading&&listaAcoes.trim\(\)/);
});

test("M12: caixas iniciam enquanto vendedores aguardam, sem liberar operação prematuramente",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const trecho=source.slice(source.indexOf("  async function consultaComPrazo("),source.indexOf("  // A lista pode manter um snapshot"));
  const doc=(id,tenant="empresa")=>({id,data:()=>({clientePlataformaId:tenant,nome:id})});
  let liberarUsuarios,liberarCaixas,consultas=[];
  const estrutura={loaded:false,loading:false,caixasChecked:false,caixasAttempted:false,caixasIds:new Set()};
  const ctx={estrutura,syncContext:()=>{},tenant:()=>"empresa",allowed:()=>true,contextoCaixas:()=>"empresa|uid",
    id:v=>v.id,text:v=>String(v??""),tenantOf:v=>v?.clientePlataformaId,access:()=>({perfil:"master_local"}),
    rows:()=>estrutura.equipes.map(e=>({id:e.id,nome:e.nome})),render:()=>{},telaCaixasAtiva:()=>true,
    verifiedBoxes:new Map(),overview:new Map(),rememberServerBox:b=>ctx.verifiedBoxes.set(b.id,b),
    global:{setTimeout,clearTimeout,IntegroAcesso:{validarEscopo:(_a,r)=>r.equipeId!=="bloqueada"},db:{collection:n=>({where:()=>({limit:()=>({get:()=>n==="equipes"?Promise.resolve({docs:[doc("norte")]}):new Promise(r=>liberarUsuarios=r)})})})}},
    query:async(_colecao,_campo,equipe)=>{consultas.push(equipe);return new Promise(r=>liberarCaixas=r);}
  };
  const f=vm.runInNewContext(trecho+";({carregarEstrutura,carregarCaixasServidor,equipesPermitidas,consultaComPrazo})",ctx);
  const p=f.carregarEstrutura();
  await new Promise(setImmediate);
  assert.deepEqual(consultas,["norte"]);
  assert.equal(estrutura.loaded,false);
  assert.equal(estrutura.caixasChecked,false);
  liberarCaixas([{id:"cx",equipeId:"norte"}]);
  liberarUsuarios({docs:[doc("vendedor")]});
  await p;
  assert.equal(estrutura.caixasChecked,false);
  await f.carregarCaixasServidor();
  assert.deepEqual(consultas,["norte"],"não consultar caixa novamente");
  assert.equal(estrutura.caixasChecked,true);
  assert.equal(ctx.verifiedBoxes.size,1);
  assert.equal(f.equipesPermitidas([{id:"bloqueada",clientePlataformaId:"empresa"},{id:"outro",clientePlataformaId:"alheia"}]).length,0);
  let late;
  await assert.rejects(f.consultaComPrazo(new Promise(r=>late=r),"equipes",5),/Tempo limite/);
  late("resposta tardia");
});

test("M12: consulta sem resposta termina em erro, deixa retry e não confirma dados",async()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const trecho=source.slice(source.indexOf("  async function consultaComPrazo("),source.indexOf("  // A lista pode manter um snapshot"));
  let resolveLate;
  const estrutura={loaded:false,loading:false,caixasChecked:false,caixasAttempted:false,caixasIds:new Set()};
  const ctx={estrutura,syncContext:()=>{},tenant:()=>"empresa",allowed:()=>true,contextoCaixas:()=>"empresa|uid",
    id:v=>v.id,text:v=>String(v??""),tenantOf:v=>v?.clientePlataformaId,access:()=>({perfil:"master_local"}),render:()=>{},
    global:{setTimeout:(f)=>setTimeout(f,5),clearTimeout,db:{collection:()=>({where:()=>({limit:()=>({get:()=>new Promise(r=>resolveLate=r)})})})}}};
  const f=vm.runInNewContext(trecho+";({carregarEstrutura})",ctx);
  await f.carregarEstrutura();
  assert.equal(estrutura.loading,false);
  assert.equal(estrutura.loaded,false);
  assert.equal(estrutura.caixasChecked,false);
  assert.match(estrutura.error,/Tempo limite/);
  resolveLate({docs:[]});
  await new Promise(setImmediate);
  assert.equal(estrutura.loaded,false);
  assert.match(source,/data-cx-retry-load/);
  assert.match(source,/data-cx-retry-boxes/);
});

test("Abertura de equipes consulta em lotes independentes, cancela sem mutar e confirma servidor antes de sucesso",async()=>{
  const vm=require("node:vm");
  const src=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const trecho=src.slice(src.indexOf("  function validarContextoOperacao("),src.indexOf("  function incorporarCaixaFechado("));
  const equipes=Array.from({length:6},(_,i)=>({id:"e"+i,nome:"Equipe "+i})),ui={context:"empresa|master",selected:new Set(equipes.map(e=>e.id))};
  const data="2026-12-28",aberturas=[],incorporados=[],caixas=new Map();
  let modo="cancelar",leitura=0,maxRead=0,writeInFlight=0,maxWrite=0,contexto=ui.context,semConfirmar=false;
  const c={ui,contextoCaixas:()=>contexto,tenant:()=>"empresa",tenantOf:b=>b.clientePlataformaId,text:v=>String(v??""),dateBR:d=>d,boxDay:b=>b.dataOperacional,
    openBox:b=>b.status==="ABERTO",identities:b=>new Set([b.vendedorId]),rows:()=>equipes,podeGerir:()=>true,allowed:()=>true,user:()=>({}),
    render:()=>{},actionFeedback:()=>{},incorporarCaixaFechado:b=>incorporados.push(b.id),global:{
      firebase:{app:()=>({functions:()=>({httpsCallable:()=>async({equipeId})=>{leitura++;maxRead=Math.max(maxRead,leitura);await new Promise(r=>setTimeout(r,20));leitura--;return {data:{hoje:data,vendedores:[{id:"v"+equipeId}]}};}})})},
      IntegroAberturaCaixa:{confirmar:async(_,preparar)=>{const plano=await preparar(()=>false);if(modo==="cancelar")return null;if(modo==="trocar")contexto="empresa|outro";return {...plano,motivo:""};},executar:async tarefas=>{for(const tarefa of tarefas)await tarefa();return {concluidos:tarefas.length};}},
      IntegroCaixa:{registrarAberturaCaixaTransacional:async p=>{writeInFlight++;maxWrite=Math.max(maxWrite,writeInFlight);aberturas.push(p.vendedorId);await new Promise(r=>setTimeout(r,1));writeInFlight--;const id=p.vendedorId;if(!caixas.has(id))caixas.set(id,{id,equipeId:p.equipeId,clientePlataformaId:"empresa",status:"ABERTO",dataOperacional:p.dataOperacional,vendedorId:p.vendedorId});return {caixaId:id};}},
      db:{collection:()=>({doc:key=>({get:async opts=>{assert.equal(opts.source,"server");return {exists:!semConfirmar,id:key,data:()=>caixas.get(key)};}})})}
    }};
  const abrir=vm.runInNewContext(trecho+";abrirSelecionados",c);
  assert.equal(await abrir(),null);assert.equal(aberturas.length,0);assert.equal(maxRead,4);
  modo="trocar";await assert.rejects(abrir(),/usuário mudou/);assert.equal(aberturas.length,0);
  contexto=ui.context;modo="sim";semConfirmar=true;await assert.rejects(abrir(),/não encontrado/);assert.equal(caixas.size,1);assert.equal(incorporados.length,0);
  semConfirmar=false;assert.equal((await abrir()).abertos,6);assert.equal(caixas.size,6);assert.equal(incorporados.length,6);assert.equal(maxWrite,1);
});

test("Caixas abertos usam a mesma conferência de carteira do Dashboard, sem contar recuperação",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const fim=source.indexOf("  const overview = new Map()");
  const runtime={window:{},console};
  vm.runInNewContext(source.slice(0,fim)+"\n global.modeloEmTeste = model;\n})(window);",runtime);
  const box={id:"cx",clientePlataformaId:"empresa",vendedorId:"vendedor",vendedorAuthUid:"uid",status:"ABERTO",ativo:true,dataOperacional:"2026-12-30",saldoInicialCentavos:17700,saldoAtualCentavos:17700,carteiraInicialCentavos:0,carteiraFinalCentavos:0};
  const portfolio=[
    {id:"venda-ativa",clientePlataformaId:"empresa",vendedorAuthUid:"uid",statusVenda:"ATIVA",saldoDevedorCentavos:370300},
    {id:"recuperacao",clientePlataformaId:"empresa",vendedorAuthUid:"uid",statusVenda:"EM_RECUPERACAO",recuperacaoCreditoId:"rc",saldoDevedorCentavos:56000}
  ];
  const conf={caixa:{...box},dataOperacional:box.dataOperacional,versaoCalculo:"fechamento_backend_v1",conferenciaId:"hash",carteiraInicialCentavos:370300,carteiraFinalCentavos:370300,totalPagamentosCentavos:0,totalVendasCentavos:0,totalVendasNovasCentavos:0,totalVendasRenovadasCentavos:0,totalIngressosCentavos:0,totalGastosCentavos:0,totalRetiradasCentavos:0,totalRecolhimentosCentavos:0,totalPrevistoCentavos:25400,totalCobrancas:7,totalVisitadas:0,totalPagas:0,totalNaoPagas:0,caixaInicialCentavos:17700,caixaFinalEsperadoCentavos:17700};
  const model=runtime.window.modeloEmTeste;
  const result=model(box,{portfolio,portfolioReady:true,conferenciaSolicitada:true,conferencia:conf});
  assert.equal(result.walletInitial,370300);assert.equal(result.wallet,370300);assert.equal(result.expected,25400);assert.equal(result.clients,7);assert.equal(result.current,17700);
  assert.equal(model(box,{portfolio,portfolioReady:true}).wallet,370300);
  const awaiting=model(box,{portfolio,portfolioReady:true,conferenciaSolicitada:true,conferencia:{...conf,caixa:{...box,clientePlataformaId:"outra"}}});
  assert.equal(awaiting.wallet,null);assert.equal(awaiting.walletInitial,null);assert.equal(awaiting.expected,null);
});

test("detalhe do caixa agrupa parcelas da mesma baixa sem alterar valores, contrato ou registros",()=>{
  const vm=require("node:vm");
  const source=fs.readFileSync(path.join(root,"js/modules/caixas-supervisao.js"),"utf8");
  const start=source.indexOf("  function instantePagamento("),end=source.indexOf("  function dataRegistroJornadaHtml(",start);
  const ctx={text:v=>String(v??"").trim(),tenantOf:v=>v.clientePlataformaId,boxRef:v=>v.caixaId,
    day:v=>String(v??"").slice(0,10),amount:(v,n,f)=>v.valorCentavos??f};
  const agrupador=vm.runInNewContext(source.slice(start,end)+"\npagamentosExibicaoCaixa",ctx);
  const ts=(seconds,nanoseconds=100)=>({seconds,nanoseconds});
  const t=ts(1798641600),t2=ts(1798641600,200),tAnterior=ts(1798638000);
  const base={clientePlataformaId:"empresa-a",caixaId:"cx-a",vendedorAuthUid:"v-a",vendaId:"venda-a",clienteId:"cliente-a",dataOperacional:"2026-12-30",valorCentavos:6000,valorAnteriorCentavos:0,deltaCentavos:6000,criadoEm:t,atualizadoEm:t};
  const antigas=Array.from({length:7},(_,i)=>({...base,id:"receb-"+i,parcelaId:"p"+i}));
  const outros=[
    {...base,id:"outro-horario",parcelaId:"p8",criadoEm:t2,atualizadoEm:t2},
    {...base,id:"outra-venda",parcelaId:"p9",vendaId:"venda-b"},
    {...base,id:"outro-caixa",parcelaId:"p10",caixaId:"cx-b"},
    {...base,id:"outro-cliente",parcelaId:"p11",clienteId:"cliente-b"},
    {...base,id:"outro-vendedor",parcelaId:"p12",vendedorAuthUid:"v-b"},
    {...base,id:"sem-hora",parcelaId:"p13",criadoEm:"2026-12-30",atualizadoEm:"2026-12-30"}
  ];
  const registros=[...antigas,...outros],antes=JSON.stringify(registros);
  let exibidos=agrupador(registros);
  assert.equal(exibidos.length,7);assert.equal(exibidos.find(r=>r.v.quantidadeParcelasAgrupadas===7).valor,42000);
  assert.equal(exibidos.reduce((a,x)=>a+x.valor,0),registros.reduce((a,x)=>a+x.valorCentavos,0));
  assert.equal(JSON.stringify(registros),antes);
  // R$ 20 anteriores + R$ 40 pendentes na primeira parcela + 6 x R$ 60.
  const complemento={...antigas[0],criadoEm:tAnterior,atualizadoEm:t,valorAnteriorCentavos:2000,deltaCentavos:4000};
  exibidos=agrupador([complemento,...antigas.slice(1)]);
  assert.equal(exibidos.length,2);
  assert.equal(exibidos.find(x=>x.v.recebimentoAnteriorAcumulado).valor,2000);
  assert.equal(exibidos.find(x=>x.v.quantidadeParcelasAgrupadas===7).valor,40000);
  assert.equal(exibidos.reduce((a,x)=>a+x.valor,0),42000);
  // Correções negativas ou data sem precisão não presumem novo recebimento.
  assert.equal(agrupador([{...complemento,valorAnteriorCentavos:8000,deltaCentavos:-2000},antigas[1]]).length,2);
  assert.equal(agrupador([antigas[0],{...antigas[0],id:"outra-chave"}]).length,2);
  assert.match(source,/pagamentosExibicaoCaixa\(m\.payments\)\.map\(\(\{v,valor\}\)=>\(\{v,categoria:'pagamentos'/);
  assert.match(source,/pagamentosExibicaoCaixa\(m\.payments\)\.map\(\(\{v,valor\}\)=>\(\{v,type:'Recolhido'/);
  assert.match(source,/sum\(payments,\['valorRecebido','valorPago','valor'\]\)/);
});
