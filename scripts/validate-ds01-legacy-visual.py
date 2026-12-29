from pathlib import Path
from lxml import html
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import re
import argparse
parser=argparse.ArgumentParser()
parser.add_argument('--chromium',required=True)
parser.add_argument('--output',type=Path)
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
if args.output: args.output.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for role in ['supervisor','captador','vendedor']:
  source=(root/(role+'.html')).read_text();head=source[source.index('<head'):source.index('</head>')+7];head=re.sub(r'<script\b[^>]*>.*?</script>','',head,flags=re.S|re.I)
  dom=html.fromstring(source)
  if role=='supervisor':
   content=''.join(html.tostring(dom.get_element_by_id(id),encoding='unicode') for id in ['clienteModalSupervisor','filtrosClientesSupervisorDrawer'])
   # Use actual open/close functions from the served source, not invented actions.
   funcs=source[source.index('    function abrirFiltrosClientesSupervisor()'):source.index('    function limparFiltrosClientesSupervisor()')]
   funcs+=source[source.index('    function fecharClienteSupervisor()'):source.index('    async function salvarAtendimentoSupervisor')]
  else:
   cls='integro-module-nav' if role=='captador' else 'clientes-submenu-integro'
   content=html.tostring(dom.xpath(f'//*[contains(concat(" ",normalize-space(@class)," ")," {cls} ")]')[0],encoding='unicode')
  fixture=f'<!doctype html><html>{head}<body data-integro-page="{role}" class="integro-mobile-app-mode"><button class="hamburger" data-integro-menu-trigger aria-label="Abrir menu">☰</button><main class="main"><section class="screen active">{content}</section></main></body></html>'
  for w in [320,390,412,1440]:
   page=b.new_page(viewport={'width':w,'height':844},is_mobile=w<760,has_touch=w<760)
   def route(r):
    u=urlparse(r.request.url)
    if u.hostname!='integro.qa':return r.abort()
    if u.path=='/':return r.fulfill(body=fixture,content_type='text/html')
    f=root/u.path.lstrip('/')
    if f.is_file() and f.suffix in ['.css','.woff2','.svg','.png']:return r.fulfill(path=f)
    return r.abort()
   page.route('**/*',route);page.goto('http://integro.qa/')
   if role=='supervisor':
    page.evaluate('''()=>{window.escaparClienteSupervisor=v=>String(v||'');window.clientesSupervisorCache=[{id:'t',nome:'Cliente fictício',documento:'•••',statusAtendimento:'EM_ATENDIMENTO',equipeId:'norte'}];window.clientesLeadsSupervisorCache=[]}''')
    page.add_script_tag(content=funcs)
    for id,call in [('filtrosClientesSupervisorDrawer','abrirFiltrosClientesSupervisor()'),('clienteModalSupervisor',"abrirClienteSupervisor('t')")]:
     page.evaluate(call);modal=page.locator('#'+id);header=modal.locator('.cliente-modal-head')
     assert header.is_visible()
     stat=header.evaluate("""e=>({gradient:getComputedStyle(e).backgroundImage,text:getComputedStyle(e.querySelector('h2')).color,close:getComputedStyle(e.querySelector('button')).backgroundColor})""")
     assert 'rgb(7, 20, 40)' in stat['gradient'] and 'rgb(255, 138, 0)' in stat['gradient'] and stat['text']=='rgb(255, 255, 255)' and stat['close']=='rgb(19, 38, 62)',stat
     geometry=header.evaluate("""h=>{const a=h.getBoundingClientRect(),t=h.firstElementChild.getBoundingClientRect(),c=h.querySelector('button').getBoundingClientRect();return{delta:Math.abs(a.x+a.width/2-t.x-t.width/2),right:t.right,close:c.left,width:c.width,height:c.height,menu:getComputedStyle(document.querySelector('.hamburger')).visibility}}""")
     assert geometry['delta']<=2 and geometry['right']<=geometry['close']+1 and geometry['width']>=44 and geometry['height']>=44 and geometry['menu']=='hidden',geometry
     field=modal.locator('select').first;field.focus();assert field.evaluate('e=>getComputedStyle(e).outlineColor')=='rgb(255, 138, 0)'
     if w==390 and args.output:page.screenshot(path=str(args.output/f'{id}-390.png'))
     header.locator('button').click();assert not header.is_visible()
     assert page.evaluate("getComputedStyle(document.querySelector('.hamburger')).visibility")!="hidden"
   else:
    btn=page.locator('.integro-module-create,.clientes-submenu-acao');assert btn.is_visible()
    stats=btn.evaluate("""e=>({grad:getComputedStyle(e).backgroundImage,text:getComputedStyle(e).color,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})""")
    assert 'rgb(255, 159, 26)' in stats['grad'] and stats['text']=='rgb(7, 20, 40)',stats
    assert stats['left']>=0 and stats['right']<=w+1, (role,w,stats)
    btn.evaluate('e=>e.disabled=true');page.wait_for_timeout(250);assert btn.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(239, 242, 245)',btn.evaluate('e=>({bg:getComputedStyle(e).backgroundColor,img:getComputedStyle(e).backgroundImage,txt:getComputedStyle(e).color})')
    btn.evaluate('e=>e.disabled=false')
    if w==390 and args.output:page.screenshot(path=str(args.output/f'{role}-390.png'))
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(role,w)
   print(role,w,'PASS',flush=True);page.close()
 b.close()

