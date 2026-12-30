(function (global) {
  "use strict";
  if (global.__INTEGRO_UNIFIED_NAVIGATION_INSTALLED__ && global.IntegroNavegacaoUnificada) return;
  global.__INTEGRO_UNIFIED_NAVIGATION_INSTALLED__ = true;

  /*
   * v26 - duas superfícies financeiras independentes dentro do ÍNTEGRO:
   * - Financeiro: Controle Financeiro Empresarial (contas, agenda, fornecedores e recursos da empresa).
   * - Movimentações/Aprovações: Financeiro Operacional ligado exclusivamente a caixas/ledger.
   */
  const CATALOGO = Object.freeze([
    { id: "operacao", rotulo: "Operação", icone: "business_center", permissoes: ["operacao.ver", "cobrancas.ver", "vendas.ver"], abrir: "operacao" },
    { id: "dashboard", rotulo: "Dashboard", icone: "dashboard", permissao: "dashboard.ver", abrir: "tela" },
    { id: "chatInterno", rotulo: "Chat", icone: "forum", permissao: "chat_interno.ver", abrir: "chat" },
    { id: "clientes", rotulo: "Clientes", icone: "groups", permissao: "clientes.ver", abrir: "clientes" },
    { id: "conciliacao", rotulo: "Conciliação", icone: "rule", permissao: "logs.ver", abrir: "tela" },
    { id: "movimentacoes", rotulo: "Movimentações", icone: "sync_alt", permissoes: ["financeiro.movimentacoes", "solicitacoes.criar", "caixa.ver_proprio"], abrir: "tela" },
    { id: "financeiro", rotulo: "Controle Financeiro", icone: "payments", permissao: "controleFinanceiro.ver", abrir: "tela" },
    { id: "auditoria", rotulo: "Auditoria", icone: "manage_search", permissao: "logs.ver", abrir: "tela" },
    { id: "notificacoes", rotulo: "Notificações", icone: "notifications", sempre: true, abrir: "notificacoes" },
    { id: "configuracoes", rotulo: "Configurações", icone: "settings", permissao: "configuracoes.ver", abrir: "configuracoes" },
    { id: "minhaConta", rotulo: "Minha conta", icone: "account_circle", permissao: "minha_conta.ver", abrir: "tela" },
    { id: "sair", rotulo: "Sair", icone: "logout", sempre: true, abrir: "sair" }
  ]);

  const SUBMODULOS = Object.freeze([
    { id: "aprovacoesFinanceiro", pai: "operacao", rotulo: "Aprovações", icone: "task_alt", permissao: "financeiro.aprovar", abrir: "financeiro-aprovacoes" },
    { id: "captacao", pai: "operacao", rotulo: "Leads e captação", icone: "campaign", permissoes: ["indicacoes.ver_proprio", "indicacoes.ver"], abrir: "tela" },
    { id: "supervisao", pai: "operacao", rotulo: "Gestão de equipes", icone: "supervisor_account", permissao: "equipe.ver", abrir: "tela" },
    { id: "caixas", pai: "operacao", rotulo: "Caixas", icone: "account_balance_wallet", permissao: "caixas.ver", abrir: "tela" },
    { id: "relatorios", pai: "financeiro", rotulo: "Relatórios", icone: "monitoring", permissoes: ["controleFinanceiro.ver", "relatorios.ver"], abrir: "financeiro-empresarial-relatorios" }
  ]);

  const MODULO_PAI = Object.freeze({
    vendas: "operacao", cobrancas: "operacao", operacao: "operacao",
    aprovacoesFinanceiro: "operacao", solicitacoes: "operacao", captacao: "operacao",
    supervisao: "operacao", equipes: "operacao", caixas: "operacao",
    relatorios: "financeiro", financeiro: "financeiro", financeiroOperacional: "movimentacoes",
    cargos: "configuracoes",
    notificacoes: "notificacoes", minhaConta: "minhaConta",
    chat: "chatInterno", chatInterno: "chatInterno",
    indicacoes: "clientes", adicionarCliente: "clientes", recuperacaoCredito: "clientes"
  });

  const ORDEM_VENDEDOR = Object.freeze(["chatInterno","dashboard","operacao","movimentacoes","minhaConta","sair"]);
  const ORDEM_MASTER_LOCAL = Object.freeze(["chatInterno","dashboard","operacao","clientes","movimentacoes","financeiro","auditoria","configuracoes","sair"]);
  let usuarioAtual = null;
  let navegacaoAtual = 0;

  function contextoNavegacao() {
    const usuario = typeof global.State?.getUsuario === "function" ? global.State.getUsuario() : usuarioAtual;
    return JSON.stringify([
      usuario?.authUid || usuario?.uid || usuario?.usuarioId || usuario?.id || "",
      global.State?.getTenantId?.() || usuario?.clientePlataformaId || usuario?.tenantId || usuario?.empresaId || ""
    ]);
  }

  function adiarNavegacao(callback) {
    const geracao = navegacaoAtual, contexto = contextoNavegacao();
    global.setTimeout?.(() => {
      if (geracao === navegacaoAtual && contexto === contextoNavegacao()) callback();
    }, 0);
  }

  function perfil(usuario) {
    return global.IntegroAcesso?.acessoUsuario?.(usuario || {})?.perfil || "";
  }

  function moduloPai(id) {
    const atual=usuarioAtual || global.State?.getUsuario?.();
    if(id==="financeiro"&&["cadastros","fornecedores"].includes(global.IntegroControleFinanceiroUI?.state?.tab)&&permitido(atual,itemPorId("configuracoes"))&&permitido(atual,itemPorId("financeiro")))return "configuracoes";
    if (perfil(usuarioAtual || global.State?.getUsuario?.()) === "captador" && id === "captacao") return "captacao";
    if (perfil(usuarioAtual || global.State?.getUsuario?.()) === "vendedor" && ["clientes","adicionarCliente","indicacoes","captacao"].includes(id)) return "operacao";
    if (perfil(usuarioAtual || global.State?.getUsuario?.()) === "master_local") {
      if (id === "minhaConta") return "configuracoes";
      if (id === "captacao") return "clientes";
      if (id === "financeiroOperacional") {
        const tab = global.IntegroFinanceiroUnificado?.state?.activeTab;
        if (tab === "aprovacoes") return "operacao";
        if (tab === "auditoria") return "auditoria";
      }
    }
    return MODULO_PAI[id] || id;
  }

  function temPermissoesExplicitas(usuario) {
    const origem = usuario?.permissoesUsuario || usuario?.permissoes || usuario?.permissoesCargo;
    return Boolean(origem && typeof origem === "object" && Object.keys(origem).length);
  }

  function pode(usuario, permissao) {
    if (!permissao) return false;
    return global.IntegroAcesso?.pode?.(usuario || {}, permissao, {}) === true;
  }

  function permissoesControleFinanceiro(usuario) {
    return usuario?.permissoes?.controleFinanceiro || usuario?.permissoesUsuario?.controleFinanceiro || usuario?.permissoesCargo?.controleFinanceiro || {};
  }

  function permitido(usuario, item) {
    if (!item) return false;
    if (item.sempre) return true;
    if (item.id === "conciliacao") return false; // Conciliação técnica não é um módulo do produto.
    const perfilAtual = perfil(usuario);
    if (perfilAtual === "vendedor" && item.id === "caixas") return false;
    if (perfilAtual === "vendedor" && item.id === "operacao")
      return ["operacao.ver","operacao.cobrancas","operacao.vendas","cobrancas.ver","vendas.ver","clientes.ver"].some(chave=>pode(usuario,chave));
    if (item.id === "movimentacoes") {
      if (perfilAtual === "vendedor") {
        return ["financeiro.movimentacoes", "solicitacoes.criar", "caixa.ver_proprio", "caixas.ver"]
          .some(chave => pode(usuario, chave));
      }
      if (perfilAtual === "master_local") return true;
      if (!["gerente", "financeiro", "administrativo", "supervisor", "auditor"].includes(perfilAtual)) return false;
      return ["financeiro.ver", "caixas.ver", "relatorios.ver", "logs.ver"].some(chave => pode(usuario, chave));
    }
    if (item.id === "financeiro" || item.id === "relatorios") {
      if (perfilAtual === "master_local") return true;
      const permission = permissoesControleFinanceiro(usuario);
      return (usuario?.usarPermissoesPersonalizadas===true?usuario.permissoesUsuario:usuario?.permissoes)?.controleFinanceiro?.ver === true;
    }
    if (perfilAtual === "master_local") return true;
    const lista = item.permissoes || [item.permissao];
    return lista.filter(Boolean).some(chave => pode(usuario, chave));
  }

  function itemHtml(item) {
    const badge = item.id === "chatInterno"
      ? '<span id="badgeChatInterno" class="integro-chat-menu-badge" data-chat-unread-count hidden>0</span>'
      : "";
    return `<button class="menu-item" type="button" data-modulo="${item.id}" data-menu-unificado="true" aria-label="${item.rotulo}">
      <span class="menu-icon material-symbols-rounded">${item.icone}</span>
      <span class="menu-label">${item.rotulo}</span>${badge}
    </button>`;
  }

  function garantirHost() {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return null;
    let host = document.getElementById("integroSidebarMenu");
    if (!host) {
      host = document.createElement("nav");
      host.id = "integroSidebarMenu";
      host.className = "integro-sidebar-menu-unificado";
      host.setAttribute("aria-label", "Navegação principal");
      sidebar.appendChild(host);
    }
    return host;
  }

  function itemPorId(id) {
    return CATALOGO.find(item => item.id === id) || SUBMODULOS.find(item => item.id === id) || null;
  }

  function abrirFinanceiroOperacional(tab, elemento, moduloAtivo = "movimentacoes") {
    navegacaoAtual++;
    let selecionarAba = false;
    if (typeof global.__abrirFinanceiroUnificado === "function") {
      if (global.__abrirFinanceiroUnificado(tab) === false) return false;
    } else {
      const resultado = global.abrirModuloNavegacaoIntegro?.("financeiroOperacional", elemento) ?? global.trocarTela?.("financeiroOperacional", elemento);
      if (resultado === false) return false;
      selecionarAba = true;
    }
    adiarNavegacao(() => {
      if (selecionarAba) global.IntegroFinanceiroUnificado?.openTab?.(tab);
      ativarItem(moduloAtivo);
    });
    return true;
  }

  function abrirFinanceiroEmpresarial(elemento, tab = "dashboard") {
    if (!permitido(usuarioAtual || global.State?.getUsuario?.(), itemPorId("financeiro"))) return false;
    navegacaoAtual++;
    const modoAnterior = global.__integroFinanceiroModo;
    global.__integroFinanceiroModo = "empresarial";
    let resultado;
    if (typeof global.IntegroControleFinanceiroUI?.openEnterprise === "function") {
      resultado = global.IntegroControleFinanceiroUI.openEnterprise(tab);
    } else {
      resultado = global.abrirModuloNavegacaoIntegro?.("financeiro", elemento) ?? global.trocarTela?.("financeiro", elemento);
      if (resultado !== false) adiarNavegacao(() => global.IntegroControleFinanceiroUI?.load?.(true));
    }
    if (resultado === false) {
      global.__integroFinanceiroModo = modoAnterior;
      return false;
    }
    adiarNavegacao(() => {
      global.IntegroControleFinanceiroUI?.openTab?.(tab);
      ativarItem("financeiro");
    });
    return true;
  }

  function abrir(item, elemento) {
    if (!item) return false;
    navegacaoAtual++;
    if (item.abrir === "sair") return global.logout?.();
    if (item.abrir === "chat") {
      const result=global.abrirComunicacaoMasterLocal?.("chatInterno", elemento) ?? global.trocarTela?.("chatInterno", elemento);
      // O atalho legado abre a tela sem emitir o evento de navegação.
      if (perfil(usuarioAtual) === "master_local" && result === false &&
          document.getElementById("chatInterno")?.classList.contains("active")) {
        document.dispatchEvent(new CustomEvent("integro-tela-alterada",{detail:{tela:"chatInterno"}}));
      }
      return result;
    }
    if (item.abrir === "notificacoes") {
      if (typeof global.IntegroNotificationCenter?.toggle === "function") return global.IntegroNotificationCenter.toggle();
      if (typeof global.abrirNotificacoes === "function") return global.abrirNotificacoes();
      if (typeof global.abrirGavetaNotificacoesVendedor === "function") return global.abrirGavetaNotificacoesVendedor(elemento);
      if (typeof global.abrirGavetaNotificacoesMaster === "function") return global.abrirGavetaNotificacoesMaster();
      return global.abrirComunicacaoMasterLocal?.("notificacoes", elemento) ?? global.trocarTela?.("notificacoes", elemento);
    }
    if (item.abrir === "clientes") return global.navegarModuloClientesMasterLocal?.("clientes") ?? global.trocarTela?.("clientes", elemento);

    if (item.id === "movimentacoes" && perfil(usuarioAtual) !== "vendedor") {
      return abrirFinanceiroOperacional("lancamentos", elemento, "movimentacoes");
    }

    if (item.id === "financeiro") {
      return abrirFinanceiroEmpresarial(elemento, "dashboard");
    }

    if (item.abrir === "financeiro-aprovacoes") {
      return abrirFinanceiroOperacional("aprovacoes", elemento, "operacao");
    }
    if (item.abrir === "financeiro-empresarial-relatorios") {
      return abrirFinanceiroEmpresarial(elemento, "relatorios");
    }
    if (item.abrir === "configuracoes") {
      const resultado = global.abrirModuloNavegacaoIntegro?.("configuracoes", elemento) ?? global.trocarTela?.("configuracoes", elemento);
      if (resultado === false) return false;
      adiarNavegacao(() => global.abrirPaginaConfiguracaoIntegro?.("empresa"));
      return true;
    }
    if (item.abrir === "operacao") {
      if (perfil(usuarioAtual) === "vendedor" && typeof global.abrirOperacaoVendedor === "function") return global.abrirOperacaoVendedor(elemento);
      return global.trocarTela?.("vendas", elemento);
    }
    return global.abrirModuloNavegacaoIntegro?.(item.id, elemento) ?? global.trocarTela?.(item.id, elemento);
  }

  function abrirPorId(id, elemento) {
    const item = itemPorId(id);
    if (!permitido(usuarioAtual || global.State?.getUsuario?.(), item)) return false;
    return abrir(item, elemento);
  }

  function aplicarSubmodulos(usuario) {
    const vendedor = perfil(usuario) === "vendedor";
    document.querySelectorAll("button[data-dashboard-view]").forEach(botao => {
      const chave = botao.dataset.dashboardView;
      const permissao = `dashboard.${String(chave || "").replace(/-/g, "_")}`;
      const permitir = chave === "visao-geral"
        ? (pode(usuario, "dashboard.visao_geral") || pode(usuario, "dashboard.ver"))
        : pode(usuario, permissao);
      // Atualizações repetidas de permissões não devem disparar mutações
      // de atributos nem recalcular estilos quando a visibilidade não mudou.
      if (botao.hidden !== !permitir) botao.hidden = !permitir;
      if (!permitir && vendedor) botao.remove();
    });
    const tabCobrancas = document.getElementById("tabCobrancasBtn");
    const tabVendas = document.getElementById("tabVendasDiaBtn");
    const ocultarCobrancas = !(pode(usuario, "operacao.cobrancas") || pode(usuario, "cobrancas.ver"));
    const ocultarVendas = !(pode(usuario, "operacao.vendas") || pode(usuario, "vendas.ver"));
    if (tabCobrancas && tabCobrancas.hidden !== ocultarCobrancas) tabCobrancas.hidden = ocultarCobrancas;
    if (tabVendas && tabVendas.hidden !== ocultarVendas) tabVendas.hidden = ocultarVendas;
  }

  function sanitizarSidebar() {
    const sidebar = document.getElementById("sidebar");
    const host = document.getElementById("integroSidebarMenu");
    if (!sidebar || !host) return;
    [...sidebar.children].forEach(filho => {
      if (filho === host || filho.classList.contains("brand") || filho.classList.contains("user-card")) return;
      if (filho.matches?.(".menu-item,.menu-subitem,.menu-group-title,nav.integro-sidebar-menu-compacto")) filho.remove();
    });
  }

  function renderizar(usuario) {
    usuarioAtual = usuario || global.State?.getUsuario?.() || null;
    const host = garantirHost();
    if (!host || !usuarioAtual) return false;
    const perfilAtual = perfil(usuarioAtual);
    const ordem = perfilAtual === "master_local" ? ORDEM_MASTER_LOCAL.map(itemPorId) :
      perfilAtual === "vendedor" ? ORDEM_VENDEDOR.map(itemPorId) : CATALOGO;
    const itens = ordem.filter(item => item.id !== "notificacoes" && permitido(usuarioAtual, item));
    // Captador possui acesso próprio a leads, mas não necessariamente a Operação/Clientes.
    // Expor a rota já autorizada diretamente impede que o usuário perca o acesso ao sair dela.
    const captacao = itemPorId("captacao");
    if (perfilAtual === "captador" && permitido(usuarioAtual, captacao) && !itens.some(item => item.id === "captacao")) {
      const conta = itens.findIndex(item => item.id === "minhaConta");
      itens.splice(conta >= 0 ? conta : Math.max(0, itens.length - 1), 0, captacao);
    }
    // O supervisor pode gerir os caixas da própria equipe sem acesso a Vendas.
    // Exponha a rota já permitida diretamente quando a categoria não existe.
    const caixas = itemPorId("caixas");
    if (perfilAtual === "supervisor" && !itens.some(item => item.id === "operacao") && permitido(usuarioAtual, caixas)) {
      itens.unshift(caixas);
    }
    // A validação de acesso pode disparar várias renderizações com o mesmo menu.
    // Reaproveitar os nós mantém foco, grupos expandidos e badges atuais no desktop/mobile.
    // Identidade e tenant fazem parte da assinatura para não preservar estado entre contas/empresas.
    const identidade = String(usuarioAtual.authUid || usuarioAtual.uid || usuarioAtual.usuarioId || usuarioAtual.id || usuarioAtual.email || "");
    const tenant = String(global.State?.getTenantId?.() || usuarioAtual.clientePlataformaId || usuarioAtual.tenantId || usuarioAtual.empresaId || "");
    const assinatura = JSON.stringify([identidade, tenant, perfilAtual, ...itens.map(item => item.id)]);
    const botoesAtuais = [...host.querySelectorAll(":scope > [data-menu-unificado]")];
    const menuIntacto = botoesAtuais.length === itens.length &&
      itens.every((item, indice) => botoesAtuais[indice]?.dataset.modulo === item.id);
    if (host.dataset.integroRenderSignature !== assinatura || !menuIntacto) {
      host.innerHTML = itens.map(itemHtml).join("");
      host.dataset.integroRenderSignature = assinatura;
    }
    sanitizarSidebar();
    aplicarSubmodulos(usuarioAtual);
    // Um listener delegado continua funcionando após reconstruções do menu.
    // Itens com filhos expandem o grupo; apenas os filhos navegam.
    if (host.dataset.integroDelegatedClick !== "true") {
      host.dataset.integroDelegatedClick = "true";
      host.addEventListener("click", evento => {
        const botao = evento.target.closest("[data-menu-unificado]");
        if (!botao || !host.contains(botao)) return;
        // Captura antes do onclick legado, que ainda é atribuído ao botão
        // por scripts históricos. Um grupo não pode navegar e fechar o
        // drawer antes de o usuário escolher o filho.
        evento.preventDefault();
        evento.stopImmediatePropagation?.();
        if (global.IntegroMenuCategorias?.alternar?.(botao)) return;
        const abriu = abrirPorId(botao.dataset.modulo, botao);
        // O listener mobile de fechamento por clique respeita preventDefault.
        // Fechar explicitamente apenas após destino válido, inclusive a tela
        // já aberta, sem tocar no rail permanente do desktop.
        if (abriu !== false && botao.dataset.modulo !== "sair" &&
            global.matchMedia?.("(max-width: 980px)")?.matches &&
            global.IntegroMobileNavigation?.isOpen?.()) {
          global.IntegroMobileNavigation.closeSidebar({ restoreFocus: false });
        }
      }, true);
    }
    document.dispatchEvent(new CustomEvent("integro-menu-unificado-renderizado", {
      detail: { usuario: usuarioAtual, permissoesExplicitas: temPermissoesExplicitas(usuarioAtual) }
    }));
    return true;
  }

  function ativarItem(modulo) {
    const botoes = [...document.querySelectorAll("#integroSidebarMenu .menu-item")];
    const caixasDireto = modulo === "caixas" && botoes.some(item => item.dataset.modulo === "caixas");
    const principal = caixasDireto ? modulo : moduloPai(modulo);
    botoes.forEach(item => item.classList.toggle("active", item.dataset.modulo === principal));
  }

  document.addEventListener("usuario-validado", evento => setTimeout(() => renderizar(evento.detail), 0));
  document.addEventListener("integro-painel-permissoes-aplicadas", evento => setTimeout(() => renderizar(evento.detail?.usuario), 0));
  document.addEventListener("integro-permissoes-atualizadas", evento => setTimeout(() => renderizar(evento.detail?.usuario || global.State?.getUsuario?.()), 0));
  document.addEventListener("integro-tela-alterada", evento => {
    navegacaoAtual++;
    ativarItem(evento.detail?.tela || "");
  });
  document.addEventListener("DOMContentLoaded", () => {
    setTimeout(() => renderizar(global.State?.getUsuario?.()), 0);
    const sidebar = document.getElementById("sidebar");
    if (sidebar && !sidebar.dataset.unifiedObserver) {
      sidebar.dataset.unifiedObserver = "true";
      new MutationObserver(() => sanitizarSidebar()).observe(sidebar, { childList: true });
    }
  });

  global.IntegroNavegacaoUnificada = Object.freeze({
    CATALOGO, SUBMODULOS, MODULO_PAI, moduloPai, renderizar, permitido, abrir, abrirPorId, ativarItem, aplicarSubmodulos,
    abrirFinanceiroOperacional, abrirFinanceiroEmpresarial,
    sanitizarSidebar, itemPorId, get usuario() { return usuarioAtual; }
  });
})(window);

