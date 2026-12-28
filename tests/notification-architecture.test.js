const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildNotification } = require('../functions/notification-core');

function read(file){ return fs.readFileSync(path.join(__dirname,'..',file),'utf8'); }

test('notification core requires canonical recipient and tenant', () => {
  assert.throws(() => buildNotification({ tenantId:'t1', eventoId:'e1' }), /destinatarioAuthUid/);
  assert.throws(() => buildNotification({ destinatarioAuthUid:'u1', eventoId:'e1' }), /tenantId/);
});

test('notification core builds deterministic idempotent recipient-scoped id', () => {
  const fixed = () => ({ server:true });
  const a = buildNotification({ tenantId:'t1', destinatarioAuthUid:'gustavo-auth', tipo:'LEAD_ATRIBUIDO', eventoId:'atr-1' }, fixed);
  const b = buildNotification({ tenantId:'t1', destinatarioAuthUid:'gustavo-auth', tipo:'LEAD_ATRIBUIDO', eventoId:'atr-1' }, fixed);
  const c = buildNotification({ tenantId:'t1', destinatarioAuthUid:'joao-auth', tipo:'LEAD_ATRIBUIDO', eventoId:'atr-1' }, fixed);
  assert.equal(a.id,b.id);
  assert.notEqual(a.id,c.id);
  assert.equal(a.data.destinatarioAuthUid,'gustavo-auth');
  assert.equal(a.data.idempotencyKey,'LEAD_ATRIBUIDO:atr-1:gustavo-auth');
});

test('frontend notification service queries only canonical auth uid', () => {
  const source = read('js/services/notification-service.js');
  assert.match(source,/where\("destinatarioAuthUid", "==", uid\)/);
  assert.doesNotMatch(source,/where\("vendedorId", "==", uid\)/);
  assert.match(source,/destinatarioAuthUid !== uid/);
});

test('single notification center overrides legacy entry points and uses V27 drawer toggle', () => {
  const source = read('js/modules/notification-center.js');
  assert.match(source,/global\.carregarNotificacoes =/);
  assert.match(source,/global\.abrirGavetaNotificacoesVendedor = toggle/);
  assert.match(source,/global\.abrirGavetaNotificacoesMaster = toggle/);
  assert.match(source,/global\.abrirNotificacoes = toggle/);
  assert.match(source,/data-filter="LIXEIRA"/);
  assert.match(source,/event\.key === "Escape"/);
});

test('lead notifications emit through centralized notification service when available', () => {
  const source = read('js/services/indicacoes-service.js');
  assert.match(source,/window\.IntegroNotifications\?\.emit/);
  assert.match(source,/categoria: "CLIENTES"/);
  assert.match(source,/entidadeTipo: "LEAD"/);
  assert.match(source,/ABRIR_DRAWER/);
});

