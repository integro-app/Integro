from pathlib import Path
import re,json,argparse
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
# QA de CSS real, em páginas isoladas com componentes fictícios.
# Não faz login, chamadas Firebase, ou grava dados.
parser=argparse.ArgumentParser(description="Verifica o contrato visual DS-01 nos oito painéis.")
parser.add_argument("--chromium",required=True,help="Executável Chromium compatível com Playwright")
parser.add_argument("--output",type=Path,help="Caminho opcional do relatório JSON")
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
roles=['master-global','master-local','vendedor','supervisor','financeiro','auditor','captador','usuario-integro']
wrappers=['ig-query-field','vendedor-operacao-busca','mg-clientes-search','mgui-search','movu-search','cx-searchbar']
tabgroups=['integro-shared-nav','unified-profile-tabs','clientes-module-nav','config-module-nav','vendedor-operacao-tabs','vendedor-clientes-tabs','cx-tabs','movu-tabs']
fixture='''<main><div class="topbar"><div><h1>Dashboard</h1></div><div class="actions"><button class="btn primary">Exportar</button></div></div><section class="screen active" id="ds01-probe"><div class="section-card integro-shared-surface" style="padding:12px;margin:0 auto;max-width:100%;box-sizing:border-box"><h2>Controle visual DS-01</h2><nav class="integro-module-nav"><button class="integro-module-tab active">Consultar</button><button class="integro-module-create">Criar lead</button></nav><div class="clientes-submenu-integro"><button class="is-active">Consultar</button><button class="clientes-submenu-acao">Criar cliente</button></div><button id="dsPrimary" class="primary-btn">Confirmar</button><button id="dsDanger" class="danger-btn">Excluir</button><button id="dsSuccess" class="success-btn">Aprovar</button><button id="dsDisabled" class="btn primary" disabled>Bloqueado</button><input id="dsReadonly" readonly data-integro-ui-component="field">'''
for i,w in enumerate(wrappers):
    interior=f'<span class="material-symbols-rounded">search</span><input id="s{i}" type="search" value="Busca de teste" data-integro-ui-component="field">'
    fixture+=f'<div class="ds-probe-search" style="margin:8px 0"><div class="{w}"><label>{interior}</label></div></div>' if w=='cx-searchbar' else f'<div class="ds-probe-search" style="margin:8px 0"><label class="{w}">{interior}</label></div>'
for i,g in enumerate(tabgroups):
    fixture+=f'<nav class="{g}" role="tablist" style="margin:8px 0"><button type="button" class="active" aria-selected="true" data-integro-ui-component="button" data-variant="secondary">Ativa</button><button type="button" aria-selected="false" data-integro-ui-component="button" data-variant="secondary">Outra</button></nav>'
fixture+='''<div class="form-group"><label for="standalone">Nome</label><input id="standalone" data-integro-ui-component="field" type="text" value="Nome fictício"></div><div class="ig-filter-head"><div><small>Busca avançada</small><h2>Filtros</h2></div><button class="ig-filter-close" aria-label="Fechar">×</button></div><div class="vendedor-filtros-head"><h3>Filtros</h3><button aria-label="Fechar">×</button></div><div id="drawer" class="drawer show"><div class="drawer-side"><div class="drawer-side-header"><h2>Detalhe</h2><p>Data</p><button class="drawer-close">×</button></div><div class="drawer-header"><h2>Detalhe</h2><p>Data</p><button class="drawer-close">×</button></div><div class="drawer-head"><h2>Detalhe</h2><p>Data</p><button class="drawer-close">×</button></div></div></div><div id="vendedorOperacaoModal"><header class="vendedor-operacao-modal-head"><h3>Registrar pagamento</h3><button aria-label="Fechar">×</button></header><form class="vendedor-pagamento-form"></form></div><div id="integroCorrecaoBaixaDialog"><header class="vendedor-operacao-modal-head"><h3>Corrigir baixa</h3><button aria-label="Fechar">×</button></header></div><div class="integro-global-header">Cabeçalho principal</div></div></section></main>'''
def get_document(role):
 p=root/(role+'.html')
 s=p.read_text()
 head=s[s.index('<head'):s.index('</head>')+7]
 head=re.sub(r'<script\b[^>]*>.*?</script>','',head,flags=re.S|re.I)
 return f'<!doctype html><html lang="pt-BR">{head}<body data-integro-page="{role}">{fixture}</body></html>'
# WCAG AA: white title on both navy endpoints and white icon on navy close.
def luminance(rgb):
    channels=[v/255 for v in rgb]
    linear=[v/12.92 if v<=0.04045 else ((v+0.055)/1.055)**2.4 for v in channels]
    return sum(v*w for v,w in zip(linear,[0.2126,0.7152,0.0722]))
def contrast(a,b):
    light,dark=sorted((luminance(a),luminance(b)),reverse=True)
    return (light+0.05)/(dark+0.05)
