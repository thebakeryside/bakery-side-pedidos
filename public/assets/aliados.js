// Portal /aliados: tiendas y cafeterías que venden TBS (primero: Tienda Dima's Fuel).
// · Equipo: entra con el enlace de la persona titular (/aliados?k=<clave>), anota cada día lo vendido y ve el stock.
// · Titular: entra con su cuenta, se registra (RUC, dirección, acuerdo firmado) y es la ÚNICA que pide: cada pedido pide su PIN.
// · Todo es semanal: un día fijo de entrega, cierre 48 h antes, pedido mínimo. Recomendación según lo que se vende.
// Todo pasa por las funciones partner_* de la base de datos (migración 065).
import { sb, $, esc, money, toast, waNum } from "./common.js";

const TERMS_VERSION = "2026-12-06";
const KEY_NAME = "tbs_aliado_key", WHO_NAME = "tbs_aliado_quien";
const WA_TBS = "593980726717";
const DOW = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

let key = new URLSearchParams(location.search).get("k");
try {
  if (key) { localStorage.setItem(KEY_NAME, key); history.replaceState(null, "", "/aliados"); }
  else key = localStorage.getItem(KEY_NAME);
} catch {}

const S = { user: null, me: null, H: null, tab: "hoy", day: null, draft: {}, cart: null, note: "", reg: null, regStep: 0 };

