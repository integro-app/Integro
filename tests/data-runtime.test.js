const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function carregarRuntime() {
  const listenersDocumento = new Map();
  const contexto = {
    console,
    Date,
    Map,
    Set,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
    document: {
      addEventListener(nome, callback) { listenersDocumento.set(nome, callback); }
    },
    addEventListener() {},
    State: { getTenantId: () => "tenant_a", getUsuario: () => ({ clientePlataformaId: "tenant_a" }) },
    firebase: { auth: () => ({ currentUser: { uid: "usuario_a" } }) }
  };
  contexto.window = contexto;
  vm.createContext(contexto);
  const fonte = fs.readFileSync(path.join(__dirname, "..", "js", "data-runtime.js"), "utf8");
  vm.runInContext(fonte, contexto);
  return { runtime: contexto.IntegroDataRuntime, listenersDocumento, contexto };
}

function bancoFake() {
  let gets = 0;
  let snapshots = 0;
  let unsubs = 0;
  const docs = [{ id: "a", data: () => ({ clientePlataformaId: "tenant_a", valor: 1 }) }];
  const ref = {
    where() { return this; },
    orderBy() { return this; },
    limit() { return this; },
    async get() { gets++; await new Promise(resolve => setTimeout(resolve, 5)); return { docs }; },
    onSnapshot(callback) { snapshots++; callback({ docs }); return () => { unsubs++; }; },
    doc(id) { return { get: async () => ({ exists: id === "a", id, data: () => ({ clientePlataformaId: "tenant_a" }) }) }; }
  };
  return { db: { collection: () => ref }, metricas: () => ({ gets, snapshots, unsubs }) };
}

