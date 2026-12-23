"use strict";
// Local-only data export/import rehearsal. No production credentials or project.
const { mkdtempSync, copyFileSync, writeFileSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir, homedir } = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");
const project = "demo-integro-backup";
const ports = { auth: 43991, firestore: 43992, storage: 43993, hub: 43994, logging: 43995 };
const root = path.resolve(__dirname, "..");
const password = "SomenteEmulador!12";
const fixtures = [
  { key: "a", total: 12000, recebido: 3000, abertura: 40000 },
  { key: "b", total: 20000, recebido: 5000, abertura: 80000 }
].map(({ key, total, recebido, abertura }) => {
  const tenant = "empresa-ficticia-" + key;
  const uid = "homolog-backup-vendedor-" + key;
  return {
    tenant, uid, email: "backup-" + key + "@exemplo.invalid",
    bytes: Buffer.from("ÍNTEGRO — comprovante exclusivamente fictício " + key + "\n", "utf8"),
    filePath: "tenants/" + tenant + "/comprovantes/recibo-sintetico.txt",
    docs: {
      clientes_integro: [tenant, { nome: "Empresa fictícia " + key, status: "ATIVO" }],
      usuarios: [uid, { clientePlataformaId: tenant, authUid: uid, tipoUsuario: "vendedor", acessoLiberado: true }],
      vendas: ["venda-sintetica-" + key, { clientePlataformaId: tenant, vendedorAuthUid: uid,
        valorTotalVendaCentavos: total, saldoDevedorCentavos: total - recebido }],
      lancamentos_financeiros: ["baixa-sintetica-" + key, { clientePlataformaId: tenant,
        vendedorAuthUid: uid, vendaId: "venda-sintetica-" + key, caixaId: "caixa-sintetico-" + key,
        tipoLancamento: "PAGAMENTO", valorCentavos: recebido }],
      caixas: ["caixa-sintetico-" + key, { clientePlataformaId: tenant, vendedorAuthUid: uid,
        valorInicialCentavos: abertura, saldoAtualCentavos: abertura + recebido }]
    }
  };
});

function requireLocal() {
  assert.equal(process.env.GCLOUD_PROJECT, project);
  for (const [key, port] of [
    ["FIREBASE_AUTH_EMULATOR_HOST", ports.auth],
    ["FIRESTORE_EMULATOR_HOST", ports.firestore],
    ["FIREBASE_STORAGE_EMULATOR_HOST", ports.storage]
  ]) assert.match(process.env[key] || "", new RegExp("^(?:127\\.0\\.0\\.1|localhost):" + port + "$"));
}

async function scenario(mode) {
  requireLocal();
  const admin = require("../functions/node_modules/firebase-admin");
  const app = admin.initializeApp({ projectId: project, storageBucket: project + ".appspot.com" });
  const auth = app.auth(), db = app.firestore(), storage = app.storage();
  try {
    if (mode === "seed") {
      for (const item of fixtures) {
        await auth.createUser({ uid: item.uid, email: item.email, password, emailVerified: true });
        await auth.setCustomUserClaims(item.uid, { role: "vendedor", tenant: item.tenant });
        for (const [collection, [id, data]] of Object.entries(item.docs)) {
          await db.collection(collection).doc(id).create(data);
        }
        await storage.bucket().file(item.filePath).save(item.bytes, { resumable: false,
          contentType: "text/plain", metadata: { metadata: { tenant: item.tenant } } });
      }
      console.log("BACKUP FIXTURE CRIADA: 2 identidades, 10 documentos, 2 objetos Storage");
    } else {
      const { initializeApp, deleteApp } = require("firebase/app");
      const { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } = require("firebase/auth");
      const { getFirestore, connectFirestoreEmulator, doc, getDoc } = require("firebase/firestore");
      const { getStorage, connectStorageEmulator, ref, getBytes } = require("firebase/storage");
      for (const collection of Object.keys(fixtures[0].docs)) {
        assert.equal((await db.collection(collection).get()).size, fixtures.length, collection);
      }
      assert.equal((await auth.listUsers()).users.length, fixtures.length);
      assert.equal((await storage.bucket().getFiles())[0].length, fixtures.length);
      for (const item of fixtures) {
        const other = fixtures.find(candidate => candidate.uid !== item.uid);
        const account = await auth.getUser(item.uid);
        assert.equal(account.email, item.email);
        assert.equal(account.emailVerified, true);
        assert.deepEqual(account.customClaims, { role: "vendedor", tenant: item.tenant });
        for (const [collection, [id, expected]] of Object.entries(item.docs)) {
          const record = await db.collection(collection).doc(id).get();
          assert.equal(record.exists, true, collection);
          assert.deepEqual(record.data(), expected, collection);
        }
        const [actual] = await storage.bucket().file(item.filePath).download();
        const [metadata] = await storage.bucket().file(item.filePath).getMetadata();
        assert.deepEqual(actual, item.bytes);
        assert.equal(metadata.contentType, "text/plain");
        assert.equal(metadata.metadata.tenant, item.tenant);

        // Real client SDK against local rules, not an administrative bypass.
        const clientApp = initializeApp({ projectId: project, apiKey: "demo-key",
          storageBucket: project + ".appspot.com" }, "backup-client-" + item.uid);
        const clientAuth = getAuth(clientApp);
        connectAuthEmulator(clientAuth, "http://127.0.0.1:" + ports.auth, { disableWarnings: true });
        const clientDb = getFirestore(clientApp);
        connectFirestoreEmulator(clientDb, "127.0.0.1", ports.firestore);
        const clientStorage = getStorage(clientApp);
        connectStorageEmulator(clientStorage, "127.0.0.1", ports.storage);
        try {
          const { user } = await signInWithEmailAndPassword(clientAuth, item.email, password);
          assert.equal(user.uid, item.uid);
          const claims = (await user.getIdTokenResult()).claims;
          assert.equal(claims.role, "vendedor");
          assert.equal(claims.tenant, item.tenant);
          const reads = {};
          for (const collection of ["vendas", "lancamentos_financeiros", "caixas"]) {
            const own = await getDoc(doc(clientDb, collection, item.docs[collection][0]));
            assert.equal(own.exists(), true, collection);
            reads[collection] = own.data();
            await assert.rejects(getDoc(doc(clientDb, collection, other.docs[collection][0])), /permission|insufficient/i);
          }
          assert.equal(reads.vendas.valorTotalVendaCentavos - reads.lancamentos_financeiros.valorCentavos,
            reads.vendas.saldoDevedorCentavos);
          assert.equal(reads.caixas.valorInicialCentavos + reads.lancamentos_financeiros.valorCentavos,
            reads.caixas.saldoAtualCentavos);
          assert.deepEqual(Buffer.from(await getBytes(ref(clientStorage, item.filePath))), item.bytes);
          await assert.rejects(getBytes(ref(clientStorage, other.filePath)), error => error.code === "storage/unauthorized");
        } finally {
          await signOut(clientAuth).catch(() => {});
          await deleteApp(clientApp);
        }
      }
      console.log("RESTAURAÇÃO LOCAL OK: 2 logins/claims, 10 documentos exatos, 2 objetos Storage, 2 conciliações e isolamento cruzado");
    }
  } finally {
    await app.delete();
  }
}

