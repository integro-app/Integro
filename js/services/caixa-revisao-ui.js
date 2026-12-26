(function(){
  const ativo=()=>window.IntegroV27Session?.emRevisao?.()===true;
  const text=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
  function permitido(el){
    const label=text(el.getAttribute("aria-label")||el.getAttribute("title")||el.textContent);
    if(/^(criar|editar|excluir|salvar|registrar|enviar|anexar|pagar|quitar|baixar|dar baixa|novo|nova|renovar|aprovar|recusar|encerrar caixa|fechar caixa|cancelar (venda|movimentacao|pagamento|solicitacao))\b/.test(label))return false;
    if(el.matches('[data-acao-leitura=true],[data-integro-menu-trigger],.mobile-menu-btn'))return true;
    if(el.closest("nav, .sidebar, [role=navigation]")&&!el.matches("[type=submit]")) {
      const acao=text(el.getAttribute("onclick")||el.textContent);
      if(!/salvar|criar|editar|excluir|enviar|baixar|pagar|confirmar|renovar|fazer venda|fechar caixa|fecharcaixa/.test(acao))return true;
    }
    if(el.matches("summary,[data-menu-target],[data-clientes-tab=consultar],[data-clientes-tab=indicacoes],input[type=search],select"))return true;
    const onclick=text(el.getAttribute("onclick"));
    if(/^((window\.)?(togglesidebar|trocartela|abrirresumokpi|abrirareaclientesvendedor|abrirabavendascobrancas|abrirfiltroscobranca|abrirdetalhecliente|abrirhistoricopagamentosvenda|abriropcoescobranca|abrirdetalhesolicitacao|abrirdetalheindicacao|fecharmodal|fechargaveta|logout|sair)\s*\()/.test(onclick))return true;
    if(/^(abrir menu|menu|fechar|voltar|cancelar|sair|filtros?|buscar|pesquisar|ver|detalhes|visualizar|consultar|limpar filtros|ordenar|atualizar|expandir|recolher indicadores)(\b|$)/.test(label)&&!/(caixa|pagamento|venda|cliente|solicitacao|acordo)\s*(confirmar|cancelar|encerrar|novo)/.test(label)&&!/^fechar caixa/.test(label))return true;
    return false;
  }
  function atualizar(){
    if(!ativo())return;
    document.body.classList.add("integro-caixa-em-revisao");
    if(!document.getElementById("avisoCaixaRevisao")){
      const aviso=document.createElement("div");aviso.id="avisoCaixaRevisao";aviso.setAttribute("role","status");
      aviso.textContent="Caixa em revisão · somente consulta. Operações bloqueadas até a liberação do supervisor.";
      (document.querySelector("main")||document.body).prepend(aviso);
    }
    document.querySelectorAll("button,a,[role=button],summary").forEach(el=>{
      const bloquear=!permitido(el);
      if(bloquear&&el.dataset.revisaoBloqueado!=="true"){
        el.dataset.revisaoBloqueado="true";el.setAttribute("aria-disabled","true");
      }
    });
  }
  document.addEventListener("click",event=>{
    if(!ativo())return;
    const el=event.target.closest?.("button,a,[role=button],summary,[onclick]");
    if(el&&!permitido(el)){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  document.addEventListener("submit", event=>{
    if(!ativo())return;
    const botao=event.submitter;
    if(botao&&/^(buscar|pesquisar|filtrar)$/i.test(text(botao.textContent)))return;
    event.preventDefault();event.stopImmediatePropagation();
  },true);
  window.addEventListener("integro-caixa-revisao",()=>{window.location.reload()});
  document.addEventListener("DOMContentLoaded",()=>{
    atualizar();
    let pending=false;
    new MutationObserver(()=>{if(!ativo()||pending)return;pending=true;requestAnimationFrame(()=>{pending=false;atualizar()});})
      .observe(document.body,{childList:true,subtree:true});
  });
  document.addEventListener("usuario-validado",atualizar);
})();
