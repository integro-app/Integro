"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { criarTransferenciasV27 } = require("../functions/v27-transferencias");

function ambiente(options = {}) {
  const dados = new Map();
  const versoes = new Map();
  let sequence = 0;
  const gravar = (path, value) => {
    dados.set(path, structuredClone(value));
    versoes.set(path, (versoes.get(path) || 0) + 1);
  };
  const snapshot = path => ({
    id: path.split("/").at(-1), ref: referencia(path), exists: dados.has(path),
    data: () => structuredClone(dados.get(path))
  });
  function referencia(path) {
    return {
      path, id: path.split("/").at(-1),
      get: async () => snapshot(path),
      set: async (value, config) => gravar(path, config?.merge ? { ...dados.get(path), ...value } : value)
    };
  }
  function query(collection, filters = [], max = Infinity) {
    return {
      where: (key, operator, value) => {
        assert.equal(operator, "==");
        return query(collection, [...filters, [key, value]], max);
      },
      limit: value => query(collection, filters, value),
      async get() {
        const docs = [...dados.keys()].filter(path => path.startsWith(collection + "/") &&
          filters.every(([key, value]) => dados.get(path)[key] === value))
          .slice(0, max).map(snapshot);
        return { docs, empty: docs.length === 0 };
      }
    };
  }
  function writer(writes) {
    return {
      set: (ref, value, config) => writes.push({ ref, value, merge: config?.merge }),
      create: (ref, value) => writes.push({ ref, value, create: true })
    };
  }
  function commit(writes) {
    for (const write of writes) {
      if (write.create && dados.has(write.ref.path)) throw new Error("already-exists");
      if (options.failNotifications && write.ref.path.startsWith("notificacoes/"))
        throw new Error("Falha ao gravar notificação");
    }
    for (const { ref, value, merge } of writes)
      gravar(ref.path, merge ? { ...dados.get(ref.path), ...value } : value);
  }
  const db = {
    collection: name => ({ ...query(name), doc: id => referencia(name + "/" + (id || "auto-" + ++sequence)) }),
    batch() {
      const writes = [];
      return { ...writer(writes), commit: async () => commit(writes) };
    },
    async runTransaction(callback) {
      options.beforeTransaction?.(dados, gravar);
      for (let tentativa = 0; tentativa < 5; tentativa++) {
        const reads = new Map(), writes = [];
        const result = await callback({
          ...writer(writes),
          async get(ref) {
            assert.equal(writes.length, 0, "todas as leituras devem anteceder as gravações");
            const snap = await ref.get();
            for (const doc of snap.docs || [snap]) reads.set(doc.ref.path, versoes.get(doc.ref.path) || 0);
            return snap;
          }
        });
        if ([...reads].some(([path, version]) => version !== (versoes.get(path) || 0))) continue;
        commit(writes);
        return result;
      }
      throw new Error("Concorrência não resolvida");
    }
  };
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const service = criarTransferenciasV27({
    db, functions: { https: { HttpsError } },
    admin: { firestore: { FieldValue: { serverTimestamp: () => "TS" } } }
  });
  for (const [uid, role, team] of [
    ["gestor", "master_local", "eq-a"], ["gerente", "gerente", "eq-a"],
    ["supervisor", "supervisor", "eq-a"], ["origem", "vendedor", "eq-a"],
    ["destino", "vendedor", "eq-a"], ["destino2", "vendedor", "eq-b"]
  ]) gravar("usuarios/" + uid, {
    authUid: uid, tipoUsuario: role, clientePlataformaId: "tenant-a",
    acessoLiberado: true, status: "ATIVO", equipeId: team, nome: uid
  });
  gravar("clientes_operacionais/cliente-1", {
    clientePlataformaId: "tenant-a", vendedorAuthUid: "origem", equipeId: "eq-a",
    saldoDevedorCentavos: 12000, statusAtendimento: "EM_ATENDIMENTO"
  });
  gravar("transferencias_solicitacoes/sol-1", {
    clientePlataformaId: "tenant-a", status: "PENDENTE", tipo: "TRANSFERENCIA_CLIENTE",
    itemId: "cliente-1", origemAuthUid: "origem", destinoAuthUid: "destino",
    solicitanteAuthUid: "supervisor", motivo: "Redistribuir carteira"
  });
  return {
    service, dados, gravar, ctx: { auth: { uid: "gestor" } },
    linhas: collection => [...dados.entries()].filter(([path]) => path.startsWith(collection + "/"))
  };
}

