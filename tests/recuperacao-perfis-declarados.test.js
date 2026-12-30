"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {agregarPerfisRecuperacao}=require("../functions/v27-credit-recovery");

const ficha=(doc,extra={})=>({tipoCliente:"PF",documentoNormalizado:doc,sexoDeclarado:"FEMININO",cidade:"Guarulhos",uf:"SP",dataNascimento:"1990-12-02",statusCliente:"EM_DIA",produtoId:"legado",produtoNome:"Segmentação anterior",...extra});
const contrato=(clienteId,extra={})=>({clienteOperacionalId:clienteId,statusVenda:"QUITADO",dataVenda:"2026-12-30",valorEmprestadoCentavos:20000,produtoId:"produto-1",produtoNome:"Produto da venda",...extra});
const grupos=(perfis,chave)=>perfis.dimensoes.find(d=>d.chave===chave).grupos;
const base=quantidade=>{
  const fichas=new Map();
  const vendas=[];
  for(let i=0;i<quantidade;i++){
    const clienteId="cliente-"+i,doc=String(i+10000000000);
    fichas.set(clienteId,ficha(doc));
    vendas.push(contrato(clienteId,{statusVenda:i===0?"INADIMPLENTE":"QUITADO"}));
  }
  return {fichas,vendas};
};

test("cinco clientes distintos liberam análise descritiva preservando contratos como denominador",()=>{
  const {fichas,vendas}=base(5);
  vendas.push(contrato("cliente-0",{statusVenda:"INADIMPLENTE"}));
  const perfis=agregarPerfisRecuperacao(vendas,fichas);
  assert.deepEqual(grupos(perfis,"sexo"),[{grupo:"Feminino",total:6,inadimplentes:2,adimplentes:4,taxaInadimplencia:33.33}]);
  assert.deepEqual(grupos(perfis,"produto"),[{grupo:"Produto da venda",total:6,inadimplentes:2,adimplentes:4,taxaInadimplencia:33.33}]);
  assert.equal(JSON.stringify(perfis).includes("cliente-0"),false);
  assert.equal(JSON.stringify(perfis).includes("10000000000"),false);
});
test("muitos contratos do mesmo cliente ou CPF duplicado não liberam nenhum grupo",()=>{
  const {fichas,vendas}=base(4);
  fichas.set("cliente-duplicado",ficha(fichas.get("cliente-0").documentoNormalizado));
  vendas.push(contrato("cliente-duplicado"),...Array.from({length:12},()=>contrato("cliente-0")));
  const perfis=agregarPerfisRecuperacao(vendas,fichas);
  assert.ok(perfis.dimensoes.every(d=>d.grupos.length===0));
});
test("sexo nunca inferido: marcador não informado, gênero legado, PJ e campos inválidos são excluídos",()=>{
  const {fichas,vendas}=base(5);
  for(const [key,c] of fichas) fichas.set(key,{...c,sexo:"FEMININO",genero:"FEMININO",sexoDeclarado:"NAO_INFORMADO"});
  fichas.set("cliente-0",{...fichas.get("cliente-0"),sexoDeclarado:"FEMININO",tipoCliente:"PJ",documentoNormalizado:"10000000000000"});
  fichas.set("cliente-1",{...fichas.get("cliente-1"),sexoDeclarado:"texto arbitrário"});
  const perfis=agregarPerfisRecuperacao(vendas,fichas);
  assert.deepEqual(grupos(perfis,"sexo"),[]);
  assert.equal(grupos(perfis,"produto")[0].total,5);
});
test("produto do snapshot prevalece, legado só quando explicitamente definido",()=>{
  const {fichas,vendas}=base(5);
  for(const v of vendas){delete v.produtoId;delete v.produtoNome;}
  const perfilLegado=agregarPerfisRecuperacao(vendas,fichas);
  assert.equal(grupos(perfilLegado,"produto")[0].grupo,"Segmentação anterior");
  for(const c of fichas.values())delete c.produtoId;
  assert.deepEqual(grupos(agregarPerfisRecuperacao(vendas,fichas),"produto"),[]);
});
test("registros sem ficha confirmada não elevam o limite de privacidade",()=>{
  const {fichas,vendas}=base(5);
  fichas.delete("cliente-4");
  assert.ok(agregarPerfisRecuperacao(vendas,fichas).dimensoes.every(d=>d.grupos.length===0));
});
