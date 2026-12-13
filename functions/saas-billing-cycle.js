"use strict";

const { createHash } = require("node:crypto");
const DIAS_CICLO = 7;
const MS_DIA = 86400000;
// Valores da proposta registrada no M21, para simulação. Este código não cobra.
const TABELA_PROPOSTA = Object.freeze({ baseCentavos: 4990, vendedorCentavos: 6990 });

function identificador(value, name) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.includes("/")) {
    throw new TypeError(name + " inválido.");
  }
  return value;
}
function centavos(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(name + " em centavos inválido.");
  return value;
}

// O serviço de cobrança futuro deve determinar os vendedores habilitados no início
// do ciclo e persistir este snapshot apenas uma vez. Nunca recebe números do cliente.
function prepararCicloSemanal({ tenantId, inicio, vendedores, tabela = TABELA_PROPOSTA } = {}) {
  const tenant = identificador(tenantId, "Empresa");
  const startMs = typeof inicio === "string" ? Date.parse(inicio) : NaN;
  if (!Number.isFinite(startMs) || new Date(startMs).toISOString() !== inicio) {
    throw new TypeError("O início precisa ser um instante ISO UTC canônico.");
  }
  if (!Array.isArray(vendedores)) throw new TypeError("Informe o snapshot de vendedores.");
  const uids = [...new Set(vendedores.map(v => {
    if (v?.tenantId !== tenant) throw new TypeError("Vendedor fora da empresa.");
    return identificador(v.authUid, "Vendedor");
  }))].sort();
  const base = centavos(tabela.baseCentavos, "Base");
  const unitario = centavos(tabela.vendedorCentavos, "Vendedor");
  const total = centavos(base + unitario * uids.length, "Total");
  const cycleId = createHash("sha256").update(JSON.stringify([tenant, inicio])).digest("hex");
  return Object.freeze({
    cicloId: cycleId, tenantId: tenant, inicio,
    fimExclusivo: new Date(startMs + DIAS_CICLO * MS_DIA).toISOString(),
    quantidadeVendedores: uids.length, vendedoresAuthUid: Object.freeze(uids),
    baseCentavos: base, vendedorCentavos: unitario, totalCentavos: total
  });
}

module.exports = { prepararCicloSemanal };