// ---------- utilidades ----------
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(cleanErr(error.message));
  if (data && data.error) throw new Error(data.error);
  return data;
}
const cleanErr = (m) => (/fetch|network/i.test(m || "") ? "Sin conexión. Revisa tu internet e inténtalo de nuevo." : m || "Tuvimos un problema. Intenta de nuevo.");
const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = (d) => new Date(d + "T12:00:00Z").getUTCDay();
const diffDays = (a, b) => Math.round((new Date(a + "T12:00:00Z") - new Date(b + "T12:00:00Z")) / 86400000);
const dShort = (d) => { const x = new Date(d + "T12:00:00Z"); return `${x.getUTCDate()} ${MON[x.getUTCMonth()]}`; };
const dName = (d) => {
  const t = S.H?.today; if (d === t) return "hoy"; if (d === addDays(t, 1)) return "mañana"; if (d === addDays(t, -1)) return "ayer";
  return `el ${DOW[dow(d)]} ${dShort(d)}`;
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const hm = (iso) => new Date(iso).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" }).replace(":", "h");
const localDay = (iso) => new Date(new Date(iso).getTime() - 5 * 3600000).toISOString().slice(0, 10);
const weekStart = (d) => addDays(d, -((dow(d) + 6) % 7)); // lunes
const n0 = (v) => Math.max(0, parseInt(v, 10) || 0);
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
function left(iso) {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return "ya cerró";
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h >= 48 ? `${Math.floor(h / 24)} días` : h >= 1 ? `${h} h ${m} min` : `${m} min`;
}
const ICON = {
  hoy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  semana: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`,
  pedir: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/></svg>`,
  cuenta: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>`,
};

// ---------- arranque ----------
async function start() {
  const { data } = await sb.auth.getSession();
  S.user = data.session?.user || null;
  try {
    S.me = S.user ? await rpc("partner_me") : null;
    if (S.me && !S.me.setup_done) { if (S.me.created_by_tbs && S.regStep === 0) S.regStep = -1; return renderRegister(); }
    if (S.me && S.me.status === "pendiente") return renderPending();
    if (S.me && S.me.status === "rechazado") return renderMsg("Tu registro no fue aprobado", "Si crees que es un error, escríbenos por WhatsApp.");
    if (S.me || key) { await load(); return render(); }
    if (S.user) return renderRegister();
    renderLanding();
  } catch (e) {
    if (/enlace no es válido/i.test(e.message)) { try { localStorage.removeItem(KEY_NAME); } catch {} key = null; }
    renderMsg(e.message, "Revisa tu internet y vuelve a abrir el enlace. Si sigue igual, escríbenos por WhatsApp.");
  }
}
async function load() {
  S.H = await rpc("partner_home", { p_key: key || null });
  if (!S.day) S.day = S.H.today;
}
function header(title, sub, role) {
  $("#title").textContent = title; $("#sub").textContent = sub || "";
  const r = $("#role"); r.hidden = !role; r.textContent = role || "";
}
function renderMsg(t, sub) {
  header("Aliados", "The Bakery Side"); $("#tabs").hidden = true; document.body.classList.remove("has-bar");
  $("#app").innerHTML = `<div class="card center pad"><h2>${esc(t)}</h2><p class="muted">${esc(sub || "")}</p>
    <p><a class="btn" href="https://wa.me/${WA_TBS}" target="_blank" rel="noopener">Escribir a TBS por WhatsApp</a></p></div>`;
}

// ---------- portada (sin enlace ni sesión) ----------
function renderLanding() {
  header("Aliados", "The Bakery Side");
  $("#tabs").hidden = true;
  $("#app").innerHTML = `
    <div class="hero"><h1>Portal de aliados</h1><p class="muted">Para las tiendas y cafeterías que venden postres TBS.</p></div>
    <div class="card"><ul class="feat">
      <li><i>📝</i><div><b>Tu equipo anota la venta del día</b><br><span class="muted">En 20 segundos, desde el celular.</span></div></li>
      <li><i>📦</i><div><b>Ves cuánto te queda por vender</b><br><span class="muted">Stock, ritmo de venta y fechas de vencimiento.</span></div></li>
      <li><i>⏰</i><div><b>Te avisamos cuándo pedir</b><br><span class="muted">El cierre es 48 h antes de tu entrega semanal.</span></div></li>
      <li><i>💡</i><div><b>Te recomendamos qué pedir</b><br><span class="muted">Según lo que vendiste, para no quedarte corta ni botar producto.</span></div></li>
      <li><i>🔒</i><div><b>Solo la persona titular pide</b><br><span class="muted">Cada pedido se confirma con su PIN.</span></div></li>
    </ul></div>
    <div class="card"><h2>Soy titular de la cuenta</h2><p class="muted">Ingresa o regístrate con tu correo.</p>${loginBox()}</div>
    <div class="card"><h2>Soy del equipo</h2><p class="muted">Abre el enlace que te mandó la persona titular por WhatsApp. Ese enlace te deja anotar las ventas, pero no pedir.</p></div>
    <p class="legal">Al registrarte aceptas los <a href="/terminos-aliados" target="_blank">Términos para aliados</a>.</p>`;
  bindLogin();
}
function loginBox() {
  return `<button class="btn block" id="gBtn" type="button"><img src="https://www.gstatic.com/images/branding/product/1x/googleg_32dp.png" width="20" height="20" alt="">Continuar con Google</button>
    <p class="center muted small" style="margin:12px 0 4px">o con un código a tu correo</p>
    <form id="mailForm"><input class="in" id="mail" type="email" autocomplete="email" inputmode="email" placeholder="tu@correo.com" required>
      <div id="codeBox" hidden><label class="lbl" for="code">Código de 6 números</label><input class="in tabnum" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></div>
      <button class="btn dark block" id="mailBtn" style="margin-top:10px">Enviarme un código</button>
      <p class="err" id="loginErr"></p></form>`;
}
function bindLogin() {
  $("#gBtn").onclick = async () => {
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/aliados" } });
    if (error) $("#loginErr").textContent = "No pudimos abrir Google. Usa el código por correo.";
  };
  let sent = false;
  $("#mailForm").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#mail").value.trim(), btn = $("#mailBtn"), err = $("#loginErr");
    err.textContent = ""; btn.disabled = true;
    try {
      if (!sent) {
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + "/aliados" } });
        if (error) throw new Error(/rate|seconds/i.test(error.message) ? "Espera un minuto antes de pedir otro código." : error.message);
        sent = true; $("#codeBox").hidden = false; $("#code").focus(); btn.textContent = "Entrar";
        err.textContent = `Te enviamos un código a ${email} (revisa también Spam).`;
      } else {
        const { error } = await sb.auth.verifyOtp({ email, token: $("#code").value.trim(), type: "email" });
        if (error) throw new Error("El código no es correcto o ya venció. Pide uno nuevo.");
        location.reload();
      }
    } catch (x) { err.textContent = x.message; }
    btn.disabled = false;
  };
}

// ---------- registro de la persona titular ----------
const REG_STEPS = ["Tu negocio", "Quién firma", "Entrega", "Tu PIN", "Acuerdo"];
function renderRegister() {
  header("Registro", "Portal de aliados TBS");
  $("#tabs").hidden = true;
  const m = S.me || {};
  S.reg = S.reg || { trade_name: m.trade_name || "", legal_name: m.legal_name || "", ruc: m.ruc || "", invoice_email: m.invoice_email || S.user?.email || "",
    owner_name: m.owner_name || S.user?.user_metadata?.full_name || "", owner_id_number: m.owner_id_number || "", owner_phone: m.owner_phone || "",
    address: m.address || "", reference: m.reference || "", lat: m.lat ?? null, lng: m.lng ?? null, pin: "", pin2: "", accept: false, file: null };
  const r = S.reg, st = S.regStep;
  if (st === -1) {
    $("#app").innerHTML = `<div class="card dark"><h2 style="font-size:30px">¡Hola, ${esc((r.owner_name || "").split(" ")[0])}! 🤎</h2>
        <p class="muted">Qué alegría que seas parte de TBS. Ya preparamos tu espacio; solo faltan 2 cosas y toman 3 minutos.</p></div>
      <div class="card"><h2>Revisa tus datos</h2><p class="small muted">Esto es lo que nos pasaste. Si algo está mal, corrígelo.</p>
        <p class="small"><b>${esc(r.trade_name)}</b><br>${esc(r.legal_name)} · RUC ${esc(r.ruc)}<br>${esc(r.address)}${r.reference ? ` · ${esc(r.reference)}` : ""}<br>${esc(r.owner_name)} · ${esc(r.owner_phone)}</p>
        <div class="row-btns"><button class="btn" id="fix" type="button">Corregir algo</button><button class="btn primary" id="okData" type="button">Están bien</button></div></div>
      <div class="card"><ul class="todo"><li><span class="ck">1</span><div><b>Crea tu PIN</b><br><span class="muted small">Solo tú lo sabes. Con él confirmas los pedidos.</span></div></li>
        <li><span class="ck">2</span><div><b>Acepta los términos y sube el acuerdo firmado</b><br><span class="muted small">Si aún no lo firmas, puedes subirlo después.</span></div></li></ul></div>
      <p class="legal">Sesión: ${esc(S.user?.email || "")} · <button class="linkbtn" id="out">Salir</button></p>`;
    $("#fix").onclick = () => { S.regStep = 0; renderRegister(); };
    $("#okData").onclick = () => { S.regStep = 3; renderRegister(); };
    $("#out").onclick = async () => { await sb.auth.signOut(); location.reload(); };
    return;
  }
  const bar = `<div class="steps-h">${REG_STEPS.map((_, i) => `<span class="${i <= st ? "on" : ""}"></span>`).join("")}</div>`;
  const f = (id, label, v, extra = "") => `<label class="lbl" for="${id}">${label}</label><input class="in" id="${id}" value="${esc(v)}" ${extra}>`;
  const body = [
    () => `${f("trade_name", "Nombre del local <small>(como lo conocen)</small>", r.trade_name, 'autocomplete="organization" placeholder="Tienda Dima\'s Fuel"')}
      ${f("legal_name", "Razón social <small>(como sale en el RUC)</small>", r.legal_name, 'placeholder="Nombre o empresa del RUC"')}
      ${f("ruc", "RUC", r.ruc, 'inputmode="numeric" maxlength="13" placeholder="13 números, termina en 001"')}
      ${f("invoice_email", "Correo para las facturas", r.invoice_email, 'type="email" inputmode="email"')}`,
    () => `${f("owner_name", "Nombre completo de la persona titular o representante", r.owner_name, 'autocomplete="name"')}
      ${f("owner_id_number", "Cédula <small>(opcional)</small>", r.owner_id_number, 'inputmode="numeric" maxlength="10"')}
      ${f("owner_phone", "WhatsApp", r.owner_phone, 'type="tel" inputmode="tel" autocomplete="tel" placeholder="0991234567"')}
      <p class="hint">Aquí te avisamos del cierre de pedidos y de cada entrega.</p>`,
    () => `<label class="lbl" for="address">Dirección de entrega</label><textarea class="in" id="address" placeholder="Calle, número, sector, local">${esc(r.address)}</textarea>
      ${f("reference", "Referencia <small>(para el repartidor)</small>", r.reference, 'placeholder="Junto a…"')}
      <button class="btn block" type="button" id="geo" style="margin-top:12px">📍 ${r.lat ? "Ubicación guardada ✓ (tocar para actualizar)" : "Usar mi ubicación actual (estando en el local)"}</button>
      <p class="hint">Las entregas son semanales, en un día y una franja fijos que acordamos contigo.</p>`,
    () => `<p>El PIN es lo que <b>solo tú</b> escribes para confirmar o cancelar un pedido. Tu equipo podrá anotar las ventas, pero no pedir sin él.</p>
      ${S.me?.setup_done ? `<p class="hint">Si no quieres cambiar tu PIN, deja estos campos vacíos.</p>` : ""}
      <label class="lbl" for="pin">Crea tu PIN <small>(4 a 6 números)</small></label><input class="in tabnum" id="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" value="${esc(r.pin)}">
      <label class="lbl" for="pin2">Repite tu PIN</label><input class="in tabnum" id="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" value="${esc(r.pin2)}">
      <p class="hint">No uses tu fecha de nacimiento ni 1234. No se lo des a nadie: todo pedido hecho con tu PIN se considera hecho por ti.</p>`,
    () => `<p>Para activar tu cuenta necesitamos el <b>Acuerdo Comercial</b> que te enviamos, <b>firmado</b>. Puedes subir el PDF o una foto clara de cada página.</p>
      <label class="file" for="doc"><span style="font-size:26px">📄</span><span><b id="docName">${r.file ? esc(r.file.name) : S.me?.agreement ? "Ya subiste un acuerdo (puedes cambiarlo)" : "Elegir archivo"}</b><span class="muted small">PDF, JPG o PNG · hasta 10 MB</span></span></label>
      <input id="doc" type="file" accept="application/pdf,image/*" hidden>
      <p class="hint">¿Aún no lo firmas? Puedes terminar el registro y subirlo después.</p>
      <label class="check"><input type="checkbox" id="accept" ${r.accept ? "checked" : ""}><span>Leí y acepto los <a href="/terminos-aliados" target="_blank">Términos para aliados</a> (versión ${TERMS_VERSION}). Declaro que los datos son verdaderos y que puedo obligar al negocio.</span></label>`,
  ][st]();
  $("#app").innerHTML = `<div class="card">${bar}<p class="muted small">Paso ${st + 1} de ${REG_STEPS.length}</p><h2>${REG_STEPS[st]}</h2>${body}
    <p class="err" id="regErr"></p>
    <div class="row-btns" style="margin-top:8px">${st ? `<button class="btn" id="back" type="button">Atrás</button>` : ""}
      <button class="btn primary" id="next" type="button">${st === REG_STEPS.length - 1 ? (S.me?.setup_done ? "Guardar cambios" : "Listo, enviar") : "Siguiente"}</button></div></div>
    <p class="legal">Sesión: ${esc(S.user?.email || "")} · <button class="linkbtn" id="out">Salir</button></p>`;
  const grab = () => { for (const k of ["trade_name", "legal_name", "ruc", "invoice_email", "owner_name", "owner_id_number", "owner_phone", "address", "reference", "pin", "pin2"]) { const el = document.getElementById(k); if (el) r[k] = el.value.trim(); } const a = $("#accept"); if (a) r.accept = a.checked; };
  $("#out").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  if ($("#back")) $("#back").onclick = () => { grab(); S.regStep = S.me?.created_by_tbs && S.regStep === 3 ? -1 : S.regStep - 1; renderRegister(); };
  if ($("#geo")) $("#geo").onclick = () => {
    if (!navigator.geolocation) return toast("Tu celular no permite compartir la ubicación.");
    navigator.geolocation.getCurrentPosition((p) => { grab(); r.lat = p.coords.latitude; r.lng = p.coords.longitude; renderRegister(); toast("Ubicación guardada"); },
      () => toast("No pudimos leer tu ubicación. Revisa el permiso del navegador."), { enableHighAccuracy: true, timeout: 12000 });
  };
  if ($("#doc")) $("#doc").onchange = (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast("El archivo pesa más de 10 MB.");
    r.file = file; $("#docName").textContent = file.name;
  };
  $("#next").onclick = async () => {
    grab();
    const err = (t) => { $("#regErr").textContent = t; return false; };
    const ok = [
      () => !r.trade_name ? err("Escribe el nombre del local.") : !r.legal_name ? err("Escribe la razón social.")
        : !/^\d{13}$/.test(r.ruc.replace(/\D/g, "")) || r.ruc.replace(/\D/g, "").endsWith("000") ? err("El RUC debe tener 13 números y terminar en 001.")
        : r.invoice_email && !/^\S+@\S+\.\S+$/.test(r.invoice_email) ? err("Revisa el correo de facturas.") : true,
      () => !r.owner_name.includes(" ") ? err("Escribe nombre y apellido.") : r.owner_id_number && !/^\d{10}$/.test(r.owner_id_number) ? err("La cédula tiene 10 números.")
        : waNum(r.owner_phone).length < 11 ? err("Revisa el número de WhatsApp.") : true,
      () => r.address.length < 8 ? err("Escribe la dirección completa.") : true,
      () => (S.me?.setup_done && !r.pin && !r.pin2) ? true : !/^\d{4,6}$/.test(r.pin) ? err("El PIN debe tener de 4 a 6 números.")
        : /^(\d)\1+$/.test(r.pin) || ["1234", "12345", "123456", "4321", "654321"].includes(r.pin) ? err("Ese PIN es muy fácil de adivinar.")
        : r.pin !== r.pin2 ? err("Los dos PIN no coinciden.") : true,
      () => !r.accept ? err("Para continuar debes aceptar los Términos para aliados.") : true,
    ][st]();
    if (!ok) return;
    if (st < REG_STEPS.length - 1) { S.regStep++; return renderRegister(); }
    const btn = $("#next"); btn.disabled = true; btn.textContent = "Enviando…";
    try {
      await rpc("partner_register", { p: { trade_name: r.trade_name, legal_name: r.legal_name, ruc: r.ruc, invoice_email: r.invoice_email, owner_name: r.owner_name,
        owner_id_number: r.owner_id_number, owner_phone: r.owner_phone, address: r.address, reference: r.reference, lat: r.lat, lng: r.lng,
        pin: r.pin || null, accept_terms: r.accept, terms_version: TERMS_VERSION, ua: navigator.userAgent } });
      if (r.file) await uploadAgreement(r.file);
      S.reg = null; S.regStep = 0; S.me = await rpc("partner_me");
      if (S.me.status === "activo") { toast(`¡Listo, ${(S.me.owner_name || "").split(" ")[0]}! Te damos la bienvenida 🤎`, 4000); await load(); S.tab = "cuenta"; return render(); }
      toast("¡Registro enviado! 🤎"); renderPending();
    } catch (x) { $("#regErr").textContent = x.message; btn.disabled = false; btn.textContent = "Enviar registro"; }
  };
}
async function uploadAgreement(file) {
  const ext = (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "pdf";
  const path = `${S.user.id}/acuerdo-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from("aliados").upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Error("No se pudo subir el acuerdo: " + error.message);
  await rpc("partner_set_agreement", { p_path: path });
}
function renderPending() {
  header(S.me.trade_name || "Registro", "En revisión");
  $("#tabs").hidden = true; document.body.classList.remove("has-bar");
  const has = S.me.agreement;
  $("#app").innerHTML = `<div class="card dark"><h2>¡Gracias, ${esc((S.me.owner_name || "").split(" ")[0])}!</h2>
      <p class="muted">Estamos revisando tu registro. Te escribimos por WhatsApp cuando tu cuenta esté activa (normalmente en 1 día hábil).</p></div>
    <div class="card"><h2>Lo que falta</h2><ul class="todo">
      <li><span class="ck on">✓</span><div><b>Datos del negocio y PIN</b><br><span class="muted small">${esc(S.me.legal_name)} · RUC ${esc(S.me.ruc)}</span></div></li>
      <li><span class="ck ${has ? "on" : "wait"}">${has ? "✓" : "!"}</span><div><b>Acuerdo comercial firmado</b><br>
        ${has ? `<span class="muted small">Recibido. Lo revisamos.</span>` : `<span class="muted small">Súbelo para que podamos activar tu cuenta.</span>`}
        <label class="btn ${has ? "" : "primary"}" style="margin-top:8px">${has ? "Cambiar archivo" : "Subir acuerdo firmado"}<input id="doc" type="file" accept="application/pdf,image/*" hidden></label></div></li>
      <li><span class="ck wait">…</span><div><b>Revisión de TBS</b><br><span class="muted small">Confirmamos tu RUC, el día de entrega y tus precios.</span></div></li>
    </ul></div>
    <div class="row-btns"><button class="btn" id="edit">Corregir mis datos</button><a class="btn" href="https://wa.me/${WA_TBS}?text=${encodeURIComponent(`Hola, me registré en el portal de aliados (${S.me.trade_name}).`)}" target="_blank" rel="noopener">WhatsApp</a></div>
    <p class="legal"><a href="/terminos-aliados" target="_blank">Términos para aliados</a> · <button class="linkbtn" id="out">Salir</button></p>`;
  $("#doc").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 10 * 1024 * 1024) return toast("El archivo pesa más de 10 MB.");
    try { toast("Subiendo…"); await uploadAgreement(f); S.me = await rpc("partner_me"); toast("Acuerdo recibido"); renderPending(); } catch (x) { toast(x.message, 4000); }
  };
  $("#edit").onclick = () => { S.regStep = 0; renderRegister(); };
  $("#out").onclick = async () => { await sb.auth.signOut(); location.reload(); };
}