test('movement result notifications carry canonical route and idempotency', () => {
  const source = read('js/services/financial-operations.js');
  assert.match(source,/categoria: "MOVIMENTACOES"/);
  assert.match(source,/idempotencyKey:/);
  assert.match(source,/rota: \{ tela:"movimentacoes"/);
});

test('firestore rules protect immutable notification routing fields', () => {
  const source = read('firestore.rules');
  const own=source.slice(source.indexOf("function canUpdateOwnNotificacao()"),source.indexOf("function canDiscardOwnNotificacao()"));
  const discard=source.slice(source.indexOf("function canDiscardOwnNotificacao()"),source.indexOf("allow read: if canReadNotificacao"));
  const ownFields=JSON.parse(own.match(/alterados\.hasOnly\(\s*(\[[\s\S]*?\])\s*\)/)[1]);
  const discardFields=JSON.parse(discard.match(/affectedKeys\(\)\.hasOnly\(\s*(\[[\s\S]*?\])\s*\)/)[1]);
  assert.deepEqual(ownFields,["lida","status","excluido","excluida","visualizadaEmTexto","lidaEm","lidaPor","excluidaEm","excluidaEmTexto","excluidaPor","atualizadoEm","atualizadoEmTexto"]);
  assert.deepEqual(discardFields,["descartadaDefinitivamente","descartadaEm","descartadaPor","excluida","excluidaEm"]);
  for(const field of ["destinatarioAuthUid","idempotencyKey","rota","entidadeId","eventoId","clientePlataformaId"])
    assert.ok(!ownFields.includes(field)&&!discardFields.includes(field),field+" deve permanecer imutável nas ações do destinatário.");
});

test('authenticated pages keep loading the centralized notification stack', () => {
  const pages=['vendedor.html','master-local.html','supervisor.html','financeiro.html','auditor.html','captador.html','master-global.html'];
  for (const page of pages){
    const source=read(page);
    assert.match(source,/notification-store\.js\?/);
    assert.match(source,/notification-service\.js\?/);
    assert.match(source,/notification-center\.js\?/);
  }
});


test("notificações modernas roteiam leads e mantêm centro com lixeira", () => {
  const router = read("js/routers/notification-router.js");
  const service = read("js/services/notification-service.js");
  const center = read("js/modules/notification-center.js");
  assert.match(router, /openLead/);
  assert.match(router, /type\.includes\("LEAD"\)/);
  assert.match(service, /destinatarioAuthUid/);
  assert.match(service, /routeFor/);
  assert.match(center, /LIXEIRA/);
  assert.match(center, /data-notification-count/);
});


test("menu unificado prioriza a central moderna e não exibe notificações fictícias", () => {
  const nav = read("js/unified-navigation.js");
  const master = read("master-local.html");
  assert.match(nav, /IntegroNotificationCenter\?\.toggle/);
  assert.match(nav, /typeof global\.abrirNotificacoes === "function"/);
  assert.doesNotMatch(master, /id:\x27n1\x27,titulo:\x27Solicitação pendente\x27/);
  assert.doesNotMatch(master, /id:\x27n2\x27,titulo:\x27Caixa atualizado\x27/);
  assert.match(master, /function getNotificacoesUsuario\(\)[\s\S]*return filtradas;/);
});


test("sino do Master Local abre a gaveta uma única vez mesmo com fallback legado", () => {
  const vm = require("node:vm");
  const master = read("master-local.html");
  const source = read("js/modules/notification-center.js");
  assert.doesNotMatch(master, /id="integroNotificationButton"/);
  const navigation = read("js/unified-navigation.js");
  assert.match(navigation, /if \(typeof global\.IntegroNotificationCenter\?\.toggle === "function"\) return global\.IntegroNotificationCenter\.toggle\(\)/);
  const start = source.indexOf("  function toggle() {");
  const end = source.indexOf("\n  function install() {", start);
  assert.ok(start >= 0 && end > start, "toggle deve continuar exportado pela central");
  const actualToggle = source.slice(start, end);
  let visible = false;
  let openCalls = 0;
  let closeCalls = 0;
  let legacyCalls = 0;
  const context = {
    document: { getElementById: () => ({ get hidden() { return !visible; } }) },
    ensureDom() {},
    open() { visible = true; openCalls++; },
    close() { visible = false; closeCalls++; }
  };
  vm.runInNewContext(actualToggle + "\nthis.toggleFromSource = toggle;", context);
  const service = { toggle: context.toggleFromSource };
  const legacy = () => { legacyCalls++; return context.toggleFromSource(); };
  const handleClick = () => service.toggle?.() ?? legacy();
  assert.equal(handleClick(), true);
  assert.equal(visible, true, "um clique abre a gaveta");
  assert.equal(openCalls, 1);
  assert.equal(closeCalls, 0, "fallback não fecha a gaveta imediatamente");
  assert.equal(legacyCalls, 0);
  assert.equal(handleClick(), true);
  assert.equal(visible, false, "o clique seguinte fecha a gaveta");
  assert.equal(openCalls, 1);
  assert.equal(closeCalls, 1);
  assert.equal(legacyCalls, 0);
});


test("backend separa notificações de tenants diferentes e mantém chave idempotente", async () => {
  const { persistNotification } = require("../functions/notification-core");
  const docs = new Map();
  const database = { collection(name) {
    assert.equal(name, "notificacoes");
    return { doc(id) { return {
      async get() { return { exists: docs.has(id), data: () => docs.get(id) }; },
      async create(data) {
        if (docs.has(id)) { const error = new Error("ALREADY_EXISTS"); error.code = 6; throw error; }
        docs.set(id, { ...data });
      }
    }; } };
  } };
  const event = { destinatarioAuthUid: "auth-comum", tipo: "LEAD_ATRIBUIDO", eventoId: "mesmo-evento" };
  const a = await persistNotification(database, { ...event, tenantId: "empresa-a" });
  const b = await persistNotification(database, { ...event, tenantId: "empresa-b" });
  const repeat = await persistNotification(database, { ...event, tenantId: "empresa-a" });
  assert.notEqual(a.id, b.id);
  assert.equal(a.created, true);
  assert.equal(b.created, true);
  assert.equal(repeat.created, false);
  assert.equal(repeat.id, a.id);
  assert.equal(docs.size, 2);
  assert.equal(docs.get(a.id).clientePlataformaId, "empresa-a");
  assert.equal(docs.get(b.id).clientePlataformaId, "empresa-b");
});

test("backend respeita documento legado sem duplicar o evento da mesma empresa", async () => {
  const { buildNotification, persistNotification, safeId } = require("../functions/notification-core");
  const event = { tenantId: "empresa-a", destinatarioAuthUid: "auth-a", tipo: "LEAD_ATRIBUIDO", eventoId: "atr-1" };
  const data = buildNotification(event).data;
  const legacyId = safeId(`notif_${data.idempotencyKey}`);
  const docs = new Map([[legacyId, { ...data, lida: true }]]);
  const database = { collection: () => ({ doc: id => ({
    get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
    create: async value => { if (docs.has(id)) throw Error("sobrescrita"); docs.set(id, value); }
  }) }) };
  const result = await persistNotification(database, event);
  assert.equal(result.id, legacyId);
  assert.equal(result.created, false);
  assert.equal(docs.size, 1);
  assert.equal(docs.get(legacyId).lida, true);
  const other = await persistNotification(database, { ...event, tenantId: "empresa-b" });
  assert.equal(other.created, true);
  assert.notEqual(other.id, legacyId);
  assert.equal(docs.get(legacyId).clientePlataformaId, "empresa-a");
});

test("backend preserva leitura na corrida de gravacoes concorrentes", async () => {
  const { persistNotification } = require("../functions/notification-core");
  const docs = new Map();
  const database = { collection: () => ({ doc: id => ({
    get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
    create: async value => {
      if (docs.has(id)) {
        const error = new Error("ALREADY_EXISTS"); error.code = 6; throw error;
      }
      docs.set(id, { ...value, lida: true });
    }
  }) }) };
  const event = { tenantId: "empresa-a", destinatarioAuthUid: "u1", tipo: "LEAD_ATRIBUIDO", eventoId: "evento" };
  const [first, second] = await Promise.all([persistNotification(database, event), persistNotification(database, event)]);
  assert.equal([first.created, second.created].filter(Boolean).length, 1);
  assert.equal(first.id, second.id);
  assert.equal(docs.size, 1);
  assert.equal(docs.get(first.id).lida, true);
});

test("backend nao sobrescreve colisao de ID com identidade divergente", async () => {
  const { buildNotification, persistNotification } = require("../functions/notification-core");
  const input = { tenantId: "empresa-a", destinatarioAuthUid: "u1", tipo: "LEAD_ATRIBUIDO", eventoId: "a1" };
  const id = buildNotification(input).id;
  const docs = new Map([[id, { clientePlataformaId: "empresa-b", destinatarioAuthUid: "u2", idempotencyKey: "OUTRA" }]]);
  const database = { collection: () => ({ doc: key => ({
    get: async () => ({ exists: docs.has(key), data: () => docs.get(key) }),
    create: async () => { throw Error("escrita nao pode ocorrer"); }
  }) }) };
  await assert.rejects(persistNotification(database, input), /Conflito de identificador/);
  assert.equal(docs.get(id).clientePlataformaId, "empresa-b");
});


test("gaveta descarta seleção antiga ao trocar tenant ou perder notificações", () => {
  const vm = require("node:vm");
  const source = read("js/modules/notification-center.js");
  const start = source.indexOf("  function syncSelectionScope(state) {");
  const end = source.indexOf("\n  function render() {", start);
  assert.ok(start >= 0 && end > start);
  assert.match(source, /syncSelectionScope\(state\);/);

  const client = { authUid: "auth-a", tenantId: "empresa-a" };
  const sandbox = {
    scopeKey: () => JSON.stringify([client.authUid, client.tenantId]),
    visibleItems: state => state.items,
    feedback() {},
    selectionScope: "", selected: new Set(), filter: "LIDAS", search: "", category: "",
    refreshRequest: null, batchRequest: null, openingRequest: null, savedScrollTop: 87, Set
  };
  vm.runInNewContext(source.slice(start, end) + "\nthis.sync = syncSelectionScope;", sandbox);
  sandbox.sync({ items: [{ id: "notificacao-igual" }], trashItems: [] });
  sandbox.selected.add("notificacao-igual");
  sandbox.selected.add("id-obsoleto");
  sandbox.sync({ items: [{ id: "notificacao-igual" }], trashItems: [] });
  assert.equal(sandbox.selected.has("notificacao-igual"), true);
  assert.equal(sandbox.selected.has("id-obsoleto"), false);

  // O mesmo ID pode existir em empresas diferentes: mesmo assim não pode
  // reutilizar a seleção anterior para executar ações em lote.
  client.tenantId = "empresa-b";
  sandbox.selected.add("notificacao-igual");
  sandbox.filter = "NAO_LIDAS";
  sandbox.search = "ainda da empresa A";
  sandbox.category = "CAIXA";
  sandbox.batchRequest = { scope: sandbox.selectionScope };
  sandbox.savedScrollTop = 132;
  sandbox.sync({ items: [{ id: "notificacao-igual" }], trashItems: [] });
  assert.equal(sandbox.selected.size, 0);
  assert.equal(sandbox.filter, "TODAS");
  assert.equal(sandbox.search, "");
  assert.equal(sandbox.category, "");
  assert.equal(sandbox.batchRequest, null);
  assert.equal(sandbox.savedScrollTop, 0);

  sandbox.selected.add("notificacao-igual");
  client.authUid = "auth-b";
  sandbox.sync({ items: [{ id: "notificacao-igual" }], trashItems: [] });
  assert.equal(sandbox.selected.size, 0);
});

test("lote de notificações interrompe os próximos envios após a troca de empresa", async () => {
  const vm = require("node:vm");
  const source = read("js/modules/notification-center.js");
  const start = source.indexOf("  async function bulk(action) {");
  const end = source.indexOf("\n  async function refresh()", start);
  const pending = [{ id: "a", lida: false }, { id: "b", lida: false }];
  const calls = [];
  const messages = [];
  let tenant = "empresa-a";
  let finishFirst;
  const sandbox = {
    global: { IntegroNotifications: { markRead(id) {
      calls.push(id);
      return new Promise(resolve => { finishFirst = resolve; });
    } } },
    actions: { read: "markRead" },
    snapshot: () => ({ items: pending }),
    syncSelectionScope() {},
    visibleItems: state => state.items,
    isRead: item => item.lida,
    canUseTrash: () => true,
    scopeKey: () => tenant,
    render() {},
    feedback: msg => messages.push(msg),
    selectionScope: tenant, filter: "TODAS", batchRequest: null,
    selected: new Set(pending.map(item => item.id))
  };
  vm.runInNewContext(source.slice(start, end) + "\nthis.run = bulk;", sandbox);
  const wait = sandbox.run("read");
  assert.deepEqual(calls, ["a"]);
  tenant = "empresa-b";
  finishFirst(true);
  await wait;
  assert.deepEqual(calls, ["a"]);
  assert.equal(messages.length, 1, "o resultado do lote anterior não aparece na nova sessão");
  assert.equal(sandbox.batchRequest, null);
});


function setupLeadNotificationsV27({
  actorTenant = "empresa-a", leadTenant = "empresa-a", actorUid = "captador-a",
  role = "captador", currentStatus = "ATRIBUIDA"
} = {}) {
  const { criarNotificacoesLeadV27 } = require("../functions/v27-lead-notifications");
  const users = new Map([
    ["captador-a", { authUid: "captador-a", tipoUsuario: role, clientePlataformaId: actorTenant, acessoLiberado: true }],
    ["vendedor-a", { authUid: "vendedor-a", tipoUsuario: "vendedor", clientePlataformaId: "empresa-a", acessoLiberado: true }],
    ["estranho-a", { authUid: "estranho-a", tipoUsuario: "vendedor", clientePlataformaId: "empresa-a", acessoLiberado: true }]
  ]);
  const leads = new Map([["lead-1", {
    clientePlataformaId: leadTenant,
    indicadoPorAuthUid: "captador-a",
    vendedorAuthUid: "vendedor-a",
    nomeClienteSnapshot: "Cliente Teste",
    clienteOperacionalId: "cliente-1",
    statusIndicacao: currentStatus,
    dataAtribuicao: "2026-11-06T18:00:00",
    atualizadoEmTexto: "2026-11-06T18:05:00"
  }]]);
  const notices = new Map();
  const tables = { usuarios: users, indicacoes: leads, notificacoes: notices };
  const db = {
    collection(name) {
      const table = tables[name];
      assert.ok(table, "coleção permitida: " + name);
      return {
        doc(id) {
          return {
            id,
            async get() { return { id, exists: table.has(id), data: () => table.get(id) }; },
            async create(data) {
              if (table.has(id)) { const error = new Error("ALREADY_EXISTS"); error.code = 6; throw error; }
              table.set(id, { ...data });
            }
          };
        },
        where(field, op, uid) {
          assert.equal(name, "usuarios");
          assert.equal(field, "authUid");
          assert.equal(op, "==");
          return { limit: () => ({
            get: async () => ({
              docs: [...users.entries()].filter(([, row]) => row.authUid === uid)
                .map(([id, row]) => ({ id, data: () => row }))
            })
          }) };
        }
      };
    }
  };
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const service = criarNotificacoesLeadV27({
    db, functions: { https: { HttpsError } },
    admin: { firestore: { FieldValue: { serverTimestamp: () => "STAMP" } } }
  });
  return {
    service, users, leads, notices,
    context: { auth: { uid: actorUid } }
  };
}

test("callable exige sessão autenticada e não aceita empresas ou destinatários falsificados", async () => {
  const source = read("functions/index.js");
  assert.match(source, /exports\.emitirNotificacaoLeadV27\s*=/);
  assert.match(source, /protegerSessao\(notificacoesLeadV27\.emitir\)/);
  const a = setupLeadNotificationsV27();
  await assert.rejects(a.service.emitir({ indicacaoId: "lead-1", tipo: "NOVO_LEAD" }, {}), { code: "unauthenticated" });
  await assert.rejects(a.service.emitir({
    indicacaoId: "lead-1", tipo: "NOVO_LEAD", destinatarioAuthUid: "estranho-a"
  }, a.context), { code: "permission-denied" });
  assert.equal(a.notices.size, 0);
  const b = setupLeadNotificationsV27({ actorTenant: "empresa-b" });
  await assert.rejects(b.service.emitir({ indicacaoId: "lead-1", tipo: "NOVO_LEAD" }, b.context),
    { code: "permission-denied" });
  assert.equal(b.notices.size, 0);
});

test("callable cria somente aviso de vendedor realmente atribuído e mantém idempotência", async () => {
  const a = setupLeadNotificationsV27();
  const input = { indicacaoId: "lead-1", tipo: "NOVO_LEAD", destinatarioAuthUid: "vendedor-a" };
  const created = await a.service.emitir(input, a.context);
  assert.equal(created.created, true);
  assert.equal(a.notices.size, 1);
  const first = a.notices.get(created.id);
  assert.equal(first.clientePlataformaId, "empresa-a");
  assert.equal(first.destinatarioAuthUid, "vendedor-a");
  assert.equal(first.rota.indicacaoId, "lead-1");
  assert.equal(first.rota.acao, "ABRIR_DRAWER");
  first.lida = true;
  const repeat = await a.service.emitir(input, a.context);
  assert.equal(repeat.created, false);
  assert.equal(repeat.id, created.id);
  assert.equal(a.notices.size, 1);
  assert.equal(a.notices.get(created.id).lida, true);
});

test("callable bloqueia outros vendedores, destinatários de outra empresa e status falso", async () => {
  const a = setupLeadNotificationsV27();
  await assert.rejects(a.service.emitir({ indicacaoId: "lead-1", tipo: "NOVO_LEAD" },
    { auth: { uid: "estranho-a" } }), { code: "permission-denied" });
  await assert.rejects(a.service.emitir({ indicacaoId: "lead-1", tipo: "LEAD_RECUSADA" },
    a.context), { code: "failed-precondition" });
  await assert.rejects(a.service.emitir({ indicacaoId: "lead-1", tipo: "INVENTAR_NOTIFICACAO" },
    a.context), { code: "invalid-argument" });
  a.users.get("vendedor-a").clientePlataformaId = "empresa-b";
  await assert.rejects(a.service.emitir({ indicacaoId: "lead-1", tipo: "NOVO_LEAD" },
    a.context), { code: "permission-denied" });
  assert.equal(a.notices.size, 0);
});

test("status de lead notifica apenas o criador canônico após mudança persistida", async () => {
  const a = setupLeadNotificationsV27({ actorUid: "vendedor-a", currentStatus: "EM_ATENDIMENTO" });
  const created = await a.service.emitir({ indicacaoId: "lead-1", tipo: "LEAD_EM_ATENDIMENTO" }, a.context);
  assert.equal(created.created, true);
  const data = a.notices.get(created.id);
  assert.equal(data.destinatarioAuthUid, "captador-a");
  assert.equal(data.tipo, "LEAD_EM_ATENDIMENTO");
  assert.equal(data.tenantId, "empresa-a");
  assert.ok(data.mensagem.includes("Cliente Teste"));
  a.leads.get("lead-1").statusIndicacao = "RECUSADA";
  await assert.rejects(a.service.emitir({ indicacaoId: "lead-1", tipo: "LEAD_EM_ATENDIMENTO" },
    a.context), { code: "failed-precondition" });
});

test('aviso de venda só confirma a abertura da solicitação específica', async () => {
  const vm = require('node:vm');
  const calls = [];
  let opened = false;
  const window = {
    trocarTela: screen => calls.push(screen),
    IntegroCentralGestao: {
      render: () => true,
      openRequest: async id => { calls.push(id); return opened; },
      openView: name => calls.push(name)
    }
  };
  vm.runInNewContext(read('js/routers/notification-router.js'), {window, document:{querySelector:()=>null}});
  const router = window.IntegroNotificationRouter;
  const route = id => ({tipo:'SOLICITACAO_VENDA', rota:{acao:'APROVACOES', entidadeId:id}});
  assert.equal(await router.open(route('venda-indisponivel')), false);
  assert.deepEqual(calls.splice(0), ['dashboard','venda-indisponivel']);
  opened = true;
  assert.equal(await router.open(route('venda-alvo')), true);
  assert.deepEqual(calls.splice(0), ['dashboard','venda-alvo']);
  assert.equal(await router.open(route('')), false);
  assert.deepEqual(calls.splice(0), []);
  window.IntegroCentralGestao.render = () => false;
  assert.equal(await router.open(route('venda-alvo')), false);
  assert.deepEqual(calls.splice(0), ['dashboard']);
  assert.equal(await router.open({rota:{acao:'APROVACOES'}}),true);
  assert.deepEqual(calls,['dashboard','approvals']);
});

test("lembrete de Recuperação abre o caso e só confirma leitura quando a tela abre",async()=>{
  const vm=require("node:vm");
  const calls=[];
  let opened=false;
  const window={IntegroRecuperacaoCredito:{abrirDaNotificacao:async(id,aba)=>{
    calls.push([id,aba]);return opened;
  }}};
  vm.runInNewContext(read("js/routers/notification-router.js"),{window});
  const notice={entidadeTipo:"RECUPERACAO_CREDITO",rota:{tela:"clientes",acao:"ABRIR_CASO_RECUPERACAO",entidadeId:"caso-1",aba:"acordo"}};
  assert.equal(await window.IntegroNotificationRouter.open(notice),false);
  opened=true;
  assert.equal(await window.IntegroNotificationRouter.open(notice),true);
  assert.deepEqual(calls,[["caso-1","acordo"],["caso-1","acordo"]]);
});

test("notificação de compromisso não abre Controle Financeiro sem permissão explícita",async()=>{
  const vm=require("node:vm");let opened=0;
  const window={usuarioLogado:{tipoUsuario:"financeiro",permissoes:{}},IntegroNavegacaoUnificada:{abrirPorId:()=>opened++}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","js/routers/notification-router.js"),"utf8"),{window,document:{querySelector:()=>null}});
  const notice={rota:{tela:"financeiro",entidadeId:"conta"},entidadeTipo:"CONTA_FINANCEIRA"};
  assert.equal(await window.IntegroNotificationRouter.open(notice),false);assert.equal(opened,0);
  window.usuarioLogado={tipoUsuario:"vendedor",usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true}}};
  await window.IntegroNotificationRouter.open(notice);assert.equal(opened,1);
  window.usuarioLogado.permissoesUsuario.controleFinanceiro.ver=false;
  assert.equal(await window.IntegroNotificationRouter.open(notice),false);assert.equal(opened,1);
});

