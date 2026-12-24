"use strict";

// Motor puro de política. Não grava dados, não decide solicitações e
// não altera saldos. O chamador deve fornecer identidade e equipe
// CONFIRMADAS no servidor dentro da mesma transação da operação.
const TYPES = Object.freeze(["VENDA", "GASTO", "QUITACAO"]);
const SCOPES = Object.freeze(["EMPRESA", "EQUIPE", "USUARIO"]);
const MAX_RULES = 100;
const MAX_CENTS = 100_000_000_000;

function failure(message) {
  throw new Error(message);
}
function safeId(value, label) {
  if (typeof value !== "string" || !value || value.length > 180 || !/^[\p{L}\p{N}_.:@-]+$/u.test(value)) failure(label + " inválido.");
  return value;
}
function money(value, label, optional = false) {
  if (optional && (value === null || value === undefined)) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_CENTS) failure(label + " inválido: use centavos inteiros.");
  return value;
}
function plain(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}
function ruleKey(rule) {
  return [rule.tipo, rule.escopo, rule.alvoId || ""].join(":");
}

function normalizePolicy(input) {
  // Ausência de configuração mantém o comportamento vigente. Nenhuma
  // política deve ser ativada até as rotas de execução serem integradas.
  if (input == null) return { versao: 1, regras: [] };
  if (!plain(input) || input.versao !== 1 || !Array.isArray(input.regras) ||
      input.regras.length > MAX_RULES || Object.keys(input).some(k => !["versao","regras"].includes(k))) failure("Política de aprovação inválida.");
  const keys = new Set(), ids = new Set();
  const regras = input.regras.map(rule => {
    if (!plain(rule) || Object.keys(rule).some(k => !["id","tipo","escopo","alvoId","ativo","limiteOperacaoCentavos"].includes(k))) failure("Regra de aprovação inválida.");
    const id = safeId(rule.id, "Identificador da regra");
    if (!TYPES.includes(rule.tipo) || !SCOPES.includes(rule.escopo) || typeof rule.ativo !== "boolean") failure("Tipo, escopo ou situação inválidos.");
    const alvoId = rule.escopo === "EMPRESA"
      ? (rule.alvoId == null || rule.alvoId === "" ? "" : failure("Regra de empresa não pode indicar outro alvo."))
      : safeId(rule.alvoId, "Alvo da regra");
    const limiteOperacaoCentavos = money(rule.limiteOperacaoCentavos, "Limite por operação", true);
    if (limiteOperacaoCentavos === null) failure("Informe pelo menos um limite.");
    const result = { id, tipo: rule.tipo, escopo: rule.escopo, alvoId, ativo: rule.ativo, limiteOperacaoCentavos };
    const key = ruleKey(result);
    if (keys.has(key) || ids.has(id)) failure("Existe uma regra duplicada para o mesmo tipo e escopo.");
    keys.add(key); ids.add(id);
    return result;
  });
  return { versao: 1, regras };
}

function matches(rule, operation) {
  return rule.ativo && rule.tipo === operation.tipo &&
    (rule.escopo === "EMPRESA" ||
      (rule.escopo === "EQUIPE" && rule.alvoId === operation.equipeId) ||
      (rule.escopo === "USUARIO" && rule.alvoId === operation.responsavelUid));
}
function applicableRules(policy, operation) {
  if (!plain(operation) || !TYPES.includes(operation.tipo)) failure("Operação inválida.");
  safeId(operation.responsavelUid, "Responsável");
  safeId(operation.equipeId, "Equipe");
  money(operation.valorCentavos, "Valor");
  if (operation.valorCentavos === 0) failure("Valor deve ser positivo.");
  return normalizePolicy(policy).regras.filter(rule => matches(rule, operation));
}

function evaluatePolicy(policy, operation) {
  const rules = applicableRules(policy, operation);
  const reasons = [];
  for (const rule of rules) {
    if (operation.valorCentavos > rule.limiteOperacaoCentavos) {
      reasons.push({ regraId: rule.id, escopo: rule.escopo, alvoId: rule.alvoId, tipoLimite: "OPERACAO", limiteCentavos: rule.limiteOperacaoCentavos, valorAvaliadoCentavos: operation.valorCentavos });
    }

  }
  return { exigeAprovacao: reasons.length > 0, motivos: reasons };
}

module.exports = { TYPES, SCOPES, ruleKey, normalizePolicy, applicableRules, evaluatePolicy };
