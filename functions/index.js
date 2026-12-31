"use strict";

const crypto = require("node:crypto");
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");

admin.initializeApp();
const db = admin.firestore();
const sessionAuthorization = require("./session-authorization").criarProtecaoSessao({ db, functions });
const protegerSessao = sessionAuthorization.protect;
const dbSessaoProtegida = sessionAuthorization.db;

const { criarOnboardingMasterGlobal } = require("./master-global-onboarding");
const onboardingGlobal = criarOnboardingMasterGlobal({ admin, functions, db: dbSessaoProtegida });
const { criarGestaoMasterGlobal } = require("./master-global-management");
const gestaoGlobal = criarGestaoMasterGlobal({ admin, functions, db: dbSessaoProtegida });
// O Firebase do projeto não permite criar novos endpoints por IAM.
// Rotas globais seguem a callable existente com invoker autorizado,
// mantendo a validação de sessão e o papel master_global no servidor.

function erroHttps(codigo, mensagem) {
  throw new functions.https.HttpsError(codigo, mensagem);
}

function senhaTemporaria() {
  return `I9!${crypto.randomBytes(18).toString("base64url")}aA`;
}

exports.provisionarUsuario = functions
  .region("southamerica-east1")
  .https.onCall(protegerSessao(async (dados, contexto) => {
    if (!contexto.auth?.uid) erroHttps("unauthenticated", "Sessao nao autenticada.");

    const conviteId = String(dados?.conviteId || "").trim();
    if (!conviteId || conviteId.includes("/")) erroHttps("invalid-argument", "Convite invalido.");

    const autorRef = db.collection("usuarios").doc(contexto.auth.uid);
    const conviteRef = db.collection("usuarios").doc(conviteId);
    const [autorSnap, conviteSnap] = await Promise.all([autorRef.get(), conviteRef.get()]);
    if (!autorSnap.exists) erroHttps("permission-denied", "Perfil administrativo nao encontrado.");
    if (!conviteSnap.exists) erroHttps("not-found", "Convite nao encontrado.");

    const autor = autorSnap.data() || {};
    const convite = conviteSnap.data() || {};
    const tenant = String(autor.clientePlataformaId || "");
    if (
      autor.authUid !== contexto.auth.uid ||
      autor.tipoUsuario !== "master_local" ||
      autor.acessoLiberado !== true || autor.empresaBloqueada === true ||
      ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(String(autor.status || "").toUpperCase()) ||
      !tenant || String(convite.clientePlataformaId || "") !== tenant
    ) {
      erroHttps("permission-denied", "Sem permissao para provisionar este usuario.");
    }

    const { exigirEmpresaOperacional } = require("./company-access");
    await exigirEmpresaOperacional({ db, functions, usuario: autor, tenantId: tenant });
    const email = String(convite.emailNormalizado || convite.email || "").trim().toLowerCase();
    if (!email) erroHttps("failed-precondition", "Convite sem e-mail valido.");
    if (!["CONVITE_PENDENTE", "PROVISIONADO"].includes(String(convite.status || ""))) {
      erroHttps("failed-precondition", "Este cadastro nao esta pendente de provisionamento.");
    }

    let conta, senhaCriada = "";
    try {
      conta = await admin.auth().getUserByEmail(email);
      const canonicoExistente = await db.collection("usuarios").doc(conta.uid).get();
      if (!canonicoExistente.exists || String(canonicoExistente.data()?.clientePlataformaId || "") !== tenant) {
        erroHttps("already-exists", "O e-mail ja possui autenticacao sem vinculo com esta empresa.");
      }
    } catch (erro) {
      if (erro instanceof functions.https.HttpsError) throw erro;
      if (erro?.code !== "auth/user-not-found") throw erro;
      senhaCriada = senhaTemporaria();
      conta = await admin.auth().createUser({
        email,
        displayName: String(convite.nomeCompleto || convite.nome || "Usuario Integro"),
        password: senhaCriada,
        disabled: false,
        emailVerified: false
      });
    }

    const canonicoRef = db.collection("usuarios").doc(conta.uid);
    const agora = admin.firestore.FieldValue.serverTimestamp();
    const dadosCanonicos = {
      ...convite,
      authUid: conta.uid,
      email,
      emailNormalizado: email,
      status: "ATIVO",
      acessoLiberado: senhaCriada ? false : true,
      empresaBloqueada: false,
      convitePendente: false,
      provisionamentoAuth: "PROVISIONADO",
      conviteOrigemId: conviteId,
      provisionadoPorUid: contexto.auth.uid,
      provisionadoEm: agora,
      atualizadoEm: agora
    };
    delete dadosCanonicos.__documentosDuplicados;
    delete dadosCanonicos.senhaProvisoria;
    delete dadosCanonicos.password;
    delete dadosCanonicos.senha;
    // Nunca sobrescrever a situacao de primeiro acesso de um usuario ja existente.
    if (senhaCriada) dadosCanonicos.trocaSenhaObrigatoria = true;
    else delete dadosCanonicos.trocaSenhaObrigatoria;

    const lote = dbSessaoProtegida.batch();
    lote.set(canonicoRef, dadosCanonicos, { merge: true });
    if (conviteRef.path !== canonicoRef.path) {
      lote.set(conviteRef, {
        authUid: conta.uid,
        status: "PROVISIONADO",
        acessoLiberado: false,
        convitePendente: false,
        provisionamentoAuth: "PROVISIONADO",
        provisionadoComoUid: conta.uid,
        provisionadoEm: agora
      }, { merge: true });
    }
    lote.set(db.collection("logs").doc(`provisionamento_${conta.uid}`), {
      tipo: "PROVISIONAMENTO_USUARIO",
      tipoAcao: "PROVISIONAMENTO_USUARIO",
      clientePlataformaId: tenant,
      usuarioId: contexto.auth.uid,
      usuarioAuthUid: contexto.auth.uid,
      usuarioAlvoUid: conta.uid,
      usuarioAlvoEmail: email,
      criadoEm: agora
    }, { merge: false });
    try { await lote.commit(); }
    catch (erro) {
      // Uma sessão revogada não deve deixar um Auth recém-criado órfão.
      if (senhaCriada) {
        try {
          const persistido = await canonicoRef.get();
          if (!persistido.exists) await admin.auth().deleteUser(conta.uid);
        } catch (_) { console.error("[PROVISIONAMENTO] Reconciliação Auth pendente."); }
      }
      throw erro;
    }

    return { ok: true, authUid: conta.uid, email, redefinicaoNecessaria: Boolean(senhaCriada),
      ...(senhaCriada ? { senhaProvisoria: senhaCriada } : {}) };
  }));

