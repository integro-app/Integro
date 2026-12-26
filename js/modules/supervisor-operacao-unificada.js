(function (global) {
  "use strict";
  const U=()=>global.IntegroModuloUtils;
  const state={mounted:false,tab:"clientes",search:"",status:"",team:""};
  function root(){return document.getElementById("supervisaoUnificadaRoot");}
  function isSupervisor(){return U().access().perfil==="supervisor";}
  function clients(){return global.State?.getClientes?.()||[];}
  function sales(){return global.State?.getVendas?.()||[];}
  function boxes(){return global.State?.getCaixas?.()||[];}
  function requests(){return global.State?.getSolicitacoes?.()||[];}
  function teams(){return global.State?.getEquipes?.()||[];}
  function mount(){const host=root();if(!host||state.mounted)return Boolean(host);host.innerHTML=`<div class="unified-profile-module">
    <header class="unified-profile-head"><div><h2>Supervisão da equipe</h2></div><div class="unified-profile-actions"><button class="ghost-btn" type="button" onclick="IntegroSupervisorOperacao.load()"><span class="material-symbols-rounded">refresh</span>Atualizar</button></div></header>
    <nav class="unified-profile-tabs" aria-label="Áreas da supervisão"><button class="unified-profile-tab active" data-sup-tab="clientes" type="button" onclick="IntegroSupervisorOperacao.openTab('clientes')"><span class="material-symbols-rounded">groups</span>Clientes</button><button class="unified-profile-tab" data-sup-tab="leads" type="button" onclick="IntegroSupervisorOperacao.openTab('leads')"><span class="material-symbols-rounded">campaign</span>Leads</button><button class="unified-profile-tab" data-sup-tab="caixas" type="button" onclick="IntegroSupervisorOperacao.openTab('caixas')"><span class="material-symbols-rounded">point_of_sale</span>Caixas</button><button class="unified-profile-tab" data-sup-tab="solicitacoes" type="button" onclick="IntegroSupervisorOperacao.openTab('solicitacoes')"><span class="material-symbols-rounded">task</span>Solicitações</button></nav>
    <div id="supStatus" class="unified-status"></div><div id="supKpis" class="unified-kpi-grid"></div><div class="unified-panel"><div class="unified-filterbar is-wide"><input id="supSearch" type="search" placeholder="Buscar cliente, vendedor, equipe ou documento" oninput="IntegroSupervisorOperacao.readFilters()"><select id="supStatusFilter" onchange="IntegroSupervisorOperacao.readFilters()"><option value="">Todos os status</option></select><select id="supTeamFilter" onchange="IntegroSupervisorOperacao.readFilters()"><option value="">Todas as equipes</option></select><button class="ghost-btn" type="button" onclick="IntegroSupervisorOperacao.clearFilters()">Limpar</button><button class="primary-btn" type="button" onclick="IntegroSupervisorOperacao.readFilters()">Buscar</button></div><div id="supContent" style="margin-top:14px"></div></div>
  </div>`;state.mounted=true;return true;}
  function status(message="",type="info"){const el=document.getElementById("supStatus");if(!el)return;el.textContent=message;el.className=`unified-status${message?` show ${type}`:""}`;}
  async function load(){if(!isSupervisor()||!mount())return false;status("Atualizando dados das equipes...");try{await global.IntegroSupervisorUnificado?.carregarTudo?.();populateFilters();render();status("");return true;}catch(error){console.error(error);status(error.message||"Não foi possível carregar a supervisão.","err");return false;}}
  function populateFilters(){const team=document.getElementById("supTeamFilter"),statusSelect=document.getElementById("supStatusFilter");if(team){const current=state.team;team.innerHTML='<option value="">Todas as equipes</option>'+teams().map(item=>`<option value="${U().esc(item.id)}"${String(item.id)===String(current)?" selected":""}>${U().esc(item.nome||item.nomeEquipe||item.id)}</option>`).join("");}if(statusSelect){const list=state.tab==="clientes"?clients():state.tab==="leads"?(global.indicacoesMasterLocalCache||[]):state.tab==="caixas"?boxes():requests();const current=state.status;const values=[...new Set(list.map(item=>item.statusAtendimento||item.statusIndicacao||item.status).filter(Boolean))].sort();statusSelect.innerHTML='<option value="">Todos os status</option>'+values.map(value=>`<option value="${U().esc(value)}"${String(value)===String(current)?" selected":""}>${U().esc(value)}</option>`).join("");}}
  function filter(list){const term=U().key(state.search);return list.filter(item=>(!state.status||String(item.statusAtendimento||item.statusIndicacao||item.status)===String(state.status))&&(!state.team||String(item.equipeId||item.equipeDestinoId)===String(state.team))&&(!term||U().key(JSON.stringify(item)).includes(term)));}
  function renderKpis(){const c=clients(),v=sales(),b=boxes(),r=requests();const active=c.filter(item=>Number(item.saldoDevedor||item.saldoAtual||item.saldo||0)>0.01||item.statusAtendimento==="EM_ATENDIMENTO").length;const open=b.filter(item=>U().upper(item.status)==="ABERTO").length;const pending=r.filter(item=>["PENDENTE","AGUARDANDO"].includes(U().upper(item.status||item.statusSolicitacao))).length;document.getElementById("supKpis").innerHTML=`<div class="unified-kpi"><small>Clientes da equipe</small><strong>${c.length}</strong><span>${active} ativos ou em atendimento</span></div><div class="unified-kpi"><small>Vendas</small><strong>${v.length}</strong><span>No escopo das equipes</span></div><div class="unified-kpi"><small>Caixas abertos</small><strong>${open}</strong><span>${b.length} caixa(s) no escopo</span></div><div class="unified-kpi"><small>Solicitações pendentes</small><strong>${pending}</strong><span>${r.length} solicitação(ões)</span></div>`;}
  function render(){renderKpis();populateFilters();if(state.tab==="clientes")renderClients();else if(state.tab==="leads")renderLeads();else if(state.tab==="caixas")renderBoxes();else renderRequests();}
  function renderClients(){const host=document.getElementById("supContent"),list=filter(clients());if(!list.length){host.innerHTML=empty("Nenhum cliente encontrado nas equipes do supervisor.");return;}host.innerHTML=`<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Cliente</th><th>Documento</th><th>Equipe</th><th>Vendedor</th><th>Status</th><th>Saldo</th></tr></thead><tbody>${list.map((item,index)=>`<tr onclick="IntegroSupervisorOperacao.openClient(${index})"><td data-label="Cliente">${U().esc(item.apelido||item.nomeFantasia||item.nome||item.razaoSocial||"-")}<br><small>${U().esc(item.nome||item.razaoSocial||"")}</small></td><td data-label="Documento">${U().esc(item.documento||item.cpfCnpj||item.cpf||item.cnpj||"-")}</td><td data-label="Equipe">${U().esc(item.equipeNome||item.equipeId||"-")}</td><td data-label="Vendedor">${U().esc(item.vendedorNome||item.vendedorId||"-")}</td><td data-label="Status"><span class="unified-badge">${U().esc(item.statusAtendimento||item.status||"-")}</span></td><td data-label="Saldo">${U().money(Number(item.saldoDevedor||item.saldoAtual||item.saldo||0))}</td></tr>`).join("")}</tbody></table></div>`;}
  function renderLeads(){const list=filter(global.indicacoesMasterLocalCache||[]),host=document.getElementById("supContent");if(!list.length){host.innerHTML=empty("Nenhum lead encontrado nas equipes do supervisor.");return;}host.innerHTML=`<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Cliente</th><th>Status</th><th>Equipe</th><th>Vendedor</th><th>Entrada</th></tr></thead><tbody>${list.map(item=>`<tr onclick="window.abrirDetalheIndicacaoMasterLocal?.('${U().esc(item.id)}')"><td data-label="Cliente">${U().esc(item.nomeClienteSnapshot||item.nome||"-")}</td><td data-label="Status"><span class="unified-badge">${U().esc(item.statusIndicacao||item.status||"-")}</span></td><td data-label="Equipe">${U().esc(item.equipeDestinoNome||item.equipeNome||item.equipeDestinoId||"-")}</td><td data-label="Vendedor">${U().esc(item.vendedorDestinoNome||item.vendedorNome||item.vendedorDestinoId||"-")}</td><td data-label="Entrada">${U().esc(String(item.dataEntrada||item.dataRecebimento||U().dateValue(item)).slice(0,10)||"-")}</td></tr>`).join("")}</tbody></table></div>`;}
  function renderBoxes(){const list=filter(boxes()),host=document.getElementById("supContent");if(!list.length){host.innerHTML=empty("Nenhum caixa encontrado nas equipes do supervisor.");return;}host.innerHTML=`<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Data</th><th>Vendedor</th><th>Equipe</th><th>Status</th><th>Saldo</th></tr></thead><tbody>${list.map(item=>`<tr onclick="window.abrirDetalheCaixaDrawer?.('${U().esc(item.id)}')"><td data-label="Data">${U().esc(item.dataOperacional||item.data||"-")}</td><td data-label="Vendedor">${U().esc(item.vendedorNome||item.vendedorId||"-")}</td><td data-label="Equipe">${U().esc(item.equipeNome||item.equipeId||"-")}</td><td data-label="Status"><span class="unified-badge">${U().esc(item.status||"-")}</span></td><td data-label="Saldo">${U().moneyCents(item.saldoAtualCentavos||Math.round(Number(item.saldoAtual||0)*100))}</td></tr>`).join("")}</tbody></table></div>`;}
  function renderRequests(){const list=filter(requests()),host=document.getElementById("supContent");if(!list.length){host.innerHTML=empty("Nenhuma solicitação encontrada nas equipes do supervisor.");return;}host.innerHTML=`<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Tipo</th><th>Solicitante</th><th>Equipe</th><th>Valor</th><th>Status</th></tr></thead><tbody>${list.map(item=>`<tr onclick="window.abrirDetalheSolicitacao?.('${U().esc(item.id)}')"><td data-label="Tipo">${U().esc(item.tipo||item.tipoSolicitacao||"-")}</td><td data-label="Solicitante">${U().esc(item.solicitanteNome||item.usuarioNome||item.vendedorNome||"-")}</td><td data-label="Equipe">${U().esc(item.equipeNome||item.equipeId||"-")}</td><td data-label="Valor">${U().moneyCents(item.valorCentavos||Math.round(Number(item.valor||0)*100))}</td><td data-label="Status"><span class="unified-badge">${U().esc(item.status||item.statusSolicitacao||"-")}</span></td></tr>`).join("")}</tbody></table></div>`;}
  function empty(message){return `<div class="unified-empty"><div><span class="material-symbols-rounded">manage_search</span><strong>${U().esc(message)}</strong></div></div>`;}
  function readFilters(){state.search=document.getElementById("supSearch")?.value||"";state.status=document.getElementById("supStatusFilter")?.value||"";state.team=document.getElementById("supTeamFilter")?.value||"";render();}
  function clearFilters(){state.search=state.status=state.team="";const search=document.getElementById("supSearch");if(search)search.value="";render();}
  function openTab(tab){state.tab=["clientes","leads","caixas","solicitacoes"].includes(tab)?tab:"clientes";state.status="";document.querySelectorAll("[data-sup-tab]").forEach(button=>button.classList.toggle("active",button.dataset.supTab===state.tab));render();}
  function filteredClients(){return filter(clients());}
  async function openClient(index){const client=filteredClients()[index];if(!client)return;let history=[];try{history=await global.ClientesService?.obterHistorico?.(client.id,U().user(),{db:U().db()})||[];}catch(_){}const actions=[];if(U().can("clientes.atender",client))actions.push(`<button class="primary-btn" type="button" onclick="IntegroSupervisorOperacao.attend('${U().esc(client.id)}')">Registrar atendimento</button>`);if(["NAO_CONVERTIDO","RECUSADO"].includes(U().upper(client.statusAtendimento))&&U().can("clientes.editar",client))actions.push(`<button class="ghost-btn" type="button" onclick="IntegroSupervisorOperacao.rework('${U().esc(client.id)}')">Iniciar retrabalho</button>`);U().openDrawer(client.apelido||client.nome||"Cliente",client.statusAtendimento||client.status||"",`${U().detailsHtml(client)}<div class="unified-panel" style="margin-top:14px"><div class="unified-panel-head"><div><h3>Histórico</h3><p>${history.length} evento(s) encontrado(s).</p></div></div>${history.length?`<div class="unified-card-list">${history.slice(0,40).map(item=>`<div class="unified-record-card"><div><h4>${U().esc(item.tipoAcao||item.tipo||item.colecao||"Evento")}</h4><p>${U().esc(item.dataHoraTexto||item.criadoEmTexto||U().dateValue(item)||"")}</p></div></div>`).join("")}</div>`:empty("Sem histórico operacional.")}</div>${actions.length?`<div class="drawer-actions">${actions.join("")}</div>`:""}`);}
  async function attend(id){const result=global.prompt?.("Resultado do atendimento: CONVERTIDO, NAO_CONVERTIDO ou RECUSADO")||"";const statusValue=U().upper(result);if(!["CONVERTIDO","NAO_CONVERTIDO","RECUSADO"].includes(statusValue))return;const reason=statusValue==="CONVERTIDO"?"":global.prompt?.("Informe o motivo:")||"";try{await global.ClientesService.registrarAtendimento(id,{status:statusValue,motivo:reason,observacao:reason},U().user(),{db:U().db()});U().closeDrawer();await load();U().notify("Atendimento registrado.","ok");}catch(error){U().notify(error.message||"Não foi possível registrar o atendimento.","err");}}
  async function rework(id){const reason=global.prompt?.("Motivo do retrabalho:")||"";if(!reason.trim())return;try{await global.ClientesService.reabrirParaRetrabalho(id,{motivo:reason},U().user(),{db:U().db()});U().closeDrawer();await load();U().notify("Retrabalho iniciado.","ok");}catch(error){U().notify(error.message||"Não foi possível iniciar o retrabalho.","err");}}
  function activate(user){if((global.IntegroAcesso?.acessoUsuario?.(user||U().user())?.perfil)!=="supervisor")return false;mount();if(document.getElementById("supervisao")?.classList.contains("active"))load();return true;}
  document.addEventListener("usuario-validado",event=>setTimeout(()=>activate(event.detail),0));document.addEventListener("integro-painel-permissoes-aplicadas",event=>setTimeout(()=>activate(event.detail?.usuario),0));document.addEventListener("integro-supervisor-dados-carregados",()=>{if(state.mounted)render();});document.addEventListener("integro-tela-alterada",event=>{if(event.detail?.tela==="supervisao")load();});document.addEventListener("DOMContentLoaded",()=>setTimeout(()=>activate(U()?.user?.()),0));
  global.IntegroSupervisorOperacao=Object.freeze({mount,load,openTab,readFilters,clearFilters,openClient,attend,rework,get state(){return state;}});
})(window);

