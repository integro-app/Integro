// Planejador de implantação: inclui apenas exports existentes em southamerica-east1,
// não cria novos endpoints/IAM e não apaga Cloud Functions. Sem escrita remota.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const obrigatorios = [
  "provisionarUsuario","solicitarCadastroDuplicadoV27","decidirCadastroDuplicadoV27",
  "iniciarSessaoV27","validarSessaoV27","encerrarSessaoV27",
  "registrarVendaOperacional","registrarPagamentoOperacional","registrarNaoPagamentoOperacional",
  "corrigirBaixaCobrancaOperacional","decidirVendaComSaldoV27",
  "transferirResponsabilidadeV27","decidirTransferenciaClienteV27",
  "registrarPagamentoFinanceiroEmpresarial","solicitarAtribuicaoFinanceiraV27","solicitarAlteracaoFinanceiraV27",
  "decidirSolicitacaoFinanceiraV27","estornarPagamentoFinanceiroEmpresarialV27",
  "salvarConfiguracoesEmpresaV27","atualizarEstadoMensagensChatV27","excluirMensagemChatV27",
  "abrirCaixaOperacional","tratarDivergenciaCaixaOperacional","conferirCaixaOperacional",
  "fecharCaixaOperacional","reabrirCaixaOperacional","consultarDatasCaixaEquipe"
];
const opcionais = [
  "registrarFalhaLoginV27","redefinirSenhaUsuarioV27","desbloquearUsuarioV27",
  "bloquearUsuarioV27","invalidarSessoesUsuarioV27","operarClienteV27",
  "emitirNotificacaoLeadV27","processarLembretesRecuperacaoCreditoV27",
  "processarLembretesFinanceirosEmpresariais","limparNotificacoesLixeiraV27"
];
export function prepararTargets(payload) {
  if (payload?.status !== "success" || !Array.isArray(payload.result))
    throw new Error("A listagem autenticada dos endpoints não foi confirmada.");
  const existentes = new Set(payload.result.filter(e=>e?.region==="southamerica-east1" && typeof e?.id==="string").map(e=>e.id));
  const ausentes = obrigatorios.filter(id=>!existentes.has(id));
  if(ausentes.length)throw new Error("Endpoints obrigatórios não encontrados; release interrompido: "+ausentes.join(", "));
  const lista=[...obrigatorios,...opcionais.filter(id=>existentes.has(id))];
  return Array.from({length:Math.ceil(lista.length/5)},(_,i)=>lista.slice(i*5,i*5+5).map(id=>"functions:"+id).join(","));
}
export const endpointsObrigatorios = Object.freeze([...obrigatorios]);
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const payload=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
  console.log(prepararTargets(payload).join("\n"));
}
