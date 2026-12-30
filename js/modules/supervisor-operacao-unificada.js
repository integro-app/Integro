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
      #gestaoDesempenhoRoot{min-width:0;color:#13263E}
      #gestaoDesempenhoRoot .gestao-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-items:end}
      #gestaoDesempenhoRoot #gestaoConsultar{grid-column:1/-1;min-height:42px}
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
      #gestaoDesempenhoRoot label{display:grid;gap:4px;font-size:12px;font-weight:600;min-width:0}
      #gestaoDesempenhoRoot label input,#gestaoDesempenhoRoot label select{width:100%;min-width:0;min-height:42px;border:1px solid #dbe5f1;background:#fff;padding:6px 8px;border-radius:9px;box-sizing:border-box;font:inherit}
      #gestaoDesempenhoRoot label input:focus,#gestaoDesempenhoRoot label select:focus{outline:2px solid #ff8a00;outline-offset:1px}
      @media(min-width:850px){#gestaoDesempenhoRoot .gestao-controls{grid-template-columns:repeat(4,minmax(0,1fr))}#gestaoDesempenhoRoot #gestaoConsultar{grid-column:auto;grid-row:2;grid-column:1/-1}}
      </style><header class="unified-profile-head"><div><h2>Gestão de Equipes</h2><p>Desempenho e comparativo por dia operacional</p></div></header>
      <div class="unified-panel" data-ig-native-query>
        <div class="gestao-controls">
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
    const rows=[...result.equipes].sort((a,b)=>{
      const x=a.dias[current],y=b.dias[current],kx=eligible(x,partial,state.metric),ky=eligible(y,partial,state.metric);
      if(kx!==ky)return kx?-1:1;
      return (kx?(state.direction==="asc"?x[state.metric]-y[state.metric]:y[state.metric]-x[state.metric]):0)||a.nome.localeCompare(b.nome,"pt-BR");
    });
    const ranked=rows.filter(t=>eligible(t.dias[current],partial,state.metric)).length;
    const comparable=rows.filter(t=>compare(t.dias[current],t.dias[ref],partial,state.metric)).length;
    let rank=0,previousRanking=null,position=0;
    const dayLabel=(r)=>!r||!Number.isSafeInteger(r.caixas)?"Caixas não confirmados":!r.caixas?"Sem caixa registrado":closedDay(r)?r.caixas+" caixa(s) fechado(s)":r.caixas+" caixa(s) · fechamento pendente";
    const trend=(a,b,k)=>compare(a,b,partial,k)?delta(a[k],b[k]):"Não comparável";
    container.innerHTML=`<div class="gestao-resumo"><div><strong>${rows.length}</strong><span>Equipes no escopo</span></div><div><strong>${ranked}</strong><span>Com posição</span></div><div><strong>${comparable}</strong><span>Comparáveis</span></div></div>
    <div class="gestao-context"><strong>${escape(displayDay(current))}</strong> × ${escape(displayDay(ref))}${partial?" · Dia em andamento; sem ranking definitivo.":""}</div>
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
        <details class="gestao-expand"><summary>Indicadores e recomendações</summary>
          <div class="gestao-metric-grid">${metrics.map(([k,label])=>`<div class="gestao-metric"><small>${label}</small><strong>${money(a?.[k])}</strong><span>Anterior: ${money(b?.[k])}</span><small>${escape(trend(a,b,k))}</small></div>`).join("")}</div>
          <div class="gestao-metric-grid"><div class="gestao-metric"><small>Vendas por caixa</small><strong>${confirmed&&Number.isSafeInteger(a?.vendas)?money(Math.round(a.vendas/total)):"Não disponível"}</strong></div><div class="gestao-metric"><small>Recolhido por caixa</small><strong>${confirmed&&Number.isSafeInteger(a?.recebido)?money(Math.round(a.recebido/total)):"Não disponível"}</strong></div><div class="gestao-metric"><small>Encaminhados no dia</small><strong>${Number.isSafeInteger(a?.inadimplentes)?a.inadimplentes:"Não disponível"}</strong></div></div>
          <div class="gestao-feedback"><strong>Próximos passos</strong>${notes.length?`<ul>${notes.map(note=>`<li>${escape(note)}</li>`).join("")}</ul>`:'<p>Sem alerta pelos critérios comparáveis. Confirme o contexto antes de avaliar a equipe.</p>'}</div>
        </details>
      </article>`;
    }).join(""):'<p class="unified-empty">Nenhuma equipe disponível no seu escopo.</p>'}</div>`;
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
  global.IntegroGestaoEquipes=Object.freeze({load,render,attention,delta,eligible,compare});
})(window);

/* Metas operacionais: leitura sob demanda, separada do consolidado financeiro. */
(function(global){
  "use strict";
  const el=id=>document.getElementById(id);
  const escape=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  const metrics={vendas:"Vendas",recolhido:"Recolhido",recuperacao:"Recuperação de crédito",gastos:"Gastos (teto)"};
  const cadences={DIARIA:"Diária",SEMANAL:"Semanal (seg. a dom.)",MENSAL:"Mensal",PERSONALIZADA:"Personalizada"};
  const states={AGENDADA:"Agendada",SEM_CONFIRMACAO:"Sem confirmação",ATINGIDA:"Meta atingida",EM_ANDAMENTO:"Em andamento",NAO_ATINGIDA:"Meta não atingida",DENTRO_DO_LIMITE:"Dentro do limite",LIMITE_RESPEITADO:"Limite respeitado",LIMITE_EXCEDIDO:"Limite excedido"};
  const cash=n=>Number.isSafeInteger(n)?new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n/100):"—";
  const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const labelDate=d=>String(d||"").split("-").reverse().join("/");
  const scope=()=>{
    const u=global.State?.getUsuario?.(),a=global.firebase?.auth?.().currentUser;
    const role=global.IntegroAcesso?.acessoUsuario?.(u)?.perfil||global.IntegroModuloUtils?.access?.().perfil;
    return u&&a?.uid&&u.clientePlataformaId&&["master_local","gerente","supervisor"].includes(role)?JSON.stringify([a.uid,u.clientePlataformaId,role,u.equipeId,u.equipesIds,u.equipeIds]):"";
  };
  const canEdit=()=>{
    const u=global.State?.getUsuario?.(),role=global.IntegroAcesso?.acessoUsuario?.(u)?.perfil||global.IntegroModuloUtils?.access?.().perfil;
    return role==="master_local"||(role==="gerente"&&u.usarPermissoesPersonalizadas===true&&u.permissoesUsuario?.equipe?.configurar_metas===true);
  };
  const call=(acao,args={})=>global.firebase.app().functions("southamerica-east1").httpsCallable("transferirResponsabilidadeV27")({__integroRota:"GESTAO_EQUIPE_V27",acao,...args}).then(r=>r.data);
  const S={scope:"",seq:0,targets:0,dseq:0,goals:[],teams:[],edit:null,dashboardKey:"",timer:null};
  const isManagement=()=>el("supervisao")?.classList.contains("active")===true;
  const isDashboard=()=>el("dashboard")?.classList.contains("active")===true&&el("dashboard")?.dataset.dashboardView==="equipe";
  const valid=(seq,key,kind)=>scope()===key&&S.scope===key&&(kind==="dashboard"?seq===S.dseq&&isDashboard():seq===S.seq&&isManagement());
  const options=(obj)=>Object.entries(obj).map(([k,v])=>'<option value="'+escape(k)+'">'+escape(v)+'</option>').join("");
  const display=(g,editing)=>'<article class="ig-goal-row"><div class="ig-goal-top"><div><small>'+escape(g.equipeNome)+(g.vendedorNome?" · "+escape(g.vendedorNome):" · Equipe")+'</small><strong>'+escape(metrics[g.indicador]||g.indicador)+'</strong></div><span class="ig-goal-status">'+escape(states[g.situacao]||cadences[g.cadencia]||"")+'</span></div><small>'+escape(labelDate(g.inicio))+' a '+escape(labelDate(g.fim))+' · '+escape(cadences[g.cadencia])+'</small><div class="ig-goal-values"><div><small>Meta'+(g.indicador==="gastos"?" (teto)":"")+'</small><strong>'+cash(g.valorCentavos)+'</strong></div>'+'<div><small>Realizado</small><strong>'+cash(g.realizadoCentavos)+'</strong></div><div><small>Percentual</small><strong>'+(Number.isFinite(g.percentual)?g.percentual.toLocaleString("pt-BR",{maximumFractionDigits:1})+"%":"—")+'</strong></div>'+'</div>'+(Number.isFinite(g.percentual)?'<progress max="100" value="'+Math.min(100,g.percentual)+'"></progress>':'')+(editing?'<button type="button" class="ghost-btn" data-goal-edit="'+escape(g.id)+'" data-goal-equipe="'+escape(g.equipeId)+'">Editar meta</button>':'')+'</article>';
  function stylesheet(){
    if(el("igGoalStyles"))return;
    const style=document.createElement("style");style.id="igGoalStyles";style.textContent="#igGoalsManage,#igGoalsDashboard{min-width:0;margin:12px 0;color:#11233d}#igGoalsDashboard>summary{cursor:pointer;font-weight:750;padding:12px 0}#igGoalsDashboard>summary::marker{color:#ff8a00}.ig-goal-row{display:grid;gap:8px;border:1px solid #dbe5f1;border-left:3px solid #ff8a00;border-radius:12px;padding:12px;margin:8px 0;background:#fff;min-width:0}.ig-goal-top,.ig-goal-values{display:flex;gap:8px;justify-content:space-between;align-items:start;flex-wrap:wrap}.ig-goal-top>div,.ig-goal-values>div{display:grid;gap:4px;min-width:0}.ig-goal-status{font-size:12px;color:#334d6b;font-weight:650}.ig-goal-row small,.ig-goal-caption{font-size:12px;color:#526781}.ig-goal-values strong{font-size:1.1rem;font-variant-numeric:tabular-nums}.ig-goal-row progress{width:100%;accent-color:#11233d;height:8px}.ig-goal-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end;gap:8px;margin:8px 0}.ig-goal-controls label{display:grid;gap:4px;min-width:0;font-size:12px;font-weight:600}.ig-goal-controls :is(input,select){width:100%;min-width:0;box-sizing:border-box;border:1px solid #dbe5f1;border-radius:9px;padding:9px;background:#fff;color:#11233d;font:inherit;min-height:42px}.ig-goal-full{grid-column:1/-1}.ig-goal-actions{display:flex;gap:8px;flex-wrap:wrap}.ig-goal-tab-active{background:#11233d!important;color:white!important}.ig-goal-hide{display:none!important}@media(min-width:768px){.ig-goal-controls{grid-template-columns:repeat(4,minmax(0,1fr))}}";document.head.appendChild(style);
  }
  function reset(){
    S.seq++;S.dseq++;S.targets++;S.scope="";S.goals=[];S.teams=[];S.edit=null;S.dashboardKey="";
    clearTimeout(S.timer);el("gestaoDesempenhoRoot")?.classList.remove("ig-goal-hide");el("igGoalTabs")?.remove();el("igGoalsManage")?.remove();el("igGoalsDashboard")?.remove();
  }
  function ensureScope(){
    const key=scope();if(key!==S.scope){reset();S.scope=key;}return key;
  }
  const notify=(msg,error=false)=>{const n=el("igGoalMessage");if(n){n.textContent=msg;n.className="unified-status"+(msg?" show "+(error?"err":"info"):"");}};
  function selectTab(metas){
    const perf=el("gestaoDesempenhoRoot"),panel=el("igGoalsManage");if(!perf||!panel)return;
    perf.classList.toggle("ig-goal-hide",metas);panel.hidden=!metas;
    for(const b of el("igGoalTabs").querySelectorAll("button")){const on=(b.dataset.metaTab==="metas")===metas;b.classList.toggle("ig-goal-tab-active",on);b.setAttribute("aria-selected",String(on));}
    if(metas)loadManage();else ++S.seq;
  }
  function mountManage(){
    const perf=el("gestaoDesempenhoRoot");if(!perf||el("igGoalsManage"))return;
    stylesheet();
    const nav=document.createElement("nav");nav.id="igGoalTabs";nav.className="unified-profile-tabs";nav.setAttribute("role","tablist");
    nav.innerHTML='<button type="button" class="unified-profile-tab ig-goal-tab-active" data-meta-tab="performance" role="tab" aria-selected="true">Desempenho</button><button type="button" class="unified-profile-tab" data-meta-tab="metas" role="tab" aria-selected="false">Metas</button>';
    perf.before(nav);
    const panel=document.createElement("section");panel.id="igGoalsManage";panel.className="unified-profile-module";panel.hidden=true;
    perf.after(panel);
    panel.innerHTML='<header class="unified-profile-head"><h2>Metas operacionais</h2></header><div class="ig-goal-controls"><label>De<input type="date" id="igGoalFrom" value="'+today()+'"></label><label>Até<input type="date" id="igGoalTo" value="'+today()+'"></label><button type="button" class="primary-btn" id="igGoalConsult">Consultar</button><button type="button" class="ghost-btn" id="igGoalNew" hidden>Nova meta</button></div><p id="igGoalMessage" role="status" class="unified-status"></p><div id="igGoalForm" hidden></div><div id="igGoalList"></div>';
    nav.addEventListener("click",e=>{const b=e.target.closest("[data-meta-tab]");if(b)selectTab(b.dataset.metaTab==="metas");});
    el("igGoalConsult").addEventListener("click",loadManage);
    el("igGoalNew").addEventListener("click",()=>openForm(null));
    el("igGoalList").addEventListener("click",e=>{const b=e.target.closest("[data-goal-edit]");if(b&&canEdit())openForm(S.goals.find(g=>g.id===b.dataset.goalEdit&&g.equipeId===b.dataset.goalEquipe));});
  }
  async function loadManage(){
    const key=ensureScope(),seq=++S.seq;if(!key||!isManagement()||el("igGoalsManage")?.hidden)return;
    el("igGoalList").replaceChildren();el("igGoalNew").hidden=true;closeForm();notify("Consultando metas…");
    try{
      const r=await call("METAS_PROGRESSO",{inicio:el("igGoalFrom").value,fim:el("igGoalTo").value});
      if(!valid(seq,key,"management"))return;
      S.teams=r.equipes;S.goals=r.metas;const edit=r.podeEditar&&canEdit();
      el("igGoalNew").hidden=!edit;
      el("igGoalList").innerHTML=S.goals.length?S.goals.map(g=>display(g,edit)).join(""):'<p class="unified-empty">Nenhuma meta vigente no período.</p>';
      notify("");
    }catch(e){if(valid(seq,key,"management"))notify(e.message||"Não foi possível consultar metas.",true);}
  }
  function closeForm(){S.targets++;S.edit=null;const box=el("igGoalForm");if(box){box.hidden=true;box.replaceChildren();}}
  async function sellers(selected=""){
    const key=S.scope,seq=++S.targets,t=el("igGoalTeam")?.value,select=el("igGoalSeller");
    if(!t||!select)return;
    select.disabled=true;el("igGoalSave").disabled=true;
    try{
      const r=await call("METAS_ALVOS",{equipeId:t});if(seq!==S.targets||scope()!==key||!select.isConnected||!isManagement())return;
      select.innerHTML='<option value="">Equipe inteira</option>'+r.vendedores.map(v=>'<option value="'+escape(v.id)+'">'+escape(v.nome)+'</option>').join("");
      if(selected&&!r.vendedores.some(v=>v.id===selected)){notify("Vendedor da meta não está mais disponível na equipe. Desative a meta e configure uma nova.",true);return;}
      select.value=selected;select.disabled=false;el("igGoalSave").disabled=false;
    }catch(e){if(seq===S.targets&&scope()===key)notify(e.message||"Não foi possível carregar vendedores.",true);}
  }
  function alignPeriod(){
    const a=el("igGoalStart"),b=el("igGoalEnd"),cad=el("igGoalCadence").value;
    b.readOnly=cad!=="PERSONALIZADA";if(!a.value)return;
    if(cad==="DIARIA")b.value=a.value;
    else if(cad==="SEMANAL"){
      const d=new Date(a.value+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));a.value=d.toISOString().slice(0,10);d.setUTCDate(d.getUTCDate()+6);b.value=d.toISOString().slice(0,10);
    }else if(cad==="MENSAL"){
      const d=new Date(a.value+"T00:00:00Z");d.setUTCDate(1);a.value=d.toISOString().slice(0,10);d.setUTCMonth(d.getUTCMonth()+1,0);b.value=d.toISOString().slice(0,10);
    }
  }
  function openForm(g){
    if(!canEdit()||!S.teams.length)return;
    closeForm();S.edit=g||null;
    const box=el("igGoalForm");box.hidden=false;
    box.innerHTML='<form id="igGoalEditor"><h3>'+ (g?"Editar meta":"Nova meta")+'</h3><div class="ig-goal-controls"><label>Equipe<select id="igGoalTeam" '+(g?"disabled":"")+'>'+S.teams.map(t=>'<option value="'+escape(t.id)+'">'+escape(t.nome)+'</option>').join("")+'</select></label><label>Meta de<select id="igGoalSeller" disabled><option>Consultando…</option></select></label><label>Indicador<select id="igGoalMetric">'+options(metrics)+'</select></label><label>Frequência<select id="igGoalCadence">'+options(cadences)+'</select></label><label>Início<input required type="date" id="igGoalStart" value="'+escape(g?.inicio||today())+'"></label><label>Fim<input required type="date" id="igGoalEnd" value="'+escape(g?.fim||today())+'"></label><label class="ig-goal-full">Valor da meta (R$)<input required id="igGoalValue" type="text" inputmode="decimal" placeholder="0,00" value="'+(g?escape((g.valorCentavos/100).toFixed(2).replace(".",",")):"")+'"></label></div><div class="ig-goal-actions"><button type="button" class="ghost-btn" id="igGoalCancel">Cancelar</button>'+(g?'<button type="button" class="ghost-btn" id="igGoalDisable">Desativar meta</button>':'')+'<button class="primary-btn" id="igGoalSave" type="submit" disabled>Salvar meta</button></div><div id="igGoalConfirm"></div></form>';
    if(g){el("igGoalTeam").value=g.equipeId;el("igGoalMetric").value=g.indicador;el("igGoalCadence").value=g.cadencia;}
    alignPeriod();sellers(g?.vendedorAuthUid);
    el("igGoalTeam").addEventListener("change",()=>sellers());
    el("igGoalCadence").addEventListener("change",alignPeriod);el("igGoalStart").addEventListener("change",alignPeriod);
    el("igGoalCancel").addEventListener("click",closeForm);
    let packet=null,operation=null;
    const requestId=()=>global.crypto?.randomUUID?.()||"meta_"+Date.now()+"_"+Math.random().toString(36).slice(2);
    async function submit(acao,params){
      const key=ensureScope(),seq=S.seq;if(!key)return;
      const button=el("igGoalSave"),editor=el("igGoalEditor");
      // Repetir o mesmo pedido somente se seu conteúdo não tiver mudado.
      const signature=JSON.stringify([acao,params]);
      if(!packet||operation!==signature){packet={...params,pedidoId:requestId()};operation=signature;}
      button.disabled=true;notify("Salvando meta…");
      editor.querySelectorAll("button").forEach(b=>b.disabled=true);
      try{
        await call(acao,packet);
        if(!valid(seq,key,"management")||!editor.isConnected)return;
        closeForm();await loadManage();
      }catch(e){if(valid(seq,key,"management")&&editor.isConnected){notify(e.message||"Não foi possível salvar a meta.",true);editor.querySelectorAll("button").forEach(b=>b.disabled=false);}}
    }
    el("igGoalEditor").addEventListener("submit",e=>{
      e.preventDefault();const raw=el("igGoalValue").value.trim(),parsed=/^\d+(?:[,.]\d{1,2})?$/.test(raw)?Math.round(Number(raw.replace(",","."))*100):NaN;
      if(!Number.isSafeInteger(parsed)||parsed<=0){notify("Informe um valor acima de zero (ex.: 1200,00).",true);return;}
      submit("METAS_SALVAR",{equipeId:el("igGoalTeam").value,vendedorAuthUid:el("igGoalSeller").value,indicador:el("igGoalMetric").value,cadencia:el("igGoalCadence").value,inicio:el("igGoalStart").value,fim:el("igGoalEnd").value,valorCentavos:parsed,...(g?{metaId:g.id,versao:g.versao}:{})});
    });
    el("igGoalDisable")?.addEventListener("click",()=>{
      el("igGoalConfirm").innerHTML='<p>Desativar esta meta? O histórico será preservado.</p><div class="ig-goal-actions"><button type="button" class="ghost-btn" id="igGoalNo">Não</button><button type="button" class="primary-btn" id="igGoalYes">Sim</button></div>';
      el("igGoalNo").addEventListener("click",()=>el("igGoalConfirm").replaceChildren());
      el("igGoalYes").addEventListener("click",()=>submit("METAS_DESATIVAR",{equipeId:g.equipeId,metaId:g.id,versao:g.versao}));
    });
    box.scrollIntoView?.({block:"nearest"});
  }
  function mountDashboard(){
    const details=el("dashboardEquipesDetalhes");if(!details||el("igGoalsDashboard"))return;
    stylesheet();
    const panel=document.createElement("details");panel.id="igGoalsDashboard";
    panel.innerHTML='<summary>Acompanhamento de metas</summary><p class="ig-goal-caption">As metas exibidas correspondem ao período selecionado. Realizado acumulado desde o início da meta até a data final selecionada, limitado a hoje e ao vencimento.</p><button class="ghost-btn" type="button" id="igGoalDashReload">Atualizar metas</button><p id="igGoalDashStatus" role="status"></p><div id="igGoalDashRows"></div>';
    details.after(panel);panel.addEventListener("toggle",()=>{if(panel.open)loadDashboard();else{S.dseq++;S.dashboardKey="";}});
    el("igGoalDashReload").addEventListener("click",()=>{S.dashboardKey="";loadDashboard();});
  }
  async function loadDashboard(){
    const key=ensureScope(),panel=el("igGoalsDashboard");if(!key||!panel?.open||!isDashboard())return;
    const opts=el("dashboardEquipesOpcoes"),available=[...(opts?.querySelectorAll("[data-dashboard-equipe-id]")||[])];
    const ids=available.filter(n=>n.checked).map(n=>n.dataset.dashboardEquipeId);
    const host=el("igGoalDashRows"),status=el("igGoalDashStatus");
    if(!available.length||!ids.length){S.dseq++;S.dashboardKey="";host.replaceChildren();status.textContent=available.length?"Selecione pelo menos uma equipe.":"Aguardando equipes confirmadas.";return;}
    const inicio=el("dashboardDataInicio")?.value||today(),fim=el("dashboardDataFim")?.value||inicio;
    const cacheKey=JSON.stringify([key,inicio,fim,[...ids].sort()]);
    if(cacheKey===S.dashboardKey)return;S.dashboardKey=cacheKey;
    const seq=++S.dseq;host.replaceChildren();status.textContent="Consultando metas…";
    try{
      const r=await call("METAS_PROGRESSO",{inicio,fim,equipesIds:ids});
      if(!valid(seq,key,"dashboard")||!panel.open)return;
      host.innerHTML=r.metas.length?r.metas.map(g=>display(g,false)).join(""):'<p class="unified-empty">Nenhuma meta configurada para essas equipes no período.</p>';status.textContent="";
    }catch(e){if(valid(seq,key,"dashboard")){status.textContent=e.message||"Não foi possível consultar metas.";S.dashboardKey="";}}
  }
  function sync(){
    if(!ensureScope())return;
    if(isManagement())mountManage();else if(el("igGoalsManage")&&!el("igGoalsManage").hidden){++S.seq;closeForm();selectTab(false);}
    if(isDashboard()){mountDashboard();if(el("igGoalsDashboard")?.open)loadDashboard();}
    else if(el("igGoalsDashboard")){el("igGoalsDashboard").remove();S.dseq++;S.dashboardKey="";}
  }
  function schedule(){clearTimeout(S.timer);S.timer=setTimeout(sync,80);}
  document.addEventListener("integro-tela-alterada",schedule);
  document.addEventListener("usuario-validado",()=>{reset();schedule();});
  document.addEventListener("change",e=>{if(e.target?.matches?.("#dashboardDataInicio,#dashboardDataFim,[data-dashboard-equipe-id]"))schedule();});
  document.addEventListener("click",e=>{if(e.target?.closest?.("[data-dashboard-view],[data-equipes-todas],#dashboard .dashboard-period-field,#dashboard .dashboard-period-toolbar"))schedule();});
  document.addEventListener("DOMContentLoaded",()=>{schedule();if(global.firebase?.auth)global.firebase.auth().onAuthStateChanged?.(()=>{if(scope()!==S.scope)reset();schedule();});});
  // As datas predefinidas e filtros substituem o conteúdo do dashboard sem
  // disparar evento change. Observe apenas o painel e as opções, não os dados.
  if(typeof MutationObserver==="function"){
    const attach=()=>{const panel=el("dashboard"),opts=el("dashboardEquipesOpcoes");if(panel){const observer=new MutationObserver(schedule);observer.observe(panel,{attributes:true,attributeFilter:["data-dashboard-view","class"]});if(opts)observer.observe(opts,{childList:true});}};
    document.addEventListener("DOMContentLoaded",attach);
  }
})(window);
