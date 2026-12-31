(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.IntegroMasterLocalMetrics = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  const texto = v => String(v ?? "").trim();
  const status = v => texto(v).toUpperCase();
  const hojeSP = (agora = new Date()) => {
    const data = agora instanceof Date ? agora : new Date(agora);
    if (!Number.isFinite(data.getTime())) return "";
    const partes = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(data);
    const mapa = Object.fromEntries(partes.filter(p => p.type !== "literal").map(p => [p.type, p.value]));
    return mapa.year + "-" + mapa.month + "-" + mapa.day;
  };
  const diaSP = valor => {
    if (!valor) return "";
    if (valor && typeof valor.toDate === "function") return hojeSP(valor.toDate());
    if (valor && Number.isFinite(Number(valor.seconds))) return hojeSP(Number(valor.seconds) * 1000);
    if (valor instanceof Date) return hojeSP(valor);
    const s = texto(valor);
    const iso = s.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/);
    if (iso) return iso[1];
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:$|\s)/);
    if (br) return br[3] + "-" + br[2] + "-" + br[1];
    const numero = Number(s);
    return Number.isFinite(numero) && numero > 1e9 ? hojeSP(numero < 1e12 ? numero * 1000 : numero) : "";
  };
  const reais = value => {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const s = texto(value).replace(/R\$\s?/g, "").replace(/\s/g, "");
    if (!s) return 0;
    const normal = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
    const n = Number(normal);
    return Number.isFinite(n) ? n : 0;
  };
  const centavos = (row = {}, camposCentavos = [], camposReais = []) => {
    for (const chave of camposCentavos) {
      if (row[chave] === undefined || row[chave] === null || row[chave] === "") continue;
      const n = Number(row[chave]);
      if (Number.isSafeInteger(n)) return n;
    }
    for (const chave of camposReais) {
      if (row[chave] === undefined || row[chave] === null || row[chave] === "") continue;
      const n = Math.round(reais(row[chave]) * 100);
      if (Number.isSafeInteger(n)) return n;
    }
    return 0;
  };
  const saldoVenda = v => centavos(v, ["saldoDevedorCentavos","saldoAtualCentavos"], ["saldoDevedor","saldoAtual"]);
  const saldoCliente = c => centavos(c, ["saldoDevedorCentavos","saldoAtualCentavos"], ["saldoDevedor","saldoAtual","saldo"]);
  const valorVenda = v => centavos(v, ["valorTotalVendaCentavos","valorEmprestadoCentavos","valorCentavos"], ["valorTotalVenda","valorTotal","valorVenda","valorEmprestado","valorPrincipal","valor","total","amount"]);
  const valorPagamento = p => centavos(p, ["valorCentavos","valorRecebidoCentavos","valorPagoCentavos"], ["valorRecebido","valorPago","valor"]);
  const cancelada = v => v?.excluido === true || v?.cancelado === true || v?.estornado === true ||
    v?.ativo === false || ["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA","EXCLUIDO","EXCLUIDA"].includes(status(v?.statusVenda || v?.status));
  const quitada = v => ["QUITADO","QUITADA"].includes(status(v?.statusVenda || v?.status));
  const pagamentoConfirmado = p => p?.excluido !== true && p?.cancelado !== true && p?.estornado !== true &&
    (p?.statusPagamento || p?.status
      ? ["CONFIRMADO","CONFIRMADA","PAGO","PAGA","RECEBIDO","RECEBIDA"].includes(status(p.statusPagamento || p.status))
      : true);
  const apenasTenant = (items, tenant) => (Array.isArray(items) ? items : [])
    .filter(i => texto(tenant) && texto(i?.clientePlataformaId || i?.tenantId || i?.empresaId) === texto(tenant) && i?.excluido !== true);
  const diaPagamento = p => diaSP(p.dataOperacional || p.data || p.dataPagamento || p.registradoEm || p.criadoEm);
  const diaVenda = v => diaSP(v.dataOperacional || v.dataVenda || v.data || v.criadoEm || v.criadoEmTexto);
  const diaCaixa = c => diaSP(c?.dataOperacional || c?.dataCaixa || c?.dataAbertura || c?.abertoEm || c?.data || c?.criadoEm);
  function caixaAbertoOperacional(c) {
    if(!c || c.excluido===true || c.cancelado===true || c.estornado===true || c.ativo===false)return false;
    const s=status(c.status || c.statusCaixa || c.situacao || c.estado);
    // REABERTO pode conservar fechadoEm do fechamento anterior.
    // O status operacional atual tem precedência sobre data antiga.
    if(["ABERTO","ABERTA","REABERTO","REABERTA"].includes(s))return true;
    if(/FECH|ENCERR|CANCEL|ESTORN|EXCLUID|DIVERGENTE/.test(s))return false;
    return !s && c.aberto===true && c.fechado!==true;
  }
  function caixasAbertosAnteriores({tenantId,caixas=[],hoje=hojeSP()}={}) {
    const porId=new Map();
    for(const c of apenasTenant(caixas,tenantId)){
      const id=texto(c.id || c.caixaId || c.docId);
      if(id)porId.set(id,c);
    }
    return [...porId.values()].filter(c=>caixaAbertoOperacional(c)&&diaCaixa(c)&&diaCaixa(c)<hoje)
      .sort((a,b)=>diaCaixa(a).localeCompare(diaCaixa(b))||texto(a.vendedorNome).localeCompare(texto(b.vendedorNome),"pt-BR"));
  }
  function sessaoCaixaRegistrada(c) {
    if(!c||c.excluido===true||c.cancelado===true||c.estornado===true)return false;
    const s=status(c.status||c.statusCaixa||c.situacao||c.estado);
    return caixaAbertoOperacional(c)||["FECHADO","FECHADA","ENCERRADO","ENCERRADA","DIVERGENTE","CONFERENCIA","CONFERÊNCIA"].includes(s);
  }
  function caixaFechadoConfirmado(c) {
    const s=status(c?.status||c?.statusCaixa||c?.situacao||c?.estado);
    return ["FECHADO","FECHADA","ENCERRADO","ENCERRADA"].includes(s) ||
      (s==="DIVERGENTE"&&c.ativo===false&&c.fechado===true&&c.divergenciaAceita===true&&
       status(c.statusTratamentoDivergencia)==="ACEITA"&&!!c.tratamentoDivergenciaId);
  }
  function valorCentavosConfirmado(c, camposCentavos, camposReais) {
    for(const k of camposCentavos){
      if(c[k]===null||c[k]===undefined||c[k]==="")continue;
      const n=Number(c[k]);if(Number.isSafeInteger(n))return n;
      return null;
    }
    for(const k of camposReais){
      if(c[k]===null||c[k]===undefined||c[k]==="")continue;
      const str=String(c[k]).trim().replace(/^R\$\s*/,"").replace(/\s/g,"");
      if(!/^-?\d+(?:[.,]\d+)*(?:[.,]\d{1,2})?$/.test(str))return null;
      const n=Math.round(reais(c[k])*100);return Number.isSafeInteger(n)?n:null;
    }
    return null;
  }
  function saldoSessaoCaixaCentavos(c) {
    if(!sessaoCaixaRegistrada(c))return null;
    if(caixaFechadoConfirmado(c)){
      const final=valorCentavosConfirmado(c,["valorRealFechamentoCentavos","valorFisicoFechamentoCentavos","caixaFinalInformadoCentavos"],
        ["valorRealFechamento","valorFisicoFechamento","caixaFinalInformado"]);
      if(final!==null)return final;
      if(["valorRealFechamentoCentavos","valorFisicoFechamentoCentavos","caixaFinalInformadoCentavos","valorRealFechamento","valorFisicoFechamento","caixaFinalInformado"].some(k=>c[k]!=null&&c[k]!==""))return null;
    }else if(!caixaAbertoOperacional(c))return null;
    return valorCentavosConfirmado(c,["saldoAtualCentavos","valorAtualCentavos"],["saldoAtual","valorAtual","caixaAtual","calculado","saldoCaixa","valorFinal"]);
  }
  function selecionarSessoesCaixa({tenantId,caixas=[],usuarios=[],inicio="",fim="",ultimas=false}={}) {
    const porId=new Map(), porDono=new Map(), alias=new Map(), inativos=new Set();
    for(const u of apenasTenant(usuarios,tenantId)){
      const canonico=texto(u.authUid||u.uid||u.id||u.usuarioId);
      if(!canonico)continue;
      if(u.ativo===false||u.acessoLiberado===false||["INATIVO","BLOQUEADO","SUSPENSO","EXCLUIDO"].includes(status(u.status)))inativos.add(canonico);
      for(const ref of [u.authUid,u.uid,u.id,u.usuarioId,u.vendedorId].map(texto).filter(Boolean)){
        if(alias.has(ref)&&alias.get(ref)!==canonico)alias.set(ref,null);
        else if(!alias.has(ref))alias.set(ref,canonico);
      }
    }
    for(const c of apenasTenant(caixas,tenantId)){
      const id=texto(c.id||c.caixaId||c.docId);
      if(id)porId.set(id,c);
    }
    for(const [id,c] of porId){
      if(!sessaoCaixaRegistrada(c))continue;
      const dia=diaCaixa(c);
      if(!dia||!fim||dia>fim||(!ultimas&&inicio&&dia<inicio))continue;
      const responsavel=texto(c.vendedorAuthUid||c.vendedorUid||c.vendedorId||c.usuarioId||c.responsavelId);
      // Caixas antigos abertos continuam pendência operacional. Não misturar
      // caixa de outro dia ou legado sem proprietário identificado ao saldo corrente.
      if(ultimas&&dia<fim&&!responsavel)continue;
      const dono=alias.get(responsavel)||responsavel||(texto(c.equipeId||c.unidadeId)?"equipe:"+texto(c.equipeId||c.unidadeId):"caixa:"+id);
      if(ultimas&&dia<fim&&inativos.has(dono))continue;
      const existente=porDono.get(dono);
      if(!existente||dia>existente.dia)porDono.set(dono,{dia,caixas:[c]});
      else if(dia===existente.dia)existente.caixas.push(c);
    }
    // Nunca ressuscitar saldo de um fechamento anterior quando a jornada
    // mais recente do mesmo vendedor ficou aberta/irregular em outro dia.
    const grupos=[...porDono.values()].filter(g=>!ultimas||g.dia===fim||g.caixas.every(caixaFechadoConfirmado));
    const ambiguos=grupos.filter(g=>g.caixas.length>1);
    const sessoes=grupos.flatMap(g=>g.caixas);
    const valores=sessoes.map(saldoSessaoCaixaCentavos);
    const completo=!ambiguos.length&&valores.every(v=>v!==null);
    return {sessoes,totalCentavos:completo?valores.reduce((s,n)=>s+n,0):null,completo,
      anteriores:sessoes.filter(c=>diaCaixa(c)<fim).length,ambiguos:ambiguos.length};
  }
  // Carteira é estoque por responsável, não fluxo do período. A sessão mais
  // recente até a data de corte prevalece mesmo quando não houve caixa no dia.
  function selecionarSessoesCarteira({tenantId,caixas=[],usuarios=[],fim="",hoje=hojeSP(),equipeIds=null,vendedorIds=null}={}) {
    if(!tenantId||!fim||fim>hoje)return {sessoes:[],completo:false};
    const aliases=new Map(),inativos=new Set(),porDono=new Map(),donosNoRecorte=new Map(),porId=new Map();
    for(const u of apenasTenant(usuarios,tenantId)){
      const canonico=texto(u.authUid||u.uid||u.id||u.usuarioId);
      if(!canonico)continue;
      if(u.ativo===false||u.acessoLiberado===false||["INATIVO","BLOQUEADO","SUSPENSO","EXCLUIDO"].includes(status(u.status)))inativos.add(canonico);
      for(const ref of [u.authUid,u.uid,u.id,u.usuarioId,u.vendedorId].map(texto).filter(Boolean)){
        if(aliases.has(ref)&&aliases.get(ref)!==canonico)aliases.set(ref,null);
        else if(!aliases.has(ref))aliases.set(ref,canonico);
      }
    }
    let completo=true;
    for(const c of apenasTenant(caixas,tenantId)){
      if(!sessaoCaixaRegistrada(c)&&!["REVISAO","REVISÃO","EM_REVISAO","EM_REVISÃO","EM REVISAO","EM REVISÃO"].includes(status(c.status||c.statusCaixa)))continue;
      const dia=diaCaixa(c);
      if(dia>fim)continue;
      const id=texto(c.id||c.caixaId||c.docId);
      if(!dia||!id){completo=false;continue;}
      porId.set(id,c);
    }
    const equipes=equipeIds===null?null:new Set(equipeIds.map(texto));
    const vendedores=vendedorIds===null?null:new Set(vendedorIds.map(v=>aliases.get(texto(v))||texto(v)));
    for(const c of porId.values()){
      const raw=texto(c.vendedorAuthUid||c.vendedorUid||c.vendedorId||c.usuarioId||c.responsavelId);
      const dono=aliases.has(raw)?aliases.get(raw):raw;
      if(!dono){
        if(!equipes||equipes.has(texto(c.equipeId||c.unidadeId)))completo=false;
        continue;
      }
      if(vendedores&&!vendedores.has(dono))continue;
      const dia=diaCaixa(c);
      const visto=donosNoRecorte.get(dono);
      if(!visto||dia>visto.dia)donosNoRecorte.set(dono,{dia,caixas:[c]});
      else if(dia===visto.dia)visto.caixas.push(c);
      // O fechamento pertence à jornada operacional, mesmo quando o
      // supervisor confirma após meia-noite. Uma sessão que permanece aberta
      // não fornece saldo histórico do dia: use a última fechada aplicável.
      if(fim<hoje&&!caixaFechadoConfirmado(c))continue;
      const anterior=porDono.get(dono);
      if(!anterior||dia>anterior.dia)porDono.set(dono,{dia,caixas:[c]});
      else if(dia===anterior.dia)anterior.caixas.push(c);
    }
    const sessoes=[];
    for(const [dono,visto] of donosNoRecorte){
      if(fim===hoje&&visto.dia<fim&&inativos.has(dono))continue;
      const grupo=porDono.get(dono);
      if(equipes&&!(grupo||visto).caixas.some(c=>equipes.has(texto(c.equipeId||c.unidadeId))))continue;
      if(!grupo||visto.caixas.length!==1||grupo.caixas.length!==1){completo=false;continue;}
      const c=grupo.caixas[0];
      if(!caixaFechadoConfirmado(c)&&!(fim===hoje&&caixaAbertoOperacional(c))){completo=false;continue;}
      sessoes.push(c);
    }
    // Não confundir ausência de histórico confirmado com a carteira zerada.
    return {sessoes,completo:completo&&sessoes.length>0};
  }
  function carteiraConferidaCentavos(caixa,conferido,tenantId){
    if(!validarVinculoConferenciaDashboard(caixa,conferido,tenantId))return null;
    const principal=conferido.carteiraFinalCentavos,auditoria=conferido.snapshotAuditoria?.carteiraFinalCentavos;
    const valor=principal??auditoria;
    if(!Number.isSafeInteger(valor)||valor<0||
       (principal!=null&&auditoria!=null&&principal!==auditoria))return null;
    return valor;
  }
  function somarCarteirasConferidas(selecao,porCaixa={},tenantId=""){
    if(!selecao?.completo||!selecao.sessoes.length)return null;
    let total=0;const vistos=new Set();
    for(const caixa of selecao.sessoes){
      const id=texto(caixa.id||caixa.caixaId||caixa.docId);
      if(!id||vistos.has(id)||!Object.hasOwn(porCaixa,id))return null;
      const valor=carteiraConferidaCentavos(caixa,porCaixa[id],tenantId);
      if(valor===null)return null;
      vistos.add(id);total+=valor;
      if(!Number.isSafeInteger(total))return null;
    }
    return total;
  }
  const CAMPOS_CONFERENCIA_DASHBOARD = ["totalVendasCentavos","totalVendasNovasCentavos","totalVendasRenovadasCentavos","totalPagamentosCentavos","totalPrevistoCentavos","totalGastosCentavos","totalRetiradasCentavos","totalRecolhimentosCentavos"];
  function validarVinculoConferenciaDashboard(caixa, conferido, tenantId) {
    if(!caixa || !conferido || !tenantId || !conferido.conferenciaId ||
        conferido.versaoCalculo !== "fechamento_backend_v1") return null;
    const id=texto(caixa.id||caixa.caixaId||caixa.docId);
    const vinculo=texto(conferido.caixaId||conferido.caixa?.id||conferido.caixa?.caixaId);
    const tenant=texto(conferido.clientePlataformaId||conferido.caixa?.clientePlataformaId);
    const dono=texto(caixa.vendedorAuthUid||caixa.vendedorUid||caixa.vendedorId);
    const donoConferido=texto(conferido.vendedorAuthUid||conferido.caixa?.vendedorAuthUid||conferido.vendedorId||conferido.caixa?.vendedorId);
    if(!id||vinculo!==id||tenant!==tenantId||texto(caixa.clientePlataformaId)!==tenantId||
       !dono||dono!==donoConferido||diaSP(conferido.dataOperacional)!==diaCaixa(caixa))return null;
    if(!caixaAbertoOperacional(caixa) && !caixaFechadoConfirmado(caixa)) return null;
    if(!caixaAbertoOperacional(caixa) && !["FECHADO","DIVERGENTE"].includes(status(conferido.statusFechamento||conferido.status)))return null;
    return true;
  }
  // O fechamento é imutável. Um campo histórico inexistente não invalida
  // os demais valores confirmados nem deve ser convertido em zero.
  function indicadoresConferenciaDashboard(caixa,conferido,tenantId){
    if(!validarVinculoConferenciaDashboard(caixa,conferido,tenantId))return null;
    const numeros=Object.fromEntries(CAMPOS_CONFERENCIA_DASHBOARD.map(k=>{
      const direto=conferido[k],auditoria=conferido.snapshotAuditoria?.[k],n=direto??auditoria;
      return [k,Number.isSafeInteger(n)&&n>=0&&(direto==null||auditoria==null||direto===auditoria)?n:null];
    }));
    const total=numeros.totalVendasCentavos,novas=numeros.totalVendasNovasCentavos,renovadas=numeros.totalVendasRenovadasCentavos;
    if(novas!==null&&renovadas!==null&&total!==null&&novas+renovadas!==total){
      numeros.totalVendasNovasCentavos=null;numeros.totalVendasRenovadasCentavos=null;
    }
    return numeros;
  }
  function validarConferenciaDashboard(caixa, conferido, tenantId) {
    const numeros=indicadoresConferenciaDashboard(caixa,conferido,tenantId);
    if(!numeros)return null;
    if(Object.values(numeros).some(n=>!Number.isSafeInteger(n)||n<0)||numeros.totalVendasNovasCentavos+numeros.totalVendasRenovadasCentavos!==numeros.totalVendasCentavos)return null;
    return numeros;
  }
  function somarIndicadoresConferidosDashboard(caixas=[],porCaixa={},tenantId=""){
    const totais=Object.fromEntries(CAMPOS_CONFERENCIA_DASHBOARD.map(k=>[k,0])),vistos=new Set();
    for(const caixa of caixas){
      const id=texto(caixa.id||caixa.caixaId||caixa.docId);
      if(!id||vistos.has(id)||!Object.hasOwn(porCaixa,id))return null;
      const valores=indicadoresConferenciaDashboard(caixa,porCaixa[id],tenantId);
      if(!valores)return null;
      vistos.add(id);
      for(const k of CAMPOS_CONFERENCIA_DASHBOARD){
        if(totais[k]===null||valores[k]===null){totais[k]=null;continue;}
        const soma=totais[k]+valores[k];totais[k]=Number.isSafeInteger(soma)?soma:null;
      }
    }
    return totais;
  }
  function somarConferenciasDashboard(caixas=[], porCaixa={}, tenantId=""){
    const totais=Object.fromEntries(CAMPOS_CONFERENCIA_DASHBOARD.map(k=>[k,0]));
    const vistos=new Set();
    for(const caixa of caixas){
      const id=texto(caixa.id||caixa.caixaId||caixa.docId);
      if(!id||vistos.has(id)||!Object.hasOwn(porCaixa,id))return null;
      const validado=validarConferenciaDashboard(caixa,porCaixa[id],tenantId);
      if(!validado)return null;
      vistos.add(id);
      for(const k of CAMPOS_CONFERENCIA_DASHBOARD){totais[k]+=validado[k];if(!Number.isSafeInteger(totais[k]))return null;}
    }
    return totais;
  }
  function classificarVendaLedgerDashboard(lancamento,vendas=[],tenantId=""){
    if(texto(lancamento?.clientePlataformaId)!==tenantId||!tenantId)return null;
    const origem=texto(lancamento?.origemId||lancamento?.vendaId||lancamento?.metadados?.vendaId);
    const caixaId=texto(lancamento?.caixaId);
    const venda=vendas.find(v=>texto(v.id||v.vendaId)===origem&&texto(v.clientePlataformaId)===tenantId&&texto(v.caixaId||v.idCaixa)===caixaId);
    const tipo=status(venda?.tipoVenda||lancamento?.metadados?.tipoVenda||lancamento?.tipoVenda);
    return tipo==="NOVA"?"nova":tipo.startsWith("RENOV")?"renovada":null;
  }
  function calcular({ tenantId, clientes = [], caixas = [], vendas = [], pagamentos = [], usuarios = [], solicitacoes = [] } = {}, data = hojeSP()) {
    const cl = apenasTenant(clientes,tenantId);
    const bx = apenasTenant(caixas,tenantId);
    const vs = apenasTenant(vendas,tenantId).filter(v => !cancelada(v));
    const pg = apenasTenant(pagamentos,tenantId).filter(pagamentoConfirmado);
    const us = apenasTenant(usuarios,tenantId);
    const so = apenasTenant(solicitacoes,tenantId);
    const carteiraVendas = vs.filter(v => !quitada(v) && saldoVenda(v)>1);
    const carteiraCentavos = carteiraVendas.reduce((n,v) => n+saldoVenda(v),0);
    const inadimplenciaCentavos = carteiraVendas
      .filter(v => Number(v.diasAtrasoAtual || v.diasAtraso || 0)>0 || v.inadimplente===true ||
        ["EM ATRASO","ATRASADO","ATRASO GRAVE","ATRASO_GRAVE","INADIMPLENTE"].includes(status(v.statusVenda || v.status)))
      .reduce((n,v)=>n+saldoVenda(v),0);
    return {
      tenantId: texto(tenantId),
      dataOperacional: data,
      carteiraCentavos,
      inadimplenciaCentavos,
      recebidoHojeCentavos: pg.filter(p=>diaPagamento(p)===data).reduce((n,p)=>n+valorPagamento(p),0),
      vendasHoje: vs.filter(v=>diaVenda(v)===data).length,
      valorVendasHojeCentavos: vs.filter(v=>diaVenda(v)===data).reduce((n,v)=>n+valorVenda(v),0),
      clientesAtivos: cl.filter(c=>["ATIVO","INADIMPLENTE"].includes(status(c.statusFinanceiro || c.statusCliente || c.status)) && saldoCliente(c)>1).length,
      caixasAbertos: bx.filter(c=>["ABERTO","REABERTO"].includes(status(c.status)) && c.ativo!==false).length,
      usuarios: us.length,
      solicitacoesPendentes: so.filter(s=>["PENDENTE","PENDENTE_APROVACAO"].includes(status(s.status || s.statusSolicitacao))).length,
      divergenciasQuitados: vs.filter(v=>quitada(v)&&saldoVenda(v)>1).length,
      vendasValidas:vs,
      vendasComSaldo:carteiraVendas,
      clientes:cl, pagamentos:pg, usuariosDados:us, solicitacoes:so
    };
  }
  function auditarCarteira({tenantId,clientesLegados=[],clientesOperacionais=[],vendas=[]}={}) {
    const legados=apenasTenant(clientesLegados,tenantId),operacionais=apenasTenant(clientesOperacionais,tenantId);
    const chaveDoc=c=>texto(c.documentoNormalizado||c.cpfCnpjNormalizado||c.documento||c.cpf||c.cnpj).replace(/\D/g,"");
    const idsCanonicos=new Set();
    const documentosCanonicos=new Set();
    operacionais.forEach(c=>{
      [c.id,c.clienteLegadoId,c.clienteId,c.clienteOperacionalId].map(texto).filter(Boolean)
        .forEach(id=>idsCanonicos.add(id));
      const d=chaveDoc(c);if([11,14].includes(d.length))documentosCanonicos.add(d);
    });
    const vendasPorCliente=new Map();
    apenasTenant(vendas,tenantId).filter(v=>!cancelada(v)&&!quitada(v)&&saldoVenda(v)>1).forEach(v=>{
      const id=texto(v.clienteOperacionalId||v.clienteId);
      if(!id)return;
      const atual=vendasPorCliente.get(id)||[];
      atual.push(v);vendasPorCliente.set(id,atual);
    });
    const registros=legados.filter(c=>{
      if(idsCanonicos.has(texto(c.id))||idsCanonicos.has(texto(c.clienteOperacionalId)))return false;
      const d=chaveDoc(c);
      if([11,14].includes(d.length)&&documentosCanonicos.has(d))return false;
      return (vendasPorCliente.get(texto(c.id))||[]).length>0||saldoCliente(c)>1;
    }).map(c=>{
      const contratos=vendasPorCliente.get(texto(c.id))||[];
      const quitado=["QUITADO","QUITADA"].includes(status(c.statusCliente||c.statusFinanceiro||c.status));
      const conflito=quitado&&(saldoCliente(c)>1||contratos.some(v=>saldoVenda(v)>1));
      return {
        id:texto(c.id), nome:texto(c.nomeCompleto||c.nome||"Cliente sem nome"),
        vendedorNome:texto(c.vendedorNome||c.responsavelNome||""),
        status:status(c.statusCliente||c.statusFinanceiro||c.status||"SEM_STATUS"),
        motivo:conflito?"QUITADO_COM_SALDO":"SEM_FICHA_OPERACIONAL",
        contratosAtivos:contratos.length, saldoClienteCentavos:saldoCliente(c)
      };
    }).sort((a,b)=>Number(b.motivo==="QUITADO_COM_SALDO")-Number(a.motivo==="QUITADO_COM_SALDO")||
      b.contratosAtivos-a.contratosAtivos||a.nome.localeCompare(b.nome,"pt-BR"));
    return {total:registros.length,contraditorios:registros.filter(r=>r.motivo==="QUITADO_COM_SALDO").length,
      comContratos:registros.filter(r=>r.contratosAtivos>0).length,registros};
  }
  return Object.freeze({ hojeSP,diaSP,centavos,reais,saldoVenda,saldoCliente,valorVenda,valorPagamento,
    cancelada,quitada,pagamentoConfirmado,apenasTenant,diaPagamento,diaVenda,diaCaixa,caixaAbertoOperacional,caixasAbertosAnteriores,sessaoCaixaRegistrada,caixaFechadoConfirmado,saldoSessaoCaixaCentavos,selecionarSessoesCaixa,selecionarSessoesCarteira,carteiraConferidaCentavos,somarCarteirasConferidas,validarConferenciaDashboard,somarConferenciasDashboard,validarVinculoConferenciaDashboard,indicadoresConferenciaDashboard,somarIndicadoresConferidosDashboard,classificarVendaLedgerDashboard,calcular,auditarCarteira });
});
