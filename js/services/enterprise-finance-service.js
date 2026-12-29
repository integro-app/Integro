(function (global) {
  "use strict";

  const COLLECTIONS = Object.freeze({
    contas: "financeiro_contas",
    pagamentos: "financeiro_pagamentos",
    fornecedores: "financeiro_fornecedores",
    categorias: "financeiro_categorias",
    centrosCusto: "financeiro_centros_custo",
    empresas: "financeiro_empresas",
    contasBancarias: "financeiro_contas_bancarias",
    recorrencias: "financeiro_recorrencias",
    lembretes: "financeiro_lembretes",
    auditoria: "financeiro_auditoria",
    solicitacoes: "financeiro_solicitacoes",
    orcamentos: "financeiro_orcamentos",
    exportacoes: "financeiro_exportacoes"
  });

  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const ALLOWED_FILE_TYPES = Object.freeze([
    "application/pdf", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/plain"
  ]);

  function db() { return global.db || global.firebase?.firestore?.(); }
  function storage() { return global.firebase?.storage?.(); }
  function authUid() { return global.firebase?.auth?.().currentUser?.uid || ""; }
  function user() { return global.usuarioLogado || global.currentUserData || global.State?.getUsuario?.() || {}; }
  function tenantId() { const u = user(); return String(global.State?.getTenantId?.() || u.clientePlataformaId || u.tenantId || "").trim(); }
  function text(v) { return String(v ?? "").trim(); }
  function nowIso() { return new Date().toISOString(); }
  const civilFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"});
  function todayIso() { return civilFormatter.format(new Date()); }
  function cents(value) {
    if (Number.isInteger(value)) return value;
    const raw = String(value ?? 0).trim();
    const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
    const n = Number(normalized);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
  function fieldValue() { return global.firebase?.firestore?.FieldValue; }
  function serverTimestamp() { return fieldValue()?.serverTimestamp?.() || null; }
  function assertBase() {
    if (!db()) throw new Error("Firestore indisponível.");
    if (!tenantId()) throw new Error("Tenant financeiro não identificado.");
    if (!authUid()) throw new Error("Usuário não autenticado.");
  }
  function actor() {
    const u = user();
    return { authUid: authUid(), usuarioId: text(u.id || u.usuarioId), nome: text(u.nome || u.nomeCompleto || u.email || "Usuário") };
  }
  function tenantRef(name) { return db().collection(name).where("clientePlataformaId", "==", tenantId()); }
  function slug(value) { return text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "arquivo"; }
  function dateAtNoon(iso) { return new Date(`${iso}T12:00:00-03:00`); }
  function isoDate(date) { return civilFormatter.format(date); }
  function addDays(iso, amount) { const d = dateAtNoon(iso); d.setDate(d.getDate() + Number(amount || 0)); return isoDate(d); }
  function addMonths(iso, amount) {
    const d = dateAtNoon(iso); const originalDay = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + Number(amount || 0));
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).getDate(); d.setDate(Math.min(originalDay, lastDay)); return isoDate(d);
  }
  function addYears(iso, amount) { const d = dateAtNoon(iso); d.setFullYear(d.getFullYear() + Number(amount || 0)); return isoDate(d); }

  async function list(name, options = {}) {
    assertBase();
    let query = tenantRef(name);
    if (options.ownerField) query = query.where(options.ownerField, "==", authUid());
    if (options.orderBy) query = query.orderBy(options.orderBy, options.direction || "asc");
    const tenant = tenantId(), uid = authUid();
    if (options.limit) query = query.limit(options.limit + (options.requireComplete ? 1 : 0));
    const snap = options.requireComplete ? await query.get({source:"server"}) : await query.get();
    if (tenantId() !== tenant || authUid() !== uid) throw new Error("A sessão ou empresa mudou durante a consulta.");
    if (options.requireComplete && (snap.metadata?.fromCache || snap.metadata?.hasPendingWrites))
      throw new Error("Não foi possível confirmar os dados financeiros no servidor.");
    if (options.requireComplete && snap.docs.length > options.limit)
      throw new Error("O relatório excedeu o limite de consulta integral. Os totais não foram exibidos.");
    const rows = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    if (options.requireComplete && rows.some(row => row.clientePlataformaId !== tenant))
      throw new Error("Consulta financeira contém registro fora da empresa.");
    return rows.filter(row => row.excluido !== true);
  }

  async function audit(action, entityType, entityId, before, after, extra = {}) {
    assertBase(); const a = actor();
    return db().collection(COLLECTIONS.auditoria).add({
      clientePlataformaId: tenantId(), acao: action, entidadeTipo: entityType, entidadeId: entityId,
      antes: before || null, depois: after || null, metadados: extra,
      usuarioAuthUid: a.authUid, usuarioId: a.usuarioId, usuarioNome: a.nome,
      criadoEmTexto: nowIso(), criadoEm: serverTimestamp()
    });
  }

  function normalizeStatus(account, options={}) {
    const stored = text(account.status).toUpperCase();
    if (["PAGA", "PARCIALMENTE_PAGA", "CANCELADA"].includes(stored)) return stored;
    const due = text(account.vencimento); const today = options.today||todayIso();
    if (!due) return "A_VENCER";
    if (due < today) return "VENCIDA";
    if (due === today) return "VENCE_HOJE";
    return "A_VENCER";
  }
  function normalizeStatusV27(account, options = {}) {
    const stored = text(account.statusV27 || account.status).toUpperCase();
    if (stored === "CANCELADA") return "CANCELADA";
    if (["PAGO", "PAGA"].includes(stored) || Number(account.saldoCentavos) === 0 && Number(account.valorPagoCentavos || 0) > 0) return "PAGO";
    if (["PAGAMENTO_PARCIAL", "PARCIALMENTE_PAGA"].includes(stored) || Number(account.valorPagoCentavos || 0) > 0) return "PAGAMENTO_PARCIAL";
    const due = text(account.vencimento), today = text(options.today || todayIso());
    const nearDays = Math.max(1, Number(options.nearDays || global.configuracoesEmpresa?.financeiro?.proximoVencimentoDias || 7));
    if (!due) return "AGUARDANDO_VENCIMENTO";
    if (due < today) return "VENCIDO";
    if (due === today) return "VENCE_HOJE";
    if (due <= (options.nearDate||addDays(today, nearDays))) return "PROXIMO_VENCIMENTO";
    return "AGUARDANDO_VENCIMENTO";
  }

  async function listarContas() {
    const rows = await list(COLLECTIONS.contas, { orderBy: "vencimento", direction: "asc", limit: 3000, requireComplete: true });
    const today=todayIso(),nearDate=addDays(today,Math.max(1,Number(global.configuracoesEmpresa?.financeiro?.proximoVencimentoDias||7)));
    return rows.map(row => ({ ...row, statusV27: normalizeStatusV27(row,{today,nearDate}), statusCalculado: normalizeStatus(row,{today}) }));
  }
  async function listarPagamentos() { return list(COLLECTIONS.pagamentos, { orderBy: "dataPagamento", direction: "desc", limit: 3000, requireComplete: true }); }
  async function listarFornecedores() { return list(COLLECTIONS.fornecedores, { orderBy: "nome", direction: "asc", limit: 1500 }); }
  async function listarCategorias() { return list(COLLECTIONS.categorias, { orderBy: "nome", direction: "asc", limit: 800 }); }
  async function listarCentrosCusto() { return list(COLLECTIONS.centrosCusto, { orderBy: "nome", direction: "asc", limit: 800 }); }
  async function listarEmpresas() { return list(COLLECTIONS.empresas, { orderBy: "nome", direction: "asc", limit: 300 }); }
  async function listarContasBancarias() { return list(COLLECTIONS.contasBancarias, { orderBy: "nome", direction: "asc", limit: 500 }); }
  async function listarRecorrencias() { return list(COLLECTIONS.recorrencias, { orderBy: "proximaGeracao", direction: "asc", limit: 1000 }); }
  async function listarLembretes() { return list(COLLECTIONS.lembretes, { orderBy: "dataLembrete", direction: "asc", limit: 3000 }); }
  async function listarAuditoria() { return list(COLLECTIONS.auditoria, { orderBy: "criadoEmTexto", direction: "desc", limit: 3000 }); }
  // Trilha individual: consultar apenas o tenant e os vínculos reais da conta.
  // Sem ordem no servidor: igualdade dos campos indexados, ordenação local,
  // sem limite que silenciosamente corte o histórico antigo.
  async function listarHistoricoConta(contaId,{todas=false}={}) {
    assertBase();const id=text(contaId),tenant=tenantId(),uid=authUid();
    if(!id||id.includes("/"))throw Error("Conta inválida.");
    const account=await db().collection(COLLECTIONS.contas).doc(id).get({source:"server"});readContext(tenant,uid);
    if(!account.exists||account.data().clientePlataformaId!==tenant||account.metadata?.fromCache||account.metadata?.hasPendingWrites)throw Error("Conta não confirmada na empresa atual.");
    async function read(collection,fields){
      readContext(tenant,uid);let q=db().collection(collection).where("clientePlataformaId","==",tenant);
      for(const [k,v] of fields)q=q.where(k,"==",v);
      const snap=await q.get({source:"server"});readContext(tenant,uid);
      if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)throw Error("Histórico não confirmado no servidor.");
      const rows=snap.docs.map(d=>({...d.data(),id:d.id}));
      if(rows.some(r=>r.clientePlataformaId!==tenant))throw Error("Histórico fora da empresa atual.");
      return rows;
    }
    const scopeRequests=todas?[[]]:[[["solicitanteAuthUid",uid]],[["responsavelNovoAuthUid",uid]]];
    const [direct,after,before,rescheduled,requests]=await Promise.all([
      read(COLLECTIONS.auditoria,[["entidadeId",id]]),read(COLLECTIONS.auditoria,[["depois.contaId",id]]),
      read(COLLECTIONS.auditoria,[["antes.contaId",id]]),read(COLLECTIONS.auditoria,[["depois.saldoReprogramadoContaId",id]]),
      Promise.all(scopeRequests.map(fields=>read(COLLECTIONS.solicitacoes,[["contaId",id],...fields])))
    ]);
    const own=direct.filter(r=>r.entidadeTipo==="CONTA"&&r.entidadeId===id);
    const related=[...after,...before].filter(r=>["PAGAMENTO","SOLICITACAO_FINANCEIRA"].includes(r.entidadeTipo)&&(r.depois?.contaId===id||r.antes?.contaId===id));
    const residue=rescheduled.filter(r=>r.entidadeTipo==="CONTA"&&r.acao==="REGISTRAR_PAGAMENTO"&&r.depois?.saldoReprogramadoContaId===id);
    // Edições em lote aprovadas têm um evento imutável por conta, com
    // referência à solicitação original; ela pode ter outra conta como âncora.
    const requestIds=[...new Set(own.map(r=>text(r.metadados?.solicitacaoId)).filter(v=>v&&!v.includes("/")))];
    const decisions=(await Promise.all(requestIds.map(requestId=>read(COLLECTIONS.auditoria,[["entidadeId",requestId]])))).flat().filter(r=>r.entidadeTipo==="SOLICITACAO_FINANCEIRA"&&requestIds.includes(r.entidadeId));
    const linkedPayments=await read(COLLECTIONS.pagamentos,[["saldoReprogramadoContaId",id]]);
    const paymentIds=linkedPayments.filter(p=>p.saldoReprogramadoContaId===id).map(p=>p.id);
    const reversals=(await Promise.all(paymentIds.map(paymentId=>read(COLLECTIONS.auditoria,[["entidadeId",paymentId]])))).flat().filter(r=>r.entidadeTipo==="PAGAMENTO"&&paymentIds.includes(r.entidadeId)&&r.acao==="ESTORNAR_PAGAMENTO");
    readContext(tenant,uid);
    const original=account.data();
    return {auditoria:[...new Map([...own,...related,...residue,...decisions,...reversals].map(r=>[r.id,r])).values()],solicitacoes:[...new Map(requests.flat().filter(r=>r.contaId===id).map(r=>[r.id,r])).values()],criacao:{criadoEm:original.criadoEm,criadoEmTexto:original.criadoEmTexto,criadoPorNome:original.criadoPorNome,criadoPorAuthUid:original.criadoPorAuthUid}};
  }
  async function listarSolicitacoes({ todas = false } = {}) {
    const options = { orderBy: "criadoEmTexto", direction: "desc", limit: 1000 };
    if (todas) return list(COLLECTIONS.solicitacoes, options);
    const lists = await Promise.all(["solicitanteAuthUid", "responsavelNovoAuthUid"]
      .map(ownerField => list(COLLECTIONS.solicitacoes, { ...options, ownerField })));
    return [...new Map(lists.flat().map(request => [request.id, request])).values()]
      .sort((a, b) => String(b.criadoEmTexto || "").localeCompare(String(a.criadoEmTexto || "")) || String(a.id).localeCompare(String(b.id)))
      .slice(0, options.limit);
  }
  async function listarOrcamentos() { return list(COLLECTIONS.orcamentos, { orderBy: "periodoInicio", direction: "desc", limit: 1000 }); }
  async function listarResponsaveis() {
    assertBase();
    const tenant=tenantId(),uid=authUid();
    const result=await global.IntegroV27FinanceWorkflows?.listarResponsaveis?.();
    readContext(tenant,uid);
    if(result?.ok!==true||!Array.isArray(result.responsaveis))throw Error("Não foi possível confirmar os responsáveis da empresa.");
    return result.responsaveis;
  }

  function reminderRecipients(value){
    const uids=[...new Set((Array.isArray(value)?value:[value]).map(text))].sort();
    if(!uids.length||uids.length>366||uids.some(uid=>!uid||uid.includes("/")||uid.length>128))throw Error("Informe destinatários válidos.");
    return uids;
  }
  const reminderId=(account,days,uid)=>`lem_${account}_${days}${uid?"_"+encodeURIComponent(uid):""}`;
  function normalizeInitialReminder(input={}){
    if(input.lembreteAtivo!==true)return null;
    const diasAntes=Number(input.lembreteDiasAntes),hora=text(input.lembreteHora||"09:00"),multi=Array.isArray(input.lembreteDestinatariosAuthUid);
    const uids=reminderRecipients(multi?input.lembreteDestinatariosAuthUid:input.lembreteDestinatarioAuthUid||authUid());
    if(!Number.isInteger(diasAntes)||diasAntes<0||diasAntes>365||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora))throw Error("Informe antecedência de 0 a 365 dias, horário e destinatários.");
    return {lembreteAtivo:true,lembreteDiasAntes:diasAntes,lembreteHora:hora,...(multi?{lembreteDestinatariosAuthUid:uids}:{lembreteDestinatarioAuthUid:uids[0]})};
  }
  function initialReminderCount(data){const p=normalizeInitialReminder(data);return !p?0:p.lembreteDestinatariosAuthUid?.length||1;}
  function writeInitialReminder(writer,database,ref,data,a){
    const policy=normalizeInitialReminder(data);if(!policy)return;
    const days=policy.lembreteDiasAntes,now=data.criadoEmTexto,stamp=data.criadoEm,multi=policy.lembreteDestinatariosAuthUid;
    for(const uid of multi||[policy.lembreteDestinatarioAuthUid]){
      const id=reminderId(ref.id,days,multi?uid:"");
      writer.set(database.collection(COLLECTIONS.lembretes).doc(id),{clientePlataformaId:data.clientePlataformaId,contaId:ref.id,diasAntes:days,dataLembrete:addDays(data.vencimento,-days),horaLembrete:policy.lembreteHora,vencimento:data.vencimento,descricao:data.descricao,valorCentavos:data.saldoCentavos,responsavelAuthUid:uid,status:"PENDENTE",motivoCancelamento:"",criadoEmTexto:now,atualizadoEmTexto:now,criadoEm:stamp,atualizadoEm:stamp});
    }
  }
  function accountPayload(input = {}) {
    const total = Math.abs(cents(input.valorCentavos ?? input.valor)); const a = actor();
    return {
      clientePlataformaId: tenantId(), descricao: text(input.descricao),
      tipoMovimento: ["PAGAR","RECEBER"].includes(text(input.tipoMovimento || input.tipo).toUpperCase()) ? text(input.tipoMovimento || input.tipo).toUpperCase() : "PAGAR",
      empresaId: text(input.empresaId), empresaNome: text(input.empresaNome),
      fornecedorId: text(input.fornecedorId), fornecedorNome: text(input.fornecedorNome),
      categoriaId: text(input.categoriaId), categoriaNome: text(input.categoriaNome),
      centroCustoId: text(input.centroCustoId), centroCustoNome: text(input.centroCustoNome),
      responsavelAuthUid: text(input.responsavelAuthUid || a.authUid), responsavelNome: text(input.responsavelNome || a.nome),
      responsavelSolicitadoAuthUid: text(input.responsavelSolicitadoAuthUid), responsavelSolicitadoNome: text(input.responsavelSolicitadoNome),
      valorCentavos: total, valorPagoCentavos: 0, saldoCentavos: total,
      vencimento: text(input.vencimento), competencia: text(input.competencia),
      formaPagamentoPrevista: text(input.formaPagamentoPrevista), bancoContaId: text(input.bancoContaId),
      linhaDigitavel: text(input.linhaDigitavel), chavePix: text(input.chavePix), observacao: text(input.observacao),
      recorrenciaId: text(input.recorrenciaId), recorrente: Boolean(input.recorrente),
      parcelamentoId: text(input.parcelamentoId), parcelaNumero: Number(input.parcelaNumero || 0), parcelasTotal: Number(input.parcelasTotal || 0),
      status: "A_VENCER", statusV27: "AGUARDANDO_VENCIMENTO", anexos: [], ...(normalizeInitialReminder(input)||{}),
      criadoPorAuthUid: a.authUid, criadoPorId: a.usuarioId, criadoPorNome: a.nome,
      criadoEmTexto: nowIso(), atualizadoEmTexto: nowIso(), criadoEm: serverTimestamp(), atualizadoEm: serverTimestamp()
    };
  }

  // A chave estável identifica uma tentativa do formulário; conta e auditoria
  // são criadas juntas. Em caso de resposta perdida, a auditoria imutável
  // prova os parâmetros originais mesmo se a conta já recebeu uma baixa.
  const creationFields = ["clientePlataformaId","criadoPorAuthUid","descricao","tipoMovimento","empresaId","empresaNome",
    "fornecedorId","fornecedorNome","categoriaId","categoriaNome","centroCustoId","centroCustoNome",
    "responsavelAuthUid","responsavelNome","valorCentavos","vencimento","competencia","formaPagamentoPrevista",
    "bancoContaId","linhaDigitavel","chavePix","observacao","recorrenciaId","recorrente","parcelamentoId","parcelaNumero","parcelasTotal","lembreteAtivo","lembreteDiasAntes","lembreteHora","lembreteDestinatarioAuthUid","lembreteDestinatariosAuthUid"];
  function sameCreation(a,b){
    return creationFields.every(k => k==="lembreteDestinatariosAuthUid"?JSON.stringify(a?.[k]??[])===JSON.stringify(b?.[k]??[]):(a?.[k] ?? "") === (b?.[k] ?? ""));
  }
  function readContext(tenant,uid){
    if(tenantId()!==tenant||authUid()!==uid)throw new Error("A sessão ou empresa mudou. Confira o lançamento antes de tentar novamente.");
  }
  function validateCreation(data){
    if (!data.descricao || !Number.isSafeInteger(data.valorCentavos) || data.valorCentavos<=0 || !data.vencimento)
      throw new Error("Descrição, valor e vencimento são obrigatórios.");
    if (!data.categoriaId && !data.categoriaNome) throw new Error("Categoria é obrigatória para o lançamento financeiro.");
    const due=dateAtNoon(data.vencimento);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(data.vencimento)||!Number.isFinite(due.getTime())||isoDate(due)!==data.vencimento)
      throw new Error("Vencimento inválido.");
  }
  function accountAuditData(data,ref,a,extra={}){
    return {clientePlataformaId:data.clientePlataformaId,acao:"CRIAR_CONTA",entidadeTipo:"CONTA",entidadeId:ref.id,
      antes:null,depois:data,metadados:extra,usuarioAuthUid:a.authUid,usuarioId:a.usuarioId,usuarioNome:a.nome,
      criadoEmTexto:data.criadoEmTexto,criadoEm:data.criadoEm};
  }
  function creationResult(ref,data){
    return {...data,id:ref.id,statusV27:normalizeStatusV27(data),statusCalculado:normalizeStatus(data)};
  }
  async function confirmarCriacao(ref,auditRef,data,originalError){
    readContext(data.clientePlataformaId,data.criadoPorAuthUid);
    let saved,log;
    try{[saved,log]=await Promise.all([ref.get({source:"server"}),auditRef.get({source:"server"})]);}
    catch(_){throw originalError;}
    readContext(data.clientePlataformaId,data.criadoPorAuthUid);
    const record=saved.exists?saved.data():null,entry=log.exists?log.data():null;
    if(!record||!entry)throw originalError;
    if(record.clientePlataformaId!==data.clientePlataformaId||record.criadoPorAuthUid!==data.criadoPorAuthUid||
      entry.acao!=="CRIAR_CONTA"||entry.entidadeId!==ref.id||entry.usuarioAuthUid!==data.criadoPorAuthUid||
      !sameCreation(entry.depois,data))throw new Error("Esta chave de lançamento já existe com outros dados. Confira o histórico.");
    return creationResult(ref,record);
  }

  async function criarConta(input = {}, options = {}) {
    assertBase(); const data = accountPayload(input),a=actor();
    validateCreation(data);
    const database=db(),ref = options.id ? database.collection(COLLECTIONS.contas).doc(options.id) : database.collection(COLLECTIONS.contas).doc();
    const auditRef=database.collection(COLLECTIONS.auditoria).doc("criacao_"+ref.id);
    const batch=database.batch();
    batch.set(ref,data);
    batch.set(auditRef,accountAuditData(data,ref,a,options.auditExtra||{}));
    writeInitialReminder(batch,database,ref,data,a);
    readContext(data.clientePlataformaId,data.criadoPorAuthUid);
    try{await batch.commit();}
    catch(error){return confirmarCriacao(ref,auditRef,data,error);}
    readContext(data.clientePlataformaId,data.criadoPorAuthUid);
    return creationResult(ref,data);
  }

  async function atualizarConta(id, patch = {}) {
    assertBase();
    if(!global.IntegroV27FinanceWorkflows?.solicitarAlteracao)
      throw Error("Backend seguro indisponível para edição de lançamento.");
    return global.IntegroV27FinanceWorkflows.solicitarAlteracao(id,patch,"EDICAO");
  }

  async function registrarPagamento(contaId, input = {}) {
    assertBase();
    // REGISTRAR_PAGAMENTO é autorizado e auditado exclusivamente no backend.
    const secure=global.IntegroEnterpriseFinancePaymentGuard?.registrarPagamentoBackend;
    if(!secure)throw Error("Backend seguro indisponível para registrar pagamento empresarial.");
    return secure(contaId,input);
  }

  async function cancelarConta(id, motivo = "") {
    assertBase();
    // Conta com pagamento não pode ser cancelada diretamente; o servidor revalida.
    if(!global.IntegroV27FinanceWorkflows?.solicitarAlteracao)
      throw Error("Backend seguro indisponível para cancelamento de lançamento.");
    return global.IntegroV27FinanceWorkflows.solicitarAlteracao(id,{},"CANCELAMENTO",motivo);
  }

  async function duplicarConta(id, novoVencimento = "") {
    assertBase(); const snap = await db().collection(COLLECTIONS.contas).doc(id).get(); if (!snap.exists || snap.data().clientePlataformaId !== tenantId()) throw new Error("Conta não encontrada.");
    const source = snap.data(); return criarConta({ ...source, descricao: `${source.descricao} - cópia`, vencimento: novoVencimento || source.vencimento, recorrenciaId: "", recorrente: false, parcelamentoId: "", parcelaNumero: 0, parcelasTotal: 0 }, { auditExtra: { origemContaId: id } });
  }

  const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  function referenceFields(input,id,names,defaults={}){
    const data={};
    for(const k of names)if(!id||own(input,k))data[k]=text(input[k]??defaults[k]);
    return data;
  }
  async function scopedReference(collection,id){
    if(!id)return null;
    assertBase();const tenant=tenantId(),uid=authUid();
    const snap=await db().collection(collection).doc(id).get({source:"server"});
    readContext(tenant,uid);
    if(!snap.exists||snap.data().clientePlataformaId!==tenant)throw Error("Cadastro vinculado não encontrado nesta empresa.");
    return snap.data();
  }
  async function saveReference(collection,type,fields,id="",options={}){
    assertBase();
    const database=db(),a=actor(),tenant=tenantId();
    const ref=id?database.collection(collection).doc(id):options.id?database.collection(collection).doc(options.id):database.collection(collection).doc();
    const operation=text(options.operacaoId)||(!id?ref.id:database.collection(COLLECTIONS.auditoria).doc().id);
    const operationRef=database.collection(COLLECTIONS.auditoria).doc(`cad_${type}_${ref.id}_${operation}`);
    const action=(id?"EDITAR_":"CRIAR_")+type;
    const changed={...fields,clientePlataformaId:tenant,atualizadoEmTexto:nowIso(),atualizadoEm:serverTimestamp()};
    let persisted=null;
    function log(before,after){return {clientePlataformaId:tenant,acao:action,entidadeTipo:type,entidadeId:ref.id,antes:before,
      depois:after,metadados:{operacaoId:operation},usuarioAuthUid:a.authUid,usuarioId:a.usuarioId,usuarioNome:a.nome,
      criadoEmTexto:changed.atualizadoEmTexto,criadoEm:changed.atualizadoEm};}
    async function recover(error){
      readContext(tenant,a.authUid);
      const [record,entry]=await Promise.all([ref.get({source:"server"}),operationRef.get({source:"server"})]).catch(()=>[null,null]);
      if(!record?.exists||!entry?.exists)throw error;
      const beforeLog=entry.data(),current=record.data();
      readContext(tenant,a.authUid);
      if(current.clientePlataformaId!==tenant||beforeLog.clientePlataformaId!==tenant||beforeLog.usuarioAuthUid!==a.authUid||
        beforeLog.acao!==action||beforeLog.entidadeId!==ref.id||
        Object.keys(fields).some(k=>JSON.stringify(fields[k])!==JSON.stringify(beforeLog.depois?.[k])))
        throw Error("A chave do cadastro já existe com outros dados. Confira o histórico.");
      return {...current,id:ref.id};
    }
    readContext(tenant,a.authUid);
    try{
      if(id){
        await database.runTransaction(async tx=>{
          readContext(tenant,a.authUid);
          const snap=await tx.get(ref),before=snap.exists?snap.data():null;
          if(!before||before.clientePlataformaId!==tenant)throw Error("Cadastro não encontrado nesta empresa.");
          persisted={...before,...changed};
          tx.update(ref,changed);tx.set(operationRef,log(before,persisted));
        });
      }else{
        persisted={...changed,criadoPorAuthUid:a.authUid,criadoPorNome:a.nome,criadoEmTexto:nowIso(),criadoEm:serverTimestamp()};
        const batch=database.batch();batch.set(ref,persisted);batch.set(operationRef,log(null,persisted));await batch.commit();
      }
    }catch(error){return recover(error);}
    readContext(tenant,a.authUid);
    return {...persisted,id:ref.id};
  }
  async function saveCatalog(collection,type,input={},id="",options={},extra={}){
    const data=referenceFields(input,id,["nome","descricao"]);
    if(!id||own(input,"ativo"))data.ativo=input.ativo!==false;
    if((!id||own(data,"nome"))&&!data.nome)throw Error("Nome é obrigatório.");
    return saveReference(collection,type,{...data,...extra},id,options);
  }

  async function salvarCategoria(input = {}, id = "", options={}) {
    assertBase();
    const extra=referenceFields(input,id,["paiId","paiNome"]);
    if(!id||own(input,"cor"))extra.cor=/^#[0-9a-f]{6}$/i.test(text(input.cor))?text(input.cor).toLowerCase():"#64748b";
    if(extra.paiId&&extra.paiId===id)throw Error("A categoria não pode ser pai de si mesma.");
    if(extra.paiId){
      const context=tenantId(),uid=authUid();let cursor=extra.paiId,visited=new Set(id?[id]:[]);
      for(let n=0;cursor;n++){
        if(n>=32||visited.has(cursor))throw Error("A hierarquia da categoria é circular ou inválida.");
        visited.add(cursor);
        const snap=await db().collection(COLLECTIONS.categorias).doc(cursor).get({source:"server"});
        readContext(context,uid);
        if(!snap.exists||snap.data().clientePlataformaId!==context)throw Error("Categoria pai não encontrada nesta empresa.");
        const parent=snap.data();if(n===0)extra.paiNome=text(parent.nome);
        cursor=text(parent.paiId);
      }
    }
    return saveCatalog(COLLECTIONS.categorias,"CATEGORIA",input,id,options,extra);
  }
  async function salvarCentroCusto(input,id="",options={}){return saveCatalog(COLLECTIONS.centrosCusto,"CENTRO_CUSTO",input,id,options);}
  async function salvarEmpresa(input={},id="",options={}){
    return saveCatalog(COLLECTIONS.empresas,"EMPRESA",input,id,options,referenceFields(input,id,["documento","nomeFantasia"]));
  }
  async function salvarContaBancaria(input={},id="",options={}){
    const data=referenceFields(input,id,["nome","banco","agencia","conta","tipoConta","chavePix","empresaId","descricao"]);
    if((!id||own(data,"nome"))&&!data.nome)throw Error("Nome da conta/banco é obrigatório.");
    if(!id||own(input,"ativo"))data.ativo=input.ativo!==false;
    if(data.empresaId)await scopedReference(COLLECTIONS.empresas,data.empresaId);
    return saveReference(COLLECTIONS.contasBancarias,"CONTA_BANCARIA",data,id,options);
  }
  async function salvarFornecedor(input={},id="",options={}){
    const data=referenceFields(input,id,["nome","documento","telefone","whatsapp","email","chavePix","banco","agencia","conta","categoriaPadraoId","categoriaPadraoNome","observacoes"]);
    if((!id||own(data,"nome"))&&!data.nome)throw Error("Nome do fornecedor é obrigatório.");
    if(data.categoriaPadraoId)data.categoriaPadraoNome=text((await scopedReference(COLLECTIONS.categorias,data.categoriaPadraoId)).nome);
    return saveReference(COLLECTIONS.fornecedores,"FORNECEDOR",data,id,options);
  }

  async function criarParcelamento(input = {}, options = {}) {
    assertBase();
    const total=Math.abs(cents(input.valorCentavos ?? input.valor)),count=Number(input.parcelas||input.parcelasTotal||0);
    const firstDue=text(input.vencimento);
    if(!Number.isSafeInteger(total)||total<count||!Number.isInteger(count)||count<2||count>120||!firstDue)
      throw new Error("Valor e quantidade de parcelas inválidos (2 a 120, ao menos R$ 0,01 por parcela).");
    const original=accountPayload(input);validateCreation(original);
    if(count*(2+initialReminderCount(original))+1>490)throw Error("Muitas parcelas e destinatários para uma gravação atômica. Reduza a quantidade de parcelas ou destinatários.");
    const database=db(),a=actor(),groupId=options.id||`parc_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
    const base=Math.floor(total/count);let remainder=total-base*count;
    const records=[];
    const batch=database.batch();
    for(let i=1;i<=count;i++){
      const value=base+(remainder>0?1:0);if(remainder>0)remainder--;
      const data=accountPayload({...input,descricao:`${text(input.descricao)} ${i}/${count}`,valorCentavos:value,
        vencimento:addMonths(firstDue,i-1),parcelamentoId:groupId,parcelaNumero:i,parcelasTotal:count});
      validateCreation(data);
      const ref=database.collection(COLLECTIONS.contas).doc(`${groupId}_${String(i).padStart(3,"0")}`);
      const auditRef=database.collection(COLLECTIONS.auditoria).doc("criacao_"+ref.id);
      const extra={parcelamentoId:groupId,parcelaNumero:i,parcelasTotal:count};
      batch.set(ref,data);batch.set(auditRef,accountAuditData(data,ref,a,extra));writeInitialReminder(batch,database,ref,data,a);records.push({ref,auditRef,data});
    }
    const groupRef=database.collection(COLLECTIONS.auditoria).doc("parcelamento_"+groupId);
    batch.set(groupRef,{clientePlataformaId:original.clientePlataformaId,acao:"CRIAR_PARCELAMENTO",entidadeTipo:"PARCELAMENTO",
      entidadeId:groupId,antes:null,depois:{descricao:text(input.descricao),valorCentavos:total,parcelasTotal:count,primeiroVencimento:firstDue},
      metadados:{contasIds:records.map(r=>r.ref.id)},usuarioAuthUid:a.authUid,usuarioId:a.usuarioId,usuarioNome:a.nome,
      criadoEmTexto:original.criadoEmTexto,criadoEm:original.criadoEm});
    readContext(original.clientePlataformaId,a.authUid);
    try{await batch.commit();}
    catch(error){
      // Apenas grupos inteiramente confirmados podem ser reutilizados.
      const group=await groupRef.get({source:"server"}).catch(()=>null);
      const marker=group?.exists?group.data():null;
      if(!marker||marker.clientePlataformaId!==original.clientePlataformaId||marker.usuarioAuthUid!==a.authUid||
         marker.entidadeId!==groupId||marker.acao!=="CRIAR_PARCELAMENTO"||
         marker.metadados?.contasIds?.length!==records.length||
         records.some((r,i)=>marker.metadados.contasIds[i]!==r.ref.id))throw error;
      return Promise.all(records.map(r=>confirmarCriacao(r.ref,r.auditRef,r.data,error)));
    }
    readContext(original.clientePlataformaId,a.authUid);
    return records.map(r=>creationResult(r.ref,r.data));
  }

  function isBusinessDay(iso, holidays = []) {
    const d = dateAtNoon(iso), day = d.getDay();
    return day !== 0 && day !== 6 && !(holidays || []).map(text).includes(iso);
  }
  function adjustBusinessDay(iso, policy = "POSTERGAR", holidays = []) {
    let current = iso; const direction = text(policy).toUpperCase() === "ANTECIPAR" ? -1 : 1;
    if (text(policy).toUpperCase() === "MANTER") return current;
    let guard = 0; while (!isBusinessDay(current, holidays) && guard++ < 10) current = addDays(current, direction);
    return current;
  }
  function nthBusinessDay(year, monthIndex, nth, holidays = []) {
    let count = 0; const last = new Date(year, monthIndex + 1, 0, 12).getDate();
    for (let day = 1; day <= last; day++) { const iso = isoDate(new Date(year, monthIndex, day, 12)); if (isBusinessDay(iso, holidays) && ++count === Number(nth)) return iso; }
    return isoDate(new Date(year, monthIndex, last, 12));
  }
  function lastBusinessDay(year, monthIndex, holidays = []) {
    const last = new Date(year, monthIndex + 1, 0, 12).getDate();
    for (let day = last; day >= 1; day--) { const iso = isoDate(new Date(year, monthIndex, day, 12)); if (isBusinessDay(iso, holidays)) return iso; }
    return isoDate(new Date(year, monthIndex, last, 12));
  }
  function recurrenceDate(baseDate, rule = {}) {
    const d = dateAtNoon(baseDate), mode = text(rule.regraDia || "FIXO").toUpperCase(), holidays = Array.isArray(rule.feriados) ? rule.feriados : [];
    let iso = baseDate;
    if (mode === "NESIMO_DIA_UTIL") iso = nthBusinessDay(d.getFullYear(), d.getMonth(), Math.max(1, Number(rule.nDiaUtil || 1)), holidays);
    else if (mode === "ULTIMO_DIA_UTIL") iso = lastBusinessDay(d.getFullYear(), d.getMonth(), holidays);
    return adjustBusinessDay(iso, rule.ajusteFimSemana || "POSTERGAR", holidays);
  }

  function recurrenceNext(date, unit, interval) {
    const amount = Math.max(1, Number(interval || 1)); const u = text(unit).toUpperCase();
    if (u === "DIA") return addDays(date, amount);
    if (u === "SEMANA") return addDays(date, amount * 7);
    if (u === "QUINZENA") return addDays(date, amount * 15);
    if (u === "ANO") return addYears(date, amount);
    return addMonths(date, amount);
  }

  // Dias civis: a âncora escolhida continua valendo mesmo quando o
  // primeiro mês não contém esse dia (ex.: 31 em fevereiro).
  function nominalMonthDay(base,months,day){
    const d=new Date(base+"T12:00:00Z"),year=d.getUTCFullYear(),month=d.getUTCMonth()+months;
    const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
    return new Date(Date.UTC(year,month,Math.min(day,last))).toISOString().slice(0,10);
  }
  function recurrenceStart(base,rule={}){
    const d=new Date(base+"T12:00:00Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(base)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==base)
      throw new Error("Data inicial da recorrência inválida.");
    if(rule.unidade==="MES"&&(!rule.regraDia||rule.regraDia==="FIXO")&&rule.diaMes!=null&&rule.diaMes!==""){
      const day=Number(rule.diaMes);
      if(!Number.isInteger(day)||day<1||day>31)throw new Error("Selecione um dia mensal de 1 a 31.");
      const candidate=nominalMonthDay(base,0,day);
      return candidate>=base?candidate:nominalMonthDay(base,1,day);
    }
    if(rule.unidade==="SEMANA"&&rule.diaSemana!=null&&rule.diaSemana!==""){
      const day=Number(rule.diaSemana);
      if(!Number.isInteger(day)||day<0||day>6)throw new Error("Selecione um dia da semana.");
      d.setUTCDate(d.getUTCDate()+(day-d.getUTCDay()+7)%7);
      return d.toISOString().slice(0,10);
    }
    // O comportamento legado é preservado quando não há escolha explícita.
    return base;
  }

  async function criarRecorrencia(input = {},options={}) {
    assertBase(); const a=actor(); const requestedStart=text(input.dataInicio || input.vencimento); if(!requestedStart)throw new Error("Data inicial da recorrência é obrigatória.");
    const unit=text(input.unidade||"MES").toUpperCase(),rule=text(input.regraDia||"FIXO").toUpperCase();
    const start=recurrenceStart(requestedStart,{unidade:unit,regraDia:rule,diaMes:input.diaMes,diaSemana:input.diaSemana});
    const data={
      clientePlataformaId:tenantId(), descricao:text(input.descricao), empresaId:text(input.empresaId), empresaNome:text(input.empresaNome), fornecedorId:text(input.fornecedorId), fornecedorNome:text(input.fornecedorNome), categoriaId:text(input.categoriaId), categoriaNome:text(input.categoriaNome), centroCustoId:text(input.centroCustoId), centroCustoNome:text(input.centroCustoNome),
      valorCentavos:Math.abs(cents(input.valorCentavos ?? input.valor)), tipoMovimento:["PAGAR","RECEBER"].includes(text(input.tipoMovimento).toUpperCase())?text(input.tipoMovimento).toUpperCase():"PAGAR", unidade:text(input.unidade || "MES").toUpperCase(), intervalo:Math.max(1,Number(input.intervalo||1)), dataInicio:start, dataFim:text(input.dataFim), limiteOcorrencias:Math.max(0,Number(input.limiteOcorrencias||0)), ocorrenciasGeradas:0, proximaGeracao:start, ativo:true,
      regraDia:["FIXO","NESIMO_DIA_UTIL","ULTIMO_DIA_UTIL"].includes(text(input.regraDia).toUpperCase())?text(input.regraDia).toUpperCase():"FIXO", nDiaUtil:Math.max(1,Math.min(23,Number(input.nDiaUtil||1))), ajusteFimSemana:["POSTERGAR","ANTECIPAR","MANTER"].includes(text(input.ajusteFimSemana).toUpperCase())?text(input.ajusteFimSemana).toUpperCase():"POSTERGAR", feriados:Array.isArray(input.feriados)?input.feriados.map(text).filter(Boolean).slice(0,100):[],
      formaPagamentoPrevista:text(input.formaPagamentoPrevista), bancoContaId:text(input.bancoContaId), observacao:text(input.observacao), ...(normalizeInitialReminder(input)||{}), versaoOcorrenciaId:2, criadoPorAuthUid:a.authUid,criadoPorNome:a.nome,criadoEmTexto:nowIso(),atualizadoEmTexto:nowIso(),criadoEm:serverTimestamp(),atualizadoEm:serverTimestamp()
    };
    // Campos aditivos: não alteram as recorrências históricas ou a identidade das ocorrências.
    if(unit==="MES"&&rule==="FIXO"&&input.diaMes!=null&&input.diaMes!=="")data.diaMes=Number(input.diaMes);
    if(unit==="SEMANA"&&input.diaSemana!=null&&input.diaSemana!=="")data.diaSemana=Number(input.diaSemana);
    validateCreation(accountPayload({...input,vencimento:start}));
    if(!["DIA","SEMANA","QUINZENA","MES","ANO"].includes(data.unidade)||
      !Number.isSafeInteger(data.intervalo)||data.intervalo<1||!Number.isSafeInteger(data.limiteOcorrencias)||
      data.limiteOcorrencias<0)throw new Error("Frequência ou limite de ocorrências inválido.");
    if(data.dataFim&&(!/^\d{4}-\d{2}-\d{2}$/.test(data.dataFim)||
       !Number.isFinite(dateAtNoon(data.dataFim).getTime())||isoDate(dateAtNoon(data.dataFim))!==data.dataFim||data.dataFim<start))
      throw new Error("Data final inválida para recorrência.");
    const database=db(),ref=options.id?database.collection(COLLECTIONS.recorrencias).doc(options.id):database.collection(COLLECTIONS.recorrencias).doc();
    const auditRef=database.collection(COLLECTIONS.auditoria).doc("recorrencia_"+ref.id),batch=database.batch();
    batch.set(ref,data);batch.set(auditRef,{clientePlataformaId:data.clientePlataformaId,acao:"CRIAR_RECORRENCIA",
      entidadeTipo:"RECORRENCIA",entidadeId:ref.id,antes:null,depois:data,metadados:{},usuarioAuthUid:a.authUid,
      usuarioId:a.usuarioId,usuarioNome:a.nome,criadoEmTexto:data.criadoEmTexto,criadoEm:data.criadoEm});
    readContext(data.clientePlataformaId,a.authUid);
    try{await batch.commit();}
    catch(error){
      const [existing,log]=await Promise.all([ref.get({source:"server"}),auditRef.get({source:"server"})]).catch(()=>[null,null]);
      readContext(data.clientePlataformaId,a.authUid);
      if(!existing?.exists||!log?.exists)throw error;
      const saved=existing.data(),entry=log.data();
      const immutable=Object.keys(data).filter(k=>!["criadoEm","atualizadoEm","criadoEmTexto","atualizadoEmTexto"].includes(k));
      if(saved.clientePlataformaId!==data.clientePlataformaId||saved.criadoPorAuthUid!==a.authUid||
        entry.acao!=="CRIAR_RECORRENCIA"||entry.entidadeId!==ref.id||entry.usuarioAuthUid!==a.authUid||
        immutable.some(k=>JSON.stringify(data[k])!==JSON.stringify(entry.depois?.[k])))
        throw new Error("Esta recorrência já existe com outros dados. Confira o histórico.");
      return {...saved,id:ref.id};
    }
    readContext(data.clientePlataformaId,a.authUid);
    return {...data,id:ref.id};
  }

  function nextNominalDate(rec,generated,due){
    if(rec.versaoOcorrenciaId===2&&rec.unidade==="MES"&&rec.regraDia==="FIXO"&&Number.isInteger(rec.diaMes)&&rec.diaMes>=1&&rec.diaMes<=31)
      return nominalMonthDay(rec.dataInicio,generated*Number(rec.intervalo),rec.diaMes);
    if(rec.versaoOcorrenciaId===2&&["MES","ANO"].includes(rec.unidade))
      return addMonths(rec.dataInicio,generated*Number(rec.intervalo)*(rec.unidade==="ANO"?12:1));
    return recurrenceNext(due,rec.unidade,rec.intervalo);
  }
  async function gerarOcorrenciasRecorrencia(recorrenciaId, options = {}) {
    assertBase();
    const database=db(),a=actor(),tenant=tenantId(),ref=database.collection(COLLECTIONS.recorrencias).doc(recorrenciaId);
    const horizon=text(options.ate)||addMonths(todayIso(),12),max=Math.max(1,Math.min(120,Number(options.max||36)));
    if(!Number.isInteger(max)||!/^\d{4}-\d{2}-\d{2}$/.test(horizon)||!Number.isFinite(dateAtNoon(horizon).getTime())||isoDate(dateAtNoon(horizon))!==horizon)
      throw new Error("Horizonte de geração inválido.");
    const key=text(options.operacaoId)||`ger_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
    const auditRef=database.collection(COLLECTIONS.auditoria).doc("geracao_"+recorrenciaId+"_"+key);
    if(options.operacaoId){
      const previous=await auditRef.get({source:"server"}).catch(()=>null);
      if(previous?.exists)return recuperarGeracaoRecorrencia(auditRef,{database,tenant,a,recorrenciaId,horizon,max,error:null});
    }
    let records=[];
    try{
      await database.runTransaction(async tx=>{
        readContext(tenant,a.authUid);
        const snap=await tx.get(ref);if(!snap.exists)throw new Error("Recorrência não encontrada.");
        const rec=snap.data();if(rec.clientePlataformaId!==tenant||rec.ativo===false)throw new Error("Recorrência indisponível.");
        records=[];
        if(rec.ultimaGeracao?.chave===key)return;
        const before=Number(rec.ocorrenciasGeradas||0);
        let due=text(rec.proximaGeracao||rec.dataInicio),generated=before;
        if(!Number.isSafeInteger(generated)||generated<0)throw new Error("Contador da recorrência inválido.");
        const limiteAtomico=Math.floor((490-2)/(2+initialReminderCount(rec)));if(limiteAtomico<1)throw Error("Destinatários demais para gerar a recorrência com segurança.");
        while(due&&due<=horizon&&records.length<Math.min(max,limiteAtomico)){
          if(rec.dataFim&&due>rec.dataFim)break;
          if(rec.limiteOcorrencias&&generated>=Number(rec.limiteOcorrencias))break;
          const occurrence=generated+1,adjustedDue=recurrenceDate(due,rec);
          // Identidade nominal para novas recorrências: sábado e domingo
          // postergados a segunda-feira continuam obrigações distintas.
          const identity=rec.versaoOcorrenciaId===2?due:adjustedDue;
          const accountId=`rec_${recorrenciaId}_${identity.replace(/-/g,"")}`;
          const data=accountPayload({...rec,vencimento:adjustedDue,recorrenciaId,recorrente:true});
          validateCreation(data);
          if(records.some(r=>r.ref.id===accountId))throw new Error("Recorrência legada contém datas duplicadas; revise antes de gerar.");
          const accountRef=database.collection(COLLECTIONS.contas).doc(accountId);
          const creationRef=database.collection(COLLECTIONS.auditoria).doc("criacao_"+accountId);
          records.push({ref:accountRef,data});
          tx.set(accountRef,data);
          tx.set(creationRef,accountAuditData(data,accountRef,a,{recorrenciaId,ocorrencia:occurrence,dataNominal:due}));
          writeInitialReminder(tx,database,accountRef,data,a);
          generated++;
          const next=nextNominalDate(rec,generated,due);
          if(!next||next<=due)throw new Error("Frequência da recorrência não avançou.");
          due=next;
        }
        if(!records.length)return;
        const patch={ocorrenciasGeradas:generated,proximaGeracao:due,ultimaGeracao:{chave:key,horizon,max},atualizadoEmTexto:nowIso(),atualizadoEm:serverTimestamp()};
        tx.update(ref,patch);
        tx.set(auditRef,{clientePlataformaId:tenant,acao:"GERAR_RECORRENCIAS",entidadeTipo:"RECORRENCIA",entidadeId:recorrenciaId,
          antes:rec,depois:{...rec,...patch},metadados:{contasIds:records.map(r=>r.ref.id),horizon,max},
          usuarioAuthUid:a.authUid,usuarioId:a.usuarioId,usuarioNome:a.nome,criadoEmTexto:patch.atualizadoEmTexto,criadoEm:patch.atualizadoEm});
      });
    }catch(error){
      return recuperarGeracaoRecorrencia(auditRef,{database,tenant,a,recorrenciaId,horizon,max,error});
    }
    readContext(tenant,a.authUid);
    if(!records.length&&options.operacaoId){
      return recuperarGeracaoRecorrencia(auditRef,{database,tenant,a,recorrenciaId,horizon,max,error:null});
    }
    return records.map(r=>creationResult(r.ref,r.data));
  }
  async function recuperarGeracaoRecorrencia(auditRef,{database,tenant,a,recorrenciaId,horizon,max,error}){
    readContext(tenant,a.authUid);
    const log=await auditRef.get({source:"server"}).catch(()=>null);
    if(!log?.exists){if(error)throw error;return [];}
    const marker=log.data(),ids=marker.metadados?.contasIds;
    if(marker.clientePlataformaId!==tenant||marker.entidadeId!==recorrenciaId||marker.acao!=="GERAR_RECORRENCIAS"||
      marker.usuarioAuthUid!==a.authUid||marker.metadados.horizon!==horizon||marker.metadados.max!==max||!Array.isArray(ids)||ids.length>max)
      throw new Error("A chave de geração da recorrência já foi usada com outros dados.");
    const snaps=await Promise.all(ids.map(id=>database.collection(COLLECTIONS.contas).doc(id).get({source:"server"})));
    readContext(tenant,a.authUid);
    return snaps.map(snapshot=>{
      const data=snapshot.data();
      if(!snapshot.exists||data.clientePlataformaId!==tenant||data.recorrenciaId!==recorrenciaId)
        throw new Error("Não foi possível confirmar todas as ocorrências da recorrência.");
      return creationResult(snapshot.ref,data);
    });
  }

  async function salvarLembretes(contaId,diasAntes=[7,3,1,0],responsavelAuthUid="",options={}){
    assertBase();
    const tenant=tenantId(),a=actor(),database=db(),accountRef=database.collection(COLLECTIONS.contas).doc(contaId);
    if(!Array.isArray(diasAntes)||diasAntes.some(v=>!Number.isInteger(Number(v))||Number(v)<0||Number(v)>365))
      throw Error("Informe dias de lembrete entre 0 e 365.");
    const selected=[...new Set(diasAntes.map(Number))].sort((x,y)=>x-y),hora=text(options.horaLembrete||"");
    if(hora&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora))throw Error("Escolha horário válido.");
    const multi=Array.isArray(responsavelAuthUid),recipients=multi?(selected.length?reminderRecipients(responsavelAuthUid):[]):[text(responsavelAuthUid)];
    const recipientSignature=multi?JSON.stringify(recipients):text(responsavelAuthUid);
    if(selected.length*recipients.length>366)throw Error("Muitos lembretes para esta conta.");
    const key=text(options.operacaoId)||database.collection(COLLECTIONS.auditoria).doc().id,
      logRef=database.collection(COLLECTIONS.auditoria).doc(`lembretes_${contaId}_${key}`);
    async function recover(error){
      readContext(tenant,a.authUid);
      const snap=await logRef.get({source:"server"}).catch(()=>null);
      if(!snap?.exists){if(error)throw error;return null;}
      const log=snap.data();
      if(log.clientePlataformaId!==tenant||log.usuarioAuthUid!==a.authUid||log.acao!=="CONFIGURAR_LEMBRETES"||
        log.entidadeId!==contaId||JSON.stringify(log.depois?.diasAntes)!==JSON.stringify(selected)||
        text(log.metadados?.responsavelSolicitado)!==recipientSignature||text(log.metadados?.horaLembrete)!==hora)
        throw Error("Esta configuração de lembretes já foi usada com outros dados.");
      return log.depois.lembretesIds;
    }
    if(options.operacaoId){const existing=await recover(null);if(existing)return existing;}
    if(!multi&&responsavelAuthUid)await scopedReference("usuarios",responsavelAuthUid);
    const result=await database.collection(COLLECTIONS.lembretes).where("clientePlataformaId","==",tenant)
      .where("contaId","==",contaId).limit(367).get({source:"server"});
    if(result.docs.length>=367)throw Error("Há lembretes demais nesta conta. Confira os registros.");
    readContext(tenant,a.authUid);
    let ids=[];
    try{
      await database.runTransaction(async tx=>{
        readContext(tenant,a.authUid);
        const accountSnap=await tx.get(accountRef),account=accountSnap.exists?accountSnap.data():null;
        if(!account||account.clientePlataformaId!==tenant)throw Error("Conta não encontrada nesta empresa.");
        if([account.statusV27,account.status].some(v=>["PAGA","PAGO","CANCELADA"].includes(text(v).toUpperCase()))||!Number.isSafeInteger(Number(account.saldoCentavos??account.valorCentavos))||Number(account.saldoCentavos??account.valorCentavos)<=0)
          throw Error("Conta quitada ou cancelada não aceita lembretes pendentes.");
        if(!/^\d{4}-\d{2}-\d{2}$/.test(account.vencimento||"")||!Number.isFinite(dateAtNoon(account.vencimento).getTime()))
          throw Error("Vencimento da conta não identificado.");
        // Conferir as versões atuais antes de qualquer alteração: o job existente
        // pode ter marcado um lembrete ENVIADO após a consulta inicial.
        const current=await Promise.all(result.docs.map(d=>tx.get(database.collection(COLLECTIONS.lembretes).doc(d.id))));
        const known=new Map(),desired=new Map(),pair=(d,u)=>JSON.stringify([d,u]);
        for(let i=0;i<current.length;i++){
          const doc=current[i],r=doc.exists?doc.data():null,docId=result.docs[i].id;
          if(!r||r.clientePlataformaId!==tenant||r.contaId!==contaId||!Number.isInteger(r.diasAntes)||r.diasAntes<0||r.diasAntes>365||
             ![reminderId(contaId,r.diasAntes,""),reminderId(contaId,r.diasAntes,text(r.responsavelAuthUid))].includes(docId))
            throw Error("Lembrete inconsistente; nenhuma configuração foi alterada.");
          const uid=text(r.responsavelAuthUid||account.responsavelAuthUid),k=pair(r.diasAntes,uid);
          if(known.has(k))throw Error("Lembrete duplicado; confira os registros.");
          known.set(k,{id:docId,data:r});
        }
        for(const days of selected)for(const recipient of recipients){
          const uid=text(recipient||account.responsavelAuthUid),k=pair(days,uid);
          desired.set(k,{days,uid,id:known.get(k)?.id||reminderId(contaId,days,multi||recipient?uid:"")});
        }
        // Legacy sent broadcasts may already have delivered to a selected UID.
        for(const [k,d] of desired)if(!known.has(k)){
          const delivered=[...known.values()].find(r=>r.data.diasAntes===d.days&&r.data.status==="ENVIADO"&&Array.isArray(r.data.destinatariosAuthUid)&&r.data.destinatariosAuthUid.includes(d.uid));
          if(delivered)d.id=delivered.id;
        }
        if(new Set([...known.values()].map(r=>r.id).concat([...desired.values()].map(d=>d.id))).size>366||
           known.size+desired.size+1>490)throw Error("Há lembretes demais nesta conta; reduza as datas ou destinatários.");
        ids=[...new Set([...desired.values()].map(d=>d.id))];
        // Novos IDs são determinísticos. Se outra gravação os criou, Rules
        // impedem substituir ocorrência ENVIADA ou alterar sua identidade.
        const now=nowIso(),stamp=serverTimestamp(),cancelados=[];
        for(const [k,r] of known){
          if(r.data.status==="ENVIADO")continue;
          if(!desired.has(k)&&r.data.status==="PENDENTE"){
            tx.update(database.collection(COLLECTIONS.lembretes).doc(r.id),{status:"CANCELADO",motivoCancelamento:"REMOVIDO_PELO_USUARIO",atualizadoEmTexto:now,atualizadoEm:stamp});cancelados.push(r.id);
          }
        }
        for(const [k,d] of desired){
          const prev=known.get(k)||[...known.values()].find(r=>r.id===d.id);
          if(prev?.data.status==="ENVIADO")continue;
          const ref=database.collection(COLLECTIONS.lembretes).doc(d.id),payload={
            clientePlataformaId:tenant,contaId,diasAntes:d.days,dataLembrete:addDays(account.vencimento,-d.days),vencimento:account.vencimento,
            descricao:account.descricao,valorCentavos:account.saldoCentavos??account.valorCentavos,responsavelAuthUid:d.uid,
            status:"PENDENTE",motivoCancelamento:"",horaLembrete:hora||prev?.data.horaLembrete||"",atualizadoEmTexto:now,atualizadoEm:stamp};
          if(prev)tx.update(ref,payload);else tx.set(ref,{...payload,criadoEmTexto:now,criadoEm:stamp});
        }
        tx.set(logRef,{clientePlataformaId:tenant,acao:"CONFIGURAR_LEMBRETES",entidadeTipo:"CONTA",entidadeId:contaId,
          antes:{diasAntes:[...new Set([...known.values()].filter(r=>r.data.status==="PENDENTE").map(r=>r.data.diasAntes))]},
          depois:{diasAntes:selected,lembretesIds:ids,cancelados},
          metadados:{responsavelSolicitado:recipientSignature,horaLembrete:hora},usuarioAuthUid:a.authUid,usuarioId:a.usuarioId,usuarioNome:a.nome,
          criadoEmTexto:now,criadoEm:stamp});
      });
    }catch(error){return recover(error);}
    readContext(tenant,a.authUid);
    return ids;
  }

  async function prepararComprovantePagamento(contaId,operacaoId,file) {
    assertBase();if(!file||!storage())throw new Error("Selecione um comprovante válido.");
    const tenant=tenantId(),uid=authUid(),mime=text(file.type),size=Number(file.size);
    if(!contaId||String(contaId).includes("/")||!operacaoId||String(operacaoId).includes("/")||!Number.isSafeInteger(size)||size<=0||size>=MAX_FILE_BYTES)
      throw new Error("O comprovante deve ter menos de 10 MB.");
    if(!(mime.startsWith("image/")||ALLOWED_FILE_TYPES.includes(mime)))throw new Error("Tipo de comprovante não permitido.");
    const account=await db().collection(COLLECTIONS.contas).doc(contaId).get();
    readContext(tenant,uid);
    if(!account.exists||account.data()?.clientePlataformaId!==tenant)throw new Error("Conta não encontrada.");
    const path=`tenants/${tenant}/financeiro-comprovantes/${contaId}/${operacaoId}/arquivo`;
    const ref=storage().ref(path),customMetadata={tenantId:tenant,contaId,operacaoId,authUid:uid,nome:text(file.name).slice(0,180),lastModified:String(file.lastModified||0)};
    const verify=metadata=>{
      const custom=metadata.customMetadata||{};
      if(Number(metadata.size)!==size||metadata.contentType!==mime||Object.entries(customMetadata).some(([k,v])=>custom[k]!==v))
        throw new Error("O arquivo não corresponde ao comprovante selecionado nesta tentativa.");
      readContext(tenant,uid);return {path};
    };
    try{return verify(await ref.getMetadata());}
    catch(error){if(error.code!=="storage/object-not-found")throw error;}
    try{await ref.put(file,{contentType:mime,customMetadata});}
    catch(error){
      // Resposta de upload incerta: confirme o mesmo objeto antes de qualquer baixa.
      try{return verify(await ref.getMetadata());}catch(_){throw error;}
    }
    return verify(await ref.getMetadata());
  }

  async function anexarArquivo(contaId, file, options = {}) {
    assertBase(); if(!file)throw new Error("Selecione um arquivo."); if(!storage())throw new Error("Firebase Storage indisponível."); if(Number(file.size||0)<=0||Number(file.size)>MAX_FILE_BYTES)throw new Error("O arquivo deve ter até 10 MB."); const mime=text(file.type); if(!(mime.startsWith("image/")||ALLOWED_FILE_TYPES.includes(mime)))throw new Error("Tipo de arquivo não permitido.");
    const accountRef=db().collection(COLLECTIONS.contas).doc(contaId); const snap=await accountRef.get(); if(!snap.exists||snap.data().clientePlataformaId!==tenantId())throw new Error("Conta não encontrada."); const paymentId=text(options.pagamentoId); const folder=paymentId?`pagamentos/${paymentId}`:`contas/${contaId}`; const id=`arq_${Date.now()}_${Math.random().toString(36).slice(2,8)}`; const path=`tenants/${tenantId()}/financeiro/${folder}/${id}_${slug(file.name)}`;
    const ref=storage().ref(path); await ref.put(file,{contentType:mime,customMetadata:{tenantId:tenantId(),contaId,pagamentoId,authUid:authUid()}}); const url=await ref.getDownloadURL(); const meta={id,path,url,nome:text(file.name),mime,tamanho:Number(file.size||0),tipo:text(options.tipo||"DOCUMENTO"),enviadoPorAuthUid:authUid(),enviadoPorNome:actor().nome,enviadoEmTexto:nowIso()};
    if(paymentId){const pRef=db().collection(COLLECTIONS.pagamentos).doc(paymentId);const pSnap=await pRef.get();if(!pSnap.exists||pSnap.data().clientePlataformaId!==tenantId()||pSnap.data().contaId!==contaId)throw new Error("Pagamento não encontrado.");await pRef.update({comprovantes:fieldValue().arrayUnion(meta)});} else {await accountRef.update({anexos:fieldValue().arrayUnion(meta),atualizadoEmTexto:nowIso(),atualizadoEm:serverTimestamp()});}
    await audit(paymentId?"ANEXAR_COMPROVANTE":"ANEXAR_DOCUMENTO","CONTA",contaId,null,meta,{pagamentoId}); return meta;
  }

  async function removerArquivo(contaId, anexo, options = {}) {
    assertBase(); if(!anexo?.path)throw new Error("Anexo inválido."); const paymentId=text(options.pagamentoId); const refDoc=paymentId?db().collection(COLLECTIONS.pagamentos).doc(paymentId):db().collection(COLLECTIONS.contas).doc(contaId); const snap=await refDoc.get(); if(!snap.exists||snap.data().clientePlataformaId!==tenantId())throw new Error("Registro não encontrado."); const field=paymentId?"comprovantes":"anexos"; const listFiles=Array.isArray(snap.data()[field])?snap.data()[field]:[]; const filtered=listFiles.filter(item=>item.path!==anexo.path); await refDoc.update({[field]:filtered,atualizadoEmTexto:nowIso(),atualizadoEm:serverTimestamp()}); if(storage())await storage().ref(anexo.path).delete().catch(()=>{}); await audit("REMOVER_ANEXO","CONTA",contaId,anexo,null,{pagamentoId}); return true;
  }

  function resumoRelatorios(accounts = [], payments = []) {
    const active=accounts.filter(a=>!["PAGA","CANCELADA"].includes(a.statusCalculado||normalizeStatus(a))); const sum=(list,field="saldoCentavos")=>list.reduce((n,x)=>n+Number(x[field]??x.valorCentavos??0),0); const group=(list,key,field)=>list.reduce((map,item)=>{const k=text(item[key])||"Não informado";map[k]=(map[k]||0)+Number(item[field]??item.valorCentavos??0);return map;},{});
    return {totalAbertoCentavos:sum(active),totalPagoCentavos:sum(payments,"valorEfetivoCentavos"),porCategoria:group(accounts,"categoriaNome","valorCentavos"),porFornecedor:group(accounts,"fornecedorNome","valorCentavos"),porEmpresa:group(accounts,"empresaNome","valorCentavos"),porCentroCusto:group(accounts,"centroCustoNome","valorCentavos"),porFormaPagamento:group(payments,"formaPagamento","valorEfetivoCentavos"),aPagarCentavos:sum(active.filter(a=>text(a.tipoMovimento||"PAGAR").toUpperCase()==="PAGAR")),aReceberCentavos:sum(active.filter(a=>text(a.tipoMovimento).toUpperCase()==="RECEBER"))};
  }

  async function registrarExportacao(formato, filtros = {}, quantidade = 0) {
    assertBase();
    const a=actor(),tenant=tenantId(),format=text(formato).toUpperCase();
    if(!["PDF","EXCEL"].includes(format)||!Number.isSafeInteger(quantidade)||quantidade<0)
      throw new Error("Formato ou quantidade da exportação inválidos.");
    const data={clientePlataformaId:tenant,formato:format,filtros,quantidade,usuarioAuthUid:a.authUid,usuarioNome:a.nome,criadoEmTexto:nowIso(),criadoEm:serverTimestamp()};
    const dbRef=db(),ref=dbRef.collection(COLLECTIONS.exportacoes).doc(),auditRef=dbRef.collection(COLLECTIONS.auditoria).doc(),batch=dbRef.batch();
    batch.set(ref,data);
    batch.set(auditRef,{clientePlataformaId:tenant,acao:"EXPORTAR_RELATORIO",entidadeTipo:"EXPORTACAO",entidadeId:ref.id,
      antes:null,depois:data,metadados:{},usuarioAuthUid:a.authUid,usuarioId:a.usuarioId,usuarioNome:a.nome,
      criadoEmTexto:data.criadoEmTexto,criadoEm:data.criadoEm});
    await batch.commit();
    return {id:ref.id,...data};
  }
  async function salvarOrcamento(input={},id="",options={}){
    const start=text(input.periodoInicio),end=text(input.periodoFim),limit=Math.abs(cents(input.limiteCentavos??input.limite));
    const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(dateAtNoon(v).getTime())&&isoDate(dateAtNoon(v))===v;
    if(!validDate(start)||!validDate(end)||end<start||!Number.isSafeInteger(limit)||limit<=0)
      throw Error("Informe período válido e limite positivo do orçamento.");
    const data={...referenceFields(input,id,["categoriaId","categoriaNome","centroCustoId","centroCustoNome"]),
      periodoInicio:start,periodoFim:end,limiteCentavos:limit};
    if(data.categoriaId)data.categoriaNome=text((await scopedReference(COLLECTIONS.categorias,data.categoriaId)).nome);
    if(data.centroCustoId)data.centroCustoNome=text((await scopedReference(COLLECTIONS.centrosCusto,data.centroCustoId)).nome);
    if(!id||own(input,"ativo"))data.ativo=input.ativo!==false;
    if(!id||own(input,"alertaPercentual1"))data.alertaPercentual1=Number(input.alertaPercentual1||80);
    if(!id||own(input,"alertaPercentual2"))data.alertaPercentual2=Number(input.alertaPercentual2||100);
    return saveReference(COLLECTIONS.orcamentos,"ORCAMENTO",data,id,options);
  }

  global.IntegroControleFinanceiro = Object.freeze({
    COLLECTIONS, MAX_FILE_BYTES, normalizeStatus, normalizeStatusV27, listarContas, listarPagamentos, listarFornecedores, listarCategorias, listarCentrosCusto, listarEmpresas, listarContasBancarias, listarRecorrencias, listarLembretes, listarAuditoria, listarHistoricoConta, listarSolicitacoes, listarOrcamentos, listarResponsaveis,
    criarConta, atualizarConta, registrarPagamento, cancelarConta, duplicarConta, salvarFornecedor, salvarCategoria, salvarCentroCusto, salvarEmpresa, salvarContaBancaria,
    criarParcelamento, criarRecorrencia, gerarOcorrenciasRecorrencia, salvarLembretes, prepararComprovantePagamento, anexarArquivo, removerArquivo, resumoRelatorios, recurrenceNext, recurrenceDate, recurrenceStart, nextNominalDate, isBusinessDay, adjustBusinessDay, registrarExportacao, salvarOrcamento
  });
})(window);
