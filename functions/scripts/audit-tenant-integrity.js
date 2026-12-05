"use strict";

// Auditoria somente leitura. Não grava, não apaga e não corrige automaticamente.
const collections = ["clientes_integro","clientes_plataforma","usuarios","equipes","cargos","clientes_operacionais","clientes","vendas","parcelas","pagamentos","caixas","lancamentos_financeiros","fechamentos_caixa","historicoCobrancas"];
const txt = value => String(value ?? "").trim();
const tenant = row => txt(row?.clientePlataformaId);
const id = (row, ...keys) => keys.map(k => txt(row?.[k])).find(Boolean) || "";
function audit(rows) {
  const issues = [];
  const by = (c, key) => rows[c]?.get(key);
  const issue = (collection, document, reason, reference = "") => issues.push({ collection, document, reason, reference });
  const parent = (c,k) => by(c,k);
  const company = k => parent("clientes_integro",k) || parent("clientes_plataforma",k);
  const client = k => parent("clientes_operacionais",k) || parent("clientes",k);
  const operational = ["equipes","cargos","clientes_operacionais","clientes","vendas","parcelas","pagamentos","caixas","lancamentos_financeiros","fechamentos_caixa","historicoCobrancas"];
  function link(c, key, row, field, target, required = true) {
    if (!field) { if (required) issue(c,key,"VINCULO_AUSENTE",target); return; }
    const targetRow = target === "cliente" ? client(field) : parent(target,field);
    if (!targetRow) issue(c,key,"REFERENCIA_INEXISTENTE",target + "/" + field);
    else if (!tenant(targetRow) || tenant(targetRow) !== tenant(row)) issue(c,key,"REFERENCIA_OUTRA_EMPRESA",target + "/" + field);
  }
  for (const c of ["usuarios", ...operational]) {
    for (const [key,row] of rows[c] || []) {
      if (c === "usuarios" && ["master_global","usuario_integro"].includes(txt(row.tipoUsuario).toLowerCase())) continue;
      if (!tenant(row)) { issue(c,key,"EMPRESA_AUSENTE"); continue; }
      if (!company(tenant(row))) issue(c,key,"EMPRESA_INEXISTENTE",tenant(row));
      // empresaId pode ser entidade contábil no financeiro empresarial; não é identificador oficial.
      if (row.tenantId && txt(row.tenantId) !== tenant(row)) issue(c,key,"ALIAS_TENANT_DIVERGENTE");
      if (c === "usuarios") {
        if (row.acessoLiberado === true && txt(row.authUid) !== key) issue(c,key,"AUTH_UID_DIVERGENTE");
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
  const groups = {};
  for (const {collection,reason} of report.issues) {
    groups[collection] ??= {};
    groups[collection][reason] = (groups[collection][reason] || 0) + 1;
  }
  return {ok:report.ok, counts:report.counts, totalIssues:report.totalIssues, groups};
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
