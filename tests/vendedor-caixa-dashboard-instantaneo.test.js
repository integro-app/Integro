"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const ler = nome => fs.readFileSync(path.join(root,nome),"utf8");
const fechamento = ler("js/services/vendedor-fechamento-caixa.js");
const vendedor = ler("js/vendedor-unificado.js");

function bloco(src,ini,fim) {
  const start=src.indexOf(ini), end=src.indexOf(fim,start+ini.length);
  assert.ok(start>=0 && end>start, "trecho encontrado: "+ini);
  return src.slice(start,end);
}
function cenario() {
  let tenant="tenant-a", uid="auth-a", session="sessao-a", box={id:"box-a"};
  let consultas=0, saldo=10000;
  const eventos=[], timers=new Map();
  let timerId=0;
  const context={
    global: {
      document:{dispatchEvent: event=>eventos.push(event.type)},
      firebase:{auth:()=>({currentUser:{uid}})},
      IntegroV27Session:{sessionId:()=>session}
    },
    CustomEvent:class CustomEvent{constructor(type,payload){this.type=type;this.detail=payload?.detail;}},
    texto: v=>String(v??"").trim(),
    ehVendedor:()=>true,
    usuarioAtual:()=>({authUid:uid}),
    tenantUsuario:()=>tenant,
    caixaAbertoLocal:()=>box,
    normalizar: v=>String(v??"").toUpperCase(),
    prepararSnapshot:async b=>{
      consultas++;
      await Promise.resolve();
      return {caixa:{id:b.id},caixaFinalEsperadoCentavos:saldo,carteiraFinalCentavos:30000};
    },
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},
    clearTimeout:id=>timers.delete(id),
    Date,console
  };
  const source=bloco(fechamento,"  // M22: um único resumo de conferência oficial","  function resumoOficial(");
  const api=vm.runInNewContext(source+"\n;({ obterResumoCompartilhado, atualizarResumoCompartilhado, invalidarResumoCompartilhado, limparCaixaCompartilhado, caixaCompartilhado, publicarResumoCompartilhado })",context);
  return {
    api,eventos,timers,
    get consultas(){return consultas;},
    mudarTenant:v=>{tenant=v;}, mudarUid:v=>{uid=v;},
    mudarCaixa:v=>{box={id:v};}, mudarSessao:v=>{session=v;},
    mudarSaldo:v=>{saldo=v;},
    caixa:()=>box
  };
}

test("Dashboard e Fechar caixa compartilham uma única conferência real por tenant, uid e caixa",async()=>{
  const c=cenario();
  const [primeiro,segundo]=await Promise.all([
    c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true}),
    c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true})
  ]);
  assert.equal(c.consultas,1,"duas telas em paralelo não duplicam requisições");
  assert.equal(primeiro.caixaFinalEsperadoCentavos,10000);
  assert.equal(segundo.caixaFinalEsperadoCentavos,10000);
  assert.equal(c.api.obterResumoCompartilhado().snapshot,primeiro);
  assert.equal(c.api.obterResumoCompartilhado().desatualizado,false);
  assert.ok(c.eventos.includes("integro-vendedor-caixa-resumo-atualizado"));
  c.mudarTenant("tenant-b");
  assert.equal(c.api.obterResumoCompartilhado(),null,"nunca exibe saldo da empresa anterior");
  c.mudarTenant("tenant-a");
  c.mudarUid("auth-b");
  assert.equal(c.api.obterResumoCompartilhado(),null,"nunca exibe saldo de outro vendedor");
  c.mudarUid("auth-a");
  c.mudarCaixa("box-b");
  assert.equal(c.api.obterResumoCompartilhado(),null,"nunca exibe saldo de outro caixa");
});

test("evento de movimentação invalida apenas a versão antiga e mantém o último valor visível",async()=>{
  const c=cenario();
  await c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true});
  c.mudarSaldo(11300);
  c.api.invalidarResumoCompartilhado(c.caixa());
  assert.equal(c.api.obterResumoCompartilhado().snapshot.caixaFinalEsperadoCentavos,10000);
  assert.equal(c.api.obterResumoCompartilhado().desatualizado,true);
  assert.ok(c.timers.size>0);
  const novo=await c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true});
  assert.equal(novo.caixaFinalEsperadoCentavos,11300);
  assert.equal(c.api.obterResumoCompartilhado().desatualizado,false);
  assert.equal(c.api.obterResumoCompartilhado().snapshot.caixaFinalEsperadoCentavos,11300);
});

