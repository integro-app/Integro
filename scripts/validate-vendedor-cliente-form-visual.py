from pathlib import Path
import re,argparse
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
parser=argparse.ArgumentParser();parser.add_argument('--chromium',required=True);parser.add_argument('--output',type=Path);args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
# Renderiza o controlador e CSS reais com campos fictícios; sem login, Firebase ou dados reais.
if args.output:args.output.mkdir(parents=True,exist_ok=True)
source=(root/'js/vendedor-unificado.js').read_text()
def between(a,b):return source[source.index('  function '+a):source.index('  function '+b)]
functions=between('valorCliente(','scoreCliente(')+between('formularioClienteConteudo(','callableClientes(')+between('abrirFormularioCliente(','adicionarReferenciaTelefone(')+source[source.index('  function documentoFiscalVendedor('):source.index('  async function solicitarDuplicidadeClienteVendedor(')]+between('chipsRapidosClientesVendedor(','tabelaClientesVendedor(')+between('renderClientesVendedor(','switchCliente(')
head=(root/'master-local.html').read_text().split('</head>')[0].split('<head>',1)[1]
head=re.sub(r'<script\b[^>]*>.*?</script>','',head,flags=re.S|re.I)
fixture='<!doctype html><html data-perfil-integro="vendedor"><head>'+head+'</head><body data-integro-page="master-local" class="perfil-vendedor integro-mobile-app-mode"><button class="mobile-menu-btn" data-integro-menu-trigger>Menu</button><main class="main"><section id="clientes" class="screen active" style="display:block"></section></main></body></html>'
stubs='''let clienteFormularioAbertoId="",documentoClienteConsultado=null,documentoConsultaVersao=0,documentoConsultaTimer=null,clientesPesquisaExecutada=false,clientesAbaAtual="leads",filtroRapidoClientesVendedor="todos",usuarioAtual={authUid:"qa"},origemCadastroNovaVenda=false;
const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;"),texto=v=>String(v??"");const scoreCliente=()=>50,clientePorId=()=>null,limparBlocosClientesLegadosVendedor=()=>{},UIHelpers={alerta:console.log},State={getTenantId:()=>"t",getUsuario:()=>usuarioAtual},cadastrosVendedorPendentes=new Map(),consultas=[];
const callableClientes=()=>async({documento})=>{consultas.push(documento);return {data:{ok:true,documentoNormalizado:documento,existe:documento==="52998224725",autorizado:false}};};
const perfil=()=>"vendedor",preservarValor=()=>"",clientesDoVendedor=()=>[],clientesFiltradosVendedor=()=>[],clienteEmFluxoLead=()=>false,observarClientesVendedor=()=>{},renderLeadsRecebidosSemFicha=()=>"",drawerFiltrosClientes=()=>"",clientesResumoPesquisa=()=>({itens:[{classe:"kpi-total",icone:"search",titulo:"Resultados",valor:0},{classe:"kpi-leads",icone:"schedule",titulo:"Aguardando",valor:0},{classe:"kpi-blue",icone:"support_agent",titulo:"Em atendimento",valor:0},{classe:"kpi-inativos",icone:"task_alt",titulo:"Encerrados",valor:0}]}),solicitarDuplicidadeClienteVendedor=()=>{};
window.abrirAbaFormularioClienteVendedor=(x)=>abrirAbaFormularioCliente(x);window.abrirFormularioClienteVendedor=()=>abrirFormularioCliente();window.voltarGerenciarClientesVendedor=()=>voltarGerenciarClientes();window.consultarDocumentoClienteVendedor=()=>consultarDocumentoCliente();window.atualizarDocumentoCadastroVendedor=(x)=>atualizarDocumentoCadastro(x);window.buscarCepClienteVendedor=()=>{};'''

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,390,412,1440]:
  page=browser.new_page(viewport={'width':width,'height':844},is_mobile=width<980,has_touch=width<980,device_scale_factor=1)
  def route(r):
   u=urlparse(r.request.url)
   if u.hostname!='integro.qa': return r.abort()
   if u.path=='/': return r.fulfill(body=fixture,content_type='text/html')
   f=root/u.path.lstrip('/');
   if f.is_file() and f.suffix in ['.css','.woff2','.svg','.png']:return r.fulfill(path=f)
   return r.abort()
  page.route('**/*',route);page.goto('http://integro.qa/');page.add_script_tag(content=stubs+functions+"\nrenderClientesVendedor();")
  assert page.locator(".vendedor-clientes-tabs").is_visible()
  bar=page.locator(".vendedor-clientes-barra");assert bar.locator("button").count()==3
  if width<=760:
   rects=bar.locator(":scope > *").evaluate_all("els=>els.map(e=>{const r=e.getBoundingClientRect();return {y:r.y,right:r.right}})");assert max(x["y"] for x in rects)-min(x["y"] for x in rects)<=2 and max(x["right"] for x in rects)<=width
  if args.output:page.screenshot(path=str(args.output/f"clientes-{width}.png"))
  page.locator(".vendedor-cliente-create").click()
  page.wait_for_timeout(200)
  # Real DS-01 style and hydrated components.
  page.evaluate('''()=>{document.querySelectorAll('.cliente-form-tabs button,.cliente-form-back').forEach(x=>{x.dataset.integroUiComponent='button';x.dataset.variant='secondary'})}''')
  data=page.evaluate('''()=>{const el=s=>document.querySelector(s),r=e=>{const a=e.getBoundingClientRect();return {left:a.left,right:a.right,top:a.top,width:a.width,height:a.height}},c=e=>getComputedStyle(e),bar=el('.cliente-form-tabs'),header=el('.vendedor-cliente-pagina-head'),photo=el('.cliente-foto-field');return {width:innerWidth,header:r(header),bar:r(bar),tabs:[...bar.children].map(r),activeColor:c(el('.cliente-form-tabs .active')).backgroundColor,photo:r(photo),photoInput:c(el('#clienteVendedorFoto')).opacity,menu:c(el('.mobile-menu-btn')).visibility,overflow:document.documentElement.scrollWidth>innerWidth,focused:document.activeElement?.id,outerBorder:c(el('.vendedor-cliente-pagina')).borderLeftWidth,checkbox:r(el('#clienteVendedorTelefoneWhatsapp'))}}''')
  print(width,data,flush=True)
  assert len(data['tabs'])==5 and max(x['right'] for x in data['tabs'])<=data['bar']['right']+1 and len({round(x['top']) for x in data['tabs']})==1
  assert data['activeColor']=='rgb(255, 241, 224)' and data['menu']=='hidden' and data['outerBorder']=='0px' and not data['overflow']
  if width<980: assert abs(data["header"]["left"])<=1 and abs(data["header"]["width"]-width)<=1 and data["focused"]!="clienteVendedorDocumento" and data["header"]["top"]<=4
  assert data['photoInput']=='0' and 16<=data['checkbox']['width']<=20 and 16<=data['checkbox']['height']<=20
  if args.output: page.screenshot(path=str(args.output/f'cadastro-{width}.png'))
  page.locator('#clienteVendedorNome').fill('Cliente fictício QA')
  assert page.locator('#clienteTab-score').count()==0 and page.locator('#clienteTab-documentacao').is_disabled()
  page.locator('#clienteVendedorDocumento').fill('52998224725')
  assert page.locator('#clienteVendedorDocumento').input_value()=='529.982.247-25'
  page.wait_for_function("document.querySelector('#statusConsultaDocumentoCliente').textContent.includes('já cadastrado')")
  assert page.locator('#salvarClienteVendedorBtn').is_disabled() and page.locator('#clienteTab-referencias').is_disabled()
  page.locator('#clienteVendedorTipoDocumento').select_option('CNPJ')
  page.locator('#clienteVendedorDocumento').fill('12345678000199')
  assert page.locator('#clienteVendedorDocumento').input_value()=='12.345.678/0001-99'
  page.wait_for_function("!document.querySelector('#salvarClienteVendedorBtn').disabled")
  assert page.locator('#clienteVendedorTipoCliente').input_value()=='PJ'
  assert not page.locator('#clienteTab-referencias').is_disabled()
  page.locator('#clienteVendedorFoto').set_input_files({'name':'foto-qa.png','mimeType':'image/png','buffer':b'QA'})
  assert page.locator('#clienteVendedorFotoNome').inner_text()=='foto-qa.png'
  for key,field in [('referencias','[data-ref-campo="nome"]'),('endereco','#clienteVendedorCep'),('bancarios','#clienteVendedorPix'),('documentacao','#clienteArquivo-DOCUMENTO')]:
   page.locator('#clienteTab-'+key).click();assert page.locator('#clientePanel-'+key).is_visible() and page.locator(field).is_visible()
   assert page.locator('#clientePanel-dados').is_hidden()
   if args.output and key in ['referencias','documentacao']:page.wait_for_timeout(250);page.screenshot(path=str(args.output/f'{key}-{width}.png'))
  page.locator('#clienteArquivo-DOCUMENTO').set_input_files({'name':'documento-qa.pdf','mimeType':'application/pdf','buffer':b'QA'})
  assert page.locator('#clienteArquivo-DOCUMENTO-nome').inner_text()=='documento-qa.pdf'
  page.locator('#clienteTab-dados').click();assert page.locator('#clienteVendedorNome').input_value()=='Cliente fictício QA'
  assert page.locator('#clienteVendedorTipoCliente').input_value()=='PJ';assert page.locator('#clienteVendedorFotoNome').inner_text()=='foto-qa.png'
  page.locator('#clienteVendedorDocumento').focus();page.wait_for_timeout(220);assert page.locator('#clienteVendedorDocumento').evaluate("e=>getComputedStyle(e).borderLeftColor")=='rgb(255, 138, 0)'
  if width<980:
   page.set_viewport_size({'width':width,'height':470});page.evaluate("document.documentElement.setAttribute('data-integro-keyboard-open','')")
   page.locator('#clienteVendedorTelefone').scroll_into_view_if_needed();page.locator('#clienteVendedorTelefone').focus()
   pos=page.locator('#clienteVendedorTelefone').bounding_box();assert pos['y']>=0 and pos['y']+pos['height']<=470
  print(width,'PASS: cabeçalho, cinco abas, anexos, campos e teclado',flush=True);page.close()
 browser.close()
