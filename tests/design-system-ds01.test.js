"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const css=require("./atlas-vetor-source.cjs").section("foundation");
const roles=["master-global","master-local","vendedor","supervisor","financeiro","auditor","captador","usuario-integro"];
test("DS-01 é uma única camada final nos oito painéis, não altera o login aprovado",()=>{
 for(const role of roles){
   const html=fs.readFileSync(path.join(root,role+".html"),"utf8");
   const link="css/integro-atlas-vetor-base.css?v=20261230-fonte-unica";
   assert.equal(html.split(link).length-1,1,role);
   assert.ok(html.indexOf(link)>html.indexOf("css/integro-form-focus.css"),role);
   assert.ok(html.indexOf(link)<html.indexOf("</head>"),role);
 }
 assert.doesNotMatch(fs.readFileSync(path.join(root,"index.html"),"utf8"),/integro-atlas-vetor-base\.css/);
});
test("tokens da folha DS-01 e estados semânticos têm uma referência única",()=>{
 for(const hex of ["#071428","#11233d","#ff8a00","#ffb25c","#fff","#dce4ee","#137a48","#2463a5","#8a6300","#a95300","#b12a40"]){assert.ok(css.includes(hex),hex);}
 for(const token of ["--ds01-control: 44px","--ds01-radius-field: 8px","--ds01-radius-card: 10px","--ds01-radius-panel: 10px","--ds01-focus"])assert.ok(css.includes(token),token);
 assert.match(css,/aria-invalid="true"/);
 assert.match(css,/:user-invalid/);
 assert.match(css,/:focus-visible/);
 assert.match(css,/:disabled/);
 assert.match(css,/font-size:16px!important/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
test("KPI de recuperação preserva hidden e detalhes; menus e shells não são reimplementados",()=>{
 assert.match(css,/\.dashboard-kpis-primary > \.kpi-card\[data-dashboard-card\]:not\(#dashboardRecuperacaoCard\)/);
 assert.match(css,/#dashboardRecuperacaoCard\[data-dashboard-card\]/);
 assert.doesNotMatch(css,/\bdisplay\s*:\s*none/);
 assert.doesNotMatch(css,/\bz-index\s*:/);
 assert.doesNotMatch(css,/#integroSidebarMenu|\.iv-sidebar-children|\.sidebar\.collapsed/);
 assert.match(css,/\.kpi-progress,\.kpi-breakdown,\.dashboard-recuperacao-atalho/);
 assert.match(css,/\.btn-cobrar-clean/);
 assert.doesNotMatch(css,/:is\(\.topbar,\.integro-global-header\)/);
});
test("faixa lateral de status continua sob controle da semântica da seção",()=>{
 assert.match(css,/border-block-color:var\(--ds01-border\);border-inline-end-color:var\(--ds01-border\)/);
 assert.match(css,/\.unified-approval-card:has\(\.unified-record-meta > \.unified-badge:first-child\.ok\)/);
 assert.match(css,/\.unified-approval-card:has\(\.unified-record-meta > \.unified-badge:first-child\.aviso\)/);
 assert.match(css,/\.unified-approval-card:has\(\.unified-record-meta > \.unified-badge:first-child\.erro\)/);
});

test("DS-01.2: busca composta, abas e gavetas são componentes transversais, não exceções de perfil",()=>{
 const shared=css.slice(css.indexOf("/* DS-01.2"),css.indexOf("/* DS-01.3"));
 for(const selector of [".ig-query-field",".vendedor-operacao-busca",".mg-clientes-search",".mgui-search",".movu-search",".cx-searchbar>label"]){
  assert.ok(shared.includes(selector),selector);
 }
 assert.match(shared,/>input\[type="search"\]:is\(:focus,:focus-visible,\[aria-invalid="true"\],:user-invalid\) \{\s*border:0!important;border-radius:0!important/);
 assert.match(shared,/:has\(>input\[type="search"\]:focus\)/);
 assert.match(shared,/:has\(>input\[type="search"\]\[aria-invalid="true"\]\)/);
 assert.match(shared,/button:is\(\.active,\[aria-selected="true"\]\):not\(:disabled\):not\(\[aria-disabled="true"\]\):not\(\[hidden\]\)/);
 assert.match(shared,/\.ig-filter-head,\.vendedor-filtros-head/);
 assert.doesNotMatch(shared,/\.perfil-vendedor|data-perfil-integro|display\s*:|z-index\s*:/);
 const firebase=JSON.parse(fs.readFileSync(path.join(root,"firebase.json"),"utf8"));
 assert.ok(firebase.hosting.headers.some(e=>e.source==="/css/integro-atlas-vetor-base.css"&&e.headers.some(h=>h.key==="Cache-Control"&&h.value.includes("no-cache"))));
});

test("DS-01.3: cabeçalhos comuns, ações de segurança e indicadores do Global preservam contraste",()=>{
 const shared=css.slice(css.indexOf("/* DS-01.3"));
 assert.match(shared,/\.account-security-grid \.config-inline-actions\{\s*display:grid!important;grid-template-columns:minmax\(0,1fr\)/);
 assert.match(shared,/\.indicacoes-actions-popover\{\s*left:0!important;right:auto!important/);
 assert.match(shared,/\.mgd-stats>button\.mgd-stat\[data-kpi\][^}]*background:var\(--ds01-stat-light\)/s);
 assert.match(shared,/\.integro-chat-search\):has\(>input\)/);
 assert.doesNotMatch(shared,/display\s*:\s*none|z-index\s*:/);
});

test("DS-01: gate de PR executa jornadas reais e falha com qualquer regressão",()=>{
 const workflow=fs.readFileSync(path.join(root,".github/workflows/contrato-visual-ds01.yml"),"utf8");
 const runner=fs.readFileSync(path.join(root,"scripts/run-ds01-visual.py"),"utf8");
 for(const pathGlob of ["css/**","*.html","js/**","scripts/validate-*.py","scripts/run-ds01-visual.py"])assert.ok(workflow.includes('"'+pathGlob+'"'),pathGlob);
 for(const fixture of ["validate-ds01-visual.py","validate-ds01-legacy-visual.py","validate-cabecalhos-gavetas.py","validate-cliente-cabecalho.py","validate-busca-unica.py","validate-cliente-foto-visual.py","validate-vendedor-cliente-form-visual.py","validate-cfe-overview-visual.py","validate-clientes-rolagem-visual.py","validate-cards-estados-visual.py"]){
   assert.ok(runner.includes('"'+fixture+'"'),fixture);
   assert.ok(fs.existsSync(path.join(root,"scripts",fixture)),fixture);
 }
 assert.match(workflow,/python scripts\/run-ds01-visual\.py --output ds01-visual-result/);
 assert.match(workflow,/if: always\(\)/);
 assert.doesNotMatch(workflow,/continue-on-error|firebase deploy|secrets\./);
 assert.match(runner,/timeout=timeout/);
 assert.match(runner,/if code==0 and not evidence\.exists\(\):code=125/);
 assert.match(runner,/if observed!=expected/);
 assert.match(runner,/raise SystemExit\(1 if failures else 0\)/);
 assert.doesNotMatch(runner,/shell=True/);
});
