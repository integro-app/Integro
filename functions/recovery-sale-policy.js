"use strict";
const core=require("./financial-core");
const texto=core.texto;
function configuracao(config={}){
  const r=config?.clientes?.inadimplenciaRecuperacao||{};
  return {ativo:r.ativo===true,permitirAutorizacao:r.ativo===true&&r.permitirAutorizacao===true};
}
function documento(cliente={}){
  return texto(cliente.documentoNormalizado||cliente.documento||cliente.documentoLimpo||cliente.cpf||cliente.cnpj).replace(/\D/g,"");
}
function dataValida(dia){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dia))return false;
  const data=new Date(dia+"T12:00:00.000Z");
  return Number.isFinite(data.getTime())&&data.toISOString().slice(0,10)===dia;
}
function bloqueio(cliente={},hoje=core.hojeSP()){
  if(cliente.recuperacaoCreditoId)return {ativo:true,emRecuperacao:true,ate:""};
  const ate=texto(cliente.bloqueioVendaRecuperacaoAte);
  if(!ate)return {ativo:false,emRecuperacao:false,ate:""};
  return {ativo:!dataValida(ate)||hoje<=ate,emRecuperacao:false,ate,consistente:dataValida(ate)&&cliente.recuperacaoLiberada===true&&!!texto(cliente.ultimaRecuperacaoCreditoId)};
}
function termos(condicoes={}){
  return {taxaJuros:Number(condicoes.taxaJuros),quantidadeParcelas:Number(condicoes.quantidadeParcelas),
    frequencia:core.normalizarStatus(condicoes.frequencia),primeiraCobranca:texto(condicoes.primeiraCobranca),
    tipoVenda:core.normalizarStatus(condicoes.tipoVenda||"NOVA"),produtoId:texto(condicoes.produtoId)};
}
function autorizacaoValida(cliente,{clienteId,tenantId,uid,valorEmprestadoCentavos,condicoes,config}){
  const a=cliente.autorizacaoVendaRecuperacao;
  if(!a||!configuracao(config).permitirAutorizacao||a.status!=="ATIVA"||
     texto(a.clienteId)!==texto(clienteId)||texto(a.clientePlataformaId)!==texto(tenantId)||
     texto(a.vendedorAuthUid)!==texto(uid)||!documento(cliente)||texto(a.documentoNormalizado)!==documento(cliente)||
     texto(a.ultimaRecuperacaoCreditoId)!==texto(cliente.ultimaRecuperacaoCreditoId)||
     texto(a.bloqueioVendaRecuperacaoAte)!==texto(cliente.bloqueioVendaRecuperacaoAte)||
     Number(a.valorEmprestadoCentavos)!==Number(valorEmprestadoCentavos)||
     !Number.isSafeInteger(a.expiraEmMs)||a.expiraEmMs<=Date.now()||
     !texto(a.solicitacaoId)||!texto(a.aprovadoPorAuthUid)||texto(a.motivo).length<3)return false;
  const esperado=termos(condicoes),registrado=termos(a.condicoes);
  return Object.keys(esperado).every(k=>esperado[k]===registrado[k]);
}
module.exports={configuracao,documento,bloqueio,termos,autorizacaoValida};
