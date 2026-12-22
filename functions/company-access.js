'use strict';
const core = require('./financial-core');
function empresaLiberada(empresa = {}, agora = Date.now()) {
  if (empresa.acessoLiberado === false || empresa.ativo === false || ['BLOQUEADO','INATIVO','SUSPENSO'].includes(core.normalizarStatus(empresa.status || empresa.situacao))) return false;
  const bloqueio = empresa.bloqueioAssinaturaEm;
  if (bloqueio && (bloqueio.toMillis ? bloqueio.toMillis() : Date.parse(bloqueio)) <= agora) return false;
  if (empresa.testeAtivo === true && empresa.dataFimTeste) {
    const fim = empresa.dataFimTeste.toMillis ? empresa.dataFimTeste.toMillis() : Date.parse(empresa.dataFimTeste);
    if (!Number.isFinite(fim) || fim <= agora) return false;
  }
  return true;
}
async function exigirEmpresaOperacional({ db, functions, usuario, tenantId }) {
  const perfil = core.normalizarStatus(usuario?.tipoUsuario);
  // M02: apenas o proprietário global pode atravessar tenants por comando administrativo.
  // Funcionários internos da ÍNTEGRO não são usuários operacionais dos clientes.
  if (perfil === 'MASTER_GLOBAL') return;
  if (perfil === 'USUARIO_INTEGRO') {
    throw new functions.https.HttpsError('permission-denied',
      'Funcionário da plataforma não possui acesso operacional direto aos dados do cliente.');
  }
  const deny = () => { throw new functions.https.HttpsError('permission-denied', 'Empresa bloqueada ou período de teste expirado.'); };
  if (usuario.empresaBloqueada === true || usuario.acessoEmpresaLiberado === false || ['BLOQUEADO','INATIVO','SUSPENSO'].includes(core.normalizarStatus(usuario.clientePlataformaStatus || usuario.empresaStatus))) deny();
  const empresaUsuario = String(usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId || '').trim();
  const empresaOperacao = String(tenantId || '').trim();
  if (!empresaUsuario || empresaOperacao !== empresaUsuario || empresaOperacao.includes('/')) {
    throw new functions.https.HttpsError('permission-denied', 'Empresa da operação não corresponde ao usuário.');
  }
  // Os cadastros existentes também usam clientes_plataforma. Uma cópia ativa
  // não pode ocultar um bloqueio registrado na outra coleção.
  const empresas = await Promise.all(['clientes_integro', 'clientes_plataforma']
    .map(colecao => db.collection(colecao).doc(empresaOperacao).get()));
  // Preserva tenants legados sem documento, mas nunca ignora falhas de leitura.
  if (empresas.some(snap => snap.exists && !empresaLiberada(snap.data()))) deny();
}
// O prazo do teste limita a sessão operacional, sem mudar a política da
// assinatura comercial (que possui tela e permissões próprias).
async function prazoTesteEmpresaSessao({ db, functions, usuario, reader = { get: ref => ref.get() }, agora = Date.now() }) {
  const papel = core.normalizarStatus(usuario?.tipoUsuario);
  if (papel === 'MASTER_GLOBAL' || papel === 'USUARIO_INTEGRO') return Infinity;
  const tenantId = String(usuario?.clientePlataformaId || usuario?.tenantId || usuario?.empresaId || '').trim();
  const negar = () => { throw new functions.https.HttpsError('permission-denied', 'Empresa bloqueada ou período de teste expirado.', { code: 'SESSION_INVALID' }); };
  if (!tenantId || tenantId.includes('/')) negar();
  const documentos = await Promise.all(['clientes_integro', 'clientes_plataforma']
    .map(colecao => reader.get(db.collection(colecao).doc(tenantId))));
  let prazo = Infinity;
  for (const doc of documentos) {
    if (!doc.exists) continue; // tenants legados sem ficha permanecem compatíveis
    const empresa = doc.data() || {};
    if (empresa.acessoLiberado === false || empresa.ativo === false ||
        ['BLOQUEADO', 'INATIVO', 'SUSPENSO'].includes(core.normalizarStatus(empresa.status || empresa.situacao))) negar();
    if (empresa.testeAtivo !== true) continue;
    // Quando há as duas representações, a mais restritiva prevalece.
    const fins = [empresa.dataFimTeste, empresa.dataFimTesteEm].filter(x => x !== null && x !== undefined && x !== '');
    for (const fim of fins) {
      const limite = typeof fim?.toMillis === 'function' ? fim.toMillis() : Date.parse(fim);
      if (!Number.isFinite(limite) || limite <= agora) negar();
      prazo = Math.min(prazo, limite);
    }
  }
  return prazo;
}
module.exports = { empresaLiberada, exigirEmpresaOperacional, prazoTesteEmpresaSessao };
