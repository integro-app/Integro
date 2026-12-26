"use strict";

const core = require("./financial-core");

function criarPagamentosFinanceirosEmpresariais({ admin, functions, db }) {
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const texto = core.texto;
  const status = core.normalizarStatus;

  function erro(codigo, mensagem) { throw new functions.https.HttpsError(codigo, mensagem); }
  function idSeguro(valor) { return texto(valor).replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 500); }
  function perfil(usuario = {}) { return status(usuario.tipoUsuario || usuario.tipo || usuario.role || usuario.perfil || usuario.cargoChave || usuario.cargo); }
  function mapasPermissao(usuario = {}) { return [usuario.usarPermissoesPersonalizadas===true ? usuario.permissoesUsuario : usuario.permissoes].filter(Boolean); }
  function podeVerFinanceiro(usuario={}) { return perfil(usuario)==="MASTER_LOCAL" || mapasPermissao(usuario).some(map=>map.controleFinanceiro?.ver===true); }
  function permissaoGlobalPagamento(usuario = {}) {
    const role = perfil(usuario);
    if (["MASTER_LOCAL", "GERENTE", "FINANCEIRO", "SUPERVISOR_FINANCEIRO"].includes(role)) return true;
    return mapasPermissao(usuario).some(map => map?.controleFinanceiro?.pagar === true || map?.controleFinanceiro?.baixar === true || map?.controleFinanceiro?.editar === true);
  }
  function podePagarConta(usuario, uid, conta) {
    if (!podeVerFinanceiro(usuario)) return false;
    if (permissaoGlobalPagamento(usuario)) return true;
    return [conta.criadoPorAuthUid, conta.responsavelAuthUid, conta.atribuidoAuthUid].map(texto).includes(uid);
  }

  async function sessao(contexto) {
    const uid = texto(contexto?.auth?.uid);
    if (!uid) erro("unauthenticated", "Sessão não autenticada.");
    const snap = await db.collection("usuarios").doc(uid).get();
    if (!snap.exists) erro("permission-denied", "Usuário não encontrado.");
    const usuario = snap.data() || {};
    if (texto(usuario.authUid) !== uid || usuario.acessoLiberado !== true || ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(status(usuario.status))) erro("permission-denied", "Usuário sem acesso ao ÍNTEGRO.");
    const tenantId = texto(usuario.clientePlataformaId);
    if (!tenantId) erro("failed-precondition", "Usuário sem empresa vinculada.");
    return { uid, usuario, tenantId };
  }

  function validarId(valor, nome) {
    const id = texto(valor);
    if (!id || id.includes("/") || id.length > 1000) erro("invalid-argument", `${nome} inválido.`);
    return id;
  }
  function centavosEntrada(valor, nome, permitirZero = true) {
    const n = Number(valor);
    if (!Number.isInteger(n) || n < 0 || (!permitirZero && n === 0)) erro("invalid-argument", `${nome} inválido.`);
    return n;
  }
  function validarTenant(dados, tenantId) { if (texto(dados?.clientePlataformaId) !== tenantId) erro("permission-denied", "Conta não pertence à empresa atual."); }

  function podeAprovarFinanceiro(usuario = {}) {
    const role = perfil(usuario);
    return podeVerFinanceiro(usuario) && (["MASTER_LOCAL", "GERENTE", "SUPERVISOR_FINANCEIRO"].includes(role) || usuario.responsavelFinanceiro === true ||
      mapasPermissao(usuario).some(map=>map.controleFinanceiro?.aprovar===true));
  }

  async function configuracaoFinanceira(tenantId) {
    const snap = await db.collection("configuracoes_empresas").doc(tenantId).get();
    return snap.exists ? (snap.data()?.financeiro || {}) : {};
  }

  function sanitizarEntradaPagamento(entrada = {}) {
    return {
      contaId: texto(entrada.contaId), operacaoId: texto(entrada.operacaoId),
      valorPagoCentavos: Number(entrada.valorPagoCentavos || 0), jurosCentavos: Number(entrada.jurosCentavos || 0),
      multaCentavos: Number(entrada.multaCentavos || 0), descontoCentavos: Number(entrada.descontoCentavos || 0),
      dataPagamento: texto(entrada.dataPagamento), formaPagamento: texto(entrada.formaPagamento), bancoContaId: texto(entrada.bancoContaId),
      observacao: texto(entrada.observacao), modoPagamento: texto(entrada.modoPagamento || entrada.modo),
      quitarIntegralmente: entrada.quitarIntegralmente === true, reprogramarSaldo: entrada.reprogramarSaldo === true,
      novoVencimentoSaldo: texto(entrada.novoVencimentoSaldo), motivoDiferenca: texto(entrada.motivoDiferenca),
      comprovantes: Array.isArray(entrada.comprovantes) ? entrada.comprovantes.slice(0, 10) : []
    };
  }

  async function criarSolicitacaoPagamentoRetroativo({ entrada, uid, usuario, tenantId }) {
    const requestId = `fpr_${idSeguro(entrada.contaId)}_${idSeguro(entrada.operacaoId)}`;
    const ref = db.collection("financeiro_solicitacoes").doc(requestId);
    const contaRef = db.collection("financeiro_contas").doc(entrada.contaId);
    return db.runTransaction(async tx => {
      const [existente, contaSnap] = await Promise.all([tx.get(ref), tx.get(contaRef)]);
      if (!contaSnap.exists) erro("not-found", "Conta empresarial não encontrada.");
      const conta = contaSnap.data() || {}; validarTenant(conta, tenantId);
      if (!podePagarConta(usuario, uid, conta)) erro("permission-denied", "Usuário sem responsabilidade ou permissão para registrar esta baixa.");
      if (existente.exists) {
        const dados = existente.data() || {};
        if (texto(dados.clientePlataformaId) !== tenantId || texto(dados.contaId) !== texto(entrada.contaId)) erro("already-exists", "Conflito na solicitação retroativa.");
        return { ok:true, pendente: String(dados.status || "PENDENTE").toUpperCase() === "PENDENTE", solicitacaoId:requestId, modo:"APROVACAO_PENDENTE", contaId:entrada.contaId };
      }
      const usuarios = await tx.get(db.collection("usuarios").where("clientePlataformaId", "==", tenantId).limit(1000));
      const nome = texto(usuario.nome || usuario.nomeCompleto || usuario.email);
      const agoraTexto = new Date().toISOString();
      const notificacoes = [];
      usuarios.docs.forEach(doc => {
        const alvo = { id:doc.id, ...doc.data() };
        const alvoUid = texto(alvo.authUid || doc.id);
        if (!alvoUid || alvoUid === uid || alvo.acessoLiberado !== true || ["BLOQUEADO","INATIVO","SUSPENSO"].includes(perfil({tipoUsuario:alvo.status}))) return;
        if (!podeAprovarFinanceiro(alvo)) return;
        notificacoes.push([db.collection("notificacoes").doc(`v272_retro_${idSeguro(requestId)}_${idSeguro(alvoUid)}`), {
          clientePlataformaId:tenantId, destinatarioAuthUid:alvoUid, usuarioAuthUid:alvoUid, usuarioUid:alvoUid,
          tipo:"FINANCEIRO_APROVACAO", titulo:"Pagamento retroativo pendente",
          mensagem:`${nome || "Um usuário"} solicitou baixa retroativa de ${texto(conta.descricao) || "uma conta"}.`,
          prioridade:"ALTA", origemModulo:"FINANCEIRO_EMPRESARIAL", entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId,
          rota:{ tela:"financeiro", aba:"aprovacoes", entidadeId:requestId }, lida:false, naLixeira:false, criadoEmTexto:agoraTexto, criadoEm:ts()
        }]);
      });
      if (notificacoes.length > 498) erro("resource-exhausted", "Muitos aprovadores para registrar uma solicitação atômica.");
      tx.set(ref, {
        clientePlataformaId:tenantId, tipo:"PAGAMENTO_RETROATIVO", status:"PENDENTE", contaId:texto(entrada.contaId),
        pagamentoEntrada:sanitizarEntradaPagamento(entrada), solicitanteAuthUid:uid, solicitanteNome:nome,
        descricaoConta:texto(conta.descricao), criadoEmTexto:agoraTexto, criadoEm:ts(), atualizadoEmTexto:agoraTexto, atualizadoEm:ts()
      });
      notificacoes.forEach(([refNotificacao, conteudo]) => tx.set(refNotificacao, conteudo, { merge:true }));
      return { ok:true, pendente:true, solicitacaoId:requestId, modo:"APROVACAO_PENDENTE", contaId:entrada.contaId };
    });
  }

  async function executarPagamento(dadosRecebidos, contexto, opcoes = {}) {
    const entrada = dadosRecebidos?.entrada || dadosRecebidos || {};
    const { uid, usuario, tenantId } = await sessao(contexto);
    const contaId = validarId(entrada.contaId, "Conta");
    const operacaoId = validarId(entrada.operacaoId, "Operação");
    const valorPagoCentavos = centavosEntrada(entrada.valorPagoCentavos, "Valor pago", false);
    const jurosCentavos = centavosEntrada(entrada.jurosCentavos || 0, "Juros");
    const multaCentavos = centavosEntrada(entrada.multaCentavos || 0, "Multa");
    const descontoCentavos = centavosEntrada(entrada.descontoCentavos || 0, "Desconto");
    const modo = status(entrada.modoPagamento || entrada.modo || "NORMAL");
    const quitarValorReal = entrada.quitarIntegralmente === true || modo === "QUITAR_VALOR_REAL";
    const reprogramarSaldo = modo === "PARCIAL_REPROGRAMAR" || entrada.reprogramarSaldo === true;
    const novoVencimentoSaldo = texto(entrada.novoVencimentoSaldo);
    const motivoDiferenca = status(entrada.motivoDiferenca || "");
    if (reprogramarSaldo && !/^\d{4}-\d{2}-\d{2}$/.test(novoVencimentoSaldo)) erro("invalid-argument", "Informe a nova data de vencimento do saldo restante.");

    const pagamentoId = `cfp_${idSeguro(contaId)}_${idSeguro(operacaoId)}`;
    const contaRef = db.collection("financeiro_contas").doc(contaId);
    const pagamentoRef = db.collection("financeiro_pagamentos").doc(pagamentoId);
    const auditoriaRef = db.collection("financeiro_auditoria").doc(`audit_${pagamentoId}`);
    const saldoReprogramadoRef = reprogramarSaldo ? db.collection("financeiro_contas").doc(`saldo_${idSeguro(contaId)}_${idSeguro(operacaoId)}`) : null;

    // V27.2: quando a empresa exige aprovação, a baixa retroativa vira solicitação e só é efetivada após decisão.
    const dataPagamentoSolicitada = texto(entrada.dataPagamento) || core.hojeSP();
    if (dataPagamentoSolicitada < core.hojeSP() && opcoes.aprovacaoInterna !== true) {
      const config = await configuracaoFinanceira(tenantId);
      if (config.baixaRetroativaExigeAprovacao === true) {
        return criarSolicitacaoPagamentoRetroativo({ entrada:{...entrada, contaId, operacaoId, dataPagamento:dataPagamentoSolicitada}, uid, usuario, tenantId });
      }
    }

    const gravarPagamento = async transaction => {
      const [contaSnap, pagamentoSnap] = await Promise.all([transaction.get(contaRef), transaction.get(pagamentoRef)]);
      if (!contaSnap.exists) erro("not-found", "Conta empresarial não encontrada.");
      const conta = { id: contaId, ...contaSnap.data() };
      validarTenant(conta, tenantId);
      if (!podePagarConta(usuario, uid, conta)) erro("permission-denied", "Usuário sem responsabilidade ou permissão para registrar esta baixa.");

      if (pagamentoSnap.exists) {
        const existente = pagamentoSnap.data() || {};
        if (opcoes.aprovacaoInterna === true && texto(existente.aprovacaoSolicitacaoId) !== texto(opcoes.aprovacaoSolicitacaoId))
          erro("already-exists", "O pagamento existente não pertence à solicitação de aprovação.");
        if (texto(existente.contaId) !== contaId || Number(existente.valorPagoCentavos || 0) !== valorPagoCentavos || texto(existente.clientePlataformaId) !== tenantId) erro("already-exists", "Conflito na chave idempotente deste pagamento.");
        return { ok: true, modo: "IDEMPOTENTE", pagamentoId, contaId, valorPagoCentavos, saldoCentavos: Number(conta.saldoCentavos || 0), status: texto(conta.status), saldoReprogramadoContaId: texto(existente.saldoReprogramadoContaId) };
      }

      if (status(conta.status) === "CANCELADA") erro("failed-precondition", "Conta cancelada não pode receber pagamento.");
      if (["PAGA", "PAGO"].includes(status(conta.status))) erro("failed-precondition", "Conta já está quitada.");
      const totalCentavos = Number(conta.valorCentavos || 0);
      const pagoAntesCentavos = Number(conta.valorPagoCentavos || 0);
      const saldoAntesCentavos = Math.max(0, Number.isInteger(conta.saldoCentavos) ? conta.saldoCentavos : totalCentavos - pagoAntesCentavos);
      if (totalCentavos <= 0 || saldoAntesCentavos <= 0) erro("failed-precondition", "Conta sem saldo válido para baixa.");
      if (!quitarValorReal && valorPagoCentavos > saldoAntesCentavos) erro("failed-precondition", "O pagamento não pode ultrapassar o saldo sem selecionar quitação pelo valor real.");
      if (reprogramarSaldo && valorPagoCentavos >= saldoAntesCentavos) erro("failed-precondition", "Reprogramação de saldo exige pagamento menor que o saldo atual.");

      const valorEfetivoCentavos = Math.max(0, valorPagoCentavos + jurosCentavos + multaCentavos - descontoCentavos);
      const agoraTexto = new Date().toISOString();
      const dataPagamento = texto(entrada.dataPagamento) || core.hojeSP();
      const operadorNome = texto(usuario.nome || usuario.nomeCompleto || usuario.email);
      const restante = Math.max(0, saldoAntesCentavos - valorPagoCentavos);
      let pagoDepoisCentavos = pagoAntesCentavos + valorPagoCentavos;
      let saldoDepoisCentavos = restante;
      let novoStatus = saldoDepoisCentavos === 0 ? "PAGA" : "PARCIALMENTE_PAGA";
      let saldoReprogramadoContaId = "";
      let diferencaQuitacaoCentavos = 0;

      if (quitarValorReal) {
        saldoDepoisCentavos = 0;
        novoStatus = "PAGA";
        diferencaQuitacaoCentavos = valorPagoCentavos - saldoAntesCentavos;
      } else if (reprogramarSaldo) {
        saldoDepoisCentavos = 0;
        novoStatus = "PARCIALMENTE_PAGA";
        saldoReprogramadoContaId = saldoReprogramadoRef.id;
        const saldoNovo = {
          ...conta,
          valorCentavos: restante,
          valorPagoCentavos: 0,
          saldoCentavos: restante,
          vencimento: novoVencimentoSaldo,
          status: "A_VENCER",
          contaOrigemId: contaId,
          pagamentoOrigemId: pagamentoId,
          recorrenciaId: "",
          recorrente: false,
          parcelaNumero: 0,
          parcelasTotal: 0,
          anexos: [],
          criadoPorAuthUid: uid,
          criadoPorId: texto(usuario.id || usuario.usuarioId || uid),
          criadoPorNome: operadorNome,
          criadoEmTexto: agoraTexto,
          atualizadoEmTexto: agoraTexto,
          criadoEm: ts(),
          atualizadoEm: ts()
        };
        transaction.set(saldoReprogramadoRef, saldoNovo, { merge: false });
      }

      const pagamento = {
        clientePlataformaId: tenantId, contaId, operacaoId, idempotencyKey: pagamentoId,
        modoPagamento: quitarValorReal ? "QUITAR_VALOR_REAL" : reprogramarSaldo ? "PARCIAL_REPROGRAMAR" : "NORMAL",
        valorPagoCentavos, jurosCentavos, multaCentavos, descontoCentavos, valorEfetivoCentavos,
        valorPrevistoSaldoCentavos: saldoAntesCentavos,
        diferencaQuitacaoCentavos,
        motivoDiferenca,
        dataPagamento, formaPagamento: texto(entrada.formaPagamento), bancoContaId: texto(entrada.bancoContaId), observacao: texto(entrada.observacao),
        comprovantes: Array.isArray(entrada.comprovantes) ? entrada.comprovantes.slice(0, 10) : [],
        saldoReprogramadoContaId,
        pagoPorAuthUid: uid, pagoPorId: texto(usuario.id || usuario.usuarioId || uid), pagoPorNome: operadorNome,
        solicitadoPorAuthUid: texto(opcoes.solicitanteOriginalAuthUid), solicitadoPorNome: texto(opcoes.solicitanteOriginalNome),
        aprovacaoSolicitacaoId: texto(opcoes.aprovacaoSolicitacaoId), aprovadoPorAuthUid: texto(opcoes.aprovadoPorAuthUid), aprovadoPorNome: texto(opcoes.aprovadoPorNome),
        criadoEmTexto: agoraTexto, criadoEm: ts()
      };
      const atualizacaoConta = {
        valorPagoCentavos: pagoDepoisCentavos,
        saldoCentavos: saldoDepoisCentavos,
        status: novoStatus,
        ultimaDataPagamento: dataPagamento,
        ultimoPagamentoId: pagamentoId,
        valorRealUltimaBaixaCentavos: valorPagoCentavos,
        diferencaQuitacaoCentavos,
        motivoDiferenca,
        saldoReprogramadoContaId,
        atualizadoEmTexto: agoraTexto,
        atualizadoEm: ts()
      };

      transaction.set(pagamentoRef, pagamento);
      transaction.update(contaRef, atualizacaoConta);
      transaction.set(auditoriaRef, {
        clientePlataformaId: tenantId,
        acao: "REGISTRAR_PAGAMENTO",
        entidadeTipo: "CONTA",
        entidadeId: contaId,
        antes: { valorPagoCentavos: pagoAntesCentavos, saldoCentavos: saldoAntesCentavos, status: texto(conta.status) },
        depois: { valorPagoCentavos: pagoDepoisCentavos, saldoCentavos: saldoDepoisCentavos, status: novoStatus, ultimaDataPagamento: dataPagamento, saldoReprogramadoContaId },
        metadados: { pagamentoId, operacaoId, pagamento },
        usuarioAuthUid: uid,
        usuarioId: texto(usuario.id || usuario.usuarioId || uid),
        usuarioNome: operadorNome,
        criadoEmTexto: agoraTexto,
        criadoEm: ts()
      });

      return {
        ok: true,
        modo: quitarValorReal ? "QUITAR_VALOR_REAL" : reprogramarSaldo ? "PARCIAL_REPROGRAMAR" : "CRIACAO",
        pagamentoId, contaId, valorPagoCentavos, valorEfetivoCentavos,
        saldoAntesCentavos, saldoCentavos: saldoDepoisCentavos, status: novoStatus,
        diferencaQuitacaoCentavos, saldoReprogramadoContaId, pagamento
      };
    };
    // Quando a baixa é uma decisão, as duas gravações pertencem à mesma transação.
    return opcoes.transaction ? gravarPagamento(opcoes.transaction) : db.runTransaction(gravarPagamento);
  }

  async function registrarPagamento(dadosRecebidos, contexto) { return executarPagamento(dadosRecebidos, contexto, { aprovacaoInterna:false }); }
  async function registrarPagamentoAprovado(entrada, contexto, metadados = {}) {
    return executarPagamento({ entrada }, contexto, { aprovacaoInterna:true, ...metadados });
  }

  return { registrarPagamento, registrarPagamentoAprovado };
}

module.exports = { criarPagamentosFinanceirosEmpresariais };
