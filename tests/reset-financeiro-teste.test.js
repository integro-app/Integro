"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{plan,clientPatch}=require("../functions/scripts/reset-financeiro-teste");
const map=o=>new Map(Object.entries(o));
test("reset apaga somente operações e mantém clientes, equipes e cadastro duplicado",()=>{
 const rows={vendas:map({s:{clienteId:"c"}}),parcelas:map({p:{}}),pagamentos:map({p:{}}),caixas:map({b:{}}),controle_caixas:map({b:{}}),clientes_operacionais:map({c:{nome:"Cliente",clientePlataformaId:"a",status:"ATIVO",statusAtendimento:"APROVADO",saldoDevedorCentavos:100,ultimaVendaId:"s",vendasIds:["s"]}}),usuarios:map({u:{}}),equipes:map({e:{}}),solicitacoes:map({f:{tipo:"VENDA_COM_SALDO_ATIVO"},d:{tipo:"CADASTRO_DUPLICADO"}})};
 const p=plan(rows);assert.equal(p.removes.length,6);assert.equal(p.updates.length,1);
 assert.equal(p.updates[0].patch.saldoDevedorCentavos,0);
 assert.equal(p.updates[0].patch.ultimaVendaId,"");
 for(const k of ["nome","clientePlataformaId","statusAtendimento"])assert.ok(!(k in p.updates[0].patch));
 assert.ok(!p.removes.some(x=>["clientes_operacionais","usuarios","equipes"].includes(x.collection)||x.id==="d"));
});
test("impede reset de ponte empresarial",()=>assert.throws(()=>plan({lancamentos_financeiros:map({l:{origemModulo:"CONTROLE_FINANCEIRO_EMPRESARIAL"}})}),/PONTE_EMPRESARIAL/));
test("cliente sem histórico permanece intacto e reset é idempotente",()=>{
 assert.deepEqual(clientPatch({nome:"A",status:"LEAD",saldoDevedor:0},false),{});
 const r={status:"ATIVO",saldoDevedorCentavos:400,vendaAtivaId:"s"};
 Object.assign(r,clientPatch(r,true));assert.deepEqual(clientPatch(r,false),{});
});
