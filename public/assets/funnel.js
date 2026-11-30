// The Bakery Side · embudo de compra de la web (funnel_events, migración 052)
// Cada paso se guarda UNA vez por sesión (salvo "error" y "salida"), sin datos personales.
// Se envía con fetch keepalive para que llegue aunque la persona cierre la pestaña o cambie de app.
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const ORDER = ["visita", "agregar", "carrito", "checkout", "ubicacion", "envio", "pago", "enviar", "pedido"];
const done = new Set();
let last = null;

function ids() {
  let v = "anon", s = "anon";
  try {
    v = localStorage.getItem("tbs_vid");
    if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("tbs_vid", v); }
  } catch { v = "anon"; }
  try {
    s = sessionStorage.getItem("tbs_sid");
    if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem("tbs_sid", s); }
    for (const k of JSON.parse(sessionStorage.getItem("tbs_steps") || "[]")) done.add(k);
  } catch { s = v + "-s"; }
  return { v, s };
}
const ID = ids();
const device = () => (matchMedia("(max-width: 860px)").matches || /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "movil" : "escritorio");

// Cuentas del equipo (y los celulares donde abrieron Cocina o Master) quedan como "de prueba": no se registra nada.
export const isTest = () => { try { return localStorage.getItem("tbs_prueba") === "1" || new URLSearchParams(location.search).has("prueba"); } catch { return false; } };
export function markTest(on = true) { try { on ? localStorage.setItem("tbs_prueba", "1") : localStorage.removeItem("tbs_prueba"); } catch {} }

function send(step, value, data) {
  if (isTest()) return;
  try {
    fetch(`${SUPABASE_URL}/rest/v1/funnel_events`, {
      method: "POST", keepalive: true,
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ visitor: ID.v, session: ID.s, step, device: device(), value: value == null ? null : Math.round(Number(value) * 100) / 100, data: data || {} }),
    }).catch(() => {});
  } catch {}
}

// track("envio", { value: 2.5 }) · track("error", { data: { msg } }) · un paso repetido en la sesión no se vuelve a guardar
export function track(step, { value = null, data = null, again = false } = {}) {
  if (ORDER.includes(step)) {
    if (ORDER.indexOf(step) > ORDER.indexOf(last ?? "")) last = step;
    if (done.has(step) && !again) return;
    done.add(step);
    try { sessionStorage.setItem("tbs_steps", JSON.stringify([...done])); } catch {}
  }
  send(step, value, data);
}

// Si la persona se va con el checkout abierto y sin pedido, se guarda en qué paso quedó.
let leftSent = false;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden" || leftSent || done.has("pedido")) return;
  if (!document.body.classList.contains("in-checkout")) return;
  leftSent = true;
  send("salida", null, { last: [...done].filter((s) => ORDER.includes(s)).sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))[0] || "checkout" });
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") leftSent = false; });
