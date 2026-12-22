"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {initializeTestEnvironment, assertSucceeds, assertFails} = require("@firebase/rules-unit-testing");
const {collection,doc,setDoc,getDocs,query,where} = require("firebase/firestore");
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const projectId=process.env.GCLOUD_PROJECT || "demo-integro-ciclo";

test("solicitações vendedor: consultas permitidas reconstruem a lista sem aliases sem autorização", async()=>{
  const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync(path.join(__dirname,"..","firestore.rules"),"utf8")}});
  const uid="sol-qa-vendedor", tenant="sol-qa-org";
  try {
    await env.withSecurityRulesDisabled(async ctx=>{
      const db=ctx.firestore();
      await Promise.all([
        setDoc(doc(db,"usuarios",uid),{id:uid,authUid:uid,clientePlataformaId:tenant,tipoUsuario:"usuario_cliente",cargoChave:"vendedor",status:"ATIVO",acessoLiberado:true,ativo:true}),
        setDoc(doc(db,"clientes_integro",tenant),{status:"ATIVO",ativo:true,acessoLiberado:true}),
      ]);
      const base={clientePlataformaId:tenant,tipoSolicitacao:"INGRESSO",status:"PENDENTE",valorCentavos:100,solicitanteAuthUid:uid,solicitanteId:uid};
      await Promise.all([
        setDoc(doc(db,"solicitacoes","sol-qa-normal"),{...base,vendedorAuthUid:uid,vendedorId:uid,criadoPorId:uid}),
        setDoc(doc(db,"solicitacoes","sol-qa-legada"),{...base,criadoPorId:uid}),
        setDoc(doc(db,"solicitacoes","sol-qa-outro"),{...base,vendedorAuthUid:"outro",vendedorId:"outro",criadoPorId:"outro"}),
        setDoc(doc(db,"solicitacoes","sol-qa-tenant-b"),{...base,clientePlataformaId:"sol-qa-outra-org",vendedorAuthUid:uid,vendedorId:uid,criadoPorId:uid})
      ]);
    });
    const db=env.authenticatedContext(uid).firestore(), col=collection(db,"solicitacoes"), ids=new Set();
    for(const field of ["vendedorAuthUid","vendedorId","criadoPorId"]){
      const list=await assertSucceeds(getDocs(query(col,where("clientePlataformaId","==",tenant),where(field,"==",uid))));
      for(const row of list.docs)ids.add(row.id);
    }
    assert.deepEqual([...ids].sort(),["sol-qa-legada","sol-qa-normal"]);
    for(const field of ["solicitanteAuthUid","solicitanteId"])
      await assertFails(getDocs(query(col,where("clientePlataformaId","==",tenant),where(field,"==",uid))));
    await assertFails(getDocs(query(col,where("clientePlataformaId","==","sol-qa-outra-org"),where("vendedorAuthUid","==",uid))));
  } finally {await env.cleanup();}
});
