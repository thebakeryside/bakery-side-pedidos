import { usPhone, enUSA } from "./zelle.js?v=1";
import { sb, api, $, $$, money, esc, hhmm, hm, etaRange, dayLabel, localToISO, todayLocal, toast, mountSocial, ALLERGENS, allergenNames, media, mediaPath } from "./common.js";
import { openPayphone } from "./payphone.js";
import { track, markTest } from "./funnel.js";
import { createMap } from "./mapa.js";
import { captureRef, storedRef, currentUser, loadAccount, stampCard, stampsFor, googleButton, mountGoogle } from "./account.js";
import { loadRatings, reviewsPanel, stars } from "./reviews.js?v=2";

captureRef();

// Textos de temporada (Navidad): ver assets/temporada.js. Fuera de temporada devuelve el texto normal.
const S = (key, normal, vars) => globalThis.TBS_SEASON?.t?.(key, normal, vars) ?? normal;

// ---------- video de portada ----------
// Se cambia desde Master → Ajustes → «Video de portada» (storage productos/portada/*).
// La foto carga primero; el video se baja solo después, para no frenar la página.
async function heroVideo() {
  const img = document.querySelector(".hero-b .hb-media"); if (!img) return;
  const pub = (k) => mediaPath(`portada/${k}`);
  let meta;
  try { const r = await fetch(`${pub("hero.json")}?t=${Date.now()}`, { cache: "no-store" }); if (!r.ok) return; meta = await r.json(); } catch { return; }
  if (!meta?.video) return;
  const v = encodeURIComponent(meta.v || "");
  const poster = meta.poster ? `${pub(meta.poster)}?v=${v}` : img.src;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.connection?.saveData;
  if (calm) { img.src = poster; return; } // sin movimiento ni datos extra: solo la portada del video
  // Video decorativo: sin controles, sin pantalla completa ni ventana flotante. Si el navegador
  // (p. ej. el de TikTok o Instagram) no deja reproducir solo, se queda quieto mostrando la portada.
  const vid = Object.assign(document.createElement("video"), { muted: true, loop: true, playsInline: true, autoplay: true, controls: false, preload: "auto", poster, className: img.className + " hb-video" });
  for (const a of ["muted", "playsinline", "webkit-playsinline", "disablepictureinpicture", "disableremoteplayback"]) vid.setAttribute(a, "");
  vid.setAttribute("controlslist", "nodownload nofullscreen noremoteplayback noplaybackrate");
  vid.setAttribute("x-webkit-airplay", "deny"); vid.setAttribute("tabindex", "-1");
  vid.setAttribute("aria-label", meta.alt || img.alt);
  vid.src = `${pub(meta.video)}?v=${v}`;
  const tryPlay = () => vid.play().catch(() => {});
  vid.addEventListener("loadeddata", () => {
    img.replaceWith(vid); tryPlay();
    // si no arrancó solo, arranca con el primer toque o desplazamiento de la página
    const kick = () => { if (vid.paused) tryPlay(); };
    for (const ev of ["touchstart", "scroll", "click"]) addEventListener(ev, kick, { once: true, passive: true });
  }, { once: true });
  vid.addEventListener("webkitbeginfullscreen", () => vid.webkitExitFullscreen?.());
  vid.load();
}
if (document.readyState === "complete") heroVideo(); else addEventListener("load", heroVideo, { once: true });

const state = { cfg: null, cats: [], products: [], cart: new Map(), filter: "Todo", loc: null, quote: null, acct: null, guest: false, signedIn: false, firstOrder: false };
const CART_KEY = "tbs_cart";
const PROFILE_KEY = "tbs_cliente";

// ---------- carga inicial ----------
async function init() {
  track("visita", { data: { ref: document.referrer ? new URL(document.referrer).hostname : "", utm: new URLSearchParams(location.search).get("utm_source") || "" } });
  try {
    const [cfg, cats, prods, opts, rank] = await Promise.all([
      api("config"),
      sb.from("categories").select("id,name,sort").eq("active", true).order("sort"),
      sb.from("products").select("*").eq("active", true).order("sort"),
      // pick_total: el cliente reparte N unidades entre las opciones (ej.: 12 chocobombs, eligiendo cuántas de cada sabor)
      sb.from("product_option_groups").select("product_id, only_if, option_groups(id,name,required,sort,pick_total,option_choices(id,name,price_delta,sort,active))")
        .then((r) => r.error ? sb.from("product_option_groups").select("product_id, only_if, option_groups(id,name,required,sort,option_choices(id,name,price_delta,sort,active))") : r)
        .then((r) => r.error ? sb.from("product_option_groups").select("product_id, option_groups(id,name,required,sort,option_choices(id,name,price_delta,sort,active))") : r),
      // unidades vendidas en 30 días: Favoritos, orden de Cans y etiqueta "Más pedida"
      sb.rpc("menu_rank").then((r) => r, () => ({ data: [] })),
    ]);
    state.rank = new Map((rank?.data || []).map((x) => [x.id, x.u]));
    // opciones por producto (si la tabla aún no existe, no hay opciones)
    state.opts = {};
    for (const r of opts.error ? [] : opts.data || []) {
      const g = r.option_groups; if (!g) continue;
      g.option_choices = (g.option_choices || []).filter((c) => c.active).sort((a, b) => a.sort - b.sort);
      if (!g.option_choices.length) continue; // grupo sin opciones activas: no se muestra
      (state.opts[r.product_id] ||= []).push({ ...g, only_if: r.only_if?.length ? r.only_if.map(Number) : null });
    }
    // los grupos condicionales (ej.: endulzante según la bebida del combo) van después
    for (const gs of Object.values(state.opts)) gs.sort((a, b) => (a.only_if ? 1 : 0) - (b.only_if ? 1 : 0) || (a.sort || 0) - (b.sort || 0));
    if (cats.error) throw cats.error;
    if (prods.error) throw prods.error;
    // Promos por día: un producto con días marcados solo aparece esos días (hora de Guayaquil)
    // Categorías "Solo WhatsApp" (ej.: mini latas para clientes cercanos): existen en cocina y en pedidos de WhatsApp, nunca en la tienda
    const waOnly = new Set(cats.data.filter((c) => /^solo whatsapp/i.test(c.name)).map((c) => c.id));
    state.cfg = cfg; state.products = prods.data.filter((p) => forToday(p) && !waOnly.has(p.category_id));
    // Las categorías sin productos activos no se muestran (vuelven solas al cargarles productos)
    state.cats = cats.data.filter((c) => state.products.some((p) => p.category_id === c.id));
  } catch (e) {
    $("#menu").innerHTML = `<p class="err">No pudimos cargar el menú. ${esc(e.message)}</p>`;
    return;
  }
  const c = state.cfg;
  renderStatus(c);
  const wa = waLink(c.whatsapp, S("wa_msg", "Hola The Bakery Side, tengo una consulta 🙂"));
  if (wa) { $("#waFab").href = wa; $("#waFab").hidden = false; $("#waTop").href = wa; $("#waTop").hidden = false; }
  // pasos de la portada: costo mínimo de envío y desde cuándo se entrega
  if (c.fee?.base != null) $("#stFee").textContent = `desde $${Number(c.fee.base).toFixed(2).replace(".", ",")}`;
  // franja de envío gratis (sale de Master → Ajustes; si el monto es 0, no se muestra)
  const fsc = c.free_ship || {};
  if (fsc.min > 0) {
    const m0 = (n) => Number.isInteger(Number(n)) ? `$${Number(n)}` : moneyEs(n);
    $("#shipStripTxt").textContent = `en pedidos desde ${m0(fsc.min)}`;
    // Propuesta 14 dic: el envío gratis ya no se anuncia en la portada; el paso 2 dice «desde $2» y el gratis se ve en la bota
  }
  try { state.signedIn = Boolean(await currentUser()); } catch {}
  // cuenta del equipo (admin o master): este navegador queda como de prueba para el embudo
  if (state.signedIn) try { const u = await currentUser(); const { data: pr } = await sb.from("profiles").select("role,is_master").eq("user_id", u.id).maybeSingle(); if (pr && (pr.is_master || pr.role !== "cliente")) markTest(); } catch {}
  $("#demandBar").hidden = !c.next_day_only; // aviso de alta demanda
  renderWelcomeBar();
  mountSocial(c.whatsapp);
  try { JSON.parse(localStorage.getItem(CART_KEY) || "[]").forEach(([k, q]) => { k = String(k); if (state.products.some((p) => p.id === keyId(k)) && validKey(k)) state.cart.set(k, q); }); } catch {}
  await loadLaunch();
  renderCats(); renderMenu(); renderCart(); renderBFBar(); renderBFPortada(); setBfTop();
  milRefresh();
  // estrellas de cada producto (llegan después para no frenar el menú)
  Promise.all([loadRatings(), sb.rpc("review_snippets").then((r) => r.data || [], () => [])]).then(([r, sn]) => {
    state.ratings = r; state.snips = new Map(sn.map((x) => [x.product_id, x]));
    renderMenu(); // la franja de reseñas de arriba se quitó el 29 nov (ruido visual)
  });
  await refreshAccount();
  loadRepeat();
  if (new URLSearchParams(location.search).get("regalo") === "1") {
    try { sessionStorage.setItem("tbs_regalo", "1"); } catch {}
    history.replaceState(null, "", "/");
    toast(S("gift_toast", "🎁 Elige el regalo: al pagar ya estará marcado para enviarlo con tu tarjeta."));
  }
  if (new URLSearchParams(location.search).get("carrito") === "1") { history.replaceState(null, "", "/"); if (state.cart.size) openCart(); }
  if (new URLSearchParams(location.search).get("checkout") === "1" && state.cart.size) {
    history.replaceState(null, "", "/"); openCheckout();
  }
}

// Horario: aviso amable cuando no estamos abiertos
const WEEKDAY = (d) => new Date(d + "T12:00:00-05:00").toLocaleDateString("es-EC", { weekday: "long", timeZone: "America/Guayaquil" });
function whenLabel(n) { return !n ? null : n.in_days === 0 ? "hoy" : n.in_days === 1 ? "mañana" : `el ${WEEKDAY(n.day)}`; }
const hTxt = (t) => String(t || "").slice(0, 5).replace(/^0/, "").replace(":", "h"); // "09:00" → "9h00"
function renderStatus(c) {
  const n = c.next_open, today = c.days?.[0];
  const nextTxt = !n ? "pronto" : n.in_days <= 1 ? hTxt(n.time) : whenLabel(n);
  // Todo el estado de la tienda vive en la etiqueta de arriba (ya no hay barra de "descansando")
  // Si hoy hay pausa y todavía no llega, "hasta" es el inicio de la pausa
  const nowHM = new Date(Date.now() - 5 * 3600000).toISOString().slice(11, 16);
  const until = c.break_from && nowHM < c.break_from ? c.break_from : c.close_time;
  $("#openTxt").innerHTML = c.open_now ? S("open_now", `Abierto<span class="long"> · hasta ${hTxt(until)}</span>`, { until: hTxt(until) })
    : !c.store_open || today?.closed ? S("closed_today", "Hoy descansamos")
    : S("closed_next", `Descansando<span class="long"> · abrimos ${nextTxt}</span>`, { next: nextTxt });
  $("#openPill").classList.toggle("closed", !c.open_now);
  $("#openPill").classList.toggle("off", !c.open_now && (!c.store_open || !!today?.closed));
  $("#hoursTxt").textContent = c.open_now || today?.open
    ? (c.break_from ? `hoy de ${c.open_time} a ${c.break_from} y de ${c.break_to} a ${c.close_time}` : `hoy de ${c.open_time} a ${c.close_time}`)
    : "según el día";
}
// wa.me necesita el número internacional sin signos (0991234567 → 593991234567)
function waLink(num, text) {
  let d = String(num || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = "593" + d.slice(1);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

async function refreshAccount() {
  try { state.acct = (await currentUser()) ? await loadAccount() : null; } catch { state.acct = null; }
  const b = $("#acctBtn");
  const first = (state.acct?.customer?.full_name || "").split(" ")[0];
  $("#acctTxt").textContent = first ? `Hola, ${first}` : "Mi cuenta";
  b.title = state.acct ? `Tu cuenta: ${state.acct.stamps} de 8 sellos` : "Entra a tu cuenta";
  // sellos siempre a la vista junto a «Mi cuenta» (🎁 si ya tiene un postre sorpresa)
  const chip = $("#acctStamps");
  if (chip) { chip.hidden = !state.acct; if (state.acct) chip.textContent = `${state.acct.rewards_available ? "🎁 " : ""}${Math.min(8, state.acct.stamps)}/8`; }
  // ¿Le toca el primer envío gratis? (cuenta sin pedidos pagados, misma regla que el servidor)
  state.signedIn = Boolean(state.acct); state.firstOrder = false;
  state.club = Boolean(state.acct?.customer?.marketing_opt_in); // Club Bakers: aceptó recibir sabores nuevos y promos
  if (state.acct && Number(state.cfg?.free_ship?.welcome_min) > 0) {
    try {
      const u = await currentUser();
      const { count, error } = await sb.from("orders").select("id", { count: "exact", head: true })
        .eq("user_id", u.id).in("payment_status", ["pagado", "en_revision"]);
      state.firstOrder = !error && (count ?? 0) === 0;
    } catch {}
  }
  renderWelcomeBar(); renderCart();
  // Volvió de crear la cuenta desde la barra (ingreso por redirección)
  let fromBar = false;
  try { fromBar = sessionStorage.getItem(WBAR_KEY) === "1"; if (state.acct) sessionStorage.removeItem(WBAR_KEY); } catch {}
  if (!$("#checkout").hidden) { renderAcctBox(); renderPerks(); renderClubBox(); renderSummary(); }
  if (fromBar && state.acct && !state.club) { try { await markClub(); } catch {} }
  if (fromBar && state.acct) welcomeToast();
  if (state.loc && !$("#checkout").hidden) requestQuote(); // con cuenta puede tocarle el primer envío gratis
}

// ---------- barra de primer envío gratis ----------
const WBAR_KEY = "tbs_wbar";
const wMin = () => { const n = Number(state.cfg?.free_ship?.welcome_min || 0); return Number.isInteger(n) ? `$${n}` : moneyEs(n); };
function renderWelcomeBar() {
  const bar = $("#welcomeBar"); if (!bar) return;
  const on = Number(state.cfg?.free_ship?.welcome_min) > 0;
  const guest = on && !state.signedIn, first = on && state.signedIn && state.firstOrder;
  const member = first && state.club, invite = first && !state.club;
  bar.hidden = !(guest || first);
  bar.classList.toggle("member", member);
  $("#welcomeTxt").textContent = member ? S("welcome_member", "Tu primer envío es GRATIS") : S("welcome_guest", "Primer envío GRATIS");
  $("#welcomeBtn").textContent = "Unirme al Club";
  $("#welcomeBtn").hidden = !(guest || invite);
}
function welcomeToast() {
  const n = Number(state.acct?.claimed_stamps || 0);
  const msg = state.firstOrder && state.club ? S("welcome_toast_first", `¡Listo, baker! Tu primer envío es gratis en pedidos desde ${wMin()} 🎁`, { min: wMin() }) : S("welcome_toast", "¡Listo, baker! Ya entraste a tu cuenta.");
  setTimeout(() => toast(msg, 6000), n > 0 ? 5600 : 300);
}
function openWelcome() {
  const box = $("#welcomeModal"), fs = state.cfg?.free_ship || {};
  $("#wmMin").textContent = wMin();
  const wOn = Number(fs.welcome_min) > 0; $("#wmShip").hidden = !wOn;
  const wkm = fs.welcome_max_km ?? fs.max_km;
  $("#wmNote").textContent = (wOn && wkm > 0 ? `El envío gratis cubre hasta ${String(wkm).replace(".", ",")} km; más lejos pagas solo la diferencia. ` : "") + "Puedes salir del club cuando quieras desde Mi cuenta.";
  box.hidden = false;
  if (state.signedIn) { // ya tiene cuenta: solo falta unirse
    $("#wmGo").innerHTML = `<button class="btn primary" type="button" id="wmJoin">Unirme al Club Bakers</button>`;
    $("#wmJoin").onclick = async () => { if (await joinClub()) box.hidden = true; };
    return;
  }
  $("#wmGo").innerHTML = googleButton("filled_black");
  try { localStorage.setItem(CART_KEY, JSON.stringify([...state.cart])); sessionStorage.setItem(WBAR_KEY, "1"); } catch {}
  mountGoogle(box, async () => {
    box.hidden = true;
    try { sessionStorage.removeItem(WBAR_KEY); } catch {}
    await refreshAccount(); // crea la cuenta (si es nueva) antes de guardar el permiso
    await markClub(); // entró desde la invitación al club
    welcomeToast();
  }, (e) => toast(e.message));
}
// Guarda el permiso del Club Bakers (la cuenta ya debe existir) y recalcula barra, carrito y envío
async function markClub() {
  if (!state.acct) return false;
  const { error } = await sb.rpc("set_marketing", { p_opt: true });
  if (error) return false;
  state.club = true;
  if (state.acct.customer) { state.acct.customer.marketing_opt_in = true; state.acct.customer.marketing_opt_in_at = new Date().toISOString(); }
  renderWelcomeBar(); renderCart();
  if (!$("#checkout").hidden) { renderClubBox(); renderSummary(); if (state.loc) requestQuote(); }
  return true;
}
// Unirse al Club Bakers (cuenta ya creada)
async function joinClub() {
  if (!(await markClub())) { toast("No se pudo completar. Intenta otra vez."); return false; }
  toast(state.firstOrder ? "¡Bienvenido al Club Bakers! Tu primer envío es GRATIS 🎁" : "¡Bienvenido al Club Bakers! 🤎", 6000);
  return true;
}
function closeWelcome() { $("#welcomeModal").hidden = true; try { sessionStorage.removeItem(WBAR_KEY); } catch {} }
$("#welcomeBtn").onclick = openWelcome;
$("#welcomeModal").querySelector(".wm-close").onclick = closeWelcome;
$("#welcomeModal").addEventListener("click", (e) => { if (e.target.id === "welcomeModal") closeWelcome(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#welcomeModal").hidden) closeWelcome(); });

// ---------- menú ----------
// Las categorías quedan fijas arriba al bajar; tocar una lleva a su sección y la activa se marca sola
function renderCats() {
  const cy = !bfOn() && cyberOn() && CYBER.left != null;
  const bf = bfOn() || cy;
  const fav = false; // Propuesta 14 dic: sin «Favoritos» en el menú (repetía latas); van en «Las más pedidas»
  $("#cats").innerHTML = (bfOn() ? `<button type="button" class="cat-bf" aria-pressed="true" data-cat="bf">🔥 ${isL() ? "Lanzamiento" : "Black Friday"}</button>` : cy ? `<button type="button" class="cat-bf" aria-pressed="true" data-cat="cy">🔥 Cyber Monday</button>` : "")
    + (fav ? `<button type="button" aria-pressed="${!bf}" data-cat="fav">★ Favoritos</button>` : "")
    + state.cats.map((c, i) => { const d = isComboCat(c) ? comboDeal(c.id) : 0; if (isComboCat(c) && !bfOn()) return `<button type="button" aria-pressed="false" data-cat="gifts" class="cat-gifts">🎁 Combos</button>`; return `<button type="button" aria-pressed="${!bf && !fav && i === 0}" data-cat="${c.id}">${esc(c.name)}${d ? ` <span class="cat-off">−${d} %</span>` : ""}</button>`; }).join("");
}
const stickyTop = () => $(".topbar").offsetHeight + $("#cats").offsetHeight + 8;
$("#cats").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cat]"); if (!b) return;
  if (b.dataset.cat === "bf") return bfScroll();
  const sec = document.getElementById(`cat-${b.dataset.cat}`); if (!sec) return;
  spyLock = Date.now() + 700; setActiveCat(b.dataset.cat);
  scrollTo({ top: sec.getBoundingClientRect().top + scrollY - stickyTop(), behavior: "smooth" });
});
let spyLock = 0;
const setHdr = () => document.documentElement.style.setProperty("--hdr", `${$(".topbar").offsetHeight}px`);
setHdr(); addEventListener("resize", setHdr);
function setActiveCat(id) {
  $$("#cats [data-cat]").forEach((b) => {
    const on = b.dataset.cat === String(id);
    if (on && b.getAttribute("aria-pressed") !== "true") b.scrollIntoView({ inline: "center", block: "nearest" });
    b.setAttribute("aria-pressed", on);
  });
}
let spyRaf = 0;
addEventListener("scroll", () => {
  if (spyRaf || Date.now() < spyLock) return;
  spyRaf = requestAnimationFrame(() => {
    spyRaf = 0;
    const line = stickyTop() + 4;
    let cur = null;
    for (const h of $$("#menu .cat-title")) { if (h.getBoundingClientRect().top <= line) cur = h.id.slice(4); }
    setActiveCat(cur ?? (bfOn() ? "bf" : state.cats[0]?.id));
  });
}, { passive: true });


// Porciones recomendadas (dulces enteros): van como etiqueta aparte, no en la descripción
const servChip = (p) => (p.servings ? `<span class="serv"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="9" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 19c.8-3 3.2-4.6 6-4.6s5.2 1.6 6 4.6M15 14.6c2.6-.3 4.9 1 5.8 3.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>${esc(p.servings)}</span>` : "");
// Promos por día de la semana (0 = domingo … 6 = sábado). Vacío = todos los días
const DAY_PLURAL = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];
const dowToday = () => new Date(todayLocal() + "T12:00:00Z").getUTCDay();
const promoDays = (p) => (Array.isArray(p.promo_days) ? [...new Set(p.promo_days.map(Number))] : []);
function forToday(p) { const d = promoDays(p); return !d.length || d.includes(dowToday()); }
function daysText(p) {
  const n = promoDays(p).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_PLURAL[d]);
  return n.length > 1 ? n.slice(0, -1).join(", ") + " y " + n.at(-1) : n[0];
}
const promoTag = (p) => (promoDays(p).length && promoDays(p).length < 7 ? `<span class="tag">Solo los ${daysText(p)}</span>` : "");
// Stock del día: null = sin límite, 0 = agotado hoy, N = quedan N hoy
function leftToday(p) {
  const today = todayLocal();
  if (p.block_note) return 0; // visible pero no se puede pedir (ej.: ley seca)
  if (p.sold_out_day === today) return 0;
  if (p.stock_day === today && p.stock_left != null) return p.stock_left;
  return null;
}
// Tarjeta de producto: el botón para agregar va sobre la foto, como en las apps de delivery
const PLUS = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
const MINUS = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
const TRASH = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
let expanded = null, expTimer = 0;
function photoCtrl(p, q, left, opts) {
  if (left === 0 && !q) return `<div class="pctrl"><span class="sold">${p.block_note ? "No disponible" : "Agotado hoy"}</span></div>`;
  const full = left != null && q >= left;
  if (opts && !q) return `<div class="pctrl"><button type="button" class="pc-plus" data-a="pick" data-id="${p.id}" aria-label="Agregar ${esc(p.name)}"${full ? " disabled" : ""}>${PLUS}</button></div>`;
  if (!q) return `<div class="pctrl"><button type="button" class="pc-plus" data-a="+" data-id="${p.id}" aria-label="Agregar ${esc(p.name)}"${full ? " disabled" : ""}>${PLUS}</button></div>`;
  if (expanded !== p.id) return `<div class="pctrl"><button type="button" class="pc-count" data-a="expand" data-id="${p.id}" aria-label="${q} en tu pedido. Cambiar cantidad">${q}</button></div>`;
  return `<div class="pctrl"><div class="pc-step"><button type="button" data-a="-" data-id="${p.id}" aria-label="${q === 1 ? "Quitar" : "Quitar uno"}">${q === 1 ? TRASH : MINUS}</button><b>${q}</b><button type="button" data-a="${opts ? "pick" : "+"}" data-id="${p.id}" aria-label="Agregar uno"${full ? " disabled" : ""}>${PLUS}</button></div></div>`;
}
// Descripción: texto entre **dobles asteriscos** sale en negrita
const descHtml = (d) => esc(d || "").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
// Mini íconos de alérgenos; al tocarlos se dice qué contiene
function algRow(p) {
  const list = ALLERGENS.filter(([k]) => (p.allergens || []).includes(k));
  if (!list.length) return "";
  const names = list.map(([, , n]) => n).join(", ");
  return `<button type="button" class="algs" data-a="alg" data-id="${p.id}" aria-label="Contiene: ${names}" title="Contiene: ${names}">${list.map(([k, i]) => `<span class="alg alg-${k}" aria-hidden="true">${i}</span>`).join("")}</button>`;
}
// Estrellas (solo reseñas comprobadas); al tocarlas se despliegan las reseñas debajo
function rateRow(p) {
  const r = state.ratings?.get(p.id);
  if (r?.n) return `<button type="button" class="rate" data-a="reviews" data-id="${p.id}" aria-expanded="false"><b>★ ${Number(r.avg_rating).toFixed(1).replace(".", ",")}</b><span>(${r.n})</span> <u>Ver reseñas</u></button>`;
  // Sin reseñas todavía: no mostramos nada (un "sé el primero" en todo el menú resta confianza)
  if (!r?.total) return "";
  return `<button type="button" class="rate empty" data-a="reviews" data-id="${p.id}" aria-expanded="false">☆ <u>Ver reseñas</u></button>`;
}
// ---------- Favoritos y "Más pedida" (30 días de ventas web y WhatsApp; prueba desde el 29 nov) ----------
const sold = (p) => state.rank?.get(p.id) || 0;
// "a, b y c"
const listY = (xs) => xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : xs.join("");
const isCans = (p) => /^cans?$/i.test(state.cats?.find((c) => c.id === p.category_id)?.name || "");
// Combos: sin cinta de % en la foto (solo precio tachado); el descuento va general en la pestaña y en el título
const isComboCat = (c) => /^combos/i.test(c?.name || "");
const isCombo = (p) => isComboCat(state.cats?.find((c) => c.id === p.category_id));
const comboDeal = (catId) => Math.max(0, ...state.products.filter((p) => p.category_id === catId).map((p) => offPct(p)));
// Favoritos: las 4 latas más vendidas que hoy se pueden pedir (sin dulces por encargo)
// Envío gratis: productos que solos llegan al mínimo (hasta 5 km). Chocobombs x12 ya lo trae en su foto.
const shipTagHtml = `<span class="ship-tag" title="Este producto solo ya llega con envío gratis"><i class="st-hole" aria-hidden="true"></i><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 16h15a3 3 0 0 0 3-3M6 16v-5h9l2 5M8 11V8h5v3"/></svg><span>Envío<b>gratis</b></span></span>`;
const freeShipTag = (p) => { const m = Number(state.cfg?.free_ship?.min) || 0; return m > 0 && Number(p.price) >= m && p.id !== 62 && !/x12/i.test(p.name); };
const favs = () => state.products.filter((p) => isCans(p) && sold(p) > 0 && leftToday(p) !== 0 && !p.block_note).sort((a, b) => sold(b) - sold(a)).slice(0, 4);
// "Más pedida": las 2 latas que más se venden
// «★ Más pedida»: las 3 latas más vendidas de verdad (Boris, 14 dic)
const topTwo = () => new Set(state.products.filter((p) => isCans(p) && sold(p) > 0).sort((a, b) => sold(b) - sold(a)).slice(0, 3).map((p) => p.id));
// «✨ ¡Nuevo!»: un mes desde que se lanza (products.nuevo_hasta; la base la pone sola a 30 días al crear un producto)
const hoyGye = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
const isNuevo = (p) => p.id === lnPid() || (!!p.nuevo_hasta && hoyGye() <= String(p.nuevo_hasta).slice(0, 10));
// Reseña destacada en la tarjeta: se lee sin tocar nada
function snipRow(p) {
  const x = state.snips?.get(p.id); if (!x) return "";
  return `<p class="rv-snip">“${esc(x.comment.trim())}” <span>— ${esc(String(x.author || "Cliente").split(" ")[0])}</span></p>`;
}
// Franja de confianza arriba: promedio y total de reseñas de compras comprobadas
function renderProof() {
  const el = $("#proofStrip"); if (!el || !state.ratings) return;
  let n = 0, sum = 0; for (const r of state.ratings.values()) { n += r.n || 0; sum += (Number(r.avg_rating) || 0) * (r.n || 0); }
  if (n < 5) return;
  el.innerHTML = `<b>★ ${(sum / n).toFixed(1).replace(".", ",")}</b> de ${n} reseñas de clientes`;
  el.hidden = false;
}
// Reseñas en el celular: hoja que sube desde abajo, a todo el ancho
function openReviewsSheet(p) {
  const r = state.ratings?.get(p.id);
  const was = wasPrice(p);
  const sh = document.createElement("div"); sh.className = "rv-sheet"; sh.setAttribute("role", "dialog"); sh.setAttribute("aria-label", `Reseñas de ${p.name}`);
  sh.innerHTML = `<div class="rv-sheet-in rvs">
      <span class="rvs-grab" aria-hidden="true"></span>
      <button type="button" class="rvs-x" data-close aria-label="Cerrar">✕</button>
      ${p.image_url ? `<div class="rvs-ph"><img src="${esc(media(p.image_url))}" alt="${esc(p.name)}"></div>` : ""}
      <div class="rvs-info"><h3>${esc(p.name)}</h3>
        <p class="rvs-price">${was ? `<s>${money(was)}</s> ` : ""}<b>${money(p.price)}</b></p>
        ${p.description ? `<p class="rvs-desc">${descHtml(p.description)}</p>` : ""}</div>
      <div class="rvs-sum">${r?.n ? `<b>${Number(r.avg_rating).toFixed(1).replace(".", ",")}</b><div>${stars(Number(r.avg_rating))}<span>${r.n} ${r.n === 1 ? "reseña comprobada" : "reseñas comprobadas"}</span></div>` : `<div><span>Reseñas</span></div>`}</div>
      <div class="rv rvs-list"></div>
      <div class="rvs-foot"><button type="button" class="btn primary block" data-add>Agregar · ${money(p.price)}</button></div>
    </div>`;
  const close = () => { sh.remove(); document.documentElement.classList.remove("noscroll"); };
  sh.onclick = (e) => {
    if (e.target === sh || e.target.closest("[data-close]")) return close();
    if (e.target.closest("[data-add]")) { close(); if (groupsOf(p.id).length) openPicker(p); else { changeQty(String(p.id), 1); toast(`Agregamos ${p.name}`); } }
  };
  document.body.appendChild(sh); document.documentElement.classList.add("noscroll");
  reviewsPanel(sh.querySelector(".rv"), p, true);
}
function itemCard(p) {
  const q = qtyOf(p.id), left = leftToday(p), opts = groupsOf(p.id).length > 0;
  const img = p.image_url ? `<img src="${esc(media(p.image_url))}" alt="${esc(p.name)}" loading="lazy">` : `<span class="can" aria-hidden="true">${esc(p.name.split(" ").map((w) => w[0]).join("").slice(0, 2))}</span>`;
  const lead = p.lead_hours ? `<span class="tag">${p.lead_hours < 24 ? "¡Agenda para mañana!" : `Pedir con ${p.lead_hours} h de anticipación`}</span>` : "";
  const stock = p.block_note ? `<span class="tag">${esc(p.block_note)}</span>` : left === 0 ? `<span class="tag">Agotado por hoy · vuelve mañana</span>` : left != null ? `<span class="tag">Quedan ${left} hoy</span>` : "";
  const hint = opts ? `<span class="optnote">Eliges ${listY([...new Set(groupsOf(p.id).map((g) => (pickN(g) ? `tus ${g.name.toLowerCase()}` : g.name.toLowerCase())))])} al agregar</span>` : "";
  const shipRib = freeShipTag(p) ? shipTagHtml : "";
  return `<article class="item${p.seasonal || p.theme ? " seasonal" : ""}${p.theme ? ` theme-${esc(p.theme)}` : ""}${left === 0 ? " soldout" : ""}${q ? " incart-on" : ""}" data-pid="${p.id}"><div class="ph">${img}${wasPrice(p) && !isCombo(p) ? `<span class="cy-rib">−${offPct(p)}%</span>` : ""}${photoCtrl(p, q, left, opts)}</div><div class="body">${isNuevo(p) ? `<span class="hot-tag">✨ ¡Nuevo!</span>` : ""}${topTwo().has(p.id) ? `<span class="hot-tag">★ Más pedida</span>` : ""}<h3>${esc(p.name)}</h3>${servChip(p)}<p>${descHtml(p.description)}</p>${rateRow(p)}${hint}${lead}${promoTag(p)}${stock}<div class="foot"><span class="price">${wasPrice(p) ? `<s class="muted">${money(wasPrice(p))}</s> <b class="deal-price">${money(p.price)}</b>` : money(p.price)}</span>${shipRib}${algRow(p)}</div></div></article>`;
}
// Orden del menú: dulces enteros de mayor a menor precio; el resto en orden alfabético (x2, x6, x12 en orden)
const byName = (a, b) => a.name.localeCompare(b.name, "es", { numeric: true, sensitivity: "base" });
const baseOrder = (c) => (/dulces enteros/i.test(c.name) ? (a, b) => Number(b.price) - Number(a.price) || byName(a, b) : byName);
// Los de temporada (navideños) van primero, en el orden de Master → Menú
// Combos: siempre por precio, de mayor a menor (también los navideños)
const byPriceDesc = (a, b) => Number(b.price) - Number(a.price) || byName(a, b);
const bySales = (a, b) => sold(b) - sold(a) || byName(a, b);
const lnFirst = (f) => (a, b) => (b.id === lnPid() ? 1 : 0) - (a.id === lnPid() ? 1 : 0) || f(a, b);
const pinFirst = (a, b) => ((a.sort ?? 0) < 0 ? (a.sort ?? 0) : 0) - ((b.sort ?? 0) < 0 ? (b.sort ?? 0) : 0);
// Cans (14 dic): las tres navideñas juntas y primero (Tres Leches de Rompope a la cabeza), luego las nuevas (la más reciente primero) y el resto por ventas
const xmasRank = (p) => (p.seasonal ? (/tres leches/i.test(p.name) ? 0 : 1) : 2);
const cansOrder = (a, b) => xmasRank(a) - xmasRank(b) || (isNuevo(b) ? 1 : 0) - (isNuevo(a) ? 1 : 0) || (isNuevo(a) && isNuevo(b) ? String(b.nuevo_hasta || "").localeCompare(String(a.nuevo_hasta || "")) : 0) || bySales(a, b);
const menuOrder = (c) => /^combos/i.test(c.name) ? (a, b) => pinFirst(a, b) || byPriceDesc(a, b) : /^cans?$/i.test(c.name) ? cansOrder : (a, b) => (b.seasonal ? 1 : 0) - (a.seasonal ? 1 : 0) || (a.seasonal && b.seasonal ? (a.sort ?? 0) - (b.sort ?? 0) : baseOrder(c)(a, b));
// ---------- Black Friday (viernes 27 nov 2026, hora de Guayaquil) ----------
// La lata nueva sale en grande arriba del menú, con contador hasta la medianoche y las latas que quedan.
// Viernes 27: 50 latas. Sábado 28: "segunda oportunidad" con 10 latas. Se apaga sola el domingo 00:00.
// El precio y el tope salen de la base (producto 63).
// Cyber Monday (lun 30 nov): −10 % en todas las latas, solo en la web. La base tiene el precio rebajado; aquí va el de antes para tacharlo.
const CYBER = { start: Date.parse("2026-11-30T00:00:00-05:00"), end: Date.parse("2026-12-01T00:00:00-05:00"), cat: 1,
  was: { 63: 4.25, 52: 4.5, 54: 4.5, 53: 4.5, 2: 4.25, 1: 4, 3: 4, 31: 4.25 } };
