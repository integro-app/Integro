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
  let clientDrawerGeneration=0;
  async function openClient(index){
    const client=filteredClients()[index];if(!client)return;
    const a=U().access(),tenant=U().tenant(),generation=++clientDrawerGeneration,marker="supClientHistory"+generation;
    const actions=[];
    if(U().can("clientes.atender",client))actions.push(`<button class="primary-btn" type="button" onclick="IntegroSupervisorOperacao.attend('${U().esc(client.id)}')">Registrar atendimento</button>`);
    if(["NAO_CONVERTIDO","RECUSADO"].includes(U().upper(client.statusAtendimento))&&U().can("clientes.editar",client))actions.push(`<button class="ghost-btn" type="button" onclick="IntegroSupervisorOperacao.rework('${U().esc(client.id)}')">Iniciar retrabalho</button>`);
    U().openDrawer(client.apelido||client.nome||"Cliente",client.statusAtendimento||client.status||"",`${U().detailsHtml(client)}<div class="unified-panel" style="margin-top:14px"><h3>Histórico</h3><div id="${marker}" role="status">Consultando histórico…</div></div>${actions.length?`<div class="drawer-actions">${actions.join("")}</div>`:""}`);
    const host=document.getElementById(marker);
    const current=()=>generation===clientDrawerGeneration&&U().tenant()===tenant&&U().access().authUid===a.authUid&&U().access().perfil===a.perfil&&host?.isConnected&&document.getElementById(marker)===host&&host.closest?.("#drawer")?.classList.contains("show")!==false;
    try{
      if(!global.ClientesService?.obterHistorico)throw Error("Histórico indisponível.");
      const history=await global.ClientesService.obterHistorico(client.id,U().user(),{db:U().db()});
      if(!current())return;
      host.innerHTML=history.length?`<p>${history.length} evento(s) encontrado(s).</p><div class="unified-card-list">${history.slice(0,40).map(item=>`<div class="unified-record-card"><div><h4>${U().esc(item.tipoAcao||item.tipo||item.colecao||"Evento")}</h4><p>${U().esc(item.dataHoraTexto||item.criadoEmTexto||U().dateValue(item)||"")}</p></div></div>`).join("")}</div>`:empty("Sem histórico operacional.");
    }catch(error){if(current())host.textContent="Não foi possível consultar o histórico. Reabra para tentar novamente.";}
  }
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
  const state={request:0,result:null,scope:"",metric:"vendas",direction:"desc",equipes:null,catalog:[]};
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
    // Um único cabeçalho da rota, persistente também na aba Metas.
    if(!el("gestaoHeader")){
      const header=document.createElement("header");header.id="gestaoHeader";header.className="unified-profile-head integro-shared-header";
      header.innerHTML='<div><h2>Gestão de Equipes</h2></div>';
      base.before(header);
    }
    base.before(host);
    host.innerHTML=`<style>
      #gestaoDesempenhoRoot{min-width:0;color:#13263E}
      #gestaoDesempenhoRoot .gestao-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 8px;min-width:0}
      #gestaoDesempenhoRoot .gestao-toolbar strong,#gestaoDesempenhoRoot .gestao-toolbar span{display:block;overflow-wrap:anywhere}
      #gestaoDesempenhoRoot .gestao-toolbar strong{font-size:14px;color:#11233d}
      #gestaoDesempenhoRoot .gestao-toolbar span{font-size:11px;color:#65758a}
      #gestaoDesempenhoRoot .gestao-actions{display:flex;align-items:center;gap:8px}
      #gestaoDesempenhoRoot .gestao-total{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;padding:10px;margin:10px 0;border:1px solid #dce4ee;border-radius:10px}
      #gestaoDesempenhoRoot .gestao-total small,#gestaoDesempenhoRoot .gestao-total span{color:#50647A;font-size:11px}
      #gestaoDesempenhoRoot .gestao-total strong{font-size:17px;color:#11233d;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;text-align:right}
      #gestaoDesempenhoRoot .gestao-resumo{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:12px}
      #gestaoDesempenhoRoot .gestao-resumo>div{display:grid;gap:3px;background:#fff;border:1px solid #dbe5f1;border-radius:12px;padding:9px;min-width:0}
      #gestaoDesempenhoRoot .gestao-resumo strong{font-size:1.2rem;line-height:1}
      #gestaoDesempenhoRoot .gestao-resumo span{font-size:11px;color:#50647A;line-height:1.25}
      #gestaoDesempenhoRoot .gestao-context,#gestaoDesempenhoRoot .gestao-ref{font-size:12px;color:#50647A;margin:10px 0;line-height:1.4}
      #gestaoDesempenhoRoot .gestao-metodo{margin:6px 0 12px;font-size:12px}
      #gestaoDesempenhoRoot .gestao-metodo summary{padding:4px 0;color:#50647A;background:none}
      #gestaoDesempenhoRoot .gestao-equipes-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:10px;align-items:start}
      #gestaoDesempenhoRoot .gestao-equipe-card{padding:12px;border:1px solid #dce4ee;border-left:4px solid #93a4b7;border-radius:14px;background:#fff;min-width:0}
      #gestaoDesempenhoRoot .gestao-equipe-head{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
      #gestaoDesempenhoRoot .gestao-equipe-head h3{margin:0;font-size:15px;overflow-wrap:anywhere}
      #gestaoDesempenhoRoot .gestao-equipe-head p{margin:4px 0;font-size:11px;color:#50647A}
      #gestaoDesempenhoRoot .gestao-ranking{white-space:nowrap;font-size:11px;font-weight:600;color:#50647A}
      #gestaoDesempenhoRoot .gestao-metric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:8px 0}
      #gestaoDesempenhoRoot .gestao-metric{background:#f7f9fc;border:1px solid #dbe5f1;border-radius:12px;padding:8px;min-width:0;overflow-wrap:anywhere;display:grid;gap:3px;align-content:start}
      #gestaoDesempenhoRoot .gestao-metric strong{font-size:14px;color:#13263E;font-variant-numeric:tabular-nums}
      #gestaoDesempenhoRoot .gestao-metric span,#gestaoDesempenhoRoot .gestao-metric small{font-size:11px;color:#50647A;line-height:1.25}
      #gestaoDesempenhoRoot .gestao-primary{background:#f7f9fc;border:1px solid #dce4ee;border-radius:12px;padding:10px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);gap:5px;margin:8px 0;overflow-wrap:anywhere}
      #gestaoDesempenhoRoot .gestao-primary strong{font-size:16px;font-variant-numeric:tabular-nums;text-align:right;color:#13263E}
      #gestaoDesempenhoRoot .gestao-primary small{font-size:12px;font-weight:600}
      #gestaoDesempenhoRoot .gestao-primary span{grid-column:1/-1;font-size:11px;color:#50647A}
      #gestaoDesempenhoRoot details summary{cursor:pointer;background:#f1f5f9;color:#13263E;border-radius:9px;padding:9px;font-size:12px;font-weight:650}
      #gestaoDesempenhoRoot details[open]>summary{background:#fff1e0;box-shadow:inset 0 -2px #ff8a00}
      #gestaoDesempenhoRoot .gestao-feedback{font-size:12px;line-height:1.5;padding:8px;background:#fff8ec;border-radius:10px}
      #gestaoDesempenhoRoot .gestao-feedback ul{margin:6px 0;padding-left:18px}
      #gestaoDesempenhoRoot .gestao-evidence{font-size:11px;color:#825207;background:#fff8ec;border-left:3px solid #ff8a00;border-radius:5px;padding:7px 9px;margin:6px 0 8px;line-height:1.4}
      #gestaoDesempenhoRoot label{display:grid;gap:4px;font-size:12px;font-weight:600;min-width:0}
      #gestaoDesempenhoRoot label input,#gestaoDesempenhoRoot label select{width:100%;min-width:0;min-height:42px;border:1px solid #dbe5f1;background:#fff;padding:6px 8px;border-radius:9px;box-sizing:border-box;font:inherit}
      #gestaoDesempenhoRoot label input:focus,#gestaoDesempenhoRoot label select:focus{outline:2px solid #ff8a00;outline-offset:1px}
      </style>
      <div class="unified-panel gestao-workspace">
        <div class="gestao-toolbar">
          <div><strong id="gestaoPeriodoResumo">Comparativo diário</strong><span id="gestaoEquipesResumo">Todas as equipes permitidas</span></div>
          <div class="gestao-actions">
            <button type="button" class="ghost-btn" id="gestaoFiltroTrigger" aria-label="Filtros" title="Filtros">Filtros</button>
          </div>
          <div class="unified-filterbar" id="gestaoFiltros">
            <label>Comparar com<input type="date" id="gestaoComparar" required></label>
            <label>Data analisada<input type="date" id="gestaoDia" required></label>
            <p class="gestao-filter-caption">Compara os dois dias, sem somar o intervalo. Uma data compara com o dia anterior.</p>
            <label>Indicador do ranking<select id="gestaoIndicador">${metrics.map(([key,label])=>`<option value="${key}">${label}</option>`).join("")}</select></label>
            <label>Ordenar por<select id="gestaoOrdem"><option value="desc">Maior valor</option><option value="asc">Menor valor</option></select></label>
            <button type="button" class="primary-btn" id="gestaoConsultar">Aplicar</button>
          </div>
        </div>
        <p class="unified-status" id="gestaoStatus" role="status" aria-live="polite"></p>
        <div id="gestaoResultado"></div>
      </div>`;
    el("gestaoConsultar").addEventListener("click",()=>{
      state.metric=metrics.some(([key])=>key===el("gestaoIndicador").value)?el("gestaoIndicador").value:"vendas";
      state.direction=el("gestaoOrdem").value==="asc"?"asc":"desc";
      load();
    });
    // O DOM original é apenas a fonte dos filtros: nenhuma consulta enquanto
    // a gaveta estiver aberta. A gaveta compartilhada clona os valores e aplica uma vez.
    global.IntegroFilterDrawer?.scan?.();
    return host;
  }
  function reset(){
    state.request++;state.result=null;state.scope="";state.metric="vendas";state.direction="desc";state.equipes=null;state.catalog=[];
    el("gestaoDesempenhoRoot")?.remove();el("gestaoHeader")?.remove();
  }
  function status(message,error=false){
    const node=el("gestaoStatus");if(node){node.textContent=message;node.className="unified-status"+(message?" show "+(error?"err":"info"):"");}
  }
  function filterSnapshot(){
    if(!active()||!state.scope||scope()!==state.scope)return null;
    return {acesso:state.scope,opcoes:state.catalog.map(t=>({id:t.id,nome:t.nome})),ids:state.equipes===null?null:[...state.equipes]};
  }
  function applyTeamDraft(draft){
    const snapshot=filterSnapshot();
    if(!snapshot||draft?.acesso!==snapshot.acesso||!Array.isArray(draft.ids)||!draft.ids.length)return false;
    const valid=new Set(snapshot.opcoes.map(t=>t.id));
    const picked=[...new Set(draft.ids)];
    if(picked.some(id=>!valid.has(id)))return false;
    state.equipes=picked.length===valid.size?null:picked;
    return true;
  }
  const selectedRows=rows=>state.equipes===null?rows:rows.filter(row=>state.equipes.includes(row.id));
  function updateFilterSummary(result,rows){
    const period=el("gestaoPeriodoResumo"),team=el("gestaoEquipesResumo");
    if(period)period.textContent=displayDay(result.dia)+" × "+displayDay(result.compararCom);
    if(team)team.textContent=state.equipes===null?"Todas as equipes permitidas":rows.length+" equipe(s) selecionada(s)";
  }
  function sumMetric(rows,day,key){
    const values=rows.map(t=>t.dias?.[day]?.[key]);
    if(!values.length||!values.every(Number.isSafeInteger))return null;
    const sum=values.reduce((acc,value)=>acc+value,0);
    return Number.isSafeInteger(sum)?sum:null;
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
  const closedDay=(row)=>Number.isSafeInteger(row?.caixas)&&row.caixas>0&&row.caixasFechados===row.caixas;
  const eligible=(row,partial,key)=>!partial&&closedDay(row)&&Number.isSafeInteger(row[key]);
  const compare=(a,b,partial,key)=>eligible(a,partial,key)&&closedDay(b)&&Number.isSafeInteger(b[key]);
  function attention(current,previous,partial){
    if(!previous||!current)return [];
    if(partial)return ["Dia em andamento: compare novamente após o fechamento."];
    if(!current.caixas||!previous.caixas)return ["Confira os caixas das duas datas antes de comparar o desempenho."];
    if(!closedDay(current)||!closedDay(previous))return ["Confira o fechamento ou a situação dos caixas pendentes antes de avaliar o desempenho."];
    if(current.caixas!==previous.caixas)return ["A quantidade de caixas mudou; compare os volumes por caixa e confirme a escala da operação."];
    const notes=[];
    for(const [key,label] of [["vendas","vendas"],["recebido","recebimentos"]]){
      if(Number.isSafeInteger(current[key])&&Number.isSafeInteger(previous[key])&&previous[key]>0&&current[key]<previous[key])
        notes.push(`Menor volume de ${label}; verifique quantidade de caixas e resultado por caixa.`);
    }
    if(Number.isSafeInteger(current.gastos)&&Number.isSafeInteger(previous.gastos)&&current.gastos>previous.gastos)notes.push("Gastos aumentaram; confira a justificativa dos lançamentos.");
    if(Number.isSafeInteger(current.inadimplencia)&&Number.isSafeInteger(previous.inadimplencia)&&current.inadimplencia>previous.inadimplencia)notes.push("Maior valor encaminhado para recuperação; acompanhe a carteira.");
    if(Number.isSafeInteger(current.recuperacao)&&Number.isSafeInteger(previous.recuperacao)&&previous.recuperacao>0&&current.recuperacao<previous.recuperacao)notes.push("Recuperação recebeu menos; confira a agenda dos acordos.");
    if(Number.isSafeInteger(current.recebido)&&Number.isSafeInteger(previous.recebido)&&current.recebido>previous.recebido)notes.push("Recolhido aumentou; identifique práticas de cobrança que funcionaram e compartilhe com a equipe.");
    if(Number.isSafeInteger(current.vendas)&&Number.isSafeInteger(previous.vendas)&&current.vendas>previous.vendas)notes.push("Vendas aumentaram; revise a qualidade da carteira antes de ampliar metas.");
    return notes;
  }
  function render(){
    const container=el("gestaoResultado"),result=state.result;
    if(!container||!result||scope()!==state.scope)return;
    const current=result.dia,ref=result.compararCom,partial=result.hoje===current;
    const rows=[...selectedRows(result.equipes)].sort((a,b)=>{
      const x=a.dias[current],y=b.dias[current],kx=eligible(x,partial,state.metric),ky=eligible(y,partial,state.metric);
      if(kx!==ky)return kx?-1:1;
      return (kx?(state.direction==="asc"?x[state.metric]-y[state.metric]:y[state.metric]-x[state.metric]):0)||a.nome.localeCompare(b.nome,"pt-BR");
    });
    const ranked=rows.filter(t=>eligible(t.dias[current],partial,state.metric)).length;
    const comparable=rows.filter(t=>compare(t.dias[current],t.dias[ref],partial,state.metric)).length;
    updateFilterSummary(result,rows);
    const totalAtual=sumMetric(rows,current,state.metric),totalAnterior=sumMetric(rows,ref,state.metric);
    let rank=0,previousRanking=null,position=0;
    const dayLabel=(r)=>!r||!Number.isSafeInteger(r.caixas)?"Caixas não confirmados":!r.caixas?"Sem caixa registrado":closedDay(r)?r.caixas+" caixa(s) fechado(s)":r.caixas+" caixa(s) · fechamento pendente";
    const trend=(a,b,k)=>compare(a,b,partial,k)?delta(a[k],b[k]):"Não comparável";
    container.innerHTML=`<div class="gestao-resumo"><div><strong>${rows.length}</strong><span>Equipes exibidas</span></div><div><strong>${ranked}</strong><span>Com posição</span></div><div><strong>${comparable}</strong><span>Comparáveis</span></div></div>
    <div class="gestao-context"><strong>${escape(displayDay(current))}</strong> × ${escape(displayDay(ref))}${partial?" · Dia em andamento; sem ranking definitivo.":""}</div>
    <div class="gestao-total"><small>${escape(metrics.find(([key])=>key===state.metric)?.[1]||"")} · total das equipes exibidas</small><strong>${money(totalAtual)}</strong><span>Anterior: ${money(totalAnterior)}</span><span style="text-align:right">${escape(rows.length&&comparable===rows.length?delta(totalAtual,totalAnterior):"Não comparável")}</span></div>
    <details class="gestao-metodo"><summary>Como interpretar os indicadores</summary><p>Valores confirmados no período. Vendas pelo principal, sem dedução de estornos separados. Recolhido de clientes, recolhimentos e retiradas de caixa são distintos. Inadimplência é o valor encaminhado, não o estoque. Recuperação liquida estornos e atribui à equipe original. Ranking por volume entre caixas fechados, não produtividade; dias em andamento, sem caixa ou fechamento não confirmado não recebem posição. A tendência compara somente dias encerrados, com dados confirmados.</p></details>
    ${result.recuperacaoCompleta===false?'<p class="unified-status show info">Recuperações excedem o limite da consulta. Indicador indisponível para evitar valores parciais.</p>':''}
    <div class="gestao-equipes-list">${rows.length?rows.map(team=>{
      const a=team.dias[current],b=team.dias[ref],metric=a?.[state.metric],known=eligible(a,partial,state.metric);
      if(known){position++;if(previousRanking!==metric)rank=position;previousRanking=metric;}
      const notes=attention(a,b,partial),total=a?.caixas,confirmed=closedDay(a)&&!partial;
      return `<article class="gestao-equipe-card">
        <div class="gestao-equipe-head"><div><h3>${escape(team.nome)} ${team.ativa===false?'<small>· Inativa</small>':""}</h3><p>${escape(dayLabel(a))}</p></div><strong class="gestao-ranking">${known?"#"+rank:"Sem posição"}</strong></div>
        <div class="gestao-primary"><small>${escape(metrics.find(([k])=>k===state.metric)?.[1]||"")}</small><strong>${money(metric)}</strong><span>${escape(trend(a,b,state.metric))}</span></div>
        <div class="gestao-ref">Anterior: ${money(b?.[state.metric])} · ${escape(dayLabel(b))}</div>
        ${!partial&&notes.length?`<p class="gestao-evidence">Acompanhar: ${escape(notes[0])}</p>`:""}
        <details class="gestao-expand"><summary>Indicadores e recomendações</summary>
          <div class="gestao-metric-grid">${metrics.map(([k,label])=>`<div class="gestao-metric"><small>${label}</small><strong>${money(a?.[k])}</strong><span>Anterior: ${money(b?.[k])}</span><small>${escape(trend(a,b,k))}</small></div>`).join("")}</div>
          <div class="gestao-metric-grid"><div class="gestao-metric"><small>Vendas por caixa</small><strong>${confirmed&&Number.isSafeInteger(a?.vendas)?money(Math.round(a.vendas/total)):"Não disponível"}</strong></div><div class="gestao-metric"><small>Recolhido por caixa</small><strong>${confirmed&&Number.isSafeInteger(a?.recebido)?money(Math.round(a.recebido/total)):"Não disponível"}</strong></div><div class="gestao-metric"><small>Encaminhados no dia</small><strong>${Number.isSafeInteger(a?.inadimplentes)?a.inadimplentes:"Não disponível"}</strong></div></div>
          <div class="gestao-feedback"><strong>Próximos passos</strong>${notes.length?`<ul>${notes.map(note=>`<li>${escape(note)}</li>`).join("")}</ul>`:'<p>Sem alerta pelos critérios comparáveis. Confirme o contexto antes de avaliar a equipe.</p>'}</div>
        </details>
      </article>`;
    }).join(""):'<p class="unified-empty">Nenhuma equipe selecionada ou disponível no seu escopo. Revise os filtros.</p>'}</div>`;
  }
  async function load(){
    if(!active()||!scope())return;
    const current=scope();if(state.scope&&state.scope!==current)reset();
    if(!mount())return;
    const seq=++state.request;state.scope=current;state.result=null;el("gestaoResultado").textContent="";
    const button=el("gestaoConsultar"),trigger=el("gestaoFiltroTrigger");button.disabled=true;if(trigger)trigger.disabled=true;status("Consultando indicadores no servidor...");
    try{
      const params={__integroRota:"GESTAO_EQUIPE_V27",acao:"CONSULTAR"};
      if(el("gestaoDia").value)params.dia=el("gestaoDia").value;
      if(el("gestaoComparar").value&&el("gestaoComparar").value!==params.dia)params.compararCom=el("gestaoComparar").value;
      // As opções de data única (Hoje/Ontem) deixam a comparação nas mãos do
      // backend; ele continua exigindo e retornando um dia anterior válido.
      const response=await global.firebase.app().functions("southamerica-east1").httpsCallable("transferirResponsabilidadeV27")(params);
      if(seq!==state.request||scope()!==current||!active())return;
      const result=response.data;
      if(!result||!Array.isArray(result.equipes))throw Error("Resposta de indicadores inválida.");
      state.result=result;
      state.catalog=result.equipes.map(t=>({id:String(t.id),nome:String(t.nome)}));
      el("gestaoDia").value=result.dia;el("gestaoDia").max=result.hoje;
      el("gestaoComparar").value=result.compararCom;el("gestaoComparar").max=result.hoje;
      render();status("");
    }catch(e){if(seq===state.request&&scope()===current&&active())status(e?.message||"Não foi possível consultar os indicadores.",true);}
    finally{if(seq===state.request&&button.isConnected){button.disabled=false;if(trigger)trigger.disabled=false;}}
  }
  function update(){if(state.scope&&state.scope!==scope())reset();if(active()&&scope())load();}
  document.addEventListener("integro-tela-alterada",e=>{
    if(e.detail?.tela==="supervisao")update();
    else if(state.scope){state.request++;state.result=null;const host=el("gestaoResultado");if(host)host.textContent="";}
  });
  document.addEventListener("usuario-validado",()=>{reset();if(active())update();});
  global.IntegroGestaoEquipes=Object.freeze({load,render,attention,delta,eligible,compare,filterSnapshot,applyTeamDraft});
})(window);