// Gestão de Equipes: análise somente leitura, separada da carteira e das
// ações de supervisão. Os agregados vêm do servidor, nunca do cache local.
(function(global){
  "use strict";
  const U=()=>global.IntegroModuloUtils;
  const metrics=[["vendas","Vendas"],["recebido","Recolhido"],["recolhimentos","Recolhimentos do caixa"],["retiradas","Retiradas"],["gastos","Gastos"],["ingressos","Ingressos"],["inadimplencia","Inadimplência encaminhada"],["recuperacao","Recuperação recebida"]];
  const state={request:0,result:null,scope:"",metric:"vendas",direction:"desc"};
  const el=id=>document.getElementById(id);
  const escape=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(v/100):"Não disponível";
  const displayDay=v=>String(v||"").split("-").reverse().join("/");
  const active=()=>el("supervisao")?.classList.contains("active")===true;
  function scope(){
    const user=global.State?.getUsuario?.(), auth=global.firebase?.auth?.().currentUser;
    const role=global.IntegroAcesso?.acessoUsuario?.(user)?.perfil||U()?.access?.().perfil;
    if(!user||!auth?.uid||!user.clientePlataformaId||!["master_local","gerente","supervisor"].includes(role))return "";
    return JSON.stringify([auth.uid,user.clientePlataformaId,role,user.equipeId,user.equipesIds,user.equipeIds]);
  }
  function mount(){
    if(!scope())return null;
    const base=el("supervisaoUnificadaRoot");if(!base)return null;
    let host=el("gestaoDesempenhoRoot");if(host)return host;
    host=document.createElement("section");host.id="gestaoDesempenhoRoot";host.className="unified-profile-module";
    base.before(host);
    host.innerHTML=`<style>
      #gestaoDesempenhoRoot #gestaoResultado .gestao-equipe-head{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
      #gestaoDesempenhoRoot .gestao-equipe-head h3{margin:0;font-size:1.05rem;overflow-wrap:anywhere}
      #gestaoDesempenhoRoot .gestao-equipe-head p{margin:4px 0;font-size:.83rem}
      #gestaoDesempenhoRoot .gestao-ranking{white-space:nowrap;color:#16365f;font-size:.85rem}
      #gestaoDesempenhoRoot .gestao-metric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0}
      #gestaoDesempenhoRoot .gestao-metric{background:#f7f9fc;border:1px solid #dbe5f1;border-radius:10px;padding:8px;min-width:0;overflow-wrap:anywhere;display:grid;gap:3px;align-content:start}
      #gestaoDesempenhoRoot .gestao-metric strong{font-size:1rem;color:#132947}
      #gestaoDesempenhoRoot .gestao-metric span,#gestaoDesempenhoRoot .gestao-metric small{font-size:.72rem;color:#475569;line-height:1.25}
      #gestaoDesempenhoRoot .gestao-primary{background:#0e1e36;color:#fff;border-radius:10px;padding:10px;display:grid;gap:3px;margin:8px 0;overflow-wrap:anywhere}
      #gestaoDesempenhoRoot .gestao-primary strong{font-size:1.15rem;color:#fff}
      #gestaoDesempenhoRoot .gestao-primary small{font-size:.78rem;color:#dce7f6}
      #gestaoDesempenhoRoot details summary{cursor:pointer;background:#f3f6fb;color:#19385e;border-radius:9px;padding:10px;font-weight:700}
      #gestaoDesempenhoRoot label{display:grid;gap:4px;font-size:.85rem;font-weight:600}
      #gestaoDesempenhoRoot label input,#gestaoDesempenhoRoot label select{width:100%;min-width:0;min-height:42px;border:1px solid #dbe5f1;background:#fff;padding:6px 8px;border-radius:9px;box-sizing:border-box;font:inherit}
      #gestaoDesempenhoRoot label input:focus,#gestaoDesempenhoRoot label select:focus{outline:2px solid #f59e0b;outline-offset:1px}
      @media(min-width:850px){#gestaoDesempenhoRoot .gestao-metric-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
      </style><header class="unified-profile-head"><div><h2>Gestão de Equipes</h2><p>Desempenho e comparativo por dia operacional</p></div></header>
      <div class="unified-panel" data-ig-native-query>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px;align-items:end">
          <label>Data analisada<input type="date" id="gestaoDia"></label>
          <label>Comparar com<input type="date" id="gestaoComparar"></label>
          <button type="button" class="primary-btn" id="gestaoConsultar">Consultar</button>
          <label>Indicador do ranking<select id="gestaoIndicador">${metrics.map(([key,label])=>`<option value="${key}">${label}</option>`).join("")}</select></label>
          <label>Ordenar por<select id="gestaoOrdem"><option value="desc">Maior valor</option><option value="asc">Menor valor</option></select></label>
        </div>
        <p class="unified-status" id="gestaoStatus" role="status" aria-live="polite"></p>
        <div id="gestaoResultado"></div>
      </div>`;
    el("gestaoConsultar").addEventListener("click",load);
    el("gestaoDia").addEventListener("change",()=>{
      const d=el("gestaoDia").value;
      if(d&&Number.isFinite(Date.parse(d+"T00:00:00Z")))el("gestaoComparar").value=new Date(Date.parse(d+"T00:00:00Z")-86400000).toISOString().slice(0,10);
    });
    el("gestaoIndicador").addEventListener("change",()=>{state.metric=el("gestaoIndicador").value;render();});
    el("gestaoOrdem").addEventListener("change",()=>{state.direction=el("gestaoOrdem").value;render();});
    return host;
  }
  function reset(){
    state.request++;state.result=null;state.scope="";state.metric="vendas";state.direction="desc";
    el("gestaoDesempenhoRoot")?.remove();
  }
  function status(message,error=false){
    const node=el("gestaoStatus");if(node){node.textContent=message;node.className="unified-status"+(message?" show "+(error?"err":"info"):"");}
  }
  function delta(value,before){
    if(!Number.isSafeInteger(value)||!Number.isSafeInteger(before))return "Sem comparação";
    const diff=value-before;
    if(diff===0)return "Sem alteração";
    const amount=money(Math.abs(diff));
    // Não inventar crescimento percentual sobre uma base igual a zero.
    const pct=before>0?` (${(Math.abs(diff)/before*100).toLocaleString("pt-BR",{maximumFractionDigits:1})}%)`:" (base anterior zero)";
    return (diff>0?"↑ +":"↓ −")+amount+pct;
  }
  function attention(current,previous,partial){
    if(!previous||!current)return [];
    if(partial)return ["Dia em andamento: compare novamente após o fechamento."];
    if(!current.caixas||!previous.caixas)return ["Uma das datas não tem caixa registrado; não avalie produtividade sem confirmar o contexto."];
    const notes=[];
    for(const [key,label] of [["vendas","vendas"],["recebido","recebimentos"]]){
      if(Number.isSafeInteger(current[key])&&Number.isSafeInteger(previous[key])&&previous[key]>0&&current[key]<previous[key])
        notes.push(`Menor volume de ${label}; verifique quantidade de caixas e resultado por caixa.`);
    }
    if(Number.isSafeInteger(current.gastos)&&Number.isSafeInteger(previous.gastos)&&current.gastos>previous.gastos)notes.push("Gastos aumentaram; confira a justificativa dos lançamentos.");
    if(Number.isSafeInteger(current.inadimplencia)&&Number.isSafeInteger(previous.inadimplencia)&&current.inadimplencia>previous.inadimplencia)notes.push("Maior valor encaminhado para recuperação; acompanhe a carteira.");
    if(Number.isSafeInteger(current.recuperacao)&&Number.isSafeInteger(previous.recuperacao)&&previous.recuperacao>0&&current.recuperacao<previous.recuperacao)notes.push("Recuperação recebeu menos; confira a agenda dos acordos.");
    return notes;
  }
  function render(){
    const container=el("gestaoResultado"),result=state.result;
    if(!container||!result||scope()!==state.scope)return;
    const current=result.dia,ref=result.compararCom,partial=result.hoje===current;
    const rows=[...result.equipes].sort((a,b)=>{
      const x=a.dias[current]?.[state.metric],y=b.dias[current]?.[state.metric];
      if(!Number.isSafeInteger(x))return Number.isSafeInteger(y)?1:a.nome.localeCompare(b.nome,"pt-BR");
      if(!Number.isSafeInteger(y))return -1;
      return (state.direction==="asc"?x-y:y-x)||a.nome.localeCompare(b.nome,"pt-BR");
    });
    let rank=0,previousRanking=null,position=0;
    container.innerHTML=`<p><strong>${escape(displayDay(current))}</strong> × ${escape(displayDay(ref))}${partial?" · Dia atual, números parciais.":""}</p>
    <p style="font-size:.85rem;color:var(--muted,#667085)">Lançamentos confirmados: vendas pelo principal, não juros e sem dedução de cancelamentos por estorno separado; recebido de clientes, recolhimento e retirada de caixa são distintos. Ranking por volume, não por produtividade. Inadimplência é o valor encaminhado no dia, não o estoque de atrasos. Recuperação usa recebimentos não estornados atribuídos à equipe original.</p>
    ${result.recuperacaoCompleta===false?'<p class="unified-status show info">Recuperações excedem o limite da consulta. Indicador indisponível para evitar valores parciais.</p>':''}
    ${rows.length?rows.map(team=>{
      const a=team.dias[current],b=team.dias[ref],metric=a?.[state.metric],known=Number.isSafeInteger(metric);
      if(known){position++;if(previousRanking!==metric)rank=position;previousRanking=metric;}
      const notes=attention(a,b,partial), total=a?.caixas;
      return `<article class="unified-panel" style="margin:12px 0;border-left:4px solid ${notes.length&&!partial?"#f59e0b":"#64748b"}">
        <div class="gestao-equipe-head"><div><h3>${escape(team.nome)} ${team.ativa===false?'<small>· Inativa</small>':""}</h3><p>${Number.isSafeInteger(total)?total:"—"} caixa(s) · ${b?.caixas??"—"} anterior</p></div><strong class="gestao-ranking">${known?"#"+rank:"Sem posição"}</strong></div>
        <div class="gestao-primary"><small>${escape(metrics.find(([k])=>k===state.metric)?.[1]||"")}</small><strong>${money(metric)}</strong><small>Anterior: ${money(b?.[state.metric])} · ${escape(delta(metric,b?.[state.metric]))}</small></div>
        ${notes.length?`<p style="font-size:.82rem"><strong>${partial?"Acompanhamento":"Atenção"}:</strong> ${escape(notes[0])}${notes.length>1?" (+"+(notes.length-1)+")":""}</p>`:'<p style="font-size:.82rem">Sem alerta comparativo.</p>'}
        <details><summary>Ver indicadores e feedback</summary>
          <div class="gestao-metric-grid">
          ${metrics.map(([k,label])=>`<div class="gestao-metric"><small>${label}</small><strong>${money(a?.[k])}</strong><span>Anterior: ${money(b?.[k])}</span><small>${escape(delta(a?.[k],b?.[k]))}</small></div>`).join("")}
          </div>
          <p><small>Vendas por caixa: ${total>0&&Number.isSafeInteger(a?.vendas)?money(Math.round(a.vendas/total)):"—"} · Recolhido por caixa: ${total>0&&Number.isSafeInteger(a?.recebido)?money(Math.round(a.recebido/total)):"—"} · Encaminhados no dia: ${a?.inadimplentes??"—"}</small></p>
          <div><strong>${partial?"Acompanhamento":"Pontos para feedback"}</strong>${notes.length?`<ul>${notes.map(note=>`<li>${escape(note)}</li>`).join("")}</ul>`:'<p>Sem alerta comparativo pelos critérios atuais. Revise o contexto antes de avaliar a equipe.</p>'}</div>
        </details>
      </article>`;
    }).join(""):'<p class="unified-empty">Nenhuma equipe disponível no seu escopo.</p>'}`;
  }
  async function load(){
    if(!active()||!scope())return;
    const current=scope();if(state.scope&&state.scope!==current)reset();
    if(!mount())return;
    const seq=++state.request;state.scope=current;state.result=null;el("gestaoResultado").textContent="";
    const button=el("gestaoConsultar");button.disabled=true;status("Consultando indicadores no servidor...");
    try{
      const params={__integroRota:"GESTAO_EQUIPE_V27",acao:"CONSULTAR"};
      if(el("gestaoDia").value)params.dia=el("gestaoDia").value;
      if(el("gestaoComparar").value)params.compararCom=el("gestaoComparar").value;
      const response=await global.firebase.app().functions("southamerica-east1").httpsCallable("transferirResponsabilidadeV27")(params);
      if(seq!==state.request||scope()!==current||!active())return;
      const result=response.data;
      if(!result||!Array.isArray(result.equipes))throw Error("Resposta de indicadores inválida.");
      state.result=result;el("gestaoDia").value=result.dia;el("gestaoDia").max=result.hoje;el("gestaoComparar").value=result.compararCom;render();status("");
    }catch(e){if(seq===state.request&&scope()===current&&active())status(e?.message||"Não foi possível consultar os indicadores.",true);}
    finally{if(seq===state.request&&button.isConnected)button.disabled=false;}
  }
  function update(){if(state.scope&&state.scope!==scope())reset();if(active()&&scope())load();}
  document.addEventListener("integro-tela-alterada",e=>{
    if(e.detail?.tela==="supervisao")update();
    else if(state.scope){state.request++;state.result=null;const host=el("gestaoResultado");if(host)host.textContent="";}
  });
  document.addEventListener("usuario-validado",()=>{reset();if(active())update();});
  global.IntegroGestaoEquipes=Object.freeze({load,render,attention,delta});
})(window);
