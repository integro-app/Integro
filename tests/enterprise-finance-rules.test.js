const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { collection, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where, writeBatch } = require("firebase/firestore");
const { ref, uploadBytes } = require("firebase/storage");

const projectId = "integro-novo";
let env;

const profiles = {
  master: { uid: "cfe_master", tenant: "tenant_a", role: "master_local" },
  finance: { uid: "cfe_finance", tenant: "tenant_a", role: "financeiro", permissoes: { controleFinanceiro: { ver: true } } },
  vendor: { uid: "cfe_vendor", tenant: "tenant_a", role: "vendedor" },
  financeB: { uid: "cfe_finance_b", tenant: "tenant_b", role: "financeiro", permissoes: { controleFinanceiro: { ver: true } } },
  viewer: { uid: "cfe_viewer", tenant: "tenant_a", role: "administrativo", permissoes: { controleFinanceiro: { ver: true } } },
  editor: { uid: "cfe_editor", tenant: "tenant_a", role: "administrativo", permissoes: { controleFinanceiro: { ver: true, editar: true, anexar: true } } },
  payer: { uid: "cfe_payer", tenant: "tenant_a", role: "administrativo", permissoes: { controleFinanceiro: { ver: true, baixar: true, anexar: true } } },
  config: { uid: "cfe_config", tenant: "tenant_a", role: "administrativo", permissoes: { controleFinanceiro: { ver: true, configurar: true } } },
  requester: {uid:"cfe_requester",tenant:"tenant_a",role:"administrativo",permissoes:{controleFinanceiro:{ver:true,solicitar_criacao:true,editar:false}}},
  blocked: { uid: "cfe_blocked", tenant: "tenant_a", role: "financeiro", status: "BLOQUEADO" }
};

function userData(p) {
  return {
    authUid: p.uid,
    clientePlataformaId: p.tenant,
    tipoUsuario: p.role,
    cargoChave: p.role,
    status: p.status || "ATIVO",
    acessoLiberado: true,
    permissoes: p.permissoes || {}
  };
}

function accountData(owner = profiles.finance, extra = {}) {
  return {
    clientePlataformaId: owner.tenant,
    descricao: "Aluguel",
    empresaId: "empresa_1",
    empresaNome: "Empresa 1",
    fornecedorId: "fornecedor_1",
    fornecedorNome: "Imobiliária",
    categoriaId: "cat_1",
    categoriaNome: "Aluguel",
    centroCustoId: "cc_1",
    centroCustoNome: "Administrativo",
    responsavelAuthUid: owner.uid,
    responsavelNome: "Financeiro",
    valorCentavos: 500000,
    valorPagoCentavos: 0,
    saldoCentavos: 500000,
    vencimento: "2026-08-20",
    competencia: "2026-08",
    formaPagamentoPrevista: "PIX",
    bancoContaId: "bank_1",
    linhaDigitavel: "",
    chavePix: "pix@example.com",
    observacao: "",
    recorrenciaId: "",
    recorrente: false,
    parcelamentoId: "",
    parcelaNumero: 0,
    parcelasTotal: 0,
    status: "A_VENCER",
    anexos: [],
    criadoPorAuthUid: owner.uid,
    criadoPorId: owner.uid,
    criadoPorNome: "Financeiro",
    criadoEmTexto: "2026-08-14T20:00:00-03:00",
    atualizadoEmTexto: "2026-08-14T20:00:00-03:00",
    criadoEm: "ts",
    atualizadoEm: "ts",
    ...extra
  };
}

function paymentData(owner = profiles.finance, extra = {}) {
  return {
    clientePlataformaId: owner.tenant,
    contaId: "conta_a",
    valorPagoCentavos: 100000,
    jurosCentavos: 0,
    multaCentavos: 0,
    descontoCentavos: 0,
    valorEfetivoCentavos: 100000,
    dataPagamento: "2026-08-14",
    formaPagamento: "PIX",
    bancoContaId: "bank_1",
    observacao: "",
    comprovantes: [],
    pagoPorAuthUid: owner.uid,
    pagoPorId: owner.uid,
    pagoPorNome: "Financeiro",
    criadoEmTexto: "2026-08-14T20:05:00-03:00",
    criadoEm: "ts",
    ...extra
  };
}

function ctx(profile) {
  return env.authenticatedContext(profile.uid);
}

async function seed() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const p of Object.values(profiles)) await setDoc(doc(db, "usuarios", p.uid), userData(p));
    await setDoc(doc(db, "financeiro_contas", "conta_a"), accountData());
    await setDoc(doc(db, "financeiro_contas", "conta_b"), accountData(profiles.financeB, { clientePlataformaId: "tenant_b", criadoPorAuthUid: profiles.financeB.uid }));
    await setDoc(doc(db, "financeiro_fornecedores", "fornecedor_1"), { clientePlataformaId: "tenant_a", nome: "Imobiliária", atualizadoEmTexto: "ts" });
  });
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8") },
    storage: { rules: fs.readFileSync(path.join(__dirname, "..", "storage.rules"), "utf8") }
  });
});

test.beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

test.after(async () => env.cleanup());

test("financeiro lê e cria conta empresarial no próprio tenant", async () => {
  await assertSucceeds(getDoc(doc(ctx(profiles.finance).firestore(), "financeiro_contas", "conta_a")));
  await assertSucceeds(setDoc(doc(ctx(profiles.finance).firestore(), "financeiro_contas", "nova_conta"), accountData()));
});

