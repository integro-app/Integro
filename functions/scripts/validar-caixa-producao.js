"use strict";
// Validar a versão publicada contra o Firestore REAL, sem autenticar como
// usuário final, sem gravar documentos, sem expor identificadores ou valores.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),vm=require("node:vm"),assert=require("node:assert/strict");
const PROJECT="integro-novo",HOST="https://integro-novo.web.app";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const local=p=>fs.readFileSync(path.resolve(__dirname,"../..",p));
async function live(p){
 const r=await fetch(HOST+"/"+p,{cache:"no-store",signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error("HOSTING_HTTP_"+r.status);
 return Buffer.from(await r.arrayBuffer());
}
async function main(){
 if(process.env.INTEGRO_AUDIT_PROJECT!==PROJECT||process.env.INTEGRO_AUDIT_PRODUCTION_READ_ONLY!=="CONFIRMADO"||process.env.FIRESTORE_EMULATOR_HOST)throw Error("AMBIENTE_INVALIDO");
 const html=(await live("master-local.html?rev=b4f21d3")).toString();
 const asset=html.match(/src="(js\/services\/financial-operations\.js\?[^"]+)"/)?.[1];
 assert.ok(asset?.includes("query=20261213-paginacao-v1"),"VERSAO_HOSTING_INCORRETA");
 const js=await live(asset);
 assert.equal(sha(js),sha(local("js/services/financial-operations.js")),"ASSET_PUBLICADO_DIVERGENTE");
 assert.ok(html.includes('id="financeiroOperacional"')&&html.includes('id="controleFinanceiroEmpresarialRoot"'),"TELAS_NAO_SEPARADAS");
 const admin=require("firebase-admin");admin.initializeApp({projectId:PROJECT});
 try{
  const db=admin.firestore(),tenants=new Set();
  for(const c of ["clientes_plataforma","clientes_integro"]){
   const snap=await db.collection(c).limit(51).get();
   if(snap.size>50)throw Error("LIMITE_TENANTS");
   snap.forEach(d=>tenants.add(d.id));
  }
  const counters={tenants:tenants.size,queries:0,maxLimit:0,ledgerDocuments:0,emptyTenants:0,aggregateMatches:0,activeBoxes:0,negativeBoxes:0,unknownBoxBalance:0,operationalRequests:0,writes:0};
  // O serviço de navegador é o byte a byte publicado. O adaptador permite
  // somente a leitura do ledger e traduz documentId para o SDK Admin.
  function adapter(t){
   const wrap=q=>({
    orderBy(f){assert.equal(f,"__name__");return wrap(q.orderBy(admin.firestore.FieldPath.documentId()));},
    startAfter(d){return wrap(q.startAfter(d));},
    limit(n){assert.ok(Number.isInteger(n)&&n>0&&n<=1000);return {get:async()=>{counters.queries++;counters.maxLimit=Math.max(counters.maxLimit,n);return q.limit(n).get();}};}
   });
   return {collection(c){assert.equal(c,"lancamentos_financeiros");return {where(f,o,v){assert.equal(f,"clientePlataformaId");assert.equal(o,"==");assert.equal(v,t);return wrap(db.collection(c).where(f,o,v));}};}};
  }
  const context={window:{},console};vm.createContext(context);
  vm.runInContext(js.toString(),context,{timeout:3000});
  const service=context.window.IntegroFinanceiroOperacional;
  for(const tenant of tenants){
   const base=db.collection("lancamentos_financeiros").where("clientePlataformaId","==",tenant);
   const countBefore=(await base.count().get()).data().count;
   const options={db:adapter(tenant),clientePlataformaId:tenant};
   const pending=service.listarLancamentosPorPeriodo(options);
   const [rows,summary]=await Promise.all([pending,service.calcularResumoFinanceiroPeriodo(options,pending)]);
   const countAfter=(await base.count().get()).data().count;
   assert.equal(countBefore,countAfter,"ATIVIDADE_CONCORRENTE");
   assert.equal(rows.length,countAfter,"TOTAL_LEDGER_DIVERGENTE");
   assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
   assert.ok(rows.every(x=>x.clientePlataformaId===tenant));
   assert.equal(summary.saldoCentavos,summary.totalCreditosCentavos-summary.totalDebitosCentavos);
   counters.ledgerDocuments+=rows.length;counters.aggregateMatches++;
   if(!rows.length)counters.emptyTenants++;
   const [boxes,requests]=await Promise.all([
    db.collection("caixas").where("clientePlataformaId","==",tenant).limit(1000).get(),
    db.collection("solicitacoes").where("clientePlataformaId","==",tenant).limit(2500).get()
   ]);
   if(boxes.size===1000||requests.size===2500)throw Error("LIMITE_CONFERENCIA");
   boxes.forEach(d=>{
    const b=d.data();
    if(b.excluido===true||b.ativo===false||!["ABERTO","REABERTO"].includes(String(b.status||b.statusCaixa||"").toUpperCase()))return;
    counters.activeBoxes++;
    const v=b.saldoAtualCentavos;
    if(!Number.isSafeInteger(v))counters.unknownBoxBalance++;
    else if(v<0)counters.negativeBoxes++;
   });
   requests.forEach(d=>{const r=d.data();if(r.caixaId&&!r.solicitacaoRecursoId&&["INGRESSO","GASTO","RETIRADA"].includes(String(r.tipoSolicitacao||r.tipo||"").toUpperCase()))counters.operationalRequests++;});
  }
  console.log("VALIDACAO_CAIXA_REAL",JSON.stringify({hostingVerified:true,distinctScreens:true,productionQueriesVerified:true,...counters,scope:"LEITURA_ADMIN_SEM_TESTAR_SESSAO_USUARIO"}));
 }finally{await admin.app().delete();}
}
main().catch(e=>{console.error("VALIDACAO_NAO_CONFIRMADA",typeof e.code==="number"?e.code:/^[A-Z_0-9]+$/.test(e.message)?e.message:"FALHA_DE_VERIFICACAO");process.exitCode=1;});
