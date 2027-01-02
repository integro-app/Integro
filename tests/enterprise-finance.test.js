const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const service = fs.readFileSync(path.join(root, "js", "services", "enterprise-finance-service.js"), "utf8");
const paymentGuard = fs.readFileSync(path.join(root, "js", "services", "enterprise-finance-payment-guard.js"), "utf8");
const paymentBackend = fs.readFileSync(path.join(root, "functions", "enterprise-finance-payments.js"), "utf8");
const workflowBackend = fs.readFileSync(path.join(root, "functions", "v27-finance-workflows.js"), "utf8");
const ui = fs.readFileSync(path.join(root, "js", "modules", "controle-financeiro-empresarial.js"), "utf8");
const utils = fs.readFileSync(path.join(root, "js", "modules", "unified-module-utils.js"), "utf8");
const notificationRouter = fs.readFileSync(path.join(root, "js", "routers", "notification-router.js"), "utf8");
const reminderFunction = fs.readFileSync(path.join(root, "functions", "enterprise-finance-reminders.js"), "utf8");
const functionsIndex = fs.readFileSync(path.join(root, "functions", "index.js"), "utf8");
const storageRules = fs.readFileSync(path.join(root, "storage.rules"), "utf8");
const indexes = JSON.parse(fs.readFileSync(path.join(root, "firestore.indexes.json"), "utf8"));

