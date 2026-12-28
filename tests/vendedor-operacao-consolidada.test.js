"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const operacao = require(path.join(__dirname, "..", "js", "vendedor-operacao.js"));

const usuario = { id: "vend-1", authUid: "auth-1", clientePlataformaId: "tenant-1" };

function base(overrides = {}) {
  return {
    clientes: [
      { id: "cli-1", nome: "Maria da Silva", apelido: "Dona Maria", telefone: "11999990000", saldoDevedor: 180, vendedorId: "vend-1", clientePlataformaId: "tenant-1" },
      { id: "cli-2", nome: "Quitado", saldoDevedor: 0.01, vendedorId: "vend-1", clientePlataformaId: "tenant-1" },
      { id: "cli-3", nome: "Outro vendedor", saldoDevedor: 500, vendedorId: "vend-2", clientePlataformaId: "tenant-1" }
    ],
    vendas: [
      { id: "venda-1", clienteId: "cli-1", saldoDevedor: 180, valorParcela: 60, quantidadeParcelas: 4, vendedorId: "vend-1", clientePlataformaId: "tenant-1", status: "ATIVA" }
    ],
    parcelas: [
      { id: "p1", vendaId: "venda-1", numeroParcela: 1, valor: 60, valorPago: 60, status: "PAGA", dataVencimento: "2026-08-01", vendedorId: "vend-1", clientePlataformaId: "tenant-1" },
      { id: "p2", vendaId: "venda-1", numeroParcela: 2, valor: 60, valorPago: 0, status: "PENDENTE", dataVencimento: "2026-08-02", vendedorId: "vend-1", clientePlataformaId: "tenant-1" }
    ],
    pagamentosHoje: [],
    historico: [],
    usuario,
    hoje: "2026-08-03",
    ...overrides
  };
}

test("carteira lista somente clientes do vendedor com saldo maior que R$ 0,01", () => {
  const lista = operacao.montarCarteira(base());
  assert.equal(lista.length, 1);
  assert.equal(lista[0].clienteId, "cli-1");
  assert.equal(lista[0].saldoDevedor, 180);
});

test("card operacional calcula atraso, valor esperado, pagamento e situação diária", () => {
  const lista = operacao.montarCarteira(base({
    pagamentosHoje: [{ vendaId: "venda-1", valorPago: 25, data: "2026-08-03", vendedorId: "vend-1", clientePlataformaId: "tenant-1" }]
  }));
  const item = lista[0];
  assert.equal(item.valorParcela, 60);
  assert.equal(item.valorPagoHoje, 25);
  assert.equal(item.pagoHoje, true);
  assert.equal(item.naoPagoHoje, false);
  assert.equal(item.situacao, "ATRASADO");
  assert.equal(item.diasIndicador, 1);
  assert.equal(operacao.statusVisual(item).chave, "PAGO");
});

test("não pagamento do dia usa barra vermelha quando não houve pagamento", () => {
  const lista = operacao.montarCarteira(base({
    historico: [{ vendaId: "venda-1", tipo: "NAO_PAGAMENTO", data: "2026-08-03", vendedorId: "vend-1", clientePlataformaId: "tenant-1" }]
  }));
  assert.equal(lista[0].naoPagoHoje, true);
  assert.equal(operacao.statusVisual(lista[0]).chave, "NAO_PAGO");
});


test("venda legada sem vendedor explícito é aceita quando o cliente pertence ao vendedor", () => {
  const dados = base({
    vendas: [
      { id: "venda-legada", clienteId: "cli-1", saldoDevedor: 180, valorParcela: 60, quantidadeParcelas: 4, clientePlataformaId: "tenant-1", status: "ATIVA" }
    ],
    parcelas: [
      { id: "p-legada", vendaId: "venda-legada", numeroParcela: 1, valor: 60, status: "PENDENTE", dataVencimento: "2026-08-03", clientePlataformaId: "tenant-1" }
    ]
  });
  const lista = operacao.montarCarteira(dados);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].vendaId, "venda-legada");
  assert.equal(lista[0].clienteId, "cli-1");
  assert.equal(lista[0].comCobrancaHoje, true);
});

