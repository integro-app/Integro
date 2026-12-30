"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const html=fs.readFileSync("master-local.html","utf8");
const start=html.indexOf("/* ===== ÍNTEGRO PATCH FINAL - MASTER LOCAL:");
const script=html.slice(start,html.indexOf("</script>",start));
const el=(extra={})=>({value:"",innerHTML:"",className:"",style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},
 setAttribute(){},removeAttribute(){},...extra});
const sale=(id,more={})=>({id,clienteNome:id,clientePlataformaId:"empresa-a",equipeId:"norte",clienteId:"cliente-"+id,
 statusVenda:"ATIVA",ativo:true,saldoDevedorCentavos:12000,dataVenda:"2026-12-28",...more});
function app(rows,related={},options={}){
 const selectors=new Map(),events=new Map(),teams=[],calls=[],redirects=[],dialogs=new Map();
 const list=el({querySelector:()=>null}),search=el(),status=el(),begin=el(),end=el(),vendedor=el(),tipo=el(),horaInicio=el(),horaFim=el(),documento=el(),telefone=el();
 for(const [key,value] of Object.entries({"#vendaBuscaTexto":search,"#vendaFiltroStatus":status,"#vendaFiltroTipo":tipo,
  "#vendaFiltroHoraInicio":horaInicio,"#vendaFiltroHoraFim":horaFim,"#vendaFiltroDocumento":documento,"#vendaFiltroTelefone":telefone,"#vendaFiltroDataInicio":begin,"#vendaFiltroDataFim":end,"#vendaFiltroVendedor":vendedor,"#listaVendas":list,
  "#resumoFiltrosVendas":el(),".vendas-filter-btn":el()}))selectors.set(key,value);
 const card=el({querySelector:key=>selectors.get(key)});
 selectors.set("#vendas",el({querySelector:()=>card}));
 const document={querySelector:key=>selectors.get(key),querySelectorAll:key=>key.includes('vendaEquipeFiltro')?teams:[],
  addEventListener:(event,cb)=>events.set(event,cb),
  getElementById:id=>dialogs.get(id),
  body:{append:dialog=>dialogs.set(dialog.id,dialog)},
  createElement:tag=>el({tagName:tag,addEventListener(name,cb){this[name+'Callback']=cb;},showModal(){this.open=true;},close(){this.open=false;this.closeCallback?.();},remove(){dialogs.delete(this.id);}})};
 const api=()=>({collection(name){
  const trail={name},filters=[];return {where(field,op,value){filters.push([field,op,value]);Object.assign(trail,{field,op,value});return this;},
   orderBy(sort){trail.sort=sort;return this;},startAfter(cursor){trail.cursor=cursor;return this;},
   limit(max){trail.max=max;return this;},async get(){
    calls.push(trail);
    const source=name==="vendas"?rows.filter(v=>!filters.some(([field,op,value])=>field==="dataVenda"&&op==="=="&&v[field]!==value)):(related[name]||[]).filter(v=>filters.every(([field,op,value])=>op==="in"?value.includes(field==="__name__"?v.id:v[field]):v[field]===value));
    const slice=source.slice(trail.cursor?source.findIndex(v=>v.id===trail.cursor)+1:0).slice(0,trail.max??10000);
    return {docs:slice.map(({id,...v})=>({id,data:()=>v}))};
   }};
 }});
 api.FieldPath={documentId:()=>"__name__"};
 const window={State:{getUsuario:()=>({}),getTenantId:()=>"empresa-a"},firebase:{firestore:api,auth:()=>({currentUser:{uid:"master-a"}})},
  IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local",tenantId:"empresa-a"})},
  IntegroRecuperacaoCredito:{abrirDaVenda:args=>redirects.push(args)}};
 const FixedDate=class extends Date{constructor(...args){super(...(args.length?args:["2026-12-29T02:59:00Z"]));}};
 vm.runInNewContext(script,{window,document,Intl,Date:FixedDate,setTimeout(){},notificarIntegro(){}});
 window.prepararDatasFiltroVendasMasterLocal();
 if(!options.defaultToday){begin.value="2000-01-01";end.value="2100-12-31";}
 function click(dataset,hasAttribute=()=>false,dialog=null){const btn={dataset,hasAttribute,closest:selector=>selector==="#igVendaOpcoes"?dialog:null};return events.get("click")({target:{closest:()=>btn}});}
 return {window,list,search,status,begin,end,teams,calls,redirects,click,horaInicio,horaFim,documento,telefone,dialogs};
}
test("Vendas do Master Local combina equipe, faixa de dias de São Paulo e status",async()=>{
 const x=app([
  sale("Norte ativa dia 18",{dataVenda:"2026-12-19T02:59:00Z"}),
  sale("Norte ativa dia 19",{dataVenda:"2026-12-19T03:00:00Z"}),
  sale("Sul ativa",{equipeId:"sul",dataVenda:"2026-12-18"}),
  sale("Norte em recuperação",{ativo:false,status:"ATIVA",statusVenda:"EM_RECUPERACAO",dataVenda:"2026-12-18"}),
  sale("Norte quitada",{statusVenda:"QUITADA",dataVenda:"2026-12-18"}),
  sale("Outra empresa",{clientePlataformaId:"empresa-b",dataVenda:"2026-12-18"}),
 ]);
 x.teams.push({value:"norte",dataset:{nome:"Norte"}});
 x.begin.value=x.end.value="2026-12-18";x.status.value="ATIVA";
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Norte ativa dia 18/);
 assert.doesNotMatch(x.list.innerHTML,/dia 19|Sul ativa|recuperação|Norte quitada|Outra empresa/);
 x.status.value="INATIVA";
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Norte em recuperação/);
 assert.match(x.list.innerHTML,/Norte quitada/);
 assert.doesNotMatch(x.list.innerHTML,/Norte ativa/);
 assert.deepEqual(x.calls[0],{name:"vendas",field:"clientePlataformaId",op:"==",value:"empresa-a",sort:"__name__",max:81});
});
test("período histórico explicitamente selecionado pagina além de 80 registros",async()=>{
 const rows=Array.from({length:81},(_,i)=>sale("Venda "+i,{dataVenda:i===0?"2018-06-01":"2026-12-28"}));
 const x=app(rows);
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Venda 0/);
 assert.match(x.list.innerHTML,/Buscar em mais vendas/);
 assert.doesNotMatch(x.list.innerHTML,/Venda 80/);
 x.click({},name=>name==="data-vendas-mais");
 for(let i=0;i<40;i++)await Promise.resolve();
 assert.match(x.list.innerHTML,/Venda 80/);
 assert.match(x.list.innerHTML,/Venda 0/);
 assert.equal(x.calls.filter(c=>c.name==='vendas')[1].cursor,"Venda 79");
});
test("ação de venda ativa prepara o encaminhamento da venda exata, sem dar baixa",async()=>{
 const x=app([sale("venda-norte"),sale("venda-inativa",{ativo:false})]);
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/data-vendas-opcoes="venda-norte"/);
 assert.doesNotMatch(x.list.innerHTML,/data-vendas-inadimplente=/);
 x.click({vendasOpcoes:"venda-inativa"});
 const inativa=x.dialogs.get("igVendaOpcoes");
 assert.ok(inativa.open);
 assert.doesNotMatch(inativa.innerHTML,/data-vendas-inadimplente=/);
 inativa.close();
 const reads=x.calls.length;
 x.click({vendasOpcoes:"venda-norte"});
 const opcoes=x.dialogs.get("igVendaOpcoes");
 assert.ok(opcoes.open);
 assert.match(opcoes.innerHTML,/data-vendas-inadimplente="venda-norte"/);
 assert.doesNotMatch(opcoes.innerHTML,/data-vendas-inadimplente="venda-inativa"/);
 assert.equal(x.calls.length,reads);
 x.click({vendasInadimplente:"venda-norte"},()=>false,opcoes);
 assert.equal(opcoes.open,false);
 assert.equal(x.redirects[0].clienteId,"cliente-venda-norte");
 assert.equal(x.redirects[0].vendaId,"venda-norte");
 assert.equal(x.redirects[0].saldoDevedorCentavos,12000);
});

