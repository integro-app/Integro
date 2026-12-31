(function () {
  "use strict";
  if (window.__INTEGRO_MOBILE_NAVIGATION_INSTALLED__) return;
  window.__INTEGRO_MOBILE_NAVIGATION_INSTALLED__ = true;

  const STYLE_ID = "integroResponsiveAuthoritative";
  const STYLE_HREF = "css/integro-mobile.css?v=20260818-v272-perf1&build=20261101-visualrestore2&layout=20261123-padrao1&titulos=20261222";
  const MOBILE_QUERY = window.matchMedia("(max-width: 980px)");
  const body = document.body;

  if (!body || !body.dataset.integroPage) return;

  const desktopDrawer = body.dataset.integroLayout === "padrao-perfis-v1";
  let previousMobileViewport = MOBILE_QUERY.matches;

  let usuarioValidado = false;
  let stylesheetReady = false;
  let shellReady = false;
  let historyArmed = false;
  let bodyObserver = null;
  let loaderObserver = null;
  let menuTriggerHiddenOnScroll = false;
  let lastMenuScrollY = 0;
  let menuScrollAnchor = 0;
  let menuScrollDirection = 0;
  let lastVisualViewportHeight = 0;
  let sidebarCycle = 0;
  let screenWhenMenuOpened = "";

  const SELECTORS = {
    trigger: "[data-integro-menu-trigger], .mobile-menu-btn, .hamburger, #btnMenu",
    sidebar: "[data-integro-sidebar], #sidebar, .sidebar",
    overlay: "[data-integro-sidebar-overlay], #overlay, #sidebarOverlay, .sidebar-overlay, .overlay",
    menuItem: ".sidebar [data-iv-nav-child], [data-integro-sidebar] .menu-item, [data-integro-sidebar] .menu-subitem, [data-integro-sidebar] .menu button, [data-integro-sidebar] a, .sidebar .menu-item, .sidebar .menu-subitem, .sidebar .menu button, .sidebar a",
    close: "[data-close], [data-dismiss], .close-btn, .drawer-close, .modal-close, .notificacoes-vendedor-fechar, [aria-label='Fechar'], [aria-label='Close']",
    transient: [
      ".drawer.show",
      ".drawer.open",
      ".drawer.active",
      ".cliente-modal-wrap.show",
      ".cliente-modal-wrap.open",
      ".notificacoes-vendedor-drawer.show",
      "#integroNotificationCenter:not([hidden])",
      ".dashboard-insight.show",
      ".modal.show",
      ".modal.open",
      ".modal.active",
      ".modal-overlay.show",
      "[role='dialog'][open]"
    ].join(",")
  };

  function isMobile() {
    return MOBILE_QUERY.matches;
  }

  function visible(element) {
    if (!element || !element.isConnected) return false;
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function loadAuthoritativeStylesheet() {
    return new Promise((resolve) => {
      let link = document.querySelector('link[href*="integro-mobile.css"]');
      if (!link) {
        link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = STYLE_HREF;
      }
      link.id = STYLE_ID;
      /* Move a única folha mobile para o fim do body. Assim ela mantém
         autoridade de cascata sem carregar uma segunda versão paralela. */
      body.appendChild(link);
      const ready = () => {
        stylesheetReady = true;
        body.classList.add("integro-responsive-css-ready");
        resolve();
        attemptShellReady();
      };
      if (link.sheet) ready();
      else {
        link.addEventListener("load", ready, { once: true });
        link.addEventListener("error", () => {
          console.error("[ÍNTEGRO] Não foi possível carregar a camada responsiva única.");
          resolve();
        }, { once: true });
      }
    });
  }

  function setViewportClasses() {
    const width = Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0);
    body.classList.toggle("integro-viewport-mobile", width <= 640);
    body.classList.toggle("integro-viewport-tablet", width > 640 && width <= 980);
    body.classList.toggle("integro-viewport-desktop", width > 980);
    body.classList.toggle("integro-mobile-app-mode", width <= 980);

    const externalTrigger = Array.from(document.querySelectorAll(SELECTORS.trigger))
      .some((trigger) => trigger.parentElement === body);
    body.classList.toggle("has-external-menu-trigger", externalTrigger);
  }

  function syncVisualViewport() {
    const height = window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 0;
    if (height > 0 && height !== lastVisualViewportHeight) {
      lastVisualViewportHeight = height;
      document.documentElement.style.setProperty("--integro-visual-vh", `${height}px`);
    }
  }

  function bootFinished() {
    if (body.classList.contains("integro-booting")) return false;
    const loader = document.getElementById("integroBootLoader");
    if (loader && !loader.classList.contains("hide") && visible(loader)) return false;
    return true;
  }

  function hasValidatedUser() {
    if (usuarioValidado || body.classList.contains("integro-access-ready")) return true;
    try {
      if (window.State?.getUsuario?.()) return true;
    } catch (_) {}
    return false;
  }

  function attemptShellReady() {
    if (shellReady || !stylesheetReady || !bootFinished() || !hasValidatedUser()) return;

    shellReady = true;
    bodyObserver?.disconnect();
    loaderObserver?.disconnect();
    bodyObserver = null;
    loaderObserver = null;
    body.classList.remove("integro-shell-pending");
    body.classList.add("integro-shell-ready");

    document.querySelectorAll(SELECTORS.trigger).forEach((trigger) => {
      trigger.setAttribute("aria-expanded", "false");
      trigger.removeAttribute("aria-hidden");
    });

    if (desktopDrawer || isMobile()) {
      menuTriggerHiddenOnScroll = false;
      resetMenuScrollTracking();
      closeSidebar({ restoreFocus: false });
      armHistoryGuard();
    }
    document.dispatchEvent(new CustomEvent("integro-shell-ready"));
  }

  function primarySidebar() {
    return document.querySelector("[data-integro-sidebar]") || document.getElementById("sidebar") || document.querySelector(".sidebar");
  }

  function overlays() {
    return Array.from(document.querySelectorAll(SELECTORS.overlay));
  }

  function menuIsOpen() {
    const sidebar = primarySidebar();
    return Boolean(sidebar && (
      body.classList.contains("menu-mobile-open") ||
      sidebar.classList.contains("show") ||
      sidebar.classList.contains("open") ||
      sidebar.classList.contains("active")
    ));
  }

  function setImportant(element, property, value) {
    if (!element) return;
    if (value === null) element.style.removeProperty(property);
    else element.style.setProperty(property, value, "important");
  }

  /* O HTML legado possui vários patches de menu com !important. Para evitar
     disputa de cascata, o estado final do drawer é normalizado diretamente
     pelo controlador único de navegação. */
  function forceMenuVisualState(open) {
    if (!isMobile()) return;

    const sidebar = primarySidebar();
    if (sidebar) {
      setImportant(sidebar, "display", "block");
      setImportant(sidebar, "transform", open ? "translate3d(0,0,0)" : "translate3d(-104%,0,0)");
      setImportant(sidebar, "visibility", open ? "visible" : "hidden");
      setImportant(sidebar, "pointer-events", open ? "auto" : "none");
      setImportant(sidebar, "opacity", "1");
      setImportant(sidebar, "filter", "none");
      setImportant(sidebar, "backdrop-filter", "none");
      setImportant(sidebar, "-webkit-backdrop-filter", "none");
      setImportant(sidebar, "z-index", "9900");
    }

    overlays().forEach((overlay) => {
      setImportant(overlay, "display", "block");
      setImportant(overlay, "visibility", open ? "visible" : "hidden");
      setImportant(overlay, "opacity", open ? "1" : "0");
      setImportant(overlay, "pointer-events", open ? "auto" : "none");
      setImportant(overlay, "filter", "none");
      setImportant(overlay, "backdrop-filter", "none");
      setImportant(overlay, "-webkit-backdrop-filter", "none");
      setImportant(overlay, "z-index", "9800");
    });

    updateMenuTriggerVisualState(open);
  }

  function updateMenuTriggerVisualState(open = menuIsOpen()) {
    if (!isMobile()) return;
    const hidden = open || menuTriggerHiddenOnScroll;
    const atlasOwnsMenu = body.hasAttribute?.("data-av-mobile-shell") === true;
    document.querySelectorAll(SELECTORS.trigger).forEach((trigger) => {
      // O gatilho legado continua sendo o destino do clique por código,
      // mas não pode reaparecer quando a faixa Atlas assume a apresentação.
      if (atlasOwnsMenu) {
        setImportant(trigger, "display", "none");
        setImportant(trigger, "visibility", "hidden");
        setImportant(trigger, "opacity", "0");
        setImportant(trigger, "pointer-events", "none");
        setImportant(trigger, "transform", "none");
        setImportant(trigger, "transition", "none");
        trigger.setAttribute("aria-hidden", "true");
        return;
      }
      setImportant(trigger, "display", "inline-flex");
      // Na rolagem, mantenha visibility:visible para animar a saída pela opacidade.
      setImportant(trigger, "visibility", open ? "hidden" : "visible");
      setImportant(trigger, "opacity", hidden ? "0" : "1");
      setImportant(trigger, "pointer-events", hidden ? "none" : "auto");
      setImportant(trigger, "transform", menuTriggerHiddenOnScroll && !open ? "translate3d(0,-12px,0)" : "translate3d(0,0,0)");
      setImportant(trigger, "transition", "opacity .2s ease, transform .2s ease");
      if (hidden) trigger.setAttribute("aria-hidden", "true");
      else if (shellReady) trigger.removeAttribute("aria-hidden");
    });
  }

  // A direção é medida no conteúdo principal, não em listas, cards ou gavetas.
  // Um pequeno limiar evita que o menu pisque com o bounce do celular.
  function menuScrollPosition(target) {
    if (!target || target === window || target === document ||
        target === document.documentElement || target === body) {
      return Math.max(0, Number(window.scrollY || document.documentElement.scrollTop || body.scrollTop) || 0);
    }
    if (target.matches?.(".main, main.main, .main-content, .page-content, #mainContent")) {
      return Math.max(0, Number(target.scrollTop) || 0);
    }
    return null;
  }

  function resetMenuScrollTracking() {
    lastMenuScrollY = menuScrollPosition(document);
    menuScrollAnchor = lastMenuScrollY;
    menuScrollDirection = 0;
  }

  function onMenuScroll(event) {
    if (!isMobile() || !shellReady || menuIsOpen()) return;
    if (body.hasAttribute?.("data-av-mobile-shell")) return;
    const current = menuScrollPosition(event.target);
    if (current === null) return;
    if (current <= 18) {
      lastMenuScrollY = current;
      menuScrollAnchor = current;
      menuScrollDirection = 0;
      if (menuTriggerHiddenOnScroll) {
        menuTriggerHiddenOnScroll = false;
        updateMenuTriggerVisualState(false);
      }
      return;
    }

    const delta = current - lastMenuScrollY;
    if (Math.abs(delta) < 1) return;
    const direction = delta > 0 ? 1 : -1;
    if (direction !== menuScrollDirection) {
      menuScrollAnchor = lastMenuScrollY;
      menuScrollDirection = direction;
    }
    lastMenuScrollY = current;

    if (direction > 0 && current - menuScrollAnchor >= 26 && !menuTriggerHiddenOnScroll) {
      menuTriggerHiddenOnScroll = true;
      updateMenuTriggerVisualState(false);
    } else if (direction < 0 && menuScrollAnchor - current >= 18 && menuTriggerHiddenOnScroll) {
      menuTriggerHiddenOnScroll = false;
      updateMenuTriggerVisualState(false);
    }
  }

  function clearForcedMenuVisualState() {
    const properties = [
      "display", "transform", "visibility", "pointer-events", "opacity",
      "filter", "backdrop-filter", "-webkit-backdrop-filter", "z-index", "transition"
    ];
    [primarySidebar(), ...overlays(), ...document.querySelectorAll(SELECTORS.trigger)]
      .filter(Boolean)
      .forEach((element) => properties.forEach((property) => setImportant(element, property, null)));
  }

  function setMenuAria(open) {
    const sidebar = primarySidebar();
    document.querySelectorAll(SELECTORS.trigger).forEach((trigger) => {
      trigger.setAttribute("aria-expanded", String(open));
      if (sidebar?.id) trigger.setAttribute("aria-controls", sidebar.id);
      if (desktopDrawer || isMobile()) trigger.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
    });
    if (sidebar) {
      if (desktopDrawer || isMobile()) sidebar.setAttribute("aria-hidden", String(!open));
      else sidebar.removeAttribute?.("aria-hidden");
      sidebar.inert = (desktopDrawer || isMobile()) && !open;
    }
  }

  function currentScreen() { return document.querySelector("main .screen.active")?.id || ""; }

  function openSidebar() {
    if ((!desktopDrawer && !isMobile()) || !shellReady) return;
    const sidebar = primarySidebar();
    if (!sidebar) return;
    const cycle = ++sidebarCycle;
    screenWhenMenuOpened = currentScreen();

    sidebar.classList.remove("collapsed");
    sidebar.classList.add("show");
    body.classList.remove("sidebar-hidden", "menu-aberto", "sidebar-open");
    body.classList.add("menu-mobile-open");
    body.classList.add("integro-mobile-locked");
    overlays().forEach((overlay) => overlay.classList.add("show"));
    forceMenuVisualState(true);
    setMenuAria(true);

    window.requestAnimationFrame(() => {
      if (cycle !== sidebarCycle || !menuIsOpen()) return;
      const focusTarget = [...sidebar.querySelectorAll(".menu-item.active, .menu button.active, button, a[href], [tabindex='0']")]
        .find(control => !control.disabled && !control.hidden && !control.closest?.("[hidden]") && control.getClientRects().length);
      focusTarget?.focus?.({ preventScroll: true });
    });
  }

  function closeSidebar(options = {}) {
    const sidebar = primarySidebar();
    if (!sidebar) return false;
    sidebarCycle++;
    const wasOpen = menuIsOpen();

    sidebar.classList.remove("show", "open", "active");
    if (isMobile()) sidebar.classList.remove("collapsed");
    overlays().forEach((overlay) => overlay.classList.remove("show", "open", "active"));
    body.classList.remove("menu-mobile-open", "menu-aberto", "sidebar-open");
    body.classList.remove("integro-mobile-locked");
    // Depois de fechar o menu, o acesso volta a ficar disponível para quem
    // precisa reabri-lo, mesmo que a página esteja no meio da rolagem.
    if (wasOpen) {
      menuTriggerHiddenOnScroll = false;
      resetMenuScrollTracking();
    }
    forceMenuVisualState(false);
    setMenuAria(false);

    if (wasOpen && options.restoreFocus !== false) {
      const focusTrigger = body.hasAttribute?.("data-av-mobile-shell")
        ? document.querySelector("[data-av-mobile-menu]") : document.querySelector(SELECTORS.trigger);
      focusTrigger?.focus?.({ preventScroll: true });
    }
    return wasOpen;
  }

  // A camada antiga usa toggleSidebar/fecharSidebar. Ambas devem convergir
  // para este mesmo controlador, sem deixar classes e overlays fora de sincronia.
  window.IntegroMobileNavigation = Object.freeze({
    openSidebar,
    closeSidebar,
    isOpen: menuIsOpen,
    isReady: () => shellReady,
    syncTrigger: () => updateMenuTriggerVisualState()
  });

  function isOnlySubmenuToggle(item) {
    if (!item) return false;
    if (item.classList.contains("integro-sidebar-group-trigger")) return true;
    if (item.classList.contains("has-submenu") && !item.hasAttribute("data-iv-nav-child") && (item.getAttribute("aria-controls") || !item.dataset.modulo)) return true;
    const ariaHasPopup = item.getAttribute("aria-haspopup");
    const onclick = String(item.getAttribute("onclick") || "");
    return Boolean(ariaHasPopup && !/(trocarTela|abrirModulo|navegar|logout|sair)/i.test(onclick));
  }

  function closeVisibleTransient() {
    if (closeSidebar({ restoreFocus: false })) return true;

    const transient = Array.from(document.querySelectorAll(SELECTORS.transient)).find(visible);
    if (!transient) return false;

    const closeButton = transient.querySelector(SELECTORS.close);
    if (closeButton && visible(closeButton)) {
      closeButton.click();
      return true;
    }

    const overlay = transient.querySelector(".drawer-overlay, .modal-overlay, .cliente-modal-overlay, .notificacoes-vendedor-overlay, .dashboard-insight-overlay");
    if (overlay && visible(overlay)) {
      overlay.click();
      return true;
    }

    transient.classList.remove("show", "open", "active");
    body.classList.remove("drawer-open", "modal-open");
    return true;
  }

  function dashboardControl() {
    const candidates = Array.from(document.querySelectorAll(
      "[data-modulo='dashboard'], [data-screen='dashboard'], [data-section='dashboard'], [onclick*=\"trocarTela('dashboard'\"], [onclick*='trocarTela(\"dashboard\"'], .sidebar button, .sidebar a"
    ));
    return candidates.find((element) => {
      const text = `${element.dataset.modulo || ""} ${element.dataset.screen || ""} ${element.dataset.section || ""} ${element.textContent || ""}`.toLowerCase();
      return /dashboard|in[ií]cio|vis[aã]o geral|painel/.test(text) && !/sair|logout/.test(text);
    }) || null;
  }

  function dashboardIsActive() {
    const dashboard = document.getElementById("dashboard");
    if (dashboard && (dashboard.classList.contains("active") || visible(dashboard))) {
      const activeScreens = Array.from(document.querySelectorAll(".screen.active"));
      return activeScreens.length === 0 || activeScreens.includes(dashboard);
    }

    const active = document.querySelector("[data-modulo].active, [data-screen].active, [data-section].active, .menu-item.active, .menu button.active");
    const text = `${active?.dataset?.modulo || ""} ${active?.dataset?.screen || ""} ${active?.dataset?.section || ""} ${active?.textContent || ""}`.toLowerCase();
    return /dashboard|in[ií]cio|vis[aã]o geral|painel/.test(text);
  }

  function showBackHint() {
    let hint = document.getElementById("integroMobileBackHint");
    if (!hint) {
      hint = document.createElement("div");
      hint.id = "integroMobileBackHint";
      hint.setAttribute("role", "status");
      Object.assign(hint.style, {
        position: "fixed",
        left: "12px",
        right: "12px",
        bottom: "max(14px, env(safe-area-inset-bottom))",
        zIndex: "11000",
        padding: "13px 16px",
        borderRadius: "14px",
        background: "#071a33",
        color: "#fff",
        boxShadow: "0 14px 34px rgba(2,6,23,.35)",
        font: "700 13px Inter, sans-serif",
        textAlign: "center",
        opacity: "0",
        pointerEvents: "none",
        transition: "opacity .18s ease"
      });
      hint.textContent = "Você está na tela inicial. Use “Sair” no menu para encerrar a sessão.";
      body.appendChild(hint);
    }

    hint.style.opacity = "1";
    window.clearTimeout(hint._integroTimer);
    hint._integroTimer = window.setTimeout(() => { hint.style.opacity = "0"; }, 2300);
  }

  function armHistoryGuard() {
    if (!isMobile() || !shellReady || historyArmed) return;
    historyArmed = true;
    history.replaceState({ ...(history.state || {}), integroApp: true }, "", location.href);
    history.pushState({ integroMobileGuard: true }, "", location.href);
  }

  function rearmHistoryGuard() {
    if (!isMobile() || !shellReady) return;
    history.pushState({ integroMobileGuard: true }, "", location.href);
  }

  let touchStartX = 0;
  let touchStartY = 0;
  let touchLastX = 0;
  let touchLastY = 0;
  let touchTracking = false;
  let touchHorizontal = false;
  let touchMoveArmed = false;

  function resetTouchGesture() {
    touchTracking = false;
    touchHorizontal = false;
    if (touchMoveArmed) {
      document.removeEventListener("touchmove", onTouchMove, { passive: false });
      touchMoveArmed = false;
    }
  }

  function armTouchMove() {
    if (touchMoveArmed) return;
    // Registra apenas durante um gesto iniciado na borda. O listener não
    // fica pendurado na página inteira nem desaparece após o primeiro swipe.
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    touchMoveArmed = true;
  }

  function canStartSidebarGesture(event) {
    if (!isMobile() || !shellReady || !event.touches || event.touches.length !== 1) return false;
    if (event.target?.closest?.("input, textarea, select, button, a, [contenteditable='true'], .modal, .dialog, .drawer, [role='dialog']")) return false;
    const point = event.touches[0];
    if (menuIsOpen()) return point.clientX <= Math.min(window.innerWidth || 0, 360);
    return point.clientX <= 24;
  }

  function onTouchStart(event) {
    if (!canStartSidebarGesture(event)) return;
    const point = event.touches[0];
    touchStartX = touchLastX = point.clientX;
    touchStartY = touchLastY = point.clientY;
    touchTracking = true;
    touchHorizontal = false;
    armTouchMove();
  }

  function onTouchMove(event) {
    if (!touchTracking || !event.touches || event.touches.length !== 1) return;
    const point = event.touches[0];
    touchLastX = point.clientX;
    touchLastY = point.clientY;
    const dx = touchLastX - touchStartX;
    const dy = touchLastY - touchStartY;
    if (!touchHorizontal && Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      touchHorizontal = true;
    }
    if (touchHorizontal && event.cancelable) event.preventDefault();
    if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx) * 1.25) {
      resetTouchGesture();
    }
  }

  function onTouchEnd() {
    if (!touchTracking) return;
    const dx = touchLastX - touchStartX;
    const dy = touchLastY - touchStartY;
    resetTouchGesture();
    const horizontal = Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.35;
    if (!horizontal) return;
    if (!menuIsOpen() && dx > 0 && touchStartX <= 24) openSidebar();
    else if (menuIsOpen() && dx < 0) closeSidebar({ restoreFocus: false });
  }
  document.addEventListener("usuario-validado", () => {
    usuarioValidado = true;
    attemptShellReady();
  });

  /* Páginas com boot próprio (como vendedor) liberam o shell somente depois
     de concluir todas as pré-validações e carregar a tela inicial. */
  document.addEventListener("integro-app-ready", () => {
    usuarioValidado = true;
    body.classList.add("integro-access-ready");
    attemptShellReady();
  });

  document.addEventListener("touchstart", onTouchStart, { passive: true });
  document.addEventListener("touchend", onTouchEnd, { passive: true });
  document.addEventListener("touchcancel", resetTouchGesture, { passive: true });
  document.addEventListener("scroll", onMenuScroll, { capture: true, passive: true });
  window.addEventListener("scroll", onMenuScroll, { passive: true });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && (desktopDrawer || isMobile()) && shellReady && menuIsOpen()) {
      const sidebar = primarySidebar();
      const controls = [...(sidebar?.querySelectorAll("button, a[href], input, select, textarea, [tabindex]") || [])]
        .filter(control => !control.disabled && !control.hidden && control.getAttribute("tabindex") !== "-1" &&
          !control.closest?.("[hidden]") && control.getClientRects().length);
      const first = controls[0], last = controls[controls.length - 1];
      const inside = sidebar?.contains ? sidebar.contains(document.activeElement) : controls.includes(document.activeElement);
      if (!first) {
        event.preventDefault();
        sidebar?.setAttribute("tabindex", "-1");
        sidebar?.focus?.({ preventScroll: true });
      } else if (event.shiftKey && (document.activeElement === first || !inside)) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key !== "Escape" || (!desktopDrawer && !isMobile()) || !shellReady || !menuIsOpen()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeSidebar();
  }, true);
  document.addEventListener("click", (event) => {
    if ((!desktopDrawer && !isMobile()) || !shellReady) return;

    const trigger = event.target.closest(SELECTORS.trigger);
    if (trigger) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (menuIsOpen()) closeSidebar();
      else openSidebar();
      return;
    }

    const overlay = event.target.closest(SELECTORS.overlay);
    if (overlay && body.classList.contains("menu-mobile-open")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeSidebar();
      return;
    }

    const menuItem = event.target.closest(SELECTORS.menuItem);
    if (menuItem && !isOnlySubmenuToggle(menuItem) && !/sair|logout/i.test(menuItem.textContent || "")) {
      const cycle = sidebarCycle;
      window.setTimeout(() => {
        // A categoria pode ter sido montada pelo próprio clique. Nunca
        // tratar o botão do grupo como destino durante essa atualização.
        if (cycle === sidebarCycle && !isOnlySubmenuToggle(menuItem) && !event.defaultPrevented) closeSidebar({ restoreFocus: false });
      }, 80);
    }
  }, true);

  // A navegação confirmada também fecha o drawer, inclusive quando um
  // submenu ou atalho legado abriu a tela sem passar pelo clique padrão.
  document.addEventListener("integro-tela-alterada", (event) => {
    if (body.dataset.integroPage !== "master-local" || !isMobile() || !shellReady || !event.detail?.tela) return;
    // Reemissões da mesma tela (renderização/permissões) não são navegação.
    // Filhos da categoria fecham pelo clique e a mudança real de tela
    // também fecha o menu; abrir/recolher um grupo sozinho não fecha.
    const activeScreen = currentScreen();
    if (activeScreen && activeScreen !== screenWhenMenuOpened &&
        (menuIsOpen() || body.classList.contains("integro-mobile-locked"))) closeSidebar({ restoreFocus: false });
  });

  window.addEventListener("popstate", () => {
    if (!isMobile() || !shellReady) return;

    if (closeVisibleTransient()) {
      rearmHistoryGuard();
      return;
    }

    if (!dashboardIsActive()) {
      const dashboard = dashboardControl();
      dashboard?.click?.();
      rearmHistoryGuard();
      return;
    }

    rearmHistoryGuard();
    showBackHint();
  });

  function handleViewportChange() {
    syncVisualViewport();
    setViewportClasses();
    const mobileNow = isMobile();
    const changed = mobileNow !== previousMobileViewport;
    previousMobileViewport = mobileNow;
    if (mobileNow) {
      menuTriggerHiddenOnScroll = false;
      resetMenuScrollTracking();
      if (shellReady) {
        if (changed) setMenuAria(menuIsOpen());
        updateMenuTriggerVisualState(menuIsOpen());
        armHistoryGuard();
      }
    } else if (changed) {
      menuTriggerHiddenOnScroll = false;
      historyArmed = false;
      closeSidebar({ restoreFocus: false });
      clearForcedMenuVisualState();
      // Ao voltar para desktop, nenhuma marcação mobile pode deixar
      // os gatilhos (ou a sidebar permanente) ocultos para acessibilidade.
      document.querySelectorAll(SELECTORS.trigger).forEach(trigger => trigger.removeAttribute("aria-hidden"));
      if (!desktopDrawer) primarySidebar()?.removeAttribute("aria-hidden");
    }
  }

  window.addEventListener("resize", handleViewportChange, { passive: true });
  window.addEventListener("orientationchange", handleViewportChange, { passive: true });
  window.visualViewport?.addEventListener?.("resize", handleViewportChange, { passive: true });
  window.visualViewport?.addEventListener?.("scroll", syncVisualViewport, { passive: true });
  window.addEventListener("pageshow", () => {
    syncVisualViewport();
    setViewportClasses();
    if (isMobile() && shellReady) {
      menuTriggerHiddenOnScroll = false;
      resetMenuScrollTracking();
      updateMenuTriggerVisualState(menuIsOpen());
      armHistoryGuard();
    }
  });

  bodyObserver = new MutationObserver(attemptShellReady);
  bodyObserver.observe(body, { attributes: true, attributeFilter: ["class"] });

  const loader = document.getElementById("integroBootLoader");
  if (loader) {
    loaderObserver = new MutationObserver(attemptShellReady);
    loaderObserver.observe(loader, { attributes: true, attributeFilter: ["class", "style"] });
  }

  syncVisualViewport();
  setViewportClasses();
  loadAuthoritativeStylesheet().then(attemptShellReady);

  if (!desktopDrawer && !document.getElementById("integroDesktopNavigationScript")) {
    const desktopNavigationScript = document.createElement("script");
    desktopNavigationScript.src = "js/integro-desktop-navigation.js?v=20261123-padrao2&notificacoes=20261126-topo";
    desktopNavigationScript.async = true;
    body.appendChild(desktopNavigationScript);
  }

  /* Reparo de layout do Vendedor no shell unificado: carregamento tardio,
     após os estilos legados. É estritamente escopado a body.perfil-vendedor. */
  if (body.dataset.integroPage === "master-local" && !document.getElementById("integroSellerShellCss")) {
    const sellerStyle = document.createElement("link");
    sellerStyle.id = "integroSellerShellCss";
    sellerStyle.rel = "stylesheet";
    sellerStyle.href = "css/integro-vendedor-shell-dashboard.css?v=20261120-shell1&scroll=20261126&rail=20261221";
    body.appendChild(sellerStyle);
  }

  /* Fallback seguro: só libera páginas sem boot loader se o usuário já está no State. */
  window.setTimeout(() => {
    try {
      if (window.State?.getUsuario?.()) usuarioValidado = true;
    } catch (_) {}
    attemptShellReady();
  }, 1200);
})();

