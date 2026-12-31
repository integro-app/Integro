(function (root, factory) {
  "use strict";
  const api = factory(root || {});
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.IntegroVendedorFechamentoCaixa = api;
    if (root.document) api.install();
  }
})(typeof window !== "undefined" ? window : globalThis, function (global) {
  "use strict";

  let instalado = false;
  let fechamentoEmAndamento = false;
  let preparandoFechamento = false;
  let acessoEmVerificacao = false;
  let observer = null;
  let limparViewportDialogo = null;

  const texto = valor => String(valor ?? "").trim();
  const normalizar = valor => texto(valor)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, "_");
  const escaparHtml = valor => texto(valor).replace(/[&<>"\']/g, caractere =>
    ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[caractere]);
  const inteiro = valor => {
    const numero = Number(valor);
    return Number.isFinite(numero) ? Math.round(numero) : 0;
  };

  function centavosInformados(valor) {
    if (typeof valor === "number" && Number.isFinite(valor)) return Math.round(valor * 100);
    let bruto = texto(valor).replace(/R\$/gi, "").replace(/\s+/g, "");
    if (!bruto) return null;
    const negativo = bruto.startsWith("-");
    bruto = bruto.replace(/^-/, "");
    if (!/^\d[\d.,]*$/.test(bruto)) return null;
    if (bruto.includes(",")) bruto = bruto.replace(/\./g, "").replace(",", ".");
    else {
      const partes = bruto.split(".");
      if (partes.length > 2) bruto = partes.join("");
      else if (partes.length === 2 && partes[1].length > 2) bruto = partes.join("");
    }
    const numero = Number(bruto);
    if (!Number.isFinite(numero)) return null;
    return Math.round((negativo ? -numero : numero) * 100);
  }

  function moedaCentavos(centavos) {
    return (inteiro(centavos) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function conferenciaValor(valorDigitado, valorEsperadoCentavos) {
    const informadoCentavos = centavosInformados(valorDigitado);
    if (informadoCentavos === null) return { valido: false, confere: false, informadoCentavos: null, diferencaCentavos: null };
    const esperado = inteiro(valorEsperadoCentavos);
    return {
      valido: true,
      confere: informadoCentavos === esperado,
      informadoCentavos,
      diferencaCentavos: informadoCentavos - esperado
    };
  }

  function dataRegistro(registro = {}) {
    const valor = registro.dataOperacional || registro.dataVenda || registro.data || registro.dataCaixa || registro.criadoEmTexto || registro.criadoEm;
    if (valor?.toDate) {
      try { return valor.toDate().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); } catch (_) {}
    }
    if (valor instanceof Date) return valor.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    return texto(valor).slice(0, 10);
  }

  function valorVendaCentavos(venda = {}) {
    if (Number.isInteger(venda.valorEmprestadoCentavos)) return venda.valorEmprestadoCentavos;
    if (Number.isInteger(venda.valorVendaCentavos)) return venda.valorVendaCentavos;
    if (Number.isInteger(venda.valorCentavos)) return venda.valorCentavos;
    for (const campo of ["valorEmprestado", "valorVenda", "valor", "valorLiberado"]) {
      const n = Number(venda[campo]);
      if (Number.isFinite(n)) return Math.round(n * 100);
    }
    return 0;
  }

  function vendaRenovacao(venda = {}) {
    const tipo = normalizar(venda.tipoVenda || venda.modalidadeVenda || venda.tipo || venda.origemVenda || "NOVA");
    return tipo.includes("RENOV");
  }

  function resumirVendas({ vendas = [], caixa = {}, usuario = {}, totalVendasCentavos = null } = {}) {
    const caixaId = texto(caixa.id || caixa.caixaId || caixa.docId);
    const dia = texto(caixa.dataOperacional || caixa.dataCaixa || caixa.dataAbertura).slice(0, 10);
    const tenant = texto(caixa.clientePlataformaId || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
    const ids = new Set([
      usuario.id, usuario.usuarioId, usuario.vendedorId, usuario.uid, usuario.authUid, usuario.email,
      caixa.vendedorId, caixa.vendedorUid, caixa.vendedorAuthUid
    ].filter(Boolean).map(String));
    const validas = vendas.filter(venda => {
      if (!venda || venda.excluido === true) return false;
      const status = normalizar(venda.statusVenda || venda.status);
      if (["CANCELADO", "CANCELADA", "EXCLUIDO", "EXCLUIDA"].includes(status)) return false;
      const tenantVenda = texto(venda.clientePlataformaId || venda.tenantId || venda.empresaId);
      if (tenant && tenantVenda && tenant !== tenantVenda) return false;
      const vinculos = [venda.vendedorId, venda.vendedorUid, venda.vendedorAuthUid, venda.usuarioId].filter(Boolean).map(String);
      if (vinculos.length && !vinculos.some(id => ids.has(id))) return false;
      const vendaCaixaId = texto(venda.caixaId || venda.caixaAtualId || venda.idCaixa);
      if (caixaId && vendaCaixaId) return caixaId === vendaCaixaId;
      return !dia || dataRegistro(venda) === dia;
    });
    let renovacoesCentavos = validas.filter(vendaRenovacao).reduce((soma, venda) => soma + valorVendaCentavos(venda), 0);
    let novasCentavos = validas.filter(venda => !vendaRenovacao(venda)).reduce((soma, venda) => soma + valorVendaCentavos(venda), 0);
    if (Number.isInteger(totalVendasCentavos)) {
      const totalOficial = Math.max(0, inteiro(totalVendasCentavos));
      renovacoesCentavos = Math.min(Math.max(0, renovacoesCentavos), totalOficial);
      novasCentavos = Math.max(0, totalOficial - renovacoesCentavos);
    }
    return { novasCentavos, renovacoesCentavos, quantidade: validas.length };
  }

  function usuarioAtual() {
    return global.State?.getUsuario?.() || global.usuarioLogado || global.usuarioAtual || {};
  }

  function perfilUsuario(usuario = usuarioAtual()) {
    const acesso = global.IntegroAcesso?.acessoUsuario?.(usuario || {});
    return normalizar(acesso?.perfil || usuario.cargoChave || usuario.tipoUsuario || usuario.perfil || usuario.cargoNome || usuario.cargo);
  }

  function ehVendedor(usuario = usuarioAtual()) {
    return perfilUsuario(usuario) === "VENDEDOR";
  }

  function tenantUsuario(usuario = usuarioAtual()) {
    return texto(global.State?.getTenantId?.() || usuario.clientePlataformaId || usuario.tenantId || usuario.empresaId);
  }

  function idsDoUsuario(usuario = usuarioAtual()) {
    return new Set([
      usuario.id, usuario.usuarioId, usuario.vendedorId, usuario.uid, usuario.authUid,
      global.firebase?.auth?.()?.currentUser?.uid, usuario.email
    ].filter(Boolean).map(String));
  }

  function caixaAbertoLocal(usuario = usuarioAtual()) {
    if (typeof global.obterCaixaAbertoVendedor === "function") {
      const direto = global.obterCaixaAbertoVendedor();
      // O unificado verifica tenant, vendedor e caixa da sessão. Se ele
      // rejeitou o caixa, não escolha outro a partir de cache legado.
      return direto && ["ABERTO", "REABERTO"].includes(normalizar(direto.status)) ? direto : null;
    }
    const ids = idsDoUsuario(usuario);
    const tenant = tenantUsuario(usuario);
    const caixas = global.State?.getCaixas?.() || global.caixasCache || [];
    return caixas.find(caixa => {
      if (!["ABERTO", "REABERTO"].includes(normalizar(caixa?.status))) return false;
      const tenantCaixa = texto(caixa.clientePlataformaId || caixa.tenantId || caixa.empresaId);
      if (tenant && tenantCaixa && tenant !== tenantCaixa) return false;
      return [caixa.vendedorId, caixa.vendedorUid, caixa.vendedorAuthUid, caixa.usuarioId].filter(Boolean).some(id => ids.has(String(id)));
    }) || null;
  }

  function dataCaixa(caixa = caixaAbertoLocal()) {
    return texto(caixa?.dataOperacional || caixa?.dataCaixa || caixa?.dataAbertura || caixa?.data).slice(0, 10);
  }

  function cobrancasPendentesHoje() {
    const usuario = usuarioAtual();
    const caixa = caixaAbertoLocal(usuario);
    const operacao = global.IntegroVendedorOperacao;
    if (!caixa || !operacao?.montarCarteira) return 0;
    try {
      const carteira = operacao.montarCarteira({
        clientes: global.State?.getClientes?.() || global.clientesCache || [],
        vendas: global.State?.getVendas?.() || global.vendasCache || [],
        parcelas: global.State?.getParcelas?.() || global.parcelasCache || [],
        pagamentosHoje: global.State?.getPagamentos?.() || global.pagamentosHojeCache || [],
        historico: global.State?.getHistoricoCobrancas?.() || global.historicoCobrancasCache || [],
        usuario,
        caixaId: texto(caixa.id || caixa.caixaId),
        hoje: dataCaixa(caixa)
      });
      return carteira.filter(item => item?.pendenteHoje).length;
    } catch (erro) {
      console.warn("[ÍNTEGRO] Não foi possível contar pendências para fechamento.", erro);
      return 0;
    }
  }

  function operacoesAindaSincronizando() {
    try {
      const diagnostico = global.IntegroVendedorAsync?.diagnostico?.();
      return (diagnostico?.pendentes || []).filter(item => ["QUEUED", "PROCESSING"].includes(normalizar(item.status))).length;
    } catch (_) { return 0; }
  }

  function notificar(mensagem) {
    if (global.UIHelpers?.alerta) return global.UIHelpers.alerta(mensagem);
    if (typeof global.notificarIntegro === "function") return global.notificarIntegro(mensagem);
    global.alert?.(mensagem);
  }

  function garantirEstilos() {
    if (!global.document || document.getElementById("integroVendedorFechamentoStyles")) return;
    const style = document.createElement("style");
    style.id = "integroVendedorFechamentoStyles";
    style.textContent = `
      .integro-fechamento-dialog{width:min(760px,calc(100vw - 24px));max-height:calc(100vh - 24px);border:0;border-radius:24px;padding:0;overflow:auto;color:#0f172a;box-shadow:0 28px 80px rgba(15,23,42,.28)}
      .integro-fechamento-dialog::backdrop{background:rgba(15,23,42,.64);backdrop-filter:blur(3px)}
      .integro-fechamento-head{padding:22px 22px 10px;display:flex;gap:14px;align-items:flex-start;justify-content:space-between}.integro-fechamento-head h2{margin:0;font-size:24px}.integro-fechamento-head p{margin:6px 0 0;color:#64748b;line-height:1.45}.integro-fechamento-close{border:0;background:#f1f5f9;border-radius:12px;width:42px;height:42px;font-size:24px;cursor:pointer}
      .integro-fechamento-body{padding:12px 22px 22px}.integro-fechamento-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.integro-fechamento-card{border:1px solid #e2e8f0;border-radius:16px;padding:14px;background:#fff}.integro-fechamento-card.destaque{grid-column:1/-1;background:#fff7ed;border-color:#fed7aa}.integro-fechamento-card small{display:block;color:#64748b;font-weight:700;margin-bottom:5px}.integro-fechamento-card strong{font-size:21px}
      /* Demonstrativo do caixa: uma única conta, sem cards monetários repetidos. */
      .integro-fechamento-demonstrativo{border:1px solid #dae3ee;border-radius:14px;background:#fff;overflow:hidden;color:#172b46;min-width:0}
      .integro-fechamento-lancamentos{margin:0;padding:4px 14px 0}
      .integro-fechamento-linha,.integro-fechamento-resultado{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:center;gap:12px;min-width:0}
      .integro-fechamento-linha{padding:9px 0;border-bottom:1px solid #e8edf3;font-size:14px;line-height:1.4}
      .integro-fechamento-linha dt,.integro-fechamento-resultado dt{display:flex;align-items:center;gap:9px;min-width:0;font-weight:600;text-transform:none}
      .integro-fechamento-linha dd,.integro-fechamento-resultado dd{margin:0;text-align:right;min-width:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;line-height:1.3;font-weight:650}
      .integro-fechamento-operador{display:grid;place-items:center;width:24px;height:24px;flex:0 0 24px;border-radius:7px;background:#eef3f9;color:#34597e;font-weight:750;font-size:15px}
      .integro-fechamento-linha[data-operador="+"] .integro-fechamento-operador{background:#e8f5ee;color:#24754b}
      .integro-fechamento-linha[data-operador="−"] .integro-fechamento-operador{background:#f9eaeb;color:#ab3d46}
      .integro-fechamento-linha[data-operador="+"] dd{color:#236b47}
      .integro-fechamento-linha[data-operador="−"] dd{color:#9d3945}
      .integro-fechamento-linha small,.integro-fechamento-resultado small,.integro-fechamento-carteira small{display:block;font-size:11px;line-height:1.35;font-weight:400;margin-top:3px;text-transform:none}
      .integro-fechamento-linha small,.integro-fechamento-carteira small{color:#63758b}
      .integro-fechamento-resultado{margin:0 -14px;background:linear-gradient(115deg,#0a2342,#17466f);color:#fff;padding:13px 14px;font-size:16px}
      .integro-fechamento-resultado dt{color:#fff}
      .integro-fechamento-resultado small{color:#cbd8eb}
      .integro-fechamento-resultado dd{color:#fff;font-size:clamp(20px,3vw,30px);letter-spacing:-.5px}
      .integro-fechamento-resultado .integro-fechamento-operador{background:rgba(255,255,255,.15);color:#fff}
      .integro-fechamento-demonstrativo-nota{padding:8px 14px;margin:0;color:#52677e;font-size:12px;line-height:1.45}
      .integro-fechamento-carteira{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);gap:10px;align-items:center;border-left:3px solid #b2873e;padding:11px 12px;margin-top:10px;background:#faf6ed;border-radius:9px;color:#705222;font-weight:650;font-size:13px}
      .integro-fechamento-carteira strong{font-size:17px;font-variant-numeric:tabular-nums;text-align:right;overflow-wrap:anywhere;line-height:1.35}
      @media(max-width:390px){.integro-fechamento-lancamentos{padding-inline:10px}.integro-fechamento-linha,.integro-fechamento-resultado{gap:7px}.integro-fechamento-linha{font-size:13px}.integro-fechamento-linha dt,.integro-fechamento-resultado dt{gap:6px}.integro-fechamento-operador{width:20px;height:20px;flex-basis:20px}.integro-fechamento-resultado{margin-inline:-10px;padding-inline:10px}.integro-fechamento-resultado dd{font-size:20px}}
      .integro-fechamento-visitas{margin-top:16px}.integro-fechamento-visitas h3{font-size:15px;color:#0f2743;margin:0 0 9px;font-weight:800}.integro-fechamento-visitas .integro-fechamento-card{background:#f8fafc}
      .integro-fechamento-aviso{margin-top:14px;padding:12px 14px;border:1px solid #fed7aa;border-radius:13px;background:#fff7ed;color:#9a3412;line-height:1.5;font-size:13px}.integro-fechamento-aviso strong{display:block;font-weight:800;margin-bottom:3px}.integro-fechamento-aviso.liberado{border-color:#bbf7d0;background:#f0fdf4;color:#166534}
      .integro-fechamento-conferencia{margin-top:18px;padding:16px;border-radius:18px;background:#f8fafc;border:1px solid #e2e8f0}.integro-fechamento-conferencia label{display:block;font-weight:800;margin-bottom:8px}.integro-fechamento-conferencia input{width:100%;height:52px;border:1px solid #cbd5e1;border-radius:14px;padding:0 14px;font-size:20px;font-weight:800;outline:none}.integro-fechamento-conferencia input:focus{border-color:#f97316;box-shadow:0 0 0 3px rgba(249,115,22,.12)}.integro-fechamento-validacao{min-height:22px;margin-top:9px;font-weight:700;font-size:13px}.integro-fechamento-validacao.ok{color:#15803d}.integro-fechamento-validacao.erro{color:#b91c1c}
      .integro-fechamento-actions{display:flex;justify-content:flex-end;gap:10px;padding:0 22px 22px}.integro-fechamento-actions button{min-height:46px;padding:0 18px;border-radius:14px;border:0;font-weight:800;cursor:pointer}.integro-fechamento-actions .secundario{background:#f1f5f9;color:#0f172a}.integro-fechamento-actions .primario{background:#f97316;color:#fff}.integro-fechamento-actions button:disabled{opacity:.45;cursor:not-allowed}
      .integro-encerramento{padding:30px 24px 26px;text-align:center}.integro-encerramento .spinner{width:48px;height:48px;margin:0 auto 18px;border:4px solid #e2e8f0;border-top-color:#f97316;border-radius:50%;animation:integroFechamentoSpin .8s linear infinite}.integro-encerramento h2{margin:0 0 7px}.integro-encerramento>p{margin:0 0 20px;color:#64748b}.integro-encerramento-etapas{display:grid;gap:9px;text-align:left}.integro-encerramento-etapa{padding:12px 14px;border:1px solid #e2e8f0;border-radius:14px;color:#64748b;font-weight:700}.integro-encerramento-etapa.processando{border-color:#fdba74;background:#fff7ed;color:#9a3412}.integro-encerramento-etapa.ok{border-color:#bbf7d0;background:#f0fdf4;color:#166534}.integro-encerramento-etapa.erro{border-color:#fecaca;background:#fef2f2;color:#991b1b}.integro-encerramento-erro{margin-top:16px;padding:14px;border-radius:14px;background:#fef2f2;color:#991b1b;text-align:left}
      @keyframes integroFechamentoSpin{to{transform:rotate(360deg)}}
      @media(max-width:760px){
        body:has(#integroVendedorFechamentoDialog[open]){overflow:hidden!important;overscroll-behavior:none}
        #integroVendedorFechamentoDialog[open]{position:fixed;inset:var(--integro-fechamento-topo,0px) 0 auto;margin:0;width:100%;max-width:100%;height:100vh;height:var(--integro-fechamento-altura,100dvh);max-height:100vh;max-height:var(--integro-fechamento-altura,100dvh);border-radius:0;display:grid;grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden;box-sizing:border-box;background:#fff;overscroll-behavior:none}
        #integroVendedorFechamentoDialog .integro-fechamento-head{padding:calc(14px + env(safe-area-inset-top,0px)) 16px 12px;border-bottom:1px solid #e2e8f0;background:#fff;gap:10px}
        #integroVendedorFechamentoDialog .integro-fechamento-head h2{font-size:20px;line-height:1.25}
        #integroVendedorFechamentoDialog .integro-fechamento-head p{font-size:13px;line-height:1.4;margin-top:5px}
        #integroVendedorFechamentoDialog .integro-fechamento-close{flex:0 0 44px;width:44px;height:44px}
        #integroVendedorFechamentoDialog .integro-fechamento-body{min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:14px 16px 18px}
        #integroVendedorFechamentoDialog .integro-fechamento-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        #integroVendedorFechamentoDialog .integro-fechamento-card{min-width:0;padding:11px 12px;border-radius:12px}
        #integroVendedorFechamentoDialog .integro-fechamento-card.destaque{grid-column:1/-1}
        #integroVendedorFechamentoDialog .integro-fechamento-card small{font-size:12px;margin-bottom:4px}
        #integroVendedorFechamentoDialog .integro-fechamento-card strong{font-size:17px;overflow-wrap:anywhere}
        #integroVendedorFechamentoDialog .integro-fechamento-card.destaque strong{font-size:24px}
        #integroVendedorFechamentoDialog .integro-fechamento-conferencia{margin-top:14px;padding:12px;border-radius:12px}
        #integroVendedorFechamentoDialog .integro-fechamento-conferencia label{font-size:14px;line-height:1.4}
        #integroVendedorFechamentoDialog .integro-fechamento-conferencia input{height:48px;box-sizing:border-box;font-size:18px}
        #integroVendedorFechamentoDialog .integro-fechamento-actions{position:static;display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:8px;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));border-top:1px solid #e2e8f0;background:#fff}
        #integroVendedorFechamentoDialog .integro-fechamento-actions button{width:100%;min-width:0;min-height:48px;height:auto;padding:10px 8px;font-size:13px;line-height:1.3;border-radius:12px}
        #integroVendedorFechamentoDialog .integro-encerramento{grid-row:1/-1;min-height:0;overflow-y:auto;padding:calc(24px + env(safe-area-inset-top,0px)) 16px calc(24px + env(safe-area-inset-bottom,0px))}
      }
    `;
    document.head.appendChild(style);
  }

  function acompanharViewportDialogo(dialog) {
    const viewport = global.visualViewport;
    if (!viewport) return;
    const ajustar = () => {
      dialog.style.setProperty("--integro-fechamento-altura", `${viewport.height}px`);
      dialog.style.setProperty("--integro-fechamento-topo", `${viewport.offsetTop}px`);
    };
    viewport.addEventListener("resize", ajustar);
    viewport.addEventListener("scroll", ajustar);
    ajustar();
    limparViewportDialogo = () => {
      viewport.removeEventListener("resize", ajustar);
      viewport.removeEventListener("scroll", ajustar);
    };
  }

  function removerDialogo() {
    limparViewportDialogo?.();
    limparViewportDialogo = null;
    const atual = global.document?.getElementById("integroVendedorFechamentoDialog");
    if (!atual) return;
    try { atual.close?.(); } catch (_) {}
    atual.remove();
  }

  function htmlCarregamentoPainel() {
    return `<div class="integro-fechamento-painel-carregando" role="status" aria-live="polite">
      <div class="integro-fechamento-head"><div><h2>Conferência do caixa</h2><p>Resumo do caixa aberto. Atualizando valores oficiais…</p></div></div>
      <div class="integro-fechamento-body">
        ${htmlMovimentacoesCaixa()}
        <p class="integro-fechamento-painel-info">A consulta não fecha o caixa. Você pode voltar para Cobranças ou Vendas a qualquer momento.</p>
      </div>
    </div>`;
  }

  function exibirErroNoPainel(painel, mensagem) {
    painel.innerHTML = '<div class="integro-fechamento-head"><div><h2>Conferência indisponível</h2><p>Não foi possível consultar o caixa no servidor.</p></div></div><div class="integro-fechamento-body"><p class="integro-fechamento-erro-painel" role="alert"></p><button class="integro-fechamento-tentar-novamente" type="button">Tentar novamente</button></div>';
    painel.querySelector(".integro-fechamento-erro-painel").textContent = mensagem;
    painel.querySelector(".integro-fechamento-tentar-novamente")?.addEventListener("click", () => abrirResumoFechamento({ inline: true }));
  }

  function criarDialogo(conteudo = "") {
    removerDialogo();
    garantirEstilos();
    const dialog = document.createElement("dialog");
    dialog.id = "integroVendedorFechamentoDialog";
    dialog.className = "integro-fechamento-dialog";
    dialog.innerHTML = conteudo;
    dialog.addEventListener("cancel", evento => {
      if (fechamentoEmAndamento) evento.preventDefault();
      else removerDialogo();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    acompanharViewportDialogo(dialog);
    return dialog;
  }

  async function sincronizarAntesDoFechamento(caixa) {
    const caixaId = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    // Dashboard e fechamento compartilham esta sincronização. Executá-la
    // duas vezes atrasava a confirmação e duplicava leituras do mesmo caixa.
    if (typeof global.sincronizarMovimentosDashboardVendedor === "function") {
      await global.sincronizarMovimentosDashboardVendedor(true);
    } else if (caixaId && global.IntegroPerfisUnificados?.carregarMovimentacoesVendedor) {
      await global.IntegroPerfisUnificados.carregarMovimentacoesVendedor(caixaId);
    }
  }

  async function prepararSnapshot(caixa) {
    const caixaId = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    if (!caixaId) throw new Error("Caixa aberto não encontrado.");
    if (!global.IntegroCaixa?.prepararSnapshotFechamentoCaixa) throw new Error("Núcleo de fechamento indisponível. Atualize a página e tente novamente.");
    return global.IntegroCaixa.prepararSnapshotFechamentoCaixa({
      caixaId,
      clientePlataformaId: tenantUsuario(),
      ignorarPendencias: false
    });
  }

  // M22: um único resumo de conferência oficial é reaproveitado pelo Dashboard
  // e pelo fechamento. Nenhum valor financeiro é estimado no cliente.
  const caixaCompartilhado = {
    chave: "", caixaId: "", snapshot: null, confirmadoEm: 0,
    invalidado: false, revisao: 0, carregando: null, ultimaConsulta: 0,
    proximaConsulta: null, observador: null, observadorChave: "",
    errosConsecutivos: 0, assinaturaDocumento: ""
  };

  function chaveCaixaCompartilhado(caixa = caixaAbertoLocal()) {
    const usuario = usuarioAtual();
    const tenant = tenantUsuario(usuario);
    const uid = texto(global.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    const caixaId = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    const sessao = texto(global.IntegroV27Session?.sessionId?.());
    return ehVendedor(usuario) && tenant && uid && caixaId ? JSON.stringify([tenant, uid, caixaId, sessao]) : "";
  }

  function limparCaixaCompartilhado() {
    if (caixaCompartilhado.proximaConsulta) clearTimeout(caixaCompartilhado.proximaConsulta);
    try { caixaCompartilhado.observador?.(); } catch (_) {}
    Object.assign(caixaCompartilhado, {
      chave: "", caixaId: "", snapshot: null, confirmadoEm: 0,
      invalidado: false, revisao: caixaCompartilhado.revisao + 1,
      carregando: null, ultimaConsulta: 0, proximaConsulta: null,
      observador: null, observadorChave: "", errosConsecutivos: 0, assinaturaDocumento: ""
    });
  }

  function garantirEscopoCaixaCompartilhado(caixa) {
    const chave = chaveCaixaCompartilhado(caixa);
    if (!chave) return "";
    if (caixaCompartilhado.chave && caixaCompartilhado.chave !== chave) limparCaixaCompartilhado();
    if (!caixaCompartilhado.chave) {
      caixaCompartilhado.chave = chave;
      caixaCompartilhado.caixaId = texto(caixa.id || caixa.caixaId || caixa.docId);
    }
    return chave;
  }

  function obterResumoCompartilhado(caixa = caixaAbertoLocal()) {
    const chave = chaveCaixaCompartilhado(caixa);
    if (!chave || caixaCompartilhado.chave !== chave || !caixaCompartilhado.snapshot) return null;
    return {
      caixaId: caixaCompartilhado.caixaId,
      snapshot: caixaCompartilhado.snapshot,
      confirmadoEm: caixaCompartilhado.confirmadoEm,
      desatualizado: caixaCompartilhado.invalidado
    };
  }

  function publicarResumoCompartilhado(caixa, snapshot, revisao = caixaCompartilhado.revisao) {
    const chave = chaveCaixaCompartilhado(caixa);
    if (!chave || chave !== caixaCompartilhado.chave) return false;
    const retornoCaixa = texto(snapshot?.caixa?.id || snapshot?.caixa?.caixaId || snapshot?.caixaId);
    if (retornoCaixa && retornoCaixa !== caixaCompartilhado.caixaId) return false;
    if (!snapshot || !Number.isSafeInteger(snapshot.caixaFinalEsperadoCentavos)) return false;
    caixaCompartilhado.snapshot = snapshot;
    caixaCompartilhado.errosConsecutivos = 0;
    caixaCompartilhado.confirmadoEm = Date.now();
    caixaCompartilhado.invalidado = caixaCompartilhado.revisao !== revisao;
    global.document?.dispatchEvent?.(new CustomEvent("integro-vendedor-caixa-resumo-atualizado", {
      detail: {
        caixaId: caixaCompartilhado.caixaId,
        confirmadoEm: caixaCompartilhado.confirmadoEm,
        desatualizado: caixaCompartilhado.invalidado
      }
    }));
    return true;
  }

  async function atualizarResumoCompartilhado({ caixa = caixaAbertoLocal(), forcar = false } = {}) {
    const chave = garantirEscopoCaixaCompartilhado(caixa);
    if (!chave) return null;
    if (caixaCompartilhado.carregando) return caixaCompartilhado.carregando;
    if (!forcar && caixaCompartilhado.snapshot && !caixaCompartilhado.invalidado &&
        Date.now() - caixaCompartilhado.confirmadoEm < 10000) return caixaCompartilhado.snapshot;
    const revisao = caixaCompartilhado.revisao;
    if (forcar && caixaCompartilhado.snapshot) caixaCompartilhado.invalidado = true;
    caixaCompartilhado.ultimaConsulta = Date.now();
    const consulta = (async () => {
      const snapshot = await prepararSnapshot(caixa);
      // Uma requisição antiga não pertence à nova sessão ou ao caixa que
      // passou a ser ativo enquanto o servidor calculava a conferência.
      if (caixaCompartilhado.chave !== chave || chaveCaixaCompartilhado(caixaAbertoLocal()) !== chave) return null;
      if (!publicarResumoCompartilhado(caixa, snapshot, revisao)) return null;
      return snapshot;
    })();
    caixaCompartilhado.carregando = consulta;
    try { return await consulta; }
    catch (erro) {
      if (caixaCompartilhado.chave === chave) {
        caixaCompartilhado.invalidado = true;
        caixaCompartilhado.errosConsecutivos += 1;
      }
      throw erro;
    }
    finally {
      if (caixaCompartilhado.chave === chave && caixaCompartilhado.carregando === consulta) {
        caixaCompartilhado.carregando = null;
        if (caixaCompartilhado.invalidado) agendarResumoCompartilhado(caixa);
      }
    }
  }

  function agendarResumoCompartilhado(caixa = caixaAbertoLocal()) {
    if (!garantirEscopoCaixaCompartilhado(caixa) || global.__integroLogoutEmAndamento) return;
    if (caixaCompartilhado.proximaConsulta) clearTimeout(caixaCompartilhado.proximaConsulta);
    // Eventos em rajada compartilham uma única consulta; não multiplicar
    // transações Firestore de conciliação a cada movimento da tela.
    const espera = caixaCompartilhado.errosConsecutivos
      ? Math.min(60000, 5000 * (2 ** Math.min(4, caixaCompartilhado.errosConsecutivos - 1)))
      : Math.max(350, 1800 - (Date.now() - caixaCompartilhado.ultimaConsulta));
    caixaCompartilhado.proximaConsulta = setTimeout(() => {
      caixaCompartilhado.proximaConsulta = null;
      atualizarResumoCompartilhado({ caixa, forcar: true }).catch(erro =>
        console.warn("[ÍNTEGRO] Resumo oficial do caixa pendente de nova sincronização.", erro?.message || erro));
    }, espera);
  }

  function invalidarResumoCompartilhado(caixa = caixaAbertoLocal()) {
    if (!garantirEscopoCaixaCompartilhado(caixa)) return;
    caixaCompartilhado.revisao += 1;
    caixaCompartilhado.invalidado = true;
    agendarResumoCompartilhado(caixa);
    global.document?.dispatchEvent?.(new CustomEvent("integro-vendedor-caixa-resumo-sincronizando", {
      detail: { caixaId: caixaCompartilhado.caixaId }
    }));
  }

  function observarCaixaCompartilhado() {
    if (!ehVendedor() || global.__integroLogoutEmAndamento) {
      limparCaixaCompartilhado();
      return;
    }
    const caixa = caixaAbertoLocal();
    const chave = garantirEscopoCaixaCompartilhado(caixa);
    if (!chave || caixaCompartilhado.observadorChave === chave) return;
    try { caixaCompartilhado.observador?.(); } catch (_) {}
    caixaCompartilhado.observador = null;
    caixaCompartilhado.observadorChave = chave;
    caixaCompartilhado.assinaturaDocumento = "";
    const db = global.db || global.firebase?.firestore?.();
    if (db?.collection) {
      try {
        caixaCompartilhado.observador = db.collection("caixas").doc(caixaCompartilhado.caixaId).onSnapshot(doc => {
          if (caixaCompartilhado.observadorChave !== chave || !doc.exists) return;
          const registro = doc.data() || {};
          if (texto(registro.clientePlataformaId || registro.tenantId || registro.empresaId) !== tenantUsuario()) return;
          const assinatura = [normalizar(registro.status), registro.saldoAtualCentavos,
            registro.atualizadoEm?.seconds, registro.fechamentoId].join("|");
          if (assinatura === caixaCompartilhado.assinaturaDocumento) return;
          const primeiraLeitura = !caixaCompartilhado.assinaturaDocumento;
          caixaCompartilhado.assinaturaDocumento = assinatura;
          // O primeiro evento do listener não deve duplicar uma conferência
          // oficial já em voo. Eventos posteriores invalidam normalmente.
          if (primeiraLeitura && caixaCompartilhado.carregando &&
              ["ABERTO", "REABERTO"].includes(normalizar(registro.status))) return;
          if (["ABERTO", "REABERTO"].includes(normalizar(registro.status))) {
            invalidarResumoCompartilhado(caixa);
          } else {
            limparCaixaCompartilhado();
          }
        }, erro => console.warn("[ÍNTEGRO] Monitoramento do caixa indisponível.", erro?.message || erro));
      } catch (erro) {
        console.warn("[ÍNTEGRO] Não foi possível monitorar o caixa.", erro?.message || erro);
      }
    }
    agendarResumoCompartilhado(caixa);
  }

  function resumoOficial(snapshot, caixa) {
    const vendas = global.State?.getVendas?.() || global.vendasCache || [];
    const divisao = resumirVendas({ vendas, caixa, usuario: usuarioAtual(), totalVendasCentavos: snapshot.totalVendasCentavos });
    return {
      caixaInicialCentavos: inteiro(snapshot.caixaInicialCentavos),
      caixaAtualCentavos: inteiro(snapshot.caixaFinalEsperadoCentavos),
      vendasNovasCentavos: Number.isSafeInteger(snapshot.totalVendasNovasCentavos) ? snapshot.totalVendasNovasCentavos : divisao.novasCentavos,
      renovacoesCentavos: Number.isSafeInteger(snapshot.totalVendasRenovadasCentavos) ? snapshot.totalVendasRenovadasCentavos : divisao.renovacoesCentavos,
      pagamentosCentavos: inteiro(snapshot.totalPagamentosCentavos),
      carteiraFinalCentavos: inteiro(snapshot.carteiraFinalCentavos),
      ingressosCentavos: inteiro(snapshot.totalIngressosCentavos),
      gastosCentavos: inteiro(snapshot.totalGastosCentavos),
      retiradasCentavos: inteiro(snapshot.totalRetiradasCentavos),
      recolhimentosCentavos: inteiro(snapshot.totalRecolhimentosCentavos)
    };
  }

  // A consulta do caixa é sempre permitida; somente a confirmação exige
  // todas as visitas com baixa e ausência de impedimentos oficiais.
  function impedimentosFechamento(snapshot = {}, operacoesPendentes = 0) {
    const pendencias = Math.max(0, inteiro(snapshot.pendenciasCobranca));
    const pagamentosPendentes = Math.max(0, inteiro(snapshot.pagamentosPendentes));
    const aprovacoesPendentes = Math.max(0, inteiro(snapshot.aprovacoesPendentes));
    const avisosCarteira = Array.isArray(snapshot.avisosCarteira)
      ? snapshot.avisosCarteira.filter(item => item?.bloqueiaFechamento !== false).length : 0;
    const inconsistencias = Array.isArray(snapshot.inconsistencias)
      ? snapshot.inconsistencias.filter(item => !["VENDA_ENCERRADA_COM_SALDO:","CLIENTE_QUITADO_COM_VENDA_ABERTA:","CLIENTE_SEM_FICHA_OPERACIONAL:"].some(prefix => String(item ?? "").startsWith(prefix))).length : 0;
    const motivos = [];
    if (pendencias) motivos.push(`${pendencias} visita(s) ainda sem baixa de Pago ou Não pagamento.`);
    if (pagamentosPendentes) motivos.push(`${pagamentosPendentes} pagamento(s) aguardando confirmação no servidor.`);
    if (aprovacoesPendentes) motivos.push(`${aprovacoesPendentes} aprovação(ões) obrigatória(s) pendente(s).`);
    if (avisosCarteira) motivos.push(`${avisosCarteira} registro(s) exigem conciliação de carteira (quitado com saldo ou cliente sem ficha vinculada). Regularize com um gestor, sem baixa fictícia.`);
    if (inconsistencias) motivos.push(`${inconsistencias} inconsistência(s) financeira(s) para regularizar.`);
    if (operacoesPendentes > 0) motivos.push("Existem baixas locais ainda sincronizando.");
    return { podeFechar: motivos.length === 0, pendencias, motivos };
  }

  // Exibição exclusivamente dos valores confirmados no snapshot. A soma
  // local serve apenas para não apresentar uma igualdade matemática falsa;
  // o resultado e as validações permanecem os oficiais do servidor.
  function htmlMovimentacoesCaixa(snapshot = null) {
    const valor = chave => Number.isSafeInteger(snapshot?.[chave]) ? snapshot[chave] : null;
    const moeda = n => Number.isSafeInteger(n) ? moedaCentavos(n) : "—";
    const retiradas = valor("totalRetiradasCentavos");
    const recolhimentos = valor("totalRecolhimentosCentavos");
    const retiros = retiradas !== null && recolhimentos !== null ? retiradas + recolhimentos : null;
    const linhas = [
      ["", "Caixa inicial", valor("caixaInicialCentavos"), "caixa"],
      ["+", "Ingressos", valor("totalIngressosCentavos"), "ingressos"],
      ["+", "Recolhido", valor("totalPagamentosCentavos"), "recebido"],
      ["−", "Vendas novas", valor("totalVendasNovasCentavos"), "vendas"],
      ["−", "Renovações", valor("totalVendasRenovadasCentavos"), "vendas"],
      ["−", "Gastos", valor("totalGastosCentavos"), "gastos"],
      ["−", "Retiros", retiros, "retiros"]
    ];
    const atual = valor("caixaFinalEsperadoCentavos");
    const completo = linhas.every(linha => Number.isSafeInteger(linha[2])) && atual !== null;
    const confere = completo && linhas.reduce((total, [sinal, , n]) => total + (sinal === "−" ? -n : n), 0) === atual;
    const observacao = !snapshot ? "" : !completo
      ? "Alguns valores ainda não foram confirmados; o caixa atual é o saldo oficial."
      : !confere ? "O saldo oficial considera também ajustes ou outros lançamentos do caixa. Confira o extrato se necessário." : "";
    return `<section class="integro-fechamento-demonstrativo" aria-label="Composição do caixa">
      <dl class="integro-fechamento-lancamentos">
        ${linhas.map(([sinal,nome,n,tipo]) => `<div class="integro-fechamento-linha" data-categoria="${tipo}" data-operador="${sinal}"><dt><span class="integro-fechamento-operador" aria-hidden="true">${sinal || "·"}</span><span>${nome}${tipo === "retiros" && Number.isSafeInteger(recolhimentos) && recolhimentos !== 0 ? `<small>Inclui recolhimento do caixa: ${moeda(recolhimentos)}</small>` : ""}</span></dt><dd>${moeda(n)}</dd></div>`).join("")}
        <div class="integro-fechamento-resultado" data-categoria="caixa"><dt><span class="integro-fechamento-operador" aria-hidden="true">${confere ? "=" : "·"}</span><span>Caixa atual<small>Saldo esperado</small></span></dt><dd>${moeda(atual)}</dd></div>
      </dl>
      ${observacao ? `<p class="integro-fechamento-demonstrativo-nota" role="note">${observacao}</p>` : ""}
    </section>
    <div class="integro-fechamento-carteira" data-categoria="carteira"><span>Carteira final<small>Saldo devedor da carteira</small></span><strong>${moeda(valor("carteiraFinalCentavos"))}</strong></div>`;
  }

  function htmlResumo(snapshot, caixa, inline = false) {
    const situacao = impedimentosFechamento(snapshot, operacoesAindaSincronizando());
    const totalVisitas = Math.max(0, inteiro(snapshot.totalCobrancas));
    const visitadas = Math.max(0, inteiro(snapshot.totalVisitadas));
    const progressoPercentual = totalVisitas > 0 ? Math.min(100, Math.round(visitadas / totalVisitas * 100)) : 0;
    const pendentesOficiais = Array.isArray(snapshot.pendenciasCobrancas) ? snapshot.pendenciasCobrancas : [];
    const avisos = Array.isArray(snapshot.avisosCarteira) ? snapshot.avisosCarteira : [];
    const quitadosEmConflito = avisos.filter(item => item?.bloqueiaFechamento !== false);
    const historicosForaDaRota = avisos.filter(item => item?.bloqueiaFechamento === false);
    const escapar = valor => texto(valor).replace(/[&<>"']/g, caractere =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[caractere]);
    const detalhesPendencias = pendentesOficiais.length ? `
      <details class="integro-fechamento-pendencias-detalhes" open>
        <summary>Ver ${pendentesOficiais.length} cobrança(s) que o servidor considera pendente(s)</summary>
        <ul>${pendentesOficiais.map(item =>
          `<li>${escapar(item.clienteNome || "Cliente sem nome")} <small>(venda ${escapar(item.vendaId || "sem ID")})</small></li>`
        ).join("")}</ul>
        <p>Se estes clientes não aparecem em Cobranças, a carteira e a conferência precisam ser conciliadas. Não registre baixas fictícias.</p>
      </details>` : "";
    const detalhesQuitados = quitadosEmConflito.length ? `
      <details class="integro-fechamento-pendencias-detalhes" open>
        <summary>Ver ${quitadosEmConflito.length} inconsistência(s) de vínculo/saldo da carteira</summary>
        <ul>${quitadosEmConflito.map(item =>
          `<li>${escapar(item.clienteNome || "Cliente sem nome")} <small>(venda ${escapar(item.vendaId || "sem ID")} · ${escapar(item.statusVenda || "sem situação")} · venda ${moedaCentavos(item.saldoVendaCentavos)})</small></li>`
        ).join("")}</ul>
        <p>Esses registros não são visitas pendentes: há ficha quitada com saldo contraditório ou venda sem ficha operacional localizada. Solicite a conciliação por um responsável, sem criar pagamentos ou não pagamentos fictícios.</p>
      </details>` : "";
    const detalhesHistoricos = historicosForaDaRota.length ? `
      <details class="integro-fechamento-pendencias-detalhes" open>
        <summary>${historicosForaDaRota.length} contrato(s) históricos fora da carteira operacional — não são visitas pendentes</summary>
        <ul>${historicosForaDaRota.map(item =>
          `<li>${escapar(item.clienteNome || "Cliente sem nome")} <small>(venda ${escapar(item.vendaId || "sem ID")} · saldo registrado ${moedaCentavos(item.saldoVendaCentavos)})</small></li>`
        ).join("")}</ul>
        <p>Esses contratos permanecem no histórico financeiro. O gestor deve conciliar/migrar as fichas antigas antes de cobrar novamente. Eles não impedem o encerramento do caixa atual, pois não pertencem à rota operacional exibida.</p>
      </details>` : "";
    const dataOperacional = texto(snapshot.dataOperacional || caixa?.dataOperacional || caixa?.dataCaixa).slice(0,10);
    const dataExibida = /^\d{4}-\d{2}-\d{2}$/.test(dataOperacional) ? dataOperacional.split("-").reverse().join("/") : "Não informada";
    return `
      ${inline ? '<span class="integro-fechamento-origem" role="status" hidden></span>' : `<div class="integro-fechamento-head">
        <div><span class="integro-fechamento-origem">Dados oficiais do Firebase · conferência sem fechar</span><h2>Conferência do caixa</h2><p>Confira todas as visitas e confirme o dinheiro físico. Esta tela não encerra o caixa sem sua confirmação.</p></div>
        <button class="integro-fechamento-close" type="button" data-fechamento-cancelar aria-label="Fechar">×</button>
      </div>`}
      <div class="integro-fechamento-body">
        <div class="integro-fechamento-secao-cabeca"><h3>Movimentações do caixa</h3><small>Caixa de ${escapar(dataExibida)}</small></div>
        ${htmlMovimentacoesCaixa(snapshot)}
        ${inline ? "" : `<p class="integro-fechamento-demonstrativo-nota">Conciliação automática: valores do servidor. A carteira não integra a soma do caixa.</p>`}
        <div class="integro-fechamento-visitas" aria-label="Resumo das visitas">
          <div class="integro-fechamento-secao-cabeca"><h3>Visitas e baixas</h3></div>
          <div class="integro-fechamento-progresso"><div><strong>${visitadas} de ${totalVisitas} visitas com baixa</strong><span>${progressoPercentual}%</span></div><progress max="100" value="${progressoPercentual}" aria-label="Progresso das visitas com baixa"></progress></div>
        </div>
        <div class="integro-fechamento-aviso ${situacao.podeFechar ? "liberado" : "pendente"}" role="status">
          <strong>${situacao.podeFechar ? "Visitas concluídas. Confira o dinheiro do caixa." : "Consulta liberada — fechamento ainda bloqueado"}</strong>
          ${situacao.motivos.map(motivo => `<div>${motivo}</div>`).join("")}
          ${detalhesPendencias}
          ${detalhesQuitados}
        </div>
        ${detalhesHistoricos ? `<div class="integro-fechamento-aviso historico" role="note"><strong>Carteira histórica separada da operação</strong>${detalhesHistoricos}</div>` : ""}
        <div class="integro-fechamento-conferencia">
          <div class="integro-fechamento-secao-cabeca"><h3>Conferência final</h3><small>Confirmação em duas etapas</small></div>
          <label for="integroFechamentoValorInformado">Informe o valor contado fisicamente no caixa</label>
          <input id="integroFechamentoValorInformado" inputmode="decimal" autocomplete="off" placeholder="Ex.: 250,00" aria-describedby="integroFechamentoValidacao">
          <p class="integro-fechamento-ajuda">O valor precisa coincidir com o saldo esperado. A confirmação será revalidada no Firebase antes de fechar e encerrar a sessão.</p>
          <div id="integroFechamentoValidacao" class="integro-fechamento-validacao">Aguardando conferência.</div>
        </div>
      </div>
      <div class="integro-fechamento-actions">
        <button class="secundario" type="button" data-fechamento-cancelar>Cancelar</button>
        <button class="secundario" id="integroFechamentoAtualizar" type="button" data-fechamento-atualizar>Atualizar valores</button>
        <button class="primario" id="integroFechamentoConfirmar" type="button" disabled>Confirmar fechamento</button>
      </div>`;
  }

  function atualizarConferencia(dialog, snapshot) {
    const input = dialog.querySelector("#integroFechamentoValorInformado");
    const validar = dialog.querySelector("#integroFechamentoValidacao");
    const confirmar = dialog.querySelector("#integroFechamentoConfirmar");
    const conferencia = conferenciaValor(input?.value, snapshot.caixaFinalEsperadoCentavos);
    const impedimentos = impedimentosFechamento(snapshot, operacoesAindaSincronizando());
    // Mesmo com valor físico correto, visita sem baixa impede a confirmação.
    const compartilhado = typeof obterResumoCompartilhado === "function"
      ? obterResumoCompartilhado() : null;
    const atualizando = compartilhado?.desatualizado === true;
    confirmar.disabled = !conferencia.confere || !impedimentos.podeFechar || atualizando;
    if (!conferencia.valido) {
      validar.textContent = impedimentos.podeFechar
        ? "Digite o valor contado no caixa."
        : "Resumo disponível. Fechamento bloqueado: " + impedimentos.motivos.join(" ");
      validar.className = "integro-fechamento-validacao";
      return conferencia;
    }
    if (!conferencia.confere) {
      validar.textContent = `Divergência de ${moedaCentavos(Math.abs(conferencia.diferencaCentavos))}. O caixa não pode ser fechado.`;
      validar.className = "integro-fechamento-validacao erro";
    } else if (!impedimentos.podeFechar) {
      validar.textContent = "Valor físico confere, mas o fechamento ainda está bloqueado: " + impedimentos.motivos.join(" ");
      validar.className = "integro-fechamento-validacao erro";
    } else {
      validar.textContent = atualizando
        ? "Valor físico confere. Atualizando a conferência oficial antes de liberar o fechamento."
        : "Valor confirmado. Todas as visitas possuem baixa. Fechamento liberado.";
      validar.className = "integro-fechamento-validacao ok";
    }
    if (atualizando) validar.className = "integro-fechamento-validacao";
    return conferencia;
  }

  function htmlEncerramento() {
    return `<div class="integro-encerramento">
      <div class="spinner" aria-hidden="true"></div>
      <h2>Encerrando caixa</h2>
      <p>Não feche esta tela. Estamos sincronizando e validando os dados antes de encerrar sua sessão.</p>
      <div class="integro-encerramento-etapas">
        <div class="integro-encerramento-etapa" data-etapa="sincronizar">1. Sincronizando movimentações</div>
        <div class="integro-encerramento-etapa" data-etapa="validar">2. Validando o valor do caixa</div>
        <div class="integro-encerramento-etapa" data-etapa="fechar">3. Confirmando fechamento</div>
        <div class="integro-encerramento-etapa" data-etapa="sessao">4. Encerrando sessão do vendedor</div>
      </div>
      <div id="integroFechamentoErro"></div>
    </div>`;
  }

  function etapa(dialog, nome, estado, textoNovo = "") {
    const el = dialog.querySelector(`[data-etapa="${nome}"]`);
    if (!el) return;
    el.classList.remove("processando", "ok", "erro");
    if (estado) el.classList.add(estado);
    if (textoNovo) el.textContent = textoNovo;
  }

  function atualizarCaixaLocalFechado(caixa, resultado = {}) {
    const caixaId = texto(caixa?.id || caixa?.caixaId || caixa?.docId);
    const fechado = { ...caixa, status: "FECHADO", ativo: false, fechado: true, fechamentoId: resultado.fechamentoId || caixa.fechamentoId || `fechamento_${caixaId}` };
    const caixas = global.State?.getCaixas?.() || [];
    if (global.State?.setCaixas) global.State.setCaixas(caixas.map(item => texto(item?.id || item?.caixaId) === caixaId ? fechado : item));
    if (global.caixaAtual && texto(global.caixaAtual.id || global.caixaAtual.caixaId) === caixaId) global.caixaAtual = fechado;
    try { global.localStorage?.setItem("caixaAtual", JSON.stringify(fechado)); } catch (_) {}
    global.IntegroDataRuntime?.invalidar?.("caixas");
  }

  async function encerrarSessaoAposFechamento() {
    global.__integroLogoutEmAndamento = true;
    try { await global.IntegroV27Session?.end?.({ silent: true }); } catch (_) {}
    try { await global.firebase?.auth?.().signOut(); } catch (_) {}
    try { global.State?.limparSessao?.(); } catch (_) {}
    try { global.sessionStorage?.removeItem("integroLoadingContinuo"); } catch (_) {}
    const mensagem = "Caixa fechado com sucesso. Aguarde um responsável abrir um novo caixa ou reabrir seu caixa para acessar novamente.";
    global.location?.replace?.(`index.html?motivo=caixa-fechado&mensagem=${encodeURIComponent(mensagem)}`);
  }

  async function executarFechamento(dialog, caixa, valorInformadoCentavos, cancelar = removerDialogo, inline = false) {
    if (fechamentoEmAndamento) return;
    fechamentoEmAndamento = true;
    dialog.innerHTML = htmlEncerramento();
    dialog.setAttribute("aria-busy", "true");
    try {
      etapa(dialog, "sincronizar", "processando");
      await sincronizarAntesDoFechamento(caixa);
      etapa(dialog, "sincronizar", "ok");

      etapa(dialog, "validar", "processando");
      const snapshotAtualizado = await prepararSnapshot(caixa);
      publicarResumoCompartilhado(caixa, snapshotAtualizado);
      const impedimentos = impedimentosFechamento(snapshotAtualizado, operacoesAindaSincronizando());
      if (!impedimentos.podeFechar) {
        const erro = new Error("Fechamento não autorizado: " + impedimentos.motivos.join(" "));
        erro.code = "FECHAMENTO_PENDENCIAS";
        throw erro;
      }
      const conferencia = conferenciaValor(valorInformadoCentavos / 100, snapshotAtualizado.caixaFinalEsperadoCentavos);
      if (!conferencia.confere) {
        const erro = new Error(`O caixa mudou durante a sincronização. Valor atual: ${moedaCentavos(snapshotAtualizado.caixaFinalEsperadoCentavos)}. Faça a conferência novamente.`);
        erro.code = "FECHAMENTO_VALOR_ALTERADO";
        throw erro;
      }
      etapa(dialog, "validar", "ok");

      etapa(dialog, "fechar", "processando");
      if (!global.IntegroCaixa?.registrarFechamentoCaixaTransacional) throw new Error("Núcleo transacional de fechamento indisponível.");
      const resultado = await global.IntegroCaixa.registrarFechamentoCaixaTransacional({
        usuario: usuarioAtual(),
        clientePlataformaId: tenantUsuario(),
        caixaId: texto(caixa.id || caixa.caixaId || caixa.docId),
        vendedorId: snapshotAtualizado.caixa.vendedorId,
        vendedorAuthUid: snapshotAtualizado.caixa.vendedorAuthUid || usuarioAtual().authUid,
        snapshot: snapshotAtualizado,
        valorInformadoCentavos,
        ignorarPendencias: false,
        justificativa: "",
        exigirJustificativaDivergencia: true,
        origem: "fechamento_vendedor_dupla_confirmacao"
      });
      if (normalizar(resultado?.statusFechamento || resultado?.status || "FECHADO") !== "FECHADO") {
        throw new Error("O fechamento não foi confirmado sem divergência.");
      }
      atualizarCaixaLocalFechado(caixa, resultado || {});
      etapa(dialog, "fechar", "ok");

      etapa(dialog, "sessao", "processando");
      await encerrarSessaoAposFechamento();
      etapa(dialog, "sessao", "ok");
    } catch (erro) {
      console.error("[ÍNTEGRO] Falha no fechamento do caixa do vendedor.", erro);
      fechamentoEmAndamento = false;
      dialog.removeAttribute("aria-busy");
      const etapaAtual = dialog.querySelector(".integro-encerramento-etapa.processando");
      etapaAtual?.classList.remove("processando");
      etapaAtual?.classList.add("erro");
      const host = dialog.querySelector("#integroFechamentoErro");
      if (host) host.innerHTML = `<div class="integro-encerramento-erro"><strong>Caixa não fechado.</strong><div>${escaparHtml(erro?.message || "Não foi possível concluir o fechamento.")}</div><div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="secundario" id="integroFechamentoCancelarErro">Cancelar</button><button type="button" class="primario" id="integroFechamentoReabrirResumo">Conferir novamente</button></div></div>`;
      dialog.querySelector("#integroFechamentoCancelarErro")?.addEventListener("click", cancelar);
      dialog.querySelector("#integroFechamentoReabrirResumo")?.addEventListener("click", () => abrirResumoFechamento({ inline }));
      atualizarBotaoFechamento();
    }
  }

  function renderizarResumoCompartilhado(dialog, snapshot, caixa, cancelar, inline = false) {
    if (!dialog?.isConnected || fechamentoEmAndamento) return;
    const anterior = dialog.querySelector?.("#integroFechamentoValorInformado");
    const valorDigitado = anterior?.value || "";
    const mantinhaFoco = global.document?.activeElement === anterior;
    dialog.innerHTML = htmlResumo(snapshot, caixa, inline);
    const informativo = dialog.querySelector(".integro-fechamento-origem");
    const compartilhado = obterResumoCompartilhado(caixa);
    if (informativo && compartilhado) {
      informativo.hidden = inline && !compartilhado.desatualizado;
      informativo.textContent = compartilhado.desatualizado
        ? "Atualizando movimentações…"
        : inline ? "" : "Dados conferidos no Firebase · " + new Date(compartilhado.confirmadoEm)
          .toLocaleTimeString("pt-BR", { timeZone:"America/Sao_Paulo", hour:"2-digit", minute:"2-digit" });
    }
    const input = dialog.querySelector("#integroFechamentoValorInformado");
    const confirmar = dialog.querySelector("#integroFechamentoConfirmar");
    if (input) input.value = valorDigitado;
    dialog.querySelectorAll("[data-fechamento-cancelar]").forEach(botao =>
      botao.addEventListener("click", cancelar));
    dialog.querySelectorAll("[data-fechamento-atualizar]").forEach(botao =>
      botao.addEventListener("click", () => {
        invalidarResumoCompartilhado(caixa);
        atualizarResumoCompartilhado({ caixa, forcar: true }).catch(erro =>
          notificar(erro?.message || "Não foi possível consultar o caixa no servidor."));
      }));
    input?.addEventListener("input", () => atualizarConferencia(dialog, snapshot));
    input?.addEventListener("keydown", evento => {
      if (evento.key === "Enter" && !confirmar?.disabled) confirmar.click();
    });
    confirmar?.addEventListener("click", () => {
      const conferencia = atualizarConferencia(dialog, snapshot);
      if (!conferencia.confere || confirmar.disabled ||
          !impedimentosFechamento(snapshot, operacoesAindaSincronizando()).podeFechar) return;
      executarFechamento(dialog, caixa, conferencia.informadoCentavos, cancelar, inline);
    });
    atualizarConferencia(dialog, snapshot);
    if (mantinhaFoco) input?.focus?.({ preventScroll: true });
    else if (!global.matchMedia?.("(max-width: 760px)")?.matches && !valorDigitado &&
        !inline) setTimeout(() => input?.focus?.({ preventScroll: true }), 20);
  }

  async function abrirResumoFechamento({ inline = false } = {}) {
    if(global.IntegroV27Session?.emRevisao?.()){notificar("Caixa em revisão. Acesso somente para consulta.");return;}

    if (!ehVendedor()) return notificar("Este fechamento é exclusivo do perfil vendedor.");
    if (fechamentoEmAndamento || preparandoFechamento) return;
    preparandoFechamento = true;
    garantirEstilos();
    const painel = inline ? global.document?.getElementById("abaFechamentoCaixa") : null;
    // A navegação e o esqueleto dos valores aparecem antes de qualquer acesso à rede.
    const dialog = painel || criarDialogo(htmlCarregamentoPainel());
    if (painel) dialog.innerHTML = htmlCarregamentoPainel();
    const cancelar = painel
      ? () => global.abrirAbaVendasCobrancas?.("cobrancas")
      : removerDialogo;
    try {
      let caixa = caixaAbertoLocal();
      // O cache do perfil pode não ter o caixa que segue aberto no Firebase.
      // Neste caso, conferir o dado oficial em vez de deixar o botão inerte.
      if (!caixa) {
        const persistido = await localizarCaixaAbertoPersistido();
        if (persistido.permitido !== true || !persistido.caixa) {
          const mensagem = persistido.motivo === "multiplos-caixas-abertos"
            ? "O servidor identificou mais de um caixa aberto para este vendedor. Solicite ao supervisor que regularize os caixas."
            : persistido.permitido === null
              ? "Não foi possível consultar o caixa no servidor. Verifique a conexão e tente novamente."
              : "Não foi encontrado caixa aberto para este vendedor. Solicite abertura ao responsável.";
          if (painel) exibirErroNoPainel(painel, mensagem);
          else { removerDialogo(); notificar(mensagem); }
          return;
        }
        caixa = persistido.caixa;
        global.caixaAtual = caixa;
        const existentes = global.State?.getCaixas?.() || [];
        global.State?.setCaixas?.([caixa, ...existentes.filter(item =>
          texto(item.id || item.caixaId) !== texto(caixa.id))]);
      }
      // Compartilha a última conferência oficial com o Dashboard.
      // Havendo snapshot validado, os cards aparecem no mesmo frame da abertura.
      garantirEscopoCaixaCompartilhado(caixa);
      observarCaixaCompartilhado();
      const anterior = obterResumoCompartilhado(caixa);
      if (anterior) {
        renderizarResumoCompartilhado(dialog, anterior.snapshot, caixa, cancelar, !!painel);
        if (!anterior.desatualizado && Date.now() - anterior.confirmadoEm < 10000) return;
        // Quando está desatualizado, mantém os valores anteriores VISÍVEIS
        // enquanto a nova conferência chega; sem bloquear a navegação.
        atualizarResumoCompartilhado({ caixa, forcar: true }).catch(erro => {
          console.warn("[ÍNTEGRO] Nova conferência aguardando conexão.", erro?.message || erro);
        });
        return;
      }
      const snapshot = await atualizarResumoCompartilhado({ caixa, forcar: true });
      if (!dialog.isConnected) return;
      if (!snapshot) throw new Error("Conferência oficial indisponível.");
      renderizarResumoCompartilhado(dialog, snapshot, caixa, cancelar, !!painel);
    } catch (erro) {
      console.error("[ÍNTEGRO] Não foi possível preparar o fechamento.", erro);
      const mensagem = erro?.message || "Não foi possível preparar o fechamento do caixa.";
      if (painel) exibirErroNoPainel(painel, mensagem);
      else { removerDialogo(); notificar(mensagem); }
    } finally {
      preparandoFechamento = false;
      atualizarBotaoFechamento();
    }
  }

  function atualizarBotaoFechamento() {
    // A tela pode ser montada antes da resolução assíncrona do perfil.
    // O backend é a autoridade; um botão visível não pode ficar cinza por cache de identidade.
    if (!global.document) return;
    const botao = document.getElementById("btnFecharCaixaCobrancas");
    const status = document.getElementById("statusFechamentoCobrancasFinal");
    if (!botao) return;
    const caixa = caixaAbertoLocal();
    const sincronizando = operacoesAindaSincronizando();
    // Durante um envio o texto exibido já é "Em processamento". O total
    // confirmado só interessa quando não há envios, e não impede conferir.
    const pendentes = caixa && status && sincronizando === 0 ? cobrancasPendentesHoje() : 0;
    // Esta opção também é uma aba de navegação: carregar o resumo não pode
    // deixar a aba cinza/inativa. Só o fechamento transacional bloqueia a ação.
    // As travas financeiras continuam no botão de confirmação e no backend.
    const bloqueado = fechamentoEmAndamento || global.IntegroV27Session?.emRevisao?.()===true;
    if (botao.disabled !== bloqueado) botao.disabled = bloqueado;
    if (botao.dataset.integroFechamentoVendedor !== "conferencia-servidor")
      botao.dataset.integroFechamentoVendedor = "conferencia-servidor";
    if (botao.getAttribute("aria-disabled") !== String(bloqueado)) botao.setAttribute("aria-disabled", String(bloqueado));
    botao.title = bloqueado ? "Conferência em andamento" : "Conferir baixas e fechar caixa com validação no servidor";
    if (status) {
      const mensagem = !caixa ? "Caixa não localizado nesta tela. Toque em Fechar caixa para verificar no servidor."
        : sincronizando > 0 ? "Existem operações em processamento. Aguarde a confirmação para fechar."
        : pendentes > 0 ? `A tela indica ${pendentes} possível(is) pendência(s). Toque em Fechar caixa para conferir no servidor.`
        : "Rota concluída. Toque em Fechar caixa para a conferência final.";
      // textContent substitui o nó mesmo quando o texto é igual e dispara o observer.
      if (status.textContent !== mensagem) status.textContent = mensagem;
    }
  }

  async function localizarCaixaAbertoPersistido(usuario = usuarioAtual()) {
    if (!ehVendedor(usuario)) return { permitido: true, caixa: null, motivo: "perfil-nao-vendedor" };

    // O ID é confirmado pela Function de sessão (início e renovação).
    // A tela não decide autorização fazendo buscas por aliases legados:
    // consulta sem resultado podia deslogar um vendedor com caixa aberto.
    const caixaId = texto(global.IntegroV27Session?.caixaId?.());
    if (!caixaId)
      return { permitido: null, caixa: null, motivo: "validacao-servidor-indisponivel" };

    const db = global.db || global.firebase?.firestore?.();
    const tenant = tenantUsuario(usuario);
    const uid = texto(global.firebase?.auth?.()?.currentUser?.uid || usuario.authUid || usuario.uid);
    if (!db || !tenant || !uid)
      return { permitido: null, caixa: null, motivo: "contexto-indisponivel" };

    try {
      const snap = await db.collection("caixas").doc(caixaId).get({ source: "server" });
      if (snap.metadata?.fromCache)
        return { permitido: null, caixa: null, motivo: "servidor-indisponivel" };
      if (!snap.exists)
        return { permitido: false, caixa: null, motivo: "caixa-inexistente" };

      const caixa = { ...snap.data(), id: snap.id };
      const tenantCaixa = texto(caixa.clientePlataformaId || caixa.tenantId || caixa.empresaId);
      const uidPrincipal = texto(caixa.vendedorAuthUid);
      const uidLegado = texto(caixa.vendedorUid);
      const idsUsuario = new Set([usuario.id, usuario.usuarioId, usuario.vendedorId, uid].filter(Boolean).map(String));
      const vinculado = !(uidPrincipal && uidPrincipal !== uid) && !(uidLegado && uidLegado !== uid) &&
        (uidPrincipal === uid || uidLegado === uid || idsUsuario.has(texto(caixa.vendedorId)));
      const aberto = ["ABERTO", "REABERTO"].includes(normalizar(caixa.status)) &&
        caixa.ativo !== false && caixa.excluido !== true;
      const revisao=global.IntegroV27Session?.emRevisao?.()===true&&caixa.revisaoAtiva===true&&caixa.excluido!==true;
      if (tenantCaixa !== tenant || !vinculado || (!aberto&&!revisao))
        return { permitido: false, caixa: null, motivo: "caixa-invalido" };
      return { permitido: true, caixa, motivo: "sessao-servidor" };
    } catch (erro) {
      console.warn("[ÍNTEGRO] Não foi possível conferir o caixa validado na sessão.", erro);
      return { permitido: null, caixa: null, motivo: "servidor-indisponivel" };
    }
  }

  async function bloquearAcessoSemCaixa() {
    if (acessoEmVerificacao || !ehVendedor()) return true;
    acessoEmVerificacao = true;
    try {
      const resultado = await localizarCaixaAbertoPersistido();
      if (resultado.permitido !== false) {
        atualizarBotaoFechamento();
        return true;
      }
      global.__integroLogoutEmAndamento = true;
      try { await global.IntegroV27Session?.end?.({ silent: true }); } catch (_) {}
      try { await global.firebase?.auth?.().signOut(); } catch (_) {}
      try { global.State?.limparSessao?.(); } catch (_) {}
      const mensagem = "O sistema do vendedor está fechado no momento. Solicite ao Supervisor, Gerente ou Master Local a abertura de um novo caixa ou a reabertura do último caixa.";
      global.location?.replace?.(`index.html?motivo=caixa-fechado&mensagem=${encodeURIComponent(mensagem)}`);
      return false;
    } catch (erro) {
      console.warn("[ÍNTEGRO] Validação do caixa não concluída; acesso não será bloqueado por falha técnica.", erro);
      return true;
    } finally {
      acessoEmVerificacao = false;
    }
  }

  function instalarObserverBotao() {
    if (!global.MutationObserver || observer || !document.documentElement) return;
    observer = new MutationObserver(() => {
      if (document.getElementById("btnFecharCaixaCobrancas")) atualizarBotaoFechamento();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => { observer?.disconnect?.(); observer = null; }, 15000);
  }

  function install() {
    if (instalado || !global.document) return;
    instalado = true;
    global.validarEAbrirFechamentoCaixa = abrirResumoFechamento;
    global.abrirFechamentoCaixa = abrirResumoFechamento;
    garantirEstilos();
    // O mesmo snapshot oficial abastece a conferência aberta e os indicadores
    // compartilhados do dashboard, sem cada aba executar uma consulta separada.
    document.addEventListener("integro-vendedor-caixa-resumo-atualizado", () => {
      if (fechamentoEmAndamento) return;
      const caixa = caixaAbertoLocal();
      const dado = obterResumoCompartilhado(caixa);
      if (!dado) return;
      const painel = document.getElementById("abaFechamentoCaixa");
      if (painel && painel.style.display !== "none" && painel.isConnected) {
        renderizarResumoCompartilhado(painel, dado.snapshot, caixa,
          () => global.abrirAbaVendasCobrancas?.("cobrancas"), true);
      }
      const dialog = document.getElementById("integroVendedorFechamentoDialog");
      if (dialog?.isConnected) renderizarResumoCompartilhado(dialog, dado.snapshot, caixa, removerDialogo, false);
    });
    document.addEventListener("integro-vendedor-caixa-resumo-sincronizando", () => {
      const painel = document.getElementById("abaFechamentoCaixa");
      const dialog = painel?.style?.display !== "none" ? painel : document.getElementById("integroVendedorFechamentoDialog");
      if (dialog?.querySelector?.("#integroFechamentoValidacao")) {
        const resumo = obterResumoCompartilhado();
        if (resumo) atualizarConferencia(dialog, resumo.snapshot);
        const origem = dialog.querySelector(".integro-fechamento-origem");
        if (origem) { origem.textContent = "Atualizando movimentações…"; origem.hidden = false; }
      }
    });
    instalarObserverBotao();

    document.addEventListener("usuario-validado", evento => {
      const usuario = evento.detail || usuarioAtual();
      if (!ehVendedor(usuario)) return;
      bloquearAcessoSemCaixa();
      setTimeout(atualizarBotaoFechamento, 0);
      setTimeout(atualizarBotaoFechamento, 350);
    });
    ["integro-perfil-dados-carregados", "integro-tela-alterada"].forEach(nome => {
      document.addEventListener(nome, () => setTimeout(observarCaixaCompartilhado, 0));
    });
    ["integro-operacoes-tempo-real-atualizadas", "integro-vendedor-operacao-sync",
      "integro-vendedor-baixa-confirmada", "integro-vendedor-operacao-atualizada"].forEach(nome => {
      document.addEventListener(nome, () => {
        if (ehVendedor()) invalidarResumoCompartilhado();
      });
    });
    ["integro-perfil-dados-carregados", "integro-operacoes-tempo-real-atualizadas", "integro-tela-alterada", "integro-vendedor-operacao-sync", "integro-vendedor-baixa-confirmada"].forEach(nome => {
      document.addEventListener(nome, () => setTimeout(atualizarBotaoFechamento, 0));
    });
    setTimeout(atualizarBotaoFechamento, 0);
    setTimeout(atualizarBotaoFechamento, 500);
    setTimeout(atualizarBotaoFechamento, 1500);
    setTimeout(observarCaixaCompartilhado, 350);
    setTimeout(observarCaixaCompartilhado, 1200);
  }

  return Object.freeze({
    install,
    abrirResumoFechamento,
    obterResumoCompartilhado,
    atualizarResumoCompartilhado,
    invalidarResumoCompartilhado,
    observarCaixaCompartilhado,
    atualizarBotaoFechamento,
    bloquearAcessoSemCaixa,
    localizarCaixaAbertoPersistido,
    centavosInformados,
    conferenciaValor,
    resumirVendas,
    moedaCentavos
  });
});