test("Vendas conserva rótulos para a leitura dos cartões móveis",async()=>{
 const x=app([sale("Venda mobile")]);
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/<table class="vendas-table" role="table">/);
 for(const label of ["Cliente","Vendedor","Equipe","Status","Saldo","Data","Ações"]){
  assert.ok(x.list.innerHTML.includes('data-label="'+label+'"'));
 }
 assert.match(html,/<style id="integro-master-local-mobile-1219">\s*@media\(max-width:700px\)/);
});

test("busca avançada combina telefone da ficha, CPF, hora de São Paulo, equipe e contrato fechado",async()=>{
 const x=app([sale("Norte encontrado",{clienteId:"qa-a",statusVenda:"EM_RECUPERACAO",ativo:false,recuperacaoCreditoId:"rc",dataVenda:"2026-12-24",criadoEmTexto:"2026-12-24T13:30:00Z",valorTotalVendaCentavos:56000}),
 sale("Norte outro horário",{clienteId:"qa-a",dataVenda:"2026-12-24",criadoEmTexto:"2026-12-24T17:00:00Z"}),
 sale("Norte outra empresa",{clienteId:"qa-b",dataVenda:"2026-12-24",criadoEmTexto:"2026-12-24T13:30:00Z",ativo:false,statusVenda:"EM_RECUPERACAO"})],{
 clientes_operacionais:[{id:"qa-a",clientePlataformaId:"empresa-a",cpf:"123.456.789-00",telefonePrincipal:"(11) 99999-0000"},
 {id:"qa-b",clientePlataformaId:"empresa-b",cpf:"123.456.789-00",telefonePrincipal:"(11) 99999-0000"}]});
 x.status.value="INATIVA";x.documento.value="12345678900";x.telefone.value="11999990000";x.horaInicio.value="10:00";x.horaFim.value="11:00";
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Norte encontrado/);
 assert.match(x.list.innerHTML,/560,00/);
 assert.match(x.list.innerHTML,/data-venda-tone="red"/);
 assert.match(x.list.innerHTML,/10:30/);
 assert.doesNotMatch(x.list.innerHTML,/outro horário|outra empresa/);
 assert.ok(x.calls.some(c=>c.name==="clientes_operacionais"));
});

