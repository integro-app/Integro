const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} = require("@firebase/rules-unit-testing");
const {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  documentId,
  startAfter,
  serverTimestamp,
  runTransaction,
  where
} = require("firebase/firestore");
const { ref, uploadBytes, listAll } = require("firebase/storage");

// Usar o mesmo projeto dos emuladores para permitir leitura cruzada Storage -> Firestore.
const projectId = "integro-novo";
let testEnv;

const profiles = {
  masterGlobal: { uid: "master_global_uid", tenant: "tenant_a", role: "master_global" },
  usuarioIntegro: { uid: "usuario_integro_uid", tenant: "tenant_a", role: "usuario_integro" },
  masterA: { uid: "master_a_uid", tenant: "tenant_a", role: "master_local" },
  gerenteA: { uid: "gerente_a_uid", tenant: "tenant_a", role: "gerente" },
  administrativoA: { uid: "administrativo_a_uid", tenant: "tenant_a", role: "administrativo" },
  gerenteFinanceiroA: { uid: "gerente_fin_a_uid", tenant: "tenant_a", role: "gerente", permissoes: { financeiro: { ver: true, podeVerLedgerFinanceiro: true, criarLancamento: true, podeCriarLancamentoFinanceiro: true, podeEstornarLancamento: true, aprovar: true } } },
  financeiroA: { uid: "financeiro_a_uid", tenant: "tenant_a", role: "financeiro", permissoes: { financeiro: { podeVerLedgerFinanceiro: true, criarLancamento: true, aprovar: true, podeEstornarLancamento: true, podeRegularizarCaixa: true, podeVerReconciliacao: true, podeTratarDivergencia: true } } },
  supervisor1: { uid: "supervisor_1_uid", tenant: "tenant_a", role: "supervisor", equipeId: "equipe_1", permissoes: { financeiro: { podeVerLedgerFinanceiro: true, podeEstornarLancamento: true }, caixas: { podeReabrirCaixa: true, podeTratarDivergencia: true }, solicitacoes: { aprovar: true } } },
  supervisor2: { uid: "supervisor_2_uid", tenant: "tenant_a", role: "supervisor", equipeId: "equipe_2", permissoes: { financeiro: { podeVerLedgerFinanceiro: true, podeEstornarLancamento: true }, caixas: { podeReabrirCaixa: true }, solicitacoes: { aprovar: true } } },
  auditorA: { uid: "auditor_a_uid", tenant: "tenant_a", role: "auditor" },
  vendedor1: { uid: "vendedor_1_uid", tenant: "tenant_a", role: "vendedor", equipeId: "equipe_1" },
  vendedor2: { uid: "vendedor_2_uid", tenant: "tenant_a", role: "vendedor", equipeId: "equipe_2" },
  captadorA: { uid: "captador_a_uid", tenant: "tenant_a", role: "captador", permissoes: { indicacoes: { criarIndicacao: true } } },
  masterB: { uid: "master_b_uid", tenant: "tenant_b", role: "master_local" },
  bloqueado: { uid: "bloqueado_uid", tenant: "tenant_a", role: "financeiro", status: "BLOQUEADO" },
  inativo: { uid: "inativo_uid", tenant: "tenant_a", role: "vendedor", status: "INATIVO", equipeId: "equipe_1" },
  semTenant: { uid: "sem_tenant_uid", tenant: "", role: "financeiro" },
  semPermissao: { uid: "sem_permissao_uid", tenant: "tenant_a", role: "financeiro", permissoes: {} }
};

function appDb(profile) {
  return testEnv.authenticatedContext(profile.uid).firestore();
}

async function seedDoc(tx, collection, id, data) {
  await tx.set(doc(tx.firestore(), collection, id), data);
}

function userDoc(profile) {
  return {
    authUid: profile.uid,
    clientePlataformaId: profile.tenant,
    tipoUsuario: profile.role,
    cargoChave: profile.role,
    status: profile.status || "ATIVO",
    acessoLiberado: profile.acessoLiberado !== false,
    equipeId: profile.equipeId || "",
    equipesIds: profile.equipeId ? [profile.equipeId] : [],
    permissoes: profile.permissoes || {}
  };
}

async function seedBase() {
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    for (const profile of Object.values(profiles)) {
      await setDoc(doc(admin, "usuarios", profile.uid), userDoc(profile));
    }
    await setDoc(doc(admin, "caixas", "caixa_a_1"), caixa({ id: "caixa_a_1", vendedorAuthUid: profiles.vendedor1.uid }));
    await setDoc(doc(admin, "caixas", "caixa_a_2"), caixa({ id: "caixa_a_2", vendedorId: profiles.vendedor2.uid, vendedorAuthUid: profiles.vendedor2.uid, equipeId: "equipe_2" }));
    await setDoc(doc(admin, "caixas", "caixa_fechado"), caixa({ id: "caixa_fechado", status: "FECHADO", vendedorAuthUid: profiles.vendedor1.uid }));
    await setDoc(doc(admin, "caixas", "caixa_reaberto"), caixa({ id: "caixa_reaberto", status: "REABERTO", vendedorAuthUid: profiles.vendedor1.uid }));
    await setDoc(doc(admin, "caixas", "caixa_b_1"), caixa({ id: "caixa_b_1", clientePlataformaId: "tenant_b", vendedorId: "vend_b", vendedorAuthUid: "vend_b_uid" }));
    await setDoc(doc(admin, "vendas", "venda_a_1"), venda());
    await setDoc(doc(admin, "parcelas", "parcela_a_1"), parcela());
    await setDoc(doc(admin, "clientes_operacionais", "cliente_a_1"), clienteOperacional());
    await setDoc(doc(admin, "lancamentos_financeiros", "lf_pagamento_1"), ledger({ tipoLancamento: "PAGAMENTO", origemId: "pagamento_1" }));
    await setDoc(doc(admin, "lancamentos_financeiros", "lf_gasto_aberto"), ledger({ tipoLancamento: "GASTO", natureza: "DEBITO", origem: "GASTO", origemId: "gasto_aberto", operacaoId: "gasto_aberto", valorCentavos: 500 }));
    await setDoc(doc(admin, "lancamentos_financeiros", "lf_gasto_fechado"), ledger({ caixaId: "caixa_fechado", tipoLancamento: "GASTO", natureza: "DEBITO", origem: "GASTO", origemId: "gasto_fechado", operacaoId: "gasto_fechado", valorCentavos: 500 }));
    await setDoc(doc(admin, "fechamentos_caixa", "fechamento_caixa_a_1"), fechamento());
    await setDoc(doc(admin, "fechamentos_caixa", "fechamento_caixa_reaberto"), fechamento({ fechamentoId: "fechamento_caixa_reaberto", caixaId: "caixa_reaberto", reaberto: true }));
    await setDoc(doc(admin, "indicacoes", "indicacao_a_1"), indicacao({ vendedorDestinoId: profiles.vendedor1.uid }));
    await setDoc(doc(admin, "indicacoes", "indicacao_a_2"), indicacao({ vendedorDestinoId: profiles.vendedor2.uid }));
    await setDoc(doc(admin, "solicitacoes", "sol_a_1"), solicitacao());
    await setDoc(doc(admin, "conversas", "conversa_a_1"), conversa());
    await setDoc(doc(admin, "conversas", "conversa_a_1", "mensagens", "msg_a_1"), mensagem());
  });
}

function tenantFields(extra = {}) {
  return { clientePlataformaId: "tenant_a", equipeId: "equipe_1", ...extra };
}

function caixa(extra = {}) {
  return tenantFields({
    caixaId: extra.id || "caixa_a_1",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    status: "ABERTO",
    dataOperacional: "2026-07-13",
    saldoInicialCentavos: 10000,
    saldoAtualCentavos: 10000,
    criadoEm: "ts",
    ...extra
  });
}

function ledger(extra = {}) {
  return tenantFields({
    caixaId: "caixa_a_1",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    tipoLancamento: "AJUSTE",
    natureza: "CREDITO",
    origem: "AJUSTE",
    origemId: "origem_1",
    operacaoId: "op_1",
    valorCentavos: 1000,
    statusLancamento: "CONFIRMADO",
    criadoPorId: profiles.financeiroA.uid,
    criadoEm: "ts",
    dataOperacional: "2026-07-13",
    ...extra
  });
}

function fechamento(extra = {}) {
  return tenantFields({
    fechamentoId: "fechamento_caixa_a_1",
    caixaId: "caixa_a_1",
    vendedorId: profiles.vendedor1.uid,
    statusFechamento: "FECHADO",
    dataOperacional: "2026-07-13",
    caixaFinalEsperadoCentavos: 10000,
    caixaFinalInformadoCentavos: 10000,
    valorEsperadoCentavos: 10000,
    valorInformadoCentavos: 10000,
    diferencaCentavos: 0,
    snapshotAuditoria: { caixaId: "caixa_a_1" },
    ...extra
  });
}

function venda(extra = {}) {
  return tenantFields({
    caixaId: "caixa_a_1",
    clienteId: "cliente_a_1",
    clienteOperacionalId: "cliente_a_1",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    operacaoId: "op_venda_1",
    valorEmprestadoCentavos: 1000,
    valorTotalVendaCentavos: 1200,
    criadoEm: "ts",
    ...extra
  });
}

function parcela(extra = {}) {
  return tenantFields({
    caixaId: "caixa_a_1",
    vendaId: "venda_a_1",
    clienteId: "cliente_a_1",
    clienteOperacionalId: "cliente_a_1",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    valorCentavos: 1200,
    valorParcelaCentavos: 1200,
    valorPagoCentavos: 0,
    criadoEm: "ts",
    ...extra
  });
}

function pagamento(extra = {}) {
  return tenantFields({
    caixaId: "caixa_a_1",
    clienteId: "cliente_a_1",
    clienteOperacionalId: "cliente_a_1",
    vendaId: "venda_a_1",
    parcelaId: "parcela_a_1",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    valorCentavos: 100,
    operacaoId: "pg_op",
    criadoEm: "ts",
    ...extra
  });
}

function clienteOperacional(extra = {}) {
  return tenantFields({
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    saldoDevedorCentavos: 0,
    possuiVendaAtiva: false,
    criadoEm: "ts",
    ...extra
  });
}

function indicacao(extra = {}) {
  return tenantFields({
    clienteOperacionalId: "cliente_a_1",
    captadorId: profiles.captadorA.uid,
    status: "ATRIBUIDA",
    criadoEm: "ts",
    ...extra
  });
}

function solicitacao(extra = {}) {
  return tenantFields({
    tipo: "INGRESSO",
    status: "PENDENTE",
    valorCentavos: 1000,
    criadoPorId: profiles.vendedor1.uid,
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    criadoEm: "ts",
    ...extra
  });
}

function conversa(extra = {}) {
  return tenantFields({
    tipo: "DIRETA",
    participantesIds: [profiles.masterA.uid, profiles.vendedor1.uid],
    participantesNomes: {
      [profiles.masterA.uid]: "Master",
      [profiles.vendedor1.uid]: "Vendedor"
    },
    ultimaMensagem: "",
    ultimaMensagemEm: "",
    criadoEm: "ts",
    atualizadoEm: "ts",
    ...extra
  });
}