CYBER.left = null; // latas con descuento que quedan (tope real en la base: promo_live)
const cyberOn = () => Date.now() >= CYBER.start && Date.now() < CYBER.end;
async function cyberRefresh() {
  if (!cyberOn() || document.hidden || !state.products.length) return;
  const { data } = await sb.from("promo_live").select("left_n").eq("key", "cyber").maybeSingle();
  if (!data) return;
  const before = CYBER.left; CYBER.left = data.left_n;
  if (before == null || before === CYBER.left) { if (before == null) { renderCats(); renderMenu(); renderCyPortada(); } return; }
  if (CYBER.left < before) toast(CYBER.left === 0 ? "🔥 ¡Se acabaron las latitas con −10 %!" : `🔥 ¡Alguien acaba de llevarse latitas con −10 %! Quedan ${CYBER.left}`, 3500);
  if (CYBER.left === 0 || before === 0) { const { data: ps } = await sb.from("products").select("id,price").in("id", Object.keys(CYBER.was).map(Number)); for (const x of ps || []) { const p = state.products.find((q) => q.id === x.id); if (p) p.price = x.price; } renderCart(); }
  renderBFBar(); renderMenu(); renderCyPortada();
}
setInterval(cyberRefresh, 15000);
document.addEventListener("visibilitychange", cyberRefresh);
setTimeout(cyberRefresh, 1500);
const cyberWas = (p) => (cyberOn() && CYBER.was[p.id] && Number(p.price) < CYBER.was[p.id] ? CYBER.was[p.id] : null);
// Descuento normal (Master → Menú → "Antes $"): precio de antes tachado y cinta con el %
const wasPrice = (p) => cyberWas(p) || (Number(p.price_before) > Number(p.price) ? Number(p.price_before) : null);
const offPct = (p) => { const w = wasPrice(p); return w ? Math.round((1 - Number(p.price) / w) * 100) : 0; };
const BF = { pid: 63, start: Date.parse("2026-11-27T00:00:00-05:00"), sat: Date.parse("2026-11-28T00:00:00-05:00"), end: Date.parse("2026-11-29T00:00:00-05:00"), was: 4.25, mode: "bf", cap: 10 };
// ---------- Lanzamiento de una lata nueva (tabla launches; 1.º: Cracked Franuí, dic 2026) ----------
// Usa la misma franja y tarjeta grande del Black Friday: las primeras N latas a precio de lanzamiento, sin reloj.
// La base cuenta las vendidas; al llegar a N cambia sola al precio normal y la franja queda 7 días como «Nuevo».
const LN = { d: null };
const isL = () => BF.mode === "launch";
const lnPid = () => LN.d?.product_id;
async function loadLaunch() {
  try {
    const { data } = await sb.from("launches").select("*").not("start_at", "is", null).order("start_at", { ascending: false }).limit(1);
    LN.d = data?.[0] || null;
  } catch { LN.d = null; }
  const d = LN.d;
  if (d && Date.parse(d.start_at) <= Date.now() && !d.promo_ended_at) {
    Object.assign(BF, { mode: "launch", pid: d.product_id, start: Date.parse(d.start_at), sat: Infinity, end: Infinity, was: Number(d.regular_price), cap: Number(d.promo_qty) || 10 });
  }
}
// Después de las N latas: la franja sigue unos días como «Nuevo» (precio normal)
const lnNuevo = () => { const d = LN.d, p = d && state.products.find((x) => x.id === d.product_id); return Boolean(p && !bfOn() && Date.parse(d.start_at) <= Date.now() && Date.now() < Date.parse(d.nuevo_until || d.start_at) + (d.nuevo_until ? 0 : 7 * 864e5)) ? p : null; };
// Foto o video (si el lanzamiento trae video, se reproduce solo y en silencio)
function lnMedia(p, alt, pri) {
  const v = LN.d?.product_id === p.id && LN.d?.video_url;
  if (v) return `<video src="${esc(media(v))}" ${p.image_url ? `poster="${esc(media(p.image_url))}"` : ""} autoplay muted loop playsinline preload="metadata" aria-label="${esc(alt)}"></video>`;
  return p.image_url ? `<img src="${esc(media(p.image_url))}" alt="${esc(alt)}"${pri ? ' fetchpriority="high"' : ""}>` : "";
}
const bfQ = new URLSearchParams(location.search).get("bf");
if (bfQ === "1" || bfQ === "sab") { BF.start = 0; BF.end = Math.max(BF.end, Date.now() + 9 * 3600000); if (bfQ === "sab") BF.sat = 0; } // vista previa (?bf=sab: la del sábado)
const bfSat = () => Date.now() >= BF.sat; // segunda oportunidad
Object.defineProperty(BF, "total", { get: () => (isL() ? BF.cap : bfSat() ? 10 : 50) });
const bfDayEnd = () => (bfSat() ? BF.end : BF.sat);
const bfProduct = () => state.products.find((p) => p.id === BF.pid);
const bfOn = () => Date.now() >= BF.start && Date.now() < BF.end && Boolean(bfProduct()) && (!isL() || Number(bfProduct().price) < BF.was);
const two = (n) => String(n).padStart(2, "0");
function bfClock() {
  const ms = Math.max(0, (bfQ ? BF.end : bfDayEnd()) - Date.now()), t = Math.floor(ms / 1000);
  return { h: two(Math.floor(t / 3600)), m: two(Math.floor((t % 3600) / 60)), s: two(t % 60) };
}
// Lo que muestra el contador de latas: arranca en 50 y baja una por una hasta lo que queda de verdad
let bfShown = null, bfAnim = 0;
function bfStockHtml(n) {
  const sold = Math.max(0, BF.total - n), pct = Math.round((sold / BF.total) * 100);
  const big = n === 0 ? `<b class="bf-big">Agotadas</b>` : `<b class="bf-big">Quedan <span class="bf-n tabnum">${n}</span></b>`;
  const sub = isL()
    ? (n === 0 ? `¡Se fueron las ${BF.total}! Gracias, bakers 🤎` : n <= 3 ? `¡Últimas a este precio! Después vuelve a ${moneyEs(BF.was)}` : sold ? `Ya se llevaron ${sold} · después vuelve a ${moneyEs(BF.was)}` : `Solo las primeras ${BF.total} a este precio`)
    : n === 0 ? `Se vendieron las ${BF.total}. ¡Gracias, bakers!` : n <= 10 ? `¡Últimas latas! Cuando se acaban, se acabó` : sold ? `Ya se llevaron ${sold} · cuando se acaban, se acabó` : `Cuando se acaban, se acabó`;
  return `<div class="bf-stock-top"><span class="bf-limit">⚠️ Stock limitado</span>${big}</div><div class="bf-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${BF.total}" aria-valuenow="${sold}" aria-label="Latas vendidas"><span style="width:${Math.max(pct, 4)}%"></span></div><p>${sub}</p>`;
}
function bfTick(target) {
  clearTimeout(bfAnim);
  if (bfShown == null) bfShown = BF.total;
  const el = document.querySelector("#menu [data-bf] .bf-stock");
  if (!el || bfShown <= target) { bfShown = target; if (el) { el.innerHTML = bfStockHtml(target); el.classList.toggle("low", target <= 10); } return; }
  const gap = bfShown - target, wait = Math.max(70, Math.min(650, 3200 / gap)); // muchas vendidas: baja más rápido
  bfShown -= 1;
  el.innerHTML = bfStockHtml(bfShown); el.classList.toggle("low", bfShown <= 10);
  el.classList.remove("tick"); void el.offsetWidth; el.classList.add("tick");
  bfAnim = setTimeout(() => bfTick(target), wait);
}
function bfLive() {
  const p = bfProduct(), q = qtyOf(BF.pid), left = leftToday(p) ?? BF.total;
  const shown = bfShown ?? BF.total;
  const ctrl = left === 0 && !q
    ? `<button type="button" class="bf-cta" disabled>Agotadas por hoy</button>`
    : !q
      ? `<button type="button" class="bf-cta" data-a="+" data-id="${BF.pid}">Agregar al pedido<span>${moneyEs(p.price)}</span></button>`
      : `<div class="bf-step"><button type="button" data-a="-" data-id="${BF.pid}" aria-label="${q === 1 ? "Quitar" : "Quitar una"}">${q === 1 ? TRASH : MINUS}</button><b class="tabnum">${q}</b><button type="button" data-a="+" data-id="${BF.pid}" aria-label="Agregar una"${q >= left ? " disabled" : ""}>${PLUS}</button></div><button type="button" class="bf-go" data-a="bfcart" data-id="${BF.pid}">Ver mi pedido →</button>`;
  return `<div class="bf-stock${shown <= 10 ? " low" : ""}">${bfStockHtml(shown)}</div>
    <div class="bf-ctrl">${ctrl}</div>`;
}
function bfSection() {
  const p = bfProduct(), c = bfClock();
  const img = isL() ? lnMedia(p, `${p.name} en lata`, true) : p.image_url ? `<img src="${esc(media(p.image_url))}" alt="${esc(p.name)} en lata, Black Friday" fetchpriority="high">` : "";
  const off = Math.round((1 - Number(p.price) / BF.was) * 100);
  return `<h3 class="cat-title bf-title" id="cat-bf">${isL() ? `Lanzamiento <span class="bf-pill">Solo ${BF.total} latas</span>` : `Black Friday <span class="bf-pill">Solo hoy</span>`}</h3>
  <article class="bf-hero${leftToday(p) === 0 ? " soldout" : ""}" data-pid="${p.id}" data-bf>
    <div class="bf-ph"><span class="bf-new">¡Nuevo!</span><span class="bf-off">-${off}%</span>${img}</div>
    <div class="bf-body">
      <div class="bf-head"><p class="bf-eyebrow"><span class="bf-dot"></span>${isL() ? `Nuevo sabor · precio de lanzamiento` : bfSat() ? "Segunda oportunidad · solo 10 latas" : "Solo hoy · precio de lanzamiento"}</p>
      <h4 class="bf-name">${esc(p.name)}</h4>
      <div class="bf-price"><b>${moneyEs(p.price)}</b><s>${moneyEs(BF.was)}</s><span>Ahorras ${moneyEs(BF.was - Number(p.price))}</span></div></div>
      <p class="bf-desc">${isL() ? esc(p.description || "") : bfSat() ? "Para quienes no alcanzaron a probarla: la lata nueva vuelve a precio de Black Friday, solo este sábado y solo 10 latas." : "Trozos de alfajor de maicena con capas generosas de dulce de leche. La lata nueva, a precio de Black Friday solo este viernes."}</p>
      ${isL() ? "" : `<div class="bf-clock" aria-label="Tiempo que queda de Black Friday"><span class="bf-lbl">Termina en</span><div class="bf-units"><div><b data-bf="h">${c.h}</b><small>horas</small></div><i>:</i><div><b data-bf="m">${c.m}</b><small>min</small></div><i>:</i><div><b data-bf="s">${c.s}</b><small>seg</small></div></div></div>`}
      <div class="bf-live">${bfLive()}</div>
    </div>
  </article>`;
}
// Portada de hoy: Black Friday en lugar de la de Navidad (la de Navidad vuelve sola el sábado).
// Formato clásico; tocar la foto lleva a la categoría Black Friday.
// Cyber Monday: misma portada que Black Friday, en lugar de la de Navidad (vuelve sola a medianoche)
function renderCyPortada() {
  const old = $(".hero-b"); let el = $("#cyPortada");
  const on = !bfOn() && cyberOn() && CYBER.left != null;
  if (!on) { if (el) { el.remove(); if (old && !$("#bfPortada")) old.hidden = false; } return; }
  const cans = state.products.filter((p) => p.category_id === CYBER.cat && CYBER.was[p.id] && p.image_url).sort(bySales);
  const p = cans[0]; if (!p) return;
  const low = cans.reduce((a, x) => (Number(x.price) < Number(a.price) ? x : a));
  const n = CYBER.left;
  const html = `<div class="bfp-txt"><p class="bfp-eyebrow">Solo hoy</p>
      <h1 class="bfp-h">Todas las latitas con <em>−10 %</em></h1>
      <p class="bfp-lead">${n === 0 ? "¡Se acabaron las 30 latitas con descuento! Gracias, bakers" : `Desde <b>${moneyEs(low.price)}</b> <s>${moneyEs(CYBER.was[low.id])}</s> · ${n < 30 ? `quedan <b>${n}</b> de 30` : "solo las primeras 30 latitas"}`}</p></div>
    <button type="button" class="bfp-ph" id="cyPortadaGo" aria-label="Ver la oferta de Cyber Monday"><img src="${esc(media(p.image_url))}" alt="${esc(p.name)} en latita" fetchpriority="high"><span class="bfp-tag">Cyber Monday</span><span class="bfp-off">-10%</span></button>`;
  if (!el) { el = document.createElement("section"); el.id = "cyPortada"; el.className = "bf-portada bfp-a"; old?.before(el); }
  if (el.innerHTML !== html) { el.innerHTML = html; $("#cyPortadaGo").onclick = () => document.querySelector('#cats [data-cat="cy"]')?.click(); }
  if (old) old.hidden = true;
}
function renderBFPortada() {
  const old = $(".hero-b"); let el = $("#bfPortada");
  if (!bfOn()) {
    if (el && !el.dataset.nuevo) { el.remove(); el = null; }
    const np = lnNuevo();
    if (np) {
      if (el) return;
      el = document.createElement("section"); el.id = "bfPortada"; el.className = "bf-portada bfp-a"; el.dataset.nuevo = "1";
      el.innerHTML = `<div class="bfp-txt"><p class="bfp-eyebrow">Nuevo sabor</p>
          <h1 class="bfp-h">${esc(np.name)}</h1>
          <p class="bfp-lead">${esc(np.description || "")} <b>${moneyEs(np.price)}</b></p></div>
        <button type="button" class="bfp-ph" id="bfPortadaGo" aria-label="Ver ${esc(np.name)} en el menú">${lnMedia(np, `Lata de ${np.name}`, true)}<span class="bfp-tag">Nuevo</span></button>`;
      old?.before(el); if (old) old.hidden = true;
      $("#bfPortadaGo").onclick = () => { const c = document.querySelector(`#menu [data-pid="${np.id}"]`); if (c) scrollTo({ top: c.getBoundingClientRect().top + scrollY - stickyTop() - 8, behavior: "smooth" }); };
      return;
    }
    if (el) el.remove();
    if (old && !$("#cyPortada")) old.hidden = false; renderCyPortada(); return;
  }
  if (el && el.dataset.nuevo) { el.remove(); el = null; }
  if (el) return;
  if (isL()) {
    const p = bfProduct(), off = Math.round((1 - Number(p.price) / BF.was) * 100);
    el = document.createElement("section"); el.id = "bfPortada"; el.className = "bf-portada bfp-a";
    el.innerHTML = `<div class="bfp-txt"><p class="bfp-eyebrow">Lanzamiento</p>
        <h1 class="bfp-h">Nueva latita a <em>${moneyEs(p.price)}</em></h1>
        <p class="bfp-lead">${esc(p.name)} a <b>${moneyEs(p.price)}</b> <s>${moneyEs(BF.was)}</s> · solo las primeras ${BF.total}</p></div>
      <button type="button" class="bfp-ph" id="bfPortadaGo" aria-label="Ver el lanzamiento">${lnMedia(p, `Lata de ${p.name}`, true)}<span class="bfp-tag">Nuevo</span><span class="bfp-off">-${off}%</span></button>`;
    old?.before(el);
    $("#bfPortadaGo").onclick = bfScroll;
    if (old) old.hidden = true;
    return;
  }
  const p = bfProduct(), off = Math.round((1 - Number(p.price) / BF.was) * 100);
  el = document.createElement("section"); el.id = "bfPortada"; el.className = "bf-portada bfp-a";
  el.innerHTML = `<div class="bfp-txt"><p class="bfp-eyebrow">${bfSat() ? "Segunda oportunidad · solo hoy" : "Solo hoy"}</p>
      <h1 class="bfp-h">Nueva latita viral a <em>${moneyEs(p.price)}</em></h1>
      <p class="bfp-lead">${bfSat() ? "Solo 10 latas · " : ""}Alfajor de Dulce de Leche a <b>${moneyEs(p.price)}</b> <s>${moneyEs(BF.was)}</s></p></div>
    <button type="button" class="bfp-ph" id="bfPortadaGo" aria-label="Ver la oferta de Black Friday"><img src="${esc(media(p.image_url))}" alt="Lata de Alfajor de Dulce de Leche" fetchpriority="high"><span class="bfp-tag">Black Friday</span><span class="bfp-off">-${off}%</span></button>`;
  old?.before(el);
  $("#bfPortadaGo").onclick = bfScroll;
  if (old) old.hidden = true;
}
// ---------- Mil latitas para compartir (1–23 dic 2026) ----------
// Por cada 10 latitas que se piden (todos los canales), el 24 compartimos 1 con alguien que pasa la Navidad sin un techo.
// El conteo es real: mil_latitas() en la base.
const MIL = { start: Date.parse("2026-12-01T00:00:00-05:00"), last: Date.parse("2026-12-24T00:00:00-05:00"), end: Date.parse("2026-12-26T00:00:00-05:00"), d: null };
const milQ = new URLSearchParams(location.search).get("mil"); // vista previa: ?mil=1 · ?mil=24 · ?mil=25
if (milQ) MIL.start = 0;
const milNow = () => (milQ === "24" ? MIL.last + 3600e3 : milQ === "25" ? MIL.last + 26 * 3600e3 : Date.now());
const milOn = () => milNow() >= MIL.start && milNow() < MIL.end;
const milSumando = () => milOn() && milNow() < MIL.last; // hasta el 23 a medianoche
const milDia = () => (milNow() < MIL.last ? "sumando" : milNow() < MIL.last + 24 * 3600e3 ? "hoy" : "gracias");
const nf = (n) => Number(n).toLocaleString("es-EC");
// latitas que lleva el carrito: latas sueltas + las que van dentro de combos
function milCart() {
  const cans = new Set(state.products.filter((p) => p.category_id === 1).map((p) => p.name.toLowerCase()));
  let n = 0;
  for (const [k, q] of state.cart) {
    const p = product(keyId(k)); if (!p) continue;
    if (p.id === lnPid() && bfOn() && isL()) continue; // las de precio de lanzamiento no suman a Mil latitas
    if (p.category_id === 1 || p.id === 59) { n += q; continue; }
    n += q * keyOpts(k).filter((c) => cans.has(cName(choiceOf(c)).toLowerCase())).length;
  }
  return n;
}
function haceCuanto(t) {
  const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  if (m < 1) return "hace un momento"; if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60); return h < 24 ? `hace ${h} ${h === 1 ? "hora" : "horas"}` : null;
}
const MIL_CAN = `<svg viewBox="0 0 12 16" aria-hidden="true"><rect x="1" y="2.2" width="10" height="13" rx="2.2" fill="currentColor"/><ellipse cx="6" cy="2.6" rx="5" ry="1.6" fill="#FFF1C8"/><rect x="1" y="7" width="10" height="4" fill="#3F1A15" opacity=".35"/></svg>`;
const MIL_META = 800, MIL_META_I = MIL_META / 10 - 1; // meta 800 (lucecita 80 = estrellita) · sueño 1.000
// Quiénes sumaron en la última hora con compras: van rotando con frases cálidas (solo primer nombre)
const MIL_FRASES = [
  (q, k) => `${q} encendió ${k} ✨`,
  (q, k, nom, uno) => nom ? `Gracias, ${q}, por ${uno ? "tu latita" : `tus ${k}`} 🤎` : `${q} sumó ${k} 🤎`,
  (q, k) => `${q} sumó ${k} con cariño`,
  (q, k) => `${q} se unió con ${k} 🎄`,
];
function milCuando(t) {
  const m = (Date.now() - Date.parse(t)) / 60000, d = new Date(t), hoy = new Date();
  if (m < 20) return "hace un ratito";
  if (d.toDateString() === hoy.toDateString()) { const h = d.getHours(); return h < 12 ? "esta mañana" : h < 19 ? "esta tarde" : "esta noche"; }
  if (d.toDateString() === new Date(hoy - 864e5).toDateString()) return "ayer";
  return "";
}
function milWho() {
  const d = MIL.d, n = d.sumadas, list = d.recientes?.length ? d.recientes : d.ultima ? [{ nombre: d.ultima_nombre, n: d.ultima_n, at: d.ultima }] : [];
  if (!list.length) return n ? `Ya van ${nf(n)} latitas sumadas entre todos` : "Tu latita puede encender la primera lucecita";
  const i = (MIL.rot || 0) % list.length, r = list[i];
  const q = r.nombre ? `<b>${esc(r.nombre)}</b>` : "Alguien", k = r.n === 1 ? "una latita" : `${r.n} latitas`; // "tus 3 latitas"
  const cuando = milCuando(r.at);
  return `${MIL_FRASES[(MIL.rot || 0) % MIL_FRASES.length](q, k, !!r.nombre, r.n === 1)}${cuando ? ` <small>· ${cuando}</small>` : ""}`;
}
setInterval(() => {
  const el = $("#milCard .mil-who"), list = MIL.d?.recientes || [];
  if (!el || document.hidden) return;
  MIL.rot = (MIL.rot || 0) + 1;
  if (list.length < 2 && MIL.rot % 2) return; // con una sola persona, la frase cambia más despacio
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.innerHTML = milWho(); return; }
  el.classList.add("out");
  setTimeout(() => { el.innerHTML = milWho(); el.classList.remove("out"); }, 350);
}, 4500);
function milHtml() {
  const d = MIL.d, n = d.sumadas, full = Math.floor(n / 10), part = n % 10, faltan = 10 - part, dia = milDia();
  // 100 lucecitas: cada una se enciende con 10 latitas pedidas
  const cells = Array.from({ length: 100 }, (_, i) => i < full ? `<i class="on${i === full - 1 && MIL.grew ? " last" : ""}${i === MIL_META_I ? " meta" : ""}" style="--d:${(i * 37) % 23 / 10}s;--r:${(Math.random() * Math.min(1.6, 0.25 + full * 0.03)).toFixed(2)}s"></i>` : i === full && part ? `<i class="half${i === MIL_META_I ? " meta" : ""}" style="--p:${part / 10}"></i>` : `<i${i === MIL_META_I ? ' class="meta"' : ""}></i>`).join("");
  const live = d.ultima && haceCuanto(d.ultima);
  const head = dia === "sumando"
    ? `<h2 class="mil-h">Que nadie pase la Navidad sin algo dulce</h2>`
    : dia === "hoy"
      ? `<h2 class="mil-h">Hoy salimos a compartirlas</h2><p class="mil-lead">Gracias a ti, hoy <b>${nf(d.compartimos)} latitas</b> salen de nuestra cocina para alguien que pasa la Navidad sin un techo.</p>`
      : `<h2 class="mil-h">Llegaron. Gracias por tanto</h2><p class="mil-lead">Entre todos sumamos <b>${nf(n)} latitas</b>, y el 24 compartimos <b>${nf(d.compartimos)}</b>.</p>`;
  const pct = Math.min(100, n / 10);
  return `<div class="mil-in">
    <p class="mil-eyebrow"><span>✦</span> Mil latitas para compartir <span>✦</span></p>
    <div class="mil-top"><b class="mil-n tabnum">${nf(n)}</b><div>${head}</div></div>
    ${dia === "sumando" ? `<div class="mil-eq" role="img" aria-label="Cada latita que ordenas suma: por cada 10 latitas que sumamos entre todos, el 24 compartimos una con alguien que pasará la Nochebuena sin un hogar">
      <p class="eq-k">Cada latita que ordenas suma ✨</p>
      <div class="eq-side"><span class="eq-cans">${MIL_CAN.repeat(10)}</span><b>10 latitas</b><small>entre todos</small></div>
      <span class="eq-op" aria-hidden="true">=</span>
      <div class="eq-side"><span class="eq-gift">${MIL_CAN}<i>🤎</i></span><b>1 abrazo dulce</b><small>para alguien que pasará la Nochebuena sin un hogar</small></div>
    </div>` : ""}
    <div class="mil-bar" role="progressbar" aria-valuemin="0" aria-valuemax="1000" aria-valuenow="${n}" aria-label="Latitas sumadas"><span style="width:${Math.max(pct, n ? 1.5 : 0)}%"></span><i style="left:${MIL_META / 10}%" aria-hidden="true">★</i></div>
    <p class="mil-meta">${n >= MIL_META ? `¡Llegamos a la meta de ${nf(MIL_META)}! Vamos por el sueño: 1.000` : `<b>${nf(n)}</b> de 1.000 · meta <b>${nf(MIL_META)}</b>${dia === "sumando" && n ? ` · faltan ${faltan} para compartir otra` : ""}`}</p>
    ${dia === "sumando" ? `<p class="mil-live"><span class="mil-dot"></span><span class="mil-who" aria-live="polite">${milWho()}</span></p>` : ""}
    <button type="button" class="mil-toggle${MIL.open ? " open" : ""}" aria-expanded="${MIL.open ? "true" : "false"}" aria-controls="milMore"><span>${MIL.open ? "Ver menos" : "Ver las lucecitas y nuestra promesa"}</span><i aria-hidden="true"></i></button>
    <div class="mil-more" id="milMore"${MIL.open ? "" : " hidden"}>
    <p class="mil-lead mil-abrazo">Tú eliges tu antojo; la ciudad recibe un abrazo.</p>
    <div class="mil-grid${n >= MIL_META ? " goal" : ""}${MIL.light ? " lighting" : ""}" role="img" aria-label="${nf(n)} de 1.000 latitas: cada lucecita encendida son 10 latitas pedidas y una latita que compartimos el 24; la estrella marca la meta de ${nf(MIL_META)}">${cells}</div>
    <p class="mil-key"><i class="on"></i> Cada lucecita = 10 latitas pedidas = 1 que compartimos</p>
    <div class="mil-stats${d.notitas ? "" : " one"}">
      <div><b class="tabnum">${nf(d.compartimos)}</b><span>${d.compartimos === 1 ? "latita compartiremos" : "latitas compartiremos"} el 24</span></div>
      ${d.notitas ? `<div><b class="tabnum">${nf(d.notitas)}</b><span>${d.notitas === 1 ? "mensajito escrito" : "mensajitos escritos"} por ustedes</span></div>` : ""}
    </div>
    ${dia === "sumando" ? `<button type="button" class="mil-cta" id="milGo">Sumar mis latitas</button>` : ""}
    <details class="mil-how"><summary><span>Nuestra promesa, de corazón</span><i aria-hidden="true"></i></summary>
      <ul>
        <li><b>Cada latita cuenta, de verdad.</b> El número que ves es real: sumamos cada latita que ordenas en nuestra web o por WhatsApp, del 1 al 23 de diciembre.</li>
        <li><b>Las llevamos con nuestras propias manos.</b> El 24, a la luz del día, salimos nosotros mismos a compartirlas, una por una.</li>
        <li><b>Tus palabras viajan con ellas.</b> Si nos dejas un mensajito, lo escribimos a mano y lo pegamos en una latita, para que alguien sepa que pensaste en él.</li>
        <li><b>Con cariño y con todo el respeto.</b> Te mostraremos cómo llegaron: nuestras manos, las latitas, el camino. Nunca un rostro ni un nombre, y siempre preguntando antes, porque cada persona merece vivir su Navidad en paz. Lo que queremos que veas es el cariño que tú mandaste.</li>
        <li><b>Te contamos cómo nos fue.</b> El 25 te escribimos con los números reales, porque esta Navidad la hicimos juntos.</li>
      </ul></details>
    </div>
    <p class="mil-firma">Con cariño, Ale y Boris 🤎</p></div>`;
}
function milMiniHtml() {
  const d = MIL.d, n = d.sumadas, faltan = 10 - (n % 10), dia = milDia(), pct = Math.min(100, (n / 1000) * 100);
  const sub = dia === "sumando" ? (n ? `Faltan <b>${faltan}</b> para compartir otra latita` : "Cada 10 latitas, compartimos una") : dia === "hoy" ? "Hoy salimos a compartirlas" : "Mira cómo nos fue";
  const lights = Array.from({ length: 14 }, (_, i) => `<i style="--d:${(i * 0.37) % 2.2}s"></i>`).join("");
  return `<button type="button" class="mil-mini" aria-expanded="false" aria-label="Mil latitas para compartir: ${nf(n)} sumadas. Abrir">
    <span class="mil-mini-lights" aria-hidden="true">${lights}</span>
    <span class="mil-mini-top"><b class="mil-mini-n tabnum">${nf(n)}</b><span class="mil-mini-tx"><i>Mil latitas para compartir</i><small>${sub}</small></span></span>
    <span class="mil-mini-bar" aria-hidden="true"><span style="width:${Math.max(pct, n ? 2 : 0)}%"></span><em style="left:${MIL_META / 10}%">★</em></span>
    ${dia === "sumando" ? `<span class="mil-mini-lema">Que nadie pase la Navidad sin algo dulce</span>` : ""}
    <span class="mil-mini-cta">Ver las lucecitas y nuestra promesa <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></span>
  </button>`;
}
function renderMil() {
  let el = $("#milCard");
  if (!milOn() || !MIL.d) { if (el) el.hidden = true; return; }
  if (!el) { el = document.createElement("section"); el.id = "milCard"; el.className = "mil"; el.setAttribute("aria-label", "Mil latitas para compartir"); ($("#cyPortada") || $("#bfPortada") || $(".hero-b"))?.after(el); }
  // Propuesta 14 dic: arriba va como franja; al tocarla se abre la tarjeta de siempre
  if (MIL.mini !== false) {
    el.classList.add("mil-is-mini"); el.innerHTML = milMiniHtml(); el.hidden = false;
    el.querySelector(".mil-mini").onclick = () => { MIL.mini = false; renderMil(); };
    return;
  }
  el.classList.remove("mil-is-mini");
  const open = el.querySelector("details")?.open;
  el.innerHTML = milHtml(); el.hidden = false;
  if (open) el.querySelector("details").open = true;
  MIL.light = false; // las lucecitas se encienden al azar solo al abrir, no en cada actualización
  el.querySelector(".mil-toggle").onclick = () => { MIL.open = !MIL.open; MIL.light = MIL.open; renderMil(); if (!MIL.open) el.scrollIntoView({ block: "nearest" }); };
  // la primera vez: la barra sube desde cero y el número cuenta hasta el total
  if (!MIL.intro && MIL.d.sumadas > 0) {
    MIL.intro = true;
    const bar = el.querySelector(".mil-bar span"), num = el.querySelector(".mil-n"), goal = bar?.style.width, total = MIL.d.sumadas;
    if (bar && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      bar.style.transition = "none"; bar.style.width = "0%"; void bar.offsetWidth;
      bar.style.transition = "width 1.8s cubic-bezier(.2, .7, .2, 1)"; bar.style.width = goal;
      const t0 = performance.now();
      const tick = (t) => { const k = Math.min(1, (t - t0) / 1800), e = 1 - Math.pow(1 - k, 3); if (num) num.textContent = nf(Math.round(total * e)); if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
  }
  const go = $("#milGo"); if (go) go.onclick = () => { const b = document.querySelector('#cats [data-cat="1"]'); if (b) b.click(); else $("#menu").scrollIntoView({ behavior: "smooth" }); };
}
async function milRefresh() {
  if (!milOn() || document.hidden) return;
  const { data } = await sb.rpc("mil_latitas"); if (!data) return;
  const before = MIL.d?.sumadas; MIL.d = data; MIL.grew = false;
  if (milQ && !data.sumadas) { MIL.d = { ...data, sumadas: 347, compartimos: 34, notitas: 12, ultima: new Date(Date.now() - 4 * 60e3).toISOString(), ultima_n: 2, ultima_nombre: "Andrea", recientes: [{ nombre: "Andrea", n: 2, at: new Date(Date.now() - 4 * 60e3).toISOString() }, { nombre: "Carlos", n: 1, at: new Date(Date.now() - 25 * 60e3).toISOString() }, { nombre: "Valeria", n: 3, at: new Date(Date.now() - 48 * 60e3).toISOString() }] }; } // vista previa con números de ejemplo
  if (before != null && MIL.d.sumadas > before) MIL.grew = Math.floor(MIL.d.sumadas / 10) > Math.floor(before / 10);
  if (before != null && MIL.d.sumadas > before) toast(`🤎 ${MIL.d.ultima_nombre || "Alguien"} acaba de sumar ${MIL.d.sumadas - before === 1 ? "una latita" : `${MIL.d.sumadas - before} latitas`}. Ya van ${nf(MIL.d.sumadas)}`, 3500);
  renderMil(); renderCart();
}
setInterval(milRefresh, 30000);
document.addEventListener("visibilitychange", milRefresh);
// línea del carrito y notita del checkout
function milCartLine() {
  if (!milSumando() || !MIL.d) return "";
  const k = milCart(); if (!k) return `<p class="mil-cartline"><span>✦</span> Por cada 10 latitas que ordenes, el 24 compartimos una con alguien que pasa la Navidad sin un techo.</p>`;
  return `<p class="mil-cartline"><span>✦</span> Tu pedido suma <b>${k === 1 ? "1 latita" : `${k} latitas`}</b> a Mil latitas para compartir. Gracias por pensar en alguien más.</p>`;
}
function renderMilNote() {
  const box = $("#milNoteBox"); if (!box) return;
  box.hidden = true; // ahora se deja en Mi pedido, después de pagar
}
function renderBF() {
  const el = document.querySelector("#menu [data-bf] .bf-live"); if (!el) return;
  el.innerHTML = bfLive();
  el.closest(".bf-hero").classList.toggle("soldout", leftToday(bfProduct()) === 0);
  bfTick(leftToday(bfProduct()) ?? BF.total);
  renderBFBar();
}
// Cyber Monday: tarjeta con contador real (como Black Friday), arriba del menú
function cyClock() { const t = Math.floor(Math.max(0, CYBER.end - Date.now()) / 1000); return { h: String(Math.floor(t / 3600)).padStart(2, "0"), m: String(Math.floor((t % 3600) / 60)).padStart(2, "0"), s: String(t % 60).padStart(2, "0") }; }
function cySection() {
  if (!cyberOn() || CYBER.left == null) return "";
  const n = CYBER.left, cap = 30, sold = cap - n, pct = Math.round((sold / cap) * 100), c = cyClock();
  const cans = state.products.filter((p) => p.category_id === CYBER.cat && CYBER.was[p.id] && p.image_url).sort(bySales).slice(0, 3);
  const low = cans.length ? cans.reduce((a, p) => (Number(p.price) < Number(a.price) ? p : a)) : null;
  const imgs = cans.map((p, i) => `<img src="${esc(media(p.image_url))}" alt="${esc(p.name)}"${i ? ' loading="lazy"' : ' fetchpriority="high"'}>`).join("");
  const big = n === 0 ? `<b class="bf-big">Agotadas</b>` : `<b class="bf-big">Quedan <span class="tabnum">${n}</span></b>`;
  const sub = n === 0 ? "Se vendieron las 30 latitas con −10 %. ¡Gracias, bakers!" : n <= 10 ? "¡Últimas latitas! Cuando se acaban, se acabó" : sold ? `Ya se llevaron ${sold} · cuando se acaban, se acabó` : "Solo las primeras 30 latitas · cuando se acaban, se acabó";
  return `<h3 class="cat-title bf-title" id="cat-cy">Cyber Monday <span class="bf-pill">Solo hoy</span></h3>
  <article class="bf-hero${n === 0 ? " soldout" : ""}" data-cy>
    <div class="bf-ph"><span class="bf-new">Más virales</span><span class="bf-off">-10%</span><div class="cy-grid n${cans.length}">${imgs}</div></div>
    <div class="bf-body">
      <div class="bf-head"><p class="bf-eyebrow"><span class="bf-dot"></span>Solo hoy · primeras 30 latitas</p>
      <h4 class="bf-name">Todas las latitas</h4>
      ${low ? `<div class="bf-price"><span class="cy-from">Desde</span><b>${moneyEs(low.price)}</b><s>${moneyEs(CYBER.was[low.id])}</s><span>−10 % en cada latita</span></div>` : ""}</div>
      <p class="bf-desc">Nutella, Amaretto, Caramel, Volteado y las navideñas: todas con −10 %, solo hoy y solo las primeras 30 latitas.</p>
      <div class="bf-clock" aria-label="Tiempo que queda de Cyber Monday"><span class="bf-lbl">Termina en</span><div class="bf-units"><div><b data-cy="h">${c.h}</b><small>horas</small></div><i>:</i><div><b data-cy="m">${c.m}</b><small>min</small></div><i>:</i><div><b data-cy="s">${c.s}</b><small>seg</small></div></div></div>
      <div class="bf-live"><div class="bf-stock${n <= 10 ? " low" : ""}"><div class="bf-stock-top"><span class="bf-limit">⚠️ Stock limitado</span>${big}</div><div class="bf-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${cap}" aria-valuenow="${sold}" aria-label="Latitas con descuento vendidas"><span style="width:${Math.max(pct, 4)}%"></span></div><p>${sub}</p></div>
      <div class="bf-ctrl">${n ? `<button type="button" class="bf-cta" data-a="cygo">Elegir mis latitas<span>↓</span></button>` : `<button type="button" class="bf-cta" disabled>Agotadas por hoy</button>`}</div></div>
    </div>
  </article>`;
}
function cyTick() {
  if (!document.querySelector("#menu [data-cy]")) return;
  const c = cyClock();
  for (const k of ["h", "m", "s"]) { const b = document.querySelector(`#menu [data-cy="${k}"]`); if (b && b.textContent !== c[k]) b.textContent = c[k]; }
}
function renderBFBar() {
  const bar = $("#bfBar"); if (!bar) return;
  if (!bfOn()) { bar.hidden = true; cyTick(); return; }
  const p = bfProduct(), left = leftToday(p) ?? BF.total, c = bfClock();
  bar.hidden = false;
  const n = bfShown ?? left;
  if (isL()) { $("#bfBarTxt").innerHTML = `<b>Nuevo · ${esc(p.name)}</b> a <b>${moneyEs(p.price)}</b> · Quedan <b class="tabnum">${n}</b> a este precio`; return; }
  $("#bfBarTxt").innerHTML = left === 0 ? `<b>${bfSat() ? "Segunda oportunidad" : "Black Friday"}</b> · ¡Se vendieron todas las latas!` : `<b>${bfSat() ? "Segunda oportunidad" : "Black Friday"}</b> · Lata nueva a <b>${moneyEs(p.price)}</b> · Quedan <b class="tabnum">${n}</b> · Termina en <span class="tabnum">${c.h}:${c.m}:${c.s}</span>`;
}
// Cada segundo: el contador. Cada 30 s: cuántas latas quedan (la base cuenta las vendidas).
setInterval(() => {
  if (!state.products.length) return;
  if (document.querySelector("#menu [data-bf]") && !bfOn()) { if (isL()) loadLaunch().then(renderBFPortada); renderCats(); renderMenu(); renderBFBar(); renderBFPortada(); return; }
  if (!bfOn()) { if (cyberOn() || !$("#bfBar")?.hidden) renderBFBar(); if (CYBER.end <= Date.now() && !CYBER.limpio) { CYBER.limpio = true; if (document.querySelector("#menu [data-cy], #menu .cy-rib")) renderMenu(); } return; } // una sola vez al terminar el Cyber (los descuentos normales también usan .cy-rib)
  const c = bfClock();
  for (const k of ["h", "m", "s"]) { const b = document.querySelector(`#menu [data-bf="${k}"]`); if (b && b.textContent !== c[k]) b.textContent = c[k]; }
  renderBFBar();
}, 1000);
async function bfRefresh() {
  if (!bfOn() || document.hidden) return;
  const { data } = await sb.from("products").select("id,price,price_before,description,stock_left,stock_day,sold_out_day,active").eq("id", BF.pid).maybeSingle();
  const p = bfProduct(); if (!data || !p) return;
  if (!data.active) { state.products = state.products.filter((x) => x.id !== BF.pid); renderCats(); renderMenu(); renderBFBar(); return; }
  const before = leftToday(p); Object.assign(p, data);
  const now = leftToday(p);
  if (now !== before) {
    renderBF();
    if (before != null && now != null && now < before) toast(now === 0 ? "🔥 ¡Se acaban de vender las últimas latas!" : `🔥 ¡Alguien acaba de llevarse ${before - now === 1 ? "una lata" : `${before - now} latas`}! Quedan ${now}`, 3500);
  }
}
setInterval(bfRefresh, 15000);
document.addEventListener("visibilitychange", bfRefresh);
document.addEventListener("click", (e) => {
  if (!e.target.closest('[data-a="cygo"]')) return;
  const h = document.getElementById(`cat-${CYBER.cat}`); if (!h) return;
  spyLock = Date.now() + 900; setActiveCat(String(CYBER.cat));
  scrollTo({ top: h.getBoundingClientRect().top + scrollY - stickyTop(), behavior: "smooth" });
});
function bfScroll() {
  const phone = matchMedia("(max-width: 899px)").matches;
  const sec = phone ? document.querySelector("#menu [data-bf]") : document.getElementById("cat-bf"); if (!sec) return;
  spyLock = Date.now() + 900; setActiveCat("bf");
  scrollTo({ top: sec.getBoundingClientRect().top + scrollY - stickyTop() + (phone ? 4 : 0), behavior: "smooth" });
}
$("#bfBar")?.addEventListener("click", bfScroll);
// alto disponible bajo la cabecera fija: la tarjeta del celular ocupa justo una pantalla
const setBfTop = () => document.documentElement.style.setProperty("--bf-top", `${stickyTop()}px`);
addEventListener("resize", setBfTop);

// Al agregar o quitar solo se actualizan los botones de ese producto (las fotos no se recargan)
function updateCard(id) {
  if (id === BF.pid && document.querySelector("#menu [data-bf]")) return renderBF();
  const els = document.querySelectorAll(`#menu [data-pid="${id}"]`); if (!els.length) return;
  for (const el of els) {
  const t = document.createElement("template"); t.innerHTML = itemCard(product(id)).trim();
  const fresh = t.content.firstElementChild;
  el.className = fresh.className;
  el.querySelector(".pctrl").replaceWith(fresh.querySelector(".pctrl"));
  el.querySelector(".foot").replaceWith(fresh.querySelector(".foot"));
  const rate = el.querySelector(".rate"), freshRate = fresh.querySelector(".rate");
  if (rate && freshRate && !el.querySelector(".rv")) rate.replaceWith(freshRate);
  else if (!rate && freshRate) el.querySelector(".body > p")?.after(freshRate);
  }
}
// ---------- Propuesta 14 dic: «Las más pedidas» y «Regalos que llegan bajo el árbol» (antes de los pasos) ----------
function renderPicks() {
  if (!$(".steps") || bfOn()) return;
  let el = $("#homePicks");
  if (!el) {
    el = document.createElement("div"); el.id = "homePicks";
    // Orden (14 dic, 15:50): portada → los 3 pasos → Mil latitas → Las más pedidas → pestañas del menú
    const hero = $(".intro"), st = $(".steps");
    if (hero && st && hero.nextElementSibling !== st) hero.after(st);
    ($("#proofStrip") || $(".layout")).before(el);
  }
  const tl = state.products.find((p) => isCans(p) && /tres leches/i.test(p.name) && leftToday(p) !== 0);
  const ranked = state.products.filter((p) => isCans(p) && leftToday(p) !== 0 && !p.block_note).sort((a, b) => sold(b) - sold(a));
  // por ventas reales (Boris, 17:07: ya no Tres Leches primero)
  const top = ranked.slice(0, 6), cans = state.cats.find((c) => /^cans?$/i.test(c.name)), comboCat = state.cats.find(isComboCat);
  const fam = state.products.find((p) => p.category_id === comboCat?.id && /4 latas/i.test(p.name));
  const minCan = Math.min(...state.products.filter(isCans).map((p) => Number(p.price)).filter((x) => x > 0));
  const pr = (n) => `$${Number(n).toFixed(2).replace(".", ",").replace(",00", "")}`;
  if (Number.isFinite(minCan) && $("#hbPrice")) $("#hbPrice").textContent = `Latitas desde ${pr(minCan)}`;
  const card = (p) => `<div class="pk-card${p.seasonal ? " pk-xmas" : ""}">${p.image_url ? `<img src="${esc(media(p.image_url))}" alt="" width="140" height="140" decoding="async">` : `<span class="pk-ph"></span>`}<b>${esc(p.name)}</b>${pkProof(p)}<span class="pk-foot"><span class="pk-price tabnum">${money(p.price)}</span>${pkCtrl(p)}</span></div>`;
  el.innerHTML = top.length ? `<section class="picks" aria-labelledby="pkT"><div class="pk-head"><h2 id="pkT" class="display">Las más pedidas</h2><button type="button" class="pk-all" data-gf="menu">Ver todo</button></div><div class="pk-row">${top.map(card).join("")}</div></section>` : "";
  void fam;
}
// Prueba social en «Las más pedidas» (14 dic, estilo Amazon «100+ bought in past month» + DoorDash «#1 Most liked»):
// cifra REAL de los últimos 30 días (menu_rank), redondeada hacia abajo; con menos de 20 no se muestra número.
function pkProof(p) {
  const n = sold(p); if (n < 20) return "";
  const r = n >= 100 ? Math.floor(n / 50) * 50 : Math.floor(n / 10) * 10;
  const pos = [...topTwo()].indexOf(p.id);
  // dos líneas iguales en todas: qué es (negrita) y la cifra
  const line = (t, c = "") => `<span class="pk-proof${c}"><b>${t}</b><span>+${r} ${isNuevo(p) ? "desde que salió" : "este mes"}</span></span>`;
  if (isNuevo(p)) return line("✨ Nueva", " pk-new");
  if (pos >= 0) return line(`#${pos + 1} más pedida`);
  if (p.seasonal) return line("🎄 Favorita navideña", " pk-xm");
  return line("Favorita");
}
// Botón + con el numerito de cuántas lleva (− N +). Con opciones (combos), el − abre la bota para elegir cuál quitar.
function pkCtrl(p) {
  const q = qtyOf(p.id);
  if (!q) return `<span class="pk-ctrl" data-pkc="${p.id}"><button type="button" class="pk-add" data-pk="${p.id}" aria-label="Agregar ${esc(p.name)} a la bota">+</button></span>`;
  return `<span class="pk-ctrl on" data-pkc="${p.id}"><button type="button" class="pk-min" data-pkm="${p.id}" aria-label="Quitar uno">−</button><b class="tabnum" aria-live="polite">${q}</b><button type="button" class="pk-add" data-pk="${p.id}" aria-label="Agregar otro">+</button></span>`;
}
function syncPk() {
  document.querySelectorAll("[data-pkc]").forEach((el) => { const p = product(Number(el.dataset.pkc)); if (!p) return; const t = document.createElement("template"); t.innerHTML = pkCtrl(p).trim(); el.replaceWith(t.content.firstElementChild); });
}
// Combos con la misma presentación (14 dic, 16:25): etiqueta «para quién», nombre corto, qué trae en una línea
// y foto armada con las fotos de cada producto (sin precios pegados en la imagen). Para un combo nuevo sin entrada aquí:
// nombre antes de «·», lo de después como «qué trae» y su propia foto.
const COMBO_UI = {
  38: { tag: "Para ti", title: "Combo Antojo", sub: "Browncheese + bebida a elección", imgs: ["/assets/products/combo-antojo-foto.webp?v=3"] },
  64: { tag: "Para ti", title: "Combo Baker", sub: "1 lata + 1 bebida a elección", imgs: ["/assets/products/combo-baker.webp?v=2"] },
  75: { tag: "Para regalar", title: "Regalo listo", sub: "1 lata navideña + Christmas Cocoa", imgs: ["/assets/products/combo-regalo-listo.webp?v=2"] },
  76: { tag: "Para regalar", title: "Dúo para regalar", sub: "2 latas a elección", imgs: ["/assets/products/combo-duo-regalar.webp?v=2"] },
  59: { tag: "Para brindar", title: "Brindis navideño", sub: "Tres Leches de Rompope + Rompope", imgs: ["/assets/products/combo-brindis.webp?v=2"] },
  65: { tag: "Para compartir", title: "Combo Familiar", sub: "4 latas + 2 bebidas a elección", imgs: [31, 2, 6], badge: "4 + 2" },
  77: { tag: "Casa u oficina", title: "Caja para compartir", sub: "6 latas a elección, para la familia o el equipo", imgs: [63, 2, 31], badge: "× 6" },
};
function comboUI(p) {
  const u = COMBO_UI[p.id], [nm, rest] = String(p.name).split("·").map((x) => x.trim());
  // imgs: una foto armada (ruta) o, para Familiar y Caja, ids de productos para el mosaico
  const imgs = (u?.imgs || []).map((x) => typeof x === "string" ? x : product(x)?.image_url).filter(Boolean);
  const cap = (t) => t ? t[0].toUpperCase() + t.slice(1) : "";
  return { tag: u?.tag || "Combo", title: u?.title || nm, sub: u?.sub || cap(rest || String(p.description || "").split(/[.:]/)[0]), badge: u?.badge || "", imgs: imgs.length ? imgs : [p.image_url].filter(Boolean) };
}
// «Regalos que llegan bajo el árbol»: los combos, en el lugar de la sección Combos del menú (tarjetas grandes con foto)
function giftsSection(comboCat) {
  // de menor a mayor precio (Boris, 14 dic)
  const gifts = state.products.filter((p) => p.category_id === comboCat?.id).sort((x, y) => Number(x.price) - Number(y.price) || (x.sort ?? 0) - (y.sort ?? 0));
  if (!gifts.length) return "";
  const gcard = (p) => {
    const u = comboUI(p), was = Number(p.price_before) > Number(p.price) ? Number(p.price_before) : 0;
    const pics = u.imgs.map((src, i) => `<img src="${esc(media(src))}" alt="" class="gf-pic gf-pic-${i + 1}" width="150" height="150" decoding="async"${i ? ' loading="lazy"' : ""}>`).join("");
    return `<article class="gf-card">`
      + `<div class="gf-ph gf-n${u.imgs.length}">${pics}${u.badge ? `<span class="gf-badge">${esc(u.badge)}</span>` : ""}<span class="gf-tag">${esc(u.tag)}</span>${freeShipTag(p) ? shipTagHtml : ""}</div>`
      + `<div class="gf-body"><h4 class="gf-name">${esc(u.title)}</h4><p class="gf-sub">${esc(u.sub)}</p>`
      + `<div class="gf-foot"><div class="gf-price tabnum"><b>${money(p.price)}</b>${was ? `<span><s>${money(was)}</s> · ahorras ${money(was - Number(p.price))}</span>` : ""}</div>${pkCtrl(p)}</div></div></article>`;
  };
  return `<section class="gifts" aria-labelledby="cat-gifts"><h3 class="cat-title gf-title" id="cat-gifts">Combos</h3><p class="gf-lead">Para disfrutar o compartir: puedes colocarle una tarjetita con tu mensaje directo a quien lo recibe.</p>`
    + `<div class="pk-row gf-row">${gifts.map(gcard).join("")}</div>`
    + `<button type="button" class="gf-office" data-gf="office"><span>¿Son más de 10? Para la casa, la oficina o una reunión</span><b>Escríbenos y armamos tu pedido</b></button></section>`;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("#homePicks [data-pk], #homePicks [data-pkm], #homePicks [data-gf], .gifts [data-pk], .gifts [data-pkm], .gifts [data-gf]"); if (!a) return;
  const go = (id) => { const cc = state.cats.find(isComboCat); if (cc && String(id) === String(cc.id) && !bfOn()) id = "gifts"; const sec = document.getElementById(`cat-${id}`); if (!sec) return; spyLock = Date.now() + 700; setActiveCat(String(id)); scrollTo({ top: sec.getBoundingClientRect().top + scrollY - stickyTop(), behavior: "smooth" }); };
  if (a.dataset.pkm) { const id = Number(a.dataset.pkm); if (groupsOf(id).length) { openCart(); return; } changeQty(String(id), -1); return; }
  if (a.dataset.pk) { const id = Number(a.dataset.pk); if (groupsOf(id).length) openPicker(product(id)); else changeQty(String(id), 1); return; }
  const g = a.dataset.gf, cans = state.cats.find((c) => /^cans?$/i.test(c.name)), comboCat = state.cats.find(isComboCat);
  if (g === "cans" || g === "xmas" || g === "menu") return go((cans || state.cats[0])?.id);
  if (g === "fam") { const fam = state.products.find((p) => p.category_id === comboCat?.id && /4 latas/i.test(p.name)); if (fam) return groupsOf(fam.id).length ? openPicker(fam) : changeQty(String(fam.id), 1); return go(comboCat?.id); }
  if (g === "office") { const w = waLink(state.cfg.whatsapp, "Hola The Bakery Side 🎄 Quiero un pedido grande. Somos ___ personas y lo necesitamos para el día ___."); if (w) window.open(w, "_blank", "noopener"); }
});
function renderMenu() {
  renderPicks();
  const bf = bfOn();
  const groups = state.cats
    .map((c) => ({ c, items: state.products.filter((p) => p.category_id === c.id && !(bf && p.id === BF.pid)).sort(menuOrder(c)) }))
    .filter((g) => g.items.length || !bf || g.c.id !== bfProduct()?.category_id);
  if (bf) { clearTimeout(bfAnim); bfShown = null; }
  const fv = [];
  const favHtml = fv.length ? `<h3 class="cat-title" id="cat-fav">Favoritos</h3><div class="menu-grid fav-grid">${fv.map(itemCard).join("")}</div>` : "";
  $("#menu").innerHTML = (bf ? bfSection() : cySection()) + favHtml + (groups.length
    ? groups.map((g) => { if (isComboCat(g.c) && !bf) { const gs = giftsSection(g.c); if (gs) return gs; } const d = isComboCat(g.c) ? comboDeal(g.c.id) : 0; return `<h3 class="cat-title${d ? " deal-title" : ""}" id="cat-${g.c.id}">${esc(g.c.name)}${d ? `<span class="cat-deal">Ahorra hasta ${d} %</span>` : ""}</h3>${g.items.length
        ? `<div class="menu-grid">${g.items.map(itemCard).join("")}</div>`
        : `<div class="soon"><span class="display">Próximamente</span><span class="muted small">Estamos preparando esta sección.</span></div>`}`; }).join("")
    : `<p class="muted">Pronto publicaremos el menú.</p>`);
  const hero = bf && document.querySelector("#menu [data-bf]");
  if (hero) {
    const go = () => setTimeout(() => bfTick(leftToday(bfProduct()) ?? BF.total), 500);
    if (!("IntersectionObserver" in window)) go();
    else { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { threshold: 0.35 }); io.observe(hero); }
  }
  // Leyenda de alérgenos al final del menú: oculta por ahora (solo está marcado el alcohol; 17 nov).
  // if (groups.length && state.products.some((p) => p.allergens?.length)) $("#menu").insertAdjacentHTML("beforeend", `<div class="alg-legend"><b>Alérgenos</b>${ALLERGENS.map(([k, i, n]) => `<span><span class="alg" aria-hidden="true">${i}</span>${n}</span>`).join("")}<small>Todo se prepara en la misma cocina: puede haber trazas. ¿Alergia severa? Escríbenos antes de pedir.</small></div>`);
}
$("#menu").addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const id = Number(b.dataset.id), a = b.dataset.a;
  if (a === "alg") { const p = state.products.find((x) => x.id === id); toast(`Contiene: ${allergenNames(p?.allergens).join(", ")}`, 3500); return; }
  if (a === "reviews" && isMobile()) return openReviewsSheet(product(id));
  if (a === "reviews") {
    const card = b.closest(".item"); let panel = card.querySelector(".rv");
    if (panel) { panel.remove(); b.setAttribute("aria-expanded", "false"); return; }
    panel = document.createElement("div"); panel.className = "rv";
    card.querySelector(".body").append(panel); b.setAttribute("aria-expanded", "true");
    return reviewsPanel(panel, product(id));
  }
  if (a === "pick") { if (expanded === id) { expanded = null; clearTimeout(expTimer); updateCard(id); } return openPicker(product(id)); }
  if (a === "expand") { setExpanded(id); return; }
  if (a === "bfcart") { openCart(); return; }
  if (a === "+" && id === BF.pid && !qtyOf(id) && bfOn()) setTimeout(() => qtyOf(id) && toast(isL() ? `✨ ¡Tu ${bfProduct().name} a ${moneyEs(bfProduct().price)} ya está en tu pedido!` : "🔥 ¡Tu lata de Black Friday ya está en tu pedido!"), 0);
  if (a === "+" && qtyOf(id) > 0) expanded = id; // sigue mostrando − y + mientras ajusta
  // con opciones (endulzante): el − quita la última que agregó de ese producto
  const key = a === "-" && groupsOf(id).length ? lastKeyOf(id) : String(id);
  if (a === "-" && groupsOf(id).length && new Set([...state.cart.keys()].filter((k) => keyId(k) === id)).size > 1) toast(`Quitamos 1 ${lineName(key)}`);
  changeQty(key, a === "+" ? 1 : -1);
  if (!qtyOf(id) && expanded === id) { expanded = null; updateCard(id); }
  if (expanded === id) bumpCollapse(id);
});
// el selector − 1 + se cierra solo a los 3 segundos sin tocarlo
function setExpanded(id) { const prev = expanded; expanded = id; if (prev && prev !== id) updateCard(prev); updateCard(id); bumpCollapse(id); }
function bumpCollapse(id) { clearTimeout(expTimer); expTimer = setTimeout(() => { if (expanded === id) { expanded = null; updateCard(id); } }, 3000); }
function changeQty(key, d) {
  const id = keyId(key);
  const q = (state.cart.get(key) || 0) + d;
  const left = leftToday(product(id));
  if (d > 0 && left != null && qtyOf(id) + d > left) { toast(product(id)?.block_note || (left ? `Solo quedan ${left} hoy` : "Agotado por hoy")); return; }
  if (q <= 0) state.cart.delete(key); else state.cart.set(key, Math.min(q, 50));
  if (d > 0) track("agregar", { data: { id } });
  // Cracked Franuí: ¡crack! al agregarla (Boris, 17:08)
  if (d > 0 && /cracked/i.test(product(id)?.name || "")) {
    try { const AC = window.AudioContext || window.webkitAudioContext; if (AC && !window.__tbsAC) window.__tbsAC = new AC(); window.__tbsAC?.resume?.(); } catch {}
    import("./celebra.js?v=9").then((m) => m.crack()).catch(() => {});
  }
  try { localStorage.setItem(CART_KEY, JSON.stringify([...state.cart])); } catch {}
  updateCard(id); renderCart(); if (state.loc) requestQuote();
}

