"""Render the real page markup with no authentication, Firebase, or real records.
Confirms the new persistent shell + CSS priority; no synthetic user sessions."""
from pathlib import Path
from lxml import html
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import argparse, json
p=argparse.ArgumentParser();p.add_argument('--chromium',required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
root=Path(__file__).resolve().parents[1]
roles=['master-local','master-global','usuario-integro','vendedor','supervisor','financeiro','captador','auditor']
results=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for role in roles:
  document=html.fromstring((root/(role+'.html')).read_text())
  for node in document.xpath('//script'):node.drop_tree()
  for node in document.xpath('//*[@id="integroBootLoader" or @id="overlay"]'):node.drop_tree()
  body=document.xpath('//body')[0];body.set('class','integro-shell-ready integro-topnav-pattern integro-mobile-app-mode')
  dash=document.get_element_by_id('dashboard',None)
  if dash is not None:
   for el in document.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," screen ")]'):
    el.set('class',' '.join(c for c in (el.get('class') or '').split() if c!='active'))
   dash.set('class',dash.get('class','')+' active')
  if role=='master-local':document.set('data-perfil-integro','master_local')
  fixture=html.tostring(document,encoding='unicode',doctype='<!doctype html>')
  for w in [390,1440]:
   page=b.new_page(viewport={'width':w,'height':844},is_mobile=w==390,has_touch=w==390)
   def route(r):
    u=urlparse(r.request.url)
    if u.hostname!='integro.qa':return r.abort()
    if u.path=='/':return r.fulfill(body=fixture,content_type='text/html')
    f=root/u.path.lstrip('/')
    if f.is_file() and f.suffix in ['.css','.svg','.png','.woff2']:return r.fulfill(path=f)
    return r.abort()
   page.route('**/*',route);page.goto('http://integro.qa/')
   if w>760:page.evaluate("document.body.classList.remove('integro-mobile-app-mode')")
   # No initiated service. Count only clicks delegated to the preexisting center.
   page.evaluate("window.IntegroNotificationCenter={toggle(){window.__avBellClicks=(window.__avBellClicks||0)+1}}")
   page.add_script_tag(path=root/'js/integro-atlas-vetor-layout.js')
   bar=page.locator('.av-desktop-header');bar.wait_for(state='attached')
   assert bar.count()==1,role
   assert bar.locator('[data-av-title]').text_content().strip(),role
   # A legacy stylesheet appended at runtime must not win against Atlas.
   page.add_style_tag(content='html body[data-integro-page] main .av-desktop-header{background: hotpink!important;border-color:hotpink!important}')
   assert bar.evaluate("e=>getComputedStyle(e).backgroundImage").find('rgb(7, 20, 40)')>=0,role
   if w>760:
    assert bar.is_visible() and bar.locator('[data-av-bell]').is_visible(),role
    bar.locator('[data-av-bell]').click()
   else:
    assert bar.is_hidden() and page.locator('.av-mobile-bell').is_visible(),role
    page.locator('.av-mobile-bell').click()
   assert page.evaluate('window.__avBellClicks')==1,role
   page.evaluate("document.dispatchEvent(new Event('integro-tela-alterada'))")
   page.wait_for_timeout(100)
   assert bar.count()==1 and page.locator('.av-mobile-bell').count()==1,role
   results.append({'role':role,'viewport':w,'shell':True,'cascade':True,'existing_notification_route':True})
   print(role,w,'PASS',flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(results,indent=2))
