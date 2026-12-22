"use strict";

const crypto = require("node:crypto");
const { empresaLiberada } = require("./company-access");

function criarOnboardingMasterGlobal({ admin, functions, db }) {
  const txt = valor => String(valor ?? "").trim();
  const upper = valor => txt(valor).toUpperCase();
  const digits = valor => txt(valor).replace(/\D/g, "");
  const emailValido = valor => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor);
  const agora = () => admin.firestore.FieldValue.serverTimestamp();
  const erro = (codigo, mensagem) => { throw new functions.https.HttpsError(codigo, mensagem); };

  function documentoValido(documento) {
    const d = digits(documento);
    if (![11, 14].includes(d.length) || /^(\d)\1+$/.test(d)) return false;
    if (d.length === 11) {
      for (let tamanho = 9; tamanho <= 10; tamanho++) {
        const soma = [...d.slice(0, tamanho)].reduce((acc, n, i) => acc + Number(n) * (tamanho + 1 - i), 0);
        if (Number(d[tamanho]) !== (soma * 10 % 11) % 10) return false;
      }
      return true;
    }
    for (let tamanho = 12; tamanho <= 13; tamanho++) {
      const pesos = tamanho === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2];
      const soma = [...d.slice(0, tamanho)].reduce((acc, n, i) => acc + Number(n) * pesos[i], 0);
      const digito = soma % 11 < 2 ? 0 : 11 - soma % 11;
      if (Number(d[tamanho]) !== digito) return false;
    }
    return true;
  }

  function formatoDocumento(d) {
    return d.length === 11
      ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
      : d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  }

  async function autorGlobal(contexto) {
    const uid = txt(contexto?.auth?.uid);
    if (!uid) erro("unauthenticated", "Faça login.");
    let snap = await db.collection("usuarios").doc(uid).get();
    if (!snap.exists) {
      const q = await db.collection("usuarios").where("authUid", "==", uid).limit(2).get();
      if (q.docs.length !== 1) erro("permission-denied", "Perfil global não encontrado.");
      snap = q.docs[0];
    }
    const perfil = snap.data() || {};
    if (perfil.authUid !== uid || txt(perfil.tipoUsuario).toLowerCase() !== "master_global" ||
        perfil.acessoLiberado !== true || perfil.ativo === false || perfil.excluido === true ||
        ["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(upper(perfil.status))) {
      erro("permission-denied", "Apenas Master Global ativo pode gerenciar clientes da plataforma.");
    }
    return { uid, nome: txt(perfil.nome || perfil.email) };
  }

  const idValido = id => /^[a-zA-Z0-9_-]{1,128}$/.test(txt(id));
  const grantRef = uid => db.collection("permissoes_atendimento_piloto").doc(uid);
  function internoAtivo(perfil, uid) {
    return perfil?.authUid === uid && perfil.tipoUsuario === "usuario_integro" &&
      perfil.usuarioInternoIntegro !== false && perfil.acessoLiberado === true &&
      perfil.ativo !== false && perfil.excluido !== true && perfil.empresaBloqueada !== true &&
      upper(perfil.status) === "ATIVO" && !txt(perfil.clientePlataformaId);
  }
  async function validarInterno(uid, tx = null, exigir = true) {
    const get = ref => tx ? tx.get(ref) : ref.get();
    const [perfil, grant] = await Promise.all([get(db.collection("usuarios").doc(uid)), get(grantRef(uid))]);
    if (!internoAtivo(perfil.data(), uid)) erro("permission-denied", "Conta interna ativa obrigatória.");
    const permitido = grant.exists && grant.data()?.permitido === true;
    if (exigir && !permitido) erro("permission-denied", "Atendimento do piloto não autorizado pelo Master Global.");
    return permitido;
  }
  async function autorPiloto(contexto) {
    const uid = txt(contexto?.auth?.uid);
    if (!uid) erro("unauthenticated", "Faça login.");
    await validarInterno(uid);
    return { uid, piloto: true };
  }
  async function salvarPermissaoAtendimentoPiloto(dados, contexto) {
    const autor = await autorGlobal(contexto);
    const uid = txt(dados?.usuarioId), permitido = dados?.permitido;
    if (!idValido(uid) || typeof permitido !== "boolean") erro("invalid-argument", "Usuário ou permissão inválida.");
    await db.runTransaction(async tx => {
      const perfil = await tx.get(db.collection("usuarios").doc(uid));
      if (!perfil.exists || perfil.data()?.authUid !== uid || perfil.data()?.tipoUsuario !== "usuario_integro" ||
          perfil.data()?.usuarioInternoIntegro === false || txt(perfil.data()?.clientePlataformaId))
        erro("permission-denied", "Somente funcionário interno provisionado.");
      tx.set(grantRef(uid), { permitido, atualizadoPorUid: autor.uid, atualizadoEm: agora() }, { merge: true });
      tx.create(db.collection("logs").doc(), {
        tipoAcao: permitido ? "LIBERAR_ATENDIMENTO_PILOTO" : "REVOGAR_ATENDIMENTO_PILOTO",
        usuarioId: autor.uid, usuarioAuthUid: autor.uid, usuarioAlvoUid: uid, criadoEm: agora()
      });
    });
    return { ok: true, permitido };
  }
  async function consultarPermissaoAtendimentoPiloto(dados, contexto) {
    await autorGlobal(contexto);
    const uid = txt(dados?.usuarioId);
    if (!idValido(uid)) erro("invalid-argument", "Usuário inválido.");
    const grant = await grantRef(uid).get();
    return { ok: true, permitido: grant.exists && grant.data()?.permitido === true };
  }
  // A fila delegada contém somente cadastros iniciados pelo próprio funcionário.
  async function listarAtendimentoPiloto(dados, contexto) {
    const uid = txt(contexto?.auth?.uid);
    if (!uid) erro("unauthenticated", "Faça login.");
    if (!await validarInterno(uid, null, false)) return { ok: true, permitido: false, clientes: [] };
    const cursor = txt(dados?.cursor);
    if (cursor && !idValido(cursor)) erro("invalid-argument", "Cursor inválido.");
    let query = db.collection("clientes_integro").where("pilotoAtendimentoCriadorUid", "==", uid).orderBy("__name__");
    if (cursor) query = query.startAfter(cursor);
    const consulta = await query.limit(51).get();
    const pagina = consulta.docs.slice(0, 50);
    const clientes = pagina.map(d => {
      const c = d.data();
      return { id: d.id, nome: txt(c.nome), tipoPessoa: txt(c.tipoPessoa),
        masterCriado: !!c.masterLocalAuthUid, pendente: pilotoPendente(c, uid),
        testeAtivo: c.testeAtivo === true, dataFimTeste: txt(c.dataFimTeste), status: txt(c.status) };
    });
    await validarInterno(uid);
    return { ok: true, permitido: true, clientes, proximoCursor: consulta.docs.length > 50 ? pagina[49].id : "" };
  }
  function pilotoPendente(c, uid) {
    return !!c && c.pilotoAtendimentoCriadorUid === uid && c.pilotoAtendimentoPendente === true &&
      c.acessoLiberado === false && c.ativo === true && upper(c.status) === "ATIVO" &&
      !c.testeAtivo && !c.dataInicioTeste && !c.dataFimTeste && !c.dataFimTesteEm &&
      !c.bloqueioAssinaturaEm;
  }
  function exigirPilotoPendente(c, legado, uid) {
    if (!pilotoPendente(c, uid) || !pilotoPendente(legado, uid))
      erro("permission-denied", "Somente cadastro próprio pendente de primeiro teste; bloqueio, reativação e renovação são exclusivos do Master Global.");
  }
  async function ativarPrimeiroTestePiloto(dados, contexto) {
    const autor = await autorPiloto(contexto);
    const id = txt(dados?.id);
    if (!idValido(id)) erro("invalid-argument", "Cliente inválido.");
    const ref = db.collection("clientes_integro").doc(id), legado = db.collection("clientes_plataforma").doc(id);
    const config = db.collection("configuracoes_globais").doc("plataforma");
    return db.runTransaction(async tx => {
      await validarInterno(autor.uid, tx);
      const [c, l, cfg] = await Promise.all([tx.get(ref), tx.get(legado), tx.get(config)]);
      exigirPilotoPendente(c.data(), l.data(), autor.uid);
      const masterUid = txt(c.data()?.masterLocalAuthUid);
      if (!idValido(masterUid) || masterUid !== l.data()?.masterLocalAuthUid)
        erro("failed-precondition", "Crie o primeiro Master Local antes de liberar o teste.");
      const m = await tx.get(db.collection("usuarios").doc(masterUid));
      const perfil = m.data();
      if (!perfil || perfil.authUid !== masterUid || perfil.clientePlataformaId !== id ||
          perfil.tipoUsuario !== "master_local" || perfil.criadoPorUid !== autor.uid ||
          perfil.empresaBloqueada === true || perfil.ativo === false || perfil.excluido === true ||
          upper(perfil.status) !== "ATIVO" || perfil.acessoLiberado !== false ||
          perfil.trocaSenhaObrigatoria !== true)
        erro("failed-precondition", "Master Local pendente de primeiro acesso não encontrado ou bloqueado.");
      const dias = Number(cfg.data()?.diasTestePadrao ?? 7);
      if (!Number.isInteger(dias) || dias < 1 || dias > 90)
        erro("failed-precondition", "Prazo de teste inválido na configuração global.");
      const inicio = new Date(), fim = new Date(inicio.getTime() + dias * 86400000);
      const patch = { testeAtivo: true, dataInicioTeste: inicio.toISOString(), dataFimTeste: fim.toISOString(),
        dataFimTesteEm: admin.firestore.Timestamp.fromDate(fim), acessoLiberado: true,
        pilotoAtendimentoPendente: false, atualizadoEm: agora(), atualizadoPorUid: autor.uid };
      tx.set(ref, patch, { merge: true });
      tx.set(legado, patch, { merge: true });
      tx.create(db.collection("logs").doc(), {
        tipoAcao: "ATIVAR_PRIMEIRO_TESTE_PILOTO", clientePlataformaId: id, usuarioId: autor.uid,
        usuarioAuthUid: autor.uid, detalhe: String(dias) + " dias", criadoEm: agora()
      });
      // O Master Local continua sem acesso até finalizar a troca obrigatória da senha.
      return { ok: true, id, dias, dataFimTeste: fim.toISOString() };
    });
  }

  async function encontrarDocumento(d, idAtual = "") {
    const normalizado = digits(d);
    const formatado = formatoDocumento(normalizado);
    for (const colecao of ["clientes_integro", "clientes_plataforma"]) {
      for (const [campo, valor] of [["documentoNormalizado", normalizado], ["documento", normalizado], ["documento", formatado]]) {
        const q = await db.collection(colecao).where(campo, "==", valor).limit(5).get();
        const outro = q.docs.find(doc => doc.id !== idAtual);
        if (outro) return outro.id;
      }
    }
    return "";
  }

  // Pré-consulta: somente Master Global, sem expor dados do titular.
  // A reserva transacional continua sendo a garantia definitiva no salvamento.
  async function consultarDocumento(dados, contexto) {
    await autorGlobal(contexto);
    const tipoPessoa = upper(dados?.tipoPessoa);
    const documento = digits(dados?.documento);
    if (!["PF", "PJ"].includes(tipoPessoa) ||
        documento.length !== (tipoPessoa === "PF" ? 11 : 14) ||
        !documentoValido(documento)) {
      return { ok: true, disponivel: false, motivo: "INVALIDO" };
    }
    const reserva = await db.collection("documentos_clientes_integro").doc(documento).get();
    if (reserva.exists) {
      return { ok: true, disponivel: false, motivo: "JA_CADASTRADO" };
    }
    const duplicadoLegado = await encontrarDocumento(documento);
    if (duplicadoLegado) {
      return { ok: true, disponivel: false, motivo: "JA_CADASTRADO" };
    }
    return { ok: true, disponivel: true, motivo: "DISPONIVEL" };
  }

  // Dados cadastrais opcionais, isolados dos documentos e movimentações operacionais.
  // Só atualiza cada grupo quando ele for informado explicitamente no formulário.
  function normalizarComplementosCliente(dados) {
    const patch = {};
    const proprio = campo => Object.prototype.hasOwnProperty.call(dados || {}, campo);
    const objeto = (valor, campo) => {
      if (valor == null) return {};
      if (typeof valor !== "object" || Array.isArray(valor)) {
        erro("invalid-argument", campo + " deve ser um objeto.");
      }
      return valor;
    };
    const limitado = (valor, tamanho, rotulo) => {
      if (valor != null && typeof valor !== "string") erro("invalid-argument", rotulo + " inválido.");
      const texto = txt(valor);
      if (texto.length > tamanho) erro("invalid-argument", rotulo + " excede o limite permitido.");
      return texto;
    };
    const telefoneValido = (valor, rotulo) => {
      const d = digits(limitado(valor, 30, rotulo));
      if (d && (d.length < 10 || d.length > 13)) erro("invalid-argument", rotulo + " deve conter DDD.");
      return d;
    };
    const contatoEmail = (valor, rotulo) => {
      const email = limitado(valor, 254, rotulo).toLowerCase();
      if (email && !emailValido(email)) erro("invalid-argument", rotulo + " inválido.");
      return email;
    };

    if (proprio("enderecoCadastral")) {
      const e = objeto(dados.enderecoCadastral, "Endereço");
      const cep = digits(limitado(e.cep, 12, "CEP"));
      const uf = upper(limitado(e.uf, 2, "UF"));
      if (cep && cep.length !== 8) erro("invalid-argument", "CEP deve ter oito dígitos.");
      if (uf && !/^[A-Z]{2}$/.test(uf)) erro("invalid-argument", "UF inválida.");
      patch.enderecoCadastral = {
        cep, uf,
        logradouro: limitado(e.logradouro, 180, "Logradouro"),
        numero: limitado(e.numero, 30, "Número"),
        complemento: limitado(e.complemento, 120, "Complemento"),
        bairro: limitado(e.bairro, 100, "Bairro"),
        cidade: limitado(e.cidade, 120, "Cidade")
      };
    }
    if (proprio("responsavelContato")) {
      const r = objeto(dados.responsavelContato, "Responsável");
      patch.responsavelContato = {
        nome: limitado(r.nome, 120, "Nome do responsável"),
        cargo: limitado(r.cargo, 90, "Cargo do responsável"),
        telefone: telefoneValido(r.telefone, "Telefone do responsável"),
        email: contatoEmail(r.email, "E-mail do responsável")
      };
    }
    if (proprio("contatosAdicionais")) {
      if (!Array.isArray(dados.contatosAdicionais) || dados.contatosAdicionais.length > 2) {
        erro("invalid-argument", "Informe no máximo dois contatos adicionais.");
      }
      patch.contatosAdicionais = dados.contatosAdicionais.map((contato, indice) => {
        const c = objeto(contato, "Contato " + (indice + 1));
        return {
          nome: limitado(c.nome, 120, "Nome do contato"),
          telefone: telefoneValido(c.telefone, "Telefone do contato"),
          email: contatoEmail(c.email, "E-mail do contato")
        };
      }).filter(c => c.nome || c.telefone || c.email);
    }
    return patch;
  }

  async function salvarCliente(dados, contexto, piloto = false) {
    const autor = piloto ? await autorPiloto(contexto) : await autorGlobal(contexto);
    const id = txt(dados?.id);
    if (id && (!/^[a-zA-Z0-9_-]{1,128}$/.test(id))) erro("invalid-argument", "ID do cliente inválido.");
    const tipoPessoa = upper(dados?.tipoPessoa);
    const documentoNormalizado = digits(dados?.documento);
    const nome = txt(dados?.nome);
    const email = txt(dados?.email).toLowerCase();
    const telefone = digits(dados?.telefone);
    const planoId = txt(dados?.planoId);
    if (piloto && (id || planoId)) erro("permission-denied", "Atendimento pode somente criar novo cliente de teste sem atribuir plano comercial.");
    if (!["PF", "PJ"].includes(tipoPessoa) || documentoNormalizado.length !== (tipoPessoa === "PF" ? 11 : 14) ||
        !documentoValido(documentoNormalizado)) erro("invalid-argument", "CPF/CNPJ inválido para o tipo informado.");
    if (nome.length < 3 || nome.length > 180 || !emailValido(email) || email.length > 254 ||
        (telefone && (telefone.length < 10 || telefone.length > 13))) {
      erro("invalid-argument", "Informe nome, e-mail e telefone válidos.");
    }
    const principal = db.collection("clientes_integro");
    const legado = db.collection("clientes_plataforma");
    const ref = id ? principal.doc(id) : principal.doc();
    const reserva = db.collection("documentos_clientes_integro").doc(documentoNormalizado);
    const existente = id ? await ref.get() : null;
    if (id && !existente.exists) erro("not-found", "Cliente ÍNTEGRO não encontrado.");
    if (planoId) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(planoId)) erro("invalid-argument", "Plano inválido.");
      const plano = await db.collection("planos").doc(planoId).get();
      if (!plano.exists || (["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(upper(plano.data()?.status)) &&
          !(id && existente.data()?.planoId === planoId))) {
        erro("failed-precondition", "Plano comercial não encontrado ou inativo.");
      }
    }
    if (id && digits(existente.data()?.documento) !== documentoNormalizado) {
      erro("failed-precondition", "O documento de um cliente já cadastrado não pode ser alterado.");
    }
    const duplicado = await encontrarDocumento(documentoNormalizado, id);
    if (duplicado) erro("already-exists", "CPF/CNPJ já cadastrado na plataforma.");
    const atualizacao = {
      tipoPessoa, documento: formatoDocumento(documentoNormalizado), documentoNormalizado,
      nome, razaoSocial: nome, email, emailNormalizado: email, telefone,
      ...normalizarComplementosCliente(dados),
      atualizadoEm: agora(), atualizadoPorUid: autor.uid
    };
    atualizacao.planoId = planoId; // Permite desvincular plano explicitamente.
    if (id) {
      await db.runTransaction(async tx => {
        const [original, reservada] = await Promise.all([tx.get(ref), tx.get(reserva)]);
        if (!original.exists || digits(original.data().documento) !== documentoNormalizado) {
          erro("failed-precondition", "Cadastro alterado durante a edição.");
        }
        if (reservada.exists && reservada.data().clientePlataformaId !== id) {
          erro("already-exists", "Documento reservado por outra empresa.");
        }
        tx.set(ref, atualizacao, { merge: true });
        tx.set(legado.doc(id), atualizacao, { merge: true });
        tx.set(reserva, { clientePlataformaId: id, documentoNormalizado }, { merge: true });
        tx.create(db.collection("logs").doc(), {
          tipoAcao: "EDITAR_CLIENTE_INTEGRO", clientePlataformaId: id,
          usuarioId: autor.uid, usuarioAuthUid: autor.uid, detalhe: nome, criadoEm: agora()
        });
      });
      return { ok: true, id, criado: false };
    }
    const base = {
      ...atualizacao, status: "ATIVO", acessoLiberado: true,
      testeAtivo: false, ativo: true, criadoEm: agora(), criadoPorUid: autor.uid,
      ...(piloto ? { acessoLiberado: false, pilotoAtendimentoPendente: true, pilotoAtendimentoCriadorUid: autor.uid } : {})
    };
    await db.runTransaction(async tx => {
      if (piloto) await validarInterno(autor.uid, tx);
      const ocupada = await tx.get(reserva);
      if (ocupada.exists) erro("already-exists", "CPF/CNPJ já cadastrado na plataforma.");
      tx.create(ref, base);
      tx.create(legado.doc(ref.id), base);
      tx.create(reserva, { clientePlataformaId: ref.id, documentoNormalizado, criadoEm: agora() });
      tx.create(db.collection("logs").doc(), {
        tipoAcao: "CRIAR_CLIENTE_INTEGRO", clientePlataformaId: ref.id,
        usuarioId: autor.uid, usuarioAuthUid: autor.uid, detalhe: nome, criadoEm: agora()
      });
    });
    return { ok: true, id: ref.id, criado: true };
  }

  // A logo só pode ser vinculada por Master Global depois que o objeto existe
  // no bucket esperado. O cliente não escolhe URL externa nem escreve no Firestore.
  async function salvarLogoCliente(dados, contexto) {
    const autor = await autorGlobal(contexto);
    const id = txt(dados?.id);
    const logoStoragePath = txt(dados?.logoStoragePath);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) erro("invalid-argument", "Cliente ÍNTEGRO inválido.");
    const prefixo = "tenants/" + id + "/logos/";
    if (!logoStoragePath.startsWith(prefixo) ||
        !/^[A-Za-z0-9_-]{32}\.(png|jpg|webp)$/.test(logoStoragePath.slice(prefixo.length))) {
      erro("invalid-argument", "Caminho da logo não corresponde ao cliente.");
    }
    const ref = db.collection("clientes_integro").doc(id);
    const snap = await ref.get();
    if (!snap.exists) erro("not-found", "Cliente ÍNTEGRO não encontrado.");
    const bucket = admin.storage().bucket("integro-novo.firebasestorage.app");
    let metadata;
    try {
      [metadata] = await bucket.file(logoStoragePath).getMetadata();
    } catch (e) {
      if (e?.code === 404) erro("not-found", "Logo não encontrada no armazenamento.");
      erro("unavailable", "Não foi possível verificar o arquivo da logo.");
    }
    const mime = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" }[
      logoStoragePath.split(".").pop()];
    if (metadata?.contentType !== mime || Number(metadata.size) <= 0 ||
        Number(metadata.size) > 2 * 1024 * 1024 ||
        metadata?.metadata?.clientePlataformaId !== id) {
      erro("invalid-argument", "Arquivo da logo inválido para a empresa.");
    }
    await db.runTransaction(async tx => {
      const atual = await tx.get(ref);
      if (!atual.exists) erro("not-found", "Cliente não encontrado durante a atualização.");
      const patch = { logoStoragePath, logoAtualizadaEm: agora(), atualizadoPorUid: autor.uid };
      tx.set(ref, patch, { merge: true });
      tx.set(db.collection("clientes_plataforma").doc(id), patch, { merge: true });
      tx.create(db.collection("logs").doc(), {
        tipoAcao: "ATUALIZAR_LOGO_CLIENTE_INTEGRO", clientePlataformaId: id,
        usuarioId: autor.uid, usuarioAuthUid: autor.uid,
        detalhe: "Identidade visual atualizada", criadoEm: agora()
      });
    });
    return { ok: true, id, logoStoragePath };
  }

  async function usuariosDoTenant(id) {
    const q = await db.collection("usuarios").where("clientePlataformaId", "==", id).limit(351).get();
    if (q.docs.length > 350) erro("resource-exhausted", "Empresa com mais de 350 usuários: bloqueio exige operação em lotes. Nenhuma alteração realizada.");
    return q.docs;
  }
  async function sincronizarBloqueioUsuarios(tx, docs, id, bloqueada) {
    // As Rules já bloqueiam acessoLiberado=false. Preservamos o estado individual
    // anterior para não liberar usuário manualmente bloqueado após reativar empresa.
    const atuais = await Promise.all(docs.map(doc => tx.get(doc.ref)));
    atuais.forEach((snap, indice) => {
      if (!snap.exists || snap.data()?.clientePlataformaId !== id) return;
      const usuario = snap.data();
      if (["master_global", "usuario_integro"].includes(usuario.tipoUsuario)) {
        erro("failed-precondition", "Vínculo inválido: usuário da plataforma associado ao tenant.");
      }
      if (bloqueada) {
        tx.set(docs[indice].ref, {
          empresaBloqueada: true, acessoLiberado: false, status: "BLOQUEADO",
          ...(usuario.empresaBloqueada !== true ? {
            acessoAntesBloqueioPlataforma: usuario.acessoLiberado === true,
            statusAntesBloqueioPlataforma: usuario.status || "ATIVO"
          } : {})
        }, { merge: true });
      } else if (usuario.empresaBloqueada === true) {
        tx.set(docs[indice].ref, {
          empresaBloqueada: false,
          acessoLiberado: usuario.acessoAntesBloqueioPlataforma === true,
          status: usuario.statusAntesBloqueioPlataforma || "BLOQUEADO",
          acessoAntesBloqueioPlataforma: null,
          statusAntesBloqueioPlataforma: null
        }, { merge: true });
      }
    });
  }

  async function alterarAcesso(dados, contexto) {
    const autor = await autorGlobal(contexto);
    const id = txt(dados?.id);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) erro("invalid-argument", "Cliente inválido.");
    const liberado = dados?.liberado;
    if (typeof liberado !== "boolean") erro("invalid-argument", "Informe o estado de acesso.");
    const ref = db.collection("clientes_integro").doc(id);
    const usuarios = await usuariosDoTenant(id);
    await db.runTransaction(async tx => {
      const atual = await tx.get(ref);
      if (!atual.exists) erro("not-found", "Cliente não encontrado.");
      if (liberado && atual.data()?.testeAtivo === true && atual.data()?.dataFimTeste &&
          Date.parse(atual.data().dataFimTeste) <= Date.now()) {
        erro("failed-precondition", "Teste expirado. Ative novo teste antes de liberar a empresa.");
      }
      await sincronizarBloqueioUsuarios(tx, usuarios, id, !liberado);
      const patch = { acessoLiberado: liberado, status: liberado ? "ATIVO" : "BLOQUEADO",
        atualizadoEm: agora(), atualizadoPorUid: autor.uid };
      tx.set(ref, patch, { merge: true });
      tx.set(db.collection("clientes_plataforma").doc(id), patch, { merge: true });
      tx.create(db.collection("logs").doc(), {
        tipoAcao: liberado ? "LIBERAR_CLIENTE_INTEGRO" : "BLOQUEAR_CLIENTE_INTEGRO",
        clientePlataformaId: id, usuarioId: autor.uid, detalhe: id, criadoEm: agora()
      });
    });
    return { ok: true, id, liberado };
  }

  async function ativarTeste(dados, contexto) {
    const autor = await autorGlobal(contexto);
    const id = txt(dados?.id);
    const dias = Number(dados?.dias ?? 7);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || !Number.isInteger(dias) || dias < 1 || dias > 90) {
      erro("invalid-argument", "Cliente ou duração de teste inválida.");
    }
    const inicio = new Date(), fim = new Date(inicio.getTime() + dias * 86400000);
    const ref = db.collection("clientes_integro").doc(id);
    const usuarios = await usuariosDoTenant(id);
    await db.runTransaction(async tx => {
      const atual = await tx.get(ref);
      if (!atual.exists) erro("not-found", "Cliente não encontrado.");
      await sincronizarBloqueioUsuarios(tx, usuarios, id, false);
      const patch = { testeAtivo: true, dataInicioTeste: inicio.toISOString(), dataFimTeste: fim.toISOString(),
        dataFimTesteEm: admin.firestore.Timestamp.fromDate(fim),
        acessoLiberado: true, status: "ATIVO", atualizadoEm: agora(), atualizadoPorUid: autor.uid };
      tx.set(ref, patch, { merge: true });
      tx.set(db.collection("clientes_plataforma").doc(id), patch, { merge: true });
      tx.create(db.collection("logs").doc(), {
        tipoAcao: "ATIVAR_TESTE_CLIENTE_INTEGRO", clientePlataformaId: id,
        usuarioId: autor.uid, detalhe: String(dias) + " dias", criadoEm: agora()
      });
    });
    return { ok: true, id, dias, dataFimTeste: fim.toISOString() };
  }

  async function criarMasterLocal(dados, contexto, piloto = false) {
    const autor = piloto ? await autorPiloto(contexto) : await autorGlobal(contexto);
    const clienteId = txt(dados?.clienteId);
    const nome = txt(dados?.nome);
    const email = txt(dados?.email).toLowerCase();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(clienteId) || nome.length < 3 || nome.length > 180 ||
        !emailValido(email) || email.length > 254) erro("invalid-argument", "Empresa, nome ou e-mail inválido.");
    const clienteRef = db.collection("clientes_integro").doc(clienteId);
    const legadoRef = db.collection("clientes_plataforma").doc(clienteId);
    const [clienteSnap, legadoSnap] = await Promise.all([clienteRef.get(), legadoRef.get()]);
    if (!clienteSnap.exists) erro("not-found", "Cliente ÍNTEGRO não encontrado.");
    if (piloto) {
      exigirPilotoPendente(clienteSnap.data(), legadoSnap.data(), autor.uid);
      if (clienteSnap.data()?.masterLocalAuthUid) erro("already-exists", "O primeiro Master Local já foi criado.");
    } else if (!empresaLiberada(clienteSnap.data() || {}) ||
        (legadoSnap.exists && !empresaLiberada(legadoSnap.data() || {}))) {
      erro("failed-precondition", "Empresa bloqueada ou teste expirado. Libere o acesso antes de criar o Master Local.");
    }
    const usuarios = db.collection("usuarios");
    const [porEmail, porEmailLegado] = await Promise.all([
      usuarios.where("emailNormalizado", "==", email).limit(5).get(),
      usuarios.where("email", "==", email).limit(5).get()
    ]);
    const registros = [...porEmail.docs, ...porEmailLegado.docs];
    if (registros.some(doc => txt(doc.data()?.clientePlataformaId) !== clienteId)) {
      erro("already-exists", "E-mail vinculado a outra empresa.");
    }
    let authUser = null;
    try {
      authUser = await admin.auth().getUserByEmail(email);
    } catch (e) {
      if (e.code !== "auth/user-not-found") throw e;
    }
    if (authUser) {
      if (piloto) erro("already-exists", "E-mail já vinculado a uma conta.");
      const perfil = await usuarios.doc(authUser.uid).get();
      if (perfil.exists && perfil.data().clientePlataformaId === clienteId &&
          perfil.data().tipoUsuario === "master_local") {
        return { ok: true, authUid: authUser.uid, email, existente: true };
      }
      erro("already-exists", "Este e-mail já possui uma conta de acesso não vinculada a este Master Local.");
    }
    const conviteAnterior = registros.find(doc => doc.data()?.tipoUsuario === "master_local" &&
      doc.data()?.status === "CONVITE_PENDENTE");
    if (registros.length && (piloto || !conviteAnterior)) {
      erro("already-exists", "Já existe um usuário com este e-mail.");
    }
    const senha = crypto.randomBytes(36).toString("base64url") + "A9!";
    let novo = null;
    try {
      novo = await admin.auth().createUser({ email, displayName: nome, password: senha, emailVerified: false });
      const usuarioRef = usuarios.doc(novo.uid);
      await db.runTransaction(async tx => {
        if (piloto) await validarInterno(autor.uid, tx);
        const [empresaAtual, legadoAtual, perfilExistente] =
          await Promise.all([tx.get(clienteRef), tx.get(legadoRef), tx.get(usuarioRef)]);
        if (piloto) {
          exigirPilotoPendente(empresaAtual.data(), legadoAtual.data(), autor.uid);
          if (empresaAtual.data()?.masterLocalAuthUid || legadoAtual.data()?.masterLocalAuthUid)
            erro("already-exists", "O primeiro Master Local já foi criado.");
        } else if (!empresaAtual.exists || !empresaLiberada(empresaAtual.data() || {}) ||
            (legadoAtual.exists && !empresaLiberada(legadoAtual.data() || {}))) {
          erro("failed-precondition", "Empresa bloqueada ou teste expirado durante o provisionamento.");
        }
        if (perfilExistente.exists) erro("already-exists", "Usuário já cadastrado.");
        const empresaNome = txt(empresaAtual.data().nome || empresaAtual.data().razaoSocial);
        tx.create(usuarioRef, {
          authUid: novo.uid, nome, nomeCompleto: nome, email, emailNormalizado: email,
          tipoUsuario: "master_local", tipoUsuarioOficial: "master_local",
          perfilLegado: "master_local", cargoChave: "master_local", cargoNome: "Master Local",
          clientePlataformaId: clienteId, clientePlataformaNome: empresaNome, empresaNome,
          status: "ATIVO", acessoLiberado: false, ativo: true, empresaBloqueada: false, convitePendente: false,
          provisionamentoAuth: "PROVISIONADO", trocaSenhaObrigatoria: true, criadoPorUid: autor.uid, criadoEm: agora()
        });
        if (!empresaAtual.data().masterLocalAuthUid) {
          tx.set(clienteRef, { masterLocalAuthUid: novo.uid, masterLocalId: novo.uid, atualizadoEm: agora() }, { merge: true });
          tx.set(db.collection("clientes_plataforma").doc(clienteId),
            { masterLocalAuthUid: novo.uid, masterLocalId: novo.uid }, { merge: true });
        }
        if (conviteAnterior && conviteAnterior.id !== novo.uid) {
          tx.set(conviteAnterior.ref, {
            status: "PROVISIONADO", acessoLiberado: false, convitePendente: false,
            provisionadoComoUid: novo.uid, provisionamentoAuth: "PROVISIONADO", atualizadoEm: agora()
          }, { merge: true });
        }
        tx.create(db.collection("logs").doc(), {
          tipoAcao: "CRIAR_MASTER_LOCAL", clientePlataformaId: clienteId,
          usuarioId: autor.uid, usuarioAuthUid: autor.uid, usuarioAlvoUid: novo.uid,
          usuarioAlvoEmail: email, criadoEm: agora()
        });
      });
      return { ok: true, authUid: novo.uid, email, existente: false, senhaProvisoria: senha };
    } catch (e) {
      if (novo?.uid) {
        try {
          // Em resposta ambígua da rede, a transação pode ter sido confirmada.
          // Nunca apagar Auth de um Master Local já persistido.
          const confirmado = await usuarios.doc(novo.uid).get();
          if (confirmado.exists && confirmado.data()?.clientePlataformaId === clienteId &&
              confirmado.data()?.authUid === novo.uid) {
            return { ok: true, authUid: novo.uid, email, existente: false, senhaProvisoria: senha };
          }
          await admin.auth().deleteUser(novo.uid);
        } catch (rollback) {
          console.error("[MASTER GLOBAL] Falha ao reconciliar Auth após erro no Firestore.", rollback);
        }
      }
      throw e;
    }
  }

  return { salvarCliente, salvarLogoCliente, consultarDocumento, alterarAcesso, ativarTeste, criarMasterLocal, documentoValido,
    salvarPermissaoAtendimentoPiloto, consultarPermissaoAtendimentoPiloto, listarAtendimentoPiloto, ativarPrimeiroTestePiloto,
    salvarClientePiloto: (dados, contexto) => salvarCliente(dados, contexto, true),
    criarMasterLocalPiloto: (dados, contexto) => criarMasterLocal(dados, contexto, true) };
}

module.exports = { criarOnboardingMasterGlobal };
