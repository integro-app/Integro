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
    out.append({'role':role,'route':name,'viewport':w,'atlas_root':True,'header_bound':True})
   print(role,w,len(routes),'rotas PASS',flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(out,indent=2))
