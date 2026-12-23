"use strict";

const crypto = require("node:crypto");

// O módulo não exige aceite para autenticar, não altera permissões, saldos,
// dados cadastrais ou o período de avaliação. Sem manifesto aprovado, não
// registra aceite. O processo editorial e a liberação do manifesto são externos
// a este módulo; não há endpoint para criar/editar uma publicação jurídica.
const TIPOS = Object.freeze(["TERMOS_USO", "AVISO_PRIVACIDADE", "ANEXO_TRATAMENTO"]);
const COLECOES = Object.freeze({
  manifesto: "documentos_legais_manifesto",
  versoes: "documentos_legais_versoes",
  aceites: "documentos_legais_aceites"
});
const idSeguro = v => typeof v === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const hashSeguro = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const versaoSegura = v => typeof v === "string" && /^[a-zA-Z0-9_.-]{1,64}$/.test(v);
const digest = value => crypto.createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
const upper = v => String(v || "").trim().toUpperCase();
const perfilLiberado = (p, uid) => p?.authUid === uid && p.tipoUsuario === "master_local" &&
  p.acessoLiberado === true && p.ativo !== false && p.excluido !== true &&
  p.empresaBloqueada !== true && p.acessoEmpresaLiberado !== false && p.trocaSenhaObrigatoria !== true &&
  upper(p.status) === "ATIVO";

const caminhoSeguro = path =>
  typeof path === "string" && /^\/legal\/[a-zA-Z0-9_-]{1,128}(?:\/[a-zA-Z0-9_-]{1,128})*\.html$/.test(path);

function normalizarDocumentos(documentos) {
  if (!Array.isArray(documentos) || documentos.length !== TIPOS.length) return null;
  const porTipo = new Map();
  for (const item of documentos) {
    if (!item || !TIPOS.includes(item.tipo) || porTipo.has(item.tipo) ||
        !versaoSegura(item.versao) || !hashSeguro(item.sha256) || !caminhoSeguro(item.caminho)) return null;
    porTipo.set(item.tipo, {
      tipo: item.tipo, versao: item.versao, sha256: item.sha256, caminho: item.caminho
    });
  }
  const lista = TIPOS.map(tipo => porTipo.get(tipo));
  if (lista.some(item => !item) || new Set(lista.map(item => item.caminho)).size !== TIPOS.length) return null;
  return lista;
}

