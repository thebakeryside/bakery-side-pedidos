// Las descripciones pueden llevar **negrita** (se ve en la tienda); fuera de la tienda van sin asteriscos.
const plainDesc = (d) => String(d || "").replace(/\*\*/g, "");
// The Bakery Side: sirve el sitio estático y, en las páginas públicas, escribe el menú dentro del HTML
// para que Google y los asistentes de IA (que no ejecutan JavaScript) vean los productos, precios y horario.
// Si algo falla, devuelve la página tal cual: nunca rompe la tienda.

const SUPABASE_URL = "https://btwuncihlkecnkjrgfhz.supabase.co";
const SUPABASE_KEY = "sb_publishable_gY5Dn9Xuw5TrhEkiL4Vtzg_nUOm1n7P"; // clave pública (la misma del navegador)
const SITE = "https://thebakeryside.com";
const TTL = 5 * 60 * 1000;

// Página → qué categorías muestra (null = todas)
const PAGES = {
  "/": null,
  "/postres-a-domicilio": null,
  "/tortas-enteras": /dulces enteros/i,
  "/regalos-dulces": /cans|chocobombs|antojos|dulces enteros/i,
  "/chocobombs": /chocobombs/i,
};

let cache = { at: 0, data: null };

// Arreglo del carrito en temporada navideña, insertado en cada página HTML desde el Worker
// (por si Cloudflare tarda en servir la versión nueva de temporada.css). Inofensivo si ya está.
const HOTFIX_CSS = '<style id="tbs-hotfix">html.xmas .shop > .layout{position:static;z-index:auto}</style>';
const withHotfix = (res) => {
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  return new HTMLRewriter().on("head", { element: (e) => e.append(HOTFIX_CSS, { html: true }) }).transform(res);
};

// ---------- fotos y video: /media/* ----------
// Sirve el bucket público «productos» de Supabase a través de la caché de Cloudflare.
// Supabase entrega cada archivo una sola vez; las siguientes visitas salen de Cloudflare,
// que no cobra transferencia. Así no se gasta el cupo de Supabase (5 GB/mes en el plan gratis).
const MEDIA_ORIGIN = `${SUPABASE_URL}/storage/v1/object/public/productos/`;
const YEAR = 31536000;
// Archivos que se reemplazan con el mismo nombre (hero.json, QR de pago y temporada navideña): caché corta.
const SHORT = /^(portada\/hero\.json|pagos\/|temporada\/)/;
const mediaURL = (u) => (typeof u === "string" && u.startsWith(MEDIA_ORIGIN) ? `${SITE}/media/${u.slice(MEDIA_ORIGIN.length)}` : u);

async function media(request, url, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  const key = decodeURIComponent(url.pathname.slice("/media/".length));
  if (!key || key.includes("..")) return new Response("No encontrado", { status: 404 });
  const short = SHORT.test(key);
  // «t» solo sirve para saltarse la caché del navegador; no debe crear una copia nueva en Cloudflare
  const q = new URLSearchParams(url.search); q.delete("t");
  const qs = q.toString() ? `?${q}` : "";
  const keyUrl = `${url.origin}/media/${encodeURI(key)}${qs}`;
  const range = request.headers.get("range");
  const store = caches.default;
  const lookup = new Request(keyUrl, { headers: range ? { range } : {} });
  let hit = await store.match(lookup);
  if (!hit) {
    const up = await fetch(MEDIA_ORIGIN + encodeURI(key) + qs);
    if (!up.ok) return new Response(up.status === 404 || up.status === 400 ? "No encontrado" : "Error", { status: up.status === 400 ? 404 : up.status, headers: { "cache-control": "no-store" } });
    const body = await up.arrayBuffer();
    const h = new Headers({
      "content-type": up.headers.get("content-type") || "application/octet-stream",
      "content-length": String(body.byteLength),
      "cache-control": short ? "public, max-age=60" : `public, max-age=${YEAR}, immutable`,
      "accept-ranges": "bytes",
      "access-control-allow-origin": "*",
    });
    for (const k of ["etag", "last-modified"]) { const v = up.headers.get(k); if (v) h.set(k, v); }
    const full = new Response(body, { status: 200, headers: h });
    const put = store.put(new Request(keyUrl), full.clone());
    if (range) { await put; hit = await store.match(lookup); } else ctx.waitUntil(put);
    if (!hit) hit = full;
  }
  return request.method === "HEAD" ? new Response(null, hit) : hit;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (n) => `$${Number(n).toFixed(2)}`;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function rest(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY } });
  if (!r.ok) throw new Error(`rest ${r.status}`);
  return r.json();
}

