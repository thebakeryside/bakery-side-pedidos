// The Bakery Side — API pública de la tienda
// Acciones: config, cotizar, crear, crear_manual (también desde una cotización aceptada: quote_id), editar_pedido, cobrar_diferencia, ubicar, pagar, confirmar, pago_info, subir, comprobante, perfil, guardar_perfil
// El seguimiento usa la función de base de datos track_order(token).
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PAYPHONE_TOKEN = Deno.env.get("PAYPHONE_TOKEN") ?? "";
const PAYPHONE_STORE_ID = Deno.env.get("PAYPHONE_STORE_ID") ?? "";
const GOOGLE_SERVER_KEY = Deno.env.get("GOOGLE_MAPS_SERVER_KEY") ?? "";
const TZ_OFFSET_MIN = -5 * 60; // Ecuador continental, sin horario de verano

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
class UserError extends Error {}
const fail = (msg: string): never => { throw new UserError(msg); };

type Hours = { open: string; close: string; break_from?: string | null; break_to?: string | null } | null;
type Exception = { day: string; closed: boolean; open_time: string | null; close_time: string | null; note: string | null };
type Settings = {
  open_time: string; close_time: string; store_open: boolean;
  weekly_hours?: Record<string, Hours> | null; busy_until?: string | null; busy_extra_minutes?: number;
  exceptions: Exception[];
  kitchen_lat: number; kitchen_lng: number; kitchen_address: string;
  fee_base: number; fee_included_km: number; fee_per_km: number; fee_round_to: number;
  fee_break_km: number | null; fee_per_km_far: number | null;
  free_ship_min: number; free_ship_max_km: number; welcome_ship_min: number; welcome_ship_max_km?: number | null;
  max_km: number; slot_minutes: number; slot_capacity: number;
  whatsapp_number: string | null; bank_info: string | null;
  map_provider: "osm" | "google"; route_factor: number;
  eta_window_minutes?: number; transfer_extra_minutes?: number; open_lead_minutes?: number; reward_max_value?: number;
};

async function getSettings(): Promise<Settings> {
  const { data, error } = await db.from("settings").select("*").single();
  if (error) throw error;
  for (const k of ["fee_base", "fee_included_km", "fee_per_km", "fee_round_to", "max_km", "route_factor", "reward_max_value"]) {
    // numeric llega como string
    (data as Record<string, unknown>)[k] = Number((data as Record<string, unknown>)[k]);
  }
  // campos del envío en dos tramos y envío gratis (pueden venir vacíos)
  for (const k of ["fee_break_km", "fee_per_km_far", "free_ship_min", "free_ship_max_km", "welcome_ship_min", "welcome_ship_max_km"]) {
    const v = (data as Record<string, unknown>)[k];
    (data as Record<string, unknown>)[k] = v == null ? null : Number(v);
  }
  // Días especiales (feriados) de hoy en adelante; si la tabla aún no existe, se ignora
  const ex = await db.from("store_exceptions").select("*").gte("day", localDay(new Date(Date.now() - 86400000))).limit(200);
  (data as Record<string, unknown>).exceptions = ex.error ? [] : ex.data;
  return data as Settings;
}

// ---------- tiempo local (Guayaquil) ----------
const toLocal = (d: Date) => new Date(d.getTime() + TZ_OFFSET_MIN * 60000); // campos UTC = hora local
const localDay = (d: Date) => toLocal(d).toISOString().slice(0, 10);
const minutesOf = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
function localMinutes(d: Date) { const l = toLocal(d); return l.getUTCHours() * 60 + l.getUTCMinutes(); }
// Horario de un día (AAAA-MM-DD, hora de Guayaquil): excepción > horario semanal > horario general
function hoursOn(day: string, s: Settings): (Hours & { note?: string | null }) | null {
  const e = s.exceptions.find((x) => x.day === day);
  if (e) return e.closed ? null : { open: e.open_time!.slice(0, 5), close: e.close_time!.slice(0, 5), note: e.note };
  if (s.weekly_hours) {
    const dow = new Date(day + "T12:00:00Z").getUTCDay();
    const h = s.weekly_hours[String(dow)];
    if (!(h && h.open && h.close)) return null;
    // Pausa opcional dentro del día (por ejemplo, sábados y domingos de 13:00 a 15:30)
    const pause = h.break_from && h.break_to && h.break_from < h.break_to ? { break_from: h.break_from, break_to: h.break_to } : {};
    return { open: h.open, close: h.close, ...pause };
  }
  return { open: s.open_time.slice(0, 5), close: s.close_time.slice(0, 5) };
}
function isOpenAt(d: Date, s: Settings) {
  const h = hoursOn(localDay(d), s);
  if (!h) return false;
  const m = localMinutes(d);
  return m >= minutesOf(h.open) && m <= minutesOf(h.close) && !inBreak(m, h);
}
// ¿Ese minuto cae dentro de la pausa del día? (a la hora exacta de volver ya está abierto)
const inBreak = (m: number, h: Hours) => Boolean(h?.break_from && h?.break_to && m > minutesOf(h.break_from) && m < minutesOf(h.break_to));
// ¿El trabajo de ese pedido (desde que empezamos hasta que llega) se cruza con la pausa?
const crossesBreak = (start: number, end: number, h: Hours) => Boolean(h?.break_from && h?.break_to && end > minutesOf(h.break_from) && start < minutesOf(h.break_to));
const hh = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
function hoursText(d: Date, s: Settings) {
  const h = hoursOn(localDay(d), s);
  return h ? `de ${h.open} a ${h.close}${h.break_from ? ` (cerramos de ${h.break_from} a ${h.break_to})` : ""}` : "cerrado ese día";
}
// Minutos extra cuando cocina activó "más tiempo de entrega"
function busyExtra(s: Settings) {
  return s.busy_until && new Date(s.busy_until).getTime() > Date.now() ? Number(s.busy_extra_minutes ?? 30) : 0;
}

// ---------- distancia y envío ----------
function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371, r = (x: number) => x * Math.PI / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
async function routeKm(s: Settings, lat: number, lng: number): Promise<{ km: number; source: string }> {
  if (s.map_provider === "google" && GOOGLE_SERVER_KEY) {
    try {
      const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_SERVER_KEY, "X-Goog-FieldMask": "routes.distanceMeters" },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: s.kitchen_lat, longitude: s.kitchen_lng } } },
          destination: { location: { latLng: { latitude: lat, longitude: lng } } },
          travelMode: "TWO_WHEELER",
        }),
      });
      const j = await r.json();
      const m = j?.routes?.[0]?.distanceMeters;
      if (typeof m === "number") return { km: m / 1000, source: "google" };
    } catch (_) { /* respaldo abajo */ }
  }
  return { km: haversineKm(s.kitchen_lat, s.kitchen_lng, lat, lng) * s.route_factor, source: "linea_recta" };
}
// Envío = base (cubre los km incluidos) + precio por km hasta el corte + precio por km lejano después del corte
function feeFor(km: number, s: Settings) {
  const cut = s.fee_break_km != null && s.fee_break_km > 0 ? Math.max(s.fee_break_km, s.fee_included_km) : Infinity;
  const near = Math.max(Math.min(km, cut) - s.fee_included_km, 0);
  const far = Math.max(km - cut, 0);
  const raw = s.fee_base + s.fee_per_km * near + (s.fee_per_km_far ?? s.fee_per_km) * far;
  return Math.round(Math.ceil(raw / s.fee_round_to - 1e-9) * s.fee_round_to * 100) / 100;
}
// Lo que paga el cliente cuando su envío es gratis: nada hasta el tope de km; más lejos, solo la diferencia.
// El primer envío gratis puede tener su propio tope (welcome_ship_max_km); vacío = el mismo del envío gratis por monto.
const welcomeCap = (s: Settings) => Number(s.welcome_ship_max_km ?? s.free_ship_max_km ?? 0);
function promoFee(km: number, s: Settings, cap = Number(s.free_ship_max_km ?? 0)) {
  if (!(cap > 0)) return 0;
  return Math.max(0, Math.round((feeFor(km, s) - feeFor(Math.min(km, cap), s)) * 100) / 100);
}
// ¿Este pedido tiene envío gratis? net = productos menos descuentos
function shippingPromo(net: number, s: Settings, welcome: boolean): string | null {
  const min = Number(s.free_ship_min ?? 0), wmin = Number(s.welcome_ship_min ?? 0);
  if (min > 0 && net >= min - 1e-9) return "desde_monto";
  if (welcome && wmin > 0 && net >= wmin - 1e-9) return "primer_pedido";
  return null;
}
// Primer envío gratis: cliente con cuenta, dentro del Club Bakers (aceptó recibir promociones)
// y que todavía no tiene pedidos pagados
async function welcomeEligible(uid: string | null | undefined, s: Settings) {
  if (!uid || !(Number(s.welcome_ship_min ?? 0) > 0)) return false;
  const { data: c } = await db.from("customers").select("marketing_opt_in").eq("user_id", uid).maybeSingle();
  if (!c?.marketing_opt_in) return false;
  const { count, error } = await db.from("orders").select("id", { count: "exact", head: true })
    .eq("user_id", uid).in("payment_status", ["pagado", "en_revision"]);
  if (error) return false;
  return (count ?? 0) === 0;
}
const travelMinutes = (km: number) => Math.max(8, Math.round(km / 25 * 60 + 5)); // 25 km/h en ciudad + 5 min de entrega