function criarAceiteLegal({ db, admin, functions }) {
  const fail = (code, message) => { throw new functions.https.HttpsError(code, message); };
  const ref = (colecao, id) => db.collection(colecao).doc(id);
  const empresaVinculada = (snapshot, uid, tenant) => {
    if (!snapshot.exists) return false;
    const e = snapshot.data();
    return e.masterLocalAuthUid === uid && (!e.masterLocalId || e.masterLocalId === uid) &&
      (!e.clientePlataformaId || e.clientePlataformaId === tenant) &&
      e.acessoLiberado !== false && e.excluido !== true && e.ativo !== false &&
      !["BLOQUEADO", "INATIVO", "SUSPENSO"].includes(upper(e.status || e.situacao));
  };

  async function executar(dados, contexto) {
    const uid = contexto?.auth?.uid;
    if (!uid) fail("unauthenticated", "Faça login.");
    // A UID de um usuário provisionado pelo fluxo atual é segura como Doc ID.
    if (!idSeguro(uid)) fail("permission-denied", "Conta não elegível.");
    const acao = dados?.acao;
    if (!["CONSULTAR", "REGISTRAR"].includes(acao)) fail("invalid-argument", "Ação inválida.");
    const permitido = acao === "REGISTRAR"
      ? new Set(["acao", "versaoId", "digestManifesto", "aceitoTermos", "cientePrivacidade", "aceitoAnexo", "declaroRepresentacao"])
      : new Set(["acao"]);
    if (Object.keys(dados).some(k => !permitido.has(k))) fail("invalid-argument", "Campos de aceite inválidos.");
    if (acao === "REGISTRAR" && (!idSeguro(dados.versaoId) || !hashSeguro(dados.digestManifesto) ||
        dados.aceitoTermos !== true || dados.cientePrivacidade !== true ||
        dados.aceitoAnexo !== true || dados.declaroRepresentacao !== true)) {
      fail("invalid-argument", "Confirmações expressas e versão do documento obrigatórias.");
    }

    return db.runTransaction(async tx => {
      // O wrapper protegido de sessão revalida autenticação, vínculo, permissões
      // e expiração do teste dentro da transação antes de executar este handler.
      const perfil = await tx.get(ref("usuarios", uid));
      const p = perfil.exists ? perfil.data() : null;
      if (!perfilLiberado(p, uid) || !idSeguro(p.clientePlataformaId)) {
        fail("permission-denied", "Somente o Master Local titular da empresa pode registrar o aceite.");
      }
      const tenant = p.clientePlataformaId;
      const [empresa, espelho, ativo] = await Promise.all([
        tx.get(ref("clientes_integro", tenant)),
        tx.get(ref("clientes_plataforma", tenant)),
        tx.get(ref(COLECOES.manifesto, "atual"))
      ]);
      // Não usar multiempresa, permissões declaradas no navegador ou perfis
      // editáveis como substituto de vínculo real de titularidade.
      if (!empresaVinculada(empresa, uid, tenant) || !empresaVinculada(espelho, uid, tenant)) {
        fail("permission-denied", "Vínculo de representação não confirmado.");
      }
      const m = ativo.exists ? ativo.data() : null;
      if (!m || m.habilitado !== true) {
        if (acao === "CONSULTAR") return { disponivel: false };
        fail("failed-precondition", "Não há documentos liberados para aceite.");
      }
      if (!idSeguro(m.versaoId) || !hashSeguro(m.digestManifesto)) {
        fail("failed-precondition", "Publicação jurídica inválida.");
      }
      const v = await tx.get(ref(COLECOES.versoes, m.versaoId));
      const publicacao = v.exists ? v.data() : null;
      const documentos = normalizarDocumentos(publicacao?.documentos);
      if (!publicacao || publicacao.status !== "PUBLICADO" || !documentos) {
        fail("failed-precondition", "Publicação jurídica incompleta.");
      }
      const digestManifesto = digest({ versaoId: m.versaoId, documentos });
      if (m.digestManifesto !== digestManifesto || publicacao.digestManifesto !== digestManifesto) {
        fail("failed-precondition", "Publicação jurídica inconsistente.");
      }
      if (acao === "REGISTRAR" && (dados.versaoId !== m.versaoId || dados.digestManifesto !== digestManifesto)) {
        fail("failed-precondition", "Documentos alterados. Consulte novamente antes de aceitar.");
      }
      // Uma versão editorial não pode ser reaproveitada para documentos
      // diferentes: chaves independentes do hash expõem reutilização indevida.
      const id = digest({ tenant, uid, versaoId: m.versaoId });
      const aceiteRef = ref(COLECOES.aceites, id);
      const anterior = await tx.get(aceiteRef);
      if (anterior.exists) {
        const a = anterior.data();
        if (a.clientePlataformaId !== tenant || a.usuarioAuthUid !== uid ||
            a.versaoId !== m.versaoId || a.digestManifesto !== digestManifesto ||
            a.aceitoTermos !== true || a.cientePrivacidade !== true ||
            a.aceitoAnexo !== true || a.declaroRepresentacao !== true) {
          fail("failed-precondition", "Registro de aceite incompatível; revisão necessária.");
        }
      }
      if (acao === "CONSULTAR") return {
        disponivel: true, versaoId: m.versaoId, digestManifesto, documentos, aceito: anterior.exists
      };
      if (!anterior.exists) {
        tx.create(aceiteRef, {
          clientePlataformaId: tenant, usuarioAuthUid: uid,
          versaoId: m.versaoId, digestManifesto, documentos,
          aceitoTermos: true, cientePrivacidade: true, aceitoAnexo: true,
          declaroRepresentacao: true,
          registradoEm: admin.firestore.FieldValue.serverTimestamp()
        });
      }
      return { ok: true, aceito: true, versaoId: m.versaoId, digestManifesto,
        jaRegistrado: anterior.exists };
    });
  }

  return Object.freeze({ executar });
}

module.exports = { criarAceiteLegal, digest, normalizarDocumentos, TIPOS, COLECOES };