// ---------- carrito ----------
// Cada línea del carrito: "id" o "id:opción.opción" (por ejemplo "12:3" = Cold Brew con Stevia)
const keyId = (k) => Number(String(k).split(":")[0]);
const keyOpts = (k) => (String(k).split(":")[1] || "").split(".").filter(Boolean).map(Number);
const groupsOf = (id) => state.opts?.[id] || [];
const lastKeyOf = (id) => [...state.cart.keys()].filter((k) => keyId(k) === id).pop() ?? String(id);
const qtyOf = (id) => [...state.cart].reduce((s, [k, q]) => s + (keyId(k) === id ? q : 0), 0);
const choiceOf = (cid) => { for (const gs of Object.values(state.opts || {})) for (const g of gs) { const c = g.option_choices.find((x) => x.id === cid); if (c) return c; } return null; };
// un grupo condicional solo aplica si se eligió una de las opciones que lo activan
const applies = (g, chosen) => !g.only_if || g.only_if.some((c) => chosen.includes(c));
// Grupos "por cantidad" (pick_total): se eligen N unidades repartidas entre las opciones; en la clave del carrito cada unidad repite su opción
const pickN = (g) => (Number(g?.pick_total) > 0 ? Number(g.pick_total) : 0);
// Endulzante por bebida (Boris, 14 dic): si un grupo condicional depende de un grupo "por cantidad"
// (ej.: el Combo Familiar con 2 bebidas), se elige uno por cada bebida que lo lleva. En la clave van en el mismo orden que las bebidas.
// Mientras la función «api» nueva no esté desplegada, en la web real se elige un solo endulzante (como antes)
const PER_DRINK = () => !!window.TBS_PRUEBAS;
const perGroup = (g, gs) => PER_DRINK() && !!g.only_if && gs.some((x) => pickN(x) && x.option_choices.some((c) => g.only_if.includes(c.id)));
// unidades que necesitan endulzante, en orden: [{ c: opción, i: número de esa bebida }]
const perUnits = (g, gs, opts) => { const t = gs.find((x) => pickN(x) && x.option_choices.some((c) => g.only_if.includes(c.id))); return opts.filter((o) => g.only_if.includes(o) && t.option_choices.some((c) => c.id === o)).map((o, n, a) => ({ c: o, i: a.slice(0, n + 1).filter((x) => x === o).length })); };
const sweetTxt = (drink, sw) => { const n = cName(sw).toLowerCase(); return /^sin\b/.test(n) ? `${drink} ${n}` : `${drink} con ${n}`; };
// "Classic Christmas · cocoa con canela": lo que va antes del " · " es el nombre; lo de después, la pista que se ve al elegir
const cName = (c) => String(c?.name || "").split(" · ")[0];
const cHint = (c) => String(c?.name || "").split(" · ").slice(1).join(" · ");
function validKey(k) {
  const gs = groupsOf(keyId(k)), opts = keyOpts(k);
  return gs.every((g) => {
    if (pickN(g)) return opts.filter((o) => g.option_choices.some((c) => c.id === o)).length === pickN(g);
    if (perGroup(g, gs)) { const n = opts.filter((o) => g.option_choices.some((c) => c.id === o)).length; return !g.required || n === perUnits(g, gs, opts).length || n === 1; }
    return !g.required || !applies(g, opts) || g.option_choices.some((c) => opts.includes(c.id));
  });
}
const lineName = (k) => {
  const gs0 = groupsOf(keyId(k)), dg = gs0.find((g) => perGroup(g, gs0)), o0 = keyOpts(k);
  if (dg) {
    const sws = o0.filter((o) => dg.option_choices.some((c) => c.id === o)), units = perUnits(dg, gs0, o0);
    if (sws.length > 1 && sws.length === units.length) {
      const pair = new Map(units.map((u, i) => [`${u.c}#${u.i}`, sws[i]])), parts = [], seen = new Map();
      for (const g of gs0) {
        if (g === dg || !pickN(g)) continue;
        const run = new Map();
        o0.filter((o) => g.option_choices.some((c) => c.id === o)).forEach((o) => { seen.set(o, (seen.get(o) || 0) + 1); const sw = pair.get(`${o}#${seen.get(o)}`); const t = sw ? sweetTxt(cName(choiceOf(o)), choiceOf(sw)) : cName(choiceOf(o)); run.set(t, (run.get(t) || 0) + 1); });
        run.forEach((q, t) => parts.push(`${q} ${t}`));
      }
      gs0.filter((g) => !pickN(g) && g !== dg).forEach((g) => o0.filter((o) => g.option_choices.some((c) => c.id === o)).forEach((o) => parts.push(cName(choiceOf(o)))));
      return product(keyId(k)).name + ` (${parts.join(", ")})`;
    }
  }
  const cnt = new Map(); keyOpts(k).forEach((c) => cnt.set(c, (cnt.get(c) || 0) + 1));
  const n = [...cnt].map(([c, q]) => { const ch = choiceOf(c); return ch ? (q > 1 || isPickChoice(c) ? `${q} ${cName(ch)}` : cName(ch)) : null; }).filter(Boolean);
  return product(keyId(k)).name + (n.length ? ` (${n.join(", ")})` : "");
};
function isPickChoice(cid) { for (const gs of Object.values(state.opts || {})) for (const g of gs) if (pickN(g) && g.option_choices.some((x) => x.id === cid)) return true; return false; }
const linePrice = (k) => Number(product(keyId(k)).price) + keyOpts(k).reduce((s, c) => s + Number(choiceOf(c)?.price_delta || 0), 0);
const cartItems = (keys = [...state.cart.keys()]) => keys.map((k) => ({ product_id: keyId(k), quantity: state.cart.get(k), options: apiOpts(k) }));
// Mientras la API nueva (un endulzante por bebida) no esté publicada, en pruebas se cotiza con uno solo
function apiOpts(k) {
  const o = keyOpts(k); if (!window.TBS_PRUEBAS) return o;
  const gs = groupsOf(keyId(k)), dg = gs.find((g) => perGroup(g, gs)); if (!dg) return o;
  let first = true; return o.filter((x) => !dg.option_choices.some((c) => c.id === x) || (first && !(first = false)));
}
const product = (id) => state.products.find((p) => p.id === id);
const rawSubtotal = () => [...state.cart].reduce((s, [k, q]) => s + linePrice(k) * q, 0);
// Complemento a precio especial (misma regla que la API): si el resto del pedido suma al menos addon_min,
// UNA unidad de un producto con addon_price sale a ese precio (la de mayor ahorro). No aplica en dos entregas.
const addonMin = () => Number(state.cfg?.addon_min) || 0;
function addonDeal() {
  const min = addonMin(); if (!(min > 0) || ($("#whenSplit") && isSplit())) return null;
  const raw = rawSubtotal(); let best = null;
  for (const [k] of state.cart) {
    const p = product(keyId(k)), ap = Number(p?.addon_price);
    if (!(ap > 0) || keyOpts(k).length) continue;
    const save = Math.round((linePrice(k) - ap) * 100) / 100;
    if (!(save > 0) || raw - linePrice(k) < min - 1e-9) continue;
    if (!best || save > best.save) best = { k, save, ap };
  }
  return best;
}
const dealCut = (k) => { const d = addonDeal(); return d && d.k === k ? d.save : 0; };
const subtotal = () => rawSubtotal() - (addonDeal()?.save || 0);
const sumKeys = (keys) => keys.reduce((s, k) => s + linePrice(k) * state.cart.get(k), 0);
const moneyEs = (n) => "$" + Number(n).toFixed(2).replace(".", ",");
// Envío que paga el cliente. Gratis desde el monto (o en el primer pedido con cuenta);
// más lejos de los km cubiertos, solo paga la diferencia (q.promo_fee). Mismas reglas que el servidor.
function shipFee(q, net, firstOrder) {
  if (!q) return { fee: null, full: null, promo: null };
  const fs = state.cfg?.free_ship || {}, full = Number(q.delivery_fee);
  const promo = fs.min > 0 && net >= fs.min - 1e-9 ? "monto"
    : firstOrder && q.welcome && fs.welcome_min > 0 && net >= fs.welcome_min - 1e-9 ? "bienvenida" : null;
  const pf = promo === "bienvenida" ? (q.welcome_promo_fee ?? q.promo_fee) : q.promo_fee;
  return { fee: promo ? Number(pf ?? 0) : full, full, promo };
}
// Texto corto del avance hacia el envío gratis
function freeShipHint(net) {
  const fs = state.cfg?.free_ship || {}, wmin = Number(fs.welcome_min) || 0;
  const km = fs.max_km > 0 ? String(fs.max_km).replace(".", ",") : "";
  const wkmN = fs.welcome_max_km ?? fs.max_km, wkm = wkmN > 0 ? String(wkmN).replace(".", ",") : "";
  if (fs.min > 0 && net >= fs.min - 1e-9) return `<p class="ship-hint ok">${S("hint_ok", `🎉 Tu envío es gratis${km ? ` hasta ${km} km` : ""}.`, { km })}</p>`;
  if (wmin > 0 && state.firstOrder && !state.club) return `<p class="ship-hint">🎁 <a href="#" class="club-link">Únete al Club Bakers</a> y tu primer envío es gratis desde ${wMin()}.</p>`;
  if (wmin > 0 && state.firstOrder) return net >= wmin - 1e-9
    ? `<p class="ship-hint ok">${S("hint_first_ok", `🎁 Tu primer envío es gratis${wkm ? ` hasta ${wkm} km` : ""}.`, { km: wkm })}</p>`
    : `<p class="ship-hint">${S("hint_first_left", `Te faltan <b>${moneyEs(wmin - net)}</b> para tu envío gratis.`, { left: moneyEs(wmin - net) })}</p>`;
  if (!(fs.min > 0)) return "";
  return `<p class="ship-hint">${S("hint_left", `Te faltan <b>${moneyEs(fs.min - net)}</b> para envío gratis.`, { left: moneyEs(fs.min - net) })}</p>`;
}

