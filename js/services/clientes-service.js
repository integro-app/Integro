(function () {
  "use strict";

  const COLECAO_CLIENTES = "clientes_operacionais";
  const COLECAO_LEGADA = "clientes";
  const COLECAO_INTERACOES = "interacoes_clientes";
  const COLECAO_DIRECIONAMENTOS = "direcionamentos_clientes";
  const COLECAO_CICLOS = "ciclos_atendimento_clientes";
  const STATUS_ATENDIMENTO = [
    "AGUARDANDO_ATENDIMENTO", "RECEBIDO", "EM_ATENDIMENTO", "TENTATIVA_CONTATO",
    "SEM_RETORNO", "RETORNO_AGENDADO", "PROPOSTA_APRESENTADA", "CONVERTIDO",
    "NAO_CONVERTIDO", "RECUSADO", "EM_RETRABALHO"
  ];

  function texto(valor) {
    return String(valor == null ? "" : valor).trim();
  }

  function normalizarBusca(valor) {
    return texto(valor).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function somenteNumeros(valor) {
    return texto(valor).replace(/\D/g, "");
  }

  function normalizarDocumento(valor) {
    return somenteNumeros(valor);
  }

  function normalizarTelefone(valor) {
    let digitos = somenteNumeros(valor);
    if (digitos.startsWith("00")) digitos = digitos.slice(2);
    if (digitos.startsWith("55") && digitos.length > 11) digitos = digitos.slice(2);
    return digitos;
  }

  function idUsuario(usuario = {}) {
    return texto(usuario.authUid || usuario.uid || usuario.id || usuario.usuarioId);
  }

  function nomeUsuario(usuario = {}) {
    return texto(usuario.nome || usuario.nomeCompleto || usuario.email || usuario.cargoNome || "Usuário");
  }

  function tenantUsuario(usuario = {}) {
    return texto(usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
  }

  function cargoUsuario(usuario = {}) {
    const acesso = window.IntegroOperacional?.normalizarAcessoUsuario?.(usuario) || {};
    return normalizarBusca(acesso.cargoChave || usuario.cargoChave || usuario.cargoNome || usuario.cargo || usuario.tipoUsuario)
      .replace(/\s+/g, "_");
  }

  function equipesUsuario(usuario = {}) {
    return [...new Set([
      usuario.equipeId,
      ...(Array.isArray(usuario.equipesIds) ? usuario.equipesIds : []),
      ...(Array.isArray(usuario.equipeIds) ? usuario.equipeIds : [])
    ].filter(Boolean).map(String))];
  }

  function vendedoresUsuario(usuario = {}) {
    return [...new Set([
      ...(Array.isArray(usuario.vendedoresIds) ? usuario.vendedoresIds : []),
      ...(Array.isArray(usuario.vendedorIds) ? usuario.vendedorIds : []),
      ...(Array.isArray(usuario.vendedoresPermitidosIds) ? usuario.vendedoresPermitidosIds : []),
      ...(Array.isArray(usuario.usuariosIds) ? usuario.usuariosIds : [])
    ].filter(Boolean).map(String))];
  }

  function idsHierarquiaUsuario(usuario = {}) {
    return [...new Set([
      tenantUsuario(usuario),
      usuario.masterLocalId, usuario.gerenteId, usuario.supervisorId, usuario.captadorId,
      usuario.equipeId, idUsuario(usuario), usuario.authUid, usuario.uid
    ].filter(Boolean).map(String))];
  }

  function montarVinculosHierarquia({ tenant, usuario = {}, vendedor = {}, equipe = {}, atual = {} } = {}) {
    const vendedorAuthUid = texto(vendedor.authUid || vendedor.uid || vendedor.id || atual.vendedorAuthUid || atual.vendedorId);
    const vendedorId = texto(vendedor.id || vendedor.usuarioId || vendedorAuthUid || atual.vendedorId);
    const equipeId = texto(equipe.id || vendedor.equipeId || atual.equipeId);
    const supervisorId = texto(equipe.supervisorAuthUid || equipe.supervisorId || vendedor.supervisorId || atual.supervisorId);
    const gerenteId = texto(equipe.gerenteAuthUid || equipe.gerenteId || vendedor.gerenteId || atual.gerenteId);
    const masterLocalId = texto(vendedor.masterLocalId || equipe.masterLocalId || usuario.masterLocalId || atual.masterLocalId || tenant);
    const captadorId = texto(atual.captadorId || atual.indicadoPorId || atual.criadoPorCaptadorId);
    const hierarquiaIds = [...new Set([tenant, masterLocalId, gerenteId, supervisorId, captadorId, equipeId, vendedorId, vendedorAuthUid].filter(Boolean).map(String))];
    return {
      empresaId: tenant, masterLocalId, gerenteId, supervisorId, captadorId, equipeId,
      vendedorId, vendedorAuthUid, hierarquiaIds
    };
  }

  function usuarioAtivo(usuario = {}) {
    const status = texto(usuario.status || "ATIVO").toUpperCase();
    return usuario.ativo !== false && !["INATIVO", "BLOQUEADO", "SUSPENSO"].includes(status);
  }

  function usuarioPodeAdministrarClientes(usuario = {}) {
    return ["master_local", "master_global", "usuario_integro"].includes(cargoUsuario(usuario));
  }

  function clienteNoEscopo(usuario = {}, cliente = {}, acao = "ler") {
    const tenant = tenantUsuario(usuario);
    const tenantCliente = texto(cliente.clientePlataformaId || cliente.tenantId || cliente.empresaId);
    if (!tenant || !tenantCliente || tenant !== tenantCliente) return false;
    if (!usuarioAtivo(usuario)) return false;
    if (usuarioPodeAdministrarClientes(usuario)) return true;

    const cargo = cargoUsuario(usuario);
    const uid = idUsuario(usuario);
    const responsavel = texto(cliente.vendedorAuthUid || cliente.vendedorUid || cliente.vendedorId || cliente.responsavelId || cliente.usuarioId);
    const equipe = texto(cliente.equipeId || cliente.equipeDestinoId || cliente.unidadeId);

    if (cargo === "vendedor") {
      // Identificadores antigos só contam quando pertencem ao usuário autenticado.
      // O perfil canônico recebe usuarioId legado após validação administrativa do vínculo.
      const identidades = [uid, usuario.id, usuario.usuarioId, usuario.vendedorId, usuario.uid, usuario.authUid]
        .filter(Boolean).map(String);
      const vinculos = [cliente.vendedorAuthUid, cliente.vendedorUid, cliente.vendedorId,
        cliente.responsavelId, cliente.usuarioId].filter(Boolean).map(String);
      // A hierarquia é informativa. Em transferências, hierarquiaIds pode
      // guardar o vendedor anterior: nunca prevalece sobre o responsável atual.
      const canonico = texto(cliente.vendedorAuthUid || cliente.vendedorUid || cliente.responsavelAuthUid);
      if (canonico) return identidades.includes(canonico);
      if (vinculos.length) return vinculos.some(id => identidades.includes(id));
      return identidades.some(id => Array.isArray(cliente.hierarquiaIds) && cliente.hierarquiaIds.includes(id));
    }
    if (["gerente", "socio", "proprietario"].includes(cargo)) {
      const equipes = equipesUsuario(usuario);
      const vendedores = vendedoresUsuario(usuario);
      const ids = idsHierarquiaUsuario(usuario);
      return Boolean(
        cliente.gerenteId === uid ||
        (equipe && equipes.includes(equipe)) ||
        (responsavel && vendedores.includes(responsavel)) ||
        ids.some(id => Array.isArray(cliente.hierarquiaIds) && cliente.hierarquiaIds.includes(id))
      );
    }
    if (cargo === "supervisor") {
      const equipes = equipesUsuario(usuario);
      const vendedores = vendedoresUsuario(usuario);
      return Boolean(cliente.supervisorId === uid || (equipe && equipes.includes(equipe)) || (responsavel && vendedores.includes(responsavel)));
    }
    if (["financeiro", "auditor", "captador"].includes(cargo)) return acao === "ler";
    return false;
  }

  function telefonesNormalizados(dados = {}) {
    const valores = [
      dados.telefonePrincipal, dados.telefone, dados.telefoneSecundario, dados.telefoneAdicional,
      ...(Array.isArray(dados.telefones) ? dados.telefones.map(item => typeof item === "string" ? item : item.numero || item.telefone || item.numeroE164) : []),
      ...(Array.isArray(dados.telefonesNormalizados) ? dados.telefonesNormalizados : [])
    ];
    return [...new Set(valores.map(normalizarTelefone).filter(Boolean))].slice(0, 5);
  }

  function montarDadosNormalizados(dados = {}) {
    const nome = texto(dados.nome || dados.nomeCompleto || dados.razaoSocial);
    const documento = texto(dados.documento || dados.cpf || dados.cnpj);
    const telefones = telefonesNormalizados(dados);
    const origem = texto(dados.origem || dados.origemCliente || "CADASTRO_DIRETO").toUpperCase();
    if (!nome) throw new Error("Nome do cliente e obrigatorio.");
    if (!documento) throw new Error("CPF ou CNPJ e obrigatorio.");
    if (!telefones[0]) throw new Error("Telefone principal e obrigatorio.");
    if (origem === "OUTRO" && !texto(dados.origemDescricao)) throw new Error("Descreva a origem do cliente.");

    return {
      ...dados,
      ...(Object.prototype.hasOwnProperty.call(dados,"sexoDeclarado") ? {sexoDeclarado: normalizarDocumento(documento).length===11 && ["FEMININO","MASCULINO","OUTRO"].includes(dados.sexoDeclarado) ? dados.sexoDeclarado : "NAO_INFORMADO"} : {}),
      nome,
      nomeCompleto: nome,
      nomeBusca: normalizarBusca(nome),
      documento,
      documentoNormalizado: normalizarDocumento(documento),
      telefoneNormalizado: telefones[0],
      telefonesNormalizados: telefones,
      origem,
      statusAtendimento: texto(dados.statusAtendimento || "AGUARDANDO_ATENDIMENTO").toUpperCase(),
      ultimaMovimentacaoTexto: dados.ultimaMovimentacaoTexto || dataHoraSP()
    };
  }

  function dataHoraSP(agora = new Date()) {
    if (window.IntegroOperacional?.dataHoraSP) return window.IntegroOperacional.dataHoraSP(agora);
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    }).formatToParts(agora).reduce((acc, item) => ({ ...acc, [item.type]: item.value }), {});
    return `${partes.year}-${partes.month}-${partes.day}T${partes.hour}:${partes.minute}:${partes.second}-03:00`;
  }

  function getDb() {
    if (!window.firebase?.firestore) throw new Error("Firestore indisponivel.");
    return window.db || firebase.firestore();
  }

  function serverTimestamp() {
    return firebase.firestore.FieldValue.serverTimestamp();
  }

  function documentoDeSnapshot(doc) {
    return { ...doc.data(), id: doc.id };
  }

  async function executarConsultasUnicas(consultas) {
    const encontrados = new Map();
    for (const consulta of consultas) {
      const snap = await consulta;
      snap.docs.forEach(doc => encontrados.set(doc.id, documentoDeSnapshot(doc)));
    }
    return [...encontrados.values()];
  }

  function aguardarConsultaCadastro(promise, prazoMs = 12000) {
    let timer;
    const limite = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const erro = new Error("Não foi possível consultar os cadastros no servidor. Nenhum cliente foi enviado; confira a conexão e tente novamente.");
        erro.code = "CLIENTE_CONSULTA_INDISPONIVEL";
        reject(erro);
      }, prazoMs);
    });
    return Promise.race([promise, limite]).finally(() => clearTimeout(timer));
  }

  async function buscarDuplicidades(db, tenant, dados, ignorarId = "", consultaServidor = false) {
    const normalizados = montarDadosNormalizados(dados);
    const base = () => db.collection(COLECAO_CLIENTES).where("clientePlataformaId", "==", tenant);
    const consultas = [];
    const consultar = query => consultaServidor ? query.get({ source: "server" }) : query.get();
    if (normalizados.documentoNormalizado) {
      consultas.push(consultar(base().where("documentoNormalizado", "==", normalizados.documentoNormalizado).limit(5)));
    }
    normalizados.telefonesNormalizados.forEach(numero => {
      consultas.push(consultar(base().where("telefonesNormalizados", "array-contains", numero).limit(5)));
    });
    const resultados = consultaServidor
      ? await aguardarConsultaCadastro(Promise.all(consultas).then(executarConsultasUnicas))
      : await executarConsultasUnicas(consultas);
    return resultados.filter(item => item.id !== ignorarId && item.excluido !== true);
  }

  function politicaDuplicidadeCadastro() {
    const config = window.configuracoesEmpresa || window.configEmpresa || {};
    const politica = texto(config?.clientes?.duplicidade?.cadastro || "BLOQUEAR").toUpperCase();
    return ["BLOQUEAR", "PERMITIR", "EXIGIR_AUTORIZACAO"].includes(politica) ? politica : "BLOQUEAR";
  }

  function idSeguroDuplicidade(valor) {
    return texto(valor).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 420);
  }

  function chaveDuplicidade(dados = {}) {
    const documento = normalizarDocumento(dados.documento || dados.cpf || dados.cnpj);
    const telefones = telefonesNormalizados(dados).sort();
    return idSeguroDuplicidade(`doc_${documento || "sem"}_tel_${telefones.join("_") || "sem"}`);
  }

  async function autorizacaoDuplicidadeAtiva(db, usuario, chave) {
    const uid = idUsuario(usuario);
    if (!uid || !chave) return false;
    try {
      const ref = db.collection("clientes_duplicidade_autorizacoes").doc(`dup_${idSeguroDuplicidade(uid)}_${chave}`);
      const snap = await ref.get();
      if (!snap.exists) return false;
      const dados = snap.data() || {};
      return texto(dados.usuarioAuthUid) === uid && texto(dados.chaveDuplicidade) === chave && texto(dados.status).toUpperCase() === "ATIVA" && Number(dados.expiraEmMs || 0) > Date.now();
    } catch (_) { return false; }
  }

  async function solicitarAutorizacaoDuplicidade(db, usuario, dados, duplicidades) {
    const chave = chaveDuplicidade(dados);
    if (await autorizacaoDuplicidadeAtiva(db, usuario, chave)) return { autorizado: true, chave };
    const functions = window.firebase?.app?.().functions?.("southamerica-east1");
    const callable = functions?.httpsCallable?.("solicitarCadastroDuplicadoV27");
    if (!callable) throw new Error("Fluxo de autorização de duplicidade indisponível.");
    const resultado = await callable({
      chaveDuplicidade: chave,
      documentoNormalizado: normalizarDocumento(dados.documento || dados.cpf || dados.cnpj),
      telefonesNormalizados: telefonesNormalizados(dados),
      clientesIds: duplicidades.map(item => item.id).filter(Boolean)
    });
    return { ...(resultado?.data || {}), chave };
  }

  async function validarDuplicidades(duplicidades, dados, permitirTelefoneDuplicado = false, usuario = {}) {
    if (!duplicidades.length) return { duplicidades: [], politica: politicaDuplicidadeCadastro() };
    const politica = politicaDuplicidadeCadastro();
    if (politica === "PERMITIR") return { duplicidades, politica };

    const documento = normalizarDocumento(dados.documento || dados.cpf || dados.cnpj);
    const documentoExato = duplicidades.find(item => normalizarDocumento(item.documento || item.cpf || item.cnpj) === documento);
    const conflitoTelefone = duplicidades.length && !permitirTelefoneDuplicado;

    if (politica === "EXIGIR_AUTORIZACAO" && (documentoExato || conflitoTelefone)) {
      const db = getDb();
      const autorizacao = await solicitarAutorizacaoDuplicidade(db, usuario, dados, duplicidades);
      if (autorizacao.autorizado === true) return { duplicidades, politica, autorizado: true };
      const nomes = duplicidades.slice(0, 3).map(item => item.nome || item.nomeCompleto || "Cliente existente").join(", ");
      const erroAutorizacao = new Error(`Cadastro semelhante já existe (${nomes}). A solicitação de autorização foi enviada ao Supervisor/Gerente.`);
      erroAutorizacao.code = "CLIENTE_DUPLICIDADE_AUTORIZACAO";
      erroAutorizacao.solicitacaoId = autorizacao.solicitacaoId || "";
      erroAutorizacao.clientes = duplicidades.map(item => ({ id: item.id, nome: item.nome || item.nomeCompleto }));
      throw erroAutorizacao;
    }

    if (documentoExato) {
      const erroDocumento = new Error(`CPF ou CNPJ já cadastrado para ${documentoExato.nome || documentoExato.nomeCompleto || "outro cliente"}.`);
      erroDocumento.code = "CLIENTE_DOCUMENTO_DUPLICADO";
      erroDocumento.clientes = [{ id: documentoExato.id, nome: documentoExato.nome || documentoExato.nomeCompleto }];
      throw erroDocumento;
    }
    if (conflitoTelefone) {
      const erroTelefone = new Error(`Telefone já vinculado a outro cliente: ${duplicidades.slice(0, 3).map(item => item.nome || item.nomeCompleto || "Cliente").join(", ")}.`);
      erroTelefone.code = "CLIENTE_TELEFONE_DUPLICADO";
      erroTelefone.clientes = duplicidades.map(item => ({ id: item.id, nome: item.nome || item.nomeCompleto }));
      throw erroTelefone;
    }
    return { duplicidades, politica };
  }

  function payloadAuditoria(usuario, extra = {}) {
    return {
      ...extra,
      usuarioId: idUsuario(usuario),
      usuarioAuthUid: texto(usuario.authUid || usuario.uid),
      usuarioNome: texto(usuario.nome || usuario.nomeCompleto || usuario.email),
      usuarioPerfil: cargoUsuario(usuario),
      clientePlataformaId: tenantUsuario(usuario),
      dataHoraTexto: dataHoraSP(),
      criadoEm: serverTimestamp()
    };
  }

  async function registrarLog(db, tipo, usuario, dados = {}) {
    await db.collection("logs").add(payloadAuditoria(usuario, {
      tipo,
      tipoAcao: tipo,
      origem: "clientes-service",
      clienteId: dados.clienteId || dados.clienteOperacionalId || "",
      dados
    }));
  }

  async function obterCliente(db, clienteId) {
    const snap = await db.collection(COLECAO_CLIENTES).doc(clienteId).get();
    if (!snap.exists) throw new Error("Cliente operacional nao encontrado.");
    return { ...snap.data(), id: snap.id || clienteId };
  }

  async function criarCliente(entrada = {}) {
    const db = entrada.db || getDb();
    const usuario = entrada.usuario || {};
    const tenant = entrada.clientePlataformaId || tenantUsuario(usuario);
    if (!tenant || tenant !== tenantUsuario(usuario)) throw new Error("Tenant invalido para criar cliente.");
    if (!usuarioAtivo(usuario)) throw new Error("Usuario inativo nao pode criar cliente.");
    const dados = montarDadosNormalizados(entrada.dados || entrada);
    const duplicidades = await buscarDuplicidades(db, tenant, dados);
    await validarDuplicidades(duplicidades, dados, entrada.permitirTelefoneDuplicado === true && usuarioPodeAdministrarClientes(usuario), usuario);

    const ref = db.collection(COLECAO_CLIENTES).doc();
    const payload = {
      ...dados,
      clientePlataformaId: tenant,
      ...montarVinculosHierarquia({ tenant, usuario, vendedor: cargoUsuario(usuario) === "vendedor" ? usuario : {}, atual: dados }),
      ativo: true,
      excluido: false,
      cicloAtendimentoAtual: 1,
      tentativasContato: 0,
      criadoPor: idUsuario(usuario),
      criadoEm: serverTimestamp(),
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp()
    };
    await ref.set(payload);
    await registrarLog(db, "CLIENTE_CRIADO", usuario, { clienteId: ref.id, origem: payload.origem });
    return { id: ref.id, ...payload };
  }

  async function criarClienteComLegado(entrada = {}) {
    const db = entrada.db || getDb();
    if (typeof db.batch !== "function") throw new Error("Firestore Batch indisponivel para cadastro atomico.");
    const usuario = entrada.usuario || {};
    const tenant = entrada.clientePlataformaId || tenantUsuario(usuario);
    if (!tenant || tenant !== tenantUsuario(usuario)) throw new Error("Tenant invalido para criar cliente.");
    if (!usuarioAtivo(usuario)) throw new Error("Usuario inativo nao pode criar cliente.");
    const dados = montarDadosNormalizados(entrada.dados || entrada);
    const clienteOperacionalIdExistente = texto(entrada.clienteOperacionalIdExistente);
    let operacionalAtual = null;
    if (clienteOperacionalIdExistente) {
      operacionalAtual = await obterCliente(db, clienteOperacionalIdExistente);
      if (!clienteNoEscopo(usuario, operacionalAtual, "editar")) throw new Error("Cliente da indicacao fora do escopo do vendedor.");
    }
    const duplicidades = await buscarDuplicidades(db, tenant, dados, clienteOperacionalIdExistente, entrada.consultaServidor === true);
    await validarDuplicidades(duplicidades, dados, false, usuario);

    const operacionalRef = db.collection(COLECAO_CLIENTES).doc(clienteOperacionalIdExistente || undefined);
    const legadoRef = db.collection(COLECAO_LEGADA).doc();
    const logRef = db.collection("logs").doc();
    const auditoria = {
      clientePlataformaId: tenant,
      criadoPor: operacionalAtual?.criadoPor || idUsuario(usuario),
      criadoEm: operacionalAtual?.criadoEm || serverTimestamp(),
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp()
    };
    const cargo = cargoUsuario(usuario);
    const vendedorId = texto(
      dados.vendedorAuthUid ||
      dados.vendedorId ||
      (cargo === "vendedor" ? idUsuario(usuario) : "")
    );
    const equipeId = texto(
      dados.equipeId ||
      (cargo === "vendedor" ? (usuario.equipeId || usuario.equipesIds?.[0] || usuario.equipeIds?.[0]) : "")
    );
    const vinculos = montarVinculosHierarquia({ tenant, usuario, vendedor: cargo === "vendedor" ? usuario : { id: vendedorId, authUid: vendedorId, equipeId }, atual: dados });
    const operacional = {
      ...dados,
      ...auditoria,
      ...vinculos,
      clienteLegadoId: legadoRef.id,
      vendedorNome: texto(dados.vendedorNome || (vendedorId ? (usuario.nome || usuario.email) : "")),
      ativo: true,
      excluido: false,
      cicloAtendimentoAtual: Number(operacionalAtual?.cicloAtendimentoAtual || 1),
      tentativasContato: Number(operacionalAtual?.tentativasContato || 0)
    };
    const legado = {
      ...dados,
      ...auditoria,
      clienteOperacionalId: operacionalRef.id,
      ...vinculos,
      vendedorNome: operacional.vendedorNome,
      status: dados.status || "QUITADO",
      statusCliente: dados.statusCliente || dados.status || "QUITADO",
      saldoDevedor: Number(dados.saldoDevedor || 0),
      saldo: Number(dados.saldo || dados.saldoDevedor || 0),
      ativo: true,
      excluido: false
    };
    const batch = db.batch();
    batch.set(operacionalRef, operacional, { merge: Boolean(operacionalAtual) });
    batch.set(legadoRef, legado);
    batch.set(logRef, payloadAuditoria(usuario, {
      tipo: "CLIENTE_CRIADO",
      tipoAcao: "CLIENTE_CRIADO",
      origem: "clientes-service",
      clienteId: operacionalRef.id,
      dados: { clienteId: operacionalRef.id, clienteLegadoId: legadoRef.id, origem: dados.origem }
    }));
    entrada.aoConfirmarCadastro?.();
    await batch.commit();
    return { clienteOperacionalId: operacionalRef.id, clienteLegadoId: legadoRef.id, cliente: operacional, legado };
  }

  function dadosEdicaoCliente(atual, alteracoes, somenteAlteracoes) {
    const entrada = { ...atual, ...alteracoes };
    if (somenteAlteracoes && Array.isArray(alteracoes.telefones)) {
      // A lista do formulário é a nova lista completa, não um acréscimo às
      // versões obsoletas dos aliases e índices. Um número removido não pode
      // continuar associado ao cliente por um campo normalizado antigo.
      entrada.telefone = entrada.telefonePrincipal || "";
      entrada.telefoneSecundario = entrada.telefoneAdicional || "";
      entrada.telefonesNormalizados = [];
      entrada.telefoneNormalizado = "";
    }
    return montarDadosNormalizados(entrada);
  }

  function payloadEdicaoCliente(atual, alteracoes, usuario, somenteAlteracoes) {
    const dados = dadosEdicaoCliente(atual, alteracoes, somenteAlteracoes);
    const payload = somenteAlteracoes
      ? Object.fromEntries(Object.keys(alteracoes).map(campo => [campo, dados[campo]]))
      : { ...dados };
    if (somenteAlteracoes) {
      if ("nome" in alteracoes || "nomeCompleto" in alteracoes) {
        Object.assign(payload, { nome: dados.nome, nomeCompleto: dados.nomeCompleto, nomeBusca: dados.nomeBusca });
      }
      if ("documento" in alteracoes) payload.documentoNormalizado = dados.documentoNormalizado;
      if (["telefonePrincipal","telefoneAdicional","telefones","telefone","telefoneSecundario"].some(campo => campo in alteracoes)) {
        payload.telefoneNormalizado = dados.telefoneNormalizado;
        payload.telefonesNormalizados = dados.telefonesNormalizados;
        if (Array.isArray(alteracoes.telefones)) {
          if ("telefone" in atual) payload.telefone = dados.telefonePrincipal || "";
          if ("telefoneSecundario" in atual) payload.telefoneSecundario = dados.telefoneAdicional || "";
        }
      }
    }
    // O caminho do documento é a identidade, não um campo de dados.
    ["id", "clienteOperacionalId", "clienteLegadoId", "clientePlataformaId", "tenantId", "empresaId",
      "criadoEm", "criadoPor", "saldoDevedor", "saldoDevedorCentavos", "vendaAtivaId", "possuiVendaAtiva"]
      .forEach(campo => delete payload[campo]);
    return { ...payload, atualizadoPor: idUsuario(usuario), atualizadoEm: serverTimestamp() };
  }

  async function validarEdicaoCliente(db, atual, alteracoes, usuario, opcoes, id) {
    const dados = dadosEdicaoCliente(atual, alteracoes, opcoes.somenteAlteracoes);
    // Foto/anexos e metadados não alteram a identidade nem os telefones.
    if (opcoes.somenteAlteracoes && dados.documentoNormalizado === normalizarDocumento(atual.documento || atual.cpf || atual.cnpj) &&
        JSON.stringify(dados.telefonesNormalizados) === JSON.stringify(telefonesNormalizados(atual))) return;
    const duplicidades = await buscarDuplicidades(db, tenantUsuario(usuario), dados, id);
    await validarDuplicidades(duplicidades, dados, opcoes.permitirTelefoneDuplicado === true && usuarioPodeAdministrarClientes(usuario), usuario);
  }

  async function atualizarCliente(clienteId, alteracoes = {}, usuario = {}, opcoes = {}) {
    const db = opcoes.db || getDb();
    const atual = await obterCliente(db, clienteId);
    if (!clienteNoEscopo(usuario, atual, "editar")) throw new Error("Usuario sem permissao para editar este cliente.");
    await validarEdicaoCliente(db, atual, alteracoes, usuario, opcoes, clienteId);
    const payload = payloadEdicaoCliente(atual, alteracoes, usuario, opcoes.somenteAlteracoes);
    const alterados = Object.keys(alteracoes).filter(campo => JSON.stringify(atual[campo]) !== JSON.stringify(alteracoes[campo]));
    const batch = db.batch();
    batch.update(db.collection(COLECAO_CLIENTES).doc(clienteId), payload);
    batch.set(db.collection("logs").doc(), payloadAuditoria(usuario, {
      tipo: "CLIENTE_EDITADO", tipoAcao: "CLIENTE_EDITADO", origem: "clientes-service", clienteId,
      dados: { clienteId, camposAlterados: alterados }
    }));
    await batch.commit();
    return { ...atual, ...payload, id: clienteId };
  }

  async function atualizarClienteComLegado(clienteOperacionalId, clienteLegadoId, alteracoes = {}, usuario = {}, opcoes = {}) {
    const db = opcoes.db || getDb();
    if (typeof db.batch !== "function") throw new Error("Firestore Batch indisponivel para edicao atomica.");
    const atual = await obterCliente(db, clienteOperacionalId);
    if (!clienteNoEscopo(usuario, atual, "editar")) throw new Error("Usuario sem permissao para editar este cliente.");
    const legadoRef = db.collection(COLECAO_LEGADA).doc(clienteLegadoId);
    const legadoSnap = await legadoRef.get();
    if (!legadoSnap.exists || texto(atual.clienteLegadoId) !== texto(clienteLegadoId) ||
        texto(legadoSnap.data().clienteOperacionalId) !== texto(clienteOperacionalId) ||
        !clienteNoEscopo(usuario, legadoSnap.data(), "editar")) {
      throw new Error("Vínculo do cadastro com o registro legado não confirmado. Solicite revisão do cadastro.");
    }
    await validarEdicaoCliente(db, atual, alteracoes, usuario, { ...opcoes, permitirTelefoneDuplicado: false }, clienteOperacionalId);
    const payload = payloadEdicaoCliente(atual, alteracoes, usuario, opcoes.somenteAlteracoes);
    const logRef = db.collection("logs").doc();
    const batch = db.batch();
    batch.update(db.collection(COLECAO_CLIENTES).doc(clienteOperacionalId), payload);
    batch.update(legadoRef, payload);
    batch.set(logRef, payloadAuditoria(usuario, {
      tipo: "CLIENTE_EDITADO",
      tipoAcao: "CLIENTE_EDITADO",
      origem: "clientes-service",
      clienteId: clienteOperacionalId,
      dados: { clienteId: clienteOperacionalId, clienteLegadoId, camposAlterados: Object.keys(alteracoes) }
    }));
    await batch.commit();
    return { ...atual, ...payload, id: clienteOperacionalId };
  }

  async function listarClientes(filtros = {}, usuario = {}) {
    const db = filtros.db || getDb();
    const tenant = tenantUsuario(usuario);
    if (!tenant || !usuarioAtivo(usuario)) throw new Error("Sessao sem tenant operacional valido.");
    const limite = Math.min(Math.max(Number(filtros.limite || 50), 1), 200);
    const cargo = cargoUsuario(usuario);
    const equipesPermitidas = equipesUsuario(usuario).slice(0, 10);
    const vendedoresPermitidos = vendedoresUsuario(usuario).slice(0, 10);
    let documentos = [];

    if (cargo === "vendedor") {
      const authUid = texto(usuario.authUid || usuario.uid);
      const idsProprios = [...new Set([
        authUid, usuario.id, usuario.usuarioId, usuario.vendedorId
      ].filter(Boolean).map(String))];
      if (!idsProprios.length) throw new Error("Vendedor sem vínculo de autenticação.");

      const tentativas = [];
      if (authUid) {
        tentativas.push(["vendedorAuthUid", authUid], ["vendedorUid", authUid]);
      }
      idsProprios.forEach(id => {
        tentativas.push(["vendedorId", id], ["usuarioId", id], ["responsavelId", id]);
      });
      const unicas = new Map(tentativas.map(([campo,valor]) => [campo + ":" + valor, [campo, valor]]));
      const resultados = await Promise.allSettled([...unicas.values()].map(async ([campo, valor]) => {
        const snap = await db.collection(COLECAO_CLIENTES)
          .where("clientePlataformaId", "==", tenant)
          .where(campo, "==", valor)
          .limit(limite).get();
        return snap.docs.map(documentoDeSnapshot);
      }));
      documentos = resultados.filter(resultado => resultado.status === "fulfilled")
        .flatMap(resultado => resultado.value);
      if (!resultados.some(resultado => resultado.status === "fulfilled")) {
        const erro = resultados.find(resultado => resultado.status === "rejected")?.reason;
        throw erro || new Error("Não foi possível consultar a carteira do vendedor.");
      }
    } else {
      let ref = db.collection(COLECAO_CLIENTES).where("clientePlataformaId", "==", tenant);
      if (["supervisor", "gerente", "socio", "proprietario"].includes(cargo)) {
        if (filtros.equipeId && !equipesPermitidas.includes(texto(filtros.equipeId))) return [];
        if (filtros.vendedorId && !vendedoresPermitidos.includes(texto(filtros.vendedorId)) && !equipesPermitidas.length) return [];
        if (equipesPermitidas.length) {
          ref = ref.where("equipeId", equipesPermitidas.length === 1 ? "==" : "in", equipesPermitidas.length === 1 ? equipesPermitidas[0] : equipesPermitidas);
        } else if (vendedoresPermitidos.length) {
          ref = ref.where("vendedorId", vendedoresPermitidos.length === 1 ? "==" : "in", vendedoresPermitidos.length === 1 ? vendedoresPermitidos[0] : vendedoresPermitidos);
        } else {
          return [];
        }
      }
      if (filtros.statusAtendimento) ref = ref.where("statusAtendimento", "==", texto(filtros.statusAtendimento).toUpperCase());
      if (filtros.vendedorId && !["supervisor", "gerente", "socio", "proprietario"].includes(cargo)) ref = ref.where("vendedorId", "==", texto(filtros.vendedorId));
      if (filtros.equipeId && !["supervisor", "gerente", "socio", "proprietario"].includes(cargo)) ref = ref.where("equipeId", "==", texto(filtros.equipeId));
      const snap = await ref.limit(limite).get();
      documentos = snap.docs.map(documentoDeSnapshot);
    }

    const unicos = new Map();
    documentos.forEach(item => item?.id && unicos.set(String(item.id), item));
    const termo = normalizarBusca(filtros.busca);
    const statusFiltro = texto(filtros.statusAtendimento).toUpperCase();
    return [...unicos.values()]
      .filter(item => item.excluido !== true && clienteNoEscopo(usuario, item, "ler"))
      .filter(item => !statusFiltro || texto(item.statusAtendimento).toUpperCase() === statusFiltro)
      .filter(item => !termo || normalizarBusca([
        item.nome, item.nomeCompleto, item.documento, item.telefonePrincipal, item.telefone,
        item.cep, item.endereco, item.bairro, item.cidade, item.vendedorNome, item.codigoPublico
      ].join(" ")).includes(termo))
      .slice(0, limite);
  }

  function possuiIndicadorHistoricoVenda(cliente = {}) {
    return Boolean(
      cliente.vendaAtivaId || cliente.ultimaVendaId || cliente.possuiVendaAtiva === true ||
      cliente.possuiHistoricoVenda === true || Number(cliente.totalVendas || cliente.vendasRealizadas || 0) > 0 ||
      (Array.isArray(cliente.vendasIds) && cliente.vendasIds.length) ||
      (Array.isArray(cliente.historicoVendas) && cliente.historicoVendas.length)
    );
  }

  function clienteCriadoPeloUsuario(cliente = {}, usuario = {}) {
    const uid = idUsuario(usuario);
    if (!uid) return false;
    return [
      cliente.criadoPor,
      cliente.criadoPorId,
      cliente.criadoPorUid,
      cliente.usuarioCriacaoId,
      cliente.vendedorCriadorId
    ].map(texto).filter(Boolean).includes(uid);
  }

  async function excluirClienteSemHistorico(clienteId, usuario = {}, opcoes = {}) {
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    const cargo = cargoUsuario(usuario);
    const podeMaster = usuarioPodeAdministrarClientes(usuario) && cargo === "master_local";
    const podeVendedorCriador = cargo === "vendedor" && clienteCriadoPeloUsuario(cliente, usuario);
    if (!podeMaster && !podeVendedorCriador) {
      throw new Error("Somente o Master Local ou o vendedor criador pode excluir cliente sem historico de venda.");
    }
    if (!clienteNoEscopo(usuario, cliente, "editar")) throw new Error("Cliente fora do escopo do usuario.");
    if (possuiIndicadorHistoricoVenda(cliente)) throw new Error("Cliente com historico de venda nao pode ser excluido.");

    const tenant = tenantUsuario(usuario);
    const ids = [cliente.id, cliente.clienteLegadoId].filter(Boolean);
    const consultas = [];
    for (const id of ids) {
      consultas.push(db.collection("vendas").where("clientePlataformaId", "==", tenant).where("clienteId", "==", id).limit(1).get());
      consultas.push(db.collection("vendas").where("clientePlataformaId", "==", tenant).where("clienteOperacionalId", "==", id).limit(1).get());
    }
    const vendas = await executarConsultasUnicas(consultas);
    if (vendas.length) throw new Error("Cliente com historico de venda nao pode ser excluido.");

    const agora = dataHoraSP();
    const payload = {
      excluido: true,
      ativo: false,
      statusCliente: "INATIVO",
      excluidoPor: idUsuario(usuario),
      excluidoEm: serverTimestamp(),
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp(),
      ultimaMovimentacaoTexto: agora
    };
    const batch = db.batch();
    batch.set(db.collection(COLECAO_CLIENTES).doc(cliente.id), payload, { merge: true });
    if (cliente.clienteLegadoId) batch.set(db.collection(COLECAO_LEGADA).doc(cliente.clienteLegadoId), payload, { merge: true });
    batch.set(db.collection("logs").doc(), payloadAuditoria(usuario, {
      tipo: "CLIENTE_EXCLUIDO",
      tipoAcao: "CLIENTE_EXCLUIDO",
      origem: "clientes-service",
      clienteId: cliente.id,
      dados: { clienteId: cliente.id, clienteLegadoId: cliente.clienteLegadoId || "", exclusaoLogica: true }
    }));
    await batch.commit();
    return { ...cliente, ...payload };
  }

  async function retornarClienteParaLeads(clienteId, entrada = {}, usuario = {}, opcoes = {}) {
    const chamada = operacaoRemota("operarClienteV27", {
      acao: "DEVOLUCAO", clienteId, motivo: texto(entrada.motivo)
    }, opcoes);
    if (chamada) return chamada;
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    if (cargoUsuario(usuario) !== "vendedor") throw new Error("Somente o vendedor responsavel pode retornar o cliente para leads.");
    if (!clienteNoEscopo(usuario, cliente, "editar")) throw new Error("Cliente fora do escopo do usuario.");
    if (possuiIndicadorHistoricoVenda(cliente)) throw new Error("Cliente com historico de venda nao pode retornar para leads.");
    const motivo = texto(entrada.motivo);
    if (!motivo) throw new Error("Motivo e obrigatorio para retornar o cliente ao setor de leads.");
    const agora = dataHoraSP();
    const payload = {
      vendedorId: "",
      vendedorAuthUid: "",
      vendedorUid: "",
      vendedorDocumentoId: "",
      vendedorNome: "",
      equipeId: "",
      equipeNome: "",
      statusAtendimento: "AGUARDANDO_REDISTRIBUICAO",
      atualizadoPor: idUsuario(usuario),
      atualizadoPorNome: nomeUsuario(usuario),
      atualizadoEmTexto: agora,
      atualizadoEm: serverTimestamp()
    };
    await db.collection(COLECAO_CLIENTES).doc(clienteId).set(payload, { merge: true });
    await registrarLog(db, "CLIENTE_RETORNADO_LEADS", usuario, { clienteId, motivo });
    return { ...cliente, ...payload };
  }

  async function validarDestino(db, tenant, destino = {}) {
    const vendedorId = texto(destino.vendedorId || destino.vendedorAuthUid);
    if (!vendedorId) throw new Error("Vendedor de destino e obrigatorio.");
    let snap = await db.collection("usuarios").doc(vendedorId).get();
    if (!snap.exists) {
      const busca = await db.collection("usuarios").where("authUid", "==", vendedorId).limit(2).get();
      if (busca.empty || busca.docs.length !== 1) throw new Error("Vendedor de destino nao encontrado.");
      snap = busca.docs[0];
    }
    const vendedor = { id: snap.id, ...snap.data() };
    if (tenantUsuario(vendedor) !== tenant || !usuarioAtivo(vendedor) || cargoUsuario(vendedor) !== "vendedor") {
      throw new Error("Vendedor de destino invalido, inativo ou de outro tenant.");
    }
    const equipeId = texto(destino.equipeId || vendedor.equipeId || vendedor.equipesIds?.[0] || vendedor.equipeIds?.[0]);
    if (!equipeId) throw new Error("Vendedor sem equipe operacional.");
    if (destino.equipeId && !equipesUsuario(vendedor).includes(equipeId)) throw new Error("Vendedor nao pertence a equipe informada.");
    return { vendedor, vendedorId: idUsuario(vendedor) || vendedor.id, equipeId };
  }

  // No navegador, a gravação operacional passa pelo servidor com a sessão
  // validada. O caminho local permanece apenas para o DB simulado dos testes.
  function operacaoRemota(nome, dados, opcoes = {}) {
    const app = window.firebase?.app?.();
    const operacaoCliente = nome === "operarClienteV27";
    const endpoint = operacaoCliente ? "transferirResponsabilidadeV27" : nome;
    const callable = app?.functions?.("southamerica-east1")?.httpsCallable?.(endpoint);
    if (!callable) {
      if (opcoes.db && typeof window.firebase?.app !== "function") return null;
      throw new Error("Operação segura indisponível. Atualize o aplicativo e tente novamente.");
    }
    const body = operacaoCliente ? {...dados, __integroRota:"CLIENTES_OPERACAO_V27"} : dados;
    return callable(body).then(response => {
      if (response?.data?.ok !== true) throw new Error("Operação não confirmada pelo servidor.");
      return response.data;
    });
  }

  async function direcionarCliente(clienteId, destino = {}, usuario = {}, opcoes = {}) {
    const chamada = operacaoRemota("transferirResponsabilidadeV27", {
      tipo: "CLIENTE", itemId: clienteId,
      destinoAuthUid: texto(destino.vendedorId || destino.vendedorAuthUid),
      motivo: texto(destino.motivo)
    }, opcoes);
    if (chamada) return chamada;
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    if (!usuarioPodeAdministrarClientes(usuario) && cargoUsuario(usuario) !== "supervisor") throw new Error("Usuario sem permissao para direcionar clientes.");
    if (!clienteNoEscopo(usuario, cliente, "editar")) throw new Error("Cliente fora do escopo do usuario.");
    const validado = await validarDestino(db, tenantUsuario(usuario), destino);
    if (cargoUsuario(usuario) === "supervisor" && !equipesUsuario(usuario).includes(validado.equipeId)) {
      throw new Error("Supervisor nao pode direcionar para outra equipe.");
    }
    const motivo = texto(destino.motivo);
    if (cliente.vendedorId && !motivo) throw new Error("Motivo e obrigatorio no redirecionamento.");
    const tipo = cliente.vendedorId ? "REDIRECIONAMENTO" : "DIRECIONAMENTO_INICIAL";
    const agora = dataHoraSP();
    const ref = db.collection(COLECAO_DIRECIONAMENTOS).doc();
    const evento = payloadAuditoria(usuario, {
      clienteId,
      tipo,
      equipeId: validado.equipeId,
      vendedorId: validado.vendedorId,
      vendedorAuthUid: validado.vendedorId,
      vendedorOrigemId: texto(cliente.vendedorId),
      vendedorDestinoId: validado.vendedorId,
      equipeOrigemId: texto(cliente.equipeId),
      equipeDestinoId: validado.equipeId,
      motivo,
      observacao: texto(destino.observacao)
    });
    let equipeDados = { id: validado.equipeId };
    try {
      const equipeSnap = await db.collection("equipes").doc(validado.equipeId).get();
      if (equipeSnap.exists) equipeDados = { id: equipeSnap.id, ...equipeSnap.data() };
    } catch (_) {}
    const vinculos = montarVinculosHierarquia({ tenant: tenantUsuario(usuario), usuario, vendedor: validado.vendedor, equipe: equipeDados, atual: cliente });
    const batch = db.batch();
    batch.set(ref, evento);
    batch.set(db.collection(COLECAO_CLIENTES).doc(clienteId), {
      ...vinculos,
      vendedorNome: texto(validado.vendedor.nome || validado.vendedor.email),
      statusAtendimento: "AGUARDANDO_ATENDIMENTO",
      direcionadoEmTexto: agora,
      ultimaMovimentacaoTexto: agora,
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp()
    }, { merge: true });
    // Evento e vínculo são uma única operação; não existe evento órfão se a gravação falhar.
    await batch.commit();
    try {
      await registrarLog(db, tipo, usuario, { clienteId, direcionamentoId: ref.id,
        vendedorDestinoId: validado.vendedorId, equipeDestinoId: validado.equipeId });
    } catch (erro) {
      // O direcionamento auditável em direcionamentos_clientes já foi confirmado.
      console.warn("[ÍNTEGRO] Log complementar da transferência indisponível.", erro);
    }
    return { id: ref.id, ...evento };
  }

  async function registrarAtendimento(clienteId, entrada = {}, usuario = {}, opcoes = {}) {
    const chamada = operacaoRemota("operarClienteV27", {
      acao: "ATENDIMENTO", clienteId,
      status: entrada.status || entrada.statusAtendimento,
      motivo: entrada.motivo, canal: entrada.canal,
      observacao: entrada.observacao, dataRetorno: entrada.dataRetorno,
      resultado: entrada.resultado, proximaAcao: entrada.proximaAcao
    }, opcoes);
    if (chamada) return chamada;
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    if (!clienteNoEscopo(usuario, cliente, "editar")) throw new Error("Cliente fora do escopo de atendimento.");
    const novoStatus = texto(entrada.status || entrada.statusAtendimento).toUpperCase();
    if (!STATUS_ATENDIMENTO.includes(novoStatus)) throw new Error("Status de atendimento invalido.");
    const motivo = texto(entrada.motivo);
    if (["NAO_CONVERTIDO", "RECUSADO"].includes(novoStatus) && !motivo) throw new Error("Motivo e obrigatorio para encerrar o atendimento.");
    if (novoStatus === "RETORNO_AGENDADO" && !texto(entrada.dataRetorno)) throw new Error("Data de retorno e obrigatoria.");
    const canal = texto(entrada.canal || "OUTRO").toUpperCase();
    const tentativa = ["TENTATIVA_CONTATO", "SEM_RETORNO", "RETORNO_AGENDADO"].includes(novoStatus);
    const agora = dataHoraSP();
    const ref = db.collection(COLECAO_INTERACOES).doc();
    const evento = payloadAuditoria(usuario, {
      clienteId,
      ciclo: Number(cliente.cicloAtendimentoAtual || 1),
      tipo: tentativa ? "TENTATIVA_CONTATO" : "MOVIMENTACAO_ATENDIMENTO",
      equipeId: texto(cliente.equipeId),
      vendedorId: texto(cliente.vendedorId),
      vendedorAuthUid: texto(cliente.vendedorAuthUid || cliente.vendedorId),
      statusAnterior: texto(cliente.statusAtendimento || "AGUARDANDO_ATENDIMENTO"),
      statusNovo: novoStatus,
      canal,
      resultado: texto(entrada.resultado),
      motivo,
      observacao: texto(entrada.observacao),
      proximaAcao: texto(entrada.proximaAcao),
      dataRetorno: texto(entrada.dataRetorno)
    });
    await ref.set(evento);
    await db.collection(COLECAO_CLIENTES).doc(clienteId).set({
      statusAtendimento: novoStatus,
      motivoNaoConversao: novoStatus === "NAO_CONVERTIDO" ? motivo : texto(cliente.motivoNaoConversao),
      tentativasContato: Number(cliente.tentativasContato || 0) + (tentativa ? 1 : 0),
      ultimaFormaContato: canal,
      ultimaMovimentacaoTexto: agora,
      dataRetorno: texto(entrada.dataRetorno),
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp()
    }, { merge: true });
    await registrarLog(db, evento.tipo, usuario, { clienteId, interacaoId: ref.id, statusNovo: novoStatus });
    return { id: ref.id, ...evento };
  }

  async function reabrirParaRetrabalho(clienteId, entrada = {}, usuario = {}, opcoes = {}) {
    const chamada = operacaoRemota("operarClienteV27", {
      acao: "RETRABALHO", clienteId, motivo: entrada.motivo
    }, opcoes);
    if (chamada) return chamada;
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    if (!usuarioPodeAdministrarClientes(usuario) && cargoUsuario(usuario) !== "supervisor") throw new Error("Usuario sem permissao para reabrir cliente.");
    if (!clienteNoEscopo(usuario, cliente, "editar")) throw new Error("Cliente fora do escopo do usuario.");
    if (!["NAO_CONVERTIDO", "RECUSADO"].includes(texto(cliente.statusAtendimento).toUpperCase())) throw new Error("Somente cliente encerrado pode entrar em retrabalho.");
    if (!texto(entrada.motivo)) throw new Error("Motivo do retrabalho e obrigatorio.");
    const ciclo = Number(cliente.cicloAtendimentoAtual || 1) + 1;
    const ref = db.collection(COLECAO_CICLOS).doc(`${clienteId}_${ciclo}`);
    const evento = payloadAuditoria(usuario, {
      clienteId,
      ciclo,
      cicloAnterior: ciclo - 1,
      equipeId: texto(cliente.equipeId),
      vendedorId: texto(entrada.vendedorId || cliente.vendedorId),
      vendedorAuthUid: texto(entrada.vendedorId || cliente.vendedorAuthUid || cliente.vendedorId),
      motivo: texto(entrada.motivo),
      vendedorAnteriorId: texto(cliente.vendedorId),
      vendedorDestinoId: texto(entrada.vendedorId || cliente.vendedorId)
    });
    await ref.set(evento);
    await db.collection(COLECAO_CLIENTES).doc(clienteId).set({
      statusAtendimento: "EM_RETRABALHO",
      retrabalhado: true,
      cicloAtendimentoAtual: ciclo,
      ultimaMovimentacaoTexto: dataHoraSP(),
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp()
    }, { merge: true });
    await registrarLog(db, "RETRABALHO_INICIADO", usuario, { clienteId, ciclo, cicloId: ref.id });
    if (entrada.vendedorId && entrada.vendedorId !== cliente.vendedorId) {
      await direcionarCliente(clienteId, { ...entrada, motivo: entrada.motivo }, usuario, { db });
    }
    return { id: ref.id, ...evento };
  }

  async function converterCliente(clienteId, vendaId, usuario = {}, opcoes = {}) {
    const chamada = operacaoRemota("operarClienteV27", {
      acao: "CONVERSAO", clienteId, vendaId
    }, opcoes);
    if (chamada) return chamada;
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    if (!clienteNoEscopo(usuario, cliente, "editar")) throw new Error("Cliente fora do escopo de conversao.");
    const vendaSnap = await db.collection("vendas").doc(vendaId).get();
    if (!vendaSnap.exists) throw new Error("Venda valida obrigatoria para converter cliente.");
    const venda = { id: vendaSnap.id || vendaId, ...vendaSnap.data() };
    if (texto(venda.clientePlataformaId) !== tenantUsuario(usuario) || ![clienteId, cliente.clienteLegadoId].filter(Boolean).includes(texto(venda.clienteId || venda.clienteOperacionalId))) {
      throw new Error("Venda nao pertence ao cliente e tenant informados.");
    }
    const agora = dataHoraSP();
    await db.collection(COLECAO_CLIENTES).doc(clienteId).set({
      statusAtendimento: "CONVERTIDO",
      convertido: true,
      vendaId,
      convertidoAposRetrabalho: Number(cliente.cicloAtendimentoAtual || 1) > 1,
      dataConversaoTexto: agora,
      ultimaMovimentacaoTexto: agora,
      atualizadoPor: idUsuario(usuario),
      atualizadoEm: serverTimestamp()
    }, { merge: true });
    if (cliente.indicacaoId) {
      await db.collection("indicacoes").doc(cliente.indicacaoId).set({ status: "CONVERTIDA", statusIndicacao: "CONVERTIDA", vendaId, atualizadoEm: serverTimestamp() }, { merge: true });
    }
    await registrarLog(db, "CLIENTE_CONVERTIDO", usuario, { clienteId, vendaId, ciclo: Number(cliente.cicloAtendimentoAtual || 1) });
    return true;
  }

  async function obterHistorico(clienteId, usuario = {}, opcoes = {}) {
    const db = opcoes.db || getDb();
    const cliente = await obterCliente(db, clienteId);
    if (!clienteNoEscopo(usuario, cliente, "ler")) throw new Error("Cliente fora do escopo de consulta.");
    const tenant = tenantUsuario(usuario);
    const colecoes = [COLECAO_INTERACOES, COLECAO_DIRECIONAMENTOS, COLECAO_CICLOS, "logs"];
    const resultados = await Promise.all(colecoes.map(async colecao => {
      const snap = await db.collection(colecao).where("clientePlataformaId", "==", tenant).where("clienteId", "==", clienteId).limit(200).get();
      return snap.docs.map(doc => ({ id: doc.id, colecao, ...doc.data() }));
    }));
    const itens = resultados.flat();
    const chaveAutor = item => texto(item.usuarioAuthUid || item.usuarioId || item.criadoPor || item.atualizadoPor);
    const chaveTempo = item => {
      const dataTexto = texto(item.dataHoraTexto || item.criadoEmTexto);
      if (dataTexto) return dataTexto.slice(0, 19);
      const timestamp = item.criadoEm;
      return timestamp?.seconds != null ? String(timestamp.seconds) : "";
    };
    const operacionais = new Set(itens
      .filter(item => item.colecao !== "logs")
      .map(item => `${chaveTempo(item)}|${chaveAutor(item)}`));

    return itens
      .filter(item => item.colecao !== "logs" || !operacionais.has(`${chaveTempo(item)}|${chaveAutor(item)}`))
      .sort((a, b) => texto(b.dataHoraTexto || b.criadoEmTexto).localeCompare(texto(a.dataHoraTexto || a.criadoEmTexto)));
  }

  function calcularRelatorio(clientes = []) {
    const validos = clientes.filter(item => item.excluido !== true);
    const total = validos.length;
    const contar = status => validos.filter(item => texto(item.statusAtendimento).toUpperCase() === status).length;
    const convertidos = contar("CONVERTIDO");
    const retrabalhados = validos.filter(item => Number(item.cicloAtendimentoAtual || 1) > 1 || item.retrabalhado === true).length;
    const aposRetrabalho = validos.filter(item => item.convertidoAposRetrabalho === true).length;
    const direcionados = validos.filter(item => item.vendedorId || item.vendedorAuthUid).length;
    return {
      total,
      direcionados,
      naoDirecionados: total - direcionados,
      aguardando: contar("AGUARDANDO_ATENDIMENTO"),
      emAtendimento: contar("EM_ATENDIMENTO"),
      convertidos,
      naoConvertidos: contar("NAO_CONVERTIDO"),
      recusados: contar("RECUSADO"),
      retrabalhados,
      convertidosAposRetrabalho: aposRetrabalho,
      taxaConversao: total ? (convertidos / total) * 100 : 0,
      taxaConversaoAposRetrabalho: retrabalhados ? (aposRetrabalho / retrabalhados) * 100 : 0
    };
  }

  window.ClientesService = {
    COLECAO_CLIENTES,
    COLECAO_LEGADA,
    STATUS_ATENDIMENTO,
    normalizarBusca,
    normalizarDocumento,
    normalizarTelefone,
    telefonesNormalizados,
    montarDadosNormalizados,
    clienteNoEscopo,
    calcularRelatorio,
    buscarDuplicidades,
    criarCliente,
    criarClienteComLegado,
    atualizarCliente,
    atualizarClienteComLegado,
    listarClientes,
    excluirClienteSemHistorico,
    retornarClienteParaLeads,
    direcionarCliente,
    registrarAtendimento,
    reabrirParaRetrabalho,
    converterCliente,
    obterHistorico
  };
})();