// staff = cocina o master cotizando un pedido de WhatsApp: sin límite de distancia (siempre se puede cotizar)
async function quote(s: Settings, lat: number, lng: number, staff = false) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) fail("Marca tu ubicación en el mapa.");
  if (s.kitchen_lat == null) fail("La tienda aún no tiene configurada la ubicación de la cocina.");
  const { km, source } = await routeKm(s, lat, lng);
  if (!staff && km > s.max_km) {
    fail(`Tu ubicación está a ${km.toFixed(1)} km. Para entregas de más de ${s.max_km} km escríbenos por WhatsApp.`);
  }
  return { km: Math.round(km * 100) / 100, fee: feeFor(km, s), promo_fee: promoFee(km, s), welcome_promo_fee: promoFee(km, s, welcomeCap(s)), travel_min: travelMinutes(km), source };
}

// ---------- pedido ----------
type Item = { product_id: number; quantity: number; options?: number[] };
type Choice = { id: number; name: string; price_delta: number; active: boolean };
type Group = { id: number; name: string; required: boolean; option_choices: Choice[]; only_if?: number[] | null; pick_total?: number | null };

// Opciones de cada producto (endulzante, etc.); si las tablas aún no existen, no hay opciones
async function optionGroups(ids: number[]) {
  const m = new Map<number, Group[]>();
  // only_if: el grupo solo aplica si se eligió una de esas opciones (ej.: endulzante solo con bebidas que lo llevan)
  // pick_total: el cliente reparte N unidades entre las opciones (ej.: 12 chocobombs, cuántas de cada sabor)
  let { data, error }: { data: any[] | null; error: any } = await db.from("product_option_groups")
    .select("product_id, only_if, option_groups(id,name,required,sort,pick_total,option_choices(id,name,price_delta,active))").in("product_id", ids);
  if (error) ({ data, error } = await db.from("product_option_groups")
    .select("product_id, only_if, option_groups(id,name,required,sort,option_choices(id,name,price_delta,active))").in("product_id", ids));
  if (error) ({ data, error } = await db.from("product_option_groups")
    .select("product_id, option_groups(id,name,required,sort,option_choices(id,name,price_delta,active))").in("product_id", ids));
  if (error) return m;
  for (const r of (data ?? []) as any[]) {
    if (!r.option_groups) continue;
    if (!m.has(r.product_id)) m.set(r.product_id, []);
    m.get(r.product_id)!.push({ ...r.option_groups, only_if: r.only_if?.length ? r.only_if.map(Number) : null });
  }
  // los grupos condicionales van después de los que los activan
  for (const gs of m.values()) gs.sort((a: any, b: any) => (a.only_if ? 1 : 0) - (b.only_if ? 1 : 0) || (a.sort ?? 0) - (b.sort ?? 0));
  return m;
}

// addonMin > 0: complemento a precio especial. Si el resto del pedido suma al menos addonMin,
// UNA unidad de un producto con addon_price sale a ese precio (la de mayor ahorro). Misma regla en tienda.js.
async function priceCart(items: Item[], addonMin = 0) {
  if (!Array.isArray(items) || items.length === 0) fail("Tu carrito está vacío.");
  if (items.length > 30) fail("Demasiados productos distintos en un solo pedido.");
  const ids = items.map((i) => Number(i.product_id));
  const [{ data: prods, error }, groups] = await Promise.all([db.from("products").select("*").in("id", ids), optionGroups(ids)]);
  if (error) throw error;
  let subtotal = 0, prep = 0, lead = 0;
  const lines = items.map((i) => {
    const p = prods!.find((x) => x.id === Number(i.product_id));
    const q = Math.floor(Number(i.quantity));
    if (!p || !p.active) fail("Uno de los productos ya no está disponible. Actualiza la página.");
    if (!(q >= 1 && q <= 50)) fail("Revisa las cantidades del carrito.");
    // opciones elegidas: una por grupo; las obligatorias no pueden faltar
    const chosen = Array.isArray(i.options) ? i.options.map(Number) : [];
    const picked: { group: string; choice: string; choice_id: number }[] = [];
    let delta = 0;
    for (const g of groups.get(p!.id) ?? []) {
      // grupo por cantidad: cada unidad elegida viene repetida en options y deben sumar exactamente pick_total
      const n = Number(g.pick_total) || 0;
      if (n > 0) {
        const units = chosen.filter((c) => g.option_choices.some((x) => x.active && x.id === c));
        if (units.length !== n) fail(`Elige ${n} ${g.name.toLowerCase()} para ${p!.name} (llevas ${units.length}).`);
        for (const ch of g.option_choices) {
          const q = units.filter((c) => c === ch.id).length; if (!q) continue;
          const nm = String(ch.name).split(" · ")[0];
          picked.push({ group: g.name, choice: `${q} ${nm}`, choice_id: ch.id });
          delta += Number(ch.price_delta) * q;
        }
        continue;
      }
      if (g.only_if && !g.only_if.some((c) => chosen.includes(c))) continue; // no aplica a lo elegido
      // Endulzante por bebida (14 dic): si lo activan unidades de un grupo "por cantidad" (ej.: 2 bebidas del Combo Familiar),
      // puede venir uno por cada unidad, en el mismo orden. Uno solo sigue valiendo para todas (pedidos manuales y carritos viejos).
      const trig = g.only_if ? (groups.get(p!.id) ?? []).find((x) => Number(x.pick_total) > 0 && x.option_choices.some((c) => g.only_if!.includes(c.id))) : null;
      if (trig) {
        const units = chosen.filter((c) => g.only_if!.includes(c) && trig.option_choices.some((x) => x.id === c));
        const sws = chosen.filter((c) => g.option_choices.some((x) => x.active && x.id === c));
        if (sws.length > 1) {
          if (sws.length !== units.length) fail(`Elige ${g.name.toLowerCase()} para cada bebida de ${p!.name}.`);
          sws.forEach((sid, i) => {
            const s = g.option_choices.find((x) => x.id === sid)!, d = trig.option_choices.find((x) => x.id === units[i])!;
            const sn = String(s.name).split(" · ")[0].toLowerCase(), dn = String(d.name).split(" · ")[0];
            picked.push({ group: g.name, choice: /^sin\b/.test(sn) ? `${dn} ${sn}` : `${dn} con ${sn}`, choice_id: s.id });
            delta += Number(s.price_delta);
          });
          continue;
        }
      }
      const hits = g.option_choices.filter((c) => c.active && chosen.includes(c.id));
      if (hits.length > 1) fail(`Elige solo una opción de ${g.name.toLowerCase()} para ${p!.name}.`);
      if (!hits.length) { if (g.required) fail(`Elige ${g.name.toLowerCase()} para ${p!.name}.`); continue; }
      picked.push({ group: g.name, choice: hits[0].name, choice_id: hits[0].id });
      delta += Number(hits[0].price_delta);
    }
    const unit = Math.round((Number(p!.price) + delta) * 100) / 100;
    const line = Math.round(unit * q * 100) / 100;
    subtotal += line;
    prep = Math.max(prep, p!.prep_minutes);
    lead = Math.max(lead, p!.lead_hours);
    const name = picked.length ? `${p!.name} (${picked.map((x) => x.choice).join(", ")})` : p!.name;
    return { product_id: p!.id, name, unit_price: unit, quantity: q, line_total: line, ...(picked.length ? { options: picked } : {}) };
  });
  // Lanzamiento (tabla launches): solo las latas que quedan a precio de lanzamiento van con ese precio;
  // las demás del mismo pedido van a precio normal, en otra línea (la base cuenta solo las de precio de lanzamiento).
  const { data: launches } = await db.from("launches").select("product_id,regular_price")
    .in("product_id", ids).not("start_at", "is", null).lte("start_at", new Date().toISOString()).is("promo_ended_at", null);
  for (const L of launches ?? []) {
    const p = prods!.find((x) => x.id === L.product_id);
    if (!p) continue;
    let left = p.stock_day === localDay(new Date()) && p.stock_left !== null ? Math.max(0, Number(p.stock_left)) : 0;
    const up = Math.round((Number(L.regular_price) - Number(p.price)) * 100) / 100;
    if (!(up > 0)) continue;
    for (let i = 0; i < lines.length; i++) {
      const l: any = lines[i];
      if (l.product_id !== p.id || l._launch) continue;
      const promo = Math.min(l.quantity, left), extra = l.quantity - promo;
      left -= promo;
      l._launch = true;
      if (!extra) continue;
      const unit = Math.round((l.unit_price + up) * 100) / 100;
      const reg: any = { ...l, unit_price: unit, quantity: extra, line_total: Math.round(unit * extra * 100) / 100 };
      subtotal += Math.round(up * extra * 100) / 100;
      if (promo) { l.quantity = promo; l.line_total = Math.round(l.unit_price * promo * 100) / 100; lines.splice(i + 1, 0, reg); i++; }
      else lines[i] = reg;
    }
  }
  for (const l of lines as any[]) delete l._launch;
  if (addonMin > 0) {
    let best = -1, save = 0;
    lines.forEach((l: any, i) => {
      const p = prods!.find((x) => x.id === l.product_id);
      const ap = Number(p?.addon_price);
      if (!(ap > 0) || l.options) return;
      const sv = Math.round((l.unit_price - ap) * 100) / 100;
      if (!(sv > 0) || subtotal - l.unit_price < addonMin - 1e-9) return;
      if (sv > save) { save = sv; best = i; }
    });
    if (best >= 0) {
      const l: any = lines[best], ap = Math.round((l.unit_price - save) * 100) / 100;
      const special = { product_id: l.product_id, name: `${l.name} (precio especial)`, unit_price: ap, quantity: 1, line_total: ap };
      if (l.quantity > 1) { l.quantity -= 1; l.line_total = Math.round(l.unit_price * l.quantity * 100) / 100; lines.splice(best + 1, 0, special); }
      else lines[best] = special;
      subtotal -= save;
    }
  }
  return { lines, subtotal: Math.round(subtotal * 100) / 100, prep, lead, prods: prods! };
}

