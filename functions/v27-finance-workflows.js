"use strict";

const core = require("./financial-core");
const {createHash}=require("node:crypto");

function criarFluxosFinanceirosV27({ admin, functions, db, pagamentosFinanceirosEmpresariais = null }) {
  const ts = () => admin.firestore.FieldValue.serverTimestamp();
  const text = core.texto;
  const norm = core.normalizarStatus;
  const nowText = () => new Date().toISOString();
  const idSafe = value => text(value).replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 300);
  const error = (code, message) => { throw new functions.https.HttpsError(code, message); };

  function role(user = {}) { return norm(user.tipoUsuario || user.tipo || user.role || user.perfil || user.cargoChave || user.cargo); }
  function controlFinance(user = {}) {
    return (user.usarPermissoesPersonalizadas===true ? user.permissoesUsuario : user.permissoes)?.controleFinanceiro || {};
  }
  function active(user = {}) {
    return user.acessoLiberado === true && !["INATIVO","BLOQUEADO","SUSPENSO"].includes(norm(user.status));
  }
  function canRead(user = {}) { return role(user)==="MASTER_LOCAL" || controlFinance(user).ver===true; }
  function action(user,key,legacy=false) {
    const m=controlFinance(user);
    return canRead(user) && (role(user)==="MASTER_LOCAL" || m[key]===true ||
      (user.usarPermissoesPersonalizadas!==true && !Object.prototype.hasOwnProperty.call(m,key) && legacy));
  }
  function canEdit(user={}) { return action(user,"editar",["GERENTE","FINANCEIRO","SUPERVISOR_FINANCEIRO"].includes(role(user))); }
  function canRequestCreation(user={}) { return action(user,"solicitar_criacao",false); }
  function canApprove(user={}) { return action(user,"aprovar",["GERENTE","SUPERVISOR_FINANCEIRO"].includes(role(user))||user.responsavelFinanceiro===true); }
  function canReverse(user={}) { return ["MASTER_LOCAL","GERENTE"].includes(role(user)) && action(user,"estornar",true); }

  async function userByUid(uid, reader = { get: ref => ref.get() }) {
    const direct = await reader.get(db.collection("usuarios").doc(uid));
    if (direct.exists) return { id: direct.id, ...direct.data() };
    const query = await reader.get(db.collection("usuarios").where("authUid", "==", uid).limit(1));
    if (!query.empty) return { id: query.docs[0].id, ...query.docs[0].data() };
    return null;
  }
  async function session(context) {
    const uid = text(context?.auth?.uid); if (!uid) error("unauthenticated", "Sessão não autenticada.");
    const user = await userByUid(uid); if (!user || !active(user) || text(user.authUid || uid) !== uid) error("permission-denied", "Usuário sem acesso ao ÍNTEGRO.");
    const tenantId = text(user.clientePlataformaId); if (!tenantId) error("failed-precondition", "Usuário sem empresa vinculada.");
    return { uid, user, tenantId };
  }
  async function listAssignedUsers(_data,context) {
    const {user,tenantId}=await session(context);
    if(!canEdit(user)&&!canRequestCreation(user))error("permission-denied","Sem permissão para selecionar responsáveis.");
    const snap=await db.collection("usuarios").where("clientePlataformaId","==",tenantId).limit(1001).get();
    if(snap.size>1000)error("resource-exhausted","A lista de funcionários excede o limite de consulta.");
    const responsaveis=snap.docs.map(d=>d.data()).filter(u=>active(u)&&text(u.clientePlataformaId)===tenantId&&text(u.authUid))
      .map(u=>({authUid:text(u.authUid),nome:text(u.nome||u.nomeCompleto||"Funcionário")}));
    return {ok:true,responsaveis:[...new Map(responsaveis.map(u=>[u.authUid,u])).values()]};
  }
  async function targetUser(uid, tenantId, reader) {
    const target = await userByUid(text(uid), reader);
    if (!target || text(target.clientePlataformaId) !== tenantId || text(target.authUid || target.id)!==text(uid) || !active(target)) error("failed-precondition", "Responsável selecionado está inativo ou fora da empresa.");
    return target;
  }
  async function accountById(id, tenantId, transaction = null) {
    const accountId = text(id); if (!accountId || accountId.includes("/")) error("invalid-argument", "Conta inválida.");
    const ref = db.collection("financeiro_contas").doc(accountId);
    const snap = await (transaction ? transaction.get(ref) : ref.get());
    if (!snap.exists) error("not-found", "Conta financeira não encontrada.");
    const account = { ...snap.data(),id:accountId };
    if (text(account.clientePlataformaId) !== tenantId) error("permission-denied", "Conta fora da empresa atual.");
    return account;
  }
  function notifyRef(uid, eventId) { return db.collection("notificacoes").doc(`v272_${idSafe(eventId)}_${idSafe(uid)}`); }
  function notification(tenantId, uid, data = {}) {
    if (!uid) return null;
    return {
      clientePlataformaId: tenantId, destinatarioAuthUid: uid, usuarioAuthUid: uid, usuarioUid: uid,
      tipo: data.tipo || "FINANCEIRO", titulo: data.titulo || "Controle Financeiro", mensagem: data.mensagem || "Existe uma atualização financeira.",
      prioridade: data.prioridade || "NORMAL", origemModulo: "FINANCEIRO_EMPRESARIAL", entidadeTipo: data.entidadeTipo || "CONTA", entidadeId: data.entidadeId || "",
      rota: data.rota || { tela:"financeiro", aba:"contas", entidadeId:data.entidadeId || "" }, lida:false, naLixeira:false,
      criadoEmTexto: nowText(), criadoEm: ts()
    };
  }
  async function approvers(tx, tenantId) {
    const snap = await tx.get(db.collection("usuarios").where("clientePlataformaId", "==", tenantId).limit(1000));
    const targets = snap.docs.map(doc => ({ id:doc.id, ...doc.data() })).filter(u => active(u) && canApprove(u))
      .map(u => text(u.authUid || u.id)).filter(Boolean);
    if (targets.length > 496) error("resource-exhausted", "Muitos aprovadores para registrar uma solicitação atômica.");
    return [...new Set(targets)];
  }
  function notifyApprovers(tx, targets, tenantId, requestId, title, message) {
    targets.forEach(uid => tx.set(notifyRef(uid, `${requestId}_approval`), notification(tenantId, uid, {
      tipo:"FINANCEIRO_APROVACAO", titulo:title, mensagem:message, entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId,
      rota:{tela:"financeiro",aba:"aprovacoes",entidadeId:requestId} }), { merge:true }));
  }

  async function requestAssignment(data, context) {
    const { uid, user, tenantId } = await session(context);
    if (!canEdit(user)) error("permission-denied", "Sem permissão para atribuir lançamento.");
    const nonce = db.collection("financeiro_solicitacoes").doc().id, now = Date.now();
    return db.runTransaction(async tx => {
      const account = await accountById(data?.contaId, tenantId, tx);
      const target = await targetUser(data?.responsavelAuthUid, tenantId, tx);
      const targetUid = text(target.authUid || target.id);
      if (targetUid === uid) {
        tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelAuthUid:uid, responsavelNome:text(target.nome || target.nomeCompleto || target.email), responsavelSolicitadoAuthUid:"", responsavelSolicitadoNome:"", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
        return { ok:true, aprovado:true };
      }
      const targets = await approvers(tx, tenantId);
      const requestId = `fa_${idSafe(account.id)}_${now}_${nonce}`;
      const request = {
        clientePlataformaId:tenantId, tipo:"ATRIBUICAO", status:"PENDENTE", contaId:account.id,
        solicitanteAuthUid:uid, solicitanteNome:text(user.nome || user.nomeCompleto || user.email),
        responsavelAtualAuthUid:text(account.responsavelAuthUid || account.criadoPorAuthUid), responsavelAtualNome:text(account.responsavelNome || account.criadoPorNome),
        responsavelNovoAuthUid:targetUid, responsavelNovoNome:text(target.nome || target.nomeCompleto || target.email),
        criadoEmTexto:nowText(), criadoEm:ts(), atualizadoEmTexto:nowText(), atualizadoEm:ts()
      };
      tx.set(db.collection("financeiro_solicitacoes").doc(requestId), request);
      tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelSolicitadoAuthUid:targetUid, responsavelSolicitadoNome:request.responsavelNovoNome, atribuicaoStatus:"PENDENTE_APROVACAO", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
      notifyApprovers(tx, targets, tenantId, requestId, "Aprovação financeira pendente", `${request.solicitanteNome} solicitou atribuição de ${account.descricao || "uma conta"} para ${request.responsavelNovoNome}.`);
      return { ok:true, aprovado:false, solicitacaoId:requestId };
    });
  }

  const EDIT_FIELDS = new Set(["tipoMovimento","descricao","empresaId","empresaNome","fornecedorId","fornecedorNome","categoriaId","categoriaNome","centroCustoId","centroCustoNome","vencimento","competencia","formaPagamentoPrevista","bancoContaId","linhaDigitavel","chavePix","observacao","valorCentavos"]);
  function safePatch(patch = {}) {
    const out = {}; Object.entries(patch || {}).forEach(([key,value]) => { if (EDIT_FIELDS.has(key)) out[key] = typeof value === "string" ? text(value) : value; });
    if (("categoriaId" in out || "categoriaNome" in out) && !text(out.categoriaId) && !text(out.categoriaNome)) error("invalid-argument", "Categoria é obrigatória.");
    if (out.tipoMovimento && !["PAGAR","RECEBER"].includes(norm(out.tipoMovimento))) error("invalid-argument", "Tipo de lançamento inválido.");
    if (out.valorCentavos !== undefined && (!Number.isInteger(Number(out.valorCentavos)) || Number(out.valorCentavos) <= 0)) error("invalid-argument", "Valor inválido.");
    return out;
  }
  function sameBusinessDay(iso) { const d=new Date(text(iso));return Number.isFinite(d.getTime())&&new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(d)===core.hojeSP(); }

  const sensitiveTypes=new Set(["EDICAO","CANCELAMENTO","EXCLUSAO","EDICAO_LOTE"]);
  const digest=value=>createHash("sha256").update(value).digest("hex");
  const canonical=value=>JSON.stringify(value,(_,v)=>v&&!Array.isArray(v)&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const finalAccount=a=>["PAGA","PAGO","CANCELADA","CANCELADO"].some(s=>[norm(a.status),norm(a.statusV27)].includes(s));
  function validateChange(account,patch,cancel=false){
    if(finalAccount(account))error("failed-precondition","Lançamento efetivado ou cancelado não pode ser alterado.");
    const paid=Number(account.valorPagoCentavos||0);
    if(!Number.isSafeInteger(paid)||paid<0)error("failed-precondition","Valor pago não confirmado.");
    if(cancel&&paid>0)error("failed-precondition","Lançamento com pagamento não pode ser cancelado.");
    if(patch.valorCentavos!==undefined){
      if(!Number.isSafeInteger(Number(patch.valorCentavos))||Number(patch.valorCentavos)<paid||(paid>0&&Number(patch.valorCentavos)===paid))error("failed-precondition","Valor deve preservar um saldo em aberto; use a quitação para encerrar.");
      patch.valorCentavos=Number(patch.valorCentavos);patch.saldoCentavos=patch.valorCentavos-paid;
    }
    if("vencimento" in patch&&!validCivilDate(patch.vencimento))error("invalid-argument","Data de vencimento inválida.");
    return patch;
  }
  function validCivilDate(value){
    const d=text(value);if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;
    const parsed=new Date(d+"T12:00:00Z");return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===d;
  }
  function shiftCivilDate(value,days){const d=new Date(value+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
  async function passwordProof(data,uid){
    const token=data?.confirmacaoToken;
    if(typeof token!=="string"||token.length<20||token.length>16000)error("failed-precondition","Confirme sua senha antes de continuar.");
    let verified;
    try{verified=await admin.auth().verifyIdToken(token,true);}catch(_){error("permission-denied","Confirmação de senha inválida ou expirada.");}
    const age=Math.floor(Date.now()/1000)-Number(verified?.auth_time);
    if(verified?.uid!==uid||verified?.firebase?.sign_in_provider!=="password"||!Number.isSafeInteger(verified?.auth_time)||age< -5||age>120)
      error("permission-denied","Confirme novamente a senha do usuário atual.");
    return {hash:digest(token),authTime:verified.auth_time};
  }
  function confirmationRef(kind,key){return db.collection("financeiro_confirmacoes").doc(kind+"_"+digest(key));}
  async function requireUnusedProof(tx,uid,tenantId,proof){
    const ref=confirmationRef("senha",proof.hash),snap=await tx.get(ref);
    if(snap.exists)error("failed-precondition","Esta confirmação já foi utilizada. Digite novamente a senha.");
    return {ref,data:{clientePlataformaId:tenantId,usuarioAuthUid:uid,confirmadoEm:ts(),autenticadoEm:proof.authTime}};
  }
  function auditChange(tx,account,patch,actor,action,extra={}){
    tx.set(db.collection("financeiro_auditoria").doc(),{clientePlataformaId:actor.tenantId,acao:action,entidadeTipo:"CONTA",entidadeId:account.id,antes:account,depois:{...account,...patch},usuarioAuthUid:actor.uid,usuarioNome:text(actor.user.nome||actor.user.email),metadados:extra,criadoEmTexto:nowText(),criadoEm:ts()});
  }
  function applyAccountChange(tx,account,patch,actor,action,extra={}){
    const direct={...patch,atualizadoEm:ts(),atualizadoEmTexto:nowText()};
    tx.set(db.collection("financeiro_contas").doc(account.id),direct,{merge:true});auditChange(tx,account,direct,actor,action,extra);
  }
  async function prepareReminderChanges(tx,items,tenantId,cancel=false){
    const changed=items.filter(item=>cancel||item.patch?.vencimento&&item.patch.vencimento!==item.account.vencimento);
    const snapshots=await Promise.all(changed.map(item=>tx.get(db.collection("financeiro_lembretes").where("clientePlataformaId","==",tenantId).where("contaId","==",item.account.id).limit(367))));
    const updates=[];
    snapshots.forEach((snap,i)=>{
      if(snap.size>=367)error("resource-exhausted","Esta conta possui lembretes demais para reprogramar com segurança.");
      const item=changed[i];
      for(const doc of snap.docs){
        const reminder=doc.data();if(reminder.status!=="PENDENTE")continue;
        if(reminder.clientePlataformaId!==tenantId||reminder.contaId!==item.account.id||!Number.isInteger(reminder.diasAntes)||reminder.diasAntes<0||reminder.diasAntes>365)error("failed-precondition","Lembrete inconsistente; nenhuma alteração foi aplicada.");
        const patch=cancel?{status:"CANCELADO",motivoCancelamento:"CONTA_CANCELADA"}:{vencimento:item.patch.vencimento,dataLembrete:shiftCivilDate(item.patch.vencimento,-reminder.diasAntes)};
        updates.push({ref:doc.ref,patch:{...patch,atualizadoEm:ts(),atualizadoEmTexto:nowText()}});
      }
    });
    if(updates.length+items.length*2+6>490)error("resource-exhausted","Há muitos lembretes para esta alteração em lote. Selecione menos contas.");
    return updates;
  }
  function writeReminderChanges(tx,updates){for(const u of updates)tx.set(u.ref,u.patch,{merge:true});}
  function batchFingerprint(a){return {id:text(a.id),vencimento:text(a.vencimento),descricao:text(a.descricao),observacao:text(a.observacao),valorCentavos:Number(a.valorCentavos),valorPagoCentavos:Number(a.valorPagoCentavos),atualizadoEmTexto:text(a.atualizadoEmTexto)};}
  function batchEligible(a,from){return validCivilDate(a.vencimento)&&a.vencimento>=from&&a.vencimento>core.hojeSP()&&!finalAccount(a)&&a.valorPagoCentavos===0&&Number.isSafeInteger(a.valorCentavos)&&a.valorCentavos>0&&a.saldoCentavos===a.valorCentavos;}
  async function planBatch(tx,anchor,tenantId,data){
    const field=text(anchor.recorrenciaId)?"recorrenciaId":text(anchor.parcelamentoId)?"parcelamentoId":"",group=text(anchor[field]);
    if(!field||!group)error("failed-precondition","Esta conta não pertence a uma série recorrente ou parcelada.");
    const from=text(data?.aPartirDe),shift=Number(data?.deslocamentoDias||0);
    if(!validCivilDate(from)||from<=core.hojeSP()||!Number.isInteger(shift)||Math.abs(shift)>365)error("invalid-argument","Selecione uma data futura e um deslocamento de até 365 dias.");
    const raw=data?.patch||{},patch=safePatch(Object.fromEntries(Object.entries(raw).filter(([k])=>["descricao","observacao","valorCentavos"].includes(k))));
    if("descricao" in patch&&!text(patch.descricao))error("invalid-argument","Descrição obrigatória.");
    if(!Object.keys(patch).length&&!shift)error("invalid-argument","Selecione pelo menos uma alteração.");
    const expected=data?.alvos;
    if(!Array.isArray(expected)||!expected.length||expected.length>120)error("invalid-argument","Confira até 120 lançamentos futuros.");
    const snap=await tx.get(db.collection("financeiro_contas").where("clientePlataformaId","==",tenantId).where(field,"==",group).limit(1001));
    if(snap.size>1000)error("resource-exhausted","Série excede o limite seguro de consulta.");
    const rows=snap.docs.map(doc=>({...doc.data(),id:doc.id})).filter(a=>batchEligible(a,from)).sort((a,b)=>a.id.localeCompare(b.id));
    if(rows.length>120||rows.length!==expected.length||canonical(rows.map(batchFingerprint))!==canonical([...expected].sort((a,b)=>text(a.id).localeCompare(text(b.id)))))
      error("failed-precondition","A série foi alterada ou possui mais de 120 contas elegíveis. Atualize e confira novamente.");
    return {alvos:rows.map(a=>({account:a,patch:validateChange(a,{...patch,...(shift?{vencimento:shiftCivilDate(a.vencimento,shift)}:{})})})).map(item=>{if(item.patch.vencimento&&item.patch.vencimento<=core.hojeSP())error("failed-precondition","O novo vencimento deve continuar no futuro.");return item;}),aPartirDe:from,deslocamentoDias:shift,patch,field,group};
  }
  const creationCatalogs=[["categoriaId","categoriaNome","financeiro_categorias"],["empresaId","empresaNome","financeiro_empresas"],["fornecedorId","fornecedorNome","financeiro_fornecedores"],["centroCustoId","centroCustoNome","financeiro_centros_custo"],["bancoContaId",null,"financeiro_contas_bancarias"]];
  function creationInput(raw={}){
    const account={};
    for(const k of ["descricao","tipoMovimento","empresaId","fornecedorId","categoriaId","centroCustoId","vencimento","competencia","formaPagamentoPrevista","bancoContaId","linhaDigitavel","chavePix","observacao"]){
      if(raw[k]!=null&&typeof raw[k]!=="string")error("invalid-argument","Campo inválido.");
      account[k]=text(raw[k]);if(account[k].length>2000)error("invalid-argument","Campo excede o limite.");
    }
    account.valorCentavos=raw.valorCentavos;
    const mode=text(raw.modo||"UNICA"),count=mode==="PARCELADA"?raw.parcelas:1;
    if(!["UNICA","PARCELADA"].includes(mode))error("invalid-argument","Solicitações aceitam conta única ou parcelada. Recorrência exige cadastro autorizado.");
    if(!account.descricao||!account.categoriaId||!["PAGAR","RECEBER"].includes(account.tipoMovimento)||!validCivilDate(account.vencimento)||!Number.isSafeInteger(account.valorCentavos)||!Number.isInteger(count)||count<1||(mode==="PARCELADA"&&count<2)||count>120||account.valorCentavos<count)
      error("invalid-argument","Confira descrição, categoria, valor, vencimento e parcelas.");
    let reminder={};
    if(raw.lembreteAtivo===true){
      const days=raw.lembreteDiasAntes,hour=text(raw.lembreteHora),recipients=raw.lembreteDestinatariosAuthUid;
      if(!Array.isArray(recipients)||!recipients.length||recipients.length>366||recipients.some(r=>typeof r!=="string"||!r||r.includes("/")||r.length>128)||!Number.isInteger(days)||days<0||days>365||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(hour))
        error("invalid-argument","Confira antecedência, horário e destinatários.");
      const uids=[...new Set(recipients)].sort();
      if(count*(2+uids.length)+5>490)error("resource-exhausted","Reduza as parcelas ou os destinatários para aprovar tudo atomicamente.");
      reminder={lembreteAtivo:true,lembreteDiasAntes:days,lembreteHora:hour,lembreteDestinatariosAuthUid:uids};
    }
    return {...account,modo:mode,parcelas:count,...reminder};
  }
  async function validateCreationCatalogs(tx,patch,tenantId){
    const result={...patch};
    for(const [id,name,collection] of creationCatalogs){
      const value=patch[id];if(!value){if(name)result[name]="";continue;}
      if(value.includes("/")||value.length>500)error("invalid-argument","Cadastro de referência inválido.");
      const doc=await tx.get(db.collection(collection).doc(value)),record=doc.data();
      if(!doc.exists||record?.clientePlataformaId!==tenantId||record.ativo===false)error("failed-precondition","Cadastro de referência indisponível na empresa.");
      if(name)result[name]=text(record.nome);
    }
    for(const uid of patch.lembreteDestinatariosAuthUid||[])await targetUser(uid,tenantId,tx);
    return result;
  }
  function creationDue(date,index){
    const [y,m,d]=date.split("-").map(Number),first=new Date(Date.UTC(y,m-1+index,1));
    const limit=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
    first.setUTCDate(Math.min(d,limit));return first.toISOString().slice(0,10);
  }
  async function requestCreation(data,actor){
    const {uid,user,tenantId}=actor;
    if(!canRequestCreation(user))error("permission-denied","Sem permissão para solicitar lançamento.");
    const operation=text(data.operacaoId);
    if(!/^[A-Za-z0-9_-]{8,150}$/.test(operation))error("invalid-argument","Identificador inválido.");
    const patch=creationInput(data.patch),requestId="fc_"+digest(tenantId+"|"+uid+"|"+operation);
    const signature=digest(canonical(patch)),ref=db.collection("financeiro_solicitacoes").doc(requestId);
    return db.runTransaction(async tx=>{
      const prior=await tx.get(ref);
      if(prior.exists){const prev=prior.data();if(prev.clientePlataformaId!==tenantId||prev.solicitanteAuthUid!==uid||prev.assinatura!==signature)error("failed-precondition","Identificador já utilizado com outros dados.");return {ok:true,aprovado:false,solicitacaoId:requestId,status:prev.status};}
      const fresh=await userByUid(uid,tx);
      if(!fresh||!active(fresh)||fresh.clientePlataformaId!==tenantId||!canRequestCreation(fresh))error("permission-denied","Permissão para solicitar lançamento revogada.");
      const normalized=await validateCreationCatalogs(tx,patch,tenantId),targets=(await approvers(tx,tenantId)).filter(id=>id!==uid);
      if(!targets.length)error("failed-precondition","Não há outro aprovador autorizado na empresa.");
      const request={clientePlataformaId:tenantId,tipo:"CRIACAO",status:"PENDENTE",contaId:"",patch:normalized,assinatura:signature,solicitanteAuthUid:uid,solicitanteNome:text(fresh.nome||fresh.email),criadoEmTexto:nowText(),criadoEm:ts(),atualizadoEmTexto:nowText(),atualizadoEm:ts()};
      tx.set(ref,request);
      tx.set(db.collection("financeiro_auditoria").doc("criacao_solicitada_"+requestId),{clientePlataformaId:tenantId,acao:"SOLICITAR_CRIACAO",entidadeTipo:"SOLICITACAO_FINANCEIRA",entidadeId:requestId,antes:null,depois:request,usuarioAuthUid:uid,usuarioNome:request.solicitanteNome,criadoEmTexto:nowText(),criadoEm:ts()});
      notifyApprovers(tx,targets,tenantId,requestId,"Novo lançamento solicitado",request.solicitanteNome+" solicitou criação de uma conta.");
      return {ok:true,aprovado:false,solicitacaoId:requestId,status:"PENDENTE"};
    });
  }
  async function decideCreation(tx,ref,req,actor,data,decision,reason){
    const {uid,user,tenantId}=actor,requestId=req.id;
    if(req.solicitanteAuthUid===uid)error("permission-denied","Não é permitido aprovar ou rejeitar a própria solicitação.");
    const fresh=await userByUid(uid,tx);
    if(!fresh||!active(fresh)||fresh.clientePlataformaId!==tenantId||!canApprove(fresh))error("permission-denied","Permissão de aprovação revogada.");
    const requester=await userByUid(req.solicitanteAuthUid,tx);
    let proof=null,confirmation=null,patch=null,items=[];
    if(decision==="APROVAR"){
      if(!requester||!active(requester)||requester.clientePlataformaId!==tenantId||!canRequestCreation(requester))error("failed-precondition","Solicitante inativo ou sem permissão. Rejeite e peça nova solicitação.");
      proof=await passwordProof(data,uid);confirmation=await requireUnusedProof(tx,uid,tenantId,proof);
      patch=await validateCreationCatalogs(tx,creationInput(req.patch),tenantId);
      for(let i=0;i<patch.parcelas;i++){
        const id=patch.parcelas===1?requestId:requestId+"_"+String(i+1).padStart(3,"0");
        const accountRef=db.collection("financeiro_contas").doc(id),existing=await tx.get(accountRef);
        if(existing.exists)error("failed-precondition","Já existe uma conta com este identificador.");
        items.push({id,accountRef,index:i});
      }
      const {modo,parcelas,...fields}=patch,base=Math.floor(fields.valorCentavos/parcelas),rest=fields.valorCentavos%parcelas;
      for(const item of items){
        const value=base+(item.index<rest?1:0),account={...fields,descricao:parcelas===1?fields.descricao:fields.descricao+" "+(item.index+1)+"/"+parcelas,valorCentavos:value,valorPagoCentavos:0,saldoCentavos:value,vencimento:creationDue(fields.vencimento,item.index),responsavelAuthUid:req.solicitanteAuthUid,responsavelNome:req.solicitanteNome,responsavelSolicitadoAuthUid:"",responsavelSolicitadoNome:"",recorrenciaId:"",recorrente:false,parcelamentoId:parcelas>1?requestId:"",parcelaNumero:parcelas>1?item.index+1:0,parcelasTotal:parcelas>1?parcelas:0,status:"A_VENCER",statusV27:"AGUARDANDO_VENCIMENTO",anexos:[],clientePlataformaId:tenantId,criadoPorAuthUid:req.solicitanteAuthUid,criadoPorId:requester.id,criadoPorNome:req.solicitanteNome,aprovacaoSolicitacaoId:requestId,aprovadoPorAuthUid:uid,criadoEmTexto:nowText(),criadoEm:ts(),atualizadoEmTexto:nowText(),atualizadoEm:ts()};
        tx.set(item.accountRef,account);
        for(const recipient of account.lembreteDestinatariosAuthUid||[]){
          const reminderId="lem_"+item.id+"_"+account.lembreteDiasAntes+"_"+encodeURIComponent(recipient);
          tx.set(db.collection("financeiro_lembretes").doc(reminderId),{clientePlataformaId:tenantId,contaId:item.id,diasAntes:account.lembreteDiasAntes,dataLembrete:shiftCivilDate(account.vencimento,-account.lembreteDiasAntes),horaLembrete:account.lembreteHora,vencimento:account.vencimento,descricao:account.descricao,valorCentavos:account.saldoCentavos,responsavelAuthUid:recipient,status:"PENDENTE",motivoCancelamento:"",criadoEmTexto:account.criadoEmTexto,atualizadoEmTexto:account.atualizadoEmTexto,criadoEm:account.criadoEm,atualizadoEm:account.atualizadoEm});
        }
        tx.set(db.collection("financeiro_auditoria").doc("criacao_"+item.id),{clientePlataformaId:tenantId,acao:"CRIAR_CONTA_APROVADA",entidadeTipo:"CONTA",entidadeId:item.id,antes:null,depois:account,usuarioAuthUid:uid,usuarioNome:text(fresh.nome||fresh.email),metadados:{solicitacaoId:requestId,solicitanteAuthUid:req.solicitanteAuthUid,confirmacao:"SENHA"},criadoEmTexto:nowText(),criadoEm:ts()});
      }
      tx.set(confirmation.ref,confirmation.data);
    }
    const status=decision==="APROVAR"?"APROVADA":"REJEITADA",update={status,contaId:items[0]?.id||"",contasIds:items.map(i=>i.id),decisaoPorAuthUid:uid,decisaoPorNome:text(fresh.nome||fresh.email),motivoDecisao:reason,decididoEmTexto:nowText(),decididoEm:ts(),atualizadoEmTexto:nowText(),atualizadoEm:ts(),...(confirmation?{confirmacaoDecisao:"SENHA"}:{})};
    tx.set(ref,update,{merge:true});
    tx.set(db.collection("financeiro_auditoria").doc("decisao_"+requestId),{clientePlataformaId:tenantId,acao:"SOLICITACAO_"+decision,entidadeTipo:"SOLICITACAO_FINANCEIRA",entidadeId:requestId,antes:req,depois:{...req,...update},usuarioAuthUid:uid,usuarioNome:text(fresh.nome||fresh.email),criadoEmTexto:nowText(),criadoEm:ts()});
    if(requester&&active(requester)&&requester.clientePlataformaId===tenantId)tx.set(notifyRef(req.solicitanteAuthUid,requestId+"_decision"),notification(tenantId,req.solicitanteAuthUid,canRead(requester)?{titulo:"Solicitação "+(status==="APROVADA"?"aprovada":"rejeitada"),mensagem:status==="APROVADA"?"Seu lançamento foi aprovado.":"Solicitação rejeitada: "+reason,entidadeTipo:"SOLICITACAO_FINANCEIRA",entidadeId:requestId,rota:{tela:"financeiro",aba:"aprovacoes",entidadeId:requestId}}:{titulo:"Compromisso atualizado",mensagem:"Uma solicitação foi atualizada.",entidadeTipo:"COMPROMISSO",rota:{}}));
    return {ok:true,status,contasIds:update.contasIds};
  }
  async function requestChange(data, context) {
    const actor=await session(context),{uid,user,tenantId}=actor;
    if(norm(data?.tipo)==="CRIACAO")return requestCreation(data,actor);
    if(!canEdit(user))error("permission-denied","Sem permissão para alterar lançamento.");
    const requestType=norm(data?.tipo||"EDICAO");if(!sensitiveTypes.has(requestType))error("invalid-argument","Tipo de alteração inválido.");
    const proof=await passwordProof(data,uid),operation=text(data?.operacaoId);
    if(!/^[A-Za-z0-9_-]{8,150}$/.test(operation))error("invalid-argument","Identificador da alteração inválido.");
    const isCancellation=["CANCELAMENTO","EXCLUSAO"].includes(requestType),batch=requestType==="EDICAO_LOTE",safe=safePatch(data?.patch||{}),reason=text(data?.motivo);
    if(isCancellation&&reason.length<3)error("invalid-argument","Informe o motivo do cancelamento.");
    if(!isCancellation&&!batch&&!Object.keys(safe).length)error("invalid-argument","Nenhuma alteração válida informada.");
    const signature=digest(canonical({contaId:text(data?.contaId),tipo:requestType,patch:safe,motivo:reason,lote:batch?{aPartirDe:data.aPartirDe,deslocamentoDias:data.deslocamentoDias,alvos:data.alvos}:null}));
    const opRef=confirmationRef("operacao",tenantId+"|"+uid+"|"+operation);
    return db.runTransaction(async tx=>{
      const previous=await tx.get(opRef);
      if(previous.exists){const op=previous.data();if(op.assinatura!==signature||op.usuarioAuthUid!==uid||op.clientePlataformaId!==tenantId)error("failed-precondition","Identificador já utilizado com outros dados.");return op.resultado;}
      const confirmation=await requireUnusedProof(tx,uid,tenantId,proof);
      const account=await accountById(data?.contaId,tenantId,tx);
      const plan=batch?await planBatch(tx,account,tenantId,data):null;
      const items=plan?plan.alvos:[{account,patch:validateChange(account,{...safe},isCancellation)}];
      const directAllowed=items.every(item=>text(item.account.criadoPorAuthUid)===uid&&sameBusinessDay(item.account.criadoEmTexto));
      const requestId="fe_"+digest(tenantId+"|"+uid+"|"+operation);
      const targets=directAllowed?[]:await approvers(tx,tenantId);
      const reminders=directAllowed?await prepareReminderChanges(tx,items,tenantId,isCancellation):[];
      const result=directAllowed?{ok:true,aprovado:true}:{ok:true,aprovado:false,solicitacaoId:requestId};
      if(directAllowed){
        writeReminderChanges(tx,reminders);
        for(const item of items){
          const patch=isCancellation?{status:"CANCELADA",statusV27:"CANCELADA",motivoCancelamento:reason,canceladoPorAuthUid:uid,canceladoEm:ts(),canceladoEmTexto:nowText()}:item.patch;
          applyAccountChange(tx,item.account,patch,actor,isCancellation?"CANCELAR_CONTA_MESMO_DIA":batch?"EDITAR_CONTA_LOTE":"EDITAR_CONTA_MESMO_DIA",{operacaoId:operation,confirmacao:"SENHA",autenticadoEm:proof.authTime});
        }
      }else{
        const request={clientePlataformaId:tenantId,tipo:requestType,status:"PENDENTE",contaId:account.id,patch:safe,motivo:reason,solicitanteAuthUid:uid,solicitanteNome:text(user.nome||user.email),confirmacao:"SENHA",confirmadoEm:ts(),criadoEmTexto:nowText(),criadoEm:ts(),atualizadoEmTexto:nowText(),atualizadoEm:ts()};
        if(plan)request.lote={aPartirDe:plan.aPartirDe,deslocamentoDias:plan.deslocamentoDias,patch:plan.patch,alvos:plan.alvos.map(i=>batchFingerprint(i.account))};
        tx.set(db.collection("financeiro_solicitacoes").doc(requestId),request);
        tx.set(db.collection("financeiro_auditoria").doc(),{clientePlataformaId:tenantId,acao:"SOLICITAR_ALTERACAO_COM_SENHA",entidadeTipo:"SOLICITACAO_FINANCEIRA",entidadeId:requestId,antes:null,depois:request,usuarioAuthUid:uid,usuarioNome:text(user.nome||user.email),criadoEmTexto:nowText(),criadoEm:ts()});
        notifyApprovers(tx,targets,tenantId,requestId,"Alteração financeira pendente",`${request.solicitanteNome} solicitou alteração em ${account.descricao||"um lançamento"}.`);
      }
      tx.set(confirmation.ref,confirmation.data);tx.set(opRef,{clientePlataformaId:tenantId,usuarioAuthUid:uid,assinatura:signature,resultado:result,criadoEm:ts()});
      return result;
    });
  }

  async function decide(data, context) {
    const actor=await session(context),{uid,user,tenantId}=actor; if (!canApprove(user)) error("permission-denied", "Usuário sem permissão de aprovação financeira.");
    const requestId = text(data?.solicitacaoId); if (!requestId || requestId.includes("/")) error("invalid-argument", "Solicitação inválida.");
    const decision = norm(data?.decisao); if (!["APROVAR","REJEITAR"].includes(decision)) error("invalid-argument", "Decisão inválida.");
    const reason = text(data?.motivo); if (decision === "REJEITAR" && reason.length < 3) error("invalid-argument", "Informe o motivo da rejeição.");
    const ref = db.collection("financeiro_solicitacoes").doc(requestId);
    return db.runTransaction(async tx => {
      const snap = await tx.get(ref); if (!snap.exists) error("not-found", "Solicitação não encontrada.");
      const req = { id:requestId, ...snap.data() }; if (text(req.clientePlataformaId) !== tenantId) error("permission-denied", "Solicitação fora da empresa atual."); if (norm(req.status) !== "PENDENTE") error("failed-precondition", "Solicitação já foi decidida.");
      if(norm(req.tipo)==="CRIACAO")return decideCreation(tx,ref,req,actor,data,decision,reason);
      const account = await accountById(req.contaId, tenantId, tx);
      const kind=norm(req.tipo),sensitive=decision==="APROVAR"&&sensitiveTypes.has(kind);
      const proof=sensitive?await passwordProof(data,uid):null,confirmation=proof?await requireUnusedProof(tx,uid,tenantId,proof):null;
      const plan=sensitive&&kind==="EDICAO_LOTE"?await planBatch(tx,account,tenantId,req.lote):null;
      if(sensitive&&!plan)validateChange(account,kind==="EDICAO"?safePatch(req.patch||{}):{},["CANCELAMENTO","EXCLUSAO"].includes(kind));
      const assigned = decision==="APROVAR" && norm(req.tipo)==="ATRIBUICAO" ? await targetUser(req.responsavelNovoAuthUid,tenantId,tx) : null;
      const requestActor = req.solicitanteAuthUid?await userByUid(req.solicitanteAuthUid,tx):null;
      const reminders=sensitive?await prepareReminderChanges(tx,plan?.alvos||[{account,patch:kind==="EDICAO"?safePatch(req.patch||{}):{}}],tenantId,["CANCELAMENTO","EXCLUSAO"].includes(kind)):[];
      let pagamentoAprovado = null;
      const retroativo = norm(req.tipo) === "PAGAMENTO_RETROATIVO";
      if (retroativo && decision === "REJEITAR") {
        const aplicado = await tx.get(db.collection("financeiro_pagamentos").where("aprovacaoSolicitacaoId", "==", requestId).limit(1));
        if (!aplicado.empty) error("failed-precondition", "Já existe uma baixa vinculada. Confira a solicitação antes de rejeitar.");
      }
      if (decision === "APROVAR" && retroativo) {
        if (text(req.pagamentoEntrada?.contaId) !== text(req.contaId)) error("failed-precondition", "Conta da baixa não corresponde à solicitação.");
        if (!pagamentosFinanceirosEmpresariais?.registrarPagamentoAprovado) error("failed-precondition", "Serviço de pagamento aprovado indisponível.");
        pagamentoAprovado = await pagamentosFinanceirosEmpresariais.registrarPagamentoAprovado(req.pagamentoEntrada || {}, context, {
          transaction:tx, aprovacaoSolicitacaoId:requestId, solicitanteOriginalAuthUid:text(req.solicitanteAuthUid), solicitanteOriginalNome:text(req.solicitanteNome),
          aprovadoPorAuthUid:uid, aprovadoPorNome:text(user.nome || user.nomeCompleto || user.email)
        });
      }
      if (decision === "APROVAR") {
        writeReminderChanges(tx,reminders);
        if (norm(req.tipo) === "ATRIBUICAO") tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelAuthUid:req.responsavelNovoAuthUid, responsavelNome:req.responsavelNovoNome, responsavelSolicitadoAuthUid:"", responsavelSolicitadoNome:"", atribuicaoStatus:"APROVADA", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
        else if (["CANCELAMENTO","EXCLUSAO"].includes(kind)) {
          applyAccountChange(tx,account,{status:"CANCELADA",statusV27:"CANCELADA",motivoCancelamento:text(req.motivo||"Cancelamento aprovado"),canceladoPorAuthUid:uid,canceladoEm:ts(),canceladoEmTexto:nowText()},actor,"CANCELAR_CONTA_APROVADA",{solicitacaoId:requestId,confirmacao:"SENHA"});
        } else if(kind==="EDICAO_LOTE"){
          for(const item of plan.alvos)applyAccountChange(tx,item.account,item.patch,actor,"EDITAR_CONTA_LOTE_APROVADA",{solicitacaoId:requestId,confirmacao:"SENHA"});
        } else if (norm(req.tipo) === "PAGAMENTO_RETROATIVO") {
          // O pagamento foi preparado na mesma transação pelo serviço acima.
        } else if(kind==="EDICAO") {
          applyAccountChange(tx,account,validateChange(account,safePatch(req.patch||{})),actor,"EDITAR_CONTA_APROVADA",{solicitacaoId:requestId,confirmacao:"SENHA"});
        } else error("failed-precondition","Tipo de solicitação inválido.");
      } else if (norm(req.tipo) === "ATRIBUICAO") tx.set(db.collection("financeiro_contas").doc(account.id), { responsavelSolicitadoAuthUid:"", responsavelSolicitadoNome:"", atribuicaoStatus:"REJEITADA", atualizadoEm:ts(), atualizadoEmTexto:nowText() }, { merge:true });
      if(confirmation)tx.set(confirmation.ref,confirmation.data);
      tx.set(ref, { ...(confirmation?{confirmacaoDecisao:"SENHA"}:{}),status:decision === "APROVAR" ? "APROVADA" : "REJEITADA", decisaoPorAuthUid:uid, decisaoPorNome:text(user.nome || user.email), motivoDecisao:reason, pagamentoId:text(pagamentoAprovado?.pagamentoId), decididoEmTexto:nowText(), decididoEm:ts(), atualizadoEmTexto:nowText(), atualizadoEm:ts() }, { merge:true });
      const requester = text(req.solicitanteAuthUid); if (requester && requestActor && active(requestActor) && text(requestActor.clientePlataformaId)===tenantId) tx.set(notifyRef(requester, `${requestId}_decision`), notification(tenantId, requester, canRead(requestActor)?{ tipo:decision === "APROVAR" ? "FINANCEIRO_APROVADO" : "FINANCEIRO_REJEITADO", titulo:decision === "APROVAR" ? "Solicitação aprovada" : "Solicitação rejeitada", mensagem:decision === "APROVAR" ? `A solicitação sobre ${account.descricao || "o lançamento"} foi aprovada.` : `A solicitação foi rejeitada: ${reason}`, entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId }:{tipo:"COMPROMISSO_ATUALIZADO",titulo:"Compromisso atualizado",mensagem:"Uma solicitação foi atualizada. Consulte o responsável da empresa.",entidadeTipo:"COMPROMISSO",rota:{}}), { merge:false });
      if (assigned) tx.set(notifyRef(req.responsavelNovoAuthUid, `${requestId}_assigned`), notification(tenantId, req.responsavelNovoAuthUid, canRead(assigned)?{ tipo:"FINANCEIRO_ATRIBUIDO", titulo:"Lançamento atribuído a você", mensagem:"Existe um compromisso sob sua responsabilidade.", entidadeId:account.id }:{tipo:"COMPROMISSO_ATRIBUIDO",titulo:"Compromisso atribuído",mensagem:"Você tem um compromisso atribuído. Consulte o responsável da empresa.",entidadeTipo:"COMPROMISSO",rota:{}}), { merge:false });
      tx.set(db.collection("financeiro_auditoria").doc(`audit_${idSafe(requestId)}_${Date.now()}`), { clientePlataformaId:tenantId, acao:`SOLICITACAO_${decision}`, entidadeTipo:"SOLICITACAO_FINANCEIRA", entidadeId:requestId, antes:req, depois:{...req,status:decision === "APROVAR" ? "APROVADA" : "REJEITADA",decisaoPorAuthUid:uid,decisaoPorNome:text(user.nome||user.email),...(confirmation?{confirmacaoDecisao:"SENHA"}:{})}, usuarioAuthUid:uid, usuarioNome:text(user.nome || user.email), criadoEmTexto:nowText(), criadoEm:ts() });
      return { ok:true, status:decision === "APROVAR" ? "APROVADA" : "REJEITADA" };
    });
  }

  async function reversePayment(data, context) {
    const { uid, user, tenantId } = await session(context); if (!canReverse(user)) error("permission-denied", "Somente Gerente ou Master Local pode estornar pagamento.");
    const paymentId = text(data?.pagamentoId), reason = text(data?.motivo); if (!paymentId || paymentId.includes("/")) error("invalid-argument", "Pagamento inválido."); if (reason.length < 3) error("invalid-argument", "Motivo do estorno é obrigatório.");
    const paymentRef = db.collection("financeiro_pagamentos").doc(paymentId); let result;
    await db.runTransaction(async tx => {
      const paySnap = await tx.get(paymentRef); if (!paySnap.exists) error("not-found", "Pagamento não encontrado."); const pay = paySnap.data(); if (text(pay.clientePlataformaId) !== tenantId) error("permission-denied", "Pagamento fora da empresa atual."); if (pay.estornado === true) error("failed-precondition", "Pagamento já foi estornado.");
      const accountRef = db.collection("financeiro_contas").doc(text(pay.contaId)); const accSnap = await tx.get(accountRef); if (!accSnap.exists) error("not-found", "Conta vinculada não encontrada."); const account=accSnap.data(); if(text(account.clientePlataformaId)!==tenantId)error("permission-denied","Conta fora da empresa atual.");
      const linkedId=text(pay.saldoReprogramadoContaId); let linked=null, linkedRef=null; if(linkedId){linkedRef=db.collection("financeiro_contas").doc(linkedId);const linkedSnap=await tx.get(linkedRef);if(linkedSnap.exists){linked=linkedSnap.data();if(Number(linked.valorPagoCentavos||0)>0)error("failed-precondition","O saldo reprogramado já recebeu pagamento e precisa ser tratado antes do estorno.");}}
      const amount=Number(pay.valorPagoCentavos||0), paidAfter=Math.max(0,Number(account.valorPagoCentavos||0)-amount); const balanceBefore=Number(pay.valorPrevistoSaldoCentavos||0); const restoredBalance=Math.max(balanceBefore, Number(account.saldoCentavos||0)+amount); const status=paidAfter>0?"PARCIALMENTE_PAGA":"A_VENCER";
      tx.set(accountRef,{valorPagoCentavos:paidAfter,saldoCentavos:restoredBalance,status,statusV27:paidAfter>0?"PAGAMENTO_PARCIAL":"AGUARDANDO_VENCIMENTO",atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
      if(linkedRef&&linked)tx.set(linkedRef,{status:"CANCELADA",statusV27:"CANCELADA",motivoCancelamento:`Estorno do pagamento ${paymentId}`,canceladoPorAuthUid:uid,canceladoEm:ts(),canceladoEmTexto:nowText(),atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
      tx.set(paymentRef,{estornado:true,status:"ESTORNADO",motivoEstorno:reason,estornadoPorAuthUid:uid,estornadoPorNome:text(user.nome||user.email),estornadoEm:ts(),estornadoEmTexto:nowText(),atualizadoEm:ts(),atualizadoEmTexto:nowText()},{merge:true});
      result={contaId:text(pay.contaId),saldoCentavos:restoredBalance,status};
      tx.set(db.collection("financeiro_auditoria").doc(),{clientePlataformaId:tenantId,acao:"ESTORNAR_PAGAMENTO",entidadeTipo:"PAGAMENTO",entidadeId:paymentId,depois:{...result,motivo:reason},usuarioAuthUid:uid,usuarioNome:text(user.nome||user.email),criadoEmTexto:nowText(),criadoEm:ts()});
    });
    return {ok:true,...result};
  }

  return { listarResponsaveis:listAssignedUsers, solicitarAtribuicao:requestAssignment, solicitarAlteracao:requestChange, decidirSolicitacao:decide, estornarPagamento:reversePayment };
}

module.exports = { criarFluxosFinanceirosV27 };
