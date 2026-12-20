import { markTest } from "./funnel.js";
markTest(); // este navegador es del equipo: no cuenta en el embudo de la web
import { sb, api, $, $$, money, esc, hhmm, when, dayLabel, orderRange, toast, waLink, waAttrs, waMode, setWaMode, waAuto, setWaAuto, openWa, fold, STATUS, todayLocal , tableSearch, localToISO } from "./common.js";
import { requireLogin, loginHTML } from "./auth.js";
import { renderManual, manualIncoming } from "./manual.js?v=21";
import { renderQuotes } from "./cotizaciones.js";
import { renderRecipes } from "./recetas.js?v=1";
import { mobileTables } from "./mtables.js?v=4";
import { themePref, setTheme } from "./theme.js?v=2";
import { uploadDeliveryPhoto } from "./foto.js?v=1";

$("#loginSlot").innerHTML = loginHTML("Panel de cocina");

const S = { tab: "pedidos", al: [], orders: [], riders: [], products: [], cats: [], settings: null, sound: false, seen: new Set(), pins: new Map(), uberAlerted: new Map(), ucode: new Map(), udq: new Map() };
const ACTIVE = ["por_confirmar", "confirmado", "preparando", "listo", "en_camino"];
const AGENDA_HOURS = 3; // los agendados aparecen en "Pedidos" desde 3 horas antes

// ---------- arranque ----------
requireLogin(async (user) => {
  const { data: prof } = await sb.from("profiles").select("role,is_master").eq("user_id", user.id).maybeSingle();
  $("#toMaster").hidden = !prof?.is_master;
  if ($("#toMasterM")) $("#toMasterM").hidden = !prof?.is_master;
  $("#tabQuotes").hidden = !prof?.is_master; // cotizaciones usan los costos: solo master
  if (prof?.role !== "admin" && !prof?.is_master) {
    $("#view").innerHTML = `<div class="panel"><h2 class="display" style="font-size:32px">Sin acceso a cocina</h2><p class="muted">Tu correo ${esc(user.email)} no está autorizado como administrador. Si eres motorizado, entra en <a href="/moto">/moto</a>.</p></div>`;
    $(".tabs").hidden = true; return;
  }
  await Promise.all([loadOrders(), loadRiders(), loadMenu(), loadSettings(), loadPartners()]);
  render();
  sb.channel("cocina").on("postgres_changes", { event: "*", schema: "public", table: "orders" }, async (p) => {
    const o = p.new;
    const fresh = o && ["por_confirmar", "confirmado"].includes(o.status) && !S.seen.has(o.id + o.status); // antes de recargar la lista
    await loadOrders();
    if (fresh) { startRing(o); flashTitle(`🔔 Pedido ${o.code}`); toast(`Pedido ${o.code}: ${STATUS[o.status]}`); }
    render();
  }).subscribe();
  S.ready = true;
  if (S.incoming) { const u = S.incoming; S.incoming = null; openIncoming(u); }
  uberAlerts();
  setInterval(() => { uberAlerts(); if (S.tab === "pedidos") render(); }, 30000); // refresca tiempos y avisa cuándo pedir el Uber
  // pedidos de aliados (AL-…): no llegan en vivo; se revisan cada 2 minutos y al volver a la pestaña
  const alRefresh = async () => { const before = new Set(S.al.map((a) => a.id + a.status)); await loadPartners();
    const nuevo = S.al.find((a) => a.status === "recibido" && !before.has(a.id + a.status));
    if (nuevo && before.size) { toast(`🤝 ${nuevo.trade_name} pidió ${nuevo.code}`); flashTitle(`🤝 Pedido ${nuevo.code}`); }
    if (["pedidos", "agenda", "historial"].includes(S.tab)) render(); };
  setInterval(alRefresh, 120000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) alRefresh(); });
});

$$(".tabs [data-tab]").forEach((b) => b.addEventListener("click", () => { S.tab = b.dataset.tab; S.editing = null; render(); }));

mobileTables($("#view"));
// ---------- celular: barra fija abajo + hoja "Más" (en la computadora se ven las pestañas de siempre) ----------
const MOBILE = matchMedia("(max-width: 700px)");
const MAS_TABS = ["historial", "recetas", "motorizados", "cotizaciones", "ajustes"];
function mobileSetup() {
  const on = MOBILE.matches && !$("#app").hidden;
  document.body.classList.toggle("has-mnav", on);
  $("#mnav").hidden = !on;
  if (!on) closeSheet();
}
MOBILE.addEventListener?.("change", () => { mobileSetup(); render(); });
// Se recuerda la sección abierta (si se recarga la página) y dónde quedó cada lista
const SCROLL = {};
const saveTab = () => { try { sessionStorage.setItem("tbs_cocina_tab", S.tab); } catch {} };
function restoreScroll(tab) { const y = SCROLL[tab] || 0; window.scrollTo(0, y); if (y) setTimeout(() => window.scrollTo(0, y), 250); }
try { const t = sessionStorage.getItem("tbs_cocina_tab"); if (t && ["pedidos", "agenda", "historial", "motorizados", "menu", "recetas"].includes(t)) S.tab = t; } catch {}
$$("#mnav [data-m]").forEach((b) => b.addEventListener("click", () => {
  const m = b.dataset.m;
  if (m !== "mas") SCROLL[S.tab] = window.scrollY;
  if (m === "mas") { openSheet(); return; }
  if (m === S.tab && !S.detail) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  S.tab = m; S.editing = null; S.detail = null; closeSheet(); render(); saveTab(); restoreScroll(m);
}));
function mobileNavState() {
  $$("#mnav [data-m]").forEach((b) => {
    const cur = b.dataset.m === S.tab || (b.dataset.m === "mas" && MAS_TABS.includes(S.tab));
    if (cur) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  [["#cntActive", "#mCntActive"], ["#cntAgenda", "#mCntAgenda"]].forEach(([a, b]) => { $(b).hidden = $(a).hidden; $(b).textContent = $(a).textContent; });
}
const SHEET_ICO = { historial: "🕘", recetas: "📖", motorizados: "🛵", cotizaciones: "🧾", ajustes: "🏪" };
function openSheet() {
  const s = S.settings || {};
  const items = [
    ["historial", "Historial", "Entregados y cancelados de 3 días"],
    ["recetas", "Recetas", "Modo cocina, paso a paso"],
    ["motorizados", "Motorizados", "Quién está activo"],
    ...(!$("#tabQuotes").hidden ? [["cotizaciones", "Cotizaciones", "Eventos y pedidos grandes"]] : []),
    ["ajustes", "Tienda y horario", s.store_open ? "Abierta · recibiendo pedidos" : "Cerrada"],
  ];
  $("#msheetBody").innerHTML = `
    <div class="msheet-list">${items.map(([t, n, d]) => `<button type="button" data-goto="${t}"${S.tab === t ? ' aria-current="page"' : ""}><span class="mi" aria-hidden="true">${SHEET_ICO[t]}</span><span class="mt"><b>${n}</b><small>${esc(d)}</small></span><span class="mchev" aria-hidden="true">›</span></button>`).join("")}
      ${!$("#toMaster").hidden ? `<a href="/master"><span class="mi" aria-hidden="true">📊</span><span class="mt"><b>Panel master</b><small>Ventas, gastos, menú y costos</small></span><span class="mchev" aria-hidden="true">›</span></a>` : ""}</div>
    ${$("#bell") || ($("#installApp") && !$("#installApp").hidden) ? `<div class="msheet-list">${$("#bell") ? `<button type="button" data-proxy="bell"><span class="mi" aria-hidden="true">🔔</span><span class="mt"><b>Avisos en el celular</b><small>${esc($("#bell").textContent.replace(/^🔔\s*/, ""))}</small></span><span class="mchev" aria-hidden="true">›</span></button>` : ""}${$("#installApp") && !$("#installApp").hidden ? `<button type="button" data-proxy="installApp"><span class="mi" aria-hidden="true">📲</span><span class="mt"><b>Instalar como app</b><small>Abre Cocina desde la pantalla de inicio</small></span><span class="mchev" aria-hidden="true">›</span></button>` : ""}</div>` : ""}
    <div class="msheet-theme" role="radiogroup" aria-label="Tema"><span>Tema</span>${[["auto", "Automático"], ["claro", "Claro"], ["oscuro", "Oscuro"]].map(([k, l]) => `<button type="button" role="radio" data-theme="${k}" aria-checked="${themePref() === k}">${l}</button>`).join("")}</div>
    <div class="msheet-acct"><span class="mav" aria-hidden="true">${esc(($("#whoami").textContent || "?").trim()[0] || "?").toUpperCase()}</span><span class="mwho">${esc($("#whoami").textContent || "")}</span>
      ${!$("#setPass").hidden ? `<button type="button" class="btn small" data-proxy="setPass">Contraseña</button>` : ""}<button type="button" class="btn small ghost danger" data-proxy="logout">Salir</button></div>`;
  const sh = $("#msheet"); sh.hidden = false;
  requestAnimationFrame(() => sh.classList.add("on"));
  document.body.classList.add("sheet-open");
}
function closeSheet() {
  const sh = $("#msheet"); if (!sh || sh.hidden) return;
  sh.classList.remove("on"); document.body.classList.remove("sheet-open");
  setTimeout(() => { if (!sh.classList.contains("on")) sh.hidden = true; }, 220);
}
$("#msheet").addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) { closeSheet(); return; }
  const g = e.target.closest("[data-goto]");
  if (g) { SCROLL[S.tab] = window.scrollY; S.tab = g.dataset.goto; S.editing = null; S.detail = null; closeSheet(); render(); saveTab(); restoreScroll(S.tab); return; }
  const th = e.target.closest("[data-theme]");
  if (th) { setTheme(th.dataset.theme); $$("#msheet [data-theme]").forEach((b) => b.setAttribute("aria-checked", b === th)); return; }
  const p = e.target.closest("[data-proxy]");
  if (p) { closeSheet(); $("#" + p.dataset.proxy).click(); if (p.dataset.proxy === "setPass") setTimeout(() => $("#passBox")?.scrollIntoView({ block: "center" }), 50); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

// filtros por etapa (solo celular) y "Por hacer": lo que hay que preparar, sumado
const STAGES = [["todos", "Todos", null], ["pago", "Por pagar", ["por_confirmar"]], ["prep", "Por preparar", ["confirmado"]], ["horno", "Preparando", ["preparando"]], ["salida", "Listos y en camino", ["listo", "en_camino"]]];
function stageChips(active) {
  if (!STAGES.some(([k]) => k === S.stage)) S.stage = "todos";
  return `<div class="mstages" role="tablist" aria-label="Etapa">${STAGES.map(([k, n, st]) => {
    const c = st ? active.filter((o) => st.includes(o.status)).length : active.length;
    return `<button type="button" role="tab" data-stage="${k}" aria-selected="${S.stage === k}"${c || k === "todos" ? "" : " disabled"}>${n}<span>${c}</span></button>`;
  }).join("")}</div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-stage]"); if (!b) return;
  S.stage = b.dataset.stage; render();
  const sel = document.querySelector(`.mstages [data-stage="${S.stage}"]`), row = sel?.parentElement;
  if (row) row.scrollLeft = sel.offsetLeft - (row.clientWidth - sel.offsetWidth) / 2;
});
function sumItems(list) {
  const sum = new Map();
  list.forEach((o) => o.order_items.forEach((i) => {
    const m = String(i.name).match(/^(.*?) \(([^()]*)\)$/);
    const n = m ? `${m[1]} · ${m[2]}` : String(i.name);
    sum.set(n, (sum.get(n) || 0) + Number(i.quantity || 0));
  }));
  return [...sum].sort((a, b) => b[1] - a[1]);
}
function todoStrip(list, title) {
  const it = sumItems(list); if (!it.length) return "";
  return `<div class="mtodo"><h3>${esc(title)}</h3><div class="mtodo-row">${it.map(([n, q]) => `<span><b>${q}</b>${esc(n)}</span>`).join("")}</div></div>`;
}

// ---------- ubicación del cliente que llega desde el mapa de WhatsApp ----------
// La extensión de Chrome "TBS · Mapas de WhatsApp" abre /cocina?ubicacion=<enlace> o, si Cocina ya está abierta,
// le manda el evento "tbs-ubicacion". Se abre "＋ Pedido WhatsApp" con la ubicación y el envío calculado.
async function openIncoming(url) {
  if (!S.ready) { S.incoming = url; return; }
  S.tab = "nuevo"; S.editing = null;
  const v = $("#view");
  if (v.dataset.on !== "nuevo") v.innerHTML = "";
  v.dataset.on = "nuevo"; render();
  try { await manualIncoming(v, url); } catch (e) { toast(e.message || "No se pudo abrir la ubicación."); }
}
window.tbsUbicacion = (u) => { window.focus(); openIncoming(String(u)); return true; }; // la extensión lo llama directo
window.addEventListener("tbs-ubicacion", (e) => { if (e.detail) { window.focus(); openIncoming(String(e.detail)); } });
{
  const q = new URLSearchParams(location.search), u = q.get("ubicacion");
  if (u) { q.delete("ubicacion"); history.replaceState(null, "", location.pathname + (q.size ? "?" + q : "") + location.hash); openIncoming(u); }
}

// ---------- datos ----------
async function loadOrders() {
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  // added_at marca lo agregado después (Editar pedido); si la columna aún no existe, se carga sin ella
  const q = (items) => sb.from("orders")
    .select(`*, order_items(${items}), riders(full_name,phone)`)
    .or(`status.in.(${ACTIVE.join(",")}),created_at.gte."${since}",scheduled_for.gte."${new Date().toISOString()}"`)
    .order("created_at", { ascending: false }).limit(300);
  let { data, error } = await q("id,name,quantity,line_total,options,added_at");
  if (error && /added_at/.test(error.message)) ({ data, error } = await q("id,name,quantity,line_total,options"));
  if (error) return toast("No pudimos cargar los pedidos: " + error.message);
  S.orders = data;
  data.forEach((o) => S.seen.add(o.id + o.status));
  // PIN de entrega de los pedidos en curso (solo cocina y master pueden leerlos)
  const live = data.filter((o) => ACTIVE.includes(o.status)).map((o) => o.id);
  if (live.length) {
    const { data: pins } = await sb.from("order_pins").select("order_id,pin,attempts").in("order_id", live);
    S.pins = new Map((pins || []).map((p) => [p.order_id, p]));
  }
}
async function loadRiders() { const { data } = await sb.from("riders").select("*").order("full_name"); S.riders = (data || []).filter((r) => !r.archived_at); }
async function loadMenu() {
  const [c, p] = await Promise.all([sb.from("categories").select("*").order("sort"), sb.from("products").select("*").order("sort")]);
  S.cats = c.data || []; S.products = p.data || [];
}
async function loadSettings() { const { data } = await sb.from("settings").select("*").single(); S.settings = data; }

// ---------- sonido y avisos: siempre activos ----------
// El navegador solo deja sonar después del primer toque en la página: cualquier toque lo desbloquea.
// Arriba queda una campanita discreta; un puntito tostado indica que falta ese primer toque
// (o que los avisos del celular no están activos). Tocarla activa todo y hace sonar una prueba.
let ctx;
S.sound = true;
try { localStorage.removeItem("tbs-cocina-sonido"); } catch {}
function audioReady() { return ctx && ctx.state === "running"; }
function unlockAudio() {
  try { ctx ||= new AudioContext(); if (ctx.state === "suspended") ctx.resume().then(() => { soundLabel(); uberAlerts(); }, () => {}); } catch {}
  soundLabel();
}
const BELL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20a2 2 0 0 0 4 0"/></svg><i aria-hidden="true"></i>`;
function soundLabel() {
  const b = $("#sound"); if (!b) return;
  const push = window.tbsPush?.state?.() ?? "on"; // on · off · denied · help
  const warn = !audioReady() || push === "off";
  if (!b.querySelector("svg")) b.innerHTML = BELL;
  b.dataset.warn = warn ? "1" : "";
  const msg = !audioReady() ? "Toca la pantalla para activar el sonido" : push === "off" ? "Toca para activar los avisos" : push === "denied" ? "Sonido activo · avisos bloqueados en el navegador" : "Sonido y avisos activos";
  b.title = msg; b.setAttribute("aria-label", msg);
}
["pointerdown", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, unlockAudio, { passive: true }));
addEventListener("tbs-push", soundLabel);
unlockAudio(); // si el navegador ya lo permite (app instalada), queda listo sin tocar nada
setTimeout(soundLabel, 300);
$("#sound").onclick = async () => {
  unlockAudio(); setTimeout(beep, 60);
  if (window.tbsPush?.state?.() === "off") await window.tbsPush.ensure(true);
  toast(window.tbsPush?.state?.() === "denied" ? "Sonido activo. Los avisos están bloqueados: actívalos en los ajustes del navegador para este sitio." : "Sonido y avisos activos 🔔");
  soundLabel();
};
let titleTimer;
function flashTitle(msg) {
  if (!document.hidden) return;
  const base = document.title; let on = false;
  clearInterval(titleTimer);
  titleTimer = setInterval(() => { document.title = (on = !on) ? msg : base; }, 1000);
  document.addEventListener("visibilitychange", () => { clearInterval(titleTimer); document.title = base; }, { once: true });
}
// Aviso de Uber: distinto al de pedido nuevo (bocina grave de dos tonos, tres veces)
function beepUber() {
  try { navigator.vibrate?.([200, 120, 200]); } catch {}
  if (!S.sound) return false;
  if (!audioReady()) { unlockAudio(); if (!audioReady()) return false; }
  [[0, 523], [0.22, 392], [0.6, 523], [0.82, 392], [1.2, 523], [1.42, 392]].forEach(([t, f]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square"; o.frequency.value = f; g.gain.value = 0.07;
    o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18);
  });
  return true;
}
// Timbre de pedido nuevo: suena 5 segundos por pedido (si llegan varios, en fila) y se calla solo.
const RING_SECONDS = 5;
function chime() {
  if (!S.sound) return false;
  if (!audioReady()) { unlockAudio(); if (!audioReady()) return false; }
  [[0, 784], [0.18, 988], [0.36, 1175], [0.7, 784], [0.88, 988], [1.06, 1175]].forEach(([t, f]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.17);
    o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18);
  });
  return true;
}
const ring = { until: 0 };
function startRing() {
  try { navigator.vibrate?.([400, 200, 400, 200, 400]); } catch {} // Android: vibra aunque esté en silencio
  const now = Date.now(), from = Math.max(now, ring.until);
  ring.until = from + RING_SECONDS * 1000;
  for (let t = 0; t < RING_SECONDS * 1000; t += 1250) setTimeout(chime, from - now + t);
}
function beep() {
  if (!S.sound) return;
  if (!audioReady()) { unlockAudio(); if (!audioReady()) return; }
  [0, 0.25].forEach((t) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15); });
}

