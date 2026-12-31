"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const vendedor = read("js/vendedor-unificado.js");
const perfis = read("js/perfis-unificados.js");
const drawer = read("js/integro-filter-drawer.js");
const css = read("css/vendedor-operacao.css");

function bloco(inicio, fim) {
  const i = vendedor.indexOf(inicio);
  const j = vendedor.indexOf(fim, i + inicio.length);
  assert.ok(i >= 0 && j > i, "Trecho disponível: " + inicio);
  return vendedor.slice(i, j);
}
function criarCenario() {
  let tenant = "tenant-a";
  let vendas = [];
  let renders = 0;
  let consulta = null;
  const documento = {
    id: "venda-real-1",clientePlataformaId:"tenant-a",vendedorAuthUid:"auth-a",
    data:"2026-11-12",statusVenda:"ATIVA",clienteNome:"Cliente de teste",
    valorEmprestado:400,valorTotalVenda:460
  };
  const state = {
    getTenantId: () => tenant,
    getUsuario: () => ({authUid:"auth-a",id:"usuario-a"}),
    getClientes: () => [],
    getVendas: () => vendas,
    setVendas: lista => {vendas=lista}
  };
  const win = {
    db: {collection(nome){
      assert.equal(nome,"vendas");
      return {doc(id){
        assert.equal(id,"venda-real-1");
        return {async get(opcoes){
          assert.deepEqual(JSON.parse(JSON.stringify(opcoes)),{source:"server"});
          return {exists:true,id,data:()=>documento};
        }};
      }};
    }},
    firebase:{auth:()=>({currentUser:{uid:"auth-a"}})},
    IntegroPerfisUnificados:{
      async carregarVendasVendedor(clientes, opcoes) {
        consulta={clientes,opcoes};
        return []; // Uma consulta atrasada nunca pode apagar a venda lida no servidor.
      }
    }
  };
  const ctx={
    window:win,State:state,Date,
    usuarioAtual:{authUid:"auth-a",id:"usuario-a"},
    texto: valor=>String(valor??"").trim(),
    pertenceAoVendedor: (registro,usuario)=>registro.vendedorAuthUid===usuario.authUid,
    caches:()=>{},
    renderVendasDia:()=>{renders++;},
    abaAtual:"vendas"
  };
  const source=bloco("  let consultaVendasDiaPromessa = null;","\n  function agendarRefreshOperacaoVendedor");
  const api=vm.runInNewContext(source+"\n;({carregarVendaConfirmadaServidor,atualizarVendasDiaServidor})",ctx);
  return {
    api,state,window:win,
    get vendas(){return vendas;},
    get renders(){return renders;},
    get consulta(){return consulta;},
    mudarTenant:id=>{tenant=id;}
  };
}

test("venda confirmada lê documento no Firestore server e aparece imediatamente, sem inventar card",async()=>{
  const c=criarCenario();
  const entrou=await c.api.carregarVendaConfirmadaServidor("venda-real-1");
  assert.equal(entrou,true);
  assert.equal(c.vendas.length,1);
  assert.equal(c.vendas[0].id,"venda-real-1");
  assert.ok(c.renders>0);
  await c.api.atualizarVendasDiaServidor({forcar:true});
  assert.equal(c.vendas.length,1,"um refresh de cache atrasado não apaga o GET confirmado");
  assert.equal(c.consulta.opcoes.forcar,true);
  assert.equal(c.consulta.opcoes.exigirConsultaValida,true);
});

test("troca de empresa nunca injeta uma venda do tenant anterior",async()=>{
  const c=criarCenario();
  c.mudarTenant("tenant-b");
  const entrou=await c.api.carregarVendaConfirmadaServidor("venda-real-1");
  assert.equal(entrou,false);
  assert.equal(c.vendas.length,0);
});

test("filtro do dia mostra só hoje e não atribui venda de outro vendedor por transferência",()=>{
  const input={buscaVendaVendedorInput:{value:""}};
  for(const key of ["filtroVendaAtiva","filtroVendaQuitada","filtroVendaCancelada","filtroVendaNova","filtroVendaRenovacao"]){
    input[key]={checked:false};
  }
  const vendas=[
    {id:"atual",vendedorAuthUid:"auth-a",dataVenda:"2026-11-12",clienteNome:"Maria"},
    {id:"anterior",vendedorAuthUid:"auth-a",dataVenda:"2026-11-11",clienteNome:"Maria"},
    {id:"deOutro",vendedorAuthUid:"auth-b",dataVenda:"2026-11-12",clienteNome:"Maria",clienteId:"cliente-atual"},
    {id:"legado",dataVenda:"2026-11-12",clienteId:"cliente-atual"}
  ];
  const ctx={
    document:{getElementById:id=>input[id]||null},
    State:{getVendas:()=>vendas,getClientes:()=>[{id:"cliente-atual",nome:"Maria",vendedorAuthUid:"auth-a"}]},
    hoje:()=>"2026-11-12",
    texto:valor=>String(valor??"").trim(),
    vinculosVendedorRegistro:registro=>[registro.vendedorAuthUid].filter(Boolean),
    pertenceAoVendedor:registro=>registro.vendedorAuthUid==="auth-a",
    dataRegistro:registro=>registro.dataVenda, caixaAberto:()=>null
  };
  const api=vm.runInNewContext(bloco("  function contextoVendasOperacionais() {","\n  function renderVendasDia() {")+"\n;vendasFiltradas",ctx);
  const ids=()=>Array.from(api(),x=>x.id).sort();
  assert.deepEqual(ids(),["atual","legado"]);
  input.buscaVendaVendedorInput.value="Maria";
  assert.deepEqual(ids(),["atual","legado"]);
  input.buscaVendaVendedorInput.value="nenhum";
  assert.deepEqual(ids(),[]);
});

