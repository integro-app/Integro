"""Offline Chromium regression: form usable while catalogs are in flight."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import argparse,json
parser=argparse.ArgumentParser()
parser.add_argument('--chromium',required=True)
parser.add_argument('--output',type=Path)
args=parser.parse_args()
results=[]
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
    for width in (390,1440):
        page=browser.new_page(viewport={'width':width,'height':844})
        page.route('**/*',lambda route:route.abort())
        page.set_content('<main><section id="financeiro" class="active"><div id="controleFinanceiroEmpresarialRoot"></div></section></main><div id="drawer"><button class="drawer-close">×</button><div class="drawer-side-body"></div></div>')
        page.evaluate("""()=>{window.usuarioLogado={tipoUsuario:'master_local',authUid:'qa',clientePlataformaId:'qa-tenant'};window.IntegroV27FinanceWorkflows={};window.IntegroModuloUtils={notify:()=>{},openDrawer:(title,sub,html)=>{let d=document.getElementById('drawer');d.classList.add('show');d.querySelector('.drawer-side-body').innerHTML=html;},closeDrawer:()=>{let d=document.getElementById('drawer');d.classList.remove('show');d.querySelector('.drawer-side-body').innerHTML='';}};window.pending={};window.calls=[];window.IntegroControleFinanceiro=new Proxy({},{get(_,k){if(!String(k).startsWith('listar'))return undefined;return ()=>{calls.push(k);if(k==='listarCategorias'||k==='listarResponsaveis'||k==='listarContasBancarias')return new Promise(r=>pending[k]=r);return Promise.resolve([])}}});}""")
        page.add_script_tag(path=root/'js/modules/controle-financeiro-empresarial.js')
        page.evaluate("""()=>{window.openStarted=performance.now();window.loading=IntegroControleFinanceiroUI.openTab('lancamentos');window.openMs=performance.now()-openStarted;}""")
        assert page.locator('#cfeFormDescricao').is_visible()
        assert page.locator('#cfeSalvarConta').is_disabled()
        assert page.locator('#cfeFormCategoria').is_disabled()
        page.locator('#cfeFormDescricao').fill('Internet teste')
        page.locator('#cfeFormValor').fill('250,00')
        page.locator('#cfeFormVencimento').fill('2027-01-10')
        page.evaluate("""()=>{pending.listarCategorias([{id:'cat',nome:'Internet'}]);pending.listarResponsaveis([{id:'qa',authUid:'qa',nome:'QA'}]);pending.listarContasBancarias([]);}""")
        assert page.evaluate('()=>loading') is True
        assert page.locator('#cfeSalvarConta').is_enabled()
        assert page.locator('#cfeFormCategoria option').count()==2
        assert page.locator('#cfeFormDescricao').input_value()=='Internet teste'
        assert page.locator('#cfeFormValor').input_value()=='250,00'
        assert page.locator('#cfeFormVencimento').input_value()=='2027-01-10'
        assert page.locator('#cfeFormCatalogStatus').count()==0
        results.append({'width':width,'flow':'finance-form','open_ms':page.evaluate('openMs'),'confirmed_after_aux':True})
        print(f'{width}px: formulário inicial {page.evaluate("openMs"):.1f}ms (rede simulada bloqueada); digitação preservada; confirmação bloqueada até dados.',flush=True)
        page.close()
    browser.close()
# Sales filter shell must open before server-confirmed teams arrive.
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':390,'height':844})
    page.set_content('<main><section class="screen active" id="vendas"><h2>Vendas</h2><div id="painelFiltrosVendas" class="vendas-filtros-panel"><label>Data inicial<input id="vendaFiltroDataInicio" type="date"></label><label>Data final<input id="vendaFiltroDataFim" type="date"></label><div id="vendaFiltroEquipes"></div></div></section></main>')
    page.evaluate("""()=>{window.carregarEquipesFiltroVendasMasterLocal=()=>new Promise(r=>window.releaseTeams=()=>{document.getElementById('vendaFiltroEquipes').innerHTML='<label><input type="checkbox" name="vendaEquipeFiltro" value="e1" data-nome="Equipe QA">Equipe QA</label>';r();});}""")
    page.add_script_tag(path=root/'js/integro-filter-drawer.js')
    page.locator('[data-ig-filter-trigger]').first.click()
    assert page.locator('#integroFilterDrawer').is_visible()
    assert page.locator('[data-ig-filter-apply]').is_disabled()
    assert 'Consultando equipes' in page.locator('.ig-filter-body').inner_text()
    page.locator('.ig-filter-close').click()
    page.evaluate('()=>releaseTeams()')
    assert page.locator('#integroFilterDrawer').count()==0
    page.locator('[data-ig-filter-trigger]').first.click()
    page.evaluate('()=>releaseTeams()')
    assert page.locator('[data-ig-filter-apply]').is_enabled()
    assert page.locator('#integroFilterDrawer input[value=e1]').count()==1
    page.locator('.ig-filter-close').click()
    assert page.locator('#integroFilterDrawer').count()==0
    results.append({'width':390,'flow':'sales-filter','cancelled_without_reopen':True})
    print('390px: filtro de Vendas abre antes de consultar equipes; cancelamento não reabre gaveta.',flush=True)
    browser.close()

if args.output: args.output.write_text(json.dumps(results,ensure_ascii=False,indent=2))