function mensagem(extra = {}) {
  return tenantFields({
    conversaId: "conversa_a_1",
    remetenteId: profiles.vendedor1.uid,
    remetenteNome: "Vendedor",
    remetenteCargo: "vendedor",
    texto: "Ola equipe",
    criadoEm: "ts",
    dataOperacional: "2026-07-13",
    status: "ENVIADA",
    ...extra
  });
}

test.before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8")
    },
    storage: {
      rules: fs.readFileSync(path.join(__dirname, "..", "storage.rules"), "utf8")
    }
  });
});

test.beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedBase();
});

test.after(async () => {
  await testEnv.cleanup();
});

test("M02: funcionario Integro delegado nao consulta Firestore operacional nem listagem de empresas", async () => {
  const funcionario = { ...profiles.usuarioIntegro, tenant: "" };
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "usuarios", funcionario.uid), {
      ...userDoc(funcionario), clientesLeituraAutorizada: ["tenant_a"]
    });
    await setDoc(doc(admin, "clientes_integro", "tenant_a"), {
      nome: "Empresa A", status: "ATIVO", acessoLiberado: true
    });
    await setDoc(doc(admin, "clientes_integro", "tenant_b"), {
      nome: "Empresa B", status: "ATIVO", acessoLiberado: true
    });
    await setDoc(doc(admin, "cargos", "cargo_a"), { clientePlataformaId: "tenant_a", nome: "Vendedor" });
    await setDoc(doc(admin, "equipes", "equipe_a"), { clientePlataformaId: "tenant_a", nome: "Equipe" });
    await setDoc(doc(admin, "permissoes_cargo", "permissao_a"), {
      clientePlataformaId: "tenant_a", usuarios: true
    });
  });
  await assertSucceeds(getDoc(doc(appDb(funcionario), "usuarios", funcionario.uid)));
  for (const [colecao, id] of [
    ["clientes_integro", "tenant_a"], ["clientes_integro", "tenant_b"],
    ["caixas", "caixa_a_1"], ["vendas", "venda_a_1"],
    ["lancamentos_financeiros", "lf_pagamento_1"], ["parcelas", "parcela_a_1"],
    ["clientes_operacionais", "cliente_a_1"],
    ["cargos", "cargo_a"], ["equipes", "equipe_a"], ["permissoes_cargo", "permissao_a"]
  ]) {
    await assertFails(getDoc(doc(appDb(funcionario), colecao, id)));
  }
  await assertFails(getDocs(collection(appDb(funcionario), "clientes_integro")));
  // M02: delegacao concedida no perfil e insumo de validacao da callable,
  // jamais uma autorizacao para leitura direta via SDK do Firestore.
});

test("M02: equipe interna nao herda bypass mesmo com tenant preenchido; Global preservado", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "clientes_integro", "tenant_a"), {
      nome: "Empresa A", status: "ATIVO", acessoLiberado: true
    });
    await setDoc(doc(admin, "cargos", "cargo_a"), { clientePlataformaId: "tenant_a", nome: "Vendedor" });
    await setDoc(doc(admin, "configuracoes_empresas", "tenant_a"), { clientePlataformaId: "tenant_a", operacao: { limite: 100 } });
    await setDoc(doc(admin, "logs", "log_tenant_a"), { clientePlataformaId: "tenant_a", tipoAcao: "OPERACAO" });
    await setDoc(doc(admin, "categoriasMovimentacao", "cat_tenant_a"), { clientePlataformaId: "tenant_a", nome: "Categoria" });
    await setDoc(doc(admin, "transferencias_solicitacoes", "transf_tenant_a"), { clientePlataformaId: "tenant_a", valorCentavos: 100 });
    await setDoc(doc(admin, "notificacoes", "nota_interna"), {
      clientePlataformaId: "", destinatarioAuthUid: profiles.usuarioIntegro.uid,
      titulo: "Aviso individual", mensagem: "Atualizacao"
    });
    await setDoc(doc(admin, "notificacoes", "nota_outro"), {
      clientePlataformaId: "tenant_a", destinatarioAuthUid: profiles.vendedor1.uid,
      titulo: "Aviso privado", mensagem: "Outro usuario"
    });
  });
  const interno = appDb(profiles.usuarioIntegro);
  for (const [colecao,id] of [
    ["clientes_integro","tenant_a"],["caixas","caixa_a_1"],
    ["vendas","venda_a_1"],["lancamentos_financeiros","lf_pagamento_1"],
    ["cargos","cargo_a"], ["configuracoes_empresas","tenant_a"],
    ["logs","log_tenant_a"], ["categoriasMovimentacao","cat_tenant_a"],
    ["transferencias_solicitacoes","transf_tenant_a"]
  ]) await assertFails(getDoc(doc(interno,colecao,id)));
  await assertSucceeds(getDoc(doc(interno,"notificacoes","nota_interna")));
  await assertFails(getDoc(doc(interno,"notificacoes","nota_outro")));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterGlobal),"clientes_integro","tenant_a")));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterGlobal),"caixas","caixa_a_1")));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterA),"clientes_integro","tenant_a")));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterA),"configuracoes_empresas","tenant_a")));
});

test("tenant: usuario A le A e nao le B", async () => {
  await assertSucceeds(getDoc(doc(appDb(profiles.masterA), "caixas", "caixa_a_1")));
  await assertFails(getDoc(doc(appDb(profiles.masterA), "caixas", "caixa_b_1")));
});

test("login: perfil proprio e fallback por authUid funcionam sem liberar outro usuario", async () => {
  for (const perfil of [profiles.masterA, profiles.supervisor1, profiles.vendedor1, profiles.financeiroA]) {
    const proprio = await assertSucceeds(getDoc(doc(appDb(perfil), "usuarios", perfil.uid)));
    assert.equal(proprio.exists(), true);
    const consulta = query(collection(appDb(perfil), "usuarios"), where("authUid", "==", perfil.uid), limit(2));
    const resultado = await assertSucceeds(getDocs(consulta));
    assert.equal(resultado.size, 1);
  }

  await assertFails(getDocs(query(
    collection(appDb(profiles.vendedor1), "usuarios"),
    where("authUid", "==", profiles.vendedor2.uid),
    limit(2)
  )));

  const inativo = await assertSucceeds(getDoc(doc(appDb(profiles.inativo), "usuarios", profiles.inativo.uid)));
  assert.equal(inativo.data().status, "INATIVO");
  await assertFails(getDoc(doc(appDb(profiles.inativo), "caixas", "caixa_a_1")));
});

test("usuarios: master local cria somente convite pendente no proprio tenant", async () => {
  const convite = {
    authUid: "",
    nome: "Novo Vendedor",
    nomeCompleto: "Novo Vendedor",
    email: "novo@tenant-a.com",
    emailNormalizado: "novo@tenant-a.com",
    tipoUsuario: "vendedor",
    tipoUsuarioOficial: "vendedor",
    cargoId: "cargo_vendedor",
    cargoNome: "Vendedor",
    status: "CONVITE_PENDENTE",
    acessoLiberado: false,
    convitePendente: true,
    provisionamentoAuth: "PENDENTE_BACKEND",
    clientePlataformaId: profiles.masterA.tenant,
    criadoPorUid: profiles.masterA.uid,
    criadoEm: "2026-07-30T12:00:00-03:00"
  };

  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "usuarios", "convite_a_1"), convite));
  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "usuarios", "convite_captador_equipes"), {
    ...convite,
    email: "captador@tenant-a.com",
    emailNormalizado: "captador@tenant-a.com",
    tipoUsuario: "captador",
    tipoUsuarioOficial: "captador",
    cargoId: "cargo_captador",
    cargoNome: "Captador",
    equipeId: "equipe_a_1",
    equipesIds: ["equipe_a_1", "equipe_a_2"],
    equipeIds: ["equipe_a_1", "equipe_a_2"]
  }));
  await assertSucceeds(getDocs(query(
    collection(appDb(profiles.masterA), "usuarios"),
    where("clientePlataformaId", "==", profiles.masterA.tenant),
    limit(120)
  )));
  await assertFails(setDoc(doc(appDb(profiles.masterB), "usuarios", "convite_tenant_cruzado"), convite));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "usuarios", "convite_vendedor"), {
    ...convite,
    criadoPorUid: profiles.vendedor1.uid
  }));
  await assertFails(setDoc(doc(appDb(profiles.masterA), "usuarios", "convite_liberado"), {
    ...convite,
    acessoLiberado: true
  }));
  await assertFails(setDoc(doc(appDb(profiles.masterA), "usuarios", "convite_auth_vinculado"), {
    ...convite,
    authUid: "uid_indevido"
  }));
  await assertFails(setDoc(doc(appDb(profiles.masterA), "usuarios", "convite_master_global"), {
    ...convite,
    tipoUsuario: "master_global"
  }));
});
test("usuarios do chat: perfis ativos listam somente o proprio tenant", async () => {
  for (const perfil of [profiles.masterA, profiles.vendedor1, profiles.financeiroA, profiles.auditorA, profiles.captadorA]) {
    const consulta = query(
      collection(appDb(perfil), "usuarios"),
      where("clientePlataformaId", "==", perfil.tenant),
      limit(120)
    );
    await assertSucceeds(getDocs(consulta));
  }

  await assertFails(getDocs(query(
    collection(appDb(profiles.vendedor1), "usuarios"),
    where("clientePlataformaId", "==", profiles.masterB.tenant),
    limit(120)
  )));
});

test("tenant: criacao para tenant B, troca de tenant, sem tenant, bloqueado e sem acesso sao bloqueados", async () => {
  await assertFails(setDoc(doc(appDb(profiles.masterA), "caixas", "cx_err"), caixa({ clientePlataformaId: "tenant_b" })));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "caixas", "caixa_a_1"), { clientePlataformaId: "tenant_b" }));
  await assertFails(getDoc(doc(appDb(profiles.semTenant), "caixas", "caixa_a_1")));
  await assertFails(getDoc(doc(appDb(profiles.bloqueado), "caixas", "caixa_a_1")));
  const semAcesso = { ...profiles.semPermissao, uid: "sem_acesso_uid", acessoLiberado: false };
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "usuarios", semAcesso.uid), userDoc(semAcesso)));
  await assertFails(getDoc(doc(appDb(semAcesso), "caixas", "caixa_a_1")));
});

test("ledger: financeiro e auditor leem, vendedor nao cria ajuste/estorno, master cria regularizacao", async () => {
  await assertSucceeds(getDoc(doc(appDb(profiles.financeiroA), "lancamentos_financeiros", "lf_pagamento_1")));
  await assertSucceeds(getDoc(doc(appDb(profiles.auditorA), "lancamentos_financeiros", "lf_pagamento_1")));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "lancamentos_financeiros", "lf_ajuste_v"), ledger({ criadoPorId: profiles.vendedor1.uid })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "lancamentos_financeiros", "lf_estorno_v"), ledger({ tipoLancamento: "ESTORNO", natureza: "DEBITO", origemId: "lf_pagamento_1", criadoPorId: profiles.vendedor1.uid })));
  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "lancamentos_financeiros", "lf_regularizacao_1"), ledger({ tipoLancamento: "REGULARIZACAO", natureza: "CREDITO", origemId: "fechamento_caixa_a_1" })));
});

