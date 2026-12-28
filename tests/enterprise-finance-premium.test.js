const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('v27 carrega a camada premium pelo bootstrap financeiro', () => {
  const loader = read('js/v27-bootstrap.js');
  assert.match(loader, /controle-financeiro-premium\.js/);
  assert.match(loader, /20261105-sessao-30min-v2/);
  assert.match(loader, /IntegroControleFinanceiroPremium/);
});

test('v27 mantém financeiro empresarial separado do ledger operacional', () => {
  const premium = read('js/modules/controle-financeiro-premium.js');
  const loader = read('js/modules/unified-module-utils.js');
  assert.doesNotMatch(premium, /collection\(["']lancamentos_financeiros["']\)/);
  assert.doesNotMatch(premium, /collection\(["']caixas["']\)/);
  assert.doesNotMatch(loader, /enterprise-finance-operation-bridge\.js/);
  assert.doesNotMatch(loader, /controle-financeiro-operacao-bridge\.js/);
  assert.match(premium, /IntegroControleFinanceiro/);
});

test('v27 possui busca, filtros rápidos, KPIs e upload premium', () => {
  const premium = read('js/modules/controle-financeiro-premium.js');
  const css = read('css/controle-financeiro-premium.css');
  assert.match(premium, /cfePremiumSearch/);
  assert.match(premium, /data-range="7"/);
  assert.match(premium, /Aguardando vencimento/);
  assert.match(premium, /Pagamento parcial/);
  assert.match(css, /cfe-doc-dropzone/);
  assert.match(css, /cfe-premium-filter-panel/);
  assert.match(css, /@media/);
});

test('v27 usa limite visual compatível com storage de 10 MB', () => {
  const ui = read('js/modules/controle-financeiro-empresarial.js');
  const service = read('js/services/enterprise-finance-service.js');
  const storage = read('storage.rules');
  assert.match(ui, /até 10 MB/);
  assert.match(service, /10\s*\*\s*1024\s*\*\s*1024/);
  assert.match(storage, /10 \* 1024 \* 1024/);
});

test("camada premium não duplica KPIs e filtros oficiais dos lançamentos",()=>{
 const premium=fs.readFileSync(path.join(root,"js/modules/controle-financeiro-premium.js"),"utf8");
 assert.match(premium,/if\(host\.querySelector\("\.unified-kpi-grid"\)\)\{host\.querySelector\("\[data-cfe-premium-summary\]"\)\?\.remove\(\);return;/);
 assert.match(premium,/if\(host\.querySelector\("#cfeTabelaContas"\)\)\{host\.querySelector\("\[data-cfe-premium-toolbar\]"\)\?\.remove\(\);host\.querySelector\("\[data-cfe-premium-filters\]"\)\?\.remove\(\);return;/);
});

test("gaveta empresarial acompanha viewport móvel e pan do teclado sem alterar as demais",()=>{
 const css=read("css/controle-financeiro-premium.css");
 const viewport=read("js/integro-field-viewport.js");
 assert.match(css,/@media \(max-width:980px\) and \(pointer:coarse\)/);
 assert.match(css,/#drawer\.show:has\(\.drawer-side-body \[id\^="cfe"\]\)/);
 assert.match(css,/inset:var\(--integro-keyboard-top,0px\) 0 auto !important/);
 assert.match(css,/height:var\(--integro-keyboard-height\) !important/);
 assert.match(css,/overflow-y:auto !important/);
 assert.match(viewport,/const financeDrawer = field\?\.closest\?\.\(financeDrawerSelector\)/);
 assert.match(viewport,/const baixaModal = field\?\.closest\?\.\("#vendedorOperacaoModal\.open:has\(\.vendedor-pagamento-form\),#integroCorrecaoBaixaDialog\[open\]"\)/);
 assert.match(viewport,/if \(saleModal \|\| financeDrawer \|\| baixaModal\) schedule\(\)/);
});

test("ações e seções financeiras ocultas prevalecem sobre display do padrão visual",()=>{
 const css=read("css/controle-financeiro-premium.css");
 assert.match(css,/#cfeNovaConta\[hidden\],[\s\S]*section\[data-cfe-view\]\[hidden\]\s*\{display:none !important;\}/);
});
