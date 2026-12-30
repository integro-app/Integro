"use strict";
const { exigirEmpresaOperacional } = require("./company-access");
const core = require("./financial-core");
const { FieldValue } = require("firebase-admin/firestore");

// Regra opt-in: usa o relógio do servidor em São Paulo, nunca a hora enviada
// pelo navegador. Não altera fechamento, reabertura ou devolução idempotente.
function janelaAberturaPermitida(config={},day,now=new Date()){
  const op=config.operacao||{};
  if(op.restringirHorarioAbertura!==true)return true;
  const fmt=new Intl.DateTimeFormat("fr-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
  const real=fmt.format(now);
  if(day!==real)return true; // abertura retroativa autorizada segue regras próprias
  const hour=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
  const valid=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v||"");
  if(!valid(op.horarioInicio)||!valid(op.horarioFim)||op.horarioInicio>=op.horarioFim||!Array.isArray(op.diasTrabalho)||!op.diasTrabalho.length||op.diasTrabalho.some(x=>!Number.isInteger(x)||x<0||x>6))return false;
  const weekday=new Date(real+"T12:00:00Z").getUTCDay();
  return op.diasTrabalho.includes(weekday)&&hour>=op.horarioInicio&&hour<op.horarioFim;
}

function criarCicloCaixa({ db, functions }) {
  const fail = (code, message) => { throw new functions.https.HttpsError(code, message); };
  const id = value => { const result = core.texto(value); if (!result || result.includes("/")) fail("invalid-argument", "Identificador inválido."); return result; };
  const date = value => {
    const result = core.texto(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(Date.parse(result + "T12:00:00Z")) || new Date(result + "T12:00:00Z").toISOString().slice(0,10) !== result || result > core.hojeSP()) fail("invalid-argument", "Escolha uma data válida, até hoje.");
    return result;
  };
  async function actor(context, reader = { get: ref => ref.get() }) {
    if (!context?.auth?.uid) fail("unauthenticated", "Sessão não autenticada.");
    const uid = id(context.auth.uid);
    const snap = await reader.get(db.collection("usuarios").doc(uid));
    let user = snap.exists ? snap.data() : null;
    // Compatível com o login V27: aceita um único cadastro legado vinculado
    // ao authUid. Duplicidade nunca concede acesso nem altera vínculos.
    if (!snap.exists) {
      const legacy = await reader.get(db.collection("usuarios").where("authUid","==",uid).limit(2));
      if (legacy.docs.length > 1) fail("failed-precondition", "Identidade de usuário ambígua; regularize o cadastro.");
      if (legacy.docs.length === 1) user = legacy.docs[0].data();
    }
    if (!user || user.authUid !== uid || user.excluido === true || user.ativo === false || user.acessoLiberado !== true || ["INATIVO","BLOQUEADO","SUSPENSO"].includes(core.normalizarStatus(user.status))) fail("permission-denied", "Sessão sem acesso operacional.");
    const role = roleOf(user);
    if (!role) fail("permission-denied", "Perfil sem permissão para gerir caixa.");
    const tenant = id(user.clientePlataformaId);
    const companyReader = { collection: name => ({ doc: key => ({ get: () => reader.get(db.collection(name).doc(key)) }) }) };
    await exigirEmpresaOperacional({ db: companyReader, functions, usuario: user, tenantId: tenant });
    return { uid, user, role, tenant };
  }
  function roleOf(user) {
    return [user.cargoChave,user.tipoUsuario,user.perfil,user.cargoNome,user.cargo].map(value => core.normalizarStatus(value).replace(/\s+/g,"_")).find(role => ["MASTER_LOCAL","GERENTE","SUPERVISOR","VENDEDOR","FINANCEIRO"].includes(role));
  }
  // Cadastro ativo sem conta Auth existente/habilitada não é vendedor apto a abrir caixa.
  function sellerProfileEligible(seller) {
    return roleOf(seller) === "VENDEDOR" && !!core.texto(seller.authUid) &&
      seller.acessoLiberado === true && seller.ativo !== false && seller.excluido !== true &&
      !["INATIVO","BLOQUEADO","SUSPENSO","EXCLUIDO","EXCLUIDA","CONVITE_PENDENTE"].includes(core.normalizarStatus(seller.status));
  }
  async function sellerAuthEligible(uid) {
    try {
      // O SDK Auth é necessário apenas na abertura; os testes unitários de
      // conferência/fechamento não instalam o pacote das Functions.
      const account = await require("firebase-admin/auth").getAuth().getUser(uid);
      return account.uid === uid && account.disabled !== true;
    } catch (error) {
      if (error?.code === "auth/user-not-found") return false;
      fail("unavailable", "Não foi possível conferir a conta de acesso do vendedor. Tente novamente.");
    }
  }
  async function sellerSnapshot(reader, sellerId) {
    const source = await reader.get(db.collection("usuarios").doc(sellerId));
    if (!source.exists || !source.data().authUid || source.data().authUid === source.id) return source;
    const canonical = await reader.get(db.collection("usuarios").doc(id(source.data().authUid)));
    if (!canonical.exists) return source; // vínculo legado exato preservado; não cria nem mescla usuários.
    if (canonical.data().authUid !== source.data().authUid || canonical.data().clientePlataformaId !== source.data().clientePlataformaId) fail("permission-denied", "Vínculo de vendedor conflitante. Regularize o cadastro.");
    return canonical;
  }
  function scope(actor, seller) {
    if (seller.clientePlataformaId !== actor.tenant) fail("permission-denied", "Vendedor de outra empresa.");
    if (actor.role === "VENDEDOR" && seller.authUid !== actor.uid) fail("permission-denied", "Caixa de outro vendedor.");
    if (actor.role === "SUPERVISOR") {
      const teams = [...(actor.user.equipeIds || []), ...(actor.user.equipesIds || []), actor.user.equipeId].filter(Boolean).map(String);
      if (!teams.includes(String(seller.equipeId))) fail("permission-denied", "Vendedor fora das equipes autorizadas.");
    }
  }
  async function boxes(transaction, actor, sellerId, authUid) {
    const ids = Array.isArray(sellerId) ? sellerId : [sellerId];
    const queries = ids.map(value => db.collection("caixas").where("clientePlataformaId","==",actor.tenant).where("vendedorId","==",value));
    if (authUid) queries.push(db.collection("caixas").where("clientePlataformaId","==",actor.tenant).where("vendedorAuthUid","==",authUid));
    const snapshots = await Promise.all(queries.map(query => transaction.get(query)));
    const union = new Map();
    for (const snap of snapshots) for (const doc of snap.docs) {
      const box = { ...doc.data(), id:doc.id };
      if (box.vendedorAuthUid && authUid && box.vendedorAuthUid !== authUid) fail("failed-precondition", "Histórico de caixa com proprietário conflitante.");
      union.set(doc.id, box);
    }
    return [...union.values()].filter(box => box.excluido !== true && core.normalizarStatus(box.status) !== "ANULADO_DUPLICIDADE").sort((a,b) => boxDay(b).localeCompare(boxDay(a)));
  }
  const boxDay = box => String(box.dataOperacional || box.dataCaixa || "").slice(0,10);
  const isOpen = box => ["ABERTO","REABERTO"].includes(core.normalizarStatus(box.status));
  async function teamHistory(reader, who, teamId, members) {
    // Preserve caixas legados sem equipeId, consultando apenas os membros da equipe.
    const teamQuery = db.collection("caixas").where("clientePlataformaId","==",who.tenant).where("equipeId","==",teamId);
    const [memberSnap, teamSnap] = await Promise.all([
      members || reader.get(db.collection("usuarios").where("clientePlataformaId","==",who.tenant).where("equipeId","==",teamId)),
      reader.get(teamQuery)
    ]);
    const legacy = await Promise.all(memberSnap.docs.map(member => reader.get(db.collection("caixas").where("clientePlataformaId","==",who.tenant).where("vendedorId","==",member.id))));
    const union = new Map();
    for (const snap of [teamSnap,...legacy]) for (const doc of snap.docs) union.set(doc.id,{...doc.data(),id:doc.id});
    // O documento duplicado é preservado para auditoria, mas não participa
    // de saldos herdados, idempotência, reabertura ou fechamento operacional.
    return [...union.values()].filter(box=>core.normalizarStatus(box.status)!=="ANULADO_DUPLICIDADE");
  }
  async function datasEquipe(data, context) {
    const who = await actor(context), teamId = id(data?.equipeId);
    if (who.role === "VENDEDOR") fail("permission-denied","Abertura por equipe exige responsável administrativo.");
    exigirPermissao(who,"abrir");
    scope(who,{clientePlataformaId:who.tenant,equipeId:teamId});
    const equipeSnap=await db.collection("equipes").doc(teamId).get();
    if(equipeSnap.exists) {
      const unidade=equipeSnap.data();
      if(unidade.clientePlataformaId!==who.tenant) fail("permission-denied","Equipe fora da empresa.");
      if(unidade.ativo===false || ["INATIVA","INATIVO","BLOQUEADA","BLOQUEADO","SUSPENSA"].includes(core.normalizarStatus(unidade.status)))
        fail("failed-precondition","Equipe inativa não pode iniciar jornada de caixa.");
    }
    const members = await db.collection("usuarios").where("clientePlataformaId","==",who.tenant).where("equipeId","==",teamId).get();
    const resolved = await Promise.all(members.docs.map(doc => sellerSnapshot({get:ref=>ref.get()},doc.id)));
    const identities = new Map();
    for (const doc of resolved) {
      const uid = doc.data()?.authUid;
      if (!uid) continue;
      if (identities.has(uid) && identities.get(uid).id !== doc.id) fail("failed-precondition", "Cadastros de vendedor ambíguos. Regularize a identidade.");
      identities.set(uid,doc);
    }
    const candidates = [...identities.values()].filter(doc => {
      const seller = doc.data();
      return String(seller.equipeId) === teamId && sellerProfileEligible(seller);
    });
    const sellers = [], semContaAtiva = [];
    // Consultas limitadas em pequenos lotes para não sobrecarregar Auth em equipes grandes.
    for (let offset=0; offset<candidates.length; offset+=10) {
      const group=candidates.slice(offset,offset+10);
      const checked=await Promise.all(group.map(doc=>sellerAuthEligible(doc.data().authUid)));
      group.forEach((doc,i)=>{
        const item={id:doc.id,nome:doc.data().nome || doc.data().nomeCompleto || doc.data().email || doc.id};
        (checked[i]?sellers:semContaAtiva).push(item);
      });
    }
    if (!sellers.length) fail("failed-precondition","A equipe não possui vendedores com acesso ativo.");
    const [history,control] = await Promise.all([
      teamHistory({get:ref=>ref.get()},who,teamId,members),
      db.collection("controle_caixas").doc(who.tenant + "_equipe_" + teamId).get()
    ]);
    const latest = [control.exists ? control.data().dataOperacional : "",...history.map(boxDay)].filter(Boolean).sort().pop() || "";
    const open = history.filter(box => box.excluido !== true && isOpen(box));
    const sellerUids = new Map([...identities.values()].map(doc => [doc.id,doc.data().authUid]));
    const memberUids = new Map(members.docs.map(doc => [doc.id,doc.data().authUid]));
    const pending = sellers.filter(seller => !history.some(box => (box.vendedorAuthUid || memberUids.get(box.vendedorId) || box.vendedorId) === sellerUids.get(seller.id) && boxDay(box) === latest));
    const continuation = latest && open.length && open.every(box => boxDay(box) === latest) && pending.length ? latest : "";
    return {hoje:core.hojeSP(),ultimaData:latest,temCaixaAberto:open.length > 0,dataParaConcluir:continuation,vendedores:sellers,vendedoresSemContaAtiva:semContaAtiva,pendentes:pending.map(seller=>seller.id)};
  }
  function exigirPermissao(who, action) {
    if(who.role==="FINANCEIRO") {
      // Abertura e fechamento integram a rotina financeira. Reabertura continua
      // excepcional e exige autorização explícita e justificativa.
      if(!["abrir","fechar","reabrir"].includes(action))
        fail("permission-denied","Operação de caixa não permitida ao Financeiro.");
      if(action==="reabrir") {
        const grant=[who.user.permissoesCargo,who.user.permissoes,who.user.permissoesUsuario]
          .filter(Boolean).some(p=>p.caixas?.podeReabrirCaixa===true || p.financeiro?.podeReabrirCaixa===true);
        if(!grant) fail("permission-denied","Reabertura exige autorização específica do Financeiro.");
      }
    }
    for (const permissions of [who.user.permissoesCargo,who.user.permissoes,who.user.permissoesUsuario].filter(Boolean)) {
      const box=permissions.caixas;
      if (box===false || permissions["caixas."+action]===false || box?.ver===false || box?.[action]===false ||
        (action==="reabrir"&&(box?.podeReabrirCaixa===false || permissions.financeiro?.podeReabrirCaixa===false)) || (action==="fechar"&&box?.podeFecharCaixa===false)) fail("permission-denied","Permissão de caixa revogada.");
    }
  }
  // O fechamento confirmado é a fonte canônica da carteira, não a projeção
  // dos caixas. Projeções antigas podem ter permanecido com zero após fechar.
  async function carteiraFechamentoAnterior(reader, tenant, previous) {
    const ref=db.collection("fechamentos_caixa").doc(id(previous.fechamentoId || "fechamento_"+previous.id));
    const snap=await reader.get(ref);
    if(!snap.exists) {
      // Compatibilidade limitada a históricos legados sem fechamento oficial.
      // Se o caixa aponta para um fechamento, a ausência é impeditiva.
      if(previous.fechamentoId) fail("failed-precondition","Fechamento anterior não encontrado. Regularize a carteira antes da abertura.");
      const value=previous.carteiraFinalCentavos ?? (typeof previous.carteiraFinal==="number" ? Math.round(previous.carteiraFinal*100) : null);
      if(!Number.isSafeInteger(value)||value<0) fail("failed-precondition","Carteira anterior sem valor confirmado.");
      return value;
    }
    const closure=snap.data(), audit=closure.snapshotAuditoria;
    const owner=previous.vendedorAuthUid || previous.vendedorId;
    const closureOwner=closure.vendedorAuthUid || closure.vendedorId;
    const value=closure.carteiraFinalCentavos ?? audit?.carteiraFinalCentavos;
    if(closure.clientePlataformaId!==tenant || closure.caixaId!==previous.id ||
      !owner || closureOwner!==owner || boxDay(closure)!==boxDay(previous) ||
      !["FECHADO","DIVERGENTE"].includes(core.normalizarStatus(closure.statusFechamento||closure.status)) ||
      closure.reaberto===true || !Number.isSafeInteger(value) || value<0 ||
      (audit?.carteiraFinalCentavos!=null && audit.carteiraFinalCentavos!==value))
      fail("failed-precondition","Fechamento anterior com carteira ou vínculo inconsistente. Regularize antes de continuar.");
    return value;
  }
  async function abrir(data, context) {
    const who = await actor(context), input = data?.entrada || data || {};
    exigirPermissao(who, "abrir");
    const requestedSellerId = id(input.vendedorId || input.vendedor?.id), day = date(input.dataOperacional || core.hojeSP());
    const retro = day < core.hojeSP();
    if (retro && who.role === "VENDEDOR") fail("permission-denied", "Somente Master, gerente ou supervisor podem abrir caixa retroativo.");
    const reason = core.texto(input.motivoRetroativo || input.observacao);
    if (retro && !reason) fail("invalid-argument", "Informe o motivo da abertura retroativa.");
    return db.runTransaction(async transaction => {
      const current = await actor(context, transaction);
      if (current.tenant !== who.tenant || current.role !== who.role) fail("permission-denied", "Acesso alterado; tente novamente.");
      who.user = current.user;
      exigirPermissao(who, "abrir");
      const sellerSnap = await sellerSnapshot(transaction,requestedSellerId);
      if (!sellerSnap.exists) fail("not-found","Vendedor não encontrado.");
      const sellerId = sellerSnap.id;
      const controlRef = db.collection("controle_caixas").doc(who.tenant + "_" + sellerSnap.data().authUid);
      await transaction.get(controlRef);
      const seller = sellerSnap.data(); scope(who,seller);
      if (seller.revisaoCaixaId && who.role==="VENDEDOR") fail("failed-precondition","Vendedor em revisão. Acesso somente para consulta.");
      if (!sellerProfileEligible(seller) || !await sellerAuthEligible(seller.authUid))
        fail("failed-precondition","Vendedor sem acesso ativo. Confira o cadastro e a conta de acesso antes de abrir caixa.");
      const linked = await transaction.get(db.collection("usuarios").where("clientePlataformaId","==",who.tenant).where("authUid","==",seller.authUid).limit(3));
      if (linked.docs.length >= 3) fail("failed-precondition","Cadastros de vendedor exigem revisão de identidade.");
      const sellerIds = new Set([sellerId,requestedSellerId,...linked.docs.map(doc => doc.id)]);
      const teamId = seller.equipeId ? id(seller.equipeId) : "";
      const equipeSolicitada=core.texto(input.equipeId);
      // Não desviar um movimento financeiro silenciosamente para a equipe
      // principal quando a operação foi solicitada por outra unidade.
      if(equipeSolicitada && equipeSolicitada!==teamId)
        fail("failed-precondition","Equipe solicitada não corresponde à equipe operacional do vendedor. Regularize o vínculo antes de abrir caixa.");
      const teamControl = teamId ? db.collection("controle_caixas").doc(who.tenant + "_equipe_" + teamId) : null;
      if(teamId) {
        const unidade=await transaction.get(db.collection("equipes").doc(teamId));
        if(unidade.exists) {
          const equipe=unidade.data();
          if(equipe.clientePlataformaId!==who.tenant) fail("permission-denied","Equipe fora da empresa.");
          if(equipe.ativo===false || ["INATIVO","INATIVA","BLOQUEADO","BLOQUEADA","SUSPENSA"].includes(core.normalizarStatus(equipe.status)))
            fail("failed-precondition","Equipe inativa ou bloqueada não pode iniciar nova jornada de caixa.");
        }
      }
      let sellerHistory;
      if (teamControl) {
        const [control,teamBoxes] = await Promise.all([transaction.get(teamControl),teamHistory(transaction,who,teamId)]);
        sellerHistory = teamBoxes.filter(box => {
          if (box.excluido === true) return false;
          if (sellerIds.has(box.vendedorId) && box.vendedorAuthUid && box.vendedorAuthUid !== seller.authUid)
            fail("failed-precondition", "Caixa com identidade divergente para este vendedor. Regularize antes de abrir novo caixa.");
          return box.vendedorAuthUid ? box.vendedorAuthUid === seller.authUid : sellerIds.has(box.vendedorId);
        }).sort((a,b) => boxDay(b).localeCompare(boxDay(a)));
        const latest = [control.exists ? control.data().dataOperacional : "",...teamBoxes.map(boxDay)].filter(Boolean).sort().pop() || "";
        if (latest > day) fail("failed-precondition","Já existe caixa posterior na equipe. Os dias anteriores estão bloqueados.");
        // A abertura parcial é permitida SOMENTE enquanto a mesma jornada
        // da equipe permanece aberta. Depois do último fechamento, ninguém
        // pode criar um novo subcaixa nessa data; a próxima jornada é outro dia.
        if (latest === day && !teamBoxes.some(box=>box.excluido!==true && isOpen(box) && boxDay(box)===day))
          fail("failed-precondition","A jornada desta equipe já foi encerrada nessa data. Abra apenas no dia seguinte.");
        if (teamBoxes.some(box => (box.vendedorAuthUid ? box.vendedorAuthUid === seller.authUid : sellerIds.has(box.vendedorId)) && boxDay(box) === day && box.excluido === true)) fail("failed-precondition","Essa data já foi usada pelo vendedor e não pode ser criada novamente.");
        if (teamBoxes.some(box => box.excluido !== true && isOpen(box) && boxDay(box) !== day)) fail("failed-precondition","Feche os caixas abertos da equipe antes de abrir outro dia.");
      }
      // A consulta por identidade cruza todas as equipes do tenant. O histórico
      // da equipe sozinho pode deixar de fora um caixa legado sem equipeId ou
      // um caixa do mesmo UID vinculado incorretamente a outra equipe.
      const porIdentidade = await boxes(transaction,who,[...sellerIds],seller.authUid);
      const history = [...new Map([...(sellerHistory || []),...porIdentidade].map(box=>[box.id,box])).values()]
        .sort((a,b)=>boxDay(b).localeCompare(boxDay(a)));
      const open = history.filter(box => ["ABERTO","REABERTO"].includes(core.normalizarStatus(box.status)));
      if (open.length > 1) fail("failed-precondition","Existem múltiplos caixas abertos para o mesmo vendedor. Regularize os registros antes de nova abertura.");
      if (open.length === 1 && boxDay(open[0]) === day) {
        if (open[0].ativo === false)
          fail("failed-precondition","O caixa existente está ABERTO, mas inativo. Solicite regularização antes de entrar ou abrir caixa.");
        return { modo:"IDEMPOTENTE", caixaId:open[0].id, caixa:open[0] };
      }
      if (open.length) fail("failed-precondition","Feche o caixa aberto antes de abrir outro dia.");
      if (history.some(box => String(box.dataOperacional || box.dataCaixa) === day)) fail("failed-precondition","Já existe caixa nessa data. Apenas o mais recente pode ser reaberto.");
      // A escala da empresa foi configurada em Configurações > Dias de trabalho.
      // Não inventar bloqueio para empresas sem escala explícita; proteger a
      // abertura nova dentro da transação, sem invalidar caixas existentes.
      const companySnap=await transaction.get(db.collection("clientes_integro").doc(who.tenant));
      const company=companySnap.exists?companySnap.data():{};
      const escala=company?.configuracoesOperacionais?.diasTrabalho ?? company?.diasTrabalho;
      if(Array.isArray(escala)&&escala.length&&escala.every(d=>d!==null&&d!==""&&Number.isInteger(Number(d))&&Number(d)>=0&&Number(d)<=6)){
        const diaSemana=new Date(day+"T12:00:00Z").getUTCDay();
        if(!escala.map(Number).includes(diaSemana))
          fail("failed-precondition","A data selecionada não é um dia operacional configurado pela empresa. Revise os dias de trabalho antes de abrir um novo caixa.");
      }
      const configSnap=await transaction.get(db.collection("configuracoes_empresas").doc(who.tenant));
      if(configSnap.exists&&!janelaAberturaPermitida(configSnap.data(),day))fail("failed-precondition","A abertura de caixa está fora dos dias ou horários autorizados em Configurações > Operacional/Vendas.");
      const last = history[0];
      if (last && String(last.dataOperacional || last.dataCaixa) > day) fail("failed-precondition","Abra os caixas em ordem cronológica. Já existe caixa de data posterior.");
      if (last && !["FECHADO","FECHADA"].includes(core.normalizarStatus(last.status))) {
        if(core.normalizarStatus(last.status)!=="DIVERGENTE" || last.divergenciaAceita!==true) fail("failed-precondition","Regularize o último caixa antes de abrir outro.");
        const previousClosure=await transaction.get(db.collection("fechamentos_caixa").doc("fechamento_"+last.id));
        const treatment=previousClosure.exists?previousClosure.data().tratamentoDivergencia:null;
        if(!treatment?.tratamentoId) fail("failed-precondition","Aprovação da divergência não encontrada.");
        const approval=await transaction.get(db.collection("tratamentos_divergencia_caixa").doc(id(treatment.tratamentoId)));
        if(!approval.exists || approval.data().clientePlataformaId!==who.tenant || approval.data().caixaId!==last.id || approval.data().decisao!=="ACEITAR_DIVERGENCIA" || approval.data().statusTratamento!=="ACEITA" || previousClosure.data().divergenciaAceita!==true) fail("failed-precondition","Aprovação da divergência inválida.");
      }
      const initial = last ? (Number.isInteger(last.saldoAposMovimentacoesCentavos) ? last.saldoAposMovimentacoesCentavos : Number.isInteger(last.valorRealFechamentoCentavos) ? last.valorRealFechamentoCentavos : core.centavosDe(last,"saldoAtualCentavos",["valorRealFechamento","valorCalculadoFechamento","caixaFinal","saldoAtual","valorAtual"])) : core.inteiro(input.valorInicialCentavos ?? core.inteiro(Number(input.valorInicial || 0)*100));
      const wallet = last ? await carteiraFechamentoAnterior(transaction,who.tenant,last) : core.inteiro(input.carteiraInicialCentavos);
      // O saldo de um fechamento pode ser negativo e deve ser carregado sem
      // alterar o histórico. Valores manuais negativos continuam proibidos.
      if ((!last && initial < 0) || wallet < 0) fail("invalid-argument","Saldo inicial inválido.");
      const boxId = "caixa_" + who.tenant + "_" + sellerId + "_" + day;
      const payload = { clientePlataformaId:who.tenant,vendedorId:sellerId,vendedorAuthUid:seller.authUid,vendedorUid:seller.authUid,vendedorNome:seller.nome || seller.nomeCompleto || seller.email || "",equipeId:seller.equipeId || "",equipeNome:seller.equipeNome || input.equipeNome || "",dataOperacional:day,dataCaixa:day,dataAbertura:day,status:"ABERTO",ativo:true,excluido:false,saldoInicialCentavos:initial,saldoAtualCentavos:initial,valorInicial:initial/100,saldoInicial:initial/100,saldoAtual:initial/100,valorAtual:initial/100,caixaAtual:initial/100,carteiraInicialCentavos:wallet,carteiraFinalCentavos:wallet,carteiraInicial:wallet/100,carteiraFinal:wallet/100,ultimoCaixaFechadoId:last?.id || "",retroativo:retro,motivoRetroativo:retro ? reason : "",abertoPorUid:who.uid,abertoPorNome:who.user.nome || who.user.email || "",criadoEm:FieldValue.serverTimestamp(),abertoEm:FieldValue.serverTimestamp(),atualizadoEm:FieldValue.serverTimestamp() };
      transaction.set(db.collection("caixas").doc(boxId),payload);
      transaction.set(controlRef,{clientePlataformaId:who.tenant,vendedorId:sellerId,ultimoCaixaId:boxId,dataOperacional:day,atualizadoEm:FieldValue.serverTimestamp()});
      if (teamControl) transaction.set(teamControl,{clientePlataformaId:who.tenant,equipeId:teamId,dataOperacional:day,atualizadoEm:FieldValue.serverTimestamp()});
      transaction.set(db.collection("logs").doc(),{tipoAcao:retro ? "CAIXA_RETROATIVO_ABERTO" : "CAIXA_ABERTO",clientePlataformaId:who.tenant,caixaId:boxId,dataOperacional:day,motivo:reason,usuarioAuthUid:who.uid,criadoEm:FieldValue.serverTimestamp()});
      return {modo:"CRIACAO",caixaId:boxId,caixa:{id:boxId,...payload,criadoEm:core.hojeSP(),abertoEm:core.hojeSP(),atualizadoEm:core.hojeSP()}};
    });
  }
  async function reabrir(data,context) {
    const who = await actor(context), input = data?.entrada || data || {}, boxId = id(input.caixaId), reason = core.texto(input.motivo || input.justificativa);
    exigirPermissao(who, "reabrir");
    const reopeningKey=id(input.operacaoId);
    if (who.role === "VENDEDOR" || !reason) fail("permission-denied","Reabertura exige um responsável autorizado e motivo.");
    const ref = db.collection("caixas").doc(boxId);
    return db.runTransaction(async transaction => {
      const current = await actor(context, transaction);
      if (current.tenant !== who.tenant || current.role !== who.role) fail("permission-denied", "Acesso alterado; tente novamente.");
      who.user = current.user;
      exigirPermissao(who, "reabrir");
      const reopeningRef = db.collection("reaberturas_caixa").doc(reopeningKey ? "reabertura_"+require("node:crypto").createHash("sha256").update(who.tenant+":"+boxId+":"+reopeningKey).digest("hex") : require("node:crypto").randomUUID());
      const repeated = await transaction.get(reopeningRef);
      const snap = await transaction.get(ref);
      if (!snap.exists) fail("not-found","Caixa não encontrado.");
      const box = snap.data();
      if (box.clientePlataformaId !== who.tenant) fail("permission-denied","Caixa de outra empresa.");
      const sellerSnap = await transaction.get(db.collection("usuarios").doc(id(box.vendedorId)));
      if (!sellerSnap.exists) fail("not-found","Vendedor não encontrado."); scope(who,sellerSnap.data());
      if (repeated.exists) return {modo:"IDEMPOTENTE",caixaId:boxId,statusNovo:box.status,reaberturaId:reopeningRef.id};
      const sellerUid = box.vendedorAuthUid || sellerSnap.data().authUid;
      if (!sellerUid || (box.vendedorAuthUid && sellerSnap.data().authUid && box.vendedorAuthUid !== sellerSnap.data().authUid)) fail("failed-precondition","Identidade do caixa exige regularização.");
      const teamId = box.equipeId || sellerSnap.data().equipeId;
      if (teamId) {
        const unidadeSnap=await transaction.get(db.collection("equipes").doc(id(teamId)));
        if(unidadeSnap.exists) {
          const unidade=unidadeSnap.data();
          if(unidade.clientePlataformaId!==who.tenant)
            fail("permission-denied","Equipe fora da empresa.");
          if(unidade.ativo===false || ["INATIVA","INATIVO","BLOQUEADA","BLOQUEADO","SUSPENSA"].includes(core.normalizarStatus(unidade.status)))
            fail("failed-precondition","Reative a equipe antes de reabrir seu caixa.");
        }
        const teamBoxes = await teamHistory(transaction,who,String(teamId));
        const teamControl = await transaction.get(db.collection("controle_caixas").doc(who.tenant + "_equipe_" + id(teamId)));
        const latest = [teamControl.exists ? teamControl.data().dataOperacional : "",...teamBoxes.map(boxDay)].filter(Boolean).sort().pop() || "";
        if (latest > boxDay(box)) fail("failed-precondition","Já existe caixa posterior na equipe. Os dias anteriores estão bloqueados.");
      }
      const controlRef = db.collection("controle_caixas").doc(who.tenant + "_" + sellerUid);
      await transaction.get(controlRef);
      const history = await boxes(transaction,who,box.vendedorId,sellerUid);
      if (history[0]?.id !== boxId) fail("failed-precondition","Somente o caixa mais recente pode ser reaberto.");
      if (history.some(item => item.id !== boxId && ["ABERTO","REABERTO"].includes(core.normalizarStatus(item.status)))) fail("failed-precondition","Já existe outro caixa aberto.");
      if (["ABERTO","REABERTO"].includes(core.normalizarStatus(box.status))) return {modo:"JA_ABERTO",caixaId:boxId,statusNovo:box.status};
      if (!["FECHADO","FECHADA","DIVERGENTE"].includes(core.normalizarStatus(box.status))) fail("failed-precondition","Caixa não pode ser reaberto.");
      const closureRef = db.collection("fechamentos_caixa").doc("fechamento_" + boxId);
      const closure = await transaction.get(closureRef);
      if (!closure.exists) fail("failed-precondition","Fechamento não encontrado.");
      // As classificações NÃO PAGO criadas automaticamente no fechamento
      // gerencial só valem para aquele ciclo. Reabrir exige nova baixa real ou
      // nova decisão gerencial, sem apagar a trilha de auditoria anterior.
      const visitasDoCaixa = await transaction.get(db.collection("historicoCobrancas")
        .where("caixaId","==",boxId).limit(1001));
      if (visitasDoCaixa.docs.length > 1000)
        fail("resource-exhausted","Histórico de cobranças exige reabertura assistida.");
      const baixasGerenciaisAtivas = visitasDoCaixa.docs.filter(doc => {
        const visita = doc.data();
        return visita.clientePlataformaId === who.tenant &&
          visita.semBaixaGerencial === true &&
          (visita.geradoAutomaticamente === true || core.normalizarStatus(visita.origem) === "FECHAMENTO_GERENCIAL") &&
          visita.excluido !== true && visita.cancelado !== true && visita.estornado !== true &&
          !["CANCELADO","CANCELADA","ESTORNADO","ESTORNADA"].includes(core.normalizarStatus(visita.status));
      });
      if (baixasGerenciaisAtivas.length > 350)
        fail("resource-exhausted","Quantidade de baixas gerenciais exige reabertura assistida.");
      const authorName = who.user.nome || who.user.email || "";
      transaction.update(ref,{saldoAposMovimentacoesCentavos:FieldValue.delete(),status:"REABERTO",ativo:true,fechado:false,reaberto:true,ultimoStatusAnterior:box.status,ultimaReaberturaId:reopeningRef.id,reabertoPorUid:who.uid,reabertoPorNome:authorName,motivoReabertura:reason,reabertoEm:FieldValue.serverTimestamp(),atualizadoEm:FieldValue.serverTimestamp()});
      transaction.update(closureRef,{status:"REABERTO",reaberto:true,reaberturaId:reopeningRef.id,motivoReabertura:reason,reabertoPorId:who.uid,reabertoPorNome:authorName,totalReaberturas:core.inteiro(closure.data().totalReaberturas)+1,atualizadoEm:FieldValue.serverTimestamp()});
      for (const visita of baixasGerenciaisAtivas) {
        transaction.update(visita.ref,{
          status:"CANCELADO",cancelado:true,canceladoPorReabertura:true,
          reaberturaIdCancelamento:reopeningRef.id,canceladoPorAuthUid:who.uid,
          motivoCancelamento:"Reabertura: baixa administrativa não comprova visita neste ciclo.",
          canceladoEm:FieldValue.serverTimestamp(),atualizadoEm:FieldValue.serverTimestamp()
        });
      }
      transaction.set(reopeningRef,{caixaId:boxId,fechamentoId:closureRef.id,clientePlataformaId:who.tenant,vendedorId:box.vendedorId,motivo:reason,statusAnterior:box.status,statusNovo:"REABERTO",usuarioAuthUid:who.uid,reabertoPorId:who.uid,reabertoPorNome:authorName,snapshotAnterior:closure.data(),quantidadeBaixasGerenciaisInvalidadas:baixasGerenciaisAtivas.length,criadoEm:FieldValue.serverTimestamp()});
      transaction.set(db.collection("historico_estados_caixa").doc(),{caixaId:boxId,clientePlataformaId:who.tenant,statusAnterior:box.status,statusNovo:"REABERTO",motivo:reason,autorId:who.uid,autorNome:authorName,fechamentoId:closureRef.id,reaberturaId:reopeningRef.id,criadoEm:FieldValue.serverTimestamp()});
      transaction.set(db.collection("logs").doc(),{tipoAcao:"CAIXA_REABERTO",caixaId:boxId,clientePlataformaId:who.tenant,usuarioAuthUid:who.uid,motivo:reason,quantidadeBaixasGerenciaisInvalidadas:baixasGerenciaisAtivas.length,dataOperacional:box.dataOperacional,criadoEm:FieldValue.serverTimestamp()});
      transaction.set(controlRef,{clientePlataformaId:who.tenant,vendedorId:box.vendedorId,ultimoCaixaId:boxId,dataOperacional:box.dataOperacional,atualizadoEm:FieldValue.serverTimestamp()});
      return {modo:"REABERTURA",caixaId:boxId,statusNovo:"REABERTO",reaberturaId:reopeningRef.id};
    });
  }
  async function conferencia(transaction, who, boxId) {
    const snap=await transaction.get(db.collection("caixas").doc(boxId));
    if (!snap.exists) fail("not-found","Caixa não encontrado.");
    const box={...snap.data(),id:boxId};
    if(box.clientePlataformaId!==who.tenant) fail("permission-denied","Caixa de outra empresa.");
    const seller=await sellerSnapshot(transaction,id(box.vendedorId));
    if(!seller.exists) fail("failed-precondition","Vendedor do caixa não encontrado.");
    scope(who,seller.data());
    if (box.vendedorAuthUid && box.vendedorAuthUid!==seller.data().authUid) fail("failed-precondition","Identidade do caixa conflitante.");
    const uid=id(box.vendedorAuthUid || seller.data().authUid);
    // Corrige a base da conferência também para caixas já abertos antes do
    // reparo. Nenhum pagamento, caixa corrente ou fechamento histórico é editado.
    if(isOpen(box) && box.ultimoCaixaFechadoId) {
      const previousId=id(box.ultimoCaixaFechadoId);
      const previousSnap=await transaction.get(db.collection("caixas").doc(previousId));
      if(!previousSnap.exists) fail("failed-precondition","Caixa anterior não encontrado para conferência.");
      const previous={...previousSnap.data(),id:previousId};
      if(previous.clientePlataformaId!==who.tenant ||
        (previous.vendedorAuthUid ? previous.vendedorAuthUid!==uid : ![box.vendedorId,seller.id,uid].includes(previous.vendedorId)) ||
        boxDay(previous)>=boxDay(box) || !["FECHADO","FECHADA","DIVERGENTE"].includes(core.normalizarStatus(previous.status)) ||
        (core.normalizarStatus(previous.status)==="DIVERGENTE"&&previous.divergenciaAceita!==true))
        fail("failed-precondition","Caixa anterior inválido para conferência.");
      const wallet=await carteiraFechamentoAnterior(transaction,who.tenant,previous);
      box.carteiraInicialCentavos=wallet;
      box.carteiraInicial=wallet/100;
    }
    const query=async(collection,field,value)=>{
      const result=await transaction.get(db.collection(collection).where("clientePlataformaId","==",who.tenant).where(field,"==",value).limit(1001));
      if(result.docs.length>1000) fail("resource-exhausted","Volume do caixa exige conferência assistida; nenhum fechamento foi gravado.");
      return result.docs.map(doc=>({...doc.data(),id:doc.id}));
    };
    const linked=await transaction.get(db.collection("usuarios").where("clientePlataformaId","==",who.tenant).where("authUid","==",uid).limit(3));
    if(linked.docs.length>=3) fail("failed-precondition","Identidade do vendedor exige regularização.");
    const sellerIds=new Set([box.vendedorId,seller.id,uid,...linked.docs.map(d=>d.id)]);
    const {sales,clients}=await require("./box-portfolio").consultarCarteiraCaixa({
      transaction,db,tenant:who.tenant,uid,sellerIds:[...sellerIds],boxId,query,fail
    });
    // Uma venda originada NESTE caixa não pode apontar para outro vendedor.
    // Vendas de caixas antigos entram somente quando o cliente foi transferido
    // para a carteira atual, sem alterar a autoria ou o histórico financeiro.
    if(sales.some(s=>core.texto(s.caixaId || s.idCaixa)===boxId &&
      (s.vendedorAuthUid ? s.vendedorAuthUid!==uid : !sellerIds.has(s.vendedorId)) &&
      !(s.vendedorOriginalAuthUid===uid && s.transferidoParaAuthUid===s.vendedorAuthUid)))
      fail("failed-precondition","Venda do caixa com vínculo de vendedor inconsistente.");
    // Cada venda exigia uma consulta Firestore própria para parcelas. Em
    // carteiras grandes isso multiplicava RPCs e podia esgotar o tempo da
    // callable. Agrupa até 8 vendas (máximo operacional: 90 parcelas/venda)
    // sem abrir acesso entre tenants nem truncar registros silenciosamente.
    const saleIds=sales.map(s=>s.id);
    const installmentQueries=[];
    for(let i=0;i<saleIds.length;i+=8) {
      const chunk=saleIds.slice(i,i+8);
      installmentQueries.push(
        transaction.get(db.collection("parcelas")
          .where("vendaId",chunk.length===1?"==":"in",chunk.length===1?chunk[0]:chunk)
          .limit(1001)).then(result=>{
            if(result.docs.length>1000) fail("resource-exhausted","Volume de parcelas exige conferência assistida; nenhum fechamento foi gravado.");
            // Usa índice automático de vendaId, sem depender de índice composto
            // novo em produção. Filtra o tenant antes de qualquer cálculo.
            return result.docs.filter(doc=>doc.data().clientePlataformaId===who.tenant)
              .map(doc=>({...doc.data(),id:doc.id}));
          })
      );
    }
    const [payments,requests,visits,ledger,...parts]=await Promise.all([
      query("pagamentos","caixaId",boxId),query("solicitacoes","caixaId",boxId),query("historicoCobrancas","caixaId",boxId),query("lancamentos_financeiros","caixaId",boxId),
      ...installmentQueries
    ]);
    // Estorno gerencial entre caixas referencia um débito de uma sessão
    // histórica. Consulte a origem para auditoria, sem somá-la ao caixa atual.
    const externalIds=[...new Set(ledger.filter(l=>core.normalizarStatus(l.tipoLancamento)==="ESTORNO"&&
      l.origem==="CANCELAMENTO_VENDA"&&l.metadados?.estornoEntreCaixas===true)
      .map(l=>id(l.reversaoDeId)).filter(ref=>/^[a-zA-Z0-9_-]{1,900}$/.test(ref)))];
    const origensEstorno=(await Promise.all(externalIds.map(ref=>transaction.get(db.collection("lancamentos_financeiros").doc(ref)))))
      .filter(doc=>doc.exists&&doc.data().clientePlataformaId===who.tenant).map(doc=>({...doc.data(),id:doc.id}));
    const raw={box,sales,clients,clientesConferidos:true,installments:parts.flat(),payments,requests,visits,ledger,origensEstorno,ownerUid:uid,sellerIds:[...sellerIds]};
    const result=require("./box-reconciliation").calcularConferencia({...raw,fail});
    const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
    result.conferenciaId=require("node:crypto").createHash("sha256").update(stable(raw)).digest("hex");
    return result;
  }
  async function conferir(data,context) {
    const input=data?.entrada || data || {}, boxId=id(input.caixaId);
    return db.runTransaction(async tx=>{
      const who=await actor(context,tx); exigirPermissao(who,"fechar");
      return conferencia(tx,who,boxId);
    });
  }
  async function fechar(data,context) {
    const input=data?.entrada || data || {}, boxId=id(input.caixaId), value=input.valorInformadoCentavos;
    if(!Number.isSafeInteger(value)) fail("invalid-argument","Informe valor válido em centavos inteiros.");
    const reason=core.texto(input.justificativa || input.observacao), confirmation=core.texto(input.conferenciaId);
    const managerial=input.encerramentoGerencial===true;
    if(input.encerramentoGerencial!==undefined && typeof input.encerramentoGerencial!=="boolean") fail("invalid-argument","Tipo de fechamento gerencial inválido.");
    if(managerial && !reason) fail("invalid-argument","Justificativa obrigatória para encerramento gerencial.");
    if(!confirmation) fail("failed-precondition","Abra uma nova conferência antes de fechar.");
    return db.runTransaction(async tx=>{
      const who=await actor(context,tx); exigirPermissao(who,"fechar");
      if(managerial && !["MASTER_LOCAL","GERENTE","SUPERVISOR"].includes(who.role))
        fail("permission-denied","Somente master local, gerente ou supervisor podem encerrar cobranças sem baixa.");
      const boxRef=db.collection("caixas").doc(boxId), closeRef=db.collection("fechamentos_caixa").doc("fechamento_"+boxId);
      const boxSnap=await tx.get(boxRef), previous=await tx.get(closeRef);
      if(!boxSnap.exists) fail("not-found","Caixa não encontrado.");
      const box=boxSnap.data();
      if(box.clientePlataformaId!==who.tenant) fail("permission-denied","Caixa de outra empresa.");
      const seller=await sellerSnapshot(tx,id(box.vendedorId));
      if(!seller.exists) fail("failed-precondition","Vendedor não encontrado."); scope(who,seller.data());
      if(previous.exists && !isOpen(box)) {
        if(previous.data().conferenciaId===confirmation && previous.data().caixaFinalInformadoCentavos===value && previous.data().justificativa===reason) return {modo:"IDEMPOTENTE",caixaId:boxId,fechamentoId:closeRef.id,statusFechamento:previous.data().statusFechamento};
        fail("failed-precondition","Caixa já fechado; solicite reabertura autorizada.");
      }
      if(!isOpen(box)||box.ativo===false||box.excluido===true) fail("failed-precondition","Caixa não está elegível ao fechamento.");
      const history=await boxes(tx,who,box.vendedorId,box.vendedorAuthUid || seller.data().authUid);
      if(history.filter(isOpen).length!==1) fail("failed-precondition","Regularize os múltiplos caixas abertos.");
      const snapshot=await conferencia(tx,who,boxId);
      if(snapshot.conferenciaId!==confirmation) fail("failed-precondition","Movimentações alteradas durante a conferência. Confira novamente.");
      if(snapshot.pendenciasCobranca && !managerial) fail("failed-precondition","Conclua as visitas/cobranças obrigatórias: "+snapshot.pendenciasCobranca);
      if(snapshot.pagamentosPendentes) fail("failed-precondition","Regularize os pagamentos pendentes.");
      if(snapshot.aprovacoesPendentes) fail("failed-precondition","Existem aprovações obrigatórias pendentes: "+snapshot.aprovacoesPendentes);
      if(snapshot.inconsistencias.length) fail("failed-precondition","Conferência impeditiva: "+snapshot.inconsistencias.join(", "));
      // Uma situação de cobrança não é um recebimento. Não altera saldos nem parcelas.
      const pending=managerial ? snapshot.pendenciasVendasIds || [] : [];
      if(managerial && (pending.length!==snapshot.pendenciasCobranca || pending.length!==snapshot.pendenciasCobrancas?.length || pending.length>350 ||
        pending.some(saleId=>!saleId || String(saleId).includes("/")) || new Set(pending).size!==pending.length))
        fail("failed-precondition","Número de cobranças pendentes exige conferência assistida.");
      const cycle=box.ultimaReaberturaId || "inicial";
      const pendingInfo=new Map((snapshot.pendenciasCobrancas || []).map(row=>[row.vendaId,row]));
      const unpaidRefs=pending.map(saleId=>({
        saleId,ref:db.collection("historicoCobrancas").doc("nao_pagamento_gerencial_"+require("node:crypto")
          .createHash("sha256").update(who.tenant+":"+boxId+":"+cycle+":"+saleId).digest("hex"))
      }));
      const existingUnpaid=await Promise.all(unpaidRefs.map(item=>tx.get(item.ref)));
      if(existingUnpaid.some(doc=>doc.exists)) fail("failed-precondition","Cobrança sem baixa alterada durante o encerramento. Confira novamente.");
      const confirmedSnapshot=pending.length ? {
        ...snapshot,pendenciasCobrancaAntes:snapshot.pendenciasCobranca,pendenciasCobranca:0,
        totalNaoPagas:snapshot.totalNaoPagas+pending.length,
        totalSemBaixaGerencial:(snapshot.totalSemBaixaGerencial||0)+pending.length,
        encerramentoGerencial:true,quantidadeBaixasGerenciais:pending.length,
        vendasSemBaixaGerencialIds:pending.slice()
      } : snapshot;
      const difference=value-confirmedSnapshot.caixaFinalEsperadoCentavos;
      if(!Number.isSafeInteger(difference)) fail("invalid-argument","Diferença fora do limite seguro.");
      if(difference && !reason) fail("invalid-argument","Informe justificativa para fechamento divergente.");
      const status=difference===0?"FECHADO":"DIVERGENTE", stamp=FieldValue.serverTimestamp();
      const historyId="fechamento_"+require("node:crypto").createHash("sha256").update(boxId+":"+cycle).digest("hex");
      const immutableRef=db.collection("historico_fechamentos_caixa").doc(historyId);
      const immutable=await tx.get(immutableRef);
      if(immutable.exists) fail("already-exists","Este ciclo já possui fechamento registrado.");
      const control=db.collection("controle_caixas").doc(who.tenant+"_"+(box.vendedorAuthUid || seller.data().authUid));
      await tx.get(control);
      const payload={...confirmedSnapshot,caixaId:boxId,fechamentoId:closeRef.id,clientePlataformaId:who.tenant,vendedorId:box.vendedorId,vendedorAuthUid:box.vendedorAuthUid || seller.data().authUid,vendedorNome:box.vendedorNome || "",equipeId:box.equipeId || "",equipeNome:box.equipeNome || "",caixaFinalInformadoCentavos:value,valorEsperadoCentavos:confirmedSnapshot.caixaFinalEsperadoCentavos,valorInformadoCentavos:value,diferencaCentavos:difference,statusFechamento:status,status,justificativa:reason,observacao:reason,snapshotAuditoria:confirmedSnapshot,conferidoPor:who.uid,conferidoPorNome:who.user.nome || who.user.email || "",conferidoEm:stamp,fechadoPor:who.uid,fechadoPorNome:who.user.nome || who.user.email || "",fechadoEm:stamp,fechadoEmTexto:new Date().toISOString(),criadoEm:stamp,atualizadoEm:stamp,reaberto:false,refechamentoId:cycle==="inicial"?"":historyId,totalReaberturas:previous.exists?core.inteiro(previous.data().totalReaberturas):0,modo:cycle==="inicial"?"CRIACAO":"REFECHAMENTO"};
      delete payload.caixa;
      if (unpaidRefs.length) {
        const stampText=new Date().toISOString();
        for (const {saleId,ref} of unpaidRefs) {
          const pendingSale=pendingInfo.get(saleId);
          if (!pendingSale) fail("failed-precondition","Cobrança sem identificação na conferência.");
          tx.set(ref,{
            id:ref.id,operacaoId:ref.id,idempotencyKey:ref.id,
            tipo:"NAO_PAGAMENTO",status:"REGISTRADO",vendaId:saleId,
            clienteId:pendingSale.clienteId || "",clienteNome:pendingSale.clienteNome || "",
            clientePlataformaId:who.tenant,tenantId:who.tenant,caixaId:boxId,
            vendedorId:box.vendedorId,vendedorAuthUid:box.vendedorAuthUid || seller.data().authUid,
            vendedorUid:box.vendedorAuthUid || seller.data().authUid,
            vendedorNome:box.vendedorNome || seller.data().nome || "",
            uid:box.vendedorAuthUid || seller.data().authUid,
            motivo:"Sem baixa registrada até o encerramento gerencial.",
            observacao:reason,data:box.dataOperacional || box.dataCaixa,dataOperacional:box.dataOperacional || box.dataCaixa,
            origem:"FECHAMENTO_GERENCIAL",semBaixaGerencial:true,visitaRealizada:false,
            geradoAutomaticamente:true,registradoPorAuthUid:who.uid,registradoPorNome:who.user.nome || who.user.email || "",
            fechamentoId:closeRef.id,criadoEmTexto:stampText,criadoEm:stamp,atualizadoEm:stamp
          });
        }
        tx.set(db.collection("logs").doc(historyId+"_gerencial"),{
          tipoAcao:"CAIXA_BAIXAS_GERENCIAIS_SEM_PAGAMENTO",
          clientePlataformaId:who.tenant,caixaId:boxId,fechamentoId:closeRef.id,
          usuarioAuthUid:who.uid,usuarioNome:who.user.nome || who.user.email || "",
          vendedorAuthUid:box.vendedorAuthUid || seller.data().authUid,
          quantidade:unpaidRefs.length,vendasIds:pending.slice(),justificativa:reason,
          dataOperacional:box.dataOperacional || box.dataCaixa,criadoEm:stamp
        });
      }
      // Substitui a projeção atual; todos os ciclos são preservados em documentos imutáveis.
      tx.set(closeRef,payload);
      tx.set(immutableRef,{...payload,fechamentoAnterior:previous.exists?previous.data():null,statusAnterior:box.status,statusNovo:status,autorId:who.uid,criadoEm:stamp});
      tx.update(boxRef,{status,ativo:false,fechado:true,reaberto:false,fechamentoId:closeRef.id,carteiraInicialCentavos:confirmedSnapshot.carteiraInicialCentavos,carteiraInicial:confirmedSnapshot.carteiraInicialCentavos/100,carteiraFinalCentavos:confirmedSnapshot.carteiraFinalCentavos,carteiraFinal:confirmedSnapshot.carteiraFinalCentavos/100,valorCalculadoFechamentoCentavos:confirmedSnapshot.caixaFinalEsperadoCentavos,valorCalculadoFechamento:confirmedSnapshot.caixaFinalEsperadoCentavos/100,valorFisicoFechamentoCentavos:value,valorFisicoFechamento:value/100,valorRealFechamentoCentavos:value,valorRealFechamento:value/100,divergenciaFechamentoCentavos:difference,divergenciaFechamento:difference/100,fechamentoDivergente:!!difference,observacaoFechamento:reason,fechadoPorId:who.uid,fechadoPorNome:payload.fechadoPorNome,fechadoEm:stamp,atualizadoEm:stamp});
      tx.set(control,{atualizadoEm:stamp},{merge:true});
      tx.set(db.collection("historico_estados_caixa").doc(historyId),{caixaId:boxId,clientePlataformaId:who.tenant,statusAnterior:box.status,statusNovo:status,fechamentoId:closeRef.id,autorId:who.uid,criadoEm:stamp});
      tx.set(db.collection("logs").doc(historyId),{tipoAcao:status==="FECHADO"?"CAIXA_FECHADO":"CAIXA_FECHAMENTO_DIVERGENTE",caixaId:boxId,clientePlataformaId:who.tenant,usuarioAuthUid:who.uid,valorEsperadoCentavos:snapshot.caixaFinalEsperadoCentavos,valorInformadoCentavos:value,diferencaCentavos:difference,criadoEm:stamp});
      return {modo:payload.modo,caixaId:boxId,fechamentoId:closeRef.id,statusFechamento:status,diferencaCentavos:difference,quantidadeBaixasGerenciais:pending.length,snapshot:payload};
    });
  }
  // Revisão é um bloqueio explícito separado da situação contábil: não reabre
  // nem sobrescreve jornadas fechadas e não registra pagamento fictício.
  async function revisar(data,context) {
    const input=data?.entrada || data || {},boxId=id(input.caixaId),operation=id(input.operacaoId);
    const decision=core.normalizarStatus(input.decisao),reason=core.texto(input.justificativa || input.motivo);
    const iniciar=decision==="INICIAR_REVISAO";
    if(!iniciar&&decision!=="ENCERRAR_REVISAO") fail("invalid-argument","Decisão de revisão inválida.");
    if(!reason) fail("invalid-argument","Informe o motivo da revisão.");
    return db.runTransaction(async tx=>{
      const who=await actor(context,tx); exigirPermissao(who,"reabrir"); exigirPermissao(who,"revisar");
      if(!["MASTER_LOCAL","GERENTE","SUPERVISOR"].includes(who.role)) fail("permission-denied","Apenas gestor autorizado pode gerir revisão.");
      const boxRef=db.collection("caixas").doc(boxId), boxSnap=await tx.get(boxRef);
      if(!boxSnap.exists) fail("not-found","Caixa não encontrado.");
      const box=boxSnap.data();
      if(box.clientePlataformaId!==who.tenant) fail("permission-denied","Caixa de outra empresa.");
      if(box.excluido===true||!["ABERTO","REABERTO","FECHADO","FECHADA","DIVERGENTE"].includes(core.normalizarStatus(box.status))) fail("failed-precondition","Caixa indisponível para revisão.");
      const seller=await sellerSnapshot(tx,id(box.vendedorId));
      if(!seller.exists||seller.id!==seller.data().authUid||roleOf(seller.data())!=="VENDEDOR") fail("failed-precondition","Regularize a identidade canônica do vendedor antes da revisão.");
      scope(who,seller.data());
      const equipes=[...(who.user.equipeIds||[]),...(who.user.equipesIds||[]),who.user.equipeId].filter(Boolean).map(String);
      if(who.role==="GERENTE"&&equipes.length&&!equipes.includes(String(seller.data().equipeId)))fail("permission-denied","Vendedor fora das equipes autorizadas.");
      if(box.vendedorAuthUid&&box.vendedorAuthUid!==seller.id) fail("failed-precondition","Vínculo do caixa divergente.");
      if(box.equipeId&&box.equipeId!==seller.data().equipeId) fail("failed-precondition","Caixa vinculado a outra equipe; regularize o vínculo.");
      const controlRef=db.collection("controle_caixas").doc(who.tenant+"_"+seller.id);
      await tx.get(controlRef);
      const hash=require("node:crypto").createHash("sha256").update(who.tenant+":"+boxId+":"+operation).digest("hex");
      const auditRef=db.collection("historico_estados_caixa").doc("revisao_"+hash);
      const previous=await tx.get(auditRef);
      if(previous.exists){
        const old=previous.data();
        if(old.decisao!==decision||old.autorId!==who.uid||old.motivo!==reason) fail("already-exists","Identificador de revisão reutilizado.");
        return {modo:"IDEMPOTENTE",caixaId:boxId,revisaoAtiva:box.revisaoAtiva===true,auditoriaId:auditRef.id};
      }
      const lock=seller.data().revisaoCaixaId||"";
      if(iniciar&&(lock||box.revisaoAtiva===true)) fail("failed-precondition","Já existe revisão ativa para este vendedor.");
      if(!iniciar&&(lock!==boxId||box.revisaoAtiva!==true)) fail("failed-precondition","Revisão ativa não corresponde ao caixa informado.");
      const stamp=FieldValue.serverTimestamp();
      const payload={clientePlataformaId:who.tenant,caixaId:boxId,vendedorAuthUid:seller.id,vendedorId:box.vendedorId,equipeId:box.equipeId||seller.data().equipeId||"",dataOperacional:boxDay(box),decisao:decision,motivo:reason,autorId:who.uid,autorNome:who.user.nome||who.user.email||"",statusAnterior:iniciar?box.status:"REVISAO",statusNovo:iniciar?"REVISAO":box.status,criadoEm:stamp};
      tx.update(seller.ref,{revisaoCaixaId:iniciar?boxId:"",atualizadoEm:stamp});
      tx.update(boxRef,{revisaoAtiva:iniciar,ultimaRevisaoId:auditRef.id,atualizadoEm:stamp});
      tx.set(controlRef,{atualizadoEm:stamp},{merge:true});
      tx.set(auditRef,payload);
      tx.set(db.collection("logs").doc(auditRef.id),{...payload,tipoAcao:iniciar?"CAIXA_REVISAO_INICIADA":"CAIXA_REVISAO_ENCERRADA",usuarioAuthUid:who.uid});
      return {modo:"REVISAO",caixaId:boxId,revisaoAtiva:iniciar,auditoriaId:auditRef.id};
    });
  }
  async function tratar(data,context) {
    const input=data?.entrada || data || {}, boxId=id(input.caixaId), operation=id(input.operacaoId), decision=core.normalizarStatus(input.decisao), reason=core.texto(input.justificativa || input.motivo);
    if(["INICIAR_REVISAO","ENCERRAR_REVISAO"].includes(decision)) return revisar(data,context);
    if(!reason) fail("invalid-argument","Justificativa obrigatória para tratar divergência.");
    if(decision==="REABRIR_CAIXA") return reabrir({entrada:{...input,motivo:reason}},context);
    const regular=decision==="REGISTRAR_REGULARIZACAO";
    if(!regular && !["ACEITAR_DIVERGENCIA","SOLICITAR_REGULARIZACAO"].includes(decision)) fail("invalid-argument","Decisão de divergência inválida.");
    if(regular && (!Number.isSafeInteger(input.valorCentavos)||input.valorCentavos<=0||!["CREDITO","DEBITO"].includes(core.normalizarStatus(input.natureza)))) fail("invalid-argument","Valor ou natureza da regularização inválidos.");
    return db.runTransaction(async tx=>{
      const who=await actor(context,tx), boxRef=db.collection("caixas").doc(boxId), closureRef=db.collection("fechamentos_caixa").doc("fechamento_"+boxId);
      const hash=require("node:crypto").createHash("sha256").update(who.tenant+":"+boxId+":"+operation).digest("hex"), treatmentRef=db.collection("tratamentos_divergencia_caixa").doc("tratamento_"+hash);
      const [boxSnap,closureSnap,existing]=await Promise.all([tx.get(boxRef),tx.get(closureRef),tx.get(treatmentRef)]);
      if(!boxSnap.exists||!closureSnap.exists) fail("not-found","Caixa ou fechamento não encontrado.");
      const box=boxSnap.data(), closure=closureSnap.data();
      if(box.clientePlataformaId!==who.tenant||closure.clientePlataformaId!==who.tenant) fail("permission-denied","Caixa de outra empresa.");
      const seller=await sellerSnapshot(tx,id(box.vendedorId)); if(!seller.exists) fail("not-found","Vendedor não encontrado."); scope(who,seller.data());
      if(who.role==="VENDEDOR") fail("permission-denied","Vendedor não pode tratar o próprio caixa.");
      const keys=regular?["podeRegularizarCaixa"]:decision==="ACEITAR_DIVERGENCIA"?["podeTratarDivergencia","podeAceitarDivergencia","podeAceitarDivergenciaFinanceira"]:["podeTratarDivergencia","podeSolicitarRegularizacaoCaixa"];
      const maps=[who.user.permissoesCargo,who.user.permissoes,who.user.permissoesUsuario].filter(Boolean), areas=maps.flatMap(p=>[p,p.caixas,p.financeiro].filter(p=>p&&typeof p==="object"));
      if(maps.some(p=>p.caixas===false || p.caixas?.ver===false)||areas.some(p=>keys.some(k=>p[k]===false))|| (who.role!=="MASTER_LOCAL"&&!areas.some(p=>keys.some(k=>p[k]===true)))) fail("permission-denied","Usuário sem permissão para tratar divergência.");
      if(existing.exists) {
        const old=existing.data();
        if(old.decisao!==decision||old.justificativa!==reason||(regular&&(old.valorCentavos!==input.valorCentavos||old.natureza!==core.normalizarStatus(input.natureza)))) fail("already-exists","Operação de tratamento reutilizada com dados diferentes.");
        return {modo:"IDEMPOTENTE",caixaId:boxId,fechamentoId:closureRef.id,tratamentoId:treatmentRef.id,lancamentoId:old.lancamentoId || "",decisao:decision,statusTratamento:old.statusTratamento};
      }
      if(box.status!=="DIVERGENTE"||closure.reaberto===true) fail("failed-precondition","Caixa deve estar DIVERGENTE para tratamento.");
      if(!regular&&closure.tratamentoDivergencia?.statusTratamento) fail("failed-precondition","Divergência já possui tratamento registrado.");
      const stamp=FieldValue.serverTimestamp(), status=regular?"REGISTRADA":decision==="ACEITAR_DIVERGENCIA"?"ACEITA":"REGULARIZACAO_SOLICITADA";
      const ledgerId=regular?"lf_regularizacao_"+hash:"lf_divergencia_"+closureRef.id.replace(/[^a-zA-Z0-9_-]/g,"_");
      const ledgerRef=db.collection("lancamentos_financeiros").doc(ledgerId), ledgerSnap=await tx.get(ledgerRef);
      if((regular||decision==="ACEITAR_DIVERGENCIA")&&ledgerSnap.exists) fail("already-exists","Tratamento financeiro já registrado.");
      const payload={caixaId:boxId,fechamentoId:closureRef.id,tratamentoId:treatmentRef.id,clientePlataformaId:who.tenant,vendedorId:box.vendedorId,vendedorAuthUid:box.vendedorAuthUid || seller.data().authUid,equipeId:box.equipeId || "",decisao:decision,justificativa:reason,tratadoPorId:who.uid,tratadoPorNome:who.user.nome || who.user.email || "",diferencaCentavos:closure.diferencaCentavos,statusTratamento:status,criadoEm:stamp,...(regular?{valorCentavos:input.valorCentavos,natureza:core.normalizarStatus(input.natureza),lancamentoId:ledgerId}:{})};
      tx.set(treatmentRef,payload);
      if(regular) {
        tx.update(closureRef,{regularizacaoFinanceiraId:ledgerId,regularizacaoFinanceiraStatus:status,regularizacaoFinanceiraValorCentavos:input.valorCentavos,regularizacaoFinanceiraNatureza:payload.natureza,atualizadoEm:stamp});
        const delta=(payload.natureza==="CREDITO"?1:-1)*input.valorCentavos;
        const balance=core.centavosDe(box,"saldoAtualCentavos",["saldoAtual","valorAtual","caixaAtual"])+delta;
        const physical=Number.isSafeInteger(box.saldoAposMovimentacoesCentavos)?box.saldoAposMovimentacoesCentavos:box.valorRealFechamentoCentavos;
        if(!Number.isSafeInteger(balance)||!Number.isSafeInteger(physical)) fail("failed-precondition","Saldo da regularização inválido.");
        tx.update(boxRef,{regularizacaoFinanceiraId:ledgerId,regularizacaoFinanceiraStatus:status,saldoAtualCentavos:balance,saldoAtual:balance/100,valorAtual:balance/100,caixaAtual:balance/100,saldoAposMovimentacoesCentavos:physical,atualizadoEm:stamp});
      } else {
        tx.update(closureRef,{divergenciaTratada:true,tratamentoDivergencia:payload,divergenciaAceita:status==="ACEITA",regularizacaoSolicitada:status==="REGULARIZACAO_SOLICITADA",atualizadoEm:stamp});
        tx.update(boxRef,{tratamentoDivergenciaId:treatmentRef.id,divergenciaAceita:status==="ACEITA",regularizacaoSolicitada:status==="REGULARIZACAO_SOLICITADA",statusTratamentoDivergencia:status,atualizadoEm:stamp});
      }
      if(regular||decision==="ACEITAR_DIVERGENCIA") tx.set(ledgerRef,{lancamentoId:ledgerId,clientePlataformaId:who.tenant,caixaId:boxId,vendedorId:box.vendedorId,vendedorAuthUid:payload.vendedorAuthUid,equipeId:box.equipeId || "",tipoLancamento:regular?"REGULARIZACAO":"DIVERGENCIA_ACEITA",origem:regular?"REGULARIZACAO":"DIVERGENCIA_ACEITA",origemId:closureRef.id,operacaoId:operation,natureza:regular?payload.natureza:closure.diferencaCentavos>0?"CREDITO":"DEBITO",valorCentavos:regular?input.valorCentavos:Math.abs(closure.diferencaCentavos),statusLancamento:"CONFIRMADO",dataOperacional:box.dataOperacional,criadoPorId:who.uid,criadoPorNome:payload.tratadoPorNome,observacao:reason,metadados:{fechamentoId:closureRef.id,tratamentoId:treatmentRef.id},criadoEm:stamp});
      tx.set(db.collection("historico_estados_caixa").doc("tratamento_"+hash),{...payload,statusAnterior:box.status,statusNovo:regular?"REGULARIZACAO_REGISTRADA":status==="ACEITA"?"DIVERGENTE_ACEITA":status,autorId:who.uid});
      tx.set(db.collection("logs").doc("tratamento_"+hash),{...payload,tipoAcao:regular?"CAIXA_REGULARIZACAO_FINANCEIRA":status==="ACEITA"?"CAIXA_DIVERGENCIA_ACEITA":"CAIXA_REGULARIZACAO_SOLICITADA",usuarioAuthUid:who.uid});
      return {modo:"CRIACAO",caixaId:boxId,fechamentoId:closureRef.id,tratamentoId:treatmentRef.id,lancamentoId:regular?ledgerId:"",decisao:decision,statusTratamento:status};
    });
  }
  return {abrir,reabrir,datasEquipe,conferir,fechar,tratar};
}
module.exports = {criarCicloCaixa,janelaAberturaPermitida};
