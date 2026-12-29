// ========================================
// EQUIPES - MASTER LOCAL ÍNTEGRO
// CRUD de equipes + supervisor + vendedores
// ========================================

// ===============================
// CARREGAR EQUIPES
// ===============================

let carregamentoEquipes = 0;
let formularioEquipeAtual = null;
function contextoEquipes() {
  const usuario = State.getUsuario?.() || {};
  return JSON.stringify([State.getTenantId?.(), usuario.authUid || usuario.uid || usuario.id]);
}

async function carregarEquipes() {
  const generation = ++carregamentoEquipes;
  const context = contextoEquipes();
  try {
    const tenantId = String(State.getTenantId?.() || "");
    if (!tenantId) {
      State.setEquipes?.([]);
      renderEquipes();
      return;
    }
    const snap = await db.collection("equipes").where("clientePlataformaId", "==", tenantId).get();
    if (generation !== carregamentoEquipes || context !== contextoEquipes()) return;
    const equipes = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }))
      .filter(e => String(e.clientePlataformaId || "") === tenantId && e.excluido !== true);
    State.setEquipes?.(equipes);
    renderEquipes();
  } catch (erro) {
    if (generation !== carregamentoEquipes || context !== contextoEquipes()) return;
    console.error("Erro ao carregar equipes:", erro);
    State.setEquipes?.([]);
    renderEquipes();
  }
}

// ===============================
// RENDER EQUIPES
// ===============================

let filtroStatusEquipesEstrutura = "";
function abrirFiltrosEquipesEstrutura(){
  abrirDrawer("Filtros de equipes","Selecione a situação exibida.",'<div class="usuario-form-section"><div class="form-group"><label for="filtroStatusEquipesDrawer">Situação</label><select id="filtroStatusEquipesDrawer"><option value="">TODAS AS EQUIPES</option><option value="ATIVA">ATIVAS</option><option value="INATIVA">INATIVAS</option></select></div></div><div class="drawer-actions usuario-drawer-actions"><button class="ghost-btn" onclick="filtroStatusEquipesEstrutura=\'\';fecharDrawer();renderEquipes()">Limpar</button><button class="primary-btn" onclick="filtroStatusEquipesEstrutura=document.getElementById(\'filtroStatusEquipesDrawer\').value;fecharDrawer();renderEquipes()">Aplicar filtros</button></div>');
  setTimeout(()=>{const c=document.getElementById("filtroStatusEquipesDrawer");if(c)c.value=filtroStatusEquipesEstrutura},0);
}
function escaparEquipe(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, ch =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}

function equipesDoTenant() {
  const tenant = String(State.getTenantId?.() || "");
  return tenant ? (State.getEquipes?.() || []).filter(e =>
    String(e.clientePlataformaId || "") === tenant && e.excluido !== true) : [];
}

function usuariosEquipesDoTenant() {
  const tenant = String(State.getTenantId?.() || "");
  return tenant ? (State.getUsuarios?.() || []).filter(u =>
    String(u.clientePlataformaId || u.empresaId || u.tenantId || "") === tenant) : [];
}

function podeCriarEquipeEstrutura(){
  const usuario=State.getUsuario?.()||{};
  const perfil=String(window.IntegroAcesso?.acessoUsuario?.(usuario)?.perfil||usuario.cargoChave||usuario.tipoUsuario||"").toLowerCase();
  return Boolean(State.getTenantId?.()&&["master_local","gerente"].includes(perfil)&&usuario.ativo!==false&&usuario.acessoLiberado!==false&&!window.IntegroV27Session?.emRevisao?.());
}

