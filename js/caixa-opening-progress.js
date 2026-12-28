(function (global) {
  "use strict";
  let active = false;
  const state = () => global.State || (typeof State !== "undefined" ? State : null);
  function incorporar(result) {
    if (!result?.caixaId || !result.caixa) return;
    const box = {...result.caixa,id:result.caixaId};
    const merge = list => [...(list || []).filter(item => item.id !== box.id),box];
    global.caixasCache = merge(global.caixasCache || state()?.getCaixas?.());
    state()?.setCaixas?.(global.caixasCache);
    if (global.CX) global.CX.caixas = merge(global.CX.caixas);
    global.IntegroDataRuntime?.invalidar?.("caixas-tela:");
  }
  // O diálogo aparece imediatamente; a consulta é exclusivamente de leitura.
  // Nenhuma abertura é iniciada até a confirmação explícita e a elegibilidade.
  function confirmar(equipes, preparar) {
    if (document.getElementById("caixaOpeningConfirmDialog")) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const dialog = document.createElement("dialog");
      dialog.id = "caixaOpeningConfirmDialog";
      dialog.className = "caixa-date-dialog caixa-opening-confirm";
      dialog.setAttribute("aria-labelledby","caixaOpeningConfirmTitle");
      dialog.innerHTML = '<form><h2 id="caixaOpeningConfirmTitle">Abrir novo caixa?</h2><p>Deseja abrir um novo caixa para as equipes selecionadas?</p><p role="status" data-opening-status aria-live="polite">Consultando elegibilidade das equipes…</p><progress aria-label="Consultando elegibilidade"></progress><ul data-opening-propostas hidden></ul><p data-opening-avisos hidden></p><label data-opening-motivo hidden>Justificativa obrigatória da abertura retroativa<textarea name="reason" rows="3" maxlength="500"></textarea></label><p data-error role="alert"></p><div class="caixa-date-actions"><button type="button" data-opening-no>Não</button><button type="submit" disabled>Sim</button></div></form>';
      const status=dialog.querySelector("[data-opening-status]"), submit=dialog.querySelector("[type=submit]"), no=dialog.querySelector("[data-opening-no]"), motivo=dialog.querySelector("[name=reason]");
      let finalizado=false, plano=null;
      const finish=(value,error)=>{
        if(finalizado)return;
        finalizado=true;dialog.close();dialog.remove();
        if(error)reject(error);else resolve(value);
      };
      no.onclick=()=>finish(null);
      dialog.addEventListener("cancel",event=>{event.preventDefault();finish(null);});
      dialog.querySelector("form").onsubmit=event=>{
        event.preventDefault();
        if(finalizado||!plano||submit.disabled)return;
        if(plano.propostas.some(p=>p.retro)&&!motivo.value.trim()){
          dialog.querySelector("[data-error]").textContent="Informe a justificativa obrigatória.";motivo.focus();return;
        }
        submit.disabled=no.disabled=true;
        finish({...plano,motivo:motivo.value.trim()});
      };
      document.body.appendChild(dialog);dialog.showModal();no.focus();
      Promise.resolve().then(()=>preparar(()=>finalizado)).then(result=>{
        if(finalizado)return;
        plano=result;
        const lista=dialog.querySelector("[data-opening-propostas]");
        for(const texto of plano.resumo){
          const item=document.createElement("li");item.textContent=texto;lista.appendChild(item);
        }
        lista.hidden=false;
        const avisos=dialog.querySelector("[data-opening-avisos]");
        const mensagens=[...plano.bloqueadas,...plano.avisosElegibilidade];
        avisos.textContent=mensagens.join(" ");avisos.hidden=!mensagens.length;
        const retro=plano.propostas.some(p=>p.retro);
        dialog.querySelector("[data-opening-motivo]").hidden=!retro;motivo.required=retro;
        dialog.querySelector("progress").hidden=true;
        status.textContent=plano.propostas.length+" caixa(s) individuais em "+equipes+" equipe(s) selecionada(s). O saldo inicial será herdado do último caixa fechado de cada vendedor.";
        submit.disabled=false;
      },error=>finish(null,error));
    });
  }
  async function executar(tasks, opcoes = {}) {
    if (active || !tasks.length) return null;
    active = true;
    const equipes = Math.max(0, Number(opcoes.equipes) || 0);
    let completed = 0, dialog;
    try {
      dialog = document.createElement("dialog");
      dialog.className = "caixa-date-dialog caixa-opening-progress";
      dialog.setAttribute("aria-label","Abertura de caixa em andamento");
      dialog.innerHTML = '<h2>Abrindo caixas por vendedor</h2><p role="status" aria-live="polite"></p><progress aria-label="Caixas confirmados"></progress><p data-caixas-explicacao></p>';
      const explicacao = dialog.querySelector('[data-caixas-explicacao]');
      if (explicacao) explicacao.textContent = equipes ? `${equipes} equipe(s) selecionada(s), ${tasks.length} caixa(s) individuais. Cada vendedor possui seu próprio caixa.` : `${tasks.length} caixa(s) individuais para abertura.`;
      dialog.addEventListener("cancel",event => event.preventDefault());
      document.body.appendChild(dialog);
      dialog.showModal();
      const bar = dialog.querySelector("progress"), status = dialog.querySelector('[role="status"]');
      bar.max = tasks.length;
      // Uma única chamada usa a barra indeterminada até o servidor confirmar.
      if (tasks.length > 1) bar.value = 0;
      for (const task of tasks) {
        status.textContent = `Abrindo caixa do vendedor ${completed+1} de ${tasks.length}…`;
        await task();
        bar.value = ++completed;
        status.textContent = `${completed} de ${tasks.length} caixa(s) confirmado(s).`;
      }
      return {concluidos:completed};
    } catch (error) {
      throw new Error(`${completed} de ${tasks.length} caixas confirmados. ${error.message || "A abertura falhou."} Os caixas já abertos foram preservados.`);
    } finally {
      dialog?.close();
      dialog?.remove();
      active = false;
    }
  }
  global.IntegroAberturaCaixa = {executar,incorporar,confirmar};
})(window);
