import { sb, api, $, money, esc, toast, hhmm, when, dayLabel, orderRange, parseBank, STATUS, socialLinks, SOCIAL, media } from "./common.js";

// Textos de temporada (Navidad): ver assets/temporada.js
const S = (key, normal, vars) => globalThis.TBS_SEASON?.t?.(key, normal, vars) ?? normal;
const SS = (key, i, normal) => { const v = S(key, null); return Array.isArray(v) && v[i] != null ? v[i] : normal; };
import { openPayphone } from "./payphone.js";
import { enUSA, fmtUS } from "./zelle.js?v=1";
import { celebrar, campanita, desbloquearSonido } from "./celebra.js?v=9";
import { currentUser, loadAccount, signInWithGoogle, STAMPS_TOTAL } from "./account.js";

const token = new URLSearchParams(location.search).get("t") || localStorage.getItem("tbs_ultimo_pedido");
let cfg = null, timer;

// Ambiente de pruebas: /pedido?t=demo muestra cómo se ve el estado de un pedido recién pagado (con lo que había en la bota)
const DEMO = token === "demo" && !/(^|\.)thebakeryside\.com$/.test(location.hostname);
// Avisos cuando el pedido avanza un paso (14 dic): campanita sutil + vibración corta + aviso escrito.
// El celular solo deja sonar después de un toque: se desbloquea con el primer toque en la página o con «Avísame con sonido».
const PASOS = ["confirmado", "preparando", "listo", "en_camino", "entregado"];
const PASO_TXT = { preparando: "Tu pedido ya está en el taller", listo: "Tu pedido está listo", en_camino: "Tu pedido salió en el trineo 🛷", entregado: "¡Tu pedido llegó! Que lo disfrutes 🎄" };
let lastStatus = null;
function avisarPaso(st) {
  campanita(st === "entregado" ? "b" : "paso");
  try { navigator.vibrate?.(35); } catch {}
  if (PASO_TXT[st]) toast(PASO_TXT[st]);
}
function checkPaso(o) {
  if (lastStatus && PASOS.indexOf(o.status) > PASOS.indexOf(lastStatus)) avisarPaso(o.status);
  lastStatus = o.status;
}
// Sin botón (Boris, 16:17): el sonido se activa solo con el primer toque en la página (incluido tocar la animación).
// Los navegadores no dejan sonar nada antes de un toque; esto es lo más cerca de «activado por defecto».
const unlock = () => { if (desbloquearSonido()) ["click", "touchend", "keydown"].forEach((ev) => removeEventListener(ev, unlock, true)); };
["click", "touchend", "keydown"].forEach((ev) => addEventListener(ev, unlock, true));
const sndChip = () => {};
// Demo (pruebas): el pedido avanza solo cada 8 s para oír los avisos
let demoIdx = 0;
async function load() {
  if (DEMO) {
    let d = {}; try { d = JSON.parse(sessionStorage.getItem("tbs_demo") || "{}"); } catch {}
    const now = new Date().toISOString();
    const pagoDemo = new URLSearchParams(location.search).get("estado") === "pago";
    const st = pagoDemo ? "pendiente_pago" : ["confirmado", "preparando", "en_camino", "entregado"][Math.min(demoIdx, 3)];
    const o = { code: "BS-PRUEBA", status: st, payment_status: "pagado", paid_at: now, prep_started_at: demoIdx >= 1 ? now : null, picked_at: demoIdx >= 2 ? now : null, delivered_at: demoIdx >= 3 ? now : null, created_at: now, eta: d.eta || new Date(Date.now() + 50 * 60000).toISOString(), eta_window: 30,
      items: d.items?.length ? d.items : [{ quantity: 1, name: "Tres Leches de Rompope", line_total: 4.5 }], subtotal: d.subtotal ?? 4.5, delivery_fee: d.delivery_fee ?? 2.50, total: d.total ?? 7.00 };
    render(o); sndChip(); checkPaso(o);
    clearTimeout(timer);
    if (demoIdx < 3 && !pagoDemo) timer = setTimeout(() => { demoIdx++; load(); }, 8000);
    if (!$("#demoBar")) { const b = document.createElement("div"); b.id = "demoBar"; b.textContent = "AMBIENTE DE PRUEBAS · así ve el cliente su pedido después de pagar"; b.style.cssText = "position:sticky;top:0;z-index:50;background:#1C1714;color:#F2C46D;font:600 12px system-ui,sans-serif;text-align:center;padding:8px 10px"; document.body.prepend(b); }
    return;
  }
  if (!token) { $("#root").innerHTML = `<p>No encontramos tu pedido. <a href="/">Volver a la tienda</a></p>`; return; }
  const { data, error } = await sb.rpc("track_order", { p_token: token });
  if (error || !data?.length) { $("#root").innerHTML = `<p>No encontramos este pedido. <a href="/">Volver a la tienda</a></p>`; return; }
  render(data[0]); sndChip(); checkPaso(data[0]);
  // Propuesta 14 dic: la primera vez que se ve el pedido ya pagado, animación de «¡Pedido confirmado!»
  const o = data[0];
  if (["confirmado", "preparando", "listo", "en_camino"].includes(o.status)) {
    let seen = false; try { seen = localStorage.getItem(`tbs_celebra_${token}`) === "1"; } catch {}
    if (!seen) { try { localStorage.setItem(`tbs_celebra_${token}`, "1"); } catch {} let nm = ""; try { nm = JSON.parse(localStorage.getItem("tbs_cliente") || "{}").cName || ""; } catch {} celebrar({ name: nm, code: o.code }); }
  }
}