// extra = minutos para confirmar una transferencia
async function validateSchedule(s: Settings, scheduled: string | null, prep: number, lead: number, travel: number, extra = 0, staff = false) {
  const now = new Date();
  if (!s.store_open) fail("La tienda está cerrada temporalmente. Vuelve pronto.");
  // Mientras no hay motorizado propio: la tienda solo recibe pedidos para el día siguiente en adelante
  if ((s as any).next_day_only && !staff) {
    if (!scheduled) fail("Por ahora recibimos pedidos con un día de anticipación. Agenda tu entrega para mañana u otro día.");
    const w = new Date(scheduled!);
    if (!isNaN(w.getTime()) && localDay(w) <= localDay(now)) fail("Por ahora recibimos pedidos con un día de anticipación. Elige mañana u otro día.");
  }
  // Minutos desde que empezamos hasta que llega: preparación (congelado 50 / al momento 120) + motorizado
  const need = 5 + prep + travel + busyExtra(s) + extra;
  if (!scheduled) {
    if (lead > 0) fail("Uno de tus productos necesita pedirse con anticipación. Agenda la entrega.");
    if (!isOpenAt(now, s)) fail("Ahora estamos fuera del horario de pedidos. Agenda tu entrega.");
    const eta = new Date(now.getTime() + need * 60000);
    const h = hoursOn(localDay(now), s);
    if (h && (localDay(eta) !== localDay(now) || localMinutes(eta) > minutesOf(h.close))) fail("Ya no alcanzamos a prepararlo y entregarlo hoy. Agenda tu entrega para otro momento.");
    if (h && !staff && crossesBreak(localMinutes(now), localMinutes(eta), h)) fail(`No alcanzamos a entregarlo antes de nuestra pausa de ${h.break_from} a ${h.break_to}. Agenda tu entrega para después.`);
    return { scheduled_for: null, eta };
  }
  const when = new Date(scheduled);
  if (isNaN(when.getTime())) fail("La hora de entrega no es válida.");
  const earliest = now.getTime() + Math.max(need * 60000, lead * 3600000);
  if (when.getTime() < earliest) fail("Esa hora ya no alcanza. Elige una franja más tarde.");
  // Se prepara al momento: ningún día se entrega antes de la apertura + preparación + trayecto
  const dayH = hoursOn(localDay(when), s);
  if (dayH && localMinutes(when) < minutesOf(dayH.open) + need) {
    const m = minutesOf(dayH.open) + need;
    fail(`Ese día lo podemos entregar desde las ${String(Math.floor(m / 60)).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}. Elige una franja más tarde.`);
  }
  if (when.getTime() > now.getTime() + 30 * 86400000) fail("Puedes agendar hasta 30 días antes.");
  if (!isOpenAt(when, s)) fail(`Ese día atendemos ${hoursText(when, s)}. Elige otra hora.`);
  // Durante la pausa no se prepara: el pedido tiene que salir antes o empezar después
  if (dayH && !staff && crossesBreak(localMinutes(when) - need, localMinutes(when), dayH)) {
    fail(`Ese día cerramos de ${dayH.break_from} a ${dayH.break_to}. Elige una franja antes o desde las ${hh(minutesOf(dayH.break_to!) + need)}.`);
  }
  if (localMinutes(when) % s.slot_minutes !== 0) fail("Elige una de las franjas disponibles.");
  const { count, error } = await db.from("orders").select("id", { count: "exact", head: true })
    .eq("scheduled_for", when.toISOString()).neq("status", "cancelado")
    .or(`payment_status.in.(pagado,en_revision),created_at.gt."${new Date(now.getTime() - 30 * 60000).toISOString()}"`);
  if (error) throw error;
  if ((count ?? 0) >= s.slot_capacity) fail("Esa franja ya está llena. Elige otra hora.");
  return { scheduled_for: when.toISOString(), eta: when };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmtWhen = (d: Date) => d.toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Guayaquil" });
function feeValue(v: unknown) {
  const f = r2(Number(v));
  if (!(Number.isFinite(f) && f >= 0 && f <= 100)) fail("Revisa el valor del envío (entre $0 y $100).");
  return f;
}
const clean = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
// Ecuador se guarda como 0991234567. Otro país, con su código: +13055551234 (EE. UU.), +34612345678…
// 10 dígitos que no empiezan con 0 (305 555 1234) se toman como EE. UU./Canadá.
function normPhone(v: unknown) {
  const raw = String(v ?? "").trim();
  let d = raw.replace(/\D/g, "");
  const intl = raw.startsWith("+") || d.startsWith("00");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("593")) d = "0" + d.slice(3).replace(/^0+/, "");
  else if (!intl && d.length === 9 && d.startsWith("9")) d = "0" + d;
  else if (!intl && d.length === 10 && !d.startsWith("0")) return "+1" + d;
  else if (intl || (d.length >= 11 && !d.startsWith("0"))) {
    if (!/^[1-9]\d{7,14}$/.test(d)) fail("Revisa tu número de WhatsApp: con código de país, por ejemplo +1 305 555 1234.");
    return "+" + d;
  }
  if (!/^0\d{9}$/.test(d)) fail("Escribe un número de WhatsApp de 10 dígitos (0991234567) o con código de país (+1 305 555 1234).");
  return d;
}

async function orderByToken(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(String(token))) fail("Pedido no encontrado.");
  const { data, error } = await db.from("orders").select("*").eq("tracking_token", token).maybeSingle();
  if (error) throw error;
  if (!data) fail("Pedido no encontrado.");
  return data!;
}

function payphoneParams(o: Record<string, any>, attempt: number, amount?: number) {
  if (!PAYPHONE_TOKEN || !PAYPHONE_STORE_ID) fail("El pago con tarjeta aún no está configurado. Elige transferencia o intenta más tarde.");
  const cents = Math.round(Number(amount ?? o.total) * 100);
  return {
    token: PAYPHONE_TOKEN,
    storeId: PAYPHONE_STORE_ID,
    clientTransactionId: `${o.code}-${attempt}`,
    amount: cents,
    amountWithoutTax: cents,
    currency: "USD",
    reference: `The Bakery Side ${o.code}`,
    lang: "es",
    timeZone: -5,
    ...(o.customer_phone ? { phoneNumber: String(o.customer_phone).startsWith("+") ? String(o.customer_phone) : "+593" + String(o.customer_phone).slice(1) } : {}),
  };
}

// ---------- clientes con cuenta ----------
type User = { id: string; email?: string; user_metadata?: Record<string, any> } | null;
async function userFrom(req: Request): Promise<User> {
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t || t.startsWith("sb_") || t.split(".").length !== 3) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}
const SURPRISE = "Postre sorpresa";
const nowLocal = () => toLocal(new Date());

