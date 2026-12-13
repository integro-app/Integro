"use strict";
// Reset autorizado exclusivamente dos dados financeiros de teste. Não apaga
// clientes, Auth, empresas, equipes, cargos, permissões nem configurações.
const crypto=require("node:crypto");
const {isDeepStrictEqual}=require("node:util");
const PROJECT="integro-novo", RESET="reset_financeiro_teste_20261213";
const BACKUP="backups_reset_operacional";
const DELETE_ROOTS=["vendas","parcelas","pagamentos","caixas","fechamentos_caixa","historicoCobrancas","controle_caixas","historico_fechamentos_caixa","reaberturas_caixa","tratamentos_divergencia_caixa","historico_estados_caixa","movCaixa","movcaixa","lancamentos_financeiros"];
const CLIENTS=["clientes_operacionais","clientes"];
const PRESERVED=["usuarios","equipes","cargos","clientes_plataforma","clientes_integro","permissoes_cargo","categoriasMovimentacao"];
const SCAN=[...DELETE_ROOTS,...CLIENTS,...PRESERVED,"solicitacoes","notificacoes"];
const txt=v=>String(v??"").trim(), up=v=>txt(v).toUpperCase();
const numeric=["saldoDevedorCentavos","saldoDevedor","saldoAtualCentavos","saldoAtual","saldo","valorEmAberto","valorEmAbertoCentavos","totalPagoCentavos","totalPago","totalVendas","vendasRealizadas","ultimaVendaValorCentavos","ultimaVendaValor","ultimoValorEmprestadoCentavos","ultimoValorEmprestado","diasAtrasoAtual","vendaComSaldoAutorizadaValorCentavos","vendaComSaldoAutorizadaAteMs"];
const strings=["vendaAtivaId","ultimaVendaId","vendaComSaldoAutorizadaParaUid","vendaComSaldoAutorizacaoSolicitacaoId"];
const bools=["possuiVendaAtiva","possuiHistoricoVenda","vendaComSaldoAutorizada","inadimplente"];
const arrays=["vendasIds","historicoVendas"];
const financialTypes=new Set(["VENDA_COM_SALDO_ATIVO","REVISAO_VENDA_COM_PAGAMENTO","GASTO","DESPESA","INGRESSO","RETIRADA","RETIRO","RECOLHIMENTO","RECOLHIDO","AJUSTE","REGULARIZACAO","ESTORNO"]);
const enterprise=r=>up(r.origemModulo).includes("FINANCEIRO_EMPRESARIAL")||!!r.solicitacaoRecursoId;
function clientPatch(r,hasSale){
 const patch={};
 const set=(k,v)=>{if(!isDeepStrictEqual(r[k],v))patch[k]=v;};
 const financialHistory=hasSale||r.possuiVendaAtiva===true||r.possuiHistoricoVenda===true||strings.some(k=>txt(r[k]))||["saldoDevedorCentavos","saldoDevedor","saldoAtual","saldo","valorEmAberto","totalVendas","vendasRealizadas"].some(k=>Number(r[k]||0)!==0);
 for(const k of numeric)if(Object.hasOwn(r,k))set(k,0);
 for(const k of strings)if(Object.hasOwn(r,k))set(k,"");
 for(const k of bools)if(Object.hasOwn(r,k))set(k,false);
 for(const k of arrays)if(Object.hasOwn(r,k))set(k,[]);
 if(Object.hasOwn(r,"vendaComSaldoAutorizacaoCondicoes"))set("vendaComSaldoAutorizacaoCondicoes",{});
 if(financialHistory){
  for(const k of ["saldoDevedorCentavos","saldoDevedor","saldo","possuiVendaAtiva","vendaAtivaId"])set(k,k==="possuiVendaAtiva"?false:k==="vendaAtivaId"?"":0);
  // Não altera statusAtendimento, lead, vendedor, equipe ou dados cadastrais.
  for(const k of ["status","statusCliente"])if(["ATIVO","ATIVA","QUITADO","QUITADA","EM ATRASO","EM DIA","INADIMPLENTE","ADIANTADO"].includes(up(r[k])))set(k,"INATIVO");
 }
 return patch;
}
function plan(rows){
 const by=(c)=>rows[c]||new Map();
 const removes=[],updates=[],counts={};
 const saleIds=new Set(by("vendas").keys()),boxIds=new Set(by("caixas").keys());
 const salesClients=new Set([...by("vendas").values()].flatMap(r=>[r.clienteId,r.clienteOperacionalId,r.clienteLegadoId].map(txt).filter(Boolean)));
 const add=(c,id)=>{removes.push({collection:c,id});counts[c]=(counts[c]||0)+1;};
 for(const c of DELETE_ROOTS)for(const [id,r] of by(c)){
  // Ponte com o Financeiro Empresarial exige reset contábil próprio.
  if(c==="lancamentos_financeiros"&&enterprise(r))throw new Error("PONTE_EMPRESARIAL_PRESENTE");
  add(c,id);
 }
 const req=new Set();
 for(const [id,r] of by("solicitacoes")){
  const related=financialTypes.has(up(r.tipo||r.tipoSolicitacao||r.tipoMovimentacao))||saleIds.has(txt(r.vendaId))||boxIds.has(txt(r.caixaId||r.idCaixa));
  if(!related)continue;
  if(enterprise(r))throw new Error("PONTE_EMPRESARIAL_PRESENTE");
  add("solicitacoes",id);req.add(id);
 }
 for(const [id,r] of by("notificacoes")){
  const origin=up(r.origemModulo),entity=txt(r.entidadeId);
  if(!enterprise(r)&&(["VENDAS","MOVIMENTACOES","CAIXAS","COBRANCAS"].includes(origin)||req.has(txt(r.solicitacaoId))||req.has(entity)||saleIds.has(txt(r.vendaId))||boxIds.has(txt(r.caixaId))))add("notificacoes",id);
 }
 for(const c of CLIENTS)for(const [id,r] of by(c)){
  const patch=clientPatch(r,[id,r.clienteOperacionalId,r.clienteLegadoId].some(k=>salesClients.has(txt(k))));
  if(Object.keys(patch).length)updates.push({collection:c,id,patch});
 }
 return {removes,updates,counts};
}
async function limited(items,fn,n=24){
 const out=new Array(items.length);let cursor=0;
 await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(cursor<items.length){const i=cursor++;out[i]=await fn(items[i]);}}));
 return out;
}
async function scan(db){
 const snaps={},rows={};
 await limited(SCAN,async c=>{
  const s=await db.collection(c).limit(2001).get();
  if(s.size>2000)throw new Error("LIMITE_COLECAO");
  snaps[c]=new Map(s.docs.map(d=>[d.id,d]));
  rows[c]=new Map(s.docs.map(d=>[d.id,d.data()]));
 },8);
 return {snaps,rows};
}
async function children(snapshot,depth=0){
 if(depth>5)throw new Error("SUBCOLECAO_PROFUNDA");
 const groups=await snapshot.ref.listCollections(),out=[];
 for(const col of groups){
  const s=await col.limit(2001).get();
  if(s.size>2000)throw new Error("LIMITE_SUBCOLECAO");
  for(const doc of s.docs){out.push(...await children(doc,depth+1),doc);}
 }
 return out;
}
const hash=v=>crypto.createHash("sha256").update(v).digest("hex");
const equalTime=(a,b)=>a?.updateTime?.isEqual(b?.updateTime)===true;
async function execute(db,admin){
 const manifest=db.collection(BACKUP).doc(RESET),entries=manifest.collection("documentos");
 if((await manifest.get()).exists)throw new Error("RESET_JA_INICIADO_NAO_REEXECUTAR");
 let phase="PLANEJAMENTO",applied=0;
 const before=await scan(db),p=plan(before.rows);
 const deleteDocs=p.removes.map(x=>before.snaps[x.collection].get(x.id));
 const sub=await limited(deleteDocs,children);
 const del=deleteDocs.flatMap((d,i)=>[...sub[i],d]);
 const changes=[...del.map(d=>({doc:d,op:"DELETE"})),...p.updates.map(x=>({doc:before.snaps[x.collection].get(x.id),op:"UPDATE",patch:x.patch}))];
 if(changes.length>1800)throw new Error("LIMITE_RESET");
 const preserved=Object.fromEntries([...CLIENTS,...PRESERVED].map(c=>[c,before.snaps[c].size]));
 await manifest.create({estado:"BACKUP_EM_PREPARACAO",projeto:PROJECT,total:changes.length,porColecao:p.counts,preservados:preserved,criadoEm:admin.firestore.FieldValue.serverTimestamp()});
 try{
  phase="BACKUP";
  // Backup nativo no Firestore, inacessível ao app pelas Rules deny-all.
  // Não utilizar artefato de GitHub: repositório público.
  for(let i=0;i<changes.length;i+=180){
   const b=db.batch();
   for(const x of changes.slice(i,i+180)){
    b.create(entries.doc(hash(x.doc.ref.path)),{path:x.doc.ref.path,operacao:x.op,data:x.doc.data(),updateTime:x.doc.updateTime,patch:x.patch||{}});
   }
   await b.commit();
  }
  const backed=await entries.get();
  if(backed.size!==changes.length)throw new Error("BACKUP_INCOMPLETO");
  const bm=new Map(backed.docs.map(d=>[d.data().path,d.data()]));
  for(const x of changes){const saved=bm.get(x.doc.ref.path);
   if(!saved||saved.operacao!==x.op||!isDeepStrictEqual(saved.data,x.doc.data())||!saved.updateTime.isEqual(x.doc.updateTime)||!isDeepStrictEqual(saved.patch,x.patch||{}))throw new Error("BACKUP_NAO_CONFERE");
  }
  await manifest.update({estado:"BACKUP_VERIFICADO",backupVerificadoEm:admin.firestore.FieldValue.serverTimestamp()});
  phase="PRECONDICOES";
  const fresh=await scan(db);
  // Toda a fotografia de operações deve permanecer igual desde o backup.
  for(const c of SCAN){const a=before.snaps[c],b=fresh.snaps[c];
   if(a.size!==b.size||[...a].some(([id,doc])=>!equalTime(doc,b.get(id))))throw new Error("ATIVIDADE_CONCORRENTE_ANTES_DO_RESET");
  }
  phase="APLICANDO";
  await manifest.update({estado:phase});
  for(let i=0;i<changes.length;i+=300){
   const group=changes.slice(i,i+300),b=db.batch();
   for(const x of group){
    const pre={lastUpdateTime:x.doc.updateTime};
    if(x.op==="DELETE")b.delete(x.doc.ref,pre);
    else b.update(x.doc.ref,x.patch,pre);
   }
   // O checkpoint é atômico com a respectiva parte.
   b.update(manifest,{aplicados:applied+group.length});
   await b.commit();applied+=group.length;
  }
  phase="VERIFICANDO";
  const after=await scan(db),remaining=plan(after.rows);
  for(const c of [...CLIENTS,...PRESERVED])if(after.snaps[c].size!==preserved[c]||[...before.snaps[c].keys()].some(id=>!after.snaps[c].has(id)))throw new Error("CADASTRO_DIVERGIU");
  for(const x of changes.filter(x=>x.op==="UPDATE")){
   const [c,id]=x.doc.ref.path.split("/"),now=after.rows[c].get(id);
   for(const [k,v] of Object.entries(x.patch))if(!isDeepStrictEqual(now[k],v))throw new Error("SALDO_NAO_ZERADO");
   for(const [k,v] of Object.entries(x.doc.data()))if(!Object.hasOwn(x.patch,k)&&!isDeepStrictEqual(now[k],v))throw new Error("CAMPO_PRESERVADO_DIVERGIU");
  }
  for(const c of PRESERVED)for(const [id,doc] of before.snaps[c])if(!equalTime(doc,after.snaps[c].get(id)))throw new Error("ESTRUTURA_DIVERGIU");
  if(remaining.removes.length||remaining.updates.length)throw new Error("DADOS_FINANCEIROS_REMANESCENTES");
  // Os filhos também foram removidos. Confere referências explícitas do plano.
  const verify=await limited(del,async d=>(await d.ref.get()).exists);
  if(verify.some(Boolean))throw new Error("DOCUMENTO_REMANESCENTE");
  const result={backupVerified:true,deleted:del.length,updatedClients:p.updates.length,deletedByCollection:p.counts,preserved,remaining:0};
  await manifest.update({estado:"CONCLUIDO",resultado:result,concluidoEm:admin.firestore.FieldValue.serverTimestamp()});
  await db.collection("logs").doc(RESET).create({tipoAcao:"RESET_FINANCEIRO_TESTE_AUTORIZADO",projeto:PROJECT,backupId:RESET,...result,criadoEm:admin.firestore.FieldValue.serverTimestamp()});
  return result;
 }catch(error){
  await manifest.update({estado:"INTERROMPIDO",fase:phase,aplicados:applied,codigo:/^[A-Z_]+$/.test(error.message)?error.message:"ERRO_OPERACIONAL"}).catch(()=>{});
  throw Object.assign(new Error("RESET_INTERROMPIDO"),{phase,applied,code:/^[A-Z_]+$/.test(error.message)?error.message:"ERRO_OPERACIONAL"});
 }
}
async function main(){
 if(process.env.RESET_PROJECT!==PROJECT||process.env.RESET_CONFIRM!=="APAGAR_SOMENTE_FINANCEIRO_TESTE_PRESERVAR_CADASTROS")throw new Error("AUTORIZACAO_AUSENTE");
 const admin=require("firebase-admin");admin.initializeApp({projectId:PROJECT});
 try{console.log("RESULTADO_RESET",JSON.stringify(await execute(admin.firestore(),admin)));}
 finally{await admin.app().delete();}
}
if(require.main===module)main().catch(e=>{console.error("RESET_NAO_CONFIRMADO",JSON.stringify({phase:e.phase||"PREPARACAO",applied:e.applied??0,code:e.code||(/^[A-Z_]+$/.test(e.message)?e.message:"ERRO_OPERACIONAL")}));process.exitCode=1;});
module.exports={plan,clientPatch,execute};