test("vendedor não lê nem cria contas empresariais", async () => {
  await assertFails(getDoc(doc(ctx(profiles.vendor).firestore(), "financeiro_contas", "conta_a")));
  await assertFails(setDoc(doc(ctx(profiles.vendor).firestore(), "financeiro_contas", "conta_vendor"), accountData(profiles.vendor)));
});

test("isolamento de tenant bloqueia financeiro de outra empresa", async () => {
  await assertFails(getDoc(doc(ctx(profiles.finance).firestore(), "financeiro_contas", "conta_b")));
  await assertFails(getDoc(doc(ctx(profiles.financeB).firestore(), "financeiro_contas", "conta_a")));
});

test("usuário somente leitura lê mas não cria nem edita", async () => {
  const db = ctx(profiles.viewer).firestore();
  await assertSucceeds(getDoc(doc(db, "financeiro_contas", "conta_a")));
  await assertFails(setDoc(doc(db, "financeiro_contas", "conta_viewer"), accountData(profiles.viewer)));
  await assertFails(updateDoc(doc(db, "financeiro_contas", "conta_a"), { observacao: "tentativa", atualizadoEmTexto: "novo" }));
});

test("editor administrativo cria conta mas não burla o fluxo de aprovação", async () => {
  const db = ctx(profiles.editor).firestore();
  await assertSucceeds(setDoc(doc(db, "financeiro_contas", "conta_editor"), accountData(profiles.editor)));
  await assertFails(updateDoc(doc(db, "financeiro_contas", "conta_a"), { observacao: "ajustada", atualizadoEmTexto: "2026-08-14T21:00:00-03:00" }));
  await assertFails(updateDoc(doc(db, "financeiro_contas", "conta_a"), { valorCentavos:1,saldoCentavos:1 }));
});

test("baixa, alteração de saldo e cancelamento somente pelo backend, inclusive Master Local", async () => {
  for(const profile of [profiles.payer,profiles.finance,profiles.master]){
    const db = ctx(profile).firestore();
    const account=doc(db,"financeiro_contas","conta_a");
    await assertFails(setDoc(doc(db,"financeiro_pagamentos","pag_direto_"+profile.uid),paymentData(profile)));
    await assertFails(updateDoc(account,{valorPagoCentavos:100000,saldoCentavos:400000,status:"PARCIALMENTE_PAGA"}));
    await assertFails(updateDoc(account,{status:"CANCELADA",motivoCancelamento:"bypass"}));
  }
});

test("anexo de conta e comprovante continuam acessíveis ao perfil autorizado",async()=>{
  await env.withSecurityRulesDisabled(async context=>setDoc(doc(context.firestore(),"financeiro_pagamentos","paga"),paymentData()));
  const db=ctx(profiles.finance).firestore();
  await assertSucceeds(updateDoc(doc(db,"financeiro_contas","conta_a"),{anexos:[{id:"anexo"}]}));
  await assertSucceeds(updateDoc(doc(db,"financeiro_pagamentos","paga"),{comprovantes:[{id:"comprovante"}]}));
});

test("pagamento não pode forjar usuário responsável", async () => {
  const db = ctx(profiles.finance).firestore();
  await assertFails(setDoc(doc(db, "financeiro_pagamentos", "pag_fake"), paymentData(profiles.finance, { pagoPorAuthUid: profiles.vendor.uid })));
});

test("configurador gerencia categorias mas não cria conta sem editar", async () => {
  const db = ctx(profiles.config).firestore();
  await assertSucceeds(setDoc(doc(db, "financeiro_categorias", "cat_nova"), { clientePlataformaId: "tenant_a", nome: "Impostos", descricao: "Tributos", ativo: true }));
  await assertFails(setDoc(doc(db, "financeiro_contas", "conta_config"), accountData(profiles.config)));
});

test("auditoria exige identidade real do usuário", async () => {
  const db = ctx(profiles.finance).firestore();
  const good = { clientePlataformaId: "tenant_a", acao: "CRIAR_CONTA", entidadeTipo: "CONTA", entidadeId: "conta_a", usuarioAuthUid: profiles.finance.uid, antes: null, depois: {}, metadados: {}, usuarioId: profiles.finance.uid, usuarioNome: "Financeiro", criadoEmTexto: "ts", criadoEm: "ts" };
  await assertSucceeds(setDoc(doc(db, "financeiro_auditoria", "audit_ok"), good));
  await assertFails(setDoc(doc(db, "financeiro_auditoria", "audit_fake"), { ...good, usuarioAuthUid: profiles.vendor.uid }));
});

test("usuário bloqueado não acessa controle financeiro", async () => {
  await assertFails(getDoc(doc(ctx(profiles.blocked).firestore(), "financeiro_contas", "conta_a")));
});

test("Storage financeiro aceita PDF do financeiro e bloqueia vendedor e outro tenant", async () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  await assertSucceeds(uploadBytes(ref(ctx(profiles.finance).storage(), "tenants/tenant_a/financeiro/contas/conta_a/boleto.pdf"), bytes, { contentType: "application/pdf" }));
  await assertFails(uploadBytes(ref(ctx(profiles.vendor).storage(), "tenants/tenant_a/financeiro/contas/conta_a/vendor.pdf"), bytes, { contentType: "application/pdf" }));
  await assertFails(uploadBytes(ref(ctx(profiles.financeB).storage(), "tenants/tenant_a/financeiro/contas/conta_a/outro-tenant.pdf"), bytes, { contentType: "application/pdf" }));
});