// ---------- vista ----------
// "Datos del cliente y entrega" (y la lista de sin pagar) quedan abiertos 60 s desde que se abren, aunque la lista se redibuje
const MORE_SECONDS = 60;
const OPEN_MORE = new Map(); // clave → hora en que se abrió
const isOpenMore = (k) => { const t = OPEN_MORE.get(k); if (t && Date.now() - t < MORE_SECONDS * 1000) return true; OPEN_MORE.delete(k); return false; };
document.addEventListener("toggle", (e) => {
  const d = e.target, k = d?.dataset?.more;
  if (!k) return;
  if (!d.open) { OPEN_MORE.delete(k); return; }
  if (isOpenMore(k)) return; // se volvió a dibujar abierto: conserva su hora
  const t = Date.now(); OPEN_MORE.set(k, t);
  setTimeout(() => {
    if (OPEN_MORE.get(k) !== t) return;
    OPEN_MORE.delete(k);
    document.querySelectorAll(`details[data-more="${CSS.escape(k)}"]`).forEach((x) => (x.open = false));
  }, MORE_SECONDS * 1000);
}, true);
// ---------- aliados (tiendas que venden TBS): pedidos AL-… ----------
async function loadPartners() {
  const { data, error } = await sb.rpc("kitchen_partner_orders");
  if (!error) S.al = data || [];
}
const alOpen = (a) => ["recibido", "confirmado"].includes(a.status);
const alAsOrder = (a) => ({ order_items: (a.items || []).map((i) => ({ name: i.name, quantity: i.qty })) }); // para «Producir»
const AL_ST = { recibido: "Nuevo · por confirmar", confirmado: "Confirmado", entregado: "Entregado" };
function alCard(a) {
  const dia = new Date(`${a.deliver_on}T12:00:00-05:00`).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Guayaquil" });
  const late = alOpen(a) && a.deliver_on < todayLocal();
  const main = a.status === "recibido" ? `<button class="btn primary" data-al="confirmar" data-id="${a.id}">Confirmar pedido</button>`
    : a.status === "confirmado" ? `<button class="btn primary" data-al="entregarAsk" data-id="${a.id}">Entregado</button>` : "";
  return `<article class="ocard" data-s="${a.status === "recibido" ? "por_confirmar" : a.status}">
    <div class="ohead"><span class="oid">${esc(a.code)} <span class="wa-tag">Aliado</span></span><span class="st st-${a.status === "recibido" ? "por_confirmar" : a.status}">${AL_ST[a.status] || esc(a.status)}</span></div>
    <div class="owhen tabnum">${late ? "⚠️ Atrasado · " : ""}Entrega ${esc(dia)} · ${esc(a.delivery_time)}</div>
    <div class="oname"><b>${esc(a.trade_name)}</b><span>${esc(a.owner_name || "")}</span></div>
    <ul class="kitems">${(a.items || []).map((i) => `<li><b>${i.qty}</b> ${esc(i.name)}</li>`).join("")}</ul>
    ${a.note ? `<div class="small" style="margin:6px 0">📝 ${esc(a.note)}</div>` : ""}
    <details class="more"><summary>Datos de entrega</summary><dl class="meta kv">
      ${kv("Dirección", esc(a.address || "—"))}${a.lat && a.lng ? kv("Ubicación", `<a href="https://www.google.com/maps/search/?api=1&query=${a.lat},${a.lng}" target="_blank" rel="noopener">Ver en el mapa</a>`) : ""}
      ${a.reference ? kv("Referencia", esc(a.reference)) : ""}${kv("Total", `<b>${money(a.total)}</b> <span class="muted">· ${money(a.subtotal)} + IVA ${money(a.iva)}</span>`)}
      ${a.status === "entregado" ? kv("Entregado", `${hhmm(a.delivered_at)}${a.received_by ? ` · recibió ${esc(a.received_by)}` : ""}`) : ""}
    </dl></details>
    ${a.delivery_photo ? `<a href="${esc(a.delivery_photo)}" target="_blank" rel="noopener"><img src="${esc(a.delivery_photo)}" alt="Foto de la entrega" loading="lazy" style="margin-top:6px;width:120px;height:90px;object-fit:cover;border-radius:10px"></a>` : ""}
    ${main ? `<div class="acts main">${main}${a.owner_phone ? ` <a class="btn small" ${waAttrs(a.owner_phone, `Hola ${String(a.owner_name || "").split(" ")[0]}, le escribimos de The Bakery Side por su pedido ${a.code}.`)}>WhatsApp</a>` : ""}</div>` : ""}
    <div class="confirm-row" data-alrec="${a.id}" hidden><input class="in" placeholder="¿Quién recibió? (opcional)" data-alname="${a.id}" style="flex:1;min-width:160px"><label class="btn small" style="cursor:pointer">📷 <span data-alfname="${a.id}">Foto</span><input type="file" accept="image/*" capture="environment" data-alphoto="${a.id}" hidden></label><button class="btn small primary" data-al="entregar" data-id="${a.id}">Confirmar entregado</button></div>
  </article>`;
}
document.addEventListener("change", (e) => {
  const f = e.target.closest("[data-alphoto]"); if (!f || !f.files[0]) return;
  const n = document.querySelector(`[data-alfname="${f.dataset.alphoto}"]`); if (n) n.textContent = "Foto ✓";
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-al]"); if (!b) return;
  const id = b.dataset.id, act = b.dataset.al;
  if (act === "entregarAsk") { const r = document.querySelector(`[data-alrec="${id}"]`); if (r) r.hidden = !r.hidden; return; }
  const name = act === "entregar" ? (document.querySelector(`[data-alname="${id}"]`)?.value || "") : null;
  b.disabled = true;
  const file = act === "entregar" ? document.querySelector(`[data-alphoto="${id}"]`)?.files[0] : null;
  if (file) { // la foto va primero: así el correo de «entregado» a la tienda ya la lleva
    const a0 = S.al.find((x) => x.id === id);
    try {
      toast("Subiendo foto…");
      const url = await uploadDeliveryPhoto(file, a0.partner_id, a0.code);
      const r = await sb.rpc("kitchen_partner_order_photo", { p_id: id, p_photo: url });
      if (r.error) throw r.error;
    } catch (x) { b.disabled = false; return toast(x.message || "No se pudo subir la foto", 4000); }
  }
  const { error } = await sb.rpc("kitchen_partner_order_set", { p_id: id, p_status: act === "confirmar" ? "confirmado" : "entregado", p_received_by: name });
  b.disabled = false;
  if (error) return toast(error.message);
  const a = S.al.find((x) => x.id === id);
  toast(act === "confirmar" ? `${a?.code || "Pedido"} confirmado. Avísale por WhatsApp 🤎` : `${a?.code || "Pedido"} entregado. Ya cuenta en su stock.`);
  await loadPartners(); render(true);
});

