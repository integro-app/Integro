"use strict";
const crypto=require("node:crypto");
const {texto,normalizarStatus}=require("./financial-core");
const id=v=>typeof v==="string"&&v.length<=128&&/^[A-Za-z0-9_-]+$/.test(v)?v:"";
const day=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const tenantOf=v=>texto(v?.clientePlataformaId);
const norm=v=>normalizarStatus(v).replace(/\s+/g,"_");
const cents=v=>Number.isSafeInteger(v)&&v>=0;
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const metricTypes={vendas:"VENDA",recolhido:"PAGAMENTO",gastos:"GASTO"};
const metrics=[...Object.keys(metricTypes),"recuperacao"];
const roles=["MASTER_GLOBAL","USUARIO_INTEGRO","MASTER_LOCAL","GERENTE","SUPERVISOR","VENDEDOR","FINANCEIRO","AUDITOR","CAPTADOR","ADMINISTRATIVO"];
const roleOf=p=>[p.tipoUsuario,p.perfil,p.cargoChave,p.cargoNome,p.cargo].map(norm).find(v=>roles.includes(v));
const canEdit=(role,p)=>role==="MASTER_LOCAL"||(role==="GERENTE"&&p.usarPermissoesPersonalizadas===true&&p.permissoesUsuario?.equipe?.configurar_metas===true);
const inPeriod=(v,a,b)=>day(v)&&v>=a&&v<=b;
const length=(a,b)=>(Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000+1;
const active=v=>v&&v.excluido!==true&&v.ativo!==false;
const validPeriod=(a,b,c)=>{
  if(!day(a)||!day(b)||length(a,b)<1||length(a,b)>366)return false;
  if(c==="DIARIA")return a===b;
  if(c==="SEMANAL")return length(a,b)===7&&new Date(a+"T00:00:00Z").getUTCDay()===1;
  if(c==="MENSAL")return a.slice(0,7)===b.slice(0,7)&&a.endsWith("-01")&&new Date(Date.parse(b+"T00:00:00Z")+86400000).getUTCDate()===1;
  return c==="PERSONALIZADA";
};
const overlap=(a,b)=>a.inicio<=b.fim&&a.fim>=b.inicio;
const sameSeries=(a,b)=>a.indicador===b.indicador&&a.vendedorAuthUid===b.vendedorAuthUid&&a.cadencia===b.cadencia;
const add=(a,b)=>cents(a)&&cents(b)&&Number.isSafeInteger(a+b)?a+b:null;
function progress(goal,actual,today){
  if(today<goal.inicio)return{realizadoCentavos:null,percentual:null,situacao:"AGENDADA"};
  if(!cents(actual))return{realizadoCentavos:null,percentual:null,situacao:"SEM_CONFIRMACAO"};
  const cap=goal.indicador==="gastos", reached=cap?actual<=goal.valorCentavos:actual>=goal.valorCentavos;
  return{realizadoCentavos:actual,percentual:Math.round(actual/goal.valorCentavos*1000)/10,
    situacao:cap?(reached?(today<=goal.fim?"DENTRO_DO_LIMITE":"LIMITE_RESPEITADO"):"LIMITE_EXCEDIDO"):(reached?"ATINGIDA":today<=goal.fim?"EM_ANDAMENTO":"NAO_ATINGIDA")};
}
// Ledger e caixas são a fonte operacional. Recuperações usam exclusivamente
// recebimentos canônicos líquidos de estorno, atribuídos à origem histórica.
function actualFor(g,{tenant,team,boxes,ledger,cases,receipts,recoveryComplete,today}){
  const end=g.fim<today?g.fim:today;
  if(end<g.inicio)return null;
  const seller=g.vendedorAuthUid;
  let total=0;
  if(g.indicador==="recuperacao"){
    if(!recoveryComplete)return null;
    const byCase=new Map(cases.filter(c=>tenantOf(c)===tenant&&c.equipeOrigemId===team).map(c=>[c.id,c]));
    const seen=new Set();
    for(const r of receipts){
      const c=byCase.get(r.casoId);
      if(!c||tenantOf(r)!==tenant||!inPeriod(r.dia,g.inicio,end)||seen.has(r.casoId+"/"+r.id))continue;
      seen.add(r.casoId+"/"+r.id);
      if(r.estornado===true)continue;
      if(r.estornado!==false||!cents(r.valorCentavos))return null;
      if(seller&&!id(c.vendedorOrigemAuthUid))return null;
      if(!seller||c.vendedorOrigemAuthUid===seller)total=add(total,r.valorCentavos);
    }
    return total;
  }
  if(!metricTypes[g.indicador]||!boxes||!ledger)return null;
  const relevant=boxes.filter(b=>tenantOf(b)===tenant&&b.equipeId===team&&inPeriod(b.dataOperacional,g.inicio,end)&&b.excluido!==true&&!["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA"].includes(norm(b.status)));
  const byBox=new Map(relevant.map(b=>[b.id,b]));
  const selected=relevant.filter(b=>!seller||b.vendedorAuthUid===seller);
  if(seller&&relevant.some(b=>!id(b.vendedorAuthUid)))return null;
  if(!selected.length)return null;
  const seen=new Set();
  for(const l of ledger){
    const type=({DESPESA:"GASTO"})[norm(l.tipoLancamento)]||norm(l.tipoLancamento);
    if(type!==metricTypes[g.indicador]||tenantOf(l)!==tenant||l.equipeId!==team||!inPeriod(l.dataOperacional,g.inicio,end)||!active(l)||norm(l.statusLancamento)!=="CONFIRMADO"||l.origem==="RECUPERACAO_CREDITO"||seen.has(l.id))continue;
    seen.add(l.id);
    const box=byBox.get(l.caixaId);
    if(!box||box.dataOperacional!==l.dataOperacional||!id(box.vendedorAuthUid)||!id(l.vendedorAuthUid)||box.vendedorAuthUid!==l.vendedorAuthUid)return null;
    if(seller&&l.vendedorAuthUid!==seller)continue;
    if(norm(l.natureza)!==(type==="PAGAMENTO"?"CREDITO":"DEBITO")||!cents(l.valorCentavos))return null;
    total=add(total,l.valorCentavos);
  }
  return total;
}
function criarMetas({db,functions,diaAtual}){
  const fail=(code,m)=>{throw new functions.https.HttpsError(code,m);};
  const MAX=3500,GOALS=250,TEAMS=100,CASES=200;
  const read=async(q,cap)=>{
    const snap=await q.limit(cap+1).get();
    if(snap.docs.length>cap)fail("resource-exhausted","Consulta excede o limite seguro. Reduza o período.");
    return snap.docs.map(d=>({...d.data(),id:d.id}));
  };
  const qt=(n,t)=>db.collection(n).where("clientePlataformaId","==",t);
  return async function executar(data,{uid,profile,role,tenant,allowed}){
    const today=diaAtual(),editar=canEdit(role,profile);
    const restrict=role==="SUPERVISOR"||(role==="GERENTE"&&allowed.length>0);
    const allowedSet=new Set(allowed);
    const fields={
      METAS_LISTAR:["acao","inicio","fim","equipesIds"],METAS_PROGRESSO:["acao","inicio","fim","equipesIds"],
      METAS_ALVOS:["acao","equipeId"],
      METAS_SALVAR:["acao","equipeId","metaId","versao","indicador","vendedorAuthUid","cadencia","inicio","fim","valorCentavos","pedidoId"],
      METAS_DESATIVAR:["acao","equipeId","metaId","versao","pedidoId"]
    };
    if(!fields[data.acao]||Object.keys(data).some(k=>!fields[data.acao].includes(k)))fail("invalid-argument","Parâmetros de metas inválidos.");
    const loadTeam=async(t)=>{
      if(!id(t)||(restrict&&!allowedSet.has(t)))fail("permission-denied","Equipe fora do seu escopo.");
      const doc=await db.collection("equipes").doc(t).get(),p=doc.data();
      if(!doc.exists||tenantOf(p)!==tenant||p.excluido===true)fail("permission-denied","Equipe fora do seu escopo.");
      return {...p,id:t};
    };
    const getTeams=async(requested)=>{
      if(requested!==undefined&&(!Array.isArray(requested)||requested.length>TEAMS||requested.some(v=>!id(v))))fail("invalid-argument","Seleção de equipes inválida.");
      if(requested?.length)return Promise.all([...new Set(requested)].map(loadTeam));
      if(restrict){
        if(allowed.length>TEAMS)fail("resource-exhausted","Selecione equipes.");
        const docs=await Promise.all(allowed.map(t=>db.collection("equipes").doc(t).get()));
        return docs.filter(d=>d.exists&&tenantOf(d.data())===tenant&&d.data().excluido!==true).map(d=>({...d.data(),id:d.id}));
      }
      return (await read(qt("equipes",tenant),TEAMS)).filter(t=>id(t.id)&&t.excluido!==true&&tenantOf(t)===tenant);
    };
    const root=t=>db.collection("metas_operacionais").doc(tenant).collection("equipes").doc(t);
    const matchesSeller=(s,t)=>tenantOf(s)===tenant&&roleOf(s)==="VENDEDOR"&&s.authUid&&s.equipeId===t&&active(s)&&s.acessoLiberado===true;
    const teamDTO=t=>({id:t.id,nome:texto(t.nome||t.equipeNome||t.id)});
    const goalDTO=(g,t)=>({id:g.id,equipeId:t.id,equipeNome:teamDTO(t).nome,vendedorAuthUid:g.vendedorAuthUid||"",vendedorNome:g.vendedorNome||"",indicador:g.indicador,cadencia:g.cadencia,inicio:g.inicio,fim:g.fim,valorCentavos:g.valorCentavos,versao:g.versao,ativo:g.ativo});
    if(data.acao==="METAS_ALVOS"){
      if(!editar)fail("permission-denied","Sem permissão para configurar metas.");
      const t=await loadTeam(data.equipeId);
      const users=await read(qt("usuarios",tenant).where("equipeId","==",t.id),250);
      return{vendedores:users.filter(s=>matchesSeller(s,t.id)&&s.authUid===s.id).map(s=>({id:s.id,nome:texto(s.nome||s.nomeCompleto||s.email||"Vendedor")}))};
    }
    if(data.acao==="METAS_SALVAR"||data.acao==="METAS_DESATIVAR"){
      if(!editar)fail("permission-denied","Sem permissão para configurar metas.");
      const t=await loadTeam(data.equipeId),teamRoot=root(t.id),goals=teamRoot.collection("metas");
      const saving=data.acao==="METAS_SALVAR";
      if(!id(data.pedidoId)||data.metaId!==undefined&&!id(data.metaId))fail("invalid-argument","Identificador inválido.");
      if(!saving&&!id(data.metaId))fail("invalid-argument","Selecione uma meta.");
      let goal=null,sellerRef=null;
      if(saving){
        const seller=data.vendedorAuthUid||"";
        if(!metrics.includes(data.indicador)||!validPeriod(data.inicio,data.fim,data.cadencia)||!cents(data.valorCentavos)||data.valorCentavos===0||data.valorCentavos>100000000000||seller&&!id(seller))fail("invalid-argument","Informe indicador, período e meta válidos.");
        goal={clientePlataformaId:tenant,equipeId:t.id,vendedorAuthUid:seller,vendedorNome:"",indicador:data.indicador,cadencia:data.cadencia,inicio:data.inicio,fim:data.fim,valorCentavos:data.valorCentavos,ativo:true};
        if(seller)sellerRef=db.collection("usuarios").doc(seller);
      }
      // IDs ficam estáveis durante a edição; uma meta desativada não reserva o período para sempre.
      // O lock por equipe impede sobreposição concorrente e o pedido torna a criação idempotente.
      const metaId=data.metaId||hash([tenant,t.id,uid,data.pedidoId]);
      const ref=goals.doc(metaId),audit=teamRoot.collection("auditoria").doc(hash([uid,data.pedidoId])),fingerprint=hash(data);
      return db.runTransaction(async tx=>{
        const [actorDoc,teamDoc,lockDoc,oldDoc,eventDoc]=await Promise.all([tx.get(db.collection("usuarios").doc(uid)),tx.get(db.collection("equipes").doc(t.id)),tx.get(teamRoot),tx.get(ref),tx.get(audit)]);
        const actor=actorDoc.data(),currentTeam=teamDoc.data();
        const freshScopes=[...(Array.isArray(actor?.equipesIds)?actor.equipesIds:[]),...(Array.isArray(actor?.equipeIds)?actor.equipeIds:[]),actor?.equipeId].map(id).filter(Boolean);
        if(!actor||actor.authUid!==uid||tenantOf(actor)!==tenant||actor.acessoLiberado!==true||!active(actor)||actor.empresaBloqueada===true||["INATIVO","BLOQUEADO","SUSPENSO"].includes(norm(actor.status))||!canEdit(roleOf(actor),actor)||!currentTeam||tenantOf(currentTeam)!==tenant||currentTeam.excluido===true||(roleOf(actor)==="GERENTE"&&freshScopes.length&&!freshScopes.includes(t.id)))fail("permission-denied","Permissão de metas revogada.");
        if(eventDoc.exists){
          const ev=eventDoc.data();
          if(ev.fingerprint!==fingerprint)fail("already-exists","Pedido já utilizado.");
          return{metaId:ev.metaId,versao:ev.versao,repetido:true};
        }
        const old=oldDoc.exists?oldDoc.data():null;
        if(lockDoc.exists&&tenantOf(lockDoc.data())!==tenant||old&&(tenantOf(old)!==tenant||old.equipeId!==t.id))fail("permission-denied","Registro inválido.");
        if(data.metaId){if(!old||old.versao!==data.versao||old.ativo===false)fail("failed-precondition","Meta alterada ou desativada. Atualize a consulta.");}
        else if(old)fail("already-exists","Meta já cadastrada para esse período. Edite a existente.");
        if(saving){
          if(sellerRef){
            const s=(await tx.get(sellerRef)).data();
            if(!matchesSeller(s,t.id)||s.authUid!==goal.vendedorAuthUid)fail("permission-denied","Vendedor fora da equipe.");
            goal.vendedorNome=texto(s.nome||s.nomeCompleto||s.email||"Vendedor");
          }
          const others=await tx.get(goals.where("fim",">=",goal.inicio).limit(GOALS+1));
          if(others.docs.length>GOALS)fail("resource-exhausted","Há muitas metas no período.");
          if(others.docs.some(d=>d.id!==metaId&&d.data().ativo!==false&&sameSeries(d.data(),goal)&&overlap(d.data(),goal)))fail("already-exists","Já existe meta deste indicador, alvo e frequência no período.");
        }
        const now=new Date(),versao=(old?.versao||0)+1;
        const changed={...(saving?goal:old),ativo:saving,versao,criadoEm:old?.criadoEm||now,criadoPor:old?.criadoPor||uid,atualizadoEm:now,atualizadoPor:uid};
        tx.set(teamRoot,{clientePlataformaId:tenant,equipeId:t.id,atualizadoEm:now},{merge:true});
        tx.set(ref,changed);
        tx.create(audit,{clientePlataformaId:tenant,equipeId:t.id,metaId,versao,acao:data.acao,autorUid:uid,autorPerfil:roleOf(actor),data:now,fingerprint,antes:old,depois:changed});
        return{metaId,versao};
      });
    }
    const ini=data.inicio||today,fim=data.fim||today,asOf=fim<today?fim:today;
    if(!validPeriod(ini,fim,"PERSONALIZADA"))fail("invalid-argument","Selecione período de até 366 dias.");
    const teams=await getTeams(data.equipesIds);
    const metas=[];
    for(let i=0;i<teams.length;i+=12){
      const batch=await Promise.all(teams.slice(i,i+12).map(async team=>{
        const rows=await read(root(team.id).collection("metas").where("fim",">=",ini),GOALS);
        return rows.filter(g=>g.ativo!==false&&tenantOf(g)===tenant&&g.equipeId===team.id&&g.inicio<=fim&&validPeriod(g.inicio,g.fim,g.cadencia)&&metrics.includes(g.indicador)&&cents(g.valorCentavos)&&g.valorCentavos>0).map(g=>goalDTO(g,team));
      }));
      metas.push(...batch.flat());
      if(metas.length>GOALS)fail("resource-exhausted","Reduza as equipes ou o período.");
    }
    if(data.acao==="METAS_LISTAR")return{hoje:today,podeEditar:editar,equipes:teams.map(teamDTO),metas};
    for(const t of teams){
      const rows=metas.filter(g=>g.equipeId===t.id&&g.inicio<=asOf);
      if(!rows.length)continue;
      const start=rows.reduce((a,g)=>g.inicio<a?g.inicio:a,rows[0].inicio),end=rows.reduce((a,g)=>g.fim>a?g.fim:a,rows[0].fim);
      const rangeEnd=end>asOf?asOf:end;
      let boxes=null,ledger=null,cases=[],receipts=[],recoveryComplete=true;
      const ranged=(name)=>qt(name,tenant).where("equipeId","==",t.id).where("dataOperacional",">=",start).where("dataOperacional","<=",rangeEnd);
      if(rows.some(g=>g.indicador!=="recuperacao")){
        try{[boxes,ledger]=await Promise.all([read(ranged("caixas"),MAX),read(ranged("lancamentos_financeiros"),MAX)]);}
        catch(error){if(error.code!=="resource-exhausted")throw error;boxes=ledger=null;}
      }
      if(rows.some(g=>g.indicador==="recuperacao")){
        try{
          cases=await read(qt("recuperacao_credito",tenant).where("equipeOrigemId","==",t.id),CASES);
          for(let i=0;i<cases.length;i+=12){
            const batch=await Promise.all(cases.slice(i,i+12).filter(c=>id(c.id)&&tenantOf(c)===tenant&&c.equipeOrigemId===t.id).map(c=>read(db.collection("recuperacao_credito").doc(c.id).collection("recebimentos").where("clientePlataformaId","==",tenant).where("dia",">=",start).where("dia","<=",rangeEnd),MAX-receipts.length)));
            receipts.push(...batch.flat());if(receipts.length>MAX)fail("resource-exhausted","Limite de recuperação.");
          }
        }catch(error){if(error.code!=="resource-exhausted")throw error;recoveryComplete=false;}
      }
      for(const g of rows)Object.assign(g,progress(g,actualFor(g,{tenant,team:t.id,boxes,ledger,cases,receipts,recoveryComplete,today:asOf}),asOf));
    }
    for(const g of metas)if(g.inicio>asOf)Object.assign(g,progress(g,null,asOf));
    return{hoje:today,dataReferencia:asOf,podeEditar:editar,equipes:teams.map(teamDTO),metas};
  };
}
module.exports={criarMetas,canEdit,validPeriod,progress,actualFor,overlap,sameSeries};
