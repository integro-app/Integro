"use strict";

// Auditoria somente leitura. Não grava, não apaga e não corrige automaticamente.
const collections = ["clientes_integro","clientes_plataforma","usuarios","equipes","cargos","clientes_operacionais","clientes","vendas","parcelas","pagamentos","caixas","lancamentos_financeiros","fechamentos_caixa","historicoCobrancas"];
const txt = value => String(value ?? "").trim();
const tenant = row => txt(row?.clientePlataformaId);
const id = (row, ...keys) => keys.map(k => txt(row?.[k])).find(Boolean) || "";
function audit(rows) {
  const issues = [];
  const by = (c, key) => rows[c]?.get(key);
  const issue = (collection, document, reason, reference = "", target = "") => issues.push({ collection, document, reason, reference, target });
  const parent = (c,k) => by(c,k);
  const company = k => parent("clientes_integro",k) || parent("clientes_plataforma",k);
  const client = k => parent("clientes_operacionais",k) || parent("clientes",k);
  // Só referências explícitas e empresas existentes servem como evidência.
  // Uma indicação de tenant não é autorização para migrar o documento.
  function missingTenantEvidence(c,row) {
    const candidates = [];
    const add = (target,k) => {
      if (!k) return;
      if (target === "cliente") {
        for (const col of ["clientes_operacionais","clientes"]) {
          const found = parent(col,k);
          if (found) candidates.push(tenant(found));
        }
      } else {
        const found = parent(target,k);
        if (found) candidates.push(tenant(found));
      }
    };
    if (["vendas","parcelas","pagamentos","historicoCobrancas"].includes(c))
      add("cliente",id(row,"clienteOperacionalId","clienteId"));
    if (["parcelas","pagamentos","historicoCobrancas"].includes(c)) add("vendas",id(row,"vendaId"));
    if (c === "pagamentos") add("parcelas",id(row,"parcelaId"));
    if (["vendas","pagamentos","fechamentos_caixa","historicoCobrancas"].includes(c)) add("caixas",id(row,"caixaId"));
    if (["vendas","parcelas","pagamentos","caixas","clientes_operacionais","clientes"].includes(c)) {
      add("usuarios",id(row,"vendedorAuthUid","vendedorUid"));
      add("equipes",id(row,"equipeId"));
    }
    const known = [...new Set(candidates.filter(Boolean))];
    if (known.length > 1) return "EVIDENCIA_TENANT_CONFLITANTE";
    if (known.length === 1 && company(known[0]) && candidates.every(Boolean)) return "EVIDENCIA_TENANT_UNICA";
    return "EVIDENCIA_TENANT_INSUFICIENTE";
  }
  const operational = ["equipes","cargos","clientes_operacionais","clientes","vendas","parcelas","pagamentos","caixas","lancamentos_financeiros","fechamentos_caixa","historicoCobrancas"];
  function link(c, key, row, field, target, required = true) {
    if (!field) { if (required) issue(c,key,"VINCULO_AUSENTE","",target); return; }
    const targetRow = target === "cliente" ? client(field) : parent(target,field);
    if (target === "cliente") {
      const op = parent("clientes_operacionais",field), legacy = parent("clientes",field);
      if (op && legacy && tenant(op) !== tenant(legacy)) {
        issue(c,key,"REFERENCIA_CLIENTE_AMBIGUA",field,target);
        return;
      }
    }
    if (!targetRow) issue(c,key,"REFERENCIA_INEXISTENTE",field,target);
    else if (!tenant(targetRow)) issue(c,key,"REFERENCIA_SEM_EMPRESA",field,target);
    else if (tenant(targetRow) !== tenant(row)) issue(c,key,"REFERENCIA_OUTRA_EMPRESA",field,target);
  }
  for (const c of ["usuarios", ...operational]) {
    for (const [key,row] of rows[c] || []) {
      if (c === "usuarios" && ["master_global","usuario_integro"].includes(txt(row.tipoUsuario).toLowerCase())) continue;
      if (!tenant(row)) { issue(c,key,"EMPRESA_AUSENTE","",missingTenantEvidence(c,row)); continue; }
      if (!company(tenant(row))) issue(c,key,"EMPRESA_INEXISTENTE",tenant(row));
      // empresaId pode ser entidade contábil no financeiro empresarial; não é identificador oficial.
      if (row.tenantId && txt(row.tenantId) !== tenant(row)) issue(c,key,"ALIAS_TENANT_DIVERGENTE");
      if (c === "usuarios") {
        if (row.acessoLiberado === true && txt(row.authUid) !== key) {
          const canonical = parent("usuarios",txt(row.authUid));
          const type = !txt(row.authUid) ? "AUTH_UID_AUSENTE" :
            !canonical ? "SEM_DOCUMENTO_CANONICO" :
            tenant(canonical) !== tenant(row) ? "CANONICO_OUTRA_EMPRESA" :
            txt(canonical.authUid) !== txt(row.authUid) ? "CANONICO_UID_DIVERGENTE" : "ALIAS_MESMO_TENANT";
          issue(c,key,"AUTH_UID_DIVERGENTE","",type);
        }
        link(c,key,row,id(row,"equipeId"),"equipes",false);
        link(c,key,row,id(row,"cargoId"),"cargos",false);
      }
      if (["clientes_operacionais","clientes","vendas","caixas","parcelas","pagamentos"].includes(c)) {
        link(c,key,row,id(row,"vendedorAuthUid","vendedorUid"),"usuarios",false);
        link(c,key,row,id(row,"equipeId"),"equipes",false);
      }
      if (["vendas","parcelas","pagamentos","historicoCobrancas"].includes(c))
        link(c,key,row,id(row,"clienteOperacionalId","clienteId"),"cliente",c !== "historicoCobrancas");
      if (["parcelas","pagamentos","historicoCobrancas"].includes(c)) {
        link(c,key,row,id(row,"vendaId"),"vendas");
        const sale = parent("vendas",id(row,"vendaId"));
        if (sale && id(row,"clienteOperacionalId","clienteId") !== id(sale,"clienteOperacionalId","clienteId"))
          issue(c,key,"CLIENTE_DIVERGENTE_DA_VENDA",id(row,"vendaId"));
      }
      if (["vendas","pagamentos","fechamentos_caixa","historicoCobrancas"].includes(c))
        link(c,key,row,id(row,"caixaId"),"caixas");
      if (c === "lancamentos_financeiros") link(c,key,row,id(row,"caixaId"),"caixas",false);
      if (c === "pagamentos") {
        link(c,key,row,id(row,"parcelaId"),"parcelas");
        const parcela = parent("parcelas",id(row,"parcelaId"));
        if (parcela && txt(parcela.vendaId) !== txt(row.vendaId)) issue(c,key,"PARCELA_DIVERGENTE_DA_VENDA",id(row,"parcelaId"));
      }
    }
  }
  return { ok: issues.length === 0, counts: Object.fromEntries(collections.map(c=>[c,rows[c]?.size || 0])), totalIssues: issues.length, issues };
}
// Saída operacional agregada: nenhuma chave de documento, CPF ou referência.
function summarize(report) {
  const groups = {}, details = {}, documents = new Set();
  for (const {collection,document,reason,target} of report.issues) {
    documents.add(JSON.stringify([collection,document]));
    groups[collection] ??= {};
    groups[collection][reason] = (groups[collection][reason] || 0) + 1;
    if (target) {
      details[collection] ??= {};
      details[collection][reason] ??= {};
      const bucket = details[collection][reason];
      bucket[target] = (bucket[target] || 0) + 1;
    }
  }
  return {ok:report.ok, counts:report.counts, documentsRead:Object.values(report.counts).reduce((a,b)=>a+b,0), totalIssues:report.totalIssues, affectedDocuments:documents.size, groups, details};
}
// Plano conservador: não cria documentos, não escreve e não altera valores.
// Cada sugestão usa somente IDs explícitos e evidências financeiras existentes.
function planRegularization(rows, report = audit(rows)) {
  const get = (c,k) => rows[c]?.get(k);
  const companyExists = k => Boolean(k && (get("clientes_integro",k) || get("clientes_plataforma",k)));
  const clientIds = r => [...new Set([txt(r?.clienteId),txt(r?.clienteOperacionalId)].filter(Boolean))];
  const matchesClient = (r,k) => clientIds(r).length === 1 && clientIds(r)[0] === k;
  const same = (r,t) => Boolean(r && t && tenant(r) === t && (!txt(r.tenantId) || txt(r.tenantId) === t));
  const active = r => r && r.ativo !== false && r.excluido !== true && r.cancelado !== true && r.estornado !== true &&
    ![r.status,r.statusVenda,r.statusParcela,r.statusPagamento].some(v=>["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA","EXCLUIDO","EXCLUIDA"].includes(txt(v).toUpperCase()));
  const paymentLedger = new Map();
  for (const [key,r] of rows.lancamentos_financeiros || []) {
    if (txt(r.tipoLancamento).toUpperCase() !== "PAGAMENTO" || !txt(r.origemId)) continue;
    const list = paymentLedger.get(txt(r.origemId)) || [];
    list.push(r);
    paymentLedger.set(txt(r.origemId),list);
  }
  const proposals = [], decisions = {};
  const count = (collection,reason) => {
    decisions[collection] ??= {};
    decisions[collection][reason] = (decisions[collection][reason] || 0) + 1;
  };
  for (const issue of report.issues) {
    const {collection,document,reason,target} = issue;
    const row = get(collection,document);
    if (collection === "usuarios" && reason === "AUTH_UID_DIVERGENTE" && target === "ALIAS_MESMO_TENANT") {
      count(collection,"PRESERVAR_ALIAS_ATE_CONFERIR_PERFIL_E_REFERENCIAS"); continue;
    }
    if (collection !== "pagamentos" || reason !== "VINCULO_AUSENTE" || target !== "parcelas") {
      count(collection,"REVISAO_DOCUMENTAL_NECESSARIA"); continue;
    }
    const t = tenant(row), saleId = txt(row.vendaId), clientId = id(row,"clienteOperacionalId","clienteId");
    const entries = paymentLedger.get(document) || [];
    if (entries.length !== 1) { count(collection,entries.length ? "LEDGER_MULTIPLO" : "LEDGER_AUSENTE"); continue; }
    const l = entries[0], pId = txt(l.metadados?.parcelaId);
    if (!pId) { count(collection,"LEDGER_SEM_PARCELA_EXPLICITA"); continue; }
    const sale = get("vendas",saleId), parcel = get("parcelas",pId), box = get("caixas",txt(row.caixaId));
    const clients = ["clientes_operacionais","clientes"].map(c=>get(c,clientId)).filter(Boolean);
    const clientOk = clients.length > 0 && clients.every(r=>same(r,t));
    const amountOk = Number.isSafeInteger(row.valorCentavos) && row.valorCentavos > 0 && row.valorCentavos === l.valorCentavos;
    const confirmed = txt(row.status || row.statusPagamento).toUpperCase() === "CONFIRMADO" && (!row.syncStatus || txt(row.syncStatus).toUpperCase() === "SINCRONIZADO");
    if (!companyExists(t) || ![row,l,sale,parcel,box].every(r=>same(r,t)) ||
        ![row,l,sale,parcel].every(active) || !confirmed || !clientOk || !amountOk ||
        txt(l.natureza).toUpperCase() !== "CREDITO" || txt(l.statusLancamento).toUpperCase() !== "CONFIRMADO" ||
        txt(l.origem).toUpperCase() !== "PAGAMENTO" || txt(l.metadados?.vendaId) !== saleId ||
        txt(l.caixaId) !== txt(row.caixaId) || txt(parcel?.vendaId) !== saleId ||
        !matchesClient(row,clientId) || !matchesClient(sale,clientId) || !matchesClient(parcel,clientId)) {
      count(collection,"EVIDENCIA_FINANCEIRA_INCOMPLETA_OU_DIVERGENTE"); continue;
    }
    proposals.push({collection,document,patch:{parcelaId:pId}});
    count(collection,"CANDIDATO_VINCULO_PARCELA_COM_LEDGER");
  }
  const preview = {...rows};
  for (const {collection,document,patch} of proposals) {
    if (preview[collection] === rows[collection]) preview[collection] = new Map(rows[collection]);
    preview[collection].set(document,{...get(collection,document),...patch});
  }
  const simulated = audit(preview);
  return { decisions, candidateDocuments:proposals.length, simulatedIssues:simulated.issues.length,
    originalIssues:report.issues.length, proposals, writes:0 };
}
function summarizePlan(plan) {
  return {decisions:plan.decisions,candidateDocuments:plan.candidateDocuments,
    simulatedIssues:plan.simulatedIssues,originalIssues:plan.originalIssues,writes:0};
}
async function readAll(db, admin) {
  const rows = {};
  for (const collection of collections) {
    const map = rows[collection] = new Map();
    let last;
    for (;;) {
      let query = db.collection(collection).orderBy(admin.firestore.FieldPath.documentId()).limit(500);
      if (last) query = query.startAfter(last);
      const page = await query.get();
      for (const doc of page.docs) map.set(doc.id,doc.data());
      if (map.size > 5000) throw new Error("LIMITE_DE_LEITURA:" + collection);
      if (page.size < 500) break;
      last = page.docs[page.docs.length-1];
    }
  }
  return rows;
}
async function main() {
  const projectId = process.env.INTEGRO_AUDIT_PROJECT;
  if (projectId !== "integro-novo") throw new Error("Defina INTEGRO_AUDIT_PROJECT=integro-novo.");
  if (!process.env.FIRESTORE_EMULATOR_HOST && process.env.INTEGRO_AUDIT_PRODUCTION_READ_ONLY !== "CONFIRMADO")
    throw new Error("Produção exige confirmação explícita de leitura: INTEGRO_AUDIT_PRODUCTION_READ_ONLY=CONFIRMADO.");
  const admin = require("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({projectId});
  try {
    const rows = await readAll(admin.firestore(),admin);
    const report = audit(rows);
    console.log(JSON.stringify({...summarize(report),regularizationPlan:summarizePlan(planRegularization(rows,report))},null,2));
    if (!report.ok) process.exitCode=2;
  } finally { await admin.app().delete(); }
}
if (require.main === module) main().catch(e=>{console.error("AUDITORIA_INCOMPLETA", /^LIMITE_DE_LEITURA:[a-zA-Z_]+$/.test(e.message) ? e.message : (typeof e.code === "number" ? e.code : "ERRO_DE_EXECUCAO"));process.exitCode=1;});
module.exports = {audit,readAll,summarize,planRegularization,summarizePlan};
