// The Bakery Side — avisos en el celular (Web Push) para cocina, moto y master, correos al cliente en cada paso y avisos de aliados
// Acciones:
//   key     → llave pública para suscribirse (se crea la primera vez)
//   notify  → la base de datos avisa un evento de un pedido (requiere x-hook-secret)
//   test    → manda un aviso de prueba a los dispositivos del usuario que llama
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildPushPayload } from "npm:@block65/webcrypto-web-push@2.0.0";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const SUBJECT = "mailto:pedidos@thebakeryside.com";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function secret(key: string) {
  const { data } = await db.from("app_secrets").select("value").eq("key", key).maybeSingle();
  return data?.value as string | undefined;
}
// Llaves VAPID: se generan una sola vez y se guardan en la base (nunca salen de aquí, salvo la pública)
async function vapid() {
  let pub = await secret("vapid_public"), priv = await secret("vapid_private");
  if (!pub || !priv) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
    pub = b64url(await crypto.subtle.exportKey("raw", kp.publicKey));
    priv = (await crypto.subtle.exportKey("jwk", kp.privateKey)).d!;
    const { error } = await db.from("app_secrets").insert([{ key: "vapid_public", value: pub }, { key: "vapid_private", value: priv }]);
    if (error) { // otra llamada las creó al mismo tiempo
      pub = await secret("vapid_public"); priv = await secret("vapid_private");
    }
  }
  return { subject: SUBJECT, publicKey: pub!, privateKey: priv! };
}

type Sub = { id: number; endpoint: string; p256dh: string; auth: string };
type Msg = { title: string; body: string; url: string; tag?: string };

async function send(subs: Sub[], msg: Msg) {
  if (!subs.length) return 0;
  const keys = await vapid();
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const payload = await buildPushPayload(
        { data: msg, options: { ttl: 3600, urgency: "high" } },
        { endpoint: s.endpoint, expirationTime: null, keys: { p256dh: s.p256dh, auth: s.auth } },
        keys,
      );
      const r = await fetch(s.endpoint, payload);
      if (r.status === 404 || r.status === 410) await db.from("push_subscriptions").delete().eq("id", s.id); // dispositivo ya no existe
      else if (r.ok) ok++;
      else console.error("push", r.status, await r.text());
    } catch (e) { console.error("push", e); }
  }));
  return ok;
}

// Dispositivos de cocina y master (solo si la persona sigue teniendo acceso)
async function staffSubs(includeKitchen: boolean) {
  const { data: profs } = await db.from("profiles").select("user_id,role,is_master");
  const masters = new Set((profs ?? []).filter((p) => p.is_master).map((p) => p.user_id));
  const kitchen = new Set((profs ?? []).filter((p) => p.role === "admin" || p.is_master).map((p) => p.user_id));
  const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth,panel,user_id").in("panel", ["cocina", "master"]);
  return (data ?? []).filter((s) => (s.panel === "master" && masters.has(s.user_id)) || (includeKitchen && s.panel === "cocina" && kitchen.has(s.user_id)));
}
async function riderSubs(riderId: number | null) {
  if (!riderId) return [];
  const { data: r } = await db.from("riders").select("user_id,active,archived_at").eq("id", riderId).maybeSingle();
  if (!r?.user_id || r.archived_at) return [];
  const { data } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("panel", "moto").eq("user_id", r.user_id);
  return data ?? [];
}

const money = (n: unknown) => "$" + Number(n).toFixed(2);
const hhmm = (d: string) => new Date(d).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const dayHm = (d: string) => new Date(d).toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const dayOnly = (d: string) => new Date(d).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Guayaquil" });
const hmx = (ms: number) => hhmm(new Date(ms).toISOString()).replace(":", "h");
// Rango que ve el cliente: agendado = su franja; "lo antes posible" = desde la hora estimada redondeada a 15 min
function rangeOf(o: any, win: number) {
  const exact = Boolean(o.scheduled_for), t = new Date(o.scheduled_for || o.eta).getTime();
  const start = exact ? t : Math.ceil(t / 900000) * 900000;
  return `${hmx(start)} – ${hmx(start + win * 60000)}`;
}
const short = (t: string, n = 60) => (t.length > n ? t.slice(0, n - 1) + "…" : t);


// ---------- correos al cliente (Resend) ----------
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const MAIL_FROM = Deno.env.get("MAIL_FROM") ?? "The Bakery Side <pedidos@thebakeryside.com>";
const SITE = Deno.env.get("SITE_URL") ?? "https://thebakeryside.com";
const escH = (t: unknown) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

async function customerEmail(o: any) {
  if (o.customer_email) return String(o.customer_email);
  if (o.user_id) { const { data } = await db.auth.admin.getUserById(o.user_id); if (data?.user?.email) return data.user.email; }
  return o.invoice_email ? String(o.invoice_email) : null;
}
async function orderPin(id: string) {
  const { data } = await db.from("order_pins").select("pin").eq("order_id", id).maybeSingle();
  return data?.pin as string | undefined;
}