function render(force = false) {
  // mientras se edita un pedido no se redibuja la lista (se perdería lo que se está escribiendo)
  if (S.editing && !force && ["pedidos", "agenda", "historial"].includes(S.tab)) { S.pendingRender = true; return; }
  $$(".tabs [data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === S.tab));
  const soon = Date.now() + AGENDA_HOURS * 3600000;
  const isAgenda = (o) => o.scheduled_for && new Date(o.scheduled_for).getTime() > soon && ["confirmado", "por_confirmar"].includes(o.status);
  const active = S.orders.filter((o) => ACTIVE.includes(o.status) && !isAgenda(o));
  const agenda = S.orders.filter((o) => isAgenda(o) || (o.scheduled_for && o.status === "pendiente_pago" && new Date(o.scheduled_for) > new Date()));
  const todayS = todayLocal();
  const alToday = S.al.filter((a) => alOpen(a) && a.deliver_on <= todayS), alFut = S.al.filter((a) => alOpen(a) && a.deliver_on > todayS);
  const ca = $("#cntActive"); ca.hidden = !(active.length + alToday.length); ca.textContent = active.length + alToday.length;
  const cg = $("#cntAgenda"); const agPaid = agenda.filter((o) => o.status !== "pendiente_pago").length + alFut.length; cg.hidden = !agPaid; cg.textContent = agPaid;
  mobileSetup(); mobileNavState();

  const v = $("#view");
  // el formulario de pedido por WhatsApp no se redibuja con cada actualización
  if (S.tab === "nuevo") { if (v.dataset.on !== "nuevo") { v.dataset.on = "nuevo"; renderManual(v); } return; }
  // cotizaciones: tampoco se redibuja cuando entra un pedido (se perdería lo que se está escribiendo)
  if (S.tab === "cotizaciones") { if (v.dataset.on !== "cotizaciones") { v.dataset.on = "cotizaciones"; renderQuotes(v); } return; }
  // recetas (modo cocina): no se redibuja con los pedidos que entran
  if (S.tab === "recetas") { if (v.dataset.on !== "recetas") { v.dataset.on = "recetas"; renderRecipes(v); } return; }
  v.dataset.on = S.tab;
  document.body.classList.toggle("is-board", S.tab === "pedidos" && boardOn()); // el tablero usa todo el ancho
  // celular: detalle del pedido a pantalla completa
  const det = (MOBILE.matches || tabletOn()) && S.detail && ["pedidos", "agenda", "historial"].includes(S.tab) ? S.orders.find((x) => String(x.id) === String(S.detail)) : null;
  document.body.classList.toggle("in-detail", Boolean(det) && MOBILE.matches);
  document.body.classList.toggle("is-ipad", tabletOn() && S.tab === "pedidos");
  if (S.detail && !det) S.detail = null;
  if (det) { v.innerHTML = MOBILE.matches ? detailHTML(det) : tdetailHTML(det); return; }
  if (S.tab === "pedidos" && tabletOn()) { v.innerHTML = tabletHTML(active, agenda, alToday); return; }
  if (S.tab === "pedidos") {
    const today = new Date().toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" });
    const isToday = (d) => d && new Date(d).toLocaleDateString("es-EC", { timeZone: "America/Guayaquil" }) === today;
    const done = S.orders.filter((o) => o.status === "entregado" && isToday(o.delivered_at));
    const sales = S.orders.filter((o) => o.payment_status === "pagado" && o.status !== "cancelado" && isToday(o.paid_at)).reduce((s, o) => s + Number(o.subtotal), 0);
    const unpaid = S.orders.filter((o) => o.status === "pendiente_pago" && !o.scheduled_for && Date.now() - new Date(o.created_at) < 2 * 3600000);
    const by = (st) => active.filter((o) => st.includes(o.status)).sort((a, b) => new Date(a.eta) - new Date(b.eta));
    const show = (k) => !MOBILE.matches || !S.stage || S.stage === "todos" || S.stage === k;
    v.innerHTML = `
      <div class="stats"><div><b>${active.length}</b>en curso</div><div><b>${done.length}</b>entregados hoy</div><div><b>${money(sales)}</b>vendido hoy en productos</div>
        <div class="view-toggle" role="group" aria-label="Vista"><button type="button" data-view="lista" aria-pressed="${!boardOn()}">☰ Lista</button><button type="button" data-view="tablero" aria-pressed="${boardOn()}">▦ Tablero</button><button type="button" data-view="ipad" aria-pressed="false">▣ iPad</button></div></div>
      ${boardOn() ? `<div class="board">${[
        ["Por preparar", by(["por_confirmar", "confirmado"]), "prep", "Todo al día ✨"], ["Preparando", by(["preparando"]), "cook", "Nada en el horno"],
        ["Listo", by(["listo"]), "ready", "Nada esperando"], ["En camino", by(["en_camino"]), "road", "Nada en camino 🛵"],
      ].map(([t, l, k, empty]) => `<section class="bcol bcol-${k}" aria-label="${t}"><h2 class="bcol-h"><i aria-hidden="true"></i>${t}<span>${l.length}</span></h2>${l.length ? bundle(l).map(card).join("") : `<p class="bcol-empty">${empty}</p>`}</section>`).join("")}</div>` : `
      ${MOBILE.matches && active.length ? stageChips(active) + (S.stage === "prep" ? todoStrip(by(["confirmado"]), "Por preparar") : S.stage === "horno" ? todoStrip(by(["preparando"]), "En el horno") : ["todos", undefined].includes(S.stage) ? todoStrip(by(["confirmado", "preparando"]), "Por hacer") : "") : ""}
      ${show("pago") ? group("Por confirmar pago", by(["por_confirmar"])) : ""}
      ${show("prep") ? group("Confirmados · por preparar", by(["confirmado"])) : ""}
      ${show("horno") ? group("En preparación", by(["preparando"])) : ""}
      ${show("salida") ? group("Listos y en camino", by(["listo", "en_camino"])) : ""}`}
      ${alToday.length ? `<h2 class="group-title">🤝 Aliados · entregar hoy</h2>${todoStrip(alToday.map(alAsOrder), "Producir para aliados")}<div class="cards">${alToday.map(alCard).join("")}</div>` : ""}
      ${!active.length && !alToday.length ? `<div class="panel"><p class="muted">No hay pedidos en curso. Cuando entre uno, aparecerá aquí y sonará.</p></div>` : ""}
      ${unpaid.length ? `<details style="margin-top:18px" data-more="unpaid"${isOpenMore("unpaid") ? " open" : ""}><summary class="muted">Pedidos sin pagar en las últimas 2 horas (${unpaid.length})</summary><div class="cards" style="margin-top:10px">${unpaid.map(card).join("")}</div></details>` : ""}`;
  } else if (S.tab === "agenda") {
    // pedidos de clientes y de aliados, juntos por día
    const ents = [...agenda.map((o) => ({ t: new Date(o.scheduled_for).getTime(), o })), ...alFut.map((a) => ({ t: new Date(`${a.deliver_on}T${a.delivery_time}:00-05:00`).getTime(), a }))].sort((x, y) => x.t - y.t);
    const days = {};
    ents.forEach((x) => { const k = new Date(x.t).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Guayaquil" }); const d = (days[k] ||= { t: x.t, os: [], al: [] }); x.o ? d.os.push(x.o) : d.al.push(x.a); });
    const dk = Object.keys(days);
    const short = (d) => new Date(d.t).toLocaleDateString("es-EC", { weekday: "short", day: "numeric", timeZone: "America/Guayaquil" });
    v.innerHTML = dk.length
      ? `<div class="mdays" aria-label="Días con entregas">${dk.map((d, n) => `<a href="#dia-${n}"><span>${esc(short(days[d]))}</span><b>${days[d].os.length + days[d].al.length}</b></a>`).join("")}</div>`
        + Object.entries(days).map(([d, { os, al }], n) => `<div class="agday" id="dia-${n}"><h2 class="group-title">${esc(d)}</h2>${todoStrip(os.filter((o) => o.status !== "pendiente_pago").concat(al.map(alAsOrder)), "Producir")}<div class="cards">${bundle(os).map(card).join("")}${al.map(alCard).join("")}</div></div>`).join("")
      : `<div class="panel"><p class="muted">No hay entregas agendadas para más adelante. Los pedidos agendados pasan a «Pedidos» ${AGENDA_HOURS} horas antes de su hora.</p></div>`;
  } else if (S.tab === "historial") {
    const list = S.orders.filter((o) => ["entregado", "cancelado"].includes(o.status));
    const alDone = S.al.filter((a) => a.status === "entregado");
    v.innerHTML = list.length || alDone.length ? `<div class="cards">${bundle(list).map(card).join("")}${alDone.map(alCard).join("")}</div>` : `<div class="panel"><p class="muted">Aquí verás los pedidos entregados y cancelados de los últimos 3 días.</p></div>`;
  } else if (S.tab === "motorizados") renderRiders();
  else if (S.tab === "menu") renderMenu();
  else if (S.tab === "ajustes") renderSettings();
}
// Vista tablero (solo en pantallas anchas; se recuerda en este equipo). En el celular siempre es lista.
const WIDE = matchMedia("(min-width: 1100px)");
const boardOn = () => { try { return WIDE.matches && localStorage.getItem("tbs_cocina_vista") === "tablero"; } catch { return false; } };
WIDE.addEventListener?.("change", () => { if (S.tab === "pedidos") render(); });
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]"); if (!b) return;
  try { localStorage.setItem("tbs_cocina_vista", b.dataset.view); } catch {}
  render();
});
// ---------- iPad: vista tipo app de pedidos (tarjetas cortas por estado + detalle en dos columnas) ----------
// Se elige con «▣ iPad» y se recuerda en este equipo. En un iPad (pantalla táctil de 701 a 1400 px) sale sola la primera vez.
const TABLET = matchMedia("(min-width: 701px) and (max-width: 1400px) and (pointer: coarse)");
const tabletOn = () => { if (MOBILE.matches) return false; try { const v = localStorage.getItem("tbs_cocina_vista"); return v === "ipad" || (!v && TABLET.matches); } catch { return false; } };
const TF = [["todos", "Todos"], ["nuevos", "Nuevos", ["por_confirmar", "confirmado"]], ["preparando", "Preparando", ["preparando"]], ["listos", "Listos", ["listo"]], ["camino", "En camino", ["en_camino"]], ["agenda", "Agendados"]];
const shortName = (n) => { const p = String(n || "").trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0] || "—"; };
const itemsCount = (o) => o.order_items.reduce((s, i) => s + Number(i.quantity || 0), 0);
function tabletHTML(active, agenda, alToday) {
  const f = S.tf || "todos";
  const cnt = (k, st) => k === "todos" ? active.length : k === "agenda" ? agenda.filter((o) => o.status !== "pendiente_pago").length : active.filter((o) => st.includes(o.status)).length;
  const def = TF.find((x) => x[0] === f) || TF[0];
  const ord = (l) => l.sort((a, b) => new Date(a.scheduled_for || a.eta) - new Date(b.scheduled_for || b.eta));
  const list = ord(f === "todos" ? [...active] : f === "agenda" ? agenda.filter((o) => o.status !== "pendiente_pago") : active.filter((o) => def[2].includes(o.status)));
  const empty = { todos: "No hay pedidos en curso. Cuando entre uno, aparecerá aquí y sonará 🤎", nuevos: "No hay pedidos nuevos", preparando: "Nada en el horno", listos: "Nada esperando", camino: "Nada en camino 🛵", agenda: "No hay pedidos agendados" }[f];
  return `<div class="tbar">
      <div class="tpills" role="group" aria-label="Filtrar pedidos">${TF.map(([k, t, st]) => `<button type="button" data-tf="${k}" aria-pressed="${k === f}">${t} <b>${cnt(k, st)}</b></button>`).join("")}</div>
      <div class="view-toggle" role="group" aria-label="Vista"><button type="button" data-view="lista" aria-pressed="false">☰ Lista</button><button type="button" data-view="ipad" aria-pressed="true">▣ iPad</button></div>
    </div>
    ${list.length ? `<div class="tgrid">${list.map(tcard).join("")}</div>` : `<div class="tempty">${empty}</div>`}
    ${alToday.length && f === "todos" ? `<h2 class="group-title">🤝 Aliados · entregar hoy</h2><div class="cards">${alToday.map(alCard).join("")}</div>` : ""}`;
}
function tLine(o) {
  if (o.fulfillment === "pickup") return `🛍️ Retira en la cocina`;
  const rider = o.riders ? esc(o.riders.full_name.split(" ")[0]) : "";
  const code = udCode(o);
  if (udActive(o)) return `${ICON.moto}Uber Direct · ${esc(UD_ST[o.uber_direct_status] || "pedido")}${o.uber_courier?.name ? ` · ${esc(o.uber_courier.name.split(" ")[0])}` : ""}${code ? ` · código <b>${esc(code)}</b>` : ""}`;
  if (o.status === "en_camino") return `${ICON.moto}En camino${rider ? ` · ${rider}` : " con Uber"}${code ? ` · código <b>${esc(code)}</b>` : ""}`;
  if (rider) return `${ICON.moto}${rider}${o.rider_accepted_at ? " · aceptó" : " · sin aceptar"}`;
  if (o.uber_requested_at) return `${ICON.moto}Uber pedido a las ${hhmm(o.uber_requested_at)}`;
  if (o.status === "listo") return `<span class="tc-warn">${ICON.moto}Falta pedir el Uber</span>`;
  return `${ICON.pin}${Number(o.distance_km || 0).toFixed(1)} km · envío ${Number(o.delivery_fee) > 0 ? money(o.delivery_fee) : "gratis"}`;
}
function tNote(o) {
  if (o.recipient_name) return `🎁 Regalo para <b>${esc(o.recipient_name)}</b>${o.gift_message ? ` · “${esc(o.gift_message)}”` : ""}`;
  if (balancePending(o)) return `🎉 Cobrar saldo de ${money(o.balance_due)}`;
  if (extraDue(o)) return extraDue(o) > 0 ? `➕ Cobrar diferencia de ${money(extraDue(o))}` : `↩️ Devolver ${money(-extraDue(o))}`;
  if (o.reference) return `💬 ${esc(o.reference)}`;
  return "";
}
function tItem(i) {
  const m = String(i.name).match(/^(.*?) \(([^()]*)\)$/);
  const name = m && Array.isArray(i.options) && i.options.length ? m[1] : i.name;
  const opts = Array.isArray(i.options) ? i.options.filter((x) => x.group !== "Endulzante" || x.choice !== "Sin endulzante") : [];
  return `<li><b>${i.quantity}</b><span>${esc(name)}${opts.length ? `<small>${opts.map((x) => esc(x.choice)).join(" · ")}</small>` : ""}</span></li>`;
}
function tcard(o) {
  if (o._batch) return batchCard(o);
  const pick = o.fulfillment === "pickup", n = itemsCount(o), note = tNote(o);
  const when = o.scheduled_for ? `${dayLabel(o.scheduled_for)} · ${orderRange(o, win())}` : `Entre ${orderRange(o, win())}`;
  const its = [...o.order_items], more = its.length > 6 ? its.length - 5 : 0;
  return `<article class="tcard" data-topen="${o.id}" data-s="${o.status}"${timeState(o) ? ` data-t="${timeState(o)}"` : ""} tabindex="0">
    <header class="tc-h">
      <div class="tc-top"><span class="tc-st">${STATUS[o.status]}</span><span class="tc-type">${pick ? "Retiro" : "Delivery"}</span></div>
      <div class="tc-row"><b class="tc-name">${esc(shortName(o.recipient_name || o.customer_name))}</b><span class="tc-code">${esc(o.code)}</span></div>
    </header>
    <div class="tc-sec tc-when tabnum">${esc(when)} ${relTime(o)}</div>
    <div class="tc-sec tc-line">${tLine(o)}</div>
    <div class="tc-sec tc-meta"><span>🧾 ${n} ${n === 1 ? "producto" : "productos"}</span>${o.channel === "whatsapp" || /WhatsApp/.test(o.payment_ref || "") ? `<span>WhatsApp</span>` : ""}${o.payment_status !== "pagado" ? `<span class="tc-warn">Sin pagar</span>` : ""}</div>
    ${note ? `<div class="tc-sec tc-note">${note}</div>` : ""}
    <ul class="tc-items">${(more ? its.slice(0, 5) : its).map(tItem).join("")}${more ? `<li class="tc-more">y ${more} más…</li>` : ""}</ul>
    <div class="tc-foot"><span class="btn tc-det">Ver detalle</span></div>
  </article>`;
}
function tdetailHTML(o) {
  const pick = o.fulfillment === "pickup", n = itemsCount(o);
  const notes = [o.recipient_name ? `🎁 Regalo para <b>${esc(o.recipient_name)}</b>, de parte de <b>${esc(o.gift_from || o.customer_name)}</b>${o.gift_message ? `<br>Tarjeta: “${esc(o.gift_message)}”` : "<br>Sin mensaje: solo la firma."}` : "",
    o.reference ? `💬 ${esc(o.reference)}` : "", o.invoice_type === "con_datos" ? `🧾 Factura: ${esc(o.invoice_name)} · ${esc(o.invoice_id_number)}` : ""].filter(Boolean);
  const [dir] = String(o.address || "").split(" · Ubicación del mapa: ");
  const when = o.scheduled_for ? `${dayLabel(o.scheduled_for)} · ${orderRange(o, win())}` : `Entre ${orderRange(o, win())}`;
  return `<div class="tdet">
    <section class="tdet-l">
      <div class="tdet-top"><button type="button" class="tdet-x" data-detback aria-label="Cerrar">✕</button><h2>${esc(shortName(o.recipient_name || o.customer_name))} <span>· ${esc(o.code)}</span></h2></div>
      <div class="tdet-chips"><span>${n} ${n === 1 ? "producto" : "productos"}</span><span class="st st-${o.status}">${STATUS[o.status]}</span>${o.channel === "whatsapp" ? `<span>WhatsApp</span>` : ""}${o.user_id ? `<span>Con cuenta</span>` : ""}</div>
      ${notes.length ? `<div class="tdet-note">${notes.join("<hr>")}</div>` : ""}
      <ul class="tdet-items">${[...o.order_items].map((i) => `<li>${tItem(i).slice(4, -5)}<em class="tabnum">${money(i.line_total)}</em></li>`).join("")}</ul>
      <dl class="tdet-sum tabnum"><div><dt>Subtotal</dt><dd>${money(o.subtotal)}</dd></div>${pick ? "" : `<div><dt>Envío${o.fee_edited ? " (editado)" : ""}</dt><dd>${money(o.delivery_fee)}</dd></div>`}${Number(o.discount) > 0 ? `<div><dt>Descuento</dt><dd>−${money(o.discount)}</dd></div>` : ""}<div class="tot"><dt>Total</dt><dd>${money(o.total)}</dd></div></dl>
    </section>
    <aside class="tdet-r">
      <h3>${pick ? "Retira en la cocina" : "Entrega"}</h3>
      <div class="tdet-when tabnum">${esc(when)} ${relTime(o)}</div>
      <div class="tdet-who">${tLine(o)}</div>
      ${!pick && o.lat != null ? `<a class="tdet-map" href="https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}" target="_blank" rel="noopener"><iframe title="Mapa de la entrega" loading="lazy" referrerpolicy="no-referrer" src="https://maps.google.com/maps?q=${o.lat},${o.lng}&z=15&output=embed"></iframe></a>
      <p class="tdet-dir">${esc(dir || "—")}${o.distance_km != null ? ` · ${Number(o.distance_km).toFixed(1)} km` : ""}</p>` : ""}
      ${card(o)}
    </aside>
  </div>`;
}
document.addEventListener("click", (e) => {
  const pill = e.target.closest("[data-tf]");
  if (pill) { S.tf = pill.dataset.tf; render(); return; }
  if (!tabletOn() || S.detail) return;
  const c = e.target.closest(".tcard[data-topen]");
  if (c) { openDetail(c.dataset.topen); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches?.(".tcard[data-topen]")) openDetail(e.target.dataset.topen);
  if (e.key === "Escape" && S.detail && tabletOn()) closeDetail();
});
TABLET.addEventListener?.("change", () => { if (S.tab === "pedidos") render(); });
// ---------- celular: detalle a pantalla completa (toca una tarjeta) ----------
const TAB_NAME = { pedidos: "Pedidos", agenda: "Agenda", historial: "Historial" };
function detailHTML(o) {
  const ph = o.recipient_phone || o.customer_phone;
  const quick = `<div class="mdet-quick">
    ${ph ? `<a class="mq" href="tel:${esc(ph)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>Llamar</a>` : ""}
    ${o.customer_phone ? `<a class="mq" ${waAttrs(o.customer_phone, waText(o))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/></svg>WhatsApp</a>` : ""}
    ${giftOk(o) && ["listo", "en_camino"].includes(o.status) ? `<a class="mq" ${waAttrs(o.recipient_phone, giftText(o))}>🎁 Quien recibe</a>` : ""}
    ${o.fulfillment !== "pickup" && o.lat != null ? `<a class="mq" href="https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>Mapa</a>` : ""}
  </div>`;
  return `<div class="mdet">
    <button type="button" class="mdet-back" data-detback>‹ ${TAB_NAME[S.tab] || "Volver"}</button>
    ${quick}
    ${card(o).replace('<details class="more"', '<details class="more" open')}
  </div>`;
}
function openDetail(id) {
  S.detail = id; S.editing = null;
  try { history.pushState({ tbsDetail: id }, ""); } catch {}
  render(); window.scrollTo(0, 0);
}
function closeDetail(fromPop = false) {
  if (!S.detail) return;
  S.detail = null; render();
  if (!fromPop && history.state?.tbsDetail) { try { history.back(); } catch {} }
}
addEventListener("popstate", () => { if (S.detail) closeDetail(true); });
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-detback]")) { closeDetail(); return; }
  if (!MOBILE.matches || S.detail) return;
  const c = e.target.closest(".ocard[data-oid]");
  if (!c || e.target.closest("a, button, select, input, textarea, label, details, summary, .confirm-row, .editbox, .ubar")) return;
  openDetail(c.dataset.oid);
});
// ---------- celular: deslizar la tarjeta a la derecha = botón principal (Empezar, Listo, Entregado…) ----------
// No aplica a confirmar pagos (hay que mirar el comprobante). Después queda el "Deshacer" de siempre.
const SWIPE_OK = ["prep", "ready", "pickedUp", "sent", "sentAsk", "delivered"];
{
  let sw = null;
  document.addEventListener("touchstart", (e) => {
    if (!MOBILE.matches || S.detail || e.touches.length !== 1) return;
    const c = e.target.closest("#view .ocard[data-oid]");
    if (!c || e.target.closest("input, select, textarea, .mtodo-row, .mstages")) return;
    const btn = c.querySelector(".acts.main .btn.primary");
    if (!btn || !SWIPE_OK.includes(btn.dataset.act)) return;
    sw = { c, btn, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!sw) return;
    const dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
    if (!sw.on) { if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; } if (dx < 14) return; sw.on = true; sw.c.classList.add("swiping"); sw.c.dataset.swipe = sw.btn.textContent.trim(); }
    sw.dx = Math.max(0, dx);
    sw.c.style.transform = `translateX(${Math.min(sw.dx, 220)}px)`;
    sw.c.classList.toggle("swipe-go", sw.dx > 120);
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (!sw) return;
    const { c, btn, dx, on } = sw; sw = null;
    c.style.transform = ""; c.classList.remove("swiping", "swipe-go");
    if (on && dx > 120) { try { navigator.vibrate?.(30); } catch {} btn.click(); }
  });
}
const group = (title, list) => list.length ? `<h2 class="group-title">${esc(title)}</h2><div class="cards">${bundle(list).map(card).join("")}</div>` : "";

// ---------- ventas de Mom (/mama): sus pedidos del mismo día y estado van juntos en una sola tarjeta ----------
const localDay = (d) => new Date(new Date(d).getTime() - 5 * 3600000).toISOString().slice(0, 10);
const batchKey = (o) => `${o.seller_id}|${localDay(o.scheduled_for || o.created_at)}|${o.status}`;
function bundle(list) {
  const out = [], seen = new Map();
  for (const o of list) {
    if (!o.seller_id) { out.push(o); continue; }
    const k = batchKey(o);
    let b = seen.get(k);
    if (!b) { b = { _batch: true, key: k, id: "b:" + k, status: o.status, scheduled_for: o.scheduled_for, eta: o.eta, orders: [] }; seen.set(k, b); out.push(b); }
    b.orders.push(o);
  }
  return out;
}
const batchMembers = (k) => S.orders.filter((o) => o.seller_id && batchKey(o) === k);
function batchCard(b) {
  const os = b.orders, seller = String(os[0].address || "").replace(/^Lo lleva /, "") || "Mom";
  const sum = {};
  os.forEach((o) => o.order_items.forEach((i) => (sum[i.name] = (sum[i.name] || 0) + i.quantity)));
  const total = os.reduce((t, o) => t + Number(o.total), 0), paid = os.filter((o) => o.payment_status === "pagado").reduce((t, o) => t + Number(o.total), 0);
  const day = dayLabel(os[0].scheduled_for || os[0].created_at);
  const k = esc(b.key);
  let main = "";
  if (b.status === "confirmado") main = `<button class="btn primary" data-bact="preparando" data-key="${k}">Empezar a preparar todo</button>`;
  else if (b.status === "preparando") main = `<button class="btn primary" data-bact="listo" data-key="${k}">Todo listo · para que lo retire</button>`;
  else if (b.status === "listo") main = `<button class="btn primary" data-bact="entregado" data-key="${k}">Entregado a ${esc(seller)}</button>`;
  return `<article class="ocard" data-s="${b.status}">
    <div class="ohead"><span class="oid">🧺 Ventas de ${esc(seller)} <span class="wa-tag">${os.length} pedido${os.length > 1 ? "s" : ""}</span></span><span class="st st-${b.status}">${STATUS[b.status]}</span></div>
    <div class="owhen tabnum">${esc(day)} · lo lleva ${esc(seller)}</div>
    <div class="oname"><b>Preparar todo junto</b></div>
    <ul class="kitems">${Object.entries(sum).map(([n, q]) => itemLine({ name: n, quantity: q })).join("")}</ul>
    <div class="chips"><span class="chip ${paid >= total ? "ok" : "warn"}">${ICON.pay}Cobrado ${money(paid)} de ${money(total)} · lo cobra ${esc(seller)}</span><span class="chip ok">🛍️ Lo retira en la cocina</span></div>
    ${main ? `<div class="acts main">${main}</div>` : ""}
    <details class="more" data-more="${k}"${isOpenMore(b.key) ? " open" : ""}>
      <summary>Ver cada cliente (${os.length})</summary>
      <div class="meta">${os.map((o) => `<span><b>${esc(o.customer_name)}</b> · ${o.order_items.map((i) => `${i.quantity}× ${esc(i.name)}`).join(", ")} · ${money(o.total)} · ${o.payment_status === "pagado" ? "✅ pagado" : "⏳ sin pagar"} <span class="muted">(${esc(o.code)})</span>${o.reference ? ` · 📝 ${esc(o.reference)}` : ""}</span>`).join("")}</div>
    </details>
  </article>`;
}

// Mensajes de WhatsApp de cada paso (Boris, 19 dic): punto medio entre los de noviembre (completos,
// con código y seguimiento) y los del 14 dic (cercanos). En «usted», un solo emoji por mensaje.
// El código del motorizado de Uber (llega por WhatsApp a quien pidió el Uber) se menciona UNA sola vez, cuando el pedido sale
// (en camino): cocina lo escribe al tocar «Salió con el Uber». Si es regalo con WhatsApp de quien recibe, el código va en
// el aviso a quien recibe (giftText), no al comprador. Corazón siempre café 🤎 (Boris, 19 dic).
function waText(o) {
  const link = `${location.origin}/pedido?t=${o.tracking_token}`;
  const first = o.customer_name.split(" ")[0];
  const r = o.riders?.full_name?.split(" ")[0];
  const pick = o.fulfillment === "pickup", uber = !pick && !o.rider_id;
  const quien = o.recipient_name && o.recipient_phone ? o.recipient_name.split(" ")[0] : "";
  const code = udCode(o);
  const pinTxt = quien ? `Ya le avisamos a ${quien} que su sorpresa va en camino.` : code ? `El código para el motorizado es ${code}; por favor, déselo al recibir.` : "";
  const cuando = o.scheduled_for ? `Lo entregamos ${dayLabel(o.scheduled_for).toLowerCase()} entre ${orderRange(o, win())}.` : `Llega entre ${orderRange(o, win())}.`;
  const msgs = {
    pendiente_pago: `Hola, ${first}. Su pedido ${o.code} en The Bakery Side está registrado, pero aún falta completar el pago. Puede pagarlo aquí: ${link}`,
    por_confirmar: `Hola, ${first}. Recibimos su comprobante del pedido ${o.code}; lo estamos verificando y le confirmamos en breve.\nSeguimiento: ${link}`,
    confirmado: `Hola, ${first}. ¡Su pedido ${o.code} está confirmado! ${cuando}\nSeguimiento: ${link}`,
    preparando: `Hola, ${first}. Ya estamos preparando su pedido ${o.code} 🧁\nSeguimiento: ${link}`,
    listo: pick ? `Hola, ${first}. Su pedido ${o.code} ya está listo para retirar en nuestra cocina 🤎` : `Hola, ${first}. Su pedido ${o.code} está listo y sale en unos minutos.\nSeguimiento: ${link}`,
    en_camino: `Hola, ${first}. Su pedido ${o.code} va en camino${!uber && r ? ` con ${r}` : ""} 🛵${uber && pinTxt ? `\n${pinTxt}` : ""}${uber && o.uber_tracking_url ? `\nPuede seguir al motorizado aquí: ${o.uber_tracking_url}` : ""}\nSeguimiento: ${link}`,
    entregado: `Hola, ${first}. Su pedido ${o.code} fue entregado. ¡Que lo disfrute! Gracias por elegirnos 🤎\nThe Bakery Side · ¡Qué dulce!`,
    cancelado: `Hola, ${first}. Su pedido ${o.code} fue cancelado. Si tiene alguna duda, con gusto le ayudamos por aquí.`,
  };
  return msgs[o.status];
}
// Aviso a QUIEN RECIBE un regalo (no a quien lo compra), cuando el pedido sale. Basado en el mensaje de Ale (19 dic).
// No revela quién lo envía: la sorpresa la cuenta la tarjeta.
const giftOk = (o) => o.recipient_name && o.recipient_phone && o.fulfillment !== "pickup";
function giftText(o) {
  const name = o.recipient_name.split(" ")[0];
  const code = udCode(o);
  const rango = orderRange(o, win());
  return `¡Hola, ${name}! 🎁 Le escribimos de The Bakery Side, las latitas de postre de Guayaquil. Alguien muy especial le envió una sorpresa dulce con mucho cariño, y ya va en camino 🛵${rango ? `\nLlega aproximadamente entre ${rango}.` : ""}${code ? `\nEl código para el motorizado es ${code}; por favor, déselo al recibir.` : ""}${o.uber_tracking_url && o.status === "en_camino" ? `\nPuede seguir al motorizado aquí: ${o.uber_tracking_url}` : ""}\n\n¡Esperamos que la disfrute! 🤎\nThe Bakery Side · ¡Qué dulce!`;
}
// Aviso repentino de retraso por lluvia (botón "🌧️ Lluvia" en la tarjeta); va en "usted"
function rainText(o) {
  const first = o.customer_name.split(" ")[0];
  const link = `${location.origin}/pedido?t=${o.tracking_token}`;
  return `Hola, ${first} 🌧️ En este momento estamos experimentando retrasos en las entregas por la fuerte lluvia y el tráfico en la ciudad. Su pedido ${o.code} podría tardar un poco más en llegar; lo estamos cuidando para que llegue perfecto. Gracias por su paciencia 🤎\nSeguimiento: ${link}\n\nThe Bakery Side · ¡Qué dulce!`;
}
const rainOk = (o) => o.customer_phone && o.fulfillment !== "pickup" && !["entregado", "cancelado", "pendiente_pago"].includes(o.status);

// Tarjeta de pedido: arriba lo que cocina necesita (hora, productos, regalo, acción); los datos del cliente van plegados
const ICON = {
  moto: `<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18.5" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 17h6l2-6h-4M14 6h3l1.5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  pay: `<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18" stroke="currentColor" stroke-width="2"/></svg>`,
  pin: `<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="9.5" r="2.5" fill="currentColor"/></svg>`,
  gift: `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7S10.5 3 8 3.6 7.6 7 12 7zm0 0s1.5-4 4-3.4S16.4 7 12 7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
};
const ICO = {
  wa: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2s.2-1.1.1-1.2l-.5-.3z"/></svg>`, // el mismo ícono de WhatsApp que usa la tienda
  map: `<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="9.5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>`,
  edit: `<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`,
  dots: `<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>`,
};
// Tablero: el Uber en una sola línea (aviso + Pedir + Ya lo pedí)
function uberBar(o) {
  if (udActive(o)) return udBox(o);
  if (o.uber_requested_at) {
    const llega = new Date(o.uber_requested_at).getTime() + uberWait() * 60000;
    return `<div class="ubar ok">${ICON.moto}<span>Uber pedido ${hhmm(o.uber_requested_at)} · llega ~${hhmm(llega)}</span><button type="button" class="ubar-x" data-act="uberUndo" data-id="${o.id}" aria-label="Desmarcar Uber pedido">×</button></div>`;
  }
  const m = uberMinLeft(o);
  const [cls, txt] = m <= 0 ? ["bad", `¡Pide el Uber ya!${m < -2 ? ` <small>${-m} min tarde</small>` : ""}`] : m <= 10 ? ["warn", `Pide el Uber en ${m} min`] : ["", `Pide el Uber a las ${hhmm(uberAt(o))}`];
  return `<div class="ubar ${cls}">${ICON.moto}<span>${txt}</span><span class="ubar-b">${DIRECT ? `<button type="button" class="btn small primary" data-act="udQuote" data-id="${o.id}">⚡ Uber Direct</button>` : ""}<button type="button" class="btn small${m <= 10 && !DIRECT ? " primary" : ""}" data-act="uber" data-id="${o.id}">${DIRECT ? "Manual" : "Pedir"}</button><button type="button" class="btn small" data-act="uberMark" data-id="${o.id}">Ya lo pedí</button></span></div>${udQuoteRow(o)}`;
}
// ---------- Uber Direct (por ahora solo en el ambiente de pruebas) ----------
// Cotiza y pide el motorizado desde la tarjeta; el código, el link y el estado llegan solos.
const DIRECT = /^pruebas-/.test(location.hostname);
const udCode = (o) => o.uber_pin || S.ucode?.get(o.id) || "";
const udActive = (o) => DIRECT && o.uber_direct_id && !["canceled", "returned"].includes(o.uber_direct_status);
const UD_ST = { pending: "Buscando motorizado…", pickup: "El motorizado va a la cocina", pickup_complete: "Recogido · va en camino", dropoff: "Llegando al cliente", delivered: "Entregado", canceled: "Cancelado", returned: "Devuelto a la cocina" };
async function udApi(action, body) {
  const { data } = await sb.auth.getSession();
  const r = await fetch(`/api/uber-direct/${action}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token || ""}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `Error ${r.status}` }));
  if (j.error) throw new Error(j.error);
  return j;
}
async function udQuote(o, b) {
  b.disabled = true; b.textContent = "Cotizando…";
  try { const q = await udApi("cotizar", { order_id: o.id }); S.udq.set(o.id, { ...q, at: Date.now() }); }
  catch (e) { toast(e.message, 6000); }
  render(true);
}
function udQuoteRow(o) {
  const q = S.udq.get(o.id); if (!q || !DIRECT) return "";
  const old = Date.now() - q.at > 4 * 60000, fee = Number(o.delivery_fee), diff = q.fee - fee;
  const normal = 1.26 + 0.32 * Number(o.distance_km || 0); // Uber normal (moto) aproximado, como en el cotizador
  return `<div class="udq">
    <div><b>Uber Direct: ${money(q.fee)}</b> · recoge en ~${Math.round(Number(q.pickup_duration) || 10)} min<br><small>El cliente pagó ${money(fee)} de envío · ${diff > 0 ? `pone el negocio ${money(diff)}` : `sobran ${money(-diff)}`} · Uber manual ~${money(normal)}${q.fee - normal > 1.5 ? " · <b>sale caro, mejor manual</b>" : ""}</small></div>
    <div class="udq-b">${old ? `<button type="button" class="btn small" data-act="udQuote" data-id="${o.id}">Cotizar de nuevo</button>` : q.crear ? `<button type="button" class="btn small primary" data-act="udReq" data-id="${o.id}">Pedir ahora</button>` : `<span class="small muted">Ambiente de prueba: solo cotiza</span>`}<button type="button" class="btn small" data-act="udQuoteX" data-id="${o.id}">✕</button></div>
  </div>`;
}
async function udRequest(o, b) {
  const q = S.udq.get(o.id); b.disabled = true; b.textContent = "Pidiendo…";
  try { await udApi("pedir", { order_id: o.id, quote_id: q?.quote_id }); S.udq.delete(o.id); toast(`${o.code}: Uber Direct pedido 🛵`); }
  catch (e) { toast(e.message, 6000); }
  await loadOrders(); render(true);
}
async function udCancel(o, b) {
  b.disabled = true;
  try { await udApi("cancelar", { order_id: o.id }); toast(`${o.code}: Uber Direct cancelado`); }
  catch (e) { toast(e.message, 6000); }
  await loadOrders(); render(true);
}
function udBox(o) {
  const c = o.uber_courier || {}, code = udCode(o);
  const eta = o.status === "en_camino" ? (o.uber_eta_dropoff && `llega al cliente ~${hhmm(o.uber_eta_dropoff)}`) : (o.uber_eta_pickup && `recoge ~${hhmm(o.uber_eta_pickup)}`);
  return `<div class="udbox" data-ud="${esc(o.uber_direct_status || "")}">
    <div class="udbox-h">${ICON.moto}<b>Uber Direct</b><span>${esc(UD_ST[o.uber_direct_status] || o.uber_direct_status || "Pedido")}</span></div>
    ${c.name ? `<div class="udbox-c">${c.photo ? `<img src="${esc(c.photo)}" alt="" width="36" height="36">` : ""}<div><b>${esc(c.name)}</b><small>${esc([c.vehicle, c.plate].filter(Boolean).join(" · "))}</small></div>${c.phone ? `<a class="btn small" href="tel:${esc(c.phone)}">Llamar</a>` : ""}</div>` : ""}
    <div class="udbox-m">${eta ? `<span>${esc(eta)}</span>` : ""}${code ? `<span>Código <b>${esc(code)}</b></span>` : ""}${o.uber_direct_fee != null ? `<span>Costó ${money(o.uber_direct_fee)}</span>` : ""}</div>
    <div class="udbox-b">${o.uber_tracking_url ? `<a class="btn small" href="${esc(o.uber_tracking_url)}" target="_blank" rel="noopener">Ver seguimiento</a><button type="button" class="btn small" data-act="udCopy" data-id="${o.id}">Copiar link</button>` : ""}${["pending", "pickup"].includes(o.uber_direct_status) ? `<button type="button" class="btn small" data-act="udCancelAsk" data-id="${o.id}">Cancelar Uber</button>` : ""}</div>
    <div class="confirm-row" data-udcancel="${o.id}" hidden><p class="small" style="margin:0;flex:1">¿Cancelar el Uber Direct de ${esc(o.code)}? Uber puede cobrar si el motorizado ya va en camino.</p><button type="button" class="btn small primary" data-act="udCancel" data-id="${o.id}">Sí, cancelar</button></div>
  </div>`;
}
// Revisa el estado de los Uber Direct en curso cada 40 s (el pedido pasa solo a «En camino» y «Entregado»)
async function udPoll() {
  if (!DIRECT || document.hidden) return;
  const list = S.orders.filter((o) => o.uber_direct_id && ACTIVE.includes(o.status) && !["delivered", "canceled", "returned"].includes(o.uber_direct_status));
  let any = false;
  for (const o of list) {
    try {
      const r = await udApi("estado", { order_id: o.id });
      if (r.changed) any = true;
      if (r.status_changed === "en_camino") { toast(`${o.code} salió con Uber Direct · avísele al cliente por WhatsApp`, 7000); flashTitle(`🛵 ${o.code} en camino`); }
      if (r.status_changed === "entregado") toast(`${o.code} entregado por Uber Direct 🤎`, 6000);
    } catch {}
  }
  if (any) { await loadOrders(); render(); }
}
setInterval(udPoll, 40000);
// menú ⋯: sigue abierto aunque la lista se actualice; se cierra al tocar fuera
document.addEventListener("toggle", (e) => {
  const d = e.target; if (!d.matches?.(".kmenu")) return;
  if (d.open) { S.kmenu = d.dataset.kmenu; S.kmenuAt = Date.now(); document.querySelectorAll(".kmenu[open]").forEach((x) => x !== d && (x.open = false)); }
  else if (S.kmenu === d.dataset.kmenu) S.kmenu = null;
}, true);
document.addEventListener("click", (e) => {
  if (e.target.closest(".kmenu-in a, .kmenu-in button")) { const d = e.target.closest(".kmenu"); setTimeout(() => { d.open = false; }, 0); return; }
  if (!e.target.closest(".kmenu")) document.querySelectorAll(".kmenu[open]").forEach((x) => (x.open = false));
});
// fila "etiqueta · dato" de Datos del cliente y entrega
const kv = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
const linkedCodes = (o) => S.orders.filter((x) => x.group_id === o.group_id && x.id !== o.id).map((x) => `${esc(x.code)}${x.scheduled_for ? ` (${dayLabel(x.scheduled_for)})` : " (ahora)"}`).join(", ") || "otro pedido";
function relTime(o) {
  if (["entregado", "cancelado", "pendiente_pago"].includes(o.status)) return "";
  const at = new Date(o.scheduled_for || o.eta).getTime(), m = Math.round((at - Date.now()) / 60000);
  if (m < -1) return `<span class="rel late">${-m} min tarde</span>`;
  if (m <= 1) return `<span class="rel late">ahora</span>`;
  if (m < 90) return `<span class="rel ${m <= 15 ? "soon" : ""}">en ${m} min</span>`;
  return "";
}
// Semáforo de tiempo (como Square KDS): verde a tiempo, ámbar si faltan 15 min o menos para la entrega, rojo si ya va tarde
function timeState(o) {
  if (!["por_confirmar", "confirmado", "preparando", "listo", "en_camino"].includes(o.status)) return "";
  const at = new Date(o.scheduled_for || o.eta).getTime(); if (!at) return "";
  const m = (at - Date.now()) / 60000;
  if (o.status === "en_camino") return m < -1 ? "late" : "";
  return m < -1 ? "late" : m <= 15 ? "soon" : "ok";
}
const balancePending = (o) => Number(o.balance_due) > 0 && !o.balance_paid_at && o.status !== "cancelado";
const extraDue = (o) => (o.status === "cancelado" ? 0 : Math.round(Number(o.extra_due || 0) * 100) / 100);
function payChip(o) {
  const ex = extraDue(o);
  const base = payChipBase(o);
  if (ex > 0) return base + `<span class="chip bad">${ICON.pay}Falta cobrar diferencia ${money(ex)}</span>`;
  if (ex < 0) return base + `<span class="chip warn">${ICON.pay}Devolver ${money(-ex)} al cliente</span>`;
  return base;
}
function payChipBase(o) {
  if (o.payment_status === "pagado" && balancePending(o)) return `<span class="chip warn">${ICON.pay}Anticipo ${money(o.deposit)} · falta ${money(o.balance_due)}</span>`;
  if (o.payment_status === "pagado") return `<span class="chip ok">${ICON.pay}Pagado${Number(o.balance_due) > 0 ? " (saldo cobrado)" : ""}</span>`;
  if (o.payment_status === "en_revision") return `<span class="chip warn">${ICON.pay}Transferencia por verificar</span>`;
  return `<span class="chip warn">${ICON.pay}${o.payment_status === "fallido" ? "Pago fallido" : "Sin pagar"}</span>`;
}
function riderChip(o) {
  if (!["confirmado", "preparando", "listo", "en_camino", "entregado"].includes(o.status)) return "";
  if (!o.riders) return `<span class="chip warn">${ICON.moto}Sin motorizado</span>`;
  return `<span class="chip">${ICON.moto}${esc(o.riders.full_name.split(" ")[0])}${o.rider_accepted_at || o.status === "entregado" ? "" : " · sin aceptar"}</span>`;
}
function itemLine(i) {
  // lo agregado después (Editar pedido) va con un fondo apenas distinto
  if (i.added_at) return itemLineBase(i).replace("<li>", `<li class="added" title="Agregado después · ${hhmm(i.added_at)}">`);
  return itemLineBase(i);
}
function itemLineBase(i) {
  const m = String(i.name).match(/^(.*?) \(([^()]*)\)$/); // "Cold Brew (11oz) (Stevia)" → opción aparte
  // con las elecciones guardadas: una línea por cada una (Postre, Bebida, Endulzante…)
  if (m && Array.isArray(i.options) && i.options.length)
    return `<li><b class="q">${i.quantity}</b><span>${esc(m[1])}${i.options.map((o) => `<em><small>${esc(o.group)}:</small> ${esc(o.choice)}</em>`).join("")}</span></li>`;
  return m ? `<li><b class="q">${i.quantity}</b><span>${esc(m[1])}<em>${esc(m[2])}</em></span></li>` : `<li><b class="q">${i.quantity}</b><span>${esc(i.name)}</span></li>`;
}
const win = () => Number(S.settings?.eta_window_minutes || 30);
const travelMin = (km) => Math.max(8, Math.round(Number(km) / 25 * 60 + 5)); // igual que el servidor
// ---------- Uber ----------
// Cuándo pedir el Uber: inicio de la franja de entrega − trayecto hasta el cliente − lo que tarda el Uber en llegar a la cocina
const uberWait = () => Number(S.settings?.uber_wait_minutes ?? 15);
const needsUber = (o) => o.fulfillment !== "pickup" && ["confirmado", "preparando", "listo"].includes(o.status) && o.lat != null && !o.rider_id;
function arriveAt(o) {
  if (o.scheduled_for) return new Date(o.scheduled_for).getTime();
  return Math.ceil(new Date(o.eta).getTime() / 900000) * 900000; // mismo inicio de franja que ve el cliente
}
const uberAt = (o) => arriveAt(o) - (travelMin(o.distance_km) + uberWait()) * 60000;
const uberMinLeft = (o) => Math.round((uberAt(o) - Date.now()) / 60000);
function uberChip(o) {
  if (!needsUber(o)) return "";
  if (o.uber_requested_at) {
    const llega = new Date(o.uber_requested_at).getTime() + uberWait() * 60000;
    return `<span class="chip ok">${ICON.moto}Uber pedido ${hhmm(o.uber_requested_at)} · llega ~${hhmm(llega)}<button type="button" class="chip-x" data-act="uberUndo" data-id="${o.id}" aria-label="Desmarcar Uber pedido">×</button></span>`;
  }
  const m = uberMinLeft(o);
  if (m <= 0) return `<span class="chip bad uber-now">${ICON.moto}¡Pide el Uber ya!${m < -2 ? ` · ${-m} min tarde` : ""}</span>`;
  if (m <= 10) return `<span class="chip warn">${ICON.moto}Pide el Uber a las ${hhmm(uberAt(o))} · en ${m} min</span>`;
  return `<span class="chip">${ICON.moto}Pide el Uber a las ${hhmm(uberAt(o))}${m < 120 ? ` · en ${m} min` : ""}</span>`;
}
// Datos de la recogida en la cocina (los mismos que Boris escribía a mano en Uber: edificio, apto e instrucciones)
const PICKUP = { building: "Familia Cucalón Lucas", apt: "Mz63 V17", note: "Ingreso una cuadra antes de la gasolinera Terpel, por una garita azul" };
// Abre la app de Uber con la cocina como recogida y el pin exacto del cliente como entrega
function uberLink(o) {
  const st = S.settings || {}, who = o.recipient_name || o.customer_name;
  const q = new URLSearchParams({
    action: "setPickup",
    "pickup[latitude]": st.kitchen_lat, "pickup[longitude]": st.kitchen_lng,
    "pickup[nickname]": `The Bakery Side · ${PICKUP.building} · ${PICKUP.apt}`,
    "pickup[formatted_address]": `${PICKUP.building} · ${PICKUP.apt} · ${PICKUP.note}`,
    "dropoff[latitude]": o.lat, "dropoff[longitude]": o.lng, "dropoff[nickname]": `${who} · ${o.code}`,
    "dropoff[formatted_address]": o.address || "",
  });
  return q.toString();
}
// Android: abre la app de Uber directo (intent) sin pasar por una pestaña en blanco; iPhone: esquema uber://; computadora: enlace web
// Computadora: la web de Uber ya no lee el enlace antiguo (/ul/); este formato abre el viaje con la recogida y la entrega puestas
function uberWebLink(o) {
  const st = S.settings || {}, who = o.recipient_name || o.customer_name;
  const pickup = { latitude: Number(st.kitchen_lat), longitude: Number(st.kitchen_lng), addressLine1: `The Bakery Side · ${PICKUP.building} · ${PICKUP.apt}`, addressLine2: PICKUP.note };
  const drop = { latitude: Number(o.lat), longitude: Number(o.lng), addressLine1: `${who} · ${o.code}`, addressLine2: String(o.address || "").split(" · Ubicación del mapa: ")[0].slice(0, 120) };
  const v = uberVehicle();
  return `https://m.uber.com/go/product-selection?pickup=${encodeURIComponent(JSON.stringify(pickup))}&drop%5B0%5D=${encodeURIComponent(JSON.stringify(drop))}${v ? `&vehicle=${v}` : ""}`;
}
// Tipo de Uber que queda elegido en la web (códigos de Uber en Guayaquil, nov 2026). Se cambia en Cocina → Tienda.
const UBER_TYPES = { courier: ["20006119", "Courier (auto)"], bikes: ["20036101", "Courier Bikes"], none: ["", "Elegir en Uber"] };
const uberType = () => { try { return localStorage.getItem("tbs_uber_type") || "courier"; } catch { return "courier"; } };
const uberVehicle = () => (UBER_TYPES[uberType()] || UBER_TYPES.courier)[0];
function openUber(o) {
  const q = uberLink(o), web = uberWebLink(o), ua = navigator.userAgent;
  // nombre, teléfono y referencia quedan copiados para pegarlos en las instrucciones del envío
  navigator.clipboard?.writeText(uberText(o)).then(() => toast("Datos del cliente copiados: péguelos en las instrucciones del Uber", 5000), () => {});
  if (/Android/i.test(ua)) { location.href = `intent://?${q}#Intent;scheme=uber;package=com.ubercab;S.browser_fallback_url=${encodeURIComponent(web)};end`; return; }
  if (/iPhone|iPad|iPod/i.test(ua)) { location.href = "uber://?" + q; return; }
  window.open(web, "_blank", "noopener");
}
// Texto para pegar en las instrucciones del envío: solo nombre, teléfono y referencia (la ubicación ya va en el Uber)
function uberText(o) {
  const name = o.recipient_name || o.customer_name, phone = (o.recipient_name && o.recipient_phone) || o.customer_phone;
  return `${name}${phone ? ` · ${phone}` : ""}${o.reference ? `\nRef: ${o.reference}` : ""}`;
}
// Aviso cuando llega la hora de pedir el Uber; se repite cada 3 min hasta tocar "Ya lo pedí".
// Si el navegador aún no deja sonar (falta tocar la pantalla), queda pendiente y suena al primer toque.
function uberAlerts() {
  const due = S.orders.filter((o) => needsUber(o) && !o.uber_requested_at && uberMinLeft(o) <= 1);
  const now = Date.now();
  const pending = due.filter((o) => now - (S.uberAlerted.get(o.id) || 0) >= 3 * 60000);
  if (!pending.length) return;
  const codes = pending.map((o) => o.code).join(", ");
  if (!S.uberToasted?.has(codes)) { toast(`${codes}: es hora de pedir el Uber`, 6000); flashTitle(`🛵 Pide el Uber · ${codes}`); (S.uberToasted ||= new Set()).add(codes); }
  if (beepUber() || !S.sound) pending.forEach((o) => S.uberAlerted.set(o.id, now));
}
// La hora de entrega (eta) es la que pidió el cliente al hacer el pedido: cocina nunca la cambia.
function card(o) {
  if (o._batch) return batchCard(o);
  const pick = o.fulfillment === "pickup";
  const t = o.scheduled_for ? `${dayLabel(o.scheduled_for)} · ${orderRange(o, win())}` : `Entre ${orderRange(o, win())}`;
  const riderOpts = `<option value="">Asignar motorizado…</option>` + S.riders.filter((r) => r.active).map((r) => `<option value="${r.id}" ${o.rider_id === r.id ? "selected" : ""}>${esc(r.full_name)}</option>`).join("");
  const pin = S.pins.get(o.id);
  // acción principal según el estado (una sola, grande)
  let main = "";
  if (o.status === "por_confirmar") main = `<button class="btn small" data-act="receipt" data-id="${o.id}">Ver comprobante</button><button class="btn primary" data-act="confirmPay" data-id="${o.id}">Confirmar pago</button>`;
  else if (o.status === "pendiente_pago") main = `<button class="btn primary" data-act="manualPayAsk" data-id="${o.id}">Marcar pagado</button>`;
  else if (o.status === "confirmado") main = `<button class="btn primary" data-act="prep" data-id="${o.id}">Empezar a preparar</button>`;
  else if (o.status === "preparando") main = `<button class="btn primary" data-act="ready" data-id="${o.id}">${pick ? "Listo · para que lo retire" : "Listo · pedir el Uber"}</button>`;
  else if (o.status === "listo" && pick) main = `<button class="btn primary" data-act="pickedUp" data-id="${o.id}">Entregado · ya lo retiró</button>`;
  else if (o.status === "listo") main = `<button class="btn primary" data-act="${o.uber_requested_at ? "sent" : "sentAsk"}" data-id="${o.id}">${ICON.moto}Salió con el Uber · en camino</button>`;
  else if (o.status === "en_camino") main = `<button class="btn primary" data-act="delivered" data-id="${o.id}">Entregado</button>`;
  const assign = !pick && S.riders.some((r) => r.active) && ["confirmado", "preparando", "listo"].includes(o.status) ? `<select class="in" data-act="assign" data-id="${o.id}" aria-label="Motorizado">${riderOpts}</select>` : "";
  const canCancel = !["entregado", "cancelado"].includes(o.status);
  const canForce = ["listo", "en_camino"].includes(o.status);
  const delivered = o.status === "entregado" ? kv("Entregado", `${hhmm(o.delivered_at)}${o.delivered_by === "moto" ? " · confirmado por el motorizado" : ""}${o.delivery_note ? ` (${esc(o.delivery_note)})` : ""}`) : "";
  return `<article class="ocard" data-oid="${o.id}" data-s="${o.status}"${timeState(o) ? ` data-t="${timeState(o)}"` : ""}>
    <div class="ohead"><span class="oid">${esc(o.code)}${o.channel === "whatsapp" || /WhatsApp/.test(o.payment_ref || "") ? ` <span class="wa-tag">WhatsApp</span>` : ""}</span><span class="st st-${o.status}">${STATUS[o.status]}</span></div>
    <div class="owhen tabnum">${esc(t)} ${relTime(o)}</div>
    <div class="oname">${o.recipient_name ? `Para: <b>${esc(o.recipient_name)}</b><span>regalo de ${esc(o.gift_from || o.customer_name)}</span>` : `<b>${esc(o.customer_name)}</b>`}</div>
    <ul class="kitems">${[...o.order_items].sort((a, b) => (a.added_at ? 1 : 0) - (b.added_at ? 1 : 0) || (a.id || 0) - (b.id || 0)).map(itemLine).join("")}</ul>
    ${o.gift_message || o.recipient_name ? `<div class="gift">${ICON.gift}<div><b>Regalo${o.recipient_name ? ` para ${esc(o.recipient_name)}` : ""}</b><span class="from">De parte de: <b>${esc(o.gift_from || o.customer_name)}</b></span>${o.gift_message ? `<span>Tarjeta: “${esc(o.gift_message)}”</span>` : `<span>Sin mensaje: solo la firma.</span>`}</div></div>` : ""}
    ${o.payment_status === "pagado" && balancePending(o) ? `<div class="balnote"><div>🎉 <b>Evento:</b> cobrar el saldo de <b>${money(o.balance_due)}</b> antes de entregar.</div><button class="btn small" data-act="balanceAsk" data-id="${o.id}">Saldo cobrado</button></div>
    <div class="confirm-row" data-bal="${o.id}" hidden><p class="small" style="margin:0;flex:1">¿Confirmas que el cliente ya pagó los ${money(o.balance_due)}?</p><button class="btn small primary" data-act="balancePaid" data-id="${o.id}">Sí, ya pagó</button></div>` : ""}
    ${extraDue(o) ? `<div class="balnote"><div>${extraDue(o) > 0 ? `➕ <b>Pedido editado:</b> cobrar la diferencia de <b>${money(extraDue(o))}</b> antes de entregar.` : `↩️ <b>Pedido editado:</b> devolverle <b>${money(-extraDue(o))}</b> al cliente.`}</div><button class="btn small" data-act="extraAsk" data-id="${o.id}">${extraDue(o) > 0 ? "Diferencia cobrada" : "Ya le devolví"}</button></div>
    <div class="confirm-row" data-extra="${o.id}" hidden><p class="small" style="margin:0;width:100%">${extraDue(o) > 0 ? `¿Confirmas que el cliente ya pagó los <b>${money(extraDue(o))}</b> de diferencia? Revisa que el dinero ya esté en la cuenta.` : `¿Confirmas que ya le devolviste <b>${money(-extraDue(o))}</b>?`}</p><input class="in" placeholder="Referencia o banco (opcional)" data-extraref="${o.id}" style="flex:1;min-width:160px"><button class="btn small primary" data-act="extraPaid" data-id="${o.id}">Sí, confirmado</button></div>` : ""}
    ${S.editing?.id === o.id ? `<div class="editbox" data-edit="${o.id}"></div>` : ""}
    ${o.group_id ? `<div class="linknote">🔗 Pago junto con ${linkedCodes(o)} (dos entregas)</div>` : ""}
    ${o.order_items.some((i) => /^Postre sorpresa/.test(i.name)) ? `<div class="linknote">🎁 Incluye postre sorpresa de regalo: elige uno de hasta ${money(S.settings?.reward_max_value ?? 4)}</div>` : ""}
    <div class="chips">${payChip(o)}${pick ? `<span class="chip ok">🛍️ Retira en la cocina</span>` : `${S.riders.some((r) => r.active) ? riderChip(o) : ""}<span class="chip">${ICON.pin}${Number(o.distance_km).toFixed(1)} km</span>`}</div>
    ${needsUber(o) || (udActive(o) && ACTIVE.includes(o.status)) ? uberBar(o) : ""}
    ${main || assign ? `<div class="acts main">${main}${assign}</div>` : ""}
    ${o.status === "listo" && !pick && !o.uber_requested_at ? `<div class="confirm-row" data-sent="${o.id}" hidden><p class="small" style="margin:0;flex:1">Todavía no marcas el Uber como pedido. ¿Ya salió el pedido?</p><button class="btn small primary" data-act="sent" data-id="${o.id}">Sí, ya salió</button></div>` : ""}
    <details class="more" data-more="${o.id}"${isOpenMore(String(o.id)) ? " open" : ""}>
      <summary>Datos del cliente y entrega</summary>
      <dl class="meta kv">
        ${kv("Cliente", `<b>${esc(o.customer_name)}</b>`)}
        ${kv("Teléfono", o.customer_phone ? `<a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a>` : `<span class="muted">sin número</span>`)}
        ${o.recipient_name ? kv("Recibe", `<b>${esc(o.recipient_name)}</b>${o.recipient_phone ? ` · <a href="tel:${esc(o.recipient_phone)}">${esc(o.recipient_phone)}</a>` : ""}`) : ""}
        ${(() => { const [dir, mapa] = String(o.address || "").split(" · Ubicación del mapa: "); // la dirección escrita y el punto del mapa van en filas separadas
          return kv(o.fulfillment === "pickup" ? "Retira" : "Dirección", esc(dir || "—")) + (mapa ? kv("Ubicación", `<a href="https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}" target="_blank" rel="noopener">${esc(mapa)}</a>`) : ""); })()}
        ${o.reference ? kv("Referencia", esc(o.reference)) : ""}
        ${kv("Total", `<b>${money(o.total)}</b> <span class="muted">· envío ${money(o.delivery_fee)}${o.fee_edited ? " (editado)" : ""}</span>`)}
        ${kv("Pago", o.payment_method === "tarjeta" ? "Tarjeta" : "Transferencia")}
        ${Number(o.deposit) > 0 ? kv("Evento", `anticipo ${money(o.deposit)} · saldo ${money(o.balance_due)}${o.balance_paid_at ? ` cobrado ${hhmm(o.balance_paid_at)}` : " por cobrar"}`) : ""}
        ${o.uber_cost != null ? kv("Uber", `pagado <b>${money(o.uber_cost)}</b> · ${Number(o.delivery_fee) - Number(o.uber_cost) >= 0 ? "sobra" : "pone el negocio"} ${money(Math.abs(Number(o.delivery_fee) - Number(o.uber_cost)))}${o.uber_match_sure === false ? " (emparejado por hora)" : ""}`) : ""}
        ${Number(o.extra_paid) ? kv(Number(o.extra_paid) > 0 ? "Diferencia" : "Devuelto", `${money(Math.abs(Number(o.extra_paid)))}${o.extra_paid_at ? ` · ${hhmm(o.extra_paid_at)}` : ""}${o.extra_ref ? ` · ${esc(o.extra_ref)}` : ""}`) : ""}
        ${Number(o.discount) > 0 ? kv("Cumpleaños", `−${money(o.discount)}`) : ""}
        ${o.invoice_type === "con_datos" ? kv("Factura", `${esc(o.invoice_name)}<br>${esc(o.invoice_id_number)} · ${esc(o.invoice_email)}`) : ""}
        ${o.user_id ? kv("Cuenta", "Con cuenta (suma sellos)") : ""}
        ${delivered}
        ${o.cancel_reason ? kv("Motivo", esc(o.cancel_reason)) : ""}
      </dl>
    </details>
    <div class="kicons">
      <a class="kic" title="WhatsApp del cliente" aria-label="WhatsApp del cliente" ${waAttrs(o.customer_phone, waText(o))}>${ICO.wa}</a>
      ${giftOk(o) && ["listo", "en_camino"].includes(o.status) ? `<a class="kic" title="Avisar a quien recibe el regalo" aria-label="Avisar a quien recibe el regalo" ${waAttrs(o.recipient_phone, giftText(o))}>🎁</a>` : ""}
      <a class="kic" title="Ver en el mapa" aria-label="Ver en el mapa" href="https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}" target="_blank" rel="noopener">${ICO.map}</a>
      ${o.status !== "cancelado" && S.editing?.id !== o.id ? `<button type="button" class="kic" title="Editar pedido" aria-label="Editar pedido" data-act="editOpen" data-id="${o.id}">${ICO.edit}</button>` : ""}
      <details class="kmenu" data-kmenu="${o.id}"${S.kmenu === o.id && Date.now() - S.kmenuAt < 30000 ? " open" : ""}><summary class="kic" title="Más acciones" aria-label="Más acciones">${ICO.dots}</summary><div class="kmenu-in">
        ${rainOk(o) ? `<a ${waAttrs(o.customer_phone, rainText(o))}>🌧️ Avisar retraso por lluvia</a>` : ""}
        ${needsUber(o) ? `<button type="button" data-act="uberCopy" data-id="${o.id}">📋 Copiar datos para el Uber</button>` : ""}
        ${canForce && o.status === "listo" ? `<button type="button" data-act="forceAsk" data-id="${o.id}">✅ Marcar entregado</button>` : ""}
        ${canCancel ? `<button type="button" class="danger" data-act="cancelAsk" data-id="${o.id}">✕ Cancelar pedido</button>` : ""}
      </div></details>
    </div>
    ${o.status === "pendiente_pago" ? `<div class="confirm-row" data-mpay="${o.id}" hidden>
      <p class="small" style="margin:0;width:100%">¿Cómo pagó los <b>${money(o.total)}</b>? Revisa que el dinero ya esté en la cuenta o en Payphone.</p>
      <select class="in" data-mpaym="${o.id}" aria-label="Forma de pago"><option value="link">Link de pago Payphone</option><option value="transferencia">Transferencia</option></select>
      <input class="in" placeholder="Referencia o nombre de quien pagó (opcional)" data-mpayr="${o.id}" style="flex:1;min-width:160px">
      <button class="btn small primary" data-act="manualPay" data-id="${o.id}">Sí, ya pagó</button>
    </div>` : ""}
    <div class="confirm-row" data-force="${o.id}" hidden>
      <p class="small" style="margin:0;width:100%">¿Quién lo recibió o qué pasó? (opcional)</p>
      <input class="in" placeholder="Ej.: lo recibió el guardia" data-freason="${o.id}" style="flex:1;min-width:160px">
      <button class="btn small" data-act="force" data-id="${o.id}">Confirmar entregado</button>
    </div>
    <div class="confirm-row" data-cancel="${o.id}" hidden>
      <input class="in" placeholder="Motivo de la cancelación" data-reason="${o.id}" style="flex:1;min-width:160px">
      <button class="btn small" data-act="cancel" data-id="${o.id}">Confirmar cancelación</button>
    </div>
  </article>`;
}

// ---------- acciones de pedidos ----------
async function upd(id, patch, msg, undoFrom = null) {
  const { error } = await sb.from("orders").update(patch).eq("id", id);
  if (error) { toast("No se pudo guardar: " + error.message); return false; }
  if (undoFrom) showUndo(undoFrom, patch, msg); else toast(msg);
  await loadOrders(); render();
  return true;
}
// "Deshacer" por 10 segundos después de avanzar un pedido (Empezar, Listo, En camino, Entregado)
let undoT = null;
function showUndo(o, patch, msg) {
  const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, o[k] ?? null]));
  let bar = $("#undoBar");
  if (!bar) { bar = document.createElement("div"); bar.id = "undoBar"; bar.className = "undo-bar"; bar.setAttribute("role", "status"); document.body.append(bar); }
  clearInterval(undoT);
  let left = 10;
  const draw = () => { bar.innerHTML = `<span>${esc(msg)}</span><button type="button" class="btn small">Deshacer <b class="tabnum">${left}</b></button><i style="--d:${left}s"></i>`; };
  draw(); bar.hidden = false; bar.classList.remove("go"); void bar.offsetWidth; bar.classList.add("go");
  undoT = setInterval(() => { left -= 1; if (left <= 0) { clearInterval(undoT); bar.hidden = true; } else bar.querySelector("b").textContent = left; }, 1000);
  bar.querySelector("button").onclick = async () => {
    clearInterval(undoT); bar.hidden = true;
    // solo se deshace si nadie más lo movió mientras tanto
    const { data, error } = await sb.from("orders").update(prev).eq("id", o.id).eq("status", patch.status).select("id");
    if (error) return toast("No se pudo deshacer: " + error.message);
    toast(data?.length ? `${o.code}: deshecho, volvió a «${STATUS[prev.status] || prev.status}»` : `${o.code} ya cambió de estado; no se deshizo.`);
    await loadOrders(); render();
  };
}
// Después de cambiar el estado: abre el chat del cliente con el mensaje de ese paso (si está encendido en Tienda)
function tell(o, status) {
  if (!waAuto()) return;
  // regalo: al salir se avisa primero a quien recibe; al comprador se le escribe con el botón de WhatsApp de la tarjeta
  if (status === "en_camino" && giftOk(o)) return openWa(o.recipient_phone, giftText({ ...o, status }));
  if (!o?.customer_phone) return;
  const text = waText({ ...o, status });
  if (text) openWa(o.customer_phone, text);
}
// botones de la tarjeta de ventas de Mom: cambian todos sus pedidos juntos
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-bact]"); if (!b) return;
  const to = b.dataset.bact, now = new Date().toISOString(), list = batchMembers(b.dataset.key);
  const patch = to === "preparando" ? { status: to, prep_started_at: now } : to === "listo" ? { status: to, ready_at: now }
    : { status: "entregado", delivered_at: now, picked_at: now, delivered_by: "cocina", delivery_note: "Lo llevó a vender" };
  b.disabled = true;
  for (const o of list) {
    const { error } = await sb.from("orders").update(patch).eq("id", o.id);
    if (error) { b.disabled = false; return toast("No se pudo guardar: " + error.message); }
  }
  toast(`${list.length} pedido${list.length > 1 ? "s" : ""}: ${STATUS[patch.status].toLowerCase()}`); await loadOrders(); render();
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const id = b.dataset.id, o = S.orders.find((x) => x.id === id), now = new Date().toISOString();
  switch (b.dataset.act) {
    case "receipt": {
      const { data, error } = await sb.storage.from("comprobantes").createSignedUrl(o.transfer_receipt_path, 600);
      if (error) return toast("No pudimos abrir el comprobante.");
      return showReceipt(o, data.signedUrl);
    }
    case "confirmPay": {
      // la hora de llegada se cuenta desde que se confirma el pago; si son dos entregas, se confirman ambas
      const patch = { payment_status: "pagado", status: "confirmado", paid_at: now };
      if (!o.group_id) { if (await upd(id, patch, `${o.code}: pago confirmado`)) tell(o, "confirmado"); return; }
      for (const g of S.orders.filter((x) => x.group_id === o.group_id && x.status !== "cancelado")) {
        const { error } = await sb.from("orders").update(patch).eq("id", g.id);
        if (error) return toast("No se pudo guardar: " + error.message);
      }
      toast(`${o.code}: pago confirmado (las dos entregas)`); await loadOrders(); render(); tell(o, "confirmado"); return;
    }
    // Pago fuera de la tienda (link de pago o transferencia por WhatsApp): cocina lo marca a mano
    case "manualPayAsk": $(`[data-mpay="${id}"]`).hidden = false; break;
    case "manualPay": {
      const link = $(`[data-mpaym="${id}"]`).value === "link";
      const note = $(`[data-mpayr="${id}"]`).value.trim().slice(0, 120);
      const ref = `${link ? "Link de pago Payphone" : "Transferencia"} · marcado en cocina${note ? " · " + note : ""}`;
      const patch = { payment_status: "pagado", status: "confirmado", paid_at: now, payment_method: link ? "tarjeta" : "transferencia", payment_ref: ref };
      const group = o.group_id ? S.orders.filter((x) => x.group_id === o.group_id && x.status !== "cancelado") : [o];
      for (const g of group) {
        const { error } = await sb.from("orders").update(patch).eq("id", g.id);
        if (error) return toast("No se pudo guardar: " + error.message);
      }
      toast(`${o.code}: marcado como pagado${group.length > 1 ? " (las dos entregas)" : ""}`); await loadOrders(); render(); tell(o, "confirmado"); return;
    }
    case "udQuote": return udQuote(o, b);
    case "udReq": return udRequest(o, b);
    case "udQuoteX": S.udq.delete(o.id); render(true); return;
    case "udCancelAsk": $(`[data-udcancel="${id}"]`).hidden = false; break;
    case "udCancel": return udCancel(o, b);
    case "udCopy": { try { await navigator.clipboard.writeText(o.uber_tracking_url); toast("Link de seguimiento copiado"); } catch { window.prompt("Copie el link:", o.uber_tracking_url); } return; }
    case "uber": openUber(o); return; // solo abre Uber; el pedido no se marca hasta tocar "Ya lo pedí"
    case "uberMark": return upd(id, { uber_requested_at: now }, `${o.code}: Uber pedido`);
    case "uberUndo": return upd(id, { uber_requested_at: null }, `${o.code}: Uber sin pedir`);
    case "uberCopy": {
      try { await navigator.clipboard.writeText(uberText(o)); toast("Datos copiados. Pégalos en las instrucciones del Uber."); }
      catch { window.prompt("Copia estos datos:", uberText(o)); }
      return;
    }
    case "prep": if (await upd(id, { status: "preparando", prep_started_at: now }, `${o.code} en preparación`, o)) tell(o, "preparando"); return;
    case "ready": if (await upd(id, { status: "listo", ready_at: now }, `${o.code} listo`, o)) tell(o, "listo"); return;
    case "balanceAsk": $(`[data-bal="${id}"]`).hidden = false; break;
    case "extraAsk": $(`[data-extra="${id}"]`).hidden = false; break;
    case "extraPaid": {
      b.disabled = true;
      try {
        const r = await api("cobrar_diferencia", { order_id: id, ref: $(`[data-extraref="${id}"]`).value.trim() });
        toast((r.amount > 0 ? `${o.code}: diferencia de ${money(r.amount)} cobrada` : `${o.code}: devolución registrada`) + (r.stamps ? ` · +${r.stamps} sello${r.stamps > 1 ? "s" : ""} para el cliente` : ""), 5000);
      } catch (ex) { b.disabled = false; return toast(ex.message); }
      await loadOrders(); render(); return;
    }
    case "editOpen": return openEditor(o);
    case "edClose": S.editing = null; render(); return;
    case "edAdd": return edAdd();
    case "edDel": S.editing.add.splice(Number(b.dataset.i), 1); edDrawList(); return;
    case "edSave": return edSave(b);
    case "balancePaid": return upd(id, { balance_paid_at: now }, `Saldo de ${o.code} cobrado`);
    case "pickedUp": if (await upd(id, { status: "entregado", delivered_at: now, picked_at: o.picked_at || now, delivered_by: "cocina", delivery_note: "Retiró en la cocina" }, `${o.code} entregado`, o)) tell(o, "entregado"); return;
    case "forceAsk": $(`[data-force="${id}"]`).hidden = false; $(`[data-freason="${id}"]`).focus(); break;
    case "force": {
      const reason = $(`[data-freason="${id}"]`).value.trim();
      if (await upd(id, { status: "entregado", delivered_at: now, picked_at: o.picked_at || now, delivered_by: "cocina", delivery_note: reason.slice(0, 200) || null }, `${o.code} entregado`, o)) tell(o, "entregado");
      return;
    }
    // Entregas con Uber Courier: cocina marca la salida y la entrega
    case "sentAsk": $(`[data-sent="${id}"]`).hidden = false; break;
    case "sent": {
      if (!o.rider_id && o.fulfillment !== "pickup" && !o.uber_pin) {
        const c = (prompt(`${o.code}: código del motorizado de Uber (4 dígitos, llega por WhatsApp). Déjelo vacío si no lo tiene.`) || "").replace(/\D/g, "").slice(0, 6);
        if (c) S.ucode.set(id, c);
      }
      if (await upd(id, { status: "en_camino", picked_at: now }, `${o.code} en camino`, o)) tell(o, "en_camino");
      return;
    }
    case "delivered": if (await upd(id, { status: "entregado", delivered_at: now, picked_at: o.picked_at || now, delivered_by: "cocina", delivery_note: "Uber" }, `${o.code} entregado`, o)) tell(o, "entregado"); return;
    case "cancelAsk": $(`[data-cancel="${id}"]`).hidden = false; $(`[data-reason="${id}"]`).focus(); break;
    case "cancel": {
      const reason = $(`[data-reason="${id}"]`).value.trim();
      if (!reason) return toast("Escribe el motivo para cancelar.");
      const refund = o.payment_status === "pagado" && o.payment_method === "tarjeta" ? " Recuerda hacer el reverso en Payphone." : o.payment_status === "pagado" ? " Recuerda devolver la transferencia." : "";
      return upd(id, { status: "cancelado", cancelled_at: now, cancel_reason: reason }, `${o.code} cancelado.${refund}`);
    }
  }
});
document.addEventListener("change", (e) => {
  const s = e.target.closest("select[data-act=assign]"); if (!s) return;
  const o = S.orders.find((x) => x.id === s.dataset.id);
  upd(o.id, { rider_id: s.value ? Number(s.value) : null, rider_accepted_at: null }, s.value ? `${o.code} asignado` : `${o.code} sin motorizado`);
});

