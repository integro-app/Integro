(function (global) {
  "use strict";
  if (global.__INTEGRO_NOTIFICATION_SERVICE_INSTALLED__ && global.IntegroNotifications) return;
  global.__INTEGRO_NOTIFICATION_SERVICE_INSTALLED__ = true;

  let unsubscribeRealtime = null;
  let currentAuthUid = "";
  let currentTenantId = "";
  let initialSnapshotReceived = false, listenerGeneration=0;
  let emptyTrashRequest=null;
  const discardedNotificationIds=new Set();
  let confirmation={uid:"",tenant:"",profile:"",confirmed:false,error:false};
  const text = value => String(value ?? "").trim();
  const upper = value => text(value).toUpperCase();

  function db() { return global.db || global.firebase?.firestore?.() || null; }
  function user() { return global.State?.getUsuario?.() || global.obterUsuarioAtual?.() || global.usuarioLogado || global.usuarioAtual || null; }
  function authUid() { return text(global.firebase?.auth?.()?.currentUser?.uid || user()?.authUid || user()?.uid); }
  function tenantId() {
    const u = user() || {};
    return text(global.State?.getTenantId?.() || u.clientePlataformaId || u.tenantId || u.empresaId);
  }
  function serverTimestamp() { return global.firebase?.firestore?.FieldValue?.serverTimestamp?.() || new Date(); }
  function timestampValue(value) {
    if (value?.toMillis) return value.toMillis();
    if (value?.seconds) return value.seconds * 1000;
    const date = new Date(value || 0);
    return Number.isFinite(date.getTime()) ? date.getTime() : 0;
  }
  function sortNotifications(a, b) { return timestampValue(b.criadoEm || b.atualizadoEm || b.criadoEmTexto) - timestampValue(a.criadoEm || a.atualizadoEm || a.criadoEmTexto); }
  function normalize(notification = {}) {
    const destinatarioAuthUid = text(notification.destinatarioAuthUid);
    return {
      ...notification,
      destinatarioAuthUid,
      tenantId: text(notification.tenantId || notification.clientePlataformaId),
      clientePlataformaId: text(notification.clientePlataformaId || notification.tenantId),
      categoria: upper(notification.categoria || notification.origemTipo || "SISTEMA"),
      prioridade: upper(notification.prioridade || "NORMAL"),
      lida: notification.lida === true || upper(notification.status) === "LIDA",
      excluida: notification.excluida === true || notification.excluido === true || notification.naLixeira === true
    };
  }
  function belongs(notification, uid = authUid(), tenant = tenantId()) {
    const item = normalize(notification);
    if (!uid || item.destinatarioAuthUid !== uid || item.descartadaDefinitivamente === true) return false;
    if (user()?.tipoUsuario === "master_global") return item.tipo === "INADIMPLENCIA_ASSINATURA" && item.origemTipo === "ASSINATURA_PLATAFORMA";
    if (tenant && item.clientePlataformaId && item.clientePlataformaId !== tenant) return false;
    return upper(item.tipo) !== "MENSAGEM_CHAT" && upper(item.origemTipo) !== "CHAT_INTERNO";
  }
  function storeSet(list) {
    const filtered = (list || []).map(normalize).filter(item => belongs(item)&&!discardedNotificationIds.has(item.id)).sort(sortNotifications);
    global.IntegroNotificationStore?.set?.(filtered);
    global.notificacoesLayout = filtered.filter(item => !item.excluida);
    global.notificacoesCache = filtered;
    return filtered;
  }

  function status(){
    const same=confirmation.uid===authUid()&&confirmation.tenant===tenantId()&&confirmation.profile===text(user()?.tipoUsuario);
    return {confirmed:same&&confirmation.confirmed,error:same&&confirmation.error};
  }
  function setStatus(uid,tenant,confirmed,error,emit=true){
    if(uid!==authUid()||tenant!==tenantId())return;
    confirmation={uid,tenant,profile:text(user()?.tipoUsuario),confirmed,error};
    if(emit&&typeof global.CustomEvent==="function")document.dispatchEvent?.(new global.CustomEvent("integro-notification-status"));
  }
  function ownQuery(database,tenant,uid,limit){
    return database.collection("notificacoes").where("clientePlataformaId", "==", tenant)
      .where("destinatarioAuthUid", "==", uid).orderBy("criadoEm", "desc").limit(limit);
  }
  async function list(options = {}) {
    const database = db();
    const uid = authUid(),tenant=tenantId();
    if (!database || !uid) return [];
    const limit = Math.max(1, Math.min(Number(options.limit || 100), 200));
    const profile=text(user()?.tipoUsuario);
    if(profile!=="master_global"&&!tenant)return [];
    if((currentAuthUid&&currentAuthUid!==uid)||(currentTenantId&&currentTenantId!==tenant))unsubscribe();
    try{
      let rows;
      if(profile==="master_global"){
        const r=await global.firebase.app().functions("southamerica-east1").httpsCallable("consultarAvisosAssinaturaPlataforma")({});
        rows=r.data.notificacoes;
      }else{
        const snapshot=await ownQuery(database,tenant,uid,limit).get({source:"server"});
        if(snapshot.metadata?.fromCache||snapshot.metadata?.hasPendingWrites)throw Error("Notificações ainda não confirmadas.");
        rows=snapshot.docs.map(doc=>({id:doc.id,...doc.data()}));
      }
      if(uid!==authUid()||tenant!==tenantId()||profile!==text(user()?.tipoUsuario))return [];
      setStatus(uid,tenant,true,false,false);
      const result=storeSet(rows);
      setStatus(uid,tenant,true,false);
      // O listener Firestore termina definitivamente após um erro. A
      // atualização manual bem-sucedida restaura o tempo real.
      if(profile!=="master_global"&&!unsubscribeRealtime)subscribe();
      return result;
    }catch(error){
      if(uid===authUid()&&tenant===tenantId()&&profile===text(user()?.tipoUsuario))setStatus(uid,tenant,status().confirmed,true);
      throw error;
    }
  }

  function soundAllowed() {
    const u = user() || {};
    if (u.notificacoesSilenciadas === true || u.silenciarNotificacoes === true) return false;
    return (global.configuracoesEmpresa || global.configEmpresa || {})?.notificacoes?.somPadraoAtivo !== false;
  }

  let notificationAudio=null;
  const recentNotificationIds=new Set();
  function unlockNotificationAudio(){
    if(!soundAllowed())return;
    const Audio=global.AudioContext||global.webkitAudioContext;if(!Audio)return;
    try{notificationAudio ||= new Audio();if(notificationAudio.state==="suspended")notificationAudio.resume().catch(()=>{});}catch(_){}
  }
  if(typeof document!=="undefined"){
    document.addEventListener("pointerdown",unlockNotificationAudio,{passive:true});
    document.addEventListener("keydown",unlockNotificationAudio,{passive:true});
  }
  function playNotificationSound(){
    if(!soundAllowed()||!notificationAudio||notificationAudio.state!=="running")return;
    try{
      const time=notificationAudio.currentTime,osc=notificationAudio.createOscillator(),gain=notificationAudio.createGain();
      osc.type="sine";osc.frequency.setValueAtTime(760,time);osc.frequency.setValueAtTime(1040,time+0.09);
      gain.gain.setValueAtTime(0.001,time);gain.gain.exponentialRampToValueAtTime(0.11,time+0.02);gain.gain.exponentialRampToValueAtTime(0.001,time+0.22);
      osc.connect(gain);gain.connect(notificationAudio.destination);osc.start(time);osc.stop(time+0.23);
      osc.onended=()=>{osc.disconnect();gain.disconnect();};
    }catch(_){}
  }

  function subscribe() {
    if (user()?.tipoUsuario === "master_global") { unsubscribe(); list().catch(e=>console.warn("[ÍNTEGRO] Avisos de assinatura indisponíveis.",e)); return function() {}; }
    const database=db(),uid=authUid(),tenant=tenantId();
    if(!database||!uid||!tenant||typeof database.collection!=="function"){unsubscribe();return function() {};}
    if(unsubscribeRealtime&&currentAuthUid===uid&&currentTenantId===tenant)return unsubscribeRealtime;
    if((currentAuthUid&&currentAuthUid!==uid)||(currentTenantId&&currentTenantId!==tenant))unsubscribe();
    currentAuthUid=uid;currentTenantId=tenant;initialSnapshotReceived=false;
    const generation=++listenerGeneration;
    const active=()=>generation===listenerGeneration&&uid===authUid()&&tenant===tenantId();
    const failed=error=>{
      if(!active())return;
      ++listenerGeneration;unsubscribeRealtime=null;initialSnapshotReceived=false;
      setStatus(uid,tenant,status().confirmed,true);
      console.warn("[ÍNTEGRO] Listener de notificações falhou.",error);
    };
    try{
      const off=ownQuery(database,tenant,uid,100).onSnapshot({includeMetadataChanges:true},snapshot=>{
        if(!active()||snapshot.metadata?.fromCache===true||snapshot.metadata?.hasPendingWrites===true)return;
        const items=snapshot.docs.map(doc=>({id:doc.id,...doc.data()}));
        // Comparar IDs de fotografias confirmadas, não docChanges: o mesmo
        // documento pode ter aparecido primeiro em cache e depois no servidor.
        if(initialSnapshotReceived&&items.map(normalize).some(item=>belongs(item)&&!item.excluida&&!item.lida&&!recentNotificationIds.has(item.id)))playNotificationSound();
        for(const item of items)recentNotificationIds.add(item.id);
        initialSnapshotReceived=true;
        setStatus(uid,tenant,true,false,false);storeSet(items);setStatus(uid,tenant,true,false);
      },failed);
      if(generation===listenerGeneration)unsubscribeRealtime=off;else off?.();
    }catch(error){failed(error);}
    return unsubscribeRealtime||function(){};
  }

  function unsubscribe() {
    ++listenerGeneration;
    try { unsubscribeRealtime?.(); } catch (_) {}
    unsubscribeRealtime = null;
    currentAuthUid = "";
    currentTenantId = "";
    initialSnapshotReceived = false;
    confirmation={uid:"",tenant:"",profile:"",confirmed:false,error:false};
    recentNotificationIds.clear();
    discardedNotificationIds.clear();
    global.IntegroNotificationStore?.clear?.();
    global.notificacoesLayout = [];
    global.notificacoesCache = [];
  }

  async function updateOwn(id, patch) {
    const database = db();
    if (!database || !id) throw new Error("Notificação inválida.");
    if (user()?.tipoUsuario === "master_global") { if (Object.keys(patch).some(k=>!["lida","status","lidaEm","lidaPor"].includes(k))) throw new Error("Avisos de assinatura não podem ser excluídos."); await global.firebase.app().functions("southamerica-east1").httpsCallable("marcarAvisoAssinaturaPlataforma")({faturaId:id,lida:patch.lida}); return true; }
    const uid = authUid(), tenant = tenantId();
    const ref = database.collection("notificacoes").doc(id);
    const snap = await ref.get({ source: "server" });
    if (!snap.exists || !belongs(snap.data(), uid, tenant) || uid !== authUid() || tenant !== tenantId()) throw new Error("Notificação indisponível ou fora do seu acesso.");
    await ref.update({ ...patch, atualizadoEm: serverTimestamp(), atualizadoEmTexto: new Date().toISOString() });
    if (uid === authUid() && tenant === tenantId()) {
      const state = global.IntegroNotificationStore?.snapshot?.();
      const list = [...(state?.items || []), ...(state?.trashItems || [])];
      storeSet(list.map(item => item.id === id ? { ...item, ...patch } : item));
    }
    return true;
  }
  async function markRead(id) { return updateOwn(id, { lida: true, status: "LIDA", lidaEm: serverTimestamp(), lidaPor: authUid() }); }
  async function markUnread(id) { return updateOwn(id, { lida: false, status: "PENDENTE", lidaEm: null, lidaPor: "" }); }
  async function remove(id) {
    return updateOwn(id, { excluida: true, excluido: true, excluidaEm: serverTimestamp(), excluidaEmTexto: new Date().toISOString(), excluidaPor: authUid() });
  }
  async function restore(id) {
    return updateOwn(id, { excluida: false, excluido: false, naLixeira: false });
  }

  // Consulta integral da lixeira do destinatário, não só o cache de 100
  // recentes. Cursor por ID inclui também notificações legadas sem criadoEm.
  async function emptyTrash() {
    const database=db(),uid=authUid(),tenant=tenantId(),profile=text(user()?.tipoUsuario);
    if(!database||!uid||!tenant||text(global.firebase?.auth?.()?.currentUser?.uid)!==uid||profile==="master_global")throw Error("Lixeira indisponível para este acesso.");
    if(emptyTrashRequest)throw Error("Já existe uma operação de descarte em andamento.");
    const request={uid,tenant,profile};
    emptyTrashRequest=request;
    const verify=()=>{
      if(emptyTrashRequest!==request||authUid()!==uid||text(global.firebase?.auth?.()?.currentUser?.uid)!==uid||tenantId()!==tenant||text(user()?.tipoUsuario)!==profile)
        throw Error("A sessão mudou. Nenhum novo descarte será executado.");
    };
    const eligible=data=>data?.clientePlataformaId===tenant&&data?.destinatarioAuthUid===uid&&
      data.descartadaDefinitivamente!==true&&normalize(data).excluida&&belongs(data,uid,tenant)&&
      !["INADIMPLENCIA_ASSINATURA","MENSAGEM_CHAT"].includes(upper(data.tipo))&&
      !["ASSINATURA_PLATAFORMA","CHAT_INTERNO"].includes(upper(data.origemTipo));
    let discarded=0,cursor=null;
    try {
      for(;;){
        verify();
        const pageSize=100;
        let query=database.collection("notificacoes").where("clientePlataformaId","==",tenant)
          .where("destinatarioAuthUid","==",uid).orderBy(global.firebase.firestore.FieldPath.documentId()).limit(pageSize);
        if(cursor)query=query.startAfter(cursor);
        const page=await query.get({source:"server"});
        verify();
        if(page.metadata?.fromCache||page.metadata?.hasPendingWrites)throw Error("Lixeira não confirmada pelo servidor.");
        if(!page.docs.length)break;
        const candidates=page.docs.filter(doc=>eligible(doc.data()));
        // Firestore revalida os documentos em cada transação; a restauração
        // concorrente não pode transformar uma notificação ativa em descarte.
        for(let i=0;i<candidates.length;i+=10){
          verify();
          const refs=candidates.slice(i,i+10).map(d=>database.collection("notificacoes").doc(d.id));
          const ids=await database.runTransaction(async tx=>{
            verify();
            const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)));
            verify();
            const result=[];
            snapshots.forEach((snap,index)=>{
              if(!snap.exists||!eligible(snap.data()))return;
              const original=snap.data();
              // Legados já excluídos passam a usar a política existente de
              // expurgo: manter data anterior, preencher só quando ausente.
              const patch={descartadaDefinitivamente:true,descartadaEm:serverTimestamp(),descartadaPor:uid,excluida:true};
              if(original.excluidaEm==null&&!original.excluidaEmTexto)patch.excluidaEm=serverTimestamp();
              tx.update(refs[index],patch);
              result.push(snap.id);
            });
            return result;
          });
          discarded+=ids.length;
          verify();
          ids.forEach(id=>discardedNotificationIds.add(id));
          const marked=new Set(ids),state=global.IntegroNotificationStore?.snapshot?.();
          storeSet((state?.allItems||[...(state?.items||[]),...(state?.trashItems||[])]).filter(item=>!marked.has(item.id)));
        }
        if(page.docs.length<pageSize)break;
        const next=page.docs[page.docs.length-1].id;
        if(!next||next===cursor)throw Error("A paginação da lixeira não avançou.");
        cursor=next;
      }
      verify();
      return {descartadas:discarded};
    }catch(error){
      const failure=new Error(error.message||"Não foi possível concluir o descarte.");
      failure.descartadas=discarded;
      throw failure;
    }finally{if(emptyTrashRequest===request)emptyTrashRequest=null;}
  }

  function safeId(value) { return text(value).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 220); }
  function routeFor(input = {}) {
    if (input.rota) return input.rota;
    const type = upper(input.tipo || input.origemTipo);
    if (type.includes("TRANSFERENCIA_CLIENTE")) return { tela: "clientes", aba: "carteira", entidadeId: text(input.entidadeId || input.clienteOperacionalId), acao: "CLIENTE_360" };
    if (type.includes("LEAD") || input.indicacaoId) return { tela: "clientes", aba: "leads", entidadeId: text(input.clienteOperacionalId || input.entidadeId), acao: "ABRIR_DRAWER" };
    if (input.clienteOperacionalId) return { tela: "clientes", aba: "carteira", entidadeId: text(input.clienteOperacionalId), acao: "CLIENTE_360" };
    if (type.includes("MOVIMENT") || input.movimentacaoId || input.solicitacaoId) return { tela: "movimentacoes", entidadeId: text(input.movimentacaoId || input.solicitacaoId), acao: "ABRIR_DETALHE" };
    if (type.includes("TRANSFERENCIA_CLIENTE")) return { tela: "clientes", aba: "clientes", entidadeId: text(input.entidadeId), acao: "ABRIR_DRAWER" };
    if (type.includes("TRANSFERENCIA_LEAD")) return { tela: "clientes", aba: "leads", entidadeId: text(input.entidadeId), acao: "ABRIR_DRAWER" };
    return { tela: text(input.origemTela) };
  }

  async function emit(input = {}, options = {}) {
    const database = options.db || db();
    if (!database) throw new Error("Firestore indisponível para notificações.");
    const destinatarioAuthUid = text(input.destinatarioAuthUid);
    const tenant = text(input.clientePlataformaId || input.tenantId || tenantId());
    if (!destinatarioAuthUid) throw new Error("destinatarioAuthUid é obrigatório.");
    if (!tenant) throw new Error("tenantId é obrigatório.");
    const eventId = text(input.eventoId || input.atribuicaoId || input.origemEventoId || input.origemId || input.indicacaoId || input.solicitacaoId || Date.now());
    const idempotencyKey = text(input.idempotencyKey || `${upper(input.tipo || "SISTEMA")}:${eventId}:${destinatarioAuthUid}`);
    const id = safeId(`notif_${idempotencyKey}`);
    const ref = database.collection("notificacoes").doc(id);
    const existing = await ref.get();
    if (existing.exists && existing.data()?.idempotencyKey === idempotencyKey) return { id, created: false };
    const payload = {
      clientePlataformaId: tenant, tenantId: tenant, destinatarioAuthUid,
      destinatarioUsuarioId: text(input.destinatarioUsuarioId || input.vendedorDocumentoId),
      tipo: upper(input.tipo || "SISTEMA"), categoria: upper(input.categoria || input.origemTipo || "SISTEMA"), prioridade: upper(input.prioridade || "NORMAL"),
      titulo: text(input.titulo || "Notificação"), mensagem: text(input.mensagem),
      origemModulo: upper(input.origemModulo || input.origemTela), origemEvento: upper(input.origemEvento || input.tipo), origemTipo: upper(input.origemTipo), origemId: text(input.origemId || eventId),
      entidadeTipo: upper(input.entidadeTipo || (input.indicacaoId ? "LEAD" : input.movimentacaoId ? "MOVIMENTACAO" : "")), entidadeId: text(input.entidadeId || input.clienteOperacionalId || input.movimentacaoId || input.solicitacaoId),
      indicacaoId: text(input.indicacaoId), clienteOperacionalId: text(input.clienteOperacionalId), solicitacaoId: text(input.solicitacaoId), movimentacaoId: text(input.movimentacaoId), caixaId: text(input.caixaId),
      rota: routeFor(input), idempotencyKey, eventoId: eventId,
      lida: false, excluida: false, excluido: false, status: "PENDENTE", ativo: true,
      criadoPorAuthUid: text(input.criadoPorAuthUid || authUid()), criadoPorNome: text(input.criadoPorNome),
      criadoEm: serverTimestamp(), criadoEmTexto: new Date().toISOString(), atualizadoEm: serverTimestamp(), atualizadoEmTexto: new Date().toISOString()
    };
    await ref.set(payload, { merge: false });
    return { id, created: true, payload };
  }

  async function open(notification) {
    if (!notification?.id || normalize(notification).excluida || !belongs(notification)) return false;
    const opened = await global.IntegroNotificationRouter?.open?.(notification) || false;
    if (opened && notification.lida !== true) markRead(notification.id).catch(error => { console.warn("[ÍNTEGRO] Não foi possível marcar a notificação como lida.", error); global.notificarIntegro?.("Não foi possível atualizar a leitura da notificação. Tente novamente.", "warning"); });
    return opened;
  }
  function install() { const uid = authUid(); if (!uid) return false; subscribe(); return true; }

  const api = Object.freeze({ list, subscribe, unsubscribe, markRead, markUnread, remove, restore, emptyTrash, emit, open, install, belongs, normalize, get status() { return status(); }, get authUid() { return authUid(); }, get tenantId() { return tenantId(); } });
  global.IntegroNotifications = api;

  document.addEventListener("usuario-validado", () => setTimeout(install, 0));
  document.addEventListener("integro-painel-permissoes-aplicadas", () => setTimeout(install, 0));
  global.addEventListener?.("beforeunload", unsubscribe);
  global.firebase?.auth?.()?.onAuthStateChanged?.(usuario => { if (!usuario) unsubscribe(); });
})(window);

