"use strict";

function criarProcessadorLembretesFinanceiros({ functions, admin, db, clock=()=>new Date() }) {
  function texto(value) { return String(value ?? "").trim(); }
  function dataSaoPaulo(date = new Date()) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(date);
  }
  function diasEntre(inicio, fim) {
    const a = new Date(`${inicio}T12:00:00-03:00`);
    const b = new Date(`${fim}T12:00:00-03:00`);
    return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000));
  }
  function ativo(user = {}) {
    return user.acessoLiberado === true && user.ativo!==false && !["BLOQUEADO", "INATIVO", "SUSPENSO","EXCLUIDO"].includes(texto(user.status).toUpperCase());
  }
  function perfilFinanceiro(user = {}) {
    const role = texto(user.tipoUsuario).toLowerCase();
    const cargo = texto(user.cargoChave).toLowerCase();
    return role === "financeiro" || cargo === "financeiro" || role === "master_local";
  }
  function notificationId(reminderId, uid) {
    return `cfe_lembrete_${reminderId}_${uid}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 1400);
  }
  function notificationPayload({ reminder, account, uid, today }) {
    const due = texto(account.vencimento || reminder.vencimento);
    const overdue = due && due < today;
    const days = overdue ? diasEntre(due, today) : Math.max(0, Number(reminder.diasAntes || 0));
    const amount = Math.max(0, Number(account.saldoCentavos ?? account.valorCentavos ?? reminder.valorCentavos ?? 0));
    const title = overdue ? "Conta vencida" : days === 0 ? "Conta vence hoje" : "Lembrete de pagamento";
    const prefix = overdue ? `Vencida há ${days} dia(s)` : days === 0 ? "Vence hoje" : `Vence em ${days} dia(s)`;
    const entityId = texto(reminder.contaId);
    const eventId = `LEMBRETE_CONTA:${reminder.id || ""}:${reminder.dataLembrete || today}`;
    return {
      clientePlataformaId: texto(reminder.clientePlataformaId),
      tenantId: texto(reminder.clientePlataformaId),
      tipo: overdue ? "CONTA_FINANCEIRA_VENCIDA" : "CONTA_FINANCEIRA_LEMBRETE",
      categoria: "CONTROLE_FINANCEIRO",
      prioridade: overdue ? "ALTA" : "NORMAL",
      titulo: title,
      mensagem: `${prefix} — ${texto(account.descricao || reminder.descricao || "Conta")} — ${(amount / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`,
      origemTela: "financeiro",
      origemModulo: "CONTROLE_FINANCEIRO",
      origemEvento: overdue ? "CONTA_VENCIDA" : "LEMBRETE_CONTA",
      origemTipo: "CONTA_FINANCEIRA",
      origemId: entityId,
      entidadeTipo: "CONTA_FINANCEIRA",
      entidadeId: entityId,
      contaFinanceiraId: entityId,
      eventoId: eventId,
      idempotencyKey: `${eventId}:${uid}`,
      rota: { tela: "financeiro", modulo: "CONTROLE_FINANCEIRO", entidadeId: entityId, acao: "ABRIR_DETALHE" },
      acaoTipo: "ABRIR_CONTA_FINANCEIRA",
      usuarioId: uid,
      destinatarioId: uid,
      destinatarioAuthUid: uid,
      publico: "",
      lida: false,
      excluido: false,
      excluida: false,
      status: "PENDENTE",
      ativo: true,
      criadoPorId: "SISTEMA",
      criadoPorAuthUid: "SISTEMA",
      criadoPorNome: "ÍNTEGRO",
      criadoEmTexto: new Date().toISOString(),
      criadoEm: admin.firestore.FieldValue.serverTimestamp(),
      atualizadoEm: admin.firestore.FieldValue.serverTimestamp()
    };
  }

  async function destinatariosTenant(tenant, cache) {
    if (cache.has(tenant)) return cache.get(tenant);
    const snap = await db.collection("usuarios").where("clientePlataformaId", "==", tenant).limit(1000).get();
    const list = snap.docs
      .map(doc => ({ id: doc.id, ...doc.data() }))
      .filter(user => ativo(user) && perfilFinanceiro(user))
      .map(user => texto(user.authUid || user.uid || user.id))
      .filter(Boolean);
    cache.set(tenant, [...new Set(list)]);
    return cache.get(tenant);
  }

  async function destinatarios(reminder, cache) {
    const explicit = texto(reminder.responsavelAuthUid);
    if (explicit) {
      const snap = await db.collection("usuarios").doc(explicit).get();
      if (snap.exists) {
        const user = snap.data() || {};
        if (ativo(user) && texto(user.clientePlataformaId) === texto(reminder.clientePlataformaId)) return [explicit];
      }
      return []; // Não redirecionar um aviso individual a outros funcionários.
    }
    return destinatariosTenant(texto(reminder.clientePlataformaId), cache);
  }

  async function processar() {
    const now=clock(),today=dataSaoPaulo(now),hora=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
    const snap = await db.collection("financeiro_lembretes").where("status","==","PENDENTE").where("dataLembrete", "<=", today).limit(1000).get();
    const cache = new Map();
    let remindersProcessed = 0;
    let notificationsWritten = 0;

    for (const reminderDoc of snap.docs) {
      const reminder = { id: reminderDoc.id, ...reminderDoc.data() };
      if (texto(reminder.status).toUpperCase() !== "PENDENTE" || reminder.excluido === true) continue;
      if(reminder.dataLembrete===today&&reminder.horaLembrete&&reminder.horaLembrete>hora)continue;
      const accountId = texto(reminder.contaId);
      if (!accountId) continue;
      const accountSnap = await db.collection("financeiro_contas").doc(accountId).get();
      if (!accountSnap.exists) continue;
      const account = accountSnap.data() || {};
      if (texto(account.clientePlataformaId) !== texto(reminder.clientePlataformaId)) continue;
      if (["PAGA", "CANCELADA"].includes(texto(account.status).toUpperCase()) || Number(account.saldoCentavos || 0) <= 0) {
        await reminderDoc.ref.set({ status: "CANCELADO", motivoCancelamento: "CONTA_QUITADA_OU_CANCELADA", atualizadoEm: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        continue;
      }

      const recipients = await destinatarios({...reminder,responsavelAuthUid:reminder.responsavelAuthUid||account.responsavelAuthUid}, cache);
      if (!recipients.length) continue;
      const deliveries=[];
      for (const uid of recipients) {
        const recipient=await db.collection("usuarios").doc(uid).get();
        const user=recipient.exists?recipient.data():null;
        if(!user||!ativo(user)||texto(user.clientePlataformaId)!==texto(reminder.clientePlataformaId))continue;
        const allowed=texto(user.tipoUsuario||user.cargoChave).toLowerCase()==="master_local"||(user.usarPermissoesPersonalizadas===true?user.permissoesUsuario:user.permissoes)?.controleFinanceiro?.ver===true;
        const payload=allowed?notificationPayload({ reminder, account, uid, today }):{clientePlataformaId:texto(reminder.clientePlataformaId),destinatarioAuthUid:uid,destinatarioId:uid,usuarioId:uid,tipo:"COMPROMISSO_LEMBRETE",titulo:"Lembrete de compromisso",mensagem:"Você tem um compromisso pendente. Consulte o responsável da empresa.",lida:false,ativo:true,criadoEm:admin.firestore.FieldValue.serverTimestamp()};
        deliveries.push({uid,ref:db.collection("notificacoes").doc(notificationId(reminder.id,uid)),payload});
      }
      if(!deliveries.length)continue;
      const written=await db.runTransaction(async tx=>{
        const current=await tx.get(reminderDoc.ref),currentAccount=await tx.get(accountSnap.ref);
        const r=current.data()||{},a=currentAccount.data()||{};
        if(!current.exists||r.status!=="PENDENTE"||r.dataLembrete!==reminder.dataLembrete||texto(r.horaLembrete)!==texto(reminder.horaLembrete)||texto(r.responsavelAuthUid)!==texto(reminder.responsavelAuthUid)||r.clientePlataformaId!==reminder.clientePlataformaId||a.clientePlataformaId!==r.clientePlataformaId||a.vencimento!==account.vencimento||[ "PAGA","PAGO","CANCELADA"].includes(texto(a.status).toUpperCase())||Number(a.saldoCentavos||0)<=0)return 0;
        if(deliveries.length>498)throw Error("Destinatários demais para uma entrega atômica.");
        const currentUsers=await Promise.all(deliveries.map(d=>tx.get(db.collection("usuarios").doc(d.uid))));
        const existing=await Promise.all(deliveries.map(d=>tx.get(d.ref)));
        let count=0;const delivered=[];
        for(let i=0;i<deliveries.length;i++){
          const d=deliveries[i],user=currentUsers[i].data()||{};
          if(!ativo(user)||texto(user.clientePlataformaId)!==r.clientePlataformaId)continue;
          const allowed=texto(user.tipoUsuario||user.cargoChave).toLowerCase()==="master_local"||(user.usarPermissoesPersonalizadas===true?user.permissoesUsuario:user.permissoes)?.controleFinanceiro?.ver===true;
          const payload=allowed?notificationPayload({reminder:{id:reminder.id,...r},account:a,uid:d.uid,today}):{clientePlataformaId:r.clientePlataformaId,destinatarioAuthUid:d.uid,destinatarioId:d.uid,usuarioId:d.uid,tipo:"COMPROMISSO_LEMBRETE",titulo:"Lembrete de compromisso",mensagem:"Você tem um compromisso pendente. Consulte o responsável da empresa.",lida:false,ativo:true,criadoEm:admin.firestore.FieldValue.serverTimestamp()};
          if(!existing[i].exists){tx.set(d.ref,payload);count++;}delivered.push(d.uid);
        }
        if(delivered.length)tx.set(reminderDoc.ref,{status:"ENVIADO",enviadoEmTexto:new Date().toISOString(),enviadoEm:admin.firestore.FieldValue.serverTimestamp(),destinatariosAuthUid:delivered,atualizadoEm:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
        return count;
      });
      notificationsWritten+=written;
      remindersProcessed++;
    }

    console.log("CONTROLE_FINANCEIRO_LEMBRETES", { today, remindersProcessed, notificationsWritten });
    return { ok: true, today, remindersProcessed, notificationsWritten };
  }

  return functions
    .region("southamerica-east1")
    .pubsub.schedule("*/5 * * * *")
    .timeZone("America/Sao_Paulo")
    .onRun(processar);
}

module.exports = { criarProcessadorLembretesFinanceiros };
