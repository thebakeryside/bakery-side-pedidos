// The Bakery Side · cotizador de Uber Direct (SOLO ambiente de pruebas, 19 dic 2026).
// Lee los últimos pedidos con envío (sesión de cocina/master), pide a /api/uber-direct (Worker) la cotización
// de cada uno y la compara con lo que se cobró y con el Uber normal pagado. No crea envíos.
import { sb, api, $, esc, money, when, toast } from "./common.js";
import { requireLogin, loginHTML } from "./auth.js";

$("#loginSlot").innerHTML = loginHTML("Cotizador de Uber Direct");
$("#logout").onclick = () => sb.auth.signOut();

const S = { kitchen: null };
// Uber normal estimado con los viajes reales de nov–dic (delivery-uber): $1,26 + $0,32 por km
const uberNormal = (km) => 1.26 + 0.32 * Number(km || 0);
const zona = (a) => { const t = String(a || "").trim(); const x = t.startsWith("·") ? t.replace(/^·\s*Ubicación del mapa:\s*/, "") : t.split(" · Ubicación del mapa: ")[0]; return x.split(",").slice(0, 2).join(",").slice(0, 60); };
const signed = (d) => `<span class="${d > 0.005 ? "up" : d < -0.005 ? "dn" : ""}">${d > 0 ? "+" : d < 0 ? "−" : ""}${money(Math.abs(d))}</span>`;

async function udQuote(lat, lng, address, value) {
  const { data } = await sb.auth.getSession();
  const r = await fetch("/api/uber-direct", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token || ""}` },
    body: JSON.stringify({ lat, lng, address, value, pickup_lat: S.kitchen.lat, pickup_lng: S.kitchen.lng, pickup_address: S.kitchen.address }),
  });
  const j = await r.json().catch(() => ({ error: `Error ${r.status}` }));
  return j;
}
const errTxt = (j) => j.code === "sin_claves" ? "Faltan las claves" : /address_undeliverable|undeliverable|outside|not.*serv|coverage/i.test(`${j.code} ${j.error}`) ? "Sin cobertura" : (j.error || "Error");

async function loadRows() {
  const n = Number($("#udN").value);
  $("#udRows").innerHTML = `<tr><td colspan="8">Cargando pedidos…</td></tr>`; $("#udSum").innerHTML = "";
  const { data: orders, error } = await sb.from("orders")
    .select("id,code,created_at,lat,lng,address,distance_km,delivery_fee,uber_cost,subtotal,total,fulfillment,status")
    .neq("fulfillment", "pickup").in("status", ["entregado", "en_camino", "listo", "preparando", "confirmado"])
    .not("lat", "is", null).order("created_at", { ascending: false }).limit(n);
  if (error) { $("#udRows").innerHTML = `<tr><td colspan="8">No se pudieron leer los pedidos: ${esc(error.message)}</td></tr>`; return; }
  const rows = orders.map((o) => ({ o, q: null }));
  const draw = () => {
    $("#udRows").innerHTML = rows.map(({ o, q }) => {
      const un = o.uber_cost != null ? Number(o.uber_cost) : uberNormal(o.distance_km);
      const ud = q && q.fee != null ? q.fee : null;
      return `<tr><td><b>${esc(o.code)}</b><br><small>${esc(when(o.created_at))}</small></td><td>${esc(zona(o.address))}</td>
        <td class="n">${Number(o.distance_km).toFixed(1)}</td><td class="n">${money(o.delivery_fee)}</td>
        <td class="n">${money(un)}${o.uber_cost != null ? "" : "<br><small>estimado</small>"}</td>
        <td class="n">${!q ? "…" : ud != null ? `<b>${money(ud)}</b>` : `<small>${esc(errTxt(q))}</small>`}</td>
        <td class="n">${ud != null ? `${signed(ud - Number(o.delivery_fee))}<br><small>vs. Uber normal ${signed(ud - un).replace(/class="(up|dn)"/, "")}</small>` : ""}</td>
        <td>${q?.duration ? `<small>~${Math.round(q.duration)} min${q.pickup_duration ? ` · recoge en ~${Math.round(q.pickup_duration)}` : ""}</small>` : ""}</td></tr>`;
    }).join("") || `<tr><td colspan="8">No hay pedidos con envío.</td></tr>`;
    const ok = rows.filter((r) => r.q?.fee != null);
    if (!ok.length) return;
    const sum = (f) => ok.reduce((a, r) => a + f(r), 0);
    const ud = sum((r) => r.q.fee), cob = sum((r) => Number(r.o.delivery_fee)), un = sum((r) => r.o.uber_cost != null ? Number(r.o.uber_cost) : uberNormal(r.o.distance_km));
    const sinCob = rows.filter((r) => r.q && r.q.fee == null && errTxt(r.q) === "Sin cobertura").length;
    $("#udSum").innerHTML = `<div><small>Uber Direct promedio</small><b>${money(ud / ok.length)}</b><small>${ok.length} cotizados</small></div>
      <div><small>Cobramos promedio</small><b>${money(cob / ok.length)}</b></div>
      <div><small>Uber normal promedio</small><b>${money(un / ok.length)}</b></div>
      <div><small>Uber Direct vs. Uber normal</small><b>${signed((ud - un) / ok.length)}</b><small>por envío</small></div>
      <div><small>Sin cobertura</small><b>${sinCob}</b><small>de ${rows.length}</small></div>`;
  };
  draw();
  // de a 3 a la vez para no saturar a Uber
  let i = 0;
  const worker = async () => { while (i < rows.length) { const r = rows[i++]; r.q = await udQuote(r.o.lat, r.o.lng, `${zona(r.o.address)}, Guayaquil, Ecuador`, r.o.subtotal).catch((e) => ({ error: e.message })); draw(); if (r.q.code === "sin_claves") { rows.forEach((x) => (x.q ||= r.q)); draw(); return; } } };
  await Promise.all([worker(), worker(), worker()]);
}

// enlace de Google Maps / WhatsApp o "lat, lng"
function parsePoint(t) {
  const m = String(t).match(/(-?\d{1,2}\.\d{3,})\s*(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}
$("#udGo").onclick = async () => {
  const p = parsePoint($("#udPoint").value);
  if (!p) return toast("No encontré las coordenadas. Pega un enlace de ubicación o «lat, lng».");
  $("#udRes").innerHTML = "Cotizando…";
  const [q, ours] = await Promise.all([udQuote(p.lat, p.lng, "Guayaquil, Ecuador"), api("cotizar", { lat: p.lat, lng: p.lng }).catch(() => null)]);
  const km = ours?.distance_km;
  $("#udRes").innerHTML = q.fee != null
    ? `Uber Direct: <b>${money(q.fee)}</b>${q.duration ? ` · ~${Math.round(q.duration)} min` : ""}${ours ? ` · Nosotros cobramos <b>${money(ours.delivery_fee)}</b> (${Number(km).toFixed(1)} km) · Uber normal ≈ ${money(uberNormal(km))}` : ""}`
    : `Uber Direct: <b>${esc(errTxt(q))}</b>${q.error && errTxt(q) !== q.error ? ` <small class="muted">(${esc(q.error)})</small>` : ""}`;
};
$("#udReload").onclick = loadRows;
$("#udN").onchange = loadRows;

requireLogin(async () => {
  try {
    const cfg = await api("config");
    S.kitchen = { lat: Number(cfg.kitchen.lat), lng: Number(cfg.kitchen.lng), address: "Callejón 2A SO, Bellavista, Guayaquil, Ecuador" };
  } catch (e) { return toast("No se pudo leer la ubicación de la cocina: " + e.message); }
  loadRows();
});
