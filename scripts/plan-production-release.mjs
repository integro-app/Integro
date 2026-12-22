// One production writer; compare with the last confirmed main release, not with
// event.before (GitHub may replace pending runs in a concurrency group).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const VERIFIED_BASE = '4c2db1e6ed4eb501dd20d4e99110039d52af2e02';
const sha = value => /^[a-f0-9]{40}$/.test(value || '');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim();
const ancestor = (base, head) => {
  try { git('merge-base','--is-ancestor',base,head); return true; } catch { return false; }
};

export function baselineFor({ current, history, known = VERIFIED_BASE, isAncestor = ancestor, distance = (b,h) => Number(git('rev-list','--count',b+'..'+h)) }) {
  if (!sha(current) || !sha(known) || !isAncestor(known,current) || !Array.isArray(history))
    throw new Error('Histórico de publicação ou revisão de referência inválido; implantação interrompida.');
  const candidates = new Set([known]);
  for (const run of history) {
    const s = run?.head_sha;
    if (run?.conclusion === 'success' && run.head_branch === 'main' &&
        sha(s) && isAncestor(known,s) && isAncestor(s,current))
      candidates.add(s);
  }
  return [...candidates].sort((a,b) => distance(a,current)-distance(b,current))[0];
}
export function planChanges(paths, force = false) {
  const has = f => paths.includes(f);
  const config = has('firebase.json');
  const backend = force || config || paths.some(x=>x.startsWith('functions/'));
  const firestore = force || config || has('firestore.rules');
  const storage = force || config || has('storage.rules');
  const indexes = force || config || has('firestore.indexes.json');
  const hosting = force || config || paths.some(x=>/^[^/]+\.html$|^(css|js|assets|images|img)\//.test(x));
  return { backend, firestore, storage, indexes, hosting, publish: backend||firestore||storage||indexes||hosting };
}
function indexKey(i) { return JSON.stringify([i.collectionGroup,i.queryScope,(i.fields||[]).map(f=>[f.fieldPath,f.order||null,f.arrayConfig||null,f.vectorConfig||null])]); }
export function addedIndexes(previous, current) {
  if(JSON.stringify(previous.fieldOverrides||[])!==JSON.stringify(current.fieldOverrides||[]))
    throw new Error('Alteração dos fieldOverrides exige homologação explícita; nenhum índice foi alterado.');
  const old = new Set((previous.indexes||[]).map(indexKey));
  const next = new Set((current.indexes||[]).map(indexKey));
  if([...old].some(key=>!next.has(key)))
    throw new Error('Remoção ou substituição de índice exige aprovação explícita; implantação aditiva preservada.');
  return (current.indexes||[]).filter(i=>!old.has(indexKey(i)));
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [historyFile, extraFile] = process.argv.slice(2);
  const current = git('rev-parse','HEAD');
  if (current !== process.env.GITHUB_SHA || !historyFile || !extraFile || !process.env.GITHUB_OUTPUT)
    throw new Error('A revisão e os destinos temporários do runner não foram confirmados.');
  const history = JSON.parse(fs.readFileSync(historyFile,'utf8'));
  const baseline = baselineFor({current,history:history.workflow_runs});
  const paths = git('diff','--name-only','--no-renames','-z',baseline,current).split('\0').filter(Boolean);
  const force = process.env.INTEGRO_FORCE_FULL === 'true';
  const plan = planChanges(paths,force);
  const extra = paths.includes('firestore.indexes.json') ?
    addedIndexes(JSON.parse(git('show',baseline+':firestore.indexes.json')),JSON.parse(fs.readFileSync('firestore.indexes.json','utf8'))) : [];
  fs.writeFileSync(extraFile,JSON.stringify(extra));
  fs.appendFileSync(process.env.GITHUB_OUTPUT,
    'baseline='+baseline+'\n'+Object.entries(plan).map(([key,value])=>key+'='+value).join('\n')+'\n');
  console.log(JSON.stringify({ baseline,current,files:paths.length,plan,additionalIndexes:extra.length }));
}
