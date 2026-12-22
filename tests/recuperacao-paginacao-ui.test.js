"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../js/modules/recuperacao-credito.js"),"utf8");
const settlementSource=source.slice(source.indexOf("    const destinations="),source.indexOf("    async function openDetails("));
function fixture(){
  function create(tag,text="",cls=""){
    return {tag,text,cls,children:[],disabled:false,removed:false,append(...children){this.children.push(...children);},remove(){this.removed=true;}};
  }
  const output=create("div"), feedback={textContent:""}, requests=[], saved=[];
  let active=true;
  const receipt=id=>({id,parcela:1,valorCentavos:100,dia:"2026-12-17",meio:"PIX",destino:"CAIXA_RECUPERACAO"});
  const ctx={create,output,feedback,text:String,brDate:String,money:String,call:(acao,data)=>new Promise((resolve,reject)=>requests.push({acao,data,resolve,reject}))};
  vm.runInNewContext(settlementSource+"\nthis.render=settlement;",ctx);
  ctx.render({caso:{id:"case-a"},parcelas:[{numero:1,dia:"2026-12-17",valorCentavos:4100,pagoCentavos:4100}],
    recebimentos:Array.from({length:40},(_,i)=>receipt("receipt-"+(i+1))),recebimentosCursor:"receipt-40",destinoRecebimento:"CAIXA_RECUPERACAO"},
    ()=>active,async(result,message)=>saved.push({result,message}));
  const list=output.children.find(e=>e.cls==="rc-receipts"), more=output.children.find(e=>e.text==="Ver recebimentos anteriores");
  return {list,more,requests,saved,feedback,receipt,deactivate:()=>active=false};
}
test("UI pagina comprovantes antigos e permite estornar um deles",async()=>{
  const f=fixture();
  assert.equal(f.list.children.length,40);
  const paging=f.more.onclick(),duplicate=f.more.onclick();
  assert.equal(f.requests.length,1);
  assert.equal(f.requests[0].acao,"DETALHE");
  assert.equal(f.requests[0].data.casoId,"case-a");
  assert.equal(f.requests[0].data.recebimentosCursor,"receipt-40");
  f.requests[0].resolve({recebimentos:[f.receipt("receipt-40"),f.receipt("receipt-41")],recebimentosCursor:null});
  await Promise.all([paging,duplicate]);
  assert.equal(f.list.children.length,41);
  assert.equal(f.more.removed,true);
  const old=f.list.children.at(-1), form=old.children.find(e=>e.tag==="form");
  form.children[0].children[0].value="Estorno do comprovante antigo";
  const reverse=form.onsubmit({preventDefault(){}});
  assert.equal(f.requests[1].acao,"ESTORNAR_RECEBIMENTO");
  assert.equal(f.requests[1].data.recebimentoId,"receipt-41");
  f.requests[1].resolve({caso:{id:"case-a"},recebimento:{id:"receipt-41",estornado:true}});
  await reverse;
  assert.equal(f.saved.length,1);
});
test("UI permite tentar novamente e descarta resposta após mudança de caso",async()=>{
  const f=fixture();
  const first=f.more.onclick();f.requests[0].reject(new Error("Sem conexão"));await first;
  assert.match(f.feedback.textContent,/Sem conexão/);
  assert.equal(f.more.disabled,false);
  const second=f.more.onclick();f.deactivate();
  f.requests[1].resolve({recebimentos:[f.receipt("receipt-41")],recebimentosCursor:null});
  await second;
  assert.equal(f.list.children.length,40);
});
