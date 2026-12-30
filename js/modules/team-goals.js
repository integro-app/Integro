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
