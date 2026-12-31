"""Render the real page markup with no authentication, Firebase, or real records.
Confirms the new scrolling shell + CSS priority; no synthetic user sessions."""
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
   page.on("pageerror",lambda err: print("PAGE ERROR",err,flush=True))
   page.route('**/*',route);page.goto('http://integro.qa/')
   if w>760:page.evaluate("document.body.classList.remove('integro-mobile-app-mode')")
   # No initiated service. Count only clicks delegated to the preexisting center.
   if role=='usuario-integro':
    page.evaluate("""()=>{const b=document.getElementById('integroSidebarBell');b.disabled=false;b.addEventListener('click',()=>window.__avBellClicks=(window.__avBellClicks||0)+1);const n=b.querySelector('[data-nc-sidebar-count]');n.textContent='4';n.hidden=false;}""")
   else:page.evaluate("window.IntegroNotificationCenter={toggle(){window.__avBellClicks=(window.__avBellClicks||0)+1}}")
   # Exercise the actual legacy controller as well. It writes inline important
   # styles after shell readiness, drawer close, scroll and mobile resize.
   integrated=w==390 and role!='usuario-integro'
   if integrated:
    page.evaluate("window.State={getUsuario:()=>({})}")
    page.add_script_tag(path=root/'js/integro-mobile-navigation.js')
    page.evaluate("document.dispatchEvent(new Event('usuario-validado'))")
    # In this offline fixture the preloaded stylesheet is moved without a
    # second load notification; confirm the sheet exists before notifying.
    page.wait_for_function("!!document.getElementById('integroResponsiveAuthoritative')?.sheet")
    page.evaluate("document.getElementById('integroResponsiveAuthoritative').dispatchEvent(new Event('load'))")
    page.wait_for_function("window.IntegroMobileNavigation.isReady()",timeout=7000)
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
    assert page.locator('.av-mobile-header').is_visible(),role
    m=page.locator('[data-av-mobile-menu]')
    assert m.is_visible(),role
    geometry=page.locator('.av-mobile-header').evaluate("""el=>[...el.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect(), i=b.querySelector('svg').getBoundingClientRect();const p=getComputedStyle(b,'::before');return {centerX:i.x+i.width/2-r.x-r.width/2,centerY:i.y+i.height/2-r.y-r.height/2,width:i.width,height:i.height,frameWidth:p.width,frameHeight:p.height,after:getComputedStyle(b,'::after').content}})""")
    assert all(abs(x['centerX'])<=1 and abs(x['centerY'])<=1 and x['width']==20 and x['height']==20 and x['frameWidth']=='32px' and x['frameHeight']=='32px' and x['after']=='none' for x in geometry),(role,geometry)
    if integrated:
     native='[data-integro-menu-trigger],.mobile-menu-btn,.hamburger,#btnMenu'
     def single_menu():
      assert page.locator(native).evaluate_all("""els=>els.every(e=>{const s=getComputedStyle(e);return s.display==='none'&&s.pointerEvents==='none'&&e.getAttribute('aria-hidden')==='true'})"""),role
      assert m.is_visible(),role
     single_menu()
     m.click()
     assert page.evaluate('window.IntegroMobileNavigation.isOpen()'),role
     page.keyboard.press('Escape')
     assert not page.evaluate('window.IntegroMobileNavigation.isOpen()'),role
     single_menu()
     page.evaluate("""()=>{const main=document.querySelector('main');const spacer=document.createElement('div');spacer.id='menuScrollProbe';spacer.style.height='1600px';main.append(spacer);main.style.setProperty('scroll-behavior','auto','important');main.scrollTop=500;window.scrollTo(0,500)}""")
     page.wait_for_timeout(100)
     assert page.locator(native).evaluate_all("els=>els.every(e=>getComputedStyle(e).display==='none')"),role
     assert page.locator('.av-mobile-header').evaluate("e=>e.getBoundingClientRect().bottom")<0,role
     page.evaluate("""()=>{document.querySelector('main').scrollTop=0;window.scrollTo(0,0);document.getElementById('menuScrollProbe').remove();window.dispatchEvent(new Event('pageshow'));window.dispatchEvent(new Event('resize'))}""")
     page.wait_for_timeout(100)
     single_menu()
    else:
     page.evaluate("""()=>{const n=document.querySelector('[data-integro-menu-trigger],.mobile-menu-btn,.hamburger,#btnMenu,#integroEquipeMenuToggle');n.addEventListener('click',()=>window.__avMenuClicks=(window.__avMenuClicks||0)+1);}""")
     m.click()
     assert page.evaluate('window.__avMenuClicks')==1,role
    page.locator('.av-mobile-bell').click()
   assert page.evaluate('window.__avBellClicks')==1,role
   if role=='usuario-integro':
    visible=page.locator('.av-mobile-bell' if w==390 else '[data-av-bell]')
    assert visible.locator('[data-notification-count]').text_content()=='4',role
    page.evaluate("document.getElementById('integroSidebarBell').disabled=true")
    page.wait_for_timeout(100)
    assert visible.is_disabled(),role
   page.evaluate("document.dispatchEvent(new Event('integro-tela-alterada'))")
   page.wait_for_timeout(100)
   assert bar.count()==1 and page.locator('.av-mobile-bell').count()==1,role
   results.append({'role':role,'viewport':w,'shell':True,'cascade':True,'existing_notification_route':True})
   print(role,w,'PASS',flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(results,indent=2))