test("busca seletiva encontra venda além da primeira página sem exigir novo clique",async()=>{
 const x=app([...Array.from({length:80},(_,i)=>sale("Venda "+i)),sale("EXCLUSIVA")]);
 x.search.value="EXCLUSIVA";
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/EXCLUSIVA/);
 assert.equal(x.calls.filter(c=>c.name==="vendas").length,2);
});
test("ficha e filtros não inventam score nem reutilizam registros não autorizados",()=>{
 assert.match(script,/scoreNaVenda.*scoreNoContrato.*scoreClienteNaVenda.*scoreVenda/);
 assert.match(script,/score=.*Não registrado/);
 assert.match(script,/where\('clientePlataformaId','==',scope\.tenant\)\.where\('vendaId','==',venda\._id\)/);
 assert.match(script,/scopeVendas\(\)\?\.key!==scope\.key\|\|!dialog\.isConnected/);
 const drawer=fs.readFileSync("js/integro-filter-drawer.js","utf8");
 assert.match(drawer,/await global\.carregarEquipesFiltroVendasMasterLocal/);
 assert.match(drawer,/clone\.querySelector\('\.vendas-filter-actions'\)\?\.remove/);
});


test("Vendas abre apenas com pesquisa, filtro e busca e preserva o reset na gaveta",async()=>{
 const drawer=fs.readFileSync("js/integro-filter-drawer.js","utf8");
 const css=fs.readFileSync("css/cliente-gestao-final.css","utf8");
 assert.doesNotMatch(html,/class="ghost-btn vendas-clear-btn"/);
 assert.match(html,/<div id="listaVendas" class="vendas-initial-state"><\/div>/);
 assert.match(drawer,/bar\.append\(submit\); \/\/ Pesquisa, Filtros, Buscar/);
 assert.match(drawer,/clear\.textContent='Limpar filtros'/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\) 44px 44px!important/);
 const x=app([sale("Venda de teste")]);
 await x.window.buscarVendasMasterLocal();assert.match(x.list.innerHTML,/Venda de teste/);
 x.window.limparFiltrosVendasMasterLocal();assert.equal(x.list.innerHTML,"");assert.equal(x.list.className,"vendas-initial-state");
 assert.equal(x.begin.value,"2026-12-28");assert.equal(x.end.value,"2026-12-28");
 x.horaInicio.value="17:00";x.horaFim.value="08:00";
 await x.window.buscarVendasMasterLocal();assert.match(x.list.innerHTML,/hora inicial não pode/);assert.equal(x.list.className,"vendas-empty-state");
});

