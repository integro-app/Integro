// Compare public, non-authenticated static bytes with this exact checkout.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ASSETS = ['index.html', 'master-global.html', 'master-local.html',
  'usuario-integro.html', 'js/app.js', 'js/firebase-config.js'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function verifyRelease({ rev, load, request = fetch,
  attempts = 5, pause = delay }) {
  if (!/^[0-9a-f]{40}$/.test(rev || '')) throw new Error('SHA da publicação inválido.');
  const expected = new Map();
  for (const asset of ASSETS) expected.set(asset, digest(await load(asset)));
  let failures;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const results = await Promise.all(ASSETS.map(async asset => {
      try {
        const response = await request(
          `https://integro-novo.web.app/${asset}?integro_rev=${rev}&attempt=${attempt}`,
          { redirect: 'error', cache: 'no-store',
            signal: AbortSignal.timeout(15000), headers: { 'Cache-Control': 'no-cache' } }
        );
        if (response.status !== 200) return asset + ':HTTP_' + response.status;
        return digest(Buffer.from(await response.arrayBuffer())) === expected.get(asset)
          ? null : asset + ':SHA_DIFERENTE';
      } catch { return asset + ':REDE'; }
    }));
    failures = results.filter(Boolean);
    if (!failures.length) return { rev, checked: ASSETS.length, attempt };
    if (attempt < attempts) await pause(5000 * attempt);
  }
  throw new Error('Publicação não confirmada: ' + failures.join(', '));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  verifyRelease({
    rev: process.env.GITHUB_SHA || process.argv[2],
    load: asset => readFile(new URL('../' + asset, import.meta.url))
  }).then(result => console.log('Hosting confirmado por SHA:', JSON.stringify(result)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
