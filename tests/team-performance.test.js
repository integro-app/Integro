"use strict";
const {test}=require("node:test"), assert=require("node:assert/strict");
const {criarGestaoEquipes,aggregate}=require("../functions/team-performance");
const A="2026-12-24",B="2026-12-23",tenant="empresa";
function row(id,attributes){return {id,clientePlataformaId:tenant,...attributes};}
const box=row("cx",{equipeId:"norte",vendedorAuthUid:"v",dataOperacional:A,status:"ABERTO"});
const old=row("cxold",{equipeId:"norte",vendedorAuthUid:"v",dataOperacional:B,status:"FECHADO",ativo:false});
const ledger=(id,tipo,valor,extra={})=>row(id,{equipeId:"norte",caixaId:"cx",vendedorAuthUid:"v",dataOperacional:A,tipoLancamento:tipo,natureza:["PAGAMENTO","INGRESSO"].includes(tipo)?"CREDITO":"DEBITO",statusLancamento:"CONFIRMADO",valorCentavos:valor,...extra});
const c=row("caso",{equipeOrigemId:"norte",diaEncaminhamento:A,saldoOriginalCentavos:9000,saldoDevedorCentavos:5000});
function args(more={}){return {team:"norte",tenant,dates:[A,B],boxes:[box,old],ledger:[],cases:[c],receipts:[],...more};}

