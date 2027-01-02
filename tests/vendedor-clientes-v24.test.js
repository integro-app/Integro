const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'js', 'vendedor-unificado.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'vendedor-operacao.css'), 'utf8');

test('v24 separa leads recebidos e minha carteira', () => {
  assert.match(js, /clientesAbaAtual = "leads"/);
  assert.match(js, /Leads recebidos/);
  assert.match(js, /Minha carteira/);
  assert.match(js, /clienteEmFluxoLead/);
});

test('v24 usa tabela no desktop e cards no mobile', () => {
  assert.match(js, /vendedor-clientes-table/);
  assert.match(js, /vendedor-clientes-mobile/);
  assert.match(css, /@media\(max-width:900px\).*vendedor-clientes-table-wrap\{display:none\}/s);
});

test('v24 abre drawer comercial ao clicar no cliente', () => {
  assert.match(js, /abrirDrawerClienteVendedor/);
  assert.match(js, /Atendimento do lead/);
  assert.match(js, /Editar cadastro/);
  assert.match(js, /Converter em venda/);
});

test('status convertido nao pode ser selecionado manualmente', () => {
  const inicio = js.indexOf('function selectStatusLead');
  const fim = js.indexOf('function resumoCampoDrawer', inicio);
  const bloco = js.slice(inicio, fim);
  assert.doesNotMatch(bloco, /\["CONVERTIDO"/);
  assert.match(bloco, /Convertido é definido automaticamente somente após uma venda válida/);
});

test('alteracao rapida de lead usa ClientesService.registrarAtendimento', () => {
  assert.match(js, /ClientesService\.registrarAtendimento/);
  assert.match(js, /retornarClienteParaLeads/);
  assert.match(js, /RETORNO_AGENDADO/);
});


test('v24.1 alinha cabecalho e corpo pela mesma grade de colunas', () => {
  assert.match(js, /<colgroup>/);
  assert.match(js, /col-nome/);
  assert.match(js, /col-acoes/);
  assert.match(css, /table-layout:fixed/);
  assert.doesNotMatch(css, /\.vendedor-clientes-table tbody tr:before/);
  assert.match(css, /status-is-atendimento td:first-child/);
  assert.match(css, /th:nth-child\(8\).*td:nth-child\(8\)/s);
});

test('v24.2 isola a execucao da pesquisa por aba', () => {
  assert.match(js, /clientesPesquisaExecutadaPorAba = \{ leads: false, carteira: false \}/);
  assert.match(js, /clientesPesquisaExecutadaPorAba\[clientesAbaAtual\] = true/);
  assert.match(js, /clientesPesquisaExecutada = clientesPesquisaExecutadaPorAba\[clientesAbaAtual\] === true/);
});

test('v24.2 destaca edicao de status do lead no topo do drawer', () => {
  const inicio = js.indexOf('function conteudoDrawerCliente');
  const fim = js.indexOf('async function abrirDrawerCliente', inicio);
  const bloco = js.slice(inicio, fim);
  assert.match(bloco, /vendedor-lead-status-destaque/);
  assert.match(bloco, /clienteDrawerStatusLead/);
  assert.match(bloco, /salvarStatusLeadDrawerBtn/);
  assert.ok(bloco.indexOf('vendedor-lead-status-destaque') < bloco.indexOf('vendedor-cliente-drawer-tabs'));
  assert.match(css, /\.vendedor-lead-status-destaque\{/);
});

test('v24.2 normaliza underscore para cores corretas de status', () => {
  const inicio = js.indexOf('function statusClienteMeta');
  const fim = js.indexOf('function badgeStatusCliente', inicio);
  const bloco = js.slice(inicio, fim);
  assert.match(bloco, /replaceAll\("_", " "\)/);
});


test('v24.3 remove lead devolvido do escopo operacional do vendedor', () => {
  assert.match(js, /clienteRetornadoAoSetorLeads/);
  assert.match(js, /RETORNADO_LEADS/);
  assert.match(js, /AGUARDANDO_REDISTRIBUICAO/);
  assert.match(js, /clientesDoVendedor\(\).*?!clienteRetornadoAoSetorLeads/s);
});

test('v24.3 devolucao usa fluxo oficial de indicacao e limpa vinculo do vendedor', () => {
  assert.match(js, /IntegroIndicacoes\.devolverIndicacaoAoSetor/);
  assert.match(js, /devolverLeadAoSetorVendedor/);
  const service = fs.readFileSync(path.join(root, 'js', 'services', 'clientes-service.js'), 'utf8');
  const inicio = service.indexOf('async function retornarClienteParaLeads');
  const fim = service.indexOf('async function validarDestino', inicio);
  const bloco = service.slice(inicio, fim);
  assert.match(bloco, /statusAtendimento: "AGUARDANDO_REDISTRIBUICAO"/);
  assert.match(bloco, /vendedorId: ""/);
  assert.match(bloco, /vendedorAuthUid: ""/);
  assert.match(bloco, /equipeId: ""/);
});

test('v24.4 atribui lead usando o auth uid validado do vendedor', () => {
  const service = fs.readFileSync(path.join(root, 'js', 'services', 'indicacoes-service.js'), 'utf8');
  const inicio = service.indexOf('async function atribuirIndicacao');
  const fim = service.indexOf('async function iniciarAtendimento', inicio);
  const bloco = service.slice(inicio, fim);
  assert.match(bloco, /const vendedorDestino = await validarDestinoVendedorIndicacao/);
  assert.match(bloco, /vendedorAuthUidValidado/);
  assert.match(bloco, /vendedorDocumentoId/);
  assert.match(bloco, /vendedorAuthUid:\s*vendedorAuthUidValidado/);
});

test('v24.4 rules aceitam vinculo legado do proprio vendedor e permitem gerir notificacao propria', () => {
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.match(rules, /function currentUserIds\(\)/);
  assert.match(rules, /function isCurrentUserValue\(value\)/);
  assert.match(rules, /isCurrentUserValue\(data\.get\("vendedorDocumentoId", ""\)\)/);
  assert.match(rules, /function canUpdateOwnNotificacao\(\)/);
  assert.match(rules, /"lida"[\s\S]*"excluida"[\s\S]*"atualizadoEm"/);
  const notificacoes = rules.slice(rules.indexOf("match /notificacoes/{id} {"), rules.indexOf("match /presencas_chat/{uid} {"));
  // O mesmo ramo de manutenção/gestão permanece para avisos não descartados,
  // isolado da transição permanente (que não pode ser revertida por ele).
  assert.match(notificacoes, /allow update: if revisaoPermiteEscrita\(\) && resource\.data\.get\("descartadaDefinitivamente", false\) != true &&\s*\(request\.resource\.data\.get\("descartadaDefinitivamente", false\) == true\s*\? canDiscardOwnNotificacao\(\)\s*:\s*unchanged\(\["descartadaDefinitivamente", "descartadaEm", "descartadaPor"\]\) &&\s*\(canUpdateOwnNotificacao\(\) \|\|\s*\(isSameTenantRead\(\) && isSameTenantWrite\(\) && isTenantImmutable\(\) && isOperationalCreator\(request\.resource\.data\)\)\)\);/);
  assert.match(notificacoes, /let ids = currentUserIds\(\);[\s\S]*isNonEmptyString\(data\.get\("vendedorDocumentoId", ""\)\) && data\.get\("vendedorDocumentoId", ""\) in ids/);
  assert.match(notificacoes, /function canUpdateOwnNotificacao\(\)[\s\S]*?alterados\.hasOnly\(\[[\s\S]*?"lida"[\s\S]*?"excluida"[\s\S]*?"atualizadoEmTexto"\s*\]\) && validTenantProfile\(perfil\) &&[\s\S]*?resourceTenantId\(\) == perfil\.get\("clientePlataformaId", ""\) &&[\s\S]*?requestTenantId\(\) == perfil\.get\("clientePlataformaId", ""\) &&[\s\S]*?notificacaoDoUsuario\(resource\.data\) && isActiveUser\(\)/);
  assert.match(notificacoes, /function canDiscardOwnNotificacao\(\)[\s\S]*?old\.get\("destinatarioAuthUid", ""\) == currentUid\(\)[\s\S]*?next\.get\("descartadaEm", null\) == request\.time/);
  assert.match(notificacoes, /allow delete: if false;/);
});

test('v24.4 gera notificacao ao aprovar ou recusar movimentacao', () => {
  const financial = fs.readFileSync(path.join(root, 'js', 'services', 'financial-operations.js'), 'utf8');
  assert.match(financial, /MOVIMENTACAO_APROVADA/);
  assert.match(financial, /MOVIMENTACAO_RECUSADA/);
  assert.match(financial, /origemTela:\s*"movimentacoes"/);
  assert.match(financial, /destinatarioAuthUid/);
  assert.ok((financial.match(/transaction\.set\(notifRef, payloadNotificacaoSolicitacao/g) || []).length >= 3);
});

test('sino do vendedor fica no cabeçalho e preserva a abertura da origem', () => {
  const nav = fs.readFileSync(path.join(root, 'js', 'unified-navigation.js'), 'utf8');
  const central = fs.readFileSync(path.join(root, 'js', 'modules', 'notification-center.js'), 'utf8');
  const master = fs.readFileSync(path.join(root, 'master-local.html'), 'utf8');
  assert.match(central, /bell\.dataset\.integroSidebarBell = ""/);
  assert.match(central, /data-nc-sidebar-count/);
  assert.match(nav, /abrirGavetaNotificacoesMaster/);
  assert.match(master, /trocarAbaClientesVendedor\?\.\("leads"\)/);
  assert.match(master, /trocarTela\?\.\("movimentacoes"\)/);
  assert.match(master, /Marcar lida/);
  assert.match(master, /Marcar não lida/);
  assert.match(master, /excluirNotificacaoIntegro/);
});

test('v24.5 unifica gaveta e carregador oficial de notificacoes do vendedor', () => {
  const vendedor = fs.readFileSync(path.join(root, 'vendedor.html'), 'utf8');
  assert.match(vendedor, /carregarNotificacoesVendedorOficial/);
  assert.ok((vendedor.match(/await window\.carregarNotificacoes\?\.\(\)/g) || []).length >= 2);
  assert.match(vendedor, /adicionar\("destinatarioAuthUid", authUid\)/);
  assert.match(vendedor, /adicionar\("usuarioId", authUid\)/);
});

test('v24.5 recebe notificacoes direcionadas em tempo real pelo auth uid', () => {
  const vendedor = fs.readFileSync(path.join(root, 'vendedor.html'), 'utf8');
  assert.match(vendedor, /iniciarNotificacoesTempoRealVendedor/);
  assert.match(vendedor, /where\("destinatarioAuthUid", "==", authUid\)/);
  assert.match(vendedor, /\.onSnapshot\(/);
  assert.match(vendedor, /window\.carregarNotificacoes\?\.\(\)/);
});

test('v24.6 notificacao de lead usa auth uid como destinatario soberano', () => {
  const service = fs.readFileSync(path.join(root, 'js', 'services', 'indicacoes-service.js'), 'utf8');
  const inicio = service.indexOf('async function registrarNotificacaoIndicacao');
  const fim = service.indexOf('async function buscarClienteExistenteParaIndicacao', inicio);
  const bloco = service.slice(inicio, fim);
  assert.match(bloco, /const destinatarioAuthUid/);
  assert.match(bloco, /usuarioId: destinatarioAuthUid/);
  assert.match(bloco, /destinatarioId: destinatarioAuthUid/);
  assert.match(bloco, /vendedorId: vendedorDocumentoId \|\| vendedorAuthUid/);
  assert.match(bloco, /ehNovoLead && vendedorAuthUid !== destinatarioAuthUid/);
  assert.match(bloco, /vendedorDocumentoId/);
});

test('v24.5 filtro global de notificacoes reconhece auth uid e ids legados sem liberar o tenant inteiro', () => {
  const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
  const inicio = app.indexOf('function notificacaoPertenceAoUsuario');
  const fim = app.indexOf('async function carregarNotificacoesLayout', inicio);
  const bloco = app.slice(inicio, fim);
  assert.match(bloco, /destinatarioAuthUid/);
  assert.match(bloco, /vendedorAuthUid/);
  assert.match(bloco, /vendedorDocumentoId/);
  assert.doesNotMatch(bloco, /notificacao\.clientePlataformaId === tenantId/);
});

test('v24.5 reconcilia notificacao faltante de lead ja atribuido sem recriar excluida', () => {
  const service = fs.readFileSync(path.join(root, 'js', 'services', 'indicacoes-service.js'), 'utf8');
  const vendedor = fs.readFileSync(path.join(root, 'vendedor.html'), 'utf8');
  assert.match(service, /async function garantirNotificacaoLeadAtribuido/);
  assert.match(service, /if \(existente\.exists\) return false/);
  assert.match(service, /\["ATRIBUIDA", "EM_ATENDIMENTO"\]/);
  assert.match(vendedor, /IntegroIndicacoes\.garantirNotificacaoLeadAtribuido/);
  assert.match(vendedor, /__integroReconciliandoNotificacoesLeads/);
});


test('v24.6 vendedor filtra notificacao pelo destinatarioAuthUid antes de aliases legados', () => {
  const vendedor = fs.readFileSync(path.join(root, 'vendedor.html'), 'utf8');
  assert.match(vendedor, /function notificacaoPertenceEstritamenteAoVendedor/);
  assert.match(vendedor, /const destinatarioCanonico = String\(item\.destinatarioAuthUid/);
  assert.match(vendedor, /if \(destinatarioCanonico\) return destinatarioCanonico === String\(authUid/);
  assert.match(vendedor, /notificacaoPertenceEstritamenteAoVendedor\(item, authUid/);
});

test('v24.6 rules tornam destinatarioAuthUid soberano para notificacao direcionada', () => {
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const inicio = rules.indexOf('function notificacaoDoUsuario');
  const fim = rules.indexOf('function canReadNotificacao', inicio);
  const bloco = rules.slice(inicio, fim);
  assert.match(bloco, /isNonEmptyString\(destinatarioAuthUid\) && destinatarioAuthUid in ids/);
  assert.match(bloco, /destinatarioAuthUid == ""/);
});


test("notificação abre lead exato do vendedor e inicia atendimento com validação de escopo", () => {
  const vendedor = fs.readFileSync(path.join(__dirname, "..", "js", "vendedor-unificado.js"), "utf8");
  const indicacoes = fs.readFileSync(path.join(__dirname, "..", "js", "services", "indicacoes-service.js"), "utf8");
  assert.match(vendedor, /async function abrirLeadsRecebidosVendedor/);
  assert.match(vendedor, /usuarioNoEscopoIndicacao/);
  assert.match(vendedor, /get\(\{ source: "server" \}\)/);
  assert.match(vendedor, /atendimentoLeadV27/);
  assert.match(vendedor, /indicacaoId:idIndicacao,acao:"CONSULTAR"/);
  assert.match(vendedor, /abrirFormularioCliente\("",\{\.\.\.resposta/);
  const backend=fs.readFileSync(path.join(root,"functions/v27-client-approvals.js"),"utf8");
  assert.match(backend,/vendedorLead\(lead,uid,usuario\)/);
  assert.match(backend,/leadAtivo\(lead\)/);
  assert.match(indicacoes, /statusAtendimento:\s*"EM_ATENDIMENTO"/);
});

function telaBuscaVendedor() {
  const vm = require('node:vm');
  const busca = { value: '' };
  const tela = { children: [], dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
  const usuario = { authUid: 'vendedor-qa', clientePlataformaId: 'tenant-qa' };
  const clientes = [
    { id: 'cliente-qa', vendedorAuthUid: 'vendedor-qa', clientePlataformaId: 'tenant-qa', nome: 'João da Conceição QA', documento: '123.456.789-00', telefonePrincipal: '(11) 98888-7766' },
    { id: 'outro-qa', vendedorAuthUid: 'outro-vendedor', clientePlataformaId: 'tenant-qa', nome: 'João Oculto QA', telefonePrincipal: '(11) 98888-7766' }
  ];
  const lead = { id: 'lead-qa', nomeCliente: 'Márcia de Sá QA', vendedorAuthUid: 'vendedor-qa', clientePlataformaId: 'tenant-qa', documentoNormalizado: '30000000001', telefoneNormalizado: '11900002001', statusIndicacao: 'ATRIBUIDA' };
  const query = { where: () => query, limit: () => query, get: async () => ({ docs: [{ id: lead.id, data: () => lead }] }) };
  const window = { db: { collection: () => query }, IntegroAcesso: { acessoUsuario: () => ({ perfil: 'vendedor' }) }, IntegroIndicacoes: { usuarioNoEscopoIndicacao: () => true } };
  const document = { addEventListener() {}, getElementById(id) { return id === 'clientes' ? tela : id === 'buscaClientesVendedorInput' ? busca : null; } };
  vm.runInNewContext(js, { window, document, State: { getUsuario: () => usuario, getClientes: () => clientes }, MutationObserver: class { observe() {} }, setTimeout() {}, console });
  return { abrir: aba => window.trocarAbaClientesVendedor(aba), buscar(termo) { busca.value = termo; window.executarPesquisaClientesVendedor(); }, html: () => tela.innerHTML };
}

test('busca do vendedor encontra a carteira por nome sem acento, CPF e telefone com ou sem máscara', () => {
  const ui = telaBuscaVendedor();
  ui.abrir('carteira');
  for (const termo of ['joao da conceicao', '12345678900', '123.456.789-00', '11988887766', '(11) 98888-7766']) {
    ui.buscar(termo);
    const html = ui.html();
    assert.match(html, /vendedor-clientes-table[\s\S]*João da Conceição QA/, 'tabela: ' + termo);
    assert.match(html, /vendedor-clientes-mobile[\s\S]*João da Conceição QA/, 'cards: ' + termo);
    assert.doesNotMatch(html, /João Oculto QA/);
  }
  ui.buscar('XYZ11988887766');
  assert.match(ui.html(), /Nenhum resultado encontrado/);
});

test('busca do vendedor encontra leads sem ficha por nome e números formatados', async () => {
  const ui = telaBuscaVendedor();
  ui.abrir('leads');
  for (const termo of ['marcia de sa', '300.000.000-01', '(11) 90000-2001']) {
    ui.buscar(termo);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(ui.html(), /Márcia de Sá QA/, termo);
    assert.doesNotMatch(ui.html(), /João da Conceição QA|João Oculto QA/);
  }
});

test("nova venda usa ficha confirmada diretamente sem esperar recarga geral e não repete criação", async () => {
  const vm=require("node:vm");
  const fonte=js.slice(js.indexOf("  function prepararArquivosCadastroVendedor"),js.indexOf("  async function excluirCliente("));
  const campos={clienteVendedorNome:{value:"CLIENTE TESTE"},clienteVendedorDocumento:{value:"52998224725"},
    clienteVendedorTelefone:{value:"11999998888"},statusConsultaDocumentoCliente:{textContent:""},
    salvarClienteVendedorBtn:{disabled:false,isConnected:true,textContent:"Criar cliente"}};
  let clientes=[],chamadas=0,leituras=0,recarregou=0,abriu="",falharLeitura=true;
  const mensagens=[];
  const u={authUid:"vend",clientePlataformaId:"tenant",equipeId:"equipe"};
  const ctx={window:null,console:{error(){}},setTimeout,clearTimeout,
    usuarioAtual:u,leadCadastroAtual:null,State:{getUsuario:()=>u,getTenantId:()=>"tenant",getClientes:()=>clientes,setClientes:v=>{clientes=v}},
    document:{getElementById:id=>campos[id]||null,querySelector:()=>null},
    texto:x=>String(x??"").trim(),documentoFiscalVendedor:s=>s.replace(/\D/g,""),
    documentoClienteConsultado:{liberado:true,doc:"52998224725",documento:"52998224725",tenant:"tenant"},
    cadastrosVendedorPendentes:new Map(),chaveCadastroVendedor:(t,u,d)=>JSON.stringify([t,u,"",d]),origemCadastroNovaVenda:true,referenciasFormularioCliente:()=>[],nomesArquivosInput:()=>[],
    callableClientes:n=>async()=>{assert.equal(n,"cadastrarClienteOperacionalV27");chamadas++;return {data:{ok:true,clienteOperacionalId:"c1"}}},
    db:{collection:n=>({doc:id=>({get:async opts=>{
      assert.equal(n,"clientes_operacionais");assert.equal(id,"c1");assert.equal(opts.source,"server");leituras++;
      if(falharLeitura)throw new Error("offline");
      return {exists:true,data:()=>({clientePlataformaId:"tenant",vendedorAuthUid:"vend",nome:"CLIENTE TESTE",clienteLegadoId:"legado"})};
    }})})},
    UIHelpers:{alerta:m=>mensagens.push(m)},fecharModal(){},voltarGerenciarClientes(){campos.salvarClienteVendedorBtn.isConnected=false},
    caches(){},trocarTela(){},abrirAba(){},selecionarClienteNovaVenda:id=>{abriu=id},
    recarregarClientesVendedorDados:async()=>{recarregou++;throw new Error("não deve consultar carteira geral")}
  };
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fonte+'\nwindow.salvarTeste=salvarCliente;',ctx);
  await ctx.salvarTeste("");
  assert.equal(chamadas,1);assert.equal(leituras,1);assert.equal(recarregou,0);
  assert.equal(campos.salvarClienteVendedorBtn.textContent,"Continuar com cliente salvo");
  assert.equal(campos.salvarClienteVendedorBtn.disabled,false);
  assert.match(mensagens.at(-1),/Cadastro confirmado/);
  falharLeitura=false;
  await ctx.salvarTeste("");
  assert.equal(chamadas,1);assert.equal(leituras,2);assert.equal(recarregou,0);assert.equal(abriu,"c1");
  assert.equal(clientes[0].clienteLegadoId,"legado");
});

test("cadastro sem confirmação só pode retomar após consulta oficial do mesmo documento e sessão",()=>{
 const vm=require("node:vm"); const start=js.indexOf("  function chaveCadastroVendedor("),end=js.indexOf("  async function consultarDocumentoCliente(",start);
 let session="s1"; const pendentes=new Map();
 const ctx={window:{IntegroV27Session:{sessionId:()=>session}},State:{getUsuario:()=>({authUid:"v"})},
  texto:v=>String(v??"").trim(),cadastrosVendedorPendentes:pendentes};
 const api=vm.runInNewContext(js.slice(start,end)+";({chaveCadastroVendedor,recuperarTentativaCadastro})",ctx);
 const chave=api.chaveCadastroVendedor("t","v","doc");
 const tentativa={id:"",indeterminada:false};pendentes.set(chave,tentativa);
 api.recuperarTentativaCadastro("t","doc",{ok:true,documentoNormalizado:"doc",existe:false});
 assert.equal(pendentes.get(chave),tentativa,"requisição em voo nunca é liberada");
 tentativa.indeterminada=true;
 api.recuperarTentativaCadastro("t","doc",{ok:false,documentoNormalizado:"doc",existe:false});
 assert.equal(pendentes.get(chave),tentativa);
 session="s2";api.recuperarTentativaCadastro("t","doc",{ok:true,documentoNormalizado:"doc",existe:false});
 assert.equal(pendentes.get(chave),tentativa);
 session="s1";api.recuperarTentativaCadastro("t","doc",{ok:true,documentoNormalizado:"doc",existe:true,proprio:true,clienteId:"salvo"});
 assert.equal(tentativa.id,"salvo");
 tentativa.indeterminada=true;
 api.recuperarTentativaCadastro("t","doc",{ok:true,documentoNormalizado:"doc",existe:false});
 assert.equal(pendentes.has(chave),false);
});

test("cadastro formata CPF/CNPJ completos, limita caracteres e rejeita consulta antiga",async()=>{
  const vm=require("node:vm"),source=js.slice(js.indexOf("  function documentoFiscalVendedor("),js.indexOf("  async function solicitarDuplicidadeClienteVendedor("));
  const field={value:"",maxLength:0,placeholder:"",selectionStart:null},type={value:"CPF"},status={textContent:"",closest:()=>({dataset:{}}),appendChild(){}},btn={disabled:false,hidden:false},save={disabled:true},etapa={disabled:true},clienteTipo={value:""};
  let calls=[],timers=[],sessao="s";const pending=[];
  const ctx={window:null,leadCadastroAtual:null,clienteFormularioAbertoId:"__novo__",documentoClienteConsultado:null,documentoConsultaVersao:0,documentoConsultaTimer:null,cadastrosVendedorPendentes:new Map(),
    State:{getTenantId:()=>"t",getUsuario:()=>({authUid:"u"})},texto:x=>String(x??"").trim(),
    setTimeout:fn=>{timers.push(fn);return fn;},clearTimeout:fn=>{timers=timers.filter(t=>t!==fn);},
    document:{getElementById:id=>({clienteVendedorDocumento:field,clienteVendedorTipoDocumento:type,statusConsultaDocumentoCliente:status,btnConsultarDocumentoCliente:btn,salvarClienteVendedorBtn:save,clienteVendedorTipoCliente:clienteTipo})[id],querySelectorAll:()=>[etapa],createElement:()=>({appendChild(){},addEventListener(){}})},
    callableClientes:()=>async({documento})=>{calls.push(documento);return new Promise(resolve=>pending.push(resolve));},
    IntegroV27Session:{sessionId:()=>sessao}};
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(source+"\nwindow.testFormat=formatarDocumentoCadastro;window.testInput=atualizarDocumentoCadastro;window.testConsult=consultarDocumentoCliente;",ctx);
  assert.equal(ctx.testFormat("5299822472512345","CPF"),"529.982.247-25");assert.equal(ctx.testFormat("12345678000199123","CNPJ"),"12.345.678/0001-99");
  field.value="5299822472";ctx.testInput();assert.equal(timers.length,0);assert.equal(save.disabled,true);
  field.value="52998224725";ctx.testInput();assert.equal(timers.length,1);timers.shift()();assert.equal(calls[0],"52998224725");
  type.value="CNPJ";field.value="12345678000199";ctx.testInput(true);timers.shift()();assert.equal(field.value,"12.345.678/0001-99");assert.equal(clienteTipo.value,"PJ");assert.equal(calls[1],"12345678000199");
  pending[0]({data:{ok:true,documentoNormalizado:"52998224725",existe:false}});await new Promise(setImmediate);assert.equal(save.disabled,true);
  pending[1]({data:{ok:true,documentoNormalizado:"12345678000199",existe:true,autorizado:false}});await new Promise(setImmediate);assert.equal(save.disabled,true);assert.equal(etapa.disabled,true);assert.match(status.textContent,/já cadastrado/);
  const autorizado=ctx.testConsult();pending[2]({data:{ok:true,documentoNormalizado:"12345678000199",existe:true,autorizado:true}});await autorizado;assert.equal(save.disabled,false);assert.equal(etapa.disabled,false);
  const antigo=ctx.testConsult();sessao="outra";pending[3]({data:{ok:true,documentoNormalizado:"12345678000199",existe:false}});await antigo;assert.equal(save.disabled,true);
});

test("documentação categorizada só envia à ficha existente e retenta transferência sem duplicar",async()=>{
  const vm=require("node:vm"),source=js.slice(js.indexOf("  function prepararArquivosCadastroVendedor("),js.indexOf("  function prazoLeituraCadastro("));
  const f={name:"identificacao.pdf",size:125,type:"application/pdf"},foto={name:"foto.png",size:128,type:"image/png"};
  const fields={clienteVendedorFoto:{files:[foto]},"clienteArquivo-DOCUMENTO":{files:[f]}};
  let uid="u",tenant="t",serial=0,puts=[],objects=new Map(),falha=true;
  const ctx={window:null,State:{getTenantId:()=>tenant,getUsuario:()=>({authUid:uid})},texto:x=>String(x??"").trim(),
    document:{getElementById:id=>fields[id]},crypto:{randomUUID:()=>String(++serial)},
    firebase:{auth:()=>({currentUser:{uid}}),storage:()=>({ref:path=>({
      getMetadata:async()=>{if(objects.has(path))return objects.get(path);throw Object.assign(Error("ausente"),{code:"storage/object-not-found"});},
      put:async(file,meta)=>{puts.push(path);const value={...meta,size:file.size};objects.set(path,value);if(falha&&file===f)throw Error("resposta perdida");return{metadata:value};}
    })})}};ctx.window=ctx;vm.createContext(ctx);
  vm.runInContext(source+"\nwindow.preparar=prepararArquivosCadastroVendedor;window.enviar=enviarArquivosCadastroVendedor;",ctx);
  const draft={id:"cliente-confirmado",tenant,uid,sessao:"",arquivos:ctx.preparar()};
  await assert.rejects(ctx.enviar({...draft,id:""}),/Sessão ou cliente/);assert.equal(puts.length,0);
  await assert.rejects(ctx.enviar(draft),/anexos ainda não foram confirmados/);assert.equal(puts.length,2);
  falha=false;await ctx.enviar(draft);assert.equal(puts.length,2);assert.ok(draft.arquivos.every(a=>a.done));
  assert.deepEqual([...objects.values()].map(p=>p.customMetadata.categoria).sort(),["DOCUMENTO","FOTO_PERFIL"]);
  assert.ok(puts.every(path=>path.startsWith("tenants/t/clientes-documentos/cliente-confirmado/")));
  uid="outro";await assert.rejects(ctx.enviar({...draft,arquivos:ctx.preparar()}),/Sessão ou cliente/);assert.equal(puts.length,2);
});

test("notificação de lead elegível habilita Venda e abre cadastro vinculado com documento travado", async()=>{
  const vm=require("node:vm"),source=fs.readFileSync(path.join(root,"js/vendedor-unificado.js"),"utf8");
  const start=source.indexOf("  async function abrirLeadsRecebidosVendedor("),end=source.indexOf("  function abrirOperacao(",start);
  const usuario={authUid:"seller",clientePlataformaId:"tenant"},form={},select={value:"VENDA"},obs={value:""},rotulo={},erro={hidden:true,isConnected:true},btn={disabled:false,isConnected:true};
  const fields={formDecisaoLeadVendedor:form,decisaoLeadVendedor:select,motivoDecisaoLeadSemFicha:obs,leadObservacaoRotulo:rotulo,leadDecisaoErro:erro,leadDecisaoConfirmar:btn};
  let html="",aberto=null,rota=null,origem=null;
  const resposta={ok:true,indicacaoId:"lead",clienteId:"ficha",status:"NOVO_LEAD",ativo:true,editavel:true,documentoTravado:true,ficha:{documento:"52998224725",nomeCompleto:"Cliente fictício"}};
  const ctx={usuarioAtual:usuario,State:{getUsuario:()=>usuario,getTenantId:()=>"tenant"},perfil:()=>"vendedor",texto:v=>String(v??"").trim(),esc:v=>String(v??""),rotuloLeadVendedor:v=>v,clienteDrawerAbertoId:"",origemCadastroNovaVenda:false,
    callableClientes:()=>async()=>({data:resposta}),document:{getElementById:id=>fields[id],querySelector:()=>null},
    window:{abrirDrawer:(a,b,c)=>{html=c;},fecharDrawer:()=>{},trocarTela:t=>rota=t},
    abrirFormularioCliente:(id,contexto)=>{aberto={id,contexto};origem=ctx.origemCadastroNovaVenda;}};
  const abrir=vm.runInNewContext(source.slice(start,end)+"\nabrirLeadsRecebidosVendedor",ctx);
  assert.equal(await abrir("lead"),true);
  assert.match(html,/<option value="VENDA" >/);assert.doesNotMatch(html,/<option value="VENDA" disabled>/);
  await form.onsubmit({preventDefault(){}});
  assert.equal(rota,"clientes");assert.equal(aberto.id,"");assert.equal(aberto.contexto.indicacaoId,"lead");assert.equal(aberto.contexto.ficha.documento,"52998224725");assert.equal(aberto.contexto.documentoTravado,true);assert.equal(origem,true);
  resposta.editavel=false;resposta.motivoBloqueioVenda="Ficha possui histórico de venda";aberto=null;
  await abrir("lead");assert.match(html,/<option value="VENDA" disabled>/);assert.match(html,/Ficha possui histórico de venda/);
  await form.onsubmit({preventDefault(){}});assert.equal(aberto,null);assert.equal(erro.textContent,resposta.motivoBloqueioVenda);
});