assert min(contrast((255,255,255),rgb) for rgb in [(17,35,61),(7,20,40),(19,38,62)])>=4.5
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 results=[]
 for role in roles:
  ctx=b.new_context(viewport={'width':390,'height':844})
  def route(r):
   u=urlparse(r.request.url)
   if u.hostname=='integro.qa' and u.path==f'/{role}.html':
    return r.fulfill(status=200,content_type='text/html',body=get_document(role))
   if u.hostname=='integro.qa':
    path=root/u.path.lstrip('/')
    if path.is_file() and path.suffix in ['.css','.svg','.png','.woff2']:
     return r.fulfill(path=str(path))
   return r.abort()
  ctx.route("**/*",route)
  page=ctx.new_page()
  page.goto(f'http://integro.qa/{role}.html',wait_until='load')
  for width in [320,390,412,1440]:
   page.set_viewport_size({'width':width,'height':844})
   stat=page.evaluate('''()=>{
    let cs=e=>getComputedStyle(e);
    let searches=[...document.querySelectorAll(".ds-probe-search input")].map(e=>({id:e.id,border:cs(e).borderLeftWidth,wrapper:cs(e.parentElement).borderLeftWidth,outline:cs(e).outlineStyle}));
    let tabs=[...document.querySelectorAll("nav[role=tablist]")].map(e=>({cls:e.className,active:cs(e.firstElementChild).backgroundColor,inactive:cs(e.lastElementChild).backgroundColor,text:cs(e.firstElementChild).color,idleText:cs(e.lastElementChild).color,accent:cs(e.firstElementChild).boxShadow,idleShadow:cs(e.lastElementChild).boxShadow}));
    let draws=[...document.querySelectorAll(".ig-filter-head,.vendedor-filtros-head,.drawer-side-header,.drawer-header,.drawer-head,.vendedor-operacao-modal-head")].map(e=>({bg:cs(e).backgroundColor,image:cs(e).backgroundImage,text:cs(e.querySelector("h2,h3")).color,close:cs(e.querySelector("button")).color,closeBg:cs(e.querySelector("button")).backgroundColor,sub:e.querySelector("p,small")?cs(e.querySelector("p,small")).color:null,accent:cs(e).borderBottomColor}));
    const probe=id=>cs(document.querySelector(id));
    const action={primary:probe('#dsPrimary').backgroundImage,export:probe('.topbar .btn.primary').backgroundImage,danger:probe('#dsDanger').color,success:probe('#dsSuccess').color,disabled:probe('#dsDisabled').backgroundColor,readOnly:probe('#dsReadonly').backgroundColor};
    const create=[...document.querySelectorAll('.integro-module-create,.clientes-submenu-acao')].map(e=>({bg:cs(e).backgroundImage,text:cs(e).color}));
    const dedicated={gradient:probe('.topbar>div:first-child').backgroundImage,diagonal:getComputedStyle(document.querySelector('.topbar>div:first-child'),'::after').backgroundColor};
    return{searches,tabs,draws,action,create,dedicated,main:cs(document.querySelector(".integro-global-header")).backgroundImage,standalone:cs(document.querySelector("#standalone")).borderLeftWidth};
   }''')
   bad=[]
   for a in stat['searches']:
    if a['border']!='0px' or a['wrapper']!='1px': bad.append(a)
   for a in stat['tabs']:
    # DS-01.6: paleta de navegação aprovada, não a antiga DS-01.2.
    if (a['active']!='rgb(255, 241, 224)' or a['inactive']!='rgb(241, 245, 249)'
        or a['text']!='rgb(19, 38, 62)' or a['idleText']!='rgb(80, 100, 122)'
        or a['accent']!='rgb(255, 138, 0) 0px -3px 0px 0px inset'
        or a['idleShadow']!='none'):
     bad.append(a)
   for a in stat['draws']:
    if (('linear-gradient(125deg, rgba(0, 0, 0, 0) 0px, rgba(0, 0, 0, 0) 42%, rgb(255, 178, 92) 42%, rgb(255, 138, 0) 100%)' not in a['image'] or 'linear-gradient(135deg, rgb(17, 35, 61), rgb(7, 20, 40))' not in a['image']) or a['text']!='rgb(255, 255, 255)' or a['close']!='rgb(255, 255, 255)' or a['closeBg']!='rgb(19, 38, 62)' or a['sub'] not in (None,'rgb(229, 237, 247)','rgb(255, 255, 255)') or a['accent']!='rgb(255, 138, 0)'):bad.append(a)
   if 'gradient' not in stat['main']:bad.append({'main':stat['main']})
   for create in stat['create']:
    if 'rgb(255, 159, 26)' not in create['bg'] or create['text']!='rgb(7, 20, 40)':bad.append(create)
   act=stat['action']
   if ('rgb(255, 159, 26)' not in act['primary'] or 'rgb(255, 159, 26)' not in act['export'] or act['danger']!='rgb(177, 42, 64)' or act['success']!='rgb(19, 122, 72)' or act['disabled']!='rgb(239, 242, 245)' or act['readOnly']!='rgb(241, 244, 247)'):bad.append(act)
   if role in ['supervisor','financeiro','auditor','captador'] and width<761 and ('rgb(7, 26, 51)' not in stat['dedicated']['gradient'] or stat['dedicated']['diagonal']!='rgb(255, 138, 0)'):bad.append(stat['dedicated'])
   if stat['standalone']!='1px':bad.append({'standalone':stat['standalone']})
   for i in range(len(wrappers)):
    state=page.evaluate("""id=>{
      const e=document.getElementById(id),w=e.parentElement;
      e.focus();
      const focus=getComputedStyle(w).borderLeftColor,inner=getComputedStyle(e).boxShadow;
      e.setAttribute('aria-invalid','true');
      const invalid=getComputedStyle(w).borderLeftColor;
      e.removeAttribute('aria-invalid');e.blur();
      return {focus,inner,invalid};
    }""",f's{i}')
    if state['focus']!='rgb(255, 138, 0)' or state['inner']!='none' or state['invalid']!='rgb(177, 42, 64)':bad.append({'focus':f's{i}',**state})
   print(role,width,'PASS'  if not bad else json.dumps(bad,ensure_ascii=False),flush=True)
   results.append({'role':role,'width':width,'failures':bad})
  ctx.close()
 b.close()
 if args.output:args.output.write_text(json.dumps(results,indent=2))
 assert all(not r['failures'] for r in results)
