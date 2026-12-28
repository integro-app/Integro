(function (root, factory) {
  "use strict";
  const api = factory(root || {});
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.IntegroVendedorPagamentoFlexivel = api;
    if (root.document) api.install();
  }
})(typeof window !== "undefined" ? window : globalThis, function (global) {
  "use strict";

  let instalado = false;
  let abrirPagamentoOriginal = null;
  const texto = valor => String(valor ?? "").trim();
  const normalizar = valor => texto(valor).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, "_");
  const centavosValor = valor => {
    const numero = Number(valor ?? 0);
    return Number.isFinite(numero) ? Math.round(numero * 100) : 0;
  };
  const reais = valorCentavos => Number(valorCentavos || 0) / 100;

  function caixaAtual() {
    const direto = global.obterCaixaAbertoVendedor?.();
    if (direto && ["ABERTO", "REABERTO"].includes(normalizar(direto.status))) return direto;
    const caixa = global.caixaAtual;
    return caixa && ["ABERTO", "REABERTO"].includes(normalizar(caixa.status)) ? caixa : null;
  }

  function dataCaixa(caixa = caixaAtual()) {
    return texto(caixa?.dataOperacional || caixa?.dataCaixa || caixa?.dataAbertura || caixa?.data).slice(0, 10);
  }

  function carteiraAtual(caixa = caixaAtual()) {
    if (!caixa || !global.IntegroVendedorOperacao?.montarCarteira) return [];
    const usuario = global.State?.getUsuario?.() || global.usuarioLogado || global.usuarioAtual || {};
    return global.IntegroVendedorOperacao.montarCarteira({
      clientes: global.State?.getClientes?.() || global.clientesCache || [],
      vendas: global.State?.getVendas?.() || global.vendasCache || [],
      parcelas: global.State?.getParcelas?.() || global.parcelasCache || [],
      pagamentosHoje: global.State?.getPagamentos?.() || global.pagamentosHojeCache || [],
      historico: global.State?.getHistoricoCobrancas?.() || global.historicoCobrancasCache || [],
      usuario,
      caixaId: texto(caixa.id || caixa.caixaId),
      hoje: dataCaixa(caixa)
    });
  }

  function itemPorVenda(vendaId) {
    return carteiraAtual().find(item => texto(item.vendaId) === texto(vendaId)) || null;
  }

  function pagamentoAtivo(registro = {}) {
    return registro?.excluido !== true && !["CANCELADO", "CANCELADA", "ESTORNADO", "ESTORNADA"].includes(normalizar(registro.status));
  }

  function mesmaEmpresaDoCaixa(registro = {}, caixa = caixaAtual()) {
    const tenantCaixa = texto(caixa?.clientePlataformaId || caixa?.tenantId || caixa?.empresaId || global.State?.getTenantId?.());
    const tenantRegistro = texto(registro.clientePlataformaId || registro.tenantId || registro.empresaId);
    // Registros legados podem omitir tenant. Se ambos estão explícitos,
    // um registro de outra empresa jamais deve atualizar o cache atual.
    return !(tenantCaixa && tenantRegistro && tenantCaixa !== tenantRegistro);
  }

  function pertenceAoCaixaOperacional(registro = {}, caixa = caixaAtual()) {
    const caixaId = texto(caixa?.id || caixa?.caixaId);
    if (!caixaId || !mesmaEmpresaDoCaixa(registro, caixa)) return false;

    const idRegistroCaixa = texto(registro.caixaId || registro.idCaixa || registro.caixaID || registro.caixaAtualId);
    const diaRegistro = texto(registro.dataOperacional || registro.data || registro.dataPagamento).slice(0, 10);
    const diaAtual = dataCaixa(caixa);
    if (idRegistroCaixa && idRegistroCaixa !== caixaId) return false;
    if (diaRegistro && diaAtual && diaRegistro !== diaAtual) return false;
    // Legado sem caixaId só é conciliável pelo dia operacional. Registro
    // sem ambos não deve impactar saldo ou correção de um caixa específico.
    return Boolean(idRegistroCaixa || (diaRegistro && diaAtual && diaRegistro === diaAtual));
  }

  function pagamentosDaVendaNoCaixa(vendaId, caixa = caixaAtual()) {
    return (global.State?.getPagamentos?.() || global.pagamentosHojeCache || [])
      .filter(pagamentoAtivo)
      .filter(registro => texto(registro.vendaId) === texto(vendaId))
      .filter(registro => pertenceAoCaixaOperacional(registro, caixa));
  }

  function valorPagamentoCentavos(registro = {}) {
    if (Number.isInteger(registro.valorCentavos)) return registro.valorCentavos;
    return centavosValor(registro.valorPago ?? registro.valorRecebido ?? registro.valor);
  }

  function totalPagoNoCaixa(vendaId, caixa = caixaAtual()) {
    return pagamentosDaVendaNoCaixa(vendaId, caixa).reduce((soma, registro) => soma + valorPagamentoCentavos(registro), 0);
  }

  function parcelaReferencia(item = {}) {
    const parcelas = Array.isArray(item.parcelas) ? [...item.parcelas] : [];
    parcelas.sort((a, b) => Number(a.numeroParcela || 0) - Number(b.numeroParcela || 0));
    const pagamentos = pagamentosDaVendaNoCaixa(item.vendaId);
    const primeiraPagaNoCaixa = pagamentos.find(Boolean);
    if (primeiraPagaNoCaixa?.parcelaId) {
      const vinculada = parcelas.find(parcela => texto(parcela.id || parcela.parcelaId) === texto(primeiraPagaNoCaixa.parcelaId));
      if (vinculada) return vinculada;
    }
    return parcelas.find(parcela => !["PAGA", "PAGO", "QUITADA", "QUITADO"].includes(normalizar(parcela.status || parcela.statusParcela))) || parcelas[0] || null;
  }

  function callable(nome = "corrigirBaixaCobrancaOperacional") {
    const app = typeof global.firebase?.app === "function" ? global.firebase.app() : null;
    if (!app || typeof app.functions !== "function") throw new Error("Firebase Functions indisponível.");
    return app.functions("southamerica-east1").httpsCallable(nome);
  }
  function restanteParcelaCentavos(parcela = {}, item = {}) {
    const previsto = Number.isSafeInteger(parcela.valorCentavos) ? parcela.valorCentavos :
      Math.round(Number(parcela.valor || parcela.valorParcela || item.valorParcela || 0) * 100);
    const recebido = Number.isSafeInteger(parcela.valorPagoCentavos) ? parcela.valorPagoCentavos :
      Math.round(Number(parcela.valorPago || 0) * 100);
    return Math.max(0, previsto - recebido);
  }

  function normalizarBaixaSimples(resposta, item, parcela, valorCentavos) {
    const pagoParcela = Number(resposta.valorPagoParcelaCentavos);
    const pagoAnterior = Number.isSafeInteger(parcela.valorPagoCentavos) ?
      parcela.valorPagoCentavos : Math.round(Number(parcela.valorPago || 0) * 100);
    const previsto = restanteParcelaCentavos(parcela, item) + pagoAnterior;
    const totalAnterior = Number.isSafeInteger(item.venda?.totalPagoCentavos) ?
      item.venda.totalPagoCentavos : Math.round(Number(item.venda?.totalPago || 0) * 100);
    const alocacao = {
      parcelaId: texto(parcela.id || parcela.parcelaId),
      pagamentoId: texto(resposta.pagamentoId),
      valorCentavos,
      novoValorPagoParcelaCentavos: pagoParcela,
      saldoParcelaCentavos: Math.max(0, previsto - pagoParcela),
      statusParcela: resposta.statusParcela
    };
    const parcelas = (item.parcelas || []).map(p =>
      texto(p.id || p.parcelaId) === alocacao.parcelaId ?
        { ...p, valorPagoCentavos: pagoParcela, statusParcela: resposta.statusParcela } : p
    );
    const pagas = parcelas.filter(p => {
      const esperado = Number.isSafeInteger(p.valorCentavos) ? p.valorCentavos :
        Math.round(Number(p.valor || p.valorParcela || 0) * 100);
      const recebido = Number.isSafeInteger(p.valorPagoCentavos) ? p.valorPagoCentavos :
        Math.round(Number(p.valorPago || 0) * 100);
      return esperado > 0 && recebido >= esperado;
    }).length;
    return { ...resposta, acao: "PAGAMENTO", clienteId: texto(item.clienteId),
      valorNovoCentavos: valorCentavos,
      totalPagoVendaCentavos: Number.isSafeInteger(resposta.totalPagoVendaCentavos)
        ? resposta.totalPagoVendaCentavos : totalAnterior + Number(resposta.deltaCentavos || 0),
      parcelasPagas: pagas, parcelasPendentes: Math.max(0, parcelas.length - pagas),
      alocacoes: [alocacao] };
  }



  function notificar(mensagem) {
    if (global.UIHelpers?.alerta) return global.UIHelpers.alerta(mensagem);
    if (typeof global.notificarIntegro === "function") return global.notificarIntegro(mensagem);
    global.alert?.(mensagem);
  }

  function idRegistro(registro = {}) {
    return texto(registro.id || registro.docId || registro.parcelaId || registro.vendaId || registro.clienteOperacionalId || registro.clienteId);
  }

  function atualizarPagamentos(item, caixa, resultado) {
    const vendaId = texto(item.vendaId);
    const caixaId = texto(caixa.id || caixa.caixaId);
    const agora = new Date().toISOString();
    const pagamentos = [...(global.State?.getPagamentos?.() || global.pagamentosHojeCache || [])];
    const pertence = registro => texto(registro.vendaId) === vendaId && pertenceAoCaixaOperacional(registro, caixa);
    for (let i = 0; i < pagamentos.length; i++) {
      if (pertence(pagamentos[i]) && pagamentoAtivo(pagamentos[i])) {
        pagamentos[i] = { ...pagamentos[i], status: "CANCELADO", cancelado: true, atualizadoEmTexto: agora };
      }
    }
    for (const alocacao of resultado.alocacoes || []) {
      if (Number(alocacao.valorCentavos || 0) <= 0 || !texto(alocacao.pagamentoId)) continue;
      const indice = pagamentos.findIndex(registro =>
        texto(registro.id || registro.pagamentoId || registro.operacaoId) === texto(alocacao.pagamentoId) &&
        mesmaEmpresaDoCaixa(registro, caixa)
      );
      const payload = {
        id: alocacao.pagamentoId,
        pagamentoId: alocacao.pagamentoId,
        operacaoId: alocacao.pagamentoId,
        vendaId,
        parcelaId: alocacao.parcelaId,
        caixaId,
        clientePlataformaId: texto(caixa.clientePlataformaId || caixa.tenantId || caixa.empresaId || global.State?.getTenantId?.()),
        clienteId: texto(resultado.clienteId || item.clienteId),
        valorCentavos: alocacao.valorCentavos,
        valor: reais(alocacao.valorCentavos),
        valorPago: reais(alocacao.valorCentavos),
        valorRecebido: reais(alocacao.valorCentavos),
        valorTotalRecebidoNoCaixaCentavos: resultado.valorNovoCentavos,
        status: "CONFIRMADO",
        cancelado: false,
        data: dataCaixa(caixa),
        dataOperacional: dataCaixa(caixa),
        atualizadoEmTexto: agora,
        __integroOtimista: false
      };
      if (indice >= 0) pagamentos[indice] = { ...pagamentos[indice], ...payload };
      else pagamentos.push(payload);
    }
    global.State?.setPagamentos?.(pagamentos);
    global.pagamentosHojeCache = pagamentos;
  }

  function atualizarParcelas(resultado, caixa) {
    const alocacoes = new Map((resultado.alocacoes || []).map(item => [texto(item.parcelaId), item]));
    if (!alocacoes.size) return;
    const parcelas = (global.State?.getParcelas?.() || global.parcelasCache || []).map(parcela => {
      const alocacao = alocacoes.get(idRegistro(parcela));
      if (!alocacao || !mesmaEmpresaDoCaixa(parcela, caixa)) return parcela;
      return {
        ...parcela,
        valorPagoCentavos: alocacao.novoValorPagoParcelaCentavos,
        valorPago: reais(alocacao.novoValorPagoParcelaCentavos),
        saldoParcelaCentavos: alocacao.saldoParcelaCentavos,
        saldoParcela: reais(alocacao.saldoParcelaCentavos),
        status: alocacao.statusParcela,
        statusParcela: alocacao.statusParcela,
        dataPagamento: alocacao.dataPagamento
      };
    });
    global.State?.setParcelas?.(parcelas);
    global.parcelasCache = parcelas;
  }

  function atualizarVendaClienteCaixa(item, caixa, resultado) {
    const vendaId = texto(item.vendaId);
    const vendas = (global.State?.getVendas?.() || global.vendasCache || []).map(venda => {
      if (idRegistro(venda) !== vendaId || !mesmaEmpresaDoCaixa(venda, caixa)) return venda;
      return {
        ...venda,
        saldoDevedorCentavos: resultado.saldoVendaCentavos,
        saldoDevedor: reais(resultado.saldoVendaCentavos),
        saldoAtual: reais(resultado.saldoVendaCentavos),
        totalPagoCentavos: resultado.totalPagoVendaCentavos,
        totalPago: reais(resultado.totalPagoVendaCentavos),
        parcelasPagas: resultado.parcelasPagas,
        parcelasPendentes: resultado.parcelasPendentes,
        status: Number(resultado.saldoVendaCentavos || 0) > 0 ? "ATIVA" : "QUITADO",
        statusVenda: Number(resultado.saldoVendaCentavos || 0) > 0 ? "ATIVA" : "QUITADO"
      };
    });
    global.State?.setVendas?.(vendas);
    global.vendasCache = vendas;

    const clienteId = texto(resultado.clienteId || item.clienteId);
    const clientes = (global.State?.getClientes?.() || global.clientesCache || []).map(cliente => {
      const ids = [cliente.id, cliente.clienteId, cliente.clienteOperacionalId].map(texto);
      if (!ids.includes(clienteId) || !mesmaEmpresaDoCaixa(cliente, caixa)) return cliente;
      return {
        ...cliente,
        saldoDevedorCentavos: resultado.saldoClienteCentavos,
        saldoDevedor: reais(resultado.saldoClienteCentavos),
        saldo: reais(resultado.saldoClienteCentavos),
        saldoAtual: reais(resultado.saldoClienteCentavos),
        valorEmAberto: reais(resultado.saldoClienteCentavos),
        status: Number(resultado.saldoClienteCentavos || 0) > 0 ? "ATIVO" : "QUITADO",
        statusCliente: Number(resultado.saldoClienteCentavos || 0) > 0 ? "ATIVO" : "QUITADO",
        possuiVendaAtiva: Number(resultado.saldoClienteCentavos || 0) > 0
      };
    });
    global.State?.setClientes?.(clientes);
    global.clientesCache = clientes;

    const caixaId = texto(caixa.id || caixa.caixaId);
    const atualizarCaixa = registro => idRegistro(registro) === caixaId && mesmaEmpresaDoCaixa(registro, caixa) ? {
      ...registro,
      ...(Number.isInteger(resultado.carteiraCaixaCentavos) ? { carteiraFinalCentavos: resultado.carteiraCaixaCentavos, carteiraFinal: reais(resultado.carteiraCaixaCentavos) } : {}),
      saldoAtualCentavos: resultado.saldoCaixaCentavos,
      saldoAtual: reais(resultado.saldoCaixaCentavos),
      valorAtual: reais(resultado.saldoCaixaCentavos),
      caixaAtual: reais(resultado.saldoCaixaCentavos)
    } : registro;
    const caixas = (global.State?.getCaixas?.() || []).map(atualizarCaixa);
    global.State?.setCaixas?.(caixas);
    if (global.caixaAtual && idRegistro(global.caixaAtual) === caixaId) global.caixaAtual = atualizarCaixa(global.caixaAtual);
  }

  function atualizarHistoricoPagamento(item, caixa) {
    const vendaId = texto(item.vendaId);
    const caixaId = texto(caixa.id || caixa.caixaId);
    const historico = (global.State?.getHistoricoCobrancas?.() || global.historicoCobrancasCache || []).map(registro => {
      const mesmo = texto(registro.vendaId) === vendaId && pertenceAoCaixaOperacional(registro, caixa);
      if (!mesmo || normalizar(registro.tipo || registro.acao) !== "NAO_PAGAMENTO") return registro;
      return { ...registro, status: "CANCELADO", cancelado: true, atualizadoEmTexto: new Date().toISOString() };
    });
    global.State?.setHistoricoCobrancas?.(historico);
    global.historicoCobrancasCache = historico;
  }

  function aplicarResultado(item, caixa, resultado, { adiarRender = false } = {}) {
    atualizarPagamentos(item, caixa, resultado);
    atualizarParcelas(resultado, caixa);
    atualizarVendaClienteCaixa(item, caixa, resultado);
    if (normalizar(resultado.acao) !== "NAO_PAGAMENTO") atualizarHistoricoPagamento(item, caixa);
    // O executor unificado fará uma única pintura com status CONFIRMED.
    if (!adiarRender) {
      global.renderCobrancas?.();
      global.atualizarEstadoBotaoFechamento?.();
      global.IntegroVendedorCobrancaCorrecoes?.corrigirBotoesCobranca?.();
    }
  }

  async function confirmarPagamento(vendaId) {
    const item = itemPorVenda(vendaId);
    const caixa = caixaAtual();
    if (!item || !caixa) return notificar("Cobrança ou caixa aberto não encontrado.");
    const parcela = parcelaReferencia(item);
    if (!parcela) return notificar("Não existe parcela disponível para esta venda.");
    const campo = global.document?.getElementById("vendedorPagamentoValor");
    const valorCentavos = global.IntegroOperacional?.moedaParaCentavos
      ? global.IntegroOperacional.moedaParaCentavos(campo?.value || "0")
      : centavosValor(String(campo?.value || "0").replace(/\./g, "").replace(",", "."));
    if (valorCentavos <= 0) return notificar("Informe um valor válido.");
    const saldoAntesDoPagamentoCentavos = Math.round(Number(item.saldoDevedor || 0) * 100) + totalPagoNoCaixa(vendaId, caixa);
    if (valorCentavos > saldoAntesDoPagamentoCentavos) {
      return notificar(`O pagamento não pode ultrapassar o saldo devedor de ${reais(saldoAntesDoPagamentoCentavos).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`);
    }
    const botao = global.document?.getElementById("vendedorPagamentoConfirmar");
    if (botao?.disabled) return;
    const rotuloAnterior = botao?.textContent;
    if (botao) {
      botao.disabled = true;
      botao.textContent = "Confirmando pagamento…";
    }
    try {
      // Baixas comuns passam pela transação oficial existente. Correção e
      // distribuição em múltiplas parcelas continuam no fluxo específico.
      const primeiroRecebimento = !item.pagoHoje && !item.naoPagoHoje &&
        pagamentosDaVendaNoCaixa(vendaId, caixa).length === 0 &&
        valorCentavos <= restanteParcelaCentavos(parcela, item);
      const caixaId = texto(caixa.id || caixa.caixaId);
      const executar = async () => {
        const resposta = primeiroRecebimento
          ? await callable("registrarPagamentoOperacional")({ entrada: {
            caixaId, vendaId: texto(item.vendaId),
            parcelaId: texto(parcela.id || parcela.parcelaId),
            clienteId: texto(item.clienteId), valorCentavos,
            origem: "painel_unificado_vendedor"
          } })
          : await callable()({
            acao: "PAGAMENTO", caixaId, vendaId: texto(item.vendaId),
            parcelaId: texto(parcela.id || parcela.parcelaId),
            clienteId: texto(item.clienteId), valorCentavos,
            motivo: item.naoPagoHoje
              ? "Correção de não pagamento para pagamento antes do fechamento"
              : "Ajuste de pagamento antes do fechamento",
            origem: "painel_unificado_vendedor"
          });
        if (resposta?.data?.ok !== true) throw new Error("Servidor não confirmou o pagamento.");
        if(resposta.data.pendente===true)return resposta.data;
        return primeiroRecebimento
          ? normalizarBaixaSimples(resposta.data, item, parcela, valorCentavos)
          : resposta.data;
      };
      const fechar = () => {
        campo?.blur?.();
        global.fecharModalVendedorOperacao?.();
      };
      const executarBaixa = global.IntegroVendedorAsync?.executarBaixa;
      const aplicar = resultado => aplicarResultado(item, caixa, resultado, { adiarRender: !!executarBaixa });
      const resultado = executarBaixa
        ? await executarBaixa({ vendaId, caixa, tipo: "PAGAMENTO", fechar, executar, aplicar })
        : await executar();
      if (!resultado) return;
      if(resultado.pendente===true){fechar();notificar("Quitação encaminhada para aprovação. Nenhum valor foi baixado.");return;}
      if (!executarBaixa) { fechar(); aplicar(resultado); }
      const qtd = (resultado.alocacoes || []).filter(alocacao => Number(alocacao.valorCentavos || 0) > 0).length;
      notificar(qtd > 1 ? `Pagamento registrado e distribuído automaticamente em ${qtd} parcelas.` : "Pagamento registrado com sucesso.");
    } catch (erro) {
      console.error("[ÍNTEGRO] Falha ao registrar pagamento flexível.", erro);
      notificar(erro?.message || "Não foi possível salvar o pagamento.");
    } finally {
      if (botao) {
        botao.disabled = false;
        if (rotuloAnterior !== undefined) botao.textContent = rotuloAnterior;
      }
    }
  }

  // Apenas cálculo de apresentação, usando os mesmos valores explícitos da
  // parcela e a mesma ordenação do servidor. Nenhum lançamento é feito aqui.
  function centavosConfirmados(registro, inteiro, reaisPossiveis = []) {
    if (Number.isSafeInteger(registro?.[inteiro]) && registro[inteiro] >= 0) return registro[inteiro];
    for (const chave of reaisPossiveis) {
      const bruto = registro?.[chave];
      if (bruto === null || bruto === undefined || bruto === "" || typeof bruto === "boolean") continue;
      const n = Number(bruto), arredondado = Math.round(n * 100);
      if (Number.isFinite(n) && Number.isSafeInteger(arredondado) && n >= 0 && Math.abs(n*100 - arredondado) < 1e-5) return arredondado;
    }
    return null;
  }

  function opcoesSelecaoPagamento(item = {}, totalJaPago = 0) {
    const saldoItem = centavosConfirmados(item, "saldoDevedorCentavos", ["saldoDevedor"]);
    const saldoVenda = centavosConfirmados(item.venda, "saldoDevedorCentavos", ["saldoDevedor", "saldoAtual"]);
    const saldo = saldoVenda !== null && saldoVenda !== saldoItem ? null : saldoItem;
    const total = Number.isSafeInteger(totalJaPago) && totalJaPago >= 0 ? totalJaPago : null;
    const limite = saldo !== null && total !== null && Number.isSafeInteger(saldo + total) ? saldo + total : null;
    const resultado = { saldo, limite, acumulados: [] };
    // Uma edição do dia substitui o valor total já lançado. Não oferecemos
    // quantidade nesta situação, pois poderia reinterpretar a edição como
    // uma cobrança adicional. Quitação usa o limite total do contrato.
    if (limite === null || total !== 0 || saldo <= 0 || !Array.isArray(item.parcelas) || !item.parcelas.length) return resultado;
    if (Number.isSafeInteger(Number(item.totalParcelas)) && Number(item.totalParcelas) > 0 &&
        item.parcelas.length !== Number(item.totalParcelas)) return resultado;
    const id = p => texto(p.id || p.parcelaId || p.docId);
    const data = p => texto(p.dataVencimento || p.dataPrevista || p.vencimento || p.dataCobranca).slice(0,10);
    const numero = p => Number(p.numeroParcela || p.numero || 0);
    const vistos = new Set(), saldos = [];
    for (const parcela of [...item.parcelas].sort((a,b)=>numero(a)-numero(b) || data(a).localeCompare(data(b)) || id(a).localeCompare(id(b)))) {
      const valor = centavosConfirmados(parcela, "valorCentavos", ["valor","valorPrevisto","valorParcela"]);
      const pago = centavosConfirmados(parcela, "valorPagoCentavos", ["valorPago"]);
      const parcelaId = id(parcela);
      if (!parcelaId || vistos.has(parcelaId) || !Number.isSafeInteger(numero(parcela)) ||
          numero(parcela) <= 0 || valor === null || pago === null || pago > valor) return resultado;
      vistos.add(parcelaId);
      if (valor > pago) saldos.push(valor-pago);
    }
    if (saldos.reduce((soma,n)=>soma+n,0) !== saldo) return resultado;
    let soma = 0;
    resultado.acumulados = saldos.map(n => (soma += n));
    return resultado;
  }

  function configurarOpcoesPagamento(campo, item, total) {
    const doc = global.document;
    const quantidade = doc?.getElementById("vendedorPagamentoQuantidade");
    const quitacao = doc?.getElementById("vendedorPagamentoQuitacao");
    const opcoes = doc?.getElementById("vendedorPagamentoOpcoes");
    if (!campo || !quantidade || !quitacao || !opcoes || !item) return;
    const { limite, acumulados } = opcoesSelecaoPagamento(item, total);
    const temParcelas = acumulados.length > 0;
    const permiteQuitar = Number.isSafeInteger(limite) && limite > 0;
    const exibir = (id, visivel) => {
      const el = doc.getElementById(id);
      if (el) el.hidden = !visivel;
    };
    const formatar = centavos => reais(centavos).toFixed(2).replace(".",",");
    opcoes.hidden = !temParcelas && !permiteQuitar;
    exibir("vendedorPagamentoQuantidadeCampo", temParcelas);
    exibir("vendedorPagamentoQuitacaoCampo", permiteQuitar);
    if (temParcelas) {
      quantidade.innerHTML = '<option value="">Valor livre</option>' + acumulados.map((_, i) =>
        `<option value="${i+1}">${i+1} ${i === 0 ? "parcela" : "parcelas"}</option>`).join("");
      quantidade.value = "1";
      campo.value = formatar(acumulados[0]);
    } else if (total === 0 && permiteQuitar) {
      // Mantém o valor previsto já carregado, limitado ao saldo confirmado.
      const nominal = centavosConfirmados(item, "valorParcelaCentavos", ["valorParcela"]);
      if (nominal !== null) campo.value = formatar(Math.min(nominal, limite));
    }
    if (total > 0) {
      const ajuda = doc.getElementById("integroPagamentoFlexivelAjuda");
      if (ajuda) ajuda.textContent = "O valor informado substitui o pagamento registrado neste caixa. A quitação considera o total já recolhido.";
    }
    let escolhaAnterior = "", valorAnterior = "";
    quantidade.addEventListener("change", () => {
      if (quitacao.checked) return;
      const indice = Number(quantidade.value) - 1;
      if (Number.isSafeInteger(indice) && indice >= 0 && indice < acumulados.length)
        campo.value = formatar(acumulados[indice]);
    });
    quitacao.addEventListener("change", () => {
      if (quitacao.checked && permiteQuitar) {
        escolhaAnterior = quantidade.value;
        valorAnterior = campo.value;
        quantidade.disabled = true;
        campo.value = formatar(limite);
      } else {
        quitacao.checked = false;
        quantidade.disabled = false;
        quantidade.value = escolhaAnterior;
        campo.value = valorAnterior || campo.value;
      }
    });
    campo.addEventListener("input", () => {
      quitacao.checked = false;
      quantidade.disabled = false;
      quantidade.value = "";
    });
  }

  async function abrirPagamentoFlexivel(vendaId) {
    if (typeof abrirPagamentoOriginal !== "function") return notificar("Tela de pagamento indisponível.");
    const status = global.IntegroVendedorAsync?.statusDaCobranca?.({ vendaId })?.status;
    if (status === "QUEUED" || status === "PROCESSING") return notificar("Aguarde a confirmação da baixa deste cliente.");
    const retorno = await abrirPagamentoOriginal(vendaId);
    const caixa = caixaAtual();
    const total = totalPagoNoCaixa(vendaId, caixa);
    const campo = global.document?.getElementById("vendedorPagamentoValor");
    if (campo && total > 0) campo.value = reais(total).toFixed(2).replace(".", ",");
    configurarOpcoesPagamento(campo, itemPorVenda(vendaId), total);
    if (campo && !global.document.getElementById("integroPagamentoFlexivelAjuda")) {
      const ajuda = global.document.createElement("small");
      ajuda.id = "integroPagamentoFlexivelAjuda";
      ajuda.textContent = "Pode receber uma ou várias parcelas de uma vez. O valor será aplicado nas parcelas mais antigas primeiro; o limite é o saldo devedor total.";
      campo.insertAdjacentElement("afterend", ajuda);
    }
    return retorno;
  }

  function instalarBindings() {
    const atual = global.abrirPagamentoCliente;
    if (typeof atual === "function" && atual !== abrirPagamentoFlexivel && atual !== abrirPagamentoOriginal) abrirPagamentoOriginal = atual;
    if (abrirPagamentoOriginal) global.abrirPagamentoCliente = abrirPagamentoFlexivel;
    global.confirmarPagamentoVendedorUnificado = confirmarPagamento;
  }

  function install() {
    if (instalado || !global.document) return;
    instalado = true;
    const atualizar = () => {
      setTimeout(instalarBindings, 10);
      setTimeout(instalarBindings, 500);
      setTimeout(instalarBindings, 1300);
    };
    ["usuario-validado", "integro-perfil-dados-carregados", "integro-operacoes-tempo-real-atualizadas", "integro-tela-alterada", "integro-v27-pronto"].forEach(nome => global.document.addEventListener(nome, atualizar));
    if (global.document.readyState === "loading") global.document.addEventListener("DOMContentLoaded", atualizar, { once: true });
    else atualizar();
  }

  return Object.freeze({
    install,
    confirmarPagamento,
    abrirPagamentoFlexivel,
    totalPagoNoCaixa,
    opcoesSelecaoPagamento,
    configurarOpcoesPagamento,
    aplicarResultado
  });
});
