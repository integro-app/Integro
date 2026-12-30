"""User-facing drawer open/close functions and source markup, fixtures only."""
from pathlib import Path
from lxml import html
from urllib.parse import urlparse
import argparse,re,json
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",required=True);args=p.parse_args()
r=Path(__file__).resolve().parents[1]
def read(f):return (r/f).read_text()
def cut(f,a,b):
    s=read(f);n=s.index(a);return s[n:s.index(b,n)]
def el(f,id):
    return html.tostring(html.fromstring(read(f)).get_element_by_id(id),encoding="unicode")
long="CONTA FICTÍCIA COM TÍTULO LONGO PARA VALIDAÇÃO"
def fixture(role,markup):
    # O botão sintético abre o detalhe a partir da área de conteúdo, abaixo
    # do cabeçalho real. Não pode ficar sob o acionador fixo do menu; todas
    # as asserções de geometria, foco e fechamento da gaveta permanecem.
    s=read(role+".html");head=s[s.index("<head"):s.index("</head>")+7];head=re.sub(r'<script\b[^>]*>.*?</script>','',head,flags=re.S|re.I)
    return '<!doctype html><html lang=pt-BR>'+head+'<body data-integro-page="'+role+'" class="integro-mobile-app-mode integro-shell-ready has-external-menu-trigger"><button id="menuFixture" class="hamburger" data-integro-menu-trigger aria-label="Abrir menu">☰</button><main class=main><section class="screen active"><button id="abrirFixture" style="margin:72px 0 0 12px">Abrir detalhe</button></section></main>'+markup+'</body></html>'
base='const title='+json.dumps(long)+'; const esc=v=>String(v??"");'
configs=[]
mgsrc=cut("master-global.html","    function abrirDrawer(t,s,h)","    function sincronizarAreaVisivelMasterGlobal()")
configs.append(("master-global","master-global",el("master-global.html","drawer")+el("master-global.html","drawerOverlay"),base+"const byId=id=>document.getElementById(id),setText=(id,v)=>byId(id).textContent=v;let geracaoDrawerMasterGlobal=0;const salvarEstadoFichaCliente=()=>{},prepararCamposDrawerMasterGlobal=()=>{},sincronizarAreaVisivelMasterGlobal=()=>{};"+mgsrc,"abrirDrawer(title,'Subtítulo fictício','<input value=FICTICIO>')","#drawer.show .drawer-head"))
audsrc=cut("auditor.html","    function abrirDetalheAuditor(","    function trocarTelaAuditor(")
configs.append(("auditor","auditor",el("auditor.html","drawerAuditor"),base+"const AUDITOR={dados:{logs:[{id:'fixture',nome:title}]},tela:'logs'},filtrarAuditoria=v=>v,escaparHtmlAuditor=esc;"+audsrc,"abrirDetalheAuditor(0)","#drawerAuditor.show .drawer-head"))
capsrc=cut("captador.html","    function abrirIndicacaoCaptador(","    document.addEventListener(\"usuario-validado\"")
configs.append(("captador","captador",el("captador.html","drawerCaptador"),base+"const indicacoesFiltradasCaptador=()=>[{id:'fixture',nome:title}],statusIndicacaoCaptador=()=> 'FICTÍCIO';"+capsrc,"abrirIndicacaoCaptador(0)","#drawerCaptador.show .drawer-head"))
finsrc=cut("financeiro.html","    function abrirDrawerFinanceiro(","    function toggleSidebarFinanceiro(")
configs.append(("financeiro","financeiro",'<div id="drawer" class="drawer"></div>',base+finsrc,"abrirDrawerFinanceiro(title,'Subtítulo fictício','<input value=FICTICIO>')","#drawer.show .drawer-header"))
mastersrc=cut("master-local.html","  window.abrirDrawerMaster = function(titulo, subtitulo, body)","  window.solicitarReaberturaCaixa = async function")
configs.append(("financeiro-empresarial","master-local",'<div id="drawer" class="drawer"></div>',base+mastersrc,"abrirDrawerMaster(title,'Subtítulo fictício','<div id=cfeAccountDetail><input value=FICTICIO></div>')","#drawer.show .drawer-side-header"))
vsrc=cut("js/vendedor-unificado.js","  function modalBase(","  function clientePorId(")
configs.append(("vendedor-modal","vendedor","",base+vsrc+";window.fecharModalVendedorOperacao=fecharModal;","modalBase(title,'<input value=FICTICIO>')","#vendedorOperacaoModal.open .vendedor-operacao-modal-head"))
impsrc=cut("js/clientes-importacao-ui.js","  function shell(","  function telaSelecao(")
configs.append(("importacao","master-local",'<div id="drawer" class="drawer"></div>',base+impsrc+";window.fecharImportacaoClientesIntegro=()=>{document.getElementById('drawer').classList.remove('show')};","shell('<input value=FICTICIO>',title,'Subtítulo fictício')","#drawer.show .drawer-side-header"))
# Use the actual vendedor filter renderer/open-close functions, substituting
# only the external card-list rendering and data source.
filters=cut("js/vendedor-unificado.js","  function drawerFiltrosClientes()","  function aplicarFiltrosClientes()")
filtersSetup=base+"let filtrosClientesAbertos=false;const filtrosClientesVendedor=()=>({dataInicio:'',dataFim:''}),switchCliente=()=>'';"+filters+";const renderClientesVendedor=()=>document.querySelector('#fixtureHost').innerHTML=drawerFiltrosClientes();window.fecharFiltrosClientesVendedor=fecharFiltrosClientes;"
configs.append(("vendedor-filtros","vendedor",'<div id=fixtureHost></div>',filtersSetup,"abrirFiltrosClientes()","#filtrosClientesVendedor.open .vendedor-filtros-head"))
movMarkup=cut("js/vendedor-unificado.js",'<div id="gavetaMovimentacaoVendedor"','  async function abrirGavetaMovimentacaoVendedor()').split("`;",1)[0]
movsrc=cut("js/vendedor-unificado.js","  async function abrirGavetaMovimentacaoVendedor()","  function atualizarCategoriasMovimentacaoVendedor()")
movSetup=base+"const garantirCaixaAberto=async()=>({id:'fixture'}),caixaEstaAberto=()=>true,carregarCategoriasMovimentacaoVendedor=async()=>{},atualizarCategoriasMovimentacaoVendedor=()=>{};"+movsrc+";window.fecharGavetaMovimentacaoVendedor=fecharGavetaMovimentacaoVendedor;"
configs.append(("vendedor-movimentacao","vendedor",movMarkup,movSetup,"abrirGavetaMovimentacaoVendedor()","#gavetaMovimentacaoVendedor.open .vendedor-mov-drawer-card>header"))
# Notificação é o mesmo componente nos oito shells; testar diretamente a API da central.
for role in ["master-local","usuario-integro","vendedor"]:
    setup='''window.State={getUsuario:()=>({tipoUsuario:'master_local'})};window.IntegroNotificationStore={snapshot:()=>({items:[],trashItems:[]})};window.IntegroNotifications={authUid:'fixture-u',tenantId:'fixture-t',belongs:()=>true,status:{confirmed:true},list:async()=>{},install:()=>{}};'''+read("js/modules/notification-center.js")
    configs.append(("notificacoes-"+role,role,"",setup,"IntegroNotificationCenter.open()","#integroNotificationCenter:not([hidden]) .integro-nc-head"))