test("som de notificação respeita primeira carga, duplicatas e silenciamento sem popup",()=>{
  const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),handlers={},seen=[],plays=[];
  let listener,muted=false,popups=0;
  const query={where(){return this;},orderBy(){return this;},limit(){return this;},onSnapshot(options,fn){assert.equal(options.includeMetadataChanges,true);listener=fn;return ()=>{};}};
  const audio={state:"running",currentTime:0,destination:{},createOscillator(){return {frequency:{setValueAtTime(){}},connect(){},start(){plays.push(1);},stop(){},disconnect(){}};},createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};}};
  const user={authUid:"qa",clientePlataformaId:"tenant",tipoUsuario:"master_local"};
  const context=vm.createContext({document:{addEventListener:(type,fn)=>handlers[type]=fn},usuarioLogado:user,db:{collection:()=>query},AudioContext:function(){return audio;},IntegroNotificationStore:{set:items=>seen.push(items),clear(){}},notificarIntegro:()=>popups++,console});
  context.window=context;vm.runInContext(fs.readFileSync(path.join(__dirname,"../js/services/notification-service.js"),"utf8"),context);
  context.IntegroNotifications.subscribe();handlers.pointerdown();
  const doc=id=>({id,data:()=>({clientePlataformaId:"tenant",destinatarioAuthUid:"qa",titulo:"Aviso",lida:false})});
  const send=ids=>listener({metadata:{fromCache:false},docs:ids.map(doc),docChanges:()=>ids.map(id=>({type:"added",doc:doc(id)}))});
  send(["old"]);assert.equal(plays.length,0);
  send(["old","new"]);assert.equal(plays.length,1);
  send(["new"]);assert.equal(plays.length,1);
  user.notificacoesSilenciadas=true;send(["another"]);assert.equal(plays.length,1);
  assert.equal(popups,0);
});

