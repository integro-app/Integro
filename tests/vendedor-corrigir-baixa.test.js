"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {distribuirPagamentoParcelas,criarCorrecoesBaixaVendedor}=require("../functions/seller-collection-corrections");

test("botão de correção de baixa tem callable existente e protegida por sessão",()=>{
 const index=fs.readFileSync(path.join(__dirname,"../functions/index.js"),"utf8");
 const a=fs.readFileSync(path.join(__dirname,"../js/services/vendedor-cobranca-correcoes.js"),"utf8");
 const b=fs.readFileSync(path.join(__dirname,"../js/services/vendedor-pagamento-flexivel.js"),"utf8");
 assert.match(index,/exports\.corrigirBaixaCobrancaOperacional\s*=\s*functions/);
 assert.match(index,/onCall\(protegerSessao\(\(dados, contexto\) => dados\?\.__integroRota === "RECEBIMENTO_MASTER_LOCAL_V27"\s*\? receberMasterLocal\(dados, contexto\)\s*:\s*correcoesBaixaVendedor\.corrigir\(dados, contexto\)\)\)/);
 assert.match(a,/corrigirBaixaCobrancaOperacional/);
 assert.match(b,/corrigirBaixaCobrancaOperacional/);
 assert.equal(typeof criarCorrecoesBaixaVendedor,"function");
});

test("pagamento em várias parcelas conserva centavos e ordem",()=>{
 const resultado=distribuirPagamentoParcelas({
  parcelas:[{id:"p2",numeroParcela:2,valorCentavos:3500,valorPagoCentavos:0},
    {id:"p1",numeroParcela:1,valorCentavos:3500,valorPagoCentavos:0},
    {id:"p3",numeroParcela:3,valorCentavos:3500,valorPagoCentavos:0}],
  pagamentosAtuais:{},valorAlvoCentavos:8000,hoje:"2026-11-03"
 });
 assert.deepEqual(resultado.alocacoes.map(x=>x.parcelaId),["p1","p2","p3"]);
 assert.deepEqual(resultado.alocacoes.map(x=>x.valorCentavos),[3500,3500,1000]);
 assert.equal(resultado.deltaCentavos,8000);
 assert.equal(resultado.parcelasPagas,2);
});

test("editar valor total só altera diferença e não duplica valor recebido",()=>{
 const parcelas=[{id:"p1",numeroParcela:1,valorCentavos:3500,valorPagoCentavos:3500},
 {id:"p2",numeroParcela:2,valorCentavos:3500,valorPagoCentavos:2000},
 {id:"p3",numeroParcela:3,valorCentavos:3500,valorPagoCentavos:0}];
 const a=distribuirPagamentoParcelas({parcelas,pagamentosAtuais:{p1:3500,p2:2000},valorAlvoCentavos:5000});
 assert.equal(a.totalAnteriorCentavos,5500);
 assert.equal(a.deltaCentavos,-500);
 assert.deepEqual(a.alocacoes.map(x=>x.valorCentavos),[3500,1500,0]);
 assert.throws(()=>distribuirPagamentoParcelas({parcelas,pagamentosAtuais:{p1:3500,p2:2000},valorAlvoCentavos:10501}),/saldo devedor/);
});