function run() {
  // No credentials forwarded into the emulator subprocesses.
  const env = { ...process.env, GCLOUD_PROJECT: project, CI: "true" };
  for (const key of Object.keys(env)) {
    if (/^(?:GOOGLE_APPLICATION_CREDENTIALS|FIREBASE_TOKEN|GOOGLE_GHA_CREDS_PATH|CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE|CLOUDSDK_CORE_PROJECT|GOOGLE_CLOUD_PROJECT|FIREBASE_CONFIG|FIREBASE_EMULATOR_HUB|FIRESTORE_EMULATOR_HOST|FIREBASE_AUTH_EMULATOR_HOST|FIREBASE_STORAGE_EMULATOR_HOST|STORAGE_EMULATOR_HOST)$/.test(key)) delete env[key];
  }
  const temp = mkdtempSync(path.join(tmpdir(), "integro-backup-emulator-"));
  // Separate home: Firebase CLI cannot read a developer's cached login/ADC.
  env.FIREBASE_EMULATORS_PATH ||= path.join(homedir(), ".cache", "firebase", "emulators");
  env.HOME = temp;
  env.USERPROFILE = temp;
  env.XDG_CONFIG_HOME = path.join(temp, ".config");
  const config = path.join(temp, "firebase.json");
  const backup = path.join(temp, "snapshot");
  const cli = path.join(root, "node_modules/firebase-tools/lib/bin/firebase.js");
  try {
    for (const file of ["firestore.rules", "firestore.indexes.json", "storage.rules"])
      copyFileSync(path.join(root, file), path.join(temp, file));
    const emulators = Object.fromEntries(Object.entries(ports).map(([key, port]) =>
      [key, { port, host: "127.0.0.1" }]));
    emulators.firestore.websocketPort = 43996;
    emulators.ui = { enabled: false };
    emulators.singleProjectMode = true;
    writeFileSync(config, JSON.stringify({
      firestore: { rules: "firestore.rules", indexes: "firestore.indexes.json" },
      storage: { rules: "storage.rules" }, emulators
    }));
    const common = [cli, "emulators:exec", "--only", "auth,firestore,storage",
      "--project", project, "--config", config];
    const entry = mode => `"${process.execPath}" "${__filename}" ${mode}`;
    function invoke(mode, option) {
      const result = spawnSync(process.execPath, [...common, option, entry(mode)],
        { cwd: temp, env, stdio: "inherit", timeout: 240000 });
      if (result.error) throw result.error;
      if (result.status !== 0) throw Error("Ensaio falhou na etapa " + mode);
    }
    invoke("seed", "--export-on-exit=" + backup);
    const metadata = JSON.parse(readFileSync(path.join(backup, "firebase-export-metadata.json")));
    for (const name of ["auth", "firestore", "storage"]) assert.ok(metadata[name], "snapshot incompleto: " + name);
    // New clean emulator process; the fixture cannot survive in memory.
    invoke("restore", "--import=" + backup);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[2]) {
  const mode = process.argv[2];
  assert.ok(["seed", "restore"].includes(mode), "modo inválido");
  scenario(mode).catch(error => {
    console.error("Ensaio local falhou:", error.code || error.name, error.message);
    process.exitCode = 1;
  });
} else run();
