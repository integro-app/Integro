// ========================================
// APP GLOBAL - ÍNTEGRO OFICIAL
// UI, helpers e componentes globais
// ========================================

// ===============================
// SIDEBAR
// ===============================

function toggleSidebar(force = null) {
  const mobile = window.IntegroMobileNavigation;
  if (window.matchMedia?.("(max-width: 980px)")?.matches && mobile?.isReady?.()) {
    const abrir = typeof force === "boolean" ? force : !mobile.isOpen();
    if (abrir) mobile.openSidebar();
    else mobile.closeSidebar({ restoreFocus: false });
    return;
  }
  const sidebar = document.getElementById("sidebar");
  const overlay =
    document.getElementById("overlay") ||
    document.getElementById("sidebarOverlay") ||
    document.getElementById("menuOverlay");

  if (!sidebar) return;

  const abrir = typeof force === "boolean"
    ? force
    : !sidebar.classList.contains("show");

  sidebar.classList.toggle("show", abrir);
  sidebar.classList.toggle("open", abrir);
  sidebar.classList.toggle("active", abrir);

  if (overlay) {
    overlay.classList.toggle("show", abrir);
    overlay.classList.toggle("open", abrir);
    overlay.classList.toggle("active", abrir);
  }

  document.body.classList.toggle("menu-aberto", abrir);
}

function fecharSidebar() {
  toggleSidebar(false);
}

function abrirSidebar() {
  toggleSidebar(true);
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    fecharSidebar();
  }
});

document.addEventListener("click", (event) => {
  // O controlador mobile fecha ao navegar, e preserva o menu quando um grupo
  // é apenas expandido. O listener legado não pode fechá-lo antes disso.
  if (window.matchMedia?.("(max-width: 980px)")?.matches && window.IntegroMobileNavigation?.isReady?.()) return;
  if (event.target?.matches?.(".sidebar .menu button, .sidebar .menu-item")) {
    if (window.innerWidth <= 900) fecharSidebar();
  }
});

// ===============================
// DADOS DO USUARIO NA SIDEBAR
// ===============================

function obterUsuarioAtual() {
  if (window.State?.getUsuario?.()) return window.State.getUsuario();

  const chaves = ["usuario", "usuarioLogado", "usuarioAtual", "integroUsuario"];

  for (const chave of chaves) {
    try {
      const valor = localStorage.getItem(chave);
      if (valor) return JSON.parse(valor);
    } catch (_) {}
  }

  return null;
}

function preencherUsuarioLayout(usuario = null) {
  const atual = usuario || obterUsuarioAtual() || {};
  const nome = atual.nome || atual.nomeCompleto || atual.displayName || atual.email || "Usuario";
  const empresa =
    atual.clientePlataformaNome ||
    atual.empresaNome ||
    atual.nomeEmpresa ||
    atual.clienteNome ||
    "Empresa";
  const cargo = atual.cargoNome || atual.cargo || atual.funcao || atual.tipoUsuario || "Cargo";

  [
    ["userNome", nome],
    ["vendedorNome", nome],
    ["empresaNome", empresa],
    ["userCargo", cargo],
    ["vendedorCargo", cargo],
    ["userStatus", "Online"]
  ].forEach(([id, valor]) => {
    const el = document.getElementById(id);
    if (el) el.innerText = valor;
  });
}

document.addEventListener("usuario-validado", (event) => {
  preencherUsuarioLayout(event.detail);
});

document.addEventListener("DOMContentLoaded", () => {
  preencherUsuarioLayout();
  aplicarEstadoSidebarSalvo();
});

function aplicarEstadoSidebarSalvo() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar || window.innerWidth <= 900) return;

  if (localStorage.getItem("integroSidebarCollapsed") === "true") {
    sidebar.classList.add("collapsed");
  }
}

document.addEventListener("click", (event) => {
  const botaoCollapse = event.target?.closest?.(".collapse-btn");
  if (!botaoCollapse || window.innerWidth <= 900) return;

  setTimeout(() => {
    const sidebar = document.getElementById("sidebar");
    if (sidebar) {
      localStorage.setItem("integroSidebarCollapsed", String(sidebar.classList.contains("collapsed")));
    }
  }, 0);
});

// ===============================
// NOTIFICACOES
// ===============================

function notificacaoNaoLida(notificacao) {
  const status = String(notificacao?.status || "").toUpperCase();
  return notificacao?.lida !== true && !["LIDA", "ARQUIVADA", "CANCELADA", "RESOLVIDA"].includes(status);
}