// ---------- cálculos ----------
function salesMap() { // día → item → {sold, waste, by}
  const m = {};
  for (const s of S.H.sales) (m[s.day] ||= {})[s.item_id] = s;
  return m;
}
function itemStats() {
  const H = S.H, m = salesMap(), t = H.today, days = Object.keys(m).sort();
  const first = days[0];
  const todayDone = !!m[t];
  const end = todayDone ? t : addDays(t, -1);                 // último día completo
  const span = first ? Math.min(14, Math.max(1, diffDays(end, first) + 1)) : 0;
  const from = addDays(end, -(span - 1));
  return H.items.map((it) => {
    let sum = 0;
    for (let d = from; span && d <= end; d = addDays(d, 1)) sum += m[d]?.[it.id]?.sold || 0;
    const avg = span ? sum / span : 0, stock = Math.max(0, Number(H.stock[it.id] || 0));
    const daysLeft = avg > 0 ? stock / avg : null;
    return { ...it, avg, stock, daysLeft, span };
  });
}
function lastDelivery() {
  return S.H.orders.filter((o) => o.status === "entregado").sort((a, b) => (a.deliver_on < b.deliver_on ? 1 : -1))[0];
}
function expiryDay() { const o = lastDelivery(); return o ? addDays(o.delivered_at ? localDay(o.delivered_at) : o.deliver_on, S.H.partner.shelf_days) : null; }
// Entrega en día fijo (delivery_weekday 0–6) o cualquier día con 48 h de anticipación (delivery_weekday null)
const anyDay = () => S.H.partner.delivery_weekday == null;
const selDay = () => (anyDay() && S.deliv && S.deliv >= S.H.partner.next_delivery ? S.deliv : S.H.partner.next_delivery);
const cutOf = (d) => new Date(new Date(`${d}T${S.H.partner.delivery_time}:00-05:00`).getTime() - S.H.partner.lead_hours * 3600000).toISOString();
const dayTxt = () => (anyDay() ? "el día que elijas" : DOW[S.H.partner.delivery_weekday]);
const upcoming = () => S.H.orders.filter((o) => o.status !== "cancelado" && o.status !== "entregado" && o.deliver_on >= S.H.today).sort((a, b) => (a.deliver_on > b.deliver_on ? 1 : -1));
const nextOrder = () => S.H.orders.find((o) => o.deliver_on === selDay() && o.status !== "cancelado");
function missingDays() {
  const m = salesMap(), t = S.H.today, out = [];
  const started = lastDelivery() || S.H.sales.length;
  if (!started) return out;
  for (const d of [addDays(t, -1), addDays(t, -2)]) if (!m[d]) out.push(d);
  return out;
}
const STEP = 5; // las recomendaciones van de 5 en 5
// Recomendación: cubrir 7 días después de la entrega (+15 % de margen), sin pasar de lo que se vende antes de vencer, y llegar al mínimo.
function recommend() {
  const P = S.H.partner, st = itemStats(), t = S.H.today, nd = selDay();
  const until = Math.max(0, diffDays(nd, t));
  const rec = {}, why = {};
  const hasData = st.some((s) => s.avg > 0);
  for (const s of st) {
    if (!hasData) { rec[s.id] = 0; continue; }
    // de a 5 latas (como pide TBS: 20, 15, 5, 0), al múltiplo de 5 más cercano; nunca «2,3 latas».
    // Si llegaría sin stock y hace falta algo, al menos 5.
    const left = Math.max(0, s.stock - s.avg * until), atDelivery = Math.floor(left);
    const raw = Math.max(0, Math.min(s.avg * 7 * 1.15 - left, s.avg * P.shelf_days));
    rec[s.id] = Math.round(raw / STEP) * STEP || (raw > 0 && atDelivery < 1 ? STEP : 0);
    const runOut = s.avg > 0 && s.stock > 0 ? addDays(t, Math.floor(s.stock / s.avg)) : null;
    why[s.id] = s.avg > 0
      ? `Te quedan ${s.stock}${s.stock === 0 ? " (agotado)" : runOut && runOut < nd ? ` y se acaban ${runOut === t ? "hoy" : dName(runOut)}` : ""}. Vendes ~${s.avg.toFixed(1).replace(".", ",")} al día. ${atDelivery >= 1 ? `Al llegar el pedido te quedarían ${atDelivery}.` : "Llegarías al día de entrega sin stock."} Pedimos para ~7 días.`
      : `Te quedan ${s.stock}. Casi no se vendió en estas semanas.`;
  }
  const price = (id) => Number(S.H.items.find((i) => i.id === id)?.price || 0);
  const sub = () => Object.entries(rec).reduce((a, [id, q]) => a + price(+id) * q, 0);
  const order = [...st].sort((a, b) => b.avg - a.avg || a.price - b.price);
  if (!hasData) { // sin datos: repartir el mínimo entre los sabores
    let i = 0; while (sub() < P.min_order - 1e-9 && order.length) { rec[order[i % order.length].id] += STEP; i++; }
    for (const s of st) why[s.id] = "Aún no hay ventas anotadas: repartimos el mínimo entre los sabores.";
  } else {
    // para llegar al mínimo se suma al sabor que quedaría con menos días de venta cubiertos (reparte según lo que se vende)
    const at = Object.fromEntries(st.map((s) => [s.id, Math.max(0, s.stock - s.avg * until)]));
    const cover = (s) => (at[s.id] + rec[s.id]) / Math.max(s.avg, 0.05);
    let guard = 0;
    while (sub() < P.min_order - 1e-9 && guard++ < 300) {
      const s = [...st].sort((a, b) => cover(a) - cover(b))[0];
      rec[s.id] += STEP; if (!/mínimo/.test(why[s.id])) why[s.id] += " Sumamos para llegar al mínimo.";
    }
  }
  // ¿el mínimo obliga a pedir más de lo que se alcanza a vender antes de vencer?
  const sellable = st.reduce((a, s) => a + s.avg * P.shelf_days, 0), atDel = st.reduce((a, s) => a + Math.max(0, s.stock - s.avg * until), 0);
  const total = Object.values(rec).reduce((a, q) => a + q, 0);
  const risk = hasData && total + atDel > sellable + 0.5 ? Math.round(total + atDel - sellable) : 0;
  return { rec, why, hasData, risk };
}