test("Storage financeiro rejeita tipo de arquivo não permitido", async () => {
  await assertFails(uploadBytes(ref(ctx(profiles.finance).storage(), "tenants/tenant_a/financeiro/contas/conta_a/script.exe"), new Uint8Array([1,2,3]), { contentType: "application/x-msdownload" }));
});

test("master local mantém acesso empresarial sem depender de caixas", async () => {
  const snap = await assertSucceeds(getDoc(doc(ctx(profiles.master).firestore(), "financeiro_contas", "conta_a")));
  assert.equal(snap.exists(), true);
});

test("fila empresarial restringe consultas ao tenant e ao vínculo de quem não aprova", async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const [id, tenant, requester, recipient] of [
      ["propria", "tenant_a", profiles.finance.uid, ""],
      ["atribuida", "tenant_a", profiles.viewer.uid, profiles.finance.uid],
      ["alheia", "tenant_a", profiles.editor.uid, profiles.viewer.uid],
      ["outra_empresa", "tenant_b", profiles.finance.uid, ""]
    ]) {
      await setDoc(doc(db, "financeiro_solicitacoes", id), {
        clientePlataformaId: tenant, solicitanteAuthUid: requester,
        responsavelNovoAuthUid: recipient, criadoEmTexto: "2026-12-13T20:00:00Z"
      });
    }
  });
  const list = (profile, tenant, field) => {
    const constraints = [where("clientePlataformaId", "==", tenant)];
    if (field) constraints.push(where(field, "==", profile.uid));
    return getDocs(query(collection(ctx(profile).firestore(), "financeiro_solicitacoes"),
      ...constraints, orderBy("criadoEmTexto", "desc")));
  };
  const ids = snap => snap.docs.map(row => row.id).sort();
  assert.deepEqual(ids(await assertSucceeds(list(profiles.finance, "tenant_a", "solicitanteAuthUid"))), ["propria"]);
  assert.deepEqual(ids(await assertSucceeds(list(profiles.finance, "tenant_a", "responsavelNovoAuthUid"))), ["atribuida"]);
  assert.deepEqual(ids(await assertSucceeds(list(profiles.master, "tenant_a"))), ["alheia", "atribuida", "propria"]);
  await assertFails(list(profiles.finance, "tenant_a"));
  await assertFails(list(profiles.finance, "tenant_b", "solicitanteAuthUid"));
  await assertFails(list(profiles.blocked, "tenant_a", "solicitanteAuthUid"));
});

// Interface compatível com o SDK usado na tela, mantendo as Rules reais do emulador.
// Assim os testes atravessam os serviços de produção, não só o formato dos documentos.
function browserFinance(profile) {
  const vm=require("node:vm");
  const sdk=require("firebase/firestore");
  const database=ctx(profile).firestore();
  function wrapRef(native){
    return {native,id:native.id,async get(opts={}){
      const snap=opts.source==="server"?await sdk.getDocFromServer(native):await sdk.getDoc(native);
      return {id:snap.id,ref:wrapRef(snap.ref),exists:snap.exists(),data:()=>snap.data()};
    }};
  }
  const queryRef=native=>({
    where:(f,op,v)=>queryRef(sdk.query(native,sdk.where(f,op,v))),
    limit:n=>queryRef(sdk.query(native,sdk.limit(n))),
    async get(opts={}){const snap=opts.source==="server"?await sdk.getDocsFromServer(native):await sdk.getDocs(native);
      return {docs:snap.docs.map(d=>({id:d.id,data:()=>d.data()}))};}
  });
  const window={
    usuarioLogado:{...userData(profile),nome:"QA",id:profile.uid},
    firebase:{auth:()=>({currentUser:{uid:profile.uid}}),firestore:{FieldValue:{serverTimestamp:sdk.serverTimestamp}}},
    db:{
      collection(name){const ref=sdk.collection(database,name);return {...queryRef(ref),doc:id=>wrapRef(id?sdk.doc(ref,id):sdk.doc(ref))};},
      batch(){const b=sdk.writeBatch(database);return {set:(r,d)=>b.set(r.native,d),commit:()=>b.commit()};},
      runTransaction:callback=>sdk.runTransaction(database,tx=>callback({
        get:async r=>{const s=await tx.get(r.native);return {id:s.id,exists:s.exists(),data:()=>s.data()};},
        set:(r,d)=>tx.set(r.native,d),update:(r,d)=>tx.update(r.native,d)
      }))
    }
  };
  vm.runInThisContext("(function(window){"+fs.readFileSync(path.join(__dirname,"..","js/services/enterprise-finance-service.js"),"utf8")+"\n})")(window);
  return window.IntegroControleFinanceiro;
}

