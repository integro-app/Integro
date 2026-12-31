"""Render all named routes from the actual role HTML, with no authentication
or API access. This checks visual entry-point coverage, not feature permissions
and not data-dependent UI; separate module fixtures cover generated content."""
from pathlib import Path
from lxml import html
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import argparse,json
p=argparse.ArgumentParser();p.add_argument('--chromium',required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
root=Path(__file__).resolve().parents[1]
roles={'master-local':31,'master-global':10,'usuario-integro':6,'vendedor':7,'supervisor':4,'financeiro':9,'captador':4,'auditor':2}
out=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for role,count in roles.items():
  doc=html.fromstring((root/(role+'.html')).read_text())
  for node in doc.xpath('//script'):node.drop_tree()
  for node in doc.xpath('//*[@id="integroBootLoader" or @id="overlay"]'):node.drop_tree()
  body=doc.xpath('//body')[0]
  body.set('class','integro-shell-ready integro-topnav-pattern')
  if role=='master-local':doc.set('data-perfil-integro','master_local')
  routes=[e.get('data-av-page') for e in doc.xpath('//*[@data-av-page]')]
  assert len(set(routes))==count,(role,routes)
  fixture=html.tostring(doc,encoding='unicode',doctype='<!doctype html>')
  for w in (390,1440):
   page=b.new_page(viewport={'width':w,'height':844},is_mobile=w==390,has_touch=w==390)
   def route(r):
    u=urlparse(r.request.url)
    if u.hostname!='integro.qa':return r.abort()
    if u.path=='/':return r.fulfill(body=fixture,content_type='text/html')
    f=root/u.path.lstrip('/')
    if f.is_file() and f.suffix in ('.css','.svg','.png','.woff2'):return r.fulfill(path=f)
    return r.abort()
   page.route('**/*',route);page.goto('http://integro.qa/')
   if w==390:page.evaluate("document.body.classList.add('integro-mobile-app-mode')")
   page.evaluate("window.IntegroNotificationCenter={toggle(){}}")
   page.add_script_tag(path=root/'js/integro-atlas-vetor-layout.js')
   for name in routes:
    # Switch the existing route container for offline visual inspection only.
    page.evaluate("""name=>{const screens=[...document.querySelectorAll('[data-av-page]')];screens.forEach(el=>{const active=el.dataset.avPage===name;el.classList.toggle('active',active);el.style.display=active?'block':'none';});document.dispatchEvent(new Event('integro-tela-alterada'));}""",name)
    page.evaluate("()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
    style=page.locator('[data-av-page="'+name+'"]').evaluate("el=>{const s=getComputedStyle(el);return {color:s.color,display:s.display,minWidth:s.minWidth}}")
    if role=='master-local' and name=='conciliacao':
     assert style['display']=='none' and page.locator('[data-av-page="conciliacao"]').get_attribute('hidden') is not None,(role,name,w,style)
     out.append({'role':role,'route':name,'viewport':w,'atlas_root':True,'retired_technical_only':True})
     continue
    assert style['color']=='rgb(17, 35, 61)' and style['display']!='none',(role,name,w,style)
    header=page.locator('.av-desktop-header')
    assert header.count()==1 and header.locator('[data-av-title]').text_content().strip(),(role,name,w)
    if w==1440:assert header.is_visible(),(role,name,w)
    else:
     fixed=page.locator('.av-mobile-header')
     assert fixed.count()==1 and fixed.is_visible(),(role,name,w)
     geo=fixed.evaluate("""el=>{const r=el.getBoundingClientRect(), menu=el.querySelector('[data-av-mobile-menu]').getBoundingClientRect(), bell=el.querySelector('.av-mobile-bell').getBoundingClientRect(), title=el.querySelector('[data-av-mobile-title]').getBoundingClientRect();return {top:r.top,left:r.left,width:r.width,height:r.height,menuY:menu.y,bellY:bell.y,menuX:menu.x,bellRight:bell.right,titleCenter:title.x+title.width/2,position:getComputedStyle(el).position}}""")
     assert geo['position']=='relative' and abs(geo['top'])<=1 and abs(geo['left'])<=1 and abs(geo['width']-w)<=1,(role,name,geo)
     assert abs(geo['menuY']-geo['bellY'])<=1 and abs(geo['titleCenter']-w/2)<=1 and geo['bellRight']<=w and geo['menuX']>=0,(role,name,geo)
     assert page.locator('.av-mobile-bell').count()==1,(role,name)
     spacing=fixed.evaluate("e=>parseFloat(getComputedStyle(e).marginBottom)")
     assert spacing>=12,(role,name,spacing)
     assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),(role,name)
     # Forçar rolagem tanto no documento como no contêiner, sem dados reais.
     page.evaluate("""()=>{const main=document.querySelector('main');const spacer=document.createElement('div');spacer.dataset.avScrollProbe='';spacer.style.height='1400px';main.append(spacer);main.style.setProperty('scroll-behavior','auto','important');main.scrollTop=500;window.scrollTo(0,500)}""")
     page.evaluate("()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")
     assert fixed.evaluate("e=>e.getBoundingClientRect().bottom")<0,(role,name)
     page.evaluate("()=>{document.querySelector('main').scrollTop=0;window.scrollTo(0,0);document.querySelector('[data-av-scroll-probe]').remove()}")
     page.evaluate("()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))")

    targets=page.locator('[data-av-page="'+name+'"]').evaluate("""el=>[...el.querySelectorAll('.integro-module-nav>button,.clientes-module-nav>button,.mgd-quick-link,#btnCalendarioContas')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden]')}).map(e=>({name:e.textContent.trim(),height:e.getBoundingClientRect().height}))""")
    assert all(t['height']>=43.5 for t in targets),(role,name,w,targets)
    out.append({'role':role,'route':name,'viewport':w,'atlas_root':True,'header_bound':True,'target_count':len(targets)})
   if role=='master-local' and w==390:
    # The route keeps its identity but the team details own the visible title.
    page.evaluate("""()=>{document.querySelectorAll('[data-av-page]').forEach(el=>{el.classList.toggle('active',el.id==='caixas');el.style.display=el.id==='caixas'?'block':'none'});const probe=document.createElement('div');probe.className='cx-team-detail';probe.dataset.avContextTitle='NORTE';probe.innerHTML='<header class="cx-head"><div class="cx-head-brand"><h2>NORTE</h2></div></header>';probe.id='cxTitleProbe';document.getElementById('caixas').append(probe)}""")
    page.wait_for_function("document.querySelector('[data-av-mobile-title]').textContent==='NORTE'")
    page.evaluate("document.getElementById('cxTitleProbe').remove()")
    page.wait_for_function("document.querySelector('[data-av-mobile-title]').textContent==='Caixas'")
    # Use the exact partial-update routine in the real browser, not a mock DOM.
    src=(root/'js/modules/caixas-supervisao.js').read_text()
    stable=src[src.index('    const scope=JSON.stringify([ui.context,ui.detail,selectedDay]);'):src.index('    // Eventos da seção preservada')]
    result=page.evaluate("""source=>{
      const host=document.createElement('div');document.getElementById('caixas').append(host);
      const ui={context:'teste',detail:'equipe-norte'},selectedDay='2026-12-30',global=window;
      const update=Function('host','global','ui','selectedDay','markup',source);
      const fixture=(cliente,valor='100')=>'<div class="cx-team-detail" data-av-context-title="NORTE"><div class="cx-team-history-toolbar"><select><option>30/12</option></select><details class="cx-team-action-menu"><summary>Ações</summary><button>Revisão</button></details></div><div class="cx-team-primary-metrics">'+valor+'</div><section class="cx-journey-customers">'+cliente+'</section><dialog data-cx-journey-dialog></dialog></div>';
      update(host,global,ui,selectedDay,fixture('Carregando'));
      const r=host.firstChild,toolbar=r.firstChild,card=toolbar.nextElementSibling,select=toolbar.querySelector('select'),menu=toolbar.querySelector('details'),dialog=r.querySelector('dialog');
      menu.open=true; select.focus({preventScroll:true}); const before=select.getBoundingClientRect().top;
      update(host,global,ui,selectedDay,fixture('Cliente fictício'));
      const stable=host.firstChild===r&&r.firstChild===toolbar&&toolbar.nextElementSibling===card&&menu.open&&document.activeElement===select&&Math.abs(select.getBoundingClientRect().top-before)<1&&dialog===r.querySelector('dialog');
      const updated=r.querySelector('.cx-journey-customers').textContent==='Cliente fictício';
      update(host,global,ui,selectedDay,fixture('Cliente fictício','105'));
      const changed=r.querySelector('.cx-team-primary-metrics').textContent==='105'&&toolbar===r.firstChild&&menu.open;
      host.remove();return {stable,updated,changed};
    }""",stable)
    assert all(result.values()),('jornada não deve desmontar controles ao sincronizar',result)
    # Reproduce the owner's navigation: legacy path leaves Caixas active
    # while showing Vendas by inline display alone, without a route event.
    page.evaluate("""()=>{document.querySelectorAll('[data-av-page]').forEach(el=>{el.classList.toggle('active',el.id==='caixas');el.style.display=el.id==='caixas'?'block':'none'});}""")
    page.wait_for_function("document.querySelector('[data-av-mobile-title]').textContent==='Caixas'")
    page.evaluate("""()=>{document.getElementById('caixas').style.display='none';document.getElementById('vendas').style.display='block'}""")
    page.wait_for_function("document.querySelector('[data-av-mobile-title]').textContent==='Vendas'")
    assert page.locator('#vendas .vendas-master-header').is_hidden()
    gap=page.locator('#vendas .vendas-master-toolbar').evaluate("e=>e.getBoundingClientRect().top-document.querySelector('.av-mobile-header').getBoundingClientRect().bottom")
    assert gap>=10,('Vendas: espaço sob cabeçalho',gap)
    assert page.locator('.av-mobile-header').count()==1
   print(role,w,len(routes),'rotas PASS',flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(out,indent=2))