test("supervisor consulta vendas somente de suas equipes, sem ação de encaminhamento do Master Local",async()=>{
 const x=app([sale("Norte",{equipeId:"norte"}),sale("Sul",{equipeId:"sul"}),sale("Fora",{equipeId:"norte",clientePlataformaId:"empresa-b"})]);
 x.window.IntegroAcesso.acessoUsuario=()=>({perfil:"supervisor",tenantId:"empresa-a",equipeIds:["norte"]});
 let listaChamadas=[];
 x.window.firebase.app=()=>({functions:()=>({httpsCallable:()=>async req=>{listaChamadas.push(req);return {data:{ok:true,modo:"LISTA",cursor:"",vendas:[sale("Norte",{equipeId:"norte"}),sale("Sul",{equipeId:"sul"}),sale("Fora",{equipeId:"norte",clientePlataformaId:"empresa-b"})]}};}})});
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Norte/);
 assert.doesNotMatch(x.list.innerHTML,/Sul|Fora|data-vendas-inadimplente/);
 assert.equal(listaChamadas[0].acao,"LISTAR");
 assert.equal(listaChamadas[0].dataInicio,"2026-12-28");assert.equal(listaChamadas[0].dataFim,"2026-12-28");
 assert.ok(!x.calls.some(c=>c.name==="vendas"),"supervisor usa servidor, não consulta ampla no SDK");
 x.window.IntegroAcesso.acessoUsuario=()=>({perfil:"supervisor",tenantId:"empresa-a",equipeIds:[]});
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/perfil autorizado/);
});
test("gerência confere caixa e confirma devolução antes de pedir estorno; pagamento protege a venda",async()=>{
 const begin=script.indexOf("  function montarEstornoGerencialVenda("),end=script.indexOf("  let detalheVendaToken=",begin);
 const calls=[];let closed=0,refreshed=0;
 const controls={};
 for(const key of ["consultar","status","valor","motivo","confirma","executar"]){
  controls[key]={disabled:false,textContent:"",value:"",checked:false,addEventListener(_,fn){this.click=fn}};
 }
 const alvo={innerHTML:"",querySelector:sel=>controls[sel.match(/data-estorno-(.*?)\]/)?.[1]]};
 const dialog={isConnected:true,querySelector:()=>alvo,close(){closed++}};
 const scope={key:"u:tenant"};
 const window={buscarVendasMasterLocal:()=>refreshed++,firebase:{app:()=>({functions:()=>({httpsCallable:()=>async entrada=>{
   calls.push(entrada);
   return {data:entrada.acao==="CONSULTAR"?{ok:true,modo:"CONSULTA",vendaId:"v1",principalCentavos:9000,caixaDestinoId:"atual",originalFechado:true,dataOperacional:"2026-12-25"}:{ok:true,vendaId:"v1",caixaDestinoId:"atual"}};
 }})})}};
 const inicioCall=script.indexOf("  async function chamarCancelamentoGerencial("),fimCall=script.indexOf("  async function carregarPagina(",inicioCall);
 const montar=vm.runInNewContext(script.slice(inicioCall,fimCall)+script.slice(begin,end)+";montarEstornoGerencialVenda",{window,normalStatus:v=>v.toLowerCase(),esc:v=>String(v),dinheiro:v=>"R$ "+v,scopeVendas:()=>scope,detalheVendaToken:1});
 montar(dialog,{_id:"v1",statusVenda:"ATIVA",totalPagoCentavos:100},scope,1);
 assert.equal(alvo.innerHTML,"");
 montar(dialog,{_id:"v1",statusVenda:"ATIVA",totalPagoCentavos:0},scope,1);
 assert.match(alvo.innerHTML,/Conferir estorno/);
 await controls.consultar.click();
 assert.equal(calls[0].acao,"CONSULTAR");
 assert.match(alvo.innerHTML,/caixa atual do vendedor/);
 await controls.executar.click();
 assert.equal(calls.length,1);
 controls.valor.value="90,00";controls.motivo.value="Devolução integral conferida";controls.confirma.checked=true;
 await controls.executar.click();
 assert.equal(calls[1].caixaDestinoEsperadoId,"atual");
 assert.equal(calls[1].principalDevolvidoCentavos,9000);
 assert.equal(closed,1);assert.equal(refreshed,1);
});