test("índice aditivo corresponde às consultas canonicas de lista e listener",()=>{
  const manifest=JSON.parse(read("firestore.indexes.json"));
  const index=manifest.indexes.find(i=>i.collectionGroup==="notificacoes"&&i.queryScope==="COLLECTION"&&i.fields.some(f=>f.fieldPath==="criadoEm"));
  assert.deepEqual(index?.fields,[
    {fieldPath:"clientePlataformaId",order:"ASCENDING"},
    {fieldPath:"destinatarioAuthUid",order:"ASCENDING"},
    {fieldPath:"criadoEm",order:"DESCENDING"}
  ]);
  const service=read("js/services/notification-service.js");
  assert.match(service,/where\("clientePlataformaId", "==", tenant\)[\s\S]*?where\("destinatarioAuthUid", "==", uid\)\.orderBy\("criadoEm", "desc"\)/);
  assert.match(service,/ownQuery\(database,tenant,uid,limit\)\.get\(\{source:"server"\}\)/);
  assert.match(service,/ownQuery\(database,tenant,uid,100\)\.onSnapshot/);
});

test("notificações: falha terminal mantém fotografia confirmada, Atualizar restaura listener, cache não toca som",async()=>{
  const vm=require("node:vm"),handlers={},plays=[],seen=[],listeners=[];
  let rejectList=true,uid="u",tenant="t";
  const user={get authUid(){return uid;},get clientePlataformaId(){return tenant;},tipoUsuario:"master_local"};
  const doc=(id,u=uid,t=tenant)=>({id,data:()=>({clientePlataformaId:t,destinatarioAuthUid:u,titulo:id,lida:false})});
  const snap=(docs,cache=false)=>({docs,metadata:{fromCache:cache,hasPendingWrites:false},docChanges:()=>[]});
  const old=doc("old");
  const query={where(){return this;},orderBy(){return this;},limit(){return this;},
    async get(opts){assert.equal(opts.source,"server");if(rejectList)throw Error("failed-precondition");return snap([old]);},
    onSnapshot(options,fn,err){listeners.push({fn,err});return ()=>{};}};
  const audio={state:"suspended",currentTime:0,destination:{},resume(){this.state="running";return Promise.resolve();},createOscillator(){return {frequency:{setValueAtTime(){}},connect(){},start(){plays.push(1);},stop(){},disconnect(){}};},createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};}};
  const c=vm.createContext({document:{addEventListener:(type,fn)=>handlers[type]=fn},usuarioLogado:user,db:{collection:()=>query},AudioContext:function(){return audio;},IntegroNotificationStore:{set:items=>seen.push(items.map(x=>x.id)),clear:()=>seen.push([])},console:{warn(){}}});c.window=c;
  vm.runInContext(read("js/services/notification-service.js"),c);
  const svc=c.IntegroNotifications;
  svc.subscribe();listeners[0].err(Error("index"));
  await assert.rejects(svc.list(),/failed-precondition/);
  assert.equal(svc.status.confirmed,false);assert.equal(svc.status.error,true);
  assert.equal(seen.length,0,"erro inicial não fabrica fotografia vazia");
  rejectList=false;await svc.list();assert.equal(listeners.length,2);
  assert.equal(svc.status.confirmed,true);assert.equal(svc.status.error,false);
  handlers.pointerdown();assert.equal(audio.state,"running");
  listeners[1].fn(snap([old]));assert.equal(plays.length,0);
  const fresh=doc("novo");listeners[1].fn(snap([old,fresh],true));assert.equal(seen.at(-1).length,1);
  listeners[1].fn(snap([old,fresh]));assert.equal(plays.length,1);assert.equal(seen.at(-1).length,2);
  listeners[1].fn(snap([old,fresh]));assert.equal(plays.length,1);
  listeners[1].err(Error("offline"));assert.equal(svc.status.confirmed,true);assert.equal(svc.status.error,true);assert.equal(seen.at(-1).length,2);
  rejectList=true;await assert.rejects(svc.list());assert.equal(seen.at(-1).length,2);
  uid="outro";tenant="outro";assert.equal(svc.status.confirmed,false);assert.equal(svc.status.error,false);
  listeners[1].fn(snap([old,fresh]));assert.equal(plays.length,1);
});