function renderEquipes() {
  const criar=document.getElementById("btnCriarEquipeEstrutura");
  if(criar)criar.hidden=!podeCriarEquipeEstrutura();
  const el = document.getElementById("listaEquipes");
  if (!el) return;
  const todas = equipesDoTenant();
  const usuarios = usuariosEquipesDoTenant();
  const termo = String(document.getElementById("buscaEquipes")?.value || "").trim().toLowerCase();
  const equipes = todas.filter(e => {
    const ativo = e.ativo !== false && String(e.status || "ATIVA").toUpperCase() !== "INATIVA";
    return (!filtroStatusEquipesEstrutura || (filtroStatusEquipesEstrutura === "ATIVA" ? ativo : !ativo)) &&
      (!termo || [e.nome,e.supervisorNome,e.descricao].some(v => String(v || "").toLowerCase().includes(termo)));
  });
  const ativas = todas.filter(e => e.ativo !== false &&
    String(e.status || "ATIVA").toUpperCase() !== "INATIVA").length;
  const semSupervisor = todas.filter(e => !e.supervisorId && !e.supervisorAuthUid && !e.supervisorNome).length;
  const vinculados = usuarios.filter(u => u.equipeId ||
    (u.equipesIds || u.equipeIds || []).length).length;
  const host = document.getElementById("equipesIndicadores");
  if (host) host.innerHTML = [["hub","Total",todas.length],["verified","Ativas",ativas],
    ["block","Inativas",todas.length - ativas],["person_alert","Sem supervisor",semSupervisor],
    ["groups","Usuários vinculados",vinculados]].map(([i,r,v]) =>
      '<div class="estrutura-kpi"><span class="material-symbols-rounded" aria-hidden="true">'+i+
      '</span><div><small>'+r+'</small><strong>'+v+
      '</strong></div></div>').join("");
  const resumo = document.getElementById("equipesFiltroResumo");
  if (resumo) resumo.textContent = filtroStatusEquipesEstrutura || "Todas as equipes";
  const contador = document.getElementById("equipesContador");
  if (!equipes.length) {
    el.innerHTML = '<div class="estrutura-empty"><span class="material-symbols-rounded">hub</span><strong>Nenhuma equipe encontrada</strong><p>Ajuste a pesquisa ou crie uma nova equipe.</p></div>';
    el.onclick = null;
    if (contador) contador.textContent = "0 equipes exibidas";
    return;
  }
  const linhas = equipes.map(e => {
    const ativo = e.ativo !== false && String(e.status || "ATIVA").toUpperCase() !== "INATIVA";
    const uv = usuarios.filter(u => u.equipeId === e.id ||
      (Array.isArray(u.equipesIds) && u.equipesIds.includes(e.id)) ||
      (Array.isArray(e.vendedoresIds) && e.vendedoresIds.includes(u.id))).length;
    const vendedores = Number(e.quantidadeVendedores || 0) ||
      (Array.isArray(e.vendedoresIds) ? e.vendedoresIds.length : 0);
    const id = escaparEquipe(e.id);
    return `<tr><td data-label="Equipe"><div class="estrutura-identidade">
      <span class="usuario-avatar">${escaparEquipe(String(e.nome || "E").slice(0,2).toUpperCase())}</span>
      <div><strong>${escaparEquipe(e.nome || "Equipe sem nome")}</strong>
      <small>${escaparEquipe(e.descricao || "Sem descrição")}</small></div></div></td>
      <td data-label="Supervisor">${escaparEquipe(e.supervisorNome || "Não definido")}</td>
      <td data-label="Vendedores">${vendedores}</td><td data-label="Usuários">${uv}</td>
      <td data-label="Status"><span class="usuario-status ${ativo ? "is-success" : "is-danger"}">${ativo ? "ATIVA" : "INATIVA"}</span></td>
      <td data-label="Ações"><div class="usuario-table-actions">
        <button type="button" class="ghost-btn" data-equipe-acao="editar" data-equipe-id="${id}">Editar</button>
        <button type="button" class="ghost-btn" data-equipe-acao="gerenciar" data-equipe-id="${id}">Gerenciar</button>
        <button type="button" class="${ativo ? "danger-btn" : "success-btn"} usuario-action-muted" data-equipe-acao="status" data-equipe-ativo="${!ativo}" data-equipe-id="${id}">${ativo ? "Desativar" : "Ativar"}</button>
        <button type="button" class="danger-btn usuario-action-muted" data-equipe-acao="excluir" data-equipe-id="${id}">Excluir</button>
      </div></td></tr>`;
  }).join("");
  el.innerHTML = '<div class="estrutura-table-scroll"><table class="estrutura-table" aria-label="Equipes"><thead><tr><th scope="col">Equipe</th><th scope="col">Supervisor</th><th scope="col">Vendedores</th><th scope="col">Usuários</th><th scope="col">Status</th><th scope="col">Ações</th></tr></thead><tbody>'+linhas+'</tbody></table></div>';
  if (contador) contador.textContent = equipes.length+' equipe'+(equipes.length===1?'':'s')+
    ' exibida'+(equipes.length===1?'':'s');
  el.onclick = event => {
    const botao = event.target?.closest?.("button[data-equipe-acao][data-equipe-id]");
    if (!botao || !el.contains(botao)) return;
    const id = botao.dataset.equipeId;
    switch (botao.dataset.equipeAcao) {
      case "editar": return abrirEditarEquipe(id);
      case "gerenciar": return abrirGerenciarEquipe(id);
      case "status": return alterarStatusEquipe(id,botao.dataset.equipeAtivo === "true");
      case "excluir": return excluirEquipe(id);
      default: return;
    }
  };
}
// FORMUL// FORMULÁRIO EQUIPE
// ===============================

