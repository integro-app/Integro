(function (global) {
  "use strict";
  if (global.IntegroV27FinanceWorkflows) return;

  const text = value => String(value ?? "").trim();
  const user = () => global.usuarioLogado || global.currentUserData || global.State?.getUsuario?.() || {};
  const tenant = () => text(global.State?.getTenantId?.() || user().clientePlataformaId || user().tenantId);
  const profile = () => text(global.IntegroAcesso?.acessoUsuario?.(user())?.perfil || user().tipoUsuario || user().cargoChave).toLowerCase();
  const functionsInstance = () => {
    if (typeof global.firebase?.functions !== "function") return null;
    return typeof global.firebase.app === "function" && typeof global.firebase.app().functions === "function" ? global.firebase.app().functions("southamerica-east1") : null;
  };
  async function call(name, payload) {
    const instance = functionsInstance();
    if (!instance) throw new Error("Backend seguro do Controle Financeiro indisponível.");
    return (await instance.httpsCallable(name)(payload || {}))?.data || {};
  }
  function action(key,legacy=false){const u=user(),m=(u.usarPermissoesPersonalizadas===true?u.permissoesUsuario:u.permissoes)?.controleFinanceiro||{};return profile()==="master_local"||(m.ver===true&&(m[key]===true||(u.usarPermissoesPersonalizadas!==true&&!Object.prototype.hasOwnProperty.call(m,key)&&legacy)));}
  function canApprove(){return action("aprovar",["gerente","supervisor_financeiro"].includes(profile())||user().responsavelFinanceiro===true);}
  function canReverse(){return ["master_local","gerente"].includes(profile())&&action("estornar",true);}
  function canExport(){return action("exportar",profile()==="gerente"||user().responsavelFinanceiro===true);}
  async function listarResponsaveis(){return call("solicitarAtribuicaoFinanceiraV27",{__integroRota:"LISTAR_RESPONSAVEIS_FINANCEIRO_V27"}); }

  async function solicitarAtribuicao(contaId, responsavelAuthUid, responsavelNome) {
    return call("solicitarAtribuicaoFinanceiraV27", { contaId:text(contaId), responsavelAuthUid:text(responsavelAuthUid), responsavelNome:text(responsavelNome) });
  }
  // A sessão principal usa um claim por login. A verificação por senha ocorre
  // em uma instância temporária separada, sem substituir a sessão do painel.
  async function confirmarSenha(password){
    const sdk=global.firebase,primary=sdk?.auth?.().currentUser,uid=primary?.uid,scope=tenant();
    if(!uid||!primary.email||!scope||typeof password!=="string"||!password)throw new Error("Informe a senha do usuário atual.");
    let temporary;
    try{
      temporary=sdk.initializeApp(sdk.app().options,"cfe-confirmacao-"+Date.now()+"-"+Math.random().toString(36).slice(2));
      const auth=temporary.auth();
      await auth.setPersistence(sdk.auth.Auth.Persistence.NONE);
      const result=await auth.signInWithEmailAndPassword(primary.email,password);
      if(result.user?.uid!==uid||sdk.auth().currentUser?.uid!==uid||tenant()!==scope)throw new Error("Sessão alterada. Reabra o lançamento.");
      const token=await result.user.getIdToken(true);
      if(sdk.auth().currentUser?.uid!==uid||tenant()!==scope)throw new Error("Sessão alterada. Reabra o lançamento.");
      return token;
    }catch(e){
      if(e?.code==="auth/wrong-password"||e?.code==="auth/invalid-credential"||e?.code==="auth/invalid-login-credentials")throw new Error("Senha incorreta.");
      throw new Error("Não foi possível confirmar a senha. Confira a sessão e tente novamente.");
    }finally{password="";if(temporary){try{await temporary.auth().signOut();}catch(_){}try{await temporary.delete();}catch(_){}}}
  }
  async function solicitarAlteracao(contaId, patch, tipo="EDICAO", motivo="",confirmation={}){
    return call("solicitarAlteracaoFinanceiraV27",{contaId:text(contaId),patch:patch||{},tipo:text(tipo).toUpperCase(),motivo:text(motivo),confirmacaoToken:confirmation.token||"",operacaoId:confirmation.operacaoId||""});
  }
  async function editarLote(contaId,lote,confirmation={}){
    return call("solicitarAlteracaoFinanceiraV27",{contaId:text(contaId),tipo:"EDICAO_LOTE",...lote,confirmacaoToken:confirmation.token||"",operacaoId:confirmation.operacaoId||""});
  }
  async function decidir(solicitacaoId, decisao, motivo="",confirmation={}){
    return call("decidirSolicitacaoFinanceiraV27",{solicitacaoId:text(solicitacaoId),decisao:text(decisao).toUpperCase(),motivo:text(motivo),confirmacaoToken:confirmation.token||""});
  }
  async function estornarPagamento(pagamentoId, motivo) {
    if (!canReverse()) throw new Error("Somente Gerente ou Master Local pode estornar pagamento.");
    return call("estornarPagamentoFinanceiroEmpresarialV27", { pagamentoId:text(pagamentoId), motivo:text(motivo) });
  }

  global.IntegroV27FinanceWorkflows = Object.freeze({ tenant, profile, canApprove, canReverse, canExport, listarResponsaveis, solicitarAtribuicao, confirmarSenha, solicitarAlteracao, editarLote, decidir, estornarPagamento });
})(window);