test("snapshot oficial de outro caixa nunca pode ser publicado",async()=>{
  const c=cenario();
  await c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true});
  const resposta=c.api.publicarResumoCompartilhado(c.caixa(),{
    caixa:{id:"box-estranho"},caixaFinalEsperadoCentavos:999999
  });
  assert.equal(resposta,false);
  assert.equal(c.api.obterResumoCompartilhado().snapshot.caixaFinalEsperadoCentavos,10000);
});

test("Dashboard espelha somente o caixa e o dia conferidos, mantendo pesquisa histórica",()=>{
  const ids=["kpiCaixaAtual","kpiCarteira","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas",
    "kpiRecebidoHoje","kpiGastosHoje","kpiDespesasValor","kpiRetiradasValor","kpiCaixaAtualSub",
    "dashboardDataInicio","dashboardDataFim","kpiCarteiraTrend",
    "recebidoProgressFill","recebidoProgressPct","recebidoProgressLabel","recebidoProgressSub"];
  const elements=Object.fromEntries(ids.map(id=>[id,{value:"",textContent:""}]));
  elements.recebidoProgressFill.style={};
  elements.dashboardDataInicio.value="2026-11-20";
  elements.dashboardDataFim.value="2026-11-20";
  const snapshot={
    caixa:{id:"box-a"},caixaFinalEsperadoCentavos:12500,carteiraFinalCentavos:300000,
    carteiraInicialCentavos:250000,totalPrevistoCentavos:10000,
    totalVendasCentavos:6000,totalVendasNovasCentavos:4000,totalVendasRenovadasCentavos:2000,
    totalPagamentosCentavos:7600,totalGastosCentavos:450,
    totalRetiradasCentavos:300,totalRecolhimentosCentavos:200
  };
  let compartilhado={snapshot,confirmadoEm:Date.now(),desatualizado:false};
  const ctx={
    window:{IntegroVendedorFechamentoCaixa:{obterResumoCompartilhado:()=>compartilhado}},
    document:{getElementById:id=>id==="dashboard"?{}:elements[id]||null},
    caixaAberto:()=>({id:"box-a"}),
    dataCaixa:()=>"2026-11-20",
    State:{getUsuario:()=>({})},
    usuarioAtual:{},
    perfil:()=>"vendedor",
    texto:v=>String(v??"").trim(),
    Date
  };
  const fn=vm.runInNewContext(bloco(vendedor,
    "  function sincronizarCardsDashboardComFechamento(resumoHistorico=null) {",
    "  function recalcularDashboardVendedor(")+"\nsincronizarCardsDashboardComFechamento",ctx);
  assert.equal(fn(),true);
  assert.match(elements.kpiCaixaAtual.textContent,/125,00/);
  assert.match(elements.kpiCarteira.textContent,/3.000,00/);
  assert.match(elements.kpiRecebidoHoje.textContent,/76,00/);
  assert.match(elements.kpiVendasHoje.textContent,/60,00/);
  assert.match(elements.kpiCarteiraTrend.textContent,/20.*% vs\. carteira inicial do caixa/);
  assert.equal(elements.recebidoProgressFill.style.width,"76.0%");
  assert.equal(elements.recebidoProgressPct.textContent,"76%");
  elements.dashboardDataInicio.value="2026-11-19";
  elements.kpiCaixaAtual.textContent="histórico anterior";
  assert.equal(fn(),false);
  assert.equal(elements.kpiCaixaAtual.textContent,"histórico anterior");
  elements.dashboardDataInicio.value="2026-11-20";
  compartilhado={...compartilhado,desatualizado:true};
  assert.equal(fn(),false,"não sobrepor movimentações em processamento com snapshot antigo");
  assert.equal(fn({snapshot:{...snapshot,caixa:{id:"outro"}}}),false,"não mostrar fechamento de outro caixa");
  assert.equal(fn({snapshot}),true,"fechamento histórico confirmado pode ser exibido sem reabrir");
});

