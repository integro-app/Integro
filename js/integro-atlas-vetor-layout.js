/* Atlas + Vetor: a faixa persistente desktop reutiliza a navegação e o
   centro de notificações já autorizados. Não busca dados, não altera
   rotas, identidade, autenticação, permissões ou estados dos módulos. */
(function (global) {
  "use strict";
  const doc = global.document;
  if (!doc || doc.body?.dataset.integroPage === "login") return;
  const names = {dashboard:"Dashboard",cobrancas:"Operação",vendas:"Vendas",clientes:"Clientes",
    indicacoes:"Leads e captação",captacao:"Leads e captação",recuperacaoCredito:"Recuperação de crédito",
    adicionarCliente:"Criar cliente",financeiro:"Controle financeiro",financeiroOperacional:"Movimentações",
    caixas:"Caixas",movimentacoes:"Movimentações",configuracoes:"Configurações",config:"Configurações",
    equipes:"Equipes",usuarios:"Usuários e permissões",chatInterno:"Chat",chat:"Chat",auditoria:"Auditoria",
    relatorios:"Relatórios",minhaConta:"Minha conta",aprovacoesFinanceiro:"Aprovações financeiras",
    aprovacoesComercial:"Aprovações comerciais",notificacoes:"Notificações",
    conciliacao:"Conciliação",cargos:"Cargos",unidades:"Unidades",supervisao:"Gestão de Equipes",
    solicitacoes:"Solicitações",indicadores:"Indicadores",documentacao:"Documentação",
    monitoramento:"Monitoramento",contratosDigitais:"Contratos digitais",contas:"Contas",
    fornecedores:"Fornecedores",departamentos:"Departamentos",planos:"Planos",logs:"Auditoria",
    inicio:"Início",avisos:"Avisos",piloto:"Atendimento do piloto",perfil:"Meu perfil",
    telaNovaCaptador:"Criar cliente",telaMinhasCaptador:"Gerenciar leads",
    telaRelatorioCaptador:"Relatórios",telaChatCaptador:"Chat",
    auditoriaAuditorPanel:"Auditoria",chatAuditorPanel:"Chat"};
  const bellIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10Zm-8 13h4"/></svg>';
  const mobileMenuIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke-linecap="round"/></svg>';
  const menuIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/></svg>';
  let bar=null, mobileBar=null, mobileBell=null, raf=0, observedRoute=null;
  let previousTitle=null, previousHeader=null, previousMenu=null, observedMain=null;
  let observedScreens=new WeakSet();
  const navigationObserver=typeof global.MutationObserver==="function"?new global.MutationObserver(schedule):null;
  const menuSelector="[data-integro-menu-trigger],.mobile-menu-btn,.hamburger,#btnMenu,#integroEquipeMenuToggle";
  const findMenu=()=>doc.querySelector(menuSelector);
  // Perfil interno usa avisos globais, não o centro de tenant. Reutilizar
  // exclusivamente o botão já autorizado (inclusive disabled e contador).
  const internalBell=()=>doc.body.dataset.integroPage==="usuario-integro"?doc.getElementById("integroSidebarBell"):null;
  const bellAvailable=()=>!!global.IntegroNotificationCenter?.toggle||!!internalBell();
  const openBell=()=>global.IntegroNotificationCenter?.toggle?global.IntegroNotificationCenter.toggle():internalBell()?.click();
  function syncInternalBell(){
    const source=internalBell();if(!source||global.IntegroNotificationCenter?.toggle)return;
    const count=source.querySelector("[data-nc-sidebar-count]");
    for(const btn of [bar?.querySelector("[data-av-bell]"),mobileBell]){
      if(!btn)continue;
      btn.disabled=source.disabled;
      btn.setAttribute("aria-label",source.getAttribute("aria-label")||"Avisos globais");
      const badge=btn.querySelector("[data-notification-count]");
      badge.textContent=count?.textContent||"";
      badge.hidden=!count||count.hidden;
      badge.dataset.count=badge.hidden?"0":badge.textContent;
    }
  }
  const routeObserver=typeof global.MutationObserver==="function"?new global.MutationObserver(records=>{
    const relevant=records.some(r=>[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(
      n.matches?.("h1,h2,.section-header,.unified-profile-head,[data-av-page],.cx-head")||
      n.querySelector?.(".section-header h2,.unified-profile-head h2,.cx-head-brand h2,#rcTitle")
    )));
    if(relevant)schedule();
  }):null;
  function refresh(){
    raf=0;
    const main=doc.querySelector("main.main, .layout>main, .shell>main");
    if (!main || !doc.body.dataset.integroPage) return;
    // Some legacy routers toggle inline display, but leave the previous
    // .active class in place. Only a currently visible route may own the title.
    const routes=[...main.querySelectorAll("[data-av-page]")].filter(el=>!el.parentElement.closest("[data-av-page]"));
    const visibleRoute=el=>!el.hidden&&!el.closest("[hidden]")&&global.getComputedStyle(el).display!=="none"&&el.getClientRects().length>0;
    const visible=routes.filter(visibleRoute);
    const active=visible.find(el=>el.matches(".active"))||visible[0]||
      [...main.querySelectorAll(".screen.active,.view.active,.page.active,.aba.active")].find(visibleRoute);
    if(navigationObserver){
      if(observedMain!==main){navigationObserver.disconnect();observedScreens=new WeakSet();observedMain=main;navigationObserver.observe(main,{childList:true});}
      for(const route of routes)if(!observedScreens.has(route)){
        observedScreens.add(route);navigationObserver.observe(route,{attributes:true,attributeFilter:["class","style","hidden","data-fin-active-tab","data-origem-criacao-cliente"]});
      }
    }
    if(active!==observedRoute&&routeObserver){
      routeObserver.disconnect();observedRoute=active;
      // Only observe route-level content replacement; no database subscription.
      if(active)routeObserver.observe(active,{childList:true,subtree:true});
    }
    const actual=active?.querySelector(".section-header h2,.page-header h2,.unified-profile-head h2,.vendedor-operacao-header h2,.vendedor-clientes-header h2,h1,h2");
    const contextualTitle=active?.id==="caixas"?active.querySelector("[data-av-context-title]")?.dataset.avContextTitle?.trim():"";
    const title=contextualTitle||(active?.id==="adicionarCliente"&&active?.dataset.origemCriacaoCliente?"Leads e Captação":active?.id==="financeiroOperacional"&&active?.dataset.finActiveTab==="aprovacoes"?"Aprovações":names[active?.id]) || actual?.textContent?.trim() || main.querySelector(".topbar h1,.topbar h2,header h1,header h2,h1,h2")?.textContent?.trim();
    if (!title) return;
    if (!bar || !bar.isConnected) {
      bar=doc.createElement("header");
      bar.className="av-desktop-header";
      bar.innerHTML='<button type="button" data-av-menu aria-label="Alternar menu">'+menuIcon+'</button><strong data-av-title></strong><button type="button" data-av-bell aria-label="Notificações">'+bellIcon+'<span class="av-bell-badge" data-notification-count data-count="0" hidden></span></button>';
      main.prepend(bar);
      bar.querySelector("[data-av-menu]").addEventListener("click",()=>{
        const native=doc.querySelector("[data-integro-desktop-rail-toggle],.sidebar .collapse-btn,[data-integro-menu-trigger],.hamburger,#btnMenu");
        (native||findMenu())?.click();
      });
      bar.querySelector("[data-av-bell]").addEventListener("click",openBell);
    }
    const titleNode=bar.querySelector("[data-av-title]");
    if(titleNode.textContent!==title)titleNode.textContent=title;
    bar.querySelector("[data-av-bell]").hidden=!bellAvailable();
    bar.querySelector("[data-av-menu]").hidden=!doc.querySelector("[data-integro-desktop-rail-toggle],.sidebar .collapse-btn,"+menuSelector);
    if (!mobileBar && bellAvailable()) {
      mobileBar=doc.createElement("header");
      mobileBar.className="av-mobile-header";
      mobileBar.innerHTML='<button type="button" data-av-mobile-menu aria-label="Abrir menu">'+mobileMenuIcon+'</button><strong data-av-mobile-title></strong><button type="button" class="av-mobile-bell" aria-label="Notificações">'+bellIcon+'<span class="av-bell-badge" data-notification-count data-count="0" hidden></span></button>';
      main.prepend(mobileBar);
      mobileBell=mobileBar.querySelector(".av-mobile-bell");
      mobileBell.addEventListener("click",openBell);
      mobileBar.querySelector("[data-av-mobile-menu]").addEventListener("click",()=>findMenu()?.click());
    }
    if(mobileBar){
      const mobile=!!global.matchMedia?.("(max-width: 760px)")?.matches;
      const menu=findMenu();
      const enabled=mobile&&bellAvailable();
      const changedOwner=doc.body.hasAttribute("data-av-mobile-shell")!==enabled;
      doc.body.toggleAttribute("data-av-mobile-shell",enabled);
      mobileBar.hidden=!enabled;
      mobileBell.hidden=!bellAvailable();
      mobileBar.querySelector("[data-av-mobile-menu]").hidden=!menu;
      const caption=mobileBar.querySelector("[data-av-mobile-title]");
      if(caption.textContent!==title)caption.textContent=title;
      if(previousMenu&&previousMenu!==menu)previousMenu.removeAttribute("data-av-native-menu");
      if(menu)menu.toggleAttribute("data-av-native-menu",enabled);
      if(changedOwner||previousMenu!==menu)global.IntegroMobileNavigation?.syncTrigger?.();
      previousMenu=menu;
      // A title must not be picked from a filter row, card or nested drawer.
      // Keep native headings and all controls in the DOM for desktop and a11y;
      // remove only the redundant, title-only band on mobile.
      const selectors=["#rcTitle",".dashboard-page-title h2",".av-leads-page-header h2",".clientes-page-header h2",".vendas-master-header h2","#gestaoHeader h2",".unified-profile-head h2",".vendedor-operacao-header h2",".vendedor-clientes-header h2",".cx-head h2",".integro-shared-header h2",".section-header h2",".page-header h2"];
      let nativeTitle=null;
      if(enabled)for(const selector of selectors){
        nativeTitle=[...(active?.querySelectorAll(selector)||[])].find(el=>el.getClientRects().length||el.hasAttribute("data-av-duplicate-title"));
        if(nativeTitle)break;
      }
      const nativeHeader=nativeTitle?.closest("#rcPanel .mlc-client-label,.dashboard-page-title,.av-leads-page-header,.clientes-page-header,.vendas-master-header,#gestaoHeader,.unified-profile-head,.vendedor-operacao-header,.vendedor-clientes-header,.cx-head,.integro-shared-header,.section-header,.page-header");
      if(previousTitle&&previousTitle!==nativeTitle)previousTitle.removeAttribute("data-av-duplicate-title");
      if(previousHeader&&previousHeader!==nativeHeader){previousHeader.removeAttribute("data-av-title-only");previousHeader.removeAttribute("data-av-native-heading");}
      if(nativeTitle)nativeTitle.setAttribute("data-av-duplicate-title","");
      if(nativeHeader){
        const meaningful=[...nativeHeader.querySelectorAll("button,a,input,select,textarea,[role=button]")].some(el=>!el.hidden&&el.getClientRects().length);
        const wasTitleOnly=nativeHeader.hasAttribute("data-av-title-only");
        const extra=(nativeHeader.innerText||"").replace(nativeTitle.textContent,"").trim();
        const controls=[...nativeHeader.querySelectorAll("button,a,input,select,textarea,[role=button]")].some(el=>!el.hidden&&el.style.display!=="none");
        nativeHeader.toggleAttribute("data-av-title-only",!meaningful&&(!extra||wasTitleOnly&&!controls));
        nativeHeader.setAttribute("data-av-native-heading","");
      }
      previousTitle=nativeTitle;previousHeader=nativeHeader;
    }
    syncInternalBell();
    if(!bar.dataset.avInitialized){bar.dataset.avInitialized="true";global.atualizarBadgeNotificacoes?.();}
  }
  function schedule(){if(!raf)raf=global.requestAnimationFrame(refresh);}
  ["DOMContentLoaded","usuario-validado","integro-tela-alterada","integro-financeiro-aba-alterada","integro-menu-unificado-renderizado","integro-painel-permissoes-aplicadas","integro-shell-ready"].forEach(e=>doc.addEventListener(e,schedule));
  if(internalBell()&&typeof global.MutationObserver==="function"){
    const obs=new global.MutationObserver(schedule);
    obs.observe(internalBell(),{attributes:true,childList:true,subtree:true,characterData:true});
  }
  global.addEventListener("load",schedule,{once:true});
  global.addEventListener("resize",schedule,{passive:true});
  schedule();
})(window);
