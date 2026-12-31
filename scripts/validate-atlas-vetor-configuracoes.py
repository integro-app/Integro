"""Jornadas reais de configuração, dados exclusivamente fictícios."""
from pathlib import Path
from lxml import html
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import argparse,json,re
parser=argparse.ArgumentParser();parser.add_argument('--chromium',required=True);parser.add_argument('--output',type=Path,required=True);args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
src=(root/'master-local.html').read_text()
head=re.sub(r'<script\b[^>]*>.*?</script>','',src.split('</head>')[0].split('<head>',1)[1],flags=re.S|re.I)
section=html.fromstring(src).get_element_by_id('configuracoes')
for node in section.xpath('.//script'):node.drop_tree()
section.attrib.pop('hidden',None);section.set('class','screen active');section.set('style','display:block')
extra=[]
for name in ('usuarios','cargos','equipes'):
 node=html.fromstring(src).get_element_by_id(name)
 for script in node.xpath('.//script'):script.drop_tree()
 node.set('style','display:none');extra.append(html.tostring(node,encoding='unicode'))
fixture='<!doctype html><html data-perfil-integro="master_local"><head>'+head+'</head><body data-integro-page="master-local" class="integro-shell-ready"><div class="layout"><main class="main">'+html.tostring(section,encoding='unicode')+''.join(extra)+'</main></div></body></html>'
tabs=['empresa','dashboard','operacional','clientes','leads','movimentacoes','financeiro','chat','notificacoes','usuariosPermissoes','seguranca']
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (320,390,1440):
  page=browser.new_page(viewport={'width':width,'height':844},is_mobile=width<760,has_touch=width<760)
  def route(rt):
   u=urlparse(rt.request.url)
   if u.hostname!='integro.qa':return rt.abort()
   if u.path=='/':return rt.fulfill(body=fixture,content_type='text/html')
   f=root/u.path.lstrip('/')
   if f.is_file() and f.suffix in ('.css','.png','.svg','.woff2'):return rt.fulfill(path=f)
   return rt.abort()
  page.route('**/*',route);page.goto('http://integro.qa/')
  page.add_script_tag(path=root/'js/services/configuracoes-empresa-service.js')
  page.evaluate("""()=>{usuarioLogado={authUid:'qa',clientePlataformaId:'qa',tipoUsuario:'master_local',nome:'QA'};window.State={getUsuario:()=>usuarioLogado,getTenantId:()=> 'qa'};window.IntegroAcesso={acessoUsuario:()=>({perfil:'master_local',authUid:'qa',tenantId:'qa'})};const svc=window.IntegroConfiguracoesEmpresa,defaults=svc.PADRAO;svc.carregar=async()=>JSON.parse(JSON.stringify(defaults));window.renderCategoriasMovimentacaoMasterLocal=()=>{};}""")
  page.add_script_tag(path=root/'js/configuracoes-master-local.js')
  page.add_script_tag(path=root/'js/usuarios-permissoes-config.js')
  for tab in tabs:
   page.evaluate("tab=>abrirPaginaConfiguracaoIntegro(tab)",tab)
   if tab=='usuariosPermissoes':page.locator('#configUsuariosPermissoesBox .usuarios-permissoes-tabs [aria-selected=true]').wait_for(state='visible')
   actual=page.locator('#configuracoes .config-page:visible')
   assert actual.count()==1,(width,tab,actual.count())
   assert 'Configurações indisponíveis' not in actual.inner_text(),(width,tab)
   nav=page.locator('#configuracoes .config-module-nav-v272 .config-module-tab.active')
   assert nav.count()==1,(width,tab)
   css=nav.evaluate("e=>({bg:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color,h:e.getBoundingClientRect().height})")
   assert css['bg']=='rgb(255, 138, 0)' and css['color']=='rgb(7, 20, 40)' and css['h']>=43.5,(width,tab,css)
   if tab in ('operacional','clientes','leads','movimentacoes'):
    sub=actual.locator('.config-operacional-subnav button[aria-pressed=true]')
    if sub.count():
     c=sub.evaluate("e=>({bg:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color,h:e.getBoundingClientRect().height})")
     assert c['bg']=='rgb(255, 138, 0)' and c['color']=='rgb(7, 20, 40)' and c['h']>=43.5,(width,tab,c)
   if tab=='usuariosPermissoes':
    for subtab in ('usuarios','equipes','cargos'):
     assert page.evaluate('sub=>IntegroUsuariosPermissoes.abrir(sub)',subtab) is True
     sub=actual.locator('.usuarios-permissoes-tabs [aria-selected=true]')
     page.wait_for_timeout(220)
     c=sub.evaluate("e=>({bg:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color,h:e.getBoundingClientRect().height})")
     assert c['bg']=='rgb(255, 138, 0)' and c['color']=='rgb(7, 20, 40)' and c['h']>=43.5,(width,subtab,c)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,tab)
   results.append({'width':width,'tab':tab,'active_color':'#ff8a00','visible':True})
   print(width,tab,'PASS',flush=True)
  page.close()
 browser.close()
args.output.write_text(json.dumps(results,ensure_ascii=False,indent=2))
