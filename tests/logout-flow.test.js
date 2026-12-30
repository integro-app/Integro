const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const profiles = ['master-global','master-local','usuario-integro','supervisor','vendedor','financeiro','auditor','captador'];
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  let dialog, focos = 0, navigations = [];
  const focus = {focus(){focos++}};
  const makeButton = () => ({focus(){},onclick:null});
  const doc = {activeElement:focus,body:{appendChild(el){dialog=el}},createElement(tag){
    assert.equal(tag,'dialog');
    let html = '', buttons = {};
    return {classList:{add(){},remove(){}},events:{},attributes:{},open:false,removed:false,
      set innerHTML(value){html=value;buttons={};}, get innerHTML(){return html},
      setAttribute(n,v){this.attributes[n]=v},removeAttribute(n){delete this.attributes[n]},
      addEventListener(n,f){this.events[n]=f},querySelector(s){return buttons[s] ??= makeButton()},
      showModal(){this.open=true},close(){this.open=false},remove(){this.removed=true}};
  }};
  const window = {location:{replace:p=>navigations.push(p)},requestAnimationFrame:f=>setImmediate(f)};
  vm.runInNewContext(src('js/logout-flow.js'),{window,document:doc,console:{error(){}}});
  return {window,dialog:()=>dialog,navigations,focos:()=>focos};
}

test('Todos os oito painéis carregam o mesmo diálogo e CSS antes do menu',()=>{
  for (const profile of profiles) {
    const html=src(profile+'.html');
    assert.match(html,/<link rel="stylesheet" href="css\/logout-flow\.css\?v=20261230-av-access1">/);
    assert.match(html,/<script src="js\/logout-flow\.js\?v=20261230-av-access1"><\/script>\s*<\/head>/);
  }
  for(const f of ['master-global.html','usuario-integro.html','vendedor.html','js/auth.js','financeiro.html'])
    assert.match(src(f),/IntegroLogout\.solicitar\(async/);
  assert.match(src('js/auth.js'),/if \(!authUser && window\.__integroLogoutEmAndamento\) return;/);
  assert.match(src('vendedor.html'),/if \(!authUser && window\.__integroLogoutEmAndamento\) return;/);
});

test('Não cancela sem executar logout, navegar ou alterar sessão; devolve foco',async()=>{
  const f=fixture();let runs=0;
  const p=f.window.IntegroLogout.solicitar(()=>runs++);
  assert.match(f.dialog().innerHTML,/Deseja encerrar a sessão\?/);
  assert.equal(f.window.IntegroLogout.solicitar(()=>runs++),p);
  f.dialog().querySelector('[data-logout-no]').onclick();
  assert.equal(await p,false);assert.equal(runs,0);assert.equal(f.focos(),1);
  assert.deepEqual(f.navigations,[]);assert.equal(f.dialog().removed,true);
  assert.equal(f.window.__integroLogoutEmAndamento,undefined);
});

test('X de fechamento usa o mesmo cancelamento do Não',async()=>{
  const f=fixture();let runs=0;
  const p=f.window.IntegroLogout.solicitar(()=>runs++);
  f.dialog().querySelector('[data-logout-close]').onclick();
  assert.equal(await p,false);assert.equal(runs,0);assert.equal(f.focos(),1);
  assert.deepEqual(f.navigations,[]);assert.equal(f.dialog().removed,true);
});

test('Sim mostra loading antes de executar, não duplica e navega apenas após confirmação',async()=>{
  const f=fixture();let runs=0, finish;
  const p=f.window.IntegroLogout.solicitar(()=>{runs++;return new Promise(resolve=>finish=resolve)});
  const click=f.dialog().querySelector('[data-logout-yes]').onclick;
  const first=click();await click();assert.equal(runs,0);
  assert.match(f.dialog().innerHTML,/Encerrando sua sessão/);
  assert.equal(f.dialog().attributes['aria-busy'],'true');
  f.dialog().events.cancel({preventDefault(){}}); assert.equal(f.dialog().open,true);
  while(!finish) await tick();
  assert.equal(runs,1);assert.deepEqual(f.navigations,[]);
  finish();await first;assert.equal(await p,true);assert.deepEqual(f.navigations,['index.html']);
});

test('Falha após Sim não retorna a sessão possivelmente revogada; permite retry sem duplicar',async()=>{
  const f=fixture();let runs=0;
  const p=f.window.IntegroLogout.solicitar(async()=>{if(++runs===1)throw Error('falha')});
  await f.dialog().querySelector('[data-logout-yes]').onclick();
  assert.match(f.dialog().innerHTML,/Tentar sair novamente/);
  assert.deepEqual(f.navigations,[]);
  assert.equal(f.window.__integroLogoutEmAndamento,true);
  f.dialog().events.cancel({preventDefault(){}});assert.equal(f.dialog().open,true);
  await f.dialog().querySelector('button').onclick();assert.equal(await p,true);
  assert.equal(runs,2);assert.deepEqual(f.navigations,['index.html']);
});
