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
    return auth && tenant && access?.perfil==="master_local" ? JSON.stringify([auth.uid,tenant,global.IntegroV27Session?.sessionId?.()||""]) : "";
  };
  const call=async (acao,params={})=>(await global.firebase.app().functions("southamerica-east1")
    .httpsCallable("transferirResponsabilidadeV27")({...params,__integroRota:"RECUPERACAO_CREDITO_V27",acao})).data;
  function mount(){
    const screen=by("recuperacaoCredito"), template=by("rcTemplate");
    const panel=template?.content.firstElementChild?.cloneNode(true);
    if(!panel||!screen)return;
    const find=id=>panel.querySelector("#"+id);
    const pick=find("rcCliente"), reason=find("rcMotivo");
    const candidateMore=find("rcCandidateMore"), status=find("rcStatus"), action=find("rcSubmit"), list=find("rcList"), more=find("rcMore"), help=find("rcSaldo");
    const search=find("rcSearch"), min=find("rcMin"), installments=find("rcParcelFilter"), stage=find("rcStage"), filters=find("rcFilters"), toggle=find("rcFilterToggle");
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
    let listRequest=0, summaryRequest=0, summaryFlight="", summaryReady=false, listFlight="", candidatesLoaded=false, activeFilters={}, vendaSelecionada=null;
    const managePanel=find("rcManagePanel"),reportsPanel=find("rcReportsPanel"),tabs=find("rcViewTabs");
    function selectView(view,refresh=true){
      const reports=view==="relatorios",changed=reportsPanel.hidden===reports;
      managePanel.hidden=reports;reportsPanel.hidden=!reports;
      tabs.querySelectorAll("[data-rc-view]").forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.rcView===view)));
      if(reports&&changed&&refresh&&key===scope()){summaryReady=false;void loadSummary();void loadReport();}
    }
    tabs.addEventListener("click",e=>{const btn=e.target.closest("[data-rc-view]");if(btn)selectView(btn.dataset.rcView);});
    const integer=n=>n.toLocaleString("pt-BR");
    const brDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||"")?value.split("-").reverse().join("/"):"";
    const dialog=doc.createElement("dialog");
    dialog.className="rc-dialog integro-shared-surface";
    dialog.setAttribute("aria-labelledby","rcCaseDialogTitle");
    dialog.innerHTML=`<div class="rc-dialog-body">
      <header><h4 id="rcCaseDialogTitle"></h4><button type="button" data-close aria-label="Fechar detalhes">×</button></header>
      <nav class="rc-detail-tabs" aria-label="Detalhes do caso">
        <button type="button" data-detail-view="cliente" aria-pressed="true">Dados</button>
        <button type="button" data-detail-view="score" aria-pressed="false">Histórico e score</button>
        <button type="button" data-detail-view="acordo" aria-pressed="false">Acordo</button>
      </nav>
      <div data-detail></div><p data-message role="status" aria-live="polite"></p>
      <form data-editor hidden>
        <label data-day>Data combinada<input name="dia" type="date" required></label>
        <label data-value hidden>Valor do acordo (R$)<input name="valor" inputmode="decimal" placeholder="Ex.: 120,50" maxlength="22"></label>
        <div data-plan hidden>
          <label>Número de parcelas<input name="quantidade" type="number" min="1" max="60" step="1" value="1"></label>
          <label>Frequência<select name="frequencia"><option value="UNICA">À vista</option><option value="SEMANAL">Semanal</option><option value="QUINZENAL">Quinzenal (15 dias)</option><option value="MENSAL">Mensal</option></select></label>
        </div>
        <label><span data-notes-label></span><textarea name="observacao" rows="3" maxlength="500"></textarea></label>
        <p class="rc-case-meta" data-editor-hint></p>
        <button type="submit" class="clientes-btn buscar">Salvar</button>
      </form>
    </div>`;
    panel.append(dialog);
    const dq=selector=>dialog.querySelector(selector), editor=dq("[data-editor]"), output=dq("[data-detail]"), feedback=dq("[data-message]");
    let detailRequest=0, opener=null, detailCaseId="",detailData=null;
    dq(".rc-detail-tabs").addEventListener("click",event=>{const btn=event.target.closest("[data-detail-view]");if(btn&&detailCaseId)void openDetails(detailCaseId,btn.dataset.detailView,opener,detailData);});
    dq("[data-close]").addEventListener("click",()=>dialog.close());
    dialog.addEventListener("close",()=>{
      if(!dialog.open){detailRequest++;opener?.focus();opener=null;detailCaseId="";detailData=null;output.replaceChildren();editor.reset();feedback.textContent="";}
    });
    function setFilters(open){
      filters.hidden=!open;
      toggle.setAttribute("aria-expanded",String(open));
    }
    function resetFilters(){
      search.value="";min.value="";installments.value="0";stage.value="";activeFilters={};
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
      if(summaryReady||reportsPanel.hidden||!key||key!==scope())return;
      const view=generation,flight=JSON.stringify([view,key]);
      if(summaryFlight===flight)return;
      summaryFlight=flight;const request=++summaryRequest;
      total.textContent="—";count.textContent="Carregando total da fila…";
      find("rcRecoveryBalances").textContent="";
      for(const id of ["rcProposals","rcAgreements"]){
        find(id).textContent="—";find(id+"Hint").textContent="Carregando…";
      }
      try{
        const res=await call("RESUMO");
        if(view!==generation||request!==summaryRequest||key!==scope())return;
        total.textContent=money(res.saldoCentavos);
        summaryReady=true;const cash=res.caixasRecuperacao;
        find("rcRecoveryBalances").textContent=cash?money(cash.CAIXA_RECUPERACAO):"—";
        count.textContent=integer(res.clientes)+(res.clientes===1?" cliente encaminhado":" clientes encaminhados");
        for(const [element,field] of [["rcProposals","propostas"],["rcAgreements","efetivados"]]){
          const value=res[field];
          find(element).textContent=Number.isSafeInteger(value)?integer(value):"—";
          find(element+"Hint").textContent=Number.isSafeInteger(value)?(element==="rcProposals"?"Aguardam formalização":"Em aberto ou quitados"):"Registro ainda não disponível";
        }
      }catch(e){
        if(view===generation&&request===summaryRequest&&key===scope()){
          count.textContent="Total indisponível. Use Buscar nos Relatórios para tentar novamente.";
          for(const id of ["rcProposals","rcAgreements"])find(id+"Hint").textContent="Indisponível";
        }
      }finally{if(view===generation&&request===summaryRequest)summaryFlight="";}
    }
    let reportRequest=0, reportFlight="";
    // Uma decisão na gestão pode alterar o relatório. Não disputar a fila
    // com consultas invisíveis: o próximo acesso aos relatórios consulta o servidor.
    function invalidateReports(){summaryRequest++;reportRequest++;summaryFlight="";summaryReady=false;reportFlight="";}
    function dateToday(){
      const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
      return ["year","month","day"].map(k=>parts.find(p=>p.type===k).value).join("-");
    }
    function setupReport(){
      const hoje=dateToday();find("rcReportInicio").value=hoje;find("rcReportFim").value=hoje;
      find("rcReportSearch").value="";find("rcReportDateRange").textContent="Período: "+brDate(hoje);
      find("rcReportStats").replaceChildren();find("rcProfileStats").replaceChildren();find("rcReportMessage").textContent="";
    }
    async function loadReport(){
      if(reportsPanel.hidden||!key||key!==scope())return;
      const view=generation,session=key;
      const inicio=find("rcReportInicio").value,fim=find("rcReportFim").value,busca=text(find("rcReportSearch").value);
      const host=find("rcReportStats"),profiles=find("rcProfileStats"),message=find("rcReportMessage");
      if(!inicio||!fim||inicio>fim||busca.length>100){message.textContent="Confira as datas do período e a pesquisa.";return;}
      const flight=JSON.stringify([view,session,inicio,fim,busca]);
      if(reportFlight===flight)return;
      reportFlight=flight;const request=++reportRequest;
      find("rcReportDateRange").textContent="Período: "+brDate(inicio)+(fim===inicio?"":" a "+brDate(fim));
      // Ao mudar o recorte, números anteriores não podem parecer o resultado da nova pesquisa.
      host.replaceChildren();profiles.replaceChildren();message.textContent="Consultando relatório…";
      try{
        const data=await call("RELATORIOS",{inicio,fim,...(busca?{busca}:{})});
        if(view!==generation||request!==reportRequest||session!==scope())return;
        const percent=v=>typeof v==="number"?v.toLocaleString("pt-BR")+"%":"Sem base";
        const metrics=[
          ["Recuperado no período",money(data.recuperadoCentavos),"Recebimentos confirmados, líquidos de estornos."],
          ["Taxa de recuperação",percent(data.taxaRecuperacao),"Recebido dos casos encaminhados no período / dívida encaminhada."],
          ["Média diária recuperada",money(data.mediaRecuperadoCentavos),"Recebido líquido dividido pelos dias selecionados."],
          ["A recuperar",money(data.previstoCentavos),"Saldo das parcelas de acordos com vencimento no período."],
          ["Média diária a recuperar",money(data.mediaPrevistoCentavos),"Saldo programado dividido pelos dias selecionados."],
          ["Inadimplência da coorte",percent(data.taxaInadimplencia),data.vendasInadimplentes+" de "+data.vendas+" vendas do período encaminhadas à Recuperação."]
        ];
        host.replaceChildren(...metrics.map(([title,value,help],index)=>{
          const tones=["verde","verde","verde","azul","azul","laranja"];
          const card=create("article","","rc-report-metric");card.dataset.rcReportTone=tones[index];
          const head=create("div","","rc-report-metric-head");head.append(create("h4",title),create("strong",value));
          card.append(head,create("small",help,"rc-report-metric-note"));return card;
        }));
        profiles.replaceChildren(create("h4","Perfis da carteira"),create("small","Comparativo descritivo por contrato, somente situações comprovadas. Grupos com menos de 5 contratos não são exibidos."));
        if(data.perfis?.indisponivel)profiles.append(create("p","Reduza o período para consultar perfis de até 250 clientes."));
        else{
          const labels={idade:"Faixa etária",sexo:"Sexo declarado",regiao:"Região",valor:"Valor contratado",produto:"Produto"};
          for(const dimension of data.perfis?.dimensoes||[]){
            const box=create("section","","rc-profile-group");box.append(create("strong",labels[dimension.chave]||dimension.chave));
            if(!dimension.grupos.length)box.append(create("small","Sem amostra suficiente."));
            dimension.grupos.forEach(g=>{
              const row=create("div","","rc-profile-row");row.append(create("span",g.grupo),create("strong",percent(g.taxaInadimplencia)),create("small",g.inadimplentes+" inadimplentes · "+g.adimplentes+" adimplentes"));box.append(row);
            });profiles.append(box);
          }
          if(data.perfis?.semClassificacao)profiles.append(create("small",data.perfis.semClassificacao+" contratos sem classificação comprovada excluídos do comparativo."));
        }
        message.textContent=busca?("Pesquisa aplicada a "+integer(data.clientesEncontrados??0)+" cliente(s) com registros no período. As taxas usam a mesma seleção."):"";
      }catch(error){if(view===generation&&request===reportRequest&&session===scope()){host.replaceChildren();profiles.replaceChildren();message.textContent=text(error.message)||"Não foi possível confirmar o relatório.";}}
      finally{if(view===generation&&request===reportRequest)reportFlight="";}
    }
    const submitReport=()=>{void loadReport();void loadSummary();};
    find("rcReportApply").addEventListener("click",submitReport);
    find("rcReportSearchButton").addEventListener("click",submitReport);
    find("rcReportSearch").addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();submitReport();}});
    function close(){
      if(panel.hidden)return;
      invalidateReports();
      detailRequest++;if(dialog.open)dialog.close();
      panel.hidden=true;panel.remove();
      delete screen.dataset.rcActive;
      generation++;key="";busy=false;loading=false;fetchingCandidates=false;listFlight="";candidatesLoaded=false;cursor="";candidateCursor="";sent.clear();candidates.clear();
      list.replaceChildren();pick.replaceChildren();reason.value="";help.textContent="";tell("");
      resetFilters();vendaSelecionada=null;forward.open=false;listMessage.textContent="";total.textContent="—";
    }
    const refreshAccess=()=>{
      const current=scope();
      if(!panel.hidden && (current!==key || !screen.classList.contains("active")))close();
      atualizarCardDashboard();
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
      if(fetchingCandidates||panel.hidden||vendaSelecionada||key!==scope())return;
      const view=generation;
      if(reset){candidateCursor="";candidates.clear();candidatesLoaded=false;}
      fetchingCandidates=true;candidateMore.disabled=true;
      if(reset){pick.disabled=true;pick.replaceChildren(option("","Carregando inadimplentes…"));}
      try{
        const res=await call("CANDIDATOS",{cursor:candidateCursor});
        if(view!==generation||key!==scope())return;
        for(const item of res.itens||[])if(!sent.has(item.id))candidates.set(item.id,item);
        candidateCursor=res.cursor||"";
        candidatesLoaded=true;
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
      const node=create("details","","rc-case integro-shared-surface");node.dataset.rcStatus=item.status==="ACORDO_QUITADO"?"QUITADO":item.acordo?"ACORDO":item.proposta?"PROPOSTA":"A_NEGOCIAR";node.dataset.rcCase=item.id;node.dataset.rcTeam=item.equipeNome||"";node.dataset.rcSeller=item.vendedorNome||"";
      const face=create("summary","","rc-case-face");
      const header=create("span","","rc-case-head av-recovery-identity");
      const avatar=create("span",String(item.clienteNome||"Cliente").trim().split(/\s+/).slice(0,2).map(n=>n[0]||"").join("").toUpperCase(),"av-entity-avatar");avatar.setAttribute("aria-hidden","true");
      const identity=create("span","","av-recovery-name");
      identity.append(create("strong",item.clienteNome||"Cliente"),create("small",item.status==="ACORDO_QUITADO"?"Acordo quitado":item.acordo?"Acordo formalizado":item.proposta?"Proposta em aberto":"A negociar","rc-case-status"));
      header.append(avatar,identity);
      const vendedores=Array.isArray(item.vendedores)&&item.vendedores.length?item.vendedores.join(" · "):(item.vendedorNome||"Não registrado");
      const origin=create("span","Vendedor: "+vendedores,"rc-case-meta");
      const identidade=create("span","Documento: "+(item.documento||"Não informado")+" · Telefone: "+(item.telefone||"Não informado"),"rc-case-meta");
      const date=brDate(item.diaEncaminhamento);
      const atraso=Number.isSafeInteger(item.diasAtraso)?integer(item.diasAtraso)+(item.diasAtraso===1?" dia em atraso":" dias em atraso"):"Atraso não apurado";
      const detail=create("span",atraso+" · "+integer(item.parcelasVencidas)+(item.parcelasVencidas===1?" parcela vencida":" parcelas vencidas")+(date?" · Encaminhado em "+date:""),"rc-case-meta");
      face.append(header,create("span",money(item.saldoDevedorCentavos)+" em aberto","rc-case-value"),identidade,origin,detail);
      if(item.proposta)face.append(create("span","Proposta: "+money(item.proposta.valorCentavos)+" · "+brDate(item.proposta.dia),"rc-case-meta"));
      if(item.promessa)face.append(create("span","Promessa: "+brDate(item.promessa.dia),"rc-case-meta"));
      if(item.acordo)face.append(create("span","Acordo: "+money(item.acordo.valorCentavos)+
        (item.saldoAcordoCentavos===null?"":" · Saldo do acordo: "+money(item.saldoAcordoCentavos)),"rc-case-meta"));
      face.append(create("span","Detalhes e acordo","rc-case-options-label"));
      face.addEventListener("click",event=>{event.preventDefault();void openDetails(item.id,"cliente",face);});
      node.append(face);
      const body=create("div","","rc-case-actions");
      if(item.motivo)body.append(create("p","Observação: "+item.motivo,"rc-case-meta"));
      const controls=create("div","","rc-case-buttons");
      const actions=[["cliente","Ver cliente"],["score","Ver score"],["acordo",item.acordo?"Ver acordo":"Formalizar acordo"]];
      if(item.status!=="ACORDO_QUITADO")actions.push(["promessa",item.promessa?"Editar promessa":"Registrar promessa"]);
      if(!item.acordo)actions.push(["proposta",item.proposta?"Editar proposta":"Registrar proposta"]);
      if(item.proposta&&!item.acordo)actions.push(["retirar","Retirar proposta"]);
      for(const [mode,label] of actions){
        const button=create("button",label,"clientes-btn");button.type="button";
        button.addEventListener("click",()=>void openDetails(item.id,mode,button));
        controls.append(button);
      }
      body.append(controls);node.append(body);
      return node;
    }

    const destinations={CAIXA_GERAL:"Caixa geral da empresa",CAIXA_RECUPERACAO:"Caixa próprio da Recuperação",REPASSE_VENDEDOR:"Caixa do vendedor de origem"};
    function settlement(res,current,onSaved){
      const {parcelas,recebimentos,destinoRecebimento}=res;
      if(!parcelas?.length){
        output.append(create("p","Acordo anterior, sem cronograma. Cadastre apenas as parcelas já aceitas pelo cliente. O valor e a primeira data do acordo não mudam."));
        const form=create("form","","rc-settlement");
        form.innerHTML=`<label>Número de parcelas<input name="quantidade" type="number" required min="1" max="60" step="1" value="1"></label>
          <label>Frequência<select name="frequencia"><option value="UNICA">À vista</option><option value="SEMANAL">Semanal</option>
          <option value="QUINZENAL">Quinzenal (15 dias)</option><option value="MENSAL">Mensal</option></select></label>
          <label class="rc-paid-confirm"><input type="checkbox" required> Confirmo que são as condições já aceitas</label>
          <button type="submit" class="clientes-btn buscar">Cadastrar cronograma</button>`;
        const button=form.querySelector("button");
        form.onsubmit=async e=>{
          e.preventDefault();if(button.disabled||!current())return;
          button.disabled=true;
          try{
            const caso=await call("CADASTRAR_CRONOGRAMA",{casoId:res.caso.id,confirmo:true,
              quantidade:Number(form.elements.namedItem("quantidade").value),frequencia:form.elements.namedItem("frequencia").value});
            await onSaved({caso},"Cronograma cadastrado. Nenhum pagamento foi registrado.");
          }catch(error){if(current())feedback.textContent=text(error.message)||"Não foi possível cadastrar o cronograma.";}
          finally{if(current())button.disabled=false;}
        };
        output.append(form);return;
      }
      const rows=create("ul","","rc-plan-list");
      parcelas.forEach(p=>rows.append(create("li","Parcela "+p.numero+" · "+brDate(p.dia)+" · "+
        money(p.valorCentavos)+" · "+(p.pagoCentavos===p.valorCentavos?"Paga":"Falta "+money(p.valorCentavos-p.pagoCentavos)))));
      output.append(rows);
      if(recebimentos?.length){
        output.append(create("h5","Recolhido e comprovantes"));
        const receiptList=create("div","","rc-receipts");
        const seen=new Set();
        const appendReceipts=items=>{
        for(const receipt of items||[]){
          if(seen.has(receipt.id))continue;
          seen.add(receipt.id);
          const group=create("details","","rc-receipt");
          const numeros=(receipt.alocacoesParcelas||[]).map(a=>a.parcela);
          group.append(create("summary",money(receipt.valorCentavos)+" · "+(numeros.length>1?"Parcelas "+numeros.join(", "):"Parcela "+receipt.parcela)+" · "+(receipt.estornado?"Estornado":"Recolhido")));
          group.append(create("p","Comprovante interno: "+receipt.id),create("p",brDate(receipt.dia)+" · "+receipt.meio+" · "+(destinations[receipt.destino]||"Destino não identificado")));
          if(receipt.estornado)group.append(create("p","Motivo: "+receipt.motivoEstorno));
          else{
            const reverse=create("form","","rc-reverse");
            const label=create("label","Motivo do estorno");
            const reason=create("textarea","");reason.required=true;reason.minLength=3;reason.maxLength=500;reason.rows=2;
            label.append(reason);
            const button=create("button","Confirmar estorno","clientes-btn");button.type="submit";
            reverse.append(label,button);
            reverse.onsubmit=async e=>{
              e.preventDefault();if(button.disabled||!current())return;
              button.disabled=true;feedback.textContent="Conferindo o estorno…";
              try{await onSaved(await call("ESTORNAR_RECEBIMENTO",{casoId:res.caso.id,recebimentoId:receipt.id,motivo:text(reason.value)}),"Recebimento estornado.");}
              catch(error){if(current())feedback.textContent=text(error.message)||"Não foi possível estornar.";}
              finally{if(current())button.disabled=false;}
            };
            group.append(reverse);
          }
          receiptList.append(group);
        }
        };
        appendReceipts(recebimentos);
        output.append(receiptList);
        let cursor=res.recebimentosCursor;
        if(cursor){
          const more=create("button","Ver recebimentos anteriores","clientes-btn");
          more.type="button";
          more.onclick=async()=>{
            if(more.disabled||!cursor||!current())return;
            more.disabled=true;
            try{
              const page=await call("DETALHE",{casoId:res.caso.id,recebimentosCursor:cursor});
              if(!current())return;
              appendReceipts(page.recebimentos);
              cursor=page.recebimentosCursor;
              if(!cursor)more.remove();
              feedback.textContent="";
            }catch(error){if(current())feedback.textContent=text(error.message)||"Não foi possível carregar os recebimentos anteriores.";}
            finally{if(current())more.disabled=false;}
          };
          output.append(more);
        }
      }
      const pending=parcelas.filter(p=>p.pagoCentavos<p.valorCentavos);
      if(!pending.length)return;
      output.append(create("h5","Registrar pagamento do acordo"));
      const form=create("form","","rc-settlement");
      form.innerHTML=`<label>Valor recebido (R$)<input name="valor" inputmode="decimal" maxlength="22" required placeholder="Ex.: 30,00"></label>
        <label class="rc-paid-confirm"><input name="quitarTotal" type="checkbox"> Quitar saldo integral</label>
        <p data-payment-balance class="rc-case-meta"></p>
        <label>Destino do recebimento<select name="modoDestino">
          <option value="ORIGEM">Caixa do último vendedor (origem do caso)</option>
          <option value="SELECIONADO">Selecionar outro vendedor</option>
          <option value="RATEIO">Ratear entre dívidas de vendedores</option>
          ${destinoRecebimento==="CAIXA_RECUPERACAO"?'<option value="RECUPERACAO">Caixa da Recuperação</option>':""}
        </select></label>
        <label data-seller-field hidden>Vendedor<select name="vendedor"><option value="">Selecione</option></select></label>
        <div data-rateio-field hidden class="rc-case-actions"></div>
        <label>Forma de pagamento<select name="meio" required><option value="">Selecione</option><option>PIX</option><option value="DINHEIRO">Dinheiro</option><option value="TRANSFERENCIA">Transferência</option><option value="OUTRO">Outro</option></select></label>
        <label class="rc-paid-confirm"><input name="confirmar" type="checkbox" required> Confirmo que o valor foi recebido</label>
        <button type="submit" class="clientes-btn buscar">Registrar pagamento</button>`;
      const fields=form.elements,value=fields.namedItem("valor"),modo=fields.namedItem("modoDestino"),quitar=fields.namedItem("quitarTotal"),vendedor=fields.namedItem("vendedor");
      const amountAvailable=pending.reduce((sum,p)=>sum+p.valorCentavos-p.pagoCentavos,0);
      const casos=(res.casosRelacionados||[]).filter(c=>c.status==="ACORDO_FORMALIZADO"&&Number.isSafeInteger(c.saldoAcordoCentavos)&&c.saldoAcordoCentavos>0&&c.vendedorOrigemAuthUid);
      const rateioField=form.querySelector("[data-rateio-field]");
      rateioField.append(create("strong","Selecionar acordos do mesmo documento"));
      for(const c of casos){
        const label=create("label","","rc-paid-confirm"),input=create("input","");
        input.type="checkbox";input.value=c.id;input.checked=true;input.disabled=c.id===res.caso.id;
        input.dataset.rateioCase="true";label.append(input,create("span",(c.vendedorNome||"Vendedor de origem")+" · "+money(c.saldoAcordoCentavos)));
        rateioField.append(label);
      }
      const opcoes=Array.isArray(res.vendedoresDisponiveis)?res.vendedoresDisponiveis:[];
      vendedor.append(...opcoes.map(c=>option(c.id,c.nome||"Vendedor")));
      if(!opcoes.length)modo.querySelector('option[value="SELECIONADO"]').disabled=true;
      if(casos.length<2)modo.querySelector('option[value="RATEIO"]').disabled=true;
      if(destinoRecebimento==="CAIXA_RECUPERACAO")modo.value="RECUPERACAO";
      const idsRateio=()=>Array.from(rateioField.querySelectorAll("input:checked")).map(input=>input.value);
      const saldo=()=>modo.value==="RATEIO"?casos.filter(c=>idsRateio().includes(c.id)).reduce((sum,c)=>sum+c.saldoAcordoCentavos,0):amountAvailable;
      const format=v=>(v/100).toFixed(2).replace(".",",");
      value.value=format(pending[0].valorCentavos-pending[0].pagoCentavos);
      const refresh=()=>{
        form.querySelector("[data-seller-field]").hidden=modo.value!=="SELECIONADO";
        vendedor.required=modo.value==="SELECIONADO";
        rateioField.hidden=modo.value!=="RATEIO";
        value.readOnly=quitar.checked;if(quitar.checked)value.value=format(saldo());
        form.querySelector("[data-payment-balance]").textContent="Saldo disponível: "+money(saldo())+(modo.value==="RATEIO"?" · rateio proporcional aos saldos dos acordos selecionados.":"");
        value.setCustomValidity("");
      };
      modo.onchange=quitar.onchange=rateioField.onchange=refresh;refresh();
      output.append(form);
      let saving=false,operation="",signature="";
      form.onsubmit=async e=>{
        e.preventDefault();if(saving||!current())return;
        const amount=cents(text(value.value)),meio=fields.namedItem("meio").value,ids=idsRateio();
        if(!amount||amount>saldo()||(quitar.checked&&amount!==saldo())||(modo.value==="RATEIO"&&ids.length<2)){
          value.setCustomValidity("Confira o valor e selecione os acordos para rateio.");value.reportValidity();return;
        }
        const currentSignature=JSON.stringify([amount,meio,modo.value,vendedor.value,modo.value==="RATEIO"?ids:[],quitar.checked]);
        if(currentSignature!==signature){signature=currentSignature;operation=global.crypto.randomUUID();}
        saving=true;const go=form.querySelector("button[type=submit]");go.disabled=true;feedback.textContent="Conferindo o recebimento…";
        try{
          const parameters={casoId:res.caso.id,valorCentavos:amount,meio,operacaoId:operation,quitarTotal:quitar.checked};
          const result=modo.value==="RATEIO"?await call("REGISTRAR_RECEBIMENTO_RATEADO",{...parameters,casosIds:ids}):
            await call("REGISTRAR_RECEBIMENTO",{...parameters,modo:"SALDO",modoDestino:modo.value==="RECUPERACAO"?"CONFIGURACAO":"VENDEDOR",
              destinoEsperado:modo.value==="RECUPERACAO"?"CAIXA_RECUPERACAO":"REPASSE_VENDEDOR",...(modo.value==="SELECIONADO"?{vendedorDestinoAuthUid:vendedor.value}:{})});
          await onSaved(result,"Recebimento confirmado. O lançamento de acordo consta no caixa selecionado.");
          if(modo.value==="RATEIO")void load(true,null,true);
        }catch(error){if(current())feedback.textContent=text(error.message)||"Não foi possível registrar.";}
        finally{if(current()){saving=false;go.disabled=false;}}
      };
      value.oninput=()=>value.setCustomValidity("");
    }
    async function openDetails(caseId,mode,button,initial){
      if(key!==scope()||!key||panel.hidden)return false;
      const view=generation, request=++detailRequest;
      const current=()=>view===generation && request===detailRequest && key===scope() && dialog.open;
      if(detailCaseId!==caseId){detailCaseId=caseId;detailData=null;}
      opener=button||opener||null;
      dq("#rcCaseDialogTitle").textContent=initial?.cliente?.nome||"Detalhes do cliente";
      const tab=mode==="cliente"?"cliente":mode==="score"?"score":"acordo";
      dq(".rc-detail-tabs").querySelectorAll("[data-detail-view]").forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.detailView===tab)));
      output.replaceChildren();editor.hidden=true;editor.onsubmit=null;feedback.textContent="Carregando…";
      if(!dialog.open)dialog.showModal();
      const submit=editor.querySelector('[type="submit"]');
      const day=editor.elements.namedItem("dia"), value=editor.elements.namedItem("valor"), notes=editor.elements.namedItem("observacao");
      const line=(label,content)=>output.append(create("p",label+": "+content));
      try{
        const res=initial&&(mode!=="acordo"||initial.destinosConsultados)?initial:await call("DETALHE",{casoId:caseId,incluirDestinos:mode==="acordo"});
        if(!current())return false;
        const c=res.cliente, item=res.caso;detailData=res;dq("#rcCaseDialogTitle").textContent=c.nome||"Cliente";
        feedback.textContent="";
        if(tab==="acordo"){
          const controls=create("div","","rc-agreement-tabs");
          const actions=[["acordo",item.acordo?"Acordo e recebimentos":"Formalizar / refinanciar"],...(!item.acordo?[["proposta","Proposta"]]:[]),...(item.status!=="ACORDO_QUITADO"?[["promessa","Lembrete"]]:[]),...(item.proposta&&!item.acordo?[["retirar","Retirar proposta"]]:[])];
          actions.forEach(([next,label])=>{const btn=create("button",label,"clientes-btn");btn.type="button";btn.setAttribute("aria-pressed",String(mode===next));btn.onclick=()=>void openDetails(caseId,next,opener,res);controls.append(btn);});
          output.append(controls);
        }
        line("Cliente",c.nome||"Não informado");
        if(mode==="cliente"){
          line("Documento",c.documento||"Não informado");line("Telefone",c.telefone||"Não informado");line("E-mail",c.email||"Não informado");
          line("Vendedor de origem",item.vendedorNome||"Não informado");
          line("Dias em atraso",Number.isSafeInteger(item.diasAtraso)?String(item.diasAtraso):"Não apurado");
          line("Saldo em aberto",money(item.saldoDevedorCentavos));
          if(Array.isArray(res.casosRelacionados)&&res.casosRelacionados.length>1){
            output.append(create("h5","Outros casos do mesmo documento"));
            for(const caso of res.casosRelacionados.filter(x=>x.id!==caseId)){
              const btn=create("button",(caso.vendedorNome||"Vendedor não informado")+" · "+money(caso.saldoDevedorCentavos),"clientes-btn");
              btn.type="button";btn.onclick=()=>void openDetails(caso.id,"cliente",opener);output.append(btn);
            }
            if(res.vinculosLimitados)output.append(create("small","A consulta de vínculos atingiu o limite; valores não agregados."));
          }
          if(item.motivo)line("Motivo do encaminhamento",item.motivo);
          return true;
        }
        if(mode==="score"){
          line("Score registrado",c.score===null?"Sem score disponível":c.score+"/100");
          output.append(create("h5","Histórico na empresa"));
          const vendas=res.historico?.vendas||[];
          if(!vendas.length)output.append(create("p","Nenhuma venda vinculada disponível."));
          vendas.forEach(v=>{const row=create("div","","rc-history-card");
            row.append(create("strong",(brDate(v.data)||"Data não informada")+" · "+(v.status||"Status não informado")),
              create("span","Vendedor: "+(v.vendedorNome||"Não informado")),
              create("span","Valor: "+(Number.isSafeInteger(v.valorCentavos)?money(v.valorCentavos):"Não apurado")+" · Saldo: "+(Number.isSafeInteger(v.saldoCentavos)?money(v.saldoCentavos):"Não apurado")));output.append(row);});
          if(res.historico?.limitado)output.append(create("small","Exibindo registros disponíveis dentro do limite da consulta."));
          return true;
        }
        if(mode==="acordo" && item.acordo){
          line("Valor acordado",money(item.acordo.valorCentavos));line("Vencimento",brDate(item.acordo.dia));
          line("Condições",item.acordo.condicoes);
          if(item.saldoAcordoCentavos!==null)line("Saldo do acordo",money(item.saldoAcordoCentavos));
          if(res.bloqueioVendaRecuperacaoAte)line("Prazo de bloqueio",brDate(res.bloqueioVendaRecuperacaoAte));
          if(item.status==="ACORDO_QUITADO"&&!res.recuperacaoLiberada){
            const form=create("form","","rc-settlement");form.append(create("h5","Liberar cadastro quitado"));
            const select=create("select","");select.required=true;select.append(option("","Selecione o vendedor responsável"),...(res.vendedoresDisponiveis||[]).map(v=>option(v.id,v.nome)));
            const btn=create("button","Liberar e atribuir vendedor","clientes-btn buscar");btn.type="submit";form.append(select,btn);output.append(form);
            form.onsubmit=async e=>{e.preventDefault();if(!select.value||!current()||btn.disabled)return;btn.disabled=true;try{await call("LIBERAR_CADASTRO_QUITADO",{casoId:caseId,vendedorDestinoAuthUid:select.value});if(current()){await openDetails(caseId,"acordo",opener);feedback.textContent="Cadastro liberado; prazo/autorizações de novas vendas continuam vigentes.";}}catch(error){if(current())feedback.textContent=text(error.message)||"Não foi possível liberar o cadastro.";}finally{if(btn.isConnected)btn.disabled=false;}};
          }
          settlement(res,current,async (result,message)=>{
            if(view!==generation||key!==scope())return;
            const old=Array.from(list.children).find(n=>n.dataset.rcCase===caseId);
            let nextOpener=opener;
            if(old){
              const fresh=card({...item,...result.caso,equipeNome:item.equipeNome||old.dataset.rcTeam||"",vendedorNome:item.vendedorNome||old.dataset.rcSeller||""});
              fresh.open=false;old.replaceWith(fresh);nextOpener=fresh.querySelector("summary");
            }
            invalidateReports();
            if(current()&&await openDetails(caseId,"acordo",nextOpener))feedback.textContent=message;
          });
          return true;
        }
        const agreement=mode==="acordo", offer=mode==="proposta", withdrawing=mode==="retirar";
        const terms=agreement||offer, fromOffer=terms?item.proposta:null, locked=Boolean(agreement&&fromOffer);
        if ((offer&&item.acordo)||(withdrawing&&(!item.proposta||item.acordo))){
          line("Situação","A proposta não pode mais ser alterada. Reabra a fila.");return true;
        }
        editor.reset();submit.disabled=false;value.setCustomValidity("");
        const quantity=editor.elements.namedItem("quantidade"),frequency=editor.elements.namedItem("frequencia");
        dq("[data-plan]").hidden=!terms;
        quantity.required=terms;quantity.value=fromOffer?.quantidade??1;quantity.readOnly=locked;
        frequency.value=fromOffer?.frequencia??"UNICA";frequency.disabled=locked;
        quantity.oninput=()=>{if(Number(quantity.value)===1)frequency.value="UNICA";else if(frequency.value==="UNICA")frequency.value="MENSAL";};

        day.min=res.hoje;day.value=fromOffer?.dia||(mode==="promessa"?item.promessa?.dia||"":"");
        dq("[data-day]").hidden=withdrawing;day.required=!withdrawing;day.readOnly=locked;
        dq("[data-value]").hidden=!terms;value.required=terms;value.readOnly=locked;
        value.value=fromOffer?(fromOffer.valorCentavos/100).toFixed(2).replace(".",","):"";
        notes.required=terms||withdrawing;notes.minLength=notes.required?3:0;notes.readOnly=locked;
        notes.value=fromOffer?.condicoes||(mode==="promessa"?item.promessa?.observacao||"":"");
        dq("[data-notes-label]").textContent=withdrawing?"Motivo da retirada":terms?(offer?"Condições da proposta":"Condições acordadas"):"Observação (opcional)";
        dq("[data-editor-hint]").textContent=withdrawing?"A proposta sai da fila de propostas e fica registrada no histórico.":
          locked?"Confirme só se o cliente aceitou estes termos. Para mudar algo, edite a proposta antes.":
          offer?"A proposta não formaliza acordo, não notifica o cliente e não movimenta o caixa.":
          "O lembrete vai para quem registrar a data no sino do Íntegro. Nenhum pagamento será lançado.";
        line("Saldo em aberto",money(item.saldoDevedorCentavos));
        submit.textContent=agreement?"Formalizar acordo":offer?"Salvar proposta":withdrawing?"Retirar proposta":"Salvar promessa";
        if(locked&&day.value<res.hoje){
          feedback.textContent="A data da proposta passou. Edite a proposta antes de formalizar.";
          submit.disabled=true;
        }
        value.oninput=()=>value.setCustomValidity("");
        editor.hidden=false;
        editor.onsubmit=async event=>{
          event.preventDefault();
          if(submit.disabled||!current())return;
          const amount=cents(text(value.value));
          if(terms&&(!amount || amount>item.saldoDevedorCentavos)){
            value.setCustomValidity("Informe um valor acima de zero e até o saldo em aberto.");value.reportValidity();return;
          }
          submit.disabled=true;feedback.textContent="Salvando…";
          try{
            const action=agreement?"FORMALIZAR_ACORDO":offer?"REGISTRAR_PROPOSTA":withdrawing?"RETIRAR_PROPOSTA":"REGISTRAR_PROMESSA";
            const saved=await call(action,{casoId:caseId,
              ...(terms?{dia:day.value,valorCentavos:amount,condicoes:text(notes.value),quantidade:Number(quantity.value),frequencia:frequency.value,versaoPropostaEsperada:item.propostaVersao??0}:
                 withdrawing?{observacao:text(notes.value),versaoPropostaEsperada:item.propostaVersao??0}:
                 {dia:day.value,observacao:text(notes.value),versaoEsperada:item.promessa?.versao??0})});
            if(view!==generation||key!==scope())return;
            const old=Array.from(list.children).find(n=>n.dataset.rcCase===caseId);
            if(old){
              const updated=card({...item,...saved,equipeNome:item.equipeNome||old.dataset.rcTeam||"",vendedorNome:item.vendedorNome||old.dataset.rcSeller||""});
              updated.open=false;old.replaceWith(updated);
              if(current())opener=updated.querySelector("summary");
            }
            if(terms||withdrawing){invalidateReports();if(activeFilters.etapa)void load(true,null,true);}
            if(!current())return;
            editor.hidden=true;
            feedback.textContent=agreement?"Acordo formalizado. Nenhum pagamento foi registrado.":offer?"Proposta salva. Nenhum pagamento foi registrado.":withdrawing?"Proposta retirada.":"Promessa registrada para "+brDate(saved.promessa.dia)+".";
          }catch(e){if(current())feedback.textContent=text(e.message)||"Não foi possível salvar.";}
          finally{if(current())submit.disabled=false;}
        };
        return true;
      }catch(e){
        if(current())feedback.textContent=text(e.message)||"Não foi possível abrir este caso.";
        return false;
      }
    }
    async function load(reset=false, confirmed=null, force=false){
      if(panel.hidden||!key||key!==scope()||loading&&!reset)return;
      const view=generation,flight=JSON.stringify([view,key,activeFilters,reset?"":cursor]);
      if(!force&&!confirmed&&listFlight===flight)return;
      listFlight=flight;const request=++listRequest;
      if(reset){cursor="";list.replaceChildren();more.hidden=true;}
      if(confirmed)list.append(card(confirmed));
      loading=true;more.disabled=true;list.setAttribute("aria-busy","true");
      listMessage.textContent=reset?"Carregando fila…":"Buscando mais casos…";
      try{
        const res=await call("LISTAR",{...activeFilters,cursor});
        if(view!==generation||request!==listRequest||key!==scope())return;
        cursor=res.cursor||"";
        const ids=new Set(Array.from(list.children,node=>node.dataset.rcCase));
        const fragment=doc.createDocumentFragment();
        for(const item of res.itens||[]){
          if(ids.has(item.id))continue;
          ids.add(item.id);fragment.append(card(item));
        }
        list.append(fragment);
        const filtered=Object.values(activeFilters).some(Boolean);
        listMessage.textContent=list.children.length?"":cursor?"Nenhum resultado nesta página. Busque mais casos.":
          filtered?"Nenhum caso com essa busca ou filtros.":"Nenhum caso na fila de acordos.";
        more.hidden=!cursor;
      }catch(e){
        if(view===generation&&request===listRequest&&key===scope())listMessage.textContent=text(e.message)||"Não foi possível abrir a fila.";
      }finally{
        if(view===generation&&request===listRequest){listFlight="";loading=false;more.disabled=false;list.removeAttribute("aria-busy");}
      }
    }
    function focusReferral(selected){
      selectView("gerenciar",false);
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
      panel.hidden=false;screen.dataset.rcActive="true";setupReport();selectView("gerenciar",false);
      if(selected){
        focusReferral(selected);
      }else{
        find("rcTitle").focus({preventScroll:true});
      }
      // Gerenciar precisa somente da fila. A aba Relatórios e o painel de
      // encaminhamento consultam sob demanda; não iniciam buscas no login da tela.
      if(!selected)pick.replaceChildren(option("","Abra Encaminhar inadimplente para consultar clientes"));
      void load(true);
      global.IntegroFilterDrawer?.scan?.();
    }
    function abrirModulo(selected){
      const allowed=scope();
      if(!allowed||typeof global.trocarTela!=="function"||global.trocarTela("recuperacaoCredito")===false)return false;
      if(allowed===scope()&&screen.classList.contains("active"))abrir(selected);
      else global.requestAnimationFrame(()=>{if(allowed===scope())abrir(selected);});
      return true;
    }
    function abrirDaVenda(selected){
      if(!selected?.clienteId||!selected?.vendaId||!Number.isSafeInteger(selected.saldoDevedorCentavos)||selected.saldoDevedorCentavos<=0)return false;
      return abrirModulo(selected);
    }
    const dashboard=by("dashboard"), cardDashboard=by("dashboardRecuperacaoCard");
    let dashboardScope="", dashboardDataScope="", dashboardReq=0, dashboardHasValue=false, dashboardFim="";
    function dashboardSession(auth){
      return auth ? JSON.stringify([auth,global.IntegroV27Session?.sessionId?.()||""]) : "";
    }
    function atualizarCardDashboard(){
      if(!dashboard||!cardDashboard)return;
      const auth=scope();
      cardDashboard.toggleAttribute("data-rc-autorizado",!!auth);
      const dataScope=!cardDashboard.hidden?dashboardSession(auth):"";
      const hoje=global.IntegroMasterLocalMetrics?.hojeSP?.()||new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const historico=!!dashboardFim&&dashboardFim!==hoje;
      const current=dashboard.classList.contains("active")&&dataScope?JSON.stringify([dataScope,historico?dashboardFim:"atual"]):"";
      const saldo=by("dashboardRecuperacaoSaldo"), quantidade=by("dashboardRecuperacaoQuantidade"),recuperado=by("dashboardRecuperacaoTotal");
      const updateText=(el,value)=>{if(el&&el.textContent!==value)el.textContent=value;};
      const chaveDados=dataScope?JSON.stringify([dataScope,historico?dashboardFim:"atual"]):"";
      if(chaveDados!==dashboardDataScope){
        dashboardDataScope=chaveDados;dashboardHasValue=false;
        updateText(saldo,"—");updateText(quantidade,"Saldo em recuperação");updateText(recuperado,"—");
      }
      if(current===dashboardScope)return;
      dashboardScope=current;
      const request=++dashboardReq;
      if(!current)return;
      const stillCurrent=()=>request===dashboardReq&&dashboardScope===current&&dashboardSession(scope())===dataScope&&dashboard.classList.contains("active")&&!cardDashboard.hidden;
      if(!dashboardHasValue)updateText(quantidade,historico?"Consultando posição histórica…":"Consultando saldo em recuperação…");
      const consulta=historico?call("DASHBOARD_CORTES",{inicio:dashboardFim,fim:dashboardFim}).then(r=>r?.serie?.[0]):call("RESUMO");
      void consulta.then(res=>{
        if(!stillCurrent())return;
        if(!Number.isSafeInteger(res?.saldoCentavos)||res.saldoCentavos<0||historico&&res.dia!==dashboardFim||!historico&&(!Number.isSafeInteger(res.clientes)||res.clientes<0))throw Error("Resumo inválido");
        dashboardHasValue=true;
        updateText(saldo,money(res.saldoCentavos));
        updateText(recuperado,Number.isSafeInteger(res.recuperadoCentavos)&&res.recuperadoCentavos>=0?money(res.recuperadoCentavos):"—");
        updateText(quantidade,historico?"Posição em "+dashboardFim.split("-").reverse().join("/"):integer(res.clientes)+(res.clientes===1?" cliente com saldo em aberto":" clientes com saldo em aberto"));
      }).catch(()=>{
        if(stillCurrent())updateText(quantidade,dashboardHasValue?"Último valor confirmado. Não foi possível atualizar.":historico?"Saldo histórico indisponível nesta data.":"Total indisponível. Consulte em Acordos.");
      });
    }
    let dashboardComparacaoChave="",dashboardComparacaoReq=0;
    function atualizarComparacaoRecuperacao(){
      const row=by("dashboardRecuperacaoCompare");if(!row)return;
      const dados=global.obterDatasComparacaoDashboard?.(),auth=dashboardSession(scope());
      const ativo=!!auth&&dashboard.classList.contains("active")&&!cardDashboard.hidden;
      const valid=ativo&&dados?.inicio&&dados?.fim;
      const chave=valid?JSON.stringify([auth,dados.inicio,dados.fim]):"";
      if(chave===dashboardComparacaoChave)return;
      dashboardComparacaoChave=chave;const req=++dashboardComparacaoReq;
      const change=row.querySelector(".av-kpi-change"),ref=row.querySelector(".av-kpi-reference");
      row.className="kpi-workday-compare neutral";change.textContent=chave?"Consultando comparação…":"Sem comparação confirmada";ref.textContent="";
      if(!chave)return;
      const vigente=()=>req===dashboardComparacaoReq&&dashboardComparacaoChave===chave&&dashboardSession(scope())===auth&&dashboard.classList.contains("active")&&!cardDashboard.hidden;
      void call("DASHBOARD_CORTES",{inicio:dados.inicio,fim:dados.fim}).then(r=>{
        if(!vigente())return;const a=r?.serie?.find(x=>x.dia===dados.inicio),b=r?.serie?.find(x=>x.dia===dados.fim);
        if(!Number.isSafeInteger(a?.saldoCentavos)||a.saldoCentavos<0||!Number.isSafeInteger(b?.saldoCentavos)||b.saldoCentavos<0)throw Error("Histórico indisponível");
        const delta=b.saldoCentavos-a.saldoCentavos,pct=a.saldoCentavos>0?Math.abs(delta/a.saldoCentavos*100):null;
        row.className="kpi-workday-compare "+(delta===0?"neutral":delta<0?"up":"down");
        change.textContent=delta===0?"— Manteve 0,0%":(delta<0?"↘ Desceu ":"↗ Subiu ")+(pct===null?money(Math.abs(delta)):pct.toLocaleString("pt-BR",{maximumFractionDigits:1,minimumFractionDigits:1})+"%");
        ref.textContent=dados.inicio.split("-").reverse().join("/").slice(0,5)+" · "+money(a.saldoCentavos);
        if(dados.intervalo){const atual=global.document.createElement("small");atual.textContent=dados.fim.split("-").reverse().join("/").slice(0,5)+" · "+money(b.saldoCentavos);ref.appendChild(atual);}
      }).catch(()=>{if(vigente())change.textContent="Comparação não confirmada";});
    }
    if(dashboard&&cardDashboard){
      global.document?.addEventListener("integro-dashboard-periodo-aplicado",e=>{atualizarComparacaoRecuperacao();
        const fim=String(e.detail?.fim||"");if(fim===dashboardFim)return;dashboardFim=fim;atualizarCardDashboard();
      });
      const observer=new global.MutationObserver(()=>{atualizarCardDashboard();atualizarComparacaoRecuperacao();});
      observer.observe(dashboard,{attributes:true,attributeFilter:["class"]});
      observer.observe(cardDashboard,{attributes:true,attributeFilter:["hidden"]});
      cardDashboard.addEventListener("click",()=>{
        const allowed=scope();
        if(!allowed||!dashboard.classList.contains("active")||cardDashboard.hidden)return;
        if(typeof global.abrirDetalhesRecuperacaoDashboard==="function")global.abrirDetalhesRecuperacaoDashboard();else abrirModulo();
      });
    }
    async function abrirDaNotificacao(caseId,mode){
      const allowed=scope();
      if(!allowed||!caseId)return false;
      const detail=await call("DETALHE",{casoId:caseId});
      if(allowed!==scope())return false;
      if(!abrirModulo())return false;
      await new Promise(resolve=>global.requestAnimationFrame(resolve));
      if(allowed!==scope()||!screen.classList.contains("active"))return false;
      abrir();
      return openDetails(caseId,mode==="promessa"?"promessa":detail.caso.acordo?"acordo":"promessa",null,detail);
    }
    global.IntegroRecuperacaoCredito=Object.freeze({atualizarAcesso:refreshAccess,abrirModulo,abrirDaVenda,abrirDaNotificacao,consultarCortes:async(inicio,fim)=>{const auth=dashboardSession(scope());if(!auth)throw Error("Acesso não autorizado");const r=await call("DASHBOARD_CORTES",{inicio,fim});if(auth!==dashboardSession(scope()))throw Error("Sessão alterada");return r;}});
    doc.addEventListener("click",event=>{
      if(event.target.closest?.("#rcClose")){
        close();
        global.navegarModuloClientesMasterLocal?.("clientes");
        const title=by("clientes")?.querySelector(".section-header h2");
        title?.setAttribute("tabindex","-1");
        title?.focus();
        return;
      }
    });
    new global.MutationObserver(refreshAccess).observe(screen,{attributes:true,attributeFilter:["class"]});
    doc.addEventListener("integro-tela-alterada",event=>{
      if(event.detail?.tela!=="recuperacaoCredito")close();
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
      activeFilters={busca:text(search.value),minimoCentavos,minimoParcelas:Number(installments.value),etapa:stage.value};
      if(event.submitter?.id==="rcApplyFilters"){setFilters(false);toggle.focus();}
      void load(true);
    });
    forward.addEventListener("toggle",()=>{
      if(forward.open&&!panel.hidden&&!vendaSelecionada&&!candidatesLoaded&&!fetchingCandidates)void loadCandidates(true);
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
        invalidateReports();candidatesLoaded=false;
        const refreshed=load(true,confirmed,true);
        listTitle.focus();
        await Promise.allSettled([refreshed,Promise.resolve().then(()=>global.buscarClientesEmpresaMaster?.(true))]);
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
