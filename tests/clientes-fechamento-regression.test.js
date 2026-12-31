const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = name => fs.readFileSync(path.join(root, name), "utf8");
const view = require("../js/modules/cliente-360.js");

test("ficha 360 mantém movimentos dentro da empresa e do cliente", () => {
  const cliente = {id:"c1", clientePlataformaId:"empresa_1", nome:"Cliente", status:"ATIVO"};
  const data = {
    sales:[
      {id:"v1",clienteId:"c1",clientePlataformaId:"empresa_1",valorTotalVendaCentavos:10000,saldoDevedorCentavos:4500,status:"CONFIRMADO"},
      {id:"v2",clienteId:"c1",clientePlataformaId:"empresa_2",valorTotalVendaCentavos:900000,saldoDevedorCentavos:900000,status:"CONFIRMADO"}
    ],
    installments:[
      {id:"p1",clienteId:"c1",clientePlataformaId:"empresa_1",valorParcelaCentavos:5000,valorPagoCentavos:5000,status:"PAGA"},
      {id:"p2",clienteId:"c1",clientePlataformaId:"empresa_2",valorParcelaCentavos:999900,status:"PENDENTE"}
    ],
    payments:[{id:"pag1",clienteId:"c1",clientePlataformaId:"empresa_1",status:"CONFIRMADO"}]
  };
  const model=view.model(cliente,data,"2026-11-03");
  assert.equal(model.sales.length,1);
  assert.equal(model.installments.length,1);
  assert.equal(model.payments.length,1);
  assert.equal(model.debt,4500);
  assert.equal(model.status,"ATIVO");
});

test("ficha 360 usa fallback somente quando a callable estiver ausente", () => {
  const js=source("js/modules/cliente-360.js");
  assert.match(js,/functions\/not-found/);
  assert.match(js,/__integroCliente360CallableAusente/);
  assert.match(js,/if\(!\['functions\/not-found','not-found','functions\/unimplemented','unimplemented'\]\.includes\(codigo\)\)throw error/);
  assert.match(js,/U\(\)\.queryScope/);
});

