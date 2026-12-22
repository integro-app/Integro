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
const scope = Object.freeze({ tenant: "empresa-ficticia", uid: "homolog-backup-vendedor",
  sale: "venda-sintetica", receipt: "recibo-sintetico.txt" });
const bytes = Buffer.from("ÍNTEGRO — comprovante exclusivamente fictício\n", "utf8");
const email = "backup@exemplo.invalid", password = "SomenteEmulador!12";
const fixture = {
  tenant: { nome: "Empresa fictícia", status: "ATIVO" },
  user: { clientePlataformaId: scope.tenant, authUid: scope.uid, tipoUsuario: "vendedor" },
  sale: { clientePlataformaId: scope.tenant, vendedorId: scope.uid, saldoCentavos: 9000 },
  ledger: { clientePlataformaId: scope.tenant, vendaId: scope.sale, valorCentavos: 3000 },
  box: { clientePlataformaId: scope.tenant, vendedorId: scope.uid, saldoCentavos: 43000 }
};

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
  const docs = {
    tenant: db.collection("clientes_plataforma").doc(scope.tenant),
    user: db.collection("usuarios").doc(scope.uid),
    sale: db.collection("vendas").doc(scope.sale),
    ledger: db.collection("lancamentos_financeiros").doc("baixa-sintetica"),
    box: db.collection("caixas").doc("caixa-sintetico")
  };
  const file = storage.bucket().file("synthetic/" + scope.receipt);
  try {
    if (mode === "seed") {
      await auth.createUser({ uid: scope.uid, email, password, emailVerified: true });
      await auth.setCustomUserClaims(scope.uid, { role: "vendedor", tenant: scope.tenant });
      for (const [key, ref] of Object.entries(docs)) await ref.create(fixture[key]);
      await file.save(bytes, { resumable: false, contentType: "text/plain",
        metadata: { metadata: { tenant: scope.tenant } } });
      console.log("BACKUP FIXTURE CRIADA: Auth, cinco documentos, um objeto Storage");
    } else {
      const account = await auth.getUser(scope.uid);
      assert.equal(account.email, email);
      assert.equal(account.emailVerified, true);
      assert.deepEqual(account.customClaims, { role: "vendedor", tenant: scope.tenant });
      const signIn = await fetch(`http://127.0.0.1:${ports.auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true })
      });
      assert.equal(signIn.status, 200);
      assert.equal((await signIn.json()).localId, scope.uid);
      for (const [key, ref] of Object.entries(docs)) {
        const doc = await ref.get();
        assert.equal(doc.exists, true, key);
        assert.deepEqual(doc.data(), fixture[key], key);
      }
      const [actual] = await file.download(), [metadata] = await file.getMetadata();
      assert.deepEqual(actual, bytes);
      assert.equal(metadata.contentType, "text/plain");
      assert.equal(metadata.metadata.tenant, scope.tenant);
      console.log("RESTAURAÇÃO LOCAL OK: login, claims, 5 documentos, saldo/caixa e bytes/metadados Storage");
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
