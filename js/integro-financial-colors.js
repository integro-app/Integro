/* DS-01 · cores semânticas de indicadores. Não calcula, lê ou grava dados
   financeiros; marca somente componentes visuais conhecidos, pelo identificador
   do indicador ou pelo seu rótulo exato. Não classifica tabelas, fichas de
   clientes, badges de status, texto livre ou saldos de dívida. */
(function (global) {
  "use strict";
  const normalize = value => String(value ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
  const terms = {
    carteira: ["carteira", "carteira atual", "carteira final", "carteira inicial", "carteira ativa", "carteira total", "total da carteira", "saldo em carteira", "carteira do periodo", "carteira consolidada"],
    caixa: ["caixa", "caixa atual", "caixa inicial", "caixa final", "caixa do dia", "saldo atual do caixa", "saldo do caixa", "saldo em caixa", "caixa do periodo", "caixa consolidado", "total em caixa", "saldo caixa"],
    vendas: ["vendas", "vendas hoje", "vendas do dia", "vendas no periodo", "valor vendido hoje", "valor vendido", "total vendido", "total vendas", "vendas confirmadas", "vendas realizadas", "vendas novas", "novas vendas", "vendas renovadas", "renovacoes", "valor total vendido", "total de vendas"],
    gastos: ["gastos", "gastos hoje", "gastos do dia", "gastos confirmados", "gastos no periodo", "despesas", "despesas do dia", "total gasto", "total de gastos", "saidas", "saidas hoje", "saidas do dia", "total de saidas", "gastos e retiros", "gastos e retiradas"],
    retiros: ["retiros", "retiradas", "retiro", "retirada", "retiradas confirmadas", "retiros confirmados", "retiradas no periodo", "total retirado", "total de retiradas", "recolhimentos do caixa", "recolhimento do caixa", "recolhimento do caixa (saida)"],
    recebido: ["recebido", "recebido hoje", "recebidos", "recebido no periodo", "total recebido", "recebimentos", "recolhido", "recolhido hoje", "recolhido real", "recolhimento real", "recolhimento pretendido", "recolhido no periodo", "recolhimentos", "recolhimento", "total recolhido", "valor recebido", "valor recolhido", "recolhidos", "recebimento", "recebido do dia"],
    ingressos: ["ingressos", "ingresso", "ingressos aprovados", "ingressos confirmados", "ingressos no periodo", "ingressos do dia", "total de ingressos", "total ingressos"],
    inadimplencia: ["inadimplencia", "inadimplencia encaminhada", "valor inadimplente", "saldo em recuperacao", "inadimplentes"]
  };
  const byLabel = new Map(Object.entries(terms).flatMap(([tone,labels])=>labels.map(label=>[label,tone])));
  const dashboard = Object.freeze({
    "carteira-final":"carteira","carteira-atual":"carteira","caixa-atual":"caixa","caixa-hoje":"caixa",
    "recebido-hoje":"recebido","recolhido-hoje":"recebido","vendas-hoje":"vendas","gastos-hoje":"gastos",
    "retiradas-hoje":"retiros","retiros-hoje":"retiros","ingressos-hoje":"ingressos","inadimplentes-recuperacao":"inadimplencia",
    "inadimplencia":"inadimplencia"
  });
  const classTones = [
    [".cx-approved-wallet","carteira"],[".cx-approved-sales-total","vendas"],
    [".cx-approved-balance","caixa"],[".cx-approved-inflow","recebido"],[".cx-approved-income","ingressos"],
    [".cx-approved-expenses","gastos"],[".cx-approved-withdrawals","retiros"],
    [".vendedor-mov-kpis > .kpi-caixa","caixa"],[".vendedor-mov-kpis > .kpi-ingresso","ingressos"],[".vendedor-mov-kpis > .kpi-gasto","gastos"],[".vendedor-mov-kpis > .kpi-retirada","retiros"],
    [".movu-kpis > .income","ingressos"],[".movu-kpis > .expense","gastos"],[".movu-kpis > .withdraw","retiros"]
  ];
  const full = "[data-dashboard-card],#dashboard .card-gradient,[data-integro-kpi],.unified-kpi,.dashboard-kpi,.kpi-card,.kpi,.metric-card,.stat-card,.summary-card,.summary-tile,.analytics-kpi,.consolidado-kpi,.caixas-kpi,.cx-stat,.cx-panel-head,.cx-approved-balance,.movu-kpis > div,.vendedor-mov-kpis > div,.mini-operacao-card,.cfe-kpi,.gestao-primary";
  const compact = ".cx-approved-metric,.cx-journey-kpi,.cx-journey-figures > div,.gestao-metric,.insight-summary-item,.cobranca-mini-clean,.seller-insight-grid article,.kpi-breakdown > span,.cx-balance-breakdown > div,.cx-sales-breakdown > div";
  const candidate = full + "," + compact;
  const heading = ".kpi-label,.dashboard-kpi-label,.kpi-content > small,.cx-approved-value > small,.kpi-title,.kpi-caption,[data-kpi-label],small,h3,h4";
  function labelTone(value){return byLabel.get(normalize(value))||"";}
  function classify(el){
    if(!el?.matches?.(candidate))return "";
    // Cards nested em outro card principal usam a superfície externa;
    // mini-indicadores deliberados continuam independentes.
    const innerPrimary=el.matches(".kpi-card")&&el.parentElement?.closest("#dashboard .card-gradient");
    if(innerPrimary)return "";
    const id=el.getAttribute("data-dashboard-card");
    if(id&&Object.hasOwn(dashboard,id))return dashboard[id];
    for(const [selector,tone] of classTones)if(el.matches(selector))return tone;
    if(el.matches(".cx-balance-breakdown > div")){
      const outer=el.closest(".cx-approved-metric");
      if(outer?.matches(".cx-approved-wallet"))return "carteira";
      if(outer?.matches(".cx-approved-balance"))return "caixa";
    }
    if(el.matches(".cx-sales-breakdown > div"))return "vendas";
    if(el.matches(".kpi-breakdown > span")&&el.closest('[data-dashboard-card="vendas-hoje"]'))return "vendas";
    // Somente o primeiro rótulo pertencente ao próprio componente, não
    // valores e rótulos dos mini-indicadores internos.
    for(const label of el.querySelectorAll(heading)){
      const owner=label.closest(candidate);
      if(owner===el || owner?.matches(".kpi-card")&&owner.parentElement?.closest("#dashboard .card-gradient")===el)
        return labelTone(label.textContent);
    }
    // Alguns cards compactos utilizam span como rótulo direto.
    const span=Array.from(el.children||[]).find(c=>c.matches("span:not(.material-symbols-rounded):not(.material-symbols-outlined):not(.unified-badge)"));
    return span?labelTone(span.textContent):"";
  }
  function apply(el){
    if(!el?.matches?.(candidate))return;
    const tone=classify(el);
    if(tone){
      if(el.dataset.ds01Finance!==tone)el.dataset.ds01Finance=tone;
      const mode=el.matches(compact)&&!el.matches(".cx-approved-balance")?"compact":"full";
      if(el.dataset.ds01FinanceMode!==mode)el.dataset.ds01FinanceMode=mode;
    }else if(el.dataset.ds01Finance){
      // A mesma superfície pode ser reutilizada com outro tipo.
      delete el.dataset.ds01Finance;delete el.dataset.ds01FinanceMode;
    }
  }
  function decorate(root){
    if(root?.matches?.(candidate))apply(root);
    root?.querySelectorAll?.(candidate).forEach(apply);
  }
  function initialize(document){
    if(!document?.body||!document.body.dataset.integroPage||document.body.dataset.integroPage==="login")return false;
    decorate(document.body);
    // Decora os componentes novos no próprio checkpoint do MutationObserver,
    // antes da pintura. Não deixa um frame com o fundo padrão antes da cor final.
    // Textos de valores (strong) não provocam varredura da página.
    if(typeof global.MutationObserver!=="function")return true;
    const pending=new Set();
    const schedule=node=>{if(node)pending.add(node);};
    const observer=new global.MutationObserver(records=>{
      for(const record of records){
        for(const node of record.addedNodes||[]){
          if(node.nodeType===1)schedule(node);
        }
        const target=record.target.nodeType===1?record.target:record.target.parentElement;
        if(target?.matches?.("small,.kpi-label,.dashboard-kpi-label,.kpi-title,.kpi-caption,[data-kpi-label],h3,h4,span:not(.material-symbols-rounded):not(.material-symbols-outlined)")){
          const owner=target.closest(candidate);
          if(owner)schedule(owner);
        }
      }
      for(const node of pending)if(node.isConnected!==false)decorate(node);
      pending.clear();
    });
    observer.observe(document.body,{childList:true,subtree:true});
    return true;
  }
  const api=Object.freeze({labelTone,classify,decorate,initialize});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(global.document){
    const start=()=>initialize(global.document);
    if(global.document.readyState==="loading")global.document.addEventListener("DOMContentLoaded",start,{once:true});
    else start();
  }
})(typeof window!=="undefined"?window:globalThis);
