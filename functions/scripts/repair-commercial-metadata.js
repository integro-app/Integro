"use strict";
// Regularização autorizada, estritamente não destrutiva. Nunca altera valores
// recebidos, saldo de venda/cliente/caixa, tenant, status ou ledger.
const crypto=require("node:crypto");
const core=require("../financial-core");
const txt=v=>String(v??"").trim(), up=v=>txt(v).toUpperCase();
const tenant=r=>txt(r?.clientePlataformaId);
const cid=r=>txt(r?.clienteOperacionalId||r?.clienteId);
const empty=v=>v===undefined||v===null||v==="";
const same=(r,t)=>!!r&&!!t&&tenant(r)===t&&(!txt(r.tenantId)||txt(r.tenantId)===t);
const active=r=>!!r&&r.ativo!==false&&r.excluido!==true&&r.cancelado!==true&&r.estornado!==true&&
 ![r.status,r.statusVenda,r.statusParcela,r.statusPagamento].some(v=>["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO","EXCLUIDA","EXCLUIDO","ANULADO_DUPLICIDADE"].includes(up(v)));
const confirmed=r=>active(r)&&["CONFIRMADO","CONFIRMADA"].includes(up(r.status||r.statusPagamento))&&(!r.syncStatus||up(r.syncStatus)==="SINCRONIZADO");
const clientMatches=(r,c)=>!!c&&cid(r)===c&&[r?.clienteId,r?.clienteOperacionalId].filter(v=>!empty(v)).every(v=>txt(v)===c);
function money(r,k,aliases){
 const found=[];
 if(!empty(r?.[k])){if(!Number.isSafeInteger(r[k])||r[k]<0)return null;found.push(r[k]);}
 for(const a of aliases){
  if(empty(r?.[a]))continue;
  if(!["number","string"].includes(typeof r[a]))return null;
  const n=Number(r[a]),c=Math.round(n*100);
  if(!Number.isSafeInteger(c)||c<0||Math.abs(n-c/100)>1e-8)return null;
  found.push(c);
 }
 return found.length&&found.every(v=>v===found[0])?found[0]:null;
}
const sum=a=>{let n=0;for(const v of a){if(v===null||!Number.isSafeInteger(n+v))return null;n+=v;}return n;};
const paid=p=>money(p,"valorCentavos",["valor","valorPago","valorRecebido"]);
const ptotal=p=>money(p,"valorCentavos",["valor","valorPrevisto","valorParcela"]);
const ppaid=p=>money(p,"valorPagoCentavos",["valorPago"]);
const collections=["clientes_integro","clientes_plataforma","clientes_operacionais","clientes","vendas","parcelas","pagamentos","caixas"];
function plan(rows){
 const patches=[],counts={salesReviewed:0,salesEligible:0,paymentLinks:0,derivedParcelBalances:0,salesBlocked:0};
 const exists=t=>rows.clientes_integro.has(t)||rows.clientes_plataforma.has(t);
 for(const [sid,s] of rows.vendas){
  if(!active(s))continue;
  counts.salesReviewed++;
  const t=tenant(s),c=cid(s);
  const cs=[rows.clientes_operacionais.get(c),rows.clientes.get(c)].filter(Boolean);
  const parts=[...rows.parcelas].filter(([,p])=>txt(p.vendaId)===sid&&active(p));
  const payments=[...rows.pagamentos].filter(([,p])=>txt(p.vendaId)===sid&&active(p));
  const total=money(s,"valorTotalVendaCentavos",["valorTotalVenda"]);
  const received=money(s,"totalPagoCentavos",["totalPago"]);
  const balance=money(s,"saldoDevedorCentavos",["saldoDevedor","saldoAtual"]);
  const valid=exists(t)&&same(s,t)&&clientMatches(s,c)&&cs.length&&cs.every(r=>same(r,t))&&
    parts.length&&parts.every(([,p])=>same(p,t)&&clientMatches(p,c))&&
    payments.every(([,p])=>same(p,t)&&clientMatches(p,c)&&confirmed(p)&&paid(p)!==null&&paid(p)>0&&same(rows.caixas.get(txt(p.caixaId)),t))&&
    total!==null&&received!==null&&balance!==null&&sum([received,balance])===total&&
    sum(parts.map(([,p])=>ptotal(p)))===total&&sum(parts.map(([,p])=>ppaid(p)))===received&&sum(payments.map(([,p])=>paid(p)))===received;
  if(!valid){counts.salesBlocked++;continue;}
  const proposals=[], assigned=new Map(), operations=new Set(), pm=new Map(parts);
  let ok=true;
  for(const [pid,p] of payments){
   const op=txt(p.operacaoId||p.idempotencyKey);
   if(op&&operations.has(op)){ok=false;break;}if(op)operations.add(op);
   let parcelId=txt(p.parcelaId);
   if(!parcelId){
    const matches=parts.filter(([id,part])=>txt(part.ultimoPagamentoId)===pid&&
      core.pagamentoIdDeterministico({tenantId:t,caixaId:txt(p.caixaId),vendaId:sid,parcelaId:id})===pid);
    const pointers=[...rows.parcelas].filter(([,part])=>txt(part.ultimoPagamentoId)===pid);
    if(matches.length!==1||pointers.length!==1){ok=false;break;}
    parcelId=matches[0][0];
    proposals.push({collection:"pagamentos",document:pid,tenant:t,patch:{parcelaId:parcelId},reason:"ID_DETERMINISTICO_E_PONTEIRO"});
   }
   if(!pm.has(parcelId)){ok=false;break;}
   const n=sum([assigned.get(parcelId)||0,paid(p)]);
   if(n===null){ok=false;break;}assigned.set(parcelId,n);
  }
  for(const [id,p] of parts){
   const value=ptotal(p),received=ppaid(p);
   if(value===null||received===null||received>value||(assigned.get(id)||0)!==received){ok=false;break;}
   if(empty(p.saldoParcelaCentavos)&&empty(p.saldoParcela)){
    // Somente campo derivado ausente; nenhum saldo existente é sobrescrito.
    proposals.push({collection:"parcelas",document:id,tenant:t,patch:{saldoParcelaCentavos:value-received,saldoParcela:(value-received)/100},reason:"SALDO_DERIVADO_CONCILIADO"});
   }else if(money(p,"saldoParcelaCentavos",["saldoParcela"])!==value-received){ok=false;break;}
  }
  if(!ok){counts.salesBlocked++;continue;}
  counts.salesEligible++;
  for(const p of proposals){patches.push(p);counts[p.collection==="pagamentos"?"paymentLinks":"derivedParcelBalances"]++;}
 }
 return {patches,counts};
}
async function execute(db,admin){
 // Uma única transação reavalia toda a evidência; consultas limitadas e sem
 // tentativa automática. Se a base mudar durante a execução, aborta.
 return db.runTransaction(async tx=>{
  const rows={};
  const snapshots=await Promise.all(collections.map(c=>tx.get(db.collection(c).limit(1001))));
  snapshots.forEach((snap,i)=>{
   if(snap.size>1000)throw new Error("LIMITE_REGULARIZACAO");
   rows[collections[i]]=new Map(snap.docs.map(d=>[d.id,d.data()]));
  });
  const {patches,counts}=plan(rows);
  if(patches.length>200)throw new Error("LIMITE_ALTERACOES");
  for(const p of patches){
   const original=rows[p.collection].get(p.document);
   if(!Object.keys(p.patch).every(k=>empty(original[k])))throw new Error("CAMPO_JA_EXISTE");
   const logId="regularizacao_comercial_"+crypto.createHash("sha256").update(JSON.stringify([p.collection,p.document,p.reason])).digest("hex");
   tx.update(db.collection(p.collection).doc(p.document),p.patch);
   tx.create(db.collection("logs").doc(logId),{
    tipoAcao:"REGULARIZACAO_METADADO_COMPROVADO",clientePlataformaId:p.tenant,
    colecao:p.collection,documentoId:p.document,motivo:p.reason,
    antes:Object.fromEntries(Object.keys(p.patch).map(k=>[k,{existia:Object.hasOwn(original,k),valor:original[k]??null}])),
    depois:p.patch,criadoEm:admin.firestore.FieldValue.serverTimestamp()
   });
  }
  return {...counts,documentsUpdated:patches.length,auditLogsCreated:patches.length};
 },{maxAttempts:1});
}
async function main(){
 if(process.env.INTEGRO_REPAIR_PROJECT!=="integro-novo"||process.env.INTEGRO_REPAIR_MODE!=="APLICAR_SOMENTE_CAMPOS_AUSENTES")throw new Error("AUTORIZACAO_INSUFICIENTE");
 const admin=require("firebase-admin");
 admin.initializeApp({projectId:"integro-novo"});
 try{const result=await execute(admin.firestore(),admin);console.log(JSON.stringify(result));}
 finally{await admin.app().delete();}
}
if(require.main===module)main().catch(()=>{console.error("REGULARIZACAO_ABORTADA_SEM_CONFIRMACAO_DE_GRAVACAO");process.exitCode=1;});
module.exports={plan,execute};
