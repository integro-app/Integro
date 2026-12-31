(function (root, factory) {
  "use strict";
  const api = factory(root || {});
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.IntegroVendedorOperacao = api;
  if (root && root.document) api.instalar();
})(typeof window !== "undefined" ? window : globalThis, function (global) {
  "use strict";

  const STATUS_ENCERRADOS = new Set(["CANCELADO", "CANCELADA", "QUITADO", "QUITADA", "FINALIZADO", "FINALIZADA", "ENCERRADO", "ENCERRADA"]);
  const STATUS_PAGOS = new Set(["PAGO", "PAGA", "QUITADO", "QUITADA"]);
  let cobrancasRenderizadas = new Map();

  const numero = valor => {
    const n = Number(valor ?? 0);
    return Number.isFinite(n) ? n : 0;
  };

  const texto = valor => String(valor ?? "").trim();
  const maiusculo = valor => texto(valor).toUpperCase();
  const id = valor => texto(valor);
  const dataIso = valor => texto(valor).slice(0, 10);

  const hojeIso = () => {
    try {
      if (typeof global.hojeISO === "function") return global.hojeISO();
    } catch (_) {}
    const agora = new Date();
    const local = new Date(agora.getTime() - agora.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  };

  const diasEntre = (inicio, fim) => {
    if (!inicio || !fim) return 0;
    const a = new Date(`${inicio}T00:00:00`);
    const b = new Date(`${fim}T00:00:00`);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
    return Math.round((b - a) / 86400000);
  };

  const primeiroValor = (objeto, campos) => {
    for (const campo of campos) {
      const valor = objeto?.[campo];
      if (valor !== undefined && valor !== null && texto(valor) !== "") return valor;
    }
    return null;
  };

  const idsUsuario = usuario => new Set([
    usuario?.id,
    usuario?.uid,
    usuario?.authUid,
    usuario?.usuarioId,
    usuario?.vendedorId,
    usuario?.email
  ].map(id).filter(Boolean));

  const idsRegistroVendedor = registro => [
    registro?.vendedorId,
    registro?.vendedorUid,
    registro?.usuarioId,
    registro?.responsavelId,
    registro?.authUid,
    registro?.vendedorAuthUid,
    registro?.vendedorEmail
  ].map(id).filter(Boolean);

  const pertenceAoVendedor = (registro, usuario, { permitirSemVinculo = false } = {}) => {
    const esperados = idsUsuario(usuario);
    if (!esperados.size) return false;
    const canonico = id(registro?.vendedorAuthUid || registro?.vendedorId);
    if (canonico) return esperados.has(canonico);
    const vinculados = idsRegistroVendedor(registro);
    if (!vinculados.length) return permitirSemVinculo;
    return vinculados.some(valor => esperados.has(valor));
  };

  const tenantUsuario = usuario => id(primeiroValor(usuario, ["clientePlataformaId", "tenantId", "empresaId", "clienteId"]));
  const tenantRegistro = registro => id(primeiroValor(registro, ["clientePlataformaId", "tenantId", "empresaId"]));

  const pertenceAoTenant = (registro, usuario) => {
    const esperado = tenantUsuario(usuario);
    const recebido = tenantRegistro(registro);
    return !esperado || !recebido || esperado === recebido;
  };

  const vendaAtiva = venda => venda?.excluido !== true && !STATUS_ENCERRADOS.has(maiusculo(venda?.statusVenda || venda?.status));
  const clienteQuitado = cliente => cliente && ["QUITADO","QUITADA"].some(status =>
    [maiusculo(cliente.statusCliente),maiusculo(cliente.status)].includes(status));

  const saldoVenda = venda => venda?.saldoDevedorCentavos != null ? numero(venda.saldoDevedorCentavos) / 100 : numero(primeiroValor(venda, ["saldoDevedor", "saldoAtual", "saldo", "valorEmAberto"]));
  const saldoCliente = cliente => numero(primeiroValor(cliente, ["saldoDevedor", "saldoAtual", "saldo", "valorEmAberto"]));

  const valorPagamento = pagamento => pagamento?.valorCentavos != null ? numero(pagamento.valorCentavos) / 100 : numero(primeiroValor(pagamento, ["valorPago", "valorRecebido", "valor"]));
  const valorParcela = (venda, parcelas) => venda?.valorParcelaCentavos != null ? numero(venda.valorParcelaCentavos) / 100 : numero(primeiroValor(venda, ["valorParcela", "parcelaValor"])) || (parcelas?.[0]?.valorCentavos != null ? numero(parcelas[0].valorCentavos) / 100 : numero(primeiroValor(parcelas?.[0], ["valorParcela", "valor", "valorPrevisto"])));

  const dataParcela = parcela => dataIso(primeiroValor(parcela, ["dataVencimento", "dataPrevista", "vencimento", "dataCobranca"]));
  const parcelaPaga = parcela => {
    const previsto = parcela?.valorCentavos != null ? numero(parcela.valorCentavos) / 100 : numero(primeiroValor(parcela, ["valorParcela", "valor", "valorPrevisto"]));
    const pago = parcela?.valorPagoCentavos != null ? numero(parcela.valorPagoCentavos) / 100 : numero(parcela?.valorPago);
    return STATUS_PAGOS.has(maiusculo(parcela?.statusParcela || parcela?.status)) || (previsto > 0 && pago >= previsto - 0.009);
  };

  const obterUsuario = () => global.usuarioLogado || global.usuarioAtual || global.firebase?.auth?.()?.currentUser || {};
  const obterCache = nome => Array.isArray(global[nome]) ? global[nome] : [];

  function montarCarteira({ clientes = [], vendas = [], parcelas = [], pagamentosHoje = [], historico = [], usuario = {}, hoje = hojeIso(), caixaId = "" } = {}) {
    const movimentoAtual = item => {
      const caixaRegistro = id(item.caixaId || item.idCaixa || item.caixaID || item.caixaAtualId);
      const diaRegistro = dataIso(item.dataOperacional || item.data || item.dataPagamento || item.criadoEmTexto);
      // O caixa informado tem prioridade absoluta, inclusive em reaberturas.
      // Só o legado sem caixaId pode ser associado pela data operacional.
      if (caixaId && caixaRegistro) return caixaRegistro === id(caixaId);
      return Boolean(diaRegistro && diaRegistro === hoje);
    };
    const movimentoValido = item => item?.excluido !== true && item?.cancelado !== true && item?.estornado !== true && !["CANCELADO", "CANCELADA", "ESTORNADO", "ESTORNADA"].includes(maiusculo(item?.status));
    const clientesValidos = clientes
      .filter(item => item?.excluido !== true)
      .filter(item => pertenceAoTenant(item, usuario))
      .filter(item => pertenceAoVendedor(item, usuario));

    const clientesPorId = new Map();
    clientesValidos.forEach(cliente => {
      const clienteId = id(cliente.id || cliente.clienteId || cliente.clienteOperacionalId);
      if (clienteId) clientesPorId.set(clienteId, cliente);
      const legadoId = id(cliente.clienteLegadoId);
      if (legadoId && !clientesPorId.has(legadoId)) clientesPorId.set(legadoId, cliente);
    });

    const vendasComPagamentoHoje = new Set(
      pagamentosHoje
        .filter(movimentoValido)
        .filter(item => pertenceAoTenant(item, usuario))
        .filter(movimentoAtual)
        .map(item => id(item.vendaId))
        .filter(Boolean)
    );

    const vendasValidas = vendas
      .filter(item => vendaAtiva(item) || vendasComPagamentoHoje.has(id(item.id || item.vendaId)))
      .filter(item => pertenceAoTenant(item, usuario))
      .filter(item => {
        const clienteId = id(item.clienteId || item.clienteOperacionalId);
        const clienteVinculado = clientesPorId.get(clienteId);
        // A carteira exibida é a carteira ATUAL do cliente, não a lista de
        // vendas criadas historicamente por este usuário. Uma transferência
        // altera a rota sem reescrever a autoria da venda.
        if (clienteId) return Boolean(clienteVinculado);
        return pertenceAoVendedor(item, usuario);
      })
      .filter(item => {
        const clienteId = id(item.clienteId || item.clienteOperacionalId);
        const clienteVinculado = clientesPorId.get(clienteId);
        const pagoNoCaixa = vendasComPagamentoHoje.has(id(item.id || item.vendaId));
        // QUITADO não gera cobrança fantasma só porque a venda antiga
        // conservou uma parcela ou um saldo desatualizado.
        if (clienteQuitado(clienteVinculado) && !pagoNoCaixa) return false;
        return saldoVenda(item) > 0.01 || saldoCliente(clienteVinculado) > 0.01 || pagoNoCaixa;
      });

    const vendasPorCliente = new Map();
    vendasValidas.forEach(venda => {
      const clienteId = id(venda.clienteId || venda.clienteOperacionalId);
      if (!clienteId) return;
      const atuais = vendasPorCliente.get(clienteId) || [];
      atuais.push(venda);
      vendasPorCliente.set(clienteId, atuais);
    });
    // Ordenar cada grupo uma única vez, preservando o critério e a rota.
    vendasPorCliente.forEach(grupo => grupo.sort((a, b) => numero(b.criadoEmMs || b.dataCriacaoMs || b.timestamp) - numero(a.criadoEmMs || a.dataCriacaoMs || a.timestamp)));

    const candidatos = new Map();
    const clientesComVenda = new Set();
    const contratosTransferidos = new Map();
    const contratosRenovadosHoje = new Set();
    vendasValidas.forEach(venda => {
      const clienteId = id(venda.clienteId || venda.clienteOperacionalId);
      if (!clienteId) return;
      const cliente = clientesPorId.get(clienteId) || {};
      const canonico = id(cliente.id || cliente.clienteOperacionalId || clienteId);
      const transferido = Boolean(cliente.transferidoEm && cliente.transferidoDeAuthUid &&
        id(cliente.transferidoParaAuthUid) === id(usuario.authUid || usuario.uid));
      const vendaId = id(venda.id || venda.vendaId);
      clientesComVenda.add(canonico);
      if (transferido && vendaId) {
        // Um cliente pode ter mais de um contrato autorizado em aberto.
        // A baixa usa o ID de cada contrato, nunca a autoria histórica.
        const chave = JSON.stringify([canonico, vendaId]);
        candidatos.set(chave, { cliente, clienteId: canonico, venda });
        contratosTransferidos.set(canonico, (contratosTransferidos.get(canonico) || 0) + 1);
      } else if (!candidatos.has(clienteId)) {
        const grupo = vendasPorCliente.get(clienteId) || [venda];
        const renovacoesAtivas = grupo.filter(v => vendaAtiva(v) && saldoVenda(v) > 0.01 &&
          maiusculo(v.tipoVenda || v.tipo).normalize("NFD").replace(/[\u0300-\u036f]/g, "").startsWith("RENOV"));
        const quitadasHoje = grupo.filter(v => ["QUITADO","QUITADA"].includes(maiusculo(v.statusVenda || v.status)) &&
          saldoVenda(v) <= 0.01 && vendasComPagamentoHoje.has(id(v.id || v.vendaId)));
        if (renovacoesAtivas.length && quitadasHoje.length) {
          // A quitação registrada no caixa permanece visível, sem ocupar o
          // lugar do novo contrato que foi efetivamente renovado no dia.
          // Cada baixa usa seu próprio ID de venda, não a ordem da consulta.
          contratosRenovadosHoje.add(clienteId);
          candidatos.set(clienteId, { cliente, venda: renovacoesAtivas.find(v => id(v.id || v.vendaId) === id(cliente.vendaAtivaId)) || renovacoesAtivas[0] });
          quitadasHoje.forEach(v => candidatos.set(JSON.stringify([clienteId, id(v.id || v.vendaId)]), { cliente, clienteId: canonico, venda: v, quitacaoAnterior: true }));
        } else {
          candidatos.set(clienteId, { cliente, venda: grupo[0] });
        }
      }
    });

    clientesValidos.filter(cliente => saldoCliente(cliente) > 0.01).forEach(cliente => {
      const clienteId = id(cliente.id || cliente.clienteId || cliente.clienteOperacionalId);
      if (!clienteId || clientesComVenda.has(clienteId) || candidatos.has(clienteId)) return;
      if (vendas.some(item => id(item.clienteId || item.clienteOperacionalId) === clienteId)) return;
      const venda = (vendasPorCliente.get(clienteId) || [])[0] || null;
      candidatos.set(clienteId, { cliente, venda });
    });

    const idsVendasNaCarteira = new Set(vendasValidas.map(v => id(v.id || v.vendaId)).filter(Boolean));
    const registroFilhoPermitido = item => {
      const vendaId = id(item.vendaId);
      // Parcelas da venda anterior acompanham o cliente transferido.
      // Não basta um campo vendedorId antigo para esconder uma parcela própria.
      if (vendaId) return idsVendasNaCarteira.has(vendaId);
      const vinculos = idsRegistroVendedor(item);
      return !vinculos.length || pertenceAoVendedor(item, usuario);
    };

    // Indexar uma vez evita percorrer toda a carteira para cada cliente.
    const agruparPorVenda = (registros, aceitar) => {
      const grupos = new Map();
      registros.forEach(item => {
        if (!pertenceAoTenant(item, usuario) || !registroFilhoPermitido(item) || !aceitar(item)) return;
        const chave = id(item.vendaId);
        const grupo = grupos.get(chave) || [];
        grupo.push(item);
        grupos.set(chave, grupo);
      });
      return grupos;
    };
    const parcelasPorVenda = agruparPorVenda(parcelas, item => item?.excluido !== true);
    const pagamentosPorVenda = agruparPorVenda(pagamentosHoje, item =>
      movimentoValido(item) && movimentoAtual(item));
    const visitasPorVenda = agruparPorVenda(historico, item =>
      movimentoValido(item) && maiusculo(item.tipo || item.acao || item.status) === "NAO_PAGAMENTO" && movimentoAtual(item));

    return Array.from(candidatos.entries()).map(([chave, origem]) => {
      const clienteId = origem.clienteId || chave;
      const cliente = origem.cliente || {};
      const venda = origem.venda || {};
      const vendaId = id(venda.id || venda.vendaId);
      const parcelasVenda = (parcelasPorVenda.get(vendaId) || [])
        .sort((a, b) => numero(a.numeroParcela) - numero(b.numeroParcela) || dataParcela(a).localeCompare(dataParcela(b)));

      const pagamentos = pagamentosPorVenda.get(vendaId) || [];

      const naoPagamentos = visitasPorVenda.get(vendaId) || [];

      const parcelaNominal = valorParcela(venda, parcelasVenda);
      const totalParcelas = Math.max(1, numero(venda.quantidadeParcelas || venda.numeroParcelas || parcelasVenda.length || 1));
      const valorPagoTotalParcelas = parcelasVenda.reduce((soma, item) => soma + (item.valorPagoCentavos != null ? numero(item.valorPagoCentavos) / 100 : numero(item.valorPago)), 0);
      const parcelasPagasInteiras = parcelasVenda.filter(parcelaPaga).length;
      const progresso = parcelaNominal > 0 ? Math.max(parcelasPagasInteiras, valorPagoTotalParcelas / parcelaNominal) : parcelasPagasInteiras;
      const parcelasAtivas = parcelasVenda.filter(item => !["CANCELADO", "CANCELADA", "ESTORNADO", "ESTORNADA"].includes(maiusculo(item.statusParcela || item.status)));
      const pendentes = parcelasAtivas.filter(item => !parcelaPaga(item));
      const vencidas = pendentes.filter(item => dataParcela(item) && dataParcela(item) < hoje);
      const proxima = pendentes.find(item => dataParcela(item)) || null;
      const primeiraCobranca = dataIso(venda.dataPrimeiraCobranca || venda.primeiraCobranca) ||
        parcelasAtivas.map(dataParcela).filter(Boolean).sort()[0] || "";
      // O contrato pode integrar a carteira financeira imediatamente, mas não
      // a rota de cobrança antes da primeira data contratada, nem após antecipação.
      const cobrancaIniciada = !primeiraCobranca || primeiraCobranca <= hoje;
      const proximaData = dataParcela(proxima) || (parcelasAtivas.length === 0 ? primeiraCobranca : "");

      let situacao = "EM_DIA";
      let diasIndicador = 0;
      if (vencidas.length) {
        situacao = "ATRASADO";
        diasIndicador = Math.max(1, Math.abs(diasEntre(dataParcela(vencidas[0]), hoje)));
      } else if (proximaData && proximaData > hoje && progresso > 0) {
        situacao = "ADIANTADO";
        diasIndicador = Math.max(1, diasEntre(hoje, proximaData));
      }

      const valorPagoHoje = pagamentos.reduce((soma, item) => soma + valorPagamento(item), 0);
      const parcelasRecebidasNesteCaixa = new Set(pagamentos.map(p=>id(p.parcelaId)).filter(Boolean));
      const recebimentoAgendado = parcelasVenda.some(p=>parcelasRecebidasNesteCaixa.has(id(p.id||p.parcelaId)) && dataParcela(p) && dataParcela(p)<=hoje);
      const comCobrancaHoje = cobrancaIniciada && (recebimentoAgendado || pendentes.some(item => dataParcela(item) && dataParcela(item) <= hoje) || proximaData === hoje);
      const pagoHoje = valorPagoHoje > 0.009;
      const naoPagoHoje = !pagoHoje && naoPagamentos.length > 0;
      // O gestor pode registrar NÃO PAGO por encerramento sem visita. Isso
      // baixa a situação do dia, mas não comprova visita física do vendedor.
      const naoPagoSemVisitaGerencial = naoPagoHoje && naoPagamentos.every(item =>
        item.semBaixaGerencial === true || maiusculo(item.origem) === "FECHAMENTO_GERENCIAL");
      const pendenteHoje = comCobrancaHoje && !pagoHoje && !naoPagoHoje;
      const saldo = vendaId ? saldoVenda(venda) : saldoCliente(cliente);

      return {
        vendaId,
        clienteId,
        cliente,
        venda,
        contratoTransferidoMultiplo: (contratosTransferidos.get(clienteId) || 0) > 1,
        renovacaoNoDia: contratosRenovadosHoje.has(id(venda.clienteId || venda.clienteOperacionalId)),
        quitacaoAnterior: origem.quitacaoAnterior === true,
        parcelas: parcelasVenda,
        clienteNome: texto(primeiroValor(cliente, ["nome", "nomeCompleto"]) || primeiroValor(venda, ["clienteNome", "nomeCliente", "clienteNomeCompleto"]) || "Cliente"),
        clienteApelido: texto(primeiroValor(cliente, ["apelido", "nomeFantasia"]) || primeiroValor(venda, ["clienteApelido", "apelidoCliente"])),
        telefone: texto(primeiroValor(cliente, ["telefonePrincipal", "telefone", "celular", "whatsapp"]) || primeiroValor(venda, ["telefonePrincipal", "telefone", "clienteTelefone"])),
        documento: texto(primeiroValor(cliente, ["documento", "cpfCnpj", "cpf", "cnpj"]) || primeiroValor(venda, ["documento", "clienteDocumento"])),
        saldoDevedor: saldo,
        saldoClienteTotal: ["saldoDevedorCentavos","saldoDevedor","saldoAtual","saldo","valorEmAberto"].some(k=>cliente[k]!=null) ? saldoCliente(cliente) : saldo,
        valorParcela: parcelaNominal,
        valorPagoHoje,
        totalParcelas,
        progresso,
        progressoTexto: `${formatarNumero(progresso)}/${totalParcelas}`,
        situacao,
        diasIndicador,
        cobrancaIniciada,
        comCobrancaHoje,
        pagoHoje,
        naoPagoHoje,
        naoPagoSemVisitaGerencial,
        pendenteHoje,
        proximaCobranca: proximaData,
        proximaCobrancaTexto: formatarProximaCobranca(proximaData, hoje),
        podeOperar: Boolean(vendaId)
      };
    }).filter(item => item.saldoDevedor > 0.01 || item.pagoHoje || item.naoPagoHoje);
  }

  function formatarNumero(valor) {
    const n = numero(valor);
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
  }

  function formatarProximaCobranca(data, hoje = hojeIso()) {
    if (!data) return "Sem data";
    const diferenca = diasEntre(hoje, data);
    if (diferenca === 0) return "Hoje";
    if (diferenca < 0) return `${Math.abs(diferenca)} dia(s) em atraso`;
    return `Em ${diferenca} dia(s)`;
  }

  function statusVisual(item) {
    if (item.pagoHoje) return { chave: "PAGO", titulo: "Pago hoje", cor: "#16a34a", classe: "is-paid" };
    if (item.naoPagoHoje) return { chave: "NAO_PAGO", titulo: item.naoPagoSemVisitaGerencial ? "Não pago por encerramento gerencial (sem visita confirmada)" : "Não pago hoje", cor: "#dc2626", classe: "is-unpaid" };
    if (item.pendenteHoje) return { chave: "PENDENTE", titulo: "Sem baixa no dia", cor: "#cbd5e1", classe: "is-pending" };
    return { chave: "SEM_ROTA", titulo: "Sem cobrança hoje", cor: "#94a3b8", classe: "is-neutral" };
  }

  function baixaVisual(item, sync) {
    const sincronizando = sync?.status === "QUEUED" || sync?.status === "PROCESSING";
    if (sincronizando && sync.tipo === "PAGAMENTO") return { sincronizando, pagoHoje: true, naoPagoHoje: false };
    if (sincronizando && sync.tipo === "NAO_PAGAMENTO") return { sincronizando, pagoHoje: false, naoPagoHoje: true };
    return { sincronizando, pagoHoje: !!item.pagoHoje, naoPagoHoje: !!item.naoPagoHoje };
  }

  function situacaoVisual(item) {
    if (item.situacao === "ATRASADO") return `Atrasado ${numero(item.diasIndicador)} dia(s)`;
    if (item.situacao === "ADIANTADO") return `Adiantado ${numero(item.diasIndicador)} dia(s)`;
    return "Em dia";
  }

  function corSituacao(item, config = global.configuracoesEmpresa || global.configEmpresa || {}) {
    const c=config.clientes||{},faixas=c.atraso||{},cores={ADIANTADO:'#2563eb',EM_DIA:'#16a34a',ATENCAO:'#eab308',ATRASO:'#f97316',ATRASO_GRAVE:'#dc2626'};
    for(const status of Array.isArray(c.status)?c.status:[]) if(status.ativo!==false&&/^#[0-9a-f]{6}$/i.test(status.cor||'')) cores[maiusculo(status.chave)]=status.cor;
    const amarelo=Number(faixas.amareloDias||5),vermelho=Number(faixas.vermelhoDias||10),laranja=Number(faixas.laranjaDias||vermelho),dias=numero(item.diasIndicador);
    if(item.situacao==='ADIANTADO')return cores.ADIANTADO;
    if(item.situacao==='ATRASADO'){if(dias>=vermelho)return cores.ATRASO_GRAVE;if(laranja<vermelho&&dias>=laranja)return cores.ATRASO;if(dias>=amarelo)return cores.ATENCAO;}
    return cores.EM_DIA;
  }

  const formatoBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  function moeda(valor) {
    try {
      if (typeof global.moeda === "function") return global.moeda(numero(valor));
    } catch (_) {}
    return formatoBRL.format(numero(valor));
  }

  function escapar(valor) {
    return texto(valor).replace(/[&<>'"]/g, caractere => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" }[caractere]));
  }

  function telefoneWhatsapp(valor) {
    let digitos = texto(valor).replace(/\D/g, "");
    if (!digitos) return "";
    if (!digitos.startsWith("55")) digitos = `55${digitos}`;
    return digitos;
  }

  function apresentacaoBaixa(item) {
    const sync = global.IntegroVendedorAsync?.statusDaCobranca?.(item);
    const { sincronizando, pagoHoje, naoPagoHoje } = baixaVisual(item, sync);
    const status = statusVisual({ ...item, pagoHoje, naoPagoHoje });
    const bloquear = !item.podeOperar || sincronizando || (typeof global.caixaEstaFechado === "function" && global.caixaEstaFechado());
    const syncMeta = sincronizando
      ? { classe: "sync-processing", texto: "Sincronizando" }
      : sync?.status === "CONFIRMED"
        ? { classe: "sync-confirmed", texto: "Confirmado" }
        : sync?.status === "FAILED"
          ? { classe: "sync-failed", texto: "Falhou" }
          : null;
    const syncBadge = syncMeta ? '<span role="status" class="cobranca-chip-status vendedor-sync-badge ' + syncMeta.classe + '">' + escapar(syncMeta.texto) + '</span>' : "";
    return { pagoHoje, naoPagoHoje, status, bloquear, syncBadge };
  }

  function atualizarCardBaixa(vendaId) {
    const registro = cobrancasRenderizadas.get(id(vendaId));
    const lista = global.document?.getElementById("listaCobrancas");
    if (!registro || !lista || !global.CSS?.escape) return false;
    // Reaplique os filtros no mesmo turno do clique. Uma baixa em envio não
    // pertence à lista de trabalho "Sem baixa"; falhas voltam à lista pelo
    // estado real, sem alterar o saldo, histórico ou contadores financeiros.
    const filtros = filtrosAtivos();
    if (filtros.pendentes || filtros.pagos || filtros.naoPagos) {
      renderizar();
      return true;
    }
    const elemento = lista.querySelector(`.cobranca-card-operacional[data-venda-id="${global.CSS.escape(id(vendaId))}"]`);
    const lateral = elemento?.querySelector(".cobranca-lateral-clean");
    const linhaStatus = elemento?.querySelector(".cobranca-status-row");
    const pago = elemento?.querySelector(".btn-pago-clean");
    const naoPago = elemento?.querySelector(".btn-nao-pago-clean");
    if (!lateral || !linhaStatus || !pago || !naoPago) return false;

    const visual = apresentacaoBaixa(registro);
    elemento.classList.remove("is-paid", "is-unpaid", "is-pending", "is-neutral");
    elemento.classList.add(visual.status.classe);
    lateral.style.background = visual.status.cor;
    for (const [botao, ativo] of [[pago, visual.pagoHoje], [naoPago, visual.naoPagoHoje]]) {
      botao.disabled = visual.bloquear;
      botao.classList.toggle("is-active", ativo);
      botao.setAttribute("aria-pressed", String(ativo));
    }
    pago.title=registro.pagoHoje?"Editar pagamento lançado":registro.naoPagoHoje?"Alterar esta baixa para pagamento":"Registrar pagamento";
    naoPago.title=registro.pagoHoje?"Alterar esta baixa para não pagamento":registro.naoPagoHoje?"Editar não pagamento":"Registrar não pagamento";
    linhaStatus.querySelector(".vendedor-sync-badge")?.remove();
    if (visual.syncBadge) linhaStatus.insertAdjacentHTML("beforeend", visual.syncBadge);
    // O visual do envio pendente não representa o HTML anterior confirmado.
    elemento.__integroCobrancaHtml = null;
    lista.__integroCarteiraHtml = null;
    return true;
  }

  function card(item, formatarMoeda = moeda) {
    if(typeof formatarMoeda !== "function") formatarMoeda=moeda;
    // O destaque segue a escolha. Os valores seguem os registros confirmados.
    const { pagoHoje, naoPagoHoje, status, bloquear, syncBadge } = apresentacaoBaixa(item);
    const corFinanceira = corSituacao(item);
    const nome = item.clienteNome || "Cliente";
    const apelido = item.clienteApelido || nome;
    const total = Math.max(1, numero(item.totalParcelas));
    const progresso = Math.max(0, numero(item.progresso));
    const percentual = Math.max(0, Math.min(100, Math.round((progresso / total) * 100)));
    const whatsapp = telefoneWhatsapp(item.telefone);

    return `
      <article class="cobranca-card-operacional ${status.classe}" data-cliente-id="${escapar(item.clienteId)}" data-venda-id="${escapar(item.vendaId)}" data-av-baixa-renderizada tabindex="0" title="Abrir opções do cliente" onclick="abrirOpcoesCardCobranca(event,this)" onkeydown="if(event.target===this &amp;&amp; (event.key==='Enter'||event.key===' ')){event.preventDefault();abrirOpcoesCardCobranca(event,this)}">
        <span class="cobranca-lateral-clean" style="background:${status.cor}" aria-hidden="true"></span>
        <div class="cobranca-status-row av-cobranca-status" style="--av-cobranca-status:${corFinanceira}">
            <span class="cobranca-chip-status cobranca-situacao-financeira" style="color:${corFinanceira};background:${corFinanceira}18;border-color:${corFinanceira}55">${escapar(situacaoVisual(item))}</span>
            ${syncBadge}
        </div>

        <div class="cobranca-cliente-clean">
          <div class="cobranca-cliente-linha">
            <span class="av-client-avatar" aria-hidden="true">${escapar(String(apelido || nome || "?").trim().split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0].toUpperCase()).join("") || "?")}</span>
            <div class="cobranca-identidade-clean">
              <strong class="apelido-cliente-cobranca">${escapar(apelido)}</strong>
              <small class="nome-cliente-cobranca">${escapar(nome)}</small>
              ${item.contratoTransferidoMultiplo ? `<small>Contrato ${escapar(item.venda?.codigo || item.venda?.numero || item.vendaId.slice(-8))}</small>` : ""}
              ${item.renovacaoNoDia ? `<small>${item.quitacaoAnterior ? "Contrato quitado hoje" : "Renovação ativa"}</small>` : ""}
            </div>
            <button class="cobranca-whatsapp-btn" type="button" ${whatsapp ? "" : "disabled"} title="Enviar mensagem pelo WhatsApp" aria-label="Enviar mensagem pelo WhatsApp para ${escapar(apelido)}" onclick="event.stopPropagation(); abrirWhatsAppClienteCobranca('${escapar(item.clienteId)}','${escapar(item.vendaId)}')">
              <span class="material-symbols-rounded" aria-hidden="true">send</span>
            </button>
          </div>

          <div class="cobranca-progress-clean">
            <div class="cobranca-progresso-topo"><span>Progresso de parcelas</span><strong>${escapar(item.progressoTexto)}</strong></div>
            <div class="cobranca-progresso-wrap"><span class="cobranca-progresso-fill" style="width:${percentual}%"></span></div>
          </div>
        </div>

        <div class="cobranca-metricas-clean">
          <div class="cobranca-mini-clean"><span>Saldo devedor</span><strong>${formatarMoeda(item.saldoDevedor)}</strong></div>
          <div class="cobranca-mini-clean"><span>Parcela esperada</span><strong>${formatarMoeda(item.valorParcela)}</strong></div>
          <div class="cobranca-mini-clean"><span>Pago no dia</span><strong>${item.valorPagoHoje > 0 ? formatarMoeda(item.valorPagoHoje) : "R$ 0,00"}</strong></div>
        </div>

        <div class="cobranca-actions-clean">
          <button class="btn btn-pago-clean ${pagoHoje ? "is-active" : ""}" type="button" aria-pressed="${pagoHoje ? "true" : "false"}" title="${item.pagoHoje?"Editar pagamento lançado":item.naoPagoHoje?"Alterar esta baixa para pagamento":"Registrar pagamento"}" ${bloquear ? "disabled" : ""} onclick="event.stopPropagation(); abrirPagamentoCliente('${escapar(item.vendaId)}')"><span class="material-symbols-rounded">check_circle</span><span>Pago</span></button>
          <button class="btn btn-nao-pago-clean ${naoPagoHoje ? "is-active" : ""}" type="button" aria-pressed="${naoPagoHoje ? "true" : "false"}" ${bloquear ? "disabled" : ""} title="${item.pagoHoje?"Alterar esta baixa para não pagamento":item.naoPagoHoje?"Editar não pagamento":"Registrar não pagamento"}" onclick="event.stopPropagation(); abrirNaoPagamentoVenda('${escapar(item.vendaId)}')"><span class="material-symbols-rounded">cancel</span><span>Não pago</span></button>
        </div>
      </article>`;
  }

  function dadosAtuais(caixaConsulta) {
    return montarCarteira({
      clientes: obterCache("clientesCache"),
      vendas: obterCache("vendasCache"),
      parcelas: obterCache("parcelasCache"),
      pagamentosHoje: obterCache("pagamentosHojeCache"),
      historico: obterCache("historicoCobrancasCache"),
      usuario: obterUsuario(),
      caixaId: typeof caixaConsulta === "string" ? caixaConsulta : global.obterCaixaAbertoVendedor?.()?.id || global.caixaAtual?.id || "",
      hoje: (typeof global.obterDataCaixaVendedor === "function" ? global.obterDataCaixaVendedor() : hojeIso())
    }).filter(item => item.saldoDevedor > 0.01 || item.pagoHoje || item.naoPagoHoje);
  }

  function filtrosAtivos() {
    const marcado = id => global.document?.getElementById(id)?.checked === true;
    return {
      carteiraCompleta: marcado("filtroCobrancaCarteiraCompleta"),
      pendentes: marcado("filtroCobrancaPendente"),
      pagos: marcado("filtroCobrancaPago"),
      naoPagos: marcado("filtroCobrancaNaoPago"),
      atrasados: marcado("filtroCobrancaAtrasado"),
      emDia: marcado("filtroCobrancaEmDia"),
      adiantados: marcado("filtroCobrancaAdiantado")
    };
  }

  function aplicarFiltros(lista) {
    const normalizarBusca = valor => texto(valor).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
    const digitos = valor => texto(valor).replace(/\D/g, "");
    const termo = normalizarBusca(global.document?.getElementById("buscaCobrancaInput")?.value);
    const termoNumerico = /^[0-9+()./\s-]+$/.test(termo) ? digitos(termo) : "";
    const filtros = filtrosAtivos();
    return lista.filter(item => {
      if (item.cobrancaIniciada === false) return false;
      if (filtros.carteiraCompleta && !(Number(item.saldoClienteTotal ?? item.saldoDevedor) > 0.01)) return false;
      if (!filtros.carteiraCompleta && !item.comCobrancaHoje) return false;
      if (termo) {
        const campos = [item.clienteNome, item.clienteApelido, item.telefone, item.documento];
        const correspondente = normalizarBusca(campos.join(" ")).includes(termo) ||
          (termoNumerico && [item.telefone, item.documento].some(valor => digitos(valor).includes(termoNumerico)));
        if (!correspondente) return false;
      }
      const filtraStatus = filtros.pendentes || filtros.pagos || filtros.naoPagos;
      const filtraSituacao = filtros.atrasados || filtros.emDia || filtros.adiantados;
      if (filtraStatus) {
        // Só a projeção de navegação usa a intenção em andamento. O card
        // continua identificando o envio e bloqueando repetição; dadosAtuais,
        // resumoHoje e fechamento continuam usando lançamentos confirmados.
        const visual = baixaVisual(item, global.IntegroVendedorAsync?.statusDaCobranca?.(item));
        const pendente = item.pendenteHoje && !(visual.sincronizando && (visual.pagoHoje || visual.naoPagoHoje));
        if (!((filtros.pendentes && pendente) || (filtros.pagos && visual.pagoHoje) || (filtros.naoPagos && visual.naoPagoHoje))) return false;
      }
      if (filtraSituacao && !((filtros.atrasados && item.situacao === "ATRASADO") || (filtros.emDia && item.situacao === "EM_DIA") || (filtros.adiantados && item.situacao === "ADIANTADO"))) return false;
      return true;
    });
  }

  // Quantidades independentes por filtro: cada contador usa a mesma rota/carteira,
  // sem ser reduzido pelos outros checkboxes selecionados.
  function atualizarContagensFiltrosCobranca(carteira) {
    const carteiraCompleta = filtrosAtivos().carteiraCompleta;
    const base = carteira.filter(item => item.cobrancaIniciada !== false && (carteiraCompleta
      ? Number(item.saldoClienteTotal ?? item.saldoDevedor) > 0.01
      : item.comCobrancaHoje));
    const visuais = base.map(item => ({item, visual: baixaVisual(item, global.IntegroVendedorAsync?.statusDaCobranca?.(item))}));
    const contagens = {
      pendentes: visuais.filter(({item,visual}) => item.pendenteHoje && !(visual.sincronizando && (visual.pagoHoje || visual.naoPagoHoje))).length,
      pagos: visuais.filter(({visual}) => visual.pagoHoje).length,
      naoPagos: visuais.filter(({visual}) => visual.naoPagoHoje).length,
      atrasados: base.filter(item => item.situacao === "ATRASADO").length,
      emDia: base.filter(item => item.situacao === "EM_DIA").length,
      adiantados: base.filter(item => item.situacao === "ADIANTADO").length
    };
    global.document?.querySelectorAll("[data-cobranca-contagem]")?.forEach(elemento => {
      const chave = elemento.dataset.cobrancaContagem;
      if (!Object.prototype.hasOwnProperty.call(contagens, chave)) return;
      const total = String(contagens[chave]);
      if (elemento.textContent !== total) elemento.textContent = total;
    });
  }

  function ordenar(lista) {
    const tipo = global.document?.getElementById("ordenarCobrancas")?.value || "prioridade_rota";
    const ordenadores = {
      prioridade_rota: (a, b) => Number(a.pagoHoje || a.naoPagoHoje) - Number(b.pagoHoje || b.naoPagoHoje)
        || Number(b.situacao === "ATRASADO") - Number(a.situacao === "ATRASADO")
        || b.diasIndicador * Number(b.situacao === "ATRASADO") - a.diasIndicador * Number(a.situacao === "ATRASADO")
        || Number(b.comCobrancaHoje) - Number(a.comCobrancaHoje)
        || (a.proximaCobranca || "9999").localeCompare(b.proximaCobranca || "9999")
        || (a.clienteApelido || a.clienteNome).localeCompare(b.clienteApelido || b.clienteNome, "pt-BR"),
      nome_az: (a, b) => (a.clienteApelido || a.clienteNome).localeCompare(b.clienteApelido || b.clienteNome, "pt-BR"),
      nome_za: (a, b) => (b.clienteApelido || b.clienteNome).localeCompare(a.clienteApelido || a.clienteNome, "pt-BR"),
      saldo_maior: (a, b) => b.saldoDevedor - a.saldoDevedor,
      saldo_menor: (a, b) => a.saldoDevedor - b.saldoDevedor,
      parcela_maior: (a, b) => b.valorParcela - a.valorParcela,
      parcela_menor: (a, b) => a.valorParcela - b.valorParcela,
      em_dia: (a, b) => Number(b.situacao === "EM_DIA") - Number(a.situacao === "EM_DIA"),
      atrasado: (a, b) => Number(b.situacao === "ATRASADO") - Number(a.situacao === "ATRASADO") || b.diasIndicador - a.diasIndicador,
      adiantado: (a, b) => Number(b.situacao === "ADIANTADO") - Number(a.situacao === "ADIANTADO") || b.diasIndicador - a.diasIndicador
    };
    return [...lista].sort(ordenadores[tipo] || ordenadores.prioridade_rota);
  }

  function resumoHoje({ carteira = [], pagamentos = [], usuario = {}, hoje = hojeIso() } = {}) {
    const vendasDaCarteira = new Set(carteira.map(item => id(item.vendaId)).filter(Boolean));
    const pendentes = carteira.filter(item => item.pendenteHoje);
    const priorizados = [...pendentes].sort((a, b) =>
      Number(b.situacao === "ATRASADO") - Number(a.situacao === "ATRASADO") ||
      b.diasIndicador * Number(b.situacao === "ATRASADO") - a.diasIndicador * Number(a.situacao === "ATRASADO") ||
      (a.proximaCobranca || "9999").localeCompare(b.proximaCobranca || "9999") ||
      (a.clienteApelido || a.clienteNome).localeCompare(b.clienteApelido || b.clienteNome, "pt-BR"));
    const recebidoCentavos = pagamentos.filter(item => item.excluido !== true && item.__integroOtimista !== true && item.estornado !== true && !["CANCELADO", "CANCELADA", "ESTORNADO", "ESTORNADA"].includes(maiusculo(item.status)))
      .filter(item => pertenceAoTenant(item, usuario))
      .filter(item => pertenceAoVendedor(item, usuario) || (idsRegistroVendedor(item).length === 0 && vendasDaCarteira.has(id(item.vendaId))))
      .filter(item => dataIso(item.dataOperacional || item.data || item.dataPagamento || item.criadoEmTexto) === hoje)
      .reduce((soma, item) => soma + Math.round(valorPagamento(item) * 100), 0);
    return {
      recebidoHoje: recebidoCentavos / 100,
      previstoHoje: carteira.filter(item => item.comCobrancaHoje).reduce((total,item) => total + Math.round(Number(item.valorParcela || 0)*100),0)/100,
      pendentes: pendentes.length,
      atrasados: pendentes.filter(item => item.situacao === "ATRASADO").length,
      // Não inflar visitas: encerramento gerencial é uma decisão administrativa.
      visitados: carteira.filter(item => item.cobrancaIniciada !== false && (item.pagoHoje || (item.naoPagoHoje && !item.naoPagoSemVisitaGerencial))).length,
      proxima: priorizados[0] || null
    };
  }

  // Recalcular carteira/filtros sempre; poupar apenas a reconstrução do DOM
  // dos cartões cujo conteúdo integral permaneceu idêntico.
  function reconciliarCartoes(listaEl, cartoes, html, contexto) {
    const filhos = listaEl.children;
    const montarTudo = () => {
      listaEl.innerHTML = html;
      if (listaEl.children?.length === cartoes.length)
        Array.from(listaEl.children).forEach((no, i) => { no.__integroCobrancaHtml = cartoes[i]; });
    };
    if (contexto && listaEl.__integroCarteiraHtml === html && listaEl.__integroCarteiraContexto === contexto) return;
    if (!contexto || listaEl.__integroCarteiraContexto !== contexto || !filhos?.length ||
        !cartoes.length || typeof listaEl.insertBefore !== "function" ||
        typeof global.document?.createElement !== "function") {
      montarTudo();
    } else {
      const porHtml = new Map();
      for (const no of Array.from(filhos)) {
        if (typeof no.__integroCobrancaHtml !== "string") continue;
        const grupo = porHtml.get(no.__integroCobrancaHtml) || [];
        grupo.push(no);
        porHtml.set(no.__integroCobrancaHtml, grupo);
      }
      const selecionados = cartoes.map(cartao => porHtml.get(cartao)?.shift() || null);
      const preservar = new Set(selecionados.filter(Boolean));
      // Remova apenas os cartões alterados/filtrados, antes de reordenar.
      for (const no of Array.from(filhos)) if (!preservar.has(no)) no.remove();
      const template = global.document.createElement("template");
      cartoes.forEach((cartao, i) => {
        let no = selecionados[i];
        if (!no) {
          template.innerHTML = cartao;
          no = template.content.firstElementChild;
          no.__integroCobrancaHtml = cartao;
        }
        const atual = listaEl.children[i] || null;
        if (atual !== no) listaEl.insertBefore(no, atual);
      });
    }
    listaEl.__integroCarteiraHtml = html;
    listaEl.__integroCarteiraContexto = contexto;
  }

  function renderizar() {
    const listaEl = global.document?.getElementById("listaCobrancas");
    if (!listaEl) return [];
    const caixaConsulta = id(global.obterCaixaAbertoVendedor?.()?.id || global.caixaAtual?.id || "");
    const carteira = dadosAtuais(caixaConsulta);
    global.IntegroVendedorUnificado?.renderHoje?.(carteira);
    const lista = ordenar(aplicarFiltros(carteira));
    cobrancasRenderizadas = new Map(lista.filter(item => item.vendaId).map(item => [item.vendaId, item]));
    atualizarContagensFiltrosCobranca(carteira);
    // Reutiliza apenas a formatação do mesmo valor nesta pintura, nunca saldo
    // ou estado entre eventos. Parcelas de mesmo valor são muito frequentes.
    const formatos=new Map(),formatar=valor=>{if(!formatos.has(valor))formatos.set(valor,moeda(valor));return formatos.get(valor);};
    const cartoes = lista.map(item=>card(item,formatar));
    const html = cartoes.length ? cartoes.join("") : `
      <div class="empty-state-operacao">
        <strong>Nenhum cliente encontrado</strong>
        <p>Não há clientes com saldo devedor em aberto nos filtros selecionados.</p>
      </div>`;
    const usuario = obterUsuario();
    const uid = id(global.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    const tenant = tenantUsuario(usuario);
    const contexto = uid && tenant ? JSON.stringify([uid, tenant,
      global.IntegroV27Session?.sessionId?.() || "",
      caixaConsulta]) : "";
    reconciliarCartoes(listaEl, cartoes, html, contexto);
    try { global.atualizarEstadoBotaoFechamento?.(); } catch (_) {}
    try { global.aplicarBloqueioCaixaFechado?.(); } catch (_) {}
    return lista;
  }

  function abrirAba(aba = "cobrancas") {
    const cobrancas = global.document?.getElementById("abaCobrancas");
    const vendas = global.document?.getElementById("abaVendasDia");
    const btnCobrancas = global.document?.getElementById("tabCobrancasBtn");
    const btnVendas = global.document?.getElementById("tabVendasDiaBtn");
    const btnNovaVenda = global.document?.getElementById("btnNovaVendaOperacao");
    const mostrarCobrancas = aba !== "vendas";
    if (cobrancas) cobrancas.style.display = mostrarCobrancas ? "block" : "none";
    if (vendas) vendas.style.display = mostrarCobrancas ? "none" : "block";
    btnCobrancas?.classList.toggle("active", mostrarCobrancas);
    btnVendas?.classList.toggle("active", !mostrarCobrancas);
    if (btnNovaVenda) btnNovaVenda.style.display = mostrarCobrancas ? "none" : "inline-flex";
    const titulo = global.document?.getElementById("pageTitle");
    const subtitulo = global.document?.getElementById("pageSubtitle");
    if (titulo) titulo.textContent = "Operação";
    if (subtitulo) subtitulo.textContent = mostrarCobrancas ? "Carteira de cobranças e situação diária dos clientes." : "Vendas vinculadas ao vendedor, incluindo o histórico da carteira.";
    if (mostrarCobrancas) renderizar(); else global.renderVendasDia?.();
  }

  function garantirMenu() {
    const botao = Array.from(global.document?.querySelectorAll(".sidebar button, .menu-item") || []).find(item => {
      const onclick = item.getAttribute?.("onclick") || "";
      return onclick.includes("trocarTela('cobrancas'") || item.dataset?.modulo === "cobrancas";
    });
    if (!botao) return;
    botao.dataset.modulo = "cobrancas";
    const label = botao.querySelector(".menu-label") || botao.querySelector(".menu-left") || botao;
    if (label.classList?.contains("menu-left")) {
      const nosTexto = Array.from(label.childNodes).filter(no => no.nodeType === 3);
      if (nosTexto.length) nosTexto[nosTexto.length - 1].textContent = " Operação";
    } else if (label.classList?.contains("menu-label")) label.textContent = "Operação";
  }

  function instalar() {
    if (global.__integroVendedorOperacaoConsolidada) return;
    global.__integroVendedorOperacaoConsolidada = true;
    global.abrirOpcoesCardCobranca = (evento, card) => {
      if (evento.target?.closest?.("button,a,input,select,textarea,label,[role=button]")) return;
      return global.abrirDrawerClienteVendedor?.(card.dataset.clienteId);
    };
    global.montarCobrancasPorVenda = dadosAtuais;
    global.cardCobrancaCliente = card;
    global.renderCobrancas = renderizar;
    global.abrirAbaVendasCobrancas = abrirAba;
    global.statusVisualCobranca = statusVisual;
    global.abrirWhatsAppClienteCobranca = function (clienteId, vendaId) {
      const item = dadosAtuais().find(registro => registro.clienteId === id(clienteId) || registro.vendaId === id(vendaId));
      const numeroWhats = telefoneWhatsapp(item?.telefone);
      if (!numeroWhats) return global.notificarIntegro?.("Cliente sem telefone cadastrado para cobrança.");
      global.open(`https://wa.me/${numeroWhats}`, "_blank", "noopener,noreferrer");
    };
    garantirMenu();
    global.document.addEventListener("integro:usuario-validado", () => setTimeout(() => {
      garantirMenu();
      const tela = global.document.getElementById("abaCobrancas");
      if (tela && tela.style.display !== "none") renderizar();
    }, 0));
    global.document.addEventListener("DOMContentLoaded", garantirMenu, { once: true });
  }

  return {
    instalar,
    montarCarteira,
    resumoHoje,
    pertenceAoVendedor,
    pertenceAoTenant,
    statusVisual,
    baixaVisual,
    atualizarCardBaixa,
    situacaoVisual,
    corSituacao,
    formatarProximaCobranca,
    _internals: { aplicarFiltros, numero, saldoVenda, saldoCliente, vendaAtiva, dataParcela, parcelaPaga, diasEntre }
  };
});
