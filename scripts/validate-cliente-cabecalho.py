"""Real Master Local client drawer geometry, fake profile and viewport/keyboard proxy."""
from pathlib import Path
import argparse, ast, json
from lxml import html as lxml_html
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",required=True);args=p.parse_args()
root=Path(__file__).resolve().parents[1]
html=(root/"master-local.html").read_text()
def trecho(a,b):
    i=html.index(a)
    return html[i:html.index(b,i)]
source=trecho("  let cachePerfilClientesMaster =", "  function opcoesVendedores(")+trecho("  const PAISES_TELEFONE_CLIENTE =", "  window.renderTelaAdicionarCliente =")+trecho("  function coletarDadosEdicaoClienteMaster()", "  window.abrirEdicaoClienteOperacional")
fixture=ast.parse((root/"scripts/validate-cliente-foto-visual.py").read_text())
setup=next(ast.literal_eval(node.value) for node in fixture.body if isinstance(node,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="setup" for t in node.targets))
doc=lxml_html.fromstring(html)
styles=[]
for el in doc.xpath("//head/style|//head/link[@rel='stylesheet']"):
    if el.tag=="style":styles.append(el.text or "")
    else:
        local=root/(el.get("href","").split("?")[0])
        if local.is_file():styles.append(local.read_text())
styles.append(trecho("    .clientes-master-searchbar{","    .cliente-op-form-actions{position:sticky;bottom:0;background:"))
# The production form's action row is sticky; load the remainder of the actual local CSS.
styles.append(trecho("    .cliente-op-form-actions{position:sticky;bottom:0;background:","  document.head.appendChild(css);").split("`;",1)[0])
results=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in [320,390,412,1440]:
        page=b.new_page(viewport={"width":width,"height":820})
        page.set_default_timeout(5000)
        page.route("**/*",lambda route:route.abort())
        classes="integro-shell-ready integro-topnav-pattern has-external-menu-trigger"+(" integro-mobile-app-mode" if width<760 else "")
        page.set_content('<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+''.join(styles)+'</style><button id=globalMenu data-integro-menu-trigger type=button class=hamburger aria-label="Abrir menu">☰</button><main class=main><div id=fixtureTitle class=topbar>Clientes</div><div id=clientes class="screen active"><button id=fixtureOpen onclick="abrirPerfilClienteMaster(\'op-a\')">Visualizar ficha</button></div></main><div id=drawer class=drawer></div>')
        page.evaluate("""cls=>{document.body.className=cls;document.body.dataset.integroPage='master-local';document.documentElement.dataset.perfilIntegro='master_local'}""",classes)
        page.add_script_tag(content=setup+source)
        page.add_script_tag(content=(root/"js/services/clientes-service.js").read_text())
        page.evaluate("""fakeA.nome='CLIENTE FICTÍCIO COM NOME COMPLETO EXTENSO PARA TESTAR QUEBRA DE LINHA';fakeA.fotoPerfilUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aI2sAAAAASUVORK5CYII=';startList()""")
        # open through the real profile function
        page.locator("#fixtureOpen").click()
        header=page.locator("#drawer.show .drawer-side-header")
        header.wait_for()
        geometry=header.evaluate("""h=>{const rect=e=>{let r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}};return {head:rect(h),title:rect(h.querySelector('h2')),wrap:rect(h.firstElementChild),close:rect(h.querySelector('button')),align:getComputedStyle(h.querySelector('h2')).textAlign,bg:getComputedStyle(h).backgroundImage,menu:getComputedStyle(document.querySelector('#globalMenu')).visibility,headerOverflow:h.scrollWidth-h.clientWidth}}""")
        print(width,geometry,flush=True)
        assert geometry["menu"]=="hidden"
        assert geometry["align"]=="center"
        assert abs(geometry["head"]["x"]+geometry["head"]["w"]/2-geometry["wrap"]["x"]-geometry["wrap"]["w"]/2)<=2
        assert geometry["wrap"]["right"]<=geometry["close"]["x"]+1
        assert geometry["close"]["w"]>=44 and geometry["close"]["h"]>=44
        assert geometry["headerOverflow"]<=1 and "linear-gradient" in geometry["bg"]
        assert page.locator("#opClienteFotoPreview img").count()==1
        field=page.locator("#opClienteObservacoes")
        field.scroll_into_view_if_needed();field.focus();field.fill("OBSERVAÇÃO FICTÍCIA")
        assert field.evaluate("(e)=>document.activeElement===e && e.getBoundingClientRect().height>0")
        if width<760:
            page.set_viewport_size({"width":width,"height":460})
            page.add_script_tag(content=(root/"js/integro-field-viewport.js").read_text())
            field.focus();field.scroll_into_view_if_needed()
            rect=field.bounding_box()
            assert rect and rect["y"]<460 and rect["y"]+rect["height"]>0
            page.set_viewport_size({"width":width,"height":820})
        save=page.locator("#btnSalvarClienteOp")
        save.scroll_into_view_if_needed()
        assert save.is_visible() and save.is_enabled()
        assert page.evaluate("document.querySelector('.drawer-side-body').scrollHeight>document.querySelector('.drawer-side-body').clientHeight")
        header.get_by_role("button",name="Fechar",exact=True).click()
        assert page.locator("#drawer.show").count()==0
        assert page.evaluate("getComputedStyle(document.querySelector('#globalMenu')).visibility")!="hidden"
        results.append({"width":width,"centered":True,"no_overlay":True,"photo":True,"save_reachable":True,"viewport_focus":True,"close_restores_menu":True})
        page.close()
    b.close()
Path(args.output).write_text(json.dumps(results,indent=2))
print("4/4 cabeçalhos aprovados")