function notificacaoPertenceAoUsuario(notificacao, usuario) {
  if (!usuario) return true;

  const authUid = String(
    window.firebase?.auth?.()?.currentUser?.uid ||
    usuario.authUid ||
    usuario.uid ||
    ""
  );
  const idsUsuario = new Set([
    authUid,
    usuario.id,
    usuario.usuarioId,
    usuario.vendedorId,
    usuario.vendedorDocumentoId
  ].filter(Boolean).map(String));
  const tipo = String(usuario.tipoUsuario || usuario.cargoChave || usuario.perfil || "").toUpperCase();

  // Quando existe destinatarioAuthUid, ele é soberano: nenhum ID auxiliar
  // pode fazer outra pessoa receber a notificação.
  const destinatarioAuthUid = String(notificacao.destinatarioAuthUid || "");
  if (destinatarioAuthUid) return destinatarioAuthUid === authUid;

  const diretos = [notificacao.usuarioId, notificacao.destinatarioId].filter(Boolean).map(String);
  if (diretos.length) return diretos.some(id => idsUsuario.has(id));

  const vendedorAuthUid = String(notificacao.vendedorAuthUid || "");
  if (vendedorAuthUid) return vendedorAuthUid === authUid;

  const vendedoresLegados = [notificacao.vendedorDocumentoId, notificacao.vendedorId].filter(Boolean).map(String);
  if (vendedoresLegados.length) return vendedoresLegados.some(id => idsUsuario.has(id));

  return String(notificacao.publico || "").toUpperCase().includes(tipo) ||
    String(notificacao.destinatarioTipo || "").toUpperCase().includes(tipo);
}

async function carregarNotificacoesLayout(usuario = null) {
  if (window.IntegroNotifications?.list) return window.IntegroNotifications.list();
  const atual = usuario || obterUsuarioAtual();
  const tenantId = atual?.clientePlataformaId || atual?.empresaId || atual?.tenantId || "";
  const usuarioId = String(
    window.firebase?.auth?.()?.currentUser?.uid ||
    atual?.authUid ||
    atual?.uid ||
    atual?.id ||
    atual?.usuarioId ||
    ""
  );
  const perfil = String(atual?.tipoUsuario || "").toLowerCase();
  const cargo = String(atual?.cargoChave || atual?.perfil || "").toUpperCase();

  try {
    if (typeof db === "undefined" || !db?.collection) {
      window.notificacoesLayout = [];
      atualizarNotificacoesLayout([]);
      return [];
    }

    if (!tenantId && !["master_global", "usuario_integro"].includes(perfil)) {
      throw new Error("Usuário sem tenant para consultar notificações.");
    }

    const documentos = new Map();
    const consultar = async (campo = "", valor = "") => {
      try {
        let ref = db.collection("notificacoes").limit(100);
        if (tenantId) ref = ref.where("clientePlataformaId", "==", tenantId);
        if (campo && valor) ref = ref.where(campo, "==", valor);
        const snap = await ref.get();
        snap.docs.forEach(doc => documentos.set(doc.id, { id: doc.id, ...doc.data() }));
      } catch (erro) {
        throw new Error(`Consulta de notificações por ${campo || "tenant"} falhou: ${erro.message}`);
      }
    };

    if (["master_global", "usuario_integro", "master_local", "gerente"].includes(perfil)) {
      await consultar();
    } else {
      const consultas = [];
      if (usuarioId) {
        consultas.push(
          consultar("usuarioId", usuarioId),
          consultar("destinatarioId", usuarioId),
          consultar("vendedorId", usuarioId)
        );
      }
      if (cargo) consultas.push(consultar("publico", cargo));
      await Promise.all(consultas);
    }

    const lista = Array.from(documentos.values())
      .filter(n => n.excluido !== true && String(n.tipo || "").toUpperCase() !== "MENSAGEM_CHAT" && String(n.origemTipo || "").toUpperCase() !== "CHAT_INTERNO" && notificacaoPertenceAoUsuario(n, atual));

    window.notificacoesLayout = lista;
    atualizarNotificacoesLayout(lista);
    return lista;
  } catch (erro) {
    console.warn("Falha ao carregar notificacoes:", erro);
    window.notificacoesLayout = [];
    atualizarNotificacoesLayout([]);
    return [];
  }
}

function atualizarNotificacoesLayout(lista = window.notificacoesLayout || []) {
  const pendentes = lista.filter(notificacaoNaoLida).length;

  ["badgeNotificacoes", "notificationCount", "contadorNotificacoes"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = String(pendentes);
  });

  document.querySelectorAll("[data-notification-count]").forEach(el => {
    el.innerText = String(pendentes);
  });

  const listaEl = document.getElementById("listaNotificacoes");
  if (listaEl) {
    listaEl.innerHTML = lista.length
      ? lista.map(n => `
        <div class="list-card">
          <div class="list-bar"></div>
          <div>
            <h3>${escaparHtml(n.titulo || n.tipo || "Notificacao")}</h3>
            <p class="muted">${escaparHtml(n.mensagem || n.descricao || "")}</p>
          </div>
        </div>
      `).join("")
      : `<div class="placeholder empty">Nenhuma notificacao no momento.</div>`;
  }
}

