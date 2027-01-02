(function (global) {
  "use strict";

  const U = () => global.IntegroModuloUtils;
  const state = {
    mounted: false,
    activeTab: "resumo",
    period: "mes",
    start: "",
    end: "",
    entries: [],
    filtered: [],
    boxes: [],
    closings: [],
    users: [],
    teams: [],
    categories: [],
    requests: [],
    legacySales: [],
    approvalFilters: { status: "PENDENTE", type: "VENDA", seller: "", team: "", box: "", search: "" },
    summary: null,
    reportContext: "",
    reportPeriod: null,
    reportReady: false,
    movementReportBox: "",
    page: 1,
    pageSize: 50,
    sort: "recentes",
    filters: { type: "", nature: "", status: "", seller: "", team: "", box: "", origin: "", min: "", max: "", search: "" },
    locks: new Set()
  };

  function root() { return document.getElementById("financeiroUnificadoRoot"); }
  function service() { return global.IntegroFinanceiroOperacional; }
  function context() {
    const access = U().access();
    return JSON.stringify([U().tenant(), access.authUid || U().user?.()?.authUid,
      access.perfil, [...(access.equipeIds || [])].sort()]);
  }
  function currentPeriod() {
    const today = U().today();
    if (state.period === "hoje") return { start: today, end: today };
    if (state.period === "7dias") return { start: U().addDays(today, -6), end: today };
    if (state.period === "custom") return { start: state.start || today, end: state.end || today };
    return { start: `${today.slice(0, 7)}-01`, end: today };
  }
  function statusClass(value) {
    const status = U().upper(value);
    if (["ESTORNADO", "CANCELADO", "CANCELADA", "RECUSADO", "RECUSADA"].includes(status)) return "erro";
    if (["DIVERGENTE", "PENDENTE"].includes(status)) return "aviso";
    return "ok";
  }
  function can(permission) {
    if (U().access().perfil === "master_local") return true;
    return U().can(`financeiro.${permission}`) || U().can(permission);
  }
  function canViewModule() {
    return can("ver") || U().can("caixas.ver") || U().can("financeiro.movimentacoes") || U().can("solicitacoes.aprovar");
  }

  function canReverseLedger() {
    // O acesso de leitura do módulo não torna o Administrativo um operador de estorno.
    return ["master_local", "financeiro", "supervisor"].includes(U().access().perfil) && can("estornar");
  }

  function canManageMovements() {
    const profile = U().access().perfil;
    if (profile === "master_local") return true;
    if (!["financeiro", "gerente", "supervisor"].includes(profile)) return false;
    return can("criarLancamento") ||
      can("podeCriarLancamentoFinanceiro") ||
      can("editarLancamento") ||
      can("podeEditarLancamentoFinanceiro") ||
      can("estornar") ||
      can("podeEstornarLancamento");
  }

  function canApproveRequests() {
    const profile = U().access().perfil;
    if (profile === "master_local") return true;
    if (!["financeiro", "gerente", "supervisor"].includes(profile)) return false;
    return can("aprovar") || can("aprovarIngresso") || can("podeAprovarSolicitacaoFinanceira");
  }

  function requestStatus(item = {}) {
    const status = U().upper(item.statusSolicitacao || item.status || "PENDENTE");
    if (status === "APROVADO") return "APROVADA";
    if (["RECUSADO","REJEITADA","REJEITADO"].includes(status)) return "RECUSADA";
    if (status === "CANCELADO") return "CANCELADA";
    return status;
  }

  function requestType(item = {}) {
    const raw = U().upper(item.tipoMovimentacao || item.tipoSolicitacao || item.tipo || item.natureza || item.categoriaTipo || "");
    if (raw.includes("INGRESS") || raw.includes("ENTRADA")) return "INGRESSO";
    if (raw.includes("GAST") || raw.includes("DESP")) return "GASTO";
    if (raw.includes("RETIR") || raw.includes("RETIRO") || raw.includes("RECOLH")) return "RETIRADA";
    return "";
  }

  function isFinancialRequest(item = {}) {
    return Boolean(item.caixaId || item.idCaixa || item.caixaAtualId) && !item.solicitacaoRecursoId && !U().upper(item.origemModulo || "").includes("FINANCEIRO_EMPRESARIAL") && Boolean(requestType(item));
  }

  function isLegacySalesRequest(item={}) {
    return U().upper(item.tipo||item.tipoSolicitacao)==="VENDA_COM_SALDO_ATIVO"&&item.excluido!==true;
  }

  function requestValueCents(item = {}) {
    if (Number.isInteger(item.valorCentavos)) return Math.abs(item.valorCentavos);
    const raw = item.valor ?? item.valorSolicitado ?? item.valorTotal ?? 0;
    if (typeof raw === "number") return Math.round(Math.abs(raw) * 100);
    const text = String(raw || "").trim();
    const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
    return Math.round(Math.abs(Number(normalized) || 0) * 100);
  }

  function requestBoxId(item = {}) {
    return String(item.caixaId || item.idCaixa || item.caixaAtualId || "");
  }

  function requestById(id) {
    return state.requests.find(item => String(item.id || item.docId) === String(id));
  }

  function userNameByRequest(item = {}) {
    const id = String(item.vendedorId || item.vendedorAuthUid || item.criadoPorId || item.usuarioId || "");
    const user = state.users.find(current => [current.id, current.authUid, current.uid].map(String).includes(id));
    return item.vendedorNome || item.solicitanteNome || item.criadoPorNome || user?.nome || user?.nomeCompleto || user?.email || id || "Não informado";
  }

  function boxByRequest(item = {}) {
    const id = requestBoxId(item);
    return state.boxes.find(box => String(box.id) === id) || null;
  }

  function openBoxes() {
    return state.boxes.filter(box => box.ativo !== false && box.excluido !== true &&
      ["ABERTO", "REABERTO"].includes(U().upper(box.status || box.statusCaixa)));
  }
  function movementBoxLabel(box) {
    const teamId=String(box.equipeId||"");
    const team=state.teams.find(item=>String(item.id||item.docId)===teamId);
    const nomeEquipe=team?.nome||team?.nomeEquipe||box.equipeNome||"Equipe não identificada";
    const owner=String(box.vendedorAuthUid||box.vendedorUid||box.vendedorId||"");
    const canonical=state.users.find(user=>String(user.authUid||user.uid||user.id)===owner);
    const vendedor=canonical?.nome||canonical?.nomeCompleto||box.vendedorNome||box.nomeVendedor||owner||"Vendedor não identificado";
    return [nomeEquipe,vendedor,
      box.dataOperacional||box.data||"-",box.status||""].join(" • ");
  }

  function categoryName(category = {}) {
    return String(category.nome || category.titulo || category.descricao || category.categoria || "Categoria").trim();
  }

  function categoryType(category = {}) {
    return U().upper(category.tipoMovimentacao || category.tipo || category.categoriaTipo || category.natureza || category.grupo || "");
  }

  function activeCategory(category = {}) {
    const status = U().upper(category.status || "ATIVO");
    return category.ativo !== false && category.excluido !== true && !["INATIVO", "BLOQUEADO", "EXCLUIDO"].includes(status);
  }

  function categoriesForType(type) {
    const target = U().upper(type);
    return state.categories.filter(activeCategory).filter(category => {
      const current = categoryType(category);
      if (!current) return true;
      if (target === "INGRESSO") return current.includes("INGRESS") || current.includes("ENTRADA");
      if (target === "GASTO") return current.includes("GAST") || current.includes("DESP");
      return current.includes("RETIR") || current.includes("RECOLH");
    }).sort((a, b) => categoryName(a).localeCompare(categoryName(b), "pt-BR"));
  }

  function movementFormHtml(item = null, preset = {}) {
    const bulk = preset.bulk === true && !item;
    const editing = Boolean(item);
    const boxId = String(item?.caixaId || preset.boxId || "");
    const type = U().upper(item?.tipoLancamento || preset.type || "");
    const categoryId = String(item?.categoriaId || item?.metadados?.categoriaId || "");
    const boxes = openBoxes();
    return `<div class="unified-filterbar" style="display:grid;grid-template-columns:1fr;gap:12px">
      ${bulk?`<label>Caixas selecionados<select id="finMovCaixa" multiple size="6" aria-label="Selecione os caixas">${boxes.map(box=>`<option value="${U().esc(box.id)}">${U().esc(movementBoxLabel(box))}</option>`).join("")}</select><small>Escolha um ou mais caixas. O valor informado será lançado integralmente em cada caixa.</small></label>`:`<label>Caixa<select id="finMovCaixa" ${editing ? "disabled" : ""}><option value="">Selecione o caixa</option>${boxes.map(box => `<option value="${U().esc(box.id)}"${String(box.id) === boxId ? " selected" : ""}>${U().esc(movementBoxLabel(box))}</option>`).join("")}</select></label>`}
      <label>Tipo<select id="finMovTipo" onchange="IntegroFinanceiroUnificado.updateMovementCategories()"><option value="">Selecione</option><option value="INGRESSO"${type === "INGRESSO" ? " selected" : ""}>Ingresso</option><option value="GASTO"${type === "GASTO" ? " selected" : ""}>Gasto</option><option value="RETIRADA"${type === "RETIRADA" ? " selected" : ""}>Retirada</option></select></label>
      <label>Categoria<select id="finMovCategoria" data-selected="${U().esc(categoryId)}"><option value="">Selecione primeiro o tipo</option></select></label>
      <label>${bulk?"Valor por caixa":"Valor"}<input id="finMovValor" inputmode="decimal" value="${item ? (Math.abs(Number(item.valorCentavos || 0)) / 100).toFixed(2).replace(".", ",") : ""}" placeholder="0,00"></label>
      <label>Observação <small>(opcional)</small><textarea id="finMovObservacao" rows="4" placeholder="Informação complementar do lançamento">${U().esc(item?.observacao || item?.descricao || preset.observation || "")}</textarea></label>
      ${editing ? '<label>Motivo da edição<textarea id="finMovMotivoEdicao" rows="3" placeholder="Explique a correção"></textarea></label>' : ""}
    </div>${bulk?`<div id="finBulkPreview" aria-live="polite"></div><div id="finBulkResults" aria-live="polite"></div><div class="drawer-actions"><button id="finBulkClose" class="ghost-btn" type="button" onclick="IntegroModuloUtils.closeDrawer()">Fechar</button><button id="finBulkReview" class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.reviewBulkMovement()">Revisar lote</button><button id="finBulkConfirm" class="primary-btn" type="button" hidden onclick="IntegroFinanceiroUnificado.confirmBulkMovement()">Confirmar lote</button></div>`:`<div class="drawer-actions"><button class="ghost-btn" type="button" onclick="IntegroModuloUtils.closeDrawer()">Cancelar</button><button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.saveMovement('${editing ? U().esc(item.id || item.lancamentoId) : ""}')">${editing ? "Salvar correção" : "Criar lançamento"}</button></div>`}`;
  }

  function mount() {
    const host = root();
    if (!host || state.mounted) return Boolean(host);
    host.innerHTML = `
      <div class="unified-profile-module integro-shared-module" data-somente-leitura>
        <header class="unified-profile-head integro-shared-header">
          <div><h2 id="finOperationalTitle">Caixa Operacional</h2></div>
          <div class="unified-profile-actions integro-shared-actions">

            <button id="finNovoLancamento" class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.openNewMovement()" hidden><span class="material-symbols-rounded">add</span>Novo lançamento</button>
            <button id="finBulkLancamento" class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.openBulkMovement()" hidden>Em lote</button>
            <button id="finOperationalRefresh" class="ghost-btn" type="button" aria-label="Atualizar" title="Atualizar" onclick="IntegroFinanceiroUnificado.load()"><span class="material-symbols-rounded" aria-hidden="true">refresh</span><span class="fin-refresh-label">Atualizar</span></button>
          </div>
        </header>
        <style>html body[data-integro-page].integro-menu-categorias #financeiroUnificadoRoot nav[data-fin-contextual="true"]:not([hidden]){display:flex!important;flex-wrap:wrap}#financeiroUnificadoRoot .unified-profile-tabs[hidden],#financeiroUnificadoRoot [data-fin-tab][hidden]{display:none!important}</style>
        <nav class="unified-profile-tabs integro-shared-nav" aria-label="Áreas do financeiro">
          ${[["resumo","dashboard","Resumo"],["aprovacoes","task_alt","Aprovações"],["lancamentos","receipt_long","Lançamentos"],["caixas","point_of_sale","Caixas"],["divergencias","warning","Divergências"],["relatorios","monitoring","Relatórios"],["auditoria","policy","Auditoria"]].map(([id,icon,label]) => `<button class="unified-profile-tab${id === "resumo" ? " active" : ""}" type="button" data-fin-tab="${id}" onclick="IntegroFinanceiroUnificado.openTab('${id}')"><span class="material-symbols-rounded">${icon}</span>${label}</button>`).join("")}
        </nav>
        <details id="finOperationalPeriod" class="av-insight-filter-card"><summary>Filtros de período</summary>
          <div id="finCustomPeriod" class="unified-filterbar" data-ig-native-query data-ig-native-period>
            <select id="finPeriodo" aria-label="Período" onchange="IntegroFinanceiroUnificado.setPeriod(this.value)">
              <option value="hoje">Hoje</option><option value="7dias">Últimos 7 dias</option><option value="mes" selected>Mês atual</option><option value="custom">Personalizado</option>
            </select>
            <label>Data inicial<input id="finDataInicio" type="date" aria-label="Data inicial" value="${currentPeriod().start}"></label>
            <label>Data final<input id="finDataFim" type="date" aria-label="Data final" value="${currentPeriod().end}"></label>
            <button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.applyCustomPeriod()">Aplicar</button>
          </div>
        </details>
        <div id="finStatus" class="unified-status"></div>
        <section id="finViewResumo" data-fin-view="resumo"></section>
        <section id="finViewAprovacoes" data-fin-view="aprovacoes" hidden></section>
        <section id="finViewLancamentos" data-fin-view="lancamentos" hidden></section>
        <section id="finViewCaixas" data-fin-view="caixas" hidden></section>
        <section id="finViewDivergencias" data-fin-view="divergencias" hidden></section>
        <section id="finViewRelatorios" data-fin-view="relatorios" hidden></section>
        <section id="finViewAuditoria" data-fin-view="auditoria" hidden></section>
      </div>`;
    state.mounted = true;
    syncOperationalTabs(state.activeTab);
    return true;
  }

  function setStatus(message = "", type = "info") {
    const el = document.getElementById("finStatus");
    if (!el) return;
    el.textContent = message;
    el.className = `unified-status${message ? ` show ${type}` : ""}`;
  }

  // O Administrativo já pode consultar movimentos, mas não a lista da coleção
  // de usuários. Os nomes/filtros vêm apenas dos registros operacionais autorizados.
  function responsaveisDosRegistros(entries, boxes, requests) {
    const byId = new Map();
    for (const item of [...entries, ...boxes, ...requests]) {
      const id = String(item.vendedorId || item.vendedorAuthUid || item.usuarioId || "");
      const nome = String(item.vendedorNome || item.solicitanteNome || "");
      if (id && nome && !byId.has(id)) byId.set(id, { id, authUid: item.vendedorAuthUid || id, nome });
    }
    return [...byId.values()];
  }

  let loadGeneration = 0;
  async function load() {
    const generation = ++loadGeneration;
    state.reportReady = false;
    if (!mount() || !canViewModule()) return false;
    const svc = service();
    const database = U().db();
    const tenant = U().tenant();
    const scope = context();
    if (state.reportContext !== scope) {
      state.entries = []; state.filtered = []; state.boxes = []; state.closings = [];
      state.users = []; state.teams = []; state.categories = []; state.requests = []; state.legacySales = [];
      state.summary = null; state.reportPeriod = null; state.movementReportBox = "";
      document.querySelectorAll("[data-fin-view]").forEach(view => { view.innerHTML = ""; });
    }
    if (!svc || !database || !tenant) { setStatus("Financeiro indisponível: tenant ou serviço não carregado.", "err"); return false; }
    setStatus("Carregando dados financeiros reais...");
    const period = currentPeriod();
    const perfilAdministrativo = U().access().perfil === "administrativo";
    try {
      const options = { dataInicio: period.start, dataFim: period.end, clientePlataformaId: tenant, db: database };
      const ledger = svc.listarLancamentosPorPeriodo(options);
      const [entries, summary, boxes, closings, users, teams, categories, requests] = await Promise.all([
        ledger,
        svc.calcularResumoFinanceiroPeriodo(options, ledger),
        U().queryTenant(global.CONFIG?.COLECOES?.CAIXAS || "caixas", { limit: 1000 }),
        U().queryTenant("fechamentos_caixa", { limit: 1000 }),
        perfilAdministrativo ? [] : U().queryTenant(global.CONFIG?.COLECOES?.USUARIOS || "usuarios", { limit: 500 }),
        U().queryTenant(global.CONFIG?.COLECOES?.EQUIPES || "equipes", { limit: 300 }),
        U().queryTenant("categoriasMovimentacao", { limit: 500 }),
        U().queryTenant("solicitacoes", { limit: 2500 })
      ]);
      if (generation !== loadGeneration || context() !== scope) return false;
      state.entries = entries || [];
      state.summary = summary || { totalCreditosCentavos: 0, totalDebitosCentavos: 0, saldoCentavos: 0, porTipo: {} };
      state.boxes = boxes || [];
      state.closings = closings || [];
      state.users = perfilAdministrativo ? responsaveisDosRegistros(state.entries, state.boxes, requests || []) : (users || []);
      state.teams = teams || [];
      state.categories = categories || [];
      state.requests = (requests || []).filter(isFinancialRequest);
      state.legacySales = (requests || []).filter(isLegacySalesRequest);
      state.reportContext = scope;
      state.reportPeriod = period;
      state.reportReady = true;
      const newButton = document.getElementById("finNovoLancamento");
      if (newButton) newButton.hidden = state.activeTab==="aprovacoes" || !canManageMovements();
      const bulkButton=document.getElementById("finBulkLancamento");if(bulkButton)bulkButton.hidden=state.activeTab!=="lancamentos"||!canManageMovements();
      state.page = 1;
      applyFilters();
      renderAll();
      setStatus("");
      document.dispatchEvent(new CustomEvent("integro-financeiro-unificado-carregado", { detail: { period, total: state.entries.length } }));
      return true;
    } catch (error) {
      if (generation !== loadGeneration || context() !== scope) return false;
      console.error("ERRO_FINANCEIRO_UNIFICADO", error);
      setStatus(error.message || "Não foi possível carregar o financeiro.", "err");
      renderError(error.message || "Erro ao carregar dados financeiros.");
      // A fila privada tem autorização própria no backend. Falha de consulta
      // ao ledger não pode impedir um gestor autorizado de tratar essa fila.
      if(state.activeTab==="aprovacoes"&&canSeeOperationalApprovals()){
        const view=document.getElementById("finViewAprovacoes");
        view?.insertAdjacentHTML?.("beforeend",'<section class="unified-panel" data-operational-approvals></section>');
        void renderOperationalApprovals(view?.querySelector?.("[data-operational-approvals]"),{...state.approvalFilters});
      }
      return false;
    }
  }

  function renderError(message) {
    document.querySelectorAll("[data-fin-view]").forEach(view => { if (!view.hidden) view.innerHTML = `<div class="unified-empty"><div><span class="material-symbols-rounded">error</span><strong>Financeiro indisponível</strong><p>${U().esc(message)}</p></div></div>`; });
  }

  function realtimeEntryImpact(item = {}, byId) {
    const status = U().upper(item.statusLancamento || "CONFIRMADO");
    if (item.excluido===true || ["PENDENTE", "CANCELADO", "ESTORNADO"].includes(status)) return 0;
    // Mesmo critério do ledger oficial: o original ESTORNADO já tem impacto zero.
    if (U().upper(item.tipoLancamento)==="ESTORNO" &&
        U().upper(byId?.get(String(item.reversaoDeId || ""))?.statusLancamento)==="ESTORNADO") return 0;
    const value = Math.abs(Math.round(Number(item.valorCentavos || 0)));
    return U().upper(item.natureza) === "CREDITO" ? value : -value;
  }

  function realtimeSummary(entries = []) {
    const summary = { totalCreditosCentavos: 0, totalDebitosCentavos: 0, saldoCentavos: 0, porTipo: {} };
    const byId = new Map(entries.map(item => [String(item.id || item.lancamentoId || ""), item]));
    entries.forEach(item => {
      const impact = realtimeEntryImpact(item, byId);
      if (!impact) return;
      const value = Math.abs(impact);
      const type = U().upper(item.tipoLancamento || "OUTRO");
      summary.porTipo[type] ||= { creditosCentavos: 0, debitosCentavos: 0, quantidade: 0 };
      summary.porTipo[type].quantidade++;
      if (impact > 0) {
        summary.totalCreditosCentavos += value;
        summary.porTipo[type].creditosCentavos += value;
      } else {
        summary.totalDebitosCentavos += value;
        summary.porTipo[type].debitosCentavos += value;
      }
    });
    summary.saldoCentavos = summary.totalCreditosCentavos - summary.totalDebitosCentavos;
    return summary;
  }

  function mergeRealtimeRows(previous, incoming, tenant) {
    const rows = new Map(previous.map((item, index) => [String(item.id || item.lancamentoId || "existing-" + index), item]));
    const version = item => {
      const value = item?.atualizadoEm || item?.atualizadoEmTexto || item?.criadoEm || item?.criadoEmTexto;
      return value ? Date.parse(U().timestamp ? U().timestamp(value) : value) : NaN;
    };
    for (const item of Array.isArray(incoming) ? incoming : []) {
      const itemTenant = String(item.clientePlataformaId || item.tenantId || item.empresaId || "");
      if (itemTenant !== tenant || !(item.id || item.lancamentoId)) continue;
      const id = String(item.id || item.lancamentoId);
      const previousVersion = version(rows.get(id)), incomingVersion = version(item);
      if (Number.isFinite(previousVersion) && (!Number.isFinite(incomingVersion) || incomingVersion < previousVersion)) continue;
      rows.set(id, item);
    }
    return [...rows.values()].filter(item => item.excluido !== true);
  }

  function applyRealtimeData(detail = {}) {
    if (!mount() || !canViewModule()) return false;
    const period = currentPeriod();
    const tenant = U().tenant();
    if (!state.reportReady || state.reportContext !== context() || !state.reportPeriod ||
        state.reportPeriod.start !== period.start || state.reportPeriod.end !== period.end ||
        (detail.tenantId && detail.tenantId !== tenant) ||
        (detail.vendedorAuthUid && U().access().authUid && detail.vendedorAuthUid !== U().access().authUid)) return false;
    const allEntries = mergeRealtimeRows(state.entries, global.lancamentosFinanceirosCache, tenant);
    state.entries = allEntries.filter(item => {
      const date = String(item.dataOperacional || item.data || item.criadoEmTexto || "").slice(0, 10);
      return (!date || (date >= period.start && date <= period.end)) && item.excluido !== true;
    });
    state.boxes = mergeRealtimeRows(state.boxes, global.caixasCache, tenant);
    state.requests = mergeRealtimeRows(state.requests, global.solicitacoesCache, tenant).filter(isFinancialRequest);
    state.legacySales = mergeRealtimeRows(state.legacySales,global.solicitacoesCache,tenant).filter(isLegacySalesRequest);
    state.users = mergeRealtimeRows(state.users, global.usuariosCache, tenant);
    state.teams = mergeRealtimeRows(state.teams, global.equipesCache, tenant);
    state.summary = realtimeSummary(state.entries);
    state.page = 1;
    applyFilters();
    renderAll();
    setStatus("");
    document.dispatchEvent(new CustomEvent("integro-financeiro-unificado-tempo-real", {
      detail: { period, total: state.entries.length, colecoes: detail.colecoes || [] }
    }));
    return true;
  }

  function applyFilters() {
    const f = state.filters;
    const min = Math.round(Number(f.min || 0) * 100);
    const max = f.max === "" ? Infinity : Math.round(Number(f.max || 0) * 100);
    const term = U().key(f.search);
    state.filtered = state.entries.filter(item => {
      const value = Math.abs(Number(item.valorCentavos || 0));
      if (f.type && U().upper(item.tipoLancamento) !== U().upper(f.type)) return false;
      if (f.nature && U().upper(item.natureza) !== U().upper(f.nature)) return false;
      if (f.status && U().upper(item.statusLancamento || "CONFIRMADO") !== U().upper(f.status)) return false;
      if (f.seller && ![item.vendedorId, item.vendedorAuthUid, item.criadoPorId].map(String).includes(String(f.seller))) return false;
      if (f.team && String(item.equipeId || "") !== String(f.team)) return false;
      if (f.box && String(item.caixaId || "") !== String(f.box)) return false;
      if (f.origin && U().upper(item.origem) !== U().upper(f.origin)) return false;
      if (value < min || value > max) return false;
      if (term && !U().key(JSON.stringify(item)).includes(term)) return false;
      return item.excluido !== true;
    });
    state.filtered.sort((a, b) => {
      if (state.sort === "maior") return Number(b.valorCentavos || 0) - Number(a.valorCentavos || 0);
      if (state.sort === "menor") return Number(a.valorCentavos || 0) - Number(b.valorCentavos || 0);
      return U().dateValue(b).localeCompare(U().dateValue(a));
    });
  }

  function renderAll() {
    renderSummary(); renderApprovals(); renderEntries(); renderBoxes(); renderDivergences(); renderReports(); renderAudit();
  }

  function renderSummary() {
    const view = document.getElementById("finViewResumo"); if (!view) return;
    const summary = state.summary || {};
    const period = currentPeriod();
    const divergent = state.boxes.filter(box => U().upper(box.status) === "DIVERGENTE" || box.regularizacaoSolicitada === true).length;
    const pending = state.requests.filter(item => requestStatus(item) === "PENDENTE").length;
    view.innerHTML = `
      <div class="unified-kpi-grid financeiro-kpis">
        <div class="unified-kpi integro-tone-positive" data-integro-kpi data-integro-tone="positive"><span class="integro-kpi-icon material-symbols-rounded">south_west</span><small>Créditos no período</small><strong>${U().moneyCents(summary.totalCreditosCentavos)}</strong><span>${period.start} a ${period.end}</span></div>
        <div class="unified-kpi integro-tone-negative" data-integro-kpi data-integro-tone="negative"><span class="integro-kpi-icon material-symbols-rounded">north_east</span><small>Débitos no período</small><strong>${U().moneyCents(summary.totalDebitosCentavos)}</strong><span>Saídas oficiais do ledger</span></div>
        <div class="unified-kpi ${Number(summary.saldoCentavos || 0) >= 0 ? "integro-tone-positive" : "integro-tone-negative"}" data-integro-kpi data-integro-tone="${Number(summary.saldoCentavos || 0) >= 0 ? "positive" : "negative"}"><span class="integro-kpi-icon material-symbols-rounded">account_balance_wallet</span><small>Saldo do período</small><strong>${U().moneyCents(summary.saldoCentavos)}</strong><span>Créditos menos débitos</span></div>
        <button class="unified-kpi unified-kpi-button integro-tone-warning" data-integro-kpi data-integro-tone="warning" type="button" onclick="IntegroFinanceiroUnificado.openTab('aprovacoes')"><span class="integro-kpi-icon material-symbols-rounded">task_alt</span><small>Aprovações pendentes</small><strong>${pending}</strong><span>Solicitações financeiras aguardando análise</span></button>
        <div class="unified-kpi integro-tone-negative" data-integro-kpi data-integro-tone="negative"><span class="integro-kpi-icon material-symbols-rounded">warning</span><small>Caixas divergentes</small><strong>${divergent}</strong><span>Exigem análise ou regularização</span></div>
      </div>
      <div class="unified-grid-2">
        <div class="unified-panel"><div class="unified-panel-head"><div><h3>Movimentações por tipo</h3><p>Quantidade e impacto por natureza.</p></div></div>${typeSummaryHtml()}</div>
        <div class="unified-panel"><div class="unified-panel-head"><div><h3>Últimos lançamentos</h3><p>Registros oficiais mais recentes do período.</p></div><button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.openTab('lancamentos')">Ver todos</button></div>${entriesTable(state.filtered.slice(0, 8), false)}</div>
      </div>`;
  }


  function approvalList() {
    const filters = state.approvalFilters;
    const term = U().key(filters.search);
    return state.requests.filter(item => {
      const status = requestStatus(item);
      const type = requestType(item);
      if (filters.status && status !== U().upper(filters.status)) return false;
      if (filters.type && !(filters.type==="GASTO" ? ["GASTO","RETIRADA"].includes(type) : type===U().upper(filters.type))) return false;
      if (filters.seller && ![item.vendedorId, item.vendedorAuthUid, item.criadoPorId, item.usuarioId].map(String).includes(String(filters.seller))) return false;
      if (filters.team && String(item.equipeId || "") !== String(filters.team)) return false;
      if (filters.box && requestBoxId(item) !== String(filters.box)) return false;
      if (term && !U().key(JSON.stringify(item)).includes(term)) return false;
      return item.excluido !== true;
    }).sort((a, b) => {
      const statusA = requestStatus(a) === "PENDENTE" ? 0 : 1;
      const statusB = requestStatus(b) === "PENDENTE" ? 0 : 1;
      return statusA - statusB || U().dateValue(b).localeCompare(U().dateValue(a));
    });
  }

  function approvalTypeClass(type) {
    const value = U().upper(type);
    return value === "INGRESSO" ? "tipo-ingresso" : value === "GASTO" ? "tipo-gasto" : "tipo-retirada";
  }

  async function operationalApprovalCall(payload) {
    const app=global.firebase?.app?.(),call=app?.functions?.("southamerica-east1")?.httpsCallable?.("decidirSolicitacaoFinanceiraV27");
    if(!call)throw Error("Serviço de aprovações indisponível.");
    const result=await call(payload);
    if(!result?.data?.ok)throw Error("O servidor não confirmou a solicitação.");
    return result.data;
  }
  function canSeeLegacySalesApprovals() {
    const role=U().access().perfil;
    return role==="master_local" || (["gerente","supervisor"].includes(role) && (U().can("solicitacoes.aprovar")||canApproveRequests()));
  }
  function canSeeOperationalApprovals() {
    const role=U().access().perfil;
    if(role==="master_local")return true;
    if(!canSeeLegacySalesApprovals())return false;
    // A callable exige uma concessão explícita para travas operacionais.
    // A permissão padrão do cargo não autoriza esta fila específica.
    const p=U().user()?.permissoes||{};
    return p["solicitacoes.aprovar"]===true||p.solicitacoes?.aprovar===true||p.financeiro?.aprovar===true;
  }
  async function renderOperationalApprovals(panel,filters) {
    const scope=context(),tenant=U().tenant();
    const live=()=>panel?.isConnected&&scope===context()&&state.activeTab==="aprovacoes"&&
      document.getElementById("financeiroOperacional")?.classList.contains("active");
    if(!live()||!canSeeOperationalApprovals())return;
    panel.textContent="Consultando travas operacionais…";
    try{
      const result=await operationalApprovalCall({__integroRota:"LISTAR_APROVACOES_OPERACIONAIS_V27",status:filters.status==="CANCELADA"?"TODAS":filters.status||"TODAS"});
      if(!live()||result.clientePlataformaId!==tenant)return;
      const findName=(list,id,fallback)=>{const row=list.find(x=>String(x.authUid||x.id)===String(id));return row?.nome||row?.nomeCompleto||fallback||id;};
      const list=(result.itens||[]).filter(item=>{
        if(filters.status&&item.status!==filters.status || filters.type&&!(filters.type==="VENDA"?["VENDA","QUITACAO"].includes(item.tipo):filters.type==="GASTO"?["GASTO","RETIRADA"].includes(item.tipo):item.tipo===filters.type) || filters.box&&item.caixaId!==filters.box ||
          filters.team&&item.equipeId!==filters.team || filters.seller&&![item.actorUid,item.responsavelUid].includes(filters.seller))return false;
        const q=String(filters.search||"").trim().toLowerCase();
        return !q||[item.tipo,item.detalhes?.clienteNome,item.detalhes?.observacao,findName(state.users,item.actorUid),findName(state.teams,item.equipeId)].some(v=>String(v||"").toLowerCase().includes(q));
      });
      panel.innerHTML=`${list.length?'<div class="unified-card-list">'+list.map(item=>{
        const details=item.detalhes||{},manual=item.status==="PENDENTE"&&!item.propria;
        const reasons=(item.motivos||[]).map(m=>U().esc(m.escopo)+" · limite "+U().moneyCents(m.limiteCentavos)).join(" • ");
        return `<article class="unified-record-card"><div><h4>${U().esc(item.tipo==="QUITACAO"?"Quitação":item.tipo)}</h4><p>${U().esc(findName(state.users,item.actorUid))} · ${U().esc(findName(state.teams,item.equipeId))}</p>
          <p>${U().esc(details.clienteNome||details.clienteId||details.observacao||"")}</p>
          ${details.quantidadeParcelas?`<p>${U().esc(details.quantidadeParcelas)} parcelas · ${U().esc(details.taxaJuros)}% · total ${U().moneyCents(details.valorTotalCentavos||0)} · ${U().esc(details.frequencia)} · primeira cobrança ${U().esc(details.primeiraCobranca)}</p>`:""}
          <p>${reasons}</p><span class="unified-badge ${statusClass(item.status)}">${U().esc(item.status)}</span><p>${U().esc(item.motivoRecusa||"")}</p></div>
          <div class="unified-profile-actions"><strong>${U().moneyCents(item.valorCentavos)}</strong>${manual?`<button type="button" class="success-btn" data-operational-decision="APROVAR" data-request-id="${U().esc(item.id)}">Aprovar</button><button type="button" class="danger-btn" data-operational-decision="REJEITAR" data-request-id="${U().esc(item.id)}">Recusar</button>`:""}</div></article>`;
      }).join("")+"</div>":empty("Nenhuma solicitação por limite para os filtros.")}`;
      if(!list.length&&panel.parentElement?.querySelector(".ig-approval-queue .unified-record-card,[data-legacy-sales-approvals] .unified-record-card"))panel.hidden=true;
      panel.onclick=async event=>{
        const button=event.target.closest?.("[data-operational-decision]");
        if(!button||!live()||button.disabled)return;
        const decisao=button.dataset.operationalDecision,solicitacaoId=button.dataset.requestId;
        const confirmacao=await U().confirmDecision({action:decisao==="APROVAR"?"Aprovar solicitação":"Recusar solicitação",message:decisao==="APROVAR"?"Deseja aprovar a solicitação? A operação será executada após conferência do servidor.":"Deseja recusar a solicitação?",reasonRequired:decisao==="REJEITAR"});
        if(!confirmacao||!live())return;
        const motivo=confirmacao.motivo;
        const lock="operational-approval:"+solicitacaoId;if(state.locks.has(lock))return;state.locks.add(lock);
        button.disabled=true;
        try{
          const response=await operationalApprovalCall({__integroRota:"DECIDIR_APROVACAO_OPERACIONAL_V27",solicitacaoId,decisao,motivo});
          if(!live())return;
          U().notify(response.status==="APROVADA"?"Operação aprovada e confirmada no caixa.":"Solicitação recusada.","ok");
          await load();
        }catch(error){if(live())U().notify(error.message||"Não foi possível decidir a solicitação.","err");}
        finally{state.locks.delete(lock);if(button.isConnected)button.disabled=false;}
      };
    }catch(error){if(live())panel.textContent="Travas operacionais indisponíveis: "+String(error.message||"");}
  }

  function renderLegacySalesApprovals(view,filters){
    if(!canSeeLegacySalesApprovals()||!global.IntegroV27SalesApproval?.open)return;
    const list=state.legacySales.filter(item=>(!filters.type||filters.type==="VENDA")&&
      (!filters.status||requestStatus(item)===filters.status)&&(!filters.box||requestBoxId(item)===filters.box)&&
      (!filters.team||String(item.equipeId||"")===filters.team)&&(!filters.seller||[item.vendedorAuthUid,item.vendedorId,item.solicitanteAuthUid].map(String).includes(filters.seller))&&
      (!filters.search||U().key(JSON.stringify(item)).includes(U().key(filters.search))));
    if(!list.length)return;
    view.insertAdjacentHTML?.("beforeend",`<section class="unified-panel" data-legacy-sales-approvals><div class="unified-card-list">${list.map(item=>`<article class="unified-record-card"><div><h4>${U().esc(item.clienteNome||"Cliente")}</h4><p>${U().esc(userNameByRequest(item))} · ${U().esc(item.equipeNome||item.equipeId||"")}</p><span class="unified-badge ${statusClass(requestStatus(item))}">${U().esc(requestStatus(item))}</span></div><div class="unified-profile-actions"><strong>${U().moneyCents(requestValueCents(item))}</strong><button class="danger-btn" type="button" data-legacy-sale-id="${U().esc(item.id||item.docId)}" data-legacy-decision="REJEITAR">Recusar</button><button class="primary-btn" type="button" data-legacy-sale-id="${U().esc(item.id||item.docId)}" data-legacy-decision="APROVAR">Aprovar</button></div></article>`).join("")}</div></section>`);
    view.querySelector?.("[data-legacy-sales-approvals]")?.addEventListener("click",event=>{
      const b=event.target.closest?.("[data-legacy-sale-id]");
      if(b&&canSeeLegacySalesApprovals())void global.IntegroV27SalesApproval.open(b.dataset.legacySaleId,b.dataset.legacyDecision);
    });
  }

  function renderApprovals() {
    const view = document.getElementById("finViewAprovacoes");
    if (!view) return;
    const list = approvalList();
    const option = (value, label, selected) => `<option value="${U().esc(value)}"${String(selected) === String(value) ? " selected" : ""}>${U().esc(label)}</option>`;
    const filters = state.approvalFilters;
    const tabs=`<nav class="ig-approval-tabs" aria-label="Tipos de solicitação">${[["VENDA","Vendas"],["INGRESSO","Ingressos"],["GASTO","Gastos"]].map(([type,label])=>`<button type="button" data-approval-type="${type}" aria-pressed="${filters.type===type}" class="${filters.type===type?"active":""}">${label}</button>`).join("")}</nav>`;
    const controls = `<details class="ig-approval-filter"><summary>Filtros</summary><div class="unified-filterbar is-wide financeiro-aprovacoes-filtros">
      <input id="finAprBusca" type="search" placeholder="Buscar solicitante, categoria, caixa ou observação" value="${U().esc(filters.search)}" onkeydown="if(event.key==='Enter'){IntegroFinanceiroUnificado.readApprovalFilters()}">
      <input id="finAprStatus" type="hidden" value="PENDENTE"><input id="finAprTipo" type="hidden" value="${U().esc(filters.type)}">
      <select id="finAprCaixa">${option("","Todos os caixas",filters.box)}${state.boxes.map(box => option(box.id, box.vendedorNome || box.nomeVendedor || box.id, filters.box)).join("")}</select>
      <button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.readApprovalFilters()"><span class="material-symbols-rounded">search</span>Buscar</button>
    </div><div class="unified-filterbar is-wide" style="margin-top:10px">
      <select id="finAprVendedor">${option("","Todos os solicitantes",filters.seller)}${state.users.map(user => option(user.id, user.nome || user.nomeCompleto || user.email || user.id, filters.seller)).join("")}</select>
      <select id="finAprEquipe">${option("","Todas as equipes",filters.team)}${state.teams.map(team => option(team.id, team.nome || team.descricao || team.id, filters.team)).join("")}</select>
      <button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.clearApprovalFilters()">Limpar filtros</button>
    </div></details>`;
    const cards = list.length ? `<div class="unified-card-list financeiro-aprovacoes-lista">${list.map(item => {
      const id = item.id || item.docId;
      const type = requestType(item);
      const status = requestStatus(item);
      const box = boxByRequest(item);
      const boxStatus = U().upper(box?.status || box?.statusCaixa || "NÃO LOCALIZADO");
      const category = item.categoriaNome || item.categoria || item.motivo || "Sem categoria";
      const description = item.observacao || item.descricao || item.justificativa || "Sem observação";
      return `<article class="unified-record-card unified-approval-card ${approvalTypeClass(type)}" data-fin-approval-card="${U().esc(id)}">
        <div><div class="unified-approval-title"><span class="material-symbols-rounded">${type === "INGRESSO" ? "add_circle" : type === "GASTO" ? "remove_circle" : "outbound"}</span><div><h4>${U().esc(type)}</h4><p>${U().esc(category)}</p></div></div>
        <div class="unified-record-meta"><span class="unified-badge ${statusClass(status)}">${U().esc(status)}</span><span class="unified-badge">Caixa ${U().esc(boxStatus)}</span></div>
        <p>${U().esc(userNameByRequest(item))} • ${U().esc(item.equipeNome || item.equipeId || "Sem equipe")}</p><p>${U().esc(description)}</p></div>
        <div class="unified-approval-value"><strong>${U().moneyCents(requestValueCents(item))}</strong><small>${U().esc(U().dateLabel(item, false) || "-")}</small>${canApproveRequests()&&status==="PENDENTE"?`<div class="ig-approval-card-actions"><button class="danger-btn" type="button" data-fin-approval-action="reject" data-request-id="${U().esc(id)}">Recusar</button><button class="primary-btn" type="button" data-fin-approval-action="approve" data-request-id="${U().esc(id)}" ${!box||!["ABERTO","REABERTO"].includes(boxStatus)?"disabled title=\"Caixa fechado ou não localizado\"":""}>Aprovar</button></div>`:""}
</div>
      </article>`;
    }).join("")}</div>` : empty("Nenhuma solicitação financeira encontrada para os filtros.");
    view.innerHTML = `${tabs}${controls}<div class="ig-approval-queue">${filters.type==="VENDA"||!list.length&&canSeeOperationalApprovals()?"":cards}</div>`;
    view.onclick=event=>{
      const tab=event.target.closest?.("[data-approval-type]");
      if(tab){state.approvalFilters.type=tab.dataset.approvalType;renderApprovals();return;}
      const button=event.target.closest?.("[data-fin-approval-action]");
      if(!button){const card=event.target.closest?.("[data-fin-approval-card]");if(card)openApproval(card.dataset.finApprovalCard);return;}
      if(button.disabled)return;
      const id=button.dataset.requestId,action=button.dataset.finApprovalAction;
      if(action==="approve")openApproveRequest(id);else if(action==="reject")openRejectRequest(id);else openApproval(id);
    };
    if(canSeeOperationalApprovals()){
      view.insertAdjacentHTML?.("beforeend",'<section class="unified-panel" data-operational-approvals></section>');
      void renderOperationalApprovals(view.querySelector?.("[data-operational-approvals]"),{...filters});
    }
    if(canSeeLegacySalesApprovals())renderLegacySalesApprovals(view,filters);
    if(filters.type==="VENDA"&&!canSeeOperationalApprovals()&&!view.querySelector?.("[data-legacy-sales-approvals]"))view.insertAdjacentHTML?.("beforeend",empty("Nenhuma solicitação de venda pendente."));
  }

  function readApprovalFilters() {
    state.approvalFilters.search = document.getElementById("finAprBusca")?.value || "";
    state.approvalFilters.status = "PENDENTE";
    state.approvalFilters.type = document.getElementById("finAprTipo")?.value || "VENDA";
    state.approvalFilters.box = document.getElementById("finAprCaixa")?.value || "";
    state.approvalFilters.seller = document.getElementById("finAprVendedor")?.value || "";
    state.approvalFilters.team = document.getElementById("finAprEquipe")?.value || "";
    renderApprovals();
  }

  function clearApprovalFilters() {
    state.approvalFilters = { status: "PENDENTE", type: state.approvalFilters.type || "VENDA", seller: "", team: "", box: "", search: "" };
    renderApprovals();
  }

  function openApproval(id) {
    const item = requestById(id);
    if (!item) return;
    const status = requestStatus(item);
    const type = requestType(item);
    const box = boxByRequest(item);
    const boxStatus = U().upper(box?.status || box?.statusCaixa || "NÃO LOCALIZADO");
    const pending = status === "PENDENTE";
    const canDecide = pending && canApproveRequests();
    const canApprove = canDecide && box && ["ABERTO", "REABERTO"].includes(boxStatus);
    const details = {
      tipo: type,
      status,
      categoria: item.categoriaNome || item.categoria || "-",
      valorCentavos: requestValueCents(item),
      solicitante: userNameByRequest(item),
      equipe: item.equipeNome || item.equipeId || "-",
      caixaId: requestBoxId(item) || "-",
      statusCaixa: boxStatus,
      observacao: item.observacao || item.descricao || item.justificativa || "-",
      respostaFinanceiro: item.respostaFinanceiro || item.motivoRecusa || "-"
    };
    const actions = [];
    if (canApprove) actions.push(`<button class="success-btn" type="button" onclick="IntegroFinanceiroUnificado.openApproveRequest('${U().esc(id)}')">Aprovar e lançar</button>`);
    if (canDecide) actions.push(`<button class="danger-btn" type="button" onclick="IntegroFinanceiroUnificado.openRejectRequest('${U().esc(id)}')">Recusar</button>`);
    const warning = pending && !canApprove
      ? `<div class="unified-status show aviso" style="margin-top:14px">${!canApproveRequests() ? "Seu perfil não possui permissão para decidir esta solicitação." : "O caixa precisa estar aberto ou reaberto para a aprovação movimentar o saldo."}</div>`
      : "";
    U().openDrawer(`${type} • ${status}`, id, `${U().detailsHtml(details)}${warning}${actions.length ? `<div class="drawer-actions">${actions.join("")}</div>` : ""}`);
  }

  function openApproveRequest(id) {
    const item = requestById(id);
    if (!item || requestStatus(item) !== "PENDENTE" || !canApproveRequests()) return;
    U().openDrawer("Aprovar solicitação", `${requestType(item)} de ${userNameByRequest(item)}`, `<p>Deseja aprovar a solicitação?</p><div class="unified-form"><label class="full">Resposta ao vendedor <small>(opcional)</small><textarea id="finAprResposta" placeholder="Solicitação aprovada e creditada no caixa.">Solicitação aprovada e creditada no caixa.</textarea></label></div><div class="drawer-actions"><button class="ghost-btn" type="button" onclick="IntegroModuloUtils.closeDrawer()">Não</button><button class="success-btn" type="button" onclick="IntegroFinanceiroUnificado.approveRequest('${U().esc(id)}')">Sim, aprovar</button></div>`);
  }

  async function approveRequest(id) {
    const item = requestById(id);
    const lock = `approve:${id}`;
    if (!item || requestStatus(item) !== "PENDENTE" || !canApproveRequests() || state.locks.has(lock)) return;
    const response = String(document.getElementById("finAprResposta")?.value || "Solicitação aprovada e creditada no caixa.").trim();
    state.locks.add(lock);
    try {
      await service().registrarLancamentoSolicitacaoFinanceiraTransacional({
        solicitacaoId: id,
        clientePlataformaId: U().tenant(),
        usuario: U().user(),
        resposta: response || "Solicitação aprovada e creditada no caixa.",
        permissaoAdministrativa: true,
        origem: "financeiro_unificado"
      });
      U().closeDrawer();
      await load();
      openTab("aprovacoes");
      U().notify("Solicitação aprovada e caixa atualizado.", "ok");
    } catch (error) {
      console.error(error);
      U().notify(error.message || "Não foi possível aprovar a solicitação.", "err");
    } finally { state.locks.delete(lock); }
  }

  function openRejectRequest(id) {
    const item = requestById(id);
    if (!item || requestStatus(item) !== "PENDENTE" || !canApproveRequests()) return;
    U().openDrawer("Recusar solicitação", `${requestType(item)} de ${userNameByRequest(item)}`, `<p>Deseja recusar a solicitação?</p><div class="unified-form"><label class="full">Motivo da recusa<textarea id="finAprMotivoRecusa" placeholder="Explique ao vendedor por que a solicitação foi recusada."></textarea></label></div><div class="drawer-actions"><button class="ghost-btn" type="button" onclick="IntegroModuloUtils.closeDrawer()">Não</button><button class="danger-btn" type="button" onclick="IntegroFinanceiroUnificado.rejectRequest('${U().esc(id)}')">Sim, recusar</button></div>`);
  }

  async function rejectRequest(id) {
    const item = requestById(id);
    const lock = `reject:${id}`;
    if (!item || requestStatus(item) !== "PENDENTE" || !canApproveRequests() || state.locks.has(lock)) return;
    const reason = String(document.getElementById("finAprMotivoRecusa")?.value || "").trim();
    if (!reason) return U().notify("Informe o motivo da recusa.", "err");
    state.locks.add(lock);
    try {
      await service().recusarSolicitacaoFinanceiraTransacional({
        solicitacaoId: id,
        clientePlataformaId: U().tenant(),
        usuario: U().user(),
        motivo: reason,
        permissaoAdministrativa: true,
        origem: "financeiro_unificado"
      });
      U().closeDrawer();
      await load();
      openTab("aprovacoes");
      U().notify("Solicitação recusada e resposta enviada ao vendedor.", "ok");
    } catch (error) {
      console.error(error);
      U().notify(error.message || "Não foi possível recusar a solicitação.", "err");
    } finally { state.locks.delete(lock); }
  }

  function typeSummaryHtml() {
    const list = Object.entries(state.summary?.porTipo || {}).sort((a, b) => (b[1].quantidade || 0) - (a[1].quantidade || 0));
    if (!list.length) return empty("Nenhum lançamento financeiro real encontrado no período.");
    return `<div class="unified-card-list">${list.map(([type, data]) => `<div class="unified-record-card"><div><h4>${U().esc(type)}</h4><p>${data.quantidade || 0} lançamento(s)</p><div class="unified-record-meta"><span class="unified-badge credito">Créditos ${U().moneyCents(data.creditosCentavos)}</span><span class="unified-badge debito">Débitos ${U().moneyCents(data.debitosCentavos)}</span></div></div></div>`).join("")}</div>`;
  }

  function filtersHtml() {
    const types = [...new Set(state.entries.map(item => item.tipoLancamento).filter(Boolean))].sort();
    const origins = [...new Set(state.entries.map(item => item.origem).filter(Boolean))].sort();
    const option = (value, label, selected) => `<option value="${U().esc(value)}"${String(selected) === String(value) ? " selected" : ""}>${U().esc(label)}</option>`;
    return `<div class="unified-filterbar is-wide">
      <input id="finBusca" type="search" placeholder="Buscar movimentação" value="${U().esc(state.filters.search)}" onkeydown="if(event.key==='Enter'){IntegroFinanceiroUnificado.readFilters()}">
      <select id="finTipo"><option value="">Todos os tipos</option>${types.map(v => option(v, v, state.filters.type)).join("")}</select>
      <select id="finNatureza"><option value="">Crédito e débito</option>${option("CREDITO","Crédito",state.filters.nature)}${option("DEBITO","Débito",state.filters.nature)}</select>
      <select id="finOrigem"><option value="">Todas as origens</option>${origins.map(v => option(v, v, state.filters.origin)).join("")}</select>
      <button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.readFilters()"><span class="material-symbols-rounded">search</span>Buscar</button>
    </div>
    <div class="unified-filterbar is-wide" style="margin-top:10px">
      <select id="finCaixa"><option value="">Todos os caixas</option>${state.boxes.map(box => option(box.id, box.vendedorNome || box.nomeVendedor || box.id, state.filters.box)).join("")}</select>
      <select id="finVendedor"><option value="">Todos os responsáveis</option>${state.users.map(user => option(user.id, user.nome || user.email || user.id, state.filters.seller)).join("")}</select>
      <input id="finValorMin" type="number" step="0.01" min="0" placeholder="Valor mínimo" value="${U().esc(state.filters.min)}">
      <input id="finValorMax" type="number" step="0.01" min="0" placeholder="Valor máximo" value="${U().esc(state.filters.max)}">
      <button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.clearFilters()">Limpar</button>
    </div>`;
  }

  function renderEntries() {
    const view = document.getElementById("finViewLancamentos"); if (!view) return;
    const pageItems = state.filtered.slice(0, state.page * state.pageSize);
    view.innerHTML = `<div class="unified-panel fin-movement-list"><div class="unified-panel-head"><div><h3>Movimentações do caixa</h3></div><select aria-label="Ordenação" onchange="IntegroFinanceiroUnificado.setSort(this.value)"><option value="recentes"${state.sort === "recentes" ? " selected" : ""}>Mais recentes</option><option value="maior"${state.sort === "maior" ? " selected" : ""}>Maior valor</option><option value="menor"${state.sort === "menor" ? " selected" : ""}>Menor valor</option></select></div>${filtersHtml()}<div style="margin-top:14px">${entriesTable(pageItems, true)}</div><div class="unified-pagination"><span>${pageItems.length} de ${state.filtered.length} lançamento(s)</span>${pageItems.length < state.filtered.length ? '<button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.loadMore()">Carregar mais</button>' : ""}</div></div>`;
  }

  function entriesTable(list, clickable = true) {
    if (!list.length) return empty("Nenhum lançamento financeiro real encontrado.");
    return `<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Data</th><th>Tipo</th><th>Natureza</th><th>Origem</th><th>Caixa</th><th>Responsável</th><th>Valor</th><th>Status</th></tr></thead><tbody>${list.map(item => `<tr${clickable ? ` onclick="IntegroFinanceiroUnificado.openEntry('${U().esc(item.id || item.lancamentoId)}')"` : ""}><td data-label="Data">${U().esc(U().dateLabel(item, false) || "-")}</td><td data-label="Tipo">${U().esc(item.tipoLancamento || "-")}</td><td data-label="Natureza"><span class="unified-badge ${U().upper(item.natureza) === "CREDITO" ? "credito" : "debito"}">${U().esc(item.natureza || "-")}</span></td><td data-label="Origem">${U().esc(item.origem || item.origemId || "-")}</td><td data-label="Caixa">${U().esc(item.caixaId || "-")}</td><td data-label="Responsável">${U().esc(item.criadoPorNome || item.vendedorNome || item.criadoPorId || "-")}</td><td data-label="Valor"><strong>${U().moneyCents(item.valorCentavos)}</strong></td><td data-label="Status"><span class="unified-badge ${statusClass(item.statusLancamento)}">${U().esc(item.statusLancamento || "CONFIRMADO")}</span></td></tr>`).join("")}</tbody></table></div>`;
  }

  function conferenceAllowed(write=false){
    const p=U().access().perfil;
    return p==="master_local"||["gerente","supervisor"].includes(p)&&U().can("caixas.ver")&&(!write||U().can("caixas.fechar"));
  }
  async function conferenceCall(payload){
    const call=global.firebase?.app?.()?.functions?.("southamerica-east1")?.httpsCallable?.("registrarVendaOperacional");
    if(typeof call!=="function")throw Error("Serviço de conferência indisponível.");
    return (await call({entrada:payload}))?.data;
  }
  const conferenceDrafts=new WeakMap();
  function openConference(){
    if(!conferenceAllowed(true))return;
    const {start,end}=currentPeriod(),user=U().user();
    const boxes=state.boxes.filter(b=>b.excluido!==true&&String(b.dataOperacional||b.dataCaixa||b.data||"")>=start&&String(b.dataOperacional||b.dataCaixa||b.data||"")<=end);
    if(!boxes.length)return U().notify("Nenhum caixa encontrado no período selecionado.","err");
    U().openDrawer("Registrar conferência", "Registro de revisão, sem alterar saldo ou status do caixa.",`<div class="unified-filterbar" style="display:grid;gap:10px"><p>Período: ${U().esc(start)} a ${U().esc(end)} · Responsável: ${U().esc(user.nome||user.nomeCompleto||user.email||"Usuário atual")}</p><fieldset><legend>Caixas revisados</legend>${boxes.map(b=>`<label style="display:flex;gap:8px"><input type="checkbox" data-conference-box value="${U().esc(b.id)}">${U().esc(movementBoxLabel(b))}</label>`).join("")}</fieldset>${[["acertos","Acertos"],["erros","Erros"],["ajustes","Ajustes recomendados"],["pontosAtencao","Pontos de atenção"],["observacoes","Observações"]].map(([key,label])=>`<label>${label}<textarea id="finConference-${key}" maxlength="1200" rows="2"></textarea></label>`).join("")}<small>Não informe senhas, documentos pessoais ou dados bancários. Ajustes acima são observações, não movimentações.</small><label><input id="finConferenceConfirm" type="checkbox"> Confirmo a revisão dos caixas selecionados.</label></div><div class="drawer-actions"><button type="button" class="ghost-btn" onclick="IntegroModuloUtils.closeDrawer()">Cancelar</button><button id="finConferenceSave" type="button" class="primary-btn" onclick="IntegroFinanceiroUnificado.saveConference()">Registrar revisão</button></div><div id="finConferenceStatus" role="status"></div>`);
    const field=document.getElementById("finConference-observacoes");
    if(field)conferenceDrafts.set(field,{scope:context(),start,end,key:"conf_"+(global.crypto?.randomUUID?.()||Date.now()+"_"+Math.random().toString(36).slice(2)),signature:null,busy:false});
  }
  async function saveConference(){
    const field=document.getElementById("finConference-observacoes"),draft=field&&conferenceDrafts.get(field),button=document.getElementById("finConferenceSave"),status=document.getElementById("finConferenceStatus");
    if(!draft||draft.busy||draft.scope!==context()||!conferenceAllowed(true))return;
    const ids=[...new Set(Array.from(document.querySelectorAll("[data-conference-box]:checked"),n=>n.value))].sort();
    const notes=Object.fromEntries(["acertos","erros","ajustes","pontosAtencao","observacoes"].map(k=>[k,String(document.getElementById("finConference-"+k)?.value||"").trim()]));
    if(!ids.length||!Object.values(notes).some(Boolean)||!document.getElementById("finConferenceConfirm")?.checked)return U().notify("Selecione caixas, informe observações e confirme a revisão.","err");
    const signature=JSON.stringify([ids,notes]);
    if(draft.signature&&draft.signature!==signature)return U().notify("Dados da tentativa anterior mudaram. Restaure os dados originais antes de reenviar.","err");
    draft.signature=signature;draft.busy=true;if(button)button.disabled=true;
    try{
      const result=await conferenceCall({acaoConferenciaCaixa:"REGISTRAR",inicio:draft.start,fim:draft.end,caixasIds:ids,operacaoId:draft.key,...notes});
      if(draft.scope!==context()||document.getElementById("finConference-observacoes")!==field)return;
      if(result?.ok!==true||result.quantidade!==ids.length)throw Error("Registro não confirmado.");
      if(status)status.textContent="Revisão registrada com auditoria. Nenhum saldo foi alterado.";draft.finished=true;
    }catch(e){if(draft.scope===context()&&status)status.textContent=e.message||"Revisão não confirmada; tente novamente.";}
    finally{draft.busy=false;if(button)button.disabled=draft.finished===true;}
  }
  async function openConferenceHistory(){
    if(!conferenceAllowed())return;
    const scope=context(),period=currentPeriod();
    U().openDrawer("Histórico de conferências","Consulta em modo leitura.",'<div id="finConferenceHistory" role="status">Consultando revisões…</div>');
    const target=document.getElementById("finConferenceHistory");
    try{
      const result=await conferenceCall({acaoConferenciaCaixa:"LISTAR",inicio:period.start,fim:period.end});
      if(scope!==context()||target!==document.getElementById("finConferenceHistory"))return;
      if(result?.ok!==true||!Array.isArray(result.rows))throw Error("Histórico não confirmado.");
      target.innerHTML=result.rows.length?result.rows.map(r=>`<article class="unified-record-card" style="display:block"><h4>${U().esc([r.equipeNome,r.vendedorNome,r.dataCaixa].filter(Boolean).join(" · "))}</h4><p>${U().esc(r.responsavelNome)} · ${U().esc(r.criadoEmTexto)} · Período ${U().esc(r.periodoInicio)} a ${U().esc(r.periodoFim)}</p>${[["acertos","Acertos"],["erros","Erros"],["ajustes","Ajustes"],["pontosAtencao","Pontos de atenção"],["observacoes","Observações"]].filter(([k])=>r[k]).map(([k,label])=>`<p><strong>${label}:</strong> ${U().esc(r[k])}</p>`).join("")}</article>`).join(""):empty("Nenhuma revisão registrada no período.");
    }catch(e){if(scope===context()&&target)target.textContent=e.message||"Não foi possível consultar as revisões.";}
  }

  function renderBoxes() {
    const view = document.getElementById("finViewCaixas"); if (!view) return;
    const list = state.boxes.slice().sort((a,b) => U().dateValue(b).localeCompare(U().dateValue(a)));
    view.innerHTML = `<div class="unified-panel"><div class="unified-panel-head"><div><h3>Conferência de caixas</h3><p>Leitura oficial e registro auditável de revisão.</p></div><div class="unified-profile-actions">${conferenceAllowed(true)?'<button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.openConference()">Registrar revisão</button>':""}${conferenceAllowed()?'<button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.openConferenceHistory()">Histórico de revisões</button>':""}</div></div>${!list.length ? empty("Nenhum caixa real encontrado.") : `<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Data</th><th>Vendedor</th><th>Equipe</th><th>Status</th><th>Saldo</th><th>Ação</th></tr></thead><tbody>${list.map(box => `<tr onclick="IntegroFinanceiroUnificado.openBox('${U().esc(box.id)}')"><td data-label="Data">${U().esc(box.dataOperacional || box.data || "-")}</td><td data-label="Vendedor">${U().esc(box.vendedorNome || box.nomeVendedor || box.vendedorId || "-")}</td><td data-label="Equipe">${U().esc(box.equipeNome || box.equipeId || "-")}</td><td data-label="Status"><span class="unified-badge ${statusClass(box.status)}">${U().esc(box.status || "-")}</span></td><td data-label="Saldo">${U().moneyCents(box.saldoAtualCentavos || Math.round(Number(box.saldoAtual || 0) * 100))}</td><td data-label="Ação"><button class="ghost-btn" type="button">Diagnosticar</button></td></tr>`).join("")}</tbody></table></div>`}</div>`;
  }

  function divergenceAccepted(box) {
    return U().upper(box.status)==="DIVERGENTE" && box.ativo===false && box.fechado===true &&
      box.divergenciaAceita===true && U().upper(box.statusTratamentoDivergencia)==="ACEITA" && !!box.tratamentoDivergenciaId;
  }
  function divergentBoxes() { return state.boxes.filter(box => !divergenceAccepted(box) && (U().upper(box.status) === "DIVERGENTE" || box.regularizacaoSolicitada === true)); }
  function canAcceptDivergence() {
    return U().access().perfil==="master_local" || (["gerente","supervisor","financeiro"].includes(U().access().perfil) &&
      ["podeTratarDivergencia","podeAceitarDivergencia","podeAceitarDivergenciaFinanceira"].some(can));
  }
  function canAcceptBox(box) {
    return canAcceptDivergence() && U().upper(box.status)==="DIVERGENTE" &&
      box.ativo===false && box.fechado===true && !box.regularizacaoFinanceiraId &&
      !box.regularizacaoSolicitada && !box.tratamentoDivergenciaId && !divergenceAccepted(box);
  }
  function renderDivergences() {
    const view = document.getElementById("finViewDivergencias"); if (!view) return;
    const list = divergentBoxes();
    view.innerHTML = `<div class="unified-panel"><div class="unified-panel-head"><div><h3>Divergências</h3><p>Caixas divergentes ou com regularização solicitada.</p></div></div>${!list.length ? empty("Nenhuma divergência real encontrada.") : `<div class="unified-card-list">${list.map(box => `<article class="unified-record-card"><div><h4>${U().esc(box.vendedorNome || box.id)}</h4><p>${U().esc(box.dataOperacional || "-")} • ${U().esc(box.equipeNome || box.equipeId || "Sem equipe")}</p><div class="unified-record-meta"><span class="unified-badge aviso">${U().esc(box.status || "DIVERGENTE")}</span>${box.regularizacaoSolicitada ? '<span class="unified-badge aviso">Regularização solicitada</span>' : ""}</div></div><div class="unified-profile-actions"><button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.openBox('${U().esc(box.id)}')">Diagnosticar</button>${can("regularizar") ? `<button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.regularize('${U().esc(box.id)}')">Regularizar</button>` : ""}${canAcceptBox(box)?`<button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.openAcceptDivergence('${U().esc(box.id)}')">Aceitar divergência</button>`:""}</div></article>`).join("")}</div>`}</div>`;
  }

  const movementReportTypes = ["INGRESSO", "GASTO", "RETIRADA"];
  function movementReportData() {
    const period=currentPeriod();
    if(!state.reportReady||state.reportContext!==context()||!canViewModule()||state.reportPeriod?.start!==period.start||state.reportPeriod?.end!==period.end)return null;
    const selected=state.movementReportBox;
    const byBox=new Map(),totals={INGRESSO:0,GASTO:0,RETIRADA:0},rows=[],excluded=[];
    const seen=new Set();
    for(const item of state.entries){
      const type=U().upper(item.tipoLancamento),id=String(item.id||item.lancamentoId||""),box=String(item.caixaId||"");
      if(!movementReportTypes.includes(type)||item.excluido===true||(selected&&box!==selected)||!id||seen.has(id))continue;
      seen.add(id);
      const status=U().upper(item.statusLancamento||""),nature=U().upper(item.natureza),value=item.valorCentavos;
      if(status!=="CONFIRMADO"||!box||!Number.isSafeInteger(value)||value<0||nature!==(type==="INGRESSO"?"CREDITO":"DEBITO")||!Number.isSafeInteger(totals[type]+value)){excluded.push(item);continue;}
      totals[type]+=value;rows.push(item);
      const group=byBox.get(box)||{id:box,INGRESSO:0,GASTO:0,RETIRADA:0,count:0};
      group[type]+=value;group.count++;byBox.set(box,group);
    }
    return {period,selected,totals,rows,excluded,groups:[...byBox.values()]};
  }
  function selectMovementReportBox(id) {
    state.movementReportBox=String(id||"");renderReports();
  }
  function renderReports() {
    const view = document.getElementById("finViewRelatorios"); if (!view) return;
    const report=movementReportData();
    if(!report){view.innerHTML=empty("Atualize a consulta para confirmar as movimentações do período.");return;}
    const labels={INGRESSO:"Ingressos",GASTO:"Gastos",RETIRADA:"Retiros"};
    const tone={INGRESSO:"#16a34a",GASTO:"#ef4444",RETIRADA:"#f59e0b"};
    const {totals,rows,groups,excluded,selected}=report;
    const boxLabels=new Map(state.boxes.map(b=>[String(b.id),movementBoxLabel(b)]));
    for(const item of state.entries)if(movementReportTypes.includes(U().upper(item.tipoLancamento))&&item.caixaId&&!boxLabels.has(String(item.caixaId)))boxLabels.set(String(item.caixaId),String(item.caixaId));
    if(selected&&!boxLabels.has(selected))boxLabels.set(selected,selected);
    const total=totals.INGRESSO-totals.GASTO-totals.RETIRADA;
    const cards=movementReportTypes.map(t=>`<article class="unified-record-card fin-movement-kpi" data-fin-movement-tone="${t}" style="--fin-movement-tone:${tone[t]}"><div><h4>${labels[t]}</h4><strong>${U().moneyCents(totals[t])}</strong></div></article>`).join("");
    const reportGroups=groups.map(g=>`<article class="unified-record-card"><div><h4>${U().esc(boxLabels.get(g.id)||g.id)}</h4><p>${g.count} movimentação(ões) confirmada(s)</p><div class="unified-record-meta">${movementReportTypes.map(t=>`<span>${labels[t]}: <strong>${U().moneyCents(g[t])}</strong></span>`).join("")}</div><p>Resultado líquido: <strong>${U().moneyCents(g.INGRESSO-g.GASTO-g.RETIRADA)}</strong></p></div></article>`).join("");
    view.innerHTML=`<div class="unified-panel fin-movement-report"><div class="unified-panel-head fin-movement-report-head"><div><h3>Relatório de movimentações</h3><p>${U().esc(report.period.start.split("-").reverse().join("/"))} a ${U().esc(report.period.end.split("-").reverse().join("/"))} · Confirmados</p></div><div class="fin-movement-report-toolbar"><button class="ghost-btn fin-movement-export" type="button" aria-label="Exportar CSV" title="Exportar CSV" onclick="IntegroFinanceiroUnificado.exportMovementCsv()"><span class="material-symbols-rounded" aria-hidden="true">download</span><span>Exportar CSV</span></button><div class="unified-filterbar"><label>Caixa<select aria-label="Caixa do relatório" onchange="IntegroFinanceiroUnificado.selectMovementReportBox(this.value)"><option value="">Todos os caixas (consolidado)</option>${[...boxLabels].map(([id,label])=>`<option value="${U().esc(id)}"${selected===id?" selected":""}>${U().esc(label)}</option>`).join("")}</select></label></div></div></div><div class="unified-card-list fin-movement-report-kpis">${cards}<article class="unified-record-card fin-movement-kpi" data-fin-movement-tone="LIQUIDO"><div><h4>Resultado líquido das movimentações</h4><strong>${U().moneyCents(total)}</strong><small>Não representa o saldo total de caixa.</small></div></article></div><h3>Totais por caixa</h3>${reportGroups||empty("Nenhuma movimentação confirmada neste recorte.")}<h3>Detalhamento confirmado</h3>${entriesTable(rows,true)}${excluded.length?`<details><summary>${excluded.length} registro(s) não incluído(s): pendentes, cancelados, estornados ou inconsistentes</summary>${entriesTable(excluded,true)}</details>`:""}</div>`;
  }
  function exportMovementCsv() {
    const report=movementReportData();
    if(!report)return false;
    const escapeCsv=value=>`"${String(value??"").replace(/^[\s]*([=+@-])/u,"'$1").replace(/"/g,'""')}"`;
    const header=["data","tipo","caixa","categoria","valorCentavos","status","incluidoNosTotais"];
    const rows=[...report.rows.map(r=>[r,true]),...report.excluded.map(r=>[r,false])].map(([r,included])=>[r.dataOperacional||"",r.tipoLancamento,r.caixaId,r.categoriaNome||r.categoriaId,r.valorCentavos,r.statusLancamento,included?"SIM":"NAO"].map(escapeCsv).join(";"));
    const blob=new Blob([[header.join(";"),...rows].join("\n")],{type:"text/csv;charset=utf-8"});
    const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download=`integro-movimentacoes-${report.period.start}-${report.period.end}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);return true;
  }

  function renderAudit() {
    const view = document.getElementById("finViewAuditoria"); if (!view) return;
    const list = state.entries.filter(item => item.statusLancamento === "ESTORNADO" || item.tipoLancamento === "ESTORNO" || item.tipoLancamento === "REGULARIZACAO" || item.tipoLancamento === "DIVERGENCIA_ACEITA");
    view.innerHTML = `<div class="unified-panel"><div class="unified-panel-head"><div><h3>Auditoria financeira</h3><p>Estornos, regularizações e divergências aceitas.</p></div></div>${entriesTable(list, true)}</div>`;
  }

  function empty(message) { return `<div class="unified-empty"><div><span class="material-symbols-rounded">manage_search</span><strong>${U().esc(message)}</strong></div></div>`; }

  function syncOperationalTabs(tab) {
    const master = U()?.access?.()?.perfil === "master_local";
    const related = ["caixas","divergencias"].includes(tab) ? ["caixas","divergencias"]
      : ["relatorios","resumo"].includes(tab) ? ["relatorios","resumo"] : [tab];
    const nav = root()?.querySelector?.("nav.unified-profile-tabs");
    if (!nav) return;
    // Master Local: somente subáreas da seção atual, sem atalhos duplicados.
    // Outros perfis conservam exatamente suas abas e acessos anteriores.
    nav.hidden = tab==="aprovacoes" || master && related.length === 1;
    nav.dataset.finContextual = String(master && related.length > 1);
    nav.querySelectorAll("[data-fin-tab]").forEach(button => {
      button.hidden = master && !related.includes(button.dataset.finTab);
    });
    if (master && document.getElementById("financeiroOperacional")?.classList.contains("active")) {
      global.IntegroNavegacaoUnificada?.ativarItem?.(tab === "aprovacoes" ? "operacao" : tab === "auditoria" ? "auditoria" : ["caixas","divergencias"].includes(tab) ? "operacao" : "movimentacoes");
    }
  }

  function openTab(tab) {
    state.activeTab = tab;
    const approvals=tab==="aprovacoes";
    const heading=document.getElementById("finOperationalTitle");if(heading)heading.textContent=approvals?"Aprovações":tab==="lancamentos"?"Movimentações":"Caixa Operacional";
    const screen=document.getElementById("financeiroOperacional");if(screen?.dataset)screen.dataset.finActiveTab=tab;
    for(const id of ["finOperationalPeriod","finOperationalRefresh"]){const el=document.getElementById(id);if(el)el.hidden=approvals;}
    const novo=document.getElementById("finNovoLancamento");if(novo)novo.hidden=approvals||!canManageMovements();
    const bulkButton=document.getElementById("finBulkLancamento");if(bulkButton)bulkButton.hidden=tab!=="lancamentos"||!canManageMovements();
    syncOperationalTabs(tab);
    if(typeof CustomEvent==="function")document.dispatchEvent?.(new CustomEvent("integro-financeiro-aba-alterada"));
    document.querySelectorAll("[data-fin-tab]").forEach(button => button.classList.toggle("active", button.dataset.finTab === tab));
    document.querySelectorAll("[data-fin-view]").forEach(view => { view.hidden = view.dataset.finView !== tab; });
    if (tab === "aprovacoes") renderApprovals();
    if (tab === "lancamentos") renderEntries();
    if (tab === "caixas") renderBoxes();
    if (tab === "relatorios") renderReports();
  }
  function setPeriod(period) {
    state.period = period;
    state.reportReady = false;
    if (period !== "custom") {
      const range=currentPeriod();
      const de=document.getElementById("finDataInicio"),ate=document.getElementById("finDataFim");
      if(de)de.value=range.start;if(ate)ate.value=range.end;
      return load();
    }
  }
  function applyCustomPeriod() {
    const start = document.getElementById("finDataInicio")?.value || "";
    const end = document.getElementById("finDataFim")?.value || "";
    if (!start || !end || start > end) {
      setStatus("A data inicial deve ser anterior ou igual à data final.", "err");
      return false;
    }
    state.period="custom";state.reportReady=false;
    state.start = start; state.end = end;
    return load();
  }
  function readFilters() {
    state.filters.search = document.getElementById("finBusca")?.value || "";
    state.filters.type = document.getElementById("finTipo")?.value || "";
    state.filters.nature = document.getElementById("finNatureza")?.value || "";
    state.filters.origin = document.getElementById("finOrigem")?.value || "";
    state.filters.box = document.getElementById("finCaixa")?.value || "";
    state.filters.seller = document.getElementById("finVendedor")?.value || "";
    state.filters.min = document.getElementById("finValorMin")?.value || "";
    state.filters.max = document.getElementById("finValorMax")?.value || "";
    state.page = 1; applyFilters(); renderEntries();
  }
  function clearFilters() { Object.keys(state.filters).forEach(key => state.filters[key] = ""); state.page = 1; applyFilters(); renderEntries(); }
  function setSort(sort) { state.sort = sort; applyFilters(); renderEntries(); }
  function loadMore() { state.page++; renderEntries(); }

  function entryById(id) { return state.entries.find(item => String(item.id || item.lancamentoId) === String(id)); }

  function openEntry(id) {
    const item = entryById(id); if (!item) return;
    const itemId = item.id || item.lancamentoId;
    const status = U().upper(item.statusLancamento || "CONFIRMADO");
    const type = U().upper(item.tipoLancamento);
    const box = state.boxes.find(current => String(current.id) === String(item.caixaId));
    const openBox = box && ["ABERTO", "REABERTO"].includes(U().upper(box.status || box.statusCaixa));
    const editable = canManageMovements() && openBox && status === "CONFIRMADO" && ["INGRESSO", "GASTO", "RETIRADA"].includes(type);
    const canReverse = canReverseLedger() && type !== "ESTORNO" && !["ESTORNADO", "CANCELADO"].includes(status);
    const actions = [];
    if (editable) {
      actions.push(`<button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.openEditMovement('${U().esc(itemId)}')">Editar</button>`);
      actions.push(`<button class="danger-btn" type="button" onclick="IntegroFinanceiroUnificado.deleteMovement('${U().esc(itemId)}')">Excluir</button>`);
    }
    if (correctionTargets(item).length) actions.push(`<button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.openCorrectDestination('${U().esc(itemId)}')">Corrigir caixa de destino</button>`);
    if (canReverse) actions.push(`<button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.reverse('${U().esc(itemId)}')">Estornar lançamento</button>`);
    const closedHint = canManageMovements() && !openBox && ["INGRESSO", "GASTO", "RETIRADA"].includes(type) && status === "CONFIRMADO"
      ? '<div class="unified-status show aviso" style="margin-top:14px">Reabra o caixa para editar ou excluir este lançamento. Em caixa fechado, utilize estorno ou regularização.</div>'
      : "";
    U().openDrawer(item.tipoLancamento || "Lançamento", itemId || "", `${U().detailsHtml(item)}${closedHint}${actions.length ? `<div class="drawer-actions">${actions.join("")}</div>` : ""}`);
  }

  function correctionBalance(box) {
    return Number.isSafeInteger(box?.saldoAtualCentavos) ? box.saldoAtualCentavos : null;
  }
  function correctionTargets(item) {
    if (!item || U().access().perfil !== "master_local" ||
        U().upper(item.tipoLancamento) !== "INGRESSO" || U().upper(item.natureza) !== "CREDITO" ||
        U().upper(item.origem) !== "INGRESSO" || U().upper(item.criadoPorCargo) !== "MASTER_LOCAL" ||
        U().upper(item.statusLancamento) !== "CONFIRMADO" || item.metadados?.solicitacaoId ||
        item.solicitacaoId || item.estornoId || item.correcaoDestinoId ||
        !Number.isSafeInteger(item.valorCentavos) || item.valorCentavos <= 0) return [];
    const boxes = openBoxes(), origin = boxes.find(b => String(b.id) === String(item.caixaId));
    const owner = b => String(b.vendedorAuthUid || b.vendedorUid || b.vendedorId || "");
    const day = b => String(b.dataOperacional || b.dataCaixa || "");
    if (!origin || correctionBalance(origin) === null || correctionBalance(origin) < item.valorCentavos ||
        day(origin) !== String(item.dataOperacional) || !owner(origin)) return [];
    return boxes.filter(b => String(b.id) !== String(origin.id) && String(b.clientePlataformaId) === String(U().tenant()) &&
      owner(b) && owner(b) !== owner(origin) && day(b) === day(origin) && correctionBalance(b) !== null);
  }

  function openCorrectDestination(id) {
    const item = entryById(id), targets = correctionTargets(item);
    if (!targets.length) return U().notify("Não há outro caixa aberto na mesma data para corrigir este ingresso.", "err");
    const origin = state.boxes.find(b => String(b.id) === String(item.caixaId));
    U().openDrawer("Corrigir caixa de destino", U().moneyCents(item.valorCentavos),
      `<div class="unified-status show aviso">O ingresso original será estornado e creditado no caixa correto, sem novo aporte.</div>
      <div class="unified-filterbar" style="display:grid;grid-template-columns:1fr;gap:12px">
        <label>Caixa de origem<strong>${U().esc(movementBoxLabel(origin))}</strong></label>
        <label>Caixa correto<select id="finCorrectBox" onchange="IntegroFinanceiroUnificado.previewDestination('${U().esc(id)}')"><option value="">Selecione o vendedor</option>${targets.map(b => `<option value="${U().esc(b.id)}">${U().esc(movementBoxLabel(b))}</option>`).join("")}</select></label>
        <label>Motivo da correção<textarea id="finCorrectReason" rows="3" maxlength="500" placeholder="Informe por que o ingresso foi lançado no caixa errado"></textarea></label>
        <p id="finCorrectPreview" role="status">Escolha o caixa correto para conferir os saldos.</p>
        <label><input type="checkbox" id="finCorrectConfirm"> Confirmo a correção integral deste ingresso, sem registrar dinheiro novo.</label>
      </div><div class="drawer-actions"><button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.openEntry('${U().esc(id)}')">Voltar</button><button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.correctDestination('${U().esc(id)}')">Confirmar correção</button></div>`);
  }

  function previewDestination(id) {
    const item = entryById(id), origin = item && state.boxes.find(b => String(b.id) === String(item.caixaId));
    const target = correctionTargets(item).find(b => String(b.id) === document.getElementById("finCorrectBox")?.value);
    const preview = document.getElementById("finCorrectPreview"), confirm = document.getElementById("finCorrectConfirm");
    if (confirm) confirm.checked = false;
    if (preview) preview.textContent = target ?
      `${movementBoxLabel(origin)}: ${U().moneyCents(correctionBalance(origin))} → ${U().moneyCents(correctionBalance(origin)-item.valorCentavos)}. ${movementBoxLabel(target)}: ${U().moneyCents(correctionBalance(target))} → ${U().moneyCents(correctionBalance(target)+item.valorCentavos)}.` :
      "Escolha o caixa correto para conferir os saldos.";
  }

  async function correctDestination(id) {
    const item = entryById(id), origin = item && state.boxes.find(b => String(b.id) === String(item.caixaId));
    const target = correctionTargets(item).find(b => String(b.id) === document.getElementById("finCorrectBox")?.value);
    const motivo = String(document.getElementById("finCorrectReason")?.value || "").trim(), lock = `correct:${id}`;
    if (!item || !origin || !target || motivo.length < 5 || !document.getElementById("finCorrectConfirm")?.checked)
      return U().notify("Selecione o caixa correto, informe o motivo e confirme os saldos.", "err");
    if (state.locks.has(lock)) return;
    state.locks.add(lock);
    try {
      await service().corrigirDestinoIngresso({lancamentoOriginalId:id,caixaDestinoId:target.id,valorCentavos:item.valorCentavos,motivo,
        saldoOrigemEsperadoCentavos:correctionBalance(origin),saldoDestinoEsperadoCentavos:correctionBalance(target)});
      global.IntegroDataRuntime?.invalidar?.("caixas");
      global.IntegroDataRuntime?.invalidar?.("lancamentos_financeiros");
      U().closeDrawer(); await load(); U().notify("Destino corrigido. Os dois caixas e a auditoria foram atualizados.", "ok");
    } catch (error) { U().notify(error.message || "Não foi possível corrigir o destino. Atualize antes de repetir.", "err"); }
    finally { state.locks.delete(lock); }
  }

  function updateMovementCategories() {
    const type = document.getElementById("finMovTipo")?.value || "";
    const select = document.getElementById("finMovCategoria");
    if (!select) return;
    const selected = select.dataset.selected || select.value || "";
    const categories = categoriesForType(type);
    select.disabled = !type || categories.length === 0;
    select.innerHTML = !type
      ? '<option value="">Selecione primeiro o tipo</option>'
      : categories.length
        ? `<option value="">Selecione a categoria</option>${categories.map(category => `<option value="${U().esc(category.id)}"${String(category.id) === String(selected) ? " selected" : ""}>${U().esc(categoryName(category))}</option>`).join("")}`
        : '<option value="">Nenhuma categoria configurada</option>';
    select.dataset.selected = "";
  }

  function openNewMovement(preset = {}) {
    if (!canManageMovements()) return U().notify("Usuário sem permissão para criar lançamentos.", "err");
    if (!openBoxes().length) return U().notify("Não existe caixa aberto ou reaberto para receber o lançamento.", "err");
    U().openDrawer("Novo lançamento", "O lançamento válido impactará automaticamente o caixa selecionado.", movementFormHtml(null, preset || {}));
    setTimeout(updateMovementCategories, 0);
  }

  const bulkDrafts = new WeakMap();
  function openBulkMovement() {
    if (!canManageMovements()) return U().notify("Usuário sem permissão para criar lançamentos.", "err");
    if (!openBoxes().length) return U().notify("Não existe caixa aberto ou reaberto.", "err");
    U().openDrawer("Movimentações em lote", "Mesmo valor integral em cada caixa; revise antes de confirmar.", movementFormHtml(null,{bulk:true}));
    setTimeout(updateMovementCategories,0);
  }
  function bulkInput() {
    const field=document.getElementById("finMovValor"),select=document.getElementById("finMovCaixa");
    const ids=[...new Set(Array.from(select?.selectedOptions||[],o=>String(o.value)))];
    const type=U().upper(document.getElementById("finMovTipo")?.value||"");
    const categoryId=document.getElementById("finMovCategoria")?.value||"";
    const category=categoriesForType(type).find(c=>String(c.id)===categoryId);
    const valueCents=parseMoney(field?.value),observation=String(document.getElementById("finMovObservacao")?.value||"").trim();
    if(!field||!ids.length||!["INGRESSO","GASTO","RETIRADA"].includes(type)||!category||valueCents<=0||!Number.isSafeInteger(valueCents*ids.length))throw Error("Selecione caixas, tipo, categoria e valor por caixa válidos.");
    const boxes=ids.map(id=>openBoxes().find(b=>String(b.id)===id));
    if(boxes.some(b=>!b||b.clientePlataformaId&&b.clientePlataformaId!==U().tenant()))throw Error("Selecione somente caixas abertos da empresa atual.");
    const signature=JSON.stringify([context(),ids,type,categoryId,valueCents,observation]);
    return {field,ids,boxes,type,categoryId,category,valueCents,observation,signature};
  }
  function reviewBulkMovement() {
    if(!canManageMovements())return;
    try{
      const draft=bulkInput(),prior=bulkDrafts.get(draft.field);
      if(prior?.started)return;
      draft.scope=context();draft.results=new Map();draft.started=false;draft.busy=false;
      draft.operations=new Map(draft.ids.map(id=>[id,movementOperation(draft.field,{clientePlataformaId:U().tenant(),caixaId:id,tipoLancamento:draft.type,categoriaId:draft.categoryId,valorCentavos:draft.valueCents,observacao:draft.observation})]));
      bulkDrafts.set(draft.field,draft);
      const preview=document.getElementById("finBulkPreview");
      preview.innerHTML=`<div class="unified-panel"><h3>Confira antes de lançar</h3><p>${U().esc(draft.type)} · ${U().esc(categoryName(draft.category))} · ${U().moneyCents(draft.valueCents)} por caixa</p><ul>${draft.boxes.map(b=>`<li>${U().esc(movementBoxLabel(b))}</li>`).join("")}</ul><strong>${draft.ids.length} caixas · Total ${U().moneyCents(draft.valueCents*draft.ids.length)}</strong><label><input id="finBulkAccepted" type="checkbox"> Confirmo os caixas e valores acima.</label></div>`;
      document.getElementById("finBulkConfirm").hidden=false;
    }catch(e){U().notify(e.message,"err");}
  }
  async function confirmBulkMovement(){
    const field=document.getElementById("finMovValor"),draft=field&&bulkDrafts.get(field),button=document.getElementById("finBulkConfirm");
    if(!draft||draft.busy||state.locks.has("bulk-movement")||!canManageMovements()||draft.scope!==context())return;
    if(!draft.started){
      try{if(bulkInput().signature!==draft.signature||document.getElementById("finBulkAccepted")?.checked!==true)throw Error("Revise e confirme os dados atualizados do lote.");}catch(e){return U().notify(e.message,"err");}
    }
    draft.started=true;draft.busy=true;state.locks.add("bulk-movement");if(button)button.disabled=true;const close=document.getElementById("finBulkClose");if(close)close.disabled=true;
    for(const id of ["finMovCaixa","finMovTipo","finMovCategoria","finMovValor","finMovObservacao","finBulkReview","finBulkAccepted"]){const el=document.getElementById(id);if(el)el.disabled=true;}
    try{
      for(const box of draft.boxes){
        const id=String(box.id),prior=draft.results.get(id);
        if(prior?.confirmed)continue;
        if(context()!==draft.scope||!canManageMovements()||document.getElementById("finMovValor")!==field)break;
        const operation=draft.operations.get(id);
        try{
          const result=await service().criarLancamentoFinanceiroTransacional({clientePlataformaId:U().tenant(),caixaId:id,vendedorId:box.vendedorId||box.usuarioId||"",vendedorAuthUid:box.vendedorAuthUid||box.vendedorUid||"",equipeId:box.equipeId||"",tipoLancamento:draft.type,natureza:draft.type==="INGRESSO"?"CREDITO":"DEBITO",valorCentavos:draft.valueCents,categoriaId:draft.categoryId,categoriaNome:categoryName(draft.category),categoriaTipo:categoryType(draft.category)||draft.type,observacao:draft.observation,descricao:draft.observation||draft.type+" administrativo",usuario:U().user(),permissaoAdministrativa:true,origem:"LANCAMENTO_ADMINISTRATIVO",origemId:operation,operacaoId:operation});
          if(result?.ok!==true&&result?.modo!=="IDEMPOTENTE"&&!result?.lancamentoId&&result?.pendente!==true)throw Error("Resposta não confirmada.");
          draft.results.set(id,{confirmed:true,status:result.pendente===true?"Pendente de aprovação · sem movimentação":"Lançamento confirmado"});
        }catch(e){draft.results.set(id,{confirmed:false,status:"Não confirmado · "+(e.message||"confira e tente novamente")});}
      }
      if(context()!==draft.scope||document.getElementById("finMovValor")!==field)return;
      const output=document.getElementById("finBulkResults");
      const success=[...draft.results.values()].filter(r=>r.confirmed).length;
      output.innerHTML=`<h3>Resultado por caixa</h3><ul>${draft.boxes.map(box=>`<li><strong>${U().esc(movementBoxLabel(box))}</strong> · ${U().esc(draft.results.get(String(box.id))?.status||"Não enviado")}</li>`).join("")}</ul><p>${success} de ${draft.ids.length} respostas confirmadas. ${success===draft.ids.length?"Confira o estado de cada lançamento.":"Lote incompleto; repita somente os não confirmados usando a mesma operação."}</p>`;
      if(button){button.hidden=success===draft.ids.length;button.textContent="Tentar não confirmados";}
      await load();
    }finally{draft.busy=false;state.locks.delete("bulk-movement");if(button)button.disabled=false;if(close)close.disabled=false;}
  }

  function openEditMovement(id) {
    const item = entryById(id);
    if (!item || !canManageMovements()) return;
    const box = state.boxes.find(current => String(current.id) === String(item.caixaId));
    if (!box || !["ABERTO", "REABERTO"].includes(U().upper(box.status || box.statusCaixa))) return U().notify("Reabra o caixa antes de editar o lançamento.", "err");
    U().openDrawer("Editar lançamento", "A correção preserva o lançamento original na auditoria.", movementFormHtml(item));
    setTimeout(updateMovementCategories, 0);
  }

  function parseMoney(value) {
    const text = String(value || "").trim();
    let normalized;
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text)) {
      normalized = text.replace(/\./g, "").replace(",", ".");
    } else if (/^\d+(?:[,.]\d{1,2})?$/.test(text)) {
      normalized = text.replace(",", ".");
    } else {
      return 0;
    }
    const [whole, fraction = ""] = normalized.split(".");
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    return Number.isSafeInteger(cents) ? cents : 0;
  }

  // A repeated submission from the same drawer must reuse its transaction key.
  // Keep the key with the form rather than the cash box: a new drawer is a new intent.
  const movementAttempts = new WeakMap();
  function movementOperation(field, payload) {
    const signature = JSON.stringify([payload.clientePlataformaId, payload.caixaId,
      payload.tipoLancamento, payload.categoriaId, payload.valorCentavos, payload.observacao]);
    let attempts = movementAttempts.get(field);
    if (!attempts) {
      attempts = new Map();
      movementAttempts.set(field, attempts);
    }
    if (!attempts.has(signature)) {
      const unique = global.crypto?.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
      attempts.set(signature, `mov_admin_${unique}`);
    }
    return attempts.get(signature);
  }

  async function saveMovement(editingId = "") {
    if (!canManageMovements()) return U().notify("Usuário sem permissão para esta operação.", "err");
    const boxId = document.getElementById("finMovCaixa")?.value || entryById(editingId)?.caixaId || "";
    const type = U().upper(document.getElementById("finMovTipo")?.value || "");
    const categoryId = document.getElementById("finMovCategoria")?.value || "";
    const category = categoriesForType(type).find(item => String(item.id) === String(categoryId));
    const amountField = document.getElementById("finMovValor");
    const valueCents = parseMoney(amountField?.value);
    const observation = String(document.getElementById("finMovObservacao")?.value || "").trim();
    const editReason = String(document.getElementById("finMovMotivoEdicao")?.value || "").trim();
    if (!boxId || !["INGRESSO", "GASTO", "RETIRADA"].includes(type) || !category) return U().notify("Selecione o caixa, o tipo e uma categoria válida.", "err");
    if (valueCents <= 0) return U().notify("Informe um valor positivo, com até duas casas decimais.", "err");
    if (editingId && !editReason) return U().notify("Informe o motivo da edição.", "err");
    const box = openBoxes().find(item => String(item.id) === String(boxId));
    if (!box) return U().notify("O caixa precisa estar ativo, aberto ou reaberto.", "err");
    const lock = `${editingId ? "edit" : "new"}:${editingId || boxId}`;
    if (state.locks.has(lock)) return;
    state.locks.add(lock);
    try {
      const common = {
        clientePlataformaId: U().tenant(),
        caixaId: boxId,
        vendedorId: box.vendedorId || box.usuarioId || "",
        vendedorAuthUid: box.vendedorAuthUid || box.vendedorUid || "",
        equipeId: box.equipeId || "",
        tipoLancamento: type,
        natureza: type === "INGRESSO" ? "CREDITO" : "DEBITO",
        valorCentavos: valueCents,
        categoriaId: categoryId,
        categoriaNome: categoryName(category),
        categoriaTipo: categoryType(category) || type,
        observacao: observation,
        descricao: observation || `${type} administrativo`,
        usuario: U().user(),
        permissaoAdministrativa: true,
        metadados: { categoriaId: categoryId, categoriaNome: categoryName(category), categoriaTipo: categoryType(category) || type, origemTela: "financeiro_unificado" }
      };
      if (editingId) {
        const result=await service().editarLancamentoFinanceiroAdministrativoTransacional({ ...common, lancamentoId: editingId, motivoEdicao: editReason, operacaoId: `edicao_${editingId}` });
        U().notify(result?.pendente?"Correção enviada para aprovação. Nenhum valor foi alterado.":"Lançamento corrigido com auditoria preservada.", "ok");
      } else {
        const originId = movementOperation(amountField, common);
        const result=await service().criarLancamentoFinanceiroTransacional({ ...common, origem: "LANCAMENTO_ADMINISTRATIVO", origemId: originId, operacaoId: originId });
        U().notify(result?.pendente===true?"Gasto encaminhado para aprovação. Nenhum valor foi descontado do caixa.":"Lançamento criado e caixa atualizado.", "ok");
      }
      U().closeDrawer();
      await load();
    } catch (error) {
      console.error(error);
      U().notify(error.message || "Não foi possível salvar o lançamento.", "err");
    } finally { state.locks.delete(lock); }
  }

  async function deleteMovement(id) {
    const item = entryById(id);
    if (!item || !canManageMovements()) return;
    const reason = String(global.prompt?.("Informe o motivo da exclusão:", "Lançamento administrativo incorreto") || "").trim();
    if (!reason) return;
    const lock = `delete:${id}`;
    if (state.locks.has(lock)) return;
    state.locks.add(lock);
    try {
      await service().cancelarLancamentoFinanceiroCaixaAbertoTransacional({ lancamentoId: id, caixaId: item.caixaId, clientePlataformaId: U().tenant(), usuario: U().user(), motivo: reason, permissaoAdministrativa: true });
      U().closeDrawer();
      await load();
      U().notify("Lançamento excluído do caixa e preservado na auditoria.", "ok");
    } catch (error) {
      console.error(error);
      U().notify(error.message || "Não foi possível excluir o lançamento.", "err");
    } finally { state.locks.delete(lock); }
  }

  async function reverse(id) {
    if (!canReverseLedger() || state.locks.has(`reverse:${id}`)) return;
    const reason = global.prompt?.("Informe o motivo do estorno:") || "";
    if (!reason.trim()) return;
    state.locks.add(`reverse:${id}`);
    try {
      await service().registrarEstornoFinanceiro({ lancamentoOriginalId: id, motivo: reason, operacaoId: `estorno_${id}_${Date.now()}`, clientePlataformaId: U().tenant(), usuario: U().user() });
      U().closeDrawer(); await load(); U().notify("Estorno registrado com sucesso.", "ok");
    } catch (error) { console.error(error); U().notify(error.message || "Não foi possível estornar o lançamento.", "err"); }
    finally { state.locks.delete(`reverse:${id}`); }
  }

  async function openBox(id) {
    const box = state.boxes.find(item => String(item.id) === String(id)); if (!box) return;
    U().openDrawer("Diagnóstico do caixa", box.vendedorNome || box.id, `<div class="unified-empty"><div><span class="material-symbols-rounded">sync</span><strong>Conferindo saldo e lançamentos...</strong></div></div>`);
    try {
      const result = await service().reconciliarLedgerCaixaSomenteLeitura(id, { db: U().db(), clientePlataformaId: U().tenant() });
      const divergences = result.divergencias || [];
      const saldoLedgerCentavos = result.saldoLedger?.saldoLedgerCentavos;
      const saldoCaixaCentavos = result.saldoCaixaCentavos;
      const historico = result.fechamentoHistorico;
      const moeda = valor => Number.isSafeInteger(valor) ? U().moneyCents(valor) : "Não registrado";
      const diferenca = historico && Number.isSafeInteger(historico.saldoEsperadoCentavos) && Number.isSafeInteger(historico.saldoInformadoCentavos)
        ? historico.saldoInformadoCentavos - historico.saldoEsperadoCentavos : null;
      const fechamentoHtml = historico ? `<div class="unified-panel" style="margin-top:14px"><h3>Fechamento registrado</h3><p>Valor esperado: <strong>${moeda(historico.saldoEsperadoCentavos)}</strong></p><p>Valor informado: <strong>${moeda(historico.saldoInformadoCentavos)}</strong></p><p>Diferença (informado menos esperado): <strong>${moeda(diferenca)}</strong></p></div>` : "";
      const temDiferenca = diferenca !== null && diferenca !== 0;
      const diferencaAceita = temDiferenca && historico.situacaoDiferenca === "ACEITA_COMPROVADA";
      const evidenciaIncompleta = (historico && diferenca === null) ||
        !Number.isSafeInteger(saldoCaixaCentavos) || !Number.isSafeInteger(saldoLedgerCentavos);
      const diferencaExtrato = Number.isSafeInteger(saldoCaixaCentavos) && Number.isSafeInteger(saldoLedgerCentavos)
        ? saldoCaixaCentavos - saldoLedgerCentavos : null;
      const parecer = divergences.length ? `${divergences.length} divergência(s) detectada(s).`
        : evidenciaIncompleta || diferencaExtrato !== 0 ? "Os registros não comprovam a conciliação do caixa."
        : diferencaAceita ? "A diferença original foi aceita com registro no extrato. Não é movimentação de dinheiro."
        : temDiferenca || evidenciaIncompleta ? "Os registros não comprovam a conciliação do fechamento."
        : "Sem divergências detectadas nos registros consultados.";
      const selo = evidenciaIncompleta || diferencaExtrato !== 0 ? '<span class="unified-badge">Revisar comprovantes</span>'
        : diferencaAceita ? '<span class="unified-badge">Divergência aceita</span>'
        : temDiferenca || evidenciaIncompleta ? '<span class="unified-badge">Revisar comprovantes</span>'
        : '<span class="unified-badge ok">Conferido</span>';
      const rotulos = {
        SALDO_CAIXA_HISTORICO_AUSENTE: "Saldo histórico do caixa não registrado",
        ORIGEM_DIRETA_NAO_VERIFICADA: "Não foi possível consultar a trilha do lançamento direto",
        LANCAMENTO_SEM_ORIGEM: "Lançamento sem origem comprovada",
        DIFERENCA_HISTORICA_SEM_COMPROVACAO: "Diferença no fechamento sem aceite comprovado",
        FECHAMENTO_HISTORICO_AUSENTE: "Registro de fechamento não encontrado",
        FECHAMENTO_HISTORICO_INCOMPLETO: "Registro de fechamento incompleto",
        CAIXA_DIFERENTE_DO_LEDGER: "Saldo gravado diferente dos lançamentos",
        FECHAMENTO_DIFERENTE_DO_LEDGER: "Fechamento diferente dos lançamentos",
        LEDGER_DIFERENTE_DO_SNAPSHOT: "Saldo dos lançamentos diferente da conferência operacional",
        LANCAMENTO_PENDENTE: "Lançamento pendente de confirmação",
        LANCAMENTO_DUPLICADO: "Lançamento duplicado",
        ORIGEM_COM_MULTIPLOS_LANCAMENTOS: "Mais de um lançamento para a mesma origem",
        VENDA_SEM_LANCAMENTO: "Venda sem débito registrado",
        VENDA_LANCAMENTO_DIVERGENTE: "Débito da venda divergente",
        PAGAMENTO_SEM_CREDITO: "Pagamento sem crédito registrado",
        PAGAMENTO_LANCAMENTO_DIVERGENTE: "Crédito do pagamento divergente",
        ORIGEM_SEM_LANCAMENTO: "Solicitação sem lançamento correspondente",
        INGRESSO_LANCAMENTO_DIVERGENTE: "Ingresso divergente da solicitação",
        GASTO_LANCAMENTO_DIVERGENTE: "Gasto divergente da solicitação",
        RETIRADA_LANCAMENTO_DIVERGENTE: "Retirada divergente da solicitação",
        RECOLHIMENTO_LANCAMENTO_DIVERGENTE: "Recolhimento divergente da solicitação",
        AJUSTE_LANCAMENTO_DIVERGENTE: "Ajuste divergente da solicitação",
        ESTORNO_ORFAO: "Estorno sem lançamento original",
        ESTORNO_INCONSISTENTE: "Estorno com vínculo ou valor inconsistente",
        DIVERGENCIA_ACEITA_SEM_LANCAMENTO: "Aceite sem registro no extrato",
        REGULARIZACAO_INCONSISTENTE: "Regularização sem origem comprovada"
      };
      const labels = {
        caixaCentavos: "Saldo do caixa", ledgerCentavos: "Saldo dos lançamentos",
        diferencaCentavos: "Diferença", fechamentoCentavos: "Fechamento", snapshotCentavos: "Conferência operacional"
      };
      const status = {ABERTO:"Aberto", REABERTO:"Reaberto", FECHADO:"Fechado", DIVERGENTE:"Divergente"};
      const dados = U().detailsHtml({
        "Situação": status[String(box.status || "").toUpperCase()] || box.status || "Não registrada",
        "Saldo do caixa": moeda(saldoCaixaCentavos),
        "Saldo dos lançamentos": moeda(saldoLedgerCentavos),
        "Diferença (caixa menos lançamentos)": moeda(diferencaExtrato),
        "Lançamentos consultados": Array.isArray(result.lancamentos) ? result.lancamentos.length : "Não registrado"
      });
      const detalhesDivergencia = item => {
        const valores = Object.entries(labels).filter(([campo]) => Number.isSafeInteger(item[campo]))
          .map(([campo, label]) => `<p>${U().esc(label)}: <strong>${U().esc(moeda(item[campo]))}</strong></p>`).join("");
        return `<div class="unified-record-card"><div><h4>${U().esc(rotulos[item.tipo] || "Divergência a revisar")}</h4>${valores}<details><summary>Referência de auditoria</summary><p style="overflow-wrap:anywhere">${U().esc(JSON.stringify(item))}</p></details></div></div>`;
      };
      const referenciaCaixa = `<details class="unified-panel" style="margin-top:14px"><summary>Referência do caixa</summary><p style="overflow-wrap:anywhere">${U().esc(id)}</p></details>`;
      const body = `${dados}${fechamentoHtml}<div class="unified-panel" style="margin-top:14px"><div class="unified-panel-head"><div><h3>Resultado da reconciliação</h3><p>${parecer}</p></div></div>${divergences.length ? `<div class="unified-card-list">${divergences.map(detalhesDivergencia).join("")}</div>` : selo}</div>${referenciaCaixa}${can("regularizar") && divergentBoxes().some(item => String(item.id) === String(id)) ? `<div class="drawer-actions"><button class="primary-btn" type="button" onclick="IntegroFinanceiroUnificado.regularize('${U().esc(id)}')">Registrar regularização</button></div>` : ""}`;
      U().openDrawer("Diagnóstico do caixa", box.vendedorNome || box.id, body);
    } catch (error) { U().openDrawer("Diagnóstico do caixa", box.vendedorNome || box.id, `<div class="unified-status show err">${U().esc(error.message || "Erro de reconciliação")}</div>`); }
  }

  function openAcceptDivergence(id) {
    const box=divergentBoxes().find(item=>String(item.id)===String(id));
    if(!box||!canAcceptBox(box)||state.locks.has(`accept:${id}`))return;
    U().openDrawer("Aceitar divergência",box.vendedorNome||"Caixa",`
      <p>Registre a justificativa para encerrar a pendência, sem movimentar dinheiro. O fechamento original será preservado.</p>
      ${U().detailsHtml({"Data operacional":box.dataOperacional,"Equipe":box.equipeNome,"Diferença":U().moneyCents(box.divergenciaFechamentoCentavos)})}
      <div class="unified-form"><label class="full">Justificativa<textarea id="finAceiteDivergenciaMotivo" required></textarea></label></div>
      <p id="finAceiteDivergenciaStatus" role="status" aria-live="polite"></p>
      <div class="drawer-actions"><button class="ghost-btn" type="button" onclick="IntegroFinanceiroUnificado.cancelAcceptDivergence()">Cancelar</button>
      <button class="primary-btn" id="finAceiteDivergenciaConfirmar" type="button" onclick="IntegroFinanceiroUnificado.acceptDivergence('${U().esc(id)}')">Confirmar aceite</button></div>`);
  }
  function cancelAcceptDivergence(){U().closeDrawer();}
  async function acceptDivergence(id) {
    const box=divergentBoxes().find(item=>String(item.id)===String(id));
    if(!box||!canAcceptBox(box)||state.locks.has(`accept:${id}`))return;
    const reason=(document.getElementById("finAceiteDivergenciaMotivo")?.value||"").trim();
    const feedback=document.getElementById("finAceiteDivergenciaStatus");
    const button=document.getElementById("finAceiteDivergenciaConfirmar");
    const message=(text,kind)=>{if(feedback){feedback.textContent=text;feedback.className="unified-status show "+kind;}};
    if(!reason){message("Informe uma justificativa.","err");return;}
    const scope=context();
    state.locks.add(`accept:${id}`);
    if(button)button.disabled=true;
    message("Registrando o aceite no servidor…","info");
    try {
      const api=global.IntegroCaixa?.registrarTratamentoDivergenciaCaixa;
      if(typeof api!=="function")throw Error("Tratamento de divergência indisponível.");
      const result=await api({caixaId:id,decisao:"ACEITAR_DIVERGENCIA",justificativa:reason,
        operacaoId:`aceitar_${id}_${Date.now()}`,clientePlataformaId:U().tenant(),usuario:U().user()});
      if(scope!==context())return;
      if(result?.statusTratamento!=="ACEITA")throw Error("Aceite não confirmado pelo servidor.");
      message("Divergência aceita e preservada na auditoria.","ok");
      await load();
      U().notify("Divergência aceita e preservada na auditoria.","ok");
    }catch(error){if(scope===context()){message(error.message||"Não foi possível aceitar a divergência.","err");U().notify(error.message||"Não foi possível aceitar a divergência.","err");}}
    finally{state.locks.delete(`accept:${id}`);if(button)button.disabled=false;}
  }

  async function regularize(id) {
    if (!can("regularizar") || state.locks.has(`regularize:${id}`)) return;
    const nature = U().upper(global.prompt?.("Natureza da regularização: CREDITO ou DEBITO") || "");
    if (!['CREDITO','DEBITO'].includes(nature)) return U().notify("Informe CREDITO ou DEBITO.", "err");
    const value = Number(String(global.prompt?.("Valor da regularização em reais:") || "0").replace(",", "."));
    const reason = global.prompt?.("Motivo da regularização:") || "";
    if (!(value > 0) || !reason.trim()) return;
    state.locks.add(`regularize:${id}`);
    try {
      await service().registrarRegularizacaoFinanceiraCaixa({ caixaId: id, natureza: nature, valorCentavos: Math.round(value * 100), motivo: reason, operacaoId: `regularizacao_${id}_${Date.now()}`, clientePlataformaId: U().tenant(), usuario: U().user() });
      U().closeDrawer(); await load(); U().notify("Regularização financeira registrada.", "ok");
    } catch (error) { U().notify(error.message || "Não foi possível regularizar o caixa.", "err"); }
    finally { state.locks.delete(`regularize:${id}`); }
  }

  function exportCsv() {
    const period = currentPeriod();
    if (!state.reportReady || state.reportContext !== context() || !canViewModule() ||
        state.reportPeriod?.start !== period.start || state.reportPeriod?.end !== period.end) {
      setStatus("Atualize o relatório da empresa e período selecionados antes de exportar.", "err");
      return false;
    }
    const header = ["data","tipo","natureza","origem","caixa","vendedor","valorCentavos","status"];
    // O relatório usa o resumo do período, não os filtros da aba Lançamentos.
    const byId = new Map(state.entries.map(item => [String(item.id || item.lancamentoId || ""), item]));
    const rows = state.entries.filter(item => item.excluido !== true && realtimeEntryImpact(item, byId) !== 0)
      .map(item => [item.dataOperacional || "", item.tipoLancamento || "", item.natureza || "", item.origemId || item.origem || "", item.caixaId || "", item.vendedorId || item.criadoPorId || "", Math.abs(realtimeEntryImpact(item, byId)), item.statusLancamento || "CONFIRMADO"].map(value => `"${String(value).replace(/^[\s]*([=+@-])/u, "'$1").replace(/"/g, '""')}"`).join(";"));
    const blob = new Blob([[header.join(";"), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `integro-financeiro-${state.reportPeriod.start}-${state.reportPeriod.end}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
  }

  function activate(user) {
    const profile = global.IntegroAcesso?.acessoUsuario?.(user || U().user())?.perfil;
    if (!['master_local','gerente','financeiro','auditor','supervisor'].includes(profile)) return false;
    mount();
    if (document.getElementById("financeiroOperacional")?.classList.contains("active")) load();
    return true;
  }

  document.addEventListener("usuario-validado", event => setTimeout(() => activate(event.detail), 0));
  document.addEventListener("integro-painel-permissoes-aplicadas", event => setTimeout(() => activate(event.detail?.usuario), 0));
  document.addEventListener("integro-tela-alterada", event => { if (event.detail?.tela === "financeiroOperacional") load(); });
  document.addEventListener("integro-operacoes-tempo-real-atualizadas", event => {
    const active = document.getElementById("financeiroOperacional")?.classList.contains("active");
    if (active || state.mounted) applyRealtimeData(event.detail || {});
  });
  document.addEventListener("DOMContentLoaded", () => setTimeout(() => activate(U()?.user?.()), 0));

  global.IntegroFinanceiroUnificado = Object.freeze({ mount, load, applyRealtimeData, openTab, setPeriod, applyCustomPeriod, readFilters, clearFilters, setSort, loadMore, openEntry, openCorrectDestination, previewDestination, correctDestination, openNewMovement, openBulkMovement, reviewBulkMovement, confirmBulkMovement, openEditMovement, updateMovementCategories, saveMovement, deleteMovement, reverse, openBox, openConference, saveConference, openConferenceHistory, regularize, openAcceptDivergence, cancelAcceptDivergence, acceptDivergence, exportCsv, exportMovementCsv, selectMovementReportBox, renderApprovals, readApprovalFilters, clearApprovalFilters, openApproval, openApproveRequest, approveRequest, openRejectRequest, rejectRequest, get state() { return state; } });
})(window);