test("ledger: supervisor autorizado dentro da equipe, fora bloqueado", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.supervisor1), "lancamentos_financeiros", "lf_ingresso_sup"), ledger({ tipoLancamento: "INGRESSO", natureza: "CREDITO", origemId: "sol_1", criadoPorId: profiles.supervisor1.uid })));
  await assertFails(setDoc(doc(appDb(profiles.supervisor2), "lancamentos_financeiros", "lf_ingresso_sup2"), ledger({ tipoLancamento: "INGRESSO", natureza: "CREDITO", origemId: "sol_1", criadoPorId: profiles.supervisor2.uid })));
});

test("ledger: update valor/origem bloqueado, estorno autorizado permitido e delete bloqueado", async () => {
  await assertFails(updateDoc(doc(appDb(profiles.financeiroA), "lancamentos_financeiros", "lf_pagamento_1"), { valorCentavos: 999 }));
  await assertFails(updateDoc(doc(appDb(profiles.financeiroA), "lancamentos_financeiros", "lf_pagamento_1"), { origemId: "outra" }));
  await assertSucceeds(updateDoc(doc(appDb(profiles.financeiroA), "lancamentos_financeiros", "lf_pagamento_1"), { statusLancamento: "ESTORNADO" }));
  await assertFails(deleteDoc(doc(appDb(profiles.financeiroA), "lancamentos_financeiros", "lf_pagamento_1")));
});

test("caixa: abertura somente pelo servidor, leitura somente no escopo autorizado", async () => {
  for (const profile of [profiles.vendedor1, profiles.masterA, profiles.supervisor1, profiles.financeiroA]) {
    await assertFails(setDoc(doc(appDb(profile), "caixas", "caixa_abertura_cliente"), caixa({
      caixaId: "caixa_abertura_cliente", vendedorAuthUid: profiles.vendedor1.uid
    })));
  }
  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "caixas", "caixa_a_1")));
  await assertFails(getDoc(doc(appDb(profiles.vendedor1), "caixas", "caixa_a_2")));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterA), "fechamentos_caixa", "fechamento_inexistente")));
  await assertFails(getDoc(doc(appDb(profiles.masterB), "fechamentos_caixa", "fechamento_caixa_a_1")));
});

test("caixa: fechamento proprio permitido, vendedor reabre bloqueado, supervisor equipe reabre e outra equipe bloqueia", async () => {
  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "caixas", "caixa_a_1"), { status: "FECHADO" }));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "caixas", "caixa_fechado"), { status: "REABERTO" }));
  await assertSucceeds(updateDoc(doc(appDb(profiles.supervisor1), "caixas", "caixa_fechado"), { status: "REABERTO" }));
  await assertFails(updateDoc(doc(appDb(profiles.supervisor2), "caixas", "caixa_fechado"), { status: "REABERTO" }));
});

test("caixa: update de data operacional e delete bloqueados", async () => {
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "caixas", "caixa_a_1"), { dataOperacional: "2026-07-14" }));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "caixas", "caixa_a_1")));
});

test("fechamento: cria valido, outro tenant bloqueado e snapshot imutavel", async () => {
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "caixas", "caixa_a_novo"), caixa({ id: "caixa_a_novo", vendedorAuthUid: profiles.vendedor1.uid })));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "fechamentos_caixa", "fechamento_caixa_a_novo"), fechamento({ fechamentoId: "fechamento_caixa_a_novo", caixaId: "caixa_a_novo" })));
  await assertFails(setDoc(doc(appDb(profiles.masterA), "fechamentos_caixa", "fechamento_caixa_b_1"), fechamento({ clientePlataformaId: "tenant_b", caixaId: "caixa_b_1" })));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "fechamentos_caixa", "fechamento_caixa_a_1"), { caixaFinalEsperadoCentavos: 1 }));
});

test("historico: create permitido, update/delete bloqueados", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "historico_estados_caixa", "hist_1"), tenantFields({ caixaId: "caixa_a_1", statusAnterior: "ABERTO", statusNovo: "FECHADO" })));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "historico_estados_caixa", "hist_1"), { statusNovo: "REABERTO" }));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "historico_estados_caixa", "hist_1")));
});

test("historico refechamento: cria somente para caixa reaberto e permanece imutavel", async () => {
  const payload = fechamento({
    fechamentoId: "fechamento_caixa_reaberto",
    caixaId: "caixa_reaberto",
    modo: "REFECHAMENTO",
    statusAnterior: "REABERTO",
    statusNovo: "FECHADO",
    vendedorAuthUid: profiles.vendedor1.uid,
    autorId: profiles.vendedor1.uid,
    snapshotAuditoria: { caixaId: "caixa_reaberto" }
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "historico_fechamentos_caixa", "hist_refechamento_ok"), payload));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "historico_fechamentos_caixa", "hist_refechamento_fechado"), { ...payload, caixaId: "caixa_fechado", fechamentoId: "fechamento_caixa_fechado" }));
  await assertFails(setDoc(doc(appDb(profiles.vendedor2), "historico_fechamentos_caixa", "hist_refechamento_outro_vendedor"), payload));
  await assertFails(setDoc(doc(appDb(profiles.masterB), "historico_fechamentos_caixa", "hist_refechamento_outro_tenant"), { ...payload, clientePlataformaId: "tenant_b" }));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "historico_fechamentos_caixa", "hist_refechamento_ok"), { statusNovo: "DIVERGENTE" }));
  await assertFails(deleteDoc(doc(appDb(profiles.vendedor1), "historico_fechamentos_caixa", "hist_refechamento_ok")));
});

test("pagamento/venda: vendedor cria venda propria, caixa de outro bloqueia, pagamento proprio permitido e caixa fechado bloqueia", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "vendas", "venda_nova"), venda({ operacaoId: "op_nova" })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "vendas", "venda_outro"), venda({ caixaId: "caixa_a_2", vendedorId: profiles.vendedor2.uid, vendedorAuthUid: profiles.vendedor2.uid })));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "pagamentos", "pg_ok"), pagamento()));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "pagamentos", "pg_fechado"), pagamento({ caixaId: "caixa_fechado" })));
});

test("pagamento/venda: caixa reaberto permite proprio vendedor e bloqueia fechado, outro vendedor e outro tenant", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "vendas", "venda_reaberta"), venda({ caixaId: "caixa_reaberto", operacaoId: "op_venda_reaberta" })));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "pagamentos", "pg_reaberto"), pagamento({ caixaId: "caixa_reaberto", operacaoId: "pg_op_reaberto" })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "vendas", "venda_reaberta_outro_vendedor"), venda({ caixaId: "caixa_a_2", vendedorId: profiles.vendedor2.uid, vendedorAuthUid: profiles.vendedor2.uid, operacaoId: "op_outro_vendedor" })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "pagamentos", "pg_reaberto_outro_vendedor"), pagamento({ caixaId: "caixa_a_2", vendedorId: profiles.vendedor2.uid, vendedorAuthUid: profiles.vendedor2.uid, operacaoId: "pg_outro_vendedor" })));
  await assertFails(setDoc(doc(appDb(profiles.masterA), "vendas", "venda_reaberta_outro_tenant"), venda({ caixaId: "caixa_b_1", clientePlataformaId: "tenant_b", vendedorId: "vend_b", vendedorAuthUid: "vend_b_uid", operacaoId: "op_tenant_b" })));
});

test("pagamento/venda: alteração de valor original e delete bloqueados", async () => {
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "pagamentos", "pg_exist"), pagamento()));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "pagamentos", "pg_exist"), { valorCentavos: 200 }));
  await assertFails(deleteDoc(doc(appDb(profiles.vendedor1), "vendas", "venda_a_1")));
});

test("indicacoes: captador cria, vendedor le atribuida, outro nao, marca atendimento, redistribui/delete bloqueados", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.captadorA), "indicacoes", "indicacao_nova"), indicacao({ status: "RECEBIDA" })));
  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "indicacoes", "indicacao_a_1")));
  await assertFails(getDoc(doc(appDb(profiles.vendedor1), "indicacoes", "indicacao_a_2")));
  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "indicacao_a_1"), { status: "EM_ATENDIMENTO" }));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "indicacao_a_1"), { vendedorDestinoId: profiles.vendedor2.uid }));
  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "indicacao_a_1"), { status: "CONVERTIDA", statusIndicacao: "CONVERTIDA", vendaId: "venda_a_1", atualizadoEm: "ts2" }));
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "indicacoes", "indicacao_sem_venda"), indicacao({ vendedorDestinoId: profiles.vendedor1.uid })));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "indicacao_sem_venda"), { status: "CONVERTIDA", statusIndicacao: "CONVERTIDA", vendaId: "venda_inexistente", atualizadoEm: "ts2" }));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "indicacoes", "indicacao_a_1")));
});

