(function (global) {
  "use strict";
  let pending = null;

  function solicitar(encerrar, opcoes = {}) {
    if (pending) return pending;
    const focusAnterior = document.activeElement;
    let executando = false;
    let confirmado = false;
    const dialog = document.createElement("dialog");
    dialog.className = "integro-logout-dialog";
    dialog.setAttribute("aria-labelledby", "logoutTitulo");
    dialog.innerHTML = '<div class="integro-logout-head"><span>Encerrar sessão</span><button class="integro-logout-close" type="button" data-logout-close aria-label="Cancelar saída"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button></div><div class="integro-logout-body"><div class="integro-logout-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6M10 12h11m-4-4 4 4-4 4"/></svg></div><h2 id="logoutTitulo">Deseja encerrar a sessão?</h2><p>Você será direcionado à tela de login do Íntegro.</p><div class="integro-logout-actions"><button type="button" data-logout-no autofocus>Não</button><button type="button" data-logout-yes>Sim</button></div></div>';
    pending = new Promise(resolve => {
      function cancelar() {
        if (confirmado) return;
        dialog.close();
        dialog.remove();
        pending = null;
        focusAnterior?.focus?.();
        resolve(false);
      }
      dialog.addEventListener("cancel", event => { event.preventDefault(); if (!opcoes.automatico && !confirmado) cancelar(); });
      dialog.querySelector("[data-logout-no]").onclick = cancelar;
      dialog.querySelector("[data-logout-close]").onclick = cancelar;
      const executar = async () => {
        if (executando) return;
        executando = true;
        confirmado = true;
        global.__integroLogoutEmAndamento = true;
        dialog.innerHTML = '<div class="integro-logout-loading-card"><div class="integro-logout-brand" aria-label="ÍNTEGRO">ÍNTE<span>GRO</span></div><div class="integro-logout-spinner" aria-hidden="true"></div><h2 id="logoutTitulo">Encerrando sua sessão…</h2><p role="status" aria-live="polite">Aguarde. Você será direcionado à tela de login.</p><div class="integro-logout-track" aria-hidden="true"><span></span></div></div><div class="integro-logout-foot" aria-hidden="true">Íntegro · Gestão inteligente</div>';
        dialog.classList.add("is-loading");
        dialog.setAttribute("aria-busy", "true");
        try {
          await new Promise(resolveFrame => global.requestAnimationFrame(() => global.requestAnimationFrame(resolveFrame)));
          await encerrar();
          global.location.replace(opcoes.destino || "index.html");
          resolve(true);
        } catch (error) {
          executando = false;
          dialog.removeAttribute("aria-busy");
          dialog.classList.remove("is-loading");
          dialog.innerHTML = '<div class="integro-logout-head">Encerrar sessão</div><div class="integro-logout-body"><h2 id="logoutTitulo">Não foi possível encerrar a sessão</h2><p>Verifique sua conexão e tente novamente.</p><div class="integro-logout-actions"><button type="button" data-logout-retry>Tentar sair novamente</button></div></div>';
          dialog.querySelector("button").onclick = executar;
          dialog.querySelector("button").focus();
          console.error("Falha ao sair do sistema", error);
        }
      };
      document.body.appendChild(dialog);
      dialog.showModal();
      dialog.querySelector("[data-logout-yes]").onclick = executar;
      if (opcoes.automatico) executar();
    });
    return pending;
  }
  global.IntegroLogout = Object.freeze({ solicitar, encerrar: (executor, opcoes = {}) => solicitar(executor, { ...opcoes, automatico: true }) });
})(window);
