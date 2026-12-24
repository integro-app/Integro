"use strict";

const { createHash } = require("node:crypto");
const { hojeSP, normalizarStatus, texto } = require("./financial-core");

const { criarParcelasRecuperacao } = require("./recovery-installments");
const { criarRecebimentosRecuperacao } = require("./recovery-receipts");
const { buildNotification } = require("./notification-core");
const REMINDERS = [
  { key:"promessa", field:"lembretePromessaDia", title:"Promessa de pagamento" },
  { key:"acordo", field:"lembreteAcordoDia", title:"Vencimento de acordo" }
];
const dayIsValid = value => {
  if (typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+"T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10)===value;
};

const STATUS = "EM_RECUPERACAO";
const COL = "recuperacao_credito";
const LIMIT = 120;
const PAGE_SIZE = 24;
const SEARCH_WINDOW = 72;
const normalizedSearch = value => texto(value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const id = val => typeof val === "string" && val.length <= 128 && /^[A-Za-z0-9_-]+$/.test(val) ? val : "";
// O ID da venda concatena empresa, caixa, cliente e operação. Validar o
// segmento inteiro, sem truncar ou normalizar, pois ele trava a venda selecionada.
const idVenda = val => typeof val === "string" && val.length > 0 && val.length <= 1400 &&
  val === val.trim() && !val.includes("/") && val !== "." && val !== ".." &&
  Buffer.byteLength(val, "utf8") <= 1500 ? val : "";
const tenantOf = data => texto(data?.clientePlataformaId);
const pending = d => d.ativo !== false && d.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(normalizarStatus(d.statusParcela || d.status));
const activeSale = d => d.ativo !== false && d.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO","QUITADO","QUITADA","INATIVA","INATIVO",STATUS].includes(normalizarStatus(d.statusVenda || d.status));

function criarRecuperacaoCredito({ db, functions, admin, diaAtual = hojeSP }) {
  const fail = (code, detail) => { throw new functions.https.HttpsError(code, detail); };
  const timestamp = () => admin.firestore.FieldValue.serverTimestamp();
  const recebimentos=criarRecebimentosRecuperacao({db,fail,timestamp,diaAtual});
  function isAuthorized(profile, uid) {
    const role = [profile.cargoChave, profile.tipoUsuario, profile.perfil, profile.cargoNome, profile.cargo].map(v=>normalizarStatus(v).replace(/\s+/g,"_")).find(r=>["MASTER_LOCAL","GERENTE","SUPERVISOR","FINANCEIRO","ADMINISTRATIVO","AUDITOR","VENDEDOR","MASTER_GLOBAL","USUARIO_INTEGRO","CAPTADOR"].includes(r));
    return role === "MASTER_LOCAL" && profile.authUid === uid && profile.acessoLiberado === true &&
      profile.ativo !== false && profile.excluido !== true && profile.empresaBloqueada !== true &&
      !["BLOQUEADO","INATIVO","SUSPENSO"].includes(normalizarStatus(profile.status)) && Boolean(id(tenantOf(profile)));
  }
  function authorized(profile,uid) {
    if (!isAuthorized(profile,uid)) fail("permission-denied", "Recuperação de Crédito disponível somente para o Master Local nesta etapa.");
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
    saldoAcordoCentavos:item.saldoAcordoCentavos??null, recebidoCentavos:item.recebidoCentavos??0,
    status:item.status, diaEncaminhamento:item.diaEncaminhamento, motivo:item.motivo,
    proposta:item.propostaPendente===true && item.proposta ? {dia:item.proposta.dia,
      valorCentavos:item.proposta.valorCentavos,condicoes:item.proposta.condicoes,versao:item.proposta.versao,quantidade:item.proposta.quantidade??1,frequencia:item.proposta.frequencia??"UNICA"} : null,
    propostaVersao:item.proposta?.versao ?? 0,
    promessa:item.promessa ? {dia:item.promessa.dia, observacao:item.promessa.observacao, versao:item.promessa.versao} : null,
    acordo:item.acordo ? {dia:item.acordo.dia, valorCentavos:item.acordo.valorCentavos, condicoes:item.acordo.condicoes,quantidade:item.acordo.quantidade??null,frequencia:item.acordo.frequencia??null} : null
  });

  function caseData(snap,actor) {
    const item=snap.data();
    if (!item || tenantOf(item)!==actor.tenant || !id(item.clienteId)) fail("not-found","Caso não encontrado nesta empresa.");
    return item;
  }

  async function caseAction(data,uid,profile) {
    const caseId=id(data.casoId);
    if (!caseId) fail("invalid-argument","Caso inválido.");
    const ref=db.collection(COL).doc(caseId);
    return db.runTransaction(async tx=>{
      const actor=authorized((await tx.get(profile)).data()||{},uid);
      const item=caseData(await tx.get(ref),actor);
      const client=(await tx.get(db.collection("clientes_operacionais").doc(item.clienteId))).data();
      if (!client || tenantOf(client)!==actor.tenant || client.recuperacaoCreditoId!==caseId || client.excluido===true)
        fail("failed-precondition","O vínculo com o cadastro do cliente mudou.");
      if (data.acao==="DETALHE") {
        const scoreRaw=client.score ?? client.scoreAtual;
        const score=(typeof scoreRaw==="number" || (typeof scoreRaw==="string" && scoreRaw.trim()))?Number(scoreRaw):NaN;
        return {caso:publicCase(caseId,item),cliente:{
          nome:texto(client.nome||client.nomeCompleto||client.razaoSocial||item.clienteNome).slice(0,180),
          telefone:texto(client.telefonePrincipal||client.telefone||client.celular||client.whatsapp||
            client.telefones?.[0]?.numero).slice(0,50),email:texto(client.email||client.emailPrincipal).slice(0,180),
          score:Number.isFinite(score)?Math.max(0,Math.min(100,score)):null
        },parcelas:Array.isArray(item.parcelasAcordo)?item.parcelasAcordo:[],hoje:diaAtual(),...await recebimentos.details(tx,ref,actor.tenant,data.recebimentosCursor)};
      }
      if(["REGISTRAR_RECEBIMENTO","ESTORNAR_RECEBIMENTO"].includes(data.acao))return recebimentos.executar({tx,ref,item,actor,data,publicCase});
      if(data.acao==="CADASTRAR_CRONOGRAMA"){
        const original=item.acordo, saldo=amount(item.saldoDevedorCentavos,"Saldo do caso");
        if(!original || item.status!=="ACORDO_FORMALIZADO" || data.confirmo!==true || !saldo)
          fail("failed-precondition","Confirme os termos do acordo original.");
        if(Array.isArray(item.parcelasAcordo)&&item.parcelasAcordo.length){
          if(original.quantidade===data.quantidade&&original.frequencia===data.frequencia)return publicCase(caseId,item);
          fail("already-exists","O acordo já tem cronograma.");
        }
        if(!Number.isSafeInteger(original.valorCentavos)||original.valorCentavos>saldo)
          fail("failed-precondition","O valor do acordo antigo não confere com o saldo do caso.");
        let plano;
        try{plano=criarParcelasRecuperacao({dia:original.dia,valorCentavos:original.valorCentavos,quantidade:data.quantidade,frequencia:data.frequencia});}
        catch(error){fail("invalid-argument",error.message);}
        const patch={acordo:{...original,quantidade:data.quantidade,frequencia:data.frequencia},parcelasAcordo:plano,
          saldoOriginalCentavos:saldo,saldoAcordoCentavos:original.valorCentavos,recebidoCentavos:0,
          lembreteAcordoDia:plano.find(p=>p.dia>=diaAtual())?.dia??null,atualizadoEm:timestamp()};
        tx.create(ref.collection("eventos").doc("cronograma"),{acao:data.acao,clientePlataformaId:actor.tenant,
          autorAuthUid:uid,registradoEm:timestamp(),quantidade:data.quantidade,frequencia:data.frequencia});
        tx.update(ref,patch);
        return publicCase(caseId,{...item,...patch});
      }
      const isAgreement=data.acao==="FORMALIZAR_ACORDO";
      const isOffer=data.acao==="REGISTRAR_PROPOSTA";
      const cancelling=data.acao==="RETIRAR_PROPOSTA";
      const usingTerms=isAgreement||isOffer;
      const hoje=diaAtual(), saldo=amount(item.saldoDevedorCentavos,"Saldo do caso");
      const proposal=item.proposta, proposalVersion=proposal?.versao??0;
      const notes=usingTerms?data.condicoes:(data.observacao??"");
      if(typeof notes!=="string" || notes.trim().length>500 || ((usingTerms||cancelling)&&notes.trim().length<3))
        fail("invalid-argument",usingTerms||cancelling?"Informe um texto de 3 a 500 caracteres.":"A observação deve ter até 500 caracteres.");
      const observation=notes.trim();
      const quantidade=data.quantidade??1, frequencia=data.frequencia??"UNICA";
      const sameTerms=entry=>entry?.dia===data.dia && entry.valorCentavos===data.valorCentavos && entry.condicoes===observation &&
        (entry.quantidade??1)===quantidade && (entry.frequencia??"UNICA")===frequencia;
      if(isAgreement && item.acordo) {
        if(sameTerms(item.acordo))return publicCase(caseId,item);
        fail("already-exists","Já existe um acordo formalizado neste caso.");
      }
      if (!["A_NEGOCIAR","ACORDO_FORMALIZADO"].includes(item.status) || !saldo)
        fail("failed-precondition","Este caso não está aberto para negociação.");
      if ((isOffer||cancelling) && item.acordo)
        fail("failed-precondition","O acordo foi formalizado. A proposta não pode ser alterada.");
      if (isOffer && item.propostaPendente===true && sameTerms(proposal))return publicCase(caseId,item);
      if (cancelling && item.propostaPendente===false && proposal?.retiradaObservacao===observation &&
          data.versaoPropostaEsperada===proposalVersion-1)return publicCase(caseId,item);
      if ((isOffer||cancelling||(isAgreement&&proposal)) &&
          (!Number.isSafeInteger(data.versaoPropostaEsperada)||data.versaoPropostaEsperada!==proposalVersion))
        fail("failed-precondition","A proposta mudou. Reabra o caso e confira as condições.");
      if (!cancelling && (!dayIsValid(data.dia) || data.dia<hoje))
        fail("invalid-argument","Informe uma data válida, a partir de hoje.");
      if (usingTerms && (!Number.isSafeInteger(data.valorCentavos)||data.valorCentavos<1||data.valorCentavos>saldo))
        fail("invalid-argument","Informe um valor maior que zero e até o saldo em aberto.");
      let plano;
      if(usingTerms){
        try{plano=criarParcelasRecuperacao({dia:data.dia,valorCentavos:data.valorCentavos,quantidade,frequencia});}
        catch(error){fail("invalid-argument",error.message);}
      }
      const base={dia:data.dia,registradoPorAuthUid:uid,registradoEm:timestamp()};
      let patch,eventId,eventFields;
      if (cancelling) {
        if(item.propostaPendente!==true||!proposal)fail("failed-precondition","Não há proposta ativa para retirar.");
        patch={propostaPendente:false,proposta:{...proposal,versao:proposalVersion+1,retiradaObservacao:observation}};
        eventId="proposta-"+patch.proposta.versao;eventFields={observacao:observation};
      } else if (isOffer) {
        patch={propostaPendente:true,proposta:{...base,valorCentavos:data.valorCentavos,condicoes:observation,quantidade,frequencia,versao:proposalVersion+1}};
        eventId="proposta-"+patch.proposta.versao;eventFields={proposta:patch.proposta};
      } else if(isAgreement) {
        if(item.propostaPendente===true && !sameTerms(proposal))
          fail("failed-precondition","Revise a proposta antes de formalizar condições diferentes.");
        // Cria somente o cronograma de Recuperação; não toca nas parcelas da venda nem no caixa.
        patch={status:"ACORDO_FORMALIZADO",acordo:{...base,valorCentavos:data.valorCentavos,condicoes:observation,quantidade,frequencia,
          ...(item.propostaPendente===true?{propostaVersao:proposalVersion}:{})},propostaPendente:false,parcelasAcordo:plano,saldoOriginalCentavos:saldo,saldoAcordoCentavos:data.valorCentavos,recebidoCentavos:0,lembreteAcordoDia:data.dia};
        eventId="acordo";eventFields={acordo:patch.acordo};
      } else {
        const previous=item.promessa;
        if (previous?.dia===data.dia && previous.observacao===observation) return publicCase(caseId,item);
        const version=previous?.versao ?? 0;
        if (data.versaoEsperada!==version) fail("failed-precondition","A promessa mudou. Reabra o caso para conferir a data.");
        patch={promessa:{...base,observacao:observation,versao:version+1},
          lembretePromessaDia:previous?.dia===data.dia?item.lembretePromessaDia??null:data.dia};
        eventId="promessa-"+patch.promessa.versao;eventFields={promessa:patch.promessa};
      }
      tx.create(ref.collection("eventos").doc(eventId),{
        acao:data.acao,clientePlataformaId:actor.tenant,autorAuthUid:uid,
        registradoEm:timestamp(),...eventFields
      });
      tx.update(ref,{...patch,atualizadoEm:timestamp()});
      return publicCase(caseId,{...item,...patch});
    });
  }

  async function processarLembretes(writeDb=db) {
    const today=diaAtual();
    let enviados=0;
    for(const {key,field,title} of REMINDERS) {
      // Limita o trabalho por execução. Só ficam na consulta datas pendentes.
      const pending=await writeDb.collection(COL).where(field,">=","0001-01-01").where(field,"<=",today).limit(200).get();
      for(let i=0;i<pending.docs.length;i+=10) {
        const results=await Promise.all(pending.docs.slice(i,i+10).map(doc=>writeDb.runTransaction(async tx=>{
          const current=(await tx.get(doc.ref)).data();
          const due=current?.[field], entry=current?.[key];
          if(!dayIsValid(due)||due>today)return false;
          const uid=id(entry?.registradoPorAuthUid), tenant=id(tenantOf(current));
          const schedule=key==="acordo" && Array.isArray(current?.parcelasAcordo)?current.parcelasAcordo:null;
          const installment=schedule?.find(p=>p.dia===due && p.pagoCentavos<p.valorCentavos);
          const nextDue=schedule?.find(p=>p.dia>due && p.pagoCentavos<p.valorCentavos)?.dia??null;
          if(schedule && !installment){tx.update(doc.ref,{[field]:nextDue});return false;}
          if(!uid||!tenant||(!schedule&&entry?.dia!==due)||!["A_NEGOCIAR","ACORDO_FORMALIZADO"].includes(current.status)||
             !Number.isSafeInteger(current.saldoDevedorCentavos)||current.saldoDevedorCentavos<=0){
            tx.update(doc.ref,{[field]:null});return false;
          }
          const user=(await tx.get(writeDb.collection("usuarios").doc(uid))).data()||{};
          if (!isAuthorized(user,uid)||tenantOf(user)!==tenant){
            tx.update(doc.ref,{[field]:null});return false;
          }
          const eventId="RECUPERACAO:"+doc.id+":"+key+":"+due+":"+(entry.versao??1);
          const payload=buildNotification({
            destinatarioAuthUid:uid,tenantId:tenant,eventoId:eventId,tipo:"RECUPERACAO_LEMBRETE",
            categoria:"RECUPERACAO_CREDITO",titulo:title,
            mensagem:(due===today?"A data combinada é hoje.":"A data combinada passou: "+due.split("-").reverse().join("/")+".")+
              (installment?" Parcela "+installment.numero+" de "+schedule.length+".":"")+" Abra a Recuperação de Crédito para conferir o caso.",
            origemModulo:"RECUPERACAO_CREDITO",origemTipo:"RECUPERACAO_CREDITO",origemId:doc.id,
            entidadeTipo:"RECUPERACAO_CREDITO",entidadeId:doc.id,
            rota:{tela:"clientes",modulo:"RECUPERACAO_CREDITO",acao:"ABRIR_CASO_RECUPERACAO",entidadeId:doc.id,aba:key},
            criadoPorAuthUid:"SISTEMA",criadoPorNome:"ÍNTEGRO"
          },timestamp);
          const target=writeDb.collection("notificacoes").doc(payload.id);
          const existing=await tx.get(target);
          if (existing.exists && (existing.data().idempotencyKey!==payload.data.idempotencyKey ||
              tenantOf(existing.data())!==tenant || existing.data().destinatarioAuthUid!==uid))
            throw new Error("Conflito no identificador do lembrete.");
          if(!existing.exists)tx.create(target,payload.data);
          tx.update(doc.ref,{[field]:nextDue});
          return !existing.exists;
        })));
        enviados+=results.filter(Boolean).length;
      }
    }
    return {enviados};
  }

  async function executar(data, ctx) {
    const uid = id(ctx?.auth?.uid);
    if (!uid) fail("unauthenticated","Entre novamente no Íntegro.");
    const profile = db.collection("usuarios").doc(uid);
    if (["DETALHE","FORMALIZAR_ACORDO","REGISTRAR_PROMESSA","REGISTRAR_PROPOSTA","RETIRAR_PROPOSTA","REGISTRAR_RECEBIMENTO","ESTORNAR_RECEBIMENTO","CADASTRAR_CRONOGRAMA"].includes(data?.acao)) return caseAction(data,uid,profile);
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
    // Consulta analítica somente leitura. A data é a do encaminhamento, não
    // a do caixa da venda original; nunca atribuir a transferência a um pagamento.
    if (data?.acao === "JORNADA_EQUIPE") {
      const actor=authorized((await profile.get()).data()||{},uid);
      const equipe=id(data.equipeId), dia=data.dia;
      if(!equipe||!dayIsValid(dia))fail("invalid-argument","Informe equipe e data válidas.");
      const result=await db.collection(COL).where("clientePlataformaId","==",actor.tenant)
        .where("equipeOrigemId","==",equipe).where("diaEncaminhamento","==",dia).limit(1001).get();
      if(result.size>1000)fail("failed-precondition","A jornada excede o limite de consulta.");
      return {itens:result.docs.map(doc=>{
        const item=doc.data();
        return {id:doc.id,clienteNome:texto(item.clienteNome),vendedorNome:texto(item.vendedorNome),
          vendedorOrigemAuthUid:item.vendedorOrigemAuthUid||"",vendaId:item.vendaId,
          valorEncaminhadoCentavos:amount(item.saldoOriginalCentavos??item.saldoDevedorCentavos,"Valor encaminhado"),
          saldoAtualCentavos:amount(item.saldoDevedorCentavos,"Saldo atual"),status:item.status};
      })};
    }
    if (data?.acao === "RESUMO" || data?.acao === "LISTAR") {
      const actor = authorized((await profile.get()).data()||{},uid);
      const cases = db.collection(COL).where("clientePlataformaId","==",actor.tenant);
      if (data.acao === "RESUMO") {
        const { count, sum } = admin.firestore.AggregateField;
        const [queue, agreements, proposals, caixasRecuperacao] = await Promise.all([
          cases.where("saldoDevedorCentavos",">",0).orderBy("saldoDevedorCentavos").aggregate({clientes:count(),saldoCentavos:sum("saldoDevedorCentavos")}).get(),
          cases.where("status","in",["ACORDO_FORMALIZADO","ACORDO_QUITADO"]).count().get(),
          cases.where("propostaPendente","==",true).count().get(), recebimentos.accountBalances(actor.tenant)
        ]);
        const summary=queue.data();
        return { clientes:amount(summary.clientes,"Quantidade"), saldoCentavos:amount(summary.saldoCentavos,"Saldo da fila"),
          propostas:amount(proposals.data().count,"Propostas em aberto"), efetivados:amount(agreements.data().count,"Acordos formalizados"),caixasRecuperacao };
      }
      const after = data.cursor ? id(data.cursor) : "";
      const busca = data.busca ?? "";
      const minimo = data.minimoCentavos ?? 0;
      const parcelas = data.minimoParcelas ?? 0, etapa=data.etapa??"";
      if (!["","A_NEGOCIAR","PROPOSTA","ACORDO","QUITADO"].includes(etapa) || (data.cursor && !after) || typeof busca!=="string" || busca.length>100 ||
          !Number.isSafeInteger(minimo) || minimo<0 || !Number.isSafeInteger(parcelas) || parcelas<0 || parcelas>LIMIT)
        fail("invalid-argument","Confira a busca, os filtros e a página.");
      const term=normalizedSearch(busca);
      const filtered=Boolean(term || minimo || parcelas || etapa);
      const windowSize=filtered ? SEARCH_WINDOW : PAGE_SIZE;
      let q=cases.orderBy(admin.firestore.FieldPath.documentId());
      if (after) q=q.startAfter(after);
      const result=await q.limit(windowSize+1).get();
      const items=[];
      let consumed=0;
      for (const entry of result.docs.slice(0,windowSize)) {
        consumed++;
        const item=entry.data();
        const current=item.status==="ACORDO_QUITADO"?"QUITADO":item.acordo?"ACORDO":item.propostaPendente===true?"PROPOSTA":"A_NEGOCIAR";
        if(etapa&&etapa!==current)continue;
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
    const vendaEsperadaId = data.vendaEsperadaId == null ? "" : idVenda(data.vendaEsperadaId);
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
          (client.clienteOperacionalId && client.clienteOperacionalId!==clientId)) fail("failed-precondition","Cliente inativo, legado ou já encaminhado. Nada foi alterado.");
      // O cadastro seguro cria clientes_operacionais (canônico) e clientes (espelho legado).
      // A referência ao espelho é normal, mas só é aceita se for recíproca e da mesma empresa.
      if (client.clienteLegadoId && client.clienteLegadoId!==clientId) {
        const legadoId = id(client.clienteLegadoId);
        if (!legadoId) fail("failed-precondition","Vínculo legado inválido. Nenhum registro foi alterado.");
        const legado = (await tx.get(db.collection("clientes").doc(legadoId))).data();
        if (!legado || tenantOf(legado)!==actor.tenant || legado.clienteOperacionalId!==clientId ||
            legado.excluido===true || (legado.recuperacaoCreditoId && legado.recuperacaoCreditoId!==caseId))
          fail("failed-precondition","Vínculo legado não confere com a ficha operacional. Nenhum registro foi alterado.");
      }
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
  return { executar, processarLembretes };
}
module.exports = { criarRecuperacaoCredito };