const { criarOperacoesFinanceiras } = require("./financial-callables");
const operacoesFinanceiras = criarOperacoesFinanceiras({ admin, functions, db: dbSessaoProtegida });
const { criarRecebimentoMasterLocal } = require("./master-local-operational-receipts");
const receberMasterLocal = criarRecebimentoMasterLocal({ db: dbSessaoProtegida, functions, admin });
const { criarCorrecoesBaixaVendedor } = require("./seller-collection-corrections");
const correcoesBaixaVendedor = criarCorrecoesBaixaVendedor({ db: dbSessaoProtegida, functions });
exports.corrigirBaixaCobrancaOperacional = functions
  .region("southamerica-east1")
  .https.onCall(protegerSessao((dados, contexto) => dados?.__integroRota === "RECEBIMENTO_MASTER_LOCAL_V27"
    ? receberMasterLocal(dados, contexto)
    : correcoesBaixaVendedor.corrigir(dados, contexto)));


exports.registrarVendaOperacional = functions
  .region("southamerica-east1")
  .https.onCall(protegerSessao(operacoesFinanceiras.registrarVenda));

exports.registrarPagamentoOperacional = functions
  .region("southamerica-east1")
  .https.onCall(protegerSessao(operacoesFinanceiras.registrarPagamento));

exports.registrarNaoPagamentoOperacional = functions
  .region("southamerica-east1")
  .https.onCall(protegerSessao(operacoesFinanceiras.registrarNaoPagamento));

