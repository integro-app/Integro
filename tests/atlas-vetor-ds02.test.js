const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("Atlas + Vetor carregado ao final dos nove HTMLs",()=>{for(const p of ["index.html","master-local.html","master-global.html","usuario-integro.html","vendedor.html","supervisor.html","financeiro.html","captador.html","auditor.html"]){const h=read(p);assert.equal((h.match(/css\/integro-atlas-vetor\.css/g)||[]).length,1,p);assert.ok(h.indexOf("css/integro-atlas-vetor.css")>h.lastIndexOf("css/integro-form-focus.css"),p);}});
test("Atlas + Vetor separa cores semânticas e comandos e preserva os handlers",()=>{const css=read("css/integro-atlas-vetor.css");for(const s of ["#071428","#11233d","#ff8a00","data-ds01-finance","cfe-overview-soon","cliente360-kpis","integro-fechamento-resultado","btn-pago-clean","btn-nao-pago-clean",":disabled","prefers-reduced-motion"])assert.ok(css.includes(s),s);const js=read("js/vendedor-operacao.js");assert.match(js,/btn-pago-clean[^\n]+abrirPagamentoCliente[^\n]+<span>Pago<\/span>/);assert.match(js,/btn-nao-pago-clean[^\n]+abrirNaoPagamentoVenda[^\n]+<span>Não pago<\/span>/);assert.ok(JSON.parse(read("firebase.json")).hosting.headers.some(e=>e.source==="/css/integro-atlas-vetor.css"&&e.headers.some(h=>h.key==="Cache-Control"&&h.value.includes("no-cache"))));});

test("As fontes compartilhadas não contêm mais as antigas diagonais ou modelo Executivo de gradiente",()=>{
  const paths=["integro-ds01.css","integro-cards-executivo.css","integro-tabs-ds01.css","integro-financial-colors.css","dashboard-master-local.css","caixas-layout-aprovado.css","cliente-gestao-final.css","integro-chat-mobile.css","vendedor-operacao.css"];
  for(const name of paths){
    const source=read("css/"+name);
    assert.doesNotMatch(source,/clip-path:\s*polygon\(100% 0,\s*100% 100%,\s*0 100%\)/,name);
    assert.doesNotMatch(source,/linear-gradient\(125deg,#(?:ffffff|fff) 8%,var\(--(?:dsf-light|ds01-stat-light|seller-client-light)\)/,name);
    assert.doesNotMatch(source,/linear-gradient\(108deg,var\(--(?:dsf-light|ds01-stat-light)/,name);
    assert.doesNotMatch(source,/linear-gradient\((?:115|135)deg,\s*#071a33,\s*#112c4c\)/i,name);
  }
  assert.match(read("css/integro-tabs-ds01.css"),/--ds01-tab-active:#FF8A00/);
  assert.match(read("css/integro-cards-executivo.css"),/--exec-radius:10px/);
  assert.match(read("css/integro-ds01.css"),/--ds01-drawer-bg: linear-gradient\(#ff8a00,#ff8a00\)/);
});

test("cada painel declara as rotas reais e o financeiro agrupa a prioridade com suas contas",()=>{
  const roles={"master-local":31,"master-global":10,"usuario-integro":6,"vendedor":7,"supervisor":4,"financeiro":9,"captador":4,"auditor":2};
  for(const [role,count] of Object.entries(roles)){
    const h=read(role+".html");
    assert.equal([...h.matchAll(/<section[^>]*data-av-page="([^"]+)"/g)].length,count,role);
  }
  const finance=read("js/modules/controle-financeiro-empresarial.js");
  assert.match(finance,/class="av-fin-priority cfe-overview-/);
  assert.match(finance,/class="av-account-icon material-symbols-rounded"/);
  const local=read("master-local.html");
  assert.match(local,/class="av-entity-row" data-cliente-status/);
  assert.match(local,/class="av-entity-row" role="row" data-venda-id/);
  assert.match(local,/class="av-entity-row" data-lead-status/);
});
