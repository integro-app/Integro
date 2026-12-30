from pathlib import Path
from playwright.sync_api import sync_playwright
import re,argparse
# Exercita módulo real, CSS e scanner compartilhado com conta fictícia, sem Firebase.
parser=argparse.ArgumentParser()
parser.add_argument('--chromium',required=True)
parser.add_argument('--output',type=Path)
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
if args.output: args.output.mkdir(parents=True,exist_ok=True)
head=(root/'master-local.html').read_text().split('</head>')[0].split('<head>',1)[1]
head=re.sub(r'<script\b[^>]*>.*?</script>','',head,flags=re.S|re.I)
fixture='''<!doctype html><html data-perfil-integro="master_local"><head>'''+head+'''<link rel="stylesheet" href="/css/controle-financeiro-premium.css"><style>#drawer:not(.show){display:none!important} #controleFinanceiroEmpresarialRoot .unified-profile-head,#controleFinanceiroEmpresarialRoot .unified-profile-tabs{display:none!important}</style></head><body class="integro-mobile-app-mode" data-integro-page="master-local"><main class="main"><section id="financeiro" class="screen active integro-shared-screen" style="display:block"><div class="section-card integro-shared-surface" data-integro-ui-component="surface"><div id="controleFinanceiroEmpresarialRoot"></div></div></section></main><div id="drawer"><div class="drawer-side"><header class="drawer-side-header"><div><h2></h2><p></p></div><button class="drawer-close">×</button></header><div class="drawer-side-body"></div></div></div></body></html>'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,390,412,1440]:
  page=b.new_page(viewport={'width':width,'height':844},device_scale_factor=1,is_mobile=width<760,has_touch=width<760)
  def route(r):
   from urllib.parse import urlparse
   u=urlparse(r.request.url)
   if u.hostname!='integro.qa':return r.abort()
   if u.path=='/':return r.fulfill(body=fixture,content_type='text/html')
   f=root/u.path.lstrip('/')
   if f.is_file() and f.suffix in ['.css','.woff2','.svg','.png']:return r.fulfill(path=f)
   return r.abort()
  page.route('**/*',route);page.goto('http://integro.qa/')
  page.evaluate('''()=>{window.usuarioLogado={tipoUsuario:'master_local',authUid:'u',clientePlataformaId:'t'};window.IntegroV27FinanceWorkflows={};window.IntegroModuloUtils={notify:console.log,openDrawer:(title,sub,html)=>{let d=document.querySelector('#drawer');d.classList.add('show');d.querySelector('h2').textContent=title;d.querySelector('.drawer-side-body').innerHTML=html;},closeDrawer:()=>document.querySelector('#drawer').classList.remove('show')};}''')
  page.add_script_tag(path=root/'js/services/enterprise-finance-service.js')
  page.evaluate('''()=>{const orig=window.IntegroControleFinanceiro;const dt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date(Date.now()-86400000));window.IntegroControleFinanceiro=new Proxy({...orig,listarContas:async()=>[{id:'late',descricao:'Internet',categoriaNome:'Internet',vencimento:dt,valorCentavos:10000,saldoCentavos:10000,valorPagoCentavos:0,statusV27:'VENCIDO',tipoMovimento:'PAGAR'}]},{get:(o,k)=>String(k).startsWith('listar')&&k!=='listarContas'?async()=>[]:o[k]});}''')
  page.add_script_tag(path=root/'js/modules/controle-financeiro-empresarial.js')
  assert page.evaluate('()=>IntegroControleFinanceiroUI.load()')
  page.add_script_tag(path=root/'js/integro-filter-drawer.js')
  page.wait_for_timeout(350)
  # shared DS runtime can annotate the generated buttons, match actual production effect.
  page.evaluate('''()=>{document.querySelectorAll('#cfeDashboard button.cfe-overview-listrow,#cfeDashboard button.cfe-account-card,#cfeDashboard button.cfe-overview-kpi').forEach(x=>{x.dataset.integroUiComponent='button';x.dataset.variant='secondary'})}''')
  assert page.locator(".cfe-overview-kpi").count()==4
  assert page.locator("#cfeDashboard .cfe-account-card").count()==0
  overdue=page.locator('[data-cfe-kpi="VENCIDO"]');overdue.click()
  assert overdue.get_attribute("aria-expanded")=="true"
  assert page.locator('[data-cfe-expanded="VENCIDO"] .cfe-account-card').count()==1
  # Verify card tone, then switch through the actual display options.
  account=page.locator('[data-cfe-expanded="VENCIDO"] .cfe-account-card')
  card_style=account.evaluate("e=>({background:getComputedStyle(e).backgroundColor,shadow:getComputedStyle(e).boxShadow})")
  assert card_style["background"]=="rgb(255, 255, 255)" and "188, 62, 81" in card_style["shadow"],card_style
  metrics=page.evaluate('''()=>{const bar=document.querySelector('.cfe-overview-searchbar'),rect=e=>{let r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}},row=document.querySelector('.cfe-account-card'),k=document.querySelector('.cfe-overview-kpi'),cs=e=>getComputedStyle(e);return {bar:rect(bar),children:[...bar.children].map(rect),injected:bar.querySelectorAll('.ig-querybar,.ig-filter-standalone,[data-ig-filter-trigger]').length,search:bar.querySelectorAll('input[type=search]').length,listBg:cs(row).backgroundColor,listShadow:cs(row).boxShadow,kpiBg:cs(k).backgroundColor,kpiBorder:cs(k).borderLeftColor,kpiIcon:cs(k.querySelector('.cfe-overview-icon')).display,overflow:document.documentElement.scrollWidth>window.innerWidth}}''')
  print(width,metrics,flush=True)
  assert metrics['injected']==0 and metrics['search']==1
  assert not metrics['overflow']
  assert len(metrics['children'])==3 and all(abs(x['y']-metrics['children'][0]['y'])<2 and abs(x['h']-44)<2 for x in metrics['children']), metrics
  assert metrics['listBg']=='rgb(255, 255, 255)' and '188, 62, 81' in metrics['listShadow'],metrics
  assert metrics['kpiBg']=='rgb(239, 247, 242)' and metrics['kpiIcon']!='none'
  tones=page.locator(".av-fin-priority").evaluate_all("els=>els.map(e=>getComputedStyle(e).borderLeftColor)")
  assert page.locator('.av-fin-priority').count()==4
  assert account.evaluate("e=>e.closest('.av-fin-priority').dataset.avPriority")=="VENCIDO"
  assert len(set(tones))==4,tones
  assert all(x not in ['transparent','rgba(0, 0, 0, 0)'] for x in tones),tones
  if args.output: page.screenshot(path=str(args.output/f'visao-{width}.png'))
  page.locator(".cfe-display-menu summary").click()
  page.locator(".cfe-display-options button").filter(has_text="Lista").click()
  assert page.locator('#cfeDashboard .cfe-overview-listrow').count()==1
  search=page.locator('#cfeOverviewQuickSearch');search.fill('inexistente');assert page.locator('#cfeDashboard .cfe-overview-listrow').count()==0
  search.fill('Internet');assert page.locator('#cfeDashboard .cfe-overview-listrow').count()==1
  page.locator('#cfeDashboard .cfe-query-action').first.click();assert page.locator('#cfeOverviewFilterDrawer').count()==1
  assert page.locator('#integroFilterDrawer').count()==0
  page.evaluate('()=>IntegroModuloUtils.closeDrawer()')
  page.locator('#cfeDashboard .cfe-overview-listrow').click()
  for label in ['Registrar pagamento','Anexar comprovante','Editar conta','Configurar lembretes','Cancelar lançamento']:assert page.locator('#cfeAccountDetail').get_by_role('button',name=label).count()==1,label
  page.locator('#cfeAccountDetail').get_by_role('button',name='Registrar pagamento').click()
  assert page.locator('#cfePaymentForm #cfePagBanco').is_visible()
  page.locator('#cfePaymentForm').get_by_role('button',name='Voltar').click()
  assert page.locator('#cfeAccountDetail').is_visible()
  page.evaluate('()=>IntegroModuloUtils.closeDrawer()')
  # Reenter with consult-only profile, no mutating actions.
  page.evaluate('''()=>{usuarioLogado={tipoUsuario:'financeiro',authUid:'read-only',clientePlataformaId:'t',usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true}}}}''')
  assert page.evaluate('()=>IntegroControleFinanceiroUI.load()')
  if page.locator('#cfeDashboard .cfe-overview-listrow').count()==0:
   page.locator(".cfe-display-menu summary").click();page.locator(".cfe-display-options button").filter(has_text="Lista").click()
  page.locator('#cfeDashboard .cfe-overview-listrow').click();assert page.locator('#cfeAccountDetail .cfe-detail-actions button').count()==0
  print(width,'PASS: native search, filters, detail actions, read-only access',flush=True)
  page.close()
 b.close()
