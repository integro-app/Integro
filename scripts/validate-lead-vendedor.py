"""Exercita a ficha real do lead, com chamadas simuladas e sem Firebase."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import argparse,json
p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--output",type=Path,required=True);a=p.parse_args()
root=Path(__file__).resolve().parents[1]
src=(root/"js/vendedor-unificado.js").read_text()
source=src[src.index("  async function abrirLeadsRecebidosVendedor("):src.index("  function abrirOperacao(")]
rotulo=src[src.index("  function rotuloLeadVendedor("):src.index("  function renderLeadsRecebidosSemFicha(")]
out=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
 for width in (390,1440):
  page=b.new_page(viewport={"width":width,"height":844},has_touch=width==390)
  page.set_content('<main id="clientes"></main><div id="drawer"></div>')
  page.evaluate("""src=>{const usuarioAtual={authUid:'vendedor-teste',clientePlataformaId:'empresa-teste'};
    const State={getUsuario:()=>usuarioAtual,getTenantId:()=>usuarioAtual.clientePlataformaId};
    const texto=x=>String(x??'').trim(),perfil=()=> 'vendedor',esc=x=>texto(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let origemCadastroNovaVenda=false,clienteDrawerAbertoId='',indicacoesCarregadasPara='';
    window.State=State;window.IntegroV27Session={sessionId:()=> 'sessao-teste'};
    window.__calls=[];window.__alerts=[];
    window.abrirDrawer=(titulo,nome,html)=>{document.getElementById('drawer').innerHTML=html};
    window.fecharDrawer=()=>{document.getElementById('drawer').replaceChildren()};
    window.trocarTela=()=>{};
    const UIHelpers={alerta:msg=>window.__alerts.push(msg)};
    const callableClientes=()=>async payload=>{window.__calls.push(payload);if(payload.acao==='CONSULTAR')return {data:{ok:true,indicacaoId:payload.indicacaoId,ativo:true,editavel:true,documentoTravado:true,status:'ATRIBUIDA',origem:'Indicação',ficha:{nomeCompleto:'Cliente fictício',documento:'52998224725',telefonePrincipal:'11999998888'}}};return {data:{ok:true,status:payload.acao}}};
    const consultarIndicacoesRecebidas=async()=>{},recarregarClientesVendedorDados=async()=>{},renderClientesVendedor=()=>{};
    const abrirFormularioCliente=(id,lead)=>{window.__cadastro={id,lead,seguirVenda:origemCadastroNovaVenda};};
    eval(src+';window.__abrirLead=abrirLeadsRecebidosVendedor;');}""",rotulo+source)
  def abrir(): page.evaluate("window.__abrirLead('lead-qa')");page.get_by_role("heading",name="Cliente fictício").wait_for()
  abrir()
  assert page.evaluate("window.__calls.length") == 1,"abertura não muda status"
  select=page.locator("#decisaoLeadVendedor");obs=page.locator("#motivoDecisaoLeadSemFicha")
  select.select_option("RECUSADA");assert obs.evaluate("e=>e.required")
  page.locator("#leadDecisaoConfirmar").click();assert page.evaluate("window.__calls.length")==1
  obs.fill("Sem interesse");page.locator("#leadDecisaoConfirmar").click()
  page.wait_for_function("window.__calls.some(c=>c.acao==='RECUSADA')")
  assert page.evaluate("window.__calls.find(c=>c.acao==='RECUSADA').observacao")== "Sem interesse"
  abrir();select.select_option("AGUARDANDO_RETORNO");assert not obs.evaluate("e=>e.required")
  page.locator("#leadDecisaoConfirmar").click();page.wait_for_function("window.__calls.some(c=>c.acao==='AGUARDANDO_RETORNO')")
  abrir();select.select_option("VENDA");assert not obs.evaluate("e=>e.required")
  page.locator("#leadDecisaoConfirmar").click();page.wait_for_function("!!window.__cadastro")
  c=page.evaluate("window.__cadastro");assert c["id"]=="" and c["lead"]["indicacaoId"]=="lead-qa" and c["lead"]["documentoTravado"] and c["seguirVenda"]
  assert c["lead"]["ficha"]["documento"]=="52998224725"
  assert not page.evaluate("window.__calls.some(c=>c.acao==='VENDA'||c.acao==='CONVERTIDA')"),"só venda confirmada converte"
  out.append({"viewport":width,"status":True,"recusa_obrigatoria":True,"venda_com_documento":True})
  print(width,"PASS",flush=True);page.close()
 b.close()
a.output.write_text(json.dumps(out))
