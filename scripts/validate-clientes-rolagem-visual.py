"""Consulta Clientes real + enhancer de tabela: 58 fichas fictícias, sem Firebase."""
from pathlib import Path
import argparse,re,json
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",required=True);args=p.parse_args()
r=Path(__file__).resolve().parents[1];h=(r/"master-local.html").read_text()
def block(a,b):
    i=h.index(a);return h[i:h.index(b,i)]
styles=[]
for m in re.finditer(r'<style\b[^>]*>([\s\S]*?)</style>|<link\b[^>]*>',h):
    if m.group(1):styles.append(m.group(0))
    else:
        href=re.search(r'href=["\']([^"\']+)',m.group(0))
        if href:
            path=href.group(1).split("?")[0]
            if path.startswith("css/") and (r/path).is_file():styles.append("<style>"+(r/path).read_text()+"</style>")
section=block('<section id="clientes"','<section id="movimentacoes"').replace('class="screen clientes-standardized','class="screen active clientes-standardized')
funcs=block('  let escopoTelaConsultaClientesMaster=null;','  function preencherFiltrosClientes(lista)')+'\n'+block('  function renderListaClientesMaster(lista){','  document.addEventListener("click",evento=>{')
enh=next(m.group(1) for m in re.finditer(r'<script\b[^>]*>([\s\S]*?)</script>',h) if "function garantirWrapper(table)" in m.group(1))
setup="""let geracaoConsultaPeriodoClientes=0;window.escopoPerfilClientesMaster=()=> 'tenant-fixture:uid-fixture';window.estadoPerfilClientesMaster=()=>({escopo:'tenant-fixture:uid-fixture',revisao:0});window.registrarClientesPerfilMaster=()=>true;window.dataHojeClientesMaster=()=> '2026-12-28';window.IntegroAcesso={acessoUsuario:()=>({perfil:'master_local'})};window.clientesConsultaInicialV14=true;window.usuarioAtual=()=>({tipoUsuario:'Master Local'});window.periodoPadraoConsultaClientesMaster=()=> 'hoje';window.definirPeriodoClientesMaster=()=>{};window.preencherFiltrosClientes=()=>{};window.cargoPermiteTodosClientes=()=>true;window.normalizarTexto=s=>String(s).toLowerCase();window.nomeCliente=c=>c.nome;window.situacaoConsultaCliente=c=>c.status;window.statusCliente=c=>c.status;window.esc=s=>String(s??'');window.documentoCliente=c=>c.documento;window.telefoneCliente=c=>c.telefone;window.nomeUsuarioPorId=()=> 'Vendedor Fictício';window.nomeEquipePorId=()=> 'Equipe Teste';window.scoreCliente=()=> '—';window.saldoConsultaClienteCentavos=c=>c.saldo;window.saldoCliente=c=>c.saldo/100;window.moeda=v=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});window.renderResumoClientes=()=>{document.getElementById('clientesEmpresaMasterResumo').innerHTML='<div class="clientes-kpi-card"><strong>58</strong></div>'};window.renderRelatoriosClientes=()=>{};window.abrirPerfilClienteMaster=id=>window.perfilAberto=id;"""
results=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
    for w in [320,390,412,1440]:
        page=b.new_page(viewport={"width":w,"height":844},is_mobile=w<760,has_touch=w<760,device_scale_factor=1)
        page.set_default_timeout(5000);page.route("**/*",lambda route:route.abort())
        page.set_content('<!doctype html><html data-perfil-integro="master_local"><head><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'+''.join(styles)+'</head><body class="integro-mobile-app-mode integro-topnav-pattern" data-integro-page="master-local"><div class=layout><aside id=sidebar class=sidebar></aside><main class=main>'+section+'</main></div></body></html>')
        page.add_script_tag(content=setup+funcs+"""\nwindow.buscarClientesEmpresaMaster=async()=>renderListaClientesMaster(Array.from({length:58},(_,i)=>({id:'f'+i,nome:'Cliente Fictício '+String(i+1).padStart(2,'0'),documento:'000.000.000-00',telefone:'0000-0000',status:i%2?'ATIVO':'INATIVO',saldo:10000})));montarTelaClientes();""")
        page.add_script_tag(content=enh)
        assert page.locator('tr[data-cliente-status]').count()==0
        assert 'aguardando consulta' in page.locator('#clientesEmpresaMasterResumo').inner_text()
        page.get_by_role('button',name='Consultar',exact=True).click()
        footer=page.locator(".clientes-paginacao-consulta")
        more=page.locator("[data-clientes-mais]")
        wrapper=page.locator("#clientesEmpresaMasterLista>.clientes-table-wrap")
        wrapper.wait_for()
        # Invariant: wrapper is not a second vertical scroller; all rows
        # remain above its footer. Directly detects the original 68dvh cap.
        def assert_wrapper():
            stats=wrapper.evaluate("""e=>({max:getComputedStyle(e).maxHeight,client:e.clientHeight,scroll:e.scrollHeight,rect:e.getBoundingClientRect().bottom,table:e.querySelector('table').getBoundingClientRect().bottom})""")
            if w<760:
                assert stats["max"]=="none" and stats["client"]+2>=stats["scroll"] and stats["rect"]+2>=stats["table"],(w,stats)
        cd=page.context.new_cdp_session(page)
        def swipe():
            if w>=760:
                page.mouse.move(w*.65,690);page.mouse.wheel(0,700)
            else:
                x=int(w*.55)
                cd.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":x,"y":690,"id":1}]})
                for y in range(630,49,-100):
                    cd.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":x,"y":y,"id":1}]});page.wait_for_timeout(12)
                cd.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
            page.wait_for_timeout(100)
        for n,target in enumerate([20,40,58]):
            assert page.locator("tr[data-cliente-status]").count()==target
            assert_wrapper()
            if w<760:
                for _ in range(52):
                    box=footer.bounding_box()
                    if box and box["y"]>=0 and box["y"]+box["height"]<=844:break
                    swipe()
            else:footer.scroll_into_view_if_needed()
            box=footer.bounding_box();assert box and box["y"]>=0 and box["y"]+box["height"]<=844,(w,target,box)
            assert footer.locator("[data-clientes-contagem]").inner_text()==f"{target} de 58 clientes"
            if n<2:
                more.tap() if w<760 else more.click()
            else:
                last=page.locator("tr[data-cliente-status]").last
                if w>=760:last.scroll_into_view_if_needed()
                box=last.bounding_box();assert box and box["y"]+box["height"]>0 and box["y"]+box["height"]<=844,(w,box)
                profile=last.locator(".cliente-link-btn") if w<760 else last.get_by_role("button",name="Ver perfil")
                profile.tap() if w<760 else profile.click()
                assert page.evaluate("window.perfilAberto")=="f57"
        results.append({"width":w,"records":58,"footer":True,"last_card":True})
        print(w,"58/58, último card clicável",flush=True);page.close()
    b.close()
Path(args.output).write_text(json.dumps(results,indent=2))
