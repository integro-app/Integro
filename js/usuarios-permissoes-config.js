(function (global) {
  "use strict";

  let abaAtual = "usuarios";
  let montado = false;
  const origens = new Map();

  function guardarOrigem(id) {
    const secao = document.getElementById(id);
    const card = secao?.querySelector(":scope > .section-card");
    if (secao && card && !origens.has(id)) origens.set(id, { secao, card });
    return card || origens.get(id)?.card || null;
  }

  function devolverCards() {
    origens.forEach(({ secao, card }) => {
      if (card && card.parentElement !== secao) secao.appendChild(card);
    });
    const permissoesBox = document.getElementById("configPermissoesBox");
    const configuracoes = document.getElementById("configuracoes")?.querySelector(".section-card");
    if (permissoesBox && configuracoes && permissoesBox.parentElement !== configuracoes) configuracoes.appendChild(permissoesBox);
  }

  function podeAdministrar() {
    const usuario = global.State?.getUsuario?.() || {};
    const tenant = String(global.State?.getTenantId?.() || "");
    return !!tenant && usuario.tipoUsuario === "master_local" &&
      String(usuario.clientePlataformaId || "") === tenant &&
      usuario.acessoLiberado !== false && usuario.excluido !== true &&
      !["INATIVO","BLOQUEADO","SUSPENSO"].includes(String(usuario.status || "").toUpperCase());
  }

  function host() {
    return document.getElementById("configUsuariosPermissoesBox");
  }

  function montar() {
    const destino = host();
    if (!destino) return false;
    ["usuarios", "equipes", "cargos"].forEach(guardarOrigem);
    destino.innerHTML = `
      <div class="usuarios-permissoes-shell">
        <div class="usuarios-permissoes-head">
          <div><h2>Usuários e permissões</h2></div>
        </div>
        <div class="usuarios-permissoes-tabs" role="tablist">
          <button type="button" data-up-tab="usuarios" onclick="IntegroUsuariosPermissoes.abrir('usuarios')"><span class="material-symbols-rounded">group</span>Usuários</button>
          <button type="button" data-up-tab="equipes" onclick="IntegroUsuariosPermissoes.abrir('equipes')"><span class="material-symbols-rounded">hub</span>Equipes</button>
          <button type="button" data-up-tab="cargos" onclick="IntegroUsuariosPermissoes.abrir('cargos')"><span class="material-symbols-rounded">admin_panel_settings</span>Cargos e permissões</button>
        </div>
        <div id="usuariosPermissoesConteudo" class="usuarios-permissoes-conteudo"></div>
      </div>`;
    montado = true;
    return true;
  }

  function abrir(aba = "usuarios") {
    if (!podeAdministrar()) return false;
    abaAtual = ["usuarios", "equipes", "cargos"].includes(aba) ? aba : "usuarios";
    global.abrirModuloNavegacaoIntegro?.("configuracoes", document.querySelector('#integroSidebarMenu [data-modulo="configuracoes"]'));
    global.abrirAbaConfiguracoes?.("usuariosPermissoes");
    if (!montado || !host()?.querySelector(".usuarios-permissoes-shell")) montar();

    const conteudo = document.getElementById("usuariosPermissoesConteudo");
    const card = guardarOrigem(abaAtual);
    if (!conteudo || !card) return false;
    devolverCards();
    conteudo.appendChild(card);
    document.querySelectorAll("[data-up-tab]").forEach(botao => { const ativo = botao.dataset.upTab === abaAtual; botao.classList.toggle("active", ativo); botao.setAttribute("role", "tab"); botao.setAttribute("aria-selected", String(ativo)); });

    if (abaAtual === "usuarios") global.renderUsuarios?.();
    if (abaAtual === "equipes") global.renderEquipes?.();
    if (abaAtual === "cargos") {
      global.renderCargos?.();

      const permissoesBox = document.getElementById("configPermissoesBox");
      if (permissoesBox) permissoesBox.style.display = "none";
    }
    document.querySelectorAll(".config-module-tab").forEach(botao => botao.classList.remove("active"));
    document.getElementById("tabConfigUsuariosPermissoes")?.classList.add("active");
    return true;
  }


  const MATRIZ_USUARIO = [
    { id:"dashboard", nome:"Dashboard", acoes:["ver","visao_geral","comercial","carteira","equipe","operacao"] },
    { id:"chat_interno", nome:"Chat interno", acoes:["ver"] },
    { id:"operacao", nome:"Operação", acoes:["ver","cobrancas","vendas","registrar_pagamento","registrar_nao_pagamento","criar_venda"] },
    { id:"indicacoes", nome:"Captação e indicações", acoes:["ver","ver_proprio","criar","atribuir","atender","relatorios"] },
    { id:"equipe", nome:"Supervisão da equipe", acoes:["ver","clientes","leads","caixas","solicitacoes","configurar_metas"] },
    { id:"clientes", nome:"Clientes", acoes:["ver","criar","editar","excluir","direcionar","atender"] },
    { id:"caixas", nome:"Caixas", acoes:["ver","abrir","fechar","reabrir"] },
    { id:"solicitacoes", nome:"Solicitações", acoes:["ver","criar","aprovar","recusar"] },
    { id:"controleFinanceiro", nome:"Controle Financeiro", acoes:["ver","editar","solicitar_criacao","baixar","anexar","configurar","aprovar","exportar","estornar"] },
    { id:"financeiro", nome:"Financeiro", acoes:["ver","reconciliar","regularizar","estornar"] },
    { id:"relatorios", nome:"Relatórios", acoes:["ver","exportar"] },
    { id:"indicadores", nome:"Indicadores", acoes:["ver"] },
    { id:"logs", nome:"Auditoria", acoes:["ver"] },
    { id:"configuracoes", nome:"Configurações", acoes:["ver","editar","permissoes"] },
    { id:"minha_conta", nome:"Minha conta", acoes:["ver","editar"] }
  ];

  function escape(valor) { return String(valor ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]); }
  function permissaoUsuarioAtual(usuario) { return usuario?.usarPermissoesPersonalizadas === true ? usuario.permissoesUsuario || {} : usuario?.permissoes || usuario?.permissoesCargo || {}; }
  function acaoConfiguravel(modulo, acao, usuario) {
    return modulo === "controleFinanceiro" || (modulo === "equipe" && acao === "configurar_metas" && usuario?.tipoUsuario === "gerente");
  }

  function renderMatrizUsuario(permissoes, usuario) {
    return '<p class="up-permission-note">As caixas editáveis alteram permissões verificadas pelo sistema. As demais ações seguem o perfil e o escopo operacional; não são concessões independentes.</p><div class="up-user-permission-grid">'+MATRIZ_USUARIO.map(modulo => `<section><div class="up-user-permission-head"><strong>${escape(modulo.nome)}</strong></div><div class="up-user-permission-actions">${modulo.acoes.map(acao => {
      const editavel = acaoConfiguravel(modulo.id, acao, usuario);
      return `<label><input type="checkbox" data-up-user-module="${modulo.id}" data-up-user-action="${acao}" ${!editavel ? "disabled" : ""} ${permissoes?.[modulo.id]?.[acao] === true ? "checked" : ""}><span>${escape(modulo.id==="controleFinanceiro"&&acao==="editar"?"Criar direto / alterar":modulo.id==="controleFinanceiro"&&acao==="solicitar_criacao"?"Solicitar criação":acao==="ver"?"Consultar":acao.replace(/_/g," "))}${!editavel ? "<small>Conforme perfil</small>" : ""}</span></label>`;
    }).join("")}</div></section>`).join("")+'</div>';
  }

  function usuarioNoTenant(id) {
    const tenantId = String(global.State?.getTenantId?.() || "");
    if (!tenantId) return null;
    const usuario = global.State?.encontrarUsuarioPorId?.(id);
    return usuario && String(usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId || "") === tenantId
      ? usuario : null;
  }

  async function abrirPermissoesUsuario(id) {
    const usuario = usuarioNoTenant(id);
    if (!podeAdministrar() || !usuario || usuario.tipoUsuario === "master_local") return global.UIHelpers?.alerta?.("Usuário não encontrado nesta empresa.");
    const herdando = usuario.usarPermissoesPersonalizadas !== true;
    global.abrirDrawer?.("Permissões do usuário", usuario.nome || usuario.email || "", `<div class="usuario-form-intro"><span class="material-symbols-rounded">shield_person</span><div><strong>${escape(usuario.nome || usuario.email || "Usuário")}</strong><p>Por padrão, o usuário herda as permissões do cargo. Ative a personalização somente para exceções.</p></div></div><label class="config-switch"><input id="upPersonalizarUsuario" type="checkbox" ${herdando ? "" : "checked"} onchange="document.getElementById('upMatrizUsuario').hidden=!this.checked"><span><strong>Usar permissões personalizadas</strong><small>Quando desligado, prevalece a matriz do cargo.</small></span></label><div id="upMatrizUsuario" ${herdando ? "hidden" : ""}>${renderMatrizUsuario(permissaoUsuarioAtual(usuario), usuario)}</div><div class="drawer-actions"><button class="ghost-btn" type="button" onclick="fecharDrawer()">Cancelar</button><button class="primary-btn" type="button" data-up-save-id="${escape(id)}" onclick="IntegroUsuariosPermissoes.salvarPermissoesUsuario(this.dataset.upSaveId)">Salvar permissões</button></div>`);
  }

  function coletarMatrizUsuario(usuario) {
    const matriz = JSON.parse(JSON.stringify(permissaoUsuarioAtual(usuario)));
    document.querySelectorAll("[data-up-user-module][data-up-user-action]").forEach(input => {
      const modulo = input.dataset.upUserModule, acao = input.dataset.upUserAction;
      if (!acaoConfiguravel(modulo, acao, usuario) || input.disabled) return;
      if (!matriz[modulo]) matriz[modulo] = {};
      matriz[modulo][acao] = input.checked === true;
    });
    return matriz;
  }

  async function salvarPermissoesUsuario(id) {
    try {
      const usuario = usuarioNoTenant(id);
      if (!podeAdministrar() || !usuario || usuario.tipoUsuario === "master_local")
        throw new Error("Usuário fora do escopo da empresa selecionada.");
      const personalizar = document.getElementById("upPersonalizarUsuario")?.checked === true;
      const ref = (global.db || global.firebase?.firestore?.()).collection(global.CONFIG?.COLECOES?.USUARIOS || "usuarios").doc(id);
      const dados = personalizar ? { usarPermissoesPersonalizadas:true, permissoesUsuario:coletarMatrizUsuario(usuario), permissoesUsuarioAtualizadasEm:global.firebase.firestore.FieldValue.serverTimestamp() } : { usarPermissoesPersonalizadas:false, permissoesUsuario:global.firebase.firestore.FieldValue.delete(), permissoesUsuarioAtualizadasEm:global.firebase.firestore.FieldValue.serverTimestamp() };
      await ref.update(dados);
      global.fecharDrawer?.();
      await global.carregarTudoMasterLocal?.();
      global.UIHelpers?.alerta?.("Permissões do usuário atualizadas.");
      document.dispatchEvent(new CustomEvent("integro-permissoes-atualizadas", { detail:{ usuario:global.State?.getUsuario?.() } }));
    } catch (erro) { console.error(erro); global.UIHelpers?.alerta?.(erro.message || "Não foi possível salvar as permissões."); }
  }

  function marcarModuloUsuario(modulo, valor) { document.querySelectorAll(`[data-up-user-module="${CSS.escape(modulo)}"]`).forEach(input => { if(!input.disabled && input.dataset.upUserAction!=="configurar_metas") input.checked = valor; }); }

  function instalar() {
    if (!document.getElementById("configUsuariosPermissoesBox")) return false;
    montar();
    return true;
  }

  document.addEventListener("DOMContentLoaded", instalar);
  document.addEventListener("usuario-validado", () => setTimeout(instalar, 0));

  global.IntegroUsuariosPermissoes = Object.freeze({ abrir, montar, instalar, devolverCards, abrirPermissoesUsuario, salvarPermissoesUsuario, marcarModuloUsuario, get abaAtual() { return abaAtual; } });
})(window);
