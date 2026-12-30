(function (global) {
  "use strict";
  if (global.__INTEGRO_CFE_UI_V272__) return;
  global.__INTEGRO_CFE_UI_V272__ = true;

  const state={mounted:false,forceAccess:false,tab:"dashboard",calendarOffset:0,calendarZoom:false,accounts:[],payments:[],suppliers:[],categories:[],costCenters:[],companies:[],bankAccounts:[],recurrences:[],reminders:[],audit:[],requests:[],budgets:[],responsibles:[],filters:{status:"",type:"",company:"",supplier:"",category:"",costCenter:"",responsible:"",start:"",end:"",search:""},report:{chart:"bars"},overview:newOverview()};
  let pendingApproval=null;
  const S=()=>global.IntegroControleFinanceiro, U=()=>global.IntegroModuloUtils, W=()=>global.IntegroV27FinanceWorkflows;
  const currentUser=()=>global.State?.getUsuario?.()||global.usuarioLogado||global.currentUserData||{};
  const authUid=()=>global.firebase?.auth?.().currentUser?.uid||currentUser().authUid||"";
  const profile=()=>global.IntegroAcesso?.acessoUsuario?.(currentUser())?.perfil||String(currentUser().tipoUsuario||currentUser().cargoChave||"").toLowerCase();
  const permissions=()=>(currentUser().usarPermissoesPersonalizadas===true?currentUser().permissoesUsuario:currentUser().permissoes)?.controleFinanceiro||{};
  function access(){const u=currentUser(),p=profile(),perms=permissions(),master=p==="master_local",manager=master||p==="gerente",finance=["financeiro","supervisor_financeiro"].includes(p),canView=master||perms.ver===true;
    const allow=(key,legacy=false)=>canView&&(master||perms[key]===true||(u.usarPermissoesPersonalizadas!==true&&!Object.prototype.hasOwnProperty.call(perms,key)&&legacy));
    return{profile:p,master,manager,finance,canView,canRequestCreation:allow("solicitar_criacao",false),canEdit:allow("editar",manager||finance),canPay:allow("baixar",manager||finance),canAttach:allow("anexar",manager||finance||perms.editar===true||perms.baixar===true),canConfigure:allow("configurar",manager||finance||perms.editar===true),canApprove:allow("aprovar",manager||p==="supervisor_financeiro"||u.responsavelFinanceiro===true),canExport:allow("exportar",manager||u.responsavelFinanceiro===true),canReverse:manager&&allow("estornar",true)};}
  const canManageLaunches=()=>access().canEdit||access().canRequestCreation;
  const requestOnlyCreation=()=>!access().canEdit&&access().canRequestCreation;
  const root=()=>document.getElementById("controleFinanceiroEmpresarialRoot");
  const settingsCatalog=()=>false; // Cadastros pertencem ao Controle Financeiro.
  const isCatalogTab=tab=>["cadastros","fornecedores"].includes(tab);
  const financeGroup=tab=>["contas","calendario"].includes(tab)?"dashboard":tab==="fornecedores"?"cadastros":tab;
  const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const moneyFormatter=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
  const money=c=>moneyFormatter.format(Number(c||0)/100);
  const isoFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}),brFormatter=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo"});
  const today=()=>isoFormatter.format(new Date());
  const dateLabel=iso=>{if(!iso)return"-";const d=new Date(`${String(iso).slice(0,10)}T12:00:00-03:00`);return Number.isNaN(d.getTime())?esc(iso):brFormatter.format(d);};
  const addDays=(iso,n)=>{const d=new Date(`${iso}T12:00:00-03:00`);d.setDate(d.getDate()+Number(n||0));return isoFormatter.format(d);};
  const statusOf=a=>a.statusV27||S()?.normalizeStatusV27?.(a)||({A_VENCER:"AGUARDANDO_VENCIMENTO",VENCIDA:"VENCIDO",PARCIALMENTE_PAGA:"PAGAMENTO_PARCIAL",PAGA:"PAGO"})[a.statusCalculado||a.status]||a.statusCalculado||a.status||"AGUARDANDO_VENCIMENTO";
  const labelStatus=s=>({AGUARDANDO_VENCIMENTO:"Aguardando vencimento",PROXIMO_VENCIMENTO:"Próximo vencimento",VENCE_HOJE:"Vence hoje",VENCIDO:"Vencido",PAGAMENTO_PARCIAL:"Pagamento parcial",PAGO:"Pago",CANCELADA:"Cancelada"})[s]||s||"-";
  const badgeClass=s=>s==="VENCIDO"?"erro":(["VENCE_HOJE","PAGAMENTO_PARCIAL","PROXIMO_VENCIMENTO"].includes(s)?"aviso":(s==="PAGO"?"ok":""));
  const selected=(list,id)=>list.find(x=>String(x.id)===String(id));
  const optionList=(list,current="",label=x=>x.nome||x.nomeFantasia||x.email||x.banco||"Item")=>list.filter(x=>x.ativo!==false).map(x=>`<option value="${esc(x.id||x.authUid)}"${String(x.id||x.authUid)===String(current)?" selected":""}>${esc(label(x))}</option>`).join("");
  const notify=(message,type="info")=>U()?.notify?.(message,type);
  const isOperationalMode=()=>!document.getElementById("financeiro")?.classList.contains("active") && document.getElementById("financeiro")?.style.display!=="block";
  const config=()=>global.configuracoesEmpresa||global.configEmpresa||{};

  function mount(force=false){const host=root(),a=access();if(isOperationalMode())return false;if(!host||!a.canView){if(host)host.replaceChildren();return false;}const tabs=[["dashboard","dashboard","Visão geral"],...(canManageLaunches()?[["lancamentos","receipt_long","Lançamentos"]]:[]),["fornecedores","storefront","Fornecedores"],["cadastros","tune","Cadastros"],["lembretes","notifications_active","Lembretes"],["relatorios","monitoring","Relatórios"],["aprovacoes","approval","Aprovações"],["auditoria","policy","Histórico"]];host.innerHTML=`<div class="unified-profile-module integro-shared-module" data-controle-financeiro-empresarial><header class="unified-profile-head integro-shared-header"><div><h2 data-cfe-heading>Controle Financeiro</h2><p data-cfe-subtitle>Financeiro empresarial independente dos caixas, vendas e movimentações operacionais.</p></div></header><nav class="unified-profile-tabs integro-shared-nav">${tabs.filter(([id])=>financeGroup(id)===id&&id!=="lembretes"&&id!=="auditoria"&&!(settingsCatalog()&&isCatalogTab(id))).map(([id,icon,label])=>`<button class="unified-profile-tab${id===financeGroup(state.tab)?" active":""}" type="button" data-cfe-tab="${id}" onclick="IntegroControleFinanceiroUI.openTab('${id}')"><span class="material-symbols-rounded">${icon}</span>${label}${id==="aprovacoes"?' <b id="cfeAprovacoesPendentes" hidden></b>':""}</button>`).join("")}</nav><div id="cfeStatus" class="unified-status"></div>${tabs.map(([id])=>`<section id="cfe${id[0].toUpperCase()+id.slice(1)}" data-cfe-view="${id}"${id!==state.tab?" hidden":""}></section>`).join("")}</div>`;const button=document.getElementById("cfeNovaConta");if(button)button.hidden=!canManageLaunches()||financeGroup(state.tab)!=="lancamentos";state.mounted=true;syncCatalogHeading();return true;}
  function setStatus(message="",type="info"){const el=document.getElementById("cfeStatus");if(!el)return;el.textContent=message;el.className=`unified-status${message?` show ${type}`:""}`;}
  async function ensureWorkflow(){if(global.IntegroV27FinanceWorkflows)return true;await new Promise((resolve,reject)=>{const existing=document.querySelector('script[data-cfe-workflow="1"]');if(existing){existing.addEventListener("load",resolve,{once:true});setTimeout(resolve,0);return;}const script=document.createElement("script");script.src="js/services/v27-finance-workflows.js?v=20261227-confirmacao-v1";script.dataset.cfeWorkflow="1";script.onload=resolve;script.onerror=reject;document.head.appendChild(script);});return Boolean(global.IntegroV27FinanceWorkflows);}
  let loadScope="",currentLoad=null,reportConfirmation=null;
  const generationDrafts=new Map(),auxiliary=new Map();
  let loadGeneration=0,actionSequence=0;
  const auxMethods={
    catalogs:[["suppliers","listarFornecedores"],["categories","listarCategorias"],["costCenters","listarCentrosCusto"],["companies","listarEmpresas"]],
    banks:[["bankAccounts","listarContasBancarias"]],
    people:[["responsibles","listarResponsaveis"]],
    planning:[["recurrences","listarRecorrencias"],["budgets","listarOrcamentos"]],
    reminders:[["reminders","listarLembretes"]],
    requests:[["requests","listarSolicitacoes"]],
    history:[["audit","listarAuditoria"]]
  };
  const tabDependencies={cadastros:["catalogs","banks","planning"],fornecedores:["catalogs"],lembretes:["reminders"],aprovacoes:["requests"],auditoria:["history"]};
  function auxReady(groups){return groups.every(group=>auxiliary.get(group)?.ready===true);}
  function ensureAux(group){
    const context=loadContext();
    if(!context||context!==loadScope||!access().canView||isOperationalMode())return Promise.resolve(false);
    const old=auxiliary.get(group);
    if(old?.ready||old?.pending)return old.promise;
    const job={pending:true,ready:false,promise:null};auxiliary.set(group,job);
    const current=()=>auxiliary.get(group)===job&&loadContext()===context&&loadScope===context&&access().canView;
    job.promise=(async()=>{
      try{
        if(!current())return false;
        const workflow=group==="people"&&canManageLaunches()?ensureWorkflow():Promise.resolve(true);
        const [pairs]=await Promise.all([Promise.all(auxMethods[group].map(async ([key,method])=>{
          const svc=S(),fn=svc?.[method];
          const optional=["listarOrcamentos","listarSolicitacoes","listarResponsaveis"].includes(method);
          if(typeof fn!=="function"&&!optional)throw Error("Consulta financeira indisponível.");
          const rows=group==="people"&&!canManageLaunches()?[]:typeof fn==="function"?await fn.call(svc,...(group==="requests"?[{todas:access().canApprove}]:[])):[];
          if(!Array.isArray(rows))throw Error("Resposta incompleta do Controle Financeiro.");
          return [key,rows];
        })),workflow]);
        if(!current())return false;
        Object.assign(state,Object.fromEntries(pairs));job.ready=true;
        if(group==="requests")updateApprovalBadge();
        return true;
      }catch(error){if(current())job.error=error;return false;}
      finally{job.pending=false;}
    })();
    return job.promise;
  }
  function creationContextReady(){const context=loadContext();return Boolean(context&&context===loadScope&&canManageLaunches()&&!isOperationalMode());}
  function withAux(groups,run,ready=financeConfirmed,title="Detalhes"){
    const sequence=++actionSequence,context=loadContext(),tab=state.tab;
    if(!ready())return false;
    if(auxReady(groups))return run();
    const marker="cfeAuxPending"+sequence;
    U().openDrawer(title,"",`<div id="${marker}" class="unified-empty" role="status"><strong>Carregando dados…</strong></div>`);
    const host=document.getElementById(marker);
    return Promise.all(groups.map(ensureAux)).then(results=>{
      if(sequence!==actionSequence||context!==loadContext()||tab!==state.tab||!ready()||(host&&(host.isConnected===false||document.getElementById(marker)!==host||host.closest?.("#drawer")?.classList.contains("show")===false)))return false;
      if(results.some(ok=>!ok)){
        if(host){host.textContent="Não foi possível confirmar os dados. ";const retry=document.createElement("button");retry.type="button";retry.className="ghost-btn";retry.textContent="Tentar novamente";retry.onclick=()=>withAux(groups,run,ready,title);host.appendChild(retry);}
        return false;
      }
      return run();
    });
  }
  function updateApprovalBadge(){
    const badge=document.getElementById("cfeAprovacoesPendentes");if(!badge)return;
    const count=state.requests.filter(r=>r.status==="PENDENTE"&&(access().canApprove||r.solicitanteAuthUid===authUid()||r.responsavelNovoAuthUid===authUid())).length;
    badge.hidden=count===0;badge.textContent=count?String(count):"";
  }
  function loadContext(){
    const user=currentUser(),uid=authUid();
    const tenant=global.State?.getTenantId?.()||user.clientePlataformaId||user.tenantId||user.empresaId||"";
    const userTenant=user.clientePlataformaId||user.tenantId||user.empresaId;
    if(!uid||!tenant||(user.authUid&&user.authUid!==uid)||(userTenant&&userTenant!==tenant))return "";
    return JSON.stringify([uid,tenant,profile(),permissions(),user.permissoesCargo||null,user.responsavelFinanceiro===true]);
  }
  function clearLoadedContext(){
    for(const key of ["accounts","payments","suppliers","categories","costCenters","companies","bankAccounts","recurrences","reminders","audit","requests","budgets","responsibles"])state[key]=[];
    for(const key of Object.keys(state.filters))state.filters[key]="";
    state.overview=newOverview();state.tab="dashboard";state.calendarOffset=0;state.calendarZoom=false;state.mounted=false;pendingApproval=null;generationDrafts.clear();auxiliary.clear();loadGeneration++;actionSequence++;
    const host=root();if(host)host.innerHTML="";
  }
  function prepareLaunches(){
    const context=loadContext();
    if(!context||!canManageLaunches()||isOperationalMode()||!S())return false;
    if(context!==loadScope){loadScope=context;currentLoad=null;reportConfirmation=null;clearLoadedContext();}
    if((!state.mounted||(root()?.querySelector&&!root().querySelector("[data-controle-financeiro-empresarial]")))&&!mount())return false;
    return creationContextReady();
  }
  async function load(force=false,{afterPayment=false,retroactive=false}={}){
    const context=loadContext();
    if(context!==loadScope||!access().canView){loadScope=context;currentLoad=null;reportConfirmation=null;clearLoadedContext();}
    if(!context||isOperationalMode()||!access().canView){currentLoad=null;return false;}
    if(currentLoad?.context===context&&!afterPayment)return currentLoad.promise;
    if((!state.mounted||(root()?.querySelector&&!root().querySelector("[data-controle-financeiro-empresarial]")))&&!mount(force))return false;
    if(!S()){setStatus("Serviço do Controle Financeiro não carregado.","err");return false;}
    const operation={context,promise:null,generation:++loadGeneration};currentLoad=operation;
    // Não mostrar totais antigos como confirmados após um novo carregamento.
    reportConfirmation=null;actionSequence++;
    if(afterPayment){
      auxiliary.delete("reminders");auxiliary.delete("requests");auxiliary.delete("history");
    }else auxiliary.clear();
    const current=()=>currentLoad===operation&&loadGeneration===operation.generation&&loadContext()===context&&access().canView&&!isOperationalMode();
    setStatus("Atualizando dados financeiros…");
    if(tabDependencies[state.tab])renderActiveTab();
    operation.promise=(async()=>{
      try{
        // Contas e baixas precisam continuar sendo confirmadas integralmente no servidor.
        // Iniciar as consultas essenciais antes de disputar a conexão com dados auxiliares.
        const essential=Promise.all([S().listarContas(),S().listarPagamentos()]);
        void ensureWorkflow().catch(()=>{});
        const [accounts,payments]=await essential;
        if(!current())return false;
        Object.assign(state,{accounts,payments});
        reportConfirmation={context,operation};
        setStatus("");
        // Renderizar apenas a tela ativa; histórico, orçamento, recorrências e lembretes sob demanda.
        const rendered=renderActiveTab();
        // Prefetch dos cadastros pequenos depois da primeira renderização.
        if(!afterPayment)for(const group of ["catalogs","banks","people","requests"])void ensureAux(group);
        else if(retroactive)void ensureAux("requests");
        document.dispatchEvent(new CustomEvent("integro-controle-financeiro-atualizado",{detail:{accounts:accounts.length,payments:payments.length}}));
        if(currentLoad===operation)currentLoad=null;
        return await rendered;
      }catch(error){
        if(current()){reportConfirmation=null;renderDashboard();renderLaunches();renderReports();if(tabDependencies[state.tab])renderActiveTab();console.error("ERRO_CONTROLE_FINANCEIRO",error);setStatus(error.message||"Falha ao carregar o controle financeiro.","err");const status=document.getElementById("cfeStatus");if(status?.appendChild){const retry=document.createElement("button");retry.type="button";retry.className="ghost-btn";retry.textContent="Tentar novamente";retry.onclick=()=>load(true);status.appendChild(retry);}}
        return false;
      }finally{if(currentLoad===operation)currentLoad=null;}
    })();
    return operation.promise;
  }

  const kpi=(label,value,hint,onclick="")=>`<div class="unified-kpi" data-av-report-tone="${/receb|entrada/i.test(label)?"income":/pagar|pagamento|saída/i.test(label)?"expense":/resultado/i.test(label)?"result":"neutral"}"${onclick?` onclick="${onclick}" style="cursor:pointer"`:""}><small>${esc(label)}</small><strong>${money(value)}</strong><span>${esc(hint)}</span></div>`;
  // O resumo é uma agenda para planejamento, não uma soma de todos os vencimentos futuros.
  function newOverview(){return {period:"HOJE",dateExplicit:false,start:"",end:"",type:"",status:"",category:"",responsible:"",company:"",supplier:"",costCenter:"",search:"",section:"TODOS",all:false,view:"cards"};}
  function overviewPeriod(){
    const f=state.overview,t=today();
    if(f.period==="CUSTOM")return {start:f.start,end:f.end};
    if(f.period==="MES"){const [y,m]=t.split("-").map(Number);return {start:t.slice(0,7)+"-01",end:new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)};}
    return {start:t,end:f.period==="7DIAS"?addDays(t,6):t};
  }
  function overviewStatus(a,t){
    const s=statusOf(a);
    if(["PAGO","CANCELADA","PAGAMENTO_PARCIAL"].includes(s))return s;
    if(a.vencimento&&a.vencimento<t)return "VENCIDO";
    if(a.vencimento===t)return "VENCE_HOJE";
    return S()?.normalizeStatusV27?.(a,{today:t})||s;
  }
  function overviewData(){
    const f=state.overview,t=today(),{start,end}=overviewPeriod(),inPeriod=d=>Boolean(d&&(!start||d>=start)&&(!end||d<=end));
    const normalizeSearch=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");
    const terms=normalizeSearch(f.search).trim().split(/\s+/).filter(Boolean);
    const statuses=new Map(),statusFor=a=>{if(!statuses.has(a))statuses.set(a,overviewStatus(a,t));return statuses.get(a);};
    const searchDates=new Map();
    if(terms.length)for(const p of state.payments){if(p.estornado===true||!p.dataPagamento)continue;const date=String(p.dataPagamento).slice(0,10),dates=searchDates.get(p.contaId)||[];dates.push(date,dateLabel(date));searchDates.set(p.contaId,dates);}
    const matchesSearch=a=>{if(!terms.length)return true;const status=statusFor(a),due=a.vencimento;
      const text=normalizeSearch([a.descricao,a.fornecedorNome,a.categoriaNome,a.responsavelNome,a.empresaNome,a.tipoMovimento,a.tipoMovimento==="RECEBER"?"A receber entrada":"A pagar saída",status,labelStatus(status),eventTone(a)[1],due,dateLabel(due),!["PAGO","CANCELADA"].includes(status)?"em aberto pendente":"",status==="PAGO"?"paga quitada recebido":"",status==="PAGAMENTO_PARCIAL"?"parcial "+(due<t?"vencido atraso":due===t?"vence hoje":"" ):"",...(searchDates.get(a.id)||[])].join(" "));
      return terms.every(term=>text.includes(term));};
    const rows=state.accounts.filter(a=>(!f.type||(a.tipoMovimento||"PAGAR")===f.type)&&(!f.status||statusFor(a)===f.status||(f.status==="VENCIDO"&&statusFor(a)==="PAGAMENTO_PARCIAL"&&a.vencimento<t)||(f.status==="VENCE_HOJE"&&statusFor(a)==="PAGAMENTO_PARCIAL"&&a.vencimento===t))&&
      (!f.category||a.categoriaId===f.category)&&(!f.responsible||a.responsavelAuthUid===f.responsible)&&(!f.company||a.empresaId===f.company)&&
      (!f.supplier||a.fornecedorId===f.supplier)&&(!f.costCenter||a.centroCustoId===f.costCenter)&&
      matchesSearch(a));
    const active=rows.filter(a=>!["PAGO","CANCELADA"].includes(statusFor(a)));
    const due=active.filter(a=>inPeriod(a.vencimento));
    const payable=due.filter(a=>(a.tipoMovimento||"PAGAR")==="PAGAR"),receivable=due.filter(a=>a.tipoMovimento==="RECEBER");
    // Vencidas ficam visíveis mesmo no recorte Hoje/7 dias/mês. No período personalizado, respeitam as datas.
    const overdue=active.filter(a=>a.vencimento&&a.vencimento<t&&(f.period!=="CUSTOM"||inPeriod(a.vencimento)));
    const paymentsByAccount=new Map(),todayPayments=new Map();
    for(const p of state.payments){
      if(p.estornado===true)continue;
      const date=String(p.dataPagamento||"").slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
      const row=paymentsByAccount.get(p.contaId)||{last:"",total:0,valid:true};
      const cents=p.valorEfetivoCentavos??p.valorPagoCentavos;
      if(date===t){const entry=todayPayments.get(p.contaId)||{value:0,valid:true};if(!Number.isSafeInteger(cents)||cents<0)entry.valid=false;else entry.value+=cents;todayPayments.set(p.contaId,entry);}
      if(date>row.last)row.last=date;
      if(inPeriod(date)){if(!Number.isSafeInteger(cents)||cents<0)row.valid=false;else row.total+=cents;}
      paymentsByAccount.set(p.contaId,row);
    }
    const paid=rows.filter(a=>statusFor(a)==="PAGO"&&inPeriod(paymentsByAccount.get(a.id)?.last));
    const paidTotal=paid.every(a=>paymentsByAccount.get(a.id).valid)?paid.reduce((n,a)=>n+paymentsByAccount.get(a.id).total,0):null;
    const sum=list=>list.every(a=>Number.isSafeInteger(a.saldoCentavos)&&a.saldoCentavos>=0)?list.reduce((n,a)=>n+a.saldoCentavos,0):null;
    // A pesquisa explícita no recorte padrão encontra contas de qualquer data;
    // demais períodos selecionados continuam restringindo a consulta.
    const found=terms.length?(f.period==="HOJE"&&!f.dateExplicit?rows:rows.filter(a=>inPeriod(a.vencimento)||inPeriod(paymentsByAccount.get(a.id)?.last))):null;
    const all=found||[...new Map([...due,...overdue,...paid,...(f.status==="CANCELADA"?rows.filter(a=>inPeriod(a.vencimento)):[])].map(a=>[a.id,a])).values()];
    const sevenEnd=addDays(t,7),paidToday=rows.filter(a=>todayPayments.has(a.id)),dueToday=active.filter(a=>a.vencimento===t),nextSeven=active.filter(a=>a.vencimento>t&&a.vencimento<=sevenEnd),late=active.filter(a=>a.vencimento&&a.vencimento<t);
    const paidTodayAmount=paidToday.every(a=>todayPayments.get(a.id).valid)?paidToday.reduce((total,a)=>total+todayPayments.get(a.id).value,0):null;
    return {start,end,payable,receivable,overdue,paid,all,sum,paidTotal,paidToday,dueToday,nextSeven,late,paidTodayAmount,todayPayments,paidDates:new Map(paid.map(a=>[a.id,paymentsByAccount.get(a.id).last]))};
  }
  function overviewResponsibles(){return [...new Map(state.accounts.filter(a=>a.responsavelAuthUid).map(a=>[a.responsavelAuthUid,{id:a.responsavelAuthUid,nome:a.responsavelNome||"Responsável sem nome"}])).values()].sort((a,b)=>a.nome.localeCompare(b.nome));}
  function openOverviewFilters(){return withAux(["catalogs"],renderOverviewFilters,financeConfirmed,"Filtros");}
  function renderOverviewFilters(){
    if(!financeConfirmed()||state.tab!=="dashboard")return;
    const f=state.overview,{start,end}=overviewPeriod(),responsibles=overviewResponsibles();
    const option=(v,label,current)=>`<option value="${esc(v)}"${v===current?" selected":""}>${esc(label)}</option>`;
    const select=(id,label,entries)=>`<label>${label}<select id="cfeOverview${id}">${entries}</select></label>`;
    U().openDrawer("Filtros","",`<form id="cfeOverviewFilterDrawer" class="cfe-overview-filtergrid cfe-overview-drawer-fields" onsubmit="event.preventDefault();IntegroControleFinanceiroUI.applyOverviewFilters()">
        <h3 class="cfe-filter-wide cfe-filter-heading">Período</h3>
        <input id="cfeOverviewPeriod" type="hidden" value="${esc(f.period)}">
        <div class="cfe-filter-wide cfe-quick-dates" aria-label="Atalhos de período">${[["HOJE","Hoje"],["ONTEM","Ontem"],["ULTIMOS_7","Últimos 7 dias"],["7DIAS","Próximos 7 dias"],["MES","Este mês"]].map(([id,label])=>`<button type="button" aria-pressed="${f.period===id}" data-cfe-date-preset="${id}" onclick="IntegroControleFinanceiroUI.selectOverviewQuickDate('${id}')">${label}</button>`).join("")}</div>
        <label>Data inicial<input type="date" id="cfeOverviewStart" value="${esc(start)}" onchange="IntegroControleFinanceiroUI.markOverviewCustomDate()"></label><label>Data final<input type="date" id="cfeOverviewEnd" value="${esc(end)}" onchange="IntegroControleFinanceiroUI.markOverviewCustomDate()"></label>
        <h3 class="cfe-filter-wide cfe-filter-heading">Lançamentos</h3><div class="cfe-movement-filter"><span>Movimento</span><input type="hidden" id="cfeOverviewType" value="${esc(f.type)}"><details class="cfe-movement-options"><summary id="cfeMovementSummary">${f.type==="PAGAR"?"Saídas":f.type==="RECEBER"?"Entradas":"Entradas e saídas"}</summary><div><label><input type="checkbox" id="cfeMovementIn" ${f.type!=="PAGAR"?"checked":""} onchange="IntegroControleFinanceiroUI.updateOverviewMovement()">Entradas</label><label><input type="checkbox" id="cfeMovementOut" ${f.type!=="RECEBER"?"checked":""} onchange="IntegroControleFinanceiroUI.updateOverviewMovement()">Saídas</label></div></details></div>
        ${select("Status","Situação",option("","Todas",f.status)+["AGUARDANDO_VENCIMENTO","PROXIMO_VENCIMENTO","VENCE_HOJE","VENCIDO","PAGAMENTO_PARCIAL","PAGO","CANCELADA"].map(s=>option(s,labelStatus(s),f.status)).join(""))}
        ${select("Category","Categoria",option("","Todas",f.category)+optionList(state.categories,f.category))}
        ${select("Responsible","Responsável",option("","Todos",f.responsible)+optionList(responsibles,f.responsible))}
        ${select("Company","Empresa",option("","Todas",f.company)+optionList(state.companies,f.company))}
        ${select("Supplier","Fornecedor",option("","Todos",f.supplier)+optionList(state.suppliers,f.supplier))}
        ${select("CostCenter","Centro de custo",option("","Todos",f.costCenter)+optionList(state.costCenters,f.costCenter))}


        <div class="cfe-overview-filteractions"><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.clearOverviewFilters()">Limpar</button><button type="submit" class="primary-btn">Aplicar filtros</button></div>
      </form>`);
    const close=document.querySelector?.("#drawer:has(#cfeOverviewFilterDrawer) .drawer-close");
    if(close){close.textContent="×";close.setAttribute("aria-label","Fechar filtros");close.type="button";}
    const drawerBody=document.querySelector?.("#drawer:has(#cfeOverviewFilterDrawer) .drawer-side-body");
    if(drawerBody)drawerBody.scrollTop=0;
  }
  function updateOverviewMovement(){
    const incoming=document.getElementById("cfeMovementIn")?.checked===true,outgoing=document.getElementById("cfeMovementOut")?.checked===true;
    const field=document.getElementById("cfeOverviewType"),summary=document.getElementById("cfeMovementSummary");
    if(field)field.value=incoming&&outgoing?"":incoming?"RECEBER":outgoing?"PAGAR":"NENHUM";
    if(summary)summary.textContent=incoming&&outgoing?"Entradas e saídas":incoming?"Entradas":outgoing?"Saídas":"Selecionar";
  }
  function markOverviewCustomDate(){
    const input=document.getElementById("cfeOverviewPeriod");if(input)input.value="CUSTOM";
    document.querySelectorAll?.("#cfeOverviewFilterDrawer [data-cfe-date-preset]").forEach(button=>button.setAttribute("aria-pressed","false"));
  }
  function selectOverviewQuickDate(period){
    if(!["HOJE","ONTEM","ULTIMOS_7","7DIAS","MES"].includes(period))return;
    const input=document.getElementById("cfeOverviewPeriod"),from=document.getElementById("cfeOverviewStart"),to=document.getElementById("cfeOverviewEnd");
    if(!input||!from||!to)return;
    if(period==="ONTEM"||period==="ULTIMOS_7"){
      const t=today();from.value=addDays(t,period==="ONTEM"?-1:-6);to.value=period==="ONTEM"?from.value:t;input.value="CUSTOM";
    }else{input.value=period;prepareOverviewPeriod(period);}
    document.querySelectorAll?.("#cfeOverviewFilterDrawer [data-cfe-date-preset]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.cfeDatePreset===period)));
  }
  function prepareOverviewPeriod(period){
    if(!["HOJE","7DIAS","MES","CUSTOM"].includes(period)||period==="CUSTOM")return;
    const t=today();let start=t,end=period==="7DIAS"?addDays(t,6):t;
    if(period==="MES"){const [y,m]=t.split("-").map(Number);start=t.slice(0,7)+"-01";end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);}
    const from=document.getElementById("cfeOverviewStart"),to=document.getElementById("cfeOverviewEnd");if(from)from.value=start;if(to)to.value=end;
  }
  function setOverviewPeriod(period){
    if(!["HOJE","7DIAS","MES","CUSTOM"].includes(period))return;
    const range=overviewPeriod();Object.assign(state.overview,{period,section:"TODOS",all:false,dateExplicit:true});
    if(period==="CUSTOM")Object.assign(state.overview,range);
    syncOverviewCalendar();renderDashboard();
  }
  function applyOverviewFilters(){
    const before=overviewPeriod(),get=(id,fallback)=>document.getElementById("cfeOverview"+id)?.value??fallback,f=state.overview;
    const start=get("Start",before.start),end=get("End",before.end),period=get("Period",f.period);
    if(get("Type",f.type)==="NENHUM"){notify("Selecione Entradas, Saídas ou ambas.","err");return;}
    if(start&&end&&start>end){notify("A data inicial deve ser anterior ou igual à final.","err");return;}
    let expected=before;
    if(["HOJE","7DIAS","MES"].includes(period)){const t=today(),[y,m]=t.split("-").map(Number);expected=period==="MES"?{start:t.slice(0,7)+"-01",end:new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)}:{start:t,end:period==="7DIAS"?addDays(t,6):t};}
    Object.assign(f,{dateExplicit:true,period:period!=="CUSTOM"&&["HOJE","7DIAS","MES"].includes(period)&&start===expected.start&&end===expected.end?period:"CUSTOM",start,end});
    for(const [key,id] of Object.entries({type:"Type",status:"Status",category:"Category",responsible:"Responsible",company:"Company",supplier:"Supplier",costCenter:"CostCenter"}))f[key]=get(id,f[key]);
    f.section="TODOS";f.all=false;syncOverviewCalendar();U()?.closeDrawer?.();renderDashboard();
  }
  function clearOverviewFilters(){const view=state.overview.view;state.overview=newOverview();state.overview.view=view;syncOverviewCalendar();U()?.closeDrawer?.();renderDashboard();}
  const overviewTitles={TODOS:"Lançamentos do período",PAGAR:"Contas a pagar no período",RECEBER:"Contas a receber no período",VENCIDO:"Vencido",PAGO:"Contas pagas no período",PAGO_HOJE:"Pago hoje",VENCE_HOJE:"Vence hoje",PROXIMOS_7:"Próximos 7 dias"};
  const overviewCardIds=["PAGO_HOJE","VENCE_HOJE","PROXIMOS_7","VENCIDO"];
  function selectOverviewCard(section,all=false){
    if(!Object.hasOwn(overviewTitles,section)||!financeConfirmed())return;
    const f=state.overview;
    if(f.view==="cards"&&(overviewCardIds.includes(section)||section==="TODOS")){
      f.section=!all&&f.section===section?"TODOS":section;f.all=all;renderDashboard(true);if(!all)document.querySelector?.(`[data-cfe-kpi="${section}"]`)?.focus?.({preventScroll:true});return;
    }
    f.section=section;f.all=all;if(!all&&f.view==="calendario")f.view="lista";renderDashboard();
    document.getElementById("cfeDashboardResults")?.scrollIntoView?.({block:"start",behavior:"smooth"});
  }
  function overviewKpi(id,label,value,hint,icon,tone){
    const expanded=state.overview.section===id;
    return `<button type="button" class="cfe-overview-kpi cfe-overview-${tone}" data-cfe-kpi="${id}" aria-expanded="${expanded}" aria-controls="cfeKpiPanel-${id}" aria-pressed="${expanded}" onclick="IntegroControleFinanceiroUI.selectOverviewCard('${id}')"><span class="cfe-overview-icon material-symbols-rounded" aria-hidden="true">${icon}</span><span class="cfe-overview-kpi-text"><small>${esc(label)}</small><span>${esc(hint)}</span></span><strong class="cfe-overview-kpi-value">${value==null?"Não confirmado":money(value)}</strong><span class="material-symbols-rounded cfe-overview-chevron" aria-hidden="true">${expanded?"expand_less":"chevron_right"}</span></button>`;
  }
  function overviewCardGroups(d){
    const f=state.overview,restrict=f.dateExplicit||f.period!=="HOJE";
    const range=day=>!restrict||Boolean(day&&(!d.start||day>=d.start)&&(!d.end||day<=d.end));
    const paid=d.paidToday.filter(()=>range(today())),due=d.dueToday.filter(a=>range(a.vencimento)),soon=d.nextSeven.filter(a=>range(a.vencimento)),late=d.late.filter(a=>range(a.vencimento));
    const paidValue=paid.every(a=>d.todayPayments.get(a.id)?.valid)?paid.reduce((n,a)=>n+d.todayPayments.get(a.id).value,0):null;
    return [
      ["PAGO_HOJE","Pago hoje",paidValue,paid,"check_circle","paid"],
      ["VENCE_HOJE","Vence hoje",d.sum(due),due,"schedule","today"],
      ["PROXIMOS_7","Próximos 7 dias",d.sum(soon),soon,"calendar_month","soon"],
      ["VENCIDO","Vencido",d.sum(late),late,"warning","late"]
    ];
  }
  function overviewCards(d){
    const f=state.overview,groups=overviewCardGroups(d);
    return `<div class="cfe-overview-kpis">${groups.map(([id,label,value,rows,icon,tone])=>{
      const expanded=f.section===id,ordered=[...rows].sort((a,b)=>String(a.vencimento).localeCompare(String(b.vencimento))),shown=f.all?ordered:ordered.slice(0,10);
      return `<section class="av-fin-priority cfe-overview-${tone}" data-av-priority="${id}">`+overviewKpi(id,label,value,rows.length+" lançamento(s)",icon,tone)+
        (expanded?`<div id="cfeKpiPanel-${id}" class="cfe-overview-expanded" data-cfe-expanded="${id}">${accountCards(shown,id==="PAGO_HOJE"?d.todayPayments:null)}${!f.all&&rows.length>10?`<button type="button" class="ghost-btn cfe-overview-more" onclick="IntegroControleFinanceiroUI.selectOverviewCard('${id}',true)">Exibir todos (${rows.length})</button>`:""}</div>`:"")+"</section>";
    }).join("")}</div>`;
  }
  function overviewDateLine(){
    const f=state.overview,{start,end}=overviewPeriod(),period=start?dateLabel(start):"Sem início";
    const range=period+(start===end?"":" a "+(end?dateLabel(end):"Sem fim"));
    return `<div class="cfe-overview-dateline"><span><span class="material-symbols-rounded" aria-hidden="true">today</span> Hoje, ${dateLabel(today())}</span>${f.period!=="HOJE"?`<small>Período: ${range}</small>`:''}${f.search&&f.period==="HOJE"&&!f.dateExplicit?'<small>Busca em todas as datas</small>':''}</div>`;
  }
  function overviewCommandbar(){
    const f=state.overview;
    const count=["type","status","category","responsible","company","supplier","costCenter"].filter(k=>f[k]).length+(f.period!=="HOJE"?1:0);
    const choices=[["cards","grid_view","Cards"],["contas","view_list","Lista"],["calendario","calendar_month","Calendário"]];
    const active=choices.find(([id])=>f.view===(id==="contas"?"lista":id))||choices[0];
    return `<div class="cfe-overview-command cfe-overview-searchbar" data-ig-native-query>
      <label class="cfe-query"><span class="material-symbols-rounded" aria-hidden="true">search</span><input id="cfeOverviewQuickSearch" type="search" aria-label="Pesquisar por nome, data ou status" placeholder="Pesquisar" value="${esc(f.search)}" oninput="IntegroControleFinanceiroUI.setOverviewSearch(this.value)"></label>
      <button type="button" class="ghost-btn cfe-compact-new cfe-query-action" aria-label="Filtros${count?" ("+count+")":""}" title="Filtros" onclick="IntegroControleFinanceiroUI.openOverviewFilters()"><span class="material-symbols-rounded" aria-hidden="true">tune</span><span class="cfe-action-label">Filtros</span>${count?`<b class="cfe-filter-count">${count}</b>`:""}</button>
      <details class="cfe-display-menu"><summary aria-label="Visualização: ${active[2]}" title="Visualização"><span class="material-symbols-rounded" aria-hidden="true">${active[1]}</span><span class="cfe-action-label">${active[2]}</span></summary><div class="cfe-display-options"><strong>Visualização</strong>${choices.map(([id,icon,label])=>`<button type="button" aria-pressed="${f.view===(id==="contas"?"lista":id)}" onclick="IntegroControleFinanceiroUI.selectFinanceView('${id}')"><span class="material-symbols-rounded" aria-hidden="true">${icon}</span>${label}</button>`).join("")}${access().canExport?'<button type="button" class="cfe-overview-export" onclick="IntegroControleFinanceiroUI.openExport(\'overview\')"><span class="material-symbols-rounded" aria-hidden="true">download</span>Exportar PDF ou Excel</button>':""}</div></details>
      </div>`;
  }
  function setOverviewSearch(value){
    if(!financeConfirmed()||state.tab!=="dashboard")return;
    state.overview.search=String(value??"");state.overview.section="TODOS";state.overview.all=false;
    if(state.overview.view==="cards"&&state.overview.search.trim()){const matching=overviewCardGroups(overviewData()).filter(g=>g[3].length);if(matching.length===1)state.overview.section=matching[0][0];}
    renderDashboard(true);
  }
  function openOverviewNew(){if(canManageLaunches()&&financeConfirmed())openTab("lancamentos");}
  function overviewSelection(d=overviewData(),section=state.overview.section){
    const groups={TODOS:d.all,PAGAR:d.payable,RECEBER:d.receivable,VENCIDO:d.late,PAGO:d.paid,PAGO_HOJE:d.paidToday,VENCE_HOJE:d.dueToday,PROXIMOS_7:d.nextSeven};
    return [...(groups[section]||d.all)].sort((a,b)=>String(a.vencimento).localeCompare(String(b.vencimento)));
  }
  function overviewList(rows,paidMap){
    if(!rows.length)return '<div class="unified-empty"><strong>Nenhum lançamento encontrado.</strong></div>';
    return `<div class="cfe-overview-table" role="region" aria-label="Lista de lançamentos" tabindex="0"><table class="cfe-overview-spreadsheet"><thead><tr><th scope="col">Conta</th><th scope="col">Vencimento</th><th scope="col">Situação</th><th scope="col">${paidMap?"Pago hoje":"Saldo"}</th></tr></thead><tbody>${rows.map(a=>{const [tone,label]=eventTone(a),p=paidMap?.get(a.id),value=p?(p.valid?money(p.value):"Não confirmado"):(accountAmount(a)==null?"Não informado":money(accountAmount(a)));return `<tr class="cfe-overview-listrow cfe-tone-${tone}" tabindex="0" data-cfe-detail="${esc(a.id)}" aria-label="Ver detalhes: ${esc(a.descricao)}"><td><strong>${esc(a.descricao)}</strong><small>${a.tipoMovimento==="RECEBER"?"A receber":"A pagar"} · ${esc(a.categoriaNome||"Sem categoria")}</small></td><td>${dateLabel(a.vencimento)}</td><td><span class="cfe-urgency">${esc(label)}${statusOf(a)==="PAGAMENTO_PARCIAL"?" · Parcial":""}</span></td><td><strong>${value}</strong></td></tr>`;}).join("")}</tbody></table></div>`;
  }
  function renderDashboard(keepSearch=false){
    const h=document.getElementById("cfeDashboard");if(!h)return;
    if(!financeConfirmed()){h.innerHTML=overviewCommandbar()+overviewDateLine()+unavailableFinance()+(state.overview.view==="calendario"?`<div id="cfeCalendario">${calendarContent({paidDates:new Map()},[])}</div>`:"");return;}
    const d=overviewData(),f=state.overview,list=overviewSelection(d),paidMap=f.section==="PAGO_HOJE"?d.todayPayments:null,shown=f.all?list:list.slice(0,10);
    const isCards=f.view==="cards";
    let kpis=isCards?overviewCards(d):'<div class="cfe-overview-kpis" hidden></div>';
    let results;
    if(isCards){
      const covered=new Set(overviewCardGroups(d).flatMap(g=>g[3]).map(a=>a.id));
      const explicit=f.search||f.dateExplicit||f.period!=="HOJE"||["type","status","category","responsible","company","supplier","costCenter"].some(k=>f[k]);
      const residual=explicit?d.all.filter(a=>!covered.has(a.id)):[],rest=f.all&&f.section==="TODOS"?residual:residual.slice(0,10);
      results=`<div class="cfe-overview-results" id="cfeDashboardResults">${residual.length?`<div class="unified-panel-head"><div><h3>Outros resultados</h3><p>${residual.length} lançamento(s)</p></div></div>${accountCards(rest)}${rest.length<residual.length?`<button type="button" class="ghost-btn cfe-overview-more" onclick="IntegroControleFinanceiroUI.selectOverviewCard('TODOS',true)">Exibir todos (${residual.length})</button>`:""}`:""}</div>`;
    }else{
      results=`<div class="unified-panel cfe-overview-results" id="cfeDashboardResults">${f.view==="calendario"&&f.section==="TODOS"?"":`<div class="unified-panel-head"><div><h3>${f.search&&f.section==="TODOS"?"Resultados da pesquisa":overviewTitles[f.section]}</h3>${f.view==="calendario"?"":`<p>${list.length} lançamento(s) · ${f.view==="graficos"?"Gráficos":"Lista"}</p>`}</div>${f.section!=="TODOS"?'<button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.selectOverviewCard(\'TODOS\')">Todos</button>':""}</div>`}
        ${f.view==="calendario"?`<div id="cfeCalendario">${calendarContent(d,list)}</div>`:f.view==="graficos"?overviewCharts(d,list):`<div id="cfeContas"><div id="cfeTabelaContas">${overviewList(shown,paidMap)}</div>${!f.all&&list.length>10?`<button type="button" class="ghost-btn cfe-overview-more" onclick="IntegroControleFinanceiroUI.selectOverviewCard('${f.section}',true)">Exibir todos (${list.length})</button>`:""}</div>`}</div>`;
    }
    const dateLine=overviewDateLine(),oldDate=h.querySelector?.(".cfe-overview-dateline"),oldKpis=h.querySelector?.(".cfe-overview-kpis"),oldResults=h.querySelector?.("#cfeDashboardResults");
    if(keepSearch&&oldDate&&oldKpis&&oldResults){oldDate.outerHTML=dateLine;oldKpis.outerHTML=kpis;oldResults.outerHTML=results;}else h.innerHTML=overviewCommandbar()+dateLine+kpis+results;
    bindAccountCards(h);
    h.querySelectorAll?.("[data-cfe-day]").forEach(button=>button.onclick=()=>openCalendarDay(button.dataset.cfeDay));
  }
  function overviewCharts(d,rows){
    const open=rows.filter(a=>!["PAGO","CANCELADA"].includes(overviewStatus(a,today())));
    const payable=d.sum(open.filter(a=>(a.tipoMovimento||"PAGAR")==="PAGAR"));
    const receivable=d.sum(open.filter(a=>a.tipoMovimento==="RECEBER"));
    const counts=new Map();
    for(const a of rows){const status=labelStatus(overviewStatus(a,today()));counts.set(status,(counts.get(status)||0)+1);}
    const max=Math.max(1,...counts.values());
    return `<div id="cfeOverviewCharts">${payable==null||receivable==null?'<div class="unified-empty">Saldos não confirmados para o gráfico.</div>':payReceiveChart({aPagarCentavos:payable,aReceberCentavos:receivable})}<div class="unified-panel cfe-compare-chart"><h3>Contas por situação</h3><p>Quantidade de lançamentos do recorte selecionado</p>${counts.size?[...counts].map(([label,n])=>`<div class="cfe-compare-row"><span>${esc(label)}</span><strong>${n}</strong><div class="cfe-compare-track"><div class="cfe-compare-receive" style="width:${n/max*100}%"></div></div></div>`).join(""):'<div class="unified-empty">Sem dados para o gráfico.</div>'}</div></div>`;
  }
  function renderLaunches(){
    const h=document.getElementById("cfeLancamentos");if(!h)return;
    if(!canManageLaunches()){h.innerHTML="";return;}
    // Cadastro novo não depende de carregar toda a carteira de contas e pagamentos.
    const ready=creationContextReady();
    if(ready)for(const group of ["catalogs","banks","people"])void ensureAux(group);
    h.innerHTML=`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Lançamentos</h3><p>${requestOnlyCreation()?"Solicite contas únicas ou parceladas. A conta somente será efetivada após aprovação.":"Cadastre contas a pagar ou a receber, inclusive lançamentos parcelados e recorrentes."}</p></div><button type="button" id="cfeNovaConta" class="primary-btn cfe-compact-new" onclick="IntegroControleFinanceiroUI.openAccount()" ${ready?"":"disabled"}><span class="material-symbols-rounded" aria-hidden="true">add</span>${requestOnlyCreation()?"Solicitar lançamento":"Novo lançamento"}</button></div>${ready?"":unavailableFinance()}</div>`;
  }
  function filteredAccounts(options={}){const f=state.filters,term=String(f.search||"").toLowerCase(),ignorePeriod=options.ignorePeriod===true;return state.accounts.filter(a=>{const st=statusOf(a),type=a.tipoMovimento||"PAGAR";return(!f.status||st===f.status)&&(!f.type||type===f.type)&&(!f.company||a.empresaId===f.company)&&(!f.supplier||a.fornecedorId===f.supplier)&&(!f.category||a.categoriaId===f.category)&&(!f.costCenter||a.centroCustoId===f.costCenter)&&(!f.responsible||a.responsavelAuthUid===f.responsible)&&(ignorePeriod||!f.start||a.vencimento>=f.start)&&(ignorePeriod||!f.end||a.vencimento<=f.end)&&(!term||JSON.stringify([a.descricao,a.fornecedorNome,a.categoriaNome,a.empresaNome,a.centroCustoNome,a.responsavelNome,a.linhaDigitavel,a.chavePix]).toLowerCase().includes(term));});}
  function readFilters(){
    if(state.tab!=="relatorios")return;
    const start=document.getElementById("cfeReportInicio"),end=document.getElementById("cfeReportFim");
    if(start)state.filters.start=start.value;if(end)state.filters.end=end.value;renderReports();
  }
  function quickStatus(status){state.overview.status=status;state.overview.section="TODOS";state.overview.view="lista";openTab("dashboard");}
  // Datas civis do mês: UTC apenas para aritmética, sem deslocar vencimentos no fuso do dispositivo.
  function calendarMonth(){
    const [year,month]=today().split("-").map(Number);
    const first=new Date(Date.UTC(year,month-1+state.calendarOffset,1));
    const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0));
    return {first,last,start:first.toISOString().slice(0,10),end:last.toISOString().slice(0,10)};
  }
  const financeConfirmed=()=>Boolean(reportConfirmation&&reportConfirmation.context===loadContext()&&access().canView&&!isOperationalMode());
  const unavailableFinance=()=>'<div class="unified-empty" role="status">Aguardando dados financeiros confirmados.</div>';
  function syncOverviewCalendar(){
    const {start}=overviewPeriod();const anchor=start||today();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor))return;
    const [y,m]=anchor.split("-").map(Number),[ty,tm]=today().split("-").map(Number);
    if(m>=1&&m<=12)state.calendarOffset=(y-ty)*12+m-tm;
  }
  function selectFinanceView(tab){
    if(!["dashboard","contas","cards","calendario","graficos","relatorios"].includes(tab)||!access().canView)return;
    if(tab==="relatorios"){
      const {start,end}=overviewPeriod();
      for(const k of ["status","type","company","supplier","category","costCenter","responsible","search"])state.filters[k]=state.overview[k];
      Object.assign(state.filters,{start,end});openTab("relatorios");return;
    }
    const next=tab==="calendario"?"calendario":tab==="graficos"?"graficos":tab==="cards"?"cards":"lista";if(next!==state.overview.view){state.overview.section="TODOS";state.overview.all=false;}state.overview.view=next;syncOverviewCalendar();openTab("dashboard");
  }
  function eventTone(a){
    const status=statusOf(a),due=String(a.vencimento||"");
    if(status==="PAGO")return ["paid","Pago"];
    if(status==="CANCELADA")return ["cancelled","Cancelada"];
    if(status==="VENCIDO"||due&&due<today())return ["late","Vencido"];
    if(status==="VENCE_HOJE"||due===today())return ["today","Vence hoje"];
    if(status==="PROXIMO_VENCIMENTO"||due&&due<=addDays(today(),7))return ["soon","Próximo"];
    return ["planned","Programado"];
  }
  const accountAmount=a=>a.saldoCentavos??a.valorCentavos;
  function accountCards(rows,paidMap=null){
    if(!financeConfirmed())return unavailableFinance();
    if(!rows.length)return '<div class="unified-empty"><strong>Nenhum lançamento encontrado.</strong></div>';
    return '<div class="cfe-account-list">'+[...rows].sort((a,b)=>String(a.vencimento).localeCompare(String(b.vencimento))).map(a=>{
      const [tone,urgency]=eventTone(a),receivable=a.tipoMovimento==="RECEBER",p=paidMap?.get(a.id);
      return `<button type="button" class="cfe-account-card cfe-tone-${tone}" data-cfe-detail="${esc(a.id)}"><span class="av-account-icon material-symbols-rounded" aria-hidden="true">${receivable?"call_received":"payments"}</span><span class="cfe-account-main"><strong>${esc(a.descricao)}</strong><small>${receivable?"A receber":"A pagar"} · ${dateLabel(a.vencimento)}${a.fornecedorNome?" · "+esc(a.fornecedorNome):""}</small><small>${esc(a.categoriaNome||"Sem categoria")}${a.responsavelNome?" · "+esc(a.responsavelNome):""}</small><span class="cfe-urgency">${esc(urgency)}${statusOf(a)==="PAGAMENTO_PARCIAL"?" · Parcial":""}</span></span><span class="cfe-account-amount"><small>${p?"Pago hoje":"Saldo em aberto"}</small><strong>${p?(p.valid?money(p.value):"Não confirmado"):(accountAmount(a)==null?"Não informado":money(accountAmount(a)))}</strong><small>Previsto: ${a.valorCentavos==null?"Não informado":money(a.valorCentavos)}</small></span><span aria-hidden="true" class="material-symbols-rounded">chevron_right</span></button>`;
    }).join("")+'</div>';
  }
  function bindAccountCards(host){
    host?.querySelectorAll?.("[data-cfe-detail]").forEach(button=>{button.onclick=()=>{if(financeConfirmed())openDetail(button.dataset.cfeDetail);};if(button.tagName==="TR")button.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();button.click();}};});
  }
  function overviewCalendarDate(a,d){return state.overview.section==="PAGO_HOJE"?today():d.paidDates.get(a.id)||a.vencimento;}
  function calendarRows(day){
    const d=overviewData();return overviewSelection(d).filter(a=>overviewCalendarDate(a,d)===day);
  }
  function calendarContent(d,list){
    const {first,last,start,end}=calendarMonth(),confirmed=financeConfirmed(),now=today(),byDay=new Map();
    let outside=0;
    for(const a of list){const day=overviewCalendarDate(a,d);if(day<start||day>end||!day){outside++;continue;}
      if(!byDay.has(day))byDay.set(day,[]);byDay.get(day).push(a);
    }
    const weekday=first.getUTCDay(),cells=Math.ceil((weekday+last.getUTCDate())/7)*7;
    let grid=["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(x=>`<div class="cfe-calendar-weekday">${x}</div>`).join("");
    for(let i=0;i<cells;i++){
      const day=i-weekday+1;
      if(day<1||day>last.getUTCDate()){grid+='<div class="cfe-calendar-blank" aria-hidden="true"></div>';continue;}
      const iso=start.slice(0,8)+String(day).padStart(2,"0"),items=byDay.get(iso)||[],limit=state.calendarZoom?4:2;
      grid+=`<button type="button" class="cfe-calendar-cell${iso===now?" is-today":""}" data-cfe-day="${iso}" aria-label="${dateLabel(iso)}${confirmed?", "+items.length+" compromissos":", dados pendentes"}"${confirmed?"":" disabled"}><span class="cfe-day-number">${day}</span>${items.slice(0,limit).map(a=>{const [tone]=eventTone(a);return `<span class="cfe-calendar-event cfe-tone-${tone}" title="${esc(a.descricao)}"><span>${esc(a.descricao)}</span><small>${a.tipoMovimento==="RECEBER"?"Receber":"Pagar"}${accountAmount(a)==null?"":" · "+money(accountAmount(a))}</small></span>`;}).join("")}${items.length>limit?`<span class="cfe-calendar-more">+${items.length-limit}</span>`:""}</button>`;
    }
    return `<div class="cfe-calendar-panel"><div class="cfe-calendar-toolbar cfe-calendar-compact"><button type="button" class="ghost-btn" aria-label="Mês anterior" title="Mês anterior" onclick="IntegroControleFinanceiroUI.moveCalendar(-1)">‹</button><h3 class="cfe-calendar-month">${esc(new Intl.DateTimeFormat("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"}).format(first))}</h3><button type="button" class="ghost-btn" aria-label="Próximo mês" title="Próximo mês" onclick="IntegroControleFinanceiroUI.moveCalendar(1)">›</button><button type="button" class="ghost-btn" aria-label="Hoje" title="Hoje" onclick="IntegroControleFinanceiroUI.moveCalendar(0,true)"><span class="material-symbols-rounded" aria-hidden="true">today</span></button><button type="button" class="ghost-btn cfe-calendar-zoom" aria-label="${state.calendarZoom?"Ajustar":"Ampliar"} calendário" title="${state.calendarZoom?"Ajustar":"Ampliar"}" aria-pressed="${state.calendarZoom}" onclick="IntegroControleFinanceiroUI.toggleCalendarZoom()"><span class="material-symbols-rounded" aria-hidden="true">${state.calendarZoom?"zoom_out":"zoom_in"}</span></button></div><div class="cfe-calendar-legend">${[["late","Vencido"],["today","Hoje"],["soon","Próximo"],["planned","Programado"],["paid","Pago"]].map(([tone,label])=>`<span class="cfe-tone-${tone}">${label}</span>`).join("")}</div><div class="cfe-calendar-scroll" tabindex="0" aria-label="Grade mensal. Selecione um dia para ver os compromissos."><div class="cfe-calendar-grid${state.calendarZoom?" is-zoomed":""}">${grid}</div></div>${outside?`<div class="cfe-calendar-outside"><span>${outside} lançamento(s) fora deste mês.</span><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.selectFinanceView('contas')">Ver em lista</button></div>`:""}</div>`;
  }
  function openCalendarDay(day){
    if(!financeConfirmed()||!/^\d{4}-\d{2}-\d{2}$/.test(day))return;
    const {start,end}=calendarMonth();if(day<start||day>end||Number(day.slice(8))<1)return;
    const rows=calendarRows(day),d=overviewData();
    U().openDrawer("Compromissos do dia",dateLabel(day),`<div id="cfeCalendarDay" class="cfe-calendar-day-detail">${canManageLaunches()?`<div class="cfe-calendar-day-actions"><button type="button" class="primary-btn" onclick="IntegroControleFinanceiroUI.openAccount('', '${day}')"><span class="material-symbols-rounded" aria-hidden="true">add</span>Novo lançamento</button></div>`:""}${accountCards(rows,state.overview.section==="PAGO_HOJE"?d.todayPayments:null)}</div>`);
    bindAccountCards(document.getElementById("cfeCalendarDay"));
    const back=()=>{actionSequence++;U().closeDrawer();document.querySelector?.(`[data-cfe-day="${day}"]`)?.focus?.({preventScroll:true});};
    const close=document.querySelector?.("#drawer:has(#cfeCalendarDay) .drawer-close");
    if(close){close.textContent="×";close.setAttribute("aria-label","Fechar compromissos do dia");close.type="button";close.onclick=back;}
    const overlay=document.querySelector?.("#drawer:has(#cfeCalendarDay) .drawer-overlay");if(overlay)overlay.onclick=back;
    const body=document.querySelector?.("#drawer:has(#cfeCalendarDay) .drawer-side-body");if(body)body.scrollTop=0;
  }
  function toggleCalendarZoom(){state.calendarZoom=!state.calendarZoom;renderDashboard();}
  function moveCalendar(delta,reset=false){
    if(reset){state.calendarOffset=0;Object.assign(state.overview,{period:"HOJE",start:"",end:"",all:false});}
    else{
      state.calendarOffset=Math.max(-1200,Math.min(1200,state.calendarOffset+Number(delta||0)));
      const {start,end}=calendarMonth();Object.assign(state.overview,{period:state.calendarOffset===0?"MES":"CUSTOM",start,end,all:false});
    }
    renderDashboard();
  }
  const referenceCard=(name,details,actions="",status="")=>`<article class="unified-record-card cfe-reference"><div class="cfe-reference-data"><h4>${esc(name)}</h4>${details.filter(Boolean).map(line=>`<p>${esc(line)}</p>`).join("")}${status?`<span class="unified-badge ${status==="Ativo"?"ok":""}">${esc(status)}</span>`:""}</div>${actions}</article>`;
  const referenceEdit=(type,id)=>`<button type="button" class="ghost-btn" data-cfe-reference-edit="${esc(type)}" data-reference-id="${esc(id)}">Editar</button>`;
  function bindReferences(host){
    host.querySelectorAll?.("[data-cfe-reference-edit]").forEach(button=>button.onclick=()=>{
      const type=button.dataset.cfeReferenceEdit,id=button.dataset.referenceId;
      if(type==="fornecedor")openSupplier(id);
      else if(type==="orcamento")openBudget(id);
      else openCatalog(type,id);
    });
  }
  function renderSuppliers(){
    const h=document.getElementById("cfeFornecedores");if(!h)return;
    h.innerHTML=`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Fornecedores</h3><p>Favorecidos e dados de pagamento.</p></div><button class="ghost-btn" type="button" onclick="IntegroControleFinanceiroUI.openTab('cadastros')">Voltar aos cadastros</button>${access().canEdit?'<button class="primary-btn" onclick="IntegroControleFinanceiroUI.openSupplier()">Novo fornecedor</button>':""}</div>
      ${state.suppliers.length?`<div class="unified-card-list">${state.suppliers.map(s=>referenceCard(s.nome,[s.documento?"Documento: "+s.documento:"",s.telefone?"Telefone: "+s.telefone:"",s.email?"E-mail: "+s.email:"",s.chavePix?"PIX: "+s.chavePix:""],access().canEdit?referenceEdit("fornecedor",s.id):"")).join("")}</div>`:'<div class="unified-empty"><strong>Nenhum fornecedor.</strong></div>'}</div>`;
    bindReferences(h);
  }
  const catalogTypes={empresa:{list:"companies",label:"Empresa"},categoria:{list:"categories",label:"Categoria"},centro:{list:"costCenters",label:"Centro de custo"},banco:{list:"bankAccounts",label:"Conta/Banco"}};
  function catalogCard(title,list,type){
    return `<div class="unified-panel"><div class="unified-panel-head"><div><h3>${esc(title)}</h3><p>${list.length} registro(s)</p></div>${access().canConfigure?`<button class="ghost-btn" onclick="IntegroControleFinanceiroUI.openCatalog('${type}')">Adicionar</button>`:""}</div>
      ${list.length?`<div class="unified-card-list">${list.map(x=>referenceCard(x.nome,[x.descricao,type==="categoria"&&x.paiNome?"Categoria pai: "+x.paiNome:"",
        type==="empresa"?x.nomeFantasia||x.documento:"",type==="banco"?x.banco:""],access().canConfigure?referenceEdit(type,x.id):"",x.ativo===false?"Inativo":"Ativo")).join("")}</div>`:'<div class="unified-empty"><strong>Nenhum cadastro.</strong></div>'}</div>`;
  }
  function recurrenceProgress(row){
    const next=String(row.proximaGeracao||row.dataInicio||"");
    const generated=Number(row.ocorrenciasGeradas||0),limit=Number(row.limiteOcorrencias||0);
    if(row.ativo===false)return {next,generated,status:"Inativa",available:false};
    const parsed=Date.parse(next+"T00:00:00Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(next)||!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==next||!Number.isSafeInteger(generated)||generated<0||
       !Number.isSafeInteger(limit)||limit<0)return {next,generated,status:"Conferir dados",available:false};
    const finished=(row.dataFim&&next>row.dataFim)||(limit>0&&generated>=limit);
    const due=finished?next:S()?.recurrenceDate?.(next,row)||next;
    return {next,due,generated,status:finished?"Concluída":"Ativa",available:!finished};
  }
  function renderRecurrencePanel(){
    const rows=state.recurrences;
    return `<div class="unified-panel cfe-recurrences" style="margin-top:16px"><div class="unified-panel-head"><div><h3>Recorrências</h3><p>Compromissos programados. Gere as próximas ocorrências quando necessário: até 120 por vez, respeitando o intervalo, a data final e o limite do cadastro.</p></div></div>${rows.length?`<div class="unified-card-list">${rows.map(r=>{
      const progress=recurrenceProgress(r),draft=generationDrafts.get(r.id);
      const label=({DIA:"Diária",SEMANA:"Semanal",QUINZENA:"Quinzenal",MES:"Mensal",ANO:"Anual"})[r.unidade]||"";
      const statusClass=progress.available?"ok":progress.status==="Conferir dados"?"aviso":"";
      return `<article class="unified-record-card cfe-recurrence"><div><h4>${esc(r.descricao)}</h4><p>${esc(label)} · a cada ${esc(r.intervalo||1)} · ${money(r.valorCentavos)}</p><p>${progress.generated} ocorrência(s) gerada(s)${r.limiteOcorrencias?" de "+esc(r.limiteOcorrencias):""}</p><p>${progress.available?"Próximo vencimento: "+dateLabel(progress.due):"Programação não disponível para gerar"}${r.dataFim?" · Até "+dateLabel(r.dataFim):""}</p><span class="unified-badge ${statusClass}">${progress.status}</span></div>
        ${access().canEdit&&(progress.available||draft?.confirmed)?`<button class="ghost-btn" type="button" data-cfe-generate="${esc(r.id)}" ${draft?.busy?"disabled":""}>${draft?.busy?"Confirmando…":draft?.confirmed?"Atualizar dados":"Gerar próximas"}</button>`:""}</article>`;
    }).join("")}</div>`:'<div class="unified-empty"><strong>Nenhuma recorrência.</strong></div>'}</div>`;
  }
  async function generateRecurrence(id){
    const row=state.recurrences.find(r=>r.id===id),context=loadContext();
    if(!row||!context||!access().canEdit||row.clientePlataformaId!==currentUser().clientePlataformaId)return;
    const previous=generationDrafts.get(id),progress=recurrenceProgress(row);
    if(previous?.busy||(!progress.available&&!previous?.confirmed))return;
    const draft=previous?.context===context?previous:{context,key:accountCreationKey(),
      horizon:[addDays(today(),365*3),progress.next].sort().at(-1)};
    generationDrafts.set(id,draft);draft.busy=true;renderCatalogs();
    const current=()=>loadContext()===context&&access().canEdit&&!isOperationalMode();
    try{
      if(!draft.confirmed){
        const rows=await S().gerarOcorrenciasRecorrencia(id,{ate:draft.horizon,max:120,operacaoId:draft.key});
        if(!Array.isArray(rows)||rows.some(item=>!item?.id))throw new Error("O servidor não confirmou todas as ocorrências.");
        draft.confirmed=true;draft.count=rows.length;
      }
      if(!current())return;
      const refreshed=await load(true);
      if(!current())return;
      if(refreshed){
        generationDrafts.delete(id);
        notify(draft.count?`${draft.count} ocorrência(s) confirmada(s).`:"Não há novas ocorrências no período.");
      }else notify("Geração confirmada; falta atualizar os dados. Não é necessário gerar novamente.","err");
    }catch(error){
      if(current())notify(error.message||"Não foi possível confirmar a geração. Tente novamente.","err");
    }finally{
      draft.busy=false;if(current())renderCatalogs();
    }
  }
  function renderCatalogs(){const h=document.getElementById("cfeCadastros");if(!h)return;h.innerHTML=`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Fornecedores</h3><p>${state.suppliers.length} registro(s)</p></div><div class="drawer-actions" style="flex-wrap:wrap;gap:8px"><button class="ghost-btn" type="button" onclick="IntegroControleFinanceiroUI.openTab('fornecedores')">Gerenciar</button>${access().canEdit?'<button class="primary-btn" type="button" onclick="IntegroControleFinanceiroUI.openSupplier()">Novo fornecedor</button>':""}</div></div></div><div class="cfe-report-chart-grid">${catalogCard("Empresas",state.companies,"empresa")}${catalogCard("Categorias",state.categories,"categoria")}${catalogCard("Centros de custo",state.costCenters,"centro")}${catalogCard("Contas e bancos",state.bankAccounts,"banco")}</div>${renderRecurrencePanel()}${renderBudgetPanel()}`;h.querySelectorAll?.("[data-cfe-generate]").forEach(btn=>btn.onclick=()=>generateRecurrence(btn.dataset.cfeGenerate));bindReferences(h);}
  function budgetUsage(b){const rows=state.accounts.filter(a=>(a.tipoMovimento||"PAGAR")!=="RECEBER"&&statusOf(a)!=="CANCELADA"&&(!b.categoriaId||a.categoriaId===b.categoriaId)&&(!b.centroCustoId||a.centroCustoId===b.centroCustoId)&&(!b.periodoInicio||a.vencimento>=b.periodoInicio)&&(!b.periodoFim||a.vencimento<=b.periodoFim));const usado=rows.reduce((n,a)=>n+Number(a.valorCentavos||0),0),limite=Math.max(0,Number(b.limiteCentavos||0)),pct=limite?Math.round(usado/limite*100):0;return{usado,limite,pct};}
  function renderBudgetPanel(){
    const conf=config().financeiro?.orcamento;
    if(!conf?.ativo)return"";
    const a1=Number(conf.alertaPercentual1||80),a2=Number(conf.alertaPercentual2||100);
    return `<div class="unified-panel" style="margin-top:16px"><div class="unified-panel-head"><div><h3>Orçamentos</h3><p>Alertas em ${a1}% e ${a2}%, sem bloqueio.</p></div>${access().canConfigure?'<button class="ghost-btn" onclick="IntegroControleFinanceiroUI.openBudget()">Novo orçamento</button>':""}</div>
      ${state.budgets.length?`<div class="unified-card-list">${state.budgets.map(b=>{
        const u=budgetUsage(b),w1=Number(b.alertaPercentual1||a1),w2=Number(b.alertaPercentual2||a2);
        const cls=b.ativo===false?"":u.pct>=w2?"erro":u.pct>=w1?"aviso":"ok";
        return `<article class="unified-record-card cfe-reference"><div class="cfe-reference-data"><h4>${esc([b.categoriaNome,b.centroCustoNome].filter(Boolean).join(" · ")||"Geral")}</h4><p>${dateLabel(b.periodoInicio)} – ${dateLabel(b.periodoFim)}</p><p>Usado: ${money(u.usado)} · Limite: ${money(u.limite)}</p><span class="unified-badge ${cls}">${b.ativo===false?"Inativo":u.pct+"% consumido"}</span></div>${access().canConfigure?referenceEdit("orcamento",b.id):""}</article>`;
      }).join("")}</div>`:'<div class="unified-empty"><strong>Nenhum orçamento.</strong></div>'}</div>`;
  }
  function renderReminders(){
    const h=document.getElementById("cfeLembretes");if(!h)return;
    const rows=state.reminders.filter(r=>["PENDENTE","ENVIADO","CANCELADO"].includes(r.status));
    const labels={PENDENTE:"Pendente",ENVIADO:"Enviado",CANCELADO:"Cancelado"};
    h.innerHTML=`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Lembretes</h3><p>Alertas de vencimento e histórico de configuração.</p></div></div>${rows.length?rows.map(r=>referenceCard(r.descricao||"Conta",[dateLabel(r.dataLembrete),money(r.valorCentavos),r.diasAntes===0?"No vencimento":`${r.diasAntes} dia(s) antes`],`<button type="button" class="ghost-btn" data-cfe-reminder-open="${esc(r.contaId)}">Ver lançamento</button>`,labels[r.status])).join(""):'<div class="unified-empty"><strong>Nenhum lembrete.</strong></div>'}</div>`;
    h.querySelectorAll?.("[data-cfe-reminder-open]").forEach(button=>button.onclick=()=>openDetail(button.dataset.cfeReminderOpen));
  }

  function reportData(rows = filteredAccounts(), period = state.filters) {
    const ids = new Set(rows.map(account => account.id));
    const { start, end } = period;
    const payments = state.payments.filter(payment => {
      if (payment.estornado === true || !ids.has(payment.contaId)) return false;
      const day = String(payment.dataPagamento || payment.criadoEmTexto || "").slice(0, 10);
      if ((start || end) && !day) return false;
      return (!start || day >= start) && (!end || day <= end);
    });
    const r = S().resumoRelatorios(rows, payments);
    return { rows, payments, r };
  }
  // Fluxo realizado usa data efetiva da baixa, independentemente do vencimento da conta.
  function realizedReport(period=state.filters){
    const byAccount=new Map(filteredAccounts({ignorePeriod:true}).map(a=>[a.id,a]));
    const tenant=currentUser().clientePlataformaId;
    const groups={PAGAR:{total:0,category:Object.create(null),source:Object.create(null),count:0},RECEBER:{total:0,category:Object.create(null),source:Object.create(null),count:0}};
    const days=new Map(),seen=new Set(),details=[];let incomplete=0;
    for(const p of state.payments){
      if(p.estornado===true||(p.clientePlataformaId&&p.clientePlataformaId!==tenant))continue;
      const a=byAccount.get(p.contaId);if(!a||(a.clientePlataformaId&&a.clientePlataformaId!==tenant))continue;
      const date=String(p.dataPagamento||"").slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){incomplete++;continue;}
      if((period.start&&date<period.start)||(period.end&&date>period.end))continue;
      if(p.id&&seen.has(p.id))continue;if(p.id)seen.add(p.id);
      const type=a.tipoMovimento||"PAGAR",group=groups[type],v=p.valorEfetivoCentavos??p.valorPagoCentavos??p.valorCentavos;
      if(!group||!Number.isSafeInteger(v)||v<0||!Number.isSafeInteger(group.total+v)){incomplete++;continue;}
      group.total+=v;group.count++;details.push({date,type,value:v,accountId:a.id,description:a.descricao||"",category:a.categoriaNome||"Não informado",source:a.fornecedorNome||"Não informado"});
      const cat=a.categoriaNome||"Não informado",source=a.fornecedorNome||"Não informado";
      group.category[cat]=(group.category[cat]||0)+v;group.source[source]=(group.source[source]||0)+v;
      const day=days.get(date)||{PAGAR:0,RECEBER:0};day[type]+=v;days.set(date,day);
    }
    return {groups,days,incomplete,details};
  }
  function flowChart(flow){
    if(!flow.days.size)return '<div class="unified-empty"><strong>Sem baixas neste período.</strong></div>';
    const entries=[...flow.days].sort(([a],[b])=>a.localeCompare(b)),max=Math.max(1,...entries.flatMap(([,v])=>[v.PAGAR,v.RECEBER]));
    return `<div class="cfe-flow-series"><div class="cfe-flow-legend"><span><i class="cfe-compare-receive"></i> Entradas</span><span><i class="cfe-compare-pay"></i> Saídas</span></div>${entries.map(([d,v])=>`<article class="cfe-flow-day"><strong>${dateLabel(d)}</strong><div class="cfe-flow-values">${["RECEBER","PAGAR"].map(k=>`<div class="cfe-flow-value"><span>${k==="RECEBER"?"Entradas":"Saídas"}</span><b>${money(v[k])}</b><div class="cfe-compare-track"><div class="cfe-compare-${k==="RECEBER"?"receive":"pay"}" style="width:${v[k]/max*100}%"></div></div></div>`).join("")}</div></article>`).join("")}</div>`;
  }
  function realizedRanking(title,map,type){
    const entries=Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0,8),max=Math.max(1,...entries.map(x=>x[1]));
    return `<div class="unified-panel cfe-report-chart"><h3>${esc(title)}</h3>${entries.length?entries.map(([name,v],i)=>`<div class="cfe-compare-row"><span>${i+1}. ${esc(name)}</span><strong>${money(v)}</strong><div class="cfe-compare-track"><div class="cfe-compare-${type}" style="width:${v/max*100}%"></div></div></div>`).join(""):'<div class="unified-empty">Sem baixas neste período.</div>'}</div>`;
  }
  function realizedPanel(flow,cmp){
    const incoming=flow.groups.RECEBER,outgoing=flow.groups.PAGAR,previous=cmp?.previousFlow;
    const delta=(a,b)=>b?Math.round((a-b)/b*100):a?null:0;
    if(flow.incomplete)return '<div class="unified-panel"><h3>Fluxo realizado</h3><div role="status">Há baixas sem data ou valor confirmado. Consulte os registros para reconciliar antes de exibir o total realizado.</div></div>';
    return `<div class="unified-panel"><div class="unified-panel-head"><div><h3>Fluxo realizado</h3><p>Baixas confirmadas pela data do pagamento.</p></div></div><div class="unified-kpi-grid">${kpi("Recebimentos realizados",incoming.total,incoming.count+" recebimentos")}${kpi("Pagamentos realizados",outgoing.total,outgoing.count+" pagamentos")}${kpi("Resultado líquido",incoming.total-outgoing.total,"Entradas menos saídas")}</div><h3>Entradas × saídas por dia</h3>${flowChart(flow)}${previous&&!previous.incomplete?`<h3>Comparativo realizado</h3><div class="unified-kpi-grid">${kpi("Entradas",incoming.total,comparisonHint(delta(incoming.total,previous.groups.RECEBER.total)))}${kpi("Saídas",outgoing.total,comparisonHint(delta(outgoing.total,previous.groups.PAGAR.total)))}</div><p>Período anterior: entradas ${money(previous.groups.RECEBER.total)} · saídas ${money(previous.groups.PAGAR.total)}</p>`:cmp?'<p>Comparativo realizado indisponível: dados anteriores incompletos.</p>':""}</div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px">${realizedRanking("Maiores gastos por categoria",outgoing.category,"pay")}${realizedRanking("Melhores entradas por categoria",incoming.category,"receive")}${realizedRanking("Maiores gastos por fornecedor",outgoing.source,"pay")}${realizedRanking("Melhores entradas por fonte",incoming.source,"receive")}</div>`;
  }
  function chartSvg(map,type){const entries=Object.entries(map||{}).sort((a,b)=>b[1]-a[1]).slice(0,8);if(!entries.length)return'<div class="unified-empty"><strong>Sem dados para o gráfico.</strong></div>';const max=Math.max(...entries.map(x=>x[1]),1);if(type==="table")return`<div class="unified-table-wrap"><table class="unified-table"><tbody>${entries.map(([k,v])=>`<tr><td>${esc(k)}</td><td><strong>${money(v)}</strong></td></tr>`).join("")}</tbody></table></div>`;if(type==="line"){const pts=entries.map(([,v],i)=>`${30+i*(520/Math.max(1,entries.length-1))},${180-(v/max)*140}`).join(" ");return`<svg viewBox="0 0 580 220" width="100%" height="220"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="3"/>${entries.map(([k,v],i)=>`<circle cx="${30+i*(520/Math.max(1,entries.length-1))}" cy="${180-(v/max)*140}" r="4" fill="currentColor"><title>${esc(k)}: ${money(v)}</title></circle>`).join("")}</svg>`;}if(type==="pie"){let start=0,total=entries.reduce((n,x)=>n+x[1],0);const slices=entries.map(([k,v],i)=>{const pct=v/total,end=start+pct*360,large=pct>.5?1:0,r=80,cx=110,cy=105,a1=(start-90)*Math.PI/180,a2=(end-90)*Math.PI/180,x1=cx+r*Math.cos(a1),y1=cy+r*Math.sin(a1),x2=cx+r*Math.cos(a2),y2=cy+r*Math.sin(a2),hue=(i*47)%360;start=end;return`<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z" fill="hsl(${hue} 65% 55%)"><title>${esc(k)}: ${money(v)}</title></path>`;}).join("");return`<svg viewBox="0 0 500 220" width="100%" height="220">${slices}${entries.map(([k,v],i)=>`<text x="220" y="${30+i*22}" font-size="12">${esc(k)} — ${money(v)}</text>`).join("")}</svg>`;}return`<div style="display:grid;gap:10px">${entries.map(([k,v])=>`<div><small>${esc(k)} • ${money(v)}</small><div style="height:12px;background:#e5e7eb;border-radius:8px"><div style="height:100%;width:${Math.max(2,(v/max)*100)}%;background:currentColor;border-radius:8px"></div></div></div>`).join("")}</div>`;}
  function setReportPeriod(mode){const end=today(),d=new Date(`${end}T12:00:00-03:00`);if(mode==="HOJE")state.filters.start=end;else if(mode==="SEMANA"){d.setDate(d.getDate()-6);state.filters.start=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(d);}else if(mode==="MES")state.filters.start=end.slice(0,8)+"01";else if(mode==="LIMPAR")state.filters.start="";state.filters.end=mode==="LIMPAR"?"":end;renderReports();}
  function comparisonReport() {
    const { start, end } = state.filters;
    if (!start || !end) return null;
    const from = Date.parse(`${start}T00:00:00Z`);
    const to = Date.parse(`${end}T00:00:00Z`);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return null;
    const day = 86400000;
    const iso = n => new Date(n).toISOString().slice(0, 10);
    if (iso(from) !== start || iso(to) !== end) return null;
    const duration = to - from + day;
    const earlier = { start: iso(from - duration), end: iso(from - day) };
    const base = filteredAccounts({ ignorePeriod: true });
    const collect = period => {
      const rows = base.filter(a => a.vencimento >= period.start && a.vencimento <= period.end);
      return reportData(rows, period).r;
    };
    const current = collect({ start, end });
    const previous = collect(earlier);
    const delta = (a, b) => b ? Math.round((a - b) / b * 100) : a ? null : 0;
    return {
      period: `${dateLabel(start)} – ${dateLabel(end)}`,
      previousPeriod: `${dateLabel(earlier.start)} – ${dateLabel(earlier.end)}`,
      current, previous, previousFlow:realizedReport(earlier),
      deltaOpen: delta(current.totalAbertoCentavos, previous.totalAbertoCentavos),
      deltaPaid: delta(current.totalPagoCentavos, previous.totalPagoCentavos)
    };
  }

  const comparisonHint = delta => delta === null ? "Sem valor no período anterior" :
    `${delta >= 0 ? "↑" : "↓"} ${Math.abs(delta)}% vs. período anterior`;
  function payReceiveChart(r){
    const rows=[["A pagar",r.aPagarCentavos,"pay"],["A receber",r.aReceberCentavos,"receive"]];
    const max=Math.max(1,...rows.map(([,v])=>Number(v)||0));
    return `<div class="unified-panel cfe-compare-chart"><h3>Contas a pagar × a receber</h3><p>Saldo em aberto dos filtros selecionados</p>${rows.map(([label,value,kind])=>`<div class="cfe-compare-row"><span>${label}</span><strong>${money(value)}</strong><div class="cfe-compare-track"><div class="cfe-compare-${kind}" style="width:${Math.max(0,Math.min(100,Number(value||0)/max*100))}%"></div></div></div>`).join("")}</div>`;
  }
  function renderReports(){const h=document.getElementById("cfeRelatorios");if(!h)return;
    if(!reportConfirmation||reportConfirmation.context!==loadContext()){
      h.innerHTML='<div class="unified-panel"><div role="status">Dados financeiros ainda não confirmados. Atualize a consulta para exibir totais e exportações.</div><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.load(true)">Atualizar dados</button></div>';
      return;
    }
    const {r}=reportData(),cmp=comparisonReport(),flow=realizedReport();h.innerHTML=`<div class="cfe-report-layout"><div class="cfe-report-heading"><div><h3>Relatórios financeiros</h3><p>Previsto × realizado</p></div><div class="cfe-report-toolbar">${access().canExport?'<button type="button" class="ghost-btn cfe-report-export" aria-label="Exportar PDF ou Excel" title="Exportar PDF/Excel" onclick="IntegroControleFinanceiroUI.openExport()"><span class="material-symbols-rounded" aria-hidden="true">download</span><span class="cfe-report-action-label">Exportar</span></button>':""}<div class="unified-filterbar cfe-report-filter-source"><button class="ghost-btn" onclick="IntegroControleFinanceiroUI.setReportPeriod('HOJE')">Hoje</button><button class="ghost-btn" onclick="IntegroControleFinanceiroUI.setReportPeriod('SEMANA')">7 dias</button><button class="ghost-btn" onclick="IntegroControleFinanceiroUI.setReportPeriod('MES')">Este mês</button><button class="ghost-btn" onclick="IntegroControleFinanceiroUI.setReportPeriod('LIMPAR')">Todas as datas</button><input id="cfeReportInicio" type="date" value="${esc(state.filters.start)}" onchange="IntegroControleFinanceiroUI.readFilters()"><input id="cfeReportFim" type="date" value="${esc(state.filters.end)}" onchange="IntegroControleFinanceiroUI.readFilters()"><select id="cfeChartType" onchange="IntegroControleFinanceiroUI.changeChart(this.value)"><option value="bars">Barras</option><option value="line">Linha</option><option value="pie">Pizza</option><option value="table">Tabela</option></select></div></div></div><section class="cfe-report-section"><h3>Previsto</h3><p>Saldo atual das contas com vencimento no período</p><div class="unified-kpi-grid">${kpi("Total em aberto",r.totalAbertoCentavos,"Saldo empresarial")}${kpi("A pagar",r.aPagarCentavos,"Obrigações")}${kpi("A receber",r.aReceberCentavos,"Receitas")}</div>${payReceiveChart(r)}</section>${realizedPanel(flow,cmp)}${cmp?`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Comparativo por vencimento</h3><p>${cmp.period} versus ${cmp.previousPeriod}</p><p>Saldo atual e baixas do subconjunto de contas com vencimento em cada período; não representa fotografia histórica.</p></div></div><div class="unified-kpi-grid">${kpi("Em aberto",cmp.current.totalAbertoCentavos,comparisonHint(cmp.deltaOpen))}${kpi("Pago",cmp.current.totalPagoCentavos,comparisonHint(cmp.deltaPaid))}</div></div>`:""}<div class="cfe-report-chart-grid"><div class="unified-panel"><h3>Valor nominal por categoria</h3><div id="cfeChartCategory">${chartSvg(r.porCategoria,state.report.chart)}</div></div><div class="unified-panel"><h3>Baixas por forma de pagamento</h3><div id="cfeChartPayment">${chartSvg(r.porFormaPagamento,state.report.chart)}</div></div><div class="unified-panel"><h3>Valor nominal por fornecedor</h3>${chartSvg(r.porFornecedor,state.report.chart)}</div><div class="unified-panel"><h3>Valor nominal por centro de custo</h3>${chartSvg(r.porCentroCusto,state.report.chart)}</div></div></div>`;document.getElementById("cfeChartType").value=state.report.chart;}
  function changeChart(type){state.report.chart=type;renderReports();}

  function renderApprovals(){
    const h=document.getElementById("cfeAprovacoes");if(!h)return;
    const rows=state.requests.filter(r=>access().canApprove||r.solicitanteAuthUid===authUid()||r.responsavelNovoAuthUid===authUid());
    const badge=document.getElementById("cfeAprovacoesPendentes");
    if(badge){const count=rows.filter(r=>r.status==="PENDENTE").length;badge.hidden=count===0;badge.textContent=count?String(count):"";}
    h.innerHTML=`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Aprovações</h3><p>Criações solicitadas, atribuições, edições e cancelamentos.</p></div></div>${rows.length?rows.map(r=>{
      const actions=pendingApproval?.id===r.id?'<span role="status">Enviando decisão…</span>':access().canApprove&&r.status==="PENDENTE"&&(r.tipo!=="CRIACAO"||r.solicitanteAuthUid!==authUid())?`<div class="drawer-actions" style="flex-wrap:wrap"><button class="ghost-btn"${pendingApproval?" disabled":""} onclick="IntegroControleFinanceiroUI.openApprove('${esc(r.id)}')">Aprovar</button><button class="ghost-btn"${pendingApproval?" disabled":""} onclick="IntegroControleFinanceiroUI.openReject('${esc(r.id)}')">Rejeitar</button></div>`:"";
      return referenceCard(r.tipo==="CRIACAO"?r.patch?.descricao||"Novo lançamento":state.accounts.find(a=>a.id===r.contaId)?.descricao||r.contaId,[r.tipo,r.solicitanteNome||"-",...(r.tipo==="CRIACAO"?[r.patch?.tipoMovimento==="RECEBER"?"A receber":"A pagar",money(r.patch?.valorCentavos),dateLabel(r.patch?.vencimento),r.patch?.parcelas>1?r.patch.parcelas+" parcelas":"Conta única"]:[])],actions,r.status);
    }).join(""):'<div class="unified-empty"><strong>Nenhuma solicitação.</strong></div>'}</div>`;
  }
  function renderAudit(){const h=document.getElementById("cfeAuditoria");if(!h)return;h.innerHTML=`<div class="unified-panel"><div class="unified-panel-head"><div><h3>Histórico do módulo</h3><p>Trilha imutável de alterações financeiras.</p></div></div>${state.audit.length?`<div class="unified-table-wrap"><table class="unified-table"><tbody>${state.audit.slice(0,500).map((a,i)=>`<tr onclick="IntegroControleFinanceiroUI.openAudit(${i})"><td>${esc(a.acao)}</td><td>${esc(a.entidadeTipo)} • ${esc(a.entidadeId)}</td><td>${esc(a.usuarioNome||"-")}</td><td>${esc(String(a.criadoEmTexto||"").replace("T"," ").slice(0,19))}</td></tr>`).join("")}</tbody></table></div>`:'<div class="unified-empty"><strong>Sem histórico.</strong></div>'}</div>`;}
  function renderTab(tab){
    ({dashboard:renderDashboard,lancamentos:renderLaunches,fornecedores:renderSuppliers,cadastros:renderCatalogs,lembretes:renderReminders,relatorios:renderReports,aprovacoes:renderApprovals,auditoria:renderAudit}[tab]||(()=>{}))();
  }
  function renderActiveTab(){
    const tab=state.tab,groups=tabDependencies[tab]||[],context=loadContext(),generation=loadGeneration;
    const h=document.getElementById("cfe"+tab[0].toUpperCase()+tab.slice(1));
    if(!financeConfirmed()){if(groups.length){if(h)h.innerHTML=unavailableFinance();}else renderTab(tab);return false;}
    if(auxReady(groups)){renderTab(tab);return true;}
    if(h)h.innerHTML='<div class="unified-empty" role="status"><strong>Carregando dados desta tela…</strong></div>';
    return Promise.all(groups.map(ensureAux)).then(results=>{
      if(context!==loadContext()||generation!==loadGeneration||state.tab!==tab||!financeConfirmed())return false;
      if(results.some(ok=>!ok)){
        if(h)h.innerHTML=`<div class="unified-empty" role="status"><strong>Não foi possível confirmar os dados desta tela.</strong><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.openTab('${tab}')">Tentar novamente</button></div>`;
        return false;
      }
      try{renderTab(tab);return true;}catch(error){if(h)h.innerHTML=`<div class="unified-empty" role="status"><strong>Não foi possível exibir os dados desta tela.</strong><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.openTab('${tab}')">Tentar novamente</button></div>`;console.error("ERRO_RENDER_FINANCEIRO",error);return false;}
    });
  }
  function syncCatalogHeading(){const h=root(),active=settingsCatalog()&&isCatalogTab(state.tab);const title=h?.querySelector?.("[data-cfe-heading]"),sub=h?.querySelector?.("[data-cfe-subtitle]"),tabs=h?.querySelector?.(".unified-profile-tabs");if(title)title.textContent=active?"Configurações": "Controle Financeiro";if(sub)sub.textContent=active?"Cadastros financeiros":"Financeiro empresarial independente dos caixas, vendas e movimentações operacionais.";if(tabs)tabs.hidden=active;}
  function openTab(tab,rerender=true){const previousTab=state.tab;if(!access().canView)return false;if(tab==="lancamentos"&&!prepareLaunches())return false;if(["contas","calendario"].includes(tab)){state.overview.view=tab==="contas"?"lista":"calendario";syncOverviewCalendar();tab="dashboard";}actionSequence++;state.tab=tab;syncCatalogHeading();if(!isOperationalMode())global.IntegroNavegacaoUnificada?.ativarItem?.("financeiro");const newEntry=document.getElementById("cfeNovaConta");if(newEntry)newEntry.hidden=!canManageLaunches()||financeGroup(tab)!=="lancamentos";document.querySelectorAll("[data-cfe-view]").forEach(x=>x.hidden=x.dataset.cfeView!==tab);document.querySelectorAll("[data-cfe-tab]").forEach(x=>x.classList.toggle("active",x.dataset.cfeTab===financeGroup(tab)));if(rerender){
    if(tab==="lancamentos"){renderLaunches();return openAccount();}
    if(previousTab==="lancamentos"&&!financeConfirmed()&&!currentLoad){void load(true);}
    return renderActiveTab();
  }}


  function reminderOffset(due,date){
    const valid=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||"")&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
    const delta=valid(due)&&valid(date)?(Date.parse(due+"T00:00:00Z")-Date.parse(date+"T00:00:00Z"))/86400000:NaN;
    if(!Number.isInteger(delta)||delta<0||delta>365)throw Error("Escolha uma data entre o vencimento e 365 dias antes.");
    return delta;
  }
  const reminderHourValid=hora=>/^([01]\d|2[0-3]):[0-5]\d$/.test(hora||"");
  function reminderRecipients(prefix,chosen){
    const people=[{authUid:authUid(),nome:"Eu"},...state.responsibles.filter(u=>(u.authUid||u.id)!==authUid()&&u.ativo!==false)];
    return `<fieldset class="cfe-form-full cfe-reminder-options"><legend>Notificar (escolha uma ou mais pessoas)</legend>${people.map(u=>{const uid=u.authUid||u.id;return `<label><input type="checkbox" data-cfe-recipient="${prefix}" value="${esc(uid)}"${chosen.includes(uid)?" checked":""}> <span>${esc(u.nome||u.nomeCompleto||u.email)}</span></label>`;}).join("")}</fieldset>`;
  }
  const selectedRecipients=prefix=>[...new Set([...document.querySelectorAll(`[data-cfe-recipient="${prefix}"]:checked`)].map(i=>i.value))];
  function initialReminderForm(due){
    const resp=authUid();
    return `<section class="cfe-form-section"><div class="cfe-form-grid"><label class="cfe-form-full">Definir lembrete<select id="cfeFormReminderEnabled" onchange="IntegroControleFinanceiroUI.toggleInitialReminder()"><option value="NAO">Não</option><option value="SIM">Sim</option></select></label>
      <div class="cfe-form-full cfe-form-grid" id="cfeFormReminderFields" hidden><label>Antecedência<select id="cfeFormReminderOffset" onchange="IntegroControleFinanceiroUI.toggleInitialReminder()"><option value="DATA">Data específica</option><option value="0">No vencimento</option><option value="1">1 dia antes</option><option value="3">3 dias antes</option><option value="7">7 dias antes</option><option value="CUSTOM">Outro prazo</option></select></label><label id="cfeFormReminderCustomBox" hidden>Quantos dias antes<input id="cfeFormReminderDays" type="number" min="0" max="365" value="2"></label>
      <label id="cfeFormReminderDateBox">Data do lembrete<input id="cfeFormReminderDate" type="date" value="${esc(due)}"></label><label>Horário (Brasília)<input id="cfeFormReminderHour" type="time" step="60" value="09:00"></label>${reminderRecipients("initial",[resp])}<small class="cfe-form-full">Em parcelas e recorrências, a data define a mesma antecedência (0 a 365 dias) para cada vencimento. A entrega é verificada a cada 5 minutos e pode atrasar cerca de 5 minutos, mais o tempo de processamento.</small></div></div></section>`;
  }
  function toggleInitialReminder(){
    const enabled=document.getElementById("cfeFormReminderEnabled")?.value==="SIM",fields=document.getElementById("cfeFormReminderFields"),custom=document.getElementById("cfeFormReminderCustomBox");
    if(fields)fields.hidden=!enabled;if(custom)custom.hidden=!enabled||document.getElementById("cfeFormReminderOffset")?.value!=="CUSTOM";const dateBox=document.getElementById("cfeFormReminderDateBox");if(dateBox)dateBox.hidden=!enabled||document.getElementById("cfeFormReminderOffset")?.value!=="DATA";
  }
  function initialReminderFromForm(){
    if(document.getElementById("cfeFormReminderEnabled")?.value!=="SIM")return {};
    const choice=document.getElementById("cfeFormReminderOffset")?.value,days=choice==="DATA"?reminderOffset(document.getElementById("cfeFormVencimento")?.value,document.getElementById("cfeFormReminderDate")?.value):Number(choice==="CUSTOM"?document.getElementById("cfeFormReminderDays")?.value:choice),hora=document.getElementById("cfeFormReminderHour")?.value,uids=selectedRecipients("initial");
    if(!Number.isInteger(days)||days<0||days>365||!reminderHourValid(hora)||!uids.length||!uids.every(uid=>[authUid(),...state.responsibles.map(u=>u.authUid||u.id)].includes(uid)))throw Error("Confira a data, o horário e quem receberá o lembrete.");
    return {lembreteAtivo:true,lembreteDiasAntes:days,lembreteHora:hora,lembreteDestinatariosAuthUid:uids};
  }
  function accountForm(a={}){
    const centerEnabled=config().financeiro?.centroCustoAtivo===true,forms=(config().financeiro?.formasPagamento||[]).filter(x=>x.ativo!==false),currentResp=a.responsavelAuthUid||authUid();
    const due=a.vencimento||today(),initialMonthDay=Number(due.slice(8,10)),initialWeekDay=new Date(due+"T12:00:00Z").getUTCDay();
    return `<div class="cfe-account-form">
      <section class="cfe-form-section"><h3>Dados do lançamento</h3><div class="cfe-form-grid">
        <fieldset class="cfe-form-full cfe-type-picker"><legend>Tipo de lançamento</legend>
          <label><input type="radio" name="cfeTipo" value="PAGAR" ${(a.tipoMovimento||"PAGAR")!=="RECEBER"?"checked":""}><span>Conta a pagar</span></label>
          <label><input type="radio" name="cfeTipo" value="RECEBER" ${a.tipoMovimento==="RECEBER"?"checked":""}><span>Conta a receber</span></label>
        </fieldset>
        <label class="cfe-form-full">Descrição *<input id="cfeFormDescricao" value="${esc(a.descricao||"")}" placeholder="Ex.: Aluguel"></label>
        <label>Valor previsto *<input id="cfeFormValor" inputmode="decimal" value="${a.valorCentavos?String((a.valorCentavos/100).toFixed(2)).replace(".",","):""}" placeholder="0,00"></label>
        <label>Vencimento / início *<input id="cfeFormVencimento" type="date" value="${esc(due)}" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()"></label>
        <div><label>Categoria *<select id="cfeFormCategoria"><option value="">Selecione</option>${optionList(state.categories,a.categoriaId)}</select></label>${access().canConfigure?`<details id="cfeInlineCategory" class="cfe-form-optional"><summary style="margin-top:8px">+ Nova categoria</summary><label>Nome da categoria *<input id="cfeInlineCategoryName" type="text" maxlength="120" placeholder="Ex.: Internet"></label><button id="cfeInlineCategorySave" type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.saveInlineCategory()">Criar e selecionar</button></details>`:""}</div>
        <label>Responsável<select id="cfeFormResponsavel"${requestOnlyCreation()?" disabled":""}><option value="">Criador</option>${requestOnlyCreation()?"":optionList(state.responsibles,currentResp,u=>[u.nome||u.nomeCompleto||u.email,u.cargoNome||u.tipoUsuario].filter(Boolean).join(" · "))}</select></label>
      </div></section>
      ${a.id?"":`<section class="cfe-form-section"><h3>Frequência e vencimento</h3><div class="cfe-form-grid">
        <label class="cfe-form-full">Lançamento<select id="cfeFormModo" onchange="IntegroControleFinanceiroUI.toggleAccountMode()"><option value="UNICA">Único</option><option value="PARCELADA">Parcelado</option>${requestOnlyCreation()?"":'<option value="RECORRENTE">Recorrente</option>'}</select></label>
        <label id="cfeParcelasBox" class="cfe-form-full" hidden>Número de parcelas<input id="cfeFormParcelas" type="number" min="2" max="120" value="2"></label>
        <div id="cfeRecBox" class="cfe-form-full cfe-form-grid" hidden>
          <label>Frequência<select id="cfeRecUnidade" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()"><option value="DIA">Diária</option><option value="SEMANA">Semanal</option><option value="QUINZENA">A cada 15 dias</option><option value="MES" selected>Mensal</option><option value="ANO">Anual</option></select></label>
          <label>Repetir a cada<input id="cfeRecIntervalo" type="number" min="1" value="1"><small id="cfeRecIntervaloTexto">mês(es)</small></label>
          <label id="cfeRecRegraBox">Regra do vencimento<select id="cfeRecRegra" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()"><option value="FIXO">Dia fixo do mês</option><option value="NESIMO_DIA_UTIL">N-ésimo dia útil</option><option value="ULTIMO_DIA_UTIL">Último dia útil</option></select></label>
          <label id="cfeRecDiaMesBox">Dia do mês<select id="cfeRecDiaMes" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()">${Array.from({length:31},(_,i)=>`<option value="${i+1}"${i+1===initialMonthDay?" selected":""}>${i+1}${i===30?" (último dia)":""}</option>`).join("")}</select></label>
          <label id="cfeRecDiaSemanaBox" hidden>Dia da semana<select id="cfeRecDiaSemana" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()">${["Domingo","Segunda-feira","Terça-feira","Quarta-feira","Quinta-feira","Sexta-feira","Sábado"].map((label,i)=>`<option value="${i}"${i===initialWeekDay?" selected":""}>${label}</option>`).join("")}</select></label>
          <label id="cfeRecNDiaBox" hidden>Nº dia útil<input id="cfeRecNDia" type="number" min="1" max="23" value="1" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()"></label>
          <p id="cfeRecMonthHint" class="cfe-form-full cfe-form-help">Se o mês não tiver o dia escolhido, vence no último dia desse mês.</p>
          <label class="cfe-form-full">Fim de semana/feriado<select id="cfeRecAjuste" onchange="IntegroControleFinanceiroUI.toggleRecurrenceOptions()"><option value="MANTER" selected>Manter a data escolhida</option><option value="POSTERGAR">Próximo dia útil</option><option value="ANTECIPAR">Dia útil anterior</option></select></label>
          <label>Data final (opcional)<input id="cfeRecFim" type="date"></label><label>Limite de ocorrências<input id="cfeRecLimite" type="number" min="0" value="0"><small>0 = sem limite</small></label>
          <p class="cfe-form-full cfe-form-preview" id="cfeRecPreview" role="status"></p>
        </div></div></section>`}
      ${a.id?"":initialReminderForm(due)}${!a.id&&requestOnlyCreation()?'<p class="cfe-form-help">O lembrete só será ativado após aprovação. Recorrências exigem criação direta autorizada.</p>':""}
      <details class="cfe-form-section cfe-form-optional"${a.id?" open":""}><summary>Mais detalhes <span>Opcional</span></summary><div class="cfe-form-grid">
        ${centerEnabled?`<label>Centro de custo<select id="cfeFormCentro"><option value="">Sem centro</option>${optionList(state.costCenters,a.centroCustoId)}</select></label>`:""}
        <label>Fornecedor<select id="cfeFormFornecedor"><option value="">Opcional</option>${optionList(state.suppliers,a.fornecedorId)}</select></label>
        <label>Empresa<select id="cfeFormEmpresa"><option value="">Empresa principal</option>${optionList(state.companies,a.empresaId)}</select></label>
        <label>Competência<input id="cfeFormCompetencia" type="month" value="${esc(a.competencia||"")}"></label>
        <label>Forma prevista<select id="cfeFormForma"><option value="">A definir</option>${forms.map(x=>`<option value="${esc(x.chave)}"${x.chave===a.formaPagamentoPrevista?" selected":""}>${esc(x.nome)}</option>`).join("")}</select></label>
        <label>Conta/Banco<select id="cfeFormBanco"><option value="">A definir</option>${optionList(state.bankAccounts,a.bancoContaId)}</select></label>
        <label class="cfe-form-full">PIX<input id="cfeFormPix" value="${esc(a.chavePix||"")}"></label><label class="cfe-form-full">Linha digitável<input id="cfeFormLinha" value="${esc(a.linhaDigitavel||"")}"></label>
        <label class="cfe-form-full">Observação<textarea id="cfeFormObs" rows="3">${esc(a.observacao||"")}</textarea></label>
      </div></details>
    </div>`;
  }
  function payloadFromForm(){const company=selected(state.companies,document.getElementById("cfeFormEmpresa")?.value),supplier=selected(state.suppliers,document.getElementById("cfeFormFornecedor")?.value),category=selected(state.categories,document.getElementById("cfeFormCategoria")?.value),center=selected(state.costCenters,document.getElementById("cfeFormCentro")?.value),resp=state.responsibles.find(u=>String(u.authUid||u.id)===String(document.getElementById("cfeFormResponsavel")?.value));return{tipoMovimento:document.querySelector('input[name="cfeTipo"]:checked')?.value||"PAGAR",descricao:document.getElementById("cfeFormDescricao")?.value,valor:document.getElementById("cfeFormValor")?.value,vencimento:document.getElementById("cfeFormVencimento")?.value,competencia:document.getElementById("cfeFormCompetencia")?.value,empresaId:company?.id,empresaNome:company?.nome,fornecedorId:supplier?.id,fornecedorNome:supplier?.nome,categoriaId:category?.id,categoriaNome:category?.nome,centroCustoId:center?.id,centroCustoNome:center?.nome,responsavelAuthUid:resp?.authUid||resp?.id||authUid(),responsavelNome:resp?.nome||resp?.nomeCompleto||resp?.email||currentUser().nome,formaPagamentoPrevista:document.getElementById("cfeFormForma")?.value,bancoContaId:document.getElementById("cfeFormBanco")?.value,linhaDigitavel:document.getElementById("cfeFormLinha")?.value,chavePix:document.getElementById("cfeFormPix")?.value,observacao:document.getElementById("cfeFormObs")?.value};}
  const accountGroups=["catalogs","banks","people"];
  const pendingAccountForms=new WeakSet();
  function openAccount(id="",day=""){
    if(id?!access().canEdit:!canManageLaunches())return;
    const ready=()=>id?financeConfirmed():creationContextReady();
    if(!ready()||(id&&!state.accounts.some(x=>x.id===id)))return false;
    if(auxReady(accountGroups))return renderAccountForm(id,day);
    const sequence=++actionSequence,context=loadContext(),tab=state.tab;
    // O formulário é montado antes de qualquer consulta. Campos locais ficam
    // utilizáveis; cadastros e confirmação aguardam os dados oficiais.
    renderAccountForm(id,day,true);
    const field=document.getElementById("cfeFormDescricao");
    const status=document.getElementById("cfeFormCatalogStatus");
    const form=field?.closest?.(".cfe-account-form");
    if(field)pendingAccountForms.add(field);
    const selects=["cfeFormCategoria","cfeFormResponsavel","cfeFormCentro","cfeFormFornecedor","cfeFormEmpresa","cfeFormBanco"];
    const controls=[...selects,"cfeSalvarConta","cfeInlineCategorySave"];
    const restore=new Map();
    if(form){
      for(const key of controls){const el=document.getElementById(key);if(el){restore.set(el,key==="cfeSalvarConta"?false:el.disabled);el.disabled=true;if(selects.includes(key))el.innerHTML='<option value="">Carregando…</option>';}}
      form.querySelector('fieldset:has([data-cfe-recipient="initial"])')?.setAttribute("disabled","");
    }
    const current=()=>sequence===actionSequence&&context===loadContext()&&tab===state.tab&&ready()&&(!field||document.getElementById("cfeFormDescricao")===field)&&(!form||form.isConnected);
    const finish=async()=>{
      const results=await Promise.all(accountGroups.map(ensureAux));
      if(!current())return false;
      if(results.some(ok=>!ok)){
        if(status){status.textContent="Não foi possível confirmar os cadastros. Seus dados continuam no formulário. ";const retry=document.createElement("button");retry.type="button";retry.className="ghost-btn";retry.textContent="Tentar novamente";retry.onclick=()=>{status.textContent="Carregando cadastros…";void finish();};status.appendChild(retry);}
        return false;
      }
      if(!form){if(field)pendingAccountForms.delete(field);return renderAccountForm(id,day);}
      // Atualizar apenas campos dependentes; preservar digitação, foco,
      // vencimento, recorrência, observações e anexos, sem reconstruir a gaveta.
      const template=document.createElement("template");
      const account=state.accounts.find(x=>x.id===id)||(!id&&/^\d{4}-\d{2}-\d{2}$/.test(day)?{vencimento:day}:{});
      template.innerHTML=accountForm(account);
      for(const key of selects){const el=document.getElementById(key),fresh=template.content.querySelector("#"+key);if(el&&fresh){el.innerHTML=fresh.innerHTML;el.value=fresh.value;}}
      const recipients=form.querySelector('fieldset:has([data-cfe-recipient="initial"])'),freshRecipients=template.content.querySelector('fieldset:has([data-cfe-recipient="initial"])');
      if(recipients&&freshRecipients)recipients.replaceWith(freshRecipients);
      for(const [el,disabled] of restore)if(el.isConnected)el.disabled=disabled;
      pendingAccountForms.delete(field);status?.remove();
      return true;
    };
    return finish();
  }
  function renderAccountForm(id="",day="",pending=false){
    if(id?!access().canEdit:!canManageLaunches())return;
    const a=state.accounts.find(x=>x.id===id)||(!id&&/^\d{4}-\d{2}-\d{2}$/.test(day)?{vencimento:day}:{});
    U().openDrawer(id?"Editar lançamento":requestOnlyCreation()?"Solicitar lançamento":"Novo lançamento",id?"Alterações posteriores ao dia de criação seguem aprovação.":requestOnlyCreation()?"A conta só será criada após aprovação.":"Conta a pagar ou a receber",`${pending?'<div id="cfeFormCatalogStatus" role="status" class="cfe-form-help">Carregando cadastros…</div>':""}${accountForm(a)}${id?passwordPanel("cfeEditPassword","Confira os dados atualizados e confirme sua senha para salvar."):""}<div class="drawer-actions cfe-form-actions"><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.closeAccount()">Cancelar</button><button id="cfeSalvarConta" class="primary-btn" type="button"${pending?" disabled":""} onclick="IntegroControleFinanceiroUI.saveAccount('${esc(id)}')">${id?"Solicitar/Salvar alteração":requestOnlyCreation()?"Enviar para aprovação":"Criar lançamento"}</button></div>`);
    const close=document.querySelector?.("#drawer:has(.cfe-account-form) .drawer-close");
    if(close){close.textContent="×";close.setAttribute("aria-label","Fechar lançamento");close.onclick=closeAccount;}
    const overlay=document.querySelector?.("#drawer:has(.cfe-account-form) .drawer-overlay");if(overlay)overlay.onclick=closeAccount;
  }
  function closeAccount(){
    const field=document.getElementById("cfeFormDescricao"),draft=field&&accountDrafts.get(field);
    if(draft?.busy||inlineCategoryDrafts.get(document.getElementById("cfeInlineCategoryName"))?.busy){notify("Aguarde a confirmação do lançamento antes de fechar.","err");return;}
    actionSequence++;U().closeDrawer();
  }
  function recurrenceForm(){
    const val=id=>document.getElementById(id)?.value,unit=val("cfeRecUnidade")||"MES",rule=unit==="MES"?(val("cfeRecRegra")||"FIXO"):"FIXO";
    const r={dataInicio:val("cfeFormVencimento"),unidade:unit,intervalo:Number(val("cfeRecIntervalo")||1),
      regraDia:rule,nDiaUtil:Number(val("cfeRecNDia")||1),ajusteFimSemana:val("cfeRecAjuste")||"MANTER",
      dataFim:val("cfeRecFim"),limiteOcorrencias:Number(val("cfeRecLimite")||0)};
    if(unit==="MES"&&rule==="FIXO")r.diaMes=Number(val("cfeRecDiaMes")||String(r.dataInicio||"").slice(8,10));
    if(unit==="SEMANA")r.diaSemana=Number(val("cfeRecDiaSemana")??new Date(r.dataInicio+"T12:00:00Z").getUTCDay());
    return r;
  }
  function toggleRecurrenceOptions(){
    const rec=document.getElementById("cfeRecBox");if(!rec||rec.hidden)return;
    const r=recurrenceForm(),monthly=r.unidade==="MES",weekly=r.unidade==="SEMANA";
    const show=(id,visible)=>{const el=document.getElementById(id);if(el)el.hidden=!visible;};
    show("cfeRecRegraBox",monthly);show("cfeRecDiaMesBox",monthly&&r.regraDia==="FIXO");show("cfeRecDiaSemanaBox",weekly);
    show("cfeRecNDiaBox",monthly&&r.regraDia==="NESIMO_DIA_UTIL");show("cfeRecMonthHint",monthly&&r.regraDia==="FIXO");
    const label=document.getElementById("cfeRecIntervaloTexto");if(label)label.textContent=({DIA:"dia(s)",SEMANA:"semana(s)",QUINZENA:"quinzena(s) de 15 dias",MES:"mês(es)",ANO:"ano(s)"})[r.unidade]||"";
    const preview=document.getElementById("cfeRecPreview");if(preview){try{
      const first=S().recurrenceStart(r.dataInicio,r),date=S().recurrenceDate(first,r);
      preview.textContent="Primeiro vencimento: "+dateLabel(date)+(date!==first?" (ajustado de "+dateLabel(first)+")":"");
    }catch(_){preview.textContent="Selecione a data inicial e a frequência."}}
  }
  function toggleAccountMode(){
    const mode=document.getElementById("cfeFormModo")?.value,parcel=document.getElementById("cfeParcelasBox"),rec=document.getElementById("cfeRecBox");
    if(parcel)parcel.hidden=mode!=="PARCELADA";
    if(rec){rec.hidden=mode!=="RECORRENTE";if(!rec.hidden&&!rec.dataset.inicializada){
      const due=document.getElementById("cfeFormVencimento")?.value;
      if(due){const month=document.getElementById("cfeRecDiaMes"),week=document.getElementById("cfeRecDiaSemana");if(month)month.value=String(Number(due.slice(8,10)));if(week)week.value=String(new Date(due+"T12:00:00Z").getUTCDay());}
      rec.dataset.inicializada="1";
    }toggleRecurrenceOptions();}
  }
  const sensitiveRequest=type=>["CRIACAO","EDICAO","CANCELAMENTO","EXCLUSAO","EDICAO_LOTE"].includes(String(type||"").toUpperCase());
  const passwordPanel=(id,hint)=>`<section class="cfe-account-form cfe-form-section"><h3>Confirmação de segurança</h3><p class="cfe-form-help">${esc(hint)}</p><label>Confirme sua senha<input id="${id}" type="password" autocomplete="current-password" required></label></section>`;
  function guardSensitiveDrawer(busy){
    const close=document.querySelector?.("#drawer .drawer-close"),overlay=document.querySelector?.("#drawer .drawer-overlay");
    const handle=()=>{if(busy()){notify("Aguarde a confirmação antes de fechar.","err");return;}U()?.closeDrawer?.();};
    if(close)close.onclick=handle;if(overlay)overlay.onclick=handle;
  }
  async function confirmPassword(id,context){
    const field=document.getElementById(id);let password=field?.value||"";
    if(!password){field?.focus?.();throw Error("Confirme sua senha para continuar.");}
    try{if(field)field.value="";const token=await W().confirmarSenha(password);if(!token||loadContext()!==context)throw Error("Sessão alterada. Reabra o lançamento.");return token;}
    finally{password="";}
  }
  const accountDrafts=new WeakMap(),inlineCategoryDrafts=new WeakMap();
  async function saveInlineCategory(){
    const field=document.getElementById("cfeInlineCategoryName"),select=document.getElementById("cfeFormCategoria"),account=document.getElementById("cfeFormDescricao"),button=document.getElementById("cfeInlineCategorySave");
    const context=loadContext(),allowed=()=>access().canEdit&&access().canConfigure;
    if(!field||!select||!account||!context||!allowed()||pendingAccountForms.has(account)||!auxReady(accountGroups)||accountDrafts.has(account)||(!financeConfirmed()&&!creationContextReady()))return;
    const name=String(field.value||"").trim();if(!name||name.length>120){notify("Informe o nome da categoria (até 120 caracteres).","err");field.focus?.();return;}
    let draft=inlineCategoryDrafts.get(field);
    if(draft?.busy)return;
    if(draft&&draft.name!==name&&!draft.finished){notify("Há uma categoria em confirmação. Restaure o nome para tentar novamente.","err");return;}
    if(draft?.finished)draft=null;
    const current=()=>loadContext()===context&&allowed()&&document.getElementById("cfeInlineCategoryName")===field&&document.getElementById("cfeFormCategoria")===select&&document.getElementById("cfeFormDescricao")===account;
    if(!draft){draft={name,key:accountCreationKey()};inlineCategoryDrafts.set(field,draft);}
    draft.busy=true;if(button)button.disabled=true;
    const save=document.getElementById("cfeSalvarConta");if(save)save.disabled=true;
    try{
      const normalized=name.toLocaleLowerCase("pt-BR");
      const existing=state.categories.find(c=>c.ativo!==false&&c.clientePlataformaId===currentUser().clientePlataformaId&&String(c.nome||"").trim().toLocaleLowerCase("pt-BR")===normalized);
      const result=existing||await S().salvarCategoria({nome:name,ativo:true},"",{id:draft.key,operacaoId:draft.key});
      if(!result?.id||result.clientePlataformaId!==currentUser().clientePlataformaId||result.ativo===false)throw Error("O servidor não confirmou a categoria nesta empresa.");
      draft.finished=true;if(!current())return;
      state.categories=[...state.categories.filter(c=>c.id!==result.id),result];
      select.innerHTML='<option value="">Selecione</option>'+optionList(state.categories,result.id);
      select.value=result.id;field.value="";const details=document.getElementById("cfeInlineCategory");if(details)details.open=false;
      notify(existing?"Categoria existente selecionada.":"Categoria criada e selecionada.");
    }catch(error){if(current())notify(error.message||"Não foi possível confirmar a categoria. Tente novamente.","err");}
    finally{draft.busy=false;if(current()){if(button)button.disabled=false;if(save)save.disabled=false;}}
  }
  function accountCreationKey(){
    return "cfe_"+(global.crypto?.randomUUID?.()||Date.now()+"_"+Math.random().toString(36).slice(2));
  }
  async function saveAccount(id=""){
    const field=document.getElementById("cfeFormDescricao"),button=document.getElementById("cfeSalvarConta");
    if(!field||pendingAccountForms.has(field)||!auxReady(accountGroups)||(id?!access().canEdit:!canManageLaunches()))return;
    let draft=accountDrafts.get(field);
    if(draft?.busy||draft?.finished||inlineCategoryDrafts.get(document.getElementById("cfeInlineCategoryName"))?.busy)return;
    try{
      const context=loadContext(),data=payloadFromForm();
      if(!context)throw new Error("Sessão financeira não identificada.");
      if(!data.categoriaId){const category=document.getElementById("cfeFormCategoria");category?.focus?.();category?.scrollIntoView?.({block:"center"});throw new Error("Categoria é obrigatória.");}
      const raw=String(data.valor||"").trim(),amount=Number(raw.includes(",")?raw.replace(/\./g,"").replace(",","."):raw);
      const amountCents=Math.round(amount*100);
      if(!data.descricao?.trim()||!Number.isSafeInteger(amountCents)||amountCents<=0||!data.vencimento)
        throw new Error("Descrição, valor e vencimento são obrigatórios.");
      const mode=document.getElementById("cfeFormModo")?.value||"UNICA";
      const recurrence=mode==="RECORRENTE"?recurrenceForm():null;
      if(recurrence){const first=S().recurrenceStart(recurrence.dataInicio,recurrence);if(!Number.isSafeInteger(recurrence.intervalo)||recurrence.intervalo<1||!Number.isSafeInteger(recurrence.limiteOcorrencias)||recurrence.limiteOcorrencias<0||recurrence.dataFim&&recurrence.dataFim<first)throw new Error("Confira a frequência, o limite e a data final da recorrência.");}
      const parcelas=Number(document.getElementById("cfeFormParcelas")?.value||2);
      if(mode==="PARCELADA"&&(!Number.isInteger(parcelas)||parcelas<2||parcelas>120||amountCents<parcelas))
        throw new Error("Informe de 2 a 120 parcelas, com ao menos R$ 0,01 em cada.");
      if(!id)Object.assign(data,initialReminderFromForm());
      if(!id&&requestOnlyCreation()&&!["UNICA","PARCELADA"].includes(mode))throw Error("Recorrência exige cadastro autorizado.");
      const signature=JSON.stringify([id,context,mode,data,parcelas,recurrence,requestOnlyCreation()]);
      if(draft&&draft.signature!==signature)
        throw new Error("Há um lançamento anterior em confirmação. Restaure os dados enviados ou confira o histórico antes de cadastrar outro.");
      if(!draft){draft={signature,key:accountCreationKey(),context,assigned:new Set()};accountDrafts.set(field,draft);}
      draft.busy=true;if(button)button.disabled=true;
      const requestOnly=!id&&requestOnlyCreation();
      const stillCurrent=()=>loadContext()===context&&(id?access().canEdit:requestOnly?access().canRequestCreation:access().canEdit);
      if(id){
        const patch={...data,valorCentavos:amountCents};
        delete patch.valor;
        if(!draft.edited){
          const token=await confirmPassword("cfeEditPassword",context);if(!stillCurrent())return;
          draft.attempted=true;const confirmed=await W().solicitarAlteracao(id,patch,"EDICAO","",{token,operacaoId:draft.key});
          if(confirmed?.ok!==true||typeof confirmed.aprovado!=="boolean")throw Error("Alteração não confirmada. Confira o histórico.");draft.edited=confirmed;
        }
        const result=draft.edited;
        const previous=state.accounts.find(a=>a.id===id);
        if(stillCurrent()&&data.responsavelAuthUid&&data.responsavelAuthUid!==previous?.responsavelAuthUid&&!draft.assigned.has(id)){
          await W().solicitarAtribuicao(id,data.responsavelAuthUid,data.responsavelNome);draft.assigned.add(id);
        }
        draft.finished=true;
        if(stillCurrent())notify(result.aprovado?"Alteração aplicada.":"Alteração enviada para aprovação.");
      }else if(requestOnly){
        if(!draft.requested){const result=await W().solicitarAlteracao("",{...data,valorCentavos:amountCents,modo:mode,parcelas},"CRIACAO","",{operacaoId:draft.key});if(result?.ok!==true||!result.solicitacaoId)throw Error("Solicitação não confirmada. Tente novamente.");draft.requested=result;}
        draft.finished=true;if(stillCurrent())notify(draft.requested.status==="APROVADA"?"Esta solicitação já foi aprovada.":draft.requested.status==="REJEITADA"?"Esta solicitação já foi rejeitada.":"Solicitação registrada; nenhum lançamento foi efetivado.");
      }else{
        const desiredResp=data.responsavelAuthUid;
        data.responsavelAuthUid=authUid();
        data.responsavelNome=currentUser().nome||currentUser().nomeCompleto||currentUser().email;
        if(!draft.created){
          if(mode==="PARCELADA")draft.created=await S().criarParcelamento({...data,parcelas},{id:draft.key});
          else if(mode==="RECORRENTE"){
            if(!draft.recurrence)draft.recurrence=await S().criarRecorrencia({...data,...recurrence},{id:draft.key});
            if(!stillCurrent())return;
            draft.horizon ||= [addDays(today(),365*3),draft.recurrence.dataInicio||data.vencimento].sort().at(-1);
            draft.created=await S().gerarOcorrenciasRecorrencia(draft.recurrence.id,{ate:draft.horizon,max:120,operacaoId:draft.key});
          }else draft.created=await S().criarConta(data,{id:draft.key});
        }
        const list=Array.isArray(draft.created)?draft.created:[draft.created];
        if(!list.length||list.some(item=>!item?.id))throw new Error("Nenhum lançamento foi confirmado. Confira o histórico.");
        if(!stillCurrent())return;
        if(desiredResp&&desiredResp!==authUid())for(const item of list){
          if(!stillCurrent())return;
          if(!draft.assigned.has(item.id)){
            await W().solicitarAtribuicao(item.id,desiredResp,state.responsibles.find(u=>(u.authUid||u.id)===desiredResp)?.nome||"");
            draft.assigned.add(item.id);
          }
        }
        draft.finished=true;
        if(stillCurrent())notify(desiredResp&&desiredResp!==authUid()?"Lançamento criado; atribuição enviada para aprovação.":"Lançamento criado.");
      }
      if(stillCurrent()){
        if(document.getElementById("cfeFormDescricao")===field)U().closeDrawer();
        if(!id&&state.tab==="lancamentos"){
          reportConfirmation=null;currentLoad=null;loadGeneration++;auxiliary.delete("requests");auxiliary.delete("history");setStatus("");
          renderLaunches();
        }else await load(state.forceAccess);
      }
    }catch(e){if(id&&draft&&!draft.attempted)accountDrafts.delete(field);if(!draft?.context||loadContext()===draft.context)notify(draft?.created?"Lançamento confirmado. Falta confirmar a atribuição. "+(e.message||""):e.message||"Não foi possível salvar.","err");}
    finally{if(draft)draft.busy=false;if(button)button.disabled=draft?.finished===true;}
  }

  function paymentRows(accountId,readOnly=false){const rows=state.payments.filter(p=>p.contaId===accountId);if(!rows.length)return'<div class="unified-empty"><strong>Nenhum pagamento.</strong></div>';return`<div class="unified-table-wrap"><table class="unified-table"><tbody>${rows.map(p=>`<tr><td>${dateLabel(p.dataPagamento)}</td><td>${money(p.valorPagoCentavos)}</td><td>${esc(p.formaPagamento||"-")}</td><td>${p.estornado?'<span class="unified-badge erro">Estornado</span>':!readOnly&&access().canReverse?`<button class="ghost-btn" onclick="IntegroControleFinanceiroUI.openReversePayment('${esc(p.id)}')">Estornar</button>`:""}</td></tr>`).join("")}</tbody></table></div>`;}
  // Eventos da ficha vêm exclusivamente de registros confirmados e vinculados.
  // O conteúdo completo dos snapshots não é despejado em tela (dados de banco,
  // comprovantes e detalhes de outras contas ficam fora da trilha resumida).
  const accountHistoryLabels={CRIAR_CONTA:"Conta criada",REGISTRAR_PAGAMENTO:"Baixa registrada",ESTORNAR_PAGAMENTO:"Baixa estornada",EDITAR_CONTA_MESMO_DIA:"Conta alterada",EDITAR_CONTA_LOTE:"Conta alterada em lote",EDITAR_CONTA_APROVADA:"Alteração aprovada e aplicada",EDITAR_CONTA_LOTE_APROVADA:"Alteração em lote aprovada e aplicada",CANCELAR_CONTA_MESMO_DIA:"Conta cancelada",CANCELAR_CONTA_APROVADA:"Cancelamento aprovado",SOLICITAR_ALTERACAO_COM_SENHA:"Alteração solicitada",SOLICITACAO_APROVAR:"Solicitação aprovada",SOLICITACAO_REJEITAR:"Solicitação rejeitada",CONFIGURAR_LEMBRETES:"Lembretes configurados",ANEXAR_DOCUMENTO:"Documento anexado",ANEXAR_COMPROVANTE:"Comprovante anexado",REMOVER_ANEXO:"Anexo removido"};
  function historyStamp(value){const d=value?.toDate?value.toDate():value?new Date(value):null;return d&&Number.isFinite(d.getTime())?d.getTime():null;}
  function historyTime(value){return value===null?"Data não registrada":new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"medium"}).format(new Date(value));}
  function historyChanges(event,id){
    if(event.entidadeTipo!=="CONTA"||event.entidadeId!==id||!event.antes||!event.depois)return [];
    const fields={descricao:"Descrição",vencimento:"Vencimento",competencia:"Competência",valorCentavos:"Valor previsto",valorPagoCentavos:"Valor baixado",saldoCentavos:"Saldo",status:"Situação",categoriaNome:"Categoria",fornecedorNome:"Fornecedor",empresaNome:"Empresa",centroCustoNome:"Centro de custo",responsavelNome:"Responsável",formaPagamentoPrevista:"Forma prevista",observacao:"Observação"};
    const value=(k,v)=>v===null||v===undefined||v===""?"Não informado":k.endsWith("Centavos")&&Number.isSafeInteger(v)?money(v):k==="vencimento"&&/^\d{4}-\d{2}-\d{2}$/.test(v)?dateLabel(v):String(v);
    return Object.entries(fields).filter(([k])=>Object.prototype.hasOwnProperty.call(event.antes,k)&&Object.prototype.hasOwnProperty.call(event.depois,k)&&event.antes[k]!==event.depois[k]).map(([k,l])=>`${l}: ${value(k,event.antes[k])} → ${value(k,event.depois[k])}`);
  }
  function accountHistoryEvents(data,id){
    const logs=Array.isArray(data?.auditoria)?data.auditoria:[],requests=Array.isArray(data?.solicitacoes)?data.solicitacoes:[];
    const events=logs.map(event=>({key:event.id,title:event.entidadeTipo==="CONTA"&&event.entidadeId!==id&&event.depois?.saldoReprogramadoContaId===id?"Saldo reprogramado criado":accountHistoryLabels[event.acao]||event.acao||"Evento registrado",author:event.usuarioNome||event.usuarioAuthUid||"Autor não registrado",at:historyStamp(event.criadoEm)||historyStamp(event.criadoEmTexto),changes:historyChanges(event,id)}));
    const created=data?.criacao,createdAt=historyStamp(created?.criadoEm)||historyStamp(created?.criadoEmTexto);
    if(createdAt!==null&&(created?.criadoPorNome||created?.criadoPorAuthUid)&&!events.some(e=>e.title==="Conta criada"||e.title==="Saldo reprogramado criado"))events.push({key:id+":cadastro",title:"Conta criada (registro de cadastro)",author:created.criadoPorNome||created.criadoPorAuthUid,at:createdAt,changes:[]});
    for(const r of requests){
      if(r.contaId!==id)continue;
      const type=String(r.tipo||"").replaceAll("_"," ").toLocaleLowerCase("pt-BR");
      if((r.criadoEm||r.criadoEmTexto)&&!logs.some(e=>e.entidadeTipo==="SOLICITACAO_FINANCEIRA"&&e.entidadeId===r.id&&String(e.acao).startsWith("SOLICITAR")))events.push({key:r.id+":solicitar",title:`Solicitação registrada: ${type||"financeira"}`,author:r.solicitanteNome||r.solicitanteAuthUid||"Autor não registrado",at:historyStamp(r.criadoEm)||historyStamp(r.criadoEmTexto),changes:[]});
      if(["APROVADA","REJEITADA"].includes(r.status)&&(r.decididoEm||r.decididoEmTexto)&&!logs.some(e=>e.entidadeTipo==="SOLICITACAO_FINANCEIRA"&&e.entidadeId===r.id&&String(e.acao).startsWith("SOLICITACAO_")))events.push({key:r.id+":decidir",title:`Solicitação ${r.status==="APROVADA"?"aprovada":"rejeitada"}: ${type||"financeira"}`,author:r.decisaoPorNome||r.decisaoPorAuthUid||"Autor não registrado",at:historyStamp(r.decididoEm)||historyStamp(r.decididoEmTexto),changes:[]});
    }
    return events.sort((a,b)=>(b.at??-1)-(a.at??-1)||String(a.key).localeCompare(String(b.key)));
  }
  async function loadAccountHistory(id,host){
    if(!host||host.dataset?.contaId!==id)return;
    const context=loadContext(),generation=loadGeneration,seq=actionSequence;
    const current=()=>host.isConnected&&host.closest("#drawer.show")&&document.getElementById("cfeAccountHistory")===host&&host.dataset.contaId===id&&seq===actionSequence&&generation===loadGeneration&&context===loadContext()&&financeConfirmed();
    host.setAttribute("aria-busy","true");host.innerHTML='<p role="status">Carregando histórico desta conta…</p>';
    try{
      const svc=S();if(typeof svc?.listarHistoricoConta!=="function")throw Error("Consulta indisponível.");
      const data=await svc.listarHistoricoConta(id,{todas:access().canApprove});if(!current())return;
      const events=accountHistoryEvents(data,id);
      host.innerHTML=events.length?`<ol class="cfe-account-history-list">${events.map(e=>`<li><strong>${esc(e.title)}</strong><div>${esc(e.author)} <span>· ${esc(historyTime(e.at))}</span></div>${e.changes.length?`<ul>${e.changes.map(c=>`<li>${esc(c)}</li>`).join("")}</ul>`:""}</li>`).join("")}</ol><small>Eventos registrados no sistema, do mais recente ao mais antigo.</small>`:'<div class="unified-empty"><strong>Nenhum evento de auditoria disponível para esta conta.</strong></div>';
    }catch(e){if(current()){host.innerHTML='<p role="alert">Não foi possível confirmar o histórico desta conta.</p><button type="button" class="ghost-btn" data-cfe-retry-history>Tentar novamente</button>';host.querySelector("[data-cfe-retry-history]")?.addEventListener("click",()=>loadAccountHistory(id,host));}}
    finally{if(current())host.removeAttribute("aria-busy");}
  }
  function openDetail(id){
    if(!financeConfirmed())return false;
    if(state.tab==="lancamentos")openTab("dashboard");
    actionSequence++;
    const readOnly=state.tab!=="dashboard",a=state.accounts.find(x=>x.id===id);
    if(!a)return;
    const final=["PAGO","CANCELADA"].includes(statusOf(a)),[tone]=eventTone(a),label=labelStatus(overviewStatus(a,today()));
    const displayAmount=v=>Number.isSafeInteger(v)?money(v):"Não informado";
    const detail=(label,value)=>`<div><small>${esc(label)}</small><strong>${esc(value||"Não informado")}</strong></div>`;
    U().openDrawer(a.descricao,"",`<div class="cfe-detail-view" id="cfeAccountDetail">
      <div class="cfe-detail-identity cfe-tone-${tone}"><div><span>${a.tipoMovimento==="RECEBER"?"Conta a receber":"Conta a pagar"}</span><div class="cfe-detail-status"><span class="cfe-urgency">${esc(label)}</span></div></div><div class="cfe-detail-status"><small>Vencimento</small><strong>${dateLabel(a.vencimento)}</strong></div></div>
      <div class="cfe-detail-amounts">${detail("Valor previsto",displayAmount(a.valorCentavos))}${detail(a.tipoMovimento==="RECEBER"?"Recebido":"Pago",displayAmount(a.valorPagoCentavos))}${detail("Saldo em aberto",displayAmount(a.saldoCentavos))}</div>
      <section class="cfe-detail-section"><h4>Informações da conta</h4><div class="cfe-detail-fields">${detail("Responsável",a.responsavelNome||a.criadoPorNome)}${detail("Categoria",a.categoriaNome)}${detail("Centro de custo",a.centroCustoNome)}${detail("Forma prevista",a.formaPagamentoPrevista)}${detail("Fornecedor",a.fornecedorNome)}${detail("Empresa",a.empresaNome)}</div>${a.observacao?`<div class="cfe-detail-observation">${detail("Observação",a.observacao)}</div>`:""}</section>
      <div class="drawer-actions cfe-detail-actions">${!readOnly&&access().canPay&&!final?`<button class="primary-btn" onclick="IntegroControleFinanceiroUI.openPayment('${esc(id)}')">${a.tipoMovimento==="RECEBER"?"Registrar recebimento":"Registrar pagamento"}</button>`:""}${!readOnly&&access().canAttach?`<button class="ghost-btn" onclick="IntegroControleFinanceiroUI.openAttachment('${esc(id)}')">Anexar comprovante</button>`:""}${!readOnly&&access().canEdit&&!final?`<button class="ghost-btn" onclick="IntegroControleFinanceiroUI.openAccount('${esc(id)}')">Editar conta</button><button class="ghost-btn" onclick="IntegroControleFinanceiroUI.configureReminders('${esc(id)}')">Configurar lembretes</button>`:""}${!readOnly&&access().canEdit&&(a.recorrenciaId||a.parcelamentoId)?`<button class="ghost-btn" onclick="IntegroControleFinanceiroUI.openBatchEdit('${esc(id)}')">Editar contas futuras</button>`:""}${!readOnly&&access().canEdit&&!final&&Number(a.valorPagoCentavos||0)===0&&!state.payments.some(p=>p.contaId===id&&!p.estornado)?`<button class="danger-btn" onclick="IntegroControleFinanceiroUI.askCancel('${esc(id)}')">Cancelar lançamento</button>`:""}</div>
      <section class="cfe-detail-section cfe-detail-history"><h4>${a.tipoMovimento==="RECEBER"?"Recebimentos":"Pagamentos"}</h4>${paymentRows(id,readOnly)}</section>
      <section class="cfe-detail-section cfe-detail-history"><h4>Histórico da conta</h4><div id="cfeAccountHistory" data-conta-id="${esc(id)}" aria-live="polite"></div></section>
      </div>`);
    const close=document.querySelector?.("#drawer:has(#cfeAccountDetail) .drawer-close");
    if(close){close.textContent="×";close.setAttribute("aria-label","Fechar detalhes da conta");close.type="button";}
    const body=document.querySelector?.("#drawer:has(#cfeAccountDetail) .drawer-side-body");if(body)body.scrollTop=0;
    void loadAccountHistory(id,document.getElementById("cfeAccountHistory"));
  }
  function openPayment(id){if(!access().canPay)return;return withAux(["banks"],()=>renderPaymentForm(id),financeConfirmed,"Registrar pagamento");}
  function renderPaymentForm(id){const a=state.accounts.find(x=>x.id===id);if(!a||!access().canPay||["PAGO","CANCELADA"].includes(statusOf(a)))return;const forms=(config().financeiro?.formasPagamento||[]).filter(x=>x.ativo!==false);U().openDrawer(a.descricao,"",`<div id="cfePaymentForm" class="cfe-payment-form"><h3>${a.tipoMovimento==="RECEBER"?"Registrar recebimento":"Registrar pagamento"}</h3><div class="cfe-payment-grid"><label>Valor real pago<input id="cfePagValor" inputmode="decimal" value="${(Number(a.saldoCentavos||0)/100).toFixed(2).replace(".",",")}"></label><label>Data de pagamento<input id="cfePagData" type="date" value="${today()}"></label><label>Tipo de baixa<select id="cfePagModo" onchange="IntegroControleFinanceiroUI.togglePaymentMode()"><option value="NORMAL">Pagamento normal</option><option value="QUITAR_VALOR_REAL">Quitar com valor diferente</option><option value="PARCIAL_REPROGRAMAR">Parcial e reagendar saldo</option></select></label><label id="cfePagNovoVencBox" hidden>Novo vencimento do saldo<input id="cfePagNovoVenc" type="date"></label><label>Forma<select id="cfePagForma"><option value="">Selecione</option>${forms.map(x=>`<option value="${esc(x.chave)}">${esc(x.nome)}</option>`).join("")}</select></label><label>Conta/Banco<select id="cfePagBanco"><option value="">Selecione</option>${optionList(state.bankAccounts)}</select></label><label>Juros<input id="cfePagJuros" inputmode="decimal"></label><label>Multa<input id="cfePagMulta" inputmode="decimal"></label><label>Desconto<input id="cfePagDesconto" inputmode="decimal"></label><label>Motivo da diferença<select id="cfePagMotivo"><option value="">Não se aplica</option><option value="JUROS">Juros</option><option value="MULTA">Multa</option><option value="DESCONTO">Desconto</option><option value="CORRECAO">Correção</option><option value="OUTRO">Outro</option></select></label><label style="grid-column:1/-1">Comprovante ${config().financeiro?.comprovantePagamentoObrigatorio?"(obrigatório)":"(opcional)"}<input id="cfePagArquivo" type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"></label><label style="grid-column:1/-1">Observação<textarea id="cfePagObs"></textarea></label></div><div class="drawer-actions cfe-payment-actions"><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.backToAccount('${esc(id)}')">Voltar</button><button id="cfeConfirmarBaixa" type="button" class="primary-btn" onclick="IntegroControleFinanceiroUI.savePayment('${esc(id)}')">Confirmar baixa</button></div></div>`);
    const close=document.querySelector?.("#drawer:has(#cfePaymentForm) .drawer-close");
    if(close){close.textContent="×";close.setAttribute("aria-label","Voltar aos detalhes da conta");close.type="button";close.onclick=()=>backToAccount(id);}
    const overlay=document.querySelector?.("#drawer:has(#cfePaymentForm) .drawer-overlay");if(overlay)overlay.onclick=()=>backToAccount(id);
  }
  function backToAccount(id){const field=document.getElementById("cfePagValor"),draft=field&&paymentDrafts.get(field);if(draft?.busy){notify("Aguarde a confirmação da baixa.","err");return;}if(draft?.sent&&!draft.finished){notify("Confirme a situação da baixa antes de sair desta operação.","err");return;}openDetail(id);}

  function togglePaymentMode(){const box=document.getElementById("cfePagNovoVencBox");if(box)box.hidden=document.getElementById("cfePagModo")?.value!=="PARCIAL_REPROGRAMAR";}
  const paymentDrafts = new WeakMap();
  async function savePayment(id) {
    const field = document.getElementById("cfePagValor");
    if (!field) return;
    const button = document.getElementById("cfeConfirmarBaixa");
    let draft = paymentDrafts.get(field);
    if (draft?.busy || draft?.finished) return;

    const receipt = document.getElementById("cfePagArquivo")?.files?.[0];
    if (config().financeiro?.comprovantePagamentoObrigatorio && !receipt) {
      notify("O comprovante é obrigatório nesta empresa.", "err");
      return;
    }
    const value = name => document.getElementById(name)?.value;
    const mode = value("cfePagModo") || "NORMAL";
    const input = {
      valorPago: field.value, dataPagamento: value("cfePagData"), formaPagamento: value("cfePagForma"),
      bancoContaId: value("cfePagBanco"), juros: value("cfePagJuros"), multa: value("cfePagMulta"),
      desconto: value("cfePagDesconto"), observacao: value("cfePagObs"), modoPagamento: mode,
      quitarIntegralmente: mode === "QUITAR_VALOR_REAL", reprogramarSaldo: mode === "PARCIAL_REPROGRAMAR",
      novoVencimentoSaldo: value("cfePagNovoVenc"), motivoDiferenca: value("cfePagMotivo")
    };
    const signature = JSON.stringify([id, authUid(), currentUser().clientePlataformaId, input,receipt?[receipt.name,receipt.size,receipt.type,receipt.lastModified]:null]);
    if (draft && draft.signature !== signature) {
      notify(draft.payment ? "A baixa já foi registrada. Confira o histórico antes de fazer outra." :
        "A baixa anterior ainda não foi confirmada. Restaure os dados enviados para tentar novamente ou confira o histórico da conta antes de lançar outra baixa.", "err");
      return;
    }
    // O serviço grava a chave no objeto enviado; conservar o objeto mantém a chave no reenvio.
    if (!draft) {
      draft = { signature, input, context:loadContext() };
      draft.input.operacaoId=global.IntegroEnterpriseFinancePaymentGuard?.operationId?.()||("pagemp_"+(global.crypto?.randomUUID?.()||Date.now()+"_"+Math.random().toString(36).slice(2)));
      paymentDrafts.set(field, draft);
    }
    draft.busy = true;
    if (button) {button.disabled = true;button.textContent=receipt&&!draft.receipt?"Enviando comprovante…":"Confirmando baixa…";}
    try {
      if(receipt&&!draft.receipt){
        if(typeof S().prepararComprovantePagamento!=="function")throw new Error("Envio seguro do comprovante indisponível.");
        draft.receipt=await S().prepararComprovantePagamento(id,draft.input.operacaoId,receipt);
        draft.input.comprovantes=[draft.receipt];
      }
      if(button)button.textContent="Confirmando baixa…";
      if(loadContext()!==draft.context||!financeConfirmed())throw new Error("Sessão alterada; baixa não enviada.");
      draft.sent=true;
      const p = draft.payment || await S().registrarPagamento(id, draft.input);
      if(!p?.id&&!p?.pendente)throw new Error("A baixa ainda não foi confirmada. Confira a situação antes de repetir.");
      draft.payment = p;
      draft.finished = true;
      if(loadContext()!==draft.context)return;
      if (document.getElementById("cfePagValor") === field) U().closeDrawer();
      notify(p?.pendente ? "Pagamento retroativo enviado para aprovação." : "Pagamento registrado.");
      const updated=await load(state.forceAccess,{afterPayment:true,retroactive:p?.pendente===true});
      if(!updated&&loadContext()===draft.context)notify("Baixa confirmada pelo servidor; os totais ainda precisam ser atualizados. Não repita o pagamento.","err");
    } catch (e) {
      const code = String(e?.code || "").replace(/^functions\//, "");
      if (!draft.payment && (!draft.sent || ["invalid-argument", "failed-precondition", "permission-denied", "unauthenticated", "not-found"].includes(code))) {
        paymentDrafts.delete(field);
      }
      notify(e.message || "Não foi possível confirmar a baixa.", "err");
    } finally {
      draft.busy = false;
      if (button) {button.disabled = draft.finished === true;button.textContent=draft.finished?"Baixa confirmada":"Confirmar baixa";}
    }
  }
  const cancelDrafts=new WeakMap();
  function askCancel(id){
    const a=state.accounts.find(x=>x.id===id);if(!financeConfirmed()||!access().canEdit||!a||["PAGO","CANCELADA"].includes(statusOf(a)))return;
    if(Number(a.valorPagoCentavos||0)>0){notify("Lançamento com pagamento não pode ser cancelado.","err");return;}
    U().openDrawer("Cancelar lançamento",`${a.descricao} · ${money(a.valorCentavos)}`,`<label>Motivo<textarea id="cfeCancelMotivo" rows="4"></textarea></label>${passwordPanel("cfeCancelPassword","Confira a conta. O cancelamento será registrado na auditoria, sem excluir o histórico.")}<div class="drawer-actions"><button id="cfeCancelConfirm" class="danger-btn" onclick="IntegroControleFinanceiroUI.confirmCancel('${esc(id)}')">Confirmar cancelamento</button></div>`);
    guardSensitiveDrawer(()=>cancelDrafts.get(document.getElementById("cfeCancelMotivo"))?.busy);
  }
  async function confirmCancel(id){
    const field=document.getElementById("cfeCancelMotivo"),button=document.getElementById("cfeCancelConfirm"),context=loadContext(),reason=String(field?.value||"").trim();
    if(!field||!context||!access().canEdit)return;
    let draft=cancelDrafts.get(field);if(draft?.busy)return;
    try{
      if(reason.length<3)throw Error("Informe o motivo.");
      if(draft&&draft.reason!==reason)throw Error("Cancelamento em confirmação. Restaure o motivo informado.");
      if(!draft){draft={reason,key:accountCreationKey()};cancelDrafts.set(field,draft);}
      draft.busy=true;if(button)button.disabled=true;
      const token=await confirmPassword("cfeCancelPassword",context);
      if(loadContext()!==context||!access().canEdit)return;
      draft.attempted=true;
      const result=await W().solicitarAlteracao(id,{},"CANCELAMENTO",reason,{token,operacaoId:draft.key});
      if(result?.ok!==true||typeof result.aprovado!=="boolean")throw Error("Cancelamento não confirmado. Confira o histórico.");
      if(loadContext()!==context)return;
      U().closeDrawer();await load(state.forceAccess);notify(result.aprovado?"Lançamento cancelado.":"Cancelamento enviado para aprovação.");
    }catch(e){if(draft&&!draft.attempted)cancelDrafts.delete(field);if(loadContext()===context)notify(e.message,"err");}
    finally{if(draft)draft.busy=false;if(button)button.disabled=false;}
  }
  const batchDrafts=new WeakMap();
  const batchFingerprint=a=>({id:String(a.id),vencimento:String(a.vencimento||"").trim(),descricao:String(a.descricao||"").trim(),observacao:String(a.observacao||"").trim(),valorCentavos:Number(a.valorCentavos),valorPagoCentavos:Number(a.valorPagoCentavos),atualizadoEmTexto:String(a.atualizadoEmTexto||"").trim()});
  function futureGroup(anchor,from){
    const key=anchor.recorrenciaId?"recorrenciaId":anchor.parcelamentoId?"parcelamentoId":"";
    return key?state.accounts.filter(a=>a[key]===anchor[key]&&a.clientePlataformaId===anchor.clientePlataformaId&&a.vencimento>=from&&a.vencimento>today()&&!["PAGO","CANCELADA"].includes(statusOf(a))&&a.valorPagoCentavos===0&&Number.isSafeInteger(a.valorCentavos)&&a.valorCentavos>0&&a.saldoCentavos===a.valorCentavos).sort((a,b)=>String(a.id).localeCompare(String(b.id))):[];
  }
  function openBatchEdit(id){
    const a=state.accounts.find(x=>x.id===id);
    if(!financeConfirmed()||!access().canEdit||!a||!(a.recorrenciaId||a.parcelamentoId))return;
    U().openDrawer("Editar contas futuras",a.descricao,`<div class="cfe-account-form"><section class="cfe-form-section"><p class="cfe-form-help">Altera apenas ocorrências futuras já geradas, sem pagamentos. As ocorrências ainda não geradas mantêm a regra atual da recorrência.</p><div class="cfe-form-grid">
      <label>A partir de<input id="cfeBatchFrom" type="date" value="${addDays(today(),1)}" min="${addDays(today(),1)}"></label><label>Novo valor por conta (opcional)<input id="cfeBatchValue" inputmode="decimal" placeholder="Manter valor"></label>
      <label class="cfe-form-full">Nova descrição (opcional)<input id="cfeBatchName" placeholder="Manter descrição"></label>
      <label>Deslocar vencimentos (dias)<input id="cfeBatchShift" type="number" min="-365" max="365" value="0"></label>
      <label class="cfe-form-full"><span><input id="cfeBatchChangeObs" type="checkbox" style="width:auto!important;min-height:0!important;display:inline!important"> Alterar observação (permite limpar)</span><textarea id="cfeBatchObs" placeholder="Nova observação"></textarea></label></div><button class="ghost-btn" type="button" onclick="IntegroControleFinanceiroUI.previewBatchEdit('${esc(id)}')">Conferir alterações</button></section><div id="cfeBatchReview"></div></div>`);
    guardSensitiveDrawer(()=>batchDrafts.get(document.getElementById("cfeBatchReview"))?.busy);
  }
  function batchPayload(id){
    const anchor=state.accounts.find(x=>x.id===id),from=fieldValue("cfeBatchFrom"),shift=Number(fieldValue("cfeBatchShift")||0),name=fieldValue("cfeBatchName").trim(),obs=fieldValue("cfeBatchObs"),raw=fieldValue("cfeBatchValue").trim(),patch={};
    if(!anchor||!/^\d{4}-\d{2}-\d{2}$/.test(from)||from<=today()||!Number.isInteger(shift)||Math.abs(shift)>365)throw Error("Confira a data futura e o deslocamento.");
    if(name)patch.descricao=name;if(document.getElementById("cfeBatchChangeObs")?.checked)patch.observacao=obs;
    if(raw){const amount=Math.round(Number(raw.includes(",")?raw.replace(/\./g,"").replace(",","."):raw)*100);if(!Number.isSafeInteger(amount)||amount<=0)throw Error("Valor inválido.");patch.valorCentavos=amount;}
    if(!Object.keys(patch).length&&!shift)throw Error("Informe pelo menos uma alteração.");
    const rows=futureGroup(anchor,from);
    if(!rows.length||rows.length>120)throw Error("Selecione um período com 1 a 120 ocorrências futuras elegíveis.");
    if(rows.some(a=>addDays(a.vencimento,shift)<=today()))throw Error("Os vencimentos devem permanecer no futuro.");
    return {rows,data:{aPartirDe:from,deslocamentoDias:shift,patch,alvos:rows.map(batchFingerprint)}};
  }
  function previewBatchEdit(id){
    const host=document.getElementById("cfeBatchReview");if(!host||!financeConfirmed()||!access().canEdit)return;
    const before=batchDrafts.get(host);if(before?.busy||before?.attempted){notify("Há uma alteração em confirmação. Aguarde ou confira o histórico.","err");return;}
    try{
      const {rows,data}=batchPayload(id),sig=JSON.stringify([id,data]);batchDrafts.set(host,{signature:sig,key:accountCreationKey()});
      host.innerHTML=`<section class="cfe-form-section"><h3>${rows.length} conta(s) serão alteradas</h3><p class="cfe-form-help">Confira os valores, nomes, observações e vencimentos antes de confirmar. Pagas e parcialmente pagas não entram.</p><div class="cfe-account-list">${rows.map(a=>`<article class="unified-record-card"><strong>${esc(a.descricao)}${data.patch.descricao?" → "+esc(data.patch.descricao):""}</strong><p>${dateLabel(a.vencimento)} → ${dateLabel(addDays(a.vencimento,data.deslocamentoDias))} · ${money(a.valorCentavos)} → ${money(data.patch.valorCentavos??a.valorCentavos)}</p>${data.patch.observacao!==undefined?`<small>Observação: ${esc(a.observacao||"—")} → ${esc(data.patch.observacao)}</small>`:""}</article>`).join("")}</div></section>${passwordPanel("cfeBatchPassword","Confirme sua senha para aplicar ou solicitar aprovação do lote.")}<button id="cfeBatchConfirm" type="button" class="primary-btn" onclick="IntegroControleFinanceiroUI.confirmBatchEdit('${esc(id)}')">Confirmar ${rows.length} alterações</button>`;
    }catch(e){host.innerHTML="";notify(e.message,"err");}
  }
  async function confirmBatchEdit(id){
    const host=document.getElementById("cfeBatchReview"),button=document.getElementById("cfeBatchConfirm"),draft=host&&batchDrafts.get(host),context=loadContext();
    if(!draft||draft.busy||!context||!access().canEdit)return;
    try{
      const {data}=batchPayload(id);if(JSON.stringify([id,data])!==draft.signature)throw Error("Confira novamente a prévia antes de continuar.");
      draft.busy=true;if(button)button.disabled=true;
      const token=await confirmPassword("cfeBatchPassword",context);if(loadContext()!==context||!access().canEdit)return;
      draft.attempted=true;
      const result=await W().editarLote(id,data,{token,operacaoId:draft.key});
      if(result?.ok!==true||typeof result.aprovado!=="boolean")throw Error("Alteração não confirmada. Confira o histórico.");
      if(loadContext()===context){U().closeDrawer();await load(state.forceAccess);notify(result.aprovado?"Contas futuras alteradas.":"Lote enviado para aprovação.");}
    }catch(e){if(loadContext()===context)notify(e.message,"err");}
    finally{draft.busy=false;if(button)button.disabled=false;}
  }

  function openAttachment(id){U().openDrawer("Anexar documento","Boleto, nota fiscal, recibo ou comprovante — arquivos de até 10 MB.",`<label>Arquivo <small>até 10 MB</small><input id="cfeArqFile" type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"></label><div class="drawer-actions"><button class="primary-btn" onclick="IntegroControleFinanceiroUI.uploadAttachment('${esc(id)}')">Enviar</button></div>`);}
  async function uploadAttachment(id){try{await S().anexarArquivo(id,document.getElementById("cfeArqFile")?.files?.[0],{tipo:"DOCUMENTO"});U().closeDrawer();await load(state.forceAccess);notify("Documento anexado.");}catch(e){notify(e.message,"err");}}
  const referenceDrafts=new WeakMap();
  const fieldValue=id=>document.getElementById(id)?.value||"";
  const belongs=(row,id)=>!id||(row&&row.clientePlataformaId===currentUser().clientePlataformaId);
  const referenceInput=(label,id,value="",type="text")=>`<label>${esc(label)}<input id="${id}" type="${type}" value="${esc(value||"")}"></label>`;
  const referenceActive=row=>`<label><input id="cfeRefAtivo" type="checkbox"${row.ativo!==false?" checked":""}> Cadastro ativo</label>`;
  function closeReferenceForm(fieldId){
    const field=document.getElementById(fieldId),draft=field&&referenceDrafts.get(field);
    if(draft?.busy){notify("Aguarde a confirmação do cadastro antes de fechar.","err");return;}
    U().closeDrawer();
  }
  const referenceActions=(field,action)=>`<div class="drawer-actions cfe-form-actions"><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.closeReferenceForm('${field}')">Cancelar</button><button type="button" id="cfeRefSalvar" class="primary-btn" onclick="${action}">Salvar cadastro</button></div>`;
  function bindReferenceClose(fieldId){
    const close=document.querySelector?.("#drawer:has(.cfe-catalog-form) .drawer-close");if(close){close.textContent="×";close.setAttribute("aria-label","Fechar cadastro");close.onclick=()=>closeReferenceForm(fieldId);}
    const overlay=document.querySelector?.("#drawer:has(.cfe-catalog-form) .drawer-overlay");if(overlay)overlay.onclick=()=>closeReferenceForm(fieldId);
  }
  async function saveReferenceForm(fieldId,type,id,input,method,allowed){
    const field=document.getElementById(fieldId),button=document.getElementById("cfeRefSalvar");
    if(!field||!allowed())return;
    const context=loadContext();if(!context)return;
    const signature=JSON.stringify([context,type,id,input]);
    let draft=referenceDrafts.get(field);
    if(draft?.busy||draft?.finished)return;
    if(draft&&draft.signature!==signature){notify("Há um cadastro em confirmação. Restaure os dados enviados antes de tentar novamente.","err");return;}
    if(!draft){draft={signature,key:accountCreationKey()};referenceDrafts.set(field,draft);}
    draft.busy=true;if(button)button.disabled=true;
    try{
      const result=await method(input,id,{id:draft.key,operacaoId:draft.key});
      if(!result?.id)throw Error("O servidor não confirmou o cadastro.");
      draft.finished=true;
      if(loadContext()!==context||!allowed())return;
      if(document.getElementById(fieldId)===field)U().closeDrawer();
      const updated=await load(true);
      if(loadContext()===context)notify(updated?"Cadastro salvo.":"Cadastro confirmado; atualize a lista para consultar os dados.","info");
    }catch(error){if(loadContext()===context)notify(error.message||"Não foi possível confirmar o cadastro.","err");}
    finally{draft.busy=false;if(button)button.disabled=draft.finished===true;}
  }
  function openSupplier(id=""){
    if(!access().canEdit)return;const row=state.suppliers.find(x=>x.id===id);
    if(!belongs(row,id))return;
    const r=row||{};
    U().openDrawer(id?"Editar fornecedor":"Novo fornecedor","",`<div class="cfe-account-form cfe-reference-form cfe-catalog-form">
      <section class="cfe-form-section"><h3>Identificação e contato</h3><div class="cfe-form-grid">
      ${referenceInput("Nome *","cfeForNome",r.nome)}${referenceInput("CPF/CNPJ","cfeForDocumento",r.documento)}
      ${referenceInput("Telefone","cfeForTelefone",r.telefone,"tel")}${referenceInput("WhatsApp","cfeForWhatsApp",r.whatsapp,"tel")}
      ${referenceInput("E-mail","cfeForEmail",r.email,"email")}
      <label>Categoria padrão<select id="cfeForCategoria"><option value="">Sem categoria</option>${optionList(state.categories.filter(c=>c.ativo!==false||c.id===r.categoriaPadraoId).map(c=>({...c,ativo:true})),r.categoriaPadraoId)}</select></label></div></section>
      <section class="cfe-form-section"><h3>Dados de pagamento</h3><div class="cfe-form-grid">
      ${referenceInput("PIX","cfeForPix",r.chavePix)}${referenceInput("Banco","cfeForBanco",r.banco)}${referenceInput("Agência","cfeForAgencia",r.agencia)}${referenceInput("Conta","cfeForConta",r.conta)}
      <label class="cfe-form-full">Observações<textarea id="cfeForObs" rows="3">${esc(r.observacoes||"")}</textarea></label></div></section>
      </div>${referenceActions("cfeForNome","IntegroControleFinanceiroUI.saveSupplier('"+esc(id)+"')")}`);
    bindReferenceClose("cfeForNome");
  }
  async function saveSupplier(id=""){
    const row=state.suppliers.find(x=>x.id===id);if(!belongs(row,id))return;
    const category=selected(state.categories,fieldValue("cfeForCategoria"));
    const input={nome:fieldValue("cfeForNome"),documento:fieldValue("cfeForDocumento"),telefone:fieldValue("cfeForTelefone"),whatsapp:fieldValue("cfeForWhatsApp"),
      email:fieldValue("cfeForEmail"),chavePix:fieldValue("cfeForPix"),banco:fieldValue("cfeForBanco"),agencia:fieldValue("cfeForAgencia"),conta:fieldValue("cfeForConta"),
      categoriaPadraoId:category?.id||"",categoriaPadraoNome:category?.nome||"",observacoes:fieldValue("cfeForObs")};
    if(!input.nome.trim()){notify("Nome do fornecedor é obrigatório.","err");return;}
    return saveReferenceForm("cfeForNome","fornecedor",id,input,S().salvarFornecedor,()=>access().canEdit);
  }
  function openCatalog(type,id=""){
    if(!access().canConfigure||!catalogTypes[type])return;
    const spec=catalogTypes[type],row=state[spec.list].find(x=>x.id===id);
    if(!belongs(row,id))return;
    const r=row||{};let extra="";
    if(type==="categoria"){
      const parents=state.categories.filter(c=>c.id!==id&&(c.ativo!==false||c.id===r.paiId)).map(c=>({...c,ativo:true}));
      const color=/^#[0-9a-f]{6}$/i.test(r.cor||"")?r.cor:"#64748b";
      extra=`<label>Categoria pai<select id="cfeCatPai"><option value="">Sem categoria pai</option>${optionList(parents,r.paiId)}</select></label>${referenceInput("Cor","cfeCatCor",color,"color")}`;
    }
    if(type==="empresa")extra=referenceInput("CPF/CNPJ","cfeCatDocumento",r.documento)+referenceInput("Nome fantasia","cfeCatFantasia",r.nomeFantasia);
    if(type==="banco")extra=referenceInput("Banco","cfeCatBanco",r.banco)+referenceInput("Agência","cfeCatAgencia",r.agencia)+referenceInput("Conta","cfeCatConta",r.conta)+
      referenceInput("Tipo de conta","cfeCatTipoConta",r.tipoConta)+referenceInput("PIX","cfeCatPix",r.chavePix)+
      `<label>Empresa<select id="cfeCatEmpresa"><option value="">Empresa principal</option>${optionList(state.companies.filter(c=>c.ativo!==false||c.id===r.empresaId).map(c=>({...c,ativo:true})),r.empresaId)}</select></label>`;
    const titles={empresa:"Nova empresa",categoria:"Nova categoria",centro:"Novo centro de custo",banco:"Nova conta bancária"};
    U().openDrawer(id?"Editar "+spec.label:titles[type],"",`<div class="cfe-account-form cfe-reference-form cfe-catalog-form"><section class="cfe-form-section"><h3>Dados do cadastro</h3><div class="cfe-form-grid">${referenceInput("Nome *","cfeCatNome",r.nome)}${referenceInput("Descrição","cfeCatDescricao",r.descricao)}${extra}
      <label class="cfe-form-full" style="display:flex;align-items:center;gap:8px"><input id="cfeRefAtivo" type="checkbox"${r.ativo!==false?" checked":""}> Cadastro ativo</label></div></section></div>
      ${referenceActions("cfeCatNome","IntegroControleFinanceiroUI.saveCatalog('"+type+"','"+esc(id)+"')")}`);
    bindReferenceClose("cfeCatNome");
  }
  async function saveCatalog(type,id=""){
    const spec=catalogTypes[type];if(!spec||!belongs(state[spec.list].find(x=>x.id===id),id))return;
    const base={nome:fieldValue("cfeCatNome"),descricao:fieldValue("cfeCatDescricao"),ativo:document.getElementById("cfeRefAtivo")?.checked!==false};
    if(!base.nome.trim()){notify("Nome é obrigatório.","err");return;}
    let method,input=base;
    if(type==="categoria"){const parent=selected(state.categories,fieldValue("cfeCatPai"));method=S().salvarCategoria;input={...base,paiId:parent?.id||"",paiNome:parent?.nome||"",cor:fieldValue("cfeCatCor")};}
    else if(type==="centro")method=S().salvarCentroCusto;
    else if(type==="empresa"){method=S().salvarEmpresa;input={...base,documento:fieldValue("cfeCatDocumento"),nomeFantasia:fieldValue("cfeCatFantasia")};}
    else if(type==="banco"){method=S().salvarContaBancaria;input={...base,banco:fieldValue("cfeCatBanco"),agencia:fieldValue("cfeCatAgencia"),conta:fieldValue("cfeCatConta"),tipoConta:fieldValue("cfeCatTipoConta"),chavePix:fieldValue("cfeCatPix"),empresaId:fieldValue("cfeCatEmpresa")};}
    return saveReferenceForm("cfeCatNome",type,id,input,method,()=>access().canConfigure);
  }
  function openBudget(id=""){
    if(!access().canConfigure||!config().financeiro?.orcamento?.ativo)return;
    const row=state.budgets.find(x=>x.id===id);if(!belongs(row,id))return;
    const r=row||{};
    U().openDrawer(id?"Editar orçamento":"Novo orçamento","Limite informativo — nunca bloqueia o lançamento.",`<div class="unified-filterbar cfe-reference-form" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">
      <label>Categoria<select id="cfeBudCategoria"><option value="">Geral</option>${optionList(state.categories.filter(c=>c.ativo!==false||c.id===r.categoriaId).map(c=>({...c,ativo:true})),r.categoriaId)}</select></label>
      <label>Centro de custo<select id="cfeBudCentro"><option value="">Geral</option>${optionList(state.costCenters.filter(c=>c.ativo!==false||c.id===r.centroCustoId).map(c=>({...c,ativo:true})),r.centroCustoId)}</select></label>
      ${referenceInput("Início","cfeBudInicio",r.periodoInicio,"date")}${referenceInput("Fim","cfeBudFim",r.periodoFim,"date")}
      ${referenceInput("Limite *","cfeBudLimite",r.limiteCentavos?String((r.limiteCentavos/100).toFixed(2)).replace(".",","):"")}${referenceActive(r)}</div>
      <div class="drawer-actions"><button id="cfeRefSalvar" class="primary-btn" onclick="IntegroControleFinanceiroUI.saveBudget('${esc(id)}')">Salvar</button></div>`);
  }
  async function saveBudget(id=""){
    const row=state.budgets.find(x=>x.id===id);if(!belongs(row,id))return;
    const c=selected(state.categories,fieldValue("cfeBudCategoria")),cc=selected(state.costCenters,fieldValue("cfeBudCentro")),conf=config().financeiro?.orcamento;
    const start=fieldValue("cfeBudInicio"),end=fieldValue("cfeBudFim"),raw=fieldValue("cfeBudLimite"),amount=Number(raw.includes(",")?raw.replace(/\./g,"").replace(",","."):raw);
    if(!start||!end||end<start||!Number.isFinite(amount)||amount<=0){notify("Confira o período e o limite positivo do orçamento.","err");return;}
    const input={categoriaId:c?.id||"",categoriaNome:c?.nome||"",centroCustoId:cc?.id||"",centroCustoNome:cc?.nome||"",periodoInicio:start,periodoFim:end,
      limite:raw,ativo:document.getElementById("cfeRefAtivo")?.checked!==false,alertaPercentual1:row?.alertaPercentual1||conf?.alertaPercentual1||80,
      alertaPercentual2:row?.alertaPercentual2||conf?.alertaPercentual2||100};
    return saveReferenceForm("cfeBudLimite","orcamento",id,input,S().salvarOrcamento,()=>access().canConfigure&&config().financeiro?.orcamento?.ativo===true);
  }
  function configureReminders(id){if(!access().canEdit)return;return withAux(["reminders","people"],()=>renderReminderForm(id),financeConfirmed,"Definir lembrete");}
  function renderReminderForm(id){
    const account=state.accounts.find(a=>a.id===id);
    if(!access().canEdit||!belongs(account,id)||["PAGO","CANCELADA"].includes(statusOf(account))||Number(account.saldoCentavos)<=0)return;
    const records=state.reminders.filter(r=>r.contaId===id&&r.clientePlataformaId===currentUser().clientePlataformaId);
    const pending=records.find(r=>r.status==="PENDENTE"),recipients=[...new Set(records.filter(r=>r.status==="PENDENTE").map(r=>r.responsavelAuthUid||account.responsavelAuthUid||authUid()))],hour=pending?.horaLembrete||"09:00";if(!recipients.length)recipients.push(account.responsavelAuthUid||authUid());
    const days=[...new Set([7,3,1,0,...records.map(r=>Number(r.diasAntes)).filter(n=>Number.isInteger(n)&&n>=0&&n<=365)])].sort((a,b)=>b-a);
    U().openDrawer(account.descricao,"",`<div id="cfeReminderForm"><h3>Configurar lembretes</h3><p>Vencimento: ${dateLabel(account.vencimento)}</p><div id="cfeReminderOptions" class="cfe-reminder-options">${days.map(v=>{
      const matching=records.filter(x=>Number(x.diasAntes)===v),sent=matching.some(r=>r.status==="ENVIADO"),checked=matching.some(r=>r.status==="PENDENTE");
      return `<label><input type="checkbox" data-cfe-reminder="${v}"${checked?" checked":""}> <span>${v===0?"No vencimento":v===1?"1 dia antes":`${v} dias antes`}</span>${sent?'<small>Enviado</small>':""}</label>`;
    }).join("")}</div><div class="cfe-payment-grid"><label>Outra antecedência (dias)<input id="cfeReminderCustom" type="number" min="0" max="365" placeholder="Opcional"></label><label>Data adicional<input id="cfeReminderDate" type="date" min="${addDays(account.vencimento,-365)}" max="${esc(account.vencimento)}"></label><label>Horário (Brasília)<input id="cfeReminderHour" type="time" step="60" value="${esc(hour)}"></label>${reminderRecipients("existing",recipients)}</div><p class="cfe-reminder-note">Cada data selecionada notificará todas as pessoas marcadas. A entrega é verificada a cada 5 minutos e pode atrasar cerca de 5 minutos, mais o processamento. Desmarque avisos pendentes para cancelá-los; os enviados ficam no histórico.</p><div class="drawer-actions cfe-reminder-actions"><button type="button" class="ghost-btn" onclick="IntegroControleFinanceiroUI.backFromReminders('${esc(id)}')">Voltar</button><button id="cfeRefSalvar" class="primary-btn" onclick="IntegroControleFinanceiroUI.saveReminders('${esc(id)}')">Salvar lembretes</button></div></div>`);
    const close=document.querySelector?.("#drawer:has(#cfeReminderForm) .drawer-close");if(close){close.textContent="×";close.setAttribute("aria-label","Voltar aos detalhes da conta");close.onclick=()=>backFromReminders(id);}
    const overlay=document.querySelector?.("#drawer:has(#cfeReminderForm) .drawer-overlay");if(overlay)overlay.onclick=()=>backFromReminders(id);
  }
  function backFromReminders(id){const field=document.getElementById("cfeReminderOptions"),draft=field&&referenceDrafts.get(field);if(draft?.busy){notify("Aguarde a confirmação dos lembretes.","err");return;}openDetail(id);
  }
  async function saveReminders(id){
    const account=state.accounts.find(a=>a.id===id);
    if(!belongs(account,id)||["PAGO","CANCELADA"].includes(statusOf(account)))return;
    const diasAntes=[...document.querySelectorAll("[data-cfe-reminder]:checked")].map(x=>Number(x.dataset.cfeReminder));
    const raw=document.getElementById("cfeReminderCustom")?.value;if(raw){const custom=Number(raw);if(!Number.isInteger(custom)||custom<0||custom>365){notify("Informe a antecedência entre 0 e 365 dias.","err");return;}diasAntes.push(custom);}
    const date=document.getElementById("cfeReminderDate")?.value;try{if(date)diasAntes.push(reminderOffset(account.vencimento,date));}catch(e){notify(e.message,"err");return;}
    const hora=document.getElementById("cfeReminderHour")?.value||"",recipient=selectedRecipients("existing");if(!reminderHourValid(hora)||diasAntes.length&&!recipient.length){notify("Confira horário e destinatários.","err");return;}
    return saveReferenceForm("cfeReminderOptions","lembretes",id,{diasAntes:[...new Set(diasAntes)],hora,recipient},async(input,accountId,opts)=>{
      const ids=await S().salvarLembretes(accountId,input.diasAntes,input.recipient,{...opts,horaLembrete:input.hora});
      if(!Array.isArray(ids))throw Error("O servidor não confirmou os lembretes.");
      return {id:accountId,ids};},()=>access().canEdit);
  }
  function openRecurrence(id){const a=state.accounts.find(x=>x.id===id);if(a)openAccount(id);}
  async function saveRecurrence(){notify("Use a opção Recorrente no formulário do lançamento.");}

  function openApprove(id){
    const r=selected(state.requests,id);if(pendingApproval||!access().canApprove||r?.status!=="PENDENTE"||(r.tipo==="CRIACAO"&&r.solicitanteAuthUid===authUid()))return;
    if(!sensitiveRequest(r.tipo))return decideRequest(id,"APROVAR");
    const account=selected(state.accounts,r.contaId);
    const details=r.tipo==="CRIACAO"?`<p>${esc(r.patch?.descricao)} · ${money(r.patch?.valorCentavos)} · ${dateLabel(r.patch?.vencimento)} · ${r.patch?.parcelas||1} parcela(s)</p>`:r.lote?`<p>${r.lote.alvos?.length||0} contas futuras · deslocamento de ${Number(r.lote.deslocamentoDias||0)} dia(s)</p>${(r.lote.alvos||[]).map(a=>`<p>${esc(a.descricao)} · ${dateLabel(a.vencimento)} · ${money(a.valorCentavos)}</p>`).join("")}`:`<p>${esc(account?.descricao||r.contaId)} · ${money(account?.valorCentavos)} · ${dateLabel(account?.vencimento)}</p>`;
    U().openDrawer("Confirmar aprovação",r.tipo,`${details}<p>${esc(r.motivo||"")}</p><div class="unified-details">${Object.entries(r.lote?.patch||r.patch||{}).map(([key,value])=>`<div><strong>${esc(({descricao:"Descrição",valorCentavos:"Valor",observacao:"Observação",vencimento:"Vencimento"})[key]||key)}</strong><span>${esc(key==="valorCentavos"?money(value):key==="vencimento"?dateLabel(value):value||"—")}</span></div>`).join("")}</div>${passwordPanel("cfeApprovePassword","Confira o impacto e confirme sua senha.")}<button id="cfeConfirmarAprovacao" type="button" class="primary-btn" onclick="IntegroControleFinanceiroUI.decideRequest('${esc(id)}','APROVAR')">Confirmar aprovação</button>`);
    guardSensitiveDrawer(()=>Boolean(pendingApproval));
  }
  function openReject(id){if(pendingApproval||!access().canApprove||selected(state.requests,id)?.status!=="PENDENTE")return;U().openDrawer("Rejeitar solicitação","Informe o motivo.",`<label>Motivo<textarea id="cfeRejectReason"></textarea></label><div class="drawer-actions"><button class="danger-btn" id="cfeConfirmarRejeicao" onclick="IntegroControleFinanceiroUI.decideRequest('${esc(id)}','REJEITAR')">Rejeitar</button></div>`);}
  async function decideRequest(id,decision){
    const request=selected(state.requests,id);
    if(pendingApproval||!access().canApprove||request?.status!=="PENDENTE"||(request.tipo==="CRIACAO"&&request.solicitanteAuthUid===authUid())||!["APROVAR","REJEITAR"].includes(decision))return;
    const reason=decision==="REJEITAR"?String(document.getElementById("cfeRejectReason")?.value||"").trim():"";
    if(decision==="REJEITAR"&&reason.length<3){notify("Informe o motivo da rejeição.","err");return;}
    const flow=W(), uid=authUid(), tenant=flow?.tenant?.();
    if(!flow||!uid||!tenant){notify("Sessão do Financeiro indisponível. Reabra o módulo.","err");return;}
    const sameScope=()=>uid===authUid()&&tenant===W()?.tenant?.();
    const button=document.getElementById(decision==="APROVAR"?"cfeConfirmarAprovacao":"cfeConfirmarRejeicao");
    const approval={id:request.id};
    pendingApproval=approval;
    if(button)button.disabled=true;
    renderApprovals();
    try{
      const needsPassword=decision==="APROVAR"&&sensitiveRequest(request.tipo);
      const token=needsPassword?await confirmPassword("cfeApprovePassword",loadContext()):"";
      if(!sameScope())return;
      const confirmed=await flow.decidir(request.id,decision,reason,{token});
      const expected=decision==="APROVAR"?"APROVADA":"REJEITADA";
      if(confirmed?.ok!==true||confirmed.status!==expected)throw new Error("O servidor não confirmou a decisão. Atualize a fila antes de tentar novamente.");
      if(!sameScope())return;
      request.status=expected;
      if(decision==="REJEITAR"||needsPassword)U()?.closeDrawer?.();
      const updated=await load(state.forceAccess);
      if(!sameScope())return;
      const displayed=selected(state.requests,request.id);
      if(displayed?.status==="PENDENTE")displayed.status=expected;
      const label=decision==="APROVAR"?"Solicitação aprovada":"Solicitação rejeitada";
      notify(updated?label+".":label+". Não foi possível recarregar a lista completa.");
    }catch(e){if(sameScope())notify(e.message||"Não foi possível decidir a solicitação.","err");}
    finally{
      if(pendingApproval===approval)pendingApproval=null;
      if(button)button.disabled=false;
      if(sameScope())renderApprovals();
    }
  }
  function openReversePayment(paymentId){if(!access().canReverse)return;U().openDrawer("Estornar pagamento","Somente Gerente ou Master Local.",`<label>Motivo<textarea id="cfeReverseReason"></textarea></label><div class="drawer-actions"><button class="danger-btn" onclick="IntegroControleFinanceiroUI.reversePayment('${esc(paymentId)}')">Confirmar estorno</button></div>`);}
  async function reversePayment(paymentId){try{await W().estornarPagamento(paymentId,document.getElementById("cfeReverseReason")?.value||"");U().closeDrawer();await load(state.forceAccess);notify("Pagamento estornado.");}catch(e){notify(e.message,"err");}}
  function openAudit(index){const a=state.audit[index];if(a)U().openDrawer(a.acao||"Histórico",a.usuarioNome||"",`<div class="unified-details"><div><strong>Antes</strong><pre style="white-space:pre-wrap">${esc(JSON.stringify(a.antes||{},null,2))}</pre></div><div><strong>Depois</strong><pre style="white-space:pre-wrap">${esc(JSON.stringify(a.depois||{},null,2))}</pre></div></div><pre style="white-space:pre-wrap">${esc(JSON.stringify(a.metadados||{},null,2))}</pre>`);}

  async function ensurePdf(){if(global.IntegroSimplePdf)return;await new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="js/utils/simple-pdf.js?v=20260817-v27-2";s.onload=resolve;s.onerror=reject;document.head.appendChild(s);});}
  async function ensureExcel(){if(global.ExcelJS)return;await new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="js/vendor/exceljs.min.js";s.onload=resolve;s.onerror=reject;document.head.appendChild(s);});}
  let overviewExportIntent=null;
  function openExport(source="reports"){
    if(!access().canExport){notify("Sem permissão para exportar.","err");return;}
    if(source==="overview"&&(!financeConfirmed()||state.tab!=="dashboard")){notify("Aguarde os dados confirmados da Visão geral.","err");return;}
    const mode=source==="overview"?"overview":"reports";
    let subtitle="Escolha o formato.",preview="";
    if(mode==="overview"){
      const filters=overviewExportFilters(),selection=overviewExportData(filters);
      overviewExportIntent={query:JSON.stringify(filters),context:loadContext(),confirmation:reportConfirmation,view:state.overview.view};
      subtitle="Dados confirmados • recorte completo, sem limite da página";
      preview=`<div class="unified-details cfe-export-preview"><div><strong>Recorte</strong><span>${esc(selection.description)}</span></div><div><strong>Período</strong><span>${esc(selection.period)}</span></div><div><strong>Lançamentos</strong><span>${selection.rows.length}</span></div>${selection.filterLines.map(line=>`<div><strong>Filtro</strong><span>${esc(line)}</span></div>`).join("")}</div>`;
    }
    if(mode==="reports"){
      subtitle="Dados confirmados • previsto e realizado no mesmo período";
      preview=`<div class="unified-details cfe-export-preview"><div><strong>Período</strong><span>${esc(state.filters.start||"Sem data inicial")} a ${esc(state.filters.end||"Sem data final")}</span></div><div><strong>Conteúdo</strong><span>Contas por vencimento, fluxo realizado pela data da baixa, comparativos e rankings.</span></div></div>`;
    }
    document.querySelector?.("#cfeDashboard .cfe-display-menu[open]")?.removeAttribute?.("open");
    const preference=config().clientePlataformaId===currentUser().clientePlataformaId&&config().relatorios?.formatoPadrao==="EXCEL"?"EXCEL":"PDF";
    const formats=preference==="EXCEL"?["EXCEL","PDF"]:["PDF","EXCEL"];
    U().openDrawer("Exportar relatório",subtitle,`${preview}<div class="drawer-actions">${formats.map((format,i)=>`<button class="${i===0?"primary-btn":"ghost-btn"}" onclick="IntegroControleFinanceiroUI.${format==="EXCEL"?"exportExcel":"exportPdf"}('${mode}')">${format==="EXCEL"?"Excel":"PDF"}${i===0?" (preferido)":""}</button>`).join("")}</div>`);
  }
  function overviewExportFilters(){
    const f=state.overview,{start,end}=overviewPeriod();
    return {origem:"VISAO_GERAL",period:f.period,dateExplicit:f.dateExplicit,start,end,
      type:f.type,status:f.status,category:f.category,responsible:f.responsible,company:f.company,supplier:f.supplier,costCenter:f.costCenter,search:f.search,section:f.section};
  }
  function overviewExportData(filters){
    const d=overviewData(),f=state.overview,t=today();
    const group=f.view==="cards"?overviewCardGroups(d).find(g=>g[0]===filters.section):null;
    const rows=group?group[3]:overviewSelection(d,filters.section);
    let start=filters.start,end=filters.end;
    if(!filters.dateExplicit&&filters.period==="HOJE"){
      if(group?.[0]==="PROXIMOS_7"){start=addDays(t,1);end=addDays(t,7);}
      else if(group?.[0]==="VENCIDO"){start="";end=addDays(t,-1);}
      else if(filters.search.trim()){start="";end="";}
    }
    const period=start||end?`${start||"Sem data inicial"} a ${end||"Sem data final"}`:"Todas as datas";
    const names=[["type","Movimento"],["status","Situação"],["category","Categoria"],["responsible","Responsável"],["company","Empresa"],["supplier","Fornecedor"],["costCenter","Centro de custo"],["search","Pesquisa"]];
    const description=overviewTitles[filters.section]+(filters.section==="TODOS"&&filters.period!=="CUSTOM"?" (inclui vencidas conforme a consulta)":"");
    const catalogs={category:state.categories,responsible:overviewResponsibles(),company:state.companies,supplier:state.suppliers,costCenter:state.costCenters};
    const display=(key,val)=>key==="type"?({PAGAR:"Saídas",RECEBER:"Entradas"}[val]||val):key==="status"?labelStatus(val):catalogs[key]?.find(x=>(x.id||x.authUid)===val)?.nome||val;
    const filterLines=names.filter(([k])=>filters[k]).map(([k,label])=>`${label}: ${display(k,filters[k])}`);
    return {rows,period,start,end,description,filterLines};
  }
  function exportSnapshot(source="reports") {
    if (!access().canExport) throw new Error("Sem permissão para exportar.");
    const user=currentUser(),tenant=String(user.clientePlataformaId||"").trim(),uid=authUid();
    if(!uid||!tenant)throw new Error("Abra o relatório com uma empresa e uma sessão válidas.");
    if(!reportConfirmation||reportConfirmation.context!==loadContext()||currentLoad||isOperationalMode())
      throw new Error("Atualize o relatório e aguarde os dados confirmados da empresa ativa antes de exportar.");
    const overview=source==="overview";
    if(overview&&state.tab!=="dashboard")throw Error("Abra a Visão geral para exportar este recorte.");
    const confirmation=reportConfirmation,queryFilters=overview?overviewExportFilters():{...state.filters};
    if(overview&&(!overviewExportIntent||overviewExportIntent.query!==JSON.stringify(queryFilters)||overviewExportIntent.context!==loadContext()||overviewExportIntent.confirmation!==confirmation||overviewExportIntent.view!==state.overview.view))
      throw Error("O recorte mudou. Reabra Exportar para conferir o período e os filtros.");
    const filters=queryFilters;
    const selection=overview?overviewExportData(filters):{rows:filteredAccounts(),start:filters.start,end:filters.end,period:`${filters.start||"Sem data inicial"} a ${filters.end||"Sem data final"}`,description:"",filterLines:[]};
    const rows=selection.rows.map(account=>({...account}));
    const {payments,r}=reportData(rows,{start:selection.start,end:selection.end});
    if([...rows,...payments].some(item=>item.clientePlataformaId!==tenant))
      throw new Error("A empresa ativa mudou. Atualize o relatório antes de exportar.");
    if(overview&&([...rows].some(a=>[a.valorCentavos,a.valorPagoCentavos,a.saldoCentavos].some(v=>!Number.isSafeInteger(v)||v<0))||
       payments.some(p=>!Number.isSafeInteger(p.valorEfetivoCentavos??p.valorPagoCentavos)||(p.valorEfetivoCentavos??p.valorPagoCentavos)<0)))
      throw Error("Existem valores não confirmados neste recorte; confira os lançamentos antes de exportar.");
    const total=overview?S().resumoRelatorios(rows,payments.map(p=>({...p,valorEfetivoCentavos:p.valorEfetivoCentavos??p.valorPagoCentavos}))):r;
    if(overview&&reportTotals(total).some(([,v])=>!Number.isSafeInteger(v)))throw Error("Totais não confirmados para exportação.");
    const flow=overview?null:realizedReport(filters),comparison=overview?null:comparisonReport();
    const reportInfo=flow?reportExportInfo(flow,comparison,r):[];
    const affectedCount=overview?rows.length:new Set([...rows.map(a=>a.id),...flow.details.map(p=>p.accountId)]).size;
    const auditFilters=overview?{...queryFilters,effectiveStart:selection.start,effectiveEnd:selection.end,recorte:selection.description}:filters;
    return {uid,tenant,filters:auditFilters,queryFilters,rows,total,confirmation,overview,flow,comparison,reportInfo,affectedCount,view:state.overview.view,description:selection.description,filterLines:selection.filterLines,
      operator:user.nome||user.nomeCompleto||user.email||uid,issued:new Date().toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),period:selection.period};
  }
  function assertExportScope(snapshot) {
    const current=snapshot.overview?overviewExportFilters():state.filters;
    if(!access().canExport||authUid()!==snapshot.uid||currentUser().clientePlataformaId!==snapshot.tenant||
       reportConfirmation!==snapshot.confirmation||loadContext()!==snapshot.confirmation.context||currentLoad||isOperationalMode()||
       (snapshot.overview&&(state.tab!=="dashboard"||state.overview.view!==snapshot.view))||JSON.stringify(current)!==JSON.stringify(snapshot.queryFilters))
      throw new Error("A sessão, empresa ou filtros mudaram. Atualize o relatório antes de exportar.");
  }

  async function auditExport(snapshot, format) {
    assertExportScope(snapshot);
    await S().registrarExportacao(format, snapshot.filters, snapshot.affectedCount);
    assertExportScope(snapshot);
  }

  function reportExportInfo(flow,cmp,r){
    const result=[];
    const line=(label,value)=>result.push([label,value]);
    const ranking=(label,map,limit=8)=>{line(label,"");Object.entries(map||{}).sort((a,b)=>b[1]-a[1]).slice(0,limit).forEach(([name,v])=>line(name,money(v)));};
    line("Previsto","Saldo atual das contas com vencimento no recorte");
    if(flow.incomplete)line("Fluxo realizado","Há baixas sem data ou valor confirmado; total não exibido.");
    else{
      line("Recebimentos realizados",money(flow.groups.RECEBER.total));line("Pagamentos realizados",money(flow.groups.PAGAR.total));
      line("Resultado líquido",money(flow.groups.RECEBER.total-flow.groups.PAGAR.total));
      if(cmp?.previousFlow&&!cmp.previousFlow.incomplete){
        line("Comparativo realizado",cmp.period+" versus "+cmp.previousPeriod);
        for(const [type,label] of [["RECEBER","Entradas"],["PAGAR","Saídas"]]){
          const current=flow.groups[type].total,previous=cmp.previousFlow.groups[type].total;
          line(label+" anterior",money(previous));line(label+" variação",comparisonHint(previous?Math.round((current-previous)/previous*100):current?null:0));
        }
      }
      ranking("Maiores gastos por categoria",flow.groups.PAGAR.category);
      ranking("Melhores entradas por categoria",flow.groups.RECEBER.category);
      ranking("Maiores gastos por fornecedor",flow.groups.PAGAR.source);
      ranking("Melhores entradas por fonte",flow.groups.RECEBER.source);
    }
    if(cmp){line("Comparativo por vencimento",cmp.period+" versus "+cmp.previousPeriod);line("Em aberto",comparisonHint(cmp.deltaOpen));line("Pago",comparisonHint(cmp.deltaPaid));}
    ranking("Valor nominal por categoria",r.porCategoria);
    ranking("Baixas por forma de pagamento",r.porFormaPagamento);
    ranking("Valor nominal por fornecedor",r.porFornecedor);
    ranking("Valor nominal por centro de custo",r.porCentroCusto);
    return result;
  }

  function reportTotals(total) {
    return [
      ["Em aberto", total.totalAbertoCentavos], ["A pagar", total.aPagarCentavos],
      ["A receber", total.aReceberCentavos], ["Pago no período", total.totalPagoCentavos]
    ];
  }

  async function exportPdf(source="reports") {
    try {
      const snapshot = exportSnapshot(source);
      await ensurePdf();
      const pdfMoney = value => money(value).replace(/\s/g, " ");
      const lines = [
        `Empresa: ${snapshot.tenant}`, `Responsável: ${snapshot.operator}`,
        `Emitido em: ${snapshot.issued}`, `Período: ${snapshot.period}`, ...(snapshot.overview?[`Recorte: ${snapshot.description}`,...snapshot.filterLines]:[]), "",
        ...reportTotals(snapshot.total).map(([label, value]) => `${label}: ${pdfMoney(value)}`), "",
        ...snapshot.reportInfo.map(([label,value])=>`${label}: ${value}`),
        ...(snapshot.flow&&!snapshot.flow.incomplete?["Fluxo realizado por dia",...[...snapshot.flow.days].sort(([a],[b])=>a.localeCompare(b)).map(([date,v])=>`${dateLabel(date)} | Entradas: ${pdfMoney(v.RECEBER)} | Saídas: ${pdfMoney(v.PAGAR)}`),"Baixas efetivas",...snapshot.flow.details.map(p=>`${dateLabel(p.date)} | ${p.type} | ${p.description} | ${pdfMoney(p.value)}`)]:[]),"",
        ...snapshot.rows.flatMap(account => [
          `${account.tipoMovimento === "RECEBER" ? "RECEBER" : "PAGAR"} | ${account.vencimento || "-"} | ${labelStatus(statusOf(account))}`,
          ...(String(account.descricao || "").replace(/\s+/g, " ").match(/.{1,85}/g) || []),
          `Valor: ${pdfMoney(account.valorCentavos)} | Pago acumulado: ${pdfMoney(account.valorPagoCentavos)} | Saldo: ${pdfMoney(account.saldoCentavos)}`, ""
        ])
      ];
      await auditExport(snapshot, "PDF");
      global.IntegroSimplePdf.download("ÍNTEGRO - Relatório Financeiro", lines, `integro-financeiro-${today()}.pdf`);
      notify("PDF gerado.");
    } catch (e) { notify(e.message, "err"); }
  }

  async function exportExcel(source="reports") {
    try {
      const snapshot = exportSnapshot(source);
      await ensureExcel();
      const wb = new global.ExcelJS.Workbook();
      const summary = wb.addWorksheet("Resumo"), details = wb.addWorksheet("Detalhado");
      [
        ["ÍNTEGRO - Controle Financeiro"],
        ["Empresa", snapshot.tenant], ["Responsável", snapshot.operator],
        ["Emitido em", snapshot.issued], ["Período", snapshot.period],
        ...reportTotals(snapshot.total).map(([label, value]) => [label, Number(value || 0) / 100]), ...(snapshot.overview?[["Recorte",snapshot.description],...snapshot.filterLines.map(line=>["Filtro",line])]:[])
      ].forEach((row, index) => row.forEach((value, column) => { summary.getCell(index + 1, column + 1).value = value; }));
      summary.getColumn(1).width = 27;
      summary.getColumn(2).width = 38;
      for (let row = 6; row <= 9; row++) summary.getCell(row, 2).numFmt = '"R$" #,##0.00';
      details.columns = [
        {header:"Tipo",key:"tipo"},{header:"Descrição",key:"descricao",width:35},
        {header:"Fornecedor",key:"fornecedor",width:25},{header:"Categoria",key:"categoria",width:22},
        {header:"Centro de custo",key:"centro",width:22},{header:"Vencimento",key:"vencimento",width:15},
        {header:"Valor",key:"valor",width:15},{header:"Pago acumulado",key:"pago",width:18},
        {header:"Saldo",key:"saldo",width:15},{header:"Status",key:"status",width:24}
      ];
      snapshot.rows.forEach(a => details.addRow({
        tipo:a.tipoMovimento || "PAGAR", descricao:a.descricao, fornecedor:a.fornecedorNome,
        categoria:a.categoriaNome, centro:a.centroCustoNome, vencimento:a.vencimento,
        valor:Number(a.valorCentavos || 0)/100, pago:Number(a.valorPagoCentavos || 0)/100,
        saldo:Number(a.saldoCentavos || 0)/100, status:labelStatus(statusOf(a))
      }));
      ["valor", "pago", "saldo"].forEach(key => { details.getColumn(key).numFmt = '"R$" #,##0.00'; });
      if(snapshot.flow){
        const analysis=wb.addWorksheet("Análise");analysis.columns=[{header:"Indicador",key:"indicador",width:40},{header:"Valor",key:"valor",width:60}];snapshot.reportInfo.forEach(([indicador,valor])=>analysis.addRow({indicador,valor}));
        if(!snapshot.flow.incomplete){
          const cash=wb.addWorksheet("Fluxo realizado"),items=wb.addWorksheet("Baixas efetivas");
          cash.columns=[{header:"Data",key:"data",width:15},{header:"Entradas",key:"entradas",width:18},{header:"Saídas",key:"saidas",width:18}];
          [...snapshot.flow.days].sort(([a],[b])=>a.localeCompare(b)).forEach(([d,v])=>cash.addRow({data:d,entradas:v.RECEBER/100,saidas:v.PAGAR/100}));
          items.columns=[{header:"Data",key:"data",width:15},{header:"Movimento",key:"movimento",width:18},{header:"Descrição",key:"descricao",width:35},{header:"Categoria",key:"categoria",width:25},{header:"Fornecedor / fonte",key:"fonte",width:25},{header:"Valor",key:"valor",width:18}];
          snapshot.flow.details.forEach(p=>items.addRow({data:p.date,movimento:p.type,descricao:p.description,categoria:p.category,fonte:p.source,valor:p.value/100}));
          cash.getColumn(2).numFmt=cash.getColumn(3).numFmt=items.getColumn(6).numFmt='"R$" #,##0.00';
        }
      }
      const buffer = await wb.xlsx.writeBuffer();
      await auditExport(snapshot, "EXCEL");
      const blob = new Blob([buffer], { type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = `integro-financeiro-${today()}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Excel gerado.");
    } catch (e) { notify(e.message, "err"); }
  }
  function exportCsv(){openExport();}

  function activate(){if(!access().canView){clearLoadedContext();return false;}if(!global.__integroFinanceiroModo)global.__integroFinanceiroModo="empresarial";if(isOperationalMode())return false;if(document.getElementById("financeiro")?.classList.contains("active"))return state.tab==="lancamentos"?prepareLaunches():load();return mount();}
  function openEnterprise(tab="dashboard"){if(!access().canView)return false;const alreadyHere=financeConfirmed();global.__integroFinanceiroModo="empresarial";const navigate=global.abrirModuloNavegacaoIntegro||global.trocarTela;if(navigate?.("financeiro")===false)return false;const context=loadContext();if(tab==="lancamentos"&&context&&!isOperationalMode()){openTab(tab);return true;}if(context&&!isOperationalMode()){if(alreadyHere&&financeConfirmed()){openTab(tab);return true;}const pending=load(true);openTab(tab);void pending;}else setTimeout(()=>{if(loadContext()===context&&!isOperationalMode()){if(tab==="lancamentos")openTab(tab);else{const pending=load(true);openTab(tab);void pending;}}},0);return true;}
  // O menu de visualização é um popover: toque/clique externo fecha sem alterar filtros.
  document.addEventListener("click",event=>{
    const menu=document.querySelector("#cfeDashboard .cfe-display-menu[open]");
    if(menu&&!menu.contains(event.target))menu.removeAttribute("open");
  },true);
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape")return;
    const menu=document.querySelector("#cfeDashboard .cfe-display-menu[open]");
    if(!menu)return;
    menu.removeAttribute("open");
    menu.querySelector("summary")?.focus();
    event.preventDefault();
  });
  document.addEventListener("usuario-validado",()=>setTimeout(activate,0));document.addEventListener("integro-painel-permissoes-aplicadas",()=>setTimeout(activate,0));document.addEventListener("integro-tela-alterada",e=>{if(e.detail?.tela==="financeiro"&&!isOperationalMode()){if(!financeConfirmed()&&state.tab!=="lancamentos")setTimeout(()=>{if(!financeConfirmed()&&!isOperationalMode()&&state.tab!=="lancamentos")load();},0);}else if(e.detail?.tela&&e.detail.tela!=="financeiro"){reportConfirmation=null;currentLoad=null;actionSequence++;}});
  global.IntegroControleFinanceiroUI=Object.freeze({mount,load,openEnterprise,openEnterpriseOwnsTab:true,openTab,readFilters,quickStatus,setOverviewPeriod,openOverviewFilters,prepareOverviewPeriod,selectOverviewQuickDate,markOverviewCustomDate,updateOverviewMovement,openOverviewNew,setOverviewSearch,applyOverviewFilters,clearOverviewFilters,selectOverviewCard,moveCalendar,toggleCalendarZoom,selectFinanceView,canManageLaunches,openCalendarDay,openAccount,saveInlineCategory,closeAccount,toggleAccountMode,toggleRecurrenceOptions,toggleInitialReminder,saveAccount,openDetail,openPayment,backToAccount,togglePaymentMode,savePayment,askCancel,confirmCancel,openBatchEdit,previewBatchEdit,confirmBatchEdit,openAttachment,uploadAttachment,openRecurrence,saveRecurrence,generateRecurrence,configureReminders,backFromReminders,saveReminders,openSupplier,saveSupplier,openCatalog,saveCatalog,closeReferenceForm,openBudget,saveBudget,openAudit,openApprove,openReject,decideRequest,openReversePayment,reversePayment,openExport,exportPdf,exportExcel,exportCsv,changeChart,setReportPeriod,get state(){return state;}});
})(window);
