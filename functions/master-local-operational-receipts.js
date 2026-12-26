"use strict";
const core = require("./financial-core");
const {resolverLancamentoPagamento}=require("./payment-ledger");
const {criarReparoLedgerPagamento}=require("./payment-ledger-repair");
const {createApprovalWorkflow}=require("./operational-approval-transactions");
const {empresaLiberada}=require("./company-access");
const {vendaTransferida,parcelaTransferida}=require("./transferred-collection-scope");
const origem="clientes_master_local";
const norm=core.normalizarStatus, txt=core.texto;
const roles=["MASTER_LOCAL","MASTER_GLOBAL","USUARIO_INTEGRO","VENDEDOR","GERENTE","SUPERVISOR","AUDITOR","FINANCEIRO","ADMINISTRATIVO","CAPTADOR"];
const roleOf=u=>[u?.cargoChave,u?.perfil,u?.tipoUsuario,u?.cargo].map(norm).find(r=>roles.includes(r));
const enabled=(u,uid,role)=>u?.authUid===uid&&roleOf(u)===role&&u.acessoLiberado===true&&
  ![u.tipoUsuario,u.perfil].map(norm).some(r=>["MASTER_GLOBAL","USUARIO_INTEGRO"].includes(r))&&
  u.ativo!==false&&!u.excluido&&!u.trocaSenhaObrigatoria&&!u.empresaBloqueada&&u.acessoEmpresaLiberado!==false&&
  !["BLOQUEADO","INATIVO","SUSPENSO"].includes(norm(u.status))&&
  !["BLOQUEADO","INATIVO","SUSPENSO"].includes(norm(u.clientePlataformaStatus||u.empresaStatus));
const ds=v=>typeof v==="string"&&v===v.trim()&&v.length>0&&!v.includes("/")&&![".",".."].includes(v)&&Buffer.byteLength(v)<=1500;
const inactive=u=>u.ativo===false||u.excluido===true||["INATIVA","INATIVO","CANCELADA","CANCELADO","ESTORNADA","ESTORNADO","EM_RECUPERACAO"].includes(norm(u.statusVenda||u.statusParcela||u.status));
const owner=u=>txt(u?.vendedorAuthUid||u?.vendedorUid||u?.vendedorId);
const cents=(val,min=0)=>Number.isSafeInteger(val)&&val>=min;