// Productos con opciones (por ejemplo, el endulzante de las bebidas)
function openPicker(p) {
  const gs = groupsOf(p.id);
  const box = $("#optModal");
  const qc = {}; // grupos por cantidad: { grupo: { opción: unidades } }
  const sw = {}; // endulzante por bebida: { "grupo:opción#n": opción de endulzante }
  box.querySelector(".opt-title").textContent = p.name;
  // Al elegir (Boris, 14 dic): sabores y bebidas de la MENOS vendida a la más vendida, para mover las que menos salen
  const prodOf = (c) => { const n = cName(c).toLowerCase(); return state.products.find((p) => p.name.toLowerCase() === n || p.name.toLowerCase().startsWith(n + " (")); };
  const byLow = (g) => g.option_choices.some((c) => prodOf(c)) ? [...g.option_choices].sort((x, y) => sold(prodOf(x) || {}) - sold(prodOf(y) || {})) : g.option_choices;
  box.querySelector(".opt-body").innerHTML = gs.map((g0) => {
    const g = { ...g0, option_choices: byLow(g0) };
    if (pickN(g)) {
      qc[g.id] = {};
      return `<fieldset class="optgroup qgroup" data-g="${g.id}"><legend>Elige tus ${pickN(g)} ${esc(g.name.toLowerCase())}</legend>
      <p class="qleft" aria-live="polite"></p>
      ${g.option_choices.map((c) => `<div class="qrow" data-c="${c.id}"><span class="qn"><b>${esc(cName(c))}</b>${cHint(c) ? `<small>${esc(cHint(c))}</small>` : ""}</span><div class="pc-step qstep"><button type="button" data-q="-" aria-label="Quitar una ${esc(cName(c))}">${MINUS}</button><b class="qc">0</b><button type="button" data-q="+" aria-label="Agregar una ${esc(cName(c))}">${PLUS}</button></div></div>`).join("")}</fieldset>`;
    }
    if (perGroup(g, gs)) return `<fieldset class="optgroup pergroup" data-g="${g.id}" hidden><legend>${esc(g.name)} para cada bebida</legend><div class="per-rows"></div></fieldset>`;
    return `<fieldset class="optgroup" data-g="${g.id}"${g.only_if ? " hidden" : ""}><legend>${esc(g.name)}${g.required ? "" : ' <span class="muted small">(opcional)</span>'}</legend>
    ${g.option_choices.map((c) => `<label class="optchoice"><input type="radio" name="g${g.id}" value="${c.id}"><span>${esc(c.name)}</span>${Number(c.price_delta) > 0 ? `<span class="muted small">+${money(c.price_delta)}</span>` : `<span class="free">${g.option_choices.some((x) => Number(x.price_delta) > 0) ? "Incluido" : "+$0.00"}</span>`}</label>`).join("")}
    ${g.option_choices.every((c) => !Number(c.price_delta)) ? `<p class="freenote">🎁 Cualquier opción, sin recargo adicional.</p>` : ""}</fieldset>`;
  }).join("");
  const add = box.querySelector(".opt-add");
  const addTxt = "Agregar al pedido";
  const picked = (g) => (pickN(g) ? 0 : Number(box.querySelector(`input[name="g${g.id}"]:checked`)?.value || 0));
  const qsum = (g) => Object.values(qc[g.id] || {}).reduce((a, b) => a + b, 0);
  const qOpts = () => gs.filter(pickN).flatMap((g) => g.option_choices.flatMap((c) => Array(qc[g.id]?.[c.id] || 0).fill(c.id)));
  const pUnits = (g) => perUnits(g, gs, qOpts());
  const pKey = (g, u) => `${g.id}:${u.c}#${u.i}`;
  // grupos que aplican según lo elegido (el endulzante aparece solo si la bebida lo lleva)
  // lo elegido incluye las unidades de los grupos "elige N" (ej.: las 2 bebidas del pack), igual que en la API
  const live = () => {
    const ch = gs.filter((g) => !g.only_if).flatMap((g) => pickN(g)
      ? Object.entries(qc[g.id] || {}).filter(([, q]) => q > 0).map(([c]) => Number(c))
      : [picked(g)]).filter(Boolean);
    return gs.filter((g) => applies(g, ch));
  };
  const sync = () => {
    const on = live();
    let falta = 0, perMiss = 0, revealed = null, completed = null;
    gs.forEach((g) => {
      const fs = box.querySelector(`[data-g="${g.id}"]`), show = on.includes(g);
      if (pickN(g)) {
        const n = pickN(g), sum = qsum(g), left = n - sum; falta += left;
        if (left === 0 && opened && !doneG.has(g.id)) completed = fs;
        if (left === 0) doneG.add(g.id); else doneG.delete(g.id);
        fs.querySelector(".qleft").innerHTML = left > 0 ? `Te ${left === 1 ? "falta" : "faltan"} <b>${left}</b> de ${n}` : `<span class="qok">✓ Listo: ${n} de ${n}</span>`;
        fs.querySelectorAll(".qrow").forEach((r) => {
          const q = qc[g.id][r.dataset.c] || 0;
          r.querySelector(".qc").textContent = q; r.classList.toggle("on", q > 0);
          r.querySelector('[data-q="-"]').disabled = q === 0; r.querySelector('[data-q="+"]').disabled = left === 0;
        });
        return;
      }
      if (perGroup(g, gs)) {
        const us = pUnits(g), sig = us.map((u) => pKey(g, u)).join("|"), rows = fs.querySelector(".per-rows");
        if (rows.dataset.sig !== sig) {
          rows.dataset.sig = sig;
          rows.innerHTML = us.map((u) => { const k = pKey(g, u), same = us.filter((x) => x.c === u.c).length > 1; return `<div class="per-row"><b>${esc(cName(choiceOf(u.c)))}${same ? ` ${u.i}` : ""}</b><div class="per-chips">${g.option_choices.map((c) => `<label class="per-chip"><input type="radio" name="${k}" value="${c.id}"${sw[k] === c.id ? " checked" : ""}><span>${esc(cName(c))}</span></label>`).join("")}</div></div>`; }).join("");
          rows.querySelectorAll("input").forEach((i) => (i.onchange = () => { sw[i.name] = Number(i.value); sync(); }));
        }
        const showP = us.length > 0;
        if (fs.hidden === showP) { fs.hidden = !showP; if (showP) { fs.animate?.([{ opacity: 0 }, { opacity: 1 }], 200); revealed = fs; } }
        if (g.required) perMiss += us.filter((u) => !sw[pKey(g, u)]).length;
        return;
      }
      if (fs.hidden === show) { fs.hidden = !show; if (show) { fs.animate?.([{ opacity: 0 }, { opacity: 1 }], 200); revealed = fs; } }
      if (!show) fs.querySelectorAll("input").forEach((i) => (i.checked = false));
    });
    add.disabled = falta > 0 || perMiss > 0 || on.some((g) => !pickN(g) && !perGroup(g, gs) && g.required && !picked(g));
    // Si aparece un grupo nuevo (ej.: el endulzante al elegir Cold Brew), baja solo hasta él (Boris, 14 dic)
    // Al completar un grupo (ej.: las 4 latas del Combo Familiar), baja al siguiente que esté a la vista
    let nextFs = null;
    if (completed && !revealed) { let n = completed.nextElementSibling; while (n && n.hidden) n = n.nextElementSibling; nextFs = n || add; }
    const goTo = revealed || nextFs;
    if (goTo && opened) setTimeout(() => goTo.scrollIntoView({ behavior: "smooth", block: goTo === revealed ? "center" : "start" }), 80);
    add.textContent = falta > 0 ? `Elige ${falta} más para agregar` : perMiss > 0 ? `Elige el endulzante de ${perMiss === 1 ? "1 bebida" : `${perMiss} bebidas`}` : addTxt;
  };
  box.querySelectorAll("input").forEach((i) => (i.onchange = sync));
  box.querySelectorAll(".qrow [data-q]").forEach((b) => (b.onclick = () => {
    const g = b.closest("[data-g]").dataset.g, c = b.closest(".qrow").dataset.c;
    qc[g][c] = Math.max(0, (qc[g][c] || 0) + (b.dataset.q === "+" ? 1 : -1)); sync();
  }));
  let opened = false; const doneG = new Set(); sync(); opened = true;
  add.onclick = () => {
    const ids = live().flatMap((g) => pickN(g)
      ? g.option_choices.flatMap((c) => Array(qc[g.id][c.id] || 0).fill(c.id))
      : perGroup(g, gs) ? pUnits(g).map((u) => sw[pKey(g, u)])
      : [picked(g)]).filter(Boolean);
    box.hidden = true;
    changeQty(ids.length ? `${p.id}:${ids.join(".")}` : String(p.id), 1);
    { const nm = lineName(ids.length ? `${p.id}:${ids.join(".")}` : String(p.id)); toast(S("added", `${nm} agregado`, { name: nm })); }
  };
  box.querySelector(".opt-close").onclick = () => (box.hidden = true);
  box.hidden = false;
  // siempre empieza desde arriba (Boris, 14 dic)
  box.scrollTop = 0; box.querySelector(".modal-card").scrollTop = 0; box.querySelector(".opt-body").scrollTop = 0;
  (box.querySelector("input") || box.querySelector('.qrow [data-q="+"]'))?.focus({ preventScroll: true });
}

