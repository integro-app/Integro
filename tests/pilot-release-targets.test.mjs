import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { prepararTargets,endpointsObrigatorios } from "../scripts/pilot-release-targets.mjs";
const endpoints=endpointsObrigatorios.map(id=>({id,region:"southamerica-east1"}));
test("release piloto limita lote a endpoints conhecidos sem criação de funções",()=>{
  const lotes=prepararTargets({status:"success",result:[...endpoints,{id:"externo",region:"southamerica-east1"},{id:"operarClienteV27",region:"southamerica-east1"}]});
  assert.ok(lotes.every(lote=>lote.split(",").length<=5));
  assert.equal(lotes.join(",").split(",").length,endpoints.length+1);
  assert.ok(!lotes.join(",").includes("externo"));
  assert.throws(()=>prepararTargets({status:"success",result:endpoints.slice(1)}),/obrigatórios/);
  assert.throws(()=>prepararTargets({status:"error",result:endpoints}),/não foi confirmada/);
});
test("Hosting de produção aguarda segurança, funções e índices, exclusivamente na main",()=>{
  const s=fs.readFileSync(new URL("../.github/workflows/firebase-hosting-merge.yml",import.meta.url),"utf8");
  const ordem=["npm run test:rules","npm run test:primeira-empresa","Índices aditivos","Implantar Firestore Rules","Implantar Storage Rules","Atualizar somente Cloud Functions","Confirmar índices novamente","Publicar Hosting","Confirmação remota"];
  for(let i=1;i<ordem.length;i++)assert.ok(s.indexOf(ordem[i])>s.indexOf(ordem[i-1]));
  assert.match(s,/github.repository == 'integro-app\/Integro'/);
  assert.match(s,/branches: \[main\]/);
  assert.doesNotMatch(s,/--force/);
});