function criarRecebimentoMasterLocal({db,functions,admin,diaAtual=core.hojeSP}){
  const fail=(code,msg)=>{throw new functions.https.HttpsError(code,msg);};
  const ref=(col,id)=>db.collection(col).doc(id);
  const ts=()=>admin.firestore.FieldValue.serverTimestamp();
  const tenantOf=d=>txt(d?.clientePlataformaId);
  const approvalWorkflow=createApprovalWorkflow({db,functions,admin});
  const repararLedger=criarReparoLedgerPagamento({db,functions,admin});
  return async (dados,contexto,internal=null)=>{
    const input=dados?.entrada||dados||{};
    if(["CONFERIR_LEDGER","RECONSTRUIR_LEDGER"].includes(input.acao)){
      if(internal)fail("permission-denied","Recomposição de extrato exige autorização direta.");
      return repararLedger(input,contexto);
    }
    const uid=internal?.request.actorUid||contexto?.auth?.uid;
    if(!ds(uid))fail("unauthenticated","Sessão não autenticada.");
    const {acao,clienteId,vendaId,modo,parcelaId="",saldoEsperadoCentavos,caixaEsperadoId,operacaoId}=input;
    if(!["CONSULTAR","RECEBER"].includes(acao)||!ds(vendaId)||!ds(clienteId))fail("invalid-argument","Cliente ou venda inválidos.");
    const revisaoOrigemId=input.revisaoCaixaOrigemId||"";
    if(revisaoOrigemId&&!ds(revisaoOrigemId))fail("invalid-argument","Caixa de origem da revisão inválido.");
    const valorInformado=input.valorCentavos??null;
    const obs=typeof input.observacao==="string"?input.observacao.trim():"";
    if(acao==="RECEBER"&&(!/^[0-9a-f-]{36}$/i.test(operacaoId||"")||!ds(caixaEsperadoId)||!cents(saldoEsperadoCentavos,1)||
       !["PARCELA","VALOR","TOTAL"].includes(modo)|| (modo==="PARCELA"?!ds(parcelaId):parcelaId!=="")||
       (modo==="VALOR"?!cents(valorInformado,1):valorInformado!==null)||obs.length>500||
       (revisaoOrigemId&&!obs)||Object.hasOwn(input,"caixaId")||Object.hasOwn(input,"vendedorId")||Object.hasOwn(input,"vendedorAuthUid"))){
      fail("invalid-argument","Confira a forma e o valor do recebimento.");
    }
    const run=internal?fn=>fn(internal.tx):fn=>db.runTransaction(fn);
    return run(async tx=>{
      const operator=(await tx.get(ref("usuarios",uid))).data();
      const tenant=tenantOf(operator);
      const role=roleOf(operator);
      const gestorRevisao=revisaoOrigemId&&["MASTER_LOCAL","GERENTE","SUPERVISOR"].includes(role)&&enabled(operator,uid,role);
      if((!gestorRevisao&&!enabled(operator,uid,"MASTER_LOCAL"))||!ds(tenant))fail("permission-denied","Disponível para Master Local ou gestor autorizado em revisão.");
      if(gestorRevisao&&[operator.permissoesCargo,operator.permissoes,operator.permissoesUsuario].filter(Boolean).some(p=>
        p.caixas===false||p["caixas.revisar"]===false||p["caixas.reabrir"]===false||p.caixas?.ver===false||p.caixas?.revisar===false||p.caixas?.reabrir===false||p.caixas?.podeReabrirCaixa===false||p.financeiro?.podeReabrirCaixa===false))
        fail("permission-denied","Permissão de revisão revogada.");
      for(const r of await Promise.all(["clientes_integro","clientes_plataforma"].map(col=>tx.get(ref(col,tenant))))){
        if(r.exists&&!empresaLiberada(r.data()))fail("permission-denied","Empresa sem acesso operacional.");
      }
      const receipt=acao==="RECEBER"?ref("logs","recebimento_ml_"+uid+"_"+operacaoId):null;
      const assinatura=acao==="RECEBER"?JSON.stringify([clienteId,vendaId,modo,parcelaId,valorInformado,saldoEsperadoCentavos,caixaEsperadoId,obs,...(revisaoOrigemId?[revisaoOrigemId]:[])]):"";
      if(receipt){
        const prev=await tx.get(receipt);
        if(prev.exists){
          if(internal)fail("failed-precondition","Recebimento original já registrado.");
          const p=prev.data();
          if(p.clientePlataformaId!==tenant||p.usuarioAuthUid!==uid||p.assinatura!==assinatura||!p.resultado)fail("already-exists","Operação já registrada com outros dados.");
          return {...p.resultado,repetido:true};
        }
      }
      const clientRef=ref("clientes_operacionais",clienteId),saleRef=ref("vendas",vendaId);
      const [c,v]=await Promise.all([tx.get(clientRef),tx.get(saleRef)]);
      const client=c.data(),sale=v.data();
      if(tenantOf(client)!==tenant||tenantOf(sale)!==tenant)fail("not-found","Venda ou cliente não encontrado nesta empresa.");
      if(inactive(client)||inactive(sale)||client.recuperacaoCreditoId||sale.recuperacaoCreditoId||
         [client.clienteOperacionalId,client.clienteLegadoId,sale.clienteOperacionalId,sale.clienteId].some(k=>k&&k!==clienteId)||
         (sale.clienteOperacionalId||sale.clienteId)!==clienteId||
         (client.vendaAtivaId&&client.vendaAtivaId!==vendaId)){
        fail("failed-precondition","A venda não está ativa para recebimento deste cliente.");
      }
      const sales=db.collection("vendas").where("clientePlataformaId","==",tenant);
      const linked=await Promise.all(["clienteOperacionalId","clienteId"].map(field=>tx.get(sales.where(field,"==",clienteId).limit(121))));
      const active=new Set(linked.flatMap(q=>q.docs.filter(d=>{
        const row=d.data();
        return !inactive(row)&&!row.recuperacaoCreditoId&&!["QUITADO","QUITADA"].includes(norm(row.statusVenda||row.status));
      }).map(d=>d.id)));
      if(linked.some(q=>q.size>120)||active.size!==1||!active.has(vendaId)){
        fail("failed-precondition","Não há uma única venda ativa para este cliente.");
      }
      const balance=sale.saldoDevedorCentavos, paid=sale.totalPagoCentavos??0, vendedor=owner(client);
      if(!cents(balance,1)||balance!==client.saldoDevedorCentavos||!cents(paid)||!ds(vendedor))fail("failed-precondition","Saldo ou vendedor sem vínculo confirmado.");
      const transferred=vendaTransferida(client,clienteId,sale,vendedor,tenant);
      if(owner(sale)!==vendedor&&!transferred)fail("failed-precondition","Venda não pertence à carteira atual.");
      const seller=(await tx.get(ref("usuarios",vendedor))).data();
      const dia=diaAtual();
      let revisao=null;
      if(revisaoOrigemId){
        const historico=await tx.get(ref("caixas",revisaoOrigemId)), original=historico.data();
        const equipe=txt(seller?.equipeId);
        const originalDay=txt(original?.dataOperacional||original?.dataCaixa).slice(0,10);
        if(!enabled(seller,vendedor,"VENDEDOR")||tenantOf(seller)!==tenant||seller.revisaoCaixaId!==revisaoOrigemId||
          !original||tenantOf(original)!==tenant||original.revisaoAtiva!==true||original.excluido===true||
          owner(original)!==vendedor||txt(original.equipeId)!==equipe||!/^\d{4}-\d{2}-\d{2}$/.test(originalDay)||originalDay>dia)
          fail("failed-precondition","Caixa de origem não corresponde à revisão ativa do vendedor.");
        const equipes=[...(operator.equipeIds||[]),...(operator.equipesIds||[]),operator.equipeId].filter(Boolean).map(txt);
        if(role==="SUPERVISOR"&&!equipes.includes(equipe)||role==="GERENTE"&&equipes.length&&!equipes.includes(equipe))
          fail("permission-denied","Vendedor fora das equipes autorizadas.");
        revisao={caixaOrigemId:revisaoOrigemId,dataOrigem:originalDay,revisaoAuditoriaId:original.ultimaRevisaoId||""};
      }
      const [boxes,parts]=await Promise.all([
        tx.get(db.collection("caixas").where("clientePlataformaId","==",tenant).where("vendedorAuthUid","==",vendedor).where("dataOperacional","==",dia).limit(12)),
        tx.get(db.collection("parcelas").where("vendaId","==",vendaId).limit(121))
      ]);
      const allowedBoxes=boxes.docs.filter(d=>!inactive(d.data())&&["ABERTO","REABERTO"].includes(norm(d.data().status)));
      const box=enabled(seller,vendedor,"VENDEDOR")&&tenantOf(seller)===tenant&&boxes.size<12&&allowedBoxes.length===1?allowedBoxes[0]:null;
      if(!parts.size||parts.size>120)fail("failed-precondition","Não há parcelas verificáveis para esta venda.");
      const parcelas=parts.docs.flatMap(doc=>{
        const part=doc.data();
        if(tenantOf(part)!==tenant||(part.clienteOperacionalId||part.clienteId)!==clienteId||
           [part.clienteOperacionalId,part.clienteId].some(k=>k&&k!==clienteId)||
           (owner(part)!==vendedor&&!(transferred&&parcelaTransferida(clienteId,sale,vendaId,part)))){
          fail("failed-precondition","As parcelas não conferem com a carteira.");
        }
        if(inactive(part))return [];
        const amount=part.valorCentavos??part.valorParcelaCentavos, old=part.valorPagoCentavos??0;
        if(!cents(amount,1)||!cents(old)||old>amount)fail("failed-precondition","A parcela tem valores inconsistentes.");
        return [{id:doc.id,numero:Number(part.numeroParcela||part.numero||0),dia:txt(part.vencimento||part.dataVencimento).slice(0,10),amount,old,restante:amount-old,ref:doc.ref}];
      }).sort((a,b)=>a.numero-b.numero||a.dia.localeCompare(b.dia)||a.id.localeCompare(b.id));
      if(parcelas.reduce((r,p)=>r+p.restante,0)!==balance)fail("failed-precondition","O saldo das parcelas não confere com a venda.");
      const vendedorNome=txt(seller?.nome||seller?.nomeCompleto||client.vendedorNome);
      if(acao==="CONSULTAR")return {saldoCentavos:balance,caixaId:box?.id||"",vendedorNome,...(revisao?{revisao}:{}),
        parcelas:parcelas.filter(p=>p.restante>0).map(({id,numero,dia,restante})=>({id,numero,dia,restante}))};
      if(revisao&&box&&txt(box.data().equipeId)!==txt(seller.equipeId))fail("failed-precondition","Caixa atual fora da equipe do vendedor em revisão.");
      if(!box||box.id!==caixaEsperadoId)fail("failed-precondition","O caixa atual do vendedor não está aberto ou mudou. Atualize a gaveta.");
      if(balance!==saldoEsperadoCentavos)fail("failed-precondition","O saldo mudou. Atualize a gaveta antes de confirmar.");
      const selected=parcelas.find(p=>p.id===parcelaId);
      const amount=modo==="TOTAL"?balance:modo==="VALOR"?valorInformado:selected?.restante;
      if(!cents(amount,1)||amount>balance)fail("failed-precondition","O valor ultrapassa o saldo ou a parcela já foi paga.");
      const cash=box.data(),somado=cash.saldoAtualCentavos+amount;
      if(!Number.isSafeInteger(cash.saldoAtualCentavos)||!Number.isSafeInteger(somado)||!cents(paid+amount))fail("failed-precondition","Saldo do caixa ou da venda inconsistente.");
      if(amount===balance){
        const proposta={rota:"QUITACAO_MASTER",acao:"RECEBER",clienteId,vendaId,modo,parcelaId,
          saldoEsperadoCentavos,caixaEsperadoId,valorCentavos:valorInformado,observacao:obs,operacaoId,diaOperacional:dia,...(revisao?{revisaoCaixaOrigemId:revisaoOrigemId}:{})};
        const gate=await approvalWorkflow.guard(tx,{tenantId:tenant,actorUid:uid,responsavelUid:vendedor,
          equipeId:txt(cash.equipeId||sale.equipeId||seller.equipeId),caixaId:box.id,operacaoId,tipo:"QUITACAO",valorCentavos:amount,payload:proposta},internal);
        if(gate.pendente)return gate;
      }else if(internal)fail("failed-precondition","O recebimento não corresponde mais à quitação aprovada.");

      let remaining=amount;
      const allocation=[];
      for(const p of (modo==="PARCELA"?[selected]:parcelas)){
        if(!remaining)break;
        const add=Math.min(remaining,p.restante);
        if(!add)continue;
        remaining-=add;
        const pid=core.pagamentoIdDeterministico({tenantId:tenant,caixaId:box.id,vendaId,parcelaId:p.id});
        if(!ds(pid))fail("failed-precondition","Impossível identificar o recebimento desta parcela.");
        const pay=ref("pagamentos",pid);
        const ps=await tx.get(pay),prior=ps.data();
        const resolved=await resolverLancamentoPagamento({transaction:tx,db,pagamentoId:pid,anterior:prior,tenantId:tenant,caixaId:box.id,uid:vendedor,fail});
        const lid=resolved.id,entry=resolved.ref,ls=resolved.snap,journal=ls.data();
        if(ps.exists!==ls.exists||(prior&&(tenantOf(prior)!==tenant||prior.caixaId!==box.id||prior.vendaId!==vendaId||
           prior.parcelaId!==p.id||prior.clienteId!==clienteId||owner(prior)!==vendedor||
           tenantOf(journal)!==tenant||journal.origemId!==pid||journal.caixaId!==box.id||
           norm(journal.tipoLancamento)!=="PAGAMENTO"||norm(journal.natureza)!=="CREDITO"))){
          fail("failed-precondition","Recebimento anterior sem conciliação. Nenhum valor foi alterado.");
        }
        const cancelled=prior&&norm(prior.status)==="CANCELADO"&&norm(journal.statusLancamento)==="CANCELADO";
        const old=cancelled?0:(prior?.valorCentavos??0);
        if(!cents(old)||old>p.old||(!cancelled&&prior&&(norm(prior.status)!=="CONFIRMADO"||norm(journal.statusLancamento)!=="CONFIRMADO"||journal.valorCentavos!==old))){
          fail("failed-precondition","Recebimento anterior sem conciliação. Nenhum valor foi alterado.");
        }
        allocation.push({p,add,pid,lid,pay,entry,prior,journal,old});
      }
      if(remaining||new Set(allocation.map(a=>a.lid)).size!==allocation.length)fail("failed-precondition","Não foi possível distribuir todo o recebimento sem conflito contábil.");
      const historyId="nao_pagamento_"+[tenant,box.id,vendaId,dia].join("_").replace(/[^a-zA-Z0-9_-]+/g,"_");
      const history=ds(historyId)?await tx.get(ref("historicoCobrancas",historyId)):null;
      const now=ts(), next=balance-amount;
      const caixaId=box.id, vendedorId=txt(seller.id||seller.usuarioId||vendedor);
      for(const {p,add,pid,lid,pay,entry,prior,journal,old} of allocation){
        const total=old+add, paidPart=p.old+add;
        const status=core.statusParcela(paidPart,p.amount,p.dia,dia);
        tx.update(p.ref,{valorPagoCentavos:paidPart,valorPago:core.reais(paidPart),saldoParcelaCentavos:p.amount-paidPart,saldoParcela:core.reais(p.amount-paidPart),
          status,statusParcela:status,dataPagamento:status==="PAGA"?dia:null,atualizadoEm:now});
        const common={clientePlataformaId:tenant,caixaId,vendedorId,vendedorAuthUid:vendedor,
          dataOperacional:dia,valorCentavos:total,valor:core.reais(total),atualizadoEm:now};
        tx.set(pay,{...common,operacaoId:pid,idempotencyKey:pid,vendaId,parcelaId:p.id,clienteId,vendedorUid:vendedor,vendedorNome,
          valorPago:core.reais(total),valorRecebido:core.reais(total),valorAnteriorCentavos:old,deltaCentavos:add,data:dia,
          status:"CONFIRMADO",syncStatus:"SINCRONIZADO",cancelado:false,canceladoEm:null,motivoCancelamento:"",
          criadoEm:prior?.criadoEm||now,ultimaBaixaPorAuthUid:uid,...(revisao?{ultimaRevisaoAuditadaId:receipt.id}:{})},{merge:true});
        tx.set(entry,{...common,lancamentoId:lid,tipoLancamento:"PAGAMENTO",natureza:"CREDITO",origem:"PAGAMENTO",origemId:pid,
          operacaoId:pid,statusLancamento:"CONFIRMADO",cancelado:false,estornado:false,criadoEm:journal?.criadoEm||now,criadoPorId:journal?.criadoPorId||uid,
          criadoPorNome:journal?.criadoPorNome||txt(operator.nome),atualizadoPorAuthUid:uid,canceladoEm:null,motivoCancelamento:"",
          metadados:{vendaId,parcelaId:p.id,origemTela:origem,...(revisao?{ultimaRevisaoAuditadaId:receipt.id}:{})}},{merge:true});
      }
      if(history?.exists){
        const h=history.data();
        if(tenantOf(h)===tenant&&h.vendaId===vendaId&&h.caixaId===caixaId&&norm(h.status)!=="CANCELADO"){
          tx.update(history.ref,{status:"CANCELADO",cancelado:true,canceladoEm:now,canceladoPorAuthUid:uid,
            motivoCancelamento:"Pagamento efetivo registrado pelo Master Local.",atualizadoEm:now});
        }
      }
      const paidIds=new Map(allocation.map(({p,add})=>[p.id,add]));
      const parcelasPagas=parcelas.filter(p=>p.restante-(paidIds.get(p.id)||0)===0).length;
      const carteira=Number.isSafeInteger(cash.carteiraFinalCentavos)?Math.max(0,cash.carteiraFinalCentavos-amount):null;
      tx.update(box.ref,{saldoAtualCentavos:somado,saldoAtual:core.reais(somado),valorAtual:core.reais(somado),caixaAtual:core.reais(somado),
        caixaNegativo:somado<0,...(Object.hasOwn(cash,"saldo")?{saldo:core.reais(somado)}:{}),
        ...(carteira===null?{}:{carteiraFinalCentavos:carteira,carteiraFinal:core.reais(carteira)}),atualizadoEm:now});
      const status=next?"ATIVO":"QUITADO", common={saldoDevedorCentavos:next,saldoDevedor:core.reais(next),saldoAtual:core.reais(next),atualizadoEm:now};
      tx.update(clientRef,{...common,saldo:core.reais(next),valorEmAberto:core.reais(next),possuiVendaAtiva:next>0,vendaAtivaId:next?vendaId:null,status,statusCliente:status});
      tx.update(saleRef,{...common,totalPagoCentavos:paid+amount,totalPago:core.reais(paid+amount),status:next?"ATIVA":"QUITADO",
        statusVenda:next?"ATIVA":"QUITADO",parcelasPagas,parcelasPendentes:parcelas.length-parcelasPagas});
      const resultado={ok:true,caixaId,saldoCentavos:next,valorRecebidoCentavos:amount,saldoCaixaCentavos:somado,repetido:false};
      tx.create(receipt,{tipoAcao:revisao?"PAGAMENTO_REVISAO_REGISTRADO":"PAGAMENTO_MASTER_LOCAL_REGISTRADO",clientePlataformaId:tenant,usuarioAuthUid:uid,...(revisao?{revisao}:{}),
        usuarioNome:txt(operator.nome||operator.nomeCompleto),origem,vendaId,clienteId,vendedorAuthUid:vendedor,caixaId,modo,
        operacaoId,valorCentavos:amount,observacao:obs,assinatura,resultado,criadoEm:now,
        parcelas:allocation.map(a=>({parcelaId:a.p.id,pagamentoId:a.pid,valorCentavos:a.add}))});
      return resultado;
    });
  };
}
module.exports={criarRecebimentoMasterLocal};
