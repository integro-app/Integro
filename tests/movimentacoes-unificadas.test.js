const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const moduleJs = fs.readFileSync(path.join(root, 'js/modules/movimentacoes-unificadas.js'), 'utf8');
const master = fs.readFileSync(path.join(root, 'master-local.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/integro-interface.css'), 'utf8');
const financial = fs.readFileSync(path.join(root, 'js/services/financial-operations.js'), 'utf8');

test('master local usa módulo administrativo de movimentações e não renderer do vendedor', () => {
  assert.match(master, /js\/modules\/movimentacoes-unificadas\.js\?v=20261105-sync-v3/);
  assert.match(moduleJs, /integro-tela-alterada/);
  assert.match(moduleJs, /if\(e\.detail\?\.tela==="movimentacoes"/);
  assert.doesNotMatch(master, /movimentacoes\.onclick[^;]+renderMovimentacoesVendedor/);
});

test('movimentações unificadas oferece pendentes, histórico, filtros e KPIs', () => {
  assert.match(moduleJs, /openTab\('pendentes'\)/);
  assert.match(moduleJs, /openTab\('historico'\)/);
  assert.match(moduleJs, /Pendentes/);
  assert.match(moduleJs, /Ingressos/);
  assert.match(moduleJs, /Gastos/);
  assert.match(moduleJs, /Retiradas/);
  assert.match(moduleJs, /movuSearch/);
  assert.match(moduleJs, /movuSeller/);
  assert.match(moduleJs, /movuTeam/);
  assert.match(moduleJs, /movuStart/);
  assert.match(moduleJs, /movuEnd/);
});

test('aprovação e recusa usam serviços transacionais oficiais', () => {
  assert.match(moduleJs, /registrarLancamentoSolicitacaoFinanceiraTransacional/);
  assert.match(moduleJs, /recusarSolicitacaoFinanceiraTransacional/);
  assert.match(financial, /transaction\.set\(notifRef, payloadNotificacaoSolicitacao/);
});

test('lançamento administrativo usa ledger transacional e só caixa aberto ou reaberto', () => {
  assert.match(moduleJs, /criarLancamentoFinanceiroTransacional/);
  assert.match(moduleJs, /\["ABERTO","REABERTO"\]/);
  assert.match(moduleJs, /INGRESSO/);
  assert.match(moduleJs, /GASTO/);
  assert.match(moduleJs, /RETIRADA/);
});

test('interface administrativa de movimentações possui tabela e responsividade', () => {
  assert.match(css, /\.movu-table/);
  assert.match(css, /\.movu-kpis/);
  assert.match(css, /@media\(max-width:650px\)/);
});


test('lançamento administrativo oferece somente caixas realmente operáveis', () => {
  assert.match(moduleJs, /function openBoxes\(\)/);
  assert.match(moduleJs, /\["ABERTO","REABERTO"\]\.includes/);
  assert.match(moduleJs, /const activeBoxes=openBoxes\(\)/);
  assert.match(moduleJs, /openBoxes\(\)\.includes\(box\)/);
  assert.doesNotMatch(moduleJs, /Movimentação administrativa em caixa fechado/);
});

test('histórico de solicitações e ledger usa paginação completa por tenant', () => {
  assert.match(moduleJs, /\["solicitacoes","lancamentos_financeiros"\][\s\S]*paginate:true/);
  assert.match(moduleJs, /pageSize:Math\.min\(limit,500\)/);
});


test('criação direta mantém operacaoId estável e bloqueia duplo envio', () => {
  assert.match(moduleJs, /newOperationId/);
  assert.match(moduleJs, /crypto\?\.randomUUID\?\.\(\)/);
  assert.match(moduleJs, /const opBase=state\.newOperationId/);
  assert.match(moduleJs, /lock=\`create:\$\{op\}\`/);
  assert.match(moduleJs, /state\.locks\.has\(lock\)/);
  assert.match(moduleJs, /operacaoId:op/);
  assert.match(moduleJs, /origemId:op/);
  assert.match(moduleJs, /finally\{state\.locks\.delete\(lock\);\}/);
});


test('carga concorrente é reaproveitada e troca de tenant não aplica dados antigos', () => {
  assert.match(moduleJs, /if \(state\.loading\) return state\.loading/);
  assert.match(moduleJs, /const tenantAtLoad=tenant\(\)/);
  assert.match(moduleJs, /if\(tenantAtLoad!==tenant\(\)\) return false/);
  assert.match(moduleJs, /finally \{ state\.loading = null; \}/);
});

test("correção de destino de ingresso exige Master Local, destino distinto e confirmação",()=>{
  assert.match(moduleJs,/function destinosCorrecao/);
  assert.match(moduleJs,/access\(\).perfil!=="master_local"/);
  assert.match(moduleJs,/b\.id!==box\.id/);
  assert.match(moduleJs,/movuCorrectConfirm.*checked/);
  assert.match(moduleJs,/saldoOrigemEsperadoCentavos/);
  assert.match(moduleJs,/saldoDestinoEsperadoCentavos/);
  assert.match(moduleJs,/await service\(\)\.corrigirDestinoIngresso/);
  assert.match(financial,/acaoMovimentacaoCaixa:"CORRIGIR_DESTINO_INGRESSO"/);
  assert.match(moduleJs,/boxSellerName\(b\)\)\} • \$\{esc\(teamName\(b\)\)/);
});