test("controle financeiro empresarial usa colecoes independentes do ledger operacional", () => {
  for (const collection of [
    "financeiro_contas", "financeiro_pagamentos", "financeiro_fornecedores",
    "financeiro_categorias", "financeiro_centros_custo", "financeiro_empresas",
    "financeiro_contas_bancarias", "financeiro_recorrencias",
    "financeiro_lembretes", "financeiro_auditoria"
  ]) assert.match(service, new RegExp(collection));

  assert.doesNotMatch(service, /collection\(["']lancamentos_financeiros["']\)/);
  assert.doesNotMatch(service, /collection\(["']caixas["']\)/);
  assert.doesNotMatch(ui, /IntegroFinanceiroOperacional/);
});

test("contas possuem status temporal, pagamento parcial e cancelamento protegido", () => {
  for (const status of ["A_VENCER", "VENCE_HOJE", "VENCIDA", "PAGA", "PARCIALMENTE_PAGA", "CANCELADA"])
    assert.match(service, new RegExp(status));
  assert.match(service, /valorPagoCentavos/);
  assert.match(service, /saldoCentavos/);
  assert.match(service, /Conta com pagamento não pode ser cancelada diretamente/);
});

test("baixa de pagamento separa juros multa desconto e desembolso", () => {
  assert.match(service, /REGISTRAR_PAGAMENTO/);
  assert.match(paymentBackend, /jurosCentavos/);
  assert.match(paymentBackend, /multaCentavos/);
  assert.match(paymentBackend, /descontoCentavos/);
  assert.match(paymentBackend, /valorEfetivoCentavos/);
  assert.match(ui, /Juros/);
  assert.match(ui, /Multa/);
  assert.match(ui, /Desconto/);
});

test("runtime da baixa empresarial usa callable idempotente e não o ledger operacional", () => {
  assert.match(paymentGuard, /registrarPagamentoFinanceiroEmpresarial/);
  assert.match(paymentGuard, /operacaoId/);
  assert.match(paymentGuard, /randomUUID/);
  assert.match(paymentGuard, /IntegroControleFinanceiro = Object\.freeze/);
  assert.doesNotMatch(paymentGuard, /lancamentos_financeiros/);
  assert.doesNotMatch(paymentBackend, /lancamentos_financeiros/);
  assert.doesNotMatch(paymentBackend, /collection\(["']caixas["']\)/);
});

test("pagamento empresarial é transacional idempotente e audita antes/depois", () => {
  assert.match(paymentBackend, /db\.runTransaction/);
  assert.match(paymentBackend, /cfp_/);
  assert.match(paymentBackend, /idempotencyKey/);
  assert.match(paymentBackend, /if \(pagamentoSnap\.exists\)/);
  assert.match(paymentBackend, /modo:\s*"IDEMPOTENTE"/);
  assert.match(paymentBackend, /financeiro_pagamentos/);
  assert.match(paymentBackend, /financeiro_auditoria/);
  assert.match(paymentBackend, /antes:/);
  assert.match(paymentBackend, /depois:/);
  assert.match(paymentBackend, /valorPagoCentavos > saldoAntesCentavos/);
  assert.match(functionsIndex, /registrarPagamentoFinanceiroEmpresarial/);
});

test("parcelamento gera contas independentes com grupo e sequencia", () => {
  assert.match(service, /async function criarParcelamento/);
  assert.match(service, /parcelamentoId/);
  assert.match(service, /parcelaNumero/);
  assert.match(service, /parcelasTotal/);
  assert.match(service, /120/);
  assert.match(ui, /PARCELADA/);
  assert.match(ui, /cfeFormParcelas/);
});

test("recorrencias suportam dia semana quinzena mes ano e geracao de ocorrencias", () => {
  assert.match(service, /async function criarRecorrencia/);
  assert.match(service, /async function gerarOcorrenciasRecorrencia/);
  for (const unit of ["DIA", "SEMANA", "QUINZENA", "ANO"])
    assert.match(service, new RegExp(unit));
  assert.match(service, /addMonths/);
  assert.match(service, /proximaGeracao/);
  assert.match(ui, /RECORRENTE/);
  assert.match(ui, /cfeRecUnidade/);
});

test("lembretes ficam em colecao própria e vinculados à conta", () => {
  assert.match(service, /async function salvarLembretes/);
  assert.match(service, /financeiro_lembretes/);
  assert.match(service, /dataLembrete/);
  assert.match(service, /diasAntes/);
  assert.match(ui, /Lembretes/);
  assert.match(ui, /data-cfe-reminder/);
  assert.match(service, /\[7,\s*3,\s*1,\s*0\]/);
});

test("lembretes possuem processador backend idempotente e notificacao central", () => {
  assert.match(reminderFunction, /pubsub\.schedule\("\*\/5 \* \* \* \*"\)/);
  assert.match(reminderFunction, /timeZone\("America\/Sao_Paulo"\)/);
  assert.match(reminderFunction, /financeiro_lembretes/);
  assert.match(reminderFunction, /financeiro_contas/);
  assert.match(reminderFunction, /collection\("notificacoes"\)/);
  assert.match(reminderFunction, /cfe_lembrete_/);
  assert.match(reminderFunction, /idempotencyKey/);
  assert.match(reminderFunction, /CONTA_FINANCEIRA_VENCIDA/);
  assert.match(reminderFunction, /CONTROLE_FINANCEIRO/);
  assert.match(functionsIndex, /processarLembretesFinanceirosEmpresariais/);
});

test("notificacao financeira abre o controle empresarial e a conta correta", () => {
  assert.match(notificationRouter, /openEnterpriseFinance/);
  assert.match(notificationRouter, /__integroFinanceiroModo\s*=\s*"empresarial"/);
  assert.match(notificationRouter, /IntegroControleFinanceiroUI\?\.openDetail/);
  assert.match(notificationRouter, /CONTA_FINANCEIRA/);
  assert.match(notificationRouter, /CONTROLE_FINANCEIRO/);
});

test("anexos e comprovantes usam Storage exclusivo do financeiro empresarial", () => {
  assert.match(service, /async function anexarArquivo/);
  assert.match(service, /tenants\/\$\{tenantId\(\)\}\/financeiro\//);
  assert.match(service, /MAX_FILE_BYTES/);
  assert.match(service, /comprovantes/);
  assert.match(service, /anexos/);
  assert.match(ui, /Anexar documento/);
  assert.match(ui, /Comprovante/);
  assert.match(fs.readFileSync(path.join(root, "js", "v27-bootstrap.js"), "utf8"), /firebase-storage-compat\.js/);
});

test("Storage restringe pasta financeiro ao controle empresarial", () => {
  assert.match(storageRules, /controlFinanceMap/);
  assert.match(storageRules, /canReadEnterpriseFinance/);
  assert.match(storageRules, /canWriteEnterpriseFinance/);
  assert.match(storageRules, /categoria == "financeiro"/);
  assert.match(storageRules, /get\("anexar", false\)/);
});

test("cadastros auxiliares cobrem empresa categoria centro de custo fornecedor e banco", () => {
  assert.match(service, /salvarEmpresa/);
  assert.match(service, /salvarCategoria/);
  assert.match(service, /salvarCentroCusto/);
  assert.match(service, /salvarFornecedor/);
  assert.match(service, /salvarContaBancaria/);
  for (const label of ["Empresas", "Categorias", "Centros de custo", "Contas e bancos"])
    assert.match(ui, new RegExp(label));
});

test("auditoria empresarial é própria e registra antes e depois", () => {
  assert.match(service, /financeiro_auditoria/);
  assert.match(service, /antes:/);
  assert.match(service, /depois:/);
  assert.match(service, /CRIAR_CONTA/);
  assert.match(paymentBackend, /REGISTRAR_PAGAMENTO/);
  assert.match(workflowBackend, /EDITAR_CONTA_MESMO_DIA/);
  assert.match(workflowBackend, /CANCELAR_CONTA_MESMO_DIA/);
  assert.match(ui, /Antes/);
  assert.match(ui, /Depois/);
});

test("interface entrega visão geral lançamentos calendário fornecedores cadastros lembretes relatórios e histórico", () => {
  for (const label of ["Visão geral", "Lançamentos", "Calendário", "Fornecedores", "Cadastros", "Lembretes", "Relatórios", "Histórico"])
    assert.match(ui, new RegExp(label));
  assert.match(ui, /Novo lançamento/);
  assert.match(ui, /Registrar pagamento|Registrar recebimento/);
  assert.match(ui, /Próximo vencimento/);
  assert.match(ui, /Pago hoje/);
  assert.match(ui, /Exportar PDF/);
  assert.match(ui, /Exportar PDF\/Excel/);
  assert.match(ui, /exportExcel/);
});

test("filtros empresariais cobrem empresa fornecedor categoria centro de custo periodo e busca", () => {
  for (const token of ["Company", "Supplier", "Category", "CostCenter", "Responsible", "cfeOverviewStart", "cfeOverviewEnd", "cfeOverviewQuickSearch"])
    assert.match(ui, new RegExp(token));
});

test("relatorios agregam valores sem consultar ledger operacional", () => {
  assert.match(service, /resumoRelatorios/);
  assert.match(service, /porCategoria/);
  assert.match(service, /porFornecedor/);
  assert.match(service, /porEmpresa/);
  assert.match(service, /porCentroCusto/);
  assert.match(ui, /Total em aberto/);
  assert.match(service, /porFormaPagamento/);
  assert.match(ui, /Pago/);
});

test("interface declara explicitamente que caixas operacionais não entram no controle empresarial", () => {
  assert.match(ui, /independente dos caixas, vendas e movimentações operacionais/i);
  assert.match(ui, /independente dos caixas, vendas|não inclui movimentações de caixas|Independente dos caixas operacionais/i);
});

test("perfil financeiro exige permissão explícita sem sobrescrever master local", () => {
  assert.match(ui, /canView=master\|\|perms.ver===true/);
  assert.match(ui, /function openEnterprise/);
  assert.match(ui, /isOperationalMode/);
  assert.doesNotMatch(ui, /profile\(\)==="master_local".*setTimeout\(.*load/s);
});

test("bootstrap v27.2 carrega o financeiro empresarial e seus guardas sem bridges operacionais", () => {
  const bootstrap = fs.readFileSync(path.join(root, "js", "v27-bootstrap.js"), "utf8");
  assert.match(bootstrap, /firebase-storage-compat-9\.22\.0/);
  assert.match(bootstrap, /v27-policy-service\.js/);
  assert.match(bootstrap, /enterprise-finance-service\.js/);
  assert.match(bootstrap, /enterprise-finance-v27-guard\.js/);
  assert.match(bootstrap, /enterprise-finance-payment-guard\.js/);
  assert.match(bootstrap, /controle-financeiro-empresarial\.js/);
  assert.match(bootstrap, /20261105-sessao-30min-v2/);
  assert.doesNotMatch(bootstrap, /enterprise-finance-operation-bridge\.js/);
  assert.doesNotMatch(bootstrap, /controle-financeiro-operacao-bridge\.js/);
  assert.doesNotMatch(bootstrap, /enterprise-finance-operation-approval-guard\.js/);
});

test("indices compostos cobrem as consultas reais da abertura do controle empresarial, incluindo orçamento e aprovações", async () => {
  const vm=require("node:vm");
  const queries=[];
  const window={IntegroV27FinanceWorkflows:{listarResponsaveis:async()=>({ok:true,responsaveis:[]})},State:{getTenantId:()=>"empresa-teste",getUsuario:()=>({authUid:"uid-teste"})},
    firebase:{auth:()=>({currentUser:{uid:"uid-teste"}})},
    db:{collection(name){
      const q={name,equalities:[],order:null};
      const chain={where(field,op,value){
        assert.equal(op,"==");
        q.equalities.push({fieldPath:field,order:"ASCENDING"});
        assert.equal(value,field==="clientePlataformaId"?"empresa-teste":"uid-teste");
        return chain;
      },orderBy(field,direction){
        q.order={fieldPath:field,order:direction==="desc"?"DESCENDING":"ASCENDING"};
        return chain;
      },limit(){return chain;},async get(){
        queries.push(q);return {docs:[],metadata:{fromCache:false,hasPendingWrites:false}};
      }};
      return chain;
    }}};
  vm.runInNewContext(service,{window,console});
  const S=window.IntegroControleFinanceiro;
  await Promise.all([S.listarContas(),S.listarPagamentos(),S.listarFornecedores(),S.listarCategorias(),
    S.listarCentrosCusto(),S.listarEmpresas(),S.listarContasBancarias(),S.listarRecorrencias(),
    S.listarLembretes(),S.listarAuditoria(),S.listarSolicitacoes({todas:true}),
    S.listarSolicitacoes({todas:false}),S.listarOrcamentos(),S.listarResponsaveis()]);
  assert.equal(queries.length,14);
  for(const q of queries){
    assert.equal(q.equalities[0].fieldPath,"clientePlataformaId");
    assert.ok(q.order,"Não consultar documentos integrais de usuários pelo SDK.");
    const fields=[...q.equalities,q.order];
    assert.ok(indexes.indexes.some(i=>i.collectionGroup===q.name&&i.queryScope==="COLLECTION"&&
      i.fields.length===fields.length&&fields.every((f,k)=>i.fields[k].fieldPath===f.fieldPath&&i.fields[k].order===f.order)),
      `Índice ausente para consulta efetiva: ${q.name} ${JSON.stringify(fields)}`);
  }
});


test("relatorios usam os campos de periodo da aba ativa e pagamentos do conjunto filtrado", () => {
  assert.match(ui, /if\(state\.tab!=="relatorios"\)return/);
  assert.match(ui, /document\.getElementById\("cfeReportInicio"\)/);
  assert.match(ui, /document\.getElementById\("cfeReportFim"\)/);
  assert.match(ui, /const ids = new Set\(rows\.map\(account => account\.id\)\)/);
  assert.match(ui, /!ids\.has\(payment\.contaId\)/);
  assert.match(ui, /\(start \|\| end\) && !day/);
  assert.match(ui, /reportData\(rows,\{start:selection.start,end:selection.end\}\)/);
});

test("baixa empresarial bloqueia clique simultâneo e reutiliza a chave após resposta perdida", async () => {
  const vm = require("node:vm");
  const nodes = new Map([["cfePagValor", {value:"30,00"}], ["cfeConfirmarBaixa", {}]]);
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const payments = new Map();
  let sends = 0, credits = 0, ids = 0, closed = 0;
  const callable = async ({entrada}) => {
    sends++;
    if (!payments.has(entrada.operacaoId)) {
      payments.set(entrada.operacaoId, entrada.valorPagoCentavos);
      credits += entrada.valorPagoCentavos;
    }
    if (sends === 1) throw Object.assign(new Error("Resposta perdida"), {code:"functions/unavailable"});
    return {data:{pagamentoId:"pagamento-qa"}};
  };
  const context = vm.createContext({
    document:{getElementById:node, querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},
    console,CustomEvent:class{},usuarioLogado:{tipoUsuario:"master_local",authUid:"qa",clientePlataformaId:"tenant"},IntegroV27FinanceWorkflows:{},
    setTimeout() {},
    crypto:{randomUUID:() => String(++ids)},
    firebase:{functions() {}, app:() => ({functions:() => ({httpsCallable:() => callable})})},
    IntegroModuloUtils:{closeDrawer() { closed++; }, notify() {}},
    IntegroControleFinanceiro:Object.assign({registrarPagamento() {}},Object.fromEntries(["listarContas","listarPagamentos","listarFornecedores","listarCategorias","listarCentrosCusto","listarEmpresas","listarContasBancarias","listarRecorrencias","listarLembretes","listarAuditoria","listarResponsaveis","listarSolicitacoes","listarOrcamentos"].map(k=>[k,async()=>[]])))
  });
  context.window=context;
  const stub=context.IntegroControleFinanceiro;vm.runInContext(service,context);context.IntegroControleFinanceiro={...context.IntegroControleFinanceiro,...stub};
  vm.runInContext(paymentGuard, context);
  vm.runInContext(ui, context);
  assert.equal(await context.IntegroControleFinanceiroUI.load(),true);
  const save=context.IntegroControleFinanceiroUI.savePayment;
  await Promise.all([save("conta-qa"),save("conta-qa")]);
  assert.equal(sends,1);
  nodes.get("cfePagValor").value="35,00";
  await save("conta-qa");
  assert.equal(sends,1,"resposta incerta não autoriza nova baixa com dados alterados");
  nodes.get("cfePagValor").value="30,00";
  await save("conta-qa");
  assert.equal(sends,2);
  assert.equal(credits,3000);
  assert.equal(payments.size,1);
  assert.equal(closed,1);
});

test("comprovante obrigatório bloqueia a baixa; arquivo é confirmado antes do envio e uma falha não altera pagamento", async()=>{
  const vm=require("node:vm"),nodes=new Map(),calls=[],notices=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const methods=Object.fromEntries(["listarContas","listarPagamentos","listarFornecedores","listarCategorias","listarCentrosCusto","listarEmpresas","listarContasBancarias","listarRecorrencias","listarLembretes","listarAuditoria","listarResponsaveis","listarSolicitacoes","listarOrcamentos"].map(k=>[k,async()=>[]]));
  let failUpload=true;
  const context=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},console,CustomEvent:class{},usuarioLogado:{tipoUsuario:"master_local",authUid:"qa",clientePlataformaId:"tenant"},configuracoesEmpresa:{financeiro:{comprovantePagamentoObrigatorio:true}},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{notify:m=>notices.push(m),closeDrawer(){}},IntegroControleFinanceiro:{...methods,prepararComprovantePagamento:async(id,op,file)=>{calls.push("upload");if(failUpload)throw Error("Falha no upload");return {path:`tenants/tenant/financeiro-comprovantes/${id}/${op}/arquivo`};},registrarPagamento:async(id,input)=>{calls.push("pagamento");assert.match(input.comprovantes[0].path,/financeiro-comprovantes/);return {id:"qa"};}}});
  context.window=context;const stub=context.IntegroControleFinanceiro;vm.runInContext(service,context);context.IntegroControleFinanceiro={...context.IntegroControleFinanceiro,...stub};vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
  assert.equal(await app.load(),true);node("cfePagValor").value="10,00";
  await app.savePayment("conta");assert.deepEqual(calls,[]);assert.match(notices.at(-1),/obrigatório/);
  node("cfePagArquivo").files=[{name:"recibo.pdf",size:8,type:"application/pdf",lastModified:1}];
  await app.savePayment("conta");assert.deepEqual(calls,["upload"]);assert.match(notices.at(-1),/Falha no upload/);
  failUpload=false;await app.savePayment("conta");assert.deepEqual(calls,["upload","upload","pagamento"]);
});

test("PDF e Excel do Financeiro Empresarial registram a mesma empresa, período, responsável e totais", async () => {
  const vm = require("node:vm");
  const ExcelJS = require("../js/vendor/exceljs.min.js");
  const exportsFound = new Map(), audit = [], notices = [];
  const reportView = {};
  const nodes={financeiro:{classList:{contains:()=>true}},controleFinanceiroEmpresarialRoot:{},cfeRelatorios:reportView,cfeChartType:{}};
  let pendingBlob;
  const context = vm.createContext({
    Blob, ExcelJS, setTimeout() {},CustomEvent:class {},
    IntegroV27FinanceWorkflows:{},
    usuarioLogado:{tipoUsuario:"master_local",clientePlataformaId:"empresa-qa",authUid:"uid-qa",nome:"Operador QA"},
    IntegroModuloUtils:{notify(m,type){if(type==="err") notices.push(m);}},
    document:{
      addEventListener(){},getElementById:id=>nodes[id],querySelectorAll:()=>[],dispatchEvent(){},
      createElement(){return {click(){exportsFound.set(this.download.split(".").at(-1),pendingBlob);}};}
    },
    URL:{createObjectURL(blob){pendingBlob=blob;return "blob:qa";},revokeObjectURL(){}}
  });
  context.window=context;
  vm.runInContext(service,context);
  let accounts=[],payments=[],loadFailure=false,holdAudit;
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,
    listarContas:async()=>{if(loadFailure)throw new Error("Falha no servidor");return accounts;},
    listarPagamentos:async()=>payments,
    registrarExportacao:async (format,filters,count)=>{audit.push([format,JSON.parse(JSON.stringify(filters)),count]);if(holdAudit)await holdAudit;}
  },{get:(target,key)=>String(key).startsWith("listar")&&!["listarContas","listarPagamentos"].includes(key)?async()=>[]:target[key]});
  vm.runInContext(fs.readFileSync(path.join(root,"js/utils/simple-pdf.js"),"utf8"),context);
  vm.runInContext(ui,context);
  const app=context.IntegroControleFinanceiroUI;
  const conta=(id,descricao,vencimento,valorCentavos,saldoCentavos,tipoMovimento)=>({
    id,descricao,vencimento,valorCentavos,saldoCentavos,tipoMovimento,clientePlataformaId:"empresa-qa"
  });
  accounts=[
    {...conta("a","Conta A","2026-12-04",10000,7000,"PAGAR"),valorPagoCentavos:3000},
    conta("b","Conta B","2026-12-07",2000,2000,"RECEBER"),
    conta("fora","Conta excluída pelo período","2026-11-30",99999,99999,"PAGAR")
  ];
  payments=[
    {contaId:"a",clientePlataformaId:"empresa-qa",dataPagamento:"2026-12-03",valorEfetivoCentavos:3000},
    {contaId:"a",clientePlataformaId:"empresa-qa",dataPagamento:"2026-12-05",valorEfetivoCentavos:9000,estornado:true},
    {contaId:"a",clientePlataformaId:"empresa-qa",dataPagamento:"2026-11-30",valorEfetivoCentavos:8000}
  ];
  await app.exportPdf();
  assert.equal(exportsFound.size,0,"não exportar antes da confirmação");
  assert.equal(audit.length,0);
  notices.length=0;
  assert.equal(await app.load(),true);
  Object.assign(app.state.filters,{start:"2026-12-01",end:"2026-12-09"});
  await app.exportPdf();
  await app.exportExcel();
  const pdf=await exportsFound.get("pdf").text();
  assert.match(pdf,/^%PDF-1\.4/);
  for(const line of ["Empresa: empresa-qa","Responsavel: Operador QA","Periodo: 2026-12-01 a 2026-12-09","Em aberto: R$ 90,00","Pago no periodo: R$ 30,00"]) assert.ok(pdf.includes(line),line);
  assert.doesNotMatch(pdf,/Conta excluida/);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await exportsFound.get("xlsx").arrayBuffer()));
  const values=new Map();
  wb.getWorksheet("Resumo").eachRow(row=>values.set(row.getCell(1).value,row.getCell(2).value));
  assert.equal(values.get("Empresa"),"empresa-qa");
  assert.equal(values.get("Responsável"),"Operador QA");
  assert.equal(values.get("Período"),"2026-12-01 a 2026-12-09");
  assert.equal(values.get("Em aberto"),90);
  assert.equal(values.get("A pagar"),70);
  assert.equal(values.get("A receber"),20);
  assert.equal(values.get("Pago no período"),30);
  assert.equal(wb.getWorksheet("Detalhado").rowCount,3);
  assert.equal(wb.getWorksheet("Fluxo realizado").rowCount,2);
  assert.equal(wb.getWorksheet("Baixas efetivas").rowCount,2);
  assert.equal(wb.getWorksheet("Fluxo realizado").getCell("C2").value,30);
  assert.equal(wb.getWorksheet("Baixas efetivas").getCell("F2").value,30);
  assert.ok(wb.getWorksheet("Análise"));
  assert.match(pdf,/Fluxo realizado por dia/);
  assert.deepEqual(audit.map(([f,x,c])=>[f,x.start,x.end,c]),[
    ["PDF","2026-12-01","2026-12-09",2],["EXCEL","2026-12-01","2026-12-09",2]
  ]);
  assert.deepEqual(notices,[]);
  context.usuarioLogado.clientePlataformaId="outra-empresa-qa";
  exportsFound.clear();
  await app.exportPdf();
  await app.exportExcel();
  assert.equal(exportsFound.size,0);
  assert.equal(audit.length,2);
  assert.equal(notices.length,2);
  assert.match(notices[0],/empresa ativa|empresa ativa mudou/);
  context.usuarioLogado.clientePlataformaId="empresa-qa";
  let release;
  holdAudit=new Promise(r=>release=r);
  const pendingExport=app.exportPdf();
  await new Promise(setImmediate);
  app.state.filters.end="2026-12-10";
  release();
  await pendingExport;
  assert.equal(exportsFound.size,0,"filtro alterado durante auditoria não autoriza download");
  holdAudit=null;loadFailure=true;
  assert.equal(await app.load(),false);
  await app.exportPdf(); await app.exportExcel();
  assert.equal(exportsFound.size,0,"consulta fracassada invalida exportação");
});

test("comparativo empresarial usa as baixas de cada período e ignora estornos", async () => {
  const vm = require("node:vm");
  const view = {};
  let accounts=[], payments=[];
  const nodes={financeiro:{classList:{contains:()=>true}},controleFinanceiroEmpresarialRoot:{},cfeRelatorios:view,cfeChartType:{}};
  const context = vm.createContext({
    document: { addEventListener() {}, querySelectorAll: () => [], getElementById: id => nodes[id],dispatchEvent(){} },
    CustomEvent:class {},IntegroV27FinanceWorkflows:{},
    usuarioLogado: {tipoUsuario:"master_local",clientePlataformaId:"tenant-qa",authUid:"gerente-qa"}
  });
  context.window = context;
  vm.runInContext(service, context);
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,
    listarContas:async()=>accounts,listarPagamentos:async()=>payments
  },{get:(target,key)=>String(key).startsWith("listar")&&!["listarContas","listarPagamentos"].includes(key)?async()=>[]:target[key]});
  vm.runInContext(ui, context);
  const app = context.IntegroControleFinanceiroUI;
  const conta = (id, vencimento) => ({id,vencimento,tipoMovimento:"PAGAR",valorCentavos:10000,saldoCentavos:7000});
  accounts = [conta("atual","2026-12-08"),conta("anterior","2026-11-30")];
  payments = [
    {contaId:"atual",dataPagamento:"2026-12-13",valorEfetivoCentavos:3000},
    {contaId:"anterior",dataPagamento:"2026-12-06",valorEfetivoCentavos:2000},
    {contaId:"anterior",dataPagamento:"2026-11-30",valorEfetivoCentavos:9000,estornado:true},
    {contaId:"anterior",dataPagamento:"2026-11-29",valorEfetivoCentavos:5000}
  ];
  assert.equal(await app.load(),true);
  Object.assign(app.state.filters,{start:"2026-12-07",end:"2026-12-13"});
  app.openTab("relatorios");
  assert.match(view.innerHTML,/07\/12\/2026 – 13\/12\/2026 versus 30\/11\/2026 – 06\/12\/2026/);
  assert.match(view.innerHTML,/>Pago<\/small><strong>R\$\s*30,00<\/strong><span>↑ 50% vs\. período anterior<\/span>/);
  app.state.payments = app.state.payments.filter(p=>p.contaId==="atual");
  app.openTab("relatorios");
  assert.match(view.innerHTML,/>Pago<\/small><strong>R\$\s*30,00<\/strong><span>Sem valor no período anterior<\/span>/);
});

test("fila de aprovações consulta somente vínculos permitidos, deduplica e ordena", async () => {
  const vm = require("node:vm");
  const used = [];
  const rows = { solicitanteAuthUid: [{id:"dupla",criadoEmTexto:"2026-12-01"}],
    responsavelNovoAuthUid: [{id:"nova",criadoEmTexto:"2026-12-13"},{id:"dupla",criadoEmTexto:"2026-12-01"}] };
  const db = { collection(name) {
    assert.equal(name, "financeiro_solicitacoes");
    const conditions = [];
    const ref = {
      where(field, op, value) {conditions.push([field,op,value]);return ref;},
      orderBy(){ return ref; }, limit(){ return ref; },
      async get(){used.push(conditions);return {docs:(rows[conditions[1]?.[0]]||[]).map(row=>({id:row.id,data:()=>row}))};}
    };
    return ref;
  }};
  const window = {db,usuarioLogado:{clientePlataformaId:"tenant"},firebase:{auth:()=>({currentUser:{uid:"financeiro-qa"}})}};
  vm.runInNewContext(service, {window,console});
  const serviceApi = window.IntegroControleFinanceiro;
  const items = await serviceApi.listarSolicitacoes();
  assert.deepEqual(Array.from(items,item=>item.id), ["nova","dupla"]);
  assert.deepEqual(used, ["solicitanteAuthUid","responsavelNovoAuthUid"].map(field=>
    [["clientePlataformaId","==","tenant"],[field,"==","financeiro-qa"]]));
  await serviceApi.listarSolicitacoes({todas:true});
  assert.deepEqual(used.at(-1), [["clientePlataformaId","==","tenant"]]);
});

test("aprovação empresarial impede duplo envio e mantém decisão confirmada se a lista não recarregar", async () => {
  const vm = require("node:vm");
  const notice = [], sent = [];
  const panel = {innerHTML:""};
  const badge = {hidden:true,textContent:""};
  const nodes = {
    financeiro:{classList:{contains:()=>true}},
    controleFinanceiroEmpresarialRoot:{},
    cfeAprovacoes:panel,
    cfeAprovacoesPendentes:badge,
    cfeRejectReason:{value:" "},cfeApprovePassword:{value:"senha QA"}
  };
  let queueFails=false, release;
  const service = new Proxy({
    listarSolicitacoes() {
      if (queueFails) throw new Error("Sem conexão para atualizar a fila");
      return [{id:"req-1",status:"PENDENTE",tipo:"EDICAO",contaId:"conta-1"}];
    }
  }, {get:(target,key)=>target[key] || (()=>[])});
  const context = vm.createContext({
    document:{getElementById:id=>nodes[id],addEventListener(){},querySelectorAll:()=>[],dispatchEvent(){}},
    CustomEvent:class {},console:{error(){}},
    usuarioLogado:{tipoUsuario:"master_local",authUid:"master-qa",clientePlataformaId:"tenant-qa"},
    IntegroControleFinanceiro:service,
    IntegroV27FinanceWorkflows:{tenant:()=>"tenant-qa",confirmarSenha:async()=>"token-qa",decidir(...args){sent.push(args);return new Promise(resolve=>{release=resolve;});}},
    IntegroModuloUtils:{closeDrawer(){},notify(message){notice.push(message);}}
  });
  context.window=context;
  vm.runInContext(ui,context);
  const actions=context.IntegroControleFinanceiroUI;
  assert.equal(await actions.load(),true);
  await actions.openTab("aprovacoes");
  assert.equal(badge.textContent,"1");
  await actions.decideRequest("req-1","REJEITAR");
  assert.equal(sent.length,0,"motivo em branco não deve disparar a decisão");
  const approval=actions.decideRequest("req-1","APROVAR");
  const repeat=actions.decideRequest("req-1","APROVAR");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent.length,1,"uma solicitação em andamento deve emitir uma única decisão");
  assert.match(panel.innerHTML,/Enviando decisão/);
  queueFails=true;
  release({ok:true,status:"APROVADA"});
  await Promise.all([approval,repeat]);
  assert.match(panel.innerHTML,/APROVADA/);
  assert.equal(actions.state.tab,"aprovacoes");
  assert.doesNotMatch(panel.innerHTML,/decideRequest/);
  assert.equal(badge.hidden,true);
  assert.ok(notice.some(message=>/aprovada.*recarregar/i.test(message)));
  await actions.decideRequest("req-1","APROVAR");
  assert.equal(sent.length,1,"falha ao reler não torna pendente uma decisão já confirmada");
});

test("consultas financeiras oficiais rejeitam cache, excedente e mudança de contexto sem totais parciais", async()=>{
  const vm=require("node:vm");
  let source,limit,tenant,mocks=[],pending;
  const currentUser={uid:"financeiro"};
  const window={usuarioLogado:{clientePlataformaId:"tenant-a"},firebase:{auth:()=>({currentUser})},
    db:{collection:()=>{const ref={where:(f,op,v)=>{assert.equal(f,"clientePlataformaId");tenant=v;return ref;},
      orderBy:()=>ref,limit:n=>{limit=n;return ref;},get:opts=>{source=opts.source;return pending||Promise.resolve({docs:mocks});}};return ref;}}};
  vm.runInNewContext(service,{window,console});
  const svc=window.IntegroControleFinanceiro;
  const record=(id,t="tenant-a")=>({id,data:()=>({id:"id-falso",clientePlataformaId:t,vencimento:"2026-12-26"})});
  mocks=[record("id-oficial")];
  assert.equal((await svc.listarContas())[0].id,"id-oficial");
  assert.equal(source,"server");assert.equal(limit,3001);assert.equal(tenant,"tenant-a");
  mocks=[record("externa","tenant-b")];await assert.rejects(svc.listarContas(),/fora da empresa/);
  mocks=Array.from({length:3001},(_,i)=>record(String(i)));await assert.rejects(svc.listarPagamentos(),/limite de consulta integral/);
  pending=Promise.resolve({docs:[],metadata:{fromCache:true}});await assert.rejects(svc.listarContas(),/confirmar os dados/);
  pending=Promise.resolve({docs:[],metadata:{hasPendingWrites:true}});await assert.rejects(svc.listarContas(),/confirmar os dados/);
  let resolve;pending=new Promise(r=>resolve=r);
  const leitura=svc.listarContas();currentUser.uid="outro";resolve({docs:[]});
  await assert.rejects(leitura,/sessão ou empresa mudou/);
});

test("exportação e auditoria são persistidas em lote único, sem confirmar gravação incompleta",async()=>{
  const vm=require("node:vm");let count=0,committed=[],rejectCommit=false;
  const window={usuarioLogado:{clientePlataformaId:"tenant-a",nome:"QA"},firebase:{auth:()=>({currentUser:{uid:"master"}})},
    db:{collection:name=>({doc:()=>({name,id:"id-"+(++count)})}),batch:()=>{const writes=[];return {
      set:(ref,data)=>writes.push([ref,data]),commit:async()=>{if(rejectCommit)throw Error("Falha");committed.push(...writes);}
    };}}};
  vm.runInNewContext(service,{window,console});const svc=window.IntegroControleFinanceiro;
  const result=await svc.registrarExportacao("PDF",{start:"2026-12-01"},2);
  assert.equal(committed.length,2);
  assert.equal(committed[0][0].name,"financeiro_exportacoes");
  assert.equal(committed[1][0].name,"financeiro_auditoria");
  assert.equal(committed[1][1].entidadeId,result.id);
  assert.equal(committed[1][1].usuarioAuthUid,"master");
  assert.equal(committed[1][1].clientePlataformaId,"tenant-a");
  rejectCommit=true;await assert.rejects(svc.registrarExportacao("EXCEL",{},0),/Falha/);
  assert.equal(committed.length,2);
  await assert.rejects(svc.registrarExportacao("OUTRO",{},0),/inválidos/);
});

test("serviço empresarial nunca regrava saldo pelo SDK: edição, baixa e cancelamento encaminham ao backend protegido",async()=>{
  const vm=require("node:vm"),calls=[];
  const window={usuarioLogado:{clientePlataformaId:"tenant"},firebase:{auth:()=>({currentUser:{uid:"uid"}})},
    db:{collection(){throw new Error("Escrita direta proibida");}},
    IntegroV27FinanceWorkflows:{solicitarAlteracao:async(...args)=>{calls.push(args);return {ok:true};}},
    IntegroEnterpriseFinancePaymentGuard:{registrarPagamentoBackend:async(...args)=>{calls.push(args);return {id:"baixa"};}}};
  vm.runInNewContext(service,{window,console});
  const svc=window.IntegroControleFinanceiro;
  await svc.atualizarConta("conta",{valorCentavos:200});
  await svc.cancelarConta("conta","Motivo QA");
  await svc.registrarPagamento("conta",{valorPagoCentavos:100});
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[
    ["conta",{valorCentavos:200},"EDICAO"],["conta",{},"CANCELAMENTO","Motivo QA"],["conta",{valorPagoCentavos:100}]
  ].map(args=>JSON.parse(JSON.stringify(args))));
  delete window.IntegroV27FinanceWorkflows;delete window.IntegroEnterpriseFinancePaymentGuard;
  await assert.rejects(svc.registrarPagamento("conta",{}),/Backend seguro/);
  await assert.rejects(svc.cancelarConta("conta","Motivo"),/Backend seguro/);
});

