"""Checks visual geometry of the actual team tab markup and a cash-card fixture."""
from pathlib import Path
from lxml import html
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import argparse,json
p=argparse.ArgumentParser();p.add_argument('--chromium',required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
root=Path(__file__).resolve().parents[1]
doc=html.fromstring((root/'master-local.html').read_text())
for n in doc.xpath('//script'):n.drop_tree()
for n in doc.xpath('//*[@id="integroBootLoader" or @id="overlay"]'):n.drop_tree()
doc.xpath('//body')[0].set('class','integro-shell-ready integro-topnav-pattern')
doc.set('data-perfil-integro','master_local')
fixture=html.tostring(doc,encoding='unicode',doctype='<!doctype html>')
results=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in (320,390,1440):
  page=b.new_page(viewport={'width':w,'height':844},is_mobile=w<761,has_touch=w<761)
  def route(r):
   u=urlparse(r.request.url)
   if u.hostname!='integro.qa':return r.abort()
   if u.path=='/':return r.fulfill(body=fixture,content_type='text/html')
   f=root/u.path.lstrip('/')
   if f.is_file() and f.suffix in ('.css','.svg','.png','.woff2'):return r.fulfill(path=f)
   return r.abort()
  page.route('**/*',route);page.goto('http://integro.qa/')
  if w<761:page.evaluate("document.body.classList.add('integro-mobile-app-mode')")
  page.evaluate("""()=>{document.querySelectorAll('.screen').forEach(e=>e.classList.toggle('active',e.id==='dashboard'));const d=document.getElementById('dashboard');d.dataset.dashboardView='equipe';document.getElementById('dashboardEquipesConsolidado').hidden=false;}""")
  tabs=page.locator('.av-team-subnav')
  assert tabs.locator('button').count()==4
  geo=tabs.evaluate("""el=>[...el.querySelectorAll('button')].map(b=>({w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height,scroll:b.scrollWidth,c:b.querySelector('svg').getBoundingClientRect().width,bg:getComputedStyle(b).backgroundColor}))""")
  assert all(g['h']>=44 and g['scroll']<=g['w']+1 and g['c']==18 for g in geo),(w,geo)
  assert geo[0]['bg']=='rgb(255, 138, 0)' and geo[1]['bg']!=geo[0]['bg'],(w,geo)
  page.evaluate("""()=>{document.querySelectorAll('.screen').forEach(e=>e.classList.toggle('active',e.id==='caixas'));const host=document.querySelector('#caixas [data-caixas-supervisao]')||document.createElement('div');host.setAttribute('data-caixas-supervisao','');if(!host.isConnected)document.getElementById('caixas').append(host);host.innerHTML=['is-closed','is-open'].map((s,i)=>'<article class="cx-team-day-card cx-approved-team '+s+'" data-cx-summary-expanded="false"><div class="cx-team-day-top"><label class="cx-team-select"><input type="checkbox"></label><a class="cx-team-name-link" href="#caixas">Equipe '+i+'</a><div class="cx-team-status-date"><span class="cx-team-day-status '+s+'"><small class="cx-status-label">Situação:</small><span class="cx-status-dot"></span>'+(i?'Aberto':'Fechado')+'</span><span class="cx-team-date"><span class="material-symbols-rounded">calendar_month</span><span><small>Data:</small><strong>30/12/2026</strong></span></span><span class="cx-team-sync"><span></span><span><small>Última sincronização</small><strong>22:50</strong></span></span></div><details class="cx-team-card-menu"><summary>⋮</summary></details></div></article>').join('');}""")
  cards=page.locator('.cx-approved-team')
  for i,c in enumerate(cards.all()):
   info=c.evaluate("""e=>{const status=e.querySelector('.cx-team-day-status'),date=e.querySelector('.cx-team-date'),label=date.querySelector('small'),val=date.querySelector('strong');return {before:getComputedStyle(e,'::before').content,border:getComputedStyle(e).borderLeftColor,dateX:date.getBoundingClientRect().x,statusY:status.getBoundingClientRect().y+status.getBoundingClientRect().height/2,dateY:date.getBoundingClientRect().y+date.getBoundingClientRect().height/2,labelY:label.getBoundingClientRect().y+label.getBoundingClientRect().height/2,valY:val.getBoundingClientRect().y+val.getBoundingClientRect().height/2,eye:e.querySelectorAll('.cx-team-detail-action').length,overflow:status.scrollWidth>status.clientWidth+2||date.scrollWidth>date.clientWidth+2};}""")
   assert info['before']=='none' and info['eye']==0 and abs(info['statusY']-info['dateY'])<=1 and abs(info['labelY']-info['valY'])<=1 and not info['overflow'],(w,info)
   assert info['border']==('rgb(217, 72, 80)' if i==0 else 'rgb(42, 158, 112)'),(w,info)
   if i==0:first=info['dateX']
   else:assert abs(first-info['dateX'])<=1,(w,info)
  results.append({'viewport':w,'tabs':True,'cards':True});print(w,'PASS',flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(results))
