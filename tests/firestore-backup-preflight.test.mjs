import test from "node:test";
import assert from "node:assert/strict";
import {auditFirestoreBackups} from "../scripts/firestore-backup-preflight.mjs";
const dbName="projects/integro-novo/databases/(default)";
const uid="11111111-2222-4333-8444-555555555555";
const now=Date.parse("2026-12-22T12:00:00Z");
const ts=h=>new Date(now+h*3600000).toISOString();
const goodDb={name:dbName,uid,pointInTimeRecoveryEnablement:"POINT_IN_TIME_RECOVERY_ENABLED"};
const goodSchedules={backupSchedules:[{name:dbName+"/backupSchedules/test",retention:"2592000s",dailyRecurrence:{}}]};
const good={database:dbName,databaseUid:uid,state:"READY",snapshotTime:ts(-6),expireTime:ts(700)};
function mocked(db=goodDb,schedules=goodSchedules,backups={backups:[good]}) {
  let calls=[];
  const fetchImpl=async(url,opts)=>{
    assert.equal(opts.method,"GET");
    assert.equal(opts.redirect,"error");
    assert.equal(opts.headers.Authorization,"Bearer token-ficticio");
    const u=new URL(url);
    assert.equal(u.origin,"https://firestore.googleapis.com");
    assert.ok(!u.pathname.includes("/documents"));
    calls.push(u.pathname);
    if (u.pathname.endsWith("/backupSchedules")) return {ok:true,json:async()=>schedules};
    if (u.pathname.endsWith("/backups")) {
      assert.equal(u.searchParams.get("filter"),"databaseUid="+uid);
      return {ok:true,json:async()=>backups};
    }
    return {ok:true,json:async()=>db};
  };
  return {calls, run:()=>auditFirestoreBackups({token:"token-ficticio",now,fetchImpl})};
}
test("snapshot pronto e agenda diária; somente metadados",async()=>{
  const m=mocked(), r=await m.run();
  assert.equal(m.calls.length,3); assert.equal(r.criteriosPropostosAtendidos,true);
  assert.equal(r.idadeUltimoBackupHoras,6); assert.equal(r.pitr,"ATIVO");
  assert.equal(r.restauracao,"NAO_TESTADA"); assert.equal(r.auth,"NAO_VERIFICADO"); assert.equal(r.storage,"NAO_VERIFICADO");
  assert.ok(!JSON.stringify(r).includes(uid));
});
test("agenda ou snapshot ausente não significa backup válido",async()=>{
  const r=await mocked(goodDb,{},{}).run();
  assert.equal(r.criteriosPropostosAtendidos,false); assert.equal(r.idadeUltimoBackupHoras,null);
  assert.equal(r.pendencias.length,3);
});
test("semanal, retenção curta, backup antigo ou vencido não passam",async()=>{
  const r=await mocked(goodDb,{backupSchedules:[{name:dbName+"/backupSchedules/test",retention:"86400s",weeklyRecurrence:{}}]},{backups:[{...good,snapshotTime:ts(-25)},{...good,expireTime:ts(-1)}]}).run();
  assert.equal(r.criteriosPropostosAtendidos,false); assert.equal(r.idadeUltimoBackupHoras,25);
});
test("backup de outro banco, UID antigo, criação pendente e timestamp futuro são descartados",async()=>{
  const r=await mocked(goodDb,goodSchedules,{backups:[{...good,database:"projects/outro/databases/(default)"},{...good,databaseUid:"old"},{...good,state:"CREATING"},{...good,snapshotTime:ts(1)}]}).run();
  assert.equal(r.backupsProntos,0); assert.equal(r.criteriosPropostosAtendidos,false);
});
test("limite de 24h inclusivo; retenção inferior a 30d não passa",async()=>{
  const r=await mocked(goodDb,{backupSchedules:[{...goodSchedules.backupSchedules[0],retention:"2591999s"}]},{backups:[{...good,snapshotTime:ts(-24)}]}).run();
  assert.equal(r.idadeUltimoBackupHoras,24); assert.deepEqual(r.pendencias,["RETENCAO_DIARIA_MENOR_30_DIAS_OU_NAO_CONFIRMADA"]);
});
test("resposta parcial ou inválida nunca aparece como ausência",async()=>{
  await assert.rejects(mocked(goodDb,goodSchedules,{unreachable:["x"],backups:[good]}).run(), /CONSULTA_INCOMPLETA/);
  await assert.rejects(mocked(goodDb,{nextPageToken:"x"},{}).run(), /CONSULTA_INCOMPLETA/);
  await assert.rejects(mocked(goodDb,goodSchedules,{backups:{}}).run(), /RESPOSTA_INVALIDA/);
});
test("credencial, erro http e banco incorreto sem vazar resposta",async()=>{
  await assert.rejects(auditFirestoreBackups({token:"",fetchImpl:()=>assert.fail("não consultar")}),/TOKEN_INVALIDO/);
  await assert.rejects(auditFirestoreBackups({token:"ficticio",fetchImpl:async()=>({ok:false,status:403,json:()=>assert.fail("não ler erro")})}),/HTTP_403/);
  await assert.rejects(mocked({...goodDb,name:"outra-empresa"}).run(),/BANCO_NAO_CONFIRMADO/);
  await assert.rejects(auditFirestoreBackups({token:"ficticio",fetchImpl:async()=>{throw Error("segredo ficticio")}}), e=>e.message==="REDE_INDISPONIVEL");
});
