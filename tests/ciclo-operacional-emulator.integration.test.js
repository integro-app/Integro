"use strict";

const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const admin = require("../functions/node_modules/firebase-admin");
const { hojeSP } = require("../functions/financial-core");

const local = /^127\.0\.0\.1:\d+$|^localhost:\d+$/;
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", local, "Firestore deve estar no emulador");
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || "", local, "Auth deve estar no emulador");
const project = "demo-integro-ciclo", tenant = "tenant-a";
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: project });
const functions = require("../functions/index");
const app = admin.app();
const db = app.firestore();
after(() => app.delete());

const authUrl = "http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST;
const senha = "IntegroLocal#2026"; // exclusiva do seed fictício do emulador
const doc = (col, id) => db.collection(col).doc(id);
const isoDay = hojeSP();
const status = code => error => error.code === code.toLowerCase().replaceAll("_", "-");

async function request(url, body, token) {
  const response = await fetch(url, {
    method: "POST", headers: {
      "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {})
    }, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok || result.error) {
    throw Object.assign(new Error(result.error?.message || "HTTP " + response.status), { code: result.error?.status });
  }
  return result;
}

const auth = (op, body) => request(authUrl + "/identitytoolkit.googleapis.com/v1/accounts:" + op + "?key=local", {
  ...body, returnSecureToken: true
});
// Executa o export real com um token do Auth Emulator verificado pelo Admin SDK.
async function call(op, data, token) {
  const claims = await app.auth().verifyIdToken(token);
  return functions[op].run(data, {
    auth: { uid: claims.uid, token: claims }, rawRequest: { headers: { authorization: "Bearer " + token } }
  });
}
const credencial = email => auth("signInWithPassword", { email, password: senha });
const start = (login, forceReplace = false) => call("iniciarSessaoV27", { sessionId: "ciclo-operacional-qa-2026", forceReplace }, login.idToken);

async function session(login, forceReplace = false) {
  const started = await start(login, forceReplace);
  const tokens = await auth("signInWithCustomToken", { token: started.customToken });
  return { ...started, token: tokens.idToken, uid: login.localId };
}

async function vendedorLocal(label, equipeId) {
  const email = "ciclo." + label + "@homologacao.integro.test";
  const registered = await auth("signUp", { email, password: senha });
  const authUid = registered.localId;
  await doc("usuarios", authUid).set({
    id: authUid, authUid, email, nome: "Vendedor QA " + label, cargoChave: "vendedor",
    tipoUsuario: "usuario_cliente", clientePlataformaId: tenant, equipeId, equipesIds: [equipeId],
    acessoLiberado: true, ativo: true, status: "ATIVO"
  });
  return registered;
}

async function criarCliente(vendedor, equipeId, clienteId, documento) {
  await doc("clientes_operacionais", clienteId).set({
    id: clienteId, nome: "Cliente fictício " + clienteId, ativo: true, status: "ATIVO",
    clientePlataformaId: tenant, equipeId, vendedorId: vendedor, vendedorAuthUid: vendedor,
    documento, documentoNormalizado: documento, telefone: "11999999999",
    saldoDevedorCentavos: 0, saldoDevedor: 0, possuiVendaAtiva: false
  });
}

const venda = (caixaId, clienteId) => ({
  caixaId, clienteId, clienteOperacionalId: clienteId, operacaoId: "ciclo-" + clienteId,
  valorEmprestadoCentavos: 10000, valorTotalCentavos: 12000, taxaJuros: 20,
  quantidadeParcelas: 4, primeiraCobranca: isoDay, frequencia: "SEMANAL", tipoVenda: "NOVA"
});

test("Master abre; vendedor vende, recebe, confere e fecha; gerente vê e outra empresa não", async () => {
  const [master, gerente, supervisor, financeiro, auditor, externo, login] = await Promise.all([
    ...["master.local.a", "gerente.a", "supervisor.a", "financeiro.a", "auditor.a", "master.local.b"]
      .map(p => credencial(p + "@homologacao.integro.test").then(session)),
    vendedorLocal("regular", "equipe-a2")
  ]);
  await assert.rejects(start(login), status("FAILED_PRECONDITION"));
  const payload = { vendedorId: login.localId, dataOperacional: isoDay, valorInicialCentavos: 50000 };
  const box = await call("abrirCaixaOperacional", payload, master.token);
  assert.equal(box.modo, "CRIACAO");
  const { caixaId } = box;
  const duplicado = await call("abrirCaixaOperacional", payload, master.token);
  assert.equal(duplicado.modo, "IDEMPOTENTE");
  assert.equal(duplicado.caixaId, caixaId);
  const seller = await session(login);
  assert.equal(seller.caixaId, caixaId);

  const clienteId = "qa-ciclo-operacional";
  await criarCliente(seller.uid, "equipe-a2", clienteId, "12345678909");
  const vendaInput = venda(caixaId, clienteId);
  const permissaoAnterior=(await doc("usuarios",gerente.uid).get()).get("permissoes")||{};
  await doc("usuarios",gerente.uid).update({permissoes:{...permissaoAnterior,solicitacoes:{aprovar:true}}});
  const policyDoc=doc("politicas_aprovacao_operacional",tenant);
  const rules={versao:1,regras:[{id:"ciclo-venda",tipo:"VENDA",escopo:"EQUIPE",alvoId:"equipe-a2",ativo:true,limiteOperacaoCentavos:5000}]};
  const draft=await call("salvarConfiguracoesEmpresaV27",{__integroRota:"SALVAR_RASCUNHO_APROVACOES_V27",clientePlataformaId:tenant,politica:rules,revisaoEsperada:0},master.token);
  assert.equal(draft.ativa,false);
  const active=await call("salvarConfiguracoesEmpresaV27",{__integroRota:"ALTERAR_SITUACAO_APROVACOES_V27",clientePlataformaId:tenant,acao:"ATIVAR",motivo:"Homologação do fluxo fictício",revisaoEsperada:1,revisaoSituacaoEsperada:0},master.token);
  assert.equal(active.ativa,true);
  await assert.rejects(call("registrarVendaOperacional", vendaInput, login.idToken), status("PERMISSION_DENIED"));
  const waiting=await call("registrarVendaOperacional", vendaInput, seller.token);
  assert.equal(waiting.pendente,true);assert.equal((await doc("caixas",caixaId).get()).get("saldoAtualCentavos"),50000);
  const decision={__integroRota:"DECIDIR_APROVACAO_OPERACIONAL_V27",solicitacaoId:waiting.solicitacaoId,decisao:"APROVAR"};
  await assert.rejects(call("decidirSolicitacaoFinanceiraV27",decision,externo.token),status("NOT_FOUND"));
  const approved=await call("decidirSolicitacaoFinanceiraV27",decision,master.token);
  assert.equal(approved.status,"APROVADA");
  const registrada=approved.resultado;
  assert.equal(registrada.modo, "CRIACAO");
  assert.equal((await call("registrarVendaOperacional", vendaInput, seller.token)).modo, "IDEMPOTENTE");
  const saleRef = doc("vendas", registrada.vendaId), boxRef = doc("caixas", caixaId);
  const parcels = await db.collection("parcelas").where("vendaId", "==", saleRef.id).get();
  assert.equal(parcels.size, 4);
  assert.equal((await saleRef.get()).get("saldoDevedorCentavos"), 12000);
  assert.equal((await boxRef.get()).get("saldoAtualCentavos"), 40000);
  const primeira = parcels.docs.find(p => p.get("numeroParcela") === 1);
  assert.ok(primeira);
  const conferir = user => call("conferirCaixaOperacional", { caixaId }, user.token);
  const before = await conferir(seller);
  assert.equal(before.pendenciasCobranca, 1);
  const fechar = (conferenciaId, valorInformadoCentavos, user = seller, extra = {}) => call("fecharCaixaOperacional", {
    caixaId, conferenciaId, valorInformadoCentavos, ...extra
  }, user.token);
  await assert.rejects(fechar(before.conferenciaId, 40000), status("FAILED_PRECONDITION"));
  for (const unauthorized of [supervisor, auditor, externo]) await assert.rejects(conferir(unauthorized), status("PERMISSION_DENIED"));
  for (const permitted of [master, gerente, financeiro]) {
    assert.equal((await conferir(permitted)).caixaFinalEsperadoCentavos, 40000);
  }

  const payment = { caixaId, vendaId: saleRef.id, parcelaId: primeira.id, clienteId, valorCentavos: 3000 };
  const paid = await call("registrarPagamentoOperacional", payment, seller.token);
  assert.equal(paid.saldoCaixaCentavos, 43000);
  assert.equal((await doc("clientes_operacionais", clienteId).get()).get("saldoDevedorCentavos"), 9000);
  assert.equal((await saleRef.get()).get("saldoDevedorCentavos"), 9000);
  assert.equal((await call("registrarPagamentoOperacional", payment, seller.token)).pagamentoId, paid.pagamentoId);
  const confirmed = await conferir(seller);
  assert.equal(confirmed.caixaFinalEsperadoCentavos, 43000);
  assert.equal(confirmed.pendenciasCobranca, 0);
  assert.deepEqual(confirmed.inconsistencias, []);
  await assert.rejects(fechar(before.conferenciaId, 40000), status("FAILED_PRECONDITION"));
  await assert.rejects(fechar(confirmed.conferenciaId, 42999), status("INVALID_ARGUMENT"));
  const closed = await fechar(confirmed.conferenciaId, 43000);
  assert.equal(closed.statusFechamento, "FECHADO");
  const snapshot = (await doc("fechamentos_caixa", closed.fechamentoId).get()).data();
  assert.equal(snapshot.caixaFinalInformadoCentavos, 43000);
  assert.equal(snapshot.diferencaCentavos, 0);
  assert.equal((await boxRef.get()).get("status"), "FECHADO");
  assert.equal((await db.collection("pagamentos").where("caixaId", "==", caixaId).get()).size, 1);
  assert.equal((await db.collection("historico_fechamentos_caixa").where("caixaId", "==", caixaId).get()).size, 1);
  await assert.rejects(start(await credencial("ciclo.regular@homologacao.integro.test")), status("FAILED_PRECONDITION"));
  const inactive=await call("salvarConfiguracoesEmpresaV27",{__integroRota:"ALTERAR_SITUACAO_APROVACOES_V27",clientePlataformaId:tenant,acao:"DESATIVAR",motivo:"Encerrada homologação fictícia",revisaoEsperada:1,revisaoSituacaoEsperada:1},master.token);
  assert.equal(inactive.ativa,false);
  await policyDoc.delete();
  await doc("usuarios",gerente.uid).update({permissoes:permissaoAnterior});
});

test("Supervisor da equipe encerra cobrança pendente sem dinheiro nem visita falsa", async () => {
  const supervisor = await session(await credencial("supervisor.a@homologacao.integro.test"), true);
  const login = await vendedorLocal("gerencial", "equipe-a1");
  const { caixaId } = await call("abrirCaixaOperacional", {
    vendedorId: login.localId, dataOperacional: isoDay, valorInicialCentavos: 50000
  }, supervisor.token);
  const seller = await session(login);
  const clienteId = "qa-ciclo-gerencial";
  await criarCliente(seller.uid, "equipe-a1", clienteId, "52998224725");
  const { vendaId } = await call("registrarVendaOperacional", venda(caixaId, clienteId), seller.token);
  const conferencia = await call("conferirCaixaOperacional", { caixaId }, supervisor.token);
  assert.deepEqual(conferencia.pendenciasVendasIds, [vendaId]);
  const close = { caixaId, conferenciaId: conferencia.conferenciaId, valorInformadoCentavos: 40000, encerramentoGerencial: true };
  await assert.rejects(call("fecharCaixaOperacional", close, supervisor.token), status("INVALID_ARGUMENT"));
  close.justificativa = "Encerramento da rota fictícia com cobrança não realizada";
  await assert.rejects(call("fecharCaixaOperacional", close, seller.token), status("PERMISSION_DENIED"));
  const result = await call("fecharCaixaOperacional", close, supervisor.token);
  assert.equal(result.statusFechamento, "FECHADO");
  assert.equal(result.quantidadeBaixasGerenciais, 1);
  const [visits, payments, saldoVenda, caixa] = await Promise.all([
    db.collection("historicoCobrancas").where("caixaId", "==", caixaId).get(),
    db.collection("pagamentos").where("caixaId", "==", caixaId).get(),
    doc("vendas", vendaId).get(), doc("caixas", caixaId).get()
  ]);
  assert.equal(visits.size, 1);
  assert.equal(visits.docs[0].get("semBaixaGerencial"), true);
  assert.equal(visits.docs[0].get("visitaRealizada"), false);
  assert.equal(payments.size, 0);
  assert.equal(saldoVenda.get("saldoDevedorCentavos"), 12000);
  assert.equal(caixa.get("saldoAtualCentavos"), 40000);
});

test("Aberturas concorrentes não duplicam caixas e jornada encerrada não admite uma segunda abertura", async () => {
  const gestor = await session(await credencial("master.local.a@homologacao.integro.test"), true);
  const equipeId = "equipe-qa-caixa-unico";
  await doc("equipes", equipeId).set({ clientePlataformaId: tenant, nome: "Equipe QA", ativo: true });
  const logins = await Promise.all(["duplo-a", "duplo-b", "duplo-c"].map(label => vendedorLocal(label, equipeId)));
  const abrir = login => call("abrirCaixaOperacional", {
    vendedorId: login.localId, equipeId, dataOperacional: isoDay, valorInicialCentavos: 50000
  }, gestor.token);
  const [a1, a2, b1, b2] = await Promise.all([
    abrir(logins[0]), abrir(logins[0]), abrir(logins[1]), abrir(logins[1])
  ]);
  for (const [x, y] of [[a1, a2], [b1, b2]]) {
    assert.equal(x.caixaId, y.caixaId);
    assert.deepEqual([x.modo, y.modo].sort(), ["CRIACAO", "IDEMPOTENTE"]);
  }
  assert.notEqual(a1.caixaId, b1.caixaId);
  const fechar = async caixaId => {
    const resumo = await call("conferirCaixaOperacional", { caixaId }, gestor.token);
    const resultado = await call("fecharCaixaOperacional", {
      caixaId, conferenciaId: resumo.conferenciaId, valorInformadoCentavos: 50000
    }, gestor.token);
    assert.equal(resultado.statusFechamento, "FECHADO");
  };
  await fechar(a1.caixaId);
  await assert.rejects(abrir(logins[0]), e => e.code === "failed-precondition");
  await fechar(b1.caixaId);
  await assert.rejects(abrir(logins[2]), e => e.code === "failed-precondition" && /jornada.*encerrada/.test(e.message));
  const caixas = await db.collection("caixas").where("clientePlataformaId","==",tenant).where("equipeId","==",equipeId).get();
  assert.equal(caixas.size, 2);
  assert.ok(caixas.docs.every(d => d.get("dataOperacional") === isoDay && d.get("status") === "FECHADO"));
  const jornadas = await db.collection("controle_caixas").where("clientePlataformaId","==",tenant).where("equipeId","==",equipeId).get();
  assert.equal(jornadas.size, 1);
  assert.equal(jornadas.docs[0].get("dataOperacional"), isoDay);
});

test("supervisor solicita transferência de venda ativa; aprovação avisa as duas pontas e preserva caixa e autoria", async () => {
  const origemEquipe = "qa-transferencia-origem", destinoEquipe = "qa-transferencia-destino";
  const [origemLogin, destinoLogin, supervisorLogin, master] = await Promise.all([
    vendedorLocal("transferencia-origem", origemEquipe),
    vendedorLocal("transferencia-destino", destinoEquipe),
    vendedorLocal("transferencia-supervisor", origemEquipe),
    credencial("master.local.a@homologacao.integro.test").then(login => session(login, true))
  ]);
  await doc("usuarios",supervisorLogin.localId).update({tipoUsuario:"usuario_cliente",cargoChave:"supervisor"});
  await Promise.all([origemEquipe,destinoEquipe].map(id=>doc("equipes",id).set({
    id,clientePlataformaId:tenant,nome:id,status:"ATIVA",ativo:true,supervisorId:supervisorLogin.localId
  })));
  const supervisor=await session(supervisorLogin);
  const abrir=(login,saldo)=>call("abrirCaixaOperacional",{
    vendedorId:login.localId,dataOperacional:isoDay,valorInicialCentavos:saldo
  },master.token);
  const [caixaA,caixaB]=await Promise.all([abrir(origemLogin,50000),abrir(destinoLogin,20000)]);
  const [origem,destino]=await Promise.all([session(origemLogin),session(destinoLogin)]);
  const clienteId="qa-cliente-transferencia";
  await criarCliente(origem.uid,origemEquipe,clienteId,"12345678908");
  const vendaCriada=await call("registrarVendaOperacional",venda(caixaA.caixaId,clienteId),origem.token);
  const clienteRef=doc("clientes_operacionais",clienteId);
  const vendaRef=doc("vendas",vendaCriada.vendaId);
  const caixaARef=doc("caixas",caixaA.caixaId),caixaBRef=doc("caixas",caixaB.caixaId);
  const vendaAntes=(await vendaRef.get()).data();
  assert.equal(vendaAntes.saldoDevedorCentavos,12000);
  // Ficha anterior pode não conter atalhos para o contrato; vínculo
  // canônico persistido na venda/parcela é suficiente para a cobrança.
  await clienteRef.update({vendaAtivaId:"",ultimaVendaId:"",vendaId:""});

  const pendente=await call("transferirResponsabilidadeV27",{
    tipo:"CLIENTE",itemId:clienteId,destinoAuthUid:destino.uid,motivo:"Redistribuir carteira no piloto",operacaoId:"transferencia-qa-operacional"
  },supervisor.token);
  assert.ok(pendente.pendente);
  assert.equal((await clienteRef.get()).get("vendedorAuthUid"),origem.uid);

  const entrada={solicitacaoId:pendente.solicitacaoId,decisao:"APROVAR"};
  const decisao=await call("decidirTransferenciaClienteV27",entrada,master.token);
  assert.equal(decisao.status,"APROVADA");
  const cliente=(await clienteRef.get()).data();
  assert.equal(cliente.vendedorAuthUid,destino.uid);
  assert.equal(cliente.equipeId,destinoEquipe);
  assert.equal(cliente.saldoDevedorCentavos,12000);
  assert.equal(cliente.transferidoDeAuthUid,origem.uid);
  assert.deepEqual((await vendaRef.get()).data(),vendaAntes);
  assert.equal((await caixaARef.get()).get("saldoAtualCentavos"),40000);
  assert.equal((await caixaBRef.get()).get("saldoAtualCentavos"),20000);

  assert.equal((await call("decidirTransferenciaClienteV27",entrada,master.token)).jaProcessada,true);
  const avisos=await db.collection("notificacoes").where("entidadeId","==",clienteId).get();
  assert.deepEqual(avisos.docs.map(x=>[x.get("destinatarioAuthUid"),x.get("tipo")]).sort(),
    [[origem.uid,"TRANSFERENCIA_REALIZADA"],[destino.uid,"TRANSFERENCIA_RECEBIDA"]].sort());
  const trilha=await db.collection("logs").where("solicitacaoId","==",pendente.solicitacaoId).get();
  assert.equal(trilha.docs.filter(x=>x.get("tipoAcao")==="TRANSFERENCIA_APROVAR").length,1);

  const [conferenciaA,conferenciaB]=await Promise.all([
    call("conferirCaixaOperacional",{caixaId:caixaA.caixaId},origem.token),
    call("conferirCaixaOperacional",{caixaId:caixaB.caixaId},destino.token)
  ]);
  assert.equal(conferenciaA.carteiraFinalCentavos,0);
  assert.equal(conferenciaB.carteiraFinalCentavos,12000);

  const consultar=token=>call("transferirResponsabilidadeV27",{__integroRota:"CARTEIRA_TRANSFERIDA_V27",clientesIds:[clienteId]},token);
  const carteira=await consultar(destino.token);
  assert.deepEqual(carteira.vendas.map(x=>x.id),[vendaCriada.vendaId]);
  assert.equal(carteira.parcelas.length,4);
  assert.deepEqual((await consultar(origem.token)).vendas,[]);
  const parcela=carteira.parcelas.find(x=>x.numeroParcela===1);
  const input={caixaId:caixaB.caixaId,vendaId:vendaCriada.vendaId,parcelaId:parcela.id,valorCentavos:3000};
  const visita=await call("registrarNaoPagamentoOperacional",{
    caixaId:caixaB.caixaId,vendaId:vendaCriada.vendaId,clienteId,motivo:"Cliente ausente na primeira visita"
  },destino.token);
  assert.equal(visita.ok,true);
  const corrigido=await call("corrigirBaixaCobrancaOperacional",{
    ...input,acao:"PAGAMENTO",motivo:"Cliente retornou e realizou o pagamento"
  },destino.token);
  assert.equal(corrigido.ok,true);
  assert.equal((await clienteRef.get()).get("saldoDevedorCentavos"),9000);
  const segunda=carteira.parcelas.find(x=>x.numeroParcela===2);
  const simples={...input,parcelaId:segunda.id,valorCentavos:500};
  const baixa=await call("registrarPagamentoOperacional",simples,destino.token);
  assert.equal(baixa.saldoClienteCentavos,8500);
  assert.equal((await call("registrarPagamentoOperacional",simples,destino.token)).modo,"IDEMPOTENTE");
  assert.equal((await caixaARef.get()).get("saldoAtualCentavos"),40000);
  assert.equal((await caixaBRef.get()).get("saldoAtualCentavos"),23500);
  const final=await call("conferirCaixaOperacional",{caixaId:caixaB.caixaId},destino.token);
  assert.equal(final.caixaFinalEsperadoCentavos,23500);
  assert.equal(final.carteiraFinalCentavos,8500);
  assert.equal(final.inconsistencias.length,0);
  const vendaDepois=(await vendaRef.get()).data();
  assert.equal(vendaDepois.vendedorAuthUid,origem.uid);
  assert.equal(vendaDepois.caixaId,caixaA.caixaId);
  assert.equal((await doc("parcelas",segunda.id).get()).get("vendedorAuthUid"),origem.uid);
  const finalOrigem=await call("conferirCaixaOperacional",{caixaId:caixaA.caixaId},origem.token);
  assert.equal(finalOrigem.caixaFinalEsperadoCentavos,40000);
  assert.equal(finalOrigem.pendenciasCobranca,0);
  assert.equal(final.pendenciasCobranca,0);
  for (const [box, snapshot, vendedor, valor] of [
    [caixaA,finalOrigem,origem,40000],[caixaB,final,destino,23500]
  ]) {
    const fechado=await call("fecharCaixaOperacional",{
      caixaId:box.caixaId,conferenciaId:snapshot.conferenciaId,valorInformadoCentavos:valor
    },vendedor.token);
    assert.equal(fechado.statusFechamento,"FECHADO");
    assert.equal((await doc("caixas",box.caixaId).get()).get("saldoAtualCentavos"),valor);
  }

});

test("Abertura por duas equipes ignora perfis órfãos ou desabilitados e só cria dois caixas",async()=>{
  const master=await session(await credencial("master.local.a@homologacao.integro.test"),true);
  const norte="equipe-qa-norte-validacao",sul="equipe-qa-sul-validacao";
  for(const [id,nome] of [[norte,"Norte QA"],[sul,"Sul QA"]])
    await doc("equipes",id).set({id,nome,clientePlataformaId:tenant,ativo:true,status:"ATIVO"});
  const a=await vendedorLocal("norte-caixa",norte);
  const b=await vendedorLocal("sul-caixa",sul);
  const disabled=await vendedorLocal("desabilitado-caixa",norte);
  await app.auth().updateUser(disabled.localId,{disabled:true});
  const ghost="qa-vendedor-sem-auth";
  await doc("usuarios",ghost).set({authUid:ghost,nome:"VENDEDOR",cargoChave:"vendedor",
    tipoUsuario:"usuario_cliente",clientePlataformaId:tenant,equipeId:norte,
    acessoLiberado:true,ativo:true,status:"ATIVO"});
  const deleted=await vendedorLocal("excluido-caixa",sul);
  await doc("usuarios",deleted.localId).update({excluido:true});
  const data=await Promise.all([norte,sul].map(equipeId=>call("consultarDatasCaixaEquipe",{equipeId},master.token)));
  assert.deepEqual(data[0].vendedores.map(v=>v.id),[a.localId]);
  assert.deepEqual(data[1].vendedores.map(v=>v.id),[b.localId]);
  assert.deepEqual(data[0].vendedoresSemContaAtiva.map(v=>v.id).sort(),[disabled.localId,ghost].sort());
  assert.equal(data[1].vendedores.some(v=>v.id===deleted.localId),false);
  const abrir=(vendedorId,equipeId)=>call("abrirCaixaOperacional",{vendedorId,equipeId,dataOperacional:isoDay,valorInicialCentavos:0},master.token);
  for(const [vendedorId,equipeId] of [[ghost,norte],[disabled.localId,norte],[deleted.localId,sul]])
    await assert.rejects(abrir(vendedorId,equipeId),status("FAILED_PRECONDITION"));
  await Promise.all([abrir(a.localId,norte),abrir(b.localId,sul)]);
  const caixas=await Promise.all([norte,sul].map(equipeId=>db.collection("caixas")
    .where("clientePlataformaId","==",tenant).where("equipeId","==",equipeId).get()));
  assert.deepEqual(caixas.map(x=>x.size),[1,1]);
  assert.deepEqual(caixas.map(x=>x.docs[0].get("vendedorAuthUid")),[a.localId,b.localId]);
  // O ingresso do gestor deve entrar no caixa certo e liberar venda com saldo suficiente.
  const seller=await session(b), caixaId=caixas[1].docs[0].id;
  assert.equal(seller.caixaId,caixaId);
  const categoriaId="qa-ingresso-duas-equipes";
  await doc("categoriasMovimentacao",categoriaId).set({clientePlataformaId:tenant,nome:"Ingresso QA",tipo:"INGRESSO",ativo:true,status:"ATIVO"});
  const clienteId="qa-cliente-ingresso-sul";
  await criarCliente(b.localId,sul,clienteId,"52998224725");
  const pedido=venda(caixaId,clienteId);
  await assert.rejects(call("registrarVendaOperacional",pedido,seller.token),status("FAILED_PRECONDITION"));
  const ingresso={acaoMovimentacaoCaixa:"CRIAR",caixaId,tipoLancamento:"INGRESSO",valorCentavos:15000,
    categoriaId,origemId:"qa-ingresso-duas-equipes",operacaoId:"qa-ingresso-duas-equipes"};
  const creditado=await call("registrarVendaOperacional",ingresso,master.token);
  assert.equal(creditado.saldoCaixaCentavos,15000);
  const repetido=await call("registrarVendaOperacional",ingresso,master.token);
  assert.equal(repetido.lancamentoId,creditado.lancamentoId);
  assert.equal((await doc("caixas",caixaId).get()).get("saldoAtualCentavos"),15000);
  assert.equal((await caixas[0].docs[0].ref.get()).get("saldoAtualCentavos"),0);
  const recibo=(await doc("lancamentos_financeiros",creditado.lancamentoId).get()).data();
  assert.equal(recibo.vendedorAuthUid,b.localId);
  assert.equal(recibo.caixaId,caixaId);
  const resumo=await call("conferirCaixaOperacional",{caixaId},seller.token);
  assert.equal(resumo.caixaFinalEsperadoCentavos,15000);
  assert.equal(resumo.totalIngressosCentavos,15000);
  const resultado=await call("registrarVendaOperacional",pedido,seller.token);
  assert.equal(resultado.saldoCaixaCentavos,5000);
  assert.equal((await doc("caixas",caixaId).get()).get("saldoAtualCentavos"),5000);
  const caixaNorte=caixas[0].docs[0].id, sellerNorte=await session(a);
  const ingressoNorte={...ingresso,caixaId:caixaNorte,valorCentavos:20000,
    origemId:"qa-ingresso-norte",operacaoId:"qa-ingresso-norte"};
  const creditadoNorte=await call("registrarVendaOperacional",ingressoNorte,master.token);
  assert.equal(creditadoNorte.saldoCaixaCentavos,20000);
  assert.equal((await doc("caixas",caixaId).get()).get("saldoAtualCentavos"),5000);
  assert.equal((await doc("lancamentos_financeiros",creditadoNorte.lancamentoId).get()).get("vendedorAuthUid"),a.localId);
  const resumoNorte=await call("conferirCaixaOperacional",{caixaId:caixaNorte},sellerNorte.token);
  assert.equal(resumoNorte.caixaFinalEsperadoCentavos,20000);
  const clienteNorte="qa-cliente-ingresso-norte";
  await criarCliente(a.localId,norte,clienteNorte,"39053344705");
  const vendidoNorte=await call("registrarVendaOperacional",venda(caixaNorte,clienteNorte),sellerNorte.token);
  assert.equal(vendidoNorte.saldoCaixaCentavos,10000);
  assert.equal((await doc("caixas",caixaId).get()).get("saldoAtualCentavos"),5000);
});

test("correção de ingresso direto religa o caixa sem dinheiro fictício e com estorno idempotente", async () => {
  const [master, gerente, externo, generic, targetLogin, otherLogin] = await Promise.all([
    ...["master.local.a","gerente.a","master.local.b"].map(p=>credencial(p+"@homologacao.integro.test").then(l=>session(l,true))),
    vendedorLocal("correcao-origem", "equipe-a2"),vendedorLocal("correcao-destino","equipe-a2"),vendedorLocal("correcao-terceiro","equipe-a2")
  ]);
  const dia = isoDay;
  const caixa = async (login, tag, initial) => {
    const id= "qa-ingresso-"+tag,seller=login.localId;
    await doc("caixas",id).set({id,clientePlataformaId:tenant,vendedorId:seller,vendedorAuthUid:seller,
      equipeId:"equipe-a2",equipeNome:"NORTE",dataOperacional:dia,status:"ABERTO",ativo:true,
      saldoInicialCentavos:initial,saldoAtualCentavos:initial,saldoAtual:initial/100,valorAtual:initial/100,caixaAtual:initial/100,totalIngressosCentavos:0});
    return id;
  };
  const [orig,dest,terceiro]=await Promise.all([caixa(generic,"origem",4000),caixa(targetLogin,"destino",-2000),caixa(otherLogin,"terceiro",16000)]);
  const cat="qa-correcao-ingresso";
  await doc("categoriasMovimentacao",cat).set({clientePlataformaId:tenant,nome:"Ingresso QA",tipo:"INGRESSO",ativo:true});
  const ingresso=await call("registrarVendaOperacional",{acaoMovimentacaoCaixa:"CRIAR",caixaId:orig,tipoLancamento:"INGRESSO",valorCentavos:30000,origemId:"qa-ingresso-origem",categoriaId:cat},master.token);
  const payload={acaoMovimentacaoCaixa:"CORRIGIR_DESTINO_INGRESSO",lancamentoOriginalId:ingresso.lancamentoId,caixaDestinoId:dest,valorCentavos:30000,motivo:"Ingresso lançado no vendedor errado",saldoOrigemEsperadoCentavos:34000,saldoDestinoEsperadoCentavos:-2000};
  await assert.rejects(call("registrarVendaOperacional",payload,gerente.token),status("PERMISSION_DENIED"));
  await assert.rejects(call("registrarVendaOperacional",payload,externo.token),status("PERMISSION_DENIED"));
  await assert.rejects(call("registrarVendaOperacional",{...payload,valorCentavos:29999},master.token),status("FAILED_PRECONDITION"));
  await assert.rejects(call("registrarVendaOperacional",{...payload,saldoDestinoEsperadoCentavos:0},master.token),status("FAILED_PRECONDITION"));
  await doc("caixas",dest).update({status:"FECHADO"});
  await assert.rejects(call("registrarVendaOperacional",payload,master.token),status("FAILED_PRECONDITION"));
  await doc("caixas",dest).update({status:"ABERTO"});
  assert.equal((await doc("caixas",orig).get()).get("saldoAtualCentavos"),34000);
  const results=await Promise.all([call("registrarVendaOperacional",payload,master.token),call("registrarVendaOperacional",payload,master.token)]);
  assert.deepEqual(results.map(r=>r.modo).sort(),["CRIACAO","IDEMPOTENTE"]);
  const [a,b,c]=await Promise.all([orig,dest,terceiro].map(id=>doc("caixas",id).get()));
  assert.deepEqual([a.get("saldoAtualCentavos"),b.get("saldoAtualCentavos"),c.get("saldoAtualCentavos")],[4000,28000,16000]);
  assert.equal(a.get("totalIngressosCentavos"),0);assert.equal(b.get("totalIngressosCentavos"),30000);
  const o=await doc("lancamentos_financeiros",ingresso.lancamentoId).get();
  assert.equal(o.get("statusLancamento"),"ESTORNADO");assert.equal(o.get("valorCentavos"),30000);
  const rev=await doc("lancamentos_financeiros",o.get("estornoId")).get(),novo=await doc("lancamentos_financeiros",results[0].lancamentoId).get();
  assert.equal(rev.get("reversaoDeId"),o.id);assert.equal(novo.get("caixaId"),dest);assert.equal(novo.get("valorCentavos"),30000);
  assert.equal((await doc("regularizacoes_caixa",results[0].correcaoId).get()).get("valorCentavos"),30000);
  assert.equal((await doc("logs",results[0].correcaoId).get()).get("tipoAcao"),"CORRECAO_DESTINO_INGRESSO");
  assert.equal((await db.collection("lancamentos_financeiros").where("caixaId","==",orig).get()).size,2);
  assert.equal((await db.collection("lancamentos_financeiros").where("caixaId","==",dest).get()).size,1);
  const {calcularConferencia}=require("../functions/box-reconciliation");
  for(const [snap,id] of [[a,orig],[b,dest]]){
    const rows=(await db.collection("lancamentos_financeiros").where("caixaId","==",id).get()).docs.map(d=>({...d.data(),id:d.id}));
    const report=calcularConferencia({box:{...snap.data(),id},ledger:rows,sales:[],payments:[],requests:[],visits:[],installments:[],fail:(code,msg)=>{throw Error(msg)}});
    assert.deepEqual(report.inconsistencias,[]);assert.equal(report.caixaFinalEsperadoCentavos,snap.get("saldoAtualCentavos"));
  }
  await assert.rejects(call("registrarVendaOperacional",{...payload,caixaDestinoId:terceiro},master.token),status("ALREADY_EXISTS"));
});
