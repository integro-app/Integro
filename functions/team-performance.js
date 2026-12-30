"use strict";
const { hojeSP, normalizarStatus, texto } = require("./financial-core");
const { criarMetas } = require("./team-goals");
const { exigirEmpresaOperacional } = require("./company-access");

const METRICS = {
  vendas:"VENDA", recebido:"PAGAMENTO", gastos:"GASTO", ingressos:"INGRESSO", recolhimentos:"RECOLHIMENTO", retiradas:"RETIRADA"
};
const natureOf = type => ["PAGAMENTO","INGRESSO"].includes(type)?"CREDITO":"DEBITO";
const names = [...Object.keys(METRICS),"inadimplencia","recuperacao"];
const id = v => typeof v === "string" && v.length <= 128 && /^[A-Za-z0-9_-]+$/.test(v) ? v : "";
const day = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v+"T00:00:00Z")) && new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const prior = v => new Date(Date.parse(v+"T00:00:00Z")-86400000).toISOString().slice(0,10);
const cents = v => Number.isSafeInteger(v) && v>=0;
const tenantOf = v => texto(v?.clientePlataformaId);
const active = v => v && v.excluido !== true && v.ativo !== false;
const values = () => Object.fromEntries(names.map(n=>[n,0]));
const normalized = v=>normalizarStatus(v).replace(/\s+/g,"_");
const roles = ["MASTER_GLOBAL","USUARIO_INTEGRO","MASTER_LOCAL","GERENTE","SUPERVISOR","VENDEDOR","FINANCEIRO","AUDITOR","CAPTADOR","ADMINISTRATIVO"];
const roleOf = p => [p.tipoUsuario,p.perfil,p.cargoChave,p.cargoNome,p.cargo].map(normalized).find(v=>roles.includes(v));
const scopes = p => [...new Set([...(Array.isArray(p.equipesIds)?p.equipesIds:[]),...(Array.isArray(p.equipeIds)?p.equipeIds:[]),p.equipeId].map(id).filter(Boolean))];

function add(row,key,value) {
  if (row[key]===null || !cents(value) || !Number.isSafeInteger(row[key]+value)) row[key]=null;
  else row[key]+=value;
}

// Um registro por lançamento confirmado, nunca somar caixa, carteira, vendas
// e pagamentos novamente. Recuperação tem fonte própria e não é recebimento comum.
function aggregate({team,tenant,dates,boxes,ledger,cases,receipts,recoveryComplete=true}) {
  const summary = Object.fromEntries(dates.map(d=>[d,{...values(),caixas:0,caixasFechados:0,inadimplentes:0,registros:0}]));
  const matched = new Map();
  for (const b of boxes) {
    if (tenantOf(b)!==tenant || b.equipeId!==team || !summary[b.dataOperacional] || b.excluido===true || ["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA"].includes(normalized(b.status))) continue;
    if(matched.has(b.id))continue;
    matched.set(b.id,b);
    summary[b.dataOperacional].caixas++;
    if(normalized(b.status)==="FECHADO")summary[b.dataOperacional].caixasFechados++;
  }
  const seen = new Set();
  for (const l of ledger) {
    const b=matched.get(l.caixaId), target=summary[l.dataOperacional];
    if (!target || tenantOf(l)!==tenant || l.equipeId!==team || !active(l) || normalized(l.statusLancamento)!=="CONFIRMADO" || seen.has(l.id)) continue;
    const type=normalized(l.tipoLancamento),canonical=({DESPESA:"GASTO",RECOLHIDO:"RECOLHIMENTO",RETIRO:"RETIRADA"})[type]||type;
    const key=Object.keys(METRICS).find(k=>METRICS[k]===canonical);
    if(!key)continue;
    // Uma transferência/estorno de outro módulo não representa venda ou recebimento comum.
    if(l.origem==="RECUPERACAO_CREDITO")continue;
    seen.add(l.id);
    if (normalized(l.natureza)!==natureOf(canonical) || !cents(l.valorCentavos) || l.valorCentavos===0 || !b || b.dataOperacional!==l.dataOperacional || (b.vendedorAuthUid && l.vendedorAuthUid && b.vendedorAuthUid!==l.vendedorAuthUid)) { target[key]=null;continue; }
    add(target,key,l.valorCentavos);target.registros++;
  }
  const caseIds = new Set(), caseById = new Map();
  for(const c of cases) {
    if(tenantOf(c)!==tenant || c.equipeOrigemId!==team || caseById.has(c.id))continue;
    caseById.set(c.id,c);
    const row = summary[c.diaEncaminhamento];
    if(!row || caseIds.has(c.id))continue;
    caseIds.add(c.id);
    // Mesma fonte canônica da jornada: antes do primeiro acordo o saldo do
    // encaminhamento está em saldoDevedorCentavos; após acordo, preservar original.
    add(row,"inadimplencia",c.saldoOriginalCentavos??c.saldoDevedorCentavos);row.inadimplentes++;
  }
  const seenReceipt = new Set();
  for(const r of receipts) {
    if(tenantOf(r)!==tenant || !caseById.has(r.casoId) || !summary[r.dia])continue;
    const key=r.casoId+"/"+r.id;
    if(seenReceipt.has(key))continue;
    seenReceipt.add(key);
    // Estornos anulam o recebimento anterior na visão líquida dos dias.
    if(r.estornado===true)continue;
    if(r.estornado!==false) { summary[r.dia].recuperacao=null;continue; }
    add(summary[r.dia],"recuperacao",r.valorCentavos);
  }
  for(const r of Object.values(summary)) {
    if(!recoveryComplete)r.recuperacao=null;
    // Um dia sem caixa não comprova produtividade zero: excluir do ranking operacional.
    if(r.caixas===0) for(const k of Object.keys(METRICS))r[k]=null;
  }
  return summary;
}