test("leads: regras aceitam os payloads reais do vendedor e bloqueiam alteracoes fora do fluxo", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "indicacoes", "lead_atendimento"), indicacao({
      status: "ATRIBUIDA", statusIndicacao: "ATRIBUIDA", statusLead: "NOVO_LEAD",
      vendedorDestinoId: profiles.vendedor1.uid, vendedorAuthUid: profiles.vendedor1.uid
    }));
    await setDoc(doc(admin, "indicacoes", "lead_recusa"), indicacao({
      status: "ATRIBUIDA", statusIndicacao: "ATRIBUIDA", statusLead: "NOVO_LEAD",
      vendedorDestinoId: profiles.vendedor1.uid, vendedorAuthUid: profiles.vendedor1.uid
    }));
    await setDoc(doc(admin, "indicacoes", "lead_devolucao"), indicacao({
      clienteOperacionalId: "cliente_lead_devolucao",
      status: "ATRIBUIDA", statusIndicacao: "ATRIBUIDA", statusLead: "NOVO_LEAD",
      vendedorDestinoId: profiles.vendedor1.uid, vendedorDestinoNome: "Vendedor 1",
      vendedorAuthUid: profiles.vendedor1.uid, vendedorDestinoAuthUid: profiles.vendedor1.uid,
      vendedorId: profiles.vendedor1.uid, vendedorNome: "Vendedor 1",
      equipeDestinoId: "equipe_1", equipeDestinoNome: "Equipe 1"
    }));
    await setDoc(doc(admin, "clientes_operacionais", "cliente_lead_devolucao"), clienteOperacional({
      statusCliente: "LEAD", status: "LEAD", statusAtendimento: "AGUARDANDO_ATENDIMENTO",
      vendedorId: profiles.vendedor1.uid, vendedorAuthUid: profiles.vendedor1.uid,
      vendedorDocumentoId: profiles.vendedor1.uid, vendedorNome: "Vendedor 1",
      equipeId: "equipe_1", equipeNome: "Equipe 1"
    }));
    await setDoc(doc(admin, "indicacoes", "lead_conversao"), indicacao({
      status: "EM_ATENDIMENTO", statusIndicacao: "EM_ATENDIMENTO", statusLead: "EM_ATENDIMENTO",
      vendedorDestinoId: profiles.vendedor1.uid, vendedorAuthUid: profiles.vendedor1.uid
    }));
  });

  const auditoriaAtendimento = {
    atualizadoPor: profiles.vendedor1.uid,
    atualizadoPorNome: "Vendedor 1",
    atualizadoEmTexto: "2026-08-12T14:00:00-03:00",
    ultimaAlteracaoTipo: "INDICACAO_EM_ATENDIMENTO",
    atualizadoEm: "ts2"
  };

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "lead_atendimento"), {
    status: "EM_ATENDIMENTO", statusIndicacao: "EM_ATENDIMENTO", statusLead: "EM_ATENDIMENTO",
    dataInicioAtendimento: "2026-08-12T14:00:00-03:00",
    ...auditoriaAtendimento
  }));

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "lead_atendimento"), {
    status: "NAO_CONVERTIDA", statusIndicacao: "NAO_CONVERTIDA", statusLead: "NAO_CONVERTIDA",
    motivoNaoConversao: "SEM_INTERESSE", dataNaoConversao: "2026-08-12T14:10:00-03:00",
    atualizadoPor: profiles.vendedor1.uid, atualizadoPorNome: "Vendedor 1",
    atualizadoEmTexto: "2026-08-12T14:10:00-03:00", ultimaAlteracaoTipo: "INDICACAO_NAO_CONVERTIDA", atualizadoEm: "ts3"
  }));

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "lead_recusa"), {
    status: "RECUSADA", statusIndicacao: "RECUSADA", statusLead: "RECUSADA",
    motivoRecusa: "SEM PERFIL", dataRecusa: "2026-08-12T14:20:00-03:00",
    atualizadoPor: profiles.vendedor1.uid, atualizadoPorNome: "Vendedor 1",
    atualizadoEmTexto: "2026-08-12T14:20:00-03:00", ultimaAlteracaoTipo: "INDICACAO_RECUSADA", atualizadoEm: "ts4"
  }));

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "lead_devolucao"), {
    status: "DEVOLVIDA", statusIndicacao: "DEVOLVIDA", statusLead: "DEVOLVIDA",
    motivoDevolucao: "Fora da rota", dataDevolucao: "2026-08-12T14:30:00-03:00",
    vendedorDestinoId: "", vendedorDestinoNome: "", vendedorAuthUid: "", vendedorDestinoAuthUid: "",
    vendedorUid: "", vendedorDocumentoId: "", vendedorId: "", vendedorNome: "",
    equipeDestinoId: "", equipeDestinoNome: "", equipeId: "", equipeNome: "",
    atualizadoPor: profiles.vendedor1.uid, atualizadoPorNome: "Vendedor 1",
    atualizadoEmTexto: "2026-08-12T14:30:00-03:00", ultimaAlteracaoTipo: "INDICACAO_DEVOLVIDA", atualizadoEm: "ts5"
  }));

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "clientes_operacionais", "cliente_lead_devolucao"), {
    vendedorId: "", vendedorAuthUid: "", vendedorUid: "", vendedorDocumentoId: "", vendedorNome: "",
    equipeId: "", equipeNome: "", statusAtendimento: "AGUARDANDO_REDISTRIBUICAO",
    atualizadoPor: profiles.vendedor1.uid, atualizadoPorNome: "Vendedor 1",
    atualizadoEmTexto: "2026-08-12T14:30:00-03:00", atualizadoEm: "ts5"
  }));

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "lead_conversao"), {
    status: "CONVERTIDA", statusIndicacao: "CONVERTIDA", statusLead: "CONVERTIDA",
    vendaId: "venda_a_1", valorVendaCentavos: 15000, dataConversao: "2026-08-12T14:40:00-03:00",
    atualizadoPor: profiles.vendedor1.uid, atualizadoPorNome: "Vendedor 1",
    atualizadoEmTexto: "2026-08-12T14:40:00-03:00", ultimaAlteracaoTipo: "INDICACAO_CONVERTIDA", atualizadoEm: "ts6"
  }));

  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "indicacoes", "lead_conversao"), {
    vendedorDestinoId: profiles.vendedor2.uid
  }));
});

test("leads: notificacao direcionada nao vira publica para todos os vendedores", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "notificacoes", "lead_direcionada_v1"), tenantFields({
      usuarioId: profiles.vendedor1.uid,
      destinatarioId: profiles.vendedor1.uid,
      destinatarioAuthUid: profiles.vendedor1.uid,
      publico: "VENDEDOR",
      tipo: "NOVO_LEAD",
      status: "PENDENTE"
    }));
    await setDoc(doc(admin, "notificacoes", "lead_publica_vendedor"), tenantFields({
      publico: "VENDEDOR",
      tipo: "AVISO_VENDEDORES",
      status: "PENDENTE"
    }));
  });

  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "notificacoes", "lead_direcionada_v1")));
  await assertFails(getDoc(doc(appDb(profiles.vendedor2), "notificacoes", "lead_direcionada_v1")));
  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor2), "notificacoes", "lead_publica_vendedor")));
});

test("indicacoes: outro tenant bloqueado", async () => {
  await assertFails(getDoc(doc(appDb(profiles.masterB), "indicacoes", "indicacao_a_1")));
});


test("revisões pagas: cliente não pode criar, falsificar nem decidir protocolo reservado", async () => {
  await assertFails(setDoc(doc(appDb(profiles.masterA),"solicitacoes","rvp_v27_reservado"),
    solicitacao({criadoPorId:profiles.masterA.uid,tipo:"REVISAO_VENDA_COM_PAGAMENTO"})));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1),"solicitacoes","rvp_v27_falso"),
    solicitacao()));
  await assertFails(setDoc(doc(appDb(profiles.masterA),"solicitacoes","sol_revisao_falsa"),
    solicitacao({criadoPorId:profiles.masterA.uid,tipo:"REVISAO_VENDA_COM_PAGAMENTO"})));
  await testEnv.withSecurityRulesDisabled(async context => setDoc(
    doc(context.firestore(),"solicitacoes","rvp_v27_criado_backend"),
    solicitacao({tipo:"REVISAO_VENDA_COM_PAGAMENTO",tipoSolicitacao:"REVISAO_VENDA_COM_PAGAMENTO",
      criadoPorId:profiles.masterA.uid, revisaoSomenteAnalise:true})
  ));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterA),"solicitacoes","rvp_v27_criado_backend")));
  await assertFails(updateDoc(doc(appDb(profiles.masterA),"solicitacoes","rvp_v27_criado_backend"),
    {status:"APROVADA",statusSolicitacao:"APROVADA"}));
  await assertFails(updateDoc(doc(appDb(profiles.supervisor1),"solicitacoes","rvp_v27_criado_backend"),
    {status:"CANCELADA",statusSolicitacao:"CANCELADA"}));
});

test("solicitacoes: vendedor cria pendente, aprovar propria bloqueia, supervisor aprova equipe, fora bloqueia, valor/delete bloqueados", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "solicitacoes", "sol_nova"), solicitacao()));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "solicitacoes", "sol_a_1"), { status: "APROVADA" }));
  await assertSucceeds(updateDoc(doc(appDb(profiles.supervisor1), "solicitacoes", "sol_a_1"), { status: "APROVADA" }));
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "solicitacoes", "sol_a_2"), solicitacao()));
  await assertFails(updateDoc(doc(appDb(profiles.supervisor2), "solicitacoes", "sol_a_2"), { status: "APROVADA" }));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "solicitacoes", "sol_a_2"), { valorCentavos: 2 }));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "solicitacoes", "sol_a_2")));
});

test("financeiro administrativo: gerente autorizado consulta/cria e perfis autorizados atualizam caixa", async () => {
  await assertSucceeds(getDoc(doc(appDb(profiles.gerenteFinanceiroA), "lancamentos_financeiros", "lf_gasto_aberto")));
  await assertSucceeds(setDoc(doc(appDb(profiles.gerenteFinanceiroA), "lancamentos_financeiros", "lf_gasto_gerente"), ledger({
    tipoLancamento: "GASTO",
    natureza: "DEBITO",
    origem: "LANCAMENTO_ADMINISTRATIVO",
    origemId: "gasto_gerente",
    operacaoId: "gasto_gerente",
    criadoPorId: profiles.gerenteFinanceiroA.uid
  })));
  await assertSucceeds(updateDoc(doc(appDb(profiles.financeiroA), "caixas", "caixa_a_1"), {
    saldoAtualCentavos: 9500,
    saldoAtual: 95,
    valorAtual: 95,
    caixaAtual: 95,
    totalGastosCentavos: 500,
    atualizadoEm: "ts2"
  }));
});

test("financeiro administrativo: cancelamento auditado somente em caixa aberto", async () => {
  const cancelamento = {
    statusLancamento: "CANCELADO",
    canceladoPorId: profiles.masterA.uid,
    canceladoPorNome: "Master A",
    motivoCancelamento: "Correção",
    canceladoEm: "ts2",
    atualizadoEm: "ts2"
  };
  await assertSucceeds(updateDoc(doc(appDb(profiles.masterA), "lancamentos_financeiros", "lf_gasto_aberto"), cancelamento));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "lancamentos_financeiros", "lf_gasto_fechado"), cancelamento));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "lancamentos_financeiros", "lf_pagamento_1"), cancelamento));
});

test("solicitacoes financeiras: financeiro aprova ou recusa com resposta e vendedor nao decide", async () => {
  await assertSucceeds(updateDoc(doc(appDb(profiles.financeiroA), "solicitacoes", "sol_a_1"), {
    status: "APROVADA",
    statusSolicitacao: "APROVADA",
    lancamentoFinanceiroId: "lf_ingresso_sol_a_1",
    aprovadoPor: profiles.financeiroA.uid,
    aprovadoPorNome: "Financeiro",
    analisadoPor: profiles.financeiroA.uid,
    analisadoPorNome: "Financeiro",
    respostaFinanceiro: "Aprovada",
    analisadoEm: "ts2",
    atualizadoEm: "ts2"
  }));
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "solicitacoes", "sol_recusa"), solicitacao()));
  await assertSucceeds(updateDoc(doc(appDb(profiles.financeiroA), "solicitacoes", "sol_recusa"), {
    status: "RECUSADA",
    statusSolicitacao: "RECUSADA",
    respostaFinanceiro: "Comprovante ausente",
    motivoRecusa: "Comprovante ausente",
    analisadoPor: profiles.financeiroA.uid,
    analisadoPorNome: "Financeiro",
    recusadoPor: profiles.financeiroA.uid,
    recusadoPorNome: "Financeiro",
    analisadoEm: "ts2",
    recusadoEm: "ts2",
    atualizadoEm: "ts2"
  }));
  await testEnv.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), "solicitacoes", "sol_vendedor_decide"), solicitacao()));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "solicitacoes", "sol_vendedor_decide"), { status: "APROVADA", statusSolicitacao: "APROVADA" }));
});

test("chat: participante le conversa e mensagem, outro tenant e nao participante bloqueados", async () => {
  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "conversas", "conversa_a_1")));
  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "conversas", "conversa_a_1", "mensagens", "msg_a_1")));
  await assertFails(getDoc(doc(appDb(profiles.masterB), "conversas", "conversa_a_1")));
  await assertFails(getDoc(doc(appDb(profiles.vendedor2), "conversas", "conversa_a_1")));
});

