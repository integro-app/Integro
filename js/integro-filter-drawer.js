/* Gaveta de filtros compartilhada. Os critérios só chegam ao módulo ao aplicar. */
(function(global){
  "use strict";
  if(global.IntegroFilterDrawer)return;
  const SELECTORS=["#dashboardPeriodoPopover","#movuFilters",".vendedor-filtros-panel",".vendas-filtros-panel","#caixasFiltrosBox",".cx-filter-options",".cx-detail-filters",".cfe-compact-filters",".cfe-report-filters",".cfe-premium-filter-panel",".unified-filterbar",".insight-filters",".filters",".filter-grid",".toolbar-filtros",".filter-panel",".filters-panel",".filtros-panel",".filtros-ocultos-box",".vendedor-clientes-chips",".cfe-work-queue"];
  const controls="input:not([type=hidden]):not([type=file]),select:not([data-ig-period-ui]),textarea";
  const configs=new Set(),owners=new WeakMap();
  let current=null,scheduled=false,sequence=0,applying=false,opening=0;
  const text=el=>String(el?.textContent||"").replace(/\s+/g," ").trim();
  const normal=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const visible=el=>!!el&&el.isConnected&&!el.closest('[hidden]')&&getComputedStyle(el).display!=="none"&&getComputedStyle(el).visibility!=="hidden";
  function fieldKey(el){return el.id?"#"+CSS.escape(el.id):el.getAttribute("data-ig-filter-field")?"[data-ig-filter-field=\""+el.getAttribute("data-ig-filter-field")+"\"]":null;}
  function fields(config){return [...new Set(config.sources.flatMap(source=>source.matches(controls)?[source]:[...source.querySelectorAll(controls)]))];}
  function buttons(config){return config.sources.flatMap(source=>[...source.querySelectorAll("button,[role=button]")]);}
  function applyButton(config){return config.apply||buttons(config).find(button=>/aplicar|^buscar$|^filtrar$|^consultar$/.test(normal(text(button)).replace(/^(search|check|filter_alt) /,"")));}
  function read(el){return {value:el.value,checked:el.checked,selected:el.multiple?[...el.selectedOptions].map(x=>x.value):null};}
  function write(el,value){if(!el)return;el.value=value.value;if("checked" in el)el.checked=value.checked;if(value.selected&&el.options)[...el.options].forEach(option=>option.selected=value.selected.includes(option.value));}
  function close(restoreFocus=true){
    if(!current)return;const previous=current;current=null;previous.layer.remove();document.body.style.overflow=previous.overflow;
    previous.trigger?.setAttribute("aria-expanded","false");if(restoreFocus&&previous.trigger?.isConnected)previous.trigger.focus();
  }
  function title(config){const scope=config.sources[0].closest('.screen,[data-cfe-view],.panel,.section-card');return text(scope?.querySelector("h2,h3"))||"Consulta";}
  function periodRange(button){
    const kind=normal(button.dataset.periodShortcut||button.dataset.periodoAtalho||button.dataset.clientesPeriodo||button.dataset.range||text(button));
    // Data civil da empresa, independente do idioma/fuso do dispositivo.
    const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));
    const now=new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),12));
    const iso=date=>date.toISOString().slice(0,10);let start=iso(now),end=start;
    if(/ontem|yesterday/.test(kind)){now.setUTCDate(now.getUTCDate()-1);start=end=iso(now);}
    else if(/amanha|tomorrow/.test(kind)){now.setUTCDate(now.getUTCDate()+1);start=end=iso(now);}
    else if(/7|sete/.test(kind)){now.setUTCDate(now.getUTCDate()-6);start=iso(now);}
    else if(/nextmonth|proximo mes/.test(kind)){start=iso(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1,12)));end=iso(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+2,0,12)));}
    else if(/mes[- ]anterior|lastmonth|previousmonth/.test(kind)){start=iso(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1,12)));end=iso(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),0,12)));}
    else if(/mes|month/.test(kind)){start=start.slice(0,7)+"-01";}
    else if(!/hoje|today/.test(kind))return false;
    return {start,end};
  }
  function refreshPeriodSelection(layer){
    layer.querySelectorAll('.ig-date-period').forEach(period=>period.parentElement.__igRefreshPeriodo?.());
    const dates=[...layer.querySelectorAll('input[type=date]')];let found=false;
    dates.forEach(date=>{date.dataset.igDateSelected=String(!!date.value);});
    if(dates.length<2)return;
    layer.querySelectorAll('.dashboard-period-shortcut,button[data-period-shortcut],button[data-periodo-atalho],button[data-range],[role=button][data-period-shortcut],[role=button][data-periodo-atalho],[role=button][data-range]').forEach(button=>{
      if(button.closest('.ig-date-period'))return;const range=periodRange(button);if(!range)return;
      const selected=!found&&range.start===dates[0].value&&range.end===dates[1].value;
      button.setAttribute('aria-pressed',String(selected));if(selected)found=true;
    });
  }
  function preset(button,layer){
    const dates=[...layer.querySelectorAll('input[type=date]')],range=periodRange(button);
    if(dates.length<2||!range)return false;
    dates[0].value=range.start;dates[1].value=range.end;refreshPeriodSelection(layer);return true;
  }

  // Um seletor de período compartilhado. Só entra em contextos de consulta com
  // exatamente duas datas; não altera vencimentos, cadastros ou movimentos.
  function padronizarPeriodo(root,{rascunho=false}={}){
    if(!root||(!rascunho&&root.closest("[data-ig-filter-source],.ig-filter-layer")))return false;
    const existing=root.querySelector(".ig-date-period");
    if(existing){if(existing.parentElement.__igRefreshPeriodo){existing.parentElement.__igRefreshPeriodo();return false;}existing.remove();}
    const dates=[...root.querySelectorAll('input[type=date]')].filter(d=>!d.disabled);
    if(dates.length!==2)return false;
    const [de,ate]=dates;
    const mode=[...root.querySelectorAll("select:not([multiple])")].map(select=>({
      select,custom:[...select.options].find(o=>/^(custom|personalizado|intervalo|entre.?datas)$/.test(normal(o.value))||/^(personalizado|entre datas|intervalo personalizado)$/.test(normal(text(o))))
    })).find(({select,custom})=>custom&&[...select.options].some(o=>/hoje|ontem|7 dias|mes atual|este mes/i.test(normal(text(o)))));
    const period=document.createElement("div");period.className="ig-date-period";period.setAttribute("role","group");period.setAttribute("aria-label","Período");
    const heading=document.createElement("label");heading.className="ig-date-heading";heading.textContent=root.matches(".clientes-periodo-filtro")?"Período de cadastro":"Período";
    const picker=document.createElement("select");picker.className="ig-date-picker";picker.dataset.igPeriodUi="true";
    picker.setAttribute("aria-label",heading.textContent);picker.id="ig-period-picker-"+(++sequence);heading.htmlFor=picker.id;
    const keys=[["hoje","Hoje"],["ontem","Ontem"],["7dias","Últimos 7 dias"],["mes","Mês atual"],["mes-anterior","Mês anterior"],["personalizado","Personalizado"]];
    const clientAll=root.matches(".clientes-periodo-filtro")?root.querySelector('[data-clientes-periodo="todos"]'):null;
    const modeAll=mode&&[...mode.select.options].find(o=>/todos os periodos|^todos$|^all$/.test(normal(text(o)))||/^(todos|all)$/.test(normal(o.value)));
    let chosen=null,writing=false,lastRange="";
    const getRange=key=>periodRange({dataset:{range:key}});
    const usable=(date,value)=>!value||(!date.min||value>=date.min)&&(!date.max||value<=date.max);
    function refresh(external=false){
      const rangeNow=de.value+"|"+ate.value;if(external&&lastRange!==rangeNow)chosen=null;lastRange=rangeNow;
      const matched=keys.find(([key])=>{const r=getRange(key);return r&&r.start===de.value&&r.end===ate.value;})?.[0];
      const allActive=!!modeAll&&mode.select.value===modeAll.value||!!clientAll&&!de.value&&!ate.value;
      const active=chosen==="todos"?"todos":chosen==="personalizado"?"personalizado":allActive?"todos":matched||"personalizado";
      dates.forEach(d=>d.dataset.igDateSelected=String(!!d.value));
      [...picker.options].forEach(o=>{const range=getRange(o.value);o.disabled=!!range&&(!usable(de,range.start)||!usable(ate,range.end));});
      picker.value=active;
    }
    function showDates(){
      // A opção personalizada existente é a via canônica do módulo: os
      // callbacks recebem o mesmo select e os mesmos inputs, não um filtro paralelo.
      if(mode){mode.select.value=mode.custom.value;}
      for(const date of dates){const wrapper=date.closest("label,.dashboard-period-field,.filter-block,.form-group");if(wrapper&&root.contains(wrapper)&&wrapper.querySelectorAll(controls).length===1)wrapper.hidden=false;}
    }
    for(const [key,label] of keys){const option=document.createElement("option");option.value=key;option.textContent=label;picker.append(option);}
    if(clientAll||modeAll){const option=document.createElement("option");option.value="todos";option.textContent="Todos os períodos";picker.append(option);}
    picker.addEventListener("change",event=>{
      event.stopPropagation();const key=picker.value;chosen=key;
      if(key==="todos"){
        if(clientAll)clientAll.click();
        else if(modeAll){mode.select.value=modeAll.value;de.value=ate.value="";if(!rascunho)mode.select.dispatchEvent(new Event("change",{bubbles:true}));}
        refresh();return;
      }
      showDates();const range=getRange(key);
      if(range){const native=!rascunho&&root.querySelector('[data-clientes-periodo="'+key+'"]');if(native)native.click();else{de.value=range.start;ate.value=range.end;}}
      refresh();
      if(!rascunho&&range){writing=true;try{de.dispatchEvent(new Event("change",{bubbles:true}));ate.dispatchEvent(new Event("change",{bubbles:true}));}finally{writing=false;}}
    });
    period.append(heading,picker);root.prepend(period);
    if(root.matches(".clientes-periodo-filtro")){const oldHeading=[...root.children].find(el=>el.tagName==="STRONG");if(oldHeading){oldHeading.hidden=true;oldHeading.dataset.igPeriodLegacy="true";}if(clientAll){clientAll.hidden=true;clientAll.dataset.igPeriodLegacy="true";}}
    if(mode){
      const label=mode.select.closest("label,.filter-block,.form-group");
      const hide=label&&root.contains(label)&&label.querySelectorAll(controls).length===1?label:mode.select;
      hide.dataset.igPeriodLegacy="true";hide.hidden=true;
    }
    // Desativa somente atalhos de período substituídos; filtros de status,
    // categoria, busca e demais ações permanecem intactos.
    root.querySelectorAll(".dashboard-period-shortcuts,.integro-periodo-atalhos-unified,.ig-dashboard-period-heading,.clientes-periodo-atalhos").forEach(group=>{if(!group.closest(".ig-date-period")){group.hidden=true;group.dataset.igPeriodLegacy="true";}});
    root.querySelectorAll("button[data-period-shortcut],button[data-periodo-atalho],button[data-range]").forEach(b=>{if(!b.closest(".ig-date-period")&&periodRange(b)){b.hidden=true;b.dataset.igPeriodLegacy="true";}});
    const wrappers=dates.map(d=>d.closest("label,.dashboard-period-field,.filter-block,.form-group")||d);
    if(wrappers.every(w=>root.contains(w)&&w.querySelectorAll(controls).length<=1)&&wrappers[0]!==wrappers[1]&&wrappers[0].parentElement===wrappers[1].parentElement&&!wrappers[0].parentElement.classList.contains("ig-date-range")){
      const row=document.createElement("div");row.className="ig-date-range";wrappers[0].before(row);row.append(...wrappers);
    }
    // Campo manual é sempre o modo personalizado, sem apagar a outra data.
    for(const d of dates){const manual=()=>{if(writing){refresh();return;}chosen="personalizado";showDates();refresh();};d.addEventListener("input",manual);d.addEventListener("change",manual);}
    if(mode)for(const date of dates){const wrapper=date.closest("label,.dashboard-period-field,.filter-block,.form-group");if(wrapper&&root.contains(wrapper)&&wrapper.querySelectorAll(controls).length===1)wrapper.hidden=false;}
    root.__igRefreshPeriodo=()=>refresh(true);refresh();return true;
  }
  function padronizarFiltrosNativos(){
    const scopes=document.querySelectorAll(".av-insight-filters,.insight-filters,[data-ig-native-period],.clientes-periodo-filtro,.clientes-filtros-body,.vendedor-filtros-body,.vendedor-filtros-periodo,.indicacoes-filtros-body,.movu-filters,.cx-filter-options,.cx-detail-filters,.cfe-compact-filters,.cfe-report-filters,.cfe-premium-filter-panel,.unified-filterbar,.filter-panel,.filters-panel,.filtros-panel,.toolbar-filtros");
    for(const scope of scopes){const root=scope.querySelector(".clientes-periodo-filtro")||scope;if(!root.closest("[data-ig-filter-source],.ig-filter-layer"))padronizarPeriodo(root); }
  }
  async function open(config,trigger=config.trigger){
    if(!config.sources.every(source=>source.isConnected))return;close(false);
    const openingId=++opening;
    const masterSales=config.sources[0]?.id==='painelFiltrosVendas';
    const layer=document.createElement("div");layer.id="integroFilterDrawer";layer.className="ig-filter-layer";
    layer.innerHTML='<div class="ig-filter-backdrop" data-ig-filter-cancel></div><aside class="ig-filter-side" role="dialog" aria-modal="true" aria-labelledby="igFilterTitle"><header class="ig-filter-head"><div><small>REFINAR CONSULTA</small><h2 id="igFilterTitle"></h2></div><button type="button" class="ghost-btn ig-filter-close" data-ig-filter-cancel aria-label="Fechar filtros">×</button></header><div class="ig-filter-body"></div><p class="ig-filter-error" role="alert" hidden></p><footer class="ig-filter-footer"><button class="ghost-btn" type="button" data-ig-filter-cancel>Cancelar</button><button class="primary-btn" type="button" data-ig-filter-apply>Aplicar filtros</button></footer></aside>';
    const dashboard=config.sources.some(source=>source.id==="dashboardPeriodoPopover");
    const dashboardEquipes=dashboard&&document.getElementById("dashboard")?.dataset.dashboardView==="equipe";
    const gestaoEquipes=config.sources[0]?.id==="gestaoFiltros";
    const filtroEquipes=gestaoEquipes?global.IntegroGestaoEquipes?.filterSnapshot?.():dashboardEquipes?global.obterFiltroEquipesDashboard?.():null;

    if(dashboard||gestaoEquipes){layer.classList.add("ig-filter-dashboard");layer.querySelector(".ig-filter-head small")?.remove();}
    if(masterSales)layer.classList.add("ig-filter-master-vendas");
    layer.querySelector("h2").textContent=dashboardEquipes||gestaoEquipes?"Filtros":dashboard?"Período":"Filtros · "+title(config);
    const body=layer.querySelector(".ig-filter-body"),pairs=[];
    // Mostrar a gaveta sem aguardar a rede. O rascunho só é habilitado
    // depois da confirmação dos filtros; fechar/trocar de tela cancela o retorno.
    const previousOverflow=document.body.style.overflow;
    if(masterSales){
      const shell={config,trigger,layer,pairs,actions:new Map(),overflow:previousOverflow,pending:true};
      current=shell;document.body.style.overflow="hidden";document.body.append(layer);
      trigger?.setAttribute("aria-expanded","true");
      const applyButton=layer.querySelector("[data-ig-filter-apply]");
      applyButton.disabled=true;body.innerHTML='<p role="status">Consultando equipes…</p>';
      layer.querySelectorAll("[data-ig-filter-cancel]").forEach(b=>b.onclick=()=>close());
      layer.onkeydown=e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();}};
      layer.querySelector(".ig-filter-close")?.focus({preventScroll:true});
      try{global.prepararDatasFiltroVendasMasterLocal?.();await global.carregarEquipesFiltroVendasMasterLocal?.();}
      catch(error){if(current===shell)body.textContent="Não foi possível consultar as equipes. Feche e tente novamente.";return;}
      if(current!==shell||openingId!==opening||!config.sources.every(source=>source.isConnected)||!config.root.classList.contains('active')){if(current===shell)close(false);return;}
      body.replaceChildren();layer.onkeydown=null;applyButton.disabled=false;
    }
    for(const source of config.sources){
      if(config.sources.some(s=>s.matches('.cfe-compact-filters'))&&(source.matches('.cfe-premium-filter-panel')||source.querySelector('#cfePremiumSearch')))continue;
      const clone=source.cloneNode(true);clone.hidden=false;clone.removeAttribute("data-ig-filter-source");clone.classList.add("ig-filter-section");clone.style.cssText="";if(clone.tagName==="DETAILS")clone.open=true;
      const originalFields=source.matches(controls)?[source]:[...source.querySelectorAll(controls)];
      const copyFields=clone.matches(controls)?[clone]:[...clone.querySelectorAll(controls)];
      [clone,...clone.querySelectorAll("*")].forEach(el=>{
        [...el.attributes].forEach(attr=>{if(attr.name.startsWith("on"))el.removeAttribute(attr.name);});
        el.removeAttribute("data-ig-filter-source");if(el.id){el.dataset.igOriginalId=el.id;el.id="ig-draft-"+el.id;}
        if(el.hasAttribute("for"))el.setAttribute("for","ig-draft-"+el.getAttribute("for"));
        if(el.hasAttribute("name"))el.setAttribute("name","ig-draft-"+el.getAttribute("name"));
      });
      originalFields.forEach((original,index)=>{const draft=copyFields[index];if(!draft)return;write(draft,read(original));const mainSearch=config.search?.original===original;
        if(mainSearch)draft.value=config.search.input.value;
        pairs.push({original,draft,key:fieldKey(original),initial:read(original),mainSearch});
        // O único campo geral é a barra da tela. O rascunho destacado
        // continua participando da aplicação combinada, sem outro input
        // visível, sem foco extra e sem descartar texto ainda não consultado.
        if(mainSearch){
          const label=draft.closest("label");
          const linked=draft.id&&clone.querySelector('label[for="'+CSS.escape(draft.id)+'"]');
          if(label&&label!==clone&&label.querySelectorAll(controls).length===1)label.remove();
          else{draft.remove();if(linked&&!linked.querySelector(controls))linked.remove();}
          return;
        }
        if(!draft.closest("label")&&!(draft.id&&clone.querySelector('label[for="'+CSS.escape(draft.id)+'"]'))){const label=document.createElement("label");label.className="ig-filter-field";const caption=original.getAttribute("aria-label")||original.placeholder||text(original.options?.[0])||original.id||"Critério";label.append(document.createTextNode(caption));draft.replaceWith(label);label.append(draft);}
      });
      const originalButtons=[...source.querySelectorAll("button,[role=button]")],copyButtons=[...clone.querySelectorAll("button,[role=button]")];
      copyButtons.forEach((button,index)=>{
        const label=normal(text(button)),original=originalButtons[index];
        if(/aplicar|buscar|cancelar|fechar|^close$/.test(label)){button.remove();return;}
        button.onclick=event=>{event.preventDefault();event.stopPropagation();
          if(/todos os periodos/.test(label)){layer.querySelectorAll('input[type=date]').forEach(el=>el.value="");refreshPeriodSelection(layer);return;}
          if(/limpar/.test(label)){pairs.forEach(({draft,original,initial,mainSearch})=>{if(mainSearch)return;if(draft.matches('input[type=checkbox],input[type=radio]'))draft.checked=false;else if(draft.type==="date")draft.value=original.defaultValue||initial.value;else draft.value=draft.tagName==="SELECT"?draft.options[0]?.value||"":"";});if(/hoje/.test(label))preset({dataset:{range:"today"}},layer);refreshPeriodSelection(layer);return;}
          if(preset(button,layer))return;
          if(original){current.actions.set(source,original);clone.querySelectorAll("button,[role=button]").forEach(b=>b.classList.toggle("active",b===button));}
        };
      });
      clone.querySelectorAll(".ig-date-period").forEach(el=>el.remove());
      if(masterSales){
        clone.querySelector('.vendas-filter-actions')?.remove();
        if(source.id!=='painelFiltrosVendas')clone.hidden=true;
      }
      if(dashboard&&source.id==="dashboardPeriodoPopover"){
        clone.removeAttribute("role");clone.removeAttribute("aria-label");
        clone.querySelector(".dashboard-period-popover-head")?.remove();
        clone.querySelector(".dashboard-period-actions")?.remove();
        const shortcuts=clone.querySelector(".dashboard-period-shortcuts");
        if(shortcuts){shortcuts.setAttribute("role","group");shortcuts.setAttribute("aria-label","Períodos rápidos");}
        const caption=document.createElement("h3");caption.className="ig-dashboard-period-heading";caption.textContent="Escolha o período";clone.prepend(caption);
        const fields=clone.querySelector(".dashboard-period-fields");
        if(fields){const heading=document.createElement("h3");heading.className="ig-dashboard-period-heading";heading.textContent="Intervalo personalizado";fields.before(heading);}
      }
      clone.querySelectorAll("summary").forEach(el=>el.remove());
      // Não reservar espaço para uma fonte que só continha a pesquisa movida.
      if(clone.matches(controls)||clone.querySelector(controls)||clone.querySelector("button,[role=button]"))body.append(clone);
    }
    let equipeDraft=null;
    if(dashboardEquipes||gestaoEquipes){
      const secao=document.createElement("section");secao.className="ig-dashboard-teams";secao.setAttribute("aria-label","Equipes");
      secao.innerHTML='<div class="ig-dashboard-teams-head"><h3>Equipes</h3><small data-team-count></small></div><label class="ig-team-row ig-team-all"><input type="checkbox" data-team-all><span>Selecionar todas</span></label><div class="ig-team-list"></div>';
      const lista=secao.querySelector(".ig-team-list"),todas=secao.querySelector("[data-team-all]"),contador=secao.querySelector("[data-team-count]");
      if(!filtroEquipes?.opcoes?.length){todas.disabled=true;contador.textContent="Indisponíveis";lista.textContent="Aguardando dados das equipes."; }
      else {
        const selecionadas=new Set(filtroEquipes.ids===null?filtroEquipes.opcoes.map(e=>e.id):filtroEquipes.ids);
        for(const equipe of filtroEquipes.opcoes){
          const row=document.createElement("label");row.className="ig-team-row";
          const input=document.createElement("input");input.type="checkbox";input.dataset.teamDraft=equipe.id;input.checked=selecionadas.has(equipe.id);
          const nome=document.createElement("span");nome.textContent=equipe.nome;row.append(input,nome);lista.append(row);
        }
        const options=[...lista.querySelectorAll("[data-team-draft]")];
        const refresh=()=>{const checked=options.filter(c=>c.checked).length;todas.checked=checked===options.length;todas.indeterminate=checked>0&&checked<options.length;contador.textContent=checked===options.length?"Todas selecionadas":checked+" selecionada(s)";};
        todas.addEventListener("change",()=>{options.forEach(c=>{c.checked=todas.checked;});refresh();});
        lista.addEventListener("change",refresh);refresh();
        equipeDraft={acesso:filtroEquipes.acesso,options,ranking:null,gestao:gestaoEquipes};
        if(filtroEquipes.view==="ranking"&&filtroEquipes.ranking?.length===2){
          const ranking=document.createElement("div");ranking.className="ig-team-ranking-filters";
          equipeDraft.ranking=filtroEquipes.ranking.map((field,i)=>{
            const label=document.createElement("label");label.textContent=i===0?"Indicador":"Ordenar";
            const select=document.createElement("select");select.dataset.teamRanking=field.id;
            for(const item of field.options){const option=document.createElement("option");option.value=item.value;option.textContent=item.label;select.append(option);}
            select.value=field.value;label.append(select);ranking.append(label);return select;
          });secao.append(ranking);
        }
      }
      body.append(secao);
    }
    current={config,trigger,layer,pairs,actions:new Map(),equipeDraft,overflow:previousOverflow};document.body.style.overflow="hidden";if(!layer.isConnected)document.body.append(layer);
    if(masterSales){
      // A pesquisa fica na barra; o rascunho ainda transporta o termo sem exibir outro campo.
      const grid=layer.querySelector('[data-ig-original-id="vendaFiltroEquipes"]');
      let refreshTeams=()=>{};
      if(grid){
        const picker=document.createElement('details'),caption=document.createElement('summary');
        picker.className='ig-vendas-equipes-picker';caption.className='ig-vendas-equipes-summary';
        grid.before(picker);picker.append(caption,grid);
        refreshTeams=()=>{
          const options=[...grid.querySelectorAll('input[type=checkbox]')],selected=options.filter(c=>c.checked);
          caption.textContent=selected.length===0?'Todas as equipes':selected.length===1?(selected[0].dataset.nome||'1 equipe'):`${selected.length} equipes selecionadas`;
          if(!options.length)caption.textContent='Equipes indisponíveis';
        };
        grid.addEventListener('change',refreshTeams);refreshTeams();
      }
      const footer=layer.querySelector('.ig-filter-footer'),clear=document.createElement('button');
      clear.type='button';clear.className='ghost-btn';clear.textContent='Limpar filtros';
      clear.onclick=()=>{
        const hoje=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
        const profile=global.IntegroAcesso?.acessoUsuario?.(global.State?.getUsuario?.()||{})?.perfil;
        for(const {draft,original,mainSearch} of pairs){if(mainSearch||original.id==='vendaBuscaTexto')continue;if(draft.matches('input[type=checkbox],input[type=radio]'))draft.checked=false;else draft.value=['master_local','gerente','supervisor'].includes(profile)&&['vendaFiltroDataInicio','vendaFiltroDataFim'].includes(original.id)?hoje:'';}
        refreshTeams();refreshPeriodSelection(layer);if(grid?.parentElement?.tagName==='DETAILS')grid.parentElement.open=false;
      };
      footer.querySelector('[data-ig-filter-cancel]').replaceWith(clear);
      footer.querySelector('[data-ig-filter-apply]').textContent='Buscar';
    }
    trigger?.setAttribute("aria-expanded","true");layer.querySelectorAll("[data-ig-filter-cancel]").forEach(button=>button.onclick=()=>close());layer.querySelector("[data-ig-filter-apply]").onclick=apply;
    layer.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close();}else if(event.key==="Enter"&&!event.target.matches("textarea,button,summary,select")){event.preventDefault();apply();}else if(event.key==="Tab"){const items=[...layer.querySelectorAll('button,input,select,textarea,summary,[tabindex]')].filter(el=>!el.disabled&&visible(el)&&(!el.closest('details:not([open])')||el.matches('summary')));const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}});
    const periodSections=[...body.querySelectorAll(".ig-filter-section")].filter(section=>section.querySelectorAll("input[type=date]").length===2);
    for(const section of periodSections)padronizarPeriodo(section,{rascunho:true});
    if(!body.querySelector(".ig-date-period"))padronizarPeriodo(body,{rascunho:true});
    refreshPeriodSelection(layer);
    ["input","change"].forEach(type=>layer.addEventListener(type,event=>{if(event.target.matches("input[type=date]"))refreshPeriodSelection(layer);}));
    if(dashboard||gestaoEquipes){
      layer.querySelector(".ig-filter-close")?.focus({preventScroll:true});
    }else if(masterSales)layer.querySelector(".ig-filter-close")?.focus({preventScroll:true});
    else (layer.querySelector(controls)||layer.querySelector("[data-ig-filter-cancel]"))?.focus();
  }
  async function apply(){
    if(!current||current.pending||applying)return;const session=current,config=session.config;
    const dates=session.pairs.filter(p=>p.draft.type==="date");const error=session.layer.querySelector(".ig-filter-error");
    if(dates.length>=2&&dates[0].draft.value&&dates[1].draft.value&&dates[0].draft.value>dates[1].draft.value){error.textContent="A data inicial deve ser anterior ou igual à data final.";error.hidden=false;return;}
    const invalid=session.pairs.find(p=>!p.draft.checkValidity());if(invalid){invalid.draft.reportValidity();return;}
    if(session.equipeDraft){
      const ids=session.equipeDraft.options.filter(c=>c.checked).map(c=>c.dataset.teamDraft);
      if(!ids.length){error.textContent="Selecione pelo menos uma equipe.";error.hidden=false;return;}
      const payload={acesso:session.equipeDraft.acesso,ids,ranking:session.equipeDraft.ranking?.map(el=>({id:el.dataset.teamRanking,value:el.value}))};
      const accepted=session.equipeDraft.gestao?global.IntegroGestaoEquipes?.applyTeamDraft?.(payload):global.aplicarFiltroEquipesDashboard?.(payload);
      if(accepted!==true){error.textContent="A lista de equipes mudou. Reabra os filtros.";error.hidden=false;return;}
    }
    const values=session.pairs.map(pair=>({...pair,value:read(pair.draft)}));const queued=[...session.actions.values()];
    close();await execute(config,values,queued);atualizarBadgeFiltro(config);
  }
  async function execute(config,values,queued=[]){
    const action=applyButton(config);
    values.forEach(pair=>write(pair.original,pair.value));applying=true;
    try{
      // Filtros dependentes de equipe/caixa exigem aguardar a consulta da equipe.
      if(config.sources.some(s=>s.matches('.cx-detail-filters'))&&global.IntegroCaixasSupervisao){
        const team=values.find(p=>p.original.hasAttribute('data-cx-team'))?.value.value,box=values.find(p=>p.original.hasAttribute('data-cx-box'))?.value.value;
        if(team!==global.IntegroCaixasSupervisao.state.detail)await global.IntegroCaixasSupervisao.open(team);
        else if(box)await global.IntegroCaixasSupervisao.selectBox(box);
        const records=values.find(p=>p.original.hasAttribute("data-cx-records"));if(records){global.IntegroCaixasSupervisao.state.records=records.value.value;global.IntegroCaixasSupervisao.render();}
      }else if(config.sources.some(s=>s.matches('.cfe-compact-filters'))&&global.IntegroControleFinanceiroUI){
        for(const [core,premium] of [["cfeBusca","cfePremiumSearch"],["cfeStatusFiltro","cfePremiumStatus"],["cfeInicio","cfePremiumStart"],["cfeFim","cfePremiumEnd"]]){const a=document.getElementById(core),b=document.getElementById(premium);if(a&&b)b.value=a.value;}global.IntegroControleFinanceiroUI.readFilters();
      }else if(config.sources.some(s=>s.matches('.cfe-premium-filter-panel'))&&global.IntegroControleFinanceiroUI){
        const ui=global.IntegroControleFinanceiroUI;for(const [source,target] of [["cfePremiumStatus","cfeStatusFiltro"],["cfePremiumStart","cfeInicio"],["cfePremiumEnd","cfeFim"]]){const original=document.getElementById(source),dest=document.getElementById(target);if(dest&&original)dest.value=original.value;}ui.readFilters();
      }else if(values.some(p=>p.original.id==="finPeriodo")&&global.IntegroFinanceiroUnificado){
        const period=values.find(p=>p.original.id==="finPeriodo").value.value;global.IntegroFinanceiroUnificado.setPeriod(period);if(period==="custom")global.IntegroFinanceiroUnificado.applyCustomPeriod();
      }else if(values.some(p=>p.original.id==="finBusca")&&global.IntegroFinanceiroUnificado){
        global.IntegroFinanceiroUnificado.readFilters();
      }else if(values.some(p=>p.original.id==="audSearch")&&global.IntegroAuditoriaUnificada){
        const ui=global.IntegroAuditoriaUnificada;ui.readFilters();ui.state.start=document.getElementById("audStart")?.value||"";ui.state.end=document.getElementById("audEnd")?.value||"";await ui.load();
      }else if(action)action.click();
      else{
        for(const pair of values){
          const changed=JSON.stringify(pair.initial)!==JSON.stringify(pair.value);if(!changed)continue;
          // Uma alteração pode redesenhar o formulário. Reaplica o rascunho completo
          // antes de chamar o próximo controle, sempre usando os nós atuais.
          values.forEach(p=>write(p.key?document.querySelector(p.key)||p.original:p.original,p.value));
          const el=pair.key?document.querySelector(pair.key)||pair.original:pair.original;
          if(typeof el.onchange==="function"||el.hasAttribute("onchange")||el.tagName==="SELECT"||el.type==="date"||el.type==="checkbox")el.dispatchEvent(new Event("change",{bubbles:true}));
          else{el.dispatchEvent(new Event("input",{bubbles:true}));if(/Enter|keyCode.*13/.test(el.getAttribute("onkeydown")||""))el.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,bubbles:true,cancelable:true}));}
        }
      }
      queued.forEach(button=>button.click());
    }finally{applying=false;scan();schedule();}
  }
  function isSearch(field){return field.tagName==='INPUT'&&(field.type==='search'||/buscar|pesquis/.test(normal(field.placeholder)));}
  function queryBar(config){
    const searchFields=fields(config).filter(isSearch);
    const original=searchFields.find(f=>f.id==='vendaBuscaTexto')||searchFields.find(f=>f.id==='cfeBusca')||searchFields.find(f=>f.id!=='cfePremiumSearch')||searchFields[0];
    if(!original)return;
    if(config.search?.bar.isConnected){if(config.search.syncedValue!==original.value){config.search.input.value=original.value;config.search.syncedValue=original.value;}config.search.original=original;return;}
    const bar=document.createElement('div');bar.className='ig-querybar';
    const isSalesQuery=config.sources[0]?.id==='filtrosVendasVendedor';
    const isCollectionQuery=config.sources[0]?.id==='filtrosCobrancasVendedor';
    const isDynamicQuery=isSalesQuery||isCollectionQuery;
    const label=document.createElement('label');label.className='ig-query-field';
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('width','20');icon.setAttribute('height','20');icon.setAttribute('fill','none');icon.setAttribute('stroke','currentColor');icon.setAttribute('stroke-width','1.8');icon.setAttribute('aria-hidden','true');icon.innerHTML='<circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5" stroke-linecap="round"></path>';
    const input=document.createElement('input');input.type='search';input.placeholder=original.placeholder||'Buscar registros';input.setAttribute('aria-label',original.getAttribute('aria-label')||input.placeholder);input.value=original.value;input.dataset.igQueryInput='true';input.autocomplete='off';
    const submit=document.createElement('button');submit.type='button';submit.className='primary-btn ig-query-submit';submit.textContent='Buscar';submit.dataset.igQuerySubmit='true';
    label.append(icon,input);bar.append(label);
    if(!isDynamicQuery)bar.append(submit);
    config.trigger.before(bar);if(config.clear){bar.append(config.clear);config.clear.addEventListener('click',()=>{input.value='';schedule();});}bar.append(config.trigger);config.trigger.textContent='Filtros';
    if(config.sources[0]?.id==='painelFiltrosVendas'){
      bar.classList.add('ig-query-master-vendas');
      bar.append(submit); // Pesquisa, Filtros, Buscar.
      const acoes=[
        [submit,'Buscar vendas','<circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path>'],
        [config.trigger,'Filtros de vendas','<path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z"></path>']
      ];
      for(const [button,caption,shape] of acoes){
        if(!button)continue;
        button.classList.add('ig-query-compact-action');button.setAttribute('aria-label',caption);button.title=caption;
        const label=document.createElement('span');label.className='ig-query-compact-caption';label.textContent=button.textContent;
        const svg=icon.cloneNode(false);svg.innerHTML=shape;svg.setAttribute('aria-hidden','true');button.replaceChildren(svg,label);
      }
    }
    if(['filtrosCobrancasVendedor','filtrosVendasVendedor'].includes(config.sources[0].id)){
      const isSales=config.sources[0].id==='filtrosVendasVendedor';
      const botoes=isSales
        ? [[config.trigger,'Filtros de vendas','<path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z"></path>']]
        : [[config.trigger,'Filtros de exibição','<path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z"></path>']];
      for(const [button,label,shape] of botoes){
        button.classList.add(isSales?'vendas-query-action':'cobrancas-query-action');button.setAttribute('aria-label',label);button.title=label;
        const caption=document.createElement('span');caption.textContent=button.textContent;
        const svg=icon.cloneNode(false);svg.innerHTML=shape;svg.setAttribute('aria-hidden','true');
        button.replaceChildren(svg,caption);
      }
    }
    if(!isDynamicQuery&&config.sources[0]?.id!=='painelFiltrosVendas'){
      bar.classList.add('ig-query-standard');
      for(const [button,caption,shape] of [
        [submit,'Buscar registros','<circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path>'],
        [config.trigger,'Filtros da consulta','<path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z"></path>']
      ]){
        button.classList.add('ig-query-standard-action');
        button.setAttribute('aria-label',caption);button.title=caption;
        const label=document.createElement('span');label.className='ig-query-standard-caption';label.textContent=button.textContent;
        const svg=icon.cloneNode(false);svg.innerHTML=shape;button.replaceChildren(svg,label);
      }
    }
    const advanced=fields(config).some(f=>f!==original&&f.id!=='cfePremiumSearch')||buttons(config).some(b=>!/^buscar$|aplicar|limpar/.test(normal(text(b))));
    config.trigger.hidden=!!config.generated&&!advanced;
    if(config.trigger.hidden){const toolbar=config.sources[0].parentElement;const native=[...toolbar.querySelectorAll('button')].find(button=>button!==config.trigger&&!button.hasAttribute('data-ig-filter-trigger')&&!config.sources.some(source=>source.contains(button))&&/filtros/.test(normal(text(button))));if(native)bar.append(native);}
    config.search={bar,input,original,syncedValue:original.value};
    if(isDynamicQuery){
      // Cobranças e Vendas filtram o State já hidratado pelo Firebase
      // enquanto o vendedor digita, inclusive no ícone de limpar do iOS.
      const pesquisaInstantanea=()=>{
        original.value=input.value;
        config.search.syncedValue=input.value;
        original.dispatchEvent(new Event('input',{bubbles:true}));
      };
      input.addEventListener('input',pesquisaInstantanea);
      input.addEventListener('search',pesquisaInstantanea);
      return;
    }
    const search=async()=>{if(applying)return;const values=fields(config).map(field=>({original:field,key:fieldKey(field),initial:read(field),value:read(field)}));const selected=values.find(p=>p.original===config.search.original);if(!selected)return;selected.value.value=input.value;submit.disabled=true;try{await execute(config,values);}finally{submit.disabled=false;}};
    submit.addEventListener('click',search);input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();search();}});
  }
  function register(sources){
    sources=sources.filter(source=>!owners.has(source));if(!sources.length)return;
    const first=sources[0];
    if(first.matches('.cfe-premium-filter-panel')){const compact=first.parentElement.querySelector('.cfe-compact-filters');if(compact&&!owners.has(compact)&&!sources.includes(compact))sources.push(compact);}
    const root=first.closest('.screen,[data-cfe-view],main')||first.parentElement;
    const config={sources,root,trigger:null,apply:null};
    if(first.matches('.ig-filter-standalone')){const toolbar=first.parentElement;const search=[...toolbar.querySelectorAll('button')].find(b=>/^buscar$/.test(normal(text(b)).replace(/^search /,'')));if(search){config.apply=search;search.dataset.igFilterSource='true';}}
    if(first.id==='painelFiltrosVendas'){const toolbar=root.querySelector('.vendas-master-toolbar');config.apply=toolbar?.querySelector('.vendas-search-btn');if(config.apply)config.apply.dataset.igFilterSource='true';}
    if(first.matches('.vendedor-clientes-chips')){const native=root.querySelector('.vendedor-filtros-body');if(native&&!owners.has(native)){sources.push(native);config.apply=root.querySelector('.vendedor-filtros-actions .primary-btn');}}
    // Busca do mesmo conjunto de filtros (sem mover controles ou perder listeners).
    if(first.id==='filtrosCobrancasVendedor'){
      const toolbar=root.querySelector('#abaCobrancas > .vendedor-operacao-barra');
      const search=toolbar?.querySelector('label[for="buscaCobrancaInput"]');
      if(search)sources.push(search);
      // Aplicar filtros usa o controle interno da gaveta; a busca não tem botão.
      config.apply=null;
    }
    // Em Vendas a busca é dinâmica: só a gaveta de filtros acompanha a
    // barra compacta, sem botão Buscar ou ação de consulta manual.
    if(first.id==='filtrosVendasVendedor'){
      const toolbar=root.querySelector('#abaVendasDia > .vendedor-vendas-barra');
      const search=toolbar?.querySelector('label[for="buscaVendaVendedorInput"]');
      if(search)sources.push(search);
      // O botão Aplicar filtros permanece na gaveta, mas a barra não tem Buscar.
      config.apply=null;
    }
    if(first.id==="movuFilters"){
      const toolbar=first.previousElementSibling;const search=toolbar?.querySelector('.movu-search');if(search)sources.push(search);config.apply=toolbar?.querySelector('.primary-btn');if(config.apply)config.apply.dataset.igFilterSource="true";
    }
    if(first.matches('.cx-filter-options')){const search=first.previousElementSibling;if(search?.matches('.cx-searchbar'))sources.push(search);}
    const triggerCandidates=[...root.querySelectorAll('button,summary')].filter(button=>!sources.some(s=>s.contains(button))&&!button.closest('[data-ig-filter-source],.ig-filter-layer')&&/filtros|filtrar/.test(normal(text(button))));
    let trigger=first.matches(".ig-filter-standalone")?null:first.id==="dashboardPeriodoPopover"?document.getElementById("dashboardPeriodoTrigger"):triggerCandidates.find(button=>{
      const nearby=first.parentElement;return nearby.contains(button)&&!button.closest('[data-ig-filter-trigger]');
    });
    if(!trigger){trigger=document.createElement("button");trigger.type="button";trigger.className="ghost-btn ig-filter-trigger";trigger.textContent="Filtros";first.before(trigger);config.generated=true;}
    config.trigger=trigger;trigger.dataset.igFilterTrigger="true";trigger.setAttribute("aria-haspopup","dialog");trigger.setAttribute("aria-expanded","false");
    for(const source of sources){source.dataset.igFilterSource="true";owners.set(source,config);source.querySelectorAll(controls).forEach(el=>{if(!el.id)el.dataset.igFilterField="field-"+(++sequence);});}
    configs.add(config);
  }
  // Um único botão compacto para abrir filtros. O resumo do Dashboard
  // conserva o período legível; a seleção e os listeners não são alterados.
  function padronizarBotaoFiltro(button){
    if(!button||button.id==="dashboardPeriodoTrigger"||button.closest(".ig-filter-layer")||button.matches("[data-ig-filter-apply],[data-ig-filter-cancel]"))return;
    if(!button.hasAttribute("data-av-filter-button"))button.setAttribute("data-av-filter-button","");
    if(!button.hasAttribute("aria-label"))button.setAttribute("aria-label","Filtros");
    if(!button.hasAttribute("title"))button.title="Filtros";
  }
  function atualizarBadgeFiltro(config){
    const b=config.trigger;if(!b||b.id==="dashboardPeriodoTrigger"||b.classList.contains("vendas-filter-btn")||b.querySelector(".indicacoes-filter-badge"))return;
    const grupos=new Set();
    for(const f of fields(config)){
      if(f===config.search?.original||f.type==="search"||f.disabled||f.type==="hidden")continue;
      if(f.matches("input[type=checkbox],input[type=radio]")){if(f.checked)grupos.add(f.name||"opcoes");continue;}
      const v=normal(f.value).trim();if(!v||["todos","todas","all","qualquer","sem filtro","*"].includes(v))continue;
      if(f.type==="date")grupos.add("periodo");else if(f.type==="time")grupos.add("hora");else grupos.add(f.id||f.name||"criterio");
    }
    const n=String(grupos.size);
    if(grupos.size){if(b.dataset.avFilterCount!==n)b.dataset.avFilterCount=n;}
    else if(b.hasAttribute("data-av-filter-count"))b.removeAttribute("data-av-filter-count");
  }
  function scan(){
    scheduled=false;
    for(const config of configs)if(!config.sources.every(source=>source.isConnected)){if(current?.config===config)close(false);for(const source of config.sources){owners.delete(source);source.removeAttribute("data-ig-filter-source");}config.apply?.removeAttribute("data-ig-filter-source");config.trigger.removeAttribute("data-ig-filter-trigger");if(config.search?.bar.isConnected){config.search.bar.before(config.trigger);if(config.clear)config.search.bar.before(config.clear);config.search.bar.remove();}if(config.generated)config.trigger.remove();configs.delete(config);}
    const found=[...document.querySelectorAll(SELECTORS.join(','))].filter(el=>!el.closest('[data-caixas-supervisao]')&&!el.closest('[data-ig-native-query]')&&!el.closest('#indicacoesModuloMasterLocalBase,#captacao[data-ig-native-query]')&&!owners.has(el)&&!el.parentElement?.closest('[data-ig-filter-source]')&&!el.closest('.vendedor-clientes-gestao,.ig-filter-layer,form,.cliente-modal,.vendedor-filtros-side,.modal-content')&&(!el.closest('.drawer-side,.drawer-content')||el.matches('.insight-filters'))&&(el.closest('main')||el.id==='dashboardPeriodoPopover')&&(el.querySelector(controls)||el.matches('.vendedor-clientes-chips,.cfe-work-queue')));
    for(const node of found){if(owners.has(node)||found.some(parent=>parent!==node&&parent.contains(node)))continue;
      const group=[node];
      if(node.matches('.cfe-work-queue,.cfe-compact-filters,.cfe-premium-filter-panel')){const panel=node.closest('.unified-panel');if(panel)group.push(...[...panel.querySelectorAll('.cfe-work-queue,.cfe-compact-filters,.cfe-premium-filter-panel')].filter(s=>s!==node&&!owners.has(s)));}
      if(node.matches('.unified-filterbar')){let next=node.nextElementSibling;while(next?.matches('.unified-filterbar')){group.push(next);next=next.nextElementSibling;}}
      register(group);
    }
    document.querySelectorAll('main input[type=search],main input[placeholder],main input[id*=filtro i],main select[aria-label],main select[id*=filtro i],main [data-cx-records]').forEach(field=>{
      // Caixas já possui pesquisa dinâmica e filtros nativos; não duplicar Buscar/Filtros.
      if(field.matches('[data-ig-period-ui]'))return;
      if(field.closest('[data-caixas-supervisao]'))return;
      if(field.closest('[data-ig-native-query]'))return;
      if(field.matches('input[placeholder]')&&field.type!=='search'&&!/buscar|pesquis|filtrar/.test(normal(field.placeholder))&&!/filtro/i.test(field.id))return;
      if(field.closest('.vendedor-clientes-gestao,.integro-chat,.ig-querybar,[data-ig-filter-source],.ig-filter-layer,form,.drawer-side,.drawer-content,.cliente-modal,.modal-content,.vendedor-filtros-side'))return;
      const context=field.closest('.unified-panel,.section-card,.panel,[data-cfe-view],.screen')||field.parentElement;
      const config=[...configs].find(c=>c.sources[0].closest('.unified-panel,.section-card,.panel,[data-cfe-view],.screen')===context);
      const wrapper=document.createElement('div');wrapper.className='ig-filter-standalone';const anchor=field.closest('label')||field;anchor.before(wrapper);wrapper.append(anchor);
      if(config){config.sources.push(wrapper);wrapper.dataset.igFilterSource='true';owners.set(wrapper,config);if(!field.id)field.dataset.igFilterField='field-'+(++sequence);}
      else{register([wrapper]);const c=owners.get(wrapper);if(c?.generated&&field.type==='search')c.trigger.textContent='Buscar';}
    });
    configs.forEach(config=>{queryBar(config);padronizarBotaoFiltro(config.trigger);atualizarBadgeFiltro(config);});
    document.querySelectorAll('main button[aria-label*="iltro"],main button[title*="iltro"],main button.vendas-filter-btn,main button.indicacoes-filter-action,main button.estrutura-filter-btn,main button.mgui-filter-btn,main button.mgdp-filter-btn,main button[data-cx-filter],main button.cfe-filter-btn').forEach(b=>{
      const t=normal(b.getAttribute("aria-label")||b.title||text(b));
      if(/^(filtros|filtrar)( |$)/.test(t))padronizarBotaoFiltro(b);
    });
    padronizarFiltrosNativos();
  }
  function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(scan);}}
  document.addEventListener('click',event=>{
    if(applying||event.target.closest('.ig-filter-layer'))return;
    const button=event.target.closest('[data-ig-filter-trigger]');if(!button)return;
    const config=[...configs].find(item=>item.trigger===button);if(!config)return;
    event.preventDefault();event.stopImmediatePropagation();open(config,button);
  },true);
  document.addEventListener('integro-tela-alterada',()=>{opening++;close(false);schedule();});
  const watchedFilters=SELECTORS.join(",")+",[data-ig-filter-source],[data-ig-native-period],.av-insight-filters,.clientes-periodo-filtro,.clientes-filtros-body,.vendedor-filtros-body,.vendedor-filtros-periodo,.indicacoes-filtros-body,.movu-filters,input[type=search],input[placeholder],input[id*=filtro i],select[aria-label],select[id*=filtro i],[data-cx-records],button[aria-label*=iltro],button[title*=iltro],button.vendas-filter-btn,button.indicacoes-filter-action,button.estrutura-filter-btn,button.mgui-filter-btn,button.mgdp-filter-btn,button[data-cx-filter],button.cfe-filter-btn";
  function filterMutation(records){
    if(records.some(record=>{
      // O valor/label de opção de filtro existente pode ter mudado.
      if(record.target.closest?.(watchedFilters))return true;
      return [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.matches(watchedFilters)||node.querySelector(watchedFilters)));
    }))schedule();
  }
  function start(){if(document.body?.dataset.integroPage==='login')return;scan();new MutationObserver(filterMutation).observe(document.body,{childList:true,subtree:true});}
  global.IntegroFilterDrawer={scan,close,apply,padronizarPeriodo,get isOpen(){return !!current;}};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
