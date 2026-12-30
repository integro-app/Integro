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

test("abrir Gestão inicia somente LISTAR; candidatos e relatórios ficam sob demanda",()=>{
  const calls=[],hooks={},noop=()=>{};
  const panel={hidden:true},forward={open:false,addEventListener:(name,cb)=>hooks[name]=cb};
  const screen={classList:{contains:()=>true},querySelector:()=>({append:noop}),dataset:{}};
  const context={screen,panel,forward,key:"",scope:()=>"sessao-a",find:()=>({focus:noop}),tell:noop,
    more:{},candidateMore:{},pick:{replaceChildren:noop},option:()=>({}),setupReport:noop,selectView:noop,focusReferral:noop,
    load:reset=>calls.push(["LISTAR",reset]),loadCandidates:reset=>calls.push(["CANDIDATOS",reset]),loadSummary:()=>calls.push(["RESUMO"]),
    global:{},vendaSelecionada:null,candidatesLoaded:false,fetchingCandidates:false};
  const snippet=source.slice(source.indexOf("    function abrir(selected)"),source.indexOf("    function abrirModulo("));
  const listener=source.slice(source.indexOf('    forward.addEventListener("toggle"'),source.indexOf('    candidateMore.addEventListener("click"'));
  vm.runInNewContext(snippet+listener+"\nthis.open=abrir;",context);
  context.open();context.open();
  assert.deepEqual(calls,[["LISTAR",true]]);
  forward.open=true;hooks.toggle();
  assert.deepEqual(calls,[["LISTAR",true],["CANDIDATOS",true]]);
  context.candidatesLoaded=true;hooks.toggle();
  assert.equal(calls.length,2);
});

test("relatórios são consultados ao trocar de aba, não ao clicar repetidamente na aba atual",()=>{
  const calls=[];
  const managePanel={hidden:false},reportsPanel={hidden:true};
  const context={managePanel,reportsPanel,tabs:{querySelectorAll:()=>[]},key:"sessao",scope:()=>"sessao",
    summaryReady:false,loadSummary:()=>calls.push("RESUMO"),loadReport:()=>calls.push("RELATORIOS")};
  const snippet=source.slice(source.indexOf("    function selectView("),source.indexOf('    tabs.addEventListener("click"'));
  vm.runInNewContext(snippet+"\nthis.select=selectView;",context);
  context.select("gerenciar");assert.equal(calls.length,0);
  context.select("relatorios");context.select("relatorios");
  assert.deepEqual(calls,["RESUMO","RELATORIOS"]);
  context.select("gerenciar");context.select("relatorios");
  assert.deepEqual(calls,["RESUMO","RELATORIOS","RESUMO","RELATORIOS"]);
});

test("Relatórios reutilizam a gaveta de filtro padrão: período e pesquisa passam uma vez ao servidor",()=>{
  const html=fs.readFileSync(path.join(__dirname,"../master-local.html"),"utf8");
  assert.match(html,/<div id="rcReportForm" class="unified-filterbar rc-report-filter" hidden>/);
  assert.match(html,/id="rcReportFilterToggle"/);
  assert.match(html,/id="rcReportSearchButton"/);
  assert.match(source,/call\("RELATORIOS",\{inicio,fim,\.\.\.\(busca\?\{busca\}:\{\}\)\}\)/);
  assert.match(source,/if\(reportFlight===flight\)return/);
  assert.match(source,/if\(summaryReady\|\|reportsPanel\.hidden/);
});
