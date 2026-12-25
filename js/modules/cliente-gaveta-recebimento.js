(function (global) {
  "use strict";
  const dinheiro = n => (n/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const valor = raw => {
    const str=String(raw??"").trim();
    if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(str))return null;
    const [whole,decimal=""]=str.replace(/\./g,"").split(",");
    const num=Number(whole)*100+Number(decimal.padEnd(2,"0"));
    return Number.isSafeInteger(num)&&num>0?num:null;
  };
  const escopo=()=>{
    const user=global.State?.getUsuario?.();
    const auth=global.firebase?.auth?.().currentUser;
    const perfil=global.IntegroAcesso?.acessoUsuario?.(user||{});
    return auth&&perfil?.perfil==="master_local"&&perfil.tenantId?auth.uid+":"+perfil.tenantId:"";
  };
  async function call(nome,rota,payload){
    const result=await global.firebase.app().functions("southamerica-east1").httpsCallable(nome)({...payload,__integroRota:rota});
    return result.data;
  }
  const pagamento=payload=>call("corrigirBaixaCobrancaOperacional","RECEBIMENTO_MASTER_LOCAL_V27",payload);
  const fila=payload=>call("transferirResponsabilidadeV27","RECUPERACAO_CREDITO_V27",payload);

  function abrir(cliente,venda,abrirDrawer,aoSalvar) {
    const scope=escopo();
    if(!scope)return;
    const clienteId=cliente.id,vendaId=venda.id,origem=venda.saldoDevedorCentavos;
    abrirDrawer("Registrar pagamento",cliente.nome||cliente.nomeCompleto||cliente.razaoSocial||"Cliente",`
      <form id="clientesOpcoesSaldoForm" class="cliente-op-form cm-recebimento">
        <header class="cm-recebimento-resumo">
          <span>Saldo devedor</span><strong data-saldo></strong><small data-destino role="status"></small>
        </header>
        <fieldset><legend>O que deseja fazer?</legend>
          <label><input type="radio" name="modo" value="PARCELA" checked> Dar baixa em uma parcela</label>
          <label><input type="radio" name="modo" value="VALOR"> Receber um valor específico</label>
          <label><input type="radio" name="modo" value="TOTAL"> Quitar o saldo total</label>
          <label class="cm-recebimento-inadimplente"><input type="radio" name="modo" value="INADIMPLENTE"> Encaminhar como inadimplente</label>
        </fieldset>
        <label data-parcela>Parcela<select name="parcela" aria-label="Parcela"></select></label>
        <label data-valor hidden>Valor recebido (R$)<input name="valor" inputmode="decimal" placeholder="0,00" maxlength="20"></label>
        <label data-nota><span data-nota-titulo>Observação (opcional)</span><textarea name="observacao" maxlength="500" rows="3"></textarea></label>
        <p data-efeito class="cm-recebimento-efeito"></p>
        <p data-status role="status" aria-live="polite"></p>
        <button type="button" class="ghost-btn" data-reload hidden>Atualizar saldo</button>
        <button type="submit" class="primary-btn" disabled>Confirmar recebimento</button>
      </form>`);
    const form=global.document.getElementById("clientesOpcoesSaldoForm");
    if(!form)return;
    const q=selector=>form.querySelector(selector), modo=()=>q('[name="modo"]:checked')?.value;
    const saldo=q("[data-saldo]"), destino=q("[data-destino]"), status=q("[data-status]"), efeito=q("[data-efeito]");
    const submit=q('button[type="submit"]'), reload=q("[data-reload]");
    const parcela=q('[name="parcela"]'), recebido=q('[name="valor"]'), obs=q('[name="observacao"]');
    const live=()=>form.isConnected&&global.document.getElementById("drawer")?.classList.contains("show")&&escopo()===scope;
    let snapshot=null,loading=false,busy=false,pendente=null;
    saldo.textContent=dinheiro(origem);
    function refresh(){
      const method=modo(), inad=method==="INADIMPLENTE";
      const selected=snapshot?.parcelas?.find(p=>p.id===parcela.value);
      const amount=method==="PARCELA"?selected?.restante:method==="VALOR"?valor(recebido.value):snapshot?.saldoCentavos;
      q("[data-parcela]").hidden=method!=="PARCELA";
      q("[data-valor]").hidden=method!=="VALOR";
      q("[data-nota-titulo]").textContent=inad?"Motivo obrigatório do encaminhamento":"Observação (opcional)";
      obs.required=inad;
      submit.textContent=busy?"Confirmando…":inad?"Encaminhar para Acordos":method==="TOTAL"?"Confirmar quitação":"Confirmar recebimento";
      submit.disabled=busy||(inad?obs.value.trim().length<3||!(snapshot?.saldoCentavos??origem):loading||!snapshot?.caixaId||!amount||amount>snapshot.saldoCentavos);
      for(const el of form.querySelectorAll("input,select,textarea"))el.disabled=busy;
      efeito.textContent=inad?"O saldo vai para Inadimplentes, na Recuperação de Crédito. Nenhum valor entra no caixa e não é registrada uma quitação.":amount
        ? "Será creditado "+dinheiro(amount)+" no caixa atual do vendedor, apenas após a confirmação."
        : "Informe o valor efetivamente recebido. Valores maiores que uma parcela são distribuídos a partir da mais antiga.";
    }
    async function carregar(){
      snapshot=null;loading=true;reload.hidden=true;
      destino.textContent="Conferindo parcelas e caixa do vendedor…";refresh();
      try{
        const res=await pagamento({acao:"CONSULTAR",clienteId,vendaId});
        if(!live())return;
        snapshot=res;
        saldo.textContent=dinheiro(res.saldoCentavos);
        destino.textContent=res.caixaId?(res.vendedorNome?"Caixa atual de "+res.vendedorNome:"Caixa atual do vendedor"):
          "Sem caixa aberto confirmado. Recebimentos bloqueados.";
        parcela.replaceChildren();
        for(const p of res.parcelas){
          const option=global.document.createElement("option");
          option.value=p.id;option.textContent=`Parcela ${p.numero||"—"} · ${dinheiro(p.restante)}`+(p.dia?" · "+p.dia.split("-").reverse().join("/"):"");
          parcela.append(option);
        }
      }catch(e){
        if(!live())return;
        destino.textContent="Não foi possível conferir o recebimento.";
        status.textContent=e.message||"Atualize o saldo e tente de novo.";
      }finally{if(live()){loading=false;reload.hidden=false;refresh();}}
    }
    form.addEventListener("change",refresh);
    form.addEventListener("input",refresh);
    reload.addEventListener("click",()=>{if(!busy)void carregar();});
    form.addEventListener("submit",async e=>{
      e.preventDefault();
      if(!live()||submit.disabled||busy)return;
      const method=modo(), inad=method==="INADIMPLENTE";
      const saldoEsperadoCentavos=snapshot?.saldoCentavos??origem;
      busy=true;reload.hidden=true;status.textContent="Confirmando com o servidor…";refresh();
      try{
        let result;
        if(inad){
          result=await fila({acao:"ENCAMINHAR",clienteId,vendaEsperadaId:vendaId,saldoEsperadoCentavos,motivo:obs.value.trim()});
          if(!result?.id)throw Error("O servidor não confirmou o encaminhamento.");
        }else{
          const payload={acao:"RECEBER",clienteId,vendaId,modo:method,saldoEsperadoCentavos,caixaEsperadoId:snapshot.caixaId,
            observacao:obs.value.trim(),...(method==="PARCELA"?{parcelaId:parcela.value}:method==="VALOR"?{valorCentavos:valor(recebido.value)}:{})};
          const signature=JSON.stringify(payload);
          if(pendente?.signature!==signature)pendente={signature,id:global.crypto.randomUUID()};
          result=await pagamento({...payload,operacaoId:pendente.id});
          if(!result?.ok)throw Error("O servidor não confirmou o recebimento.");
          if(result.pendente===true){if(live())status.textContent="Quitação encaminhada para aprovação. Nenhum valor foi recebido no caixa.";return;}
        }
        if(live())aoSalvar({inad,result});
      }catch(e){
        if(live())status.textContent=e.message||"Não foi possível confirmar. Confira o saldo antes de tentar novamente.";
      }finally{if(live()){busy=false;reload.hidden=false;refresh();}}
    });
    refresh();void carregar();
  }
  global.IntegroClienteGavetaRecebimento=Object.freeze({abrir});
})(window);
