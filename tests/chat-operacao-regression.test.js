"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function chatUi(options = {}) {
  const listeners = new Map(), timers = [], messageListeners = [], revokedUrls = [];
  const panel = {
    style: { display: options.active === false ? "none" : "block" },
    hidden: false,
    classList: { contains: () => false }
  };
  const root = {
    dataset: {}, innerHTML: "", querySelector: () => null
  };
  const list = { innerHTML: "", contains: () => true, onclick: null };
  const status = { textContent: "" };
  const ids = {
    integroChatRoot: root, [options.panelId || "chatAuditorPanel"]: panel,
    chatConversas: list, chatStatus: status
  };
  const document = {
    head: { appendChild() {} },
    createElement: () => ({ id: "", rel: "", href: "" }),
    getElementById: id => ids[id] || null,
    querySelectorAll: () => [],
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    }
  };
  const session = { uid: options.uid || "", tenant: options.tenant || "" };
  const counts = { subscribe: 0, unsub: 0, contacts: 0, direct: 0, presence: 0 };
  const service = {
    usuarioId: () => session.uid,
    tenantAtual: () => session.tenant,
    assinarConversas(callback) {
      counts.subscribe++;
      if (Array.isArray(options.conversations)) callback(options.conversations);
      return () => { counts.unsub++; };
    },
    listarUsuariosDisponiveis: async () => {
      counts.contacts++;
      return options.contacts || [];
    },
    iniciarPresenca: () => { counts.presence++; return () => {}; },
    statusPresencaEfetivo: () => "OFFLINE",
    podeCriarGrupo: () => false,
    podeEnviar: () => options.canSend !== false,
    obterDiagnosticoUsuarios: () => ({}),
    criarOuObterConversaDireta: async () => { counts.direct++; return { id: "conv-user2" }; },
    assinarMensagens: (id, callback, onError) => { messageListeners.push({ id, callback, onError }); return () => {}; },
    marcarComoLida: async () => { if (options.readFailure) throw new Error("Falha ao marcar leitura"); },
    enviarMensagem: async (...args) => { counts.sent = (counts.sent || 0) + 1; return options.send?.(...args); },
    enviarImagem: async (...args) => options.send?.(...args)
  };
  const win = {
    IntegroChatService: service,
    addEventListener() {}, innerHeight: 720,
    matchMedia: () => ({ matches: false }),
    notificarIntegro() {}
  };
  vm.runInNewContext(source("js/chat-ui.js"), {
    window: win, document, console, URL: { createObjectURL: () => "blob:foto", revokeObjectURL: url => revokedUrls.push(url) }, setTimeout: callback => { timers.push(callback); }
  });
  const emit = name => (listeners.get(name) || []).forEach(handler => handler({ detail: { tela: name } }));
  const flush = () => {
    const batch = timers.splice(0);
    batch.forEach(fn => fn());
  };
  return { win, root, panel, list, counts, session, ids, emit, flush, messageListeners, revokedUrls };
}