test("caixa: vendedor consulta caixa legado pelo abertoPorUid dentro do tenant", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "caixas", "caixa_aberto_por_uid"), caixa({
      vendedorId: "documento_legado_vendedor",
      vendedorAuthUid: "",
      usuarioId: "documento_legado_vendedor",
      abertoPorUid: profiles.vendedor1.uid
    }));
  });

  const consulta = query(
    collection(appDb(profiles.vendedor1), "caixas"),
    where("clientePlataformaId", "==", profiles.vendedor1.tenant),
    where("abertoPorUid", "==", profiles.vendedor1.uid),
    where("status", "==", "ABERTO"),
    limit(25)
  );
  const resultado = await assertSucceeds(getDocs(consulta));
  assert.equal(resultado.size, 1);

  await assertFails(getDocs(query(
    collection(appDb(profiles.vendedor2), "caixas"),
    where("clientePlataformaId", "==", profiles.vendedor2.tenant),
    where("abertoPorUid", "==", profiles.vendedor1.uid),
    where("status", "==", "ABERTO"),
    limit(25)
  )));
});

test("chat: consulta de conversas exige tenant e participante autenticado", async () => {
  const permitida = query(
    collection(appDb(profiles.vendedor1), "conversas"),
    where("clientePlataformaId", "==", profiles.vendedor1.tenant),
    where("participantesIds", "array-contains", profiles.vendedor1.uid),
    limit(80)
  );
  const resultado = await assertSucceeds(getDocs(permitida));
  assert.equal(resultado.size, 1);

  await assertFails(getDocs(query(
    collection(appDb(profiles.vendedor1), "conversas"),
    where("clientePlataformaId", "==", profiles.masterB.tenant),
    where("participantesIds", "array-contains", profiles.vendedor1.uid),
    limit(80)
  )));
});

test("notificacoes: destinatario e publico consultam somente o proprio escopo", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "notificacoes", "notif_usuario_supervisor"), tenantFields({ usuarioId: profiles.supervisor1.uid, status: "PENDENTE" }));
    await setDoc(doc(admin, "notificacoes", "notif_destinatario_supervisor"), tenantFields({ destinatarioId: profiles.supervisor1.uid, status: "PENDENTE" }));
    await setDoc(doc(admin, "notificacoes", "notif_vendedor_supervisor"), tenantFields({ vendedorId: profiles.supervisor1.uid, status: "PENDENTE" }));
    await setDoc(doc(admin, "notificacoes", "notif_publico_supervisor"), tenantFields({ publico: "SUPERVISOR", status: "PENDENTE" }));
  });

  for (const [campo, valor] of [
    ["usuarioId", profiles.supervisor1.uid],
    ["destinatarioId", profiles.supervisor1.uid],
    ["vendedorId", profiles.supervisor1.uid],
    ["publico", "SUPERVISOR"]
  ]) {
    await assertSucceeds(getDocs(query(
      collection(appDb(profiles.supervisor1), "notificacoes"),
      where("clientePlataformaId", "==", profiles.supervisor1.tenant),
      where(campo, "==", valor),
      limit(100)
    )));
  }

  await assertFails(getDocs(query(
    collection(appDb(profiles.vendedor2), "notificacoes"),
    where("clientePlataformaId", "==", profiles.vendedor2.tenant),
    where("usuarioId", "==", profiles.supervisor1.uid),
    limit(100)
  )));
});

test("notificações financeiras e genéricas: consulta real por tenant + Auth UID + criadoEm DESC",async()=>{
  const own=profiles.vendedor1,other=profiles.vendedor2;
  await testEnv.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore(),payload={clientePlataformaId:own.tenant,lida:false,ativo:true};
    await setDoc(doc(admin,"notificacoes","qa_fin_old"),{...payload,destinatarioAuthUid:own.uid,tipo:"CONTA_FINANCEIRA_LEMBRETE",criadoEm:new Date("2026-12-28T15:00:00Z")});
    await setDoc(doc(admin,"notificacoes","qa_fin_new"),{...payload,destinatarioAuthUid:own.uid,tipo:"COMPROMISSO_LEMBRETE",criadoEm:new Date("2026-12-28T16:00:00Z")});
    await setDoc(doc(admin,"notificacoes","qa_fin_other"),{...payload,destinatarioAuthUid:other.uid,criadoEm:new Date("2026-12-28T16:30:00Z")});
    await setDoc(doc(admin,"notificacoes","qa_fin_foreign"),{...payload,clientePlataformaId:"outro-tenant",destinatarioAuthUid:own.uid,criadoEm:new Date("2026-12-28T17:00:00Z")});
  });
  const q=(who,tenant,uid)=>query(collection(appDb(who),"notificacoes"),where("clientePlataformaId","==",tenant),where("destinatarioAuthUid","==",uid),orderBy("criadoEm","desc"),limit(100));
  const result=await assertSucceeds(getDocs(q(own,own.tenant,own.uid)));
  assert.deepEqual(result.docs.filter(d=>d.id.startsWith("qa_fin_")).map(d=>d.id),["qa_fin_new","qa_fin_old"]);
  await assertFails(getDocs(q(own,own.tenant,other.uid)));
  await assertFails(getDocs(q(own,"outro-tenant",own.uid)));
});

test("chat: cria direta/equipe no tenant, envia mensagem e bloqueia auditor/delete", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "conversas", "direta_v1_sup1"), conversa({
    participantesIds: [profiles.vendedor1.uid, profiles.supervisor1.uid]
  })));
  await assertSucceeds(setDoc(doc(appDb(profiles.supervisor1), "conversas", "equipe_1"), conversa({
    tipo: "EQUIPE",
    equipeId: "equipe_1",
    participantesIds: [profiles.supervisor1.uid, profiles.vendedor1.uid]
  })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "conversas", "direta_vendedores"), conversa({
    participantesIds: [profiles.vendedor1.uid, profiles.vendedor2.uid]
  })));
  await assertSucceeds(setDoc(doc(appDb(profiles.supervisor1), "conversas", "direta_sup_v2"), conversa({
    participantesIds: [profiles.supervisor1.uid, profiles.vendedor2.uid]
  })));  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "conversas", "direta_master_financeiro"), conversa({
    participantesIds: [profiles.masterA.uid, profiles.financeiroA.uid]
  })));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "conversas", "direta_vendedor_financeiro"), conversa({
    participantesIds: [profiles.vendedor1.uid, profiles.financeiroA.uid]
  })));
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "usuarios", "financeiro_legado"), userDoc({
      uid: "financeiro_sem_canonico_uid",
      tenant: "tenant_a",
      role: "financeiro"
    }));
  });
  await assertFails(setDoc(doc(appDb(profiles.masterA), "conversas", "direta_legado_sem_canonico"), conversa({
    participantesIds: [profiles.masterA.uid, "financeiro_sem_canonico_uid"]
  })));
  await assertFails(setDoc(doc(appDb(profiles.masterA), "conversas", "direta_outro_tenant"), conversa({
    participantesIds: [profiles.masterA.uid, profiles.masterB.uid]
  })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "conversas", "equipe_vendedor"), conversa({
    tipo: "EQUIPE",
    equipeId: "equipe_1",
    participantesIds: [profiles.supervisor1.uid, profiles.vendedor1.uid]
  })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "conversas", "equipe_1", "mensagens", "msg_equipe_v1"), mensagem({
    conversaId: "equipe_1"
  })));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "conversas", "conversa_a_1", "mensagens", "msg_v1_2"), mensagem()));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "notificacoes", "chat_msg_v1_sup1"), tenantFields({
    tipo: "MENSAGEM_CHAT",
    origemTipo: "CHAT_INTERNO",
    conversaId: "conversa_a_1",
    usuarioId: profiles.supervisor1.uid,
    destinatarioId: profiles.supervisor1.uid,
    remetenteId: profiles.vendedor1.uid,
    criadoPorId: profiles.vendedor1.uid,
    lida: false,
    status: "PENDENTE"
  })));
  await assertSucceeds(getDoc(doc(appDb(profiles.supervisor1), "notificacoes", "chat_msg_v1_sup1")));
  await assertFails(getDoc(doc(appDb(profiles.vendedor2), "notificacoes", "chat_msg_v1_sup1")));
  await assertFails(setDoc(doc(appDb(profiles.auditorA), "conversas", "chat_auditor"), conversa({
    participantesIds: [profiles.auditorA.uid, profiles.masterA.uid]
  })));
  await assertFails(setDoc(doc(appDb(profiles.auditorA), "conversas", "conversa_a_1", "mensagens", "msg_auditor"), mensagem({ remetenteId: profiles.auditorA.uid })));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "conversas", "conversa_a_1")));
});

test("chat: presenca propria e fotos respeitam tenant e modo leitura", async () => {
  const presenca = tenantFields({
    usuarioId: profiles.vendedor1.uid,
    nome: "Vendedor",
    cargo: "vendedor",
    status: "ONLINE",
    diaTrabalho: true,
    caixaFechado: false,
    ultimaAtividadeEm: "ts",
    atualizadoEm: "ts"
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "presencas_chat", profiles.vendedor1.uid), presenca));
  await assertSucceeds(getDoc(doc(appDb(profiles.masterA), "presencas_chat", profiles.vendedor1.uid)));
  await assertSucceeds(getDocs(query(
    collection(appDb(profiles.supervisor1), "presencas_chat"),
    where("clientePlataformaId", "==", profiles.supervisor1.tenant),
    limit(180)
  )));
  await assertFails(setDoc(doc(appDb(profiles.supervisor1), "presencas_chat", profiles.vendedor1.uid), {
    ...presenca,
    usuarioId: profiles.supervisor1.uid
  }));
  await assertFails(getDoc(doc(appDb(profiles.masterB), "presencas_chat", profiles.vendedor1.uid)));
  await assertFails(deleteDoc(doc(appDb(profiles.vendedor1), "presencas_chat", profiles.vendedor1.uid)));

  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "conversas", "conversa_a_1", "mensagens", "foto_v1"), mensagem({
    tipo: "IMAGEM",
    texto: "",
    imagemUrl: "https://firebasestorage.googleapis.com/foto.png",
    imagemPath: `tenants/${profiles.vendedor1.tenant}/chat/conversa_a_1/foto_v1/foto.png`,
    imagemNome: "foto.png",
    imagemMime: "image/png",
    imagemTamanho: 1024
  })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "conversas", "conversa_a_1", "mensagens", "foto_outro_tenant"), mensagem({
    tipo: "IMAGEM",
    texto: "",
    imagemUrl: "https://firebasestorage.googleapis.com/foto.png",
    imagemPath: "tenants/tenant_b/chat/conversa_a_1/foto.png",
    imagemNome: "foto.png",
    imagemMime: "image/png",
    imagemTamanho: 1024
  })));

});
test("logs: create permitido, update/delete bloqueados", async () => {
  await assertSucceeds(setDoc(doc(appDb(profiles.financeiroA), "logs", "log_1"), tenantFields({ tipoAcao: "TESTE", usuarioId: profiles.financeiroA.uid, criadoEm: "ts" })));
  await assertSucceeds(getDocs(query(collection(appDb(profiles.gerenteA), "logs"), where("clientePlataformaId", "==", "tenant_a"), limit(10))));
  await assertFails(getDocs(query(collection(appDb(profiles.gerenteA), "logs"), where("clientePlataformaId", "==", "tenant_b"), limit(10))));
  await assertFails(updateDoc(doc(appDb(profiles.financeiroA), "logs", "log_1"), { tipoAcao: "EDITADO" }));
  await assertFails(deleteDoc(doc(appDb(profiles.financeiroA), "logs", "log_1")));
});