// Mil latitas para compartir (1–23 dic): tarjeta vino con su número de latita, el contador
// de latitas para regalar (1 por cada 10) y la notita opcional para quien la recibe.
const NOTA_KEY = (t) => `tbs_nota_${t}`;
let ORDER = null;
async function milPedido() {
  const slot = $("#milSlot"); if (!slot) return;
  const [{ data }, tot] = DEMO
    ? [{ data: { n: 10, desde: 229, hasta: 238 } }, { sumadas: 233 }]
    : await Promise.all([
      sb.rpc("mil_latitas_pedido", { p_token: token }).then((r) => r, () => ({})),
      sb.rpc("mil_latitas").then((r) => r.data, () => null),
    ]);
  if (!data?.hasta || !$("#milSlot")) return;
  const nf = (x) => Number(x).toLocaleString("es-EC");
  const n = Number(data.n) || 1, desde = Number(data.desde) || Number(data.hasta), hasta = Number(data.hasta);
  const num = n > 1 ? `#${nf(desde)} a la #${nf(hasta)}` : `#${nf(hasta)}`;
  const regalar = Math.floor(Number(tot?.sumadas ?? hasta) / 10);
  // ¿Cuántas latitas para regalar completó este pedido? (cada múltiplo de 10 en su rango)
  const hechas = Math.floor(hasta / 10) - Math.floor((desde - 1) / 10);
  const faltan = 10 - (hasta % 10);
  const titulo = hechas >= 1
    ? `¡Tu pedido completó ${hechas === 1 ? "una latita" : `<span>${hechas}</span> latitas`} para regalar en Nochebuena!`
    : `Tu pedido ya ${n > 1 ? `puso <span>${n}</span> latitas` : "puso una latita"} para la próxima que regalaremos.`;
  const extra = hechas >= 1 ? "" : `<p class="mp-falta">Faltan solo ${faltan} para completarla 🤎</p>`;
  const created = ORDER?.created_at ? new Date(ORDER.created_at) : (DEMO ? new Date() : null);
  let sent = false; try { sent = !!localStorage.getItem(NOTA_KEY(token)); } catch {}
  const canNote = !sent && created && Date.now() - created < 2 * 3600e3 && created < new Date("2026-12-24T00:00:00-05:00");
  slot.innerHTML = `<section class="mp-mil" aria-label="Mil latitas para compartir">
    <p class="mp-eyebrow">✦ Mil latitas para compartir ✦</p>
    <p class="mp-phrase">${titulo}</p>
    ${extra}
    <ol class="mp-how" aria-label="Cómo funciona">
      <li><b>10</b><span>Por cada 10 latitas que nos piden hasta el 23 de diciembre…</span></li>
      <li><b>1</b><span>…regalamos una a alguien que pasa la Navidad en la calle.</span></li>
      <li><b>24</b><span>Ese día las llevamos nosotros mismos, para que nadie se quede sin algo dulce.</span></li>
    </ol>
    <div class="mp-prog">
      <p class="mp-count">Entre todos ya juntamos <b>${nf(regalar)}</b> ${regalar === 1 ? "latita" : "latitas"} para regalar <em>· meta: 80 ★</em></p>
      <div class="mp-bar" role="img" aria-label="${nf(regalar)} latitas para regalar; la meta son 80 y el sueño 100"><span style="width:${Math.min(100, regalar)}%"></span><i aria-hidden="true">★</i></div>
      <p class="mp-mine">Las tuyas son la ${num} · el 25 te mostramos cómo llegaron</p>
    </div>
    ${canNote ? `<form class="mp-note" id="milNote">
      <label for="milNoteIn"><span class="t">Déjale unas palabras de cariño</span><span class="s">Las escribimos a mano en la latita que regalaremos, para que esa persona sepa que alguien pensó en ella.</span></label>
      <span class="mp-field"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#B08A6A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>
        <input id="milNoteIn" type="text" maxlength="160" autocomplete="off" placeholder="Que esta Navidad te abrace fuerte…">
        <button type="submit" aria-label="Enviar mis palabras"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></span>
    </form>` : sent ? `<p class="mp-done">✦ Gracias. Tus palabras viajan con ellas esta Nochebuena.</p>` : ""}
  </section>`;
  const f = $("#milNote");
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const v = $("#milNoteIn").value.trim(); if (!v) return $("#milNoteIn").focus();
    f.querySelector("button").disabled = true;
    await sb.rpc("mil_nota", { p_token: token, p_note: v }).then(() => {}, () => {});
    try { localStorage.setItem(NOTA_KEY(token), "1"); } catch {}
    f.outerHTML = `<p class="mp-done">✦ Gracias. Tus palabras viajan con ellas esta Nochebuena.</p>`;
  };
}

