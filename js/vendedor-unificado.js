(function () {
  "use strict";

  let usuarioAtual = null;
  let instalado = false;
  let abaAtual = "cobrancas";
  let clienteNovaVendaId = "";
  let documentoClienteConsultado = null;
  let documentoConsultaVersao=0,documentoConsultaTimer=null;
  const edicaoAnexosPendentes=new WeakMap();
  let documentoNovaVendaConsulta = "";
  let origemCadastroNovaVenda = false;
  let leadCadastroAtual = null;
  const cadastrosVendedorPendentes = new Map();
  let vendaOperacaoPendente = null;
  let confirmacaoVendaEmAndamento = false;
  let filtrosClientesAbertos = false;
  let clientesPesquisaExecutada = false;
  const clientesPesquisaExecutadaPorAba = { leads: false, carteira: false };
  let clientesAbaAtual = "leads";
  let indicacoesRecebidasDaCarteira = [];
  let indicacoesCarregadasPara = "";
  let indicacoesConsultaEmAndamento = null;
  let indicacoesErroDeConsulta = "";

  let filtroRapidoClientesVendedor = "todos";
  let clienteDrawerAbertoId = "";
  let clienteFormularioAbertoId = "";
  let observadorClientesVendedor = null;
  let limpandoClientesVendedor = false;
  let categoriasMovimentacaoVendedor = [];
  let categoriasMovimentacaoTenant = "";
  let carregandoCategoriasMovimentacao = null;
  let sincronizacaoDashboardMovimentos = null;
  let sincronizacaoDashboardCaixaId = "";
  let sincronizacaoDashboardEm = 0;
  const MOVIMENTOS_SESSAO_PREFIXO = "integro:movimentacoes-vendedor:v2";
  const MOVIMENTOS_SESSAO_TTL_MS = 48 * 60 * 60 * 1000;
  const MOVIMENTOS_SESSAO_LIMITE = 120;
  const OPERACAO_SYNC_STATUS = ["QUEUED", "PROCESSING", "CONFIRMED", "FAILED"];
  const operacoesAssincronas = new Map();
  const filaDeBaixasPorCaixa = new Map();
  const metricasVendedorV273 = { feedbackMs: [], cacheHits: 0, rendersEvitados: 0, operacoes: { queued: 0, processing: 0, confirmed: 0, failed: 0 } };

  const texto = valor => String(valor ?? "").trim();
  const numero = valor => {
    const n = Number(valor ?? 0);
    return Number.isFinite(n) ? n : 0;
  };
  const moeda = valor => numero(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const esc = valor => texto(valor).replace(/[&<>"']/g, caractere => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" }[caractere]));
  const hoje = () => window.IntegroOperacional?.hojeSP?.() || new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const perfil = usuario => window.IntegroAcesso?.acessoUsuario?.(usuario || {})?.perfil || "";
  const operacaoChave = valor => texto(valor).replace(/[^a-zA-Z0-9:_-]+/g, "_").replace(/^_+|_+$/g, "");

  function registrarFeedbackOperacao(inicio) {
    const duracao = Math.max(0, Date.now() - Number(inicio || Date.now()));
    metricasVendedorV273.feedbackMs.push(duracao);
    if (metricasVendedorV273.feedbackMs.length > 80) metricasVendedorV273.feedbackMs.splice(0, metricasVendedorV273.feedbackMs.length - 80);
    return duracao;
  }

  function registrarOperacaoAssincrona(id, dados = {}) {
    const chave = operacaoChave(id);
    if (!chave) return null;
    const status = OPERACAO_SYNC_STATUS.includes(texto(dados.status).toUpperCase()) ? texto(dados.status).toUpperCase() : "QUEUED";
    const aliases = Array.isArray(dados.aliases) ? dados.aliases.map(operacaoChave).filter(Boolean) : [];
    const anterior = operacoesAssincronas.get(chave) || {};
    const chaves = [...new Set([...(anterior.chaves || []), chave, ...aliases])];
    const registro = { ...anterior, ...dados, id: chave, status, chaves, atualizadoEm: Date.now() };
    chaves.forEach(alias => operacoesAssincronas.set(alias, registro));
    const contador = status.toLowerCase();
    if (metricasVendedorV273.operacoes[contador] !== undefined) metricasVendedorV273.operacoes[contador]++;
    window.dispatchEvent?.(new CustomEvent("integro-vendedor-operacao-sync", { detail: registro }));
    // O fechamento observa o document, não apenas o window.
    document.dispatchEvent?.(new CustomEvent("integro-vendedor-operacao-sync", { detail: registro }));
    return registro;
  }

  function removerOperacaoAssincrona(id) {
    const registro = operacoesAssincronas.get(operacaoChave(id));
    (registro?.chaves || [id]).forEach(chave => operacoesAssincronas.delete(operacaoChave(chave)));
  }

  function statusOperacaoCobranca(registro = {}) {
    const vendaId = texto(registro.vendaId || registro.id);
    if (!vendaId) return null;
    return operacoesAssincronas.get(chaveBaixa(contextoBaixa(), vendaId)) ||
      operacoesAssincronas.get("cobranca:" + vendaId) || operacoesAssincronas.get("venda:" + vendaId) || null;
  }

  function contextoBaixa(caixa = window.caixaAtual) {
    const usuario = window.State?.getUsuario?.() || usuarioAtual || {};
    return JSON.stringify([
      texto(window.State?.getTenantId?.() || usuario.clientePlataformaId),
      texto(usuario.authUid || usuario.uid || usuario.id),
      texto(caixa?.id || caixa?.caixaId)
    ]);
  }

  function chaveBaixa(contexto, vendaId) {
    return operacaoChave("baixa:" + contexto + ":" + JSON.stringify(texto(vendaId)));
  }

  function setBotaoProcessando(botao, textoProcessando = "Sincronizando") {
    if (!botao) return () => {};
    const htmlOriginal = botao.innerHTML;
    botao.disabled = true;
    botao.dataset.syncStatus = "PROCESSING";
    botao.classList.add("vendedor-operacao-processing");
    botao.innerHTML = '<span class="material-symbols-rounded">sync</span>' + esc(textoProcessando);
    return () => {
      botao.innerHTML = htmlOriginal;
      botao.disabled = false;
      botao.classList.remove("vendedor-operacao-processing");
      delete botao.dataset.syncStatus;
    };
  }

  async function executarOperacaoAssincrona({ id, tipo, aliases = [], botao = null, textoProcessando = "Sincronizando", executar, rollback, renderizar, aguardar, contexto }) {
    const inicio = Date.now();
    const restaurarBotao = setBotaoProcessando(botao, textoProcessando);
    registrarOperacaoAssincrona(id, { tipo, status: "QUEUED", aliases, contexto, erro: "" });
    try { renderizar?.("QUEUED"); } catch (_) {}
    await aguardar;
    registrarOperacaoAssincrona(id, { tipo, status: "PROCESSING", aliases });
    try { renderizar?.("PROCESSING"); } catch (_) {}
    try {
      const resultado = await executar();
      if(resultado?.pendente===true){removerOperacaoAssincrona(id);try{renderizar?.("PENDENTE_APROVACAO");}catch(_){}return resultado;}
      registrarOperacaoAssincrona(id, { tipo, status: "CONFIRMED", aliases });
      try { renderizar?.("CONFIRMED"); } catch (_) {}
      return resultado;
    } catch (erro) {
      try { rollback?.(erro); } catch (_) {}
      registrarOperacaoAssincrona(id, { tipo, status: "FAILED", aliases, erro: erro?.message || "Falha na sincronizacao" });
      try { renderizar?.("FAILED"); } catch (_) {}
      throw erro;
    } finally {
      restaurarBotao();
      registrarFeedbackOperacao(inicio);
      window.IntegroDataRuntime?.medirInteracao?.("vendedor." + texto(tipo).toLowerCase(), inicio);
      const finalizada = operacoesAssincronas.get(operacaoChave(id));
      window.setTimeout(() => {
        if (operacoesAssincronas.get(operacaoChave(id)) !== finalizada) return;
        removerOperacaoAssincrona(id);
      }, 7000);
    }
  }

  async function executarBaixa({ vendaId, caixa, tipo, fechar, executar, aplicar, somenteHistorico = false }) {
    const contexto = contextoBaixa(caixa);
    const id = chaveBaixa(contexto, vendaId);
    const anterior = operacoesAssincronas.get(id)?.status;
    if (anterior === "QUEUED" || anterior === "PROCESSING") return null;
    const noMesmoCaixa = () => contextoBaixa() === contexto;
    // Uma visita nova de não pagamento grava apenas histórico. Não precisa
    // esperar a fila de recebimentos que altera os saldos absolutos do caixa.
    // Correções de baixas e todos os pagamentos continuam serializados.
    const alteraSaldos = !(tipo === "NAO_PAGAMENTO" && somenteHistorico === true);
    const execucao = executarOperacaoAssincrona({
      id, tipo, contexto, aguardar: alteraSaldos ? filaDeBaixasPorCaixa.get(contexto) : undefined,
      renderizar(status) {
        if (status === "QUEUED") fechar?.();
        if (status === "PROCESSING" || !noMesmoCaixa()) return;
        if (status === "CONFIRMED" || !window.IntegroVendedorOperacao?.atualizarCardBaixa?.(vendaId)) {
          window.renderCobrancas?.();
        }
      },
      async executar() {
        if (!noMesmoCaixa()) throw new Error("O caixa ativo mudou antes do envio da baixa.");
        const resultado = await executar();
        if (noMesmoCaixa() && resultado?.pendente!==true) {
          try { aplicar(resultado); }
          catch (erro) {
            console.error("[ÍNTEGRO] Baixa confirmada. Falha ao atualizar a tela.", erro);
            agendarRefreshOperacaoVendedor({ render: "cobrancas" });
          }
        }
        return resultado;
      }
    });
    // Os resultados contêm saldos absolutos. Aplicá-los em sequência evita
    // que uma resposta mais antiga sobrescreva o saldo de uma baixa posterior.
    const terminou = execucao.catch(() => {});
    if (alteraSaldos) filaDeBaixasPorCaixa.set(contexto, terminou);
    try {
      const resultado = await execucao;
      return noMesmoCaixa() ? resultado : null;
    } catch (erro) {
      if (noMesmoCaixa()) throw erro;
      return null;
    } finally {
      if (alteraSaldos && filaDeBaixasPorCaixa.get(contexto) === terminou) filaDeBaixasPorCaixa.delete(contexto);
    }
  }
  const idsUsuario = usuario => new Set([
    usuario?.id,
    usuario?.usuarioId,
    usuario?.vendedorId,
    usuario?.uid,
    usuario?.authUid,
    window.firebase?.auth?.()?.currentUser?.uid,
    usuario?.email
  ].filter(Boolean).map(String));
  const vinculosVendedorRegistro = registro => [
    registro?.vendedorId,
    registro?.vendedorUid,
    registro?.vendedorAuthUid,
    registro?.usuarioId,
    registro?.abertoPorUid,
    registro?.userId,
    registro?.uid,
    registro?.responsavelId,
    registro?.criadoPorId,
    registro?.criadoPorUid,
    registro?.vendedorEmail
  ].filter(Boolean).map(String);

  function dataRegistro(registro) {
    const valor = registro?.dataOperacional || registro?.dataVenda || registro?.data || registro?.criadoEmTexto || registro?.criadoEm;
    if (valor?.toDate) return valor.toDate().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    if (valor instanceof Date) return valor.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    return texto(valor).slice(0, 10);
  }

  function pertenceAoVendedor(registro, usuario = usuarioAtual || State.getUsuario?.()) {
    const ids = idsUsuario(usuario || {});
    return vinculosVendedorRegistro(registro).some(vinculo => ids.has(vinculo));
  }

  function caches() {
    window.clientesCache = State.getClientes?.() || [];
    window.vendasCache = State.getVendas?.() || [];
    window.pagamentosHojeCache = State.getPagamentos?.() || [];
    window.parcelasCache = State.getParcelas?.() || [];
    window.historicoCobrancasCache = State.getHistoricoCobrancas?.() || [];
    return {
      clientes: window.clientesCache,
      vendas: window.vendasCache,
      pagamentos: window.pagamentosHojeCache,
      parcelas: window.parcelasCache,
      historico: window.historicoCobrancasCache
    };
  }

  let refreshOperacaoTimer = 0;
  let refreshOperacaoPromessa = null;
  let consultaVendasDiaPromessa = null;
  let ultimaConsultaVendasDiaEm = 0;
  let escopoConsultaVendasDia = "";
  const vendasConfirmadasNoServidor = new Map();
  const ESCOPO_VENDAS_DIA_TTL_MS = 2 * 60 * 1000;

  function escopoVendasDiaAtual() {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const tenant = texto(State.getTenantId?.());
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    return tenant && uid ? tenant + ":" + uid : "";
  }

  function mesclarVendasConfirmadas(lista = []) {
    const escopo = escopoVendasDiaAtual();
    const agora = Date.now();
    const mapa = new Map();
    (Array.isArray(lista) ? lista : []).forEach(venda => {
      const id = texto(venda?.id || venda?.vendaId);
      if (id) mapa.set(id, venda);
    });
    for (const [id, registro] of vendasConfirmadasNoServidor) {
      if (!escopo || registro.escopo !== escopo || agora - registro.confirmadaEm > ESCOPO_VENDAS_DIA_TTL_MS) {
        vendasConfirmadasNoServidor.delete(id);
        continue;
      }
      // Se a consulta trouxe o registro, mantém a versão do servidor; se
      // uma leitura em cache o omitiu, conserva por curto prazo o GET confirmado.
      if (!mapa.has(id)) mapa.set(id, registro.venda);
    }
    return [...mapa.values()];
  }

  function aplicarVendaConfirmadaResposta(resultado, operacaoId, contexto) {
    const venda = resultado?.vendaConfirmada;
    const id = texto(resultado?.vendaId);
    const escopo = escopoVendasDiaAtual();
    if (resultado?.ok !== true || resultado.modo !== "CRIACAO" || !id || !venda ||
        texto(venda.id) !== id || texto(venda.operacaoId) !== operacaoId ||
        texto(venda.clientePlataformaId) !== contexto.tenant || texto(venda.vendedorAuthUid) !== contexto.uid ||
        texto(venda.caixaId) !== contexto.caixaId || texto(venda.statusVenda) !== "ATIVA" ||
        !escopo || escopo !== contexto.escopo || texto(State.getTenantId?.()) !== contexto.tenant ||
        texto(window.firebase?.auth?.()?.currentUser?.uid) !== contexto.uid)
      return false;
    vendasConfirmadasNoServidor.set(id, { venda, escopo, confirmadaEm: Date.now() });
    const atuais = (State.getVendas?.() || []).filter(item => texto(item.id || item.vendaId) !== id);
    State.setVendas?.(mesclarVendasConfirmadas([...atuais, venda]));
    caches();
    return true;
  }

  async function carregarVendaConfirmadaServidor(vendaId) {
    const id = texto(vendaId);
    const db = window.db || window.firebase?.firestore?.();
    const escopo = escopoVendasDiaAtual();
    const tenant = texto(State.getTenantId?.());
    if (!id || !db || !escopo || !tenant) return false;
    const snap = await db.collection("vendas").doc(id).get({ source: "server" });
    if (!snap.exists || escopo !== escopoVendasDiaAtual()) return false;
    const venda = { id: snap.id || id, ...snap.data() };
    if (texto(venda.clientePlataformaId) !== tenant ||
        !pertenceAoVendedor(venda, usuarioAtual || State.getUsuario?.())) return false;
    vendasConfirmadasNoServidor.set(id, { venda, escopo, confirmadaEm: Date.now() });
    const atuais = (State.getVendas?.() || []).filter(item => texto(item.id || item.vendaId) !== id);
    State.setVendas?.(mesclarVendasConfirmadas([...atuais, venda]));
    caches();
    renderVendasDia();
    return true;
  }

  async function atualizarVendasDiaServidor({ forcar = false } = {}) {
    const svc = window.IntegroPerfisUnificados;
    const escopo = escopoVendasDiaAtual();
    if (!svc?.carregarVendasVendedor || !escopo) return;
    if (escopo !== escopoConsultaVendasDia) {
      escopoConsultaVendasDia = escopo;
      ultimaConsultaVendasDiaEm = 0;
    }
    if (!forcar && Date.now() - ultimaConsultaVendasDiaEm < 5000) return;
    if (consultaVendasDiaPromessa) return consultaVendasDiaPromessa;
    const statusSync = window.document?.getElementById?.("vendasDiaSincronizacao");
    if (statusSync) { statusSync.hidden = false; statusSync.textContent = "Conferindo vendas no Firebase…"; }
    consultaVendasDiaPromessa = (async () => {
      try {
      const vendas = await svc.carregarVendasVendedor(State.getClientes?.() || [],
        { forcar: true, exigirConsultaValida: true });
      if (escopo !== escopoVendasDiaAtual()) return;
      State.setVendas?.(mesclarVendasConfirmadas(vendas));
      caches();
      ultimaConsultaVendasDiaEm = Date.now();
      if (abaAtual === "vendas") renderVendasDia();
      if (statusSync && escopo === escopoVendasDiaAtual()) {
        statusSync.textContent = "";
        statusSync.hidden = true;
      }
      } catch (erro) {
        if (statusSync && escopo === escopoVendasDiaAtual()) {
          statusSync.textContent = "Não foi possível conferir o Firebase. Exibindo a última lista carregada.";
          statusSync.hidden = false;
        }
        throw erro;
      }
    })();
    try { return await consultaVendasDiaPromessa; }
    finally { consultaVendasDiaPromessa = null; }
  }

  function agendarRefreshOperacaoVendedor(opcoes = {}) {
    window.clearTimeout(refreshOperacaoTimer);
    refreshOperacaoTimer = window.setTimeout(() => {
      refreshOperacaoVendedorParcial(opcoes).catch(erro => {
        console.warn("[ÍNTEGRO VENDEDOR] Atualização parcial falhou.", erro);
      });
    }, Number(opcoes.delayMs ?? 20));
  }

  async function refreshOperacaoVendedorParcial({ render = "cobrancas", clientes = true, atualizarHistorico = false } = {}) {
    if (refreshOperacaoPromessa) {
      if (!atualizarHistorico && render !== "vendas") return refreshOperacaoPromessa;
      // Uma leitura iniciada antes da gravação não confirma a nova visita
      // nem o contrato/parcelas recém-criados por nova venda ou renovação.
      try { await refreshOperacaoPromessa; } catch (_) {}
      return refreshOperacaoVendedorParcial({ render, clientes, atualizarHistorico });
    }
    const svc = window.IntegroPerfisUnificados;
    if (!svc?.carregarColecaoPorPerfil) {
      await svc?.carregarTudo?.();
      caches();
      return;
    }
    refreshOperacaoPromessa = (async () => {
      const colecoes = window.CONFIG?.COLECOES || {};
      const limites = window.CONFIG?.LIMITS || {};
      const listaClientes = clientes && svc.carregarClientesPorPerfil
        ? await svc.carregarClientesPorPerfil()
        : (State.getClientes?.() || []);
      // A consulta de pagamentos precisa dos caixas recém-carregados.
      // Ler State.getCaixas aqui usava o snapshot anterior ao refresh e podia
      // descartar baixas legítimas após reabrir o caixa ou trocar de tela.
      const caixasPromise = Promise.resolve(svc.carregarCaixasVendedor?.() || []);
      const transferidas = Promise.resolve(svc.carregarCobrancasTransferidas?.(listaClientes) || {vendas: [], parcelas: []});
      const [caixas, vendas, pagamentos, parcelas, historico] = await Promise.all([
        caixasPromise,
        svc.carregarVendasVendedor?.(listaClientes, {
          forcar: render === "vendas", exigirConsultaValida: render === "vendas", transferidas
        }) || [],
        caixasPromise.then(caixasAtuais => svc.carregarPagamentosHojePorPerfil
          ? svc.carregarPagamentosHojePorPerfil(caixasAtuais, { cacheMs: 0, forcar: true })
          : svc.carregarColecaoPorPerfil(colecoes.PAGAMENTOS || "pagamentos",
            limites.PAGAMENTOS || 500, { cacheMs: 0, forcar: true })),
        // Após uma venda, o cache pode ainda conter a carteira anterior, sem
        // as parcelas que a transação acabou de criar.
        svc.carregarParcelasVendedor
          ? svc.carregarParcelasVendedor(transferidas, render === "vendas" ? { cacheMs: 0, forcar: true } : undefined)
          : svc.carregarColecaoPorPerfil(colecoes.PARCELAS || "parcelas", limites.PARCELAS || 1200,
            render === "vendas" ? { cacheMs: 0, forcar: true } : undefined),
        svc.carregarColecaoPorPerfil(colecoes.HISTORICO_COBRANCAS || "historicoCobrancas",
          limites.HISTORICO_COBRANCAS || 600, atualizarHistorico ? { forcar: true } : undefined)
      ]);
      State.setClientes?.(listaClientes);
      State.setCaixas?.(caixas);
      State.setVendas?.(mesclarVendasConfirmadas(vendas));
      State.setPagamentos?.(pagamentos);
      State.setParcelas?.(parcelas);
      State.setHistoricoCobrancas?.(historico);
      window.caixasCache = caixas;
      caches();
      if (render === "vendas") {
        if (abaAtual === "cobrancas") window.renderCobrancas?.();
        else renderVendasDia();
      }
      else if (render === "clientes") renderClientesVendedor({ forcar: true });
      else window.renderCobrancas?.();
      recalcularDashboardVendedor("refresh-parcial-vendedor");
      document.dispatchEvent(new CustomEvent("integro-vendedor-operacao-atualizada", { detail: { render } }));
    })();
    try {
      return await refreshOperacaoPromessa;
    } finally {
      refreshOperacaoPromessa = null;
    }
  }

  function idCliente(cliente = {}) {
    return texto(cliente.id || cliente.clienteId || cliente.clienteOperacionalId);
  }

  function saldoCliente(cliente = {}) {
    if (cliente.saldoDevedor !== undefined && cliente.saldoDevedor !== null && texto(cliente.saldoDevedor) !== "") {
      const saldoOficial = numero(cliente.saldoDevedor);
      return saldoOficial <= 0 ? 0 : saldoOficial;
    }
    if (Number.isFinite(Number(cliente.saldoDevedorCentavos))) {
      const saldoCentavos = Number(cliente.saldoDevedorCentavos);
      return saldoCentavos <= 0 ? 0 : saldoCentavos / 100;
    }
    const camposReais = ["saldoAtual", "saldo", "valorEmAberto"];
    for (const campo of camposReais) {
      if (cliente[campo] !== undefined && cliente[campo] !== null && texto(cliente[campo]) !== "") {
        const saldo = numero(cliente[campo]);
        if (saldo > 0.01) return saldo;
      }
    }
    return 0;
  }

  function clientePossuiVendaAtiva(cliente = {}) {
    return saldoCliente(cliente) >= 0.01;
  }

  function configuracaoVendaComSaldoAtivo() {
    const config = window.configuracoesEmpresa || window.configEmpresa || {};
    const clientes = config.clientes || {};
    return clientes.vendaComSaldoAtivo || clientes.novaVendaComSaldoAtivo || {};
  }

  function empresaPermiteAnaliseVendaComSaldo() {
    const clientes = (window.configuracoesEmpresa || window.configEmpresa || {}).clientes || {};
    const regra = configuracaoVendaComSaldoAtivo();
    return regra.permitirAnalise === true || regra.exigirAnalise === true || clientes.permitirNovaVendaComSaldoAtivo === true;
  }

  function autorizacaoVendaComSaldoCliente(cliente = {}, valorCentavos = null) {
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid || usuarioAtual?.authUid || usuarioAtual?.uid);
    const expira = Number(cliente.vendaComSaldoAutorizadaAteMs || 0);
    if (cliente.vendaComSaldoAutorizada !== true || texto(cliente.vendaComSaldoAutorizadaParaUid) !== uid || expira <= Date.now()) return false;
    return valorCentavos === null || Number(cliente.vendaComSaldoAutorizadaValorCentavos || 0) === Number(valorCentavos || 0);
  }

  function clientePodeIniciarNovaVenda(cliente = {}) {
    if (saldoCliente(cliente) <= 1) return true;
    return empresaPermiteAnaliseVendaComSaldo() || autorizacaoVendaComSaldoCliente(cliente);
  }

  function clienteTemHistoricoVenda(cliente = {}) {
    if (cliente.vendaAtivaId || cliente.ultimaVendaId || cliente.possuiVendaAtiva === true || cliente.possuiHistoricoVenda === true || numero(cliente.totalVendas || cliente.vendasRealizadas) > 0 || (Array.isArray(cliente.vendasIds) && cliente.vendasIds.length) || (Array.isArray(cliente.historicoVendas) && cliente.historicoVendas.length)) return true;
    // Carteiras legadas/recém-atualizadas podem não trazer os metadados do
    // contrato anterior. Só usar histórico real vinculado por ID e tenant.
    const tenant = texto(State.getTenantId?.());
    const ids = new Set([cliente.id, cliente.clienteId, cliente.clienteOperacionalId, cliente.clienteLegadoId].map(texto).filter(Boolean));
    if (!tenant || !ids.size || texto(cliente.clientePlataformaId || cliente.tenantId || cliente.empresaId) !== tenant) return false;
    return (State.getVendas?.() || []).some(venda =>
      texto(venda.clientePlataformaId || venda.tenantId || venda.empresaId) === tenant &&
      [venda.clienteId, venda.clienteOperacionalId, venda.clienteLegadoId].map(texto).some(id => ids.has(id)) &&
      venda.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(texto(venda.statusVenda || venda.status).toUpperCase()));
  }

  function rotuloAcaoVendaCliente(cliente = {}, emLead = false) {
    return clienteTemHistoricoVenda(cliente) ? "Renovar crédito" : emLead ? "Converter em venda" : "Vender";
  }

  function clienteCriadoPeloVendedor(cliente = {}) {
    const ids = idsUsuario(usuarioAtual || State.getUsuario?.() || {});
    return [cliente.criadoPor, cliente.criadoPorId, cliente.criadoPorUid, cliente.usuarioCriacaoId, cliente.vendedorCriadorId].filter(Boolean).some(valor => ids.has(String(valor)));
  }

  function clienteVeioDeLeads(cliente = {}) {
    const origem = texto(cliente.origem || cliente.origemCliente || cliente.statusAtendimento || cliente.captadorId || cliente.indicadoPorId || cliente.criadoPorCaptadorId).toUpperCase();
    return Boolean(cliente.captadorId || cliente.indicadoPorId || cliente.criadoPorCaptadorId || cliente.indicacaoId || cliente.leadId || origem.includes("LEAD") || origem.includes("INDIC"));
  }

  function clienteRetornadoAoSetorLeads(cliente = {}) {
    const status = statusClienteVendedor(cliente);
    return ["RETORNADO_LEADS", "AGUARDANDO_REDISTRIBUICAO", "DEVOLVIDA"].includes(status);
  }

  // A indicação recebida é uma entidade própria. Ela só vira cliente mediante
  // o fluxo oficial, portanto NÃO criamos cadastro fictício nem mesclamos tenants.
  async function consultarIndicacoesRecebidas() {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    const tenant = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    if (!uid || !tenant || !window.IntegroIndicacoes?.usuarioNoEscopoIndicacao) {
      throw new Error("Não foi possível validar a identidade e a empresa dos leads.");
    }
    const key = tenant + ":" + uid;
    if (indicacoesCarregadasPara === key) return indicacoesRecebidasDaCarteira;
    if (indicacoesConsultaEmAndamento) return indicacoesConsultaEmAndamento;
    const dbAtual = window.db || window.firebase?.firestore?.();
    if (!dbAtual) throw new Error("Banco de dados indisponível.");
    const consultas = [["vendedorAuthUid",uid],["vendedorDestinoAuthUid",uid]];
    indicacoesConsultaEmAndamento = (async () => {
      const resultados = await Promise.allSettled(consultas.map(async ([campo, valor]) => {
        const snapshot = await dbAtual.collection("indicacoes")
          .where("clientePlataformaId","==",tenant)
          .where(campo,"==",valor).limit(200).get();
        return snapshot.docs.map(doc => ({...doc.data(), id:doc.id}));
      }));
      const sucessos = resultados.filter(item => item.status === "fulfilled");
      if (!sucessos.length) throw resultados.find(item => item.status === "rejected")?.reason ||
        new Error("Falha ao consultar leads recebidos.");
      const unique = new Map();
      sucessos.flatMap(item => item.value).forEach(lead => {
        if (lead.excluido === true || texto(lead.clientePlataformaId) !== tenant) return;
        if (!window.IntegroIndicacoes.usuarioNoEscopoIndicacao(usuario,lead)) return;
        const status = texto(lead.statusIndicacao || lead.status).toUpperCase();
        if (["DEVOLVIDA","CANCELADA","CANCELADO","DUPLICADA","CONVERTIDA"].includes(status)) return;
        unique.set(texto(lead.id), lead);
      });
      indicacoesRecebidasDaCarteira = [...unique.values()];
      indicacoesCarregadasPara = key;
      indicacoesErroDeConsulta = "";
      return indicacoesRecebidasDaCarteira;
    })().catch(error => {
      indicacoesErroDeConsulta = error?.message || "Não foi possível consultar os leads.";
      throw error;
    }).finally(() => { indicacoesConsultaEmAndamento = null; });
    return indicacoesConsultaEmAndamento;
  }

  function normalizarTextoPesquisaCliente(valor) {
    return texto(valor).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
  }

  function criterioPesquisaCliente() {
    const termo = normalizarTextoPesquisaCliente(document.getElementById("buscaClientesVendedorInput")?.value);
    const digitos = /^[\d\s().+\/-]+$/.test(termo) ? termo.replace(/\D/g, "") : "";
    return (nomes, contatos) => !termo || (
      digitos
        ? contatos.some(valor => texto(valor).replace(/\D/g, "").includes(digitos))
        : normalizarTextoPesquisaCliente(nomes.join(" ")).includes(termo)
    );
  }

  function indicacoesSemClienteVisivel() {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    const tenant = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    // Jamais apresentar itens em cache se a sessão ou empresa mudou.
    if (!uid || !tenant || indicacoesCarregadasPara !== tenant + ":" + uid) return [];
    const clientes = (State.getClientes?.() || []).filter(c =>
      texto(c.clientePlataformaId || c.tenantId || c.empresaId) === tenant);
    const idsCliente = new Set(clientes.flatMap(c => [c.id,c.clienteOperacionalId,c.clienteLegadoId]).filter(Boolean).map(String));
    const idsIndicacao = new Set(clientes.flatMap(c => [c.indicacaoId,c.leadId]).filter(Boolean).map(String));
    const corresponde = criterioPesquisaCliente();
    const rapidos = filtroRapidoClientesVendedor;
    return indicacoesRecebidasDaCarteira.filter(lead => {
      if (idsIndicacao.has(texto(lead.id)) || idsCliente.has(texto(lead.clienteOperacionalId||lead.clienteId))) return false;
      const documento = texto(lead.documentoNormalizado||lead.documentoCliente||lead.documento).replace(/\D/g,"");
      const numero = texto(lead.telefoneNormalizado||lead.telefoneCliente||lead.telefone).replace(/\D/g,"");
      const status = texto(lead.statusLead||lead.statusIndicacao||lead.status).toUpperCase();
      if (rapidos === "aguardando" && !["RECEBIDA","ATRIBUIDA","AGUARDANDO_ATENDIMENTO","NOVO_LEAD"].includes(status)) return false;
      if (rapidos === "atendimento" && !["EM_ATENDIMENTO","TENTATIVA_CONTATO"].includes(status)) return false;
      if (rapidos === "retorno" && !["RETORNO_AGENDADO","AGUARDANDO_RETORNO"].includes(status)) return false;
      if (rapidos === "encerrados" && !["NAO_CONVERTIDA","NAO_CONVERTIDO","RECUSADA","RECUSADO","SEM_RETORNO"].includes(status)) return false;
      return corresponde([lead.nomeClienteSnapshot, lead.nomeCliente, lead.nome], [
        documento, lead.documentoCliente, lead.documento, numero, lead.telefoneCliente, lead.telefone
      ]);
    });
  }

  function rotuloLeadVendedor(status) {
    const codigo=texto(status).toUpperCase();
    return ({ATRIBUIDA:"Aguardando atendimento",NOVO_LEAD:"Aguardando atendimento",EM_ATENDIMENTO:"Em atendimento",AGUARDANDO_RETORNO:"Aguardando retorno",RETORNO_AGENDADO:"Aguardando retorno",RECUSADA:"Recusado",CONVERTIDA:"Convertido",RECEBIDA:"Recebido"})[codigo]||codigo.replaceAll("_"," ");
  }
  function renderLeadsRecebidosSemFicha() {
    if (clientesAbaAtual !== "leads" || !clientesPesquisaExecutada) return "";
    const extras = indicacoesSemClienteVisivel();
    const info = indicacoesErroDeConsulta && !indicacoesCarregadasPara
      ? '<p class="vendedor-clientes-aviso">Não foi possível consultar todas as indicações: ' + esc(indicacoesErroDeConsulta) + '</p>'
      : "";
    if (!extras.length) return info;
    return '<section class="vendedor-leads-sem-ficha"><h3>Leads recebidos ainda sem ficha na carteira</h3>' +
      info + extras.map(lead => {
        const id = esc(lead.id);
        const nome = esc(lead.nomeClienteSnapshot||lead.nomeCliente||lead.nome||"Lead recebido");
        const status = esc(rotuloLeadVendedor(lead.statusLead||lead.statusIndicacao||lead.status||"RECEBIDA"));
        return '<article class="vendedor-cliente-mobile-card status-' + statusClienteMeta(lead.statusLead||lead.statusIndicacao||lead.status).classe + '" tabindex="0" role="button" data-lead-id="' + id + '">' +
          '<div class="vendedor-cliente-mobile-top"><div><span class="vendedor-tipo-badge lead">Lead</span>' +
          '<h3>' + nome + '</h3><p>' + status + '</p></div></div>' +
          '<span class="ghost-btn">Abrir atendimento</span></article>';
      }).join("") + '</section>';
  }

  function clientesDoVendedor() {
    return (State.getClientes?.() || []).filter(cliente => cliente?.excluido !== true && pertenceAoVendedor(cliente) && !clienteRetornadoAoSetorLeads(cliente));
  }

  function filtrosClientesVendedor() {
    const marcado = id => document.getElementById(id)?.checked === true;
    const grupos = {
      leads: marcado("filtroClientesLeadsVendedor"),
      criados: marcado("filtroClientesCriadosVendedor"),
      ativos: marcado("filtroClientesAtivosVendedor"),
      inativos: marcado("filtroClientesInativosVendedor")
    };
    return {
      ...grupos,
      dataInicio: texto(document.getElementById("filtroClientesDataInicioVendedor")?.value),
      dataFim: texto(document.getElementById("filtroClientesDataFimVendedor")?.value),
      algum: Object.values(grupos).some(Boolean)
    };
  }

  function preservarValor(id) {
    return document.getElementById(id)?.value || "";
  }

  function limparBlocosClientesLegadosVendedor() {
    const tela = document.getElementById("clientes");
    if (!tela || perfil(usuarioAtual || State.getUsuario?.()) !== "vendedor" || limpandoClientesVendedor) return;
    limpandoClientesVendedor = true;
    try {
      tela.dataset.vendedorClientesMontado = "true";
      Array.from(tela.children).forEach(filho => {
        if (!filho.classList?.contains("vendedor-clientes-gestao") && !filho.classList?.contains("vendedor-cliente-pagina")) filho.remove();
      });
      tela.querySelectorAll(".clientes-module-nav,#clientesEmpresaMasterLista,.clientes-consulta-inicial,#listaClientes,.placeholder-dev:not(.vendedor-keep),.clientes-consulta-shell,.clientes-search-row,.clientes-master-searchbar,.clientes-master-toolbar,.clientes-table-wrap").forEach(el => el.remove());
      const gestao = tela.querySelector(":scope > .vendedor-clientes-gestao");
      if (gestao) {
        gestao.querySelectorAll(":scope > .vendedor-operacao-barra ~ .vendedor-operacao-barra,:scope > .vendedor-clientes-lista ~ .vendedor-operacao-barra,:scope > .vendedor-clientes-lista ~ .placeholder-dev,:scope > .vendedor-clientes-lista ~ #listaClientes,:scope > .vendedor-clientes-lista ~ #clientesEmpresaMasterLista").forEach(el => el.remove());
      }
    } finally {
      limpandoClientesVendedor = false;
    }
  }

  function observarClientesVendedor() {
    const tela = document.getElementById("clientes");
    if (!tela || observadorClientesVendedor) return;
    observadorClientesVendedor = new MutationObserver(mudancas => {
      if (limpandoClientesVendedor || perfil(usuarioAtual || State.getUsuario?.()) !== "vendedor") return;
      const precisaLimpar = mudancas.some(mudanca => Array.from(mudanca.addedNodes || []).some(no => {
        if (no.nodeType !== 1) return false;
        return no.matches?.(".clientes-module-nav,#clientesEmpresaMasterLista,#listaClientes,.placeholder-dev,.clientes-consulta-shell,.clientes-search-row,.clientes-master-searchbar,.clientes-master-toolbar,.clientes-table-wrap,.vendedor-operacao-barra") || no.querySelector?.(".clientes-module-nav,#clientesEmpresaMasterLista,#listaClientes,.placeholder-dev,.clientes-consulta-shell,.clientes-search-row,.clientes-master-searchbar,.clientes-master-toolbar,.clientes-table-wrap");
      }));
      if (precisaLimpar) setTimeout(limparBlocosClientesLegadosVendedor, 0);
    });
    observadorClientesVendedor.observe(tela, { childList: true, subtree: true });
  }

  function statusClienteVendedor(cliente = {}) {
    return texto(cliente.statusAtendimento || cliente.statusCliente || cliente.status || (clientePossuiVendaAtiva(cliente) ? "ATIVO" : "INATIVO")).toUpperCase();
  }

  function clienteEmFluxoLead(cliente = {}) {
    if (!clienteVeioDeLeads(cliente) || clienteRetornadoAoSetorLeads(cliente)) return false;
    const status = statusClienteVendedor(cliente);
    if (status === "CONVERTIDO") return false;
    if (clientePossuiVendaAtiva(cliente) || clienteTemHistoricoVenda(cliente)) return false;
    return true;
  }

  function origemClienteVendedor(cliente = {}) {
    if (clienteVeioDeLeads(cliente)) return "Lead";
    if (clienteCriadoPeloVendedor(cliente)) return "Criado por mim";
    return "Carteira";
  }

  function tipoRegistroClienteVendedor(cliente = {}) {
    return clienteEmFluxoLead(cliente) ? "Lead" : "Cliente";
  }

  function ultimoMovimentoCliente(cliente = {}) {
    return dataClienteFormatada(cliente.atualizadoEm || cliente.atualizadoEmTexto || cliente.ultimaMovimentacaoTexto || cliente.updatedAt || cliente.dataAtualizacao || cliente.criadoEm || cliente.criadoEmTexto);
  }

  function aplicaFiltroRapidoCliente(cliente = {}) {
    const filtro = filtroRapidoClientesVendedor || "todos";
    if (filtro === "todos") return true;
    const status = statusClienteVendedor(cliente);
    if (filtro === "aguardando") return status === "AGUARDANDO_ATENDIMENTO" || status === "NOVO_LEAD";
    if (filtro === "atendimento") return ["EM_ATENDIMENTO", "TENTATIVA_CONTATO"].includes(status);
    if (filtro === "retorno") return ["RETORNO_AGENDADO","AGUARDANDO_RETORNO"].includes(status);
    if (filtro === "encerrados") return ["NAO_CONVERTIDO", "RECUSADO", "SEM_RETORNO", "RETORNADO_LEADS"].includes(status);
    if (filtro === "ativos") return clientePossuiVendaAtiva(cliente);
    if (filtro === "inativos") return !clientePossuiVendaAtiva(cliente);
    if (filtro === "criados") return clienteCriadoPeloVendedor(cliente);
    return true;
  }

  function clientesFiltradosVendedor() {
    const corresponde = criterioPesquisaCliente();
    const filtros = filtrosClientesVendedor();
    return clientesDoVendedor().filter(cliente => {
      const ativo = clientePossuiVendaAtiva(cliente);
      const inativo = !ativo;
      const veioLeads = clienteVeioDeLeads(cliente);
      const criado = clienteCriadoPeloVendedor(cliente);
      const emLead = clienteEmFluxoLead(cliente);
      if (clientesAbaAtual === "leads" && !emLead) return false;
      if (clientesAbaAtual === "carteira" && emLead) return false;
      const dataCliente = dataRegistro(cliente) || texto(cliente.dataCadastro || cliente.criadoEmTexto || cliente.createdAt).slice(0, 10);
      if (filtros.dataInicio && dataCliente && dataCliente < filtros.dataInicio) return false;
      if (filtros.dataFim && dataCliente && dataCliente > filtros.dataFim) return false;
      if (filtros.algum && !((filtros.leads && veioLeads) || (filtros.criados && criado) || (filtros.ativos && ativo) || (filtros.inativos && inativo))) return false;
      if (!aplicaFiltroRapidoCliente(cliente)) return false;
      return corresponde([cliente.nome, cliente.nomeCompleto, cliente.apelido], [
        cliente.documento, cliente.cpfCnpj, cliente.documentoNormalizado,
        cliente.telefone, cliente.telefonePrincipal, cliente.celular, cliente.telefoneNormalizado,
        ...(Array.isArray(cliente.telefonesNormalizados) ? cliente.telefonesNormalizados : [])
      ]);
    }).sort((a, b) => texto(a.apelido || a.nome || a.nomeCompleto).localeCompare(texto(b.apelido || b.nome || b.nomeCompleto), "pt-BR"));
  }

  function clientesResumoPesquisa(lista = []) {
    const status = item => statusClienteVendedor(item);
    if (clientesAbaAtual === "leads") {
      const recebidosSemFicha = clientesPesquisaExecutada ? indicacoesSemClienteVisivel() : [];
      return { itens: [
        { classe: "kpi-total", icone: "search", titulo: "Resultados", valor: lista.length + recebidosSemFicha.length },
        { classe: "kpi-leads", icone: "schedule", titulo: "Aguardando", valor: lista.filter(item => ["AGUARDANDO_ATENDIMENTO", "NOVO_LEAD"].includes(status(item))).length + recebidosSemFicha.filter(l=>["RECEBIDA","ATRIBUIDA","NOVO_LEAD","AGUARDANDO_ATENDIMENTO"].includes(texto(l.statusLead||l.statusIndicacao||l.status))).length },
        { classe: "kpi-blue", icone: "support_agent", titulo: "Em atendimento", valor: lista.filter(item => ["EM_ATENDIMENTO", "TENTATIVA_CONTATO", "RETORNO_AGENDADO","AGUARDANDO_RETORNO"].includes(status(item))).length + recebidosSemFicha.filter(l=>["EM_ATENDIMENTO","AGUARDANDO_RETORNO","RETORNO_AGENDADO"].includes(texto(l.statusLead||l.statusIndicacao||l.status))).length },
        { classe: "kpi-inativos", icone: "task_alt", titulo: "Encerrados", valor: lista.filter(item => ["NAO_CONVERTIDO", "RECUSADO", "SEM_RETORNO", "RETORNADO_LEADS"].includes(status(item))).length + recebidosSemFicha.filter(l=>["RECUSADA","NAO_CONVERTIDA"].includes(texto(l.statusLead||l.statusIndicacao||l.status))).length }
      ] };
    }
    return { itens: [
      { classe: "kpi-total", icone: "search", titulo: "Resultados", valor: lista.length },
      { classe: "kpi-ativos", icone: "verified", titulo: "Clientes ativos", valor: lista.filter(clientePossuiVendaAtiva).length },
      { classe: "kpi-inativos", icone: "check_circle", titulo: "Clientes inativos", valor: lista.filter(item => !clientePossuiVendaAtiva(item)).length },
      { classe: "kpi-blue", icone: "person_add", titulo: "Criados por mim", valor: lista.filter(clienteCriadoPeloVendedor).length }
    ] };
  }

  function executarPesquisaClientesVendedor() {
    clientesPesquisaExecutadaPorAba[clientesAbaAtual] = true;
    clientesPesquisaExecutada = true;
    renderClientesVendedor({ pesquisado: true });
    if (clientesAbaAtual === "leads") {
      consultarIndicacoesRecebidas()
        .catch(error => console.warn("[ÍNTEGRO] Consulta de indicações recebidas falhou.",error))
        .finally(() => {
          if (clientesAbaAtual === "leads" && perfil(usuarioAtual || State.getUsuario?.()) === "vendedor") {
            renderClientesVendedor({forcar:true});
          }
        });
    }
  }

  function trocarAbaClientesVendedor(aba = "leads") {
    clientesAbaAtual = ["leads", "carteira"].includes(aba) ? aba : "leads";
    clientesPesquisaExecutada = clientesPesquisaExecutadaPorAba[clientesAbaAtual] === true;
    filtroRapidoClientesVendedor = "todos";
    filtrosClientesAbertos = false;
    renderClientesVendedor({ forcar: true });
  }

  function aplicarFiltroRapidoClientesVendedor(filtro = "todos") {
    filtroRapidoClientesVendedor = filtro || "todos";
    renderClientesVendedor({ forcar: true });
  }

  function statusClienteMeta(status = "") {
    const chave = texto(status).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("_", " ");
    const rotulo = texto(status).replaceAll("_", " ") || "Sem status";
    if (chave.includes("CONVERT")) return { classe: "is-convertido", rotulo };
    if (chave.includes("RECUS") || chave.includes("NAO_CONVERT") || chave.includes("SEM RETORNO") || chave.includes("RETORNADO") || chave.includes("CANCEL")) return { classe: "is-alerta", rotulo };
    if (chave.includes("RETORNO AGENDADO")||chave.includes("AGUARDANDO RETORNO")) return { classe: "is-retorno", rotulo };
    if (chave.includes("TENTATIVA")) return { classe: "is-tentativa", rotulo };
    if (chave.includes("EM ATENDIMENTO")) return { classe: "is-atendimento", rotulo };
    if (chave.includes("AGUARDANDO") || chave.includes("NOVO LEAD")) return { classe: "is-aguardando", rotulo };
    if (chave === "ATIVO") return { classe: "is-ativo", rotulo };
    if (chave === "INATIVO") return { classe: "is-inativo", rotulo };
    return { classe: "is-neutro", rotulo };
  }

  function situacaoFinanceiraCliente(cliente = {}) {
    if (clienteEmFluxoLead(cliente)) return { classe: "is-lead", rotulo: "Lead recebido" };
    if (clientePossuiVendaAtiva(cliente)) return { classe: "is-active", rotulo: "Em aberto" };
    return { classe: "is-inactive", rotulo: "Quitado / inativo" };
  }

  function dataCadastroCliente(cliente = {}) {
    return dataClienteFormatada(cliente.criadoEm || cliente.criadoEmTexto || cliente.dataCadastro || cliente.createdAt);
  }

  function dataAtualizacaoCliente(cliente = {}) {
    return dataClienteFormatada(cliente.atualizadoEm || cliente.atualizadoEmTexto || cliente.ultimaMovimentacaoTexto || cliente.updatedAt || cliente.dataAtualizacao || cliente.criadoEm || cliente.criadoEmTexto);
  }

  function badgeStatusCliente(status = "") {
    const meta = statusClienteMeta(status);
    return `<span class="vendedor-status-badge ${meta.classe}">${esc(meta.rotulo)}</span>`;
  }

  function chipsRapidosClientesVendedor() {
    const itens = clientesAbaAtual === "leads"
      ? [["todos", "Todos"], ["aguardando", "Aguardando"], ["atendimento", "Em atendimento"], ["retorno", "Retorno"], ["encerrados", "Encerrados"]]
      : [["todos", "Todos"], ["ativos", "Ativos"], ["inativos", "Inativos"], ["criados", "Criados por mim"]];
    return `<div class="vendedor-clientes-chips" aria-label="Filtros rápidos">${itens.map(([valor, rotulo]) => `<button type="button" class="vendedor-cliente-chip ${filtroRapidoClientesVendedor === valor ? "active" : ""}" onclick="aplicarFiltroRapidoClientesVendedor('${valor}')">${rotulo}</button>`).join("")}</div>`;
  }

  function kpisClientesVendedor(lista = []) {
    const resumo = clientesResumoPesquisa(clientesPesquisaExecutada ? lista : []);
    return `<div class="vendedor-clientes-kpis vendedor-clientes-kpis-color" aria-label="Resumo da pesquisa">${resumo.itens.map(item => `<div class="${item.classe}"><span class="material-symbols-rounded" aria-hidden="true">${item.icone}</span><div><small>${item.titulo}</small><strong>${clientesPesquisaExecutada ? item.valor : 0}</strong></div></div>`).join("")}</div>`;
  }

  function tabelaClientesVendedor(lista = []) {
    return `<div class="vendedor-clientes-table-wrap"><table class="vendedor-clientes-table">
      <colgroup>
        <col class="col-nome"><col class="col-documento"><col class="col-status"><col class="col-score"><col class="col-origem"><col class="col-cadastro"><col class="col-atualizacao"><col class="col-acoes">
      </colgroup>
      <thead><tr><th>Nome completo</th><th>Documento</th><th>Status</th><th>Score</th><th>Origem</th><th>Data cadastro</th><th>Última atualização</th><th>Ações</th></tr></thead><tbody>${lista.map(linhaTabelaClienteVendedor).join("")}</tbody></table></div>`;
  }

  function linhaTabelaClienteVendedor(cliente) {
    const clienteId = idCliente(cliente);
    const status = statusClienteVendedor(cliente);
    const meta = statusClienteMeta(status);
    const situacao = situacaoFinanceiraCliente(cliente);
    const whatsapp = telefoneWhatsappCliente(cliente);
    const nome = cliente.nomeCompleto || cliente.nome || cliente.apelido || "Cliente";
    return `<tr class="status-${meta.classe} situacao-${situacao.classe}" tabindex="0" title="Abrir opções do cliente" onclick="abrirDrawerClienteVendedor('${esc(clienteId)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirDrawerClienteVendedor('${esc(clienteId)}')}">
      <td><div class="vendedor-cliente-table-nome"><strong>${esc(nome)}</strong><small>${esc(situacao.rotulo)}</small></div></td>
      <td>${esc(cliente.documento || cliente.cpfCnpj || "-")}</td>
      <td>${badgeStatusCliente(status)}</td>
      <td><span class="vendedor-score-badge">${scoreCliente(cliente)}</span></td>
      <td>${esc(origemClienteVendedor(cliente))}</td>
      <td>${dataCadastroCliente(cliente)}</td>
      <td>${dataAtualizacaoCliente(cliente)}</td>
      <td><div class="vendedor-table-actions"><button type="button" class="icon-action whatsapp" title="WhatsApp" ${whatsapp ? "" : "disabled"} onclick="event.stopPropagation();abrirWhatsAppClienteVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">chat</span></button><button type="button" class="icon-action primary" title="${esc(rotuloAcaoVendaCliente(cliente))}" ${clientePodeIniciarNovaVenda(cliente) ? "" : "disabled"} onclick="event.stopPropagation();selecionarClienteNovaVendaVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">shopping_cart</span></button></div></td>
    </tr>`;
  }

  function cardClienteMobileVendedor(cliente) {
    const clienteId = idCliente(cliente);
    const status = statusClienteVendedor(cliente);
    const whatsapp = telefoneWhatsappCliente(cliente);
    const meta = statusClienteMeta(status);
    const situacao = situacaoFinanceiraCliente(cliente);
    const nome = cliente.nomeCompleto || cliente.nome || cliente.apelido || "Cliente";
    return `<article class="vendedor-cliente-mobile-card status-${meta.classe} situacao-${situacao.classe}" tabindex="0" title="Abrir opções do cliente" onclick="abrirDrawerClienteVendedor('${esc(clienteId)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirDrawerClienteVendedor('${esc(clienteId)}')}">
      <div class="vendedor-cliente-mobile-top"><div><span class="vendedor-tipo-badge ${clienteEmFluxoLead(cliente) ? "lead" : "cliente"}">${tipoRegistroClienteVendedor(cliente)}</span><h3>${esc(nome)}</h3><p>${esc(cliente.documento || cliente.cpfCnpj || "Sem documento")}</p></div><span class="vendedor-score-badge">${scoreCliente(cliente)}</span></div>
      <div class="vendedor-cliente-mobile-meta">${badgeStatusCliente(status)}<span>${esc(origemClienteVendedor(cliente))}</span><span>Cadastro: ${dataCadastroCliente(cliente)}</span><span>Atualização: ${dataAtualizacaoCliente(cliente)}</span></div>
      <div class="vendedor-cliente-mobile-actions"><button type="button" class="ghost-btn vendedor-cliente-btn-whatsapp" ${whatsapp ? "" : "disabled"} onclick="event.stopPropagation();abrirWhatsAppClienteVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">chat</span>WhatsApp</button><button type="button" class="primary-btn vendedor-cliente-btn-vender" ${clientePodeIniciarNovaVenda(cliente) ? "" : "disabled"} onclick="event.stopPropagation();selecionarClienteNovaVendaVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">shopping_cart</span>${esc(rotuloAcaoVendaCliente(cliente))}</button></div>
    </article>`;
  }

  function renderClientesVendedor(opcoes = {}) {
    const forcarLista = opcoes === true || opcoes?.forcar === true;
    if (clienteFormularioAbertoId && (!forcarLista||leadCadastroAtual)) return;
    clienteFormularioAbertoId = "";
    const tela = document.getElementById("clientes");
    if (!tela || perfil(usuarioAtual || State.getUsuario?.()) !== "vendedor") return;
    const buscaAnterior = preservarValor("buscaClientesVendedorInput");
    const lista = clientesPesquisaExecutada ? clientesFiltradosVendedor() : [];
    const disponiveisNaAba = clientesDoVendedor().filter(cliente =>
      clientesAbaAtual === "leads" ? clienteEmFluxoLead(cliente) : !clienteEmFluxoLead(cliente)
    ).length;
    const estadoInicial = `<div class="empty-state-operacao vendedor-keep vendedor-clientes-estado-inicial"><span class="material-symbols-rounded">manage_search</span><strong>${disponiveisNaAba} registro(s) disponíveis nesta aba</strong><p>Use a busca ou os filtros para localizar seus clientes.</p></div>`;
    const estadoVazio = `<div class="empty-state-operacao vendedor-keep"><span class="material-symbols-rounded">person_search</span><strong>Nenhum resultado encontrado</strong><p>Ajuste a pesquisa, a aba ou os filtros.</p></div>`;
    tela.dataset.vendedorClientesMontado = "true";
    observarClientesVendedor();
    tela.innerHTML = `
      <div class="section-card vendedor-clientes-gestao vendedor-clientes-v24">
        <header class="section-header vendedor-clientes-heading vendedor-clientes-header"><div><h2>Clientes</h2></div></header>
        ${kpisClientesVendedor(lista)}
        <div class="vendedor-clientes-tabs" role="tablist" aria-label="Clientes do vendedor">
          <button type="button" class="${clientesAbaAtual === "leads" ? "active" : ""}" onclick="trocarAbaClientesVendedor('leads')"><span class="material-symbols-rounded">campaign</span>Leads recebidos</button>
          <button type="button" class="${clientesAbaAtual === "carteira" ? "active" : ""}" onclick="trocarAbaClientesVendedor('carteira')"><span class="material-symbols-rounded">group</span>Minha carteira</button>
        </div>
        <div class="vendedor-operacao-barra vendedor-clientes-barra">
          <label class="vendedor-operacao-busca" for="buscaClientesVendedorInput"><span class="material-symbols-rounded">search</span><input id="buscaClientesVendedorInput" type="search" placeholder="Pesquisar clientes" aria-label="Buscar por nome, documento ou telefone" value="${esc(buscaAnterior)}" onkeydown="if(event.key==='Enter'){event.preventDefault();executarPesquisaClientesVendedor()}"></label>
          <button class="ghost-btn vendedor-filtro-btn" type="button" aria-label="Filtros" onclick="abrirFiltrosClientesVendedor()"><span class="material-symbols-rounded">tune</span>Filtros</button>
          <button class="ghost-btn vendedor-buscar-btn" type="button" aria-label="Buscar clientes" onclick="executarPesquisaClientesVendedor()"><span class="material-symbols-rounded">search</span>Buscar</button>
          <button class="primary-btn vendedor-cliente-create" type="button" aria-label="Criar cliente" title="Criar cliente" onclick="abrirFormularioClienteVendedor()"><span class="material-symbols-rounded" aria-hidden="true">add</span><span>Criar cliente</span></button>
        </div>
        ${chipsRapidosClientesVendedor()}
        <div class="vendedor-clientes-resultados">${clientesPesquisaExecutada ? (lista.length ? `${tabelaClientesVendedor(lista)}<div class="vendedor-clientes-mobile">${lista.map(cardClienteMobileVendedor).join("")}</div>` : (clientesAbaAtual === "leads" && indicacoesSemClienteVisivel().length ? "" : estadoVazio)) : estadoInicial}${renderLeadsRecebidosSemFicha()}</div>
        <div class="vendedor-operacao-contador vendedor-clientes-contador-final">${clientesPesquisaExecutada ? `${lista.length + (clientesAbaAtual === "leads" ? indicacoesSemClienteVisivel().length : 0)} resultado(s) nesta visão.` : "Nenhuma pesquisa realizada."}</div>
        ${drawerFiltrosClientes()}
      </div>`;
    limparBlocosClientesLegadosVendedor();
    tela.querySelectorAll("[data-lead-id]").forEach(botao => {
      const abrir=()=>abrirLeadsRecebidosVendedor(botao.dataset.leadId).catch(error=>{
        UIHelpers?.alerta?.(error?.message||"Não foi possível abrir o lead.");
      });
      botao.addEventListener("click",abrir);
      botao.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();abrir();}});
    });
    [0, 50, 150, 300, 700, 1200].forEach(ms => setTimeout(limparBlocosClientesLegadosVendedor, ms));
  }

  function switchCliente(id, titulo, subtitulo) {
    const checked = document.getElementById(id)?.checked ? "checked" : "";
    return `<label class="vendedor-switch"><input id="${id}" type="checkbox" ${checked}><span></span><strong>${titulo}</strong><small>${subtitulo}</small></label>`;
  }

  function drawerFiltrosClientes() {
    const filtros = filtrosClientesVendedor();
    return `<div id="filtrosClientesVendedor" class="vendedor-filtros-drawer${filtrosClientesAbertos ? " open" : ""}" ${filtrosClientesAbertos ? "" : "hidden"}>
      <div class="vendedor-filtros-overlay" onclick="fecharFiltrosClientesVendedor()"></div>
      <aside class="vendedor-filtros-side" aria-label="Filtros de clientes">
        <div class="vendedor-filtros-head"><div><h3>Filtros avançados</h3><p>Use apenas quando precisar refinar a pesquisa.</p></div><button type="button" class="ghost-btn" aria-label="Fechar filtros" onclick="fecharFiltrosClientesVendedor()"><span class="material-symbols-rounded">close</span></button></div>
        <div class="vendedor-filtros-body">
          <section><strong>Período</strong><div class="vendedor-filtros-periodo"><label>Data inicial<input id="filtroClientesDataInicioVendedor" type="date" value="${esc(filtros.dataInicio)}"></label><label>Data final<input id="filtroClientesDataFimVendedor" type="date" value="${esc(filtros.dataFim)}"></label></div></section>
          <section><strong>Características</strong><div class="vendedor-switches vendedor-filtros-switches">
            ${switchCliente("filtroClientesLeadsVendedor", "Origem Leads", "Cadastros que vieram do setor de leads")}
            ${switchCliente("filtroClientesCriadosVendedor", "Criados por mim", "Cadastros feitos pelo vendedor")}
            ${switchCliente("filtroClientesAtivosVendedor", "Com venda ativa", "Possuem saldo devedor")}
            ${switchCliente("filtroClientesInativosVendedor", "Sem venda ativa", "Sem saldo devedor")}
          </div></section>
        </div>
        <div class="vendedor-filtros-actions"><button class="ghost-btn" type="button" onclick="limparFiltrosClientesVendedor()">Limpar</button><button class="primary-btn" type="button" onclick="aplicarFiltrosClientesVendedor()">Aplicar filtros</button></div>
      </aside>
    </div>`;
  }

  function abrirFiltrosClientes() { filtrosClientesAbertos = true; renderClientesVendedor({ forcar: true }); }
  function fecharFiltrosClientes() { filtrosClientesAbertos = false; renderClientesVendedor({ forcar: true }); }
  function aplicarFiltrosClientes() { filtrosClientesAbertos = false; if (clientesPesquisaExecutada) executarPesquisaClientesVendedor(); else renderClientesVendedor({ forcar: true }); }
  function limparFiltrosClientes() {
    ["filtroClientesLeadsVendedor", "filtroClientesCriadosVendedor", "filtroClientesAtivosVendedor", "filtroClientesInativosVendedor"].forEach(id => { const el = document.getElementById(id); if (el) el.checked = false; });
    ["filtroClientesDataInicioVendedor", "filtroClientesDataFimVendedor"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    filtrosClientesAbertos = false;
    filtroRapidoClientesVendedor = "todos";
    renderClientesVendedor({ forcar: true });
  }

  function dataClienteFormatada(valor) {
    if (!valor) return "-";
    let bruto = valor;
    if (typeof valor?.toDate === "function") bruto = valor.toDate().toISOString();
    else if (valor?.seconds) bruto = new Date(valor.seconds * 1000).toISOString();
    const data = texto(bruto).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return "-";
    return data.split("-").reverse().join("/");
  }

  function telefoneWhatsappCliente(cliente = {}) {
    let digitos = texto(cliente.telefonePrincipal || cliente.telefone || cliente.celular || cliente.whatsapp).replace(/\D/g, "");
    if (!digitos) return "";
    return digitos.startsWith("55") ? digitos : `55${digitos}`;
  }

  function montarTela() {
    const tela = document.getElementById("cobrancas");
    if (!tela) return null;
    tela.dataset.vendedorOperacaoMontada = "true";
    tela.dataset.modulo = "cobrancas";
    tela.dataset.permissao = "cobrancas.ver";
    tela.innerHTML = `
      <div class="section-card vendedor-operacao-unificada">
        <div class="section-header vendedor-operacao-header">
          <div>
            <h2 id="vendedorOperacaoTitulo">Cobranças</h2>
          </div>
        </div>

        <div class="vendedor-operacao-topbar">
          <div class="operacao-tabs-clean vendedor-operacao-tabs" role="tablist" aria-label="Operação do vendedor">
            <button id="tabCobrancasBtn" class="btn tab-operacao-clean active" type="button" role="tab" aria-selected="true" aria-controls="abaCobrancas" tabindex="0" onclick="abrirAbaVendasCobrancas('cobrancas')"><svg class="vendedor-operacao-aba-icone" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-2-1-2 1-2-1-2 1-2-1-2 1V3Z"/><path d="M9 8h6m-6 4h6m-6 4h4"/></svg><span>Cobranças</span></button>
            <button id="tabVendasDiaBtn" class="btn tab-operacao-clean" type="button" role="tab" aria-selected="false" aria-controls="abaVendasDia" tabindex="-1" onclick="abrirAbaVendasCobrancas('vendas')"><svg class="vendedor-operacao-aba-icone" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3 12 9-9h7l2 2v7l-9 9-9-9Z"/><circle cx="16" cy="8" r="1"/></svg><span>Vendas</span></button>
            <button class="btn tab-operacao-clean vendedor-fechar-caixa-topo" id="btnFecharCaixaCobrancas" onclick="abrirAbaVendasCobrancas('fechamento')" type="button" role="tab" aria-selected="false" aria-controls="abaFechamentoCaixa" tabindex="-1"><svg class="vendedor-operacao-aba-icone" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h11v6H5zM4 11h14l2 6v3H3v-3l1-6Zm3 6h9"/><path d="M8 8h5"/></svg><span>Fechar caixa</span></button>
          </div>
          <p id="vendedorOperacaoSubtitulo" hidden></p>
        </div>

        <div id="abaCobrancas" role="tabpanel" aria-labelledby="tabCobrancasBtn">
          <div class="vendedor-operacao-barra">
            <label class="vendedor-operacao-busca" for="buscaCobrancaInput">
              <span class="material-symbols-rounded">search</span>
              <input id="buscaCobrancaInput" aria-label="Buscar cliente em cobranças" type="search" placeholder="Buscar cliente" oninput="buscarCobrancasVendedor()" onkeydown="if(event.key==='Enter'){event.preventDefault();buscarCobrancasVendedor()}">
            </label>
            <button class="ghost-btn vendedor-filtro-btn" type="button" aria-label="Filtros de cobranças" onclick="toggleFiltrosCobrancasVendedor()"><span class="material-symbols-rounded">tune</span>Filtros</button>
          </div>
          <div id="filtrosCobrancasVendedor" class="vendedor-filtros-panel" hidden>
            <div class="vendedor-filtros-grid">
              <div class="vendedor-filtro-grupo-titulo">Baixas do dia</div>
              <label class="vendedor-check"><input id="filtroCobrancaPendente" type="checkbox"><span>Sem baixa <span class="vendedor-filtro-contagem" data-cobranca-contagem="pendentes">0</span></span></label>
              <label class="vendedor-check"><input id="filtroCobrancaPago" type="checkbox"><span>Pagos <span class="vendedor-filtro-contagem" data-cobranca-contagem="pagos">0</span></span></label>
              <label class="vendedor-check"><input id="filtroCobrancaNaoPago" type="checkbox"><span>Não pagos <span class="vendedor-filtro-contagem" data-cobranca-contagem="naoPagos">0</span></span></label>
              <div class="vendedor-filtro-grupo-titulo">Situação financeira</div>
              <label class="vendedor-check"><input id="filtroCobrancaAtrasado" type="checkbox"><span>Atrasados <span class="vendedor-filtro-contagem" data-cobranca-contagem="atrasados">0</span></span></label>
              <label class="vendedor-check"><input id="filtroCobrancaEmDia" type="checkbox"><span>Em dia <span class="vendedor-filtro-contagem" data-cobranca-contagem="emDia">0</span></span></label>
              <label class="vendedor-check"><input id="filtroCobrancaAdiantado" type="checkbox"><span>Adiantados <span class="vendedor-filtro-contagem" data-cobranca-contagem="adiantados">0</span></span></label>
              <div class="vendedor-filtro-grupo-titulo">Ordenação</div>
              <label><span>Ordenar</span><select id="ordenarCobrancas"><option value="nome_az">Nome A → Z</option><option value="nome_za">Nome Z → A</option><option value="saldo_maior">Maior saldo</option><option value="saldo_menor">Menor saldo</option><option value="atrasado">Mais atrasados</option></select></label>
            </div>
            <div class="vendedor-filtros-actions"><button class="ghost-btn" type="button" onclick="limparFiltrosCobrancasVendedor()">Limpar</button><button class="primary-btn" type="button" onclick="buscarCobrancasVendedor()">Aplicar filtros</button></div>
          </div>
          <div id="listaCobrancas"></div>
          <div class="fechamento-status-clean vendedor-fechamento-status" id="statusFechamentoCobrancasFinal" role="status" aria-live="polite"></div>
        </div>

        <div id="abaVendasDia" role="tabpanel" aria-labelledby="tabVendasDiaBtn" style="display:none">
          <div class="vendedor-operacao-barra vendedor-vendas-barra">
            <label class="vendedor-operacao-busca" for="buscaVendaVendedorInput">
              <span class="material-symbols-rounded">search</span>
              <input id="buscaVendaVendedorInput" aria-label="Buscar nas vendas do período selecionado" type="search" placeholder="Buscar venda" oninput="renderVendasDia()" autocomplete="off">
            </label>
            <button class="ghost-btn vendedor-filtro-btn" type="button" aria-label="Filtros de vendas" onclick="toggleFiltrosVendasVendedor()"><span class="material-symbols-rounded">tune</span>Filtros</button>
          </div>
          <div id="filtrosVendasVendedor" class="vendedor-filtros-panel" hidden>
            <div class="vendedor-filtros-grid">
              <div class="vendedor-filtro-grupo-titulo">Período de vendas</div>
              <label><span>Exibir</span><select id="filtroVendaEscopo"><option value="caixa">Caixa atual</option><option value="hoje">Hoje (data real)</option></select></label>
              <div class="vendedor-filtro-grupo-titulo">Situação das vendas</div>
              <label class="vendedor-check"><input id="filtroVendaAtiva" type="checkbox"><span>Ativas</span></label>
              <label class="vendedor-check"><input id="filtroVendaQuitada" type="checkbox"><span>Quitadas</span></label>
              <label class="vendedor-check"><input id="filtroVendaCancelada" type="checkbox"><span>Canceladas</span></label>
              <div class="vendedor-filtro-grupo-titulo">Tipo de operação</div>
              <label class="vendedor-check"><input id="filtroVendaNova" type="checkbox"><span>Novas</span></label>
              <label class="vendedor-check"><input id="filtroVendaRenovacao" type="checkbox"><span>Renovações</span></label>
            </div>
            <div class="vendedor-filtros-actions"><button class="ghost-btn" type="button" onclick="limparFiltrosVendasVendedor()">Limpar</button><button class="primary-btn" type="button" onclick="renderVendasDia()">Aplicar filtros</button></div>
          </div>
          <div id="vendasEscopoAtual" class="vendedor-vendas-sync" role="status" aria-live="polite"></div>
          <div id="contadorVendasDia" class="vendedor-operacao-contador" aria-live="polite"></div>
          <div id="vendasDiaSincronizacao" class="vendedor-vendas-sync" role="status" aria-live="polite" hidden></div>
          <div id="listaVendasDia" class="vendedor-vendas-dia"></div>
          <div class="vendedor-nova-venda-acoes">
            <button id="btnNovaVendaOperacao" class="primary-btn vendedor-nova-venda-btn" type="button" onclick="abrirListaNovaVendaVendedor()" aria-label="Criar nova venda"><span class="material-symbols-rounded" aria-hidden="true">add</span><span>Nova venda</span></button>
          </div>
        </div>

        <div id="abaFechamentoCaixa" class="vendedor-fechamento-painel" role="tabpanel" aria-labelledby="btnFecharCaixaCobrancas" style="display:none">
          <div class="vendedor-fechamento-abertura">
            <h3>Conferência do caixa</h3>
            <p>Consulte o saldo, os movimentos e as visitas do seu caixa atual.</p>
          </div>
        </div>
      </div>`;
    // Este botão é recriado ao mudar de módulo: revalidar o estado do DOM
    // imediatamente, independentemente da janela inicial do observer.
    tela.querySelector(".vendedor-operacao-tabs")?.addEventListener("keydown", navegarAbasOperacaoVendedor);
    window.IntegroVendedorFechamentoCaixa?.atualizarBotaoFechamento?.();
    return tela;
  }

  function configurarDashboardVendedor() {
    const dashboard = document.getElementById("dashboard");
    if (!dashboard) return;
    // M06: camada visual específica do vendedor. Não altera dados nem demais perfis.
    if (!document.getElementById("integro-dashboard-vendedor-pro-script")) {
      const proScript = document.createElement("script");
      proScript.id = "integro-dashboard-vendedor-pro-script";
      proScript.src = "js/dashboard-vendedor-pro.js?v=20261120-m06-referencia-aprovada4&compacto=20261222&recolhido=20261226";
      proScript.async = true;
      document.head.appendChild(proScript);
    }
    dashboard.dataset.dashboardInitialView = "visao-geral";
    dashboard.querySelectorAll("[data-dashboard-view]").forEach(botao => {
      if (botao.dataset.dashboardView === "visao-geral") {
        botao.hidden = false;
        botao.style.removeProperty("display");
        botao.classList.add("active");
      } else {
        botao.remove();
      }
    });
    dashboard.querySelectorAll("[data-dashboard-views]").forEach(bloco => {
      const visoes = texto(bloco.dataset.dashboardViews).split(",").map(v => v.trim());
      bloco.hidden = !visoes.includes("visao-geral");
    });
    const label = dashboard.querySelector("[data-dashboard-menu-label]");
    if (label) label.textContent = "Visão geral";
    try { window.IntegroDashboardNavigation?.selecionar?.("visao-geral"); } catch (_) {}
    dashboard.querySelector('[data-dashboard-view="visao-geral"]')?.click();
    sincronizarMovimentosDashboardVendedor(false);
  }

  let dashboardCaixaConfirmadoChave = "";
  let dashboardConsultaCaixa = null;
  let dashboardRevisaoHistorica = null;
  function renderizarDashboardVendedorConfirmado({ inicio, fim, manual = false } = {}) {
    const dashboard = document.getElementById("dashboard");
    if (!dashboard || perfil(State.getUsuario?.() || usuarioAtual) !== "vendedor") return false;
    const caixa = caixaAberto();
    const dia = dataCaixa();
    if (manual && caixa && (inicio !== dia || fim !== dia)) {
      dashboardCaixaConfirmadoChave = "";
      dashboard.dataset.caixaConferencia = "historico";
      return false;
    }
    const tenant = texto(State.getTenantId?.());
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid);
    const id = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    const sessao = texto(window.IntegroV27Session?.sessionId?.());
    const chave = tenant && uid && id ? JSON.stringify([tenant,uid,sessao,id,dia]) : "";
    const revisaoFechada=caixa?.revisaoAtiva===true&&window.IntegroV27Session?.emRevisao?.()===true&&
      !["ABERTO","REABERTO"].includes(texto(caixa.status).toUpperCase());
    if(revisaoFechada&&chave){
      const registro=dashboardRevisaoHistorica;
      if(registro?.chave===chave&&registro.snapshot){
        if(!manual){for(const campo of ["dashboardDataInicio","dashboardDataFim"]){const el=document.getElementById(campo);if(el)el.value=dia;}}
        const ok=sincronizarCardsDashboardComFechamento({snapshot:registro.snapshot});
        if(ok){dashboard.dataset.caixaConferencia="confirmado";dashboardCaixaConfirmadoChave=chave;
          const sub=document.getElementById("kpiCaixaAtualSub");if(sub)sub.textContent="Caixa encerrado em revisão · "+dia;}
        return true;
      }
      dashboard.dataset.caixaConferencia="pendente";
      for(const campo of ["kpiCaixaAtual","kpiCarteira","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas","kpiRecebidoHoje","kpiGastosHoje","kpiDespesasValor","kpiRetiradasValor"]){
        const el=document.getElementById(campo);if(el)el.textContent="—";
      }
      if(registro?.chave!==chave){
        const pendente={chave};dashboardRevisaoHistorica=pendente;
        const db=window.db||window.firebase?.firestore?.();
        void db.collection("fechamentos_caixa").doc("fechamento_"+id).get({source:"server"}).then(doc=>{
          const d=doc.exists?doc.data():null;
          if(dashboardRevisaoHistorica!==pendente||texto(State.getTenantId?.())!==tenant||texto(window.firebase?.auth?.()?.currentUser?.uid)!==uid||
            texto(window.IntegroV27Session?.caixaId?.())!==id||texto(window.IntegroV27Session?.sessionId?.())!==sessao)return;
          if(!d||d.clientePlataformaId!==tenant||d.vendedorAuthUid!==uid||d.caixaId!==id||d.dataOperacional!==dia||!d.snapshotAuditoria)throw Error("Fechamento histórico não confirmado.");
          pendente.snapshot={...d.snapshotAuditoria,caixaId:id,dataOperacional:dia};
          renderizarDashboardVendedorConfirmado({inicio:dia,fim:dia,manual:false});
        }).catch(()=>{if(dashboardRevisaoHistorica===pendente){dashboardRevisaoHistorica=null;const sub=document.getElementById("kpiCaixaAtualSub");if(sub)sub.textContent="Fechamento histórico indisponível · consulte a jornada."; }});
      }
      return true;
    }
    const servico = window.IntegroVendedorFechamentoCaixa;
    const resumo = chave ? servico?.obterResumoCompartilhado?.(caixa) : null;
    const snapshot = resumo?.snapshot;
    const campos = ["caixaFinalEsperadoCentavos","carteiraFinalCentavos","carteiraInicialCentavos",
      "totalVendasCentavos","totalVendasNovasCentavos","totalVendasRenovadasCentavos","totalPagamentosCentavos",
      "totalPrevistoCentavos","totalGastosCentavos","totalRetiradasCentavos","totalRecolhimentosCentavos"];
    const valido = chave && resumo && !resumo.desatualizado &&
      texto(snapshot?.caixa?.id || snapshot?.caixaId) === id &&
      caixaPertenceSessaoVendedor(snapshot?.caixa,State.getUsuario?.() || usuarioAtual,tenant) &&
      texto(snapshot?.dataOperacional) === dia && campos.every(campo=>Number.isSafeInteger(snapshot[campo]));
    if (valido && sincronizarCardsDashboardComFechamento()) {
      dashboardCaixaConfirmadoChave = chave;
      dashboard.dataset.caixaConferencia = "confirmado";
      return true;
    }
    const anteriorMesmoCaixa = !!chave && dashboardCaixaConfirmadoChave === chave;
    dashboard.dataset.caixaConferencia = anteriorMesmoCaixa ? "atualizando" : "pendente";
    if (!anteriorMesmoCaixa) {
      dashboardCaixaConfirmadoChave = "";
      for (const campo of ["kpiCaixaAtual","kpiCarteira","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas",
        "kpiRecebidoHoje","kpiGastosHoje","kpiDespesasValor","kpiRetiradasValor","recebidoProgressPct"]) {
        const el = document.getElementById(campo); if (el) el.textContent = "—";
      }
      for (const campo of ["kpiCarteiraTrend","kpiVendasHojeSub","kpiGastosHojeSub","recebidoProgressLabel","recebidoProgressSub"]) {
        const el = document.getElementById(campo); if (el) el.textContent = "Aguardando conferência";
      }
      const fill = document.getElementById("recebidoProgressFill");
      if (fill?.style) fill.style.width = "0%";
      const grafico = document.getElementById("dashboardEvolutionChart");
      if (grafico) grafico.textContent = "Aguardando dados confirmados do caixa.";
      for (const campo of ["sparkCarteira","sparkCaixas","sparkVendas","sparkRecebido","sparkGastos"]) {
        const el = document.getElementById(campo); if (el) el.textContent = "";
      }
    }
    const sub = document.getElementById("kpiCaixaAtualSub");
    if (sub) sub.textContent = anteriorMesmoCaixa
      ? "Atualizando · última conferência exibida"
      : resumo && !resumo.desatualizado ? "Conferência incompleta ou incompatível · consulte o fechamento"
      : "Aguardando conferência no Firebase";
    // A consulta oficial é compartilhada com o fechamento, sem duplicar
    // requisições. O observador do caixa cuida das novas tentativas.
    if (chave && servico?.atualizarResumoCompartilhado && dashboardConsultaCaixa?.chave !== chave) {
      const tentativa = {chave};
      dashboardConsultaCaixa = tentativa;
      Promise.resolve(servico.atualizarResumoCompartilhado({caixa})).catch(() => {
        const caixaAtual = caixaAberto();
        if (dashboardConsultaCaixa !== tentativa || texto(State.getTenantId?.()) !== tenant ||
            texto(window.firebase?.auth?.()?.currentUser?.uid) !== uid ||
            texto(window.IntegroV27Session?.sessionId?.()) !== sessao ||
            texto(caixaAtual?.id || caixaAtual?.caixaId || caixaAtual?.docId) !== id ||
            dashboard.dataset.caixaConferencia === "historico") return;
        if (dashboard.dataset.caixaConferencia !== "confirmado" && sub)
          sub.textContent = anteriorMesmoCaixa ? "Conferência pendente · último valor confirmado"
            : "Não foi possível conferir o caixa. Verifique a conexão.";
      }).finally(() => {
        if (dashboardConsultaCaixa === tentativa) dashboardConsultaCaixa = null;
      });
    }
    return true;
  }

  function sincronizarCardsDashboardComFechamento(resumoHistorico=null) {
    const caixa = caixaAberto();
    const compartilhar = resumoHistorico || window.IntegroVendedorFechamentoCaixa?.obterResumoCompartilhado?.(caixa);
    if (!compartilhar || compartilhar.desatualizado || !caixa) return false;
    const dashboard = document.getElementById("dashboard");
    if (!dashboard || perfil(usuarioAtual || State.getUsuario?.()) !== "vendedor") return false;
    const dia = dataCaixa();
    const inicio = texto(document.getElementById("dashboardDataInicio")?.value || dia);
    const fim = texto(document.getElementById("dashboardDataFim")?.value || dia);
    // Filtros de período histórico devem continuar com suas próprias consultas.
    if (inicio !== dia || fim !== dia) return false;
    const snapshot = compartilhar.snapshot || {};
    const caixaId = texto(caixa.id || caixa.caixaId || caixa.docId);
    const retornoId = texto(snapshot.caixa?.id || snapshot.caixa?.caixaId || snapshot.caixaId);
    if (retornoId !== caixaId || (snapshot.dataOperacional && snapshot.dataOperacional !== dia)) return false;
    const dinheiro = centavos => (centavos / 100).toLocaleString("pt-BR", { style:"currency", currency:"BRL" });
    const atualizar = (id, valor) => {
      if (!Number.isSafeInteger(valor)) return;
      const el = document.getElementById(id);
      if (el) el.textContent = dinheiro(valor);
    };
    const vendasNovas = snapshot.totalVendasNovasCentavos;
    const renovacoes = snapshot.totalVendasRenovadasCentavos;
    const vendasTotal = Number.isSafeInteger(snapshot.totalVendasCentavos)
      ? snapshot.totalVendasCentavos
      : Number.isSafeInteger(vendasNovas) && Number.isSafeInteger(renovacoes)
        ? vendasNovas + renovacoes : null;
    // Cartões comuns leem exatamente a MESMA conferência oficial do fechamento,
    // sem duplicar consultas ao Firestore nem usar dados de outras empresas.
    const divergente = (snapshot.inconsistencias || []).includes("CAIXA_DIFERENTE_DO_LEDGER");
    if (divergente) {
      const valorCaixa = document.getElementById("kpiCaixaAtual");
      if (valorCaixa) valorCaixa.textContent = "—";
    } else atualizar("kpiCaixaAtual", snapshot.caixaFinalEsperadoCentavos);
    atualizar("kpiCarteira", snapshot.carteiraFinalCentavos);
    if (Number.isSafeInteger(snapshot.carteiraFinalCentavos) &&
        Number.isSafeInteger(snapshot.carteiraInicialCentavos)) {
      const anterior = snapshot.carteiraInicialCentavos;
      const diferenca = snapshot.carteiraFinalCentavos - anterior;
      const tendencia = document.getElementById("kpiCarteiraTrend");
      if (tendencia) {
        tendencia.className = "kpi-trend " + (anterior > 0 ? (diferenca >= 0 ? "up" : "down") : "neutral");
        tendencia.textContent = anterior > 0
          ? (diferenca >= 0 ? "↑ Subiu " : "↓ Desceu ") +
            (Math.abs(diferenca / anterior * 100)).toLocaleString("pt-BR", {maximumFractionDigits:1}) +
            "% vs. carteira inicial do caixa"
          : "Sem carteira anterior para comparar";
      }
    }
    atualizar("kpiVendasHoje", vendasTotal);
    atualizar("kpiVendasNovas", vendasNovas);
    atualizar("kpiVendasRenovadas", renovacoes);
    atualizar("kpiRecebidoHoje", snapshot.totalPagamentosCentavos);
    if (Number.isSafeInteger(snapshot.totalPrevistoCentavos) &&
        Number.isSafeInteger(snapshot.totalPagamentosCentavos)) {
      const previsto = snapshot.totalPrevistoCentavos;
      const pago = snapshot.totalPagamentosCentavos;
      const porcentagem = previsto > 0 ? Math.min(100, Math.max(0, pago / previsto * 100)) : 0;
      const progresso = document.getElementById("recebidoProgressFill");
      if (progresso?.style) progresso.style.width = porcentagem.toFixed(1) + "%";
      const pct = document.getElementById("recebidoProgressPct");
      if (pct) pct.textContent = Math.round(porcentagem) + "%";
      const label = document.getElementById("recebidoProgressLabel");
      if (label) label.textContent = dinheiro(previsto);
      const sub = document.getElementById("recebidoProgressSub");
      if (sub) sub.textContent = "Recolhido " + dinheiro(pago) + " de " + dinheiro(previsto);
    }
    atualizar("kpiDespesasValor", snapshot.totalGastosCentavos);
    if (Number.isSafeInteger(snapshot.totalRetiradasCentavos) &&
        Number.isSafeInteger(snapshot.totalRecolhimentosCentavos)) {
      const retiros = snapshot.totalRetiradasCentavos + snapshot.totalRecolhimentosCentavos;
      atualizar("kpiRetiradasValor", retiros);
      if (Number.isSafeInteger(snapshot.totalGastosCentavos)) atualizar("kpiGastosHoje", snapshot.totalGastosCentavos + retiros);
    }
    const vendasSub = document.getElementById("kpiVendasHojeSub");
    if (vendasSub) vendasSub.textContent = Number.isSafeInteger(snapshot.quantidadeVendas)
      ? snapshot.quantidadeVendas + " venda(s) no caixa" : "Movimentos conferidos";
    const gastosSub = document.getElementById("kpiGastosHojeSub");
    if (gastosSub) gastosSub.textContent = "Gastos e retiros conferidos";
    const sub = document.getElementById("kpiCaixaAtualSub");
    if (sub) sub.textContent = (divergente ? "Saldo divergente · confira o caixa e o extrato · " : snapshot.inconsistencias?.length
      ? "Conferência com alertas · consulte o fechamento · "
      : "Caixa conferido no Firebase às ") +
      new Date(compartilhar.confirmadoEm).toLocaleTimeString("pt-BR", {
        timeZone:"America/Sao_Paulo", hour:"2-digit", minute:"2-digit"
      });
    return true;
  }

  function recalcularDashboardVendedor(origem = "vendedor") {
    try {
      if (typeof window.renderizarDashboardGerencialComCache === "function") {
        const resultado = window.renderizarDashboardGerencialComCache({ tempoReal: true, origem });
        return resultado;
      }
      if (typeof window.atualizarDashboardGerencialReal === "function") {
        const resultado = window.atualizarDashboardGerencialReal();
        return resultado;
      }
      return window.renderDashboardMasterLocal?.();
    } catch (erro) {
      console.warn("[ÍNTEGRO VENDEDOR] Não foi possível recalcular o Dashboard.", erro);
      return null;
    }
  }

  async function sincronizarMovimentosDashboardVendedor(forcar = false) {
    const caixa = caixaAberto();
    const caixaId = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    if (!caixaId || !window.IntegroPerfisUnificados?.carregarMovimentacoesVendedor) {
      recalcularDashboardVendedor("sem-caixa-sincronizavel");
      return movimentosDoCaixaVendedor(caixa);
    }

    const agora = Date.now();
    const recente = sincronizacaoDashboardCaixaId === caixaId && (agora - sincronizacaoDashboardEm) < 4000;
    if (!forcar && recente) return movimentosDoCaixaVendedor(caixa);
    if (sincronizacaoDashboardMovimentos) return sincronizacaoDashboardMovimentos;

    sincronizacaoDashboardCaixaId = caixaId;
    sincronizacaoDashboardMovimentos = (async () => {
      try {
        await window.IntegroPerfisUnificados.carregarMovimentacoesVendedor(caixaId);
        caches();
        sincronizacaoDashboardEm = Date.now();
      } catch (erro) {
        console.warn("[ÍNTEGRO VENDEDOR] Não foi possível reconstruir imediatamente o resumo do caixa atual.", erro);
      } finally {
        sincronizacaoDashboardMovimentos = null;
      }

      const movimentos = movimentosDoCaixaVendedor(caixaAberto() || caixa);
      recalcularDashboardVendedor("sincronizacao-caixa-atual");
      return movimentos;
    })();

    return sincronizacaoDashboardMovimentos;
  }

  function garantirMenu() {
    // O menu e renderizado exclusivamente por IntegroNavegacaoUnificada.
    window.IntegroNavegacaoUnificada?.renderizar?.(usuarioAtual || State.getUsuario?.());
  }

  function dataCaixa() {
    const caixa = caixaAberto();
    return texto(caixa?.dataOperacional || caixa?.dataCaixa || caixa?.data || caixa?.dataAbertura || caixa?.criadoEmTexto).slice(0, 10) || hoje();
  }

  function contextoVendasOperacionais() {
    const caixa = caixaAberto();
    const id = texto(caixa?.id || caixa?.caixaId);
    const hojeCivil = hoje();
    const diaCaixa = texto(caixa?.dataOperacional || caixa?.dataCaixa || caixa?.dataAbertura || caixa?.data).slice(0,10);
    const modo = id && document.getElementById("filtroVendaEscopo")?.value !== "hoje" ? "caixa" : "hoje";
    return { id, diaCaixa, hojeCivil, modo };
  }

  function dataCivilVenda(venda) {
    return dataRegistro({ dataVenda: venda.dataVenda || venda.data || venda.criadoEmTexto || venda.criadoEm || venda.dataOperacional });
  }

  function horaCivilVenda(venda) {
    const bruto=venda.criadoEm||venda.criadoEmTexto||venda.createdAt||venda.dataHoraVenda||venda.dataVenda;
    if(!bruto)return "";
    if(typeof bruto==="string"){
      const local=/^(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})[ T](\d{2}:\d{2})(?::\d{2})?$/.exec(bruto);
      if(local)return local[1];
      if(!/[T ]\d{2}:\d{2}/.test(bruto))return "";
    }
    const date=typeof bruto.toDate==="function"?bruto.toDate():new Date(bruto);
    return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(date):"";
  }

  function dataVinculoVenda(venda, contexto) {
    const id = texto(venda.caixaId || venda.idCaixa);
    if (!id) return { legenda: "Caixa não identificado", externo: true };
    if (id === contexto.id) return { legenda: contexto.diaCaixa ? "Caixa " + contexto.diaCaixa.split("-").reverse().join("/") : "Caixa atual", externo: false };
    const data = /^caixa_.+_(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
    return { legenda: data ? "Outro caixa • " + data.split("-").reverse().join("/") : "Outro caixa", externo: true };
  }

  function vendasFiltradas() {
    // A conferência usa o vínculo imutável do caixa, não o dia civil em que
    // uma venda foi criada. A consulta pela data real continua disponível.
    const contexto = contextoVendasOperacionais();
    const termo = texto(document.getElementById("buscaVendaVendedorInput")?.value).toLowerCase();
    const vendaAtivaFiltro = document.getElementById("filtroVendaAtiva")?.checked === true;
    const vendaQuitadaFiltro = document.getElementById("filtroVendaQuitada")?.checked === true;
    const vendaCanceladaFiltro = document.getElementById("filtroVendaCancelada")?.checked === true;
    const vendaNovaFiltro = document.getElementById("filtroVendaNova")?.checked === true;
    const vendaRenovacaoFiltro = document.getElementById("filtroVendaRenovacao")?.checked === true;
    const algumStatus = vendaAtivaFiltro || vendaQuitadaFiltro || vendaCanceladaFiltro;
    const algumTipo = vendaNovaFiltro || vendaRenovacaoFiltro;
    const clientes = State.getClientes?.() || [];

    return (State.getVendas?.() || []).filter(v => {
      const cliente = clientes.find(c => texto(c.id || c.clienteId || c.clienteOperacionalId) === texto(v.clienteId || v.clienteOperacionalId)) || {};
      // Não atribuir ao vendedor atual vendas antigas de outro vendedor
      // apenas porque o cliente foi transferido para sua carteira.
      if (!pertenceAoVendedor(v) &&
          (vinculosVendedorRegistro(v).length > 0 || !pertenceAoVendedor(cliente))) return false;
      if (contexto.modo === "caixa") {
        if (texto(v.caixaId || v.idCaixa) !== contexto.id) return false;
      } else if (dataCivilVenda(v) !== contexto.hojeCivil) return false;

      const status = texto(v.statusVenda || v.status || "ATIVA").toUpperCase();
      const tipo = texto(v.tipoVenda || v.tipo || "NOVA").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const quitada = ["QUITADO", "QUITADA"].includes(status);
      const cancelada = ["CANCELADO", "CANCELADA"].includes(status);
      // Uma venda em dia, adiantada ou em atraso permanece ativa até quitação/cancelamento.
      const ativa = !quitada && !cancelada;
      if (algumStatus && !((vendaAtivaFiltro && ativa) ||
        (vendaQuitadaFiltro && quitada) ||
        (vendaCanceladaFiltro && cancelada))) return false;
      if (algumTipo && !((vendaNovaFiltro && tipo === "NOVA") || (vendaRenovacaoFiltro && tipo.startsWith("RENOV")))) return false;
      const busca = [v.clienteNome, v.nomeCliente, cliente.nome, cliente.nomeCompleto, cliente.apelido, cliente.documento, v.codigo, v.numero, v.id].join(" ").toLowerCase();
      return !termo || busca.includes(termo);
    }).sort((a, b) => dataCivilVenda(b).localeCompare(dataCivilVenda(a)) || texto(b.id).localeCompare(texto(a.id)));
  }

  function renderVendasDia() {
    const el = document.getElementById("listaVendasDia");
    if (!el) return;
    const vendas = vendasFiltradas();
    const contexto = contextoVendasOperacionais();
    const data = contexto.modo === "caixa" ? contexto.diaCaixa : contexto.hojeCivil;
    const diaFormatado = data ? data.split("-").reverse().join("/") : "Data não informada";
    const escopo = document.getElementById("vendasEscopoAtual");
    if (escopo) escopo.textContent = contexto.modo === "caixa" ? "Caixa atual • " + diaFormatado : "Hoje (data real) • " + diaFormatado + " · pode incluir outros caixas";
    const valorPrincipal = venda => numero(venda.valorEmprestado ?? venda.valorVenda ?? venda.valor ?? 0);
    const valorCarteira = venda => numero(venda.valorTotalVenda ?? venda.valorTotal ?? venda.saldoDevedor ?? 0);
    const totalLiberado = vendas.reduce((soma, venda) => soma + valorPrincipal(venda), 0);
    const totalCarteira = vendas.reduce((soma, venda) => soma + valorCarteira(venda), 0);
    const renovacoes = vendas.filter(venda =>
      texto(venda.tipoVenda || venda.tipo || "NOVA").toUpperCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").includes("RENOV")).length;
    const contador = document.getElementById("contadorVendasDia");
    if (contador) contador.innerHTML = [
      '<div class="vendedor-vendas-resumo" aria-label="Indicadores das vendas exibidas">',
      '<div class="vendedor-vendas-resumo-item"><span>Vendas exibidas</span><strong>', vendas.length, '</strong><small>', esc(diaFormatado), '</small></div>',
      '<div class="vendedor-vendas-resumo-item principal"><span>Valor liberado</span><strong>', moeda(totalLiberado), '</strong><small>Principal das vendas exibidas</small></div>',
      '<div class="vendedor-vendas-resumo-item"><span>Carteira gerada</span><strong>', moeda(totalCarteira), '</strong><small>Valor total contratado</small></div>',
      '<div class="vendedor-vendas-resumo-item"><span>Renovações</span><strong>', renovacoes, '</strong><small>Entre as vendas exibidas</small></div>',
      '</div>'
    ].join("");
    const filtrosAtivos = Boolean(texto(document.getElementById("buscaVendaVendedorInput")?.value)) ||
      ["filtroVendaAtiva", "filtroVendaQuitada", "filtroVendaCancelada", "filtroVendaNova", "filtroVendaRenovacao"]
        .some(id => document.getElementById(id)?.checked === true);
    if (!vendas.length) {
      el.innerHTML = [
        '<div class="vendedor-vendas-vazio" role="status">',
        '<span class="material-symbols-rounded" aria-hidden="true">receipt_long</span>',
        '<strong>', filtrosAtivos ? 'Nenhuma venda corresponde à pesquisa' : contexto.modo === 'caixa' ? 'Nenhuma venda neste caixa' : 'Nenhuma venda registrada hoje', '</strong>',
        '<p>', filtrosAtivos ? 'Revise os filtros ou limpe a busca para conferir as vendas.' :
          contexto.modo === 'caixa' ? 'Consulte Hoje (data real) em Filtros para ver vendas de outras sessões realizadas hoje.' : 'Selecione Nova venda para começar. As vendas do dia aparecem aqui após a confirmação.', '</p>',
        '</div>'
      ].join("");
      return;
    }
    const clientes = State.getClientes?.() || [];
    el.innerHTML = vendas.map((venda, indice) => {
      const cliente = clientes.find(c => texto(c.id || c.clienteId || c.clienteOperacionalId) ===
        texto(venda.clienteId || venda.clienteOperacionalId)) || {};
      const nomeExibicao = texto(cliente.apelido || venda.clienteApelido || cliente.nome || cliente.nomeCompleto || venda.clienteNome || "Cliente");
      const nomeLegal = texto(cliente.nomeCompleto || cliente.nome || venda.clienteNome || "");
      const compararNome = valor => texto(valor).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ");
      const nome = esc(nomeExibicao);
      const nomeCompleto = nomeLegal && compararNome(nomeLegal)!==compararNome(nomeExibicao) ? esc(nomeLegal) : "";
      // IDs de gravação e de caixa não são códigos comerciais. Continuam
      // disponíveis à busca, sem poluir a identificação do card.
      const codigoBruto = texto(venda.codigo || venda.numero || "");
      const codigo = codigoBruto && codigoBruto.length<=32 && !/^venda_|^caixa_|_caixa_/i.test(codigoBruto) ? esc(codigoBruto) : "";
      const status = texto(venda.statusVenda || venda.status || "ATIVA").toUpperCase();
      const statusNormalizado = status.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_");
      const situacao = ["QUITADO", "QUITADA"].includes(statusNormalizado) ? "Quitada" :
        ["CANCELADO", "CANCELADA"].includes(statusNormalizado) ? "Cancelada" :
        ["PENDENTE", "EM_ANALISE", "AGUARDANDO_APROVACAO"].includes(statusNormalizado) ? "Em análise" :
        ["EM_DIA", "EMDIA"].includes(statusNormalizado) ? "Em dia" :
        ["ADIANTADO", "ADIANTADA"].includes(statusNormalizado) ? "Adiantada" :
        ["ATRASO_GRAVE", "EM_ATRASO_GRAVE"].includes(statusNormalizado) ? "Atraso grave" :
        ["EM_ATRASO", "ATRASADO", "ATRASADA"].includes(statusNormalizado) ? "Em atraso" :
        statusNormalizado === "ATIVA" || statusNormalizado === "ATIVO" ? "Ativa" :
        status.replace(/_/g, " ");
      const classeStatus = ["Quitada"].includes(situacao) ? "quitada" :
        situacao === "Cancelada" ? "cancelada" : situacao === "Em análise" ? "analise" :
        situacao === "Em dia" ? "emdia" : situacao === "Adiantada" ? "adiantada" :
        situacao === "Em atraso" ? "atraso" : situacao === "Atraso grave" ? "grave" : "ativa";
      const tipo = texto(venda.tipoVenda || venda.tipo || "NOVA").toUpperCase().includes("RENOV") ? "Renovação" : "Nova venda";
      const dataVenda = dataCivilVenda(venda);
      const horaVenda = horaCivilVenda(venda);
      const vinculo = dataVinculoVenda(venda, contexto);
      return [
        '<article class="vendedor-venda-card" data-venda-status="', classeStatus, '" data-venda-indice="', indice, '" role="button" tabindex="0" aria-label="Detalhes da venda de ', nome, '">',
        '<div class="vendedor-venda-identidade av-sale-identity">',
        '<span class="av-sale-avatar" aria-hidden="true">', esc(nomeExibicao.trim().split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0].toUpperCase()).join("") || "?"), '</span>',
        '<div class="vendedor-venda-etiquetas av-sale-meta"><span class="vendedor-venda-tipo">', tipo, ' · <span aria-label="Data da venda">',esc(dataVenda?dataVenda.split("-").reverse().join("/"):"Não informada"),horaVenda?' · '+esc(horaVenda):'', '</span></span>',
        '<span class="vendedor-venda-status ', classeStatus, ' av-sale-status-dot">', esc(situacao), '</span></div>',
        '<strong title="', nome, '">', nome, '</strong>',
        nomeCompleto ? '<small class="vendedor-venda-nome-legal">'+nomeCompleto+'</small>' : '',
        codigo ? '<small class="vendedor-venda-codigo">Nº '+codigo+'</small>' : '',
        '<small class="vendedor-venda-caixa-vinculo" data-outro-caixa="', String(vinculo.externo), '">', esc(vinculo.legenda), vinculo.externo ? ' · fora da conferência atual' : '', '</small>',
        '</div>',
        '<div class="vendedor-venda-metrica"><span>Valor liberado</span><strong>',
          moeda(valorPrincipal(venda)), '</strong></div>',
        '<div class="vendedor-venda-metrica"><span>Carteira gerada</span><strong>',
          moeda(valorCarteira(venda)), '</strong></div>',
        '<div class="vendedor-venda-metrica"><span>Parcela</span><strong>',
          moeda(venda.valorParcela ?? 0), '</strong></div>',
        '<div class="av-sale-details" aria-hidden="true"><span>Detalhes da venda</span><span class="material-symbols-rounded">chevron_right</span></div>',
        '</article>'
      ].join("");
    }).join("");
    el.querySelectorAll?.("[data-venda-indice]").forEach(card => {
      const venda = vendas[Number(card.dataset.vendaIndice)];
      if (!venda?.id) return;
      card.addEventListener("click", () => abrirDetalhesVendaVendedor(venda.id));
      card.addEventListener("keydown", evento => {
        if (evento.key === "Enter" || evento.key === " ") {
          evento.preventDefault();
          abrirDetalhesVendaVendedor(venda.id);
        }
      });
    });
  }

  function valorVendaCentavos(venda, chave, legado) {
    if (Number.isSafeInteger(venda[chave]) && venda[chave] >= 0) return venda[chave];
    if (venda[chave] != null || venda[legado] == null || venda[legado] === "") return null;
    const centavos = Math.round(Number(venda[legado])*100);
    return Number.isSafeInteger(centavos) && centavos >= 0 ? centavos : null;
  }

  function elegibilidadeCancelamentoVendedor(venda, caixa, uid, tenant) {
    const dono = row => texto(row?.vendedorAuthUid || row?.vendedorUid) === uid &&
      (!texto(row?.vendedorAuthUid) || !texto(row?.vendedorUid) || texto(row.vendedorAuthUid) === texto(row.vendedorUid));
    if (!uid || !tenant || texto(venda?.clientePlataformaId) !== tenant || !dono(venda))
      return "Somente vendas próprias podem ser canceladas.";
    if (!["ATIVA","ATIVO","VENCIDA"].includes(texto(venda.statusVenda || venda.status).toUpperCase()) ||
        venda.ativo === false || venda.excluido === true || venda.recuperacaoCreditoId)
      return "Venda não elegível para cancelamento.";
    if (valorVendaCentavos(venda,"totalPagoCentavos","totalPago") !== 0)
      return "Venda com pagamento ou valor não conferido. Procure a gerência para revisão financeira.";
    if (!caixa || texto(caixa.id || caixa.caixaId) !== texto(venda.caixaId) ||
        texto(caixa.clientePlataformaId) !== tenant || !dono(caixa) ||
        !["ABERTO","REABERTO"].includes(texto(caixa.status).toUpperCase()) || caixa.ativo === false || caixa.excluido === true || caixa.fechado === true)
      return "Cancelamento permitido apenas com o caixa original aberto. Procure a gerência para conciliação.";
    const principal = valorVendaCentavos(venda,"valorEmprestadoCentavos","valorEmprestado");
    const total = valorVendaCentavos(venda,"valorTotalVendaCentavos","valorTotalVenda");
    const saldo = valorVendaCentavos(venda,"saldoDevedorCentavos","saldoDevedor");
    if (!(principal > 0) || !(total > 0) || saldo !== total)
      return "Valores da venda não conferidos. Procure a gerência.";
    return "";
  }

  function abrirDetalhesVendaVendedor(id) {
    const venda = (State.getVendas?.() || []).find(v => texto(v.id) === texto(id));
    if (!venda) return UIHelpers?.alerta?.("Venda não encontrada.");
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid);
    const tenant = texto(State.getTenantId?.());
    const motivoBloqueio = elegibilidadeCancelamentoVendedor(venda,caixaAberto(),uid,tenant);
    const principal = valorVendaCentavos(venda,"valorEmprestadoCentavos","valorEmprestado");
    const saldo = valorVendaCentavos(venda,"saldoDevedorCentavos","saldoDevedor");
    const registro = item(id);
    const podeReceber = Boolean(!window.IntegroV27Session?.emRevisao?.() && uid && tenant && caixaAberto() && registro?.podeOperar && saldo > 0 &&
      texto(venda.clientePlataformaId) === tenant &&
      !["QUITADO", "QUITADA", "CANCELADO", "CANCELADA", "INATIVO", "INATIVA"].includes(texto(venda.statusVenda || venda.status).toUpperCase()) &&
      venda.excluido !== true && venda.ativo !== false && !venda.recuperacaoCreditoId);
    modalBase("Detalhes da venda", `<div class="vendedor-nova-venda-form"><strong>${esc(venda.clienteNome || "Cliente")}</strong>
      <div>Valor liberado: <strong>${principal == null ? "Não conferido" : moeda(principal/100)}</strong></div>
      <div>Saldo devedor: <strong>${saldo == null ? "Não conferido" : moeda(saldo/100)}</strong></div>
      ${venda.dataPrimeiraCobranca ? `<div>Primeira cobrança: <strong>${esc(texto(venda.dataPrimeiraCobranca).slice(0,10).split("-").reverse().join("/"))}</strong></div>` : ""}
      ${podeReceber ? '<button id="receberPagamentoVendaVendedor" class="primary-btn" type="button">Registrar pagamento</button>' : ""}
      ${motivoBloqueio ? `<p>${esc(motivoBloqueio)}</p>` : `<p>O cancelamento mantém o histórico e registra um estorno. Confirme apenas se o principal integral foi efetivamente devolvido.</p>
      <label>Valor efetivamente devolvido (R$)<input id="vendedorCancelarPrincipal" inputmode="decimal" placeholder="0,00"></label>
      <label>Justificativa<textarea id="vendedorCancelarMotivo" maxlength="1200" rows="3"></textarea></label>
      <label><input id="vendedorCancelarConfirmacao" type="checkbox"> Confirmo que o principal integral foi devolvido e conferido.</label>`}
      </div>`, `<button class="ghost-btn" type="button" onclick="fecharModalVendedorOperacao()">Voltar</button>${motivoBloqueio ? "" : '<button id="confirmarCancelamentoVendaVendedor" class="primary-btn" type="button">Cancelar venda e estornar</button>'}`);
    const botaoReceber = document.getElementById("receberPagamentoVendaVendedor");
    botaoReceber?.addEventListener("click", async () => {
      if (botaoReceber.disabled) return;
      if (!item(id)?.parcelas?.length) {
        botaoReceber.disabled = true;
        const rotulo = botaoReceber.textContent;
        botaoReceber.textContent = "Sincronizando parcelas…";
        try { await refreshOperacaoVendedorParcial({ render: "vendas", clientes: false }); }
        catch (_) { /* Sem parcelas confirmadas, não abrir baixa. */ }
        finally { botaoReceber.disabled = false; botaoReceber.textContent = rotulo; }
      }
      if (document.getElementById("receberPagamentoVendaVendedor") !== botaoReceber ||
          texto(window.firebase?.auth?.()?.currentUser?.uid) !== uid || texto(State.getTenantId?.()) !== tenant || !caixaAberto()) return;
      if (!item(id)?.parcelas?.length) return UIHelpers?.alerta?.("As parcelas ainda não foram sincronizadas. Tente novamente em instantes.");
      return window.abrirPagamentoCliente?.(id);
    });
    document.getElementById("confirmarCancelamentoVendaVendedor")?.addEventListener("click", () => confirmarCancelamentoVendaVendedor(id));
  }

  async function confirmarCancelamentoVendaVendedor(id) {
    const venda = (State.getVendas?.() || []).find(v => texto(v.id) === texto(id));
    const uid = texto(window.firebase?.auth?.()?.currentUser?.uid);
    const tenant = texto(State.getTenantId?.());
    const caixa = caixaAberto();
    const bloqueio = elegibilidadeCancelamentoVendedor(venda,caixa,uid,tenant);
    if (bloqueio) return UIHelpers?.alerta?.(bloqueio);
    const motivo = texto(document.getElementById("vendedorCancelarMotivo")?.value);
    const valorBruto = texto(document.getElementById("vendedorCancelarPrincipal")?.value).replace(",",".");
    const informado = /^\d+(\.\d{1,2})?$/.test(valorBruto) ? Math.round(Number(valorBruto)*100) : null;
    const principal = valorVendaCentavos(venda,"valorEmprestadoCentavos","valorEmprestado");
    if (document.getElementById("vendedorCancelarConfirmacao")?.checked !== true ||
        informado !== principal || motivo.length < 10 || motivo.length > 1200)
      return UIHelpers?.alerta?.("Confirme a devolução integral, o valor exato e uma justificativa de pelo menos 10 caracteres.");
    const botao = document.getElementById("confirmarCancelamentoVendaVendedor");
    if (!botao || botao.disabled) return;
    botao.disabled = true;
    try {
      const resposta = await callableClientes("decidirVendaComSaldoV27")({
        __integroRota:"CANCELAMENTO_INTEGRAL_VENDA_V27", vendaId:id,
        devolucaoIntegralConfirmada:true, principalDevolvidoCentavos:principal, motivo
      });
      if (resposta?.data?.ok !== true || texto(resposta.data.vendaId) !== texto(id))
        throw new Error("Cancelamento não confirmado pelo servidor.");
      if (texto(State.getTenantId?.()) !== tenant || texto(window.firebase?.auth?.()?.currentUser?.uid) !== uid) return;
      fecharModal();
      for (const colecao of ["vendas","parcelas","caixas","clientes_operacionais","lancamentos_financeiros"])
        window.IntegroDataRuntime?.invalidar?.(colecao);
      let atualizado = false;
      try { atualizado = await carregarVendaConfirmadaServidor(id); } catch (_) {}
      agendarRefreshOperacaoVendedor({render:"vendas",atualizarHistorico:true});
      UIHelpers?.alerta?.(atualizado
        ? "Cancelamento confirmado. Estorno registrado com auditoria."
        : "Cancelamento confirmado pelo servidor. Atualizando os dados do caixa e da carteira.");
    } catch (erro) {
      UIHelpers?.alerta?.(erro?.message || "Não foi possível confirmar o cancelamento.");
    } finally { botao.disabled = false; }
  }

  // O contêiner da Operação é "cobrancas", mas cada aba exige a sua permissão.
  // Não ativar Cobranças por padrão para vendedores com acesso apenas a Vendas.
  function abaDisponivelVendedor(aba) {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const pode = window.IntegroAcesso?.pode;
    const permitido = chave => typeof pode === "function" && pode(usuario, chave, {}) === true;
    const podeCobrancas = permitido("operacao.cobrancas") || permitido("cobrancas.ver");
    const podeVendas = permitido("operacao.vendas") || permitido("vendas.ver");
    if (aba === "fechamento") return (podeCobrancas || podeVendas) ? "fechamento" : "";
    if (aba === "vendas" && podeVendas) return "vendas";
    if (aba !== "vendas" && podeCobrancas) return "cobrancas";
    if (podeCobrancas) return "cobrancas";
    if (podeVendas) return "vendas";
    return "";
  }

  function navegarAbasOperacaoVendedor(evento) {
    const tecla = evento.key;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(tecla) || evento.altKey || evento.ctrlKey || evento.metaKey) return;
    const abas = Array.from(evento.currentTarget.querySelectorAll('[role="tab"]'))
      .filter(aba => !aba.hidden && !aba.disabled && aba.getClientRects().length);
    const atual = abas.indexOf(evento.target);
    if (atual < 0 || abas.length < 2) return;
    evento.preventDefault();
    const proximo = tecla === "Home" ? 0 : tecla === "End" ? abas.length - 1 :
      (atual + (tecla === "ArrowRight" ? 1 : -1) + abas.length) % abas.length;
    abas.forEach((aba, indice) => { aba.tabIndex = indice === proximo ? 0 : -1; });
    abas[proximo].focus();
    // Ativação fica para Enter, Espaço ou clique, sem disparar consultas na navegação.
  }

  function abrirAba(aba = "cobrancas") {
    abaAtual = abaDisponivelVendedor(aba);
    const cobrancas = document.getElementById("abaCobrancas");
    const vendas = document.getElementById("abaVendasDia");
    const fechamento = document.getElementById("abaFechamentoCaixa");
    const btnC = document.getElementById("tabCobrancasBtn");
    const btnV = document.getElementById("tabVendasDiaBtn");
    const btnF = document.getElementById("btnFecharCaixaCobrancas");
    if (cobrancas) cobrancas.style.display = abaAtual === "cobrancas" ? "block" : "none";
    if (vendas) vendas.style.display = abaAtual === "vendas" ? "block" : "none";
    if (fechamento) fechamento.style.display = abaAtual === "fechamento" ? "block" : "none";
    for (const [botao, alvo] of [[btnC, "cobrancas"], [btnV, "vendas"], [btnF, "fechamento"]]) {
      botao?.classList.toggle("active", abaAtual === alvo);
      botao?.setAttribute("aria-selected", String(abaAtual === alvo));
      if (botao) botao.tabIndex = abaAtual === alvo ? 0 : -1;
    }
    const titulo = document.getElementById("vendedorOperacaoTitulo");
    const subtitulo = document.getElementById("vendedorOperacaoSubtitulo");
    if (titulo) titulo.textContent = abaAtual === "cobrancas" ? "Cobranças" : abaAtual === "vendas" ? "Vendas" : "Conferência do caixa";
    if (subtitulo) {
      subtitulo.textContent = "";
      subtitulo.hidden = !subtitulo.textContent;
    }
    if (!abaAtual) {
      if (titulo) titulo.textContent = "Operação indisponível";
      if (subtitulo) { subtitulo.textContent = "Seu perfil não possui acesso a Cobranças ou Vendas."; subtitulo.hidden = false; }
      return;
    }
    if (abaAtual === "cobrancas") {
      window.IntegroVendedorOperacao?.instalar?.();
      window.renderCobrancas?.();
    } else if (abaAtual === "vendas") {
      renderVendasDia();
      atualizarVendasDiaServidor().catch(erro => console.warn("[ÍNTEGRO VENDEDOR] Falha ao atualizar as vendas de hoje.", erro));
    } else {
      // Troca de aba imediata; conferência do servidor chega depois no painel.
      const controller = window.IntegroVendedorFechamentoCaixa;
      if (controller?.abrirResumoFechamento) controller.abrirResumoFechamento({ inline: true });
      else if (fechamento) fechamento.innerHTML = '<div class="vendedor-fechamento-abertura"><h3>Conferência indisponível</h3><p>Não foi possível carregar o serviço de fechamento. Atualize a página e tente novamente.</p></div>';
    }
  }

  function modalBase(titulo, conteudo, acoes = "") {
    let modal = document.getElementById("vendedorOperacaoModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "vendedorOperacaoModal";
      modal.className = "vendedor-operacao-modal";
      modal.addEventListener("click", evento => { if (evento.target === modal) fecharModal(); });
      document.body.appendChild(modal);
    }
    modal.innerHTML = `<div class="vendedor-operacao-modal-card"><div class="vendedor-operacao-modal-head"><h3>${titulo}</h3><button type="button" aria-label="Fechar" onclick="fecharModalVendedorOperacao()">×</button></div><div class="vendedor-operacao-modal-body">${conteudo}</div>${acoes ? `<div class="vendedor-operacao-modal-actions">${acoes}</div>` : ""}</div>`;
    modal.classList.add("open");
  }

  function fecharModal() { document.getElementById("vendedorOperacaoModal")?.classList.remove("open"); }

  function clientePorId(clienteId) {
    return (State.getClientes?.() || []).find(cliente => texto(idCliente(cliente)) === texto(clienteId)) || null;
  }

  async function recarregarClientesVendedorDados() {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const dbAtual = window.db || window.firebase?.firestore?.();
    if (typeof window.ClientesService?.listarClientes === "function") {
      const lista = await window.ClientesService.listarClientes({ db: dbAtual, limite: 500 }, usuario);
      const normalizada = (lista || []).map(cliente => ({ ...cliente, clienteOperacionalId: cliente.clienteOperacionalId || cliente.id }));
      State.setClientes?.(normalizada);
      window.clientesCache = normalizada;
      return normalizada;
    }
    if (typeof window.carregarClientes === "function") await window.carregarClientes();
    return State.getClientes?.() || [];
  }

  function valorCliente(cliente, campos, fallback = "") {
    for (const campo of campos) {
      const valor = cliente?.[campo];
      if (valor !== undefined && valor !== null && texto(valor) !== "") return valor;
    }
    return fallback;
  }

  function referenciasTelefoneCliente(cliente = {}) {
    const refs = Array.isArray(cliente.telefonesReferencia) ? cliente.telefonesReferencia : Array.isArray(cliente.referenciasTelefones) ? cliente.referenciasTelefones : [];
    return refs.slice(0, 5).map(item => typeof item === "string" ? { nome: "", telefone: item, whatsapp: false } : item || {});
  }

  function htmlReferenciaTelefone(item = {}, indice = 0) {
    return `<div class="cliente-ref-row" data-ref-index="${indice}">
      <label>Nome da referência<input data-ref-campo="nome" placeholder="Nome" value="${esc(item.nome || item.nomeReferencia || "")}"></label>
      <label>Telefone<input data-ref-campo="telefone" placeholder="(00) 00000-0000" inputmode="tel" value="${esc(item.telefone || item.numero || "")}"></label>
      <label class="cliente-mini-check"><input data-ref-campo="whatsapp" type="checkbox" ${item.whatsapp || item.temWhatsapp ? "checked" : ""}><span>WhatsApp</span></label>
      <button class="ghost-btn" type="button" aria-label="Remover referência" onclick="removerReferenciaTelefoneClienteVendedor(this)"><span class="material-symbols-rounded" aria-hidden="true">delete</span></button>
    </div>`;
  }

  function scoreCliente(cliente = {}) {
    const score = numero(cliente.score || cliente.scoreCliente || cliente.scoreOperacional);
    if (score > 0) return Math.max(0, Math.min(100, Math.round(score)));
    const saldo = saldoCliente(cliente);
    if (saldo <= 0.01 && clienteTemHistoricoVenda(cliente)) return 82;
    if (saldo > 0.01) return 58;
    return 50;
  }

  function selectStatusLead(cliente = {}, selectId = "clienteVendedorStatusAtendimento") {
    const atual = texto(cliente?.statusAtendimento || cliente?.statusCliente || cliente?.status || "AGUARDANDO_ATENDIMENTO").toUpperCase();
    const opcoes = [
      ["AGUARDANDO_ATENDIMENTO", "Aguardando atendimento"],
      ["EM_ATENDIMENTO", "Em atendimento"],
      ["TENTATIVA_CONTATO", "Tentativa de contato"],
      ["RETORNO_AGENDADO", "Retorno agendado"],
      ["SEM_RETORNO", "Sem retorno"],
      ["NAO_CONVERTIDO", "Não convertido"],
      ["RECUSADO", "Recusado"],
      ["RETORNADO_LEADS", "Retornar para leads"]
    ];
    const atualPermitido = opcoes.some(([valor]) => valor === atual) ? atual : "AGUARDANDO_ATENDIMENTO";
    return `<label class="cliente-lead-status-field">Status do lead<select id="${esc(selectId)}" onchange="atualizarCamposStatusLeadVendedor('${esc(selectId)}')">${opcoes.map(([valor, rotulo]) => `<option value="${valor}" ${atualPermitido === valor ? "selected" : ""}>${rotulo}</option>`).join("")}</select><small>Convertido é definido automaticamente somente após uma venda válida.</small></label>`;
  }

  function resumoCampoDrawer(rotulo, valor, classe = "") {
    return `<div class="vendedor-cliente-resumo-item ${classe}"><span>${esc(rotulo)}</span><strong>${valor}</strong></div>`;
  }

  function pertenceAoClienteRegistro(registro = {}, clienteId = "") {
    const cliente = clientePorId(clienteId) || {};
    const ids = new Set([clienteId, cliente.id, cliente.clienteId, cliente.clienteOperacionalId].filter(Boolean).map(String));
    return [registro.clienteId, registro.clienteOperacionalId, registro.clienteUid, registro.idCliente, registro.cliente?.id, registro.cliente?.clienteId].filter(Boolean).some(valor => ids.has(String(valor)));
  }

  function dataHistoricoRegistro(registro = {}) {
    return dataClienteFormatada(registro.dataVenda || registro.dataPagamento || registro.dataOperacional || registro.data || registro.criadoEm || registro.criadoEmTexto || registro.atualizadoEm);
  }

  function historicoVendasClienteHtml(clienteId) {
    const lista = (window.vendasCache || State.getVendas?.() || []).filter(item => pertenceAoClienteRegistro(item, clienteId)).slice(0, 25);
    if (!lista.length) return `<div class="vendedor-historico-vazio"><span class="material-symbols-rounded">receipt_long</span><strong>Sem vendas</strong><p>Nenhuma venda encontrada para este cliente.</p></div>`;
    return lista.map(item => `<article class="vendedor-historico-item"><span class="material-symbols-rounded">receipt_long</span><div><strong>${moeda(numero(item.valorTotalVenda || item.valorTotal || item.valor || item.total || 0))}</strong><p>${esc(texto(item.status || item.statusVenda || "Venda registrada"))} · saldo ${moeda(numero(item.saldoDevedor || item.saldoAtual || item.valorEmAberto || 0))}</p><small>${dataHistoricoRegistro(item)}</small></div></article>`).join("");
  }

  function historicoPagamentosClienteHtml(clienteId) {
    const lista = (window.pagamentosHojeCache || State.getPagamentos?.() || []).filter(item => pertenceAoClienteRegistro(item, clienteId)).slice(0, 25);
    if (!lista.length) return `<div class="vendedor-historico-vazio"><span class="material-symbols-rounded">payments</span><strong>Sem pagamentos</strong><p>Nenhum pagamento encontrado para este cliente.</p></div>`;
    return lista.map(item => `<article class="vendedor-historico-item"><span class="material-symbols-rounded">payments</span><div><strong>${moeda(numero(item.valorPago || item.valorRecebido || item.valor || item.total || 0))}</strong><p>${esc(texto(item.status || item.tipo || "Pagamento registrado"))}</p><small>${dataHistoricoRegistro(item)}</small></div></article>`).join("");
  }

  function conteudoDrawerCliente(cliente = {}) {
    const clienteId = idCliente(cliente);
    const emLead = clienteEmFluxoLead(cliente);
    const ativo = clientePossuiVendaAtiva(cliente);
    const status = statusClienteVendedor(cliente);
    const whatsapp = telefoneWhatsappCliente(cliente);
    const telefoneExibicao = texto(cliente.telefonePrincipal || cliente.telefone || cliente.celular || "-");
    const documento = texto(cliente.documento || cliente.cpfCnpj || "-");
    const tabs=[["dados","Dados"],["telefones","Telefones"],["historico","Histórico"],["anexos","Anexos"]].map(([id,label])=>`<button type="button" class="${id==="dados"?"active":""}" data-cliente-drawer-tab="${id}" aria-pressed="${id==="dados"}" onclick="abrirAbaDrawerClienteVendedor('${id}')">${label}</button>`);
    const telefones=Array.isArray(cliente.telefones)?cliente.telefones:[];
    const principal=telefones.find(item=>texto(item.tipo).toUpperCase()==="PRINCIPAL");
    const referencias=telefones.filter(item=>item!==principal&&texto(item.tipo).toUpperCase()!=="PRINCIPAL");
    const contatos=referencias.length?referencias:Array.isArray(cliente.referencias)?cliente.referencias:[];
    const docs=Array.isArray(cliente.anexos)?cliente.anexos:[];
    const dataNascimento=texto(cliente.dataNascimento||cliente.nascimento).slice(0,10);
    const idade=window.IntegroModuloUtils?.idadeCivil?.(dataNascimento);
    const cpf=texto(cliente.documento||cliente.cpfCnpj).replace(/\D/g,"").length!==14;
    const endereco=cliente.endereco||{};
    const statusLeadDestaque = emLead ? `<section id="clienteDrawerStatusDestaque" class="vendedor-lead-status-destaque status-${statusClienteMeta(status).classe}">
      <div class="vendedor-lead-status-destaque-head"><span class="material-symbols-rounded">fact_check</span><div><small>Status do lead</small><strong>Atualize a etapa do atendimento</strong><p>O vendedor pode movimentar o lead sem abrir o cadastro completo.</p></div></div>
      <div class="vendedor-lead-status-destaque-controles">${selectStatusLead(cliente, "clienteDrawerStatusLead")}<button id="salvarStatusLeadDrawerBtn" class="primary-btn" type="button" onclick="salvarStatusLeadDrawerVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">save</span>Salvar status</button></div>
      <label class="vendedor-lead-status-observacao"><span id="clienteDrawerObservacaoLabelTexto">Observação do atendimento</span><textarea id="clienteDrawerObservacaoLead" placeholder="Registre o resultado do contato ou uma observação importante.">${esc(cliente.observacao || cliente.observacoes || "")}</textarea></label>
      <label id="clienteDrawerRetornoWrap" class="cliente-drawer-retorno">Data de retorno<input id="clienteDrawerDataRetorno" type="date" value="${esc(texto(cliente.dataRetorno).slice(0,10))}"></label>
    </section>` : "";
    return `<div class="vendedor-cliente-drawer-v24" data-cliente-id="${esc(clienteId)}">
      <div class="vendedor-cliente-drawer-identidade"><div><span class="vendedor-tipo-badge ${emLead ? "lead" : "cliente"}">${emLead ? "Lead" : "Cliente"}</span><h3>${esc(cliente.nomeCompleto || cliente.nome || cliente.apelido || "Cliente")}</h3><p>${esc(documento)} · ${esc(telefoneExibicao)}</p></div><span class="vendedor-score-badge grande">${scoreCliente(cliente)}</span></div>
      <nav class="vendedor-cliente-drawer-tabs av-client-profile-tabs">${tabs.join("")}</nav>
      <section class="vendedor-cliente-drawer-panel active" data-cliente-drawer-panel="dados">
        ${statusLeadDestaque}
        <div class="vendedor-cliente-resumo-grid">
          ${emLead ? "" : resumoCampoDrawer("Status", badgeStatusCliente(status), "full")}
          ${cpf?resumoCampoDrawer("Nascimento",esc(dataNascimento?dataClienteFormatada(dataNascimento):"Não informado")):""}
          ${cpf?resumoCampoDrawer("Idade",idade==null?"—":esc(idade+" anos")):""}
          ${resumoCampoDrawer("Apelido",esc(cliente.apelido||"—"))}
          ${resumoCampoDrawer("Endereço",esc([endereco.logradouro||cliente.logradouro,endereco.numero||cliente.numero,endereco.bairro||cliente.bairro,endereco.cidade||cliente.cidade,endereco.uf||cliente.uf||cliente.estado].filter(Boolean).join(", ")||"—"),"full")}
          ${resumoCampoDrawer("Origem", esc(origemClienteVendedor(cliente)))}
          ${resumoCampoDrawer("Último movimento", ultimoMovimentoCliente(cliente))}
          ${resumoCampoDrawer("Data de cadastro", dataCadastroCliente(cliente))}
          ${resumoCampoDrawer("Última atualização", dataAtualizacaoCliente(cliente))}
          ${resumoCampoDrawer("Situação financeira", esc(situacaoFinanceiraCliente(cliente).rotulo))}
          ${resumoCampoDrawer("Saldo", moeda(saldoCliente(cliente)))}
        </div>
        <div class="vendedor-cliente-drawer-observacao"><span>Observação cadastrada</span><p>${esc(cliente.observacao || cliente.observacoes || "Nenhuma observação registrada.")}</p></div>
      </section>
      <section class="vendedor-cliente-drawer-panel" data-cliente-drawer-panel="telefones"><div class="vendedor-cliente-resumo-grid">${resumoCampoDrawer("Telefone principal",esc(principal?.numero||telefoneExibicao),"full")}${resumoCampoDrawer("WhatsApp",whatsapp?"Disponível":"Não informado","full")}</div>${contatos.length?`<h4>Referências</h4>${contatos.map(ref=>`<div class="vendedor-historico-item"><span class="material-symbols-rounded">call</span><div><strong>${esc(ref.nomeReferencia||ref.nome||ref.parentesco||"Referência")}</strong><p>${esc(ref.numero||ref.telefone||"—")}</p><small>${ref.whatsapp===true?"WhatsApp":""}</small></div></div>`).join("")}`:""}</section>
      <section class="vendedor-cliente-drawer-panel" data-cliente-drawer-panel="historico"><div id="clienteDrawerHistorico" class="av-client-loans">Selecione Histórico para consultar empréstimos.</div></section>
      <section class="vendedor-cliente-drawer-panel" data-cliente-drawer-panel="anexos">${docs.length?docs.map(doc=>`<div class="vendedor-historico-item"><span class="material-symbols-rounded">description</span><div><strong>${esc(doc.nome||"Documento")}</strong><small>${esc(doc.categoria||"Anexo")}</small></div></div>`).join(""):'<p>Consulte os arquivos vinculados à ficha.</p>'}<button type="button" class="ghost-btn" onclick="abrirDocumentosCliente('${esc(clienteId)}')">Consultar arquivos</button></section>
      <div class="vendedor-cliente-drawer-actions">
        <button class="ghost-btn" type="button" ${whatsapp ? "" : "disabled"} onclick="abrirWhatsAppClienteVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">chat</span>WhatsApp</button>
        <button class="ghost-btn" type="button" onclick="editarCadastroCompletoClienteVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">edit</span>Editar cadastro</button>
        <button class="primary-btn" type="button" ${ativo ? 'disabled title="Cliente com venda ativa"' : ""} onclick="venderClienteDrawerVendedor('${esc(clienteId)}')"><span class="material-symbols-rounded">shopping_cart</span>${esc(rotuloAcaoVendaCliente(cliente, emLead))}</button>
      </div>
    </div>`;
  }

  function indicacaoDoClienteVendedor(cliente={}) {
    if(!clienteEmFluxoLead(cliente))return "";
    const referencia=texto(cliente.indicacaoId||cliente.leadId);
    if(referencia)return referencia;
    const id=texto(idCliente(cliente));
    const lead=indicacoesRecebidasDaCarteira.find(i=>texto(i.clienteOperacionalId||i.clienteId)===id);
    return texto(lead?.id);
  }
  async function abrirDrawerCliente(clienteId) {
    const cliente = clientePorId(clienteId);
    if (!cliente) return UIHelpers?.alerta?.("Cliente não encontrado.");
    let indicacaoId=indicacaoDoClienteVendedor(cliente);
    if(!indicacaoId&&clienteEmFluxoLead(cliente)){await consultarIndicacoesRecebidas();indicacaoId=indicacaoDoClienteVendedor(cliente);}
    if(indicacaoId)return abrirLeadsRecebidosVendedor(indicacaoId);
    clienteDrawerAbertoId = clienteId;
    if (typeof window.abrirDrawer !== "function") return abrirFormularioCliente(clienteId);
    window.abrirDrawer(clienteEmFluxoLead(cliente) ? "Atendimento do lead" : "Cliente", cliente.nomeCompleto || cliente.nome || cliente.apelido || "", conteudoDrawerCliente(cliente));
    atualizarCamposStatusLeadVendedor("clienteDrawerStatusLead");
  }

  function abrirAbaDrawerCliente(aba = "dados") {
    document.querySelectorAll("[data-cliente-drawer-tab]").forEach(btn => {const active=btn.dataset.clienteDrawerTab===aba;btn.classList.toggle("active",active);btn.setAttribute("aria-pressed",String(active));});
    document.querySelectorAll("[data-cliente-drawer-panel]").forEach(panel => panel.classList.toggle("active", panel.dataset.clienteDrawerPanel === aba));
    if(aba==="historico"&&clienteDrawerAbertoId)void carregarHistoricoDrawerCliente(clienteDrawerAbertoId);
  }

  function atualizarCamposStatusLeadVendedor(selectId = "clienteDrawerStatusLead") {
    const select = document.getElementById(selectId);
    const status = texto(select?.value).toUpperCase();
    const wrap = document.getElementById("clienteDrawerRetornoWrap");
    if (wrap) wrap.hidden = status !== "RETORNO_AGENDADO";
    const destaque = document.getElementById("clienteDrawerStatusDestaque");
    if (destaque) {
      Array.from(destaque.classList).filter(classe => classe.startsWith("status-is-")).forEach(classe => destaque.classList.remove(classe));
      destaque.classList.add(`status-${statusClienteMeta(status).classe}`);
    }
    const label = document.getElementById("clienteDrawerObservacaoLabelTexto");
    if (label) label.textContent = ["NAO_CONVERTIDO", "RECUSADO", "RETORNADO_LEADS"].includes(status) ? "Motivo obrigatório" : "Observação do atendimento";
  }

  async function carregarHistoricoDrawerCliente(clienteId) {
    const host = document.getElementById("clienteDrawerHistorico");
    if(!host)return;
    if(typeof window.renderizarHistoricoEmprestimosCliente!=="function"){host.textContent="Histórico de empréstimos indisponível.";return;}
    await window.renderizarHistoricoEmprestimosCliente(host,clienteId);
  }

  async function devolverLeadAoSetorVendedor(clienteId, motivo, usuario, dbAtual) {
    const cliente = clientePorId(clienteId);
    if (!cliente) throw new Error("Lead não encontrado.");
    const indicacaoId = texto(cliente.indicacaoId || cliente.indicacaoOrigemId || cliente.leadId);
    if (indicacaoId && typeof window.IntegroIndicacoes?.devolverIndicacaoAoSetor === "function") {
      await window.IntegroIndicacoes.devolverIndicacaoAoSetor(indicacaoId, motivo, { ...usuario, db: dbAtual });
      return true;
    }
    if (typeof window.ClientesService?.retornarClienteParaLeads !== "function") throw new Error("Serviço de devolução de Leads indisponível.");
    await window.ClientesService.retornarClienteParaLeads(clienteId, { motivo }, usuario, { db: dbAtual });
    return true;
  }

  async function salvarStatusLeadDrawer(clienteId) {
    const cliente = clientePorId(clienteId);
    if (!cliente || !clienteEmFluxoLead(cliente)) return UIHelpers?.alerta?.("Este registro não está mais no fluxo de lead.");
    const status = texto(document.getElementById("clienteDrawerStatusLead")?.value).toUpperCase();
    const observacao = texto(document.getElementById("clienteDrawerObservacaoLead")?.value);
    const dataRetorno = texto(document.getElementById("clienteDrawerDataRetorno")?.value);
    if (["NAO_CONVERTIDO", "RECUSADO", "RETORNADO_LEADS"].includes(status) && !observacao) return UIHelpers?.alerta?.("Informe o motivo antes de salvar este status.");
    if (status === "RETORNO_AGENDADO" && !dataRetorno) return UIHelpers?.alerta?.("Informe a data de retorno.");
    const botao = document.getElementById("salvarStatusLeadDrawerBtn");
    if (botao) botao.disabled = true;
    try {
      const usuario = usuarioAtual || State.getUsuario?.() || {};
      const dbAtual = window.db || window.firebase?.firestore?.();
      if (status === "RETORNADO_LEADS") {
        await devolverLeadAoSetorVendedor(clienteId, observacao, usuario, dbAtual);
      } else {
        if (typeof window.ClientesService?.registrarAtendimento !== "function") throw new Error("Serviço de atendimento indisponível.");
        await window.ClientesService.registrarAtendimento(clienteId, { status, statusAtendimento: status, observacao, motivo: ["NAO_CONVERTIDO", "RECUSADO"].includes(status) ? observacao : "", dataRetorno, canal: "OUTRO" }, usuario, { db: dbAtual });
      }
      await recarregarClientesVendedorDados();
      caches();
      window.fecharDrawer?.();
      clienteDrawerAbertoId = "";
      renderClientesVendedor({ forcar: true });
      UIHelpers?.alerta?.("Status do lead atualizado.");
    } catch (erro) {
      console.error(erro);
      UIHelpers?.alerta?.(erro?.message || "Não foi possível atualizar o lead.");
    } finally {
      if (botao) botao.disabled = false;
    }
  }

  function editarCadastroCompletoCliente(clienteId) {
    window.fecharDrawer?.();
    clienteDrawerAbertoId = "";
    setTimeout(() => abrirFormularioCliente(clienteId), 40);
  }

  function venderClienteDrawer(clienteId) {
    window.fecharDrawer?.();
    clienteDrawerAbertoId = "";
    setTimeout(() => selecionarClienteNovaVenda(clienteId), 40);
  }

  function formularioClienteConteudo(cliente, clienteId, criado, historico, veioLeads, score, refs) {
    const tipoDocumento=texto(cliente?.tipoDocumento||"CPF").toUpperCase(),novo=!clienteId;
    const etapa=novo?' disabled data-cliente-apos-documento="true"':'';
    const categoriaArquivo=(key,title,icon,accept="application/pdf,image/jpeg,image/png,image/webp")=>`<label class="cliente-docs-field cliente-file-field"><span class="cliente-file-icon material-symbols-rounded" aria-hidden="true">${icon}</span><span class="cliente-file-info"><strong>${title}</strong><small id="clienteArquivo-${key}-nome">Selecionar arquivo(s)</small></span><span class="material-symbols-rounded cliente-file-arrow" aria-hidden="true">chevron_right</span><input id="clienteArquivo-${key}" data-cliente-arquivo="${key}" type="file" multiple accept="${accept}" aria-label="Selecionar ${title}"></label>`;
    return `
      <div class="vendedor-cliente-form-completo">
        <nav class="cliente-form-tabs" aria-label="Etapas do cadastro" role="tablist">
          <button class="active" type="button" id="clienteTab-dados" role="tab" aria-selected="true" aria-controls="clientePanel-dados" data-cliente-form-tab="dados" onclick="abrirAbaFormularioClienteVendedor('dados')"><span class="material-symbols-rounded" aria-hidden="true">person</span><span>Dados</span></button>
          <button type="button" id="clienteTab-referencias" role="tab" aria-selected="false" aria-controls="clientePanel-referencias" data-cliente-form-tab="referencias"${etapa} onclick="abrirAbaFormularioClienteVendedor('referencias')"><span class="material-symbols-rounded" aria-hidden="true">contacts</span><span>Referências</span></button>
          <button type="button" id="clienteTab-endereco" role="tab" aria-selected="false" aria-controls="clientePanel-endereco" data-cliente-form-tab="endereco"${etapa} onclick="abrirAbaFormularioClienteVendedor('endereco')"><span class="material-symbols-rounded" aria-hidden="true">location_on</span><span>Endereço</span></button>
          ${novo?"":`<button type="button" id="clienteTab-score" role="tab" aria-selected="false" aria-controls="clientePanel-score" data-cliente-form-tab="score" onclick="abrirAbaFormularioClienteVendedor('score')"><span class="material-symbols-rounded" aria-hidden="true">monitoring</span><span>Score</span></button>`}
          <button type="button" id="clienteTab-bancarios" role="tab" aria-selected="false" aria-controls="clientePanel-bancarios" data-cliente-form-tab="bancarios"${etapa} onclick="abrirAbaFormularioClienteVendedor('bancarios')"><span class="material-symbols-rounded" aria-hidden="true">account_balance</span><span>Banco</span></button>
          <button type="button" id="clienteTab-documentacao" role="tab" aria-selected="false" aria-controls="clientePanel-documentacao" data-cliente-form-tab="documentacao"${etapa} onclick="abrirAbaFormularioClienteVendedor('documentacao')"><span class="material-symbols-rounded" aria-hidden="true">folder_open</span><span>Documentos</span></button>
        </nav>
        <section class="cliente-form-panel active" id="clientePanel-dados" role="tabpanel" aria-labelledby="clienteTab-dados" data-cliente-form-panel="dados">
          ${veioLeads ? `<div class="cliente-form-lead-box"><strong>Gestão do lead</strong><p>Atualize o status do lead sem sair do cadastro.</p>${selectStatusLead(cliente || {})}</div>` : ""}
          <h3 class="av-form-section-title">Identificação</h3>
          <input id="clienteVendedorTipoCliente" type="hidden" value="${tipoDocumento==="CNPJ"?"PJ":esc(cliente?.tipoCliente||"PF")}">
          <label>Tipo de documento<select id="clienteVendedorTipoDocumento" onchange="atualizarDocumentoCadastroVendedor(true)"><option value="CPF" ${tipoDocumento==="CPF"?"selected":""}>CPF</option><option value="CNPJ" ${tipoDocumento==="CNPJ"?"selected":""}>CNPJ</option>${!novo&&tipoDocumento==="RG"?'<option value="RG" selected>RG</option>':""}</select></label>
          <label>Documento<input id="clienteVendedorDocumento" value="${esc(cliente?.documento || cliente?.cpfCnpj || "")}" inputmode="numeric" maxlength="${tipoDocumento==="CNPJ"?18:tipoDocumento==="RG"?20:14}" placeholder="${tipoDocumento==="CNPJ"?"00.000.000/0000-00":"000.000.000-00"}" oninput="atualizarDocumentoCadastroVendedor(false)" autocomplete="off" required></label>
          ${novo?'<div class="integro-doc-consulta" data-doc-state="incompleto"><div id="statusConsultaDocumentoCliente" class="integro-doc-status" role="status" aria-live="polite">Preencha o documento completo para consultar e liberar o cadastro.</div><button class="ghost-btn" type="button" id="btnConsultarDocumentoCliente" onclick="consultarDocumentoClienteVendedor()" hidden>Consultar novamente</button></div>':""}
          <label>Nome completo<input id="clienteVendedorNome" value="${esc(cliente?.nomeCompleto || cliente?.nome || "")}" autocomplete="name" required></label>
          <label>Apelido<input id="clienteVendedorApelido" value="${esc(cliente?.apelido || "")}"></label>
          <label id="clienteVendedorSexoWrap" ${tipoDocumento==="CNPJ"?"hidden":""}>Sexo declarado (opcional)<select id="clienteVendedorSexo"><option value="NAO_INFORMADO">Prefiro não informar</option>${[["FEMININO","Feminino"],["MASCULINO","Masculino"],["OUTRO","Outro"]].map(([id,nome])=>`<option value="${id}" ${cliente?.sexoDeclarado===id?"selected":""}>${nome}</option>`).join("")}</select></label>
          <label class="cliente-foto-field cliente-file-field">
            <span class="cliente-file-icon material-symbols-rounded" aria-hidden="true">add_a_photo</span><span class="cliente-file-info"><strong>Foto de perfil</strong><small id="clienteVendedorFotoNome">${esc(cliente?.fotoPerfilNome || (cliente?.fotoUrl ? "Foto cadastrada" : "Selecionar foto"))}</small></span><span class="material-symbols-rounded cliente-file-arrow" aria-hidden="true">chevron_right</span><input id="clienteVendedorFoto" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Selecionar foto de perfil"></label>
          <h3 class="av-form-section-title">Contato</h3>
          <label>Telefone principal<input id="clienteVendedorTelefone" value="${esc(cliente?.telefonePrincipal || cliente?.telefone || cliente?.celular || "")}" inputmode="tel" required${etapa}></label>
          <label class="cliente-form-check"><input id="clienteVendedorTelefoneWhatsapp" type="checkbox" ${cliente?.telefonePrincipalWhatsapp !== false && cliente?.temWhatsapp !== false ? "checked" : ""}${etapa}><span>Telefone principal tem WhatsApp</span></label>
          ${novo?`<label>Observação<textarea id="clienteVendedorObservacao"${etapa}>${esc(cliente?.observacao||"")}</textarea></label>`:""}
        </section>
        <section class="cliente-form-panel" id="clientePanel-referencias" role="tabpanel" aria-labelledby="clienteTab-referencias" data-cliente-form-panel="referencias" hidden>
          <div class="cliente-form-section-head"><strong>Telefones de referência</strong><button class="ghost-btn" type="button" onclick="adicionarReferenciaTelefoneClienteVendedor()"><span class="material-symbols-rounded">add</span>Adicionar</button></div>
          <div id="clienteReferenciasTelefoneLista">${refs.map(htmlReferenciaTelefone).join("")}</div>
        </section>
        <section class="cliente-form-panel" id="clientePanel-endereco" role="tabpanel" aria-labelledby="clienteTab-endereco" data-cliente-form-panel="endereco" hidden>
          <label>CEP<input id="clienteVendedorCep" value="${esc(cliente?.cep || "")}" inputmode="numeric" maxlength="9" placeholder="00000-000" onblur="buscarCepClienteVendedor()"></label>
          <label>Rua<input id="clienteVendedorEndereco" value="${esc(cliente?.endereco || cliente?.logradouro || "")}"></label>
          <label>Número<input id="clienteVendedorNumero" value="${esc(cliente?.numero || cliente?.numeroEndereco || "")}"></label>
          <label>Complemento<input id="clienteVendedorComplemento" value="${esc(cliente?.complemento || "")}"></label>
          <label>Bairro<input id="clienteVendedorBairro" value="${esc(cliente?.bairro || "")}"></label>
          <label>Cidade<input id="clienteVendedorCidade" value="${esc(cliente?.cidade || "")}"></label>
          <label>UF<input id="clienteVendedorUf" maxlength="2" value="${esc(cliente?.uf || cliente?.estado || "")}"></label>
        </section>
        ${novo?"":`<section class="cliente-form-panel" id="clientePanel-score" role="tabpanel" aria-labelledby="clienteTab-score" data-cliente-form-panel="score" hidden>
          <div class="cliente-score-box" style="--score:${score}"><strong>${score}</strong><span>Score operacional</span><div><i></i></div><small>Calculado pelo comportamento do cliente na empresa: histórico, atrasos, saldo e recorrência.</small></div>
          ${veioLeads ? '<p class="cliente-form-note">Cliente recebido de leads. Ao virar venda, o departamento de leads será notificado pelo fluxo de conversão.</p>' : `<div class="cliente-form-note"><strong>Status atual:</strong> ${esc(texto(cliente?.statusAtendimento || cliente?.statusCliente || cliente?.status || (criado ? 'AGUARDANDO_ATENDIMENTO' : 'INATIVO')).replaceAll('_',' '))}</div>`}
          <label>Observação<textarea id="clienteVendedorObservacao">${esc(cliente?.observacao || cliente?.observacoes || "")}</textarea></label>
        </section>`}
        <section class="cliente-form-panel" id="clientePanel-bancarios" role="tabpanel" aria-labelledby="clienteTab-bancarios" data-cliente-form-panel="bancarios" hidden>
          <label>Banco<input id="clienteVendedorBanco" value="${esc(cliente?.dadosBancarios?.banco||valorCliente(cliente, ["banco", "bancoNome"], ""))}"></label>
          <label>Agência<input id="clienteVendedorAgencia" value="${esc(cliente?.dadosBancarios?.agencia||valorCliente(cliente, ["agencia", "agenciaBancaria"], ""))}"></label>
          <label>Conta<input id="clienteVendedorConta" value="${esc(cliente?.dadosBancarios?.conta||valorCliente(cliente, ["conta", "contaBancaria"], ""))}"></label>
          <label>Tipo de conta<select id="clienteVendedorTipoConta"><option value="CORRENTE" ${(cliente?.dadosBancarios?.tipoConta||"CORRENTE")==="CORRENTE"?"selected":""}>Corrente</option><option value="POUPANCA" ${cliente?.dadosBancarios?.tipoConta==="POUPANCA"?"selected":""}>Poupança</option><option value="PAGAMENTO" ${cliente?.dadosBancarios?.tipoConta==="PAGAMENTO"?"selected":""}>Pagamento</option></select></label>
          <label>Chave Pix<input id="clienteVendedorPix" value="${esc(cliente?.dadosBancarios?.pix||valorCliente(cliente, ["pix", "chavePix"], ""))}"></label>
        </section>
        <section class="cliente-form-panel" id="clientePanel-documentacao" role="tabpanel" aria-labelledby="clienteTab-documentacao" data-cliente-form-panel="documentacao" hidden>
          <div class="cliente-form-section-head"><strong>Documentação do cliente</strong></div><p class="cliente-form-help">PDF, JPG, PNG ou WEBP até 8 MB por arquivo. Os anexos serão enviados à ficha privada após a confirmação do cadastro.</p>
          ${categoriaArquivo("DOCUMENTO","Documento de identificação","badge")}
          ${categoriaArquivo("RESIDENCIA","Comprovante de residência","home")}
          ${categoriaArquivo("SELFIE","Selfie","photo_camera","image/jpeg,image/png,image/webp")}
          ${categoriaArquivo("OUTROS","Outros documentos","attach_file")}
          ${clienteId?`<button class="ghost-btn cliente-doc-view" type="button" onclick="abrirDocumentosCliente('${esc(clienteId)}')">Consultar arquivos já enviados</button>`:""}
          <div id="clienteStatusAnexosCadastro" role="status" aria-live="polite"></div>
        </section>
      </div>`;
  }

  function acoesFormularioCliente(clienteId, criado, historico, ehLead = false) {
    const textoBotao = clienteId ? "Salvar alterações" : "Criar cliente";
    return `<button class="ghost-btn" type="button" onclick="voltarGerenciarClientesVendedor()">Cancelar</button>${clienteId && ehLead ? `<button class="ghost-btn" type="button" onclick="retornarClienteLeadsVendedor('${esc(clienteId)}')">Retornar para leads</button>` : ""}${clienteId ? `<button class="danger-btn" type="button" ${(!criado || historico) ? "disabled" : ""} onclick="excluirClienteVendedor('${esc(clienteId)}')">Excluir cliente</button>` : ""}<button id="salvarClienteVendedorBtn" class="primary-btn" type="button" ${clienteId ? "" : "disabled"} onclick="salvarClienteVendedor('${esc(clienteId)}')">${textoBotao}</button>`;
  }


  function callableClientes(nome) {
    const rotas = {
      consultarDocumentoClienteV27: "CONSULTAR_DOCUMENTO_CLIENTE_V27",
      cadastrarClienteOperacionalV27: "CADASTRAR_CLIENTE_OPERACIONAL_V27",
      atendimentoLeadV27: "ATENDIMENTO_LEAD_V27"
    };
    const rota = rotas[nome] || "";
    const destino = rota ? "solicitarCadastroDuplicadoV27" : nome;
    const chamada = window.firebase?.app?.()?.functions?.("southamerica-east1")?.httpsCallable?.(destino);
    if (typeof chamada !== "function") throw new Error("Serviço seguro indisponível. Atualize a página e tente novamente.");
    return dados => chamada(rota ? { ...(dados || {}), __integroRota: rota } : dados);
  }

  function documentoFiscalVendedor(valor) {
    const documento = texto(valor).replace(/\D/g, "");
    return [11, 14].includes(documento.length) && !/^(\d)\1+$/.test(documento) ? documento : "";
  }

  function tipoDocumentoCadastro(){return texto(document.getElementById("clienteVendedorTipoDocumento")?.value||"CPF").toUpperCase();}
  function formatarDocumentoCadastro(valor,tipo){
    if(tipo==="RG")return texto(valor).slice(0,20);
    const d=texto(valor).replace(/\D/g,"").slice(0,tipo==="CNPJ"?14:11);
    if(tipo==="CNPJ")return [d.slice(0,2),d.length>2?"."+d.slice(2,5):"",d.length>5?"."+d.slice(5,8):"",d.length>8?"/"+d.slice(8,12):"",d.length>12?"-"+d.slice(12,14):""].join("");
    return [d.slice(0,3),d.length>3?"."+d.slice(3,6):"",d.length>6?"."+d.slice(6,9):"",d.length>9?"-"+d.slice(9,11):""].join("");
  }
  function documentoCadastroCompleto(){const tipo=tipoDocumentoCadastro(),doc=documentoFiscalVendedor(document.getElementById("clienteVendedorDocumento")?.value);return (tipo==="CPF"&&doc.length===11||tipo==="CNPJ"&&doc.length===14)?doc:"";}
  function estadoDocumentoCadastro(estado,mensagem){
    const status=document.getElementById("statusConsultaDocumentoCliente"),btn=document.getElementById("btnConsultarDocumentoCliente");
    if(status){status.textContent=mensagem;const box=status.closest?.(".integro-doc-consulta");if(box)box.dataset.docState=estado;}
    if(btn){btn.hidden=!["erro","duplicado","autorizado_pendente"].includes(estado);btn.disabled=estado==="consultando";}
  }
  function liberarEtapasCadastro(liberado,continuar=false){
    if(clienteFormularioAbertoId!=="__novo__")return;
    document.querySelectorAll?.("[data-cliente-apos-documento]").forEach(el=>{el.disabled=!liberado;});
    const salvar=document.getElementById("salvarClienteVendedorBtn");
    if(salvar)salvar.disabled=!liberado&&!continuar;
  }
  function invalidarConsultaDocumentoCliente() {
    documentoClienteConsultado=null;documentoConsultaVersao++;clearTimeout(documentoConsultaTimer);documentoConsultaTimer=null;
    liberarEtapasCadastro(false);
    if(clienteFormularioAbertoId==="__novo__")estadoDocumentoCadastro("incompleto","Preencha o documento completo para consultar e liberar o cadastro.");
  }
  function atualizarDocumentoCadastro(alterouTipo=false){
    const field=document.getElementById("clienteVendedorDocumento"),tipo=tipoDocumentoCadastro(),tipoCliente=document.getElementById("clienteVendedorTipoCliente");
    if(!field)return;
    const antes=String(field.value||""),cursor=field.selectionStart,digitosAte=typeof cursor==="number"?antes.slice(0,cursor).replace(/\D/g,"").length:null;
    field.maxLength=tipo==="CNPJ"?18:tipo==="RG"?20:14;field.placeholder=tipo==="CNPJ"?"00.000.000/0000-00":tipo==="RG"?"Informe o RG":"000.000.000-00";
    if(tipoCliente&&tipo!=="RG")tipoCliente.value=tipo==="CNPJ"?"PJ":"PF";
    const sexoWrap=document.getElementById("clienteVendedorSexoWrap");
    if(sexoWrap)sexoWrap.hidden=tipo==="CNPJ";
    field.value=formatarDocumentoCadastro(antes,tipo);
    if(!alterouTipo&&tipo!=="RG"&&digitosAte!==null&&typeof field.setSelectionRange==="function"){let i=0,n=0;while(i<field.value.length&&n<digitosAte){if(/\d/.test(field.value[i]))n++;i++;}field.setSelectionRange(i,i);}
    invalidarConsultaDocumentoCliente();
    if(clienteFormularioAbertoId!=="__novo__")return;
    if(documentoCadastroCompleto()){
      estadoDocumentoCadastro("consultando","Consultando documento na empresa…");
      const versao=documentoConsultaVersao;
      documentoConsultaTimer=setTimeout(()=>{if(versao===documentoConsultaVersao&&field===document.getElementById("clienteVendedorDocumento"))void consultarDocumentoCliente();},180);
    }
  }

  function chaveCadastroVendedor(tenant,uid,documento) {
    return JSON.stringify([tenant,uid,texto(window.IntegroV27Session?.sessionId?.()),documento]);
  }

  function recuperarTentativaCadastro(tenant,documento,resposta) {
    if(resposta?.ok!==true||resposta.documentoNormalizado!==documento)return null;
    const uid=texto(State.getUsuario?.()?.authUid || State.getUsuario?.()?.uid);
    const chave=chaveCadastroVendedor(tenant,uid,documento);
    const tentativa=cadastrosVendedorPendentes.get(chave);
    if(!tentativa?.indeterminada)return tentativa;
    if(resposta.proprio&&resposta.clienteId) {
      tentativa.id=texto(resposta.clienteId);
      tentativa.indeterminada=false;
    } else if(resposta.existe===false) {
      // Só libera tentativa incerta após uma consulta oficial do documento.
      // O backend ainda refaz a trava de duplicidade dentro da transação.
      cadastrosVendedorPendentes.delete(chave);
      return null;
    }
    return tentativa;
  }

  async function consultarDocumentoCliente() {
    const documento = documentoCadastroCompleto(),field=document.getElementById("clienteVendedorDocumento");
    const status = document.getElementById("statusConsultaDocumentoCliente");
    const btn = document.getElementById("btnConsultarDocumentoCliente");
    invalidarConsultaDocumentoCliente();const versao=documentoConsultaVersao;
    if(clienteFormularioAbertoId!=="__novo__")return null;
    if (!documento) {
      estadoDocumentoCadastro("incompleto","Informe um CPF ou CNPJ completo, conforme o tipo selecionado.");
      return null;
    }
    const tenant=texto(State.getTenantId?.()),uid=texto(State.getUsuario?.()?.authUid||State.getUsuario?.()?.uid),sessao=texto(window.IntegroV27Session?.sessionId?.());
    const atual=()=>versao===documentoConsultaVersao&&field===document.getElementById("clienteVendedorDocumento")&&status===document.getElementById("statusConsultaDocumentoCliente")&&clienteFormularioAbertoId==="__novo__"&&tenant===texto(State.getTenantId?.())&&uid===texto(State.getUsuario?.()?.authUid||State.getUsuario?.()?.uid)&&(typeof window.firebase?.auth!=="function"||texto(window.firebase.auth()?.currentUser?.uid)===uid)&&sessao===texto(window.IntegroV27Session?.sessionId?.())&&documentoCadastroCompleto()===documento;
    if(!tenant||!uid){estadoDocumentoCadastro("erro","Sessão não identificada. Entre novamente no sistema.");return null;}
    estadoDocumentoCadastro("consultando","Consultando documento na empresa…");
    try {
      const resposta = (await callableClientes("consultarDocumentoClienteV27")({documento,...(leadCadastroAtual?{indicacaoId:leadCadastroAtual.indicacaoId}:{})})).data || {};
      if (!atual()) return null;
      if(resposta.ok!==true||resposta.documentoNormalizado!==documento)throw new Error("Consulta não confirmada pelo servidor.");
      if (texto(document.getElementById("clienteVendedorDocumento")?.value).replace(/\D/g, "") !== documento) return null;
      const tentativa=recuperarTentativaCadastro(tenant,documento,resposta);
      documentoClienteConsultado = {documento, tenant, uid, sessao, liberado: !resposta.existe || resposta.autorizado === true};
      liberarEtapasCadastro(!tentativa&&documentoClienteConsultado.liberado,Boolean(tentativa?.id));
      const salvar = document.getElementById("salvarClienteVendedorBtn");
      if (salvar) {
        salvar.disabled = tentativa ? !tentativa.id : !documentoClienteConsultado.liberado;
        salvar.textContent = tentativa?.id ? "Continuar com cliente salvo" : tentativa ? "Aguardando confirmação..." : leadCadastroAtual?"Salvar e continuar para venda":"Criar cliente";
      }
      if(tentativa?.id){
        estadoDocumentoCadastro("liberado","Cadastro já confirmado. Toque em continuar para abrir a ficha.");
        return resposta;
      }
      if (status) {
        if (!resposta.existe) estadoDocumentoCadastro("liberado","Documento disponível. Cadastro liberado.");
        else if (resposta.autorizado) estadoDocumentoCadastro("liberado","Duplicidade autorizada pelo responsável. Cadastro liberado.");
        else {
          estadoDocumentoCadastro("duplicado",resposta.bloqueadoPosConversao?"Cliente já convertido nesta empresa. Utilize a ficha existente.":"Documento já cadastrado nesta empresa. Solicite autorização ao supervisor ou gerente.");
          const acoes = document.createElement("div");
          acoes.className = "integro-doc-acoes";
          if (resposta.proprio && resposta.clienteId&&!leadCadastroAtual) {
            const usar = document.createElement("button");
            usar.type = "button"; usar.className = "ghost-btn";
            usar.textContent = "Abrir cliente existente";
            usar.addEventListener("click", () => abrirFormularioCliente(resposta.clienteId));
            acoes.appendChild(usar);
          }
          if(!resposta.bloqueadoPosConversao&&!leadCadastroAtual){
            const solicitar = document.createElement("button");
            solicitar.type = "button"; solicitar.className = "ghost-btn";
            solicitar.textContent = "Solicitar autorização";
            solicitar.addEventListener("click", () => solicitarDuplicidadeClienteVendedor(documento, status));
            acoes.appendChild(solicitar);
          }
          status.appendChild(acoes);
        }
      }
      return resposta;
    } catch (erro) {
      if(atual()){estadoDocumentoCadastro("erro",erro?.message||"Falha ao consultar. Cadastro bloqueado até nova consulta.");liberarEtapasCadastro(false);}
      return null;
    } finally { if (btn&&atual()) btn.disabled = false; }
  }

  async function solicitarDuplicidadeClienteVendedor(documento, status, telefoneConflitante = "") {
    const doc = documentoFiscalVendedor(documento);
    const telefone = texto(telefoneConflitante).replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
    if (!doc) return UIHelpers?.alerta?.("Documento inválido.");
    const versao=documentoConsultaVersao,tenant=texto(State.getTenantId?.());
    const aindaAtual=()=>versao===documentoConsultaVersao&&tenant===texto(State.getTenantId?.())&&status===document.getElementById("statusConsultaDocumentoCliente");
    try {
      if (status) status.textContent = "Enviando solicitação ao responsável...";
      const resposta = (await callableClientes("solicitarCadastroDuplicadoV27")({
        chaveDuplicidade: "doc_" + doc + "_tel_" + (telefone || "sem"),
        documentoNormalizado: doc, telefonesNormalizados: telefone ? [telefone] : []
      })).data || {};
      if (!aindaAtual())return resposta;
      estadoDocumentoCadastro("autorizado_pendente",resposta.autorizado
        ? "Autorização concedida. Consulte novamente para continuar."
        : "Solicitação enviada ao Supervisor/Gerente. Após aprovação, consulte novamente.");
      if(resposta.autorizado&&documentoCadastroCompleto()===doc&&!telefone)void consultarDocumentoCliente();
      UIHelpers?.alerta?.(resposta.autorizado ? "Autorização concedida." : "Solicitação enviada para análise.");
      return resposta;
    } catch (erro) {
      if(!aindaAtual())return null;
      if (status) status.textContent = erro?.message || "Não foi possível solicitar autorização.";
      UIHelpers?.alerta?.(erro?.message || "Falha na solicitação.");
      return null;
    }
  }

  function abrirFormularioCliente(clienteId = "", contextoLead = null) {
    const tela = document.getElementById("clientes");
    if (!tela) return;
    leadCadastroAtual=contextoLead;
    const cliente = clienteId ? clientePorId(clienteId) : contextoLead?.ficha||null;
    if (clienteId && !cliente) return UIHelpers?.alerta?.("Cliente nao encontrado.");
    const criado = cliente ? clienteCriadoPeloVendedor(cliente) : true;
    const historico = cliente ? clienteTemHistoricoVenda(cliente) : false;
    const veioLeads = !contextoLead&&cliente ? clienteEmFluxoLead(cliente) : false;
    const score = scoreCliente(cliente || {});
    const refs = referenciasTelefoneCliente(cliente || {});
    while (refs.length < 1) refs.push({});
    clienteFormularioAbertoId = clienteId || "__novo__";
    invalidarConsultaDocumentoCliente();
    tela.dataset.vendedorClientesMontado = "true";
    tela.innerHTML = `
      <div class="section-card vendedor-cliente-pagina">
        <header class="vendedor-cliente-pagina-head">
          <button class="cliente-form-back" id="clienteFormBack" type="button" aria-label="Voltar para clientes" title="Voltar para clientes" onclick="voltarGerenciarClientesVendedor()"><span class="material-symbols-rounded" aria-hidden="true">arrow_back</span></button>
          <h2>${contextoLead?"Completar cadastro":cliente ? "Cadastro do cliente" : "Criar cliente"}</h2>
        </header>
        ${formularioClienteConteudo(cliente, clienteId, criado, historico, veioLeads, score, refs)}
        <footer class="vendedor-cliente-pagina-actions">${acoesFormularioCliente(clienteId, criado, historico, veioLeads)}</footer>
      </div>`;
    limparBlocosClientesLegadosVendedor();
    for(const [fieldId,labelId] of [["clienteVendedorFoto","clienteVendedorFotoNome"],...["DOCUMENTO","RESIDENCIA","SELFIE","OUTROS"].map(c=>["clienteArquivo-"+c,"clienteArquivo-"+c+"-nome"])]){
      const field=document.getElementById(fieldId),label=document.getElementById(labelId),initial=label?.textContent||"Selecionar arquivo";
      field?.addEventListener?.("change",()=>{if(label){const files=Array.from(field.files||[]);label.textContent=files.length>1?files.length+" arquivos selecionados":files[0]?.name||initial;}});
    }
    if(contextoLead?.documentoTravado){
      const doc=document.getElementById("clienteVendedorDocumento"),tipo=document.getElementById("clienteVendedorTipoDocumento");
      if(doc)doc.readOnly=true;if(tipo)tipo.disabled=true;
    }
    atualizarDocumentoCadastro(true);
    // Celular: não disparar teclado nem deslocar a tela assim que o cadastro abre.
    if(window.matchMedia&&!window.matchMedia("(max-width: 980px)").matches)setTimeout(()=>document.getElementById("clienteVendedorNome")?.focus(),0);
  }

  function voltarGerenciarClientes() {
    clienteFormularioAbertoId = "";
    origemCadastroNovaVenda = false;
    leadCadastroAtual=null;
    invalidarConsultaDocumentoCliente();
    renderClientesVendedor({ forcar: true });
  }

  function abrirAbaFormularioCliente(aba = "dados") {
    if(document.getElementById("clienteTab-"+aba)?.disabled)return;
    document.querySelectorAll("[data-cliente-form-tab]").forEach(btn => {const active=btn.dataset.clienteFormTab===aba;btn.classList.toggle("active",active);btn.setAttribute("aria-selected",String(active));});
    document.querySelectorAll("[data-cliente-form-panel]").forEach(panel => {const active=panel.dataset.clienteFormPanel===aba;panel.classList.toggle("active",active);panel.hidden=!active;});
  }

  function adicionarReferenciaTelefone() {
    const lista = document.getElementById("clienteReferenciasTelefoneLista");
    if (!lista) return;
    if (lista.querySelectorAll(".cliente-ref-row").length >= 5) return UIHelpers?.alerta?.("E permitido adicionar ate 5 telefones de referencia.");
    lista.insertAdjacentHTML("beforeend", htmlReferenciaTelefone({}, lista.querySelectorAll(".cliente-ref-row").length));
  }

  function removerReferenciaTelefone(botao) {
    const linha = botao?.closest?.(".cliente-ref-row");
    const lista = document.getElementById("clienteReferenciasTelefoneLista");
    if (!linha || !lista) return;
    if (lista.querySelectorAll(".cliente-ref-row").length <= 1) {
      linha.querySelectorAll("input").forEach(input => { if (input.type === "checkbox") input.checked = false; else input.value = ""; });
      return;
    }
    linha.remove();
  }

  async function buscarCepCliente() {
    const cep = texto(document.getElementById("clienteVendedorCep")?.value).replace(/\D/g, "");
    if (cep.length !== 8 || typeof fetch !== "function") return;
    try {
      const resposta = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const dados = await resposta.json();
      if (dados?.erro) return UIHelpers?.alerta?.("CEP nao encontrado.");
      const preencher = (id, valor) => { const el = document.getElementById(id); if (el && !texto(el.value)) el.value = valor || ""; };
      preencher("clienteVendedorEndereco", dados.logradouro);
      preencher("clienteVendedorBairro", dados.bairro);
      preencher("clienteVendedorCidade", dados.localidade);
      preencher("clienteVendedorUf", dados.uf);
    } catch (_) {
      UIHelpers?.alerta?.("Nao foi possivel consultar o CEP agora.");
    }
  }

  function referenciasFormularioCliente() {
    return Array.from(document.querySelectorAll("#clienteReferenciasTelefoneLista .cliente-ref-row")).map(linha => ({
      nome: texto(linha.querySelector('[data-ref-campo="nome"]')?.value),
      telefone: texto(linha.querySelector('[data-ref-campo="telefone"]')?.value),
      whatsapp: linha.querySelector('[data-ref-campo="whatsapp"]')?.checked === true
    })).filter(item => item.nome || item.telefone).slice(0, 5);
  }

  function nomesArquivosInput(id) {
    return Array.from(document.getElementById(id)?.files || []).map(file => file.name).filter(Boolean);
  }

  function prepararArquivosCadastroVendedor(){
    const categorias=[["FOTO_PERFIL","clienteVendedorFoto"],...["DOCUMENTO","RESIDENCIA","SELFIE","OUTROS"].map(c=>[c,"clienteArquivo-"+c])];
    const arquivos=categorias.flatMap(([categoria,id])=>Array.from(document.getElementById(id)?.files||[]).map(file=>({categoria,file})));
    if(arquivos.length>10)throw Error("Selecione até 10 arquivos por cadastro.");
    return arquivos.map(item=>{
      const f=item.file,imagem=["image/jpeg","image/png","image/webp"].includes(f.type);
      if(!f.size||f.size>8*1024*1024||(!imagem&&f.type!=="application/pdf")||(["SELFIE","FOTO_PERFIL"].includes(item.categoria)&&!imagem))
        throw Error("Arquivo inválido em "+item.categoria+". Use PDF ou imagem de até 8 MB; foto e selfie apenas imagem.");
      const key=window.crypto?.randomUUID?.()||Date.now()+"_"+Math.random().toString(36).slice(2);
      return {...item,key,done:false,sent:false};
    });
  }
  function sessaoCadastroVendedorAtual(cadastro){
    return texto(State.getTenantId?.())===cadastro.tenant&&texto(State.getUsuario?.()?.authUid||State.getUsuario?.()?.uid||State.getUsuario?.()?.id)===cadastro.uid&&
      (typeof window.firebase?.auth!=="function"||texto(window.firebase.auth()?.currentUser?.uid)===cadastro.uid)&&texto(window.IntegroV27Session?.sessionId?.())===texto(cadastro.sessao);
  }
  async function enviarArquivosCadastroVendedor(cadastro,botao){
    const arquivos=cadastro.arquivos||[];if(!arquivos.some(a=>!a.done))return;
    if(!sessaoCadastroVendedorAtual(cadastro)||!cadastro.id||[cadastro.tenant,cadastro.id].some(v=>String(v).includes("/")))throw Error("Sessão ou cliente alterado.");
    if(!window.firebase?.storage)await window.garantirStorageClientes?.();
    if(!window.firebase?.storage)throw Error("Storage seguro indisponível.");
    const atual=()=>sessaoCadastroVendedorAtual(cadastro);
    const status=document.getElementById("clienteStatusAnexosCadastro"),statusDoc=document.getElementById("statusConsultaDocumentoCliente");
    const progresso=()=>{const msg="Enviando documentação: "+arquivos.filter(a=>a.done).length+"/"+arquivos.length;if(botao?.isConnected)botao.textContent=msg;if(status)status.textContent=msg;if(statusDoc)statusDoc.textContent=msg;};
    const enviar=async a=>{
      if(!atual()||botao?.isConnected===false)throw Error("Sessão ou formulário alterado antes do envio.");
      const nome=a.file.name.slice(0,180),ref=window.firebase.storage().ref(`tenants/${cadastro.tenant}/clientes-documentos/${cadastro.id}/${a.key}`),
        metadados={nomeOriginal:nome,criadoPor:cadastro.uid,categoria:a.categoria};
      const valido=m=>m&&Number(m.size)===a.file.size&&m.contentType===a.file.type&&m.customMetadata?.criadoPor===cadastro.uid&&m.customMetadata?.nomeOriginal===nome&&m.customMetadata?.categoria===a.categoria;
      let m=null;
      if(a.sent){try{m=await ref.getMetadata();}catch(e){if(e?.code!=="storage/object-not-found")throw e;}}
      if(m&&!valido(m))throw Error("Conflito de identificação do arquivo.");
      if(!m){if(!atual())throw Error("Sessão alterada antes do envio.");a.sent=true;const snap=await ref.put(a.file,{contentType:a.file.type,customMetadata:metadados});m=snap?.metadata||await ref.getMetadata();}
      if(!atual()||!valido(m))throw Error("Não foi possível confirmar o anexo.");
      a.done=true;progresso();
    };
    progresso();for(let i=0;i<arquivos.length;i+=3){const resultados=await Promise.allSettled(arquivos.slice(i,i+3).filter(a=>!a.done).map(enviar));if(resultados.some(r=>r.status==="rejected"))throw Error("Um ou mais anexos ainda não foram confirmados. Tente continuar sem criar outra ficha.");}
  }

  function prazoLeituraCadastro(promise, ms = 8000) {
    let timer;
    const limite = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("A consulta da ficha demorou além do esperado.")), ms);
    });
    return Promise.race([promise, limite]).finally(() => clearTimeout(timer));
  }

  async function abrirClienteConfirmadoVendedor(cadastro, botao) {
    const sessaoAtual = () => texto(State.getTenantId?.()) === cadastro.tenant &&
      texto(State.getUsuario?.()?.authUid || State.getUsuario?.()?.uid || State.getUsuario?.()?.id) === cadastro.uid &&
      (typeof window.firebase?.auth!=="function"||texto(window.firebase.auth()?.currentUser?.uid)===cadastro.uid) &&
      texto(window.IntegroV27Session?.sessionId?.())===texto(cadastro.sessao);
    if (!sessaoAtual()) return false;
    const status = document.getElementById("statusConsultaDocumentoCliente");
    if (botao) { botao.disabled = true; botao.textContent = "Abrindo cliente salvo..."; }
    if (status) status.textContent = "Cadastro confirmado. Carregando a ficha pelo identificador do servidor...";
    try {
      const bd = window.db || window.firebase?.firestore?.();
      const salvo = await prazoLeituraCadastro(bd.collection("clientes_operacionais").doc(cadastro.id).get({source:"server"}));
      const dados = salvo.exists ? salvo.data() : null;
      if (!sessaoAtual()) return false;
      if (!dados || texto(dados.clientePlataformaId) !== cadastro.tenant ||
          texto(dados.vendedorAuthUid) !== cadastro.uid || dados.excluido === true) {
        throw new Error("Ficha ainda não acessível na carteira atual.");
      }
      await enviarArquivosCadastroVendedor(cadastro,botao);
      if(!sessaoAtual())return false;
      const novos = [...(State.getClientes?.() || []).filter(c => texto(c.id) !== cadastro.id),
        {...dados, id: cadastro.id, clienteOperacionalId: cadastro.id}];
      State.setClientes?.(novos);
      window.clientesCache = novos;
      // Não trocar a tela de quem já saiu do formulário durante a espera.
      if (botao && !botao.isConnected) return true;
      fecharModal();
      voltarGerenciarClientes();
      if (cadastro.seguirVenda) {
        caches();
        window.trocarTela?.("cobrancas", document.querySelector('#sidebar [data-modulo="operacao"]'));
        abrirAba("vendas");
        selecionarClienteNovaVenda(cadastro.id,{cadastroLeadConfirmado:true});
      } else UIHelpers?.alerta?.("Cliente salvo no Firebase com sucesso.");
      return true;
    } catch (erro) {
      console.error(erro);
      if (!sessaoAtual() || (botao && !botao.isConnected)) return false;
      const pendentes=cadastro.arquivos?.some(a=>!a.done);
      if (status) status.textContent = pendentes?"Cadastro confirmado; documentação pendente. Toque em continuar para concluir os anexos sem duplicar a ficha.":"Cadastro confirmado. Não crie outra ficha. Toque em continuar para buscar novamente o cliente salvo.";
      if (botao) { botao.disabled = false; botao.textContent = "Continuar com cliente salvo"; }
      UIHelpers?.alerta?.(pendentes?"Cadastro confirmado. Falta confirmar a documentação. Toque em continuar.":"Cadastro confirmado. A ficha ainda não carregou; toque em continuar para consultar novamente.");
      return false;
    }
  }

  async function salvarCliente(clienteId = "") {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const nome = texto(document.getElementById("clienteVendedorNome")?.value);
    const apelido = texto(document.getElementById("clienteVendedorApelido")?.value);
    const documento = texto(document.getElementById("clienteVendedorDocumento")?.value);
    const telefone = texto(document.getElementById("clienteVendedorTelefone")?.value);
    const clienteAtual = clienteId ? clientePorId(clienteId) : null;
    const ehLeadAtual = clienteAtual ? clienteEmFluxoLead(clienteAtual) : false;
    const statusOriginal = texto(clienteAtual?.statusAtendimento || clienteAtual?.statusCliente || clienteAtual?.status || "AGUARDANDO_ATENDIMENTO").toUpperCase();
    const statusAtendimento = texto(document.getElementById("clienteVendedorStatusAtendimento")?.value || statusOriginal || "AGUARDANDO_ATENDIMENTO").toUpperCase();
    const tenantId = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    if (!tenantId) return UIHelpers?.alerta?.("Empresa/tenant nao identificado para criar cliente. Atualize a sessao e tente novamente.");
    const botao = document.getElementById("salvarClienteVendedorBtn");
    if (botao?.disabled) return;
    const fiscal = documentoFiscalVendedor(documento);
    if(leadCadastroAtual?.documentoTravado&&fiscal!==documentoFiscalVendedor(leadCadastroAtual.ficha?.documento))
      return UIHelpers?.alerta?.("O documento original do lead está bloqueado.");
    const uidCadastro = texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId);
    const chaveCadastro = chaveCadastroVendedor(tenantId, uidCadastro, fiscal);
    const pendente = !clienteId && cadastrosVendedorPendentes.get(chaveCadastro);
    if (pendente) {
      if (pendente.id) {
        if (await abrirClienteConfirmadoVendedor(pendente, botao) && !botao?.isConnected) cadastrosVendedorPendentes.delete(chaveCadastro);
        return;
      }
      return UIHelpers?.alerta?.("Cadastro aguardando confirmação. Não envie novamente; consulte a ficha pelo documento.");
    }
    if (!nome || !documento || !telefone) return UIHelpers?.alerta?.("Informe nome, documento e telefone principal.");
    if (!clienteId && (!documentoClienteConsultado?.liberado ||
        documentoClienteConsultado.documento !== documentoFiscalVendedor(documento) ||
        documentoClienteConsultado.tenant !== tenantId || (documentoClienteConsultado.uid&&documentoClienteConsultado.uid!==uidCadastro) ||
        (documentoClienteConsultado.sessao!=null&&documentoClienteConsultado.sessao!==texto(window.IntegroV27Session?.sessionId?.())))) {
      return UIHelpers?.alerta?.("Consulte o CPF/CNPJ e obtenha autorização antes de continuar o cadastro.");
    }
    const editPending=clienteId&&botao&&edicaoAnexosPendentes.get(botao);
    let arquivos;try{arquivos=editPending?.arquivos||prepararArquivosCadastroVendedor();}catch(e){UIHelpers?.alerta?.(e.message);return;}
    if (botao) { botao.disabled = true; botao.textContent = clienteId ? "Salvando alterações..." : "Criando cliente..."; }
    if(editPending){
      try{await enviarArquivosCadastroVendedor(editPending,botao);edicaoAnexosPendentes.delete(botao);fecharModal();await recarregarClientesVendedorDados();voltarGerenciarClientes();UIHelpers?.alerta?.("Cliente salvo e documentação confirmada.");}
      catch(e){UIHelpers?.alerta?.("Dados salvos; documentação pendente. "+e.message);botao.disabled=false;botao.textContent="Concluir anexos";}
      return;
    }
    let avisoEspera, envioIniciado=false;
    const tentativa = !clienteId ? {tenant:tenantId, uid:uidCadastro, sessao:texto(window.IntegroV27Session?.sessionId?.()), id:"", seguirVenda:origemCadastroNovaVenda,arquivos} : null;
    if (tentativa) {
      cadastrosVendedorPendentes.set(chaveCadastro, tentativa);
      avisoEspera=setTimeout(() => {
        if (botao?.isConnected) botao.textContent = "Aguardando confirmação...";
        const status = document.getElementById("statusConsultaDocumentoCliente");
        if (status && botao?.isConnected) status.textContent = "O servidor ainda não confirmou o cadastro. Não envie novamente.";
      },10000);
    }
    try {
      const observacaoLead = texto(document.getElementById("clienteVendedorObservacao")?.value);
      if (clienteId && ehLeadAtual && statusAtendimento === "RETORNADO_LEADS") {
        const motivo = observacaoLead || "Retornado pelo vendedor no cadastro do cliente";
        await devolverLeadAoSetorVendedor(clienteId, motivo, usuario, window.db || window.firebase?.firestore?.());
        await recarregarClientesVendedorDados();
        clienteFormularioAbertoId = "";
        renderClientesVendedor({ forcar: true });
        UIHelpers?.alerta?.("Lead retornado para o setor responsável.");
        return;
      } else if (clienteId && ehLeadAtual && statusAtendimento && statusAtendimento !== statusOriginal && typeof window.ClientesService?.registrarAtendimento === "function") {
        const motivo = ["NAO_CONVERTIDO", "RECUSADO"].includes(statusAtendimento) ? (observacaoLead || "Status atualizado pelo vendedor") : "";
        await window.ClientesService.registrarAtendimento(clienteId, { statusAtendimento, status: statusAtendimento, observacao: observacaoLead, motivo, canal: "OUTRO" }, usuario, { db: window.db || window.firebase?.firestore?.() });
      }
      const authUid = texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId);
      const vendedorId = texto(usuario.vendedorId || usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId);
      const payload = {
        nome,
        nomeCompleto: nome,
        apelido,
        documento,
        tipoCliente: texto(document.getElementById("clienteVendedorTipoCliente")?.value || "PF"),
        tipoDocumento: texto(document.getElementById("clienteVendedorTipoDocumento")?.value || "CPF"),
        sexoDeclarado:(texto(document.getElementById("clienteVendedorTipoDocumento")?.value || "CPF")==="CPF") ? (document.getElementById("clienteVendedorSexo")?.value || "NAO_INFORMADO") : "NAO_INFORMADO",
        telefonePrincipal: telefone,
        telefone,
        telefonePrincipalWhatsapp: document.getElementById("clienteVendedorTelefoneWhatsapp")?.checked === true,
        telefonesReferencia: referenciasFormularioCliente(),
        cep: texto(document.getElementById("clienteVendedorCep")?.value),
        endereco: texto(document.getElementById("clienteVendedorEndereco")?.value),
        numero: texto(document.getElementById("clienteVendedorNumero")?.value),
        complemento: texto(document.getElementById("clienteVendedorComplemento")?.value),
        bairro: texto(document.getElementById("clienteVendedorBairro")?.value),
        cidade: texto(document.getElementById("clienteVendedorCidade")?.value),
        uf: texto(document.getElementById("clienteVendedorUf")?.value).toUpperCase(),
        statusAtendimento,
        observacao: texto(document.getElementById("clienteVendedorObservacao")?.value),
        dadosBancarios: {
          banco: texto(document.getElementById("clienteVendedorBanco")?.value),
          agencia: texto(document.getElementById("clienteVendedorAgencia")?.value),
          conta: texto(document.getElementById("clienteVendedorConta")?.value),
          tipoConta: texto(document.getElementById("clienteVendedorTipoConta")?.value),
          pix: texto(document.getElementById("clienteVendedorPix")?.value)
        },
        fotoPerfilNome: arquivos.find(a=>a.categoria==="FOTO_PERFIL")?.file.name || clienteAtual?.fotoPerfilNome || "",
        documentosAnexosNomes: [...new Set([...(Array.isArray(clienteAtual?.documentosAnexosNomes)?clienteAtual.documentosAnexosNomes:[]),...arquivos.filter(a=>a.categoria!=="FOTO_PERFIL").map(a=>a.file.name)])].slice(0,10),
        origem: clienteId ? "ATUALIZACAO_VENDEDOR" : "CADASTRO_DIRETO",
        clientePlataformaId: tenantId,
        tenantId,
        empresaId: tenantId,
        vendedorId,
        vendedorAuthUid: authUid,
        vendedorUid: authUid,
        criadoPor: authUid,
        criadoPorId: authUid,
        equipeId: usuario.equipeId || usuario.equipesIds?.[0] || usuario.equipeIds?.[0] || ""
      };
      if (clienteId) {
        if (!window.ClientesService?.atualizarCliente) throw new Error("Servico de clientes indisponivel.");
        await window.ClientesService.atualizarCliente(clienteId, payload, usuario, { db: window.db || window.firebase?.firestore?.() });
        const draft={tenant:tenantId,uid:authUid,sessao:texto(window.IntegroV27Session?.sessionId?.()),id:clienteAtual?.clienteOperacionalId||clienteId,arquivos};
        if(arquivos.length&&botao){edicaoAnexosPendentes.set(botao,draft);try{await enviarArquivosCadastroVendedor(draft,botao);edicaoAnexosPendentes.delete(botao);}catch(e){UIHelpers?.alerta?.("Dados do cliente salvos; documentação pendente. "+e.message);return;}}
        fecharModal();
        await recarregarClientesVendedorDados();
        voltarGerenciarClientes();
        UIHelpers?.alerta?.("Cliente salvo no Firebase com sucesso.");
      } else {
        // A criação só é confirmada pela callable; nunca presumir pelo payload local.
        envioIniciado=true;
        const retorno = (await callableClientes("cadastrarClienteOperacionalV27")({dados:payload,...(leadCadastroAtual?{indicacaoId:leadCadastroAtual.indicacaoId}:{})})).data || {};
        const novoClienteId = texto(retorno.clienteOperacionalId);
        if (!retorno.ok || !novoClienteId) throw new Error("O servidor não confirmou o cadastro. Consulte o documento antes de tentar novamente.");
        clearTimeout(avisoEspera);
        tentativa.id=novoClienteId;
        if (await abrirClienteConfirmadoVendedor(tentativa, botao) && !botao?.isConnected) cadastrosVendedorPendentes.delete(chaveCadastro);
      }
    } catch (erro) {
      console.error(erro);
      const status = document.getElementById("statusConsultaDocumentoCliente");
      const docOcupado=!clienteId&&/CPF\/CNPJ já cadastrado/i.test(texto(erro?.message))&&botao?.isConnected!==false&&documentoFiscalVendedor(document.getElementById("clienteVendedorDocumento")?.value)===fiscal;
      if(docOcupado){invalidarConsultaDocumentoCliente();estadoDocumentoCadastro("duplicado","Documento já cadastrado. Consulte novamente para solicitar autorização.");}
      if (!clienteId && /Telefone já vinculado/i.test(texto(erro?.message)) && status) {
        status.textContent = "Telefone cadastrado em outra ficha. É necessária autorização para continuar.";
        const solicitar = document.createElement("button");
        solicitar.type = "button";
        solicitar.className = "ghost-btn";
        solicitar.textContent = "Solicitar autorização do telefone";
        solicitar.addEventListener("click", () => solicitarDuplicidadeClienteVendedor(
          documento, status, telefone
        ));
        const acoes = document.createElement("div");
        acoes.className = "integro-doc-acoes";
        acoes.appendChild(solicitar);
        status.appendChild(acoes);
      }
      if (tentativa && !tentativa.id) {
        const codigo=texto(erro?.code).replace(/^functions\//,"");
        if (!envioIniciado || ["invalid-argument","failed-precondition","permission-denied","unauthenticated","already-exists","not-found"].includes(codigo)) {
          cadastrosVendedorPendentes.delete(chaveCadastro);
          if(docOcupado)void consultarDocumentoCliente();
        } else {
          tentativa.indeterminada=true;
          if (status) status.textContent="Não houve confirmação do servidor. Consulte o documento antes de enviar novamente.";
          UIHelpers?.alerta?.("Cadastro sem confirmação. Consulte o CPF/CNPJ para verificar se foi recebido; não envie novamente.");
          return;
        }
      }
      UIHelpers?.alerta?.(erro?.message || "Nao foi possivel salvar o cliente.");
    } finally {
      clearTimeout(avisoEspera);
      if (botao && (!tentativa || !cadastrosVendedorPendentes.has(chaveCadastro))) {
        botao.disabled = !clienteId&&(!documentoClienteConsultado?.liberado||documentoClienteConsultado.documento!==documentoFiscalVendedor(document.getElementById("clienteVendedorDocumento")?.value));
        botao.textContent = clienteId ? (edicaoAnexosPendentes.get(botao)?"Concluir anexos":"Salvar alterações") : "Criar cliente";
      } else if (botao?.isConnected && tentativa && !tentativa.id) {
        botao.textContent = "Cadastro aguardando confirmação";
      }
    }
  }

  async function excluirCliente(clienteId) {
    if (!confirm("Excluir este cliente? Isso so e permitido para cadastro criado por voce e sem historico de venda.")) return;
    try {
      await window.ClientesService?.excluirClienteSemHistorico?.(clienteId, usuarioAtual || State.getUsuario?.(), { db: window.db || window.firebase?.firestore?.() });
      await recarregarClientesVendedorDados();
      renderClientesVendedor();
      UIHelpers?.alerta?.("Cliente excluido com sucesso.");
    } catch (erro) {
      console.error(erro);
      UIHelpers?.alerta?.(erro?.message || "Não foi possível excluir o cliente.");
    }
  }

  async function retornarClienteLeads(clienteId) {
    const motivo = prompt("Informe o motivo para retornar o cliente ao setor de leads:");
    if (!motivo) return;
    try {
      await devolverLeadAoSetorVendedor(clienteId, motivo, usuarioAtual || State.getUsuario?.() || {}, window.db || window.firebase?.firestore?.());
      await recarregarClientesVendedorDados();
      renderClientesVendedor();
      UIHelpers?.alerta?.("Cliente retornado ao setor de leads.");
    } catch (erro) {
      console.error(erro);
      UIHelpers?.alerta?.(erro?.message || "Não foi possível retornar o cliente para leads.");
    }
  }

  function abrirWhatsAppCliente(clienteId) {
    const cliente = clientePorId(clienteId);
    const numeroWhats = telefoneWhatsappCliente(cliente || {});
    if (!numeroWhats) return UIHelpers?.alerta?.("Cliente sem telefone cadastrado.");
    window.open(`https://wa.me/${numeroWhats}`, "_blank", "noopener,noreferrer");
  }

  function item(vendaId) {
    caches();
    return window.IntegroVendedorOperacao?.montarCarteira?.({ clientes: window.clientesCache, vendas: window.vendasCache, parcelas: window.parcelasCache, pagamentosHoje: window.pagamentosHojeCache, historico: window.historicoCobrancasCache, usuario: usuarioAtual || State.getUsuario?.(), hoje: dataCaixa() }).find(registro => texto(registro.vendaId) === texto(vendaId));
  }

  function caixaPertenceSessaoVendedor(caixa, usuario, tenantId, consultaRevisao=false) {
    if (!caixa || !tenantId || texto(caixa.clientePlataformaId || caixa.tenantId || caixa.empresaId) !== tenantId) return false;
    const revisaoConfirmada=consultaRevisao&&window.IntegroV27Session?.emRevisao?.()===true&&
      texto(caixa.id)===texto(window.IntegroV27Session.caixaId())&&caixa.revisaoAtiva===true;
    if ((!revisaoConfirmada&&(!["ABERTO","REABERTO"].includes(texto(caixa.status || caixa.situacao || caixa.estado).toUpperCase()) ||
        caixa.ativo === false)) || caixa.excluido === true) return false;
    const uid=texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    const owner=texto(caixa.vendedorAuthUid || caixa.vendedorUid);
    if (!uid) return false;
    if (owner) return owner === uid;
    // Somente o vínculo de vendedor, nunca o usuário que abriu/criou o caixa.
    return [caixa.vendedorId,caixa.usuarioId].filter(Boolean).some(id=>idsUsuario(usuario).has(String(id)));
  }

  function caixaAberto() {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const tenantId = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const caixaSessao=texto(window.IntegroV27Session?.caixaId?.());
    const caixas = [...(State.getCaixas?.() || [])];

    if (window.caixaAtual) caixas.push(window.caixaAtual);
    try {
      const salvo = localStorage.getItem("caixaAtual");
      if (salvo) caixas.push(JSON.parse(salvo));
    } catch (_) {}

    const mapa = new Map();
    caixas.forEach(caixa => {
      const id = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
      if (id && !mapa.has(id)) mapa.set(id, { ...caixa, id });
    });

    const candidatos = [...mapa.values()].filter(caixa =>
      (!caixaSessao || texto(caixa.id)===caixaSessao) &&
      caixaPertenceSessaoVendedor(caixa,usuario,tenantId,true)
    ).sort((a, b) => dataRegistro(b).localeCompare(dataRegistro(a)) || texto(b.id).localeCompare(texto(a.id)));

    const caixa = candidatos[0] || null;
    if (caixa) {
      window.caixaAtual = caixa;
      const atuais = State.getCaixas?.() || [];
      if (!atuais.some(item => texto(item?.id) === texto(caixa.id))) State.setCaixas?.([caixa, ...atuais]);
      try { localStorage.setItem("caixaAtual", JSON.stringify(caixa)); } catch (_) {}
    }
    return caixa;
  }

  async function garantirCaixaAberto({somenteConsulta=false}={}) {
    if(window.IntegroV27Session?.emRevisao?.()&&!somenteConsulta)return null;
    const usuario=usuarioAtual || State.getUsuario?.() || {};
    const tenantId=texto(State.getTenantId?.() || usuario.clientePlataformaId);
    const uid=texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid);
    const sessao=texto(window.IntegroV27Session?.sessionId?.());
    const caixaSessao=texto(window.IntegroV27Session?.caixaId?.());
    if (caixaSessao) {
      try {
        const db=window.db || window.firebase?.firestore?.();
        if(!db || !uid || !tenantId)return null;
        const snap=await db.collection("caixas").doc(caixaSessao).get({source:"server"});
        const mudou=texto(window.IntegroV27Session?.caixaId?.())!==caixaSessao ||
          texto(window.IntegroV27Session?.sessionId?.())!==sessao ||
          texto(window.firebase?.auth?.()?.currentUser?.uid || State.getUsuario?.()?.authUid)!==uid ||
          texto(State.getTenantId?.() || State.getUsuario?.()?.clientePlataformaId)!==tenantId;
        if(mudou || !snap.exists)return null;
        const caixa={...snap.data(),id:snap.id};
        if(!caixaPertenceSessaoVendedor(caixa,usuario,tenantId,somenteConsulta))return null;
        const atuais=State.getCaixas?.()||[];
        const confirmados=[caixa,...atuais.filter(c=>texto(c.id)!==caixaSessao)];
        State.setCaixas?.(confirmados);
        window.caixasCache=confirmados;
        window.caixaAtual=caixa;
        try{localStorage.setItem("caixaAtual",JSON.stringify(caixa));}catch(_){}
        return caixa;
      }catch(erro){
        console.warn("[ÍNTEGRO VENDEDOR] Não foi possível confirmar o caixa atual no servidor.",erro?.message||erro);
        return null;
      }
    }
    let caixa = caixaAberto();
    if (caixa) return caixa;

    try {
      await window.IntegroPerfisUnificados?.carregarCaixasVendedor?.();
    } catch (erro) {
      console.warn("[ÍNTEGRO VENDEDOR] Não foi possível atualizar o caixa antes da operação.", erro);
    }

    caixa = caixaAberto();
    return caixa;
  }

  function valorCentavosMovimentacao(valor) {
    const normalizado = texto(valor).replace(/\./g, "").replace(",", ".");
    const n = Number(normalizado || 0);
    return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) : 0;
  }

  function valorMovimento(registro = {}) {
    if (Number.isFinite(Number(registro.valorCentavos))) return Number(registro.valorCentavos) / 100;
    return numero(registro.valor || registro.valorLancamento || registro.total || 0);
  }

  function tipoMovimento(registro = {}) {
    return texto(registro.tipoLancamento || registro.tipoSolicitacao || registro.tipo || registro.origem).toUpperCase();
  }

  function statusMovimento(registro = {}) {
    return texto(registro.statusLancamento || registro.statusSolicitacao || registro.status || "CONFIRMADO").toUpperCase();
  }

  function idMovimento(registro = {}) {
    return texto(registro.id || registro.lancamentoId || registro.solicitacaoId || registro.docId);
  }

  function contextoPersistenciaMovimentos(caixaId = "") {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const tenantId = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const authUid = texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId);
    const caixa = texto(caixaId);
    if (!tenantId || !authUid || !caixa) return null;
    return { tenantId, authUid, caixaId: caixa };
  }

  function chavePersistenciaMovimentos(caixaId = "") {
    const contexto = contextoPersistenciaMovimentos(caixaId);
    return contexto ? `${MOVIMENTOS_SESSAO_PREFIXO}:${contexto.tenantId}:${contexto.authUid}:${contexto.caixaId}` : "";
  }

  function movimentoSerializavel(registro = {}, fonte = "") {
    const id = idMovimento(registro);
    const caixaId = texto(registro.caixaId || registro.idCaixa || registro.caixaAtualId);
    if (!id || !caixaId) return null;
    const copia = { ...registro };
    ["criadoEm", "atualizadoEm", "analisadoEm", "canceladoEm"].forEach(campo => {
      const valor = copia[campo];
      if (valor?.toDate) copia[`${campo}Texto`] = valor.toDate().toISOString();
      delete copia[campo];
    });
    return {
      ...copia,
      id,
      fonte: fonte || registro.fonte || "ledger",
      caixaId,
      __integroMovimentoConfirmado: true,
      __integroMovimentoConfirmadoEm: Number(registro.__integroMovimentoConfirmadoEm || Date.now())
    };
  }

  function lerMovimentosPersistidos(caixaId = "") {
    const chave = chavePersistenciaMovimentos(caixaId);
    if (!chave) return [];
    try {
      const lista = JSON.parse(sessionStorage.getItem(chave) || "[]");
      const agora = Date.now();
      const validos = (Array.isArray(lista) ? lista : []).filter(item => {
        const confirmadoEm = Number(item?.__integroMovimentoConfirmadoEm || 0);
        return idMovimento(item) && texto(item?.caixaId) === texto(caixaId) &&
          confirmadoEm > 0 && (agora - confirmadoEm) <= MOVIMENTOS_SESSAO_TTL_MS;
      });
      if (validos.length !== lista.length) sessionStorage.setItem(chave, JSON.stringify(validos));
      return validos;
    } catch (_) {
      return [];
    }
  }

  function salvarMovimentosPersistidos(caixaId = "", movimentos = []) {
    const chave = chavePersistenciaMovimentos(caixaId);
    if (!chave) return [];
    const mapa = new Map();
    (Array.isArray(movimentos) ? movimentos : []).forEach(item => {
      const serializado = movimentoSerializavel(item, item?.fonte);
      if (serializado) mapa.set(idMovimento(serializado), serializado);
    });
    const lista = [...mapa.values()]
      .sort((a, b) => Number(b.__integroMovimentoConfirmadoEm || 0) - Number(a.__integroMovimentoConfirmadoEm || 0))
      .slice(0, MOVIMENTOS_SESSAO_LIMITE);
    try { sessionStorage.setItem(chave, JSON.stringify(lista)); } catch (_) {}
    return lista;
  }

  function persistirMovimentoConfirmado(registro = {}, fonte = "") {
    const item = movimentoSerializavel(registro, fonte);
    if (!item) return registro;
    const atuais = lerMovimentosPersistidos(item.caixaId);
    salvarMovimentosPersistidos(item.caixaId, [item, ...atuais.filter(atual => idMovimento(atual) !== item.id)]);
    return item;
  }

  function atualizarMovimentoPersistido(caixaId = "", id = "", alteracoes = {}) {
    const alvo = texto(id);
    if (!caixaId || !alvo) return;
    const atuais = lerMovimentosPersistidos(caixaId);
    const atualizados = atuais.map(item => idMovimento(item) === alvo
      ? persistirMovimentoConfirmado({ ...item, ...alteracoes, caixaId }, item.fonte)
      : item);
    salvarMovimentosPersistidos(caixaId, atualizados);
  }

  function deduplicarMovimentos(listas = []) {
    const mapa = new Map();
    (Array.isArray(listas) ? listas.flat() : []).forEach(item => {
      const id = idMovimento(item);
      if (id) mapa.set(id, item);
    });
    return [...mapa.values()];
  }

  function categoriaMovimento(registro = {}) {
    return texto(registro.categoriaNome || registro.nomeCategoria || registro.categoria || registro.metadados?.categoriaNome || "Sem categoria");
  }

  function caixaEstaAberto(caixa = {}) {
    return ["ABERTO", "REABERTO"].includes(texto(caixa.status || caixa.statusCaixa).toUpperCase());
  }

  function saldoAtualCaixa(caixa = {}) {
    if (Number.isFinite(Number(caixa.saldoAtualCentavos))) return Number(caixa.saldoAtualCentavos) / 100;
    return numero(caixa.saldoAtual ?? caixa.valorAtual ?? caixa.caixaAtual ?? caixa.saldo ?? 0);
  }


  function atualizarCaixaLocalAposMovimento(caixa = {}, tipo = "", valorCentavos = 0) {
    const tipoNormalizado = texto(tipo).toUpperCase();
    const valor = Math.abs(Math.round(Number(valorCentavos || 0)));
    if (!caixa?.id || !valor || !["INGRESSO", "GASTO", "RETIRADA"].includes(tipoNormalizado)) return caixa;

    const saldoAnteriorCentavos = Number.isFinite(Number(caixa.saldoAtualCentavos))
      ? Math.round(Number(caixa.saldoAtualCentavos))
      : Math.round(saldoAtualCaixa(caixa) * 100);
    const delta = tipoNormalizado === "INGRESSO" ? valor : -valor;
    const campoTotal = tipoNormalizado === "INGRESSO" ? "totalIngressosCentavos"
      : tipoNormalizado === "GASTO" ? "totalGastosCentavos"
      : "totalRetiradasCentavos";
    const novoSaldoCentavos = saldoAnteriorCentavos + delta;
    const atualizado = {
      ...caixa,
      saldoAtualCentavos: novoSaldoCentavos,
      saldoAtual: novoSaldoCentavos / 100,
      valorAtual: novoSaldoCentavos / 100,
      caixaAtual: novoSaldoCentavos / 100,
      [campoTotal]: Math.round(Number(caixa[campoTotal] || 0)) + valor,
      atualizadoEmTexto: new Date().toISOString()
    };

    const caixas = State.getCaixas?.() || [];
    State.setCaixas?.(caixas.some(item => texto(item?.id) === texto(caixa.id))
      ? caixas.map(item => texto(item?.id) === texto(caixa.id) ? atualizado : item)
      : [atualizado, ...caixas]);
    window.caixaAtual = atualizado;
    window.caixasCache = (window.caixasCache || []).some(item => texto(item?.id) === texto(caixa.id))
      ? (window.caixasCache || []).map(item => texto(item?.id) === texto(caixa.id) ? atualizado : item)
      : [atualizado, ...(window.caixasCache || [])];
    try { localStorage.setItem("caixaAtual", JSON.stringify(atualizado)); } catch (_) {}
    return atualizado;
  }

  function publicarMovimentoConfirmadoNaInterface(item, fonte) {
    const detail = {
      perfil: "vendedor",
      tenantId: texto(item?.clientePlataformaId || item?.tenantId || item?.empresaId),
      vendedorId: texto(item?.vendedorId),
      vendedorAuthUid: texto(item?.vendedorAuthUid),
      equipeIds: [texto(item?.equipeId)].filter(Boolean),
      colecoes: [fonte === "solicitacao" ? "requests" : "ledger"],
      lancamentos: window.lancamentosFinanceirosCache || [],
      solicitacoes: window.solicitacoesCache || [],
      localConfirmado: true,
      atualizadoEm: new Date().toISOString()
    };
    window.setTimeout(() => {
      document.dispatchEvent(new CustomEvent("integro-operacoes-tempo-real-atualizadas", { detail }));
      document.dispatchEvent(new CustomEvent("integro-perfil-dados-carregados", { detail: { usuario: usuarioAtual || State.getUsuario?.(), perfil: "vendedor", tempoReal: true, localConfirmado: true, colecoes: detail.colecoes } }));
    }, 0);
  }

  function inserirMovimentoCacheLocal(registro = {}, fonte = "ledger") {
    const item = persistirMovimentoConfirmado({ ...registro, fonte }, fonte);
    const id = idMovimento(item);
    if (!id) return item;
    const nomeCache = fonte === "solicitacao" ? "solicitacoesCache" : "lancamentosFinanceirosCache";
    const atual = Array.isArray(window[nomeCache]) ? window[nomeCache] : [];
    window[nomeCache] = [item, ...atual.filter(registroAtual => idMovimento(registroAtual) !== id)];
    if (fonte === "solicitacao") {
      const solicitacoes = State.getSolicitacoes?.() || [];
      State.setSolicitacoes?.([item, ...solicitacoes.filter(registroAtual => idMovimento(registroAtual) !== id)]);
    } else {
      const lancamentos = State.getLancamentosFinanceiros?.() || [];
      State.setLancamentosFinanceiros?.([item, ...lancamentos.filter(registroAtual => idMovimento(registroAtual) !== id)]);
      window.lancamentosCache = window.lancamentosFinanceirosCache;
    }
    publicarMovimentoConfirmadoNaInterface(item, fonte);
    return item;
  }

  async function sincronizarMovimentacoesVendedor(caixaId = "") {
    try {
      // Uma gravação transacional invalida qualquer listagem vazia armazenada antes
      // dela. A atualização seguinte precisa consultar novamente o Firestore.
      window.IntegroDataRuntime?.invalidar?.(`movimentacoes-vendedor:${texto(caixaId)}`);
      window.IntegroDataRuntime?.invalidar?.("lancamentos_financeiros");
      window.IntegroDataRuntime?.invalidar?.("solicitacoes");
      if (window.IntegroPerfisUnificados?.carregarMovimentacoesVendedor) {
        await window.IntegroPerfisUnificados.carregarMovimentacoesVendedor(caixaId);
      } else {
        await window.IntegroPerfisUnificados?.carregarTudo?.();
      }
      caches();
      return true;
    } catch (erro) {
      console.warn("[ÍNTEGRO VENDEDOR] Lançamento salvo, mas a atualização imediata da lista não foi concluída.", erro);
      return false;
    }
  }

  function dataHoraMovimento(registro = {}) {
    const valor = registro.criadoEm || registro.atualizadoEm || registro.analisadoEm || registro.dataOperacional || registro.criadoEmTexto || registro.data;
    try {
      const data = valor?.toDate ? valor.toDate() : valor instanceof Date ? valor : texto(valor).length >= 10 ? new Date(texto(valor).slice(0, 10) + "T12:00:00") : null;
      if (data && !Number.isNaN(data.getTime())) return data.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
    } catch (_) {}
    return dataClienteFormatada(valor) || "-";
  }

  function tipoCategoriaMovimentacao(categoria = {}) {
    return texto(categoria.tipoMovimentacao || categoria.tipo || categoria.categoriaTipo || categoria.natureza || categoria.grupo).toUpperCase();
  }

  function nomeCategoriaMovimentacao(categoria = {}) {
    return texto(categoria.nome || categoria.titulo || categoria.descricao || categoria.categoria || "Categoria");
  }

  function categoriaAtiva(categoria = {}) {
    const status = texto(categoria.status || "ATIVO").toUpperCase();
    return categoria.ativo !== false && categoria.excluido !== true && !["INATIVO", "BLOQUEADO", "EXCLUIDO"].includes(status);
  }

  async function carregarCategoriasMovimentacaoVendedor(forcar = false) {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const tenantId = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    if (!tenantId) return [];
    if (!forcar && categoriasMovimentacaoTenant === tenantId && categoriasMovimentacaoVendedor.length) return categoriasMovimentacaoVendedor;
    if (carregandoCategoriasMovimentacao) return carregandoCategoriasMovimentacao;
    carregandoCategoriasMovimentacao = (async () => {
      const db = window.db || window.firebase?.firestore?.();
      if (!db) return [];
      const snapshot = await db.collection("categoriasMovimentacao").where("clientePlataformaId", "==", tenantId).limit(500).get();
      categoriasMovimentacaoVendedor = (snapshot?.docs || []).map(doc => ({ id: doc.id, ...doc.data() })).filter(categoriaAtiva).sort((a, b) => nomeCategoriaMovimentacao(a).localeCompare(nomeCategoriaMovimentacao(b), "pt-BR"));
      categoriasMovimentacaoTenant = tenantId;
      return categoriasMovimentacaoVendedor;
    })().catch(erro => {
      console.warn("[ÍNTEGRO VENDEDOR] Não foi possível carregar categorias de movimentação.", erro);
      categoriasMovimentacaoVendedor = [];
      return [];
    }).finally(() => { carregandoCategoriasMovimentacao = null; });
    return carregandoCategoriasMovimentacao;
  }

  function categoriasMovimentacaoPorTipo(tipo) {
    const alvo = texto(tipo).toUpperCase();
    return categoriasMovimentacaoVendedor.filter(categoria => {
      const tipoCategoria = tipoCategoriaMovimentacao(categoria);
      if (!tipoCategoria) return true;
      if (alvo === "RETIRADA") return tipoCategoria.includes("RETIR") || tipoCategoria.includes("RECOLH");
      if (alvo === "GASTO") return tipoCategoria.includes("GAST") || tipoCategoria.includes("DESP");
      return tipoCategoria.includes("INGRESS") || tipoCategoria.includes("ENTRADA");
    });
  }

  function movimentosDoCaixaVendedor(caixa = caixaAberto()) {
    const caixaId = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    const tenantId = texto(State.getTenantId?.() || usuarioAtual?.clientePlataformaId || usuarioAtual?.tenantId || usuarioAtual?.empresaId);
    const pertenceCaixa = item => {
      const tenantItem = texto(item?.clientePlataformaId || item?.tenantId || item?.empresaId);
      return texto(item?.caixaId || item?.idCaixa || item?.caixaAtualId) === caixaId && (!tenantId || !tenantItem || tenantItem === tenantId) && pertenceAoVendedor(item);
    };
    const persistidos = lerMovimentosPersistidos(caixaId);
    const lancamentosBase = deduplicarMovimentos([
      persistidos.filter(item => item.fonte === "ledger"),
      (window.lancamentosFinanceirosCache || window.lancamentosCache || [])
    ]);
    const lancamentos = lancamentosBase
      .filter(pertenceCaixa)
      .filter(item => ["INGRESSO", "GASTO", "RETIRADA"].includes(tipoMovimento(item)))
      .map(item => ({ ...item, fonte: "ledger" }));
    const origensLancadas = new Set(lancamentos.flatMap(item => [
      texto(item.origemId),
      texto(item.metadados?.solicitacaoId)
    ]).filter(Boolean));
    const solicitacoesBase = deduplicarMovimentos([
      persistidos.filter(item => item.fonte === "solicitacao"),
      (window.solicitacoesCache || State.getSolicitacoes?.() || [])
    ]);
    const solicitacoes = solicitacoesBase
      .filter(pertenceCaixa)
      .filter(item => tipoMovimento(item).includes("INGRESSO"))
      .filter(item => {
        const status = statusMovimento(item);
        const id = idMovimento(item);
        return !(["APROVADA", "APROVADO", "CONFIRMADA", "CONFIRMADO"].includes(status) && origensLancadas.has(id));
      })
      .map(item => ({ ...item, fonte: "solicitacao" }));

    const reconciliados = [...lancamentos, ...solicitacoes];
    if (reconciliados.length) {
      salvarMovimentosPersistidos(caixaId, reconciliados.map(item => ({
        ...item,
        __integroMovimentoConfirmado: true,
        __integroMovimentoConfirmadoEm: Number(item.__integroMovimentoConfirmadoEm || Date.now())
      })));
    }
    return reconciliados.sort((a, b) => dataHoraMovimento(b).localeCompare(dataHoraMovimento(a), "pt-BR"));
  }

  function movimentoImpactaCaixa(item = {}) {
    const status = statusMovimento(item);
    if (["CANCELADO", "CANCELADA", "ESTORNADO", "RECUSADA", "RECUSADO", "PENDENTE"].includes(status)) return false;
    return ["CONFIRMADO", "CONFIRMADA", "APROVADO", "APROVADA"].includes(status);
  }

  function totaisMovimentacoes(movimentos = []) {
    const total = tipo => movimentos
      .filter(item => tipoMovimento(item).includes(tipo))
      .filter(movimentoImpactaCaixa)
      .reduce((soma, item) => soma + valorMovimento(item), 0);
    return { ingressos: total("INGRESSO"), gastos: total("GASTO"), retiradas: total("RETIR") };
  }

  function vendedorPodeCancelarMovimento(item = {}, caixa = caixaAberto()) {
    if (!caixa || !caixaEstaAberto(caixa) || texto(item.caixaId || item.idCaixa || item.caixaAtualId) !== texto(caixa.id)) return false;
    if (!pertenceAoVendedor(item)) return false;
    const status = statusMovimento(item);
    const tipo = tipoMovimento(item);
    if (item.fonte === "solicitacao") return tipo.includes("INGRESSO") && status === "PENDENTE";
    return item.fonte === "ledger" && ["GASTO", "RETIRADA"].includes(tipo) && status === "CONFIRMADO";
  }

  function classeTipoMovimento(item = {}) {
    const tipo = tipoMovimento(item);
    if (tipo.includes("INGRESSO")) return "ingresso";
    if (tipo.includes("GASTO")) return "gasto";
    return "retirada";
  }

  function rotuloTipoMovimento(item = {}) {
    const tipo = tipoMovimento(item);
    const status = statusMovimento(item);
    if (tipo.includes("INGRESSO")) return item.fonte === "solicitacao" && status === "PENDENTE" ? "Solicitação de ingresso" : "Ingresso no caixa";
    if (tipo.includes("GASTO")) return "Gasto do caixa";
    return "Retirada do caixa";
  }

  function rotuloImpactoMovimento(item = {}) {
    const tipo = tipoMovimento(item);
    const status = statusMovimento(item);
    if (tipo.includes("INGRESSO") && status === "PENDENTE") return "Aguardando aprovação — ainda não altera o saldo";
    if (["CANCELADO", "CANCELADA", "ESTORNADO", "RECUSADO", "RECUSADA"].includes(status)) return "Sem impacto no saldo atual";
    return tipo.includes("INGRESSO") ? "Entrada confirmada no caixa" : "Saída confirmada do caixa";
  }

  function valorExibidoMovimento(item = {}) {
    const valor = moeda(valorMovimento(item));
    const tipo = tipoMovimento(item);
    const status = statusMovimento(item);
    if (tipo.includes("INGRESSO") && status === "PENDENTE") return valor;
    if (!movimentoImpactaCaixa(item)) return valor;
    return tipo.includes("INGRESSO") ? `+ ${valor}` : `− ${valor}`;
  }

  function cardMovimentacaoVendedor(item = {}, caixa = caixaAberto()) {
    const status = statusMovimento(item);
    const tipoClasse = classeTipoMovimento(item);
    const resposta = texto(item.respostaFinanceiro || item.respostaAnalise || item.motivoRecusa || item.observacaoAnalise || item.parecer || "");
    const podeCancelar = vendedorPodeCancelarMovimento(item, caixa);
    const id = idMovimento(item);
    const valorLabel = tipoMovimento(item).includes("INGRESSO") && status === "PENDENTE" ? "Valor solicitado" : "Valor movimentado";
    return `<article class="vendedor-mov-card ${tipoClasse}" data-movimento-id="${esc(id)}">
      <div class="vendedor-mov-card-main"><span>Lançamento</span><strong>${esc(rotuloTipoMovimento(item))}</strong><small>${esc(rotuloImpactoMovimento(item))}</small></div>
      <div><span>Categoria</span><strong>${esc(categoriaMovimento(item))}</strong></div>
      <div><span>${esc(valorLabel)}</span><strong class="vendedor-mov-valor valor-${tipoClasse}">${esc(valorExibidoMovimento(item))}</strong></div>
      <div><span>Status</span><strong class="vendedor-mov-status status-${esc(status.toLowerCase())}">${esc(status.replaceAll("_", " "))}</strong></div>
      <div><span>Data e hora</span><strong>${esc(dataHoraMovimento(item))}</strong></div>
      <div><span>Responsável</span><strong>${esc(item.criadoPorNome || item.solicitanteNome || item.vendedorNome || "Vendedor")}</strong></div>
      ${texto(item.observacao || item.motivo || item.descricao) ? `<p><b>Observação:</b> ${esc(item.observacao || item.motivo || item.descricao)}</p>` : ""}
      ${resposta ? `<p class="vendedor-mov-resposta"><b>Resposta do financeiro:</b> ${esc(resposta)}</p>` : ""}
      ${podeCancelar ? `<div class="vendedor-mov-card-actions"><button class="danger-btn" type="button" onclick="excluirMovimentacaoVendedor('${esc(item.fonte)}','${esc(id)}')"><span class="material-symbols-rounded">delete</span>Excluir</button></div>` : ""}
    </article>`;
  }

  function renderMovimentacoesVendedor() {
    const tela = document.getElementById("movimentacoes");
    if (!tela || perfil(usuarioAtual || State.getUsuario?.()) !== "vendedor") return;
    const caixa = caixaAberto();
    const movimentos = caixa ? movimentosDoCaixaVendedor(caixa) : [];
    const totais = totaisMovimentacoes(movimentos);
    tela.innerHTML = `
      <div class="section-card vendedor-movimentacoes-shell integro-shared-surface">
        <div class="section-header vendedor-mov-head integro-shared-header">
          <div><h2>Movimentações</h2></div>
          <button class="primary-btn" type="button" onclick="abrirGavetaMovimentacaoVendedor()" ${caixa && caixaEstaAberto(caixa) ? "" : "disabled"}><span class="material-symbols-rounded">add</span>Novo lançamento</button>
        </div>
        <div class="vendedor-mov-kpis">
          <div class="kpi-caixa"><span class="vendedor-mov-kpi-icon" aria-hidden="true">R$</span><div><small>Saldo atual do caixa</small><strong>${caixa ? moeda(saldoAtualCaixa(caixa)) : "Sem caixa"}</strong></div></div>
          <div class="kpi-ingresso"><span class="vendedor-mov-kpi-icon" aria-hidden="true">+</span><div><small>Ingressos aprovados</small><strong>${moeda(totais.ingressos)}</strong></div></div>
          <div class="kpi-gasto"><span class="vendedor-mov-kpi-icon" aria-hidden="true">−</span><div><small>Gastos confirmados</small><strong>${moeda(totais.gastos)}</strong></div></div>
          <div class="kpi-retirada"><span class="vendedor-mov-kpi-icon" aria-hidden="true">↗</span><div><small>Retiradas confirmadas</small><strong>${moeda(totais.retiradas)}</strong></div></div>
        </div>
        ${caixa ? "" : '<p class="vendedor-mov-alerta">Abra um caixa para criar ou consultar as movimentações do dia.</p>'}
        <section class="vendedor-mov-lista"><div class="vendedor-mov-lista-head"><h3>Lançamentos do caixa aberto</h3><span>${movimentos.length} registro(s)</span></div>${movimentos.length ? movimentos.map(item => cardMovimentacaoVendedor(item, caixa)).join("") : '<div class="empty-state-operacao"><strong>Nenhuma movimentação encontrada</strong><p>Os lançamentos deste caixa aparecerão aqui.</p></div>'}</section>
      </div>
      <div id="gavetaMovimentacaoVendedor" class="vendedor-mov-drawer" aria-hidden="true" onclick="if(event.target===this)fecharGavetaMovimentacaoVendedor()">
        <aside class="vendedor-mov-drawer-card" role="dialog" aria-modal="true" aria-labelledby="tituloGavetaMovimentacaoVendedor">
          <header><div><small>Caixa aberto</small><h3 id="tituloGavetaMovimentacaoVendedor">Novo lançamento</h3></div><button type="button" onclick="fecharGavetaMovimentacaoVendedor()" aria-label="Fechar">×</button></header>
          <form class="vendedor-mov-form" onsubmit="event.preventDefault();registrarMovimentacaoVendedor()">
            <label>Tipo de movimentação<select id="movimentacaoTipoVendedor" required onchange="atualizarCategoriasMovimentacaoVendedor()"><option value="">Selecione o tipo</option><option value="GASTO">Gasto</option><option value="RETIRADA">Retirada de caixa</option><option value="INGRESSO">Solicitação de ingresso</option></select></label>
            <label>Categoria<select id="movimentacaoCategoriaVendedor" required disabled><option value="">Selecione primeiro o tipo</option></select></label>
            <label>Valor<input id="movimentacaoValorVendedor" inputmode="decimal" autocomplete="off" placeholder="0,00" required></label>
            <label><span>Observação <small class="vendedor-mov-opcional">(opcional)</small></span><textarea id="movimentacaoMotivoVendedor" placeholder="Adicione uma observação, se necessário"></textarea></label>
            <p id="movimentacaoAjudaVendedor" class="vendedor-mov-ajuda">Escolha o tipo para carregar as categorias configuradas pela empresa.</p>
            <div class="vendedor-mov-drawer-actions"><button class="ghost-btn" type="button" onclick="fecharGavetaMovimentacaoVendedor()">Cancelar</button><button id="movimentacaoSalvarVendedorBtn" class="primary-btn" type="submit"><span class="material-symbols-rounded">save</span>Salvar</button></div>
          </form>
        </aside>
      </div>`;
  }

  async function abrirGavetaMovimentacaoVendedor() {
    const caixa = await garantirCaixaAberto();
    if (!caixa || !caixaEstaAberto(caixa)) return UIHelpers?.alerta?.("Abra um caixa para criar um lançamento.");
    const drawer = document.getElementById("gavetaMovimentacaoVendedor");
    if (!drawer) return;
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("vendedor-mov-drawer-open");
    await carregarCategoriasMovimentacaoVendedor();
    atualizarCategoriasMovimentacaoVendedor();
    setTimeout(() => document.getElementById("movimentacaoTipoVendedor")?.focus(), 30);
  }

  function fecharGavetaMovimentacaoVendedor() {
    const drawer = document.getElementById("gavetaMovimentacaoVendedor");
    if (drawer) {
      drawer.classList.remove("open");
      drawer.setAttribute("aria-hidden", "true");
    }
    document.body.classList.remove("vendedor-mov-drawer-open");
  }

  function atualizarCategoriasMovimentacaoVendedor() {
    const tipo = texto(document.getElementById("movimentacaoTipoVendedor")?.value).toUpperCase();
    const campo = document.getElementById("movimentacaoCategoriaVendedor");
    const ajuda = document.getElementById("movimentacaoAjudaVendedor");
    if (!campo) return;
    if (!tipo) {
      campo.disabled = true;
      campo.innerHTML = '<option value="">Selecione primeiro o tipo</option>';
      if (ajuda) ajuda.textContent = "Escolha o tipo para carregar as categorias configuradas pela empresa.";
      return;
    }
    const categorias = categoriasMovimentacaoPorTipo(tipo);
    campo.disabled = categorias.length === 0;
    campo.innerHTML = categorias.length
      ? `<option value="">Selecione a categoria</option>${categorias.map(categoria => `<option value="${esc(categoria.id)}">${esc(nomeCategoriaMovimentacao(categoria))}</option>`).join("")}`
      : '<option value="">Nenhuma categoria configurada para este tipo</option>';
    if (ajuda) ajuda.textContent = !categorias.length
      ? "A empresa precisa configurar ao menos uma categoria ativa para este tipo."
      : tipo === "INGRESSO"
        ? "O ingresso será enviado ao financeiro e só impactará o caixa após aprovação."
        : "O lançamento será confirmado e impactará o saldo do caixa imediatamente.";
  }

  async function registrarMovimentacaoVendedor() {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const caixa = await garantirCaixaAberto();
    if (!caixa || !caixaEstaAberto(caixa)) return UIHelpers?.alerta?.("Nenhum caixa aberto foi localizado para este vendedor.");
    const tipo = texto(document.getElementById("movimentacaoTipoVendedor")?.value).toUpperCase();
    const categoriaId = texto(document.getElementById("movimentacaoCategoriaVendedor")?.value);
    const categoria = categoriasMovimentacaoVendedor.find(item => texto(item.id) === categoriaId);
    const categoriaNome = categoria ? nomeCategoriaMovimentacao(categoria) : "";
    const valorCentavos = valorCentavosMovimentacao(document.getElementById("movimentacaoValorVendedor")?.value);
    const motivo = texto(document.getElementById("movimentacaoMotivoVendedor")?.value);
    const tenantId = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId || caixa.clientePlataformaId);
    if (!tenantId) return UIHelpers?.alerta?.("Empresa/tenant não identificado para registrar movimentação.");
    if (!caixa.id) return UIHelpers?.alerta?.("Caixa aberto sem identificação válida.");
    if (!["INGRESSO", "GASTO", "RETIRADA"].includes(tipo)) return UIHelpers?.alerta?.("Selecione o tipo de movimentação.");
    if (!categoriaId || !categoriaNome) return UIHelpers?.alerta?.("Selecione uma categoria configurada pela empresa.");
    if (valorCentavos <= 0) return UIHelpers?.alerta?.("Informe um valor maior que zero.");
    const botao = document.getElementById("movimentacaoSalvarVendedorBtn");
    if (botao?.disabled) return;
    if (botao) botao.disabled = true;
    let movimentoCriadoLocal = null;
    let fonteMovimentoCriado = "";
    try {
      const db = window.db || window.firebase?.firestore?.();
      if (!db) throw new Error("Firebase indisponível.");
      const authUid = texto(window.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
      const vendedorId = texto(caixa.vendedorId || usuario.vendedorId || usuario.id || usuario.usuarioId || authUid);
      const vendedorAuthUid = texto(caixa.vendedorAuthUid || caixa.vendedorUid || authUid);
      const criadoPorId = texto(authUid || usuario.id || usuario.usuarioId);
      const criadoPorNome = texto(usuario.nome || usuario.nomeCompleto || usuario.email || "Vendedor");
      const base = {
        clientePlataformaId: tenantId,
        tenantId,
        empresaId: tenantId,
        caixaId: texto(caixa.id),
        vendedorId,
        vendedorAuthUid,
        equipeId: texto(caixa.equipeId || caixa.equipeUid || caixa.unidadeId || usuario.equipeId || usuario.equipesIds?.[0] || usuario.equipeIds?.[0] || ""),
        equipeNome: texto(caixa.equipeNome || caixa.nomeEquipe || caixa.unidadeNome || usuario.equipeNome || usuario.nomeEquipe || ""),
        vendedorNome: criadoPorNome,
        categoriaId,
        categoriaNome,
        categoriaTipo: tipoCategoriaMovimentacao(categoria) || tipo,
        valorCentavos,
        valor: valorCentavos / 100,
        motivo,
        observacao: motivo,
        dataOperacional: dataCaixa(),
        criadoPorId,
        criadoPorNome,
        origem: "painel_vendedor_movimentacoes"
      };

      if (tipo === "INGRESSO") {
        const solicitacaoRef = db.collection("solicitacoes").doc();
        const agoraLocal = new Date().toISOString();
        const solicitacaoLocal = {
          ...base,
          id: solicitacaoRef.id,
          solicitacaoId: solicitacaoRef.id,
          tipo: "INGRESSO",
          tipoSolicitacao: "INGRESSO",
          status: "PENDENTE",
          statusSolicitacao: "PENDENTE",
          solicitanteId: criadoPorId,
          solicitanteNome: criadoPorNome,
          destino: "FINANCEIRO",
          publicoDestino: "FINANCEIRO",
          criadoEmTexto: agoraLocal
        };
        await solicitacaoRef.set({
          ...solicitacaoLocal,
          criadoEm: window.firebase.firestore.FieldValue.serverTimestamp(),
          atualizadoEm: window.firebase.firestore.FieldValue.serverTimestamp()
        });
        movimentoCriadoLocal = inserirMovimentoCacheLocal(solicitacaoLocal, "solicitacao");
        fonteMovimentoCriado = "solicitacao";
        UIHelpers?.alerta?.("Solicitação de ingresso enviada ao financeiro. O saldo será atualizado após a aprovação.");
      } else {
        if (!window.IntegroFinanceiroOperacional?.criarLancamentoFinanceiroTransacional) throw new Error("Serviço financeiro indisponível.");
        const origemId = `mov_${tipo.toLowerCase()}_${texto(caixa.id)}_${Date.now()}`;
        const resultado = await window.IntegroFinanceiroOperacional.criarLancamentoFinanceiroTransacional({
          ...base,
          usuario,
          tipoLancamento: tipo,
          origemId,
          operacaoId: origemId,
          descricao: tipo === "GASTO" ? "Gasto lançado pelo vendedor" : "Retirada lançada pelo vendedor",
          metadados: { categoriaId, categoriaNome, categoriaTipo: base.categoriaTipo, origemTela: "movimentacoes_vendedor" }
        });
        if(resultado?.pendente===true){
          fecharGavetaMovimentacaoVendedor();
          UIHelpers?.alerta?.("Gasto encaminhado para aprovação. Nenhum valor foi descontado do caixa.");
          return;
        }
        const lancamentoLocal = inserirMovimentoCacheLocal({
          id: resultado?.lancamentoId,
          ...(resultado?.lancamento || {}),
          lancamentoId: resultado?.lancamentoId,
          clientePlataformaId: tenantId,
          tenantId,
          empresaId: tenantId,
          tipoLancamento: tipo,
          statusLancamento: resultado?.lancamento?.statusLancamento || "CONFIRMADO",
          categoriaId,
          categoriaNome,
          valorCentavos,
          caixaId: texto(caixa.id),
          vendedorId,
          vendedorAuthUid,
          vendedorNome: criadoPorNome,
          equipeId: base.equipeId,
          equipeNome: base.equipeNome,
          criadoPorId,
          criadoPorNome,
          dataOperacional: dataCaixa(),
          criadoEmTexto: new Date().toISOString(),
          metadados: { categoriaId, categoriaNome, categoriaTipo: base.categoriaTipo, origemTela: "movimentacoes_vendedor", ...(resultado?.lancamento?.metadados || {}) }
        }, "ledger");
        movimentoCriadoLocal = lancamentoLocal;
        fonteMovimentoCriado = "ledger";
        if (resultado?.modo === "CRIACAO" && movimentoImpactaCaixa(lancamentoLocal)) atualizarCaixaLocalAposMovimento(caixa, tipo, valorCentavos);
        UIHelpers?.alerta?.(tipo === "GASTO" ? "Gasto lançado e descontado do caixa atual." : "Retirada lançada e descontada do caixa atual.");
      }

      fecharGavetaMovimentacaoVendedor();
      renderMovimentacoesVendedor();
      await sincronizarMovimentacoesVendedor(caixa.id);

      // A gravação já foi confirmada pela transação. Caso uma consulta de listagem
      // volte vazia por regra/índice transitório, preserva o item recém-criado em
      // vez de removê-lo da tela segundos depois.
      if (movimentoCriadoLocal && fonteMovimentoCriado) {
        const cacheAtual = fonteMovimentoCriado === "solicitacao"
          ? (window.solicitacoesCache || State.getSolicitacoes?.() || [])
          : (window.lancamentosFinanceirosCache || []);
        const idCriado = idMovimento(movimentoCriadoLocal);
        const confirmadoNoCache = cacheAtual.some(item => idMovimento(item) === idCriado);
        if (!confirmadoNoCache) inserirMovimentoCacheLocal(movimentoCriadoLocal, fonteMovimentoCriado);
      }
      renderMovimentacoesVendedor();
    } catch (erro) {
      console.error(erro);
      const codigo = texto(erro?.code).toLowerCase();
      const mensagem = texto(erro?.message);
      const permissaoNegada = codigo.includes("permission-denied") || mensagem.toLowerCase().includes("missing or insufficient permissions");
      UIHelpers?.alerta?.(permissaoNegada
        ? "Permissão do Firebase negada. Publique as regras atualizadas do Firestore e tente novamente."
        : (mensagem || "Não foi possível registrar a movimentação."));
    } finally {
      if (botao) botao.disabled = false;
    }
  }

  async function excluirMovimentacaoVendedor(fonte, id) {
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const caixa = await garantirCaixaAberto();
    if (!caixa || !caixaEstaAberto(caixa)) return UIHelpers?.alerta?.("A exclusão só é permitida no caixa atualmente aberto.");
    const movimento = movimentosDoCaixaVendedor(caixa).find(item => item.fonte === fonte && idMovimento(item) === texto(id));
    if (!movimento || !vendedorPodeCancelarMovimento(movimento, caixa)) return UIHelpers?.alerta?.("Este lançamento não pode mais ser excluído pelo vendedor.");
    if (!window.confirm?.("Excluir este lançamento do caixa aberto? O cancelamento ficará registrado na auditoria.")) return;
    const motivo = texto(window.prompt?.("Informe o motivo da exclusão:", "Lançamento informado incorretamente") || "");
    if (!motivo) return UIHelpers?.alerta?.("Informe o motivo da exclusão.");
    try {
      const servico = window.IntegroFinanceiroOperacional;
      const tenantId = texto(State.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
      if (fonte === "solicitacao") {
        if (!servico?.cancelarSolicitacaoFinanceiraPendenteTransacional) throw new Error("Serviço de cancelamento indisponível.");
        await servico.cancelarSolicitacaoFinanceiraPendenteTransacional({ solicitacaoId: id, caixaId: caixa.id, clientePlataformaId: tenantId, usuario, motivo });
      } else {
        if (!servico?.cancelarLancamentoFinanceiroCaixaAbertoTransacional) throw new Error("Serviço de cancelamento indisponível.");
        await servico.cancelarLancamentoFinanceiroCaixaAbertoTransacional({ lancamentoId: id, caixaId: caixa.id, clientePlataformaId: tenantId, usuario, motivo });
      }
      const statusCancelado = fonte === "solicitacao" ? "CANCELADA" : "CANCELADO";
      atualizarMovimentoPersistido(caixa.id, id, {
        status: statusCancelado,
        statusSolicitacao: fonte === "solicitacao" ? statusCancelado : undefined,
        statusLancamento: fonte === "ledger" ? statusCancelado : undefined,
        motivoCancelamento: motivo,
        canceladoEmTexto: new Date().toISOString()
      });
      await sincronizarMovimentacoesVendedor(caixa.id);
      renderMovimentacoesVendedor();
      UIHelpers?.alerta?.("Lançamento excluído do caixa aberto e mantido na auditoria.");
    } catch (erro) {
      console.error(erro);
      UIHelpers?.alerta?.(erro?.message || "Não foi possível excluir o lançamento.");
    }
  }
  async function confirmarPagamento(vendaId) {
    const registro = item(vendaId);
    if (!registro) return UIHelpers?.alerta?.("Cobrança não encontrada.");
    const parcela = registro.parcelas.find(p => !["PAGA", "PAGO", "QUITADA", "QUITADO"].includes(texto(p.status || p.statusParcela).toUpperCase()));
    const caixa = await garantirCaixaAberto();
    if (!caixa) return UIHelpers?.alerta?.("Nenhum caixa aberto foi localizado para este vendedor. Atualize a página ou confirme o vínculo do caixa.");
    if (!parcela) return UIHelpers?.alerta?.("Não existe parcela pendente para esta venda.");
    const campo = document.getElementById("vendedorPagamentoValor");
    const valor = numero(String(campo?.value || "0").replace(".", "").replace(",", "."));
    if (valor <= 0) return UIHelpers?.alerta?.("Informe um valor válido.");
    const botao = document.getElementById("vendedorPagamentoConfirmar");
    const operacaoId = pagamentoIdDeterministico(registro, parcela, caixa, valor);
    const aliases = ["cobranca:" + texto(registro.vendaId), "venda:" + texto(registro.vendaId)];
    try {
      const resultadoPagamento=await executarOperacaoAssincrona({
        id: operacaoId,
        tipo: "PAGAMENTO",
        aliases,
        botao,
        textoProcessando: "Sincronizando pagamento",
        executar: () => window.IntegroPagamento.registrarPagamentoTransacional({ usuario: usuarioAtual || State.getUsuario?.(), clientePlataformaId: State.getTenantId?.(), caixaId: caixa.id, vendaId: registro.vendaId, parcelaId: parcela.id, clienteId: registro.clienteId, clienteNome: registro.clienteNome, valor, operacaoId }),
        renderizar: () => window.renderCobrancas?.(),
        rollback: () => window.renderCobrancas?.()
      });
      fecharModal();
      if(resultadoPagamento?.pendente===true){UIHelpers?.alerta?.("Quitação encaminhada para aprovação. Nenhum valor foi baixado.");return;}
      agendarRefreshOperacaoVendedor({ render: "cobrancas" });
      UIHelpers?.alerta?.("Pagamento registrado com sucesso.");
    } catch (erro) {
      console.error(erro);
      UIHelpers?.alerta?.(erro?.message || "Não foi possível registrar o pagamento.");
    }
  }

  function abrirPagamento(vendaId) {
    const registro = item(vendaId);
    if (!registro) return UIHelpers?.alerta?.("Cobrança não encontrada.");
    const nomeCompleto = texto(registro.clienteNome);
    const nomeExibido = texto(registro.clienteApelido) || nomeCompleto || "Cliente";
    const nomeAdicional = nomeCompleto && nomeExibido.toLocaleLowerCase("pt-BR") !== nomeCompleto.toLocaleLowerCase("pt-BR")
      ? `<small>${esc(nomeCompleto)}</small>` : "";
    modalBase("Registrar pagamento", `<div class="vendedor-baixa-form vendedor-pagamento-form">
      <div class="vendedor-baixa-identidade"><div><strong>${esc(nomeExibido)}</strong>${nomeAdicional}</div><div class="vendedor-baixa-saldo"><small>Saldo devedor</small><strong>${moeda(registro.saldoDevedor)}</strong></div></div>
      <label for="vendedorPagamentoValor" class="vendedor-baixa-label">Valor recolhido</label>
      <div class="vendedor-baixa-valor"><span aria-hidden="true">R$</span><input id="vendedorPagamentoValor" inputmode="decimal" autocomplete="off" aria-describedby="integroPagamentoFlexivelAjuda" value="${numero(registro.valorParcela).toFixed(2).replace(".", ",")}"></div>
      <div id="vendedorPagamentoOpcoes" class="vendedor-baixa-opcoes" hidden>
        <label id="vendedorPagamentoQuantidadeCampo" class="vendedor-baixa-label" hidden>Parcelas a recolher<select id="vendedorPagamentoQuantidade"><option value="">Valor livre</option></select></label>
        <label id="vendedorPagamentoQuitacaoCampo" class="vendedor-baixa-quitacao" hidden><input id="vendedorPagamentoQuitacao" type="checkbox" role="switch"><span>Quitar saldo integral</span></label>
      </div>
      <small id="integroPagamentoFlexivelAjuda" class="vendedor-baixa-nota">Abate as parcelas mais antigas primeiro, até o limite do saldo devedor.</small>
    </div>`, `<button class="ghost-btn" type="button" onclick="fecharModalVendedorOperacao()">Cancelar</button><button id="vendedorPagamentoConfirmar" class="primary-btn" type="button" onclick="confirmarPagamentoVendedorUnificado('${registro.vendaId}')">Confirmar pagamento</button>`);
    document.getElementById("vendedorOperacaoModal")?.querySelector(".vendedor-operacao-modal-head button")?.setAttribute("aria-label", "Fechar");
  }

  function pagamentoIdDeterministico(registro = {}, parcela = {}, caixa = {}, valor = 0) {
    const bruto = [State.getTenantId?.(), caixa.id || caixa.caixaId, registro.vendaId, parcela.id || parcela.parcelaId, numero(valor).toFixed(2), dataCaixa()].map(texto).join("_");
    return `pagamento_${bruto.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')}`;
  }

  function naoPagamentoIdDeterministico(registro = {}, caixa = {}) {
    const bruto = [State.getTenantId?.(), caixa.id || caixa.caixaId, registro.vendaId, dataCaixa()].map(texto).join("_");
    return `nao_pagamento_${bruto.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')}`;
  }

  async function abrirNaoPagamento(vendaId) {
    const registro = item(vendaId);
    const caixa = await garantirCaixaAberto();
    if (!registro || !caixa) return UIHelpers?.alerta?.("Cobrança ou caixa aberto não encontrado.");
    modalBase("Não pagamento", `<div class="vendedor-nova-venda-form vendedor-nao-pagamento-form"><div class="vendedor-nova-venda-cliente"><strong>${esc(registro.clienteApelido || registro.clienteNome)}</strong><small>Saldo devedor: ${moeda(registro.saldoDevedor)}</small></div><label>Motivo<select id="vendedorNaoPagamentoMotivo"><option value="Cliente não realizou o pagamento">Cliente não realizou o pagamento</option><option value="Cliente ausente">Cliente ausente</option><option value="Reagendado com o cliente">Reagendado com o cliente</option><option value="Cliente recusou pagamento">Cliente recusou pagamento</option><option value="Outro motivo">Outro motivo</option></select></label><label>Observação<textarea id="vendedorNaoPagamentoObservacao" rows="3" placeholder="Informe detalhes da visita ou próxima ação"></textarea></label></div>`, `<button class="ghost-btn" type="button" onclick="fecharModalVendedorOperacao()">Cancelar</button><button id="vendedorNaoPagamentoConfirmar" class="primary-btn" type="button" onclick="confirmarNaoPagamentoVendedorUnificado('${texto(registro.vendaId)}')">Registrar não pagamento</button>`);
  }

  async function registrarNaoPagamento(vendaId) {
    const registro = item(vendaId);
    const caixa = await garantirCaixaAberto();
    if (!registro || !caixa) return UIHelpers?.alerta?.("Cobrança ou caixa aberto não encontrado.");
    const motivo = texto(document.getElementById("vendedorNaoPagamentoMotivo")?.value || "Cliente não realizou o pagamento");
    const observacao = texto(document.getElementById("vendedorNaoPagamentoObservacao")?.value || "");
    if (!motivo) return UIHelpers?.alerta?.("Informe o motivo do não pagamento.");
    const botao = document.getElementById("vendedorNaoPagamentoConfirmar");
    const usuario = usuarioAtual || State.getUsuario?.() || {};
    const historicoId = naoPagamentoIdDeterministico(registro, caixa);
    const aliases = ["cobranca:" + texto(registro.vendaId), "venda:" + texto(registro.vendaId)];
    try {
      await executarOperacaoAssincrona({
        id: historicoId,
        tipo: "NAO_PAGAMENTO",
        aliases,
        botao,
        textoProcessando: "Sincronizando baixa",
        executar: () => window.IntegroCobranca.registrarNaoPagamentoTransacional({ usuario, clientePlataformaId: State.getTenantId?.(), caixaId: caixa.id || caixa.caixaId || "", vendaId: registro.vendaId, clienteId: registro.clienteId, clienteNome: registro.clienteNome, operacaoId: historicoId, motivo, observacao, dataOperacional: dataCaixa(), origem: "painel_unificado_vendedor" }),
        renderizar: () => window.renderCobrancas?.(),
        rollback: () => window.renderCobrancas?.()
      });
      fecharModal();
      agendarRefreshOperacaoVendedor({ render: "cobrancas", atualizarHistorico: true });
      UIHelpers?.alerta?.("Não pagamento registrado.");
    } catch (erro) {
      console.error(erro);
      UIHelpers?.alerta?.(erro?.message || "Não foi possível registrar o não pagamento.");
    }
  }

  function toggleFiltros(id) { const painel = document.getElementById(id); if (painel) painel.hidden = !painel.hidden; }
  function limparCobrancas() {
    const busca = document.getElementById("buscaCobrancaInput");
    if (busca) busca.value = "";
    ["filtroCobrancaPendente", "filtroCobrancaPago", "filtroCobrancaNaoPago", "filtroCobrancaAtrasado", "filtroCobrancaEmDia", "filtroCobrancaAdiantado"].forEach(id => { const el = document.getElementById(id); if (el) el.checked = false; });
    const ordem = document.getElementById("ordenarCobrancas");
    if (ordem) ordem.value = "nome_az";
    window.renderCobrancas?.();
  }

  function limparVendas() {
    const busca = document.getElementById("buscaVendaVendedorInput");
    if (busca) busca.value = "";
    const consultaVisivel = document.querySelector("#abaVendasDia .ig-querybar input[data-ig-query-input]");
    if (consultaVisivel) consultaVisivel.value = "";
    const escopo = document.getElementById("filtroVendaEscopo");
    if (escopo) escopo.value = "caixa";
    ["filtroVendaAtiva", "filtroVendaQuitada", "filtroVendaCancelada", "filtroVendaNova", "filtroVendaRenovacao"].forEach(id => { const el = document.getElementById(id); if (el) el.checked = false; });
    renderVendasDia();
  }

  async function caixaParaNovaVenda() {
    if(window.IntegroV27Session?.emRevisao?.())return null;
    const caixaSessao = texto(window.IntegroV27Session?.caixaId?.());
    const sessao = texto(window.IntegroV27Session?.sessionId?.());
    const caixa = caixaAberto();
    // O backend valida vínculo, perfil, status e saldo no mesmo commit.
    // Evite GET redundante quando a sessão atual já indica exatamente o caixa:
    // nunca use um saldo local para autorizar uma venda.
    if (sessao && caixaSessao && texto(window.firebase?.auth?.()?.currentUser?.uid) &&
        caixa && texto(caixa.id) === caixaSessao &&
        typeof window.firebase?.functions === "function" && !window.__INTEGRO_FORCE_LOCAL_FINANCIAL_OPERATIONS)
      return caixa;
    return garantirCaixaAberto();
  }

  async function abrirListaNovaVenda() {
    const caixa = await caixaParaNovaVenda();
    if (!caixa) return UIHelpers?.alerta?.("Nenhum caixa aberto foi localizado para este vendedor. Atualize a página ou confirme o vínculo do caixa.");
    const clientes = (State.getClientes?.() || []).filter(c => pertenceAoVendedor(c) && c.excluido !== true && clientePodeIniciarNovaVenda(c));
    const inicio = `<section class="integro-venda-inicio"><div class="integro-venda-etapa"><span>01</span><div><strong>Identificar cliente</strong><small>Consulta segura de CPF ou CNPJ no Firebase</small></div></div><div class="integro-venda-consulta"><label for="consultaDocumentoNovaVenda">CPF / CNPJ</label><div><input id="consultaDocumentoNovaVenda" inputmode="numeric" autocomplete="off" placeholder="Digite o CPF ou CNPJ" value="${esc(documentoNovaVendaConsulta)}" oninput="invalidarConsultaNovaVendaVendedor()" onkeydown="if(event.key==='Enter')consultarDocumentoNovaVendaVendedor()"><button id="btnConsultarDocumentoNovaVenda" class="primary-btn" type="button" onclick="consultarDocumentoNovaVendaVendedor()">Consultar</button></div></div><p id="statusDocumentoNovaVenda" class="integro-doc-status" role="status" aria-live="polite">Consulte um documento para iniciar uma ficha nova ou localizar um cliente existente.</p></section>`;
    const lista = clientes.length ? `<div class="integro-venda-clientes-titulo">Clientes da minha carteira</div><div class="vendedor-clientes-venda">${clientes.map(c => { const ativo = saldoCliente(c) > 1; const autorizado = autorizacaoVendaComSaldoCliente(c); return `<button type="button" onclick="selecionarClienteNovaVendaVendedor('${texto(c.id || c.clienteId)}')"><strong>${esc(c.apelido || c.nome || c.nomeCompleto || "Cliente")}</strong><small>${esc(c.nomeCompleto || c.nome || "")}${ativo ? autorizado ? " · Autorização disponível" : " · Saldo ativo — sujeito à análise" : ""}</small><span>Selecionar</span></button>`; }).join("")}</div>` : '<div class="empty-state-operacao"><strong>Sem clientes elegíveis</strong><p>Consulte um CPF/CNPJ acima para cadastrar um cliente e continuar com a venda.</p></div>';
    modalBase("Nova venda", inicio + lista);
  }


  function abrirCadastroNovoClienteDaVenda() {
    const documento = documentoFiscalVendedor(documentoNovaVendaConsulta);
    if (!documento) return UIHelpers?.alerta?.("Consulte primeiro um CPF/CNPJ válido.");
    origemCadastroNovaVenda = true;
    fecharModal();
    window.trocarTela?.("clientes", document.querySelector('#sidebar [data-modulo="clientes"]'));
    abrirFormularioCliente("");
    const campo = document.getElementById("clienteVendedorDocumento");
    if (campo) {
      campo.value = documento;
      consultarDocumentoCliente();
    }
  }

  function invalidarConsultaNovaVenda() {
    const status = document.getElementById("statusDocumentoNovaVenda");
    if (status) status.textContent = "Documento alterado. Consulte novamente para continuar.";
    documentoNovaVendaConsulta = texto(document.getElementById("consultaDocumentoNovaVenda")?.value).replace(/\D/g, "");
  }

  async function consultarDocumentoNovaVenda() {
    const input = document.getElementById("consultaDocumentoNovaVenda");
    const status = document.getElementById("statusDocumentoNovaVenda");
    const btn = document.getElementById("btnConsultarDocumentoNovaVenda");
    const documento = documentoFiscalVendedor(input?.value);
    documentoNovaVendaConsulta = texto(input?.value).replace(/\D/g, "");
    if (!documento) {
      if (status) status.textContent = "Informe CPF com 11 dígitos ou CNPJ com 14 dígitos.";
      return;
    }
    if (btn) btn.disabled = true;
    const tenantConsulta = texto(State.getTenantId?.());
    const uidConsulta=texto(window.firebase?.auth?.()?.currentUser?.uid || State.getUsuario?.()?.authUid);
    const sessaoConsulta=texto(window.IntegroV27Session?.sessionId?.());
    const mesmaConsulta=()=>tenantConsulta===texto(State.getTenantId?.())&&
      uidConsulta===texto(window.firebase?.auth?.()?.currentUser?.uid || State.getUsuario?.()?.authUid)&&
      sessaoConsulta===texto(window.IntegroV27Session?.sessionId?.())&&texto(input?.value).replace(/\D/g,"")===documento&&input?.isConnected!==false;
    if (status) status.textContent = "Verificando documento no Firebase...";
    try {
      const resposta = (await callableClientes("consultarDocumentoClienteV27")({documento})).data || {};
      if (!mesmaConsulta()) return;
      if(resposta.ok!==true||resposta.documentoNormalizado!==documento)throw new Error("Consulta não confirmada pelo servidor.");
      recuperarTentativaCadastro(tenantConsulta,documento,resposta);
      if (!status) return;
      status.textContent = "";
      if (resposta.existe && resposta.proprio && resposta.clienteId) {
        status.textContent = "Cliente localizado na sua carteira. Abrindo simulação...";
        const bd=window.db||window.firebase?.firestore?.();
        const ficha=await prazoLeituraCadastro(bd.collection("clientes_operacionais").doc(resposta.clienteId).get({source:"server"}));
        if(!mesmaConsulta())return;
        const dados=ficha.exists?ficha.data():null;
        if(!dados||texto(dados.clientePlataformaId)!==tenantConsulta||texto(dados.vendedorAuthUid)!==uidConsulta||dados.excluido===true){
          status.textContent="Cliente localizado, mas a ficha ainda não está acessível. Consulte novamente.";
          return;
        }
        const novos=[...(State.getClientes?.()||[]).filter(c=>texto(c.id)!==texto(resposta.clienteId)),
          {...dados,id:resposta.clienteId,clienteOperacionalId:resposta.clienteId}];
        State.setClientes?.(novos);window.clientesCache=novos;
        selecionarClienteNovaVenda(resposta.clienteId);
      } else {
        status.textContent = !resposta.existe ? "Documento livre nesta empresa. Prossiga com o cadastro."
          : resposta.bloqueadoPosConversao ? "Cliente já convertido nesta empresa. Utilize a ficha existente."
          : resposta.autorizado ? "Duplicidade autorizada. Você pode continuar com um novo cadastro."
          : "Documento já cadastrado nesta empresa. Nova ficha bloqueada até autorização.";
        const acoes = document.createElement("div"); acoes.className = "integro-doc-acoes";
        if (!resposta.existe || resposta.autorizado) {
          const continuar = document.createElement("button");
          continuar.type = "button"; continuar.className = "primary-btn";
          continuar.textContent = "Cadastrar cliente e continuar";
          continuar.addEventListener("click", abrirCadastroNovoClienteDaVenda);
          acoes.appendChild(continuar);
        } else if(!resposta.bloqueadoPosConversao) {
          const solicitar = document.createElement("button");
          solicitar.type = "button"; solicitar.className = "ghost-btn";
          solicitar.textContent = "Solicitar autorização";
          solicitar.addEventListener("click", () => solicitarDuplicidadeClienteVendedor(documento, status));
          acoes.appendChild(solicitar);
        }
        status.appendChild(acoes);
      }
    } catch (erro) {
      if (status) status.textContent = erro?.message || "Consulta indisponível. Não é permitido avançar sem validação.";
    } finally { if (btn) btn.disabled = false; }
  }

  function atualizarSimulacaoVenda() {
    const valor = numero(texto(document.getElementById("novaVendaValor")?.value).replace(/\./g, "").replace(",", "."));
    const juros = numero(texto(document.getElementById("novaVendaJuros")?.value).replace(",", "."));
    const parcelas = Number(document.getElementById("novaVendaParcelas")?.value);
    const valida = valor > 0 && Number.isFinite(juros) && juros >= 0 && juros <= 1000 &&
      Number.isInteger(parcelas) && parcelas > 0 && parcelas <= 90;
    const centavos = Math.round(valor * 100);
    const totalCentavos = valida ? Math.round(centavos * (1 + juros / 100)) : 0;
    const valores = {
      novaVendaSimulacaoPrincipal: valida ? moeda(centavos / 100) : "—",
      novaVendaSimulacaoJuros: valida ? moeda((totalCentavos - centavos) / 100) : "—",
      novaVendaSimulacaoTotal: valida ? moeda(totalCentavos / 100) : "—",
      novaVendaSimulacaoParcela: valida ? moeda(Math.round(totalCentavos / parcelas) / 100) : "—"
    };
    for (const [id, valorTexto] of Object.entries(valores)) {
      const el = document.getElementById(id); if (el && el.textContent !== valorTexto) el.textContent = valorTexto;
    }
  }

  function selecionarClienteNovaVenda(clienteId, opcoes={}) {
    clienteNovaVendaId = clienteId;
    const cliente = (State.getClientes?.() || []).find(c => texto(c.id || c.clienteId) === texto(clienteId));
    if (!cliente) return;
    const indicacaoId=indicacaoDoClienteVendedor(cliente);
    if(clienteEmFluxoLead(cliente)&&!opcoes.cadastroLeadConfirmado){
      if(indicacaoId)abrirLeadsRecebidosVendedor(indicacaoId).catch(e=>UIHelpers?.alerta?.(e.message));
      else consultarIndicacoesRecebidas().then(()=>{
        const lead=indicacaoDoClienteVendedor(cliente);
        if(lead)return abrirLeadsRecebidosVendedor(lead);
        UIHelpers?.alerta?.("Lead não localizado no direcionamento. Consulte o supervisor antes de vender.");
      }).catch(e=>UIHelpers?.alerta?.(e.message));
      return;
    }
    const saldoAtivo = saldoCliente(cliente) > 1;
    if (saldoAtivo && !clientePodeIniciarNovaVenda(cliente)) return UIHelpers?.alerta?.("Cliente com saldo devedor acima de R$ 1. A política da empresa exige quitação ou autorização antes de uma nova venda.");
    const avisoSaldo = saldoAtivo ? `<div class="vendedor-venda-alerta-saldo"><span class="material-symbols-rounded">policy</span><div><strong>Cliente possui saldo ativo</strong><small>${autorizacaoVendaComSaldoCliente(cliente) ? "Existe uma autorização temporária. Ela vale somente para o mesmo valor aprovado." : "Ao registrar, a venda será enviada para análise do Supervisor/Gerente antes de ser liberada."}</small></div></div>` : "";
    const tipo = clienteTemHistoricoVenda(cliente) ? "RENOVACAO" : "NOVA";
    // Padrão diário: dia seguinte à jornada operacional do caixa. A
    // validação oficial continua proibindo datas anteriores ao dia civil.
    const hojeCivil = hoje();
    const operacional = dataCaixa();
    const dataMinima = /^\d{4}-\d{2}-\d{2}$/.test(operacional) && operacional > hojeCivil ? operacional : hojeCivil;
    const diaSeguinte = /^\d{4}-\d{2}-\d{2}$/.test(operacional) ? new Date(operacional + "T12:00:00Z") : null;
    if (diaSeguinte && Number.isFinite(diaSeguinte.getTime())) diaSeguinte.setUTCDate(diaSeguinte.getUTCDate() + 1);
    const padrao = diaSeguinte && Number.isFinite(diaSeguinte.getTime()) ? diaSeguinte.toISOString().slice(0,10) : dataMinima;
    const primeiraData = padrao < dataMinima ? dataMinima : padrao;
    const config=window.configuracoesEmpresa||window.configEmpresa||{};
    const produtos=(config.clientePlataformaId===texto(State.getTenantId?.()) && Array.isArray(config.clientes?.produtos) ? config.clientes.produtos : []).filter(p=>p?.ativo!==false&&p?.id&&p?.nome);
    const opcoesProduto=produtos.map(p=>`<option value="${esc(p.id)}" ${cliente.produtoId===p.id?"selected":""}>${esc(p.nome)}</option>`).join("");
    modalBase(tipo === "RENOVACAO" ? "Renovação" : "Nova venda", `<div class="vendedor-nova-venda-form"><div class="integro-venda-etapa"><span>02</span><div><strong>Simulação da operação</strong><small>Confira as condições antes de confirmar no servidor</small></div></div><div class="vendedor-nova-venda-cliente"><strong>${esc(cliente.apelido || cliente.nome || cliente.nomeCompleto)}</strong><small>${esc(cliente.nomeCompleto || cliente.nome || "")}</small></div>${avisoSaldo}<label>Produto<select id="novaVendaProduto"><option value="">Não definido</option>${opcoesProduto}</select></label><label>Valor emprestado (R$)<input id="novaVendaValor" inputmode="decimal" placeholder="0,00" oninput="atualizarSimulacaoVendaVendedor()"></label><label>Juros (%)<input id="novaVendaJuros" inputmode="decimal" value="0" oninput="atualizarSimulacaoVendaVendedor()"></label><label>Quantidade de parcelas<input id="novaVendaParcelas" inputmode="numeric" value="1" oninput="atualizarSimulacaoVendaVendedor()"></label><label>Frequência<select id="novaVendaFrequencia"><option value="DIARIA">Diária</option><option value="SEMANAL">Semanal</option><option value="QUINZENAL">Quinzenal</option><option value="MENSAL">Mensal</option></select></label><label>Primeira cobrança<input id="novaVendaPrimeiraCobranca" type="date" min="${dataMinima}" value="${primeiraData}" required></label><div class="integro-venda-simulacao" aria-live="polite"><div><small>Principal</small><strong id="novaVendaSimulacaoPrincipal">—</strong></div><div><small>Juros previstos</small><strong id="novaVendaSimulacaoJuros">—</strong></div><div><small>Total da venda</small><strong id="novaVendaSimulacaoTotal">—</strong></div><div class="integro-venda-simulacao-destaque"><small>Parcela estimada</small><strong id="novaVendaSimulacaoParcela">—</strong></div></div><p class="integro-venda-nota">Simulação informativa. O Firebase valida caixa, cliente, limite e permissões antes de registrar a venda.</p></div>`, `<button class="ghost-btn" type="button" onclick="abrirListaNovaVendaVendedor()">Voltar</button><button id="confirmarNovaVendaVendedorBtn" class="primary-btn" type="button" onclick="confirmarNovaVendaVendedor()">Confirmar e registrar venda</button>`);
    atualizarSimulacaoVenda();
  }

  async function confirmarNovaVenda() {
    if (confirmacaoVendaEmAndamento) return;
    const cliente = (State.getClientes?.() || []).find(c => texto(c.id || c.clienteId) === texto(clienteNovaVendaId));
    if (!cliente) return UIHelpers?.alerta?.("Cliente não encontrado.");
    const valor = numero(texto(document.getElementById("novaVendaValor")?.value).replace(/\./g, "").replace(",", "."));
    const juros = numero(texto(document.getElementById("novaVendaJuros")?.value).replace(",", "."));
    const parcelas = Number(document.getElementById("novaVendaParcelas")?.value);
    const frequencia = texto(document.getElementById("novaVendaFrequencia")?.value);
    const produtoId=texto(document.getElementById("novaVendaProduto")?.value);
    const campoPrimeiraCobranca = document.getElementById("novaVendaPrimeiraCobranca");
    const primeiraCobranca = texto(campoPrimeiraCobranca?.value);
    const dataAtualSP = hoje();
    const dataOperacional = dataCaixa();
    const dataMinima = /^\d{4}-\d{2}-\d{2}$/.test(dataOperacional) && dataOperacional > dataAtualSP ? dataOperacional : dataAtualSP;
    if (campoPrimeiraCobranca) campoPrimeiraCobranca.min = dataMinima;
    if (!Number.isFinite(valor) || valor <= 0 || !Number.isSafeInteger(parcelas) || parcelas < 1 || parcelas > 90)
      return UIHelpers?.alerta?.("Informe um valor positivo e de 1 a 90 parcelas inteiras.");
    if (!Number.isFinite(juros) || juros < 0 || juros > 1000)
      return UIHelpers?.alerta?.("Informe uma taxa de juros válida entre 0% e 1000%.");
    if (!["DIARIA", "SEMANAL", "QUINZENAL", "MENSAL"].includes(frequencia))
      return UIHelpers?.alerta?.("Selecione uma frequência válida para a cobrança.");
    const dataCalendario = /^\d{4}-\d{2}-\d{2}$/.test(primeiraCobranca)
      ? new Date(primeiraCobranca + "T12:00:00Z") : null;
    if (!dataCalendario || !Number.isFinite(dataCalendario.getTime()) ||
        dataCalendario.toISOString().slice(0,10) !== primeiraCobranca)
      return UIHelpers?.alerta?.("Informe uma data válida para a primeira cobrança.");
    if (primeiraCobranca < dataMinima)
      return UIHelpers?.alerta?.("A primeira cobrança não pode ser retroativa. Selecione " + dataMinima.split("-").reverse().join("/") + " ou uma data posterior.");
    const principalCentavos = Math.round(valor * 100);
    if (principalCentavos < 1) return UIHelpers?.alerta?.("Valor inferior a um centavo.");
    const total = Math.round(principalCentavos * (1 + juros / 100)) / 100;
    const botao = document.getElementById("confirmarNovaVendaVendedorBtn");
    const contexto = {
      uid: texto(usuarioAtual?.authUid || State.getUsuario?.()?.authUid),
      tenant: texto(State.getTenantId?.()),
      escopo: escopoVendasDiaAtual(),
      sessao: texto(window.IntegroV27Session?.sessionId?.()),
      caixaSessao: texto(window.IntegroV27Session?.caixaId?.())
    };
    const mesmoContexto = () => contexto.uid === texto(State.getUsuario?.()?.authUid) &&
      contexto.tenant === texto(State.getTenantId?.()) && contexto.escopo === escopoVendasDiaAtual() &&
      contexto.sessao === texto(window.IntegroV27Session?.sessionId?.()) &&
      contexto.caixaSessao === texto(window.IntegroV27Session?.caixaId?.());
    let confirmada = false;
    confirmacaoVendaEmAndamento = true;
    const restaurarBotao = setBotaoProcessando(botao,"Confirmando venda");
    try {
      const caixa = await caixaParaNovaVenda();
      if (!mesmoContexto()) return;
      if (!caixa) return UIHelpers?.alerta?.("Caixa aberto não encontrado.");
      contexto.caixaId = texto(caixa.id);
      // O mesmo formulário mantém a mesma chave em retry de rede. Alterar qualquer
      // condição da venda cria nova operação, evitando duplicidade e colisão de payload.
      const assinatura = JSON.stringify({
        uid: texto(usuarioAtual?.authUid || State.getUsuario?.()?.authUid),
        tenant: texto(State.getTenantId?.()), caixaId: texto(caixa.id),
        clienteId: texto(cliente.clienteOperacionalId || cliente.id || cliente.clienteId),
        principalCentavos, juros, parcelas, frequencia, primeiraCobranca, produtoId
      });
      if (!vendaOperacaoPendente || vendaOperacaoPendente.assinatura !== assinatura) {
        const idSeguro = window.crypto?.randomUUID?.() || (Date.now() + "_" + Math.random().toString(36).slice(2,12));
        vendaOperacaoPendente = {assinatura, id:"venda_" + idSeguro,
          tipoVenda: clienteTemHistoricoVenda(cliente) ? "RENOVACAO" : "NOVA"};
      }
      const operacaoId = vendaOperacaoPendente.id;
      const tipoVenda = vendaOperacaoPendente.tipoVenda;
      const resultadoVenda = await executarOperacaoAssincrona({
        id: operacaoId,
        tipo: "VENDA",
        aliases: ["cliente:" + texto(cliente.clienteOperacionalId || cliente.id || cliente.clienteId)],
        // O botão já foi bloqueado antes de qualquer espera de rede.
        textoProcessando: "Registrando venda",
        executar: async () => {
          if (!mesmoContexto()) throw new Error("Sessão alterada. Venda não enviada.");
          const resposta = await window.IntegroVenda.registrarVendaTransacional({ usuario: usuarioAtual || State.getUsuario?.(), clientePlataformaId: State.getTenantId?.(), caixaId: caixa.id, clienteId: texto(cliente.clienteOperacionalId || cliente.id || cliente.clienteId), clienteOperacionalId: texto(cliente.clienteOperacionalId || cliente.id || cliente.clienteId), clienteLegadoId: texto(cliente.clienteLegadoId || (cliente.clienteOperacionalId ? cliente.id : '')), clienteNome: texto(cliente.nomeCompleto || cliente.nome || cliente.apelido), operacaoId, valorEmprestado: valor, valorTotalVenda: total, taxaJuros: juros, quantidadeParcelas: parcelas, frequencia, primeiraCobranca, tipoVenda, produtoId, origem: "painel_unificado_vendedor" });
          // Não declarar venda registrada com resposta vazia ou sem ID.
          // Se a confirmação se perder, a mesma operação e o mesmo tipo
          // serão reutilizados ao repetir precisamente o mesmo formulário.
          const pendente = resposta?.pendente === true || resposta?.modo === "ANALISE_SALDO_ATIVO";
          if (!resposta || resposta.ok === false || (!pendente && !texto(resposta.vendaId || resposta.id)))
            throw new Error("O servidor não confirmou o registro da venda. Confira a lista antes de tentar novamente com as mesmas condições.");
          return resposta;
        },
        renderizar: estado => { if (estado === "FAILED" && mesmoContexto()) renderVendasDia?.(); }
      });
      confirmada = true;
      if (!mesmoContexto()) return;
      // A resposta foi confirmada pelo servidor; o próximo formulário cria nova chave.
      vendaOperacaoPendente = null;
      fecharModal();
      if (resultadoVenda?.pendente === true || resultadoVenda?.modo === "ANALISE_SALDO_ATIVO") {
        UIHelpers?.alerta?.("Venda enviada para análise do Supervisor/Gerente. Você será avisado quando houver uma decisão.");
        return;
      }
      // Selecionar Vendas uma vez, antes da leitura assíncrona: se o vendedor
      // seguir para Cobranças, a confirmação não pode trocar a aba de volta.
      let vendaVisivel = aplicarVendaConfirmadaResposta(resultadoVenda,operacaoId,contexto);
      const itemOperacao = document.querySelector('#sidebar [data-modulo="operacao"], #sidebar [data-modulo="cobrancas"]');
      window.trocarTela?.("cobrancas", itemOperacao || null);
      abrirAba("vendas");
      // A lista exibe somente documentos confirmados pela transação.
      const vendaConfirmadaId = texto(resultadoVenda?.vendaId || resultadoVenda?.id);
      if (!vendaVisivel && vendaConfirmadaId) {
        // Backend anterior ou retry idempotente: leia o documento real.
        // Para criação confirmada, não atrase o feedback aguardando esse GET.
        if (resultadoVenda.modo === "IDEMPOTENTE") {
          try { vendaVisivel = await carregarVendaConfirmadaServidor(vendaConfirmadaId); }
          catch (erroSync) { console.warn("[ÍNTEGRO VENDEDOR] Leitura idempotente pendente.", erroSync); }
        } else {
          Promise.resolve(carregarVendaConfirmadaServidor(vendaConfirmadaId)).catch(erroSync =>
            console.warn("[ÍNTEGRO VENDEDOR] Venda confirmada, leitura imediata pendente.", erroSync));
        }
      }
      if (!mesmoContexto()) return;
      // Força o refresh da carteira sem depender de cache de vendas anterior.
      agendarRefreshOperacaoVendedor({ render: "vendas" });
      // Uma chave retomada após perda de resposta pode apontar para um
      // contrato já quitado. Não confundir confirmação idempotente com
      // criação de outra venda/renovação nem reenviar dinheiro sozinho.
      if (resultadoVenda.modo === "IDEMPOTENTE") {
        const anterior = vendaVisivel ? (State.getVendas?.() || []).find(v => texto(v.id || v.vendaId) === vendaConfirmadaId) : null;
        const quitada = anterior && ["QUITADO", "QUITADA"].includes(texto(anterior.statusVenda || anterior.status).toUpperCase());
        UIHelpers?.alerta?.(quitada
          ? "Esta operação já estava registrada e quitada. Nenhuma nova venda foi criada. Para renovar, abra uma nova operação e confira as condições."
          : "Esta operação já estava registrada. Nenhum novo valor foi lançado; confira a venda na lista.");
        return;
      }
      UIHelpers?.alerta?.(vendaVisivel ? "Venda registrada e incluída nas vendas de hoje."
        : "Venda registrada. Atualizando a lista de hoje diretamente do Firebase.");
    } catch (erro) {
      console.error(erro);
      if (mesmoContexto()) {
        if (confirmada) {
          // Uma falha de renderização depois do commit não desfaz a venda.
          agendarRefreshOperacaoVendedor({ render: "vendas" });
          UIHelpers?.alerta?.("Operação confirmada pelo servidor. Atualizando os dados; não repita o registro.");
        } else UIHelpers?.alerta?.(erro?.message || "Não foi possível registrar a venda.");
      }
    } finally {
      restaurarBotao();
      confirmacaoVendaEmAndamento = false;
    }
  }

  async function abrirLeadsRecebidosVendedor(indicacaoId) {
    const usuario=usuarioAtual||State.getUsuario?.()||{};
    if(perfil(usuario)!=="vendedor")return false;
    const idIndicacao=texto(indicacaoId);
    const tenant=texto(State.getTenantId?.()),uid=texto(usuario.authUid||usuario.uid),sessao=texto(window.IntegroV27Session?.sessionId?.());
    const vigente=()=>tenant===texto(State.getTenantId?.())&&uid===texto(State.getUsuario?.()?.authUid||State.getUsuario?.()?.uid)&&
      sessao===texto(window.IntegroV27Session?.sessionId?.())&&(!window.firebase?.auth||texto(window.firebase.auth()?.currentUser?.uid)===uid);
    if(!idIndicacao||!tenant||!uid)throw Error("Sessão ou lead inválido.");
    const resposta=(await callableClientes("atendimentoLeadV27")({indicacaoId:idIndicacao,acao:"CONSULTAR"})).data||{};
    if(!vigente())return false;
    if(!resposta.ok||resposta.indicacaoId!==idIndicacao)throw Error("Lead não confirmado pelo servidor.");
    const f=resposta.ficha||{},nome=f.nomeCompleto||"Lead recebido";
    const markup=`<section class="vendedor-cliente-drawer-identidade av-lead-atendimento">
      <h3>${esc(nome)}</h3><dl><div><dt>Documento</dt><dd>${esc(f.documento||"Não informado")}</dd></div>
      <div><dt>Telefone</dt><dd>${esc(f.telefonePrincipal||"Não informado")}</dd></div><div><dt>Origem</dt><dd>${esc(resposta.origem||"Não informada")}</dd></div>
      <div><dt>Status</dt><dd>${esc(rotuloLeadVendedor(resposta.status))}</dd></div></dl>
      ${f.observacao?`<p>${esc(f.observacao)}</p>`:""}
      ${resposta.ativo?`<form id="formDecisaoLeadVendedor"><label>Status<select id="decisaoLeadVendedor" required><option value="">Selecionar</option>
        <option value="RECUSADA">Recusar</option><option value="AGUARDANDO_RETORNO">Aguardando retorno</option><option value="VENDA" ${resposta.editavel?"":"disabled"}>Venda</option></select></label>
        <label><span id="leadObservacaoRotulo">Observação (opcional)</span><textarea id="motivoDecisaoLeadSemFicha" rows="3"></textarea></label>
        ${!resposta.editavel?`<p>${esc(resposta.motivoBloqueioVenda||"A ficha exige revisão do supervisor antes de vender.")}</p>`:""}
        <p id="leadDecisaoErro" role="alert" hidden></p><button id="leadDecisaoConfirmar" class="primary-btn" type="submit">Continuar</button></form>`:"<p>Este atendimento está encerrado.</p>"}</section>`;
    if(typeof window.abrirDrawer!=="function")throw Error("Ficha indisponível. Atualize a página.");
    window.abrirDrawer("Atendimento do lead",nome,markup);
    const form=document.getElementById("formDecisaoLeadVendedor"),select=document.getElementById("decisaoLeadVendedor"),
      obs=document.getElementById("motivoDecisaoLeadSemFicha"),rotulo=document.getElementById("leadObservacaoRotulo");
    if(!form)return true;
    select.onchange=()=>{obs.required=select.value==="RECUSADA";rotulo.textContent=obs.required?"Observação obrigatória":"Observação (opcional)";};
    form.onsubmit=async event=>{
      event.preventDefault();
      const botao=document.getElementById("leadDecisaoConfirmar"),erro=document.getElementById("leadDecisaoErro");
      const acao=select.value,observacao=texto(obs.value);
      if(!vigente()||botao.disabled)return;
      if(acao==="RECUSADA"&&!observacao){erro.hidden=false;erro.textContent="Informe a observação para recusar.";return;}
      botao.disabled=true;erro.hidden=true;
      try{
        if(acao==="VENDA"){
          if(!resposta.editavel)throw Error(resposta.motivoBloqueioVenda||"Ficha exige revisão do supervisor.");
          window.fecharDrawer?.();clienteDrawerAbertoId="";
          window.trocarTela?.("clientes",document.querySelector('#sidebar [data-modulo="clientes"]'));
          origemCadastroNovaVenda=true;
          abrirFormularioCliente("",{...resposta,ficha:{...f,observacao:observacao||f.observacao}});
          return;
        }
        if(!["RECUSADA","AGUARDANDO_RETORNO"].includes(acao))throw Error("Selecione o status.");
        const retorno=(await callableClientes("atendimentoLeadV27")({indicacaoId:idIndicacao,acao,observacao})).data||{};
        if(!vigente())return;
        if(!retorno.ok)throw Error("Decisão não confirmada.");
        indicacoesCarregadasPara="";
        await Promise.allSettled([consultarIndicacoesRecebidas(),recarregarClientesVendedorDados()]);
        if(!vigente())return;
        window.fecharDrawer?.();renderClientesVendedor({forcar:true});
        UIHelpers?.alerta?.(acao==="RECUSADA"?"Lead recusado.":"Lead aguardando retorno.");
      }catch(e){if(vigente()&&erro?.isConnected){erro.hidden=false;erro.textContent=e.message||"Não foi possível concluir."}}
      finally{if(botao?.isConnected)botao.disabled=false;}
    };
    return true;
  }
  function abrirOperacao(itemMenu, aba = "cobrancas") {
    window.trocarTela?.("cobrancas", itemMenu);
    setTimeout(() => {
      if(document.getElementById("cobrancas")?.classList.contains("active")) abrirAba(aba);
    }, 0);
  }

  function abrirDashboardInicial() {
    const chave = `integro-vendedor-dashboard-${texto(usuarioAtual?.authUid || usuarioAtual?.uid || usuarioAtual?.id || "sessao")}`;
    if (sessionStorage.getItem(chave) === "ok") return;
    sessionStorage.setItem(chave, "ok");
    setTimeout(() => {
      const item = document.querySelector('#sidebar [data-modulo="dashboard"]');
      window.trocarTela?.("dashboard", item);
      configurarDashboardVendedor();
    }, 80);
  }

  function aplicar(usuario) {
    usuarioAtual = usuario || State.getUsuario?.();
    for(const [key,attempt] of cadastrosVendedorPendentes)if(!sessaoCadastroVendedorAtual(attempt))cadastrosVendedorPendentes.delete(key);
    if (!usuarioAtual || perfil(usuarioAtual) !== "vendedor") return false;
    document.body.classList.add("perfil-vendedor");
    montarTela();
    configurarDashboardVendedor();
    garantirMenu();
    caches();
    renderClientesVendedor();
    window.IntegroVendedorOperacao?.instalar?.();
    instalado = true;
    abrirDashboardInicial();
    return true;
  }

  document.addEventListener("usuario-validado", evento => setTimeout(() => aplicar(evento.detail), 0));
  document.addEventListener("integro-painel-permissoes-aplicadas", evento => setTimeout(() => aplicar(evento.detail?.usuario), 0));
  document.addEventListener("integro-perfil-dados-carregados", () => {
    if (!instalado) return;
    caches();
    renderClientesVendedor();
    const telaAtiva = document.querySelector(".screen.active")?.id;
    if (telaAtiva === "movimentacoes") renderMovimentacoesVendedor();
    if (telaAtiva === "dashboard") recalcularDashboardVendedor("perfil-dados-carregados");
    if (abaAtual === "cobrancas") window.renderCobrancas?.(); else if (abaAtual === "vendas") renderVendasDia();
  });
  document.addEventListener("integro-movimentacoes-vendedor-carregadas", () => {
    if (!instalado) return;
    if (document.querySelector(".screen.active")?.id === "movimentacoes") renderMovimentacoesVendedor();
    recalcularDashboardVendedor("movimentacoes-vendedor-carregadas");
  });
  document.addEventListener("integro-operacoes-tempo-real-atualizadas", () => {
    if (!instalado) return;
    recalcularDashboardVendedor("operacoes-tempo-real");
  });
  document.addEventListener("integro-vendedor-caixa-resumo-atualizado", () => {
    if (!instalado) return;
    recalcularDashboardVendedor("caixa-confirmado-no-servidor");
  });
  document.addEventListener("integro-vendedor-caixa-resumo-sincronizando", () => {
    if (instalado) recalcularDashboardVendedor("caixa-em-conferencia");
  });
  document.addEventListener("integro-tela-alterada", evento => {
    if (evento.detail?.tela === "clientes") setTimeout(() => renderClientesVendedor(), 0);
    if (evento.detail?.tela === "dashboard") setTimeout(() => sincronizarMovimentosDashboardVendedor(false), 0);
    if (evento.detail?.tela === "movimentacoes") setTimeout(async () => {
      renderMovimentacoesVendedor();
      const caixa = caixaAberto();
      if (caixa?.id) await sincronizarMovimentacoesVendedor(caixa.id);
      renderMovimentacoesVendedor();
      recalcularDashboardVendedor("movimentacoes-abertas");
    }, 0);
  });
  document.addEventListener("DOMContentLoaded", () => setTimeout(() => aplicar(State.getUsuario?.()), 0));

  window.renderizarDashboardVendedorConfirmado = renderizarDashboardVendedorConfirmado;
  window.obterDataCaixaVendedor = dataCaixa;
  window.obterCaixaAbertoVendedor = caixaAberto;
  window.atualizarCaixaAbertoVendedor = () => garantirCaixaAberto({somenteConsulta:true});
  window.abrirOperacaoVendedor = abrirOperacao;
  window.abrirAbaVendasCobrancas = abrirAba;
  window.renderVendasDia = renderVendasDia;
  window.buscarCobrancasVendedor = () => window.renderCobrancas?.();
  window.toggleFiltrosCobrancasVendedor = () => toggleFiltros("filtrosCobrancasVendedor");
  window.limparFiltrosCobrancasVendedor = limparCobrancas;
  window.buscarVendasVendedor = renderVendasDia;
  window.renderClientesVendedor = renderClientesVendedor;
  window.executarPesquisaClientesVendedor = executarPesquisaClientesVendedor;
  window.trocarAbaClientesVendedor = trocarAbaClientesVendedor;
  window.aplicarFiltroRapidoClientesVendedor = aplicarFiltroRapidoClientesVendedor;
  window.abrirDrawerClienteVendedor = abrirDrawerCliente;
  window.abrirLeadsRecebidosVendedor = abrirLeadsRecebidosVendedor;
  window.abrirAbaDrawerClienteVendedor = abrirAbaDrawerCliente;
  window.atualizarCamposStatusLeadVendedor = atualizarCamposStatusLeadVendedor;
  window.salvarStatusLeadDrawerVendedor = salvarStatusLeadDrawer;
  window.editarCadastroCompletoClienteVendedor = editarCadastroCompletoCliente;
  window.IntegroVendedorAsync = Object.freeze({
    statusDaCobranca: statusOperacaoCobranca,
    executarBaixa,
    statusPorId: id => operacoesAssincronas.get(operacaoChave(id)) || null,
    diagnostico: () => ({ ...metricasVendedorV273, pendentes: [...new Set(operacoesAssincronas.values())]
      .filter(item => !item.contexto || item.contexto === contextoBaixa())
      .map(({ id, tipo, status, atualizadoEm }) => ({ id, tipo, status, atualizadoEm })) })
  });

  window.venderClienteDrawerVendedor = venderClienteDrawer;
  window.renderMovimentacoesVendedor = renderMovimentacoesVendedor;
  window.obterMovimentacoesCaixaVendedor = movimentosDoCaixaVendedor;
  window.obterTotaisMovimentacoesCaixaVendedor = (caixa = caixaAberto()) => totaisMovimentacoes(movimentosDoCaixaVendedor(caixa));
  window.sincronizarMovimentosDashboardVendedor = sincronizarMovimentosDashboardVendedor;
  window.registrarMovimentacaoVendedor = registrarMovimentacaoVendedor;
  window.abrirGavetaMovimentacaoVendedor = abrirGavetaMovimentacaoVendedor;
  window.fecharGavetaMovimentacaoVendedor = fecharGavetaMovimentacaoVendedor;
  window.atualizarCategoriasMovimentacaoVendedor = atualizarCategoriasMovimentacaoVendedor;
  window.excluirMovimentacaoVendedor = excluirMovimentacaoVendedor;
  window.toggleFiltrosClientesVendedor = abrirFiltrosClientes;
  window.abrirFiltrosClientesVendedor = abrirFiltrosClientes;
  window.fecharFiltrosClientesVendedor = fecharFiltrosClientes;
  window.aplicarFiltrosClientesVendedor = aplicarFiltrosClientes;
  window.limparFiltrosClientesVendedor = limparFiltrosClientes;
  window.abrirFormularioClienteVendedor = abrirFormularioCliente;
  window.consultarDocumentoClienteVendedor = consultarDocumentoCliente;
  window.invalidarConsultaDocumentoClienteVendedor = invalidarConsultaDocumentoCliente;
  window.atualizarDocumentoCadastroVendedor=atualizarDocumentoCadastro;
  window.voltarGerenciarClientesVendedor = voltarGerenciarClientes;
  window.salvarClienteVendedor = salvarCliente;
  window.abrirAbaFormularioClienteVendedor = abrirAbaFormularioCliente;
  window.adicionarReferenciaTelefoneClienteVendedor = adicionarReferenciaTelefone;
  window.removerReferenciaTelefoneClienteVendedor = removerReferenciaTelefone;
  window.buscarCepClienteVendedor = buscarCepCliente;
  window.excluirClienteVendedor = excluirCliente;
  window.retornarClienteLeadsVendedor = retornarClienteLeads;
  window.abrirWhatsAppClienteVendedor = abrirWhatsAppCliente;
  window.toggleFiltrosVendasVendedor = () => toggleFiltros("filtrosVendasVendedor");
  window.limparFiltrosVendasVendedor = limparVendas;
  window.abrirPagamentoCliente = abrirPagamento;
  window.confirmarPagamentoVendedorUnificado = confirmarPagamento;
  window.validarEAbrirFechamentoCaixa = window.validarEAbrirFechamentoCaixa || (() => {
    const controller = window.IntegroVendedorFechamentoCaixa;
    if (controller?.abrirResumoFechamento) return controller.abrirResumoFechamento();
    return window.UIHelpers?.alerta?.("A conferência de caixa ainda não carregou. Reabra a tela de Cobranças e tente novamente.");
  });
  window.abrirNaoPagamentoVenda = abrirNaoPagamento;
  window.registrarNaoPagamentoVenda = abrirNaoPagamento;
  window.confirmarNaoPagamentoVendedorUnificado = registrarNaoPagamento;
  window.fecharModalVendedorOperacao = fecharModal;
  window.abrirListaNovaVendaVendedor = abrirListaNovaVenda;
  window.consultarDocumentoNovaVendaVendedor = consultarDocumentoNovaVenda;
  window.invalidarConsultaNovaVendaVendedor = invalidarConsultaNovaVenda;
  window.atualizarSimulacaoVendaVendedor = atualizarSimulacaoVenda;
  window.selecionarClienteNovaVendaVendedor = selecionarClienteNovaVenda;
  window.confirmarNovaVendaVendedor = confirmarNovaVenda;
  window.IntegroVendedorUnificado = Object.freeze({ aplicar, montarTela, renderVendasDia, renderClientesVendedor, renderMovimentacoesVendedor, abrirAba, get ativo() { return instalado; } });
})();
