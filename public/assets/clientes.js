// Clientes anteriores para buscar por nombre o WhatsApp (Cotizaciones).
// Junta los pedidos web y WhatsApp (los de PedidosYa no se guardan) con las cuentas de la tienda (tabla customers).
// De cada cliente guarda lo último que usó: nombre, correo, dirección, referencia y ubicación del mapa.
import { sb, esc, normPhoneEC, fold } from "./common.js";

export const MAP_SEP = " · Ubicación del mapa: ";
const shortDay = (iso) => new Date(iso).toLocaleDateString("es-EC", { day: "numeric", month: "short", timeZone: "America/Guayaquil" }).replace(/\./g, "");

export async function loadClients() {
  const rows = [];
  for (let from = 0; from < 6000; from += 1000) { // de 1000 en 1000 (límite de Supabase)
    const { data, error } = await sb.from("orders")
      .select("customer_name,customer_phone,customer_email,address,reference,lat,lng,fulfillment,status,created_at")
      .neq("status", "cancelado").order("created_at", { ascending: false }).range(from, from + 999);
    if (error) { console.warn("clientes", error.message); break; }
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const by = new Map();
  for (const o of rows) { // del más nuevo al más viejo: lo primero que se ve es lo último que usó
    const phone = normPhoneEC(o.customer_phone || ""); if (phone.replace(/\D/g, "").length < 10) continue;
    let c = by.get(phone);
    if (!c) by.set(phone, (c = { phone, name: (o.customer_name || "").trim(), names: new Set(), email: null, loc: null, count: 0, last: o.created_at }));
    c.count++;
    if (o.customer_name) c.names.add(o.customer_name.trim());
    if (!c.email && o.customer_email) c.email = o.customer_email.trim();
    if (!c.loc && o.fulfillment !== "pickup" && o.lat != null && o.lng != null) {
      const [addr, label] = String(o.address || "").split(MAP_SEP);
      c.loc = { lat: Number(o.lat), lng: Number(o.lng), addr: (addr || "").trim(), label: (label || "").trim(), ref: o.reference || "", at: o.created_at };
    }
  }
  // cuentas de la tienda: suman a quien aún no pidió (o pidió con otro nombre) y completan correo y ubicación
  const { data: accs, error: ae } = await sb.from("customers").select("full_name,phone,email,address,reference,lat,lng,created_at").limit(5000);
  if (ae) console.warn("cuentas", ae.message);
  for (const a of accs || []) {
    const phone = normPhoneEC(a.phone || ""); if (phone.replace(/\D/g, "").length < 10) continue;
    let c = by.get(phone);
    if (!c) by.set(phone, (c = { phone, name: (a.full_name || "").trim(), names: new Set(), email: null, loc: null, count: 0, last: a.created_at }));
    if (a.full_name) c.names.add(a.full_name.trim());
    if (!c.name) c.name = (a.full_name || "").trim();
    if (!c.email && a.email) c.email = a.email.trim();
    if (!c.loc && a.lat != null && a.lng != null) {
      const [addr, label] = String(a.address || "").split(MAP_SEP);
      c.loc = { lat: Number(a.lat), lng: Number(a.lng), addr: (addr || "").trim(), label: (label || "").trim(), ref: a.reference || "", at: a.created_at };
    }
  }
  const out = [...by.values()].filter((c) => c.name || c.names.size);
  for (const c of out) c.hay = fold([c.name, ...c.names].join(" "));
  return out;
}

export function findClients(list, q, kind) {
  if (kind === "phone") {
    let d = q.replace(/\D/g, ""); if (d.startsWith("593")) d = "0" + d.slice(3);
    if (d.length < 4) return [];
    return list.filter((c) => c.phone.replace(/\D/g, "").includes(d)).slice(0, 6);
  }
  const words = fold(q.trim()).split(/\s+/).filter(Boolean);
  if (!words.length || q.trim().length < 2) return [];
  return list.filter((c) => words.every((w) => c.hay.includes(w)))
    .sort((a, b) => (Number(fold(b.name).startsWith(words[0])) - Number(fold(a.name).startsWith(words[0]))) || (b.count - a.count) || (b.last > a.last ? 1 : -1))
    .slice(0, 6);
}

// Lista de sugerencias bajo un campo; onPick(cliente) al elegir con clic o Enter
export function clientAc(input, ul, kind, listP, onPick) {
  let hits = [], sel = -1;
  const close = () => { ul.hidden = true; ul.innerHTML = ""; hits = []; sel = -1; input.setAttribute("aria-expanded", "false"); };
  const draw = () => {
    ul.innerHTML = hits.map((c, i) => `<li role="option" data-i="${i}" aria-selected="${i === sel}"><b>${esc(c.name)}</b><span>${esc(c.phone)}${c.count ? ` · ${c.count} pedido${c.count > 1 ? "s" : ""} · último ${esc(shortDay(c.last))}` : " · cuenta en la web"}${c.loc ? ` · 📍 ${esc((c.loc.addr || c.loc.label).slice(0, 50))}` : ""}</span></li>`).join("");
    ul.hidden = !hits.length; input.setAttribute("aria-expanded", String(Boolean(hits.length)));
  };
  input.addEventListener("input", async () => {
    const q = input.value, list = await listP;
    if (input.value !== q) return; // ya escribió otra cosa
    hits = findClients(list, q, kind); sel = -1; draw();
  });
  input.addEventListener("keydown", (e) => {
    if (ul.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; draw(); }
    else if (e.key === "Enter" && sel >= 0) { e.preventDefault(); const c = hits[sel]; close(); onPick(c); }
    else if (e.key === "Escape") close();
  });
  ul.addEventListener("mousedown", (e) => e.preventDefault()); // que no se cierre antes del clic
  ul.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (!li) return; const c = hits[+li.dataset.i]; close(); onPick(c); });
  input.addEventListener("blur", () => setTimeout(close, 150));
}