test("leads externos à ficha só são consultados no tenant e UID autenticados", () => {
  const js=source("js/vendedor-unificado.js");
  assert.match(js,/async function consultarIndicacoesRecebidas\(/);
  assert.match(js,/\.where\("clientePlataformaId","==",tenant\)/);
  assert.match(js,/\.where\(campo,"==",valor\)/);
  assert.match(js,/usuarioNoEscopoIndicacao\(usuario,lead\)/);
  assert.match(js,/indicacoesCarregadasPara !== tenant \+ ":" \+ uid/);
  assert.match(js,/function renderLeadsRecebidosSemFicha\(/);
  assert.match(js,/callableClientes\("atendimentoLeadV27"\)/);
  assert.match(js,/acao==="RECUSADA"&&!observacao/);
  assert.match(js,/source:"server"/);
});

test("documentos abrem aba antes da consulta assíncrona no celular", () => {
  const js=source("js/clientes.js");
  const inicio=js.indexOf('host.querySelectorAll("[data-documento-indice]")');
  const fim=js.indexOf('  } catch (erro)',inicio);
  assert.ok(inicio>=0&&fim>inicio);
  const bloco=js.slice(inicio,fim);
  assert.ok(bloco.indexOf('window.open("", "_blank")') < bloco.indexOf("await documento.item.getDownloadURL()"));
  assert.match(bloco,/janela\.opener = null/);
  assert.match(bloco,/link\.rel = "noopener noreferrer"/);
  assert.match(source("storage.rules"),/match \/tenants\/\{tenantId\}\/clientes-documentos\/\{clienteId\}/);
});


test("carteira master local isola tenant, le centavos e preserva botoes seguros", () => {
  const vm = require("node:vm");
  const lista = { innerHTML:"", className:"", contains:()=>true, onclick:null };
  const resumo = { innerHTML:"" };
  const clientes = [
    {id:"cliente-'1",clientePlataformaId:"tenant-a",nome:"Cliente A",
      saldoDevedorCentavos:12345,saldoDevedor:0,status:"ATIVO"},
    {id:"cliente-2",clientePlataformaId:"tenant-b",nome:"CLIENTE OUTRA EMPRESA",
      saldoDevedorCentavos:99999999,status:"ATIVO"}
  ];
  const contexto = {
    State:{
      getTenantId:()=> "tenant-a",
      getUsuario:()=>({clientePlataformaId:"tenant-a",cargoChave:"master_local"}),
      getClientes:()=>clientes
    },
    UIHelpers:{getInputValue:()=>""},
    moeda:valor=>"R$ "+Number(valor).toFixed(2),
    document:{
      getElementById:id=>({listaClientes:lista,resumoClientes:resumo}[id]||null),
      addEventListener(){}
    },
    window:{},console,setTimeout(){}
  };
  vm.createContext(contexto);
  vm.runInContext(source("js/clientes.js"),contexto);
  contexto.renderClientes();
  assert.ok(lista.innerHTML.includes("Saldo devedor: R$ 123.45"));
  assert.ok(lista.innerHTML.includes('data-cliente-id="cliente-&#39;1"'));
  assert.ok(lista.innerHTML.includes('data-cliente-acao="ver"'));
  assert.ok(lista.innerHTML.includes('data-cliente-acao="documentos"'));
  assert.ok(lista.innerHTML.includes('data-cliente-acao="editar"'));
  assert.ok(lista.innerHTML.includes('data-cliente-acao="transferir"'));
  assert.ok(lista.innerHTML.includes('data-cliente-acao="excluir"'));
  assert.ok(!lista.innerHTML.includes("CLIENTE OUTRA EMPRESA"));
  assert.ok(!lista.innerHTML.includes('onclick="abrirVerCliente'));
  assert.ok(resumo.innerHTML.includes("<strong>1</strong>"));
  const chamadas = [];
  for (const [acao,fn] of [["ver","abrirVerCliente"],["documentos","abrirDocumentosCliente"],
      ["editar","abrirEditarCliente"],["transferir","abrirTransferirCliente"],
      ["excluir","excluirClienteLogico"]]) {
    contexto[fn] = id => chamadas.push([acao,id]);
    lista.onclick({target:{closest:()=>({
      dataset:{clienteAcao:acao,clienteId:"cliente-'1"}
    })}});
  }
  assert.deepEqual(chamadas,[
    ["ver","cliente-'1"],["documentos","cliente-'1"],["editar","cliente-'1"],
    ["transferir","cliente-'1"],["excluir","cliente-'1"]
  ]);
  assert.equal(contexto.encontrarClientePorId("cliente-2"),undefined);
});

test("Clientes com venda ativa: período livre, equipe da venda e folha sem baixa indevida", async()=>{
  const vm=require("node:vm");
  const html=source("master-local.html");
  const a=html.indexOf("  function vendaAtivaParaConsultaCliente(");
  const b=html.indexOf("  async function carregarClientesEmpresa(",a);
  const diaCivil=html.indexOf("  function diaCivilCadastroClientesSP(");
  const hojeCivil=html.indexOf("  function dataHojeClientesMaster(",diaCivil);
  const c=html.indexOf("  window.definirPeriodoClientesMaster =");
  const d=html.indexOf("  function montarTelaClientes(",c);
  const e=html.indexOf("  function saldoConsultaClienteCentavos(");
  const f=html.indexOf("  function renderResumoClientes",e);
  const ids={filtroClienteDataInicioMaster:{value:"2026-12-01"},filtroClienteDataFimMaster:{value:"2026-12-31"}};
  const values={filtroClienteStatusMaster:["COM_VENDA_ATIVA"],filtroClienteEquipeMaster:["norte"]};
  const tenant="empresa-a";
  let perfil="master_local";
  const ctx=vm.createContext({
    window:{IntegroAcesso:{acessoUsuario:()=>({perfil})},vendasCache:[
      {id:"v-norte",clientePlataformaId:tenant,clienteId:"c-antigo",equipeId:"norte",ativo:true,statusVenda:"ATIVA",saldoDevedorCentavos:56000},
      {id:"v-pago",clientePlataformaId:tenant,clienteId:"c-pago",equipeId:"norte",ativo:false,statusVenda:"QUITADA",saldoDevedorCentavos:10000},
      {id:"v-fora",clientePlataformaId:"empresa-b",clienteId:"c-outro",equipeId:"norte",ativo:true,statusVenda:"ATIVA",saldoDevedorCentavos:56000}
    ]},
    document:{getElementById:id=>ids[id],querySelectorAll:()=>[]},
    normalizarTexto:s=>String(s||"").toLowerCase(),usuarioAtual:()=>({}),dataHojeClientesMaster:()=>"2026-12-18",
    nomeCliente:c=>c.id,documentoCliente:()=>"",telefoneCliente:()=>"",statusCliente:c=>c.status,
    clientePossuiVenda:c=>c.possuiHistoricoVenda===true,valoresFiltroCliente:id=>values[id]||[],
    Date
  });
  assert.ok(diaCivil>=0&&hojeCivil>diaCivil);
  vm.runInContext(html.slice(a,b)+html.slice(diaCivil,hojeCivil)+html.slice(c,d)+html.slice(e,f),ctx);
  const clients=await ctx.vincularHistoricoVendasAosClientes([
    {id:"c-antigo",status:"EM DIA",equipeId:"sul",criadoEm:"2026-10-01T16:00:00Z"},
    {id:"c-pago",status:"QUITADO",equipeId:"norte",criadoEm:"2026-10-01T16:00:00Z"},
    {id:"c-outro",status:"ATIVO",equipeId:"norte",criadoEm:"2026-10-01T16:00:00Z"},
    {id:"sem-venda",status:"ATIVO",equipeId:"norte",criadoEm:"2026-10-01T16:00:00Z"}
  ],null,tenant);
  assert.equal(ctx.filtrarClientesLista(clients).length,0);
  ctx.window.definirPeriodoClientesMaster("todos");
  assert.equal(ids.filtroClienteDataInicioMaster.value,"");
  assert.equal(ids.filtroClienteDataFimMaster.value,"");
  const [client,...other]=ctx.filtrarClientesLista(clients);
  assert.equal(other.length,0);
  assert.equal(client.id,"c-antigo");
  assert.equal(client.equipeId,"sul");
  assert.equal(client._vendaAtivaRecuperacao.id,"v-norte");
  assert.equal(client._vendaAtivaRecuperacao.saldoDevedorCentavos,56000);
  assert.equal(clients[1]._vendaAtivaRecuperacao,null);
  assert.equal(clients[2]._vendaAtivaRecuperacao,null);
  assert.equal(ctx.periodoPadraoConsultaClientesMaster(),"hoje");
  values.filtroClienteStatusMaster=[];
  values.filtroClienteEquipeMaster=[];
  ids.buscaClienteMaster={value:"sem-venda"};
  ctx.window.definirPeriodoClientesMaster(ctx.periodoPadraoConsultaClientesMaster());
  assert.equal(ctx.filtrarClientesLista(clients).length,0,"Padrão retorna somente cadastros de hoje");
  ctx.window.definirPeriodoClientesMaster("todos");
  assert.equal(ctx.filtrarClientesLista(clients)[0].id,"sem-venda");
  ctx.window.__integroSomenteClientesComVenda=true;
  assert.equal(ctx.filtrarClientesLista(clients).length,0,"mantém a restrição quando a flag está ativa");
  ctx.window.__integroSomenteClientesComVenda=false;
  perfil="supervisor";
  assert.equal(ctx.periodoPadraoConsultaClientesMaster(),"hoje");
  assert.equal(ctx.filtrarClientesLista(clients).length,0,"não amplia a consulta de outros perfis");
  perfil="master_local";
  ids.buscaClienteMaster.value="";
  const situacoes=[
    {id:"ativo",saldoDevedorCentavos:2,status:"QUITADO"},
    {id:"zerado",saldoDevedorCentavos:0,status:"ATIVO"},
    {id:"centavo",saldoDevedorCentavos:1,status:"ATIVO"},
    {id:"inadimplente",saldoDevedorCentavos:56000,recuperacaoCreditoId:"caso"},
    {id:"atrasado",saldoDevedor:"15,20",status:"INADIMPLENTE"},
    {id:"nao-verificado",saldoDevedor:"--",status:"ATIVO"},
    {id:"sem-registro",possuiHistoricoVenda:true,status:"QUITADO"},
    {id:"novo"}
  ];
  for (const [filtro,esperados] of [
    ["ATIVO",["ativo","centavo","atrasado"]],
    ["INATIVO",["zerado","novo"]],
    ["INADIMPLENTE",["inadimplente"]]
  ]) {
    values.filtroClienteStatusMaster=[filtro];
    assert.deepEqual(Array.from(ctx.filtrarClientesLista(situacoes), c=>c.id),esperados);
  }
  assert.equal(ctx.situacaoConsultaCliente(situacoes[2]),"ATIVO");
  assert.equal(ctx.situacaoConsultaCliente(situacoes[5]),"SALDO A CONFERIR");


});

test("Consulta de Clientes não reutiliza cache do Dashboard sem vínculo da venda",async()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const from=html.indexOf("  let cacheConsultaClientes = null;");
 const to=html.indexOf("  function ajustarMenuOperacaoClientesEquipes(",from);
 let linked=0;
 const raw={id:"cliente-antigo",clientePlataformaId:"empresa-a"};
 const ctx=vm.createContext({window:{clientesEmpresaMasterCache:[raw],clientesCache:[raw]},tenantId:()=>"empresa-a",
   usuarioId:()=>"master-a",db:()=>null,clienteVisivelParaUsuario:()=>true,
   vincularHistoricoVendasAosClientes:async rows=>{linked++;return rows.map(row=>({...row,_possuiVendaAtivaConsulta:true}));}});
 vm.runInContext(html.slice(from,to),ctx);
 assert.equal((await ctx.carregarClientesEmpresa())[0]._possuiVendaAtivaConsulta,true);
 assert.equal((await ctx.carregarClientesEmpresa())[0]._possuiVendaAtivaConsulta,true);
 assert.equal(linked,1);
 ctx.window.clientesEmpresaMasterCache=[raw];
 assert.equal((await ctx.carregarClientesEmpresa())[0]._possuiVendaAtivaConsulta,true);
 assert.equal(linked,2);
});

test("cadastro com confirmação demorada informa etapa e impede reenvio mesmo após remontar formulário", async () => {
  const vm=require("node:vm");
  const html=source("master-local.html");
  const salvar=html.slice(html.indexOf("  const cadastrosClienteEmAndamento"),html.indexOf("  window.salvarCadastroCompletoClienteOperacional"));
  let botao={disabled:false,isConnected:true,textContent:"Salvar cliente",closest:()=>null};
  const campos={opClienteTipo:{value:"PF"},opClienteDocumento:{value:"12345678901"},opClienteNome:{value:"CLIENTE FICTÍCIO"},opClienteTelefone:{value:"11999990000"}};
  let timer, finish, chamadas=0;
  const mensagens=[];
  const contexto={window:null,console,document:{getElementById:id=>id==="btnSalvarClienteOp"?botao:campos[id]},
    aplicarCaixaAltaFormularioCliente(){},tenantId:()=>"empresa_teste",usuarioAtual:()=>({id:"teste"}),
    coletarTelefonesClienteCadastro:()=>[{numero:"11999990000"}],db:()=>({}),notificarIntegro:m=>mensagens.push(m),
    setTimeout:fn=>{timer=fn;return 1;},clearTimeout(){},
    ClientesService:{criarClienteComLegado:opts=>{chamadas++;assert.equal(opts.consultaServidor,true);opts.aoConfirmarCadastro();return new Promise(resolve=>finish=resolve);}},
    enviarFotoClienteCadastro:async()=>null,enviarAnexosClienteCadastro:async()=>[],fecharDrawerClienteMaster(){}
  };
  contexto.window=contexto;vm.createContext(contexto);vm.runInContext(salvar,contexto);
  const handler=contexto.salvarCadastroClienteOperacional;
  const pendente=handler({preventDefault(){}});
  assert.equal(botao.disabled,true);
  assert.equal(botao.textContent,"Confirmando cadastro...");
  timer();
  assert.equal(botao.textContent,"Aguardando confirmação...");
  assert.match(mensagens[0],/Não envie/);
  await handler({preventDefault(){}});
  assert.equal(chamadas,1);
  botao.isConnected=false;
  botao={disabled:false,isConnected:true,textContent:"Salvar cliente"};
  await handler({preventDefault(){}});
  assert.equal(chamadas,1);
  // A segunda tentativa bloqueada não pode remover a proteção da primeira.
  await handler({preventDefault(){}});
  assert.equal(chamadas,1);
  finish({clienteOperacionalId:"op",clienteLegadoId:"leg"});
  await pendente;
  assert.ok(mensagens.some(m=>m.includes("Cliente cadastrado com sucesso.")));
  assert.equal(botao.textContent,"Salvar cliente","tentativa anterior não muda o formulário remontado");
});

test("Master Local Consultar não cria clientes; CTA só em Leads e Captação", () => {
  const vm=require("node:vm"), html=source("master-local.html");
  const fonte=html.slice(html.indexOf("  window.abrirCriacaoClienteLeadsMasterLocal"),html.indexOf("  function garantirAbasLeadsMasterLocal"));
  const cadastro={dataset:{}};
  let perfil=true,ativa="clientes",destino="";
  const contexto={window:null,document:{getElementById:id=>id==="adicionarCliente"?cadastro:{classList:{contains:()=>id===ativa}}},
    leadsMenuMasterLocal:()=>perfil,navegarModuloClientesMasterLocal:id=>{destino=id},
    IntegroNavegacaoUnificada:{abrirPorId:id=>{destino=id}}};
  contexto.window=contexto;vm.createContext(contexto);vm.runInContext(fonte,contexto);
  contexto.abrirCriacaoClienteLeadsMasterLocal();assert.equal(destino,"");
  ativa="indicacoes";contexto.abrirCriacaoClienteLeadsMasterLocal();assert.equal(destino,"adicionarCliente");assert.equal(cadastro.dataset.origemCriacaoCliente,"indicacoes");
  contexto.voltarCriacaoClienteLeadsMasterLocal();assert.equal(destino,"indicacoes");
  ativa="captacao";contexto.abrirCriacaoClienteLeadsMasterLocal();assert.equal(destino,"adicionarCliente");assert.equal(cadastro.dataset.origemCriacaoCliente,"captacao");
  contexto.voltarCriacaoClienteLeadsMasterLocal();assert.equal(destino,"captacao");
  perfil=false;destino="";contexto.abrirCriacaoClienteLeadsMasterLocal();assert.equal(destino,"");
  const tela=html.slice(html.indexOf('<section id="clientes"'),html.indexOf('<section id="adicionarCliente"'));
  assert.doesNotMatch(tela,/clientes-header-create/);
  assert.match(html,/perfilConsulta && perfilConsulta !== "master_local"/);
});

test("consulta usa valores inteiros, status visual e controles acessíveis no Executivo 01", () => {
  const html=source("master-local.html"),css=source("css/cliente-gestao-final.css");
  assert.match(html,/data-cliente-kpi="\$\{chave\}"/);
  assert.match(html,/data-cliente-status="\$\{esc\(status\)\}"/);
  for(const rotulo of ["Filtros","Consultar","Exportar"]) assert.match(html,new RegExp('aria-label="'+rotulo+'" title="'+rotulo+'"'));
  assert.match(css,/grid-template-columns:minmax\(0,1fr\) repeat\(3,44px\)/);
  assert.match(css,/data-cliente-kpi="saldoEmAberto"\]\{grid-column:1\/-1!important/);
  assert.match(css,/data-cliente-status="ATIVO"\]/);
  assert.match(css,/data-cliente-status="INADIMPLENTE"\]/);
});

