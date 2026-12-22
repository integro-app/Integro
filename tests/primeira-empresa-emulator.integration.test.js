"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const admin = require("../functions/node_modules/firebase-admin");

const local = /^(127\.0\.0\.1|localhost):\d+$/;
const firestore = process.env.FIRESTORE_EMULATOR_HOST || "";
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST || "";
assert.match(firestore, local, "Firestore deve ser o emulador local");
assert.match(auth, local, "Auth deve ser o emulador local");
const project = "demo-integro-primeira-empresa";
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: project });
const functions = require("../functions/index");
const db = admin.firestore();
test.after(() => admin.app().delete());

const doc = (collection, id) => db.collection(collection).doc(id);
const hasCode = code => error => error?.code === code;
const pw = () => "Qa-" + randomUUID() + "a9!";
const adminEmail = "master-global@primeira-empresa.test";

async function authRequest(action, data) {
  const url = "http://" + auth + "/identitytoolkit.googleapis.com/v1/accounts:" + action + "?key=demo";
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...data, returnSecureToken: true })
  });
  const json = await response.json();
  if (!response.ok) throw Object.assign(new Error(json?.error?.message || "Falha no Auth Emulator"), { code: json?.error?.message });
  return json;
}

const login = (email, password) => authRequest("signInWithPassword", { email, password });
async function call(action, data, token) {
  const claims = await admin.auth().verifyIdToken(token);
  return functions[action].run(data, {
    auth: { uid: claims.uid, token: claims },
    rawRequest: { headers: { authorization: "Bearer " + token } }
  });
}

const iniciar = token => call("iniciarSessaoV27", { sessionId: randomUUID() }, token);
async function abrirSessao(token) {
  const { sessionId, customToken, ok } = await iniciar(token);
  assert.equal(ok, true);
  const { idToken } = await authRequest("signInWithCustomToken", { token: customToken });
  return { sessionId, idToken };
}

const cadastro = (acao, entrada, token) => call("solicitarCadastroDuplicadoV27", {
  __integroRota: "MASTER_GLOBAL_ONBOARDING_V1", acao, ...entrada
}, token);

const primeiroAcesso = (novaSenha, token) => call("solicitarCadastroDuplicadoV27", {
  __integroRota: "PRIMEIRO_ACESSO_V1", novaSenha
}, token);

async function readStatus(path, token) {
  const url = "http://" + firestore + "/v1/projects/" + project + "/databases/(default)/documents/" + path;
  const response = await fetch(url, { headers: { authorization: "Bearer " + token } });
  await response.arrayBuffer();
  return response.status;
}