// Agotados y porciones del día: solo aplican a pedidos que se entregan hoy.
// Cocina/master (pedidos por WhatsApp) pueden registrar igual: su pantalla les pide confirmar antes.
function checkStock(cart: Awaited<ReturnType<typeof priceCart>>, deliveryDay: string, staff = false) {
  const today = localDay(new Date());
  if (deliveryDay !== today) return [];
  const qty: Record<number, number> = {};
  for (const l of cart.lines) qty[l.product_id] = (qty[l.product_id] ?? 0) + l.quantity;
  const limited: { id: number; q: number }[] = [];
  for (const p of cart.prods) {
    const q = qty[p.id] ?? 0;
    if (!q) continue;
    if (p.sold_out_day === today) { if (staff) continue; fail(`${p.name} está agotado por hoy. Quítalo del carrito o agenda para otro día.`); }
    if (p.stock_day === today && p.stock_left !== null) {
      if (q > p.stock_left && !staff) fail(p.stock_left === 0 ? `${p.name} está agotado por hoy.` : `Solo quedan ${p.stock_left} de ${p.name} por hoy.`);
      limited.push({ id: p.id, q });
    }
  }
  return limited;
}

async function ensureCustomer(u: NonNullable<User>, ref?: string) {
  const { data: c } = await db.from("customers").select("*").eq("user_id", u.id).maybeSingle();
  if (c) return c;
  let referred_by: string | null = null;
  const code = String(ref ?? "").trim().toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(code)) {
    const { data: r } = await db.from("customers").select("user_id").eq("referral_code", code).maybeSingle();
    if (r && r.user_id !== u.id) referred_by = r.user_id;
  }
  for (let i = 0; i < 5; i++) {
    const referral_code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
    const { data, error } = await db.from("customers").insert({
      user_id: u.id, email: u.email ?? null, referral_code, referred_by,
      full_name: String(u.user_metadata?.full_name ?? u.user_metadata?.name ?? "").slice(0, 80),
    }).select().single();
    if (error?.code === "23505") {
      const { data: again } = await db.from("customers").select("*").eq("user_id", u.id).maybeSingle();
      if (again) return again; // otra pestaña la creó al mismo tiempo
      continue; // código repetido: probar otro
    }
    if (error) throw error;
    const welcome = [{ user_id: u.id, delta: 2, reason: "bienvenida" }];
    if (referred_by) welcome.push({ user_id: u.id, delta: 1, reason: "referido_nuevo" });
    await db.from("stamp_ledger").insert(welcome);
    // Pedidos como invitado de los últimos 30 días con este mismo correo: pasan a la cuenta y suman sus sellos
    let claimed = 0;
    if (u.email) {
      const { data: n, error: ce } = await db.rpc("claim_guest_orders", { p_user: u.id, p_email: u.email });
      if (ce) console.error("claim_guest_orders", ce); else claimed = Number(n ?? 0);
    }
    return { ...data, claimed_stamps: claimed };
  }
  throw new Error("No se pudo crear el código de referido");
}
async function birthdayEligible(c: Record<string, any>) {
  if (!c.birthday) return false;
  const l = nowLocal();
  if (Number(String(c.birthday).slice(5, 7)) !== l.getUTCMonth() + 1) return false;
  const yearStart = new Date(Date.UTC(l.getUTCFullYear(), 0, 1, 5)).toISOString();
  const { count } = await db.from("orders").select("id", { count: "exact", head: true })
    .eq("user_id", c.user_id).eq("birthday_discount", true).in("payment_status", ["pagado", "en_revision"]).gte("created_at", yearStart);
  return (count ?? 0) === 0;
}
async function availableReward(uid: string) {
  const { data } = await db.from("rewards").select("id,status,order_id, orders:order_id(payment_status,status)")
    .eq("user_id", uid).in("status", ["disponible", "reservado"]).order("id");
  return (data ?? []).find((r: any) => r.status === "disponible" || (r.orders && r.orders.payment_status !== "pagado")) ?? null;
}
async function accountSummary(c: Record<string, any>) {
  const [{ data: led }, reward, bday, { count: rewardsCount }] = await Promise.all([
    db.from("stamp_ledger").select("delta").eq("user_id", c.user_id),
    availableReward(c.user_id),
    birthdayEligible(c),
    db.from("rewards").select("id", { count: "exact", head: true }).eq("user_id", c.user_id).in("status", ["disponible", "reservado"]),
  ]);
  return {
    customer: c,
    stamps: (led ?? []).reduce((s: number, r: any) => s + r.delta, 0),
    rewards_available: reward ? (rewardsCount ?? 1) : 0,
    birthday_available: bday,
    reward_name: SURPRISE,
    claimed_stamps: Number(c.claimed_stamps ?? 0),
  };
}

// Horarios para la tienda: los próximos días y la siguiente apertura
function nextDays(s: Settings, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const day = localDay(new Date(Date.now() + i * 86400000));
    const h = hoursOn(day, s);
    return h ? { day, open: h.open, close: h.close, break_from: h.break_from ?? null, break_to: h.break_to ?? null, note: h.note ?? null } : { day, closed: true, note: s.exceptions.find((x) => x.day === day)?.note ?? null };
  });
}
function nextOpen(s: Settings) {
  if (!s.store_open) return null;
  const nowM = localMinutes(new Date());
  for (let i = 0; i < 31; i++) {
    const day = localDay(new Date(Date.now() + i * 86400000));
    const h = hoursOn(day, s);
    if (h && (i > 0 || minutesOf(h.open) > nowM)) return { day, time: h.open, in_days: i };
    // hoy, en plena pausa: volvemos a abrir al terminar la pausa
    if (h && i === 0 && inBreak(nowM, h)) return { day, time: h.break_to!, in_days: 0 };
  }
  return null;
}
// Si la tienda está cerrada ahora: el día en que vuelve a abrir y desde qué minuto se puede entregar
function firstSlotWhenClosed(s: Settings) {
  if (isOpenAt(new Date(), s)) return null;
  const no = nextOpen(s);
  return no ? { day: no.day, minutes: minutesOf(no.time) + Number(s.open_lead_minutes ?? 60) } : null;
}
function todayHours(s: Settings) {
  const h = hoursOn(localDay(new Date()), s);
  return h ? { open_time: h.open, close_time: h.close, break_from: h.break_from ?? null, break_to: h.break_to ?? null } : { open_time: null, close_time: null };
}

// QR de cobro que el master sube en Ajustes (storage: productos/pagos/deuna y productos/pagos/peigo)
async function payQrs() {
  const { data } = await db.storage.from("productos").list("pagos");
  const out: Record<string, string> = {};
  for (const f of data ?? []) {
    if (!["deuna", "peigo"].includes(f.name)) continue;
    const v = encodeURIComponent(f.updated_at ?? f.created_at ?? "");
    out[f.name] = `${db.storage.from("productos").getPublicUrl(`pagos/${f.name}`).data.publicUrl}?v=${v}`;
  }
  return out;
}

// Cotización aceptada → carrito del pedido con los precios de la cotización (solo master; quotes usa los costos)
async function quoteCart(quoteId: unknown) {
  const { data: qt, error } = await db.from("quotes").select("*").eq("id", Number(quoteId)).maybeSingle();
  if (error) throw error;
  if (!qt) fail("No encontramos la cotización.");
  if (qt!.status !== "aceptada") fail("Primero marca la cotización como aceptada.");
  if (qt!.order_id) fail(`Esta cotización ya tiene su pedido: ${qt!.order_code}.`);
  const items = (Array.isArray(qt!.items) ? qt!.items : []).filter((i: any) => Number(i.qty) > 0);
  if (!items.length) fail("La cotización no tiene productos.");
  const ids = [...new Set(items.map((i: any) => Number(i.product_id)).filter(Boolean))] as number[];
  const { data: prods, error: pe } = ids.length ? await db.from("products").select("*").in("id", ids) : { data: [], error: null };
  if (pe) throw pe;
  let subtotal = 0, prep = 0;
  const lines = items.map((i: any) => {
    const q = Math.round(Number(i.qty));
    if (!(q >= 1 && q <= 2000)) fail("Revisa las cantidades de la cotización.");
    const unit = r2(Number(i.unit_price) || 0), line = r2(Number(i.line_total ?? unit * q));
    const p = i.k === "menu" ? (prods ?? []).find((x: any) => x.id === Number(i.product_id)) : null;
    if (p) prep = Math.max(prep, Number(p.prep_minutes) || 0);
    subtotal += line;
    const name = clean([i.name, i.detail].filter((x: unknown) => String(x ?? "").trim()).join(" · "), 120) || "Producto";
    return { product_id: p ? p.id : null, name, unit_price: unit, quantity: q, line_total: line };
  });
  subtotal = r2(subtotal);
  if (Math.abs(subtotal - Number(qt!.subtotal)) > 0.05) fail("Los productos de la cotización no cuadran con su subtotal. Ábrela y guárdala otra vez.");
  // lead = 0: la fecha ya se acordó con el cliente en la cotización
  return { qt: qt!, cart: { lines, subtotal, prep: prep || 30, lead: 0, prods: (prods ?? []) as any[] } };
}

