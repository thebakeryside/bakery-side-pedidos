// Factura electrónica de un pedido (web o WhatsApp). La usan Cocina, «＋ Pedido WhatsApp» y Master → Buscar pedido.
// El precio que ve el cliente YA incluye el IVA: aquí solo se desglosa. Emitir es solo de master (lo revisa la función del servidor).
import { sb, $, money, esc, toast } from "./common.js";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const TOPE_CF = 50; // más de esto exige cédula o RUC (SRI)
const IVA = 0.15;
const digits = (s) => String(s || "").replace(/\D/g, "");
function cedulaOk(c) {
  if (!/^\d{10}$/.test(c) || Number(c.charAt(2)) > 5) return false;
  const prov = Number(c.slice(0, 2)); if (!((prov >= 1 && prov <= 24) || prov === 30)) return false;
  let s = 0; for (let i = 0; i < 9; i++) { let n = Number(c.charAt(i)) * (i % 2 ? 1 : 2); if (n > 9) n -= 9; s += n; }
  return (10 - (s % 10)) % 10 === Number(c.charAt(9));
}
export const idOk = (v) => { const r = digits(v); return r.length === 13 ? r.slice(10) !== "000" && (Number(r.charAt(2)) < 6 ? cedulaOk(r.slice(0, 10)) : /[69]/.test(r.charAt(2))) : cedulaOk(r); };
export const mailOk = (v) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(v || "").trim());
export const sinIva = (total) => { const base = Math.round(total / (1 + IVA) * 100) / 100; return { base, iva: Math.round((total - base) * 100) / 100 }; };

/** Revisa los datos de factura; devuelve el mensaje de error o "" */
export function facturaError({ id, name, email }) {
  if (!idOk(id)) return "Revisa la cédula (10 dígitos) o el RUC (13 dígitos): no es válido.";
  if (!String(name || "").trim()) return "Escribe el nombre o la razón social para la factura.";
  if (!mailOk(email)) return "Escribe el correo donde le llega la factura.";
  return "";
}
export const facturaRow = ({ id, name, email }) => ({ invoice_type: "con_datos", invoice_id_number: digits(id), invoice_name: String(name).trim().slice(0, 120), invoice_email: String(email).trim().toLowerCase().slice(0, 120) });