test("confirmar fechamento continua consultando novamente o servidor e exigindo dupla validação",()=>{
  assert.match(fechamento,/const snapshotAtualizado = await prepararSnapshot\(caixa\)/);
  assert.match(fechamento,/const impedimentos = impedimentosFechamento\(snapshotAtualizado, operacoesAindaSincronizando\(\)\)/);
  assert.match(fechamento,/registrarFechamentoCaixaTransacional/);
  assert.match(fechamento,/atualizarResumoCompartilhado\(\{ caixa, forcar: true \}\)/);
  assert.match(fechamento,/const anterior = obterResumoCompartilhado\(caixa\)/);
  assert.match(fechamento,/caixaCompartilhado\.chave !== chave/);
});

test("Conferência do caixa conserva categorias e não transforma visitas em cifras financeiras",()=>{
  const source=ler("js/services/vendedor-fechamento-caixa.js");
  const demonstrativo=bloco(source,"  function htmlMovimentacoesCaixa(","  function htmlResumo(");
  for(const [label,tone] of [["Caixa inicial","caixa"],["Vendas novas","vendas"],["Renovações","vendas"],["Ingressos","ingressos"],["Gastos","gastos"],["Retiros","retiros"],["Recolhido","recebido"]]){
    assert.match(demonstrativo,new RegExp('"'+label+'".*?"'+tone+'"'));
  }
  assert.match(demonstrativo,/data-categoria="caixa".*?Caixa atual/);
  assert.match(demonstrativo,/data-categoria="carteira".*?Carteira final/);
  const visitas=bloco(source,'<div class="integro-fechamento-visitas"','<div class="integro-fechamento-aviso');
  assert.match(visitas,/<progress max="100" value="\$\{progressoPercentual\}"/);
  assert.doesNotMatch(visitas,/integro-fechamento-card|data-categoria=/);
});