test("consulta Master Local inicia hoje civil de SP, avança dia à meia-noite e preserva intervalo explícito",()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  function deslocarDiaCadastroCliente("),fim=html.indexOf("  function dataCadastroClienteMaster(",inicio);
 let hoje="2026-12-28";
 const campos={filtroClienteDataInicioMaster:{value:""},filtroClienteDataFimMaster:{value:""}};
 const ctx={window:null,document:{getElementById:id=>campos[id],querySelectorAll:()=>[]},dataHojeClientesMaster:()=>hoje,Intl,Date};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 assert.equal(ctx.periodoPadraoConsultaClientesMaster(),"hoje");
 ctx.definirPeriodoClientesMaster("hoje");
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.periodoConsultaClientesMaster())),{inicio:"2026-12-28",fim:"2026-12-28",todos:false});
 hoje="2026-12-29";assert.equal(ctx.periodoConsultaClientesMaster().inicio,"2026-12-29");
 ctx.definirPeriodoClientesMaster("7dias");assert.equal(ctx.periodoConsultaClientesMaster().inicio,"2026-12-23");
 campos.filtroClienteDataInicioMaster.value="2026-11-01";campos.filtroClienteDataFimMaster.value="2026-11-30";
 assert.equal(ctx.periodoConsultaClientesMaster().fim,"2026-11-30");
 ctx.definirPeriodoClientesMaster("todos");assert.equal(ctx.periodoConsultaClientesMaster().todos,true);
 ctx.definirPeriodoClientesMaster(ctx.periodoPadraoConsultaClientesMaster());assert.equal(ctx.periodoConsultaClientesMaster().inicio,"2026-12-29");
 assert.equal(ctx.inicioDiaCadastroSP("2026-12-28").toISOString(),"2026-12-28T03:00:00.000Z");
 assert.equal(ctx.inicioDiaCadastroSP("2018-01-02").toISOString(),"2018-01-02T02:00:00.000Z");
});