test("gestão de recorrências mostra próximo vencimento e retoma geração sem duplicar",async()=>{
  const vm=require("node:vm"),notices=[],sent=[];
  const catalog={innerHTML:""};
  const nodes={financeiro:{classList:{contains:()=>true}},controleFinanceiroEmpresarialRoot:{},cfeCadastros:catalog};
  const active={id:"rec-ativa",descricao:"Mensalidade QA",clientePlataformaId:"tenant-qa",valorCentavos:10000,unidade:"MES",intervalo:1,proximaGeracao:"2027-01-31",ocorrenciasGeradas:2,limiteOcorrencias:10,ativo:true};
  const completed={...active,id:"rec-concluida",descricao:"Concluída QA",ocorrenciasGeradas:10};
  const inactive={...active,id:"rec-inativa",descricao:"Inativa QA",ativo:false};
  let held,call=0,refreshFails=false,records=[active,completed,inactive];
  const context=vm.createContext({document:{getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},
    CustomEvent:class {},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"master",clientePlataformaId:"tenant-qa"},
    crypto:{randomUUID:()=>"rec-chave"},IntegroModuloUtils:{notify:m=>notices.push(m)},IntegroV27FinanceWorkflows:{}});
  context.window=context;vm.runInContext(service,context);
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,
    listarRecorrencias:async()=>{if(refreshFails)throw Error("Falha consulta");return records;},
    gerarOcorrenciasRecorrencia:async(id,options)=>{
      sent.push({id,key:options.operacaoId,horizon:options.ate,max:options.max});
      call++;if(call===1)return new Promise((_,reject)=>held=reject);
      return [{id:"proxima-conta"}];
    }
  },{get:(target,key)=>String(key).startsWith("listar")&&key!=="listarRecorrencias"?async()=>[]:target[key]});
  vm.runInContext(ui,context);
  const app=context.IntegroControleFinanceiroUI;
  assert.equal(await app.load(),true);await app.openTab("cadastros");
  assert.match(catalog.innerHTML,/Recorrências/);assert.match(catalog.innerHTML,/Próximo vencimento/);
  assert.equal((catalog.innerHTML.match(/data-cfe-generate=/g)||[]).length,1);
  await app.generateRecurrence("rec-concluida");await app.generateRecurrence("rec-inativa");
  assert.equal(sent.length,0);
  const pending=app.generateRecurrence("rec-ativa");await app.generateRecurrence("rec-ativa");
  assert.equal(sent.length,1);assert.match(catalog.innerHTML,/Confirmando/);
  held(Error("Resposta perdida"));await pending;
  refreshFails=true;
  await app.generateRecurrence("rec-ativa");
  assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);assert.match(catalog.innerHTML,/Atualizar dados/);
  refreshFails=false;records=[{...active,ocorrenciasGeradas:3,proximaGeracao:"2027-02-28"},completed,inactive];
  await app.generateRecurrence("rec-ativa");
  assert.equal(sent.length,2,"geração já confirmada não pode ser reenviada após falha de leitura");
  assert.match(catalog.innerHTML,/3 ocorrência\(s\) gerada/);assert.match(catalog.innerHTML,/01\/03\/2027/);
  context.usuarioLogado.clientePlataformaId="tenant-b";
  await app.generateRecurrence("rec-ativa");assert.equal(sent.length,2);
  assert.ok(notices.some(m=>/Geração confirmada/.test(m)));
});