function abrirNovaEquipe() {
  formularioEquipeAtual = { context: contextoEquipes(), id: "", ref: db.collection("equipes").doc(), saving: false };
  abrirDrawer(
    "Nova equipe",
    "Crie uma equipe, unidade ou grupo operacional.",
    formularioEquipe()
  );
  document.getElementById("salvarEquipeBtn")?.addEventListener("click", () => salvarEquipe());
}

function abrirEditarEquipe(id) {
  const equipe = equipesDoTenant().find(e => String(e.id) === String(id));

  if (!equipe) {
    notificarIntegro("Equipe não encontrada.");
    return;
  }

  formularioEquipeAtual = { context: contextoEquipes(), id: String(id), ref: db.collection("equipes").doc(id), saving: false };

  abrirDrawer(
    "Editar equipe",
    "Atualize os dados principais da equipe.",
    formularioEquipe(equipe)
  );
  document.getElementById("salvarEquipeBtn")?.addEventListener("click", () => salvarEquipe(id));
}

function formularioEquipe(equipe = null) {
  return `
    <div class="form-grid">
      <div class="form-group full">
        <label>Nome da equipe</label>
        <input id="equipeNome" placeholder="Ex: Norte, Centro, Cobrança 01" value="${escaparEquipe(equipe?.nome || "")}">
      </div>

      <div class="form-group full">
        <label>Descrição</label>
        <input id="equipeDescricao" placeholder="Descrição interna da equipe" value="${escaparEquipe(equipe?.descricao || "")}">
      </div>

      <div class="form-group">
        <label>Status</label>
        <select id="equipeStatus">
          <option value="ATIVA" ${String(equipe?.status || "ATIVA").toUpperCase() === "ATIVA" ? "selected" : ""}>ATIVA</option>
          <option value="INATIVA" ${String(equipe?.status || "").toUpperCase() === "INATIVA" ? "selected" : ""}>INATIVA</option>
        </select>
      </div>

      <div class="form-group">
        <label>Cor visual</label>
        <select id="equipeCor">
          <option value="#ff8a00" ${equipe?.cor === "#ff8a00" ? "selected" : ""}>Laranja ÍNTEGRO</option>
          <option value="#1683ff" ${equipe?.cor === "#1683ff" ? "selected" : ""}>Azul</option>
          <option value="#16c784" ${equipe?.cor === "#16c784" ? "selected" : ""}>Verde</option>
          <option value="#8b5cf6" ${equipe?.cor === "#8b5cf6" ? "selected" : ""}>Roxo</option>
          <option value="#ff405d" ${equipe?.cor === "#ff405d" ? "selected" : ""}>Vermelho</option>
        </select>
      </div>
    </div>

    <div class="drawer-actions">
      <button type="button" class="primary-btn drawer-primary" id="salvarEquipeBtn">
        ${equipe ? "Salvar alterações" : "Criar equipe"}
      </button>
    </div>
  `;
}