// Crea un pedido (tienda o WhatsApp). staff = { paid, by } cuando lo registra cocina o master.
const ivaDe = (neto: number) => Math.round(Math.round(neto * 100) * 15 / 100) / 100; // 15 %, en centavos exactos
async function makeOrder(b: any, cust: Record<string, any> | null, staff: { paid: boolean; by: string; deposit?: number } | null, groupId: string | null = null, payLater = false) {
    const s = await getSettings();
    // complemento a precio especial: tienda y pedidos por WhatsApp, en una sola entrega
    // cotización aceptada: productos y precios acordados en la cotización (sin complemento ni lanzamiento)
    // cocina/master pueden quitar el precio especial en un pedido de WhatsApp (no_addon)
    const noAddon = b.split || (staff && b.no_addon === true);
    const cart = b._quoteCart ?? await priceCart(b.items, noAddon ? 0 : Number((s as any).addon_min) || 0);
    let discount = 0, useBday = false, reward: any = null;
    if (cust && b.use_birthday) {
      if (!(await birthdayEligible(cust))) fail("El regalo de cumpleaños no está disponible en este pedido.");
      useBday = true; discount = Math.min(4, cart.subtotal);
    }
    if (cust && (b.use_reward || b.reward_product_id)) {
      reward = await availableReward(cust.user_id);
      if (!reward) fail("No tienes un postre de regalo disponible.");
      // Premio de la tarjeta: postre sorpresa que elige cocina (producto oculto del menú)
      const { data: ps } = await db.from("products").select("id").eq("name", SURPRISE).maybeSingle();
      if (!ps) fail("El postre sorpresa no está disponible en este momento.");
      cart.lines.push({ product_id: ps!.id, name: `${SURPRISE} (regalo de tu tarjeta)`, unit_price: 0, quantity: 1, line_total: 0 });
    }
    // Retiro en local (solo pedidos que registra cocina por WhatsApp): sin envío ni mapa
    const pickup = Boolean(staff && b.pickup);
    const q = pickup ? { km: 0, fee: 0, promo_fee: 0, welcome_promo_fee: 0, travel_min: 0 } : await quote(s, Number(b.lat), Number(b.lng), Boolean(staff));
    // Envío gratis desde un monto (tienda y WhatsApp) o primer pedido con cuenta (solo tienda; en dos entregas, solo la primera)
    const welcome = !staff && !b._no_welcome && await welcomeEligible(cust?.user_id, s);
    const promo = pickup ? null : shippingPromo(cart.subtotal - discount, s, welcome);
    let fee = promo === "primer_pedido" ? q.welcome_promo_fee : promo ? q.promo_fee : q.fee;
    // Cocina/master pueden cobrar otro valor de envío en pedidos de WhatsApp (el motorizado sigue ganando el calculado)
    let feeEdited = false;
    if (staff && !pickup && b.delivery_fee_override != null && b.delivery_fee_override !== "") {
      fee = feeValue(b.delivery_fee_override);
      feeEdited = true;
    }
    const payExtra = !staff && b.payment_method === "transferencia" ? Number(s.transfer_extra_minutes ?? 5) : 0;
    // Cocina registra un pedido que ya entregó: sin revisar horarios, queda pagado y entregado
    const delivered = Boolean(staff && b.already_delivered);
    const sched = delivered ? { scheduled_for: null, eta: new Date() } : await validateSchedule(s, b.scheduled_for || null, cart.prep, cart.lead, q.travel_min, payExtra, Boolean(staff));
    const limited = checkStock(cart, localDay(sched.scheduled_for ? new Date(sched.scheduled_for) : new Date()), Boolean(staff));
    const method = staff ? "transferencia" : b.payment_method === "tarjeta" ? "tarjeta" : b.payment_method === "transferencia" ? "transferencia" : fail("Elige cómo pagar.");
    const name = clean(b.customer_name, 80) || fail("Escribe tu nombre.");
    const address = pickup ? "Retiro en cocina (pick up)" : clean(b.address, 200) || fail("Escribe la dirección de entrega.");
    const invoiceWith = b.invoice_type === "con_datos";
    if (invoiceWith && !/^\d{10}(\d{3})?$/.test(clean(b.invoice_id_number, 13))) fail("La cédula debe tener 10 dígitos o el RUC 13.");
    // precio acordado «más IVA» (solo cocina/master): se suma 15 % a productos y envío y queda aparte en iva_added
    const iva = staff && b.add_iva === true ? ivaDe(cart.subtotal - discount + fee) : 0;
    const total = Math.round((cart.subtotal - discount + fee + iva) * 100) / 100;
    let deposit: number | null = null; // anticipo de un evento (solo cocina/master)
    if (staff?.deposit != null) {
      deposit = Math.round(Number(staff.deposit) * 100) / 100;
      if (!(deposit > 0 && deposit < total)) fail("El anticipo debe ser mayor a $0 y menor al total.");
    }

    const row: Record<string, unknown> = {
      user_id: cust?.user_id ?? null, discount, birthday_discount: useBday, reward_id: reward?.id ?? null,
      customer_name: name,
      // pedidos por WhatsApp de cocina/master: el número es opcional (a veces no se tiene)
      customer_phone: staff && !String(b.customer_phone ?? "").replace(/\D/g, "") ? "" : normPhone(b.customer_phone),
      recipient_name: clean(b.recipient_name, 80) || null,
      recipient_phone: b.recipient_phone ? normPhone(b.recipient_phone) : null,
      gift_message: clean(b.gift_message, 300) || null,
      gift_from: clean(b.recipient_name, 80) || clean(b.gift_message, 300) ? (clean(b.gift_from, 80) || name) : null,
      address, reference: clean(b.reference, 200) || null,
      lat: pickup ? Number(s.kitchen_lat) : Number(b.lat), lng: pickup ? Number(s.kitchen_lng) : Number(b.lng), distance_km: q.km,
      scheduled_for: sched.scheduled_for, eta: sched.eta.toISOString(), prep_minutes: cart.prep,
      subtotal: cart.subtotal, delivery_fee: fee, rider_fee: q.fee, delivery_promo: promo, total,
      payment_method: method, payment_status: "pendiente", status: "pendiente_pago",
      invoice_type: invoiceWith ? "con_datos" : "consumidor_final",
      invoice_id_number: invoiceWith ? clean(b.invoice_id_number, 13) : null,
      invoice_name: invoiceWith ? clean(b.invoice_name, 120) : null,
      invoice_email: invoiceWith ? clean(b.invoice_email, 120) : null,
      // correo para avisar cada paso: el de la cuenta de Google o el que escribió el cliente
      customer_email: (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(clean(b.customer_email, 120)) ? clean(b.customer_email, 120).toLowerCase() : null) || cust?.email || null,
    };
    if (groupId) row.group_id = groupId;
    if (pickup) row.fulfillment = "pickup";
    if (feeEdited) row.fee_edited = true;
    if (iva) row.iva_added = iva;
    if (staff) {
      row.channel = "whatsapp";
      row.payment_ref = `Pedido por WhatsApp · registrado por ${staff.by}`;
    }
    let ins = await db.from("orders").insert(row).select().single();
    if (ins.error && /customer_email/.test(ins.error.message)) { delete row.customer_email; ins = await db.from("orders").insert(row).select().single(); }
    if (ins.error && /channel/.test(ins.error.message)) { delete row.channel; ins = await db.from("orders").insert(row).select().single(); }
    if (ins.error && /fee_edited/.test(ins.error.message)) { delete row.fee_edited; ins = await db.from("orders").insert(row).select().single(); }
    if (ins.error && /rider_fee|delivery_promo/.test(ins.error.message)) { delete row.rider_fee; delete row.delivery_promo; ins = await db.from("orders").insert(row).select().single(); }
    if (ins.error) throw ins.error;
    const o = ins.data;
    const { error: e2 } = await db.from("order_items").insert(cart.lines.map((l) => ({ ...l, order_id: o.id })));
    if (e2) { await db.from("orders").delete().eq("id", o.id); throw e2; }
    // Evento con anticipo: el pedido entra a cocina con el anticipo y queda un saldo por cobrar el día del evento
    if (delivered) {
      const at = new Date().toISOString();
      await db.from("orders").update({
        payment_status: "pagado", status: "entregado", paid_at: at, picked_at: at, delivered_at: at,
        delivered_by: "cocina", delivery_note: "Registrado después de entregar",
        payment_ref: `Pagado por WhatsApp · registrado por ${staff!.by} después de entregar`,
      }).eq("id", o.id);
    } else if (staff?.paid || deposit != null) {
      // se marca pagado como un paso aparte, para que sumen los sellos y lleguen los avisos igual que en la tienda
      const patch: Record<string, unknown> = { payment_status: "pagado", status: "confirmado", paid_at: new Date().toISOString(), payment_ref: `Pagado por WhatsApp · registrado por ${staff!.by}` };
      if (deposit != null) {
        Object.assign(patch, { deposit, balance_due: Math.round((total - deposit) * 100) / 100, payment_ref: `Anticipo $${deposit.toFixed(2)} por WhatsApp · registrado por ${staff!.by}` });
      }
      await db.from("orders").update(patch).eq("id", o.id);
    }
    const today = localDay(new Date());
    for (const l of limited) {
      const p = cart.prods.find((x) => x.id === l.id)!;
      await db.from("products").update({ stock_left: Math.max(0, (p.stock_left ?? 0) - l.q) }).eq("id", l.id).eq("stock_day", today);
    }
    if (reward) {
      // si estaba apartado en un pedido anterior que nunca se pagó, pasa a este pedido
      if (reward.order_id) await db.from("orders").update({ reward_id: null }).eq("id", reward.order_id).neq("payment_status", "pagado");
      await db.from("rewards").update({ status: "reservado", order_id: o.id }).eq("id", reward.id);
    }
    if (cust && !staff) {
      await db.from("customers").update({
        phone: o.customer_phone, address: o.address, reference: o.reference, lat: o.lat, lng: o.lng,
        full_name: cust.full_name || o.customer_name,
      }).eq("user_id", cust.user_id);
    }

    const out: Record<string, unknown> = { code: o.code, tracking_token: o.tracking_token, total, delivery_fee: fee, delivery_promo: promo, subtotal: cart.subtotal, discount, _order: o };
    if (deposit != null) { out.deposit = deposit; out.balance_due = Math.round((total - deposit) * 100) / 100; }
    if (staff || payLater) return out; // cocina manda el enlace por WhatsApp o ya está pagado; en dos entregas se cobra aparte
    return await startPayment(o, method, total, out);
}

