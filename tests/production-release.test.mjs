import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { baselineFor, planChanges, addedIndexes } from '../scripts/plan-production-release.mjs';

const revisions = ['a','b','c','d','e'].map(x=>x.repeat(40));
const [verified, confirmed, replacedPending, latest, divergent] = revisions;
const isAncestor = (a,b) => revisions.indexOf(a) <= revisions.indexOf(b) && a !== divergent && b !== divergent;
const distance = (a,b) => revisions.indexOf(b)-revisions.indexOf(a);
const run = (head_sha,conclusion='success',head_branch='main') => ({head_sha,conclusion,head_branch});
test('uma publicação pendente substituída nunca exclui mudanças ainda não publicadas',()=>{
  const base=baselineFor({current:latest,known:verified,history:[run(replacedPending,'cancelled'),run(confirmed),run(divergent),run(latest,'failure'),run(latest,'success','feature')],isAncestor,distance});
  assert.equal(base,confirmed);
  assert.deepEqual(planChanges(['functions/finance.js','js/tela.js']),{backend:true,firestore:false,storage:false,indexes:false,hosting:true,publish:true});
});
test('revisão já publicada, execução manual sem forçar e histórico vazio são seguros',()=>{
  assert.equal(baselineFor({current:latest,known:verified,history:[run(latest)],isAncestor,distance}),latest);
  assert.equal(baselineFor({current:latest,known:verified,history:[],isAncestor,distance}),verified);
  assert.throws(()=>baselineFor({current:divergent,known:verified,history:[],isAncestor,distance}),/inválido/);
  assert.throws(()=>baselineFor({current:latest,known:verified,history:null,isAncestor,distance}),/inválido/);
});
test('planejamento não republica o site ou o backend por mero ajuste de automação',()=>{
  assert.equal(planChanges(['.github/workflows/firebase-hosting-merge.yml','tests/production-release.test.mjs','scripts/plan-production-release.mjs','docs/INFRA_OPERACIONAL_PILOTO.md']).publish,false);
  assert.equal(planChanges(['css/integro.css']).hosting,true);
  assert.equal(planChanges(['css/integro.css']).backend,false);
  assert.equal(planChanges(['firestore.rules']).firestore,true);
  assert.equal(planChanges(['storage.rules']).storage,true);
  assert.equal(planChanges(['firestore.indexes.json']).indexes,true);
  assert.ok(Object.values(planChanges(['firebase.json'])).every(Boolean));
  assert.ok(Object.values(planChanges([],true)).every(Boolean));
});
test('índices novos são aditivos e nunca há exclusões implícitas',()=>{
  const original={collectionGroup:'a',queryScope:'COLLECTION',fields:[{fieldPath:'tenant',order:'ASCENDING'},{fieldPath:'x',order:'ASCENDING'}]};
  const add={...original,collectionGroup:'b'};
  assert.deepEqual(addedIndexes({indexes:[original]},{indexes:[original,add]}),[add]);
  assert.throws(()=>addedIndexes({indexes:[original]},{indexes:[]}),/Remoção/);
  assert.throws(()=>addedIndexes({indexes:[],fieldOverrides:[]},{indexes:[],fieldOverrides:[{}]}),/fieldOverrides/);
});
test('somente um workflow na main possui comandos de publicação de produção',()=>{
  const dir=new URL('../.github/workflows/',import.meta.url);
  const contents=fs.readdirSync(dir).filter(f=>f.endsWith('.yml')).map(f=>({f,s:fs.readFileSync(new URL(f,dir),'utf8')}));
  const writers=contents.filter(({s})=>/firebase(?:-tools(?:@[^\s]+)?)? deploy\s+--only|run:\s*node scripts\/deploy-(?:tenant-indexes|clientes-rules|m02-firestore-rules)-rest\.mjs|channelId:\s*live/.test(s));
  assert.deepEqual(writers.map(x=>x.f),['firebase-hosting-merge.yml']);
  const workflow=writers[0].s;
  assert.match(workflow,/concurrency:\s*\n\s*group: integro-novo-hosting-production\s*\n\s*cancel-in-progress: false/);
  assert.match(workflow,/github\.ref == 'refs\/heads\/main'/);
  const order=['Índices aditivos','Implantar Firestore Rules','Implantar Storage Rules','Atualizar somente Cloud Functions','Confirmar índices novamente','Publicar Hosting','Confirmação remota','Confirmar conclusão'];
  for(let i=1;i<order.length;i++) assert.ok(workflow.indexOf(order[i])>workflow.indexOf(order[i-1]));
  assert.match(workflow,/status=success/);
  assert.doesNotMatch(workflow,/--force/);
});
