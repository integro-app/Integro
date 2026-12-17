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
    const modal=by("rcDialog"), pick=by("rcCliente"), reason=by("rcMotivo");
    const candidateMore=by("rcCandidateMore"), status=by("rcStatus"), action=by("rcSubmit"), list=by("rcList"), more=by("rcMore"), help=by("rcSaldo");
    if(!modal)return;
    let key="", generation=0,cursor="", candidateCursor="", fetchingCandidates=false, busy=false, loading=false, candidates=new Map(), sent=new Set(),focusBefore=null;
    const refreshAccess=()=>{
      const current=scope();
      const trigger=by("rcOpen");
      if(trigger)trigger.hidden=!current;
      if(modal.open && current!==key)modal.close();
    };
    const tell=(msg)=>{status.textContent=msg;};
    function option(value,label){
      const node=doc.createElement("option");node.value=value;node.textContent=label;return node;
    }
    function refreshForm(){
      const item=candidates.get(pick.value);
      help.textContent=item?"Saldo a encaminhar: "+money(item.saldoDevedorCentavos)+". Nenhum valor entra no caixa.":"O servidor conferirá parcelas e saldo antes de encaminhar.";
      action.disabled=busy||!item||text(reason.value).length<3;
    }
    function hydrate(){
      pick.replaceChildren(option("",candidates.size?"Selecione um cliente":"Nenhum inadimplente disponível nesta lista"),
        ...[...candidates].map(([id,c])=>option(id,text(c.nome)||"Cliente")));
      refreshForm();
    }
    async function loadCandidates(reset=false){
      if(fetchingCandidates)return;
      const view=generation;
      if(reset){candidateCursor="";candidates.clear();}
      fetchingCandidates=true;candidateMore.disabled=true;
      if(reset)pick.replaceChildren(option("","Carregando inadimplentes…"));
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
      const node=doc.createElement("article");node.className="section-card";node.dataset.rcCase=item.id;
      const title=doc.createElement("strong");title.textContent=item.clienteNome||"Cliente";
      const amount=doc.createElement("p");amount.textContent=money(item.saldoDevedorCentavos)+" em aberto · "+item.parcelasVencidas+" parcela(s) vencida(s)";
      const detail=doc.createElement("p");detail.textContent="A negociar · "+item.diaEncaminhamento+(item.vendedorNome?" · Origem: "+item.vendedorNome:"");
      const note=doc.createElement("p");note.textContent=item.motivo;
      node.append(title,amount,detail,note);
      return node;
    }
    async function load(reset=false){
      if(loading)return;
      const view=generation;
      if(reset){cursor="";list.replaceChildren();}
      loading=true;more.disabled=true;
      if(reset)list.textContent="Carregando fila…";
      try{
        const res=await call("LISTAR",{cursor});
        if(view!==generation||key!==scope())return;
        cursor=res.cursor||"";
        if(reset)list.replaceChildren();
        for(const item of res.itens||[])list.append(card(item));
        if(!list.children.length)list.textContent="Nenhum caso na fila de acordos.";
        more.hidden=!cursor;
      }catch(e){
        if(view===generation&&key===scope())list.textContent=text(e.message)||"Não foi possível abrir a fila.";
      }finally{if(view===generation){loading=false;more.disabled=false;}}
    }
    global.IntegroRecuperacaoCredito=Object.freeze({atualizarAcesso:refreshAccess});
    doc.addEventListener("click",event=>{
      if(!event.target.closest?.("#rcOpen"))return;
      key=scope();
      if(!key||modal.open)return;
      focusBefore=doc.activeElement;sent=new Set();tell("");more.hidden=true;candidateMore.hidden=true;
      modal.showModal();pick.focus();void load(true);void loadCandidates(true);
    });
    modal.addEventListener("close",()=>{
      generation++;key="";busy=false;loading=false;fetchingCandidates=false;cursor="";candidateCursor="";sent=new Set();candidates.clear();
      list.replaceChildren();pick.replaceChildren();reason.value="";tell("");
      if(focusBefore?.isConnected)focusBefore.focus();
    });
    by("rcClose").addEventListener("click",()=>modal.close());
    pick.addEventListener("change",refreshForm);
    reason.addEventListener("input",refreshForm);
    more.addEventListener("click",()=>load());
    candidateMore.addEventListener("click",()=>loadCandidates());
    by("rcForm").addEventListener("submit",async e=>{
      e.preventDefault();
      const item=candidates.get(pick.value), id=pick.value, view=generation;
      if(busy||!item||key!==scope())return;
      busy=true;refreshForm();tell("Conferindo e encaminhando…");
      try{
        await call("ENCAMINHAR",{clienteId:id,motivo:text(reason.value),saldoEsperadoCentavos:item.saldoDevedorCentavos});
        if(view!==generation||key!==scope())return;
        sent.add(id);candidates.delete(id);reason.value="";hydrate();
        tell("Encaminhado para Acordos. O caixa não foi alterado.");
        if(!loading)await load(true);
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