test("esvaziar lixeira percorre todo o próprio tenant e mantém avisos ativos, outros usuários e histórico",async()=>{
  const vm=require("node:vm"),records=new Map(),uid="qa",tenant="empresa",user={authUid:uid,clientePlataformaId:tenant,tipoUsuario:"master_local"};
  const make=(id,extra={})=>records.set(id,{clientePlataformaId:tenant,destinatarioAuthUid:uid,excluida:true,tipo:"COMPROMISSO_LEMBRETE",idempotencyKey:id,...extra});
  for(let i=0;i<125;i++)make("l"+String(i).padStart(3,"0"));
  make("legacy",{excluida:false,naLixeira:true,excluidaEmTexto:"2026-12-27T08:00:00Z"});make("ativo",{excluida:false});make("lido",{excluida:false,lida:true});make("outro",{destinatarioAuthUid:"outro"});
  make("externo",{clientePlataformaId:"externa"});make("chat",{tipo:"MENSAGEM_CHAT"});make("assinatura",{origemTipo:"ASSINATURA_PLATAFORMA"});make("anteriores",{descartadaDefinitivamente:true});
  const snapshot=id=>({id,exists:records.has(id),data:()=>records.get(id)});
  let pages=0,transactions=0,failAt=2,sessionChange=false,concurrentRestore="l005";
  const q=(filters=[],cursor="",max=100,field="")=>({where(f,o,v){assert.equal(o,"==");return q([...filters,[f,v]],cursor,max,field)},orderBy(f){return q(filters,cursor,max,f)},limit(n){return q(filters,cursor,n,field)},startAfter(id){return q(filters,id,max,field)},async get(opts){assert.equal(opts.source,"server");if(field==="__name__")pages++;return {docs:[...records.keys()].filter(id=>id>cursor&&filters.every(([f,v])=>records.get(id)[f]===v)).sort().slice(0,max).map(snapshot),metadata:{fromCache:false,hasPendingWrites:false}};},doc:id=>({id,get:async()=>snapshot(id)}),onSnapshot(){return ()=>{}}});
  const db={collection:n=>{assert.equal(n,"notificacoes");return q()},async runTransaction(f){
    transactions++;if(transactions===failAt)throw Error("conexão interrompida");
    if(concurrentRestore){records.get(concurrentRestore).excluida=false;concurrentRestore="";}
    const writes=[],ids=await f({get:async ref=>snapshot(ref.id),update:(ref,patch)=>writes.push([ref.id,patch])});
    if(sessionChange)user.authUid="mudou";
    for(const [id,patch] of writes)records.set(id,{...records.get(id),...patch});return ids;
  }};
  const firebase={auth:()=>({currentUser:{uid:user.authUid}}),firestore:{FieldPath:{documentId:()=>"__name__"},FieldValue:{serverTimestamp:()=>"SERVER"}}};
  const context=vm.createContext({window:null,usuarioLogado:user,db,firebase,document:{addEventListener(){},dispatchEvent(){}},console:{warn(){}}});context.window=context;
  vm.runInContext(read("js/stores/notification-store.js"),context);vm.runInContext(read("js/services/notification-service.js"),context);
  const svc=context.IntegroNotifications;await svc.list();assert.equal(context.IntegroNotificationStore.snapshot().allItems.length<125,true);
  let failure;try{await svc.emptyTrash();}catch(e){failure=e;}
  assert.match(failure.message,/conexão/);assert.equal(failure.descartadas,9);
  assert.equal(records.size,133);assert.equal(records.get("l005").descartadaDefinitivamente,undefined);
  failAt=0;const done=await svc.emptyTrash();assert.equal(done.descartadas,116);
  assert.equal((await svc.emptyTrash()).descartadas,0);assert.ok(pages>=5);
  for(const id of ["ativo","lido","l005","outro","externo","chat","assinatura"])assert.notEqual(records.get(id).descartadaDefinitivamente,true);
  assert.equal(records.get("legacy").descartadaDefinitivamente,true);assert.equal(records.get("legacy").excluida,true);assert.equal(records.get("legacy").excluidaEmTexto,"2026-12-27T08:00:00Z");assert.equal(records.get("legacy").excluidaEm,undefined);assert.equal(records.get("l000").idempotencyKey,"l000");
  assert.equal(records.get("l000").descartadaEm,"SERVER");assert.equal(records.get("l000").excluidaEm,"SERVER");assert.equal(records.get("l000").descartadaPor,uid);
  await svc.list();assert.deepEqual(Array.from(context.IntegroNotificationStore.snapshot().trashItems,x=>x.id),["assinatura"]);
  await assert.rejects(svc.restore("l000"),/fora do seu acesso/);
  user.tipoUsuario="master_global";await assert.rejects(svc.emptyTrash(),/indisponível/);
  user.tipoUsuario="master_local";make("z0");sessionChange=true;await assert.rejects(svc.emptyTrash(),/sessão mudou/);assert.equal(records.get("z0").descartadaDefinitivamente,true);
});
