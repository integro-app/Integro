"use strict";
const core = require("./financial-core");
const norm = core.normalizarStatus, text = core.texto;
const inactive = row => row.excluido === true || row.cancelado === true || row.estornado === true || ["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA","EXCLUIDO","EXCLUIDA"].includes(norm(row.status || row.statusLancamento));
const confirmed = value => ["CONFIRMADO","CONFIRMADA","ATIVO","ATIVA","APROVADO","APROVADA"].includes(norm(value));
function calcularConferencia({box, sales, clients=[], clientesConferidos=false, installments, payments, requests, visits, ledger, origensEstorno=[], ownerUid, sellerIds=[], fail}) {
  const money = (row, field="valorCentavos", aliases=["valor","valorPago","valorRecebido","valorTotal"]) => {
    if (row[field] !== undefined && !Number.isSafeInteger(row[field])) fail("failed-precondition", "Valor financeiro inválido: " + field);
    for (const alias of aliases) if (row[field] === undefined && row[alias] !== undefined && !Number.isFinite(Number(row[alias]))) fail("failed-precondition", "Valor financeiro inválido: " + alias);
    const value=core.centavosDe(row,field,aliases);
    if (!Number.isSafeInteger(value)) fail("failed-precondition","Valor financeiro fora do limite seguro.");
    return value;
  };
  const day=text(box.dataOperacional || box.dataCaixa).slice(0,10), boxId=box.id;
  const activeSales=sales.filter(s=>!inactive(s)), salesById=new Map(sales.map(s=>[s.id,s]));
  const confirmedPayments=payments.filter(p=>!inactive(p)&&confirmed(p.status || p.statusPagamento || "CONFIRMADO"));
  const pendingPayments=payments.filter(p=>!inactive(p)&&[p.statusSync,p.syncStatus,p.status].some(s=>["PENDENTE","SINCRONIZANDO","ERRO_BLOQUEADO_CAIXA_FECHADO"].includes(norm(s))));
  // Solicitações financeiras comuns podem permanecer pendentes no fechamento:
  // não movimentam o saldo enquanto não aprovadas. Apenas uma aprovação
  // explicitamente obrigatória para fechar o caixa é impeditiva.
  const pendingApprovals=requests.filter(r=>!inactive(r)&&
    (r.aprovacaoObrigatoriaFechamento===true || r.bloqueiaFechamento===true)&&
    ["PENDENTE","PENDENTE_APROVACAO","AGUARDANDO_APROVACAO","EM_ANALISE"].includes(norm(r.status || r.statusSolicitacao)));
  const activeLedger=ledger.filter(l=>!inactive(l)&&confirmed(l.statusLancamento || "CONFIRMADO"));
  // Índices por origem preservam ordem e multiplicidade (duplicatas continuam sendo detectadas).
  const ledgerByOrigin=new Map();
  for(const l of activeLedger){
    const origin=text(l.origemId), type=norm(l.tipoLancamento);
    const k=JSON.stringify([origin,type]);
    if(!ledgerByOrigin.has(k))ledgerByOrigin.set(k,[]);
    ledgerByOrigin.get(k).push(l);
  }
  const installmentsById=new Map();
  for(const i of installments)if(!installmentsById.has(i.id))installmentsById.set(i.id,i);
  const confirmedPaymentIds=new Set(confirmedPayments.map(p=>p.id));
  const ledgerIds=new Set(ledger.map(l=>l.id));
  const due = p => text(p.dataVencimento || p.dataPrevista || p.vencimento || p.dataCobranca).slice(0,10);
  const paid = p => {
    if (["PAGA","QUITADA"].includes(norm(p.statusParcela || p.status))) return true;
    const previsto=money(p,"valorCentavos",["valor","valorPrevisto","valorParcela"]);
    return previsto>0 && money(p,"valorPagoCentavos",["valorPago"])>=previsto;
  };
  const inconsistencies=[];
  for(const l of ledger) if(!inactive(l)&&["PENDENTE","SINCRONIZANDO","ERRO"].includes(norm(l.statusLancamento))) inconsistencies.push("LEDGER_PENDENTE:"+l.id);
  const checkLedger=(origin,type,amount) => {
    const matches=(typeof origin.id==="string"?ledgerByOrigin.get(JSON.stringify([origin.id,type])):undefined)||[];
    if (matches.length!==1 || money(matches[0])!==amount || norm(matches[0].natureza)!==(["PAGAMENTO","INGRESSO"].includes(type)?"CREDITO":"DEBITO")) inconsistencies.push(type+"_LEDGER:"+origin.id);
  };
  const paymentsByInstallment = new Map();
  for (const p of confirmedPayments) {
    const sale=salesById.get(text(p.vendaId)), installment=installmentsById.get(p.parcelaId);
    if (!sale || !installment || installment.vendaId!==p.vendaId || inactive(sale) || money(p)<=0 || money(installment,"valorPagoCentavos",["valorPago"])<money(p)) inconsistencies.push("PAGAMENTO_PARCELA:"+p.id);
    checkLedger(p,"PAGAMENTO",money(p));
    paymentsByInstallment.set(p.parcelaId, (paymentsByInstallment.get(p.parcelaId) || 0) + money(p));
  }
  for (const [installmentId, total] of paymentsByInstallment) {
    const installment = installmentsById.get(installmentId);
    // A parcela pode incluir baixas de outros caixas; as deste caixa nunca
    // podem ultrapassar o acumulado persistido, mesmo com documentos distintos.
    if (!Number.isSafeInteger(total) || (installment && total > money(installment,"valorPagoCentavos",["valorPago"])))
      inconsistencies.push("PAGAMENTOS_PARCELA_DIVERGENTES:"+installmentId);
  }
  const currentSales=activeSales.filter(s=>text(s.caixaId || s.idCaixa)===boxId);
  // Venda cancelada mantém o débito original confirmado. Não o marque
  // órfão: o estorno compensatório tem seu próprio identificador e caixa.
  const cancelledSales=sales.filter(s=>text(s.caixaId || s.idCaixa)===boxId&&
    ["CANCELADA","CANCELADO"].includes(norm(s.statusVenda||s.status))&&text(s.cancelamentoLancamentoId));
  const currentSaleIds=new Set([...currentSales,...cancelledSales].map(s=>s.id));
  for(const sale of cancelledSales)checkLedger(sale,"VENDA",money(sale,"valorEmprestadoCentavos",["valorEmprestado","valor","valorVenda"]));
  for (const sale of currentSales) checkLedger(sale,"VENDA",money(sale,"valorEmprestadoCentavos",["valorEmprestado","valor","valorVenda"]));
  const movementType=r=>norm(r.tipo || r.tipoSolicitacao || r.categoriaTipo);
  const canonicalType=t=>({DESPESA:"GASTO",RETIRO:"RETIRADA",RECOLHIDO:"RECOLHIMENTO"}[t]||t);
  const approvedRequests=requests.filter(r=>!inactive(r)&&confirmed(r.status || r.statusSolicitacao || "CONFIRMADO"));
  for (const r of approvedRequests) {
    const type=canonicalType(movementType(r));
    if (["INGRESSO","GASTO","RETIRADA","RECOLHIMENTO","AJUSTE"].includes(type)) {
      const matches=(typeof r.id==="string"?ledgerByOrigin.get(JSON.stringify([r.id,type])):undefined)||[];
      const nature=type==="INGRESSO"?"CREDITO":type==="AJUSTE"?norm(r.natureza):"DEBITO";
      if(money(r)<=0||matches.length!==1||money(matches[0])!==money(r)||
        (nature && matches.some(l=>norm(l.natureza)!==nature))) inconsistencies.push("MOVIMENTO_LEDGER:"+r.id);
    }
  }
  const externalById=new Map(origensEstorno.map(row=>[row.id,row]));
  const reversals = new Set();
  for (const l of activeLedger) {
    const type=norm(l.tipoLancamento);
    if (type==="PAGAMENTO" && !confirmedPaymentIds.has(l.origemId)) inconsistencies.push("LEDGER_PAGAMENTO_SEM_ORIGEM:"+l.id);
    if (type==="VENDA" && !currentSaleIds.has(l.origemId)) inconsistencies.push("LEDGER_VENDA_SEM_ORIGEM:"+l.id);
    if(type==="ESTORNO"&&!ledgerIds.has(l.reversaoDeId)){
      const original=externalById.get(l.reversaoDeId),sale=salesById.get(text(l.origemId)),meta=l.metadados||{};
      const valid=original&&sale&&l.origem==="CANCELAMENTO_VENDA"&&meta.estornoEntreCaixas===true&&
        text(meta.caixaDestinoId)===boxId&&text(l.caixaId)===boxId&&text(meta.caixaOriginalId)===text(original.caixaId)&&
        text(original.caixaId)!==boxId&&text(original.caixaId)===text(sale.caixaId)&&
        text(original.clientePlataformaId)===text(box.clientePlataformaId)&&text(l.clientePlataformaId)===text(box.clientePlataformaId)&&
        text(sale.clientePlataformaId)===text(box.clientePlataformaId)&&
        text(original.vendedorAuthUid)===text(ownerUid)&&text(l.vendedorAuthUid)===text(ownerUid)&&
        text(original.origemId)===text(l.origemId)&&norm(original.tipoLancamento)==="VENDA"&&
        norm(original.statusLancamento)==="CONFIRMADO"&&norm(original.natureza)==="DEBITO"&&norm(l.natureza)==="CREDITO"&&
        money(l)===money(original)&&["CANCELADO","CANCELADA"].includes(norm(sale.statusVenda||sale.status))&&
        text(sale.cancelamentoLancamentoId)===l.id&&text(sale.cancelamentoCaixaDestinoId)===boxId&&!reversals.has(l.reversaoDeId);
      if(!valid)inconsistencies.push("ESTORNO_ORFAO:"+l.id);
      else reversals.add(l.reversaoDeId);
    }
    if (type==="ESTORNO" && ledgerIds.has(l.reversaoDeId)) {
      const original=ledger.find(row=>row.id===l.reversaoDeId);
      if (reversals.has(l.reversaoDeId) || money(l)!==money(original) ||
        !["CREDITO","DEBITO"].includes(norm(original.natureza)) || norm(l.natureza)===norm(original.natureza) ||
        (original.estornoId && original.estornoId!==l.id)) inconsistencies.push("ESTORNO_INCONSISTENTE:"+l.id);
      reversals.add(l.reversaoDeId);
    }
    if (!['CREDITO','DEBITO'].includes(norm(l.natureza)) || money(l)<0) inconsistencies.push("LEDGER_INVALIDO:"+l.id);
  }
  // A autoria original da venda não define quem atende o cliente hoje.
  // Depois de uma transferência, o cadastro operacional é a fonte canônica
  // da rota; a venda original continua vinculada ao caixa que a gerou.
  const clientsById=new Map();
  for(const client of [...clients].sort((a,b)=>
    Number(b.origemColecaoConferencia==="clientes_operacionais")-Number(a.origemColecaoConferencia==="clientes_operacionais"))) {
    for(const key of [client.id,client.clienteOperacionalId,client.clienteLegadoId].map(text).filter(Boolean)) {
      if(!clientsById.has(key)) clientsById.set(key,client);
    }
  }
  const portfolioSales=activeSales.filter(s=>{
    // A dívida encaminhada sai da rota; a venda e o ledger original ainda
    // integram os totais do caixa que efetivamente movimentou o dinheiro.
    if(s.recuperacaoCreditoId && norm(s.statusVenda || s.status)==="EM_RECUPERACAO")return false;
    const client=clientsById.get(text(s.clienteOperacionalId)) || clientsById.get(text(s.clienteId));
    if(client) {
      const canonical=text(client.vendedorAuthUid || client.vendedorUid || client.responsavelAuthUid);
      if(canonical) return !ownerUid || canonical===ownerUid;
      const legacy=text(client.vendedorId || client.responsavelId || client.usuarioId);
      if(legacy) return !ownerUid || legacy===ownerUid || sellerIds.includes(legacy);
    }
    // Só vendas realmente órfãs (sem cadastro atual) seguem o vínculo da
    // venda, sem trocar de proprietário nem ocultar dívida por inferência.
    return !ownerUid || (s.vendedorAuthUid ? s.vendedorAuthUid===ownerUid : sellerIds.includes(s.vendedorId));
  });
  const statusVenda = sale => norm(sale.statusVenda || sale.status);
  const vendaEncerrada = sale => [
    "QUITADO","QUITADA","CANCELADO","CANCELADA","FINALIZADO","FINALIZADA","ENCERRADO","ENCERRADA"
  ].includes(statusVenda(sale));
  const clienteDaVenda = sale =>
    clientsById.get(text(sale.clienteOperacionalId)) || clientsById.get(text(sale.clienteId));
  const statusCliente = client => norm(client?.statusCliente || client?.status);
  const clienteQuitado = client => !!client && ["QUITADO","QUITADA"].some(valor =>
    [norm(client.statusCliente),norm(client.status)].includes(valor));
  const saldoClienteOficial = client => {
    if (!client) return null;
    if (client.saldoDevedorCentavos !== undefined && client.saldoDevedorCentavos !== null)
      return money(client,"saldoDevedorCentavos",["saldoDevedor","saldoAtual","saldo"]);
    if (["saldoDevedor","saldoAtual","saldo"].some(k=>client[k] !== undefined && client[k] !== null))
      return money(client,"saldoDevedorCentavos",["saldoDevedor","saldoAtual","saldo"]);
    return null;
  };
  const selected=new Map(), avisosCarteira=[];
  const carteiraAtiva=[];
  // O fechamento não deve cobrar uma venda QUITADA nem uma ficha já QUITADA.
  // Se houver saldo residual contraditório, o problema é de conciliação
  // financeira e NÃO uma visita pendente que o vendedor não consegue enxergar.
  for (const sale of portfolioSales) {
    const client=clienteDaVenda(sale);
    const saldoVenda=money(sale,"saldoDevedorCentavos",["saldoDevedor","saldoAtual"]);
    // A ficha legada não participa da carteira atual e pode ter campos
    // financeiros antigos sem o esquema estrito dos documentos canônicos.
    const legadoForaDaCarteira=clientesConferidos===true &&
      client?.origemColecaoConferencia==="clientes";
    const saldoCliente=legadoForaDaCarteira
      ? (Number.isSafeInteger(client.saldoDevedorCentavos) ? client.saldoDevedorCentavos : null)
      : saldoClienteOficial(client);
    const recebidaNoCaixa=confirmedPayments.some(p=>p.vendaId===sale.id);
    const quitadaVenda=vendaEncerrada(sale);
    const quitadoCliente=clienteQuitado(client);
    // A coleção clientes_operacionais é a única origem da carteira do vendedor.
    // Contratos históricos cuja ficha existe apenas em clientes (legado) ou
    // sequer existe não podem exigir uma visita invisível no caixa ATUAL.
    // Essa separação não quita a dívida, não toca em parcelas e mantém alerta
    // de reconciliação auditável para o gestor.
    const movimentoNoCaixa=recebidaNoCaixa||visits.some(v=>v.vendaId===sale.id&&!inactive(v));
    const caixaOrigem=text(sale.caixaId || sale.idCaixa);
    const contratoDeCaixaHistorico=!!caixaOrigem&&caixaOrigem!==boxId;
    const clienteSoLegado=clientesConferidos===true && client?.origemColecaoConferencia==="clientes";
    const clienteNaoLocalizado=clientesConferidos===true && !client;
    if((clienteSoLegado||clienteNaoLocalizado)&&contratoDeCaixaHistorico&&!movimentoNoCaixa){
      const codigo=(clienteSoLegado?"CARTEIRA_LEGADA_SEM_FICHA_OPERACIONAL:":"CLIENTE_SEM_FICHA_OPERACIONAL:")+sale.id;
      avisosCarteira.push({codigo,vendaId:sale.id,
        clienteId:text(sale.clienteId || sale.clienteOperacionalId),
        clienteNome:text(client?.nome || client?.nomeCompleto || sale.clienteNome || sale.nomeCliente),
        statusVenda:statusVenda(sale),statusCliente:statusCliente(client),
        saldoVendaCentavos:saldoVenda,saldoClienteCentavos:saldoCliente,
        origemCarteira:clienteSoLegado?"LEGADA":"SEM_CADASTRO",
        bloqueiaFechamento:false});
      continue;
    }
    if(clienteNaoLocalizado && !movimentoNoCaixa && saldoVenda>1 && !quitadaVenda){
      const codigo="CLIENTE_SEM_FICHA_OPERACIONAL:"+sale.id;
      avisosCarteira.push({codigo,vendaId:sale.id,
        clienteId:text(sale.clienteId || sale.clienteOperacionalId),
        clienteNome:text(sale.clienteNome || sale.nomeCliente),
        statusVenda:statusVenda(sale),statusCliente:"CADASTRO_NAO_LOCALIZADO",
        saldoVendaCentavos:saldoVenda,saldoClienteCentavos:null,
        bloqueiaFechamento:true});
      continue;
    }
    if(quitadaVenda || quitadoCliente) {
      const contradicao=(quitadaVenda && saldoVenda>1) ||
        (quitadoCliente && (saldoVenda>1 || (saldoCliente !== null && saldoCliente>1)));
      if(contradicao) {
        const categoria=quitadaVenda ? "VENDA_ENCERRADA_COM_SALDO" : "CLIENTE_QUITADO_COM_VENDA_ABERTA";
        const motivo=categoria+":"+sale.id;
        if(!avisosCarteira.some(a=>a.codigo===motivo))
          avisosCarteira.push({codigo:motivo,vendaId:sale.id,clienteId:text(sale.clienteId || sale.clienteOperacionalId),
            clienteNome:text(client?.nome || client?.nomeCompleto || sale.clienteNome || sale.nomeCliente),
            statusVenda:statusVenda(sale),statusCliente:statusCliente(client),
            saldoVendaCentavos:saldoVenda,saldoClienteCentavos:saldoCliente});
      }
      // Preserva a visita paga NESTE caixa para o resumo de produtividade.
      // Não cria uma cobrança a pagar para uma venda quitada.
      if(!recebidaNoCaixa) continue;
    }
    if(saldoVenda<=1 && !recebidaNoCaixa) continue;
    carteiraAtiva.push(sale);
    const chave=text(sale.clienteOperacionalId || sale.clienteId || sale.id), old=selected.get(chave);
    if (!old || Number(sale.criadoEmMs || sale.dataCriacaoMs || sale.timestamp || 0)>Number(old.criadoEmMs || old.dataCriacaoMs || old.timestamp || 0)) selected.set(chave,sale);
  }
  // Contradição de saldos não é baixa fictícia nem visita pendente:
  // exige revisão da ficha e do contrato antes de fechar o caixa.
  inconsistencies.push(...avisosCarteira.filter(a=>a.bloqueiaFechamento!==false).map(a=>a.codigo));
  const route=[...selected.values()].map(sale=>{
    const parts=installments.filter(p=>p.vendaId===sale.id&&!inactive(p));
    const received=confirmedPayments.some(p=>p.vendaId===sale.id&&money(p)>0);
    const unpaidVisits=visits.filter(v=>!inactive(v)&&v.vendaId===sale.id&&norm(v.tipo || v.tipoHistorico || v.acao)==="NAO_PAGAMENTO");
    const visited=unpaidVisits.length>0;
    // Baixa automática gerencial significa "sem baixa", não visita física realizada.
    const physicallyVisited=unpaidVisits.some(v=>v.visitaRealizada!==false && v.semBaixaGerencial!==true);
    const managerialMissing=unpaidVisits.some(v=>v.semBaixaGerencial===true);
    // A primeira cobrança contratada delimita o início da rota; antecipações
    // movimentam o caixa normalmente, mas não criam visita ou previsão antes dela.
    // Com parcelas reais, usar os vencimentos e o estado de cada parcela.
    // Uma parcela integralmente quitada em outro caixa não cria visita fantasma.
    const firstDue=text(sale.dataPrimeiraCobranca || sale.primeiraCobranca).slice(0,10) || parts.map(due).filter(Boolean).sort()[0] || "";
    const started=!firstDue || firstDue<=day;
    const scheduled=started&&(parts.some(p=>due(p)&&due(p)<=day&&(!paid(p)||confirmedPayments.some(pay=>pay.parcelaId===p.id))) ||
      (parts.length===0 && firstDue===day));
    const expected=money(sale,'valorParcelaCentavos',['valorParcela','parcelaValor']) || (parts.length ? money(parts[0],'valorCentavos',['valorParcela','valor','valorPrevisto']) : 0);
    return {id:sale.id,clienteId:text(sale.clienteId || sale.clienteOperacionalId),clienteNome:text(sale.clienteNome || sale.nomeCliente || ""),required:started&&(scheduled||received||visited),received,visited,physicallyVisited,managerialMissing,expected};
  }).filter(r=>r.required);
  const initial=money(box,"saldoInicialCentavos",["valorInicial","caixaInicial","saldoInicial"]);
  // Aceitação de divergência registra auditoria, não entrada/saída física.
  const cashLedger=activeLedger.filter(l=>norm(l.tipoLancamento)!=="DIVERGENCIA_ACEITA" && !(norm(l.tipoLancamento)==="ESTORNO" && ledger.some(original=>original.id===l.reversaoDeId && norm(original.statusLancamento)==="ESTORNADO")));
  const expected=cashLedger.reduce((n,l)=>n+(norm(l.natureza)==="CREDITO"?1:-1)*money(l),initial);
  if (!Number.isSafeInteger(expected)) fail("failed-precondition","Saldo calculado inválido.");
  if (expected!==money(box,"saldoAtualCentavos",["saldoAtual","valorAtual","caixaAtual"])) inconsistencies.push("CAIXA_DIFERENTE_DO_LEDGER");
  const totals={};
  for (const [key,type] of Object.entries({totalPagamentosCentavos:"PAGAMENTO",totalVendasCentavos:"VENDA",totalIngressosCentavos:"INGRESSO",totalGastosCentavos:"GASTO",totalRetiradasCentavos:"RETIRADA",totalRecolhimentosCentavos:"RECOLHIMENTO",totalAjustesCentavos:"AJUSTE"})) totals[key]=cashLedger.filter(l=>norm(l.tipoLancamento)===type).reduce((n,l)=>n+money(l),0);
  const newSales=currentSales.filter(s=>!s.renovacao&&!s.renovada&&!norm(s.tipoVenda || s.tipo).includes('RENOV'));
  const totalVendasNovasCentavos=newSales.reduce((n,s)=>n+money(s,'valorEmprestadoCentavos',['valorEmprestado','valor','valorVenda']),0);
  const totalVendasRenovadasCentavos=currentSales.filter(s=>!newSales.includes(s)).reduce((n,s)=>n+money(s,'valorEmprestadoCentavos',['valorEmprestado','valor','valorVenda']),0);
  return {quantidadeVendas:currentSales.length,totalVendasNovasCentavos,totalVendasRenovadasCentavos,versaoCalculo:"fechamento_backend_v1",caixa:box,dataOperacional:day,caixaInicialCentavos:initial,caixaFinalEsperadoCentavos:expected,carteiraInicialCentavos:money(box,"carteiraInicialCentavos",["carteiraInicial"]),carteiraFinalCentavos:carteiraAtiva.filter(s=>!vendaEncerrada(s) && !clienteQuitado(clienteDaVenda(s))).reduce((n,s)=>n+money(s,"saldoDevedorCentavos",["saldoDevedor","saldoAtual"]),0),avisosCarteira,...totals,totalPrevistoCentavos:route.reduce((n,r)=>n+r.expected,0),totalCobrancas:route.length,totalVisitadas:route.filter(r=>r.received||r.physicallyVisited).length,totalPagas:route.filter(r=>r.received).length,totalNaoPagas:route.filter(r=>!r.received&&r.visited).length,totalSemBaixaGerencial:route.filter(r=>!r.received&&r.managerialMissing).length,pendenciasCobranca:route.filter(r=>!r.received&&!r.visited).length,pendenciasVendasIds:route.filter(r=>!r.received&&!r.visited).map(r=>r.id),pendenciasCobrancas:route.filter(r=>!r.received&&!r.visited).map(r=>({vendaId:r.id,clienteId:r.clienteId,clienteNome:r.clienteNome})),pagamentosPendentes:pendingPayments.length,aprovacoesPendentes:pendingApprovals.length,inconsistencias:inconsistencies,vendasIds:currentSales.map(s=>s.id),pagamentosIds:confirmedPayments.map(p=>p.id)};
}
module.exports={calcularConferencia};
