"""Exercise the shared period selector without Firebase or real records."""
import argparse,json
from pathlib import Path
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('--chromium',required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
root=Path(__file__).resolve().parents[1]
results=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (390,1440):
  page=b.new_page(viewport={'width':width,'height':844})
  page.set_content("""<body data-integro-page="master-local"><main class="main"><section class="screen active" id="dashboard"><button id="dashboardPeriodoTrigger">Filtros</button><div id="dashboardPeriodoPopover"><label>Data inicial<input id="start" type="date"></label><label>Data final<input id="end" type="date"></label><button id="apply">Aplicar</button></div></section><section data-ig-native-query><div data-ig-native-period><label>Período<select id="originalMode"><option value="all">Todos os períodos</option><option value="today">Hoje</option><option value="custom">Personalizado</option></select></label><label>De<input id="nativeStart" type="date"></label><label>Até<input id="nativeEnd" type="date"></label></div></section></main></body>""")
  page.add_style_tag(path=root/'css/integro-filter-drawer.css')
  page.evaluate("""()=>{const today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});document.getElementById('start').value=today;document.getElementById('end').value=today;window.applies=0;document.getElementById('apply').onclick=()=>window.applies++;}""")
  page.add_script_tag(path=root/'js/integro-filter-drawer.js')
  native=page.locator('[data-ig-native-period] .ig-date-picker')
  assert native.count()==1 and native.input_value()=='todos'
  native.select_option('ontem')
  assert page.locator('#originalMode').input_value()=='custom' and page.locator('#nativeStart').input_value()==page.locator('#nativeEnd').input_value()!=''
  native.select_option('todos')
  assert page.locator('#originalMode').input_value()=='all' and page.locator('#nativeStart').input_value()==''
  page.locator('#dashboardPeriodoTrigger').click()
  picker=page.locator('#integroFilterDrawer .ig-date-picker')
  assert picker.count()==1 and picker.input_value()=='hoje'
  assert picker.locator('option').count()==6
  today=page.locator('#start').input_value()
  picker.select_option('7dias')
  assert page.locator('#ig-draft-start').input_value()<today and page.locator('#ig-draft-end').input_value()==today
  assert page.locator('#start').input_value()==today and page.evaluate('window.applies')==0
  page.get_by_text('Cancelar',exact=True).click()
  assert page.locator('#start').input_value()==today and page.evaluate('window.applies')==0
  page.locator('#dashboardPeriodoTrigger').click()
  picker.select_option('ontem')
  before=page.locator('#ig-draft-start').input_value()
  page.locator('[data-ig-filter-apply]').click()
  assert page.locator('#start').input_value()==before and page.locator('#end').input_value()==before and page.evaluate('window.applies')==1
  page.locator('#dashboardPeriodoTrigger').click()
  assert picker.input_value()=='ontem'
  page.locator('#ig-draft-start').fill('2026-12-01');assert picker.input_value()=='personalizado'
  assert picker.evaluate('e=>e.getBoundingClientRect().height')>=44
  results.append({'viewport':width,'draft_apply_cancel':True,'native_all':True});print(width,'PASS',flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(results))
