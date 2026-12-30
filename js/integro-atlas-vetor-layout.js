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
    aprovacoesComercial:"Aprovações comerciais",notificacoes:"Notificações"};
  const bellIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10Zm-8 13h4"/></svg>';
  const menuIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/></svg>';
  let bar=null, mobileBell=null, raf=0;
  function refresh(){
    raf=0;
    const main=doc.querySelector("main.main, .layout>main, .shell>main");
    if (!main || !doc.body.dataset.integroPage) return;
    const active=main.querySelector(".screen.active,.view.active,.page.active");
    const actual=active?.querySelector(".section-header h2,.page-header h2,.unified-profile-head h2,.vendedor-operacao-header h2,.vendedor-clientes-header h2,h1,h2");
    const title=names[active?.id] || actual?.textContent?.trim() || main.querySelector(".topbar h1,.topbar h2,header h1,header h2,h1,h2")?.textContent?.trim();
    if (!title) return;
    if (!bar || !bar.isConnected) {
      bar=doc.createElement("header");
      bar.className="av-desktop-header";
      bar.innerHTML='<button type="button" data-av-menu aria-label="Alternar menu">'+menuIcon+'</button><strong data-av-title></strong><button type="button" data-av-bell aria-label="Notificações">'+bellIcon+'<span class="av-bell-badge" data-notification-count data-count="0" hidden></span></button>';
      main.prepend(bar);
      bar.querySelector("[data-av-menu]").addEventListener("click",()=>{
        const native=doc.querySelector("[data-integro-desktop-rail-toggle],.sidebar .collapse-btn,[data-integro-menu-trigger],.hamburger,#btnMenu");
        native?.click();
      });
      bar.querySelector("[data-av-bell]").addEventListener("click",()=>global.IntegroNotificationCenter?.toggle?.());
    }
    bar.querySelector("[data-av-title]").textContent=title;
    bar.querySelector("[data-av-bell]").hidden=!global.IntegroNotificationCenter?.toggle;
    bar.querySelector("[data-av-menu]").hidden=!doc.querySelector("[data-integro-desktop-rail-toggle],.sidebar .collapse-btn,[data-integro-menu-trigger],.hamburger,#btnMenu");
    if (!mobileBell && global.IntegroNotificationCenter?.toggle) {
      mobileBell=doc.createElement("button");
      mobileBell.type="button";mobileBell.className="av-mobile-bell";
      mobileBell.setAttribute("aria-label","Notificações");
      mobileBell.innerHTML=bellIcon+'<span class="av-bell-badge" data-notification-count data-count="0" hidden></span>';
      mobileBell.addEventListener("click",()=>global.IntegroNotificationCenter?.toggle?.());
      doc.body.appendChild(mobileBell);
    }
    if (mobileBell) mobileBell.hidden=!global.IntegroNotificationCenter?.toggle;
    global.atualizarBadgeNotificacoes?.();
  }
  function schedule(){if(!raf)raf=global.requestAnimationFrame(refresh);}
  ["DOMContentLoaded","usuario-validado","integro-tela-alterada","integro-menu-unificado-renderizado","integro-painel-permissoes-aplicadas"].forEach(e=>doc.addEventListener(e,schedule));
  global.addEventListener("load",schedule,{once:true});
  schedule();
})(window);