test("chat abre campo, envio e anexos no perfil Auditor sem #chatInterno", async () => {
  const app = chatUi({ panelId: "chatAuditorPanel", uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  for (const id of ["chatTexto", "chatEnviar", "chatAnexar", "chatImagemInput"])
    assert.match(app.root.innerHTML, new RegExp('id="' + id + '"'));
  assert.equal(app.counts.contacts, 1);
});

test("chat abre compositor no perfil Captador sem #chatInterno", async () => {
  const app = chatUi({ panelId: "telaChatCaptador", uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  assert.match(app.root.innerHTML, /onsubmit="IntegroChatUI\.enviar\(event\)"/);
  assert.match(app.root.innerHTML, /id="chatAnexar"/);
  assert.equal(app.counts.contacts, 1);
});

test("chat não instala assinatura vazia antes do login e recomeça depois da validação", () => {
  const app = chatUi({ active: false });
  app.emit("DOMContentLoaded");
  app.flush();
  assert.equal(app.counts.subscribe, 0);
  app.session.uid = "user-a";
  app.session.tenant = "tenant-a";
  app.emit("usuario-validado");
  app.flush();
  assert.equal(app.counts.subscribe, 1);
  app.emit("usuario-validado");
  app.flush();
  assert.equal(app.counts.subscribe, 1, "não duplicar listener para o mesmo usuário");
});

test("chat encerra a assinatura antiga ao trocar empresa", () => {
  const app = chatUi({ active: false, uid: "user-a", tenant: "tenant-a" });
  app.emit("usuario-validado");
  app.flush();
  app.session.tenant = "tenant-b";
  app.emit("usuario-validado");
  app.flush();
  assert.equal(app.counts.subscribe, 2);
  assert.equal(app.counts.unsub, 1);
});

test("botões de contatos usam delegação, sem interpolar IDs no JavaScript", async () => {
  const app = chatUi({
    panelId: "chatAuditorPanel", uid: "user-a", tenant: "tenant-a",
    contacts: [{ id: "user-2", authUid: "user-2", nome: "Contato Teste" }]
  });
  await app.win.IntegroChatUI.atualizar();
  assert.match(app.list.innerHTML, /data-chat-contato-id="user-2"/);
  assert.doesNotMatch(app.list.innerHTML, /onclick="IntegroChatUI\.abrirDiretaPorId/);
  assert.equal(typeof app.list.onclick, "function");
  app.list.onclick({ target: { closest: () => ({ dataset: { chatContatoId: "user-2" } }) } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.counts.direct, 1);
});

test("CSS móvel inclui paineis do Auditor e Captador na navegação ativa", () => {
  const css = source("css/integro-chat-mobile.css");
  assert.match(css, /#chatAuditorPanel\[style\*="display: block"\]/);
  assert.match(css, /#telaChatCaptador\[style\*="display: block"\]/);
  assert.match(css, /conversa-aberta \.integro-chat-form/);
  assert.match(css, /:has\(\.integro-chat-unified\)\{\s*transform:none!important/);
  assert.match(css, /\.integro-chat-mensagens\{\s*flex:1 1 0!important;min-height:0!important/);
  assert.match(css, /width:100vw!important;max-width:none!important/);
});

function chatService(conversation) {
  class FakeFile {}
  const file = new FakeFile();
  Object.assign(file, { type: "image/png", size: 1024, name: "imagem.png" });
  let uploads = 0, savedMessage = null, savedPath = "";
  const snapshot = { exists: true, data: () => conversation };
  const doc = {
    get: async () => snapshot,
    collection: () => ({
      doc: id => ({ id: id || "msg-photo-id" })
    })
  };
  const database = {
    collection: () => ({ doc: () => doc }),
    runTransaction: async callback => callback({
      get: async () => snapshot,
      set: (ref, payload) => { savedMessage = { id: ref.id, payload }; },
      update() {}
    })
  };
  const firebase = {
    auth: () => ({ currentUser: { uid: "user-a" } }),
    firestore: () => database,
    storage: () => ({
      ref: () => ({
        child: path => {
          savedPath = path;
          return {
            put: async () => { uploads++; },
            getDownloadURL: async () => "https://example.test/imagem.png",
            delete: async () => {}
          };
        }
      })
    })
  };
  firebase.firestore.FieldValue = {
    serverTimestamp: () => "TS",
    increment: value => ({ increment: value })
  };
  const win = {
    firebase,
    db: database,
    State: {
      getUsuario: () => ({ authUid: "user-a", tipoUsuario: "vendedor", status: "ATIVO", acessoLiberado: true }),
      getTenantId: () => "tenant-a"
    }
  };
  vm.runInNewContext(source("js/services/chat-service.js"), {
    window: win, document: {}, firebase, File: FakeFile, console,
    setInterval: () => 1, clearInterval() {}, setTimeout, Date, Intl
  });
  return {
    service: win.IntegroChatService, file,
    get uploads() { return uploads; },
    get message() { return savedMessage; },
    get path() { return savedPath; }
  };
}

test("anexo não sobe ao Storage quando conversa não pertence ao tenant", async () => {
  const app = chatService({
    clientePlataformaId: "tenant-b", participantesIds: ["user-a", "user-b"], historicoModo: "COMUM"
  });
  await assert.rejects(app.service.enviarImagem("conv-a", app.file), /Sem permissão/);
  assert.equal(app.uploads, 0);
});

test("foto enviada usa o mesmo ID no caminho Storage e no documento da mensagem", async () => {
  const app = chatService({
    clientePlataformaId: "tenant-a", participantesIds: ["user-a", "user-b"], historicoModo: "COMUM"
  });
  const id = await app.service.enviarImagem("conv-a", app.file, "Legenda");
  assert.equal(id, "msg-photo-id");
  assert.equal(app.uploads, 1);
  assert.match(app.path, /\/msg-photo-id\/imagem\.png$/);
  assert.equal(app.message.id, id);
  assert.equal(app.message.payload.imagemPath, app.path);
  assert.equal(app.message.payload.texto, "Legenda");
});


function chatGuard(options = {}) {
  let role = "supervisor";
  const calls = [];
  let gruposCriados = 0, leiturasConfirmadas = 0;
  const service = {
    podeCriarGrupo: () => true,
    criarGrupo: async () => { gruposCriados++; return { id: "grupo-1" }; },
    assinarMensagens: () => () => {},
    marcarComoLida: async () => { leiturasConfirmadas++; }
  };
  const firebase = {
    auth: () => ({ currentUser: { uid: "user-a" } }),
    functions: () => ({}),
    app: () => ({
      functions: () => ({
        httpsCallable: name => async data => {
          calls.push({ name, data });
          if (options.stateFailure) throw new Error("Falha na confirmação de leitura");
          return { data: { ok: true } };
        }
      })
    })
  };
  const query = {
    orderBy() { return this; },
    limit() { return this; },
    async get() {
      if (options.queryFailure) throw new Error("Falha ao consultar mensagens");
      return { docs: [{ id: "mensagem-1", data: () => ({ remetenteId: "user-b" }) }] };
    }
  };
  const win = {
    db: { collection: () => ({ doc: () => ({ collection: () => query }) }) },
    IntegroChatService: service, firebase,
    State: { getUsuario: () => ({ tipoUsuario: role }) }
  };
  vm.runInNewContext(source("js/services/chat-v27-guard.js"), {
    window: win, document: { addEventListener() {} },
    console, setTimeout: () => {}, firebase
  });
  win.IntegroChatV27Guard.install();
  return {
    win, service, calls,
    setRole: value => { role = value; },
    get gruposCriados() { return gruposCriados; },
    get leiturasConfirmadas() { return leiturasConfirmadas; }
  };
}

test("Novo grupo não aparece para Supervisor se a criação é vetada pela proteção V27", async () => {
  const app = chatGuard();
  assert.equal(app.service.podeCriarGrupo(), false);
  await assert.rejects(app.service.criarGrupo({ nome: "Sem acesso" }), /Master Local/);
  assert.equal(app.gruposCriados, 0);
  app.setRole("gerente");
  assert.equal(app.service.podeCriarGrupo(), true);
  await app.service.criarGrupo({ nome: "Grupo permitido" });
  assert.equal(app.gruposCriados, 1);
});

test("confirmações de mensagens ignoram recebimentos já registrados para este usuário", async () => {
  const app = chatGuard();
  const guard = app.win.IntegroChatV27Guard;
  const message = {
    id: "mensagem-1", remetenteId: "user-b",
    status: "ENTREGUE", entregueParaAuthUids: ["user-a"],
    lidaPorAuthUids: ["user-a"]
  };
  const entregue = await guard.updateMessagesState("conv-1", [message], "ENTREGUE");
  const lida = await guard.updateMessagesState("conv-1", [message], "LIDA");
  assert.equal(entregue.atualizadas, 0);
  assert.equal(lida.atualizadas, 0);
  assert.equal(app.calls.length, 0, "não disparar Cloud Function em cada atualização já confirmada");
  await guard.updateMessagesState("conv-1", [{ ...message, lidaPorAuthUids: [] }], "LIDA");
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].name, "atualizarEstadoMensagensChatV27");
});


test("chat acompanha as mensagens mais recentes e preserva ordem cronológica na tela", () => {
  const service = source("js/services/chat-service.js");
  assert.match(service, /orderBy\("criadoEm", "desc"\)\.limit\(180\)/);
  assert.match(service, /filter\(item => !item\.expiraEm \|\| millis\(item\.expiraEm\) > agora\)\.reverse\(\)/);
});

test("marcar conversa como lida atualiza apenas o contador do usuário atual", () => {
  const service = source("js/services/chat-service.js");
  assert.match(service, /\[\`naoLidasPorUsuario\.\$\{atual\}\`\]: 0/);
  assert.doesNotMatch(service, /naoLidasPorUsuario:\s*\{\s*\[atual\]: 0\s*\}/);
});

test("compositor bloqueia reenvio enquanto uma mensagem está sendo processada", () => {
  const ui = source("js/chat-ui.js");
  assert.match(ui, /enviando:\s*false/);
  assert.match(ui, /if \(estado\.enviando\) return/);
  assert.match(ui, /estado\.enviando = true/);
  assert.match(ui, /estado\.enviando = false/);
});


test("chat remonta textarea, envio e anexo quando a navegação remove o DOM mantendo chatReady", async () => {
  const app = chatUi({ panelId: "chatInterno", uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  assert.match(app.root.innerHTML, /id="chatTexto"/);
  app.root.dataset.chatReady = "1";
  app.root.innerHTML = "";
  await app.win.IntegroChatUI.atualizar();
  for (const id of ["chatTexto", "chatEnviar", "chatAnexar", "chatImagemInput"])
    assert.match(app.root.innerHTML, new RegExp('id="' + id + '"'));
  assert.equal(app.counts.presence, 1, "restauração visual não reinicia escuta de presença");
});

test("falha ao marcar conversa como lida não impede a conversa e o compositor de abrir", async () => {
  const app = chatUi({
    panelId: "chatInterno", uid: "user-a", tenant: "tenant-a", readFailure: true,
    conversations: [{
      id: "conv-autorizada", tipo: "EQUIPE", equipeId: "equipe-a",
      participantesIds: ["user-a","user-b"], naoLidasPorUsuario: { "user-a": 2 }
    }]
  });
  await app.win.IntegroChatUI.atualizar();
  await assert.doesNotReject(app.win.IntegroChatUI.selecionar("conv-autorizada"));
  assert.match(app.root.innerHTML, /id="chatTexto"/);
  assert.match(app.root.innerHTML, /id="chatEnviar"/);
  assert.match(app.list.innerHTML, /integro-chat-conversa active unread/,
    "falha ao confirmar leitura não pode zerar o contador exibido no chat");
  assert.match(app.list.innerHTML, /integro-chat-unread-badge/);
});

test("chat respeita perfil somente leitura inclusive se o submit for invocado diretamente", async () => {
  const app = chatUi({ panelId: "chatAuditorPanel", uid: "user-a", tenant: "tenant-a", canSend: false });
  app.ids.chatTexto = { value: "Mensagem não autorizada", disabled: false, placeholder: "", style: {}, focus() {} };
  app.ids.chatEnviar = { disabled: false };
  app.ids.chatAnexar = { disabled: false };
  app.ids.chatEmoji = { disabled: false };
  await app.win.IntegroChatUI.atualizar();
  assert.equal(app.ids.chatTexto.disabled, true);
  assert.equal(app.ids.chatEnviar.disabled, true);
  assert.equal(app.ids.chatAnexar.disabled, true);
  assert.match(app.ids.chatTexto.placeholder, /somente leitura/);
  await app.win.IntegroChatUI.selecionar("conversa-a");
  await app.win.IntegroChatUI.enviar({ preventDefault() {} });
  assert.equal(app.counts.sent || 0, 0, "não enviar pela UI mesmo se submit for chamado programaticamente");
});

test("conversas de grupo legadas continuam aparecendo na lista, sem status offline falso", async () => {
  const app = chatUi({
    panelId: "chatInterno", uid: "user-a", tenant: "tenant-a",
    conversations: [{
      id: "grupo-legado", tipo: "GRUPO", grupoNome: "Equipe piloto",
      participantesIds: ["user-a","user-b"], ultimaMensagem: "Olá"
    }]
  });
  await app.win.IntegroChatUI.atualizar();
  assert.match(app.list.innerHTML, /data-chat-conversa-id="grupo-legado"/);
  assert.match(app.list.innerHTML, /Equipe piloto/);
  assert.match(app.list.innerHTML, /integro-presenca-dot grupo/);
});


test("recuperação de DOM do Chat descarta foto que ficou sem prévia", () => {
  const src=source("js/chat-ui.js");
  const from=src.indexOf("  function montarCompositorSeNecessario(");
  const until=src.indexOf("  function atualizarPermissaoCompositor(",from);
  assert.ok(from>=0&&until>from);
  assert.match(src.slice(from,until),/renderBase\(root\);[\s\S]*if \(estado\.arquivoImagem\) cancelarImagem\(\)/);
});

test("chat direto novo cria a conversa mesmo quando ainda não há leitura por participantes", async () => {
  const uid = "master-teste";
  const dest = {id:"gerente-teste",authUid:"gerente-teste",clientePlataformaId:"tenant-teste",tipoUsuario:"gerente"};
  const denied = () => Object.assign(new Error("Leitura não autorizada"),{code:"permission-denied"});
  const window = {
    firebase:{auth:()=>({currentUser:{uid}})},
    State:{getUsuario:()=>({tipoUsuario:"master_local",clientePlataformaId:"tenant-teste"}),getTenantId:()=>"tenant-teste"}
  };
  vm.runInNewContext(source("js/services/chat-service.js"),{window,console});
  const setup = (reads, setError) => {
    const calls = [];
    window.db = {collection:()=>({doc:()=>({
      get: async options => {calls.push(options.source);const value = reads.shift();if(value instanceof Error)throw value;return {exists:!!value,data:()=>value};},
      set: async data => {calls.push(data);if(setError)throw setError;}
    })})};
    return calls;
  };
  const calls = setup([denied()]);
  assert.ok((await window.IntegroChatService.criarOuObterConversaDireta(dest)).id);
  assert.equal(calls[0],"server");
  assert.deepEqual(Array.from(calls[1].participantesIds),["gerente-teste",uid]);

  const existente = {clientePlataformaId:"tenant-teste",participantesIds:[uid,dest.id],ultimaMensagem:"não sobrescrever"};
  const found = setup([existente]);
  assert.equal((await window.IntegroChatService.criarOuObterConversaDireta(dest)).ultimaMensagem,"não sobrescrever");
  assert.deepEqual(found,["server"]);

  const simultaneo = setup([denied(),existente],denied());
  assert.equal((await window.IntegroChatService.criarOuObterConversaDireta(dest)).ultimaMensagem,"não sobrescrever");
  assert.equal(simultaneo[2],"server");

  const indisponivel = setup([new Error("Sem conexão")]);
  await assert.rejects(window.IntegroChatService.criarOuObterConversaDireta(dest),/Sem conexão/);
  assert.deepEqual(indisponivel,["server"]);
});

function montarEditor(app) {
  app.ids.chatTexto = { value: "", disabled: false, style: {}, focus() {} };
  app.ids.chatEnviar = { disabled: false };
  app.ids.chatAnexar = { disabled: false };
  app.ids.chatEmoji = { disabled: false };
  app.ids.chatImagemInput = { value: "" };
  app.ids.chatImagemPreview = { hidden: true, innerHTML: "", dataset: {} };
  app.ids.chatMensagens = { innerHTML: "", scrollTop: 0, scrollHeight: 100, clientHeight: 100 };
  app.root.dataset.chatReady = "1";
  app.root.querySelector = selector => selector.startsWith("#") ? app.ids[selector.slice(1)] : null;
}

test("trocar conversa isola rascunho, remove anexo e limpa mensagens anteriores", async () => {
  const app = chatUi({ uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  app.ids.chatTexto.value = "Texto exclusivo de A";
  app.ids.chatMensagens.innerHTML = "Histórico privado de A";
  app.win.IntegroChatUI.selecionarImagem({ files: [{ type: "image/png", size: 10, name: "a.png" }] });
  await app.win.IntegroChatUI.selecionar("conv-b");
  assert.equal(app.ids.chatTexto.value, "");
  assert.equal(app.ids.chatImagemPreview.hidden, true);
  assert.doesNotMatch(app.ids.chatMensagens.innerHTML, /Histórico privado de A/);
  assert.deepEqual(app.revokedUrls, ["blob:foto"]);
  app.ids.chatTexto.value = "Texto exclusivo de B";
  await app.win.IntegroChatUI.selecionar("conv-a");
  assert.equal(app.ids.chatTexto.value, "Texto exclusivo de A");
});

test("listener cancelado não renderiza mensagens de outra conversa", async () => {
  const app = chatUi({ uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  const antigo = app.messageListeners.at(-1);
  await app.win.IntegroChatUI.selecionar("conv-b");
  const antes = app.ids.chatMensagens.innerHTML;
  antigo.callback([{ texto: "Mensagem de A", remetenteId: "user-b" }]);
  assert.equal(app.ids.chatMensagens.innerHTML, antes);
  antigo.onError(new Error("Erro atrasado em A"));
  assert.equal(app.ids.chatMensagens.innerHTML, antes);
});

test("conclusão do envio não apaga o rascunho de outra conversa", async () => {
  let concluir;
  const app = chatUi({ uid: "user-a", tenant: "tenant-a", send: () => new Promise(resolve => { concluir = resolve; }) });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  app.ids.chatTexto.value = "Mensagem enviada em A";
  const envio = app.win.IntegroChatUI.enviar({ preventDefault() {} });
  assert.equal(app.ids.chatTexto.disabled, true);
  await app.win.IntegroChatUI.selecionar("conv-b");
  app.ids.chatTexto.value = "Rascunho de B";
  concluir();
  await envio;
  assert.equal(app.ids.chatTexto.value, "Rascunho de B");
  await app.win.IntegroChatUI.selecionar("conv-a");
  assert.equal(app.ids.chatTexto.value, "", "mensagem já enviada não volta como rascunho");
});

test("falha de envio mantém o rascunho para retomar na conversa de origem", async () => {
  let rejeitar;
  const app = chatUi({ uid: "user-a", tenant: "tenant-a", send: () => new Promise((resolve, reject) => { rejeitar = reject; }) });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  app.ids.chatTexto.value = "Reenviar em A";
  const envio = app.win.IntegroChatUI.enviar({ preventDefault() {} });
  await app.win.IntegroChatUI.selecionar("conv-b");
  app.ids.chatTexto.value = "Continuar em B";
  rejeitar(new Error("Falha de rede"));
  await envio;
  assert.equal(app.ids.chatTexto.value, "Continuar em B");
  await app.win.IntegroChatUI.selecionar("conv-a");
  assert.equal(app.ids.chatTexto.value, "Reenviar em A");
});

test("trocar empresa descarta texto e rascunhos da sessão anterior", async () => {
  const app = chatUi({ uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  app.ids.chatTexto.value = "Rascunho confidencial";
  await app.win.IntegroChatUI.selecionar("conv-b");
  app.ids.chatTexto.value = "Outro rascunho";
  app.session.tenant = "tenant-b";
  app.emit("usuario-validado");
  app.flush();
  assert.equal(app.ids.chatTexto.value, "");
  await app.win.IntegroChatUI.selecionar("conv-a");
  assert.equal(app.ids.chatTexto.value, "");
});

for (const failure of ["queryFailure", "stateFailure"]) {
  test("leitura mantém contador quando falha " + failure, async () => {
    const app = chatGuard({ [failure]: true });
    await assert.rejects(app.service.marcarComoLida("conv-1"), /Falha/);
    assert.equal(app.leiturasConfirmadas, 0);
  });
}

test("leitura baixa o contador após confirmar as mensagens no servidor", async () => {
  const app = chatGuard();
  await app.service.marcarComoLida("conv-1");
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].data.estado, "LIDA");
  assert.equal(app.leiturasConfirmadas, 1);
});

test("reabrir a mesma conversa não reativa o listener da seleção anterior", async () => {
  const app = chatUi({ uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  const antigo = app.messageListeners.at(-1);
  await app.win.IntegroChatUI.selecionar("conv-b");
  await app.win.IntegroChatUI.selecionar("conv-a");
  const antes = app.ids.chatMensagens.innerHTML;
  antigo.callback([{ texto: "Snapshot ultrapassado", remetenteId: "user-b" }]);
  assert.equal(app.ids.chatMensagens.innerHTML, antes);
  app.messageListeners.at(-1).callback([{ texto: "Snapshot vigente", remetenteId: "user-b" }]);
  assert.match(app.ids.chatMensagens.innerHTML, /Snapshot vigente/);
});

test("encerrar detalhes descarta eventos pendentes da assinatura", async () => {
  const app = chatUi({ uid: "user-a", tenant: "tenant-a" });
  await app.win.IntegroChatUI.atualizar();
  montarEditor(app);
  await app.win.IntegroChatUI.selecionar("conv-a");
  const antigo = app.messageListeners.at(-1);
  app.win.IntegroChatUI.encerrarDetalhes();
  const antes = app.ids.chatMensagens.innerHTML;
  antigo.callback([{ texto: "Mensagem atrasada", remetenteId: "user-b" }]);
  assert.equal(app.ids.chatMensagens.innerHTML, antes);
});

// A fiscalização de sessão usa o mesmo guard empregado nas callables.
// Nenhum ref.set solto existe neste mock: toda escrita deve passar pelo tx.
function backendTransacionalChatConfig() {
  const { criarProtecaoSessao } = require("../functions/session-authorization");
  const { criarChatV27 } = require("../functions/v27-chat");
  const { criarConfiguracoesV27 } = require("../functions/v27-config");
  const uid = "gestor-a", tenant = "tenant-a";
  const rows = new Map([
    ["usuarios/"+uid, {authUid:uid,tenantId:tenant,clientePlataformaId:tenant,tipoUsuario:"master_local",acessoLiberado:true,status:"ATIVO"}],
    ["sessoes_usuarios/"+uid, {uid,clientePlataformaId:tenant,sessionId:"sid-atual",expiresAtMs:Date.now()+60000}],
    ["configuracoes_empresas/"+tenant,{clientePlataformaId:tenant,chat:{modoExclusao:"APAGAR_PARA_TODOS"},dashboard:{periodoPadrao:"HOJE"}}],
    ["configuracoes_empresas/tenant-b",{clientePlataformaId:"tenant-b",dashboard:{periodoPadrao:"MES_ATUAL"}}],
    ["conversas/chat-a",{clientePlataformaId:tenant,participantesIds:[uid,"colega","terceiro"]}],
    ["conversas/chat-a/mensagens/m1",{clientePlataformaId:tenant,remetenteId:"colega",status:"ENVIADA",texto:"Mensagem fictícia",entregueParaAuthUids:["terceiro"],lidaPorAuthUids:["terceiro"]}],
    ["conversas/chat-a/mensagens/m2",{clientePlataformaId:tenant,remetenteId:"colega",status:"EXCLUIDA",excluida:true,texto:"Mensagem apagada"}],
    ["conversas/chat-a/mensagens/fora",{clientePlataformaId:"tenant-b",remetenteId:"colega",texto:"Nunca alterar"}],
  ]);
  const writes = [];
  const app={rows,writes,beforeTx:null};
  function ref(path){return {path,id:path.split("/").at(-1),get:async()=>snapshot(path),collection:col=>({doc:id=>ref(path+"/"+col+"/"+id)})};}
  function snapshot(path){const data=structuredClone(rows.get(path));return {exists:data!==undefined,id:path.split("/").at(-1),ref:ref(path),data:()=>data};}
  const db={
    collection:col=>({doc:id=>ref(col+"/"+id)}),
    runTransaction:async fn=>{
      const before=app.beforeTx;app.beforeTx=null;before?.();
      const pending=[];
      const result=await fn({
        get:async r=>{assert.equal(pending.length,0,"leitura deve ocorrer antes da escrita");return snapshot(r.path);},
        set:(r,patch,{merge})=>{assert.equal(merge,true);pending.push([r.path,patch]);}
      });
      for(const [path,patch] of pending){
        const old=rows.get(path)||{}, next={...old};
        for(const [k,v] of Object.entries(patch)){
          next[k]=v?.arrayUnion ? [...new Set([...(old[k]||[]),v.arrayUnion])] : v;
        }
        rows.set(path,next);writes.push(path);
      }
      return result;
    }
  };
  class HttpsError extends Error{constructor(code,msg,details){super(msg);this.code=code;this.details=details;}}
  const functions={https:{HttpsError}},admin={firestore:{FieldValue:{serverTimestamp:()=>null,arrayUnion:value=>({arrayUnion:value})}}};
  const guard=criarProtecaoSessao({db,functions});
  const chat=criarChatV27({db:guard.db,functions,admin});
  const config=criarConfiguracoesV27({db:guard.db,functions,admin});
  const ctx={auth:{uid,token:{integroSessionId:"sid-atual"}}};
  return Object.assign(app,{chat,config,guard,ctx,uid,tenant});
}

test("Chat: sessão revogada na fronteira transacional não confirma leitura nem exclusão",async()=>{
  for(const nome of ["atualizarEstadoMensagens","excluirMensagem"]){
    const app=backendTransacionalChatConfig();
    const executar=app.guard.protect(app.chat[nome]);
    app.beforeTx=()=>{app.rows.get("sessoes_usuarios/"+app.uid).encerrada=true;};
    await assert.rejects(executar({conversaId:"chat-a",estado:"LIDA",mensagemIds:["m1"],mensagemId:"m1"},app.ctx),{code:"permission-denied"});
    assert.deepEqual(app.writes,[]);
  }
});

test("Chat: revalida participante e empresa da mensagem dentro da transação",async()=>{
  const app=backendTransacionalChatConfig();
  const ler=app.guard.protect(app.chat.atualizarEstadoMensagens);
  const excluir=app.guard.protect(app.chat.excluirMensagem);
  app.beforeTx=()=>{app.rows.get("conversas/chat-a").participantesIds=["colega","terceiro"];};
  await assert.rejects(ler({conversaId:"chat-a",estado:"LIDA",mensagemIds:["m1"]},app.ctx),{code:"permission-denied"});
  app.rows.get("conversas/chat-a").participantesIds.push(app.uid);
  await assert.rejects(excluir({conversaId:"chat-a",mensagemId:"fora"},app.ctx),{code:"permission-denied"});
  assert.deepEqual(app.writes,[]);
  const resultado=await ler({conversaId:"chat-a",estado:"LIDA",mensagemIds:["m1","m2","fora"]},app.ctx);
  assert.equal(resultado.atualizadas,1);
  assert.equal(app.rows.get("conversas/chat-a/mensagens/m1").status,"LIDA");
  assert.equal(app.rows.get("conversas/chat-a/mensagens/m2").status,"EXCLUIDA");
  assert.equal(app.rows.get("conversas/chat-a/mensagens/fora").texto,"Nunca alterar");
  assert.deepEqual(app.rows.get("conversas/chat-a/mensagens/m1").lidaPorAuthUids.sort(),[app.uid,"terceiro"].sort());
  assert.equal((await excluir({conversaId:"chat-a",mensagemId:"m1"},app.ctx)).modo,"APAGAR_PARA_TODOS");
  assert.equal(app.rows.get("conversas/chat-a/mensagens/m1").status,"EXCLUIDA");
  assert.equal((await ler({conversaId:"chat-a",estado:"LIDA",mensagemIds:["m1"]},app.ctx)).atualizadas,0);
});

test("Configurações: revogação de sessão ou cargo entre verificações impede ambas as gravações",async()=>{
  for(const metodo of ["salvar","salvarDestinosRecebimento"]){
    for(const mutar of [
      app=>{app.rows.get("sessoes_usuarios/"+app.uid).encerrada=true;},
      app=>{app.rows.get("usuarios/"+app.uid).tipoUsuario="auditor";}
    ]){
      const app=backendTransacionalChatConfig();
      app.beforeTx=()=>mutar(app);
      const executar=app.guard.protect(app.config[metodo]);
      const data={config:{dashboard:{periodoPadrao:"7_DIAS"}},clientePlataformaId:app.tenant,
        destinos:{recebimentoNormal:"CAIXA_VENDEDOR",recuperacao:"CAIXA_RECUPERACAO"}};
      await assert.rejects(executar(data,app.ctx),{code:"permission-denied"});
      assert.deepEqual(app.writes,[]);
    }
  }
});

test("Configurações: sessão válida salva somente na empresa atual e preserva campos independentes",async()=>{
  const app=backendTransacionalChatConfig();
  const salvar=app.guard.protect(app.config.salvar);
  const destinos=app.guard.protect(app.config.salvarDestinosRecebimento);
  await salvar({config:{dashboard:{periodoPadrao:"7_DIAS"}}},app.ctx);
  await destinos({clientePlataformaId:app.tenant,destinos:{recebimentoNormal:"CAIXA_VENDEDOR",recuperacao:"CAIXA_RECUPERACAO"}},app.ctx);
  assert.equal(app.rows.get("configuracoes_empresas/"+app.tenant).dashboard.periodoPadrao,"7_DIAS");
  assert.equal(app.rows.get("configuracoes_empresas/"+app.tenant).chat.modoExclusao,"APAGAR_PARA_TODOS");
  assert.equal(app.rows.get("configuracoes_empresas/tenant-b").dashboard.periodoPadrao,"MES_ATUAL");
  assert.deepEqual(app.writes,["configuracoes_empresas/"+app.tenant,"configuracoes_empresas/"+app.tenant]);
});

test("voltar da conversa deixa o rascunho no contato correto e ignora mensagens antigas", async()=>{
  const app=chatUi({panelId:"chatInterno",uid:"user-a",tenant:"tenant-a",conversations:[
    {id:"conv-a",tipo:"GRUPO",grupoNome:"A"},{id:"conv-b",tipo:"GRUPO",grupoNome:"B"}
  ]});
  const shell={style:{setProperty(){}},classList:{add(){},remove(){}},querySelector:()=>null,querySelectorAll:()=>[]};
  const input={value:"",style:{},focus(){},blur(){},scrollHeight:44};
  app.ids.chatTexto=input;
  app.ids.chatMensagens={innerHTML:"",scrollTop:0,scrollHeight:0};
  app.root.querySelector=sel=>sel===".integro-chat"?shell:null;
  await app.win.IntegroChatUI.atualizar();
  await app.win.IntegroChatUI.selecionar("conv-a");
  const old=app.messageListeners.at(-1);
  input.value="Rascunho A";
  app.win.IntegroChatUI.voltarConversas();
  assert.equal(input.value,"");
  await app.win.IntegroChatUI.selecionar("conv-b");
  assert.equal(input.value,"");
  const before=app.ids.chatMensagens.innerHTML;
  old.callback([{id:"old",texto:"Mensagem atrasada"}]);
  assert.equal(app.ids.chatMensagens.innerHTML,before);
  app.win.IntegroChatUI.voltarConversas();
  await app.win.IntegroChatUI.selecionar("conv-a");
  assert.equal(input.value,"Rascunho A");
  assert.match(app.root.innerHTML,/class="integro-chat-page-head"><h2>Chat<\/h2>/);
  assert.match(app.root.innerHTML,/aria-label="Voltar às conversas"/);
});

test("duas entradas simultâneas no chat usam uma consulta de contatos; sair cancela apresentação tardia", async()=>{
 const app=chatUi({uid:"user-a",tenant:"tenant-a"});
 let terminar;
 app.win.IntegroChatService.listarUsuariosDisponiveis=()=>{app.counts.contacts++;return new Promise(resolve=>terminar=resolve)};
 const p1=app.win.IntegroChatUI.atualizar(),p2=app.win.IntegroChatUI.atualizar();
 assert.equal(app.counts.contacts,1,"clique + evento não duplicam consulta");
 app.panel.style.display="none";
 app.emit("integro-tela-alterada");
 terminar([]);
 await Promise.all([p1,p2]);
 assert.equal(app.counts.presence,0,"não abre presença quando resposta chega fora da tela");
 app.panel.style.display="block";
 const p3=app.win.IntegroChatUI.atualizar();
 assert.equal(app.counts.contacts,2,"nova abertura atualiza contatos do servidor");
 terminar([]);
 await p3;
 assert.equal(app.counts.presence,1);
});