test("pagamento flexível não mistura caixas, datas e empresas ao atualizar caches",()=>{
 const vm=require("node:vm");
 const window={
   caixaAtual:{id:"caixa-a",clientePlataformaId:"empresa-a",dataOperacional:"2026-11-05",status:"ABERTO"},
   pagamentosHojeCache:[],historicoCobrancasCache:[],parcelasCache:[],vendasCache:[],clientesCache:[],
   renderCobrancas(){},atualizarEstadoBotaoFechamento(){}
 };
 const state={
   tenantId:"empresa-a",
   getTenantId:()=>state.tenantId,
   getPagamentos:()=>window.pagamentosHojeCache,
   setPagamentos:a=>{window.pagamentosHojeCache=a;},
   getHistoricoCobrancas:()=>window.historicoCobrancasCache,
   setHistoricoCobrancas:a=>{window.historicoCobrancasCache=a;},
   getParcelas:()=>window.parcelasCache,
   setParcelas:a=>{window.parcelasCache=a;},
   getVendas:()=>window.vendasCache,
   setVendas:a=>{window.vendasCache=a;},
   getClientes:()=>window.clientesCache,
   setClientes:a=>{window.clientesCache=a;},
   getCaixas:()=>window.caixasCache||[],
   setCaixas:a=>{window.caixasCache=a;}
 };
 window.State=state;
 const pagamento=(id,overrides={})=>({
   id,vendaId:"venda-1",valorCentavos:1000,status:"CONFIRMADO",
   clientePlataformaId:"empresa-a",...overrides
 });
 window.pagamentosHojeCache=[
   pagamento("p-caixa-atual",{caixaId:"caixa-a",dataOperacional:"2026-11-05"}),
   pagamento("p-outro-caixa",{caixaId:"caixa-b",dataOperacional:"2026-11-05"}),
   pagamento("p-outro-dia-legado",{dataOperacional:"2026-11-04"}),
   pagamento("p-mesmo-dia-legado",{dataOperacional:"2026-11-05"}),
   pagamento("p-ambos-ausentes"),
   pagamento("p-outra-empresa",{caixaId:"caixa-a",clientePlataformaId:"empresa-b",dataOperacional:"2026-11-05"}),
   pagamento("p-novo",{caixaId:"caixa-a",clientePlataformaId:"empresa-b",dataOperacional:"2026-11-05"})
 ];
 window.historicoCobrancasCache=[
   {id:"hist-atual",vendaId:"venda-1",tipo:"NAO_PAGAMENTO",caixaId:"caixa-a",dataOperacional:"2026-11-05",clientePlataformaId:"empresa-a"},
   {id:"hist-antigo",vendaId:"venda-1",tipo:"NAO_PAGAMENTO",dataOperacional:"2026-11-04",clientePlataformaId:"empresa-a"},
   {id:"hist-externo",vendaId:"venda-1",tipo:"NAO_PAGAMENTO",caixaId:"caixa-a",dataOperacional:"2026-11-05",clientePlataformaId:"empresa-b"}
 ];
 window.parcelasCache=[
   {id:"parcela-1",clientePlataformaId:"empresa-a",status:"PENDENTE"},
   {id:"parcela-1",clientePlataformaId:"empresa-b",status:"PENDENTE"}
 ];
 window.vendasCache=[
   {id:"venda-1",clientePlataformaId:"empresa-a",saldoDevedor:50},
   {id:"venda-1",clientePlataformaId:"empresa-b",saldoDevedor:999}
 ];
 window.clientesCache=[
   {id:"cliente-1",clientePlataformaId:"empresa-a",saldoDevedor:50},
   {id:"cliente-1",clientePlataformaId:"empresa-b",saldoDevedor:999}
 ];
 window.caixasCache=[
   {id:"caixa-a",clientePlataformaId:"empresa-a",saldoAtual:50},
   {id:"caixa-a",clientePlataformaId:"empresa-b",saldoAtual:999}
 ];
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../js/services/vendedor-pagamento-flexivel.js"),"utf8"),{window,module,console,Date});
 const api=module.exports;
 assert.equal(api.totalPagoNoCaixa("venda-1",window.caixaAtual),2000,
   "somente pagamentos associados ao caixa ou ao dia operacional são contabilizados");
 api.aplicarResultado(
   {vendaId:"venda-1",clienteId:"cliente-1"},
   window.caixaAtual,
   {
     acao:"PAGAMENTO",clienteId:"cliente-1",saldoVendaCentavos:1000,totalPagoVendaCentavos:9000,
     saldoClienteCentavos:1000,saldoCaixaCentavos:12000,
     alocacoes:[{parcelaId:"parcela-1",pagamentoId:"p-novo",valorCentavos:3000,
       novoValorPagoParcelaCentavos:3000,saldoParcelaCentavos:0,statusParcela:"PAGA"}]
   }
 );
 const pagamentoPorId=id=>window.pagamentosHojeCache.find(p=>p.id===id);
 assert.equal(pagamentoPorId("p-caixa-atual").status,"CANCELADO");
 assert.equal(pagamentoPorId("p-mesmo-dia-legado").status,"CANCELADO");
 for(const id of ["p-outro-caixa","p-outro-dia-legado","p-ambos-ausentes","p-outra-empresa","p-novo"]){
   assert.equal(pagamentoPorId(id).status,"CONFIRMADO",id+" deve ficar intacto");
 }
 const pagamentosMesmoId=window.pagamentosHojeCache.filter(p=>p.id==="p-novo");
 assert.equal(pagamentosMesmoId.length,2,"IDs iguais de outras empresas não são sobrescritos");
 assert.equal(pagamentosMesmoId.find(p=>p.clientePlataformaId==="empresa-a").valorCentavos,3000);
 assert.equal(pagamentosMesmoId.find(p=>p.clientePlataformaId==="empresa-b").valorCentavos,1000);
 const historico=id=>window.historicoCobrancasCache.find(p=>p.id===id);
 assert.equal(historico("hist-atual").status,"CANCELADO");
 assert.notEqual(historico("hist-antigo").status,"CANCELADO");
 assert.notEqual(historico("hist-externo").status,"CANCELADO");
 assert.equal(window.parcelasCache.find(x=>x.clientePlataformaId==="empresa-a").status,"PAGA");
 assert.equal(window.parcelasCache.find(x=>x.clientePlataformaId==="empresa-b").status,"PENDENTE");
 assert.equal(window.vendasCache.find(x=>x.clientePlataformaId==="empresa-b").saldoDevedor,999);
 assert.equal(window.clientesCache.find(x=>x.clientePlataformaId==="empresa-b").saldoDevedor,999);
 assert.equal(window.caixasCache.find(x=>x.clientePlataformaId==="empresa-b").saldoAtual,999);
});