test("calendário mensal exibe cada data civil, todos os registros do dia, zoom e gráfico sem misturar empresa",async()=>{
  const vm=require("node:vm"),nodes=new Map(),drawers=[];let closed=0,focused=0;
  const close={textContent:"?",setAttribute(k,v){this[k]=v;}},overlay={},body={scrollTop:500};
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const fakeDate=class extends Date{constructor(...args){super(...(args.length?args:["2026-12-26T20:00:00Z"]));}};
  const base={clientePlataformaId:"tenant-a",valorCentavos:10000,saldoCentavos:10000,tipoMovimento:"PAGAR",statusV27:"AGUARDANDO_VENCIMENTO"};
  const rows=Array.from({length:6},(_,i)=>({...base,id:"dia-"+i,descricao:"Compromisso "+i,vencimento:"2026-12-26"}));
  rows.push({...base,id:"old",descricao:"Vencido",vencimento:"2026-12-25",saldoCentavos:3000}, {...base,id:"received",descricao:"Receita",tipoMovimento:"RECEBER",vencimento:"2026-12-31",saldoCentavos:8000},
    {...base,id:"paid",descricao:"Pago",vencimento:"2026-12-27",saldoCentavos:0,statusV27:"PAGO"}, {...base,id:"january",descricao:"Janeiro",vencimento:"2027-01-01"});
  let fail=false;
  const context=vm.createContext({Date:fakeDate,document:{getElementById:node,querySelector:s=>s.includes("#cfeCalendarDay")?(s.endsWith(".drawer-close")?close:s.endsWith(".drawer-overlay")?overlay:body):s.startsWith("[data-cfe-day=")?{focus(){focused++;}}:null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){},createElement:()=>({})},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u-a",clientePlataformaId:"tenant-a"},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{openDrawer:(title,subtitle,html)=>drawers.push({title,subtitle,html}),closeDrawer:()=>closed++}});
  context.window=context;vm.runInContext(service,context);
  const original=context.IntegroControleFinanceiro;
  context.IntegroControleFinanceiro=new Proxy({...original,listarContas:async()=>{if(fail)throw Error("rede");return rows;},listarPagamentos:async()=>[{contaId:"paid",dataPagamento:"2026-12-27",valorEfetivoCentavos:10000}]},{get:(target,key)=>String(key).startsWith("listar")&&!["listarContas","listarPagamentos"].includes(key)?async()=>[]:target[key]});
  vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
  assert.equal(await app.load(),true);
  app.openTab("calendario");const cal=node("cfeDashboard");
  assert.equal(app.state.tab,"dashboard");assert.match(cal.innerHTML,/cfe-overview-kpis/);assert.match(cal.innerHTML,/id="cfeCalendario"/);assert.doesNotMatch(cal.innerHTML,/id="cfeContas"/);
  assert.doesNotMatch(cal.innerHTML,/title="Receita"/);app.setOverviewPeriod("MES");
  assert.equal((cal.innerHTML.match(/data-cfe-day=/g)||[]).length,31);
  assert.match(cal.innerHTML,/data-cfe-day="2026-12-01"/);assert.match(cal.innerHTML,/data-cfe-day="2026-12-31"/);
  assert.doesNotMatch(cal.innerHTML,/data-cfe-day="2027-01/);
  assert.match(cal.innerHTML,/cfe-tone-late/);assert.match(cal.innerHTML,/cfe-tone-today/);assert.match(cal.innerHTML,/cfe-tone-paid/);assert.match(cal.innerHTML,/>\+4</);
  app.openCalendarDay("2026-12-26");
  assert.equal((drawers.at(-1).html.match(/data-cfe-detail=/g)||[]).length,6);
  assert.match(drawers.at(-1).html,/Novo lançamento/);
  assert.equal(close.textContent,"×");assert.equal(close["aria-label"],"Fechar compromissos do dia");
  assert.equal(close.type,"button");assert.equal(body.scrollTop,0);close.onclick();
  assert.equal(closed,1);assert.equal(focused,1);app.openCalendarDay("2026-12-26");overlay.onclick();assert.equal(closed,2);assert.equal(focused,2);
  assert.match(drawers.at(-1).html,/openAccount\('', '2026-12-26'\)/);
  assert.doesNotMatch(cal.innerHTML,/Mesmo filtro da Visão geral|Toque em um dia para ver os compromissos filtrados|Lançamentos do período/);
  assert.match(cal.innerHTML,/aria-label="Mês anterior"/);assert.match(cal.innerHTML,/aria-label="Próximo mês"/);
  app.openCalendarDay("2026-12-28");assert.match(drawers.at(-1).html,/Novo lançamento/);assert.match(drawers.at(-1).html,/Nenhum lançamento encontrado/);
  context.usuarioLogado.tipoUsuario="financeiro";context.usuarioLogado.usarPermissoesPersonalizadas=true;context.usuarioLogado.permissoesUsuario={controleFinanceiro:{ver:true,editar:false}};
  await app.load();app.openCalendarDay("2026-12-26");assert.doesNotMatch(drawers.at(-1).html,/Novo lançamento|openAccount/);
  const readonlyDrawers=drawers.length;await app.openAccount("","2026-12-26");assert.equal(drawers.length,readonlyDrawers);
  context.usuarioLogado.tipoUsuario="master_local";context.usuarioLogado.usarPermissoesPersonalizadas=false;await app.load();
  app.openDetail("dia-0");assert.match(drawers.at(-1).html,/openPayment/);assert.match(drawers.at(-1).html,/openAccount/);assert.match(drawers.at(-1).html,/openAttachment/);assert.match(drawers.at(-1).html,/configureReminders/);assert.match(drawers.at(-1).html,/askCancel/);
  app.openTab("lancamentos");app.openDetail("dia-0");assert.match(drawers.at(-1).html,/openPayment/);assert.match(drawers.at(-1).html,/openAccount/);
  await app.openAccount("","2026-12-26");assert.match(drawers.at(-1).html,/id="cfeFormVencimento" type="date" value="2026-12-26"/);app.openTab("calendario");
  app.toggleCalendarZoom();assert.match(cal.innerHTML,/cfe-calendar-grid is-zoomed/);assert.match(cal.innerHTML,/>\+2</);
  app.moveCalendar(1);assert.equal((cal.innerHTML.match(/data-cfe-day=/g)||[]).length,31);assert.match(cal.innerHTML,/data-cfe-day="2027-01-01"/);assert.doesNotMatch(cal.innerHTML,/Compromisso 0/);
  app.moveCalendar(1);assert.equal((cal.innerHTML.match(/data-cfe-day=/g)||[]).length,28);
  app.moveCalendar(0,true);assert.equal(app.state.overview.period,"HOJE");app.setOverviewPeriod("MES");app.selectFinanceView("contas");assert.equal(app.state.tab,"dashboard");assert.equal(app.state.overview.period,"MES");
  assert.equal((cal.innerHTML.match(/data-cfe-detail=/g)||[]).length,9);assert.doesNotMatch(cal.innerHTML,/id="cfeCalendario"/);
  app.selectFinanceView("relatorios");assert.match(node("cfeRelatorios").innerHTML,/Contas a pagar × a receber/);
  assert.match(node("cfeRelatorios").innerHTML,/R\$\s*630,00/);assert.match(node("cfeRelatorios").innerHTML,/R\$\s*80,00/);
  context.usuarioLogado.clientePlataformaId="tenant-b";app.openTab("calendario");
  assert.doesNotMatch(cal.innerHTML,/Compromisso 0/);assert.match(cal.innerHTML,/dados pendentes/);
  const count=drawers.length;app.openCalendarDay("2026-12-26");assert.equal(drawers.length,count);
  fail=true;assert.equal(await app.load(),false);
  assert.match(cal.innerHTML,/Aguardando dados financeiros confirmados/);assert.doesNotMatch(cal.innerHTML,/Compromisso 0/);
});

test("Visão geral agrupa lista/calendário, mantém relatórios e cadastros separados com abertura direta",async()=>{
  const vm=require("node:vm"),nodes=new Map(),drawers=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const context=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"tenant"},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{openDrawer:(...args)=>drawers.push(args),closeDrawer:()=>drawers.push(["fechado"])},trocarTela:()=>true});
  context.window=context;vm.runInContext(service,context);let release;
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,listarContas:()=>new Promise(r=>release=r),listarFornecedores:async()=>[{id:"fornecedor",nome:"Fornecedor QA"}]},{get:(o,k)=>String(k).startsWith("listar")&&!["listarContas","listarFornecedores"].includes(k)?async()=>[]:o[k]});
  vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
  assert.equal(app.openEnterprise("cadastros"),true);assert.equal(app.state.tab,"cadastros");assert.equal(node("cfeNovaConta").hidden,true);
  const pending=app.load();await Promise.resolve();await Promise.resolve();release([]);assert.equal(await pending,true);
  assert.equal(app.state.tab,"cadastros");assert.match(node("cfeCadastros").innerHTML,/<h3>Fornecedores<\/h3>[\s\S]*openTab\(\'fornecedores\'\)[^>]*>Gerenciar<\/button>/);assert.match(node("cfeCadastros").innerHTML,/Novo fornecedor/);assert.match(node("cfeCadastros").innerHTML,/Categorias/);assert.match(node("cfeCadastros").innerHTML,/Centros de custo/);
  assert.equal(node("cfeNovaConta").hidden,true);
  app.openTab("dashboard");assert.match(node("cfeDashboard").innerHTML,/id="cfeOverviewQuickSearch"[\s\S]*aria-label="Filtros[\s\S]*aria-label="Visualização:/);assert.doesNotMatch(node("cfeDashboard").innerHTML,/id="cfeOverviewNew"|aria-label="Novo lançamento"/);assert.match(node("cfeDashboard").innerHTML,/selectFinanceView\('contas'\)/);assert.match(node("cfeDashboard").innerHTML,/selectFinanceView\('calendario'\)/);assert.equal(node("cfeNovaConta").hidden,true);
  app.selectFinanceView("contas");assert.equal(app.state.tab,"dashboard");assert.equal(node("cfeNovaConta").hidden,true);app.selectFinanceView("calendario");assert.equal(app.state.tab,"dashboard");assert.equal(node("cfeNovaConta").hidden,true);assert.match(node("cfeDashboard").innerHTML,/id="cfeCalendario"/);assert.doesNotMatch(node("cfeDashboard").innerHTML,/id="cfeContas"/);assert.doesNotMatch(node("controleFinanceiroEmpresarialRoot").innerHTML,/data-cfe-view="(contas|calendario)"/);
  app.selectFinanceView("graficos");assert.equal(app.state.tab,"dashboard");assert.match(node("cfeDashboard").innerHTML,/id="cfeOverviewCharts"/);assert.doesNotMatch(node("cfeDashboard").innerHTML,/id="cfeContas"|id="cfeCalendario"/);assert.doesNotMatch(node("cfeDashboard").innerHTML,/id="cfeOverviewNew"|aria-label="Novo lançamento"/);
  await app.openTab("lancamentos");assert.equal(app.state.tab,"lancamentos");assert.equal(node("cfeLancamentos").innerHTML,"");assert.equal(drawers.at(-1)[0],"Novo lançamento");assert.doesNotMatch(node("cfeDashboard").innerHTML,/id="cfeNovaConta"/);app.closeAccount();assert.equal(app.state.tab,"dashboard");assert.equal(drawers.at(-1)[0],"fechado");
  app.openTab("relatorios");assert.equal(node("cfeNovaConta").hidden,true);assert.match(node("cfeRelatorios").innerHTML,/Pagamentos realizados/);assert.match(node("cfeRelatorios").innerHTML,/Recebimentos realizados/);
  await app.openTab("fornecedores");assert.match(node("cfeFornecedores").innerHTML,/Fornecedor QA/);
  const menu=fs.readFileSync(path.join(root,"js/integro-menu-categorias.js"),"utf8");
  assert.match(menu,/\['dashboard','Visão geral','dashboard',\['dashboard'\]\]/);assert.match(menu,/\['relatorios','Relatórios','monitoring',\['relatorios'\]\]/);assert.match(menu,/\['lancamentos','Lançamentos','receipt_long',\['lancamentos'\]\]/);
});

test("edição de lançamento conserva o valor digitado com vírgula ou ponto decimal", async()=>{
  const vm=require("node:vm");
  for(const [raw,expected] of [["12.34",1234],["12,34",1234],["1.234,56",123456],["0,01",1]]){
    const nodes=new Map(),patches=[],notices=[];
    const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
    const context=vm.createContext({
      document:{getElementById:node,querySelector:s=>s.includes("cfeTipo")?({value:"PAGAR"}):null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},
      CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"tenant"},
      IntegroModuloUtils:{openDrawer(){},closeDrawer(){},notify:(m,t)=>notices.push([m,t])},
      IntegroV27FinanceWorkflows:{confirmarSenha:async()=>"token-qa",solicitarAlteracao:async(id,patch)=>{patches.push({id,patch});return{ok:true,aprovado:true};}}
    });
    context.window=context;vm.runInContext(service,context);
    context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,listarContas:async()=>[{id:"qa",clientePlataformaId:"tenant",responsavelAuthUid:"u",valorCentavos:100, saldoCentavos:100,vencimento:"2026-12-27"}],listarCategorias:async()=>[{id:"cat",nome:"Categoria QA"}]},{get:(o,k)=>String(k).startsWith("listar")&&!["listarContas","listarCategorias"].includes(k)?async()=>[]:o[k]});
    vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
    assert.equal(await app.load(),true);await app.openAccount("qa");
    for(const [id,value] of Object.entries({cfeEditPassword:"senha QA",cfeFormDescricao:"Conta QA",cfeFormValor:raw,cfeFormVencimento:"2026-12-27",cfeFormCategoria:"cat"}))node(id).value=value;
    await app.saveAccount("qa");
    assert.equal(patches.length,1,JSON.stringify(notices));
    assert.equal(patches[0].patch.valorCentavos,expected,raw);
    assert.equal("valor" in patches[0].patch,false);
  }
});