// ---------- editar un pedido ya hecho: agregar productos y cambiar el envío ----------
async function loadOpts() {
  if (S.opts) return;
  let r = await sb.from("product_option_groups").select("product_id, only_if, option_groups(id,name,required,sort,pick_total,option_choices(id,name,price_delta,sort,active))");
  if (r.error) r = await sb.from("product_option_groups").select("product_id, only_if, option_groups(id,name,required,sort,option_choices(id,name,price_delta,sort,active))");
  if (r.error) r = await sb.from("product_option_groups").select("product_id, option_groups(id,name,required,sort,option_choices(id,name,price_delta,sort,active))");
  const m = {};
  for (const x of r.data || []) {
    const g = x.option_groups; if (!g) continue;
    const ch = (g.option_choices || []).filter((c) => c.active).sort((a, b) => a.sort - b.sort);
    if (!ch.length) continue;
    if (Number(g.pick_total) > 0) ch.forEach((c) => (c._pick = true));
    (m[x.product_id] ||= []).push({ ...g, option_choices: ch, only_if: x.only_if?.length ? x.only_if.map(Number) : null });
  }
  for (const gs of Object.values(m)) gs.sort((a, b) => (a.only_if ? 1 : 0) - (b.only_if ? 1 : 0) || (a.sort || 0) - (b.sort || 0));
  S.opts = m;
}
const edOrder = () => S.orders.find((x) => x.id === S.editing?.id);
const edChoice = (cid) => { for (const gs of Object.values(S.opts || {})) for (const g of gs) { const c = g.option_choices.find((x) => x.id === cid); if (c) return c; } return null; };
const edLinePrice = (l) => Number(S.products.find((p) => p.id === l.product_id)?.price || 0) + l.options.reduce((t, c) => t + Number(edChoice(c)?.price_delta || 0), 0);
// cuenta las unidades de cada opción ("5 Classic Christmas, 4 Oreo Road") cuando el grupo es por cantidad (pick_total)
const optLabel = (ids, find) => { const m = new Map(); ids.forEach((c) => m.set(c, (m.get(c) || 0) + 1)); return [...m].map(([c, q]) => { const ch = find(c); if (!ch) return null; const nm = String(ch.name).split(" · ")[0]; return q > 1 || ch._pick ? `${q} ${nm}` : nm; }).filter(Boolean); };
const edLineName = (l) => { const p = S.products.find((x) => x.id === l.product_id); const n = optLabel(l.options, edChoice); return (p?.name || "Producto") + (n.length ? ` (${n.join(", ")})` : ""); };

