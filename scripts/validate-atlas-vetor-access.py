"""Atlas + Vetor access contract, rendered from the actual HTML/CSS/JS.
No login, Firebase, or real user data. The executor for logout is fictional.
"""
import argparse,json,re
from pathlib import Path
from urllib.parse import urlparse
from lxml import html
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser()
p.add_argument("--chromium",required=True)
p.add_argument("--output",type=Path,required=True)
p.add_argument("--screenshots",type=Path)
a=p.parse_args()
root=Path(__file__).resolve().parents[1]
roles=("master-local","master-global","supervisor","vendedor","financeiro","usuario-integro","captador","auditor")
dimensions=((390,844),(1440,900))
results=[]
def fixture(file):
    text=(root/file).read_text()
    return re.sub(r"<script\b[^>]*>.*?</script>","",text,flags=re.S|re.I)
def request_handler(page,content):
    def handle(r):
        u=urlparse(r.request.url)
        if u.hostname!="integro.qa":
            return r.abort()
        if u.path in ("/index.html","/"):
            return r.fulfill(body=content,content_type="text/html")
        if u.path=="/signed-out.html":
            return r.fulfill(body="<h1>Signed-out fixture</h1>",content_type="text/html")
        f=root/u.path.lstrip("/")
        if f.is_file() and f.suffix in (".css",".svg",".png",".woff2"):
            return r.fulfill(path=f)
        return r.abort()
    page.route("**/*",handle)
def snap(page,name):
    if a.screenshots:
        a.screenshots.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(a.screenshots/(name+".png")))
def style(el):
    return el.evaluate("""e=>{const s=getComputedStyle(e);return {background:s.backgroundColor,gradient:s.backgroundImage,ink:s.color,radius:s.borderTopLeftRadius,border:s.borderTopColor,font:s.fontSize}}""")
def centered(host,child,minimal=False):
    h=host.bounding_box();c=child.bounding_box()
    assert h and c,(h,c)
    assert abs(h["x"]+h["width"]/2-c["x"]-c["width"]/2)<=3 and abs(h["y"]+h["height"]/2-c["y"]-c["height"]/2)<=3,(h,c)
    assert c["width"]<=h["width"] and c["height"]<=h["height"],(h,c)
    expected=("rgba(0, 0, 0, 0)","0px") if minimal else ("rgb(255, 255, 255)","10px")
    assert (style(child)["background"],style(child)["radius"])==expected,style(child)
