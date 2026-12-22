// Read-only Firestore backup metadata check. No customer records or data-plane APIs.
import { pathToFileURL } from "node:url";
import process from "node:process";
const PROJECT = "integro-novo";
const DB = `projects/${PROJECT}/databases/(default)`;
const BASE = "https://firestore.googleapis.com/v1/";
const DAY = 86400000;
const validDate = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const seconds = value => typeof value === "string" && /^\d+(?:\.\d+)?s$/.test(value) ? Number(value.slice(0,-1)) : NaN;
class AuditError extends Error {
  constructor(code) { super(code); this.code = code; }
}
export async function auditFirestoreBackups({token, fetchImpl = globalThis.fetch, now = Date.now()} = {}) {
  if (typeof token !== "string" || !token || /\s/.test(token)) throw new AuditError("TOKEN_INVALIDO");
  if (!Number.isFinite(now)) throw new AuditError("HORA_INVALIDA");
  async function get(path) {
    let response;
    try {
      response = await fetchImpl(BASE + path, {
        method: "GET", redirect: "error", headers: {Authorization: "Bearer " + token, Accept: "application/json"},
        signal: AbortSignal.timeout(20000)
      });
    } catch { throw new AuditError("REDE_INDISPONIVEL"); }
    if (!response.ok) throw new AuditError("HTTP_" + (Number.isInteger(response.status) ? response.status : "DESCONHECIDO"));
    try {
      const body = await response.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) throw Error();
      return body;
    } catch { throw new AuditError("RESPOSTA_INVALIDA"); }
  }
  const db = await get(DB);
  // UID differentiates a recreated database from an old database of the same name.
  if (db.name !== DB || typeof db.uid !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(db.uid)) throw new AuditError("BANCO_NAO_CONFIRMADO");
  const [schedules, backups] = await Promise.all([
    get(DB + "/backupSchedules"),
    get(`projects/${PROJECT}/locations/-/backups?filter=${encodeURIComponent("databaseUid=" + db.uid)}`)
  ]);
  for (const [obj, key] of [[schedules,"backupSchedules"],[backups,"backups"],[backups,"unreachable"]]) {
    if (obj[key] !== undefined && !Array.isArray(obj[key])) throw new AuditError("RESPOSTA_INVALIDA");
  }
  if (schedules.nextPageToken || backups.nextPageToken || (backups.unreachable || []).length) throw new AuditError("CONSULTA_INCOMPLETA");
  const daily = (schedules.backupSchedules || []).filter(s => s && typeof s.name === "string" && s.name.startsWith(DB+"/backupSchedules/") && s.dailyRecurrence && typeof s.dailyRecurrence === "object" && !Array.isArray(s.dailyRecurrence));
  const retentionOk = daily.some(s => seconds(s.retention) >= 30*DAY/1000);
  const own = (backups.backups || []).filter(b => b && b.database === DB && b.databaseUid === db.uid);
  const ready = own.filter(b => b.state === "READY" && validDate(b.snapshotTime) && validDate(b.expireTime) && Date.parse(b.snapshotTime)<=now && Date.parse(b.expireTime)>now);
  const latest = ready.reduce((latest,b) => !latest || Date.parse(b.snapshotTime)>Date.parse(latest.snapshotTime) ? b : latest, null);
  const age = latest ? (now-Date.parse(latest.snapshotTime))/3600000 : null;
  const dailyFresh = age!==null && age<=24;
  const blockers = [];
  if (!daily.length) blockers.push("SEM_AGENDA_DIARIA");
  if (!retentionOk) blockers.push("RETENCAO_DIARIA_MENOR_30_DIAS_OU_NAO_CONFIRMADA");
  if (!dailyFresh) blockers.push("SEM_BACKUP_PRONTO_NAS_ULTIMAS_24H");
  // A current snapshot and schedule do not prove restore, Auth or Storage coverage.
  return {
    escopo:"METADADOS_FIRESTORE", criterios:"PROPOSTA_PILOTO_24H_30_DIAS",
    agendaDiaria:daily.length>0, retencao30Dias:retentionOk,
    pitr:db.pointInTimeRecoveryEnablement==="POINT_IN_TIME_RECOVERY_ENABLED" ? "ATIVO" : db.pointInTimeRecoveryEnablement==="POINT_IN_TIME_RECOVERY_DISABLED" ? "INATIVO":"NAO_CONFIRMADO",
    backupsProntos:ready.length, idadeUltimoBackupHoras:age===null?null:Math.round(age*100)/100,
    criteriosPropostosAtendidos:blockers.length===0, pendencias:blockers,
    restauracao:"NAO_TESTADA", auth:"NAO_VERIFICADO", storage:"NAO_VERIFICADO"
  };
}
async function cli() {
  if (process.argv.length!==3 || process.argv[2]!=="--auditar-producao" || process.stdin.isTTY) throw new AuditError("USO_EXPLICITO_E_TOKEN_POR_STDIN_OBRIGATORIOS");
  let token = "";
  for await (const chunk of process.stdin) {
    token += chunk;
    if (token.length>16384) throw new AuditError("TOKEN_INVALIDO");
  }
  const report=await auditFirestoreBackups({token:token.trim()});
  console.log(JSON.stringify(report,null,2));
  if (!report.criteriosPropostosAtendidos) process.exitCode=2;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli().catch(error => { console.error("AUDITORIA INCONCLUSIVA:", error instanceof AuditError ? error.code : "ERRO_NAO_CLASSIFICADO"); process.exitCode=1; });
}
