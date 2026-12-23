(function (global) {
  "use strict";
  if (global.__INTEGRO_DATA_RUNTIME_INSTALLED__ && global.IntegroDataRuntime) return;
  global.__INTEGRO_DATA_RUNTIME_INSTALLED__ = true;

  const cache = new Map();
  const pendentes = new Map();
  const consultasEmCurso = new Map();
  const listeners = new Map();
  const assinaturas = new Map();
  const metricas = {
    consultas: 0,
    consultasCache: 0,
    consultasDeduplicadas: 0,
    prefetches: 0,
    interacoes: [],
    documentosRecebidos: 0,
    listenersAbertos: 0,
    listenersEncerrados: 0,
    erros: 0,
    porColecao: Object.create(null)
  };

  let telaAtiva = "";

  function agora() { return Date.now(); }
  function texto(valor) { return String(valor ?? "").trim(); }
  function docData(doc) { return { id: doc.id, ...doc.data() }; }
  let geracaoSessao = 0;
  function uidAutenticado() {
    return texto(global.firebase?.auth?.()?.currentUser?.uid);
  }
  function identidadeConsulta() {
    const uid = uidAutenticado();
    return uid ? JSON.stringify([uid, tenantAtual()]) : "";
  }
  function contextoValido(identidade, geracao) {
    return !!identidade && geracao === geracaoSessao && identidadeConsulta() === identidade;
  }
  function verificarContexto(identidade, geracao) {
    if (contextoValido(identidade, geracao)) return;
    const erro = new Error("Consulta descartada: sessão ou empresa alterada.");
    erro.name = "AbortError";
    erro.code = "data-runtime/contexto-alterado";
    throw erro;
  }
  function chavePrivada(identidade, consulta, alias = "") {
    return JSON.stringify({ identidade, consulta, alias: texto(alias) });
  }

  function tenantAtual() {
    const usuario = global.State?.getUsuario?.() || global.usuarioLogado || global.currentUserData || {};
    return texto(global.State?.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
  }

  function registrarColecao(colecao, campo, quantidade = 0) {
    const chave = texto(colecao) || "desconhecida";
    metricas.porColecao[chave] ||= { consultas: 0, documentos: 0, listeners: 0, erros: 0 };
    metricas.porColecao[chave][campo] = Number(metricas.porColecao[chave][campo] || 0) + Number(quantidade || 0);
  }

  function chaveConsulta({ colecao, tenantId, filtros = [], limite = 0, ordem = [] }) {
    return JSON.stringify({
      colecao: texto(colecao),
      tenantId: texto(tenantId),
      filtros: filtros.map(item => [texto(item?.[0]), texto(item?.[1]), item?.[2]]),
      limite: Number(limite || 0),
      ordem: ordem.map(item => [texto(item?.[0]), texto(item?.[1] || "asc")])
    });
  }

  function construirRef({ db, colecao, tenantId, filtros = [], limite = 0, ordem = [] }) {
    let ref = db.collection(colecao);
    if (tenantId) ref = ref.where("clientePlataformaId", "==", tenantId);
    filtros.forEach(([campo, operador = "==", valor]) => {
      if (!campo || valor === undefined || valor === null || valor === "") return;
      ref = ref.where(campo, operador, valor);
    });
    ordem.forEach(([campo, direcao = "asc"]) => {
      if (campo) ref = ref.orderBy(campo, direcao);
    });
    if (limite > 0) ref = ref.limit(limite);
    return ref;
  }

  async function consultarTenant(opcoes = {}) {
    const db = opcoes.db || global.db || global.firebase?.firestore?.();
    const colecao = texto(opcoes.colecao);
    const tenantId = texto(opcoes.tenantId || tenantAtual());
    const filtros = Array.isArray(opcoes.filtros) ? opcoes.filtros : [];
    const limite = Math.max(1, Number(opcoes.limite || 200));
    const ordem = Array.isArray(opcoes.ordem) ? opcoes.ordem : [];
    const cacheMs = Math.max(0, Number(opcoes.cacheMs || 0));
    const forcar = opcoes.forcar === true;
    if (!db || !colecao || !tenantId) return [];

    const identidade = identidadeConsulta();
    if (!identidade) return [];
    const geracao = geracaoSessao;
    const chave = chavePrivada(identidade, chaveConsulta({ colecao, tenantId, filtros, limite, ordem }), opcoes.chave);
    if (forcar) cache.delete(chave);
    const salvo = cache.get(chave);
    if (!forcar && cacheMs > 0 && salvo && salvo.expiraEm > agora()) {
      metricas.consultasCache++;
      return salvo.dados.map(item => ({ ...item }));
    }
    if (!forcar && pendentes.has(chave)) {
      metricas.consultasDeduplicadas++;
      return pendentes.get(chave);
    }

    // Registra a consulta antes do primeiro acesso assíncrono ao Firestore.
    const consulta = { chave, invalidada: false };
    const repetir = () => consultarTenant({ ...opcoes, forcar: false });
    const promessa = Promise.resolve().then(async () => {
      metricas.consultas++;
      registrarColecao(colecao, "consultas", 1);
      try {
        verificarContexto(identidade, geracao);
        if (consulta.invalidada) return repetir();
        const ref = construirRef({ db, colecao, tenantId, filtros, limite, ordem });
        const snap = await ref.get();
        verificarContexto(identidade, geracao);
        if (consulta.invalidada) return repetir();
        const dados = snap.docs.map(docData).filter(item => item.excluido !== true);
        metricas.documentosRecebidos += dados.length;
        registrarColecao(colecao, "documentos", dados.length);
        if (cacheMs > 0 && pendentes.get(chave) === promessa && identidadeConsulta() === identidade) {
          cache.set(chave, { dados, expiraEm: agora() + cacheMs, colecao, tenantId });
        }
        return dados.map(item => ({ ...item }));
      } catch (erro) {
        verificarContexto(identidade, geracao);
        if (consulta.invalidada) return repetir();
        metricas.erros++;
        registrarColecao(colecao, "erros", 1);
        throw erro;
      } finally {
        // Uma consulta antiga nunca deve remover a atualização forçada mais recente.
        consultasEmCurso.delete(promessa);
        if (pendentes.get(chave) === promessa) pendentes.delete(chave);
      }
    });
    consultasEmCurso.set(promessa, consulta);
    pendentes.set(chave, promessa);
    return promessa;
  }

  async function lerDocumento(opcoes = {}) {
    const db = opcoes.db || global.db || global.firebase?.firestore?.();
    const colecao = texto(opcoes.colecao);
    const id = texto(opcoes.id);
    const cacheMs = Math.max(0, Number(opcoes.cacheMs || 0));
    const identidade = identidadeConsulta();
    if (!identidade) return null;
    const geracao = geracaoSessao;
    const chave = chavePrivada(identidade, "doc:" + colecao + ":" + id, opcoes.chave);
    if (!db || !colecao || !id) return null;
    if (opcoes.forcar === true) cache.delete(chave);
    const salvo = cache.get(chave);
    if (opcoes.forcar !== true && cacheMs > 0 && salvo && salvo.expiraEm > agora()) {
      metricas.consultasCache++;
      return salvo.dados ? { ...salvo.dados } : null;
    }
    if (opcoes.forcar !== true && pendentes.has(chave)) {
      metricas.consultasDeduplicadas++;
      return pendentes.get(chave);
    }
    // Registra a consulta antes do primeiro acesso assíncrono ao Firestore.
    const consulta = { chave, invalidada: false };
    const repetir = () => lerDocumento({ ...opcoes, forcar: false });
    const promessa = Promise.resolve().then(async () => {
      metricas.consultas++;
      registrarColecao(colecao, "consultas", 1);
      try {
        verificarContexto(identidade, geracao);
        if (consulta.invalidada) return repetir();
        const snap = await db.collection(colecao).doc(id).get();
        verificarContexto(identidade, geracao);
        if (consulta.invalidada) return repetir();
        const dados = snap.exists ? docData(snap) : null;
        if (dados) {
          metricas.documentosRecebidos++;
          registrarColecao(colecao, "documentos", 1);
        }
        if (cacheMs > 0 && pendentes.get(chave) === promessa && identidadeConsulta() === identidade) {
          cache.set(chave, { dados, expiraEm: agora() + cacheMs, colecao });
        }
        return dados ? { ...dados } : null;
      } catch (erro) {
        verificarContexto(identidade, geracao);
        if (consulta.invalidada) return repetir();
        metricas.erros++;
        registrarColecao(colecao, "erros", 1);
        throw erro;
      } finally {
        // Uma consulta antiga nunca deve remover a atualização forçada mais recente.
        consultasEmCurso.delete(promessa);
        if (pendentes.get(chave) === promessa) pendentes.delete(chave);
      }
    });
    consultasEmCurso.set(promessa, consulta);
    pendentes.set(chave, promessa);
    return promessa;
  }

  function ouvir(opcoes = {}) {
    const db = opcoes.db || global.db || global.firebase?.firestore?.();
    const colecao = texto(opcoes.colecao);
    const tenantId = texto(opcoes.tenantId || tenantAtual());
    const filtros = Array.isArray(opcoes.filtros) ? opcoes.filtros : [];
    const limite = Math.max(1, Number(opcoes.limite || 200));
    const ordem = Array.isArray(opcoes.ordem) ? opcoes.ordem : [];
    const identidade = identidadeConsulta();
    if (!identidade) return () => {};
    const geracao = geracaoSessao;
    const assinatura = chavePrivada(identidade, chaveConsulta({ colecao, tenantId, filtros, limite, ordem }));
    const chaveExterna = texto(opcoes.chave || (opcoes.escopo || "global") + ":" + assinatura);
    const chave = chavePrivada(identidade, assinatura, chaveExterna);
    const escopo = texto(opcoes.escopo || "global");
    if (!db || !colecao || !tenantId || !chave || typeof opcoes.aoAtualizar !== "function") return () => {};

    const atual = listeners.get(chave);
    if (atual) return atual.parar;

    let grupo = assinaturas.get(assinatura);
    if (!grupo) {
      const ref = construirRef({ db, colecao, tenantId, filtros, limite, ordem });
      grupo = { ativo: true, assinatura, colecao, tenantId, inscritos: new Map(), unsubscribe: null, ultimoDados: null, ultimoSnapshot: null, criadoEm: agora() };
      grupo.unsubscribe = ref.onSnapshot(snapshot => {
        if (!grupo.ativo || !contextoValido(identidade, geracao)) return;
        const dados = snapshot.docs.map(docData).filter(item => item.excluido !== true);
        metricas.documentosRecebidos += dados.length;
        registrarColecao(colecao, "documentos", dados.length);
        grupo.ultimoDados = dados;
        grupo.ultimoSnapshot = snapshot;
        [...grupo.inscritos.values()].forEach(inscrito => {
          if (!grupo.ativo || !contextoValido(identidade, geracao) || !grupo.inscritos.has(inscrito.chave)) return;
          try { inscrito.aoAtualizar(dados.map(item => ({ ...item })), snapshot); }
          catch (erro) { console.warn("[ÍNTEGRO DataRuntime] Listener consumidor falhou.", erro); }
        });
      }, erro => {
        if (!grupo.ativo || !contextoValido(identidade, geracao)) return;
        metricas.erros++;
        registrarColecao(colecao, "erros", 1);
        [...grupo.inscritos.values()].forEach(inscrito => {
          if (!grupo.ativo || !contextoValido(identidade, geracao) || !grupo.inscritos.has(inscrito.chave)) return;
          try { inscrito.aoErro?.(erro); }
          catch (_) {}
        });
      });
      assinaturas.set(assinatura, grupo);
      metricas.listenersAbertos++;
      registrarColecao(colecao, "listeners", 1);
    }

    let encerrado = false;
    const parar = () => {
      if (encerrado) return;
      encerrado = true;
      listeners.delete(chave);
      const atualGrupo = assinaturas.get(assinatura);
      atualGrupo?.inscritos.delete(chave);
      if (atualGrupo && atualGrupo.inscritos.size === 0) {
        atualGrupo.ativo = false;
        try { atualGrupo.unsubscribe?.(); } catch (_) {}
        assinaturas.delete(assinatura);
        metricas.listenersEncerrados++;
        registrarColecao(colecao, "listeners", -1);
      }
    };

    grupo.inscritos.set(chave, { chave, escopo, colecao, tenantId, aoAtualizar: opcoes.aoAtualizar, aoErro: opcoes.aoErro, criadoEm: agora() });
    listeners.set(chave, { chave, chaveExterna, identidade, assinatura, escopo, colecao, tenantId, parar, criadoEm: agora() });
    if (grupo.ativo && contextoValido(identidade, geracao) && grupo.ultimoDados) {
      try { opcoes.aoAtualizar(grupo.ultimoDados.map(item => ({ ...item })), grupo.ultimoSnapshot); }
      catch (erro) { console.warn("[ÍNTEGRO DataRuntime] Listener consumidor falhou.", erro); }
    }
    return parar;
  }

  function parar(chave) {
    const id = texto(chave);
    if (listeners.has(id)) return listeners.get(id).parar();
    const identidade = identidadeConsulta();
    for (const item of listeners.values())
      if (item.identidade === identidade && item.chaveExterna === id) return item.parar();
  }
  function pararEscopo(escopo) {
    const alvo = texto(escopo);
    [...listeners.values()].filter(item => item.escopo === alvo).forEach(item => item.parar());
  }
  function pararTodos() { [...listeners.values()].forEach(item => item.parar()); }

  // O mesmo UID pode sair e entrar novamente; a geração distingue as sessões.
  function invalidarSessao() {
    geracaoSessao++;
    pararTodos();
    cache.clear();
    pendentes.clear();
    consultasEmCurso.clear();
  }

  function invalidar(prefixo = "") {
    const alvo = texto(prefixo);
    // A chave de consulta é JSON dentro de JSON. Filtros enviados por Cliente 360
    // devem ser comparados também na forma original, sem o escape da chave privada.
    const corresponde = chave => !alvo || chave.includes(alvo) || JSON.parse(chave).consulta.includes(alvo);
    [...cache.keys()].forEach(chave => { if (corresponde(chave)) cache.delete(chave); });
    // Uma confirmação de mutação também invalida leituras iniciadas anteriormente.
    // Não deduplicar uma leitura nova com a antiga, nem entregar seu saldo obsoleto.
    for (const [promessa, consulta] of consultasEmCurso) {
      if (!corresponde(consulta.chave)) continue;
      consulta.invalidada = true;
      if (pendentes.get(consulta.chave) === promessa) pendentes.delete(consulta.chave);
    }
  }

  function medirInteracao(nome, inicio = agora()) {
    const duracaoMs = Math.max(0, agora() - Number(inicio || agora()));
    metricas.interacoes.push({ nome: texto(nome) || "interacao", duracaoMs, em: agora() });
    if (metricas.interacoes.length > 60) metricas.interacoes.splice(0, metricas.interacoes.length - 60);
    return duracaoMs;
  }

  function prefetch(opcoes = {}) {
    metricas.prefetches++;
    return consultarTenant({ cacheMs: 45000, ...opcoes }).catch(erro => {
      metricas.erros++;
      return [];
    });
  }

  function diagnostico() {
    return {
      ...metricas,
      telaAtiva,
      cacheEntradas: cache.size,
      consultasPendentes: pendentes.size,
      listenersAtivos: listeners.size,
      assinaturasAtivas: assinaturas.size,
      listeners: [...listeners.values()].map(({ chave, assinatura, escopo, colecao, tenantId, criadoEm }) => ({ chave, assinatura, escopo, colecao, tenantId, criadoEm })),
      assinaturas: [...assinaturas.values()].map(({ assinatura, colecao, tenantId, inscritos, criadoEm }) => ({ assinatura, colecao, tenantId, consumidores: inscritos.size, criadoEm })),
      porColecao: JSON.parse(JSON.stringify(metricas.porColecao))
    };
  }

  function definirTelaAtiva(tela) {
    const anterior = telaAtiva;
    telaAtiva = texto(tela);
    if (anterior && anterior !== telaAtiva) pararEscopo(`tela:${anterior}`);
  }

  document.addEventListener("integro-tela-alterada", evento => definirTelaAtiva(evento.detail?.tela || ""));
  document.addEventListener("usuario-validado", () => invalidar("doc:usuarios:"));
  global.addEventListener?.("beforeunload", pararTodos);
  let ultimoUid = texto(global.firebase?.auth?.()?.currentUser?.uid);
  global.firebase?.auth?.()?.onAuthStateChanged?.(usuario => {
    const uid = texto(usuario?.uid);
    if (uid !== ultimoUid || !usuario) {
      invalidarSessao();
    }
    ultimoUid = uid;
  });

  const api = Object.freeze({
    consultarTenant,
    prefetch,
    lerDocumento,
    ouvir,
    parar,
    pararEscopo,
    pararTodos,
    invalidar,
    invalidarSessao,
    diagnostico,
    medirInteracao,
    definirTelaAtiva,
    get telaAtiva() { return telaAtiva; }
  });

  global.IntegroDataRuntime = api;
  global.IntegroPerformance = Object.freeze({ diagnostico, limparCache: () => invalidar(), pararListeners: pararTodos });
})(window);








