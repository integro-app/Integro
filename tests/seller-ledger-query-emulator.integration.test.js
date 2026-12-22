"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {initializeTestEnvironment, assertSucceeds, assertFails} = require("@firebase/rules-unit-testing");
const {collection,doc,setDoc,getDocs,query,where,orderBy} = require("firebase/firestore");

assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const projectId = process.env.GCLOUD_PROJECT || "demo-integro-ciclo";
const types = ["VENDA", "PAGAMENTO", "INGRESSO", "GASTO", "RETIRADA"];

test("ledger do vendedor: filtros autorizados leem caixa próprio sem expor ajustes ou outra empresa", async () => {
  const env = await initializeTestEnvironment({
    projectId, firestore:{rules:fs.readFileSync(path.join(__dirname,"..","firestore.rules"),"utf8")}
  });
  const uid="ledger-qa-vendedor", tenant="ledger-qa-org", box="ledger-qa-caixa";
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db=context.firestore();
      await Promise.all([
        setDoc(doc(db,"usuarios",uid),{authUid:uid,clientePlataformaId:tenant,tipoUsuario:"usuario_cliente",cargoChave:"vendedor",status:"ATIVO",acessoLiberado:true,ativo:true}),
        setDoc(doc(db,"clientes_integro",tenant),{status:"ATIVO",ativo:true,acessoLiberado:true}),
        setDoc(doc(db,"caixas",box),{clientePlataformaId:tenant,vendedorAuthUid:uid,vendedorId:uid,status:"ABERTO"}),
      ]);
      const base={clientePlataformaId:tenant,caixaId:box,vendedorAuthUid:uid,vendedorId:uid,dataOperacional:"2026-12-22",tipoLancamento:"PAGAMENTO",valorCentavos:3000,statusLancamento:"CONFIRMADO"};
      await Promise.all([
        setDoc(doc(db,"lancamentos_financeiros","ledger-qa-own"),base),
        setDoc(doc(db,"lancamentos_financeiros","ledger-qa-restrito"),{...base,tipoLancamento:"AJUSTE"}),
        setDoc(doc(db,"lancamentos_financeiros","ledger-qa-fora"),{...base,clientePlataformaId:"ledger-qa-outra-org"}),
      ]);
    });
    const db=env.authenticatedContext(uid).firestore();
    const col=collection(db,"lancamentos_financeiros");
    for (const [campo,valor] of [["vendedorAuthUid",uid],["vendedorId",uid],["caixaId",box]]) {
      const base=[where("clientePlataformaId","==",tenant),where(campo,"==",valor)];
      const lista=await assertSucceeds(getDocs(query(col,...base,where("tipoLancamento","in",types),orderBy("dataOperacional","desc"))));
      assert.deepEqual(lista.docs.map(d=>d.id),["ledger-qa-own"]);
      await assertFails(getDocs(query(col,...base)));
      await assertFails(getDocs(query(col,...base,where("tipoLancamento","==","AJUSTE"))));
    }
    await assertFails(getDocs(query(col,where("clientePlataformaId","==","ledger-qa-outra-org"),where("vendedorAuthUid","==",uid),where("tipoLancamento","in",types))));
  } finally { await env.cleanup(); }
});