test("usa ledger confirmado exclusivamente e não duplica baixas/recebimentos recuperados",()=>{
  const v=ledger("l1","VENDA",12000),p=ledger("l2","PAGAMENTO",3000);
  const r=aggregate(args({ledger:[v,v,p,ledger("l3","GASTO",300),ledger("l4","INGRESSO",2000),ledger("l5","RECOLHIMENTO",500),ledger("l10","RETIRADA",1200),
    ledger("l6","GASTO",200,{statusLancamento:"PENDENTE"}),ledger("l7","VENDA",700,{clientePlataformaId:"outra"}),
    ledger("l8","PAGAMENTO",4000,{origem:"RECUPERACAO_CREDITO"}),ledger("l9","VENDA",1234,{equipeId:"sul"})]}))[A];
  assert.deepEqual(r,{vendas:12000,recebido:3000,gastos:300,ingressos:2000,recolhimentos:500,retiradas:1200,inadimplencia:9000,recuperacao:0,caixas:1,caixasFechados:0,inadimplentes:1,registros:6});
});
test("encaminhamento usa principal original e recuperação considera dia do recebimento sem estorno",()=>{
  const rec=row("r",{casoId:"caso",dia:B,valorCentavos:4000,estornado:false});
  const s=aggregate(args({cases:[c,c],receipts:[rec,rec,row("x",{casoId:"caso",dia:B,valorCentavos:1000,estornado:true})]}));
  assert.equal(s[A].inadimplencia,9000);assert.equal(s[B].recuperacao,4000);assert.equal(s[A].recuperacao,0);assert.equal(s[B].caixas,1);assert.equal(s[B].caixasFechados,1);assert.equal(s[B].vendas,0);
});
test("sem caixa ou dado inconsistente, indisponível em vez de zero enganoso",()=>{
  const r=aggregate(args({boxes:[box],ledger:[ledger("bad","VENDA",500,{caixaId:"missing"}),ledger("bad2","GASTO",NaN)],recoveryComplete:false}));
  assert.equal(r[A].vendas,null);assert.equal(r[A].gastos,null);assert.equal(r[B].recebido,null);assert.equal(r[A].recuperacao,null);
  assert.equal(r[A].inadimplencia,9000);
});
class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code;}}
function fake(profile,extraData={}){
  const calls=[],data={usuarios:[profile],equipes:[row("norte",{nome:"Norte"}),row("sul",{nome:"Sul"}),row("externa",{clientePlataformaId:"outra"})],caixas:[box,old,row("sulcx",{equipeId:"sul",dataOperacional:A})],lancamentos_financeiros:[ledger("ok","VENDA",1000),ledger("out","VENDA",5000,{equipeId:"sul",caixaId:"sulcx"})],recuperacao_credito:[c],"recuperacao_credito/caso/recebimentos":[row("p",{casoId:"caso",dia:A,valorCentavos:3000,estornado:false})]};
  Object.assign(data,extraData);
  const snap=x=>({id:x.id,exists:true,data:()=>({...x})});
  function coll(name,filters=[],limit=Infinity){return {where:(field,op,value)=>coll(name,[...filters,[field,op,value]],limit),limit:n=>coll(name,filters,n),get:async()=>{
    calls.push({name,filters,limit});return {docs:(data[name]||[]).filter(x=>filters.every(([k,op,v])=>op==="in"?v.includes(x[k]):x[k]===v)).slice(0,limit).map(snap)};
  },doc:key=>({get:async()=>{const found=(data[name]||[]).find(x=>x.id===key);return found?snap(found):{exists:false,data:()=>undefined};},collection:sub=>coll(name+"/"+key+"/"+sub)})};}
  return {db:{collection:coll},calls};
}
const profile=(role,extra={})=>row("uid",{authUid:"uid",tipoUsuario:role,acessoLiberado:true,ativo:true,...extra});
test("servidor restringe supervisor à equipe autorizada, filtra dados e não aceita tenant do cliente",async()=>{
  const f=fake(profile("supervisor",{equipesIds:["norte","externa"]}));
  const run=criarGestaoEquipes({db:f.db,functions:{https:{HttpsError}},diaAtual:()=>A});
  const r=await run({acao:"CONSULTAR",dia:A,compararCom:B},{auth:{uid:"uid"}});
  assert.deepEqual(r.equipes.map(t=>t.id),["norte"]);
  assert.equal(r.equipes[0].dias[A].vendas,1000);assert.equal(r.equipes[0].dias[A].recuperacao,3000);
  assert(f.calls.filter(q=>["caixas","lancamentos_financeiros","recuperacao_credito"].includes(q.name)).every(q=>q.filters.some(([k,op,v])=>k.includes("equipe")&&v==="norte")));
  await assert.rejects(run({acao:"CONSULTAR",clientePlataformaId:"outra"},{auth:{uid:"uid"}}),{code:"invalid-argument"});
});
test("nega vendedor, interno, sessão bloqueada e data futura ou invertida",async()=>{
  for(const p of [profile("vendedor"),profile("usuario_integro"),profile("master_local",{acessoLiberado:false})]){
    const f=fake(p),run=criarGestaoEquipes({db:f.db,functions:{https:{HttpsError}},diaAtual:()=>A});
    await assert.rejects(run({acao:"CONSULTAR"},{auth:{uid:"uid"}}),{code:"permission-denied"});
  }
  const f=fake(profile("master_local")),run=criarGestaoEquipes({db:f.db,functions:{https:{HttpsError}},diaAtual:()=>A});
  await assert.rejects(run({acao:"CONSULTAR",dia:"2026-02-30"},{auth:{uid:"uid"}}),{code:"invalid-argument"});
  await assert.rejects(run({acao:"CONSULTAR",dia:"2026-12-25"},{auth:{uid:"uid"}}),{code:"invalid-argument"});
  await assert.rejects(run({acao:"CONSULTAR",dia:A,compararCom:A},{auth:{uid:"uid"}}),{code:"invalid-argument"});
  assert.equal((await run({acao:"CONSULTAR"},{auth:{uid:"uid"}})).equipes.length,2);
});
test("entrada existente de Operação/gestão de equipes usa callable protegida, preservando supervisão",()=>{
  const fs=require("node:fs"),vm=require("node:vm");
  const source=fs.readFileSync("js/modules/supervisor-operacao-unificada.js","utf8"),index=fs.readFileSync("functions/index.js","utf8");
  const listeners={};
  const window={};const document={addEventListener:(event,fn)=>(listeners[event]||=[]).push(fn)};
  vm.runInNewContext(source,{window,document});
  assert.equal(listeners["integro-tela-alterada"].length,2);
  assert.match(source,/httpsCallable\("transferirResponsabilidadeV27"\)\(params\)/);
  assert.match(index,/__integroRota === "GESTAO_EQUIPE_V27"[\s\S]*?protegerSessao\(consultarGestaoEquipes\)/);
  assert.equal(window.IntegroGestaoEquipes.delta(1000,0).includes("base anterior zero"),true);
  assert.equal(window.IntegroGestaoEquipes.delta(null,0),"Sem comparação");
  assert.match(window.IntegroGestaoEquipes.attention({caixas:1,caixasFechados:1,vendas:1000},{caixas:1,caixasFechados:1,vendas:5000},false)[0],/Menor volume/);
  assert.match(window.IntegroGestaoEquipes.attention({caixas:1,vendas:1000},{caixas:1,vendas:5000},true)[0],/andamento/);
});