# Recuperação de crédito: template real e rota de consulta mockada.
s=(root/'master-local.html').read_text();head=s[s.index('<head'):s.index('</head>')+7];head=re.sub(r'<script\b[^>]*>.*?</script>','',head,flags=re.S|re.I)
template=html.tostring(html.fromstring(s).get_element_by_id('rcTemplate'),encoding='unicode')
fixture=f'<!doctype html><html data-perfil-integro="master_local">{head}<body data-integro-page="master-local" class="integro-mobile-app-mode"><button class="hamburger" data-integro-menu-trigger aria-label="Abrir menu">☰</button><main class="main"><section id="recuperacaoCredito" class="screen active"><div class="section-card"></div></section>{template}</main></body></html>'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in [320,390,412,1440]:
  page=b.new_page(viewport={'width':w,'height':844},is_mobile=w<760,has_touch=w<760)
  def route(r):
   u=urlparse(r.request.url)
   if u.hostname!='integro.qa':return r.abort()
   if u.path=='/':return r.fulfill(body=fixture,content_type='text/html')
   f=root/u.path.lstrip('/')
   if f.is_file() and f.suffix in ['.css','.woff2','.svg','.png']:return r.fulfill(path=f)
   return r.abort()
  page.route('**/*',route);page.goto('http://integro.qa/')
  page.evaluate('''()=>{const u={clientePlataformaId:'t',authUid:'u'},c={id:'c',clienteNome:'Cliente fictício',equipeNome:'Norte',vendedorNome:'Vendedor fictício',status:'A_NEGOCIAR',parcelasVencidas:1,saldoDevedorCentavos:12300,diaEncaminhamento:'2026-12-28'};window.State={getUsuario:()=>u};window.IntegroAcesso={acessoUsuario:()=>({tenantId:'t',perfil:'master_local'})};window.trocarTela=()=>true;window.firebase={auth:()=>({currentUser:{uid:'u'},onAuthStateChanged:()=>{}}),app:()=>({functions:()=>({httpsCallable:()=>async ({acao})=>({data:acao==='LISTAR'?{itens:[c]}:acao==='RESUMO'?{saldoCentavos:12300,clientes:1,propostas:0,efetivados:0}:acao==='DETALHE'?{cliente:{nome:'Cliente fictício',score:60},caso:c}:{itens:[]}})})})}}''')
  page.add_script_tag(path=root/'js/modules/recuperacao-credito.js')
  assert page.evaluate('()=>IntegroRecuperacaoCredito.abrirModulo()')
  page.locator('.rc-case-face').click(timeout=5000);page.locator('.rc-dialog[open]').wait_for(state='visible',timeout=5000);assert page.get_by_role('button',name='Dados',exact=True).is_visible()
  h=page.locator('.rc-dialog header');assert h.is_visible();assert page.get_by_text('Cliente: Cliente fictício').is_visible()
  stat=h.evaluate("""e=>({image:getComputedStyle(e).backgroundImage,bg:getComputedStyle(e).backgroundColor,title:getComputedStyle(e.querySelector('h4')).color})""")
  assert "rgb(7, 20, 40)" in stat["image"] and "rgb(255, 138, 0)" in stat["image"] and stat["title"]=="rgb(255, 255, 255)",stat
  geometry=h.evaluate("""h=>{const a=h.getBoundingClientRect(),t=h.querySelector('h4').getBoundingClientRect(),c=h.querySelector('button').getBoundingClientRect();return{delta:Math.abs(a.x+a.width/2-t.x-t.width/2),right:t.right,close:c.left,width:c.width,height:c.height,menu:getComputedStyle(document.querySelector('.hamburger')).visibility}}""")
  assert geometry['delta']<=2 and geometry['right']<=geometry['close']+1 and geometry['width']>=44 and geometry['height']>=44 and geometry['menu']=='hidden',geometry
  print("recuperacaoCredito",w,"PASS",flush=True)
  if w==390 and args.output:page.screenshot(path=str(args.output/'recuperacao-390.png'))
  page.get_by_role('button',name='Fechar detalhes').click();assert not h.is_visible()
  assert page.evaluate("getComputedStyle(document.querySelector('.hamburger')).visibility")!="hidden"
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.close()
 b.close()