function mailHtml(o: any, m: { title: string; lead: string; pin?: string; step: number; extra?: string; win?: number; linked?: string }) {
  const first = escH(String(o.customer_name).split(" ")[0]);
  const link = `${SITE}/pedido?t=${o.tracking_token}`;
  const steps = ["Pago confirmado", "En preparación", "Listo", "En camino", "Entregado"];
  const bar = m.step >= 0 ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr>${steps.map((st, i) => `<td align="center" width="20%" style="font-size:11px;color:${i <= m.step ? "#1C1714" : "#a39a90"};font-weight:${i === m.step ? "bold" : "normal"};padding:0 2px"><div style="height:6px;border-radius:3px;background:${i <= m.step ? "#C68A4E" : "#EDE8DA"};margin-bottom:6px"></div>${st}</td>`).join("")}</tr></table>` : "";
  const items = (o.order_items ?? []).map((i: any) => `<tr><td style="padding:4px 0;font-size:14px;color:#1C1714">${i.quantity} × ${escH(i.name)}</td><td align="right" style="padding:4px 0;font-size:14px;color:#554741">${money(i.line_total ?? 0)}</td></tr>`).join("");
  const win = m.win ?? 30;
  const when = o.scheduled_for ? `Entrega el <b>${escH(dayOnly(o.scheduled_for))}</b>, entre <b>${escH(rangeOf(o, win))}</b>` : o.eta ? `Llega entre <b>${escH(rangeOf(o, win))}</b>` : "";
  const pin = m.pin ? `<div style="margin:20px 0;border:2px solid #C68A4E;border-radius:14px;padding:16px;text-align:center;background:#FBF6EE">
      <div style="font-size:11px;letter-spacing:2px;color:#8a7f76;font-weight:bold">TU PIN DE ENTREGA</div>
      <div style="font-size:38px;letter-spacing:12px;font-weight:bold;color:#1C1714;margin:6px 0 4px;font-family:'Courier New',monospace">${escH(m.pin)}</div>
      <div style="font-size:13px;color:#554741;line-height:1.45">${o.recipient_name ? "Como es un regalo, compártelo con quien lo recibe. " : ""}${o.fulfillment === "pickup" ? "Muéstralo al retirar tu pedido en nuestra cocina." : "Dáselo al motorizado solo cuando tengas el pedido en tus manos."}</div></div>` : "";
  return `<!doctype html><html lang="es"><body style="margin:0;background:#F4F1EA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border-radius:18px;padding:28px 24px;border:1px solid #E6E1D3">
    <div style="font-size:12px;letter-spacing:3px;color:#C68A4E;font-weight:bold">THE BAKERY SIDE</div>
    <div style="font-size:13px;color:#8a7f76;margin-top:2px">Pedido ${escH(o.code)}</div>
    <h1 style="margin:14px 0 8px;font-size:26px;line-height:1.2;color:#1C1714">${escH(m.title)}</h1>
    <p style="margin:0;font-size:15px;line-height:1.55;color:#554741">Hola ${first}, ${m.lead}</p>
    ${bar}
    ${when && m.step >= 0 && m.step < 4 ? `<p style="margin:14px 0 0;font-size:15px;color:#1C1714">${when}</p>` : ""}
    ${pin}
    ${m.linked ? `<p style="margin:14px 0 0;font-size:14px;color:#554741;background:#FBF6EE;border-radius:10px;padding:10px 12px">${m.linked}</p>` : ""}
    ${m.extra ?? ""}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;border-top:1px solid #EDE8DA;padding-top:10px">${items}
      <tr><td style="padding:4px 0;font-size:14px;color:#554741">Envío</td><td align="right" style="padding:4px 0;font-size:14px;color:#554741">${money(o.delivery_fee)}</td></tr>${Number(o.iva_added) > 0 ? `
      <tr><td style="padding:4px 0;font-size:14px;color:#554741">IVA 15 %</td><td align="right" style="padding:4px 0;font-size:14px;color:#554741">${money(o.iva_added)}</td></tr>` : ""}
      <tr><td style="padding:8px 0 0;font-size:16px;font-weight:bold;color:#1C1714">Total</td><td align="right" style="padding:8px 0 0;font-size:16px;font-weight:bold;color:#1C1714">${money(o.total)}</td></tr></table>
    <div style="text-align:center;margin-top:24px"><a href="${link}" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:12px;font-size:15px">Ver mi pedido</a></div>
    <p style="margin:24px 0 0;font-size:12px;color:#a39a90;text-align:center">Dulces hechos con cariño · Guayaquil y Samborondón</p>
  </div></body></html>`;
}

// Pedido como invitado: si crea su cuenta con Google con este correo en 30 días, se le suman los sellos de este pedido
function guestStampsBox(o: any) {
  const n = Math.floor(Math.max(Number(o.subtotal ?? 0) - Number(o.discount ?? 0), 0) / 10);
  const mail = escH(o.customer_email ?? "");
  const gain = n > 0 ? `los ${n === 1 ? "1 sello" : n + " sellos"} de este pedido, además de 2 sellos de regalo` : "2 sellos de regalo para empezar tu tarjeta";
  return `<div style="margin:18px 0 0;border-radius:14px;background:#C68A4E;padding:14px 16px;text-align:center"><div style="font-size:16px;font-weight:bold;color:#1C1714">🎁 No pierdas tus sellos</div><div style="font-size:13px;color:#1C1714;margin:4px 0 10px">Crea tu cuenta con Google usando ${mail ? `<b>${mail}</b>` : "este correo"} y te sumamos ${gain}. Tienes 30 días.</div><a href="${SITE}/cuenta" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:10px;font-size:14px">Crear mi cuenta</a></div>`;
}
async function mailCustomer(o: any, event: string) {
  if (!RESEND_KEY) return false; // sin clave de Resend, no se envían correos (los avisos push siguen igual)
  const to = await customerEmail(o);
  if (!to) return false;
  const rider = o.riders?.full_name ? escH(String(o.riders.full_name).split(" ")[0]) : null;
  let m: { subject: string; title: string; lead: string; pin?: string; step: number; extra?: string } | null = null;
  switch (event) {
    case "pagado": case "pago_confirmado":
      m = { subject: `Confirmamos tu pedido ${o.code} 🧁`, title: "¡Pedido confirmado!", lead: "recibimos tu pago y tu pedido ya está en nuestra cocina. Te escribiremos en cada paso.", step: 0,
        extra: String(o.address ?? "").startsWith("⚠️ Dirección por completar") ? `<div style="margin:18px 0 0;border-radius:14px;background:#C68A4E;padding:14px 16px;text-align:center"><div style="font-size:16px;font-weight:bold;color:#1C1714">📍 Falta tu dirección exacta</div><div style="font-size:13px;color:#1C1714;margin:4px 0 10px">Ya tenemos tu ubicación en el mapa. Escribe tu manzana y villa (o calle y número) para que el motorizado llegue directo a tu puerta.</div><a href="${SITE}/pedido?t=${o.tracking_token}" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:10px;font-size:14px">Completar mi dirección</a></div>` : undefined }; break;
    case "preparando":
      m = { subject: `Estamos preparando tu pedido ${o.code}`, title: "Manos a la masa", lead: "ya estamos preparando tu pedido con todo el cariño.", step: 1 }; break;
    case "listo":
      m = o.fulfillment === "pickup"
        ? { subject: `Tu pedido ${o.code} está listo para retirar`, title: "¡Listo para retirar!", lead: "tu pedido ya está listo. Puedes pasar a retirarlo por nuestra cocina cuando quieras.", step: 2 }
        : { subject: `Tu pedido ${o.code} está listo`, title: "¡Está listo!", lead: `tu pedido está listo y ${rider ? `${rider} lo recoge` : "sale hacia ti"} en unos minutos.`, step: 2 }; break;
    case "en_camino":
      m = { subject: `Tu pedido ${o.code} va en camino 🛵`, title: "Va en camino", lead: `${rider ? `${rider} salió con tu pedido` : "tu pedido ya salió hacia ti"}. ¡Prepárate para recibirlo!`, step: 3 }; break;
    case "entregado":
      m = { subject: `¡Entregado! Gracias por tu pedido ${o.code}`, title: "¡Que lo disfrutes!", lead: "tu pedido fue entregado. Gracias por elegirnos; nos encantaría saber qué tal te pareció.", step: 4,
        extra: o.user_id ? `<div style="margin:18px 0 0;border-radius:14px;background:#C68A4E;padding:14px 16px;text-align:center"><div style="font-size:16px;font-weight:bold;color:#1C1714">🎁 HOY: califica tu pedido y gana 1 sello</div><div style="font-size:13px;color:#1C1714;margin:4px 0 10px">Califica todos los productos de este pedido y sumas 1 sello a tu tarjeta.</div><a href="${SITE}/cuenta?tab=pedidos" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:10px;font-size:14px">Calificar mi pedido</a></div>` : guestStampsBox(o) }; break;
    case "cancelado":
      m = { subject: `Tu pedido ${o.code} fue cancelado`, title: "Pedido cancelado", lead: `cancelamos tu pedido${o.cancel_reason ? ` (${escH(o.cancel_reason)})` : ""}. Si ya habías pagado, te devolvemos el dinero. Escríbenos si tienes dudas.`, step: -1 }; break;
  }
  if (!m) return false;
  const { data: st } = await db.from("settings").select("eta_window_minutes").maybeSingle();
  (m as any).win = Number(st?.eta_window_minutes ?? 30);
  if (o.group_id && (event === "pagado" || event === "pago_confirmado")) {
    const { data: sib } = await db.from("orders").select("code,scheduled_for,eta").eq("group_id", o.group_id).neq("id", o.id);
    if (sib?.length) (m as any).linked = `Tu pago incluye otra entrega: ${sib.map((x: any) => `pedido <b>${escH(x.code)}</b> ${x.scheduled_for ? `el ${escH(dayOnly(x.scheduled_for))} entre ${escH(rangeOf(x, (m as any).win))}` : "para hoy"}`).join(" y ")}. Te avisamos de cada una por separado.`;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `${o.id}-${event}` },
    body: JSON.stringify({ from: MAIL_FROM, to: [to], subject: m.subject, html: mailHtml(o, m), tags: [{ name: "evento", value: event }] }),
  });
  if (!r.ok) { console.error("correo", r.status, await r.text()); return false; }
  return true;
}