test("Master Local confere e recompõe extrato somente após autorização explícita, sem lançar recebimento",async()=>{
 const begin=script.indexOf("  function montarRecomposicaoLedger("),end=script.indexOf("  let detalheVendaToken=",begin);
 const calls=[];
 const controls={};
 for(const key of ["conferir","status","confirmacao","aplicar"])controls[key]={disabled:false,textContent:"",checked:false,addEventListener(_,fn){this.click=fn}};
 const alvo={innerHTML:"",hidden:true,querySelector:sel=>controls[sel.match(/data-ledger-(.*?)\]/)?.[1]]};
 const dialog={isConnected:true,querySelector:()=>alvo};
 const scope={key:"u:empresa",perfil:"master_local"};
 const window={firebase:{app:()=>({functions:()=>({httpsCallable:()=>async entrada=>{
   calls.push(entrada);return {data:{ok:true,vendaId:"v1",caixaId:"cx",dataOperacional:"2026-12-25",saldoCaixaCentavos:33000,
    recebidoCentavos:33000,valorAusenteCentavos:25200,quantidade:9,conferenciaId:"f".repeat(64)}};
 }})})}};
 const montar=vm.runInNewContext(script.slice(begin,end)+";montarRecomposicaoLedger",{window,esc:v=>String(v),dinheiro:v=>"R$ "+v,valorVenda:()=>280,scopeVendas:()=>scope,detalheVendaToken:1});
 montar(dialog,{_id:"v1"},{...scope,perfil:"supervisor"},1);assert.equal(alvo.innerHTML,"");
 montar(dialog,{_id:"v1"},scope,1);
 await controls.conferir.click();assert.equal(calls[0].acao,"CONFERIR_LEDGER");assert.match(alvo.innerHTML,/R\$ 252/);
 await controls.aplicar.click();assert.equal(calls.length,1);
 controls.confirmacao.checked=true;await controls.aplicar.click();
 assert.equal(calls[1].acao,"RECONSTRUIR_LEDGER");assert.equal(calls[1].valorEsperadoCentavos,25200);
 assert.equal(calls[1].caixaId,"cx");assert.equal(calls[1].confirmarRecomposicao,true);
 assert.match(alvo.innerHTML,/Nenhum saldo foi movimentado/);
});

test("Master Local preenche hoje civil de São Paulo e consulta somente dataVenda do dia no servidor",async()=>{
 const x=app([sale("Hoje",{dataVenda:"2026-12-28"}),sale("Amanhã",{dataVenda:"2026-12-29"}),sale("Ontem",{dataVenda:"2026-12-27"})],{}, {defaultToday:true});
 assert.equal(x.begin.value,"2026-12-28");assert.equal(x.end.value,"2026-12-28");
 await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Hoje/);assert.doesNotMatch(x.list.innerHTML,/Ontem|Amanhã/);
 assert.equal(x.calls.filter(c=>c.name==="vendas").length,1);
 assert.equal(x.calls[0].field,"dataVenda");assert.equal(x.calls[0].value,"2026-12-28");
 x.begin.value=x.end.value="2026-12-27";await x.window.buscarVendasMasterLocal();
 assert.match(x.list.innerHTML,/Ontem/);assert.doesNotMatch(x.list.innerHTML,/Hoje|Amanhã/);
 x.begin.value=x.end.value="";await x.window.buscarVendasMasterLocal();assert.doesNotMatch(x.list.innerHTML,/Ontem/);assert.match(x.list.innerHTML,/Hoje/);
 const index=JSON.parse(fs.readFileSync("firestore.indexes.json","utf8"));
 assert.ok(index.indexes.some(i=>i.collectionGroup==="vendas"&&i.fields.map(f=>f.fieldPath).join(",")==="clientePlataformaId,dataVenda"));
 const drawer=fs.readFileSync("js/integro-filter-drawer.js","utf8");
 assert.match(drawer,/ig-vendas-equipes-picker/);assert.match(drawer,/equipes selecionadas/);assert.match(drawer,/'master_local','gerente','supervisor'/);
});