// Primer nombre de quien pidió, solo en el celular donde se hizo el pedido
function firstName(acct) {
  let n = acct?.customer?.full_name || "";
  if (!n) try { if (localStorage.getItem("tbs_ultimo_pedido") === token) n = JSON.parse(localStorage.getItem("tbs_cliente") || "{}").cName || ""; } catch {}
  n = String(n).trim().split(/\s+/)[0] || "";
  return n.length >= 2 && n.length <= 15 ? n : "";
}
// "¡GRACIAS, BORIS!" con la S del logo en cada S del nombre
const S_LOGO = `<img class="s-logo" src="/assets/brand/s-tinta.svg" alt="">`;
function thanksTitle(name) {
  if (!name) return `<h1 class="thanks">¡Gracias!</h1>`;
  const up = name.toLocaleUpperCase("es-EC");
  const letters = [...up].map((c) => (c === "S" ? S_LOGO : esc(c))).join("");
  return `<h1 class="thanks" aria-label="¡Gracias, ${esc(name)}!"><span aria-hidden="true">¡GRACIAS, ${letters}!</span></h1>`;
}

// Tarjeta de sellos pequeña, con la S de la marca en cada sello ganado
async function sellos(o) {
  const slot = $("#stampSlot"); if (!slot) return;
  let acct = null;
  try { acct = (await currentUser()) ? await loadAccount() : null; } catch { acct = null; }
  if (DEMO && !acct) { const pr = new URLSearchParams(location.search).has("premio"); acct = { stamps: pr ? 0 : 3, rewards_available: pr ? 1 : 0 }; }
  const name = firstName(acct);
  const th = $("#thanks"); if (th) th.outerHTML = thanksTitle(name).replace('<h1 class="thanks"', '<h1 class="thanks" id="thanks"');
  const earned = Math.floor(Number(o.subtotal || 0) / 10);
  const n = acct ? Math.max(0, Math.min(STAMPS_TOTAL, Number(acct.stamps || 0))) : 0;
  const premio = !!acct?.rewards_available;
  const dots = Array.from({ length: STAMPS_TOTAL }, (_, i) => {
    const last = i === STAMPS_TOTAL - 1;
    if (i < n && !last) return `<li class="on">${S_LOGO}</li>`;
    if (last) return `<li class="gift${premio || n >= STAMPS_TOTAL ? " won" : ""}">🎁</li>`;
    return `<li>${i + 1}</li>`;
  }).join("");
  let txt;
  if (acct?.rewards_available) txt = "¡Tienes un postre sorpresa! Actívalo en tu próximo pedido.";
  else if (acct) txt = n >= STAMPS_TOTAL ? "¡Completaste tu tarjeta!" : `Te faltan ${STAMPS_TOTAL - n} para tu postre sorpresa.`;
  else txt = earned ? `Este pedido vale ${earned === 1 ? "1 sello" : `${earned} sellos`}. Entra con Google y lo sumamos a tu tarjeta.` : "Con cuenta, cada $10 te da un sello. A los 8, un postre sorpresa.";
  slot.innerHTML = `<section class="panel stamp-mini" aria-label="Tu tarjeta de sellos: ${premio ? "premio listo" : `${n} de ${STAMPS_TOTAL}`}">
    <div class="sm-head"><span class="eyebrow-s">Tu tarjeta de sellos</span><b>${premio ? "🎁 ¡Premio listo!" : `${n} de ${STAMPS_TOTAL}`}</b></div>
    <ol class="sm-dots" aria-hidden="true">${dots}</ol>
    <p class="sm-txt">${txt}</p>
    ${acct ? "" : `<button type="button" class="btn-line" id="saveStamp">Guardar mi sello con Google</button>`}
  </section>`;
  const b = $("#saveStamp");
  if (b) b.onclick = () => signInWithGoogle(location.href).catch((e) => toast?.(e.message));
}