test("aprovação e rejeição concorrentes só confirmam uma decisão e preservam o saldo", async () => {
  const app = ambiente();
  const results = await Promise.allSettled([
    app.service.decidir({ solicitacaoId: "sol-1", decisao: "APROVAR" }, app.ctx),
    app.service.decidir({ solicitacaoId: "sol-1", decisao: "REJEITAR", motivo: "Manter carteira" }, { auth: { uid: "gerente" } })
  ]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const req = app.dados.get("transferencias_solicitacoes/sol-1");
  const client = app.dados.get("clientes_operacionais/cliente-1");
  assert.equal(client.vendedorAuthUid, req.status === "APROVADA" ? "destino" : "origem");
  assert.equal(client.saldoDevedorCentavos, 12000);
  assert.equal(app.linhas("logs").length, 1);
});

test("retentar a mesma decisão não movimenta nem reinicia notificação já lida", async () => {
  const app = ambiente();
  const input = { solicitacaoId: "sol-1", decisao: "APROVAR" };
  await app.service.decidir(input, app.ctx);
  for (const [path, value] of app.linhas("notificacoes")) app.gravar(path, { ...value, lida: true });
  const before = structuredClone([...app.dados]);
  const result = await app.service.decidir(input, app.ctx);
  assert.equal(result.status, "APROVADA");
  assert.deepEqual([...app.dados], before);
});

test("solicitação antiga não transfere carteira que já mudou de responsável", async () => {
  const app = ambiente();
  app.gravar("clientes_operacionais/cliente-1", {
    ...app.dados.get("clientes_operacionais/cliente-1"), vendedorAuthUid: "destino2"
  });
  await assert.rejects(app.service.decidir({ solicitacaoId: "sol-1", decisao: "APROVAR" }, app.ctx), /responsável|origem/i);
  assert.equal(app.dados.get("transferencias_solicitacoes/sol-1").status, "PENDENTE");
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "destino2");
});

test("falha ao gravar aviso não deixa cliente transferido sem decisão e trilha", async () => {
  const app = ambiente({ failNotifications: true });
  await assert.rejects(app.service.decidir({ solicitacaoId: "sol-1", decisao: "APROVAR" }, app.ctx));
  assert.equal(app.dados.get("transferencias_solicitacoes/sol-1").status, "PENDENTE");
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "origem");
  assert.equal(app.linhas("logs").length, 0);
});

test("rejeição continua disponível quando o destino foi inativado", async () => {
  const app = ambiente();
  app.gravar("usuarios/destino", { ...app.dados.get("usuarios/destino"), acessoLiberado: false });
  await app.service.decidir({ solicitacaoId: "sol-1", decisao: "REJEITAR", motivo: "Destino indisponível" }, app.ctx);
  assert.equal(app.dados.get("transferencias_solicitacoes/sol-1").status, "REJEITADA");
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "origem");
});

test("aprovação relê a autorização do destino dentro da transação", async () => {
  let app;
  app = ambiente({ beforeTransaction(_dados, gravar) {
    gravar("usuarios/destino", { ...app.dados.get("usuarios/destino"), acessoLiberado: false });
  } });
  await assert.rejects(app.service.decidir({ solicitacaoId: "sol-1", decisao: "APROVAR" }, app.ctx), /destino inválido/i);
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "origem");
});

