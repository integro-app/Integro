const test = require("node:test");
const assert = require("node:assert/strict");
const Configuracoes = require("../js/services/configuracoes-empresa-service.js");

test("configuracoes: aplica padroes operacionais seguros", () => {
  const config = Configuracoes.normalizar({});
  assert.equal(config.regrasOperacionais.vendaExigeCaixaAberto, true);
  assert.equal(config.regrasOperacionais.vendaExigeCadastroCompleto, true);
  assert.equal(config.regrasOperacionais.exclusaoClienteComHistorico, false);
  assert.equal(config.clientes.atraso.vermelhoDias, 15);
  assert.ok(config.leads.status.some(item => item.chave === "CONVERTIDO"));
});

test("configuracoes: normaliza status e remove duplicidade", () => {
  const config = Configuracoes.normalizar({
    clientes: { status: [
      { nome: "Em analise", cor: "#FF8A00" },
      { chave: "EM_ANALISE", nome: "Duplicado", cor: "invalida" }
    ] }
  });
  assert.deepEqual(config.clientes.status, [
    { chave: "EM_ANALISE", nome: "Em analise", cor: "#ff8a00", ativo: true }
  ]);
});

test("configuracoes: rejeita faixas de atraso fora de ordem", () => {
  assert.throws(() => Configuracoes.validar({
    clientes: { atraso: { amareloDias: 10, laranjaDias: 5, vermelhoDias: 15 } }
  }), /faixas de atraso devem ser crescentes/i);
});

test("configuracoes: rejeita intervalo de score invalido", () => {
  assert.throws(() => Configuracoes.validar({
    clientes: { score: { minimo: 100, maximo: 50 } }
  }), /score mínimo deve ser menor/i);
});

test("configuracoes: inclui empresa operacao financeiro e relatorios", () => {
  const config = Configuracoes.normalizar({});
  assert.equal(config.empresa.fusoHorario, "America/Sao_Paulo");
  assert.deepEqual(config.operacao.diasTrabalho, [1, 2, 3, 4, 5, 6]);
  assert.equal(config.financeiro.ingressoExigeAprovacao, true);
  assert.equal(config.relatorios.tipos.financeiro, true);
});

test("configuracoes: exige jornada operacional valida", () => {
  assert.throws(() => Configuracoes.validar({ operacao: { diasTrabalho: [], horarioInicio: "08:00", horarioFim: "18:00" } }), /ao menos um dia/i);
  assert.throws(() => Configuracoes.validar({ operacao: { diasTrabalho: [1], horarioInicio: "18:00", horarioFim: "08:00" } }), /horário final/i);
});

test("destinos de recebimento: preferências independentes, permitidas só ao Master Local da empresa", async () => {
  const { criarConfiguracoesV27 } = require("../functions/v27-config");
  const records = new Map([
    ["usuarios/admin-a", { authUid:"admin-a", perfil:"master_local", clientePlataformaId:"tenant-a" }],
    ["usuarios/admin-b", { authUid:"admin-b", perfil:"master_local", clientePlataformaId:"tenant-b" }],
    ["usuarios/gestor-a", { authUid:"gestor-a", perfil:"gerente", clientePlataformaId:"tenant-a", permissoes:{configuracoes:true} }],
    ["configuracoes_empresas/tenant-a", { dashboard:{periodoPadrao:"7_DIAS"}, financeiro:{formasPagamento:["PIX"]} }]
  ]);
  const writes = [];
  const db = { collection: name => ({ doc: id => ({
    get: async () => ({ exists:records.has(name+"/"+id), id, data:()=>records.get(name+"/"+id) }),
    set: async (data,{merge}) => {
      assert.equal(merge,true);
      const key=name+"/"+id;
      writes.push(key);records.set(key,{...records.get(key),...data});
    }
  }) }) };
  db.runTransaction = async fn => fn({get:ref=>ref.get(),set:(ref,...args)=>ref.set(...args)});
  class HttpsError extends Error { constructor(code,message){ super(message);this.code=code; } }
  const { salvarDestinosRecebimento, salvar } = criarConfiguracoesV27({
    admin:{firestore:{FieldValue:{serverTimestamp:()=>"timestamp"}}},functions:{https:{HttpsError}},db
  });
  const a={auth:{uid:"admin-a"}}, b={auth:{uid:"admin-b"}};
  const destinos={recebimentoNormal:"CAIXA_VENDEDOR",recuperacao:"CAIXA_RECUPERACAO"};
  await assert.rejects(salvarDestinosRecebimento({clientePlataformaId:"tenant-b",destinos},a),{code:"permission-denied"});
  await assert.rejects(salvarDestinosRecebimento({clientePlataformaId:"tenant-a",destinos},{auth:{uid:"gestor-a"}}),{code:"permission-denied"});
  await assert.rejects(salvarDestinosRecebimento({clientePlataformaId:"tenant-a",destinos:{...destinos,recebimentoNormal:"CAIXA_RECUPERACAO"}},a),{code:"invalid-argument"});
  assert.deepEqual(writes,[]);
  assert.deepEqual((await salvarDestinosRecebimento({clientePlataformaId:"tenant-a",destinos},a)).destinosRecebimento,destinos);
  const outros={recebimentoNormal:"NAO_DEFINIDO",recuperacao:"CAIXA_GERAL"};
  await salvarDestinosRecebimento({clientePlataformaId:"tenant-b",destinos:outros},b);
  await salvar({config:{destinosRecebimento:{recebimentoNormal:"CAIXA_GERAL",recuperacao:"REPASSE_VENDEDOR"}}},a);
  const ca=records.get("configuracoes_empresas/tenant-a"), cb=records.get("configuracoes_empresas/tenant-b");
  assert.deepEqual(ca.destinosRecebimento,destinos);
  assert.deepEqual(cb.destinosRecebimento,outros);
  assert.deepEqual(ca.dashboard,{periodoPadrao:"7_DIAS"});
  assert.deepEqual(ca.financeiro,{formasPagamento:["PIX"]});
  assert.equal(ca.destinoRecebimentoAtualizadoPorUid,"admin-a");
  assert.ok(writes.every(key=>key.startsWith("configuracoes_empresas/")));
});