function criarGestaoEquipes({db,functions,diaAtual=hojeSP}) {
  const fail=(code,message)=>{throw new functions.https.HttpsError(code,message);};
  const metas=criarMetas({db,functions,diaAtual});
  const MAX=3500, CASES=200, MAX_TEAMS=100;
  const read=async(query,limit,label)=>{
    const result=await query.limit(limit+1).get();
    if(result.docs.length>limit)fail("resource-exhausted",label+" excede o limite seguro de consulta.");
    return result.docs.map(doc=>({...doc.data(),id:doc.id}));
  };
  // Limite por conjunto, e não por equipe: reservar somente o orçamento
  // restante de documentos, mais um sentinela, antes de cada consulta.
  const readAcross=async(queries,limit,label)=>{
    const rows=[];
    for(const query of queries)rows.push(...await read(query,limit-rows.length,label));
    return rows;
  };
  const qTenant=(name,tenant)=>db.collection(name).where("clientePlataformaId","==",tenant);
  return async function executar(data,ctx) {
    const uid=id(ctx?.auth?.uid);
    if(!uid)fail("unauthenticated","Entre novamente no Íntegro.");
    const profile=(await db.collection("usuarios").doc(uid).get()).data();
    const role=profile&&roleOf(profile), tenant=profile&&id(tenantOf(profile));
    if(!profile || profile.authUid!==uid || profile.acessoLiberado!==true || !active(profile) ||
       profile.empresaBloqueada===true || !tenant || !["MASTER_LOCAL","GERENTE","SUPERVISOR"].includes(role) ||
       ["INATIVO","BLOQUEADO","SUSPENSO"].includes(normalized(profile.status)))
      fail("permission-denied","Perfil sem permissão para consultar desempenho.");
    await exigirEmpresaOperacional({db,functions,usuario:profile,tenantId:tenant});
    if(typeof data?.acao==="string"&&data.acao.startsWith("METAS_"))return metas(data,{uid,profile,role,tenant,allowed:scopes(profile)});
    if(data?.acao!=="CONSULTAR" || Object.keys(data).some(k=>!["acao","dia","compararCom"].includes(k)))fail("invalid-argument","Informe somente as duas datas de comparação.");
    const today=diaAtual(), selected=data.dia||today;
    if(!day(selected))fail("invalid-argument","Selecione uma data válida.");
    const reference=data.compararCom||prior(selected);
    if(!day(selected)||!day(reference)||selected>today||reference>=selected)fail("invalid-argument","Selecione uma data válida e uma comparação anterior.");
    const dates=[selected,reference], allowed=scopes(profile);
    if(role==="SUPERVISOR"&&!allowed.length)return {hoje:today,dia:selected,compararCom:reference,equipes:[]};
    if(allowed.length>MAX_TEAMS)fail("resource-exhausted","Escopo de equipes excede o limite seguro.");
    const restrict=role==="SUPERVISOR" || (role==="GERENTE"&&allowed.length>0);
    let teams;
    if(restrict) {
      const result=await Promise.all(allowed.map(t=>db.collection("equipes").doc(t).get()));
      teams=result.filter(d=>d.exists).map(d=>({...d.data(),id:d.id})).filter(t=>tenantOf(t)===tenant);
    } else teams=await read(qTenant("equipes",tenant),MAX_TEAMS,"Quantidade de equipes");
    teams=teams.filter(t=>id(t.id)&&tenantOf(t)===tenant&&t.excluido!==true);
    if(!teams.length)return {hoje:today,dia:selected,compararCom:reference,equipes:[]};
    const allowedIds=new Set(teams.map(t=>t.id));
    // Firestore somente lê dados da empresa e, para supervisor/gerente vinculado,
    // das equipes autorizadas. Nenhum documento de sessão ou cliente vai à UI.
    async function scopedDay(name,field,d,teamField="equipeId") {
      const base=qTenant(name,tenant).where(field,"==",d);
      if(!restrict)return read(base,MAX,name);
      return readAcross(teams.map(t=>base.where(teamField,"==",t.id)),MAX,name);
    }
    const [boxDays,ledgerDays,caseDays]=await Promise.all([
      Promise.all(dates.map(d=>scopedDay("caixas","dataOperacional",d))),
      Promise.all(dates.map(d=>scopedDay("lancamentos_financeiros","dataOperacional",d))),
      Promise.all(dates.map(d=>scopedDay("recuperacao_credito","diaEncaminhamento",d,"equipeOrigemId")))
    ]);
    // Recebimentos de recuperação podem ocorrer em qualquer data após o
    // encaminhamento. Consultar somente casos autorizados e suas subcoleções.
    // Se a paginação de casos ultrapassa o lote inicial, não exibir zero parcial.
    let recoveryComplete=true, allCases=[];
    try {
      const base=qTenant("recuperacao_credito",tenant);
      if(restrict) {
        allCases=await readAcross(teams.map(t=>base.where("equipeOrigemId","==",t.id)),CASES,"Casos de recuperação");
      } else allCases=await read(base,CASES,"Casos de recuperação");
      allCases=allCases.filter(c=>tenantOf(c)===tenant&&allowedIds.has(c.equipeOrigemId)&&id(c.id));
      if(allCases.length>CASES)recoveryComplete=false;
    } catch(error) {
      if(error.code==="resource-exhausted")recoveryComplete=false;else throw error;
    }
    const receipts=[];
    if(recoveryComplete) {
      for(let offset=0;offset<allCases.length;offset+=12) {
        const batch=allCases.slice(offset,offset+12);
        try {
          const rows=await readAcross(batch.flatMap(c=>dates.map(d=>db.collection("recuperacao_credito").doc(c.id).collection("recebimentos")
            .where("clientePlataformaId","==",tenant).where("dia","==",d))),MAX-receipts.length,"Recebimentos de recuperação");
          receipts.push(...rows);
        } catch(error) {
          if(error.code==="resource-exhausted"){recoveryComplete=false;break;}else throw error;
        }
      }
    }
    const combinedCases=[...new Map([...allCases,...caseDays.flat()].map(c=>[c.id,c])).values()];
    return {hoje:today,dia:selected,compararCom:reference,recuperacaoCompleta:recoveryComplete,
      equipes:teams.map(t=>({id:t.id,nome:texto(t.nome||t.equipeNome||t.id),ativa:active(t)&&normalized(t.status)!=="INATIVA",
        dias:aggregate({team:t.id,tenant,dates,boxes:boxDays.flat(),ledger:ledgerDays.flat(),cases:combinedCases,receipts,recoveryComplete})}))};
  };
}
module.exports={criarGestaoEquipes,aggregate,prior};
