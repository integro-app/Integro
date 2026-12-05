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
    const report = audit(await readAll(admin.firestore(),admin));
    console.log(JSON.stringify(summarize(report),null,2));
    if (!report.ok) process.exitCode=2;
  } finally { await admin.app().delete(); }
}
if (require.main === module) main().catch(e=>{console.error("AUDITORIA_INCOMPLETA", /^LIMITE_DE_LEITURA:[a-zA-Z_]+$/.test(e.message) ? e.message : (typeof e.code === "number" ? e.code : "ERRO_DE_EXECUCAO"));process.exitCode=1;});
module.exports = {audit,readAll,summarize};
