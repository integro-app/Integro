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