function render(o) {
  const order = ["confirmado", "preparando", "en_camino", "entregado"];
  const idx = o.status === "listo" ? 1.5 : order.indexOf(o.status);
  const steps = [
    ["confirmado", SS("st_paid", 0, "Pago confirmado"), o.paid_at, SS("st_paid", 1, "Tu pedido entró a cocina")],
    ["preparando", SS("st_prep", 0, "En preparación"), o.prep_started_at, SS("st_prep", 1, "Lo estamos preparando")],
    ["en_camino", SS("st_way", 0, "En camino"), o.picked_at, o.rider_name ? `${o.rider_name}${o.rider_plate ? " · placa " + o.rider_plate : ""}` : S("st_way_sub", "Con nuestro servicio de entrega")],
    ["entregado", SS("st_done", 0, "Entregado"), o.delivered_at, SS("st_done", 1, "¡Que lo disfrutes!")],
  ];
  const unpaid = o.status === "pendiente_pago";
  const wantAlt = new URLSearchParams(location.search).get("pagar") === "1";
  let head;
  if (o.status === "cancelado") head = `<p class="eyebrow">Pedido ${esc(o.code)}</p><div class="big">Cancelado</div><p class="muted">Si tienes dudas, escríbenos por WhatsApp.</p>`;
  else if (o.status === "entregado") head = `<p class="eyebrow">Pedido ${esc(o.code)}</p><div class="big">${S("st_done_big", "Entregado")}</div><p class="muted">${when(o.delivered_at)}</p>`;
  // «Falta el pago» v2 (14 dic): tono amable, total grande y dos tarjetas para elegir cómo pagar
  else if (unpaid) head = `<div class="pay-hero"><p class="eyebrow">Pedido ${esc(o.code)}</p><h1 class="pay-h">${o.payment_status === "fallido" ? "Intentemos otra vez" : "¡Ya casi!"}</h1><p class="pay-sub">${o.payment_status === "fallido" ? "El último pago no se aprobó. Su pedido sigue guardado." : "Su pedido está guardado 🤎 Solo falta el pago y empezamos a prepararlo."}</p><div class="pay-total"><span>Total</span><b class="tabnum">${money(o.group_total ?? o.total)}</b></div></div>`;
  else if (o.status === "por_confirmar") head = `<p class="eyebrow">Pedido ${esc(o.code)}</p><div class="big">Verificando tu transferencia</div><p class="muted">Recibimos tu comprobante. Te avisamos por correo apenas lo confirmemos.</p>`;
  else head = `<p class="eyebrow">Pedido ${esc(o.code)} · ${o.scheduled_for ? `Entrega agendada · ${dayLabel(o.scheduled_for)}` : "Llega entre"}</p><div class="big tabnum range">${orderRange(o, o.eta_window || 30)}</div>`;

  const showSteps = !unpaid && !["cancelado", "por_confirmar"].includes(o.status);
  // Pedido pagado y en curso: la página es un "gracias" + seguimiento (diseño del 3 dic)
  const live = ["confirmado", "preparando", "listo", "en_camino"].includes(o.status);
  ORDER = o;
  if (live) head = `<p class="eyebrow-s">${o.scheduled_for ? `Entrega agendada · ${dayLabel(o.scheduled_for)}` : "Llega hoy entre"}</p><div class="big tabnum range">${orderRange(o, o.eta_window || 30)}</div>`;
  $("#root").innerHTML = `
    ${live ? `<div class="thanks-wrap"><h1 class="thanks" id="thanks">¡Gracias!</h1><p class="muted small">Tu pago está confirmado · pedido ${esc(o.code)}</p></div>` : ""}
    <div class="panel">${head}
      ${unpaid ? `<div class="paybox">
        <div class="payseg" role="tablist" aria-label="Forma de pago">
          <button type="button" role="tab" id="segCard" aria-selected="${!wantAlt}"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 10h18M7 15h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><b>Tarjeta</b><small>Débito o crédito</small></button>
          <button type="button" role="tab" id="segAlt" aria-selected="${wantAlt}"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M3 10l9-6 9 6M5 10v8m4-8v8m6-8v8m4-8v8M3 20h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><b>Transferencia</b><small>DeUna o PeiGo</small></button>
        </div>
        <div id="altPay" ${wantAlt ? "" : "hidden"}>
          <ol class="paysteps">
            <li><span class="pn">1</span><div class="pbody"><b>Paga <span class="tabnum">${money(o.group_total ?? o.total)}</span></b>
              <div class="paytabs" id="payTabs" role="tablist"></div>
              <div id="payPane" class="paypane"><p class="muted small">Cargando…</p></div></div></li>
            <li><span class="pn">2</span><div class="pbody"><b>Sube la captura del pago</b>
              <label class="drop" id="drop" for="receipt">
                <input id="receipt" type="file" accept="image/*,application/pdf">
                <span class="drop-empty"><svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
                  <b>Toca aquí para elegir la captura</b><small>Foto o captura de pantalla del pago (también PDF)</small></span>
                <span class="drop-full" hidden><img id="rcPrev" alt=""><span><b id="rcName"></b><small>Toca para cambiarla</small></span></span>
              </label></div></li>
            <li><span class="pn">3</span><div class="pbody"><b>Envíala y listo</b>
              <button class="btn primary block" id="sendReceipt" disabled>Enviar comprobante</button>
              <p class="muted small" style="margin:6px 0 0">Te avisamos por correo apenas confirmemos el pago.</p></div></li>
          </ol>
        </div>
        <div id="cardPay" ${wantAlt ? "hidden" : ""}>
          <button class="btn primary block" id="payNow">Pagar ${money(o.group_total ?? o.total)} con tarjeta</button>
        </div>
        <p class="err" id="err" role="alert"></p></div>` : ""}
      ${showSteps ? `<ol class="steps">${steps.map(([k, l, t, sub], i) => `<li class="${o.status === "entregado" || i < idx ? "done" : i === Math.ceil(idx) ? "now" : ""}"><span class="dot"></span><div><b>${l}</b>${t ? ` <span class="t">${hhmm(t)}</span>` : ""}<small>${esc(sub)}</small></div></li>`).join("")}</ol>` : ""}
    </div>
    ${o.status === "entregado" ? `<div class="panel share-card"><h3>¿Te gustó?</h3>
      <p class="small">Compártelo en tus historias y etiquétanos en <b>${SOCIAL.handle}</b>. ¡Nos encanta ver tus fotos!</p>
      <div class="social">${socialLinks()}</div></div>` : ""}
    ${o.linked?.length ? `<div class="panel linked"><p class="eyebrow">Va en dos entregas · un solo pago</p>
      ${unpaid ? `<p class="small" style="margin:4px 0 8px">El pago de <b class="tabnum">${money(o.group_total)}</b> cubre las dos entregas.</p>` : ""}
      ${o.linked.map((l) => `<a class="link-row" href="/pedido?t=${l.tracking_token}"><span><b>Pedido ${esc(l.code)}</b><small>${l.scheduled_for ? `${dayLabel(l.scheduled_for)}, ${orderRange(l, o.eta_window || 30)}` : `Llega entre ${orderRange(l, o.eta_window || 30)}`}</small></span><span aria-hidden="true">›</span></a>`).join("")}</div>` : ""}
    ${live ? `<div id="milSlot"></div><div id="stampSlot"></div>` : ""}
    <${live ? "details" : "div"} class="panel${live ? " items-fold" : ""}">
      ${live ? `<summary><span class="eyebrow-s">Lo que pediste</span><b class="tabnum">${money(o.total)}</b></summary>` : ""}
      <div class="lines">${o.items.map((i) => `<div class="line"><span>${i.quantity} × ${esc(i.name)}</span><span class="tabnum">${money(i.line_total)}</span></div>`).join("")}
      ${Number(o.subtotal) + Number(o.delivery_fee) - Number(o.total) > 0.004 ? `<div class="line"><span>Regalo de cumpleaños</span><span class="tabnum">−${money(Number(o.subtotal) + Number(o.delivery_fee) - Number(o.total))}</span></div>` : ""}
      <div class="line"><span>Envío</span><span class="tabnum">${money(o.delivery_fee)}</span></div>
      ${Number(o.total) - Number(o.subtotal) - Number(o.delivery_fee) > 0.004 ? `<div class="line"><span>IVA 15 %</span><span class="tabnum">${money(Number(o.total) - Number(o.subtotal) - Number(o.delivery_fee))}</span></div>` : ""}
      <div class="line total"><span>Total</span><span class="tabnum">${money(o.total)}</span></div></div>
      ${o.status === "entregado" || live ? "" : `<div class="social-wrap" style="margin:12px 0"><span class="lbl">Síguenos</span><div class="social">${socialLinks()}</div></div>`}
      ${cfg?.whatsapp && !live ? `<a class="btn block" href="${waHref(o)}" target="_blank" rel="noopener">Escribir por WhatsApp</a>` : ""}
    </${live ? "details" : "div"}>
    ${live && cfg?.whatsapp ? `<div class="wa-dock"><a class="wa-big" href="${waHref(o)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2s.2-1.1.1-1.2l-.5-.3z"/></svg>¿Una duda? Escríbenos</a></div>` : ""}`;
  document.body.classList.toggle("has-dock", !!(live && cfg?.whatsapp));
  if (live) { milPedido(); sellos(o); }

  if (unpaid) {
    $("#payNow").onclick = async () => {
      $("#err").textContent = "";
      try { const r = await api("pagar", { tracking_token: token }); openPayphone(r.payphone, `Pedido ${r.code} · Total ${money(r.total)}`, token); }
      catch (e) { $("#err").textContent = e.message; }
    };
    let loaded = false;
    const seg = (alt) => {
      $("#segCard").setAttribute("aria-selected", !alt); $("#segAlt").setAttribute("aria-selected", alt);
      $("#altPay").hidden = !alt; $("#cardPay").hidden = alt; $("#err").textContent = "";
      if (alt && !loaded) { loaded = true; Promise.all([api("pago_info", { tracking_token: token }), zelle()]).then(([i, z]) => renderPayOptions({ ...i, zelle: z })).catch((e) => { loaded = false; $("#payPane").innerHTML = `<p class="err">${esc(e.message)}</p>`; }); }
    };
    $("#segCard").onclick = () => seg(false);
    $("#segAlt").onclick = () => seg(true);
    if (wantAlt) seg(true);
    // Zelle (número de Estados Unidos o visita desde allá): si la tarjeta no pasó, se abre solo
    zelle().then((z) => {
      if (!z || !$("#segAlt")) return;
      $("#segAlt b").textContent = "Zelle"; $("#segAlt small").textContent = "También transferencia";
      if (o.payment_status === "fallido") { $(".payseg").insertAdjacentHTML("beforebegin", `<p class="small" style="margin:0 0 10px">Algunas tarjetas de Estados Unidos no pasan con Payphone. Puedes pagar con <b>Zelle</b>.</p>`); if (!wantAlt) seg(true); }
    });
    $("#receipt").onchange = () => {
      const f = $("#receipt").files[0];
      $(".drop-empty").hidden = !!f; $(".drop-full").hidden = !f; $("#drop").classList.toggle("has", !!f);
      $("#sendReceipt").disabled = !f; $("#err").textContent = "";
      if (!f) return;
      $("#rcName").textContent = f.name.length > 34 ? f.name.slice(0, 31) + "…" : f.name;
      const img = $("#rcPrev");
      if (f.type.startsWith("image/")) { img.src = URL.createObjectURL(f); img.hidden = false; } else img.hidden = true;
    };
    $("#sendReceipt").onclick = async () => {
      const f = $("#receipt").files[0];
      if (!f) return ($("#err").textContent = "Elige la foto del comprobante.");
      $("#sendReceipt").disabled = true; $("#sendReceipt").textContent = "Enviando…";
      try {
        const up = await api("subir", { tracking_token: token });
        const { error } = await sb.storage.from("comprobantes").uploadToSignedUrl(up.path, up.token, f, { contentType: f.type || "image/jpeg" });
        if (error) throw new Error("No pudimos subir la foto. Intenta de nuevo.");
        const conZelle = $("#payTabs [aria-selected=true]")?.dataset.k === "zelle";
        if (conZelle) await sb.rpc("zelle_marca", { p_token: token, p_on: true }).then(() => {}, () => {});
        await api("comprobante", { tracking_token: token, path: up.path });
        history.replaceState(null, "", `/pedido?t=${token}`);
        await load();
        // arriba, para leer «Verificando tu transferencia» (Boris, 14 dic)
        scrollTo({ top: 0, behavior: "smooth" });
      } catch (e) { $("#err").textContent = e.message; $("#sendReceipt").disabled = false; $("#sendReceipt").textContent = "Enviar comprobante"; }
    };
  }
  clearTimeout(timer);
  if (!["entregado", "cancelado"].includes(o.status) && !unpaid) timer = setTimeout(load, 20000);
}