test("clientes: interacao respeita vendedor/equipe/tenant e permanece imutavel", async () => {
  const evento = tenantFields({
    clienteId: "cliente_a_1",
    tipo: "TENTATIVA_CONTATO",
    statusNovo: "TENTATIVA_CONTATO",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    usuarioId: profiles.vendedor1.uid,
    usuarioAuthUid: profiles.vendedor1.uid,
    criadoEm: "ts"
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "interacoes_clientes", "int_1"), evento));
  await assertFails(setDoc(doc(appDb(profiles.vendedor2), "interacoes_clientes", "int_2"), { ...evento, usuarioId: profiles.vendedor2.uid, usuarioAuthUid: profiles.vendedor2.uid }));
  await assertSucceeds(getDoc(doc(appDb(profiles.supervisor1), "interacoes_clientes", "int_1")));
  await assertFails(getDoc(doc(appDb(profiles.supervisor2), "interacoes_clientes", "int_1")));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "interacoes_clientes", "int_1"), { statusNovo: "CONVERTIDO" }));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "interacoes_clientes", "int_1")));
});

test("clientes: direcionamento e ciclo exigem gestor no escopo e sao imutaveis", async () => {
  const direcionamento = tenantFields({
    clienteId: "cliente_a_1",
    tipo: "DIRECIONAMENTO_INICIAL",
    vendedorId: profiles.vendedor1.uid,
    vendedorDestinoId: profiles.vendedor1.uid,
    equipeDestinoId: "equipe_1",
    usuarioId: profiles.masterA.uid,
    usuarioAuthUid: profiles.masterA.uid,
    criadoEm: "ts"
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "direcionamentos_clientes", "dir_1"), direcionamento));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "direcionamentos_clientes", "dir_2"), { ...direcionamento, usuarioId: profiles.vendedor1.uid, usuarioAuthUid: profiles.vendedor1.uid }));
  await assertFails(setDoc(doc(appDb(profiles.supervisor2), "direcionamentos_clientes", "dir_3"), { ...direcionamento, usuarioId: profiles.supervisor2.uid, usuarioAuthUid: profiles.supervisor2.uid }));

  const ciclo = tenantFields({
    clienteId: "cliente_a_1",
    ciclo: 2,
    motivo: "Nova tentativa autorizada",
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    usuarioId: profiles.supervisor1.uid,
    usuarioAuthUid: profiles.supervisor1.uid,
    criadoEm: "ts"
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.supervisor1), "ciclos_atendimento_clientes", "cliente_a_1_2"), ciclo));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "ciclos_atendimento_clientes", "cliente_a_1_2")));
});

test("clientes: vendedor cria somente cliente proprio e nao altera cliente de outro vendedor", async () => {
  const proprio = clienteOperacional({
    vendedorId: profiles.vendedor1.uid,
    vendedorAuthUid: profiles.vendedor1.uid,
    documentoNormalizado: "12345678901",
    telefoneNormalizado: "11999990001",
    telefonesNormalizados: ["11999990001"]
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "clientes_operacionais", "cliente_novo_v1"), proprio));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "clientes", "cliente_legado_v1"), proprio));
  const criadoPeloService = clienteOperacional({
    vendedorId: "doc_legado_vendedor",
    vendedorAuthUid: profiles.vendedor1.uid,
    vendedorUid: profiles.vendedor1.uid,
    criadoPor: profiles.vendedor1.uid,
    criadoPorId: profiles.vendedor1.uid,
    documentoNormalizado: "22345678901",
    telefoneNormalizado: "11999990002",
    telefonesNormalizados: ["11999990002"]
  });
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "clientes_operacionais", "cliente_service_v1"), criadoPeloService));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "clientes", "cliente_service_legado_v1"), criadoPeloService));
  await assertSucceeds(setDoc(doc(appDb(profiles.vendedor1), "logs", "log_cliente_service_v1"), tenantFields({
    tipoAcao: "CLIENTE_CRIADO",
    usuarioAuthUid: profiles.vendedor1.uid,
    usuarioId: profiles.vendedor1.uid,
    clienteId: "cliente_service_v1",
    criadoEm: "ts"
  })));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1), "clientes_operacionais", "cliente_outro_v2"), {
    ...proprio,
    vendedorId: profiles.vendedor2.uid,
    vendedorAuthUid: profiles.vendedor2.uid
  }));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor2), "clientes_operacionais", "cliente_a_1"), { statusAtendimento: "EM_ATENDIMENTO" }));
  await assertSucceeds(getDoc(doc(appDb(profiles.auditorA), "clientes_operacionais", "cliente_a_1")));
  await assertFails(updateDoc(doc(appDb(profiles.auditorA), "clientes_operacionais", "cliente_a_1"), { statusAtendimento: "EM_ATENDIMENTO" }));
});

test("configuracoes: Master Local grava e perfis do tenant somente leem", async () => {
  const config = tenantFields({
    versao: 2,
    empresa: { nomeExibicao: "", fusoHorario: "America/Sao_Paulo", moeda: "BRL", idioma: "pt-BR", dadosSensiveisSomenteSuporte:true },
    operacao: { diasTrabalho: [1,2,3,4,5,6], horarioInicio: "08:00", horarioFim: "20:00", sessaoMinutos: 30 },
    financeiro: { ingressoExigeAprovacao: true, observacaoObrigatoria: false, comprovanteObrigatorio: false, permitirEdicaoCaixaAberto: true, permitirCancelamentoCaixaAberto: true },
    relatorios: { periodoPadrao: "MES_ATUAL", formatoPadrao: "CSV", incluirCancelados: false, tipos: { financeiro: true } },
    regrasOperacionais: {
      vendaExigeCaixaAberto: true,
      vendaExigeCadastroCompleto: true
    },
    clientes: {
      status: [{ chave: "ATIVO", nome: "Ativo", cor: "#16a34a" }],
      score: { ativo: true, minimo: 0, maximo: 100 },
      atraso: { amareloDias: 5, laranjaDias: 10, vermelhoDias: 15, inadimplenteDias: 5 }
    },
    leads: {
      status: [{ chave: "RECEBIDA", nome: "Recebida", cor: "#2563eb" }]
    },
    atualizadoPorUid: profiles.masterA.uid,
    atualizadoPorNome: "Master A",
    atualizadoEm: "ts",
    atualizadoEmTexto: "2026-07-30T12:00:00.000Z"
  });

  await assertFails(setDoc(doc(appDb(profiles.masterA), "configuracoes_empresas", "tenant_a"), {...config,empresa:{...config.empresa,nomeExibicao:"Forjada"}}));
  await assertSucceeds(setDoc(doc(appDb(profiles.masterA), "configuracoes_empresas", "tenant_a"), config));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "configuracoes_empresas", "tenant_a"), {"empresa.nomeExibicao":"Alterada"}));
  await assertFails(updateDoc(doc(appDb(profiles.masterA), "configuracoes_empresas", "tenant_a"), {"empresa.fusoHorario":"America/Manaus"}));

  await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "configuracoes_empresas", "tenant_a")));
  await assertSucceeds(getDoc(doc(appDb(profiles.supervisor1), "configuracoes_empresas", "tenant_a")));
  await assertSucceeds(getDoc(doc(appDb(profiles.financeiroA), "configuracoes_empresas", "tenant_a")));
  await assertSucceeds(getDoc(doc(appDb(profiles.administrativoA), "configuracoes_empresas", "tenant_a")));
  await assertFails(getDoc(doc(appDb(profiles.masterB), "configuracoes_empresas", "tenant_a")));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "configuracoes_empresas", "tenant_a"), {
    "regrasOperacionais.vendaExigeCaixaAberto": false
  }));
  await assertSucceeds(updateDoc(doc(appDb(profiles.masterA), "configuracoes_empresas", "tenant_a"), {
    "regrasOperacionais.vendaExigeCaixaAberto": false,
    atualizadoPorUid: profiles.masterA.uid,
    atualizadoPorNome: "Master A",
    atualizadoEm: "ts2",
    atualizadoEmTexto: "2026-07-30T13:00:00.000Z"
  }));
  await assertFails(deleteDoc(doc(appDb(profiles.masterA), "configuracoes_empresas", "tenant_a")));
});
test("configuracoes: leitura de documento ainda inexistente retorna vazio no proprio tenant", async () => {
  const snap = await assertSucceeds(getDoc(doc(appDb(profiles.vendedor1), "configuracoes_empresas", "tenant_a")));
  assert.equal(snap.exists(), false);
  await assertFails(getDoc(doc(appDb(profiles.vendedor1), "configuracoes_empresas", "tenant_b")));
});

test("clientes: consultas por aliases legados do proprio vendedor permanecem autorizadas", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const admin = context.firestore();
    await setDoc(doc(admin, "clientes_operacionais", "cliente_alias_user"), tenantFields({
      userId: profiles.vendedor1.uid,
      saldoDevedorCentavos: 0,
      criadoEm: "ts"
    }));
    await setDoc(doc(admin, "clientes_operacionais", "cliente_alias_responsavel"), tenantFields({
      responsavelId: profiles.vendedor1.uid,
      saldoDevedorCentavos: 0,
      criadoEm: "ts"
    }));
  });

  await assertSucceeds(getDocs(query(
    collection(appDb(profiles.vendedor1), "clientes_operacionais"),
    where("clientePlataformaId", "==", "tenant_a"),
    where("userId", "==", profiles.vendedor1.uid),
    limit(10)
  )));
  await assertSucceeds(getDocs(query(
    collection(appDb(profiles.vendedor1), "clientes_operacionais"),
    where("clientePlataformaId", "==", "tenant_a"),
    where("responsavelId", "==", profiles.vendedor1.uid),
    limit(10)
  )));
  await assertFails(getDocs(query(
    collection(appDb(profiles.vendedor2), "clientes_operacionais"),
    where("clientePlataformaId", "==", "tenant_a"),
    where("userId", "==", profiles.vendedor1.uid),
    limit(10)
  )));
});

