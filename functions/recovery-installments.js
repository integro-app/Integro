"use strict";

const INTERVAL = { SEMANAL: 7, QUINZENAL: 15 };
const date = dia => new Date(dia+"T12:00:00Z");

function criarParcelasRecuperacao({dia, valorCentavos, quantidade, frequencia}) {
  const first=date(dia);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia||"") || !Number.isFinite(first.getTime()) ||
      first.toISOString().slice(0,10)!==dia || !Number.isSafeInteger(quantidade) || quantidade<1 ||
      quantidade>60 || !Number.isSafeInteger(valorCentavos) || valorCentavos<quantidade ||
      (quantidade===1 ? frequencia!=="UNICA" : !["SEMANAL","QUINZENAL","MENSAL"].includes(frequencia))) {
    throw new Error("Informe calendário válido de 1 a 60 parcelas, com ao menos R$ 0,01 por parcela.");
  }
  const base=Math.floor(valorCentavos/quantidade), remainder=valorCentavos%quantidade;
  return Array.from({length:quantidade},(_,index)=>{
    const due=new Date(first.getTime());
    if(frequencia==="MENSAL"){
      due.setUTCDate(1);
      due.setUTCMonth(first.getUTCMonth()+index+1,0);
      due.setUTCDate(Math.min(first.getUTCDate(),due.getUTCDate()));
    } else if(index) due.setUTCDate(due.getUTCDate()+INTERVAL[frequencia]*index);
    const dia=due.toISOString().slice(0,10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia))throw new Error("Vencimento fora do calendário aceito.");
    return {numero:index+1,dia,valorCentavos:base+(index<remainder?1:0),pagoCentavos:0};
  });
}

module.exports={criarParcelasRecuperacao};
