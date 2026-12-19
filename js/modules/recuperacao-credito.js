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
    const searchForm=find("rcSearchForm"), mobileSearch=find("rcMobileSearch"), listTitle=find("rcListTitle");
    const narrow=global.matchMedia("(max-width: 700px)");
    function positionSearch(){
      if(narrow.matches){
        mobileSearch.hidden=false;
        if(searchForm.parentNode!==mobileSearch)mobileSearch.append(searchForm);
      }else{
        if(searchForm.parentNode!==listTitle.parentNode)listTitle.after(searchForm);
        mobileSearch.hidden=true;
      }
    }
    positionSearch();
    narrow.addEventListener("change",positionSearch);
    let key="", generation=0,cursor="", candidateCursor="", fetchingCandidates=false, busy=false, loading=false, candidates=new Map(), sent=new Set();
    let listRequest=0, summaryRequest=0, activeFilters={}, vendaSelecionada=null;
    const integer=n=>n.toLocaleString("pt-BR");
    const brDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||"")?value.split("-").reverse().join("/"):"";
    const dialog=doc.createElement("dialog");
    dialog.className="rc-dialog integro-shared-surface";
    dialog.setAttribute("aria-labelledby","rcCaseDialogTitle");
    dialog.innerHTML=`<div class="rc-dialog-body">
      <header><h4 id="rcCaseDialogTitle"></h4><button type="button" data-close aria-label="Fechar detalhes">×</button></header>
      <div data-detail></div><p data-message role="status" aria-live="polite"></p>
      <form data-editor hidden>
        <label>Data combinada<input name="dia" type="date" required></label>
        <label data-value hidden>Valor do acordo (R$)<input name="valor" inputmode="decimal" placeholder="Ex.: 120,50" maxlength="22"></label>
        <label><span data-notes-label></span><textarea name="observacao" rows="3" maxlength="500"></textarea></label>
        <p class="rc-case-meta">O lembrete vai para quem registrar esta data, no sino do Íntegro. Nenhum pagamento será lançado.</p>
        <button type="submit" class="clientes-btn buscar">Salvar</button>
      </form>
    </div>`;
    panel.append(dialog);
    const dq=selector=>dialog.querySelector(selector), editor=dq("[data-editor]"), output=dq("[data-detail]"), feedback=dq("[data-message]");
    let detailRequest=0, opener=null;
    dq("[data-close]").addEventListener("click",()=>dialog.close());
    dialog.addEventListener("close",()=>{
      if(!dialog.open){detailRequest++;opener?.focus();opener=null;output.replaceChildren();editor.reset();feedback.textContent="";}
    });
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
          find(element+"Hint").textContent=Number.isSafeInteger(value)?"Formalizados, não recebidos":"Registro ainda não disponível";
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
      detailRequest++;if(dialog.open)dialog.close();
      panel.hidden=true;panel.remove();
      delete screen.dataset.rcActive;
      generation++;key="";busy=false;loading=false;fetchingCandidates=false;cursor="";candidateCursor="";sent.clear();candidates.clear();
      list.replaceChildren();pick.replaceChildren();reason.value="";help.textContent="";tell("");
      resetFilters();vendaSelecionada=null;forward.open=false;listMessage.textContent="";total.textContent="—";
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
      const previous=vendaSelecionada?.clienteId||pick.value;
      if(vendaSelecionada)candidates.set(vendaSelecionada.clienteId,vendaSelecionada);
      pick.replaceChildren(option("",candidates.size?"Selecione um cliente":"Sem clientes para encaminhar"),
        ...[...candidates].map(([id,c])=>option(id,text(c.nome)||"Cliente")));
      pick.value=candidates.has(previous)?previous:"";
      pick.disabled=Boolean(vendaSelecionada)||!candidates.size;
      candidateMore.hidden=Boolean(vendaSelecionada)||!candidateCursor;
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
    function create(tag,value,cls){
      const element=doc.createElement(tag);
      element.textContent=value;
      if(cls)element.className=cls;
      return element;
    }
    function card(item){
      const node=create("details","","rc-case integro-shared-surface");node.dataset.rcCase=item.id;node.dataset.rcTeam=item.equipeNome||"";node.dataset.rcSeller=item.vendedorNome||"";
      const face=create("summary","","rc-case-face");
      const header=create("span","","rc-case-head");
      header.append(create("strong",item.clienteNome||"Cliente"),create("small",item.acordo?"Acordo formalizado":"A negociar","rc-case-meta"));
      const origin=create("span","Equipe: "+(item.equipeNome||"Não registrada")+" · Vendedor: "+(item.vendedorNome||"Não registrado"),"rc-case-meta");
      const date=brDate(item.diaEncaminhamento);
      const detail=create("span",integer(item.parcelasVencidas)+(item.parcelasVencidas===1?" parcela vencida":" parcelas vencidas")+(date?" · Encaminhado em "+date:""),"rc-case-meta");
      face.append(header,create("span",money(item.saldoDevedorCentavos)+" em aberto","rc-case-value"),origin,detail);
      if(item.promessa)face.append(create("span","Promessa: "+brDate(item.promessa.dia),"rc-case-meta"));
      if(item.acordo)face.append(create("span","Acordo: "+money(item.acordo.valorCentavos)+" · "+brDate(item.acordo.dia),"rc-case-meta"));
      face.append(create("span","Opções do caso","rc-case-options-label"));
      node.append(face);
      const body=create("div","","rc-case-actions");
      if(item.motivo)body.append(create("p","Observação: "+item.motivo,"rc-case-meta"));
      const controls=create("div","","rc-case-buttons");
      for(const [mode,label] of [["cliente","Ver cliente"],["score","Ver score"],["acordo",item.acordo?"Ver acordo":"Formalizar acordo"],
        ["promessa",item.promessa?"Editar promessa":"Registrar promessa"]]){
        const button=create("button",label,"clientes-btn");button.type="button";
        button.addEventListener("click",()=>void openDetails(item.id,mode,button));
        controls.append(button);
      }
      body.append(controls);node.append(body);
      return node;
    }

    async function openDetails(caseId,mode,button,initial){
      if(key!==scope()||!key||panel.hidden)return false;
      const view=generation, request=++detailRequest;
      const current=()=>view===generation && request===detailRequest && key===scope() && dialog.open;
      opener=button||null;
      dq("#rcCaseDialogTitle").textContent={cliente:"Dados do cliente",score:"Score do cliente",acordo:"Acordo de recuperação",promessa:"Promessa de pagamento"}[mode];
      output.replaceChildren();editor.hidden=true;editor.onsubmit=null;feedback.textContent="Carregando…";
      if(!dialog.open)dialog.showModal();
      const submit=editor.querySelector('[type="submit"]');
      const day=editor.elements.namedItem("dia"), value=editor.elements.namedItem("valor"), notes=editor.elements.namedItem("observacao");
      const line=(label,content)=>output.append(create("p",label+": "+content));
      try{
        const res=initial||await call("DETALHE",{casoId:caseId});
        if(!current())return false;
        const c=res.cliente, item=res.caso;
        feedback.textContent="";line("Cliente",c.nome||"Não informado");
        if(mode==="cliente"){
          line("Telefone",c.telefone||"Não informado");line("E-mail",c.email||"Não informado");
          line("Saldo em aberto",money(item.saldoDevedorCentavos));
          if(item.motivo)line("Motivo do encaminhamento",item.motivo);
          return true;
        }
        if(mode==="score"){
          line("Score registrado",c.score===null?"Sem score disponível":c.score+"/100");
          return true;
        }
        if(mode==="acordo" && item.acordo){
          line("Valor acordado",money(item.acordo.valorCentavos));line("Vencimento",brDate(item.acordo.dia));
          line("Condições",item.acordo.condicoes);return true;
        }
        const agreement=mode==="acordo";
        editor.reset();submit.disabled=false;value.setCustomValidity("");
        day.min=res.hoje;day.value=agreement?"":item.promessa?.dia||"";
        dq("[data-value]").hidden=!agreement;value.required=agreement;
        notes.required=agreement;notes.minLength=agreement?3:0;notes.value=agreement?"":item.promessa?.observacao||"";
        dq("[data-notes-label]").textContent=agreement?"Condições acordadas":"Observação (opcional)";
        line("Saldo em aberto",money(item.saldoDevedorCentavos));
        submit.textContent=agreement?"Formalizar acordo":"Salvar promessa";
        value.oninput=()=>value.setCustomValidity("");
        editor.hidden=false;
        editor.onsubmit=async event=>{
          event.preventDefault();
          if(submit.disabled||!current())return;
          const amount=cents(text(value.value));
          if(agreement&&(!amount || amount>item.saldoDevedorCentavos)){
            value.setCustomValidity("Informe um valor acima de zero e até o saldo em aberto.");value.reportValidity();return;
          }
          submit.disabled=true;feedback.textContent="Salvando…";
          try{
            const saved=await call(agreement?"FORMALIZAR_ACORDO":"REGISTRAR_PROMESSA",{casoId:caseId,dia:day.value,
              ...(agreement?{valorCentavos:amount,condicoes:text(notes.value)}:{observacao:text(notes.value),versaoEsperada:item.promessa?.versao??0})});
            if(view!==generation||key!==scope())return;
            const old=Array.from(list.children).find(n=>n.dataset.rcCase===caseId);
            if(old){
              const updated=card({...item,...saved,equipeNome:item.equipeNome||old.dataset.rcTeam||"",vendedorNome:item.vendedorNome||old.dataset.rcSeller||""});
              updated.open=true;old.replaceWith(updated);
              if(current())opener=updated.querySelector("summary");
            }
            if(agreement)void loadSummary();
            if(!current())return;
            editor.hidden=true;
            feedback.textContent=agreement?"Acordo formalizado. Nenhum pagamento foi registrado.":"Promessa registrada para "+brDate(saved.promessa.dia)+".";
          }catch(e){if(current())feedback.textContent=text(e.message)||"Não foi possível salvar.";}
          finally{if(current())submit.disabled=false;}
        };
        return true;
      }catch(e){
        if(current())feedback.textContent=text(e.message)||"Não foi possível abrir este caso.";
        return false;
      }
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
    function focusReferral(selected){
      if(vendaSelecionada?.vendaId!==selected.vendaId)reason.value="";
      vendaSelecionada=selected;
      hydrate();
      forward.open=true;
      tell("Ainda não encaminhado. Informe o motivo e confirme em Encaminhar para Acordos.");
      reason.focus();
    }
    function abrir(selected){
      if(!screen.classList.contains("active"))return;
      if(!panel.hidden){
        if(selected&&!busy&&key===scope())focusReferral(selected);
        return;
      }
      key=scope();
      const surface=screen.querySelector(":scope > .section-card");
      if(!key||!surface)return;
      surface.append(panel);
      tell("");more.hidden=true;candidateMore.hidden=true;
      panel.hidden=false;screen.dataset.rcActive="true";syncTrigger();
      if(selected){
        focusReferral(selected);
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
    async function abrirDaNotificacao(caseId,mode){
      const allowed=scope();
      if(!allowed||!caseId)return false;
      const detail=await call("DETALHE",{casoId:caseId});
      if(allowed!==scope())return false;
      global.navegarModuloClientesMasterLocal?.("clientes");
      await new Promise(resolve=>global.requestAnimationFrame(resolve));
      if(allowed!==scope())return false;
      abrir();
      return openDetails(caseId,mode==="promessa"?"promessa":detail.caso.acordo?"acordo":"promessa",null,detail);
    }
    global.IntegroRecuperacaoCredito=Object.freeze({atualizarAcesso:refreshAccess,abrirDaVenda,abrirDaNotificacao});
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
    searchForm.addEventListener("submit",event=>{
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
        const vendaEsperadaId=vendaSelecionada?.vendaId;
        const confirmed=await call("ENCAMINHAR",{clienteId:id,motivo:text(reason.value),saldoEsperadoCentavos:item.saldoDevedorCentavos,...(vendaEsperadaId?{vendaEsperadaId}:{})});
        if(view!==generation||key!==scope())return;
        sent.add(id);candidates.delete(id);vendaSelecionada=null;reason.value="";hydrate();
        forward.open=false;
        tell("Encaminhado para Acordos. O caixa não foi alterado.");
        resetFilters();
        const refreshed=load(true,confirmed);
        listTitle.focus();
        await Promise.allSettled([refreshed,loadSummary(),loadCandidates(),Promise.resolve().then(()=>global.buscarClientesEmpresaMaster?.(true))]);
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