function renderCart() {
  syncPk();
  const n = [...state.cart.values()].reduce((a, b) => a + b, 0);
  const lines = [...state.cart].map(([k, q]) => {
    const p = product(keyId(k)), left = leftToday(p), nm = lineName(k);
    const cut = dealCut(k);
    return `<div class="cline"><span class="nm">${esc(nm)}${cut ? `<small class="deal-tag">1 a precio especial (${moneyEs(linePrice(k) - cut)})</small>` : ""}</span><span class="tabnum">${money(linePrice(k) * q - cut)}</span>
      <div class="qty"><button type="button" data-c="-" data-id="${k}" aria-label="Quitar uno de ${esc(nm)}">−</button><span>${q}</span><button type="button" data-c="+" data-id="${k}" aria-label="Agregar uno de ${esc(nm)}"${left != null && qtyOf(p.id) >= left ? " disabled" : ""}>+</button></div>
      <button class="rm" type="button" data-c="x" data-id="${k}">Quitar</button></div>`;
  });
  $("#cartLines").innerHTML = lines.length
    ? lines.join("") + (state.acct?.rewards_available ? `<p class="reward-note">🎁 Tienes un postre sorpresa: actívalo al pagar si lo quieres en este pedido.</p>` : "")
    : `<img class="cart-lati" src="/assets/lati/lati.webp" alt="" width="72" height="72" loading="lazy" decoding="async" onerror="this.remove()">` + S("cart_empty", `<div class="cart-empty"><b>Tu pedido está vacío</b><span class="muted small">Agrega algo rico del menú para empezar.</span></div>`);
  // Subtotal fuera de la lista: siempre a la vista junto al botón, aunque haya muchos productos
  $("#cartSum").innerHTML = lines.length
    ? `<div class="line total"><span>Subtotal</span><span class="tabnum">${money(subtotal())}</span></div><p class="muted small" style="margin:0">Envío desde ${moneyEs(Number(state.cfg?.fee?.base ?? 2))}; el valor exacto sale con tu ubicación.</p>${freeShipHint(subtotal())}${milCartLine()}` : "";
  renderMilNote();
  $("#goCheckout").disabled = !n;
  $("#goCheckout").textContent = n ? `Continuar · ${money(subtotal())}` : "Continuar";
  $("#mbCount").textContent = n; $("#mbTotal").textContent = money(subtotal());
  $("#cartCount").textContent = n; $("#cartCount").hidden = !n;
  $("#mobileBar").hidden = !n || !$("#checkout").hidden;
  renderRepeat();
  renderUpsell();
  renderSummary();
}