test("baixas fecham os dois modais imediatamente e aguardam a confirmação antes de atualizar saldos",async()=>{
 const vm=require("node:vm");
 const root=path.resolve(__dirname,"..");
 const caixa={id:"cx",status:"ABERTO",dataOperacional:"2026-11-24",clientePlataformaId:"empresa",saldoAtualCentavos:10000};
 const clientes=[{id:"cliente-a",saldoDevedor:50},{id:"cliente-b",saldoDevedor:50}];
 const vendas=[{id:"a",saldoDevedor:50},{id:"b",saldoDevedor:50}];
 const parcelas=[{id:"pa",vendaId:"a",numeroParcela:1,valorCentavos:2600,status:"PENDENTE"},
   {id:"pb",vendaId:"b",numeroParcela:1,valorCentavos:2600,status:"PENDENTE"}];
 let pagamentos=[],historico=[],modalPagamento=true,modalNaoPagamento=true,caixas=[caixa];
 const state={getTenantId:()=>"empresa",getUsuario:()=>({authUid:"vendedor"}),getClientes:()=>clientes,getVendas:()=>vendas,
   getCaixas:()=>caixas,setCaixas:rows=>{caixas=rows;},getParcelas:()=>parcelas,
   getPagamentos:()=>pagamentos,setPagamentos:rows=>{pagamentos=rows;},
   getHistoricoCobrancas:()=>historico,setHistoricoCobrancas:rows=>{historico=rows;}};
 const campos={vendedorPagamentoValor:{value:"26,00"},vendedorPagamentoConfirmar:{textContent:"Confirmar"},
   integroCorrecaoMotivo:{value:"Cliente ausente"},integroCorrecaoObservacao:{value:"Visita"},
   integroCorrecaoConfirmar:{textContent:"Confirmar"},integroCorrecaoBaixaDialog:{remove:()=>{modalNaoPagamento=false;}}};
 const doc={getElementById:id=>campos[id]||null,dispatchEvent(){},querySelectorAll:()=>[],addEventListener(){}};
 const avisos=[],chamadas=[],timeouts=[];
 let renderizacoes=0;
 const window={State:state,caixaAtual:caixa,fecharModalVendedorOperacao:()=>{modalPagamento=false;},
   IntegroVendedorOperacao:{montarCarteira:()=>vendas.map((v,i)=>({vendaId:v.id,clienteId:clientes[i].id,parcelas:[parcelas[i]],venda:v,saldoDevedor:50}))},
   UIHelpers:{alerta:msg=>avisos.push(msg)},setTimeout:fn=>timeouts.push(fn),renderCobrancas:()=>{renderizacoes++;},
   firebase:{app:()=>({functions:()=>({httpsCallable:nome=>payload=>new Promise(resolve=>chamadas.push({nome,payload,resolve}))})})}};
 const unificado=fs.readFileSync(path.join(root,"js/vendedor-unificado.js"),"utf8");
 const context=vm.createContext({window,document:doc,CustomEvent:class {},setTimeout:()=>0,console:{error(){}}});
 vm.runInContext(unificado.slice(0,unificado.indexOf("  const idsUsuario ="))+
   "window.IntegroVendedorAsync = {executarBaixa,statusDaCobranca:statusOperacaoCobranca};})();",context);
 const montarCarteira=window.IntegroVendedorOperacao.montarCarteira;
 vm.runInContext(fs.readFileSync(path.join(root,"js/vendedor-operacao.js"),"utf8"),context);
 window.IntegroVendedorOperacao.montarCarteira=montarCarteira;
 const atualizacoesDeCard=[];
 window.IntegroVendedorOperacao.atualizarCardBaixa=vendaId=>{
   atualizacoesDeCard.push(vendaId);
   return true;
 };
 for(const arquivo of ["vendedor-pagamento-flexivel","vendedor-cobranca-correcoes"]){
   vm.runInContext(fs.readFileSync(path.join(root,"js/services",arquivo+".js"),"utf8"),context);
 }
 window.document=doc;
 const operacao=vendaId=>window.IntegroVendedorAsync.statusDaCobranca({vendaId});
 const status=vendaId=>operacao(vendaId)?.status;
 const visual=(vendaId,anterior)=>window.IntegroVendedorOperacao.baixaVisual(anterior,operacao(vendaId));
 const pagamento=window.IntegroVendedorPagamentoFlexivel.confirmarPagamento("a");
 assert.equal(modalPagamento,false);
 assert.equal(status("a"),"QUEUED");
 assert.equal(visual("a",{naoPagoHoje:true}).pagoHoje,true);
 assert.equal(visual("a",{naoPagoHoje:true}).naoPagoHoje,false);
 assert.equal(pagamentos.length,0);
 assert.deepEqual(atualizacoesDeCard,["a"]);
 assert.equal(renderizacoes,0);
 await Promise.resolve();
 assert.equal(status("a"),"PROCESSING");
 assert.equal(renderizacoes,0,"a lista inteira não é redesenhada antes do envio");
 assert.equal(chamadas.length,1);
 assert.equal(chamadas[0].nome,"registrarPagamentoOperacional");
 await window.IntegroVendedorCobrancaCorrecoes.salvarNaoPagamento("a");
 assert.equal(chamadas.length,1,"outra ação no mesmo cliente não duplica a baixa");
 const naoPagamento=window.IntegroVendedorCobrancaCorrecoes.salvarNaoPagamento("b");
 assert.equal(modalNaoPagamento,false);
 assert.equal(status("b"),"QUEUED");
 assert.equal(visual("b",{pagoHoje:true}).pagoHoje,false);
 assert.equal(visual("b",{pagoHoje:true}).naoPagoHoje,true);
 assert.deepEqual(atualizacoesDeCard,["a","b"]);
 assert.equal(chamadas.length,1,"a nova visita aguarda apenas o próximo microtask");
 await Promise.resolve();
 assert.equal(chamadas.length,2,"não pagamento sem movimento financeiro não aguarda recebimento do outro cliente");
 assert.equal(status("b"),"PROCESSING");
 assert.equal(chamadas[1].nome,"registrarNaoPagamentoOperacional");
 assert.equal(caixas[0].saldoAtualCentavos,10000,"nada muda antes da confirmação financeira");
 const renderAntesPagamento=renderizacoes;
 chamadas[0].resolve({data:{ok:true,pagamentoId:"paix",valorPagoParcelaCentavos:2600,statusParcela:"PAGA",
   saldoVendaCentavos:2400,saldoClienteCentavos:2400,saldoCaixaCentavos:12600,deltaCentavos:2600}});
 await pagamento;
 assert.equal(status("a"),"CONFIRMED");
 assert.equal(pagamentos[0].status,"CONFIRMADO");
 assert.equal(caixas[0].saldoAtualCentavos,12600);
 assert.equal(renderizacoes,renderAntesPagamento+1,"uma pintura após confirmação, sem dupla renderização");
 assert.equal(chamadas[1].nome,"registrarNaoPagamentoOperacional");
 chamadas[1].resolve({data:{ok:false}});
 const renderizacoesAntesDaFalha=renderizacoes;
 await naoPagamento;
 assert.equal(status("b"),"FAILED");
 assert.equal(visual("b",{pagoHoje:true}).pagoHoje,true);
 assert.equal(visual("b",{pagoHoje:true}).naoPagoHoje,false);
 assert.equal(historico.length,0);
 assert.equal(renderizacoes,renderizacoesAntesDaFalha);
 assert.deepEqual(atualizacoesDeCard,["a","b","b"]);
 assert.equal(avisos.at(-1),"Servidor não confirmou o não pagamento.");
 const retentativa=window.IntegroVendedorCobrancaCorrecoes.salvarNaoPagamento("b");
 await Promise.resolve();
 timeouts[1]();
 assert.equal(status("b"),"PROCESSING","a limpeza da tentativa anterior preserva a atual");
 chamadas[2].resolve({data:{ok:true,historicoId:"visita-b"}});
 await retentativa;
 assert.equal(status("b"),"CONFIRMED");
 assert.equal(historico[0].id,"visita-b");
 assert.equal(caixas[0].saldoAtualCentavos,12600,"visita sem pagamento não altera o caixa");
 let terminaFinanceira;
 const fila = window.IntegroVendedorAsync;
 const enviadas=[];
 const primeira = fila.executarBaixa({ vendaId:"x",caixa:window.caixaAtual,tipo:"PAGAMENTO",
   executar:()=>new Promise(resolve=>{enviadas.push("pagamento");terminaFinanceira=resolve;}), aplicar:()=>{} });
 await Promise.resolve();
 const visita = fila.executarBaixa({ vendaId:"z",caixa:window.caixaAtual,tipo:"NAO_PAGAMENTO",somenteHistorico:true,
   executar:()=>{enviadas.push("visita");return {ok:true,historicoId:"z"};}, aplicar:()=>{} });
 await visita;
 assert.equal(status("z"),"CONFIRMED","visita confirma sem depender da resposta de pagamento");
 assert.equal(status("x"),"PROCESSING","pagamento segue pendente até confirmação");
 const correcao = fila.executarBaixa({ vendaId:"y",caixa:window.caixaAtual,tipo:"NAO_PAGAMENTO",
   executar:()=>{enviadas.push("correcao");return {ok:true};}, aplicar:()=>{} });
 await Promise.resolve();
 assert.deepEqual(enviadas,["pagamento","visita"],"correção de baixa continua serializada com movimentação financeira");
 terminaFinanceira({ok:true}); await primeira; await correcao;
 assert.deepEqual(enviadas,["pagamento","visita","correcao"]);
});


