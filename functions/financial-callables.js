"use strict";

const crypto = require("node:crypto");
const core = require("./financial-core");
const recoverySalePolicy = require("./recovery-sale-policy");
const {resolverLancamentoPagamento}=require("./payment-ledger");
const {createApprovalWorkflow}=require("./operational-approval-transactions");
const {vendaTransferida, parcelaTransferida} = require("./transferred-collection-scope");

function criarOperacoesFinanceiras({ admin, functions, db }) {
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const approvalWorkflow=createApprovalWorkflow({admin,functions,db});

  function erro(codigo, mensagem) {
    throw new functions.https.HttpsError(codigo, mensagem);
  }

  function validarId(valor, nome) {
    const id = core.texto(valor);
    if (!id || id.includes("/") || id.length > 1400) erro("invalid-argument", `${nome} inválido.`);
    return id;
  }

  function idsUsuario(uid, usuario = {}) {
    return new Set([
      uid,
      usuario.authUid,
      usuario.uid,
      usuario.id,
      usuario.usuarioId,
      usuario.vendedorId
    ].map(core.texto).filter(Boolean));
  }

  function pertenceAoUsuario(dados = {}, uid, usuario = {}) {
    const ids = idsUsuario(uid, usuario);
    return [
      dados.vendedorAuthUid,
      dados.vendedorUid,
      dados.abertoPorUid,
      dados.uid,
      dados.usuarioId,
      dados.vendedorId,
      dados.criadoPorId
    ].map(core.texto).some(valor => valor && ids.has(valor));
  }

  async function usuarioAtivo(contexto, reader, uidOriginal) {
    const uid = core.texto(uidOriginal || contexto?.auth?.uid);
    if (!uid) erro("unauthenticated", "Sessão não autenticada.");
    const ref = db.collection("usuarios").doc(uid);
    const snapshot = reader ? await reader.get(ref) : await ref.get();
    if (!snapshot.exists) erro("permission-denied", "Perfil operacional não encontrado.");
    const usuario = snapshot.data() || {};
    const status = core.normalizarStatus(usuario.status);
    if (
      core.texto(usuario.authUid) !== uid ||
      usuario.acessoLiberado !== true || usuario.ativo === false || usuario.excluido === true ||
      usuario.trocaSenhaObrigatoria === true || usuario.empresaBloqueada === true ||
      ["MASTER_GLOBAL", "USUARIO_INTEGRO"].includes(core.normalizarStatus(usuario.tipoUsuario)) ||
      ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(status)
    ) {
      erro("permission-denied", "Usuário sem acesso operacional.");
    }
    // Contas operacionais podem ter tipoUsuario="usuario_cliente" e cargoChave="vendedor".
    // Só cargos explícitos VENDEDOR ou MASTER_LOCAL estão autorizados.
    const papeis = [usuario.cargoChave, usuario.perfil, usuario.tipoUsuario, usuario.cargo]
      .map(core.normalizarStatus);
    const perfil = papeis.find(papel => ["VENDEDOR", "MASTER_LOCAL"].includes(papel)) || "";
    if (!perfil) {
      erro("permission-denied", "Perfil sem permissão para esta operação.");
    }
    const tenantId = core.texto(usuario.clientePlataformaId);
    if (!tenantId) erro("failed-precondition", "Usuário sem empresa vinculada.");
    return { uid, usuario, tenantId };
  }

  function validarTenant(dados, tenantId, nome) {
    if (!tenantId || core.texto(dados?.clientePlataformaId) !== tenantId) {
      erro("permission-denied", `${nome} não pertence à empresa atual.`);
    }
  }

  function validarCaixa(caixa, tenantId, uid, usuario) {
    validarTenant(caixa, tenantId, "Caixa");
    if (!["ABERTO", "REABERTO"].includes(core.normalizarStatus(caixa.status)))
      erro("failed-precondition", "O caixa está fechado.");
    if (caixa.ativo === false || caixa.excluido === true)
      erro("failed-precondition", "O caixa está inativo ou excluído.");
    if (!pertenceAoUsuario(caixa, uid, usuario)) erro("permission-denied", "Caixa não pertence ao vendedor autenticado.");
  }

  function validarRegistroDoVendedor(dados, tenantId, uid, usuario, nome) {
    validarTenant(dados, tenantId, nome);
    if (!pertenceAoUsuario(dados, uid, usuario)) erro("permission-denied", `${nome} não pertence ao vendedor autenticado.`);
  }

  function nomeUsuario(usuario) {
    return core.texto(usuario.nome || usuario.nomeCompleto || usuario.email);
  }

  function saldoRealCentavos(valor) {
    if (valor === undefined || valor === null || core.texto(valor) === "") return null;
    const direto = Number(valor);
    if (Number.isFinite(direto)) return Math.round(direto * 100);
    const normalizado = core.texto(valor)
      .replace(/[^\d,.-]/g, "")
      .replace(/\.(?=\d{3}(?:\D|$))/g, "")
      .replace(",", ".");
    const convertido = Number(normalizado);
    return Number.isFinite(convertido) ? Math.round(convertido * 100) : null;
  }

  function saldoClienteParaBloqueioVenda(cliente = {}) {
    const saldoOficial = saldoRealCentavos(cliente?.saldoDevedor);
    if (saldoOficial !== null) return saldoOficial <= 0 ? 0 : saldoOficial;
    if (Number.isInteger(cliente?.saldoDevedorCentavos)) {
      return cliente.saldoDevedorCentavos <= 0 ? 0 : cliente.saldoDevedorCentavos;
    }
    for (const campo of ["saldoAtual", "saldo", "valorEmAberto"]) {
      const centavos = saldoRealCentavos(cliente?.[campo]);
      if (centavos !== null && centavos > 1) return centavos;
    }
    return 0;
  }

  function idUsuario(uid, usuario) {
    return core.texto(usuario.id || usuario.usuarioId || uid);
  }

  async function localizarClienteNaTransacao(transaction, clienteId, aliases = {}, tenantId) {
    const candidatos = [...new Set([
      clienteId, aliases.clienteOperacionalId, aliases.clienteLegadoId, aliases.clienteId
    ].map(core.texto).filter(Boolean))];

    for (const id of candidatos) {
      const operacionalRef = db.collection("clientes_operacionais").doc(id);
      const operacionalSnap = await transaction.get(operacionalRef);
      if (operacionalSnap.exists) {
        validarTenant(operacionalSnap.data(), tenantId, "Cliente operacional");
        return { ref: operacionalRef, snap: operacionalSnap, colecao: "clientes_operacionais", idCanonico: operacionalSnap.id };
      }
    }

    for (const id of candidatos) {
      const porLegado = db.collection("clientes_operacionais").where("clientePlataformaId", "==", tenantId).where("clienteLegadoId", "==", id).limit(2);
      const snap = await transaction.get(porLegado);
      if (snap.docs.length > 1) erro("failed-precondition", "Vínculo legado ambíguo nesta empresa.");
      if (!snap.empty && snap.docs.length === 1) {
        return { ref: snap.docs[0].ref, snap: snap.docs[0], colecao: "clientes_operacionais", idCanonico: snap.docs[0].id };
      }
    }

    for (const id of candidatos) {
      const legadoRef = db.collection("clientes").doc(id);
      const legadoSnap = await transaction.get(legadoRef);
      if (legadoSnap.exists) {
        validarTenant(legadoSnap.data(), tenantId, "Cliente legado");
        const operacionalId = core.texto(legadoSnap.data()?.clienteOperacionalId);
        if (operacionalId) {
          const operacionalRef = db.collection("clientes_operacionais").doc(operacionalId);
          const operacionalSnap = await transaction.get(operacionalRef);
          if (operacionalSnap.exists) {
            validarTenant(operacionalSnap.data(), tenantId, "Cliente operacional");
            return { ref: operacionalRef, snap: operacionalSnap, colecao: "clientes_operacionais", idCanonico: operacionalSnap.id };
          }
        }
        return { ref: legadoRef, snap: legadoSnap, colecao: "clientes", idCanonico: legadoSnap.id };
      }
    }

    const ref = db.collection("clientes_operacionais").doc(clienteId);
    return { ref, snap: await transaction.get(ref), colecao: "clientes_operacionais", idCanonico: clienteId };
  }

  function idSeguro(valor) {
    return core.texto(valor).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 220);
  }

  function papelUsuario(usuario = {}) {
    return core.normalizarStatus(usuario.tipoUsuario || usuario.cargoChave || usuario.cargo || usuario.perfil);
  }

  function equipesUsuario(usuario = {}) {
    return [...new Set([
      ...(Array.isArray(usuario.equipeIds) ? usuario.equipeIds : []),
      ...(Array.isArray(usuario.equipesIds) ? usuario.equipesIds : []),
      usuario.equipeId
    ].map(core.texto).filter(Boolean))];
  }

  function configuracaoAnaliseSaldo(config = {}) {
    const clientes = config.clientes || {};
    const regra = clientes.vendaComSaldoAtivo || clientes.novaVendaComSaldoAtivo || {};
    return regra.permitirAnalise === true || regra.exigirAnalise === true || clientes.permitirNovaVendaComSaldoAtivo === true;
  }

  function autorizacaoVendaComSaldoValida(cliente = {}, uid, valorEmprestadoCentavos, condicoes = {}) {
    const expira = Number(cliente.vendaComSaldoAutorizadaAteMs || 0);
    const aprovadas = cliente.vendaComSaldoAutorizacaoCondicoes;
    // Autorizações legadas sem as condições expiram normalmente em até 24h.
    // Novas aprovações devem corresponder integralmente à proposta analisada.
    const termosValidos = !aprovadas || (
      Number(aprovadas.taxaJuros) === Number(condicoes.taxaJuros) &&
      Number(aprovadas.quantidadeParcelas) === Number(condicoes.quantidadeParcelas) &&
      core.normalizarStatus(aprovadas.frequencia) === core.normalizarStatus(condicoes.frequencia) &&
      core.texto(aprovadas.primeiraCobranca) === core.texto(condicoes.primeiraCobranca) &&
      core.normalizarStatus(aprovadas.tipoVenda) === core.normalizarStatus(condicoes.tipoVenda) &&
      core.texto(aprovadas.produtoId) === core.texto(condicoes.produtoId)
    );
    return cliente.vendaComSaldoAutorizada === true && termosValidos &&
      core.texto(cliente.vendaComSaldoAutorizadaParaUid) === core.texto(uid) &&
      Number(cliente.vendaComSaldoAutorizadaValorCentavos || 0) === Number(valorEmprestadoCentavos || 0) &&
      expira > Date.now();
  }

  async function notificarAnaliseVenda({ tenantId, vendedorUid, vendedorNome, equipeId, solicitacaoId, clienteNome, valorEmprestadoCentavos }) {
    const usuarios = await db.collection("usuarios").where("clientePlataformaId", "==", tenantId).limit(1000).get();
    const destinatarios = usuarios.docs
      .map(doc => ({ id: doc.id, ...(doc.data() || {}) }))
      .filter(usuario => {
        const status = core.normalizarStatus(usuario.status);
        if (usuario.acessoLiberado !== true || ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(status)) return false;
        const papel = papelUsuario(usuario);
        if (["MASTER_LOCAL", "GERENTE"].includes(papel)) return true;
        if (papel !== "SUPERVISOR") return false;
        if (!equipeId) return true;
        return equipesUsuario(usuario).includes(core.texto(equipeId));
      });
    const agoraTexto = new Date().toISOString();
    await Promise.all(destinatarios.map(destino => {
      const destinoUid = core.texto(destino.authUid || destino.uid || destino.id);
      if (!destinoUid) return null;
      return db.collection("notificacoes").doc(`venda_saldo_${idSeguro(solicitacaoId)}_${idSeguro(destinoUid)}`).set({
        clientePlataformaId: tenantId,
        destinatarioAuthUid: destinoUid,
        usuarioAuthUid: destinoUid,
        usuarioUid: destinoUid,
        tipo: "VENDA_COM_SALDO_ATIVO_APROVACAO",
        titulo: "Nova venda aguardando análise",
        mensagem: `${vendedorNome || "Vendedor"} solicitou nova venda para ${clienteNome || "cliente"} no valor de R$ ${(Number(valorEmprestadoCentavos || 0) / 100).toFixed(2).replace(".", ",")}.`,
        prioridade: "ALTA",
        origemModulo: "VENDAS",
        entidadeTipo: "SOLICITACAO",
        entidadeId: solicitacaoId,
        rota: { tela: "movimentacoes", aba: "solicitacoes", acao: "VENDA_COM_SALDO_ATIVO" },
        lida: false,
        naLixeira: false,
        criadoEmTexto: agoraTexto,
        criadoEm: ts()
      }, { merge: true });
    }));
  }

  async function registrarVenda(dadosRecebidos, contexto, internal=null) {
    const entrada = dadosRecebidos?.entrada || dadosRecebidos || {};
    // Rota operacional explícita na callable existente (IAM não permite novos endpoints).
    if (entrada.acaoConferenciaCaixa !== undefined) {
      if(internal)erro("failed-precondition","Rota incompatível com aprovação.");
      return require("./cash-conference").conferenciaCaixa({admin,functions,db},entrada,contexto);
    }
    if (entrada.acaoMovimentacaoCaixa !== undefined) {
      if(internal)erro("failed-precondition","Rota incompatível com a aprovação de venda.");
      return require("./cash-movements").movimentarCaixa({admin,functions,db},entrada,contexto);
    }
    const sessao = await usuarioAtivo(contexto,internal?.tx,internal?.request.actorUid);
    const { uid, usuario, tenantId } = sessao;
    const caixaId = validarId(entrada.caixaId, "Caixa");
    const clienteId = validarId(entrada.clienteOperacionalId || entrada.clienteId, "Cliente");
    const operacaoId = validarId(entrada.operacaoId, "Operação");
    const valorEmprestadoCentavos = Number.isInteger(entrada.valorEmprestadoCentavos)
      ? entrada.valorEmprestadoCentavos
      : Math.round(Number(entrada.valorEmprestado || entrada.valor || 0) * 100);
    const taxaJuros = Number(entrada.taxaJuros || 0);
    const quantidadeParcelas = Number(entrada.quantidadeParcelas ?? entrada.parcelas);
    if (!Number.isSafeInteger(quantidadeParcelas) || quantidadeParcelas < 1 || quantidadeParcelas > 90)
      erro("invalid-argument", "Quantidade de parcelas deve ser um número inteiro de 1 a 90.");
    const frequencia = core.normalizarStatus(entrada.frequencia || "DIARIA");
    const tipoVenda = core.normalizarStatus(entrada.tipoVenda || "NOVA");
    const produtoId=core.texto(entrada.produtoId);
    if(produtoId&&!/^[a-z0-9-]{1,80}$/.test(produtoId))erro("invalid-argument","Produto inválido.");
    if (!["NOVA", "RENOVACAO"].includes(tipoVenda)) erro("invalid-argument", "Tipo de venda inválido.");
    const primeiraCobranca = core.texto(entrada.primeiraCobranca || entrada.dataPrimeiraCobranca).slice(0, 10);
    if (!Number.isSafeInteger(valorEmprestadoCentavos) || valorEmprestadoCentavos <= 0) erro("invalid-argument", "Valor emprestado inválido.");
    if (!Number.isFinite(taxaJuros) || taxaJuros < 0 || taxaJuros > 1000) erro("invalid-argument", "Taxa de juros inválida.");
    const valorTotalCentavos = Math.round(valorEmprestadoCentavos * (1 + taxaJuros / 100));
    if (!Number.isSafeInteger(valorTotalCentavos) || valorTotalCentavos <= 0) erro("invalid-argument", "Valor total fora do limite permitido.");
    const totalInformado = Number.isInteger(entrada.valorTotalCentavos)
      ? entrada.valorTotalCentavos
      : (Number.isFinite(Number(entrada.valorTotalVenda)) ? Math.round(Number(entrada.valorTotalVenda) * 100) : valorTotalCentavos);
    if (!Number.isSafeInteger(totalInformado) || Math.abs(totalInformado - valorTotalCentavos) > 1) erro("invalid-argument", "O valor total não corresponde ao principal e aos juros.");

    let parcelas;
    try {
      parcelas = core.calcularParcelas({ valorTotalCentavos, quantidadeParcelas, primeiraCobranca, frequencia });
    } catch (falha) {
      erro("invalid-argument", falha.message);
    }

    const vendaId = core.vendaIdDeterministica({ tenantId, caixaId, clienteId, operacaoId });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const vendaRef = db.collection("vendas").doc(vendaId);
    const vendedorId = idUsuario(uid, usuario);
    const vendedorNome = nomeUsuario(usuario);
    const dataOperacional = core.hojeSP();
    const configRefs=[db.collection("configuracoes_empresas").doc(tenantId),db.collection("configuracoes_empresa").doc(tenantId)];
    const [configuracaoAtualSnap, configuracaoLegadaSnap] = await Promise.all(
      configRefs.map(ref=>internal?internal.tx.get(ref):ref.get().catch(()=>null))
    );
    const configuracaoEmpresa = configuracaoAtualSnap?.exists
      ? (configuracaoAtualSnap.data() || {})
      : (configuracaoLegadaSnap?.exists ? (configuracaoLegadaSnap.data() || {}) : {});
    const permitirAnaliseSaldoAtivo = configuracaoAnaliseSaldo(configuracaoEmpresa);
    // A solicitação pertence à operação, não apenas ao valor e ao dia.
    // Evita sobrescrever análise pendente de outro contrato com condições diferentes.
    const hashSolicitacao = crypto.createHash("sha256")
      .update(JSON.stringify([tenantId,uid,clienteId,operacaoId])).digest("hex").slice(0,32);
    const solicitacaoSaldoId = `vsa_${idSeguro(tenantId).slice(0,40)}_${hashSolicitacao}`;

    const run=internal?fn=>fn(internal.tx):fn=>db.runTransaction(fn);
    const resultado = await run(async transaction => {
      const [caixaSnap, clienteLocalizado, vendaSnap] = await Promise.all([
        transaction.get(caixaRef),
        localizarClienteNaTransacao(transaction, clienteId, entrada, tenantId),
        transaction.get(vendaRef)
      ]);
      const clienteRef = clienteLocalizado.ref;
      const clienteSnap = clienteLocalizado.snap;
      const clienteIdCanonico = core.texto(clienteLocalizado.idCanonico || clienteId);
      if (!caixaSnap.exists) erro("not-found", "Caixa não encontrado.");
      if (!clienteSnap.exists) erro("not-found", "Cliente não encontrado.");
      const caixa = caixaSnap.data() || {};
      const cliente = clienteSnap.data() || {};
      validarCaixa(caixa, tenantId, uid, usuario);
      validarTenant(cliente, tenantId, "Cliente");
      if (cliente.recuperacaoCreditoId) erro("failed-precondition", "Cliente em Recuperação de Crédito. Use a fila de Acordos.");
      if (!pertenceAoUsuario(cliente, uid, usuario)) erro("permission-denied", "Cliente não pertence ao vendedor autenticado.");
      const idsClienteVenda = new Set([clienteIdCanonico, cliente.clienteLegadoId, cliente.clienteOperacionalId].map(core.texto).filter(Boolean));
      if ([entrada.clienteId, entrada.clienteOperacionalId, entrada.clienteLegadoId].map(core.texto).filter(Boolean).some(id => !idsClienteVenda.has(id)))
        erro("failed-precondition", "Referências do cliente da venda não conferem.");

      if (vendaSnap.exists) {
        if(internal)erro("failed-precondition","Venda original já registrada. Confira a carteira.");
        const existente = vendaSnap.data() || {};
        validarRegistroDoVendedor(existente, tenantId, uid, usuario, "Venda");
        if (["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(
          core.normalizarStatus(existente.statusVenda || existente.status)) ||
          existente.excluido === true || existente.ativo === false)
          erro("failed-precondition", "Esta operação foi cancelada. Crie outra venda com nova identificação.");
        const compativel = core.texto(existente.operacaoId) === operacaoId &&
          core.texto(existente.caixaId) === caixaId &&
          [clienteId, clienteIdCanonico].includes(core.texto(existente.clienteOperacionalId || existente.clienteId)) &&
          core.normalizarStatus(existente.tipoVenda || "NOVA") === tipoVenda &&
          core.texto(existente.produtoId) === produtoId &&
          core.centavosDe(existente,"valorEmprestadoCentavos",["valorEmprestado"]) === valorEmprestadoCentavos &&
          core.centavosDe(existente,"valorTotalVendaCentavos",["valorTotalVenda"]) === valorTotalCentavos &&
          Number(existente.taxaJuros) === taxaJuros &&
          Number(existente.quantidadeParcelas) === quantidadeParcelas &&
          core.normalizarStatus(existente.frequencia) === frequencia &&
          core.texto(existente.dataPrimeiraCobranca) === primeiraCobranca;
        if (!compativel)
          erro("already-exists", "Operação já existente com condições diferentes. Revise a venda registrada.");
        return { ok: true, modo: "IDEMPOTENTE", vendaId, operacaoId };
      }
      // Catálogo canônico no mesmo commit: não aceitar produto de outro tenant,
      // inativo ou removido entre a leitura e a gravação.
      const snapCatalogo = produtoId && !internal ? await transaction.get(configRefs[0]) : configuracaoAtualSnap;
      const catalogo = snapCatalogo?.exists ? snapCatalogo.data() : null;
      const produto = produtoId && Array.isArray(catalogo?.clientes?.produtos)
        ? catalogo.clientes.produtos.find(p=>p?.id===produtoId&&p.ativo!==false&&typeof p.nome==="string"&&p.nome.trim().length>0&&p.nome.trim().length<=80) : null;
      if(produtoId&&!produto)erro("failed-precondition","Produto não está ativo no catálogo desta empresa.");
      const produtoVenda=produto ? {produtoId,produtoNome:produto.nome.trim()} : {};


      const restricaoRecuperacao=recoverySalePolicy.bloqueio(cliente,dataOperacional);
      const documentoRecuperacao=recoverySalePolicy.documento(cliente);
      // Mesmo documento em outra ficha da empresa não pode contornar uma recuperação.
      if(documentoRecuperacao){
        const pares=await transaction.get(db.collection("clientes_operacionais")
          .where("clientePlataformaId","==",tenantId).where("documentoNormalizado","==",documentoRecuperacao).limit(21));
        if(pares.docs.length>20)erro("failed-precondition","Cadastros do documento exigem revisão de identidade.");
        if(pares.docs.some(doc=>doc.id!==clienteIdCanonico&&recoverySalePolicy.bloqueio(doc.data()||{},dataOperacional).ativo))
          erro("failed-precondition","Documento possui restrição de recuperação em outra ficha. Solicite revisão do cadastro.");
      }
      let configRecuperacao=configuracaoEmpresa;
      if(restricaoRecuperacao.ativo){
        const [atual,legada]=await Promise.all(configRefs.map(ref=>transaction.get(ref)));
        configRecuperacao=atual.exists?(atual.data()||{}):legada.exists?(legada.data()||{}):{};
        if(restricaoRecuperacao.emRecuperacao||!restricaoRecuperacao.consistente||!documentoRecuperacao||
           clienteLocalizado.colecao!=="clientes_operacionais")
          erro("failed-precondition","Cliente em recuperação ou sem liberação confirmada. Revise a ficha antes de vender.");
      }
      const autorizacaoRecuperacaoValida=restricaoRecuperacao.ativo&&recoverySalePolicy.autorizacaoValida(cliente,{
        clienteId:clienteIdCanonico,tenantId,uid,valorEmprestadoCentavos,condicoes:{taxaJuros,quantidadeParcelas,frequencia,primeiraCobranca,tipoVenda,produtoId},config:configRecuperacao
      });
      const precisaAnaliseRecuperacao=restricaoRecuperacao.ativo&&!autorizacaoRecuperacaoValida;
      if(precisaAnaliseRecuperacao&&!recoverySalePolicy.configuracao(configRecuperacao).permitirAutorizacao)
        erro("failed-precondition","Venda bloqueada até "+restricaoRecuperacao.ate+". A empresa não permite autorização antecipada.");
      const saldoClienteCentavos = saldoClienteParaBloqueioVenda(cliente);
      // Nova venda ou renovação nunca elimina saldo anterior, inclusive centavos
      // residuais e saldo aprovado pela análise administrativa.
      const novoSaldoClienteCentavos = saldoClienteCentavos + valorTotalCentavos;
      if (!Number.isSafeInteger(novoSaldoClienteCentavos) || novoSaldoClienteCentavos <= 0) {
        erro("failed-precondition", "Saldo consolidado fora do limite seguro.");
      }
      const autorizacaoSaldoAtivo = autorizacaoVendaComSaldoValida(
        cliente, uid, valorEmprestadoCentavos,
        { taxaJuros, quantidadeParcelas, frequencia, primeiraCobranca, tipoVenda, produtoId }
      );
      if (precisaAnaliseRecuperacao || (saldoClienteCentavos > 100 && !autorizacaoSaldoAtivo)) {
        if (!precisaAnaliseRecuperacao && !permitirAnaliseSaldoAtivo) {
          erro("failed-precondition", "Cliente possui saldo devedor ativo. Nova venda bloqueada pela política da empresa.");
        }
        const idAnalise=precisaAnaliseRecuperacao?solicitacaoSaldoId.replace(/^vsa_/,"vsa_rec_"):solicitacaoSaldoId;
        const solicitacaoRef = db.collection("solicitacoes").doc(idAnalise);
        const solicitacaoSnap = await transaction.get(solicitacaoRef);
        const solicitacaoExistente = solicitacaoSnap.exists ? (solicitacaoSnap.data() || {}) : {};
        const statusSolicitacao = core.normalizarStatus(solicitacaoExistente.status);
        if (solicitacaoSnap.exists) {
          if (statusSolicitacao !== "PENDENTE")
            erro("failed-precondition", "Solicitação já decidida. Registre uma nova operação para solicitar análise.");
          if (core.texto(solicitacaoExistente.motivoAnalise) !== (precisaAnaliseRecuperacao?"POS_RECUPERACAO":"") ||
              (precisaAnaliseRecuperacao&&(core.texto(solicitacaoExistente.ultimaRecuperacaoCreditoId)!==core.texto(cliente.ultimaRecuperacaoCreditoId)||core.texto(solicitacaoExistente.bloqueioVendaRecuperacaoAte)!==restricaoRecuperacao.ate||core.texto(solicitacaoExistente.documentoNormalizado)!==documentoRecuperacao)) ||
              core.texto(solicitacaoExistente.operacaoSolicitadaId) !== operacaoId ||
              Number(solicitacaoExistente.valorEmprestadoCentavos) !== valorEmprestadoCentavos ||
              Number(solicitacaoExistente.valorTotalVendaCentavos) !== valorTotalCentavos ||
              core.texto(solicitacaoExistente.produtoId) !== produtoId ||
              Number(solicitacaoExistente.taxaJuros) !== taxaJuros ||
              Number(solicitacaoExistente.quantidadeParcelas) !== quantidadeParcelas ||
              core.normalizarStatus(solicitacaoExistente.frequencia) !== frequencia ||
              core.texto(solicitacaoExistente.primeiraCobranca) !== primeiraCobranca ||
              core.texto(solicitacaoExistente.caixaId) !== caixaId)
            erro("already-exists", "A operação já possui uma análise com outras condições.");
          return {
            ok: true, pendente: true, modo: "ANALISE_SALDO_ATIVO",
            ...(precisaAnaliseRecuperacao?{motivoAnalise:"POS_RECUPERACAO"}:{}),
            solicitacaoId: idAnalise, clienteId: clienteIdCanonico,
            clienteNome: core.texto(solicitacaoExistente.clienteNome),
            equipeId: core.texto(solicitacaoExistente.equipeId),
            saldoClienteCentavos, valorEmprestadoCentavos
          };
        }
        const agora = ts();
        transaction.set(solicitacaoRef, {
          clientePlataformaId: tenantId,
          tipo: "VENDA_COM_SALDO_ATIVO",
          ...(precisaAnaliseRecuperacao?{motivoAnalise:"POS_RECUPERACAO",documentoNormalizado:documentoRecuperacao,ultimaRecuperacaoCreditoId:core.texto(cliente.ultimaRecuperacaoCreditoId),bloqueioVendaRecuperacaoAte:restricaoRecuperacao.ate}:{}),
          status: "PENDENTE",
          clienteId: clienteIdCanonico,
          clienteOperacionalId: clienteIdCanonico,
          clienteColecao: clienteLocalizado.colecao,
          clienteNome: core.texto(entrada.clienteNome || cliente.nomeCompleto || cliente.nome || cliente.apelido || "Cliente"),
          saldoAtualCentavos: saldoClienteCentavos,
          valorEmprestadoCentavos,
          valorCentavos: valorEmprestadoCentavos,
          valor: core.reais(valorEmprestadoCentavos),
          valorTotalVendaCentavos: valorTotalCentavos,
          taxaJuros,
          quantidadeParcelas,
          frequencia,
          primeiraCobranca,
          tipoVenda,
          ...produtoVenda,
          caixaId,
          vendedorAuthUid: uid,
          vendedorUid: uid,
          vendedorId,
          vendedorNome,
          solicitanteAuthUid: uid,
          solicitanteNome: vendedorNome,
          criadoPorId: uid,
          equipeId: core.texto(caixa.equipeId || usuario.equipeId),
          operacaoSolicitadaId: operacaoId,
          solicitadoEmTexto: new Date().toISOString(),
          solicitadoEm: agora,
          atualizadoEm: agora
        }, { merge: true });
        return {
          ok: true,
          pendente: true,
          modo: "ANALISE_SALDO_ATIVO",
          ...(precisaAnaliseRecuperacao?{motivoAnalise:"POS_RECUPERACAO"}:{}),
          solicitacaoId: idAnalise,
          clienteId: clienteIdCanonico,
          clienteNome: core.texto(entrada.clienteNome || cliente.nomeCompleto || cliente.nome || cliente.apelido || "Cliente"),
          equipeId: core.texto(caixa.equipeId || usuario.equipeId),
          saldoClienteCentavos,
          valorEmprestadoCentavos
        };
      }

      const saldoCaixaCentavos = core.centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]);
      if (!Number.isSafeInteger(saldoCaixaCentavos) || saldoCaixaCentavos < valorEmprestadoCentavos)
        erro("failed-precondition", "Saldo insuficiente no caixa. Registre e confirme um ingresso antes da venda.");
      const novoSaldoCaixaCentavos = saldoCaixaCentavos - valorEmprestadoCentavos;
      const clienteNome = core.texto(entrada.clienteNome || cliente.nomeCompleto || cliente.nome || cliente.apelido || "Cliente");
      const proposta={rota:"VENDA",caixaId,clienteId:core.texto(entrada.clienteId)||clienteId,
        clienteOperacionalId:core.texto(entrada.clienteOperacionalId)||clienteId,
        clienteLegadoId:core.texto(entrada.clienteLegadoId),clienteCanonicoId:clienteIdCanonico,
        clienteNome:core.texto(cliente.nomeCompleto||cliente.nome||cliente.apelido||"Cliente"),
        operacaoId,valorEmprestadoCentavos,valorTotalCentavos,taxaJuros,quantidadeParcelas,frequencia,primeiraCobranca,tipoVenda,...produtoVenda,
        saldoClienteEsperadoCentavos:saldoClienteCentavos,diaOperacional:dataOperacional,origem:core.texto(entrada.origem||"vendedor")};
      // A indicação e a primeira venda usam a mesma transação. Consulta
      // limitada ao vínculo canônico do cliente e sua empresa.
      const origemLead=clienteLocalizado.colecao==="clientes_operacionais" &&
        (Boolean(cliente.indicacaoId)||core.normalizarStatus(cliente.statusCliente||cliente.status)==="LEAD"||
        ["INDICACAO","LEAD"].includes(core.normalizarStatus(cliente.origem||cliente.origemCliente)));
      let leadConfirmado=null,leadAviso=null;
      const converterClienteLead=tipoVenda==="NOVA"&&origemLead&&core.normalizarStatus(cliente.statusAtendimento)!=="CONVERTIDO";
      if(converterClienteLead){
        const leads=await transaction.get(db.collection("indicacoes")
          .where("clientePlataformaId","==",tenantId).where("clienteOperacionalId","==",clienteIdCanonico));
        const ativos=leads.docs.filter(doc=>["ATRIBUIDA","EM_ATENDIMENTO"].includes(core.normalizarStatus(doc.data()?.statusIndicacao||doc.data()?.status)));
        if(ativos.length>1)erro("failed-precondition","Mais de um lead ativo para este cliente. Revise o direcionamento.");
        if(cliente.indicacaoId&&(!ativos.length||ativos[0].id!==core.texto(cliente.indicacaoId)))
          erro("failed-precondition","O atendimento vinculado não está ativo. Confira o lead antes de vender.");
        if(ativos.length){
          const lead=ativos[0].data()||{};
          const dono=core.texto(lead.vendedorAuthUid||lead.vendedorDestinoAuthUid);
          const documentoCliente=core.texto(cliente.documentoNormalizado||cliente.documento).replace(/\D/g,"");
          const documentoLead=core.texto(lead.documentoNormalizado||lead.documentoCliente||lead.documento).replace(/\D/g,"");
          if(dono?dono!==uid:![uid,vendedorId].includes(core.texto(lead.vendedorDestinoId||lead.vendedorId)))
            erro("permission-denied","O lead está direcionado a outro vendedor.");
          if(documentoCliente&&documentoLead&&documentoCliente!==documentoLead)
            erro("failed-precondition","Documento do lead diverge da ficha. Corrija o cadastro.");
          leadConfirmado=ativos[0].ref;
          const criador=core.texto(lead.indicadoPorAuthUid||lead.criadoPorAuthUid);
          if(criador&&criador!==uid&&/^[a-zA-Z0-9_-]{1,180}$/.test(criador)){
            const pessoa=await transaction.get(db.collection("usuarios").doc(criador));
            const perfil=pessoa.data()||{};
            if(pessoa.exists&&core.texto(perfil.authUid)===criador&&core.texto(perfil.clientePlataformaId)===tenantId&&perfil.acessoLiberado===true&&perfil.ativo!==false&&perfil.excluido!==true)
              leadAviso={criador,indicacaoId:ativos[0].id};
          }
        }
      }
      const gate=await approvalWorkflow.guard(transaction,{tenantId,actorUid:uid,responsavelUid:uid,
        equipeId:core.texto(caixa.equipeId||usuario.equipeId),caixaId,operacaoId,tipo:"VENDA",valorCentavos:valorEmprestadoCentavos,payload:proposta},internal);
      if(gate.pendente)return gate;

      const jurosValorCentavos = valorTotalCentavos - valorEmprestadoCentavos;
      const agora = ts();

      const dadosVendaConfirmada = {
        ativo: true,
        excluido: false,
        operacaoId,
        idempotencyKey: vendaId,
        clienteId: clienteIdCanonico,
        clienteOperacionalId: clienteIdCanonico,
        clienteNome,
        clientePlataformaId: tenantId,
        clientePlataformaNome: core.texto(usuario.clientePlataformaNome || usuario.empresaNome),
        vendedorId,
        vendedorAuthUid: uid,
        vendedorUid: uid,
        vendedorNome,
        equipeId: core.texto(caixa.equipeId || usuario.equipeId),
        caixaId,
        tipoVenda,
        ...produtoVenda,
        valorEmprestadoCentavos,
        valorEmprestado: core.reais(valorEmprestadoCentavos),
        taxaJuros,
        jurosValorCentavos,
        jurosValor: core.reais(jurosValorCentavos),
        valorTotalVendaCentavos: valorTotalCentavos,
        valorTotalVenda: core.reais(valorTotalCentavos),
        saldoDevedorCentavos: valorTotalCentavos,
        saldoDevedor: core.reais(valorTotalCentavos),
        saldoAtual: core.reais(valorTotalCentavos),
        totalPagoCentavos: 0,
        totalPago: 0,
        valorParcelaCentavos: parcelas[0]?.valorParcelaCentavos || 0,
        valorParcela: core.reais(parcelas[0]?.valorParcelaCentavos || 0),
        quantidadeParcelas,
        parcelasPagas: 0,
        parcelasPendentes: quantidadeParcelas,
        frequencia,
        dataPrimeiraCobranca: primeiraCobranca,
        status: "ATIVA",
        statusVenda: "ATIVA",
        data: dataOperacional,
        dataVenda: dataOperacional,
        criadoEmTexto: new Date().toISOString()
      };
      transaction.create(vendaRef, {
        ...dadosVendaConfirmada,
        criadoEm: agora,
        atualizadoEm: agora
      });

      parcelas.forEach(parcela => {
        const parcelaId = `${vendaId}_p${String(parcela.numeroParcela).padStart(3, "0")}`;
        transaction.create(db.collection("parcelas").doc(parcelaId), {
          ativo: true,
          excluido: false,
          clientePlataformaId: tenantId,
          vendaId,
          clienteId: clienteIdCanonico,
          clienteOperacionalId: clienteIdCanonico,
          clienteNome,
          vendedorId,
          vendedorAuthUid: uid,
          vendedorUid: uid,
          vendedorNome,
          equipeId: core.texto(caixa.equipeId || usuario.equipeId),
          caixaId,
          numeroParcela: parcela.numeroParcela,
          totalParcelas: quantidadeParcelas,
          valorParcelaCentavos: parcela.valorParcelaCentavos,
          valorCentavos: parcela.valorParcelaCentavos,
          valor: core.reais(parcela.valorParcelaCentavos),
          valorPrevisto: core.reais(parcela.valorParcelaCentavos),
          valorPagoCentavos: 0,
          valorPago: 0,
          vencimento: parcela.vencimento,
          dataCobranca: parcela.vencimento,
          dataVencimento: parcela.vencimento,
          dataPrevista: parcela.vencimento,
          status: "PENDENTE",
          statusParcela: "PENDENTE",
          criadoEmTexto: new Date().toISOString(),
          criadoEm: agora,
          atualizadoEm: agora
        });
      });

      const atualizacaoCaixa = {
        saldoAtualCentavos: novoSaldoCaixaCentavos,
        saldoAtual: core.reais(novoSaldoCaixaCentavos),
        valorAtual: core.reais(novoSaldoCaixaCentavos),
        caixaAtual: core.reais(novoSaldoCaixaCentavos),
        caixaNegativo: novoSaldoCaixaCentavos < 0,
        ultimaVendaId: vendaId,
        atualizadoEm: agora
      };
      if (Object.prototype.hasOwnProperty.call(caixa, "saldo")) atualizacaoCaixa.saldo = core.reais(novoSaldoCaixaCentavos);
      transaction.update(caixaRef, atualizacaoCaixa);

      transaction.set(db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(vendaId)), {
        lancamentoId: core.lancamentoVendaId(vendaId),
        clientePlataformaId: tenantId,
        caixaId,
        vendedorId,
        vendedorAuthUid: uid,
        equipeId: core.texto(caixa.equipeId),
        tipoLancamento: "VENDA",
        natureza: "DEBITO",
        origem: "VENDA",
        origemId: vendaId,
        operacaoId,
        valorCentavos: valorEmprestadoCentavos,
        valor: core.reais(valorEmprestadoCentavos),
        dataOperacional,
        criadoEm: agora,
        criadoPorId: vendedorId,
        criadoPorNome: vendedorNome,
        criadoPorCargo: core.texto(usuario.cargoChave || usuario.cargo || usuario.tipoUsuario),
        statusLancamento: "CONFIRMADO",
        descricao: `Venda criada para ${clienteNome}`,
        metadados: { clienteId, valorTotalCentavos, quantidadeParcelas },
        versao: 1
      }, { merge: true });

      transaction.update(clienteRef, {
        saldoDevedorCentavos: novoSaldoClienteCentavos,
        saldoDevedor: core.reais(novoSaldoClienteCentavos),
        saldo: core.reais(novoSaldoClienteCentavos),
        possuiVendaAtiva: true,
        vendaAtivaId: vendaId,
        status: "ATIVO",
        statusCliente: "ATIVO",
        ...(converterClienteLead?{statusAtendimento:"CONVERTIDO",convertido:true,vendaId,indicacaoId:leadConfirmado?.id||cliente.indicacaoId||"",dataConversaoTexto:new Date().toISOString(),bloqueioDuplicidadePosConversao:true}:{}),
        ultimaVendaId: vendaId,
        ultimaVendaValorCentavos: valorTotalCentavos,
        ultimaVendaValor: core.reais(valorTotalCentavos),
        ultimoValorEmprestadoCentavos: valorEmprestadoCentavos,
        ultimoValorEmprestado: core.reais(valorEmprestadoCentavos),
        vendaComSaldoAutorizada: false,
        vendaComSaldoAutorizadaParaUid: "",
        vendaComSaldoAutorizadaValorCentavos: 0,
        vendaComSaldoAutorizadaAteMs: 0,
        vendaComSaldoAutorizacaoSolicitacaoId: "",
        vendaComSaldoAutorizacaoCondicoes: {},
        ...(autorizacaoRecuperacaoValida?{autorizacaoVendaRecuperacao:null}:{}),
        atualizadoEm: agora
      });

      if(leadConfirmado){
        transaction.update(leadConfirmado,{status:"CONVERTIDA",statusIndicacao:"CONVERTIDA",statusLead:"CONVERTIDA",vendaId,valorVendaCentavos:valorTotalCentavos,dataConversao:new Date().toISOString(),atualizadoPor:uid,atualizadoPorNome:vendedorNome,atualizadoEm:agora,ultimaAlteracaoTipo:"INDICACAO_CONVERTIDA"});
        if(leadAviso){
          transaction.create(db.collection("notificacoes").doc(),{clientePlataformaId:tenantId,destinatarioAuthUid:leadAviso.criador,
            usuarioAuthUid:leadAviso.criador,usuarioUid:leadAviso.criador,tipo:"LEAD_CONVERTIDA",categoria:"CLIENTES",
            titulo:"Lead convertido",mensagem:"A venda do lead foi confirmada. Consulte a indicação.",
            origemModulo:"CLIENTES",origemEvento:"LEAD_CONVERTIDA",origemTipo:"INDICACAO",origemId:leadAviso.indicacaoId,
            entidadeTipo:"LEAD",entidadeId:clienteIdCanonico,rota:{tela:"indicacoes",aba:"leads",indicacaoId:leadAviso.indicacaoId,entidadeId:clienteIdCanonico,acao:"ABRIR_DRAWER"},
            criadoPorAuthUid:uid,criadoPorNome:vendedorNome,lida:false,naLixeira:false,criadoEm:agora,criadoEmTexto:new Date().toISOString()});
        }
        transaction.create(db.collection("logs").doc(),{tipoAcao:"INDICACAO_CONVERTIDA",clientePlataformaId:tenantId,usuarioAuthUid:uid,usuarioId:vendedorId,usuarioNome:vendedorNome,indicacaoId:leadConfirmado.id,clienteId:clienteIdCanonico,vendaId,criadoEm:agora});
      }
      transaction.create(db.collection("logs").doc(), {
        tipoAcao: "VENDA_CRIADA",
        origem: core.texto(entrada.origem || "vendedor"),
        clientePlataformaId: tenantId,
        vendaId,
        operacaoId,
        clienteId,
        caixaId,
        usuarioId: vendedorId,
        usuarioAuthUid: uid,
        usuarioNome: vendedorNome,
        valorEmprestadoCentavos,
        valorTotalCentavos,
        dataOperacional,
        criadoEm: agora
      });

      return {
        ok: true,
        modo: "CRIACAO",
        vendaId,
        operacaoId,
        saldoCaixaCentavos: novoSaldoCaixaCentavos,
        saldoClienteCentavos: novoSaldoClienteCentavos,
        quantidadeParcelas,
        // Retorne os dados efetivamente gravados pela transação, sem FieldValue.
        // Só CRIACAO retorna este snapshot; retries históricos exigem leitura atual.
        vendaConfirmada: { ...dadosVendaConfirmada, id: vendaId }
      };
    });

    if (resultado?.pendente === true && resultado.modo === "ANALISE_SALDO_ATIVO" && !internal) {
      await notificarAnaliseVenda({
        tenantId,
        vendedorUid: uid,
        vendedorNome,
        equipeId: resultado.equipeId,
        solicitacaoId: resultado.solicitacaoId,
        clienteNome: resultado.clienteNome,
        valorEmprestadoCentavos: resultado.valorEmprestadoCentavos
      }).catch(falha => console.error("[V27.2] Falha ao notificar análise de venda com saldo ativo:", falha));
    }
    return resultado;
  }

  async function registrarPagamento(dadosRecebidos, contexto, internal=null) {
    const entrada = dadosRecebidos?.entrada || dadosRecebidos || {};
    const { uid, usuario, tenantId } = await usuarioAtivo(contexto,internal?.tx,internal?.request.actorUid);
    const caixaId = validarId(entrada.caixaId, "Caixa");
    const vendaId = validarId(entrada.vendaId, "Venda");
    const parcelaId = validarId(entrada.parcelaId, "Parcela");
    const valorNovoCentavos = Number.isInteger(entrada.valorCentavos)
      ? entrada.valorCentavos
      : Math.round(Number(entrada.valor || 0) * 100);
    if (!Number.isSafeInteger(valorNovoCentavos) || valorNovoCentavos <= 0) erro("invalid-argument", "O pagamento deve ser maior que zero.");

    const pagamentoId = core.pagamentoIdDeterministico({ tenantId, caixaId, vendaId, parcelaId });
    const caixaRef = db.collection("caixas").doc(caixaId);
    const vendaRef = db.collection("vendas").doc(vendaId);
    const parcelaRef = db.collection("parcelas").doc(parcelaId);
    const pagamentoRef = db.collection("pagamentos").doc(pagamentoId);

    const run=internal?fn=>fn(internal.tx):fn=>db.runTransaction(fn);
    return run(async transaction => {
      // A autorização faz parte da mesma fotografia que atualiza os saldos.
      // Perfil e documentos conhecidos não dependem uns dos outros para a
      // leitura. Mantemos a revalidação transacional, mas eliminamos uma
      // viagem de rede antes de validar/usar os dados financeiros.
      const [atual, caixaSnap, vendaSnap, parcelaSnap, pagamentoSnap] = await Promise.all([
        usuarioAtivo(contexto, transaction, internal?.request.actorUid),
        transaction.get(caixaRef),
        transaction.get(vendaRef),
        transaction.get(parcelaRef),
        transaction.get(pagamentoRef)
      ]);
      if (atual.tenantId !== tenantId) erro("permission-denied", "Empresa do usuário alterada durante o pagamento.");
      const usuario = atual.usuario;
      const vendedorId = idUsuario(uid, usuario);
      const vendedorNome = nomeUsuario(usuario);
      if (!caixaSnap.exists) erro("not-found", "Caixa não encontrado.");
      if (!vendaSnap.exists) erro("not-found", "Venda não encontrada.");
      if (!parcelaSnap.exists) erro("not-found", "Parcela não encontrada.");
      const caixa = caixaSnap.data() || {};
      const venda = vendaSnap.data() || {};
      const parcela = parcelaSnap.data() || {};
      const pagamentoAnterior = pagamentoSnap.exists ? pagamentoSnap.data() || {} : null;
      const dataOperacional = core.texto(caixa.dataOperacional ||
        caixa.dataCaixa || core.hojeSP()).slice(0, 10);
      validarCaixa(caixa, tenantId, uid, usuario);
      validarTenant(venda, tenantId, "Venda");
      validarTenant(parcela, tenantId, "Parcela");
      if (["CANCELADA", "CANCELADO", "ESTORNADA", "ESTORNADO"].includes(
        core.normalizarStatus(venda.statusVenda || venda.status)) ||
          venda.excluido === true || venda.ativo === false)
        erro("failed-precondition", "Venda cancelada ou inativa não pode receber pagamento.");
      if (["CANCELADA", "CANCELADO", "ESTORNADA", "ESTORNADO"].includes(
        core.normalizarStatus(parcela.statusParcela || parcela.status)) ||
          parcela.excluido === true || parcela.ativo === false)
        erro("failed-precondition", "Parcela cancelada ou inativa não pode receber pagamento.");
      if (core.texto(parcela.vendaId) !== vendaId) erro("failed-precondition", "Parcela não pertence à venda.");

      // A venda persistida, e não o payload da tela, determina o devedor.
      const clienteDaVenda = validarId(venda.clienteOperacionalId || venda.clienteId, "Cliente da venda");
      const clienteLocalizado = await localizarClienteNaTransacao(transaction, clienteDaVenda, {}, tenantId);
      const clienteId = validarId(clienteLocalizado.idCanonico, "Cliente");
      const clienteRef = clienteLocalizado.ref;
      const clienteSnap = clienteLocalizado.snap;
      if (!clienteSnap.exists) erro("not-found", "Cliente não encontrado.");
      const cliente = clienteSnap.data() || {};
      validarTenant(cliente, tenantId, "Cliente");
      if (!pertenceAoUsuario(cliente, uid, usuario)) erro("permission-denied", "Cliente não pertence ao vendedor autenticado.");

      const idsCliente = new Set([clienteId, clienteDaVenda, cliente.clienteLegadoId, cliente.clienteOperacionalId].map(core.texto).filter(Boolean));
      const vinculosCliente = [venda.clienteOperacionalId, venda.clienteId, parcela.clienteOperacionalId, parcela.clienteId, entrada.clienteOperacionalId, entrada.clienteId, entrada.clienteLegadoId, pagamentoAnterior?.clienteId, pagamentoAnterior?.clienteOperacionalId].map(core.texto).filter(Boolean);
      if (!(parcela.clienteOperacionalId || parcela.clienteId) || vinculosCliente.some(id => !idsCliente.has(id))) {
        erro("failed-precondition", "Venda, parcela e pagamento devem pertencer ao mesmo cliente.");
      }

      if (!pertenceAoUsuario(venda, uid, usuario) || !pertenceAoUsuario(parcela, uid, usuario)) {
        if (!vendaTransferida(cliente, clienteId, venda, uid, tenantId) ||
            !parcelaTransferida(clienteId, venda, vendaId, parcela))
          erro("permission-denied", "Venda ou parcela não pertence à carteira atual.");
      }
      if (cliente.recuperacaoCreditoId || venda.recuperacaoCreditoId)
        erro("failed-precondition", "Venda encaminhada para Recuperação de Crédito.");

      if (pagamentoAnterior) {
        validarRegistroDoVendedor(pagamentoAnterior, tenantId, uid, usuario, "Pagamento");
        if (
          core.texto(pagamentoAnterior.caixaId) !== caixaId ||
          core.texto(pagamentoAnterior.vendaId) !== vendaId ||
          core.texto(pagamentoAnterior.parcelaId) !== parcelaId
        ) erro("already-exists", "Conflito no identificador do pagamento.");
      }

      if (pagamentoAnterior && ["CANCELADO", "CANCELADA", "ESTORNADO", "ESTORNADA"].includes(
        core.normalizarStatus(pagamentoAnterior.status)))
        erro("failed-precondition", "Pagamento cancelado ou estornado exige regularização autorizada.");
      const lancamentoPagamento=await resolverLancamentoPagamento({transaction,db,pagamentoId,anterior:pagamentoAnterior,tenantId,caixaId,uid,fail:erro});
      const valorAnteriorCentavos = pagamentoAnterior
        ? core.centavosDe(pagamentoAnterior, "valorCentavos", ["valorPago", "valorRecebido", "valor"])
        : 0;
      let calculo;
      try {
        calculo = core.calcularPagamento({
          valorNovoCentavos,
          valorAnteriorCentavos,
          saldoCaixaCentavos: core.centavosDe(caixa, "saldoAtualCentavos", ["saldoAtual", "valorAtual", "caixaAtual", "saldo"]),
          valorParcelaCentavos: core.centavosDe(parcela, "valorCentavos", ["valor", "valorPrevisto", "valorParcela"]),
          valorPagoParcelaCentavos: core.centavosDe(parcela, "valorPagoCentavos", ["valorPago"]),
          saldoVendaCentavos: core.centavosDe(venda, "saldoDevedorCentavos", ["saldoDevedor", "saldoAtual"]),
          totalPagoVendaCentavos: core.centavosDe(venda, "totalPagoCentavos", ["totalPago"]),
          saldoClienteCentavos: core.centavosDe(cliente, "saldoDevedorCentavos", ["saldoDevedor", "saldo"])
        });
      } catch (falha) {
        erro("failed-precondition", falha.message);
      }

      if (pagamentoAnterior && calculo.deltaCentavos === 0) {
        if(internal)erro("failed-precondition","A quitação original já foi registrada.");
        // Um retry idempotente precisa devolver a fotografia financeira completa:
        // sem ela, o front-end recebe ok:true mas perde os valores da baixa.
        return {
          ok: true,
          modo: "IDEMPOTENTE",
          pagamentoId,
          clienteId,
          valorAnteriorCentavos,
          valorNovoCentavos,
          deltaCentavos: 0,
          saldoCaixaCentavos: calculo.novoSaldoCaixaCentavos,
          saldoVendaCentavos: calculo.novoSaldoVendaCentavos,
          saldoClienteCentavos: calculo.novoSaldoClienteCentavos,
          totalPagoVendaCentavos: calculo.novoTotalPagoVendaCentavos,
          valorPagoParcelaCentavos: calculo.novoValorPagoParcelaCentavos,
          statusParcela: core.statusParcela(
            calculo.novoValorPagoParcelaCentavos,
            core.centavosDe(parcela, "valorCentavos", ["valor", "valorPrevisto", "valorParcela"]),
            parcela.dataVencimento || parcela.dataPrevista || parcela.vencimento
          )
        };
      }
      if(calculo.novoSaldoVendaCentavos===0 && calculo.deltaCentavos>0){
        const proposta={rota:"QUITACAO_VENDEDOR",caixaId,vendaId,parcelaId,clienteId,
          valorCentavos:valorNovoCentavos,valorAnteriorCentavos,saldoVendaEsperadoCentavos:core.centavosDe(venda,"saldoDevedorCentavos",["saldoDevedor","saldoAtual"]),
          diaOperacional:dataOperacional,origem:core.texto(entrada.origem||"vendedor")};
        const gate=await approvalWorkflow.guard(transaction,{tenantId,actorUid:uid,responsavelUid:uid,
          equipeId:core.texto(caixa.equipeId||usuario.equipeId),caixaId,operacaoId:pagamentoId,tipo:"QUITACAO",valorCentavos:calculo.deltaCentavos,payload:proposta},internal);
        if(gate.pendente)return gate;
      }else if(internal)erro("failed-precondition","O pagamento não corresponde mais à quitação aprovada.");


      const valorParcelaCentavos = core.centavosDe(parcela, "valorCentavos", ["valor", "valorPrevisto", "valorParcela"]);
      const statusParcela = core.statusParcela(
        calculo.novoValorPagoParcelaCentavos,
        valorParcelaCentavos,
        parcela.dataVencimento || parcela.dataPrevista || parcela.vencimento
      );
      const modo = pagamentoAnterior ? "CORRECAO" : "CRIACAO";
      const agora = ts();

      transaction.set(pagamentoRef, {
        operacaoId: pagamentoId,
        idempotencyKey: pagamentoId,
        clientePlataformaId: tenantId,
        caixaId,
        vendaId,
        parcelaId,
        clienteId,
        clienteNome: core.texto(entrada.clienteNome || venda.clienteNome || cliente.nome || cliente.nomeCompleto),
        vendedorId,
        vendedorAuthUid: uid,
        vendedorUid: uid,
        uid,
        vendedorNome,
        valorCentavos: valorNovoCentavos,
        valor: core.reais(valorNovoCentavos),
        valorPago: core.reais(valorNovoCentavos),
        valorRecebido: core.reais(valorNovoCentavos),
        valorAnteriorCentavos,
        deltaCentavos: calculo.deltaCentavos,
        observacao: core.texto(entrada.observacao),
        status: "CONFIRMADO",
        syncStatus: "SINCRONIZADO",
        data: dataOperacional,
        dataOperacional,
        criadoEm: pagamentoAnterior?.criadoEm || agora,
        atualizadoEm: agora,
        corrigido: modo === "CORRECAO",
        corrigidoEm: modo === "CORRECAO" ? agora : null
      }, { merge: true });

      transaction.set(lancamentoPagamento.ref, {
        lancamentoId: lancamentoPagamento.id,
        clientePlataformaId: tenantId,
        caixaId,
        vendedorId,
        vendedorAuthUid: uid,
        equipeId: core.texto(caixa.equipeId),
        tipoLancamento: "PAGAMENTO",
        natureza: "CREDITO",
        origem: "PAGAMENTO",
        origemId: pagamentoId,
        operacaoId: pagamentoId,
        valorCentavos: valorNovoCentavos,
        valor: core.reais(valorNovoCentavos),
        dataOperacional,
        criadoEm: pagamentoAnterior?.criadoEm || agora,
        atualizadoEm: agora,
        criadoPorId: vendedorId,
        criadoPorNome: vendedorNome,
        criadoPorCargo: core.texto(usuario.cargoChave || usuario.cargo || usuario.tipoUsuario),
        statusLancamento: "CONFIRMADO",
        descricao: "Pagamento confirmado",
        metadados: { vendaId, parcelaId, modo },
        versao: 1
      }, { merge: true });

      const atualizacaoCaixa = {
        saldoAtualCentavos: calculo.novoSaldoCaixaCentavos,
        caixaNegativo: calculo.novoSaldoCaixaCentavos < 0,
        saldoAtual: core.reais(calculo.novoSaldoCaixaCentavos),
        valorAtual: core.reais(calculo.novoSaldoCaixaCentavos),
        ultimoPagamentoId: pagamentoId,
        atualizadoEm: agora
      };
      if (Object.prototype.hasOwnProperty.call(caixa, "caixaAtual")) atualizacaoCaixa.caixaAtual = core.reais(calculo.novoSaldoCaixaCentavos);
      if (Object.prototype.hasOwnProperty.call(caixa, "saldo")) atualizacaoCaixa.saldo = core.reais(calculo.novoSaldoCaixaCentavos);
      transaction.update(caixaRef, atualizacaoCaixa);

      transaction.update(parcelaRef, {
        valorCentavos: valorParcelaCentavos,
        valorPagoCentavos: calculo.novoValorPagoParcelaCentavos,
        valorPago: core.reais(calculo.novoValorPagoParcelaCentavos),
        saldoParcelaCentavos: Math.max(0, valorParcelaCentavos - calculo.novoValorPagoParcelaCentavos),
        saldoParcela: core.reais(Math.max(0, valorParcelaCentavos - calculo.novoValorPagoParcelaCentavos)),
        status: statusParcela,
        statusParcela,
        dataPagamento: statusParcela === "PAGA" ? dataOperacional : null,
        ultimoPagamentoId: pagamentoId,
        atualizadoEm: agora
      });

      const atualizacaoVenda = {
        saldoDevedorCentavos: calculo.novoSaldoVendaCentavos,
        saldoDevedor: core.reais(calculo.novoSaldoVendaCentavos),
        saldoAtual: core.reais(calculo.novoSaldoVendaCentavos),
        totalPagoCentavos: calculo.novoTotalPagoVendaCentavos,
        totalPago: core.reais(calculo.novoTotalPagoVendaCentavos),
        status: core.statusAtivoAnterior(venda.status, calculo.novoSaldoVendaCentavos, "ATIVA"),
        statusVenda: core.statusAtivoAnterior(venda.statusVenda || venda.status, calculo.novoSaldoVendaCentavos, "ATIVA"),
        atualizadoEm: agora
      };
      const parcelaEraPaga = core.normalizarStatus(parcela.statusParcela || parcela.status) === "PAGA";
      const parcelaAgoraPaga = statusParcela === "PAGA";
      if (Number.isFinite(Number(venda.parcelasPagas)) && parcelaEraPaga !== parcelaAgoraPaga) {
        atualizacaoVenda.parcelasPagas = Math.max(0, Number(venda.parcelasPagas || 0) + (parcelaAgoraPaga ? 1 : -1));
      }
      if (Number.isFinite(Number(venda.parcelasPendentes)) && parcelaEraPaga !== parcelaAgoraPaga) {
        atualizacaoVenda.parcelasPendentes = Math.max(0, Number(venda.parcelasPendentes || 0) + (parcelaAgoraPaga ? -1 : 1));
      }
      transaction.update(vendaRef, atualizacaoVenda);

      transaction.update(clienteRef, {
        saldoDevedorCentavos: calculo.novoSaldoClienteCentavos,
        saldoDevedor: core.reais(calculo.novoSaldoClienteCentavos),
        saldo: core.reais(calculo.novoSaldoClienteCentavos),
        saldoAtual: core.reais(calculo.novoSaldoClienteCentavos),
        valorEmAberto: core.reais(calculo.novoSaldoClienteCentavos),
        status: calculo.novoSaldoClienteCentavos > 0 ? "ATIVO" : "INATIVO",
        statusCliente: calculo.novoSaldoClienteCentavos > 0 ? "ATIVO" : "INATIVO",
        possuiVendaAtiva: calculo.novoSaldoClienteCentavos > 0,
        vendaAtivaId: calculo.novoSaldoClienteCentavos > 0 ? core.texto(cliente.vendaAtivaId || vendaId) : "",
        atualizadoEm: agora
      });

      transaction.create(db.collection("logs").doc(), {
        tipoAcao: modo === "CORRECAO" ? "CORRIGIR_PAGAMENTO" : "REGISTRAR_PAGAMENTO",
        origem: core.texto(entrada.origem || "vendedor"),
        clientePlataformaId: tenantId,
        caixaId,
        vendaId,
        parcelaId,
        pagamentoId,
        clienteId,
        usuarioId: vendedorId,
        usuarioAuthUid: uid,
        usuarioNome: vendedorNome,
        valorAnteriorCentavos,
        valorNovoCentavos,
        deltaCentavos: calculo.deltaCentavos,
        dataOperacional,
        criadoEm: agora
      });

      return {
        ok: true,
        modo,
        pagamentoId,
        valorAnteriorCentavos,
        valorNovoCentavos,
        deltaCentavos: calculo.deltaCentavos,
        saldoCaixaCentavos: calculo.novoSaldoCaixaCentavos,
        saldoVendaCentavos: calculo.novoSaldoVendaCentavos,
        saldoClienteCentavos: calculo.novoSaldoClienteCentavos,
        totalPagoVendaCentavos: calculo.novoTotalPagoVendaCentavos,
        valorPagoParcelaCentavos: calculo.novoValorPagoParcelaCentavos,
        statusParcela
      };
    });
  }

  async function registrarNaoPagamento(dados, contexto) {
    const { uid, usuario, tenantId } = await usuarioAtivo(contexto);
    const entrada = dados?.entrada || dados || {};
    const caixaId = validarId(entrada.caixaId, "Caixa");
    const vendaId = validarId(entrada.vendaId, "Venda");
    const clienteIdInformado = core.texto(entrada.clienteId);
    const dataOperacional = core.texto(entrada.dataOperacional || core.hojeSP()).slice(0, 10);
    const motivo = core.texto(entrada.motivo || "Cliente não realizou o pagamento");
    if (!motivo) erro("invalid-argument", "Motivo obrigatório para registrar não pagamento.");
    const baseHistorico = [tenantId, caixaId, vendaId, dataOperacional].join("_");
    const historicoId = validarId(entrada.operacaoId || ("nao_pagamento_" + core.texto(baseHistorico).replace(/[^a-zA-Z0-9_-]+/g, "_")), "Histórico");
    const caixaRef = db.collection("caixas").doc(caixaId);
    const vendaRef = db.collection("vendas").doc(vendaId);
    const historicoRef = db.collection("historicoCobrancas").doc(historicoId);

    return db.runTransaction(async transaction => {
      const [caixaSnap, vendaSnap, historicoSnap] = await Promise.all([
        transaction.get(caixaRef),
        transaction.get(vendaRef),
        transaction.get(historicoRef)
      ]);
      if (!caixaSnap.exists) erro("not-found", "Caixa não encontrado.");
      if (!vendaSnap.exists) erro("not-found", "Venda não encontrada.");
      const caixa = caixaSnap.data() || {};
      const venda = vendaSnap.data() || {};
      validarCaixa(caixa, tenantId, uid, usuario);
      validarTenant(venda, tenantId, "Venda");
      if (["CANCELADA", "CANCELADO", "ESTORNADA", "ESTORNADO"].includes(
        core.normalizarStatus(venda.statusVenda || venda.status)) ||
          venda.excluido === true || venda.ativo === false)
        erro("failed-precondition", "Não é permitido cobrar venda cancelada ou inativa.");
      const clienteDaVenda = validarId(venda.clienteOperacionalId || venda.clienteId, "Cliente da venda");
      const localizado = await localizarClienteNaTransacao(transaction, clienteDaVenda, {}, tenantId);
      if (!localizado.snap.exists) erro("not-found", "Cliente da venda não encontrado.");
      const cliente = localizado.snap.data() || {};
      validarTenant(cliente, tenantId, "Cliente");
      const clienteId = localizado.idCanonico;
      if (!pertenceAoUsuario(cliente, uid, usuario) ||
          (!pertenceAoUsuario(venda, uid, usuario) && !vendaTransferida(cliente, clienteId, venda, uid, tenantId)))
        erro("permission-denied", "Venda não pertence à carteira atual.");
      if (cliente.recuperacaoCreditoId || venda.recuperacaoCreditoId)
        erro("failed-precondition", "Venda encaminhada para Recuperação de Crédito.");

      const ids = new Set([clienteId, clienteDaVenda, cliente.clienteLegadoId, cliente.clienteOperacionalId].map(core.texto).filter(Boolean));
      if ([venda.clienteId, venda.clienteOperacionalId, clienteIdInformado, entrada.clienteOperacionalId].map(core.texto).filter(Boolean).some(id => !ids.has(id)))
        erro("failed-precondition", "Cliente informado não corresponde à venda.");
      if (historicoSnap.exists) {
        const anterior = historicoSnap.data() || {};
        validarTenant(anterior, tenantId, "Histórico");
        if (anterior.vendaId !== vendaId || anterior.caixaId !== caixaId || !ids.has(core.texto(anterior.clienteId)))
          erro("already-exists", "Conflito no identificador do histórico.");
        return { ok: true, modo: "IDEMPOTENTE", historicoId };
      }

      const vendedorId = idUsuario(uid, usuario);
      const vendedorNome = nomeUsuario(usuario);
      transaction.set(historicoRef, {
        id: historicoId,
        operacaoId: historicoId,
        idempotencyKey: historicoId,
        tipo: "NAO_PAGAMENTO",
        status: "REGISTRADO",
        vendaId,
        clienteId,
        clienteNome: entrada.clienteNome || venda.clienteNome || "",
        clientePlataformaId: tenantId,
        tenantId,
        caixaId,
        vendedorId,
        vendedorAuthUid: uid,
        vendedorUid: uid,
        vendedorNome,
        uid,
        motivo,
        observacao: core.texto(entrada.observacao),
        data: dataOperacional,
        dataOperacional,
        criadoEmTexto: new Date().toISOString(),
        criadoEm: ts(),
        atualizadoEm: ts()
      }, { merge: false });
      transaction.set(db.collection("logs").doc(), {
        tipoAcao: "COBRANCA_NAO_PAGAMENTO",
        origem: entrada.origem || "vendedor",
        clientePlataformaId: tenantId,
        caixaId,
        vendaId,
        clienteId,
        historicoId,
        usuarioId: vendedorId,
        usuarioAuthUid: uid,
        usuarioNome: vendedorNome,
        motivo,
        dataOperacional,
        criadoEm: ts()
      });
      return { ok: true, modo: "CRIACAO", historicoId };
    });
  }

  return { registrarVenda, registrarPagamento, registrarNaoPagamento };
}

module.exports = { criarOperacoesFinanceiras };