// v25.2 regressão: operador de Leads com permissão explícita pode criar o cliente-base LEAD
// sem abrir criação genérica de clientes financeiros/vendas.
test('rules: criação de lead respeita matriz indicacoes.criar e mantém invariantes financeiros', () => {
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  assert.match(rules, /function canCreateLeadByPermission\(\)/);
  assert.match(rules, /hasPermission\("indicacoes\.criar"\)/);
  assert.match(rules, /function canCreateClienteLead\(data\)/);
  assert.match(rules, /data\.get\("statusCliente", ""\) == "LEAD"/);
  assert.match(rules, /data\.get\("possuiVendaAtiva", false\) == false/);
  assert.match(rules, /data\.get\("saldoDevedorCentavos", 0\) == 0/);
  assert.match(rules, /allow create: if revisaoPermiteEscrita\(\) && \(approvalSafeNewClient\(request\.resource\.data\) && !possuiCamposPrivadosRecuperacao\(request\.resource\.data\) && \(canCreateClienteLead\(request\.resource\.data\)/);
});

test('rules: criação de indicação aceita operador autorizado e continua bloqueando vendedor', () => {
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  const trecho = rules.match(/function canCreateIndicacao\(data\) \{[\s\S]*?\n    \}/)?.[0] || '';
  assert.match(trecho, /!isVendedor\(\)/);
  assert.match(trecho, /canCreateLeadByPermission\(\)/);
});

test("documentos privados: somente carteira autorizada pode enviar e listar", async () => {
  const root = "tenants/tenant_a/clientes-documentos/cliente_a_1";
  const sellerStorage = testEnv.authenticatedContext(profiles.vendedor1.uid).storage();
  const otherSellerStorage = testEnv.authenticatedContext(profiles.vendedor2.uid).storage();
  const otherTenantStorage = testEnv.authenticatedContext(profiles.masterB.uid).storage();
  const ownerStorage = testEnv.authenticatedContext(profiles.masterA.uid).storage();
  await assertSucceeds(uploadBytes(ref(sellerStorage, root + "/comprovante.pdf"),
    new Uint8Array([37,80,68,70]), { contentType: "application/pdf" }));
  await assertSucceeds(listAll(ref(sellerStorage, root)));
  await assertSucceeds(listAll(ref(ownerStorage, root)));
  await assertFails(listAll(ref(otherSellerStorage, root)));
  await assertFails(listAll(ref(otherTenantStorage, root)));
  await assertFails(uploadBytes(ref(otherSellerStorage, root + "/indevido.pdf"),
    new Uint8Array([37,80,68,70]), { contentType: "application/pdf" }));
  await assertFails(uploadBytes(ref(sellerStorage, root + "/malicioso.exe"),
    new Uint8Array([1,2,3]), { contentType: "application/octet-stream" }));
});


test("Storage: arquivos privados rejeitam sessão anterior, revogação e bloqueios administrativos", async () => {
  const perfil = profiles.vendedor1;
  const root = "tenants/tenant_a/clientes-documentos/cliente_a_1";
  const id = "sessao-arquivos";
  const sessao = { id, clientePlataformaId: perfil.tenant, encerrada: false, expiresAtMs: Date.now() + 300000 };
  const gravarPerfil = async extra => testEnv.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "usuarios", perfil.uid), { ...userDoc(perfil), ...extra });
  });
  await gravarPerfil({ segurancaSessao: sessao });
  const novo = testEnv.authenticatedContext(perfil.uid, { integroSessionId: id }).storage();
  const antigo = testEnv.authenticatedContext(perfil.uid, { integroSessionId: "sessao-anterior" }).storage();
  const semToken = testEnv.authenticatedContext(perfil.uid).storage();
  await assertSucceeds(uploadBytes(ref(novo, root + "/sessao.pdf"), new Uint8Array([37, 80, 68, 70]), { contentType: "application/pdf" }));
  await assertSucceeds(listAll(ref(novo, root)));
  await assertFails(listAll(ref(antigo, root)));
  await assertFails(listAll(ref(semToken, root)));
  for (const extra of [
    { segurancaSessao: { ...sessao, encerrada: true } },
    { segurancaSessao: { ...sessao, expiresAtMs: 1 } },
    { segurancaSessao: sessao, empresaBloqueada: true },
    { segurancaSessao: sessao, acessoEmpresaLiberado: false },
    { segurancaSessao: sessao, ativo: false },
    { segurancaSessao: sessao, excluido: true },
    { segurancaSessao: sessao, trocaSenhaObrigatoria: true }
  ]) { await gravarPerfil(extra); await assertFails(listAll(ref(novo, root))); }
  const global = profiles.masterGlobal;
  await testEnv.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "usuarios", global.uid), { ...userDoc(global), acessoLiberado: false });
  });
  await assertFails(uploadBytes(ref(testEnv.authenticatedContext(global.uid).storage(), "tenants/tenant_a/chat/bloqueado.png"),
    new Uint8Array([1,2,3]), { contentType: "image/png" }));
  // Funcionário interno legado com tenant e cargo financeiro não ganha acesso ao Storage operacional.
  const interno = profiles.usuarioIntegro;
  await testEnv.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "usuarios", interno.uid), { ...userDoc(interno), cargoChave: "financeiro" });
  });
  await assertFails(uploadBytes(ref(testEnv.authenticatedContext(interno.uid).storage(), "tenants/tenant_a/chat/indevido.png"),
    new Uint8Array([1,2,3]), { contentType: "image/png" }));
});

test("usuarios: perfil legado autenticado por authUid pode editar apenas campos seguros proprios", async () => {
  const legacyId = "vendedor_1_legado_perfil";
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "usuarios", legacyId), {
      ...userDoc(profiles.vendedor1),
      telefone: "",
      fotoUrl: ""
    });
  });

  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "usuarios", legacyId), {
    telefone: "11999998888"
  }));
  await assertSucceeds(updateDoc(doc(appDb(profiles.vendedor1), "usuarios", legacyId), {
    fotoUrl: "https://exemplo.invalid/avatar.webp"
  }));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor1), "usuarios", legacyId), {
    status: "BLOQUEADO"
  }));
  await assertFails(updateDoc(doc(appDb(profiles.vendedor2), "usuarios", legacyId), {
    telefone: "11000000000"
  }));
});


test("M02: vínculos multiempresa exclusivos do backend são inacessíveis pelo SDK", async()=>{
  const colecao="vinculos_multiempresa_master_local";
  const alvo=profiles.masterA.uid;
  await testEnv.withSecurityRulesDisabled(async context=>{
    await setDoc(doc(context.firestore(),colecao,alvo),{
      masterLocalAuthUid:alvo,
      empresaPrincipalId:"tenant_a",
      empresasIds:["tenant_a","tenant_b"],
      modo:"CONSULTA_SOMENTE_LEITURA"
    });
  });
  for(const profile of [profiles.masterGlobal,profiles.masterA,
      profiles.masterB,profiles.usuarioIntegro,profiles.gerenteA]){
    const db=appDb(profile),documento=doc(db,colecao,alvo);
    await assertFails(getDoc(documento));
    await assertFails(setDoc(documento,{
      masterLocalAuthUid:alvo,empresaPrincipalId:"tenant_a",
      empresasIds:["tenant_a","tenant_b"],modo:"CONSULTA_SOMENTE_LEITURA"
    }));
    await assertFails(updateDoc(documento,{empresasIds:["tenant_c"]}));
    await assertFails(deleteDoc(documento));
    await assertFails(getDocs(collection(db,colecao)));
  }
});

test("isolamento: não permite apropriação de registros de outra empresa por update", async () => {
  const colecoes = ["cargos", "equipes", "permissoes_cargo", "categoriasMovimentacao", "notificacoes"];
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const colecao of colecoes) {
      await setDoc(doc(db, colecao, "registro_b"), { clientePlataformaId: "tenant_b", nome: "B" });
    }
  });
  const dbA = appDb(profiles.masterA);
  const dbB = appDb(profiles.masterB);
  for (const colecao of colecoes) {
    const refA = doc(dbA, colecao, "registro_b");
    const refB = doc(dbB, colecao, "registro_b");
    await assertFails(updateDoc(refA, { clientePlataformaId: "tenant_a", nome: "A" }));
    await assertFails(getDoc(refA));
    const original = await assertSucceeds(getDoc(refB));
    assert.equal(original.data().clientePlataformaId, "tenant_b");
    assert.equal(original.data().nome, "B");
  }
});
test("isolamento: master local não pode promover usuário a perfil de plataforma nem trocar authUid", async () => {
  const db = appDb(profiles.masterA);
  const alvo = doc(db, "usuarios", profiles.vendedor1.uid);
  await assertFails(updateDoc(alvo, { tipoUsuario: "master_global" }));
  await assertFails(updateDoc(alvo, { tipoUsuario: "usuario_integro" }));
  await assertFails(updateDoc(alvo, { tipoUsuario: "MASTER_GLOBAL" }));
  for (const target of [alvo, doc(db, "usuarios", profiles.masterA.uid)]) {
    for (const field of ["tipoUsuario", "tipoUsuarioOficial", "cargoChave", "cargoNome", "cargo", "perfil", "role", "tipo"]) {
      for (const role of ["master_global", "usuario_integro", "MASTER_GLOBAL", "USUARIO_INTEGRO", " Master_Global ", "Usuario_InTeGro"]) {
        await assertFails(updateDoc(target, { [field]: role }));
      }
    }
  }
  await assertFails(updateDoc(alvo, { perfil: ["master_global"] }));
  await assertFails(updateDoc(doc(db, "usuarios", profiles.masterA.uid), { cargo: ["usuario_integro"] }));
  await assertFails(updateDoc(alvo, { authUid: profiles.masterB.uid }));
  await assertSucceeds(updateDoc(alvo, { nome: "Vendedor atualizado" }));
});
test("isolamento: mesmo CPF pode existir em dois tenants sem leitura cruzada", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "clientes_operacionais", "cpf_a"), clienteOperacional({ documentoNormalizado: "12345678909" }));
    await setDoc(doc(db, "clientes_operacionais", "cpf_b"), clienteOperacional({ clientePlataformaId: "tenant_b", documentoNormalizado: "12345678909" }));
  });
  for (const [perfil,proprio,outro] of [[profiles.masterA,"cpf_a","cpf_b"],[profiles.masterB,"cpf_b","cpf_a"]]) {
    const db = appDb(perfil);
    await assertSucceeds(getDoc(doc(db, "clientes_operacionais", proprio)));
    await assertFails(getDoc(doc(db, "clientes_operacionais", outro)));
    const resultado = await assertSucceeds(getDocs(query(collection(db,"clientes_operacionais"),where("clientePlataformaId","==",perfil.tenant),where("documentoNormalizado","==","12345678909"))));
    assert.deepEqual(resultado.docs.map(d=>d.id), [proprio]);
  }
});

test("isolamento: venda, parcela e pagamento não aceitam referências de outra empresa", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "clientes_operacionais", "cliente_b_1"), clienteOperacional({ clientePlataformaId: "tenant_b" }));
    await setDoc(doc(db, "vendas", "venda_b_1"), venda({ clientePlataformaId: "tenant_b", clienteId: "cliente_b_1", clienteOperacionalId: "cliente_b_1" }));
    await setDoc(doc(db, "parcelas", "parcela_outra"), parcela({ vendaId: "venda_outra" }));
  });
  const db = appDb(profiles.masterA);
  await assertFails(setDoc(doc(db, "vendas", "venda_cruzada"), venda({ clienteId: "cliente_b_1", clienteOperacionalId: "cliente_b_1" })));
  await assertFails(updateDoc(doc(db, "vendas", "venda_a_1"), { clienteId: "cliente_b_1" }));
  await assertFails(setDoc(doc(db, "parcelas", "parcela_cruzada"), parcela({ vendaId: "venda_b_1" })));
  await assertFails(setDoc(doc(db, "pagamentos", "pg_cruzado"), pagamento({ clienteId: "cliente_b_1", clienteOperacionalId: "cliente_b_1" })));
  await assertFails(setDoc(doc(db, "pagamentos", "pg_parcela_errada"), pagamento({ parcelaId: "parcela_outra" })));
  await assertSucceeds(setDoc(doc(db, "pagamentos", "pg_correto"), pagamento()));
});


test("perfis com acesso suspenso, desativado ou excluído não leem dados do próprio caixa", async () => {
  const seller = profiles.vendedor1;
  const db = appDb(seller);
  const caixaRef = doc(db, "caixas", "caixa_a_1");
  await assertSucceeds(getDoc(caixaRef));
  for (const restriction of [{ empresaBloqueada: true }, { acessoEmpresaLiberado: false }, { ativo: false }, { excluido: true }]) {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), "usuarios", seller.uid), { ...userDoc(seller), ...restriction });
    });
    await assertFails(getDoc(caixaRef));
  }
});