// V27: o Financeiro Empresarial permanece independente do caixa/ledger operacional.
// A antiga ponte de retirada de recurso empresarial deixa de ser exportada nesta versão.

const { criarPagamentosFinanceirosEmpresariais } = require("./enterprise-finance-payments");
const pagamentosFinanceirosEmpresariais = criarPagamentosFinanceirosEmpresariais({ admin, functions, db: dbSessaoProtegida });

exports.registrarPagamentoFinanceiroEmpresarial = functions
  .region("southamerica-east1")
  .https.onCall(protegerSessao(pagamentosFinanceirosEmpresariais.registrarPagamento));

const { criarFluxosFinanceirosV27 } = require("./v27-finance-workflows");
const fluxosFinanceirosV27 = criarFluxosFinanceirosV27({ admin, functions, db: dbSessaoProtegida, pagamentosFinanceirosEmpresariais });
exports.solicitarAtribuicaoFinanceiraV27 = functions.region("southamerica-east1").https.onCall(protegerSessao((dados,contexto)=>dados?.__integroRota==="LISTAR_RESPONSAVEIS_FINANCEIRO_V27"?fluxosFinanceirosV27.listarResponsaveis(dados,contexto):fluxosFinanceirosV27.solicitarAtribuicao(dados,contexto)));
exports.solicitarAlteracaoFinanceiraV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(fluxosFinanceirosV27.solicitarAlteracao));
exports.decidirSolicitacaoFinanceiraV27 = functions.region("southamerica-east1").https.onCall(protegerSessao((dados,contexto)=>{
  if(dados?.__integroRota==="LISTAR_APROVACOES_OPERACIONAIS_V27")return operationalApprovalWorkflow.listRequests(dados,contexto);
  if(dados?.__integroRota==="DECIDIR_APROVACAO_OPERACIONAL_V27")return operationalApprovalWorkflow.decide(dados,contexto,(tx,request,approver)=>{
    const internal={tx,request,approver};
    if(request.tipo==="VENDA"&&request.payload.rota==="VENDA")return operacoesFinanceiras.registrarVenda(request.payload,contexto,internal);
    if(request.tipo==="GASTO"&&["GASTO","GASTO_EDICAO"].includes(request.payload.rota))return require("./cash-movements").movimentarCaixa({admin,functions,db:dbSessaoProtegida},request.payload,contexto,internal);
    if(request.tipo==="QUITACAO"&&request.payload.rota==="QUITACAO_MASTER")return receberMasterLocal(request.payload,contexto,internal);
    if(request.tipo==="QUITACAO"&&request.payload.rota==="QUITACAO_VENDEDOR")return operacoesFinanceiras.registrarPagamento(request.payload,contexto,internal);
    if(request.tipo==="QUITACAO"&&request.payload.rota==="QUITACAO_FLEXIVEL")return correcoesBaixaVendedor.corrigir(request.payload,contexto,internal);
    throw new functions.https.HttpsError("failed-precondition","Tipo de execução não reconhecido.");
  });
  return fluxosFinanceirosV27.decidirSolicitacao(dados,contexto);
}));
exports.estornarPagamentoFinanceiroEmpresarialV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(fluxosFinanceirosV27.estornarPagamento));

const { criarProcessadorLembretesFinanceiros } = require("./enterprise-finance-reminders");
exports.processarLembretesFinanceirosEmpresariais = criarProcessadorLembretesFinanceiros({ functions, admin, db });

const { criarAdministracaoV27 } = require("./v27-admin");
const adminV27 = criarAdministracaoV27({ admin, functions, db: dbSessaoProtegida });

