const test = require("node:test");
const assert = require("node:assert/strict");
const { prepararCicloSemanal } = require("../functions/saas-billing-cycle");
const inicio = "2026-12-13T03:00:00.000Z";
const vendedor = (authUid, tenantId = "a") => ({ authUid, tenantId });

test("M21: congela 7 dias e cobra em centavos sem duplicar vendedor nem cobrar cargos extras", () => {
  const vendedores = [vendedor("v2"), vendedor("v1"), vendedor("v2")];
  const ciclo = prepararCicloSemanal({ tenantId: "a", inicio, vendedores });
  vendedores.push(vendedor("v3"));
  assert.deepEqual(ciclo.vendedoresAuthUid, ["v1", "v2"]);
  assert.ok(Object.isFrozen(ciclo.vendedoresAuthUid));
  assert.equal(ciclo.totalCentavos, 18970);
  assert.equal(ciclo.fimExclusivo, "2026-12-20T03:00:00.000Z");
  assert.equal(prepararCicloSemanal({ tenantId: "a", inicio, vendedores: [] }).totalCentavos, 4990);
});

test("M21: identifica o ciclo pela empresa e data, não pelo total ou pela ordem dos vendedores", () => {
  const a = prepararCicloSemanal({ tenantId: "a", inicio, vendedores: [vendedor("v2"), vendedor("v1")] });
  const b = prepararCicloSemanal({ tenantId: "a", inicio, vendedores: [vendedor("v1"), vendedor("v2")] });
  const outro = prepararCicloSemanal({ tenantId: "b", inicio, vendedores: [vendedor("v1", "b")] });
  assert.deepEqual(a, b);
  assert.notEqual(a.cicloId, outro.cicloId);
  assert.notEqual(a.cicloId, prepararCicloSemanal({ tenantId: "a", inicio: a.fimExclusivo, vendedores: [] }).cicloId);
});

test("M21: rejeita vendedor de outra empresa, calendário ambíguo e preços inválidos", () => {
  const arg = { tenantId: "a", inicio, vendedores: [vendedor("v1")] };
  assert.throws(() => prepararCicloSemanal({ ...arg, vendedores: [vendedor("v1", "b")] }), /fora da empresa/);
  assert.throws(() => prepararCicloSemanal({ ...arg, inicio: "2026-12-13" }), /ISO UTC/);
  assert.throws(() => prepararCicloSemanal({ ...arg, tabela: { baseCentavos: 1.1, vendedorCentavos: 100 } }), /centavos/);
  assert.throws(() => prepararCicloSemanal({ ...arg, tabela: { baseCentavos: Number.MAX_SAFE_INTEGER, vendedorCentavos: 100 } }), /Total/);
  assert.equal(prepararCicloSemanal({ ...arg, tabela: { baseCentavos: 300, vendedorCentavos: 100 } }).totalCentavos, 400);
});