test("resumo parte da data real, separa vencidas e pagas e combina período, tipo, categoria e responsável",async()=>{
  const vm=require("node:vm"),nodes=new Map(),notices=[],drawers=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const fakeDate=class extends Date{constructor(...args){super(...(args.length?args:["2026-12-27T02:59:00Z"]));}};
  const base={clientePlataformaId:"t",saldoCentavos:10000,valorCentavos:10000,tipoMovimento:"PAGAR",categoriaId:"cat-a",responsavelAuthUid:"u",responsavelNome:"Responsável QA"};
  const rows=[
    {...base,id:"late",descricao:"Vencida novembro",vencimento:"2026-11-20"},
    {...base,id:"partial",descricao:"Parcial atrasada",vencimento:"2026-12-24",saldoCentavos:3000,statusV27:"PAGAMENTO_PARCIAL"},
    {...base,id:"today",descricao:"Hoje pagar",vencimento:"2026-12-26"},
    {...base,id:"receive",descricao:"Hoje receber",vencimento:"2026-12-26",tipoMovimento:"RECEBER",responsavelAuthUid:"outro",responsavelNome:"Outro"},
    {...base,id:"tomorrow",descricao:"Amanhã pagar",vencimento:"2026-12-27"},
    {...base,id:"day7",descricao:"Sétimo dia",vencimento:"2027-01-01"},
    {...base,id:"day8",descricao:"Oitavo dia",vencimento:"2027-01-02"},
    {...base,id:"future",descricao:"Futura distante",vencimento:"2027-05-01"},
    {...base,id:"paid",descricao:"Quitada hoje de outro vencimento",vencimento:"2026-11-01",saldoCentavos:0,statusV27:"PAGO"},
    {...base,id:"oldpaid",descricao:"Quitada ontem",vencimento:"2026-12-26",saldoCentavos:0,statusV27:"PAGO"},
    {...base,id:"cancel",descricao:"Cancelada",vencimento:"2026-12-26",statusV27:"CANCELADA"}
  ];
  const paid=[{contaId:"partial",dataPagamento:"2026-12-26",valorEfetivoCentavos:2000},{contaId:"paid",dataPagamento:"2026-12-26",valorEfetivoCentavos:9000},{contaId:"paid",dataPagamento:"2026-12-26",valorEfetivoCentavos:1000,estornado:true},{contaId:"oldpaid",dataPagamento:"2026-12-25",valorEfetivoCentavos:10000}];
  const context=vm.createContext({Date:fakeDate,document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"t"},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{notify:(...x)=>notices.push(x),openDrawer:(...x)=>drawers.push(x),closeDrawer(){}}});
  context.window=context;vm.runInContext(service,context);
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,listarContas:async()=>rows,listarPagamentos:async()=>paid,listarCategorias:async()=>[{id:"cat-a",nome:"Categoria QA"}]},{get:(o,k)=>String(k).startsWith("listar")&&!["listarContas","listarPagamentos","listarCategorias"].includes(k)?async()=>[]:o[k]});
  vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
  assert.equal(await app.load(),true);const dashboard=()=>node("cfeDashboard").innerHTML;
  const kpis=()=>[...dashboard().matchAll(/class="cfe-overview-kpi-text"><small>(.*?)<\/small><span>.*?<\/span><\/span><strong class="cfe-overview-kpi-value">(.*?)<\/strong>/g)].map(m=>[m[1],m[2]]);
  assert.deepEqual(kpis().map(k=>k[0]),["Pago hoje","Vence hoje","Próximos 7 dias","Vencido"]);
  assert.match(kpis()[0][1],/110,00/);assert.match(kpis()[1][1],/200,00/);assert.match(kpis()[2][1],/300,00/);assert.match(kpis()[3][1],/130,00/);
  assert.doesNotMatch(dashboard(),/id="cfeOverviewStart"/);
  await app.openOverviewFilters();assert.match(drawers.at(-1)[2],/cfeOverviewFilterDrawer/);assert.match(drawers.at(-1)[2],/cfeOverviewCategory/);assert.doesNotMatch(drawers.at(-1)[2],/type="search"/);
  app.selectOverviewQuickDate("ONTEM");assert.equal(node("cfeOverviewStart").value,"2026-12-25");assert.equal(node("cfeOverviewEnd").value,"2026-12-25");
  app.selectOverviewQuickDate("ULTIMOS_7");assert.equal(node("cfeOverviewStart").value,"2026-12-20");assert.equal(node("cfeOverviewEnd").value,"2026-12-26");
  node("cfeMovementIn").checked=true;node("cfeMovementOut").checked=false;app.updateOverviewMovement();assert.equal(node("cfeOverviewType").value,"RECEBER");
  node("cfeMovementOut").checked=true;app.updateOverviewMovement();assert.equal(node("cfeOverviewType").value,"");
  assert.equal((dashboard().match(/data-cfe-detail=/g)||[]).length,0,"Cards fechados não duplicam lista");
  context.matchMedia=()=>({matches:true});app.selectOverviewCard("PAGO_HOJE");assert.match(dashboard(),/data-cfe-expanded="PAGO_HOJE"/);assert.match(dashboard(),/Parcial atrasada/);assert.match(dashboard(),/90,00/);assert.doesNotMatch(dashboard(),/Quitada ontem/);
  context.matchMedia=()=>({matches:false});app.selectOverviewCard("PROXIMOS_7");assert.match(dashboard(),/Oitavo dia/);assert.doesNotMatch(dashboard(),/Futura distante|data-cfe-expanded="PAGO_HOJE"/);
  assert.equal((dashboard().match(/data-cfe-expanded=/g)||[]).length,1);
  app.selectOverviewCard("PROXIMOS_7");assert.doesNotMatch(dashboard(),/data-cfe-expanded=/);
  app.setOverviewSearch("futura distante");assert.match(dashboard(),/Outros resultados/);assert.match(dashboard(),/data-cfe-detail="future"/);app.setOverviewSearch("");
  app.selectFinanceView("contas");assert.match(dashboard(),/<table class="cfe-overview-spreadsheet"/);assert.match(dashboard(),/cfe-overview-listrow/);
  assert.match(dashboard(),/26\/12\/2026/);assert.match(dashboard(),/Hoje pagar/);assert.match(dashboard(),/Hoje receber/);assert.match(dashboard(),/Vencida novembro/);assert.match(dashboard(),/Parcial atrasada/);assert.match(dashboard(),/Quitada hoje de outro vencimento/);
  assert.doesNotMatch(dashboard(),/Amanhã pagar|Futura distante|Quitada ontem|data-cfe-detail="cancel"/);
  app.setOverviewPeriod("7DIAS");assert.match(dashboard(),/01\/01\/2027/);assert.match(dashboard(),/Amanhã pagar|Sétimo dia/);assert.match(dashboard(),/Sétimo dia/);assert.doesNotMatch(dashboard(),/Oitavo dia|Futura distante/);
  app.setOverviewPeriod("MES");assert.match(dashboard(),/01\/12\/2026 a 31\/12\/2026/);assert.match(dashboard(),/Amanhã pagar/);assert.doesNotMatch(dashboard(),/Sétimo dia/);
  app.selectOverviewCard("PAGO");assert.match(dashboard(),/Quitada hoje/);assert.match(dashboard(),/Quitada ontem/);assert.doesNotMatch(dashboard(),/Hoje pagar/);
  app.setOverviewPeriod("CUSTOM");
  for(const [id,value] of Object.entries({Start:"2026-12-26",End:"2026-12-27",Type:"PAGAR",Category:"cat-a",Responsible:"u"}))node("cfeOverview"+id).value=value;
  app.applyOverviewFilters();assert.match(dashboard(),/Hoje pagar/);assert.match(dashboard(),/Amanhã pagar/);assert.doesNotMatch(dashboard(),/Hoje receber|Vencida novembro|Parcial atrasada|Sétimo dia/);
  app.selectFinanceView("calendario");assert.equal(app.state.tab,"dashboard");assert.equal(app.state.overview.responsible,"u");assert.equal(app.state.overview.start,"2026-12-26");assert.match(dashboard(),/title="Hoje pagar"/);assert.doesNotMatch(dashboard(),/title="Hoje receber"/);assert.match(dashboard(),/id="cfeCalendario"/);assert.doesNotMatch(dashboard(),/id="cfeContas"/);
  app.selectFinanceView("contas");assert.equal(app.state.overview.responsible,"u");assert.equal(app.state.overview.start,"2026-12-26");assert.match(dashboard(),/Hoje pagar/);assert.doesNotMatch(dashboard(),/Hoje receber/);assert.doesNotMatch(dashboard(),/id="cfeCalendario"/);
  app.openTab("dashboard");node("cfeOverviewStart").value="2026-12-28";app.applyOverviewFilters();assert.match(notices.at(-1)[0],/data inicial/);
  app.clearOverviewFilters();assert.equal(app.state.overview.period,"HOJE");assert.doesNotMatch(dashboard(),/Amanhã pagar/);
  assert.match(dashboard(),/id="cfeOverviewQuickSearch"/);assert.match(dashboard(),/class="cfe-overview-command cfe-overview-searchbar" data-ig-native-query/);
  assert.match(dashboard(),/class="cfe-display-menu"/);
  app.setOverviewSearch("futura distante");assert.match(dashboard(),/data-cfe-detail="future"/);assert.doesNotMatch(dashboard(),/data-cfe-detail="late"/);
  app.setOverviewSearch("02/01/2027");assert.match(dashboard(),/data-cfe-detail="day8"/);assert.doesNotMatch(dashboard(),/data-cfe-detail="future"/);
  app.setOverviewSearch("vencido");assert.match(dashboard(),/data-cfe-detail="late"/);assert.match(dashboard(),/data-cfe-detail="partial"/);assert.doesNotMatch(dashboard(),/data-cfe-detail="today"/);
  app.setOverviewSearch("amanha");assert.match(dashboard(),/data-cfe-detail="tomorrow"/);app.setOverviewPeriod("MES");assert.match(dashboard(),/data-cfe-detail="tomorrow"/);
  app.setOverviewSearch("futura distante");assert.doesNotMatch(dashboard(),/data-cfe-detail="future"/);
  app.clearOverviewFilters();assert.doesNotMatch(dashboard(),/data-cfe-detail="future"/);
  context.usuarioLogado.clientePlataformaId="outro";app.openTab("dashboard");assert.match(dashboard(),/Aguardando dados financeiros/);assert.doesNotMatch(dashboard(),/Hoje pagar/);
});

test("recorrência mensal explícita de 31 mantém a âncora após fevereiro curto; semanal alinha dia escolhido",()=>{
  const vm=require("node:vm"),context=vm.createContext({});context.window=context;vm.runInContext(service,context);
  const svc=context.IntegroControleFinanceiro;
  for(const [year,first] of [[2026,"2026-02-28"],[2028,"2028-02-29"]]){
    const r={unidade:"MES",regraDia:"FIXO",diaMes:31,intervalo:1, versaoOcorrenciaId:2,ajusteFimSemana:"MANTER"};
    r.dataInicio=svc.recurrenceStart(year+"-02-01",r);
    assert.equal(r.dataInicio,first);
    assert.equal(svc.recurrenceDate(r.dataInicio,r),first);
    assert.equal(svc.nextNominalDate(r,1,first),year+"-03-31");
    assert.equal(svc.nextNominalDate(r,2,year+"-03-31"),year+"-04-30");
    assert.equal(svc.nextNominalDate(r,3,year+"-04-30"),year+"-05-31");
  }
  assert.equal(svc.recurrenceStart("2026-12-27",{unidade:"MES",diaMes:15}),"2027-01-15");
  assert.equal(svc.recurrenceStart("2026-12-30",{unidade:"MES",diaMes:31}),"2026-12-31");
  assert.equal(svc.recurrenceStart("2026-12-27",{unidade:"SEMANA",diaSemana:1}),"2026-12-28");
  assert.equal(svc.recurrenceStart("2026-12-28",{unidade:"SEMANA",diaSemana:1}),"2026-12-28");
  assert.equal(svc.recurrenceStart("2026-12-28",{unidade:"SEMANA",diaSemana:0}),"2027-01-03");
  assert.equal(svc.recurrenceNext("2026-12-28","SEMANA",2),"2027-01-11");
  assert.throws(()=>svc.recurrenceStart("2026-02-30",{unidade:"MES",diaMes:31}),/Data inicial/);
  assert.throws(()=>svc.recurrenceStart("2026-12-28",{unidade:"MES",diaMes:32}),/dia mensal/);
  assert.throws(()=>svc.recurrenceStart("2026-12-28",{unidade:"SEMANA",diaSemana:7}),/dia da semana/);
});

test("novo lançamento envia seleção explícita de recorrência mensal ou semanal e preserva primeiro vencimento",async()=>{
  const vm=require("node:vm");
  for(const [unit,key,chosen,first] of [["MES","diaMes",31,"2028-02-29"],["SEMANA","diaSemana",1,"2028-02-07"]]){
    const nodes=new Map(),created=[],drawers=[],notices=[];
    const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},dataset:{},querySelectorAll:()=>[]});return nodes.get(id);};
    const context=vm.createContext({document:{getElementById:node,querySelector:s=>s.includes("cfeTipo")?{value:"PAGAR"}:null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"t"},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{openDrawer:(...a)=>drawers.push(a),closeDrawer(){},notify:(...a)=>notices.push(a)}});
    context.window=context;vm.runInContext(service,context);const original=context.IntegroControleFinanceiro;
    context.IntegroControleFinanceiro=new Proxy({...original,listarCategorias:async()=>[{id:"cat",nome:"Cat"}],criarRecorrencia:async data=>{created.push(data);return{id:"rec",dataInicio:original.recurrenceStart(data.dataInicio,data)};},gerarOcorrenciasRecorrencia:async()=>[{id:"account"}]},{get:(o,k)=>String(k).startsWith("listar")&&k!=="listarCategorias"?async()=>[]:o[k]});
    vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
    assert.equal(await app.load(),true);await app.openAccount("","2028-02-01");
    assert.match(drawers.at(-1)[2],/Dia do mês/);assert.match(drawers.at(-1)[2],/Dia da semana/);assert.match(drawers.at(-1)[2],/Manter a data escolhida/);
    const fields={cfeFormDescricao:"Conta QA",cfeFormValor:"12,50",cfeFormVencimento:"2028-02-01",cfeFormCategoria:"cat",cfeFormModo:"RECORRENTE",cfeRecUnidade:unit,cfeRecRegra:"FIXO",cfeRecAjuste:"MANTER",cfeRecIntervalo:"1",cfeRecDiaMes:"31",cfeRecDiaSemana:"1",cfeRecLimite:"3"};
    for(const [id,v] of Object.entries(fields))node(id).value=v;
    app.toggleRecurrenceOptions();
    assert.equal(node("cfeRecDiaMesBox").hidden,unit!=="MES");assert.equal(node("cfeRecDiaSemanaBox").hidden,unit!=="SEMANA");
    assert.match(node("cfeRecPreview").textContent,new RegExp(first.split("-").reverse().join("/")));
    await app.saveAccount();assert.equal(created.length,1,JSON.stringify(notices));
    assert.equal(created[0][key],chosen);assert.equal(original.recurrenceStart(created[0].dataInicio,created[0]),first);
  }
});