// Si todos los productos empiezan igual ("Lata mini …"), en las listas se muestra solo el sabor
function prefix() {
  const names = S.H.items.map((i) => i.name.split(" "));
  if (names.length < 2) return "";
  let n = 0; while (names.every((w) => w[n] && w[n] === names[0][n]) && n < names[0].length - 1) n++;
  return names[0].slice(0, n).join(" ");
}
const short = (name) => { const p = prefix(); return p && name.startsWith(p + " ") ? cap(name.slice(p.length + 1)) : name; };

// ---------- vista principal ----------
function render() {
  const H = S.H, P = H.partner, owner = H.role === "duena";
  header(P.trade_name, owner ? "Titular · pedidos con tu PIN" : "Equipo · anota la venta del día");
  if (P.status !== "activo") {
    $("#tabs").hidden = true;
    return ($("#app").innerHTML = `<div class="card center pad"><h2>Cuenta ${P.status === "pausado" ? "pausada" : "en revisión"}</h2><p class="muted">${P.status === "pausado" ? "Los despachos están en pausa. Escríbenos por WhatsApp para reactivarla." : "Cuando TBS active la cuenta podrás anotar ventas y pedir."}</p></div>`);
  }
  const tabs = [["hoy", "Hoy"], ["semana", "Semana"], ["pedir", "Pedir"], ["cuenta", owner ? "Cuenta" : "Ayuda"]];
  const dot = { hoy: !(salesMap()[H.today]) && new Date().getHours() >= 17, pedir: !anyDay() && !nextOrder() && new Date(P.cutoff) - Date.now() < 36 * 3600000 };
  $("#tabs").hidden = false;
  $("#tabs").innerHTML = tabs.map(([k, l]) => `<button data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ""}>${ICON[k]}${l}${dot[k] ? '<i class="dot"></i>' : ""}</button>`).join("");
  $("#tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) { S.tab = b.dataset.tab; render(); scrollTo(0, 0); } };
  document.body.classList.remove("has-bar");
  ({ hoy: viewHoy, semana: viewSemana, pedir: viewPedir, cuenta: viewCuenta })[S.tab]();
}

// ¿Alcanza lo que queda hasta la próxima entrega? Sabores que se acaban antes (según lo que se vende al día)
function shortage() {
  const P = S.H.partner, t = S.H.today, st = itemStats();
  const total = st.reduce((a, s) => a + s.stock, 0);
  const low = st.filter((s) => s.avg > 0 && (s.stock === 0 || addDays(t, Math.floor(s.daysLeft)) < P.next_delivery))
    .map((s) => ({ ...s, runOut: s.stock === 0 ? t : addDays(t, Math.floor(s.daysLeft)) })).sort((a, b) => (a.runOut < b.runOut ? -1 : 1));
  return { total, low, st };
}
function stockLine() {
  const { total, low } = shortage();
  if (!total && !low.length) return "";
  const first = low[0];
  return low.length ? `Te quedan <span style="font-weight:700">${plural(total, "lata", "latas")}</span>. ${low.length === 1 ? `${esc(short(first.name))} ${first.stock ? `se acaba ${first.runOut === S.H.today ? "hoy" : dName(first.runOut)}` : "ya se acabó"}` : `${low.map((s) => esc(short(s.name))).join(", ")} se acaban`} antes de la entrega del ${dName(S.H.partner.next_delivery).replace(/^el /, "")}.`
    : `Te quedan <span style="font-weight:700">${plural(total, "lata", "latas")}</span>: alcanzan hasta la próxima entrega.`;
}
function reminderBanner() {
  const P = S.H.partner, owner = S.H.role === "duena";
  if (anyDay()) {
    const up = upcoming();
    if (up.length) return `<div class="alert ok"><span class="ic">✓</span><div><b>Pedido ${esc(up[0].code)} para ${dName(up[0].deliver_on)}</b>${plural(up[0].items?.reduce((a, i) => a + i.qty, 0) || 0, "unidad", "unidades")} · ${money(up[0].total)}.${up.length > 1 ? ` Y ${plural(up.length - 1, "pedido más", "pedidos más")} en camino.` : ""} Puedes pedir para otro día cuando quieras.${shortage().total ? ` Hoy te quedan ${plural(shortage().total, "lata", "latas")}.` : ""}</div></div>`;
    const sh = shortage(), soon = sh.st.some((s) => s.avg > 0 && (s.stock === 0 || addDays(S.H.today, Math.floor(s.daysLeft)) <= addDays(P.next_delivery, 2)));
    const c2 = sh.low.length ? "bad" : soon ? "warn" : "info";
    return `<div class="alert ${c2}"><span class="ic">${sh.low.length || soon ? "🥫" : "🗓️"}</span><div><b>${sh.low.length ? "¡Ya te toca pedir!" : soon ? "Pronto te toca pedir" : "Pide para el día que necesites"}</b>${stockLine() ? `${stockLine()}<br>` : ""}Se pide con 48 h de anticipación: ${sh.low.length || soon ? "si pides hoy, la entrega más pronta" : "la entrega más pronta"} es ${dName(P.next_delivery)} a las ${P.delivery_time.replace(":", "h")}.${owner ? "" : " Avísale a la persona titular: solo esa persona confirma con su PIN."}
      <div class="go"><button class="btn ${c2 === "info" ? "" : "dark"}" data-tab-go="pedir">Ver qué pedir</button></div></div></div>`;
  }
  const o = nextOrder();
  const ms = new Date(P.cutoff) - Date.now();
  const short_ = shortage().low.length > 0; // se acaba algo antes de la entrega: ya toca pedir
  if (o) return `<div class="alert ok"><span class="ic">✓</span><div><b>Pedido ${esc(o.code)} listo para ${dName(P.next_delivery)}</b>${plural(o.items?.reduce((a, i) => a + i.qty, 0) || 0, "unidad", "unidades")} · ${money(o.total)}. Se puede cambiar hasta ${dName(localDay(P.cutoff))} a las ${hm(P.cutoff)}.</div></div>`;
  const cls = ms < 24 * 3600000 || short_ ? "bad" : ms < 72 * 3600000 ? "warn" : "info";
  return `<div class="alert ${cls}"><span class="ic">${short_ ? "🥫" : "⏰"}</span><div><b>${short_ ? "¡Ya te toca pedir!" : ms < 24 * 3600000 ? `¡Quedan ${left(P.cutoff)} para pedir!` : `Pide antes del ${DOW[dow(localDay(P.cutoff))]} ${hm(P.cutoff)}`}</b>
    ${stockLine() ? `${stockLine()}<br>` : ""}${short_ ? `Pide antes del ${DOW[dow(localDay(P.cutoff))]} ${hm(P.cutoff)} (quedan ${left(P.cutoff)}). ` : ""}Entrega ${dName(P.next_delivery)} a las ${P.delivery_time.replace(":", "h")}. Cierre 48 h antes.${owner ? "" : " Avísale a la persona titular: solo esa persona confirma con su PIN."}
    <div class="go"><button class="btn ${cls === "info" ? "" : "dark"}" data-tab-go="pedir">Ver recomendación</button></div></div></div>`;
}
function bindGo() { document.querySelectorAll("[data-tab-go]").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tabGo; render(); scrollTo(0, 0); })); }