test("vendedor mantém rótulos fixos e aplica a mesma seleção ao card e aos botões", () => {
  const operacao = fs.readFileSync(path.join(__dirname, "../js/vendedor-operacao.js"), "utf8");
  const correcoes = fs.readFileSync(path.join(__dirname, "../js/services/vendedor-cobranca-correcoes.js"), "utf8");
  const estilo = fs.readFileSync(path.join(__dirname, "../css/vendedor-operacao.css"), "utf8");
  assert.match(operacao, /btn-pago-clean[^\n]+is-active/);
  assert.match(operacao, /btn-nao-pago-clean[^\n]+is-active/);
  assert.match(correcoes, /const textoRotulo = "Pago";/);
  assert.match(correcoes, /const textoRotulo = "Não pago";/);
  assert.doesNotMatch(correcoes, /const textoRotulo = item\.naoPagoHoje \?/);
  assert.match(operacao, /const status = statusVisual\(\{ \.\.\.item, pagoHoje, naoPagoHoje \}\)/);
  assert.match(correcoes, /baixaVisual\?\.\(item, sync\)/);
  assert.match(correcoes, /pago\.classList\.toggle\("is-active", !!pagoHoje\)/);
  assert.match(correcoes, /naoPago\.classList\.toggle\("is-active", !!naoPagoHoje\)/);
  assert.match(correcoes, /setAttribute\("aria-pressed", pagoHoje \? "true" : "false"\)/);
  assert.match(estilo, /btn-pago-clean\.is-active/);
  assert.match(estilo, /btn-nao-pago-clean\.is-active/);
});

