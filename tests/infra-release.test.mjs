import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyRelease, ASSETS } from '../scripts/verify-hosting-release.mjs';
const rev = 'a'.repeat(40);
const load = async asset => Buffer.from(asset);
const body = url => new URL(url).pathname.slice(1);
const success = async (url, options) => {
  assert.equal(new URL(url).origin, 'https://integro-novo.web.app');
  assert.equal(options.redirect, 'error');
  return new Response(body(url), { status: 200 });
};
test('confirma todos os arquivos pelo SHA do conteúdo', async () => {
  const result = await verifyRelease({ rev, load, request: success });
  assert.equal(result.checked, ASSETS.length);
  assert.equal(result.attempt, 1);
});
test('não aceita uma revisão inválida, nem consulta a rede', async () => {
  await assert.rejects(verifyRelease({ rev: 'main', load, request: () => assert.fail() }), /SHA/);
});
test('espera propagação e recusa cache antigo de qualquer arquivo', async () => {
  let requests = 0;
  const result = await verifyRelease({ rev, load, pause: async () => {}, request: async (url, opts) => {
    requests++;
    return new URL(url).searchParams.get('attempt') === '1' && body(url) === 'js/app.js'
      ? new Response('antigo') : success(url, opts);
  } });
  assert.equal(result.attempt, 2);
  assert.equal(requests, ASSETS.length * 2);
});
test('página diferente ou status 404 impedem certificar o release', async () => {
  await assert.rejects(verifyRelease({ rev, load, attempts: 1,
    request: async url => body(url) === 'index.html' ? new Response('outro') :
      new Response('', { status: 404 }) }), /index.html:SHA_DIFERENTE.*HTTP_404/);
});
test('falha de rede não registra conteúdo privado do erro', async () => {
  await assert.rejects(verifyRelease({ rev, load, attempts: 1,
    request: async () => { throw Error('TOKEN_SECRETO'); } }), error =>
    error.message.includes('REDE') && !error.message.includes('TOKEN_SECRETO'));
});

test('erros globais não repetem dados do evento, URLs, stack ou payload', async () => {
  const { readFile } = await import('node:fs/promises');
  const vm = await import('node:vm');
  const source = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  const section = source.slice(source.indexOf('// GLOBAL ERROR'));
  assert.ok(section.includes('unhandledrejection'));
  const listeners = new Map(), logs = [];
  vm.runInNewContext(section, {
    window: { addEventListener: (type, listener) => listeners.set(type, listener) },
    console: { error: (...args) => logs.push(args) }
  });
  const secret = { get message() { throw Error('NÃO DEVE LER'); },
    get reason() { throw Error('NÃO DEVE LER'); }, filename: 'https://exemplo.invalid/?token=SECRETO' };
  listeners.get('error')(secret);
  listeners.get('unhandledrejection')(secret);
  assert.equal(logs.length, 2);
  assert.equal(logs[0][1].codigo, 'I9-EXEC');
  assert.equal(logs[1][1].codigo, 'I9-ASYNC');
  assert.doesNotMatch(JSON.stringify(logs), /SECRETO|token|NÃO DEVE LER/);
});

test('publicação manual e automática usam a mesma entrada e revisão exata', async () => {
  const { readFile } = await import('node:fs/promises');
  const workflow = name => readFile(new URL('../.github/workflows/' + name, import.meta.url), 'utf8');
  const [automatic, manual, backup] = await Promise.all([
    workflow('firebase-hosting-merge.yml'), workflow('firebase-manual-deploy.yml'),
    workflow('infra-rehearsal.yml')
  ]);
  assert.match(automatic, /group: integro-novo-hosting-production/);
  assert.match(automatic, /cancel-in-progress: false/);
  assert.match(automatic, /workflow_dispatch:/);
  assert.match(automatic, /test "\$\(git ls-remote origin refs\/heads\/main/);
  assert.match(automatic, /INTEGRO_INDEX_VERIFY_ONLY: "1"/);
  assert.match(automatic, /node scripts\/verify-hosting-release\.mjs/);
  assert.match(automatic, /github.ref == 'refs\/heads\/main'/);
  assert.match(automatic, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(manual, /firebase-hosting-merge\.yml/);
  assert.doesNotMatch(manual, /secrets\.|firebase deploy|auth@v/);
  assert.doesNotMatch(backup, /secrets\.|firebase deploy|auth@v/);
});