test("Ficha de venda consolida baixas por data real, mantém parcelas e estornos auditáveis",()=>{
 const begin=script.indexOf("  function centavosRegistro("),end=script.indexOf("  let detalheVendaToken=",begin);
 const helpers=vm.runInNewContext(script.slice(begin,end)+";({agruparPagamentosVenda,htmlRegistrosVenda})",{
   normalStatus:v=>String(v||"").toLowerCase().replace(/_/g," "),esc:v=>String(v??""),dinheiro:v=>"R$ "+v.toFixed(2),dataVenda:v=>String(v.dataVenda||""),dataBR:v=>v._data.split("-").reverse().join("/")
 });
 const paid=Array.from({length:10},(_,i)=>({id:"payment-"+i,parcelaId:"parc-"+i,status:"CONFIRMADO",syncStatus:"SINCRONIZADO",dataPagamento:"2026-12-25",dataOperacional:"2026-12-24",valorCentavos:2800}));
 const payments=[...paid,paid[0],{id:"rev",status:"ESTORNADO",dataPagamento:"2026-12-25",valorCentavos:5000},{id:"pending",status:"PENDENTE",dataPagamento:"2026-12-25",valorCentavos:5000}];
 const result=helpers.agruparPagamentosVenda(payments);
 assert.equal(result.groups.length,1);assert.equal(result.groups[0].day,"2026-12-25");assert.equal(result.groups[0].total,28000);assert.equal(result.groups[0].items.length,10);assert.equal(result.other.length,2);
 const parcels=[{id:"parc-0",status:"PAGA",numeroParcela:1,valorParcelaCentavos:2800,valorPagoCentavos:2800,vencimento:"2027-01-04"},{id:"parc-11",status:"PENDENTE",numeroParcela:12,valorParcelaCentavos:2800,valorPagoCentavos:0,vencimento:"2027-01-05"}];
 const html=helpers.htmlRegistrosVenda({totalPagoCentavos:28000},parcels,payments);
 assert.match(html,/25\/12\/2026 · 10 baixa\(s\)[\s\S]*R\$ 280.00/);
 assert.match(html,/Parcelas pendentes \(1\)/);
 assert.match(html,/Cronograma contratual completo \(2 parcelas\)/);
 assert.match(html,/Estornos e registros não confirmados \(2\)/);
 assert.match(html,/payment-9/);
 assert.match(script,/if\(acoes\)\{montarEstornoGerencialVenda/);
 assert.match(script,/data-venda-id=/);
});

test("histórico do cliente consulta somente empréstimos vinculados no tenant e na carteira própria",async()=>{
 const inicio=html.indexOf("  // Histórico financeiro do cliente: consulta apenas"),fim=html.indexOf("  // Patch trocarTela:",inicio);
 const cliente={id:"cliente-a",clientePlataformaId:"empresa-a",vendedorAuthUid:"uid-a",nome:"Cliente A"};
 const rows=[
  {id:"venda-a",clientePlataformaId:"empresa-a",clienteId:"cliente-a",vendedorAuthUid:"uid-a"},
  {id:"venda-b",clientePlataformaId:"empresa-a",clienteOperacionalId:"cliente-a",vendedorAuthUid:"uid-b"},
  {id:"venda-fora",clientePlataformaId:"empresa-b",clienteId:"cliente-a",vendedorAuthUid:"uid-a"},
  {id:"venda-sem-vinculo",clientePlataformaId:"empresa-a",clienteId:"cliente-b",vendedorAuthUid:"uid-a"}
 ];
 let perfil="master_local";const reads=[];
 const query=async(collection,options)=>{reads.push({collection,options});return rows;};
 const window={firebase:{auth:()=>({currentUser:{uid:"uid-a"}})},State:{getUsuario:()=>({}),getClientes:()=>[cliente]},IntegroAcesso:{acessoUsuario:()=>({perfil,tenantId:"empresa-a",authUid:"uid-a"})},obterClienteAcaoConsultaMaster:id=>id===cliente.id?cliente:null,IntegroModuloUtils:{tenant:()=>"empresa-a",queryTenant:query,queryScope:query}};
 const ctx={window,pertence:(v,t)=>v.clientePlataformaId===t,vendaView:v=>({...v,_id:v.id,_data:"2026-12-30",_hora:"15:42",_tipo:"NOVA",_status:"ATIVA",_clienteNome:"Cliente A",_vendedorNome:"Vendedor A",_valorEmprestado:100,_valorTotal:120,_saldo:80}),corVenda:()=>"green",dinheiro:v=>"R$ "+v,dataBR:v=>v._data,esc:v=>String(v??"")};
 vm.runInNewContext(html.slice(inicio,fim),ctx);
 const host={isConnected:true,innerHTML:"",setAttribute(){},removeAttribute(){}};
 await window.renderizarHistoricoEmprestimosCliente(host,"cliente-a");
 assert.match(host.innerHTML,/data-loan-id="venda-a"/);assert.match(host.innerHTML,/data-loan-id="venda-b"/);
 assert.doesNotMatch(host.innerHTML,/venda-fora|venda-sem-vinculo|CLIENTE_EDITADO/);
 assert.ok(reads.every(r=>r.collection==="vendas"&&r.options.tenantId==="empresa-a"&&r.options.source==="server"&&r.options.where.length===1&&r.options.where[0][2]==="cliente-a"));
 perfil="vendedor";await window.renderizarHistoricoEmprestimosCliente(host,"cliente-a");
 assert.match(host.innerHTML,/venda-a/);assert.doesNotMatch(host.innerHTML,/venda-b|venda-fora|venda-sem-vinculo/);
});
