(function (global) {
  "use strict";

  const estado = {
    conversaAtual: "",
    conversas: [],
    usuarios: [],
    presencas: new Map(),
    arquivoImagem: null,
    presencaIniciada: false,
    unsubConversas: null,
    unsubMensagens: null,
    unsubPresenca: null,
    resumoIniciado: false,
    resumoEscopo: "",
    resumoInicialRecebido: false,
    conversasNotificadas: new Set(),
    modalGrupoAberto: false,
    mensagensConversaId: "",
    enviando: false,
    rascunhos: new Map(),
    mensagensVersao: 0,
    selecaoVersao: 0,
    atualizacaoContatos: null
  };

  function el(id) { return document.getElementById(id); }
  function esc(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }
  function notificar(texto, tipo = "info") {
    if (global.notificarIntegro) return global.notificarIntegro(texto, tipo);
    if (global.UIHelpers?.notificar) return global.UIHelpers.notificar(texto, tipo);
    console.warn(texto);
  }
  function containerChat() { return el("integroChatRoot") || el("chatInterno") || el("chat"); }
  function chatEstaAtivo() {
    // Auditor e Captador têm painéis próprios, sem #chatInterno/#chat.
    const tela = el("chatInterno") || el("chat") || el("chatAuditorPanel") || el("telaChatCaptador");
    if (!tela || tela.hidden) return false;
    if (tela.classList?.contains("active")) return true;
    if (["block", "flex", "grid"].includes(tela.style?.display)) return true;
    // Para telas .screen sem estilo inline, prevalece o CSS de navegação.
    const estilo = global.getComputedStyle?.(tela);
    return Boolean(estilo && estilo.display !== "none" && estilo.visibility !== "hidden");
  }
  function uidUsuario(usuario) { return String(usuario?.authUid || usuario?.uid || usuario?.id || usuario?.usuarioId || ""); }
  function nomeUsuario(usuario) { return usuario?.nome || usuario?.nomeCompleto || usuario?.displayName || usuario?.email || "Usuário"; }

  function encerrarDetalhesChat() {
    // A lista pendente pode terminar depois da troca de tela/conta.
    estado.atualizacaoContatos = null;
    estado.mensagensVersao++;
    estado.selecaoVersao++;
    if (estado.unsubMensagens) { try { estado.unsubMensagens(); } catch (_) {} }
    estado.unsubMensagens = null;
    if (estado.unsubPresenca) { try { estado.unsubPresenca(); } catch (_) {} }
    estado.unsubPresenca = null;
    estado.presencaIniciada = false;
  }

  function iniciarResumoConversas() {
    const service = global.IntegroChatService;
    if (!service) return;
    const uid = String(service.usuarioId?.() || "");
    const tenant = String(service.tenantAtual?.() || "");
    // Antes da validação de login, a assinatura devolve um noop. Não
    // registrá-lo como uma assinatura real: bloquearia o chat após login.
    if (!uid || !tenant) return;
    const escopo = tenant + ":" + uid;
    if (estado.unsubConversas && estado.resumoEscopo === escopo) return;
    if (estado.unsubConversas) {
      try { estado.unsubConversas(); } catch (_) {}
      estado.unsubConversas = null;
    }
    const escopoAnterior = estado.resumoEscopo;
    if (escopoAnterior && escopoAnterior !== escopo) {
      encerrarDetalhesChat();
      estado.conversaAtual = "";
      estado.rascunhos.clear();
      if (el("chatTexto")) el("chatTexto").value = "";
      estado.usuarios = [];
      estado.presencas.clear();
      cancelarImagem();
      containerChat()?.querySelector(".integro-chat")?.classList.remove("conversa-aberta");
      const mensagens = el("chatMensagens");
      if (mensagens) mensagens.innerHTML = '<div class="empty">Selecione uma conversa.</div>';
    }
    estado.resumoEscopo = escopo;
    estado.resumoInicialRecebido = false;
    estado.conversasNotificadas.clear();
    estado.conversas = [];
    renderConversas();
    atualizarBadgesChat();
    try {
      estado.unsubConversas = service.assinarConversas(lista => {
        if (estado.resumoEscopo !== escopo) return;
        const anterior = new Map(estado.conversas.map(conversa => [conversa.id, naoLidasDaConversa(conversa)]));
        estado.conversas = lista;
        tratarNotificacoesUnicas(anterior);
        renderConversas();
        atualizarBadgesChat();
      }, erro => {
        if (estado.resumoEscopo === escopo && chatEstaAtivo() && el("chatStatus"))
          el("chatStatus").textContent = erro.message || "Falha ao carregar conversas.";
      });
      estado.resumoIniciado = true;
    } catch (erro) {
      estado.resumoEscopo = "";
      estado.unsubConversas = null;
      console.warn("Resumo do chat indisponível:", erro);
    }
  }

  function tratarNotificacoesUnicas(anterior) {
    const atualId = global.IntegroChatService?.usuarioId?.() || "";
    estado.conversas.forEach(conversa => {
      const quantidade = naoLidasDaConversa(conversa);
      if (quantidade <= 0) {
        estado.conversasNotificadas.delete(conversa.id);
        return;
      }
      if (!estado.resumoInicialRecebido) {
        estado.conversasNotificadas.add(conversa.id);
        return;
      }
      const antes = Number(anterior.get(conversa.id) || 0);
      const estaAberta = chatEstaAtivo() && estado.conversaAtual === conversa.id && (!global.matchMedia?.("(max-width:760px)")?.matches || containerChat()?.querySelector(".integro-chat")?.classList.contains("conversa-aberta"));
      if (!estaAberta && antes === 0 && !estado.conversasNotificadas.has(conversa.id)) {
        estado.conversasNotificadas.add(conversa.id);
        const remetente = conversaTitulo(conversa);
        notificar(`Nova mensagem de ${remetente}.`, "info");
      }
      if (estaAberta && quantidade > 0) {
        if (conversa.naoLidasPorUsuario) conversa.naoLidasPorUsuario[atualId] = 0;
        estado.conversasNotificadas.delete(conversa.id);
        global.IntegroChatService?.marcarComoLida?.(conversa.id).catch(() => {});
      }
    });
    estado.resumoInicialRecebido = true;
  }

  function iniciais(nome) {
    const partes = String(nome || "U").trim().split(/\s+/).filter(Boolean);
    return ((partes[0]?.[0] || "U") + (partes.length > 1 ? partes.at(-1)[0] : "")).toUpperCase().slice(0, 2);
  }
  // A imagem de Minha Conta aponta para o objeto de perfil já autorizado.
  // Nunca carregar uma URL de outro tenant/usuário nem um link externo.
  function fotoPerfilUrl(usuario) {
    const raw = usuario?.fotoUrl || usuario?.fotoURL || usuario?.photoURL || usuario?.avatarUrl || usuario?.fotoPerfil;
    const tenant = String(usuario?.clientePlataformaId || usuario?.tenantId || "");
    const uid = uidUsuario(usuario);
    if (typeof raw !== "string" || !tenant || !uid) return "";
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || url.hostname !== "firebasestorage.googleapis.com" || url.port || url.username || url.password) return "";
      const parts = url.pathname.split("/");
      if (parts.length !== 6 || parts[1] !== "v0" || parts[2] !== "b" || parts[4] !== "o") return "";
      const bucket = global.firebase?.app?.()?.options?.storageBucket;
      if (bucket && decodeURIComponent(parts[3]) !== bucket) return "";
      const object = decodeURIComponent(parts[5]), prefix = `tenants/${tenant}/perfis/${uid}/`;
      if (!object.startsWith(prefix) || !/^avatar_\d+\.(png|jpg|webp)$/i.test(object.slice(prefix.length))) return "";
      return url.href;
    } catch (_) { return ""; }
  }
  function aplicarAvatar(target, usuario, fallback) {
    if (!target) return;
    const foto = fotoPerfilUrl(usuario), letras = fallback || iniciais(nomeUsuario(usuario));
    if (foto && target.querySelector?.("img[data-integro-profile-photo]")?.src === foto) return;
    target.textContent = letras;
    target.classList?.remove("has-photo");
    if (target.style) target.style.backgroundImage = "";
    if (!foto || !target.appendChild) return;
    const img = document.createElement("img");
    img.dataset.integroProfilePhoto = "true";
    img.alt = "";
    img.style.cssText = "display:block;width:100%;height:100%;object-fit:cover;border-radius:inherit;";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      if (img.parentNode !== target) return;
      target.textContent = letras;
      target.classList?.remove("has-photo");
    }, { once: true });
    target.textContent = "";
    target.appendChild(img);
    target.classList?.add("has-photo");
    img.src = foto;
  }
  global.IntegroProfileAvatar = Object.freeze({ url: fotoPerfilUrl, apply: aplicarAvatar });
  function avatarDoContato(conversa) {
    if (!conversa || ["EQUIPE","GRUPO"].includes(String(conversa.tipo || "").toUpperCase()) ||
        String(conversa.subtipo || "").toUpperCase() === "GRUPO") return null;
    return usuarioPorId(outroParticipanteId(conversa));
  }
  function preencherAvataresContatos(root) {
    root.querySelectorAll?.("[data-chat-avatar-uid]").forEach(target => {
      const usuario = usuarioPorId(target.dataset.chatAvatarUid);
      if (usuario) aplicarAvatar(target, usuario, iniciais(nomeUsuario(usuario)));
    });
  }
  function usuarioPorId(id) { return estado.usuarios.find(u => uidUsuario(u) === id) || null; }
  function outroParticipanteId(conversa) {
    const atual = global.IntegroChatService?.usuarioId?.() || "";
    return (conversa?.participantesIds || []).find(id => id !== atual) || "";
  }
  function conversaDiretaDoUsuario(id) {
    return estado.conversas.find(conversa => String(conversa.tipo || "DIRETA").toUpperCase() === "DIRETA" && (conversa.participantesIds || []).includes(id)) || null;
  }
  function conversaTitulo(conversa) {
    if (!conversa) return "Chat interno";
    if (String(conversa.subtipo || "").toUpperCase() === "GRUPO" ||
        String(conversa.tipo || "").toUpperCase() === "GRUPO") return conversa.grupoNome || "Grupo";
    if (String(conversa.tipo || "").toUpperCase() === "EQUIPE") return conversa.grupoNome || `Equipe ${conversa.equipeId || ""}`.trim();
    const outroId = outroParticipanteId(conversa);
    return conversa.participantesNomes?.[outroId] || nomeUsuario(usuarioPorId(outroId)) || "Conversa direta";
  }
  function presencaDoUsuario(id) { return global.IntegroChatService.statusPresencaEfetivo(estado.presencas.get(id)); }
  function statusConversa(conversa) {
    if (String(conversa?.subtipo || "").toUpperCase() === "GRUPO") {
      const temporario = String(conversa.historicoModo || "COMUM").toUpperCase() === "TEMPORARIO";
      return { status: "GRUPO", rotulo: temporario ? "Grupo · histórico temporário (24 h)" : "Grupo · histórico comum" };
    }
    if (["EQUIPE","GRUPO"].includes(String(conversa?.tipo || "").toUpperCase()))
      return { status: "GRUPO", rotulo: String(conversa?.tipo || "").toUpperCase() === "GRUPO" ? "Grupo de conversa" : "Conversa da equipe" };
    const status = presencaDoUsuario(outroParticipanteId(conversa));
    return { status, rotulo: status === "ONLINE" ? "Online" : status === "AUSENTE" ? "Ausente" : "Offline" };
  }
  function formatarHorario(valor) {
    if (!valor) return "";
    const data = typeof valor.toDate === "function" ? valor.toDate() : new Date(valor);
    if (Number.isNaN(data.getTime())) return "";
    return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(data);
  }
  function naoLidasDaConversa(conversa) {
    const atual = global.IntegroChatService?.usuarioId?.() || "";
    return Math.max(0, Number(conversa?.naoLidasPorUsuario?.[atual] || 0));
  }

  function atualizarBadgesChat() {
    /* O badge global conta conversas distintas, não a soma de mensagens. */
    const total = estado.conversas.filter(conversa => naoLidasDaConversa(conversa) > 0).length;
    const seletores = [
      '.sidebar [data-modulo="chatInterno"]', '.sidebar [data-modulo="chat"]',
      '.sidebar button[onclick*="chatInterno"]', '.sidebar button[onclick*="trocarTelaCaptador(\'chat\')"]',
      '.sidebar button[onclick*="trocarTelaAuditor(\'chat\')"]'
    ];
    document.querySelectorAll(seletores.join(",")).forEach(item => {
      let badge = item.querySelector(".integro-chat-menu-badge");
      if (!badge) {
        badge = item.querySelector(".badge-success");
        if (badge) badge.classList.add("integro-chat-menu-badge");
      }
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "integro-chat-menu-badge";
        item.appendChild(badge);
      }
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.hidden = total === 0;
      item.classList.toggle("tem-chat-nao-lido", total > 0);
      item.setAttribute("aria-label", total > 0 ? `Chat interno, ${total} conversa(s) não lida(s)` : "Chat interno");
    });
    document.querySelectorAll("[data-chat-unread-count]").forEach(item => {
      item.textContent = total > 99 ? "99+" : String(total);
      item.hidden = total === 0;
    });
  }

  function atualizarViewportChat() {
    const shell=containerChat()?.querySelector('.integro-chat');
    if(!shell)return;
    const viewport=global.visualViewport;
    shell.style.setProperty('--chat-viewport-height', (viewport?.height || global.innerHeight)+'px');
    shell.style.setProperty('--chat-viewport-top', (viewport?.offsetTop || 0)+'px');
  }
  function voltarConversas({ restaurarFoco = true } = {}) {
    const shell = containerChat()?.querySelector('.integro-chat');
    const anterior = estado.conversaAtual;
    const input = el('chatTexto');
    if (anterior && input) estado.rascunhos.set(anterior, input.value || "");
    estado.mensagensVersao++;
    estado.selecaoVersao++;
    if (estado.unsubMensagens) { try { estado.unsubMensagens(); } catch (_) {} }
    estado.unsubMensagens = null;
    estado.conversaAtual = "";
    shell?.classList.remove('conversa-aberta');
    input?.blur();
    if (input) { input.value = ""; ajustarCompositor(input); }
    cancelarImagem();
    if (el('chatEmojiMenu')) el('chatEmojiMenu').hidden = true;
    if (el('chatMensagens')) el('chatMensagens').innerHTML = '<div class="empty">Escolha um contato ou grupo para iniciar.</div>';
    if (el("chatTitulo")) el("chatTitulo").textContent = "Selecione uma conversa";
    aplicarAvatar(el("chatAvatar"), null, "IN");
    if (el("chatSubtitulo")) el("chatSubtitulo").textContent = "As mensagens aparecem em tempo real";
    if (shell) renderConversas();
    if (restaurarFoco) {
      const item = Array.from(shell?.querySelectorAll?.('[data-chat-conversa-id]') || []).find(b => b.dataset.chatConversaId === anterior);
      (item || shell?.querySelector('.integro-chat-conversa'))?.focus({preventScroll:true});
    }
  }
  global.visualViewport?.addEventListener('resize',atualizarViewportChat);
  global.visualViewport?.addEventListener('scroll',atualizarViewportChat);
  global.addEventListener?.('resize',atualizarViewportChat);

  function renderBase(root) {
    if(!document.getElementById('integroChatMobileStyles')){
      const link=document.createElement('link');link.id='integroChatMobileStyles';link.rel='stylesheet';link.href='css/integro-chat-mobile.css?v=20261104-chat-multiperfil-v1&viewport=20261224&retorno=2';document.head.appendChild(link);
    }
    root.dataset.chatReady = "1";
    root.innerHTML = `
      <div class="integro-chat integro-chat-unified">
        <header class="integro-chat-page-head"><h2>Chat</h2></header>
        <aside class="integro-chat-list">
          <div class="integro-chat-head">
            <div><h2>Chat interno</h2><p>Conversas da sua empresa</p><span class="integro-chat-list-caption">Conversas</span></div>
            <div class="integro-chat-head-actions">
              <button id="chatCriarGrupo" class="integro-chat-new-group" type="button" onclick="IntegroChatUI.abrirModalGrupo()" title="Criar grupo"><span class="material-symbols-rounded">group_add</span><span>Novo grupo</span></button>
              <button class="icon-btn" type="button" onclick="IntegroChatUI.atualizar()" title="Atualizar conversas" aria-label="Atualizar conversas"><span class="material-symbols-rounded">refresh</span></button>
            </div>
          </div>
          <label class="integro-chat-search"><span class="material-symbols-rounded">search</span><input id="chatBusca" placeholder="Buscar contato ou grupo" oninput="IntegroChatUI.renderConversas()"></label>
          <div id="chatStatus" class="integro-chat-status">Carregando contatos...</div>
          <div id="chatConversas" class="integro-chat-conversas"></div>
        </aside>
        <section class="integro-chat-thread">
          <div class="integro-chat-thread-head">
            <span id="chatAvatar" class="integro-chat-avatar large">IN</span>
            <div class="integro-chat-thread-identidade"><h3 id="chatTitulo">Selecione uma conversa</h3><p id="chatSubtitulo"><span class="integro-presenca-dot offline"></span>As mensagens aparecem em tempo real</p></div>
            <button class="integro-chat-back" type="button" aria-label="Voltar às conversas" onclick="IntegroChatUI.voltarConversas()"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg><span>Voltar</span></button>
          </div>
          <div id="chatMensagens" class="integro-chat-mensagens"><div class="empty">Escolha um contato ou grupo para iniciar.</div></div>
          <div id="chatImagemPreview" class="integro-chat-imagem-preview" hidden></div>
          <div id="chatEmojiMenu" class="integro-chat-emoji-menu" hidden>
            ${["😀","😂","😍","👍","🙏","👏","🎉","❤️","✅","📌","🤝","🚀"].map(emoji => `<button type="button" onclick="IntegroChatUI.inserirEmoji('${emoji}')">${emoji}</button>`).join("")}
          </div>
          <form class="integro-chat-form" onsubmit="IntegroChatUI.enviar(event)">
            <button id="chatEmoji" class="integro-chat-composer-action" type="button" title="Emoji" aria-label="Emoji" onclick="IntegroChatUI.toggleEmojis()"><span class="material-symbols-rounded">sentiment_satisfied</span></button>
            <button id="chatAnexar" class="integro-chat-composer-action" type="button" title="Enviar foto" aria-label="Enviar foto" onclick="document.getElementById('chatImagemInput').click()"><span class="material-symbols-rounded">attach_file</span></button>
            <input id="chatImagemInput" type="file" accept="image/*" hidden onchange="IntegroChatUI.selecionarImagem(this)">
            <textarea id="chatTexto" maxlength="1200" rows="1" aria-label="Digite uma mensagem" placeholder="Digite uma mensagem" autocomplete="off" onkeydown="IntegroChatUI.teclaCompositor(event)" oninput="IntegroChatUI.ajustarCompositor(this)"></textarea>
            <button id="chatEnviar" class="integro-chat-send" type="submit" title="Enviar" aria-label="Enviar"><span class="material-symbols-rounded">send</span></button>
          </form>
        </section>
        <div id="chatGrupoModal" class="integro-chat-group-modal" hidden></div>
      </div>`;
    atualizarViewportChat();
    const podeGrupo = global.IntegroChatService?.podeCriarGrupo?.() === true;
    if (el("chatCriarGrupo")) el("chatCriarGrupo").hidden = !podeGrupo;
    if (global.IntegroChatService?.podeEnviar?.() === false) {
      ["chatTexto", "chatEnviar", "chatAnexar", "chatEmoji"].forEach(id => { if (el(id)) el(id).disabled = true; });
      if (el("chatTexto")) el("chatTexto").placeholder = "Acesso somente leitura";
    }
  }

  function montarCompositorSeNecessario(root) {
    if (!root) return false;
    // Um redesenho externo pode esvaziar #integroChatRoot mantendo
    // data-chat-ready=1. Conferir nós reais antes de declarar a UI pronta.
    const pronto = root.dataset?.chatReady === "1" &&
      ["#chatTexto","#chatEnviar","#chatAnexar","#chatImagemInput"].every(
        seletor => Boolean(root.querySelector?.(seletor))
      );
    if (pronto) return false;
    const conversaAnterior = estado.conversaAtual;
    // Descartar apenas a assinatura da conversa cujo DOM foi removido.
    // A presença e a assinatura da lista continuam válidas para o tenant.
    if (estado.unsubMensagens) {
      try { estado.unsubMensagens(); } catch (_) {}
      estado.unsubMensagens = null;
    }
    estado.mensagensVersao++;
    renderBase(root);
    // Se a prévia do arquivo também foi destruída pela navegação, não
    // deixar um anexo invisível pendente no próximo envio.
    if (estado.arquivoImagem) cancelarImagem();
    if (conversaAnterior) {
      root.querySelector?.(".integro-chat")?.classList.add("conversa-aberta");
      estado.conversaAtual = conversaAnterior;
    }
    return true;
  }

  function atualizarPermissaoCompositor() {
    const permitido = global.IntegroChatService?.podeEnviar?.() !== false;
    const bloqueado = !permitido || estado.enviando;
    ["chatTexto","chatEnviar","chatAnexar","chatEmoji"].forEach(chave => {
      const botao = el(chave);
      if (botao) botao.disabled = bloqueado;
    });
    const input = el("chatTexto");
    if (input) input.placeholder = permitido ? "Digite uma mensagem" : "Acesso somente leitura";
  }

  function contatosOrdenados() {
    return [...estado.usuarios].sort((a, b) => {
      const pa = presencaDoUsuario(uidUsuario(a));
      const pb = presencaDoUsuario(uidUsuario(b));
      return ({ ONLINE: 0, AUSENTE: 1, OFFLINE: 2 }[pa] - { ONLINE: 0, AUSENTE: 1, OFFLINE: 2 }[pb]) || nomeUsuario(a).localeCompare(nomeUsuario(b), "pt-BR");
    });
  }

  function renderUsuarios() {
    /* Compatibilidade diagnóstica: Usuarios aguardando vinculo de autenticacao */
    renderConversas();
  }

  function renderConversas() {
    const box = el("chatConversas");
    if (!box) return;
    const busca = String(el("chatBusca")?.value || "").trim().toLowerCase();
    const grupos = estado.conversas.filter(c =>
      ["EQUIPE","GRUPO"].includes(String(c.tipo || "").toUpperCase()) ||
      String(c.subtipo || "").toUpperCase() === "GRUPO"
    );
    const contatos = contatosOrdenados();
    const entradas = [
      ...grupos.map(conversa => ({ tipo: "conversa", conversa, titulo: conversaTitulo(conversa) })),
      ...contatos.map(usuario => ({ tipo: "usuario", usuario, conversa: conversaDiretaDoUsuario(uidUsuario(usuario)), titulo: nomeUsuario(usuario) }))
    ].filter(item => item.titulo.toLowerCase().includes(busca) || String(item.conversa?.ultimaMensagem || "").toLowerCase().includes(busca));
    // Conversas com histórico ficam primeiro, da mensagem mais recente para
    // a mais antiga. Contatos ainda sem conversa conservam a ordem existente.
    const tempo = item => {
      const valor = item.conversa?.ultimaMensagemEm;
      const ms = typeof valor?.toMillis === "function" ? valor.toMillis() : new Date(valor || 0).getTime();
      return Number.isFinite(ms) ? ms : 0;
    };
    entradas.sort((a,b) => tempo(b)-tempo(a));

    const diagnostico = global.IntegroChatService?.obterDiagnosticoUsuarios?.() || {};
    if (el("chatStatus")) {
      el("chatStatus").textContent = entradas.length
        ? `${contatos.length} contato(s) · ${grupos.length} grupo(s)`
        : diagnostico.omitidosSemVinculo ? "Usuarios aguardando vinculo de autenticacao" : "Nenhum contato autorizado disponível";
    }
    box.innerHTML = entradas.length ? entradas.map(item => {
      const conversa = item.conversa;
      const usuario = item.usuario;
      const idUsuario = uidUsuario(usuario);
      const naoLidas = naoLidasDaConversa(conversa);
      const titulo = item.titulo;
      const status = conversa ? statusConversa(conversa).status : presencaDoUsuario(idUsuario);
      const acao = conversa
        ? `data-chat-conversa-id="${esc(conversa.id)}"`
        : `data-chat-contato-id="${esc(idUsuario)}"`;
      const previa = conversa?.ultimaMensagem || (usuario ? "Iniciar conversa" : "Grupo sem mensagens");
      return `<button class="integro-chat-conversa ${conversa?.id === estado.conversaAtual ? "active" : ""} ${naoLidas ? "unread" : ""}" type="button" ${acao}>
        <span class="integro-chat-avatar-wrap"><span class="integro-chat-avatar" data-chat-avatar-uid="${esc(idUsuario)}">${esc(iniciais(titulo))}</span><i class="integro-presenca-dot ${String(status || "OFFLINE").toLowerCase()}"></i></span>
        <span class="integro-chat-conversa-corpo"><span class="integro-chat-conversa-topo"><strong>${esc(titulo)}</strong><small>${esc(formatarHorario(conversa?.ultimaMensagemEm))}</small></span><span class="integro-chat-preview">${esc(previa)}</span></span>
        ${naoLidas ? `<b class="integro-chat-unread-badge">${naoLidas > 99 ? "99+" : naoLidas}</b>` : ""}
      </button>`;
    }).join("") : '<div class="empty">Nenhum contato autorizado disponível.</div>';
    preencherAvataresContatos(box);
    // Delegação preserva ações após cada atualização em tempo real e
    // evita montar código JavaScript a partir de IDs de documentos.
    box.onclick = evento => {
      const botao = evento.target?.closest?.("button.integro-chat-conversa");
      if (!botao || !box.contains(botao)) return;
      if (botao.dataset.chatConversaId) selecionar(botao.dataset.chatConversaId);
      else if (botao.dataset.chatContatoId) abrirDiretaPorId(botao.dataset.chatContatoId);
    };
  }

  function renderMensagens(lista) {
    const box = el("chatMensagens");
    if (!box) return;
    const atual = global.IntegroChatService.usuarioId();
    const posicaoAnterior = box.scrollTop;
    const seguirFim = estado.mensagensConversaId !== estado.conversaAtual || box.scrollHeight - box.clientHeight - posicaoAnterior < 80;
    estado.mensagensConversaId = estado.conversaAtual;
    box.innerHTML = lista.length ? lista.map(m => {
      const imagem = m.tipo === "IMAGEM" && m.imagemUrl
        ? `<a class="integro-chat-foto-link" href="${esc(m.imagemUrl)}" target="_blank" rel="noopener"><img class="integro-chat-foto" src="${esc(m.imagemUrl)}" alt="Foto enviada por ${esc(m.remetenteNome || "usuário")}" loading="lazy"></a>` : "";
      const texto = m.texto ? `<p>${esc(m.texto)}</p>` : "";
      const temporaria = String(m.historicoModo || "").toUpperCase() === "TEMPORARIO" ? '<span class="integro-chat-temporary" title="Mensagem temporária">timer</span>' : "";
      return `<div class="integro-chat-msg ${m.remetenteId === atual ? "mine" : ""}"><div class="integro-chat-msg-meta"><strong>${esc(m.remetenteNome || "Usuário")}</strong><small>${esc(m.remetenteCargo || "")}</small></div>${imagem}${texto}<time>${temporaria}${esc(formatarHorario(m.criadoEm) || m.dataOperacional || "")}</time></div>`;
    }).join("") : '<div class="empty">Nenhuma mensagem nesta conversa.</div>';
    box.scrollTop = seguirFim ? box.scrollHeight : posicaoAnterior;
  }

  function atualizarCabecalho(conversa) {
    const titulo = conversaTitulo(conversa);
    const presenca = statusConversa(conversa);
    if (el("chatTitulo")) el("chatTitulo").textContent = titulo;
    aplicarAvatar(el("chatAvatar"), avatarDoContato(conversa), iniciais(titulo));
    if (el("chatSubtitulo")) el("chatSubtitulo").innerHTML = `<span class="integro-presenca-dot ${String(presenca.status || "OFFLINE").toLowerCase()}"></span>${esc(presenca.rotulo)}`;
  }

  async function atualizar() {
    if (!global.IntegroChatService) return;
    iniciarResumoConversas();
    if (!chatEstaAtivo()) return;
    const root = containerChat();
    if (!root) return;
    montarCompositorSeNecessario(root);
    atualizarPermissaoCompositor();
    const escopo = estado.resumoEscopo;
    if(!escopo)return;
    if(estado.atualizacaoContatos?.escopo===escopo)return estado.atualizacaoContatos.promessa;
    const tentativa={escopo,promessa:null};
    estado.atualizacaoContatos=tentativa;
    tentativa.promessa=(async()=>{
    try {
      const usuarios = await global.IntegroChatService.listarUsuariosDisponiveis();
      // Não renderizar contatos de outra empresa se a seleção mudou
      // durante a leitura assíncrona.
      if (estado.atualizacaoContatos!==tentativa || !chatEstaAtivo() || escopo !== estado.resumoEscopo ||
          escopo !== String(global.IntegroChatService.tenantAtual?.() || "") + ":" +
            String(global.IntegroChatService.usuarioId?.() || "")) return;
      estado.usuarios = usuarios;
      if (!estado.presencaIniciada) {
        estado.presencaIniciada = true;
        estado.unsubPresenca = global.IntegroChatService.iniciarPresenca(lista => {
          estado.presencas = new Map(lista.map(item => [item.usuarioId || item.id, item]));
          renderUsuarios();
          if (estado.conversaAtual) atualizarCabecalho(estado.conversas.find(c => c.id === estado.conversaAtual));
        }, erro => console.warn("Presença do chat indisponível:", erro.message));
      }
      renderUsuarios();
      if (estado.conversaAtual) atualizarCabecalho(estado.conversas.find(c => c.id === estado.conversaAtual));
      if(estado.conversaAtual && !estado.unsubMensagens) await selecionar(estado.conversaAtual);
    } catch (erro) {
      if (estado.atualizacaoContatos===tentativa && chatEstaAtivo() && el("chatStatus")) el("chatStatus").textContent = erro.message || "Falha ao iniciar chat.";
    } finally {
      if(estado.atualizacaoContatos===tentativa)estado.atualizacaoContatos=null;
    }
    })();
    return tentativa.promessa;
  }

  async function abrirDiretaPorId(id) {
    const destino = estado.usuarios.find(u => uidUsuario(u) === id);
    if (!destino) return notificar("Contato indisponível para esta conversa.", "warning");
    const versao = ++estado.selecaoVersao;
    try {
      const conversa = await global.IntegroChatService.criarOuObterConversaDireta(destino);
      if (versao === estado.selecaoVersao && chatEstaAtivo()) await selecionar(conversa.id);
    } catch (erro) {
      if (versao === estado.selecaoVersao) notificar(erro.message || "Falha ao abrir conversa.", "error");
    }
  }
  async function abrirDireta() {
    const id = String(el("chatUsuarioDestino")?.value || "");
    return abrirDiretaPorId(id);
  }
  async function abrirEquipe() {
    try {
      const usuario = global.IntegroChatService.usuarioAtual();
      const equipeId = usuario.equipeId || (Array.isArray(usuario.equipesIds) ? usuario.equipesIds[0] : "");
      const participantes = estado.usuarios.filter(u => u.equipeId === equipeId || (Array.isArray(u.equipesIds) && u.equipesIds.includes(equipeId))).map(uidUsuario);
      await selecionar((await global.IntegroChatService.criarOuObterConversaEquipe(equipeId, participantes)).id);
    } catch (erro) { notificar(erro.message || "Falha ao abrir conversa de equipe.", "error"); }
  }

  async function selecionar(id) {
    if (!id) return;
    estado.selecaoVersao++;
    montarCompositorSeNecessario(containerChat());
    atualizarPermissaoCompositor();
    const input = el("chatTexto");
    if (estado.conversaAtual !== id) {
      if (estado.conversaAtual) estado.rascunhos.set(estado.conversaAtual, input?.value || "");
      cancelarImagem();
      if (input) {
        input.value = estado.rascunhos.get(id) || "";
        ajustarCompositor(input);
      }
      if (el("chatMensagens")) el("chatMensagens").innerHTML = '<div class="empty">Carregando mensagens...</div>';
    }
    estado.conversaAtual = id;
    const versao = ++estado.mensagensVersao;
    const escopo = estado.resumoEscopo;
    containerChat()?.querySelector(".integro-chat")?.classList.add("conversa-aberta");
    atualizarViewportChat();
    renderConversas();
    const conversa = estado.conversas.find(c => c.id === id) || { id };
    atualizarCabecalho(conversa);
    if (estado.unsubMensagens) estado.unsubMensagens();
    try {
      estado.unsubMensagens = global.IntegroChatService.assinarMensagens(id, lista => {
        if (estado.mensagensVersao !== versao || estado.resumoEscopo !== escopo) return;
        renderMensagens(lista);
      }, erro => {
        if (estado.mensagensVersao !== versao || estado.resumoEscopo !== escopo) return;
        if (el("chatMensagens")) el("chatMensagens").innerHTML =
          `<div class="empty">${esc(erro.message || "Falha ao carregar mensagens.")}</div>`;
      });
    } catch (erro) {
      estado.unsubMensagens = null;
      if (el("chatMensagens")) el("chatMensagens").innerHTML =
        `<div class="empty">${esc(erro.message || "Falha ao abrir mensagens.")}</div>`;
      notificar(erro.message || "Falha ao carregar a conversa.", "warning");
    }
    let leituraConfirmada = false;
    try {
      await global.IntegroChatService.marcarComoLida(id);
      leituraConfirmada = true;
    } catch (erro) {
      // Manter o compositor disponível, mas não falsificar a baixa do
      // contador enquanto o Firestore não confirmar a leitura.
      notificar(erro.message || "Não foi possível atualizar a leitura da conversa.", "warning");
    }
    if (estado.mensagensVersao !== versao || estado.resumoEscopo !== escopo) return;
    if (leituraConfirmada) {
      estado.conversasNotificadas.delete(id);
      if (conversa.naoLidasPorUsuario) conversa.naoLidasPorUsuario[global.IntegroChatService.usuarioId()] = 0;
    }
    renderConversas();
    atualizarBadgesChat();
    if(!global.matchMedia?.("(max-width:760px)").matches)el("chatTexto")?.focus();
  }

  function abrirModalGrupo() {
    if (!global.IntegroChatService?.podeCriarGrupo?.()) return notificar("Seu perfil não possui permissão para criar grupos.", "warning");
    const modal = el("chatGrupoModal");
    if (!modal) return;
    estado.modalGrupoAberto = true;
    modal.hidden = false;
    modal.innerHTML = `<div class="integro-chat-group-backdrop" onclick="IntegroChatUI.fecharModalGrupo()"></div><section class="integro-chat-group-card" role="dialog" aria-modal="true" aria-label="Criar grupo"><header><div><h3>Novo grupo</h3><p>Escolha os participantes e o tipo de histórico.</p></div><button type="button" class="icon-btn" onclick="IntegroChatUI.fecharModalGrupo()"><span class="material-symbols-rounded">close</span></button></header><label class="integro-chat-group-name"><span>Nome do grupo</span><input id="chatGrupoNome" maxlength="80" placeholder="Ex.: Financeiro e operação"></label><fieldset class="integro-chat-history"><legend>Histórico das mensagens</legend><label><input type="radio" name="chatGrupoHistorico" value="COMUM" checked><span><strong>Comum</strong><small>As mensagens permanecem disponíveis.</small></span></label><label><input type="radio" name="chatGrupoHistorico" value="TEMPORARIO"><span><strong>Temporário</strong><small>As mensagens expiram após 24 horas.</small></span></label></fieldset><div class="integro-chat-group-participants"><strong>Participantes</strong>${contatosOrdenados().map(usuario => `<label><input type="checkbox" value="${esc(uidUsuario(usuario))}"><span class="integro-chat-avatar mini" data-chat-avatar-uid="${esc(uidUsuario(usuario))}">${esc(iniciais(nomeUsuario(usuario)))}</span><span><b>${esc(nomeUsuario(usuario))}</b><small>${esc(usuario.cargoNome || usuario.cargo || usuario.tipoUsuario || "Usuário")}</small></span></label>`).join("") || '<div class="empty">Nenhum contato autorizado disponível.</div>'}</div><footer><button class="ghost-btn" type="button" onclick="IntegroChatUI.fecharModalGrupo()">Cancelar</button><button id="chatGrupoCriar" class="primary-btn" type="button" onclick="IntegroChatUI.criarGrupo()"><span class="material-symbols-rounded">group_add</span>Criar grupo</button></footer></section>`;
    preencherAvataresContatos(modal);
  }
  function fecharModalGrupo() {
    const modal = el("chatGrupoModal");
    if (modal) { modal.hidden = true; modal.innerHTML = ""; }
    estado.modalGrupoAberto = false;
  }
  async function criarGrupo() {
    const nome = String(el("chatGrupoNome")?.value || "").trim();
    const participantesIds = Array.from(document.querySelectorAll('#chatGrupoModal .integro-chat-group-participants input[type="checkbox"]:checked')).map(input => input.value);
    const historicoModo = document.querySelector('input[name="chatGrupoHistorico"]:checked')?.value || "COMUM";
    const botao = el("chatGrupoCriar");
    if (botao) botao.disabled = true;
    try {
      const conversa = await global.IntegroChatService.criarGrupo({ nome, participantesIds, historicoModo });
      fecharModalGrupo();
      await selecionar(conversa.id);
      notificar("Grupo criado com sucesso.", "success");
    } catch (erro) {
      notificar(erro.message || "Não foi possível criar o grupo.", "error");
    } finally { if (botao) botao.disabled = false; }
  }

  function selecionarImagem(input) {
    const arquivo = input?.files?.[0] || null;
    const preview = el("chatImagemPreview");
    if (!arquivo || !preview) return cancelarImagem();
    if (!String(arquivo.type || "").startsWith("image/") || arquivo.size > 8 * 1024 * 1024) {
      input.value = "";
      return notificar("Selecione uma imagem de até 8 MB.", "warning");
    }
    cancelarImagem();
    estado.arquivoImagem = arquivo;
    const url = URL.createObjectURL(arquivo);
    preview.hidden = false;
    preview.innerHTML = `<img src="${esc(url)}" alt="Prévia da foto"><span><strong>${esc(arquivo.name)}</strong><small>${(arquivo.size / 1024 / 1024).toFixed(1)} MB</small></span><button type="button" class="icon-btn" onclick="IntegroChatUI.cancelarImagem()" aria-label="Remover foto"><span class="material-symbols-rounded">close</span></button>`;
    preview.dataset.objectUrl = url;
  }
  function cancelarImagem() {
    const preview = el("chatImagemPreview");
    if (preview?.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
    if (preview) { preview.hidden = true; preview.innerHTML = ""; delete preview.dataset.objectUrl; }
    if (el("chatImagemInput")) el("chatImagemInput").value = "";
    estado.arquivoImagem = null;
  }
  function toggleEmojis() { if (el("chatEmojiMenu")) el("chatEmojiMenu").hidden = !el("chatEmojiMenu").hidden; }
  function inserirEmoji(emoji) {
    const input = el("chatTexto");
    if (!input) return;
    const inicio = input.selectionStart ?? input.value.length;
    const fim = input.selectionEnd ?? inicio;
    input.value = `${input.value.slice(0, inicio)}${emoji}${input.value.slice(fim)}`;
    input.focus();
    input.setSelectionRange(inicio + emoji.length, inicio + emoji.length);
    ajustarCompositor(input);
  }
  function ajustarCompositor(textarea) {
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(120, Math.max(24, textarea.scrollHeight))}px`;
  }
  function teclaCompositor(event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !global.matchMedia?.("(max-width:760px)")?.matches) {
      event.preventDefault();
      event.currentTarget.closest("form")?.requestSubmit();
    }
  }

  async function enviar(event) {
    event.preventDefault();
    if (estado.enviando) return;
    const input = el("chatTexto");
    if (!estado.conversaAtual) return notificar("Selecione uma conversa.", "warning");
    if (global.IntegroChatService?.podeEnviar?.() === false)
      return notificar("Seu perfil não pode enviar mensagens nesta conversa.", "warning");
    if (!estado.arquivoImagem && !String(input?.value || "").trim()) return;
    const conversaId = estado.conversaAtual;
    const escopo = estado.resumoEscopo;
    const texto = input?.value || "";
    const arquivo = estado.arquivoImagem;
    estado.enviando = true;
    atualizarPermissaoCompositor();
    try {
      if (arquivo) await global.IntegroChatService.enviarImagem(conversaId, arquivo, texto);
      else await global.IntegroChatService.enviarMensagem(conversaId, texto);
      if (estado.resumoEscopo !== escopo) return;
      if (estado.rascunhos.get(conversaId) === texto) estado.rascunhos.delete(conversaId);
      if (estado.conversaAtual !== conversaId || el("chatTexto") !== input) return;
      if (input && input.value === texto) {
        input.value = "";
        ajustarCompositor(input);
      }
      if (estado.arquivoImagem === arquivo) cancelarImagem();
      if (el("chatEmojiMenu")) el("chatEmojiMenu").hidden = true;
    } catch (erro) {
      if (estado.resumoEscopo === escopo) notificar(erro.message || "Falha ao enviar mensagem.", "error");
    } finally {
      estado.enviando = false;
      atualizarPermissaoCompositor();
      if (estado.resumoEscopo === escopo && estado.conversaAtual === conversaId &&
          el("chatTexto") === input && global.IntegroChatService?.podeEnviar?.() !== false) input?.focus();
    }
  }

  function encerrarTudoChat() {
    encerrarDetalhesChat();
    if (estado.unsubConversas) { try { estado.unsubConversas(); } catch (_) {} }
    estado.unsubConversas = null;
    estado.resumoIniciado = false;
    estado.resumoEscopo = "";
    estado.resumoInicialRecebido = false;
    estado.conversasNotificadas.clear();
    estado.conversas = [];
    estado.usuarios = [];
    estado.conversaAtual = "";
    estado.rascunhos.clear();
    if (el("chatTexto")) el("chatTexto").value = "";
    cancelarImagem();
    atualizarBadgesChat();
  }

  global.IntegroChatUI = {
    voltarConversas, atualizar, renderConversas, renderUsuarios, abrirDireta, abrirDiretaPorId, abrirEquipe, selecionar, enviar,
    selecionarImagem, cancelarImagem, atualizarBadgesChat, abrirModalGrupo, fecharModalGrupo, criarGrupo,
    toggleEmojis, inserirEmoji, ajustarCompositor, teclaCompositor, encerrarDetalhes: encerrarDetalhesChat
  };

  document.addEventListener("usuario-validado", () => setTimeout(() => { iniciarResumoConversas(); if (chatEstaAtivo()) atualizar(); }, 120));
  document.addEventListener("integro-tela-alterada", evento => {
    if (["chatInterno", "chat"].includes(evento.detail?.tela)) setTimeout(atualizar, 0);
    else {
      if (estado.conversaAtual) voltarConversas({ restaurarFoco: false });
      encerrarDetalhesChat();
    }
  });
  // Alguns perfis legados trocam a tela via onclick sem emitir
  // "integro-tela-alterada". Após o clique, montar o compositor imediatamente.
  document.addEventListener("click", evento => {
    const botao = evento.target?.closest?.(
      '[data-modulo="chatInterno"],[data-modulo="chat"],button[onclick*="chatInterno"],button[onclick*="(\'chat\')"]'
    );
    if (botao) setTimeout(() => { if (chatEstaAtivo()) atualizar(); }, 0);
  });
  document.addEventListener("DOMContentLoaded", () => setTimeout(() => { iniciarResumoConversas(); if (chatEstaAtivo()) atualizar(); }, 600));
  global.addEventListener?.("beforeunload", encerrarTudoChat);
})(window);