// Reagendar: días y horas del horario (los mismos de "＋ Pedido WhatsApp"); cocina puede elegir cualquier franja futura
async function loadCfg() { if (!S.cfg || Date.now() - S.cfgAt > 10 * 60000) { S.cfg = await api("config", {}); S.cfgAt = Date.now(); } }
function edHours(date) {
  const d = S.cfg?.days?.find((x) => x.day === date);
  if (d) return d.closed ? null : d;
  return S.cfg?.open_time ? { open: S.cfg.open_time, close: S.cfg.close_time } : null;
}
function edTimes(date) {
  const h = edHours(date); if (!h) return [];
  const [oh, om] = h.open.split(":").map(Number), [ch, cm] = h.close.split(":").map(Number), step = Number(S.cfg.slot_minutes) || 30;
  const out = [], earliest = Date.now() + 10 * 60000;
  for (let m = oh * 60 + om; m <= ch * 60 + cm; m += step) {
    const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    if (h.break_from && h.break_to && t > h.break_from && t < h.break_to) continue;
    const at = new Date(localToISO(date, t)).getTime();
    if (at >= earliest && at <= Date.now() + 30 * 86400000) out.push(t);
  }
  return out;
}
function edDates() {
  const out = [];
  for (let i = 0; i <= 30; i++) {
    const d = todayLocal(i);
    if (edTimes(d).length) out.push(`<option value="${d}">${i === 0 ? "Hoy" : i === 1 ? "Mañana" : new Date(d + "T12:00:00-05:00").toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "short", timeZone: "America/Guayaquil" })}</option>`);
  }
  return out.join("");
}
function edFillTimes(box) {
  const d = $("[data-eddate]", box).value;
  $("[data-edtime]", box).innerHTML = d ? edTimes(d).map((t) => `<option>${t}</option>`).join("") : "";
}
function edWhen(box) {
  const d = $("[data-eddate]", box)?.value, t = $("[data-edtime]", box)?.value;
  return d && t ? localToISO(d, t) : null;
}
function rescheduleText(o, iso) {
  const first = o.customer_name.split(" ")[0];
  const link = `${location.origin}/pedido?t=${o.tracking_token}`;
  const day = dayLabel(iso).toLowerCase();
  const verb = o.fulfillment === "pickup" ? "lo puede retirar" : "se lo entregamos";
  return `Hola, ${first} 🤎 Le confirmamos que su pedido ${o.code} quedó reagendado: ${verb} ${day} a las ${hhmm(iso)}. Gracias por su comprensión.\nSeguimiento: ${link}\n\nThe Bakery Side · ¡Qué dulce!`;
}