async function sri(fn, body) {
  const { data } = await sb.auth.getSession();
  let r;
  try {
    r = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${data.session?.access_token || ""}` }, body: JSON.stringify(body) });
  } catch { throw new Error("Sin conexión. Antes de emitir otra vez, cierra y abre esta ventana para ver si la factura ya salió."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || "No pudimos hablar con la facturación. Intenta de nuevo.");
  return j;
}
let master = null;
export async function esMaster() {
  if (master != null) return master;
  const { data } = await sb.auth.getSession(); if (!data.session) return false;
  const { data: p } = await sb.from("profiles").select("is_master").eq("user_id", data.session.user.id).maybeSingle();
  return (master = Boolean(p?.is_master));
}

const EST = { autorizado: "Autorizada por el SRI", recibida: "Recibida: el SRI aún no la autoriza", firmado: "Sin enviar al SRI", error: "El SRI no contestó", devuelta: "Devuelta por el SRI", no_autorizado: "No autorizada por el SRI" };
const msgs = (d) => (Array.isArray(d.mensajes) ? d.mensajes : []).map((m) => [m.mensaje, m.informacionAdicional].filter(Boolean).join(": ")).filter(Boolean).join(" · ");

/** Abre la ventana de la factura de un pedido. onChange se llama si algo cambió. */
export async function abrirFactura(code, onChange = () => {}) {
  let d = $("#facDlg");
  if (!d) { d = document.createElement("dialog"); d.id = "facDlg"; d.className = "rcpt"; document.body.append(d); d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); }
  let changed = false, busy = false;
  d.onclose = () => { if (changed) onChange(); };
  d.oncancel = (e) => { if (busy) e.preventDefault(); };
  const wrap = (html) => { d.innerHTML = `<div style="padding:20px"><div style="display:flex;justify-content:space-between;gap:12px;align-items:center"><h2 class="display" style="font-size:26px;margin:0;white-space:nowrap">Factura ${esc(code)}</h2><button type="button" class="btn small ghost" data-x aria-label="Cerrar">✕</button></div>${html}</div>`; $("[data-x]", d).onclick = () => { if (!busy) d.close(); }; };
  wrap(`<p class="muted">Cargando…</p>`); if (!d.open) d.showModal();

  async function draw(note = "") {
    const [{ data: o, error }, m] = await Promise.all([sb.from("orders").select("*").eq("code", code).single(), esMaster()]);
    if (error) return wrap(`<p class="err">${esc(error.message)}</p>`);
    const { data: docs } = m ? await sb.from("sri_documentos").select("numero,clave_acceso,estado,mensajes,email_enviado_at,email_destino,comprador,created_at").eq("origen", "pedido").eq("origen_id", code).eq("ambiente", "2").order("created_at", { ascending: false }) : { data: [] };
    const doc = (docs || []).find((x) => ["autorizado", "recibida", "firmado", "error"].includes(x.estado)), rechazada = !doc && (docs || [])[0];
    const total = Number(o.total), dv = sinIva(total);
    const cuenta = `<div class="msum" style="margin:14px 0"><div class="line"><span>Valor sin IVA</span><span class="tabnum">${money(dv.base)}</span></div><div class="line"><span>IVA 15 %</span><span class="tabnum">${money(dv.iva)}</span></div><div class="line total"><span>Total</span><span class="tabnum">${money(total)}</span></div><p class="muted small" style="margin:6px 0 0">Es lo mismo que paga el cliente${Number(o.delivery_fee) > 0 ? ", con el envío" : ""}: el IVA ya va dentro del precio.</p></div>`;

    if (doc || o.invoice_no) {
      const ok = !doc || doc.estado === "autorizado";
      wrap(`${note}<p><b>${esc(doc?.numero || o.invoice_no)}</b> · ${esc(doc ? EST[doc.estado] : "Autorizada")}</p>
        ${doc ? `<p class="small">A nombre de <b>${esc(doc.comprador?.razonSocial || "")}</b>${doc.email_enviado_at ? `<br>Enviada a ${esc(doc.email_destino)}` : ok ? "<br>Todavía no se ha enviado por correo." : ""}</p>${!ok && msgs(doc) ? `<p class="small err">${esc(msgs(doc))}</p>` : ""}` : ""}
        ${cuenta}
        ${m && doc ? (ok ? `<div class="row-btns"><button type="button" class="btn primary" data-pdf>Ver PDF</button></div><label class="f" for="facTo">Enviar a este correo</label><div class="row-btns"><input class="in" id="facTo" type="email" value="${esc(doc.email_destino || o.invoice_email || o.customer_email || "")}" style="flex:1;min-width:180px"><button type="button" class="btn" data-send>Enviar</button></div>` : `<button type="button" class="btn primary" data-ask>Preguntar otra vez al SRI</button>`) : ""}
        <p class="err" id="facErr" role="alert"></p>`);
      const run = async (b, f) => { const e = $("#facErr", d), t = b.textContent; e.textContent = ""; busy = b.disabled = true; b.textContent = "Un momento…"; try { await f(); } catch (x) { e.textContent = x.message; } busy = b.disabled = false; b.textContent = t; };
      if ($("[data-pdf]", d)) $("[data-pdf]", d).onclick = (e) => { const w = open("", "_blank"); run(e.currentTarget, async () => { try { const r = await sri("sri", { action: "archivos", clave: doc.clave_acceso }); if (w) w.location = r.pdf; else location.href = r.pdf; } catch (x) { w?.close(); throw x; } }); };
      if ($("[data-send]", d)) $("[data-send]", d).onclick = (e) => run(e.currentTarget, async () => { const to = $("#facTo", d).value.trim(); if (!mailOk(to)) throw new Error("Revisa el correo."); const r = await sri("sri", { action: "reenviar", clave: doc.clave_acceso, para: to }); if (!r.enviado) throw new Error(r.motivo || "No se pudo enviar."); toast(`Factura enviada a ${to}`); });
      if ($("[data-ask]", d)) $("[data-ask]", d).onclick = (e) => run(e.currentTarget, async () => { await sri("sri-pedidos", { action: "consultar", clave: doc.clave_acceso }); changed = true; await draw(); });
      return;
    }

    // todavía sin factura: datos del cliente y emitir
    const con = o.invoice_type === "con_datos" || total > TOPE_CF;
    const falta = o.status === "cancelado" ? "El pedido está cancelado." : o.payment_status !== "pagado" ? "Se puede emitir cuando el pedido esté pagado. Los datos se guardan desde ya."
      : Number(o.balance_due) > 0 && !o.balance_paid_at ? `Se puede emitir cuando se cobre el saldo de ${money(o.balance_due)}. Los datos se guardan desde ya.`
      : Math.abs(Number(o.extra_due || 0)) > 0.004 ? "Primero hay que resolver la diferencia pendiente del pedido." : "";
    wrap(`${note}${rechazada ? `<p class="small err"><b>${esc(rechazada.numero)}: ${esc(EST[rechazada.estado])}.</b> ${esc(msgs(rechazada))} Corrige y vuelve a emitir.</p>` : ""}
      <div class="chips" role="radiogroup" aria-label="Tipo de factura" style="margin:14px 0 6px">
        <label class="chip"><input type="radio" name="facT" value="datos" ${con ? "checked" : ""}> Con datos</label>
        <label class="chip"><input type="radio" name="facT" value="cf" ${con ? "" : "checked"} ${total > TOPE_CF ? "disabled" : ""}> Consumidor final</label></div>
      <div id="facDat"><label class="f" for="facId">Cédula o RUC</label><input class="in" id="facId" inputmode="numeric" maxlength="13" value="${esc(o.invoice_id_number || "")}">
        <label class="f" for="facN">Nombre o razón social</label><input class="in" id="facN" maxlength="120" value="${esc(o.invoice_name || "")}">
        <label class="f" for="facE">Correo para la factura</label><input class="in" id="facE" type="email" maxlength="120" value="${esc(o.invoice_email || o.customer_email || "")}"></div>
      <p class="muted small" id="facCf">${total > TOPE_CF ? "" : "Sin datos del cliente. Una factura a consumidor final no se puede anular ni corregir después."}</p>
      ${total > TOPE_CF ? `<p class="muted small">Pasa de ${money(TOPE_CF)}: necesita cédula o RUC.</p>` : ""}
      ${cuenta}
      ${falta ? `<p class="small">${esc(falta)}</p>` : ""}
      <div class="row-btns"><button type="button" class="btn${falta || !m ? " primary" : ""}" data-save>Guardar datos</button>${m && !falta ? `<button type="button" class="btn primary" data-emit>Emitir factura</button>` : ""}</div>
      ${m ? "" : `<p class="muted small">La factura la emite la cuenta master.</p>`}
      <p class="err" id="facErr" role="alert"></p>`);
    const isCon = () => $('input[name="facT"][value="datos"]', d).checked;
    const emit = $("[data-emit]", d), save = $("[data-save]", d), err = $("#facErr", d);
    let armed = false;
    const disarm = () => { armed = false; if (emit) emit.textContent = "Emitir factura"; };
    const sync = () => { $("#facDat", d).hidden = !isCon(); $("#facCf", d).hidden = isCon(); disarm(); };
    d.querySelectorAll('input[name="facT"]').forEach((r) => (r.onchange = sync)); $("#facDat", d).oninput = disarm; sync();
    const vals = () => ({ id: $("#facId", d).value, name: $("#facN", d).value, email: $("#facE", d).value });
    const guardar = async () => {
      if (isCon()) { const e = facturaError(vals()); if (e) throw new Error(e); }
      const row = isCon() ? facturaRow(vals()) : { invoice_type: "consumidor_final", invoice_id_number: null, invoice_name: null, invoice_email: null };
      const { data: up, error: ue } = await sb.from("orders").update(row).eq("code", code).select("id");
      if (ue || !up?.length) throw new Error("No se pudieron guardar los datos. Intenta de nuevo.");
      changed = true;
    };
    save.onclick = async () => { err.textContent = ""; save.disabled = true; try { await guardar(); toast("Datos de factura guardados"); d.close(); } catch (x) { err.textContent = x.message; } save.disabled = false; };
    if (emit) emit.onclick = async () => {
      err.textContent = "";
      if (isCon()) { const e = facturaError(vals()); if (e) return (err.textContent = e); }
      if (!armed) { armed = true; emit.textContent = `Sí, emitir por ${money(total)}`; return; }
      busy = emit.disabled = save.disabled = true; emit.textContent = "Emitiendo en el SRI…";
      try {
        await guardar();
        const r = await sri("sri-pedidos", { action: "emitir", code });
        const ok = r.estado === "autorizado";
        busy = false;
        await draw(ok ? `<p class="small" style="color:var(--st-ok)"><b>Factura autorizada.</b> ${r.envio?.enviado ? `Enviada a ${esc(r.envio.a)}.` : esc(r.envio?.motivo || "")}</p>` : "");
      } catch (x) { busy = emit.disabled = save.disabled = false; disarm(); err.textContent = x.message; }
    };
  }
  await draw();
}