const waHref = (o) => `https://wa.me/${String(cfg?.whatsapp || "").replace(/\D/g, "").replace(/^0/, "593")}?text=${encodeURIComponent("Hola, consulto por mi pedido " + o.code)}`;

// Logos oficiales (tomados de los sitios de cada banco); si no hay logo, va la inicial con color
const BANK_LOGOS = [[/amazonas/i, "amazonas.png"], [/guayaquil/i, "guayaquil.svg"], [/machala/i, "machala.png", "#295135"], [/pac[ií]fico/i, "pacifico.svg"], [/pichincha/i, "pichincha.svg"]];
const BANK_COLORS = [[/amazonas/i, "#C8102E"], [/guayaquil/i, "#D2006E"], [/machala/i, "#295135"], [/pac[ií]fico/i, "#009FDF"], [/pichincha/i, "#FFDD00"], [/produbanco/i, "#00843D"], [/bolivariano/i, "#003B71"], [/internacional/i, "#E30613"]];
const bankLogo = (n) => (BANK_LOGOS.find(([re]) => re.test(n)) || [])[1];
const bankTile = (n) => (BANK_LOGOS.find(([re]) => re.test(n)) || [])[2];
const bankColor = (n) => (BANK_COLORS.find(([re]) => re.test(n)) || [0, "#C68A4E"])[1];
const bankInitial = (n) => (String(n).replace(/^banco\s+(del?\s+)?/i, "")[0] || "B").toUpperCase();
const bankSort = (n) => String(n).replace(/^banco\s+(del?\s+)?/i, "");