test("sessão vinculada preserva entrada no painel e bloqueia leitura depois de revogar ou expirar", async () => {
  const perfil = profiles.vendedor1;
  const id = "sessao-homologacao";
  const session = { id, clientePlataformaId: perfil.tenant, encerrada: false, expiresAtMs: Date.now() + 300000 };
  const setSession = async value => testEnv.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), "usuarios", perfil.uid), { ...userDoc(perfil), segurancaSessao: value });
  });
  const vinculado = testEnv.authenticatedContext(perfil.uid, { integroSessionId: id }).firestore();
  const entry = db => doc(db, "caixas", "caixa_a_1");
  await setSession(session);
  await assertSucceeds(getDoc(entry(vinculado)));
  await assertSucceeds(getDoc(doc(appDb(perfil), "usuarios", perfil.uid)));
  await assertFails(getDoc(entry(appDb(perfil))));
  await setSession({ ...session, encerrada: true });
  await assertFails(getDoc(entry(vinculado)));
  await setSession({ ...session, expiresAtMs: 1 });
  await assertFails(getDoc(entry(vinculado)));
});

test("recuperação: fila só pelo servidor, sem reativar venda ou lançar pagamento direto", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db=context.firestore();
    await updateDoc(doc(db,"vendas","venda_a_1"),{recuperacaoCreditoId:"rc_a",ativo:false,status:"EM_RECUPERACAO"});
    await setDoc(doc(db,"recuperacao_credito","rc_a"),{clientePlataformaId:"tenant_a",saldoDevedorCentavos:12000});
  });
  await assertFails(getDoc(doc(appDb(profiles.masterA),"recuperacao_credito","rc_a")));
  await assertFails(getDoc(doc(appDb(profiles.masterB),"recuperacao_credito","rc_a")));
  await assertFails(setDoc(doc(appDb(profiles.masterA),"recuperacao_credito","rc_b"),{clientePlataformaId:"tenant_a"}));
  await assertFails(updateDoc(doc(appDb(profiles.masterA),"vendas","venda_a_1"),{ativo:true,recuperacaoCreditoId:""}));
  await assertFails(setDoc(doc(appDb(profiles.vendedor1),"pagamentos","pg_venda_recuperacao"),pagamento()));
});


test("Política operacional ativa impede bypass de vendas, pagamentos, gastos e saldos por SDK",async()=>{
 const v=appDb(profiles.vendedor1),m=appDb(profiles.masterA);
 const ruleRef=doc(m,"politicas_aprovacao_operacional","tenant_a");
 await assertFails(setDoc(ruleRef,{clientePlataformaId:"tenant_a",status:"ATIVA"}));
 await testEnv.withSecurityRulesDisabled(async c=>setDoc(doc(c.firestore(),"politicas_aprovacao_operacional","tenant_a"),{clientePlataformaId:"tenant_a",status:"ATIVA"}));
 await assertFails(getDoc(ruleRef));
 await assertFails(setDoc(doc(v,"vendas","venda_trava_teste"),venda({operacaoId:"trava-teste"})));
 await assertFails(setDoc(doc(v,"pagamentos","pagamento_trava_teste"),pagamento({operacaoId:"trava-pg"})));
 await assertFails(setDoc(doc(v,"lancamentos_financeiros","lf_gasto_trava"),ledger({tipoLancamento:"GASTO",natureza:"DEBITO",origem:"GASTO",operacaoId:"trava-g",origemId:"trava-g",criadoPorId:profiles.vendedor1.uid})));
 await assertFails(updateDoc(doc(v,"caixas","caixa_a_1"),{saldoAtualCentavos:50}));
 await assertFails(setDoc(doc(m,"aprovacoes_operacionais","solic-falsa"),{clientePlataformaId:"tenant_a",status:"APROVADA"}));
 await assertSucceeds(updateDoc(doc(appDb(profiles.masterB),"caixas","caixa_b_1"),{saldoAtualCentavos:9000}));
});

test("Revisão permite leitura própria e impede escrita por SDK, inclusive perfil e Storage",async()=>{
 const perfil=profiles.vendedor1, db=appDb(perfil), root="tenants/tenant_a/clientes-documentos/cliente_a_1";
 const storage=testEnv.authenticatedContext(perfil.uid).storage();
 await assertSucceeds(uploadBytes(ref(storage,root+"/antes-revisao.pdf"),new Uint8Array([37,80,68,70]),{contentType:"application/pdf"}));
 await testEnv.withSecurityRulesDisabled(async ctx=>{
   await updateDoc(doc(ctx.firestore(),"usuarios",perfil.uid),{revisaoCaixaId:"caixa_fechado"});
 });
 await assertSucceeds(getDoc(doc(db,"caixas","caixa_fechado")));
 await assertSucceeds(getDoc(doc(db,"vendas","venda_a_1")));
 await assertSucceeds(listAll(ref(storage,root)));
 await assertFails(uploadBytes(ref(storage,root+"/bloqueado.pdf"),new Uint8Array([37,80,68,70]),{contentType:"application/pdf"}));
 await assertFails(setDoc(doc(db,"vendas","venda_bloqueada_revisao"),venda({operacaoId:"rev"})));
 await assertFails(setDoc(doc(db,"pagamentos","pagamento_bloqueado_revisao"),pagamento()));
 await assertFails(updateDoc(doc(db,"usuarios",perfil.uid),{nome:"Alteração proibida"}));
 await assertFails(updateDoc(doc(appDb(profiles.masterA),"usuarios",perfil.uid),{revisaoCaixaId:""}));
 await testEnv.withSecurityRulesDisabled(async ctx=>{
   await updateDoc(doc(ctx.firestore(),"usuarios",perfil.uid),{revisaoCaixaId:""});
 });
 await assertSucceeds(updateDoc(doc(db,"usuarios",perfil.uid),{nome:"Depois da revisão"}));
});

test("lixeira: descarte irreversível só para próprio Auth UID, tenant e item já na lixeira",async()=>{
  const own=profiles.vendedor1,other=profiles.vendedor2;
  await testEnv.withSecurityRulesDisabled(async c=>{
    const db=c.firestore(),base={clientePlataformaId:own.tenant,destinatarioAuthUid:own.uid,excluida:true,tipo:"COMPROMISSO_LEMBRETE",idempotencyKey:"teste"};
    for(const [id,extra] of [["a",{}],["datada",{excluidaEmTexto:"2026-12-27T08:00:00Z"}],["b",{excluida:false,excluido:true}],["c",{excluida:false,naLixeira:true}],["ativo",{excluida:false}],["lido",{excluida:false,lida:true}],["outro",{destinatarioAuthUid:other.uid}],["externo",{clientePlataformaId:"outro-tenant"}],["chat",{tipo:"MENSAGEM_CHAT"}],["assinatura",{origemTipo:"ASSINATURA_PLATAFORMA"}],["legado",{destinatarioAuthUid:"",usuarioId:own.uid}]]){
      await setDoc(doc(db,"notificacoes","lixeira_"+id),{...base,...extra});
    }
    for(let i=0;i<10;i++)await setDoc(doc(db,"notificacoes","lixeira_lote"+i),base);
  });
  const db=appDb(own),ref=(id,database=db)=>doc(database,"notificacoes","lixeira_"+id),patch={descartadaDefinitivamente:true,descartadaEm:serverTimestamp(),descartadaPor:own.uid,excluida:true,excluidaEm:serverTimestamp()};
  const base=query(collection(db,"notificacoes"),where("clientePlataformaId","==",own.tenant),where("destinatarioAuthUid","==",own.uid),orderBy(documentId()),limit(2));
  const first=await assertSucceeds(getDocs(base));assert.equal(first.size,2);
  const rest=await assertSucceeds(getDocs(query(base,startAfter(first.docs.at(-1).id))));assert.ok(rest.size>0);
  const sucesso=async(p,etapa)=>{try{return await assertSucceeds(p);}catch(error){throw Error(etapa+": "+error.message);}};
  for(const id of ["a","b","c"])await sucesso(updateDoc(ref(id),patch),"Descarte "+id);
  await sucesso(runTransaction(db,async tx=>{
    const refs=Array.from({length:10},(_,i)=>ref("lote"+i));
    const docs=await Promise.all(refs.map(r=>tx.get(r)));
    for(let i=0;i<refs.length;i++){assert.ok(docs[i].exists());tx.update(refs[i],patch);}
  }),"Descarte transacional de 10 itens");
  await assertFails(updateDoc(ref("datada"),patch));
  const {excluidaEm,...preserve}=patch;await assertSucceeds(updateDoc(ref("datada"),preserve));
  for(const id of ["ativo","lido","outro","externo","chat","assinatura","legado"])await assertFails(updateDoc(ref(id),patch));
  // A regra nova não revoga a gestão normal de avisos próprios, inclusive legado.
  await sucesso(updateDoc(ref("legado"),{lida:true,status:"LIDA"}),"Gestão normal legado");
  await sucesso(updateDoc(ref("ativo"),{lida:true,status:"LIDA"}),"Gestão normal canônico");
  await assertFails(updateDoc(ref("a"),{descartadaDefinitivamente:false,excluida:false}));
  await assertFails(updateDoc(ref("a",appDb(profiles.masterA)),{descartadaDefinitivamente:false,excluida:false}));
  await assertFails(updateDoc(ref("outro",appDb(profiles.masterA)),{...patch,descartadaPor:profiles.masterA.uid}));
  await assertFails(deleteDoc(ref("a")));
  await assertFails(setDoc(ref("new"),{clientePlataformaId:own.tenant,destinatarioAuthUid:own.uid,...patch}));
  const stored=(await getDoc(ref("a"))).data();assert.equal(stored.idempotencyKey,"teste");assert.equal(stored.descartadaPor,own.uid);assert.equal(stored.descartadaDefinitivamente,true);
});


test("documento preenchido de lead fica imutável para vendedor, inclusive espelho",async()=>{
  await testEnv.withSecurityRulesDisabled(async ctx=>{
    const admin=ctx.firestore();
    const dados=clienteOperacional({origem:"INDICACAO",statusCliente:"LEAD",status:"LEAD",statusAtendimento:"EM_ATENDIMENTO",
      documentoLeadTravado:true,documento:"52998224725",documentoNormalizado:"52998224725",tipoDocumento:"CPF",tipoCliente:"PF"});
    await setDoc(doc(admin,"clientes_operacionais","lead_doc_travado"),dados);
    await setDoc(doc(admin,"clientes","lead_doc_espelho"),dados);
  });
  const vendedor=appDb(profiles.vendedor1);
  for(const [col,id] of [["clientes_operacionais","lead_doc_travado"],["clientes","lead_doc_espelho"]]){
    const ref=doc(vendedor,col,id);
    await assertSucceeds(updateDoc(ref,{nome:"Nome atualizado"}));
    await assertFails(updateDoc(ref,{documento:"12345678909",documentoNormalizado:"12345678909"}));
    await assertFails(updateDoc(ref,{documentoLeadTravado:false}));
    await assertFails(updateDoc(ref,{cpfCnpj:"12345678909"}));
    await assertFails(updateDoc(ref,{origem:"VENDEDOR"}));
  }
});
