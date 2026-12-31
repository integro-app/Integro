"""Real filter drawer with extracted application markup and synthetic callbacks, no Firebase."""
import argparse,json,re
from pathlib import Path
from lxml import html
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",required=True);args=p.parse_args()
r=Path(__file__).resolve().parents[1]
def source(path):return (r/path).read_text()
def cut(path,start,end):
    s=source(path);i=s.index(start);return s[i:s.index(end,i)]
def section(path,id):
    return html.tostring(html.fromstring(source(path)).get_element_by_id(id),encoding="unicode")
vendedor=source("js/vendedor-unificado.js")
sales=section("master-local.html","vendas")
collect=cut("js/vendedor-unificado.js",'<div id="abaCobrancas" role="tabpanel"','<div id="abaVendasDia" role="tabpanel"')
vendasseller=cut("js/vendedor-unificado.js",'<div id="abaVendasDia" role="tabpanel"','<div id="abaFechamentoCaixa"')
vendasseller=vendasseller.replace('style="display:none"','')
auditor=section("auditor.html","auditoriaAuditorPanel")
audun=cut("js/modules/auditoria-unificada.js",'<div class="unified-filterbar is-wide">','<div id="audContent"')
captador=cut("js/modules/captador-unificado.js",'<div class="unified-filterbar"><input id="capBusca"','<div id="capLista"')
fin=cut("js/modules/financeiro-unificado.js",'<div class="unified-filterbar is-wide">','  function renderEntries()')
# exact HTML shape, replace interpolated option arrays with fictitious option labels
fin=fin.split('`;',1)[0];fin=re.sub(r'\$\{[^{}]*\}',"",fin)
setup="""
let calls=[];
function snapshot(){return Object.fromEntries([...document.querySelectorAll('main input,main select')].filter(x=>x.id).map(x=>[x.id,x.type==='checkbox'?x.checked:x.value]))}
function fixtureApply(){calls.push(snapshot())}
const buscarVendasMasterLocal=fixtureApply, buscarCobrancasVendedor=fixtureApply, renderVendasDia=fixtureApply, renderAuditoria=fixtureApply;
window.IntegroAcesso={acessoUsuario:()=>({perfil:'master_local'})};window.State={getUsuario:()=>({})};
window.carregarEquipesFiltroVendasMasterLocal=async()=>{};
window.IntegroAuditoriaUnificada={readFilters:fixtureApply,state:{},load:fixtureApply};
window.IntegroCaptadorUnificado={load:fixtureApply,renderList:fixtureApply};
window.IntegroFinanceiroUnificado={readFilters:fixtureApply,clearFilters:fixtureApply};
"""
basecss="main{max-width:100%;padding:8px}.screen{display:block}.screen[hidden]{display:none}body{margin:0;font-family:Arial;--line:#ddd;--text:#13263e;--orange:#ff8a00} *{box-sizing:border-box} .unified-panel,.panel,.section-card{padding:10px;min-width:0}"
css=basecss+source("css/integro-filter-drawer.css")+source("css/integro-atlas-vetor-base.css").split("/* AV-BASE:BEGIN foundation */")[1].split("/* AV-BASE:END foundation */")[0]
configurations=[
 ("vendas-master",sales,"vendaBuscaTexto","vendaFiltroDocumento","12345678901"),
 ("cobrancas-vendedor",'<section class="screen active"><div class="section-card">'+collect+'</div></section>',"buscaCobrancaInput","filtroCobrancaPago",True),
 ("vendas-vendedor",'<section class="screen active"><div class="section-card">'+vendasseller+'</div></section>',"buscaVendaVendedorInput","filtroVendaAtiva",True),
 ("auditor",auditor,"buscaAuditor","inicioAuditor","2026-12-27"),
 ("auditoria-unificada",'<section class="screen active"><div class="unified-panel">'+audun+'</div></section>',"audSearch","audStart","2026-12-27"),
 ("captador-unificado",'<section class="screen active"><div class="unified-panel">'+captador+'</div></section>',"capBusca","capFiltro","RECEBIDA"),
 ("financeiro-unificado",'<section class="screen active"><div class="unified-panel">'+fin+'</div></section>',"finBusca","finValorMin","100"),
]
results=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in [320,390,412,1440]:
      for name,markup,primary,criterion,value in configurations:
        page=b.new_page(viewport={"width":width,"height":820})
        page.set_default_timeout(5000)
        page.route("**/*",lambda route:route.abort())
        page.set_content('<meta name=viewport content="width=device-width,initial-scale=1"><style>'+css+'</style><button id=menuFixture class=hamburger data-integro-menu-trigger aria-label="Abrir menu">☰</button><main>'+markup+'</main>')
        page.evaluate("document.body.dataset.integroPage='master-local'")
        page.add_script_tag(content=setup)
        if name=="vendas-master":
            page.evaluate("""document.querySelector('#vendas').classList.add('active');document.querySelector('#vendaFiltroDataInicio').value='2026-12-28';document.querySelector('#vendaFiltroDataFim').value='2026-12-28';document.querySelector('#vendaFiltroEquipes').innerHTML='<label><input type="checkbox" data-nome="Norte" value="norte">Norte</label>'""")
        page.add_script_tag(content=source("js/integro-filter-drawer.js"))
        page.locator(".ig-querybar [data-ig-query-input]").wait_for()
        assert page.locator(".ig-querybar [data-ig-query-input]:visible").count()==1,(name,width)
        main=page.locator(".ig-querybar [data-ig-query-input]")
        main.fill("FICTÍCIO")
        trigger=page.locator(".ig-querybar [data-ig-filter-trigger]")
        assert trigger.get_attribute("aria-haspopup")=="dialog"
        if name not in ("vendas-master","cobrancas-vendedor","vendas-vendedor") and width<=600:
            assert page.locator(".ig-querybar").evaluate("(e)=>e.scrollWidth<=e.clientWidth+2 && Math.abs(e.querySelector('label').getBoundingClientRect().top-e.querySelector('button').getBoundingClientRect().top)<3")
            assert trigger.get_attribute("aria-label")=="Filtros da consulta"
        trigger.click()
        drawer=page.locator("#integroFilterDrawer")
        drawer.wait_for()
        header=drawer.locator(".ig-filter-head")
        geo=header.evaluate("""h=>{const a=h.getBoundingClientRect(),t=h.firstElementChild.getBoundingClientRect(),c=h.lastElementChild.getBoundingClientRect();return {delta:Math.abs(a.x+a.width/2-t.x-t.width/2),left:c.left,right:t.right,w:c.width,h:c.height,menu:getComputedStyle(document.getElementById('menuFixture')).visibility,align:getComputedStyle(h.querySelector('h2')).textAlign}}""")
        assert geo['delta']<=2 and geo['right']<=geo['left']+1 and geo['w']>=44 and geo['h']>=44 and geo['menu']=='hidden' and geo['align']=='center',geo
        assert drawer.locator('[data-ig-original-id="'+primary+'"]').count()==0,(name,width)
        field=drawer.locator('[data-ig-original-id="'+criterion+'"]')
        if isinstance(value,bool):field.check()
        elif field.evaluate("el=>el.tagName")== "SELECT":field.select_option(value)
        else:field.fill(value)
        if name=="vendas-master":
            for id in ["vendaFiltroDocumento","vendaFiltroTelefone","vendaFiltroVendedor"]:
                assert drawer.locator('[data-ig-original-id="'+id+'"]').is_visible(),id
            drawer.locator('[data-ig-original-id="vendaFiltroEquipes"]').locator("xpath=..").locator("summary").click()
            drawer.locator('[data-ig-original-id="vendaFiltroEquipes"] input').check()
        page.keyboard.press("Escape")
        assert drawer.count()==0 and trigger.get_attribute("aria-expanded")=="false"
        assert page.evaluate("getComputedStyle(document.getElementById('menuFixture')).visibility")!="hidden"
        assert page.evaluate("document.activeElement===document.querySelector('.ig-querybar [data-ig-filter-trigger]')")
        trigger.click();drawer.wait_for()
        field=drawer.locator('[data-ig-original-id="'+criterion+'"]')
        if isinstance(value,bool):field.check()
        elif field.evaluate("el=>el.tagName")== "SELECT":field.select_option(value)
        else:field.fill(value)
        assert drawer.locator(".ig-filter-side").evaluate("(e)=>e.scrollWidth<=e.clientWidth+2"),(name,width)
        drawer.locator("[data-ig-filter-apply]").click();drawer.wait_for(state="detached")
        page.wait_for_function("calls.length>0")
        assert page.evaluate("id=>document.getElementById(id).value",primary)=="FICTÍCIO",(name,width)
        assert page.evaluate("id=>{let e=document.getElementById(id);return e.type==='checkbox'?e.checked:e.value}",criterion)==value,(name,width)
        submit=page.locator(".ig-querybar [data-ig-query-submit]:visible")
        if submit.count():
            page.evaluate("calls=[]")
            main.fill("OUTRO")
            submit.click()
            page.wait_for_function("calls.length>0")
            assert page.evaluate("id=>document.getElementById(id).value",primary)=="OUTRO"
        if name=="vendas-master":
            trigger.click();drawer.wait_for()
            drawer.get_by_role("button",name="Limpar filtros",exact=True).click()
            assert drawer.locator('[data-ig-original-id="vendaFiltroDataInicio"]').input_value()==page.evaluate("new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'})")
            drawer.locator("[data-ig-filter-apply]").click()
            assert page.evaluate("document.getElementById('vendaBuscaTexto').value")== "OUTRO"
        results.append({"route":name,"width":width,"one_search":True,"apply":True,"escape_focus":True,"criteria_preserved":True})
        page.close()
    b.close()
Path(args.output).write_text(json.dumps(results,indent=2))
print(len(results),"combinações aprovadas")
