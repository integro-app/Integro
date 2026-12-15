"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {randomUUID}=require("node:crypto");
const firebase=require("firebase/compat/app");
require("firebase/compat/auth");
require("firebase/compat/firestore");
const local=/^(?:127\.0\.0\.1|localhost):\d+$/;
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST||"",local);
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",local);
const apps=[];
async function session(user) {
  const app=firebase.initializeApp({projectId:"integro-novo",apiKey:"equipe-local"},randomUUID());
  apps.push(app);
  app.auth().useEmulator("http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
  const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(":");
  app.firestore().useEmulator(host,Number(port));
  const cred=await app.auth().signInWithEmailAndPassword(user+"@homologacao.integro.test","IntegroLocal#2026");
  return {uid:cred.user.uid,db:app.firestore()};
}
test.after(()=>Promise.all(apps.map(a=>a.delete())));
const ui=fs.readFileSync("master-local.html","utf8");
const helperStart=ui.indexOf("  function isVendedor(u){",ui.indexOf('const COL_EQUIPES = "equipes";'));
const helperEnd=ui.indexOf("  function isSupervisor(u){",helperStart);
assert.ok(helperStart>0&&helperEnd>helperStart);
const start=ui.indexOf("  window.salvarEquipeGestao =");
const end=ui.indexOf("  window.alterarStatusEquipeGestao",start);
assert.ok(start>0&&end>start);
test("M07 impede vínculo incompatível e preserva os demais vendedores da equipe", async()=>{
  const gestor=await session("master.local.a");
  const gestorB=await session("master.local.b");
  const supervisor=await session("supervisor.a");
  const own=(await gestor.db.collection("equipes").where("clientePlataformaId","==","tenant-a").get()).docs;
  assert.deepEqual(own.map(x=>x.id).sort(),["equipe-a1","equipe-a2"]);
  const ownB=(await gestorB.db.collection("equipes").where("clientePlataformaId","==","tenant-b").get()).docs;
  assert.ok(ownB.length);
  assert.ok(ownB.every(x=>x.data().clientePlataformaId==="tenant-b"));
  const users=(await gestor.db.collection("usuarios").where("clientePlataformaId","==","tenant-a").get()).docs
    .map(d=>({id:d.id,...d.data()}));
  const seller=users.find(x=>x.email.startsWith("vendedor.3.a@"));
  assert.equal(seller.equipeId,"equipe-a2");
  const candidato=users.find(x=>x.email.startsWith("vendedor.1.a@"));
  const outro=users.find(x=>x.email.startsWith("vendedor.2.a@"));
  const equipeRef=gestor.db.collection("equipes").doc("equipe-a1");
  await equipeRef.set({vendedoresIds:[outro.id]},{merge:true});
  const ids={equipeGestaoId:"equipe-a1",equipeGestaoNome:"Equipe A Principal",equipeGestaoSupervisor:supervisor.uid,equipeGestaoVendedor:seller.id,equipeGestaoStatus:"ATIVA"};
  const events=[];
  const sandbox={
    window:{usuariosGestaoEquipeCache:users},
    db:()=>({
      collection:col=>gestor.db.collection(col),
      runTransaction:work=>gestor.db.runTransaction(tx=>work({
        get:ref=>tx.get(ref),
        set:(ref,data,opts)=>tx.set(ref,structuredClone(data),opts),
      })),
    }),tenantId:()=>"tenant-a",userId:()=>gestor.uid,num:v=>Number(v||0),
    document:{
      getElementById:key=>({value:ids[key]}),
      querySelectorAll:s=>s==="[data-frequencia]"?[{checked:true,dataset:{frequencia:"DIARIA"}}]:[],
    },
    notificarIntegro:m=>events.push(["notificacao",m]),console,
    COL_EQUIPES:"equipes",COL_USUARIOS:"usuarios",
    registrarLog:async (...x)=>events.push(x),
    fecharDrawerEquipeGestao:()=>events.push(["fechou"]),
    carregarEquipesGestao:async()=>{},
    renderListaEquipesGestao:()=>{},
  };
  vm.runInNewContext(ui.slice(helperStart,helperEnd)+ui.slice(start,end),sandbox);
  await sandbox.window.salvarEquipeGestao();
  assert.match(events.find(e=>e[0]==="notificacao")?.[1] || "",/não está vinculado/);
  assert.equal(events.some(e=>e[0]==="fechou"||e[0]==="EDICAO_EQUIPE"),false);
  const recusada=(await equipeRef.get()).data();
  assert.equal(recusada.vendedorId,undefined);
  assert.deepEqual(recusada.vendedoresIds,[outro.id]);
  assert.equal((await gestor.db.collection("usuarios").doc(seller.id).get()).data().equipeId,"equipe-a2");

  events.length=0;
  ids.equipeGestaoVendedor=candidato.id;
  await sandbox.window.salvarEquipeGestao();
  assert.deepEqual(events.map(e=>e[0]),["EDICAO_EQUIPE","fechou"]);
  const aceita=(await equipeRef.get()).data();
  assert.equal(aceita.vendedorId,candidato.id);
  assert.deepEqual(aceita.vendedoresIds,[outro.id,candidato.id]);
  assert.equal((await gestor.db.collection("usuarios").doc(candidato.id).get()).data().equipeId,"equipe-a1");

  events.length=0;
  ids.equipeGestaoVendedor="";
  await sandbox.window.salvarEquipeGestao();
  assert.deepEqual(events.map(e=>e[0]),["EDICAO_EQUIPE","fechou"]);
  const semDestaque=(await equipeRef.get()).data();
  assert.equal(semDestaque.vendedorId,"");
  assert.deepEqual(semDestaque.vendedoresIds,[outro.id,candidato.id]);
});
test("M07 supervisor abre equipe designada e a consulta de operação mantém o escopo", async()=>{
  const s=await session("supervisor.a");
  const me=(await s.db.collection("usuarios").doc(s.uid).get()).data();
  const equipe=await s.db.collection("equipes").doc(me.equipeId).get();
  assert.equal(equipe.data().supervisorId,s.uid);
  const list=await s.db.collection("clientes_operacionais").where("clientePlataformaId","==",me.clientePlataformaId).where("equipeId","==",me.equipeId).get();
  assert.ok(list.size>0);
  assert.ok(list.docs.every(doc=>doc.data().equipeId===me.equipeId));
});