test("criação de categoria dentro do lançamento preserva campos, confirma ID e reutiliza chave após falha",async()=>{
  const vm=require("node:vm"),nodes=new Map(),drawers=[],calls=[],notices=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const user={tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"tenant"};
  const context=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:user,IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{openDrawer:(...args)=>drawers.push(args),notify:(...args)=>notices.push(args)}});
  context.window=context;vm.runInContext(service,context);
  let reject=true;
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,salvarCategoria:async(input,id,opts)=>{calls.push({input,id,opts});if(reject)throw Error("rede");return {id:opts.id,clientePlataformaId:"tenant",...input};}},{get:(o,k)=>String(k).startsWith("listar")?async()=>[]:o[k]});
  vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;assert.equal(await app.load(),true);await app.openTab("lancamentos");
  assert.match(drawers.at(-1)[2],/Nova categoria/);
  node("cfeFormDescricao").value="Internet residencial";node("cfeFormValor").value="100,00";node("cfeFormModo").value="RECORRENTE";node("cfeInlineCategoryName").value="Internet";
  await app.saveInlineCategory();assert.equal(calls.length,1);assert.equal(node("cfeFormCategoria").value,undefined);assert.match(notices.at(-1)[0],/rede/);
  reject=false;await app.saveInlineCategory();assert.equal(calls.length,2);assert.equal(calls[0].opts.id,calls[1].opts.id);assert.equal(node("cfeFormCategoria").value,calls[1].opts.id);assert.match(node("cfeFormCategoria").innerHTML,/Internet/);
  assert.equal(node("cfeFormDescricao").value,"Internet residencial");assert.equal(node("cfeFormValor").value,"100,00");assert.equal(node("cfeFormModo").value,"RECORRENTE");assert.match(drawers.at(-1)[2],/Nova categoria/);
  node("cfeInlineCategoryName").value="internet";await app.saveInlineCategory();assert.equal(calls.length,2);
  context.usuarioLogado={...user,tipoUsuario:"financeiro",usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true,editar:true,configurar:false}}};await app.load();await app.openTab("lancamentos");assert.doesNotMatch(drawers.at(-1)[2],/Nova categoria/);node("cfeInlineCategoryName").value="Outra";await app.saveInlineCategory();assert.equal(calls.length,2);
  context.usuarioLogado={...user,tipoUsuario:"financeiro",usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true}}};await app.load();assert.equal(app.canManageLaunches(),false);assert.equal(app.openTab("lancamentos"),false);assert.equal(app.state.tab,"dashboard");
});

test("senha é verificada em Auth secundário sem trocar sessão e nunca integra o payload de edição",async()=>{
  const vm=require("node:vm"),workflowCode=fs.readFileSync(path.join(root,"js/services/v27-finance-workflows.js"),"utf8"),calls=[],cleanup=[];
  const primary={uid:"uid",email:"qa@example.test"};
  let fail=false;
  const aux={setPersistence:async(p)=>assert.equal(p,"none"),signInWithEmailAndPassword:async(email,password)=>{assert.equal(email,primary.email);if(fail)throw Object.assign(Error("wrong"),{code:"auth/wrong-password"});assert.equal(password,"senha teste");return{user:{uid:"uid",getIdToken:async()=> "token-prova-qa"}};},signOut:async()=>cleanup.push("signOut")};
  const firebase={auth:Object.assign(()=>({currentUser:primary}),{Auth:{Persistence:{NONE:"none"}}}),initializeApp:()=>({auth:()=>aux,delete:async()=>cleanup.push("delete")}),app:()=>({options:{projectId:"qa"},functions:()=>({httpsCallable:name=>async data=>{calls.push({name,data});return{data:{ok:true,aprovado:true}};}})}),functions:()=>{}};
  const ctx=vm.createContext({firebase,usuarioLogado:{authUid:"uid",clientePlataformaId:"t",tipoUsuario:"master_local"}});ctx.window=ctx;vm.runInContext(workflowCode,ctx);
  const flow=ctx.IntegroV27FinanceWorkflows;fail=true;await assert.rejects(flow.confirmarSenha("errada"),/Senha incorreta/);assert.equal(calls.length,0);
  fail=false;const token=await flow.confirmarSenha("senha teste");assert.equal(token,"token-prova-qa");await flow.solicitarAlteracao("conta",{descricao:"QA"},"EDICAO","",{token,operacaoId:"op-qa-123"});
  assert.equal(calls.length,1);assert.equal(calls[0].data.confirmacaoToken,token);assert.doesNotMatch(JSON.stringify(calls),/senha teste|errada/);
  assert.deepEqual(cleanup,["signOut","delete","signOut","delete"]);assert.equal(firebase.auth().currentUser,primary);
});

test("backend exige comprovante confirmado antes de gravar baixa, verifica vínculo e preserva idempotência",async()=>{
  const {criarPagamentosFinanceirosEmpresariais}=require("../functions/enterprise-finance-payments");
  const data=new Map(),readBatches=[],tenant="tenant_qa",uid="qa",contaId="conta",op="op";
  const makeAccount=()=>({clientePlataformaId:tenant,status:"A_VENCER",tipoMovimento:"PAGAR",valorCentavos:10000,valorPagoCentavos:0,saldoCentavos:10000});
  data.set("usuarios/qa",{authUid:uid,acessoLiberado:true,tipoUsuario:"master_local",clientePlataformaId:tenant});
  data.set("configuracoes_empresas/"+tenant,{financeiro:{comprovantePagamentoObrigatorio:true}});
  data.set("financeiro_contas/"+contaId,makeAccount());
  const snap=key=>({exists:data.has(key),data:()=>data.get(key)});
  const db={collection(name){return {doc(id){return {id,key:name+"/"+id,get:async()=>snap(name+"/"+id)};}};},runTransaction:async fn=>{
    const writes=[];const tx={get:async ref=>snap(ref.key),getAll:async(...refs)=>{readBatches.push(refs.map(ref=>ref.key));return refs.map(ref=>snap(ref.key));},set:(ref,value)=>writes.push([ref.key,value]),update:(ref,value)=>writes.push([ref.key,{...data.get(ref.key),...value}])};
    const result=await fn(tx);for(const [key,value] of writes)data.set(key,value);return result;
  }};
  const expectedPath=`tenants/${tenant}/financeiro-comprovantes/${contaId}/${op}/arquivo`;
  let meta=null;
  const admin={firestore:{FieldValue:{serverTimestamp:()=>null}},storage:()=>({bucket:()=>({file:path=>({getMetadata:async()=>{assert.equal(path,expectedPath);if(!meta)throw Error("missing");return [meta];}})})})};
  class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
  const api=criarPagamentosFinanceirosEmpresariais({admin,functions:{https:{HttpsError}},db});
  const input={contaId,operacaoId:op,valorPagoCentavos:3000},ctx={auth:{uid}};
  await assert.rejects(api.registrarPagamento(input,ctx),{code:"failed-precondition"});
  await assert.rejects(api.registrarPagamento({...input,comprovantes:[{path:"tenants/other/financeiro-comprovantes/conta/op/arquivo"}]},ctx),{code:"permission-denied"});
  await assert.rejects(api.registrarPagamento({...input,comprovantes:[{path:expectedPath}]},ctx),{code:"failed-precondition"});
  meta={size:"100",contentType:"application/pdf",metadata:{tenantId:tenant,contaId,operacaoId:op,authUid:"outro",nome:"recibo.pdf"}};
  await assert.rejects(api.registrarPagamento({...input,comprovantes:[{path:expectedPath}]},ctx),{code:"permission-denied"});
  assert.equal(data.get("financeiro_contas/"+contaId).saldoCentavos,10000);assert.equal([...data.keys()].filter(k=>k.startsWith("financeiro_pagamentos/")).length,0);
  meta.metadata.authUid=uid;
  const result=await api.registrarPagamento({...input,comprovantes:[{path:expectedPath}]},ctx);
  const payment=data.get("financeiro_pagamentos/"+result.pagamentoId);
  assert.equal(payment.comprovantes[0].comprovanteValidado,true);assert.equal(payment.comprovantes[0].enviadoPorAuthUid,uid);
  assert.equal(payment.comprovanteProtegidoNaBaixa,true);assert.equal(data.get("financeiro_contas/"+contaId).saldoCentavos,7000);
  assert.equal((await api.registrarPagamento(input,ctx)).modo,"IDEMPOTENTE");assert.equal(data.get("financeiro_contas/"+contaId).saldoCentavos,7000);
  data.set("configuracoes_empresas/"+tenant,{financeiro:{comprovantePagamentoObrigatorio:false,comprovanteObrigatorio:true}});
  await api.registrarPagamento({...input,operacaoId:"op-opcional"},ctx);
  assert.equal(data.get("financeiro_contas/"+contaId).saldoCentavos,4000);
  assert.equal(readBatches.length,7);assert.ok(readBatches.every(batch=>batch.length===3&&batch.includes("configuracoes_empresas/"+tenant)));
});

test("lembrete inicial integra conta, auditoria e destinatário na mesma gravação",async()=>{
  const vm=require("node:vm"),writes=[];
  const database={collection:name=>({doc:id=>({id,path:name+"/"+id})}),batch:()=>({set:(ref,data)=>writes.push([ref.path,data]),commit:async()=>{}})};
  const c=vm.createContext({db:database,firebase:{auth:()=>({currentUser:{uid:"qa"}}),firestore:{FieldValue:{serverTimestamp:()=>null}}},usuarioLogado:{authUid:"qa",clientePlataformaId:"tenant",nome:"QA"}});
  c.window=c;vm.runInContext(service,c);
  const result=await c.IntegroControleFinanceiro.criarConta({descricao:"Conta",categoriaId:"cat",valorCentavos:10000,vencimento:"2027-01-31",lembreteAtivo:true,lembreteDiasAntes:3,lembreteHora:"14:00",lembreteDestinatarioAuthUid:"operador"},{id:"conta"});
  assert.equal(result.id,"conta");assert.equal(writes.length,3);
  const r=writes.find(([path])=>path==="financeiro_lembretes/lem_conta_3")[1];
  assert.equal(r.dataLembrete,"2027-01-28");assert.equal(r.horaLembrete,"14:00");assert.equal(r.responsavelAuthUid,"operador");
  await assert.rejects(c.IntegroControleFinanceiro.criarConta({descricao:"Conta",categoriaId:"cat",valorCentavos:10000,vencimento:"2027-01-31",lembreteAtivo:true,lembreteDiasAntes:3,lembreteHora:"14:65"},{id:"invalido"}),/horário/);
  assert.equal(writes.length,3);
  await c.IntegroControleFinanceiro.criarConta({descricao:"Multi",categoriaId:"cat",valorCentavos:10000,vencimento:"2027-01-31",lembreteAtivo:true,lembreteDiasAntes:3,lembreteHora:"14:25",lembreteDestinatariosAuthUid:["operador","qa","operador"]},{id:"multi"});
  const reminders=writes.filter(([path])=>path.startsWith("financeiro_lembretes/lem_multi_3_"));
  assert.equal(reminders.length,2);assert.ok(reminders.every(([,r])=>r.dataLembrete==="2027-01-28"&&r.horaLembrete==="14:25"));
  assert.deepEqual(reminders.map(([,r])=>r.responsavelAuthUid).sort(),["operador","qa"]);
});

test("lembretes respeitam hora, destinatário, sigilo e não duplicam a notificação",async()=>{
  const {criarProcessadorLembretesFinanceiros}=require("../functions/enterprise-finance-reminders"),data=new Map();
  const tenant="tenant_qa",due="2026-12-27";
  const a={clientePlataformaId:tenant,vencimento:due,status:"A_VENCER",descricao:"Dado reservado",saldoCentavos:10000};
  data.set("financeiro_contas/conta",a);
  data.set("usuarios/operador",{authUid:"operador",clientePlataformaId:tenant,acessoLiberado:true,tipoUsuario:"vendedor"});
  data.set("usuarios/externo",{authUid:"externo",clientePlataformaId:"externo",acessoLiberado:true,tipoUsuario:"financeiro"});
  const base={clientePlataformaId:tenant,contaId:"conta",status:"PENDENTE",diasAntes:0,dataLembrete:due};
  data.set("financeiro_lembretes/dia",{...base,horaLembrete:"14:00",responsavelAuthUid:"operador"});
  data.set("financeiro_lembretes/depois",{...base,horaLembrete:"14:27",responsavelAuthUid:"operador"});
  data.set("financeiro_lembretes/fora",{...base,horaLembrete:"14:00",responsavelAuthUid:"externo"});
  const doc=(key)=>({id:key.split("/").at(-1),key,get:async()=>snap(key)});
  const snap=key=>({id:key.split("/").at(-1),ref:{...doc(key),set:async(value)=>data.set(key,{...data.get(key),...value})},exists:data.has(key),data:()=>data.get(key)});
  const db={collection(name){return {doc:id=>doc(name+"/"+id),where(){return this;},limit(){return this;},get:async()=>({docs:[...data.keys()].filter(k=>k.startsWith(name+"/")).map(snap)})};},runTransaction:async fn=>{
    const changes=[],tx={get:async ref=>snap(ref.key),set:(ref,value,opt)=>changes.push([ref.key,opt?.merge?{...data.get(ref.key),...value}:value])};const r=await fn(tx);for(const [key,value] of changes)data.set(key,value);return r;
  }};
  const functions={region:()=>({pubsub:{schedule:cron=>{assert.equal(cron,"*/5 * * * *");return {timeZone:()=>({onRun:fn=>fn})};}}})};
  let now="2026-12-27T17:00:00Z";const run=criarProcessadorLembretesFinanceiros({functions,admin:{firestore:{FieldValue:{serverTimestamp:()=>null}}},db,clock:()=>new Date(now)});
  await run();const key="notificacoes/cfe_lembrete_dia_operador",notification=data.get(key);
  assert.equal(notification.tipo,"COMPROMISSO_LEMBRETE");assert.doesNotMatch(JSON.stringify(notification),/Dado reservado|10000|contaFinanceiraId/);
  assert.equal(data.get("financeiro_lembretes/depois").status,"PENDENTE");assert.equal(data.get("financeiro_lembretes/fora").status,"PENDENTE");
  notification.lida=true;await run();assert.equal(data.get(key).lida,true);
  assert.equal([...data.keys()].filter(k=>k.startsWith("notificacoes/")).length,1);
  now="2026-12-27T17:25:00Z";await run();assert.equal(data.get("financeiro_lembretes/depois").status,"PENDENTE");
  now="2026-12-27T17:30:00Z";await run();assert.equal(data.get("financeiro_lembretes/depois").status,"ENVIADO");
  await run();assert.equal([...data.keys()].filter(k=>k.startsWith("notificacoes/")).length,2);
});

