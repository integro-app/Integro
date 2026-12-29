"use strict";

const crypto = require("node:crypto");
const core = require("./financial-core");

// Cancellation is a real reversal only if the whole principal was physically
// returned, the box remains open, and no installments/payments were settled.
// A closed original box can only be reversed into the seller’s current open box
// by authorized management. Any payment still prevents automatic cancellation.
function criarCancelamentosVendaV27({admin,functions,db}) {
  const ts=()=>admin.firestore.FieldValue.serverTimestamp();
  const text=core.texto;
  const up=core.normalizarStatus;
  const fail=(code,message)=>{throw new functions.https.HttpsError(code,message);};
  const safeId=value=>/^[a-zA-Z0-9_-]{1,900}$/.test(text(value));
  const cent=(row,key,legacy)=>core.centavosDe(row,key,legacy);

  const rolesOperacionais=["MASTER_LOCAL","GERENTE","SUPERVISOR","VENDEDOR"];
  const roleOf=u=>[u.cargoChave,u.perfil,u.tipoUsuario,u.cargo].map(up).find(r=>rolesOperacionais.includes(r))||"";
  const owner=row=>text(row.vendedorAuthUid||row.vendedorUid);
  const ownerMatches=(row,expected)=>owner(row)===expected&&(!row.vendedorAuthUid||!row.vendedorUid||text(row.vendedorAuthUid)===text(row.vendedorUid));
  const teams=u=>[...(Array.isArray(u.equipeIds)?u.equipeIds:[]),...(Array.isArray(u.equipesIds)?u.equipesIds:[]),u.equipeId].map(text).filter(Boolean);
  const active=(u,uid,tenant)=>text(u.authUid)===uid&&text(u.clientePlataformaId)===tenant&&u.acessoLiberado===true&&
    u.ativo!==false&&u.excluido!==true&&u.trocaSenhaObrigatoria!==true&&u.empresaBloqueada!==true&&u.acessoEmpresaLiberado!==false&&
    !["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(u.status));
  const open=b=>["ABERTO","REABERTO"].includes(up(b.status))&&b.ativo!==false&&b.excluido!==true&&b.fechado!==true;
  function checkTeam(user,role,teamIds){
    if(role==="SUPERVISOR"||(role==="GERENTE"&&teams(user).length)){
      const permitted=teams(user);
      if(!teamIds.length||teamIds.some(t=>!t||!permitted.includes(t)))fail("permission-denied","Venda ou caixa fora das equipes autorizadas.");
    }
  }
  async function cancelar(payload,context) {
    const uid=text(context?.auth?.uid);
    if(!uid)fail("unauthenticated","Sessão não autenticada.");
    const userSnap=await db.collection("usuarios").doc(uid).get();
    const user=userSnap.exists?userSnap.data()||{}:{};
    const tenant=text(user.clientePlataformaId);
    const role=roleOf(user);
    const gestor=["MASTER_LOCAL","GERENTE","SUPERVISOR"].includes(role);
    const vendedor=role==="VENDEDOR";
    const dono=(row)=>text(row.vendedorAuthUid||row.vendedorUid)===uid &&
      (!text(row.vendedorAuthUid)||!text(row.vendedorUid)||text(row.vendedorAuthUid)===text(row.vendedorUid));
    if(!userSnap.exists||text(user.authUid)!==uid||!tenant||
       user.acessoLiberado!==true||user.ativo===false||user.excluido===true||
       ["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(user.status))||
       user.trocaSenhaObrigatoria===true||user.empresaBloqueada===true||(!gestor&&!vendedor))
      fail("permission-denied","Somente gestor autorizado ou vendedor ativo da própria empresa pode cancelar uma venda.");
    const entrada=payload?.entrada||payload||{};
    if(entrada.acao==="LISTAR"){
      if(!gestor)fail("permission-denied","Consulta gerencial restrita.");
      const cursor=text(entrada.cursor);
      if(cursor&&!safeId(cursor))fail("invalid-argument","Cursor inválido.");
      const hoje=core.hojeSP(), inicio=text(entrada.dataInicio)||text(entrada.dataFim)||hoje, fim=text(entrada.dataFim)||inicio;
      const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
      if(!validDay(inicio)||!validDay(fim)||inicio>fim)fail("invalid-argument","Período inválido.");
      const diaAtual=inicio===hoje&&fim===hoje;
      // Contratos antigos não têm equipeId. A equipe é verificada pelo caixa
      // original canônico, em vez de ampliar a consulta do supervisor no SDK.
      return db.runTransaction(async tx=>{
        const atual=(await tx.get(db.collection("usuarios").doc(uid))).data()||{};
        if(!active(atual,uid,tenant)||roleOf(atual)!==role)fail("permission-denied","Perfil não está mais autorizado.");
        const allowed=teams(atual);
        if(role==="SUPERVISOR"&&!allowed.length)fail("permission-denied","Nenhuma equipe autorizada.");
        let q=db.collection("vendas").where("clientePlataformaId","==",tenant);
        // Dia padrão seletivo, sem leitura histórica. A consulta histórica é
        // explícita para preservar os contratos legados (datas não canônicas).
        if(diaAtual)q=q.where("dataVenda","==",hoje);
        q=q.orderBy(admin.firestore.FieldPath.documentId());
        if(cursor)q=q.startAfter(cursor);
        const page=await tx.get(q.limit(81));
        const docs=page.docs.slice(0,80);
        const ids=[...new Set(docs.map(d=>text(d.data().caixaId)).filter(safeId))];
        const caixas=new Map((await Promise.all(ids.map(id=>tx.get(db.collection("caixas").doc(id)))))
          .filter(d=>d.exists&&text(d.data().clientePlataformaId)===tenant).map(d=>[d.id,d.data()]));
        const rows=[];
        for(const d of docs){
          const v=d.data(),c=caixas.get(text(v.caixaId)),eq=text(c?.equipeId);
          if(!c||!eq||!ownerMatches(c,owner(v))||!safeId(owner(v))||(v.equipeId&&text(v.equipeId)!==eq))continue;
          if((role==="SUPERVISOR"||(role==="GERENTE"&&allowed.length))&&!allowed.includes(eq))continue;
          rows.push({...v,id:d.id,equipeId:eq});
        }
        return {ok:true,modo:"LISTA",vendas:rows,cursor:page.size>80?docs[docs.length-1].id:""};
      });
    }
    const vendaId=text(entrada.vendaId);
    const consultar=entrada.acao==="CONSULTAR";
    if(consultar&&!gestor)fail("permission-denied","Consulta de estorno gerencial restrita.");
    const motivo=text(entrada.motivo);
    const confirmado=entrada.devolucaoIntegralConfirmada===true;
    const informado=entrada.principalDevolvidoCentavos;
    if(!safeId(vendaId))fail("invalid-argument","Venda inválida.");
    if(!consultar&&(motivo.length<10||motivo.length>1200))fail("invalid-argument","Informe uma justificativa de 10 a 1200 caracteres.");
    if(!consultar&&(!confirmado||!Number.isSafeInteger(informado)||informado<=0))
      fail("invalid-argument","Confirme o recebimento integral do principal e informe o valor em centavos.");

    const digest=crypto.createHash("sha256").update(tenant+"/"+vendaId).digest("hex").slice(0,40);
    const reversalId="lf_estorno_venda_"+digest;
    const logId="log_cancelamento_venda_"+digest;
    const saleRef=db.collection("vendas").doc(vendaId);
    const reversalRef=db.collection("lancamentos_financeiros").doc(reversalId);

    return db.runTransaction(async tx=>{
      const saleSnap=await tx.get(saleRef);
      if(!saleSnap.exists)fail("not-found","Venda não encontrada.");
      const sale=saleSnap.data()||{};
      if(text(sale.clientePlataformaId)!==tenant)
        fail("permission-denied","Venda fora da empresa atual.");
      const perfilAtualSnap=await tx.get(db.collection("usuarios").doc(uid));
      const perfilAtual=perfilAtualSnap.data()||{};
      if(!perfilAtualSnap.exists||!active(perfilAtual,uid,tenant)||roleOf(perfilAtual)!==role)
        fail("permission-denied","Perfil não está mais autorizado.");
      const caixaOriginalId=text(sale.caixaId);
      if(!safeId(caixaOriginalId))fail("failed-precondition","Caixa original inválido.");
      const caixaOriginalSnap=await tx.get(db.collection("caixas").doc(caixaOriginalId));
      const caixaOriginal=caixaOriginalSnap.data()||{};
      if(!caixaOriginalSnap.exists||text(caixaOriginal.clientePlataformaId)!==tenant)
        fail("permission-denied","Caixa original fora da empresa.");
      if(sale.equipeId&&text(sale.equipeId)!==text(caixaOriginal.equipeId))
        fail("failed-precondition","Equipe da venda não confere com o caixa original.");
      checkTeam(perfilAtual,role,[text(caixaOriginal.equipeId)]);
      if(vendedor) {
        if(!dono(sale)||sale.excluido===true||sale.recuperacaoCreditoId)fail("permission-denied","O vendedor só pode cancelar uma venda própria.");
        if(!caixaOriginalSnap.exists||text(caixaOriginal.clientePlataformaId)!==tenant||!dono(caixaOriginal))
          fail("permission-denied","Caixa original não pertence ao vendedor autenticado.");
        if(!["ABERTO","REABERTO"].includes(up(caixaOriginal.status))||caixaOriginal.ativo===false||caixaOriginal.excluido===true||caixaOriginal.fechado===true)
          fail("failed-precondition","Caixa original fechado ou inativo. Procure a gerência para conciliação.");
      }
      const reversalSnap=await tx.get(reversalRef);
      if(["CANCELADA","CANCELADO"].includes(up(sale.statusVenda||sale.status))) {
        if(reversalSnap.exists&&text(reversalSnap.data()?.origemId)===vendaId&&text(reversalSnap.data()?.clientePlataformaId)===tenant)
          return {ok:true,modo:"IDEMPOTENTE",vendaId,lancamentoEstornoId:reversalId,caixaDestinoId:text(reversalSnap.data()?.caixaId)};
        fail("failed-precondition","Venda cancelada sem estorno correspondente: exige auditoria.");
      }
      if(reversalSnap.exists||sale.excluido===true||sale.ativo===false||sale.recuperacaoCreditoId||!["ATIVA","ATIVO","VENCIDA"].includes(up(sale.statusVenda||sale.status)))
        fail("failed-precondition","Somente venda ativa e ainda não estornada pode ser cancelada.");
      if(cent(sale,"totalPagoCentavos",["totalPago"])!==0)
        fail("failed-precondition","Venda com pagamento não pode ser cancelada automaticamente.");

      const clienteId=text(sale.clienteOperacionalId||sale.clienteId),caixaId=text(sale.caixaId);
      if(!safeId(clienteId)||!safeId(caixaId))
        fail("failed-precondition","Vínculos da venda incompletos.");
      const opRef=db.collection("clientes_operacionais").doc(clienteId);
      const legacyRef=db.collection("clientes").doc(clienteId);
      const caixaRef=db.collection("caixas").doc(caixaId);
      const originalId=core.lancamentoVendaId(vendaId);
      const originalRef=db.collection("lancamentos_financeiros").doc(originalId);
      const [operacionalSnap,legacySnap,caixaSnap,originalSnap,
        parcelasSnap,pagamentosSnap,otherSalesSnap]=await Promise.all([
        tx.get(opRef),tx.get(legacyRef),tx.get(caixaRef),tx.get(originalRef),
        tx.get(db.collection("parcelas").where("vendaId","==",vendaId).limit(100)),
        tx.get(db.collection("pagamentos").where("vendaId","==",vendaId).limit(1)),
        tx.get(db.collection("vendas").where("clienteId","==",clienteId).limit(501))
      ]);
      const clienteSnap=operacionalSnap.exists?operacionalSnap:legacySnap;
      const clienteRef=operacionalSnap.exists?opRef:legacyRef;
      if(!clienteSnap.exists||!caixaSnap.exists||!originalSnap.exists)
        fail("failed-precondition","Cliente, caixa ou lançamento original ausente.");
      const cliente=clienteSnap.data()||{},caixa=caixaSnap.data()||{},original=originalSnap.data()||{};
      if([cliente,caixa,original].some(row=>text(row.clientePlataformaId)!==tenant))
        fail("permission-denied","Vínculos de empresa inconsistentes.");
      // A devolução pertence ao vendedor que originou o lançamento.
      // Se o cliente foi transferido, não adivinhar a titularidade do estorno.
      const sellerUid=owner(sale);
      if(!safeId(sellerUid)||!ownerMatches(caixa,sellerUid)||!ownerMatches(original,sellerUid)||!ownerMatches(cliente,sellerUid))
        fail("permission-denied","Carteira, venda e caixa original possuem vínculos distintos.");
      checkTeam(perfilAtual,role,[text(caixa.equipeId),text(cliente.equipeId||caixa.equipeId)]);
      let destinoRef=caixaRef,destino=caixa,destinoId=caixaId;
      const originalFechado=!open(caixa);
      if(originalFechado){
        if(!gestor||up(caixa.status)!=="FECHADO"||caixa.excluido===true)
          fail("failed-precondition","Caixa original fechado ou inconsistente. Procure a gerência.");
        const dia=core.hojeSP();
        const [sellerSnap,boxes]=await Promise.all([
          tx.get(db.collection("usuarios").doc(sellerUid)),
          tx.get(db.collection("caixas").where("clientePlataformaId","==",tenant)
            .where("vendedorAuthUid","==",sellerUid).where("dataOperacional","==",dia).limit(12))
        ]);
        const seller=sellerSnap.data()||{};
        const candidates=boxes.docs.filter(d=>open(d.data()));
        if(!sellerSnap.exists||!active(seller,sellerUid,tenant)||roleOf(seller)!=="VENDEDOR"||boxes.size>=12||candidates.length!==1)
          fail("failed-precondition","O vendedor precisa ter exatamente um caixa atual aberto e regular.");
        destinoRef=candidates[0].ref; destino=candidates[0].data(); destinoId=candidates[0].id;
        if(destinoId===caixaId||!ownerMatches(destino,sellerUid)||text(destino.clientePlataformaId)!==tenant||
           text(destino.dataOperacional)!==dia||!text(seller.equipeId)||text(destino.equipeId)!==text(seller.equipeId))
          fail("failed-precondition","O caixa atual não confere com o vendedor.");
        checkTeam(perfilAtual,role,[text(seller.equipeId),text(destino.equipeId)]);
        if(!consultar&&text(entrada.caixaDestinoEsperadoId)!==destinoId)
          fail("failed-precondition","Confira e confirme o caixa atual do vendedor antes de estornar.");
      }
      if(vendedor&&(!dono(original)||!dono(cliente)))
        fail("permission-denied","Cliente ou lançamento original não pertence à carteira atual do vendedor.");
      if(!pagamentosSnap.empty)fail("failed-precondition","Há pagamentos vinculados à venda. Use o fluxo de estorno assistido.");
      const principal=cent(sale,"valorEmprestadoCentavos",["valorEmprestado"]);
      const total=cent(sale,"valorTotalVendaCentavos",["valorTotalVenda"]);
      const saldo=cent(sale,"saldoDevedorCentavos",["saldoDevedor"]);
      if((!consultar&&principal!==informado)||principal<=0||total<=0||saldo!==total)
        fail("failed-precondition","Valores da venda e devolução integral não conferem.");
      if(up(original.tipoLancamento)!=="VENDA"||up(original.natureza)!=="DEBITO"||
        up(original.statusLancamento)!=="CONFIRMADO"||
        text(original.origemId)!==vendaId||text(original.caixaId)!==caixaId||
        cent(original,"valorCentavos",["valor"])!==principal)
        fail("failed-precondition","Lançamento original divergente. Exige conciliação antes de cancelar.");
      if(parcelasSnap.size!==Number(sale.quantidadeParcelas))
        fail("failed-precondition","Quantidade de parcelas diverge da venda.");
      const parcelas=parcelasSnap.docs.map(doc=>({ref:doc.ref,...doc.data()}));
      if(parcelas.some(p=>text(p.clientePlataformaId)!==tenant||
        Number(p.valorPagoCentavos||0)!==0||
        ["CANCELADA","CANCELADO","PAGA","PARCIAL","ESTORNADA"].includes(up(p.statusParcela||p.status)))||
        parcelas.reduce((sum,p)=>sum+cent(p,"valorParcelaCentavos",["valor"]),0)!==total)
        fail("failed-precondition","Parcelas possuem pagamentos ou inconsistências.");
      if(otherSalesSnap.size>=501)
        fail("failed-precondition","Carteira acima do limite de conferência. Exige auditoria manual.");
      const outras=otherSalesSnap.docs.filter(doc=>
        doc.id!==vendaId&&text(doc.data().clientePlataformaId)===tenant&&
        !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(up(doc.data().statusVenda||doc.data().status)));
      const saldoOutras=outras.reduce((sum,doc)=>sum+cent(doc.data(),"saldoDevedorCentavos",["saldoDevedor"]),0);
      const outrasAbertas=outras.filter(doc=>cent(doc.data(),"saldoDevedorCentavos",["saldoDevedor"])>0);
      const saldoCliente=cent(cliente,"saldoDevedorCentavos",["saldoDevedor"]);
      const novoSaldoCliente=saldoCliente-total;
      if(novoSaldoCliente<0||novoSaldoCliente!==saldoOutras)
        fail("failed-precondition","Saldo da carteira não confere com as outras vendas. Cancelamento bloqueado para conciliação.");
      const atualCaixa=cent(destino,"saldoAtualCentavos",["saldoAtual","valorAtual","caixaAtual"]);
      const novoCaixa=atualCaixa+principal;
      if(!Number.isSafeInteger(novoCaixa))
        fail("failed-precondition","Saldo do caixa fora do limite permitido.");
      const data=text(destino.dataOperacional||destino.dataCaixa||core.hojeSP()).slice(0,10);
      if(consultar)return {ok:true,modo:"CONSULTA",vendaId,principalCentavos:principal,caixaOriginalId:caixaId,
        caixaDestinoId:destinoId,originalFechado,dataOperacional:data,vendedorNome:text(sale.vendedorNome||destino.vendedorNome)};
      const agora=ts();
      const other=outrasAbertas.sort((a,b)=>text(b.data().criadoEmTexto).localeCompare(text(a.data().criadoEmTexto)))[0];
      tx.set(reversalRef,{
        lancamentoId:reversalId,clientePlataformaId:tenant,caixaId:destinoId,
        vendedorId:text(sale.vendedorId),vendedorAuthUid:text(sale.vendedorAuthUid),
        equipeId:text(destino.equipeId),tipoLancamento:"ESTORNO",natureza:"CREDITO",
        origem:"CANCELAMENTO_VENDA",origemId:vendaId,operacaoId:"cancelamento_"+digest,
        reversaoDeId:originalId,valorCentavos:principal,valor:core.reais(principal),
        statusLancamento:"CONFIRMADO",descricao:"Devolução integral confirmada e cancelamento de venda",
        motivo,estornadoPorId:uid,criadoPorId:uid,criadoEm:agora,dataOperacional:data,
        versao:1,metadados:{vendaId,clienteId,confirmacaoDevolucaoIntegral:true,caixaOriginalId:caixaId,caixaDestinoId:destinoId,estornoEntreCaixas:originalFechado}
      },{merge:false});
      tx.update(saleRef,{
        status:"CANCELADA",statusVenda:"CANCELADA",ativo:false,
        saldoCanceladoCentavos:total,saldoDevedorCentavos:0,saldoDevedor:0,saldoAtual:0,
        cancelamentoLancamentoId:reversalId,cancelamentoCaixaDestinoId:destinoId,
        motivoCancelamento:motivo,canceladoPorAuthUid:uid,canceladoEm:agora,atualizadoEm:agora
      });
      for(const p of parcelas)tx.update(p.ref,{
        status:"CANCELADA",statusParcela:"CANCELADA",ativo:false,
        cancelamentoVendaId:vendaId,atualizadoEm:agora
      });
      tx.update(destinoRef,{
        saldoAtualCentavos:novoCaixa,saldoAtual:core.reais(novoCaixa),
        valorAtual:core.reais(novoCaixa),caixaAtual:core.reais(novoCaixa),
        caixaNegativo:novoCaixa<0,ultimoEstornoVendaId:vendaId,atualizadoEm:agora
      });
      tx.update(clienteRef,{
        saldoDevedorCentavos:novoSaldoCliente,saldoDevedor:core.reais(novoSaldoCliente),
        saldo:core.reais(novoSaldoCliente),saldoAtual:core.reais(novoSaldoCliente),
        possuiVendaAtiva:outrasAbertas.length>0,vendaAtivaId:other?.id||"",
        status:novoSaldoCliente>0?"ATIVO":"QUITADO",
        statusCliente:novoSaldoCliente>0?"ATIVO":"QUITADO",atualizadoEm:agora
      });
      tx.create(db.collection("logs").doc(logId),{
        tipoAcao:"VENDA_CANCELADA_ESTORNO_INTEGRAL",
        clientePlataformaId:tenant,vendaId,clienteId,caixaId:destinoId,caixaOriginalId:caixaId,caixaDestinoId:destinoId,
        lancamentoOriginalId:originalId,lancamentoEstornoId:reversalId,
        valorDevolvidoCentavos:principal,valorCanceladoCentavos:total,
        usuarioAuthUid:uid,motivo,dataOperacional:data,criadoEm:agora
      });
      return {ok:true,modo:"CANCELAMENTO",vendaId,
        lancamentoEstornoId:reversalId,caixaDestinoId:destinoId,saldoCaixaCentavos:novoCaixa,
        saldoClienteCentavos:novoSaldoCliente,parcelasCanceladas:parcelas.length};
    });
  }

  // A revisão não altera dinheiro, contratos ou pagamentos. Uma venda com
  // recebimentos exige conciliação e aprovação humana antes de qualquer estorno.
  async function solicitarRevisao(payload,context) {
    const uid=text(context?.auth?.uid);
    if(!uid)fail("unauthenticated","Sessão não autenticada.");
    const userSnap=await db.collection("usuarios").doc(uid).get();
    const user=userSnap.exists?userSnap.data()||{}:{};
    const tenant=text(user.clientePlataformaId);
    const roles=[user.cargoChave,user.perfil,user.tipoUsuario].map(up);
    if(!userSnap.exists||text(user.authUid)!==uid||!tenant||
       user.acessoLiberado!==true||user.ativo===false||user.excluido===true||
       ["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(user.status))||
       !roles.some(role=>["MASTER_LOCAL","GERENTE"].includes(role)))
      fail("permission-denied","Somente gestor ativo da empresa pode solicitar revisão financeira.");
    const entrada=payload?.entrada||payload||{};
    const vendaId=text(entrada.vendaId),motivo=text(entrada.motivo);
    const categoria=up(entrada.categoria);
    if(!safeId(vendaId)||!["ESTORNO_ASSISTIDO","DIVERGENCIA","REVISAO_PAGAMENTO"].includes(categoria))
      fail("invalid-argument","Venda ou categoria de revisão inválida.");
    if(motivo.length<15||motivo.length>1200)
      fail("invalid-argument","Informe uma justificativa entre 15 e 1200 caracteres.");
    const digest=crypto.createHash("sha256").update(tenant+"/"+vendaId).digest("hex").slice(0,40);
    const solicitacaoId="rvp_v27_"+digest;
    const requestRef=db.collection("solicitacoes").doc(solicitacaoId);
    const vendaRef=db.collection("vendas").doc(vendaId);
    const logRef=db.collection("logs").doc("log_revisao_venda_"+digest);
    return db.runTransaction(async tx=>{
      const [saleSnap,requestSnap,pagamentosSnap]=await Promise.all([
        tx.get(vendaRef),tx.get(requestRef),
        tx.get(db.collection("pagamentos").where("vendaId","==",vendaId).limit(2))
      ]);
      if(!saleSnap.exists)fail("not-found","Venda não encontrada.");
      const venda=saleSnap.data()||{};
      if(venda.recuperacaoCreditoId)fail("failed-precondition","Venda encaminhada para Recuperação de Crédito.");
      if(text(venda.clientePlataformaId)!==tenant)
        fail("permission-denied","Venda fora da empresa atual.");
      if(["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(up(venda.statusVenda||venda.status)))
        fail("failed-precondition","Venda já cancelada ou estornada exige análise do histórico existente.");
      if(cent(venda,"totalPagoCentavos",["totalPago"])<=0&&pagamentosSnap.empty)
        fail("failed-precondition","Sem pagamentos: utilize o fluxo normal de cancelamento integral.");
      if(requestSnap.exists) {
        const anterior=requestSnap.data()||{};
        if(text(anterior.clientePlataformaId)!==tenant||
          up(anterior.tipo)!=="REVISAO_VENDA_COM_PAGAMENTO"||text(anterior.vendaId)!==vendaId)
          fail("already-exists","Registro de revisão com referência conflitante.");
        if(up(anterior.status)!=="PENDENTE")
          fail("failed-precondition","Já existe revisão encerrada; encaminhe o caso à auditoria.");
        return {ok:true,modo:"IDEMPOTENTE",solicitacaoId,
          mensagem:"A revisão já está pendente. Nenhum saldo foi alterado."};
      }
      const caixaId=text(venda.caixaId),clienteId=text(venda.clienteOperacionalId||venda.clienteId);
      if(!safeId(caixaId)||!safeId(clienteId))
        fail("failed-precondition","Venda com vínculos incompletos exige análise administrativa.");
      const [caixaSnap,ledgerSnap]=await Promise.all([
        tx.get(db.collection("caixas").doc(caixaId)),
        tx.get(db.collection("lancamentos_financeiros").doc(core.lancamentoVendaId(vendaId)))
      ]);
      if(!caixaSnap.exists||text(caixaSnap.data()?.clientePlataformaId)!==tenant)
        fail("failed-precondition","Caixa não localizado na mesma empresa.");
      const principal=cent(venda,"valorEmprestadoCentavos",["valorEmprestado"]);
      const total=cent(venda,"valorTotalVendaCentavos",["valorTotalVenda"]);
      if(!Number.isSafeInteger(total)||total<=0||principal<=0)
        fail("failed-precondition","Valores da venda incompletos para análise.");
      const criadoEm=ts(),momento=new Date().toISOString();
      const snapshot={
        valorEmprestadoCentavos:principal,valorTotalVendaCentavos:total,
        totalPagoCentavos:cent(venda,"totalPagoCentavos",["totalPago"]),
        saldoDevedorCentavos:cent(venda,"saldoDevedorCentavos",["saldoDevedor"]),
        statusVenda:up(venda.statusVenda||venda.status),
        caixaStatus:up(caixaSnap.data()?.status),caixaSaldoCentavos:
          cent(caixaSnap.data(),"saldoAtualCentavos",["saldoAtual"]),
        lancamentoOriginalPresente:ledgerSnap.exists,
        registroPagamentoEncontrado:!pagamentosSnap.empty
      };
      tx.create(requestRef,{
        tipo:"REVISAO_VENDA_COM_PAGAMENTO",tipoSolicitacao:"REVISAO_VENDA_COM_PAGAMENTO",
        origem:"VENDAS",status:"PENDENTE",statusSolicitacao:"PENDENTE",
        clientePlataformaId:tenant,vendaId,clienteId,clienteOperacionalId:clienteId,
        caixaId,equipeId:text(venda.equipeId||caixaSnap.data()?.equipeId),
        vendedorId:text(venda.vendedorId),vendedorAuthUid:text(venda.vendedorAuthUid),
        clienteNome:text(venda.clienteNome),vendedorNome:text(venda.vendedorNome),
        valorCentavos:total,valor:core.reais(total),
        categoria,motivo,criadoPorId:uid,solicitanteAuthUid:uid,
        solicitadoEmTexto:momento,criadoEm,atualizadoEm:criadoEm,
        revisaoSomenteAnalise:true,alteraFinanceiroAutomaticamente:false,
        snapshot
      });
      tx.create(logRef,{
        tipoAcao:"REVISAO_FINANCEIRA_VENDA_SOLICITADA",
        origem:"VENDAS",clientePlataformaId:tenant,vendaId,clienteId,caixaId,
        solicitacaoId,categoria,motivo,usuarioAuthUid:uid,criadoEm,
        snapshot
      });
      return {ok:true,modo:"SOLICITACAO_CRIADA",solicitacaoId,
        mensagem:"Revisão financeira registrada. Nenhum saldo ou contrato foi alterado."};
    });
  }


  // Decisão sobre revisão paga: exclusivamente documental, sem efeitos no caixa.
  async function tratarRevisao(payload,context) {
    const uid=text(context?.auth?.uid);
    if(!uid)fail("unauthenticated","Sessão não autenticada.");
    const snap=await db.collection("usuarios").doc(uid).get();
    const user=snap.exists?snap.data()||{}:{};
    const tenant=text(user.clientePlataformaId);
    const cargos=[user.cargoChave,user.perfil,user.tipoUsuario].map(up);
    if(!snap.exists||text(user.authUid)!==uid||!tenant||user.acessoLiberado!==true||
       user.ativo===false||user.excluido===true||
       ["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(user.status))||
       !cargos.some(c=>["MASTER_LOCAL","GERENTE"].includes(c)))
      fail("permission-denied","Somente gestor ativo da empresa pode tratar a revisão.");
    const entrada=payload?.entrada||payload||{};
    const solicitacaoId=text(entrada.solicitacaoId);
    const decisao=up(entrada.decisao);
    const justificativa=text(entrada.justificativa);
    const estados={CONCLUIR_SEM_AJUSTE:"CONCLUIDA_SEM_AJUSTE",
      ENCAMINHAR_AUDITORIA:"EM_AUDITORIA"};
    if(!safeId(solicitacaoId)||solicitacaoId.length>180||!Object.hasOwn(estados,decisao))
      fail("invalid-argument","Protocolo ou decisão inválida.");
    if(justificativa.length<15||justificativa.length>1200)
      fail("invalid-argument","Informe justificativa de 15 a 1200 caracteres.");
    const status=estados[decisao];
    const ref=db.collection("solicitacoes").doc(solicitacaoId);
    const logRef=db.collection("logs").doc("log_decisao_"+solicitacaoId);
    return db.runTransaction(async tx=>{
      const pedidoSnap=await tx.get(ref);
      if(!pedidoSnap.exists)fail("not-found","Revisão não encontrada.");
      const pedido=pedidoSnap.data()||{};
      if(text(pedido.clientePlataformaId)!==tenant)
        fail("permission-denied","Revisão fora da empresa atual.");
      if(up(pedido.tipo||pedido.tipoSolicitacao)!=="REVISAO_VENDA_COM_PAGAMENTO"||
         pedido.revisaoSomenteAnalise!==true||!safeId(pedido.vendaId))
        fail("failed-precondition","Protocolo não corresponde a revisão assistida.");
      if(up(pedido.status)!=="PENDENTE") {
        if(up(pedido.status)===status&&text(pedido.decisaoPorAuthUid)===uid)
          return {ok:true,modo:"IDEMPOTENTE",solicitacaoId,status};
        fail("failed-precondition","Revisão já tratada. Consulte o histórico.");
      }
      const agora=ts();
      tx.update(ref,{status,statusSolicitacao:status,decisao,
        justificativaDecisao:justificativa,decisaoPorAuthUid:uid,
        decisaoEm:agora,atualizadoEm:agora,
        revisaoSomenteAnalise:true,alteraFinanceiroAutomaticamente:false});
      tx.create(logRef,{tipoAcao:"REVISAO_FINANCEIRA_VENDA_TRATADA",
        origem:"VENDAS",clientePlataformaId:tenant,solicitacaoId,
        vendaId:text(pedido.vendaId),clienteId:text(pedido.clienteId),
        caixaId:text(pedido.caixaId),usuarioAuthUid:uid,decisao,status,
        justificativa,criadoEm:agora,alteraFinanceiroAutomaticamente:false});
      return {ok:true,modo:"REVISAO_TRATADA",solicitacaoId,status,
        mensagem:"Desfecho administrativo registrado; nenhum valor alterado."};
    });
  }


  // Esta conclusão é uma decisão documental, não uma operação de estorno.
  // Mesmo uma auditoria concluída com pendências não altera o livro financeiro.
  async function finalizarAuditoria(payload,context) {
    const uid=text(context?.auth?.uid);
    if(!uid)fail("unauthenticated","Sessão não autenticada.");
    const usuarioSnap=await db.collection("usuarios").doc(uid).get();
    const usuario=usuarioSnap.exists?usuarioSnap.data()||{}:{};
    const tenant=text(usuario.clientePlataformaId);
    const cargos=[usuario.cargoChave,usuario.perfil,usuario.tipoUsuario].map(up);
    if(!usuarioSnap.exists||text(usuario.authUid)!==uid||!tenant||
       usuario.acessoLiberado!==true||usuario.ativo===false||usuario.excluido===true||
       ["BLOQUEADO","INATIVO","SUSPENSO"].includes(up(usuario.status))||
       !cargos.some(c=>["MASTER_LOCAL","GERENTE"].includes(c)))
      fail("permission-denied","Somente gestor ativo da empresa pode finalizar auditoria.");
    const entrada=payload?.entrada||payload||{};
    const solicitacaoId=text(entrada.solicitacaoId);
    const resultado=up(entrada.resultado);
    const relatorio=text(entrada.relatorio);
    const referencia=text(entrada.referencia);
    const confirmada=entrada.conferenciaConfirmada===true;
    const estados={
      SEM_AJUSTE:"AUDITORIA_CONCLUIDA_SEM_AJUSTE",
      REGULARIZACAO_PENDENTE:"AUDITORIA_CONCLUIDA_COM_PENDENCIA"
    };
    if(!safeId(solicitacaoId)||solicitacaoId.length>180||
       !Object.hasOwn(estados,resultado))
      fail("invalid-argument","Protocolo ou resultado de auditoria inválido.");
    if(relatorio.length<30||relatorio.length>2000||referencia.length>300||!confirmada)
      fail("invalid-argument","Confirme a conferência e informe relatório entre 30 e 2000 caracteres.");
    const status=estados[resultado];
    const ref=db.collection("solicitacoes").doc(solicitacaoId);
    const logRef=db.collection("logs").doc("log_auditoria_final_"+solicitacaoId);
    return db.runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(!snap.exists)fail("not-found","Revisão não encontrada.");
      const pedido=snap.data()||{};
      if(text(pedido.clientePlataformaId)!==tenant)
        fail("permission-denied","Revisão fora da empresa selecionada.");
      if(up(pedido.tipo||pedido.tipoSolicitacao)!=="REVISAO_VENDA_COM_PAGAMENTO"||
         pedido.revisaoSomenteAnalise!==true||
         pedido.alteraFinanceiroAutomaticamente!==false||
         !safeId(pedido.vendaId))
        fail("failed-precondition","Revisão sem vínculo documental válido.");
      if(up(pedido.status)!=="EM_AUDITORIA"){
        if(up(pedido.status)===status&&text(pedido.auditoriaPorAuthUid)===uid&&
           text(pedido.auditoriaRelatorio)===relatorio&&
           text(pedido.auditoriaReferencia)===referencia)
          return {ok:true,modo:"IDEMPOTENTE",solicitacaoId,status};
        fail("failed-precondition","Auditoria não está aberta ou já possui resultado.");
      }
      const vendaRef=db.collection("vendas").doc(text(pedido.vendaId));
      const ledgerRef=db.collection("lancamentos_financeiros")
        .doc(core.lancamentoVendaId(text(pedido.vendaId)));
      const [vendaSnap,ledgerSnap]=await Promise.all([tx.get(vendaRef),tx.get(ledgerRef)]);
      if(!vendaSnap.exists||text(vendaSnap.data()?.clientePlataformaId)!==tenant)
        fail("failed-precondition","Venda original não localizada na empresa.");
      const venda=vendaSnap.data()||{};
      if(venda.recuperacaoCreditoId)fail("failed-precondition","Venda encaminhada para Recuperação de Crédito.");
      const total=cent(venda,"valorTotalVendaCentavos",["valorTotalVenda"]);
      const pago=cent(venda,"totalPagoCentavos",["totalPago"]);
      const saldo=cent(venda,"saldoDevedorCentavos",["saldoDevedor"]);
      const principal=cent(venda,"valorEmprestadoCentavos",["valorEmprestado"]);
      const lancamento=ledgerSnap.exists?ledgerSnap.data()||{}:{};
      const ledgerOk=ledgerSnap.exists&&
        text(lancamento.clientePlataformaId)===tenant&&
        text(lancamento.origemId)===text(pedido.vendaId)&&
        up(lancamento.tipoLancamento)==="VENDA"&&
        up(lancamento.natureza)==="DEBITO"&&
        up(lancamento.statusLancamento)==="CONFIRMADO"&&
        cent(lancamento,"valorCentavos",["valor"])===principal;
      const somaOk=total>0&&principal>0&&pago>=0&&saldo>=0&&
        Number.isSafeInteger(total)&&Number.isSafeInteger(pago)&&
        Number.isSafeInteger(saldo)&&pago+saldo===total;
      const statusVenda=up(venda.statusVenda||venda.status);
      const situacaoContratualOk=!["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(statusVenda);
      const conciliacaoBasicaOk=ledgerOk&&somaOk&&situacaoContratualOk;
      if(resultado==="SEM_AJUSTE"&&!conciliacaoBasicaOk)
        fail("failed-precondition","Divergência básica na venda ou ledger. Registre regularização pendente.");
      const resumo={
        valorTotalVendaCentavos:total,totalPagoCentavos:pago,
        saldoDevedorCentavos:saldo,valorEmprestadoCentavos:principal,
        statusVenda,lancamentoOriginalConferido:ledgerOk,
        somaSaldoConferida:somaOk,conciliacaoBasicaOk,
        solicitadoCom:pedido?.snapshot||{}
      };
      const agora=ts();
      tx.update(ref,{status,statusSolicitacao:status,
        auditoriaResultado:resultado,auditoriaRelatorio:relatorio,
        auditoriaReferencia:referencia,auditoriaPorAuthUid:uid,
        auditoriaConcluidaEm:agora,atualizadoEm:agora,
        auditoriaSnapshot:resumo,
        revisaoSomenteAnalise:true,alteraFinanceiroAutomaticamente:false});
      tx.create(logRef,{tipoAcao:"AUDITORIA_FINANCEIRA_VENDA_FINALIZADA",
        origem:"VENDAS",clientePlataformaId:tenant,solicitacaoId,
        vendaId:text(pedido.vendaId),clienteId:text(pedido.clienteId),
        caixaId:text(pedido.caixaId),usuarioAuthUid:uid,
        resultado,status,relatorio,referencia,criadoEm:agora,
        resumoFinanceiro:resumo,alteraFinanceiroAutomaticamente:false});
      return {ok:true,modo:"AUDITORIA_FINALIZADA",solicitacaoId,status,
        conciliacaoBasicaOk,
        mensagem:"Resultado documental registrado sem movimentação financeira."};
    });
  }

  return {cancelar,solicitarRevisao,tratarRevisao,finalizarAuditoria};
}
module.exports={criarCancelamentosVendaV27};