// HOY: anotar la venta del día
function viewHoy() {
  const H = S.H, m = salesMap(), t = H.today, day = S.day;
  const rec = m[day] || {}, st = itemStats();
  if (!S.draft[day]) S.draft[day] = Object.fromEntries(H.items.map((i) => [i.id, { sold: rec[i.id]?.sold ?? 0, waste: rec[i.id]?.waste ?? 0 }]));
  const dr = S.draft[day], saved = !!m[day];
  const miss = missingDays();
  const by = Object.values(rec)[0]?.by;
  const chips = [0, -1, -2].map((n) => { const d = addDays(t, n); return `<button class="chip" data-day="${d}" aria-pressed="${d === day}">${n === 0 ? "Hoy" : n === -1 ? "Ayer" : "Anteayer"}<small>${m[d] ? "✓ anotado" : dShort(d)}</small></button>`; }).join("");
  const exp = expiryDay();
  const who = store.get(WHO_NAME);
  const hello = H.role === "duena" ? `¡Hola, ${esc(H.partner.owner_first)}! 🤎` : who ? `¡Hola, ${esc(who)}! 🤎` : "¡Hola! 🤎";
  const welcome = H.role !== "duena" && !store.get("tbs_aliado_bienvenida") ? `<div class="card dark"><h2 style="font-size:28px">¡Te damos la bienvenida al equipo TBS! 🤎</h2>
      <p class="muted" style="margin-bottom:10px">Gracias por vender nuestros postres. Esto es todo lo que tienes que hacer:</p>
      <ol style="margin:0 0 12px;padding-left:20px;line-height:1.6"><li><b>Cada noche</b>, antes de cerrar, anota cuántas latas se vendieron de cada sabor.</li>
        <li>Si alguna se venció o se dañó, anótala en <b>«¿Se botó alguna?»</b>.</li><li>Revisa en <b>Semana</b> cuánto queda y vende primero las más antiguas.</li></ol>
      <button class="btn primary" id="gotIt" type="button">¡Entendido!</button></div>` : "";
  $("#app").innerHTML = `${welcome}<p class="hello">${hello} <span class="muted">${cap(dName(t))}, ${dShort(t)}</span></p>${reminderBanner()}
    ${miss.length ? `<div class="alert warn"><span class="ic">!</span><div><b>Falta anotar ${miss.map(dName).join(" y ")}</b>Anótalo ahora para que la recomendación salga bien.</div></div>` : ""}
    <div class="days">${chips}</div>
    <div class="card"><h2>¿Cuánto se vendió ${dName(day)}?</h2>
      <p class="muted small">${saved ? `Anotado por ${esc(by || "el equipo")}. Puedes corregirlo.` : "Cuenta lo que se vendió de cada sabor y guárdalo al cerrar."}</p>
      ${H.items.map((it) => { const s = st.find((x) => x.id === it.id); const d = dr[it.id];
        return `<div class="prod">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy">` : `<span class="ph"></span>`}
          <div class="pn"><b>${esc(short(it.name))}</b><small>${prefix() ? esc(prefix()) + " · " : ""}quedan ${s.stock}</small></div>
          ${stepper(`s-${it.id}`, d.sold)}
          <details class="waste" ${d.waste ? "open" : ""}><summary>${d.waste ? `Se botaron ${d.waste}` : "¿Se botó alguna? (vencida o dañada)"}</summary><div class="wrow"><span class="muted small">Botadas</span>${stepper(`w-${it.id}`, d.waste)}</div></details></div>`; }).join("")}
      ${exp && diffDays(exp, t) <= 2 && st.some((s) => s.stock > 0) ? `<div class="alert ${diffDays(exp, t) <= 0 ? "bad" : "warn"}" style="margin:12px 0 0"><span class="ic">⌛</span><div><b>${diffDays(exp, t) < 0 ? "Hay latas vencidas" : `Las latas del último pedido vencen ${dName(exp)}`}</b>${diffDays(exp, t) < 0 ? "Retíralas de la nevera y anótalas en «Se botaron». No se pueden vender." : "Véndelas primero (ponlas adelante en la nevera)."}</div></div>` : ""}
      <label class="lbl" for="who">¿Quién anota?</label><input class="in" id="who" value="${esc(store.get(WHO_NAME) || (H.role === "duena" ? "Titular" : ""))}" placeholder="Tu nombre" autocomplete="given-name">
    </div>`;
  bar(`<div class="t">Total ${dName(day)}<b id="tot">0 vendidas</b></div><button class="btn big primary" id="save">${saved ? "Guardar cambios" : "Guardar venta"}</button>`);
  const upd = () => { const tot = Object.values(dr).reduce((a, x) => a + x.sold, 0); $("#tot").textContent = plural(tot, "vendida", "vendidas"); };
  bindSteppers((id, v) => { const [k, iid] = id.split("-"); dr[iid][k === "s" ? "sold" : "waste"] = v; upd(); });
  upd(); bindGo();
  document.querySelectorAll("[data-day]").forEach((b) => (b.onclick = () => { S.day = b.dataset.day; viewHoy(); }));
  if ($("#gotIt")) $("#gotIt").onclick = () => { store.set("tbs_aliado_bienvenida", "1"); viewHoy(); };
  $("#save").onclick = async () => {
    const who = $("#who").value.trim();
    if (!who) { $("#who").setAttribute("aria-invalid", "true"); $("#who").focus(); return toast("Escribe tu nombre para saber quién anotó."); }
    store.set(WHO_NAME, who);
    const over = H.items.find((it) => dr[it.id].sold + dr[it.id].waste > (st.find((s) => s.id === it.id).stock + (rec[it.id]?.sold || 0) + (rec[it.id]?.waste || 0)));
    if (over && !confirm(`Anotaste más ${over.name} de las que había en stock. ¿Seguro que está bien?`)) return;
    const btn = $("#save"); btn.disabled = true;
    try {
      await rpc("partner_save_sales", { p_key: key || null, p_day: day, p_items: H.items.map((i) => ({ item_id: i.id, ...dr[i.id] })), p_by: who });
      await load(); delete S.draft[day]; toast(`¡Gracias, ${who.split(" ")[0]}! Venta de ${dName(day)} guardada 🤎`, 3500); viewHoy();
    } catch (x) { toast(x.message, 4000); btn.disabled = false; }
  };
}
function stepper(id, v) {
  return `<div class="step" data-step="${id}"><button type="button" data-d="-1" aria-label="Menos" ${v <= 0 ? "disabled" : ""}>−</button>
    <input type="number" inputmode="numeric" min="0" max="999" value="${v}" aria-label="Cantidad"><button type="button" class="plus" data-d="1" aria-label="Más">+</button></div>`;
}
function bindSteppers(onChange) {
  document.querySelectorAll("[data-step]").forEach((w) => {
    const inp = w.querySelector("input"), minus = w.querySelector('[data-d="-1"]');
    const set = (v) => { v = Math.min(999, n0(v)); inp.value = v; minus.disabled = v <= 0; onChange(w.dataset.step, v); };
    w.querySelectorAll("button").forEach((b) => (b.onclick = () => set(n0(inp.value) + +b.dataset.d)));
    inp.oninput = () => set(inp.value); inp.onfocus = () => inp.select();
  });
}
function bar(html) {
  let el = $("#actionbar");
  if (!el) { el = document.createElement("div"); el.id = "actionbar"; el.className = "actionbar"; document.body.append(el); }
  el.innerHTML = `<div class="in2">${html}</div>`; el.hidden = false; document.body.classList.add("has-bar");
}
const hideBar = () => { const el = $("#actionbar"); if (el) el.hidden = true; document.body.classList.remove("has-bar"); };

