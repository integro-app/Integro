(function (global) {
  "use strict";

  const text = value => String(value ?? "").trim();

  function closeCenter() {
    try { global.IntegroNotificationCenter?.close?.(); } catch (_) {}
  }

  function activateScreen(screen) {
    if (!screen) return;
    const menu = document.querySelector(`[data-modulo="${screen}"]`);
    if (typeof global.IntegroNavegacaoUnificada?.abrirPorId === "function") {
      global.IntegroNavegacaoUnificada.abrirPorId(screen, menu || null);
      return;
    }
    if (typeof global.trocarTela === "function") global.trocarTela(screen, menu || null);
    else if (typeof global.abrirTela === "function") global.abrirTela(screen);
  }

  async function openLead(notification, route) {
    const aba = route.aba === "carteira" || route.aba === "clientes" ? "carteira" : "leads";
    const indicacaoId = text(route.indicacaoId || notification.indicacaoId ||
      (text(notification.origemTipo).toUpperCase() === "INDICACAO" ? notification.origemId : ""));
    // A indicação, e não o cadastro do cliente, é a origem da notificação.
    // Esse caminho carrega a fila atual, verifica titularidade e abre o
    // atendimento correto sem alteração de status ao simplesmente abrir.
    const usuario=global.State?.getUsuario?.()||global.usuarioLogado||{};
    const perfil=text(global.IntegroAcesso?.acessoUsuario?.(usuario)?.perfil||usuario.cargoChave||usuario.tipoUsuario).toLowerCase();
    if(indicacaoId&&["master_local","gerente","supervisor"].includes(perfil)&&typeof global.abrirDetalheIndicacaoMasterLocal==="function"){
      activateScreen("indicacoes");
      await global.carregarIndicacoesMasterLocal?.();
      await global.abrirDetalheIndicacaoMasterLocal(indicacaoId);
      return true;
    }
    if(indicacaoId&&perfil==="captador"&&typeof global.IntegroCaptadorUnificado?.openDetailById==="function"){
      activateScreen("captacao");return await global.IntegroCaptadorUnificado.openDetailById(indicacaoId);
    }
    if (aba === "leads" && indicacaoId && (!perfil||perfil==="vendedor") && typeof global.abrirLeadsRecebidosVendedor === "function") {
      return (await global.abrirLeadsRecebidosVendedor(indicacaoId)) === true;
    }
    activateScreen("clientes");
    const loader = global.IntegroPerfisUnificados?.carregarClientesPorPerfil;
    if (typeof loader === "function") {
      const lista = await loader();
      if (Array.isArray(lista)) global.State?.setClientes?.(lista);
    }
    global.trocarAbaClientesVendedor?.(aba);
    // Nunca usar indicacaoId como se fosse um clienteOperacionalId.
    const entityId = text(notification.clienteOperacionalId || notification.clienteId || route.entidadeId);
    if (!entityId || typeof global.abrirDrawerClienteVendedor !== "function") return false;
    const resultado = await global.abrirDrawerClienteVendedor(entityId);
    return resultado !== false;
  }

  async function openMovement(notification, route) {
    activateScreen("movimentacoes");
    const entityId = text(route.entidadeId || notification.movimentacaoId || notification.solicitacaoId || notification.origemId);
    if (!entityId) return;
    setTimeout(() => {
      try { global.abrirMovimentacaoPorId?.(entityId); } catch (_) {}
      try { global.destacarMovimentacaoVendedor?.(entityId); } catch (_) {}
    }, 120);
  }

  async function openEnterpriseFinance(notification, route) {
    const user=global.usuarioLogado||global.State?.getUsuario?.()||{};
    if (text(user.tipoUsuario||user.cargoChave).toLowerCase()!=="master_local" && (user.usarPermissoesPersonalizadas===true?user.permissoesUsuario:user.permissoes)?.controleFinanceiro?.ver!==true) return false;
    global.__integroFinanceiroModo = "empresarial";
    activateScreen('financeiro');
    const entityId = text(route.entidadeId || notification.contaFinanceiraId || notification.entidadeId || notification.origemId);
    if (!entityId) return;
    try{const ui=global.IntegroControleFinanceiroUI;if(route.aba==='aprovacoes'){await ui?.openTab?.('aprovacoes');return;}await ui?.refreshAccount?.(entityId);global.IntegroControleFinanceiroUI?.openDetail?.(entityId);}catch(error){global.IntegroModuloUtils?.notify?.(error.message||'Conta não encontrada ou sem acesso.','err');}
  }
  async function openClient(notification,route){
    const id=text(route.entidadeId||notification.clienteOperacionalId||notification.clienteId);
    if(!id)return false;
    const tenant=text(global.State?.getTenantId?.()||global.State?.getUsuario?.()?.clientePlataformaId);
    if(!tenant)return false;
    activateScreen('clientes');
    try{
      let client=(global.State?.getClientes?.()||[])
        .find(c=>[c.id,c.clienteId,c.clienteOperacionalId,c.clienteLegadoId].map(text).includes(id));
      if(!client){
        const database=global.db||global.firebase?.firestore?.();
        if(!database)throw new Error('Consulta de clientes indisponível.');
        const snap=await database.collection('clientes_operacionais').doc(id).get({source:'server'});
        if(snap.exists)client={...snap.data(),id:snap.id};
      }
      if(!client||text(client.clientePlataformaId||client.tenantId||client.empresaId)!==tenant)
        throw new Error('Cliente não encontrado ou fora do seu escopo.');
      if(typeof global.IntegroCliente360?.open!=="function")
        throw new Error('Tela de detalhes do cliente indisponível.');
      // Não considerar a notificação aberta antes de o drawer concluir sua ação.
      const abriu=await global.IntegroCliente360.open(client);
      return abriu!==false;
    }catch(error){
      global.IntegroModuloUtils?.notify?.(error.message||'Não foi possível abrir o cliente.','err');
      return false;
    }
  }

  async function open(notification = {}) {
    const route = notification.rota || {};
    const screen = text(route.tela || notification.origemTela || "").toLowerCase();
    const type = text(notification.entidadeTipo || notification.origemTipo || notification.tipo).toUpperCase();
    closeCenter();
    const action=text(route.acao).toUpperCase(),entityId=text(route.entidadeId||notification.entidadeId||notification.solicitacaoId||notification.origemId);
    if (type==="RECUPERACAO_CREDITO" && action==="ABRIR_CASO_RECUPERACAO") {
      try {
        return (await global.IntegroRecuperacaoCredito?.abrirDaNotificacao?.(entityId,route.aba))===true;
      } catch (_) {
        global.IntegroModuloUtils?.notify?.("Não foi possível abrir este caso de Recuperação de Crédito.","err");
        return false;
      }
    }
    if(type==='SOLICITACAO_VENDA'){
      const central=global.IntegroCentralGestao;
      if(!entityId||typeof central?.openRequest!=='function')return false;
      activateScreen('dashboard');
      if(central.render?.()!==true)return false;
      return (await central.openRequest(entityId))===true;
    }
    if(action==='APROVACOES'||type==='SOLICITACAO_TRANSFERENCIA'){
      activateScreen('dashboard');global.IntegroCentralGestao?.render?.();
      if(entityId&&global.IntegroCentralGestao?.openRequest)await global.IntegroCentralGestao.openRequest(entityId);else global.IntegroCentralGestao?.openView?.('approvals');return true;
    }
    if(type.includes('CAIXA')&&entityId){activateScreen('movimentacoes');const ui=global.IntegroFinanceiroUnificado;if(ui?.openBox)await ui.openBox(entityId);else global.abrirDetalheCaixaDrawer?.(entityId);return true;}
    if(text(route.acao).toUpperCase()==='CLIENTE_360'||type==='CLIENTE'||type==='CARTEIRA'){return openClient(notification,route);}

    if (screen === "clientes" || screen === "indicacoes" || type.includes("LEAD") || type === "INDICACAO") {
      return openLead(notification, route);
    }
    if (screen === "movimentacoes" || type.includes("MOVIMENT") || type.includes("INGRESSO")) {
      await openMovement(notification, route);
      return true;
    }
    if (screen === "financeiro" && (type.includes("CONTA_FINANCEIRA") || type.includes("SOLICITACAO_FINANCEIRA") || type.includes("CONTROLE_FINANCEIRO") || text(route.modulo).toUpperCase() === "CONTROLE_FINANCEIRO")) {
      return (await openEnterpriseFinance(notification, route))!==false;
    }
    if (screen==="financeiro") return (await openEnterpriseFinance(notification,route))!==false;
    if (screen) {
      activateScreen(screen);
      return true;
    }
    return false;
  }

  global.IntegroNotificationRouter = Object.freeze({ open, openEnterpriseFinance,openClient });
})(window);
