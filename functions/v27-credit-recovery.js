"use strict";

const { createHash } = require("node:crypto");
const { hojeSP, normalizarStatus, texto } = require("./financial-core");

const { criarParcelasRecuperacao } = require("./recovery-installments");
const { criarRecebimentosRecuperacao } = require("./recovery-receipts");
const { buildNotification } = require("./notification-core");
const REMINDERS = [
  { key:"promessa", field:"lembretePromessaDia", title:"Promessa de pagamento" },
  { key:"acordo", field:"lembreteAcordoDia", title:"Vencimento de acordo" }
];
const dayIsValid = value => {
  if (typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+"T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10)===value;
};

const STATUS = "EM_RECUPERACAO";
const COL = "recuperacao_credito";
const LIMIT = 120;
const PAGE_SIZE = 24;
const SEARCH_WINDOW = 72;
const normalizedSearch = value => texto(value).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const id = val => typeof val === "string" && val.length <= 128 && /^[A-Za-z0-9_-]+$/.test(val) ? val : "";
// O ID da venda concatena empresa, caixa, cliente e operação. Validar o
// segmento inteiro, sem truncar ou normalizar, pois ele trava a venda selecionada.
const idVenda = val => typeof val === "string" && val.length > 0 && val.length <= 1400 &&
  val === val.trim() && !val.includes("/") && val !== "." && val !== ".." &&
  Buffer.byteLength(val, "utf8") <= 1500 ? val : "";
const tenantOf = data => texto(data?.clientePlataformaId);
const pending = d => d.ativo !== false && d.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(normalizarStatus(d.statusParcela || d.status));
const activeSale = d => d.ativo !== false && d.excluido !== true && !["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO","QUITADO","QUITADA","INATIVA","INATIVO",STATUS].includes(normalizarStatus(d.statusVenda || d.status));

// Relatório descritivo por CONTRATO; a contagem de contratos permanece o
// denominador. A publicação de cada grupo exige cinco clientes distintos,
// inclusive quando um cliente possui vários contratos no período.
function agregarPerfisRecuperacao(vendas, fichas) {
  const perfis={dimensoes:[],indisponivel:false,semClassificacao:0};
  const grupos={idade:new Map(),sexo:new Map(),regiao:new Map(),valor:new Map(),produto:new Map()};
  const add=(map,rotulo,inadimplente,clienteDistinto)=>{
    if(!rotulo||!clienteDistinto)return;
    const g=map.get(rotulo)||{grupo:rotulo,total:0,inadimplentes:0,adimplentes:0,clientes:new Set()};
    g.total++;
    if(inadimplente)g.inadimplentes++;else g.adimplentes++;
    g.clientes.add(clienteDistinto);
    map.set(rotulo,g);
  };
  for(const venda of vendas){
    const clienteUid=id(venda.clienteOperacionalId||venda.clienteId);
    const ficha=fichas.get(clienteUid),c=ficha||{};
    const estado=normalizarStatus(venda.statusVenda||venda.status),estadoCliente=normalizarStatus(c.statusCliente||c.status);
    const inad=Boolean(venda.recuperacaoCreditoId)||[STATUS,"INADIMPLENTE"].includes(estado);
    const adim=["QUITADO","QUITADA","EM_DIA","ADIANTADO"].includes(estado)||(["ATIVA","ATIVO"].includes(estado)&&["EM_DIA","ADIANTADO"].includes(estadoCliente));
    if(!inad&&!adim){perfis.semClassificacao++;continue;}
    // Só contar identidade confirmada no mesmo tenant. Cadastros distintos
    // com o mesmo CPF/CNPJ representam um único cliente para a privacidade.
    const doc=texto(c.documentoNormalizado).replace(/\D/g,"");
    const clienteDistinto=ficha&&clienteUid?([11,14].includes(doc.length)?"doc:"+doc:"id:"+clienteUid):"";
    const nascimento=texto(c.dataNascimento||c.nascimento).slice(0,10),diaVenda=texto(venda.dataVenda||venda.data).slice(0,10);
    if(dayIsValid(nascimento)&&dayIsValid(diaVenda)&&nascimento<=diaVenda){
      let idade=Number(diaVenda.slice(0,4))-Number(nascimento.slice(0,4))-(diaVenda.slice(5)<nascimento.slice(5)?1:0);
      const faixa=idade>=18&&idade<=120?(idade<25?"18–24":idade<35?"25–34":idade<45?"35–44":idade<55?"45–54":idade<65?"55–64":"65 ou mais"):"";
      add(grupos.idade,faixa,inad,clienteDistinto);
    }
    // Apenas declaração explícita do formulário; não inferir por nome, foto,
    // gênero legado ou qualquer dado indireto. Não informar não é uma classe.
    const sexo={FEMININO:"Feminino",MASCULINO:"Masculino",OUTRO:"Outro"};
    if(c.tipoCliente!=="PJ"&&doc.length===11&&Object.hasOwn(sexo,c.sexoDeclarado))
      add(grupos.sexo,sexo[c.sexoDeclarado],inad,clienteDistinto);
    const cidade=texto(c.cidade||c.endereco?.cidade).slice(0,80),uf=texto(c.uf||c.estado||c.endereco?.uf||c.endereco?.estado).slice(0,30);
    add(grupos.regiao,[cidade,uf].filter(Boolean).join(" / "),inad,clienteDistinto);
    const valor=venda.valorEmprestadoCentavos;
    if(Number.isSafeInteger(valor)&&valor>0)add(grupos.valor,valor<=50000?"Até R$ 500":valor<=100000?"R$ 501–1.000":valor<=200000?"R$ 1.001–2.000":"Acima de R$ 2.000",inad,clienteDistinto);
    // Preferir o snapshot imutável do contrato. Só aproveitar segmentação
    // legada que tenha sido vinculada explicitamente no cadastro.
    const produto=texto(venda.produtoId)&&texto(venda.produtoNome)?venda.produtoNome:
      texto(c.produtoId)&&texto(c.produtoNome)?c.produtoNome:"";
    add(grupos.produto,texto(produto).slice(0,80),inad,clienteDistinto);
  }
  // Não serializar os conjuntos de identificadores, inclusive dos grupos
  // suprimidos. Nenhum detalhe de grupo com menos de cinco clientes sai.
  perfis.dimensoes=Object.entries(grupos).map(([chave,map])=>({chave,grupos:[...map.values()]
    .filter(g=>g.clientes.size>=5)
    .sort((a,b)=>b.inadimplentes/b.total-a.inadimplentes/a.total||b.total-a.total)
    .map(({clientes,...g})=>({...g,taxaInadimplencia:Math.round(g.inadimplentes/g.total*10000)/100}))}));
  return perfis;
}

function criarRecuperacaoCredito({ db, functions, admin, diaAtual = hojeSP }) {
  const fail = (code, detail) => { throw new functions.https.HttpsError(code, detail); };
  const timestamp = () => admin.firestore.FieldValue.serverTimestamp();
  const recebimentos=criarRecebimentosRecuperacao({db,fail,timestamp,diaAtual});
  function isAuthorized(profile, uid) {
    const role = [profile.cargoChave, profile.tipoUsuario, profile.perfil, profile.cargoNome, profile.cargo].map(v=>normalizarStatus(v).replace(/\s+/g,"_")).find(r=>["MASTER_LOCAL","GERENTE","SUPERVISOR","FINANCEIRO","ADMINISTRATIVO","AUDITOR","VENDEDOR","MASTER_GLOBAL","USUARIO_INTEGRO","CAPTADOR"].includes(r));
    return role === "MASTER_LOCAL" && profile.authUid === uid && profile.acessoLiberado === true &&
      profile.ativo !== false && profile.excluido !== true && profile.empresaBloqueada !== true &&
      !["BLOQUEADO","INATIVO","SUSPENSO"].includes(normalizarStatus(profile.status)) && Boolean(id(tenantOf(profile)));
  }
  function authorized(profile,uid) {
    if (!isAuthorized(profile,uid)) fail("permission-denied", "Recuperação de Crédito disponível somente para o Master Local nesta etapa.");
    return { uid, tenant: tenantOf(profile) };
  }
  function amount(value, label) {
    if (!Number.isSafeInteger(value) || value < 0) fail("failed-precondition", label+" não tem valor em centavos comprovado.");
    return value;
  }
  const keyFor = (tenant, clientId) => createHash("sha256").update(JSON.stringify([tenant,clientId])).digest("hex");
  const publicCase = (docId, item) => ({
    id:docId, clienteId:item.clienteId, clienteNome:item.clienteNome, vendedorNome:item.vendedorNome, equipeNome:item.equipeNome || "",
    saldoDevedorCentavos:item.saldoDevedorCentavos, parcelasVencidas:item.parcelasVencidas,
    saldoAcordoCentavos:item.saldoAcordoCentavos??null, recebidoCentavos:item.recebidoCentavos??0,
    status:item.status, diaEncaminhamento:item.diaEncaminhamento, motivo:item.motivo,
    ...(item.documento?{documento:item.documento}:{}),...(item.telefone?{telefone:item.telefone}:{}),
    ...(Number.isSafeInteger(item.diasAtraso)?{diasAtraso:item.diasAtraso}:{}),
    ...(Array.isArray(item.vendedores)?{vendedores:item.vendedores}:{}),
    proposta:item.propostaPendente===true && item.proposta ? {dia:item.proposta.dia,
      valorCentavos:item.proposta.valorCentavos,condicoes:item.proposta.condicoes,versao:item.proposta.versao,quantidade:item.proposta.quantidade??1,frequencia:item.proposta.frequencia??"UNICA"} : null,
    propostaVersao:item.proposta?.versao ?? 0,
    promessa:item.promessa ? {dia:item.promessa.dia, observacao:item.promessa.observacao, versao:item.promessa.versao} : null,
    acordo:item.acordo ? {dia:item.acordo.dia, valorCentavos:item.acordo.valorCentavos, condicoes:item.acordo.condicoes,quantidade:item.acordo.quantidade??null,frequencia:item.acordo.frequencia??null} : null
  });

  function clienteEmCaso(client,caseId){
    return client.recuperacaoCreditoId===caseId||(client.recuperacaoLiberada===true&&client.ultimaRecuperacaoCreditoId===caseId&&!client.recuperacaoCreditoId);
  }
  function politicaInadimplencia(config,actor){
    const p=tenantOf(config)===actor.tenant?config.clientes?.inadimplenciaRecuperacao:null;
    if(p?.ativo!==true)return null;
    const penalidade=p.penalidadeScore, dias=p.bloqueioDias;
    if(!Number.isInteger(penalidade)||penalidade<0||penalidade>100||!Number.isInteger(dias)||dias<0||dias>3650)
      fail("failed-precondition","Política de recuperação inválida. Revise as configurações.");
    return {penalidade,dias,permitirAutorizacao:p.permitirAutorizacao===true};
  }
  function acrescentarDias(dia,dias){
    const d=new Date(dia+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+dias);return d.toISOString().slice(0,10);
  }
  function identidadeCliente(client={}){
    return {documento:texto(client.documentoNormalizado||client.documento||client.cpfCnpj).slice(0,30),
      telefone:texto(client.telefonePrincipal||client.telefone||client.celular||client.whatsapp||client.telefones?.[0]?.numero).slice(0,50)};
  }
  function atrasoDesde(dia,hoje){
    if(!dayIsValid(dia)||!dayIsValid(hoje))return null;
    return Math.max(0,Math.round((Date.parse(hoje+"T00:00:00Z")-Date.parse(dia+"T00:00:00Z"))/86400000));
  }
  async function atrasoCaso(item,actor,read){
    if(item.status==="ACORDO_QUITADO"||item.saldoDevedorCentavos===0)return 0;
    const hoje=diaAtual();
    if(Array.isArray(item.parcelasAcordo)&&item.parcelasAcordo.length){
      const datas=item.parcelasAcordo.filter(x=>x.pagoCentavos<x.valorCentavos&&dayIsValid(x.dia)).map(x=>x.dia).sort();
      return datas.length?atrasoDesde(datas[0],hoje):0;
    }
    if(dayIsValid(item.primeiroVencimentoEmAberto))return atrasoDesde(item.primeiroVencimentoEmAberto,hoje);
    if(!idVenda(item.vendaId))return null;
    const snap=await read(db.collection("parcelas").where("vendaId","==",item.vendaId).limit(LIMIT+1));
    if(snap.docs.length>LIMIT||!snap.docs.length)return null;
    const datas=[];
    for(const d of snap.docs){
      const parcel=d.data();
      if(tenantOf(parcel)!==actor.tenant||[parcel.clienteId,parcel.clienteOperacionalId].filter(Boolean).some(k=>k!==item.clienteId))return null;
      if(!pending(parcel))continue;
      const valor=parcel.valorParcelaCentavos??parcel.valorCentavos,pago=parcel.valorPagoCentavos??parcel.totalPagoCentavos??0;
      const vence=texto(parcel.vencimento||parcel.dataVencimento).slice(0,10);
      if(!Number.isSafeInteger(valor)||!Number.isSafeInteger(pago)||pago>valor)return null;
      if(valor>pago){if(!dayIsValid(vence))return null;datas.push(vence);}
    }
    return datas.length?atrasoDesde(datas.sort()[0],hoje):null;
  }
  async function casosMesmoDocumento(client,item,caseId,actor,read){
    const documento=identidadeCliente(client).documento.replace(/\D/g,"");
    const casos=new Map([[caseId,{id:caseId,clienteId:item.clienteId,vendedorNome:texto(item.vendedorNome),vendedorOrigemAuthUid:item.vendedorOrigemAuthUid||"",saldoDevedorCentavos:item.saldoDevedorCentavos,saldoAcordoCentavos:item.saldoAcordoCentavos??null,status:item.status}]]);
    let limitado=false;
    if([11,14].includes(documento.length)){
      const snap=await read(db.collection("clientes_operacionais").where("clientePlataformaId","==",actor.tenant).where("documentoNormalizado","==",documento).limit(11));
      limitado=snap.docs.length>10;
      await Promise.all(snap.docs.slice(0,10).map(async doc=>{
        const ficha=doc.data();const vinculo=id(ficha.recuperacaoCreditoId);
        if(!vinculo||vinculo===caseId||tenantOf(ficha)!==actor.tenant||ficha.excluido===true)return;
        const caso=(await read(db.collection(COL).doc(vinculo))).data();
        if(!caso||tenantOf(caso)!==actor.tenant||caso.clienteId!==doc.id||!Number.isSafeInteger(caso.saldoDevedorCentavos))return;
        casos.set(vinculo,{id:vinculo,clienteId:doc.id,vendedorNome:texto(caso.vendedorNome),vendedorOrigemAuthUid:caso.vendedorOrigemAuthUid||"",saldoDevedorCentavos:caso.saldoDevedorCentavos,saldoAcordoCentavos:caso.saldoAcordoCentavos??null,status:caso.status});
      }));
    }
    return {casos:[...casos.values()],limitado};
  }
  async function historicoCliente(client,item,actor,read){
    const snap=await read(db.collection("vendas").where("clientePlataformaId","==",actor.tenant).where("clienteOperacionalId","==",item.clienteId).limit(51));
    const vendas=snap.docs.map(d=>({id:d.id,...d.data()})).filter(x=>tenantOf(x)===actor.tenant&&x.excluido!==true);
    vendas.sort((a,b)=>texto(b.dataVenda||b.data||b.criadoEmTexto).localeCompare(texto(a.dataVenda||a.data||a.criadoEmTexto)));
    return {vendas:vendas.slice(0,20).map(v=>({id:v.id,data:texto(v.dataVenda||v.data).slice(0,10),vendedorNome:texto(v.vendedorNome),status:texto(v.statusVenda||v.status),valorCentavos:Number.isSafeInteger(v.valorTotalVendaCentavos)?v.valorTotalVendaCentavos:null,saldoCentavos:Number.isSafeInteger(v.saldoDevedorCentavos)?v.saldoDevedorCentavos:null})),limitado:snap.docs.length>50||vendas.length>20};
  }

  function caseData(snap,actor) {
    const item=snap.data();
    if (!item || tenantOf(item)!==actor.tenant || !id(item.clienteId)) fail("not-found","Caso não encontrado nesta empresa.");
    return item;
  }

  async function caseAction(data,uid,profile) {
    const caseId=id(data.casoId);
    if (!caseId) fail("invalid-argument","Caso inválido.");
    const ref=db.collection(COL).doc(caseId);
    return db.runTransaction(async tx=>{
      const actor=authorized((await tx.get(profile)).data()||{},uid);
      const item=caseData(await tx.get(ref),actor);
      const clientRef=db.collection("clientes_operacionais").doc(item.clienteId);
      const client=(await tx.get(clientRef)).data();
      if (!client || tenantOf(client)!==actor.tenant || (!clienteEmCaso(client,caseId)&&!(data.acao==="DETALHE"&&item.status==="ACORDO_QUITADO")) || client.excluido===true)
        fail("failed-precondition","O vínculo com o cadastro do cliente mudou.");
      if (data.acao==="DETALHE") {
        const scoreRaw=client.score ?? client.scoreAtual;
        const score=(typeof scoreRaw==="number" || (typeof scoreRaw==="string" && scoreRaw.trim()))?Number(scoreRaw):NaN;
        const read=ref=>tx.get(ref);
        const [diasAtraso,relacionados,historico]=await Promise.all([atrasoCaso(item,actor,read),casosMesmoDocumento(client,item,caseId,actor,read),historicoCliente(client,item,actor,read)]);
        const identidade=identidadeCliente(client);
        const vendedores=[...new Set(relacionados.casos.map(c=>c.vendedorNome).filter(Boolean))];
        let vendedoresDisponiveis=[];
        if(data.incluirDestinos===true){
          const users=await tx.get(db.collection("usuarios").where("clientePlataformaId","==",actor.tenant).limit(501));
          if(users.docs.length>500)fail("failed-precondition","A lista de vendedores excede o limite de seleção.");
          vendedoresDisponiveis=users.docs.map(doc=>doc.data()).filter(u=>tenantOf(u)===actor.tenant&&id(u.authUid)&&u.ativo!==false&&u.excluido!==true&&u.acessoLiberado===true&&u.empresaBloqueada!==true&&[u.cargoChave,u.cargo,u.perfil,u.tipoUsuario].some(k=>normalizarStatus(k)==="VENDEDOR")&&!["INATIVO","BLOQUEADO","SUSPENSO"].includes(normalizarStatus(u.status))).map(u=>({id:u.authUid,nome:texto(u.nome||u.nomeCompleto)})).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
        }
        return {vendedoresDisponiveis,destinosConsultados:data.incluirDestinos===true,recuperacaoLiberada:client.recuperacaoLiberada===true&&client.ultimaRecuperacaoCreditoId===caseId,bloqueioVendaRecuperacaoAte:client.bloqueioVendaRecuperacaoAte||"",caso:publicCase(caseId,{...item,...identidade,diasAtraso,vendedores}),historico,casosRelacionados:relacionados.casos,vinculosLimitados:relacionados.limitado,cliente:{
          documento:identidade.documento,
          nome:texto(client.nome||client.nomeCompleto||client.razaoSocial||item.clienteNome).slice(0,180),
          telefone:texto(client.telefonePrincipal||client.telefone||client.celular||client.whatsapp||
            client.telefones?.[0]?.numero).slice(0,50),email:texto(client.email||client.emailPrincipal).slice(0,180),
          score:Number.isFinite(score)?Math.max(0,Math.min(100,score)):null
        },parcelas:Array.isArray(item.parcelasAcordo)?item.parcelasAcordo:[],hoje:diaAtual(),...await recebimentos.details(tx,ref,actor.tenant,data.recebimentosCursor)};
      }
      if(data.acao==="LIBERAR_CADASTRO_QUITADO"){
        if(item.status!=="ACORDO_QUITADO"||item.saldoDevedorCentavos!==0)fail("failed-precondition","Somente acordo integralmente quitado pode liberar o cadastro.");
        if(client.recuperacaoLiberada===true&&client.ultimaRecuperacaoCreditoId===caseId&&!client.recuperacaoCreditoId)return publicCase(caseId,item);
        const seller=id(data.vendedorDestinoAuthUid);
        if(!seller)fail("invalid-argument","Selecione o vendedor responsável.");
        const usuario=(await tx.get(db.collection("usuarios").doc(seller))).data();
        const papel=[usuario?.cargoChave,usuario?.cargo,usuario?.perfil,usuario?.tipoUsuario].map(normalizarStatus);
        if(!usuario||tenantOf(usuario)!==actor.tenant||usuario.authUid!==seller||!papel.includes("VENDEDOR")||usuario.ativo===false||usuario.excluido===true||usuario.acessoLiberado!==true||usuario.empresaBloqueada===true||["INATIVO","BLOQUEADO","SUSPENSO"].includes(normalizarStatus(usuario.status)))
          fail("failed-precondition","Vendedor selecionado sem vínculo ativo.");
        const equipe=texto(usuario.equipeId);
        if(!equipe)fail("failed-precondition","O vendedor precisa pertencer a uma equipe ativa.");
        tx.update(clientRef,{recuperacaoCreditoId:"",ultimaRecuperacaoCreditoId:caseId,recuperacaoLiberada:true,autorizacaoVendaRecuperacao:null,statusCliente:"QUITADO",status:"QUITADO",statusAtendimento:"CONVERTIDO",
          saldoDevedorCentavos:0,saldoDevedor:0,saldo:0,possuiVendaAtiva:false,vendaAtivaId:null,vendedorAuthUid:seller,vendedorUid:seller,vendedorId:texto(usuario.id||seller),vendedorNome:texto(usuario.nome||usuario.nomeCompleto),equipeId:equipe,equipeNome:texto(usuario.equipeNome),atualizadoEm:timestamp()});
        tx.create(ref.collection("eventos").doc(),{acao:data.acao,clientePlataformaId:actor.tenant,autorAuthUid:uid,vendedorDestinoAuthUid:seller,registradoEm:timestamp()});
        return publicCase(caseId,item);
      }
      if(data.acao==="REGISTRAR_RECEBIMENTO_RATEADO"){
        const op=id(data.operacaoId),ids=Array.isArray(data.casosIds)?[...new Set(data.casosIds.map(id))].sort():[];
        const valor=data.valorCentavos;
        if(!op||ids.length<2||ids.length>10||ids.some(k=>!k)||!ids.includes(caseId)||!Number.isSafeInteger(valor)||valor<=0||!["PIX","DINHEIRO","TRANSFERENCIA","OUTRO"].includes(data.meio))fail("invalid-argument","Confira valor, casos e forma do rateio.");
        const documento=identidadeCliente(client).documento.replace(/\D/g,"");
        if(![11,14].includes(documento.length))fail("failed-precondition","Documento completo obrigatório para ratear casos.");
        const grupoRef=ref.collection("rateios").doc(op),grupo=(await tx.get(grupoRef)).data();
        if(grupo){
          if(tenantOf(grupo)!==actor.tenant||grupo.valorCentavos!==valor||grupo.meio!==data.meio||JSON.stringify(grupo.casosIds)!==JSON.stringify(ids))fail("already-exists","Identificador usado para outro rateio.");
          return {caso:publicCase(caseId,item),rateio:grupo.alocacoes,repetido:true};
        }
        const casos=await Promise.all(ids.map(async cid=>{
          const cRef=db.collection(COL).doc(cid),c=caseData(await tx.get(cRef),actor);
          const ficha=(await tx.get(db.collection("clientes_operacionais").doc(c.clienteId))).data();
          if(!ficha||tenantOf(ficha)!==actor.tenant||ficha.excluido===true||ficha.recuperacaoCreditoId!==cid||identidadeCliente(ficha).documento.replace(/\D/g,"")!==documento)
            fail("failed-precondition","Os casos não pertencem ao mesmo documento desta empresa.");
          if(c.status!=="ACORDO_FORMALIZADO"||!id(c.vendedorOrigemAuthUid)||!Number.isSafeInteger(c.saldoAcordoCentavos)||c.saldoAcordoCentavos<=0)
            fail("failed-precondition","Todos os casos do rateio precisam de acordo em aberto e vendedor identificado.");
          return {cid,ref:cRef,item:c,saldo:c.saldoAcordoCentavos,client:ficha,clientRef:db.collection("clientes_operacionais").doc(c.clienteId)};
        }));
        const total=casos.reduce((sum,c)=>sum+c.saldo,0);
        if(!Number.isSafeInteger(total)||valor>total||(data.quitarTotal===true&&valor!==total))fail("failed-precondition","O saldo dos acordos mudou. Atualize antes de ratear.");
        const totalBig=BigInt(total),v=BigInt(valor);
        const aloc=casos.map(c=>({...c,valor:Number(v*BigInt(c.saldo)/totalBig),resto:v*BigInt(c.saldo)%totalBig}));
        let falta=valor-aloc.reduce((sum,c)=>sum+c.valor,0);
        aloc.sort((a,b)=>a.resto===b.resto?a.cid.localeCompare(b.cid):a.resto>b.resto?-1:1);
        for(const c of aloc){if(falta>0){c.valor++;falta--;}}
        if(falta||aloc.some(c=>c.valor>c.saldo))fail("failed-precondition","Rateio não conciliado.");
        const reservas=new Map(),prepared=[];
        for(const c of aloc.filter(c=>c.valor>0)){
          const childId=createHash("sha256").update(JSON.stringify([caseId,op,c.cid])).digest("hex");
          const plan=await recebimentos.executar({tx,ref:c.ref,item:c.item,actor,publicCase,client:c.client,clientRef:c.clientRef,defer:true,saldosReservados:reservas,data:{
            acao:"REGISTRAR_RECEBIMENTO",modo:"SALDO",modoDestino:"VENDEDOR",destinoEsperado:"REPASSE_VENDEDOR",
            vendedorDestinoAuthUid:c.item.vendedorOrigemAuthUid,valorCentavos:c.valor,meio:data.meio,operacaoId:childId,rateioId:op
          }});
          if(!plan?.apply)fail("failed-precondition","Rateio parcialmente registrado; confira os comprovantes.");
          prepared.push({c,plan,childId});
        }
        const detalhes=prepared.map(({c,childId})=>({casoId:c.cid,vendedorAuthUid:c.item.vendedorOrigemAuthUid,valorCentavos:c.valor,recebimentoId:childId}));
        // Leituras concluídas; cada repasse usa o saldo acumulado reservado do
        // caixa, e todas as baixas, comprovantes e lançamentos confirmam juntos.
        prepared.forEach(({plan})=>plan.apply());
        tx.create(grupoRef,{clientePlataformaId:actor.tenant,casosIds:ids,valorCentavos:valor,meio:data.meio,alocacoes:detalhes,criadoEm:timestamp(),autorAuthUid:actor.uid});
        const principal=prepared.find(x=>x.c.cid===caseId)?.plan.resultado.caso||publicCase(caseId,item);
        return {caso:principal,rateio:detalhes};
      }
      if(["REGISTRAR_RECEBIMENTO","ESTORNAR_RECEBIMENTO"].includes(data.acao))return recebimentos.executar({tx,ref,item,actor,data,publicCase,client,clientRef});
      if(data.acao==="CADASTRAR_CRONOGRAMA"){
        const original=item.acordo, saldo=amount(item.saldoDevedorCentavos,"Saldo do caso");
        if(!original || item.status!=="ACORDO_FORMALIZADO" || data.confirmo!==true || !saldo)
          fail("failed-precondition","Confirme os termos do acordo original.");
        if(Array.isArray(item.parcelasAcordo)&&item.parcelasAcordo.length){
          if(original.quantidade===data.quantidade&&original.frequencia===data.frequencia)return publicCase(caseId,item);
          fail("already-exists","O acordo já tem cronograma.");
        }
        if(!Number.isSafeInteger(original.valorCentavos)||original.valorCentavos>saldo)
          fail("failed-precondition","O valor do acordo antigo não confere com o saldo do caso.");
        let plano;
        try{plano=criarParcelasRecuperacao({dia:original.dia,valorCentavos:original.valorCentavos,quantidade:data.quantidade,frequencia:data.frequencia});}
        catch(error){fail("invalid-argument",error.message);}
        const patch={acordo:{...original,quantidade:data.quantidade,frequencia:data.frequencia},parcelasAcordo:plano,
          saldoOriginalCentavos:saldo,saldoAcordoCentavos:original.valorCentavos,recebidoCentavos:0,
          lembreteAcordoDia:plano.find(p=>p.dia>=diaAtual())?.dia??null,atualizadoEm:timestamp()};
        tx.create(ref.collection("eventos").doc("cronograma"),{acao:data.acao,clientePlataformaId:actor.tenant,
          autorAuthUid:uid,registradoEm:timestamp(),quantidade:data.quantidade,frequencia:data.frequencia});
        tx.update(ref,patch);
        return publicCase(caseId,{...item,...patch});
      }
      const isAgreement=data.acao==="FORMALIZAR_ACORDO";
      const isOffer=data.acao==="REGISTRAR_PROPOSTA";
      const cancelling=data.acao==="RETIRAR_PROPOSTA";
      const usingTerms=isAgreement||isOffer;
      const hoje=diaAtual(), saldo=amount(item.saldoDevedorCentavos,"Saldo do caso");
      const proposal=item.proposta, proposalVersion=proposal?.versao??0;
      const notes=usingTerms?data.condicoes:(data.observacao??"");
      if(typeof notes!=="string" || notes.trim().length>500 || ((usingTerms||cancelling)&&notes.trim().length<3))
        fail("invalid-argument",usingTerms||cancelling?"Informe um texto de 3 a 500 caracteres.":"A observação deve ter até 500 caracteres.");
      const observation=notes.trim();
      const quantidade=data.quantidade??1, frequencia=data.frequencia??"UNICA";
      const sameTerms=entry=>entry?.dia===data.dia && entry.valorCentavos===data.valorCentavos && entry.condicoes===observation &&
        (entry.quantidade??1)===quantidade && (entry.frequencia??"UNICA")===frequencia;
      if(isAgreement && item.acordo) {
        if(sameTerms(item.acordo))return publicCase(caseId,item);
        fail("already-exists","Já existe um acordo formalizado neste caso.");
      }
      if (!["A_NEGOCIAR","ACORDO_FORMALIZADO"].includes(item.status) || !saldo)
        fail("failed-precondition","Este caso não está aberto para negociação.");
      if ((isOffer||cancelling) && item.acordo)
        fail("failed-precondition","O acordo foi formalizado. A proposta não pode ser alterada.");
      if (isOffer && item.propostaPendente===true && sameTerms(proposal))return publicCase(caseId,item);
      if (cancelling && item.propostaPendente===false && proposal?.retiradaObservacao===observation &&
          data.versaoPropostaEsperada===proposalVersion-1)return publicCase(caseId,item);
      if ((isOffer||cancelling||(isAgreement&&proposal)) &&
          (!Number.isSafeInteger(data.versaoPropostaEsperada)||data.versaoPropostaEsperada!==proposalVersion))
        fail("failed-precondition","A proposta mudou. Reabra o caso e confira as condições.");
      if (!cancelling && (!dayIsValid(data.dia) || data.dia<hoje))
        fail("invalid-argument","Informe uma data válida, a partir de hoje.");
      if (usingTerms && (!Number.isSafeInteger(data.valorCentavos)||data.valorCentavos<1||data.valorCentavos>saldo))
        fail("invalid-argument","Informe um valor maior que zero e até o saldo em aberto.");
      let plano;
      if(usingTerms){
        try{plano=criarParcelasRecuperacao({dia:data.dia,valorCentavos:data.valorCentavos,quantidade,frequencia});}
        catch(error){fail("invalid-argument",error.message);}
      }
      const base={dia:data.dia,registradoPorAuthUid:uid,registradoEm:timestamp()};
      let patch,eventId,eventFields;
      if (cancelling) {
        if(item.propostaPendente!==true||!proposal)fail("failed-precondition","Não há proposta ativa para retirar.");
        patch={propostaPendente:false,proposta:{...proposal,versao:proposalVersion+1,retiradaObservacao:observation}};
        eventId="proposta-"+patch.proposta.versao;eventFields={observacao:observation};
      } else if (isOffer) {
        patch={propostaPendente:true,proposta:{...base,valorCentavos:data.valorCentavos,condicoes:observation,quantidade,frequencia,versao:proposalVersion+1}};
        eventId="proposta-"+patch.proposta.versao;eventFields={proposta:patch.proposta};
      } else if(isAgreement) {
        if(item.propostaPendente===true && !sameTerms(proposal))
          fail("failed-precondition","Revise a proposta antes de formalizar condições diferentes.");
        // Cria somente o cronograma de Recuperação; não toca nas parcelas da venda nem no caixa.
        patch={status:"ACORDO_FORMALIZADO",acordo:{...base,valorCentavos:data.valorCentavos,condicoes:observation,quantidade,frequencia,
          ...(item.propostaPendente===true?{propostaVersao:proposalVersion}:{})},propostaPendente:false,parcelasAcordo:plano,saldoOriginalCentavos:saldo,saldoAcordoCentavos:data.valorCentavos,recebidoCentavos:0,lembreteAcordoDia:data.dia};
        eventId="acordo";eventFields={acordo:patch.acordo};
      } else {
        const previous=item.promessa;
        if (previous?.dia===data.dia && previous.observacao===observation) return publicCase(caseId,item);
        const version=previous?.versao ?? 0;
        if (data.versaoEsperada!==version) fail("failed-precondition","A promessa mudou. Reabra o caso para conferir a data.");
        patch={promessa:{...base,observacao:observation,versao:version+1},
          lembretePromessaDia:previous?.dia===data.dia?item.lembretePromessaDia??null:data.dia};
        eventId="promessa-"+patch.promessa.versao;eventFields={promessa:patch.promessa};
      }
      tx.create(ref.collection("eventos").doc(eventId),{
        acao:data.acao,clientePlataformaId:actor.tenant,autorAuthUid:uid,
        registradoEm:timestamp(),...eventFields
      });
      tx.update(ref,{...patch,atualizadoEm:timestamp()});
      return publicCase(caseId,{...item,...patch});
    });
  }

  async function processarLembretes(writeDb=db) {
    const today=diaAtual();
    let enviados=0;
    for(const {key,field,title} of REMINDERS) {
      // Limita o trabalho por execução. Só ficam na consulta datas pendentes.
      const pending=await writeDb.collection(COL).where(field,">=","0001-01-01").where(field,"<=",today).limit(200).get();
      for(let i=0;i<pending.docs.length;i+=10) {
        const results=await Promise.all(pending.docs.slice(i,i+10).map(doc=>writeDb.runTransaction(async tx=>{
          const current=(await tx.get(doc.ref)).data();
          const due=current?.[field], entry=current?.[key];
          if(!dayIsValid(due)||due>today)return false;
          const uid=id(entry?.registradoPorAuthUid), tenant=id(tenantOf(current));
          const schedule=key==="acordo" && Array.isArray(current?.parcelasAcordo)?current.parcelasAcordo:null;
          const installment=schedule?.find(p=>p.dia===due && p.pagoCentavos<p.valorCentavos);
          const nextDue=schedule?.find(p=>p.dia>due && p.pagoCentavos<p.valorCentavos)?.dia??null;
          if(schedule && !installment){tx.update(doc.ref,{[field]:nextDue});return false;}
          if(!uid||!tenant||(!schedule&&entry?.dia!==due)||!["A_NEGOCIAR","ACORDO_FORMALIZADO"].includes(current.status)||
             !Number.isSafeInteger(current.saldoDevedorCentavos)||current.saldoDevedorCentavos<=0){
            tx.update(doc.ref,{[field]:null});return false;
          }
          const user=(await tx.get(writeDb.collection("usuarios").doc(uid))).data()||{};
          if (!isAuthorized(user,uid)||tenantOf(user)!==tenant){
            tx.update(doc.ref,{[field]:null});return false;
          }
          const eventId="RECUPERACAO:"+doc.id+":"+key+":"+due+":"+(entry.versao??1);
          const payload=buildNotification({
            destinatarioAuthUid:uid,tenantId:tenant,eventoId:eventId,tipo:"RECUPERACAO_LEMBRETE",
            categoria:"RECUPERACAO_CREDITO",titulo:title,
            mensagem:(due===today?"A data combinada é hoje.":"A data combinada passou: "+due.split("-").reverse().join("/")+".")+
              (installment?" Parcela "+installment.numero+" de "+schedule.length+".":"")+" Abra a Recuperação de Crédito para conferir o caso.",
            origemModulo:"RECUPERACAO_CREDITO",origemTipo:"RECUPERACAO_CREDITO",origemId:doc.id,
            entidadeTipo:"RECUPERACAO_CREDITO",entidadeId:doc.id,
            rota:{tela:"clientes",modulo:"RECUPERACAO_CREDITO",acao:"ABRIR_CASO_RECUPERACAO",entidadeId:doc.id,aba:key},
            criadoPorAuthUid:"SISTEMA",criadoPorNome:"ÍNTEGRO"
          },timestamp);
          const target=writeDb.collection("notificacoes").doc(payload.id);
          const existing=await tx.get(target);
          if (existing.exists && (existing.data().idempotencyKey!==payload.data.idempotencyKey ||
              tenantOf(existing.data())!==tenant || existing.data().destinatarioAuthUid!==uid))
            throw new Error("Conflito no identificador do lembrete.");
          if(!existing.exists)tx.create(target,payload.data);
          tx.update(doc.ref,{[field]:nextDue});
          return !existing.exists;
        })));
        enviados+=results.filter(Boolean).length;
      }
    }
    return {enviados};
  }

  async function executar(data, ctx) {
    const uid = id(ctx?.auth?.uid);
    if (!uid) fail("unauthenticated","Entre novamente no Íntegro.");
    const profile = db.collection("usuarios").doc(uid);
    if (["DETALHE","FORMALIZAR_ACORDO","REGISTRAR_PROMESSA","REGISTRAR_PROPOSTA","RETIRAR_PROPOSTA","REGISTRAR_RECEBIMENTO","REGISTRAR_RECEBIMENTO_RATEADO","ESTORNAR_RECEBIMENTO","CADASTRAR_CRONOGRAMA","LIBERAR_CADASTRO_QUITADO"].includes(data?.acao)) return caseAction(data,uid,profile);
    if (data?.acao === "CANDIDATOS") {
      const actor=authorized((await profile.get()).data()||{},uid);
      const after=data.cursor ? id(data.cursor) : "";
      if(data.cursor && !after)fail("invalid-argument","Página inválida.");
      let q=db.collection("clientes_operacionais").where("clientePlataformaId","==",actor.tenant)
        .where("statusCliente","==","INADIMPLENTE").orderBy(admin.firestore.FieldPath.documentId());
      if(after)q=q.startAfter(after);
      const result=await q.limit(61).get(), first=result.docs.slice(0,60);
      return { itens:first.map(d=>({ ...d.data(), id:d.id })).filter(c=>!c.recuperacaoCreditoId &&
        c.ativo!==false && c.excluido!==true && Number.isSafeInteger(c.saldoDevedorCentavos) && c.saldoDevedorCentavos>0)
        .map(c=>({id:c.id,nome:texto(c.nome||c.nomeCompleto||c.apelido),saldoDevedorCentavos:c.saldoDevedorCentavos})),
        cursor:result.docs.length>60 ? first.at(-1).id : "" };
    }
    // Consulta analítica somente leitura. A data é a do encaminhamento, não
    // a do caixa da venda original; nunca atribuir a transferência a um pagamento.
    if (data?.acao === "JORNADA_EQUIPE") {
      const actor=authorized((await profile.get()).data()||{},uid);
      const equipe=id(data.equipeId), dia=data.dia;
      if(!equipe||!dayIsValid(dia))fail("invalid-argument","Informe equipe e data válidas.");
      const result=await db.collection(COL).where("clientePlataformaId","==",actor.tenant)
        .where("equipeOrigemId","==",equipe).where("diaEncaminhamento","==",dia).limit(1001).get();
      if(result.size>1000)fail("failed-precondition","A jornada excede o limite de consulta.");
      return {itens:result.docs.map(doc=>{
        const item=doc.data();
        return {id:doc.id,clienteNome:texto(item.clienteNome),vendedorNome:texto(item.vendedorNome),
          vendedorOrigemAuthUid:item.vendedorOrigemAuthUid||"",vendaId:item.vendaId,
          valorEncaminhadoCentavos:amount(item.saldoOriginalCentavos??item.saldoDevedorCentavos,"Valor encaminhado"),
          saldoAtualCentavos:amount(item.saldoDevedorCentavos,"Saldo atual"),status:item.status};
      })};
    }
    if(data?.acao==="DASHBOARD_CORTES"){
      const actor=authorized((await profile.get()).data()||{},uid),inicio=data.inicio,fim=data.fim,hoje=diaAtual(),MAX=5000;
      if(!dayIsValid(inicio)||!dayIsValid(fim)||inicio>fim||fim>hoje||atrasoDesde(inicio,fim)>365)fail("invalid-argument","Selecione até 366 dias, sem datas futuras.");
      // Somente consulta explícita/recorte histórico, escopo da empresa e teto
      // de leituras. A rota não modifica casos, pagamentos nem caixas.
      const [casos,recibos]=await db.runTransaction(async tx=>Promise.all([
        tx.get(db.collection(COL).where("clientePlataformaId","==",actor.tenant).limit(MAX+1)),
        tx.get(db.collectionGroup("recebimentos").where("clientePlataformaId","==",actor.tenant).where("dia","<=",hoje).limit(MAX+1))
      ]),{readOnly:true});
      if(casos.size>MAX||recibos.size>MAX)fail("failed-precondition","Histórico excede a consulta de cortes; não é seguro exibir um saldo parcial.");
      const c=casos.docs.map(d=>({...d.data(),id:d.id}));
      const r=recibos.docs.filter(d=>d.ref.parent.parent?.parent.id===COL).map(d=>{
        const v=d.data(),parent=d.ref.parent.parent;
        if(tenantOf(v)!==actor.tenant||parent.id!==v.casoId)fail("failed-precondition","Recebimento sem vínculo conciliável.");
        return {...v,id:d.ref.path};
      });
      try{return {serie:require("./recovery-dashboard-cuts").calcularCortesRecuperacao({casos:c,receipts:r,inicio,fim,hoje})};}
      catch(_){fail("failed-precondition","Histórico da inadimplência não conciliável para as datas selecionadas.");}
    }
    if(data?.acao==="RELATORIOS"){
      const actor=authorized((await profile.get()).data()||{},uid);
      const inicio=data.inicio,fim=data.fim,busca=data.busca??"";
      if(!dayIsValid(inicio)||!dayIsValid(fim)||inicio>fim||typeof busca!=="string"||busca.length>100)fail("invalid-argument","Selecione o período do relatório e confira a busca.");
      const dias=atrasoDesde(inicio,fim)+1;
      if(dias>366)fail("invalid-argument","Selecione um intervalo de até 366 dias.");
      const casos=db.collection(COL).where("clientePlataformaId","==",actor.tenant),MAX=5000;
      const [receipts,coorte,acordos,vendas]=await Promise.all([
        db.collectionGroup("recebimentos").where("clientePlataformaId","==",actor.tenant).where("dia",">=",inicio).where("dia","<=",fim).limit(MAX+1).get(),
        casos.where("diaEncaminhamento",">=",inicio).where("diaEncaminhamento","<=",fim).limit(MAX+1).get(),
        casos.where("status","==","ACORDO_FORMALIZADO").limit(MAX+1).get(),
        db.collection("vendas").where("clientePlataformaId","==",actor.tenant).where("dataVenda",">=",inicio).where("dataVenda","<=",fim).limit(MAX+1).get()
      ]);
      if([receipts,coorte,acordos,vendas].some(s=>s.docs.length>MAX))fail("failed-precondition","O relatório excede o limite de registros. Selecione um período menor.");
      // O recorte é comum a todos os indicadores. Buscar por cliente não
      // pode alterar apenas o numerador e manter o denominador global.
      let recebimentosPeriodo=receipts.docs.filter(doc=>{
        const d=doc.data(),parent=doc.ref.parent.parent;
        return parent&&parent.parent.id===COL&&parent.id===d.casoId&&tenantOf(d)===actor.tenant&&d.estornado!==true;
      });
      let casosCoorte=coorte.docs.filter(doc=>tenantOf(doc.data())===actor.tenant);
      let acordosPeriodo=acordos.docs.filter(doc=>tenantOf(doc.data())===actor.tenant&&
        (Array.isArray(doc.data().parcelasAcordo)?doc.data().parcelasAcordo:[]).some(p=>dayIsValid(p.dia)&&p.dia>=inicio&&p.dia<=fim));
      let validas=vendas.docs.map(d=>d.data()).filter(v=>tenantOf(v)===actor.tenant&&v.excluido!==true&&!["CANCELADA","CANCELADO","ESTORNADA","ESTORNADO"].includes(normalizarStatus(v.statusVenda||v.status)));
      const clienteId=v=>id(v.clienteOperacionalId||v.clienteId);
      const fichas=new Map();
      async function carregarFichas(ids){
        for(let start=0;start<ids.length;start+=20){
          await Promise.all(ids.slice(start,start+20).filter(key=>!fichas.has(key)).map(async key=>{
            const cliente=(await db.collection("clientes_operacionais").doc(key).get()).data();
            fichas.set(key,cliente&&tenantOf(cliente)===actor.tenant&&cliente.excluido!==true?cliente:null);
          }));
        }
      }
      let clientesEncontrados=null;
      const term=normalizedSearch(busca);
      if(term){
        // Somente IDs que já aparecem nas quatro consultas do período. Não
        // baixar o cadastro inteiro. Se o recorte exceder 250 clientes,
        // recusar a busca em vez de apresentar resultado parcial.
        const registros=[...recebimentosPeriodo.map(d=>d.data()),...casosCoorte.map(d=>d.data()),
          ...acordosPeriodo.map(d=>d.data()),...validas];
        const ids=[...new Set(registros.map(clienteId))];
        if(ids.includes(""))fail("failed-precondition","Há registros históricos sem vínculo de cliente comprovado. Reduza o período para pesquisar.");
        if(ids.length>250)fail("failed-precondition","A pesquisa abrange mais de 250 clientes. Reduza o período.");
        await carregarFichas(ids);
        const digits=busca.replace(/\D/g,""),numerica=digits.length>0&&!/[a-z]/i.test(term);
        const snapshots=new Map();
        for(const row of registros){
          const uid=clienteId(row);
          if(!snapshots.has(uid))snapshots.set(uid,[]);
          snapshots.get(uid).push(row.clienteNome,row.nomeCliente);
        }
        const matches=new Set();
        for(const uid of ids){
          const client=fichas.get(uid),identidade=identidadeCliente(client||{});
          const names=[...snapshots.get(uid),client?.nome,client?.nomeCompleto,client?.apelido,client?.razaoSocial].filter(Boolean);
          if(!client&&(numerica||!names.length))fail("failed-precondition","Há registros históricos sem ficha de cliente verificável para esta pesquisa. Reduza o período.");
          if(names.some(n=>normalizedSearch(n).includes(term))||numerica&&[identidade.documento,identidade.telefone].some(v=>v.replace(/\D/g,"").includes(digits)))matches.add(uid);
        }
        clientesEncontrados=matches.size;
        const included=doc=>matches.has(clienteId(doc.data()));
        recebimentosPeriodo=recebimentosPeriodo.filter(included);casosCoorte=casosCoorte.filter(included);
        acordosPeriodo=acordosPeriodo.filter(included);validas=validas.filter(v=>matches.has(clienteId(v)));
      }
      const idsCoorte=new Set(casosCoorte.map(doc=>doc.id));
      let recuperado=0,recuperadoCoorte=0,encaminhado=0,previsto=0;
      for(const doc of recebimentosPeriodo){
        const d=doc.data(),valor=amount(d.valorCentavos,"Recebimento");
        recuperado+=valor;if(idsCoorte.has(d.casoId))recuperadoCoorte+=valor;
      }
      for(const doc of casosCoorte){const d=doc.data();encaminhado+=amount(d.saldoOriginalCentavos??d.saldoDevedorCentavos,"Dívida encaminhada");}
      for(const doc of acordosPeriodo){const d=doc.data();for(const parcela of (Array.isArray(d.parcelasAcordo)?d.parcelasAcordo:[])){
        if(!dayIsValid(parcela.dia)||parcela.dia<inicio||parcela.dia>fim)continue;
        const total=amount(parcela.valorCentavos,"Parcela"),pago=amount(parcela.pagoCentavos,"Baixa");
        if(pago>total)fail("failed-precondition","Cronograma inconsistente; revise o acordo.");
        previsto+=total-pago;
      }}
      const inadimplentes=validas.filter(v=>Boolean(v.recuperacaoCreditoId)||normalizarStatus(v.statusVenda||v.status)===STATUS).length;
      if([recuperado,recuperadoCoorte,encaminhado,previsto].some(n=>!Number.isSafeInteger(n)||n<0))fail("failed-precondition","Total do relatório fora do limite seguro.");
      // Análise descritiva por contrato: somente atributos registrados, sem
      // classificação individual ou inferência de sexo/idade, e sem grupos pequenos.
      const perfis={dimensoes:[],indisponivel:false,semClassificacao:0};
      const ids=[...new Set(validas.map(clienteId).filter(Boolean))];
      if(ids.length>250)perfis.indisponivel=true;
      else{
        await carregarFichas(ids);
        Object.assign(perfis,agregarPerfisRecuperacao(validas,fichas));
      }
      return {inicio,fim,dias,...(term?{clientesEncontrados}:{}),recuperadoCentavos:recuperado,recuperadoCoorteCentavos:recuperadoCoorte,encaminhadoCentavos:encaminhado,
        previstoCentavos:previsto,mediaRecuperadoCentavos:Math.round(recuperado/dias),mediaPrevistoCentavos:Math.round(previsto/dias),
        taxaRecuperacao:encaminhado?Math.round(recuperadoCoorte/encaminhado*10000)/100:null,
        vendas:validas.length,vendasInadimplentes:inadimplentes,taxaInadimplencia:validas.length?Math.round(inadimplentes/validas.length*10000)/100:null,perfis};
    }
    if (data?.acao === "RESUMO" || data?.acao === "LISTAR") {
      const actor = authorized((await profile.get()).data()||{},uid);
      const cases = db.collection(COL).where("clientePlataformaId","==",actor.tenant);
      if (data.acao === "RESUMO") {
        const { count, sum } = admin.firestore.AggregateField;
        const [queue, agreements, proposals, caixasRecuperacao, recovered] = await Promise.all([
          cases.where("saldoDevedorCentavos",">",0).orderBy("saldoDevedorCentavos").aggregate({clientes:count(),saldoCentavos:sum("saldoDevedorCentavos")}).get(),
          cases.where("status","in",["ACORDO_FORMALIZADO","ACORDO_QUITADO"]).count().get(),
          cases.where("propostaPendente","==",true).count().get(), recebimentos.accountBalances(actor.tenant),
          cases.orderBy("recebidoCentavos").aggregate({recuperadoCentavos:sum("recebidoCentavos")}).get().catch(()=>null)
        ]);
        const summary=queue.data();
        return { clientes:amount(summary.clientes,"Quantidade"), saldoCentavos:amount(summary.saldoCentavos,"Saldo da fila"),
          propostas:amount(proposals.data().count,"Propostas em aberto"), efetivados:amount(agreements.data().count,"Acordos formalizados"),caixasRecuperacao,
          recuperadoCentavos:recovered?amount(recovered.data().recuperadoCentavos,"Total recuperado"):null };
      }
      const after = data.cursor ? id(data.cursor) : "";
      const busca = data.busca ?? "";
      const minimo = data.minimoCentavos ?? 0;
      const parcelas = data.minimoParcelas ?? 0, etapa=data.etapa??"";
      if (!["","A_NEGOCIAR","PROPOSTA","ACORDO","QUITADO"].includes(etapa) || (data.cursor && !after) || typeof busca!=="string" || busca.length>100 ||
          !Number.isSafeInteger(minimo) || minimo<0 || !Number.isSafeInteger(parcelas) || parcelas<0 || parcelas>LIMIT)
        fail("invalid-argument","Confira a busca, os filtros e a página.");
      const term=normalizedSearch(busca);
      const filtered=Boolean(term || minimo || parcelas || etapa);
      const windowSize=filtered ? SEARCH_WINDOW : PAGE_SIZE;
      let q=cases.orderBy(admin.firestore.FieldPath.documentId());
      if (after) q=q.startAfter(after);
      const result=await q.limit(windowSize+1).get();
      const clientMemo=new Map();
      const read=ref=>ref.get();
      const ficha=(entry,item)=>{
        if(!id(item.clienteId))return Promise.resolve(null);
        if(!clientMemo.has(item.clienteId))clientMemo.set(item.clienteId,db.collection("clientes_operacionais").doc(item.clienteId).get().then(snap=>snap.data()||null));
        return clientMemo.get(item.clienteId).then(client=>client&&tenantOf(client)===actor.tenant&&(clienteEmCaso(client,entry.id)||item.status==="ACORDO_QUITADO")&&client.excluido!==true?client:null);
      };
      // Buscas por documento/telefone usam a ficha vinculada no tenant;
      // leituras delimitadas ao tamanho da página, sem varrer toda carteira.
      const identificacoes=term?await Promise.all(result.docs.slice(0,windowSize).map(entry=>ficha(entry,entry.data()))):[];
      const items=[];
      let consumed=0;
      for (const entry of result.docs.slice(0,windowSize)) {
        consumed++;
        const item=entry.data();
        const current=item.status==="ACORDO_QUITADO"?"QUITADO":item.acordo?"ACORDO":item.propostaPendente===true?"PROPOSTA":"A_NEGOCIAR";
        if(etapa&&etapa!==current)continue;
        if(term){
          const client=identificacoes[consumed-1],identidade=identidadeCliente(client||{});
          const digits=busca.replace(/\D/g,"");
          const buscaNumerica=digits.length>0&&!/[a-z]/i.test(normalizedSearch(busca));
          if(!normalizedSearch(item.clienteNome).includes(term)&&!normalizedSearch(client?.nome||client?.nomeCompleto).includes(term)&&
            !(buscaNumerica&&(identidade.documento.replace(/\D/g,"").includes(digits)||identidade.telefone.replace(/\D/g,"").includes(digits))))continue;
        }
        if (minimo&&item.saldoDevedorCentavos<minimo) continue;
        if (parcelas&&item.parcelasVencidas<parcelas) continue;
        items.push({entry,item});
        if (items.length===PAGE_SIZE) break;
      }
      // Enriquecer somente os casos retornados e nunca revelar origens de outra empresa.
      const names=new Map();
      const lookup=(collection,key)=>{
        const uid=id(key);
        if(!uid)return Promise.resolve("");
        const memo=collection+":"+uid;
        if(!names.has(memo)) names.set(memo,db.collection(collection).doc(uid).get().then(snapshot=>{
          const origin=snapshot.data();
          return tenantOf(origin)===actor.tenant ? texto(origin.nome||origin.nomeCompleto||origin.nomeEquipe).slice(0,150) : "";
        }));
        return names.get(memo);
      };
      const itens=await Promise.all(items.map(async ({entry,item})=>{
        // Não serializar leituras independentes do mesmo card. O vínculo
        // de documento depende apenas da ficha, não da leitura de equipe,
        // vendedor ou vencimento. A memoização continua por requisição.
        const clientPromise=ficha(entry,item);
        const relacionadosPromise=clientPromise.then(client=>client?casosMesmoDocumento(client,item,entry.id,actor,read):{casos:[]});
        const [equipeNome,vendedorNome,client,diasAtraso,relacionados]=await Promise.all([
          item.equipeNome || lookup("equipes",item.equipeOrigemId),
          item.vendedorNome || lookup("usuarios",item.vendedorOrigemAuthUid),
          clientPromise,atrasoCaso(item,actor,read),relacionadosPromise
        ]);
        const identidade=identidadeCliente(client||{});
        const vendedores=[...new Set([vendedorNome,...relacionados.casos.map(c=>c.vendedorNome)].filter(Boolean))];
        return publicCase(entry.id,{...item,equipeNome,vendedorNome,...identidade,diasAtraso,vendedores});
      }));
      return { itens, cursor:consumed && result.docs.length>consumed ? result.docs[consumed-1].id : "" };
    }
    if (data?.acao !== "ENCAMINHAR" || !id(data.clienteId) || typeof data.motivo !== "string" ||
        data.motivo.trim().length < 3 || data.motivo.trim().length > 500) fail("invalid-argument","Informe o cliente e um motivo de 3 a 500 caracteres.");
    if (!Number.isSafeInteger(data.saldoEsperadoCentavos) || data.saldoEsperadoCentavos<=0) fail("invalid-argument","Confira primeiro o saldo em aberto do cliente.");
    const clientId = id(data.clienteId);
    const vendaEsperadaId = data.vendaEsperadaId == null ? "" : idVenda(data.vendaEsperadaId);
    if (data.vendaEsperadaId != null && !vendaEsperadaId) fail("invalid-argument","Venda de origem inválida.");
    return db.runTransaction(async tx => {
      const actor = authorized((await tx.get(profile)).data() || {},uid);
      const clientRef = db.collection("clientes_operacionais").doc(clientId);
      const caseId = keyFor(actor.tenant,clientId), caseRef = db.collection(COL).doc(caseId);
      const [clientDoc, stored] = await Promise.all([tx.get(clientRef),tx.get(caseRef)]);
      const client = clientDoc.data();
      if (!client || tenantOf(client) !== actor.tenant) fail("not-found","Cliente não encontrado nesta empresa.");
      if (stored.exists) {
        const item=stored.data();
        if (vendaEsperadaId && item.vendaId!==vendaEsperadaId) fail("failed-precondition","Esta venda não corresponde ao caso na fila.");
        if(tenantOf(item)!==actor.tenant || client.recuperacaoCreditoId!==caseId) fail("failed-precondition","Encaminhamento inconsistente. Nenhum registro foi alterado.");
        return { ...publicCase(caseId,item), repetido:true };
      }
      if (client.ativo === false || client.excluido === true || client.recuperacaoCreditoId ||
          (client.clienteOperacionalId && client.clienteOperacionalId!==clientId)) fail("failed-precondition","Cliente inativo, legado ou já encaminhado. Nada foi alterado.");
      // O cadastro seguro cria clientes_operacionais (canônico) e clientes (espelho legado).
      // A referência ao espelho é normal, mas só é aceita se for recíproca e da mesma empresa.
      if (client.clienteLegadoId && client.clienteLegadoId!==clientId) {
        const legadoId = id(client.clienteLegadoId);
        if (!legadoId) fail("failed-precondition","Vínculo legado inválido. Nenhum registro foi alterado.");
        const legado = (await tx.get(db.collection("clientes").doc(legadoId))).data();
        if (!legado || tenantOf(legado)!==actor.tenant || legado.clienteOperacionalId!==clientId ||
            legado.excluido===true || (legado.recuperacaoCreditoId && legado.recuperacaoCreditoId!==caseId))
          fail("failed-precondition","Vínculo legado não confere com a ficha operacional. Nenhum registro foi alterado.");
      }
      const sales = db.collection("vendas").where("clientePlataformaId","==",actor.tenant);
      const matches = await Promise.all(["clienteOperacionalId","clienteId"].map(field=>tx.get(sales.where(field,"==",clientId).limit(LIMIT+1))));
      if (matches.some(s=>s.docs.length>LIMIT)) fail("failed-precondition","Histórico excede o limite do encaminhamento individual.");
      const all = new Map(matches.flatMap(s=>s.docs.map(d=>[d.id,d])));
      const candidates = [...all.values()].filter(d=>activeSale(d.data()));
      if (candidates.length !== 1) fail("failed-precondition","O envio exige exatamente uma venda ativa; revise contratos simultâneos antes de encaminhar.");
      const vendaDoc = candidates[0], venda = vendaDoc.data();
      if (vendaEsperadaId && vendaDoc.id!==vendaEsperadaId) fail("failed-precondition","A venda ativa mudou. Atualize Vendas antes de encaminhar.");
      if (venda.recuperacaoCreditoId || [venda.clienteOperacionalId,venda.clienteId].some(v=>v && v!==clientId))
        fail("failed-precondition","A venda não está vinculada de forma inequívoca ao cliente.");
      const seller = id(venda.vendedorAuthUid || venda.vendedorUid || venda.vendedorId);
      if (!seller || [client.vendedorAuthUid,client.vendedorUid,client.vendedorId,client.responsavelAuthUid,client.responsavelId].filter(Boolean).some(owner=>owner!==seller))
        fail("failed-precondition","Os vínculos do vendedor não conferem; nenhum responsável foi alterado.");
      const total = amount(venda.saldoDevedorCentavos,"Saldo da venda");
      if (!total || total !== amount(client.saldoDevedorCentavos,"Saldo do cliente") || total!==data.saldoEsperadoCentavos)
        fail("failed-precondition","O saldo mudou ou não confere. Atualize a lista e revise antes de encaminhar.");
      const parcelas = await tx.get(db.collection("parcelas").where("vendaId","==",vendaDoc.id).limit(LIMIT+1));
      if (!parcelas.docs.length || parcelas.docs.length>LIMIT) fail("failed-precondition","A venda não tem parcelas verificáveis no limite do envio.");
      let restante=0, vencidas=0, primeiroVencimentoEmAberto="";
      const hoje=diaAtual();
      for (const item of parcelas.docs) {
        const p=item.data();
        if (tenantOf(p)!==actor.tenant || [p.clienteOperacionalId,p.clienteId].some(v=>v&&v!==clientId))
          fail("failed-precondition","As parcelas não conferem com o cliente.");
        if(!pending(p))continue;
        const valor=amount(p.valorParcelaCentavos ?? p.valorCentavos,"Valor da parcela");
        const pago=amount(p.valorPagoCentavos ?? p.totalPagoCentavos ?? 0,"Pagamento da parcela");
        if(pago>valor)fail("failed-precondition","Parcela inconsistente, sem alterações.");
        const saldo=valor-pago;
        const vence=texto(p.vencimento||p.dataVencimento).slice(0,10);
        if(saldo && !/^\d{4}-\d{2}-\d{2}$/.test(vence))fail("failed-precondition","Parcela sem vencimento verificável.");
        restante+=saldo;
        if(saldo&&(!primeiroVencimentoEmAberto||vence<primeiroVencimentoEmAberto))primeiroVencimentoEmAberto=vence;
        if(saldo && vence<hoje)vencidas++;
      }
      if (!vencidas || restante!==total) fail("failed-precondition","Não há parcela vencida ou o saldo das parcelas não confere.");
      const cfg=(await tx.get(db.collection("configuracoes_empresas").doc(actor.tenant))).data();
      const politica=politicaInadimplencia(cfg,actor);
      const scoreRaw=client.score??client.scoreAtual;
      const scoreAntes=(scoreRaw!==null&&scoreRaw!==undefined&&scoreRaw!==""&&Number.isFinite(Number(scoreRaw)))?Math.max(0,Math.min(100,Number(scoreRaw))):null;
      const scoreDepois=politica&&scoreAntes!==null?Math.max(0,scoreAntes-politica.penalidade):scoreAntes;
      const scoreAplicado=politica&&scoreAntes!==null?scoreAntes-scoreDepois:0;
      const bloqueio=politica?acrescentarDias(hoje,politica.dias):"";
      const motivo = data.motivo.trim();
      const item = {clientePlataformaId:actor.tenant,clienteId:clientId,vendaId:vendaDoc.id,
        clienteNome:texto(client.nome || client.nomeCompleto || venda.clienteNome).slice(0,180),
        vendedorNome:texto(venda.vendedorNome || client.vendedorNome).slice(0,150),
        equipeNome:texto(venda.equipeNome || client.equipeNome).slice(0,150),
        vendedorOrigemAuthUid:seller,equipeOrigemId:texto(venda.equipeId || client.equipeId),
        saldoDevedorCentavos:total,parcelasVencidas:vencidas,primeiroVencimentoEmAberto,status:"A_NEGOCIAR",motivo,
        diaEncaminhamento:hoje,encaminhadoPorAuthUid:uid,criadoEm:timestamp(),
        ...(politica?{politicaScoreAtiva:true,scorePenalidadeAplicada:scoreAplicado,scoreRecuperado:0,scoreAntes,scoreDepois,bloqueioVendaRecuperacaoAte:bloqueio,permitirAutorizacaoRecuperacao:politica.permitirAutorizacao}:{} )};
      tx.create(caseRef,item);
      tx.update(vendaDoc.ref,{ativo:false,status:STATUS,statusVenda:STATUS,recuperacaoCreditoId:caseId,atualizadoEm:timestamp()});
      tx.update(clientRef,{recuperacaoCreditoId:caseId,statusAtendimento:STATUS,statusCliente:"INADIMPLENTE",status:"INADIMPLENTE",recuperacaoLiberada:false,autorizacaoVendaRecuperacao:null,
        ...(politica?{bloqueioVendaRecuperacaoAte:bloqueio,permitirAutorizacaoRecuperacao:politica.permitirAutorizacao,...(scoreDepois!==null?{score:scoreDepois,scoreAtual:scoreDepois}:{})}:{}),
        possuiVendaAtiva:false,vendaAtivaId:null,vendedorAuthUid:"",vendedorUid:"",vendedorId:"",
        responsavelAuthUid:"",responsavelId:"",usuarioId:"",transferidoParaAuthUid:"",vendedorNome:"",responsavelNome:"",equipeId:"",atualizadoEm:timestamp()});
      if(politica)tx.create(caseRef.collection("eventos").doc("politica_score"),{acao:"PENALIDADE_INADIMPLENCIA",scoreAntes,scoreDepois,penalidadeAplicada:scoreAplicado,bloqueioVendaRecuperacaoAte:bloqueio,clientePlataformaId:actor.tenant,autorAuthUid:uid,registradoEm:timestamp()});
      return {...publicCase(caseId,item),repetido:false};
    });
  }
  return { executar, processarLembretes };
}
module.exports = { criarRecuperacaoCredito, agregarPerfisRecuperacao };