// ---------- sugerencia en el carrito ("¿Le sumas…?") ----------
// Regla simple por ahora (y elección al azar dentro del grupo) para ir aprendiendo:
// sin bebida → una bebida; con bebida pero sin antojo → un antojo; con ambos → una lata.
// Cada sugerencia mostrada y cada una agregada se guarda en upsell_events.
const UPSELL_RULES = [["sin_bebida", /bebida/i], ["sin_antojo", /antojo/i], ["sin_can", /^cans?$/i]];
const upsellSeen = new Set();
let upsellPick = null; // { rule, id }
function visitorId() {
  try { let v = localStorage.getItem("tbs_vid"); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("tbs_vid", v); } return v; }
  catch { return "anon"; }
}
function logUpsell(action, pick) {
  const cart = [...new Set([...state.cart.keys()].map(keyId))];
  sb.from("upsell_events").insert({ visitor: visitorId(), action, suggested_id: pick.id, rule: pick.rule, cart }).then(() => {}, () => {});
}
function chooseUpsell() {
  const ids = new Set([...state.cart.keys()].map(keyId));
  const catOf = (p) => state.cats.find((c) => c.id === p.category_id)?.name || "";
  const inCart = [...ids].map(product).filter(Boolean);
  // Pedido que ya llega al mínimo y aún no usa el precio especial: se sugiere un complemento a ese precio
  // (primero una bebida si no lleva; si ya lleva, unas mini)
  if (addonMin() > 0 && !addonDeal() && rawSubtotal() >= addonMin() - 1e-9) {
    const ok = (p) => Number(p.addon_price) > 0 && Number(p.addon_price) < Number(p.price) && !ids.has(p.id) && !groupsOf(p.id).length && leftToday(p) !== 0;
    const hasDrink = inCart.some((p) => /bebida/i.test(catOf(p)));
    const pool = state.products.filter((p) => ok(p) && (hasDrink ? !/bebida/i.test(catOf(p)) : /bebida/i.test(catOf(p))));
    const any = pool.length ? pool : state.products.filter(ok);
    if (any.length) {
      if (upsellPick?.rule === "complemento" && any.some((p) => p.id === upsellPick.id)) return upsellPick;
      return (upsellPick = { rule: "complemento", id: any[Math.floor(Math.random() * any.length)].id });
    }
  }
  for (const [rule, re] of UPSELL_RULES) {
    if (inCart.some((p) => re.test(catOf(p)))) continue;
    const pool = state.products.filter((p) => re.test(catOf(p)) && !ids.has(p.id) && Number(p.price) > 0 && !p.lead_hours && leftToday(p) !== 0);
    if (!pool.length) continue;
    if (upsellPick?.rule === rule && pool.some((p) => p.id === upsellPick.id)) return upsellPick;
    return (upsellPick = { rule, id: pool[Math.floor(Math.random() * pool.length)].id });
  }
  return null;
}
function bakerHint() {
  let no = false; try { no = sessionStorage.getItem("tbs_no_baker") === "1"; } catch {}
  if (no || state.cart.size !== 1) return null;
  const [[k, q]] = [...state.cart], p = product(keyId(k));
  if (q !== 1 || !p || !isCans(p)) return null;
  const combo = state.products.find((x) => isComboCat(state.cats.find((c) => c.id === x.category_id)) && /baker|lata \+ bebida|favorita/i.test(x.name));
  return combo ? { k, combo } : null;
}
function renderUpsell() {
  const box = $("#upsell"); if (!box) return;
  const bh = bakerHint();
  if (bh) {
    box.innerHTML = `<div class="baker-hint"><p>Con una bebida fría te sale como <b>${esc(bh.combo.name.split("·")[0].trim())}</b> en <b class="tabnum">${money(bh.combo.price)}</b>.</p><button type="button" class="btn small" data-bk="yes">Sumar bebida</button><button type="button" class="bk-no" data-bk="no">No, gracias</button></div>`;
    return;
  }
  const pick = state.cart.size ? chooseUpsell() : null;
  if (!pick) { box.innerHTML = ""; return; }
  const p = product(pick.id), deal = pick.rule === "complemento";
  // Aviso del precio especial para pedidos que aún no llegan al mínimo
  const left = addonMin() - rawSubtotal();
  const tip = !deal && !addonDeal() && addonMin() > 0 && left > 0 && left <= 6 && state.products.some((x) => Number(x.addon_price) > 0)
    ? `<p class="up-tip">Te faltan <b>${moneyEs(left)}</b> para llevar una bebida o unas mini a precio especial.</p>` : "";
  const price = deal ? `<s class="muted">${money(p.price)}</s> <b class="deal-price">${money(p.addon_price)}</b>` : money(p.price);
  box.innerHTML = `<div class="upsell${deal ? " deal" : ""}"><span class="up-k">${deal ? "Precio especial por tu pedido" : "¿Le sumas?"}</span><div class="up-row">${p.image_url ? `<img src="${esc(media(p.image_url))}" alt="" loading="lazy">` : ""}<div class="up-tx"><b>${esc(p.name)}</b><span class="tabnum">${price}</span></div><button type="button" class="btn small" data-up="${p.id}">+ Agregar</button></div>${tip}</div>`;
  const key = `${pick.rule}:${pick.id}`;
  if (!upsellSeen.has(key)) { upsellSeen.add(key); logUpsell("shown", pick); }
}
$("#upsell")?.addEventListener("click", (e) => {
  const bk = e.target.closest("[data-bk]");
  if (bk) {
    const bh = bakerHint(); if (!bh) return;
    if (bk.dataset.bk === "no") { try { sessionStorage.setItem("tbs_no_baker", "1"); } catch {} renderUpsell(); return; }
    // cambia la lata suelta por el combo: el cliente elige su lata y su bebida en la ventana del combo
    changeQty(bh.k, -1); openPicker(bh.combo); return;
  }
  const b = e.target.closest("[data-up]"); if (!b || !upsellPick) return;
  const id = Number(b.dataset.up); logUpsell("added", upsellPick);
  if (groupsOf(id).length) openPicker(product(id)); else changeQty(String(id), 1);
});
$("#cartLines").addEventListener("click", (e) => {
  const b = e.target.closest("[data-c]"); if (!b) return;
  const k = b.dataset.id;
  changeQty(k, b.dataset.c === "+" ? 1 : b.dataset.c === "-" ? -1 : -(state.cart.get(k) || 0));
});
const isMobile = () => matchMedia("(max-width: 899px)").matches;
// ---------- Repetir tu último pedido (barra de abajo en el celular, con el carrito vacío) ----------
async function loadRepeat() {
  let token = null; try { token = localStorage.getItem("tbs_ultimo_pedido"); } catch {}
  if (!token && !state.signedIn) return;
  try {
    const { data } = await sb.rpc("reorder_items", { p_token: token || null });
    const lines = [];
    for (const it of data?.items || []) {
      const p = product(it.product_id);
      if (!p || leftToday(p) === 0 || p.block_note) continue;
      const k = String(p.id) + (it.choices?.length ? ":" + it.choices.join(".") : "");
      if (!validKey(k)) continue;
      const prev = lines.find((l) => l[0] === k); if (prev) prev[1] += it.quantity; else lines.push([k, Math.min(50, it.quantity)]);
    }
    state.repeat = lines.length ? lines : null;
  } catch { state.repeat = null; }
  renderRepeat();
}
function renderRepeat() {
  const bar = $("#repeatBar"); if (!bar) return;
  const show = !!state.repeat && !state.cart.size && $("#checkout").hidden;
  bar.hidden = !show;
  if (show) $("#rbTotal").textContent = money(state.repeat.reduce((s, [k, q]) => s + linePrice(k) * q, 0));
}
$("#repeatBar")?.addEventListener("click", () => {
  if (!state.repeat) return;
  for (const [k, q] of state.repeat) changeQty(k, q);
  toast("Agregamos tu último pedido 🤎");
  openCart();
});

function openCart() {
  track("carrito", { value: rawSubtotal() });
  if (!$("#checkout").hidden) backToMenu();
  if (isMobile()) { $("#cart").classList.add("open"); $("#cartScrim").hidden = false; }
  else { $("#cart").scrollIntoView({ behavior: "smooth", block: "start" }); $("#cart").animate([{ boxShadow: "0 0 0 4px rgb(198 138 78 / .5)" }, { boxShadow: "0 0 0 0 transparent" }], 900); }
}
function closeCart() { $("#cart").classList.remove("open"); $("#cartScrim").hidden = true; }
function backToMenu() {
  $("#checkout").hidden = true; $(".layout").hidden = false; $(".intro").hidden = false; document.body.classList.remove("in-checkout"); renderCart(); scrollTo(0, 0);
}
$("#mobileBar").onclick = openCart;
$("#cartBtn").onclick = openCart;
$("#closeCart").onclick = closeCart;
$("#cartScrim").onclick = closeCart;
$("#goCheckout").onclick = () => { closeCart(); openCheckout(); };
$("#backToMenu").onclick = backToMenu;

// ---------- checkout ----------
let mapCtl = null;
function openCheckout() {
  // llegó desde el recordatorio de una fecha especial: el pedido ya va como regalo
  try { if (sessionStorage.getItem("tbs_regalo") === "1") { sessionStorage.removeItem("tbs_regalo"); if (!$("#isGift").checked) { $("#isGift").checked = true; $("#isGift").dispatchEvent(new Event("change")); } } } catch {}
  $("#cart").classList.remove("open");
  $(".layout").hidden = true; $(".intro").hidden = true; $("#checkout").hidden = false; $("#mobileBar").hidden = true;
  document.body.classList.add("in-checkout");
  scrollTo(0, 0);
  track("checkout", { value: rawSubtotal(), data: { items: [...state.cart.values()].reduce((a, b) => a + b, 0), cuenta: !!state.acct } });
  const c = state.cfg;
  // cuándo
  $("#whenNow").disabled = !c.open_now;
  $("#nowHint").textContent = c.open_now ? "Te mostramos la hora estimada" : (c.next_open ? `Ahora no: abrimos ${whenLabel(c.next_open)} a las ${c.next_open.time}` : "Ahora no estamos atendiendo");
  const leadNames = [...new Set([...state.cart.keys()].filter((k) => product(keyId(k)).lead_hours > 0).map((k) => product(keyId(k)).name))];
  // Lanzamientos (menos de 24 h): «se agenda desde mañana»; dulces enteros: «24 h de anticipación»
  const leadPhrase = () => {
    const ps = [...new Set([...state.cart.keys()].map((k) => product(keyId(k))).filter((p) => p.lead_hours > 0))];
    const day = ps.filter((p) => p.lead_hours >= 24).map((p) => p.name), soon = ps.filter((p) => p.lead_hours < 24).map((p) => p.name);
    return [day.length ? `${listNames(day)} se pide con 24 h de anticipación` : "", soon.length ? `${listNames(soon)} se agenda desde mañana` : ""].filter(Boolean).join(" y ");
  };
  const hasQuick = [...state.cart.keys()].some((k) => !product(keyId(k)).lead_hours);
  // Dulce entero (24 h) junto a cosas para ahora: se puede pedir en dos entregas
  const canSplit = leadNames.length > 0 && hasQuick && c.open_now && !c.next_day_only;
  $("#splitChoice").hidden = !canSplit;
  if (leadNames.length) {
    $("#whenNow").disabled = true;
    $("#nowHint").textContent = leadPhrase();
    $("#laterHint").textContent = "Todo junto, el día y hora que elijas";
    $("#splitHint").textContent = `Lo demás ahora y ${listNames(leadNames)} el día que elijas · 2 envíos`;
  } else { $("#laterHint").textContent = "Elige día y hora de entrega"; }
  // Por ahora (sin motorizado propio) solo se agenda desde el día siguiente
  if (c.next_day_only) {
    $("#whenNow").disabled = true;
    $("#nowHint").textContent = "Por ahora recibimos pedidos con un día de anticipación";
    $("#laterHint").textContent = "Elige el día (desde mañana) y la hora de entrega";
  }
  // Por qué la espera: todo se prepara al momento (y lo horneado, recién salido del horno)
  const slow = [...new Set([...state.cart.keys()].map((k) => product(keyId(k))).filter((p) => p && !p.lead_hours && p.prep_minutes >= 120).map((p) => p.name.replace(/\s+x\d+$/i, "").trim()))];
  $("#freshTxt").textContent = slow.length
    ? (() => { const pl = slow.length > 1 || /^rollos/i.test(slow[0]); return `${listNames(slow)} ${pl ? "salen recién hechos" : "sale recién hecho"}`; })()
    : "Lo preparamos al momento, recién hecho";
  // «Lo antes posible»: solo si alcanzamos a prepararlo y entregarlo antes de cerrar
  if (!$("#whenNow").disabled) {
    const need = needMinutes(), today = hoursFor(todayLocal(0));
    const [ch, cm] = (today?.close || "00:00").split(":").map(Number);
    const left = (new Date(localToISO(todayLocal(0), `${String(ch).padStart(2, "0")}:${String(cm).padStart(2, "0")}`)).getTime() - Date.now()) / 60000;
    if (left < need) { $("#whenNow").disabled = true; $("#nowHint").textContent = "Hoy ya no alcanzamos a prepararlo a tiempo"; }
    else $("#nowHint").textContent = `Llega hoy entre ${etaRange(new Date(Date.now() + need * 60000).toISOString(), { window: Number(c.eta_window || 30) })}`;
  }
  ($("#whenNow").disabled ? $("#whenLater") : $("#whenNow")).checked = true;
  // Si «Lo antes posible» no aplica, no se muestra: solo agendar, sin opciones que elegir
  $("#nowChoice").hidden = $("#whenNow").disabled;
  const onlyLater = $("#whenNow").disabled && $("#splitChoice").hidden;
  $("#whenChoices").hidden = onlyLater;
  $("#whenTitle").textContent = onlyLater ? "Agenda tu entrega" : "¿Cuándo lo quieres?";
  $("#schedLead").hidden = !onlyLater;
  $("#schedLead").textContent = c.next_day_only ? "Elige el día y la hora en que quieres recibirlo. Entregamos desde mañana."
    : leadNames.length ? `${leadPhrase()}. Elige el día y la hora.` : "Elige el día y la hora en que quieres recibirlo.";
  syncWhen(); fillDates();
  // pago: la última forma que usó queda marcada («Como la última vez»)
  $("#payCard").disabled = !c.card_enabled;
  $("#viaCard").disabled = !c.card_enabled;
  try { payLast = localStorage.getItem(PAY_KEY); } catch {}
  if (!["tarjeta", "qr", "banco"].includes(payLast) || (payLast === "tarjeta" && !c.card_enabled)) payLast = null;
  setVia(payLast || (c.card_enabled ? "tarjeta" : "qr"), true); zelleOn = telUSA = paySeen = false;
  // datos guardados del cliente
  try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}"); for (const k of ["cName", "cPhone", "cEmail", "address", "reference"]) if (p[k] && !$("#" + k).value) $("#" + k).value = k === "address" ? splitAddr(p[k]) : p[k]; if (p.locLabel && !state.locLabel) setLocLabel(p.locLabel); if (p.lat && !state.loc) state.loc = { lat: p.lat, lng: p.lng }; } catch {}
  OPEN.when = OPEN.addr = OPEN.data = false;
  renderAcctBox(); renderPerks(); loadSaved();
  renderRows();
  // Si la dirección se abrió incompleta, queda abierta hasta que el cliente pague: así puede escribir
  // dirección y referencia aunque el mapa ya haya llenado la dirección (antes se cerraba sola al marcar el mapa)
  if (!$("#addrPanel").hidden) OPEN.addr = true;
  // el mapa se arma solo si la dirección está a la vista; si no, el envío se calcula igual con la ubicación guardada
  if (!$("#addrPanel").hidden) setupMap(); else if (state.loc) requestQuote();
  giftFromSync();
  renderClubBox();
  renderSummary();
}

// Invitación al Club Bakers en el checkout (con cuenta y sin unirse todavía)
function renderClubBox() {
  const box = $("#clubBox"); if (!box) return;
  const show = Boolean(state.acct) && !state.club;
  box.hidden = !show; if (!show) { box.innerHTML = ""; return; }
  const wmin = Number(state.cfg?.free_ship?.welcome_min) || 0, gift = state.firstOrder && wmin > 0;
  box.innerHTML = `<p class="jm-t"><b>${gift ? "Tu primer envío puede ser GRATIS 🎁" : "Únete al Club Bakers 🤎"}</b> <span>${gift ? `Únete al Club Bakers y tu envío va por nuestra cuenta en pedidos desde ${wMin()}. Además te contamos` : "Te contamos"} antes que nadie de sabores nuevos y promos solo para bakers, por WhatsApp y correo. Sales cuando quieras.</span></p>
    <button class="btn small" type="button" id="clubJoin">Unirme al Club Bakers</button>`;
  $("#clubJoin").onclick = async (e) => { e.target.disabled = true; if (!(await joinClub())) e.target.disabled = false; };
}
document.addEventListener("click", (e) => { if (e.target.closest?.(".club-link")) { e.preventDefault(); state.signedIn ? joinClub() : openWelcome(); } });

function renderAcctBox() {
  const box = $("#acctBox"), a = state.acct;
  $("#emailRow").hidden = false;
  if (a) {
    const c = a.customer;
    if (c.full_name && !$("#cName").value) $("#cName").value = c.full_name;
    if (c.phone && !$("#cPhone").value) $("#cPhone").value = c.phone;
    if (c.address && !$("#address").value) { const [dir, loc] = String(c.address).split(LOC_SEP); $("#address").value = dir; if (loc && !state.locLabel) setLocLabel(loc); }
    if (c.reference && !$("#reference").value) $("#reference").value = c.reference;
    if (c.lat && !state.loc) { state.loc = { lat: c.lat, lng: c.lng }; if (mapCtl) mapCtl.setView(c.lat, c.lng, 18); requestQuote(); }
    box.innerHTML = `<p class="muted small" style="margin:6px 0 0">Pedido con tu cuenta de Google (${esc(c.email || "")}). Este pedido suma sellos a tu tarjeta y te avisamos cada paso a ese correo.</p>`;
    $("#emailRow").hidden = true;
    return;
  }
  if (state.guest) {
    box.innerHTML = `<p class="muted small" style="margin:6px 0 0">Pedido sin cuenta. <a href="#" id="wantGoogle">Crear cuenta y ganar ${state.cfg?.free_ship?.welcome_min > 0 ? "tu primer envío gratis" : "un postre sorpresa"}</a></p>`;
    $("#wantGoogle").onclick = (e) => { e.preventDefault(); state.guest = false; renderAcctBox(); };
    return;
  }
  // Invitación compacta a crear cuenta: no le quita protagonismo a pedir sin cuenta
  const dots = Array.from({ length: 8 }, (_, i) => i < 2 ? `<span class="on"><img src="/assets/brand/s-tinta.svg" alt=""></span>` : i === 7 ? `<span class="goal" aria-label="Postre sorpresa">🎁</span>` : `<span>${i + 1}</span>`).join("");
  box.innerHTML = `<div class="join-mini">
      <div class="join-dots" aria-hidden="true">${dots}</div>
      <p class="jm-t"><b>Gana un postre sorpresa.</b> <span>Entra con Google y te regalamos los 2 primeros sellos${state.cfg?.free_ship?.welcome_min > 0 ? `; en el Club Bakers, tu primer envío es gratis desde ${moneyEs(state.cfg.free_ship.welcome_min)}` : ""}.</span></p>
      <div class="jm-go">${googleButton("outline")}</div>
    </div>
    <p class="muted small jm-or">O pide sin cuenta, solo con estos datos:</p>`;
  try { localStorage.setItem(CART_KEY, JSON.stringify([...state.cart])); } catch {}
  mountGoogle(box, async () => { await refreshAccount(); toast("¡Listo! Ya sumas sellos con este pedido."); }, (e) => toast(e.message));
  stampAnim(box.querySelector(".join-mini"));
}
// Los 2 sellos de regalo "se ponen" uno tras otro cuando la tarjeta se ve, y se repite cada cierto tiempo
let stampTimer = null, stampObs = null;
function stampAnim(card) {
  if (!card || matchMedia("(prefers-reduced-motion: reduce)").matches) { card?.classList.add("play"); return; }
  clearInterval(stampTimer); stampObs?.disconnect();
  const play = () => { card.classList.remove("play"); void card.offsetWidth; card.classList.add("play"); };
  stampObs = new IntersectionObserver(([e]) => {
    clearInterval(stampTimer);
    if (e.isIntersecting && document.body.contains(card)) { play(); stampTimer = setInterval(play, 7000); }
  }, { threshold: 0.6 });
  stampObs.observe(card);
}