test("novos encaminhamentos usam saldo devedor; após acordo, preservam valor original",()=>{
  const initial=row("caso",{equipeOrigemId:"norte",diaEncaminhamento:A,saldoDevedorCentavos:9000,status:"A_NEGOCIAR"});
  assert.equal(aggregate(args({cases:[initial]}))[A].inadimplencia,9000);
  assert.equal(aggregate(args({cases:[{...initial,saldoOriginalCentavos:9000,saldoDevedorCentavos:2500}]}))[A].inadimplencia,9000);
  assert.equal(aggregate(args({cases:[{...initial,saldoOriginalCentavos:NaN}]}))[A].inadimplencia,null);
});
test("não confunde retirada com recolhimento nem aceita natureza financeira divergente",()=>{
  const s=aggregate(args({ledger:[ledger("r","RECOLHIMENTO",200),ledger("s","RETIRADA",400),ledger("p","PAGAMENTO",900,{natureza:"DEBITO"}),ledger("v","VENDA",0)]}))[A];
  assert.equal(s.recolhimentos,200);assert.equal(s.retiradas,400);assert.equal(s.recebido,null);assert.equal(s.vendas,null);
});
test("limite global entre equipes aplica orçamento restante antes de consultar",async()=>{
  const rows=Array.from({length:3500},(_,i)=>ledger("n"+i,"VENDA",1000));
  rows.push(ledger("south","VENDA",100,{equipeId:"sul",caixaId:"sulcx"}));
  const f=fake(profile("gerente",{equipesIds:["norte","sul"]}),{lancamentos_financeiros:rows});
  const run=criarGestaoEquipes({db:f.db,functions:{https:{HttpsError}},diaAtual:()=>A});
  await assert.rejects(run({acao:"CONSULTAR"},{auth:{uid:"uid"}}),{code:"resource-exhausted"});
  const queries=f.calls.filter(q=>q.name==="lancamentos_financeiros"&&q.filters.some(([k,o,v])=>k==="dataOperacional"&&v===A));
  assert.deepEqual(queries.map(q=>q.limit),[3501,1]);
});

test("ranking e tendência exigem jornada fechada e valor confirmado",()=>{
  const fs=require("node:fs"),vm=require("node:vm"),window={},document={addEventListener(){}};
  vm.runInNewContext(fs.readFileSync("js/modules/supervisor-operacao-unificada.js","utf8"),{window,document});
  const {eligible,compare,attention}=window.IntegroGestaoEquipes;
  const closed={caixas:1,caixasFechados:1,vendas:1000},open={...closed,caixasFechados:0};
  assert.equal(eligible(closed,false,"vendas"),true);
  assert.equal(eligible(closed,true,"vendas"),false);
  assert.equal(eligible(open,false,"vendas"),false);
  assert.equal(eligible({...closed,vendas:null},false,"vendas"),false);
  assert.equal(compare(closed,open,false,"vendas"),false);
  assert.equal(compare(closed,closed,false,"vendas"),true);
  assert.match(attention(closed,open,false)[0],/fechamento/);
});

