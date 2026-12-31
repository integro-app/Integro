(function (global) {
  "use strict";

  function text(value) { return String(value == null ? "" : value).trim(); }
  function key(value) { return text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
  function upper(value) { return text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(); }
  function esc(value) { return text(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function db() { return global.db || global.firebase?.firestore?.(); }
  function user() { return global.State?.getUsuario?.() || global.usuarioLogado || global.currentUserData || {}; }
  function access(usuario = user()) { return global.IntegroAcesso?.acessoUsuario?.(usuario) || { perfil: "", tenantId: "", usuarioId: "", authUid: "", equipeIds: [] }; }
  function tenant() { return text(global.State?.getTenantId?.() || access().tenantId); }
  function today() { return global.IntegroOperacional?.hojeSP?.() || new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); }
  function addDays(date, days) {
    if (global.IntegroOperacional?.adicionarDiasSP) return global.IntegroOperacional.adicionarDiasSP(date, days);
    const base = new Date(`${date}T12:00:00`); base.setDate(base.getDate() + Number(days || 0)); return base.toISOString().slice(0, 10);
  }
  const brMoney = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const dateOnly = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
  const dateAndTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo" });
  function moneyCents(value) {
    const cents = Math.round(Number(value || 0));
    return global.IntegroOperacional?.centavosParaMoeda?.(cents) || brMoney.format(cents / 100);
  }
  function money(value) { return brMoney.format(Number(value || 0)); }
  function docData(doc) { return { id: doc.id, ...doc.data() }; }
  function timestamp(value) {
    if (!value) return "";
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
    if (typeof value.toDate === "function") {
      const date = value.toDate();
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : "";
    }
    const seconds = value.seconds ?? value._seconds;
    if (Number.isFinite(Number(seconds))) return new Date(Number(seconds) * 1000).toISOString();
    if (typeof value === "number" && Number.isFinite(value)) return new Date(value > 1e12 ? value : value * 1000).toISOString();
    const raw = text(value);
    const isoDay = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDay) return `${isoDay[1]}-${isoDay[2]}-${isoDay[3]}T12:00:00-03:00`;
    const firestore = raw.match(/Timestamp\(seconds=(\d+)/i);
    if (firestore) return new Date(Number(firestore[1]) * 1000).toISOString();
    const br = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (br) return `${br[3]}-${br[2]}-${br[1]}T${br[4] || "00"}:${br[5] || "00"}:${br[6] || "00"}`;
    const parsed = new Date(raw);
    if (raw && !Number.isNaN(parsed.getTime())) return parsed.toISOString();
    return raw;
  }
  function dateValue(item = {}) {
    const candidates = [item.dataOperacional, item.data, item.dataHora, item.criadoEmTexto, item.createdAt, item.criadoEm, item.atualizadoEm, item.atualizadoEmTexto];
    for (const candidate of candidates) {
      const value = timestamp(candidate);
      if (value) return value.slice(0, 19);
    }
    return "";
  }
  function dateLabel(item = {}, withTime = true) {
    const iso = typeof item === "object" && !(item instanceof Date) ? dateValue(item) : timestamp(item);
    if (!iso) return "";
    const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
    if (Number.isNaN(date.getTime())) return text(iso);
    return (withTime ? dateAndTime : dateOnly).format(date);
  }
  function can(permission, context = {}) { return global.IntegroAcesso?.pode?.(user(), permission, context) === true; }
  function notify(message, type = "info") {
    if (global.UIHelpers?.alerta) return global.UIHelpers.alerta(message, type);
    if (global.notificarIntegro) return global.notificarIntegro(message);
    console[type === "err" ? "error" : "log"](message);
  }
  function openDrawer(title, subtitle, html) {
    if (typeof global.abrirDrawerMaster === "function") return global.abrirDrawerMaster(title, subtitle, html);
    if (typeof global.abrirDrawerOperacional === "function") return global.abrirDrawerOperacional(title, subtitle, html);
    if (typeof global.abrirDrawer === "function") return global.abrirDrawer(title, subtitle, html);
    notify(`${title}${subtitle ? ` — ${subtitle}` : ""}`);
  }
  function closeDrawer() { global.fecharDrawer?.(); global.fecharDrawerMaster?.(); global.fecharDrawerOperacional?.(); }

  function idadeCivil(nascimento,now=new Date()){
    const raw=typeof nascimento==="string"?nascimento.trim():"";
    const birth=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if(!birth)return null;
    const d=new Date(raw+"T12:00:00Z");
    if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==raw)return null;
    const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now).map(p=>[p.type,p.value]));
    const hoje=parts.year+"-"+parts.month+"-"+parts.day;
    if(raw>hoje)return null;
    let age=Number(parts.year)-Number(birth[1]);
    if(hoje.slice(5)<raw.slice(5))age--;
    return age>=0&&age<=130?age:null;
  }
  // Segunda confirmação do ÍNTEGRO: nenhuma operação é executada ao cancelar.
  function confirmDecision({action,message,reasonRequired=false,reason=""}={}){
    if(document.getElementById("igApprovalConfirmation"))return Promise.resolve(null);
    return new Promise(resolve=>{
      const dlg=document.createElement("dialog");dlg.id="igApprovalConfirmation";dlg.className="ig-approval-confirm";
      dlg.setAttribute("aria-labelledby","igApprovalConfirmTitle");
      dlg.innerHTML=`<form><header><h3 id="igApprovalConfirmTitle">${esc(action||"Confirmar decisão")}</h3></header><div class="ig-approval-confirm-body"><p>${esc(message||"Deseja confirmar a decisão?")}</p>${reasonRequired?'<label>Motivo<textarea name="motivo" required rows="3" minlength="3" maxlength="1200"></textarea></label>':""}</div><footer><button type="button" class="ghost-btn" data-no>Não</button><button type="submit" class="primary-btn">Sim</button></footer></form>`;
      const motive=dlg.querySelector("textarea");if(motive)motive.value=reason;
      let finished=false;const done=value=>{if(finished)return;finished=true;dlg.close();dlg.remove();resolve(value);};
      dlg.querySelector("[data-no]").onclick=()=>done(null);
      dlg.addEventListener("cancel",event=>{event.preventDefault();done(null);});
      dlg.querySelector("form").onsubmit=event=>{event.preventDefault();const text=motive?.value.trim()||"";if(reasonRequired&&text.length<3){motive.setCustomValidity("Informe ao menos três caracteres.");motive.reportValidity();return;}done({motivo:text});};
      motive?.addEventListener("input",()=>motive.setCustomValidity(""));
      document.body.append(dlg);dlg.showModal();dlg.querySelector("[data-no]").focus();
    });
  }

  async function queryTenant(collection, options = {}) {
    const database = options.db || db();
    const tenantId = options.tenantId || tenant();
    if (!database || !tenantId) return [];
    const initialTenant = tenant(), initialUid = access().authUid;
    const checkSession = () => {
      if (tenant() !== initialTenant || access().authUid !== initialUid)
        throw new Error("Sessão ou empresa alterada durante a consulta. Atualize a tela.");
    };
    let ref = database.collection(collection).where("clientePlataformaId", "==", tenantId);
    if (options.where) {
      for (const [field, operator, value] of options.where) {
        if (value === undefined || value === null || value === "") continue;
        ref = ref.where(field, operator || "==", value);
      }
    }
    if (options.paginate !== true) {
      const query=ref.limit(options.limit || 1000);
      const snap = await (options.source?query.get({source:options.source}):query.get());
      checkSession();
      return snap.docs.map(docData).filter(item => item.excluido !== true);
    }
    const documentId = global.firebase?.firestore?.FieldPath?.documentId?.();
    if (!documentId) throw new Error("Paginação Firestore indisponível.");
    const pageSize = Math.min(Math.max(Number(options.pageSize) || 500, 1), 500);
    const docs = [];
    let last = null;
    while (true) {
      checkSession();
      let pageRef = ref.orderBy(documentId).limit(pageSize);
      if (last) pageRef = pageRef.startAfter(last);
      const snap = await (options.source?pageRef.get({source:options.source}):pageRef.get());
      checkSession();
      docs.push(...snap.docs);
      if (snap.size < pageSize) break;
      last = snap.docs[snap.docs.length - 1];
    }
    return docs.map(docData).filter(item => item.excluido !== true);
  }

  async function queryScope(collection, options = {}) {
    const a = access();
    let scopes;
    if (a.perfil === "vendedor") scopes = [
      ["vendedorAuthUid", "==", a.authUid], ["vendedorUid", "==", a.authUid],
      ["uid", "==", a.authUid], ["vendedorId", "==", a.usuarioId], ["usuarioId", "==", a.usuarioId]
    ].filter(([, , value]) => value);
    else if (a.perfil === "supervisor") {
      scopes = [];
      const teams = a.equipeIds || [];
      for (let i = 0; i < teams.length; i += 10) {
        const block = teams.slice(i, i + 10);
        scopes.push(["equipeId", block.length === 1 ? "==" : "in", block.length === 1 ? block[0] : block]);
      }
    } else if (a.perfil === "captador") scopes = [
      ["captadorId", "==", a.usuarioId], ["indicadoPorId", "==", a.usuarioId], ["criadoPor", "==", a.usuarioId],
      ["captadorId", "==", a.authUid], ["indicadoPorId", "==", a.authUid], ["criadoPor", "==", a.authUid]
    ].filter(([, , value]) => value);
    else return queryTenant(collection, options);
    const tenantId = options.tenantId || tenant();
    const map = new Map();
    let completed = 0, denied = null;
    // Variantes independentes do mesmo escopo: três leituras por onda.
    // Nunca retornar um total parcial; preservar a ordem e o tratamento de
    // permissões dos aliases legados. Validar a sessão antes/depois de cada onda.
    const check = () => {
      if (tenant() !== tenantId || access().authUid !== a.authUid)
        throw new Error("Sessão ou empresa alterada durante a consulta.");
    };
    for (let i = 0; i < scopes.length; i += 3) {
      check();
      const batch = await Promise.all(scopes.slice(i, i + 3).map(async scope => {
        check();
        try {
          const rows = await queryTenant(collection, { ...options, tenantId, where: [...(options.where || []), scope] });
          return { rows };
        } catch (error) {
          if (a.perfil === "supervisor" || String(error.code || "").replace(/^firestore\//, "") !== "permission-denied") throw error;
          return { denied: error };
        }
      }));
      check();
      for (const result of batch) {
        if (result.denied) denied = result.denied;
        else { result.rows.forEach(item => map.set(item.id, item)); completed++; }
      }
    }
    if (!completed && denied) throw denied;
    return [...map.values()];
  }

  function detailsHtml(item = {}) { return `<div class="unified-drawer-grid">${Object.entries(item).filter(([, value]) => typeof value !== "function").map(([name, value]) => `<div class="unified-drawer-row"><b>${esc(name)}</b><span>${esc(typeof value === "object" && value !== null ? JSON.stringify(value) : value)}</span></div>`).join("")}</div>`; }

  global.IntegroModuloUtils = Object.freeze({ text, key, upper, esc, db, user, access, tenant, today, addDays, moneyCents, money, docData, timestamp, dateValue, dateLabel, can, notify, openDrawer, closeDrawer, confirmDecision, idadeCivil, queryTenant, queryScope, detailsHtml });
})(typeof window !== "undefined" ? window : globalThis);
