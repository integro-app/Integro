(function (global) {
  "use strict";
  const U = () => global.IntegroModuloUtils;
  const state = { mounted:false, tab:"logs", data:{ logs:[], usuarios:[], financeiro:[], caixas:[], vendas:[], indicacoes:[], aprovacoes:[] }, search:"", type:"", start:"", end:"", page:1, pageSize:100, loading:null, lastLoadedAt:0, scope:"", generation:0, ready:false };
  const collections = { logs:"logs", usuarios:"usuarios", financeiro:"lancamentos_financeiros", caixas:"caixas", vendas:"vendas", indicacoes:"indicacoes" };
  const titles = { logs:"Logs e eventos", usuarios:"Usuários", financeiro:"Ledger financeiro", caixas:"Caixas", vendas:"Vendas", indicacoes:"Leads e indicações",aprovacoes:"Aprovações" };

  function root(){ return document.getElementById("auditoriaUnificadaRoot"); }
  function canView(){ const a=U().access(); return a.perfil === "master_local" || U().can("logs.ver") || U().can("auditoria.ver"); }
  function context(){return JSON.stringify([U().tenant(),U().access().authUid,U().access().perfil]);}
  function ensureContext(){
    const scope=context(), allowed=canView();
    if(state.scope!==scope || (!allowed && state.ready)){
      state.scope=scope;state.generation++;state.ready=false;state.loading=null;state.lastLoadedAt=0;
      state.search="";state.type="";state.approvalStatus="";state.page=1;
      Object.keys(titles).forEach(key=>{state.data[key]=[];});
      ["audSearch","audType","audApprovalStatus"].forEach(id=>{const node=document.getElementById(id);if(node)node.value="";});
      ["audKpiLogs","audKpiUsuarios","audKpiFinanceiro","audKpiCaixas"].forEach(id=>{const node=document.getElementById(id);if(node)node.textContent="—";});
      const content=document.getElementById("audContent");if(content)content.innerHTML="";
    }
    return allowed;
  }
  function mount(){
    const host=root(); if(!host || state.mounted) return Boolean(host);
    host.innerHTML=`<div class="unified-profile-module integro-shared-module" data-somente-leitura>
      <header class="unified-profile-head integro-shared-header"><div><h2>Auditoria</h2></div><div class="unified-profile-actions integro-shared-actions"><button class="ghost-btn" type="button" onclick="IntegroAuditoriaUnificada.load(true)"><span class="material-symbols-rounded">refresh</span>Atualizar</button><button class="primary-btn" type="button" onclick="IntegroAuditoriaUnificada.exportCsv()"><span class="material-symbols-rounded">download</span>Exportar CSV</button></div></header>
      <nav class="unified-profile-tabs integro-shared-nav" aria-label="Áreas de auditoria">${Object.keys(titles).map((id,index)=>`<button class="unified-profile-tab${index===0?" active":""}" data-aud-tab="${id}" type="button" onclick="IntegroAuditoriaUnificada.openTab('${id}')"><span class="material-symbols-rounded">${({logs:"policy",usuarios:"groups",financeiro:"receipt_long",caixas:"point_of_sale",vendas:"shopping_cart",indicacoes:"campaign",aprovacoes:"task_alt"})[id]}</span>${titles[id]}</button>`).join("")}</nav>
      <div class="unified-readonly-banner"><span class="material-symbols-rounded">visibility</span>Este módulo é somente leitura. Nenhuma ação operacional é executada aqui.</div>
      <div id="audStatus" class="unified-status"></div>
      <div class="unified-kpi-grid"><div class="unified-kpi"><small>Logs</small><strong id="audKpiLogs">0</strong><span>Eventos rastreados</span></div><div class="unified-kpi"><small>Usuários</small><strong id="audKpiUsuarios">0</strong><span>Cadastros do tenant</span></div><div class="unified-kpi"><small>Ledger</small><strong id="audKpiFinanceiro">0</strong><span>Lançamentos oficiais</span></div><div class="unified-kpi"><small>Caixas</small><strong id="audKpiCaixas">0</strong><span>Ciclos operacionais</span></div></div>
      <div class="unified-panel"><div class="unified-panel-head"><div><h3 id="audTitle">Logs e eventos</h3><p>Use os filtros para localizar um registro.</p></div></div><div class="unified-filterbar is-wide"><input id="audSearch" type="search" placeholder="Buscar em todos os campos" oninput="IntegroAuditoriaUnificada.readFilters()"><select id="audType" onchange="IntegroAuditoriaUnificada.readFilters()"><option value="">Todos os tipos</option></select><select id="audApprovalStatus" aria-label="Resultado da solicitação" onchange="IntegroAuditoriaUnificada.readFilters()" hidden><option value="">Todas as decisões</option><option value="APROVADA">Aprovadas</option><option value="RECUSADA">Recusadas</option></select><input id="audStart" type="date" aria-label="Data inicial"><input id="audEnd" type="date" aria-label="Data final"><button class="primary-btn" type="button" onclick="IntegroAuditoriaUnificada.load()">Buscar</button></div><div id="audContent" style="margin-top:14px"></div></div>
    </div>`;
    state.mounted=true; return true;
  }
  function status(message="",type="info"){ const el=document.getElementById("audStatus"); if(!el)return; el.textContent=message; el.className=`unified-status${message?` show ${type}`:""}`; }
  async function load(force=false){
    if(!mount()||!ensureContext())return false;
    state.start=document.getElementById("audStart")?.value??"";
    state.end=document.getElementById("audEnd")?.value??"";
    if(state.loading)return state.loading;
    if(!force&&state.ready&&state.lastLoadedAt&&Date.now()-state.lastLoadedAt<30000){render();return true;}
    status("Carregando registros de auditoria...");
    const tenant=U().tenant(),scope=state.scope,generation=state.generation;
    state.ready=false;
    state.loading=(async()=>{
      try{
        const results=await Promise.all(Object.entries(collections).map(async([key,name])=>[key,await U().queryTenant(name,{paginate:true,pageSize:key==="logs"?500:300,tenantId:tenant})]));
        if(scope!==context()||generation!==state.generation||!canView())return false;
        results.forEach(([key,list])=>{state.data[key]=list;});
        state.data.aprovacoes=approvalHistory(state.data.logs,state.data.usuarios,state.data.financeiro);
        document.getElementById("audKpiLogs").textContent=state.data.logs.length;
        document.getElementById("audKpiUsuarios").textContent=state.data.usuarios.length;
        document.getElementById("audKpiFinanceiro").textContent=state.data.financeiro.length;
        document.getElementById("audKpiCaixas").textContent=state.data.caixas.length;
        state.ready=true;state.lastLoadedAt=Date.now();
        status("");render();return true;
      }catch(error){
        if(scope!==context()||generation!==state.generation)return false;
        console.error("ERRO_AUDITORIA_UNIFICADA",error);
        status(error.message||"Não foi possível carregar a auditoria.","err");
        return false;
      }finally{if(scope===state.scope&&generation===state.generation)state.loading=null;}
    })();
    return state.loading;
  }
  // Histórico derivado somente dos eventos de decisão efetivamente auditados.
  // A consulta já é restrita ao tenant autenticado e paginada; não libera escrita.
  function approvalHistory(logs,users,ledger){
    const decisions={
      OPERACAO_APROVADA_EXECUTADA:"APROVADA",OPERACAO_RECUSADA:"RECUSADA",
      SOLICITACAO_FINANCEIRA_LANCADA:"APROVADA",SOLICITACAO_FINANCEIRA_RECUSADA:"RECUSADA",
      VENDA_COM_SALDO_ATIVO_APROVADA:"APROVADA",VENDA_COM_SALDO_ATIVO_REJEITADA:"RECUSADA",
      VENDA_POS_RECUPERACAO_APROVADA:"APROVADA",VENDA_POS_RECUPERACAO_REJEITADA:"RECUSADA"
    };
    const people=new Map();for(const user of users||[])for(const id of [user.id,user.authUid,user.uid,user.usuarioId])if(id)people.set(String(id),user.nome||user.nomeCompleto||user.email||"");
    const movements=new Map((ledger||[]).map(item=>[String(item.id||item.lancamentoId),item]));
    return (logs||[]).filter(log=>Object.hasOwn(decisions,log.tipoAcao)).map(log=>{
      const movement=movements.get(String(log.lancamentoId||"")),approver=String(log.usuarioAuthUid||log.usuarioId||"");
      const operation=log.tipoOperacao||log.tipoLancamento||log.tipoSolicitacao||(log.tipoAcao.startsWith("VENDA_")?"VENDA":"Movimentação");
      const request=log.solicitacaoId||movement?.solicitacaoId||movement?.metadados?.solicitacaoId||"";
      return {...log,tipoAcaoOriginal:log.tipoAcao,tipoAcao:operation,status:decisions[log.tipoAcao],
        origem:request||log.lancamentoId||log.id,solicitacaoId:request,usuarioNome:log.usuarioNome||people.get(approver)||approver||"Não registrado",valorCentavos:log.valorCentavos??log.valorEmprestadoCentavos??null};
    }).sort((a,b)=>U().timestamp(b.criadoEm||b.criadoEmTexto).localeCompare(U().timestamp(a.criadoEm||a.criadoEmTexto)));
  }
  function itemType(item){return item.tipoLancamento||item.tipoAcao||item.tipo||item.acao||item.cargoChave||item.statusIndicacao||item.status||"-";}
  function itemStatus(item){return item.statusLancamento||item.statusIndicacao||item.status||item.natureza||"-";}
  const auditDaySP = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
  const auditLabelSP = new Intl.DateTimeFormat("pt-BR", {timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"medium"});
  const auditLabelCivil = new Intl.DateTimeFormat("pt-BR", {timeZone:"UTC",dateStyle:"short",timeStyle:"medium"});
  function auditDate(item){
    const candidates=[item.dataOperacional,item.data,item.dataHora,item.criadoEmTexto,item.createdAt,item.criadoEm,item.atualizadoEm,item.atualizadoEmTexto];
    for(const value of candidates){
      if(!value)continue;
      const raw=typeof value==="string"?value.trim():"";
      // Datas sem fuso são registros civis. Não interprete no fuso do aparelho.
      const civil=raw.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?$/);
      const local=civil?civil[1]+"T"+(civil[2]||"12:00:00"):/^\d{2}\/\d{2}\/\d{4}/.test(raw)?U().timestamp(raw):"";
      const date=new Date(local?local+"Z":U().timestamp(value));
      if(Number.isNaN(date.getTime()))continue;
      if(local)return {day:local.slice(0,10),label:auditLabelCivil.format(date)};
      const parts=Object.fromEntries(auditDaySP.formatToParts(date).map(({type,value})=>[type,value]));
      return {day:`${parts.year}-${parts.month}-${parts.day}`,label:auditLabelSP.format(date)};
    }
    return {day:"",label:""};
  }
  function filtered(){ const term=U().key(state.search); return (state.data[state.tab]||[]).filter(item=>{const date=state.start||state.end?auditDate(item).day:"";if((state.start||state.end)&&!date)return false;if(state.start&&date<state.start)return false;if(state.end&&date>state.end)return false;if(state.type&&String(itemType(item))!==String(state.type))return false;if(state.tab==="aprovacoes"&&state.approvalStatus&&item.status!==state.approvalStatus)return false;if(term&&!U().key(JSON.stringify(item)).includes(term))return false;return true;}); }
  function populateTypes(){const select=document.getElementById("audType");if(!select)return;const current=state.type;const types=[...new Set((state.data[state.tab]||[]).map(itemType).filter(v=>v&&v!=="-"))].sort();select.innerHTML='<option value="">Todos os tipos</option>'+types.map(v=>`<option value="${U().esc(v)}"${String(v)===String(current)?" selected":""}>${U().esc(v)}</option>`).join("");}
  function render(){
    if(!ensureContext())return;
    // Exibe a aba escolhida imediatamente, mesmo durante consulta assíncrona.
    const titulo=document.getElementById("audTitle");if(titulo)titulo.textContent=titles[state.tab];
    if(!state.ready){const host=document.getElementById("audContent");if(host)host.innerHTML='<div class="unified-empty" role="status">Atualize a consulta para visualizar os registros.</div>';return;}
    populateTypes(); const all=filtered(); const host=document.getElementById("audContent"); if(!host)return;
    if(!all.length){host.innerHTML='<div class="unified-empty"><div><span class="material-symbols-rounded">manage_search</span><strong>Nenhum registro encontrado para o tenant e filtros atuais.</strong></div></div>';return;}
    const totalPages=Math.max(1,Math.ceil(all.length/state.pageSize)); state.page=Math.min(Math.max(state.page,1),totalPages); const offset=(state.page-1)*state.pageSize; const list=all.slice(offset,offset+state.pageSize);
    host.innerHTML=`<div class="unified-table-wrap"><table class="unified-table"><thead><tr><th>Data</th><th>Tipo</th><th>Origem</th><th>Responsável</th><th>Status</th></tr></thead><tbody>${list.map((item,index)=>`<tr onclick="IntegroAuditoriaUnificada.openDetail(${offset+index})"><td data-label="Data">${U().esc(auditDate(item).label||"-")}</td><td data-label="Tipo">${U().esc(itemType(item))}</td><td data-label="Origem">${U().esc(item.origem||item.origemId||item.caixaId||item.vendaId||item.id)}</td><td data-label="Responsável">${U().esc(item.usuarioNome||item.responsavelNome||item.vendedorNome||item.nome||item.email||"-")}</td><td data-label="Status"><span class="unified-badge">${U().esc(itemStatus(item))}</span></td></tr>`).join("")}</tbody></table></div><div class="unified-profile-actions" style="justify-content:space-between;margin-top:12px"><span>${offset+1}-${Math.min(offset+state.pageSize,all.length)} de ${all.length}</span><div><button class="ghost-btn" type="button" ${state.page<=1?"disabled":""} onclick="IntegroAuditoriaUnificada.changePage(-1)">Anterior</button><button class="ghost-btn" type="button" ${state.page>=totalPages?"disabled":""} onclick="IntegroAuditoriaUnificada.changePage(1)">Próxima</button></div></div>`;
  }
  function openTab(tab){state.tab=titles[tab]?tab:"logs";state.type="";state.approvalStatus="";const approvalStatus=document.getElementById("audApprovalStatus");if(approvalStatus){approvalStatus.value="";approvalStatus.hidden=state.tab!=="aprovacoes";}state.page=1;document.querySelectorAll("[data-aud-tab]").forEach(button=>button.classList.toggle("active",button.dataset.audTab===state.tab));render();}
  function readFilters(){state.search=document.getElementById("audSearch")?.value||"";state.approvalStatus=document.getElementById("audApprovalStatus")?.value||"";state.type=document.getElementById("audType")?.value||"";state.page=1;render();}
  function changePage(delta){state.page=Math.max(1,state.page+Number(delta||0));render();}
  function openDetail(index){if(!ensureContext()||!state.ready)return;const item=filtered()[index];if(!item)return;U().openDrawer(itemType(item),item.id||"",U().detailsHtml(item));}
  function exportCsv(){if(!ensureContext()||!state.ready)return status("Atualize a consulta antes de exportar.","err");const list=filtered();if(!list.length)return status("Não há dados para exportar.","info");const keys=[...new Set(list.flatMap(item=>Object.keys(item)))].filter(key=>!key.startsWith("_"));const safe=value=>{const raw=String(typeof value==="object"&&value!==null?JSON.stringify(value):value??"").replace(/^[\s]*([=+@-])/u,"\'$1");return `"${raw.replace(/"/g,'""')}"`;};const rows=[keys.map(safe).join(";"),...list.map(item=>keys.map(key=>safe(item[key])).join(";"))];const blob=new Blob(["\uFEFF",rows.join("\r\n")],{type:"text/csv;charset=utf-8;"});const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download=`integro-auditoria-${state.tab}-${U().today()}.csv`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),1000);status("Exportação CSV iniciada.","ok");}
  function activate(user){if(!ensureContext())return false;const profile=global.IntegroAcesso?.acessoUsuario?.(user||U().user())?.perfil;if(!["master_local","gerente","financeiro","auditor","supervisor"].includes(profile))return false;mount();if(document.getElementById("auditoria")?.classList.contains("active"))load();return true;}
  document.addEventListener("usuario-validado",event=>setTimeout(()=>activate(event.detail),0));document.addEventListener("integro-painel-permissoes-aplicadas",event=>setTimeout(()=>activate(event.detail?.usuario),0));document.addEventListener("integro-tela-alterada",event=>{if(event.detail?.tela==="auditoria")load();});document.addEventListener("DOMContentLoaded",()=>setTimeout(()=>activate(U()?.user?.()),0));
  global.IntegroAuditoriaUnificada=Object.freeze({mount,load,openTab,readFilters,changePage,openDetail,exportCsv,get state(){return state;}});
})(window);
