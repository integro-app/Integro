(function (global) {
  "use strict";

  const state = { active: "empresa", config: null, loading: null, saving: false, scope: "", formScope: "" };
  const DAYS = [
    [0, "Dom"], [1, "Seg"], [2, "Ter"], [3, "Qua"], [4, "Qui"], [5, "Sex"], [6, "Sáb"]
  ];

  function service() { return global.IntegroConfiguracoesEmpresa; }
  function user() { return global.State?.getUsuario?.() || global.usuarioLogado || global.currentUserData || {}; }
  function access() { return global.IntegroAcesso?.acessoUsuario?.(user()) || {}; }
  function tenant() { return String(global.State?.getTenantId?.() || access().tenantId || user().clientePlataformaId || "").trim(); }
  function canEdit() { return access().perfil === "master_local"; }
  function context() { return JSON.stringify([tenant(), access().authUid || user().authUid || user().uid, access().perfil]); }
  function esc(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function clone(value) { return JSON.parse(JSON.stringify(value || {})); }
  function notify(message, type = "info") {
    if (global.UIHelpers?.alerta) return global.UIHelpers.alerta(message, type);
    global.notificarIntegro?.(message, type);
  }

  const pageIds = Object.freeze({
    empresa: "configEmpresaBox",
    usuariosPermissoes: "configUsuariosPermissoesBox",
    catalogos: "configCatalogosBox",
    regras: "configRegrasBox"
  });
  const tabIds = Object.freeze({
    empresa: "tabConfigEmpresa",
    usuariosPermissoes: "tabConfigUsuariosPermissoes",
    catalogos: "tabConfigCatalogos",
    regras: "tabConfigRegras"
  });

  function normalizePage(page) {
    const key = String(page || "").trim();
    if (["usuarios", "equipes", "cargos", "usuariosPermissoes"].includes(key)) return "usuariosPermissoes";
    if (key === "financeiro") return "catalogos";
    return pageIds[key] ? key : "empresa";
  }

  function setVisiblePage(page) {
    const selected = normalizePage(page);
    Object.entries(pageIds).forEach(([key, id]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.style.display = key === selected ? "block" : "none";
      el.hidden = key !== selected;
    });
    document.getElementById("configEstruturaBox")?.setAttribute("hidden", "");
    document.getElementById("configRelatoriosBox")?.setAttribute("hidden", "");
    document.querySelectorAll(".config-module-tab").forEach(button => button.classList.remove("active"));
    document.getElementById(tabIds[selected])?.classList.add("active");
    state.active = selected;
    return selected;
  }

  function loadingHtml(label = "Carregando configurações...") {
    return '<div class="config-note" data-config-loading-state><span class="material-symbols-rounded">sync</span><div><strong>' +
      esc(label) + '</strong><p>Buscando as regras oficiais desta empresa.</p></div></div>';
  }

  function errorHtml(error) {
    return '<div class="config-note"><span class="material-symbols-rounded">error</span><div><strong>Não foi possível carregar as configurações</strong><p>' +
      esc(error?.message || "Tente novamente.") +
      '</p><button class="ghost-btn" type="button" onclick="IntegroConfiguracoesUnificadas.reload()">Tentar novamente</button></div></div>';
  }

  async function load(force = false) {
    const tenantId = tenant();
    if (!tenantId) throw new Error("Empresa não identificada para carregar configurações.");
    const scope = context();
    if (state.scope !== scope) {
      state.scope = scope;
      state.config = null;
      state.loading = null;
      state.formScope = "";
    }
    if (state.loading) return state.loading;
    if (state.config && !force && String(state.config.clientePlataformaId || tenantId) === tenantId) return state.config;
    if (!service()?.carregar) throw new Error("Serviço de configurações indisponível.");
    const tenantAtLoad = tenantId;
    const loading = (async () => {
      const config = await service().carregar(tenantAtLoad);
      if (tenantAtLoad !== tenant()) return null;
      if (scope !== context()) return null;
      state.config = config;
      return config;
    })();
    state.loading = loading;
    try { return await loading; }
    finally { if (state.loading === loading) state.loading = null; }
  }

  function empresaHtml(config) {
    const edit = canEdit();
    const dias = new Set((config.operacao?.diasTrabalho || []).map(Number));
    return `<div class="config-block">
      <div class="config-block-head"><div><h3>Empresa e operação</h3><p>Dados cadastrais somente para leitura; solicite alterações ao suporte Íntegro. Horários e dias de trabalho são configuráveis.</p></div></div>
      <div class="config-form-grid">
        <label>Nome de exibição<input id="cfgEmpresaNome" value="${esc(config.empresa?.nomeExibicao || global.State?.getEmpresaNome?.() || "")}" maxlength="120" readonly></label>
        <label>Fuso horário<input value="${esc(config.empresa?.fusoHorario || "America/Sao_Paulo")}" disabled></label>
        <label>Horário inicial<input id="cfgHorarioInicio" type="time" value="${esc(config.operacao?.horarioInicio || "08:00")}" ${edit ? "" : "disabled"}></label>
        <label>Horário final<input id="cfgHorarioFim" type="time" value="${esc(config.operacao?.horarioFim || "20:00")}" ${edit ? "" : "disabled"}></label>
        <label>Inatividade da sessão<input value="30 minutos" disabled></label>
        <label>Moeda<input value="BRL" disabled></label>
      </div>
      <div class="config-block" style="margin-top:14px"><strong>Dias de trabalho</strong><div class="config-inline-actions" style="margin-top:10px;flex-wrap:wrap">
        ${DAYS.map(([value, label]) => `<label class="ghost-btn" style="display:inline-flex;gap:7px;align-items:center"><input data-cfg-workday type="checkbox" value="${value}" ${dias.has(value) ? "checked" : ""} ${edit ? "" : "disabled"}>${label}</label>`).join("")}
      </div></div>
      ${edit ? '<div class="config-inline-actions"><button id="cfgSalvarEmpresa" class="primary-btn" type="button" onclick="IntegroConfiguracoesUnificadas.saveEmpresa()"><span class="material-symbols-rounded">save</span>Salvar horários de operação</button></div>' : '<div class="config-note"><span class="material-symbols-rounded">visibility</span><div><strong>Somente leitura</strong><p>A edição destas regras é exclusiva do Master Local.</p></div></div>'}
    </div><section class="config-block" style="margin-top:14px"><div class="config-block-head"><div><h3>Produtos de clientes</h3><p>Segmentação comercial desta empresa.</p></div></div>
      <div class="list">${(config.clientes?.produtos||[]).map(p=>`<div class="detail-card"><strong>${esc(p.nome)}</strong></div>`).join("")||'<small>Nenhum produto cadastrado.</small>'}</div>
      ${edit?`<div class="config-form-grid" style="margin-top:12px"><label>Novo produto<input id="cfgProdutoClienteNome" maxlength="80" placeholder="Ex.: Comerciantes"></label></div><div class="config-inline-actions"><button id="cfgAdicionarProdutoCliente" class="primary-btn" type="button" onclick="IntegroConfiguracoesUnificadas.addProdutoCliente()">Adicionar produto</button></div>`:""}
    </section>`;
  }

  const RULES = Object.freeze([
    ["vendaExigeCaixaAberto", "Venda exige caixa aberto", "Impede operação comercial sem caixa operacional ativo."],
    ["vendaExigeCadastroCompleto", "Venda exige cadastro completo", "Evita formalizar venda com dados essenciais ausentes."],
    ["vendaExigeClienteSemVendaAtiva", "Bloquear nova venda com venda ativa", "Mantém a trava de saldo/venda ativa."],
    ["leadPermiteCriacao", "Permitir criação de leads", "Mantém a captação habilitada para perfis autorizados."],
    ["leadExigeAutorizacaoComHistorico", "Transferência de lead com histórico", "Preserva autorização e rastreabilidade das mudanças."]
  ]);

  function regrasHtml(config) {
    const edit = canEdit();
    const rules = config.regrasOperacionais || {};
    return `<div class="config-block">
      <div class="config-block-head"><div><h3>Regras operacionais</h3><p>Travas que protegem vendas, caixa e captação. Alterações ficam vinculadas à configuração da empresa.</p></div></div>
      <div class="account-action-list">
        ${RULES.map(([key, label, help]) => `<label style="display:flex;justify-content:space-between;gap:18px;align-items:center"><span><strong>${esc(label)}</strong><small style="display:block">${esc(help)}</small></span><input data-cfg-rule="${esc(key)}" type="checkbox" ${rules[key] !== false ? "checked" : ""} ${edit ? "" : "disabled"}></label>`).join("")}
      </div>
      <div class="config-form-grid" style="margin-top:16px">
        <label>Atraso amarelo (dias)<input id="cfgAtrasoAmarelo" type="number" min="1" max="3650" value="${Number(config.clientes?.atraso?.amareloDias || 5)}" ${edit ? "" : "disabled"}></label>
        <label>Atraso laranja (dias)<input id="cfgAtrasoLaranja" type="number" min="1" max="3650" value="${Number(config.clientes?.atraso?.laranjaDias || 10)}" ${edit ? "" : "disabled"}></label>
        <label>Atraso vermelho (dias)<input id="cfgAtrasoVermelho" type="number" min="1" max="3650" value="${Number(config.clientes?.atraso?.vermelhoDias || 15)}" ${edit ? "" : "disabled"}></label>
        <label>Inadimplente a partir de (dias)<input id="cfgInadimplenteDias" type="number" min="1" max="3650" value="${Number(config.clientes?.atraso?.inadimplenteDias || 5)}" ${edit ? "" : "disabled"}></label>
      </div>
      ${edit ? '<div class="config-inline-actions"><button id="cfgSalvarRegras" class="primary-btn" type="button" onclick="IntegroConfiguracoesUnificadas.saveRegras()"><span class="material-symbols-rounded">save</span>Salvar regras</button></div>' : ""}
    </div>`;
  }

  // Editor de rascunhos, explicitamente separado da ativação das travas.
  // Os limites só se tornam efetivos após validação das rotas financeiras.
  function centsApproval(value) {
    const raw=String(value||"").trim();
    if (!/^\d+(?:[,.]\d{1,2})?$/.test(raw)) throw Error("Informe o limite em reais, com até dois decimais.");
    const [whole,decimal=""]=raw.replace(",",".").split(".");
    const cents=Number(whole)*100+Number(decimal.padEnd(2,"0"));
    if(!Number.isSafeInteger(cents)||cents<0||cents>100000000000) throw Error("Limite inválido.");
    return cents;
  }
  async function approvalDraft(host,scope) {
    const box=host.querySelector?.("[data-approval-draft]");
    if(!box||!canEdit()||!service()?.rascunhoAprovacoes)return;
    let data, rows=[],saving=false,dirty=false;
    const live=()=>box.isConnected&&scope===context()&&(state.active==="regras"||host.id==="configOperacionalBox");
    const options=(items,selected)=>items.map(item=>`<option value="${esc(item.id)}" ${item.id===selected?"selected":""}>${esc(item.nome)}${item.ativo?"":" (inativo)"}</option>`).join("");
    const typeOptions=[{id:"VENDA",nome:"Venda"},{id:"GASTO",nome:"Gasto"},{id:"QUITACAO",nome:"Quitação"}].map(x=>({...x,ativo:true}));
    const scopeOptions=[{id:"EMPRESA",nome:"Empresa inteira"},{id:"EQUIPE",nome:"Equipe"},{id:"USUARIO",nome:"Membro específico"}].map(x=>({...x,ativo:true}));
    function rowHtml(rule,index){
      const list=rule.escopo==="EQUIPE"?data.equipes:rule.escopo==="USUARIO"?data.membros:[];
      return `<div class="config-block" data-approval-index="${index}" style="margin:10px 0">
        <div class="config-form-grid">
          <label>Operação<select data-approval-field="tipo">${options(typeOptions,rule.tipo)}</select></label>
          <label>Aplicar a<select data-approval-field="escopo">${options(scopeOptions,rule.escopo)}</select></label>
          ${rule.escopo==="EMPRESA"?"":`<label>Equipe ou membro<select data-approval-field="alvoId"><option value="">Selecione</option>${options(list,rule.alvoId)}</select></label>`}
          <label>Limite por operação (R$)<input data-approval-field="limite" inputmode="decimal" value="${esc(rule.limiteTexto)}" placeholder="0,00"></label>
        </div><div class="config-inline-actions"><label><input data-approval-field="ativo" type="checkbox" ${rule.ativo?"checked":""}> Regra preparada</label>
          <button type="button" class="ghost-btn" data-approval-remove="${index}">Remover regra</button></div>
      </div>`;
    }
    function render(){
      if(!live())return;
      box.innerHTML=`<div class="config-block-head"><div><h3>Limites por operação</h3><p>Vendas, gastos e quitações. Vale a regra mais restritiva.</p></div><span class="unified-badge ${data.ativa?"ok":"aviso"}">${data.ativa?"Ativas":"Inativas"}</span></div>
        <div class="config-note"><span class="material-symbols-rounded">shield</span><div><strong>${data.ativa?"Travas ativas na revisão "+esc(data.revisaoAtiva):"As travas ainda não estão ativadas."}</strong><p>Valor zero exige aprovação para qualquer valor. Salvar o rascunho não muda a política ativa. Ao aprovar, o servidor executa a proposta original se continuar válida.</p></div></div>
        <div data-approval-rows>${rows.map(rowHtml).join("")||"<p>Nenhuma regra preparada.</p>"}</div>
        <p data-approval-status role="status"></p>
        <div class="config-inline-actions"><button type="button" class="ghost-btn" data-approval-add ${rows.length>=100?"disabled":""}>Adicionar regra</button><button type="button" class="primary-btn" data-approval-save ${saving?"disabled":""}>Salvar rascunho</button>${service()?.alterarSituacaoAprovacoes?`<button type="button" class="primary-btn" data-approval-toggle="ATIVAR" ${saving||dirty||!data.revisaoRascunho||data.ativa&&data.revisaoAtiva===data.revisaoRascunho?"disabled":""}>Ativar regras salvas</button>${data.ativa?`<button type="button" class="ghost-btn" data-approval-toggle="DESATIVAR" ${saving?"disabled":""}>Desativar travas</button>`:""}`:""}</div>`;
    }
    box.oninput=event=>{
      const field=event.target?.dataset?.approvalField,index=Number(event.target.closest?.("[data-approval-index]")?.dataset.approvalIndex);if(!field||!rows[index])return;
      dirty=true;const activate=box.querySelector?.("[data-approval-toggle=ATIVAR]");if(activate)activate.disabled=true;
      rows[index][field==="limite"?"limiteTexto":field]=field==="ativo"?event.target.checked:event.target.value;
      if(field==="escopo"){rows[index].alvoId="";render();}
    };
    box.onclick=async event=>{
      const button=event.target.closest?.("button");if(!button||saving||!live())return;
      if(button.hasAttribute("data-approval-add")){
        if(rows.length>=100)return;
        dirty=true;rows.push({id:global.crypto.randomUUID(),tipo:"VENDA",escopo:"EMPRESA",alvoId:"",ativo:true,limiteTexto:""});render();return;
      }
      if(button.hasAttribute("data-approval-remove")){dirty=true;rows.splice(Number(button.dataset.approvalRemove),1);render();return;}
      if(button.dataset.approvalToggle){
        const action=button.dataset.approvalToggle;
        if(action==="ATIVAR"&&(dirty||!data.revisaoRascunho))return;
        const reason=String(global.prompt?.(action==="ATIVAR"?"Ativar as regras salvas para esta empresa? Informe o motivo.":"Desativar as travas para novas operações? Pedidos pendentes continuam exigindo decisão. Informe o motivo.")||"").trim();
        if(reason.length<3)return;
        saving=true;render();
        try{
          const result=await service().alterarSituacaoAprovacoes(tenant(),action,reason,data.revisaoRascunho,data.revisaoSituacao||0);
          if(!live())return;Object.assign(data,result);saving=false;render();
          box.querySelector("[data-approval-status]").textContent=data.ativa?"Regras ativadas.":"Travas desativadas para novas operações.";
        }catch(error){if(live()){saving=false;render();box.querySelector("[data-approval-status]").textContent=error.message||"Não foi possível mudar a situação.";}}
        finally{saving=false;}return;
      }
      if(!button.hasAttribute("data-approval-save"))return;
      let payload;
      try{
        payload={versao:1,regras:rows.map(({id,tipo,escopo,alvoId,ativo,limiteTexto})=>({id,tipo,escopo,alvoId:escopo==="EMPRESA"?"":alvoId,ativo,limiteOperacaoCentavos:centsApproval(limiteTexto)}))};
        if(payload.regras.some(rule=>rule.escopo!=="EMPRESA"&&!rule.alvoId))throw Error("Selecione a equipe ou o membro da regra.");
      }catch(error){box.querySelector("[data-approval-status]").textContent=error.message;return;}
      saving=true;render();
      try{
        const result=await service().rascunhoAprovacoes(tenant(),payload,data.revisaoRascunho);if(!live())return;
        Object.assign(data,result);dirty=false;saving=false;render();
        box.querySelector("[data-approval-status]").textContent="Rascunho salvo. A situação das travas não mudou.";
      }catch(error){if(live())box.querySelector("[data-approval-status]").textContent=error.message||"Não foi possível salvar.";}
      finally{saving=false;if(live())box.querySelector("[data-approval-save]").disabled=false;}
    };
    try{
      data=await service().rascunhoAprovacoes(tenant());if(!live())return;
      rows=(data.rascunho?.regras||[]).map(r=>({...r,limiteTexto:(r.limiteOperacaoCentavos/100).toFixed(2).replace(".",",")}));
      render();
    }catch(error){if(live())box.textContent="Não foi possível consultar os limites de aprovação. "+String(error.message||"");}
  }

  async function renderPage(page) {
    const selected = setVisiblePage(page);
    const scope = context();
    if (selected === "usuariosPermissoes") return true;
    if (selected === "catalogos") {
      global.renderCategoriasMovimentacaoMasterLocal?.();
      return true;
    }
    const host = document.getElementById(pageIds[selected]);
    if (!host) return false;
    host.innerHTML = loadingHtml();
    try {
      const config = await load(false);
      if (!config || scope !== context()) return false;
      if (selected !== state.active) return true;
      host.innerHTML = selected === "regras" ? regrasHtml(config) : empresaHtml(config);
      if(selected === "regras" && canEdit()){
        host.insertAdjacentHTML?.("beforeend",'<section class="config-block" data-approval-draft aria-label="Rascunho de limites">Consultando limites…</section>');
        void approvalDraft(host,scope);
      }
      state.formScope = scope;
      return true;
    } catch (error) {
      if (scope !== context()) return false;
      console.error("[ÍNTEGRO Configurações]", error);
      host.innerHTML = errorHtml(error);
      return false;
    }
  }

  async function open(page = "empresa") {
    const selected = normalizePage(page);
    setVisiblePage(selected);
    return renderPage(selected);
  }

  async function reload() {
    state.config = null;
    return renderPage(state.active);
  }

  async function save(next, buttonId, scope) {
    if (!canEdit() || scope !== context() || state.formScope !== scope || state.saving?.scope === scope) return false;
    const tenantId = tenant();
    if (!tenantId || !service()?.salvar) return false;
    const button = document.getElementById(buttonId);
    const operation = { scope };
    state.saving = operation;
    if (button) button.disabled = true;
    try {
      const config = await service().salvar(tenantId, next, user());
      if (scope !== context()) return true;
      state.config = config;
      document.dispatchEvent(new CustomEvent("integro-configuracoes-atualizadas", { detail: { tenantId, config: state.config } }));
      notify("Configurações atualizadas.", "ok");
      await renderPage(state.active);
      return true;
    } catch (error) {
      if (scope !== context()) return false;
      console.error("[ÍNTEGRO Configurações]", error);
      notify(error.message || "Não foi possível salvar as configurações.", "err");
      return false;
    } finally {
      if (state.saving === operation) state.saving = false;
      if (button?.isConnected) button.disabled = false;
    }
  }

  async function addProdutoCliente() {
    const scope=context();
    if(!canEdit()||state.formScope!==scope||state.saving?.scope===scope)return false;
    const nome=String(document.getElementById("cfgProdutoClienteNome")?.value||"").trim();
    if(!nome)return notify("Informe o nome do produto.","err");
    const botao=document.getElementById("cfgAdicionarProdutoCliente"),op={scope};
    state.saving=op;if(botao)botao.disabled=true;
    try{
      const config=await service().adicionarProdutoCliente(tenant(),nome,user());
      if(scope!==context())return false;
      state.config=config;
      document.dispatchEvent(new CustomEvent("integro-configuracoes-atualizadas",{detail:{tenantId:tenant(),config}}));
      notify("Produto cadastrado.","ok");
      await renderPage(state.active);return true;
    }catch(error){if(scope===context())notify(error.message||"Não foi possível cadastrar o produto.","err");return false;}
    finally{if(state.saving===op)state.saving=false;if(botao?.isConnected)botao.disabled=false;}
  }

  async function saveEmpresa() {
    if (!canEdit()) return false;
    const scope = context();
    const config = await load();
    if (!config || scope !== context() || state.formScope !== scope) return false;
    const next = clone(config);
    next.operacao = {
      ...(next.operacao || {}),
      horarioInicio: document.getElementById("cfgHorarioInicio")?.value || next.operacao?.horarioInicio || "08:00",
      horarioFim: document.getElementById("cfgHorarioFim")?.value || next.operacao?.horarioFim || "20:00",
      diasTrabalho: [...document.querySelectorAll("[data-cfg-workday]:checked")].map(input => Number(input.value))
    };
    return save(next, "cfgSalvarEmpresa", scope);
  }

  async function saveRegras() {
    if (!canEdit()) return false;
    const scope = context();
    const config = await load();
    if (!config || scope !== context() || state.formScope !== scope) return false;
    const next = clone(config);
    next.regrasOperacionais = { ...(next.regrasOperacionais || {}) };
    document.querySelectorAll("[data-cfg-rule]").forEach(input => {
      next.regrasOperacionais[input.dataset.cfgRule] = input.checked === true;
    });
    next.clientes = { ...(next.clientes || {}), atraso: { ...(next.clientes?.atraso || {}) } };
    next.clientes.atraso.amareloDias = Number(document.getElementById("cfgAtrasoAmarelo")?.value || 0);
    next.clientes.atraso.laranjaDias = Number(document.getElementById("cfgAtrasoLaranja")?.value || 0);
    next.clientes.atraso.vermelhoDias = Number(document.getElementById("cfgAtrasoVermelho")?.value || 0);
    next.clientes.atraso.inadimplenteDias = Number(document.getElementById("cfgInadimplenteDias")?.value || 0);
    return save(next, "cfgSalvarRegras", scope);
  }

  async function renderConfiguracoesMasterLocal() {
    return open(state.active || "empresa");
  }

  global.abrirAbaConfiguracoes = page => setVisiblePage(page);
  global.abrirPaginaConfiguracaoIntegro = page => open(page);
  global.renderConfiguracoesMasterLocal = renderConfiguracoesMasterLocal;
  global.IntegroConfiguracoesUnificadas = Object.freeze({
    open, load, reload, saveEmpresa, saveRegras, addProdutoCliente, renderConfiguracoesMasterLocal,
    mountOperationalApprovals(host){return approvalDraft(host,context());},
    get active() { return state.active; }
  });

  document.addEventListener("integro-tela-alterada", event => {
    if (event.detail?.tela === "configuracoes") setTimeout(() => global.renderConfiguracoesMasterLocal?.(), 0);
  });
})(window);
