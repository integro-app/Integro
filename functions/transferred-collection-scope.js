"use strict";

const { texto, normalizarStatus } = require("./financial-core");

function registroDoCliente(registro, id) {
  // Somente o vínculo persistido ao documento operacional; aliases não dão acesso.
  return texto(registro?.clienteOperacionalId || registro?.clienteId) === id;
}

function vendedorCanonico(doc = {}) {
  return texto(doc.vendedorAuthUid || doc.vendedorUid || doc.responsavelAuthUid);
}

function responsavelTransferido(cliente, uid, tenant) {
  return Boolean(uid && tenant && texto(cliente?.clientePlataformaId) === tenant &&
    vendedorCanonico(cliente) === uid && texto(cliente.transferidoParaAuthUid) === uid &&
    texto(cliente.transferidoDeAuthUid) && cliente.transferidoEm && !cliente.recuperacaoCreditoId &&
    cliente.ativo !== false && cliente.excluido !== true);
}

function vendaTransferida(cliente, id, venda, uid, tenant) {
  return responsavelTransferido(cliente, uid, tenant) && texto(venda?.clientePlataformaId) === tenant &&
    !!vendedorCanonico(venda) && registroDoCliente(venda, id) &&
    !venda.recuperacaoCreditoId;
}

function parcelaTransferida(id, venda, vendaId, parcela) {
  return texto(parcela?.vendaId) === vendaId && texto(parcela?.clientePlataformaId) === texto(venda.clientePlataformaId) &&
    vendedorCanonico(parcela) === vendedorCanonico(venda) && registroDoCliente(parcela, id);
}

function criarConsultaTransferida({ db, functions }) {
  return async (data, ctx) => {
    const erro = (code, msg) => { throw new functions.https.HttpsError(code, msg); };
    const uid = texto(ctx?.auth?.uid);
    if (!uid) erro("unauthenticated", "Sessão não autenticada.");
    if (!Array.isArray(data?.clientesIds) || data.clientesIds.length > 40 ||
        data.clientesIds.some(id => typeof id !== "string" || !id || id.length > 1400 || id.includes("/"))) {
      erro("invalid-argument", "Lista de clientes inválida.");
    }
    return db.runTransaction(async tx => {
      const perfil = (await tx.get(db.collection("usuarios").doc(uid))).data() || {};
      const tenant = texto(perfil.clientePlataformaId);
      if (!tenant || texto(perfil.authUid) !== uid || perfil.acessoLiberado !== true ||
          perfil.ativo === false || perfil.excluido === true || perfil.empresaBloqueada === true ||
          perfil.trocaSenhaObrigatoria === true ||
          ["INATIVO","BLOQUEADO","SUSPENSO"].includes(normalizarStatus(perfil.status)) ||
          ![perfil.tipoUsuario,perfil.cargoChave,perfil.perfil].map(normalizarStatus).includes("VENDEDOR")) {
        erro("permission-denied", "Perfil sem acesso à carteira de cobrança.");
      }
      const clientes = await Promise.all([...new Set(data.clientesIds)].map(id =>
        tx.get(db.collection("clientes_operacionais").doc(id))));
      const grupos = await Promise.all(clientes.map(async snap => {
        const c = snap.data();
        if (!c || !responsavelTransferido(c, uid, tenant)) return [];
        const ids = [...new Set([c.vendaAtivaId,c.ultimaVendaId,c.vendaId].map(texto).filter(id => id && !id.includes("/")))];
        return Promise.all(ids.map(async id => {
          const v = (await tx.get(db.collection("vendas").doc(id))).data();
          if (!v || !vendaTransferida(c,snap.id,v,uid,tenant) || v.ativo === false || v.excluido === true ||
              ["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(normalizarStatus(v.statusVenda || v.status))) return null;
          const p = await tx.get(db.collection("parcelas").where("vendaId", "==", id).limit(121));
          if (p.size > 120) erro("failed-precondition","Contrato excede o limite de parcelas da operação.");
          return { venda: {...v,id}, parcelas: p.docs.filter(d=>parcelaTransferida(snap.id,v,id,d.data())).map(d=>({...d.data(),id:d.id})) };
        }));
      }));
      const itens = grupos.flat().filter(Boolean);
      return { ok:true,vendas:itens.map(item=>item.venda),parcelas:itens.flatMap(item=>item.parcelas) };
    }, {readOnly:true});
  };
}

module.exports = { vendaTransferida, parcelaTransferida, criarConsultaTransferida };