test("runtime deduplica consultas simultaneas e reutiliza cache", async () => {
  const { runtime } = carregarRuntime();
  const fake = bancoFake();
  const opcoes = { db: fake.db, colecao: "caixas", tenantId: "tenant_a", limite: 20, cacheMs: 30000 };
  const [a, b] = await Promise.all([runtime.consultarTenant(opcoes), runtime.consultarTenant(opcoes)]);
  const c = await runtime.consultarTenant(opcoes);
  assert.equal(fake.metricas().gets, 1);
  assert.equal(a.length, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  assert.equal(runtime.diagnostico().consultasDeduplicadas, 1);
  assert.equal(runtime.diagnostico().consultasCache, 1);
});

test("runtime mantem um listener por chave e encerra por escopo de tela", () => {
  const { runtime } = carregarRuntime();
  const fake = bancoFake();
  const opcoes = { db: fake.db, colecao: "caixas", tenantId: "tenant_a", chave: "caixas-unico", escopo: "tela:caixas", aoAtualizar() {} };
  const pararA = runtime.ouvir(opcoes);
  const pararB = runtime.ouvir(opcoes);
  assert.equal(fake.metricas().snapshots, 1);
  assert.equal(pararA, pararB);
  assert.equal(runtime.diagnostico().listenersAtivos, 1);
  runtime.definirTelaAtiva("caixas");
  runtime.definirTelaAtiva("dashboard");
  assert.equal(runtime.diagnostico().listenersAtivos, 0);
  assert.equal(fake.metricas().unsubs, 1);
});

test("runtime compartilha uma assinatura Firestore entre consumidores da mesma consulta", () => {
  const { runtime } = carregarRuntime();
  const fake = bancoFake();
  let atualizacoesA = 0;
  let atualizacoesB = 0;
  const base = { db: fake.db, colecao: "caixas", tenantId: "tenant_a", escopo: "tela:caixas", limite: 20 };
  const pararA = runtime.ouvir({ ...base, chave: "caixas-legado", aoAtualizar() { atualizacoesA++; } });
  const pararB = runtime.ouvir({ ...base, chave: "caixas-unificado", aoAtualizar() { atualizacoesB++; } });

  assert.equal(fake.metricas().snapshots, 1);
  assert.equal(runtime.diagnostico().listenersAtivos, 2);
  assert.equal(runtime.diagnostico().assinaturasAtivas, 1);
  assert.equal(atualizacoesA, 1);
  assert.equal(atualizacoesB, 1);

  pararA();
  assert.equal(fake.metricas().unsubs, 0);
  assert.equal(runtime.diagnostico().assinaturasAtivas, 1);

  pararB();
  assert.equal(fake.metricas().unsubs, 1);
  assert.equal(runtime.diagnostico().assinaturasAtivas, 0);
});

test("runtime e idempotente quando o script e executado duas vezes", () => {
  const listenersDocumento = [];
  const contexto = {
    console,
    Date,
    Map,
    Set,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
    document: { addEventListener(nome, callback) { listenersDocumento.push({ nome, callback }); } },
    addEventListener() {},
    State: { getTenantId: () => "tenant_a", getUsuario: () => ({ clientePlataformaId: "tenant_a" }) },
    firebase: { auth: () => ({ currentUser: { uid: "usuario_a" } }) }
  };
  contexto.window = contexto;
  vm.createContext(contexto);
  const fonte = fs.readFileSync(path.join(__dirname, "..", "js", "data-runtime.js"), "utf8");
  vm.runInContext(fonte, contexto);
  const primeiraApi = contexto.IntegroDataRuntime;
  vm.runInContext(fonte, contexto);

  assert.equal(contexto.IntegroDataRuntime, primeiraApi);
  assert.equal(listenersDocumento.filter(item => item.nome === "integro-tela-alterada").length, 1);
  assert.equal(listenersDocumento.filter(item => item.nome === "usuario-validado").length, 1);
});


test("cache com alias igual separa empresas e filtros", async () => {
  const {runtime} = carregarRuntime();
  let contagem = 0;
  const ref = {
    filtros: [],
    where(campo, operador, valor) {
      return { ...this, filtros: [...this.filtros, [campo, operador, valor]] };
    },
    limit() {return this;},
    async get() {
      contagem++;
      const empresa=this.filtros.find(item=>item[0]==="clientePlataformaId")?.[2];
      const status=this.filtros.find(item=>item[0]==="status")?.[2];
      return {docs:[{id:empresa+"-"+status,
        data:()=>({clientePlataformaId:empresa,status})}]};
    }
  };
  const db={collection:()=>ref};
  const base={db,colecao:"pagamentos",limite:20,cacheMs:30000,chave:"caixa-tela"};
  const a=await runtime.consultarTenant({...base,tenantId:"tenant_a",filtros:[["status","==","CONFIRMADO"]]});
  const b=await runtime.consultarTenant({...base,tenantId:"tenant_b",filtros:[["status","==","CONFIRMADO"]]});
  const c=await runtime.consultarTenant({...base,tenantId:"tenant_b",filtros:[["status","==","PENDENTE"]]});
  assert.equal(contagem,3);
  assert.equal(a[0].clientePlataformaId,"tenant_a");
  assert.equal(b[0].clientePlataformaId,"tenant_b");
  assert.equal(c[0].status,"PENDENTE");
});

test("documentos com alias igual não compartilham dados entre documentos",async()=>{
  const {runtime}=carregarRuntime();
  let contagem=0;
  const db={collection:()=>({doc:id=>({get:async()=>{
    contagem++;return {exists:true,id,data:()=>({clientePlataformaId:id})};
  }})})};
  const base={db,colecao:"clientes_integro",cacheMs:30000,chave:"empresa-atual"};
  const a=await runtime.lerDocumento({...base,id:"tenant_a"});
  const b=await runtime.lerDocumento({...base,id:"tenant_b"});
  assert.equal(contagem,2);
  assert.equal(a.clientePlataformaId,"tenant_a");
  assert.equal(b.clientePlataformaId,"tenant_b");
});

test("assinaturas com mesmo alias não compartilham dados entre tenants",()=>{
  const {runtime}=carregarRuntime();
  let assinas=0,recebidosA=[],recebidosB=[];
  const banco={collection:()=>({
    tenant:"",
    where(campo,op,valor){return {...this,tenant:valor};},
    limit(){return this;},
    onSnapshot(callback){
      assinas++;callback({docs:[{id:this.tenant,data:()=>({tenant:this.tenant})}]});
      return ()=>{};
    }
  })};
  const opcoes={db:banco,colecao:"caixas",chave:"mesma-chave",escopo:"tela:caixas"};
  const cancelarA=runtime.ouvir({...opcoes,tenantId:"tenant_a",aoAtualizar:l=>recebidosA=l});
  const cancelarB=runtime.ouvir({...opcoes,tenantId:"tenant_b",aoAtualizar:l=>recebidosB=l});
  assert.equal(assinas,2);
  assert.equal(recebidosA[0].tenant,"tenant_a");
  assert.equal(recebidosB[0].tenant,"tenant_b");
  cancelarA();cancelarB();
});


test("refresh forcado preserva a consulta mais nova e o cache de dados", async () => {
  const { runtime } = carregarRuntime();
  const pendentes = [];
  const db = { collection: () => ({
    where() { return this; },
    limit() { return this; },
    get() { return new Promise(resolve => pendentes.push(resolve)); }
  }) };
  const opcoes = { db, colecao: "pagamentos", tenantId: "tenant_a", cacheMs: 30000 };
  const documento = valor => ({
    docs: [{ id: valor, data: () => ({ clientePlataformaId: "tenant_a", situacao: valor }) }]
  });

  const antiga = runtime.consultarTenant(opcoes);
  const atualizada = runtime.consultarTenant({ ...opcoes, forcar: true });
  await Promise.resolve();
  assert.equal(pendentes.length, 2);

  pendentes[0](documento("ANTIGO"));
  assert.equal((await antiga)[0].situacao, "ANTIGO");
  assert.equal(runtime.diagnostico().consultasPendentes, 1);

  const compartilhada = runtime.consultarTenant(opcoes);
  await Promise.resolve();
  assert.equal(pendentes.length, 2);
  pendentes[1](documento("ATUAL"));
  assert.equal((await atualizada)[0].situacao, "ATUAL");
  assert.equal((await compartilhada)[0].situacao, "ATUAL");

  const respostaCache = await runtime.consultarTenant(opcoes);
  assert.equal(respostaCache[0].situacao, "ATUAL");
  assert.equal(pendentes.length, 2);
});

test("refresh forcado de documento nao permite que a resposta antiga substitua o cache", async () => {
  const { runtime } = carregarRuntime();
  const pendentes = [];
  const db = { collection: () => ({
    doc: id => ({ get: () => new Promise(resolve => pendentes.push({ id, resolve })) })
  }) };
  const opcoes = { db, colecao: "clientes_integro", id: "tenant_a", cacheMs: 30000 };
  const documento = valor => ({
    exists: true, id: "tenant_a", data: () => ({ nome: valor })
  });

  const antiga = runtime.lerDocumento(opcoes);
  const atualizada = runtime.lerDocumento({ ...opcoes, forcar: true });
  await Promise.resolve();
  assert.equal(pendentes.length, 2);
  pendentes[0].resolve(documento("Antigo"));
  assert.equal((await antiga).nome, "Antigo");
  assert.equal(runtime.diagnostico().consultasPendentes, 1);
  pendentes[1].resolve(documento("Atual"));
  assert.equal((await atualizada).nome, "Atual");
  assert.equal((await runtime.lerDocumento(opcoes)).nome, "Atual");
  assert.equal(pendentes.length, 2);
});

test("logout invalida consultas pendentes e impede repopular o cache", async () => {
  let onAuthChanged;
  const contexto = {
    console, Date, Map, Set, JSON, Promise,
    document: { addEventListener() {} },
    addEventListener() {},
    State: { getTenantId: () => "tenant_a", getUsuario: () => ({ clientePlataformaId: "tenant_a" }) },
    firebase: { auth: () => ({
      currentUser: { uid: "usuario_a" },
      onAuthStateChanged(callback) { onAuthChanged = callback; }
    }) }
  };
  contexto.window = contexto;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", "data-runtime.js"), "utf8"), contexto);
  const runtime = contexto.IntegroDataRuntime;
  let concluir;
  const db = { collection: () => ({
    where() { return this; },
    limit() { return this; },
    get() { return new Promise(resolve => { concluir = resolve; }); }
  }) };
  const leitura = runtime.consultarTenant({ db, colecao: "caixas", cacheMs: 30000 });
  await Promise.resolve();
  assert.equal(typeof concluir, "function");
  onAuthChanged(null);
  assert.equal(runtime.diagnostico().consultasPendentes, 0);
  concluir({ docs: [{ id: "caixa_antigo", data: () => ({ clientePlataformaId: "tenant_a" }) }] });
  await assert.rejects(leitura, erro => erro.code === "data-runtime/contexto-alterado");
  assert.equal(runtime.diagnostico().cacheEntradas, 0);
});

test("sem Auth UID o runtime não consulta nem assina mesmo com perfil local antigo", async () => {
  const { runtime, contexto } = carregarRuntime();
  contexto.firebase.auth = () => ({ currentUser: null });
  const fake = bancoFake();
  const opcoes = { db: fake.db, colecao: "caixas", tenantId: "tenant_a" };
  assert.equal((await runtime.consultarTenant(opcoes)).length, 0);
  assert.equal(await runtime.lerDocumento({ ...opcoes, id: "a" }), null);
  runtime.ouvir({ ...opcoes, aoAtualizar() { assert.fail("sem sessão"); } });
  assert.equal(fake.metricas().gets, 0);
  assert.equal(fake.metricas().snapshots, 0);
});

test("troca de empresa invalida lista e documento pendentes, mesmo quando a conta retorna", async () => {
  const { runtime, contexto } = carregarRuntime();
  let tenant = "tenant_a";
  contexto.State.getTenantId = () => tenant;
  const resolvers = [];
  const db = { collection: () => ({
    where() { return this; }, limit() { return this; },
    get() { return new Promise(resolve => resolvers.push(resolve)); },
    doc() { return { get() { return new Promise(resolve => resolvers.push(resolve)); } }; }
  }) };
  const options = { db, colecao: "caixas", tenantId: "tenant_a", cacheMs: 30000 };
  const lista = runtime.consultarTenant(options);
  const doc = runtime.lerDocumento({...options, id:"a"});
  await Promise.resolve();
  assert.equal(resolvers.length, 2);
  runtime.invalidarSessao();
  tenant = "tenant_b";
  runtime.invalidarSessao();
  tenant = "tenant_a";
  const registro = { id:"a", exists:true, data:()=>({ clientePlataformaId:"tenant_a", valor:100 }) };
  resolvers[0]({docs:[registro]}); resolvers[1](registro);
  await assert.rejects(lista, erro=>erro.code==="data-runtime/contexto-alterado");
  await assert.rejects(doc, erro=>erro.code==="data-runtime/contexto-alterado");
  assert.equal(runtime.diagnostico().cacheEntradas,0);
});

test("callbacks enfileirados de listener encerrado não voltam a entregar registros ou erros", () => {
  const { runtime } = carregarRuntime();
  let callback, falha, recebidos=0, erros=0, fechados=0;
  const ref = { where(){return this;},limit(){return this;},
    onSnapshot(fn,err){callback=fn;falha=err;return ()=>fechados++;}
  };
  runtime.ouvir({db:{collection:()=>ref},colecao:"caixas",tenantId:"tenant_a",
    aoAtualizar(){recebidos++;},aoErro(){erros++;}});
  const snap={docs:[{id:"x",data:()=>({clientePlataformaId:"tenant_a"})}]};
  callback(snap);
  runtime.invalidarSessao();
  callback(snap);falha(new Error("callback antigo"));
  assert.equal(recebidos,1);assert.equal(erros,0);assert.equal(fechados,1);
  assert.equal(runtime.diagnostico().listenersAtivos,0);
});

test("troca do Auth antes do evento assíncrono bloqueia resultados e callbacks da conta antiga", async () => {
  const { runtime, contexto } = carregarRuntime();
  let uid = "usuario_a", resolve, callback, recebidos=0;
  contexto.firebase.auth = () => ({ currentUser: {uid} });
  const ref = {where(){return this;},limit(){return this;},get(){return new Promise(r=>resolve=r);},
    onSnapshot(fn){callback=fn;return ()=>{};}};
  const opcoes={db:{collection:()=>ref},colecao:"caixas",tenantId:"tenant_a",cacheMs:1000};
  runtime.ouvir({...opcoes,aoAtualizar(){recebidos++;}});
  const leitura=runtime.consultarTenant(opcoes);
  await Promise.resolve();
  uid="usuario_b";
  const snap={docs:[{id:"antigo",data:()=>({clientePlataformaId:"tenant_a"})}]};
  callback(snap);resolve(snap);
  await assert.rejects(leitura, erro=>erro.code==="data-runtime/contexto-alterado");
  assert.equal(recebidos,0);
  const proxima=runtime.consultarTenant(opcoes);
  await Promise.resolve();
  resolve({docs:[{id:"novo",data:()=>({clientePlataformaId:"tenant_a"})}]});
  assert.equal((await proxima)[0].id,"novo");
});

test("State real limpa caixa e invalida consultas quando muda de empresa ou encerra sessão", async () => {
  const {runtime, contexto} = carregarRuntime();
  contexto.localStorage = {removeItem(){}};
  contexto.sessionStorage = {setItem(){}};
  vm.runInContext(fs.readFileSync(path.join(__dirname,"..","js","state.js"),"utf8"),contexto);
  const state = contexto.State;
  const usuarioA={id:"usuario_a",authUid:"usuario_a",clientePlataformaId:"tenant_a"};
  const usuarioB={...usuarioA,clientePlataformaId:"tenant_b"};
  state.setUsuario(usuarioA);
  state.setCaixas([{id:"caixa-a",clientePlataformaId:"tenant_a"}]);
  let resolver, callback, abertas=0, fechadas=0;
  const ref={where(){return this;},limit(){return this;},
    get(){return new Promise(r=>resolver=r);}, onSnapshot(fn){callback=fn;abertas++;return ()=>fechadas++;}};
  const opcoes={db:{collection:()=>ref},colecao:"caixas",tenantId:"tenant_a",cacheMs:10000};
  runtime.ouvir({...opcoes,aoAtualizar:dados=>state.setCaixas(dados)});
  const consulta=runtime.consultarTenant(opcoes);
  await Promise.resolve();
  state.setUsuario(usuarioB);
  assert.equal(state.caixas.length,0);
  assert.equal(fechadas,1);
  state.setUsuario(usuarioA);
  const snap={docs:[{id:"atrasado",data:()=>({clientePlataformaId:"tenant_a"})}]};
  callback(snap); resolver(snap);
  await assert.rejects(consulta,e=>e.code==="data-runtime/contexto-alterado");
  assert.equal(state.caixas.length,0);
  runtime.ouvir({...opcoes,aoAtualizar:dados=>state.setCaixas(dados)});
  assert.equal(abertas,2);
  state.limparSessao();
  callback(snap);
  assert.equal(state.caixas.length,0);
  assert.equal(fechadas,2);
});

test("abertura ou baixa de caixa invalida consulta em trânsito antes de reutilizar o saldo", async () => {
  const { runtime } = carregarRuntime();
  const requisicoes = [];
  const ref = {
    where() { return this; }, limit() { return this; },
    get() { return new Promise(resolve => requisicoes.push(resolve)); }
  };
  const opcoes = { db: { collection: () => ref }, colecao: "caixas", tenantId: "tenant_a",
    chave: "caixas-tela:caixas:tenant_a:200", cacheMs: 30000 };
  const snapshot = saldo => ({ docs: [{ id: "caixa-a", data: () => ({ saldo }) }] });
  const anterior = runtime.consultarTenant(opcoes);
  await Promise.resolve();
  runtime.invalidar("caixas-tela:");
  const posterior = runtime.consultarTenant(opcoes);
  await Promise.resolve();
  assert.equal(requisicoes.length, 2, "a consulta pós-mutação precisa consultar o servidor");
  requisicoes[1](snapshot(430));
  assert.equal((await posterior)[0].saldo, 430);
  requisicoes[0](snapshot(400));
  assert.equal((await anterior)[0].saldo, 430, "resposta antiga não pode sobrescrever o saldo confirmado");
  assert.equal((await runtime.consultarTenant(opcoes))[0].saldo, 430);
  assert.equal(requisicoes.length, 2);
});

test("invalidacao de documento não permite que leitura anterior ressuscite cache", async () => {
  const { runtime } = carregarRuntime();
  const requisicoes = [];
  const db = { collection: () => ({ doc: id => ({
    get: () => new Promise(resolve => requisicoes.push(resolve))
  }) }) };
  const opcoes = { db, colecao: "clientes", id: "cliente-a", cacheMs: 30000 };
  const snapshot = saldo => ({ exists: true, id: "cliente-a", data: () => ({ saldo }) });
  const anterior = runtime.lerDocumento(opcoes);
  await Promise.resolve();
  runtime.invalidar("clientes");
  const posterior = runtime.lerDocumento(opcoes);
  await Promise.resolve();
  assert.equal(requisicoes.length, 2);
  requisicoes[1](snapshot(90));
  assert.equal((await posterior).saldo, 90);
  requisicoes[0](snapshot(120));
  assert.equal((await anterior).saldo, 90);
  assert.equal((await runtime.lerDocumento(opcoes)).saldo, 90);
});

test("invalidar uma coleção preserva consultas sem relação com a alteração", async () => {
  const { runtime } = carregarRuntime();
  const fake = bancoFake();
  const opcoes = { db: fake.db, colecao: "equipes", tenantId: "tenant_a", cacheMs: 30000 };
  const anterior = runtime.consultarTenant(opcoes);
  await Promise.resolve();
  runtime.invalidar("caixas");
  const posterior = runtime.consultarTenant(opcoes);
  await Promise.all([anterior, posterior]);
  assert.equal(fake.metricas().gets, 1);
});

test("atualização forçada em andamento não disponibiliza cache antigo a outro consumidor", async () => {
  const { runtime } = carregarRuntime();
  const requisicoes = [];
  const ref = { where() { return this; }, limit() { return this; },
    get() { return new Promise(resolve => requisicoes.push(resolve)); } };
  const opcoes = { db: { collection: () => ref }, colecao: "caixas", cacheMs: 30000 };
  const snap = saldo => ({ docs: [{ id: "a", data: () => ({ saldo }) }] });
  const primeira = runtime.consultarTenant(opcoes);
  await Promise.resolve();
  requisicoes[0](snap(400));
  await primeira;
  const nova = runtime.consultarTenant({ ...opcoes, forcar: true });
  await Promise.resolve();
  const compartilhada = runtime.consultarTenant(opcoes);
  requisicoes[1](snap(430));
  assert.equal((await nova)[0].saldo, 430);
  assert.equal((await compartilhada)[0].saldo, 430);
});

test("transferência invalida filtros do vendedor antigo e do novo sem invalidar terceiro vendedor", async () => {
  const { runtime } = carregarRuntime();
  let gets = 0;
  const ref = {
    where(campo, operador, valor) { return { ...this, vendedor: campo === "vendedorAuthUid" ? valor : this.vendedor }; },
    limit() { return this; },
    async get() {
      gets++;
      return { docs: [{ id: this.vendedor, data: () => ({ vendedor: this.vendedor, versao: gets }) }] };
    }
  };
  const base = { db: { collection: () => ref }, colecao: "vendas", cacheMs: 30000 };
  const opcoes = vendedor => ({ ...base, filtros: [["vendedorAuthUid", "==", vendedor]] });
  await runtime.consultarTenant(opcoes("antigo"));
  await runtime.consultarTenant(opcoes("novo"));
  await runtime.consultarTenant(opcoes("terceiro"));
  // Mesma forma que IntegroCliente360.refresh usa ao confirmar a transferência.
  runtime.invalidar(JSON.stringify(["vendedorAuthUid", "==", "antigo"]));
  runtime.invalidar(JSON.stringify(["vendedorAuthUid", "==", "novo"]));
  assert.equal((await runtime.consultarTenant(opcoes("antigo")))[0].versao, 4);
  assert.equal((await runtime.consultarTenant(opcoes("novo")))[0].versao, 5);
  assert.equal((await runtime.consultarTenant(opcoes("terceiro")))[0].versao, 3);
  assert.equal(gets, 5);
});
