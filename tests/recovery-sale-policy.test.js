"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const policy=require("../functions/recovery-sale-policy");
test("recuperação ativa impede nova venda e bloqueio é inclusivo em dia civil",()=>{
 assert.equal(policy.configuracao({}).ativo,false);
 assert.equal(policy.bloqueio({recuperacaoCreditoId:"caso"},"2026-12-30").emRecuperacao,true);
 const c={bloqueioVendaRecuperacaoAte:"2026-12-30",ultimaRecuperacaoCreditoId:"caso",recuperacaoLiberada:true};
 assert.equal(policy.bloqueio(c,"2026-12-30").ativo,true);
 assert.equal(policy.bloqueio(c,"2026-12-31").ativo,false);
 assert.equal(policy.bloqueio({...c,bloqueioVendaRecuperacaoAte:"2026-02-30"},"2026-12-31").consistente,false);
});
test("autorização de exceção exige configuração e identidade/condições exatas",()=>{
 const condicoes={taxaJuros:20,quantidadeParcelas:10,frequencia:"DIARIA",primeiraCobranca:"2026-12-31",tipoVenda:"NOVA"};
 const args={clienteId:"cliente",tenantId:"empresa",uid:"vendedor",valorEmprestadoCentavos:10000,condicoes,config:{clientes:{inadimplenciaRecuperacao:{ativo:true,permitirAutorizacao:true}}}};
 const c={documentoNormalizado:"12345678900",ultimaRecuperacaoCreditoId:"caso",bloqueioVendaRecuperacaoAte:"2026-12-30",
  autorizacaoVendaRecuperacao:{status:"ATIVA",clientePlataformaId:"empresa",clienteId:"cliente",vendedorAuthUid:"vendedor",documentoNormalizado:"12345678900",ultimaRecuperacaoCreditoId:"caso",bloqueioVendaRecuperacaoAte:"2026-12-30",valorEmprestadoCentavos:10000,condicoes,solicitacaoId:"pedido",aprovadoPorAuthUid:"supervisor",motivo:"justificativa",expiraEmMs:Date.now()+100000}};
 assert.equal(policy.autorizacaoValida(c,args),true);
 for(const cambio of [{uid:"outro"},{tenantId:"outra"},{clienteId:"outro"},{valorEmprestadoCentavos:9999},{condicoes:{...condicoes,taxaJuros:21}},{config:{}}])assert.equal(policy.autorizacaoValida(c,{...args,...cambio}),false);
 for(const cambio of [{documentoNormalizado:"99999999999"},{ultimaRecuperacaoCreditoId:"novo"},{bloqueioVendaRecuperacaoAte:"2026-12-31"},{autorizacaoVendaRecuperacao:null}])assert.equal(policy.autorizacaoValida({...c,...cambio},args),false);
});