exports.iniciarSessaoV27 = functions.region("southamerica-east1").https.onCall(adminV27.iniciarSessao);
exports.validarSessaoV27 = functions.region("southamerica-east1").https.onCall(adminV27.validarSessao);
exports.encerrarSessaoV27 = functions.region("southamerica-east1").https.onCall(adminV27.encerrarSessao);
exports.registrarFalhaLoginV27 = functions.region("southamerica-east1").https.onCall(adminV27.registrarFalhaLogin);
exports.redefinirSenhaUsuarioV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(adminV27.resetPassword));
exports.desbloquearUsuarioV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(adminV27.desbloquearUsuario));
exports.bloquearUsuarioV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(adminV27.bloquearUsuario));
exports.invalidarSessoesUsuarioV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(adminV27.invalidarSessoes));

const recuperacaoCreditoV27 = require("./v27-credit-recovery").criarRecuperacaoCredito({ admin, functions, db: dbSessaoProtegida });
exports.processarLembretesRecuperacaoCreditoV27 = functions.region("southamerica-east1").pubsub
  .schedule("*/15 * * * *").timeZone("America/Sao_Paulo")
  .onRun(() => recuperacaoCreditoV27.processarLembretes(db));
const { criarTransferenciasV27 } = require("./v27-transferencias");
const transferenciasV27 = criarTransferenciasV27({ admin, functions, db: dbSessaoProtegida });
const consultarCobrancasTransferidas = require("./transferred-collection-scope").criarConsultaTransferida({ db, functions });
const consultarGestaoEquipes = require("./team-performance").criarGestaoEquipes({ db: dbSessaoProtegida, functions });
exports.transferirResponsabilidadeV27 = functions.region("southamerica-east1").https.onCall((dados, contexto) => {
  // Reutiliza a callable existente; as rotas mantêm verificação de sessão.
  if (dados?.__integroRota === "GESTAO_EQUIPE_V27") {
    const { __integroRota, ...consulta } = dados;
    return protegerSessao(consultarGestaoEquipes)(consulta, contexto);
  }
  if (dados?.__integroRota === "RECUPERACAO_CREDITO_V27") {
    const { __integroRota, ...operacao } = dados;
    return protegerSessao(recuperacaoCreditoV27.executar)(operacao, contexto);
  }
  if (dados?.__integroRota === "CLIENTES_OPERACAO_V27") {
    const { __integroRota, ...operacao } = dados;
    return protegerSessao(operacoesClientesV27.executar)(operacao, contexto);
  }
  if (dados?.__integroRota === "CARTEIRA_TRANSFERIDA_V27") {
    return protegerSessao(consultarCobrancasTransferidas,{leituraEmRevisao:true})(dados, contexto);
  }
  return protegerSessao(transferenciasV27.transferir)(dados, contexto);
});
exports.decidirTransferenciaClienteV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(transferenciasV27.decidir));

const { criarAprovacoesVendaV27 } = require("./v27-sales-approvals");
const aprovacoesVendaV27 = criarAprovacoesVendaV27({ admin, functions, db: dbSessaoProtegida });
const {criarCancelamentosVendaV27} = require("./v27-sales-cancellation");
const cancelamentosVendaV27=criarCancelamentosVendaV27({admin,functions,db:dbSessaoProtegida});
exports.decidirVendaComSaldoV27 = functions.region("southamerica-east1").https.onCall((dados,contexto)=>{
  if(dados?.__integroRota==="REVISAO_VENDA_PAGA_V27") {
    const {__integroRota,...entrada}=dados;
    return protegerSessao(cancelamentosVendaV27.solicitarRevisao)(entrada,contexto);
  }
  if(dados?.__integroRota==="FINALIZAR_AUDITORIA_VENDA_PAGA_V27") {
    const {__integroRota,...entrada}=dados;
    return protegerSessao(cancelamentosVendaV27.finalizarAuditoria)(entrada,contexto);
  }
  if(dados?.__integroRota==="TRATAR_REVISAO_VENDA_PAGA_V27") {
    const {__integroRota,...entrada}=dados;
    return protegerSessao(cancelamentosVendaV27.tratarRevisao)(entrada,contexto);
  }
  if(dados?.__integroRota==="CANCELAMENTO_INTEGRAL_VENDA_V27") {
    const {__integroRota,...entrada}=dados;
    return protegerSessao(cancelamentosVendaV27.cancelar)(entrada,contexto);
  }
  return protegerSessao(aprovacoesVendaV27.decidir)(dados,contexto);
});