// Deja listo el cobro: Payphone (tarjeta) o permiso para subir el comprobante (transferencia)
async function startPayment(o: Record<string, any>, method: string, amount: number, out: Record<string, unknown>) {
  out.total = amount;
  if (method === "tarjeta") {
    const pp = payphoneParams(o, 1, amount);
    await db.from("orders").update({ payment_ref: pp.clientTransactionId }).eq("id", o.id);
    out.payphone = pp;
  } else {
    const path = `${o.id}/${crypto.randomUUID()}`;
    const { data: up, error: e3 } = await db.storage.from("comprobantes").createSignedUploadUrl(path);
    if (e3) throw e3;
    out.upload = { path, token: up.token };
  }
  delete out._order;
  return out;
}

// Total a cobrar: si el pedido va en dos entregas, se cobra todo junto
async function groupTotal(o: Record<string, any>) {
  if (!o.group_id) return Number(o.total);
  const { data } = await db.from("orders").select("total,status").eq("group_id", o.group_id);
  return Math.round((data ?? []).filter((x) => x.status !== "cancelado").reduce((t, x) => t + Number(x.total), 0) * 100) / 100;
}
// Aplica un cambio al pedido y, si es de dos entregas, a la otra también
const updateGroup = (o: Record<string, any>, patch: Record<string, unknown>) =>
  o.group_id ? db.from("orders").update(patch).eq("group_id", o.group_id).neq("status", "cancelado") : db.from("orders").update(patch).eq("id", o.id);

async function staffName(user: User) {
  if (!user) fail("Inicia sesión.");
  const { data: p } = await db.from("profiles").select("role,is_master,full_name").eq("user_id", user!.id).maybeSingle();
  if (!p || (p.role !== "admin" && !p.is_master)) fail("Solo cocina o master pueden registrar pedidos.");
  return String(p!.full_name || user!.email || "cocina");
}
// Igual que staffName, pero sin error: true si es cocina o master
async function isStaff(user: User) {
  if (!user) return false;
  const { data: p } = await db.from("profiles").select("role,is_master").eq("user_id", user!.id).maybeSingle();
  return Boolean(p && (p.role === "admin" || p.is_master));
}
// Busca "lat,lng" en un enlace o texto de Google Maps / WhatsApp
function coordsIn(t: string) {
  const pats = [/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d{1,2}\.\d+)(?:%2C|,)\s*(-?\d{1,3}\.\d+)/i, /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/];
  for (const re of pats) {
    const m = t.match(re);
    if (m) { const lat = Number(m[1]), lng = Number(m[2]); if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }; }
  }
  return null;
}

// Sellos de lo agregado a un pedido ya pagado: se entregan cuando no queda diferencia por cobrar
async function topUpStamps(orderId: string) {
  const { data, error } = await db.rpc("top_up_order_stamps", { p_order: orderId });
  if (error) { console.error("top_up_order_stamps", error); return 0; }
  return Number(data ?? 0);
}