// Datos de Zelle: la base solo los da si el pedido está sin pagar y es de alguien de Estados Unidos
async function zelle() {
  try { const { data } = await sb.rpc("zelle_info", { p_token: token, p_us: await enUSA() }); return data?.number ? data : null; } catch { return null; }
}

// Opciones para pagar sin tarjeta: Zelle (USA), transferencia, QR de PeiGo y QR de DeUna
function renderPayOptions(info) {
  const opts = [];
  const bank = parseBank(info.bank_info);
  if (info.zelle) opts.push(["zelle", "Zelle"]);
  if (bank && bank.accounts.length) opts.push(["banco", "Transferencia directa"]);
  if (info.qr?.peigo) opts.push(["peigo", "PeiGo"]);
  if (info.qr?.deuna) opts.push(["deuna", "DeUna"]);
  if (bank) bank.accounts.sort((a, b) => bankSort(a.bank).localeCompare(bankSort(b.bank), "es", { sensitivity: "base" }));
  if (!opts.length) { $("#payTabs").innerHTML = ""; $("#payPane").innerHTML = `<p class="muted small">Escríbenos por WhatsApp y te enviamos cómo pagar.</p>`; return; }
  const show = (k) => {
    $("#payTabs").querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b.dataset.k === k));
    if (k === "zelle") {
      const z = info.zelle, cp = (v, lbl) => `<button type="button" class="copy" data-copy="${esc(v)}" aria-label="Copiar ${esc(lbl)}">Copiar</button>`;
      $("#payPane").innerHTML = `<div class="bank">
        <div class="bank-who"><span class="lbl">Envía el Zelle a este número</span><span class="row"><b class="tabnum" style="font-size:20px;color:var(--text)">${esc(fmtUS(z.number))}</b>${cp(String(z.number).replace(/\D/g, ""), "número de Zelle")}</span>${z.name ? `<span class="small">A nombre de <b style="font-size:inherit">${esc(z.name)}</b></span>` : ""}</div>
        <p class="bank-amt">Monto exacto <b class="tabnum">${money(info.total)}</b> · En la nota (memo) escribe <b>${esc(info.code)}</b> ${cp(info.code, "código del pedido")}</p>
        <p class="muted small" style="margin:0">Hazlo desde la app de tu banco de Estados Unidos.</p>
      </div>`;
      $("#payPane").querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => navigator.clipboard?.writeText(b.dataset.copy).then(() => { b.textContent = "Copiado"; setTimeout(() => (b.textContent = "Copiar"), 1600); })));
      return;
    }
    if (k === "banco") {
      // Transferencia dentro del mismo banco: solo nombre y correo (sin cédula)
      const copyBtn = (v, lbl) => `<button type="button" class="copy" data-copy="${esc(v)}" aria-label="Copiar ${esc(lbl)}">Copiar</button>`;
      $("#payPane").innerHTML = `<div class="bank">
        <div class="bank-who"><span class="lbl">A nombre de</span><b>${esc(bank.holder)}</b>${bank.email ? `<span class="row"><span>${esc(bank.email)}</span>${copyBtn(bank.email, "correo")}</span>` : ""}</div>
        <div class="bank-list">${bank.accounts.map((a) => `<div class="bank-acc" style="--bc:${bankColor(a.bank)}">
          ${bankLogo(a.bank) ? `<span class="dot logo" aria-hidden="true"${bankTile(a.bank) ? ` style="background:${bankTile(a.bank)}"` : ""}><img src="/assets/banks/${bankLogo(a.bank)}" alt="" width="28" height="28"></span>` : `<span class="dot" aria-hidden="true">${esc(bankInitial(a.bank))}</span>`}
          <span class="tx"><b>${esc(a.bank)}</b><small>Cuenta de ${esc(String(a.type || "ahorros").toLowerCase())}</small><span class="num tabnum">${esc(a.number)}</span></span>
          ${copyBtn(a.number, "número de cuenta")}</div>`).join("")}</div>
        <p class="bank-amt">Monto exacto <b class="tabnum">${money(info.total)}</b> · Referencia <b>${esc(info.code)}</b> ${copyBtn(info.code, "referencia")}</p>
      </div>`;
      $("#payPane").querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => navigator.clipboard?.writeText(b.dataset.copy).then(() => { b.textContent = "¡Copiado!"; setTimeout(() => (b.textContent = "Copiar"), 1500); })));
      return;
    }
    const url = media(info.qr[k]), name = k === "deuna" ? "DeUna" : "PeiGo";
    $("#payPane").innerHTML = `<div class="qrbox"><img src="${esc(url)}" alt="Código QR de ${name} de The Bakery Side" width="220" height="220">
      <div><p class="small" style="margin:0"><b>Desde otro celular:</b> abre ${name} y escanea el código.</p>
      <p class="small" style="margin:6px 0 0"><b>Desde este celular:</b> guarda la imagen y en ${name} elige escanear desde tu galería.</p>
      <a class="btn small" href="${esc(url)}" download="TBS-${name}.png" target="_blank" rel="noopener" style="margin-top:8px">Guardar QR</a>
      <p class="muted small" style="margin:8px 0 0">Escribe el monto exacto: <b class="tabnum">${money(info.total)}</b>.</p></div></div>`;
  };
  $("#payTabs").innerHTML = opts.map(([k, l]) => `<button type="button" role="tab" data-k="${k}">${l}</button>`).join("");
  $("#payTabs").querySelectorAll("button").forEach((b) => (b.onclick = () => show(b.dataset.k)));
  // viene del checkout con DeUna o PeiGo / Transferencia elegido: se abre esa pestaña
  const via = new URLSearchParams(location.search).get("via");
  show(opts.some(([k]) => k === via) ? via : via === "deuna" && opts.some(([k]) => k === "peigo") ? "peigo" : opts[0][0]);
}

api("config").then((c) => (cfg = c)).catch(() => {}).finally(load);