// ---------- recordatorios de fechas especiales (cumpleaños de mamá, aniversario…) ----------
// Se llama una vez al día (pg_cron). Avisa 3 días antes, una sola vez por año.
const DAYS_BEFORE = 3;
async function dateReminders() {
  if (!RESEND_KEY) return { sent: 0 };
  const t = new Date(Date.now() - 5 * 3600000 + DAYS_BEFORE * 86400000); // fecha de Guayaquil dentro de 3 días
  const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, d = t.getUTCDate();
  const { data: rows } = await db.from("customer_dates").select("id,user_id,label,kind,last_reminded_year")
    .eq("month", m).eq("day", d).or(`last_reminded_year.is.null,last_reminded_year.lt.${y}`).limit(200);
  const dayTxt = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  let sent = 0;
  for (const r of rows ?? []) {
    const { data: c } = await db.from("customers").select("full_name,email").eq("user_id", r.user_id).maybeSingle();
    const to = c?.email || (await db.auth.admin.getUserById(r.user_id)).data?.user?.email;
    if (!to) continue;
    const first = escH(String(c?.full_name || "").split(" ")[0]);
    const label = escH(r.label);
    const what = r.kind === "cumple" ? `el cumpleaños de ${label}` : r.kind === "aniversario" ? `su aniversario (${label})` : label;
    const icon = r.kind === "cumple" ? "🎂" : r.kind === "aniversario" ? "💛" : "📅";
    const raw = String(r.label).slice(0, 60);
    const subject = `${icon} En 3 días es ${r.kind === "cumple" ? `el cumpleaños de ${raw}` : r.kind === "aniversario" ? `su aniversario (${raw})` : raw}`;
    const html = `<!doctype html><html lang="es"><body style="margin:0;background:#F4F1EA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border-radius:18px;padding:28px 24px;border:1px solid #E6E1D3">
    <div style="font-size:12px;letter-spacing:3px;color:#C68A4E;font-weight:bold">THE BAKERY SIDE</div>
    <div style="font-size:44px;margin:14px 0 4px">${icon}</div>
    <h1 style="margin:0 0 8px;font-size:26px;line-height:1.2;color:#1C1714">Se acerca ${what}</h1>
    <p style="margin:0;font-size:15px;line-height:1.55;color:#554741">Hola${first ? " " + first : ""}, te recordamos que es el <b>${escH(dayTxt)}</b>. ¿Le enviamos un detalle dulce? Lo llevamos a su puerta con tu tarjeta y tu mensaje.</p>
    <div style="text-align:center;margin-top:24px"><a href="${SITE}/?regalo=1" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:12px;font-size:15px">Enviar un regalo</a></div>
    <p style="margin:24px 0 0;font-size:12px;color:#a39a90;text-align:center">Recibes este recordatorio porque guardaste esta fecha en tu cuenta. Puedes quitarla en <a href="${SITE}/cuenta" style="color:#a39a90">Mi cuenta</a>.</p>
  </div></body></html>`;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `fecha-${r.id}-${y}` },
      body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, html, tags: [{ name: "evento", value: "fecha_especial" }] }),
    });
    if (!res.ok) { console.error("recordatorio", res.status, await res.text()); continue; }
    await db.from("customer_dates").update({ last_reminded_year: y }).eq("id", r.id);
    sent++;
  }
  return { sent };
}


