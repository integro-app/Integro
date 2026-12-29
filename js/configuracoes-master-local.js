(function (global) {
  "use strict";
  if (global.__INTEGRO_CONFIG_V272__) return;
  global.__INTEGRO_CONFIG_V272__ = true;

  let configuracaoAtual = null;
  let configuracaoTenantAtual = "";
  let abaAtual = "empresa";

  const ABAS = [
    ["empresa","domain","Empresa"],
    ["dashboard","dashboard","Dashboard"],
    ["operacional","point_of_sale","Operacional/Vendas"],
    ["clientes","groups","Clientes"],
    ["leads","person_search","Leads"],
    ["movimentacoes","swap_horiz","Movimentações"],
    ["financeiro","payments","Financeiro"],
    ["chat","forum","Chat"],
    ["notificacoes","notifications","Notificações"],
    ["usuariosPermissoes","manage_accounts","Usuários e Permissões"],
    ["seguranca","security","Segurança"]
    // Integrações permanecem reservadas até haver conector homologado e autorização.
  ];

  const BOXES = {
    empresa:"configEmpresaBox", dashboard:"configDashboardBox", operacional:"configOperacionalBox",
    clientes:"configClientesBox", leads:"configLeadsBox", movimentacoes:"configCatalogosBox",
    financeiro:"configFinanceiroV27Box", chat:"configChatBox", notificacoes:"configNotificacoesBox",
    usuariosPermissoes:"configUsuariosPermissoesBox", seguranca:"configSegurancaBox", integracoes:"configIntegracoesBox"
  };

  function tenantId(){return global.State?.getTenantId?.()||global.usuarioLogado?.clientePlataformaId||global.currentUserData?.clientePlataformaId||"";}
  function usuario(){return global.State?.getUsuario?.()||global.usuarioLogado||global.currentUserData||{};}
  function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"})[c]);}
  function avisar(msg){if(typeof global.notificarIntegro==="function")return global.notificarIntegro(msg);return global.UIHelpers?.alerta?.(msg);}
  function checked(v){return v===true?"checked":"";}
  function num(v,d=0){const n=Number(v);return Number.isFinite(n)?n:d;}
  function statusRow(item,grupo){return `<div class="config-status-row" data-status-grupo="${grupo}"><input data-status-chave value="${esc(item.chave||"")}" aria-label="Chave"><input data-status-nome value="${esc(item.nome||"")}" aria-label="Nome"><input data-status-cor type="color" value="${esc(item.cor||"#64748b")}" aria-label="Cor"><label class="config-check"><input data-status-ativo type="checkbox" ${item.ativo!==false?"checked":""}> Ativo</label><button class="icon-btn" type="button" onclick="removerStatusConfiguracao(this)" title="Remover"><span class="material-symbols-rounded">delete</span></button></div>`;}
  function paymentRow(item){return `<div class="config-status-row" data-payment-row><input data-payment-key value="${esc(item.chave||"")}" aria-label="Chave"><input data-payment-name value="${esc(item.nome||"")}" aria-label="Nome"><label class="config-check"><input data-payment-active type="checkbox" ${item.ativo!==false?"checked":""}> Ativa</label><button class="icon-btn" type="button" onclick="removerFormaPagamentoConfig(this)" title="Remover"><span class="material-symbols-rounded">delete</span></button></div>`;}
  function switchField(id,label,value,help=""){return `<label class="config-switch"><input id="${id}" type="checkbox" ${checked(value)}><span><strong>${label}</strong><small>${help}</small></span></label>`;}
  function saveBar(id,label="Salvar configurações"){return `<div class="config-save-bar"><button id="${id}" class="primary-btn" type="submit"><span class="material-symbols-rounded">save</span>${label}</button></div>`;}

  function ensureBoxes(){
    const card=document.querySelector("#configuracoes > .section-card"); if(!card)return;
    const oldIds=["configEstruturaBox","configPermissoesBox","configRegrasBox","configRelatoriosBox"];
    oldIds.forEach(id=>{const el=document.getElementById(id);if(el)el.style.display="none";});
    Object.values(BOXES).forEach(id=>{if(document.getElementById(id))return;const div=document.createElement("div");div.id=id;div.className="config-page";div.style.display="none";card.appendChild(div);});
  }

  function navHtml(active=abaAtual){return `<nav class="config-module-nav config-module-nav-v272 integro-shared-nav" data-config-navigation aria-label="Módulos das configurações">${ABAS.map(([id,icon,label])=>`<button id="tabConfig${id[0].toUpperCase()+id.slice(1)}" class="config-module-tab${active===id?" active":""}" type="button" onclick="abrirPaginaConfiguracaoIntegro('${id}')"><span class="material-symbols-rounded">${icon}</span><span>${label}</span></button>`).join("")}</nav>`;}
  function installNav(){ensureBoxes();const host=document.querySelector("#configuracoes [data-config-navigation-host]");if(host)host.innerHTML=navHtml();}
  function showOnly(aba) {
    ensureBoxes();
    Object.entries(BOXES).forEach(([key, id]) => {
      const box = document.getElementById(id);
      if (!box) return;
      const ativo = key === aba;
      box.style.display = ativo ? "block" : "none";
      box.hidden = !ativo;
    });
    document.querySelectorAll("#configuracoes .config-module-tab").forEach(btn =>
      btn.classList.toggle("active", btn.id === `tabConfig${aba[0].toUpperCase() + aba.slice(1)}`));
  }

  async function load(force=false){
    const id=String(tenantId()||"");
    if(!id){configuracaoAtual=null;configuracaoTenantAtual="";throw new Error("Empresa não identificada na sessão.");}
    if(configuracaoAtual&&configuracaoTenantAtual===id&&!force)return configuracaoAtual;
    // Ao trocar a empresa, nunca reutilizar dados da empresa anterior.
    configuracaoAtual=null;
    configuracaoTenantAtual="";
    const carregada=await global.IntegroConfiguracoesEmpresa.carregar(id);
    if(String(tenantId()||"")!==id)throw new Error("Empresa alterada durante o carregamento. Abra a configuração novamente.");
    configuracaoAtual=carregada;
    configuracaoTenantAtual=id;
    return carregada;
  }
  async function savePatch(sections,buttonId,message){
    const button=document.getElementById(buttonId),id=String(tenantId()||"");
    if(!id||configuracaoTenantAtual!==id||!configuracaoAtual)
      throw new Error("Configurações desatualizadas após troca de empresa. Reabra esta página antes de salvar.");
    if(button?.disabled)return null;
    try{
      if(button)button.disabled=true;
      const salvo=await global.IntegroConfiguracoesEmpresa.salvar(id,{...configuracaoAtual,...sections},usuario());
      if(String(tenantId()||"")!==id){
        configuracaoAtual=null;configuracaoTenantAtual="";
        throw new Error("Empresa alterada durante a gravação. Reabra as configurações para conferir o resultado.");
      }
      configuracaoAtual=salvo;
      global.IntegroDataRuntime?.invalidar?.("configuracoes_empresas");
      // A auditoria complementar não deve apresentar "falha ao salvar" após
      // o Firestore já ter confirmado a gravação da configuração.
      try{
        await global.FirestoreService?.gravarLog?.("CONFIGURACOES_EMPRESA_ATUALIZADAS",
          {secoes:Object.keys(sections),versao:salvo.versao,build:"27.2"});
      }catch(erro){console.warn("[ÍNTEGRO Config] Configuração salva; log complementar indisponível.",erro);}
      avisar(message);
      document.dispatchEvent(new CustomEvent("integro-configuracoes-atualizadas",
        {detail:{config:salvo,secoes:Object.keys(sections)}}));
      return salvo;
    }finally{if(button?.isConnected)button.disabled=false;}
  }

  let fichaEmpresaOcupada=false;
  function renderProdutosEmpresa(c){
    const box=document.getElementById("cfgEmpresaProdutosLista");
    if(!box)return;
    const produtos=Array.isArray(c?.clientes?.produtos)?c.clientes.produtos:[];
    box.innerHTML=produtos.length?produtos.map(p=>`<div class="config-empresa-produto" data-produto-id="${esc(p.id)}"><span class="material-symbols-rounded" aria-hidden="true">inventory_2</span><strong>${esc(p.nome)}</strong><span class="config-empresa-status ${p.ativo===false?"inativo":"ativo"}">${p.ativo===false?"Inativo":"Ativo"}</span></div>`).join(""):`<p class="config-empresa-vazio">Nenhum produto cadastrado.</p>`;
    const total=document.getElementById("cfgEmpresaProdutosTotal");
    if(total)total.textContent=produtos.length.toLocaleString("pt-BR");
  }

  function renderEmpresa(c){
    const box=document.getElementById(BOXES.empresa);if(!box||!c)return;
    const e=c.empresa||{},master=global.IntegroAcesso?.acessoUsuario?.(usuario())?.perfil==="master_local";
    box.innerHTML=`
      <div class="config-empresa-ficha">
        <form class="config-empresa-card" onsubmit="salvarConfiguracoesEmpresaGeral(event)">
          <header class="config-empresa-head"><span class="material-symbols-rounded" aria-hidden="true">business</span><h3>Empresa</h3></header>
          <div class="config-empresa-body">
            <div class="config-empresa-grid">
              <label class="config-empresa-principal">Nome de exibição<input id="cfgEmpresaNome" maxlength="120" value="${esc(e.nomeExibicao||usuario().clientePlataformaNome||usuario().empresaNome||"")}"></label>
              <label class="config-empresa-principal">Fuso horário<select id="cfgEmpresaFuso">${["America/Sao_Paulo","America/Manaus","America/Cuiaba","America/Recife"].map(x=>`<option value="${x}" ${e.fusoHorario===x?"selected":""}>${x.replace("America/","").replace("Sao_Paulo","Brasília / São Paulo")}</option>`).join("")}</select></label>
              <label>Moeda<input disabled value="Real brasileiro (BRL)"></label>
              <label>Idioma<input disabled value="Português (Brasil)"></label>
            </div>
            <p class="config-empresa-protegida"><span class="material-symbols-rounded" aria-hidden="true">verified_user</span>Dados cadastrais sensíveis: solicite alterações ao suporte Íntegro.</p>
            <div class="config-empresa-acoes"><button id="cfgEmpresaSalvar" class="primary-btn" type="submit"><span class="material-symbols-rounded" aria-hidden="true">save</span>Salvar empresa</button></div>
          </div>
        </form>
        <section class="config-empresa-card" aria-label="Produtos da empresa">
          <header class="config-empresa-head"><span class="material-symbols-rounded" aria-hidden="true">inventory_2</span><h3>Produtos</h3><span id="cfgEmpresaProdutosTotal" class="config-empresa-contagem" aria-label="Quantidade de produtos"></span></header>
          <div class="config-empresa-body">
            ${master?`<form class="config-empresa-produto-form" onsubmit="adicionarProdutoEmpresaFicha(event)"><label>Nome do produto<input id="cfgEmpresaProdutoNome" maxlength="80" required placeholder="Ex.: Empréstimo"></label><button id="cfgEmpresaProdutoAdicionar" class="primary-btn" type="submit"><span class="material-symbols-rounded" aria-hidden="true">add</span>Adicionar</button></form>`:""}
            <div id="cfgEmpresaProdutosLista" class="config-empresa-produtos" aria-live="polite"></div>
          </div>
        </section>
      </div>`;
    renderProdutosEmpresa(c);
  }

  global.adicionarProdutoEmpresaFicha=async function(e){
    e?.preventDefault?.();
    if(fichaEmpresaOcupada)return;
    const id=String(tenantId()||""),uid=global.firebase?.auth?.()?.currentUser?.uid;
    if(!id||!uid||configuracaoTenantAtual!==id||global.IntegroAcesso?.acessoUsuario?.(usuario())?.perfil!=="master_local"){
      avisar("Somente o Master Local da empresa atual pode adicionar produtos.");return;
    }
    const campo=document.getElementById("cfgEmpresaProdutoNome"),botao=document.getElementById("cfgEmpresaProdutoAdicionar"),salvar=document.getElementById("cfgEmpresaSalvar");
    const nome=String(campo?.value||"").trim();
    if(!nome){avisar("Informe o nome do produto.");campo?.focus();return;}
    fichaEmpresaOcupada=true;
    if(botao)botao.disabled=true;if(salvar)salvar.disabled=true;
    try{
      const atualizado=await global.IntegroConfiguracoesEmpresa.adicionarProdutoCliente(id,nome,usuario());
      if(String(tenantId()||"")!==id||global.firebase?.auth?.()?.currentUser?.uid!==uid||atualizado?.clientePlataformaId!==id)return;
      configuracaoAtual=atualizado;
      global.IntegroDataRuntime?.invalidar?.("configuracoes_empresas");
      if(campo?.isConnected)campo.value="";
      renderProdutosEmpresa(atualizado);
      avisar("Produto cadastrado.");
    }catch(err){if(String(tenantId()||"")===id&&global.firebase?.auth?.()?.currentUser?.uid===uid)avisar(err.message||"Não foi possível confirmar o produto.");}
    finally{fichaEmpresaOcupada=false;if(botao?.isConnected)botao.disabled=false;if(salvar?.isConnected)salvar.disabled=false;}
  };

  function renderDashboard(c){const box=document.getElementById(BOXES.dashboard);if(!box)return;const d=c.dashboard||{};const r=c.relatorios||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesDashboard(event)"><section class="config-block"><div class="config-block-head"><div><h3>Dashboard e insights</h3></div></div><div class="config-form-grid"><label>Período padrão<select id="cfgDashPeriodo"><option value="HOJE" ${!d.periodoPadrao||d.periodoPadrao==="HOJE"?"selected":""}>Hoje</option><option value="7_DIAS" ${d.periodoPadrao==="7_DIAS"?"selected":""}>Últimos 7 dias</option><option value="MES_ATUAL" ${d.periodoPadrao==="MES_ATUAL"?"selected":""}>Mês atual</option></select></label><label>Formato padrão de relatório<select id="cfgRelFormato"><option value="PDF" ${r.formatoPadrao!=="EXCEL"?"selected":""}>PDF</option><option value="EXCEL" ${r.formatoPadrao==="EXCEL"?"selected":""}>Excel</option></select></label></div><div class="config-switch-grid">${switchField("cfgDashInsights","Insights automáticos",d.insightsAtivos!==false,"Mostra variações e pontos de atenção com base nos dados.")}${switchField("cfgDashComparativo","Comparar períodos",r.comparativoPeriodo!==false,"Permite comparar o período atual com o período anterior.")}</div></section>${saveBar("cfgDashSalvar","Salvar dashboard")}</form>`;}

  function workdaysHtml(days=[]){return ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map((name,i)=>`<label class="config-check config-day-check"><input data-cfg-day type="checkbox" value="${i}" ${days.includes(i)?"checked":""}>${name}</label>`).join("");}
  function renderOperacional(c){const box=document.getElementById(BOXES.operacional);if(!box)return;const o=c.operacao||{},r=c.regrasOperacionais||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesOperacionais(event)"><section class="config-block"><div class="config-block-head"><div><h3>Operação e vendas</h3></div></div><div class="config-days-grid">${workdaysHtml(o.diasTrabalho||[])}</div><div class="config-form-grid"><label>Início<input id="cfgOpInicio" type="time" value="${esc(o.horarioInicio||"08:00")}"></label><label>Fim<input id="cfgOpFim" type="time" value="${esc(o.horarioFim||"20:00")}"></label></div><div class="config-switch-grid">${switchField("cfgOpCaixa","Venda exige caixa aberto",r.vendaExigeCaixaAberto!==false,"Vendedor precisa estar com o caixa do dia aberto.")}${switchField("cfgOpCadastro","Venda exige cadastro completo",r.vendaExigeCadastroCompleto!==false,"Evita contratos com dados incompletos.")}${switchField("cfgOpSaldo","Bloquear nova venda com saldo ativo",r.vendaExigeClienteSemVendaAtiva!==false,"A exceção pode seguir para análise quando habilitada em Clientes.")}</div></section>${saveBar("cfgOpSalvar","Salvar operação")}</form>`;}

  function renderClientes(c){const box=document.getElementById(BOXES.clientes);if(!box)return;const x=c.clientes||{},a=x.atraso||{},s=x.score||{},r=x.inadimplenciaRecuperacao||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesClientes(event)"><section class="config-block"><div class="config-block-head"><div><h3>Status e inadimplência</h3></div><button class="secondary-btn" type="button" onclick="adicionarStatusConfiguracao('clientes')"><span class="material-symbols-rounded">add</span>Status</button></div><div id="cfgStatusClientes">${(x.status||[]).map(i=>statusRow(i,"clientes")).join("")}</div><div class="config-form-grid"><label>Amarelo a partir de<input id="cfgCliAmarelo" type="number" min="1" value="${num(a.amareloDias,5)}"></label><label>Laranja a partir de<input id="cfgCliLaranja" type="number" min="1" value="${num(a.laranjaDias,10)}"></label><label>Vermelho a partir de<input id="cfgCliVermelho" type="number" min="1" value="${num(a.vermelhoDias,15)}"></label><label>Inadimplente a partir de<input id="cfgCliInad" type="number" min="1" value="${num(a.inadimplenteDias,5)}"></label></div></section><section class="config-block"><h3>Duplicidade e novas vendas</h3><div class="config-form-grid"><label>Cadastro duplicado<select id="cfgCliDupCadastro">${["BLOQUEAR","PERMITIR","EXIGIR_AUTORIZACAO"].map(v=>`<option value="${v}" ${x.duplicidade?.cadastro===v?"selected":""}>${v.replaceAll("_"," ")}</option>`).join("")}</select></label><label>Venda duplicada<select id="cfgCliDupVenda">${["BLOQUEAR","PERMITIR","EXIGIR_AUTORIZACAO"].map(v=>`<option value="${v}" ${x.duplicidade?.venda===v?"selected":""}>${v.replaceAll("_"," ")}</option>`).join("")}</select></label></div><div class="config-switch-grid">${switchField("cfgCliSaldoAnalise","Permitir análise de nova venda com saldo ativo",x.vendaComSaldoAtivo?.permitirAnalise===true,"A venda não é liberada automaticamente; segue para Supervisor/Gerente.")}${switchField("cfgCliScore","Calcular score automaticamente",s.ativo!==false,"Mantém o indicador de qualidade do relacionamento.")}</div><div class="config-note"><span class="material-symbols-rounded">done_all</span><div><strong>Renovação sem carência</strong><p>Cliente quitado e sem pendências pode comprar novamente imediatamente, salvo bloqueio por recuperação de crédito.</p></div></div></section><section class="config-block"><h3>Recuperação de crédito e score</h3><div class="config-switch-grid">${switchField("cfgCliRecAtiva","Ativar regra de inadimplência",r.ativo===true,"Aplica somente aos clientes encaminhados após ativação explícita.")}${switchField("cfgCliRecAutoriza","Permitir exceção por Supervisor/Gerente/Master Local",r.permitirAutorizacao!==false,"Autorização específica, justificada e de uso único após quitação e retorno à carteira.")}</div><div class="config-form-grid"><label>Penalidade de score (pontos)<input id="cfgCliRecPontos" type="number" min="0" max="100" step="1" value="${num(r.penalidadeScore,30)}"></label><label>Bloqueio de nova venda (dias)<input id="cfgCliRecDias" type="number" min="0" max="3650" step="1" value="${num(r.bloqueioDias,30)}"></label></div><p>O bloqueio não permite vender durante a recuperação. Após a quitação, o vendedor pode solicitar análise quando a regra de exceção estiver ativa.</p></section>${saveBar("cfgCliSalvar","Salvar clientes")}</form>`;}

  function renderLeads(c){const box=document.getElementById(BOXES.leads);if(!box)return;const l=c.leads||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesLeads(event)"><section class="config-block"><div class="config-block-head"><div><h3>Leads</h3></div><button class="secondary-btn" type="button" onclick="adicionarStatusConfiguracao('leads')"><span class="material-symbols-rounded">add</span>Status</button></div><div id="cfgStatusLeads">${(l.status||[]).map(i=>statusRow(i,"leads")).join("")}</div><div class="config-switch-grid">${switchField("cfgLeadAuto","Ao abrir Novo, mudar para Em atendimento",l.abrirNovoMudaParaAtendimento!==false,"Registra o início real do atendimento.")}${switchField("cfgLeadCriar","Permitir criação de leads",c.regrasOperacionais?.leadPermiteCriacao!==false,"Respeita as permissões do cargo e do usuário.")}</div><div class="config-note"><span class="material-symbols-rounded">account_tree</span><div><strong>Redistribuição protegida</strong><p>Supervisor redistribui apenas leads não atendidos dentro da própria equipe; mudança de equipe depende de Gerente ou Master Local.</p></div></div></section>${saveBar("cfgLeadSalvar","Salvar leads")}</form>`;}

  function ensureMovementMarkup(){const box=document.getElementById(BOXES.movimentacoes);if(!box)return;box.innerHTML=`<div class="config-block-head"><div><h3>Movimentações operacionais</h3><p>Ingressos, gastos e retiradas dos caixas operacionais.</p></div><button class="primary-btn" type="button" onclick="abrirNovaCategoriaMovimentacao()"><span class="material-symbols-rounded">add</span>Nova categoria</button></div><div class="config-catalog-grid"><section class="config-block"><h3>Ingressos</h3><div id="listaCategoriasIngressos" class="list"></div></section><section class="config-block"><h3>Gastos</h3><div id="listaCategoriasDespesas" class="list"></div></section><section class="config-block"><h3>Retiradas</h3><div id="listaCategoriasRetiradas" class="list"></div></section></div>`;global.renderCategoriasMovimentacaoMasterLocal?.();}

  function renderDestinosRecebimento(c) {
    if(global.IntegroAcesso?.acessoUsuario?.(usuario())?.perfil!=="master_local") return "";
    const d=c.destinosRecebimento||{};
    const recuperacaoDisponivel=[["REPASSE_VENDEDOR","Caixa do vendedor de origem"],["CAIXA_RECUPERACAO","Caixa próprio da Recuperação"]];
    const destinoLegado=!!d.recuperacao && !["NAO_DEFINIDO", ...recuperacaoDisponivel.map(([id])=>id)].includes(d.recuperacao);
    const selects=(items,v)=>[["NAO_DEFINIDO","A definir"],...items]
      .map(([id,label])=>`<option value="${id}" ${v===id?"selected":""}>${label}</option>`).join("");
    return `<form data-config-destinos-recebimento onsubmit="salvarDestinosRecebimentoIntegro(event)">
      <section class="config-block"><div class="config-block-head"><div><h3>Destino dos recebimentos</h3>
      <p>Preferência desta empresa. Salvar não movimenta dinheiro, não transfere clientes nem cria caixas.</p></div></div>
      <div class="config-form-grid">
        <label>Baixa ou quitação pelo Master Local<select name="recebimentoNormal">
          ${selects([["CAIXA_VENDEDOR","Caixa aberto do vendedor"],["CAIXA_GERAL","Caixa geral da empresa"]],d.recebimentoNormal)}
        </select></label>
        <label>Dinheiro recebido na Recuperação de Crédito<select name="recuperacao" required>
          ${destinoLegado?'<option value="" disabled selected>Destino anterior indisponível</option>':""}
          ${selects(recuperacaoDisponivel,destinoLegado?"":d.recuperacao)}
        </select><small>O repasse ao vendedor exige caixa aberto e único no dia.</small></label>
      </div>${destinoLegado?'<p class="config-note" data-destino-legado role="status">Destino anterior indisponível. Escolha um dos destinos operacionais ou A definir antes de salvar. Nada foi mudado automaticamente.</p>':""}
      <p>Encaminhar como inadimplente não movimenta dinheiro. Somente um recebimento efetivo do acordo entra no destino configurado; repassar ao vendedor não reativa a dívida anterior.</p>
      ${saveBar("cfgDestinosSalvar","Salvar destinos")}</section></form>`;
  }
  global.salvarDestinosRecebimentoIntegro=async function(event){
    event.preventDefault();
    const form=event.currentTarget;
    const id=String(tenantId()||"");
    if(!id||configuracaoTenantAtual!==id||!configuracaoAtual){avisar("Reabra a configuração da empresa.");return;}
    const button=form.querySelector("button[type=submit]");
    if(button.disabled)return;
    try{
      button.disabled=true;
      const data=new FormData(form);
      const recuperacao=data.get("recuperacao");
      if(!["NAO_DEFINIDO","REPASSE_VENDEDOR","CAIXA_RECUPERACAO"].includes(recuperacao)){
        avisar("Escolha um destino disponível para a Recuperação de Crédito ou A definir.");return;
      }
      const salvo=await global.IntegroConfiguracoesEmpresa.salvarDestinosRecebimento(id,{
        recebimentoNormal:data.get("recebimentoNormal"),recuperacao
      });
      if(String(tenantId()||"")!==id||configuracaoTenantAtual!==id)return;
      configuracaoAtual={...configuracaoAtual,destinosRecebimento:salvo};
      form.querySelector("[data-destino-legado]")?.remove();
      form.querySelector('select[name="recuperacao"] option[value=""]')?.remove();
      global.IntegroDataRuntime?.invalidar?.("configuracoes_empresas");
      avisar("Destinos salvos para esta empresa. Nenhum lançamento foi feito.");
    }catch(err){avisar(err.message||"Não foi possível salvar os destinos.");}
    finally{button.disabled=false;}
  };

  function renderFinanceiro(c){const box=document.getElementById(BOXES.financeiro);if(!box)return;const f=c.financeiro||{},o=f.orcamento||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesFinanceiras(event)"><section class="config-block"><div class="config-block-head"><div><h3>Controle Financeiro Empresarial</h3><p>Políticas do financeiro independente dos caixas operacionais.</p></div></div><div class="config-form-grid"><label>Próximo vencimento<input id="cfgFinNear" type="number" min="1" max="60" value="${num(f.proximoVencimentoDias,7)}"><small>dias antes</small></label><label>1º alerta do orçamento<input id="cfgFinBudget1" type="number" min="1" value="${num(o.alertaPercentual1,80)}"><small>%</small></label><label>2º alerta do orçamento<input id="cfgFinBudget2" type="number" min="1" value="${num(o.alertaPercentual2,100)}"><small>%</small></label></div><div class="config-switch-grid">${switchField("cfgFinCentro","Habilitar centro de custo",f.centroCustoAtivo===true,"Categoria responde o que foi gasto; centro de custo, qual área consumiu.")}${switchField("cfgFinComp","Comprovante obrigatório na baixa",f.comprovantePagamentoObrigatorio===true,"Exige evidência antes de concluir o pagamento.")}${switchField("cfgFinRetro","Exigir aprovação em baixa retroativa",f.baixaRetroativaExigeAprovacao===true,"Pagamento com data anterior a hoje entra em Aprovações.")}${switchField("cfgFinBudget","Habilitar orçamento por categoria/centro",o.ativo===true,"Alertas não bloqueiam lançamentos mesmo ao ultrapassar o limite.")}${switchField("cfgFinDefinir","Permitir categoria A definir",f.categoriaADefinirAtiva!==false,"Disponível para operadores sem permissão de criar categoria.")}</div></section><section class="config-block"><div class="config-block-head"><div><h3>Formas de pagamento</h3><p>Novas formas preservam o histórico.</p></div><button class="secondary-btn" type="button" onclick="adicionarFormaPagamentoConfig()"><span class="material-symbols-rounded">add</span>Forma</button></div><div id="cfgPaymentMethods">${(f.formasPagamento||[]).map(paymentRow).join("")}</div></section>${saveBar("cfgFinSalvar","Salvar financeiro")}</form>${renderDestinosRecebimento(c)}`;}

  function renderChat(c){const box=document.getElementById(BOXES.chat);if(!box)return;const x=c.chat||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesChat(event)"><section class="config-block"><h3>Chat interno</h3><div class="config-form-grid"><label>Retenção temporária padrão<input id="cfgChatHours" type="number" min="1" max="720" value="${num(x.historicoTemporarioHorasPadrao,24)}"><small>horas</small></label><label>Exclusão de mensagem<select id="cfgChatDelete"><option value="NAO_PERMITIR" ${x.modoExclusao==="NAO_PERMITIR"?"selected":""}>Não permitir</option><option value="APAGAR_PARA_MIM" ${x.modoExclusao==="APAGAR_PARA_MIM"?"selected":""}>Apagar para mim</option><option value="APAGAR_PARA_TODOS" ${x.modoExclusao==="APAGAR_PARA_TODOS"?"selected":""}>Apagar para todos</option></select></label></div><div class="config-switch-grid">${switchField("cfgChatSeparate","Chat separado do sino geral",x.separarDoSinoGeral!==false,"O contador do chat representa conversas não lidas.")}${switchField("cfgChatRead","Marcar conversa como lida ao abrir",x.marcarConversaLidaAoAbrir!==false,"Atualiza o badge imediatamente.")}</div><div class="config-note"><span class="material-symbols-rounded">shield_person</span><div><strong>Hierarquia aplicada</strong><p>Vendedor conversa dentro da hierarquia permitida; Supervisor atua na própria equipe; Gerente/Master podem criar grupos do tenant.</p></div></div></section>${saveBar("cfgChatSalvar","Salvar chat")}</form>`;}

  function renderNotifications(c){const box=document.getElementById(BOXES.notificacoes);if(!box)return;const n=c.notificacoes||{},f=c.financeiro?.notificacoes||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesNotificacoes(event)"><section class="config-block"><h3>Central de notificações</h3><div class="config-form-grid"><label>Retenção da lixeira<input id="cfgNotifTrash" type="number" min="1" max="365" value="${num(n.retencaoLixeiraDias,30)}"><small>dias</small></label></div><div class="config-switch-grid">${switchField("cfgNotifSound","Som padrão ativo",n.somPadraoAtivo!==false,"Cada usuário pode silenciar o som sem alterar os tipos recebidos.")}${switchField("cfgNotifOutside","Fechar ao clicar fora",n.fecharAoClicarFora!==false,"Na web também fecha pela tecla Esc.")}${switchField("cfgNotifNearCreator","Próximo vencimento → criador",f.proximoVencimentoCriador!==false,"Controle Financeiro Empresarial.")}${switchField("cfgNotifNearResp","Próximo vencimento → responsável",f.proximoVencimentoResponsavel!==false,"Controle Financeiro Empresarial.")}${switchField("cfgNotifTodayMgmt","Vence hoje → gerência",f.venceHojeGerencia!==false,"Alerta Gerente e perfis definidos.")}</div></section>${saveBar("cfgNotifSalvar","Salvar notificações")}</form>`;}

  function renderSecurity(c){const box=document.getElementById(BOXES.seguranca);if(!box)return;const s=c.seguranca||{};box.innerHTML=`<form onsubmit="salvarConfiguracoesSeguranca(event)"><section class="config-block"><div class="config-block-head"><div><h3>Sessão e segurança</h3></div></div><div class="config-form-grid"><label>Inatividade<input id="cfgSecIdle" type="number" min="30" max="30" value="30" disabled><small>30 minutos, padrão da plataforma</small></label><label>Tentativas inválidas<input id="cfgSecTries" type="number" min="1" max="20" value="${num(s.maxTentativasLogin,5)}"></label></div><div class="config-switch-grid">${switchField("cfgSecSingle","Uma única sessão por usuário",s.sessaoUnica!==false,"Segundo login é negado enquanto a sessão anterior estiver válida.")}</div><div class="config-note"><span class="material-symbols-rounded">key</span><div><strong>Recuperação de senha protegida</strong><p>Não existe recuperação autônoma por e-mail: um superior autorizado redefine a senha e as sessões ativas são invalidadas.</p></div></div></section>${saveBar("cfgSecSalvar","Salvar segurança")}</form>`;}

  function renderIntegrations(c){const box=document.getElementById(BOXES.integracoes);if(!box)return;box.innerHTML=`<section class="config-block"><div class="config-block-head"><div><h3>Integrações</h3><p>Ponto central para conectores externos do tenant.</p></div></div><div class="config-note"><span class="material-symbols-rounded">hub</span><div><strong>Nenhuma integração externa habilitada nesta homologação</strong><p>O módulo está separado e preparado para futuros conectores. Nenhum dado é enviado a terceiros por esta tela.</p></div></div></section>`;}

  function collectStatus(id){return [...document.querySelectorAll(`#${id} .config-status-row`)].map(row=>({chave:row.querySelector("[data-status-chave]")?.value||"",nome:row.querySelector("[data-status-nome]")?.value||"",cor:row.querySelector("[data-status-cor]")?.value||"#64748b",ativo:row.querySelector("[data-status-ativo]")?.checked!==false}));}
  function collectPayments(){return [...document.querySelectorAll("#cfgPaymentMethods [data-payment-row]")].map(row=>({chave:row.querySelector("[data-payment-key]")?.value||"",nome:row.querySelector("[data-payment-name]")?.value||"",ativo:row.querySelector("[data-payment-active]")?.checked!==false}));}

  global.adicionarStatusConfiguracao=function(grupo){const id=grupo==="leads"?"cfgStatusLeads":"cfgStatusClientes",dest=document.getElementById(id);if(!dest)return;dest.insertAdjacentHTML("beforeend",statusRow({chave:"NOVO_STATUS",nome:"Novo status",cor:"#64748b",ativo:true},grupo));dest.lastElementChild?.querySelector("[data-status-nome]")?.focus();};
  global.removerStatusConfiguracao=function(btn){const row=btn?.closest(".config-status-row"),parent=row?.parentElement;if(!row||!parent)return;if(parent.children.length<=1)return avisar("Mantenha ao menos um status.");row.remove();};
  global.adicionarFormaPagamentoConfig=function(){const d=document.getElementById("cfgPaymentMethods");if(!d)return;d.insertAdjacentHTML("beforeend",paymentRow({chave:"NOVA_FORMA",nome:"Nova forma",ativo:true}));};
  global.removerFormaPagamentoConfig=function(btn){const row=btn?.closest("[data-payment-row]");if(row)row.remove();};

  global.salvarConfiguracoesEmpresaGeral=async function(e){
    e?.preventDefault?.();if(fichaEmpresaOcupada)return;
    fichaEmpresaOcupada=true;
    const produto=document.getElementById("cfgEmpresaProdutoAdicionar");
    if(produto)produto.disabled=true;
    try{
      const c=await savePatch({empresa:{...configuracaoAtual.empresa,nomeExibicao:document.getElementById("cfgEmpresaNome")?.value||"",fusoHorario:document.getElementById("cfgEmpresaFuso")?.value||"America/Sao_Paulo"}},"cfgEmpresaSalvar","Empresa atualizada.");
      if(c){const nome=document.getElementById("cfgEmpresaNome");if(nome)nome.value=c.empresa?.nomeExibicao||nome.value;renderProdutosEmpresa(c);}
    }catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}
    finally{fichaEmpresaOcupada=false;if(produto?.isConnected)produto.disabled=false;}
  };
  global.salvarConfiguracoesDashboard=async function(e){e?.preventDefault?.();try{const c=await savePatch({dashboard:{...(configuracaoAtual.dashboard||{}),periodoPadrao:document.getElementById("cfgDashPeriodo")?.value||"HOJE",insightsAtivos:document.getElementById("cfgDashInsights")?.checked!==false,cardsClicaveis:true},relatorios:{...configuracaoAtual.relatorios,formatoPadrao:document.getElementById("cfgRelFormato")?.value||"PDF",comparativoPeriodo:document.getElementById("cfgDashComparativo")?.checked!==false}},"cfgDashSalvar","Dashboard atualizado.");renderDashboard(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesOperacionais=async function(e){e?.preventDefault?.();try{const dias=[...document.querySelectorAll("[data-cfg-day]:checked")].map(i=>Number(i.value));const c=await savePatch({operacao:{...configuracaoAtual.operacao,diasTrabalho:dias,horarioInicio:document.getElementById("cfgOpInicio")?.value,horarioFim:document.getElementById("cfgOpFim")?.value},regrasOperacionais:{...configuracaoAtual.regrasOperacionais,vendaExigeCaixaAberto:document.getElementById("cfgOpCaixa")?.checked===true,vendaExigeCadastroCompleto:document.getElementById("cfgOpCadastro")?.checked===true,vendaExigeClienteSemVendaAtiva:document.getElementById("cfgOpSaldo")?.checked===true}},"cfgOpSalvar","Operação e vendas atualizadas.");renderOperacional(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesClientes=async function(e){e?.preventDefault?.();try{const c=await savePatch({clientes:{...configuracaoAtual.clientes,status:collectStatus("cfgStatusClientes"),atraso:{amareloDias:document.getElementById("cfgCliAmarelo")?.value,laranjaDias:document.getElementById("cfgCliLaranja")?.value,vermelhoDias:document.getElementById("cfgCliVermelho")?.value,inadimplenteDias:document.getElementById("cfgCliInad")?.value},duplicidade:{cadastro:document.getElementById("cfgCliDupCadastro")?.value,venda:document.getElementById("cfgCliDupVenda")?.value},vendaComSaldoAtivo:{permitirAnalise:document.getElementById("cfgCliSaldoAnalise")?.checked===true},inadimplenciaRecuperacao:{ativo:document.getElementById("cfgCliRecAtiva")?.checked===true,penalidadeScore:document.getElementById("cfgCliRecPontos")?.value,bloqueioDias:document.getElementById("cfgCliRecDias")?.value,permitirAutorizacao:document.getElementById("cfgCliRecAutoriza")?.checked===true},score:{...configuracaoAtual.clientes.score,ativo:document.getElementById("cfgCliScore")?.checked!==false}}},"cfgCliSalvar","Clientes atualizados.");renderClientes(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesLeads=async function(e){e?.preventDefault?.();try{const c=await savePatch({leads:{...configuracaoAtual.leads,status:collectStatus("cfgStatusLeads"),abrirNovoMudaParaAtendimento:document.getElementById("cfgLeadAuto")?.checked!==false},regrasOperacionais:{...configuracaoAtual.regrasOperacionais,leadPermiteCriacao:document.getElementById("cfgLeadCriar")?.checked!==false}},"cfgLeadSalvar","Leads atualizados.");renderLeads(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesFinanceiras=async function(e){e?.preventDefault?.();try{const c=await savePatch({financeiro:{...configuracaoAtual.financeiro,proximoVencimentoDias:document.getElementById("cfgFinNear")?.value,centroCustoAtivo:document.getElementById("cfgFinCentro")?.checked===true,comprovantePagamentoObrigatorio:document.getElementById("cfgFinComp")?.checked===true,baixaRetroativaExigeAprovacao:document.getElementById("cfgFinRetro")?.checked===true,categoriaADefinirAtiva:document.getElementById("cfgFinDefinir")?.checked!==false,formasPagamento:collectPayments(),orcamento:{...configuracaoAtual.financeiro.orcamento,ativo:document.getElementById("cfgFinBudget")?.checked===true,alertaPercentual1:document.getElementById("cfgFinBudget1")?.value,alertaPercentual2:document.getElementById("cfgFinBudget2")?.value,bloquearAoUltrapassar:false}}},"cfgFinSalvar","Financeiro atualizado.");renderFinanceiro(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesChat=async function(e){e?.preventDefault?.();try{const c=await savePatch({chat:{...configuracaoAtual.chat,historicoTemporarioHorasPadrao:document.getElementById("cfgChatHours")?.value,modoExclusao:document.getElementById("cfgChatDelete")?.value,separarDoSinoGeral:document.getElementById("cfgChatSeparate")?.checked!==false,marcarConversaLidaAoAbrir:document.getElementById("cfgChatRead")?.checked!==false}},"cfgChatSalvar","Chat atualizado.");renderChat(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesNotificacoes=async function(e){e?.preventDefault?.();try{const c=await savePatch({notificacoes:{...configuracaoAtual.notificacoes,retencaoLixeiraDias:document.getElementById("cfgNotifTrash")?.value,somPadraoAtivo:document.getElementById("cfgNotifSound")?.checked!==false,fecharAoClicarFora:document.getElementById("cfgNotifOutside")?.checked!==false,usuarioEscolheTipos:false},financeiro:{...configuracaoAtual.financeiro,notificacoes:{...configuracaoAtual.financeiro.notificacoes,proximoVencimentoCriador:document.getElementById("cfgNotifNearCreator")?.checked!==false,proximoVencimentoResponsavel:document.getElementById("cfgNotifNearResp")?.checked!==false,venceHojeGerencia:document.getElementById("cfgNotifTodayMgmt")?.checked!==false}}},"cfgNotifSalvar","Notificações atualizadas.");renderNotifications(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  global.salvarConfiguracoesSeguranca=async function(e){e?.preventDefault?.();try{const c=await savePatch({seguranca:{...configuracaoAtual.seguranca,sessaoInatividadeMinutos:30,maxTentativasLogin:document.getElementById("cfgSecTries")?.value,sessaoUnica:document.getElementById("cfgSecSingle")?.checked!==false,recuperacaoSenhaViaSuperior:true,trocaSenhaEncerraSessoes:true},operacao:{...configuracaoAtual.operacao,sessaoMinutos:30}},"cfgSecSalvar","Segurança atualizada.");renderSecurity(c);}catch(err){console.error(err);avisar(err.message||"Não foi possível salvar.");}};
  // Compatibilidade com chamadas anteriores do módulo.
  global.salvarConfiguracoesRelatorios=global.salvarConfiguracoesDashboard;

  function renderAll(c){renderEmpresa(c);renderDashboard(c);renderOperacional(c);renderClientes(c);renderLeads(c);ensureMovementMarkup();renderFinanceiro(c);renderChat(c);renderNotifications(c);renderSecurity(c);renderIntegrations(c);}

  async function openTab(tab="empresa"){
    const aliases={catalogos:"movimentacoes",regras:"operacional",estrutura:"usuariosPermissoes",permissoes:"usuariosPermissoes",relatorios:"dashboard"};
    abaAtual=aliases[tab]||tab;if(!ABAS.some(([id])=>id===abaAtual))abaAtual="empresa";
    global.abrirModuloNavegacaoIntegro?.("configuracoes",null);installNav();showOnly(abaAtual);
    try{const c=await load();renderAll(c);showOnly(abaAtual);if(abaAtual==="movimentacoes")global.renderCategoriasMovimentacaoMasterLocal?.();if(abaAtual==="usuariosPermissoes")setTimeout(()=>global.IntegroUsuariosPermissoes?.abrir?.("usuarios"),0);}catch(err){console.error("[ÍNTEGRO Config V27.2]",err);const box=document.getElementById(BOXES[abaAtual]);if(box)box.innerHTML=`<div class="config-note"><span class="material-symbols-rounded">error</span><div><strong>Configurações indisponíveis</strong><p>${esc(err.message||"Tente novamente.")}</p></div></div>`;}
  }

  global.abrirPaginaConfiguracaoIntegro=openTab;
  global.abrirEstruturaConfiguracao=function(modulo){global.IntegroUsuariosPermissoes?.abrir?.(["usuarios","equipes","cargos"].includes(modulo)?modulo:"usuarios");};
  const abrirAnterior=global.abrirAbaConfiguracoes;
  global.abrirAbaConfiguracoes=function(aba){const aliases={catalogos:"movimentacoes",regras:"operacional",estrutura:"usuariosPermissoes",permissoes:"usuariosPermissoes",relatorios:"dashboard"};const next=aba==="integracoes"?"empresa":(aliases[aba]||aba);if(ABAS.some(([id])=>id===next)){abaAtual=next;installNav();showOnly(next);if(next==="movimentacoes")global.renderCategoriasMovimentacaoMasterLocal?.();return;}if(typeof abrirAnterior==="function")return abrirAnterior(aba);};
  global.renderConfiguracoesMasterLocal=async function(){installNav();try{const c=await load();renderAll(c);showOnly(abaAtual);}catch(err){console.error(err);}};

  function init(){ensureBoxes();installNav();document.querySelector('#sidebar > .menu-item[data-modulo="configuracoes"]')?.addEventListener("click",()=>setTimeout(()=>global.renderConfiguracoesMasterLocal?.(),0),true);if(document.getElementById("configuracoes")?.classList.contains("active"))global.renderConfiguracoesMasterLocal?.();}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
  document.addEventListener("usuario-validado",()=>setTimeout(init,0));
})(window);