test("Visão geral confirma os dois conjuntos essenciais sem esperar cadastros, usuários, recorrências ou histórico",async()=>{
  const vm=require("node:vm"),nodes=new Map(),drawers=[],calls=[],notices=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  let releaseCatalog,releaseHistory,releasePeople;
  const catalog=new Promise(r=>releaseCatalog=r),history=new Promise(r=>releaseHistory=r),people=new Promise(r=>releasePeople=r);
  let owner="tenant-a";
  const currentDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const account=()=>({id:owner+"-conta",clientePlataformaId:owner,descricao:owner+" conta",tipoMovimento:"PAGAR",statusV27:"VENCE_HOJE",vencimento:currentDay,valorCentavos:10000,saldoCentavos:10000});
  const ctx=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u-a",clientePlataformaId:owner},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{notify:(...x)=>notices.push(x),openDrawer:(...x)=>drawers.push(x)}});
  ctx.window=ctx;vm.runInContext(service,ctx);
  ctx.IntegroControleFinanceiro=new Proxy({...ctx.IntegroControleFinanceiro},{
    get(o,k){if(!String(k).startsWith("listar"))return o[k];return async()=>{calls.push([owner,k]);if(k==="listarContas")return[account()];if(k==="listarCategorias"&&owner==="tenant-a")return catalog;if(k==="listarResponsaveis"&&owner==="tenant-a")return people;if(k==="listarAuditoria"&&owner==="tenant-a")return history;return[];};}
  });
  vm.runInContext(ui,ctx);const app=ctx.IntegroControleFinanceiroUI;
  const loaded=await Promise.race([app.load(),new Promise(r=>setImmediate(()=>r("bloqueado")))]);
  assert.equal(loaded,true);app.selectOverviewCard("VENCE_HOJE");assert.match(node("cfeDashboard").innerHTML,/tenant-a conta/);
  assert.match(node("cfeDashboard").innerHTML,/R\$\s*100,00/);
  assert.equal(calls.filter(([,k])=>["listarAuditoria","listarRecorrencias","listarOrcamentos","listarLembretes"].includes(k)).length,0);
  const filters=app.openOverviewFilters();assert.equal(drawers.length,1,"Abrir gaveta imediatamente, sem formulário de filtros incompleto");assert.match(drawers.at(-1)[2],/Carregando dados/);assert.doesNotMatch(drawers.at(-1)[2],/cfeOverviewFilterDrawer/);
  app.openTab("relatorios");releaseCatalog([{id:"cat",nome:"Cat QA"}]);await filters;assert.equal(drawers.length,1,"Não abrir gaveta atrasada em outra tela");
  app.openTab("dashboard");await app.openOverviewFilters();assert.match(drawers.at(-1)[2],/Cat QA/);
  const audit=app.openTab("auditoria");assert.match(node("cfeAuditoria").innerHTML,/Carregando dados desta tela/);
  owner="tenant-b";ctx.usuarioLogado={tipoUsuario:"master_local",authUid:"u-b",clientePlataformaId:owner};
  assert.equal(await app.load(),true);releaseHistory([{id:"old",acao:"PRIVADO_A"}]);releasePeople([{id:"old-user",nome:"PRIVADO_A"}]);await audit;await new Promise(setImmediate);
  app.selectOverviewCard("VENCE_HOJE");assert.match(node("cfeDashboard").innerHTML,/tenant-b conta/);assert.doesNotMatch(node("cfeDashboard").innerHTML,/tenant-a conta/);
  assert.equal(app.state.audit.length,0);assert.equal(app.state.responsibles.length,0);
});

test("baixa confirmada notifica imediatamente, deduplica e atualiza somente contas e pagamentos",async()=>{
  const vm=require("node:vm"),nodes=new Map(),calls=[],notices=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",value:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const account={id:"a",clientePlataformaId:"t",descricao:"Conta QA",tipoMovimento:"PAGAR",statusV27:"VENCE_HOJE",vencimento:day,valorCentavos:10000,saldoCentavos:10000,valorPagoCentavos:0};
  let confirmed=false,send,releaseAccounts,releasePayments;
  const ctx=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"t"},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{notify:(...x)=>notices.push(x),closeDrawer(){}}});
  ctx.window=ctx;vm.runInContext(service,ctx);
  ctx.IntegroControleFinanceiro=new Proxy({...ctx.IntegroControleFinanceiro,registrarPagamento:async()=>{calls.push("write");await new Promise(r=>send=r);confirmed=true;return{id:"p"};}},{
    get(o,k){if(!String(k).startsWith("listar"))return o[k];return async()=>{calls.push(k);if(k==="listarContas")return confirmed?new Promise(r=>releaseAccounts=r):[account];if(k==="listarPagamentos")return confirmed?new Promise(r=>releasePayments=r):[];return[];};}
  });
  vm.runInContext(ui,ctx);const app=ctx.IntegroControleFinanceiroUI;
  assert.equal(await app.load(),true);await new Promise(setImmediate);calls.length=0;
  node("cfePagValor").value="100,00";node("cfePagData").value=day;
  const first=app.savePayment("a");const duplicate=app.savePayment("a");await new Promise(setImmediate);
  assert.deepEqual(calls,["write"]);assert.equal(notices.length,0);
  send();await new Promise(setImmediate);
  assert.ok(notices.some(([message])=>message==="Pagamento registrado."));
  assert.deepEqual(calls,["write","listarContas","listarPagamentos"]);
  assert.match(node("cfeStatus").textContent,/Atualizando/);
  assert.equal(await app.openDetail("a"),false,"Aguardando valores do servidor");
  releaseAccounts([{...account,statusV27:"PAGO",saldoCentavos:0,valorPagoCentavos:10000}]);
  releasePayments([{id:"p",contaId:"a",clientePlataformaId:"t",dataPagamento:day,valorEfetivoCentavos:10000}]);
  await Promise.all([first,duplicate]);assert.equal(node("cfeStatus").textContent,"");
  assert.match(node("cfeDashboard").innerHTML,/Pago hoje<\/small><span>.*?<\/span><\/span><strong class="cfe-overview-kpi-value">R\$\s*100,00/);
  assert.equal(app.state.accounts[0].saldoCentavos,0);
  assert.equal(calls.filter(k=>k==="write").length,1);
});

test("Visão geral preserva totais e renderização paginada local com 3.000 contas",async()=>{
  const vm=require("node:vm"),nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"});
  const day=n=>fmt.format(new Date(Date.now()+n*86400000));
  const rows=Array.from({length:3000},(_,i)=>({id:"a"+i,clientePlataformaId:"t",descricao:"Conta "+i,tipoMovimento:"PAGAR",vencimento:day([-1,0,4][i%3]),valorCentavos:10000,saldoCentavos:10000}));
  const ctx=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"t"},IntegroV27FinanceWorkflows:{}});
  ctx.window=ctx;vm.runInContext(service,ctx);ctx.IntegroControleFinanceiro=new Proxy({...ctx.IntegroControleFinanceiro,listarContas:async()=>rows,listarPagamentos:async()=>[]},{get:(o,k)=>String(k).startsWith("listar")&&!["listarContas","listarPagamentos"].includes(k)?async()=>[]:o[k]});
  vm.runInContext(ui,ctx);assert.equal(await ctx.IntegroControleFinanceiroUI.load(),true);
  let html=node("cfeDashboard").innerHTML;assert.match(html,/Vence hoje<\/small><span>.*?<\/span><\/span><strong class="cfe-overview-kpi-value">R\$\s*100\.000,00/);
  assert.match(html,/Próximos 7 dias<\/small><span>.*?<\/span><\/span><strong class="cfe-overview-kpi-value">R\$\s*100\.000,00/);
  assert.match(html,/Vencido<\/small><span>.*?<\/span><\/span><strong class="cfe-overview-kpi-value">R\$\s*100\.000,00/);
  assert.equal((html.match(/data-cfe-detail=/g)||[]).length,0);ctx.IntegroControleFinanceiroUI.selectOverviewCard("VENCE_HOJE");html=node("cfeDashboard").innerHTML;assert.equal((html.match(/data-cfe-detail=/g)||[]).length,10);
  assert.equal(node("cfeAuditoria").innerHTML,"");assert.equal(node("cfeRelatorios").innerHTML,"");
});

test("exportação da Visão geral gera PDF e XLSX completos e confirma recorte, sessão e filtros",async()=>{
  const vm=require("node:vm"),ExcelJS=require("../js/vendor/exceljs.min.js"),nodes=new Map(),files=new Map(),audit=[],drawers=[],notices=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const day=n=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date(Date.now()+n*86400000));
  const rows=Array.from({length:16},(_,i)=>({id:"qa"+i,descricao:"Energia QA "+i,clientePlataformaId:"empresa-qa",vencimento:day(0),tipoMovimento:"PAGAR",categoriaId:"energia",valorCentavos:10000,valorPagoCentavos:0,saldoCentavos:10000}));
  rows.push({...rows[0],id:"future",descricao:"Energia distante",vencimento:day(40)},{...rows[0],id:"other",descricao:"Outra categoria",categoriaId:"other"});
  let pendingBlob,holdAudit;
  const ctx=vm.createContext({Blob,ExcelJS,setTimeout(){},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",clientePlataformaId:"empresa-qa",authUid:"uid-qa",nome:"QA"},IntegroV27FinanceWorkflows:{},
    IntegroModuloUtils:{notify:(m,type)=>{if(type==="err")notices.push(m)},openDrawer:(...a)=>drawers.push(a)},
    document:{addEventListener(){},getElementById:node,querySelectorAll:()=>[],dispatchEvent(){},createElement(){return{click(){files.set(this.download.split(".").at(-1),pendingBlob)}}}},
    URL:{createObjectURL(blob){pendingBlob=blob;return "blob:qa"},revokeObjectURL(){}}});
  ctx.window=ctx;vm.runInContext(service,ctx);
  ctx.IntegroControleFinanceiro=new Proxy({...ctx.IntegroControleFinanceiro,listarContas:async()=>rows,listarPagamentos:async()=>[],registrarExportacao:async(format,filters,count)=>{audit.push([format,JSON.parse(JSON.stringify(filters)),count]);if(holdAudit)await holdAudit;}},{get:(o,k)=>String(k).startsWith("listar")&&!["listarContas","listarPagamentos"].includes(k)?async()=>[]:o[k]});
  vm.runInContext(fs.readFileSync(path.join(root,"js/utils/simple-pdf.js"),"utf8"),ctx);vm.runInContext(ui,ctx);const app=ctx.IntegroControleFinanceiroUI;
  assert.equal(await app.load(),true);
  app.state.overview.category="energia";app.selectOverviewCard("VENCE_HOJE");
  assert.equal((node("cfeDashboard").innerHTML.match(/data-cfe-detail=/g)||[]).length,10,"UI paginada");
  app.openExport("overview");assert.match(drawers.at(-1)[2],/Vence hoje/);assert.match(drawers.at(-1)[2],/>16</);
  await app.exportPdf("overview");await app.exportExcel("overview");
  const pdf=await files.get("pdf").text();assert.match(pdf,/^%PDF-1\.4/);assert.match(pdf,/Energia QA 15/);assert.doesNotMatch(pdf,/Energia distante|Outra categoria/);
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(Buffer.from(await files.get("xlsx").arrayBuffer()));
  assert.equal(wb.getWorksheet("Detalhado").rowCount,17);assert.equal(audit.length,2);
  for(const [,filters,count] of audit){assert.equal(count,16);assert.equal(filters.origem,"VISAO_GERAL");assert.equal(filters.category,"energia");assert.equal(filters.section,"VENCE_HOJE");assert.equal(filters.effectiveStart,day(0));}
  let release;holdAudit=new Promise(r=>release=r);files.clear();app.openExport("overview");const pending=app.exportPdf("overview");await new Promise(setImmediate);
  app.state.overview.search="mudou";release();await pending;assert.equal(files.size,0,"filtros alterados durante auditoria não geram arquivo");
  holdAudit=null;app.state.overview.search="";app.openExport("overview");ctx.usuarioLogado.clientePlataformaId="outro";await app.exportExcel("overview");assert.equal(files.size,0,"empresa alterada não gera arquivo");
  assert.ok(notices.length>=2);
});