test("M13 fluxo empresarial: criação + trilha única, duas naturezas e retry sob Rules reais",async()=>{
  const svc=browserFinance(profiles.master);
  const payload={descricao:"Aluguel QA",categoriaId:"categoria",valorCentavos:10000,vencimento:"2026-12-26",tipoMovimento:"PAGAR"};
  const a=await svc.criarConta(payload,{id:"cfe-criacao-a"});
  const retry=await svc.criarConta(payload,{id:"cfe-criacao-a"});
  assert.equal(a.id,retry.id);assert.equal(retry.saldoCentavos,10000);
  await assert.rejects(svc.criarConta({...payload,valorCentavos:20000},{id:"cfe-criacao-a"}),/outros dados/);
  const b=await svc.criarConta({...payload,descricao:"Receita QA",tipoMovimento:"RECEBER",valorCentavos:8000},{id:"cfe-criacao-b"});
  const db=ctx(profiles.master).firestore();
  const log=await getDoc(doc(db,"financeiro_auditoria","criacao_"+a.id));
  assert.equal(log.data().depois.valorCentavos,10000);
  assert.equal((await getDoc(doc(db,"financeiro_contas",b.id))).data().tipoMovimento,"RECEBER");
  assert.equal((await getDoc(doc(db,"financeiro_contas",a.id))).data().valorCentavos,10000);
  await assert.rejects(browserFinance(profiles.viewer).criarConta(payload,{id:"bloqueada"}));
  await assert.rejects(browserFinance(profiles.financeB).criarConta(payload,{id:a.id}));
  await assert.rejects(svc.criarConta({...payload,vencimento:"2026-02-30"}),/Vencimento inválido/);
  const exported=await svc.registrarExportacao("PDF",{},2);
  const exports=await getDoc(doc(db,"financeiro_exportacoes",exported.id));
  assert.equal(exports.data().quantidade,2);
  const audits=await getDocs(query(collection(db,"financeiro_auditoria"),where("clientePlataformaId","==","tenant_a")));
  assert.equal(audits.docs.filter(d=>d.data().entidadeId===exported.id&&d.data().acao==="EXPORTAR_RELATORIO").length,1);
});

test("M13 parcelamento e recorrência: centavos exatos, grupo indivisível e datas nominais sob Rules",async()=>{
  const svc=browserFinance(profiles.master);
  const data={descricao:"Obrigações",categoriaId:"categoria",valorCentavos:10001,vencimento:"2026-01-31",tipoMovimento:"PAGAR"};
  const rows=await svc.criarParcelamento({...data,parcelas:3},{id:"grupo-qa"});
  assert.deepEqual(Array.from(rows,r=>r.valorCentavos),[3334,3334,3333]);
  assert.deepEqual(Array.from(rows,r=>r.vencimento),["2026-01-31","2026-02-28","2026-03-31"]);
  const repeated=await svc.criarParcelamento({...data,parcelas:3},{id:"grupo-qa"});
  assert.deepEqual(Array.from(repeated,r=>r.id),Array.from(rows,r=>r.id));
  await assert.rejects(svc.criarParcelamento({...data,parcelas:3,valorCentavos:9000},{id:"grupo-qa"}));
  const recurring={...data,descricao:"Receita fim de semana",tipoMovimento:"RECEBER",vencimento:"2026-12-26",
      dataInicio:"2026-12-26",unidade:"DIA",intervalo:1,ajusteFimSemana:"POSTERGAR",limiteOcorrencias:3};
  const rec=await svc.criarRecorrencia(recurring,{id:"rec-qa"});
  assert.equal((await svc.criarRecorrencia(recurring,{id:"rec-qa"})).id,rec.id);
  const generated=await svc.gerarOcorrenciasRecorrencia(rec.id,{ate:"2026-12-31",max:3,operacaoId:"op-qa"});
  assert.equal(generated.length,3);assert.equal(new Set(generated.map(x=>x.id)).size,3);
  assert.deepEqual(Array.from(generated,r=>r.vencimento),["2026-12-28","2026-12-28","2026-12-28"]);
  const retried=await svc.gerarOcorrenciasRecorrencia(rec.id,{ate:"2026-12-31",max:3,operacaoId:"op-qa"});
  assert.deepEqual(Array.from(retried,r=>r.id),Array.from(generated,r=>r.id));
  const db=ctx(profiles.master).firestore();
  assert.equal((await getDoc(doc(db,"financeiro_recorrencias",rec.id))).data().ocorrenciasGeradas,3);
  const month=await svc.criarRecorrencia({...data,dataInicio:data.vencimento,unidade:"MES",limiteOcorrencias:5,ajusteFimSemana:"MANTER"},{id:"rec-mensal"});
  const months=await svc.gerarOcorrenciasRecorrencia(month.id,{ate:"2026-04-30",max:3,operacaoId:"op-mensal"});
  assert.deepEqual(Array.from(months,r=>r.vencimento),["2026-01-31","2026-02-28","2026-03-31"]);
  const continuation=await svc.gerarOcorrenciasRecorrencia(month.id,{ate:"2026-06-30",max:3,operacaoId:"op-mensal-cont"});
  assert.deepEqual(Array.from(continuation,r=>r.vencimento),["2026-04-30","2026-05-31"]);
  assert.deepEqual(Array.from(await svc.gerarOcorrenciasRecorrencia(month.id,{ate:"2026-06-30",max:3,operacaoId:"op-mensal-cont"}),r=>r.id),Array.from(continuation,r=>r.id));
  assert.equal((await getDoc(doc(db,"financeiro_recorrencias",month.id))).data().ocorrenciasGeradas,5);
  assert.equal((await svc.gerarOcorrenciasRecorrencia(month.id,{ate:"2026-07-31",max:3,operacaoId:"op-mensal-limite"})).length,0);
});

