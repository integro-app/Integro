// ========================================
// ÍNTEGRO - PAGAMENTO TRANSACIONAL
// Escopo desta camada: somente pagamento por parcela.
// Não implementa venda, abertura ou fechamento de caixa.
// ========================================

(function () {
  "use strict";

  function getDb() {
    if (!window.firebase?.firestore) throw new Error("Firestore indisponível.");
    return window.db || firebase.firestore();
  }

  function getOperacional() {
    if (!window.IntegroOperacional) {
      throw new Error("Utilitários operacionais não carregados.");
    }
    return window.IntegroOperacional;
  }

  function serverTimestamp() {
    return firebase.firestore.FieldValue.serverTimestamp();
  }

  function backendFinanceiroDisponivel() {
    return !window.__INTEGRO_FORCE_LOCAL_FINANCIAL_OPERATIONS &&
      typeof window.firebase?.functions === "function";
  }

  function operacaoFinanceiraLocalPermitida() {
    // O fallback local existe apenas para testes unitários sem DOM.
    // Em navegador, operações financeiras e de caixa devem passar pelo backend.
    return typeof window.document === "undefined";
  }

  function exigirBackendFinanceiro() {
    if (operacaoFinanceiraLocalPermitida()) return;
    const erro = new Error("Backend financeiro indisponível. Nenhuma alteração foi realizada.");
    erro.code = "ERRO_BACKEND_FINANCEIRO_INDISPONIVEL";
    throw erro;
  }

  async function chamarBackendFinanceiro(nome, entrada = {}) {
    if (!backendFinanceiroDisponivel()) throw new Error("Backend financeiro indisponível.");
    const instancia = typeof firebase.app === "function" && typeof firebase.app().functions === "function"
      ? firebase.app().functions("southamerica-east1")
      : null;
    if (!instancia) throw new Error("Backend financeiro indisponível.");
    const callable = instancia.httpsCallable(nome);
    const payload = Object.fromEntries(
      Object.entries(entrada || {}).filter(([, valor]) => valor !== undefined && typeof valor !== "function")
    );
    delete payload.usuario;
    const resposta = await callable({ entrada: payload });
    return resposta?.data || {};
  }

  async function referenciasDaConsulta(consulta) {
    const snapshot = await consulta.get();
    return (snapshot?.docs || []).map(documento => documento.ref).filter(Boolean);
  }

  async function lerReferenciasNaTransacao(transaction, referencias) {
    const snapshots = await Promise.all(referencias.map(referencia => transaction.get(referencia)));
    return snapshots
      .filter(snapshot => snapshot?.exists)
      .map(snapshot => ({ id: snapshot.id, ...snapshot.data() }));
  }

  function texto(valor) {
    return String(valor ?? "").trim();
  }

  function normalizarStatus(valor) {
    return texto(valor)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase();
  }

  function idSeguroNotificacao(valor) {
    return texto(valor).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 220);
  }

  function referenciaNotificacaoSolicitacao(db, solicitacaoId, status) {
    return db.collection("notificacoes").doc(idSeguroNotificacao(`solicitacao_${solicitacaoId}_${status}`));
  }

  function payloadNotificacaoSolicitacao(solicitacao = {}, caixa = {}, status = "", mensagem = "") {
    const statusNormalizado = normalizarStatus(status);
    const aprovado = statusNormalizado.includes("APROV");
    const destinatarioAuthUid = texto(
      solicitacao.vendedorAuthUid || solicitacao.vendedorUid || solicitacao.solicitanteAuthUid ||
      solicitacao.solicitanteId || caixa.vendedorAuthUid || caixa.vendedorUid || solicitacao.criadoPorId || solicitacao.vendedorId
    );
    const vendedorId = texto(solicitacao.vendedorId || caixa.vendedorId || destinatarioAuthUid);
    const tipoMov = tipoMovimentoCaixa(solicitacao) || texto(solicitacao.tipoSolicitacao || solicitacao.tipo || "MOVIMENTACAO");
    const titulo = aprovado ? "Movimentação aprovada" : "Movimentação recusada";
    return {
      clientePlataformaId: texto(solicitacao.clientePlataformaId || caixa.clientePlataformaId),
      tenantId: texto(solicitacao.clientePlataformaId || caixa.clientePlataformaId),
      tipo: aprovado ? "MOVIMENTACAO_APROVADA" : "MOVIMENTACAO_RECUSADA",
      categoria: "MOVIMENTACOES",
      prioridade: aprovado ? "NORMAL" : "ALTA",
      titulo,
      mensagem: texto(mensagem) || (aprovado ? `${tipoMov} aprovado pelo financeiro.` : `${tipoMov} recusado pelo financeiro.`),
      solicitacaoId: texto(solicitacao.id || solicitacao.solicitacaoId),
      movimentacaoId: texto(solicitacao.id || solicitacao.solicitacaoId),
      caixaId: texto(solicitacao.caixaId || caixa.id),
      equipeId: texto(solicitacao.equipeId || caixa.equipeId),
      equipeNome: texto(solicitacao.equipeNome || caixa.equipeNome),
      origemTela: "movimentacoes",
      origemModulo: "MOVIMENTACOES",
      origemEvento: aprovado ? "MOVIMENTACAO_APROVADA" : "MOVIMENTACAO_RECUSADA",
      origemTipo: "MOVIMENTACAO",
      origemId: texto(solicitacao.id || solicitacao.solicitacaoId),
      entidadeTipo: "MOVIMENTACAO",
      entidadeId: texto(solicitacao.id || solicitacao.solicitacaoId),
      eventoId: `${aprovado ? "APROVACAO" : "RECUSA"}:${texto(solicitacao.id || solicitacao.solicitacaoId)}:${statusNormalizado}`,
      idempotencyKey: `${aprovado ? "MOVIMENTACAO_APROVADA" : "MOVIMENTACAO_RECUSADA"}:${texto(solicitacao.id || solicitacao.solicitacaoId)}:${destinatarioAuthUid}`,
      rota: { tela:"movimentacoes", entidadeId:texto(solicitacao.id || solicitacao.solicitacaoId), acao:"ABRIR_DETALHE" },
      acaoTipo: "ABRIR_MOVIMENTACAO",
      usuarioId: destinatarioAuthUid,
      destinatarioId: destinatarioAuthUid,
      destinatarioAuthUid,
      destinatarioTipo: "VENDEDOR",
      vendedorId,
      vendedorAuthUid: destinatarioAuthUid,
      publico: "",
      lida: false,
      excluido: false,
      excluida: false,
      status: "PENDENTE",
      ativo: true,
      criadoEmTexto: new Date().toISOString(),
      criadoEm: serverTimestamp(),
      atualizadoEm: serverTimestamp()
    };
  }

  function pagamentoIdDeterministico({ clientePlataformaId, caixaId, vendaId, parcelaId }) {
    const partes = [clientePlataformaId, caixaId, vendaId, parcelaId].map(texto);
    if (partes.some(parte => !parte)) {
      throw new Error("Tenant, caixa, venda e parcela são obrigatórios para o pagamento.");
    }
    if (partes.some(parte => parte.includes("/"))) {
      throw new Error("Identificador inválido para pagamento determinístico.");
    }
    const id = `pg_${partes.join("_")}`;
    if (id.length > 1400) throw new Error("Identificador de pagamento excede o limite seguro.");
    return id;
  }

  function vendaIdDeterministica({ clientePlataformaId, caixaId, clienteOperacionalId, operacaoId }) {
    const partes = [clientePlataformaId, caixaId, clienteOperacionalId, operacaoId].map(texto);
    if (partes.some(parte => !parte)) {
      throw new Error("Tenant, caixa, cliente e operação são obrigatórios para a venda.");
    }
    if (partes.some(parte => parte.includes("/"))) {
      throw new Error("Identificador inválido para venda determinística.");
    }
    const id = `venda_${partes.join("_")}`;
    if (id.length > 1400) throw new Error("Identificador de venda excede o limite seguro.");
    return id;
  }

  function caixaIdDeterministico({ clientePlataformaId, vendedorId, dataOperacional }) {
    const partes = [clientePlataformaId, vendedorId, dataOperacional].map(texto);
    if (partes.some(parte => !parte)) {
      throw new Error("Tenant, vendedor e data operacional são obrigatórios para abrir caixa.");
    }
    if (partes.some(parte => parte.includes("/"))) {
      throw new Error("Identificador inválido para caixa determinístico.");
    }
    const id = `caixa_${partes.join("_")}`;
    if (id.length > 1400) throw new Error("Identificador de caixa excede o limite seguro.");
    return id;
  }

  function centavosDe(dados, campoCentavos, camposReais = []) {
    if (Number.isInteger(dados?.[campoCentavos])) return dados[campoCentavos];
    const operacional = getOperacional();
    for (const campo of camposReais) {
      if (dados?.[campo] !== undefined && dados?.[campo] !== null && dados?.[campo] !== "") {
        return operacional.moedaParaCentavos(dados[campo]);
      }
    }
    return 0;
  }

  function saldoClienteParaBloqueioVenda(cliente = {}) {
    const operacional = getOperacional();
    const saldoOficial = cliente?.saldoDevedor;
    if (saldoOficial !== undefined && saldoOficial !== null && saldoOficial !== "") {
      const saldoOficialCentavos = operacional.moedaParaCentavos(saldoOficial);
      if (saldoOficialCentavos <= 0) return 0;
      return saldoOficialCentavos;
    }
    if (Number.isInteger(cliente?.saldoDevedorCentavos)) {
      return cliente.saldoDevedorCentavos <= 0 ? 0 : cliente.saldoDevedorCentavos;
    }
    const camposReais = ["saldoAtual", "saldo", "valorEmAberto"];
    for (const campo of camposReais) {
      if (cliente?.[campo] !== undefined && cliente?.[campo] !== null && cliente?.[campo] !== "") {
        const centavos = operacional.moedaParaCentavos(cliente[campo]);
        if (centavos > 1) return centavos;
      }
    }
    return 0;
  }

  function reais(centavos) {
    return getOperacional().centavosParaNumero(centavos);
  }

  function dividirCentavos(totalCentavos, quantidade) {
    const total = Math.round(Number(totalCentavos || 0));
    const qtd = Math.round(Number(quantidade || 0));
    if (qtd < 1 || qtd > 90) throw new Error("A quantidade de parcelas deve estar entre 1 e 90.");
    const base = Math.floor(total / qtd);
    const resto = total - base * qtd;
    return Array.from({ length: qtd }, (_, indice) => base + (indice < resto ? 1 : 0));
  }

  function intervaloVenda(frequencia) {
    const freq = normalizarStatus(frequencia || "DIARIA");
    if (freq === "SEMANAL") return 7;
    if (freq === "QUINZENAL") return 15;
    if (freq === "MENSAL") return 30;
    return 1;
  }

  function adicionarMesesVendaISO(dataISO, meses) {
    const valor = texto(dataISO).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new Error("Primeira cobrança inválida.");
    const [ano, mes, dia] = valor.split("-").map(Number);
    const origem = new Date(Date.UTC(ano, mes - 1, dia, 12));
    if (origem.getUTCFullYear() !== ano || origem.getUTCMonth() + 1 !== mes ||
        origem.getUTCDate() !== dia) throw new Error("Primeira cobrança inválida.");
    const destino = new Date(Date.UTC(ano, mes - 1 + meses, 1, 12));
    const ultimoDia = new Date(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0, 12)).getUTCDate();
    destino.setUTCDate(Math.min(dia, ultimoDia));
    return `${destino.getUTCFullYear()}-${String(destino.getUTCMonth() + 1).padStart(2, "0")}-${String(destino.getUTCDate()).padStart(2, "0")}`;
  }

  function calcularDatasVenda(parcelas, primeiraData, frequencia) {
    const operacional = getOperacional();
    const data = texto(primeiraData).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error("Primeira cobrança inválida.");
    if (data < operacional.hojeSP()) throw new Error("A primeira cobrança não pode ser retroativa.");
    const mensal = normalizarStatus(frequencia || "DIARIA") === "MENSAL";
    const intervalo = intervaloVenda(frequencia);
    return Array.from({ length: parcelas }, (_, indice) =>
      mensal ? adicionarMesesVendaISO(data, indice) :
      operacional.adicionarDiasSP
        ? operacional.adicionarDiasSP(data, indice * intervalo)
        : data
    );
  }

  function calcularParcelasVenda({ valorTotalCentavos, quantidadeParcelas, primeiraCobranca, frequencia }) {
    const valores = dividirCentavos(valorTotalCentavos, quantidadeParcelas);
    const datas = calcularDatasVenda(valores.length, primeiraCobranca, frequencia);
    return valores.map((valorParcelaCentavos, indice) => ({
      numeroParcela: indice + 1,
      valorParcelaCentavos,
      valor: reais(valorParcelaCentavos),
      vencimento: datas[indice],
      dataCobranca: datas[indice]
    }));
  }

  function idsUsuario(usuario) {
    return [usuario?.id, usuario?.usuarioId, usuario?.vendedorId].filter(Boolean).map(String);
  }

  function uidsUsuario(usuario) {
    return [usuario?.authUid, usuario?.uid].filter(Boolean).map(String);
  }

  function validarTenant(dados, tenantId, nomeRegistro) {
    const tenantRegistro = texto(
      dados?.clientePlataformaId ||
      dados?.tenantId ||
      dados?.empresaId
    );
    if (!tenantRegistro || tenantRegistro !== texto(tenantId)) {
      throw new Error(`${nomeRegistro} não pertence ao tenant atual.`);
    }
  }

  function validarVendedorCaixa(caixa, usuario) {
    const ids = idsUsuario(usuario);
    const uids = uidsUsuario(usuario);
    const vendedorId = texto(caixa?.vendedorId || caixa?.usuarioId);
    const vendedorUid = texto(caixa?.vendedorAuthUid || caixa?.vendedorUid || caixa?.uid);

    if (vendedorUid) {
      if (!uids.includes(vendedorUid)) throw new Error("Caixa não pertence ao usuário autenticado.");
      return;
    }
    if (!vendedorId || !ids.includes(vendedorId)) {
      throw new Error("Caixa legado não possui vínculo válido com o vendedor atual.");
    }
  }

  function validarVendedorRegistro(dados, usuario, nomeRegistro) {
    const vendedorId = texto(dados?.vendedorId || dados?.usuarioId);
    const vendedorUid = texto(dados?.vendedorAuthUid || dados?.vendedorUid || dados?.uid);
    if (vendedorUid && !uidsUsuario(usuario).includes(vendedorUid)) {
      throw new Error(`${nomeRegistro} não pertence ao usuário autenticado.`);
    }
    if (!vendedorUid && vendedorId && !idsUsuario(usuario).includes(vendedorId)) {
      throw new Error(`${nomeRegistro} não pertence ao vendedor atual.`);
    }
  }

  function validarCaixaPagamento(caixa, tenantId, usuario) {
    const statusCaixa = normalizarStatus(caixa?.status);
    if (statusCaixa !== "ABERTO") {
      const erro = new Error(`Caixa ${statusCaixa || "FECHADO"}: pagamento bloqueado.`);
      erro.code = "ERRO_BLOQUEADO_CAIXA_FECHADO";
      throw erro;
    }
    validarTenant(caixa, tenantId, "Caixa");
    validarVendedorCaixa(caixa, usuario);
    return true;
  }

  function validarCaixaVenda(caixa, tenantId, usuario) {
    const statusCaixa = normalizarStatus(caixa?.status);
    if (statusCaixa !== "ABERTO") {
      const erro = new Error(`Caixa ${statusCaixa || "FECHADO"}: venda bloqueada.`);
      erro.code = "ERRO_BLOQUEADO_CAIXA_FECHADO";
      throw erro;
    }
    validarTenant(caixa, tenantId, "Caixa");
    validarVendedorCaixa(caixa, usuario);
    return true;
  }

  function statusParcelaAposPagamento(valorPagoCentavos, valorParcelaCentavos, vencimento) {
    if (valorPagoCentavos >= valorParcelaCentavos) return "PAGA";
    if (valorPagoCentavos > 0) return "PARCIAL";
    if (texto(vencimento).slice(0, 10) < getOperacional().hojeSP()) return "VENCIDA";
    return "PENDENTE";
  }

  function calcularPagamento({
    valorNovoCentavos,
    valorAnteriorCentavos,
    saldoCaixaCentavos,
    valorParcelaCentavos,
    valorPagoParcelaCentavos,
    saldoVendaCentavos,
    totalPagoVendaCentavos,
    saldoClienteCentavos
  }) {
    const novo = Math.round(Number(valorNovoCentavos || 0));
    const anterior = Math.round(Number(valorAnteriorCentavos || 0));
    if (novo <= 0) throw new Error("O pagamento deve ser maior que zero.");

    const deltaCentavos = novo - anterior;
    const limiteParcela = Math.max(
      0,
      Math.round(Number(valorParcelaCentavos || 0)) -
        Math.round(Number(valorPagoParcelaCentavos || 0)) +
        anterior
    );
    const limiteVenda = Math.max(0, Math.round(Number(saldoVendaCentavos || 0)) + anterior);

    if (novo > limiteParcela) {
      throw new Error("O pagamento não pode ultrapassar o saldo da parcela selecionada.");
    }
    if (novo > limiteVenda) {
      throw new Error("O pagamento não pode ultrapassar o saldo da venda.");
    }

    return {
      deltaCentavos,
      novoSaldoCaixaCentavos: Math.round(Number(saldoCaixaCentavos || 0)) + deltaCentavos,
      novoValorPagoParcelaCentavos: Math.max(
        0,
        Math.round(Number(valorPagoParcelaCentavos || 0)) + deltaCentavos
      ),
      novoSaldoVendaCentavos: Math.max(
        0,
        Math.round(Number(saldoVendaCentavos || 0)) - deltaCentavos
      ),
      novoTotalPagoVendaCentavos: Math.max(
        0,
        Math.round(Number(totalPagoVendaCentavos || 0)) + deltaCentavos
      ),
      novoSaldoClienteCentavos: Math.max(
        0,
        Math.round(Number(saldoClienteCentavos || 0)) - deltaCentavos
      )
    };
  }

  function statusAtivoAnterior(statusAtual, saldoCentavos, statusAtivo) {
    if (saldoCentavos <= 0) return "QUITADO";
    const status = normalizarStatus(statusAtual);
    return !status || status === "QUITADO" || status === "SEM_VENDA"
      ? statusAtivo
      : statusAtual;
  }

  const TIPOS_LANCAMENTO_FINANCEIRO = new Set([
    "VENDA",
    "PAGAMENTO",
    "INGRESSO",
    "GASTO",
    "RETIRADA",
    "RECOLHIMENTO",
    "AJUSTE",
    "DIVERGENCIA_ACEITA",
    "REGULARIZACAO",
    "ESTORNO"
  ]);

  const STATUS_LANCAMENTO_FINANCEIRO = new Set(["CONFIRMADO", "PENDENTE", "ESTORNADO", "CANCELADO"]);

  function idSeguro(valor) {
    return texto(valor).replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 500);
  }

  function lancamentoFinanceiroIdDeterministico(entrada = {}) {
    const tipo = normalizarStatus(entrada.tipoLancamento || entrada.tipo || entrada.origem);
    const origemId = texto(entrada.origemId || entrada.vendaId || entrada.pagamentoId || entrada.solicitacaoId || entrada.fechamentoId || entrada.lancamentoOriginalId);
    const caixaId = texto(entrada.caixaId);
    const operacaoId = texto(entrada.operacaoId);
    if (!TIPOS_LANCAMENTO_FINANCEIRO.has(tipo)) throw new Error("Tipo de lançamento financeiro inválido.");
    if (tipo === "VENDA") return `lf_venda_${idSeguro(origemId)}`;
    if (tipo === "PAGAMENTO") {
      const chave=`lf_pagamento_${origemId}`;
      if(!origemId||origemId.includes("/")||encodeURIComponent(chave).replace(/%[0-9a-f]{2}/gi,"x").length>1500)
        throw new Error("Identificador de lançamento de pagamento inválido.");
      return chave;
    }
    if (tipo === "INGRESSO") return `lf_ingresso_${idSeguro(origemId)}`;
    if (tipo === "GASTO") return `lf_gasto_${idSeguro(origemId)}`;
    if (tipo === "RETIRADA") return `lf_retirada_${idSeguro(origemId)}`;
    if (tipo === "RECOLHIMENTO") return `lf_recolhimento_${idSeguro(caixaId)}_${idSeguro(operacaoId)}`;
    if (tipo === "AJUSTE") return `lf_ajuste_${idSeguro(caixaId)}_${idSeguro(operacaoId)}`;
    if (tipo === "DIVERGENCIA_ACEITA") return `lf_divergencia_${idSeguro(origemId)}`;
    if (tipo === "REGULARIZACAO") return `lf_regularizacao_${idSeguro(caixaId)}_${idSeguro(operacaoId)}`;
    if (tipo === "ESTORNO") return `lf_estorno_${idSeguro(origemId)}_${idSeguro(operacaoId)}`;
    throw new Error("Tipo de lançamento financeiro sem regra de ID.");
  }

  function naturezaPadraoLancamento(tipo, entrada = {}) {
    const natureza = normalizarStatus(entrada.natureza);
    if (["CREDITO", "DEBITO"].includes(natureza)) return natureza;
    if (["PAGAMENTO", "INGRESSO"].includes(tipo)) return "CREDITO";
    if (["VENDA", "GASTO", "RETIRADA", "RECOLHIMENTO"].includes(tipo)) return "DEBITO";
    if (["AJUSTE", "REGULARIZACAO", "ESTORNO", "DIVERGENCIA_ACEITA"].includes(tipo)) {
      throw new Error("Natureza explícita obrigatória para este lançamento financeiro.");
    }
    throw new Error("Natureza financeira inválida.");
  }

  function validarLancamentoFinanceiro(entrada = {}) {
    const tipoLancamento = normalizarStatus(entrada.tipoLancamento || entrada.tipo || entrada.origem);
    if (!TIPOS_LANCAMENTO_FINANCEIRO.has(tipoLancamento)) throw new Error("Tipo de lançamento financeiro inválido.");
    const natureza = naturezaPadraoLancamento(tipoLancamento, entrada);
    const statusLancamento = normalizarStatus(entrada.statusLancamento || "CONFIRMADO");
    if (!STATUS_LANCAMENTO_FINANCEIRO.has(statusLancamento)) throw new Error("Status de lançamento financeiro inválido.");
    const valorCentavos = Number.isInteger(entrada.valorCentavos)
      ? Math.abs(entrada.valorCentavos)
      : Math.abs(getOperacional().moedaParaCentavos(entrada.valor || 0));
    if (valorCentavos <= 0) throw new Error("Valor do lançamento financeiro deve ser maior que zero.");
    const clientePlataformaId = texto(entrada.clientePlataformaId || entrada.tenantId || entrada.empresaId);
    const caixaId = texto(entrada.caixaId);
    const origemId = texto(entrada.origemId || entrada.vendaId || entrada.pagamentoId || entrada.solicitacaoId || entrada.fechamentoId || entrada.lancamentoOriginalId);
    if (!clientePlataformaId) throw new Error("Tenant obrigatório para lançamento financeiro.");
    if (!caixaId && !["ESTORNO"].includes(tipoLancamento)) throw new Error("Caixa obrigatório para lançamento financeiro.");
    if (!origemId && !["RECOLHIMENTO", "AJUSTE", "REGULARIZACAO"].includes(tipoLancamento)) throw new Error("Origem obrigatória para lançamento financeiro.");
    if (["RECOLHIMENTO", "AJUSTE", "REGULARIZACAO", "ESTORNO"].includes(tipoLancamento) && !texto(entrada.operacaoId)) {
      throw new Error("Operação obrigatória para lançamento financeiro determinístico.");
    }
    return { tipoLancamento, natureza, statusLancamento, valorCentavos, clientePlataformaId, caixaId, origemId };
  }

  function usuarioPodeFinanceiro(usuario = {}, permissao, caixa = {}, entrada = {}) {
    const perfil = perfilAcessoCaixa(usuario);
    if (perfil.isMasterGlobal || perfil.isMasterLocal) return true;
    if (usuario?.tipoUsuario && normalizarStatus(usuario.tipoUsuario) === "FINANCEIRO") return true;
    if (perfil.isSupervisor) {
      if (!supervisorNoEscopoCaixa(usuario, caixa) && entrada.permissaoAdministrativa !== true) {
        throw new Error("Supervisor fora do escopo da equipe do caixa.");
      }
      if (usuario?.permissoes?.financeiro?.[permissao] === true || usuario?.permissoes?.caixas?.[permissao] === true) return true;
    }
    if (usuario?.permissoes?.financeiro?.[permissao] === true) return true;
    if (usuario?.permissoes?.caixas?.[permissao] === true) return true;
    if (window.IntegroOperacional?.temPermissao && window.IntegroOperacional.temPermissao(usuario, `financeiro.${permissao}`, entrada)) return true;
    return false;
  }

  function exigirPermissaoFinanceira(usuario, permissao, caixa = {}, entrada = {}) {
    if (!usuarioPodeFinanceiro(usuario, permissao, caixa, entrada)) {
      throw new Error("Usuário sem permissão para esta operação financeira.");
    }
  }

  function payloadLancamentoFinanceiro(entrada = {}, extra = {}) {
    const validado = validarLancamentoFinanceiro(entrada);
    const usuario = entrada.usuario || {};
    const caixa = extra.caixa || entrada.caixa || {};
    const origem = normalizarStatus(entrada.origem || validado.tipoLancamento);
    const lancamentoId = texto(entrada.lancamentoId) || lancamentoFinanceiroIdDeterministico({
      ...entrada,
      tipoLancamento: validado.tipoLancamento,
      origemId: validado.origemId
    });
    const dataOperacional = texto(entrada.dataOperacional || caixa.dataOperacional || caixa.dataCaixa || getOperacional().hojeSP()).slice(0, 10);
    return {
      lancamentoId,
      clientePlataformaId: validado.clientePlataformaId,
      caixaId: validado.caixaId,
      vendedorId: texto(entrada.vendedorId || caixa.vendedorId || usuario.vendedorId || usuario.id || usuario.usuarioId || ""),
      vendedorAuthUid: texto(entrada.vendedorAuthUid || caixa.vendedorAuthUid || caixa.vendedorUid || caixa.uid || usuario.authUid || usuario.uid || ""),
      vendedorNome: texto(entrada.vendedorNome || caixa.vendedorNome || usuario.nome || usuario.nomeCompleto || usuario.email || ""),
      equipeId: texto(entrada.equipeId || caixa.equipeId || caixa.equipeUid || caixa.unidadeId || usuario.equipeId || usuario.equipesIds?.[0] || usuario.equipeIds?.[0] || ""),
      equipeNome: texto(entrada.equipeNome || caixa.equipeNome || caixa.nomeEquipe || caixa.unidadeNome || usuario.equipeNome || usuario.nomeEquipe || ""),
      supervisorId: texto(entrada.supervisorId || caixa.supervisorId || caixa.responsavelId || ""),
      gerenteId: texto(entrada.gerenteId || caixa.gerenteId || ""),
      categoriaId: texto(entrada.categoriaId || entrada.metadados?.categoriaId || ""),
      categoriaNome: texto(entrada.categoriaNome || entrada.metadados?.categoriaNome || ""),
      categoriaTipo: texto(entrada.categoriaTipo || entrada.metadados?.categoriaTipo || ""),
      tipoLancamento: validado.tipoLancamento,
      natureza: validado.natureza,
      origem,
      origemId: validado.origemId,
      operacaoId: texto(entrada.operacaoId || validado.origemId || lancamentoId),
      valorCentavos: validado.valorCentavos,
      valor: reais(validado.valorCentavos),
      dataOperacional,
      criadoEm: serverTimestamp(),
      criadoPorId: texto(entrada.criadoPorId || usuario.id || usuario.usuarioId || ""),
      criadoPorNome: texto(entrada.criadoPorNome || usuario.nome || usuario.nomeCompleto || usuario.email || ""),
      criadoPorCargo: texto(entrada.criadoPorCargo || usuario.cargoChave || usuario.cargo || usuario.tipoUsuario || ""),
      statusLancamento: validado.statusLancamento,
      reversaoDeId: texto(entrada.reversaoDeId || ""),
      estornadoPorId: texto(entrada.estornadoPorId || ""),
      descricao: texto(entrada.descricao || ""),
      observacao: texto(entrada.observacao || entrada.justificativa || entrada.motivo || ""),
      metadados: entrada.metadados || {},
      versao: 1
    };
  }

  function setLancamentoFinanceiroNaTransacao(transaction, db, entrada, extra = {}) {
    const payload = payloadLancamentoFinanceiro(entrada, extra);
    transaction.set(db.collection("lancamentos_financeiros").doc(payload.lancamentoId), payload, { merge: true });
    return payload;
  }

  async function criarLancamentoFinanceiroTransacional(entrada = {}) {
    const tipoMov = normalizarStatus(entrada.tipoLancamento || entrada.tipo || entrada.origem);
    if (["INGRESSO","GASTO","RETIRADA"].includes(tipoMov)) {
      if (backendFinanceiroDisponivel()) return chamarBackendFinanceiro("registrarVendaOperacional", {
        acaoMovimentacaoCaixa:"CRIAR", caixaId:entrada.caixaId,
        tipoLancamento:tipoMov, valorCentavos:validarLancamentoFinanceiro(entrada).valorCentavos,
        origemId:entrada.origemId, operacaoId:entrada.operacaoId,
        categoriaId:entrada.categoriaId, observacao:entrada.observacao || entrada.motivo || entrada.descricao
      });
      exigirBackendFinanceiro();
    }
    const db = getDb();
    const usuario = entrada.usuario || {};
    const validado = validarLancamentoFinanceiro(entrada);
    const lancamentoId = texto(entrada.lancamentoId) || lancamentoFinanceiroIdDeterministico({ ...entrada, tipoLancamento: validado.tipoLancamento, origemId: validado.origemId });
    const caixaRef = validado.caixaId ? db.collection("caixas").doc(validado.caixaId) : null;
    const lancamentoRef = db.collection("lancamentos_financeiros").doc(lancamentoId);
    return db.runTransaction(async transaction => {
      const [lancamentoSnap, caixaSnap] = await Promise.all([
        transaction.get(lancamentoRef),
        caixaRef ? transaction.get(caixaRef) : Promise.resolve(null)
      ]);
      if (lancamentoSnap.exists) {
        const existente = lancamentoSnap.data();
        validarTenant(existente, validado.clientePlataformaId, "Lançamento financeiro");
        if (
          normalizarStatus(existente.tipoLancamento) !== validado.tipoLancamento ||
          normalizarStatus(existente.natureza) !== validado.natureza ||
          Math.abs(Math.round(Number(existente.valorCentavos || 0))) !== validado.valorCentavos
        ) {
          throw new Error("Conflito no lançamento financeiro determinístico.");
        }
        return { modo: "IDEMPOTENTE", lancamentoId, lancamento: existente };
      }
      const caixa = caixaSnap?.exists ? { id: validado.caixaId, ...caixaSnap.data() } : {};
      if (caixaSnap && !caixaSnap.exists) throw new Error("Caixa não encontrado para lançamento financeiro.");
      if (caixaSnap?.exists) validarTenant(caixa, validado.clientePlataformaId, "Caixa");
      const tipo = validado.tipoLancamento;
      const perfilOperador = perfilAcessoCaixa(usuario);
      if (caixaSnap?.exists && ["INGRESSO", "GASTO", "RETIRADA"].includes(tipo)) {
        const statusCaixa = normalizarStatus(caixa.status || caixa.statusCaixa);
        if (!["ABERTO", "REABERTO"].includes(statusCaixa)) {
          throw new Error("O caixa precisa estar aberto ou reaberto para receber a movimentação.");
        }
        if (perfilOperador.isVendedor) {
          validarVendedorCaixa(caixa, usuario);
          if (tipo === "INGRESSO") {
            throw new Error("Ingressos do vendedor devem ser enviados como solicitação ao financeiro.");
          }
        } else if (!usuarioAdministradorFinanceiro(usuario, caixa, entrada)) {
          throw new Error("Usuário sem permissão para criar movimentações neste caixa.");
        }
      }
      const permissao = tipo === "AJUSTE" ? "podeCriarAjusteFinanceiro"
        : tipo === "REGULARIZACAO" ? "podeRegularizarCaixa"
        : tipo === "ESTORNO" ? "podeEstornarLancamento"
        : tipo === "DIVERGENCIA_ACEITA" ? "podeAceitarDivergenciaFinanceira"
        : "podeVerLedgerFinanceiro";
      if (["AJUSTE", "REGULARIZACAO", "ESTORNO", "DIVERGENCIA_ACEITA", "RECOLHIMENTO"].includes(tipo)) {
        exigirPermissaoFinanceira(usuario, permissao, caixa, entrada);
      }
      const entradaEfetiva = perfilOperador.isVendedor && ["GASTO", "RETIRADA"].includes(tipo)
        ? {
            ...entrada,
            lancamentoId,
            vendedorId: texto(caixa.vendedorId || caixa.usuarioId || entrada.vendedorId),
            vendedorAuthUid: texto(caixa.vendedorAuthUid || caixa.vendedorUid || caixa.uid || entrada.vendedorAuthUid),
            equipeId: texto(caixa.equipeId || entrada.equipeId)
          }
        : { ...entrada, lancamentoId };
      const payload = payloadLancamentoFinanceiro(entradaEfetiva, { caixa });
      transaction.set(lancamentoRef, payload);
      if (caixaRef && caixaSnap?.exists && ["INGRESSO", "GASTO", "RETIRADA"].includes(payload.tipoLancamento)) {
        const deltaCentavos = impactoLancamentoCentavos(payload);
        const saldoAtualCentavos = centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]);
        const campoTotal = payload.tipoLancamento === "INGRESSO" ? "totalIngressosCentavos"
          : payload.tipoLancamento === "GASTO" ? "totalGastosCentavos"
          : "totalRetiradasCentavos";
        const atualTotalTipo = Math.round(Number(caixa[campoTotal] || 0));
        const novoSaldoCentavos = saldoAtualCentavos + deltaCentavos;
        if (!Number.isSafeInteger(novoSaldoCentavos) || (deltaCentavos < 0 && novoSaldoCentavos < 0))
          throw new Error("Saldo insuficiente no caixa para esta movimentação.");
        transaction.update(caixaRef, {
          saldoAtualCentavos: novoSaldoCentavos,
          saldoAtual: reais(novoSaldoCentavos),
          valorAtual: reais(novoSaldoCentavos),
          caixaAtual: reais(novoSaldoCentavos),
          [campoTotal]: atualTotalTipo + payload.valorCentavos,
          atualizadoEm: serverTimestamp()
        });
      }
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "LANCAMENTO_FINANCEIRO_CRIADO",
        clientePlataformaId: payload.clientePlataformaId,
        caixaId: payload.caixaId,
        lancamentoId,
        tipoLancamento: payload.tipoLancamento,
        natureza: payload.natureza,
        valorCentavos: payload.valorCentavos,
        usuarioId: payload.criadoPorId,
        criadoEm: serverTimestamp()
      });
      return { modo: "CRIACAO", lancamentoId, lancamento: payload };
    });
  }

  async function listarLancamentosCaixa(caixaId, opcoes = {}) {
    const db = opcoes.db || getDb();
    let tenantId = texto(opcoes.clientePlataformaId || "");
    if (!tenantId) {
      const caixaSnap = await db.collection("caixas").doc(texto(caixaId)).get();
      tenantId = caixaSnap.exists
        ? texto(caixaSnap.data()?.clientePlataformaId || caixaSnap.data()?.tenantId || caixaSnap.data()?.empresaId)
        : "";
    }
    const lancamentos = await listarPorCaixa(db, "lancamentos_financeiros", texto(caixaId), tenantId, opcoes.limite || 5000);
    return lancamentos.filter(l => {
      if (tenantId) {
        try { validarTenant(l, tenantId, "Lançamento financeiro"); } catch (_) { return false; }
      }
      return l.excluido !== true && normalizarStatus(l.statusLancamento || "CONFIRMADO") !== "CANCELADO";
    });
  }

  function impactoLancamentoCentavos(lancamento = {}, porId) {
    const status = normalizarStatus(lancamento.statusLancamento || "CONFIRMADO");
    if (["PENDENTE", "CANCELADO", "ESTORNADO"].includes(status)) return 0;
    if (normalizarStatus(lancamento.tipoLancamento) === "DIVERGENCIA_ACEITA") return 0;
    // Mesma convenção da conferência no backend: o original ESTORNADO já
    // saiu do saldo. Seu documento compensatório preserva a trilha sem dobrar o efeito.
    if (normalizarStatus(lancamento.tipoLancamento) === "ESTORNO" &&
      normalizarStatus(porId?.get(texto(lancamento.reversaoDeId))?.statusLancamento) === "ESTORNADO") return 0;
    const valor = Math.abs(Math.round(Number(lancamento.valorCentavos || 0)));
    return normalizarStatus(lancamento.natureza) === "CREDITO" ? valor : -valor;
  }

  async function calcularSaldoLedgerCaixa(caixaId, opcoes = {}) {
    const db = opcoes.db || getDb();
    const caixaSnap = await db.collection("caixas").doc(texto(caixaId)).get();
    if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
    const caixa = { id: caixaId, ...caixaSnap.data() };
    const lancamentos = await listarLancamentosCaixa(caixaId, { ...opcoes, db, clientePlataformaId: opcoes.clientePlataformaId || caixa.clientePlataformaId });
    const caixaInicialCentavos = centavosDe(caixa, "saldoInicialCentavos", ["valorInicial", "caixaInicial", "saldoInicial", "valorAbertura"]);
    const porId = new Map(lancamentos.map(l => [texto(l.id || l.lancamentoId), l]));
    const saldoMovimentosCentavos = lancamentos.reduce((total, l) => total + impactoLancamentoCentavos(l, porId), 0);
    return {
      caixaId,
      caixa,
      caixaInicialCentavos,
      saldoMovimentosCentavos,
      saldoLedgerCentavos: caixaInicialCentavos + saldoMovimentosCentavos,
      lancamentos
    };
  }

  async function listarLancamentosPorPeriodo({ dataInicio, dataFim, clientePlataformaId, db: dbEntrada } = {}) {
    const db = dbEntrada || getDb();
    const inicio = texto(dataInicio || "0000-00-00").slice(0, 10);
    const fim = texto(dataFim || "9999-99-99").slice(0, 10);
    const todos = [];
    const tenantId = texto(clientePlataformaId);
    if (!tenantId) throw new Error("Empresa obrigatória para consultar lançamentos financeiros.");
    // Compatibilidade com registros legados: a data pode estar em três campos.
    // Nunca devolver totais parciais silenciosamente nem consultar sem tenant.
    // O Firestore em produção rejeita limit(10001), mesmo para tenant vazio.
    // Cursor por ID documental mantém a leitura completa até o limite de segurança.
    const maxRegistros = 10000;
    const consulta = db.collection("lancamentos_financeiros")
      .where("clientePlataformaId", "==", tenantId)
      .orderBy("__name__");
    const ids = new Set();
    let cursor = null;
    while (true) {
      const tamanho = Math.min(1000, maxRegistros + 1 - todos.length);
      const pagina = cursor ? consulta.startAfter(cursor) : consulta;
      const snap = await pagina.limit(tamanho).get();
      let ultimo = null;
      let quantidade = 0;
      snap.forEach(doc => {
        const dados = doc.data();
        if (texto(dados.clientePlataformaId) !== tenantId)
          throw new Error("Lançamento com vínculo de empresa inconsistente.");
        if (ids.has(doc.id)) throw new Error("Paginação inconsistente; resumo incompleto bloqueado.");
        ids.add(doc.id);
        todos.push({ ...dados, id: doc.id });
        ultimo = doc;
        quantidade++;
      });
      if (todos.length > maxRegistros)
        throw new Error("Volume de lançamentos excede o limite de conferência; resumo incompleto bloqueado.");
      if (quantidade < tamanho) break;
      cursor = ultimo;
    }
    return todos.filter(l => {
      const data = texto(l.dataOperacional || l.data || l.criadoEmTexto).slice(0, 10);
      return (!inicio || data >= inicio) && (!fim || data <= fim);
    });
  }

  async function listarLancamentosPorTipo(tipoLancamento, opcoes = {}) {
    const tipo = normalizarStatus(tipoLancamento);
    const lista = await listarLancamentosPorPeriodo(opcoes);
    return lista.filter(l => normalizarStatus(l.tipoLancamento) === tipo);
  }

  async function listarLancamentosPorCaixa(caixaId, opcoes = {}) {
    return listarLancamentosCaixa(caixaId, opcoes);
  }

  async function listarLancamentosPorVendedor(vendedorId, opcoes = {}) {
    const lista = await listarLancamentosPorPeriodo(opcoes);
    return lista.filter(l => texto(l.vendedorId) === texto(vendedorId) || texto(l.vendedorAuthUid) === texto(vendedorId));
  }

  async function calcularResumoFinanceiroPeriodo(opcoes = {}, leituraCompartilhada) {
    const lista = leituraCompartilhada === undefined
      ? await listarLancamentosPorPeriodo(opcoes)
      : await leituraCompartilhada;
    const tenantId = texto(opcoes.clientePlataformaId);
    if (!tenantId || !Array.isArray(lista) || lista.some(l => texto(l.clientePlataformaId) !== tenantId))
      throw new Error("Resumo financeiro exige lançamentos da empresa atual.");
    const resumo = {
      totalCreditosCentavos: 0,
      totalDebitosCentavos: 0,
      saldoCentavos: 0,
      porTipo: {}
    };
    const porId = new Map(lista.map(l => [texto(l.id || l.lancamentoId), l]));
    lista.forEach(l => {
      const impacto = impactoLancamentoCentavos(l, porId);
      if (impacto === 0) return;
      const valor = Math.abs(impacto);
      const tipo = normalizarStatus(l.tipoLancamento || "OUTRO");
      resumo.porTipo[tipo] = resumo.porTipo[tipo] || { creditosCentavos: 0, debitosCentavos: 0, quantidade: 0 };
      resumo.porTipo[tipo].quantidade++;
      if (impacto > 0) {
        resumo.totalCreditosCentavos += valor;
        resumo.porTipo[tipo].creditosCentavos += valor;
      } else {
        resumo.totalDebitosCentavos += valor;
        resumo.porTipo[tipo].debitosCentavos += valor;
      }
    });
    resumo.saldoCentavos = resumo.totalCreditosCentavos - resumo.totalDebitosCentavos;
    return resumo;
  }

  async function corrigirDestinoIngresso(entrada = {}) {
    return chamarBackendFinanceiro("registrarVendaOperacional", {
      acaoMovimentacaoCaixa:"CORRIGIR_DESTINO_INGRESSO", lancamentoOriginalId:entrada.lancamentoOriginalId,
      caixaDestinoId:entrada.caixaDestinoId, valorCentavos:entrada.valorCentavos, motivo:entrada.motivo,
      saldoOrigemEsperadoCentavos:entrada.saldoOrigemEsperadoCentavos,
      saldoDestinoEsperadoCentavos:entrada.saldoDestinoEsperadoCentavos
    });
  }

  async function registrarEstornoFinanceiro(entrada = {}) {
    const db = getDb();
    const usuario = entrada.usuario || {};
    const lancamentoOriginalId = texto(entrada.lancamentoOriginalId || entrada.origemId);
    const motivo = texto(entrada.motivo || entrada.justificativa);
    const operacaoId = texto(entrada.operacaoId);
    if (!lancamentoOriginalId) throw new Error("Lançamento original obrigatório para estorno.");
    if (!motivo) throw new Error("Motivo obrigatório para estorno.");
    if (!operacaoId) throw new Error("Operação obrigatória para estorno.");
    const originalRef = db.collection("lancamentos_financeiros").doc(lancamentoOriginalId);
    const estornoId = lancamentoFinanceiroIdDeterministico({ tipoLancamento: "ESTORNO", origemId: lancamentoOriginalId, lancamentoOriginalId, operacaoId });
    const estornoRef = db.collection("lancamentos_financeiros").doc(estornoId);
    return db.runTransaction(async transaction => {
      const [originalSnap, estornoSnap] = await Promise.all([
        transaction.get(originalRef),
        transaction.get(estornoRef)
      ]);
      if (!originalSnap.exists) throw new Error("Lançamento original não encontrado.");
      const original = { id: lancamentoOriginalId, ...originalSnap.data() };
      validarTenant(original, entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId || original.clientePlataformaId, "Lançamento original");
      if (estornoSnap.exists) return { modo: "IDEMPOTENTE", lancamentoId: estornoId, estornoId };
      const caixaSnap = original.caixaId ? await transaction.get(db.collection("caixas").doc(original.caixaId)) : null;
      const caixa = caixaSnap?.exists ? { id: original.caixaId, ...caixaSnap.data() } : {};
      exigirPermissaoFinanceira(usuario, "podeEstornarLancamento", caixa, entrada);
      const naturezaOriginal = normalizarStatus(original.natureza);
      const payload = payloadLancamentoFinanceiro({
        tipoLancamento: "ESTORNO",
        natureza: naturezaOriginal === "CREDITO" ? "DEBITO" : "CREDITO",
        origem: "ESTORNO",
        origemId: lancamentoOriginalId,
        lancamentoOriginalId,
        operacaoId,
        clientePlataformaId: original.clientePlataformaId,
        caixaId: original.caixaId,
        vendedorId: original.vendedorId,
        vendedorAuthUid: original.vendedorAuthUid,
        equipeId: original.equipeId,
        valorCentavos: Math.abs(Math.round(Number(original.valorCentavos || 0))),
        dataOperacional: entrada.dataOperacional || original.dataOperacional || getOperacional().hojeSP(),
        usuario,
        reversaoDeId: lancamentoOriginalId,
        descricao: `Estorno de ${lancamentoOriginalId}`,
        observacao: motivo,
        metadados: { lancamentoOriginalId, tipoOriginal: original.tipoLancamento }
      }, { caixa });
      transaction.set(estornoRef, payload);
      transaction.update(originalRef, {
        statusLancamento: "ESTORNADO",
        estornoId,
        estornadoPorId: usuario.id || usuario.usuarioId || "",
        estornadoEm: serverTimestamp(),
        motivoEstorno: motivo,
        atualizadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "LANCAMENTO_FINANCEIRO_ESTORNADO",
        clientePlataformaId: original.clientePlataformaId,
        caixaId: original.caixaId,
        lancamentoOriginalId,
        estornoId,
        usuarioId: usuario.id || usuario.usuarioId || "",
        motivo,
        criadoEm: serverTimestamp()
      });
      return { modo: "CRIACAO", lancamentoId: estornoId, estornoId };
    });
  }

  async function registrarRegularizacaoFinanceiraCaixa(entrada = {}) {
    const db = getDb();
    const usuario = entrada.usuario || {};
    const caixaId = texto(entrada.caixaId);
    const motivo = texto(entrada.motivo || entrada.justificativa);
    const natureza = normalizarStatus(entrada.natureza);
    const operacaoId = texto(entrada.operacaoId);
    const valorCentavos = Number.isInteger(entrada.valorCentavos)
      ? Math.abs(entrada.valorCentavos)
      : Math.abs(getOperacional().moedaParaCentavos(entrada.valor || 0));
    if (!caixaId) throw new Error("Caixa obrigatório para regularização.");
    if (!motivo) throw new Error("Motivo obrigatório para regularização.");
    if (!["CREDITO", "DEBITO"].includes(natureza)) throw new Error("Natureza obrigatória para regularização.");
    if (!operacaoId) throw new Error("Operação obrigatória para regularização.");
    if (valorCentavos <= 0) throw new Error("Valor de regularização deve ser maior que zero.");

    const fechamentoId = texto(entrada.fechamentoId || fechamentoIdDeterministico(caixaId));
    const lancamentoId = lancamentoFinanceiroIdDeterministico({ tipoLancamento: "REGULARIZACAO", caixaId, operacaoId });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const fechamentoRef = db.collection("fechamentos_caixa").doc(fechamentoId);
    const lancamentoRef = db.collection("lancamentos_financeiros").doc(lancamentoId);
    return db.runTransaction(async transaction => {
      const [caixaSnap, fechamentoSnap, lancamentoSnap] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(fechamentoRef),
        transaction.get(lancamentoRef)
      ]);
      if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
      if (!fechamentoSnap.exists) throw new Error("Fechamento não encontrado.");
      if (lancamentoSnap.exists) return { modo: "IDEMPOTENTE", lancamentoId, caixaId, fechamentoId };
      const caixa = { id: caixaId, ...caixaSnap.data() };
      const fechamento = fechamentoSnap.data();
      validarTenant(caixa, entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId || caixa.clientePlataformaId, "Caixa");
      exigirPermissaoFinanceira(usuario, "podeRegularizarCaixa", caixa, entrada);
      if (normalizarStatus(caixa.status) !== "DIVERGENTE" && caixa.regularizacaoSolicitada !== true && fechamento.regularizacaoSolicitada !== true) {
        throw new Error("Caixa precisa estar DIVERGENTE ou com regularização solicitada.");
      }
      const payload = payloadLancamentoFinanceiro({
        tipoLancamento: "REGULARIZACAO",
        natureza,
        origem: "REGULARIZACAO",
        origemId: fechamentoId,
        operacaoId,
        clientePlataformaId: caixa.clientePlataformaId,
        caixaId,
        vendedorId: caixa.vendedorId,
        vendedorAuthUid: caixa.vendedorAuthUid || caixa.vendedorUid,
        equipeId: caixa.equipeId,
        valorCentavos,
        dataOperacional: entrada.dataOperacional || caixa.dataOperacional || getOperacional().hojeSP(),
        usuario,
        descricao: "Regularização financeira de caixa",
        observacao: motivo,
        metadados: { fechamentoId, tratamentoId: entrada.tratamentoId || fechamento.tratamentoDivergencia?.tratamentoId || "" }
      }, { caixa });
      transaction.set(lancamentoRef, payload);
      transaction.update(fechamentoRef, {
        regularizacaoFinanceiraId: lancamentoId,
        regularizacaoFinanceiraStatus: "REGISTRADA",
        regularizacaoFinanceiraValorCentavos: valorCentavos,
        regularizacaoFinanceiraNatureza: natureza,
        atualizadoEm: serverTimestamp()
      });
      transaction.update(caixaRef, {
        regularizacaoFinanceiraId: lancamentoId,
        regularizacaoFinanceiraStatus: "REGISTRADA",
        atualizadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "CAIXA_REGULARIZACAO_FINANCEIRA",
        clientePlataformaId: caixa.clientePlataformaId,
        caixaId,
        fechamentoId,
        lancamentoId,
        natureza,
        valorCentavos,
        usuarioId: usuario.id || usuario.usuarioId || "",
        motivo,
        criadoEm: serverTimestamp()
      });
      return { modo: "CRIACAO", lancamentoId, caixaId, fechamentoId };
    });
  }

  async function registrarLancamentoSolicitacaoFinanceiraTransacional(entrada = {}) {
    if (backendFinanceiroDisponivel()) return chamarBackendFinanceiro("registrarVendaOperacional", {
      acaoMovimentacaoCaixa:"APROVAR", solicitacaoId:entrada.solicitacaoId || entrada.origemId,
      resposta:entrada.resposta || entrada.observacao
    });
    exigirBackendFinanceiro();
    const db = getDb();
    const usuario = entrada.usuario || {};
    const solicitacaoId = texto(entrada.solicitacaoId || entrada.origemId);
    if (!solicitacaoId) throw new Error("Solicitação obrigatória para lançamento financeiro.");
    const solicitacaoRef = db.collection("solicitacoes").doc(solicitacaoId);
    return db.runTransaction(async transaction => {
      const solicitacaoSnap = await transaction.get(solicitacaoRef);
      if (!solicitacaoSnap.exists) throw new Error("Solicitação não encontrada.");
      const solicitacao = { id: solicitacaoId, ...solicitacaoSnap.data() };
      const statusSolicitacao = normalizarStatus(solicitacao.statusSolicitacao || solicitacao.status || "PENDENTE");
      if (!["PENDENTE", "APROVADA", "APROVADO"].includes(statusSolicitacao)) throw new Error("A solicitação não está disponível para aprovação.");
      const tipoMov = tipoMovimentoCaixa(solicitacao);
      const tipoLancamento = tipoMov.includes("INGRESSO") ? "INGRESSO"
        : tipoMov.includes("GASTO") || tipoMov.includes("DESPESA") ? "GASTO"
        : tipoMov.includes("RETIRADA") || tipoMov.includes("RETIRO") ? "RETIRADA"
        : tipoMov.includes("RECOLH") ? "RECOLHIMENTO"
        : tipoMov.includes("AJUSTE") ? "AJUSTE"
        : "";
      if (!tipoLancamento) throw new Error("Tipo de solicitação financeira não suportado.");
      const natureza = tipoLancamento === "INGRESSO" ? "CREDITO"
        : tipoLancamento === "AJUSTE" ? normalizarStatus(entrada.natureza || solicitacao.natureza)
        : "DEBITO";
      const tenantId = texto(entrada.clientePlataformaId || solicitacao.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId);
      validarTenant(solicitacao, tenantId, "Solicitação");
      const caixaId = texto(entrada.caixaId || solicitacao.caixaId || solicitacao.idCaixa || solicitacao.caixaAtualId);
      const caixaRef = caixaId ? db.collection("caixas").doc(caixaId) : null;
      const caixaSnap = caixaRef ? await transaction.get(caixaRef) : null;
      if (!caixaId || !caixaSnap?.exists) throw new Error("Caixa da solicitação não encontrado.");
      const caixa = { id: caixaId, ...caixaSnap.data() };
      validarTenant(caixa, tenantId, "Caixa");
      const statusCaixa = normalizarStatus(caixa.status || caixa.statusCaixa);
      if (!["ABERTO", "REABERTO"].includes(statusCaixa)) throw new Error("O ingresso só pode ser aprovado enquanto o caixa estiver aberto.");
      if (!usuarioPodeAprovarSolicitacaoFinanceira(usuario, caixa, entrada)) {
        throw new Error("Usuário sem permissão para aprovar solicitações financeiras.");
      }
      if (tipoLancamento === "AJUSTE") exigirPermissaoFinanceira(usuario, "podeCriarAjusteFinanceiro", caixa, entrada);
      const lancamentoId = lancamentoFinanceiroIdDeterministico({ tipoLancamento, origemId: solicitacaoId, caixaId, operacaoId: entrada.operacaoId || solicitacao.operacaoId || solicitacaoId });
      const lancamentoRef = db.collection("lancamentos_financeiros").doc(lancamentoId);
      const lancamentoSnap = await transaction.get(lancamentoRef);
      if (lancamentoSnap.exists) {
        if (statusSolicitacao === "PENDENTE" && entrada.marcarAprovada !== false) {
          const respostaAprovacao = texto(entrada.resposta || entrada.observacao || "Solicitação aprovada.");
          transaction.update(solicitacaoRef, {
            status: "APROVADA",
            statusSolicitacao: "APROVADA",
            lancamentoFinanceiroId: lancamentoId,
            aprovadoPor: texto(usuario.id || usuario.usuarioId || usuario.authUid || usuario.uid),
            aprovadoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
            analisadoPor: texto(usuario.id || usuario.usuarioId || usuario.authUid || usuario.uid),
            analisadoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
            respostaFinanceiro: respostaAprovacao,
            analisadoEm: serverTimestamp(),
            atualizadoEm: serverTimestamp()
          });
          const notifRef = referenciaNotificacaoSolicitacao(db, solicitacaoId, "APROVADA");
          transaction.set(notifRef, payloadNotificacaoSolicitacao(solicitacao, caixa, "APROVADA", respostaAprovacao), { merge: true });
        }
        return { modo: "IDEMPOTENTE", lancamentoId, solicitacaoId };
      }
      const valorCentavos = valorMovimentoCentavos(solicitacao);
      if (valorCentavos <= 0) throw new Error("Valor da solicitação deve ser maior que zero.");
      const payload = payloadLancamentoFinanceiro({
        tipoLancamento,
        natureza,
        origem: tipoLancamento,
        origemId: solicitacaoId,
        operacaoId: entrada.operacaoId || solicitacao.operacaoId || solicitacaoId,
        clientePlataformaId: tenantId,
        caixaId,
        vendedorId: solicitacao.vendedorId || caixa.vendedorId || "",
        vendedorAuthUid: solicitacao.vendedorAuthUid || caixa.vendedorAuthUid || caixa.vendedorUid || "",
        equipeId: solicitacao.equipeId || caixa.equipeId || "",
        categoriaId: solicitacao.categoriaId || "",
        categoriaNome: solicitacao.categoriaNome || solicitacao.categoria || "",
        categoriaTipo: solicitacao.categoriaTipo || tipoLancamento,
        valorCentavos,
        dataOperacional: solicitacao.dataOperacional || caixa.dataOperacional || getOperacional().hojeSP(),
        usuario,
        descricao: `${tipoLancamento} aprovado`,
        observacao: entrada.observacao || solicitacao.observacao || "",
        metadados: {
          solicitacaoId,
          categoriaId: solicitacao.categoriaId || "",
          categoriaNome: solicitacao.categoriaNome || solicitacao.categoria || "",
          categoriaTipo: solicitacao.categoriaTipo || tipoLancamento
        }
      }, { caixa });
      transaction.set(lancamentoRef, payload);

      if (["INGRESSO", "GASTO", "RETIRADA"].includes(payload.tipoLancamento)) {
        const deltaCentavos = impactoLancamentoCentavos(payload);
        const saldoAtualCentavos = centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]);
        const campoTotal = payload.tipoLancamento === "INGRESSO" ? "totalIngressosCentavos"
          : payload.tipoLancamento === "GASTO" ? "totalGastosCentavos"
          : "totalRetiradasCentavos";
        const novoSaldoCentavos = saldoAtualCentavos + deltaCentavos;
        if (!Number.isSafeInteger(novoSaldoCentavos) || (deltaCentavos < 0 && novoSaldoCentavos < 0))
          throw new Error("Saldo insuficiente no caixa para esta movimentação.");
        transaction.update(caixaRef, {
          saldoAtualCentavos: novoSaldoCentavos,
          saldoAtual: reais(novoSaldoCentavos),
          valorAtual: reais(novoSaldoCentavos),
          caixaAtual: reais(novoSaldoCentavos),
          [campoTotal]: Math.round(Number(caixa[campoTotal] || 0)) + payload.valorCentavos,
          atualizadoEm: serverTimestamp()
        });
      }

      if (entrada.marcarAprovada !== false) {
        const respostaAprovacao = texto(entrada.resposta || entrada.observacao || "Solicitação aprovada.");
        transaction.update(solicitacaoRef, {
          status: "APROVADA",
          statusSolicitacao: "APROVADA",
          lancamentoFinanceiroId: lancamentoId,
          aprovadoPor: texto(usuario.id || usuario.usuarioId || usuario.authUid || usuario.uid),
          aprovadoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
          analisadoPor: texto(usuario.id || usuario.usuarioId || usuario.authUid || usuario.uid),
          analisadoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
          respostaFinanceiro: respostaAprovacao,
          analisadoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp()
        });
        const notifRef = referenciaNotificacaoSolicitacao(db, solicitacaoId, "APROVADA");
        transaction.set(notifRef, payloadNotificacaoSolicitacao(solicitacao, caixa, "APROVADA", respostaAprovacao), { merge: true });
      }
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "SOLICITACAO_FINANCEIRA_LANCADA",
        clientePlataformaId: tenantId,
        caixaId,
        solicitacaoId,
        lancamentoId,
        tipoLancamento,
        valorCentavos: payload.valorCentavos,
        usuarioId: texto(usuario.id || usuario.usuarioId || usuario.authUid || usuario.uid),
        criadoEm: serverTimestamp()
      });
      return { modo: "CRIACAO", lancamentoId, solicitacaoId, tipoLancamento };
    });
  }


  async function recusarSolicitacaoFinanceiraTransacional(entrada = {}) {
    const db = getDb();
    const usuario = entrada.usuario || {};
    const solicitacaoId = texto(entrada.solicitacaoId || entrada.origemId);
    const tenantId = texto(entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const motivo = texto(entrada.motivo || entrada.resposta || entrada.justificativa);
    if (!solicitacaoId || !tenantId) throw new Error("Solicitação e tenant são obrigatórios.");
    if (!motivo) throw new Error("Motivo da recusa obrigatório.");
    const solicitacaoRef = db.collection("solicitacoes").doc(solicitacaoId);
    return db.runTransaction(async transaction => {
      const solicitacaoSnap = await transaction.get(solicitacaoRef);
      if (!solicitacaoSnap.exists) throw new Error("Solicitação não encontrada.");
      const solicitacao = { id: solicitacaoId, ...solicitacaoSnap.data() };
      validarTenant(solicitacao, tenantId, "Solicitação");
      const status = normalizarStatus(solicitacao.statusSolicitacao || solicitacao.status || "PENDENTE");
      if (status === "RECUSADA") return { modo: "IDEMPOTENTE", solicitacaoId, status: "RECUSADA" };
      if (status !== "PENDENTE") throw new Error("Somente solicitações pendentes podem ser recusadas.");
      const caixaId = texto(entrada.caixaId || solicitacao.caixaId || solicitacao.idCaixa || solicitacao.caixaAtualId);
      let caixa = {
        id: caixaId,
        clientePlataformaId: tenantId,
        equipeId: solicitacao.equipeId || "",
        vendedorId: solicitacao.vendedorId || "",
        vendedorAuthUid: solicitacao.vendedorAuthUid || ""
      };
      if (caixaId) {
        const caixaSnap = await transaction.get(db.collection("caixas").doc(caixaId));
        if (caixaSnap.exists) {
          caixa = { id: caixaId, ...caixaSnap.data() };
          validarTenant(caixa, tenantId, "Caixa");
        }
      }
      if (!usuarioPodeAprovarSolicitacaoFinanceira(usuario, caixa, entrada)) {
        throw new Error("Usuário sem permissão para recusar solicitações financeiras.");
      }
      const analisadoPor = texto(usuario.id || usuario.usuarioId || usuario.authUid || usuario.uid);
      const analisadoPorNome = texto(usuario.nome || usuario.nomeCompleto || usuario.email);
      transaction.update(solicitacaoRef, {
        status: "RECUSADA",
        statusSolicitacao: "RECUSADA",
        respostaFinanceiro: motivo,
        motivoRecusa: motivo,
        analisadoPor,
        analisadoPorNome,
        recusadoPor: analisadoPor,
        recusadoPorNome: analisadoPorNome,
        analisadoEm: serverTimestamp(),
        recusadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      });
      const notifRef = referenciaNotificacaoSolicitacao(db, solicitacaoId, "RECUSADA");
      transaction.set(notifRef, payloadNotificacaoSolicitacao(solicitacao, caixa, "RECUSADA", motivo), { merge: true });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "SOLICITACAO_FINANCEIRA_RECUSADA",
        clientePlataformaId: tenantId,
        caixaId,
        solicitacaoId,
        tipoSolicitacao: tipoMovimentoCaixa(solicitacao),
        valorCentavos: valorMovimentoCentavos(solicitacao),
        motivo,
        usuarioId: analisadoPor,
        usuarioNome: analisadoPorNome,
        criadoEm: serverTimestamp()
      });
      return { modo: "ATUALIZACAO", solicitacaoId, status: "RECUSADA" };
    });
  }

  async function cancelarSolicitacaoFinanceiraPendenteTransacional(entrada = {}) {
    const db = getDb();
    const usuario = entrada.usuario || {};
    const solicitacaoId = texto(entrada.solicitacaoId);
    const tenantId = texto(entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const motivo = texto(entrada.motivo);
    if (!solicitacaoId || !tenantId) throw new Error("Solicitação e tenant são obrigatórios.");
    if (!motivo) throw new Error("Motivo do cancelamento obrigatório.");
    const solicitacaoRef = db.collection("solicitacoes").doc(solicitacaoId);
    return db.runTransaction(async transaction => {
      const solicitacaoSnap = await transaction.get(solicitacaoRef);
      if (!solicitacaoSnap.exists) throw new Error("Solicitação não encontrada.");
      const solicitacao = { id: solicitacaoId, ...solicitacaoSnap.data() };
      validarTenant(solicitacao, tenantId, "Solicitação");
      if (normalizarStatus(solicitacao.statusSolicitacao || solicitacao.status) !== "PENDENTE") throw new Error("Somente solicitações pendentes podem ser canceladas.");
      validarVendedorRegistro(solicitacao, usuario, "Solicitação");
      const caixaIdSolicitacao = texto(solicitacao.caixaId || solicitacao.idCaixa || solicitacao.caixaAtualId);
      const caixaId = texto(entrada.caixaId || caixaIdSolicitacao);
      if (!caixaIdSolicitacao || caixaId !== caixaIdSolicitacao) {
        throw new Error("A solicitação não pertence ao caixa informado.");
      }
      const caixaRef = db.collection("caixas").doc(caixaId);
      const caixaSnap = await transaction.get(caixaRef);
      if (!caixaSnap.exists) throw new Error("Caixa da solicitação não encontrado.");
      const caixa = { id: caixaId, ...caixaSnap.data() };
      validarTenant(caixa, tenantId, "Caixa");
      validarVendedorCaixa(caixa, usuario);
      if (!["ABERTO", "REABERTO"].includes(normalizarStatus(caixa.status))) throw new Error("A solicitação pertence a um caixa que não está aberto.");
      transaction.update(solicitacaoRef, {
        status: "CANCELADA",
        statusSolicitacao: "CANCELADA",
        canceladoPorId: texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId),
        canceladoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
        motivoCancelamento: motivo,
        canceladoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "SOLICITACAO_FINANCEIRA_CANCELADA_PELO_VENDEDOR",
        clientePlataformaId: tenantId,
        caixaId,
        solicitacaoId,
        motivo,
        usuarioId: texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId),
        criadoEm: serverTimestamp()
      });
      return { solicitacaoId, status: "CANCELADA" };
    });
  }

  function usuarioPodeAprovarSolicitacaoFinanceira(usuario = {}, caixa = {}, entrada = {}) {
    const perfil = perfilAcessoCaixa(usuario);
    const tipo = normalizarStatus(usuario.tipoUsuario || usuario.tipo || usuario.role || usuario.perfil);
    const cargo = normalizarStatus(usuario.cargoChave || usuario.cargo || usuario.cargoNome);
    if (perfil.isMasterGlobal || perfil.isMasterLocal || tipo === "FINANCEIRO" || cargo === "FINANCEIRO") return true;
    if (perfil.isSupervisor && !supervisorNoEscopoCaixa(usuario, caixa) && entrada.permissaoAdministrativa !== true) return false;
    return usuario?.permissoes?.solicitacoes?.aprovar === true ||
      usuario?.permissoes?.financeiro?.aprovar === true ||
      usuario?.permissoes?.financeiro?.aprovarIngresso === true ||
      usuario?.permissoes?.caixas?.aprovar === true ||
      usuarioPodeFinanceiro(usuario, "aprovar", caixa, entrada);
  }

  function usuarioAdministradorFinanceiro(usuario = {}, caixa = {}, entrada = {}) {
    const perfil = perfilAcessoCaixa(usuario);
    const tipo = normalizarStatus(usuario.tipoUsuario || usuario.tipo || usuario.role || usuario.perfil);
    const cargo = normalizarStatus(usuario.cargoChave || usuario.cargo || usuario.cargoNome);
    if (perfil.isMasterGlobal || perfil.isMasterLocal || tipo === "FINANCEIRO" || cargo === "FINANCEIRO") return true;
    return usuarioPodeFinanceiro(usuario, "podeEstornarLancamento", caixa, entrada) ||
      usuarioPodeFinanceiro(usuario, "podeCriarLancamentoFinanceiro", caixa, entrada) ||
      usuarioPodeFinanceiro(usuario, "criarLancamento", caixa, entrada);
  }

  async function cancelarLancamentoFinanceiroCaixaAbertoTransacional(entrada = {}) {
    if(backendFinanceiroDisponivel())return chamarBackendFinanceiro("registrarVendaOperacional",{
      acaoMovimentacaoCaixa:"CANCELAR",lancamentoId:entrada.lancamentoId,caixaId:entrada.caixaId,motivo:entrada.motivo
    });
    exigirBackendFinanceiro();
    const db = getDb();
    const usuario = entrada.usuario || {};
    const lancamentoId = texto(entrada.lancamentoId);
    const tenantId = texto(entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const motivo = texto(entrada.motivo);
    if (!lancamentoId || !tenantId) throw new Error("Lançamento e tenant são obrigatórios.");
    if (!motivo) throw new Error("Motivo do cancelamento obrigatório.");
    const lancamentoRef = db.collection("lancamentos_financeiros").doc(lancamentoId);
    return db.runTransaction(async transaction => {
      const lancamentoSnap = await transaction.get(lancamentoRef);
      if (!lancamentoSnap.exists) throw new Error("Lançamento financeiro não encontrado.");
      const lancamento = { id: lancamentoId, ...lancamentoSnap.data() };
      validarTenant(lancamento, tenantId, "Lançamento financeiro");
      if (normalizarStatus(lancamento.statusLancamento || "CONFIRMADO") !== "CONFIRMADO") throw new Error("Somente lançamentos confirmados podem ser cancelados.");
      const caixaIdLancamento = texto(lancamento.caixaId);
      const caixaId = texto(entrada.caixaId || caixaIdLancamento);
      if (!caixaIdLancamento || caixaId !== caixaIdLancamento) {
        throw new Error("O lançamento não pertence ao caixa informado.");
      }
      const caixaRef = db.collection("caixas").doc(caixaId);
      const caixaSnap = await transaction.get(caixaRef);
      if (!caixaSnap.exists) throw new Error("Caixa do lançamento não encontrado.");
      const caixa = { id: caixaId, ...caixaSnap.data() };
      validarTenant(caixa, tenantId, "Caixa");
      const statusCaixa = normalizarStatus(caixa.status || caixa.statusCaixa);
      if (!["ABERTO", "REABERTO"].includes(statusCaixa)) throw new Error("O caixa precisa estar aberto ou reaberto para cancelar o lançamento.");
      const perfil = perfilAcessoCaixa(usuario);
      if (perfil.isVendedor) {
        validarVendedorCaixa(caixa, usuario);
        validarVendedorRegistro(lancamento, usuario, "Lançamento financeiro");
        if (!["GASTO", "RETIRADA"].includes(normalizarStatus(lancamento.tipoLancamento))) throw new Error("O vendedor só pode excluir gastos ou retiradas próprios.");
        if (texto(lancamento.dataOperacional).slice(0, 10) !== getOperacional().hojeSP()) throw new Error("O vendedor só pode excluir lançamentos do caixa atual.");
      } else if (!usuarioAdministradorFinanceiro(usuario, caixa, entrada)) {
        throw new Error("Usuário sem permissão para cancelar este lançamento.");
      }
      const impactoOriginal = impactoLancamentoCentavos(lancamento);
      const saldoAtualCentavos = centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]);
      const novoSaldoCentavos = saldoAtualCentavos - impactoOriginal;
      if (impactoOriginal > 0 && novoSaldoCentavos < 0) throw new Error("Saldo insuficiente para cancelar este ingresso.");
      const tipo = normalizarStatus(lancamento.tipoLancamento);
      const campoTotal = tipo === "INGRESSO" ? "totalIngressosCentavos" : tipo === "GASTO" ? "totalGastosCentavos" : tipo === "RETIRADA" ? "totalRetiradasCentavos" : "";
      const updateCaixa = {
        saldoAtualCentavos: novoSaldoCentavos,
        saldoAtual: reais(novoSaldoCentavos),
        valorAtual: reais(novoSaldoCentavos),
        caixaAtual: reais(novoSaldoCentavos),
        atualizadoEm: serverTimestamp()
      };
      if (campoTotal) updateCaixa[campoTotal] = Math.max(0, Math.round(Number(caixa[campoTotal] || 0)) - Math.abs(Math.round(Number(lancamento.valorCentavos || 0))));
      transaction.update(caixaRef, updateCaixa);
      transaction.update(lancamentoRef, {
        statusLancamento: "CANCELADO",
        canceladoPorId: texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId),
        canceladoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
        motivoCancelamento: motivo,
        canceladoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "LANCAMENTO_FINANCEIRO_CANCELADO",
        clientePlataformaId: tenantId,
        caixaId,
        lancamentoId,
        tipoLancamento: tipo,
        valorCentavos: Math.abs(Math.round(Number(lancamento.valorCentavos || 0))),
        motivo,
        usuarioId: texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId),
        criadoEm: serverTimestamp()
      });
      return { lancamentoId, status: "CANCELADO", caixaId, novoSaldoCentavos };
    });
  }

  async function editarLancamentoFinanceiroAdministrativoTransacional(entrada = {}) {
    if(backendFinanceiroDisponivel())return chamarBackendFinanceiro("registrarVendaOperacional",{
      acaoMovimentacaoCaixa:"EDITAR",lancamentoId:entrada.lancamentoId||entrada.lancamentoOriginalId,caixaId:entrada.caixaId,
      operacaoId:entrada.operacaoId||("edicao_"+entrada.lancamentoId),tipoLancamento:entrada.tipoLancamento,
      valorCentavos:entrada.valorCentavos,categoriaId:entrada.categoriaId,observacao:entrada.observacao,motivo:entrada.motivoEdicao||entrada.motivo
    });
    exigirBackendFinanceiro();
    const db = getDb();
    const usuario = entrada.usuario || {};
    const lancamentoOriginalId = texto(entrada.lancamentoId || entrada.lancamentoOriginalId);
    const tenantId = texto(entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const motivo = texto(entrada.motivoEdicao || entrada.motivo || "Correção administrativa");
    const operacaoId = texto(entrada.operacaoId || `edicao_${lancamentoOriginalId}_${Date.now()}`);
    if (!lancamentoOriginalId || !tenantId) throw new Error("Lançamento original e tenant são obrigatórios.");
    const originalRef = db.collection("lancamentos_financeiros").doc(lancamentoOriginalId);
    return db.runTransaction(async transaction => {
      const originalSnap = await transaction.get(originalRef);
      if (!originalSnap.exists) throw new Error("Lançamento original não encontrado.");
      const original = { id: lancamentoOriginalId, ...originalSnap.data() };
      validarTenant(original, tenantId, "Lançamento financeiro");
      if (normalizarStatus(original.statusLancamento || "CONFIRMADO") !== "CONFIRMADO") throw new Error("Somente lançamentos confirmados podem ser editados.");
      const caixaId = texto(original.caixaId);
      const caixaRef = db.collection("caixas").doc(caixaId);
      const caixaSnap = await transaction.get(caixaRef);
      if (!caixaSnap.exists) throw new Error("Caixa do lançamento não encontrado.");
      const caixa = { id: caixaId, ...caixaSnap.data() };
      validarTenant(caixa, tenantId, "Caixa");
      if (!["ABERTO", "REABERTO"].includes(normalizarStatus(caixa.status))) throw new Error("Reabra o caixa antes de editar um lançamento histórico.");
      if (!usuarioAdministradorFinanceiro(usuario, caixa, entrada)) throw new Error("Usuário sem permissão para editar lançamentos.");
      const tipoNovo = normalizarStatus(entrada.tipoLancamento || original.tipoLancamento);
      if (!["INGRESSO", "GASTO", "RETIRADA"].includes(tipoNovo)) throw new Error("Tipo de lançamento não editável por este fluxo.");
      const valorNovoCentavos = Number.isInteger(entrada.valorCentavos) ? Math.abs(entrada.valorCentavos) : Math.abs(getOperacional().moedaParaCentavos(entrada.valor || 0));
      if (valorNovoCentavos <= 0) throw new Error("Valor editado deve ser maior que zero.");
      const origemId = `edicao_${lancamentoOriginalId}_${operacaoId}`;
      const novoId = lancamentoFinanceiroIdDeterministico({ tipoLancamento: tipoNovo, origemId, caixaId, operacaoId });
      const novoRef = db.collection("lancamentos_financeiros").doc(novoId);
      const novoSnap = await transaction.get(novoRef);
      if (novoSnap.exists) return { modo: "IDEMPOTENTE", lancamentoId: novoId, substituiLancamentoId: lancamentoOriginalId };
      const novoPayload = payloadLancamentoFinanceiro({
        ...original,
        ...entrada,
        lancamentoId: novoId,
        tipoLancamento: tipoNovo,
        natureza: tipoNovo === "INGRESSO" ? "CREDITO" : "DEBITO",
        origem: "EDICAO_ADMINISTRATIVA",
        origemId,
        operacaoId,
        valorCentavos: valorNovoCentavos,
        clientePlataformaId: tenantId,
        caixaId,
        usuario,
        descricao: texto(entrada.descricao || original.descricao || "Lançamento corrigido administrativamente"),
        observacao: texto(entrada.observacao || original.observacao || motivo),
        metadados: { ...(original.metadados || {}), ...(entrada.metadados || {}), substituiLancamentoId: lancamentoOriginalId, motivoEdicao: motivo }
      }, { caixa });
      const impactoOriginal = impactoLancamentoCentavos(original);
      const impactoNovo = impactoLancamentoCentavos(novoPayload);
      const saldoAtualCentavos = centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]);
      const novoSaldoCentavos = saldoAtualCentavos - impactoOriginal + impactoNovo;
      if (impactoNovo < impactoOriginal && novoSaldoCentavos < 0) throw new Error("Saldo insuficiente para esta alteração.");
      const updateCaixa = {
        saldoAtualCentavos: novoSaldoCentavos,
        saldoAtual: reais(novoSaldoCentavos),
        valorAtual: reais(novoSaldoCentavos),
        caixaAtual: reais(novoSaldoCentavos),
        atualizadoEm: serverTimestamp()
      };
      for (const tipo of ["INGRESSO", "GASTO", "RETIRADA"]) {
        const campo = tipo === "INGRESSO" ? "totalIngressosCentavos" : tipo === "GASTO" ? "totalGastosCentavos" : "totalRetiradasCentavos";
        let total = Math.round(Number(caixa[campo] || 0));
        if (normalizarStatus(original.tipoLancamento) === tipo) total -= Math.abs(Math.round(Number(original.valorCentavos || 0)));
        if (tipoNovo === tipo) total += novoPayload.valorCentavos;
        updateCaixa[campo] = Math.max(0, total);
      }
      transaction.update(caixaRef, updateCaixa);
      transaction.update(originalRef, {
        statusLancamento: "CANCELADO",
        substituidoPorLancamentoId: novoId,
        canceladoPorId: texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId),
        canceladoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
        motivoCancelamento: motivo,
        canceladoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      });
      transaction.set(novoRef, novoPayload);
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "LANCAMENTO_FINANCEIRO_EDITADO",
        clientePlataformaId: tenantId,
        caixaId,
        lancamentoOriginalId,
        novoLancamentoId: novoId,
        motivo,
        usuarioId: texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId),
        criadoEm: serverTimestamp()
      });
      return { modo: "CRIACAO", lancamentoId: novoId, substituiLancamentoId: lancamentoOriginalId, novoSaldoCentavos };
    });
  }

  async function registrarPagamentoTransacional(entrada) {
    const db = getDb();
    const operacional = getOperacional();
    const usuario = entrada?.usuario || {};
    const tenantId = texto(
      entrada?.clientePlataformaId ||
      usuario.clientePlataformaId ||
      usuario.empresaId ||
      usuario.tenantId
    );
    const caixaId = texto(entrada?.caixaId);
    const vendaId = texto(entrada?.vendaId);
    const parcelaId = texto(entrada?.parcelaId);
    const uid = texto(usuario.authUid || usuario.uid);
    const valorNovoCentavos = Number.isInteger(entrada?.valorCentavos)
      ? entrada.valorCentavos
      : operacional.moedaParaCentavos(entrada?.valor);

    if (!tenantId || !caixaId || !vendaId || !parcelaId || !uid) {
      throw new Error("Operação de pagamento incompleta ou sessão inválida.");
    }

    if (backendFinanceiroDisponivel()) {
      return chamarBackendFinanceiro("registrarPagamentoOperacional", {
        caixaId,
        vendaId,
        parcelaId,
        clienteId: entrada?.clienteId,
        clienteNome: entrada?.clienteNome,
        valorCentavos: valorNovoCentavos,
        observacao: entrada?.observacao || "",
        origem: entrada?.origem || "vendedor"
      });
    }

    const pagamentoId = pagamentoIdDeterministico({
      clientePlataformaId: tenantId,
      caixaId,
      vendaId,
      parcelaId
    });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const vendaRef = db.collection("vendas").doc(vendaId);
    const parcelaRef = db.collection("parcelas").doc(parcelaId);
    const pagamentoRef = db.collection("pagamentos").doc(pagamentoId);
    const logRef = db.collection("logs").doc();

    return db.runTransaction(async transaction => {
      // Todas as leituras que decidem dinheiro acontecem antes das escritas.
      const [caixaSnap, vendaSnap, parcelaSnap, pagamentoSnap] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(vendaRef),
        transaction.get(parcelaRef),
        transaction.get(pagamentoRef)
      ]);

      if (!caixaSnap.exists) {
        const erro = new Error("Caixa não encontrado.");
        erro.code = "ERRO_BLOQUEADO_CAIXA_FECHADO";
        throw erro;
      }
      if (!vendaSnap.exists) throw new Error("Venda não encontrada.");
      if (!parcelaSnap.exists) throw new Error("Parcela não encontrada.");

      const caixa = caixaSnap.data();
      const venda = vendaSnap.data();
      const parcela = parcelaSnap.data();
      const pagamentoAnterior = pagamentoSnap.exists ? pagamentoSnap.data() : null;

      validarCaixaPagamento(caixa, tenantId, usuario);
      validarTenant(venda, tenantId, "Venda");
      validarTenant(parcela, tenantId, "Parcela");
      validarVendedorRegistro(venda, usuario, "Venda");
      validarVendedorRegistro(parcela, usuario, "Parcela");

      if (texto(parcela.vendaId) !== vendaId) throw new Error("Parcela não pertence à venda informada.");

      if (pagamentoAnterior) {
        validarTenant(pagamentoAnterior, tenantId, "Pagamento existente");
        if (
          texto(pagamentoAnterior.caixaId) !== caixaId ||
          texto(pagamentoAnterior.vendaId) !== vendaId ||
          texto(pagamentoAnterior.parcelaId) !== parcelaId
        ) {
          throw new Error("Conflito no identificador determinístico do pagamento.");
        }
      }

      const clienteId = texto(entrada.clienteId || venda.clienteId || parcela.clienteId);
      if (!clienteId) throw new Error("Cliente operacional não identificado.");
      const clienteRef = db.collection("clientes").doc(clienteId);
      const clienteSnap = await transaction.get(clienteRef);
      if (!clienteSnap.exists) throw new Error("Cliente operacional não encontrado.");
      const cliente = clienteSnap.data();
      validarTenant(cliente, tenantId, "Cliente");

      const valorAnteriorCentavos = pagamentoAnterior
        ? centavosDe(pagamentoAnterior, "valorCentavos", ["valorPago", "valorRecebido", "valor"])
        : 0;
      // Fallback local usa a mesma identidade do backend e nunca grava sobre
      // um lançamento truncado pertencente a outra parcela.
      const novaChaveLedger=lancamentoFinanceiroIdDeterministico({tipoLancamento:"PAGAMENTO",origemId:pagamentoId});
      const chavesLedger=[...new Set([novaChaveLedger,`lf_pagamento_${idSeguro(pagamentoId)}`])];
      const refsLedger=chavesLedger.map(id=>db.collection("lancamentos_financeiros").doc(id));
      const snapsLedger=await Promise.all(refsLedger.map(ref=>transaction.get(ref)));
      if(snapsLedger[0].exists&&texto(snapsLedger[0].data()?.origemId)!==pagamentoId)throw new Error("Chave contábil em conflito.");
      const matchesLedger=snapsLedger.map((snap,i)=>({snap,id:chavesLedger[i]})).filter(x=>x.snap.exists&&texto(x.snap.data()?.origemId)===pagamentoId);
      if(matchesLedger.length>1||Boolean(pagamentoAnterior)!==Boolean(matchesLedger.length))throw new Error("Pagamento e extrato não conciliados. Nenhum saldo foi alterado.");
      if(matchesLedger.length){
        const row=matchesLedger[0].snap.data();
        if(texto(row.clientePlataformaId)!==tenantId||texto(row.caixaId)!==caixaId||texto(row.vendedorAuthUid)!==uid||
          normalizarStatus(row.tipoLancamento)!=="PAGAMENTO"||normalizarStatus(row.natureza)!=="CREDITO"||
          normalizarStatus(row.statusLancamento)!=="CONFIRMADO"||centavosDe(row,"valorCentavos",["valor"])!==valorAnteriorCentavos)
          throw new Error("Pagamento e extrato divergentes. Nenhum saldo foi alterado.");
      }
      const chaveLedger=matchesLedger[0]?.id||novaChaveLedger;
      const saldoCaixaCentavos = centavosDe(
        caixa,
        "saldoAtualCentavos",
        ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]
      );
      const valorParcelaCentavos = centavosDe(parcela, "valorCentavos", ["valor", "valorPrevisto", "valorParcela"]);
      const valorPagoParcelaCentavos = centavosDe(parcela, "valorPagoCentavos", ["valorPago"]);
      const saldoVendaCentavos = centavosDe(venda, "saldoDevedorCentavos", ["saldoDevedor", "saldoAtual"]);
      const totalPagoVendaCentavos = centavosDe(venda, "totalPagoCentavos", ["totalPago"]);
      const saldoClienteCentavos = centavosDe(cliente, "saldoDevedorCentavos", ["saldoDevedor", "saldo"]);

      const calculo = calcularPagamento({
        valorNovoCentavos,
        valorAnteriorCentavos,
        saldoCaixaCentavos,
        valorParcelaCentavos,
        valorPagoParcelaCentavos,
        saldoVendaCentavos,
        totalPagoVendaCentavos,
        saldoClienteCentavos
      });

      // Retry, clique duplo ou segundo aparelho com o mesmo valor: nenhuma
      // escrita é necessária. Como o pagamento anterior foi criado na mesma
      // transação que os saldos, o estado já é consistente.
      if (pagamentoAnterior && calculo.deltaCentavos === 0) {
        return {
          pagamentoId,
          modo: "IDEMPOTENTE",
          valorAnteriorCentavos,
          valorNovoCentavos,
          deltaCentavos: 0,
          saldoCaixaCentavos,
          saldoVendaCentavos,
          saldoClienteCentavos,
          valorPagoParcelaCentavos,
          statusParcela: parcela.statusParcela || parcela.status || ""
        };
      }

      const statusParcela = statusParcelaAposPagamento(
        calculo.novoValorPagoParcelaCentavos,
        valorParcelaCentavos,
        parcela.dataVencimento || parcela.dataPrevista
      );
      const modo = pagamentoAnterior ? "CORRECAO" : "CRIACAO";
      const agoraLocal = entrada.criadoEmLocal || operacional.dataHoraSP();

      transaction.set(pagamentoRef, {
        operacaoId: pagamentoId,
        idempotencyKey: pagamentoId,
        clientePlataformaId: tenantId,
        caixaId,
        vendaId,
        parcelaId,
        clienteId,
        clienteNome: entrada.clienteNome || venda.clienteNome || cliente.nome || "",
        vendedorId: usuario.id || usuario.usuarioId || "",
        vendedorAuthUid: uid,
        vendedorUid: uid,
        uid,
        vendedorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        valorCentavos: valorNovoCentavos,
        valor: reais(valorNovoCentavos),
        valorPago: reais(valorNovoCentavos),
        valorRecebido: reais(valorNovoCentavos),
        valorAnteriorCentavos,
        deltaCentavos: calculo.deltaCentavos,
        observacao: entrada.observacao || "",
        status: "CONFIRMADO",
        syncStatus: "SINCRONIZADO",
        data: operacional.hojeSP(),
        dataOperacional: operacional.hojeSP(),
        criadoEmLocal: agoraLocal,
        criadoEm: pagamentoAnterior?.criadoEm || serverTimestamp(),
        atualizadoEm: serverTimestamp(),
        corrigido: modo === "CORRECAO",
        corrigidoEm: modo === "CORRECAO" ? serverTimestamp() : null
      }, { merge: true });
      setLancamentoFinanceiroNaTransacao(transaction, db, {
        lancamentoId: chaveLedger,
        tipoLancamento: "PAGAMENTO",
        natureza: "CREDITO",
        origem: "PAGAMENTO",
        origemId: pagamentoId,
        operacaoId: pagamentoId,
        clientePlataformaId: tenantId,
        caixaId,
        vendedorId: usuario.id || usuario.usuarioId || "",
        vendedorAuthUid: uid,
        equipeId: caixa.equipeId || "",
        valorCentavos: valorNovoCentavos,
        dataOperacional: operacional.hojeSP(),
        usuario,
        descricao: "Pagamento confirmado",
        metadados: { vendaId, parcelaId, modo }
      }, { caixa });

      const atualizacaoCaixa = {
        saldoAtualCentavos: calculo.novoSaldoCaixaCentavos,
        saldoAtual: reais(calculo.novoSaldoCaixaCentavos),
        valorAtual: reais(calculo.novoSaldoCaixaCentavos),
        ultimoPagamentoId: pagamentoId,
        atualizadoEm: serverTimestamp()
      };
      if ("caixaAtual" in caixa) {
        atualizacaoCaixa.caixaAtual = reais(calculo.novoSaldoCaixaCentavos);
      }
      if ("saldo" in caixa) {
        atualizacaoCaixa.saldo = reais(calculo.novoSaldoCaixaCentavos);
      }
      transaction.update(caixaRef, atualizacaoCaixa);

      transaction.update(parcelaRef, {
        valorCentavos: valorParcelaCentavos,
        valorPagoCentavos: calculo.novoValorPagoParcelaCentavos,
        valorPago: reais(calculo.novoValorPagoParcelaCentavos),
        saldoParcelaCentavos: Math.max(0, valorParcelaCentavos - calculo.novoValorPagoParcelaCentavos),
        saldoParcela: reais(Math.max(0, valorParcelaCentavos - calculo.novoValorPagoParcelaCentavos)),
        status: statusParcela,
        statusParcela,
        dataPagamento: statusParcela === "PAGA" ? operacional.hojeSP() : null,
        ultimoPagamentoId: pagamentoId,
        atualizadoEm: serverTimestamp()
      });

      const atualizacaoVenda = {
        saldoDevedorCentavos: calculo.novoSaldoVendaCentavos,
        saldoDevedor: reais(calculo.novoSaldoVendaCentavos),
        saldoAtual: reais(calculo.novoSaldoVendaCentavos),
        totalPagoCentavos: calculo.novoTotalPagoVendaCentavos,
        totalPago: reais(calculo.novoTotalPagoVendaCentavos),
        status: statusAtivoAnterior(venda.status, calculo.novoSaldoVendaCentavos, "ATIVA"),
        statusVenda: statusAtivoAnterior(
          venda.statusVenda || venda.status,
          calculo.novoSaldoVendaCentavos,
          "ATIVA"
        ),
        atualizadoEm: serverTimestamp()
      };
      const parcelaEraPaga = normalizarStatus(parcela.statusParcela || parcela.status) === "PAGA";
      const parcelaAgoraPaga = statusParcela === "PAGA";
      if (Number.isFinite(Number(venda.parcelasPagas)) && parcelaEraPaga !== parcelaAgoraPaga) {
        atualizacaoVenda.parcelasPagas = Math.max(
          0,
          Number(venda.parcelasPagas || 0) + (parcelaAgoraPaga ? 1 : -1)
        );
      }
      if (Number.isFinite(Number(venda.parcelasPendentes)) && parcelaEraPaga !== parcelaAgoraPaga) {
        atualizacaoVenda.parcelasPendentes = Math.max(
          0,
          Number(venda.parcelasPendentes || 0) + (parcelaAgoraPaga ? -1 : 1)
        );
      }
      transaction.update(vendaRef, atualizacaoVenda);

      transaction.update(clienteRef, {
        saldoDevedorCentavos: calculo.novoSaldoClienteCentavos,
        saldoDevedor: reais(calculo.novoSaldoClienteCentavos),
        saldo: reais(calculo.novoSaldoClienteCentavos),
        saldoAtual: reais(calculo.novoSaldoClienteCentavos),
        valorEmAberto: reais(calculo.novoSaldoClienteCentavos),
        status: calculo.novoSaldoClienteCentavos > 0 ? "ATIVO" : "INATIVO",
        statusCliente: calculo.novoSaldoClienteCentavos > 0 ? "ATIVO" : "INATIVO",
        possuiVendaAtiva: calculo.novoSaldoClienteCentavos > 0,
        vendaAtivaId: calculo.novoSaldoClienteCentavos > 0 ? texto(cliente.vendaAtivaId || vendaId) : "",
        atualizadoEm: serverTimestamp()
      });

      transaction.set(logRef, {
        tipoAcao: modo === "CORRECAO" ? "CORRIGIR_PAGAMENTO" : "REGISTRAR_PAGAMENTO",
        origem: entrada.origem || "vendedor",
        clientePlataformaId: tenantId,
        caixaId,
        vendaId,
        parcelaId,
        pagamentoId,
        clienteId,
        usuarioId: usuario.id || usuario.usuarioId || "",
        usuarioAuthUid: uid,
        usuarioNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        valorAnteriorCentavos,
        valorNovoCentavos,
        deltaCentavos: calculo.deltaCentavos,
        detalhe: modo === "CORRECAO"
          ? `Pagamento corrigido de ${operacional.centavosParaMoeda(valorAnteriorCentavos)} para ${operacional.centavosParaMoeda(valorNovoCentavos)}.`
          : `Pagamento registrado no valor de ${operacional.centavosParaMoeda(valorNovoCentavos)}.`,
        dataOperacional: operacional.hojeSP(),
        criadoEm: serverTimestamp()
      });

      return {
        pagamentoId,
        modo,
        valorAnteriorCentavos,
        valorNovoCentavos,
        deltaCentavos: calculo.deltaCentavos,
        saldoCaixaCentavos: calculo.novoSaldoCaixaCentavos,
        saldoVendaCentavos: calculo.novoSaldoVendaCentavos,
        saldoClienteCentavos: calculo.novoSaldoClienteCentavos,
        valorPagoParcelaCentavos: calculo.novoValorPagoParcelaCentavos,
        statusParcela
      };
    });
  }

  async function registrarLogBloqueioVenda({ db, tipoAcao, entrada, usuario, tenantId, caixaId, clienteId, detalhe }) {
    try {
      await db.collection("logs").doc().set({
        tipoAcao,
        origem: entrada?.origem || "vendedor",
        clientePlataformaId: tenantId || "",
        caixaId: caixaId || "",
        clienteId: clienteId || "",
        usuarioId: usuario?.id || usuario?.usuarioId || "",
        usuarioAuthUid: usuario?.authUid || usuario?.uid || "",
        usuarioNome: usuario?.nome || usuario?.nomeCompleto || usuario?.email || "",
        detalhe,
        dataOperacional: getOperacional().hojeSP(),
        criadoEm: serverTimestamp()
      });
    } catch (_) {}
  }

  async function registrarLogFechamentoBloqueado({ db, tipoAcao, entrada = {}, usuario = {}, detalhe = "" }) {
    try {
      await db.collection("logs").doc().set({
        tipoAcao,
        origem: entrada.origem || "fechamento_caixa",
        clientePlataformaId: entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId || "",
        caixaId: entrada.caixaId || "",
        usuarioId: usuario.id || usuario.usuarioId || "",
        usuarioAuthUid: usuario.authUid || usuario.uid || "",
        usuarioNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        detalhe,
        dataOperacional: getOperacional().hojeSP(),
        criadoEm: serverTimestamp()
      });
    } catch (_) {}
  }

  async function registrarVendaTransacional(entrada) {
    const db = getDb();
    const operacional = getOperacional();
    const usuario = entrada?.usuario || {};
    const tenantId = texto(
      entrada?.clientePlataformaId ||
      usuario.clientePlataformaId ||
      usuario.empresaId ||
      usuario.tenantId
    );
    const caixaId = texto(entrada?.caixaId);
    const clienteId = texto(entrada?.clienteOperacionalId || entrada?.clienteId);
    const uid = texto(usuario.authUid || usuario.uid);
    const operacaoId = texto(entrada?.operacaoId);
    if (!tenantId || !caixaId || !clienteId || !uid || !operacaoId) {
      throw new Error("Operação de venda incompleta ou sessão inválida.");
    }

    const valorEmprestadoCentavos = Number.isInteger(entrada?.valorEmprestadoCentavos)
      ? entrada.valorEmprestadoCentavos
      : operacional.moedaParaCentavos(entrada?.valorEmprestado ?? entrada?.valor);
    const valorTotalCentavos = Number.isInteger(entrada?.valorTotalCentavos)
      ? entrada.valorTotalCentavos
      : operacional.moedaParaCentavos(entrada?.valorTotalVenda ?? entrada?.total);
    const jurosValorCentavos = Number.isInteger(entrada?.jurosValorCentavos)
      ? entrada.jurosValorCentavos
      : Math.max(0, valorTotalCentavos - valorEmprestadoCentavos);
    const quantidadeParcelas = Math.round(Number(entrada?.quantidadeParcelas || entrada?.parcelas || 0));
    if (valorEmprestadoCentavos <= 0 || valorTotalCentavos <= 0) throw new Error("Valor da venda inválido.");
    if (quantidadeParcelas < 1 || quantidadeParcelas > 90) throw new Error("A quantidade de parcelas deve estar entre 1 e 90.");

    if (backendFinanceiroDisponivel()) {
      return chamarBackendFinanceiro("registrarVendaOperacional", {
        caixaId,
        clienteId,
        clienteOperacionalId: clienteId,
        clienteNome: entrada?.clienteNome,
        operacaoId,
        valorEmprestadoCentavos,
        valorTotalCentavos,
        taxaJuros: Number(entrada?.taxaJuros || 0),
        quantidadeParcelas,
        frequencia: entrada?.frequencia || "DIARIA",
        primeiraCobranca: entrada?.primeiraCobranca || entrada?.dataPrimeiraCobranca,
        tipoVenda: entrada?.tipoVenda || "NOVA",
        produtoId: texto(entrada?.produtoId),
        origem: entrada?.origem || "vendedor"
      });
    }

    if(texto(entrada?.produtoId)) throw new Error("O produto deve ser validado pelo servidor antes de registrar a venda.");
    const vendaId = vendaIdDeterministica({
      clientePlataformaId: tenantId,
      caixaId,
      clienteOperacionalId: clienteId,
      operacaoId
    });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const clienteRef = db.collection("clientes").doc(clienteId);
    const vendaRef = db.collection("vendas").doc(vendaId);
    const parcelas = calcularParcelasVenda({
      valorTotalCentavos,
      quantidadeParcelas,
      primeiraCobranca: entrada?.primeiraCobranca || entrada?.dataPrimeiraCobranca,
      frequencia: entrada?.frequencia
    });
    const parcelaRefs = parcelas.map(parcela =>
      db.collection("parcelas").doc(`${vendaId}_p${String(parcela.numeroParcela).padStart(3, "0")}`)
    );

    try {
      return await db.runTransaction(async transaction => {
        const [caixaSnap, clienteSnap, vendaSnap] = await Promise.all([
          transaction.get(caixaRef),
          transaction.get(clienteRef),
          transaction.get(vendaRef)
        ]);
        if (!caixaSnap.exists) {
          const erro = new Error("Caixa não encontrado.");
          erro.code = "ERRO_BLOQUEADO_CAIXA_FECHADO";
          throw erro;
        }
        if (!clienteSnap.exists) throw new Error("Cliente operacional não encontrado.");

        const caixa = caixaSnap.data();
        const cliente = clienteSnap.data();
        validarCaixaVenda(caixa, tenantId, usuario);
        validarTenant(cliente, tenantId, "Cliente");

        if (vendaSnap.exists) {
          const venda = vendaSnap.data();
          validarTenant(venda, tenantId, "Venda existente");
          if (texto(venda.operacaoId) !== operacaoId) throw new Error("Conflito no identificador determinístico da venda.");
          transaction.set(db.collection("logs").doc(), {
            tipoAcao: "VENDA_IDEMPOTENTE",
            origem: entrada.origem || "vendedor",
            clientePlataformaId: tenantId,
            vendaId,
            operacaoId,
            clienteId,
            caixaId,
            usuarioId: usuario.id || usuario.usuarioId || "",
            usuarioAuthUid: uid,
            usuarioNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
            detalhe: "Retry de venda já registrada; saldos preservados.",
            dataOperacional: operacional.hojeSP(),
            criadoEm: serverTimestamp()
          });
          return { vendaId, operacaoId, modo: "IDEMPOTENTE" };
        }

        const saldoClienteCentavos = saldoClienteParaBloqueioVenda(cliente);
        const novoSaldoClienteCentavos = saldoClienteCentavos + valorTotalCentavos;
        if (!Number.isSafeInteger(novoSaldoClienteCentavos)) throw new Error("Saldo consolidado da carteira inválido.");
        if (saldoClienteCentavos > 100) {
          const erro = new Error("Cliente possui saldo devedor acima de R$ 1. Nova venda bloqueada.");
          erro.code = "ERRO_BLOQUEADO_CLIENTE_ATIVO";
          throw erro;
        }

        const saldoCaixaCentavos = centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]);
        if (!Number.isSafeInteger(saldoCaixaCentavos) || saldoCaixaCentavos < valorEmprestadoCentavos)
          throw new Error("Saldo insuficiente no caixa. Registre e confirme um ingresso antes da venda.");
        const novoSaldoCaixaCentavos = saldoCaixaCentavos - valorEmprestadoCentavos;
        const vendedorNome = usuario.nome || usuario.nomeCompleto || usuario.email || "";
        const clienteNome = entrada.clienteNome || cliente.nome || cliente.nomeCompleto || cliente.apelido || "Cliente";
        const agoraLocal = entrada.criadoEmLocal || operacional.dataHoraSP();

        transaction.set(vendaRef, {
          ativo: true,
          excluido: false,
          operacaoId,
          idempotencyKey: vendaId,
          clienteId,
          clienteOperacionalId: clienteId,
          clienteNome,
          clientePlataformaId: tenantId,
          clientePlataformaNome: entrada.clientePlataformaNome || usuario.clientePlataformaNome || usuario.empresaNome || "",
          vendedorId: usuario.id || usuario.usuarioId || "",
          vendedorAuthUid: uid,
          vendedorUid: uid,
          vendedorNome,
          caixaId,
          tipoVenda: entrada.tipoVenda || "NOVA",
          valorEmprestadoCentavos,
          valorEmprestado: reais(valorEmprestadoCentavos),
          taxaJuros: Number(entrada.taxaJuros || 0),
          jurosValorCentavos,
          jurosValor: reais(jurosValorCentavos),
          valorTotalVendaCentavos: valorTotalCentavos,
          valorTotalVenda: reais(valorTotalCentavos),
          saldoDevedorCentavos: valorTotalCentavos,
          saldoDevedor: reais(valorTotalCentavos),
          saldoAtual: reais(valorTotalCentavos),
          totalPagoCentavos: 0,
          totalPago: 0,
          valorParcelaCentavos: parcelas[0]?.valorParcelaCentavos || 0,
          valorParcela: reais(parcelas[0]?.valorParcelaCentavos || 0),
          quantidadeParcelas,
          parcelasPagas: 0,
          parcelasPendentes: quantidadeParcelas,
          frequencia: entrada.frequencia || "DIARIA",
          dataPrimeiraCobranca: entrada.primeiraCobranca || entrada.dataPrimeiraCobranca,
          status: "ATIVA",
          statusVenda: "ATIVA",
          data: operacional.hojeSP(),
          dataVenda: operacional.hojeSP(),
          criadoEmLocal: agoraLocal,
          criadoEmTexto: new Date().toISOString(),
          criadoEm: serverTimestamp(),
          atualizadoEm: serverTimestamp()
        });

        parcelas.forEach((parcela, indice) => {
          transaction.set(parcelaRefs[indice], {
            ativo: true,
            excluido: false,
            clientePlataformaId: tenantId,
            vendaId,
            clienteId,
            clienteOperacionalId: clienteId,
            clienteNome,
            vendedorId: usuario.id || usuario.usuarioId || "",
            vendedorAuthUid: uid,
            vendedorUid: uid,
            vendedorNome,
            caixaId,
            numeroParcela: parcela.numeroParcela,
            totalParcelas: quantidadeParcelas,
            valorParcelaCentavos: parcela.valorParcelaCentavos,
            valorCentavos: parcela.valorParcelaCentavos,
            valor: parcela.valor,
            valorPrevisto: parcela.valor,
            valorPagoCentavos: 0,
            valorPago: 0,
            vencimento: parcela.vencimento,
            dataCobranca: parcela.dataCobranca,
            dataVencimento: parcela.vencimento,
            dataPrevista: parcela.dataCobranca,
            status: "PENDENTE",
            statusParcela: "PENDENTE",
            criadoEmLocal: agoraLocal,
            criadoEmTexto: new Date().toISOString(),
            criadoEm: serverTimestamp(),
            atualizadoEm: serverTimestamp()
          });
        });

        const atualizacaoCaixa = {
          saldoAtualCentavos: novoSaldoCaixaCentavos,
          saldoAtual: reais(novoSaldoCaixaCentavos),
          valorAtual: reais(novoSaldoCaixaCentavos),
          caixaAtual: reais(novoSaldoCaixaCentavos),
          caixaNegativo: novoSaldoCaixaCentavos < 0,
          ultimaVendaId: vendaId,
          atualizadoEm: serverTimestamp()
        };
        if ("saldo" in caixa) atualizacaoCaixa.saldo = reais(novoSaldoCaixaCentavos);
        transaction.update(caixaRef, atualizacaoCaixa);
        setLancamentoFinanceiroNaTransacao(transaction, db, {
          tipoLancamento: "VENDA",
          natureza: "DEBITO",
          origem: "VENDA",
          origemId: vendaId,
          operacaoId,
          clientePlataformaId: tenantId,
          caixaId,
          vendedorId: usuario.id || usuario.usuarioId || "",
          vendedorAuthUid: uid,
          equipeId: caixa.equipeId || "",
          valorCentavos: valorEmprestadoCentavos,
          dataOperacional: operacional.hojeSP(),
          usuario,
          descricao: `Venda criada para ${clienteNome}`,
          metadados: { clienteId, valorTotalCentavos, quantidadeParcelas }
        }, { caixa });

        transaction.update(clienteRef, {
          saldoDevedorCentavos: novoSaldoClienteCentavos,
          saldoDevedor: reais(novoSaldoClienteCentavos),
          saldo: reais(novoSaldoClienteCentavos),
          possuiVendaAtiva: true,
          vendaAtivaId: vendaId,
          status: "ATIVO",
          statusCliente: "ATIVO",
          ultimaVendaId: vendaId,
          ultimaVendaValorCentavos: valorTotalCentavos,
          ultimaVendaValor: reais(valorTotalCentavos),
          ultimoValorEmprestadoCentavos: valorEmprestadoCentavos,
          ultimoValorEmprestado: reais(valorEmprestadoCentavos),
          atualizadoEm: serverTimestamp()
        });

        transaction.set(db.collection("logs").doc(), {
          tipoAcao: "VENDA_CRIADA",
          origem: entrada.origem || "vendedor",
          clientePlataformaId: tenantId,
          vendaId,
          operacaoId,
          clienteId,
          caixaId,
          usuarioId: usuario.id || usuario.usuarioId || "",
          usuarioAuthUid: uid,
          usuarioNome: vendedorNome,
          valorEmprestadoCentavos,
          valorTotalCentavos,
          detalhe: `Venda criada para ${clienteNome} no valor total de ${operacional.centavosParaMoeda(valorTotalCentavos)}.`,
          dataOperacional: operacional.hojeSP(),
          criadoEm: serverTimestamp()
        });

        return {
          vendaId,
          operacaoId,
          modo: "CRIACAO",
          saldoCaixaCentavos: novoSaldoCaixaCentavos,
          saldoClienteCentavos: valorTotalCentavos,
          quantidadeParcelas
        };
      });
    } catch (erro) {
      if (erro?.code === "ERRO_BLOQUEADO_CAIXA_FECHADO") {
        await registrarLogBloqueioVenda({ db, tipoAcao: "VENDA_BLOQUEADA_CAIXA_FECHADO", entrada, usuario, tenantId, caixaId, clienteId, detalhe: erro.message });
      }
      if (erro?.code === "ERRO_BLOQUEADO_CLIENTE_ATIVO") {
        await registrarLogBloqueioVenda({ db, tipoAcao: "VENDA_BLOQUEADA_CLIENTE_ATIVO", entrada, usuario, tenantId, caixaId, clienteId, detalhe: erro.message });
      }
      throw erro;
    }
  }

  async function registrarAberturaCaixaTransacional(entrada = {}) {
    if (backendFinanceiroDisponivel()) return chamarBackendFinanceiro("abrirCaixaOperacional", entrada);
    exigirBackendFinanceiro();
    const db = getDb();
    const operacional = getOperacional();
    const usuario = entrada.usuario || {};
    const tenantId = texto(
      entrada.clientePlataformaId ||
      usuario.clientePlataformaId ||
      usuario.empresaId ||
      usuario.tenantId
    );
    const vendedor = entrada.vendedor || usuario;
    const vendedorId = texto(entrada.vendedorId || vendedor.id || vendedor.usuarioId);
    const vendedorUid = texto(entrada.vendedorAuthUid || vendedor.authUid || vendedor.uid || "");
    const dataOperacional = texto(entrada.dataOperacional || operacional.hojeSP());
    const operacaoId = texto(entrada.operacaoId || `abertura_${tenantId}_${vendedorId}_${dataOperacional}`);
    const valorInicialCentavos = Number.isInteger(entrada.valorInicialCentavos)
      ? entrada.valorInicialCentavos
      : operacional.moedaParaCentavos(entrada.valorInicial || 0);

    if (!tenantId || !vendedorId || !dataOperacional) {
      throw new Error("Dados obrigatórios ausentes para abertura de caixa.");
    }

    const caixaId = caixaIdDeterministico({ clientePlataformaId: tenantId, vendedorId, dataOperacional });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const abertosQuery = db.collection("caixas")
      .where("clientePlataformaId", "==", tenantId)
      .where("vendedorId", "==", vendedorId)
      .where("status", "in", ["ABERTO", "REABERTO"])
      .limit(20);
    const abertosReferencias = await referenciasDaConsulta(abertosQuery);

    return db.runTransaction(async transaction => {
      const [caixaSnap, abertos] = await Promise.all([
        transaction.get(caixaRef),
        lerReferenciasNaTransacao(transaction, abertosReferencias)
      ]);

      if (caixaSnap.exists) {
        const caixa = caixaSnap.data();
        validarTenant(caixa, tenantId, "Caixa");
        validarVendedorRegistro(caixa, { id: vendedorId, authUid: vendedorUid }, "Caixa");
        return { caixaId, operacaoId: caixa.operacaoId || operacaoId, modo: "IDEMPOTENTE", caixa: { id: caixaId, ...caixa } };
      }

      const abertosValidos = abertos.filter(c => c.excluido !== true && c.ativo !== false);
      const abertosHoje = abertosValidos.filter(c => texto(c.dataOperacional || c.dataCaixa || c.dataAbertura).slice(0, 10) === dataOperacional);
      const abertosAnteriores = abertosValidos.filter(c => texto(c.dataOperacional || c.dataCaixa || c.dataAbertura).slice(0, 10) && texto(c.dataOperacional || c.dataCaixa || c.dataAbertura).slice(0, 10) !== dataOperacional);

      if (abertosValidos.length > 1) {
        const erro = new Error("Existem múltiplos caixas abertos para este vendedor. Solicite regularização.");
        erro.code = "ERRO_MULTIPLOS_CAIXAS_ABERTOS";
        throw erro;
      }
      if (abertosHoje.length === 1) {
        return { caixaId: abertosHoje[0].id, operacaoId: abertosHoje[0].operacaoId || operacaoId, modo: "IDEMPOTENTE", caixa: abertosHoje[0] };
      }
      if (abertosAnteriores.length) {
        const erro = new Error("Existe caixa anterior aberto. Solicite fechamento ou regularização antes de abrir novo caixa.");
        erro.code = "ERRO_CAIXA_ANTERIOR_ABERTO";
        throw erro;
      }

      const agoraLocal = entrada.criadoEmLocal || operacional.dataHoraSP();
      const caixa = {
        operacaoId,
        idempotencyKey: caixaId,
        clientePlataformaId: tenantId,
        clientePlataformaNome: entrada.clientePlataformaNome || usuario.clientePlataformaNome || usuario.empresaNome || "",
        vendedorId,
        vendedorAuthUid: vendedorUid,
        vendedorUid,
        vendedorNome: entrada.vendedorNome || vendedor.nome || vendedor.nomeCompleto || vendedor.email || "",
        equipeId: entrada.equipeId || vendedor.equipeId || "",
        equipeNome: entrada.equipeNome || vendedor.equipeNome || "",
        dataOperacional,
        dataCaixa: dataOperacional,
        dataAbertura: dataOperacional,
        status: "ABERTO",
        ativo: true,
        excluido: false,
        valorInicialCentavos,
        saldoInicialCentavos: valorInicialCentavos,
        saldoAtualCentavos: valorInicialCentavos,
        valorInicial: reais(valorInicialCentavos),
        saldoInicial: reais(valorInicialCentavos),
        saldoAtual: reais(valorInicialCentavos),
        valorAtual: reais(valorInicialCentavos),
        caixaAtual: reais(valorInicialCentavos),
        abertoPor: entrada.abertoPor || usuario.id || usuario.usuarioId || "",
        abertoPorId: entrada.abertoPorId || usuario.id || usuario.usuarioId || "",
        abertoPorUid: usuario.authUid || usuario.uid || "",
        abertoPorNome: entrada.abertoPorNome || usuario.nome || usuario.nomeCompleto || usuario.email || "",
        observacao: entrada.observacao || "",
        criadoEmLocal: agoraLocal,
        criadoEmTexto: agoraLocal,
        abertoEmTexto: agoraLocal,
        criadoEm: serverTimestamp(),
        abertoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      };

      transaction.set(caixaRef, caixa);
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "CAIXA_ABERTO",
        origem: entrada.origem || "caixas",
        clientePlataformaId: tenantId,
        caixaId,
        operacaoId,
        vendedorId,
        usuarioId: usuario.id || usuario.usuarioId || "",
        usuarioAuthUid: usuario.authUid || usuario.uid || "",
        usuarioNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        valorInicialCentavos,
        dataOperacional,
        criadoEm: serverTimestamp()
      });

      return { caixaId, operacaoId, modo: "CRIACAO", caixa: { id: caixaId, ...caixa } };
    });
  }

  function statusConfirmadoCaixa(valor) {
    return ["CONFIRMADO", "CONFIRMADA", "ATIVO", "ATIVA", "APROVADO", "APROVADA"].includes(normalizarStatus(valor));
  }

  function statusAprovadoCaixa(valor) {
    return ["APROVADO", "APROVADA"].includes(normalizarStatus(valor));
  }

  async function listarPorCaixa(db, colecao, caixaId, clientePlataformaId, limite = 5000) {
    const tenantId = texto(clientePlataformaId);
    if (!tenantId) {
      const erro = new Error(`Tenant obrigatório para consultar ${colecao} no fechamento.`);
      erro.code = "ERRO_TENANT_FECHAMENTO";
      throw erro;
    }
    const encontrados = [];
    // Não mascara falhas de índice/permissão com varredura de toda a empresa.
    // Caixa canônico e tenant são filtros obrigatórios da consulta.
    const snap = await db.collection(colecao)
      .where("clientePlataformaId", "==", tenantId)
      .where("caixaId", "==", caixaId)
      .limit(limite + 1).get();
    snap.forEach(doc => {
      const dados = doc.data();
      if (texto(dados.clientePlataformaId) !== tenantId || texto(dados.caixaId) !== caixaId)
        throw new Error("Registro com vínculo de caixa ou empresa inconsistente.");
      encontrados.push({ ...dados, id: doc.id });
    });
    if (encontrados.length > limite) throw new Error("Consulta excede o limite de conferência; totais parciais bloqueados.");
    return encontrados.filter(item => item.excluido !== true);
  }

  function tipoMovimentoCaixa(item = {}) {
    return normalizarStatus(item.tipo || item.tipoSolicitacao || item.categoriaTipo || "");
  }

  function valorMovimentoCentavos(item = {}) {
    return centavosDe(item, "valorCentavos", ["valor", "valorPago", "valorRecebido", "valorTotal"]);
  }

  function dataOperacionalRegistro(item = {}) {
    return texto(
      item.dataOperacional ||
      item.data ||
      item.dataVenda ||
      item.dataPagamento ||
      item.dataVencimento ||
      item.dataPrevista ||
      item.dataCobranca ||
      item.criadoEmTexto
    ).slice(0, 10);
  }

  function statusVendaAberta(item = {}) {
    const status = normalizarStatus(item.statusVenda || item.status || item.situacao || "");
    return !["CANCELADO", "CANCELADA", "EXCLUIDO", "EXCLUIDA"].includes(status);
  }

  async function prepararSnapshotFechamentoCaixa(entrada = {}) {
    if (backendFinanceiroDisponivel()) return chamarBackendFinanceiro("conferirCaixaOperacional", { caixaId: entrada.caixaId });
    exigirBackendFinanceiro();
    const db = entrada.db || getDb();
    const operacional = getOperacional();
    const caixaId = texto(entrada.caixaId);
    if (!caixaId) throw new Error("Caixa obrigatório para fechamento.");

    const caixaSnap = await db.collection("caixas").doc(caixaId).get();
    if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
    const caixa = { id: caixaSnap.id || caixaId, ...caixaSnap.data() };
    const tenantId = texto(entrada.clientePlataformaId || caixa.clientePlataformaId || caixa.tenantId || caixa.empresaId);
    if (!tenantId) throw new Error("Caixa sem tenant válido para fechamento.");
    const dataOperacional = texto(entrada.dataOperacional || caixa.dataOperacional || caixa.dataCaixa || caixa.dataAbertura || operacional.hojeSP()).slice(0, 10);

    const [vendas, pagamentos, solicitacoes, parcelas, historicos] = await Promise.all([
      listarPorCaixa(db, "vendas", caixaId, tenantId),
      listarPorCaixa(db, "pagamentos", caixaId, tenantId),
      listarPorCaixa(db, "solicitacoes", caixaId, tenantId),
      listarPorCaixa(db, "parcelas", caixaId, tenantId),
      listarPorCaixa(db, "historicoCobrancas", caixaId, tenantId)
    ]);

    const vendasValidas = vendas.filter(statusVendaAberta);
    const pagamentosConfirmados = pagamentos.filter(p => statusConfirmadoCaixa(p.status || p.statusPagamento || "CONFIRMADO"));
    const movimentosAprovados = solicitacoes.filter(s => statusAprovadoCaixa(s.status || s.statusSolicitacao));
    const gastosConfirmados = solicitacoes.filter(s => {
      const tipo = tipoMovimentoCaixa(s);
      return ["GASTO", "DESPESA"].includes(tipo) && statusConfirmadoCaixa(s.status || "CONFIRMADO");
    });

    const soma = lista => lista.reduce((total, item) => total + valorMovimentoCentavos(item), 0);
    const porTipo = (...tipos) => movimentosAprovados.filter(s => tipos.includes(tipoMovimentoCaixa(s)));
    const totalIngressosCentavos = soma(porTipo("INGRESSO"));
    const totalRetiradasCentavos = soma(porTipo("RETIRADA", "RETIRO"));
    const totalGastosCentavos = soma(gastosConfirmados);
    const totalRecolhimentosCentavos = soma(porTipo("RECOLHIMENTO", "RECOLHIDO"));
    const totalAjustesCentavos = soma(porTipo("AJUSTE"));
    const totalVendasCentavos = vendasValidas.reduce((total, venda) =>
      total + centavosDe(venda, "valorEmprestadoCentavos", ["valorEmprestado", "valor", "valorVenda"]), 0);
    const totalPagamentosCentavos = soma(pagamentosConfirmados);
    const caixaInicialCentavos = centavosDe(caixa, "saldoInicialCentavos", ["valorInicial", "caixaInicial", "saldoInicial", "valorAbertura"]);
    const carteiraInicialCentavos = centavosDe(caixa, "carteiraInicialCentavos", ["carteiraInicial", "carteiraAbertura", "carteiraInicialValor"]);
    const carteiraFinalCentavos = vendasValidas.reduce((total, venda) =>
      total + centavosDe(venda, "saldoDevedorCentavos", ["saldoDevedor", "saldoAtual", "valorAberto"]), 0);

    const caixaFinalEsperadoCentavos =
      caixaInicialCentavos +
      totalPagamentosCentavos +
      totalIngressosCentavos -
      totalVendasCentavos -
      totalGastosCentavos -
      totalRetiradasCentavos -
      totalRecolhimentosCentavos +
      totalAjustesCentavos;

    const parcelasPrevistas = parcelas.filter(p => {
      const data = dataOperacionalRegistro(p);
      return !data || data <= dataOperacional;
    });
    const totalPagas = parcelasPrevistas.filter(p =>
      ["PAGA", "QUITADA"].includes(normalizarStatus(p.statusParcela || p.status)) ||
      centavosDe(p, "valorPagoCentavos", ["valorPago"]) > 0
    ).length;
    const naoPagamentos = historicos.filter(h => {
      const tipo = normalizarStatus(h.tipo || h.tipoHistorico || h.acao || "");
      return tipo === "NAO_PAGAMENTO" && h.cancelado !== true && h.excluido !== true;
    });
    const totalNaoPagas = naoPagamentos.length;

    return {
      versaoCalculo: "fechamento_caixa_v1",
      caixa,
      dataOperacional,
      caixaInicialCentavos,
      caixaFinalEsperadoCentavos,
      carteiraInicialCentavos,
      carteiraFinalCentavos,
      totalVendasCentavos,
      totalPagamentosCentavos,
      totalIngressosCentavos,
      totalGastosCentavos,
      totalRetiradasCentavos,
      totalRecolhimentosCentavos,
      totalAjustesCentavos,
      totalCobrancas: parcelasPrevistas.length,
      totalVisitadas: Math.min(parcelasPrevistas.length, totalPagas + totalNaoPagas),
      totalPagas,
      totalNaoPagas,
      pendenciasCobranca: Math.max(0, parcelasPrevistas.length - totalPagas - totalNaoPagas),
      pagamentosPendentes: pagamentos.filter(p => ["PENDENTE", "SINCRONIZANDO", "ERRO_BLOQUEADO_CAIXA_FECHADO"].includes(normalizarStatus(p.statusSync || p.status))).length,
      vendasIds: vendasValidas.map(v => v.id).filter(Boolean).slice(0, 500),
      pagamentosIds: pagamentosConfirmados.map(p => p.id).filter(Boolean).slice(0, 500)
    };
  }

  function fechamentoIdDeterministico(caixaId) {
    const id = texto(caixaId);
    if (!id || id.includes("/")) throw new Error("Caixa inválido para fechamento determinístico.");
    return `fechamento_${id}`;
  }

  async function registrarFechamentoCaixaTransacional(entrada = {}) {
    if (backendFinanceiroDisponivel()) {
      if (entrada.filaOfflinePendente || entrada.operacaoLocalSincronizando) {
        throw new Error("Sincronize as operações locais antes do fechamento.");
      }
      const snapshot = entrada.snapshot || await prepararSnapshotFechamentoCaixa(entrada);
      const valor = entrada.valorInformadoCentavos !== undefined
        ? entrada.valorInformadoCentavos
        : getOperacional().moedaParaCentavos(entrada.valorInformado || entrada.valorReal || 0);
      return chamarBackendFinanceiro("fecharCaixaOperacional", {
        caixaId: entrada.caixaId,
        conferenciaId: snapshot.conferenciaId,
        valorInformadoCentavos: valor,
        justificativa: entrada.justificativa || entrada.observacao || "",
        encerramentoGerencial: entrada.encerramentoGerencial === true
      });
    }
    exigirBackendFinanceiro();
    const db = getDb();
    const operacional = getOperacional();
    const usuario = entrada.usuario || {};
    const caixaId = texto(entrada.caixaId);
    const tenantId = texto(entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId);
    const vendedorId = texto(entrada.vendedorId || usuario.id || usuario.usuarioId);
    const uid = texto(entrada.vendedorAuthUid || usuario.authUid || usuario.uid || "");
    const valorInformadoCentavos = Number.isInteger(entrada.valorInformadoCentavos)
      ? entrada.valorInformadoCentavos
      : operacional.moedaParaCentavos(entrada.valorInformado || entrada.valorReal || 0);
    const justificativa = texto(entrada.justificativa || entrada.observacao || "");
    const fechamentoId = fechamentoIdDeterministico(caixaId);
    const snapshot = entrada.snapshot || await prepararSnapshotFechamentoCaixa({ ...entrada, db });

    if (entrada.filaOfflinePendente) {
      const erro = new Error(`Existem ${entrada.filaOfflinePendente} operações offline pendentes para este caixa.`);
      erro.code = "ERRO_FILA_OFFLINE_PENDENTE";
      await registrarLogFechamentoBloqueado({ db, tipoAcao: "CAIXA_FECHAMENTO_BLOQUEADO_FILA_OFFLINE", entrada, usuario, detalhe: erro.message });
      throw erro;
    }
    if (entrada.operacaoLocalSincronizando) {
      const erro = new Error("Existe operação local sincronizando para este caixa.");
      erro.code = "ERRO_FILA_OFFLINE_PENDENTE";
      await registrarLogFechamentoBloqueado({ db, tipoAcao: "CAIXA_FECHAMENTO_BLOQUEADO_FILA_OFFLINE", entrada, usuario, detalhe: erro.message });
      throw erro;
    }
    if (snapshot.pagamentosPendentes > 0) {
      const erro = new Error("Existe pagamento pendente ou bloqueado aguardando regularização.");
      erro.code = "ERRO_FECHAMENTO_PAGAMENTO_PENDENTE";
      await registrarLogFechamentoBloqueado({ db, tipoAcao: "CAIXA_FECHAMENTO_BLOQUEADO_PENDENCIAS", entrada, usuario, detalhe: erro.message });
      throw erro;
    }
    if (snapshot.pendenciasCobranca > 0 && entrada.ignorarPendencias !== true) {
      const erro = new Error(`Existem ${snapshot.pendenciasCobranca} cobranças previstas sem situação registrada.`);
      erro.code = "ERRO_FECHAMENTO_PENDENCIAS";
      await registrarLogFechamentoBloqueado({ db, tipoAcao: "CAIXA_FECHAMENTO_BLOQUEADO_PENDENCIAS", entrada, usuario, detalhe: erro.message });
      throw erro;
    }

    const diferencaCentavos = valorInformadoCentavos - snapshot.caixaFinalEsperadoCentavos;
    const statusFechamento = diferencaCentavos === 0 ? "FECHADO" : "DIVERGENTE";
    if (statusFechamento === "DIVERGENTE" && !justificativa && entrada.exigirJustificativaDivergencia !== false) {
      throw new Error("Informe justificativa para fechamento divergente.");
    }

    const caixaRef = db.collection("caixas").doc(caixaId);
    const fechamentoRef = db.collection("fechamentos_caixa").doc(fechamentoId);
    const abertosQuery = db.collection("caixas")
      .where("clientePlataformaId", "==", tenantId || snapshot.caixa.clientePlataformaId || "")
      .where("vendedorId", "==", vendedorId || snapshot.caixa.vendedorId || "")
      .where("status", "in", ["ABERTO", "REABERTO"])
      .limit(20);
    const abertosReferencias = await referenciasDaConsulta(abertosQuery);

    return db.runTransaction(async transaction => {
      const [caixaSnap, fechamentoSnap, abertos] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(fechamentoRef),
        lerReferenciasNaTransacao(transaction, abertosReferencias)
      ]);
      if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");

      const fechamentoExistente = fechamentoSnap.exists ? (fechamentoSnap.data() || {}) : null;
      const caixa = caixaSnap.data();
      validarTenant(caixa, tenantId || caixa.clientePlataformaId, "Caixa");
      validarVendedorRegistro(caixa, { id: vendedorId || caixa.vendedorId, authUid: uid || caixa.vendedorAuthUid }, "Caixa");
      if (texto(caixaId) !== texto(snapshot.caixa.id)) throw new Error("Snapshot de fechamento não pertence ao caixa atual.");
      if (fechamentoExistente && !resourceFallbackFechamentoReaberto(fechamentoExistente)) {
        return { fechamentoId, caixaId, modo: "IDEMPOTENTE", statusFechamento: fechamentoExistente.statusFechamento || fechamentoExistente.status || "", fechamento: fechamentoExistente };
      }
      const statusCaixa = normalizarStatus(caixa.status);
      if (!["ABERTO", "REABERTO"].includes(statusCaixa)) throw new Error("Caixa já está fechado ou não está aberto.");

      const abertosValidos = abertos.filter(c => c.excluido !== true && c.ativo !== false);
      if (abertosValidos.length > 1) {
        const erro = new Error("Existem múltiplos caixas abertos para este vendedor. Regularize antes de fechar.");
        erro.code = "ERRO_MULTIPLOS_CAIXAS_ABERTOS";
        throw erro;
      }

      const agoraLocal = entrada.fechadoEmLocal || operacional.dataHoraSP();
      const payload = {
        fechamentoId,
        caixaId,
        clientePlataformaId: tenantId || caixa.clientePlataformaId || "",
        vendedorId: vendedorId || caixa.vendedorId || "",
        vendedorAuthUid: uid || caixa.vendedorAuthUid || caixa.vendedorUid || "",
        vendedorNome: caixa.vendedorNome || entrada.vendedorNome || "",
        equipeId: caixa.equipeId || "",
        equipeNome: caixa.equipeNome || "",
        dataOperacional: snapshot.dataOperacional,
        caixaInicialCentavos: snapshot.caixaInicialCentavos,
        caixaFinalEsperadoCentavos: snapshot.caixaFinalEsperadoCentavos,
        caixaFinalInformadoCentavos: valorInformadoCentavos,
        valorEsperadoCentavos: snapshot.caixaFinalEsperadoCentavos,
        valorInformadoCentavos,
        diferencaCentavos,
        carteiraInicialCentavos: snapshot.carteiraInicialCentavos,
        carteiraFinalCentavos: snapshot.carteiraFinalCentavos,
        totalVendasCentavos: snapshot.totalVendasCentavos,
        totalPagamentosCentavos: snapshot.totalPagamentosCentavos,
        totalIngressosCentavos: snapshot.totalIngressosCentavos,
        totalGastosCentavos: snapshot.totalGastosCentavos,
        totalRetiradasCentavos: snapshot.totalRetiradasCentavos,
        totalRecolhimentosCentavos: snapshot.totalRecolhimentosCentavos,
        totalAjustesCentavos: snapshot.totalAjustesCentavos,
        totalCobrancas: snapshot.totalCobrancas,
        totalVisitadas: snapshot.totalVisitadas,
        totalPagas: snapshot.totalPagas,
        totalNaoPagas: snapshot.totalNaoPagas,
        statusFechamento,
        status: statusFechamento,
        justificativa,
        observacao: justificativa,
        conferidoPor: usuario.id || usuario.usuarioId || "",
        conferidoPorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        conferidoEmLocal: agoraLocal,
        conferidoEm: serverTimestamp(),
        fechadoPor: usuario.id || usuario.usuarioId || "",
        fechadoPorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        fechadoEmTexto: agoraLocal,
        fechadoEm: serverTimestamp(),
        versaoCalculo: snapshot.versaoCalculo,
        snapshotAuditoria: snapshot,
        criadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      };

      const refechamento = fechamentoExistente && resourceFallbackFechamentoReaberto(fechamentoExistente);
      transaction.set(fechamentoRef, {
        ...payload,
        modo: refechamento ? "REFECHAMENTO" : "CRIACAO",
        totalReaberturas: Math.max(Number(fechamentoExistente?.totalReaberturas || 0), Number(payload.totalReaberturas || 0))
      }, { merge: refechamento });
      if (refechamento) {
        transaction.set(db.collection("historico_fechamentos_caixa").doc(idSeguroOperacao("fechamento", caixaId, entrada.operacaoId || agoraLocal)), {
          ...payload,
          modo: "REFECHAMENTO",
          fechamentoId,
          caixaId,
          fechamentoAnterior: fechamentoExistente || {},
          statusAnterior: "REABERTO",
          statusNovo: statusFechamento,
          autorId: usuario.id || usuario.usuarioId || "",
          autorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
          dataHora: agoraLocal,
          criadoEm: serverTimestamp()
        });
      }
      transaction.update(caixaRef, {
        status: statusFechamento,
        ativo: false,
        fechado: true,
        fechamentoId,
        valorCalculadoFechamentoCentavos: snapshot.caixaFinalEsperadoCentavos,
        valorCalculadoFechamento: reais(snapshot.caixaFinalEsperadoCentavos),
        valorFisicoFechamentoCentavos: valorInformadoCentavos,
        valorFisicoFechamento: reais(valorInformadoCentavos),
        valorRealFechamentoCentavos: valorInformadoCentavos,
        valorRealFechamento: reais(valorInformadoCentavos),
        divergenciaFechamentoCentavos: diferencaCentavos,
        divergenciaFechamento: reais(diferencaCentavos),
        fechamentoDivergente: statusFechamento === "DIVERGENTE",
        observacaoFechamento: justificativa,
        fechadoPorId: usuario.id || usuario.usuarioId || "",
        fechadoPorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        fechadoEmTexto: agoraLocal,
        fechadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: statusFechamento === "DIVERGENTE" ? "CAIXA_FECHAMENTO_DIVERGENTE" : "CAIXA_FECHADO",
        origem: entrada.origem || "fechamento_caixa",
        clientePlataformaId: tenantId || caixa.clientePlataformaId || "",
        caixaId,
        fechamentoId,
        usuarioId: usuario.id || usuario.usuarioId || "",
        usuarioAuthUid: usuario.authUid || usuario.uid || "",
        usuarioNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        valorEsperadoCentavos: snapshot.caixaFinalEsperadoCentavos,
        valorInformadoCentavos,
        diferencaCentavos,
        statusFechamento,
        dataOperacional: snapshot.dataOperacional,
        criadoEm: serverTimestamp()
      });

      return { fechamentoId, caixaId, modo: "CRIACAO", statusFechamento, diferencaCentavos, snapshot: payload };
    });
  }

  function resourceFallbackFechamentoReaberto(fechamento = {}) {
    return fechamento.reaberto === true || texto(fechamento.reaberturaId || fechamento.motivoReabertura || fechamento.reabertoEm || fechamento.reabertoEmTexto) !== "";
  }

  async function reconciliarCaixaSomenteLeitura(caixaId) {
    const db = getDb();
    const fechamentoId = fechamentoIdDeterministico(caixaId);
    const [caixaSnap, fechamentoSnap, snapshot] = await Promise.all([
      db.collection("caixas").doc(caixaId).get(),
      db.collection("fechamentos_caixa").doc(fechamentoId).get(),
      prepararSnapshotFechamentoCaixa({ caixaId, ignorarPendencias: true })
    ]);
    const divergencias = [];
    if (!caixaSnap.exists) divergencias.push({ tipo: "CAIXA_AUSENTE", detalhe: "Caixa não encontrado." });
    if (!fechamentoSnap.exists) divergencias.push({ tipo: "FECHAMENTO_AUSENTE", detalhe: "Fechamento não encontrado." });
    if (fechamentoSnap.exists) {
      const fechamento = fechamentoSnap.data();
      const esperado = centavosDe(fechamento, "caixaFinalEsperadoCentavos", ["valorCalculadoFechamento", "valorEsperado"]);
      if (esperado !== snapshot.caixaFinalEsperadoCentavos) {
        divergencias.push({
          tipo: "CAIXA_ESPERADO_DIVERGENTE",
          fechamentoCentavos: esperado,
          recomputadoCentavos: snapshot.caixaFinalEsperadoCentavos
        });
      }
      ["totalVendasCentavos", "totalPagamentosCentavos", "totalIngressosCentavos", "totalGastosCentavos", "totalRetiradasCentavos"].forEach(campo => {
        if (Math.round(Number(fechamento[campo] || 0)) !== Math.round(Number(snapshot[campo] || 0))) {
          divergencias.push({ tipo: "TOTAL_DIVERGENTE", campo, fechamentoCentavos: fechamento[campo] || 0, recomputadoCentavos: snapshot[campo] || 0 });
        }
      });
    }
    return { caixaId, fechamentoId, divergencias, snapshot };
  }

  function lancamentoPorOrigem(lancamentos, tipo, origemId) {
    const tipoNorm = normalizarStatus(tipo);
    const origemTexto = texto(origemId);
    return lancamentos.filter(l =>
      normalizarStatus(l.tipoLancamento) === tipoNorm &&
      texto(l.origemId) === origemTexto &&
      l.excluido !== true &&
      ["CONFIRMADO", "CONFIRMADA", "APROVADO", "APROVADA", "ATIVO", "ATIVA"].includes(normalizarStatus(l.statusLancamento || "CONFIRMADO"))
    );
  }

  function valorHistoricoOpcional(registro, camposCentavos, camposReais) {
    for (const campo of camposCentavos) {
      if (Number.isSafeInteger(registro?.[campo])) return registro[campo];
    }
    for (const campo of camposReais) {
      const valor = registro?.[campo];
      const moeda = typeof valor === "string" && valor.trim().replace(/^R\$\s*/, "");
      if (typeof valor === "number" && Number.isFinite(valor)) {
        const centavos = Math.round(valor * 100);
        if (Number.isSafeInteger(centavos)) return centavos;
      }
      if (moeda && /^-?(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(moeda)) {
        const decimal = moeda.includes(",") ? moeda.replace(/\./g, "").replace(",", ".") : moeda;
        const [inteiro, fracao = ""] = decimal.replace(/^-/, "").split(".");
        const centavos = (Number(inteiro) * 100 + Number(fracao.padEnd(2, "0"))) * (decimal.startsWith("-") ? -1 : 1);
        if (Number.isSafeInteger(centavos)) return centavos;
      }
    }
    return null;
  }

  const tiposMovimentacaoDiretaCaixa = new Set(["INGRESSO", "GASTO", "RETIRADA"]);

  function candidatoMovimentacaoDireta(lancamento) {
    const tipo = normalizarStatus(lancamento.tipoLancamento);
    return tiposMovimentacaoDiretaCaixa.has(tipo) &&
      normalizarStatus(lancamento.origem) === tipo && !texto(lancamento.metadados?.solicitacaoId) &&
      normalizarStatus(lancamento.statusLancamento) === "CONFIRMADO" &&
      !!texto(lancamento.origemId) && texto(lancamento.operacaoId) === texto(lancamento.origemId) &&
      !!texto(lancamento.criadoPorId) && !!texto(lancamento.categoriaId) &&
      Number.isSafeInteger(lancamento.valorCentavos) && lancamento.valorCentavos > 0 &&
      normalizarStatus(lancamento.natureza) === (tipo === "INGRESSO" ? "CREDITO" : "DEBITO");
  }

  async function consultarTrilhaMovimentacaoDireta(db, tenantId, caixaId) {
    const snap = await db.collection("logs")
      .where("clientePlataformaId", "==", tenantId)
      .where("caixaId", "==", caixaId)
      .where("tipoAcao", "==", "LANCAMENTO_FINANCEIRO_CRIADO")
      .limit(501).get();
    const porLancamento = new Map();
    if (snap.size > 500) throw new Error("Trilha de movimentações excede o limite da conferência.");
    snap.forEach(doc => {
      const l = doc.data();
      if (texto(l.clientePlataformaId) !== tenantId || texto(l.caixaId) !== caixaId ||
          l.tipoAcao !== "LANCAMENTO_FINANCEIRO_CRIADO" || l.excluido === true || !texto(l.lancamentoId)) return;
      const chave = texto(l.lancamentoId);
      const anteriores = porLancamento.get(chave) || [];
      anteriores.push(l);
      porLancamento.set(chave, anteriores);
    });
    return porLancamento;
  }

  function trilhaDiretaConfere(lancamento, registros = []) {
    if (registros.length !== 1) return false;
    const evento = registros[0];
    const tipo = normalizarStatus(lancamento.tipoLancamento);
    const valor = lancamento.valorCentavos;
    const inicio = evento.saldoAntesCentavos, fim = evento.saldoDepoisCentavos;
    const a = lancamento.criadoEm, b = evento.criadoEm;
    // A mesma operação em caixa emite o lançamento e seu evento na mesma transação.
    return normalizarStatus(evento.tipoLancamento) === tipo &&
      texto(evento.usuarioAuthUid) === texto(lancamento.criadoPorId) &&
      evento.valorCentavos === valor &&
      Number.isSafeInteger(inicio) && Number.isSafeInteger(fim) &&
      fim - inicio === (tipo === "INGRESSO" ? valor : -valor) &&
      Number.isInteger(a?.seconds) && Number.isInteger(a?.nanoseconds) &&
      a.seconds === b?.seconds && a.nanoseconds === b?.nanoseconds;
  }

  // Uma correção de destino não é um novo aporte: o crédito depende da trilha
  // vinculada ao estorno e ao ingresso original em outro caixa da mesma empresa.
  function candidatoIngressoCorrigido(l) {
    const m = l.metadados || {};
    const correcao = texto(m.correcaoDestinoId);
    const hash = /^correcao_destino_ingresso_([0-9a-f]{32})$/.exec(correcao)?.[1];
    const idSeguro = id => typeof id === "string" && id.length > 0 && id.length <= 1500 && !id.includes("/") && id !== "." && id !== "..";
    return !!hash && candidatoMovimentacaoDireta(l) &&
      l.tipoLancamento === "INGRESSO" && l.criadoPorCargo === "MASTER_LOCAL" &&
      l.origemId === correcao && l.operacaoId === correcao &&
      l.lancamentoId === "lf_ingresso_corrigido_" + hash &&
      texto(l.id || l.lancamentoId) === l.lancamentoId &&
      idSeguro(m.lancamentoOriginalId) && idSeguro(m.caixaOrigem) &&
      m.caixaOrigem !== l.caixaId && m.lancamentoOriginalId !== l.lancamentoId;
  }

  async function trilhaIngressoCorrigidoConfere(db, tenantId, caixaId, l) {
    const m = l.metadados, id = m.correcaoDestinoId;
    const estornoId = "lf_estorno_" + id.slice("correcao_destino_ingresso_".length);
    const [evento, original, estorno] = await Promise.all([
      db.collection("logs").doc(id).get(),
      db.collection("lancamentos_financeiros").doc(m.lancamentoOriginalId).get(),
      db.collection("lancamentos_financeiros").doc(estornoId).get()
    ]);
    if (![evento, original, estorno].every(s => s.exists)) return false;
    const e = evento.data(), o = original.data(), r = estorno.data();
    const v = l.valorCentavos, data = l.dataOperacional, autor = l.criadoPorId;
    const mesmoInstante = t => Number.isInteger(l.criadoEm?.seconds) &&
      Number.isInteger(l.criadoEm?.nanoseconds) &&
      t?.seconds === l.criadoEm.seconds && t?.nanoseconds === l.criadoEm.nanoseconds;
    const mesmoEvento = x => x.clientePlataformaId === tenantId && x.excluido !== true &&
      x.valorCentavos === v && x.dataOperacional === data;
    return l.clientePlataformaId === tenantId && l.caixaId === caixaId &&
      [e, o, r].every(mesmoEvento) &&
      e.tipoAcao === "CORRECAO_DESTINO_INGRESSO" && e.correcaoId === id &&
      e.originalId === m.lancamentoOriginalId && e.estornoId === estornoId &&
      e.lancamentoCorrigidoId === l.lancamentoId && e.caixaOrigem === m.caixaOrigem &&
      e.caixaDestino === caixaId && e.usuarioAuthUid === autor && !!texto(e.motivo) &&
      [e.origemAntesCentavos, e.origemDepoisCentavos, e.destinoAntesCentavos, e.destinoDepoisCentavos].every(Number.isSafeInteger) &&
      e.origemAntesCentavos - e.origemDepoisCentavos === v &&
      e.destinoDepoisCentavos - e.destinoAntesCentavos === v &&
      mesmoInstante(e.criadoEm) &&
      o.caixaId === m.caixaOrigem && o.tipoLancamento === "INGRESSO" &&
      o.natureza === "CREDITO" && o.origem === "INGRESSO" &&
      o.statusLancamento === "ESTORNADO" && o.criadoPorCargo === "MASTER_LOCAL" &&
      o.estornoId === estornoId && o.correcaoDestinoId === id &&
      o.lancamentoCorrigidoId === l.lancamentoId && o.estornadoPorId === autor &&
      mesmoInstante(o.estornadoEm) &&
      r.lancamentoId === estornoId && r.caixaId === m.caixaOrigem &&
      r.tipoLancamento === "ESTORNO" && r.natureza === "DEBITO" &&
      r.origem === "ESTORNO" && r.statusLancamento === "CONFIRMADO" &&
      r.origemId === m.lancamentoOriginalId && r.reversaoDeId === m.lancamentoOriginalId &&
      r.operacaoId === id && r.metadados?.correcaoDestinoId === id &&
      r.metadados?.lancamentoOriginalId === m.lancamentoOriginalId &&
      r.criadoPorId === autor && r.criadoPorCargo === "MASTER_LOCAL" && mesmoInstante(r.criadoEm);
  }

  async function reconciliarLedgerCaixaSomenteLeitura(caixaId, opcoes = {}) {
    const db = opcoes.db || getDb();
    const caixaSnap = await db.collection("caixas").doc(texto(caixaId)).get();
    if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
    const caixa = { id: caixaId, ...caixaSnap.data() };
    const tenantId = texto(caixa.clientePlataformaId || caixa.tenantId || caixa.empresaId || "");
    if (!tenantId) throw new Error("Caixa sem empresa identificada.");
    if (opcoes.clientePlataformaId) validarTenant(caixa, opcoes.clientePlataformaId, "Caixa");
    const caixaEncerrado = ["FECHADO", "FECHADA", "DIVERGENTE"].includes(normalizarStatus(caixa.status || caixa.statusCaixa));
    const fechamentoId = fechamentoIdDeterministico(caixaId);
    const [snapshotAtual, saldoLedger, vendas, pagamentos, solicitacoes, fechamentoSnap, lancamentosCaixa] = await Promise.all([
      // Histórico deve refletir o fechamento original, não a carteira atual do vendedor.
      caixaEncerrado ? null : prepararSnapshotFechamentoCaixa({ caixaId, db, clientePlataformaId: tenantId, ignorarPendencias: true }),
      calcularSaldoLedgerCaixa(caixaId, { db, clientePlataformaId: tenantId }),
      listarPorCaixa(db, "vendas", caixaId, tenantId),
      listarPorCaixa(db, "pagamentos", caixaId, tenantId),
      listarPorCaixa(db, "solicitacoes", caixaId, tenantId),
      db.collection("fechamentos_caixa").doc(fechamentoId).get(),
      listarPorCaixa(db, "lancamentos_financeiros", caixaId, tenantId)
    ]);
    const lancamentos = saldoLedger.lancamentos.length ? saldoLedger.lancamentos : lancamentosCaixa;
    const divergencias = [];
    const adicionar = (tipo, detalhe = {}) => divergencias.push({ tipo, ...detalhe });
    const ativos = l => l.excluido !== true &&
      ["CONFIRMADO", "CONFIRMADA", "APROVADO", "APROVADA", "ATIVO", "ATIVA"].includes(normalizarStatus(l.statusLancamento || "CONFIRMADO"));
    const porId = new Map();
    const porOrigem = new Map();
    lancamentos.filter(l => ["PENDENTE", "SINCRONIZANDO", "ERRO"].includes(normalizarStatus(l.statusLancamento)))
      .forEach(l => adicionar("LANCAMENTO_PENDENTE", { lancamentoId: l.id || l.lancamentoId }));
    lancamentos.filter(ativos).forEach(l => {
      const id = l.id || l.lancamentoId;
      if (porId.has(id)) adicionar("LANCAMENTO_DUPLICADO", { lancamentoId: id });
      porId.set(id, l);
      const chave = JSON.stringify([normalizarStatus(l.tipoLancamento), texto(l.origemId)]);
      if (texto(l.origemId)) {
        if (porOrigem.has(chave)) adicionar("ORIGEM_COM_MULTIPLOS_LANCAMENTOS", { origemId: l.origemId, tipoLancamento: l.tipoLancamento });
        porOrigem.set(chave, l);
      }
    });
    const conferirOrigem = (registro, tipo, valor, natureza, campo) => {
      const encontrados = lancamentoPorOrigem(lancamentos, tipo, registro.id);
      if (encontrados.length && (encontrados.length !== 1 || encontrados.some(l =>
        centavosDe(l, "valorCentavos", ["valor"]) !== valor || (natureza && normalizarStatus(l.natureza) !== natureza)))) {
        adicionar(tipo + "_LANCAMENTO_DIVERGENTE", { [campo]: registro.id });
      }
      return encontrados.length;
    };

    vendas.filter(statusVendaAberta).forEach(v => {
      if (!conferirOrigem(v, "VENDA", centavosDe(v, "valorEmprestadoCentavos", ["valorEmprestado", "valor", "valorVenda"]), "DEBITO", "vendaId")) adicionar("VENDA_SEM_LANCAMENTO", { vendaId: v.id });
    });
    pagamentos.filter(p => statusConfirmadoCaixa(p.status || p.statusPagamento || "CONFIRMADO")).forEach(p => {
      if (!conferirOrigem(p, "PAGAMENTO", centavosDe(p, "valorCentavos", ["valorPago", "valorRecebido", "valor"]), "CREDITO", "pagamentoId")) adicionar("PAGAMENTO_SEM_CREDITO", { pagamentoId: p.id });
    });
    solicitacoes.filter(s => statusAprovadoCaixa(s.status || s.statusSolicitacao) || statusConfirmadoCaixa(s.status)).forEach(s => {
      const tipo = tipoMovimentoCaixa(s);
      const tipoLancamento = tipo.includes("INGRESSO") ? "INGRESSO"
        : tipo.includes("GASTO") || tipo.includes("DESPESA") ? "GASTO"
        : tipo.includes("RETIRADA") || tipo.includes("RETIRO") ? "RETIRADA"
        : tipo.includes("RECOLH") ? "RECOLHIMENTO"
        : tipo.includes("AJUSTE") ? "AJUSTE"
        : "";
      const natureza = tipoLancamento === "INGRESSO" ? "CREDITO" : tipoLancamento === "AJUSTE" ? normalizarStatus(s.natureza) : "DEBITO";
      if (tipoLancamento && !conferirOrigem(s, tipoLancamento, centavosDe(s, "valorCentavos", ["valor", "valorSolicitado", "valorAprovado"]), natureza, "solicitacaoId")) {
        adicionar("ORIGEM_SEM_LANCAMENTO", { origem: "SOLICITACAO", solicitacaoId: s.id, tipoLancamento });
      }
    });
    const solicitacoesIds = new Set(solicitacoes.map(s => texto(s.id)));
    const candidatosCorrigidos = new Set(lancamentos.filter(l => ativos(l) && candidatoIngressoCorrigido(l)));
    const correcoesComprovadas = new Set(), correcoesIndisponiveis = new Set();
    // Leituras pontuais e limitadas, sem ampliação de permissões.
    for (const l of candidatosCorrigidos) {
      try {
        if (await trilhaIngressoCorrigidoConfere(db, tenantId, texto(caixaId), l)) correcoesComprovadas.add(l);
      } catch (_) {
        correcoesIndisponiveis.add(l);
      }
    }
    const candidatosDiretos = new Set(lancamentos.filter(l => ativos(l) &&
      !l.metadados?.correcaoDestinoId && candidatoMovimentacaoDireta(l) && !solicitacoesIds.has(texto(l.origemId))));
    let trilhaDireta = new Map();
    let trilhaIndisponivel = false;
    if (candidatosDiretos.size) {
      try {
        trilhaDireta = await consultarTrilhaMovimentacaoDireta(db, tenantId, texto(caixaId));
      } catch (_) {
        // Falha, permissão ou limite nunca equivalem a comprovante.
        trilhaIndisponivel = true;
      }
    }
    const estornosPorOrigem = new Set();
    lancamentos.filter(ativos).forEach(l => {
      if (["VENDA", "PAGAMENTO", "INGRESSO", "GASTO", "RETIRADA"].includes(normalizarStatus(l.tipoLancamento))) {
        const origemId = texto(l.origemId);
        const colecao = normalizarStatus(l.tipoLancamento) === "VENDA" ? vendas
          : normalizarStatus(l.tipoLancamento) === "PAGAMENTO" ? pagamentos
          : solicitacoes;
        if (origemId && !colecao.some(item => texto(item.id) === origemId)) {
          const lancamentoId = texto(l.id || l.lancamentoId);
          const candidatoDireto = candidatosDiretos.has(l);
          // Fluxo direto comprovado por sua trilha: não se espera uma solicitação.
          if (!correcoesComprovadas.has(l) && !(candidatoDireto && trilhaDiretaConfere(l, trilhaDireta.get(lancamentoId)))) {
            const motivo = (candidatoDireto && trilhaIndisponivel) || correcoesIndisponiveis.has(l)
              ? "ORIGEM_DIRETA_NAO_VERIFICADA" : "LANCAMENTO_SEM_ORIGEM";
            adicionar(motivo, { lancamentoId, tipoLancamento: l.tipoLancamento, origemId });
          }
        }
      }
      if (normalizarStatus(l.tipoLancamento) === "ESTORNO") {
        const original = lancamentos.find(row => texto(row.id || row.lancamentoId) === texto(l.reversaoDeId));
        if (!texto(l.reversaoDeId) || !original) adicionar("ESTORNO_ORFAO", { lancamentoId: l.id || l.lancamentoId });
        else {
          if (estornosPorOrigem.has(l.reversaoDeId) ||
            centavosDe(l, "valorCentavos", ["valor"]) !== centavosDe(original, "valorCentavos", ["valor"]) ||
            !["CREDITO", "DEBITO"].includes(normalizarStatus(original.natureza)) ||
            normalizarStatus(l.natureza) === normalizarStatus(original.natureza) ||
            (original.estornoId && original.estornoId !== (l.id || l.lancamentoId))) {
            adicionar("ESTORNO_INCONSISTENTE", { lancamentoId: l.id || l.lancamentoId });
          }
          estornosPorOrigem.add(l.reversaoDeId);
        }
      }
    });
    const saldoCaixaCentavos = caixaEncerrado
      ? valorHistoricoOpcional(caixa, ["saldoAtualCentavos"], ["saldoAtual", "valorAtual", "caixaAtual"])
      : centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual"]);
    if (saldoCaixaCentavos === null) {
      adicionar("SALDO_CAIXA_HISTORICO_AUSENTE", { caixaId });
    } else if (saldoLedger.saldoLedgerCentavos !== saldoCaixaCentavos) {
      adicionar("CAIXA_DIFERENTE_DO_LEDGER", { caixaCentavos: saldoCaixaCentavos, ledgerCentavos: saldoLedger.saldoLedgerCentavos });
    }
    if (snapshotAtual && saldoLedger.saldoLedgerCentavos !== snapshotAtual.caixaFinalEsperadoCentavos) {
      adicionar("LEDGER_DIFERENTE_DO_SNAPSHOT", { ledgerCentavos: saldoLedger.saldoLedgerCentavos, snapshotCentavos: snapshotAtual.caixaFinalEsperadoCentavos });
    }
    const fechamento = fechamentoSnap.exists ? fechamentoSnap.data() : null;
    if (fechamento) {
      validarTenant(fechamento, tenantId, "Fechamento");
      if (fechamento.caixaId && texto(fechamento.caixaId) !== texto(caixaId)) {
        throw new Error("Fechamento não pertence ao caixa consultado.");
      }
    }
    const esperadoFechamento = valorHistoricoOpcional(fechamento,
      ["caixaFinalEsperadoCentavos", "valorEsperadoCentavos"], ["valorEsperado", "valorCalculadoFechamento"]);
    const informadoFechamento = valorHistoricoOpcional(fechamento,
      ["caixaFinalInformadoCentavos", "valorInformadoCentavos"], ["valorInformado", "valorConferido"]);
    let situacaoDiferenca = null;
    if (caixaEncerrado) {
      if (!fechamento) adicionar("FECHAMENTO_HISTORICO_AUSENTE", { fechamentoId });
      else if (esperadoFechamento === null || informadoFechamento === null) {
        adicionar("FECHAMENTO_HISTORICO_INCOMPLETO", { fechamentoId });
      } else {
        const diferenca = informadoFechamento - esperadoFechamento;
        situacaoDiferenca = "SEM_DIFERENCA";
        if (diferenca !== 0) {
          const tratamento = fechamento.tratamentoDivergencia;
          const aceites = lancamentoPorOrigem(lancamentos, "DIVERGENCIA_ACEITA", fechamentoId);
          const comprovada = tratamento?.decisao === "ACEITAR_DIVERGENCIA" &&
            tratamento.statusTratamento === "ACEITA" && !!texto(tratamento.justificativa) &&
            aceites.length === 1 &&
            ["CONFIRMADO", "CONFIRMADA"].includes(normalizarStatus(aceites[0].statusLancamento)) &&
            normalizarStatus(aceites[0].natureza) === (diferenca > 0 ? "CREDITO" : "DEBITO") &&
            valorHistoricoOpcional(aceites[0], ["valorCentavos"], ["valor"]) === Math.abs(diferenca);
          situacaoDiferenca = comprovada ? "ACEITA_COMPROVADA" : "SEM_COMPROVACAO";
          if (!comprovada) adicionar("DIFERENCA_HISTORICA_SEM_COMPROVACAO", {
            fechamentoId, diferencaCentavos: diferenca
          });
        }
      }
    }
    if (fechamento) {
      if (esperadoFechamento !== null && esperadoFechamento !== saldoLedger.saldoLedgerCentavos) {
        adicionar("FECHAMENTO_DIFERENTE_DO_LEDGER", { fechamentoCentavos: esperadoFechamento, ledgerCentavos: saldoLedger.saldoLedgerCentavos });
      }
      if (fechamento.divergenciaAceita === true || fechamento.tratamentoDivergencia?.decisao === "ACEITAR_DIVERGENCIA") {
        if (!lancamentoPorOrigem(lancamentos, "DIVERGENCIA_ACEITA", fechamentoId).length) {
          adicionar("DIVERGENCIA_ACEITA_SEM_LANCAMENTO", { fechamentoId });
        }
      }
    }
    lancamentos.filter(l => normalizarStatus(l.tipoLancamento) === "REGULARIZACAO").forEach(l => {
      if (!texto(l.origemId) && !texto(l.metadados?.fechamentoId)) adicionar("REGULARIZACAO_INCONSISTENTE", { lancamentoId: l.id || l.lancamentoId });
    });
    return {
      caixaId,
      fechamentoId,
      saldoCaixaCentavos,
      saldoLedger,
      snapshot: caixaEncerrado
        ? (fechamento ? { caixaFinalEsperadoCentavos: esperadoFechamento } : null)
        : snapshotAtual,
      fechamentoHistorico: caixaEncerrado ? {
        saldoEsperadoCentavos: esperadoFechamento, saldoInformadoCentavos: informadoFechamento, situacaoDiferenca
      } : null,
      divergencias,
      lancamentos
    };
  }

  async function mapearLancamentosLegadosSomenteLeitura(opcoes = {}) {
    const db = opcoes.db || getDb();
    const caixaId = texto(opcoes.caixaId || "");
    let tenantId = texto(opcoes.clientePlataformaId || "");
    if (caixaId && !tenantId) {
      const caixaSnap = await db.collection("caixas").doc(caixaId).get();
      tenantId = caixaSnap.exists
        ? texto(caixaSnap.data()?.clientePlataformaId || caixaSnap.data()?.tenantId || caixaSnap.data()?.empresaId)
        : "";
    }
    const origem = caixaId ? async col => listarPorCaixa(db, col, caixaId, tenantId) : async col => {
      const lista = [];
      const snap = tenantId
        ? await db.collection(col).where("clientePlataformaId", "==", tenantId).limit(opcoes.limite || 5000).get()
        : await db.collection(col).limit(opcoes.limite || 5000).get();
      snap.forEach(doc => lista.push({ id: doc.id, ...doc.data() }));
      return lista;
    };
    const [vendas, pagamentos, solicitacoes, lancamentos] = await Promise.all([
      origem("vendas"),
      origem("pagamentos"),
      origem("solicitacoes"),
      origem("lancamentos_financeiros")
    ]);
    const ausentes = [];
    vendas.filter(statusVendaAberta).forEach(v => {
      if (!lancamentoPorOrigem(lancamentos, "VENDA", v.id).length) ausentes.push({ tipo: "VENDA", origemId: v.id, caixaId: v.caixaId || caixaId });
    });
    pagamentos.filter(p => statusConfirmadoCaixa(p.status || p.statusPagamento || "CONFIRMADO")).forEach(p => {
      if (!lancamentoPorOrigem(lancamentos, "PAGAMENTO", p.id).length) ausentes.push({ tipo: "PAGAMENTO", origemId: p.id, caixaId: p.caixaId || caixaId });
    });
    solicitacoes.filter(s => statusAprovadoCaixa(s.status || s.statusSolicitacao) || statusConfirmadoCaixa(s.status)).forEach(s => {
      const tipo = tipoMovimentoCaixa(s);
      const tipoLancamento = tipo.includes("INGRESSO") ? "INGRESSO"
        : tipo.includes("GASTO") || tipo.includes("DESPESA") ? "GASTO"
        : tipo.includes("RETIRADA") || tipo.includes("RETIRO") ? "RETIRADA"
        : tipo.includes("RECOLH") ? "RECOLHIMENTO"
        : tipo.includes("AJUSTE") ? "AJUSTE"
        : "";
      if (tipoLancamento && !lancamentoPorOrigem(lancamentos, tipoLancamento, s.id).length) {
        ausentes.push({ tipo: tipoLancamento, origemId: s.id, caixaId: s.caixaId || caixaId });
      }
    });
    return { caixaId, clientePlataformaId: tenantId, ausentes, totalAusentes: ausentes.length, migracaoAutomatica: false };
  }

  function perfilAcessoCaixa(usuario = {}) {
    const acesso = window.IntegroOperacional?.normalizarAcessoUsuario?.(usuario) || {};
    const tipo = normalizarStatus(usuario.tipoUsuario || usuario.tipo || usuario.role || usuario.perfil || "");
    const cargo = normalizarStatus(acesso.cargoChave || usuario.cargoChave || usuario.cargo || usuario.cargoNome || "");
    return {
      isMasterGlobal: acesso.isMasterGlobal || tipo === "MASTER_GLOBAL",
      isMasterLocal: acesso.isMasterLocal || tipo === "MASTER_LOCAL",
      isSupervisor: acesso.isSupervisor || cargo === "SUPERVISOR" || tipo === "SUPERVISOR",
      isVendedor: acesso.isVendedor || cargo === "VENDEDOR" || tipo === "VENDEDOR"
    };
  }

  function usuarioTemPermissaoCaixa(usuario, permissao, contexto = {}) {
    const perfil = perfilAcessoCaixa(usuario);
    if (perfil.isMasterGlobal || perfil.isMasterLocal) return true;
    if (usuario?.permissoes?.caixas?.[permissao] === true) return true;
    if (usuario?.permissoesCargo?.caixas?.[permissao] === true) return true;
    if (window.IntegroOperacional?.temPermissao) {
      return window.IntegroOperacional.temPermissao(usuario, `caixas.${permissao}`, contexto);
    }
    return false;
  }

  function supervisorNoEscopoCaixa(usuario = {}, caixa = {}) {
    const equipeCaixa = texto(caixa.equipeId || caixa.equipeUid || caixa.unidadeId || "");
    if (!equipeCaixa) return true;
    const equipes = [
      usuario.equipeId,
      usuario.equipeUid,
      ...(Array.isArray(usuario.equipesIds) ? usuario.equipesIds : []),
      ...(Array.isArray(usuario.equipeIds) ? usuario.equipeIds : [])
    ].filter(Boolean).map(String);
    return equipes.includes(equipeCaixa);
  }

  function validarPermissaoGestaoCaixa(usuario, caixa, permissao, entrada = {}) {
    const perfil = perfilAcessoCaixa(usuario);
    if (perfil.isVendedor && idsUsuario(usuario).includes(texto(caixa.vendedorId || caixa.usuarioId))) {
      throw new Error("Vendedor não pode reabrir ou tratar o próprio caixa.");
    }
    if (perfil.isMasterGlobal || perfil.isMasterLocal) return true;
    if (perfil.isSupervisor) {
      if (!usuarioTemPermissaoCaixa(usuario, permissao, { clientePlataformaId: caixa.clientePlataformaId, equipeId: caixa.equipeId })) {
        throw new Error("Supervisor sem permissão para esta operação de caixa.");
      }
      if (!supervisorNoEscopoCaixa(usuario, caixa) && entrada.permissaoAdministrativa !== true) {
        throw new Error("Supervisor fora do escopo da equipe do caixa.");
      }
      return true;
    }
    if (usuarioTemPermissaoCaixa(usuario, permissao, { clientePlataformaId: caixa.clientePlataformaId, equipeId: caixa.equipeId })) return true;
    throw new Error("Usuário sem permissão para esta operação de caixa.");
  }

  function idSeguroOperacao(prefixo, caixaId, operacaoId) {
    const op = texto(operacaoId || `${prefixo}_${caixaId}_${getOperacional().hojeSP()}`)
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .slice(0, 500);
    return `${prefixo}_${texto(caixaId)}_${op}`;
  }

  function eventoHistoricoCaixaId(caixaId, operacaoId) {
    return idSeguroOperacao("hist", caixaId, operacaoId);
  }

  async function registrarReaberturaCaixaTransacional(entrada = {}) {
    if (backendFinanceiroDisponivel()) {
      return chamarBackendFinanceiro("reabrirCaixaOperacional", {
        ...entrada,
        operacaoId: entrada.operacaoId || window.crypto?.randomUUID?.() || ("reabertura_" + Date.now() + "_" + Math.random().toString(36).slice(2))
      });
    }
    exigirBackendFinanceiro();
    const db = getDb();
    const operacional = getOperacional();
    const usuario = entrada.usuario || {};
    const caixaId = texto(entrada.caixaId);
    const motivo = texto(entrada.motivo || entrada.justificativa);
    const operacaoId = texto(entrada.operacaoId || `reabertura_${caixaId}_${usuario.id || usuario.usuarioId || usuario.uid || ""}_${operacional.hojeSP()}`);
    if (!caixaId) throw new Error("Caixa obrigatório para reabertura.");
    if (!motivo) throw new Error("Motivo obrigatório para reabertura.");

    const fechamentoId = fechamentoIdDeterministico(caixaId);
    const reaberturaId = idSeguroOperacao("reabertura", caixaId, operacaoId);
    const historicoId = eventoHistoricoCaixaId(caixaId, operacaoId);
    const caixaRef = db.collection("caixas").doc(caixaId);
    const fechamentoRef = db.collection("fechamentos_caixa").doc(fechamentoId);
    const reaberturaRef = db.collection("reaberturas_caixa").doc(reaberturaId);
    const historicoRef = db.collection("historico_estados_caixa").doc(historicoId);

    return db.runTransaction(async transaction => {
      const [caixaSnap, fechamentoSnap, reaberturaSnap] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(fechamentoRef),
        transaction.get(reaberturaRef)
      ]);
      if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
      const caixa = { id: caixaId, ...caixaSnap.data() };
      if (reaberturaSnap.exists) {
        return { modo: "IDEMPOTENTE", caixaId, fechamentoId, reaberturaId, statusNovo: reaberturaSnap.data().statusNovo };
      }

      validarTenant(caixa, entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId || caixa.clientePlataformaId, "Caixa");
      validarPermissaoGestaoCaixa(usuario, caixa, caixa.status === "DIVERGENTE" ? "podeReabrirCaixaDivergente" : "podeReabrirCaixa", entrada);

      const statusAnterior = normalizarStatus(caixa.status);
      if (["ABERTO", "REABERTO"].includes(statusAnterior)) {
        return { modo: "JA_ABERTO", caixaId, fechamentoId, reaberturaId: "", statusNovo: statusAnterior };
      }
      if (!["FECHADO", "FECHADA", "DIVERGENTE"].includes(statusAnterior)) {
        throw new Error("Caixa deve estar FECHADO ou DIVERGENTE para reabertura.");
      }
      if (!fechamentoSnap.exists) throw new Error("Fechamento determinístico não encontrado para este caixa.");
      const fechamento = fechamentoSnap.data();

      const posterioresQuery = db.collection("caixas")
        .where("clientePlataformaId", "==", caixa.clientePlataformaId || "")
        .where("vendedorId", "==", caixa.vendedorId || "")
        .limit(100);
      const posterioresSnap = await transaction.get(posterioresQuery);
      const dataCaixa = texto(caixa.dataOperacional || caixa.dataCaixa || caixa.dataAbertura).slice(0, 10);
      const posteriores = [];
      posterioresSnap.forEach(doc => posteriores.push({ id: doc.id, ...doc.data() }));
      const caixaPosterior = posteriores.find(c => {
        if (c.id === caixaId || c.excluido === true) return false;
        const data = texto(c.dataOperacional || c.dataCaixa || c.dataAbertura).slice(0, 10);
        const status = normalizarStatus(c.status);
        if (!dataCaixa || !data || data <= dataCaixa) return false;
        return ["ABERTO", "REABERTO", "FECHADO", "DIVERGENTE"].includes(status);
      });
      if (caixaPosterior && entrada.permissaoAdministrativa !== true) {
        throw new Error("Não é permitido reabrir caixa antigo com caixa posterior existente.");
      }

      const statusNovo = "REABERTO";
      const agoraLocal = entrada.reabertoEmLocal || operacional.dataHoraSP();
      const snapshotAnterior = { caixa, fechamento };
      const payload = {
        caixaId,
        fechamentoId,
        reaberturaId,
        clientePlataformaId: caixa.clientePlataformaId || "",
        vendedorId: caixa.vendedorId || "",
        equipeId: caixa.equipeId || "",
        statusAnterior,
        statusNovo,
        motivo,
        reabertoPorId: usuario.id || usuario.usuarioId || "",
        reabertoPorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        reabertoPorCargo: usuario.cargoChave || usuario.cargo || usuario.cargoNome || usuario.tipoUsuario || "",
        reabertoEmLocal: agoraLocal,
        reabertoEm: serverTimestamp(),
        snapshotAnterior,
        versao: Math.round(Number(fechamento.totalReaberturas || 0)) + 1,
        operacaoId,
        criadoEm: serverTimestamp()
      };

      transaction.set(reaberturaRef, payload);
      transaction.set(historicoRef, {
        caixaId,
        clientePlataformaId: caixa.clientePlataformaId || "",
        statusAnterior,
        statusNovo,
        motivo,
        autorId: payload.reabertoPorId,
        autorNome: payload.reabertoPorNome,
        dataHora: agoraLocal,
        criadoEm: serverTimestamp(),
        origem: entrada.origem || "reabertura_caixa",
        fechamentoId,
        reaberturaId,
        operacaoId,
        snapshotResumo: {
          caixaId,
          statusAnterior,
          valorRealFechamentoCentavos: fechamento.valorInformadoCentavos || fechamento.caixaFinalInformadoCentavos || 0,
          diferencaCentavos: fechamento.diferencaCentavos || 0
        }
      });
      transaction.update(caixaRef, {
        status: statusNovo,
        ativo: true,
        fechado: false,
        reaberto: true,
        ultimoStatusAnterior: statusAnterior,
        motivoReabertura: motivo,
        ultimaReaberturaId: reaberturaId,
        reabertoEmTexto: agoraLocal,
        reabertoEm: serverTimestamp(),
        reabertoPor: payload.reabertoPorId,
        reabertoPorNome: payload.reabertoPorNome,
        atualizadoEm: serverTimestamp()
      });
      transaction.update(fechamentoRef, {
        reaberto: true,
        reaberturaId,
        motivoReabertura: motivo,
        reabertoPorId: payload.reabertoPorId,
        reabertoPorNome: payload.reabertoPorNome,
        reabertoEm: serverTimestamp(),
        totalReaberturas: payload.versao,
        atualizadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "CAIXA_REABERTO",
        origem: entrada.origem || "reabertura_caixa",
        clientePlataformaId: caixa.clientePlataformaId || "",
        caixaId,
        fechamentoId,
        reaberturaId,
        usuarioId: payload.reabertoPorId,
        usuarioNome: payload.reabertoPorNome,
        statusAnterior,
        statusNovo,
        motivo,
        criadoEm: serverTimestamp()
      });

      return { modo: "CRIACAO", caixaId, fechamentoId, reaberturaId, statusAnterior, statusNovo };
    });
  }

  async function registrarTratamentoDivergenciaCaixa(entrada = {}) {
    if(backendFinanceiroDisponivel())return chamarBackendFinanceiro("tratarDivergenciaCaixaOperacional",{
       caixaId:entrada.caixaId,decisao:entrada.decisao,justificativa:entrada.justificativa||entrada.motivo,
       operacaoId:entrada.operacaoId||("tratamento_"+entrada.caixaId+"_"+entrada.decisao),valorCentavos:entrada.valorCentavos,natureza:entrada.natureza
    });
    exigirBackendFinanceiro();
    const db = getDb();
    const usuario = entrada.usuario || {};
    const caixaId = texto(entrada.caixaId);
    const decisao = normalizarStatus(entrada.decisao);
    const justificativa = texto(entrada.justificativa || entrada.motivo);
    const operacaoId = texto(entrada.operacaoId || `tratamento_${caixaId}_${decisao}_${usuario.id || usuario.usuarioId || usuario.uid || ""}`);
    if (!["ACEITAR_DIVERGENCIA", "SOLICITAR_REGULARIZACAO", "REABRIR_CAIXA"].includes(decisao)) {
      throw new Error("Decisão de divergência inválida.");
    }
    if (!justificativa) throw new Error("Justificativa obrigatória para tratar divergência.");
    if (decisao === "REABRIR_CAIXA") {
      return registrarReaberturaCaixaTransacional({ ...entrada, motivo: justificativa, operacaoId });
    }

    const fechamentoId = fechamentoIdDeterministico(caixaId);
    const tratamentoId = idSeguroOperacao("tratamento", caixaId, operacaoId);
    const caixaRef = db.collection("caixas").doc(caixaId);
    const fechamentoRef = db.collection("fechamentos_caixa").doc(fechamentoId);
    const tratamentoRef = db.collection("tratamentos_divergencia_caixa").doc(tratamentoId);
    const historicoRef = db.collection("historico_estados_caixa").doc(eventoHistoricoCaixaId(caixaId, operacaoId));

    return db.runTransaction(async transaction => {
      const [caixaSnap, fechamentoSnap, tratamentoSnap] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(fechamentoRef),
        transaction.get(tratamentoRef)
      ]);
      if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
      if (!fechamentoSnap.exists) throw new Error("Fechamento não encontrado.");
      if (tratamentoSnap.exists) return { modo: "IDEMPOTENTE", caixaId, fechamentoId, tratamentoId, decisao };

      const caixa = { id: caixaId, ...caixaSnap.data() };
      const fechamento = fechamentoSnap.data();
      validarTenant(caixa, entrada.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId || caixa.clientePlataformaId, "Caixa");
      validarPermissaoGestaoCaixa(usuario, caixa, decisao === "ACEITAR_DIVERGENCIA" ? "podeAceitarDivergencia" : "podeSolicitarRegularizacaoCaixa", entrada);
      if (normalizarStatus(caixa.status) !== "DIVERGENTE") throw new Error("Caixa deve estar DIVERGENTE para tratamento.");
      if (fechamento.tratamentoDivergencia?.statusTratamento && entrada.permitirTratamentoDuplicado !== true) {
        throw new Error("Divergência já possui tratamento registrado.");
      }

      const statusTratamento = decisao === "ACEITAR_DIVERGENCIA" ? "ACEITA" : "REGULARIZACAO_SOLICITADA";
      const agoraLocal = entrada.tratadoEmLocal || getOperacional().dataHoraSP();
      const payload = {
        caixaId,
        fechamentoId,
        tratamentoId,
        clientePlataformaId: caixa.clientePlataformaId || "",
        decisao,
        justificativa,
        tratadoPorId: usuario.id || usuario.usuarioId || "",
        tratadoPorNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        tratadoEmLocal: agoraLocal,
        tratadoEm: serverTimestamp(),
        diferencaCentavos: Math.round(Number(fechamento.diferencaCentavos || 0)),
        statusTratamento,
        criadoEm: serverTimestamp()
      };
      transaction.set(tratamentoRef, payload);
      transaction.update(fechamentoRef, {
        divergenciaTratada: true,
        tratamentoDivergencia: payload,
        divergenciaAceita: decisao === "ACEITAR_DIVERGENCIA",
        regularizacaoSolicitada: decisao === "SOLICITAR_REGULARIZACAO",
        atualizadoEm: serverTimestamp()
      });
      const atualizacaoCaixa = {
        tratamentoDivergenciaId: tratamentoId,
        divergenciaAceita: decisao === "ACEITAR_DIVERGENCIA",
        regularizacaoSolicitada: decisao === "SOLICITAR_REGULARIZACAO",
        atualizadoEm: serverTimestamp()
      };
      if (decisao === "ACEITAR_DIVERGENCIA") atualizacaoCaixa.statusTratamentoDivergencia = "ACEITA";
      transaction.update(caixaRef, atualizacaoCaixa);
      if (decisao === "ACEITAR_DIVERGENCIA" && Math.abs(payload.diferencaCentavos) > 0) {
        setLancamentoFinanceiroNaTransacao(transaction, db, {
          tipoLancamento: "DIVERGENCIA_ACEITA",
          natureza: payload.diferencaCentavos > 0 ? "CREDITO" : "DEBITO",
          origem: "DIVERGENCIA_ACEITA",
          origemId: fechamentoId,
          operacaoId,
          clientePlataformaId: caixa.clientePlataformaId || "",
          caixaId,
          vendedorId: caixa.vendedorId || "",
          vendedorAuthUid: caixa.vendedorAuthUid || caixa.vendedorUid || "",
          equipeId: caixa.equipeId || "",
          valorCentavos: Math.abs(payload.diferencaCentavos),
          dataOperacional: caixa.dataOperacional || fechamento.dataOperacional || getOperacional().hojeSP(),
          usuario,
          descricao: "Divergencia de caixa aceita pela gestao",
          observacao: justificativa,
          metadados: {
            fechamentoId,
            tratamentoId,
            valorEsperadoCentavos: fechamento.valorEsperadoCentavos || fechamento.caixaFinalEsperadoCentavos || 0,
            valorInformadoCentavos: fechamento.valorInformadoCentavos || fechamento.caixaFinalInformadoCentavos || 0
          }
        }, { caixa });
      }
      transaction.set(historicoRef, {
        caixaId,
        clientePlataformaId: caixa.clientePlataformaId || "",
        statusAnterior: "DIVERGENTE",
        statusNovo: decisao === "ACEITAR_DIVERGENCIA" ? "DIVERGENTE_ACEITA" : "REGULARIZACAO_SOLICITADA",
        motivo: justificativa,
        autorId: payload.tratadoPorId,
        autorNome: payload.tratadoPorNome,
        dataHora: agoraLocal,
        origem: "tratamento_divergencia",
        fechamentoId,
        tratamentoId,
        operacaoId,
        snapshotResumo: {
          diferencaCentavos: payload.diferencaCentavos,
          valorEsperadoCentavos: fechamento.valorEsperadoCentavos || fechamento.caixaFinalEsperadoCentavos || 0,
          valorInformadoCentavos: fechamento.valorInformadoCentavos || fechamento.caixaFinalInformadoCentavos || 0
        },
        criadoEm: serverTimestamp()
      });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: decisao === "ACEITAR_DIVERGENCIA" ? "CAIXA_DIVERGENCIA_ACEITA" : "CAIXA_REGULARIZACAO_SOLICITADA",
        origem: entrada.origem || "tratamento_divergencia",
        clientePlataformaId: caixa.clientePlataformaId || "",
        caixaId,
        fechamentoId,
        tratamentoId,
        usuarioId: payload.tratadoPorId,
        usuarioNome: payload.tratadoPorNome,
        decisao,
        justificativa,
        diferencaCentavos: payload.diferencaCentavos,
        criadoEm: serverTimestamp()
      });

      return { modo: "CRIACAO", caixaId, fechamentoId, tratamentoId, decisao, statusTratamento };
    });
  }

  function naoPagamentoIdDeterministico({ clientePlataformaId, caixaId, vendaId, dataOperacional }) {
    const bruto = [clientePlataformaId, caixaId, vendaId, dataOperacional].map(texto).join("_");
    return "nao_pagamento_" + bruto.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  }

  async function registrarNaoPagamentoTransacional(entrada = {}) {
    const db = getDb();
    const operacional = getOperacional();
    const usuario = entrada?.usuario || {};
    const tenantId = texto(entrada?.clientePlataformaId || usuario.clientePlataformaId || usuario.empresaId || usuario.tenantId);
    const caixaId = texto(entrada?.caixaId);
    const vendaId = texto(entrada?.vendaId);
    const clienteId = texto(entrada?.clienteId);
    const uid = texto(usuario.authUid || usuario.uid);
    const dataOperacional = texto(entrada?.dataOperacional || operacional.hojeSP()).slice(0, 10);
    const motivo = texto(entrada?.motivo || "Cliente não realizou o pagamento");
    if (!tenantId || !caixaId || !vendaId || !uid || !motivo) {
      throw new Error("Operação de não pagamento incompleta ou sessão inválida.");
    }

    if (backendFinanceiroDisponivel()) {
      return chamarBackendFinanceiro("registrarNaoPagamentoOperacional", {
        caixaId,
        vendaId,
        clienteId,
        clienteNome: entrada?.clienteNome,
        dataOperacional,
        motivo,
        observacao: entrada?.observacao || "",
        origem: entrada?.origem || "vendedor"
      });
    }

    const historicoId = texto(entrada?.operacaoId) || naoPagamentoIdDeterministico({ clientePlataformaId: tenantId, caixaId, vendaId, dataOperacional });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const vendaRef = db.collection("vendas").doc(vendaId);
    const historicoRef = db.collection("historicoCobrancas").doc(historicoId);
    const logRef = db.collection("logs").doc();

    return db.runTransaction(async transaction => {
      const [caixaSnap, vendaSnap, historicoSnap] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(vendaRef),
        transaction.get(historicoRef)
      ]);
      if (!caixaSnap.exists) throw new Error("Caixa não encontrado.");
      if (!vendaSnap.exists) throw new Error("Venda não encontrada.");
      const caixa = caixaSnap.data() || {};
      const venda = vendaSnap.data() || {};
      validarCaixaPagamento(caixa, tenantId, usuario);
      validarTenant(venda, tenantId, "Venda");
      validarVendedorRegistro(venda, usuario, "Venda");
      if (historicoSnap.exists) return { historicoId, modo: "IDEMPOTENTE" };

      const payload = {
        id: historicoId,
        operacaoId: historicoId,
        idempotencyKey: historicoId,
        tipo: "NAO_PAGAMENTO",
        status: "REGISTRADO",
        vendaId,
        clienteId: clienteId || venda.clienteId || venda.clienteOperacionalId || "",
        clienteNome: entrada?.clienteNome || venda.clienteNome || "",
        clientePlataformaId: tenantId,
        tenantId,
        caixaId,
        vendedorId: usuario.id || usuario.usuarioId || venda.vendedorId || "",
        vendedorAuthUid: uid,
        vendedorUid: uid,
        uid,
        motivo,
        observacao: entrada?.observacao || "",
        data: dataOperacional,
        dataOperacional,
        criadoEmTexto: new Date().toISOString(),
        criadoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp()
      };
      transaction.set(historicoRef, payload, { merge: false });
      transaction.set(logRef, {
        tipoAcao: "COBRANCA_NAO_PAGAMENTO",
        origem: entrada?.origem || "vendedor",
        clientePlataformaId: tenantId,
        caixaId,
        vendaId,
        clienteId: payload.clienteId,
        historicoId,
        usuarioId: usuario.id || usuario.usuarioId || "",
        usuarioAuthUid: uid,
        usuarioNome: usuario.nome || usuario.nomeCompleto || usuario.email || "",
        motivo,
        dataOperacional,
        criadoEm: serverTimestamp()
      });
      return { historicoId, modo: "CRIACAO" };
    });
  }

  window.IntegroPagamento = {
    pagamentoIdDeterministico,
    calcularPagamento,
    statusParcelaAposPagamento,
    validarCaixaPagamento,
    registrarPagamentoTransacional
  };

  window.IntegroVenda = {
    vendaIdDeterministica,
    validarCaixaVenda,
    calcularParcelasVenda,
    registrarVendaTransacional
  };

  window.IntegroCobranca = {
    naoPagamentoIdDeterministico,
    registrarNaoPagamentoTransacional
  };

  window.IntegroCaixa = {
    caixaIdDeterministico,
    fechamentoIdDeterministico,
    prepararSnapshotFechamentoCaixa,
    registrarAberturaCaixaTransacional,
    registrarFechamentoCaixaTransacional,
    reconciliarCaixaSomenteLeitura,
    registrarReaberturaCaixaTransacional,
    registrarTratamentoDivergenciaCaixa
  };

  window.IntegroFinanceiroOperacional = {
    lancamentoFinanceiroIdDeterministico,
    validarLancamentoFinanceiro,
    criarLancamentoFinanceiroTransacional,
    registrarLancamentoSolicitacaoFinanceiraTransacional,
    recusarSolicitacaoFinanceiraTransacional,
    cancelarSolicitacaoFinanceiraPendenteTransacional,
    cancelarLancamentoFinanceiroCaixaAbertoTransacional,
    editarLancamentoFinanceiroAdministrativoTransacional,
    registrarRegularizacaoFinanceiraCaixa,
    registrarEstornoFinanceiro,
    corrigirDestinoIngresso,
    listarLancamentosCaixa,
    calcularSaldoLedgerCaixa,
    reconciliarLedgerCaixaSomenteLeitura,
    mapearLancamentosLegadosSomenteLeitura,
    listarLancamentosPorPeriodo,
    listarLancamentosPorTipo,
    listarLancamentosPorCaixa,
    listarLancamentosPorVendedor,
    calcularResumoFinanceiroPeriodo
  };
})();