test("Dashboard inicia indefinido, exibe conferência completa e preserva só o último valor do mesmo contexto", async()=>{
  const ids=["kpiCaixaAtual","kpiCarteira","kpiVendasHoje","kpiVendasNovas","kpiVendasRenovadas",
    "kpiRecebidoHoje","kpiGastosHoje","kpiDespesasValor","kpiRetiradasValor","kpiCaixaAtualSub",
    "dashboardDataInicio","dashboardDataFim","kpiCarteiraTrend","kpiVendasHojeSub","kpiGastosHojeSub",
    "dashboardEvolutionChart","recebidoProgressFill","recebidoProgressPct","recebidoProgressLabel","recebidoProgressSub"];
  const elementos=Object.fromEntries(ids.map(id=>[id,{value:"",textContent:"R$ 999,99",style:{}}]));
  const dashboard={dataset:{}};
  let uid="auth-a",tenant="tenant-a",session="sessao-a",day="2026-12-25";
  let caixa={id:"box-a",clientePlataformaId:tenant,vendedorAuthUid:uid,status:"ABERTO"};
  let resumo=null,consultas=0;
  const contexto={
    window:{firebase:{auth:()=>({currentUser:{uid}})},IntegroV27Session:{sessionId:()=>session},
      IntegroVendedorFechamentoCaixa:{obterResumoCompartilhado:()=>resumo,atualizarResumoCompartilhado:async()=>{consultas++;return null;}}},
    document:{getElementById:id=>id==="dashboard"?dashboard:elementos[id]||null},
    caixaAberto:()=>caixa,dataCaixa:()=>day,State:{getUsuario:()=>({authUid:uid}),getTenantId:()=>tenant},
    usuarioAtual:{},perfil:()=>"vendedor",texto:v=>String(v??"").trim(),Date,
    caixaPertenceSessaoVendedor:(row,user,tenantId)=>row?.clientePlataformaId===tenantId&&row?.vendedorAuthUid===user.authUid&&row.status==="ABERTO"
  };
  const api=vm.runInNewContext(bloco(vendedor,"  let dashboardCaixaConfirmadoChave =","  function recalcularDashboardVendedor(")+"\n;renderizarDashboardVendedorConfirmado",contexto);
  const render=()=>api({inicio:day,fim:day});
  render();
  assert.equal(elementos.kpiCaixaAtual.textContent,"—");
  assert.equal(elementos.kpiVendasHoje.textContent,"—");
  assert.equal(consultas,1);
  render();assert.equal(consultas,1,"consulta em voo é compartilhada");
  const snapshot={caixa,dataOperacional:day,caixaFinalEsperadoCentavos:12500,carteiraFinalCentavos:300000,
    carteiraInicialCentavos:250000,totalPrevistoCentavos:10000,totalVendasCentavos:6000,
    totalVendasNovasCentavos:4000,totalVendasRenovadasCentavos:2000,totalPagamentosCentavos:7600,
    totalGastosCentavos:450,totalRetiradasCentavos:300,totalRecolhimentosCentavos:200,quantidadeVendas:2};
  resumo={snapshot,confirmadoEm:Date.now(),desatualizado:false};
  render();
  assert.match(elementos.kpiCaixaAtual.textContent,/125,00/);
  assert.match(elementos.kpiGastosHoje.textContent,/9,50/);
  assert.equal(dashboard.dataset.caixaConferencia,"confirmado");
  resumo={...resumo,snapshot:{...snapshot,inconsistencias:["CAIXA_DIFERENTE_DO_LEDGER"]}};
  render(); assert.equal(elementos.kpiCaixaAtual.textContent,"—");
  assert.match(elementos.kpiCaixaAtualSub.textContent,/Saldo divergente/);
  resumo={...resumo,snapshot}; render();
  resumo={...resumo,desatualizado:true,snapshot:{...snapshot,caixaFinalEsperadoCentavos:0}};
  render();
  assert.match(elementos.kpiCaixaAtual.textContent,/125,00/);
  assert.match(elementos.kpiCaixaAtualSub.textContent,/última conferência/);
  session="sessao-b";
  render();
  assert.equal(elementos.kpiCaixaAtual.textContent,"—","nova sessão não reutiliza DOM financeiro");
  resumo={...resumo,desatualizado:false,snapshot:{...snapshot,caixa:{...caixa,vendedorAuthUid:"outro"}}};
  render();assert.equal(elementos.kpiCaixaAtual.textContent,"—");
  resumo={...resumo,snapshot:{...snapshot,dataOperacional:"2026-12-24"}};
  render();assert.equal(elementos.kpiCaixaAtual.textContent,"—");
  resumo={...resumo,snapshot:{...snapshot,totalGastosCentavos:undefined}};
  render();assert.equal(elementos.kpiCaixaAtual.textContent,"—");
  assert.equal(api({inicio:"2026-12-24",fim:"2026-12-24",manual:true}),false,"filtro histórico preservado");
  assert.equal(dashboard.dataset.caixaConferencia,"historico");
  await Promise.resolve();
});

test("controlador real do dashboard não executa cálculos de cache no dia operacional do vendedor",()=>{
  const html=ler("master-local.html");
  const source=bloco(html,"  function updateCards(){","  function ensureDrawer(){");
  let chamadas=0,eventos=0,calculosLocais=0;
  const ctx={periodoAtual:()=>({inicio:"2026-12-25",fim:"2026-12-25"}),DASHBOARD_PERIODO:{},
    atualizarRotulosPeriodo(){},isVendedor:()=>true,
    window:{renderizarDashboardVendedorConfirmado:()=>{chamadas++;return true}},
    document:{dispatchEvent:()=>{eventos++}},CustomEvent:class {},
    periodoAnterior:()=>{calculosLocais++;throw new Error("cache parcial não permitido")}
  };
  const api=vm.runInNewContext(source+"\n;updateCards",ctx);
  api();assert.equal(chamadas,1);assert.equal(eventos,1);assert.equal(calculosLocais,0);
  delete ctx.window.renderizarDashboardVendedorConfirmado;
  api();assert.equal(calculosLocais,0,"script de conferência ainda não carregado nunca escreve cache");
});

