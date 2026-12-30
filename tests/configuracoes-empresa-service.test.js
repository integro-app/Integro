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
    ["configuracoes_empresas/tenant-a", { empresa:{nomeExibicao:"Oficial",fusoHorario:"America/Manaus"},dashboard:{periodoPadrao:"7_DIAS"}, financeiro:{formasPagamento:["PIX"]} }]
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
  const legado={recebimentoNormal:"NAO_DEFINIDO",recuperacao:"CAIXA_GERAL"};
  records.set("configuracoes_empresas/tenant-b",{destinosRecebimento:legado});
  const antes=writes.length;
  await assert.rejects(salvarDestinosRecebimento({clientePlataformaId:"tenant-b",destinos:legado},b),{code:"invalid-argument"});
  assert.equal(writes.length,antes);
  assert.deepEqual(records.get("configuracoes_empresas/tenant-b").destinosRecebimento,legado);
  const outros={recebimentoNormal:"NAO_DEFINIDO",recuperacao:"REPASSE_VENDEDOR"};
  await salvarDestinosRecebimento({clientePlataformaId:"tenant-b",destinos:outros},b);
  await salvar({config:{empresa:{nomeExibicao:"Forjado",fusoHorario:"America/Recife"},destinosRecebimento:{recebimentoNormal:"CAIXA_GERAL",recuperacao:"REPASSE_VENDEDOR"}}},a);
  const ca=records.get("configuracoes_empresas/tenant-a"), cb=records.get("configuracoes_empresas/tenant-b");
  assert.deepEqual(ca.destinosRecebimento,destinos);
  assert.deepEqual(ca.empresa,{nomeExibicao:"Oficial",fusoHorario:"America/Manaus"});
  assert.deepEqual(cb.destinosRecebimento,outros);
  assert.deepEqual(ca.dashboard,{periodoPadrao:"7_DIAS"});
  assert.deepEqual(ca.financeiro,{formasPagamento:["PIX"]});
  assert.equal(ca.destinoRecebimentoAtualizadoPorUid,"admin-a");
  assert.ok(writes.every(key=>key.startsWith("configuracoes_empresas/")));
});

test("tela de destinos oferece somente opções operacionais da recuperação e sinaliza escolha antiga",()=>{
  const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
  const source=fs.readFileSync(path.join(__dirname,"..","js","configuracoes-master-local.js"),"utf8");
  const trecho=source.slice(source.indexOf("  function renderDestinosRecebimento"),source.indexOf("  global.salvarDestinosRecebimentoIntegro"));
  const ctx={global:{IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"})}},usuario:()=>({}),saveBar:()=>"<button>Salvar destinos</button>"};
  vm.runInNewContext(trecho,ctx);
  const render=recuperacao=>ctx.renderDestinosRecebimento({destinosRecebimento:{recebimentoNormal:"CAIXA_GERAL",recuperacao}});
  const options=html=>html.match(/<select name="recuperacao"[^>]*>([\s\S]*?)<\/select>/)[1];
  for(const selected of ["CAIXA_RECUPERACAO","REPASSE_VENDEDOR","NAO_DEFINIDO"]){
    const html=render(selected);
    const op=options(html);
    assert.doesNotMatch(op,/value="CAIXA_GERAL"/);
    assert.match(op,new RegExp('value="'+selected+'"[^>]*selected'));
    assert.match(html,/<select name="recebimentoNormal">[\s\S]*value="CAIXA_GERAL" selected/);
    assert.match(html,/exige caixa aberto/);
    assert.doesNotMatch(html,/repasse ao vendedor não recebem/);
  }
  const old=render("CAIXA_GERAL");
  assert.match(options(old),/<option value="" disabled selected>/);
  assert.match(old,/Destino anterior indisponível/);
  assert.doesNotMatch(options(old),/value="CAIXA_GERAL"/);
});

test("janela de abertura opt-in usa horário de São Paulo, preserva retroativas e padrão",()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../functions/box-lifecycle.js"),"utf8");
 const a=source.indexOf("function janelaAberturaPermitida("),b=source.indexOf("function criarCicloCaixa(",a);
 const permitted=vm.runInNewContext(source.slice(a,b)+";janelaAberturaPermitida",{Intl,Date});
 const date="2026-12-30",config={operacao:{restringirHorarioAbertura:true,diasTrabalho:[3],horarioInicio:"08:00",horarioFim:"20:00"}};
 assert.equal(permitted({},date,new Date("2026-12-30T03:00:00Z")),true);
 assert.equal(permitted(config,date,new Date("2026-12-30T10:59:00Z")),false);
 assert.equal(permitted(config,date,new Date("2026-12-30T11:00:00Z")),true);
 assert.equal(permitted(config,date,new Date("2026-12-30T22:59:00Z")),true);
 assert.equal(permitted(config,date,new Date("2026-12-30T23:00:00Z")),false);
 assert.equal(permitted(config,"2026-12-31",new Date("2026-12-31T12:00:00Z")),false);
 assert.equal(permitted(config,"2026-12-29",new Date("2026-12-30T03:00:00Z")),true);
 assert.equal(permitted({...config,operacao:{...config.operacao,horarioInicio:"99:00"}},date,new Date("2026-12-30T12:00:00Z")),false);
 assert.equal(Configuracoes.normalizar({operacao:{restringirHorarioAbertura:true}}).operacao.restringirHorarioAbertura,true);
 assert.equal(Configuracoes.normalizar({}).operacao.restringirHorarioAbertura,false);
 const open=source.slice(source.indexOf("  async function abrir("),source.indexOf("  async function reabrir("));
 assert.ok(open.indexOf('modo:"IDEMPOTENTE"')<open.indexOf("janelaAberturaPermitida(configSnap"));
 assert.match(open,/transaction.get\(db.collection\("configuracoes_empresas"\).doc\(who.tenant\)\)/);
});