// SEMANA: cuánto se vendió y cuánto queda
function viewSemana() {
  hideBar();
  const H = S.H, P = H.partner, m = salesMap(), t = H.today, ws = weekStart(t), pws = addDays(ws, -7);
  const st = itemStats(), elapsed = diffDays(t, ws);
  const sumRange = (a, b, f) => { let s = 0; for (let d = a; d <= b; d = addDays(d, 1)) for (const it of H.items) s += f(m[d]?.[it.id] || {}, it); return s; };
  const units = sumRange(ws, t, (r) => r.sold || 0), prevUnits = sumRange(pws, addDays(pws, elapsed), (r) => r.sold || 0);
  const pvp = sumRange(ws, t, (r, it) => (r.sold || 0) * Number(it.pvp || 0)), cost = sumRange(ws, t, (r, it) => (r.sold || 0) * Number(it.price || 0) * (1 + Number(P.iva_rate)));
  const waste = sumRange(ws, t, (r) => r.waste || 0);
  const pct = prevUnits ? Math.round((units / prevUnits - 1) * 100) : null;
  const stock = st.reduce((a, s) => a + s.stock, 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const vals = days.map((d) => (m[d] ? H.items.reduce((a, it) => a + (m[d][it.id]?.sold || 0), 0) : null));
  const prevVals = days.map((d) => { const p = addDays(d, -7); return m[p] ? H.items.reduce((a, it) => a + (m[p][it.id]?.sold || 0), 0) : 0; });
  const max = Math.max(4, ...vals.map((v) => v || 0), ...prevVals);
  const exp = expiryDay();
  $("#app").innerHTML = `
    <div class="card dark"><p class="muted small" style="margin:0 0 8px">Semana del ${dShort(ws)} al ${dShort(addDays(ws, 6))}</p>
      <div class="kpis"><div><b>${units}</b><span>vendidas</span>${pct == null ? "" : `<br><span class="delta ${pct > 0 ? "up" : pct < 0 ? "down" : "eq"}">${pct > 0 ? "▲" : pct < 0 ? "▼" : "="} ${Math.abs(pct)} %</span>`}</div>
        <div><b>${money(pvp)}</b><span>en ventas*</span></div><div><b>${money(Math.max(0, pvp - cost))}</b><span>te quedan*</span></div></div>
      <p class="muted small" style="margin:10px 0 0">${pct == null ? "La próxima semana comparamos contra esta." : `Contra los mismos días de la semana pasada (${prevUnits}).`} ${waste ? `Se botaron ${waste}.` : ""}<br>* Con el precio sugerido; tu precio real puede variar.</p></div>
    <div class="card"><h2>Venta por día</h2>
      <div class="chart">${days.map((d, i) => `<div class="c ${d === t ? "today" : ""}">${vals[i] != null ? `<b>${vals[i]}</b>` : ""}<i class="${vals[i] == null ? (d < t ? "none" : "") : ""}" style="height:${vals[i] == null ? (d < t ? 6 : 0) : Math.max(3, (vals[i] / max) * 100)}%"></i></div>`).join("")}</div>
      <div class="chart-x">${days.map((d) => `<span>${DOW[dow(d)].slice(0, 2)}</span>`).join("")}</div>
      ${days.some((d, i) => d < t && vals[i] == null) ? `<p class="hint">Rayado = día sin anotar.</p>` : ""}</div>
    <div class="card"><h2>Lo que te queda</h2><p class="muted small">${plural(stock, "unidad", "unidades")} en la nevera${exp && stock ? ` · el último pedido vence ${dName(exp)}` : ""}.</p>
      ${st.map((s) => { const lvl = s.daysLeft == null ? "" : s.daysLeft < 2 ? "low" : s.daysLeft < 4 ? "mid" : "";
        const tot = Math.max(s.stock, ...(lastDelivery()?.items || []).filter((x) => x.item_id === s.id).map((x) => x.qty), 1);
        const runOut = s.daysLeft != null && s.stock > 0 ? addDays(t, Math.floor(s.daysLeft)) : null;
        return `<div class="inv"><div class="row"><b>${esc(short(s.name))}</b><span class="left">${s.stock} <small>quedan</small></span></div>
          <div class="bar ${lvl}"><span style="width:${Math.min(100, (s.stock / tot) * 100)}%"></span></div>
          <div class="tags">${s.avg > 0 ? `<span class="tag">~${s.avg.toFixed(1).replace(".", ",")} al día</span>` : `<span class="tag">sin ventas anotadas</span>`}
            ${s.stock === 0 ? `<span class="tag bad">Agotado</span>` : runOut ? `<span class="tag ${lvl === "low" ? "bad" : lvl === "mid" ? "warn" : "ok"}">alcanza hasta ${runOut === t ? "hoy" : dName(runOut)}</span>` : ""}
            ${exp && s.stock > 0 && runOut && runOut > exp ? `<span class="tag warn">puede vencer antes de venderse</span>` : ""}
            ${s.pvp ? `<span class="tag">PVP sugerido ${money(s.pvp)}</span>` : ""}</div></div>`; }).join("")}</div>
    ${reminderBanner()}`;
  bindGo();
}

// PEDIR: recomendación + pedido con PIN
function viewPedir() {
  const H = S.H, P = H.partner, owner = H.role === "duena", o = nextOrder(), sd = selDay(), cut = cutOf(sd);
  const { rec, why, hasData, risk } = recommend();
  if (!S.cart) S.cart = { ...rec };
  const st = itemStats(), iva = Number(P.iva_rate);
  const cutTxt = `${DOW[dow(localDay(cut))]} ${dShort(localDay(cut))} a las ${hm(cut)}`;
  const title = anyDay() ? "Entrega" : "Próxima entrega";
  const chips = !anyDay() ? "" : `<div class="card"><h2 style="margin-bottom:4px">¿Para qué día?</h2><p class="muted small" style="margin-top:0">Entrega a las ${P.delivery_time.replace(":", "h")}. Se pide con 48 h de anticipación.</p>
    <div class="days" style="flex-wrap:wrap">${Array.from({ length: 14 }, (_, i) => addDays(P.next_delivery, i)).map((d) => { const has = H.orders.some((x) => x.deliver_on === d && x.status !== "cancelado");
      return `<button class="chip" data-deliv="${d}" aria-pressed="${d === sd}">${cap(DOW[dow(d)])}<small>${has ? "✓ pedido" : dShort(d)}</small></button>`; }).join("")}</div></div>`;
  const hist = H.orders.filter((x) => x !== o);
  const orderCard = (x) => `<div class="ord"><div class="row"><b>${esc(x.code)} · ${cap(dName(x.deliver_on))}</b><span class="st st-${x.status}">${{ recibido: "Recibido", confirmado: "Confirmado", entregado: "Entregado", cancelado: "Cancelado" }[x.status]}</span></div>
    <p class="small muted" style="margin:4px 0">${(x.items || []).map((i) => `${i.qty} ${esc(i.name)}`).join(" · ")}</p>
    <div class="row small"><span>${money(x.subtotal)} + IVA ${money(x.iva)}</span><b>${money(x.total)}</b></div>
    ${x.date_changed_from && x.status !== "cancelado" ? `<p class="small muted" style="margin:2px 0 0">📅 Fecha cambiada (antes ${esc(dShort(x.date_changed_from))})</p>` : ""}
    ${x.status !== "cancelado" && (x.status === "entregado" || x.paid_at) ? `<p class="small muted" style="margin:2px 0 0">${x.received_by ? `Recibió ${esc(x.received_by)} · ` : ""}${x.paid_at ? `✓ Pagado ${money(x.paid_amount ?? x.total)}` : "Pago pendiente"}${x.invoice_no ? ` · Factura ${esc(x.invoice_no)}` : ""}</p>` : ""}
    ${x.delivery_photo ? `<a href="${esc(x.delivery_photo)}" target="_blank" rel="noopener"><img src="${esc(x.delivery_photo)}" alt="Foto de la entrega ${esc(x.code)}" loading="lazy" style="margin-top:8px;width:100%;max-width:260px;max-height:200px;object-fit:cover;border-radius:12px"></a>` : ""}</div>`;
  if (o) {
    hideBar();
    const canCancel = new Date(o.cutoff) > Date.now() && ["recibido", "confirmado"].includes(o.status);
    $("#app").innerHTML = `${chips}<div class="card dark"><p class="muted small" style="margin:0">${title}</p><h2 style="font-size:34px;margin:4px 0">${cap(dName(sd))} · ${P.delivery_time.replace(":", "h")}</h2>
        <p class="muted">${anyDay() ? "Para este día ya tienes pedido." : "Tu pedido ya está hecho."} ${canCancel ? `Se puede cancelar con el PIN hasta el ${cutTxt}.` : "Ya está en producción."}</p></div>
      <div class="card">${orderCard(o)}${canCancel ? `<button class="btn danger block" id="cancel" style="margin-top:8px">Cancelar este pedido (PIN)</button>` : ""}</div>
      ${hist.length ? `<div class="card"><h2>Pedidos anteriores</h2>${hist.map(orderCard).join("")}</div>` : ""}`;
    if (canCancel) $("#cancel").onclick = () => openPin({ title: "Cancelar pedido", sub: `${o.code} · ${money(o.total)}`, action: "Cancelar pedido",
      run: (pin) => rpc("partner_cancel_order", { p_key: key || null, p_pin: pin, p_code: o.code }),
      done: async () => { await load(); S.cart = null; toast("Pedido cancelado"); render(); } });
    bindDeliv();
    return;
  }
  const c = S.cart;
  $("#app").innerHTML = `
    ${chips}<div class="card dark"><p class="muted small" style="margin:0">${title}</p><h2 style="font-size:34px;margin:4px 0">${cap(dName(sd))} · ${P.delivery_time.replace(":", "h")}</h2>
      <p class="muted" style="margin:0">Cierre: <b style="color:var(--tostado-2)">${cutTxt}</b> (quedan ${left(cut)}).<br>Mínimo ${money(P.min_order)} + IVA por entrega.${P.pilot_until && P.min_order_after ? ` Desde el ${dShort(addDays(P.pilot_until, 1))}: ${money(P.min_order_after)}.` : ""}</p></div>
    ${!owner ? `<div class="alert info"><span class="ic">🔒</span><div><b>Solo la persona titular confirma el pedido</b>Puedes dejarlo armado; esa persona escribe su PIN para enviarlo.</div></div>` : ""}
    ${risk ? `<div class="alert warn"><span class="ic">⌛</span><div><b>Ojo: podrían sobrar ~${risk} antes de vencer</b>Con el ritmo actual, el pedido mínimo es más de lo que se vende en ${P.shelf_days} días. Pon las latas a la vista, junto a la caja o con el café, para vender más.</div></div>` : ""}
    <div class="card"><div class="row-btns" style="align-items:center"><h2 style="flex:1;margin:0">Recomendado para ti</h2><button class="btn" id="useRec" type="button">Usar recomendación</button></div>
      <p class="muted small">${hasData ? `Según lo que anotaron en los últimos ${Math.max(...st.map((s) => s.span))} días. Es una sugerencia: tú decides.` : "Cuando tu equipo anote las ventas, la recomendación se ajusta a lo que de verdad se vende."}</p>
      ${H.items.map((it) => { const s = st.find((x) => x.id === it.id);
        return `<div class="prod">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy">` : `<span class="ph"></span>`}
          <div class="pn"><b>${esc(short(it.name))}</b><small>${money(it.price)} + IVA · quedan ${s.stock}</small></div>
          ${stepper(`c-${it.id}`, c[it.id] || 0)}<div class="reco">💡 Sugerimos <b>${rec[it.id]}</b>. ${esc(why[it.id] || "")}</div></div>`; }).join("")}
      <label class="lbl" for="note">Nota para TBS <small>(opcional)</small></label><textarea class="in" id="note" maxlength="300" placeholder="Ej.: entregar por la puerta de atrás">${esc(S.note)}</textarea>
      <hr class="sep"><div id="sums"></div></div>
    ${H.orders.length ? `<div class="card"><h2>Pedidos anteriores</h2>${H.orders.map(orderCard).join("")}</div>` : ""}
    <p class="legal">Al confirmar aceptas que el pedido es firme desde el cierre, según los <a href="/terminos-aliados" target="_blank">Términos para aliados</a>.</p>`;
  const totals = () => {
    const sub = H.items.reduce((a, it) => a + Number(it.price) * (c[it.id] || 0), 0), tax = Math.round(sub * iva * 100) / 100, n = H.items.reduce((a, it) => a + (c[it.id] || 0), 0);
    const pct = Math.min(100, (sub / P.min_order) * 100), short = Math.max(0, P.min_order - sub);
    $("#sums").innerHTML = `<div class="sumrow"><span>${plural(n, "unidad", "unidades")}</span><span>${money(sub)}</span></div><div class="sumrow"><span>IVA ${Math.round(iva * 100)} %</span><span>${money(tax)}</span></div>
      <div class="sumrow total"><span>Total</span><span>${money(sub + tax)}</span></div>
      <div class="bar minbar ${short ? "mid" : ""}"><span style="width:${pct}%"></span></div><p class="hint">${short ? `Te faltan ${money(short)} para el mínimo.` : "✓ Llegas al mínimo."}</p>`;
    bar(`<div class="t">${plural(n, "unidad", "unidades")}<b>${money(sub + tax)}</b></div><button class="btn big primary" id="send" ${short || !n ? "disabled" : ""}>Pedir con PIN</button>`);
    $("#send").onclick = send;
  };
  const send = () => {
    S.note = $("#note").value;
    const lines = H.items.filter((it) => c[it.id] > 0).map((it) => `${c[it.id]} ${it.name}`).join(" · ");
    openPin({ title: "Confirmar pedido", sub: `${lines}<br>Entrega ${dName(sd)} · <b>${$("#actionbar b").textContent}</b> con IVA`, action: "Confirmar pedido",
      run: (pin) => rpc("partner_place_order", { p_key: key || null, p_pin: pin, p_deliver_on: sd, p_note: S.note || null,
        p_items: H.items.filter((it) => c[it.id] > 0).map((it) => ({ item_id: it.id, qty: c[it.id] })) }),
      done: async (r) => { await load(); S.cart = null; S.note = ""; render(); thanks(r); } });
  };
  bindSteppers((id, v) => { c[id.split("-")[1]] = v; totals(); });
  $("#useRec").onclick = () => { S.cart = { ...rec }; viewPedir(); toast("Cargamos la recomendación"); };
  totals(); bindDeliv();
}
function bindDeliv() {
  document.querySelectorAll("[data-deliv]").forEach((b) => (b.onclick = () => { if (b.dataset.deliv === selDay()) return; S.deliv = b.dataset.deliv; S.cart = null; viewPedir(); }));
}

function thanks(r) {
  const P = S.H.partner, sh = $("#sheet");
  sh.innerHTML = `<div class="panel center"><div style="font-size:46px">🧁</div><h2>¡Gracias, ${esc(P.owner_first)}!</h2>
    <p>Recibimos tu pedido <b>${esc(r.code)}</b> por <b>${money(r.total)}</b>.<br>Lo llevamos ${dName(r.deliver_on || P.next_delivery)} a las ${P.delivery_time.replace(":", "h")}.</p>
    <p class="muted small">Te llega la confirmación a tu correo. Si necesitas cambiarlo, puedes cancelarlo con tu PIN hasta el cierre.</p>
    <p class="small" style="margin-top:14px">Con cariño,<br><b>Boris y Ale</b> 🤎</p>
    <button class="btn big dark block" id="thx" style="margin-top:10px">Listo</button></div>`;
  sh.hidden = false; $("#thx").onclick = () => { sh.hidden = true; };
}

// Teclado de PIN (el PIN nunca se guarda en el celular)
function openPin({ title, sub, action, run, done }) {
  const sh = $("#sheet"); let pin = "";
  sh.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><p class="small">${sub}</p>
    <p class="muted small center" style="margin:14px 0 0">PIN de titular</p><div class="pin-dots" id="dots">${"<i></i>".repeat(6)}</div>
    <p class="err center" id="pinErr"></p>
    <div class="pad-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join("")}<button type="button" class="fn" data-k="x">Cancelar</button><button type="button" data-k="0">0</button><button type="button" class="fn" data-k="b">Borrar</button></div>
    <button class="btn big dark block" id="pinGo" style="margin-top:12px" disabled>${esc(action)}</button></div>`;
  sh.hidden = false;
  const dots = () => { [...$("#dots").children].forEach((d, i) => d.classList.toggle("on", i < pin.length)); $("#pinGo").disabled = pin.length < 4; };
  const close = () => { sh.hidden = true; sh.innerHTML = ""; document.removeEventListener("keydown", kb); };
  const press = (k) => { if (k === "x") return close(); if (k === "b") pin = pin.slice(0, -1); else if (/\d/.test(k) && pin.length < 6) pin += k; $("#pinErr").textContent = ""; dots(); };
  const kb = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === "Backspace") press("b"); else if (e.key === "Escape") close(); else if (e.key === "Enter" && pin.length >= 4) $("#pinGo").click(); };
  document.addEventListener("keydown", kb);
  sh.onclick = (e) => { if (e.target === sh) close(); const b = e.target.closest("[data-k]"); if (b) press(b.dataset.k); };
  $("#pinGo").onclick = async () => {
    const btn = $("#pinGo"); btn.disabled = true; btn.textContent = "Enviando…";
    try { const r = await run(pin); close(); await done(r); }
    catch (x) { pin = ""; dots(); $("#pinErr").textContent = x.message; $("#dots").classList.remove("shake"); void $("#dots").offsetWidth; $("#dots").classList.add("shake"); btn.textContent = action; }
  };
}

// CUENTA (titular) / AYUDA (equipo)
function viewCuenta() {
  hideBar();
  const H = S.H, P = H.partner, owner = H.role === "duena", O = P.owner || {};
  const link = owner ? `${location.origin}/aliados?k=${P.employee_key}` : "";
  const help = `<div class="card"><h2>Recordatorios en tu calendario</h2><p class="muted small">Se agregan al calendario del celular y suenan solos cada semana.</p>
      <div class="row-btns">${anyDay() ? "" : `<button class="btn" id="icsOrder">⏰ Cierre de pedido</button>`}<button class="btn" id="icsDaily">📝 Anotar venta (21h00)</button></div></div>
    <div class="card"><h2>Cómo funciona</h2><ul class="feat small">
      <li><i>📝</i><div>Cada noche, antes de cerrar, anoten cuántas se vendieron de cada sabor (y si alguna se botó).</div></li>
      <li><i>⌛</i><div>Las latas duran ${P.shelf_days} días desde que se hacen. Vendan primero las más antiguas y nunca vendan vencidas.</div></li>
      <li><i>❄️</i><div>Siempre en la nevera, a 4 °C o menos.</div></li>
      <li><i>📦</i><div>Al recibir el pedido, cuenten y revisen. Si falta algo o llegó dañado, avisen por WhatsApp con fotos en las siguientes 24 h.</div></li>
      <li><i>🔒</i><div>Pedidos: entrega ${dayTxt()} a las ${P.delivery_time.replace(":", "h")}, cierre 48 h antes. Solo la persona titular confirma con su PIN.</div></li></ul>
      <p><a class="btn block" href="https://wa.me/${WA_TBS}" target="_blank" rel="noopener">Escribir a TBS por WhatsApp</a></p></div>
    <p class="legal">Hecho con cariño por <b>Boris y Ale</b> · The Bakery Side 🤎<br><a href="/terminos-aliados" target="_blank">Términos para aliados</a></p>`;
  if (!owner) {
    $("#app").innerHTML = help;
  } else {
    $("#app").innerHTML = `
      <div class="card"><h2>Enlace de tu equipo</h2><p class="muted small">Con este enlace tus empleados anotan las ventas y ven el stock. <b>No pueden pedir.</b></p>
        <input class="in small" readonly value="${esc(link)}" id="lnk">
        <div class="row-btns" style="margin-top:8px"><a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Enlace para anotar las ventas de TBS en ${P.trade_name}: ${link}\nGuárdalo en tu celular (Agregar a pantalla de inicio).`)}">Enviar por WhatsApp</a><button class="btn" id="copy">Copiar</button></div>
        <button class="linkbtn small" id="resetLink" style="margin-top:12px">¿Alguien dejó de trabajar contigo? Crear un enlace nuevo</button></div>
      <div class="card"><h2>Tu PIN</h2><p class="muted small">Solo con tu PIN se confirman o cancelan pedidos. Cámbialo si crees que alguien lo conoce.</p><button class="btn" id="chPin">Cambiar PIN</button></div>
      <div class="card"><h2>Datos del negocio</h2>
        <p class="small"><b>${esc(O.legal_name)}</b> · RUC ${esc(O.ruc)}<br>${esc(O.address)}${O.reference ? `<br><span class="muted">${esc(O.reference)}</span>` : ""}<br>Facturas: ${esc(O.invoice_email || O.email)}<br>${esc(O.name)} · ${esc(O.phone)}</p>
        <p class="small muted">Entrega: ${dayTxt()} ${P.delivery_time.replace(":", "h")} · Mínimo ${money(P.min_order)} + IVA · Vida útil ${P.shelf_days} días</p>
        <p class="small">Acuerdo firmado: ${P.agreement ? (P.agreement_checked ? "✓ revisado por TBS" : "recibido, en revisión") : "<b>falta subirlo</b>"} · Términos v${esc(O.terms_version)} aceptados el ${dShort(localDay(O.terms_accepted_at))}</p>
        <label class="btn" style="margin-top:4px">${P.agreement ? "Subir otra versión del acuerdo" : "Subir acuerdo firmado"}<input id="doc" type="file" accept="application/pdf,image/*" hidden></label>
        <p class="hint">Para cambiar estos datos escríbenos por WhatsApp.</p></div>
      ${help}
      <p class="legal">Sesión: ${esc(O.email || "")} · <button class="linkbtn" id="out">Salir</button></p>`;
    $("#copy").onclick = async () => { try { await navigator.clipboard.writeText(link); toast("Enlace copiado"); } catch { $("#lnk").select(); } };
    $("#resetLink").onclick = () => openPin({ title: "Nuevo enlace del equipo", sub: "El enlace anterior dejará de funcionar. Después mándale el nuevo a tu equipo.", action: "Crear enlace nuevo",
      run: (pin) => rpc("partner_reset_employee_link", { p_pin: pin }), done: async () => { await load(); toast("Enlace nuevo creado. Envíaselo a tu equipo.", 4000); viewCuenta(); } });
    $("#chPin").onclick = () => openPin({ title: "Cambiar PIN", sub: "Primero escribe tu PIN actual.", action: "Siguiente",
      run: async (old) => old, done: (old) => newPin(old) });
    $("#doc").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { toast("Subiendo…"); await uploadAgreement(f); await load(); toast("Acuerdo recibido"); viewCuenta(); } catch (x) { toast(x.message, 4000); } };
    $("#out").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  }
  if ($("#icsOrder")) $("#icsOrder").onclick = () => downloadIcs("cierre");
  $("#icsDaily").onclick = () => downloadIcs("diario");
}
function newPin(old) {
  const sh = $("#sheet");
  sh.innerHTML = `<div class="panel"><h2>Nuevo PIN</h2><label class="lbl" for="np1">Nuevo PIN (4 a 6 números)</label><input class="in tabnum" id="np1" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">
    <label class="lbl" for="np2">Repítelo</label><input class="in tabnum" id="np2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"><p class="err" id="npErr"></p>
    <div class="row-btns"><button class="btn" id="npX">Cancelar</button><button class="btn primary" id="npGo">Guardar PIN</button></div></div>`;
  sh.hidden = false; $("#np1").focus();
  $("#npX").onclick = () => { sh.hidden = true; };
  $("#npGo").onclick = async () => {
    const a = $("#np1").value, b = $("#np2").value;
    if (!/^\d{4,6}$/.test(a)) return ($("#npErr").textContent = "El PIN debe tener de 4 a 6 números.");
    if (a !== b) return ($("#npErr").textContent = "Los dos PIN no coinciden.");
    try { await rpc("partner_change_pin", { p_old: old, p_new: a }); sh.hidden = true; toast("PIN cambiado"); }
    catch (x) { $("#npErr").textContent = x.message; }
  };
}
// Recordatorio en el calendario del celular (.ics semanal). Guayaquil no cambia de hora: se usa UTC fijo.
function downloadIcs(kind) {
  const P = S.H.partner, z = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  let ev;
  if (kind === "cierre") {
    const cut = new Date(P.cutoff);
    ev = { start: cut, rule: "FREQ=WEEKLY", title: `Cierre de pedido TBS (${P.trade_name})`,
      desc: `Hasta esta hora se puede pedir para la entrega del ${DOW[P.delivery_weekday]}. Pide en ${location.origin}/aliados`, alarms: ["-PT24H", "-PT3H"] };
  } else {
    const d = new Date(`${S.H.today}T21:00:00-05:00`);
    ev = { start: d, rule: "FREQ=DAILY", title: "Anotar la venta de TBS", desc: `Anota cuántas latas se vendieron hoy: ${location.origin}/aliados`, alarms: ["PT0M"] };
  }
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//The Bakery Side//Aliados//ES", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:tbs-${kind}-${Date.now()}@thebakeryside.com`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(ev.start)}`, `DTEND:${z(new Date(ev.start.getTime() + 15 * 60000))}`,
    `RRULE:${ev.rule}`, `SUMMARY:${ev.title}`, `DESCRIPTION:${ev.desc}`,
    ...ev.alarms.flatMap((a) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${ev.title}`, `TRIGGER:${a}`, "END:VALARM"]), "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: `tbs-${kind}.ics` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast("Ábrelo y toca «Agregar» en tu calendario.", 4000);
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" && S.started && !S.user) location.reload(); });
start().finally(() => (S.started = true));