test("Gestão de Equipes mantém rascunho de seleção autorizado, compara dois dias e filtra agregados sem consultar antes de aplicar",async()=>{
  const fs=require("node:fs"),vm=require("node:vm");
  const source=fs.readFileSync("js/modules/supervisor-operacao-unificada.js","utf8");
  const drawer=fs.readFileSync("js/integro-filter-drawer.js","utf8");
  const calls=[],node=()=>({value:"",textContent:"",innerHTML:"",isConnected:true});
  const elements={
    supervisao:{classList:{contains:s=>s==="active"}},
    supervisaoUnificadaRoot:node(),gestaoDesempenhoRoot:node(),
    gestaoConsultar:node(),gestaoFiltroTrigger:node(),gestaoDia:node(),gestaoComparar:node(),
    gestaoPeriodoResumo:node(),gestaoEquipesResumo:node(),gestaoStatus:node(),gestaoResultado:node()
  };
  let user={clientePlataformaId:"tenant"};
  const metric=v=>({caixas:1,caixasFechados:1,vendas:v});
  const response={hoje:"2026-12-30",dia:"2026-12-29",compararCom:"2026-12-28",equipes:[
    {id:"norte",nome:"Norte",dias:{"2026-12-29":metric(80000),"2026-12-28":metric(100000)}},
    {id:"sul",nome:"Sul",dias:{"2026-12-29":metric(30000),"2026-12-28":metric(20000)}}
  ]};
  const document={getElementById:id=>elements[id],addEventListener(){}};
  const window={
    State:{getUsuario:()=>user},IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"})},
    firebase:{auth:()=>({currentUser:{uid:"uid"}}),app:()=>({functions:()=>({httpsCallable:()=>async params=>{calls.push(params);return {data:response};}})})}
  };
  vm.runInNewContext(source,{window,document});
  const ui=window.IntegroGestaoEquipes;
  await ui.load();
  assert.equal(calls.length,1);
  assert.match(elements.gestaoResultado.innerHTML,/Norte/);
  assert.match(elements.gestaoResultado.innerHTML,/Sul/);
  assert.match(elements.gestaoResultado.innerHTML,/Acompanhar: Menor volume de vendas/);
  const draft=ui.filterSnapshot();
  assert.equal(draft.opcoes.length,2);
  assert.equal(draft.ids,null);
  assert.equal(ui.applyTeamDraft({acesso:draft.acesso,ids:["externa"]}),false);
  assert.equal(ui.applyTeamDraft({acesso:draft.acesso,ids:[]}),false);
  assert.equal(ui.applyTeamDraft({acesso:draft.acesso,ids:["norte"]}),true);
  assert.equal(calls.length,1,"apenas aceitar o rascunho não dispara consulta");
  await ui.load();
  assert.equal(calls.length,2);
  assert.match(elements.gestaoResultado.innerHTML,/Norte/);
  assert.doesNotMatch(elements.gestaoResultado.innerHTML,/Sul/);
  assert.match(elements.gestaoResultado.innerHTML,/800,00/);
  assert.match(elements.gestaoEquipesResumo.textContent,/1 equipe/);
  elements.gestaoDia.value=elements.gestaoComparar.value="2026-12-29";
  await ui.load();
  assert.equal(calls.length,3);
  assert.equal(calls.at(-1).dia,"2026-12-29");
  assert.equal(calls.at(-1).compararCom,undefined,"data única usa comparação anterior do servidor");
  user={clientePlataformaId:"outra"};
  assert.equal(ui.applyTeamDraft({acesso:draft.acesso,ids:["norte"]}),false);
  assert.equal(ui.filterSnapshot(),null);
  assert.match(drawer,/gestaoEquipes\?global\.IntegroGestaoEquipes\?\.filterSnapshot/);
  assert.match(drawer,/equipeDraft\.gestao\?global\.IntegroGestaoEquipes\?\.applyTeamDraft/);
});
