"use strict";

const { createHash } = require("node:crypto");
const { hojeSP, normalizarStatus, texto } = require("./financial-core");

const STATUS = "EM_RECUPERACAO";
const COL = "recuperacao_credito";
const LIMIT = 120;
const PAGE_SIZE = 24;
const SEARCH_WINDOW = 72;
const normalizedSearch = value => texto(value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const id = val => typeof val === "string" && val.length <= 128 && /^[A-Za-z0-9_-]+$/.test(val) ? val : "";
const tenantOf = data => texto(data?.clientePlataformaId);
const pending = d => d.ativo !== false && d.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(normalizarStatus(d.statusParcela || d.status));
const activeSale = d => d.ativo !== false && d.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO","QUITADO","QUITADA","INATIVA","INATIVO",STATUS].includes(normalizarStatus(d.statusVenda || d.status));

function criarRecuperacaoCredito({ db, functions, admin, diaAtual = hojeSP }) {
  const fail = (code, detail) => { throw new functions.https.HttpsError(code, detail); };
  const timestamp = () => admin.firestore.FieldValue.serverTimestamp();
  function authorized(profile, uid) {
    const role = [profile.cargoChave, profile.tipoUsuario, profile.perfil, profile.cargoNome, profile.cargo].map(v=>normalizarStatus(v).replace(/\s+/g,"_")).find(r=>["MASTER_LOCAL","GERENTE","SUPERVISOR","FINANCEIRO","ADMINISTRATIVO","AUDITOR","VENDEDOR","MASTER_GLOBAL","USUARIO_INTEGRO","CAPTADOR"].includes(r));
    if (role !== "MASTER_LOCAL" || profile.authUid !== uid || profile.acessoLiberado !== true ||
        profile.ativo === false || profile.excluido === true || profile.empresaBloqueada === true ||
        ["BLOQUEADO","INATIVO","SUSPENSO"].includes(normalizarStatus(profile.status)) || !id(tenantOf(profile))) {
      fail("permission-denied", "Recuperação de Crédito disponível somente para o Master Local nesta etapa.");
    }
    return { uid, tenant: tenantOf(profile) };
  }
  function amount(value, label) {
    if (!Number.isSafeInteger(value) || value < 0) fail("failed-precondition", label+" não tem valor em centavos comprovado.");
    return value;
  }
  const keyFor = (tenant, clientId) => createHash("sha256").update(JSON.stringify([tenant,clientId])).digest("hex");
  const publicCase = (docId, item) => ({
    id:docId, clienteId:item.clienteId, clienteNome:item.clienteNome, vendedorNome:item.vendedorNome, equipeNome:item.equipeNome || "",
    saldoDevedorCentavos:item.saldoDevedorCentavos, parcelasVencidas:item.parcelasVencidas,
    status:item.status, diaEncaminhamento:item.diaEncaminhamento, motivo:item.motivo
  });

  async function executar(data, ctx) {
    const uid = id(ctx?.auth?.uid);
    if (!uid) fail("unauthenticated","Entre novamente no Íntegro.");
    const profile = db.collection("usuarios").doc(uid);
    if (data?.acao === "CANDIDATOS") {
      const actor=authorized((await profile.get()).data()||{},uid);
      const after=data.cursor ? id(data.cursor) : "";
      if(data.cursor && !after)fail("invalid-argument","Página inválida.");
      let q=db.collection("clientes_operacionais").where("clientePlataformaId","==",actor.tenant)
        .where("statusCliente","==","INADIMPLENTE").orderBy(admin.firestore.FieldPath.documentId());
      if(after)q=q.startAfter(after);
      const result=await q.limit(61).get(), first=result.docs.slice(0,60);
      return { itens:first.map(d=>({ ...d.data(), id:d.id })).filter(c=>!c.recuperacaoCreditoId &&
        c.ativo!==false && c.excluido!==true && Number.isSafeInteger(c.saldoDevedorCentavos) && c.saldoDevedorCentavos>0)
        .map(c=>({id:c.id,nome:texto(c.nome||c.nomeCompleto||c.apelido),saldoDevedorCentavos:c.saldoDevedorCentavos})),
        cursor:result.docs.length>60 ? first.at(-1).id : "" };
    }
    if (data?.acao === "RESUMO" || data?.acao === "LISTAR") {
      const actor = authorized((await profile.get()).data()||{},uid);
      const cases = db.collection(COL).where("clientePlataformaId","==",actor.tenant);
      if (data.acao === "RESUMO") {
        const { count, sum } = admin.firestore.AggregateField;
        const summary = (await cases.orderBy("saldoDevedorCentavos").aggregate({
          clientes:count(), saldoCentavos:sum("saldoDevedorCentavos")
        }).get()).data();
        return { clientes:amount(summary.clientes,"Quantidade"), saldoCentavos:amount(summary.saldoCentavos,"Saldo da fila"),
          propostas:null, efetivados:null };
      }
      const after = data.cursor ? id(data.cursor) : "";
      const busca = data.busca ?? "";
      const minimo = data.minimoCentavos ?? 0;
      const parcelas = data.minimoParcelas ?? 0;
      if ((data.cursor && !after) || typeof busca!=="string" || busca.length>100 ||
          !Number.isSafeInteger(minimo) || minimo<0 || !Number.isSafeInteger(parcelas) || parcelas<0 || parcelas>LIMIT)
        fail("invalid-argument","Confira a busca, os filtros e a página.");
      const term=normalizedSearch(busca);
      const filtered=Boolean(term || minimo || parcelas);
      const windowSize=filtered ? SEARCH_WINDOW : PAGE_SIZE;
      let q=cases.orderBy(admin.firestore.FieldPath.documentId());
      if (after) q=q.startAfter(after);
      const result=await q.limit(windowSize+1).get();
      const items=[];
      let consumed=0;
      for (const entry of result.docs.slice(0,windowSize)) {
        consumed++;
        const item=entry.data();
        if (term&&!normalizedSearch(item.clienteNome).includes(term)) continue;
        if (minimo&&item.saldoDevedorCentavos<minimo) continue;
        if (parcelas&&item.parcelasVencidas<parcelas) continue;
        items.push({entry,item});
        if (items.length===PAGE_SIZE) break;
      }
      // Enriquecer somente os casos retornados e nunca revelar origens de outra empresa.
      const names=new Map();
      const lookup=(collection,key)=>{
        const uid=id(key);
        if(!uid)return Promise.resolve("");
        const memo=collection+":"+uid;
        if(!names.has(memo)) names.set(memo,db.collection(collection).doc(uid).get().then(snapshot=>{
          const origin=snapshot.data();
          return tenantOf(origin)===actor.tenant ? texto(origin.nome||origin.nomeCompleto||origin.nomeEquipe).slice(0,150) : "";
        }));
        return names.get(memo);
      };
      const itens=await Promise.all(items.map(async ({entry,item})=>{
        const [equipeNome,vendedorNome]=await Promise.all([
          item.equipeNome || lookup("equipes",item.equipeOrigemId),
          item.vendedorNome || lookup("usuarios",item.vendedorOrigemAuthUid)
        ]);
        return publicCase(entry.id,{...item,equipeNome,vendedorNome});
      }));
      return { itens, cursor:consumed && result.docs.length>consumed ? result.docs[consumed-1].id : "" };
    }
    if (data?.acao !== "ENCAMINHAR" || !id(data.clienteId) || typeof data.motivo !== "string" ||
        data.motivo.trim().length < 3 || data.motivo.trim().length > 500) fail("invalid-argument","Informe o cliente e um motivo de 3 a 500 caracteres.");
    if (!Number.isSafeInteger(data.saldoEsperadoCentavos) || data.saldoEsperadoCentavos<=0) fail("invalid-argument","Confira primeiro o saldo em aberto do cliente.");
    const clientId = id(data.clienteId);
    const vendaEsperadaId = data.vendaEsperadaId == null ? "" : id(data.vendaEsperadaId);
    if (data.vendaEsperadaId != null && !vendaEsperadaId) fail("invalid-argument","Venda de origem inválida.");
    return db.runTransaction(async tx => {
      const actor = authorized((await tx.get(profile)).data() || {},uid);
      const clientRef = db.collection("clientes_operacionais").doc(clientId);
      const caseId = keyFor(actor.tenant,clientId), caseRef = db.collection(COL).doc(caseId);
      const [clientDoc, stored] = await Promise.all([tx.get(clientRef),tx.get(caseRef)]);
      const client = clientDoc.data();
      if (!client || tenantOf(client) !== actor.tenant) fail("not-found","Cliente não encontrado nesta empresa.");
      if (stored.exists) {
        const item=stored.data();
        if (vendaEsperadaId && item.vendaId!==vendaEsperadaId) fail("failed-precondition","Esta venda não corresponde ao caso na fila.");
        if(tenantOf(item)!==actor.tenant || client.recuperacaoCreditoId!==caseId) fail("failed-precondition","Encaminhamento inconsistente. Nenhum registro foi alterado.");
        return { ...publicCase(caseId,item), repetido:true };
      }
      if (client.ativo === false || client.excluido === true || client.recuperacaoCreditoId ||
          (client.clienteLegadoId && client.clienteLegadoId!==clientId) ||
          (client.clienteOperacionalId && client.clienteOperacionalId!==clientId)) fail("failed-precondition","Cliente inativo, legado ou já encaminhado. Nada foi alterado.");
      const sales = db.collection("vendas").where("clientePlataformaId","==",actor.tenant);
      const matches = await Promise.all(["clienteOperacionalId","clienteId"].map(field=>tx.get(sales.where(field,"==",clientId).limit(LIMIT+1))));
      if (matches.some(s=>s.docs.length>LIMIT)) fail("failed-precondition","Histórico excede o limite do encaminhamento individual.");
      const all = new Map(matches.flatMap(s=>s.docs.map(d=>[d.id,d])));
      const candidates = [...all.values()].filter(d=>activeSale(d.data()));
      if (candidates.length !== 1) fail("failed-precondition","O envio exige exatamente uma venda ativa; revise contratos simultâneos antes de encaminhar.");
      const vendaDoc = candidates[0], venda = vendaDoc.data();
      if (vendaEsperadaId && vendaDoc.id!==vendaEsperadaId) fail("failed-precondition","A venda ativa mudou. Atualize Vendas antes de encaminhar.");
      if (venda.recuperacaoCreditoId || [venda.clienteOperacionalId,venda.clienteId].some(v=>v && v!==clientId))
        fail("failed-precondition","A venda não está vinculada de forma inequívoca ao cliente.");
      const seller = id(venda.vendedorAuthUid || venda.vendedorUid || venda.vendedorId);
      if (!seller || [client.vendedorAuthUid,client.vendedorUid,client.vendedorId,client.responsavelAuthUid,client.responsavelId].filter(Boolean).some(owner=>owner!==seller))
        fail("failed-precondition","Os vínculos do vendedor não conferem; nenhum responsável foi alterado.");
      const total = amount(venda.saldoDevedorCentavos,"Saldo da venda");
      if (!total || total !== amount(client.saldoDevedorCentavos,"Saldo do cliente") || total!==data.saldoEsperadoCentavos)
        fail("failed-precondition","O saldo mudou ou não confere. Atualize a lista e revise antes de encaminhar.");
      const parcelas = await tx.get(db.collection("parcelas").where("vendaId","==",vendaDoc.id).limit(LIMIT+1));
      if (!parcelas.docs.length || parcelas.docs.length>LIMIT) fail("failed-precondition","A venda não tem parcelas verificáveis no limite do envio.");
      let restante=0, vencidas=0;
      const hoje=diaAtual();
      for (const item of parcelas.docs) {
        const p=item.data();
        if (tenantOf(p)!==actor.tenant || [p.clienteOperacionalId,p.clienteId].some(v=>v&&v!==clientId))
          fail("failed-precondition","As parcelas não conferem com o cliente.");
        if(!pending(p))continue;
        const valor=amount(p.valorParcelaCentavos ?? p.valorCentavos,"Valor da parcela");
        const pago=amount(p.valorPagoCentavos ?? p.totalPagoCentavos ?? 0,"Pagamento da parcela");
        if(pago>valor)fail("failed-precondition","Parcela inconsistente, sem alterações.");
        const saldo=valor-pago;
        const vence=texto(p.vencimento||p.dataVencimento).slice(0,10);
        if(saldo && !/^\d{4}-\d{2}-\d{2}$/.test(vence))fail("failed-precondition","Parcela sem vencimento verificável.");
        restante+=saldo;
        if(saldo && vence<hoje)vencidas++;
      }
      if (!vencidas || restante!==total) fail("failed-precondition","Não há parcela vencida ou o saldo das parcelas não confere.");
      const motivo = data.motivo.trim();
      const item = {clientePlataformaId:actor.tenant,clienteId:clientId,vendaId:vendaDoc.id,
        clienteNome:texto(client.nome || client.nomeCompleto || venda.clienteNome).slice(0,180),
        vendedorNome:texto(venda.vendedorNome || client.vendedorNome).slice(0,150),
        equipeNome:texto(venda.equipeNome || client.equipeNome).slice(0,150),
        vendedorOrigemAuthUid:seller,equipeOrigemId:texto(venda.equipeId || client.equipeId),
        saldoDevedorCentavos:total,parcelasVencidas:vencidas,status:"A_NEGOCIAR",motivo,
        diaEncaminhamento:hoje,encaminhadoPorAuthUid:uid,criadoEm:timestamp()};
      tx.create(caseRef,item);
      tx.update(vendaDoc.ref,{ativo:false,status:STATUS,statusVenda:STATUS,recuperacaoCreditoId:caseId,atualizadoEm:timestamp()});
      tx.update(clientRef,{recuperacaoCreditoId:caseId,statusAtendimento:STATUS,statusCliente:"INADIMPLENTE",status:"INADIMPLENTE",
        possuiVendaAtiva:false,vendaAtivaId:null,vendedorAuthUid:"",vendedorUid:"",vendedorId:"",
        responsavelAuthUid:"",responsavelId:"",usuarioId:"",transferidoParaAuthUid:"",vendedorNome:"",responsavelNome:"",equipeId:"",atualizadoEm:timestamp()});
      return {...publicCase(caseId,item),repetido:false};
    });
  }
  return { executar };
}
module.exports = { criarRecuperacaoCredito };
