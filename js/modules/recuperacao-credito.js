(function (global) {
  "use strict";
  const doc=global.document, by=id=>doc.getElementById(id);
  const text=value=>String(value??"").trim();
  const money=cents=>(cents/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const scope=()=>{
    const user=global.State?.getUsuario?.();
    const auth=global.firebase?.auth?.().currentUser;
    const access=global.IntegroAcesso?.acessoUsuario?.(user||{});
    const tenant=text(access?.tenantId);
    return auth && tenant && access?.perfil==="master_local" ? auth.uid+":"+tenant : "";
  };
  const call=async (acao,params={})=>(await global.firebase.app().functions("southamerica-east1")
    .httpsCallable("transferirResponsabilidadeV27")({...params,__integroRota:"RECUPERACAO_CREDITO_V27",acao})).data;
  function mount(){
    const screen=by("clientes"), template=by("rcTemplate");
    const panel=template?.content.firstElementChild?.cloneNode(true);
    if(!panel||!screen)return;
    const find=id=>panel.querySelector("#"+id);
    const pick=find("rcCliente"), reason=find("rcMotivo");
    const candidateMore=find("rcCandidateMore"), status=find("rcStatus"), action=find("rcSubmit"), list=find("rcList"), more=find("rcMore"), help=find("rcSaldo");
    const search=find("rcSearch"), min=find("rcMin"), installments=find("rcParcelFilter"), filters=find("rcFilters"), toggle=find("rcFilterToggle");
    const listMessage=find("rcListMessage"), total=find("rcTotal"), count=find("rcCount"), forward=find("rcForward");
    let key="", generation=0,cursor="", candidateCursor="", fetchingCandidates=false, busy=false, loading=false, candidates=new Map(), sent=new Set();
    let listRequest=0, summaryRequest=0, activeFilters={}, vendaEsperadaId="";
    const integer=n=>n.toLocaleString("pt-BR");
    const brDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||"")?value.split("-").reverse().join("/"):"";
    function setFilters(open){
      filters.hidden=!open;
      toggle.setAttribute("aria-expanded",String(open));
    }
    function resetFilters(){
      search.value="";min.value="";installments.value="0";activeFilters={};
      min.setCustomValidity("");setFilters(false);
    }
    function cents(value){
      if(!value)return 0;
      if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value))return null;
      const [reais,frac=""]=value.replace(/\./g,"").split(",");
      const result=Number(reais)*100+Number(frac.padEnd(2,"0"));
      return Number.isSafeInteger(result)?result:null;
    }
    async function loadSummary(){
      const view=generation, request=++summaryRequest;
      total.textContent="—";count.textContent="Carregando total da fila…";
      try{
        const res=await call("RESUMO");
        if(view!==generation||request!==summaryRequest||key!==scope())return;
        total.textContent=money(res.saldoCentavos);
        count.textContent=integer(res.clientes)+(res.clientes===1?" cliente encaminhado":" clientes encaminhados");
        for(const [element,field] of [["rcProposals","propostas"],["rcAgreements","efetivados"]]){
          const value=res[field];
          find(element).textContent=Number.isSafeInteger(value)?integer(value):"—";
          find(element+"Hint").textContent=Number.isSafeInteger(value)?"Total registrado":"Registro ainda não disponível";
        }
      }catch(e){
        if(view===generation&&request===summaryRequest&&key===scope())count.textContent="Total indisponível. Use Buscar para tentar novamente.";
      }
    }
    function syncTrigger(){
      by("rcOpen")?.setAttribute("aria-expanded",String(!panel.hidden));
    }
    function close(){
      if(panel.hidden)return;
      panel.hidden=true;panel.remove();
      delete screen.dataset.rcActive;
      generation++;key="";busy=false;loading=false;fetchingCandidates=false;cursor="";candidateCursor="";sent.clear();candidates.clear();
      list.replaceChildren();pick.replaceChildren();reason.value="";help.textContent="";tell("");
      resetFilters();vendaEsperadaId="";forward.open=false;listMessage.textContent="";total.textContent="—";
      syncTrigger();
    }
    const refreshAccess=()=>{
      const current=scope();
      const trigger=by("rcOpen");
      if(trigger)trigger.hidden=!current;
      if(!panel.hidden && (current!==key || !screen.classList.contains("active")))close();
      if(!panel.hidden)syncTrigger();
    };
    const tell=(msg)=>{status.textContent=msg;};
    function option(value,label){
      const node=doc.createElement("option");node.value=value;node.textContent=label;return node;
    }
    function refreshForm(){
      const item=candidates.get(pick.value);
      const validReason=text(reason.value).length>=3;
      help.textContent=item?"Saldo a encaminhar: "+money(item.saldoDevedorCentavos)+". Nenhum valor entra no caixa."+
        (!validReason?" Ainda não encaminhado: informe um motivo para liberar a confirmação.":""):"O servidor conferirá parcelas e saldo antes de encaminhar.";
      action.disabled=busy||!item||!validReason;
    }
    function hydrate(){
      pick.replaceChildren(option("",candidates.size?"Selecione um cliente":"Sem clientes para encaminhar"),
        ...[...candidates].map(([id,c])=>option(id,text(c.nome)||"Cliente")));
      pick.disabled=!candidates.size;
      refreshForm();
    }
    async function loadCandidates(reset=false){
      if(fetchingCandidates)return;
      const view=generation;
      if(reset){candidateCursor="";candidates.clear();}
      fetchingCandidates=true;candidateMore.disabled=true;
      if(reset){pick.disabled=true;pick.replaceChildren(option("","Carregando inadimplentes…"));}
      try{
        const res=await call("CANDIDATOS",{cursor:candidateCursor});
        if(view!==generation||key!==scope())return;
        for(const item of res.itens||[])if(!sent.has(item.id))candidates.set(item.id,item);
        candidateCursor=res.cursor||"";
        candidateMore.hidden=!candidateCursor;
        hydrate();
      }catch(e){if(view===generation&&key===scope()){hydrate();tell(text(e.message)||"Não foi possível carregar inadimplentes.");}}
      finally{if(view===generation){fetchingCandidates=false;candidateMore.disabled=false;}}
    }
    function card(item){
      const create=(tag,value,cls)=>{
        const element=doc.createElement(tag);
        element.textContent=value;
        if(cls)element.className=cls;
        return element;
      };
      const node=create("article","","rc-case integro-shared-surface");node.dataset.rcCase=item.id;
      const header=create("header","",null);
      header.append(create("h5",item.clienteNome||"Cliente"),create("small","A negociar","rc-case-meta"));
      const amount=create("p",money(item.saldoDevedorCentavos)+" em aberto","rc-case-value");
      const origin=create("p","Equipe: "+(item.equipeNome||"Não registrada")+" · Vendedor: "+(item.vendedorNome||"Não registrado"),"rc-case-meta");
      const date=brDate(item.diaEncaminhamento);
      const detail=create("p",integer(item.parcelasVencidas)+(item.parcelasVencidas===1?" parcela vencida":" parcelas vencidas")+(date?" · Encaminhado em "+date:""),"rc-case-meta");
      node.append(header,amount,origin,detail);
      if(item.motivo)node.append(create("p","Observação: "+item.motivo));
      return node;
    }
    async function load(reset=false, confirmed=null){
      if(loading&&!reset)return;
      const view=generation, request=++listRequest;
      if(reset){cursor="";list.replaceChildren();more.hidden=true;}
      if(confirmed)list.append(card(confirmed));
      loading=true;more.disabled=true;list.setAttribute("aria-busy","true");
      listMessage.textContent=reset?"Carregando fila…":"Buscando mais casos…";
      try{
        const res=await call("LISTAR",{...activeFilters,cursor});
        if(view!==generation||request!==listRequest||key!==scope())return;
        cursor=res.cursor||"";
        const ids=new Set(Array.from(list.children,node=>node.dataset.rcCase));
        for(const item of res.itens||[]){
          if(ids.has(item.id))continue;
          ids.add(item.id);list.append(card(item));
        }
        const filtered=Object.values(activeFilters).some(Boolean);
        listMessage.textContent=list.children.length?"":cursor?"Nenhum resultado nesta página. Busque mais casos.":
          filtered?"Nenhum caso com essa busca ou filtros.":"Nenhum caso na fila de acordos.";
        more.hidden=!cursor;
      }catch(e){
        if(view===generation&&request===listRequest&&key===scope())listMessage.textContent=text(e.message)||"Não foi possível abrir a fila.";
      }finally{
        if(view===generation&&request===listRequest){loading=false;more.disabled=false;list.removeAttribute("aria-busy");}
      }
    }
    function abrir(selected){
      if(!panel.hidden||!screen.classList.contains("active"))return;
      key=scope();
      const surface=screen.querySelector(":scope > .section-card");
      if(!key||!surface)return;
      surface.append(panel);
      tell("");more.hidden=true;candidateMore.hidden=true;
      panel.hidden=false;screen.dataset.rcActive="true";syncTrigger();
      if(selected){
        vendaEsperadaId=selected.vendaId;
        candidates.set(selected.clienteId,{nome:selected.nome,saldoDevedorCentavos:selected.saldoDevedorCentavos});
        hydrate();pick.value=selected.clienteId;pick.disabled=true;
        refreshForm();forward.open=true;reason.focus();
      }else{
        find("rcTitle").focus();void loadCandidates(true);
      }
      void loadSummary();void load(true);
    }
    function abrirDaVenda(selected){
      const allowed=scope();
      if(!allowed||!selected?.clienteId||!selected?.vendaId||!Number.isSafeInteger(selected.saldoDevedorCentavos)||selected.saldoDevedorCentavos<=0)return;
      global.navegarModuloClientesMasterLocal?.("clientes");
      global.requestAnimationFrame(()=>{if(allowed===scope())abrir(selected);});
    }
    global.IntegroRecuperacaoCredito=Object.freeze({atualizarAcesso:refreshAccess,abrirDaVenda});
    doc.addEventListener("click",event=>{
      if(event.target.closest?.("#rcClose")){
        close();
        by("rcOpen")?.focus();
        return;
      }
      if(event.target.closest?.("#rcOpen"))abrir();
    });
    new global.MutationObserver(refreshAccess).observe(screen,{attributes:true,attributeFilter:["class"]});
    doc.addEventListener("integro-tela-alterada",event=>{
      if(event.detail?.tela!=="clientes")close();
    });
    pick.addEventListener("change",refreshForm);
    reason.addEventListener("input",refreshForm);
    more.addEventListener("click",()=>load());
    toggle.addEventListener("click",()=>setFilters(filters.hidden));
    min.addEventListener("input",()=>min.setCustomValidity(""));
    find("rcClearFilters").addEventListener("click",()=>{
      resetFilters();void load(true);search.focus();
    });
    find("rcSearchForm").addEventListener("submit",event=>{
      event.preventDefault();
      const minimoCentavos=cents(text(min.value));
      if(minimoCentavos===null){
        setFilters(true);min.setCustomValidity("Informe um valor como 150 ou 150,50.");min.reportValidity();return;
      }
      activeFilters={busca:text(search.value),minimoCentavos,minimoParcelas:Number(installments.value)};
      void loadSummary();void load(true);
    });
    candidateMore.addEventListener("click",()=>loadCandidates());
    find("rcForm").addEventListener("submit",async e=>{
      e.preventDefault();
      const item=candidates.get(pick.value), id=pick.value, view=generation;
      if(busy||!item||text(reason.value).length<3||key!==scope())return;
      busy=true;refreshForm();tell("Conferindo e encaminhando…");
      try{
        const confirmed=await call("ENCAMINHAR",{clienteId:id,motivo:text(reason.value),saldoEsperadoCentavos:item.saldoDevedorCentavos,...(vendaEsperadaId?{vendaEsperadaId}:{})});
        if(view!==generation||key!==scope())return;
        sent.add(id);candidates.delete(id);reason.value="";hydrate();
        tell("Encaminhado para Acordos. O caixa não foi alterado.");
        resetFilters();
        await Promise.allSettled([load(true,confirmed),loadSummary(),Promise.resolve().then(()=>global.buscarClientesEmpresaMaster?.(true))]);
      }catch(e){if(view===generation&&key===scope())tell(text(e.message)||"Não foi possível encaminhar.");}
      finally{if(view===generation){busy=false;refreshForm();}}
    });
    doc.addEventListener("usuario-validado",refreshAccess);
    doc.addEventListener("integro-menu-unificado-renderizado",refreshAccess);
    global.firebase?.auth?.().onAuthStateChanged(refreshAccess);
    refreshAccess();
  }
  if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})(window);
