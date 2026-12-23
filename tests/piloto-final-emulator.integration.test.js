"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const admin=require("../functions/node_modules/firebase-admin");
const local=/^(127\.0\.0\.1|localhost):\d+$/;
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",local);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST||"",local);
const project="demo-integro-ciclo";
process.env.FIREBASE_CONFIG=JSON.stringify({projectId:project});
const functions=require("../functions/index");
const {hojeSP}=require("../functions/financial-core");
const db=admin.firestore(),doc=(c,id)=>db.collection(c).doc(id);
const pw=()=> "QA-"+randomUUID()+"A9!";
const authUrl="http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST+"/identitytoolkit.googleapis.com/v1/accounts:";
async function auth(op,data){
 const res=await fetch(authUrl+op+"?key=demo",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...data,returnSecureToken:true})});
 const body=await res.json(); if(!res.ok)throw Error(body.error?.message||"Auth local");return body;
}
const login=(email,password)=>auth("signInWithPassword",{email,password});
async function call(name,data,token){
 const claims=await admin.auth().verifyIdToken(token);
 return functions[name].run(data,{auth:{uid:claims.uid,token:claims},rawRequest:{headers:{authorization:"Bearer "+token}}});
}
async function start(token){
 const started=await call("iniciarSessaoV27",{sessionId:randomUUID()},token);
 return (await auth("signInWithCustomToken",{token:started.customToken})).idToken;
}
const globalRoute=(token,acao,data={})=>call("solicitarCadastroDuplicadoV27",{__integroRota:"MASTER_GLOBAL_ONBOARDING_V1",acao,...data},token);
const first=(token,novaSenha)=>call("solicitarCadastroDuplicadoV27",{__integroRota:"PRIMEIRO_ACESSO_V1",novaSenha},token);
async function activate(email,temp){
 const token=(await login(email,temp)).idToken, pass=pw();
 assert.equal((await first(token,pass)).requerNovoLogin,true);
 return {password:pass,login:await login(email,pass)};
}
function value(v){if(typeof v==="boolean")return{booleanValue:v};if(typeof v==="number")return{integerValue:String(v)};if(Array.isArray(v))return{arrayValue:{values:v.map(value)}};if(v&&typeof v==="object")return{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,value(x)]))}};return{stringValue:String(v??"")};}
const docsUrl="http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/"+project+"/databases/(default)/documents/";
async function write(c,id,fields,token){
 const res=await fetch(docsUrl+c+"/"+id+"?currentDocument.exists=false",{method:"PATCH",headers:{"authorization":"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,value(v)]))})});
 const out=await res.json();assert.equal(res.status,200, c+" criação: "+(out.error?.message||""));return out;
}
async function read(c,id,token){const res=await fetch(docsUrl+c+"/"+id,{headers:{authorization:"Bearer "+token}});await res.arrayBuffer();return res.status;}
const deny=code=>e=>e.code===code;
test.after(()=>admin.app().delete());
test("Piloto integrado: atendimento delegado, empresa nova, caixa, venda, recuperação e isolamento",async()=>{
 const password=pw(), email="global@piloto-final.test";
 const root=await admin.auth().createUser({email,password});
 await doc("usuarios",root.uid).set({authUid:root.uid,nome:"Master Global QA",email,tipoUsuario:"master_global",cargoChave:"master_global",status:"ATIVO",ativo:true,acessoLiberado:true});
 const globalToken=await start((await login(email,password)).idToken);
 const g=(a,d)=>globalRoute(globalToken,a,d);
 const employeeEmail="atendimento@piloto-final.test";
 const employee=await g("salvarUsuarioInterno",{nome:"Atendimento QA",email:employeeEmail,tipoInterno:"comercial_integro"});
 const employeeLogin=await activate(employeeEmail,employee.senhaProvisoria);
 const intToken=await start(employeeLogin.login.idToken), internal=(a,d)=>globalRoute(intToken,a,d);
 const input={tipoPessoa:"PF",documento:"12345678909",nome:"Piloto Fictício",email:"master@piloto-final.test"};
 await assert.rejects(internal("salvarClientePiloto",input),deny("permission-denied"));
 await g("salvarPermissaoAtendimentoPiloto",{usuarioId:employee.authUid,permitido:true});
 const {id:tenant}=await internal("salvarClientePiloto",input);
 const own=await internal("criarMasterLocalPiloto",{clienteId:tenant,nome:"Master Local QA",email:input.email});
 // A retirada deve valer inclusive com o mesmo token emitido antes da revogação.
 const fila=await internal("listarAtendimentoPiloto",{});
 assert.equal(fila.permitido,true);
 assert.deepEqual(fila.clientes.map(c=>c.id),[tenant]);
 await assert.rejects(internal("salvarPermissaoAtendimentoPiloto",{usuarioId:employee.authUid,permitido:true}),deny("permission-denied"));
 assert.equal((await g("salvarPermissaoAtendimentoPiloto",{usuarioId:employee.authUid,permitido:false})).permitido,false);
 assert.deepEqual(await internal("listarAtendimentoPiloto",{}),{ok:true,permitido:false,clientes:[]});
 const cadastrosAntes=(await db.collection("clientes_integro").get()).size;
 const usuariosAntes=(await db.collection("usuarios").get()).size;
 await assert.rejects(internal("salvarClientePiloto",{...input,nome:"Cadastro impedido",email:"negado@piloto-final.test",documento:"39053344705"}),deny("permission-denied"));
 await assert.rejects(internal("criarMasterLocalPiloto",{clienteId:tenant,nome:"Outro Master",email:"negado@piloto-final.test"}),deny("permission-denied"));
 await assert.rejects(internal("ativarPrimeiroTestePiloto",{id:tenant}),deny("permission-denied"));
 assert.equal((await db.collection("clientes_integro").get()).size,cadastrosAntes);
 assert.equal((await db.collection("usuarios").get()).size,usuariosAntes);
 assert.equal((await doc("clientes_integro",tenant).get()).get("acessoLiberado"),false);
 assert.equal((await doc("clientes_plataforma",tenant).get()).get("acessoLiberado"),false);
 assert.equal((await g("salvarPermissaoAtendimentoPiloto",{usuarioId:employee.authUid,permitido:true})).permitido,true);
 assert.equal((await internal("listarAtendimentoPiloto",{})).clientes[0].id,tenant);
 await internal("ativarPrimeiroTestePiloto",{id:tenant});
 // Revogação posterior não bloqueia o cliente já ativado nem permite nova liberação.
 await g("salvarPermissaoAtendimentoPiloto",{usuarioId:employee.authUid,permitido:false});
 await assert.rejects(internal("ativarPrimeiroTestePiloto",{id:tenant}),deny("permission-denied"));
 assert.equal((await doc("clientes_integro",tenant).get()).get("testeAtivo"),true);
 const audit=await db.collection("logs").where("usuarioAlvoUid","==",employee.authUid).get();
 assert.equal(audit.docs.filter(d=>d.get("tipoAcao")==="REVOGAR_ATENDIMENTO_PILOTO").length,2);
 assert.equal(audit.docs.filter(d=>d.get("tipoAcao")==="LIBERAR_ATENDIMENTO_PILOTO").length,2);
 console.log("ATENDIMENTO OK: token anterior revogado, fila protegida, zero novos cadastros, reautorização e trilha de auditoria.");
 const masterLogin=await activate(input.email,own.senhaProvisoria);
 const master=await start(masterLogin.login.idToken);
 assert.equal(await read("clientes_integro",tenant,master),200);
 const otherInfo={tipoPessoa:"PJ",documento:"11.222.333/0001-81",nome:"Outra Empresa QA",email:"foreign@piloto-final.test"};
 const other=await g("salvarCliente",otherInfo);
 const otherOwner=await g("criarMasterLocal",{clienteId:other.id,nome:"Outro Master",email:otherInfo.email});
 const otherLogin=await activate(otherInfo.email,otherOwner.senhaProvisoria);
 const foreign=await start(otherLogin.login.idToken);
 assert.equal(await read("clientes_integro",other.id,master),403);
 assert.equal(await read("clientes_integro",tenant,foreign),403);
 console.log("ETAPA 1 OK: atendimento delegado, autorização, primeiro acesso e isolamento.");
 const team="piloto-equipe", role="piloto-cargo";
 await write("equipes",team,{clientePlataformaId:tenant,empresaId:tenant,nome:"Equipe Teste",ativo:true,status:"ATIVA",vendedoresIds:[],quantidadeVendedores:0},master);
 await write("cargos",role,{clientePlataformaId:tenant,nome:"Vendedor",cargoChave:"vendedor",ativo:true,status:"ATIVO",permissoes:{}},master);
 const sellerEmail="vendedor@piloto-final.test", inviteId="piloto-convite";
 await write("usuarios",inviteId,{authUid:"",nome:"Vendedor Teste",email:sellerEmail,emailNormalizado:sellerEmail,tipoUsuario:"usuario_cliente",tipoUsuarioOficial:"usuario_cliente",cargoId:role,cargoChave:"vendedor",cargoNome:"Vendedor",status:"CONVITE_PENDENTE",acessoLiberado:false,convitePendente:true,provisionamentoAuth:"PENDENTE_BACKEND",clientePlataformaId:tenant,criadoPorUid:own.authUid,equipeId:team,equipesIds:[team],equipeIds:[team],excluido:false},master);
 const seller=await call("provisionarUsuario",{conviteId:inviteId},master);
 const sellerLogin=await activate(sellerEmail,seller.senhaProvisoria);
 await assert.rejects(start(sellerLogin.login.idToken),deny("failed-precondition"));
 const today=hojeSP(),open={vendedorId:seller.authUid,equipeId:team,dataOperacional:today,valorInicialCentavos:50000};
 await assert.rejects(call("abrirCaixaOperacional",open,foreign),deny("permission-denied"));
 const box=await call("abrirCaixaOperacional",open,master);assert.equal(box.modo,"CRIACAO");
 assert.equal((await call("abrirCaixaOperacional",open,master)).caixaId,box.caixaId);
 const vToken=await start(sellerLogin.login.idToken),boxRef=doc("caixas",box.caixaId);
 console.log("ETAPA 2 OK: equipe, cargo, convite Auth, senha inicial, caixa único e bloqueio sem caixa.");
 const client=await call("solicitarCadastroDuplicadoV27",{__integroRota:"CADASTRAR_CLIENTE_OPERACIONAL_V27",dados:{nome:"Cliente Fictício",documento:"52998224725",telefone:"11999990001"}},vToken);
 const clientId=client.clienteOperacionalId;
 const clientRef=doc("clientes_operacionais",clientId);
 assert.equal(await read("clientes_operacionais",clientId,foreign),403);
 const firstDue=today;
 const saleInput={caixaId:box.caixaId,clienteId:clientId,clienteOperacionalId:clientId,operacaoId:"piloto-venda-inicial",valorEmprestadoCentavos:10000,valorTotalCentavos:12000,taxaJuros:20,quantidadeParcelas:4,primeiraCobranca:firstDue,frequencia:"DIARIA",tipoVenda:"NOVA"};
 const sale=await call("registrarVendaOperacional",saleInput,vToken);
 assert.equal((await call("registrarVendaOperacional",saleInput,vToken)).modo,"IDEMPOTENTE");
 const saleRef=doc("vendas",sale.vendaId);
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),40000);
 const installments=await db.collection("parcelas").where("vendaId","==",sale.vendaId).get();
 assert.equal(installments.size,4);
 const parcela=installments.docs.find(d=>d.get("numeroParcela")===1);
 const payment={caixaId:box.caixaId,vendaId:sale.vendaId,parcelaId:parcela.id,clienteId:clientId,valorCentavos:3000};
 const paid=await call("registrarPagamentoOperacional",payment,vToken);
 assert.equal((await call("registrarPagamentoOperacional",payment,vToken)).pagamentoId,paid.pagamentoId);
 assert.equal((await clientRef.get()).get("saldoDevedorCentavos"),9000);
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),43000);
 console.log("ETAPA 3 OK: cliente/venda R$100 + juros; baixa R$30: carteira R$90, caixa R$430.");
 const rec=(token,action,data={})=>call("transferirResponsabilidadeV27",{__integroRota:"RECUPERACAO_CREDITO_V27",acao:action,...data},token);
 const enc={clienteId:clientId,vendaEsperadaId:sale.vendaId,motivo:"Simulação inadimplência",saldoEsperadoCentavos:9000};
 await assert.rejects(rec(vToken,"ENCAMINHAR",enc),deny("permission-denied"));
 await assert.rejects(rec(master,"ENCAMINHAR",enc),deny("failed-precondition"));
 // Simulação de passagem do tempo exclusivamente na fixture local:
 // torna a segunda parcela vencida sem registrar recebimento nem tocar saldo.
 const elapsed=new Date(Date.parse(today+"T12:00:00Z")-86400000).toISOString().slice(0,10);
 const secondDue=installments.docs.find(d=>d.get("numeroParcela")===2);
 await secondDue.ref.update({vencimento:elapsed,dataVencimento:elapsed,dataPrevista:elapsed});
 // O cadastro real cria um espelho legado. Um vínculo trocado NÃO pode liberar o encaminhamento.
 const legacyRef=doc("clientes",client.clienteLegadoId);
 await legacyRef.update({clienteOperacionalId:"ficha-incorreta"});
 await assert.rejects(rec(master,"ENCAMINHAR",enc),e=>e.code==="failed-precondition"&&/Vínculo legado/.test(e.message));
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),43000);
 await legacyRef.update({clienteOperacionalId:clientId});
 const forwarded=await rec(master,"ENCAMINHAR",enc);
 assert.equal((await rec(master,"ENCAMINHAR",enc)).id,forwarded.id);
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),43000);
 assert.equal((await saleRef.get()).get("ativo"),false);
 const rc=(action,data={})=>rec(master,action,{casoId:forwarded.id,...data});
 assert.equal((await rec(foreign,"LISTAR")).itens.length,0);
 await assert.rejects(rec(foreign,"DETALHE",{casoId:forwarded.id}),deny("not-found"));
 const initial=await call("conferirCaixaOperacional",{caixaId:box.caixaId},master);
 assert.equal(initial.carteiraFinalCentavos,0);assert.equal(initial.caixaFinalEsperadoCentavos,43000);
 const terms={dia:today,valorCentavos:9000,condicoes:"Três parcelas de R$30",quantidade:3,frequencia:"DIARIA"};
 // Recuperação aceita frequência semanal para o cronograma.
 terms.frequencia="SEMANAL";
 const offer=await rc("REGISTRAR_PROPOSTA",{...terms,versaoPropostaEsperada:0});
 await rc("FORMALIZAR_ACORDO",{...terms,versaoPropostaEsperada:offer.proposta.versao});
 const config=dest=>call("salvarConfiguracoesEmpresaV27",{__integroRota:"DESTINOS_RECEBIMENTO_V27",clientePlataformaId:tenant,destinos:{recebimentoNormal:"CAIXA_VENDEDOR",recuperacao:dest}},master);
 await assert.rejects(config("CAIXA_GERAL"),deny("invalid-argument"));
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),43000);
 await config("CAIXA_RECUPERACAO");
 const settle=(id,parcela,destino)=>rc("REGISTRAR_RECEBIMENTO",{operacaoId:id,parcela,valorCentavos:3000,meio:"PIX",destinoEsperado:destino});
 const ownReceipt=await settle("piloto-rec-1",1,"CAIXA_RECUPERACAO");
 assert.equal(ownReceipt.caso.saldoAcordoCentavos,6000);
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),43000);
 await config("REPASSE_VENDEDOR");
 const second=await settle("piloto-rec-2",2,"REPASSE_VENDEDOR");
 assert.deepEqual(await settle("piloto-rec-2",2,"REPASSE_VENDEDOR"),second);
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),46000);
 const last=await settle("piloto-rec-3",3,"REPASSE_VENDEDOR");
 assert.equal(last.caso.saldoAcordoCentavos,0);
 assert.equal((await boxRef.get()).get("saldoAtualCentavos"),49000);
 assert.equal((await saleRef.get()).get("ativo"),false);
 console.log("ETAPA 4 OK: encaminhamento sem caixa fictício, acordo R$90, R$30 recuperação e R$60 vendedor.");
 const close=await call("conferirCaixaOperacional",{caixaId:box.caixaId},master);
 assert.equal(close.caixaFinalEsperadoCentavos,49000);assert.equal(close.carteiraFinalCentavos,0);
 assert.deepEqual(close.inconsistencias,[]);
 const closePayload={caixaId:box.caixaId,conferenciaId:close.conferenciaId,valorInformadoCentavos:49000};
 await assert.rejects(call("fecharCaixaOperacional",{...closePayload,valorInformadoCentavos:48999},master),deny("invalid-argument"));
 const closed=await call("fecharCaixaOperacional",closePayload,master);assert.equal(closed.statusFechamento,"FECHADO");
 await assert.rejects(start((await login(sellerEmail,sellerLogin.password)).idToken),deny("failed-precondition"));
 await assert.rejects(call("conferirCaixaOperacional",{caixaId:box.caixaId},foreign),deny("permission-denied"));
 assert.equal((await db.collection("pagamentos").where("caixaId","==",box.caixaId).get()).size,1);
 console.log("ETAPA 5 OK: caixa final R$490, carteira R$0, fechamento e bloqueio de nova sessão.");
});
