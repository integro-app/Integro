"use strict";
// Diagnóstico aritmético, não altera registros nem publica valores ou identificadores.
const txt=v=>String(v??"").trim(), upper=v=>txt(v).toUpperCase();
const tenant=r=>txt(r?.clientePlataformaId);
const key=(t,k)=>JSON.stringify([t,k]);
const inactive=r=>r.ativo===false||r.excluido===true||r.cancelado===true||r.estornado===true||
  [r.status,r.statusVenda,r.statusParcela,r.statusPagamento,r.statusLancamento].some(s=>["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA","EXCLUIDO","EXCLUIDA","ANULADO_DUPLICIDADE"].includes(upper(s)));
const knownSales=new Set(["ATIVA","ATIVO","EM DIA","ADIANTADO","EM ATRASO","ATRASO GRAVE","VENCIDA","QUITADO","QUITADA","PARCIAL"]);
const cents=(r,k,aliases=[])=>{
  if(r?.[k]!==undefined&&r[k]!==null) return Number.isSafeInteger(r[k])&&r[k]>=0?r[k]:null;
  for(const a of aliases){
    if(r?.[a]===undefined||r[a]===null||r[a]==="")continue;
    if(typeof r[a]!=="number"&&typeof r[a]!=="string")return null;
    const n=Number(r[a]),v=Math.round(n*100);
    return Number.isSafeInteger(v)&&v>=0&&Math.abs(n-v/100)<1e-8?v:null;
  }
  return null;
};
const sum=values=>{let n=0;for(const v of values){if(v===null||!Number.isSafeInteger(n+v))return null;n+=v;}return n;};
const pv=r=>cents(r,"valorCentavos",["valorRecebido","valorPago","valor"]);
const saleTotal=r=>cents(r,"valorTotalVendaCentavos",["valorTotalVenda"]);
const salePaid=r=>cents(r,"totalPagoCentavos",["totalPago"]);
const saleBalance=r=>cents(r,"saldoDevedorCentavos",["saldoDevedor","saldoAtual"]);
const parcelPaid=r=>cents(r,"valorPagoCentavos",["valorPago"]);
const parcelTotal=r=>cents(r,"valorCentavos",["valor","valorPrevisto","valorParcela"]);
const confirmed=r=>["CONFIRMADO","CONFIRMADA"].includes(upper(r.status||r.statusPagamento))&&(!r.syncStatus||upper(r.syncStatus)==="SINCRONIZADO");
const cid=r=>txt(r.clienteOperacionalId||r.clienteId);
// Localiza a causa sem publicar IDs ou valores de contratos individuais.
function diagnoseReceipts(rows){
  const results={}, add=k=>results[k]=(results[k]||0)+1;
  const candidates=[];
  for(const [id,s] of rows.vendas||[]){
    if(inactive(s)||!knownSales.has(upper(s.statusVenda||s.status))||!tenant(s))continue;
    const t=tenant(s), all=[...(rows.pagamentos||[])].filter(([,p])=>txt(p.vendaId)===id);
    const valid=all.filter(([,p])=>!inactive(p)&&tenant(p)===t&&confirmed(p)&&cid(p)===cid(s)&&(!txt(p.tenantId)||txt(p.tenantId)===t));
    const stored=salePaid(s), payments=sum(valid.map(([,p])=>pv(p)));
    if(stored===null||payments===null||stored===payments)continue;
    // This diagnosis is deliberately wider than the certified reconciliation.
    const parts=[...(rows.parcelas||[])].filter(([,p])=>!inactive(p)&&tenant(p)===t&&txt(p.vendaId)===id&&cid(p)===cid(s));
    const partTotal=parts.length?sum(parts.map(([,p])=>parcelPaid(p))):null;
    const ledgers=[...(rows.lancamentos_financeiros||[])].filter(([,l])=>tenant(l)===t&&upper(l.tipoLancamento)==="PAGAMENTO"&&upper(l.statusLancamento)==="CONFIRMADO"&&upper(l.natureza)==="CREDITO"&&!inactive(l)&&txt(l.metadados?.vendaId)===id);
    const ledgerSum=ledgers.length?sum(ledgers.map(([,l])=>cents(l,"valorCentavos",["valor"]))):null;
    const missing=all.filter(([,p])=>!tenant(p)&&!inactive(p)&&confirmed(p)&&cid(p)===cid(s));
    const other=all.filter(([,p])=>tenant(p)&&tenant(p)!==t);
    const invalid=all.filter(([,p])=>tenant(p)===t&&(inactive(p)||!confirmed(p)||cid(p)!==cid(s)));
    const aliases=valid.filter(([,p])=>["valorRecebido","valorPago","valor"].some(a=>p[a]!=null&&cents({[a]:p[a]},"unused",[a])!==pv(p)));
    add("VENDAS_COM_DIFERENCA");
    add(stored>payments?"TOTAL_GRAVADO_MAIOR":"TOTAL_GRAVADO_MENOR");
    add(partTotal===null?"PARCELAS_NAO_VERIFICAVEIS":partTotal===stored?"PARCELAS_COINCIDEM_COM_TOTAL_GRAVADO":partTotal===payments?"PARCELAS_COINCIDEM_COM_PAGAMENTOS":"PARCELAS_DIVERGEM_DE_AMBOS");
    add(ledgerSum===null?"LEDGER_NAO_VERIFICAVEL":ledgerSum===stored?"LEDGER_COINCIDE_COM_TOTAL_GRAVADO":ledgerSum===payments?"LEDGER_COINCIDE_COM_PAGAMENTOS":"LEDGER_DIVERGE_DE_AMBOS");
    if(missing.length)add("PAGAMENTOS_SEM_TENANT_PRESENTES");
    if(other.length)add("PAGAMENTOS_OUTRO_TENANT_PRESENTES");
    if(invalid.length)add("PAGAMENTOS_EXCLUIDOS_OU_INVALIDOS_PRESENTES");
    if(aliases.length)add("ALIASES_VALOR_DIVERGENTES");
    if(missing.length&&sum([payments,...missing.map(([,p])=>pv(p))])===stored)add("DIFERENCA_COINCIDE_COM_PAGAMENTOS_SEM_TENANT");
    // A missing tenant is only a review candidate with independently persisted
    // payment ID, ledger, parcel, client and cash box; never infer from difference.
    for(const [pid,p] of missing){
      const parcel=rows.parcelas?.get(txt(p.parcelaId)),box=rows.caixas?.get(txt(p.caixaId));
      const clients=["clientes_operacionais","clientes"].map(c=>rows[c]?.get(cid(s))).filter(Boolean);
      const links=ledgers.filter(([,l])=>txt(l.origemId)===pid);
      if(links.length===1&&parcel&&box&&clients.length&&[parcel,box,...clients].every(r=>tenant(r)===t&&(!txt(r.tenantId)||txt(r.tenantId)===t))&&txt(parcel.vendaId)===id&&cid(parcel)===cid(s)&&(!txt(p.tenantId)||txt(p.tenantId)===t)&&txt(links[0][1].metadados?.parcelaId)===txt(p.parcelaId)&&txt(links[0][1].caixaId)===txt(p.caixaId)&&pv(p)>0&&cents(links[0][1],"valorCentavos",["valor"])===pv(p)){
        candidates.push({document:pid,tenant:t});
      }
    }
  }
  return {results,candidateDocuments:candidates.length,writes:0};
}
function reconcile(rows){
  const groups={}, bySale=new Map(), byParcel=new Map(), salesByClient=new Map(), partsBySale=new Map(), ledgerByBox=new Map(), tenants=new Set();
  const add=(map,k,v)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(v);};
  const get=(map,k)=>map.get(k)||[];
  const record=(category,result)=>{groups[category]??={};groups[category][result]=(groups[category][result]||0)+1;};
  const check=(category,a,b)=>record(category,a===null||b===null?"NAO_VERIFICAVEL":a===b?"COINCIDE":"DIVERGENTE");
  const exists=t=>Boolean(t&&(rows.clientes_integro?.has(t)||rows.clientes_plataforma?.has(t)));
  const owned=r=>exists(tenant(r))&&(!txt(r.tenantId)||txt(r.tenantId)===tenant(r));
  const scoped=(r,t)=>r&&owned(r)&&tenant(r)===t;
  for(const [,p] of rows.pagamentos||[]){
    if(inactive(p))continue;
    add(bySale,key(tenant(p),txt(p.vendaId)),p);
    if(txt(p.parcelaId))add(byParcel,key(tenant(p),txt(p.parcelaId)),p);
    record("pagamentos",owned(p)&&confirmed(p)&&pv(p)!==null&&pv(p)>0&&scoped(rows.vendas?.get(txt(p.vendaId)),tenant(p))&&scoped(rows.parcelas?.get(txt(p.parcelaId)),tenant(p))&&txt(rows.parcelas.get(txt(p.parcelaId)).vendaId)===txt(p.vendaId)&&cid(p)&&cid(p)===cid(rows.vendas.get(txt(p.vendaId)))&&cid(p)===cid(rows.parcelas.get(txt(p.parcelaId)))?"VINCULO_E_VALOR_PRESENTES":"NAO_VERIFICAVEL");
  }
  for(const [id,p] of rows.parcelas||[]){
    if(inactive(p))continue;
    add(partsBySale,key(tenant(p),txt(p.vendaId)),p);
    const ps=get(byParcel,key(tenant(p),id));
    const sale=rows.vendas?.get(txt(p.vendaId));
    const missing=get(bySale,key(tenant(p),txt(p.vendaId))).some(p=>!txt(p.parcelaId));
    check("parcelas_baixas",owned(p)&&scoped(sale,tenant(p))&&cid(p)&&cid(p)===cid(sale)&&!missing&&ps.every(q=>confirmed(q)&&txt(q.vendaId)===txt(p.vendaId)&&cid(q)===cid(p))?sum(ps.map(pv)):null,parcelPaid(p));
    const total=parcelTotal(p),paid=parcelPaid(p),balance=cents(p,"saldoParcelaCentavos",["saldoParcela"]);
    check("parcelas_equacao",sum([paid,balance]),total);
  }
  for(const [id,s] of rows.vendas||[]){
    if(inactive(s))continue;
    const t=tenant(s);if(owned(s))tenants.add(t);
    add(salesByClient,key(t,cid(s)),s);
    const valid=owned(s)&&knownSales.has(upper(s.statusVenda||s.status));
    const total=saleTotal(s),paid=salePaid(s),balance=saleBalance(s);
    check("vendas_equacao",valid?sum([paid,balance]):null,total);
    const ps=get(bySale,key(t,id)),parts=get(partsBySale,key(t,id));
    const client=rows.clientes_operacionais?.get(cid(s))||rows.clientes?.get(cid(s));
    const links=valid&&scoped(client,t)&&ps.every(p=>owned(p)&&confirmed(p)&&cid(p)===cid(s));
    check("vendas_recebimentos",links?sum(ps.map(pv)):null,paid);
    check("vendas_parcelas",valid&&parts.length&&parts.every(p=>owned(p)&&cid(p)===cid(s))?sum(parts.map(parcelTotal)):null,total);
  }
  for(const [id,c] of rows.clientes_operacionais||[]){
    if(inactive(c))continue;
    const t=tenant(c),ss=get(salesByClient,key(t,id));
    const legacy=txt(c.clienteLegadoId);
    const ambiguous=legacy&&legacy!==id&&get(salesByClient,key(t,legacy)).length;
    check("clientes_carteira",owned(c)&&!ambiguous&&ss.every(s=>knownSales.has(upper(s.statusVenda||s.status)))?sum(ss.map(saleBalance)):null,cents(c,"saldoDevedorCentavos",["saldoDevedor","saldoAtual","saldo"]));
  }
  for(const [,l] of rows.lancamentos_financeiros||[])if(!inactive(l))add(ledgerByBox,key(tenant(l),txt(l.caixaId)),l);
  for(const [id,b] of rows.caixas||[]){
    if(inactive(b))continue;
    const ls=get(ledgerByBox,key(tenant(b),id));
    let expected=cents(b,"saldoInicialCentavos",["saldoInicial","valorInicial","caixaInicial"]);
    // A comparação usa o ledger disponível, não certifica sua completude.
    if(!owned(b)||!ls.length)expected=null;
    for(const l of ls){
      if(upper(l.tipoLancamento)==="DIVERGENCIA_ACEITA")continue;
      const v=cents(l,"valorCentavos",["valor"]),n=upper(l.natureza);
      if(expected===null||v===null||!owned(l)||upper(l.statusLancamento)!=="CONFIRMADO"||!["CREDITO","DEBITO"].includes(n)||upper(l.tipoLancamento)==="ESTORNO"){expected=null;break;}
      expected+=n==="CREDITO"?v:-v;
      if(!Number.isSafeInteger(expected)){expected=null;break;}
    }
    check("caixas_ledger_disponivel",expected,cents(b,"saldoAtualCentavos",["saldoAtual","valorAtual","caixaAtual"]));
  }
  return {groups,tenantsWithSales:tenants.size,scope:"COMPARACAO_ARITMETICA_SEM_CERTIFICAR_COMPLETUDE",writes:0};
}
module.exports={reconcile,diagnoseReceipts};