test("resposta da conferência iniciada em sessão anterior não publica no novo contexto",async()=>{
  const c=cenario();
  const anterior=c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true});
  c.mudarSessao("sessao-b");
  assert.equal(await anterior,null);
  assert.equal(c.api.obterResumoCompartilhado(),null);
  const novo=await c.api.atualizarResumoCompartilhado({caixa:c.caixa(),forcar:true});
  assert.equal(novo.caixaFinalEsperadoCentavos,10000);
  assert.equal(c.consultas,2);
});

function renderizarDemonstrativo(snapshot) {
  const source=ler("js/services/vendedor-fechamento-caixa.js");
  const fn=vm.runInNewContext(bloco(source,"  function htmlMovimentacoesCaixa(","  function htmlResumo(")+"\nhtmlMovimentacoesCaixa",{moedaCentavos:n=>String(n/100)});
  return fn(snapshot);
}

test("Extrato oficial tem operações na ordem e resultado exato, sem somar a carteira",()=>{
  const snapshot={
    caixaInicialCentavos:100000,totalIngressosCentavos:10000,totalPagamentosCentavos:43000,
    totalVendasNovasCentavos:32000,totalVendasRenovadasCentavos:16000,totalGastosCentavos:7000,
    totalRetiradasCentavos:10000,totalRecolhimentosCentavos:2000,carteiraFinalCentavos:845000,
    caixaFinalEsperadoCentavos:86000
  };
  const html=renderizarDemonstrativo(snapshot);
  assert.deepEqual([...html.matchAll(/data-operador="([^"]*)"><dt.*?<span>([^<]+)/g)].map(m=>m.slice(1,3)),
    [["","Caixa inicial"],["+","Ingressos"],["+","Recolhido"],["−","Vendas novas"],["−","Renovações"],["−","Gastos"],["−","Retiros"]]);
  assert.match(html,/Retiros<small>Inclui recolhimento do caixa: 20<\/small><\/span><\/dt><dd>120<\/dd>/);
  assert.match(html,/integro-fechamento-resultado.*?>=<\/span><span>Caixa atual<small>Saldo esperado<\/small><\/span><\/dt><dd>860<\/dd>/);
  assert.match(html,/<\/section>\s*<div class="integro-fechamento-carteira".*?Carteira final.*?<strong>8450<\/strong>/);
  assert.doesNotMatch(html,/demonstrativo-nota/);
});

test("Extrato incompleto usa traços, não zeros, e jamais inventa uma igualdade",()=>{
  const html=renderizarDemonstrativo({caixaInicialCentavos:0,caixaFinalEsperadoCentavos:33000});
  assert.match(html,/Caixa inicial<\/span><\/dt><dd>0<\/dd>/);
  assert.match(html,/Ingressos<\/span><\/dt><dd>—<\/dd>/);
  assert.match(html,/Retiros<\/span><\/dt><dd>—<\/dd>/);
  assert.match(html,/Caixa atual<small>Saldo esperado<\/small><\/span><\/dt><dd>330<\/dd>/);
  assert.doesNotMatch(html,/>=<\/span>/);
  assert.match(html,/Alguns valores ainda não foram confirmados/);
  assert.doesNotMatch(renderizarDemonstrativo(),/<dd>0<\/dd>/);
});

test("Saldo oficial com ajustes prevalece sem inventar diferença",()=>{
  const html=renderizarDemonstrativo({caixaInicialCentavos:10000,totalIngressosCentavos:0,totalPagamentosCentavos:0,
    totalVendasNovasCentavos:0,totalVendasRenovadasCentavos:0,totalGastosCentavos:0,totalRetiradasCentavos:0,
    totalRecolhimentosCentavos:0,caixaFinalEsperadoCentavos:10100,carteiraFinalCentavos:42000});
  assert.match(html,/Caixa atual<small>Saldo esperado<\/small><\/span><\/dt><dd>101<\/dd>/);
  assert.match(html,/saldo oficial considera também ajustes ou outros lançamentos/);
  assert.doesNotMatch(html,/>=<\/span>/);
});