// Datos del menú para el HTML (14 dic): memoria del isolate → caché de Cloudflare (compartida) → Supabase.
// Si la copia está vieja se sirve igual y se refresca por detrás (la portada ya no espera a Supabase).
const DATA_KEY = "https://tbs-cache.internal/menu-data-v1";
async function loadData(ctx) {
  if (cache.data && Date.now() - cache.at < TTL) return cache.data;
  try {
    const hit = await caches.default.match(DATA_KEY);
    if (hit) {
      const j = await hit.json();
      cache = { at: j.at, data: j.data };
      if (Date.now() - j.at >= TTL && ctx) ctx.waitUntil(fetchData().catch(() => {}));
      return j.data;
    }
  } catch {}
  return fetchData();
}
async function fetchData() {
  const [cats, prods, cfg] = await Promise.all([
    rest("categories?select=id,name,sort&order=sort"),
    rest("products?select=id,name,description,price,category_id,image_url,servings,lead_hours,sort&active=eq.true&order=sort"),
    fetch(`${SUPABASE_URL}/functions/v1/api`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({ action: "config" }),
    }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const groups = cats
    .map((c) => ({ ...c, items: prods.filter((p) => p.category_id === c.id && p.name !== "Postre sorpresa") }))
    .filter((g) => g.items.length);
  cache = { at: Date.now(), data: { groups, cfg } };
  try {
    await caches.default.put(DATA_KEY, new Response(JSON.stringify(cache), { headers: { "content-type": "application/json", "cache-control": "public, max-age=86400" } }));
  } catch {}
  return cache.data;
}

// Horario semanal real (a partir de los próximos 7 días del sistema de pedidos)
function hoursSpec(cfg) {
  const days = (cfg?.days || []).slice(0, 7).filter((d) => !d.closed && d.open && d.close);
  // Días con pausa: dos tramos (antes y después de la pausa)
  return days.flatMap((d) => {
    const dayOfWeek = DAYS[new Date(`${d.day}T12:00:00-05:00`).getUTCDay()];
    const spans = d.break_from && d.break_to ? [[d.open, d.break_from], [d.break_to, d.close]] : [[d.open, d.close]];
    return spans.map(([opens, closes]) => ({ "@type": "OpeningHoursSpecification", dayOfWeek, opens, closes }));
  });
}

function jsonLd(groups, cfg) {
  const data = {
    "@context": "https://schema.org",
    "@type": "Bakery",
    "@id": `${SITE}/#bakery`,
    name: "The Bakery Side",
    url: `${SITE}/`,
    hasMenu: {
      "@type": "Menu",
      name: "Menú de The Bakery Side",
      url: `${SITE}/`,
      hasMenuSection: groups.map((g) => ({
        "@type": "MenuSection",
        name: g.name,
        hasMenuItem: g.items.map((p) => ({
          "@type": "MenuItem",
          name: p.name,
          description: plainDesc(p.description) || undefined,
          image: mediaURL(p.image_url) || undefined,
          offers: { "@type": "Offer", price: Number(p.price).toFixed(2), priceCurrency: "USD", availability: "https://schema.org/InStock" },
        })),
      })),
    },
  };
  const hours = hoursSpec(cfg);
  if (hours.length) data.openingHoursSpecification = hours;
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

// Lista sencilla para la tienda: se ve un instante mientras carga la tienda interactiva (que la reemplaza)
function menuList(groups) {
  return `<div class="ssr-menu">${groups.map((g) => `<h3 class="cat-title">${esc(g.name)}</h3><ul class="ssr-list">${g.items.map((p) =>
    `<li><span><b>${esc(p.name)}</b>${p.description ? ` <small>${esc(plainDesc(p.description))}</small>` : ""}</span><span class="tabnum">${money(p.price)}</span></li>`).join("")}</ul>`).join("")}</div>`;
}

// Tarjetas con foto para las páginas de búsqueda
function menuCards(groups) {
  return groups.map((g) => `<h2 class="lp-cat">${esc(g.name)}</h2><div class="lp-grid">${g.items.map((p) => `<a class="lp-card" href="/#cat-${g.id}">
    ${p.image_url ? `<img src="${esc(mediaURL(p.image_url))}" alt="${esc(p.name)} de The Bakery Side" loading="lazy" width="400" height="400">` : ""}
    <span class="lp-body"><b>${esc(p.name)}</b>${p.servings ? `<small>Porciones: ${esc(p.servings)}</small>` : ""}${p.description ? `<small>${esc(plainDesc(p.description))}</small>` : ""}
    <span class="lp-price">${money(p.price)}${p.lead_hours ? (p.lead_hours < 24 ? " · ¡Agenda para mañana!" : ` · pedir con ${p.lead_hours} h`) : ""}</span></span></a>`).join("")}</div>`).join("");
}

function hoursText(cfg) {
  const days = (cfg?.days || []).slice(0, 7);
  const names = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  return days.map((d) => `${names[new Date(`${d.day}T12:00:00-05:00`).getUTCDay()]}: ${d.closed ? "cerrado" : (d.break_from && d.break_to ? `${d.open} a ${d.break_from} y ${d.break_to} a ${d.close}` : `${d.open} a ${d.close}`)}`).join("; ");
}

async function llms(asset) {
  const base = await asset.text();
  const { groups, cfg } = await loadData();
  const menu = groups.map((g) => `## ${g.name}\n${g.items.map((p) => `- ${p.name} (${money(p.price)})${p.servings ? `, porciones: ${p.servings}` : ""}${p.lead_hours ? (p.lead_hours < 24 ? ", se agenda desde mañana" : `, pedir con ${p.lead_hours} h de anticipación`) : ""}${p.description ? `: ${plainDesc(p.description)}` : ""}`).join("\n")}`).join("\n\n");
  const hrs = hoursText(cfg);
  return new Response(`${base.trim()}\n\n# Horario de esta semana\n${hrs || "Consulta en la tienda"}\n\n# Menú actual (precios en USD)\n\n${menu}\n`, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}

// ---------- Uber Direct (por ahora SOLO en el ambiente de pruebas) ----------
// Cotiza, pide, consulta y cancela envíos de Uber Direct desde la Cocina. Solo personal de cocina/master.
// Claves en Cloudflare (Workers → bakery-side-pedidos → Settings → Variables and secrets):
//   UBER_DIRECT_CLIENT_ID, UBER_DIRECT_CLIENT_SECRET, UBER_DIRECT_CUSTOMER_ID.
//   UBER_DIRECT_CREAR = "si" permite pedir motorizados de verdad (cuestan dinero). Sin ella, solo se cotiza.
let uberTok = { at: 0, token: null, ttl: 0 };
const jres = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const UD = "https://api.uber.com/v1/customers/";
async function uberToken(env) {
  if (uberTok.token && Date.now() - uberTok.at < uberTok.ttl) return uberTok.token;
  const r = await fetch("https://auth.uber.com/oauth/v2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.UBER_DIRECT_CLIENT_ID, client_secret: env.UBER_DIRECT_CLIENT_SECRET, grant_type: "client_credentials", scope: "eats.deliveries" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Uber no aceptó las claves (${r.status}${j.error ? `: ${j.error}` : ""}).`);
  uberTok = { at: Date.now(), token: j.access_token, ttl: Math.max(60, (Number(j.expires_in) || 3600) - 300) * 1000 };
  return j.access_token;
}
async function uberCall(env, path, method = "GET", body = null) {
  const token = await uberToken(env);
  const r = await fetch(UD + encodeURIComponent(env.UBER_DIRECT_CUSTOMER_ID) + path, {
    method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(udError(j, r.status)); e.code = j.code || "uber_error"; throw e; }
  return j;
}
function udError(j, st) {
  const m = { address_undeliverable: "Esa dirección está fuera de la zona de Uber Direct: pídalo manual.", address_undeliverable_limited_couriers: "Ahora no hay motorizados de Uber Direct para esa zona: pídalo manual.", couriers_busy: "Uber Direct no tiene motorizados libres ahora: pídalo manual.", quote_expired: "La cotización venció. Cotice de nuevo." }[j.code];
  return m || j.message || j.code || `Uber respondió ${st}`;
}
// Personal: sesión válida de Supabase que puede leer pedidos (RLS de cocina/master)
async function staff(request) {
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const h = { apikey: SUPABASE_KEY, authorization: auth };
  const who = await fetch(`${SUPABASE_URL}/rest/v1/orders?select=id&limit=1`, { headers: h });
  const rows = who.ok ? await who.json().catch(() => []) : [];
  return rows.length ? h : null;
}
async function loadOrder(h, id) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${encodeURIComponent(id)}&select=*,order_items(name,quantity)`, { headers: h });
  const [o] = r.ok ? await r.json() : [];
  return o || null;
}
async function patchOrder(h, id, patch) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { ...h, "content-type": "application/json", prefer: "return=minimal" }, body: JSON.stringify(patch) });
  if (!r.ok) throw new Error("No se pudo guardar en el pedido: " + (await r.text()).slice(0, 200));
}
async function kitchen(h) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/settings?select=kitchen_address,kitchen_lat,kitchen_lng,whatsapp_number&limit=1`, { headers: h });
  const [k] = r.ok ? await r.json() : [];
  return k || {};
}
const e164 = (p) => { const d = String(p || "").replace(/\D/g, ""); if (!d) return ""; if (d.startsWith("593")) return "+" + d; if (d.startsWith("0")) return "+593" + d.slice(1); return d.length === 9 ? "+593" + d : "+" + d; };
const ts = (v) => (v ? new Date(v).toISOString() : null);
// Lo que guardamos del envío en el pedido (también decide si el pedido pasa a «En camino» o «Entregado»)
function udPatch(d, o) {
  const c = d.courier || null;
  const p = {
    uber_direct_id: d.id, uber_direct_status: d.status, uber_tracking_url: d.tracking_url || o.uber_tracking_url || null,
    uber_eta_pickup: ts(d.pickup_eta), uber_eta_dropoff: ts(d.dropoff_eta),
  };
  if (c) p.uber_courier = { name: c.name || null, vehicle: [c.vehicle_type, c.vehicle_make, c.vehicle_model, c.vehicle_color].filter(Boolean).join(" ") || null, plate: c.vehicle_license_plate || null, phone: c.phone_number || null, photo: c.img_href || null };
  const pin = d.dropoff?.verification_requirements?.pincode?.value;
  if (pin) p.uber_pin = String(pin);
  if (d.fee != null) { p.uber_direct_fee = Number(d.fee) / 100; p.uber_cost = Number(d.fee) / 100; p.uber_match_sure = true; }
  const now = new Date().toISOString();
  if (["pickup_complete", "dropoff"].includes(d.status) && ["confirmado", "preparando", "listo"].includes(o.status)) Object.assign(p, { status: "en_camino", picked_at: o.picked_at || now });
  if (d.status === "delivered" && o.status !== "entregado" && o.status !== "cancelado") Object.assign(p, { status: "entregado", delivered_at: now, picked_at: o.picked_at || now, delivered_by: "cocina", delivery_note: "Uber Direct" });
  return p;
}
async function uberDirect(request, env, action) {
  if (request.method !== "POST") return jres({ error: "Usa POST" }, 405);
  const h = await staff(request);
  if (!h) return jres({ error: "Solo para el equipo de cocina. Inicie sesión." }, 403);
  if (!env.UBER_DIRECT_CLIENT_ID || !env.UBER_DIRECT_CLIENT_SECRET || !env.UBER_DIRECT_CUSTOMER_ID) return jres({ error: "Faltan las claves de Uber Direct en Cloudflare.", code: "sin_claves" }, 500);
  const b = await request.json().catch(() => ({}));
  try {
    // cotizar: un pedido (order_id) o un punto suelto (lat/lng) para el cotizador de prueba
    if (action === "cotizar") {
      let q = { lat: b.lat, lng: b.lng, address: b.address, value: b.value, plat: b.pickup_lat, plng: b.pickup_lng, paddr: b.pickup_address };
      if (b.order_id) {
        const o = await loadOrder(h, b.order_id); if (!o) return jres({ error: "No encontré el pedido." }, 404);
        const k = await kitchen(h);
        q = { lat: o.lat, lng: o.lng, address: String(o.address || "").split(" · Ubicación del mapa: ")[0], value: o.subtotal, plat: k.kitchen_lat, plng: k.kitchen_lng, paddr: k.kitchen_address };
      }
      const n = (v) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
      if ([q.lat, q.lng, q.plat, q.plng].some((v) => n(v) == null)) return jres({ error: "Faltan coordenadas." }, 400);
      const j = await uberCall(env, "/delivery_quotes", "POST", {
        pickup_address: String(q.paddr || "Guayaquil, Ecuador"), dropoff_address: String(q.address || "Guayaquil, Ecuador").slice(0, 200),
        pickup_latitude: n(q.plat), pickup_longitude: n(q.plng), dropoff_latitude: n(q.lat), dropoff_longitude: n(q.lng),
        ...(Number(q.value) > 0 ? { manifest_total_value: Math.round(Number(q.value) * 100) } : {}),
      });
      return jres({ quote_id: j.id, fee: Number(j.fee) / 100, currency: j.currency || j.currency_type, duration: j.duration, pickup_duration: j.pickup_duration, dropoff_eta: j.dropoff_eta, expires: j.expires, crear: env.UBER_DIRECT_CREAR === "si" });
    }
    const o = await loadOrder(h, b.order_id); if (!o) return jres({ error: "No encontré el pedido." }, 404);
    if (action === "pedir") {
      if (env.UBER_DIRECT_CREAR !== "si") return jres({ error: "En el ambiente de prueba solo se cotiza: todavía no se piden motorizados de verdad.", code: "solo_cotizar" }, 200);
      if (o.uber_direct_id && !["canceled", "returned"].includes(o.uber_direct_status)) return jres({ error: "Este pedido ya tiene un Uber Direct." }, 409);
      if (o.fulfillment === "pickup") return jres({ error: "Es para retirar en la cocina." }, 400);
      const k = await kitchen(h);
      const name = o.recipient_name || o.customer_name, phone = e164(o.recipient_phone || o.customer_phone);
      if (!phone) return jres({ error: "El pedido no tiene teléfono de quien recibe." }, 400);
      const d = await uberCall(env, "/deliveries", "POST", {
        ...(b.quote_id ? { quote_id: String(b.quote_id) } : {}),
        pickup_name: "The Bakery Side", pickup_address: String(k.kitchen_address || "Guayaquil, Ecuador"), pickup_phone_number: e164(k.whatsapp_number),
        pickup_latitude: Number(k.kitchen_lat), pickup_longitude: Number(k.kitchen_lng), pickup_notes: `Pedido ${o.code}. Preguntar por The Bakery Side.`,
        dropoff_name: String(name || "Cliente").slice(0, 80), dropoff_phone_number: phone,
        dropoff_address: String(o.address || "").split(" · Ubicación del mapa: ")[0].slice(0, 200) || "Guayaquil, Ecuador",
        dropoff_latitude: Number(o.lat), dropoff_longitude: Number(o.lng), dropoff_notes: String(o.reference || "").slice(0, 280),
        manifest_items: (o.order_items || []).map((i) => ({ name: String(i.name).slice(0, 100), quantity: Number(i.quantity) || 1, size: "small" })),
        manifest_reference: o.code, manifest_total_value: Math.round(Number(o.subtotal || 0) * 100), external_id: o.code,
        dropoff_verification: { pincode: { enabled: true } }, undeliverable_action: "return",
      });
      const patch = { ...udPatch(d, o), uber_requested_at: new Date().toISOString() };
      await patchOrder(h, o.id, patch);
      return jres({ ok: true, patch });
    }
    if (!o.uber_direct_id) return jres({ error: "Este pedido no tiene Uber Direct." }, 400);
    if (action === "estado") {
      const d = await uberCall(env, `/deliveries/${encodeURIComponent(o.uber_direct_id)}`);
      const patch = udPatch(d, o);
      const changed = Object.keys(patch).some((k) => JSON.stringify(patch[k] ?? null) !== JSON.stringify(o[k] ?? null));
      if (changed) await patchOrder(h, o.id, patch);
      return jres({ ok: true, changed, status_changed: patch.status && patch.status !== o.status ? patch.status : null, patch });
    }
    if (action === "cancelar") {
      const d = await uberCall(env, `/deliveries/${encodeURIComponent(o.uber_direct_id)}/cancel`, "POST", {});
      await patchOrder(h, o.id, { uber_direct_status: d.status || "canceled", uber_requested_at: null });
      return jres({ ok: true });
    }
    return jres({ error: "Acción desconocida" }, 404);
  } catch (e) {
    return jres({ error: String(e.message || e), code: e.code || null }, 200);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pruebas = env.AMBIENTE === "pruebas";
    // Uber Direct: por ahora solo en el ambiente de pruebas
    const ud = url.pathname.match(/^\/api\/uber-direct(?:\/(cotizar|pedir|estado|cancelar))?\/?$/);
    if (ud) return pruebas ? uberDirect(request, env, ud[1] || "cotizar") : new Response("No encontrado", { status: 404 });
    if (!pruebas && /^\/uber-direct(\.html)?\/?$/.test(url.pathname)) return new Response("No encontrado", { status: 404 });
    if (url.pathname.startsWith("/media/")) {
      try { return await media(request, url, ctx); } catch { return Response.redirect(MEDIA_ORIGIN + url.pathname.slice(7) + url.search, 302); }
    }
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const asset = await env.ASSETS.fetch(request);
    if (request.method !== "GET" || !asset.ok) return asset;
    try {
      if (path === "/llms.txt") return await llms(asset);
      if (!(path in PAGES) || !(asset.headers.get("content-type") || "").includes("text/html")) return withHotfix(asset);
      const { groups: all, cfg } = await loadData(ctx);
      const re = PAGES[path];
      const groups = re ? all.filter((g) => re.test(g.name)) : all;
      const rw = new HTMLRewriter().on("head", { element: (e) => e.append(jsonLd(all, cfg) + HOTFIX_CSS, { html: true }) });
      if (path === "/") rw.on("#menu", { element: (e) => e.setInnerContent(menuList(groups), { html: true }) });
      else rw.on("#ssr-products", { element: (e) => e.setInnerContent(menuCards(groups), { html: true }) });
      rw.on("[data-hours]", { element: (e) => { const t = hoursText(cfg); if (t) e.setInnerContent(esc(`Nuestro horario esta semana: ${t}.`)); } });
      const res = rw.transform(asset);
      const out = new Response(res.body, res);
      out.headers.set("cache-control", "public, max-age=0, must-revalidate");
      return out;
    } catch {
      try { return withHotfix(asset); } catch { return asset; }
    }
  },
};