test("supervisor não solicita transferência de cliente de outra equipe", async () => {
  const app = ambiente();
  app.gravar("clientes_operacionais/cliente-1", { ...app.dados.get("clientes_operacionais/cliente-1"), equipeId: "eq-b" });
  await assert.rejects(app.service.transferir({ tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Redistribuir carteira" }, { auth: { uid: "supervisor" } }), /equipe/i);
  assert.equal(app.linhas("transferencias_solicitacoes").length, 1);
});

test("transferências diretas concorrentes não sobrescrevem a origem mais recente", async () => {
  const app = ambiente();
  const input = { tipo: "CLIENTE", itemId: "cliente-1", motivo: "Redistribuir carteira" };
  const results = await Promise.allSettled([
    app.service.transferir({ ...input, destinoAuthUid: "destino" }, app.ctx),
    app.service.transferir({ ...input, destinoAuthUid: "destino2" }, app.ctx)
  ]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(app.linhas("logs").length, 1);
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").saldoDevedorCentavos, 12000);
});

test("destino de outra empresa e vendedor sem autoridade não transferem carteira", async () => {
  const app = ambiente();
  const input = { tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Redistribuir carteira" };
  await assert.rejects(app.service.transferir(input, { auth: { uid: "origem" } }), /exige Gerente/i);
  app.gravar("usuarios/destino", { ...app.dados.get("usuarios/destino"), clientePlataformaId: "tenant-b" });
  await assert.rejects(app.service.transferir(input, app.ctx), /destino inválido/i);
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "origem");
});

test("supervisor solicita, gestor decide e só então o cliente muda de carteira", async () => {
  const app = ambiente();
  const pending = await app.service.transferir({
    tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Redistribuir carteira"
  }, { auth: { uid: "supervisor" } });
  assert.equal(pending.pendente, true);
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "origem");
  assert.equal(app.linhas("notificacoes").length, 2);
  await app.service.decidir({ solicitacaoId: pending.solicitacaoId, decisao: "APROVAR" }, app.ctx);
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "destino");
  const notices=app.linhas("notificacoes").map(([,n])=>[n.destinatarioAuthUid,n.tipo]);
  assert.ok(notices.some(([uid,tipo])=>uid==="origem"&&tipo==="TRANSFERENCIA_REALIZADA"));
  assert.ok(notices.some(([uid,tipo])=>uid==="destino"&&tipo==="TRANSFERENCIA_RECEBIDA"));
  assert.ok(notices.some(([uid,tipo])=>uid==="supervisor"&&tipo==="TRANSFERENCIA_APROVAR"));
  assert.equal(notices.length,5);
});

test("redistribuição de lead devolvido sem origem reabre atendimento sem alterar saldo", async () => {
  const app = ambiente();
  app.gravar("clientes_operacionais/cliente-1", {
    clientePlataformaId: "tenant-a", vendedorAuthUid: "", statusAtendimento: "RETORNADO_LEADS", saldoDevedorCentavos: 0
  });
  await app.service.transferir({ tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Novo atendimento" }, app.ctx);
  const client = app.dados.get("clientes_operacionais/cliente-1");
  assert.equal(client.statusAtendimento, "AGUARDANDO_ATENDIMENTO");
  assert.equal(client.saldoDevedorCentavos, 0);
  const before = structuredClone([...app.dados]);
  const retry = await app.service.transferir({ tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Novo atendimento" }, app.ctx);
  assert.equal(retry.jaProcessada, true);
  assert.deepEqual([...app.dados], before);
});

test("falha no aviso da transferência direta reverte cliente e trilha juntos", async () => {
  const app = ambiente({ failNotifications: true });
  await assert.rejects(app.service.transferir({ tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Redistribuir carteira" }, app.ctx));
  assert.equal(app.dados.get("clientes_operacionais/cliente-1").vendedorAuthUid, "origem");
  assert.equal(app.linhas("logs").length, 0);
});

test("supervisor redistribui lead dentro da equipe e não recebe acesso à outra equipe", async () => {
  const app = ambiente();
  app.gravar("indicacoes/lead-1", { clientePlataformaId: "tenant-a", vendedorAuthUid: "origem", equipeDestinoId: "eq-a" });
  const input = { tipo: "LEAD", itemId: "lead-1", motivo: "Redistribuir atendimento" };
  const ctx = { auth: { uid: "supervisor" } };
  await assert.rejects(app.service.transferir({ ...input, destinoAuthUid: "destino2" }, ctx), /equipe/i);
  await app.service.transferir({ ...input, destinoAuthUid: "destino" }, ctx);
  assert.equal(app.dados.get("indicacoes/lead-1").vendedorAuthUid, "destino");
});

test("entradas normais das transferências exigem a proteção de sessão", async () => {
  const fs = require("node:fs"), vm = require("node:vm");
  const index = fs.readFileSync(require.resolve("../functions/index.js"), "utf8");
  const start = index.indexOf('const { criarTransferenciasV27 }');
  const end = index.indexOf('const { criarAprovacoesVendaV27 }', start);
  const calls = [], exports = {};
  const protectedDb = {};
  const handlers = {
    transferir: async () => calls.push("transferir"), decidir: async () => calls.push("decidir")
  };
  vm.runInNewContext(index.slice(start, end), {
    exports, admin: {}, db: {}, dbSessaoProtegida: protectedDb, recuperacaoCreditoV27: { executar: async () => calls.push("recuperacao") },
    require: name => name === "./transferred-collection-scope"
      ? { criarConsultaTransferida: () => async () => calls.push("carteira") }
      : name === "./team-performance"
        ? { criarGestaoEquipes: ({db}) => { assert.equal(db,protectedDb); return async () => calls.push("gestao"); } }
        : { criarTransferenciasV27: ({db}) => { assert.equal(db,protectedDb); return handlers; } },
    functions: { region: () => ({ https: { onCall: callback => callback } }) },
    protegerSessao: handler => async (data, ctx) => {
      if (!ctx.session) throw new Error("Sessão revogada");
      return handler(data, ctx);
    }
  });
  for (const handler of Object.values(exports)) await assert.rejects(handler({}, {}), /Sessão revogada/);
  await assert.rejects(exports.transferirResponsabilidadeV27({__integroRota:"CARTEIRA_TRANSFERIDA_V27"}, {}), /Sessão revogada/);
  assert.deepEqual(calls, []);
  await exports.transferirResponsabilidadeV27({}, { session: true });
  await exports.decidirTransferenciaClienteV27({}, { session: true });
  assert.deepEqual(calls, ["transferir", "decidir"]);
  await assert.rejects(exports.transferirResponsabilidadeV27({__integroRota:"RECUPERACAO_CREDITO_V27"}, {}), /Sessão revogada/);
  await exports.transferirResponsabilidadeV27({__integroRota:"RECUPERACAO_CREDITO_V27"}, {session:true});
  assert.deepEqual(calls, ["transferir", "decidir", "recuperacao"]);
  await assert.rejects(exports.transferirResponsabilidadeV27({__integroRota:"GESTAO_EQUIPE_V27",acao:"CONSULTAR"},{}), /Sessão revogada/);
  await exports.transferirResponsabilidadeV27({__integroRota:"GESTAO_EQUIPE_V27",acao:"CONSULTAR"},{session:true});
  assert.deepEqual(calls, ["transferir", "decidir", "recuperacao","gestao"]);
});

test("reenvio da solicitação com operacaoId estável não duplica fila nem avisos", async () => {
  const app = ambiente();
  const input = { tipo: "CLIENTE", itemId: "cliente-1", destinoAuthUid: "destino", motivo: "Redistribuir carteira", operacaoId: "op-transferencia-1" };
  const ctx = { auth: { uid: "supervisor" } };
  const first = await app.service.transferir(input, ctx);
  const before = structuredClone([...app.dados]);
  const retry = await app.service.transferir(input, ctx);
  assert.equal(retry.solicitacaoId, first.solicitacaoId);
  assert.deepEqual([...app.dados], before);
  await assert.rejects(app.service.transferir({ ...input, destinoAuthUid: "destino2" }, ctx), /Identificador já usado/);
});

test("identificadores longos de operações distintas não colidem nos avisos", async () => {
  const app = ambiente(), tenant = "t".repeat(128), uid = "u".repeat(128);
  for (const [path, value] of [...app.dados]) app.gravar(path, { ...value, clientePlataformaId: tenant });
  app.gravar("usuarios/" + uid, { ...app.dados.get("usuarios/gestor"), authUid: uid });
  app.gravar("clientes_operacionais/cliente-2", app.dados.get("clientes_operacionais/cliente-1"));
  const base = { tipo: "CLIENTE", destinoAuthUid: "destino", motivo: "Redistribuir carteira" };
  await app.service.transferir({ ...base, itemId: "cliente-1", operacaoId: "o".repeat(127) + "1" }, { auth: { uid } });
  await app.service.transferir({ ...base, itemId: "cliente-2", operacaoId: "o".repeat(127) + "2" }, { auth: { uid } });
  assert.equal(app.linhas("logs").length, 2);
  assert.equal(app.linhas("notificacoes").length, 4);
});

test("recebimento transferido usa só responsabilidade atual e contrato canônico",()=>{
  const {vendaTransferida,parcelaTransferida}=require("../functions/transferred-collection-scope");
  const cliente={clientePlataformaId:"empresa-a",vendedorAuthUid:"novo",transferidoParaAuthUid:"novo",
    transferidoDeAuthUid:"anterior",transferidoEm:"hoje",clienteLegadoId:"legado"};
  const venda={clientePlataformaId:"empresa-a",clienteOperacionalId:"cliente-a",vendedorAuthUid:"anterior"};
  const parcela={...venda,vendaId:"venda-a"};
  assert.equal(vendaTransferida(cliente,"cliente-a",venda,"novo","empresa-a"),true);
  assert.equal(vendaTransferida(cliente,"cliente-a",venda,"anterior","empresa-a"),false);
  assert.equal(vendaTransferida(cliente,"cliente-a",venda,"novo","empresa-b"),false);
  assert.equal(vendaTransferida({...cliente,vendedorAuthUid:"terceiro"},"cliente-a",venda,"novo","empresa-a"),false);
  assert.equal(vendaTransferida({...cliente,recuperacaoCreditoId:"rc"},"cliente-a",venda,"novo","empresa-a"),false);
  assert.equal(vendaTransferida(cliente,"cliente-a",{...venda,clienteOperacionalId:"legado"},"novo","empresa-a"),false);
  assert.equal(parcelaTransferida("cliente-a",venda,"venda-a",parcela),true);
  assert.equal(parcelaTransferida("cliente-a",venda,"venda-a",{...parcela,vendaId:"outra"}),false);
  assert.equal(parcelaTransferida("cliente-a",venda,"venda-a",{...parcela,clienteOperacionalId:"legado"}),false);
});

test("consulta recupera contratos canônicos antigos sem referências na ficha, sem divulgar aliases ou outro tenant",async()=>{
  const { criarConsultaTransferida } = require("../functions/transferred-collection-scope");
  const dados=new Map();
  const tenant="empresa-a",uid="novo",clienteId="can";
  dados.set("usuarios/"+uid,{authUid:uid,clientePlataformaId:tenant,acessoLiberado:true,cargoChave:"vendedor"});
  dados.set("clientes_operacionais/"+clienteId,{clientePlataformaId:tenant,vendedorAuthUid:uid,transferidoParaAuthUid:uid,
    transferidoDeAuthUid:"anterior",transferidoEm:"hoje",clienteLegadoId:"leg",ultimaVendaId:"v2"});
  dados.set("clientes_operacionais/fora",{clientePlataformaId:"empresa-b",vendedorAuthUid:uid,transferidoParaAuthUid:uid,
    transferidoDeAuthUid:"anterior",transferidoEm:"hoje"});
  const venda={clientePlataformaId:tenant,vendedorAuthUid:"anterior",statusVenda:"ATIVA"};
  for(const [id,extra] of [
    ["v1",{clienteOperacionalId:clienteId,clienteId}],
    ["v2",{clienteId}],
    ["alias",{clienteId:"leg"}],
    ["divergente",{clienteId,clienteOperacionalId:"outro"}],
    ["outra",{clienteId,clientePlataformaId:"empresa-b"}],
    ["cancelada",{clienteId,statusVenda:"CANCELADA"}],
    ["em-recuperacao",{clienteId,recuperacaoCreditoId:"rc"}]
  ]) dados.set("vendas/"+id,{...venda,...extra});
  dados.set("parcelas/p1",{...venda,vendaId:"v1",clienteId});
  dados.set("parcelas/p2",{...venda,vendaId:"v2",clienteId});
  dados.set("parcelas/indevida",{...venda,vendaId:"v1",clienteId:"outro"});
  const snapshot=path=>({id:path.split("/")[1],exists:dados.has(path),data:()=>dados.get(path)});
  const db={
    collection:col=>({
      doc:id=>({path:col+"/"+id}),
      where:(field,op,value)=>({limit:max=>({col,field,op,value,max})})
    }),
    runTransaction:fn=>fn({get:async ref=>{
      if(ref.path)return snapshot(ref.path);
      assert.equal(ref.op,"==");
      const docs=[...dados.keys()].filter(path=>path.startsWith(ref.col+"/")&&dados.get(path)[ref.field]===ref.value)
        .slice(0,ref.max).map(snapshot);
      return {docs,size:docs.length};
    }})
  };
  class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code;}}
  const consultar=criarConsultaTransferida({db,functions:{https:{HttpsError}}});
  const consulta=()=>consultar({clientesIds:[clienteId,"fora",clienteId]},{auth:{uid}});
  const antes=structuredClone([...dados]);
  let resultado=await consulta();
  assert.deepEqual(resultado.vendas.map(v=>v.id).sort(),["v1","v2"]);
  assert.deepEqual(resultado.parcelas.map(p=>p.id).sort(),["p1","p2"]);
  assert.deepEqual([...dados],antes,"consulta não reescreve autoria nem histórico");
  delete dados.get("clientes_operacionais/"+clienteId).ultimaVendaId;
  resultado=await consulta();
  assert.deepEqual(resultado.vendas.map(v=>v.id).sort(),["v1","v2"]);
  dados.get("clientes_operacionais/"+clienteId).vendedorAuthUid="terceiro";
  assert.deepEqual((await consulta()).vendas,[]);
});