async function salvarEquipe(id = null) {
  const form = formularioEquipeAtual;
  if (!form || form.context !== contextoEquipes() || form.id !== String(id || "")) {
    notificarIntegro("Reabra o formulário na empresa selecionada antes de salvar.");
    return false;
  }
  if (form.saving) return false;
  const button = document.getElementById("salvarEquipeBtn");
  form.saving = true;
  if (button) button.disabled = true;
  try {
    const usuario = State.getUsuario ? State.getUsuario() : {};
    const tenantId = String(State.getTenantId?.() || "");
    if (!tenantId || (id && !equipesDoTenant().some(e => String(e.id) === String(id))))
      throw new Error("Equipe fora do escopo da empresa selecionada.");

    const nome = document.getElementById("equipeNome").value.trim();
    const descricao = document.getElementById("equipeDescricao").value.trim();
    const status = document.getElementById("equipeStatus").value;
    const cor = document.getElementById("equipeCor").value;

    if (!nome) {
      notificarIntegro("Informe o nome da equipe.");
      return;
    }

    const ativo = status === "ATIVA";

    const dados = {
      nome,
      descricao,
      status,
      ativo,
      cor,
      clientePlataformaId: tenantId,
      empresaId: tenantId,
      empresaNome: usuario?.clientePlataformaNome || usuario?.empresaNome || "",
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(),
      atualizadoPorUid: usuario?.authUid || "",
      atualizadoPorNome: usuario?.nome || usuario?.email || ""
    };

    const created = await db.runTransaction(async tx => {
      if (form.context !== contextoEquipes()) throw new Error("Sessão ou empresa alterada durante o salvamento.");
      const snap = await tx.get(form.ref);
      if (form.context !== contextoEquipes()) throw new Error("Sessão ou empresa alterada durante o salvamento.");
      if (snap.exists) {
        if (String(snap.data().clientePlataformaId || "") !== tenantId || snap.data().excluido === true)
          throw new Error("Equipe fora do escopo da empresa selecionada.");
        tx.update(form.ref, dados);
        return false;
      }
      if (id) throw new Error("Equipe não encontrada.");
      tx.set(form.ref, {
        ...dados,
        supervisorId: "",
        supervisorNome: "",
        supervisorEmail: "",
        vendedoresIds: [],
        quantidadeVendedores: 0,
        criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
        criadoPorUid: usuario?.authUid || "",
        criadoPorNome: usuario?.nome || usuario?.email || ""
      });
      return true;
    }).catch(async error => {
      // A leitura de uma equipe ainda inexistente pode ser negada pelas
      // Rules. O create continua protegido e usa o mesmo ID na retentativa.
      if (id || String(error.code || "").replace(/^firestore\//, "") !== "permission-denied") throw error;
      if (form.context !== contextoEquipes()) throw new Error("Sessão ou empresa alterada durante o salvamento.");
      // Não escrever vínculos vazios em um create de resultado incerto.
      await form.ref.set({
        ...dados, criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
        criadoPorUid: usuario?.authUid || "", criadoPorNome: usuario?.nome || usuario?.email || ""
      }, { merge: true });
      return true;
    });
    if (formularioEquipeAtual !== form || form.context !== contextoEquipes()) return true;
    notificarIntegro(created ? "Equipe criada com sucesso." : "Equipe atualizada com sucesso.");

    fecharDrawer();
    await carregarEquipes();
    return true;

  } catch (erro) {
    if (formularioEquipeAtual !== form || form.context !== contextoEquipes()) return false;
    console.error("Erro ao salvar equipe:", erro);
    notificarIntegro("Erro ao salvar equipe: " + erro.message);
    return false;
  } finally {
    form.saving = false;
    if (button?.isConnected) button.disabled = false;
  }
}

// ===============================
// GERENCIAR EQUIPE
// ===============================

function abrirGerenciarEquipe(id) {
  const equipe = equipesDoTenant().find(e => String(e.id) === String(id));

  if (!equipe) {
    notificarIntegro("Equipe não encontrada.");
    return;
  }

  abrirDrawer(
    "Gerenciar equipe",
    equipe.nome || "Equipe",
    formularioGerenciarEquipe(equipe)
  );
  document.getElementById("salvarGerenciamentoEquipeBtn")?.addEventListener("click",
    () => salvarGerenciamentoEquipe(id));
}

function formularioGerenciarEquipe(equipe) {
  const usuarios = usuariosEquipesDoTenant();

  const supervisores = usuarios.filter(u =>
    String(u.tipoUsuario || "").toLowerCase() === "supervisor" ||
    String(u.cargoNome || "").toLowerCase().includes("supervisor")
  );

  const vendedores = usuarios.filter(u =>
    String(u.tipoUsuario || "").toLowerCase() === "vendedor" ||
    String(u.cargoNome || "").toLowerCase().includes("vendedor") ||
    String(u.cargoNome || "").toLowerCase().includes("vendas")
  );

  const supervisorOptions = supervisores.length
    ? supervisores.map(s => `
        <option value="${escaparEquipe(s.id)}" ${equipe.supervisorId === s.id ? "selected" : ""}>
          ${escaparEquipe(s.nomeCompleto || s.nome || s.email)}
        </option>
      `).join("")
    : `<option value="">Nenhum supervisor disponível</option>`;

  const vendedoresSelecionados = Array.isArray(equipe.vendedoresIds)
    ? equipe.vendedoresIds
    : [];

  const vendedoresHtml = vendedores.length
    ? vendedores.map(v => {
        const checked =
          vendedoresSelecionados.includes(v.id) ||
          v.equipeId === equipe.id;

        return `
          <label class="team-user-check">
            <input type="checkbox" class="equipeVendedorCheck" value="${escaparEquipe(v.id)}" ${checked ? "checked" : ""}>
            <span>
              <strong>${escaparEquipe(v.nomeCompleto || v.nome || v.email)}</strong>
              <small>${escaparEquipe(v.email || "")}</small>
            </span>
          </label>
        `;
      }).join("")
    : `<div class="placeholder">Nenhum vendedor disponível.</div>`;

  return `
    <div class="form-grid">
      <div class="form-group full">
        <label>Supervisor responsável</label>
        <select id="equipeSupervisorId">
          <option value="">Sem supervisor</option>
          ${supervisorOptions}
        </select>
      </div>
    </div>

    <div class="team-box">
      <div class="team-box-title">Vendedores da equipe</div>
      ${vendedoresHtml}
    </div>

    <div class="drawer-actions">
      <button type="button" class="primary-btn drawer-primary" id="salvarGerenciamentoEquipeBtn">
        Salvar equipe
      </button>
    </div>
  `;
}

async function salvarGerenciamentoEquipe(id) {
  try {
    const equipe = equipesDoTenant().find(e => String(e.id) === String(id));
    const usuarios = usuariosEquipesDoTenant();

    if (!equipe) {
      notificarIntegro("Equipe não encontrada.");
      return;
    }

    const supervisorId = document.getElementById("equipeSupervisorId")?.value || "";
    const supervisor = usuarios.find(u => String(u.id) === String(supervisorId));
    if (supervisorId && (!supervisor || !(String(supervisor.tipoUsuario || "").toLowerCase() === "supervisor" ||
      String(supervisor.cargoNome || "").toLowerCase().includes("supervisor"))))
      throw new Error("Supervisor de destino não pertence a esta empresa ou não é elegível.");

    const vendedoresIds = [...new Set(Array.from(
      document.querySelectorAll(".equipeVendedorCheck:checked")).map(input => input.value))];
    const elegiveis = new Set(usuarios.filter(u =>
      String(u.tipoUsuario || "").toLowerCase() === "vendedor" ||
      String(u.cargoNome || "").toLowerCase().includes("vendedor") ||
      String(u.cargoNome || "").toLowerCase().includes("vendas")).map(u => String(u.id)));
    if (vendedoresIds.some(idVendedor => !elegiveis.has(String(idVendedor))))
      throw new Error("A seleção contém vendedor não autorizado para esta empresa.");

    const batch = db.batch();

    batch.update(db.collection("equipes").doc(id), {
      supervisorId: supervisorId || "",
      supervisorNome: supervisor?.nomeCompleto || supervisor?.nome || "",
      supervisorEmail: supervisor?.email || "",
      vendedoresIds,
      quantidadeVendedores: vendedoresIds.length,
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });

    usuarios.forEach(u => {
      const eraDaEquipe = u.equipeId === id;
      const deveSerDaEquipe = vendedoresIds.includes(u.id) || supervisorId === u.id;

      if (eraDaEquipe || deveSerDaEquipe) {
        const userRef = db.collection("usuarios").doc(u.id);

        if (deveSerDaEquipe) {
          batch.update(userRef, {
            equipeId: id,
            equipeNome: equipe.nome || "",
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
          });
        } else {
          batch.update(userRef, {
            equipeId: "",
            equipeNome: "",
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      }
    });

    await batch.commit();

    notificarIntegro("Equipe atualizada com sucesso.");

    fecharDrawer();

    if (typeof carregarTudoMasterLocal === "function") {
      await carregarTudoMasterLocal();
    } else {
      await carregarEquipes();
    }

  } catch (erro) {
    console.error("Erro ao gerenciar equipe:", erro);
    notificarIntegro("Erro ao gerenciar equipe: " + erro.message);
  }
}

// ===============================
// STATUS / EXCLUSÃO
// ===============================

async function alterarStatusEquipe(id, ativo) {
  try {
    if (!equipesDoTenant().some(e => String(e.id) === String(id)))
      throw new Error("Equipe fora do escopo da empresa selecionada.");
    await db.collection("equipes").doc(id).update({
      ativo,
      status: ativo ? "ATIVA" : "INATIVA",
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    });

    await carregarEquipes();

  } catch (erro) {
    console.error("Erro ao alterar status da equipe:", erro);
    notificarIntegro("Erro ao alterar status da equipe: " + erro.message);
  }
}

async function excluirEquipe(id) {
  try {
    const usuarios = usuariosEquipesDoTenant();
    const equipe = equipesDoTenant().find(e => String(e.id) === String(id));
    if (!equipe) return notificarIntegro("Equipe não encontrada nesta empresa.");
    const usuariosVinculados = usuarios.filter(u =>
      String(u.equipeId) === String(id) ||
      (u.equipesIds || u.equipeIds || []).some(equipeId => String(equipeId) === String(id))
    ).length;
    const vendedoresVinculados = Array.isArray(equipe.vendedoresIds) ? equipe.vendedoresIds.length : 0;
    const totalVinculados = Math.max(usuariosVinculados, vendedoresVinculados);
    if (totalVinculados > 0)
      return notificarIntegro("Não é possível excluir esta equipe. Existem " +
        totalVinculados + " usuário(s) vinculados. Remova os vínculos antes de excluir.");
    if (!confirm("Deseja excluir a equipe '" + (equipe.nome || "sem nome") +
      "'?\n\nA exclusão é lógica e preserva o histórico operacional para auditoria.")) return;
    // A regra de segurança bloqueia DELETE físico de equipes.
    // Arquivar preserva caixa, vendas e trilha operacional.
    await db.collection("equipes").doc(id).update({
      excluido: true,
      ativo: false,
      status: "INATIVA",
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(),
      excluidoEm: firebase.firestore.FieldValue.serverTimestamp(),
      excluidoPorUid: State.getUsuario?.()?.authUid || ""
    });
    notificarIntegro("Equipe excluída logicamente. Histórico preservado.");
    await carregarEquipes();
  } catch (erro) {
    console.error("Erro ao excluir equipe:", erro);
    notificarIntegro("Erro ao excluir equipe: " + erro.message);
  }
}

// ===============================
// EXPORTAR GLOBAL
// ===============================

window.carregarEquipes = carregarEquipes;
window.renderEquipes = renderEquipes;
window.abrirNovaEquipe = abrirNovaEquipe;
window.abrirEditarEquipe = abrirEditarEquipe;
window.salvarEquipe = salvarEquipe;
window.abrirGerenciarEquipe = abrirGerenciarEquipe;
window.salvarGerenciamentoEquipe = salvarGerenciamentoEquipe;
window.alterarStatusEquipe = alterarStatusEquipe;
window.excluirEquipe = excluirEquipe;
