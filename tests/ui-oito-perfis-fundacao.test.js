"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const roles=["master-global","master-local","vendedor","supervisor","financeiro","auditor","captador","usuario-integro"];
const css=fs.readFileSync(path.join(root,"css/integro-ui-fundacao-20261126.css"),"utf8");

test("Oito painéis carregam a fundação visual após a navegação com sininho",()=>{
 for(const role of roles){
   const html=fs.readFileSync(path.join(root,role+".html"),"utf8");
   const link="css/integro-ui-fundacao-20261126.css?v=20261126-oito-perfis-v1";
   assert.equal(html.split(link).length-1,1,"CSS único para "+role);
   assert.ok(html.indexOf(link)>html.indexOf("css/integro-sidebar-notifications.css"),"Sininho tem prioridade: "+role);
   assert.ok(html.indexOf(link)<html.indexOf("</head>"),"CSS no head: "+role);
   assert.match(html,new RegExp("data-integro-page=[\\\"']"+role+"[\\\"']"));
 }
});
test("Design System cobre campos, ações e tabelas sem modificar componentes financeiros",()=>{
 for(const token of [".form-input",".form-select",".form-textarea",".form-group",
  ".form-grid",".field-grid","button.primary-btn","button.btn-primary",".modal-actions",
  ".table-wrap",".clientes-table-wrap",".cx-table-scroll"]){
   assert.ok(css.includes(token),"Componente ausente: "+token);
 }
 assert.match(css,/--igui-radius-control/);
 assert.match(css,/--igui-control-height/);
 assert.match(css,/font-variant-numeric:tabular-nums/);
 assert.match(css,/overflow-x:auto/);
 assert.doesNotMatch(css,/\.integro-sidebar-brand-notifications\s*\{/);
 assert.doesNotMatch(css,/\.cx-approved-metrics\s*\{/);
 assert.doesNotMatch(css,/#[a-z]*NotificationButton\s*\{/);
});
test("Campos inválidos, foco visível e estado desabilitado estão estilizados",()=>{
 assert.match(css,/\[aria-invalid="true"\]/);
 assert.match(css,/:focus-visible/);
 assert.match(css,/:disabled/);
 assert.match(css,/\[type="checkbox"\]/);
 assert.match(css,/\[type="file"\]/);
});
test("Mobile mantém tipografia legível, formulários em uma coluna e movimentos reduzidos",()=>{
 assert.match(css,/@media\(max-width:640px\)/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/font-size:16px/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
 assert.doesNotMatch(css,/!important/);
});

test("ícones continuam disponíveis sem Google Fonts e não expandem ligaduras no layout",()=>{
 const file=path.join(root,"assets/fonts/material-symbols-rounded.woff2");
 const font=fs.readFileSync(file);
 assert.equal(font.subarray(0,4).toString(),"wOF2");
 assert.ok(font.length>50000&&font.length<500000,"fonte estática otimizada");
 assert.match(css,/@font-face\s*\{[\s\S]*?\.\.\/assets\/fonts\/material-symbols-rounded\.woff2/);
 assert.match(css,/font-display:\s*block/);
 assert.match(css,/:where\(\.material-symbols-rounded,\.material-symbols-outlined,\.material-symbols-sharp\)\s*\{[\s\S]*?width:\s*1em;[\s\S]*?overflow:\s*hidden/);
 assert.match(fs.readFileSync(path.join(root,"assets/fonts/LICENSE-material-symbols.txt"),"utf8"),/Apache License/);
});

test("área Usuários e Permissões não expande o painel por causa da tabela ou das abas",()=>{
 assert.match(css,/\.usuarios-permissoes-shell\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,1fr\)/);
 assert.match(css,/\.usuarios-permissoes-shell > \*[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%/);
 assert.match(css,/\.usuarios-permissoes-tabs\s*\{[\s\S]*?overflow-x:\s*auto/);
});

test("cadastros e relatórios financeiros encolhem abaixo de 350px sem cortar os painéis",()=>{
 const code=fs.readFileSync(path.join(root,"js/modules/controle-financeiro-empresarial.js"),"utf8");
 assert.match(code,/minmax\(min\(100%,320px\),1fr\)/);
 const atlas=fs.readFileSync(path.join(root,"css/integro-atlas-vetor.css"),"utf8");
 assert.match(code,/cfe-report-chart-grid/);
 assert.match(atlas,/\.cfe-report-chart-grid\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(atlas,/@media\(max-width:760px\)\{[\s\S]*?\.cfe-report-chart-grid\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
 assert.doesNotMatch(code,/minmax\((?:320|350)px,1fr\)/);
});