// ---------- acciones ----------
const actions: Record<string, (b: any, user: User) => Promise<unknown>> = {
  async config(_b, user) {
    const team = await isStaff(user); // el punto exacto de la cocina solo lo ve el equipo
    const near = (n: number | null) => (n == null || team ? n : Math.round(Number(n) * 100) / 100);
    const s = await getSettings();
    return {
      ...todayHours(s), store_open: s.store_open,
      slot_minutes: s.slot_minutes, kitchen: { lat: near(s.kitchen_lat), lng: near(s.kitchen_lng) },
      fee: { base: s.fee_base, included_km: s.fee_included_km, per_km: s.fee_per_km },
      free_ship: { min: Number(s.free_ship_min ?? 0), max_km: Number(s.free_ship_max_km ?? 0), welcome_min: Number(s.welcome_ship_min ?? 0), welcome_max_km: welcomeCap(s) },
      max_km: s.max_km, whatsapp: s.whatsapp_number,
      card_enabled: Boolean(PAYPHONE_TOKEN && PAYPHONE_STORE_ID), map_provider: s.map_provider,
      open_now: s.store_open && isOpenAt(new Date(), s),
      busy_extra: busyExtra(s),
      days: nextDays(s, 31),
      next_open: nextOpen(s),
      eta_window: Number(s.eta_window_minutes ?? 30),
      transfer_extra: Number(s.transfer_extra_minutes ?? 5),
      first_slot: firstSlotWhenClosed(s),
      reward_max: Number(s.reward_max_value ?? 4),
      addon_min: Number((s as any).addon_min ?? 0),
      next_day_only: Boolean((s as any).next_day_only),
    };
  },

  async cotizar(b, user) {
    const s = await getSettings();
    const q = await quote(s, Number(b.lat), Number(b.lng), await isStaff(user));
    let eta = null;
    if (Array.isArray(b.items) && b.items.length) {
      const c = await priceCart(b.items);
      eta = new Date(Date.now() + (5 + c.prep + q.travel_min + busyExtra(s)) * 60000).toISOString();
    }
    // promo_fee: lo que pagaría con envío gratis; welcome: tiene derecho al primer envío gratis
    return { distance_km: q.km, delivery_fee: q.fee, promo_fee: q.promo_fee, welcome_promo_fee: q.welcome_promo_fee, welcome: await welcomeEligible(user?.id, s), travel_min: q.travel_min, eta_if_now: eta };
  },

  async crear(b, user) {
    const cust = user ? await ensureCustomer(user, b.ref) : null;
    if (!b.split) return await makeOrder(b, cust, null);
    // Dos entregas en un solo pago: lo de ahora y lo agendado (por ejemplo, un dulce entero para mañana)
    const sp = b.split;
    if (!sp.scheduled_for) fail("Elige el día y la hora de la segunda entrega.");
    if (!Array.isArray(sp.items) || !sp.items.length) fail("La segunda entrega está vacía.");
    const gid = crypto.randomUUID();
    const later = await makeOrder({
      ...b, items: sp.items, scheduled_for: sp.scheduled_for,
      lat: sp.lat ?? b.lat, lng: sp.lng ?? b.lng, address: sp.address ?? b.address, reference: sp.reference ?? b.reference,
      use_birthday: false, use_reward: false, reward_product_id: null, _no_welcome: true,
    }, cust, null, gid, true);
    let now: Record<string, any>;
    try { now = await makeOrder(b, cust, null, gid, true); }
    catch (e) { await db.from("orders").delete().eq("id", (later._order as any).id); throw e; }
    const total = Math.round((Number(now.total) + Number(later.total)) * 100) / 100;
    const out = await startPayment(now._order as any, b.payment_method === "tarjeta" ? "tarjeta" : "transferencia", total, { ...now });
    return { ...out, linked: { code: later.code, tracking_token: later.tracking_token, total: later.total, delivery_fee: later.delivery_fee } };
  },

  // Pedido que cocina o master registra por WhatsApp (datos mínimos)
  async crear_manual(b, user) {
    const by = await staffName(user);
    // si el WhatsApp ya tiene cuenta, el pedido suma sellos a esa cuenta
    // el número es opcional: sin número no se busca cuenta y el pedido queda sin WhatsApp
    const phone = String(b.customer_phone ?? "").replace(/\D/g, "") ? normPhone(b.customer_phone) : "";
    const { data: cust } = phone ? await db.from("customers").select("*").eq("phone", phone).limit(1).maybeSingle() : { data: null };
    // Desde una cotización aceptada (solo master): mismos productos y precios; la cotización queda unida al pedido
    let fromQuote: Awaited<ReturnType<typeof quoteCart>> | null = null;
    if (b.quote_id != null && b.quote_id !== "") {
      const { data: pr } = await db.from("profiles").select("is_master").eq("user_id", user!.id).maybeSingle();
      if (!pr?.is_master) fail("Solo la cuenta master puede pasar una cotización a pedido.");
      fromQuote = await quoteCart(b.quote_id);
      if (b.already_delivered) fail("Una cotización se registra como pedido por entregar, no como venta ya entregada.");
    }
    const res = await makeOrder({ ...b, ...(fromQuote ? { _quoteCart: fromQuote.cart } : {}), customer_phone: phone, invoice_type: "consumidor_final", use_birthday: false, reward_product_id: null }, cust ?? null, { paid: Boolean(b.paid), by, deposit: b.deposit != null && b.deposit !== "" ? Number(b.deposit) : undefined });
    if (fromQuote) {
      const o: any = res._order;
      // solo si sigue libre: si dos personas lo registran a la vez, el segundo pedido se borra
      const { data: linked, error: le } = await db.from("quotes").update({ order_id: o.id, order_code: o.code, updated_at: new Date().toISOString() })
        .eq("id", fromQuote.qt.id).is("order_id", null).select("id");
      if (le || !linked?.length) {
        await db.from("order_items").delete().eq("order_id", o.id);
        await db.from("orders").delete().eq("id", o.id);
        fail("Esta cotización ya tiene su pedido. Actualiza Cotizaciones.");
      }
      res.quote_code = fromQuote.qt.code;
    }
    delete res._order;
    return res;
  },

  // Cocina o master editan un pedido ya hecho: agregan productos y/o cambian el envío.
  // Si ya estaba pagado (o con transferencia por revisar), el cambio queda como diferencia por cobrar (o por devolver).
  async editar_pedido(b, user) {
    const by = await staffName(user);
    const { data: o, error } = await db.from("orders").select("*").eq("id", clean(b.order_id, 40)).maybeSingle();
    if (error) throw error;
    if (!o) fail("Pedido no encontrado.");
    if (o!.status === "cancelado") fail("Este pedido está cancelado.");
    const add = Array.isArray(b.items) && b.items.length ? await priceCart(b.items) : null;
    let fee = Number(o!.delivery_fee);
    if (b.delivery_fee != null && b.delivery_fee !== "") {
      const f = feeValue(b.delivery_fee);
      if (o!.fulfillment === "pickup" && f > 0) fail("Es un retiro en cocina: no lleva envío.");
      fee = f;
    }
    const feeChanged = Math.abs(fee - Number(o!.delivery_fee)) > 0.001;
    // Reagendar: cocina puede mover el pedido a otro día/hora dentro del horario (sin límite de cupo ni anticipación)
    let resched: Date | null = null;
    if (b.scheduled_for) {
      if (["en_camino", "entregado"].includes(o!.status)) fail("Este pedido ya salió: ya no se puede reagendar.");
      const w = new Date(String(b.scheduled_for));
      if (isNaN(w.getTime())) fail("La nueva fecha no es válida.");
      if (w.getTime() < Date.now()) fail("Elige una hora que aún no haya pasado.");
      if (w.getTime() > Date.now() + 31 * 86400000) fail("Se puede reagendar hasta 30 días antes.");
      const s = await getSettings();
      if (!isOpenAt(w, s)) fail(`Ese día atendemos ${hoursText(w, s)}. Elige otra hora.`);
      if (!o!.scheduled_for || Math.abs(new Date(o!.scheduled_for).getTime() - w.getTime()) > 30000) resched = w;
    }
    if (!add && !feeChanged && !resched) fail("No hay cambios para guardar.");
    const subtotal = r2(Number(o!.subtotal) + (add?.subtotal ?? 0));
    const neto = r2(subtotal - Number(o!.discount || 0) + fee);
    const iva = Number(o!.iva_added) > 0 ? ivaDe(neto) : 0; // pedido «más IVA»: se recalcula con lo nuevo
    const total = r2(neto + iva);
    const diff = r2(total - Number(o!.total));
    const paidLike = ["pagado", "en_revision"].includes(o!.payment_status);
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { subtotal, delivery_fee: fee, total, ...(iva ? { iva_added: iva } : {}) };
    if (feeChanged) patch.fee_edited = true;
    if (add) patch.prep_minutes = Math.max(Number(o!.prep_minutes ?? 0), add.prep);
    if (resched) {
      Object.assign(patch, { scheduled_for: resched.toISOString(), eta: resched.toISOString(), rider_id: null, rider_accepted_at: null });
      // si ya se estaba preparando, vuelve a la agenda
      if (["preparando", "listo"].includes(o!.status)) patch.status = "confirmado";
    }
    let extra = r2(Number(o!.extra_due || 0));
    if (paidLike && diff !== 0) {
      extra = r2(extra + diff);
      patch.extra_due = extra;
      // "ya me transfirió la diferencia": queda cobrada en el mismo paso
      if (b.extra_paid && extra !== 0) {
        Object.assign(patch, { extra_due: 0, extra_paid: r2(Number(o!.extra_paid || 0) + extra), extra_paid_at: now, extra_ref: clean(b.extra_ref, 120) || `Marcado por ${by}` });
        extra = 0;
      }
    }
    let inserted: number[] = [];
    if (add) {
      const { data: rows, error: e1 } = await db.from("order_items").insert(add.lines.map((l) => ({ ...l, order_id: o!.id }))).select("id");
      if (e1) throw e1;
      inserted = (rows ?? []).map((r: any) => r.id);
    }
    const { error: e2 } = await db.from("orders").update(patch).eq("id", o!.id);
    if (e2) { if (inserted.length) await db.from("order_items").delete().in("id", inserted); throw e2; }
    // stock del día: lo agregado también descuenta
    if (add) {
      const today = localDay(new Date());
      const limited = checkStock(add, localDay(new Date(o!.scheduled_for || o!.created_at)), true);
      for (const l of limited) {
        const p = add.prods.find((x) => x.id === l.id)!;
        await db.from("products").update({ stock_left: Math.max(0, (p.stock_left ?? 0) - l.q) }).eq("id", l.id).eq("stock_day", today);
      }
    }
    const parts = [
      add ? `agregó ${add.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")}` : "",
      feeChanged ? `envío ${Number(o!.delivery_fee).toFixed(2)} → ${fee.toFixed(2)}` : "",
      resched ? `reagendado ${o!.scheduled_for ? fmtWhen(new Date(o!.scheduled_for)) : "(era para ahora)"} → ${fmtWhen(resched)}` : "",
      add || feeChanged ? `total ${Number(o!.total).toFixed(2)} → ${total.toFixed(2)}` : "",
      patch.extra_paid_at ? "diferencia cobrada" : "",
    ].filter(Boolean);
    await db.from("order_events").insert({ order_id: o!.id, status: (patch.status as string) || o!.status, actor: user!.id, note: `Editado por ${by}: ${parts.join(" · ")}`.slice(0, 500) });
    const stamps = o!.payment_status === "pagado" ? await topUpStamps(o!.id) : 0;
    return { code: o!.code, subtotal, delivery_fee: fee, total, diff, extra_due: paidLike ? extra : 0, paid: paidLike, stamps, scheduled_for: resched ? resched.toISOString() : o!.scheduled_for };
  },

  // Cocina confirma que el cliente pagó la diferencia (o que ya se le devolvió)
  async cobrar_diferencia(b, user) {
    const by = await staffName(user);
    const { data: o, error } = await db.from("orders").select("*").eq("id", clean(b.order_id, 40)).maybeSingle();
    if (error) throw error;
    if (!o) fail("Pedido no encontrado.");
    const due = r2(Number(o!.extra_due || 0));
    if (!due) fail("Este pedido no tiene diferencia pendiente.");
    const ref = clean(b.ref, 120) || `Marcado por ${by}`;
    const { error: e2 } = await db.from("orders").update({ extra_due: 0, extra_paid: r2(Number(o!.extra_paid || 0) + due), extra_paid_at: new Date().toISOString(), extra_ref: ref }).eq("id", o!.id).eq("extra_due", o!.extra_due);
    if (e2) throw e2;
    await db.from("order_events").insert({ order_id: o!.id, status: o!.status, actor: user!.id, note: `${due > 0 ? `Diferencia de $${due.toFixed(2)} cobrada` : `Devueltos $${(-due).toFixed(2)} al cliente`} · ${ref}`.slice(0, 500) });
    const stamps = await topUpStamps(o!.id);
    return { ok: true, code: o!.code, amount: due, stamps };
  },

  // Convierte un enlace de ubicación de WhatsApp/Google Maps (incluidos los cortos) en coordenadas
  async ubicar(b, user) {
    await staffName(user);
    let url = clean(b.url, 500);
    const direct = coordsIn(url);
    if (direct) return direct;
    const googleHost = (u: string) => { try { return /(^|\.)(google\.[a-z.]+|goo\.gl)$/i.test(new URL(u).hostname); } catch { return false; } };
    for (let i = 0; i < 5 && /^https?:\/\//.test(url); i++) {
      if (!googleHost(url)) fail("Pega un enlace de Google Maps o la ubicación que te mandaron por WhatsApp.");
      const r = await fetch(url, { redirect: "manual" });
      const next = r.headers.get("location");
      if (!next) { const html = await r.text(); return coordsIn(html) ?? fail("No encontramos coordenadas en ese enlace. Marca el punto en el mapa."); }
      url = new URL(next, url).href;
      const c = coordsIn(url); if (c) return c;
    }
    return fail("No encontramos coordenadas en ese enlace. Marca el punto en el mapa.");
  },

  // Cuenta del cliente: la crea la primera vez (con sellos de bienvenida) y devuelve su tarjeta
  async perfil(b, user) {
    if (!user) fail("Inicia sesión con Google para ver tu cuenta.");
    const c = await ensureCustomer(user!, b.ref);
    return await accountSummary(c);
  },

  async guardar_perfil(b, user) {
    if (!user) fail("Inicia sesión con Google.");
    const c = await ensureCustomer(user!);
    const patch: Record<string, unknown> = {};
    if (b.full_name !== undefined) patch.full_name = clean(b.full_name, 80);
    if (b.phone) patch.phone = normPhone(b.phone);
    if (b.address !== undefined) patch.address = clean(b.address, 200) || null;
    if (b.reference !== undefined) patch.reference = clean(b.reference, 200) || null;
    if (b.birthday) {
      if (c.birthday) fail("Tu fecha de cumpleaños ya está registrada. Si hay un error, escríbenos.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.birthday) || isNaN(Date.parse(b.birthday))) fail("Revisa la fecha de cumpleaños.");
      patch.birthday = b.birthday;
    }
    if (Object.keys(patch).length) await db.from("customers").update(patch).eq("user_id", user!.id);
    const { data } = await db.from("customers").select("*").eq("user_id", user!.id).single();
    return await accountSummary(data!);
  },

  // Nuevo intento de pago con tarjeta para un pedido no pagado
  async pagar(b) {
    const o = await orderByToken(b.tracking_token);
    if (o.payment_status === "pagado") fail("Este pedido ya está pagado.");
    if (o.status === "cancelado") fail("Este pedido fue cancelado.");
    const n = Number(String(o.payment_ref ?? "").split("-").pop()) || 0;
    const total = await groupTotal(o);
    const pp = payphoneParams(o, n + 1, total);
    await db.from("orders").update({ payment_method: "tarjeta", payment_ref: pp.clientTransactionId, payment_status: "pendiente" }).eq("id", o.id);
    if (o.group_id) await db.from("orders").update({ payment_method: "tarjeta" }).eq("group_id", o.group_id).neq("id", o.id);
    return { code: o.code, tracking_token: o.tracking_token, total, payphone: pp };
  },

  // Payphone redirige a /pago?id=...&clientTransactionId=...
  async confirmar(b) {
    const id = Number(b.id), clientTxId = clean(b.clientTransactionId, 50);
    if (!id || !clientTxId) fail("Faltan datos del pago.");
    if (!/^BS-\d+-\d+$/.test(clientTxId)) fail("Pago no válido.");
    const { data: o } = await db.from("orders").select("*")
      .or(`payment_ref.eq.${clientTxId},payment_ref.like."${clientTxId} |*"`).maybeSingle();
    if (!o) fail("No encontramos el pedido de este pago.");
    if (o.payment_status === "pagado") return { ok: true, code: o.code, tracking_token: o.tracking_token };

    const r = await fetch("https://paymentbox.payphonetodoesposible.com/api/confirm", {
      method: "POST",
      headers: { Authorization: `Bearer ${PAYPHONE_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ id, clientTxId }),
    });
    const p = await r.json().catch(() => ({}));
    const approved = p?.statusCode === 3 && Number(p?.amount) === Math.round((await groupTotal(o)) * 100);
    if (approved) {
      const ref = `${clientTxId} | Payphone ${p.transactionId} | ${p.cardBrand ?? ""} ${p.lastDigits ?? ""}`.trim();
      const paidAt = new Date().toISOString();
      await db.from("orders").update({ payment_status: "pagado", status: "confirmado", paid_at: paidAt, payment_ref: ref }).eq("id", o.id);
      // la otra entrega del mismo pago también queda pagada
      if (o.group_id) await db.from("orders").update({ payment_status: "pagado", status: "confirmado", paid_at: paidAt, payment_ref: `${ref} (pago junto con ${o.code})` })
        .eq("group_id", o.group_id).neq("id", o.id).neq("status", "cancelado");
      return { ok: true, code: o.code, tracking_token: o.tracking_token };
    }
    await db.from("orders").update({ payment_status: "fallido" }).eq("id", o.id);
    return { ok: false, code: o.code, tracking_token: o.tracking_token, message: p?.message || "El pago no fue aprobado." };
  },

  // Cómo pagar por Deuna, Peigo o transferencia: solo para quien tiene un pedido sin pagar
  // (así los datos de la cuenta no quedan publicados para cualquiera)
  async pago_info(b) {
    const o = await orderByToken(b.tracking_token);
    if (o.payment_status === "pagado" || o.status === "cancelado") fail("Este pedido ya no necesita pago.");
    const s = await getSettings();
    const { data: pv } = await db.from("pagos_privados").select("*").maybeSingle();
    return { code: o.code, total: await groupTotal(o), bank_info: (pv as any)?.bank_info ?? s.bank_info, qr: await payQrs() };
  },

  // Permiso para subir un comprobante a un pedido aún no pagado
  async subir(b) {
    const o = await orderByToken(b.tracking_token);
    if (o.payment_status === "pagado" || o.status === "cancelado") fail("Este pedido ya no necesita comprobante.");
    const path = `${o.id}/${crypto.randomUUID()}`;
    const { data: up, error } = await db.storage.from("comprobantes").createSignedUploadUrl(path);
    if (error) throw error;
    return { path, token: up.token };
  },

  // El cliente subió la foto del comprobante de transferencia
  async comprobante(b) {
    const o = await orderByToken(b.tracking_token);
    const path = clean(b.path, 200);
    if (!path.startsWith(`${o.id}/`)) fail("Comprobante no válido.");
    const { data: files } = await db.storage.from("comprobantes").list(o.id);
    if (!files?.some((f) => `${o.id}/${f.name}` === path)) fail("No recibimos la foto del comprobante. Inténtalo de nuevo.");
    if (o.payment_status === "pagado" || o.status === "cancelado") fail("Este pedido ya no necesita comprobante.");
    await updateGroup(o, {
      transfer_receipt_path: path, payment_ref: clean(b.reference, 60) || null, payment_method: "transferencia",
      payment_status: "en_revision", status: "por_confirmar",
    });
    return { ok: true, code: o.code, tracking_token: o.tracking_token };
  },
};

// Lo que llega de internet no puede traer campos internos (_quoteCart, _no_welcome…): solo los pone el servidor.
const publico = (b: any) => (b && typeof b === "object" && !Array.isArray(b) ? Object.fromEntries(Object.entries(b).filter(([k]) => !k.startsWith("_"))) : {}) as any;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const body = publico(await req.json().catch(() => ({})));
    const fn = actions[String(body.action)];
    if (!fn) return json({ error: "Acción desconocida" }, 400);
    return json(await fn(body, await userFrom(req)));
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Tuvimos un problema. Intenta de nuevo en un momento." }, 500);
  }
});
