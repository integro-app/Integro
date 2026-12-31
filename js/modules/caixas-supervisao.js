(function (global) {
  "use strict";
  const text = v => String(v ?? "").trim(), upper = v => text(v).toUpperCase();
  const id = v => text(v?.id || v?.docId), tenantOf = v => text(v?.clientePlataformaId || v?.tenantId || v?.empresaId);
  const boxRef = v => text(v?.caixaId || v?.idCaixa || v?.caixaAtualId);
  const esc = v => text(v).replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const S = () => global.State || (typeof State !== "undefined" ? State : null);
  const user = () => S()?.getUsuario?.() || {}, tenant = () => text(S()?.getTenantId?.() || tenantOf(user()));
  const access = () => global.IntegroAcesso?.acessoUsuario?.(user()) || {};
  const allowed = () => !!tenant() && ['master_local','gerente','supervisor','financeiro','auditor','administrativo'].includes(access().perfil);
  function temVetoAoFechamento(usuario) {
    return [usuario.permissoesCargo, usuario.permissoes, usuario.permissoesUsuario].some(p =>
      p && (p.caixas === false || p['caixas.fechar'] === false ||
        p.caixas?.ver === false || p.caixas?.fechar === false || p.caixas?.podeFecharCaixa === false));
  }
  const podeGerir = acao => {
    // O papel gerencial não sobrepõe uma revogação que o servidor já respeita.
    if(acao==='fechar' && temVetoAoFechamento(user()))return false;
    const grants=[user().permissoesCargo,user().permissoes,user().permissoesUsuario].filter(Boolean);
    if(grants.some(p=>p.caixas===false||p['caixas.'+acao]===false||p.caixas?.ver===false||
      p.caixas?.[acao]===false||(acao==='reabrir'&&(p.caixas?.podeReabrirCaixa===false||p.financeiro?.podeReabrirCaixa===false))))return false;
    if(['master_local','gerente','supervisor'].includes(access().perfil))return true;
    if(acao==='revisar')return false;
    if(access().perfil!=='financeiro')return false;
    if(acao==='reabrir'&&!grants.some(p=>p.caixas?.podeReabrirCaixa===true||p.financeiro?.podeReabrirCaixa===true))return false;
    return global.IntegroAcesso?.pode?.(user(),'caixas.'+acao,{clientePlataformaId:tenant()})===true;
  };
  const num = v => typeof v === 'string' && v.includes(',') ? Number(v.replace(/[^\d,-]/g,'').replace(',','.')) || 0 : Number(v) || 0;
  function amount(v, names, fallback = 0) {
    for (const name of names) {
      if (v?.[name+'Centavos'] != null) return Math.round(num(v[name+'Centavos']));
      if (v?.[name] != null) return Math.round(num(v[name])*100);
    }
    return fallback;
  }
  const cash = v => v == null ? 'Não registrado' : (v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const openBox = v => ['ABERTO','REABERTO'].includes(upper(v.status)) && v.ativo !== false;
  const caixaFechado = caixa => ['FECHADO','FECHADA'].includes(upper(caixa.status)) ||
    (upper(caixa.status)==='DIVERGENTE'&&caixa.ativo===false&&caixa.fechado===true&&
      caixa.divergenciaAceita===true&&upper(caixa.statusTratamentoDivergencia)==='ACEITA'&&!!caixa.tratamentoDivergenciaId);
  const rotulosSituacaoCaixa = {ABERTO:'Aberto',PARCIAL:'Parcial',FECHADO:'Fechado',CONFERENCIA:'Em conferência',REVISAO:'Em revisão'};
  function estadoCaixasDoDia(caixas){
    if(!caixas.length)return '';
    if(caixas.some(caixa=>!openBox(caixa)&&!caixaFechado(caixa)))return 'CONFERENCIA';
    if(caixas.some(openBox)&&caixas.some(caixaFechado))return 'PARCIAL';
    return caixas.some(openBox)?'ABERTO':'FECHADO';
  }
  function day(value) {
    if (!value) return '';
    if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0,10) : '';
    const date = value.toDate?.() || new Date((value.seconds || value._seconds || 0)*1000);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}) : '';
  }
  const boxDay = b => day(b.dataOperacional || b.dataCaixa || b.dataAbertura || b.abertoEm);
  const dateBR = value => { const iso = day(value); return iso ? iso.split('-').reverse().join('/') : '—'; };
  function dateTime(value) {
    if (!value) return '—';
    const date = value.toDate?.() || (value.seconds || value._seconds ? new Date((value.seconds || value._seconds)*1000) : new Date(value));
    return Number.isFinite(date.getTime()) ? date.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}) : '—';
  }
  function dataRegistroJornada(v,caixa){
    const operacao=day(v.dataOperacional||v.dataCaixa);
    const registro= v.criadoEm||v.dataHora||v.dataPagamento||v.dataOperacional;
    return {data:registro,operacao,caixa:boxDay(caixa),diaRegistro:day(registro)};
  }
  // Uma baixa pode gerar vários documentos de parcela na mesma transação.
  // Agrupamento exclusivamente visual: nunca somar contratos, caixas ou
  // operações distintas só porque o horário mostrado na tela é igual.
  function instantePagamento(value){
    if(!value)return '';
    const seconds=value.seconds??value._seconds;
    const nanos=value.nanoseconds??value._nanoseconds;
    if(Number.isSafeInteger(seconds)&&Number.isInteger(nanos)&&nanos>=0&&nanos<1e9)
      return seconds+':'+nanos;
    if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,9}(?:Z|[+-]\d{2}:\d{2})$/.test(value)){
      const ms=Date.parse(value);
      if(Number.isFinite(ms))return Math.floor(ms/1000)+':'+Number(value.match(/\.(\d{3,9})/)[1].padEnd(9,'0'));
    }
    return '';
  }
  function pagamentosExibicaoCaixa(payments){
    const groups=new Map(), rows=[];
    const inserir=(v,valor,registro,agrupavel)=>{
      const venda=text(v.vendaId||v.idVenda),cliente=text(v.clienteOperacionalId||v.clienteId);
      const parcela=text(v.parcelaId||v.idParcela),caixa=boxRef(v),empresa=tenantOf(v);
      const vendedor=text(v.vendedorAuthUid||v.vendedorUid||v.vendedorId);
      const key=agrupavel&&registro&&empresa&&caixa&&venda&&cliente&&parcela&&vendedor&&Number.isSafeInteger(valor)&&valor>0
        ?JSON.stringify([empresa,caixa,vendedor,venda,cliente,day(v.dataOperacional||v.dataCaixa),registro]):'';
      const row={v,valor,parcela};
      if(!key){rows.push(row);return;}
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(row);
    };
    for(const v of payments||[]){
      const valor=amount(v,['valorRecebido','valorPago','valor'],null);
      const criada=instantePagamento(v.criadoEm),atualizada=instantePagamento(v.atualizadoEm);
      const anterior=v.valorAnteriorCentavos,delta=v.deltaCentavos;
      // Uma parcela já recebida neste caixa pode ter recebido um complemento
      // na quitação. Separar somente quando o incremento está comprovado.
      if(criada&&atualizada&&criada!==atualizada&&Number.isSafeInteger(anterior)&&anterior>0&&
         Number.isSafeInteger(delta)&&delta>0&&anterior+delta===valor){
        inserir({...v,recebimentoAnteriorAcumulado:true},anterior,criada,false);
        inserir({...v,criadoEm:v.atualizadoEm},delta,atualizada,true);
      }else{
        const unchanged=anterior===valor&&delta===0;
        inserir(v,valor,criada,!!criada&&(!atualizada||criada===atualizada||unchanged));
      }
    }
    for(const group of groups.values()){
      // Uma parcela repetida significa que não há vínculo inequívoco.
      const soma=group.reduce((total,item)=>total+item.valor,0);
      if(group.length<2||new Set(group.map(item=>item.parcela)).size!==group.length||!Number.isSafeInteger(soma)){
        rows.push(...group);continue;
      }
      const primeiro=group.find(item=>item.v.clienteNome||item.v.nomeCliente)||group[0];
      rows.push({v:{...primeiro.v,quantidadeParcelasAgrupadas:group.length},valor:soma});
    }
    return rows;
  }
  function notaRecebimentoAgrupado(v){
    return v.quantidadeParcelasAgrupadas>1?'<small>'+v.quantidadeParcelasAgrupadas+' parcelas na mesma baixa</small>':
      v.recebimentoAnteriorAcumulado?'<small>Recebimento anterior acumulado</small>':'';
  }
  function dataRegistroJornadaHtml(info){
    const hora=typeof info.data==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(info.data)?dateBR(info.data):dateTime(info.data);
    return `<span>Caixa de ${esc(dateBR(info.caixa))}</span>`+
      (hora!=='—'?`<small class="cx-record-posted">Registrado em ${esc(hora)}</small>`:'')+
      (info.operacao&&info.operacao!==info.caixa?`<small class="cx-record-date-warning">Data operacional informada: ${esc(dateBR(info.operacao))} · conferir.</small>`:'');
  }
  const identities = b => new Set([b.vendedorAuthUid,b.vendedorUid,b.vendedorId,b.usuarioId].filter(Boolean).map(text));
  function owned(record, box) {
    const canonical = text(record.vendedorAuthUid || record.vendedorUid);
    if (canonical) return identities(box).has(canonical);
    const owner = text(record.vendedorId || record.usuarioId);
    return owner ? identities(box).has(owner) : boxRef(record) === id(box);
  }
  function effective(v) {
    return v.excluido !== true && v.cancelado !== true && v.estornado !== true && !v.optimistic &&
      !['CANCELADO','CANCELADA','ESTORNADO','ESTORNADA','PENDENTE','PENDENTE_APROVACAO','AGUARDANDO','PROCESSING','QUEUED','FAILED','SINCRONIZANDO','REJEITADO','REJEITADA'].includes(upper(v.statusSync || v.statusVenda || v.statusSolicitacao || v.status));
  }
  const unique = list => [...new Map(list.map((v,i) => [id(v) || 'item:'+i,v])).values()];
  const kind = v => global.IntegroMovimentacoesView?.type?.(v) || upper(v.tipo || v.tipoSolicitacao || v.tipoMovimentacao).replace('DESPESA','GASTO').replace('RETIRO','RETIRADA').replace('RECOLHIDO','RECOLHIMENTO');
  // Caixa aberto e Dashboard compartilham a conferência do backend. A
  // projeção antiga ou a soma bruta de vendas pode incluir crédito já encaminhado.
  function conferenciaAbertaValida(box,snap){
    if(!openBox(box)||!snap?.conferenciaId||snap.versaoCalculo!=="fechamento_backend_v1")return null;
    const source=snap.caixa||{},boxId=text(snap.caixaId||source.id||source.caixaId),empresa=text(snap.clientePlataformaId||source.clientePlataformaId);
    const owner=text(snap.vendedorAuthUid||source.vendedorAuthUid||snap.vendedorId||source.vendedorId);
    if(boxId!==id(box)||empresa!==tenantOf(box)||!identities(box).has(owner)||day(snap.dataOperacional)!==boxDay(box))return null;
    const campos=["carteiraInicialCentavos","carteiraFinalCentavos","totalPagamentosCentavos","totalVendasCentavos","totalVendasNovasCentavos","totalVendasRenovadasCentavos","totalIngressosCentavos","totalGastosCentavos","totalRetiradasCentavos","totalRecolhimentosCentavos","totalPrevistoCentavos","totalCobrancas","totalVisitadas","totalPagas","totalNaoPagas"];
    if(campos.some(k=>!Number.isSafeInteger(snap[k])||snap[k]<0)||snap.totalVendasNovasCentavos+snap.totalVendasRenovadasCentavos!==snap.totalVendasCentavos)return null;
    if(global.IntegroMasterLocalMetrics?.validarConferenciaDashboard&&!global.IntegroMasterLocalMetrics.validarConferenciaDashboard(box,snap,tenantOf(box)))return null;
    return snap;
  }
  function model(box, data = {}) {
    const sameTenant = v => tenantOf(v) === tenantOf(box);
    const linked = list => unique((list || []).filter(v => sameTenant(v) && boxRef(v) === id(box) && owned(v,box) && effective(v)));
    const sales = linked(data.sales), payments = linked(data.payments), moves = linked(data.moves), visits = linked(data.visits);
    const sum = (list,names) => list.reduce((total,v) => total + amount(v,names),0);
    const sumType = type => sum(moves.filter(v => kind(v) === type),['valor','valorTotal','valorPago']);
    const closure = data.closure && owned(data.closure,box) && sameTenant(data.closure) && boxRef(data.closure) === id(box) ? data.closure : null;
    const frozen = !openBox(box) ? closure : null;
    const oficial=conferenciaAbertaValida(box,data.conferencia);
    const fonte=frozen||oficial;
    const pick = (key,value) => fonte?.[key] != null ? num(fonte[key]) : value;
    const received = pick('totalPagamentosCentavos',sum(payments,['valorRecebido','valorPago','valor']));
    const loans = pick('totalVendasCentavos',sum(sales,['valorEmprestado','valorLiberado','valorPrincipal','valor']));
    const initial = fonte?.caixaInicialCentavos ?? amount(box,['saldoInicial','valorInicial','caixaInicial'],null);
    const income = pick('totalIngressosCentavos',sumType('INGRESSO'));
    const expenses = pick('totalGastosCentavos',sumType('GASTO'));
    const withdrawals = pick('totalRetiradasCentavos',sumType('RETIRADA'));
    const collected = pick('totalRecolhimentosCentavos',sumType('RECOLHIMENTO'));
    const adjustments = pick('totalAjustesCentavos',sumType('AJUSTE'));
    const calculated = fonte?.caixaFinalEsperadoCentavos ?? (initial === null ? null : initial + received + income - loans - expenses - withdrawals - collected + adjustments);
    // Não transformar cache incompleto em saldo oficial; somente o documento do caixa
    // ou o fechamento confirmado podem fornecer valor atual persistido.
    const current = !openBox(box) ? amount(box,['valorRealFechamento','valorFisicoFechamento','saldoAtual','valorAtual'],frozen?.caixaFinalInformadoCentavos ?? null) : amount(box,['saldoAtual','valorAtual','caixaAtual'],null);
    const final = openBox(box) ? null : amount(box,['valorRealFechamento','valorFisicoFechamento'],
      frozen?.caixaFinalInformadoCentavos ?? current);
    const portfolio = unique((data.portfolio || []).filter(v => sameTenant(v) && owned(v,box) && effective(v) &&
      !(v.recuperacaoCreditoId&&upper(v.statusVenda||v.status)==="EM_RECUPERACAO") &&
      !["QUITADO","QUITADA","CANCELADO","CANCELADA","FINALIZADO","FINALIZADA","ENCERRADO","ENCERRADA"].includes(upper(v.statusVenda||v.status))));
    const pendente=!!data.conferenciaSolicitada&&!oficial&&openBox(box);
    const walletInitial = fonte?.carteiraInicialCentavos ?? (pendente?null:amount(box,['carteiraInicial'],null));
    const wallet = fonte?.carteiraFinalCentavos ?? (pendente?null:!openBox(box) ? amount(box,['carteiraFinal'],null) : data.portfolioReady ? sum(portfolio,['saldoDevedor','saldoAtual','valorAberto']) : amount(box,['carteiraFinal'],null));
    let expected = null, clients = null, visited = null, paid = null, unpaid = null;
    if(oficial){
      clients=oficial.totalCobrancas;visited=oficial.totalVisitadas;paid=oficial.totalPagas;unpaid=oficial.totalNaoPagas;expected=oficial.totalPrevistoCentavos;
    }else if (!pendente && openBox(box) && data.portfolioReady && global.IntegroVendedorOperacao?.montarCarteira) {
      const seller = {id:box.vendedorId,authUid:box.vendedorAuthUid || box.vendedorUid,clientePlataformaId:tenantOf(box)};
      const route = global.IntegroVendedorOperacao.montarCarteira({vendas:portfolio.map(v=>({...v,saldoDevedor:amount(v,["saldoDevedor","saldoAtual","valorAberto"])/100,valorParcela:amount(v,["valorParcela"])/100})),parcelas:(data.installments || []).map(v=>({...v,valorParcela:amount(v,["valorParcela","valor"])/100,valorPago:amount(v,["valorPago"])/100})),pagamentosHoje:payments.map(v=>({...v,valorPago:amount(v,["valorPago","valorRecebido","valor"])/100})),historico:visits,usuario:seller,caixaId:id(box),hoje:boxDay(box)}).filter(v => v.comCobrancaHoje || v.pagoHoje || v.naoPagoHoje);
      expected = route.reduce((total,v) => total + Math.round(num(v.valorParcela)*100),0);
      const byClient = new Map();
      route.forEach(v => { const key = text(v.clienteId || v.vendaId); const current = byClient.get(key) || {visited:false,paid:false,unpaid:false};current.visited ||= v.pagoHoje || v.naoPagoHoje;current.paid ||= v.pagoHoje;current.unpaid ||= v.naoPagoHoje;byClient.set(key,current); });
      clients = byClient.size;visited = [...byClient.values()].filter(v=>v.visited).length;paid = [...byClient.values()].filter(v=>v.paid).length;unpaid = [...byClient.values()].filter(v=>v.unpaid&&!v.paid).length;
    } else if (frozen) {
      clients = frozen.totalCobrancas ?? null;visited = frozen.totalVisitadas ?? null;paid = frozen.totalPagas ?? null;unpaid = frozen.totalNaoPagas ?? null;expected = frozen.totalPrevistoCentavos ?? frozen.snapshotAuditoria?.totalPrevistoCentavos ?? null;
    }
    const semBaixaGerencial=pick('totalSemBaixaGerencial',visits.filter(v=>v.semBaixaGerencial===true).length);
    const newSales = sales.filter(v => !v.renovacao && !v.renovada && !upper(v.tipoVenda || v.tipo).includes('RENOV'));
    return {box,initial,current,final,fechamento:frozen,calculated,walletInitial,wallet,received,loans,income,expenses,withdrawals,collected,adjustments,sales,payments,moves,visits,expected,clients,visited,paid,unpaid,semBaixaGerencial,
      salesCount:pick('quantidadeVendas',!openBox(box)&&loans>0&&!sales.length?null:sales.length),newSales:pick('totalVendasNovasCentavos',!openBox(box)&&loans>0&&!sales.length?null:sum(newSales,['valorEmprestado','valorLiberado','valorPrincipal','valor'])),renewedSales:pick('totalVendasRenovadasCentavos',!openBox(box)&&loans>0&&!sales.length?null:sum(sales.filter(v=>!newSales.includes(v)),['valorEmprestado','valorLiberado','valorPrincipal','valor'])),
      progress:clients ? Math.round(visited/clients*100) : clients === 0 ? 0 : null};
  }
  const overview = new Map(), pending = new Set();
  const leiturasCaixaEmCurso = new Map();
  const contextoCaixas = () => {
    const a=access();
    return [tenant(),a.authUid || user().authUid,a.perfil,(a.equipeIds || []).join(','),
      global.firebase?.auth?.()?.currentUser?.uid || ''].join('|');
  };
  const assinaturaCaixa = box => JSON.stringify([box.status,box.atualizadoEm,box.saldoAtualCentavos,
    box.ativo,box.revisaoAtiva,box.equipeId,box.vendedorAuthUid,box.vendedorId]);
  let overviewLoads = 0;
  let clientesJornada = null;
  let viradaScoreJornada = null;
  const filtrosClientesJornada = [
    ['recebidos','Recolhidos','green'],['nao-pagos','Não pagos','rose'],['pendentes','Pendentes','amber']
  ];
  const ui = {context:'',team:'',status:'',search:'',order:'name',equipesFiltro:'ativas',detail:'',box:'',teamDay:'',teamRecords:'',tab:'resumo',records:'todos',recordsSearch:'',selected:new Set(),selectedBoxes:new Set(),expandedTeams:new Set(),financeMetricsExpanded:false,recoveryMetricsExpanded:false,history:[],data:null,loading:false,error:'',revision:0,actionBusy:false,actionMessage:'',actionError:false};
  function syncContext() {
    const key = contextoCaixas();
    if(key!==ui.context){clientesJornada=null;pararObservacaoCaixas();}
    if (key !== ui.context) { estrutura={context:key,loaded:false,loading:false,error:'',caixasAttempted:false,caixasLoading:false,caixasChecked:false,caixasError:'',caixasIds:new Set(),equipes:[],usuarios:[]}; Object.assign(ui,{context:key,team:'',status:'',search:'',order:'name',equipesFiltro:'ativas',detail:'',box:'',teamDay:'',teamRecords:'',selected:new Set(),selectedBoxes:new Set(),expandedTeams:new Set(),financeMetricsExpanded:false,recoveryMetricsExpanded:false,history:[],data:null,error:'',loading:false,actionBusy:false,actionMessage:'',actionError:false});ui.revision++;overview.clear();leiturasCaixaEmCurso.clear();verifiedBoxes.clear();caixasInexistentesServidor.clear();caixasFalhaConferencia.clear(); }
  }
  // A lista de equipes vem do Firestore via caixas.js, não de um global
  // opcional que pode não existir na rota Master Local.
  let estrutura={context:'',loaded:false,loading:false,error:'',caixasAttempted:false,caixasLoading:false,caixasChecked:false,caixasError:'',caixasIds:new Set(),equipes:[],usuarios:[]};
  // Vínculos antigos podem usar equipe principal, lista ou objeto; nunca
  // associar vendedor por nome quando existem IDs explícitos diferentes.
  const equipeNomeNormalizado = v => text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
  function vendedorPertenceEquipe(v,e,lista=[]) {
    if(tenantOf(v)!==tenantOf(e))return false;
    const referencias=[v.equipeId,v.timeId,v.unidadeId,
      ...(Array.isArray(v.equipesIds)?v.equipesIds:[]),
      ...(Array.isArray(v.equipeIds)?v.equipeIds:[]),
      ...(Array.isArray(v.equipes)?v.equipes:[]),
      v.equipe&&typeof v.equipe==='object'?v.equipe:null]
      .map(item=>text(typeof item==='object'?(item?.id||item?.equipeId):item)).filter(Boolean);
    // O cadastro oficial de Equipes também mantém vendedoresIds.
    const usuariosEquipe=[...(Array.isArray(e.vendedoresIds)?e.vendedoresIds:[]),
      ...(Array.isArray(e.usuariosIds)?e.usuariosIds:[])]
      .map(item=>text(typeof item==='object'?(item?.id||item?.usuarioId):item)).filter(Boolean);
    const identidadesVendedor=[id(v),v.authUid,v.uid].map(text).filter(Boolean);
    if(referencias.length||usuariosEquipe.length)
      return referencias.includes(id(e))||usuariosEquipe.some(ref=>identidadesVendedor.includes(ref));
    const nome=equipeNomeNormalizado(v.equipeNome||v.nomeEquipe||v.timeNome||v.unidadeNome||
      (typeof v.equipe==='string'?v.equipe:''));
    if(!nome||nome!==equipeNomeNormalizado(e.nome||e.nomeEquipe))return false;
    // Nomes iguais em duas equipes não autorizam uma associação ambígua.
    return lista.filter(item=>equipeNomeNormalizado(item.nome||item.nomeEquipe)===nome).length===1;
  }
  function vendedorAtivo(v) {
    const perfil=upper(v.tipoUsuario||v.tipo||v.perfil);
    const cargo=upper(v.cargoNome||v.cargo||v.funcao);
    const ehVendedor=perfil==='VENDEDOR'||(
      (!perfil||['USUARIO_CLIENTE','USUARIOCLIENTE','OPERADOR','CLIENTE','COLABORADOR'].includes(perfil))&&cargo==='VENDEDOR');
    return ehVendedor&&v.excluido!==true&&v.ativo!==false&&v.acessoLiberado!==false&&
      !['INATIVO','BLOQUEADO','SUSPENSO'].includes(upper(v.status));
  }
  function equipeAtiva(e) {
    return e.ativo!==false&&!['INATIVA','INATIVO','BLOQUEADA','BLOQUEADO','SUSPENSA'].includes(upper(e.status));
  }
  function rows(incluirInativas=false) {
    if(!allowed())return [];
    const lista=estrutura.loaded?estrutura.equipes:[];
    return lista.filter(e=>tenantOf(e)===tenant()&&e.excluido!==true&&
      (incluirInativas||equipeAtiva(e))&&
      global.IntegroAcesso?.validarEscopo?.(access(),{equipeId:id(e)})!==false)
      .map(e=>({id:id(e),nome:text(e.nome||e.nomeEquipe||id(e)),equipe:e,ativa:equipeAtiva(e),caixas:[],
        vendedores:estrutura.usuarios.filter(v=>vendedorAtivo(v)&&vendedorPertenceEquipe(v,e,lista))}));
  }
  // Limitar a espera da interface: Firestore pode manter uma leitura pendente
  // quando a conexão oscila. Uma resposta tardia não confirma a tentativa expirada.
  async function consultaComPrazo(leitura, rotulo, prazo=12000){
    let timer;
    try {
      return await Promise.race([leitura,new Promise((_,reject)=>{
        timer=global.setTimeout(()=>reject(Error('Tempo limite ao consultar '+rotulo+'. Tente novamente.')),prazo);
      })]);
    }finally{global.clearTimeout(timer);}
  }
  function equipesPermitidas(equipes){
    return equipes.filter(e=>tenantOf(e)===tenant()&&e.excluido!==true&&
      global.IntegroAcesso?.validarEscopo?.(access(),{equipeId:id(e)})!==false)
      .map(e=>({id:id(e),nome:text(e.nome||e.nomeEquipe||id(e))}));
  }
  async function consultarCaixasEquipes(permitidas, atual){
    const resultados=[];
    for(let pos=0;pos<permitidas.length;pos+=3){
      if(!atual())break;
      const lote=permitidas.slice(pos,pos+3);
      const respostas=await Promise.all(lote.map(async row=>{
        try{return {row,caixas:await consultaComPrazo(query('caixas','equipeId',text(row.id),text(row.id)),row.nome)};}
        catch(error){return {row,error};}
      }));
      resultados.push(...respostas);
      // Sem confirmação integral, parar em vez de esperar novos lotes
      // numa conexão já indisponível.
      if(respostas.some(r=>r.error))break;
    }
    return resultados;
  }
  async function carregarEstrutura(forcar=false, revalidarNaEntrada=false){
    syncContext();
    const leitura=estrutura;
    const empresa=tenant();
    if(estrutura.loading||(!forcar&&estrutura.loaded))return;
    estrutura.loading=true;estrutura.error='';
    estrutura.versao=(estrutura.versao||0)+1;
    const versao=estrutura.versao, contexto=contextoCaixas();
    const atual=()=>leitura===estrutura&&versao===leitura.versao&&contexto===contextoCaixas()&&allowed();
    estrutura.prefetchCaixas=null;
    if(forcar){estrutura.caixasAttempted=true;estrutura.caixasChecked=false;estrutura.caixasError='';estrutura.caixasLoading=false;}
    render();
    try{
      const db=global.db&&typeof global.db!=='function'?global.db:global.firebase?.firestore?.();
      if(!db)throw Error('Firestore indisponível.');
      const consulta=async nome=>{
        const snap=await consultaComPrazo(db.collection(nome).where('clientePlataformaId','==',empresa)
          .limit(1000).get({source:'server'}),nome);
        if(snap.docs.length>=1000)throw Error('Limite de 1.000 registros atingido em '+nome+'. Consulte o suporte para paginação segura.');
        return snap.docs.map(d=>({id:d.id,...d.data()}))
          .filter(v=>tenantOf(v)===empresa&&v.excluido!==true);
      };
      // Caixas dependem somente da lista de equipes autorizadas, não da
      // consulta de vendedores. Antecipar essas leituras, sem liberar ações
      // ou exibir indicadores até as três consultas estarem confirmadas.
      const equipesLeitura=consulta('equipes').then(equipes=>{
        if(atual()&&telaCaixasAtiva())leitura.prefetchCaixas={versao,promise:consultarCaixasEquipes(equipesPermitidas(equipes),atual).catch(error=>({error}))};
        return equipes;
      });
      const [equipes,usuarios]=await Promise.all([equipesLeitura,consulta('usuarios')]);
      if(!atual())return;
      estrutura.equipes=equipes;estrutura.usuarios=usuarios;estrutura.loaded=true;
      if(revalidarNaEntrada||!forcar)estrutura.caixasAttempted=false;
    }catch(error){
      if(!atual())return;
      estrutura.prefetchCaixas=null;
      estrutura.versao++;
      estrutura.error=text(error?.message||'Falha na consulta das equipes.');
      if(!revalidarNaEntrada)estrutura.loaded=false;
    }finally{if(leitura===estrutura){leitura.loading=false;render();}}
  }
  // Consulta inicial real: a tela não deve depender do cache legado para
  // identificar quais caixas pertencem a cada equipe da empresa.
  async function carregarCaixasServidor(forcar=false) {
    if(!estrutura.loaded||estrutura.loading||
      (estrutura.caixasLoading&&estrutura.caixasVersao===estrutura.versao)||(!forcar&&estrutura.caixasAttempted))return;
    const leitura=estrutura, versao=estrutura.versao;
    const contexto=contextoCaixas();
    const atual=()=>leitura===estrutura&&versao===estrutura.versao&&contexto===contextoCaixas()&&allowed();
    estrutura.caixasAttempted=true;
    estrutura.caixasLoading=true;
    estrutura.caixasVersao=versao;
    estrutura.caixasChecked=false;
    estrutura.caixasError='';
    render();
    try {
      const permitidas=rows(true);
      const falhas=[];
      const idsConsultados=new Set();
      // Reutilizar exclusivamente a leitura antecipada desta mesma revisão.
      const prefetch=estrutura.prefetchCaixas;
      estrutura.prefetchCaixas=null;
      const resultados=prefetch?.versao===versao?await prefetch.promise:await consultarCaixasEquipes(permitidas,atual);
      if(!atual())return;
      if(resultados.error)throw resultados.error;
      if(resultados.some((r,i)=>text(r.row.id)!==text(permitidas[i]?.id))||
        (resultados.length!==permitidas.length&&!resultados.some(r=>r.error)))
        throw Error('A lista de equipes mudou durante a consulta. Atualize os dados.');
      for(const result of resultados){
        if(result.error)falhas.push(text(result.row.nome)+': '+text(result.error.message));
        else result.caixas.forEach(caixa=>{idsConsultados.add(id(caixa));rememberServerBox(caixa);});
      }
      if(!atual())return;
      if(!falhas.length){
        // A consulta completa é a fonte de verdade para caixas com equipeId.
        // Retirar documentos antigos do cache quando não existem mais no servidor.
        const permitidos=new Set(permitidas.map(row=>text(row.id)));
        for(const [key,box] of verifiedBoxes){
          if(permitidos.has(text(box.equipeId))&&!idsConsultados.has(key)){
            verifiedBoxes.delete(key);overview.delete(key);
          }
        }
        estrutura.caixasIds=idsConsultados;
        estrutura.caixasSincronizadosEm=Date.now();
      }
      estrutura.caixasChecked=!falhas.length;
      estrutura.caixasError=falhas.length?
        'Falha na conferência de '+falhas.length+' equipe(s). '+falhas[0]:'';
    }catch(error){
      if(atual()){
        estrutura.caixasChecked=false;
        estrutura.caixasError=text(error?.message||'Não foi possível consultar os caixas.');
      }
    }finally {
      if(leitura===estrutura&&leitura.caixasVersao===versao){leitura.caixasLoading=false;render();}
    }
  }
  // A lista pode manter um snapshot de antes do fechamento. Leituras autenticadas
  // diretamente do Firestore prevalecem sobre State, CX e resumos de equipe.
  // O cache fica isolado por contexto (empresa + usuário) e nunca grava no banco.
  const verifiedBoxes = new Map();
  const caixasInexistentesServidor = new Set();
  const caixasFalhaConferencia = new Set();
  const caixasObservados = new Map();

  function pararObservacaoCaixas(){
    for(const cancelar of caixasObservados.values())cancelar();
    caixasObservados.clear();
  }

  function telaCaixasAtiva(){
    return !!global.document?.getElementById('caixas')?.classList?.contains('active');
  }

  function observarFechamentos(){
    if(!telaCaixasAtiva()){pararObservacaoCaixas();return;}
    const atuais=new Set([...verifiedBoxes.values()].filter(box=>openBox(box)||id(box)===ui.box).map(id));
    for(const [caixaId,cancelar] of caixasObservados){
      if(!atuais.has(caixaId)){cancelar();caixasObservados.delete(caixaId);}
    }
    const db=global.db&&typeof global.db!=='function'?global.db:global.firebase?.firestore?.();
    if(!db)return;
    const contexto=ui.context;
    for(const caixaId of atuais){
      if(caixasObservados.has(caixaId))continue;
      const ref=db.collection('caixas').doc(caixaId);
      if(typeof ref.onSnapshot!=='function')continue;
      const cancelar=ref.onSnapshot({includeMetadataChanges:true},snapshot=>{
        if(contexto!==ui.context||!allowed()||!telaCaixasAtiva()||!snapshot.exists||
          snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
        const conhecido=verifiedBoxes.get(caixaId);
        const caixa={...snapshot.data(),id:snapshot.id};
        if(!conhecido||tenantOf(caixa)!==tenant()||text(caixa.equipeId)!==text(conhecido.equipeId)||
          (upper(caixa.status)===upper(conhecido.status)&&caixa.ativo===conhecido.ativo))return;
        if(rememberServerBox(caixa)!==caixa)return;
        overview.delete(caixaId);
        estrutura.caixasSincronizadosEm=Date.now();
        ui.history=ui.history.map(item=>id(item)===caixaId?caixa:item);
        if(ui.box===caixaId)void selectBox(caixaId);
        else render();
      },()=>caixasObservados.delete(caixaId));
      caixasObservados.set(caixaId,cancelar);
    }
  }

  function revalidarCaixasVisiveis(){
    if(!allowed()||!telaCaixasAtiva()){pararObservacaoCaixas();return;}
    syncContext();
    if(estrutura.caixasAttempted)return carregarCaixasServidor(true);
    return render();
  }
  function stampMillis(value) {
    if (!value) return 0;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (Number.isFinite(value.seconds)) return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Date.parse(value) || 0;
    return 0;
  }
  function rememberServerBox(box) {
    const key=id(box);
    if (!key || tenantOf(box)!==tenant()) return box;
    const old=verifiedBoxes.get(key);
    const oldTime=stampMillis(old?.atualizadoEm || old?.fechadoEm || old?.reabertoEm);
    const newTime=stampMillis(box.atualizadoEm || box.fechadoEm || box.reabertoEm);
    // Uma consulta atrasada nunca pode reabrir visualmente um caixa já fechado.
    if (old && oldTime && (!newTime || newTime < oldTime)) return old;
    verifiedBoxes.set(key,box);
    if(estrutura.caixasChecked)estrutura.caixasIds.add(key);
    caixasInexistentesServidor.delete(key);
    caixasFalhaConferencia.delete(key);
    return box;
  }
  function teamBoxes(row, extra = []) {
    // Extra vem de consulta ao servidor; caso já exista um estado comprovadamente
    // mais recente, mantê-lo. A ordem da deduplicação é intencional.
    extra.forEach(rememberServerBox);
    const sellerIds = new Set((row.vendedores || []).flatMap(v => [v.id,v.authUid,v.uid]).filter(Boolean).map(text));
    // unique() usa Map e preserva o ÚLTIMO registro: por isso a leitura
    // comprovada pelo servidor precisa ficar por último, nunca primeiro.
    const all = unique([...(global.CX?.caixas || []),...(S()?.getCaixas?.() || []),...(row.caixas || []),...verifiedBoxes.values()]);
    return all.filter(b => !caixasInexistentesServidor.has(id(b)) && tenantOf(b) === tenant() &&
      b.excluido !== true && upper(b.status) !== 'ANULADO_DUPLICIDADE' && (b.equipeId ? text(b.equipeId) === text(row.id) && (!estrutura.caixasChecked||estrutura.caixasIds.has(id(b))) : [...identities(b)].some(v=>sellerIds.has(v))))
      .sort((a,b) => boxDay(b).localeCompare(boxDay(a)) || id(b).localeCompare(id(a)));
  }
  function cachedData() { return {sales:global.CX?.vendas || S()?.getVendas?.() || [],payments:global.CX?.pagamentos || S()?.getPagamentos?.() || [],moves:global.CX?.solicitacoes || S()?.getSolicitacoes?.() || []}; }
  function card() { return global.document.getElementById('caixas')?.querySelector('.section-card'); }
  const badge = estado => `<span class="cx-state ${estado==='ABERTO'?'open':['CONFERENCIA','PARCIAL','REVISAO'].includes(estado)?'divergent':'closed'}">${rotulosSituacaoCaixa[estado]}</span>`;
  // Status do documento e autorização de login são verificações diferentes.
  // Avisar o gestor quando o caixa parece aberto, mas o UID cadastrado não
  // corresponde ao vendedor ou a flag de atividade está desligada.
  function avisoVinculoCaixa(row, box) {
    if (!["ABERTO", "REABERTO"].includes(upper(box?.status))) return "";
    if (box.ativo === false) return "Caixa aberto, porém inativo para login";
    const vendedor = (row.vendedores || []).find(v => text(v.id) === text(box.vendedorId));
    const uidUsuario = text(vendedor?.authUid || vendedor?.uid);
    const uidCaixa = text(box.vendedorAuthUid || box.vendedorUid);
    if (uidUsuario && uidCaixa && uidUsuario !== uidCaixa)
      return "Caixa aberto com vínculo de usuário divergente";
    return "";
  }
  function avisosDuplicidadePorVendedor(row, history = []) {
    const grupos = new Map();
    const vendedores = row.vendedores || [];
    for (const caixa of history.filter(openBox)) {
      const seller = vendedores.find(v =>
        (text(v.id) && text(v.id) === text(caixa.vendedorId)) ||
        (text(v.authUid || v.uid) && [caixa.vendedorAuthUid,caixa.vendedorUid].some(uid=>text(uid)===text(v.authUid || v.uid)))
      );
      // A identidade da conta, não o nome, define o agrupamento. IDs sem
      // vínculo reconhecido não são mesclados com outros vendedores.
      const owner = text(seller?.authUid || seller?.uid || seller?.id ||
        caixa.vendedorAuthUid || caixa.vendedorUid || caixa.vendedorId);
      if (!owner) continue;
      const grupo = grupos.get(owner) || { vendedor: text(seller?.nome || seller?.nomeCompleto || seller?.email || caixa.vendedorNome || 'Vendedor'), caixas: new Map() };
      grupo.caixas.set(id(caixa), caixa);
      grupos.set(owner, grupo);
    }
    const avisos = [];
    for (const grupo of grupos.values()) {
      const caixas = [...grupo.caixas.values()];
      if (caixas.length <= 1) continue;
      const dias = new Map();
      for (const caixa of caixas) {
        const dia = boxDay(caixa) || 'data não identificada';
        dias.set(dia,(dias.get(dia)||0)+1);
      }
      const diaDuplicado = [...dias].filter(([,n])=>n>1).map(([dia])=>dateBR(dia));
      avisos.push(grupo.vendedor+': '+caixas.length+' caixas abertos'+
        (diaDuplicado.length?' no mesmo dia ('+diaDuplicado.join(', ')+')':' em dias diferentes')+
        '. Necessária conferência e regularização, sem fechamento automático.');
    }
    return avisos;
  }
  const option = (value,label,current) => `<option value="${esc(value)}"${text(value)===text(current)?' selected':''}>${esc(label)}</option>`;
  const stat = (label,value,color='blue') => `<div class="cx-stat ${color}"><small>${label}</small><strong>${value}</strong></div>`;
  // Mantém o feedback visível mesmo que uma leitura em tempo real redesenhe a tela.
  function actionFeedback(message, error = false) {
    ui.actionMessage = text(message);
    ui.actionError = !!error;
    const host = card();
    if (!host) return;
    let feedback = host.querySelector('[data-cx-action-feedback]');
    if (!feedback) {
      feedback = global.document.createElement('p');
      feedback.setAttribute('data-cx-action-feedback', '');
      const avisosLista = host.querySelector('[data-cx-list-notices]');
      if (avisosLista) avisosLista.appendChild(feedback);
      else {
        feedback.style.cssText = 'padding:12px 14px;margin:12px 0;border:1px solid currentColor;border-radius:10px;font-weight:700;';
        host.querySelector('[data-caixas-supervisao]')?.appendChild(feedback);
      }
    }
    feedback.setAttribute('role', error ? 'alert' : 'status');
    if (!feedback.closest('[data-cx-list-notices]')) feedback.style.color = error ? '#b91c1c' : '#166534';
    feedback.textContent = ui.actionMessage;
  }

  function validarContextoOperacao(contexto,tenantId) {
    if(ui.context!==contexto||tenant()!==tenantId||!allowed())
      throw Error('A empresa ou o usuário mudou durante a operação. Nenhuma nova movimentação será executada.');
  }
  async function explicarBloqueioAbertura(equipeId, hoje){
    const contexto=ui.context,empresa=tenant();
    let recentes=[];
    try{recentes=await query('caixas','equipeId',equipeId,equipeId);}
    catch{ /* A consulta de elegibilidade já confirmou um caixa aberto. */ }
    validarContextoOperacao(contexto,empresa);
    const bloqueios=recentes.filter(caixa=>tenantOf(caixa)===empresa&&text(caixa.equipeId)===equipeId&&
      caixa.excluido!==true&&['ABERTO','REABERTO'].includes(upper(caixa.status)));
    const dias=[...new Set(bloqueios.map(boxDay).filter(Boolean))].sort();
    if(bloqueios.some(caixa=>caixa.ativo===false))
      return 'Há caixa com inconsistência'+(dias.length?' em '+dias.map(dateBR).join(', '):'')+'. Confira em Detalhes e histórico antes de abrir outra data.';
    if(dias.length===1&&dias[0]===hoje)
      return 'Já existe caixa aberto para '+dateBR(hoje)+'.';
    if(dias.length)
      return 'Há caixa em aberto em '+dias.map(dateBR).join(', ')+'. Feche o caixa anterior antes de abrir outra data.';
    return 'O servidor identificou caixa aberto nesta equipe. Confira o histórico antes de abrir outra data.';
  }
  async function abrirSelecionados() {
    if(!podeGerir('abrir'))
      throw Error('Perfil sem permissão para abrir caixas.');
    const contextoOperacao=ui.context,tenantOperacao=tenant();
    const validarAbertura=()=>{validarContextoOperacao(contextoOperacao,tenantOperacao);if(contextoCaixas()!==contextoOperacao)throw Error('O usuário mudou durante a abertura. Nenhuma nova abertura será executada.');};
    validarAbertura();
    const equipes=rows().filter(row=>ui.selected.has(text(row.id)));
    if(!equipes.length)throw Error('Selecione pelo menos uma equipe.');
    if(!global.firebase?.app || !global.IntegroCaixa?.registrarAberturaCaixaTransacional ||
       (!global.IntegroAberturaCaixa?.executar||!global.IntegroAberturaCaixa?.confirmar))
      throw Error('Serviços de abertura indisponíveis. Atualize a página.');
    const callable=global.firebase.app().functions('southamerica-east1')
      .httpsCallable('consultarDatasCaixaEquipe');
    // As consultas de equipes distintas são somente leitura e independentes.
    // Limitamos a concorrência a quatro para não sobrecarregar a função.
    const plano=await global.IntegroAberturaCaixa.confirmar(equipes.length,async(cancelado)=>{
      const consultarEquipe=async row=>{
        const propostas=[],bloqueadas=[],avisosElegibilidade=[];
        try{
          const response=await callable({equipeId:text(row.id)});
          validarAbertura();
          const info=response?.data||{};
          const dia=text(info.dataParaConcluir || info.hoje);
          if(!/^\d{4}-\d{2}-\d{2}$/.test(dia))
            throw Error('Data operacional não confirmada pelo servidor.');
          if(info.temCaixaAberto&&!info.dataParaConcluir){
            const bloqueio=await explicarBloqueioAbertura(text(row.id),text(info.hoje));
            bloqueadas.push(text(row.nome)+': '+bloqueio);
          }else if(!info.dataParaConcluir && text(info.ultimaData)>=dia){
            bloqueadas.push(text(row.nome)+': última data usada '+dateBR(info.ultimaData)+'. Escolha uma data posterior quando estiver disponível.');
          }else{
            const sellers=Array.isArray(info.vendedores)?info.vendedores:[];
            const semConta=Array.isArray(info.vendedoresSemContaAtiva)?info.vendedoresSemContaAtiva:[];
            if(semConta.length)avisosElegibilidade.push(text(row.nome)+': vendedores sem conta ativa excluídos da abertura: '+semConta.map(v=>text(v.nome||v.id)).join(', ')+'.');
            const pendentes=new Set((info.pendentes||[]).map(text));
            for(const seller of sellers){
              if(info.dataParaConcluir && !pendentes.has(text(seller.id)))continue;
              if(!seller.id)throw Error('Vendedor sem identificador válido.');
              propostas.push({equipeId:text(row.id),equipeNome:text(row.nome),
                vendedorId:text(seller.id),vendedorNome:text(seller.nome||seller.id),
                dia,retro:dia<text(info.hoje)});
            }
          }
        }catch(error){
          propostas.length=0;
          bloqueadas.push(text(row.nome)+': '+text(error.message||'Consulta indisponível'));
        }
        return {propostas,bloqueadas,avisosElegibilidade};
      };
      const resultados=[];
      for(let i=0;i<equipes.length;i+=4){
        if(cancelado())return null;
        validarAbertura();
        resultados.push(...await Promise.all(equipes.slice(i,i+4).map(consultarEquipe)));
      }
      validarAbertura();
      const propostas=resultados.flatMap(r=>r.propostas),bloqueadas=resultados.flatMap(r=>r.bloqueadas),avisosElegibilidade=resultados.flatMap(r=>r.avisosElegibilidade);
      if(!propostas.length)throw Error('Nenhum caixa elegível. '+bloqueadas.slice(0,2).join(' '));
      return {propostas,bloqueadas,avisosElegibilidade,resumo:propostas.map(p=>p.equipeNome+' · '+dateBR(p.dia)+' — '+p.vendedorNome)};
    });
    if(!plano){
      if(contextoCaixas()===contextoOperacao)actionFeedback('Abertura cancelada; nenhum caixa foi criado.');
      return null;
    }
    validarAbertura();
    if(!podeGerir('abrir'))throw Error('Permissão de abertura alterada.');
    const {propostas,bloqueadas,avisosElegibilidade,motivo}=plano;
    if(propostas.some(p=>p.retro)&&!text(motivo))throw Error('Justificativa obrigatória da abertura retroativa.');
    let confirmados=0;
    const db=global.db&&typeof global.db!=='function'?global.db:global.firebase.firestore();
    try{
      const tarefas=propostas.map(proposta=>async()=>{
        validarAbertura();
        if(!podeGerir('abrir'))throw Error('Permissão de abertura alterada.');
        const result=await global.IntegroCaixa.registrarAberturaCaixaTransacional({
          usuario:user(),clientePlataformaId:tenant(),vendedorId:proposta.vendedorId,
          equipeId:proposta.equipeId,equipeNome:proposta.equipeNome,
          dataOperacional:proposta.dia,motivoRetroativo:proposta.retro?text(motivo):'',
          origem:'supervisao_abertura_selecionadas'
        });
        validarAbertura();
        if(!result?.caixaId)throw Error('Abertura não confirmada pelo backend.');
        const snap=await db.collection('caixas').doc(result.caixaId).get({source:'server'});
        validarAbertura();
        if(!snap.exists)throw Error('Caixa não encontrado após abertura.');
        const fresh={...snap.data(),id:snap.id};
        if(tenantOf(fresh)!==tenant()||text(fresh.equipeId)!==proposta.equipeId||!openBox(fresh)||
          boxDay(fresh)!==proposta.dia ||
          !identities(fresh).has(proposta.vendedorId))
          throw Error('Abertura não confirmada no banco para o vendedor e data solicitados.');
        incorporarCaixaFechado(fresh);
        confirmados++;
      });
      const execucao=await global.IntegroAberturaCaixa.executar(tarefas,{equipes:equipes.length});
      validarAbertura();
      if(!execucao||confirmados!==tarefas.length)throw Error('Abertura não concluída. Confira os caixas antes de tentar novamente.');
      if(!bloqueadas.length)ui.selected.clear();
      actionFeedback(confirmados+' caixa(s) aberto(s) e confirmados no servidor.'+
        (bloqueadas.length?' '+bloqueadas.length+' equipe(s) sem abertura: '+bloqueadas[0]:'')+
        (avisosElegibilidade.length?' '+avisosElegibilidade.join(' '):''),
        bloqueadas.length>0);
      return {abertos:confirmados,bloqueados:bloqueadas.length};
    }catch(error){
      if(contextoCaixas()===contextoOperacao)actionFeedback(confirmados+' caixa(s) confirmado(s), mas a abertura não terminou: '+
        text(error.message||'Falha de execução'),true);
      throw error;
    }finally{if(contextoCaixas()===contextoOperacao)render();}
  }

  function incorporarCaixaFechado(box) {
    rememberServerBox(box);
    overview.delete(id(box));
    if(Array.isArray(S()?.getCaixas?.()) && typeof S()?.setCaixas==='function') {
      const atuais=S().getCaixas();
      S().setCaixas([...atuais.filter(item=>id(item)!==id(box)),box]);
    }
    if(ui.history.length) ui.history=ui.history.map(item=>id(item)===id(box)?box:item);
    global.IntegroAberturaCaixa?.incorporar?.({caixaId:id(box),caixa:box});
  }

  function confirmarFechamentoEmLote(preparados,pendencias) {
    if(!Array.isArray(preparados)||!preparados.length)return Promise.resolve(null);
    if(global.document.getElementById('cxBulkCloseDialog'))return Promise.resolve(null);
    return new Promise(resolve=>{
      const dialog=global.document.createElement('dialog');
      dialog.id='cxBulkCloseDialog';dialog.className='cx-close-dialog cx-bulk-close-dialog';
      dialog.setAttribute('aria-labelledby','cxBulkCloseTitle');
      const rows=preparados.map(({box,snapshot},i)=>`<div class="cx-bulk-line">
        <div class="cx-bulk-person"><strong>${esc(box.vendedorNome||box.vendedorId||'Vendedor')}</strong>
          <small>${dateBR(boxDay(box))} · Caixa ${i+1}</small></div>
        <div class="cx-bulk-expected"><span>Calculado</span><strong>${cash(snapshot.caixaFinalEsperadoCentavos)}</strong></div>
        <label>Valor físico contado<input name="actual-${i}" type="number" step="0.01" inputmode="decimal" required
          placeholder="Informe o valor contado" aria-label="Valor físico contado no caixa de ${esc(box.vendedorNome||box.vendedorId||'vendedor')}"></label>
      </div>`).join('');
      dialog.innerHTML=`<form><div class="cx-bulk-head"><span>CONFERÊNCIA GERENCIAL</span>
        <h2 id="cxBulkCloseTitle">Fechar ${preparados.length} caixa(s)</h2>
        <p>Confira o dinheiro físico de cada vendedor antes de confirmar. Os valores serão revalidados pelo servidor.</p></div>
        ${pendencias?`<p class="cx-bulk-warning" role="status"><strong>${pendencias} cobrança(s) sem baixa.</strong>
          O encerramento gerencial registrará essas ocorrências como NÃO PAGAS, sem criar recebimento nem presumir visita.</p>`:''}
        <div class="cx-bulk-lines">${rows}</div>
        <label>Justificativa / observação<textarea name="reason" maxlength="1000" rows="3"
          placeholder="Obrigatória quando houver divergência ou baixa gerencial"></textarea></label>
        <p class="cx-bulk-error" data-cx-bulk-error role="alert"></p>
        <div class="cx-close-actions"><button type="button" class="ghost-btn" data-cx-cancel>Cancelar</button>
          <button type="submit" class="danger-btn">Confirmar fechamento</button></div></form>`;
      let finished=false;
      const finish=value=>{
        if(finished)return;
        finished=true;dialog.close();dialog.remove();resolve(value);
      };
      dialog.querySelector('[data-cx-cancel]').onclick=()=>finish(null);
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
      dialog.querySelector('form').onsubmit=event=>{
        event.preventDefault();
        const values=new Map(),error=dialog.querySelector('[data-cx-bulk-error]');
        let divergiu=false;
        for(let i=0;i<preparados.length;i++){
          const input=dialog.querySelector(`[name="actual-${i}"]`);
          const valor=Number(input?.value),centavos=Math.round(valor*100);
          if(!input?.value||!Number.isFinite(valor)||!Number.isSafeInteger(centavos)){
            error.textContent='Informe um valor físico válido para todos os caixas.';
            input?.focus();return;
          }
          const {box,snapshot}=preparados[i];
          values.set(id(box),centavos);
          if(centavos!==snapshot.caixaFinalEsperadoCentavos)divergiu=true;
        }
        const motivo=text(dialog.querySelector('[name="reason"]').value);
        if((pendencias||divergiu)&&!motivo){
          error.textContent='A justificativa é obrigatória para divergências e encerramento gerencial.';
          dialog.querySelector('[name="reason"]').focus();return;
        }
        finish({valores:values,motivo});
      };
      global.document.body.appendChild(dialog);
      dialog.showModal();
    });
  }

  async function fecharSelecionados(caixaIdsSelecionados) {
    if(!podeGerir('fechar'))
      throw Error('Perfil sem permissão para fechar caixas.');
    const contextoOperacao=ui.context,tenantOperacao=tenant();
    validarContextoOperacao(contextoOperacao,tenantOperacao);
    const teams=rows(true).filter(row=>teamBoxes(row).some(box=>caixaIdsSelecionados.has(id(box))));
    if(!teams.length) throw Error('Selecione pelo menos um caixa aberto.');
    if(!global.IntegroCaixa?.prepararSnapshotFechamentoCaixa ||
       !global.IntegroCaixa?.registrarFechamentoCaixaTransacional)
      throw Error('Serviço transacional de fechamento indisponível.');
    const db=global.db && typeof global.db!=='function'?global.db:global.firebase.firestore();
    const selectedTeams=new Map(teams.map(row=>[text(row.id),row]));
    // Inclui os caixas do servidor e os legados conhecidos. Cada documento
    // será relido e validado antes de qualquer movimento financeiro.
    const lists=await Promise.all(teams.map(row=>query('caixas','equipeId',text(row.id),text(row.id))));
    validarContextoOperacao(contextoOperacao,tenantOperacao);
    const all=unique([...lists.flat(),...teams.flatMap(row=>teamBoxes(row))])
      .filter(box=>openBox(box)&&tenantOf(box)===tenant()&&caixaIdsSelecionados.has(id(box)));
    const preparados=[],falhas=[];
    for(const antigo of all) {
      try {
        validarContextoOperacao(contextoOperacao,tenantOperacao);
        const doc=await db.collection('caixas').doc(id(antigo)).get({source:'server'});
        if(!doc.exists) throw Error('Caixa não encontrado no servidor.');
        const box={...doc.data(),id:doc.id};
        if(tenantOf(box)!==tenant()) throw Error('Caixa de outra empresa.');
        const team=text(box.equipeId);
        const row=selectedTeams.get(team) || [...selectedTeams.values()].find(r=>
          (r.vendedores||[]).some(v=>identities(box).has(id(v)) || identities(box).has(text(v.authUid))));
        if(!row || (team && team!==text(row.id))) throw Error('Caixa fora das equipes selecionadas.');
        if(!openBox(box)) {incorporarCaixaFechado(box);continue;}
        const snapshot=await global.IntegroCaixa.prepararSnapshotFechamentoCaixa({
          caixaId:id(box),clientePlataformaId:tenant()
        });
        if(!Number.isSafeInteger(snapshot?.caixaFinalEsperadoCentavos))
          throw Error('Saldo de fechamento inválido no servidor.');
        preparados.push({box,snapshot});
      } catch(error) {
        falhas.push({caixaId:id(antigo),message:text(error.message||'Erro na conferência')});
      }
    }
    if(!preparados.length)
      return {fechados:0,divergentes:0,bloqueados:0,erros:falhas.length,falhas};
    const pendencias=preparados.reduce((n,item)=>n+Math.max(0,Number(item.snapshot.pendenciasCobranca)||0),0);
    // Cada caixa requer conferência do valor físico. Nunca usar o valor
    // calculado como se fosse o dinheiro contado pelo responsável.
    const conferencia=await confirmarFechamentoEmLote(preparados,pendencias);
    if(!conferencia)
      return {fechados:0,divergentes:0,cancelados:preparados.length,bloqueados:0,erros:falhas.length,falhas};
    validarContextoOperacao(contextoOperacao,tenantOperacao);
    const motivo=conferencia.motivo;
    const result={fechados:0,divergentes:0,bloqueados:0,erros:falhas.length,falhas};
    for(const {box,snapshot} of preparados) {
      try {
        validarContextoOperacao(contextoOperacao,tenantOperacao);
        const resposta=await global.IntegroCaixa.registrarFechamentoCaixaTransacional({
          caixaId:id(box),usuario:user(),clientePlataformaId:tenant(),
          vendedorId:box.vendedorId,vendedorAuthUid:box.vendedorAuthUid,
          valorInformadoCentavos:conferencia.valores.get(id(box)),
          justificativa:motivo,encerramentoGerencial:Number(snapshot.pendenciasCobranca)>0,
          snapshot,origem:'supervisor_fechamento_equipe'
        });
        if(!['FECHADO','DIVERGENTE'].includes(upper(resposta?.statusFechamento)))
          throw Error('Servidor não confirmou o encerramento.');
        const doc=await db.collection('caixas').doc(id(box)).get({source:'server'});
        if(!doc.exists)throw Error('Caixa não encontrado após fechamento.');
        const fresh={...doc.data(),id:doc.id};
        if(tenantOf(fresh)!==tenant()||openBox(fresh)||fresh.ativo===true||
          !['FECHADO','DIVERGENTE'].includes(upper(fresh.status)))
          throw Error('Caixa ainda não está fechado no servidor.');
        incorporarCaixaFechado(fresh);
        if(upper(fresh.status)==='DIVERGENTE')result.divergentes++;
        else result.fechados++;
      } catch(error) {
        const message=text(error.message||'Fechamento não confirmado');
        if(/pendente|pendência|permissão|permission|precondition|inconsistên|regularize/i.test(message))
          result.bloqueados++;
        else result.erros++;
        result.falhas.push({caixaId:id(box),message});
      }
    }
    if(result.fechados+result.divergentes>0) {
      // A confirmação já foi lida do Firestore; a interface não pode continuar
      // exibindo ABERTO por uma lista anterior à operação.
      render();
    }
    if(!result.falhas.length) {ui.selected.clear();ui.selectedBoxes.clear();}
    return result;
  }

  // A equipe pode ter caixas de vendedores em estados diferentes. Não usar
  // apenas o status agregado da equipe para travar ações de todos os vendedores.
  // A abertura efetiva continua dependendo da pré-conferência no servidor.
  function elegibilidadeAberturaEquipe(row, history, hoje) {
    const historico=unique((history||[]).filter(b=>b.excluido!==true&&upper(b.status)!=='ANULADO_DUPLICIDADE'));
    const ultima=historico.map(boxDay).filter(Boolean).sort().pop()||'';
    const abertos=historico.filter(b=>['ABERTO','REABERTO'].includes(upper(b.status)));
    const vendedores=row.vendedores||[];
    const caixaDoVendedor=(b,v)=>{
      const uid=text(v.authUid||v.uid),owner=text(b.vendedorAuthUid||b.vendedorUid);
      if(owner&&uid)return owner===uid;
      return [v.id,v.authUid,v.uid].filter(Boolean).map(text).some(ref=>identities(b).has(ref));
    };
    if(!row.ativa||!hoje||ultima>hoje||!vendedores.length)return {nova:false,reabriveis:[]};
    const nova=ultima<hoje?abertos.length===0&&(!ultima||historico.filter(b=>boxDay(b)===ultima).every(caixaFechado)):
      ultima===hoje&&abertos.length>0&&abertos.every(b=>boxDay(b)===hoje&&openBox(b))&&
      vendedores.some(v=>!historico.some(b=>boxDay(b)===hoje&&caixaDoVendedor(b,v)));
    const reabriveis=unique(vendedores.flatMap(v=>{
      const caixas=historico.filter(b=>caixaDoVendedor(b,v));
      const recente=caixas.map(boxDay).sort().pop();
      const ultimos=caixas.filter(b=>boxDay(b)===recente);
      return recente&&recente===ultima&&recente<=hoje&&ultimos.length===1&&
        !caixas.some(b=>['ABERTO','REABERTO'].includes(upper(b.status)))&&caixaFechado(ultimos[0])?[ultimos[0]]:[];
    }));
    return {nova,reabriveis};
  }

  function disponibilidadeAcoesEquipes(entries, selected, perfil, busy = false, caixasMarcados = [], hoje = diaSaoPaulo.format(new Date())) {
    const permitido = ['master_local','gerente','supervisor'].includes(perfil) ||
      (perfil==='financeiro'&&podeGerir('abrir'));
    const podeFechar = podeGerir('fechar');
    const podeReabrir = podeGerir('reabrir');
    const equipesExibidas = entries.filter(v => v.row.ativa);
    const escolhidas = equipesExibidas.filter(v => selected.has(text(v.row.id)));
    const elegibilidades=escolhidas.map(v=>elegibilidadeAberturaEquipe(v.row,v.history||v.models.map(m=>m.box),hoje));
    const caixasParaReabrir=unique(elegibilidades.flatMap(v=>v.reabriveis));
    const caixasAbertos = unique(equipesExibidas.flatMap(v => v.models.map(m => m.box).filter(openBox)));
    const idsMarcados = new Set(caixasMarcados.map(id));
    // Uma seleção de caixas individuais vale apenas para aqueles documentos.
    // Ao selecionar equipes, use a jornada exibida em cada cartão.
    const caixasParaFechar = caixasMarcados.length
      ? caixasAbertos.filter(box => idsMarcados.has(id(box)))
      : unique(escolhidas.flatMap(v => v.models.map(m => m.box).filter(openBox)));
    return {
      podeSelecionar: (permitido || podeFechar || podeReabrir) && !busy && equipesExibidas.length > 0,
      podeSelecionarAbertos: podeFechar && !busy && caixasAbertos.length > 0,
      podeAbrir: permitido && podeGerir('abrir') && !busy && elegibilidades.some(v=>v.nova),
      podeReabrir: podeReabrir && !busy && caixasParaReabrir.length>0,
      caixasParaReabrir,
      podeFechar: podeFechar && !busy && caixasParaFechar.length > 0,
      caixasAbertos,
      caixasParaFechar,
      equipesExibidas,
      todasSelecionadas: equipesExibidas.length > 0 && escolhidas.length === equipesExibidas.length,
      equipesSelecionadas: escolhidas.length
    };
  }
  function pedirMotivoReaberturaCaixas(caixas){
    return new Promise(resolve=>{
      const dialog=global.document.createElement('dialog');dialog.className='cx-close-dialog';
      dialog.setAttribute('aria-label','Reabertura de caixas');
      dialog.innerHTML=`<form><h2>Reabrir ${caixas.length===1?'último caixa':'últimos caixas'}</h2>
        <p>A reabertura mantém o caixa original e será registrada na auditoria.</p>
        <ul>${caixas.map(c=>`<li>${esc(c.equipeNome||'Equipe')} · ${esc(c.vendedorNome||c.vendedorId||'Vendedor')} · ${dateBR(boxDay(c))}</li>`).join('')}</ul>
        <label>Justificativa obrigatória<textarea name="reason" rows="3" required placeholder="Informe o motivo da reabertura"></textarea></label>
        <p role="alert" data-cx-reopen-error></p><div class="cx-close-actions"><button type="button" class="ghost-btn" data-cx-reopen-cancel>Cancelar</button><button type="submit" class="primary-btn">Confirmar reabertura</button></div></form>`;
      const finish=value=>{dialog.close();dialog.remove();resolve(value);};
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
      dialog.querySelector('[data-cx-reopen-cancel]').onclick=()=>finish(null);
      dialog.querySelector('form').onsubmit=event=>{
        event.preventDefault();
        const reason=text(dialog.querySelector('[name="reason"]').value);
        if(!reason){dialog.querySelector('[data-cx-reopen-error]').textContent='Informe a justificativa.';return;}
        finish(reason);
      };
      global.document.body.appendChild(dialog);dialog.showModal();dialog.querySelector('[name="reason"]').focus();
    });
  }

  async function reabrirCaixasConfirmados(caixas){
    if(!podeGerir('reabrir')||!estrutura.caixasChecked||ui.actionBusy)throw Error('Reabertura não autorizada ou caixas não confirmados.');
    const ctx=ui.context,empresa=tenant(),detalheAtual=ui.detail,caixaAtual=ui.box;
    const alvos=unique(caixas).filter(c=>tenantOf(c)===empresa&&caixaFechado(c)&&verifiedBoxes.has(id(c)));
    if(!alvos.length||alvos.length!==unique(caixas).length)throw Error('Confirme todos os últimos caixas fechados antes de solicitar a reabertura.');
    const reason=await pedirMotivoReaberturaCaixas(alvos);
    if(!reason){actionFeedback('Reabertura cancelada. Nenhum caixa foi alterado.');return;}
    validarContextoOperacao(ctx,empresa);
    if(!podeGerir('reabrir'))throw Error('Permissão de reabertura alterada.');
    ui.actionBusy=true;render();
    let reabertos=0,jaAbertos=0;const falhas=[];
    try{
      if(typeof global.IntegroCaixa?.registrarReaberturaCaixaTransacional!=='function')throw Error('Serviço de reabertura indisponível.');
      const db=global.db&&typeof global.db!=='function'?global.db:global.firebase.firestore();
      for(const caixa of alvos){
        validarContextoOperacao(ctx,empresa);
        try{
          const result=await global.IntegroCaixa.registrarReaberturaCaixaTransacional({
            caixaId:id(caixa),clientePlataformaId:empresa,usuario:user(),motivo:reason,origem:'supervisao_reabertura_selecionados'
          });
          validarContextoOperacao(ctx,empresa);
          if(!['REABERTO','ABERTO'].includes(upper(result?.statusNovo)))throw Error('Servidor não confirmou o estado do caixa.');
          const doc=await db.collection('caixas').doc(id(caixa)).get({source:'server'});
          validarContextoOperacao(ctx,empresa);
          const fresh=doc.exists?{...doc.data(),id:doc.id}:null;
          if(!fresh||tenantOf(fresh)!==empresa||boxDay(fresh)!==boxDay(caixa)||!openBox(fresh))
            throw Error('Reabertura ainda não confirmada no servidor.');
          incorporarCaixaFechado(fresh);
          if(result.modo==='JA_ABERTO')jaAbertos++;
          else if(result.reaberturaId&&upper(fresh.status)==='REABERTO')reabertos++;
          else throw Error('Não foi possível confirmar o registro de auditoria.');
        }catch(error){falhas.push(text(caixa.vendedorNome||id(caixa))+': '+text(error.message));}
      }
      actionFeedback(reabertos+' caixa(s) reaberto(s) com auditoria.'+(jaAbertos?' '+jaAbertos+' já estava(m) aberto(s).':'')+
        (falhas.length?' '+falhas.length+' não reaberto(s): '+falhas[0]:''),falhas.length>0);
      return {reabertos,jaAbertos,falhas};
    }finally{
      ui.actionBusy=false;
      if(ui.context===ctx&&tenant()===empresa&&ui.detail===detalheAtual&&ui.box===caixaAtual){if(detalheAtual)await open(detalheAtual,caixaAtual||'');else render();}
    }
  }

  function alvosRevisaoEquipe(entry){
    const ativos=(entry.history||[]).filter(b=>b.revisaoAtiva===true);
    const selecionados=ativos.length?ativos:(entry.models||[]).map(m=>m.box);
    return unique(selecionados).filter(b=>tenantOf(b)===tenant()&&verifiedBoxes.has(id(b))&&b.excluido!==true&&
      ['ABERTO','REABERTO','FECHADO','FECHADA','DIVERGENTE'].includes(upper(b.status)));
  }

  async function escolherCaixaRevisao(candidatos){
    if(!podeGerir('reabrir')||!podeGerir('revisar')||!estrutura.caixasChecked||ui.actionBusy)
      throw Error('Confirme os caixas e a permissão de revisão.');
    const ctx=ui.context,empresa=tenant();
    const alvos=unique(candidatos).filter(c=>tenantOf(c)===empresa&&verifiedBoxes.has(id(c))&&c.excluido!==true&&
      ['ABERTO','REABERTO','FECHADO','FECHADA','DIVERGENTE'].includes(upper(c.status)));
    if(!alvos.length)throw Error('Nenhum caixa confirmado disponível para revisão.');
    if(alvos.length===1)return alterarRevisaoCaixa(alvos[0]);
    const caixaId=await new Promise(resolve=>{
      const dialog=global.document.createElement('dialog');dialog.className='cx-close-dialog';
      dialog.innerHTML=`<form><h2>Revisão de caixa</h2><p>Selecione o caixa exato que deseja revisar.</p>
        <label>Caixa<select name="caixa" required><option value="">Selecione</option>${alvos.map(b=>option(id(b),text(b.equipeNome||'Equipe')+' · '+text(b.vendedorNome||b.vendedorId)+' · '+dateBR(boxDay(b))+(b.revisaoAtiva===true?' · Em revisão':''),'')).join('')}</select></label>
        <div class="cx-close-actions"><button type="button" class="ghost-btn" data-rv-cancel>Cancelar</button><button type="submit" class="primary-btn">Continuar</button></div></form>`;
      const finish=v=>{dialog.close();dialog.remove();resolve(v);};
      dialog.addEventListener('cancel',e=>{e.preventDefault();finish('');});
      dialog.querySelector('[data-rv-cancel]').onclick=()=>finish('');
      dialog.querySelector('form').onsubmit=e=>{e.preventDefault();finish(dialog.querySelector('select').value);};
      global.document.body.appendChild(dialog);dialog.showModal();
    });
    if(!caixaId)return;
    validarContextoOperacao(ctx,empresa);
    const caixa=alvos.find(b=>id(b)===caixaId);
    if(!caixa)throw Error('Caixa não confirmado.');
    return alterarRevisaoCaixa(caixa);
  }

  async function alterarRevisaoCaixa(caixa){
    if(!podeGerir('reabrir')||!podeGerir('revisar')||!estrutura.caixasChecked||ui.actionBusy||
      tenantOf(caixa)!==tenant()||!verifiedBoxes.has(id(caixa)))throw Error('Confirme o caixa e a permissão de revisão.');
    const ctx=ui.context, empresa=tenant(), iniciar=caixa.revisaoAtiva!==true;
    const reason=await new Promise(resolve=>{
      const dialog=global.document.createElement('dialog');dialog.className='cx-close-dialog';
      dialog.innerHTML=`<form><h2>${iniciar?'Iniciar revisão':'Encerrar revisão'}</h2>
        <p>${iniciar?'O vendedor continuará acessando apenas para consulta. Não haverá reabertura nem alteração de saldo.':'A revisão será encerrada. O acesso seguirá a situação real do caixa.'}</p>
        <p>${esc(caixa.vendedorNome||caixa.vendedorId)} · ${dateBR(boxDay(caixa))}</p>
        <label>Justificativa obrigatória<textarea name="reason" rows="3" required></textarea></label>
        <div class="cx-close-actions"><button type="button" class="ghost-btn" data-revisao-cancel>Cancelar</button><button type="submit" class="primary-btn">Confirmar</button></div></form>`;
      const finish=value=>{dialog.close();dialog.remove();resolve(value);};
      dialog.addEventListener('cancel',e=>{e.preventDefault();finish(null);});
      dialog.querySelector('[data-revisao-cancel]').onclick=()=>finish(null);
      dialog.querySelector('form').onsubmit=e=>{e.preventDefault();const r=text(dialog.querySelector('[name="reason"]').value);if(r)finish(r)};
      global.document.body.appendChild(dialog);dialog.showModal();dialog.querySelector('textarea').focus();
    });
    if(!reason)return;
    validarContextoOperacao(ctx,empresa);
    if(!podeGerir('reabrir')||!podeGerir('revisar'))throw Error('Permissão alterada.');
    ui.actionBusy=true;
    try{
      const callable=global.firebase.app().functions('southamerica-east1').httpsCallable('tratarDivergenciaCaixaOperacional');
      const result=(await callable({entrada:{caixaId:id(caixa),operacaoId:global.crypto.randomUUID(),decisao:iniciar?'INICIAR_REVISAO':'ENCERRAR_REVISAO',motivo:reason}})).data;
      validarContextoOperacao(ctx,empresa);
      const db=global.db&&typeof global.db!=='function'?global.db:global.firebase.firestore();
      const doc=await db.collection('caixas').doc(id(caixa)).get({source:'server'});
      validarContextoOperacao(ctx,empresa);
      const fresh=doc.exists?{...doc.data(),id:doc.id}:null;
      if(!fresh||tenantOf(fresh)!==empresa||fresh.revisaoAtiva!==iniciar||!result?.auditoriaId)
        throw Error('Revisão ainda não confirmada pelo servidor.');
      incorporarCaixaFechado(fresh);
      actionFeedback(iniciar?'Revisão iniciada. Vendedor somente consulta.':'Revisão encerrada com auditoria.');
    }finally{
      ui.actionBusy=false;
      if(ui.context===ctx&&tenant()===empresa){if(ui.detail)await open(ui.detail,ui.box||'');else render();}
    }
  }

  async function abrirBaixaRevisao(caixa){
    if(!podeGerir('revisar')||!podeGerir('reabrir')||caixa?.revisaoAtiva!==true||tenantOf(caixa)!==tenant())
      throw Error('Caixa não confirmado em revisão.');
    const ctx=ui.context,empresa=tenant(),vendedor=text(caixa.vendedorAuthUid||caixa.vendedorId);
    const clientes=(await query('clientes_operacionais','vendedorAuthUid',vendedor,text(caixa.equipeId||ui.detail)))
      .filter(c=>tenantOf(c)===empresa&&c.ativo!==false&&!c.excluido&&!c.recuperacaoCreditoId&&c.vendaAtivaId&&Number.isSafeInteger(c.saldoDevedorCentavos)&&c.saldoDevedorCentavos>0)
      .sort((a,b)=>text(a.nome||a.nomeCompleto).localeCompare(text(b.nome||b.nomeCompleto),'pt-BR'));
    validarContextoOperacao(ctx,empresa);
    const dialog=global.document.createElement('dialog');dialog.className='cx-close-dialog';
    dialog.innerHTML=`<form><h2>Registrar baixa em revisão</h2>
      <p>Origem: caixa de ${dateBR(boxDay(caixa))}. O recebimento será lançado no caixa atual do vendedor, com vínculo de auditoria à origem.</p>
      <label>Buscar cliente<input type="search" data-rv-search placeholder="Nome do cliente"></label>
      <label>Cliente<select data-rv-client required><option value="">Selecione</option></select></label>
      <p data-rv-preview role="status">Selecione um cliente com venda ativa.</p>
      <label>Forma<select data-rv-mode disabled><option value="PARCELA">Parcela específica</option><option value="VALOR">Valor específico</option><option value="TOTAL">Quitação total</option></select></label>
      <label data-rv-part-field>Parcela<select data-rv-part disabled></select></label>
      <label data-rv-value-field hidden>Valor R$<input inputmode="decimal" data-rv-value disabled></label>
      <label>Comprovante ou motivo do ajuste<textarea name="motivo" rows="3" maxlength="500" required></textarea></label>
      <p role="alert" data-rv-error></p><div class="cx-close-actions"><button type="button" class="ghost-btn" data-rv-cancel>Cancelar</button><button type="submit" class="primary-btn" disabled>Confirmar baixa</button></div></form>`;
    const $=selector=>dialog.querySelector(selector),clientSelect=$('[data-rv-client]'),mode=$('[data-rv-mode]'),part=$('[data-rv-part]'),value=$('[data-rv-value]'),submit=$('button[type="submit"]'),error=$('[data-rv-error]');
    let preview=null,client=null,version=0,busy=false,attempt=null;
    const status=msg=>$('[data-rv-preview]').textContent=msg;
    const callable=global.firebase.app().functions('southamerica-east1').httpsCallable('corrigirBaixaCobrancaOperacional');
    const invoke=entrada=>callable({__integroRota:'RECEBIMENTO_MASTER_LOCAL_V27',entrada}).then(r=>r.data);
    const populate=()=>{
      const search=text($('[data-rv-search]').value).toLowerCase(),selected=clientSelect.value;
      const lista=clientes.filter(c=>text(c.nome||c.nomeCompleto).toLowerCase().includes(search));
      clientSelect.innerHTML='<option value="">Selecione</option>'+lista.map(c=>option(id(c),text(c.nome||c.nomeCompleto||'Cliente')+' · '+cash(c.saldoDevedorCentavos),selected)).join('');
      if(selected&&!lista.some(c=>id(c)===selected)){client=null;preview=null;submit.disabled=true;}
    };
    function atualizarModo(){
      $('[data-rv-part-field]').hidden=mode.value!=='PARCELA';
      $('[data-rv-value-field]').hidden=mode.value!=='VALOR';
      part.disabled=!preview||mode.value!=='PARCELA'||!!attempt;
      value.disabled=!preview||mode.value!=='VALOR'||!!attempt;
    }
    populate();$('[data-rv-search]').oninput=populate;
    clientSelect.onchange=async()=>{
      const v=++version;preview=null;submit.disabled=true;mode.disabled=true;part.disabled=true;value.disabled=true;error.textContent='';
      client=clientes.find(c=>id(c)===clientSelect.value);const selected=client;
      if(!selected){status('Selecione um cliente com venda ativa.');return;}
      status('Confirmando saldo e parcelas no servidor…');
      try{
        const result=await invoke({acao:'CONSULTAR',clienteId:id(selected),vendaId:selected.vendaAtivaId,revisaoCaixaOrigemId:id(caixa)});
        if(v!==version||!dialog.open)return;
        validarContextoOperacao(ctx,empresa);
        if(!result?.caixaId){status('Nenhum caixa atual aberto. Abra ou reabra o caixa do dia por um gestor antes da baixa.');return;}
        if(!result?.revisao||!result?.parcelas?.length)throw Error('Parcelas ou revisão não confirmadas.');
        preview=result;part.innerHTML=result.parcelas.map(p=>option(p.id,'Parcela '+p.numero+' · '+dateBR(p.dia)+' · '+cash(p.restante),'')).join('');
        status('Saldo atual: '+cash(result.saldoCentavos)+' · recebimento no caixa atual.');mode.disabled=false;submit.disabled=false;atualizarModo();
      }catch(e){if(v===version&&dialog.open){error.textContent=text(e.message);status('Consulta não confirmada.');}}
    };
    mode.onchange=atualizarModo;
    const close=()=>{if(busy)return;dialog.close();dialog.remove();};
    $('[data-rv-cancel]').onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
    $('form').onsubmit=async e=>{
      e.preventDefault();if(busy||!preview||!client)return;
      if(!attempt){
        const motivo=text($('[name=motivo]').value);
        if(!motivo){error.textContent='Informe o comprovante ou motivo.';return;}
        const tipo=mode.value;
        let valorCentavos=null;
        if(tipo==='VALOR'){
          const raw=text(value.value).replace(',','.');
          if(!/^\d+(?:\.\d{1,2})?$/.test(raw)){error.textContent='Valor inválido.';return;}
          const [real,cent='']=raw.split('.');
          valorCentavos=Number(real)*100+Number(cent.padEnd(2,'0'));
          if(!Number.isSafeInteger(valorCentavos)||valorCentavos<=0||valorCentavos>preview.saldoCentavos){error.textContent='Confira o valor.';return;}
        }
        if(!global.confirm('Confirmar recebimento efetivo no caixa atual? A jornada anterior ficará intacta.'))return;
        attempt={acao:'RECEBER',clienteId:id(client),vendaId:client.vendaAtivaId,modo:tipo,parcelaId:tipo==='PARCELA'?part.value:'',valorCentavos,saldoEsperadoCentavos:preview.saldoCentavos,caixaEsperadoId:preview.caixaId,revisaoCaixaOrigemId:id(caixa),operacaoId:global.crypto.randomUUID(),observacao:motivo};
        clientSelect.disabled=true;mode.disabled=true;part.disabled=true;value.disabled=true;$('[data-rv-search]').disabled=true;$('[name=motivo]').readOnly=true;
      }
      busy=true;submit.disabled=true;error.textContent='';
      try{
        validarContextoOperacao(ctx,empresa);const result=await invoke(attempt);validarContextoOperacao(ctx,empresa);
        if(result?.pendente){actionFeedback('Quitação enviada para aprovação. Nenhum recebimento executado ainda.');}
        else if(result?.ok&&result.caixaId===preview.caixaId&&Number.isSafeInteger(result.valorRecebidoCentavos)){
          actionFeedback('Baixa confirmada: '+cash(result.valorRecebidoCentavos)+' no caixa atual, com auditoria.');
        }else throw Error('Baixa sem confirmação. Repita a mesma operação.');
        busy=false;close();await open(ui.detail,ui.box||'');
      }catch(e){error.textContent=text(e.message)+' Confira o retorno; tente novamente com a mesma operação, sem duplicar.';}
      finally{busy=false;if(dialog.open)submit.disabled=false;}
    };
    global.document.body.appendChild(dialog);dialog.showModal();
  }

  function totalFalhasFechamento(result = {}) {
    // "erros" e "bloqueados" já estão incluídos em "falhas"; nunca
    // duplicar a contagem na mensagem apresentada ao Master Local.
    return Math.max((result.falhas || []).length,
      Number(result.erros || 0) + Number(result.bloqueados || 0));
  }
  // Uma unidade visual representa o ciclo da equipe no dia; os documentos
  // de cada vendedor continuam independentes para saldo, auditoria e baixa.
  // No mobile, a equipe ocupa um único cartão de jornada. Os subcaixas
  // ficam acessíveis sem competir com os indicadores ou a ação principal.

  // Um cartão = jornada da equipe. Todos os valores vêm do modelo conciliado
  // dos caixas individuais vinculados à data operacional selecionada.
  function renderCardsCaixa(entries,conferido) {
    const camposFechamento={loans:'totalVendasCentavos',expenses:'totalGastosCentavos',received:'totalPagamentosCentavos',
      income:'totalIngressosCentavos',withdrawals:'totalRetiradasCentavos',
      newSales:'totalVendasNovasCentavos',renewedSales:'totalVendasRenovadasCentavos'};
    return entries.map(({row,latest,history,models,avisos,status})=>{
      const dataJornada=latest?dateBR(boxDay(latest)):'—';
      const elegibilidade=(podeGerir('abrir')||podeGerir('reabrir'))?elegibilidadeAberturaEquipe(row,history,diaSaoPaulo.format(new Date())):{nova:false,reabriveis:[]};
      const validado=estrutura.caixasChecked&&models.every(conferido);
      const jornadaFechada=status==='FECHADO';
      const fechadosConfirmados=models.map(m=>m.box).filter(caixaFechado);
      const nomeResponsavel=box=>text(box.vendedorNome||row.vendedores.find(v=>id(v)===text(box.vendedorId))?.nome||'Vendedor');
      const listaSituacao=(label,caixas)=>caixas.length?label+' ('+caixas.length+'): '+caixas.slice(0,2).map(nomeResponsavel).join(', ')+(caixas.length>2?' +'+(caixas.length-2):''):'';
      const situacoes=estrutura.caixasChecked&&['PARCIAL','CONFERENCIA'].includes(status)?[
        listaSituacao('Aberto',models.map(m=>m.box).filter(openBox)),
        listaSituacao('Fechado',fechadosConfirmados),
        listaSituacao('Conferir',models.map(m=>m.box).filter(b=>!openBox(b)&&!caixaFechado(b)))
      ].filter(Boolean):[];
      const totalCaixas=estrutura.caixasChecked?history.filter(box=>
        text(box.equipeId)===text(row.id)&&estrutura.caixasIds.has(id(box))).length:'—';
      const ultimaSincronizacao=dateTime(estrutura.caixasSincronizadosEm);
      function valorIndicador(key) {
        if (!validado) return '<strong class="cx-metric-state">Conferindo…</strong>';
        if (!models.length) return '<strong>—</strong>';
        const chaves=key==='saidas'?['expenses','withdrawals']:[key];
        const itens=key==='current'&&status==='PARCIAL'?models.filter(m=>openBox(m.box)):models;
        if (itens.some(m=>chaves.some(campo=>m[campo]==null||
          (!openBox(m.box)&&camposFechamento[campo]&&m.fechamento?.[camposFechamento[campo]]==null)))) {
          return '<strong class="cx-metric-state">Não registrado</strong>';
        }
        return `<strong>${cash(itens.reduce((n,m)=>n+chaves.reduce((subtotal,campo)=>subtotal+num(m[campo]),0),0))}</strong>`;
      }
      const revisao=history.some(b=>b.revisaoAtiva===true);
      const rotulo=revisao?'Em revisão':rotulosSituacaoCaixa[status];
      const classeStatus=revisao?'is-warning':['CONFERENCIA','PARCIAL'].includes(status)?'is-warning':status==='ABERTO'?'is-open':status==='FECHADO'?'is-closed':'';
      const podeSelecionar=row.ativa&&estrutura.caixasChecked&&!ui.actionBusy&&
        (podeGerir('abrir')||podeGerir('fechar')||podeGerir('reabrir'));
      const membros=models.length?`
        <details class="cx-team-members cx-team-members-extra" data-cx-members="${esc(row.id)}"
          ${ui.expandedTeams.has(text(row.id))?'open':''}>
          <summary>Caixas dos vendedores <span class="material-symbols-rounded">expand_more</span></summary>
          <div class="cx-team-day-sellers">
            ${models.map(m=>{
              const box=m.box,responsavel=nomeResponsavel(box);
              return `<div class="cx-team-seller">
                <span class="material-symbols-rounded cx-team-seller-icon" aria-hidden="true">person</span>
                <button type="button" data-cx-open-box="${esc(id(box))}" data-cx-team="${esc(row.id)}">
                  <strong>${esc(responsavel)}</strong><small>${openBox(box)?'Caixa aberto':caixaFechado(box)?(upper(box.status)==='DIVERGENTE'?'Caixa fechado · divergência aceita':'Caixa fechado'):'Caixa em conferência'}</small>
                </button>
                <span class="cx-team-seller-value">${estrutura.caixasChecked&&conferido(m)?cash(m.current):'Conferindo…'}</span>
                <label class="cx-box-check" title="Selecionar caixa">
                  <input type="checkbox" data-cx-select-box="${esc(id(box))}"
                    aria-label="Selecionar caixa de ${esc(responsavel)}"
                    ${ui.selectedBoxes.has(id(box))?'checked':''}
                    ${!openBox(box)||!podeSelecionar||!podeGerir('fechar')?'disabled':''}>
                  <span class="material-symbols-rounded" aria-hidden="true">check</span>
                </label>
              </div>`;
            }).join('')}
          </div>
        </details>`:'';
      return `<article class="cx-team-day-card cx-approved-team ${classeStatus}"
        data-cx-card-team="${esc(row.id)}" data-cx-summary-expanded="false">
        <div class="cx-team-day-top">
          <label class="cx-team-select" title="Selecionar equipe">
            <input type="checkbox" data-caixas-equipe="${esc(row.id)}"
              aria-label="Selecionar equipe ${esc(row.nome)}"
              ${ui.selected.has(text(row.id))?'checked':''} ${!podeSelecionar?'disabled':''}>
            <span class="material-symbols-rounded" aria-hidden="true">check</span>
          </label>

          <a class="cx-team-name-link" href="#caixas" data-cx-open="${esc(row.id)}"
            aria-label="Abrir jornada da equipe ${esc(row.nome)}">${esc(row.nome)}</a>
          <div class="cx-team-status-date" aria-label="Situação e data do caixa">
          ${rotulo?`<span class="cx-team-day-status ${classeStatus}" aria-label="${rotulo}">
            <small class="cx-status-label">Situação:</small><span class="cx-status-dot" aria-hidden="true"></span>
            ${rotulo}
          </span>`:`<small class="cx-team-status-note">${!estrutura.caixasChecked||latest?'Situação a confirmar':'Sem caixa registrado'}</small>`}
            <span class="cx-team-head-meta-item cx-team-date">
              <span class="material-symbols-rounded" aria-hidden="true">calendar_month</span>
              <span><small>Data:</small><strong>${esc(dataJornada)}</strong></span>
            </span>
            <span class="cx-team-head-meta-item cx-team-sync">
              <span class="material-symbols-rounded" aria-hidden="true">sync</span>
              <span><small>Última sincronização</small><strong>${esc(ultimaSincronizacao)}</strong></span>
            </span>
          </div>

          <details class="cx-team-card-menu" data-cx-card-menu>
            <summary aria-label="Mais ações da equipe ${esc(row.nome)}"
              title="Mais ações"><span class="material-symbols-rounded" aria-hidden="true">more_vert</span></summary>
            <div class="cx-team-card-menu-panel">
              <button type="button" data-cx-open="${esc(row.id)}">Abrir equipe</button>
              ${podeGerir('reabrir')&&podeGerir('revisar')&&models.length?`<button type="button" data-cx-menu-revisao="${esc(row.id)}">Revisão de caixa</button>`:''}
              ${models.length?`<button type="button" data-cx-toggle-members="${esc(row.id)}">
                ${ui.expandedTeams.has(text(row.id))?'Ocultar caixas dos vendedores':'Ver caixas dos vendedores'}</button>`:''}
              ${podeSelecionar?`<button type="button" data-cx-menu-select-team="${esc(row.id)}">
                ${ui.selected.has(text(row.id))?'Desmarcar equipe':'Selecionar equipe'}</button>`:''}
              ${row.ativa&&podeGerir('abrir')?`<button type="button" data-cx-menu-calendar="${esc(row.id)}" ${estrutura.caixasChecked&&!ui.actionBusy&&elegibilidade.nova?'':'disabled'}>
                Abrir caixa por data</button>`:''}
              ${row.ativa&&podeGerir('reabrir')?`<button type="button" data-cx-menu-reopen="${esc(row.id)}" ${estrutura.caixasChecked&&!ui.actionBusy&&elegibilidade.reabriveis.length?'':'disabled'}>Reabrir último caixa fechado</button>`:''}
            </div>
          </details>
        </div>
        ${situacoes.length?`<p class="cx-team-alert" role="status" data-cx-situacao-vendedores>${esc(situacoes.join(' · '))}</p>`:''}
        <div class="cx-approved-metrics" aria-label="Indicadores financeiros de ${esc(row.nome)}">
          <div class="cx-approved-balances">
            <div class="cx-approved-metric cx-approved-current cx-approved-balance">
              <span class="cx-approved-icon material-symbols-rounded" aria-hidden="true">account_balance_wallet</span>
              <div class="cx-approved-value">
                <small>${jornadaFechada?'Caixa final':'Caixa Atual'}</small>
                ${valorIndicador(jornadaFechada?'final':'current')}
                <div class="cx-balance-breakdown">
                  <span class="cx-card-breakdown-row"><small>Caixa inicial</small>${valorIndicador('initial')}</span>
                  <span class="cx-card-breakdown-row"><small>Caixas no histórico</small><strong>${totalCaixas}</strong></span>
                </div>
              </div>
            </div>
            <div class="cx-approved-metric cx-approved-current cx-approved-balance cx-approved-wallet">
              <span class="cx-approved-icon material-symbols-rounded" aria-hidden="true">wallet</span>
              <div class="cx-approved-value">
                <small>${jornadaFechada?'Carteira final':'Carteira atual'}</small>
                ${valorIndicador('wallet')}
                <div class="cx-balance-breakdown">
                  <span class="cx-card-breakdown-row"><small>Carteira inicial</small>${valorIndicador('walletInitial')}</span>
                </div>
              </div>
            </div>
            <div class="cx-approved-metric cx-approved-current cx-approved-balance cx-approved-sales-total">
              <span class="cx-approved-icon material-symbols-rounded" aria-hidden="true">trending_up</span>
              <div class="cx-approved-value">
                <small>Vendas</small>
                ${valorIndicador('loans')}
                <div class="cx-sales-breakdown">
                  <span class="cx-card-breakdown-row"><small>Novas</small>${valorIndicador('newSales')}</span>
                  <span class="cx-card-breakdown-row"><small>Renovações</small>${valorIndicador('renewedSales')}</span>
                </div>
              </div>
            </div>
          </div>
          <div class="cx-approved-jornada-info">
            <div class="cx-approved-movements">
              ${[
                ['received','Recolhido','payments','cx-approved-inflow'],
                ['income','Ingressos','add_card','cx-approved-income'],
                ['saidas','Saídas','receipt_long','cx-approved-expenses cx-approved-saidas']
              ].map(([key,label,icon,classe])=>`<div class="cx-approved-metric ${classe}">
                <span class="cx-approved-icon material-symbols-rounded" aria-hidden="true">${icon}</span>
                <span class="cx-approved-value"><small>${label}</small>
                  ${valorIndicador(key)}
                  ${key==='received'?`<span class="cx-card-movement-breakdown"><span class="cx-card-breakdown-row"><small>Pretendido</small>${valorIndicador('expected')}</span></span>`:
                    key==='saidas'?`<span class="cx-card-movement-breakdown">
                      <span class="cx-card-breakdown-row"><small>Gastos</small>${valorIndicador('expenses')}</span>
                      <span class="cx-card-breakdown-row"><small>Retiros</small>${valorIndicador('withdrawals')}</span>
                    </span>`:''}</span>
              </div>`).join('')}
            </div>
          </div>
        </div>
        ${membros}
        ${avisos.length?`<p class="cx-team-alert" role="status">${esc(avisos.join(' · '))}</p>`:''}
      </article>`;
    }).join('');
  }
  function render() {
    if (!allowed()) {pararObservacaoCaixas();return false;}
    syncContext();const host = card();if (!host) return false;
    if(telaCaixasAtiva()){
      if(!estrutura.loaded&&!estrutura.loading&&!estrutura.error)void carregarEstrutura();
      if(estrutura.loaded&&!estrutura.loading&&!estrutura.caixasAttempted)void carregarCaixasServidor();
    }
    if(estrutura.caixasChecked)observarFechamentos();
    // Seleções de equipes removidas ou fora do escopo não podem acionar operações em lote.
    if(estrutura.loaded){
      const idsPermitidos=new Set(rows().map(row=>text(row.id)));
      for(const selectedId of ui.selected)if(!idsPermitidos.has(selectedId))ui.selected.delete(selectedId);
    }
    if (ui.detail) {if(!ui.box&&!ui.error)renderTeamDay(host);else renderDetail(host);return true; }
    const todasEquipes=rows(true);
    const totalAtivas=todasEquipes.filter(row=>row.ativa).length;
    const totalInativas=todasEquipes.length-totalAtivas;
    const all=todasEquipes.filter(row=>ui.equipesFiltro==='todas'||
      (ui.equipesFiltro==='inativas'?!row.ativa:row.ativa));
    const searchTerm=equipeNomeNormalizado(ui.search);
    const matchesSearch=row=>!searchTerm||
      [row.nome,...row.vendedores.flatMap(v=>[v.nome,v.nomeCompleto,v.email])]
        .some(value=>equipeNomeNormalizado(value).includes(searchTerm));
    const allEntries=all.map(row=>{
      const history=teamBoxes(row),active=history.filter(openBox),
        latest=active[0]||history[0],
        boxes=latest?history.filter(b=>boxDay(b)===boxDay(latest)):[];
      const models=boxes.map(b=>{
        const cache=overview.get(id(b));
        const current=assinaturaCaixa(b);
        return model(b,cache?.fingerprint===current?cache.data:cachedData());
      });
      const status=estrutura.caixasChecked&&boxes.every(b=>verifiedBoxes.has(id(b)))?estadoCaixasDoDia(boxes):'';
      return {row,latest,history,models,status,
        semResumoHistorico:models.some(m=>!openBox(m.box)&&!overview.get(id(m.box))?.data?.closure),
        avisos:[...new Set([...history.map(box=>avisoVinculoCaixa(row,box)).filter(Boolean),
          ...avisosDuplicidadePorVendedor(row,history)])]};
    });
    const searchedEntries=allEntries.filter(v=>(!ui.team||text(v.row.id)===ui.team)&&matchesSearch(v.row));
    const entries=searchedEntries.filter(v=>!ui.status||v.status===ui.status||(ui.status==='ABERTO'&&v.status==='PARCIAL'))
      .sort((a,b)=>{
        const cmp=a.row.nome.localeCompare(b.row.nome,'pt-BR',{sensitivity:'base'});
        if(ui.order==='name-desc')return -cmp;
        if(ui.order==='open'){
          const openCount=row=>row.history.filter(openBox).length;
          return openCount(b)-openCount(a)||cmp;
        }
        return cmp;
      });
    // Ações em lote nunca podem atingir uma equipe que desapareceu dos filtros.
    if(estrutura.loaded){
      const exibidas=new Set(entries.map(v=>text(v.row.id)));
      for(const selectedId of ui.selected)if(!exibidas.has(selectedId))ui.selected.delete(selectedId);
    }
    const vendedoresUnicos=new Set(all.flatMap(row=>row.vendedores.map(v=>id(v)||text(v.authUid||v.email)))).size;
    const equipesSemVendedor=all.filter(row=>!row.vendedores.length).length;
    const total = key => entries.reduce((n,v)=>n+v.models.reduce((n,m)=>n+num(m[key]),0),0), selected=ui.selected;
    const caixasMarcados=unique(entries.filter(v=>v.row.ativa)
      .flatMap(v=>v.models.map(m=>m.box))
      .filter(box=>openBox(box)&&ui.selectedBoxes.has(id(box))));
    const caixaVisivel=new Set(caixasMarcados.map(id));
    for(const selecionado of ui.selectedBoxes)if(!caixaVisivel.has(selecionado))ui.selectedBoxes.delete(selecionado);
    const acoes=disponibilidadeAcoesEquipes(entries,selected,access().perfil,ui.actionBusy||!estrutura.caixasChecked,caixasMarcados);
    const totalMarcado=acoes.equipesSelecionadas+caixasMarcados.length;
    const totalParaFechar=acoes.caixasParaFechar.length;
    const resumoSelecao=totalMarcado?[
      acoes.equipesSelecionadas===1?'1 equipe':
        acoes.equipesSelecionadas>1?`${acoes.equipesSelecionadas} equipes`:'',
      totalParaFechar===1?'1 caixa aberto':`${totalParaFechar} caixas abertos`
    ].filter(Boolean).join(' · '):'';
    const syncState=estrutura.error||estrutura.caixasError?'is-error':
      estrutura.caixasChecked?'is-ready':'is-loading';
    const syncText=estrutura.error?'Não foi possível confirmar as equipes':
      estrutura.caixasError?'Conferência incompleta. Use Atualizar dados.':
      estrutura.caixasChecked?'Sincronizado':
      estrutura.loading?'Consultando equipes no servidor…':
      estrutura.loaded?'Conferindo caixas no servidor…':'Aguardando consulta';
    // Indicadores do topo consideram apenas caixas abertos da equipe e nunca
    // misturam o último caixa fechado com a operação corrente.
    const abertosNaTela=unique(entries.flatMap(v=>v.history.filter(openBox)));
    const modelosAbertos=entries.flatMap(v=>v.models.filter(m=>openBox(m.box)));
    const modelosNaTela=entries.flatMap(v=>v.models);
    const overviewConferido=m=>{
      const caixa=m.box,registro=overview.get(id(caixa));
      const fingerprint=assinaturaCaixa(caixa);
      return verifiedBoxes.has(id(caixa))&&!!registro?.data&&!registro.error&&registro.fingerprint===fingerprint;
    };
    const valorLinha=(models,k,status)=>{
      const itens=k==='current'&&status==='PARCIAL'?models.filter(m=>openBox(m.box)):models;
      return cash(itens.some(m=>m[k]==null)?null:itens.reduce((n,m)=>n+num(m[k]),0));
    };
    const totaisConferidos=modelosNaTela.every(overviewConferido);
    const semResumoHistorico=entries.some(v=>v.semResumoHistorico);
    const resumoVazio=estrutura.caixasChecked?'Sem registros':'Conferindo…';
    const valorAtual=!estrutura.caixasChecked?'Conferindo…':!abertosNaTela.length?'Sem caixa aberto':
      !modelosAbertos.every(overviewConferido)||abertosNaTela.length!==modelosAbertos.length?'Conferindo…':
      modelosAbertos.some(m=>m.current==null)?'Não registrado':
      cash(modelosAbertos.reduce((sum,m)=>sum+num(m.current),0));
    const indicadorFinanceiro=key=>!estrutura.caixasChecked?'Conferindo…':!modelosNaTela.length?resumoVazio:
      !totaisConferidos?'Conferindo…':
      ((key==='loans'||key==='received')&&semResumoHistorico)||modelosNaTela.some(m=>m[key]==null)
        ?'Não registrado':cash(total(key));
    host.innerHTML = `<div data-caixas-supervisao><header class="cx-head cx-approved-head"><div class="cx-head-brand">
  <span class="cx-brand-wordmark" aria-label="ÍNTEGRO">ÍNTE<b>GRO</b></span>
  <span class="cx-brand-divider" aria-hidden="true"></span><h2>Caixas</h2>
</div></header><div class="cx-query-row"><div class="cx-commandbar"><div class="cx-searchbar"><label><span class="cx-search-icon" aria-hidden="true">⌕</span><input type="search" autocomplete="off" data-cx-search value="${esc(ui.search)}" placeholder="Equipe ou vendedor" aria-label="Buscar equipe, vendedor ou e-mail"></label><button class="cx-search-clear" type="button" data-cx-search-clear ${ui.search?'':'hidden'} aria-label="Limpar pesquisa"><span class="material-symbols-rounded" aria-hidden="true">close</span></button></div></div><details class="cx-filter-options" data-cx-filters ${ui.filtersOpen?'open':''}><summary aria-label="Filtros e ordenação" title="Filtros e ordenação" data-cx-filter-active="${Boolean(ui.team||ui.status||ui.equipesFiltro!=='ativas'||ui.order!=='name')}"><span class="material-symbols-rounded" aria-hidden="true">tune</span><span class="cx-filter-caption">Filtros${ui.team||ui.status||ui.equipesFiltro!=='ativas'||ui.order!=='name'?' · ativos':''}</span><span class="cx-filter-state">${esc(all.find(r=>text(r.id)===ui.team)?.nome||'Todas as equipes')} · ${esc(rotulosSituacaoCaixa[ui.status]||'Todos os estados')}</span></summary><div class="cx-filters">
  <fieldset class="cx-team-situation">
    <legend>Situação das equipes</legend>
    <div class="cx-team-situation-options">
      ${[['ativas','Ativas',totalAtivas],['inativas','Inativas',totalInativas],['todas','Todas',todasEquipes.length]]
        .map(([value,label,quantidade])=>`<button type="button" data-cx-team-situation="${value}" class="${ui.equipesFiltro===value?'active':''}"
          aria-pressed="${ui.equipesFiltro===value}">${label}<span>${estrutura.loaded?quantidade:'—'}</span></button>`).join('')}
    </div>
  </fieldset>
  <label>Equipe<select data-cx-team>${option('','Todas as equipes permitidas',ui.team)}${all.map(r=>option(r.id,r.nome,ui.team)).join('')}</select></label><label>Estado do caixa<select data-cx-status>${[['','Todos'],...Object.entries(rotulosSituacaoCaixa)].map(([v,l])=>option(v,l,ui.status)).join('')}</select></label><label class="cx-sort-filter">Ordenar equipes<select data-cx-order aria-label="Ordenar equipes">${[['name','Nome A–Z'],['name-desc','Nome Z–A'],['open','Em operação primeiro']].map(([v,label])=>option(v,label,ui.order)).join('')}</select></label><button class="ghost-btn" data-cx-clear>Limpar filtros</button></div></details><footer class="cx-footer">
  <details class="cx-actions-dropdown" data-cx-actions>
    <summary class="cx-actions-trigger" aria-label="Ações de caixas${totalMarcado?", "+totalMarcado+" selecionados":""}" title="Ações de caixas"><span class="material-symbols-rounded" aria-hidden="true">more_horiz</span>
      <span class="cx-actions-caption">Ações</span>${totalMarcado?` <small class="cx-action-count">${totalMarcado}</small>`:''}
      <span class="material-symbols-rounded cx-action-chevron" aria-hidden="true">expand_more</span></summary>
    <div class="cx-actions-panel" role="group" aria-label="Ações de caixas">
      <button id="btnAbrirCaixasSelecionadas" type="button" class="cx-action-positive" ${acoes.podeAbrir?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">lock_open</span>Abrir caixas selecionados</button>
      ${podeGerir('reabrir')&&podeGerir('revisar')?`<button type="button" data-cx-revisao-from-actions class="cx-action-warning" ${estrutura.caixasChecked&&!ui.actionBusy?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">fact_check</span>Revisão de caixa</button>`:''}
      <button id="btnReabrirCaixasSelecionadas" type="button" class="cx-action-positive" ${acoes.podeReabrir?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">lock_reset</span>Reabrir últimos caixas fechados</button>
      <button id="btnFecharCaixasSelecionadas" type="button" class="cx-action-warning" ${acoes.podeFechar?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">lock</span>Fechar caixas selecionados</button>
      <button type="button" data-cx-open-date-from-actions ${!podeGerir('abrir')||ui.actionBusy||!estrutura.caixasChecked||(acoes.equipesSelecionadas&&!acoes.podeAbrir)?'disabled':''}>
        <span class="material-symbols-rounded" aria-hidden="true">calendar_month</span>Abrir caixa por data</button>
      <button type="button" data-cx-select-all-teams ${acoes.podeSelecionar?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">group_add</span>Selecionar equipes exibidas</button>
      <button type="button" data-cx-select-open-boxes ${acoes.podeSelecionarAbertos?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">checklist</span>Selecionar caixas abertos</button>
      <button type="button" data-cx-clear-marks ${!totalMarcado||ui.actionBusy?'disabled':''}>
        <span class="material-symbols-rounded" aria-hidden="true">deselect</span>Limpar seleção</button>
      <button type="button" data-cx-refresh ${estrutura.loading||estrutura.caixasLoading||ui.actionBusy?'disabled':''}>
        <span class="material-symbols-rounded" aria-hidden="true">refresh</span>Atualizar dados</button></div></details></footer></div><div class="cx-operational-pulse" aria-label="Resumo da estrutura da empresa"><div><span>Equipes exibidas</span><strong>${estrutura.loaded?all.length:'—'}</strong></div><div><span>Vendedores vinculados</span><strong>${estrutura.loaded?vendedoresUnicos:'—'}</strong></div><div><span>Caixas individuais abertos</span><strong>${estrutura.caixasChecked?abertosNaTela.length:'—'}</strong></div></div>
    <div class="cx-list-toolbar">
      <div class="cx-list-heading">
        <h3>Equipes</h3>
        <span role="status" aria-label="${estrutura.loaded?`${entries.length} de ${all.length} equipes exibidas`:'Consultando equipes'}">
          ${estrutura.loaded?`${entries.length}/${all.length}`:'—'}
        </span>
      </div>
      <div class="cx-list-selection">
        <label class="cx-select-all">
          <input type="checkbox" data-cx-all aria-describedby="caixasSelectionCount"
            ${acoes.todasSelecionadas?'checked':''} ${acoes.podeSelecionar?'':'disabled'}>
          <span>Selecionar todos</span>
        </label>
        <span id="caixasSelectionCount" role="status">${resumoSelecao}</span>
      </div>
      <div class="cx-list-notices" data-cx-list-notices>
        <p class="cx-sync-state ${syncState}" role="status"${syncState==='is-ready'?' title="Equipes e caixas conferidos no servidor"':''}>${syncText}</p>${estrutura.caixasError?'<button type="button" data-cx-retry-boxes>Tentar novamente</button>':''}
      </div>

    </div>
    <div class="cx-box-grid" aria-label="Equipes e caixas por dia">
      ${entries.length?renderCardsCaixa(entries,overviewConferido):`<section class="cx-mobile-empty" role="status">
        <span class="material-symbols-rounded" aria-hidden="true">inventory_2</span>
        <strong>${estrutura.loading?'Consultando equipes…':estrutura.error?'Falha na consulta':
          ui.search?'Nenhuma equipe corresponde à pesquisa':
          ui.equipesFiltro==='ativas'?'Nenhuma equipe ativa encontrada':
          ui.equipesFiltro==='inativas'?'Nenhuma equipe inativa encontrada':'Nenhuma equipe encontrada'}</strong>
        <p>${estrutura.error?esc(estrutura.error):estrutura.loading?'Aguarde a confirmação dos dados pelo servidor.':'Revise os filtros ou consulte todas as equipes da empresa.'}</p>
        ${estrutura.error?'<button type="button" data-cx-retry-load>Tentar novamente</button>':estrutura.loaded&&ui.equipesFiltro!=='todas'?
          '<button type="button" data-cx-open-filters>Abrir filtros</button>':''}
      </section>`}</div><div class="cx-table-scroll cx-overview-scroll"><table class="integro-caixas-overview"><thead><tr><th></th><th>Equipe e vendedores</th><th>Estado</th><th>Caixa / data</th><th>Caixa inicial</th><th>Caixa atual</th><th>Carteira final</th><th>Progresso</th><th>Última atualização</th></tr></thead><tbody>${entries.map(({row,latest,history,models,avisos,status})=>`<tr data-cx-row="${esc(row.id)}" tabindex="0" aria-label="Consultar caixas da equipe ${esc(row.nome)}"><td><input type="checkbox" data-caixas-equipe="${esc(row.id)}" aria-label="Selecionar ${esc(row.nome)}" ${selected.has(text(row.id))?'checked':''} ${!row.ativa||!estrutura.caixasChecked?'disabled':''}></td><td><button class="cx-team-link" data-cx-open="${esc(row.id)}">${esc(row.nome)}</button><small class="cx-team-count">${row.vendedores.length?row.vendedores.length+' vendedor(es) vinculado(s)':'Sem vendedor vinculado — confira o cadastro da equipe'}</small><div class="cx-sellers">${row.vendedores.slice(0,4).map(v=>{const idsVendedor=new Set([id(v),v.authUid,v.uid].filter(Boolean).map(text));const pertence=b=>[...identities(b)].some(ref=>idsVendedor.has(ref));const aberto=estrutura.caixasChecked&&history.some(b=>openBox(b)&&pertence(b));const existente=estrutura.caixasChecked&&history.some(pertence);return `<span class="cx-seller-chip ${aberto?'is-open':existente?'is-closed':'is-pending'}"><b>${esc(v.nome||v.nomeCompleto||v.email||'Vendedor')}</b><small>${!estrutura.caixasChecked?'Conferindo…':aberto?'Aberto':existente?'Sem caixa aberto':'Sem caixa registrado'}</small></span>`;}).join('')}${row.vendedores.length>4?`<span class="cx-seller-more">+${row.vendedores.length-4} vendedor(es)</span>`:''}</div></td><td>${status?badge(status):latest?'Situação a confirmar':'—'}${models.length>1?`<small>${models.filter(m=>openBox(m.box)).length} aberto(s) · ${models.filter(m=>caixaFechado(m.box)).length} fechado(s) nesta equipe (não por vendedor)</small>`:''}${avisos.length?`<small role="status" style="display:block;color:#b45309">${esc(avisos.join(' · '))}</small>`:''}</td><td data-label="Caixa / data">${latest?`<strong>${dateBR(boxDay(latest))}</strong><small>${esc(latest.numeroCaixa || latest.codigo || 'Caixa do dia')}${models.length>1?` · ${models.length} vendedores`:''}</small>`:'—'}</td>${['initial','current','wallet'].map(k=>`<td data-label="${({initial:'Caixa inicial',current:'Caixa atual',wallet:'Carteira final'})[k]}">${!models.length?'—':models.some(m=>!overviewConferido(m))?'Conferindo…':valorLinha(models,k,status)}</td>`).join('')}<td data-label="Progresso">${models.every(m=>m.progress!=null)?`<div class="cx-progress"><progress max="100" value="${Math.round(models.reduce((n,m)=>n+num(m.progress),0)/(models.length||1))}" aria-label="Progresso das cobranças"></progress><span>${Math.round(models.reduce((n,m)=>n+num(m.progress),0)/(models.length||1))}%</span></div>`:models.length?`<span class="cx-progress-empty">${models.some(m=>overview.get(id(m.box))?.error)?'Consulta indisponível':models.some(m=>!overview.has(id(m.box)))?'Consultando…':'Não registrado'}</span>`:'—'}</td><td data-label="Última atualização">${latest?dateTime(latest.atualizadoEm||latest.fechadoEm||latest.abertoEm):'—'}</td></tr>`).join('')||`<tr><td colspan="9">${estrutura.loading?'Carregando equipes da empresa…':estrutura.error?'Falha ao carregar equipes: '+esc(estrutura.error):!estrutura.loaded?'Aguardando consulta das equipes…':all.length?'Nenhuma equipe encontrada para os filtros selecionados.':'Nenhuma equipe ativa disponível para este acesso. Confira as equipes cadastradas e suas permissões.'}</td></tr>`}</tbody></table></div></div>`;
    host.querySelector('[data-cx-filters]').ontoggle=e=>{if(e.currentTarget.isConnected)ui.filtersOpen=e.currentTarget.open;};
    host.querySelector('[data-cx-clear]').onclick=()=>{
      ui.equipesFiltro='ativas';ui.team='';ui.status='';ui.search='';ui.order='name';
      ui.filtersOpen=true;ui.selected.clear();ui.selectedBoxes.clear();render();
      host.querySelector('[data-cx-clear]')?.focus();
    };
    host.querySelector('[data-cx-retry-boxes]')?.addEventListener('click',()=>void carregarCaixasServidor(true));
    host.querySelector('[data-cx-retry-load]')?.addEventListener('click',()=>void carregarEstrutura(true,true));
    host.querySelector('[data-cx-open-filters]')?.addEventListener('click',()=>{
      const filters=host.querySelector('[data-cx-filters]');
      ui.filtersOpen=true;filters.open=true;filters.querySelector('summary')?.focus();
    });
    host.querySelectorAll('[data-cx-team-situation]').forEach(button=>button.onclick=()=>{
      ui.equipesFiltro=button.dataset.cxTeamSituation;
      ui.team='';ui.status='';ui.filtersOpen=true;
      ui.selected.clear();ui.selectedBoxes.clear();render();
      host.querySelector(`[data-cx-team-situation="${ui.equipesFiltro}"]`)?.focus();
    });
    host.querySelector('[data-cx-order]')?.addEventListener('change',event=>{
      ui.order=event.target.value;ui.filtersOpen=true;render();host.querySelector('[data-cx-order]')?.focus({preventScroll:true});
    });
    host.querySelector('[data-cx-search-clear]').onclick=()=>{ui.search='';render();host.querySelector('[data-cx-search]')?.focus();};
    host.querySelector('[data-cx-team]').onchange=e=>{ui.team=e.target.value;render();};host.querySelector('[data-cx-status]').onchange=e=>{ui.status=e.target.value;render();};
    host.querySelector('[data-cx-search]').oninput=e=>{const field=e.currentTarget;const position=field.selectionStart;ui.search=field.value;render();const next=host.querySelector('[data-cx-search]');if(next){next.focus();try{next.setSelectionRange(position,position);}catch(_){}}};
    host.querySelector('[data-cx-refresh]').onclick=async event=>{
      if(ui.actionBusy)return;
      const button=event.currentTarget;
      ui.actionBusy=true;button.disabled=true;
      try {
        await carregarEstrutura(true);
        if(estrutura.error)throw Error('Falha ao atualizar equipes: '+estrutura.error);
        await carregarCaixasServidor(true);
        if(estrutura.caixasError)throw Error(estrutura.caixasError);
        overview.clear();
        actionFeedback('Caixas atualizados com dados confirmados pelo servidor.');
      }catch(error){
        actionFeedback('Não foi possível atualizar os caixas: '+text(error.message),true);
      }finally{ui.actionBusy=false;if(button.isConnected)button.disabled=false;render();}
    };
    host.querySelectorAll('[data-cx-open]').forEach(b=>b.onclick=event=>{event.preventDefault();open(b.dataset.cxOpen);});
    host.querySelectorAll('[data-cx-open-box]').forEach(button=>{
      button.onclick=()=>open(button.dataset.cxTeam,button.dataset.cxOpenBox);
    });
    host.querySelectorAll('[data-cx-toggle-members]').forEach(button=>{
      button.onclick=()=>{
        const teamId=text(button.dataset.cxToggleMembers);
        if(ui.expandedTeams.has(teamId))ui.expandedTeams.delete(teamId);
        else ui.expandedTeams.add(teamId);
        render();
      };
    });
    host.querySelectorAll('[data-cx-menu-select-team]').forEach(button=>{
      button.onclick=()=>{
        const teamId=text(button.dataset.cxMenuSelectTeam);
        if(!rows().some(row=>text(row.id)===teamId)){actionFeedback('Equipe sem permissão para operar.',true);return;}
        ui.selectedBoxes.clear();
        if(ui.selected.has(teamId))ui.selected.delete(teamId);
        else ui.selected.add(teamId);
        render();
      };
    });
    host.querySelectorAll('[data-cx-menu-revisao]').forEach(button=>{
      button.onclick=async()=>{
        const entry=entries.find(v=>text(v.row.id)===text(button.dataset.cxMenuRevisao));
        if(!entry||ui.actionBusy)return;
        try{await escolherCaixaRevisao(alvosRevisaoEquipe(entry));}
        catch(error){actionFeedback(error.message||'Falha ao consultar revisão.',true);}
      };
    });
    host.querySelectorAll('[data-cx-menu-reopen]').forEach(button=>{
      button.onclick=async()=>{
        if(button.disabled||ui.actionBusy)return;
        const entry=entries.find(v=>text(v.row.id)===text(button.dataset.cxMenuReopen));
        if(!entry)return;
        try{await reabrirCaixasConfirmados(elegibilidadeAberturaEquipe(entry.row,entry.history,diaSaoPaulo.format(new Date())).reabriveis);}
        catch(error){actionFeedback(error.message||'Não foi possível reabrir o caixa.',true);}
      };
    });
    host.querySelectorAll('[data-cx-menu-calendar]').forEach(button=>{
      button.onclick=()=>{
        if(button.disabled||ui.actionBusy)return;
        const teamId=text(button.dataset.cxMenuCalendar);
        if(!podeGerir('abrir')||!rows().some(row=>text(row.id)===teamId)){
          actionFeedback('Equipe ou permissão indisponível para abertura.',true);return;
        }
        if(typeof global.IntegroCaixaDatas?.abrir==='function')
          global.IntegroCaixaDatas.abrir({equipeId:teamId});
        else actionFeedback('Calendário de abertura indisponível.',true);
      };
    });
    host.querySelectorAll('[data-cx-members]').forEach(detail=>{
      detail.addEventListener('toggle',()=>{
        const equipeId=text(detail.dataset.cxMembers);
        if(detail.open)ui.expandedTeams.add(equipeId);
        else ui.expandedTeams.delete(equipeId);
      });
    });
    host.querySelectorAll('[data-cx-card-team]').forEach(card=>{
      card.addEventListener('click',event=>{
        if(event.target.closest('button,input,label,summary,details,a,select'))return;
        open(card.dataset.cxCardTeam);
      });
    });
    host.querySelectorAll('[data-cx-select-box]').forEach(checkbox=>{
      checkbox.onchange=()=>{
        const caixaId=text(checkbox.dataset.cxSelectBox);
        checkbox.checked?ui.selectedBoxes.add(caixaId):ui.selectedBoxes.delete(caixaId);
        // Uma seleção individual não deve fechar caixas não selecionados da equipe.
        if(checkbox.checked)ui.selected.clear();
        render();
      };
    });
    host.querySelector('[data-cx-open-date-from-actions]')?.addEventListener('click',event=>{
      if(event.currentTarget.disabled||ui.actionBusy)return;
      host.querySelector('[data-cx-actions]').open=false;
      if(typeof global.IntegroCaixaDatas?.abrir==='function')global.IntegroCaixaDatas.abrir();
      else actionFeedback('Calendário de abertura indisponível. Atualize a página.',true);
    });
    const selecionarTodos=host.querySelector('[data-cx-all]');
    selecionarTodos.indeterminate=!acoes.todasSelecionadas&&totalMarcado>0;
    const marcarEquipesExibidas = marcar => {
      if(!acoes.podeSelecionar||ui.actionBusy)return;
      ui.selected.clear();
      ui.selectedBoxes.clear();
      if(marcar)acoes.equipesExibidas.forEach(entry=>ui.selected.add(text(entry.row.id)));
      render();
      host.querySelector('[data-cx-all]')?.focus();
    };
    selecionarTodos.onchange=event=>marcarEquipesExibidas(event.target.checked);
    host.querySelector('[data-cx-select-all-teams]')?.addEventListener('click',()=>marcarEquipesExibidas(true));
    host.querySelector('[data-cx-select-open-boxes]')?.addEventListener('click',()=>{
      if(!acoes.podeSelecionarAbertos||ui.actionBusy)return;
      ui.selected.clear();
      ui.selectedBoxes.clear();
      acoes.caixasAbertos.forEach(box=>ui.selectedBoxes.add(id(box)));
      render();
      host.querySelector('[data-cx-all]')?.focus();
    });
    host.querySelector('[data-cx-clear-marks]')?.addEventListener('click',()=>{
      if(ui.actionBusy)return;
      ui.selected.clear();ui.selectedBoxes.clear();render();
      host.querySelector('[data-cx-all]')?.focus();
    });
    host.querySelectorAll('[data-cx-row]').forEach(row=>{row.onclick=e=>{if(!e.target.closest('button,input,select,a'))open(row.dataset.cxRow);};row.onkeydown=e=>{if(e.target===row&&['Enter',' '].includes(e.key)){e.preventDefault();open(row.dataset.cxRow);}};});
    host.querySelectorAll('[data-caixas-equipe]').forEach(c=>c.onchange=e=>{const team=text(c.dataset.caixasEquipe);ui.selectedBoxes.clear();e.target.checked?ui.selected.add(team):ui.selected.delete(team);render();});
    host.querySelector('#btnAbrirCaixasSelecionadas').onclick=async()=>{
      if(ui.actionBusy||!acoes.podeAbrir)return;
      const contexto=ui.context;
      ui.actionBusy=true;render();
      try{await abrirSelecionados();}
      catch(error){if(contextoCaixas()===contexto)actionFeedback(error.message||'Não foi possível abrir os caixas.',true);}
      finally{if(contextoCaixas()===contexto){ui.actionBusy=false;render();}}
    };
    host.querySelector('[data-cx-revisao-from-actions]')?.addEventListener('click',async event=>{
      if(event.currentTarget.disabled)return;
      const selecionados=ui.selectedBoxes.size?entries.flatMap(entry=>entry.history.filter(b=>ui.selectedBoxes.has(id(b)))):
        (ui.selected.size?entries.filter(entry=>ui.selected.has(text(entry.row.id))):entries).flatMap(alvosRevisaoEquipe);
      try{await escolherCaixaRevisao(selecionados);}catch(error){actionFeedback(error.message||'Não foi possível consultar revisão.',true);}
    });
    host.querySelector('#btnReabrirCaixasSelecionadas')?.addEventListener('click',async()=>{
      if(!acoes.podeReabrir||ui.actionBusy)return;
      try{await reabrirCaixasConfirmados(acoes.caixasParaReabrir);}
      catch(error){actionFeedback(error.message||'Não foi possível reabrir os caixas.',true);}
    });
    host.querySelector('#btnFecharCaixasSelecionadas').onclick=async()=>{
      if (ui.actionBusy||!acoes.podeFechar) return;
      ui.actionBusy=true;render();
      actionFeedback('Iniciando a conferência dos caixas selecionados...');
      try {
        const result=await fecharSelecionados(new Set(acoes.caixasParaFechar.map(id)));
        if (!result) {actionFeedback('Fechamento cancelado ou sem caixa elegível.');return;}
        const failed=totalFalhasFechamento(result);
        const success=Number(result.fechados||0) + Number(result.divergentes||0);
        const cancelled=Number(result.cancelados||0);
        actionFeedback(failed || cancelled || !success
          ? 'Fechamento não concluído para todos. Confirmados: '+success+'; cancelados: '+cancelled+'; bloqueados/erros: '+failed+'. '+String(result.falhas?.[0]?.message || 'Revise os caixas antes de tentar novamente.')
          : 'Fechamento confirmado no servidor. Caixas fechados: '+String(result.fechados||0)+'; divergentes: '+String(result.divergentes||0)+'.',failed>0 || cancelled>0 || !success);
      } catch (error) {
        console.error('Erro ao fechar caixas pelo supervisor:',error);
        actionFeedback(error?.message || 'Não foi possível executar o fechamento.',true);
        global.notificarIntegro?.(error?.message || 'Não foi possível executar o fechamento.');
      } finally {ui.actionBusy=false;render();}
    };
    host.querySelector("#btnAbrirCaixasSelecionadas").title=acoes.equipesSelecionadas
      ? (acoes.podeAbrir?'Consultar elegibilidade e abrir apenas caixas permitidos pelo servidor':'Nova abertura indisponível. Se o último caixa está fechado, use Reabrir.')
      : 'Selecione uma equipe para abrir caixas elegíveis';
    host.querySelector("#btnFecharCaixasSelecionadas").title=ui.selectedBoxes.size
      ? 'Conferir os caixas individuais selecionados'
      : acoes.podeFechar?'Conferir caixas abertos das equipes selecionadas':'Selecione equipe ou caixa aberto';
    if(estrutura.error)actionFeedback('Erro ao consultar equipes: '+estrutura.error,true);
    else if(ui.actionMessage)actionFeedback(ui.actionMessage,ui.actionError);
    if(estrutura.caixasChecked)unique(entries.flatMap(v=>[...v.models.map(m=>m.box),...v.history.filter(openBox)])).forEach(box=>loadOverview(box));return true;
  }
  async function query(collection, field, value, teamId = ui.detail, pool = null) {
    if (!value) return [];
    const db = global.db && typeof global.db !== 'function' ? global.db : global.firebase.firestore();
    const scopedTeam = access().perfil === 'supervisor' && field !== 'equipeId';
    if (scopedTeam && !teamId) throw new Error('Equipe não identificada para esta consulta.');
    const empresa=tenant(), campo=scopedTeam?'equipeId':field, alvo=scopedTeam?teamId:value;
    const chave=JSON.stringify([empresa,collection,campo,alvo]);
    let leitura=pool?.get(chave);
    if(!leitura){
      leitura=db.collection(collection).where('clientePlataformaId','==',empresa).where(campo,'==',alvo).limit(5000).get({source:'server'});
      pool?.set(chave,leitura);
    }
    const snap=await leitura;
    if (snap.docs.length>=5000) throw new Error('Há muitos registros para exibir integralmente. Refine a consulta.');
    return snap.docs.map(d=>({...d.data(),id:d.id})).filter(v=>!scopedTeam || text(v[field])===text(value));
  }
  async function open(teamId, boxId = '', jornada = '') {
    syncContext();const row=rows(true).find(r=>text(r.id)===text(teamId));if(!row)return;
    clientesJornada=null;
    if(ui.detail!==text(row.id)||ui.box!==text(boxId)){ui.records='todos';ui.recordsSearch='';}
    const revision=++ui.revision,escopo=contextoCaixas();ui.detail=text(row.id);ui.box=text(boxId);ui.teamDay=text(jornada);ui.teamRecords='';ui.teamClientFilter='';ui.data=null;ui.tab='resumo';ui.error='';ui.loading=true;ui.history=teamBoxes(row);render();
    try {
      // Enquanto a lista histórica é reconfirmada, já consultar os registros
      // dos caixas da data conhecida. Não exibir/autorizar com dados parciais.
      const conhecidos=ui.history.filter(b=>verifiedBoxes.has(id(b)));
      const diaConhecido=boxDay(conhecidos.find(openBox)||conhecidos[0]);
      if(estrutura.caixasChecked)conhecidos.filter(b=>boxId?id(b)===text(boxId):boxDay(b)===diaConhecido)
        .forEach(b=>void loadOverview(b,true));
      const poolHistorico=new Map();
      const lists=await Promise.all([query('caixas','equipeId',text(row.id),text(row.id),poolHistorico),
        ...(row.vendedores||[]).map(v=>query('caixas','vendedorId',id(v),text(row.id),poolHistorico))]);
      if(revision!==ui.revision||escopo!==contextoCaixas()||!allowed())return;
      ui.history=teamBoxes(row,lists.flat());
      const solicitado=text(boxId);
      if(solicitado&&!ui.history.some(b=>id(b)===solicitado)){ui.box='';
        throw Error('Este caixa não foi confirmado para a equipe selecionada.');}
      ui.teamDay=ui.history.some(b=>boxDay(b)===text(jornada))?text(jornada):boxDay(ui.history.find(openBox)||ui.history[0]);
      if(!solicitado){ui.box='';ui.loading=false;render();return;}
      ui.box=solicitado;
      await selectBox(ui.box);
    }catch(error){if(revision===ui.revision&&escopo===contextoCaixas()){ui.loading=false;ui.error=error.message||'Não foi possível consultar o histórico.';render();}}
  }
  async function fetchBox(box, overviewOnly = false, forcar = false) {
    overviewOnly=overviewOnly&&!openBox(box);
    const ctx=ui.context, escopo=contextoCaixas(), estruturaAtual=estrutura, empresa=tenant();
    const vigente=()=>ctx===ui.context&&estruturaAtual===estrutura&&escopo===contextoCaixas()&&allowed();
    const chave=JSON.stringify([ctx,id(box),assinaturaCaixa(box),overviewOnly]);
    const emCurso=leiturasCaixaEmCurso.get(chave);
    if(!forcar&&emCurso)return emCurso;
    const executar=async()=>{
      const db=global.db && typeof global.db!=='function'?global.db:global.firebase.firestore();
      const pool=new Map();
      const consultar=(colecao,campo,valor,equipe)=>query(colecao,campo,valor,equipe,pool);
      const buscarDados=async fresh=>{
        const ownQuery=async collection=>unique((await Promise.all([fresh.vendedorAuthUid?consultar(collection,'vendedorAuthUid',text(fresh.vendedorAuthUid),text(fresh.equipeId)):[],fresh.vendedorId?consultar(collection,'vendedorId',text(fresh.vendedorId),text(fresh.equipeId)):[]])).flat());
        const conferenciaSolicitada=openBox(fresh)&&podeGerir("fechar");
        const [sales,payments,moves,visits,closureSnap,portfolio,installments,conferencia]=await Promise.all([
          overviewOnly&&!openBox(fresh)?[]:consultar('vendas','caixaId',id(fresh),text(fresh.equipeId)),
          overviewOnly&&!openBox(fresh)?[]:consultar('pagamentos','caixaId',id(fresh),text(fresh.equipeId)),
          overviewOnly&&!openBox(fresh)?[]:consultar('solicitacoes','caixaId',id(fresh),text(fresh.equipeId)),
          overviewOnly&&!openBox(fresh)?[]:consultar('historicoCobrancas','caixaId',id(fresh),text(fresh.equipeId)),
          openBox(fresh)?Promise.resolve({exists:false}):consultar('fechamentos_caixa','caixaId',id(fresh),text(fresh.equipeId)).then(list=>({exists:!!list.length,data:()=>list[0]})),
          openBox(fresh)?ownQuery('vendas'):[],
          openBox(fresh)?ownQuery('parcelas'):[],
          conferenciaSolicitada&&typeof global.IntegroCaixa?.prepararSnapshotFechamentoCaixa==="function"?global.IntegroCaixa.prepararSnapshotFechamentoCaixa({caixaId:id(fresh),clientePlataformaId:empresa})
            .catch(error=>{console.warn("Conferência de indicadores do caixa indisponível",error?.code||"indisponível");return null;}):null
        ]);
        return {sales,payments,moves,visits,closure:closureSnap.exists?closureSnap.data():null,portfolio,installments,conferencia,conferenciaSolicitada,portfolioReady:openBox(fresh),registrosCompletos:!overviewOnly||openBox(fresh)};
      };
      // Apenas caixas já confirmados no mesmo escopo podem antecipar as
      // consultas. A resposta ainda depende da conferência do documento.
      const conhecido=verifiedBoxes.get(id(box));
      const antecipar=!forcar&&vigente()&&conhecido&&tenantOf(conhecido)===empresa&&
        assinaturaCaixa(conhecido)===assinaturaCaixa(box);
      const boxRead=db.collection('caixas').doc(id(box)).get({source:'server'});
      const antecipada=antecipar?buscarDados(conhecido).then(data=>({data}),error=>({error})):null;
      const boxSnap=await boxRead;
      if(!vigente())throw Error('A sessão mudou durante a consulta.');
      if (!boxSnap.exists) throw new Error('Caixa não encontrado.');
      const confirmado={...boxSnap.data(),id:boxSnap.id};
      if(tenantOf(confirmado)!==empresa)throw new Error('Caixa fora da empresa atual.');
      if(box.equipeId&&text(confirmado.equipeId)!==text(box.equipeId))throw new Error('A equipe deste caixa mudou. Atualize a consulta.');
      const fresh=rememberServerBox(confirmado);
      let data;
      if(antecipada&&assinaturaCaixa(conhecido)===assinaturaCaixa(fresh)&&fresh===confirmado){
        const result=await antecipada;
        if(result.error)throw result.error;
        data=result.data;
      }else{
        // Caixa atualizado, fechado ou com vínculo alterado durante a
        // antecipação: descartar todas as leituras anteriores.
        pool.clear();
        data=await buscarDados(fresh);
      }
      if(!vigente())throw Error('A sessão mudou durante a consulta.');
      if(assinaturaCaixa(verifiedBoxes.get(id(fresh))||{})!==assinaturaCaixa(fresh))
        throw Error('O caixa mudou durante a consulta. Atualize para conferir os dados.');
      return {fresh,data};
    };
    const leitura=executar();
    if(!forcar)leiturasCaixaEmCurso.set(chave,leitura);
    try{return await leitura;}
    finally{if(leiturasCaixaEmCurso.get(chave)===leitura)leiturasCaixaEmCurso.delete(chave);}
  }
  async function loadOverview(box, detalhe=false) {
    const ctx=ui.context,key=id(box),fingerprint=assinaturaCaixa(box);
    const cache=overview.get(key);
    if(overviewLoads>=2||pending.has(key)||
      (cache?.fingerprint===fingerprint&&(!detalhe||cache.comRegistros||cache.error)))return;
    pending.add(key);overviewLoads++;
    try {
      const result=await fetchBox(box,!detalhe);
      if(ctx!==ui.context)return;
      const assinatura=assinaturaCaixa(result.fresh);
      const completo=detalhe||result.data.registrosCompletos===true||result.data.portfolioReady===true;
      const anterior=overview.get(key);
      if(completo||!anterior?.comRegistros||anterior.fingerprint!==assinatura)
        overview.set(key,{...result,fingerprint:assinatura,confirmadoEm:Date.now(),comRegistros:completo});
    }
    catch(error){
      if(ctx===ui.context) {
        if(/Caixa não encontrado\./i.test(text(error.message))) caixasInexistentesServidor.add(key);
        else caixasFalhaConferencia.add(key);
        overview.set(key,{fingerprint,error:error.message});
      }
    }
    finally {
      pending.delete(key);overviewLoads--;
      // Também atualizar a jornada da equipe: antes o detalhamento permanecia
      // em "Conferindo…" mesmo depois de concluir a leitura do Firestore.
      if(ctx===ui.context && (!ui.detail || (!ui.box && !ui.loading))){
        if(!ui.detail||ui.history.some(b=>id(b)===key&&boxDay(b)===ui.teamDay))render();
        else ui.history.filter(b=>boxDay(b)===ui.teamDay).forEach(b=>void loadOverview(b,true));
      }
    }
  }
  async function selectBox(boxId, strict = false) {
    const box=ui.history.find(b=>id(b)===text(boxId));
    if(!box){if(strict)throw Error('Caixa não encontrado para atualização.');return null;}
    if(ui.box!==id(box)){ui.records='todos';ui.recordsSearch='';}
    const revision=++ui.revision,ctx=ui.context,escopo=contextoCaixas();
    const cache=overview.get(id(box));
    const previa=!strict&&verifiedBoxes.has(id(box))&&cache?.comRegistros&&cache?.data&&!cache.error&&
      cache.fingerprint===assinaturaCaixa(box)&&Date.now()-cache.confirmadoEm<30000?cache:null;
    ui.box=id(box);ui.data=previa?.data||null;ui.loading=true;ui.error='';render();
    try {
      const {fresh,data}=await fetchBox(box,false,strict);
      if(revision!==ui.revision||ctx!==ui.context||escopo!==contextoCaixas()||!allowed())return;
      if(text(fresh.equipeId)&&text(fresh.equipeId)!==ui.detail)throw new Error('Caixa fora da equipe selecionada.');
      ui.history=ui.history.map(b=>id(b)===id(fresh)?fresh:b);ui.data=data;
      overview.set(id(fresh),{fresh,data,fingerprint:assinaturaCaixa(fresh),confirmadoEm:Date.now(),comRegistros:true});
      global.IntegroAberturaCaixa?.incorporar({caixaId:id(fresh),caixa:fresh});
      ui.loading=false;render();
      return fresh;
    }catch(error){
      if(revision===ui.revision&&ctx===ui.context&&escopo===contextoCaixas()){ui.data=null;ui.loading=false;ui.error=error.message||'Não foi possível consultar o caixa.';render();}
      if(strict) throw error;
      return null;
    }
  }
  const metric = (label,value) => `<div class="cx-metric"><span>${label}</span><strong>${value==null?'Não registrado':value}</strong></div>`;
  function tipoLancamentoCaixa(v) {
    const tipo=upper(v.tipoSolicitacao||v.tipo||v.tipoMovimentacao||v.natureza||v.operacao);
    if(['GASTO','DESPESA'].includes(tipo))return 'Gastos';
    if(['INGRESSO','ENTRADA','DEPOSITO'].includes(tipo))return 'Entradas';
    if(['RETIRADA','RETIRO','RECOLHIMENTO','RECOLHIDO','SAIDA'].includes(tipo))return 'Saídas';
    if(tipo==='AJUSTE')return 'Ajustes';
    return 'Movimentações';
  }
  const clienteRefs = v => [v?.clienteOperacionalId,v?.clienteId,v?.clienteLegadoId].map(text).filter(Boolean);
  const vendaRef = v => text(v?.vendaId || v?.idVenda);
  const vendaData = v => v.dataVenda || v.criadoEmTexto || v.criadoEm;
  const vendaOrdem = v => stampMillis(v.criadoEmMs || v.dataCriacaoMs || v.criadoEm || v.criadoEmTexto || v.dataVenda);
  const campoDocumento = () => global.firebase.firestore.FieldPath.documentId();
  const naoPagamento = v => v.semBaixaGerencial===true || [v.tipo,v.tipoHistorico,v.acao,v.status,v.resultado]
    .some(valor=>['NAO_PAGAMENTO','NAO_PAGO'].includes(upper(valor)));

  const diaSaoPaulo = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
  const horaSaoPaulo = new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const incluirParcelaJornada = p => {
    const status=upper(p.statusParcela||p.status);
    return p.ativo!==false&&!['CANCELADO','CANCELADA','ESTORNADO','ESTORNADA'].includes(status)&&
      effective({...p,status:status==='PENDENTE'?'':status,statusSync:p.statusSync||p.syncStatus});
  };
  function diaDoContrato(valor){
    const br=text(valor).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:$|[ T])/);
    const data=br?`${br[3]}-${br[2]}-${br[1]}`:valor;
    if(typeof data==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(data)){
      const ms=Date.parse(data);
      return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===data?data:'';
    }
    const ms=valor instanceof Date?valor.getTime():stampMillis(data);
    return ms&&Number.isFinite(ms)?diaSaoPaulo.format(ms):'';
  }
  const diferencaDias = (inicio,fim) => Math.round((Date.parse(fim)-Date.parse(inicio))/86400000);
  const vencimentoParcela = p => p.vencimento||p.dataVencimento||p.dataPrevista||p.dataCobranca;
  function parcelaQuitadaNoScore(p){
    const pago=amount(p,['valorPago'],null),valor=amount(p,['valorParcela','valor','valorPrevisto'],null);
    if(pago!=null&&valor!=null&&valor>0)return pago>=valor;
    return ['PAGA','PAGO','QUITADA','QUITADO'].includes(upper(p.statusParcela||p.status));
  }

  function prazoDoEmprestimo(venda,parcelas,hoje){
    const inicio=diaDoContrato(vendaData(venda)||venda.dataOperacional||venda.data);
    const vencimentos=parcelas.map(p=>diaDoContrato(vencimentoParcela(p)));
    const quantidade=Number(venda.quantidadeParcelas||venda.numeroParcelas||parcelas[0]?.totalParcelas);
    const cronogramaCompleto=quantidade>0&&quantidade===vencimentos.length&&vencimentos.every(d=>d&&d>=inicio);
    const vencimento=cronogramaCompleto?vencimentos.slice().sort().at(-1):'';
    const previsto=inicio&&vencimento?diferencaDias(inicio,vencimento):null;
    const saldo=amount(venda,['saldoDevedor','saldoAtual','valorAberto'],null);
    const status=upper(venda.statusVenda||venda.status);
    if(!inicio||inicio>hoje)return {previsto:null,real:null,decorridos:null,atraso:null,pontos:null};

    let quitacao='';
    const quitado=saldo===0||(saldo==null&&['QUITADO','QUITADA'].includes(status));
    if(quitado){
      quitacao=diaDoContrato(venda.quitadoEm||venda.dataQuitacao||venda.ultimaDataPagamento);
      if(!quitacao&&cronogramaCompleto&&parcelas.every(parcelaQuitadaNoScore)){
        const baixas=parcelas.map(p=>diaDoContrato(p.dataPagamento||p.pagoEm));
        if(baixas.every(d=>d&&d>=inicio&&d<=hoje))quitacao=baixas.sort().at(-1);
      }
      if(quitacao<inicio||quitacao>hoje)quitacao='';
    }
    const real=quitacao?diferencaDias(inicio,quitacao):null;
    const emAberto=saldo>0&&!['QUITADO','QUITADA','FINALIZADO','FINALIZADA','ENCERRADO','ENCERRADA','RENEGOCIADO','RENEGOCIADA'].includes(status);
    const decorridos=emAberto?diferencaDias(inicio,hoje):null;
    const atraso=previsto==null?null:real!=null?Math.max(0,real-previsto):emAberto?
      parcelas.reduce((maior,p,i)=>!parcelaQuitadaNoScore(p)&&vencimentos[i]<hoje?
        Math.max(maior,diferencaDias(vencimentos[i],hoje)):maior,Math.max(0,decorridos-previsto)):null;
    const pontos=atraso==null||(real==null&&atraso===0)?null:
      Math.round(100*Math.max(0,1-atraso/Math.max(previsto,1)));
    return {previsto,real,decorridos,atraso,pontos};
  }

  function scoreClienteJornada(historico,parcelasPorVenda,hoje,historicoDaEquipe){
    const prazos=new Map(historico.map(v=>[id(v),prazoDoEmprestimo(v,parcelasPorVenda.get(id(v))||[],hoje)]));
    const pontuados=[...prazos.values()].filter(p=>p.pontos!=null);
    const nota=pontuados.length?Math.round(pontuados.reduce((soma,p)=>soma+p.pontos,0)/pontuados.length):null;
    return {nota,prazos,avaliados:pontuados.length,hoje,historicoDaEquipe};
  }

  async function buscarRegistrosJornada(colecao, campos, valores, equipeId) {
    const chaves=[...new Set(valores.filter(Boolean))];
    if(!chaves.length)return [];
    const db=global.db && typeof global.db!=='function'?global.db:global.firebase.firestore();
    const empresa=tenant();
    let base=db.collection(colecao).where('clientePlataformaId','==',empresa);
    if(access().perfil==='supervisor')base=base.where('equipeId','==',equipeId);
    const registros=[];
    for(let inicio=0;inicio<chaves.length;inicio+=30){
      const lote=chaves.slice(inicio,inicio+30);
      const snapshots=await Promise.all(campos.map(campo=>base.where(campo,'in',lote).limit(5000).get({source:'server'})));
      for(const snap of snapshots){
        if(snap.docs.length>=5000)throw Error('A consulta atingiu o limite de registros.');
        registros.push(...snap.docs.map(doc=>({...doc.data(),id:doc.id})));
      }
    }
    const aceitar=colecao==='parcelas'?incluirParcelaJornada:effective;
    return unique(registros).filter(v=>tenantOf(v)===empresa&&aceitar(v));
  }

  function listaFechamento(fechamento,chave){
    return [fechamento?.[chave],fechamento?.snapshotAuditoria?.[chave]].find(Array.isArray);
  }

  function registrosDeClientes(items) {
    return items.flatMap(({m})=>{
      const pendencias=listaFechamento(m.fechamento,'pendenciasCobrancas')||[];
      const idsPendentes=listaFechamento(m.fechamento,'pendenciasVendasIds')||[];
      return [
        ...m.payments.filter(v=>amount(v,['valorRecebido','valorPago','valor'])>0).map(v=>({v,status:'recebidos'})),
        ...m.visits.filter(naoPagamento).map(v=>({v,status:'nao-pagos'})),
        ...[...pendencias,...idsPendentes.map(vendaId=>({vendaId}))].map(v=>({v,status:'pendentes'}))
      ];
    });
  }

  function montarClientesJornada({items,registros,clientes,vendas,parcelas,data,hoje,historicoCompleto}) {
    const porVenda=new Map(vendas.map(v=>[id(v),v]));
    const aliases=new Map();
    for(const v of vendas){
      const chaves=clienteRefs(v);
      if(chaves.length>1)for(const chave of chaves)aliases.set(chave,chaves[0]);
    }
    for(const c of clientes)for(const chave of [id(c),...clienteRefs(c)]) aliases.set(chave,id(c));
    const chaveCliente=v=>{
      const [ref]=clienteRefs(v);
      return aliases.get(ref)||ref;
    };
    const chaveDoRegistro=v=>chaveCliente(porVenda.get(vendaRef(v)))||chaveCliente(v)||vendaRef(v);
    const porCliente=new Map();
    for(const v of vendas){
      const chave=chaveCliente(v);
      if(!chave)continue;
      const lista=porCliente.get(chave)||[];
      lista.push(v);
      porCliente.set(chave,lista);
    }
    const compararVendas=(a,b)=>vendaOrdem(a)-vendaOrdem(b)||id(a).localeCompare(id(b));
    for(const lista of porCliente.values())lista.sort(compararVendas);
    const parcelasVenda=new Map();
    for(const p of parcelas){
      const chave=vendaRef(p),lista=parcelasVenda.get(chave)||[];
      lista.push(p);
      parcelasVenda.set(chave,lista);
    }
    const clientesPorId=new Map(clientes.map(c=>[id(c),c]));
    const porSituacao=new Map(), ordem={pendentes:0,'nao-pagos':1,recebidos:2};
    function incluir(v,status){
      const venda=porVenda.get(vendaRef(v));
      const chave=chaveDoRegistro(v);
      if(!chave)return;
      const resumo=porSituacao.get(chave)||{chave,nome:'',venda:null,status:'pendentes',pagoDia:0,motivo:''};
      resumo.nome=clientesPorId.get(chave)?.nome||clientesPorId.get(chave)?.nomeCompleto||venda?.clienteNome||venda?.nomeCliente||v.clienteNome||v.nomeCliente||resumo.nome;
      if(!resumo.venda||(venda&&compararVendas(resumo.venda,venda)<0))resumo.venda=venda||null;
      if(ordem[status]>=ordem[resumo.status]){
        if(status==='nao-pagos')resumo.motivo=v.motivo||v.observacao||(v.semBaixaGerencial?'Sem baixa gerencial':'');
        resumo.status=status;
      }
      if(status==='recebidos')resumo.pagoDia+=amount(v,['valorRecebido','valorPago','valor']);
      porSituacao.set(chave,resumo);
    }
    for(const {v,status} of registros)incluir(v,status);

    const rotas=new Map(),carteira=new Map();
    const vendasCanonicas=vendas.filter(v=>!day(vendaData(v))||day(vendaData(v))<=data)
      .map(v=>({...v,clienteId:chaveCliente(v)}));
    // A rota atual serve apenas aos caixas abertos. Jornadas encerradas usam os registros do próprio caixa.
    for(const {box,m} of items.filter(({box})=>openBox(box))){
      const seller={id:box.vendedorId,authUid:box.vendedorAuthUid||box.vendedorUid,clientePlataformaId:tenantOf(box)};
      const rota=global.IntegroVendedorOperacao?.montarCarteira?.({clientes,vendas:vendasCanonicas,parcelas,
        pagamentosHoje:m.payments,historico:m.visits,usuario:seller,caixaId:id(box),hoje:data});
      if(!rota)continue;
      const previstas=new Map(rota.filter(v=>v.comCobrancaHoje||v.pagoHoje||v.naoPagoHoje)
        .map(r=>[chaveDoRegistro(r),Math.round(num(r.valorParcela)*100)]));
      const tratadas=new Set();
      for(const {v,status} of registrosDeClientes([{m}])){
        const chave=chaveDoRegistro(v);
        if(!chave)continue;
        if(!previstas.has(chave))previstas.set(chave,amount(porVenda.get(vendaRef(v)),['valorParcela','parcelaValor']));
        if(status==='recebidos'||(status==='nao-pagos'&&!v.semBaixaGerencial&&v.visitaRealizada!==false))tratadas.add(chave);
      }
      rotas.set(id(box),{clients:previstas.size,visited:tratadas.size,
        expected:[...previstas.values()].reduce((total,valor)=>total+valor,0)});
      for(const r of rota){
        if(r.vendaId&&r.saldoDevedor>0)carteira.set(r.vendaId,{nome:r.clienteNome,saldo:Math.round(r.saldoDevedor*100)});
      }
      for(const r of rota.filter(v=>v.pendenteHoje&&v.vendaId))incluir({vendaId:r.vendaId,clienteId:r.clienteId,clienteNome:r.clienteNome},'pendentes');
    }

    const resumos=[...porSituacao.values()].map(resumo=>{
      const v=resumo.venda;
      const historico=porCliente.get(resumo.chave)|| (v?[v]:[]);
      const ordemConfirmada=historicoCompleto&&porCliente.has(resumo.chave)&&(historico.length===1||historico.every(vendaOrdem));
      const numero=v&&ordemConfirmada?historico.findIndex(s=>id(s)===id(v))+1:0;
      const saldo=amount(v,['saldoDevedor','saldoAtual','valorAberto'],null);
      const partes=v?parcelasVenda.get(id(v))||[]:[];
      const dias=partes.reduce((max,p)=>{
        const vencimento=day(vencimentoParcela(p));
        const restante=amount(p,['valorParcela','valor','valorPrevisto'],null);
        if(!vencimento||vencimento>=hoje||restante==null||['PAGA','PAGO','QUITADA','QUITADO'].includes(upper(p.statusParcela||p.status))||
          restante<=amount(p,['valorPago']))return max;
        return Math.max(max,Math.round((Date.parse(hoje)-Date.parse(vencimento))/86400000));
      },0);
      const informado=v?.diasAtrasoAtual??v?.diasAtraso;
      const atraso=saldo===0?0:partes.length?dias:informado!=null?Math.max(0,num(informado)):null;
      return {...resumo,numero,historico,historicoCompleto:ordemConfirmada,atraso,saldo,
        principal:amount(v,['valorEmprestado','valorLiberado','valorPrincipal','valorVenda','valor'],null),
        contratado:amount(v,['valorTotalVenda','valorTotal','valorContrato'],null),
        pagoContrato:amount(v,['totalPago','valorPago'],null)};
    }).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')||a.chave.localeCompare(b.chave));
    return {clientes:resumos,rotas,carteira:[...carteira.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'))};
  }

  async function consultarClientesJornada(items,equipeId,data,hoje){
    const registros=registrosDeClientes(items);
    const abertos=items.filter(({box})=>openBox(box));
    const vendedores=[...new Set(abertos.map(({box})=>text(box.vendedorId)).filter(Boolean))];
    const poolCarteira=new Map();
    const carteiraEmCurso=abertos.length?Promise.all([query('clientes_operacionais','equipeId',equipeId,equipeId,poolCarteira),
      ...vendedores.map(vendedor=>query('clientes_operacionais','vendedorId',vendedor,equipeId,poolCarteira))]):Promise.resolve([]);
    const eventos=registros.map(({v})=>v);
    const conhecidas=unique(items.flatMap(({m})=>m.sales));
    const refs=new Set(conhecidas.map(id));
    const idsContrato=[...new Set(eventos.map(vendaRef).filter(v=>v&&!v.includes('/')&&!refs.has(v)))];
    const [carteiraListas,vinculadas]=await Promise.all([carteiraEmCurso,
      idsContrato.length?buscarRegistrosJornada('vendas',[campoDocumento()],idsContrato,equipeId):[]]);
    const carteiraEquipe=unique(carteiraListas.flat())
      .filter(v=>tenantOf(v)===tenant()&&v.excluido!==true&&(!v.equipeId||text(v.equipeId)===equipeId));
    const chaves=[...eventos.flatMap(clienteRefs),...conhecidas.flatMap(clienteRefs),...vinculadas.flatMap(clienteRefs)];
    const clientesDaCarteira=new Set(carteiraEquipe.flatMap(c=>[id(c),...clienteRefs(c)]));
    const outrosIds=chaves.filter(chave=>!chave.includes('/')&&!clientesDaCarteira.has(chave));
    const outrosClientes=outrosIds.length?await buscarRegistrosJornada('clientes_operacionais',[campoDocumento()],outrosIds,equipeId):[];
    const clientes=unique([...carteiraEquipe,...outrosClientes]);
    chaves.push(...clientes.flatMap(c=>[id(c),...clienteRefs(c)]));
    const historico=await buscarRegistrosJornada('vendas',['clienteId','clienteOperacionalId'],chaves,equipeId);
    const vendas=unique([...conhecidas,...vinculadas,...historico]);
    const idsHistorico=new Set(eventos.map(vendaRef));
    const idsParcelas=vendas.filter(v=>idsHistorico.has(id(v))||
      (abertos.length&&amount(v,['saldoDevedor','saldoAtual','valorAberto'])>0)).map(id);
    const parcelas=await buscarRegistrosJornada('parcelas',['vendaId'],idsParcelas,equipeId);
    const historicoDaEquipe=access().perfil==='supervisor';
    const resultado=montarClientesJornada({items,registros,clientes,vendas,parcelas,data,hoje,historicoCompleto:!historicoDaEquipe});
    const consultados=new Set(idsParcelas);
    const contratosAnteriores=resultado.clientes.flatMap(c=>c.historico.map(id)).filter(chave=>!consultados.has(chave));
    try{
      const anteriores=await buscarRegistrosJornada('parcelas',['vendaId'],contratosAnteriores,equipeId);
      const porVenda=new Map();
      for(const p of [...parcelas,...anteriores]){
        const chave=vendaRef(p),lista=porVenda.get(chave)||[];
        lista.push(p);
        porVenda.set(chave,lista);
      }
      for(const c of resultado.clientes)c.score=scoreClienteJornada(c.historico,porVenda,hoje,historicoDaEquipe);
    }catch{
      for(const c of resultado.clientes)c.score={indisponivel:true};
    }
    return resultado;
  }

  function agendarViradaDoScore(host){
    if(!global.setTimeout||viradaScoreJornada?.host===host)return;
    if(viradaScoreJornada)global.clearTimeout(viradaScoreJornada.timer);
    const [hora,minuto,segundo]=horaSaoPaulo.format(new Date()).split(':').map(Number);
    const espera=(86400-hora*3600-minuto*60-segundo)*1000+100;
    const timer=global.setTimeout(()=>{
      viradaScoreJornada=null;
      if(host.isConnected&&host.closest('#caixas.active')&&ui.detail&&!ui.box&&host.querySelector('.cx-team-detail')){
        const dialog=host.querySelector('[data-cx-journey-dialog][open]');
        if(dialog)dialog.addEventListener('close',render,{once:true});
        else render();
      }
    },espera);
    viradaScoreJornada={host,timer};
  }

  async function consultarRecuperacaoJornada(equipeId,data){
    if(access().perfil!=='master_local')return {disponivel:false};
    try{
      const result=(await global.firebase.app().functions("southamerica-east1")
        .httpsCallable("transferirResponsabilidadeV27")({__integroRota:"RECUPERACAO_CREDITO_V27",
          acao:"JORNADA_EQUIPE",equipeId,dia:data})).data;
      if(!Array.isArray(result?.itens)||result.itens.some(v=>!Number.isSafeInteger(v.valorEncaminhadoCentavos)||v.valorEncaminhadoCentavos<0))
        throw Error('Dados não confirmados');
      return {disponivel:true,itens:unique(result.itens)};
    }catch{return {disponivel:true,erro:true};}
  }

  function painelRecuperacaoJornada(recuperacao){
    if(access().perfil!=='master_local')return '';
    if(!recuperacao)return '<p class="cx-loading" role="status">Consultando encaminhamentos…</p>';
    if(recuperacao.erro)return '<p class="cx-team-empty">Encaminhamentos não confirmados. Atualize a jornada para tentar novamente.</p>';
    const itens=recuperacao.itens||[];
    const total=itens.reduce((sum,v)=>sum+v.valorEncaminhadoCentavos,0);
    return `<div class="cx-journey-recovery-total"><span>Clientes encaminhados <strong>${itens.length}</strong></span>
      <span>Valor encaminhado <strong>${cash(total)}</strong></span></div>
      ${itens.length?`<div class="cx-journey-recovery-list">${itens.map(v=>`<article><div><strong>${esc(v.clienteNome||'Cliente')}</strong>
        <small>${esc(v.vendedorNome||'Vendedor de origem')}</small></div><div><strong>${cash(v.valorEncaminhadoCentavos)}</strong>
        <small>Saldo atual: ${cash(v.saldoAtualCentavos)}</small></div></article>`).join('')}</div>`:
        '<p class="cx-team-empty">Nenhum encaminhamento confirmado nesta equipe e data.</p>'}
      <small class="cx-journey-recovery-note">Data do encaminhamento · não constitui recebimento no caixa.</small>`;
  }

  function estadoClientesJornada(items,data,hoje,host){
    if(items.length)agendarViradaDoScore(host);
    const chave=JSON.stringify([ui.context,ui.detail,ui.revision,data,hoje,items.map(({box})=>[id(box),box.atualizadoEm,box.status])]);
    if(clientesJornada?.chave===chave)return clientesJornada;
    const equipe=ui.detail;
    const contexto=ui.context;
    const estado={chave,loading:items.length>0,erro:false,clientes:[],rotas:new Map(),carteira:[]};
    clientesJornada=estado;
    if(!items.length){estado.recuperacao={disponivel:true,itens:[]};return estado;}
    const atualizar=()=>{
      if(clientesJornada!==estado||ui.context!==contexto||ui.detail!==equipe||ui.teamDay!==data||ui.box)return;
      const dialog=card()?.querySelector('[data-cx-journey-dialog][open]');
      const renderSeAtual=()=>{if(clientesJornada===estado&&ui.context===contexto&&ui.detail===equipe&&ui.teamDay===data&&!ui.box)render();};
      if(dialog)dialog.addEventListener('close',renderSeAtual,{once:true});
      else renderSeAtual();
    };
    void consultarClientesJornada(items,equipe,data,hoje)
      .then(result=>Object.assign(estado,result)).catch(()=>{estado.erro=true;})
      .finally(()=>{estado.loading=false;atualizar();});
    void consultarRecuperacaoJornada(equipe,data)
      .then(result=>{estado.recuperacao=result;}).catch(()=>{estado.recuperacao={disponivel:true,erro:true};})
      .finally(atualizar);
    return estado;
  }

  const dadosJornada = pares => `<dl class="cx-journey-data">${pares.map(([rotulo,valor])=>
    `<div><dt>${rotulo}</dt><dd>${esc(valor)}</dd></div>`).join('')}</dl>`;
  const diasTexto = dias => dias==null?'Não registrado':`${dias} ${dias===1?'dia':'dias'}`;
  const resumoScore = score => score?.nota!=null?`${score.nota}/100`:score?.indisponivel?'Indisponível':'Sem base de cálculo';
  const linkIndicadorJornada = (destino,label) => `<button type="button" class="cx-journey-indicator-link" data-cx-indicator="${destino}"
    aria-label="${label}"><span class="material-symbols-rounded" aria-hidden="true">chevron_right</span></button>`;

  function painelClientesJornada(estado,semPendenciasHistoricas){
    if(!estado||estado.loading)return '<p class="cx-loading" role="status">Consultando os clientes da jornada…</p>';
    if(estado.erro)return `<p class="cx-team-alert cx-team-sync-error" role="alert">Não foi possível consultar os clientes e empréstimos desta jornada.</p>
      <button type="button" class="ghost-btn" data-cx-clients-retry>Tentar novamente</button>`;
    const grupos=filtrosClientesJornada.map(([key,label,cor])=>({key,label,cor,lista:estado.clientes.filter(c=>c.status===key)}));
    const ativo=grupos.find(g=>g.key===ui.teamClientFilter)||grupos.find(g=>g.lista.length)||grupos[0];
    return `<div class="cx-journey-client-tabs" role="group" aria-label="Situação dos clientes">
      ${grupos.map(({key,label,cor,lista})=>`<button type="button" data-cx-client-filter="${key}" data-cx-tone="${cor}"
        aria-pressed="${key===ativo.key}">${label}<span>${lista.length}</span></button>`).join('')}</div>
      ${ativo.key==='pendentes'&&semPendenciasHistoricas?'<p class="cx-team-empty">Há caixas encerrados sem lista de pendências registrada.</p>':''}
      ${ativo.lista.length?`<div class="cx-journey-client-grid">${ativo.lista.map(c=>`<article class="cx-journey-client" data-cx-tone="${ativo.cor}">
        <header><div><h4>${esc(c.nome||'Cliente')}</h4><small>${c.numero?`${c.numero}º empréstimo`:'Ordem do empréstimo indisponível'}</small></div>
          <div class="cx-journey-score"><span>Score atual</span><strong>${resumoScore(c.score)}</strong></div>
          <button type="button" class="cx-journey-indicator-link" data-cx-client="${esc(c.chave)}"
            aria-label="Histórico de vendas de ${esc(c.nome||'Cliente')}"><span class="material-symbols-rounded" aria-hidden="true">chevron_right</span></button></header>
        ${dadosJornada([['Valor da venda',cash(c.principal)],['Venda com juros',cash(c.contratado)],['Pago na jornada',cash(c.pagoDia)],
          ['Pago no contrato',cash(c.pagoContrato)],['Saldo devedor atual',cash(c.saldo)],['Atraso atual',diasTexto(c.atraso)]])}
        ${c.status==='nao-pagos'&&c.motivo?`<p class="cx-journey-client-note">${esc(c.motivo)}</p>`:''}
      </article>`).join('')}</div>`:'<p class="cx-team-empty">Nenhum cliente nesta situação para a data selecionada.</p>'}`;
  }

  function abrirDialogoJornada(host,titulo,subtitulo,markup){
    const dialog=host.querySelector('[data-cx-journey-dialog]');
    if(!dialog||dialog.open)return null;
    dialog.innerHTML=`<div class="cx-journey-dialog-head"><div><h3 id="cx-journey-dialog-title">${esc(titulo)}</h3>
      <p>${esc(subtitulo)}</p></div><form method="dialog"><button type="submit" class="ghost-btn" aria-label="Fechar detalhes" autofocus>
      <span class="material-symbols-rounded" aria-hidden="true">close</span></button></form></div>
      <div class="cx-journey-dialog-content">${markup}</div>`;
    dialog.showModal();
    return dialog;
  }

  function historicoClienteJornada(cliente){
    if(!cliente.historico.length)return '<p class="cx-team-empty">Nenhuma venda vinculada ao cliente foi localizada.</p>';
    const score=cliente.score;
    const resumo=score?`<section class="cx-journey-score-detail" aria-label="Cálculo do score"><div class="cx-journey-score">
      <span>Score atual</span><strong>${resumoScore(score)}</strong></div>
      ${score.indisponivel?'<p>Não foi possível consultar as parcelas do histórico. Use Atualizar na jornada para tentar novamente.</p>':
        `<p><strong>${score.avaliados} de ${cliente.historico.length} contratos avaliados</strong> · ${dateBR(score.hoje)}${score.historicoDaEquipe?' · Histórico da equipe':''}</p>
        <p>Quitações até o prazo valem 100. O atraso reduz a nota proporcionalmente ao prazo do contrato. A média inclui quitações e contratos em aberto com parcelas vencidas.</p>`}</section>`:'';
    return `${resumo}<ol class="cx-journey-history">${cliente.historico.slice().reverse().map((v,indice)=>{
      const numero=cliente.historico.length-indice;
      const status=upper(v.statusVenda||v.statusFinanceiro||v.status);
      const prazo=score?.prazos?.get(id(v));
      return `<li><div><strong>${cliente.historicoCompleto?`${numero}º empréstimo`:'Empréstimo'}${id(v)===id(cliente.venda)?' · Jornada selecionada':''}</strong>
        <small>${dateBR(vendaData(v))}${status?` · ${esc(status)}`:''}</small></div>
        ${dadosJornada([['Valor da venda',cash(amount(v,['valorEmprestado','valorLiberado','valorPrincipal','valorVenda','valor'],null))],
          ['Venda com juros',cash(amount(v,['valorTotalVenda','valorTotal','valorContrato'],null))],
          ['Valor pago atual',cash(amount(v,['totalPago','valorPago'],null))],['Saldo devedor atual',cash(amount(v,['saldoDevedor','saldoAtual','valorAberto'],null))],
          ['Prazo previsto',diasTexto(prazo?.previsto)],
          prazo?.decorridos!=null?['Dias em aberto',diasTexto(prazo.decorridos)]:['Quitado em',diasTexto(prazo?.real)],
          ['Atraso no score',diasTexto(prazo?.atraso)],['Nota do contrato',prazo?.pontos!=null?`${prazo.pontos}/100`:'Sem base de cálculo']])}</li>`;
    }).join('')}</ol>`;
  }
  function renderTeamDay(host) {
    const row=rows(true).find(item=>text(item.id)===ui.detail);
    if(!row){ui.detail='';ui.box='';render();return;}
    // Relê a fotografia autenticada mais recente sem trocar de empresa/equipe.
    // Isso atualiza o status depois de abertura/fechamento mesmo com o detalhe aberto.
    ui.history=teamBoxes(row,ui.loading?[]:ui.history);
    const dates=[...new Set(ui.history.map(boxDay).filter(Boolean))].sort().reverse();
    const selectedDay=dates.includes(ui.teamDay)?ui.teamDay:dates[0]||'';
    ui.teamDay=selectedDay;
    const boxes=ui.history.filter(box=>boxDay(box)===selectedDay);
    const items=boxes.map(box=>{
      const fingerprint=assinaturaCaixa(box);
      const cache=overview.get(id(box));
      const verified=verifiedBoxes.has(id(box))&&cache?.data&&!cache.error&&cache.fingerprint===fingerprint&&
        (!ui.loading||Date.now()-cache.confirmadoEm<30000);
      const m=model(box,verified?cache.data:cachedData());
      return {box,m,verified,comRegistros:verified&&cache.comRegistros};
    });
    const falhasConferencia=items.filter(item=>!!overview.get(id(item.box))?.error);
    const confirmado=estrutura.caixasChecked&&items.every(item=>item.verified);
    const registrosConferidos=confirmado&&items.every(item=>item.comRegistros)&&(!ui.loading||items.length>0);
    const soma=key=>{
      if(ui.loading&&!registrosConferidos)return 'Conferindo…';
      const itens=key==='current'&&boxes.some(openBox)?items.filter(item=>openBox(item.box)):items;
      return !itens.length?'—':falhasConferencia.length||estrutura.caixasError?'Não confirmado':
        !registrosConferidos?'Conferindo…':
        itens.some(item=>item.m[key]==null)?'Não registrado':
        cash(itens.reduce((sum,item)=>sum+num(item.m[key]),0));
    };
    const aberto=boxes.some(openBox);
    const diaAtual=diaSaoPaulo.format(new Date());
    const estado=registrosConferidos&&!ui.loading?estadoClientesJornada(items,selectedDay,diaAtual,host):null;
    const podeAbrir=!ui.loading&&row.ativa&&podeGerir('abrir');
    const elegibilidade=elegibilidadeAberturaEquipe(row,ui.history,diaAtual);
    const podeReabrir=!ui.loading&&row.ativa&&podeGerir('reabrir');
    const podeFechar=!ui.loading&&aberto&&podeGerir('fechar');
    const situacaoJornada=estrutura.caixasChecked&&boxes.every(b=>verifiedBoxes.has(id(b)))?estadoCaixasDoDia(boxes):'';
    const emRevisao=boxes.some(b=>b.revisaoAtiva===true);
    const rotuloSituacao=emRevisao?'Em revisão':rotulosSituacaoCaixa[situacaoJornada];
    const corSituacao=emRevisao?'is-warning':situacaoJornada==='ABERTO'?'is-open':['CONFERENCIA','PARCIAL'].includes(situacaoJornada)?'is-warning':'is-closed';
    const encerrada=situacaoJornada==='FECHADO';
    const desempenho=items.map(({box,m})=>openBox(box)?estado?.rotas.get(id(box))||{}:m);
    const resumoCobrancas=registrosConferidos&&desempenho.length>0&&desempenho.every(m=>
      Number.isInteger(m.clients)&&Number.isInteger(m.visited)&&m.visited>=0&&m.visited<=m.clients);
    const totalCobrancas=resumoCobrancas?desempenho.reduce((total,m)=>total+m.clients,0):0;
    const tratadas=resumoCobrancas?desempenho.reduce((total,m)=>total+m.visited,0):0;
    const progresso=totalCobrancas?Math.round(100*tratadas/totalCobrancas):null;
    const acompanhamento=ui.loading?'Conferindo cobranças…':progresso!==null?`${tratadas} de ${totalCobrancas} tratadas`:
      resumoCobrancas?'Sem cobranças previstas nesta jornada':estado?.loading?'Consultando cobranças…':
      items.length?'Progresso não confirmado':'Sem caixas nesta data';
    const previsto=ui.loading||estado?.loading&&aberto?'Conferindo…':registrosConferidos&&desempenho.length&&desempenho.every(m=>m.expected!=null)?
      cash(desempenho.reduce((total,m)=>total+num(m.expected),0)):'Não registrado';
    const categorias=[
      ['vendas','Vendas','amber'],['pagamentos','Recolhido','green'],
      ['nao-pagamentos','Não pagamentos','rose'],['entradas','Ingressos','teal'],
      ['gastos','Gastos','rose'],['retiradas','Retiros','rose'],['recolhimentos','Recolhimentos do caixa','rose'],['ajustes','Ajustes','blue'],
      ['outros','Outros lançamentos','blue']
    ];
    const historico=registrosConferidos?items.flatMap(({m,box})=>{
      const documentos=[
        ...(m.sales||[]).map(v=>({v,categoria:'vendas',tipo:v.renovacao||v.renovada||upper(v.tipoVenda||v.tipo).includes('RENOV')?'Renovação':'Venda nova',valor:amount(v,['valorEmprestado','valorLiberado','valorPrincipal','valor'],null)})),
        ...pagamentosExibicaoCaixa(m.payments).map(({v,valor})=>({v,categoria:'pagamentos',tipo:'Recolhido',valor})),
        ...(m.moves||[]).map(v=>{
          const tipo=tipoLancamentoCaixa(v);
          const recolhimento=['RECOLHIMENTO','RECOLHIDO'].includes(upper(v.tipoSolicitacao||v.tipo||v.tipoMovimentacao||v.natureza||v.operacao));
          const categoria=recolhimento?'recolhimentos':({Entradas:'entradas',Gastos:'gastos',Saídas:'retiradas',Ajustes:'ajustes'}[tipo]||'outros');
          return {v,categoria,tipo:recolhimento?'Recolhimento do caixa':tipo==='Saídas'?'Retirada':tipo,valor:amount(v,['valor','valorTotal','valorPago'],null)};
        }),
        ...(m.visits||[]).map(v=>{
          const naoPago=naoPagamento(v);
          return {v,categoria:naoPago?'nao-pagamentos':'outros',
            tipo:v.semBaixaGerencial===true?'Sem baixa gerencial':naoPago?'Não pagamento':'Visita',valor:null};
        })
      ];
      return documentos.map(entry=>({...entry,...dataRegistroJornada(entry.v,box)}));
    }).sort((a,b)=>stampMillis(b.data)-stampMillis(a.data)):[];
    const filtro=categorias.some(([key])=>key===ui.teamRecords)?ui.teamRecords:'';
    const chavesFinanceiras={vendas:'loans',pagamentos:'received',entradas:'income',gastos:'expenses',retiradas:'withdrawals',recolhimentos:'collected',ajustes:'adjustments'};
    const iconesDetalhes={vendas:'trending_up',pagamentos:'payments','nao-pagamentos':'event_busy',entradas:'add_card',gastos:'receipt_long',retiradas:'outbox',recolhimentos:'savings',ajustes:'tune',outros:'list_alt'};
    const agrupados=new Map(categorias.map(([key])=>[key,[]]));
    historico.forEach(item=>agrupados.get(item.categoria)?.push(item));
    // Demonstrativo apenas de leitura: mesma fotografia confirmada usada nos
    // indicadores. Não comparar o saldo de caixas abertos com fluxos de todos.
    const totalJornada=key=>registrosConferidos&&items.length&&items.every(({m})=>Number.isSafeInteger(m[key]))
      ?items.reduce((total,{m})=>total+m[key],0):null;
    const totalNovas=totalJornada('newSales'),totalRenovadas=totalJornada('renewedSales'),totalVendas=totalJornada('loans');
    const vendasSeparadas=totalNovas!==null&&totalRenovadas!==null&&totalVendas!==null&&totalNovas+totalRenovadas===totalVendas;
    const linhasCaixa=[['','Caixa inicial','initial'],['+','Ingressos','income'],['+','Recolhido','received'],
      ...(vendasSeparadas?[['−','Vendas novas','newSales'],['−','Renovações','renewedSales']]:[['−','Vendas','loans']]),
      ['−','Gastos','expenses'],['−','Retiros','withdrawals'],
      ...(totalJornada('collected')!==0?[['−','Recolhimentos do caixa','collected']]:[]),
      ...(totalJornada('adjustments')!==0?[['±','Ajustes','adjustments']]:[])];
    const saldoReal=totalJornada(encerrada?'final':'current'),saldoCalculado=totalJornada('calculated');
    const saldoDemonstrativo=saldoReal===null?(registrosConferidos?'Não registrado':soma(encerrada?'final':'current')):cash(saldoReal);
    const diferenca=saldoReal!==null&&saldoCalculado!==null?saldoReal-saldoCalculado:null;
    const clientesPorChave=new Map((estado?.clientes||[]).map(c=>[c.chave,c]));
    const nomePorVenda=new Map((estado?.clientes||[]).flatMap(c=>c.historico.map(v=>[id(v),c.nome])));
    function detalharRegistrosJornada(key){
      if(falhasConferencia.length||estrutura.caixasError)return '<p class="cx-team-alert" role="alert">Não foi possível confirmar os lançamentos. Atualize a consulta.</p>';
      if(!registrosConferidos)return '<p class="cx-loading" role="status">Conferindo lançamentos no servidor…</p>';
      const lista=agrupados.get(key)||[];
      const totalOficial=chavesFinanceiras[key]?totalJornada(chavesFinanceiras[key]):null;
      if(!lista.length)return totalOficial!==null&&totalOficial!==0?
        `<p class="cx-team-alert" role="status">Total confirmado: ${cash(totalOficial)}. Os lançamentos detalhados não estão disponíveis.</p>`:
        '<p class="cx-team-empty">Nenhum registro confirmado neste item.</p>';
      const totalRegistros=lista.every(item=>Number.isSafeInteger(item.valor))?lista.reduce((s,item)=>s+item.valor,0):null;
      const nota=totalOficial!==null&&totalRegistros!==null&&totalOficial!==totalRegistros?
        `<p class="cx-team-alert" role="status">Total dos registros: ${cash(totalRegistros)}. Total confirmado: ${cash(totalOficial)}.</p>`:'';
      return nota+`<ul class="cx-record-compact-list">${lista.map(({v,categoria,tipo,valor,data,operacao,caixa,diaRegistro})=>`<li>
        <div class="cx-record-compact-top"><span class="cx-journey-record-type" data-cx-tone="${categorias.find(([id])=>id===categoria)[2]}">${esc(tipo)}</span>${valor==null?'':`<strong>${cash(valor)}</strong>`}</div>
        <b>${esc(v.clienteNome||v.nomeCliente||nomePorVenda.get(vendaRef(v))||v.descricao||v.categoriaNome||tipo)}</b>
        ${notaRecebimentoAgrupado(v)}${v.motivo?`<small>${esc(v.motivo)}</small>`:''}<small>${dataRegistroJornadaHtml({data,operacao,caixa,diaRegistro})}</small>
      </li>`).join('')}</ul>`;
    }
    function cardDetalheJornada([key,label,tone]){
      const registros=agrupados.get(key)||[];
      const total=chavesFinanceiras[key]?soma(chavesFinanceiras[key]):registrosConferidos?String(registros.length):'Conferindo…';
      return `<details class="cx-detail-accordion" data-cx-team-records="${key}" data-cx-tone="${tone}" ${filtro===key?'open':''}>
        <summary><span class="material-symbols-rounded" aria-hidden="true">${iconesDetalhes[key]}</span><span class="cx-detail-category-name">${label}${registrosConferidos?` <small>${registros.length} registros</small>`:''}</span><strong>${total}</strong><span class="material-symbols-rounded cx-accordion-chevron" aria-hidden="true">expand_more</span></summary>
        <div data-cx-accordion-content>${filtro===key?detalharRegistrosJornada(key):''}</div>
      </details>`;
    }
    const semPendenciasHistoricas=items.some(({box,m})=>!openBox(box)&&
      !listaFechamento(m.fechamento,'pendenciasCobrancas')&&!listaFechamento(m.fechamento,'pendenciasVendasIds'));
    const statusHistorico=caixas=>caixas.every(b=>verifiedBoxes.has(id(b)))
      ? caixas.some(b=>b.revisaoAtiva===true)?'Em revisão':rotulosSituacaoCaixa[estadoCaixasDoDia(caixas)]||'Sem situação'
      : 'A confirmar';
    const opcoesJornada=dates.map(date=>option(date,`${dateBR(date)} · ${statusHistorico(ui.history.filter(b=>boxDay(b)===date))}`,selectedDay)).join('');
    const opcoesIndividuais=ui.history.map(box=>`<option value="caixa:${esc(id(box))}" data-cx-journey-seller="${esc(id(box))}" ${verifiedBoxes.has(id(box))&&!ui.loading?'':'disabled'}>${esc(`${dateBR(boxDay(box))} · ${box.vendedorNome||box.vendedorId||'Vendedor'} · ${statusHistorico([box])}`)}</option>`).join('');
    const markup=`<div data-caixas-supervisao class="cx-team-detail" data-av-context-title="${esc(row.nome)}">
      <header class="cx-head cx-approved-head cx-journey-mobile-header"><div class="cx-head-brand"><h2>${esc(row.nome)}</h2></div></header>
      <header class="cx-head cx-detail-header"><div>
        <button type="button" class="cx-detail-back ghost-btn" data-cx-back-all>
          <span class="material-symbols-rounded" aria-hidden="true">arrow_back</span> Voltar às equipes
        </button>
        <h2>${esc(row.nome)}</h2>
        <p>${row.ativa?'Equipe ativa':'Equipe inativa'}</p>
      </div><button type="button" class="ghost-btn cx-detail-refresh" data-cx-team-reload
        ${ui.loading?'disabled':''} aria-label="Atualizar jornada no servidor" title="Atualizar"><span class="material-symbols-rounded" aria-hidden="true">refresh</span></button></header>
      <div class="cx-team-toolbar cx-team-history-toolbar">
        <label>Caixas<select data-cx-team-day ${ui.loading?'disabled':''}>${opcoesJornada?`<optgroup label="Jornadas da equipe">${opcoesJornada}</optgroup>`+(opcoesIndividuais?`<optgroup label="Caixas individuais dos vendedores">${opcoesIndividuais}</optgroup>`:''):
          option('','Nenhum caixa registrado','')}</select></label>
        <details class="cx-team-action-menu"><summary aria-label="Ações do caixa"><span class="material-symbols-rounded" aria-hidden="true">more_vert</span> Ações</summary>
        <div class="cx-team-actions">
          ${podeAbrir?`<button type="button" class="success-btn" data-cx-team-calendar ${estrutura.caixasChecked&&!ui.actionBusy&&elegibilidade.nova?'':'disabled'}>
            <span class="material-symbols-rounded" aria-hidden="true">calendar_month</span> Abrir por data</button>`:''}
          ${podeReabrir?`<button type="button" class="ghost-btn" data-cx-team-reopen ${estrutura.caixasChecked&&!ui.actionBusy&&elegibilidade.reabriveis.length?'':'disabled'}><span class="material-symbols-rounded" aria-hidden="true">lock_reset</span> Reabrir último caixa fechado</button>`:''}
          ${podeReabrir&&podeGerir('revisar')?`<button type="button" class="ghost-btn" data-cx-team-revisao ${estrutura.caixasChecked&&!ui.actionBusy&&boxes.length?'':'disabled'}>
            <span class="material-symbols-rounded" aria-hidden="true">fact_check</span> Revisão</button>`:''}
          ${podeFechar?`<button type="button" class="danger-btn" data-cx-team-close ${ui.actionBusy?'disabled':''}>
            <span class="material-symbols-rounded" aria-hidden="true">lock</span> Conferir e fechar jornada</button>`:''}
          ${!podeAbrir&&!podeReabrir&&!podeFechar?'<small class="cx-team-no-actions">Nenhuma ação disponível.</small>':''}
        </div></details>
        ${ui.loading?'<small class="cx-team-status-note" role="status">Conferindo histórico no servidor…</small>':rotuloSituacao?`<span class="cx-team-day-status ${corSituacao}">${rotuloSituacao}</span>`:
          `<small class="cx-team-status-note">${!estrutura.caixasChecked||items.length?'Situação a confirmar':'Sem caixa nesta data'}</small>`}
      </div>
      <div class="cx-team-detail-metrics cx-team-primary-metrics">
        <article class="cx-journey-portfolio cx-journey-wallet-final">
          <h3><span class="material-symbols-rounded" aria-hidden="true">wallet</span> Carteira final</h3>
          ${linkIndicadorJornada('carteira','Ver detalhes da carteira')}
          <strong class="cx-wallet-main-value">${soma('wallet')}</strong>
          <div class="cx-wallet-context"><span>Carteira inicial</span><strong>${soma('walletInitial')}</strong></div>
        </article>
        <article class="cx-journey-balance cx-journey-statement">
          <h3><span class="material-symbols-rounded" aria-hidden="true">account_balance_wallet</span> Resumo do caixa</h3>
          ${linkIndicadorJornada('saldo','Ver composição do saldo do caixa')}
          <dl class="cx-statement-lines">
            ${linhasCaixa.map(([operador,label,key])=>`<div data-cx-statement-line="${key}"><dt><span class="cx-statement-operator">${operador}</span>${label}</dt><dd>${soma(key)}</dd></div>`).join('')}
          </dl>
          <div class="cx-statement-result"><span>= ${encerrada?'Caixa final':'Caixa atual'}</span><strong>${saldoDemonstrativo}</strong></div>
          ${diferenca!==null&&diferenca!==0?`<div class="cx-statement-discrepancy" role="status"><span>Saldo calculado <strong>${cash(saldoCalculado)}</strong></span><span>Diferença <strong>${cash(diferenca)}</strong></span></div>`:''}
        </article>
        <article class="cx-journey-performance">
          <h3><span class="material-symbols-rounded" aria-hidden="true">monitoring</span> Desempenho de cobranças</h3>
          ${linkIndicadorJornada('cobrancas','Ver clientes por situação de cobrança')}
          <div class="cx-journey-coverage">
            <span>${acompanhamento}</span>${progresso===null?'':`<strong>${progresso}%</strong>
              <progress max="100" value="${progresso}" aria-label="Cobranças tratadas"></progress>`}
          </div>
          <div class="cx-journey-figures">
            <div><small>Previsto</small><strong>${previsto}</strong></div>
            <div><small>Recolhido</small><strong>${soma('received')}</strong></div>
          </div>
        </article>
      </div>
      <section class="cx-journey-records cx-detail-accordions" data-cx-jornada-registros tabindex="-1">
        <h3>Detalhes da jornada</h3>
        ${categorias.map(cardDetalheJornada).join('')}
      </section>
      ${access().perfil==='master_local'?`<details class="cx-team-extra-metrics cx-journey-recovery" data-cx-recovery-expanded="${ui.recoveryMetricsExpanded===true}" ${ui.recoveryMetricsExpanded||global.matchMedia?.('(min-width: 851px)')?.matches?'open':''}>
        <summary><span class="material-symbols-rounded" aria-hidden="true">person_off</span> Encaminhados à recuperação
          ${Array.isArray(estado?.recuperacao?.itens)?`<span class="cx-journey-recovery-count">${estado.recuperacao.itens.length}</span>`:''}
          <span class="material-symbols-rounded cx-members-chevron" aria-hidden="true">expand_more</span></summary>
        ${ui.loading?'<p class="cx-loading" role="status">Conferindo histórico…</p>':!items.length?'<p class="cx-team-empty">Sem caixa na data selecionada.</p>':falhasConferencia.length||estrutura.caixasError?
          '<p class="cx-team-empty">Aguardando confirmação do caixa no servidor.</p>':painelRecuperacaoJornada(estado?.recuperacao)}</details>`:''}
      <div class="cx-journey-lower">
        <section class="cx-team-detail-section cx-journey-customers" data-cx-jornada-clientes tabindex="-1"><div class="cx-list-heading">
          <div><h3>Clientes da jornada</h3><p>Cobranças de ${dateBR(selectedDay)}</p></div>
        </div>${falhasConferencia.length||estrutura.caixasError?'<p class="cx-team-empty">Aguardando confirmação do caixa no servidor.</p>':
          painelClientesJornada(estado,semPendenciasHistoricas)}</section>

      </div>
      <dialog class="cx-journey-dialog" data-cx-journey-dialog aria-labelledby="cx-journey-dialog-title"></dialog>
      </div>`;
    // A mesma jornada permanece montada. Substituir apenas seções cujo
    // HTML gerado mudou; atualizações de clientes não recriam filtros ou cards.
    const scope=JSON.stringify([ui.context,ui.detail,selectedDay]);
    const atual=host.querySelector('.cx-team-detail');
    const anterior=host.__cxJornadaRender;
    if(global.document?.createElement&&atual===anterior?.root&&anterior.scope===scope){
      if(anterior.markup!==markup){
        const template=global.document.createElement('template');
        template.innerHTML=markup;
        const nova=template.content.firstElementChild;
        const chave=no=>no.tagName+'|'+no.className+'|'+(no.getAttribute('data-cx-team-records')||'');
        const antigos=new Map([...atual.children].filter(n=>!n.hasAttribute('data-cx-action-feedback')).map(n=>[chave(n),n]));
        const fontes=anterior.fontes;
        let pos=atual.firstElementChild;
        for(const fresco of [...nova.children]){
          const k=chave(fresco),existente=antigos.get(k);
          antigos.delete(k);
          const html=fresco.outerHTML;
          let manter=existente;
          if(!existente){
            manter=fresco;atual.insertBefore(fresco,pos);fontes.set(k,html);
          }else if(existente.outerHTML===html){
            fontes.set(k,html);
          }else if(fontes.get(k)!==html&&!existente.matches('[data-cx-journey-dialog]')){
            // Manter o estado aberto do menu mesmo se os indicadores mudarem.
            const menuAberto=existente.querySelector('.cx-team-action-menu[open]');
            if(menuAberto)fresco.querySelector('.cx-team-action-menu')?.setAttribute('open','');
            existente.replaceWith(fresco);manter=fresco;fontes.set(k,html);
          }
          // A inserção/remoção de uma nota não deve reordenar os demais nós.
          if(manter&&manter!==pos&&pos?.isConnected&&pos!==existente)atual.insertBefore(manter,pos);
          pos=manter?.nextElementSibling||null;
        }
        for(const [k,no] of antigos){no.remove();fontes.delete(k);}
        atual.dataset.avContextTitle=nova.dataset.avContextTitle;
        anterior.markup=markup;
      }
    }else{
      host.innerHTML=markup;
      const root=host.querySelector('.cx-team-detail');
      if(root?.children){
        const fontes=new Map([...root.children].map(no=>[no.tagName+'|'+no.className+'|'+(no.getAttribute('data-cx-team-records')||''),no.outerHTML]));
        host.__cxJornadaRender={scope,root,markup,fontes};
      }
    }
    // Eventos da seção preservada recebem sempre o snapshot mais recente,
    // sem acumular listeners após uma atualização.
    host.__cxJornadaListeners?.abort();
    const controle=typeof global.AbortController==='function'?new global.AbortController():null;
    host.__cxJornadaListeners=controle;
    const ouvir=(el,tipo,fn)=>el?.addEventListener(tipo,fn,controle?{signal:controle.signal}:undefined);
    if(ui.actionMessage)actionFeedback(ui.actionMessage,ui.actionError);
    host.querySelector('[data-cx-back-all]').onclick=()=>{
      clientesJornada=null;ui.revision++;ui.detail='';ui.box='';ui.teamDay='';ui.data=null;ui.loading=false;render();
    };
    host.querySelector('[data-cx-team-day]').onchange=event=>{
      const caixaId=event.target.selectedOptions[0]?.dataset.cxJourneySeller;
      if(caixaId&&ui.history.some(box=>id(box)===caixaId&&verifiedBoxes.has(caixaId))){void selectBox(caixaId);return;}
      if(!dates.includes(event.target.value))return;
      clientesJornada=null;ui.teamDay=event.target.value;ui.teamRecords='';ui.teamClientFilter='';render();
      host.querySelector('[data-cx-team-day]')?.focus?.();
    };
    host.querySelectorAll('[data-cx-team-records]').forEach(card=>ouvir(card,'toggle',()=>{
      if(!card.isConnected)return;
      const key=card.dataset.cxTeamRecords;
      const body=card.querySelector('[data-cx-accordion-content]');
      if(card.open){
        ui.teamRecords=key;
        host.querySelectorAll('[data-cx-team-records][open]').forEach(other=>{if(other!==card)other.open=false;});
        if(body&&!body.innerHTML)body.innerHTML=detalharRegistrosJornada(key);
      }else{
        if(ui.teamRecords===key)ui.teamRecords='';
        if(body)body.innerHTML='';
      }
    }));
    ouvir(host.querySelector('.cx-team-action-menu'),'click',event=>{
      if(event.target.closest('button:not([disabled])'))event.currentTarget.open=false;
    });
    ouvir(host.querySelector('.cx-journey-recovery'),'toggle',event=>{
      ui.recoveryMetricsExpanded=event.target.open;
    });
    const focarPainel=seletor=>{
      const painel=host.querySelector(seletor);
      painel?.focus?.({preventScroll:true});
      painel?.scrollIntoView?.({block:'start'});
    };
    host.querySelectorAll('.cx-team-primary-metrics>article,.cx-journey-kpi').forEach(art=>{
      art.onclick=event=>{if(!event.target.closest('button,a,input,select,textarea,summary'))art.querySelector('[data-cx-indicator]')?.click();};
    });
    host.querySelectorAll('[data-cx-indicator]').forEach(button=>button.onclick=()=>{
      if(ui.loading)return;
      const destino=button.dataset.cxIndicator;
      if(destino==='cobrancas')return focarPainel('[data-cx-jornada-clientes]');
      if(destino==='carteira'){
        const inicial=items.reduce((total,{m})=>total+num(m.walletInitial),0);
        const final=items.reduce((total,{m})=>total+num(m.wallet),0);
        const variacao=registrosConferidos&&items.length&&items.every(({m})=>m.walletInitial!=null&&m.wallet!=null)?cash(final-inicial):'Não registrada';
        const carteira=estado?.carteira||[];
        const composicao=carteira.length?`<h4>Contratos em aberto dos caixas ativos</h4><ul class="cx-journey-wallet-list">
          ${carteira.map(({nome,saldo})=>`<li><span>${esc(nome||'Cliente')}</span><strong>${cash(saldo)}</strong></li>`).join('')}</ul>`:
          encerrada?'<p class="cx-journey-client-note">O fechamento preserva os totais da carteira. As cobranças registradas estão nos clientes da jornada.</p>':'';
        const dialog=abrirDialogoJornada(host,'Carteira da equipe',dateBR(selectedDay),dadosJornada([
          ['Carteira inicial',soma('walletInitial')],['Carteira final',soma('wallet')],['Variação da carteira',variacao]
        ])+composicao+'<button type="button" class="ghost-btn" data-cx-wallet-clients>Ver clientes da jornada</button>');
        dialog?.querySelector('[data-cx-wallet-clients]')?.addEventListener('click',()=>{dialog.close();focarPainel('[data-cx-jornada-clientes]');});
        return;
      }
      if(destino==='saldo'){
        const dialog=abrirDialogoJornada(host,'Composição do caixa',dateBR(selectedDay),dadosJornada([
          ['Caixa inicial',soma('initial')],[encerrada?'Caixa final':'Caixa atual',soma(encerrada?'final':'current')],
          ['Saldo calculado',soma('calculated')],['Ajustes',soma('adjustments')]
        ])+items.map(({box,verified},i)=>verified?`<button type="button" class="ghost-btn" data-cx-team-box="${esc(id(box))}">
          ${items.length===1?'Abrir detalhamento do caixa':`Abrir caixa ${i+1} · ${esc(box.vendedorNome||rotulosSituacaoCaixa[estadoCaixasDoDia([box])])}`}</button>`:'').join(''));
        dialog?.querySelectorAll('[data-cx-team-box]').forEach(btn=>btn.onclick=()=>{dialog.close();selectBox(btn.dataset.cxTeamBox);});
        return;
      }
      ui.teamRecords=destino;render();focarPainel('[data-cx-jornada-registros]');
    });
    host.querySelectorAll('[data-cx-client-filter]').forEach(button=>button.onclick=()=>{
      ui.teamClientFilter=button.dataset.cxClientFilter;render();
      host.querySelector(`[data-cx-client-filter="${ui.teamClientFilter}"]`)?.focus?.();
    });
    host.querySelectorAll('[data-cx-client]').forEach(button=>button.onclick=()=>{
      const cliente=clientesPorChave.get(button.dataset.cxClient);
      if(cliente)abrirDialogoJornada(host,'Histórico de vendas',cliente.nome||'Cliente',historicoClienteJornada(cliente));
    });
    ouvir(host.querySelector('[data-cx-clients-retry]'),'click',()=>{clientesJornada=null;render();});
    ouvir(host.querySelector('[data-cx-team-revisao]'),'click',async event=>{
      if(event.currentTarget.disabled)return;
      try{await escolherCaixaRevisao(boxes);}catch(error){actionFeedback(error.message||'Não foi possível consultar revisão.',true);}
    });
    ouvir(host.querySelector('[data-cx-team-reopen]'),'click',async event=>{
      if(event.currentTarget.disabled||ui.actionBusy)return;
      try{await reabrirCaixasConfirmados(elegibilidade.reabriveis);}
      catch(error){actionFeedback(error.message||'Não foi possível reabrir o caixa.',true);}
    });
    ouvir(host.querySelector('[data-cx-team-calendar]'),'click',event=>{
      if(event.currentTarget.disabled||ui.actionBusy)return;
      if(typeof global.IntegroCaixaDatas?.abrir==='function')
        global.IntegroCaixaDatas.abrir({equipeId:ui.detail});
      else actionFeedback('Calendário de abertura indisponível.',true);
    });
    host.querySelector('[data-cx-team-reload]').onclick=async()=>{
      if(ui.actionBusy||ui.loading)return;
      ui.actionBusy=true;
      try {
        // Uma falha na consulta inicial requer nova conferência das equipes,
        // não apenas reabrir o detalhe usando o snapshot anterior.
        if(!estrutura.caixasChecked||estrutura.caixasError){
          await carregarCaixasServidor(true);
          if(estrutura.caixasError)throw Error(estrutura.caixasError);
        }
        // Consultas detalhadas com erro não devem reutilizar dados do cache.
        ui.history.forEach(box=>overview.delete(id(box)));
        await open(row.id,'',selectedDay);
      }catch(error){
        actionFeedback('Falha ao atualizar a jornada: '+text(error.message),true);
      }finally{ui.actionBusy=false;}
    };
    ouvir(host.querySelector('[data-cx-team-close]'),'click',async()=>{
      if(ui.actionBusy)return;
      // Fechar apenas os subcaixas abertos NA DATA exibida, nunca outras
      // jornadas da mesma equipe incluídas em consultas de histórico.
      const idsDoDia=boxes.filter(openBox).map(id).filter(Boolean);
      if(!idsDoDia.length){actionFeedback('Nenhum caixa aberto nesta jornada.',true);return;}
      ui.selected.clear();ui.selectedBoxes.clear();
      idsDoDia.forEach(boxId=>ui.selectedBoxes.add(boxId));
      ui.actionBusy=true;
      try {
        const result=await fecharSelecionados(new Set(idsDoDia));
        actionFeedback(result?.falhas?.length?
          'Fechamento com pendências: '+text(result.falhas[0]?.message):
          (result?.fechados||0)+' caixa(s) encerrado(s) no servidor.',
          !!result?.falhas?.length);
      }catch(error){
        actionFeedback(text(error.message||'Falha na conferência da equipe.'),true);
      }finally{ui.actionBusy=false;await open(row.id);}
    });
    if(estrutura.caixasChecked)boxes.forEach(box=>loadOverview(box,true));
  }

  function renderDetail(host) {
    const row=rows(true).find(r=>text(r.id)===ui.detail);if(!row){ui.detail='';render();return;}
    const box=ui.history.find(b=>id(b)===ui.box),m=box&&ui.data?model(box,ui.data):null;
    const canOpen=podeGerir('abrir')&&row.ativa;
    const elegibilidade=elegibilidadeAberturaEquipe(row,ui.history,diaSaoPaulo.format(new Date()));
    const canClose=podeGerir('fechar');
    const canReopen=podeGerir('reabrir');
    const vendedor=box?text(box.vendedorNome||row.vendedores?.find(v=>id(v)===text(box.vendedorId))?.nome||'Vendedor'):'';
    const estado=box?(box.revisaoAtiva===true?'REVISAO':estadoCaixasDoDia([box])):'';
    const acoesRevisao=box&&podeGerir('reabrir')&&podeGerir('revisar')&&estrutura.caixasChecked;
    const listaAcoes=`${canOpen?`<button class="success-btn" data-cx-open-date title="Abrir calendário para caixas elegíveis da equipe" ${estrutura.caixasChecked&&!ui.actionBusy&&elegibilidade.nova?'':'disabled'}>
        <span class="material-symbols-rounded" aria-hidden="true">calendar_month</span>Abrir por data</button>`:''}
      ${canClose&&box&&openBox(box)?`<button class="danger-btn" data-cx-close ${ui.actionBusy?'disabled':''}><span class="material-symbols-rounded" aria-hidden="true">lock</span>Conferir e fechar caixa</button>`:
        canReopen&&estrutura.caixasChecked&&box&&elegibilidade.reabriveis.some(c=>id(c)===id(box))?`<button class="ghost-btn" data-cx-reopen ${ui.actionBusy?'disabled':''}><span class="material-symbols-rounded" aria-hidden="true">lock_reset</span>Reabrir caixa</button>`:''}
      ${acoesRevisao?`<button class="ghost-btn" data-cx-revisao ${ui.actionBusy?'disabled':''}><span class="material-symbols-rounded" aria-hidden="true">fact_check</span>${box.revisaoAtiva===true?'Encerrar revisão':'Iniciar revisão'}</button>`:''}`;
    host.innerHTML=`<div data-caixas-supervisao class="cx-individual-detail" data-av-context-title="${esc(row.nome)}">
      <header class="cx-head cx-detail-header cx-individual-header">
        <div class="cx-individual-backrow">
          <button class="cx-detail-back ghost-btn" data-cx-back><span class="material-symbols-rounded" aria-hidden="true">arrow_back</span> Voltar à equipe</button>
          <button class="cx-detail-refresh ghost-btn" data-cx-refresh ${ui.loading?'disabled':''} title="Conferir novamente no servidor" aria-label="Atualizar dados"><span class="material-symbols-rounded" aria-hidden="true">refresh</span></button>
        </div>
        <div class="cx-individual-identity">
          <div><small>Detalhes do caixa · ${esc(row.nome)}</small><h2>${esc(vendedor||row.nome)}</h2></div>
          ${box?`<div class="cx-individual-status">${ui.loading||ui.error?`<small>${ui.loading?'Conferindo…':'Não confirmado'}</small>`:badge(estado)}<small>${dateBR(boxDay(box))}</small></div>`:''}
        </div>
      </header>
      <div class="cx-filters cx-detail-filters cx-individual-selector">
        <label>Equipe<select data-cx-team>${rows(true).map(r=>option(r.id,r.nome,ui.detail)).join('')}</select></label>
        <label>Caixa / jornada<select data-cx-box ${ui.loading?'disabled':''}>${ui.history.map(b=>option(id(b),`${dateBR(boxDay(b))} · ${rotulosSituacaoCaixa[b.revisaoAtiva===true?'REVISAO':estadoCaixasDoDia([b])]} · ${b.vendedorNome||b.vendedorId||'Vendedor'}`,ui.box)).join('')||option('','Nenhum caixa registrado','')}</select></label>
      </div>
      ${box?.revisaoAtiva===true?`<section class="cx-individual-review"><span class="material-symbols-rounded" aria-hidden="true">fact_check</span><div><strong>Caixa em revisão</strong><small>Vendedor com acesso somente para consulta.</small></div>
        ${acoesRevisao&&m&&!ui.loading?`<button class="primary-btn" data-cx-baixa-revisao ${ui.actionBusy?'disabled':''}>Registrar baixa</button>`:''}</section>`:''}
      ${m?`<footer class="cx-footer">
        <nav class="cx-tabs cx-individual-tabs" aria-label="Consulta do caixa">
          <button data-cx-tab="resumo" class="${ui.tab==='resumo'?'active':''}" aria-pressed="${ui.tab==='resumo'}">Resumo</button>
          <button data-cx-tab="detalhes" class="${ui.tab==='detalhes'?'active':''}" aria-pressed="${ui.tab==='detalhes'}">Movimentações</button>
        </nav>
        ${!ui.loading&&listaAcoes.trim()?`<details class="cx-individual-options"><summary><span class="material-symbols-rounded" aria-hidden="true">more_horiz</span>Opções do caixa</summary><div class="cx-individual-option-list">${listaAcoes}</div></details>`:''}
      </footer>`:''}
      ${ui.loading&&m?'<p class="cx-team-status-note" role="status">Última consulta confirmada · atualizando no servidor…</p>':''}
      ${ui.loading&&!m?'<p class="cx-loading" role="status">Consultando o caixa selecionado…</p>':ui.error?`<p class="cx-error" role="alert">${esc(ui.error)} <button class="ghost-btn" data-cx-retry>Tentar novamente</button></p>`:!box?`<section class="cx-empty-state"><span class="cx-empty-illustration" aria-hidden="true">▦</span><h3>Nenhum caixa registrado para esta equipe</h3><p>Confira os vendedores vinculados e inicie a abertura com a data validada pelo servidor.</p>${!row.vendedores.length?'<p class="cx-empty-warning">Esta equipe não possui vendedores elegíveis. Verifique os vínculos no cadastro de Equipes.</p>':''}${canOpen?`<button class="success-btn" data-cx-open-date title="Abrir calendário de caixas da equipe" ${estrutura.caixasChecked&&!ui.actionBusy&&elegibilidade.nova?'':'disabled'}>Abrir caixas por data</button>`:''}</section>`:m?`${ui.tab==='resumo'?summary(m,row):details(m)}`:''}
      </div>`;
    if (ui.actionMessage) actionFeedback(ui.actionMessage, ui.actionError);
    host.querySelector('[data-cx-back]').onclick=()=>{ui.revision++;ui.box='';ui.data=null;ui.loading=false;ui.error='';ui.tab='resumo';render();};host.querySelector('[data-cx-team]').onchange=e=>open(e.target.value);
    host.querySelector('[data-cx-box]').onchange=e=>selectBox(e.target.value);
    host.querySelector('[data-cx-refresh]').onclick=()=>ui.box?selectBox(ui.box):open(ui.detail);
    host.querySelector('[data-cx-retry]')?.addEventListener('click',()=>ui.box?selectBox(ui.box):open(ui.detail));
    host.querySelectorAll('[data-cx-tab]').forEach(b=>b.onclick=()=>{ui.tab=b.dataset.cxTab;render();});
    host.querySelector('[data-cx-records]')?.addEventListener('change',e=>{ui.records=e.target.value;render();});
    const buscaRegistros=host.querySelector('[data-cx-record-search]');
    if(buscaRegistros){
      const filtrar=()=>{
        ui.recordsSearch=buscaRegistros.value;
        const q=normalizarBuscaDetalhe(ui.recordsSearch);
        let exibidos=0;
        host.querySelectorAll('[data-cx-detail-record]').forEach(el=>{
          el.hidden=!!q&&!normalizarBuscaDetalhe(el.dataset.cxDetailRecord).includes(q);
          if(!el.hidden)exibidos++;
        });
        const count=host.querySelector('[data-cx-record-count]');if(count)count.textContent=exibidos+' registro(s) exibido(s)';
        const empty=host.querySelector('[data-cx-record-empty]');if(empty)empty.hidden=exibidos!==0;
      };
      buscaRegistros.addEventListener('input',filtrar);filtrar();
    }

    host.querySelector('[data-cx-open-date]')?.addEventListener('click',event=>{
      if(event.currentTarget.disabled||ui.actionBusy)return;
      if(typeof global.IntegroCaixaDatas?.abrir!=='function') {
        actionFeedback('Calendário de abertura indisponível. Atualize a página.',true);
        return;
      }
      global.IntegroCaixaDatas.abrir({equipeId:ui.detail});
    });
    host.querySelector('[data-cx-baixa-revisao]')?.addEventListener('click',async()=>{
      try{await abrirBaixaRevisao(box);}catch(e){actionFeedback(e.message||'Não foi possível consultar clientes da revisão.',true);}
    });
    host.querySelector('[data-cx-revisao]')?.addEventListener('click',async event=>{
      if(event.currentTarget.disabled)return;
      try{await alterarRevisaoCaixa(box);}catch(error){actionFeedback(error.message||'Não foi possível alterar a revisão.',true)}
    });
    host.querySelector('[data-cx-reopen]')?.addEventListener('click',async event=>{
      if(event.currentTarget.disabled||ui.actionBusy)return;
      try{await reabrirCaixasConfirmados([box]);}
      catch(error){actionFeedback(error.message||'Não foi possível reabrir este caixa.',true);}
    });
    host.querySelector('[data-cx-close]')?.addEventListener('click',async e=>{
      if (ui.actionBusy) return;
      const button=e.currentTarget;
      ui.actionBusy=true;button.disabled=true;
      actionFeedback('Conferindo movimentos e pendências do caixa...');
      try {
        if (!global.IntegroCaixa?.prepararSnapshotFechamentoCaixa || !global.IntegroCaixa?.registrarFechamentoCaixaTransacional)
          throw Error('Serviço de fechamento indisponível. Atualize a tela e tente novamente.');
        const snapshot=await global.IntegroCaixa.prepararSnapshotFechamentoCaixa({caixaId:id(box),clientePlataformaId:tenant()});
        if (!Number.isSafeInteger(snapshot?.caixaFinalEsperadoCentavos))
          throw Error('A conferência não retornou o valor esperado do caixa. Nenhum fechamento foi registrado.');
        actionFeedback('Conferência concluída. Informe o valor físico e confirme.');
        const confirmation=await confirmClosure(snapshot,box);
        if (!confirmation) {actionFeedback('Fechamento cancelado; o caixa permanece aberto.');return;}
        const {actual,reason,managerial}=confirmation;
        actionFeedback('Registrando fechamento no servidor...');
        const result=await global.IntegroCaixa.registrarFechamentoCaixaTransacional({caixaId:id(box),usuario:user(),clientePlataformaId:tenant(),vendedorId:box.vendedorId,vendedorAuthUid:box.vendedorAuthUid,valorInformadoCentavos:actual,justificativa:reason||'',encerramentoGerencial:managerial===true,snapshot});
        actionFeedback('Fechamento registrado. Verificando o novo status no servidor...');
        if (!["FECHADO","DIVERGENTE"].includes(upper(result?.statusFechamento))) throw Error('O backend não confirmou o fechamento.');
        const db=global.db && typeof global.db!=='function' ? global.db : global.firebase.firestore();
        const doc=await db.collection('caixas').doc(id(box)).get({source:'server'});
        if (!doc.exists) throw Error('O caixa não foi encontrado no servidor após a tentativa de fechamento.');
        const fresh={...doc.data(),id:doc.id};
        if (tenantOf(fresh)!==tenant() || openBox(fresh) || !["FECHADO","DIVERGENTE"].includes(upper(fresh.status)) || fresh.ativo===true)
          throw Error('Fechamento não confirmado: o caixa ainda está aberto ou inconsistente no servidor.');
        rememberServerBox(fresh);
        ui.history=ui.history.map(item=>id(item)===id(fresh)?fresh:item);
        overview.delete(id(fresh));
        global.IntegroAberturaCaixa?.incorporar?.({caixaId:id(fresh),caixa:fresh});
        // O status já foi verificado no documento; detalhes podem atualizar
        // em seguida sem transformar uma confirmação em erro visual.
        actionFeedback('Fechamento confirmado no servidor: '+text(fresh.status)+'.'+
          (result?.quantidadeBaixasGerenciais ? ' Cobranças sem baixa classificadas como não pagas: '+result.quantidadeBaixasGerenciais+'.' : ''));
        try { await selectBox(id(box),true); }
        catch (erroAtualizacao) { console.warn('Caixa fechado, mas falha ao consultar detalhes:',erroAtualizacao); }
      }catch(error){
        console.error('Falha ao fechar caixa pelo supervisor:',error);
        actionFeedback(error?.message || 'Não foi possível fechar o caixa.',true);
        global.notificarIntegro?.(error?.message || 'Não foi possível fechar o caixa.');
      }finally{ui.actionBusy=false;if(button.isConnected)button.disabled=false;render();}
    });
  }
  function confirmClosure(snapshot, box) {
    if(global.document.getElementById('cxCloseDialog'))return Promise.resolve(null);
    return new Promise(resolve=>{
      const dialog=global.document.createElement('dialog');dialog.id='cxCloseDialog';dialog.className='cx-close-dialog';
      const pending=Math.max(0,Number(snapshot.pendenciasCobranca)||0);
      const managerOption=pending
        ? `<label style="display:flex;gap:10px;align-items:flex-start;margin:14px 0"><input type="checkbox" name="managerial" style="width:20px;flex-shrink:0"><span><strong>Encerrar ${pending} cobrança(s) sem baixa</strong><small style="display:block">Registrar automaticamente como NÃO PAGAS por decisão gerencial, sem presumir visita, sem gerar recebimento e mantendo o débito dos clientes.</small></span></label>`
        : '';
      dialog.innerHTML=`<form><h2>Fechamento de caixa</h2><p>${esc(box.vendedorNome||'Vendedor')} · ${dateBR(boxDay(box))}</p><div class="cx-close-values">${metric('Caixa calculado',cash(snapshot.caixaFinalEsperadoCentavos))}${metric('Recolhido',cash(snapshot.totalPagamentosCentavos))}${metric('Vendas / empréstimos',cash(snapshot.totalVendasCentavos))}</div>${managerOption}<label>Valor físico / real<input name="actual" type="number" step="0.01" inputmode="decimal" required placeholder="Digite o valor contado"></label><label>Observação<textarea name="reason" rows="3" placeholder="Obrigatória em fechamento gerencial ou com divergência"></textarea></label><p role="alert" data-cx-close-error></p><div class="cx-close-actions"><button type="button" class="ghost-btn" data-cx-cancel>Cancelar</button><button type="submit" class="primary-btn">Confirmar fechamento</button></div></form>`;
      const finish=value=>{dialog.close();dialog.remove();resolve(value);};
      dialog.querySelector('[data-cx-cancel]').onclick=()=>finish(null);dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
      dialog.querySelector('form').onsubmit=event=>{
        event.preventDefault();
        const value=Number(dialog.querySelector('[name="actual"]').value),actual=Math.round(value*100);
        const reason=dialog.querySelector('[name="reason"]').value.trim();
        const managerial=dialog.querySelector('[name="managerial"]')?.checked===true;
        if(!Number.isFinite(value)||!Number.isSafeInteger(actual))return;
        const error=dialog.querySelector('[data-cx-close-error]');
        if(pending && !managerial) {error.textContent='Existem '+pending+' cobranças sem baixa. Confirme o encerramento gerencial para prosseguir.';return;}
        if(managerial&&!reason) {error.textContent='Informe uma justificativa obrigatória para as baixas gerenciais.';return;}
        if(actual!==snapshot.caixaFinalEsperadoCentavos&&!reason) {error.textContent='Informe a observação para justificar a divergência.';return;}
        finish({actual,reason,managerial});
      };
      global.document.body.appendChild(dialog);dialog.showModal();
    });
  }
  function summary(m,row) {
    const b=m.box,ratio=m.expected?Math.round(m.received/m.expected*100):null;
    const variacao=m.wallet==null||!m.walletInitial?'—':((m.wallet-m.walletInitial)/m.walletInitial*100).toFixed(2).replace('.',',')+'%';
    const desktop=global.matchMedia?.('(min-width: 851px)')?.matches===true;
    const kpi=(tone,icon,label,value,small='')=>`<article class="cx-individual-kpi is-${tone}">
      <span class="cx-individual-kpi-icon material-symbols-rounded" aria-hidden="true">${icon}</span>
      <div><small>${label}</small><strong>${value}</strong>${small?`<span>${small}</span>`:''}</div>
    </article>`;
    const secao=(icon,label,content,open=false)=>`<details class="cx-individual-section" ${open?'open':''}>
      <summary><span class="material-symbols-rounded" aria-hidden="true">${icon}</span><span>${label}</span><span class="material-symbols-rounded cx-individual-chevron" aria-hidden="true">expand_more</span></summary>
      <div class="cx-individual-section-body">${content}</div>
    </details>`;
    return `<section class="cx-individual-overview" aria-label="Resumo financeiro do caixa">
      <div class="cx-individual-kpis">
        ${kpi('cash','account_balance_wallet',openBox(b)?'Caixa atual':'Caixa final',cash(m.current),'Inicial: '+cash(m.initial))}
        ${kpi('wallet','wallet','Carteira final',cash(m.wallet),'Inicial: '+cash(m.walletInitial))}
        ${kpi('received','payments','Recolhido',cash(m.received),m.expected==null?'Previsto não registrado':'Previsto: '+cash(m.expected))}
        ${kpi('sales','trending_up','Vendas',cash(m.loans),m.salesCount==null?'Quantidade não registrada':m.salesCount+' venda(s)')}
      </div>
      <article class="cx-individual-coverage">
        <div class="cx-individual-coverage-head"><div><small>Desempenho das cobranças</small><strong>${m.progress==null?'Não registrado':m.progress+'%'}</strong></div>
          <span>${m.visited==null||m.clients==null?'Visitas não registradas':m.visited+' de '+m.clients+' tratadas'}</span></div>
        ${m.progress==null?'':`<progress max="100" value="${Math.min(100,Math.max(0,m.progress))}" aria-label="Progresso de cobranças"></progress>`}
        <div class="cx-individual-counts">${metric('Pagos',m.paid)}${metric('Não pagos',m.unpaid)}${metric('Sem baixa gerencial',m.semBaixaGerencial)}</div>
      </article>
      <div class="cx-individual-sections">
        ${secao('swap_vert','Composição do caixa',
          metric('Caixa inicial',cash(m.initial))+metric('Vendas novas',cash(m.newSales))+metric('Vendas renovadas',cash(m.renewedSales))+metric('Total de vendas / empréstimos',cash(m.loans))+metric('Recolhido',cash(m.received))+metric('Ingressos',cash(m.income))+metric('Despesas',cash(m.expenses))+metric('Retiradas',cash(m.withdrawals))+metric('Recolhimentos do caixa',cash(m.collected))+metric('Ajustes',cash(m.adjustments))+(!openBox(b)?metric('Valor calculado',cash(m.calculated)):''),desktop)}
        ${secao('monitoring','Carteira e desempenho',
          metric('Carteira inicial',cash(m.walletInitial))+metric('Carteira final',cash(m.wallet))+metric('Variação da carteira',variacao)+metric('Previsto no caixa',cash(m.expected))+metric('Recolhido',cash(m.received))+metric('% recolhido',ratio==null?'—':ratio+'%')+
          metric('Clientes / cobranças previstos',m.clients)+metric('Visitados / baixas registradas',m.visited)+metric('Pagos',m.paid)+metric('Não pagamentos',m.unpaid)+metric('Sem baixa gerencial, sem visita confirmada',m.semBaixaGerencial)+
          `<p class="cx-note">${!openBox(b)?'Indicadores preservados no fechamento. Dados não registrados aparecem identificados.':'Cobranças vinculadas à data operacional deste caixa.'}</p>`,desktop)}
        ${secao('info','Identificação e auditoria',
          metric('Equipe',esc(row.nome))+metric('Vendedor',esc(b.vendedorNome||'Vendedor'))+metric('Estado',badge(b.revisaoAtiva===true?'REVISAO':estadoCaixasDoDia([b])))+metric('Data operacional',dateBR(boxDay(b)))+metric('Abertura',dateTime(b.abertoEm||b.criadoEm))+metric('Fechamento',dateTime(b.fechadoEm))+metric('Última atualização',dateTime(b.atualizadoEm||b.abertoEm))+metric('Aberto por',esc(b.abertoPorNome||'—'))+metric('Fechado por',esc(b.fechadoPorNome||'—'))+metric('Vendas registradas',m.salesCount)+
          (b.observacaoFechamento||b.motivoReabertura||b.motivoRetroativo?`<p class="cx-note">${esc(b.observacaoFechamento||b.motivoReabertura||b.motivoRetroativo)}</p>`:'')+
          `<details class="cx-identifiers"><summary>Identificação do caixa</summary><p>${esc(id(b))}</p></details>`)}
      </div>
    </section>`;
  }
  const normalizarBuscaDetalhe=v=>text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  function registrosDetalheCaixa(m){
    return [...m.sales.map(v=>({v,type:'Vendas',value:amount(v,['valorEmprestado','valorLiberado','valor'])})),
      ...pagamentosExibicaoCaixa(m.payments).map(({v,valor})=>({v,type:'Recolhido',value:valor})),
      ...m.moves.map(v=>({v,type:['RECOLHIMENTO','RECOLHIDO'].includes(upper(v.tipoSolicitacao||v.tipo||v.tipoMovimentacao||v.natureza||v.operacao))?'Recolhimentos do caixa':tipoLancamentoCaixa(v),value:amount(v,['valor','valorTotal'])})),
      ...m.visits.map(v=>({v,type:v.semBaixaGerencial===true?'Sem baixa gerencial':naoPagamento(v)?'Não pagamentos':'Visitas',value:null}))]
      .map(r=>({...r,...dataRegistroJornada(r.v,m.box),descricao:text(r.v.clienteNome||r.v.nomeCliente||r.v.descricao||r.v.vendedorNome||r.v.clienteId||id(r.v)),
        estado:text(r.v.semBaixaGerencial===true?'NÃO PAGO — SEM BAIXA GERENCIAL':r.v.statusVenda||r.v.status||r.v.tipo||'Confirmado')}))
      .sort((a,b)=>stampMillis(b.data)-stampMillis(a.data));
  }
  function details(m) {
    const todos=registrosDetalheCaixa(m);
    const filtros=['todos','Vendas','Recolhido','Entradas','Saídas','Gastos','Ajustes','Recolhimentos do caixa','Movimentações','Visitas','Não pagamentos','Sem baixa gerencial'];
    const tipo=filtros.includes(ui.records)?ui.records:'todos';
    const records=todos.filter(r=>tipo==='todos'||r.type===tipo);
    const count=x=>x==='todos'?todos.length:todos.filter(r=>r.type===x).length;
    const tons={'Vendas':'sales','Recolhido':'received','Entradas':'income','Saídas':'expense','Gastos':'expense','Recolhimentos do caixa':'expense','Não pagamentos':'expense','Sem baixa gerencial':'expense'};
    return `<section class="cx-details cx-individual-records" aria-label="Movimentações do caixa">
      <div class="cx-individual-record-header"><h3>Movimentações</h3><small data-cx-record-count role="status">${records.length} registro(s) exibido(s)</small></div>
      <div class="cx-individual-record-tools"><label>Pesquisar<input type="search" data-cx-record-search placeholder="Cliente ou descrição" value="${esc(ui.recordsSearch||'')}"></label>
      <label>Tipo<select data-cx-records>${filtros.map(v=>option(v,(v==='todos'?'Todos os registros':v)+' ('+count(v)+')',tipo)).join('')}</select></label></div>
      <div class="cx-table-scroll"><table><thead><tr><th>Tipo</th><th>Cliente / descrição</th><th>Valor</th><th>Estado</th><th>Jornada e registro</th></tr></thead>
      <tbody>${records.map(({v,type,value,descricao,estado,data,operacao,caixa,diaRegistro})=>`<tr data-cx-detail-record="${esc([descricao,type,estado,v.motivo||''].join(' '))}">
        <td><span class="cx-individual-record-type is-${tons[type]||'neutral'}">${esc(type)}</span></td>
        <td><strong>${esc(descricao)}</strong>${notaRecebimentoAgrupado(v)}${v.motivo?`<small>${esc(v.motivo)}</small>`:''}</td>
        <td><strong>${value==null?'—':cash(value)}</strong></td><td><span class="cx-individual-record-state">${esc(estado)}</span></td>
        <td>${dataRegistroJornadaHtml({data,operacao,caixa,diaRegistro})}</td></tr>`).join('')}</tbody></table></div>
      <p class="cx-team-empty" data-cx-record-empty ${records.length?'hidden':''}>Nenhum registro confirmado neste filtro.</p>
    </section>`;
  }
  let entradaCaixas=null;
  global.document?.addEventListener?.('integro-tela-alterada',evento=>{
    if(evento.detail?.tela!=='caixas'){
      entradaCaixas=null;
      pararObservacaoCaixas();
      return;
    }
    if(!allowed()||!telaCaixasAtiva())return;
    syncContext();
    if(entradaCaixas===estrutura)return;
    entradaCaixas=estrutura;
    // Equipes e vínculos podem ter mudado enquanto outra tela estava aberta.
    // Mantém a lista anterior visível e confere os caixas após a nova consulta.
    if(!estrutura.loading)void carregarEstrutura(true,true);
  });
  global.document?.addEventListener?.('visibilitychange',()=>{
    if(!global.document.hidden&&(!estrutura.caixasSincronizadosEm||Date.now()-estrutura.caixasSincronizadosEm>=3000||estrutura.caixasError))revalidarCaixasVisiveis();
  });
  global.IntegroCaixasSupervisao = {render,open,selectBox,model,teamBoxes,rows,carregarEstrutura,explicarBloqueioAbertura,revalidarCaixasVisiveis,get state(){return ui;}};
})(window);
