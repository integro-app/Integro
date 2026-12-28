/* Mantém o campo em foco visível, sem tocar no estado do formulário. */
(() => {
  "use strict";
  const viewport = window.visualViewport;
  if (!viewport) return;
  const mobile = window.matchMedia("(max-width: 980px) and (pointer: coarse)");
  const root = document.documentElement;
  const keyboardInput = 'textarea,input:not([type]),input:is([type="text"],[type="email"],[type="password"],[type="number"],[type="search"],[type="tel"],[type="url"]),[contenteditable]:not([contenteditable="false"])';
  let frame = 0;
  let settle = 0;
  let baseline = 0;
  let baselineWidth = 0;
  const financeDrawerSelector = '#drawer.show:has(.drawer-side-body [id^="cfe"])';
  const saleModalSelector = "#vendedorOperacaoModal.open:has(.integro-venda-simulacao)";

  // Na simulação da venda, o card inteiro é a única superfície rolável
  // enquanto há teclado. Não chamar scrollIntoView (que pode deslocar
  // o documento externo no Android e Safari).
  function revealSale(field, modal, top, bottom) {
    const card = modal.querySelector(".vendedor-operacao-modal-card");
    if (!card) return;
    const rect = field.getBoundingClientRect();
    const bounds = card.getBoundingClientRect();
    const visibleTop = Math.max(top, bounds.top + 8);
    const visibleBottom = Math.min(bottom, bounds.bottom - 8);
    if (visibleBottom <= visibleTop) return;
    const shift = rect.top < visibleTop ? rect.top - visibleTop :
      rect.bottom > visibleBottom ? rect.bottom - visibleBottom : 0;
    if (Math.abs(shift) >= 1) card.scrollBy({ top: shift, behavior: "instant" });
  }

  function reveal(field, top, bottom) {
    function delta() {
      const rect = field.getBoundingClientRect();
      let visibleTop = top;
      let visibleBottom = bottom;
      for (let parent = field.parentElement; parent && parent !== root; parent = parent.parentElement) {
        const style = window.getComputedStyle(parent);
        if (/^(auto|scroll|overlay)$/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
          const box = parent.getBoundingClientRect();
          visibleTop = Math.max(visibleTop, box.top + 8);
          visibleBottom = Math.min(visibleBottom, box.bottom - 8);
        }
        if (style.position === "fixed") break;
      }
      if (rect.top < visibleTop) return rect.top - visibleTop;
      if (rect.bottom > visibleBottom && rect.height <= visibleBottom - visibleTop) return rect.bottom - visibleBottom;
      return 0;
    }
    if (!delta()) return;
    // Rolagem nativa resolve os recortes de gavetas/modais; depois compensamos
    // a área que o teclado recorta sem redimensionar o layout (Safari/Chrome).
    field.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    for (let parent = field.parentElement; parent && parent !== root; parent = parent.parentElement) {
      const shift = delta();
      if (Math.abs(shift) < 1) return;
      const style = window.getComputedStyle(parent);
      if (/^(auto|scroll|overlay)$/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
        parent.scrollBy({ top: shift, behavior: "instant" });
      }
      if (style.position === "fixed") return;
    }
    const shift = delta();
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: "instant" });
  }

  function clearKeyboard() {
    root.removeAttribute("data-integro-keyboard-open");
    for (const name of ["inset", "height", "top"]) root.style.removeProperty("--integro-keyboard-" + name);
  }

  function update() {
    frame = 0;
    const field = document.activeElement;
    const editing = mobile.matches && field?.matches(keyboardInput)
      && !field.matches(':disabled,[readonly],[inputmode="none"]');
    // Não disputar com zoom, rolagem manual ou componentes que já mantêm o campo visível.
    const width = root.clientWidth;
    const height = viewport.height;
    if (!mobile.matches || Math.abs(viewport.scale - 1) > .05) {
      baseline = 0;
      clearKeyboard();
      return;
    }
    if (width !== baselineWidth) {
      baselineWidth = width;
      baseline = Math.max(height, window.innerHeight);
    }
    if (!editing) baseline = Math.max(height, window.innerHeight);
    const covered = Math.max(0, Math.round(window.innerHeight - height));
    const keyboard = editing && Math.max(covered, baseline - height) >= 100;
    if (!keyboard) {
      clearKeyboard();
      return;
    }
    root.toggleAttribute("data-integro-keyboard-open", true);
    root.style.setProperty("--integro-keyboard-inset", covered + "px");
    root.style.setProperty("--integro-keyboard-height", height + "px");
    root.style.setProperty("--integro-keyboard-top", viewport.offsetTop + "px");

    const rect = field.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const top = viewport.offsetTop + 16;
    const bottom = viewport.offsetTop + height - 16;
    if (bottom > top) {
      const saleModal = field.closest?.(saleModalSelector);
      if (saleModal) revealSale(field, saleModal, top, bottom);
      else reveal(field, top, bottom);
    }
  }

  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(update);
  }

  function afterFocus() {
    schedule();
    window.clearTimeout(settle);
    settle = window.setTimeout(schedule, 300);
  }

  document.addEventListener("focusin", afterFocus);
  document.addEventListener("focusout", afterFocus);
  viewport.addEventListener("resize", schedule, { passive: true });
  // A abertura do teclado também pode deslocar a área visível (sem alterar
  // a altura). Cadastro e simulação de venda acompanham esse pan; o card
  // da venda mantém a edição visível sem disputar com a rolagem externa.
  viewport.addEventListener("scroll", () => {
    if (!root.hasAttribute("data-integro-keyboard-open")) return;
    const field = document.activeElement;
    const saleModal = field?.closest?.(saleModalSelector);
    const financeDrawer = field?.closest?.(financeDrawerSelector);
    const baixaModal = field?.closest?.("#vendedorOperacaoModal.open:has(.vendedor-pagamento-form),#integroCorrecaoBaixaDialog[open]");
    if (field?.closest?.("#adicionarCliente.active") || saleModal || financeDrawer || baixaModal) {
      root.style.setProperty("--integro-keyboard-top", viewport.offsetTop + "px");
      if (saleModal || financeDrawer || baixaModal) schedule();
    }
  }, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("pageshow", schedule);
  schedule();
})();