test("M13 cadastros: campos completos e auditoria atômica, edição e retry sem apagar vínculos",async()=>{
  const svc=browserFinance(profiles.master);
  const category=await svc.salvarCategoria({nome:"Tributos QA",descricao:"Fiscal",cor:"#aabbcc"},"",{id:"cad-cat",operacaoId:"cat-create"});
  assert.equal(category.cor,"#aabbcc");
  const child=await svc.salvarCategoria({nome:"Taxa QA",paiId:category.id,cor:"#ff0000"},"",{id:"cad-child",operacaoId:"child-create"});
  assert.equal(child.paiNome,"Tributos QA");
  await assert.rejects(svc.salvarCategoria({nome:"Tributos",paiId:child.id},category.id,{operacaoId:"cycle"}),/circular/);
  const edit=await svc.salvarCategoria({descricao:"Atualizado",cor:"#123456"},child.id,{operacaoId:"child-edit"});
  assert.equal(edit.nome,"Taxa QA");assert.equal(edit.paiId,category.id);assert.equal(edit.cor,"#123456");
  const repeated=await svc.salvarCategoria({descricao:"Atualizado",cor:"#123456"},child.id,{operacaoId:"child-edit"});
  assert.equal(repeated.id,child.id);
  const supplier=await svc.salvarFornecedor({nome:"Fornecedor QA",whatsapp:"11111111",agencia:"001",conta:"1234",observacoes:"Preservar"},"",{id:"cad-for",operacaoId:"for-create"});
  const supplierEdit=await svc.salvarFornecedor({nome:"Fornecedor Novo"},supplier.id,{operacaoId:"for-edit"});
  assert.equal(supplierEdit.whatsapp,"11111111");assert.equal(supplierEdit.conta,"1234");assert.equal(supplierEdit.observacoes,"Preservar");
  const empresa=await svc.salvarEmpresa({nome:"Filial QA",nomeFantasia:"Fantasia QA",documento:"QA"},"",{id:"cad-emp",operacaoId:"emp"});
  const bank=await svc.salvarContaBancaria({nome:"Banco QA",agencia:"001",conta:"12",tipoConta:"Corrente",empresaId:empresa.id},"",{id:"cad-bank",operacaoId:"bank"});
  const bankEdit=await svc.salvarContaBancaria({nome:"Banco novo"},bank.id,{operacaoId:"bank-edit"});
  assert.equal(bankEdit.empresaId,empresa.id);assert.equal(bankEdit.tipoConta,"Corrente");
  const center=await svc.salvarCentroCusto({nome:"Centro QA"},"",{id:"cad-centro",operacaoId:"centro"});
  const budget=await svc.salvarOrcamento({categoriaId:category.id,centroCustoId:center.id,periodoInicio:"2026-01-01",periodoFim:"2026-12-31",limiteCentavos:100000},"",{id:"cad-bud",operacaoId:"bud"});
  await assert.rejects(svc.salvarOrcamento({periodoInicio:"2026-12-31",periodoFim:"2026-01-01",limiteCentavos:100},budget.id,{operacaoId:"invalid"}),/período válido/);
  const budEdit=await svc.salvarOrcamento({periodoInicio:"2026-01-01",periodoFim:"2026-12-31",limiteCentavos:200000},budget.id,{operacaoId:"bud-edit"});
  assert.equal(budEdit.categoriaId,category.id);assert.equal(budEdit.centroCustoId,center.id);assert.equal(budEdit.limiteCentavos,200000);
  const db=ctx(profiles.master).firestore();
  const log=await getDoc(doc(db,"financeiro_auditoria","cad_CATEGORIA_"+child.id+"_child-edit"));
  assert.equal(log.data().depois.cor,"#123456");assert.equal(log.data().antes.cor,"#ff0000");
  await assert.rejects(browserFinance(profiles.financeB).salvarFornecedor({nome:"Indevido"},supplier.id,{operacaoId:"foreign"}));
  await assert.rejects(browserFinance(profiles.financeB).salvarContaBancaria({nome:"Vínculo indevido",empresaId:empresa.id},"",{id:"cad-foreign-bank",operacaoId:"foreign-bank"}));
  await assert.rejects(browserFinance(profiles.financeB).salvarCategoria({nome:"Vínculo indevido",paiId:category.id},"",{id:"cad-foreign-cat",operacaoId:"foreign-cat"}));
  await assert.rejects(browserFinance(profiles.viewer).salvarFornecedor({nome:"Indevido"},"",{id:"blocked-v",operacaoId:"blocked"}));
});