async function openEditor(o) {
  await loadOpts();
  try { await loadCfg(); } catch { /* sin horario: no se muestra reagendar */ }
  S.editing = { id: o.id, add: [] };
  render(true);
  const box = $(`[data-edit="${o.id}"]`); if (!box) return;
  const pick = o.fulfillment === "pickup";
  const cats = S.cats.filter((c) => c.active !== false);
  const prods = S.products.filter((p) => p.active && !/^Postre sorpresa/.test(p.name));
  const optsHtml = cats.map((c) => { const ps = prods.filter((p) => p.category_id === c.id); return ps.length ? `<optgroup label="${esc(c.name)}">${ps.map((p) => `<option value="${p.id}">${esc(p.name)} · ${money(p.price)}</option>`).join("")}</optgroup>` : ""; }).join("")
    + (() => { const rest = prods.filter((p) => !cats.some((c) => c.id === p.category_id)); return rest.length ? `<optgroup label="Otros">${rest.map((p) => `<option value="${p.id}">${esc(p.name)} · ${money(p.price)}</option>`).join("")}</optgroup>` : ""; })();
  box.innerHTML = `
    <div class="edhead"><b>✏️ Editar ${esc(o.code)}</b><button class="btn small ghost" data-act="edClose" type="button">Cerrar</button></div>
    <label class="f">Agregar productos</label>
    <input class="in" data-edsearch type="search" placeholder="Buscar producto (ej.: hibiscus, mini, lata)" autocomplete="off">
    <div class="edrow"><select class="in" data-edp style="flex:1;min-width:180px"><option value="">Elige un producto…</option>${optsHtml}</select>
      <input class="in" data-edq type="number" inputmode="numeric" min="1" max="50" value="1" style="width:70px" aria-label="Cantidad">
      <button class="btn small" data-act="edAdd" type="button">Agregar</button></div>
    <div class="edrow" data-edopts></div>
    <div data-edlist></div>
    ${pick ? "" : `<label class="f" style="margin-top:8px">Envío a cobrar</label>
    <div class="edrow"><span class="mdep-cur">$</span><input class="in" data-edfee type="number" inputmode="decimal" min="0" max="100" step="0.25" value="${Number(o.delivery_fee).toFixed(2)}" style="width:110px">
      <span class="muted small">Antes ${money(o.delivery_fee)}${Number(o.rider_fee) ? ` · el motorizado sigue ganando ${money(o.rider_fee)}` : ""}</span></div>`}
    ${S.cfg && !["en_camino", "entregado"].includes(o.status) ? `<label class="f" style="margin-top:8px">Reagendar ${pick ? "retiro" : "entrega"}</label>
    <p class="muted small" style="margin:0 0 4px">Ahora: ${o.scheduled_for ? `${esc(dayLabel(o.scheduled_for))} a las ${hhmm(o.scheduled_for)}` : "para ahora (sin agendar)"}. Deje "Sin cambio" si no se mueve.</p>
    <div class="edrow"><select class="in" data-eddate style="flex:1;min-width:160px" aria-label="Nuevo día"><option value="">Sin cambio</option>${edDates()}</select>
      <select class="in" data-edtime style="width:110px" aria-label="Nueva hora"></select></div>` : ""}
    <div data-edsum></div>
    <p class="err" data-ederr role="alert"></p>
    <div class="edrow"><button class="btn primary" data-act="edSave" type="button">Guardar cambios</button></div>`;
  $("[data-edp]", box).onchange = edDrawOpts;
  // buscador: filtra la lista (sin tildes, todas las palabras) y elige solo si queda un producto
  const edSel = $("[data-edp]", box);
  const catName = (p) => S.cats.find((c) => c.id === p.category_id)?.name || "";
  $("[data-edsearch]", box).oninput = (e) => {
    const words = fold(e.target.value).split(/\s+/).filter(Boolean);
    let hits = 0, last = null;
    $$("option[value]", edSel).forEach((op) => {
      if (!op.value) return;
      const p = S.products.find((x) => String(x.id) === op.value);
      const hay = fold(`${p?.name} ${catName(p)} ${p?.description || ""}`);
      const ok = words.every((w) => hay.includes(w));
      op.hidden = !ok; op.disabled = !ok;
      if (ok) { hits++; last = op.value; }
    });
    $$("optgroup", edSel).forEach((g) => (g.hidden = ![...g.children].some((op) => !op.hidden)));
    if (hits === 1 && edSel.value !== last) { edSel.value = last; edDrawOpts(); }
    else if (edSel.selectedOptions[0]?.hidden) { edSel.value = ""; edDrawOpts(); }
  };
  $("[data-edsearch]", box).onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); if (edSel.value) edAdd(); } };
  $("[data-edfee]", box)?.addEventListener("input", edDrawSum);
  $("[data-eddate]", box)?.addEventListener("change", () => { edFillTimes(box); edDrawSum(); });
  $("[data-edtime]", box)?.addEventListener("change", edDrawSum);
  box.addEventListener("change", (e) => { if (e.target.matches("[data-edg]")) edDrawOpts(true); if (e.target.matches("input[name=edpay]")) edDrawSum(); });
  edDrawList();
  box.scrollIntoView({ behavior: "smooth", block: "center" });
}
// Opciones del producto elegido (endulzante, bebida del combo…); las condicionales solo si aplican
function edDrawOpts(keep = false) {
  const box = $(`[data-edit="${S.editing.id}"]`), slot = $("[data-edopts]", box);
  const pid = Number($("[data-edp]", box).value), gs = S.opts[pid] || [];
  const prev = keep === true ? Object.fromEntries($$("[data-edg]", slot).map((x) => [x.dataset.edg, x.value])) : {};
  const base = gs.filter((g) => !g.only_if).map((g) => Number(prev[g.id] || 0)).filter(Boolean);
  slot.innerHTML = gs.filter((g) => !g.only_if || g.only_if.some((c) => base.includes(c))).map((g) => Number(g.pick_total) > 0
    ? `<div data-edpick="${g.id}" data-n="${Number(g.pick_total)}" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span class="small">Reparte ${Number(g.pick_total)}:</span>${g.option_choices.map((c) => `<label class="small" style="display:inline-flex;align-items:center;gap:6px">${esc(String(c.name).split(" · ")[0])}<input class="in" type="number" inputmode="numeric" min="0" max="${Number(g.pick_total)}" value="0" data-edpc="${c.id}" style="width:64px"></label>`).join("")}</div>`
    : `<select class="in" data-edg="${g.id}" aria-label="${esc(g.name)}"><option value="">${esc(g.name)}${g.required ? "" : " (opcional)"}…</option>${g.option_choices.map((c) => `<option value="${c.id}" ${String(prev[g.id]) === String(c.id) ? "selected" : ""}>${esc(c.name)}${Number(c.price_delta) > 0 ? ` +${money(c.price_delta)}` : ""}</option>`).join("")}</select>`).join("");
}
function edAdd() {
  const box = $(`[data-edit="${S.editing.id}"]`), err = $("[data-ederr]", box); err.textContent = "";
  const pid = Number($("[data-edp]", box).value);
  if (!pid) { err.textContent = "Elige el producto que quiere agregar."; return; }
  const q = Math.floor(Number($("[data-edq]", box).value));
  if (!(q >= 1 && q <= 50)) { err.textContent = "Revisa la cantidad."; return; }
  const sels = $$("[data-edg]", box);
  const miss = sels.find((x) => !x.value && (S.opts[pid] || []).find((g) => String(g.id) === x.dataset.edg)?.required);
  if (miss) { err.textContent = `Elige ${miss.getAttribute("aria-label").toLowerCase()}.`; miss.focus(); return; }
  const picks = [];
  for (const pk of $$("[data-edpick]", box)) {
    const n = Number(pk.dataset.n), ins = $$("[data-edpc]", pk);
    const sum = ins.reduce((a, i) => a + Math.max(0, Math.floor(Number(i.value) || 0)), 0);
    if (sum !== n) { err.textContent = `Reparte exactamente ${n} entre los sabores (llevas ${sum}).`; ins[0]?.focus(); return; }
    ins.forEach((i) => picks.push(...Array(Math.max(0, Math.floor(Number(i.value) || 0))).fill(Number(i.dataset.edpc))));
  }
  S.editing.add.push({ product_id: pid, quantity: q, options: [...sels.map((x) => Number(x.value)).filter(Boolean), ...picks] });
  $("[data-edp]", box).value = ""; $("[data-edq]", box).value = 1; $("[data-edopts]", box).innerHTML = "";
  const sr = $("[data-edsearch]", box); if (sr) { sr.value = ""; sr.dispatchEvent(new Event("input")); sr.focus(); }
  edDrawList();
}
function edDrawList() {
  const box = $(`[data-edit="${S.editing.id}"]`); if (!box) return;
  $("[data-edlist]", box).innerHTML = S.editing.add.length ? `<ul class="edlist">${S.editing.add.map((l, i) => `<li><span><b>+${l.quantity}</b> ${esc(edLineName(l))}</span><span class="tabnum">${money(edLinePrice(l) * l.quantity)} <button class="chip-x" type="button" data-act="edDel" data-i="${i}" aria-label="Quitar">×</button></span></li>`).join("")}</ul>` : "";
  edDrawSum();
}
function edCalc() {
  const o = edOrder(), box = $(`[data-edit="${o.id}"]`);
  const added = S.editing.add.reduce((t, l) => t + edLinePrice(l) * l.quantity, 0);
  const feeIn = $("[data-edfee]", box);
  const fee = feeIn ? Math.round(Number(feeIn.value || 0) * 100) / 100 : Number(o.delivery_fee);
  const total = Math.round((Number(o.subtotal) + added - Number(o.discount || 0) + fee) * 100) / 100;
  return { o, box, added, fee, total, diff: Math.round((total - Number(o.total)) * 100) / 100, paidLike: ["pagado", "en_revision"].includes(o.payment_status) };
}
function edDrawSum() {
  const { o, box, added, fee, total, diff, paidLike } = edCalc();
  const mode = $("input[name=edpay]:checked", box)?.value || "due";
  const pend = Math.round((extraDue(o) + diff) * 100) / 100; // lo que quedaría por cobrar en total
  let pay = "";
  if (diff && paidLike) {
    pay = diff > 0
      ? `<div class="chips" role="radiogroup" style="margin-top:8px"><label class="chip"><input type="radio" name="edpay" value="due" ${mode === "due" ? "checked" : ""}> Queda por cobrar ${money(pend)}</label><label class="chip"><input type="radio" name="edpay" value="paid" ${mode === "paid" ? "checked" : ""}> Ya me pagó la diferencia</label></div>`
      : `<div class="chips" role="radiogroup" style="margin-top:8px"><label class="chip"><input type="radio" name="edpay" value="due" ${mode === "due" ? "checked" : ""}> Queda por devolver ${money(-pend)}</label><label class="chip"><input type="radio" name="edpay" value="paid" ${mode === "paid" ? "checked" : ""}> Ya le devolví</label></div>`;
    if (mode === "paid") pay += `<input class="in" data-edref placeholder="Referencia o banco de la transferencia (opcional)" value="${esc(S.editing.ref || "")}" style="margin-top:6px;width:100%">`;
  }
  const nw = edWhen(box);
  const whenTxt = nw ? `<div class="line"><span>Nueva ${o.fulfillment === "pickup" ? "hora de retiro" : "entrega"}</span><span class="tabnum"><b>${esc(dayLabel(nw))} · ${hhmm(nw)}</b></span></div>` : "";
  const feeTxt = Math.abs(fee - Number(o.delivery_fee)) > 0.001 ? `<div class="line"><span>Envío</span><span class="tabnum"><s class="muted">${money(o.delivery_fee)}</s> ${money(fee)}</span></div>` : "";
  $("[data-edsum]", box).innerHTML = `<div class="msum" style="margin-top:10px">
      ${whenTxt}${added ? `<div class="line"><span>Productos agregados</span><span class="tabnum">+${money(added)}</span></div>` : ""}${feeTxt}
      <div class="line"><span>Total antes</span><span class="tabnum">${money(o.total)}</span></div>
      <div class="line total"><span>Nuevo total</span><span class="tabnum">${money(total)}</span></div>
      ${diff ? `<div class="line"><span>${diff > 0 ? "Diferencia a cobrar" : "Diferencia a devolver"}</span><span class="tabnum"><b>${money(Math.abs(diff))}</b></span></div>` : ""}
    </div>
    ${diff && !paidLike ? `<p class="muted small" style="margin:6px 0 0">El pedido aún no está pagado: el cliente pagará el nuevo total de ${money(total)}${o.payment_method === "tarjeta" ? ". Si ya abrió el pago con tarjeta, mándele de nuevo el enlace del pedido" : ""}.</p>` : ""}
    ${pay}`;
  $("[data-edref]", box)?.addEventListener("input", (e) => { S.editing.ref = e.target.value; });
}
async function edSave(btn) {
  const { o, box, fee, diff, paidLike } = edCalc();
  const err = $("[data-ederr]", box); err.textContent = "";
  const feeIn = $("[data-edfee]", box);
  if (feeIn && !(fee >= 0 && fee <= 100 && feeIn.value !== "")) { err.textContent = "Revisa el valor del envío (entre $0 y $100)."; feeIn.focus(); return; }
  const feeChanged = feeIn && Math.abs(fee - Number(o.delivery_fee)) > 0.001;
  const nw = edWhen(box);
  if (!S.editing.add.length && !feeChanged && !nw) { err.textContent = "No hay cambios: agregue un producto, cambie el envío o elija un nuevo día."; return; }
  const paidNow = paidLike && diff && $("input[name=edpay]:checked", box)?.value === "paid";
  btn.disabled = true; btn.textContent = "Guardando…";
  try {
    const r = await api("editar_pedido", {
      order_id: o.id, items: S.editing.add, ...(feeChanged ? { delivery_fee: fee } : {}), ...(nw ? { scheduled_for: nw } : {}),
      extra_paid: Boolean(paidNow), extra_ref: paidNow ? ($("[data-edref]", box)?.value.trim() || "") : "",
    });
    const onlyWhen = nw && !S.editing.add.length && !feeChanged;
    S.editing = null;
    if (onlyWhen) toast(`${r.code} reagendado para ${when(nw).toLowerCase()}`, 5000); else toast(r.paid && r.extra_due > 0 ? `${r.code}: nuevo total ${money(r.total)} · falta cobrar ${money(r.extra_due)}` : r.paid && r.extra_due < 0 ? `${r.code}: nuevo total ${money(r.total)} · devolver ${money(-r.extra_due)}` : `${r.code}: nuevo total ${money(r.total)}${r.stamps ? ` · +${r.stamps} sello${r.stamps > 1 ? "s" : ""} para el cliente` : ""}`, 5000);
    await loadOrders(); render();
    // reagendado: abre el chat del cliente con la nueva fecha (solo falta Enviar)
    if (nw && o.customer_phone) openWa(o.customer_phone, rescheduleText(o, nw));
  } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = "Guardar cambios"; }
}