// ---------- aliados (tiendas que venden TBS) ----------
// Correos a la persona titular (de «usted», cercanos y firmados) y avisos al celular de TBS.
const DOW = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const gyeNow = () => new Date(Date.now() - 5 * 3600000);
const addD = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const longDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
function partnerNext(p: any) {
  const today = gyeNow().toISOString().slice(0, 10);
  for (let i = 0; i < 15; i++) {
    const d = addD(today, i);
    if (new Date(d + "T12:00:00Z").getUTCDay() !== p.delivery_weekday) continue;
    const cut = new Date(`${d}T${String(p.delivery_time).slice(0, 5)}:00-05:00`).getTime() - p.lead_hours * 3600000;
    if (cut > Date.now()) return { day: d, cutoff: cut };
  }
  return null;
}
function partnerMail(p: any, m: { title: string; body: string; cta?: string; ctaUrl?: string; foot?: string }) {
  const first = escH(String(p.owner_name || "").split(" ")[0]);
  return `<!doctype html><html lang="es"><body style="margin:0;background:#F4F1EA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border-radius:18px;padding:28px 24px;border:1px solid #E6E1D3">
    <div style="font-size:12px;letter-spacing:3px;color:#C68A4E;font-weight:bold">THE BAKERY SIDE · ALIADOS</div>
    <div style="font-size:13px;color:#8a7f76;margin-top:2px">${escH(p.trade_name)}</div>
    <h1 style="margin:14px 0 8px;font-size:25px;line-height:1.2;color:#1C1714">${m.title}</h1>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#554741">Hola, ${first}:</p>
    <div style="font-size:15px;line-height:1.6;color:#554741">${m.body}</div>
    ${m.cta ? `<div style="text-align:center;margin-top:22px"><a href="${m.ctaUrl ?? SITE + "/aliados"}" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:12px;font-size:15px">${m.cta}</a></div>` : ""}
    <p style="margin:24px 0 0;font-size:15px;color:#1C1714">Con cariño,<br><b>Boris y Ale</b> · The Bakery Side 🤎</p>
    <p style="margin:18px 0 0;font-size:12px;color:#a39a90">${m.foot ?? "Recibe este correo porque su negocio es aliado de The Bakery Side. ¿Dudas? Respóndanos aquí o escríbanos por WhatsApp al 0980726717."}</p>
  </div></body></html>`;
}
async function sendPartnerMail(p: any, subject: string, html: string, key: string, tag: string) {
  if (!RESEND_KEY || !p.owner_email) return false;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: MAIL_FROM, to: [p.owner_email], subject, html, tags: [{ name: "evento", value: tag }] }),
  });
  if (!r.ok) { console.error("correo aliado", r.status, await r.text()); return false; }
  return true;
}
async function partnerEvent(eventId: number) {
  const { data: e } = await db.from("partner_events").select("*, partners(*)").eq("id", eventId).maybeSingle();
  if (!e?.partners) return { sent: 0 };
  const p = e.partners, d = e.detail || {};
  let sent = 0;
  const staff = async (title: string, body: string) => { sent += await send(await staffSubs(false), { title, body, url: "/master", tag: `al-${p.id}` }); };
  if (e.action === "pedido") {
    const { data: o } = await db.from("partner_orders").select("*, partner_order_items(name,qty,price)").eq("code", d.code).maybeSingle();
    if (!o) return { sent };
    const items = (o.partner_order_items ?? []).map((i: any) => `${i.qty} ${i.name}`).join(", ");
    sent += await send(await staffSubs(true), { title: `🤝 ${p.trade_name} pidió ${o.code} · ${money(o.total)}`, body: `${short(items, 90)} — entrega ${longDay(o.deliver_on)}`, url: "/master", tag: `al-${o.code}` });
    const rows = (o.partner_order_items ?? []).map((i: any) => `<tr><td style="padding:4px 0;font-size:14px;color:#1C1714">${i.qty} × ${escH(i.name)}</td><td align="right" style="padding:4px 0;font-size:14px;color:#554741">${money(i.qty * i.price)}</td></tr>`).join("");
    const cut = new Date(new Date(`${o.deliver_on}T${String(p.delivery_time).slice(0, 5)}:00-05:00`).getTime() - p.lead_hours * 3600000).toISOString();
    await sendPartnerMail(p, `🧁 Recibimos su pedido ${o.code}`, partnerMail(p, {
      title: "¡Recibimos su pedido!",
      body: `<p>Gracias por su pedido <b>${escH(o.code)}</b>. Ya está en nuestra agenda para el <b>${escH(longDay(o.deliver_on))}</b> a las ${escH(String(p.delivery_time).slice(0, 5).replace(":", "h"))}.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border-top:1px solid #EDE8DA;padding-top:8px">${rows}
        <tr><td style="padding:4px 0;font-size:14px;color:#554741">Subtotal</td><td align="right" style="font-size:14px;color:#554741">${money(o.subtotal)}</td></tr>
        <tr><td style="padding:4px 0;font-size:14px;color:#554741">IVA</td><td align="right" style="font-size:14px;color:#554741">${money(o.iva)}</td></tr>
        <tr><td style="padding:8px 0 0;font-size:16px;font-weight:bold;color:#1C1714">Total</td><td align="right" style="padding:8px 0 0;font-size:16px;font-weight:bold;color:#1C1714">${money(o.total)}</td></tr></table>
        <p style="font-size:13px;color:#8a7f76">Si necesita cambiarlo, puede cancelarlo con su PIN en el portal hasta el ${escH(dayHm(cut))}. Desde ese momento empezamos a prepararlo.</p>`,
      cta: "Ver mi pedido",
    }), `al-pedido-${o.id}`, "aliado_pedido");
  } else if (e.action === "cancelar_pedido") {
    await staff(`✖️ ${p.trade_name} canceló ${d.code}`, "Lo canceló la persona titular con su PIN, antes del cierre.");
    await sendPartnerMail(p, `Cancelamos su pedido ${d.code}`, partnerMail(p, {
      title: "Su pedido quedó cancelado",
      body: `<p>Tal como lo pidió, cancelamos el pedido <b>${escH(d.code)}</b>. No tiene ningún costo.</p><p>Cuando quiera, puede hacer uno nuevo antes del cierre. Si fue un error, escríbanos y lo vemos juntos.</p>`,
      cta: "Ir al portal",
    }), `al-cancel-${e.id}`, "aliado_cancelado");
  } else if (["pedido_entregado", "pago_registrado", "cambio_fecha", "foto_entrega"].includes(e.action)) {
    const { data: o } = await db.from("partner_orders").select("*, partner_order_items(name,qty,price)").eq("code", d.code).maybeSingle();
    if (!o) return { sent };
    const items = (o.partner_order_items ?? []).map((i: any) => `<li>${i.qty} × ${escH(i.name)}</li>`).join("");
    const photo = o.delivery_photo ? `<p style="margin:16px 0 4px;font-size:13px;color:#8a7f76">Foto de la entrega:</p><a href="${escH(o.delivery_photo)}"><img src="${escH(o.delivery_photo)}" alt="Foto de la entrega ${escH(o.code)}" width="472" style="display:block;width:100%;max-width:472px;border-radius:12px;border:1px solid #E6E1D3"></a>` : "";
    if (e.action === "pedido_entregado") {
      const exp = addD(gyeNow().toISOString().slice(0, 10), Number(p.shelf_days || 8));
      await sendPartnerMail(p, `✅ Entregamos su pedido ${o.code}`, partnerMail(p, {
        title: "¡Su pedido llegó!",
        body: `<p>Dejamos su pedido <b>${escH(o.code)}</b> en ${escH(p.trade_name)}${o.received_by ? `; lo recibió <b>${escH(o.received_by)}</b>` : ""}.</p>
          <ul style="padding-left:18px;margin:8px 0">${items}</ul>
          <p>Por favor guarden las latas de inmediato en la nevera (4 °C o menos). Se pueden vender hasta el <b>${escH(longDay(exp))}</b>; la fecha está en cada lata.</p>
          <p>${o.paid_at ? `Su pago de <b>${money(o.paid_amount ?? o.total)}</b> ya está registrado. ¡Gracias!` : `Total a pagar: <b>${money(o.total)}</b> (IVA incluido).`}</p>
          <p style="font-size:13px;color:#8a7f76">Si algo no está bien, escríbanos con una foto dentro de las 24 horas y lo solucionamos. Desde hoy, su equipo ya ve estas latas en el stock del portal.</p>${photo}`,
        cta: "Ver en el portal",
      }), `al-entregado-${o.id}`, "aliado_entregado");
    } else if (e.action === "foto_entrega") {
      await sendPartnerMail(p, `📷 Foto de la entrega ${o.code}`, partnerMail(p, {
        title: "Foto de su entrega",
        body: `<p>Le dejamos la foto de la entrega del pedido <b>${escH(o.code)}</b>, como respaldo.</p>${photo}`,
      }), `al-foto-${e.id}`, "aliado_foto");
    } else if (e.action === "pago_registrado") {
      await staff(`💵 ${p.trade_name} pagó ${o.code}`, `${money(d.monto ?? o.total)}${d.forma ? ` · ${d.forma}` : ""}`);
      await sendPartnerMail(p, `💵 Recibimos su pago del pedido ${o.code}`, partnerMail(p, {
        title: "¡Gracias por su pago!",
        body: `<p>Recibimos <b>${money(o.paid_amount ?? o.total)}</b>${o.paid_method ? ` por ${escH(String(o.paid_method).toLowerCase())}` : ""} del pedido <b>${escH(o.code)}</b>${o.paid_ref ? ` (comprobante ${escH(o.paid_ref)})` : ""}.</p>
          <p>${o.invoice_no ? `Factura: <b>${escH(o.invoice_no)}</b>.` : `La factura electrónica le llegará a ${escH(p.invoice_email || p.owner_email)}.`}</p>`,
        cta: "Ver mis pedidos",
      }), `al-pago-${o.id}-${new Date(o.paid_at ?? Date.now()).getTime()}`, "aliado_pago");
    } else if (e.action === "cambio_fecha" && o.status !== "cancelado" && d.ahora) {
      await sendPartnerMail(p, `📅 Nueva fecha de entrega para su pedido ${o.code}`, partnerMail(p, {
        title: "Cambiamos la fecha de entrega",
        body: `<p>Como lo conversamos, su pedido <b>${escH(o.code)}</b> se entrega el <b>${escH(longDay(o.deliver_on))}</b>${d.antes ? ` (antes: ${escH(longDay(d.antes))})` : ""}, alrededor de las ${escH(String(p.delivery_time).slice(0, 5).replace(":", "h"))}.</p>
          <ul style="padding-left:18px;margin:8px 0">${items}</ul>`,
        cta: "Ver mi pedido",
      }), `al-fecha-${e.id}`, "aliado_fecha");
    }
  } else if (e.action === "registro" || e.action === "editar_registro") {
    await staff(`🤝 ${p.trade_name} completó su registro`, `${p.owner_name} creó su PIN y aceptó los términos.${p.agreement_path ? "" : " Falta el acuerdo firmado."}`);
  } else if (e.action === "subio_acuerdo") {
    await staff(`📄 ${p.trade_name} subió el acuerdo firmado`, "Revísalo en Master → Aliados y activa la cuenta.");
  } else if (e.action === "primer_ingreso") {
    await staff(`👋 ${p.owner_name} entró al portal`, `${p.trade_name} está completando su registro.`);
  }
  return { sent };
}
// Cada hora (pg_cron): cierre 24 h y 3 h antes si no hay pedido; a las 10h00, venta de ayer sin anotar.
async function partnerReminders() {
  const { data: ps } = await db.from("partners").select("*").eq("status", "activo").not("pin_hash", "is", null);
  const now = gyeNow(), todayS = now.toISOString().slice(0, 10), hour = now.getUTCHours();
  let mailed = 0;
  for (const p of ps ?? []) {
    const n = partnerNext(p);
    if (n) {
      const { count } = await db.from("partner_orders").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("deliver_on", n.day).neq("status", "cancelado");
      const h = (n.cutoff - Date.now()) / 3600000;
      const kind = h > 20 && h <= 26 ? "24h" : h > 1.5 && h <= 4 ? "3h" : null;
      if (!count && kind) {
        const { count: done } = await db.from("partner_events").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("action", "aviso_cierre").contains("detail", { day: n.day, kind });
        if (!done) {
          const cutTxt = dayHm(new Date(n.cutoff).toISOString());
          const ok = await sendPartnerMail(p, kind === "24h" ? `⏰ Mañana cierra el pedido de ${p.trade_name}` : `⏰ Quedan pocas horas para pedir`, partnerMail(p, {
            title: kind === "24h" ? "Mañana cierra su pedido de la semana" : "Su pedido cierra en unas horas",
            body: `<p>Le recordamos con cariño que el pedido para la entrega del <b>${escH(longDay(n.day))}</b> se recibe hasta el <b>${escH(cutTxt)}</b>.</p>
              <p>En el portal ya le dejamos una <b>recomendación</b> según lo que su equipo anotó esta semana, para que no le falte ni le sobre. Solo revísela y confírmela con su PIN.</p>`,
            cta: "Ver la recomendación",
          }), `al-cierre-${p.id}-${n.day}-${kind}`, "aliado_cierre");
          if (ok) { mailed++; await db.from("partner_events").insert({ partner_id: p.id, actor: "tbs", action: "aviso_cierre", detail: { day: n.day, kind } }); }
        }
      }
    }
    if (hour === 10) {
      const y = addD(todayS, -1);
      const { count: deliv } = await db.from("partner_orders").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("status", "entregado");
      const { count: rec } = await db.from("partner_sales").select("day", { count: "exact", head: true }).eq("partner_id", p.id).eq("day", y);
      if (deliv && !rec) {
        const { count: done } = await db.from("partner_events").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("action", "aviso_ventas").contains("detail", { day: y });
        if (!done) {
          const ok = await sendPartnerMail(p, `📝 Falta anotar la venta de ayer en ${p.trade_name}`, partnerMail(p, {
            title: "¿Nos ayuda con la venta de ayer?",
            body: `<p>Notamos que la venta del <b>${escH(longDay(y))}</b> aún no está anotada. ¿Le recuerda al equipo? Les toma un minuto y se puede anotar hasta dos días después.</p>
              <p>Con esos datos le recomendamos qué pedir cada semana, así no le falta ni le sobra.</p>`,
            cta: "Anotar la venta",
          }), `al-ventas-${p.id}-${y}`, "aliado_ventas");
          if (ok) { mailed++; await db.from("partner_events").insert({ partner_id: p.id, actor: "tbs", action: "aviso_ventas", detail: { day: y } }); }
        }
      }
    }
  }
  return { mailed };
}

// ---------- rescate de pedidos web sin pagar (pg_cron cada 10 min) ----------
// A los ~30 min: correo al cliente con su enlace de pago y aviso a cocina/master para escribirle por WhatsApp.
// Una sola vez por pedido (rescue_sent_at). No se envía si ya subió comprobante o si ya pagó otro pedido después.
async function rescues() {
  const now = Date.now();
  const { data: os } = await db.from("orders").select("*, order_items(name,quantity,line_total)")
    .eq("payment_status", "pendiente").eq("status", "pendiente_pago").is("rescue_sent_at", null).is("transfer_receipt_path", null)
    .or("channel.is.null,channel.eq.web")
    .gte("created_at", new Date(now - 3 * 3600000).toISOString()).lte("created_at", new Date(now - 25 * 60000).toISOString())
    .order("created_at").limit(20);
  let mailed = 0, pushed = 0;
  for (const o of os ?? []) {
    // marca primero para no repetir aunque algo falle después
    const { data: claimed } = await db.from("orders").update({ rescue_sent_at: new Date().toISOString() }).eq("id", o.id).is("rescue_sent_at", null).select("id");
    if (!claimed?.length) continue;
    const phone = String(o.customer_phone ?? "").replace(/\D/g, "");
    if (phone) {
      const { count } = await db.from("orders").select("id", { count: "exact", head: true }).eq("customer_phone", o.customer_phone).eq("payment_status", "pagado").gt("created_at", o.created_at);
      if (count) { await db.from("order_events").insert({ order_id: o.id, status: o.status, note: "Sin rescate: el cliente ya pagó otro pedido." }); continue; }
    }
    const items = (o.order_items ?? []).map((i: any) => `${i.quantity}× ${i.name}`).join(", ");
    pushed += await send(await staffSubs(true), { title: `⏳ ${o.code} sin pagar · ${money(o.total)}`, body: `${o.customer_name}${phone ? ` · ${phone}` : ""} — ${short(items, 70)}. Escríbele por WhatsApp.`, url: "/cocina", tag: `rs-${o.code}` });
    if (RESEND_KEY) {
      const to = await customerEmail(o);
      if (to) {
        const first = escH(String(o.customer_name).split(" ")[0]);
        const link = `${SITE}/pedido?t=${o.tracking_token}&pagar=1`;
        const rows = (o.order_items ?? []).map((i: any) => `<tr><td style="padding:4px 0;font-size:14px;color:#1C1714">${i.quantity} × ${escH(i.name)}</td><td align="right" style="padding:4px 0;font-size:14px;color:#554741">${money(i.line_total ?? 0)}</td></tr>`).join("");
        const html = `<!doctype html><html lang="es"><body style="margin:0;background:#F4F1EA;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border-radius:18px;padding:28px 24px;border:1px solid #E6E1D3">
    <div style="font-size:12px;letter-spacing:3px;color:#C68A4E;font-weight:bold">THE BAKERY SIDE</div>
    <div style="font-size:13px;color:#8a7f76;margin-top:2px">Pedido ${escH(o.code)}</div>
    <h1 style="margin:14px 0 8px;font-size:26px;line-height:1.2;color:#1C1714">Tu pedido te está esperando 🧁</h1>
    <p style="margin:0;font-size:15px;line-height:1.55;color:#554741">Hola ${first}, vimos que tu pedido quedó sin pagar. Lo tenemos apartado para ti: termina tu pago y empezamos a prepararlo.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;border-top:1px solid #EDE8DA;padding-top:10px">${rows}
      <tr><td style="padding:4px 0;font-size:14px;color:#554741">Envío</td><td align="right" style="padding:4px 0;font-size:14px;color:#554741">${money(o.delivery_fee)}</td></tr>
      <tr><td style="padding:8px 0 0;font-size:16px;font-weight:bold;color:#1C1714">Total</td><td align="right" style="padding:8px 0 0;font-size:16px;font-weight:bold;color:#1C1714">${money(o.total)}</td></tr></table>
    <div style="text-align:center;margin-top:24px"><a href="${link}" style="display:inline-block;background:#1C1714;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:12px;font-size:15px">Terminar mi pago</a></div>
    <p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#8a7f76;text-align:center">Puedes pagar con tarjeta, transferencia, DeUna o PeiGo. ¿Tuviste algún problema? Escríbenos por WhatsApp al 0980726717 y te ayudamos.</p>
  </div></body></html>`;
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `${o.id}-rescate` },
          body: JSON.stringify({ from: MAIL_FROM, to: [to], subject: `Tu pedido ${o.code} te está esperando 🧁`, html, tags: [{ name: "evento", value: "rescate" }] }),
        });
        if (r.ok) mailed++; else console.error("rescate", r.status, await r.text());
      }
    }
    await db.from("order_events").insert({ order_id: o.id, status: o.status, note: "Recordatorio de pago enviado (correo y aviso a cocina)." });
  }
  return { mailed, pushed };
}

async function notify(orderId: string, event: string) {
  const { data: o } = await db.from("orders").select("*, order_items(name,quantity,line_total), riders(full_name)").eq("id", orderId).maybeSingle();
  if (!o) return { sent: 0 };
  const when = o.scheduled_for ? `para ${dayHm(o.scheduled_for)}` : `llega aprox. ${hhmm(o.eta)}`;
  const items = (o.order_items ?? []).map((i: any) => `${i.quantity}× ${i.name}`).join(", ");
  const addr = short(String(o.address ?? "").split(" · Ubicación del mapa: ")[0]);
  const kitchenUrl = "/cocina";
  let sent = 0;
  const toStaff = async (m: Omit<Msg, "url">, includeKitchen = true) => {
    const subs = await staffSubs(includeKitchen);
    // cocina abre el panel de cocina; master también (ahí ve los pedidos en vivo)
    sent += await send(subs, { ...m, url: kitchenUrl });
  };
  const toRider = async (m: Omit<Msg, "url">) => { sent += await send(await riderSubs(o.rider_id), { ...m, url: "/moto" }); };

  switch (event) {
    case "pagado":
      await toStaff({ title: `🧁 Nuevo pedido ${o.code} · ${money(o.total)}`, body: `${short(items, 90)} — ${when}`, tag: `o-${o.code}` }); break;
    case "comprobante":
      await toStaff({ title: `🧾 Comprobante por revisar · ${o.code}`, body: `${o.customer_name} subió su transferencia de ${money(o.total)}. Confírmala para empezar.`, tag: `o-${o.code}` }); break;
    case "asignado":
      await toRider({ title: `🛵 Nueva entrega ${o.code}`, body: `${addr} — ${when}`, tag: `r-${o.code}` }); break;
    case "listo":
      await toRider({ title: `✅ ${o.code} está listo para retirar`, body: `Pasa por la cocina. Destino: ${addr}`, tag: `r-${o.code}` }); break;
    case "en_camino":
      await toStaff({ title: `🛵 ${o.code} va en camino`, body: `${o.riders?.full_name ? o.riders.full_name + " salió" : "Salió"} hacia ${addr}`, tag: `o-${o.code}` }, false); break;
    case "entregado":
      await toStaff({ title: `🎉 ${o.code} entregado`, body: `${o.customer_name} · ${money(o.total)}${o.delivery_note ? ` · ${o.delivery_note}` : ""}`, tag: `o-${o.code}` }); break;
    case "cancelado":
      await toStaff({ title: `✖️ ${o.code} cancelado`, body: o.cancel_reason ? short(o.cancel_reason, 100) : `${o.customer_name} · ${money(o.total)}`, tag: `o-${o.code}` });
      await toRider({ title: `✖️ ${o.code} fue cancelado`, body: "Ya no tienes que entregarlo.", tag: `r-${o.code}` }); break;
  }
  let mailed = false;
  try { mailed = await mailCustomer(o, event); } catch (e) { console.error("correo", e); }
  return { sent, mailed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "key") return json({ publicKey: (await vapid()).publicKey });

    if (b.action === "notify") {
      const hook = await secret("push_hook");
      if (!hook || req.headers.get("x-hook-secret") !== hook) return json({ error: "No autorizado" }, 401);
      return json(await notify(String(b.order_id), String(b.event)));
    }
    if (b.action === "aliado_evento" || b.action === "aliados_recordatorios") {
      const hook = await secret("push_hook");
      if (!hook || req.headers.get("x-hook-secret") !== hook) return json({ error: "No autorizado" }, 401);
      return json(b.action === "aliado_evento" ? await partnerEvent(Number(b.event_id)) : await partnerReminders());
    }
    if (b.action === "rescate") {
      const hook = await secret("push_hook");
      if (!hook || req.headers.get("x-hook-secret") !== hook) return json({ error: "No autorizado" }, 401);
      return json(await rescues());
    }
    if (b.action === "recordatorios") {
      const hook = await secret("push_hook");
      if (!hook || req.headers.get("x-hook-secret") !== hook) return json({ error: "No autorizado" }, 401);
      return json(await dateReminders());
    }

    if (b.action === "test") {
      const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data } = t ? await db.auth.getUser(t) : { data: { user: null } };
      if (!data?.user) return json({ error: "Inicia sesión." }, 401);
      const { data: subs } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth,panel").eq("user_id", data.user.id);
      const panel = ["cocina", "moto", "master"].includes(b.panel) ? b.panel : "cocina";
      const sent = await send(subs ?? [], { title: "🔔 Avisos activados", body: "Así te llegarán los pedidos de The Bakery Side.", url: `/${panel}`, tag: "test" });
      return json({ sent });
    }
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Tuvimos un problema con los avisos." }, 500);
  }
});