test("Vendas usa pesquisa dinâmica e apenas Filtros, sem botão Buscar gerado no mobile",()=>{
  const source=bloco('        <div id="abaVendasDia" role="tabpanel" aria-labelledby="tabVendasDiaBtn" style="display:none">','\n        <div id="abaFechamentoCaixa"');
  const toolbar=source.split('class="vendedor-operacao-barra vendedor-vendas-barra">')[1].split("</div>")[0];
  assert.match(toolbar,/oninput="renderVendasDia\(\)"/);
  assert.doesNotMatch(toolbar,/vendedor-buscar-btn|buscarVendasVendedor/);
  assert.match(drawer,/if\(!isDynamicQuery\)bar\.append\(submit\)/);
  assert.match(drawer,/input\.addEventListener\('input',pesquisaInstantanea\)/);
  assert.match(drawer,/original\.dispatchEvent\(new Event\('input'/);
  assert.match(css,/grid-template-columns: minmax\(0, 1fr\) 42px !important/);
  assert.match(vendedor,/agendarRefreshOperacaoVendedor\(\{ render: "vendas" \}\)/);
  assert.match(vendedor,/carregarVendaConfirmadaServidor\(vendaConfirmadaId\)/);
  assert.match(perfis,/exigirConsultaValida: opcoes\.exigirConsultaValida === true/);
});


test("M22: vendas exibidas têm indicadores reais do filtro, estados e conteúdo HTML seguro", () => {
  let vendas = [{
    id:"venda-1", clienteId:"cliente-1", clienteNome:"Nome do servidor",
    statusVenda:"ATIVA", tipoVenda:"RENOVACAO", dataVenda:"2026-11-20",
    valorEmprestado:100, valorTotalVenda:115, valorParcela:23
  }];
  const elements = {
    listaVendasDia:{innerHTML:""}, contadorVendasDia:{innerHTML:""},
    buscaVendaVendedorInput:{value:""},
    filtroVendaAtiva:{checked:false}, filtroVendaQuitada:{checked:false},
    filtroVendaCancelada:{checked:false}, filtroVendaNova:{checked:false},
    filtroVendaRenovacao:{checked:false}
  };
  const textoSeguro = valor => String(valor??"").trim();
  const esc = valor => textoSeguro(valor).replace(/[&<>"']/g, caractere =>
    ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" })[caractere]);
  const context = {
    document:{getElementById:id=>elements[id]||null},
    State:{getClientes:()=>[{id:"cliente-1",apelido:"<img src=x onerror=alert(1)>",nomeCompleto:"João & Cia"}]},
    vendasFiltradas:()=>vendas, contextoVendasOperacionais:()=>({modo:"hoje",hojeCivil:"2026-11-20"}),
    dataCivilVenda:v=>v.dataVenda, dataVinculoVenda:()=>({legenda:"Caixa atual",externo:false}),
    hoje:()=>"2026-11-20", numero:v=>Number(v??0)||0,
    moeda:v=>"R$ "+Number(v).toFixed(2),
    texto:textoSeguro, esc,
    dataRegistro:registro=>registro.dataVenda
  };
  const source = bloco("  function horaCivilVenda(venda) {","  function dataVinculoVenda(")+bloco("  function renderVendasDia() {","\n  // O contêiner da Operação");
  const render = vm.runInNewContext(source+"\nrenderVendasDia",context);
  render();
  assert.match(elements.contadorVendasDia.innerHTML,/Vendas exibidas/);
  assert.match(elements.contadorVendasDia.innerHTML,/R\$ 100\.00/);
  assert.match(elements.contadorVendasDia.innerHTML,/Carteira gerada/);
  assert.match(elements.listaVendasDia.innerHTML,/Renovação/);
  assert.match(elements.listaVendasDia.innerHTML,/Ativa/);
  assert.match(elements.listaVendasDia.innerHTML,/av-sale-meta/);
  assert.match(elements.listaVendasDia.innerHTML,/20\/11\/2026/);
  assert.doesNotMatch(elements.listaVendasDia.innerHTML,/00:00/);
  vendas[0].criadoEmTexto="2026-11-20T18:42:00Z";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/20\/11\/2026 · 15:42/);
  assert.match(elements.listaVendasDia.innerHTML,/av-sale-status-dot/);
  assert.match(elements.listaVendasDia.innerHTML,/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(elements.listaVendasDia.innerHTML,/<img/);
  assert.match(elements.listaVendasDia.innerHTML,/João &amp; Cia/);
  context.State.getClientes=()=>[{id:"cliente-1",nome:"CLIENTE TESTE",nomeCompleto:"Cliente  Teste"}];
  vendas[0].id="venda_ficticia_identificador_caixa_operacional";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/data-venda-status="ativa"/);
  assert.doesNotMatch(elements.listaVendasDia.innerHTML,/vendedor-venda-nome-legal|vendedor-venda-codigo|venda_ficticia_identificador/);
  vendas[0].codigo="000123";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/Nº 000123/);
  vendas[0].statusVenda="EM_ATRASO";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/vendedor-venda-status atraso/);
  assert.match(elements.listaVendasDia.innerHTML,/Em atraso/);
  vendas[0].statusVenda="ATRASO_GRAVE";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/vendedor-venda-status grave/);
  assert.match(elements.listaVendasDia.innerHTML,/Atraso grave/);
  vendas[0].statusVenda="ADIANTADO";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/vendedor-venda-status adiantada/);
  vendas=[];
  render();
  assert.match(elements.listaVendasDia.innerHTML,/Nenhuma venda registrada hoje/);
  elements.buscaVendaVendedorInput.value="sem resultado";
  render();
  assert.match(elements.listaVendasDia.innerHTML,/Nenhuma venda corresponde à pesquisa/);
  assert.match(css,/\.vendedor-vendas-resumo\s*\{/);
  assert.match(css,/#abaVendasDia \.vendedor-venda-card\s*\{/);
});

test("histórico validado na carteira identifica renovação mesmo se ficha legada não tem metadados",()=>{
  const cliente={id:"cliente-operacional",clienteLegadoId:"cliente-legado",clientePlataformaId:"tenant-a"};
  let vendas=[
    {id:"quitada",clienteId:"cliente-legado",clientePlataformaId:"tenant-a",statusVenda:"QUITADO"},
    {id:"externa",clienteId:"cliente-operacional",clientePlataformaId:"tenant-b",statusVenda:"ATIVA"}
  ];
  const ctx={State:{getTenantId:()=>"tenant-a",getVendas:()=>vendas}, texto:v=>String(v??"").trim(),numero:v=>Number(v??0)||0};
  const api=vm.runInNewContext(bloco("  function clienteTemHistoricoVenda(", "\n  function clienteCriadoPeloVendedor(")+";clienteTemHistoricoVenda",ctx);
  assert.equal(api(cliente),true);
  vendas[0].statusVenda="CANCELADA";
  assert.equal(api(cliente),false,"a venda cancelada e a venda de outro tenant não justificam renovação");
  assert.equal(api({...cliente,ultimaVendaId:"historia-confirmada"}),true);
  assert.equal(api({...cliente,clientePlataformaId:"tenant-b"}),false);
});

test("refresh após renovação não reutiliza consulta iniciada antes do contrato",async()=>{
  let liberarConsulta, contagem=0, historicoVendas=[];
  const consultaAnterior=new Promise(resolve=>{liberarConsulta=resolve;});
  const antiga={id:"quitada",tipoVenda:"NOVA",statusVenda:"QUITADO"};
  const renovada={id:"renovada",tipoVenda:"RENOVACAO",statusVenda:"ATIVA"};
  const svc={
    carregarColecaoPorPerfil:async()=>[],
    carregarVendasVendedor:async(_,opts)=>{
      contagem++;
      if (contagem===1){ await consultaAnterior; return [antiga]; }
      assert.equal(opts.forcar,true);
      return [antiga,renovada];
    }
  };
  const ctx={
    window:{IntegroPerfisUnificados:svc}, State:{getClientes:()=>[],setVendas:v=>{historicoVendas=v;}},
    document:{dispatchEvent(){}}, CustomEvent:function(){},refreshOperacaoPromessa:null,abaAtual:"cobrancas",
    mesclarVendasConfirmadas:v=>v,caches(){},recalcularDashboardVendedor(){}
  };
  vm.runInNewContext(bloco("  async function refreshOperacaoVendedorParcial(", "\n  function idCliente("),ctx);
  const inicial=ctx.refreshOperacaoVendedorParcial({render:"cobrancas"});
  await Promise.resolve();
  const depois=ctx.refreshOperacaoVendedorParcial({render:"vendas"});
  liberarConsulta();
  await Promise.all([inicial,depois]);
  assert.equal(contagem,2);
  assert.deepEqual(historicoVendas,[antiga,renovada]);
});

test("renovação não informa sucesso sem ID e retry mantém operação e tipo originais",async()=>{
  let proximaResposta={}, fechamentos=0, historico=true, uuids=0;
  const payloads=[], avisos=[], lidos=[];
  const cliente={id:"cliente-a",clientePlataformaId:"tenant-a",nome:"Cliente Teste"};
  const fields={
    novaVendaValor:{value:"100,00"},novaVendaJuros:{value:"15"},novaVendaParcelas:{value:"5"},
    novaVendaFrequencia:{value:"DIARIA"},novaVendaPrimeiraCobranca:{value:"2026-12-25"}
  };
  const context={
    State:{getClientes:()=>[cliente],getUsuario:()=>({authUid:"vendedor-a"}),getTenantId:()=>"tenant-a",
      getVendas:()=>[{id:"renovacao-confirmada",statusVenda:"QUITADO"}]},
    document:{getElementById:id=>fields[id],querySelector:()=>null},
    window:{crypto:{randomUUID:()=>`chave-${++uuids}`},IntegroVenda:{registrarVendaTransacional:async p=>{payloads.push(p);return proximaResposta;}}},
    usuarioAtual:{authUid:"vendedor-a"},clienteNovaVendaId:cliente.id,vendaOperacaoPendente:null,
    confirmacaoVendaEmAndamento:false,escopoVendasDiaAtual:()=>"tenant-a:vendedor-a",setBotaoProcessando:()=>()=>{},
    aplicarVendaConfirmadaResposta:()=>false,
    texto:v=>String(v??"").trim(),numero:v=>Number(v??0),hoje:()=>"2026-12-25",dataCaixa:()=>"2026-12-25",
    clienteTemHistoricoVenda:()=>historico,caixaParaNovaVenda:async()=>({id:"caixa-a"}),
    executarOperacaoAssincrona:async o=>o.executar(), UIHelpers:{alerta:t=>avisos.push(t)},console:{error(){},warn(){}},
    fecharModal:()=>{fechamentos++;},abrirAba(){},carregarVendaConfirmadaServidor:async id=>{lidos.push(id);return true;},
    agendarRefreshOperacaoVendedor(){}
  };
  const api=vm.runInNewContext(bloco("  async function confirmarNovaVenda()", "\n  async function abrirLeadsRecebidosVendedor(")+";confirmarNovaVenda",context);
  await api();
  assert.equal(fechamentos,0);
  assert.equal(lidos.length,0);
  assert.match(avisos[0],/servidor não confirmou/i);
  assert.equal(payloads[0].tipoVenda,"RENOVACAO");
  // O cache pode mudar enquanto a confirmação anterior está incerta;
  // não mude o contrato da chave idempotente.
  historico=false;
  proximaResposta={ok:true,modo:"IDEMPOTENTE",vendaId:"renovacao-confirmada"};
  await api();
  assert.equal(payloads[1].operacaoId,payloads[0].operacaoId);
  assert.equal(payloads[1].tipoVenda,"RENOVACAO");
  assert.deepEqual(lidos,["renovacao-confirmada"]);
  assert.equal(fechamentos,1);
  assert.match(avisos.at(-1),/já estava registrada e quitada/i);
  assert.match(avisos.at(-1),/Nenhuma nova venda foi criada/);
  proximaResposta={ok:true,pendente:true,modo:"ANALISE_SALDO_ATIVO",solicitacaoId:"analise"};
  await api();
  assert.notEqual(payloads[2].operacaoId,payloads[1].operacaoId);
  assert.equal(lidos.length,1,"análise não é venda ativa");
  assert.match(avisos.at(-1),/análise/i);
});


test("vendedor só pode cancelar venda própria sem pagamentos com o caixa original aberto",()=>{
  const api=vm.runInNewContext(bloco("  function valorVendaCentavos(","\n  function abrirDetalhesVendaVendedor(")+"\n;elegibilidadeCancelamentoVendedor",{texto:v=>String(v??"").trim()});
  const venda={id:"a",clientePlataformaId:"tenant-a",vendedorAuthUid:"auth-a",
    caixaId:"original",statusVenda:"ATIVA",totalPagoCentavos:0,
    valorEmprestadoCentavos:10000,valorTotalVendaCentavos:12000,saldoDevedorCentavos:12000};
  const caixa={id:"original",clientePlataformaId:"tenant-a",vendedorAuthUid:"auth-a",status:"ABERTO"};
  assert.equal(api(venda,caixa,"auth-a","tenant-a"),"");
  assert.equal(api(venda,{...caixa,status:"REABERTO"},"auth-a","tenant-a"),"");
  assert.match(api(venda,{...caixa,id:"novo"},"auth-a","tenant-a"),/caixa original aberto/);
  assert.match(api(venda,{...caixa,status:"FECHADO"},"auth-a","tenant-a"),/caixa original aberto/);
  assert.match(api(venda,{...caixa,fechado:true},"auth-a","tenant-a"),/caixa original aberto/);
  assert.match(api({...venda,vendedorAuthUid:"auth-b"},caixa,"auth-a","tenant-a"),/vendas próprias/);
  assert.match(api({...venda,clientePlataformaId:"tenant-b"},caixa,"auth-a","tenant-a"),/vendas próprias/);
  assert.match(api({...venda,totalPagoCentavos:100},caixa,"auth-a","tenant-a"),/revisão financeira/);
  assert.match(api({...venda,totalPagoCentavos:undefined},caixa,"auth-a","tenant-a"),/revisão financeira/);
  assert.match(api({...venda,statusVenda:"QUITADA"},caixa,"auth-a","tenant-a"),/não elegível/);
  assert.match(api({...venda,saldoDevedorCentavos:11000},caixa,"auth-a","tenant-a"),/Valores da venda/);
  assert.match(vendedor,/data-venda-indice/);
  assert.match(vendedor,/card\.addEventListener\("click",.*abrirDetalhesVendaVendedor/);
  assert.match(vendedor,/CANCELAMENTO_INTEGRAL_VENDA_V27/);
  assert.match(vendedor,/devolucaoIntegralConfirmada:true/);
});

test("card abre ação de estorno e confirmação só envia ao callable com devolução completa",async()=>{
  const venda={id:"ativa",clienteNome:"Cliente fictício",clientePlataformaId:"tenant-a",vendedorAuthUid:"auth-a",
    caixaId:"original",statusVenda:"ATIVA",totalPagoCentavos:0,
    valorEmprestadoCentavos:10000,valorTotalVendaCentavos:12000,saldoDevedorCentavos:12000};
  let caixa={id:"original",clientePlataformaId:"tenant-a",vendedorAuthUid:"auth-a",status:"ABERTO"};
  let modal="",alerta="",submit,receber,fechou=0,atualizou=0;
  const pagamentos=[];
  const chamadas=[];
  const botao={disabled:false,addEventListener(evento,fn){assert.equal(evento,"click");submit=fn}};
  const campos={confirmarCancelamentoVendaVendedor:botao,
    receberPagamentoVendaVendedor:{addEventListener(evento,fn){assert.equal(evento,"click");receber=fn}},
    vendedorCancelarPrincipal:{value:"100,00"},vendedorCancelarMotivo:{value:"Devolução integral conferida"},
    vendedorCancelarConfirmacao:{checked:false}};
  const source=bloco("  function valorVendaCentavos(","\n  // O contêiner da Operação");
  const api=vm.runInNewContext(source+"\n;({abrirDetalhesVendaVendedor,confirmarCancelamentoVendaVendedor})",{
    State:{getVendas:()=>[venda],getTenantId:()=>"tenant-a"},
    window:{firebase:{auth:()=>({currentUser:{uid:"auth-a"}})}, abrirPagamentoCliente:id=>pagamentos.push(id)},
    item:()=>({podeOperar:true,cobrancaIniciada:false,parcelas:[{id:"p1",statusParcela:"PENDENTE"}]}), caixaAberto:()=>caixa,document:{getElementById:id=>campos[id]||null},
    texto:v=>String(v??"").trim(),esc:v=>String(v),moeda:v=>"R$ "+v,
    modalBase:(titulo,body,acoes)=>{modal=titulo+body+acoes},UIHelpers:{alerta:msg=>{alerta=msg}},
    callableClientes:nome=>async entrada=>{chamadas.push({nome,...entrada});return {data:{ok:true,vendaId:"ativa"}}},
    fecharModal:()=>{fechou++},carregarVendaConfirmadaServidor:async()=>true,
    agendarRefreshOperacaoVendedor:()=>{atualizou++}
  });
  api.abrirDetalhesVendaVendedor(venda.id);
  assert.match(modal,/Cancelar venda e estornar/);
  assert.match(modal,/Registrar pagamento/);
  await receber();
  assert.deepEqual(pagamentos,[venda.id]);
  await submit();
  assert.match(alerta,/Confirme a devolução integral/);
  assert.equal(chamadas.length,0);
  campos.vendedorCancelarConfirmacao.checked=true;
  caixa={...caixa,status:"FECHADO"};
  await submit();
  assert.match(alerta,/caixa original aberto/);
  assert.equal(chamadas.length,0);
  caixa={...caixa,status:"ABERTO"};
  await submit();
  assert.equal(chamadas.length,1);
  assert.equal(chamadas[0].nome,"decidirVendaComSaldoV27");
  assert.equal(chamadas[0].__integroRota,"CANCELAMENTO_INTEGRAL_VENDA_V27");
  assert.equal(chamadas[0].principalDevolvidoCentavos,10000);
  assert.equal(fechou,1);
  assert.equal(atualizou,1);
  assert.match(alerta,/Cancelamento confirmado/);
});

test("venda com sessão vinculada evita GET de pré-validação, fallback não usa caixa errado",async()=>{
  let caixa={id:"caixa-a"},prevalidacoes=0;
  const win={firebase:{auth:()=>({currentUser:{uid:"auth-a"}}),functions(){}},
    IntegroV27Session:{caixaId:()=>"caixa-a",sessionId:()=>"sessao-a"}};
  const api=vm.runInNewContext(bloco("  async function caixaParaNovaVenda()","\n  async function abrirListaNovaVenda()")+";caixaParaNovaVenda",{
    window:win,texto:v=>String(v??"").trim(),caixaAberto:()=>caixa,
    garantirCaixaAberto:async()=>{prevalidacoes++;return {id:"confirmado"}}
  });
  assert.equal((await api()).id,"caixa-a");assert.equal(prevalidacoes,0);
  caixa={id:"caixa-antigo"};
  assert.equal((await api()).id,"confirmado");assert.equal(prevalidacoes,1);
  caixa={id:"caixa-a"};
  win.__INTEGRO_FORCE_LOCAL_FINANCIAL_OPERATIONS=true;
  assert.equal((await api()).id,"confirmado");assert.equal(prevalidacoes,2);
});

test("snapshot canônico da criação exibe venda imediatamente e rejeita dados fora de escopo",()=>{
  let vendas=[],escopo="tenant-a:auth-a";
  const confirmadas=new Map();
  const api=vm.runInNewContext(bloco("  function aplicarVendaConfirmadaResposta(","\n  async function carregarVendaConfirmadaServidor(")+";aplicarVendaConfirmadaResposta",{
    texto:v=>String(v??"").trim(),escopoVendasDiaAtual:()=>escopo,
    State:{getVendas:()=>vendas,setVendas:x=>{vendas=x},getTenantId:()=>"tenant-a"},
    window:{firebase:{auth:()=>({currentUser:{uid:"auth-a"}})}},
    vendasConfirmadasNoServidor:confirmadas,mesclarVendasConfirmadas:x=>x,caches(){}
  });
  const contexto={tenant:"tenant-a",uid:"auth-a",caixaId:"caixa-a",escopo};
  const venda={id:"venda-a",operacaoId:"op-a",clientePlataformaId:"tenant-a",
    vendedorAuthUid:"auth-a",caixaId:"caixa-a",statusVenda:"ATIVA",tipoVenda:"RENOVACAO",valorTotalVendaCentavos:11500};
  const resposta={ok:true,modo:"CRIACAO",vendaId:"venda-a",vendaConfirmada:venda};
  assert.equal(api({...resposta,modo:"IDEMPOTENTE"},"op-a",contexto),false);
  assert.equal(api({...resposta,vendaConfirmada:{...venda,vendedorAuthUid:"auth-b"}},"op-a",contexto),false);
  assert.equal(vendas.length,0);
  assert.equal(api(resposta,"op-a",contexto),true);
  assert.equal(vendas[0],venda);
  assert.equal(confirmadas.get("venda-a").venda,venda);
  escopo="tenant-b:auth-b";
  assert.equal(api(resposta,"op-a",contexto),false);
});

test("confirmação bloqueia duplo clique antes de rede e usa snapshot sem GET posterior",async()=>{
  let resolver,fechou=0,lidos=0,refresh=0,visivel=0,avisos=[],payloads=[],processando=false;
  const cliente={id:"cliente-a",nome:"Cliente teste"};
  const fields={novaVendaValor:{value:"100,00"},novaVendaJuros:{value:"15"},novaVendaParcelas:{value:"5"},
    novaVendaFrequencia:{value:"DIARIA"},novaVendaPrimeiraCobranca:{value:"2026-12-25"},confirmarNovaVendaVendedorBtn:{}};
  const contexto={
    State:{getClientes:()=>[cliente],getUsuario:()=>({authUid:"auth-a"}),getTenantId:()=>"tenant-a"},
    document:{getElementById:id=>fields[id],querySelector:()=>null},
    window:{crypto:{randomUUID:()=>"op-a"},IntegroVenda:{registrarVendaTransacional:p=>{
      payloads.push(p);return new Promise(r=>{resolver=r});
    }}},
    usuarioAtual:{authUid:"auth-a"},clienteNovaVendaId:cliente.id,vendaOperacaoPendente:null,
    confirmacaoVendaEmAndamento:false,escopoVendasDiaAtual:()=>"tenant-a:auth-a",
    setBotaoProcessando:()=>{processando=true;return ()=>{processando=false}},
    aplicarVendaConfirmadaResposta:r=>{assert.equal(r.ok,true);visivel++;return true},
    texto:v=>String(v??"").trim(),numero:v=>Number(v??0),hoje:()=>"2026-12-25",dataCaixa:()=>"2026-12-25",
    clienteTemHistoricoVenda:()=>true,caixaParaNovaVenda:async()=>({id:"caixa-a"}),
    executarOperacaoAssincrona:async o=>o.executar(),UIHelpers:{alerta:t=>avisos.push(t)},console,
    fecharModal:()=>{fechou++},abrirAba(){assert.equal(visivel,1)},carregarVendaConfirmadaServidor:async()=>{lidos++;return true},
    agendarRefreshOperacaoVendedor:()=>{refresh++}
  };
  const api=vm.runInNewContext(bloco("  async function confirmarNovaVenda()","\n  async function abrirLeadsRecebidosVendedor(")+";confirmarNovaVenda",contexto);
  const primeira=api();
  assert.equal(processando,true);
  await api();
  assert.equal(payloads.length,1);
  assert.equal(fechou,0);assert.equal(visivel,0);assert.equal(avisos.length,0);
  resolver({ok:true,modo:"CRIACAO",vendaId:"venda-a"});
  await primeira;
  assert.equal(fechou,1);assert.equal(visivel,1);assert.equal(lidos,0);assert.equal(refresh,1);
  assert.equal(processando,false);assert.match(avisos[0],/Venda registrada/);
});

test("venda anterior quitada troca a ação para Renovar crédito, mesmo sem marcador histórico na ficha",()=>{
  const cliente={id:"cli",clientePlataformaId:"tenant-a"};
  let vendas=[{id:"anterior",clienteId:"cli",clientePlataformaId:"tenant-a",statusVenda:"QUITADO"}];
  const ctx={State:{getTenantId:()=>"tenant-a",getVendas:()=>vendas},texto:v=>String(v??"").trim(),numero:v=>Number(v??0)||0};
  const rotulo=vm.runInNewContext(bloco("  function clienteTemHistoricoVenda(", "\n  function clienteCriadoPeloVendedor(")+";rotuloAcaoVendaCliente",ctx);
  assert.equal(rotulo(cliente),"Renovar crédito");
  assert.equal(rotulo(cliente,true),"Renovar crédito");
  assert.match(vendedor,/rotuloAcaoVendaCliente\(cliente, emLead\)/);
  assert.match(vendedor,/shopping_cart<\/span>\$\{esc\(rotuloAcaoVendaCliente\(cliente\)\)\}/);
  vendas=[];
  assert.equal(rotulo(cliente),"Vender");
  assert.equal(rotulo(cliente,true),"Converter em venda");
});

test("nova venda e renovação diárias começam no dia seguinte do caixa sem data retroativa",()=>{
  const {hojeSP}=require("../functions/financial-core");
  const cliente={id:"c",nome:"Cliente fictício",produtoId:"ativo"};
  const config={clientePlataformaId:"tenant-a",clientes:{produtos:[{id:"ativo",nome:"Produto fictício",ativo:true},{id:"inativo",nome:"Produto inativo",ativo:false}]}};
  let janela,renovacao=true,operacional="2026-12-26";
  const contexto={clienteNovaVendaId:null,window:{configuracoesEmpresa:config},State:{getClientes:()=>[cliente],getTenantId:()=>"tenant-a"},texto:v=>String(v??"").trim(),
    saldoCliente:()=>0,clienteTemHistoricoVenda:()=>renovacao,clienteEmFluxoLead:()=>false,indicacaoDoClienteVendedor:()=>"",esc:v=>String(v??""),
    hoje:()=>hojeSP(new Date("2026-12-28T01:18:00Z")),dataCaixa:()=>operacional,
    modalBase:(titulo,html)=>{janela={titulo,html};},atualizarSimulacaoVenda(){}};
  const api=vm.runInNewContext(bloco("  function selecionarClienteNovaVenda(","  async function confirmarNovaVenda(")+";selecionarClienteNovaVenda",contexto);
  api("c");
  assert.equal(janela.titulo,"Renovação");
  assert.match(janela.html,/id="novaVendaProduto"/);
  assert.match(janela.html,/value="ativo" selected>Produto fictício/);
  assert.doesNotMatch(janela.html,/Produto inativo/);
  assert.match(janela.html,/id="novaVendaPrimeiraCobranca" type="date" min="2026-12-27" value="2026-12-27" required/);
  renovacao=false;operacional="2026-12-27";config.clientePlataformaId="tenant-b";api("c");
  assert.doesNotMatch(janela.html,/Produto fictício/);assert.equal(janela.titulo,"Nova venda");
  assert.match(janela.html,/id="novaVendaPrimeiraCobranca" type="date" min="2026-12-27" value="2026-12-28" required/);
  operacional="2026-12-24";api("c");
  assert.match(janela.html,/id="novaVendaPrimeiraCobranca" type="date" min="2026-12-27" value="2026-12-27" required/);
  operacional="2026-12-28";api("c");
  assert.match(janela.html,/id="novaVendaPrimeiraCobranca" type="date" min="2026-12-28" value="2026-12-29" required/);
});

test("renovação rejeita data retroativa, vazia ou impossível e envia datas válidas sem mudar caixa histórico",async()=>{
  const cliente={id:"cliente-a",nome:"Cliente fictício"};
  let diaSP="2026-12-27", avisos=[], payloads=[], consultas=0;
  const fields={novaVendaValor:{value:"1.000,00"},novaVendaJuros:{value:"40"},novaVendaParcelas:{value:"20"},
    novaVendaFrequencia:{value:"DIARIA"},novaVendaPrimeiraCobranca:{value:"2026-12-26",min:"2026-12-26"}};
  const contexto={
    State:{getClientes:()=>[cliente],getUsuario:()=>({authUid:"auth-a"}),getTenantId:()=>"tenant-a"},
    document:{getElementById:id=>fields[id],querySelector:()=>null},
    window:{crypto:{randomUUID:()=>"op-a"},IntegroVenda:{registrarVendaTransacional:async p=>{payloads.push(p);return {ok:true,vendaId:"venda-a"}}}},
    usuarioAtual:{authUid:"auth-a"},clienteNovaVendaId:cliente.id,vendaOperacaoPendente:null,
    confirmacaoVendaEmAndamento:false,escopoVendasDiaAtual:()=>"tenant-a:auth-a",setBotaoProcessando:()=>()=>{},
    aplicarVendaConfirmadaResposta:()=>true,
    texto:v=>String(v??"").trim(),numero:v=>Number(v??0),hoje:()=>diaSP,dataCaixa:()=>"2026-12-26",
    clienteTemHistoricoVenda:()=>true,caixaParaNovaVenda:async()=>{consultas++;return {id:"caixa-historico"}},
    executarOperacaoAssincrona:async o=>o.executar(),UIHelpers:{alerta:t=>avisos.push(t)},console,
    fecharModal(){},abrirAba(){},agendarRefreshOperacaoVendedor(){}
  };
  const api=vm.runInNewContext(bloco("  async function confirmarNovaVenda()","\n  async function abrirLeadsRecebidosVendedor(")+";confirmarNovaVenda",contexto);
  await api();assert.match(avisos.at(-1),/retroativa/);assert.equal(fields.novaVendaPrimeiraCobranca.min,"2026-12-27");
  for(const invalida of ["","2027-02-30","2027-13-01"]) {
    fields.novaVendaPrimeiraCobranca.value=invalida;
    await api();assert.match(avisos.at(-1),/data válida/);
  }
  fields.novaVendaPrimeiraCobranca.value="2026-12-27";fields.novaVendaFrequencia.value="";
  await api();assert.match(avisos.at(-1),/frequência válida/);
  fields.novaVendaFrequencia.value="DIARIA";
  assert.equal(consultas,0);assert.equal(payloads.length,0);
  await api();assert.equal(payloads.length,1);
  assert.equal(payloads[0].primeiraCobranca,"2026-12-27");
  assert.equal(payloads[0].caixaId,"caixa-historico");
  assert.equal(payloads[0].tipoVenda,"RENOVACAO");
  assert.equal(payloads[0].valorEmprestado,1000);assert.equal(payloads[0].valorTotalVenda,1400);
  assert.equal(payloads[0].quantidadeParcelas,20);
  // Formulário ficou aberto depois da virada da meia-noite de São Paulo.
  diaSP="2026-12-28";await api();assert.match(avisos.at(-1),/retroativa/);assert.equal(fields.novaVendaPrimeiraCobranca.min,diaSP);assert.equal(payloads.length,1);
  fields.novaVendaPrimeiraCobranca.value="2027-01-02";await api();assert.equal(payloads.at(-1).primeiraCobranca,"2027-01-02");
});


test("caixa atual exclui venda civil do dia vinculada à sessão anterior; consulta Hoje identifica outro caixa",()=>{
  const vendas=[
    {id:"anterior",dataVenda:"2026-12-27",caixaId:"caixa_empresa_gustavo_2026-12-26",valorEmprestado:400,vendedorAuthUid:"a"},
    {id:"atual",dataVenda:"2026-12-27",caixaId:"caixa_empresa_gustavo_2026-12-27",valorEmprestado:50,vendedorAuthUid:"a"},
    {id:"sem-vinculo",dataVenda:"2026-12-27",valorEmprestado:100,vendedorAuthUid:"a"},
    {id:"outro",dataVenda:"2026-12-27",caixaId:"caixa_empresa_gustavo_2026-12-27",vendedorAuthUid:"b"},
  ];
  const filtro={value:"caixa"};
  const ctx={caixaAberto:()=>({id:"caixa_empresa_gustavo_2026-12-27",dataOperacional:"2026-12-27"}),hoje:()=>"2026-12-27",
    document:{getElementById:id=>id==="filtroVendaEscopo"?filtro:null},State:{getVendas:()=>vendas,getClientes:()=>[]},
    texto:v=>String(v??"").trim(),dataRegistro:v=>v.dataVenda,pertenceAoVendedor:v=>v.vendedorAuthUid==="a",vinculosVendedorRegistro:v=>[v.vendedorAuthUid]};
  const api=vm.runInNewContext(bloco("  function contextoVendasOperacionais() {","\n  function renderVendasDia() {")+";({vendasFiltradas,contextoVendasOperacionais,dataVinculoVenda})",ctx);
  assert.deepEqual(Array.from(api.vendasFiltradas(),v=>v.id),["atual"]);
  filtro.value="hoje";
  assert.deepEqual(Array.from(api.vendasFiltradas(),v=>v.id).sort(),["anterior","atual","sem-vinculo"]);
  assert.equal(api.dataVinculoVenda(vendas[0],api.contextoVendasOperacionais()).legenda,"Outro caixa • 26/12/2026");
  assert.equal(api.dataVinculoVenda(vendas[0],api.contextoVendasOperacionais()).externo,true);
  assert.equal(api.dataVinculoVenda(vendas[1],api.contextoVendasOperacionais()).externo,false);
});