test("vínculo vazio não libera carteira de outro vendedor", () => {
  assert.equal(operacao.pertenceAoVendedor({}, usuario), false);
  assert.equal(operacao.pertenceAoVendedor({ vendedorId: "vend-2" }, usuario), false);
  assert.equal(operacao.pertenceAoVendedor({ vendedorId: "vend-1" }, usuario), true);
});

test("vendedor.html carrega uma única camada autoritativa de operação", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "vendedor.html"), "utf8");
  const cssOperacao = html.match(/css\/vendedor-operacao\.css\?v=[^"\']+/g) || [];
  const jsOperacao = html.match(/js\/vendedor-operacao\.js\?v=[^"\']+/g) || [];
  assert.equal(cssOperacao.length, 1);
  assert.equal(jsOperacao.length, 1);
  assert.doesNotMatch(html, /integro-operacao-vendedor-carteira-devedora-20260802/);
});


test("pagamento legado sem caixaId permanece pago ao reabrir o caixa em sua data operacional", () => {
  const pagamentosHoje = [{
    id: "legado-1", vendaId: "venda-1", clientePlataformaId: "tenant-1",
    vendedorId: "vend-1", valorCentavos: 6000, status: "CONFIRMADO", dataOperacional: "2026-08-03"
  }];
  const lista = operacao.montarCarteira(base({
    pagamentosHoje, caixaId: "caixa-reaberto", hoje: "2026-08-03"
  }));
  assert.equal(lista[0].pagoHoje, true);
  assert.equal(lista[0].valorPagoHoje, 60);
  assert.equal(lista[0].pendenteHoje, false);
});

test("pagamento com caixaId explícito de outro caixa nunca vira baixa do caixa atual", () => {
  const lista = operacao.montarCarteira(base({
    caixaId: "caixa-atual", hoje: "2026-08-03",
    pagamentosHoje: [
      { id: "outro", vendaId: "venda-1", clientePlataformaId: "tenant-1",
        vendedorId: "vend-1", caixaId: "caixa-antigo", dataOperacional: "2026-08-03",
        valorCentavos: 6000, status: "CONFIRMADO" },
      { id: "indefinido", vendaId: "venda-1", clientePlataformaId: "tenant-1",
        vendedorId: "vend-1", valorCentavos: 3000, status: "CONFIRMADO" }
    ]
  }));
  assert.equal(lista[0].pagoHoje, false);
  assert.equal(lista[0].valorPagoHoje, 0);
  assert.equal(lista[0].pendenteHoje, true);
});

test("não pagamento legado datado é preservado; registro de outro caixa não baixa cobrança", () => {
  const dia="2026-08-03";
  const criado = {vendaId:"venda-1",tipo:"NAO_PAGAMENTO",dataOperacional:dia,
    vendedorId:"vend-1",clientePlataformaId:"tenant-1"};
  assert.equal(operacao.montarCarteira(base({
    caixaId:"caixa-novo", historico:[criado]
  }))[0].naoPagoHoje, true);
  assert.equal(operacao.montarCarteira(base({
    caixaId:"caixa-novo", historico:[{...criado,caixaId:"caixa-velho"}]
  }))[0].naoPagoHoje, false);
});

test("consulta de pagamentos prioriza caixa aberto e só aceita legado da data operacional", async () => {
  const vm=require("node:vm");
  const perfis=fs.readFileSync(path.join(__dirname,"..","js","perfis-unificados.js"),"utf8");
  const inicio=perfis.indexOf("  async function carregarPagamentosHojePorPerfil(");
  const fim=perfis.indexOf("  async function carregarUsuariosPorPerfil(",inicio);
  assert.ok(inicio>=0 && fim>inicio);
  const payments=[
    {id:"p-atual",caixaId:"caixa-reaberto",dataOperacional:"2026-08-03"},
    {id:"p-outro",caixaId:"caixa-outro",dataOperacional:"2026-08-03"},
    {id:"p-legado",dataOperacional:"2026-08-03"},
    {id:"p-errado",dataOperacional:"2026-08-05"},
    {id:"p-sem-data"},
    {id:"p-alias",idCaixa:"caixa-reaberto",dataOperacional:"2026-08-05"}
  ];
  const contexto={
    window:{IntegroOperacional:{hojeSP:()=>"2026-08-05"},
      caixaAtual:{id:"caixa-reaberto",status:"REABERTO",ativo:true,dataOperacional:"2026-08-03"}},
    CONFIG:{COLECOES:{PAGAMENTOS:"pagamentos"},LIMITS:{PAGAMENTOS:500}},
    acesso:()=>({perfil:"vendedor"}),
    caixaPertenceAoVendedor:caixa=>caixa.id==="caixa-reaberto",
    statusCaixa:caixa=>caixa.status,
    carregarColecaoPorPerfil:async()=>payments
  };
  const consultar=vm.runInNewContext(perfis.slice(inicio,fim)+";carregarPagamentosHojePorPerfil",contexto);
  const lista=await consultar([contexto.window.caixaAtual]);
  assert.deepEqual(Array.from(lista,p=>p.id),["p-atual","p-legado","p-alias"]);
});

test("refresh parcial usa caixas recém-carregados antes de selecionar pagamentos", async () => {
  const vm=require("node:vm");
  const arquivo=fs.readFileSync(path.join(__dirname,"..","js","vendedor-unificado.js"),"utf8");
  const inicio=arquivo.indexOf("  async function refreshOperacaoVendedorParcial(");
  const fim=arquivo.indexOf("  function idCliente(",inicio);
  assert.ok(inicio>=0 && fim>inicio);
  const recebido=[];
  const parcelas=[];
  const state={
    getClientes:()=>[],getCaixas:()=>[{id:"caixa-antigo"}],
    setClientes(){},setCaixas(){},setVendas(){},setPagamentos(){},setParcelas(){},setHistoricoCobrancas(){}
  };
  const svc={
    carregarClientesPorPerfil:async()=>[],
    carregarCaixasVendedor:async()=>[{id:"caixa-novo",status:"ABERTO"}],
    carregarVendasVendedor:async()=>[],
    carregarPagamentosHojePorPerfil:async caixas=>{
      recebido.push(...caixas.map(c=>c.id));return [];
    },
    carregarColecaoPorPerfil:async (colecao, limite, opcoes)=>{
      if(colecao==="parcelas") parcelas.push(opcoes);
      return [];
    }
  };
  let renders=0;
  const window={IntegroPerfisUnificados:svc,CONFIG:{COLECOES:{},LIMITS:{}},
    renderCobrancas:()=>{renders++;}};
  const contexto={window,State:state,abaAtual:"cobrancas",
    caches(){},recalcularDashboardVendedor(){},
    mesclarVendasConfirmadas: vendas => vendas,
    document:{dispatchEvent(){}},CustomEvent:class{constructor(name){this.type=name;}},
    console};
  const atualizar=vm.runInNewContext(
    "let refreshOperacaoPromessa=null;"+arquivo.slice(inicio,fim)+";refreshOperacaoVendedorParcial",
    contexto
  );
  await atualizar({render:"cobrancas"});
  assert.deepEqual(recebido,["caixa-novo"]);
  assert.equal(renders,1);
  assert.equal(parcelas[0],undefined);
  await atualizar({render:"vendas"});
  assert.equal(parcelas[1].forcar,true);
  assert.equal(parcelas[1].cacheMs,0);
  assert.equal(renders,2,"se o vendedor abriu Cobranças durante o refresh, atualizar a aba visível");
});

test("vendedor não vê cobrança histórica de cliente transferido para outra carteira",()=>{
  const dados=base({
    clientes:[{id:"cli-1",vendedorAuthUid:"auth-2",vendedorId:"vend-1",clientePlataformaId:"tenant-1",saldoDevedor:180}],
    vendas:[{id:"venda-1",clienteId:"cli-1",vendedorAuthUid:"auth-1",vendedorId:"vend-1",clientePlataformaId:"tenant-1",saldoDevedor:180,status:"ATIVA"}]
  });
  assert.deepEqual(operacao.montarCarteira(dados),[]);
});
test("nova carteira vê venda antiga referenciada no cliente transferido",()=>{
  const dados=base({
    clientes:[{id:"cli-1",vendedorAuthUid:"auth-1",vendedorId:"vend-1",clientePlataformaId:"tenant-1",saldoDevedor:180}],
    vendas:[{id:"venda-antiga",clienteId:"cli-1",vendedorAuthUid:"auth-anterior",vendedorId:"vend-antigo",clientePlataformaId:"tenant-1",saldoDevedor:180,status:"ATIVA"}],
    parcelas:[{id:"p-1",vendaId:"venda-antiga",vendedorAuthUid:"auth-anterior",clientePlataformaId:"tenant-1",dataVencimento:"2026-08-03",valorCentavos:6000,status:"PENDENTE"}]
  });
  const carteira=operacao.montarCarteira(dados);
  assert.equal(carteira.length,1);
  assert.equal(carteira[0].vendaId,"venda-antiga");
  assert.equal(carteira[0].comCobrancaHoje,true);
});
test("venda de outro cliente não reaparece só pelo vendedor histórico",()=>{
  const dados=base({
    clientes:[],
    vendas:[{id:"venda-1",clienteId:"cli-fora",vendedorId:"vend-1",clientePlataformaId:"tenant-1",saldoDevedor:300,status:"ATIVA"}]
  });
  assert.deepEqual(operacao.montarCarteira(dados),[]);
});


test("cliente quitado não aparece em Cobranças por saldo residual de venda antiga",()=>{
 const dados=base({
   clientes:[{id:"cli-1",nome:"Cliente quitado",vendedorId:"vend-1",statusCliente:"QUITADO",saldoDevedorCentavos:0,clientePlataformaId:"tenant-1"}],
   vendas:[{id:"venda-antiga",clienteId:"cli-1",vendedorId:"vend-1",statusVenda:"ATIVA",
     saldoDevedorCentavos:15000,clientePlataformaId:"tenant-1"}],
   parcelas:[{id:"parcela-antiga",vendaId:"venda-antiga",statusParcela:"PENDENTE",
     dataVencimento:"2026-08-03",valorCentavos:5000,clientePlataformaId:"tenant-1"}]
 });
 assert.equal(operacao.montarCarteira(dados).length,0);
});

test("carteira transferida mantém os contratos anteriores distintos para a baixa correta",()=>{
  const cli={id:"cli-1",nome:"Cliente transferido",vendedorAuthUid:"auth-1",clientePlataformaId:"tenant-1",
    transferidoDeAuthUid:"auth-anterior",transferidoParaAuthUid:"auth-1",transferidoEm:"2026-08-03",saldoDevedor:120};
  const venda={clienteId:cli.id,vendedorAuthUid:"auth-anterior",clientePlataformaId:"tenant-1",status:"ATIVA"};
  const dados=base({clientes:[cli],vendas:[{...venda,id:"antiga",saldoDevedor:90},{...venda,id:"recente",saldoDevedor:30}],
    parcelas:[{...venda,id:"parcela-antiga",vendaId:"antiga",dataVencimento:"2026-08-03",valorCentavos:3000,status:"PENDENTE"},
      {...venda,id:"parcela-recente",vendaId:"recente",dataVencimento:"2026-08-03",valorCentavos:3000,status:"PENDENTE"}]});
  const carteira=operacao.montarCarteira(dados);
  assert.deepEqual(carteira.map(c=>[c.vendaId,c.clienteId,c.parcelas[0].id,c.saldoDevedor]),
    [["antiga",cli.id,"parcela-antiga",90],["recente",cli.id,"parcela-recente",30]]);
  assert.ok(carteira.every(x=>x.contratoTransferidoMultiplo&&x.podeOperar&&x.pendenteHoje));
  assert.deepEqual(operacao.montarCarteira({...dados,usuario:{...usuario,authUid:"auth-anterior"}}),[]);
  // Pagamento no caixa do novo responsável não baixa o outro contrato.
  const recebida=operacao.montarCarteira({...dados,caixaId:"novo-caixa",
    pagamentosHoje:[{vendaId:"antiga",parcelaId:"parcela-antiga",caixaId:"novo-caixa",
      clientePlataformaId:"tenant-1",vendedorAuthUid:"auth-1",valorCentavos:3000,dataOperacional:"2026-08-03"}]});
  assert.equal(recebida.find(x=>x.vendaId==="antiga").pagoHoje,true);
  assert.equal(recebida.find(x=>x.vendaId==="recente").pagoHoje,false);
});

test("quitação e renovação no mesmo dia preservam dois contratos e pagamento separado",()=>{
  const cli={id:"cli-1",nome:"Cliente Teste",vendedorId:"vend-1",clientePlataformaId:"tenant-1",
    saldoDevedor:115,vendaAtivaId:"renovada",ultimaVendaId:"renovada",statusCliente:"ATIVO"};
  const comum={clienteId:cli.id,vendedorId:"vend-1",clientePlataformaId:"tenant-1"};
  // O backend grava criadoEm como Timestamp, sem criadoEmMs. A consulta pode
  // apresentar o contrato original primeiro e não determina qual ficou ativo.
  const antiga={...comum,id:"primeira",tipoVenda:"NOVA",statusVenda:"QUITADO",saldoDevedorCentavos:0,
    valorParcelaCentavos:2800,quantidadeParcelas:10,criadoEmTexto:"2026-08-03T14:00:00Z"};
  const renovada={...comum,id:"renovada",tipoVenda:"RENOVACAO",statusVenda:"ATIVA",saldoDevedorCentavos:11500,
    valorParcelaCentavos:2300,quantidadeParcelas:5,criadoEmTexto:"2026-08-03T17:00:00Z"};
  const dados=base({clientes:[cli],vendas:[antiga,renovada],caixaId:"caixa-atual",
    parcelas:[{...comum,id:"parcela-antiga",vendaId:antiga.id,dataVencimento:"2026-08-03",valorCentavos:2800,
      valorPagoCentavos:2800,status:"PAGA"},
      {...comum,id:"parcela-nova",vendaId:renovada.id,dataVencimento:"2026-08-04",valorCentavos:2300,status:"PENDENTE"}],
    pagamentosHoje:[{...comum,vendaId:antiga.id,parcelaId:"parcela-antiga",caixaId:"caixa-atual",
      valorCentavos:28000,status:"CONFIRMADO",dataOperacional:"2026-08-03"}]});
  const lista=operacao.montarCarteira(dados);
  assert.equal(lista.length,2);
  const novo=lista.find(v=>v.vendaId==="renovada"), anterior=lista.find(v=>v.vendaId==="primeira");
  assert.ok(novo.renovacaoNoDia && !novo.quitacaoAnterior && !novo.pagoHoje);
  assert.equal(novo.saldoDevedor,115);
  assert.equal(novo.valorPagoHoje,0);
  assert.equal(novo.parcelas[0].id,"parcela-nova");
  assert.ok(anterior.renovacaoNoDia && anterior.quitacaoAnterior && anterior.pagoHoje);
  assert.equal(anterior.saldoDevedor,0);
  assert.equal(anterior.valorPagoHoje,280);
  assert.equal(anterior.parcelas[0].id,"parcela-antiga");
  assert.deepEqual(operacao.montarCarteira({...dados,vendas:[renovada,antiga]}).map(x=>x.vendaId).sort(),["primeira","renovada"]);
  assert.deepEqual(operacao.montarCarteira({...dados,pagamentosHoje:[]}).map(x=>x.vendaId),["renovada"]);
});

test("primeira cobrança amanhã não vira rota nem com recebimento antecipado, mas permanece na carteira",()=>{
 const dados=base();
 dados.vendas[0].dataPrimeiraCobranca="2026-08-04";
 dados.parcelas=[{...dados.parcelas[0],dataVencimento:"2026-08-04",status:"PENDENTE",valorPago:0}];
 for(const frequencia of ["DIARIA","SEMANAL","QUINZENAL","MENSAL"]){
   dados.vendas[0].frequencia=frequencia;
   const [item]=operacao.montarCarteira(dados);
   assert.equal(item.cobrancaIniciada,false);
   assert.equal(item.comCobrancaHoje,false);
   assert.equal(item.pendenteHoje,false);
   assert.equal(item.saldoDevedor,180);
   assert.equal(item.podeOperar,true);
   const [adiantado]=operacao.montarCarteira({...dados,pagamentosHoje:[{vendaId:"venda-1",parcelaId:"p1",valorPago:25,data:"2026-08-03",vendedorId:"vend-1",clientePlataformaId:"tenant-1"}]});
   assert.equal(adiantado.valorPagoHoje,25);
   assert.equal(adiantado.pagoHoje,true);
   assert.equal(adiantado.comCobrancaHoje,false);
   const resumo=operacao.resumoHoje({carteira:[adiantado],pagamentos:[{vendaId:"venda-1",valorPago:25,data:"2026-08-03",vendedorId:"vend-1",clientePlataformaId:"tenant-1"}],usuario,hoje:dados.hoje});
   assert.equal(resumo.previstoHoje,0); assert.equal(resumo.visitados,0); assert.equal(resumo.recebidoHoje,25);
   const [vencimento]=operacao.montarCarteira({...dados,hoje:"2026-08-04"});
   assert.equal(vencimento.comCobrancaHoje,true);
   assert.equal(vencimento.pendenteHoje,true);
 }
 // A data contratada protege a rota também se uma consulta legada trouxer
 // parcela conflitante ou os vencimentos ainda não tiverem sincronizado.
 assert.equal(operacao.montarCarteira({...dados,parcelas:base().parcelas})[0].comCobrancaHoje,false);
 assert.equal(operacao.montarCarteira({...dados,parcelas:[]})[0].comCobrancaHoje,false);
 assert.equal(operacao.montarCarteira({...dados,parcelas:[],hoje:"2026-08-04"})[0].comCobrancaHoje,true);
});

test("render de Cobranças não exibe a venda futura mesmo com busca, filtro carteira completa ou baixa antecipada",()=>{
 const vm=require("node:vm");
 const source=fs.readFileSync(path.join(__dirname,"..","js","vendedor-operacao.js"),"utf8");
 const dados=base(); dados.vendas[0].dataPrimeiraCobranca="2026-08-04";
 dados.parcelas=[{...dados.parcelas[0],status:"PENDENTE",valorPago:0,dataVencimento:"2026-08-04"}];
 const elementos={listaCobrancas:{innerHTML:""},filtroCobrancaCarteiraCompleta:{checked:true},buscaCobrancaInput:{value:"Maria"}};
 const contagem={dataset:{cobrancaContagem:"pagos"},textContent:""};
 const window={document:{getElementById:id=>elementos[id]||null,querySelectorAll:sel=>sel==="[data-cobranca-contagem]"?[contagem]:[],addEventListener(){}},
   clientesCache:dados.clientes,vendasCache:dados.vendas,parcelasCache:dados.parcelas,
   pagamentosHojeCache:[{vendaId:"venda-1",valorPago:25,data:"2026-08-03",vendedorId:"vend-1",clientePlataformaId:"tenant-1"}],
   usuarioLogado:usuario,obterDataCaixaVendedor:()=>dados.hoje};
 vm.runInNewContext(source,{window});
 assert.equal(window.montarCobrancasPorVenda().length,1,"carteira integral disponível ao fluxo de pagamento");
 assert.equal(window.renderCobrancas().length,0);
 assert.doesNotMatch(elementos.listaCobrancas.innerHTML,/Dona Maria/);
 assert.equal(contagem.textContent,"0");
 elementos.filtroCobrancaCarteiraCompleta.checked=false;
 assert.equal(window.renderCobrancas().length,0);
 dados.hoje="2026-08-04";
 assert.equal(window.renderCobrancas().length,1);
 assert.match(elementos.listaCobrancas.innerHTML,/Dona Maria/);
});

test("baixa confirmada recompõe dados, filtros e ordenação sem recriar cartões vizinhos; nova sessão não reutiliza DOM",()=>{
 const vm=require("node:vm");
 const source=fs.readFileSync(path.join(__dirname,"..","js","vendedor-operacao.js"),"utf8");
 const dados=base();
 dados.clientes=[dados.clientes[0],{...dados.clientes[0],id:"cli-4",nome:"Outro próprio",apelido:"Outro próprio"}];
 dados.vendas=[dados.vendas[0],{...dados.vendas[0],id:"venda-4",clienteId:"cli-4"}];
 dados.parcelas=[dados.parcelas[1],{...dados.parcelas[1],id:"p4",vendaId:"venda-4"}];
 let cartoes=[],sessao="S1",html="";
 const novoCard=markup=>({markup,remove(){cartoes=cartoes.filter(no=>no!==this);}});
 const host={
   get children(){return cartoes;},
   get innerHTML(){return html;},
   set innerHTML(markup){html=markup;cartoes=Array.from(markup.matchAll(/<article[\s\S]*?<\/article>/g),m=>novoCard(m[0]));},
   insertBefore(no,referencia){no.remove();const i=referencia?cartoes.indexOf(referencia):cartoes.length;cartoes.splice(i,0,no);}
 };
 const elementos={listaCobrancas:host,filtroCobrancaPago:{checked:false},ordenarCobrancas:{value:"prioridade_rota"}};
 const window={document:{getElementById:id=>elementos[id]||null,querySelectorAll:()=>[],addEventListener(){},
   createElement(){const template={content:{}};Object.defineProperty(template,"innerHTML",{set(markup){template.content.firstElementChild=novoCard(markup);}});return template;}},
   clientesCache:dados.clientes,vendasCache:dados.vendas,parcelasCache:dados.parcelas,pagamentosHojeCache:[],
   usuarioLogado:usuario,obterDataCaixaVendedor:()=>dados.hoje,caixaAtual:{id:"caixa-1"},IntegroV27Session:{sessionId:()=>sessao}};
 vm.runInNewContext(source,{window});
 window.renderCobrancas();
 const primeiro=cartoes[0],vizinho=cartoes[1];
 window.pagamentosHojeCache=[{vendaId:"venda-1",parcelaId:"p2",valorPago:60,data:"2026-08-03",vendedorId:"vend-1",clientePlataformaId:"tenant-1",caixaId:"caixa-1"}];
 dados.vendas[0].saldoDevedor=120;dados.clientes[0].saldoDevedor=120;dados.parcelas[0].valorPago=60;dados.parcelas[0].status="PAGA";
 const resultado=window.renderCobrancas();
 assert.equal(cartoes.length,2);assert.equal(cartoes[0],vizinho);assert.notEqual(cartoes[1],primeiro);
 assert.match(cartoes[1].markup,/is-paid/);assert.equal(resultado[1].saldoDevedor,120);
 elementos.filtroCobrancaPago.checked=true;window.renderCobrancas();assert.equal(cartoes.length,1);
 const pago=cartoes[0];sessao="S2";window.renderCobrancas();assert.notEqual(cartoes[0],pago);
});