// Operações críticas de carteira: somente backend, sessão validada a cada commit.
const { criarOperacoesClientesV27 } = require("./v27-client-operations");
const operacoesClientesV27 = criarOperacoesClientesV27({ admin, functions, db: dbSessaoProtegida });
exports.operarClienteV27 = functions.region("southamerica-east1").https.onCall(
  protegerSessao(operacoesClientesV27.executar)
);

const { criarAprovacoesClientesV27 } = require("./v27-client-approvals");
const aprovacoesClientesV27 = criarAprovacoesClientesV27({ admin, functions, db: dbSessaoProtegida });
// Reutiliza a callable existente, cujo IAM já está provisionado no Firebase.
// As duas novas rotas mantêm validação de sessão e isolamento por tenant no servidor.
// Primeiro acesso autentica pelo Firebase Auth, antes da sessao operacional V27.
// Reusa a callable existente para nao criar novas permissoes IAM.
async function concluirPrimeiroAcessoV27(dados, contexto) {
  const uid = String(contexto?.auth?.uid || "");
  if (!uid) erroHttps("unauthenticated", "Autentique-se com a senha provisoria.");
  const novaSenha = String(dados?.novaSenha || "");
  if (novaSenha.length < 12 || novaSenha.length > 128 ||
      !/[A-Za-z]/.test(novaSenha) || !/\d/.test(novaSenha)) {
    erroHttps("invalid-argument", "Use senha de 12 a 128 caracteres com letras e numeros.");
  }
  const perfilRef = db.collection("usuarios").doc(uid);
  async function validarPrimeiroAcesso(reader = { get: ref => ref.get() }) {
    const snap = await reader.get(perfilRef);
    const perfil = snap.exists ? snap.data() || {} : {};
    if (perfil.authUid !== uid || perfil.acessoLiberado !== false ||
        perfil.trocaSenhaObrigatoria !== true || perfil.empresaBloqueada === true ||
        perfil.provisionamentoAuth !== "PROVISIONADO" ||
        perfil.ativo === false || perfil.excluido === true ||
        String(perfil.status || "").toUpperCase() !== "ATIVO" ||
        String(perfil.tipoUsuario || "").toLowerCase() === "master_global") {
      erroHttps("failed-precondition", "Primeiro acesso nao autorizado para esta conta.");
    }
    const tenant = String(perfil.clientePlataformaId || "").trim();
    if (tenant) {
      const { empresaLiberada } = require("./company-access");
      const bases = await Promise.all(["clientes_integro", "clientes_plataforma"].map(
        colecao => reader.get(db.collection(colecao).doc(tenant))
      ));
      if (bases.some(doc => doc.exists && !empresaLiberada(doc.data() || {})))
        erroHttps("permission-denied", "Empresa bloqueada ou periodo de teste expirado.");
    }
    return tenant;
  }
  const tenantInicial = await validarPrimeiroAcesso();
  const rawJwt = String(contexto.rawRequest?.headers?.authorization || "").replace(/^Bearer /i, "");
  if (rawJwt) await admin.auth().verifyIdToken(rawJwt, true);
  const usuarioAuth = await admin.auth().getUser(uid);
  if (usuarioAuth.disabled) erroHttps("permission-denied", "Conta bloqueada.");
  // Atualiza apenas a propria credencial. Nunca guarda ou registra a senha.
  await admin.auth().updateUser(uid, { password: novaSenha });
  // A alteração de senha no Auth é externa à transação. Uma suspensão
  // concorrente nunca pode ser revertida pela conclusão de primeiro acesso.
  await db.runTransaction(async tx => {
    const tenantAtual = await validarPrimeiroAcesso(tx);
    if (tenantAtual !== tenantInicial) erroHttps("permission-denied", "Vínculo alterado durante o primeiro acesso.");
    tx.set(perfilRef, {
      trocaSenhaObrigatoria: false,
      acessoLiberado: true,
      senhaInicialDefinidaEm: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  });
  await admin.auth().revokeRefreshTokens(uid);
  return { ok: true, requerNovoLogin: true };
}

exports.solicitarCadastroDuplicadoV27 = functions.region("southamerica-east1").https.onCall((dados, contexto) => {
  if (dados?.__integroRota === "PRIMEIRO_ACESSO_V1") return concluirPrimeiroAcessoV27(dados, contexto);
  if (dados?.__integroRota === "MASTER_GLOBAL_ONBOARDING_V1") {
    const handlers = {
      salvarCliente: onboardingGlobal.salvarCliente,
      salvarPermissaoAtendimentoPiloto: onboardingGlobal.salvarPermissaoAtendimentoPiloto,
      consultarPermissaoAtendimentoPiloto: onboardingGlobal.consultarPermissaoAtendimentoPiloto,
      listarAtendimentoPiloto: onboardingGlobal.listarAtendimentoPiloto,
      salvarClientePiloto: onboardingGlobal.salvarClientePiloto,
      criarMasterLocalPiloto: onboardingGlobal.criarMasterLocalPiloto,
      ativarPrimeiroTestePiloto: onboardingGlobal.ativarPrimeiroTestePiloto,
      salvarLogoCliente: onboardingGlobal.salvarLogoCliente,
      consultarDocumento: onboardingGlobal.consultarDocumento,
      alterarAcesso: onboardingGlobal.alterarAcesso,
      ativarTeste: onboardingGlobal.ativarTeste,
      criarMasterLocal: onboardingGlobal.criarMasterLocal,
      listarPainel: gestaoGlobal.listarPainel,
      salvarDepartamento: gestaoGlobal.salvarDepartamento,
      salvarPlano: gestaoGlobal.salvarPlano,
      salvarConfiguracoes: gestaoGlobal.salvarConfiguracoes,
      salvarUsuarioInterno: gestaoGlobal.salvarUsuarioInterno,
      provisionarInternoLegado: gestaoGlobal.provisionarInternoLegado,
      editarMasterLocal: gestaoGlobal.editarMasterLocal,
      alterarAcessoUsuario: gestaoGlobal.alterarAcessoUsuario,
      criarNotificacao: gestaoGlobal.criarNotificacao,
      marcarNotificacaoLida: gestaoGlobal.marcarNotificacaoLida,
      salvarClientesConsultaFuncionario: gestaoGlobal.salvarClientesConsultaFuncionario,
      listarClientesConsultaFuncionario: gestaoGlobal.listarClientesConsultaFuncionario,
      consultarClienteAutorizadoFuncionario: gestaoGlobal.consultarClienteAutorizadoFuncionario,
      salvarVinculosMasterLocal: gestaoGlobal.salvarVinculosMasterLocal,
      consultarVinculosMasterLocal: gestaoGlobal.consultarVinculosMasterLocal,
      listarEmpresasVinculadasMasterLocal: gestaoGlobal.listarEmpresasVinculadasMasterLocal,
      listarIndicadoresFinanceirosConsolidadosMasterLocal: gestaoGlobal.listarIndicadoresFinanceirosConsolidadosMasterLocal,
      listarAvisosInternos: gestaoGlobal.listarAvisosInternos,
      listarChat: gestaoGlobal.listarChat,
      enviarChat: gestaoGlobal.enviarChat
    };
    const acao = String(dados?.acao || "");
    const handler = Object.prototype.hasOwnProperty.call(handlers, acao) ? handlers[acao] : null;
    if (!handler) throw new functions.https.HttpsError("invalid-argument", "Operação Master Global inválida.");
    const { __integroRota, acao: acaoRecebida, ...entrada } = dados;
    return protegerSessao(handler)(entrada, contexto);
  }
  if (dados?.__integroRota === "ATENDIMENTO_LEAD_V27") {
    const { __integroRota, ...operacao } = dados;
    return protegerSessao(aprovacoesClientesV27.atendimentoLead,{leituraEmRevisao:operacao.acao==="CONSULTAR"})(operacao,contexto);
  }
  if (dados?.__integroRota === "CONSULTAR_DOCUMENTO_CLIENTE_V27") {
    const { __integroRota, ...consulta } = dados;
    return protegerSessao(aprovacoesClientesV27.consultarDocumento)(consulta, contexto);
  }
  if (dados?.__integroRota === "CADASTRAR_CLIENTE_OPERACIONAL_V27") {
    const { __integroRota, ...cadastro } = dados;
    return protegerSessao(aprovacoesClientesV27.cadastrarCliente)(cadastro, contexto);
  }
  return protegerSessao(aprovacoesClientesV27.solicitar)(dados, contexto);
});
exports.decidirCadastroDuplicadoV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(aprovacoesClientesV27.decidir));

const { criarConfiguracoesV27 } = require("./v27-config");
const configuracoesV27 = criarConfiguracoesV27({ admin, functions, db: dbSessaoProtegida });
const {createApprovalWorkflow} = require("./operational-approval-transactions");
const operationalApprovalWorkflow = createApprovalWorkflow({admin,functions,db:dbSessaoProtegida});
exports.salvarConfiguracoesEmpresaV27 = functions.region("southamerica-east1").https.onCall((dados, contexto) => {
  if(dados?.__integroRota === "LER_RASCUNHO_APROVACOES_V27") return protegerSessao(operationalApprovalWorkflow.readDraft)(dados,contexto);
  if(dados?.__integroRota === "SALVAR_RASCUNHO_APROVACOES_V27") return protegerSessao(operationalApprovalWorkflow.saveDraft)(dados,contexto);
  if(dados?.__integroRota === "ALTERAR_SITUACAO_APROVACOES_V27") return protegerSessao(operationalApprovalWorkflow.changeStatus)(dados,contexto);
  if (dados?.__integroRota === "DESTINOS_RECEBIMENTO_V27") {
    return protegerSessao(configuracoesV27.salvarDestinosRecebimento)(dados, contexto);
  }
  return protegerSessao(configuracoesV27.salvar)(dados, contexto);
});

const { criarChatV27 } = require("./v27-chat");
const chatV27 = criarChatV27({ admin, functions, db: dbSessaoProtegida });
exports.atualizarEstadoMensagensChatV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(chatV27.atualizarEstadoMensagens));
exports.excluirMensagemChatV27 = functions.region("southamerica-east1").https.onCall(protegerSessao(chatV27.excluirMensagem));

