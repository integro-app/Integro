"""Actual dashboard card markup, boot card and empty state; no real data or service calls."""
from pathlib import Path
from lxml import html
from urllib.parse import urlparse
import argparse,re,json
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",required=True);args=p.parse_args()
root=Path(__file__).resolve().parents[1];source=(root/"master-local.html").read_text()
dom=html.fromstring(source)
head=source[source.index("<head"):source.index("</head>")+7];head=re.sub(r"<script\b[^>]*>.*?</script>","",head,flags=re.S|re.I)
grid=html.tostring(dom.xpath('//*[@data-dashboard-container]')[0],encoding="unicode")
loader=html.tostring(dom.get_element_by_id("integroBootLoader"),encoding="unicode")
audit=(root/"js/modules/auditoria-unificada.js").read_text()
empty=re.search(r"'<div class=\"unified-empty\" role=\"status\">.*?</div>'",audit).group(0)[1:-1]
fixture='<!doctype html><html data-perfil-integro="master_local">'+head+'<body data-integro-page="master-local" class="integro-booting integro-shell-pending integro-topnav-pattern">'+loader+'<div class="layout"><main class="main"><section id="dashboard" class="screen active"><div class="section-card">'+grid+empty+'</div></section></main></div></body></html>'
palette={"carteira":"23, 45, 76","caixa":"49, 86, 129","recebido":"38, 115, 79","vendas":"99, 82, 148","gastos":"169, 78, 94","inadimplencia":"189, 105, 14"}
values=["R$ 27.388,00","R$ 730,00","R$ 1.240,00","R$ 3.400,00","R$ 125,00","R$ 98,00"]
results=[]
with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage","--disable-features=OverlayScrollbar"],ignore_default_args=["--hide-scrollbars"])
  for width in [320,390,412,1440]:
    page=browser.new_page(viewport={"width":width,"height":844},is_mobile=width<760,has_touch=width<760)
    def route(rt):
      u=urlparse(rt.request.url)
      if u.hostname!="integro.qa":return rt.abort()
      if u.path=="/":return rt.fulfill(body=fixture,content_type="text/html")
      f=root/u.path.lstrip("/")
      if f.is_file() and f.suffix in [".css",".woff2",".svg",".png"]:return rt.fulfill(path=f)
      return rt.abort()
    page.route("**/*",route);page.goto("http://integro.qa/")
    box=page.locator("#integroBootLoader .integro-loader-card").bounding_box()
    # Root scrollbar-gutter:stable reserves space in physical layout even
    # when clientWidth reports the nominal viewport. Compare independent
    # root/overlay geometry; then assert actual card centering within overlay.
    host=page.locator("#integroBootLoader")
    geometry=host.evaluate("""e=>{const r=e.getBoundingClientRect(),root=document.documentElement.getBoundingClientRect(),s=getComputedStyle(e);return {x:r.x,y:r.y,width:r.width,height:r.height,rootX:root.x,rootWidth:root.width,viewportHeight:innerHeight,position:s.position}}""")
    print("LOADER",width,geometry,box,flush=True)
    assert geometry["position"]=="fixed" and abs(geometry["x"]-geometry["rootX"])<=1 and abs(geometry["y"])<=1 and abs(geometry["width"]-geometry["rootWidth"])<=1 and abs(geometry["height"]-geometry["viewportHeight"])<=1,(width,geometry)
    assert box and abs(box["x"]+box["width"]/2-(geometry["x"]+geometry["width"]/2))<=3 and abs(box["y"]+box["height"]/2-(geometry["y"]+geometry["height"]/2))<=3,(width,geometry,box)
    assert page.locator("#integroBootLoader").get_attribute("role")=="status"
    page.evaluate("""w=>{document.body.classList.remove('integro-booting','integro-shell-pending');document.body.classList.add('integro-shell-ready');if(w<760)document.body.classList.add('integro-mobile-app-mode');document.querySelector('#integroBootLoader').remove()}""",width)
    cards=page.locator("#dashboard .dashboard-kpis-primary>[data-dashboard-card]")
    assert cards.count()==6 and cards.last.is_hidden()
    # No phantom zero while the value is awaiting confirmation.
    assert all(t=="—" for t in cards.locator(".kpi-value").all_text_contents())
    page.evaluate("""v=>{document.querySelectorAll('#dashboard .dashboard-kpis-primary .kpi-value').forEach((e,i)=>e.textContent=v[i]);document.querySelector('#dashboardRecuperacaoCard').setAttribute('data-rc-autorizado','true');document.querySelector('#dashboardRecuperacaoCard').hidden=false}""",values)
    page.evaluate("""()=>{document.querySelectorAll('#dashboard .dashboard-kpis-primary>[data-dashboard-card]').forEach((e,i)=>{let row=e.querySelector('.kpi-workday-compare');if(!row){row=document.createElement('div');e.querySelector('.kpi-content').append(row)}row.className='kpi-workday-compare '+['up','down','up','up','neutral','up'][i];row.innerHTML='<span class="av-kpi-change">Variação de teste</span><span class="av-kpi-reference">24/12 · R$ 123,45</span>';});}""")
    stats=cards.evaluate_all("""els=>els.map(e=>{const r=e.getBoundingClientRect(),val=e.querySelector('.kpi-value'),v=val.getBoundingClientRect(),lab=e.querySelector('.kpi-label'),l=lab.getBoundingClientRect(),i=e.querySelector('.kpi-icon').getBoundingClientRect(),band=e.querySelector('.av-kpi-band'),b=band.getBoundingClientRect(),row=e.querySelector('.kpi-workday-compare'),s=getComputedStyle(e),vs=getComputedStyle(val);return {tone:e.dataset.ds01Finance,key:e.dataset.dashboardCard,x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,valRight:v.right,valLeft:v.left,valTop:v.top,labelBottom:l.bottom,labelLeft:l.left,iconX:i.x,iconRight:i.right,iconW:i.width,titleFont:parseFloat(getComputedStyle(lab).fontSize),bandX:b.x,bandW:b.width,bandBottom:b.bottom,bandBg:getComputedStyle(band).backgroundImage,bg:s.backgroundColor,ink:vs.color,align:vs.textAlign,weight:vs.fontWeight,radius:s.borderTopLeftRadius,compareInk:getComputedStyle(row).color,compareTop:row.getBoundingClientRect().top,overflow:e.scrollWidth-e.clientWidth,text:val.textContent}})""")
    print(width,stats,flush=True)
    for i,s in enumerate(stats):
      assert palette[s["tone"]] in s["bandBg"],s
      assert s["bg"]=="rgb(255, 255, 255)" and s["ink"]=="rgb(255, 255, 255)" and int(s["weight"])>=750 and s["radius"]=="13px",s
      assert s["text"]==values[i] and s["right"]<=width+1 and s["x"]>=-1 and s["valRight"]<=s["right"]+1 and s["overflow"]<=1,s
      assert s["align"]=="center" and abs((s["valLeft"]+s["valRight"])/2-(s["x"]+s["w"]/2))<=2 and s["valTop"]>=s["labelBottom"]-1,s
      assert abs(s["iconW"]-s["titleFont"])<=1 and s["iconRight"]<=s["labelLeft"]+1,s
      assert abs(s["bandW"]-(s["w"]-2))<=2 and s["compareTop"]>=s["bandBottom"]-1,s
      assert s["compareInk"]==["rgb(20, 118, 71)","rgb(185, 46, 67)","rgb(20, 118, 71)","rgb(20, 118, 71)","rgb(105, 120, 140)","rgb(20, 118, 71)"][i],s
      if width<760 and i:assert abs(s["x"]-stats[0]["x"])<=1 and abs(s["w"]-stats[0]["w"])<=1 and s["y"]>=stats[i-1]["bottom"]-1,(width,s)
    assert max(s["h"] for s in stats)-min(s["h"] for s in stats)<=1,(width,stats)
    # Alertas podem aumentar a altura da grade inteira; nunca cortar o aviso.
    page.evaluate("""()=>{const el=document.getElementById('kpiCaixasAntigosAviso');el.hidden=false;el.textContent='Atenção: caixas de jornadas anteriores precisam de conferência antes de nova abertura.';}""")
    altos=cards.evaluate_all("""els=>els.map(e=>e.getBoundingClientRect().height)""")
    assert max(altos)-min(altos)<=1,(width,altos)
    assert page.locator("#kpiCaixasAntigosAviso").is_visible()
    if width<760:
      # Mesmo desenho e área de toque do hambúrguer, incluindo sino dentro
      # do cabeçalho nativo (não deve herdar fundo branco do botão genérico).
      page.evaluate("""()=>{const h=document.createElement('div');h.className='dashboard-page-title';document.querySelector('#dashboard .section-card').prepend(h);const menu=document.createElement('button');menu.className='mobile-menu-btn';menu.setAttribute('data-integro-menu-trigger','');document.body.prepend(menu);const bell=document.createElement('button');bell.className='av-mobile-bell';bell.setAttribute('data-av-anchored','');bell.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 3v18"/></svg><span class="av-bell-badge">2</span>';h.append(bell);}""")
      estilos=page.evaluate("""()=>{const m=document.querySelector('[data-integro-menu-trigger]'),b=document.querySelector('.av-mobile-bell');const ac=e=>{const a=getComputedStyle(e),p=getComputedStyle(e,'::before');return {w:a.width,h:a.height,bg:a.backgroundColor,border:a.borderTopWidth,pseudo:p.backgroundColor,box:p.width,radius:p.borderRadius,outline:p.borderTopColor}};return {menu:ac(m),bell:ac(b),svg:getComputedStyle(b.querySelector('svg')).stroke};}""")
      assert estilos["menu"]==estilos["bell"],(width,estilos)
      assert estilos["bell"]["bg"]=="rgba(0, 0, 0, 0)" and estilos["bell"]["box"]=="32px" and estilos["svg"]=="rgb(255, 255, 255)",(width,estilos)
      page.evaluate("""()=>{document.querySelector('[data-integro-menu-trigger]').remove();document.querySelector('.dashboard-page-title').remove()}""")
    empty_node=page.locator(".unified-empty")
    assert empty_node.get_attribute("role")=="status"
    styles=empty_node.evaluate("e=>({border:getComputedStyle(e).borderTopStyle,bg:getComputedStyle(e).backgroundColor,ink:getComputedStyle(e).color})")
    assert styles["border"]=="dashed" and styles["bg"]=="rgb(248, 250, 252)",styles
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    results.append({"width":width,"cards":6,"loader_center":True,"empty_state":True,"semantic_palette":True})
    page.close()
  browser.close()
Path(args.output).write_text(json.dumps(results,indent=2))