def progress(page,loader,bar):
    assert loader.get_attribute("role")=="status"
    assert bar.get_attribute("aria-valuenow")=="65"
    fill=bar.locator("span")
    assert style(fill)["background"]=="rgb(255, 138, 0)",style(fill)
    assert abs(fill.bounding_box()["width"]/bar.bounding_box()["width"]-.65)<.02
    assert style(loader)["gradient"].find("rgb(7, 20, 40)")>=0,style(loader)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=a.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
    login_source=(root/"index.html").read_text()
    login_markup=fixture("index.html")
    helper=next(m.group(1) for m in re.finditer(r"<script>(.*?)</script>",login_source,re.S) if "function toggleSenha" in m.group(1))
    for w,h in ((320,600),(390,844),(667,375),(1440,900)):
        page=browser.new_page(viewport={"width":w,"height":h},is_mobile=w<761,has_touch=w<761, reduced_motion="reduce")
        request_handler(page,login_markup)
        page.goto("http://integro.qa/index.html")
        # The exact UI helpers from the source; load only visual functions,
        # replacing the login and recovery executors with local no-op fixtures.
        page.add_script_tag(path=root/"js/auth.js")
        page.add_script_tag(content=helper)
        page.evaluate("""()=>{window.login=()=>atualizarLoadingLogin(65,'Validando suas credenciais...');window.recuperarSenha=()=>{window.__recoveryClick=true}}""")
        brand=page.locator(".login-brand-region")
        form=page.locator(".login-card")
        button=page.locator(".login-btn")
        assert style(brand)["gradient"].find("rgb(7, 20, 40)")>=0,(w,style(brand))
        assert style(form)["background"]=="rgb(255, 255, 255)",(w,style(form))
        assert style(button)["background"]=="rgb(255, 138, 0)" and style(button)["ink"]=="rgb(7, 20, 40)" and style(button)["radius"]=="8px",(w,style(button))
        assert page.locator("#email").get_attribute("autocomplete")=="email"
        assert page.locator("#senha").get_attribute("autocomplete")=="current-password"
        assert page.locator("#email").bounding_box()["height"]>=44
        if w<761:assert int(style(page.locator("#email"))["font"].removesuffix("px"))>=16
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        bg,fg=brand.bounding_box(),form.bounding_box()
        assert (bg["y"]+bg["height"]<=fg["y"]+1 if w<761 else bg["x"]+bg["width"]<=fg["x"]+1),(w,bg,fg)
        if w<761 and h>=600:
            assert bg["height"]<=150,(w,h,bg)
            footer=page.locator(".login-footer").bounding_box()
            assert footer["y"]+footer["height"]<=h+1,(w,h,footer)
        if w in (390,1440):
            snap(page,f"login-{w}")
        page.locator("#email").fill("teste@empresa.invalid")
        page.locator("#senha").fill("senha-ficticia")
        page.locator(".toggle-pass").click()
        assert page.locator("#senha").get_attribute("type")=="text"
        page.locator(".toggle-pass").click()
        assert page.locator("#senha").get_attribute("type")=="password"
        page.locator(".forgot").click()
        assert page.evaluate("window.__recoveryClick")
        button.click()
        loader=page.locator("#loginFlowLoader")
        assert loader.is_visible()
        progress(page,loader,loader.locator(".login-flow-track"))
        if h>=600:
            centered(loader,page.locator(".login-flow-card"),minimal=True)
        if w in (390,1440):
            snap(page,f"loading-login-{w}")
        page.evaluate("encerrarLoadingLogin()")
        assert not loader.is_visible()
        results.append({"view":"login/loading","width":w,"height":h,"form":True,"progress":True})
        print("login/loading",w,h,"PASS",flush=True)
        page.close()
    for role in roles:
        full=fixture(role+".html")
        doc=html.fromstring(full)
        boot=bool(doc.xpath('//*[@id="integroBootLoader"]'))
        for w,h in dimensions:
            page=browser.new_page(viewport={"width":w,"height":h},is_mobile=w<761,has_touch=w<761,reduced_motion="reduce")
            request_handler(page,full)
            page.goto("http://integro.qa/")
            if boot:
                page.evaluate("""()=>{sessionStorage.setItem('integroLoadingContinuo',JSON.stringify({percentual:65,expiraEm:Date.now()+30000}))}""")
                page.add_script_tag(path=root/"js/integro-loading-handoff.js")
                loader=page.locator("#integroBootLoader")
                assert loader.is_visible(),role
                progress(page,loader,loader.locator(".integro-loader-bar"))
                centered(loader,loader.locator(".integro-loader-card"),minimal=True)
                assert page.evaluate("IntegroLoadingContinuo.percentual(0)")>=65
                assert page.evaluate("getComputedStyle(document.querySelector('.layout,.app,.main')).visibility")=="hidden"
                if role=="master-local":snap(page,f"loading-panel-{w}")
                results.append({"view":"bootstrap","role":role,"width":w,"progress":True})
                print("bootstrap",role,w,"PASS",flush=True)
            page.evaluate("""w=>{document.getElementById('integroBootLoader')?.remove();document.body.classList.remove('integro-booting','integro-shell-pending');document.body.classList.add('integro-shell-ready');if(w<761)document.body.classList.add('integro-mobile-app-mode')}""",w)
            page.add_script_tag(path=root/"js/logout-flow.js")
            page.evaluate("""()=>{window.__runs=0;window.__beginLogout=()=>IntegroLogout.solicitar(()=>{window.__runs++;return new Promise(r=>window.__finish=r)},{destino:'/signed-out.html'});}""")
            page.evaluate("()=>{void __beginLogout()}")
            dlg=page.locator(".integro-logout-dialog")
            assert dlg.is_visible()
            assert style(dlg)["background"]=="rgb(255, 255, 255)" and style(dlg)["radius"]=="10px",(role,w,style(dlg))
            assert style(dlg.locator("[data-logout-yes]"))["background"]=="rgb(255, 138, 0)" and style(dlg.locator("[data-logout-yes]"))["radius"]=="8px",(role,w,style(dlg.locator("[data-logout-yes]")))
            assert style(dlg.locator(".integro-logout-head"))["gradient"].find("rgb(7, 20, 40)")>=0
            assert dlg.locator("[data-logout-no]").bounding_box()["height"]>=44
            if role=="master-local":snap(page,f"logout-confirm-{w}")
            dlg.locator("[data-logout-close]").click()
            assert dlg.count()==0 and page.evaluate("__runs")==0
            page.evaluate("()=>{void __beginLogout()}")
            dlg.locator("[data-logout-no]").click()
            assert dlg.count()==0 and page.evaluate("__runs")==0
            page.evaluate("()=>{void __beginLogout()}")
            dlg.locator("[data-logout-yes]").click()
            loaded=dlg.locator(".integro-logout-loading-card")
            loaded.wait_for(state="visible")
            centered(dlg,loaded)
            # Não basta centralizar relativamente a um diálogo incorretamente
            # limitado à largura da confirmação: loading deve ocupar viewport.
            bounds=dlg.evaluate("""e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight}}""")
            assert abs(bounds["x"])<=1 and abs(bounds["y"])<=1 and abs(bounds["w"]-bounds["vw"])<=1 and abs(bounds["h"]-bounds["vh"])<=1,(role,w,bounds)
            assert dlg.get_attribute("aria-busy")=="true" and style(dlg)["gradient"].find("rgb(7, 20, 40)")>=0
            assert style(loaded.locator(".integro-logout-track span"))["background"]=="rgb(255, 138, 0)"
            page.wait_for_function("window.__runs===1&&typeof window.__finish==='function'")
            assert page.url=="http://integro.qa/"
            if role=="master-local":snap(page,f"logout-loading-{w}")
            page.evaluate("__finish()")
            page.wait_for_url("**/signed-out.html")
            assert page.locator("h1").inner_text()=="Signed-out fixture"
            results.append({"view":"logout","role":role,"width":w,"cancel":True,"loading":True,"navigation_after_executor":True})
            print("logout",role,w,"PASS",flush=True)
            page.close()
    browser.close()
a.output.write_text(json.dumps(results,indent=2,ensure_ascii=False))
print(f"{len(results)} combinações Atlas + Vetor de acesso aprovadas.")