// ---------- motorizados (solo consulta) ----------
function renderRiders() {
  const active = S.riders.filter((r) => r.active);
  $("#view").innerHTML = `
    <div class="panel">
      <h2 class="display" style="font-size:30px">Motorizados</h2>
      <p class="muted small">${active.length} ${active.length === 1 ? "motorizado activo" : "motorizados activos"}. Para agregar o quitar motorizados, habla con el master.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nombre</th><th>WhatsApp</th><th>Placa</th><th>Estado</th></tr></thead><tbody>
      ${S.riders.map((r) => `<tr><td>${esc(r.full_name)}</td><td><a ${waAttrs(r.phone, "")}>${esc(r.phone)}</a></td><td>${esc(r.plate || "")}</td>
        <td>${r.active ? `<span class="st st-entregado">Activo</span>` : `<span class="st">Inactivo</span>`}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Aún no hay motorizados.</td></tr>`}
      </tbody></table></div>
    </div>`;
}

// ---------- stock del día ----------
function renderMenu() {
  const today = todayLocal();
  const isOut = (p) => p.sold_out_day === today || (p.stock_day === today && p.stock_left === 0);
  const left = (p) => (p.stock_day === today && p.stock_left !== null ? p.stock_left : "");
  const groups = S.cats.map((c) => ({ c, items: S.products.filter((p) => p.category_id === c.id && p.active) })).filter((g) => g.items.length);
  $("#view").innerHTML = `
    <div class="panel">
      <h2 class="display" style="font-size:30px">Stock de hoy</h2>
      <p class="muted small">Marca lo que se agotó o cuántas porciones quedan hoy. Mañana todo vuelve a estar disponible solo. Las porciones se descuentan con cada pedido. Para cambiar precios o productos, habla con el master.</p>
      ${groups.map((g) => `<h3 class="group-title">${esc(g.c.name)}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Producto</th><th>Porciones hoy</th><th>Estado</th></tr></thead><tbody>
      ${g.items.map((p) => `<tr data-pid="${p.id}">
        <td><b>${esc(p.name)}</b></td>
        <td><div style="display:flex;gap:6px;align-items:center"><input class="in" type="number" min="0" inputmode="numeric" data-stock="${p.id}" value="${left(p)}" placeholder="Sin límite" style="width:110px" aria-label="Porciones que quedan hoy de ${esc(p.name)}">
          <button class="btn small" data-savestock="${p.id}">Guardar</button></div></td>
        <td><button class="btn small ${isOut(p) ? "primary" : "ghost"}" data-out="${p.id}" aria-pressed="${isOut(p)}">${isOut(p) ? "Agotado hoy · reactivar" : "Marcar agotado"}</button></td></tr>`).join("")}
      </tbody></table></div>`).join("") || `<p class="muted">No hay productos visibles en el menú.</p>`}
    </div>`;
  tableSearch($("#view .panel"), "Buscar producto…");
  $$("[data-savestock]").forEach((b) => (b.onclick = async () => {
    const id = Number(b.dataset.savestock), v = $(`[data-stock="${id}"]`).value.trim();
    const patch = v === "" ? { stock_left: null, stock_day: null } : { stock_left: Math.max(0, Math.floor(Number(v))), stock_day: today };
    if (v !== "" && !Number.isFinite(Number(v))) return toast("Escribe un número de porciones.");
    const { error } = await sb.from("products").update(patch).eq("id", id);
    if (error) return toast(error.message);
    toast(v === "" ? "Sin límite de porciones hoy" : `Quedan ${patch.stock_left} hoy`); await loadMenu(); renderMenu();
  }));
  $$("[data-out]").forEach((b) => (b.onclick = async () => {
    const p = S.products.find((x) => x.id === Number(b.dataset.out));
    const out = isOut(p);
    const patch = out ? { sold_out_day: null, ...(p.stock_day === today && p.stock_left === 0 ? { stock_left: null, stock_day: null } : {}) } : { sold_out_day: today };
    const { error } = await sb.from("products").update(patch).eq("id", p.id);
    if (error) return toast(error.message);
    toast(out ? `${p.name} disponible de nuevo` : `${p.name} marcado agotado por hoy`); await loadMenu(); renderMenu();
  }));
}