test("M13 lembretes: configurar, retry, cancelar pendentes e preservar enviados sob Rules reais",async()=>{
  const svc=browserFinance(profiles.master),db=ctx(profiles.master).firestore();
  const ref=days=>doc(db,"financeiro_lembretes",`lem_conta_a_${days}`);
  const ids=await svc.salvarLembretes("conta_a",[7,3,1],"",{operacaoId:"lembretes-a"});
  assert.equal(ids.length,3);
  assert.deepEqual(await svc.salvarLembretes("conta_a",[7,3,1],"",{operacaoId:"lembretes-a"}),ids);
  await env.withSecurityRulesDisabled(async c=>updateDoc(doc(c.firestore(),"financeiro_lembretes","lem_conta_a_7"),{status:"ENVIADO",enviadoEmTexto:"2026-08-13T09:00:00"}));
  await svc.salvarLembretes("conta_a",[7,1,0],"",{operacaoId:"lembretes-b"});
  assert.equal((await getDoc(ref(7))).data().status,"ENVIADO");
  assert.equal((await getDoc(ref(7))).data().enviadoEmTexto,"2026-08-13T09:00:00");
  assert.equal((await getDoc(ref(3))).data().status,"CANCELADO");
  assert.equal((await getDoc(ref(1))).data().status,"PENDENTE");
  assert.equal((await getDoc(ref(0))).data().dataLembrete,"2026-08-20");
  await assertFails(updateDoc(ref(7),{status:"PENDENTE"}));
  await assertFails(updateDoc(ref(1),{status:"ENVIADO"}));
  await assert.rejects(browserFinance(profiles.financeB).salvarLembretes("conta_a",[1],"",{operacaoId:"foreign"}));
  await assert.rejects(browserFinance(profiles.viewer).salvarLembretes("conta_a",[1],"",{operacaoId:"blocked"}));
  assert.equal((await getDoc(doc(db,"financeiro_contas","conta_a"))).data().saldoCentavos,500000);
  assert.equal((await getDoc(doc(db,"financeiro_auditoria","lembretes_conta_a_lembretes-a"))).data().acao,"CONFIGURAR_LEMBRETES");
});

test("atribuição não libera leitura; Master Local pode conceder e revogar permissão personalizada",async()=>{
  const master=ctx(profiles.master).firestore(),vendor=ctx(profiles.vendor).firestore(),userRef=doc(master,"usuarios",profiles.vendor.uid);
  await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),"financeiro_contas","conta_a"),{responsavelAuthUid:profiles.vendor.uid}));
  await assertFails(getDoc(doc(vendor,"financeiro_contas","conta_a")));
  await assertFails(updateDoc(doc(vendor,"usuarios",profiles.vendor.uid),{usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true}}}));
  await assertSucceeds(updateDoc(userRef,{usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true}}}));
  await assertSucceeds(getDoc(doc(vendor,"financeiro_contas","conta_a")));
  await assertFails(getDoc(doc(vendor,"financeiro_contas","conta_b")));
  await assertSucceeds(updateDoc(userRef,{permissoesUsuario:{controleFinanceiro:{ver:false,editar:true}}}));
  await assertFails(getDoc(doc(vendor,"financeiro_contas","conta_a")));
  await assertSucceeds(getDoc(doc(master,"financeiro_contas","conta_a")));
});

test("gerente personalizado somente leitura não edita, anexa, configura ou exporta",async()=>{
  const uid="qa-gerente-personalizado",profile={uid,tenant:"tenant_a",role:"gerente"};
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),"usuarios",uid),{...userData(profile),usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true,editar:false,baixar:false,aprovar:false,anexar:false,configurar:false,exportar:false}}}));
  const db=ctx(profile).firestore();
  await assertSucceeds(getDoc(doc(db,"financeiro_contas","conta_a")));
  await assertFails(setDoc(doc(db,"financeiro_contas","blocked_edit"),accountData(profile)));
  await assertFails(setDoc(doc(db,"financeiro_categorias","blocked_config"),{clientePlataformaId:"tenant_a",nome:"QA"}));
  await assertFails(setDoc(doc(db,"financeiro_exportacoes","blocked_export"),{clientePlataformaId:"tenant_a",usuarioAuthUid:uid}));
  const audit={clientePlataformaId:"tenant_a",usuarioAuthUid:uid,acao:"CRIAR_CONTA",entidadeTipo:"CONTA",entidadeId:"blocked_edit"};
  await assertFails(setDoc(doc(db,"financeiro_auditoria","blocked_audit"),audit));
  await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),"usuarios",uid),{"permissoesUsuario.controleFinanceiro.editar":true}));
  await assertSucceeds(setDoc(doc(db,"financeiro_auditoria","allowed_audit"),audit));
  await assertFails(setDoc(doc(db,"financeiro_auditoria","forged_audit"),{...audit,usuarioAuthUid:profiles.master.uid}));
  await assertFails(uploadBytes(ref(ctx(profile).storage(),"tenants/tenant_a/financeiro/contas/conta_a/blocked.pdf"),new Uint8Array([37,80,68,70]),{contentType:"application/pdf"}));
});