function renderPerks() {
  const box = $("#perksBox"), a = state.acct;
  if (!a) { box.innerHTML = ""; return; }
  let h = "";
  if (a.rewards_available) {
    h += `<label class="perk ready check" style="margin-top:10px"><input type="checkbox" id="useReward"><div><b>Usar mi postre sorpresa 🎁</b><span class="muted small">Márcalo y cocina agrega gratis un postre especial elegido para ti. Si no lo marcas, lo guardas para otro pedido.${a.rewards_available > 1 ? ` Tienes ${a.rewards_available}: se usa uno por pedido.` : ""}</span></div></label>`;
  }
  if (a.birthday_available) {
    h += `<label class="perk ready check" style="margin-top:10px"><input type="checkbox" id="useBday"><div><b>Usar mi regalo de cumpleaños: −$4</b><span class="muted small">Disponible una vez durante tu mes.</span></div></label>`;
  }
  box.innerHTML = h;
  $("#useReward")?.addEventListener("change", renderSummary);
  $("#useBday")?.addEventListener("change", renderSummary);
}

const listNames = (ns) => ns.length > 1 ? ns.slice(0, -1).join(", ") + " y " + ns.at(-1) : ns[0];
const isSplit = () => $("#whenSplit").checked && !$("#splitChoice").hidden;
const leadKeys = () => [...state.cart.keys()].filter((k) => product(keyId(k)).lead_hours > 0);
const quickKeys = () => [...state.cart.keys()].filter((k) => !product(keyId(k)).lead_hours);
// Productos de la primera entrega (o de todo el pedido) menos el regalo de cumpleaños
const netNow = () => { const s = isSplit() ? sumKeys(quickKeys()) : subtotal(); return Math.max(0, s - ($("#useBday")?.checked ? Math.min(4, subtotal()) : 0)); };
function syncWhen() {
  const later = $("#whenLater").checked, split = isSplit();
  $("#scheduleBox").hidden = !(later || split);
  $("#schedTimeLbl").textContent = split ? `Hora de entrega de ${listNames([...new Set(leadKeys().map((k) => product(keyId(k)).name))])}` : "Hora de entrega";
  $("#splitNote").hidden = !split;
  // la segunda entrega puede ir a otra dirección guardada (por ejemplo, la torta a casa de mamá)
  const addrs = state.saved?.addrs || [];
  $("#splitAddrBox").hidden = !split || !addrs.length;
  if (split && addrs.length) {
    const cur = $("#splitAddr").value;
    $("#splitAddrLbl").textContent = `¿Dónde entregamos ${listNames([...new Set(leadKeys().map((k) => product(keyId(k)).name))])}?`;
    $("#splitAddr").innerHTML = `<option value="">En la misma dirección del pedido</option>` + addrs.map((a) => `<option value="${a.id}">${esc(a.label)} · ${esc(a.address)}</option>`).join("");
    $("#splitAddr").value = cur;
  }
  if (split) $("#splitNote").textContent = "Pagas todo junto una sola vez. Cada entrega tiene su envío y su seguimiento.";
  fillDates(); if (state.loc) requestQuote(); else renderSummary();
}
$$('input[name="when"]').forEach((r) => r.addEventListener("change", syncWhen));

const secondAddr = () => isSplit() ? (state.saved?.addrs || []).find((a) => String(a.id) === $("#splitAddr").value) : null;
$("#splitAddr").addEventListener("change", async () => {
  const a = secondAddr(); state.quote2 = null; renderSummary();
  if (a) { try { state.quote2 = await api("cotizar", { lat: a.lat, lng: a.lng }); } catch (e) { toast(e.message); } renderSummary(); }
});
function maxLeadHours() { return Math.max(0, ...[...state.cart.keys()].map((k) => product(keyId(k)).lead_hours)); }
// Minutos para confirmar una transferencia (se suman a la hora de llegada)
const payExtra = () => ($("#payTransfer")?.checked ? Number(state.cfg.transfer_extra || 0) : 0);
// Lo que se agenda: todo el pedido, o en dos entregas solo el dulce entero
const schedKeys = () => (isSplit() ? leadKeys() : undefined);
function fillDates() {
  const opts = [], cur = $("#schedDate").value;
  for (let i = state.cfg.next_day_only ? 1 : 0; i <= 30; i++) { // se puede agendar hasta un mes antes
    const d = todayLocal(i);
    if (timesFor(d, schedKeys()).length) opts.push(`<option value="${d}">${i === 0 ? "Hoy" : i === 1 ? "Mañana" : new Date(d + "T12:00:00-05:00").toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "short", timeZone: "America/Guayaquil" })}</option>`);
  }
  $("#schedDate").innerHTML = opts.join("");
  if (cur && opts.some((o) => o.includes(`"${cur}"`))) $("#schedDate").value = cur;
  fillTimes();
}
function hoursFor(date) {
  const c = state.cfg, d = c.days?.find((x) => x.day === date);
  if (d) return d.closed ? null : d;
  return c.open_time ? { open: c.open_time, close: c.close_time } : null;
}
// Minutos desde que empezamos hasta que llega: preparación del producto más lento
// (congelado 50 / al momento 120) + trayecto del motorizado (+ 5 de margen y extras)
function needMinutes(keys = [...state.cart.keys()]) {
  const prep = Math.max(0, ...keys.map((k) => Number(product(keyId(k))?.prep_minutes) || 0));
  const travel = state.quote?.travel_min ?? 20; // sin ubicación aún: estimado
  const trx = $("#payTransfer")?.checked ? Number(state.cfg.transfer_extra || 0) : 0;
  return 5 + prep + travel + Number(state.cfg.busy_extra || 0) + trx;
}
function timesFor(date, keys) {
  const c = state.cfg, h = hoursFor(date);
  if (!h) return [];
  const [oh, om] = h.open.split(":").map(Number), [ch, cm] = h.close.split(":").map(Number);
  const need = needMinutes(keys);
  const lead = Math.max(0, ...(keys || [...state.cart.keys()]).map((k) => product(keyId(k))?.lead_hours || 0));
  const earliest = Date.now() + Math.max(need * 60000, lead * 3600000);
  // se prepara al momento: ningún día se entrega antes de abrir + preparación + trayecto
  const first = oh * 60 + om + need;
  const out = [];
  for (let m = Math.ceil(first / c.slot_minutes) * c.slot_minutes; m <= ch * 60 + cm; m += c.slot_minutes) {
    const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const at = new Date(localToISO(date, t)).getTime();
    // pausa del día: no se prepara ni se entrega mientras estamos cerrados
    if (h.break_from && h.break_to && m > hmMin(h.break_from) && m - need < hmMin(h.break_to)) continue;
    if (at >= earliest && at <= Date.now() + 30 * 86400000 - 5 * 60000) out.push(t);
  }
  return out;
}
const hmMin = (t) => { const [a, b] = String(t).split(":").map(Number); return a * 60 + b; };
function fillTimes() {
  const cur = $("#schedTime").value;
  const ts = timesFor($("#schedDate").value, schedKeys());
  const win = Number(state.cfg.eta_window || 30);
  $("#schedTime").innerHTML = ts.map((t) => `<option value="${t}">${etaRange(localToISO($("#schedDate").value, t), { window: win, exact: true })}</option>`).join("");
  if (cur && ts.includes(cur)) $("#schedTime").value = cur;
  renderSummary();
}
$("#schedDate").addEventListener("change", fillTimes);
$("#schedTime").addEventListener("change", renderSummary);