// ---------- tienda: abrir/cerrar y "más tiempo de entrega" ----------
// El horario por día y los feriados los define el master; aquí solo se opera el día.
let busyTimer = null;
const hm = (t) => (t ? String(t).slice(0, 5) : "");
async function todayHoursText() {
  const s = S.settings, day = todayLocal();
  const { data: ex } = await sb.from("store_exceptions").select("*").eq("day", day).maybeSingle().then((r) => r, () => ({ data: null }));
  if (ex) return ex.closed ? `Hoy cerrado${ex.note ? ` (${ex.note})` : ""}` : `Hoy de ${hm(ex.open_time)} a ${hm(ex.close_time)}${ex.note ? ` (${ex.note})` : ""}`;
  const w = s.weekly_hours?.[String(new Date(day + "T12:00:00Z").getUTCDay())];
  if (s.weekly_hours) return w ? (w.break_from ? `Hoy de ${w.open} a ${w.break_from} y de ${w.break_to} a ${w.close}` : `Hoy de ${w.open} a ${w.close}`) : "Hoy es día de descanso";
  return `Hoy de ${hm(s.open_time)} a ${hm(s.close_time)}`;
}
async function renderSettings() {
  clearInterval(busyTimer);
  const s = S.settings;
  const busyLeft = () => (s.busy_until ? new Date(s.busy_until).getTime() - Date.now() : 0);
  const busy = busyLeft() > 0;
  const extra = s.busy_extra_minutes ?? 30;
  $("#view").innerHTML = `
    <div class="panel store-state ${s.store_open ? "is-open" : "is-closed"}">
      <div class="ss-row">
        <span class="ss-dot" aria-hidden="true"></span>
        <div style="flex:1;min-width:200px">
          <b class="ss-title">${s.store_open ? "Recibiendo pedidos" : "Tienda cerrada"}</b>
          <span class="muted small" id="todayHours">…</span>
        </div>
        <button class="btn ${s.store_open ? "ghost danger" : "primary"}" type="button" id="toggleOpen">${s.store_open ? "Cerrar la tienda" : "Abrir la tienda"}</button>
      </div>
      <div id="openAsk"></div>
      <p class="muted small" style="margin:10px 0 0">Los horarios de cada día y los feriados los configura el master.</p>
    </div>

    <div class="panel busy ${busy ? "on" : ""}" style="margin-top:14px">
      <h2 class="display" style="font-size:28px">Más tiempo de entrega</h2>
      ${busy ? `
        <p class="busy-now"><b>Entregas +${extra} min</b> · termina en <span class="tabnum" id="busyLeft"></span></p>
        <p class="muted small" style="margin:0 0 12px">Se siguen recibiendo pedidos; a los nuevos les mostramos una hora de llegada ${extra} minutos más tarde.</p>
        <div class="row-btns"><button class="btn primary" type="button" id="busyStop">Reanudar ritmo normal</button><button class="btn" type="button" id="busyMore">30 min más</button></div>`
      : `
        <p class="muted small" style="margin:6px 0 12px">¿Mucho trabajo? Durante 30 minutos, los pedidos nuevos se siguen recibiendo, pero con una hora de llegada más tarde.</p>
        <div class="chips" role="radiogroup" aria-label="Minutos extra">${[15, 30, 45].map((m) => `<label class="chip"><input type="radio" name="extra" value="${m}" ${m === extra ? "checked" : ""}> +${m} min</label>`).join("")}</div>
        <button class="btn primary" type="button" id="busyGo" style="margin-top:12px">Activar por 30 minutos</button>`}
    </div>
    <div class="panel">
      <h2 class="mtitle" style="margin:0 0 4px">WhatsApp en este equipo</h2>
      <p class="muted small" style="margin:0 0 10px">Cómo se abren los botones de WhatsApp de los pedidos. Con la app instalada se abre directo el chat, sin pestaña nueva.</p>
      <div class="chips" role="radiogroup" aria-label="Abrir WhatsApp con">
        <label class="chip"><input type="radio" name="waMode" value="app" ${waMode() === "app" ? "checked" : ""}> App de WhatsApp instalada</label>
        <label class="chip"><input type="radio" name="waMode" value="web" ${waMode() === "web" ? "checked" : ""}> WhatsApp Web (navegador)</label>
      </div>
      <p class="muted small" style="margin:12px 0 6px">Al tocar <b>Pedir Uber</b> en la computadora, dejar elegido:</p>
      <div class="chips" role="radiogroup" aria-label="Tipo de Uber">${Object.entries(UBER_TYPES).map(([k, [, n]]) => `<label class="chip"><input type="radio" name="uberType" value="${k}" ${uberType() === k ? "checked" : ""}> ${n}</label>`).join("")}</div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="waAuto" ${waAuto() ? "checked" : ""}> Al tocar <b>Confirmar pago</b>, <b>Empezar a preparar</b>, <b>Listo</b>, <b>Salió</b> o <b>Entregado</b>, abrir el chat del cliente con el mensaje ya escrito (solo falta Enviar)</label>
    </div>`;
  $$('input[name="uberType"]').forEach((r) => (r.onchange = () => { try { localStorage.setItem("tbs_uber_type", r.value); } catch {} toast(`Pedir Uber abrirá con: ${UBER_TYPES[r.value][1]}`); }));
  $("#waAuto").onchange = (e) => { setWaAuto(e.target.checked); toast(e.target.checked ? "Se abrirá el chat del cliente en cada paso" : "Ya no se abrirá el chat en cada paso"); };
  $$('input[name="waMode"]').forEach((r) => (r.onchange = () => { setWaMode(r.value); toast(r.value === "app" ? "WhatsApp se abrirá en la app" : "WhatsApp se abrirá en WhatsApp Web"); }));

  todayHoursText().then((t) => { const el = $("#todayHours"); if (el) el.textContent = t; });

  $("#toggleOpen").onclick = () => {
    const box = $("#openAsk");
    if (box.innerHTML) { box.innerHTML = ""; return; }
    const closing = s.store_open;
    box.innerHTML = `<div class="confirm-row" style="margin-top:12px"><span class="small" style="flex:1;min-width:200px">${closing
      ? "¿Cerrar la tienda? Nadie podrá hacer pedidos, ni siquiera agendados, hasta que la vuelvas a abrir. Los pedidos en curso no cambian."
      : "¿Abrir la tienda? Los clientes podrán volver a hacer pedidos dentro del horario."}</span>
      <button class="btn small primary" type="button" id="openYes">${closing ? "Sí, cerrar" : "Sí, abrir"}</button><button class="btn small ghost" type="button" id="openNo">Cancelar</button></div>`;
    $("#openNo").onclick = () => (box.innerHTML = "");
    $("#openYes").onclick = async () => {
      $("#openYes").disabled = true;
      await saveSettings({ store_open: !closing }, closing ? "Tienda cerrada" : "Tienda abierta");
    };
  };

  if (busy) {
    const tick = () => {
      const ms = busyLeft();
      if (ms <= 0) { clearInterval(busyTimer); return renderSettings(); }
      const el = $("#busyLeft"); if (!el) return clearInterval(busyTimer);
      el.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
    };
    tick(); busyTimer = setInterval(tick, 1000);
    $("#busyStop").onclick = () => saveSettings({ busy_until: null }, "Ritmo normal de nuevo");
    $("#busyMore").onclick = () => saveSettings({ busy_until: new Date(Math.max(Date.now(), new Date(s.busy_until).getTime()) + 30 * 60000).toISOString() }, "30 minutos más");
  } else {
    $("#busyGo").onclick = () => {
      const m = Number(document.querySelector('input[name="extra"]:checked')?.value || 30);
      saveSettings({ busy_until: new Date(Date.now() + 30 * 60000).toISOString(), busy_extra_minutes: m }, `Entregas +${m} min durante 30 minutos`);
    };
  }
}
async function saveSettings(patch, msg) {
  const { error } = await sb.from("settings").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) return toast(/busy_/.test(error.message) ? "Falta actualizar la base de datos (008). Avísale al master." : "No se pudo guardar: " + error.message);
  toast(msg); await loadSettings(); renderSettings();
}

// ---------- comprobante en ventana emergente ----------
// Se cierra con la ×, tocando fuera o con Esc; si el pago está por confirmar, se puede confirmar ahí mismo
function showReceipt(o, url) {
  let d = $("#receiptDlg");
  if (!d) {
    d = document.createElement("dialog"); d.id = "receiptDlg"; d.className = "rcpt";
    d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-rclose]") || e.target.closest("[data-act]")) d.close(); });
    document.body.append(d);
  }
  const pdf = /\.pdf($|\?)/i.test(o.transfer_receipt_path || "");
  d.innerHTML = `<div class="rcpt-box">
    <div class="rcpt-head"><b>Comprobante · ${esc(o.code)}</b><span>${money(o.total)}</span><button type="button" class="rcpt-x" data-rclose aria-label="Cerrar">×</button></div>
    <div class="rcpt-body">${pdf ? `<iframe src="${esc(url)}" title="Comprobante"></iframe>` : `<img src="${esc(url)}" alt="Comprobante de ${esc(o.code)}" data-rimg>`}</div>
    <div class="rcpt-foot">${o.status === "por_confirmar" ? `<button class="btn primary" data-act="confirmPay" data-id="${o.id}">Confirmar pago</button>` : ""}<button type="button" class="btn ghost" data-rclose>Cerrar</button></div>
  </div>`;
  // sin extensión no se sabe si es foto o PDF: si la imagen no carga, se muestra como documento
  const img = d.querySelector("[data-rimg]");
  if (img) img.onerror = () => { img.outerHTML = `<iframe src="${esc(url)}" title="Comprobante"></iframe>`; };
  if (!d.open) d.showModal();
}