test("resumo sai dos cards e cada filtro recebe seu contador", () => {
  const operacao = fs.readFileSync(path.join(__dirname, "../js/vendedor-operacao.js"), "utf8");
  const unificado = fs.readFileSync(path.join(__dirname, "../js/vendedor-unificado.js"), "utf8");
  assert.doesNotMatch(unificado, /id="contadorCobrancas"/);
  assert.doesNotMatch(operacao, /cliente\(s\) na rota do caixa atual/);
  const pagina = fs.readFileSync(path.join(__dirname, "../master-local.html"), "utf8");
  const visual = fs.readFileSync(path.join(__dirname, "../css/integro-visual.css"), "utf8");
  assert.match(visual, /#cobrancas\.screen #contadorCobrancas,[\s\S]*?display: none !important/);
  assert.match(pagina, /js\/vendedor-operacao\.js\?v=20261107-vendedor-icone-send2/);
  assert.match(pagina, /js\/vendedor-unificado\.js\?v=20261120-m06-global-header-fix5/);
  assert.match(pagina, /css\/integro-visual\.css\?v=20261112-m22-correcoes-v1/);

  assert.match(operacao, /function atualizarContagensFiltrosCobranca\(carteira\)/);
  assert.match(operacao, /atualizarContagensFiltrosCobranca\(carteira\)/);
  for (const chave of ["pendentes", "pagos", "naoPagos", "atrasados", "emDia", "adiantados"]) {
    assert.ok(unificado.includes('data-cobranca-contagem="' + chave + '"'), "contador de " + chave);
  }
  const bootstrap = fs.readFileSync(path.join(__dirname, "../js/v27-bootstrap.js"), "utf8");
  assert.match(bootstrap, /seller-collection-corrections", "20261126-baixas-mobile&sync=20261225&gaveta=20261228&baixa-agil=20261230-1"/);
  assert.match(bootstrap, /seller-flexible-payment", "20261224-aprovacoes-20261126-baixas-mobile&sync=20261225&gaveta=20261228"/);
});


test("card mobile compacto usa situação financeira e três métricas horizontais", () => {
  const operacao = fs.readFileSync(path.join(__dirname, "../js/vendedor-operacao.js"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "../css/vendedor-operacao.css"), "utf8");
  const pagina = fs.readFileSync(path.join(__dirname, "../master-local.html"), "utf8");
  const card = operacao.split("  function card(item, formatarMoeda = moeda) {")[1]?.split("  function dadosAtuais() {")[0] || "";
  assert.ok(card, "template do card de cobrança precisa existir");
  assert.match(card, /cobranca-chip-status cobranca-situacao-financeira/);
  assert.match(card, /\$\{escapar\(situacaoVisual\(item\)\)\}/);
  assert.doesNotMatch(card, /\$\{escapar\(status\.titulo\)\}/, "o selo pago/não pago não ocupa mais a linha do nome");
  assert.match(card, /\$\{syncBadge\}/, "sincronização da baixa permanece visível");
  const mini = card.match(/class="cobranca-mini-clean"/g) || [];
  assert.equal(mini.length, 3, "saldo, parcela esperada e pago no dia são os únicos mini cards");
  const saldo = card.indexOf("<span>Saldo devedor</span>");
  const parcela = card.indexOf("<span>Parcela esperada</span>");
  const pago = card.indexOf("<span>Pago no dia</span>");
  assert.ok(saldo >= 0 && saldo < parcela && parcela < pago, "ordem das três métricas");
  assert.match(css, /card vertical compacto/);
  assert.match(css, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important/);
  assert.doesNotMatch(css, /\.cobranca-status-row > \.cobranca-chip-status:nth-child\(2\)/);
  assert.match(pagina, /css\/vendedor-operacao\.css\?v=20261112-vendas-busca-instantanea-v1/);
  assert.match(pagina, /js\/vendedor-operacao\.js\?v=20261107-vendedor-icone-send2/);
});


test("botão selecionado não mostra check extra e mensagem usa avião de envio", () => {
  const css = fs.readFileSync(path.join(__dirname, "../css/vendedor-operacao.css"), "utf8");
  const operacao = fs.readFileSync(path.join(__dirname, "../js/vendedor-operacao.js"), "utf8");
  const card = operacao.split("  function card(item, formatarMoeda = moeda) {")[1]?.split("  function dadosAtuais() {")[0] || "";
  assert.match(css, /\.btn\.is-active\s*\{/);
  assert.doesNotMatch(css, /\.btn\.is-active::after\s*\{/);
  assert.match(card, /class="cobranca-whatsapp-btn"/);
  assert.match(card, /class="material-symbols-rounded" aria-hidden="true">send<\/span>/);
  assert.match(card, /title="Enviar mensagem pelo WhatsApp"/);
  assert.match(card, /abrirWhatsAppClienteCobranca/);
});


test("cores distinguem Pago e Não pagamento ativos e inativos sem alterar baixa", () => {
  const css = fs.readFileSync(path.join(__dirname, "../css/vendedor-operacao.css"), "utf8");
  const operacao = fs.readFileSync(path.join(__dirname, "../js/vendedor-operacao.js"), "utf8");
  for (const nome of ["btn-pago-clean", "btn-nao-pago-clean"]) {
    assert.match(css, new RegExp(nome + ":not\\(\\.is-active\\)\\s*\\{[\\s\\S]*?background:[^;]+ !important;[\\s\\S]*?color:[^;]+ !important;"));
    assert.match(css, new RegExp(nome + "\\.is-active\\s*\\{[\\s\\S]*?background:[^;]+ !important;[\\s\\S]*?color: #fff !important;"));
  }
  assert.ok(operacao.includes('aria-pressed="${pagoHoje ? "true" : "false"}"'));
  assert.ok(operacao.includes('aria-pressed="${naoPagoHoje ? "true" : "false"}"'));
  assert.doesNotMatch(css, /\.btn\.is-active::after\s*\{/);
});

test("seleção da gaveta soma parcelas reais em centavos, incluindo parciais e última desigual",()=>{
 const {opcoesSelecaoPagamento}=require("../js/services/vendedor-pagamento-flexivel");
 const parcelas=[
   {id:"p3",numeroParcela:3,valorCentavos:3000,valorPagoCentavos:0},
   {id:"p1",numeroParcela:1,valorCentavos:3000,valorPagoCentavos:1000},
   {id:"p2",numeroParcela:2,valorCentavos:3001,valorPagoCentavos:0}
 ];
 const item={saldoDevedor:80.01,venda:{saldoDevedorCentavos:8001},parcelas,totalParcelas:3};
 assert.deepEqual(opcoesSelecaoPagamento(item,0),{saldo:8001,limite:8001,acumulados:[2000,5001,8001]});
 const servidor=distribuirPagamentoParcelas({parcelas,valorAlvoCentavos:5001,hoje:"2026-12-27"});
 assert.deepEqual(servidor.alocacoes.map(a=>[a.parcelaId,a.valorCentavos]),[["p1",2000],["p2",3001],["p3",0]]);
 assert.deepEqual(opcoesSelecaoPagamento({...item,parcelas:[{...parcelas[0],valorPagoCentavos:undefined},...parcelas.slice(1)]},0).acumulados,[]);
 assert.deepEqual(opcoesSelecaoPagamento({...item,parcelas:parcelas.slice(1)},0).acumulados,[]);
 assert.deepEqual(opcoesSelecaoPagamento({...item,venda:{saldoDevedorCentavos:8999}},0),{saldo:null,limite:null,acumulados:[]});
 assert.deepEqual(opcoesSelecaoPagamento({...item,saldoDevedor:30,venda:{saldoDevedorCentavos:3000},parcelas:[{id:"p3",numeroParcela:3,valorCentavos:3000,valorPagoCentavos:0}],totalParcelas:1},0).acumulados,[3000]);
 // Correção substitui a baixa anterior, não deve somar novamente.
 assert.deepEqual(opcoesSelecaoPagamento(item,1000),{saldo:8001,limite:9001,acumulados:[]});
});

test("opções de pagamento não registram valor; alternar quitação restaura seleção e editar ativa valor livre",()=>{
 const vm=require("node:vm");
 const source=fs.readFileSync(path.join(__dirname,"../js/services/vendedor-pagamento-flexivel.js"),"utf8");
 const module={exports:{}};const window={};
 vm.runInNewContext(source,{window,module,console});
 const controle=(value="")=>({value,checked:false,disabled:false,hidden:true,handlers:{},addEventListener(tipo,fn){this.handlers[tipo]=fn;}});
 const campo=controle("30,00"),q=controle(),quitar=controle(),container=controle(),qc=controle(),tc=controle(),ajuda=controle();
 window.document={getElementById:id=>({vendedorPagamentoQuantidade:q,vendedorPagamentoQuitacao:quitar,vendedorPagamentoOpcoes:container,
   vendedorPagamentoQuantidadeCampo:qc,vendedorPagamentoQuitacaoCampo:tc,integroPagamentoFlexivelAjuda:ajuda})[id]};
 const item={valorParcela:30,saldoDevedor:60.01,totalParcelas:2,venda:{saldoDevedorCentavos:6001},parcelas:[
   {id:"a",numeroParcela:1,valorCentavos:3000,valorPagoCentavos:0},{id:"b",numeroParcela:2,valorCentavos:3001,valorPagoCentavos:0}]};
 module.exports.configurarOpcoesPagamento(campo,item,0);
 assert.equal(campo.value,"30,00");assert.equal(q.value,"1");
 assert.equal(qc.hidden,false);assert.equal(tc.hidden,false);
 q.value="2";q.handlers.change();assert.equal(campo.value,"60,01");
 q.value="1";q.handlers.change();quitar.checked=true;quitar.handlers.change();assert.equal(campo.value,"60,01");assert.equal(q.disabled,true);
 quitar.checked=false;quitar.handlers.change();assert.equal(campo.value,"30,00");assert.equal(q.value,"1");
 quitar.checked=true;quitar.handlers.change();campo.value="18,75";campo.handlers.input();assert.equal(quitar.checked,false);assert.equal(q.value,"");assert.equal(campo.value,"18,75");
 module.exports.configurarOpcoesPagamento(campo,{...item,parcelas:[]},0);assert.equal(qc.hidden,true);assert.equal(tc.hidden,false);
});

test("gavetas de cobrança usam cabeçalho comum, fechamento acessível e teclado responsivo",()=>{
 const css=fs.readFileSync(path.join(__dirname,"../css/vendedor-operacao.css"),"utf8");
 const cor=fs.readFileSync(path.join(__dirname,"../js/services/vendedor-cobranca-correcoes.js"),"utf8");
 const viewport=fs.readFileSync(path.join(__dirname,"../js/integro-field-viewport.js"),"utf8");
 assert.match(css,/#vendedorOperacaoModal:has\(\.vendedor-pagamento-form\),#integroCorrecaoBaixaDialog/);
 assert.match(css,/background:#0f2846!important;border-bottom:3px solid #f89726!important/);
 assert.match(css,/--integro-keyboard-height,var\(--integro-visual-vh,100dvh\)/);
 assert.match(cor,/id="integroCorrecaoFechar" aria-label="Fechar"/);
 assert.match(cor,/id="integroCorrecaoMotivo"/);
 assert.match(cor,/id="integroCorrecaoObservacao"/);
 assert.match(cor,/Nenhum valor será recolhido/);
 assert.match(cor,/id="integroCorrecaoConfirmar"/);
 assert.match(cor,/querySelector\("#integroCorrecaoConfirmar"\).*salvarNaoPagamento\(vendaId\)/);
 assert.match(viewport,/baixaModal/);
});


test("Atualização visual delega fechamento oficial sem recalcular carteira legada",()=>{
 const vm=require("node:vm"),window={};let calls=0,official=0;
 window.caixaAtual={id:"caixa",status:"ABERTO",dataOperacional:"2026-12-30"};
 window.IntegroVendedorOperacao={montarCarteira(){calls++;return[];}};
 window.IntegroVendedorFechamentoCaixa={atualizarBotaoFechamento(){official++;}};
 const document={getElementById:id=>id==="btnFecharCaixaCobrancas"?{}:null};
 const context=vm.createContext({window,document,module:{exports:{}},console});
 vm.runInContext(fs.readFileSync(path.join(__dirname,"../js/services/vendedor-cobranca-correcoes.js"),"utf8"),context);
 window.document=document;window.IntegroVendedorCobrancaCorrecoes.atualizarFechamento();
 assert.equal(official,1);assert.equal(calls,0);
});
