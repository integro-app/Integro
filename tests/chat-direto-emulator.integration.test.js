"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const firebase = require("firebase/compat/app");
require("firebase/compat/auth");
require("firebase/compat/firestore");

const local = /^(localhost|127\.0\.0\.1):\d+$/;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "";
const enabled = local.test(authHost) && local.test(firestoreHost);

test("Chat direto cria conversa, entrega uma mensagem e mantém leitura após reabrir", {skip: !enabled}, async t => {
  const apps = [];
  t.after(() => Promise.all(apps.map(app => app.delete())));
  const source = fs.readFileSync(path.join(__dirname, "../js/services/chat-service.js"), "utf8");
  async function session(name) {
    const app = firebase.initializeApp({projectId:"integro-novo",apiKey:"local-test"},name);
    apps.push(app);
    const auth = app.auth();
    auth.useEmulator("http://" + authHost,{disableWarnings:true});
    await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
    const db = app.firestore();
    const [host,port] = firestoreHost.split(":");
    db.useEmulator(host,Number(port));
    const {user} = await auth.signInWithEmailAndPassword(name + "@homologacao.integro.test","IntegroLocal#2026");
    const profile = (await db.collection("usuarios").doc(user.uid).get({source:"server"})).data();
    const window = {
      db, firebase:{auth:()=>auth,firestore:firebase.firestore},
      State:{getUsuario:()=>profile,getTenantId:()=>profile.clientePlataformaId}
    };
    new Function("window",source)(window);
    return {db, uid:user.uid, chat:window.IntegroChatService};
  }
  const sender = await session("master.local.a");
  const receiver = await session("gerente.a");
  const target = (await sender.chat.listarUsuariosDisponiveis()).find(profile => profile.authUid === receiver.uid);
  assert.ok(target);
  const id = sender.chat.conversaDiretaId("tenant-a",sender.uid,receiver.uid);
  assert.equal((await sender.chat.listarConversas()).some(conversa => conversa.id === id),false);
  assert.equal((await sender.chat.criarOuObterConversaDireta(target)).id,id);
  const text = "Conferência fictícia concluída.";
  const messageId = await sender.chat.enviarMensagem(id,text);
  assert.ok(messageId);
  assert.equal((await sender.chat.listarConversas()).find(conversa => conversa.id === id)?.ultimaMensagem,text);
  assert.equal((await receiver.chat.listarConversas()).find(conversa => conversa.id === id)?.naoLidasPorUsuario[receiver.uid],1);
  const messages = receiver.db.collection("conversas").doc(id).collection("mensagens");
  const received = await messages.get({source:"server"});
  assert.equal(received.size,1);
  assert.equal(received.docs[0].id,messageId);
  assert.equal(received.docs[0].data().texto,text);
  await receiver.chat.marcarComoLida(id);
  assert.equal((await receiver.chat.listarConversas()).find(conversa => conversa.id === id)?.naoLidasPorUsuario[receiver.uid],0);
  assert.equal((await sender.chat.criarOuObterConversaDireta(target)).ultimaMensagem,text);
  assert.equal((await messages.get({source:"server"})).size,1);
});

test("Chat e Configurações transacionam sob sessão atual; revogação bloqueia novas escritas", {skip: !enabled}, async t => {
  const admin = require("../functions/node_modules/firebase-admin");
  const { criarProtecaoSessao } = require("../functions/session-authorization");
  const { criarChatV27 } = require("../functions/v27-chat");
  const { criarConfiguracoesV27 } = require("../functions/v27-config");
  const app = admin.initializeApp({projectId:"integro-novo"},"qa-chat-config-session");
  t.after(()=>app.delete());
  const db = app.firestore();
  class HttpsError extends Error { constructor(code,message,details){super(message);this.code=code;this.details=details;} }
  const functions={https:{HttpsError}},guard=criarProtecaoSessao({db,functions});
  const chat=criarChatV27({db:guard.db,functions,admin});
  const config=criarConfiguracoesV27({db:guard.db,functions,admin});
  const [master,gerente]=await Promise.all([
    app.auth().getUserByEmail("master.local.a@homologacao.integro.test"),
    app.auth().getUserByEmail("gerente.a@homologacao.integro.test")
  ]);
  const sid="qa-chat-config-sessao-20261222";
  const sessao=db.collection("sessoes_usuarios").doc(master.uid);
  await sessao.set({uid:master.uid,clientePlataformaId:"tenant-a",sessionId:sid,expiresAtMs:Date.now()+60000});
  const customToken=await app.auth().createCustomToken(master.uid,{integroSessionId:sid});
  const response=await fetch("http://"+authHost+"/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=local-test",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:customToken,returnSecureToken:true})
  });
  assert.equal(response.ok,true);
  const claims=await app.auth().verifyIdToken((await response.json()).idToken);
  const ctx={auth:{uid:claims.uid,token:claims}};
  const convo=db.collection("conversas").doc("qa-conversa-session-v27");
  const message=convo.collection("mensagens").doc("m1"), outra=convo.collection("mensagens").doc("fora");
  const cfgA=db.collection("configuracoes_empresas").doc("tenant-a"),cfgB=db.collection("configuracoes_empresas").doc("tenant-b");
  await Promise.all([
    convo.set({clientePlataformaId:"tenant-a",participantesIds:[master.uid,gerente.uid]}),
    message.set({clientePlataformaId:"tenant-a",remetenteId:gerente.uid,status:"ENVIADA",texto:"Teste fictício"}),
    outra.set({clientePlataformaId:"tenant-b",remetenteId:gerente.uid,status:"ENVIADA",texto:"Isolado"}),
    cfgB.set({clientePlataformaId:"tenant-b",dashboard:{periodoPadrao:"MES_ATUAL"}},{merge:true})
  ]);
  const salvar=guard.protect(config.salvar), ler=guard.protect(chat.atualizarEstadoMensagens), apagar=guard.protect(chat.excluirMensagem);
  assert.equal((await salvar({config:{dashboard:{periodoPadrao:"7_DIAS"},chat:{modoExclusao:"APAGAR_PARA_TODOS"}}},ctx)).ok,true);
  assert.equal((await cfgA.get()).get("dashboard.periodoPadrao"),"7_DIAS");
  assert.equal((await cfgB.get()).get("dashboard.periodoPadrao"),"MES_ATUAL");
  assert.equal((await ler({conversaId:convo.id,mensagemIds:[message.id,outra.id],estado:"LIDA"},ctx)).atualizadas,1);
  assert.equal((await message.get()).get("status"),"LIDA");
  await assert.rejects(apagar({conversaId:convo.id,mensagemId:outra.id},ctx),{code:"permission-denied"});
  assert.equal((await outra.get()).get("texto"),"Isolado");
  assert.equal((await apagar({conversaId:convo.id,mensagemId:message.id},ctx)).modo,"APAGAR_PARA_TODOS");
  assert.equal((await message.get()).get("status"),"EXCLUIDA");
  assert.equal((await ler({conversaId:convo.id,mensagemIds:[message.id],estado:"LIDA"},ctx)).atualizadas,0);
  await sessao.update({encerrada:true});
  await assert.rejects(salvar({config:{dashboard:{periodoPadrao:"HOJE"}}},ctx),{code:"permission-denied"});
  await assert.rejects(apagar({conversaId:convo.id,mensagemId:message.id},ctx),{code:"permission-denied"});
  assert.equal((await cfgA.get()).get("dashboard.periodoPadrao"),"7_DIAS");
});