// ---------- mapa ----------
// Ambiente de pruebas: el mapa de Google no carga fuera de thebakeryside.com, así que se pone una ubicación
// de prueba (≈ 3 km de la cocina) para poder seguir hasta confirmar y ver la animación.
function pruebaLoc() {
  if (!window.TBS_PRUEBAS || state.loc) return;
  const k = state.cfg.kitchen?.lat ? state.cfg.kitchen : { lat: -2.1700, lng: -79.9000 };
  state.loc = { lat: Number(k.lat) + 0.022, lng: Number(k.lng) + 0.012 };
  state.giftLoc = true;
  setLocLabel("Ubicación de prueba");
  if ($("#address").dataset.auto === "1") { $("#address").value = ""; $("#address").dataset.auto = ""; }
  requestQuote();
}
async function setupMap() {
  if (mapCtl) { mapCtl.resize(); return; }
  if (window.TBS_PRUEBAS) setTimeout(pruebaLoc, 1500);
  const k = state.cfg.kitchen?.lat ? { lat: state.cfg.kitchen.lat, lng: state.cfg.kitchen.lng } : null;
  mapCtl = await createMap($("#map"), {
    start: state.loc, center: k, searchSlot: $("#searchSlot"),
    onPick: (lat, lng, addr) => {
      state.loc = { lat, lng };
      if ($("#isGift").checked) state.giftLoc = true;
      // La ubicación del mapa va en su propio campo; la dirección la escribe el cliente
      setLocLabel(addr || "Ubicación marcada en el mapa");
      if (state.addrPicked && state.addrPicked !== "new") { const a = state.saved?.addrs.find((x) => String(x.id) === state.addrPicked); if (a && (Math.abs(a.lat - lat) > 1e-5 || Math.abs(a.lng - lng) > 1e-5)) { state.addrPicked = "new"; $$("#savedAddr [data-addr]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.addr === "new")); $("#saveAddrBox").hidden = !state.acct; } }
      requestQuote();
    },
  });
  if (state.loc) { mapCtl.setView(state.loc.lat, state.loc.lng, 18); requestQuote(); }
}
const LOC_SEP = " · Ubicación del mapa: ";
// Direcciones y datos de factura guardados en la cuenta: se eligen con un toque
async function loadSaved() {
  state.saved = { addrs: [], invs: [] };
  if (state.acct) {
    const [a, i] = await Promise.all([
      sb.from("customer_addresses").select("*").order("is_default", { ascending: false }).order("created_at"),
      sb.from("customer_invoices").select("*").order("is_default", { ascending: false }).order("created_at"),
    ]);
    state.saved = { addrs: a.error ? [] : a.data, invs: i.error ? [] : i.data };
  }
  const { addrs, invs } = state.saved;
  const box = $("#savedAddr");
  box.hidden = !addrs.length;
  box.innerHTML = addrs.length ? `<span class="sc-lbl">Tus direcciones</span>` + addrs.map((a) => `<button type="button" class="chip-btn" data-addr="${a.id}">📍 ${esc(a.label)}</button>`).join("") + `<button type="button" class="chip-btn" data-addr="new">＋ Otra</button>` : "";
  box.querySelectorAll("[data-addr]").forEach((b) => (b.onclick = () => { if ($("#isGift").checked && b.dataset.addr !== "new") state.giftLoc = true; pickAddr(b.dataset.addr); renderRows(); }));
  $("#saveAddrBox").hidden = !state.acct;
  if (addrs.length && !state.addrPicked) pickAddr(String(addrs[0].id)); // la principal, ya lista
  const ib = $("#savedInv");
  ib.hidden = !invs.length;
  ib.innerHTML = invs.length ? `<span class="sc-lbl">A nombre de</span>` + invs.map((x) => `<button type="button" class="chip-btn" data-inv="${x.id}">🧾 ${esc(x.name.split(" ").slice(0, 2).join(" "))}</button>`).join("") + `<button type="button" class="chip-btn" data-inv="new">＋ Otro</button>` : "";
  ib.querySelectorAll("[data-inv]").forEach((b) => (b.onclick = () => pickInv(b.dataset.inv)));
  $("#saveInvBox").hidden = !state.acct || invs.length > 0;
  if (invs.length) pickInv(String(invs[0].id));
  if (isSplit()) syncWhen();
}
function pickAddr(id) {
  state.addrPicked = id;
  $$("#savedAddr [data-addr]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.addr === id));
  const a = state.saved.addrs.find((x) => String(x.id) === id);
  $("#saveAddrBox").hidden = Boolean(a) || !state.acct;
  if (!a) { $("#address").value = ""; $("#reference").value = ""; $("#address").focus(); return; }
  $("#address").value = a.address; $("#reference").value = a.reference || "";
  setLocLabel(a.loc_label || `${a.label} (guardada)`);
  state.loc = { lat: a.lat, lng: a.lng };
  if (mapCtl) mapCtl.setView(a.lat, a.lng, 18);
  requestQuote();
}
function pickInv(id) {
  $$("#savedInv [data-inv]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.inv === id));
  const x = state.saved.invs.find((v) => String(v.id) === id);
  $("#invId").value = x?.id_number || ""; $("#invName").value = x?.name || ""; $("#invEmail").value = x?.email || "";
  $("#saveInvBox").hidden = Boolean(x) || !state.acct;
}
$("#saveAddr").onchange = (e) => { $("#saveAddrLabel").hidden = !e.target.checked; if (e.target.checked) $("#saveAddrLabel").focus(); };
// después de crear el pedido: guarda la dirección o la factura nueva si el cliente lo pidió
async function saveNewOnes(body) {
  const u = await currentUser(); if (!u) return;
  const jobs = [];
  if ($("#saveAddr").checked && !$("#saveAddrBox").hidden && state.loc) {
    jobs.push(sb.from("customer_addresses").insert({ user_id: u.id, label: ($("#saveAddrLabel").value.trim() || "Casa").slice(0, 30), address: $("#address").value.trim().slice(0, 200), reference: $("#reference").value.trim() || null, loc_label: state.locLabel, lat: state.loc.lat, lng: state.loc.lng, is_default: !state.saved.addrs.length }));
  }
  if ($("#saveInv").checked && !$("#saveInvBox").hidden && body.invoice_type === "con_datos") {
    jobs.push(sb.from("customer_invoices").insert({ user_id: u.id, id_number: body.invoice_id_number, name: body.invoice_name, email: body.invoice_email, is_default: !state.saved.invs.length }));
  }
  await Promise.all(jobs).catch(() => {});
}
function setLocLabel(t) {
  state.locLabel = t; $("#locLabel").textContent = t; $("#locLabel").classList.add("set");
  // Propuesta 14 dic: la dirección (opcional) se llena sola con lo que dice el mapa, si el cliente no escribió la suya
  const a = $("#address");
  if (a && t && t !== "Ubicación marcada en el mapa" && (!a.value.trim() || a.dataset.auto === "1")) { a.value = t; a.dataset.auto = "1"; }
}
$("#address")?.addEventListener("input", () => { $("#address").dataset.auto = ""; });

// Al servidor va todo junto para que cocina y motorizado vean ambas cosas
function fullAddress() {
  // si la dirección es la que llenó el mapa, no se repite (ya va como «Ubicación del mapa»)
  const dir = ($("#address").dataset.auto === "1" ? "" : $("#address").value.trim()).slice(0, 130);
  const loc = state.locLabel && state.locLabel !== "Ubicación marcada en el mapa" ? state.locLabel : "";
  return loc ? (dir + LOC_SEP + loc).slice(0, 200) : dir;
}
const splitAddr = (a) => String(a || "").split(LOC_SEP)[0];
// Propuesta 14 dic: el GPS se toma unos segundos para ser exacto. Muestra la precisión en vivo y un círculo que se achica.
$("#locateMe").onclick = () => {
  if (!navigator.geolocation) return toast("Tu navegador no permite compartir ubicación. Busca tu dirección o mueve el mapa.");
  const btn = $("#locateMe"), wrap = $(".map-wrap");
  btn.disabled = true;
  let box = $("#gpsBox"); if (!box) { box = document.createElement("div"); box.id = "gpsBox"; box.className = "gps-box"; wrap.after(box); }
  let ring = $(".gps-ring", wrap); if (!ring) { ring = document.createElement("span"); ring.className = "gps-ring"; ring.setAttribute("aria-hidden", "true"); wrap.append(ring); }
  const GOOD = 20, MAX_MS = 10000, t0 = Date.now();
  let best = null, done = false, id = null;
  const paint = (acc, fin) => {
    const pct = Math.min(100, Math.round(((Date.now() - t0) / MAX_MS) * 100));
    ring.style.setProperty("--r", `${Math.max(14, Math.min(130, acc / 0.6))}px`); ring.hidden = !!fin && acc <= GOOD;
    box.className = `gps-box${fin ? (acc <= GOOD * 1.5 ? " ok" : " meh") : ""}`;
    box.innerHTML = fin
      ? (acc <= GOOD * 1.5 ? `<b>✓ Ubicación exacta (± ${Math.round(acc)} m)</b><span>Si el punto no está justo en la puerta, mueve el mapa un poquito.</span>`
        : `<b>Te ubicamos más o menos (± ${Math.round(acc)} m)</b><span>Mueve el mapa hasta tu puerta para que el trineo llegue directo.</span>`)
      : `<span class="gps-spin" aria-hidden="true"></span><b>Buscando tu ubicación exacta…</b><span>Precisión: ± ${acc ? Math.round(acc) + " m" : "…"} · se va afinando</span><i class="gps-bar"><i style="width:${pct}%"></i></i>`;
  };
  const finish = () => {
    if (done) return; done = true; if (id != null) navigator.geolocation.clearWatch(id); clearTimeout(timer); btn.disabled = false;
    if (!best) { box.remove(); ring.hidden = true; toast("No pudimos obtener tu ubicación. Busca tu dirección o mueve el mapa."); return; }
    state.locAcc = Math.round(best.accuracy); paint(best.accuracy, true);
    track("gps", { data: { acc: state.locAcc, ms: Date.now() - t0 } });
  };
  const timer = setTimeout(finish, MAX_MS);
  paint(0, false);
  id = navigator.geolocation.watchPosition(
    (p) => {
      if (best && p.coords.accuracy >= best.accuracy) { paint(best.accuracy, false); return; }
      best = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
      mapCtl?.setView(best.lat, best.lng, 18); paint(best.accuracy, false);
      if (best.accuracy <= GOOD && Date.now() - t0 > 2500) finish(); // ya está exacto (le damos al menos 2,5 s)
    },
    () => { if (!best) finish(); },
    { enableHighAccuracy: true, maximumAge: 0, timeout: MAX_MS },
  );
};

let quoteSeq = 0, quoteTimer;
function requestQuote() {
  clearTimeout(quoteTimer);
  $("#quoteBox").textContent = "Calculando envío…";
  quoteTimer = setTimeout(async () => {
    const my = ++quoteSeq;
    try {
      const q = await api("cotizar", { lat: state.loc.lat, lng: state.loc.lng, items: isSplit() ? cartItems(quickKeys()) : cartItems() });
      if (my !== quoteSeq) return;
      state.quote = q;
      track("ubicacion");
      track("envio", { value: shipFee(q, netNow(), true).fee, data: { km: q.distance_km, sub: rawSubtotal() } });
      renderQuote(); fillDates(); // las franjas dependen del trayecto real
    } catch (e) {
      if (my !== quoteSeq) return;
      state.quote = null;
      if (window.TBS_PRUEBAS && !/está a ([\d.,]+) km/.test(String(e.message))) {
        state.quote = { distance_km: 3, delivery_fee: 2.50, promo_fee: 0, welcome_promo_fee: 0, welcome: false, travel_min: 20, eta_if_now: new Date(Date.now() + 50 * 60000).toISOString() };
        renderQuote(); fillDates(); renderSummary(); return;
      }
      const far = String(e.message).match(/está a ([\d.,]+) km/);
      if (far) {
        const lines = [...state.cart].map(([k, q]) => `${q} × ${product(keyId(k))?.name || ""}`).join(", ");
        const w = waLink(state.cfg.whatsapp, `Hola The Bakery Side 🎄 Quiero pedir ${lines} para entregar a ${far[1]} km (${state.locLabel || "mi ubicación"}). ¿Me ayudan con el envío o puedo retirarlo en su taller?`);
        $("#quoteBox").innerHTML = `<span class="far-box"><b>Estás a ${far[1]} km de nuestro taller</b><span>Hasta allá el trineo no llega con la tarifa de la web. Escríbenos y te decimos el valor real del envío antes de pagar, o coordinamos para que lo retires en nuestro taller.</span>${w ? `<a class="btn small far-wa" href="${esc(w)}" target="_blank" rel="noopener">Consultar por WhatsApp</a>` : ""}</span>`;
      } else $("#quoteBox").innerHTML = `<span class="err">${esc(e.message)}</span>`;
      if (!OPEN.addr) { OPEN.addr = true; renderRows(); setupMap(); }
      track("error", { data: { msg: `envío: ${String(e.message).slice(0, 120)}` } });
    }
    renderSummary();
  }, 350);
}

// Envío y, solo si el pedido es para ahora con la tienda abierta, el rango de llegada
function renderQuote() {
  const q = state.quote; if (!q) return;
  if (!$("#whenNow").disabled && state.cfg.open_now && q.eta_if_now) $("#nowHint").textContent = `Llega hoy entre ${nowRange()}`;
  const now = ($("#whenNow").checked || isSplit()) && state.cfg.open_now && q.eta_if_now;
  const sh = shipFee(q, netNow(), true);
  const feeTxt = sh.promo && sh.fee === 0 ? "<b>gratis</b>" : `<b>${money(sh.fee)}</b>`;
  $("#quoteBox").innerHTML = `Envío ${feeTxt}${isSplit() ? (sh.promo ? " en la primera entrega" : " por entrega") : ""} · ${q.distance_km.toFixed(1).replace(".", ",")} km${now ? ` · ${isSplit() ? "lo de ahora " : ""}llega entre <b>${nowRange()}</b>` : ""}${state.cfg.busy_extra && now ? `<br>Hoy tenemos muchos pedidos, por eso la entrega toma un poco más.` : ""}`;
}
const nowRange = () => etaRange(new Date(new Date(state.quote.eta_if_now).getTime() + payExtra() * 60000).toISOString(), { window: Number(state.cfg.eta_window || 30) });
function laterRange() {
  if (!$("#schedTime").value) return "";
  const iso = localToISO($("#schedDate").value, $("#schedTime").value);
  const d = dayLabel(iso);
  return `${/^(Hoy|Mañana)$/.test(d) ? d.toLowerCase() : "el " + d}, ${etaRange(iso, { window: Number(state.cfg.eta_window || 30), exact: true })}`;
}

// ---------- resumen ----------
function renderSummary() {
  if (!state.cfg) return;
  if (state.quote) renderQuote(); // el envío cambia si el pedido llega al monto del envío gratis
  const split = isSplit();
  const sub = subtotal();
  const disc = $("#useBday")?.checked ? Math.min(4, sub) : 0;
  // cada entrega se cobra aparte: la primera puede tener envío gratis (monto o primer pedido); la segunda, solo por monto
  const sh1 = shipFee(state.quote, netNow(), true);
  const sh2 = split ? shipFee(secondAddr() ? state.quote2 : state.quote, sumKeys(leadKeys()), false) : null;
  const fee = sh1.fee, fee2 = sh2?.fee;
  const fees = fee != null && (!split || fee2 != null) ? fee + (split ? fee2 : 0) : null;
  const feeCell = (sh) => sh.fee == null ? "—" : sh.promo && sh.fee < sh.full - 1e-9 ? `<s class="muted">${money(sh.full)}</s> ${sh.fee > 0 ? money(sh.fee) : "Gratis"}` : money(sh.fee);
  const reward = $("#useReward")?.checked;
  const line = (k, q) => `<div class="line"><span>${q} × ${esc(lineName(k))}${split || !dealCut(k) ? "" : " (1 a precio especial)"}</span><span class="tabnum">${money(linePrice(k) * q - (split ? 0 : dealCut(k)))}</span></div>`;
  const now = state.quote?.eta_if_now && state.cfg.open_now ? `Llega entre ${nowRange()}` : "";
  let body;
  if (split) {
    body = `<p class="sum-h">Entrega 1 · ahora${now ? ` <span>${now.replace("Llega entre", "")}</span>` : ""}</p>` + quickKeys().map((k) => line(k, state.cart.get(k))).join("") +
      (reward ? `<div class="line"><span>1 × Postre sorpresa (regalo)</span><span class="tabnum">$0.00</span></div>` : "") +
      `<div class="line"><span>Envío</span><span class="tabnum">${feeCell(sh1)}</span></div>` +
      `<p class="sum-h">Entrega 2${laterRange() ? ` <span>${laterRange()}</span>` : ""}</p>` + leadKeys().map((k) => line(k, state.cart.get(k))).join("") +
      `<div class="line"><span>Envío${secondAddr() ? ` a ${esc(secondAddr().label)}` : ""}</span><span class="tabnum">${feeCell(sh2)}</span></div>`;
  } else {
    body = [...state.cart].map(([k, q]) => line(k, q)).join("") +
      (reward ? `<div class="line"><span>1 × Postre sorpresa (regalo)</span><span class="tabnum">$0.00</span></div>` : "") +
      `<div class="line"><span>Envío</span><span class="tabnum">${feeCell(sh1)}</span></div>`;
  }
  const fs = state.cfg.free_ship || {};
  const far = (sh) => sh?.promo && sh.fee > 0 ? ` Como estás a más de ${String(sh.promo === "bienvenida" ? (fs.welcome_max_km ?? fs.max_km) : fs.max_km).replace(".", ",")} km, pagas solo la diferencia.` : "";
  const shipNote = sh1.promo === "bienvenida" ? `<p class="ship-hint ok">🎁 Tu primer envío es gratis por ser del Club Bakers.${far(sh1)}</p>`
    : sh1.promo ? `<p class="ship-hint ok">🎉 Envío gratis por compras desde ${moneyEs(fs.min)}.${far(sh1)}</p>`
    : state.quote ? freeShipHint(netNow()) : "";
  const whenTxt = split ? "" : $("#whenLater").checked ? (laterRange() ? `Entrega ${laterRange()}` : "") : now;
  $("#summary").innerHTML = body +
    (disc ? `<div class="line"><span>Regalo de cumpleaños</span><span class="tabnum">−${money(disc)}</span></div>` : "") +
    `<div class="line total"><span>Total</span><span class="tabnum">${fees != null ? money(sub - disc + fees) : money(sub - disc) + " + envío"}</span></div>` +
    shipNote +
    (whenTxt && $("#whenRow").hidden ? `<p class="muted small">${whenTxt}</p>` : "");
  // Mil latitas + sellos: una tarjetita pequeña antes de pagar
  const mk = milSumando() && MIL.d ? milCart() : 0, st = stampsFor(sub - disc);
  const bits = [mk ? `Suma <b>${mk === 1 ? "1 latita" : `${mk} latitas`}</b> a Mil latitas` : "",
    state.acct ? (st > 0 ? `te da <b>${st} ${st === 1 ? "sello" : "sellos"}</b>` : `con ${moneyEs(10 - (sub - disc))} más ganas 1 sello`) : ""].filter(Boolean);
  if (bits.length) bits[0] = bits[0][0].toUpperCase() + bits[0].slice(1);
  $("#coMil").hidden = !bits.length;
  $("#coMil").innerHTML = bits.length ? `<span aria-hidden="true">✦</span><span>${bits.join(" · ")}</span>` : "";
  renderRows();
  const card = $("#payCard").checked;
  $("#payBtn").textContent = fees != null ? `${card ? "Pagar" : "Confirmar pedido de"} ${money(sub - disc + fees)}` : card ? "Pagar" : "Confirmar pedido";
  const pb = $("#payBarBtn"); if (pb) pb.textContent = $("#payBtn").textContent;
}

// ---------- extras del formulario ----------
$("#isGift").onchange = (e) => {
  const on = e.target.checked;
  $("#giftBox").hidden = !on;
  if (on) {
    // la dirección de quien compra no sirve: se marca dónde lo recibe
    if (!state.giftLoc) {
      state.buyerAddr = { address: $("#address").value, reference: $("#reference").value };
      $("#address").value = ""; $("#reference").value = "";
      if (!$("#checkout").hidden) { OPEN.addr = true; renderRows(); setupMap(); }
    }
  } else if (state.buyerAddr && !state.giftLoc) {
    if (!$("#address").value) $("#address").value = state.buyerAddr.address;
    if (!$("#reference").value) $("#reference").value = state.buyerAddr.reference;
  }
  giftFromSync(); renderRows();
  track("regalo", { again: true, data: { on } });
};
function giftFromSync() {
  // «de parte de Boris»: el primer nombre registrado (o lo que escribió en «cambiar»); «ti» solo si aún no hay nombre
  const own = ($("#cName").value.trim() || state.acct?.name || state.acct?.full_name || "").split(/\s+/)[0];
  $("#giftFromTxt").textContent = $("#giftFrom").value.trim() || own || "ti";
  const first = $("#rName").value.trim().split(/\s+/)[0];
  $("#addrTitle").textContent = $("#isGift").checked ? (first ? `¿Dónde lo recibe ${first}?` : "¿Dónde lo recibe?") : "¿Dónde lo entregamos?";
  $("#locateTxt").textContent = $("#isGift").checked ? "Usar mi ubicación" : "Usar mi ubicación actual";
}
$("#giftFromChg").onclick = () => { $("#giftFrom").hidden = false; if (!$("#giftFrom").value) $("#giftFrom").value = $("#giftFromTxt").textContent === "ti" ? "" : $("#giftFromTxt").textContent; $("#giftFrom").focus(); };
["cName", "giftFrom", "rName"].forEach((id) => $("#" + id).addEventListener("input", giftFromSync));
$("#cPhone").addEventListener("input", () => syncZelle());
["cName", "cPhone", "cEmail", "address"].forEach((id) => $("#" + id).addEventListener("change", () => renderRows()));

// ---------- resúmenes de una línea con «Cambiar» (cliente que vuelve) ----------
const OPEN = { when: false, addr: false, data: false };
const PANEL = { whenRow: ["when", "#whenPanel"], addrRow: ["addr", "#addrPanel"], dataRow: ["data", "#dataPanel"] };
function renderRows() {
  if (!state.cfg || $("#checkout").hidden) return;
  giftFromSync(); // el nombre puede llegar solo (cuenta o datos guardados) sin que el cliente lo escriba
  const gift = $("#isGift").checked;
  // Entrega: «Lo antes posible» ya elegido, con su hora
  const nowOk = $("#whenNow").checked && !$("#whenNow").disabled && $("#splitChoice").hidden;
  const wc = nowOk && !OPEN.when;
  if (wc) {
    const r = state.quote?.eta_if_now && state.cfg.open_now ? nowRange() : String($("#nowHint").textContent).replace(/^Llega hoy entre\s*/i, "");
    $("#whenRowV").textContent = `Hoy · ${r}`;
    // aclara que ya es lo más pronto posible (así nadie toca «Cambiar» buscando que llegue antes)
    $("#whenRowK").textContent = "Entrega · lo antes posible";
  }
  // Dirección: ya marcada y con envío (no aplica a un regalo sin su dirección)
  const ac = !OPEN.addr && state.loc && $("#address").value.trim() && (!gift || state.giftLoc);
  if (ac) {
    const a = state.saved?.addrs?.find((x) => String(x.id) === state.addrPicked);
    const sh = state.quote ? shipFee(state.quote, netNow(), true) : null;
    $("#addrRowK").textContent = `${gift ? `Lo recibe ${$("#rName").value.trim().split(/\s+/)[0] || "en"}` : a ? a.label : "Tu dirección"} · ${!sh ? "calculando envío…" : sh.fee === 0 ? "envío gratis" : `envío ${money(sh.fee)}`}`;
    $("#addrRowV").textContent = $("#address").value.trim();
  }
  // Tus datos
  const okMail = state.acct || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test($("#cEmail").value.trim());
  const dc = !OPEN.data && $("#cName").value.trim() && $("#cPhone").value.replace(/\D/g, "").length >= 10 && okMail;
  if (dc) {
    $("#dataRowK").textContent = gift ? "Tus datos (quien regala)" : "Tus datos";
    $("#dataRowV").textContent = `${$("#cName").value.trim()} · ${$("#cPhone").value.trim()}`;
  }
  $("#dataTitle").textContent = gift ? "Tus datos (quien regala)" : "Tus datos";
  $("#whenRow").hidden = !wc; $("#whenPanel").hidden = wc;
  $("#addrRow").hidden = !ac; $("#addrPanel").hidden = ac;
  $("#dataRow").hidden = !dc; $("#dataPanel").hidden = dc;
  $("#coRows").hidden = !wc && !ac && !dc;
  syncZelle();
}
function openPanel(row, focus) {
  const [k, sel] = PANEL[row]; OPEN[k] = true; renderRows();
  if (k === "addr") setupMap();
  $(sel).scrollIntoView({ behavior: "smooth", block: "start" });
  if (focus) setTimeout(() => focus.focus({ preventScroll: true }), 350);
}
$$("#coRows [data-open]").forEach((b) => (b.onclick = () => { track("cambiar", { again: true, data: { que: PANEL[b.dataset.open][0] } }); openPanel(b.dataset.open); }));

// ---------- forma de pago: 3 botones (tarjeta · DeUna o PeiGo · transferencia) ----------
const PAY_KEY = "tbs_pago";
let payVia = null, payLast = null;
function setVia(v, quiet) {
  if (v === "zelle" && !zelleOn) v = "tarjeta";
  if (v === "tarjeta" && $("#payCard").disabled) v = "qr";
  payVia = v;
  $("#payCard").checked = v === "tarjeta"; $("#payTransfer").checked = v !== "tarjeta";
  $$(".pay3 [data-via]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.via === v)));
  $("#payNote").textContent = (v === payLast ? "Como la última vez. " : "") +
    (v === "zelle" ? "Al confirmar te mostramos el número para enviar el Zelle." : v === "tarjeta" ? `Pagas con tu tarjeta en la ventana segura de Payphone.${zelleOn ? " Si tu tarjeta de Estados Unidos no pasa, usa Zelle." : ""}` : v === "qr" ? "Al confirmar te mostramos el QR de DeUna y el de PeiGo." : "Al confirmar te mostramos los datos de nuestras cuentas.") +
    ($("#payCard").disabled ? " El pago con tarjeta vuelve muy pronto." : "");
  if (!quiet) track("pago", { again: true, data: { metodo: v === "tarjeta" ? "tarjeta" : "transferencia", via: v } });
  syncPay();
}
$$(".pay3 [data-via]").forEach((b) => (b.onclick = () => { paySeen = true; setVia(b.dataset.via); }));
// Zelle aparece con un número de Estados Unidos o si entran desde allá. Con número de USA queda ya elegido
// (muchas tarjetas de afuera no pasan), salvo que la persona ya haya tocado otra forma de pago.
let zelleOn = false, telUSA = false, paySeen = false, desdeUSA = false;
enUSA().then((us) => { desdeUSA = us; if (us && !$("#checkout").hidden) syncZelle(); });
function syncZelle() {
  const tel = usPhone($("#cPhone").value), on = tel || desdeUSA;
  if (on === zelleOn && tel === telUSA) return;
  zelleOn = on; telUSA = tel;
  $("#viaZelle").hidden = !on; $(".pay3").classList.toggle("us", on);
  if (on && tel && !paySeen) setVia("zelle", true);
  else setVia((on || payVia !== "zelle") && payVia || "tarjeta", true);
}
$("#wantInvoice").onchange = (e) => ($("#invoiceBox").hidden = !e.target.checked);
function syncPay() { $("#transferBox").hidden = !$("#payTransfer").checked; renderQuote(); if (state.cfg) fillDates(); renderSummary(); }
$$('input[name="pay"]').forEach((r) => r.addEventListener("change", () => { track("pago", { again: true, data: { metodo: $("#payCard").checked ? "tarjeta" : "transferencia" } }); syncPay(); }));

// ---------- enviar ----------
$("#orderForm").addEventListener("submit", async (e) => {
  // desbloquea el audio con el toque de Pagar (iPhone solo deja sonar si nace de un toque) → la campanita de la animación
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC && !window.__tbsAC) window.__tbsAC = new AC(); window.__tbsAC?.resume?.(); } catch {}
  e.preventDefault();
  const err = $("#formErr"); err.textContent = "";
  track("enviar", { again: true, value: rawSubtotal() });
  const bad = (msg, el, row) => {
    err.textContent = msg; track("error", { data: { msg } });
    if (row) return openPanel(row, el);
    el?.focus();
  };
  if (!state.cart.size) return bad("Tu carrito está vacío.");
  const later = $("#whenLater").checked, split = isSplit();
  const gift = $("#isGift").checked, who = $("#rName").value.trim().split(/\s+/)[0];
  if (gift && !who) return bad("Escribe quién recibe el regalo.", $("#rName"));
  if ((later || split) && !$("#schedTime").value) return bad("Elige un día y una hora de entrega.", $("#schedDate"), "whenRow");
  if (gift && !state.giftLoc) return bad(`Marca en el mapa dónde lo recibe ${who}.`, $("#locateMe"), "addrRow");
  if (window.TBS_PRUEBAS && !state.loc) { pruebaLoc(); return bad("Pusimos una ubicación de prueba. Espera el envío y toca confirmar otra vez.", null, "addrRow"); }
  if (!state.loc) return bad("Marca tu ubicación en el mapa.", $("#locateMe"), "addrRow");
  if (!state.quote) return bad("Aún no tenemos el costo de envío para esa ubicación.", null, "addrRow");
  if (!$("#address").value.trim()) return bad("Escribe la dirección de entrega.", $("#address"), "addrRow");
  if (!$("#cName").value.trim()) return bad("Escribe tu nombre.", $("#cName"), "dataRow");
  if ($("#cPhone").value.replace(/\D/g, "").length < 10) return bad("Escribe tu WhatsApp: 0991234567, o con código de país si es de afuera (+1 305 555 1234).", $("#cPhone"), "dataRow");
  const mail = $("#cEmail").value.trim();
  if (!state.acct && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail)) return bad("Escribe tu correo para avisarte cómo va tu pedido.", $("#cEmail"), "dataRow");
  const pay = $("#payCard").checked ? "tarjeta" : "transferencia";

  const body = {
    items: split ? cartItems(quickKeys()) : cartItems(), lat: state.loc.lat, lng: state.loc.lng,
    address: fullAddress(), reference: $("#reference").value,
    scheduled_for: later ? localToISO($("#schedDate").value, $("#schedTime").value) : null,
    // dos entregas: el dulce entero va agendado como segundo pedido del mismo pago
    split: split ? { items: cartItems(leadKeys()), scheduled_for: localToISO($("#schedDate").value, $("#schedTime").value),
      ...(secondAddr() ? { lat: secondAddr().lat, lng: secondAddr().lng, address: secondAddr().address, reference: secondAddr().reference || "" } : {}) } : null,
    customer_name: $("#cName").value, customer_phone: $("#cPhone").value,
    customer_email: state.acct ? null : $("#cEmail").value.trim(),
    recipient_name: $("#isGift").checked ? $("#rName").value : null,
    recipient_phone: $("#isGift").checked && $("#rPhone").value ? $("#rPhone").value : null,
    gift_message: $("#isGift").checked ? $("#giftMsg").value : null,
    gift_from: $("#isGift").checked ? ($("#giftFrom").value.trim() || $("#cName").value.trim()) : null,
    invoice_type: $("#wantInvoice").checked ? "con_datos" : "consumidor_final",
    invoice_id_number: $("#invId").value, invoice_name: $("#invName").value, invoice_email: $("#invEmail").value,
    payment_method: pay,
    use_birthday: Boolean($("#useBday")?.checked),
    use_reward: Boolean($("#useReward")?.checked),
    ref: storedRef(),
  };
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ cName: body.customer_name, cPhone: body.customer_phone, cEmail: $("#cEmail").value.trim(), address: $("#address").value.trim(), locLabel: state.locLabel, reference: body.reference, ...state.loc })); } catch {}

  // Ambiente de pruebas: se revisa todo el formulario pero no se crea el pedido (la base es la real)
  if (window.TBS_PRUEBAS) {
    err.textContent = ""; console.log("[TBS pruebas] pedido que se enviaría:", body);
    // muestra la animación que verá el cliente al pagar (en pruebas no se crea el pedido)
    // y al terminar, lleva solo al estado del pedido (versión de prueba en /pedido?t=demo), como en la web real
    try {
      const items = [...state.cart].map(([k, q]) => ({ quantity: q, name: lineName(k), line_total: Math.round((linePrice(k) * q - dealCut(k)) * 100) / 100 }));
      const fee = shipFee(state.quote, netNow(), true).fee ?? 0, sub = items.reduce((a, i) => a + i.line_total, 0);
      sessionStorage.setItem("tbs_demo", JSON.stringify({ items, subtotal: sub, delivery_fee: fee, total: Math.round((sub + fee) * 100) / 100, eta: state.quote?.eta_if_now }));
    } catch {}
    import("./celebra.js?v=9").then((m) => m.celebrar({ name: body.customer_name, code: "BS-PRUEBA" })).then(() => { location.href = "/pedido?t=demo"; });
    return;
  }

  const btn = $("#payBtn"); btn.disabled = true; btn.textContent = "Creando tu pedido…";
  try {
    const res = await api("crear", body);
    await saveNewOnes(body);
    try { localStorage.setItem("tbs_ultimo_pedido", res.tracking_token); localStorage.removeItem(CART_KEY); localStorage.setItem(PAY_KEY, payVia === "zelle" ? "tarjeta" : payVia); } catch {}
    const milNote = !$("#milNoteBox")?.hidden && $("#milNote")?.value.trim();
    if (milNote) sb.rpc("mil_nota", { p_token: res.tracking_token, p_note: milNote }).then(() => {}, () => {});
    track("pedido", { value: res.total, data: { code: res.code, metodo: pay } });
    if (pay === "tarjeta") {
      btn.textContent = `Pagar ${money(res.total)}`; btn.disabled = false;
      openPayphone(res.payphone, `Pedido ${res.code} · Total ${money(res.total)}`, res.tracking_token);
    } else {
      // Los datos para pagar (QR o cuenta) solo se muestran a quien ya tiene un pedido
      location.href = `/pedido?t=${res.tracking_token}&pagar=1&via=${payVia === "qr" ? "deuna" : payVia === "zelle" ? "zelle" : "banco"}`;
    }
  } catch (ex) {
    btn.disabled = false; renderSummary(); err.textContent = ex.message;
    track("error", { data: { msg: `servidor: ${String(ex.message).slice(0, 120)}` } });
  }
});

init();
// precarga la animación y los sonidos para que el «crack» salga al instante
// precarga la animación de «¡Pedido confirmado!» y la imagen de Lati para que salgan sin espera
setTimeout(() => { import("./celebra.js?v=9").catch(() => {}); new Image().src = "/assets/lati/lati.webp"; }, 2500);

// Con una ventana abierta (opciones de un combo, pago, bienvenida) o el carrito abierto en el celular,
// el fondo no se mueve: solo se desplaza la ventana.
{
  const lockers = [...document.querySelectorAll(".modal"), $("#cartScrim")].filter(Boolean);
  const sync = () => document.documentElement.classList.toggle("noscroll", lockers.some((el) => !el.hidden));
  const mo = new MutationObserver(sync);
  lockers.forEach((el) => mo.observe(el, { attributes: true, attributeFilter: ["hidden"] }));
  sync();
}

// Barra fija de pago en el celular: el botón real queda al final de un formulario largo.
// Se ve en el checkout mientras el botón real no está en pantalla; tocarla envía el mismo formulario.
{
  const bar = $("#payBar"), real = $("#payBtn");
  if (bar && real && "IntersectionObserver" in window) {
    let realVisible = false;
    const sync = () => { bar.hidden = realVisible || $("#checkout").hidden || !window.matchMedia("(max-width: 899px)").matches; };
    new IntersectionObserver((es) => { realVisible = es.some((e) => e.isIntersecting); sync(); }).observe(real);
    new MutationObserver(sync).observe($("#checkout"), { attributes: true, attributeFilter: ["hidden"] });
    $("#payBarBtn").onclick = () => $("#orderForm").requestSubmit(real);
    sync();
  }
}

// Horario siempre al día: si la pestaña quedó abierta (por ejemplo desde antes del cierre), la tienda vuelve a
// preguntar el horario cada 5 minutos y al volver a la pestaña. Si cerramos, «Lo antes posible» se apaga y pasa a «Agendar».
{
  let last = Date.now();
  async function refreshHours() {
    last = Date.now();
    try {
      const c = await api("config");
      const was = state.cfg?.open_now;
      state.cfg = { ...state.cfg, open_now: c.open_now, next_open: c.next_open, days: c.days, open_time: c.open_time, close_time: c.close_time, break_from: c.break_from, break_to: c.break_to, store_open: c.store_open };
      renderStatus(state.cfg);
      if (was !== c.open_now && !$("#checkout").hidden) {
        $("#whenNow").disabled = !c.open_now;
        $("#nowHint").textContent = c.open_now ? "Te mostramos la hora estimada" : (c.next_open ? `Ahora no: abrimos ${whenLabel(c.next_open)} a las ${c.next_open.time}` : "Ahora no estamos atendiendo");
        if (!c.open_now && $("#whenNow").checked) { $("#whenLater").checked = true; $("#whenLater").dispatchEvent(new Event("change", { bubbles: true })); }
        renderSummary();
      }
    } catch {}
  }
  setInterval(() => { if (document.visibilityState === "visible") refreshHours(); }, 5 * 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - last > 60000) refreshHours(); });
}