test("M13 recorrência explícita: gera e retoma mês curto sem perder dia 31, e semana no dia escolhido",async()=>{
  const svc=browserFinance(profiles.master);
  const base={descricao:"Recorrência ancorada QA",categoriaId:"qa-cat",categoriaNome:"Categoria QA",valorCentavos:1234,tipoMovimento:"PAGAR",intervalo:1,regraDia:"FIXO",ajusteFimSemana:"MANTER",limiteOcorrencias:4};
  const monthly=await svc.criarRecorrencia({...base,dataInicio:"2028-02-01",unidade:"MES",diaMes:31},{id:"rec-dia31-curto"});
  assert.equal(monthly.dataInicio,"2028-02-29");
  const first=await svc.gerarOcorrenciasRecorrencia(monthly.id,{ate:"2028-06-30",max:2,operacaoId:"rec-dia31-1"});
  assert.deepEqual(Array.from(first,r=>r.vencimento),["2028-02-29","2028-03-31"]);
  const retry=await svc.gerarOcorrenciasRecorrencia(monthly.id,{ate:"2028-06-30",max:2,operacaoId:"rec-dia31-1"});
  assert.deepEqual(Array.from(retry,r=>r.id),Array.from(first,r=>r.id));
  const second=await svc.gerarOcorrenciasRecorrencia(monthly.id,{ate:"2028-06-30",max:2,operacaoId:"rec-dia31-2"});
  assert.deepEqual(Array.from(second,r=>r.vencimento),["2028-04-30","2028-05-31"]);
  const weekly=await svc.criarRecorrencia({...base,dataInicio:"2026-12-27",unidade:"SEMANA",diaSemana:1,intervalo:2,limiteOcorrencias:3},{id:"rec-segunda"});
  assert.equal(weekly.dataInicio,"2026-12-28");
  const weeks=await svc.gerarOcorrenciasRecorrencia(weekly.id,{ate:"2027-02-28",max:3,operacaoId:"rec-segunda-1"});
  assert.deepEqual(Array.from(weeks,r=>r.vencimento),["2026-12-28","2027-01-11","2027-01-25"]);
  const db=ctx(profiles.master).firestore();
  assert.equal((await getDoc(doc(db,"financeiro_recorrencias",monthly.id))).data().diaMes,31);
  assert.equal((await getDoc(doc(db,"financeiro_recorrencias",weekly.id))).data().diaSemana,1);
});

test("comprovante pré-baixa é de operação única, restrita a quem pode baixar e imutável",async()=>{
  const path="tenants/tenant_a/financeiro-comprovantes/conta_a/op-qa/arquivo",bytes=new Uint8Array([37,80,68,70]);
  const params={contentType:"application/pdf",customMetadata:{tenantId:"tenant_a",contaId:"conta_a",operacaoId:"op-qa",authUid:profiles.payer.uid,nome:"recibo.pdf"}};
  await assertFails(uploadBytes(ref(ctx(profiles.viewer).storage(),path),bytes,params));
  await assertFails(uploadBytes(ref(ctx(profiles.financeB).storage(),path),bytes,params));
  await assertSucceeds(uploadBytes(ref(ctx(profiles.payer).storage(),path),bytes,params));
  await assertFails(uploadBytes(ref(ctx(profiles.payer).storage(),path),new Uint8Array([37,80,68,71]),params));
  await assertFails(require("firebase/storage").deleteObject(ref(ctx(profiles.payer).storage(),path)));
  await env.withSecurityRulesDisabled(async context=>setDoc(doc(context.firestore(),"financeiro_pagamentos","protegido"),{...paymentData(),comprovanteProtegidoNaBaixa:true,comprovantes:[{path,comprovanteValidado:true}]}));
  await assertFails(updateDoc(doc(ctx(profiles.finance).firestore(),"financeiro_pagamentos","protegido"),{comprovantes:[]}));
});

test("novo lançamento salva lembrete junto, privado à empresa e com horário escolhido",async()=>{
  const svc=browserFinance(profiles.finance),db=ctx(profiles.finance).firestore();
  const input={descricao:"Conta lembrete QA",tipoMovimento:"PAGAR",valorCentavos:10000,vencimento:"2027-01-20",categoriaId:"cat_a",categoriaNome:"QA",lembreteAtivo:true,lembreteDiasAntes:2,lembreteHora:"14:25",lembreteDestinatarioAuthUid:profiles.payer.uid};
  const created=await svc.criarConta(input,{id:"conta_lembrete_qa"});
  const reminder=await getDoc(doc(db,"financeiro_lembretes",`lem_${created.id}_2`));
  assert.equal(reminder.data().horaLembrete,"14:25");
  assert.equal(reminder.data().dataLembrete,"2027-01-18");
  assert.equal(reminder.data().responsavelAuthUid,profiles.payer.uid);
  const multi=await svc.criarConta({...input,lembreteDestinatariosAuthUid:[profiles.payer.uid,profiles.finance.uid,profiles.payer.uid]},{id:"conta_lembrete_multi"});
  for(const uid of [profiles.payer.uid,profiles.finance.uid])assert.equal((await getDoc(doc(db,"financeiro_lembretes",`lem_${multi.id}_2_${uid}`))).data().responsavelAuthUid,uid);
  await assert.rejects(svc.criarConta({...input,lembreteDestinatariosAuthUid:[profiles.payer.uid,profiles.financeB.uid]},{id:"conta_lembrete_multi_externo"}));
  await assert.rejects(svc.criarConta({...input,lembreteHora:"14:60"},{id:"conta_lembrete_hora_invalida"}));
  const configured=await svc.salvarLembretes(multi.id,[2,1],[profiles.payer.uid,profiles.finance.uid],{operacaoId:"multi-config",horaLembrete:"18:47"});
  assert.equal(configured.length,4);
  await assertFails(updateDoc(doc(db,"financeiro_lembretes",`lem_${multi.id}_1_${profiles.payer.uid}`),{responsavelAuthUid:profiles.finance.uid}));
  assert.deepEqual(await svc.salvarLembretes(multi.id,[2,1],[profiles.finance.uid,profiles.payer.uid],{operacaoId:"multi-config",horaLembrete:"18:47"}),configured);
  await env.withSecurityRulesDisabled(async c=>updateDoc(doc(c.firestore(),"financeiro_lembretes",`lem_${multi.id}_2_${profiles.payer.uid}`),{status:"ENVIADO"}));
  await svc.salvarLembretes(multi.id,[2],[profiles.finance.uid],{operacaoId:"multi-remove",horaLembrete:"19:05"});
  assert.equal((await getDoc(doc(db,"financeiro_lembretes",`lem_${multi.id}_2_${profiles.payer.uid}`))).data().status,"ENVIADO");
  assert.equal((await getDoc(doc(db,"financeiro_lembretes",`lem_${multi.id}_1_${profiles.payer.uid}`))).data().status,"CANCELADO");
  assert.equal((await getDoc(doc(db,"financeiro_lembretes",`lem_${multi.id}_2_${profiles.finance.uid}`))).data().horaLembrete,"19:05");
  await assert.rejects(svc.criarConta({...input,lembreteDestinatarioAuthUid:profiles.financeB.uid},{id:"conta_lembrete_externo"}));
  await env.withSecurityRulesDisabled(async admin=>assert.equal((await getDoc(doc(admin.firestore(),"financeiro_contas","conta_lembrete_externo"))).exists(),false));
});


