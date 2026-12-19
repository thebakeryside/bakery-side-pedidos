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

// ---------- Uber Direct (SOLO ambiente de pruebas, 19 dic) ----------
// Cotiza un envío con la API de Uber Direct para comparar con lo que cobramos. Nunca crea envíos.
// Claves en Cloudflare (Workers → bakery-side-pedidos → Settings → Variables and secrets):
// UBER_DIRECT_CLIENT_ID, UBER_DIRECT_CLIENT_SECRET, UBER_DIRECT_CUSTOMER_ID. Solo personal de cocina/master.
let uberTok = { at: 0, token: null, ttl: 0 };
const jres = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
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
async function uberDirectQuote(request, env) {
  if (request.method !== "POST") return jres({ error: "Usa POST" }, 405);
  // solo personal: sesión válida de Supabase que puede leer pedidos (RLS de cocina/master)
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return jres({ error: "Inicia sesión." }, 401);
  const h = { apikey: SUPABASE_KEY, authorization: auth };
  const who = await fetch(`${SUPABASE_URL}/rest/v1/orders?select=id&limit=1`, { headers: h });
  const rows = who.ok ? await who.json().catch(() => []) : [];
  if (!rows.length) return jres({ error: "Solo para el equipo de cocina." }, 403);
  if (!env.UBER_DIRECT_CLIENT_ID || !env.UBER_DIRECT_CLIENT_SECRET || !env.UBER_DIRECT_CUSTOMER_ID) return jres({ error: "Faltan las claves de Uber Direct en Cloudflare.", code: "sin_claves" }, 500);
  const b = await request.json().catch(() => ({}));
  const n = (v) => Number.isFinite(Number(v)) ? Number(v) : null;
  const [plat, plng, dlat, dlng] = [n(b.pickup_lat), n(b.pickup_lng), n(b.lat), n(b.lng)];
  if (plat == null || plng == null || dlat == null || dlng == null) return jres({ error: "Faltan coordenadas." }, 400);
  try {
    const token = await uberToken(env);
    const r = await fetch(`https://api.uber.com/v1/customers/${encodeURIComponent(env.UBER_DIRECT_CUSTOMER_ID)}/delivery_quotes`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        pickup_address: String(b.pickup_address || "Callejón 2A SO, Bellavista, Guayaquil, Ecuador"),
        dropoff_address: String(b.address || "Guayaquil, Ecuador").slice(0, 200),
        pickup_latitude: plat, pickup_longitude: plng, dropoff_latitude: dlat, dropoff_longitude: dlng,
        ...(Number(b.value) > 0 ? { manifest_total_value: Math.round(Number(b.value) * 100) } : {}),
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return jres({ error: j.message || j.code || `Uber respondió ${r.status}`, code: j.code || "uber_error" }, 200);
    return jres({ fee: Number(j.fee) / 100, currency: j.currency || j.currency_type, duration: j.duration, pickup_duration: j.pickup_duration, dropoff_eta: j.dropoff_eta, expires: j.expires });
  } catch (e) {
    return jres({ error: String(e.message || e) }, 200);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pruebas = env.AMBIENTE === "pruebas";
    if (url.pathname === "/api/uber-direct") return pruebas ? uberDirectQuote(request, env) : new Response("No encontrado", { status: 404 });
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