test("lembrete individual com acesso financeiro e compromisso genérico compartilham execução sem duplicação",async()=>{
  const vm=require("node:vm"), {criarProcessadorLembretesFinanceiros}=require("../functions/enterprise-finance-reminders");
  const m=new Map(),tenant="tenant_qa";
  for(const [uid,role,permissoes] of [["fin","financeiro",{controleFinanceiro:{ver:true}}],["vendor","vendedor",{}]])m.set("usuarios/"+uid,{authUid:uid,clientePlataformaId:tenant,acessoLiberado:true,status:"ATIVO",tipoUsuario:role,permissoes});
  const doc=path=>({path,id:path.split("/").at(-1),get:async()=>snap(path),set:async(v,o)=>m.set(path,o?.merge?{...m.get(path),...v}:v)});
  const snap=path=>({id:path.split("/").at(-1),ref:doc(path),exists:m.has(path),data:()=>m.get(path)});
  const q=(name,filters=[])=>({doc:id=>doc(name+"/"+id),where:(f,op,v)=>q(name,[...filters,[f,op,v]]),limit(){return this},orderBy(){return this},get:async()=>({docs:[...m.keys()].filter(k=>k.startsWith(name+"/")&&filters.every(([f,op,v])=>op==="=="?m.get(k)[f]===v:m.get(k)[f]<=v)).map(snap)})});
  const batch=()=>{const writes=[];return {set:(r,v,o)=>writes.push([r.path,v,o]),commit:async()=>{for(const[k,v,o]of writes)m.set(k,o?.merge?{...m.get(k),...v}:v)}}};
  const db={collection:name=>q(name),batch,runTransaction:async f=>{const b=batch();const result=await f({get:async r=>snap(r.path),set:b.set});await b.commit();return result;}};
  const context=vm.createContext({db,firebase:{auth:()=>({currentUser:{uid:"qa"}}),firestore:{FieldValue:{serverTimestamp:()=>new Date()}}},usuarioLogado:{authUid:"qa",clientePlataformaId:tenant,nome:"QA"}});
  context.window=context;vm.runInContext(service,context);

  const input={descricao:"Pagamento confidencial QA",tipoMovimento:"PAGAR",valorCentavos:12345,vencimento:"2027-01-20",categoriaId:"cat_a",lembreteAtivo:true,lembreteDiasAntes:2,lembreteHora:"14:27",lembreteDestinatariosAuthUid:["fin","vendor","fin"]};
  const a=await context.IntegroControleFinanceiro.criarConta(input,{id:"e2e-lembrete-conta"});
  assert.equal(a.id,"e2e-lembrete-conta");const reminders=[...m.entries()].filter(([k])=>k.startsWith("financeiro_lembretes/"));
  assert.equal(reminders.length,2);assert.ok(reminders.every(([,r])=>r.horaLembrete==="14:27"&&r.dataLembrete==="2027-01-18"));
  let clock="2027-01-18T17:25:00Z";const functions={region:()=>({pubsub:{schedule:c=>{assert.equal(c,"*/5 * * * *");return {timeZone:tz=>{assert.equal(tz,"America/Sao_Paulo");return {onRun:f=>f}}}}}})};
  const run=criarProcessadorLembretesFinanceiros({functions,admin:{firestore:{FieldValue:{serverTimestamp:()=>new Date(clock)}}},db,clock:()=>new Date(clock)});
  const early=await run();assert.equal(early.notificationsWritten,0);
  clock="2027-01-18T17:30:00Z";const due=await run();assert.equal(due.notificationsWritten,2);
  const retry=await run();assert.equal(retry.notificationsWritten,0);
  const records=[...m.entries()].filter(([k])=>k.startsWith("notificacoes/"));
  assert.equal(records.length,2);assert.ok(reminders.every(([k])=>m.get(k).status==="ENVIADO"));
  const payload=Object.fromEntries(records.map(([k,v])=>[v.destinatarioAuthUid,{...v,id:k.split("/").at(-1)}]));
  assert.match(payload.fin.mensagem,/Pagamento confidencial QA/);assert.equal(payload.fin.rota.entidadeId,a.id);assert.equal(payload.vendor.tipo,"COMPROMISSO_LEMBRETE");assert.doesNotMatch(JSON.stringify(payload.vendor),/Pagamento confidencial QA|12345|contaFinanceiraId|rota|entidadeId/);
});


test("Lançamentos contém somente criação; contas existentes permanecem na Visão geral",()=>{
  const start=ui.indexOf("  function renderLaunches(){"),end=ui.indexOf("  function filteredAccounts(",start),launch=ui.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.doesNotMatch(launch,/id="cfeNovaConta"|Novo lançamento/);
  assert.match(ui,/if\(tab==="lancamentos"\)\{renderLaunches\(\);return openAccount\(\);\}/);
  assert.match(ui,/if\(state\.tab==="lancamentos"&&!isOperationalMode\(\)\)openTab\("dashboard"\)/);
  assert.doesNotMatch(launch,/state\.accounts|accountCards|bindAccountCards|cfeLaunchSearch|cfeLaunchType|cfeLaunchStatus|Exibir mais/);
  assert.match(ui,/const canManageLaunches=\(\)=>access\(\)\.canEdit/);
  assert.match(ui,/if\(state\.tab==="lancamentos"\)openTab\("dashboard"\)/);
});

test("relatório realizado inclui baixa de conta vencida fora do período e ignora estorno", async()=>{
  const vm=require("node:vm"),view={},nodes={financeiro:{classList:{contains:()=>true}},controleFinanceiroEmpresarialRoot:{},cfeRelatorios:view,cfeChartType:{}};
  const context=vm.createContext({document:{addEventListener(){},querySelectorAll:()=>[],getElementById:id=>nodes[id],dispatchEvent(){}},CustomEvent:class{},IntegroV27FinanceWorkflows:{},usuarioLogado:{tipoUsuario:"master_local",clientePlataformaId:"tenant-qa",authUid:"qa"}});
  context.window=context;vm.runInContext(service,context);
  const accounts=[{id:"out",clientePlataformaId:"tenant-qa",tipoMovimento:"PAGAR",vencimento:"2026-11-01",saldoCentavos:0,valorCentavos:5000,categoriaNome:"Material",fornecedorNome:"Loja QA"},
    {id:"in",clientePlataformaId:"tenant-qa",tipoMovimento:"RECEBER",vencimento:"2026-12-12",saldoCentavos:0,valorCentavos:8000,categoriaNome:"Serviço",fornecedorNome:"Cliente QA"}];
  const payments=[{id:"p1",contaId:"out",dataPagamento:"2026-12-10",valorEfetivoCentavos:5000},{id:"p2",contaId:"in",dataPagamento:"2026-12-11",valorEfetivoCentavos:8000},{id:"p3",contaId:"out",dataPagamento:"2026-12-10",valorEfetivoCentavos:9000,estornado:true},{id:"p1",contaId:"out",dataPagamento:"2026-12-10",valorEfetivoCentavos:5000}];
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro,listarContas:async()=>accounts,listarPagamentos:async()=>payments},{get:(o,k)=>String(k).startsWith("listar")&&!["listarContas","listarPagamentos"].includes(k)?async()=>[]:o[k]});
  vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;assert.equal(await app.load(),true);
  Object.assign(app.state.filters,{start:"2026-12-07",end:"2026-12-13"});app.openTab("relatorios");
  assert.match(view.innerHTML,/>Pagamentos realizados<\/small><strong>R\$\s*50,00<\/strong>/);
  assert.match(view.innerHTML,/>Recebimentos realizados<\/small><strong>R\$\s*80,00<\/strong>/);
  assert.match(view.innerHTML,/>Resultado líquido<\/small><strong>R\$\s*30,00<\/strong>/);
  assert.match(view.innerHTML,/Maiores gastos por fornecedor[\s\S]*Loja QA/);
  assert.match(view.innerHTML,/Melhores entradas por fonte[\s\S]*Cliente QA/);
  app.state.payments.push({id:"p4",contaId:"out",dataPagamento:"2026-12-11"});app.openTab("relatorios");
  assert.match(view.innerHTML,/Há baixas sem data ou valor confirmado/);
});

test("solicitação de criação não materializa conta; aprovação por outro operador gera parcelas uma única vez",async()=>{
  const {criarFluxosFinanceirosV27}=require("../functions/v27-finance-workflows");
  const docs=new Map(),put=(p,d)=>docs.set(p,d);
  const tenant="tenant-qa",user=(id,permissions)=>({authUid:id,clientePlataformaId:tenant,acessoLiberado:true,status:"ATIVO",tipoUsuario:"administrativo",usarPermissoesPersonalizadas:true,permissoesUsuario:{controleFinanceiro:{ver:true,...permissions}},nome:id});
  put("usuarios/requester",user("requester",{solicitar_criacao:true,aprovar:true,editar:false}));
  put("usuarios/approver",user("approver",{aprovar:true}));put("usuarios/readonly",user("readonly",{}));
  put("financeiro_categorias/cat",{clientePlataformaId:tenant,nome:"Categoria QA"});
  let sequence=0;
  const snapshot=(ref)=>({id:ref.id,ref,exists:docs.has(ref.path),data:()=>docs.get(ref.path)});
  const makeRef=(path)=>({path,id:path.split("/").at(-1),get:async()=>snapshot(makeRef(path))});
  const query=(collection,filters=[])=>({where:(field,op,val)=>query(collection,[...filters,[field,val]]),limit(){return this;},doc:(id)=>makeRef(collection+"/"+(id||"auto"+(++sequence))),get:async()=>{const list=[...docs.keys()].filter(p=>p.startsWith(collection+"/")&&filters.every(([field,v])=>docs.get(p)[field]===v)).map(p=>snapshot(makeRef(p)));return {docs:list,size:list.length,empty:!list.length};}});
  const db={collection:name=>query(name),runTransaction:async(fn)=>{const writes=[];const result=await fn({get:ref=>ref.get(),set:(ref,d,opt)=>writes.push([ref,d,opt])});for(const [ref,d,opt] of writes)put(ref.path,opt?.merge?{...docs.get(ref.path),...d}:d);return result;}};
  const functions={https:{HttpsError:class extends Error{constructor(code,message){super(message);this.code=code;}}}};
  const admin={firestore:{FieldValue:{serverTimestamp:()=>"ts"}},auth:()=>({verifyIdToken:async()=>({uid:"approver",auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:"password"}})})};
  const flow=criarFluxosFinanceirosV27({admin,functions,db}),ctx=uid=>({auth:{uid}});
  const request={tipo:"CRIACAO",operacaoId:"operation001",patch:{descricao:"Compra QA",tipoMovimento:"PAGAR",categoriaId:"cat",valorCentavos:10001,vencimento:"2026-12-31",modo:"PARCELADA",parcelas:3,lembreteAtivo:true,lembreteDiasAntes:1,lembreteHora:"14:37",lembreteDestinatariosAuthUid:["requester","readonly","requester"]}};
  const reminders=()=>[...docs.entries()].filter(([p])=>p.startsWith("financeiro_lembretes/")).map(([,d])=>d);
  const count=()=>[...docs.keys()].filter(p=>p.startsWith("financeiro_contas/")).length;
  await assert.rejects(flow.solicitarAlteracao(request,ctx("readonly")),/Sem permissão/);
  const pending=await flow.solicitarAlteracao(request,ctx("requester"));
  assert.equal(pending.status,"PENDENTE");assert.equal(count(),0);assert.equal(reminders().length,0);
  assert.equal((await flow.solicitarAlteracao(request,ctx("requester"))).solicitacaoId,pending.solicitacaoId);
  await assert.rejects(flow.decidirSolicitacao({solicitacaoId:pending.solicitacaoId,decisao:"APROVAR"},ctx("requester")),/própria/);
  assert.equal(count(),0);
  await flow.decidirSolicitacao({solicitacaoId:pending.solicitacaoId,decisao:"APROVAR",confirmacaoToken:"confirmacao-senha-qa-0001"},ctx("approver"));
  const created=[...docs.entries()].filter(([p])=>p.startsWith("financeiro_contas/")).map(([,d])=>d);
  assert.deepEqual(created.map(a=>a.valorCentavos),[3334,3334,3333]);assert.deepEqual(created.map(a=>a.vencimento),["2026-12-31","2027-01-31","2027-02-28"]);
  assert.ok(created.every(a=>a.criadoPorAuthUid==="requester"&&a.aprovadoPorAuthUid==="approver"&&a.valorPagoCentavos===0&&a.clientePlataformaId===tenant));
  assert.equal(reminders().length,6);assert.ok(reminders().every(r=>r.status==="PENDENTE"&&r.horaLembrete==="14:37"&&r.clientePlataformaId===tenant));
  assert.deepEqual([...new Set(reminders().map(r=>r.dataLembrete))],["2026-12-30","2027-01-30","2027-02-27"]);
  await assert.rejects(flow.decidirSolicitacao({solicitacaoId:pending.solicitacaoId,decisao:"APROVAR"},ctx("approver")),/já foi decidida/);
  const rejected=await flow.solicitarAlteracao({...request,operacaoId:"operation002"},ctx("requester"));
  await flow.decidirSolicitacao({solicitacaoId:rejected.solicitacaoId,decisao:"REJEITAR",motivo:"Não autorizado"},ctx("approver"));assert.equal(count(),3);assert.equal(reminders().length,6);
  put("usuarios/externo",{...user("externo",{}),clientePlataformaId:"tenant-b"});
  await assert.rejects(flow.solicitarAlteracao({...request,operacaoId:"operation004",patch:{...request.patch,lembreteDestinatariosAuthUid:["externo"]}},ctx("requester")),/fora da empresa/);
  await assert.rejects(flow.solicitarAlteracao({...request,operacaoId:"operation003",patch:{...request.patch,modo:"RECORRENTE"}},ctx("requester")),/Solicitações aceitam/);
});

test("Lançamentos abre diretamente e não aguarda leitura de contas ou pagamentos",async()=>{
  const vm=require("node:vm"),nodes=new Map(),drawers=[],calls=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:"",classList:{contains:()=>true,toggle(){}},style:{},querySelectorAll:()=>[]});return nodes.get(id);};
  const context=vm.createContext({document:{getElementById:node,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){}},CustomEvent:class{},console:{error(){}},usuarioLogado:{tipoUsuario:"master_local",authUid:"u",clientePlataformaId:"tenant"},IntegroV27FinanceWorkflows:{},IntegroModuloUtils:{openDrawer:(...args)=>drawers.push(args),notify(){}},trocarTela:()=>true});
  context.window=context;vm.runInContext(service,context);
  context.IntegroControleFinanceiro=new Proxy({...context.IntegroControleFinanceiro},{get(o,k){return String(k).startsWith("listar")?async()=>{calls.push(k);return [];}:o[k];}});
  vm.runInContext(ui,context);const app=context.IntegroControleFinanceiroUI;
  assert.equal(app.openEnterprise("lancamentos"),true);
  await new Promise(r=>setImmediate(r));
  assert.equal(app.state.tab,"lancamentos");
  assert.match(drawers.at(-1)[2],/cfeFormDescricao/);
  assert.ok(!calls.includes("listarContas")&&!calls.includes("listarPagamentos"));
  assert.ok(calls.includes("listarCategorias"));
});