test("Piloto: primeira empresa PF/PJ, usuário interno, período de teste e isolamento", async () => {
  const senhaGlobal = pw();
  const global = await admin.auth().createUser({ email: adminEmail, password: senhaGlobal });
  await doc("usuarios", global.uid).set({
    authUid: global.uid, nome: "Master Global QA", email: adminEmail, tipoUsuario: "master_global",
    cargoChave: "master_global", status: "ATIVO", ativo: true, acessoLiberado: true
  });
  const adminLogin = await login(adminEmail, senhaGlobal);
  const adminSession = await abrirSessao(adminLogin.idToken);
  const run = (acao, dados) => cadastro(acao, dados, adminSession.idToken);
  const empresaA = { tipoPessoa: "PF", documento: "529.982.247-25", nome: "Pessoa QA", email: "pessoa@primeira-empresa.test" };
  const empresaB = { tipoPessoa: "PJ", documento: "11.222.333/0001-81", nome: "Empresa QA", email: "empresa@primeira-empresa.test" };
  const [a, b] = await Promise.all([run("salvarCliente", empresaA), run("salvarCliente", empresaB)]);
  assert.notEqual(a.id, b.id);
  assert.equal((await doc("clientes_integro", a.id).get()).get("tipoPessoa"), "PF");
  assert.equal((await doc("clientes_integro", b.id).get()).get("tipoPessoa"), "PJ");
  await assert.rejects(run("salvarCliente", { ...empresaA, documento: empresaA.documento.replace(/\D/g, "") }), hasCode("already-exists"));
  const provision = (id, email) => run("criarMasterLocal", { clienteId: id, nome: "Master Local QA", email });
  const contaA = await provision(a.id, empresaA.email), contaB = await provision(b.id, empresaB.email);
  assert.ok(contaA.senhaProvisoria?.length >= 12);
  assert.ok(contaB.senhaProvisoria?.length >= 12);
  assert.notEqual(contaA.senhaProvisoria, contaB.senhaProvisoria);
  const retry = await provision(a.id, empresaA.email);
  assert.equal(retry.authUid, contaA.authUid);
  assert.equal(retry.existente, true);
  assert.equal(Object.hasOwn(retry, "senhaProvisoria"), false);
  await assert.rejects(provision(b.id, empresaA.email), hasCode("already-exists"));
  assert.equal((await doc("clientes_integro", a.id).get()).get("masterLocalAuthUid"), contaA.authUid);
  assert.equal((await doc("clientes_plataforma", a.id).get()).get("masterLocalAuthUid"), contaA.authUid);

  const ref = doc("usuarios", contaA.authUid);
  const antes = (await ref.get()).data();
  assert.equal(antes.clientePlataformaId, a.id);
  assert.equal(antes.trocaSenhaObrigatoria, true);
  assert.equal(antes.acessoLiberado, false);
  assert.equal(JSON.stringify(antes).includes(contaA.senhaProvisoria), false);
  const tempA = await login(empresaA.email, contaA.senhaProvisoria);
  const tempB = await login(empresaB.email, contaB.senhaProvisoria);
  await assert.rejects(iniciar(tempA.idToken), e => ["failed-precondition", "permission-denied"].includes(e.code));
  await assert.rejects(cadastro("salvarCliente", empresaA, tempA.idToken), hasCode("permission-denied"));
  assert.equal(await readStatus("usuarios/" + contaA.authUid, tempA.idToken), 200);
  assert.equal(await readStatus("clientes_integro/" + a.id, tempA.idToken), 403);

  const definitiva = pw();
  await assert.rejects(primeiroAcesso("curta", tempA.idToken), hasCode("invalid-argument"));
  assert.equal((await ref.get()).get("trocaSenhaObrigatoria"), true);
  assert.deepEqual(await primeiroAcesso(definitiva, tempA.idToken), { ok: true, requerNovoLogin: true });
  assert.equal((await ref.get()).get("trocaSenhaObrigatoria"), false);
  assert.equal((await ref.get()).get("acessoLiberado"), true);
  assert.equal((await doc("usuarios", contaB.authUid).get()).get("trocaSenhaObrigatoria"), true);
  await assert.rejects(login(empresaA.email, contaA.senhaProvisoria), e => /PASSWORD|INVALID_LOGIN_CREDENTIALS/.test(e.code));

  const perman = await login(empresaA.email, definitiva);
  const masterLocal = await abrirSessao(perman.idToken);
  assert.equal(await readStatus("clientes_integro/" + a.id, masterLocal.idToken), 200);
  assert.equal(await readStatus("clientes_integro/" + b.id, masterLocal.idToken), 403);
  await assert.rejects(cadastro("criarMasterLocal", { clienteId: a.id, nome: "QA terceiro", email: "terceiro@primeira-empresa.test" }, masterLocal.idToken), hasCode("permission-denied"));

  await run("alterarAcesso", { id: b.id, liberado: false });
  await assert.rejects(primeiroAcesso(pw(), tempB.idToken), e => ["failed-precondition", "permission-denied"].includes(e.code));
  assert.equal((await doc("usuarios", contaB.authUid).get()).get("acessoLiberado"), false);
  await run("alterarAcesso", { id: b.id, liberado: true });
  assert.equal((await doc("usuarios", contaB.authUid).get()).get("trocaSenhaObrigatoria"), true);
  assert.equal((await doc("usuarios", contaB.authUid).get()).get("acessoLiberado"), false);

  await run("alterarAcesso", { id: a.id, liberado: false });
  assert.equal(await readStatus("clientes_integro/" + a.id, masterLocal.idToken), 403);
  await assert.rejects(iniciar(perman.idToken), e => ["failed-precondition", "permission-denied"].includes(e.code));
  await run("alterarAcesso", { id: a.id, liberado: true });
  assert.equal((await ref.get()).get("acessoLiberado"), true);
  assert.equal((await ref.get()).get("trocaSenhaObrigatoria"), false);

  const emailInterno = "atendimento@primeira-empresa.test";
  const interno = await run("salvarUsuarioInterno", {
    nome: "Atendimento QA", email: emailInterno, tipoInterno: "comercial_integro"
  });
  const loginInicialInterno = await login(emailInterno, interno.senhaProvisoria);
  assert.equal((await primeiroAcesso(definitiva, loginInicialInterno.idToken)).requerNovoLogin, true);
  const loginInterno = await login(emailInterno, definitiva);
  const sessaoInterna = await abrirSessao(loginInterno.idToken);
  const atendimento = (acao, dados = {}) => cadastro(acao, dados, sessaoInterna.idToken);
  await run("salvarClientesConsultaFuncionario", { usuarioId: interno.authUid, clientesIds: [a.id] });
  const escopoInterno = await atendimento("listarClientesConsultaFuncionario");
  assert.deepEqual(escopoInterno.clientes.map(c=>c.id),[a.id]);
  await assert.rejects(atendimento("consultarClienteAutorizadoFuncionario",{clienteId:b.id}),hasCode("permission-denied"));
  for(const [acao,dados] of [
    ["salvarCliente",empresaA], ["criarMasterLocal",{clienteId:a.id,nome:"Atendimento QA",email:emailInterno}],
    ["ativarTeste",{id:a.id,dias:7}], ["listarPainel",{}]
  ]) await assert.rejects(atendimento(acao,dados),hasCode("permission-denied"),acao+" ainda exclusivo do Master Global");

  const teste = await run("ativarTeste",{id:a.id,dias:7});
  const painel = await run("listarPainel",{});
  const ficha = painel.clientes.find(c=>c.id===a.id);
  assert.equal(ficha.testeAtivo,true);
  assert.equal(ficha.dataFimTeste,teste.dataFimTeste);
  assert.equal(ficha.acessoLiberado,true);
  assert.equal((await atendimento("consultarClienteAutorizadoFuncionario",{clienteId:a.id})).cliente.acessoLiberado,true);
  await run("salvarClientesConsultaFuncionario",{usuarioId:interno.authUid,clientesIds:[]});
  assert.deepEqual((await atendimento("listarClientesConsultaFuncionario")).clientes,[]);
  // Exercita o atendimento delegado pela mesma callable usada nas duas telas.
  const pfPiloto={tipoPessoa:"PF",documento:"12345678909",nome:"Pessoa Piloto QA",email:"piloto-qa@primeira-empresa.test"};
  assert.equal((await atendimento("listarAtendimentoPiloto")).permitido,false);
  await assert.rejects(atendimento("salvarClientePiloto",pfPiloto),hasCode("permission-denied"));
  await assert.rejects(atendimento("salvarPermissaoAtendimentoPiloto",{usuarioId:interno.authUid,permitido:true}),hasCode("permission-denied"));
  const grantDocPath="permissoes_atendimento_piloto/"+interno.authUid;
  const grantUrl="http://"+firestore+"/v1/projects/"+project+"/databases/(default)/documents/"+grantDocPath;
  const forged=await fetch(grantUrl,{method:"PATCH",headers:{"authorization":"Bearer "+sessaoInterna.idToken,"content-type":"application/json"},body:JSON.stringify({fields:{permitido:{booleanValue:true}}})});
  assert.equal(forged.status,403); await forged.arrayBuffer();
  await run("salvarPermissaoAtendimentoPiloto",{usuarioId:interno.authUid,permitido:true});
  assert.equal(await readStatus(grantDocPath,sessaoInterna.idToken),403);
  const piloto=await atendimento("salvarClientePiloto",pfPiloto);
  assert.equal((await doc("clientes_integro",piloto.id).get()).get("acessoLiberado"),false);
  assert.equal((await atendimento("listarAtendimentoPiloto")).clientes[0].id,piloto.id);
  await assert.rejects(atendimento("criarMasterLocalPiloto",{clienteId:a.id,nome:"Acesso indevido",email:"indevido@primeira-empresa.test"}),hasCode("permission-denied"));
  const contaPiloto=await atendimento("criarMasterLocalPiloto",{clienteId:piloto.id,nome:"Master piloto",email:pfPiloto.email});
  const loginPiloto=await login(pfPiloto.email,contaPiloto.senhaProvisoria);
  await assert.rejects(primeiroAcesso(pw(),loginPiloto.idToken),hasCode("permission-denied"));
  await assert.rejects(atendimento("criarMasterLocalPiloto",{clienteId:piloto.id,nome:"Segundo",email:"segundo@primeira-empresa.test"}),hasCode("already-exists"));
  await run("salvarPermissaoAtendimentoPiloto",{usuarioId:interno.authUid,permitido:false});
  await assert.rejects(atendimento("ativarPrimeiroTestePiloto",{id:piloto.id}),hasCode("permission-denied"));
  await run("salvarPermissaoAtendimentoPiloto",{usuarioId:interno.authUid,permitido:true});
  await doc("configuracoes_globais","plataforma").set({diasTestePadrao:9},{merge:true});
  const tentativas=await Promise.allSettled([atendimento("ativarPrimeiroTestePiloto",{id:piloto.id,dias:90}),atendimento("ativarPrimeiroTestePiloto",{id:piloto.id,dias:90})]);
  assert.equal(tentativas.filter(t=>t.status==="fulfilled").length,1);
  const primeiro=tentativas.find(t=>t.status==="fulfilled").value;
  assert.equal(primeiro.dias,9);
  assert.equal((await doc("clientes_plataforma",piloto.id).get()).get("dataFimTeste"),primeiro.dataFimTeste);
  const senhaPiloto=pw();
  assert.deepEqual(await primeiroAcesso(senhaPiloto,loginPiloto.idToken),{ok:true,requerNovoLogin:true});
  const sessaoPiloto=await abrirSessao((await login(pfPiloto.email,senhaPiloto)).idToken);
  assert.equal(await readStatus("clientes_integro/"+piloto.id,sessaoPiloto.idToken),200);
  assert.equal(await readStatus("clientes_integro/"+a.id,sessaoPiloto.idToken),403);
  assert.equal(await readStatus("clientes_integro/"+piloto.id,sessaoInterna.idToken),403);
  await run("alterarAcesso",{id:piloto.id,liberado:false});
  await assert.rejects(atendimento("ativarPrimeiroTestePiloto",{id:piloto.id}),hasCode("permission-denied"));
  await run("salvarPermissaoAtendimentoPiloto",{usuarioId:interno.authUid,permitido:false});
  assert.equal((await atendimento("listarAtendimentoPiloto")).permitido,false);

});