test("export-only: par atômico de exportação e auditoria, sem outros privilégios",async()=>{
  const uid="qa-export-only",profile={uid,tenant:"tenant_a",role:"administrativo"};
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),"usuarios",uid),{...userData(profile),usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true,exportar:true}}}));
  const db=ctx(profile).firestore();
  const make=(id,recordOverrides={},auditOverrides={})=>{
    const data={clientePlataformaId:"tenant_a",usuarioAuthUid:uid,formato:"PDF",quantidade:3,filtros:{origem:"VISAO_GERAL"},...recordOverrides};
    const audit={clientePlataformaId:"tenant_a",usuarioAuthUid:uid,acao:"EXPORTAR_RELATORIO",entidadeTipo:"EXPORTACAO",entidadeId:id,antes:null,depois:data,...auditOverrides};
    const batch=writeBatch(db);batch.set(doc(db,"financeiro_exportacoes",id),data);batch.set(doc(db,"financeiro_auditoria","audit_"+id),audit);return batch;
  };
  await assertSucceeds(make("export_pair").commit());
  const loose={clientePlataformaId:"tenant_a",usuarioAuthUid:uid,acao:"EXPORTAR_RELATORIO",entidadeTipo:"EXPORTACAO",entidadeId:"ausente",antes:null,depois:{}};
  await assertFails(setDoc(doc(db,"financeiro_auditoria","audit_ausente"),loose));
  const old=(await getDoc(doc(db,"financeiro_exportacoes","export_pair"))).data();
  await assertFails(setDoc(doc(db,"financeiro_auditoria","audit_solto"),{...loose,entidadeId:"export_pair",depois:old}));
  await assertFails(make("export_other",{}, {acao:"CRIAR_CONTA"}).commit());
  await assertFails(make("export_tenant",{clientePlataformaId:"tenant_b"},{clientePlataformaId:"tenant_b"}).commit());
  await assertFails(make("export_uid",{usuarioAuthUid:profiles.master.uid},{usuarioAuthUid:profiles.master.uid}).commit());
  await assertFails(make("export_mismatch",{},{entidadeId:"missing-other"}).commit());
  await assertFails(setDoc(doc(db,"financeiro_contas","blocked_export_edit"),accountData(profile)));
  await assertFails(setDoc(doc(db,"financeiro_categorias","blocked_export_config"),{clientePlataformaId:"tenant_a",nome:"QA"}));
  await assertFails(setDoc(doc(db,"financeiro_pagamentos","blocked_export_pay"),paymentData(profile)));
  await assertFails(uploadBytes(ref(ctx(profile).storage(),"tenants/tenant_a/financeiro/contas/conta_a/export-only.pdf"),new Uint8Array([37,80,68,70]),{contentType:"application/pdf"}));
});

test("solicitar criação não permite gravar conta, recorrência, lembrete ou solicitação direto no SDK",async()=>{
  const db=ctx(profiles.requester).firestore(),p=profiles.requester;
  await assertSucceeds(getDoc(doc(db,"financeiro_contas","conta_a")));
  await assertFails(setDoc(doc(db,"financeiro_contas","bypass_solicitante"),accountData(p)));
  await assertFails(setDoc(doc(db,"financeiro_recorrencias","bypass_solicitante"),{clientePlataformaId:p.tenant,criadoPorAuthUid:p.uid,ativo:true}));
  await assertFails(setDoc(doc(db,"financeiro_lembretes","bypass_solicitante"),{clientePlataformaId:p.tenant,contaId:"conta_a",status:"PENDENTE",responsavelAuthUid:p.uid}));
  await assertFails(setDoc(doc(db,"financeiro_solicitacoes","bypass_solicitante"),{clientePlataformaId:p.tenant,solicitanteAuthUid:p.uid,tipo:"CRIACAO",status:"APROVADA"}));
});
