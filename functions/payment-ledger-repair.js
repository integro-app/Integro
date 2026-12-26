"use strict";

const crypto=require("node:crypto");
const core=require("./financial-core");
const {resolverLancamentoPagamento}=require("./payment-ledger");
const {empresaLiberada}=require("./company-access");
const text=core.texto,norm=core.normalizarStatus;
const idOk=v=>typeof v==="string"&&v===v.trim()&&v.length>0&&!v.includes("/")&&Buffer.byteLength(v)<=1500;
const safe=v=>Number.isSafeInteger(v);
const blocked=["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA","EXCLUIDO","EXCLUIDA"];
const activeLedger=r=>norm(r.statusLancamento)==="CONFIRMADO"&&!r.cancelado&&!r.estornado&&!r.excluido;
const activePayment=r=>norm(r.status||r.statusPagamento)==="CONFIRMADO"&&!r.cancelado&&!r.estornado&&!r.excluido;
const owner=r=>text(r.vendedorAuthUid||r.vendedorUid);
const open=r=>["ABERTO","REABERTO"].includes(norm(r.status))&&r.ativo!==false&&!r.excluido&&!r.fechado;
const cents=r=>r.valorCentavos;

function criarReparoLedgerPagamento({db,admin,functions}){
  const fail=(code,msg)=>{throw new functions.https.HttpsError(code,msg);};
  const ref=(col,id)=>db.collection(col).doc(id);
  const role=u=>[u.cargoChave,u.perfil,u.tipoUsuario,u.cargo].map(norm).find(r=>["MASTER_LOCAL","GERENTE","SUPERVISOR","VENDEDOR"].includes(r));
  const enabled=(u,uid)=>u.authUid===uid&&u.acessoLiberado===true&&u.ativo!==false&&!u.excluido&&!u.trocaSenhaObrigatoria&&!u.empresaBloqueada&&
    u.acessoEmpresaLiberado!==false&&!["INATIVO","BLOQUEADO","SUSPENSO"].includes(norm(u.status));
  return async(entrada,contexto)=>{
    const uid=text(contexto?.auth?.uid),vendaId=text(entrada.vendaId);
    const aplicar=entrada.acao==="RECONSTRUIR_LEDGER";
    if(!idOk(uid)||!idOk(vendaId))fail("invalid-argument","Venda inválida ou sessão não autenticada.");
    if(aplicar&&(!idOk(entrada.caixaId)||!safe(entrada.valorEsperadoCentavos)||entrada.valorEsperadoCentavos<=0||
      !/^[a-f0-9]{64}$/.test(text(entrada.conferenciaId))||entrada.confirmarRecomposicao!==true))
      fail("invalid-argument","Confira e autorize a recomposição exata do extrato.");
    return db.runTransaction(async tx=>{
      const operator=(await tx.get(ref("usuarios",uid))).data()||{};
      const tenant=text(operator.clientePlataformaId);
      if(!idOk(tenant)||!enabled(operator,uid)||role(operator)!=="MASTER_LOCAL")fail("permission-denied","Recomposição disponível somente ao Master Local da empresa.");
      for(const r of await Promise.all(["clientes_integro","clientes_plataforma"].map(col=>tx.get(ref(col,tenant)))))
        if(r.exists&&!empresaLiberada(r.data()))fail("permission-denied","Empresa sem acesso operacional.");
      const saleSnap=await tx.get(ref("vendas",vendaId)),sale=saleSnap.data()||{};
      const seller=owner(sale);
      if(!saleSnap.exists||sale.clientePlataformaId!==tenant||!idOk(seller)||sale.excluido||sale.recuperacaoCreditoId||
        blocked.includes(norm(sale.statusVenda||sale.status)))fail("not-found","Venda não elegível nesta empresa.");
      const sellerRow=(await tx.get(ref("usuarios",seller))).data()||{};
      if(!enabled(sellerRow,seller)||role(sellerRow)!=="VENDEDOR"||sellerRow.clientePlataformaId!==tenant)
        fail("failed-precondition","Vendedor não está regular.");
      const boxes=await tx.get(db.collection("caixas").where("clientePlataformaId","==",tenant).where("vendedorAuthUid","==",seller).limit(501));
      const current=boxes.docs.filter(d=>open(d.data()));
      if(boxes.size>=501||current.length!==1)fail("failed-precondition","É necessário exatamente um caixa aberto identificável.");
      const box=current[0],cash=box.data(),caixaId=box.id;
      if(aplicar&&entrada.caixaId!==caixaId)fail("failed-precondition","O caixa mudou. Refaça a conferência.");
      const dia=text(cash.dataOperacional||cash.dataCaixa);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(dia)||owner(cash)!==seller||cash.equipeId!==sellerRow.equipeId||
         !safe(cash.saldoInicialCentavos)||!safe(cash.saldoAtualCentavos))fail("failed-precondition","Caixa atual não está regular.");
      const query=col=>tx.get(db.collection(col).where("clientePlataformaId","==",tenant).where("caixaId","==",caixaId).limit(1001));
      const [pays,entries,parts]=await Promise.all([query("pagamentos"),query("lancamentos_financeiros"),
        tx.get(db.collection("parcelas").where("vendaId","==",vendaId).limit(121))]);
      if(pays.size>=1001||entries.size>=1001||parts.size>=121)fail("resource-exhausted","Volume exige auditoria assistida.");
      const partMap=new Map(parts.docs.map(d=>[d.id,d.data()]));
      let sumParts=0,sumPaid=0;
      for(const part of partMap.values()){
        if(part.clientePlataformaId!==tenant||part.vendaId!==vendaId||!safe(part.valorCentavos)||!safe(part.valorPagoCentavos)||
          part.valorPagoCentavos<0||part.valorPagoCentavos>part.valorCentavos)fail("failed-precondition","Parcela divergente.");
        sumParts+=part.valorCentavos;sumPaid+=part.valorPagoCentavos;
      }
      if(!safe(sumParts)||!safe(sumPaid)||parts.size!==sale.quantidadeParcelas||sumParts!==sale.valorTotalVendaCentavos||
        sumPaid!==sale.totalPagoCentavos||sumParts-sumPaid!==sale.saldoDevedorCentavos)fail("failed-precondition","Venda e parcelas não conciliam.");
      const activePays=new Map();
      for(const doc of pays.docs){
        const p=doc.data();
        if(!activePayment(p)){
          if(!blocked.includes(norm(p.status||p.statusPagamento)))fail("failed-precondition","Existem pagamentos pendentes ou inconsistentes.");
          continue;
        }
        if(p.clientePlataformaId!==tenant||p.caixaId!==caixaId||owner(p)!==seller||p.dataOperacional!==dia||
          !safe(cents(p))||cents(p)<=0||!idOk(p.vendaId)||!idOk(p.parcelaId)||
          core.pagamentoIdDeterministico({tenantId:tenant,caixaId,vendaId:p.vendaId,parcelaId:p.parcelaId})!==doc.id)
          fail("failed-precondition","Pagamento não possui origem canônica.");
        activePays.set(doc.id,p);
      }
      const journals=new Map();
      let balance=cash.saldoInicialCentavos;
      for(const doc of entries.docs){
        const e=doc.data();
        if(!activeLedger(e)){
          if(!blocked.includes(norm(e.statusLancamento)))fail("failed-precondition","Existem lançamentos pendentes ou inconsistentes.");
          continue;
        }
        if(e.clientePlataformaId!==tenant||e.caixaId!==caixaId||!safe(cents(e))||cents(e)<0||
           !["CREDITO","DEBITO"].includes(norm(e.natureza)))fail("failed-precondition","Extrato inconsistente.");
        // Limite cirúrgico: não reconstruir em caixas com outros estornos ou
        // ajustes gerenciais cuja composição exige conferência específica.
        if(["ESTORNO","DIVERGENCIA_ACEITA","REGULARIZACAO","AJUSTE"].includes(norm(e.tipoLancamento)))
          fail("failed-precondition","Caixa com estornos ou ajustes exige auditoria assistida.");
        balance+=norm(e.natureza)==="CREDITO"?cents(e):-cents(e);
        if(norm(e.tipoLancamento)==="PAGAMENTO"){
          const p=activePays.get(text(e.origemId));
          if(!p||journals.has(e.origemId)||e.valorCentavos!==p.valorCentavos||
             norm(e.natureza)!=="CREDITO"||norm(e.origem)!=="PAGAMENTO"||owner(e)!==seller||
             e.dataOperacional!==dia||!core.chavesLancamentoPagamento(e.origemId).includes(doc.id))
            fail("failed-precondition","Extrato possui crédito órfão, duplicado ou divergente.");
          journals.set(e.origemId,doc.id);
        }
      }
      const missing=[];
      for(const [pid,p] of activePays){
        if(journals.has(pid))continue;
        if(p.vendaId!==vendaId)fail("failed-precondition","Há divergência em outra venda; nenhuma recomposição automática.");
        const part=partMap.get(p.parcelaId);
        if(!part||p.clienteId!==text(sale.clienteOperacionalId||sale.clienteId)||cents(p)>part.valorPagoCentavos)
          fail("failed-precondition","Baixa não corresponde à parcela e ao cliente.");
        const resolved=await resolverLancamentoPagamento({transaction:tx,db,pagamentoId:pid,anterior:p,tenantId:tenant,caixaId,uid:seller,fail,permitirAusencia:true});
        if(!resolved.ausente)fail("failed-precondition","Extrato mudou. Refaça a conferência.");
        missing.push({pid,p,ref:resolved.ref,id:resolved.id});
      }
      const valor=missing.reduce((total,m)=>total+cents(m.p),0);
      const recebido=[...activePays.values()].reduce((total,p)=>total+cents(p),0);
      if(!safe(valor)||!safe(balance)||!safe(balance+valor)||balance+valor!==cash.saldoAtualCentavos||
         new Set(missing.map(m=>m.id)).size!==missing.length)
        fail("failed-precondition","A diferença do caixa não corresponde exatamente às baixas ausentes.");
      const conferenciaId=crypto.createHash("sha256").update(JSON.stringify([tenant,caixaId,vendaId,cash.saldoAtualCentavos,valor,
        missing.map(m=>[m.pid,cents(m.p)]).sort(),entries.docs.map(d=>[d.id,d.data().valorCentavos,d.data().statusLancamento]).sort()])).digest("hex");
      const resultado={ok:true,modo:aplicar?"RECOMPOSICAO":"CONFERENCIA",vendaId,caixaId,dataOperacional:dia,
        saldoCaixaCentavos:cash.saldoAtualCentavos,recebidoCentavos:recebido,valorAusenteCentavos:valor,quantidade:missing.length,conferenciaId};
      if(!aplicar)return resultado;
      if(valor===0)return {...resultado,modo:"IDEMPOTENTE"};
      if(entrada.conferenciaId!==conferenciaId||entrada.valorEsperadoCentavos!==valor)
        fail("failed-precondition","A conferência mudou; confira o valor novamente.");
      const now=admin.firestore.FieldValue.serverTimestamp();
      for(const m of missing){
        const p=m.p;
        tx.create(m.ref,{lancamentoId:m.id,clientePlataformaId:tenant,caixaId,vendedorId:text(p.vendedorId||seller),vendedorAuthUid:seller,
          equipeId:text(cash.equipeId),tipoLancamento:"PAGAMENTO",natureza:"CREDITO",origem:"PAGAMENTO",origemId:m.pid,
          operacaoId:m.pid,valorCentavos:cents(p),valor:core.reais(cents(p)),dataOperacional:dia,statusLancamento:"CONFIRMADO",
          criadoEm:now,criadoPorId:uid,criadoPorNome:text(operator.nome),descricao:"Recomposição auditada de baixa já confirmada",
          versao:1,metadados:{vendaId,parcelaId:p.parcelaId,recomposicaoSemMovimento:true,conferenciaId,pagamentoCriadoEm:p.criadoEm||null}});
      }
      tx.create(ref("logs","recomposicao_pagamento_"+conferenciaId),{tipoAcao:"RECOMPOSICAO_LEDGER_PAGAMENTO",clientePlataformaId:tenant,
        vendaId,caixaId,usuarioAuthUid:uid,vendedorAuthUid:seller,dataOperacional:dia,valorCentavos:valor,
        saldoCaixaPreservadoCentavos:cash.saldoAtualCentavos,lancamentos:missing.map(m=>({pagamentoId:m.pid,lancamentoId:m.id,valorCentavos:cents(m.p)})),criadoEm:now});
      return resultado;
    });
  };
}
module.exports={criarReparoLedgerPagamento};
