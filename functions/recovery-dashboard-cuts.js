"use strict";
const {hojeSP}=require("./financial-core");
const validDay=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
const cents=v=>Number.isSafeInteger(v)&&v>=0;
const plus=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))throw Error("Total fora dos limites.");return n;};
const dayOfTimestamp=v=>{const d=v?.toDate?.()||null;return d instanceof Date&&Number.isFinite(d.valueOf())?hojeSP(d):null;};
// Reconstituição das posições a partir de eventos persistidos e conciliados
// com o estado atual. Ausência de trilha não equivale a saldo zero.
function calcularCortesRecuperacao({casos,receipts,inicio,fim,hoje}){
  if(!validDay(inicio)||!validDay(fim)||!validDay(hoje)||inicio>fim||fim>hoje||Date.parse(fim)-Date.parse(inicio)>365*86400000)throw Error("Período inválido.");
  const porCaso=new Map(casos.map(c=>[c.id,[]]));
  if(porCaso.size!==casos.length)throw Error("Casos duplicados.");
  const ids=new Set();
  for(const r of receipts){
    if(ids.has(r.id)||!porCaso.has(r.casoId)||!validDay(r.dia)||r.dia>hoje||!cents(r.valorCentavos)||!r.valorCentavos)throw Error("Recebimento sem vínculo válido.");
    ids.add(r.id);porCaso.get(r.casoId).push(r);
  }
  const eventos=new Map();
  function registrar(d,saldo,recebido){
    const v=eventos.get(d)||{saldo:0,recebido:0};
    v.saldo=plus(v.saldo,saldo);v.recebido=plus(v.recebido,recebido);eventos.set(d,v);
  }
  for(const c of casos){
    const rs=porCaso.get(c.id);
    const original=c.saldoOriginalCentavos??(rs.length?null:c.saldoDevedorCentavos);
    const acordo=c.acordo?.valorCentavos??null;
    if(!validDay(c.diaEncaminhamento)||c.diaEncaminhamento>hoje||!cents(original)||original===0||!cents(c.saldoDevedorCentavos)||!["A_NEGOCIAR","ACORDO_FORMALIZADO","ACORDO_QUITADO"].includes(c.status)||
       (acordo!==null&&(!cents(acordo)||acordo===0||acordo>original))||(rs.length&&acordo===null))throw Error("Dívida sem histórico conciliável.");
    const porDia=new Map();const add=(d,v)=>porDia.set(d,plus(porDia.get(d)||0,v));
    for(const r of rs){
      if(r.dia<c.diaEncaminhamento)throw Error("Recebimento anterior ao encaminhamento.");
      add(r.dia,r.valorCentavos);
      if(r.estornado===true){const d=dayOfTimestamp(r.estornadoEm);if(!d||d<r.dia||d>hoje)throw Error("Estorno sem data comprovada.");add(d,-r.valorCentavos);}
    }
    registrar(c.diaEncaminhamento,original,0);let pago=0,saldo=original;
    for(const [d,delta] of [...porDia].sort(([a],[b])=>a.localeCompare(b))){
      pago=plus(pago,delta);if(pago<0||acordo===null||pago>acordo)throw Error("Histórico de recebimentos inconsistente.");
      const novo=pago===acordo?0:original-pago;
      registrar(d,novo-saldo,delta);saldo=novo;
    }
    if(saldo!==c.saldoDevedorCentavos||pago!==(c.recebidoCentavos??0))throw Error("Histórico não concilia com o saldo registrado.");
  }
  const ordenados=[...eventos].sort(([a],[b])=>a.localeCompare(b));let i=0,saldo=0,recuperado=0;
  const serie=[];
  for(let ms=Date.parse(inicio);ms<=Date.parse(fim);ms+=86400000){
    const dia=new Date(ms).toISOString().slice(0,10);
    while(i<ordenados.length&&ordenados[i][0]<=dia){const e=ordenados[i++][1];saldo=plus(saldo,e.saldo);recuperado=plus(recuperado,e.recebido);}
    if(saldo<0||recuperado<0)throw Error("Posição negativa inconsistente.");
    serie.push({dia,saldoCentavos:saldo,recuperadoCentavos:recuperado});
  }
  return serie;
}
module.exports={calcularCortesRecuperacao};