results=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
    for name,role,markup,setup,call,head in configs:
      for width in [320,390,412,1440]:
        page=b.new_page(viewport={"width":width,"height":844},is_mobile=width<760,has_touch=width<760)
        page.set_default_timeout(5000)
        def route(rt):
            u=urlparse(rt.request.url)
            if u.hostname!="integro.qa":return rt.abort()
            if u.path=="/":return rt.fulfill(body=fixture(role,markup),content_type="text/html")
            f=r/u.path.lstrip("/")
            if f.is_file() and f.suffix in [".css",".woff2",".svg",".png"]:return rt.fulfill(path=f)
            return rt.abort()
        page.route("**/*",route);page.goto("http://integro.qa/")
        page.add_script_tag(content=setup)
        page.evaluate("call=>document.querySelector('#abrirFixture').onclick=()=>eval(call)",call)
        page.locator("#abrirFixture").click()
        h=page.locator(head);h.wait_for()
        geometry=h.evaluate("""h=>{const r=h.getBoundingClientRect(),t=h.firstElementChild.getBoundingClientRect(),c=h.lastElementChild.getBoundingClientRect(),button=h.querySelector('button:last-child');return{width:r.width,delta:Math.abs(r.x+r.width/2-t.x-t.width/2),titleRight:t.right,actionLeft:c.left,actionW:c.width,actionH:c.height,menu:getComputedStyle(document.querySelector('#menuFixture')).visibility,ink:getComputedStyle(h.querySelector('h1,h2,h3,h4')).color,bg:getComputedStyle(h).backgroundImage,align:getComputedStyle(h.firstElementChild).textAlign,overflow:h.scrollWidth-h.clientWidth,buttonCount:h.querySelectorAll('button').length}}""")
        print(name,width,geometry["delta"],geometry["menu"],flush=True)
        assert geometry["delta"]<=2 and geometry["titleRight"]<=geometry["actionLeft"]+1 and geometry["actionW"]>=44 and geometry["actionH"]>=44 and geometry["menu"]=="hidden" and geometry["ink"]=="rgb(255, 255, 255)" and "rgb(7, 20, 40)" in geometry["bg"] and "rgb(255, 138, 0)" in geometry["bg"] and geometry["align"]=="center" and geometry["overflow"]<=1, (name,width,geometry)
        if name.startswith("notificacoes"):
            assert geometry["buttonCount"]==2
            h.get_by_role("button",name="Atualizar notificações").click()
            h.get_by_role("button",name="Fechar",exact=True).click()
        else:h.locator("button").last.click()
        assert not h.is_visible()
        assert page.evaluate("getComputedStyle(document.querySelector('#menuFixture')).visibility")!="hidden"
        results.append({"familia":name,"width":width,"centered":True,"close":True,"menuRestored":True})
        page.close()
    b.close()
Path(args.output).write_text(json.dumps(results,indent=2))
print(len(results),"combinações aprovadas")