test("consulta por cadastro combina tenant e dia no servidor, cursores completos e fonte confirmada",async()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  function deslocarDiaCadastroCliente("),fim=html.indexOf("  function dataCadastroClienteMaster(",inicio);
 const ctx={window:null,Intl,Date};ctx.window=ctx;vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 const registro=(id,t,d)=>({id,data:()=>({clientePlataformaId:t,criadoEm:d})});
 const docs=Array.from({length:125},(_,i)=>registro("c"+String(i).padStart(3,"0"),"empresa-a",new Date("2026-12-28T18:00:00Z")));
 docs.push(registro("outro-dia","empresa-a",new Date("2026-12-28T02:59:59Z")),registro("fora","empresa-b",new Date("2026-12-28T18:00:00Z")));
 const chamadas=[];
 const database={collection:n=>{const filtros=[],ordens=[];let limite,apos=null;const ref={where:(...f)=>{filtros.push(f);return ref},orderBy:(...o)=>{ordens.push(o);return ref},limit:l=>{limite=l;return ref},startAfter:c=>{apos=c;return ref},get:async opts=>{
   assert.equal(opts.source,"server");assert.equal(limite,100);assert.equal(filtros[0][0],"clientePlataformaId");assert.equal(filtros[0][2],"empresa-a");
   assert.equal(filtros[1][2].toISOString(),"2026-12-28T03:00:00.000Z");assert.equal(filtros[2][2].toISOString(),"2026-12-29T03:00:00.000Z");assert.equal(ordens[0][0],"criadoEm");
   const encontrados=docs.filter(d=>d.data().clientePlataformaId==="empresa-a"&&d.data().criadoEm>=filtros[1][2]&&d.data().criadoEm<filtros[2][2]);
   const offset=apos?encontrados.findIndex(d=>d.id===apos.id)+1:0;chamadas.push({offset,n});return {docs:encontrados.slice(offset,offset+limite)};
 }};return ref;}};
 const resultado=await ctx.listarCadastrosPorPeriodo(database,"clientes_operacionais","empresa-a",{inicio:"2026-12-28",fim:"2026-12-28"},()=>true);
 assert.equal(resultado.length,125);assert.deepEqual(chamadas.map(c=>c.offset),[0,100]);assert.equal(new Set(resultado.map(c=>c.id)).size,125);
 for(const c of ["clientes","clientes_operacionais"])assert.ok(JSON.parse(source("firestore.indexes.json")).indexes.some(i=>i.collectionGroup===c&&i.fields.map(f=>f.fieldPath).join(",")==="clientePlataformaId,criadoEm"));
});

test("58 clientes são renderizados em lotes estáveis 20+20+18 sem perder a contagem total",()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  function renderListaClientesMaster("),fim=html.indexOf('  document.addEventListener("click",evento=>{\n    const atalho',inicio);
 let onMore,markup="",acumulado="",kpi=0;const button={hidden:false,addEventListener:(event,fn)=>{onMore=fn}},contador={textContent:""};
 const box={set innerHTML(v){markup=v;},querySelector:s=>s==="[data-clientes-mais]"?button:s==="[data-clientes-contagem]"?contador:s==="tbody"?{insertAdjacentHTML:(p,h)=>{acumulado+=h}}:null};
 const ctx={window:{IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"})}},document:{getElementById:()=>box},escopoPerfilClientesMaster:()=>"tenant-a:uid-a",renderResumoClientes:l=>{kpi=l.length},renderRelatoriosClientes(){},cargoPermiteTodosClientes:()=>false,usuarioAtual:()=>({}),normalizarTexto:x=>x,nomeCliente:c=>c.nome,situacaoConsultaCliente:()=> "INATIVO",documentoCliente:()=>"",telefoneCliente:()=>"",nomeUsuarioPorId:()=>"-",nomeEquipePorId:()=>"-",scoreCliente:()=>50,saldoConsultaClienteCentavos:()=>0,moeda:n=>"R$ "+n,esc:x=>String(x??"")};
 vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 const clientes=Array.from({length:58},(_,i)=>({id:"c"+i,nome:"Cliente "+String(i+1).padStart(2,"0")}));
 ctx.renderListaClientesMaster(clientes);
 assert.equal(kpi,58);assert.equal((markup.match(/data-cliente-status=/g)||[]).length,20);assert.match(markup,/20 de 58 clientes/);
 onMore();assert.equal((acumulado.match(/data-cliente-status=/g)||[]).length,20);assert.equal(contador.textContent,"40 de 58 clientes");
 onMore();assert.equal((acumulado.match(/data-cliente-status=/g)||[]).length,38);assert.match(acumulado,/Cliente 58/);assert.equal(contador.textContent,"58 de 58 clientes");assert.equal(button.hidden,true);
});

test("rota Clientes Master Local prepara filtros sem consultar nem baixar a carteira inteira",async()=>{
 const vm=require("node:vm"),js=source("js/master-local.js");
 const inicio=js.indexOf("async function carregarModuloMasterLocal("),fim=js.indexOf("window.carregarModuloMasterLocal =",inicio);
 let oficiais=0,amplas=0,consultas=0;
 const ctx={window:{IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"})},prepararConsultaClientesMaster:()=>{oficiais++},buscarClientesEmpresaMaster:async()=>{consultas++}},State:{getUsuario:()=>({authUid:"uid-a"})},console,
   modulosMasterLocalCarregados:new Map(),modulosMasterLocalPendentes:new Map(),escopoMasterLocal:()=>"empresa-a:uid-a",sessaoMasterLocalValida:()=>true,
   carregarClientes:()=>{amplas++},carregarCarteiraOperacionalMasterLocal:()=>{amplas++}};
 vm.createContext(ctx);vm.runInContext(js.slice(inicio,fim),ctx);
 await ctx.carregarModuloMasterLocal("clientes",true);
 assert.equal(oficiais,1);assert.equal(amplas,0);assert.equal(consultas,0);
});

test("botão Consultar entrega o período escolhido à busca do servidor e usa os resultados confirmados",async()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  let geracaoConsultaPeriodoClientes=0;"),fim=html.indexOf("  window.limparFiltrosClientesMaster =",inicio);
 const campos={filtroClienteDataInicioMaster:{value:"2026-12-28"},filtroClienteDataFimMaster:{value:"2026-12-28"},clientesConsultaPeriodoAtual:{textContent:""}};
 const confirmados=[{id:"c1",clientePlataformaId:"empresa-a"}],queries=[];let renderizados,registrados;
 const estado={escopo:"empresa-a:uid-a",revisao:0};
 const ctx={window:null,estadoPerfilClientesMaster:()=>estado,escopoPerfilClientesMaster:()=>estado.escopo,registrarClientesPerfilMaster:(lista,escopo,revisao)=>{
   assert.equal(escopo,estado.escopo);assert.equal(revisao,estado.revisao);registrados=lista;return true;
 },document:{getElementById:id=>campos[id]||null},montarTelaClientes(){},tenantId:()=>"empresa-a",usuarioId:()=>"uid-a",
   IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"})},usuarioAtual:()=>({}),periodoConsultaClientesMaster:()=>({inicio:campos.filtroClienteDataInicioMaster.value,fim:campos.filtroClienteDataFimMaster.value,todos:false}),
   carregarClientesPeriodoMaster:async(periodo,vigente)=>{assert.equal(vigente(),true);queries.push(periodo);return confirmados},
   carregarClientesEmpresa:()=>assert.fail("Não pode carregar carteira ampla"),preencherFiltrosClientes(){},filtrarClientesLista:lista=>lista,renderListaClientesMaster:lista=>{renderizados=lista},notificarIntegro:m=>assert.fail(m)};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 await ctx.buscarClientesEmpresaMaster();
 assert.equal(queries[0].inicio,"2026-12-28");assert.equal(queries[0].fim,"2026-12-28");
 assert.equal(renderizados,confirmados);assert.equal(registrados,confirmados);assert.equal(ctx.clientesEmpresaMasterCache,undefined,"resultado diário não sobrescreve carteira global");assert.match(campos.clientesConsultaPeriodoAtual.textContent,/Horário de São Paulo/);assert.equal(ctx.clientesConsultaInicialV14,true);
 // Uma edição confirmou-se enquanto a nova consulta estava pendente.
 ctx.carregarClientesPeriodoMaster=async()=>{estado.revisao++;return [{id:"c-antigo"}];};
 await ctx.buscarClientesEmpresaMaster(true);
 assert.equal(registrados,confirmados);assert.equal(renderizados,confirmados,"a consulta atrasada não sobrescreve edição");
});

test("consulta mobile remove limite global de altura do wrapper real, sem rolagem aninhada",()=>{
 const css=source("css/cliente-gestao-final.css"),html=source("master-local.html");
 assert.match(css,/#clientesEmpresaMasterLista>\.clientes-table-wrap\{\s*height:auto!important;max-height:none!important;overflow:visible!important;min-height:0!important;\s*overscroll-behavior:auto!important;scrollbar-gutter:auto!important/);
 assert.match(html,/cliente-gestao-final\.css[^"']+rolagem=20261228-2/);
});

test("consulta iOS usa partes do dia civil em vez de depender da apresentação en-CA",()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  function diaCivilCadastroClientesSP("),fim=html.indexOf("  function dataCadastroClienteMaster(",inicio);
 const hoje=new Date("2026-12-29T01:00:00Z");
 class DataLocaleDivergente extends Date {
   constructor(...args){super(...(args.length?args:[hoje.getTime()]));}
   toLocaleDateString(){return "12/28/2026";}
 }
 const campos={filtroClienteDataInicioMaster:{value:""},filtroClienteDataFimMaster:{value:""}};
 const ctx={window:null,document:{getElementById:id=>campos[id],querySelectorAll:()=>[]},Intl,Date:DataLocaleDivergente};
 ctx.window=ctx;vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 assert.equal(ctx.dataHojeClientesMaster(),"2026-12-28");
 ctx.definirPeriodoClientesMaster("hoje");
 assert.equal(ctx.periodoConsultaClientesMaster().inicio,"2026-12-28");
 assert.equal(ctx.periodoConsultaClientesMaster().fim,"2026-12-28");
 ctx.definirPeriodoClientesMaster("ontem");
 assert.equal(ctx.periodoConsultaClientesMaster().inicio,"2026-12-27");
 assert.equal(ctx.diaCivilCadastroClientesSP(hoje),"2026-12-28");
 assert.match(html,/dataClienteISO = dataCliente \? diaCivilCadastroClientesSP\(dataCliente\)/);
}); 
test("consulta sem data válida e sem seleção Todos não faz leitura ampla",async()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  async function confirmarQueryClientesMaster("),fim=html.indexOf("  async function carregarClientesPeriodoMaster(",inicio);
 const ctx={};vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 await assert.rejects(ctx.listarCadastrosPorPeriodo({collection(){assert.fail("Não pode abrir coleção");}},"clientes","empresa-a",{inicio:"",fim:"",todos:false},()=>true),/período de cadastro válido/);
});

test("consulta informa etapa exata quando SDK exige índice sem expor dados no aviso",async()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const inicio=html.indexOf("  async function confirmarQueryClientesMaster("),fim=html.indexOf("  async function listarCadastrosPorPeriodo(",inicio);
 let aviso;const ctx={console:{warn:(...args)=>{aviso=args;}}};vm.createContext(ctx);vm.runInContext(html.slice(inicio,fim),ctx);
 const erro=Object.assign(new Error("The query requires an index. You can create it here: https://example.invalid/"),{code:"failed-precondition"});
 await assert.rejects(ctx.confirmarQueryClientesMaster({get:async opts=>{assert.equal(opts.source,"server");throw erro;}},"clientes_operacionais · período de cadastro"),e=>{
   assert.equal(e.etapaConsultaClientes,"clientes_operacionais · período de cadastro");
   assert.doesNotMatch(e.message,/https:/);return true;
 });
 assert.equal(aviso[2],erro);
 const denegado=Object.assign(new Error("permission denied"),{code:"permission-denied"});
 await assert.rejects(ctx.confirmarQueryClientesMaster({get:async()=>{throw denegado;}},"clientes"),e=>e===denegado);
});

test("gate de release exige os quatro índices permanentes da consulta e deduplicação",()=>{
 const script=source("scripts/deploy-tenant-indexes-rest.mjs");
 const wanted=script.slice(script.indexOf("const wanted=["),script.indexOf("// Consultas do ledger"));
 for(const [group,field] of [["clientes_operacionais","clienteLegadoId"],["clientes_operacionais","documentoNormalizado"],["clientes_operacionais","criadoEm"],["clientes","criadoEm"]]){
   assert.ok(wanted.includes("['"+group+"','"+field+"']"),group+"/"+field);
   assert.ok(JSON.parse(source("firestore.indexes.json")).indexes.some(i=>i.collectionGroup===group&&i.queryScope==="COLLECTION"&&i.fields.length===2&&i.fields[0].fieldPath==="clientePlataformaId"&&i.fields[1].fieldPath===field&&i.fields.every(f=>f.order==="ASCENDING")));
 }
 assert.match(script,/result\.every\(x=>x\?\.state==='READY'\)/);
});

test("gate compara direção implícita e explícita de __name__ do índice real",()=>{
 const vm=require("node:vm"),script=source("scripts/deploy-tenant-indexes-rest.mjs");
 const a=script.indexOf("function signature(fields)"),b=script.indexOf("async function list(group)",a);
 const ctx={};vm.createContext(ctx);vm.runInContext(script.slice(a,b),ctx);
 const base=[{fieldPath:"clientePlataformaId",order:"ASCENDING"},{fieldPath:"criadoEm",order:"ASCENDING"}];
 assert.equal(ctx.signature(base),ctx.signature([...base,{fieldPath:"__name__",order:"ASCENDING"}]));
 assert.notEqual(ctx.signature(base),ctx.signature([...base,{fieldPath:"__name__",order:"DESCENDING"}]));
});

test("gate valida consulta real por índice com tenant sintético e limite de uma leitura",()=>{
 const script=source("scripts/deploy-tenant-indexes-rest.mjs");
 assert.match(script,/tenantSintetico='__integro_probe_indices__'\+crypto\.randomUUID\(\)/);
 assert.match(script,/for\(const collectionId of \['clientes','clientes_operacionais'\]\)/);
 assert.match(script,/fieldPath:'clientePlataformaId'\},op:'EQUAL',value:\{stringValue:tenantSintetico\}/);
 assert.match(script,/fieldPath:'criadoEm'\},op:'GREATER_THAN_OR_EQUAL'/);
 assert.match(script,/fieldPath:'criadoEm'\},op:'LESS_THAN'/);
 assert.match(script,/fieldPath:'__name__'\},direction:'ASCENDING'/);
 assert.match(script,/limit:1/);
 assert.match(script,/request\('POST',probeUrl,\{structuredQuery\}\)/);
 assert.match(script,/A consulta por período de clientes não foi confirmada; Hosting permanecerá na versão anterior/);
});

test("Master Local monta filtros sem duplicar consulta e navegação dispara a ação oficial do dia",()=>{
 const html=source("master-local.html"),a=html.indexOf("  function montarTelaClientes(){"),b=html.indexOf("  function preencherFiltrosClientes(lista)",a);
 const montagem=html.slice(a,b);
 assert.match(montagem,/if\(master\)resetarConsultaClientesMaster\(\)/);
 assert.match(montagem,/if\(!master&&!window\.clientesConsultaInicialV14\)/);
 assert.match(montagem,/onclick="consultarClientesMasterAcao\(\)" aria-label="Consultar"/);
 assert.match(montagem,/if\(e\.key === "Enter"\) window\.consultarClientesMasterAcao\(\)/);
 assert.match(html,/Selecione o período e clique em Consultar/);
 assert.match(html,/if\(tela === "clientes"\) abrirConsultaClientesMasterNaEntrada\(\)/);
 const entrada=html.slice(html.indexOf("  function abrirConsultaClientesMasterNaEntrada(){"),html.indexOf("  const trocarTelaBaseClientes"));
 assert.match(entrada,/window\.limparFiltrosClientesMaster\(\)/);
 assert.match(entrada,/return window\.consultarClientesMasterAcao\(\)/);
 assert.match(html,/if\(window\.IntegroAcesso\?\.acessoUsuario\?\.\(usuarioAtual\(\)\)\?\.perfil==="master_local"\)resetarConsultaClientesMaster\(\)/);
});
test("detalhes técnicos extraem apenas token de índice, sem URL ou parâmetros adicionais",async()=>{
 const vm=require("node:vm"),html=source("master-local.html");
 const a=html.indexOf("  async function confirmarQueryClientesMaster("),b=html.indexOf("  async function listarCadastrosPorPeriodo(",a);
 const ctx={console:{warn(){}}};vm.createContext(ctx);vm.runInContext(html.slice(a,b),ctx);
 const erro=Object.assign(new Error("The query requires an index. https://example.invalid/?create_composite=ABCDEFGHijklmnop12345&extra=never-copy"),{code:"failed-precondition"});
 await assert.rejects(ctx.confirmarQueryClientesMaster({get:async()=>{throw erro;}},"clientes · período de cadastro"),e=>e.tokenIndiceClientes==="ABCDEFGHijklmnop12345"&&!e.message.includes("https://"));
});

test("gate rejeita assinatura idêntica READY de outra collection group e pagina pelos recursos reais",async()=>{
 const vm=require("node:vm"),script=source("scripts/deploy-tenant-indexes-rest.mjs");
 const a=script.indexOf("function pertenceGrupoIndice("),b=script.indexOf("for(const expected of wanted)",a);
 const prefix="projects/integro-novo/databases/(default)/collectionGroups/";
 const campos=[{fieldPath:"clientePlataformaId",order:"ASCENDING"},{fieldPath:"criadoEm",order:"ASCENDING"},{fieldPath:"__name__",order:"ASCENDING"}];
 const indice=(grupo,id)=>({name:prefix+grupo+"/indexes/"+id,queryScope:"COLLECTION",fields:campos,state:"READY"});
 const outro=indice("clientes_operacionais","op"),certo=indice("clientes","cl"),outroProjeto={...certo,name:certo.name.replace("integro-novo","outro-projeto")};
 const malformado={...certo,name:certo.name+"/extra"};
 let chamadas=[];
 const ctx={project:"integro-novo",encodeURIComponent,decodeURIComponent,pathOf:group=>"https://example.invalid/"+group,request:async(method,url)=>{
   assert.equal(method,"GET");chamadas.push(url);
   return url.includes("pageToken")?{indexes:[certo,malformado]}:{indexes:[outro,outroProjeto,{...certo,name:undefined}],nextPageToken:"segunda"};
 }};
 vm.createContext(ctx);vm.runInContext(script.slice(a,b),ctx);
 assert.equal(ctx.pertenceGrupoIndice(outro,"clientes"),false);
 assert.equal(ctx.pertenceGrupoIndice(certo,"clientes"),true);
 assert.equal(ctx.pertenceGrupoIndice(outroProjeto,"clientes"),false);
 assert.equal(ctx.pertenceGrupoIndice(malformado,"clientes"),false);
 assert.deepEqual(Array.from(await ctx.list("clientes"),x=>x.name),[certo.name]);
 assert.deepEqual(chamadas,["https://example.invalid/clientes","https://example.invalid/clientes?pageToken=segunda"]);
 assert.match(script,/Índice READY confirmado:/);
});

test("idade do cadastro segue aniversário e dia civil real de São Paulo",()=>{
 const vm=require("node:vm"),src=source("js/modules/unified-module-utils.js");
 const start=src.indexOf("  function idadeCivil("),end=src.indexOf("  // Segunda confirmação",start);
 const ctx={Intl,Date};vm.createContext(ctx);vm.runInContext(src.slice(start,end),ctx);
 assert.equal(ctx.idadeCivil("1990-12-30",new Date("2026-12-30T01:00:00Z")),35);
 assert.equal(ctx.idadeCivil("1990-12-30",new Date("2026-12-30T03:00:00Z")),36);
 assert.equal(ctx.idadeCivil("2026-12-31",new Date("2026-12-30T10:00:00Z")),null);
 assert.equal(ctx.idadeCivil("2000-02-31",new Date("2026-12-30T10:00:00Z")),null);
 assert.equal(ctx.idadeCivil("",new Date("2026-12-30T10:00:00Z")),null);
});
