"""Fixture Chromium: real Master Local form, upload/service mocked only at Firebase boundary."""
from pathlib import Path
import argparse, json
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",required=True);args=p.parse_args()
root=Path(__file__).resolve().parents[1]
html=(root/"master-local.html").read_text()
def trecho(a,b):
    i=html.index(a)
    return html[i:html.index(b,i)]
source=trecho("  let cachePerfilClientesMaster =", "  function opcoesVendedores(")+trecho("  const PAISES_TELEFONE_CLIENTE =", "  window.renderTelaAdicionarCliente =")+trecho("  function coletarDadosEdicaoClienteMaster()", "  window.abrirEdicaoClienteOperacional")
setup=r"""
let usuario={id:"master",authUid:"master",clientePlataformaId:"empresa",status:"ATIVO",tipoUsuario:"master_local"};
let cacheConsultaClientes=null;
const tenantId=()=>usuario.clientePlataformaId,usuarioId=()=>usuario.id,usuarioAtual=()=>usuario;
let storageFinish,commitFinish,holdUpload=true,holdCommit=true;
let logs=[],writes=[],messages=[];
const fakeA={id:"op-a",clienteLegadoId:"leg-a",clientePlataformaId:"empresa",nome:"CLIENTE FICTÍCIO A",documento:"12345678901",telefonePrincipal:"11999990000",observacoes:"ORIGINAL",saldoDevedorCentavos:12000,dadosBancarios:{banco:"FICTICIO"},anexos:[{nome:"ANTERIOR",url:"https://fixture.invalid/old.pdf"}]};
const fakeB={...fakeA,id:"op-b",clienteLegadoId:"leg-b",nome:"CLIENTE FICTÍCIO B",documento:"12345678902",telefonePrincipal:"11999990001"};
const dbData=new Map([["clientes_operacionais/op-a",{...fakeA,id:"id-stale-a"}],["clientes/leg-a",{...fakeA,id:"op-a",clienteOperacionalId:"op-a"}],["clientes_operacionais/op-b",fakeB],["clientes/leg-b",{...fakeB,clienteOperacionalId:"op-b"}]]);
let commitError=false;
const db=()=>({collection:n=>{
 const filtros=[];const q={where(c,o,v){filtros.push([c,o,v]);return q},limit(){return q},async get(){return {docs:[...dbData].filter(([path,data])=>path.startsWith(n+"/")&&filtros.every(([c,o,v])=>o==="=="?data[c]===v:Array.isArray(data[c])&&data[c].includes(v))).map(([path,data])=>({id:path.split("/")[1],data:()=>({...data})}))}},doc:(id="audit")=>({path:n+"/"+id,async get(){const d=dbData.get(n+"/"+id);return {id,exists:!!d,data:()=>({...d})}}})};return q;},
batch:()=>{const work=[];return {update:(ref,data)=>work.push([ref.path,data]),set:(ref,data)=>work.push([ref.path,data]),async commit(){if(holdCommit)await new Promise(r=>commitFinish=r);if(commitError)throw new Error("Falha fictícia na gravação");for(const [path,data] of work){dbData.set(path,{...dbData.get(path),...data});writes.push([path,data]);}}}}});
window.firebase={auth:()=>({currentUser:{uid:usuario.authUid}}),firestore:{FieldValue:{serverTimestamp:()=>123}},storage:()=>({ref:()=>({child:path=>({put:async(file)=>{logs.push([path,file.size]);if(holdUpload)await new Promise(r=>storageFinish=r)},getDownloadURL:async()=> "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aI2sAAAAASUVORK5CYII="})})})};
const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"), nomeCliente=c=>c.nome, clienteVisivelParaUsuario=c=>c.clientePlataformaId===tenantId();
const notificarIntegro=m=>messages.push(m), renderListaClientesMaster=()=>{}, normalizarTexto=v=>String(v||"").toLowerCase(), montarTelaClientes=()=>{};
function startList(){const state=estadoPerfilClientesMaster();registrarClientesPerfilMaster([fakeA,fakeB],state.escopo,state.revisao);window.clientesEmpresaMasterResultado=[fakeA,fakeB];window.clientesEmpresaMasterCache=[fakeA,fakeB]}
"""
# CSS of app, no Firebase external or production data.
css=(root/"css/integro-atlas-vetor-base.css").read_text().split("/* AV-BASE:BEGIN foundation */")[1].split("/* AV-BASE:END foundation */")[0]
inline_css=trecho("    .clientes-master-searchbar{","    .cliente-op-form-actions{position:sticky;bottom:0;background:")
# use original drawer markup and interaction, real service.
results=[]
png=bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415408d763f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082")
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
    for width in [320,390,412,1440]:
        page=b.new_page(viewport={"width":width,"height":820})
        page.route("**/*",lambda route:route.abort())
        page.set_content('<meta name=viewport content="width=device-width,initial-scale=1"><style>:root{--text:#13263e;--line:#dae1ea;--orange:#ff8a00;--muted:#526780;}body{font-family:Arial;margin:0}.drawer-side{position:fixed;inset:0 0 0 auto;max-width:100%;background:white;display:flex;flex-direction:column}.drawer-side-body{overflow:auto}.drawer:not(.show){display:none}'+inline_css+css+'</style><div id=clientes class=active><button onclick="abrirPerfilClienteMaster(\'op-a\')">Cliente A</button><button onclick="abrirPerfilClienteMaster(\'op-b\')">Cliente B</button></div><div id=drawer class=drawer></div>')
        page.add_script_tag(content=setup+source)
        page.add_script_tag(content=(root/"js/services/clientes-service.js").read_text())
        page.evaluate("startList()")
        page.get_by_text("Cliente A",exact=True).click()
        page.locator("#opClienteFoto").set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":png})
        page.locator("#btnSalvarClienteOp").click()
        page.wait_for_function("Boolean(storageFinish)")
        assert page.evaluate("writes.length===0 && messages.length===0")
        page.evaluate("window.clientesEmpresaMasterCache=[];storageFinish()")
        page.wait_for_function("Boolean(commitFinish)")
        assert page.evaluate("writes.length===0 && messages.length===0")
        page.evaluate("commitFinish()")
        page.wait_for_function("messages.some(x=>x.includes('atualizado com sucesso'))")
        assert page.evaluate("writes.length===3 && dbData.get('clientes_operacionais/op-a').fotoPerfilUrl && dbData.get('clientes/leg-a').fotoPerfilUrl && dbData.get('clientes_operacionais/op-a').saldoDevedorCentavos===12000 && dbData.get('clientes_operacionais/op-a').observacoes==='ORIGINAL'")
        assert page.locator("#opClienteFotoPreview img").count()==1
        assert page.evaluate("!registrarClientesPerfilMaster([fakeA],escopoPerfilClientesMaster(),0) && clientePerfilRenderizado('op-a').fotoPerfilUrl")
        page.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_text("Cliente A",exact=True).click()
        assert page.locator("#opClienteFotoPreview img").count()==1
        # start edit A, open B during upload, then complete A without replacing B's drawer
        page.locator("#opClienteFoto").set_input_files({"name":"fixture2.png","mimeType":"image/png","buffer":png})
        page.evaluate("storageFinish=null;commitFinish=null")
        page.locator("#btnSalvarClienteOp").click()
        page.wait_for_function("Boolean(storageFinish)")
        page.evaluate("fecharDrawerClienteMaster();abrirPerfilClienteMaster('op-b');storageFinish()")
        page.wait_for_function("Boolean(commitFinish)")
        page.evaluate("commitFinish()")
        page.wait_for_function("writes.length===6")
        assert page.locator("#opClienteNome").input_value()=="CLIENTE FICTÍCIO B"
        # Edit other cadastral fields in the actual form, with a failed commit then retry.
        page.evaluate("holdUpload=false;holdCommit=false;commitError=true")
        for element,value in [("opClienteNome","FICTÍCIO ATUALIZADO"),("opClienteApelido","NOVO APELIDO"),("opClienteDocumento","98765432101"),("opClienteTelefone","11988887777"),("opClienteCep","07000000"),("opClienteLogradouro","RUA FICTÍCIA"),("opClienteNumero","42"),("opClienteComplemento","APTO 1"),("opClienteBairro","BAIRRO"),("opClienteCidade","GUARULHOS"),("opClienteEstado","SP"),("opClienteObservacoes","TESTE DE ALTERAÇÃO")]:
            page.locator("#"+element).fill(value)
        page.evaluate("adicionarTelefoneClienteCadastro()")
        page.locator(".telefone-ref-nome").fill("REFERÊNCIA FICTÍCIA")
        page.locator(".telefone-ref-numero").fill("11977776666")
        page.locator("#opClienteArquivos").set_input_files({"name":"documento-ficticio.pdf","mimeType":"application/pdf","buffer":b"%PDF-1.0 fixture"})
        page.locator("[data-anexo-categoria=\"0\"]").select_option("DOCUMENTO")
        page.locator("#btnSalvarClienteOp").click()
        page.wait_for_function("messages.some(x=>x.includes('Falha fictícia'))")
        assert page.evaluate("writes.length===6 && dbData.get('clientes_operacionais/op-b').nome==='CLIENTE FICTÍCIO B'")
        page.evaluate("commitError=false")
        page.locator("#btnSalvarClienteOp").click()
        page.wait_for_function("writes.length===9")
        assert page.locator("#opClienteNome").input_value()=="FICTÍCIO ATUALIZADO"
        assert page.locator("#opClienteApelido").input_value()=="NOVO APELIDO"
        assert page.locator("#opClienteLogradouro").input_value()=="RUA FICTÍCIA"
        assert page.locator(".telefone-ref-nome").input_value()=="REFERÊNCIA FICTÍCIA"
        assert page.evaluate("['clientes_operacionais/op-b','clientes/leg-b'].every(k=>{let c=dbData.get(k);return c.nomeCompleto==='FICTÍCIO ATUALIZADO'&&c.documentoNormalizado==='98765432101'&&c.telefonesNormalizados.includes('11988887777')&&c.telefonesNormalizados.includes('11977776666')&&c.dadosBancarios.banco==='FICTICIO'&&c.anexos.length===2&&c.anexos.some(a=>a.nome==='documento-ficticio.pdf'&&a.categoria==='DOCUMENTO')&&c.saldoDevedorCentavos===12000&&c.observacoes==='TESTE DE ALTERAÇÃO'})")
        page.get_by_role("button",name="Fechar",exact=True).click()
        page.get_by_text("Cliente B",exact=True).click()
        assert page.locator("#opClienteNome").input_value()=="FICTÍCIO ATUALIZADO"
        assert page.locator("#opClienteArquivosLista").get_by_text("documento-ficticio.pdf").count()==1
        # pending upload under old company must not write after auth/company change.
        page.evaluate("holdUpload=true;holdCommit=true")
        page.locator("#opClienteFoto").set_input_files({"name":"fixture3.png","mimeType":"image/png","buffer":png})
        page.evaluate("storageFinish=null;commitFinish=null")
        page.locator("#btnSalvarClienteOp").click()
        page.wait_for_function("Boolean(storageFinish)")
        page.evaluate("usuario={...usuario,id:'other',authUid:'other',clientePlataformaId:'external'};storageFinish()")
        page.wait_for_timeout(80)
        assert page.evaluate("writes.length===9 && !clientePerfilRenderizado('op-a')")
        results.append({"width":width,"profile_reopens":True,"atomic_confirmation":True,"other_card_preserved":True,"session_isolation":True,"cadastro_editado":True,"anexos_preservados":True,"falha_e_retry":True})
        page.close()
    b.close()
Path(args.output).write_text(json.dumps(results,indent=2))
print(json.dumps(results))