const { criarNotificacoesLeadV27 } = require("./v27-lead-notifications");
const notificacoesLeadV27 = criarNotificacoesLeadV27({ db: dbSessaoProtegida, functions, admin });
exports.emitirNotificacaoLeadV27 = functions.region("southamerica-east1").https.onCall(
  protegerSessao(notificacoesLeadV27.emitir)
);

const { criarManutencaoV27 } = require("./v27-maintenance");
const manutencaoV27 = criarManutencaoV27({ admin, functions, db });
exports.limparNotificacoesLixeiraV27 = manutencaoV27.limparNotificacoesAgendada;

const { criarCicloCaixa } = require("./box-lifecycle");
const cicloCaixa = criarCicloCaixa({ db: dbSessaoProtegida, functions });
exports.abrirCaixaOperacional = functions.region("southamerica-east1").https.onCall(protegerSessao(cicloCaixa.abrir));
exports.tratarDivergenciaCaixaOperacional = functions.region("southamerica-east1").https.onCall(protegerSessao(cicloCaixa.tratar));
exports.conferirCaixaOperacional = functions.region("southamerica-east1").https.onCall(protegerSessao(cicloCaixa.conferir,{leituraEmRevisao:true}));
exports.fecharCaixaOperacional = functions.region("southamerica-east1").https.onCall(protegerSessao(cicloCaixa.fechar));
exports.reabrirCaixaOperacional = functions.region("southamerica-east1").https.onCall(protegerSessao(cicloCaixa.reabrir));
exports.consultarDatasCaixaEquipe = functions.region("southamerica-east1").https.onCall(protegerSessao(cicloCaixa.datasEquipe));
