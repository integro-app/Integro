"use strict";

const core = require("./financial-core");
const recoverySalePolicy = require("./recovery-sale-policy");

function criarAprovacoesVendaV27({ admin, functions, db }) {
  const texto = core.texto;
  const normalizar = core.normalizarStatus;
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const agoraTexto = () => new Date().toISOString();
  const erro = (codigo, mensagem) => { throw new functions.https.HttpsError(codigo, mensagem); };

  function papel(usuario = {}) {
    const papeis = [usuario.cargoChave, usuario.perfil, usuario.tipoUsuario, usuario.cargo]
      .map(normalizar);
    return papeis.find(valor => ["MASTER_LOCAL", "GERENTE", "SUPERVISOR", "VENDEDOR"].includes(valor)) || "";
  }

  function ativo(usuario = {}) {
    return Boolean(usuario && usuario.acessoLiberado === true &&
      usuario.ativo !== false && usuario.excluido !== true &&
      !["INATIVO", "BLOQUEADO", "SUSPENSO"].includes(normalizar(usuario.status)));
  }

  function equipes(usuario = {}) {
    return [...new Set([
      ...(Array.isArray(usuario.equipeIds) ? usuario.equipeIds : []),
      ...(Array.isArray(usuario.equipesIds) ? usuario.equipesIds : []),
      usuario.equipeId
    ].map(texto).filter(Boolean))];
  }

  async function usuarioPorUid(uid) {
    const direto = await db.collection("usuarios").doc(uid).get();
    if (direto.exists && texto(direto.data()?.authUid) === uid)
      return { id: direto.id, ...(direto.data() || {}) };
    const busca = await db.collection("usuarios").where("authUid", "==", uid).limit(2).get();
    return busca.size === 1 ? { id: busca.docs[0].id, ...(busca.docs[0].data() || {}) } : null;
  }

  async function sessao(contexto) {
    const uid = texto(contexto?.auth?.uid);
    if (!uid) erro("unauthenticated", "Sessão não autenticada.");
    const usuario = await usuarioPorUid(uid);
    if (!ativo(usuario)) erro("permission-denied", "Usuário sem acesso.");
    const tenantId = texto(usuario.clientePlataformaId);
    if (!tenantId) erro("failed-precondition", "Empresa não identificada.");
    return { uid, usuario, tenantId };
  }

  function podeDecidir(usuario, solicitacao) {
    const perfil = papel(usuario);
    if (["MASTER_LOCAL", "GERENTE"].includes(perfil)) return true;
    if (perfil !== "SUPERVISOR") return false;
    const equipeSolicitacao = texto(solicitacao.equipeId);
    if (!equipeSolicitacao) return false;
    return equipes(usuario).includes(equipeSolicitacao);
  }

  function idSeguro(valor) {
    return texto(valor).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 240);
  }

  function notificarVendedor(transaction, { tenantId, vendedorUid, solicitacaoId, aprovada, motivo }) {
    if (!vendedorUid) return;
    const ref = db.collection("notificacoes").doc(`venda_saldo_dec_${idSeguro(solicitacaoId)}_${idSeguro(vendedorUid)}`);
    transaction.set(ref, {
      clientePlataformaId: tenantId,
      destinatarioAuthUid: vendedorUid,
      usuarioAuthUid: vendedorUid,
      usuarioUid: vendedorUid,
      tipo: aprovada ? "VENDA_COM_SALDO_ATIVO_APROVADA" : "VENDA_COM_SALDO_ATIVO_REJEITADA",
      titulo: aprovada ? "Nova venda autorizada" : "Nova venda não autorizada",
      mensagem: aprovada
        ? "A análise foi aprovada. Abra o cliente novamente e conclua a venda com o mesmo valor solicitado."
        : `A solicitação de nova venda foi rejeitada${motivo ? `: ${motivo}` : "."}`,
      prioridade: aprovada ? "NORMAL" : "ALTA",
      origemModulo: "VENDAS",
      entidadeTipo: "SOLICITACAO",
      entidadeId: solicitacaoId,
      rota: { tela: "cobrancas", aba: "vendas" },
      lida: false,
      naLixeira: false,
      criadoEmTexto: agoraTexto(),
      criadoEm: ts()
    }, { merge: true });
  }

  async function decidir(dadosRecebidos, contexto) {
    const entrada = dadosRecebidos?.entrada || dadosRecebidos || {};
    const { uid, usuario, tenantId } = await sessao(contexto);
    const solicitacaoId = texto(entrada.solicitacaoId);
    const decisao = normalizar(entrada.decisao);
    const motivo = texto(entrada.motivo);
    if (!solicitacaoId) erro("invalid-argument", "Solicitação não informada.");
    if (!["APROVAR", "REJEITAR"].includes(decisao)) erro("invalid-argument", "Decisão inválida.");
    if (decisao === "REJEITAR" && motivo.length < 3) erro("invalid-argument", "Informe o motivo da rejeição.");

    if (!/^[a-zA-Z0-9_-]{1,180}$/.test(solicitacaoId))
      erro("invalid-argument", "Identificador da solicitação inválido.");
    const solicitacaoRef = db.collection("solicitacoes").doc(solicitacaoId);
    const logRef = db.collection("logs").doc();
    const registro = await db.runTransaction(async transaction => {
      const solicitacaoSnap = await transaction.get(solicitacaoRef);
      if (!solicitacaoSnap.exists) erro("not-found", "Solicitação não encontrada.");
      const solicitacao = { id: solicitacaoSnap.id, ...(solicitacaoSnap.data() || {}) };
      if (texto(solicitacao.clientePlataformaId) !== tenantId)
        erro("permission-denied", "Solicitação fora da empresa atual.");
      if (normalizar(solicitacao.tipo || solicitacao.tipoSolicitacao) !== "VENDA_COM_SALDO_ATIVO")
        erro("failed-precondition", "Solicitação não pertence ao fluxo de análise de vendas.");
      const posRecuperacao=solicitacao.motivoAnalise==="POS_RECUPERACAO";
      if(posRecuperacao&&(!solicitacaoId.startsWith("vsa_rec_")||motivo.length<3))
        erro("invalid-argument","Informe justificativa para decidir a venda após recuperação.");
      if (!podeDecidir(usuario, solicitacao))
        erro("permission-denied", "Sem permissão para decidir esta solicitação.");
      const novoStatus = decisao === "APROVAR" ? "APROVADA" : "REJEITADA";
      if (normalizar(solicitacao.status) !== "PENDENTE") {
        if (normalizar(solicitacao.status) === novoStatus &&
            texto(solicitacao.decisaoPorAuthUid) === uid)
          return { ok:true, status:novoStatus, solicitacaoId, idempotente:true };
        erro("failed-precondition", "Solicitação já decidida por outro processo.");
      }
      const clienteColecao = texto(solicitacao.clienteColecao || "clientes_operacionais");
      const clienteId = texto(solicitacao.clienteOperacionalId || solicitacao.clienteId);
      if (!["clientes_operacionais", "clientes"].includes(clienteColecao) ||
          !/^[a-zA-Z0-9_-]{1,180}$/.test(clienteId))
        erro("failed-precondition", "Referência do cliente inválida.");
      const clienteRef = db.collection(clienteColecao).doc(clienteId);
      const clienteSnap = await transaction.get(clienteRef);
      if (!clienteSnap.exists) erro("not-found", "Cliente não encontrado.");
      const cliente = clienteSnap.data() || {};
      if (texto(cliente.clientePlataformaId) !== tenantId)
        erro("permission-denied", "Cliente fora da empresa atual.");
      const vendedorUid = texto(solicitacao.vendedorAuthUid || solicitacao.vendedorUid);
      if (!vendedorUid || !/^[a-zA-Z0-9_-]{1,180}$/.test(vendedorUid))
        erro("failed-precondition", "Vendedor autenticado não identificado na solicitação.");
      if (decisao === "APROVAR") {
        if(posRecuperacao){
          const [perfilSnap,configAtual,configLegada]=await Promise.all([
            transaction.get(db.collection("usuarios").doc(usuario.id)),
            transaction.get(db.collection("configuracoes_empresas").doc(tenantId)),
            transaction.get(db.collection("configuracoes_empresa").doc(tenantId))
          ]);
          const perfilAtual=perfilSnap.data()||{},config=configAtual.exists?(configAtual.data()||{}):configLegada.exists?(configLegada.data()||{}):{};
          const restricao=recoverySalePolicy.bloqueio(cliente);
          if(!ativo(perfilAtual)||texto(perfilAtual.authUid)!==uid||texto(perfilAtual.clientePlataformaId)!==tenantId||uid===vendedorUid||!podeDecidir(perfilAtual,solicitacao))
            erro("permission-denied","Perfil de aprovação ou equipe alterados.");
          if(!recoverySalePolicy.configuracao(config).permitirAutorizacao||!restricao.ativo||restricao.emRecuperacao||!restricao.consistente||clienteColecao!=="clientes_operacionais"||
             !recoverySalePolicy.documento(cliente)||recoverySalePolicy.documento(cliente)!==texto(solicitacao.documentoNormalizado)||
             texto(cliente.ultimaRecuperacaoCreditoId)!==texto(solicitacao.ultimaRecuperacaoCreditoId)||restricao.ate!==texto(solicitacao.bloqueioVendaRecuperacaoAte))
            erro("failed-precondition","Restrição ou documento do cliente mudou. Solicite nova análise.");
          const auth=cliente.autorizacaoVendaRecuperacao;
          if(auth?.status==="ATIVA"&&Number(auth.expiraEmMs)>Date.now()&&texto(auth.solicitacaoId)!==solicitacaoId)
            erro("failed-precondition","Já existe autorização ativa para outra solicitação.");
        }
        const responsavelAtual = texto(cliente.vendedorAuthUid || cliente.vendedorUid ||
          cliente.responsavelAuthUid || cliente.vendedorId);
        if (responsavelAtual !== vendedorUid)
          erro("failed-precondition", "O responsável do cliente mudou. Revise a carteira antes de aprovar.");
        const valor = Number(solicitacao.valorEmprestadoCentavos);
        if (!Number.isSafeInteger(valor) || valor <= 0)
          erro("failed-precondition", "Valor da solicitação inválido.");
        const saldoRegistrado = Number(solicitacao.saldoAtualCentavos);
        const saldoAtual = core.centavosDe(cliente, "saldoDevedorCentavos",
          ["saldoDevedor", "saldo", "saldoAtual", "valorEmAberto"]);
        if (!Number.isSafeInteger(saldoRegistrado) || saldoRegistrado !== saldoAtual)
          erro("failed-precondition", "Saldo do cliente mudou após a solicitação. Refaça a análise.");
        const solicitacaoEmAberto = texto(cliente.vendaComSaldoAutorizacaoSolicitacaoId);
        if (!posRecuperacao && cliente.vendaComSaldoAutorizada === true &&
            Number(cliente.vendaComSaldoAutorizadaAteMs || 0) > Date.now() &&
            solicitacaoEmAberto && solicitacaoEmAberto !== solicitacaoId)
          erro("failed-precondition", "Já existe autorização ativa para outra solicitação.");
      }
      const dataDecisao = agoraTexto();
      transaction.set(solicitacaoRef, {
        status: novoStatus,
        statusSolicitacao: decisao === "APROVAR" ? "APROVADA" : "RECUSADA",
        decisaoPorAuthUid: uid,
        decisaoPorNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
        motivoDecisao: motivo,
        decididoEmTexto: dataDecisao,
        decididoEm: ts(),
        atualizadoEm: ts()
      }, { merge: true });
      if (decisao === "APROVAR" && posRecuperacao) {
        transaction.set(clienteRef,{
          autorizacaoVendaRecuperacao:{status:"ATIVA",clientePlataformaId:tenantId,clienteId,documentoNormalizado:recoverySalePolicy.documento(cliente),
            vendedorAuthUid:vendedorUid,ultimaRecuperacaoCreditoId:texto(cliente.ultimaRecuperacaoCreditoId),bloqueioVendaRecuperacaoAte:texto(cliente.bloqueioVendaRecuperacaoAte),
            valorEmprestadoCentavos:Number(solicitacao.valorEmprestadoCentavos),condicoes:recoverySalePolicy.termos(solicitacao),solicitacaoId,aprovadoPorAuthUid:uid,motivo,expiraEmMs:Date.now()+24*60*60*1000},
          atualizadoEm:ts()
        },{merge:true});
      } else if (decisao === "APROVAR") {
        transaction.set(clienteRef, {
          vendaComSaldoAutorizada: true,
          vendaComSaldoAutorizadaParaUid: vendedorUid,
          vendaComSaldoAutorizadaValorCentavos: Number(solicitacao.valorEmprestadoCentavos),
          vendaComSaldoAutorizadaAteMs: Date.now() + 24 * 60 * 60 * 1000,
          vendaComSaldoAutorizacaoSolicitacaoId: solicitacaoId,
          vendaComSaldoAutorizacaoCondicoes: {
            taxaJuros: Number(solicitacao.taxaJuros || 0),
            quantidadeParcelas: Number(solicitacao.quantidadeParcelas || 0),
            frequencia: normalizar(solicitacao.frequencia),
            primeiraCobranca: texto(solicitacao.primeiraCobranca),
            tipoVenda: normalizar(solicitacao.tipoVenda || "NOVA"), produtoId: texto(solicitacao.produtoId)
          },
          vendaComSaldoAutorizadaPorAuthUid: uid,
          vendaComSaldoAutorizadaEmTexto: dataDecisao,
          atualizadoEm: ts()
        }, { merge: true });
      }
      transaction.create(logRef, {
        tipo: posRecuperacao?"VENDA_POS_RECUPERACAO_DECISAO":"VENDA_COM_SALDO_ATIVO_DECISAO",
        tipoAcao: posRecuperacao?(decisao==="APROVAR"?"VENDA_POS_RECUPERACAO_APROVADA":"VENDA_POS_RECUPERACAO_REJEITADA"):(decisao === "APROVAR" ? "VENDA_COM_SALDO_ATIVO_APROVADA" : "VENDA_COM_SALDO_ATIVO_REJEITADA"),
        clientePlataformaId: tenantId, solicitacaoId, clienteId,
        vendedorAuthUid: vendedorUid, usuarioAuthUid: uid,
        usuarioNome: texto(usuario.nome || usuario.email), decisao, motivo,
        valorEmprestadoCentavos: Number(solicitacao.valorEmprestadoCentavos || 0),
        criadoEmTexto: dataDecisao, criadoEm: ts()
      });
      notificarVendedor(transaction, { tenantId, vendedorUid, solicitacaoId, aprovada: decisao === "APROVAR", motivo });
      return {ok:true, status:novoStatus, solicitacaoId,
        vendedorUid, idempotente:false};
    });

    return {ok:true, status:registro.status, solicitacaoId,
      idempotente:registro.idempotente};
  }

  return { decidir };
}

module.exports = { criarAprovacoesVendaV27 };