function abrirNotificacoes() {
  if (window.IntegroNotificationCenter?.open) { window.IntegroNotificationCenter.open(); return; }
  if (typeof trocarTela === "function" && document.getElementById("notificacoes")) {
    trocarTela("notificacoes");
    return;
  }

  const lista = window.notificacoesLayout || [];
  const html = lista.length
    ? lista.map(n => `<div class="list-card"><div><strong>${escaparHtml(n.titulo || n.tipo || "Notificacao")}</strong><p>${escaparHtml(n.mensagem || n.descricao || "")}</p></div></div>`).join("")
    : `<div class="empty">Nenhuma notificacao no momento.</div>`;

  abrirDrawer("Notificacoes", "Avisos do sistema", html);
}

function escaparHtml(valor = "") {
  return String(valor)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ===============================
// DRAWER GLOBAL
// ===============================

function abrirDrawer(
  titulo = "",
  subtitulo = "",
  conteudo = ""
) {

  const drawer =
    document.getElementById("drawer");

  if (!drawer) return;

  drawer.innerHTML = `

    <div class="drawer-overlay" onclick="fecharDrawer()"></div>

    <div class="drawer-content">

      <div class="drawer-header">

        <div>

          <h3>${titulo}</h3>

          <p>${subtitulo}</p>

        </div>

        <button
          class="drawer-close"
          onclick="fecharDrawer()"
         aria-label="Fechar" type="button">
          ✕
        </button>

      </div>

      <div class="drawer-body">
        ${conteudo}
      </div>

    </div>

  `;

  drawer.classList.add("show");

}

function fecharDrawer() {

  const drawer =
    document.getElementById("drawer");

  if (!drawer) return;

  const conteudoFechado = drawer.firstElementChild;
  drawer.classList.remove("show");

  setTimeout(() => {
    if (!drawer.classList.contains("show") && drawer.firstElementChild === conteudoFechado) {
      drawer.innerHTML = "";
    }
  }, 300);

}

// ===============================
// TOAST
// ===============================

function toast(
  mensagem = "",
  tipo = "success"
) {

  let toastEl =
    document.getElementById("globalToast");

  if (!toastEl) {

    toastEl = document.createElement("div");

    toastEl.id = "globalToast";

    document.body.appendChild(toastEl);

  }

  toastEl.className =
    "toast toast-" + tipo;

  toastEl.innerText =
    mensagem;

  toastEl.classList.add("show");

  setTimeout(() => {
    toastEl.classList.remove("show");
  }, CONFIG.TIMEOUTS.TOAST);

}

// ===============================
// LOADING
// ===============================

function showLoading(texto = "Carregando...") {

  let loading =
    document.getElementById("globalLoading");

  if (!loading) {

    loading = document.createElement("div");

    loading.id = "globalLoading";

    loading.innerHTML = `

      <div class="loading-box">

        <div class="loading-spinner"></div>

        <span id="loadingText">
          ${texto}
        </span>

      </div>

    `;

    document.body.appendChild(loading);

  }

  loading.style.display = "flex";

}

function hideLoading() {

  const loading =
    document.getElementById("globalLoading");

  if (!loading) return;

  loading.style.display = "none";

}

// ===============================
// HELPERS
// ===============================

function moeda(valor) {

  return Number(valor || 0)
    .toLocaleString("pt-BR", {

      style: "currency",

      currency: "BRL"

    });

}

function hojeISO() {
  return window.IntegroOperacional?.hojeSP?.() || new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo"
  });

}

function numero(valor) {

  return Number(valor || 0);

}

function sanitizeDocumento(valor = "") {

  return valor.replace(/\D/g, "");

}

function debounce(func, delay = CONFIG.TIMEOUTS.DEBOUNCE) {

  let timer;

  return (...args) => {

    clearTimeout(timer);

    timer = setTimeout(() => {
      func.apply(this, args);
    }, delay);

  };

}

// ===============================
// GLOBAL ERROR
// ===============================

// Diagnóstico local, sem copiar mensagem, stack, URL, payload, tokens ou dados do usuário.
window.addEventListener("error", () => {
  console.error("[ÍNTEGRO] Falha de execução", { codigo: "I9-EXEC" });
});

window.addEventListener("unhandledrejection", () => {
  console.error("[ÍNTEGRO] Falha de operação assíncrona", { codigo: "I9-ASYNC" });
});
