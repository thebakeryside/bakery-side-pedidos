// The Bakery Side · Master → Aliados (clientes grandes: tiendas, cafeterías). 6 dic 2026.
// TBS registra al cliente, le manda la invitación por WhatsApp, revisa el acuerdo, pone precios, activa la cuenta
// y lleva cada pedido semanal (confirmar → entregado → pagado → factura). Todo queda en la bitácora.
import { sb, $, $$, money, esc, toast, waAttrs } from "./common.js";
import { uploadDeliveryPhoto } from "./foto.js?v=1";

const DOW = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const A = { sel: null, form: false, list: [], items: [], orders: [], sales: [], events: [], products: [] };
const SITE = location.origin;

// ---------- fechas (hora de Guayaquil) ----------
const today = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = (d) => new Date(d + "T12:00:00Z").getUTCDay();
const diff = (a, b) => Math.round((new Date(a + "T12:00:00Z") - new Date(b + "T12:00:00Z")) / 86400000);
const dShort = (d) => { const x = new Date(d + "T12:00:00Z"); return `${DOW[x.getUTCDay()].slice(0, 3)} ${x.getUTCDate()} ${MON[x.getUTCMonth()]}`; };
const dLong = (d) => { const x = new Date(d + "T12:00:00Z"); return `${DOW[x.getUTCDay()]} ${x.getUTCDate()} de ${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][x.getUTCMonth()]}`; };
const localDay = (iso) => new Date(new Date(iso).getTime() - 5 * 3600000).toISOString().slice(0, 10);
const hm = (t) => String(t || "10:00").slice(0, 5).replace(":", "h");
const when = (iso) => new Date(iso).toLocaleString("es-EC", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
function nextDelivery(p) {
  const now = Date.now();
  for (let i = 0; i < 15; i++) {
    const d = addDays(today(), i);
    if (p.delivery_weekday != null && dow(d) !== p.delivery_weekday) continue; // null = cualquier día
    const cut = new Date(`${d}T${String(p.delivery_time).slice(0, 5)}:00-05:00`).getTime() - p.lead_hours * 3600000;
    if (cut > now) return { day: d, cutoff: new Date(cut).toISOString() };
  }
  return { day: addDays(today(), 7), cutoff: null };
}
const leftTxt = (iso) => { const ms = new Date(iso) - Date.now(); if (ms <= 0) return "cerrado"; const h = Math.floor(ms / 3600000); return h >= 48 ? `${Math.floor(h / 24)} días` : h >= 1 ? `${h} h` : `${Math.floor(ms / 60000)} min`; };
const first = (n) => String(n || "").trim().split(/\s+/)[0] || "";
const minFor = (p, d) => (p.pilot_until && d > p.pilot_until && p.min_order_after ? Number(p.min_order_after) : Number(p.min_order));

// ---------- mensajes por WhatsApp (de «usted», cercanos y firmados) ----------
const SIGN = "\n\nCon cariño,\nBoris y Ale · The Bakery Side 🤎";
const MSG = {
  invitar: (p) => `¡Hola, ${first(p.owner_name)}! 🤎 Qué alegría empezar a trabajar con ${p.trade_name}.\n\nYa le creamos su espacio en nuestro portal de aliados. Ahí su equipo anota lo que se vende cada día y usted hace el pedido de cada semana, con una recomendación de qué pedir.\n\nPara activarlo (toma 3 minutos):\n1. Entre a ${SITE}/aliados\n2. Ingrese con su correo ${p.owner_email}\n3. Cree su PIN: solo usted lo sabe y con él se confirman los pedidos\n4. Suba el acuerdo firmado\n\nSi algo no le queda claro, nos escribe por aquí y lo vemos juntos.${SIGN}`,
  cierre: (p) => { const n = nextDelivery(p); return `¡Hola, ${first(p.owner_name)}! 🤎 Un recordatorio con cariño: el pedido para la entrega del ${dLong(n.day)} se recibe hasta el ${n.cutoff ? `${dLong(localDay(n.cutoff))} a las ${hm(new Date(new Date(n.cutoff).getTime() - 5 * 3600000).toISOString().slice(11, 16))}` : "cierre"}.\n\nEn el portal ya le dejamos una recomendación según lo que se vendió esta semana: ${SITE}/aliados${SIGN}`; },
  ventas: (p, since) => `¡Hola, ${first(p.owner_name)}! 🤎 Vimos que en ${p.trade_name} no se anotan las ventas desde el ${since ? dLong(since) : "inicio"}. ¿Nos ayuda a recordárselo al equipo? Les toma un minuto al cerrar, y así la recomendación de pedido sale justa: que no les falte ni les sobre.\n\n¡Gracias por la ayuda!${SIGN}`,
  confirmado: (p, o) => `¡Hola, ${first(p.owner_name)}! Recibimos su pedido ${o.code} 🧁 Ya está en nuestra agenda para el ${dLong(o.deliver_on)} a las ${hm(p.delivery_time)}.\n\n${o.items.map((i) => `• ${i.qty} ${i.name}`).join("\n")}\nTotal: ${money(o.total)} (IVA incluido)${SIGN}`,
  camino: (p, o) => `¡Hola, ${first(p.owner_name)}! Su pedido ${o.code} ya va en camino 🛵\n\nAl recibirlo, por favor cuenten las latas y guárdenlas de inmediato en la nevera. Si algo no está bien, nos escriben con una foto dentro de las 24 h y lo solucionamos.${SIGN}`,
  pedir: (p, S) => { const n = nextDelivery(p); return `¡Hola, ${first(p.owner_name)}! 🤎 Según lo que anotaron, en ${p.trade_name} les quedan ${S.total} latas:\n\n${S.rows.filter((r) => r.stock > 0 || r.avg > 0).map((r) => `• ${r.stock} ${r.short}${r.avg > 0 ? (r.stock ? ` (alcanzan hasta el ${dLong(r.runOut)})` : " (ya se acabó)") : ""}`).join("\n")}\n\n${S.low.length ? `Para que no les falte, ya les toca pedir: ${p.delivery_weekday == null ? `si nos piden hoy, se lo llevamos el ${dLong(n.day)}` : `la próxima entrega es el ${dLong(n.day)}`}${n.cutoff ? ` y el pedido se recibe hasta el ${dLong(localDay(n.cutoff))} a las ${hm(new Date(new Date(n.cutoff).getTime() - 5 * 3600000).toISOString().slice(11, 16))}` : ""}.` : (p.delivery_weekday == null ? `Recuerde que nos puede pedir con 48 h de anticipación; la entrega más pronta sería el ${dLong(n.day)}.` : `La próxima entrega es el ${dLong(n.day)}.`)}\n\nEn el portal les dejamos la recomendación de qué pedir: ${SITE}/aliados${SIGN}`; },
  gracias: (p) => `¡Hola, ${first(p.owner_name)}! 🤎 Solo queríamos agradecerle por confiar en nosotros. Cualquier idea para que las latas se vendan mejor en ${p.trade_name} (ubicación, combos, sabores), aquí estamos para pensarlo juntos.${SIGN}`,
};
const waBtn = (p, text, label, cls = "btn small ghost") => `<a class="${cls}" ${waAttrs(p.owner_phone, text)}>${label}</a>`;

// ---------- bitácora en palabras ----------
const EV = {
  registro: "Se registró en el portal", editar_registro: "Completó su registro (PIN y términos)", primer_ingreso: "Entró por primera vez",
  subio_acuerdo: "Subió el acuerdo firmado", venta_del_dia: "Anotó la venta", pedido: "Hizo un pedido", cancelar_pedido: "Canceló un pedido",
  pin_incorrecto: "PIN incorrecto", cambio_pin: "Cambió su PIN", nuevo_enlace_equipo: "Creó un nuevo enlace del equipo",
  pedido_confirmado: "TBS confirmó el pedido", pedido_entregado: "TBS entregó el pedido", pedido_cancelado: "Pedido cancelado", pedido_recibido: "Pedido actualizado",
  alta_tbs: "TBS registró al cliente", activado: "TBS activó la cuenta", pausado: "TBS pausó la cuenta", acuerdo_revisado: "TBS revisó el acuerdo",
  pago_registrado: "TBS registró el pago", pago_anulado: "TBS anuló el pago", factura: "TBS anotó la factura", cambio_fecha: "TBS cambió la fecha de entrega",
  foto_entrega: "TBS subió la foto de la entrega", acuerdo_tbs: "TBS subió el acuerdo firmado",
  aviso_cierre: "Correo: recordatorio de cierre", aviso_ventas: "Correo: recordatorio de anotar ventas", precios: "TBS guardó productos y precios", datos_tbs: "TBS cambió datos o condiciones",
};
function evText(e) {
  const d = e.detail || {};
  const extra = e.action === "venta_del_dia" ? ` de ${dShort(d.day)} (${(d.items || []).reduce((a, i) => a + (+i.sold || 0), 0)} vendidas)`
    : /pedido/.test(e.action) && d.code ? ` ${d.code}${d.total ? ` · ${money(d.total)}` : ""}${d.factura ? ` · factura ${d.factura}` : ""}${d.recibio ? ` · recibió ${d.recibio}` : ""}${d.foto ? " · con foto" : ""}`
    : e.action === "pin_incorrecto" ? ` (intento ${d.intento})` : "";
  if (e.action === "pago_registrado") return `${EV[e.action]} ${d.code || ""} · ${money(d.monto)}${d.forma ? ` · ${d.forma}` : ""}${d.ref ? ` · ${d.ref}` : ""}`;
  if (e.action === "cambio_fecha") return `${EV[e.action]} ${d.code || ""}: ${d.antes ? dShort(d.antes) : "?"} → ${d.ahora ? dShort(d.ahora) : "?"}`;
  if (["factura", "foto_entrega", "pago_anulado"].includes(e.action)) return `${EV[e.action]} ${d.code || ""}${d.factura ? ` · ${d.factura}` : ""}`;
  if (e.action === "aviso_cierre" && d.omitido) return `Recordatorio de cierre del ${dShort(d.day)} no enviado (${d.omitido})`;
  return `${EV[e.action] || e.action}${extra}`;
}

// ---------- carga ----------
async function load() {
  const [p, it, o, s, pr] = await Promise.all([
    sb.from("partners").select("*").order("created_at"),
    sb.from("partner_items").select("*").order("sort").order("id"),
    sb.from("partner_orders").select("*, partner_order_items(item_id,name,qty,price)").order("deliver_on", { ascending: false }),
    sb.from("partner_sales").select("*"), // todo, desde el inicio: el stock = entregado − vendido − botado
    sb.from("products").select("id,name,image_url,price,active").order("name"),
  ]);
  for (const r of [p, it, o, s, pr]) if (r.error) throw r.error;
  A.list = p.data; A.items = it.data; A.orders = o.data.map((x) => ({ ...x, items: x.partner_order_items || [] })); A.sales = s.data; A.products = pr.data;
}
async function loadEvents(id) {
  const { data } = await sb.from("partner_events").select("*").eq("partner_id", id).order("at", { ascending: false }).limit(60);
  A.events = data || [];
}
const log = (pid, action, detail) => sb.from("partner_events").insert({ partner_id: pid, actor: "tbs", action, detail });

// ---------- estado de cada aliado ----------
function info(p) {
  const n = nextDelivery(p);
  const ord = p.delivery_weekday == null // cualquier día: el próximo pedido por entregar
    ? A.orders.filter((o) => o.partner_id === p.id && ["recibido", "confirmado"].includes(o.status) && o.deliver_on >= today()).sort((a, b) => (a.deliver_on > b.deliver_on ? 1 : -1))[0]
    : A.orders.find((o) => o.partner_id === p.id && o.deliver_on === n.day && o.status !== "cancelado");
  const days = [...new Set(A.sales.filter((s) => s.partner_id === p.id).map((s) => s.day))].sort();
  const last = days.at(-1) || null;
  const delivered = A.orders.some((o) => o.partner_id === p.id && o.status === "entregado");
  const gap = delivered ? (last ? diff(today(), last) : 99) : 0;
  const items = A.items.filter((i) => i.partner_id === p.id);
  const setup = !!p.pin_hash && !!p.terms_accepted_at;
  const steps = [
    ["Datos del negocio", true],
    ["La persona titular entró y creó su PIN", setup],
    ["Acuerdo firmado subido", !!p.agreement_path],
    ["Acuerdo revisado por TBS", !!p.agreement_checked_at],
    ["Productos y precios", items.some((i) => i.active)],
  ];
  return { n, ord, last, gap, items, setup, steps, ready: steps.every((s) => s[1]) };
}
// ---------- lo que les queda ----------
// stock = entregado − vendido − botado; venta diaria = promedio de los últimos 14 días anotados (igual que el portal)
function stockOf(p) {
  const items = A.items.filter((i) => i.partner_id === p.id && i.active);
  const sales = A.sales.filter((s) => s.partner_id === p.id);
  const days = [...new Set(sales.map((s) => s.day))].sort();
  const t = today(), end = days.includes(t) ? t : addDays(t, -1);
  const span = days.length ? Math.min(14, Math.max(1, diff(end, days[0]) + 1)) : 0, from = addDays(end, -(span - 1));
  const n = nextDelivery(p), until = Math.max(0, diff(n.day, t));
  const names = items.map((i) => i.name.split(" "));
  let k = 0; if (names.length > 1) while (names.every((w) => w[k] && w[k] === names[0][k]) && k < names[0].length - 1) k++;
  const rows = items.map((it) => {
    const got = A.orders.filter((o) => o.partner_id === p.id && o.status === "entregado").reduce((a, o) => a + o.items.filter((x) => x.item_id === it.id).reduce((b, x) => b + x.qty, 0), 0);
    const mine = sales.filter((x) => x.item_id === it.id);
    const used = mine.reduce((a, x) => a + (x.sold || 0) + (x.waste || 0), 0);
    const sold = span ? mine.filter((x) => x.day >= from && x.day <= end).reduce((a, x) => a + (x.sold || 0), 0) : 0;
    const stock = Math.max(0, got - used), avg = span ? sold / span : 0;
    const runOut = avg > 0 ? addDays(t, Math.floor(stock / avg)) : null;
    return { id: it.id, name: it.name, short: k ? it.name.split(" ").slice(k).join(" ") : it.name, stock, avg, runOut, atDelivery: Math.max(0, Math.round(stock - avg * until)) };
  });
  const total = rows.reduce((a, r) => a + r.stock, 0);
  const low = rows.filter((r) => r.avg > 0 && (r.stock === 0 || r.runOut < n.day));
  const soon = rows.filter((r) => r.avg > 0 && !low.includes(r) && r.runOut <= addDays(n.day, 1));
  return { rows, total, low, soon, n, span };
}
function stockChip(p, I, S) {
  if (p.status !== "activo" || !S.rows.length || !S.span) return "";
  if (I.ord) return chip("pedido listo para la entrega", "ok");
  return S.low.length ? chip("ya deben pedir", "bad") : S.soon.length ? chip("pronto deben pedir", "warn") : chip("les alcanza", "ok");
}
const stockTxt = (S) => `Quedan <b>${S.total}</b>: ${S.rows.map((r) => `${esc(r.short)} ${r.stock}`).join(" · ")}`;

const STATUS = { pendiente: ["Por activar", "warn"], activo: ["Activo", "ok"], pausado: ["Pausado", ""], rechazado: ["Rechazado", ""] };
const chip = (t, cls = "") => `<span class="vtag ${cls}" style="${cls === "ok" ? "background:#E3F1E6;color:#2F7D4F" : cls === "warn" ? "background:#FCEFD9;color:#9A5B00" : cls === "bad" ? "background:#F8E3DF;color:#A33A2A" : ""}">${t}</span>`;

// ---------- vista ----------
export async function renderAliados(view) {
  view.innerHTML = `<div class="panel"><p class="muted">Cargando aliados…</p></div>`;
  try { await load(); } catch (e) { view.innerHTML = `<div class="panel"><p class="err">No se pudo cargar: ${esc(e.message)}</p></div>`; return; }
  if (A.sel && A.list.some((p) => p.id === A.sel)) return detail(view, A.list.find((p) => p.id === A.sel));
  A.sel = null;
  list(view);
}

function list(view) {
  const up = A.orders.filter((o) => ["recibido", "confirmado"].includes(o.status)).sort((a, b) => (a.deliver_on > b.deliver_on ? 1 : -1));
  const unpaid = A.orders.filter((o) => o.status === "entregado" && !o.paid_at);
  view.innerHTML = `
    <div class="panel"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h2 class="display" style="margin:0;flex:1">Aliados</h2>
      <button class="btn primary" type="button" id="aNew">＋ Registrar cliente</button></div>
      <p class="muted small" style="margin:6px 0 0">Tiendas y cafeterías que venden TBS. Su equipo anota la venta diaria en <b>/aliados</b> y la persona titular pide cada semana con su PIN.</p>
      <div id="aForm"></div></div>
    ${up.length ? `<div class="panel"><h3 class="group-title" style="margin-top:0">Para producir y entregar</h3>${up.map((o) => orderRow(A.list.find((p) => p.id === o.partner_id), o, true)).join("")}</div>` : ""}
    ${unpaid.length ? `<div class="panel"><h3 class="group-title" style="margin-top:0">Entregados sin pago registrado</h3>${unpaid.map((o) => orderRow(A.list.find((p) => p.id === o.partner_id), o, true)).join("")}</div>` : ""}
    <div class="panel"><h3 class="group-title" style="margin-top:0">Clientes</h3>
      ${A.list.length ? A.list.map(card).join("") : `<p class="muted">Todavía no hay aliados. Toca <b>＋ Registrar cliente</b> para crear el primero (por ejemplo, Tienda Dima's Fuel).</p>`}</div>`;
  $("#aNew").onclick = () => newForm($("#aForm"));
  bindOrders(view);
  $$("[data-open]", view).forEach((b) => (b.onclick = () => { A.sel = b.dataset.open; renderAliados(view); scrollTo(0, 0); }));
}

function card(p) {
  const I = info(p), [st, cls] = STATUS[p.status];
  const todo = I.steps.filter((s) => !s[1]).map((s) => s[0]);
  const next = p.status !== "activo" ? (todo.length ? `Falta: ${todo.join(" · ")}` : "Todo listo: ya se puede activar")
    : I.ord ? `Pedido ${I.ord.code} para el ${dShort(I.ord.deliver_on)} · ${money(I.ord.total)}`
    : p.delivery_weekday == null ? `Sin pedidos por entregar · la entrega más pronta sería el ${dShort(I.n.day)}`
    : `Sin pedido para el ${dShort(I.n.day)} · cierra en ${leftTxt(I.n.cutoff)}`;
  const S = stockOf(p);
  const sales = p.status !== "activo" ? "" : I.gap >= 2 ? chip(`sin anotar ventas hace ${I.gap} días`, "bad") : I.last ? chip(I.last === today() ? "anotaron hoy" : `última venta anotada: ${dShort(I.last)}`) : "";
  return `<div style="border-top:1px solid var(--line);padding:12px 0;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
    <div style="flex:1;min-width:220px"><b style="font-size:17px">${esc(p.trade_name)}</b> ${chip(st, cls)} ${sales} ${stockChip(p, I, S)}
      <div class="small muted" style="margin-top:3px">${esc(p.owner_name)} · ${p.delivery_weekday == null ? "cualquier día (48 h antes)" : DOW[p.delivery_weekday]} ${hm(p.delivery_time)} · mínimo ${money(minFor(p, I.n.day))}</div>
      <div class="small" style="margin-top:3px">${esc(next)}</div>
      ${p.status === "activo" && S.rows.length ? `<div class="small" style="margin-top:3px">🥫 ${stockTxt(S)}${S.low.length ? ` · <span style="color:#A33A2A">se acaba${S.low.length > 1 ? "n" : ""} antes de la entrega: ${S.low.map((r) => esc(r.short)).join(", ")}</span>` : ""}</div>` : ""}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      ${!I.setup ? waBtn(p, MSG.invitar(p), "📩 Invitación") : p.status === "activo" && !I.ord && p.delivery_weekday != null ? waBtn(p, MSG.cierre(p), "⏰ Recordar cierre") : ""}
      ${p.status === "activo" && I.gap >= 2 ? waBtn(p, MSG.ventas(p, I.last), "📝 Recordar ventas") : ""}
      ${p.status === "activo" && !I.ord && (S.low.length || S.soon.length) ? waBtn(p, MSG.pedir(p, S), "🥫 Avisar que pidan", "btn small primary") : ""}
      <button class="btn small" type="button" data-open="${p.id}">Abrir</button></div></div>`;
}

const METHODS = ["Transferencia", "Depósito", "Efectivo", "Tarjeta", "Otro"];
function orderRow(p, o, showName) {
  const st = { recibido: ["Nuevo", "warn"], confirmado: ["Confirmado", ""], entregado: ["Entregado", "ok"], cancelado: ["Cancelado", ""] }[o.status];
  const items = o.items.map((i) => `${i.qty} ${esc(i.name)}`).join(" · ");
  const open = ["recibido", "confirmado"].includes(o.status);
  const acts = o.status === "recibido" ? `<button class="btn small primary" data-oact="confirmar" data-id="${o.id}">Confirmar</button>` : "";
  const deliver = open ? `<button class="btn small ${o.status === "confirmado" ? "primary" : ""}" data-oact="entregar" data-id="${o.id}">📷 Marcar entregado</button>` : "";
  const photo = o.status === "entregado" ? `<button class="btn small ghost" data-oact="foto" data-id="${o.id}">${o.delivery_photo ? "📷 Cambiar foto" : "📷 Agregar foto"}</button>` : "";
  const pay = o.status !== "cancelado" && !o.paid_at ? `<button class="btn small ${o.status === "entregado" ? "primary" : ""}" data-oact="pagar" data-id="${o.id}">💵 Registrar pago</button>` : "";
  const unpay = o.paid_at ? `<button class="btn small ghost" data-oact="anularpago" data-id="${o.id}">Corregir pago</button>` : "";
  const inv = o.status !== "cancelado" && !o.invoice_no ? `<button class="btn small ghost" data-oact="factura" data-id="${o.id}">Nº de factura</button>` : "";
  const date = open ? `<button class="btn small ghost" data-oact="fecha" data-id="${o.id}">📅 Cambiar fecha</button>` : "";
  const can = open ? `<button class="btn small ghost danger" data-oact="cancelar" data-id="${o.id}">Cancelar</button>` : "";
  const wa = o.status === "recibido" ? waBtn(p, MSG.confirmado(p, o), "💬 Avisar") : o.status === "confirmado" && o.deliver_on <= today() ? waBtn(p, MSG.camino(p, o), "🛵 En camino") : "";
  const paid = o.paid_at ? `💵 Pagado ${when(o.paid_at)} · ${money(o.paid_amount ?? o.total)}${o.paid_method ? ` · ${esc(o.paid_method)}` : ""}${o.paid_ref ? ` · ${esc(o.paid_ref)}` : ""}${o.paid_proof ? ` · <a href="#" data-proof="${o.id}">ver comprobante</a>` : ""}${o.paid_amount != null && Number(o.paid_amount) !== Number(o.total) ? ` <b style="color:#A33A2A">(el total era ${money(o.total)})</b>` : ""}`
    : o.status !== "cancelado" ? `<span style="color:#9A5B00">Pago pendiente</span>` : "";
  return `<div class="confirm-host" style="border-top:1px solid var(--line);padding:10px 0">
    <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><b>${esc(o.code)}</b>${showName ? ` <span>${esc(p.trade_name)}</span>` : ""} ${chip(st[0], st[1])}${o.paid_at ? chip("Pagado", "ok") : ""}
      <span class="small muted">entrega ${dShort(o.deliver_on)} ${hm(p.delivery_time)}${o.date_changed_from ? ` (antes ${dShort(o.date_changed_from)})` : ""}</span><span style="margin-left:auto" class="tabnum"><b>${money(o.total)}</b> <span class="small muted">(${money(o.subtotal)} + IVA)</span></span></div>
    <div class="small" style="margin:4px 0">${items}</div>
    ${o.note ? `<div class="small muted">📝 ${esc(o.note)}</div>` : ""}
    <div class="small muted">${o.received_by ? `Recibió: ${esc(o.received_by)} · ` : ""}${paid}${o.invoice_no ? ` · Factura ${esc(o.invoice_no)}` : ""}</div>
    ${o.delivery_photo ? `<a href="${esc(o.delivery_photo)}" target="_blank" rel="noopener"><img src="${esc(o.delivery_photo)}" alt="Foto de la entrega ${esc(o.code)}" loading="lazy" style="margin-top:6px;width:120px;height:90px;object-fit:cover;border-radius:10px;border:1px solid var(--line)"></a>` : ""}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${acts}${deliver}${wa}${pay}${photo}${inv}${date}${unpay}${can}</div><div class="oask"></div></div>`;
}
function ask(btn, html, onOk) {
  const box = btn.closest(".confirm-host").querySelector(".oask");
  if (box.innerHTML) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="confirm-row" style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">${html}<button class="btn small primary" type="button" data-ok>Guardar</button><button class="btn small ghost" type="button" data-no>Cancelar</button></div>`;
  box.querySelector("[data-no]").onclick = () => (box.innerHTML = "");
  box.querySelector("[data-ok]").onclick = async (e) => { e.target.disabled = true; await onOk(box); };
  box.querySelector("input")?.focus();
}
function bindOrders(view) {
  $$("[data-proof]", view).forEach((a) => (a.onclick = async (e) => {
    e.preventDefault();
    const o = A.orders.find((x) => x.id === a.dataset.proof); const w = window.open("", "_blank");
    const { data, error } = await sb.storage.from("aliados").createSignedUrl(o.paid_proof, 600);
    if (error) { w?.close(); return toast("No se pudo abrir: " + error.message); }
    if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
  }));
  $$("[data-oact]", view).forEach((b) => (b.onclick = async () => {
    const o = A.orders.find((x) => x.id === b.dataset.id), act = b.dataset.oact;
    const save = async (patch, msg) => {
      const { error } = await sb.from("partner_orders").update(patch).eq("id", o.id);
      if (error) { const ok = b.closest(".confirm-host")?.querySelector("[data-ok]"); if (ok) ok.disabled = false; return toast("No se pudo guardar: " + error.message); }
      toast(msg); renderAliados(view);
    };
    const fail = (box, msg) => { toast(msg, 4000); const ok = box.querySelector("[data-ok]"); if (ok) ok.disabled = false; };
    const photoIn = `<label class="btn small ghost" style="cursor:pointer">📷 <span data-fname>Foto de la entrega</span><input type="file" accept="image/*" capture="environment" data-photo hidden></label>`;
    const watchFile = (box) => { const f = box.querySelector("input[type=file]"); if (f) f.onchange = () => { const n = box.querySelector("[data-fname]"); if (n && f.files[0]) n.textContent = f.files[0].name.slice(0, 24); }; };
    const go = (html, run) => { ask(b, html, run); const box = b.closest(".confirm-host").querySelector(".oask"); watchFile(box); };
    if (act === "confirmar") return save({ status: "confirmado" }, `${o.code} confirmado. Avísale por WhatsApp 🤎`);
    if (act === "entregar") return go(`<input class="in" style="max-width:200px" placeholder="¿Quién recibió en la tienda?" data-v>${photoIn}`, async (box) => {
      const f = box.querySelector("[data-photo]").files[0];
      let url = null;
      if (f) { try { toast("Subiendo foto…"); url = await uploadDeliveryPhoto(f, o.partner_id, o.code); } catch (x) { return fail(box, x.message); } }
      return save({ status: "entregado", delivered_at: new Date().toISOString(), received_by: box.querySelector("[data-v]").value.trim() || null, ...(url ? { delivery_photo: url } : {}) },
        `${o.code} entregado${url ? " con foto" : ""}. Ya cuenta en su stock y le llegó el correo a la tienda.`);
    });
    if (act === "foto") return go(photoIn, async (box) => {
      const f = box.querySelector("[data-photo]").files[0]; if (!f) return fail(box, "Elige o toma la foto.");
      try { toast("Subiendo foto…"); const url = await uploadDeliveryPhoto(f, o.partner_id, o.code); return save({ delivery_photo: url }, "Foto guardada"); } catch (x) { return fail(box, x.message); }
    });
    if (act === "pagar") return go(`<input class="in" type="number" step="0.01" min="0" style="max-width:110px" value="${Number(o.total).toFixed(2)}" aria-label="Monto recibido" data-amt>
      <select class="in" style="max-width:150px" aria-label="Forma de pago" data-met>${METHODS.map((m) => `<option>${m}</option>`).join("")}</select>
      <input class="in" style="max-width:170px" placeholder="Nº de comprobante (opcional)" data-ref>
      <input class="in" type="date" style="max-width:150px" value="${today()}" max="${today()}" aria-label="Día del pago" data-day>
      <label class="btn small ghost" style="cursor:pointer">📎 <span data-fname>Comprobante (opcional)</span><input type="file" accept="image/*,application/pdf" data-proof-in hidden></label>`, async (box) => {
      const amt = Number(box.querySelector("[data-amt]").value);
      if (!(amt > 0)) return fail(box, "Escribe el monto que llegó.");
      const day = box.querySelector("[data-day]").value || today();
      const f = box.querySelector("[data-proof-in]").files[0];
      let proof = null;
      if (f) {
        const path = `pagos/${o.partner_id}/${o.code}-${crypto.randomUUID().slice(0, 8)}.${(f.name.split(".").pop() || "jpg").toLowerCase()}`;
        const up = await sb.storage.from("aliados").upload(path, f, { contentType: f.type || "application/octet-stream" });
        if (up.error) return fail(box, "No se pudo subir el comprobante: " + up.error.message);
        proof = path;
      }
      const at = day === today() ? new Date().toISOString() : new Date(`${day}T12:00:00-05:00`).toISOString();
      return save({ paid_at: at, paid_amount: amt, paid_method: box.querySelector("[data-met]").value, paid_ref: box.querySelector("[data-ref]").value.trim() || null, paid_proof: proof },
        `Pago de ${money(amt)} registrado 💵 Le llegó el correo de confirmación a la tienda.`);
    });
    if (act === "anularpago") return ask(b, `<span class="small">¿Quitar el pago registrado de ${o.code}? Luego lo puedes registrar de nuevo con los datos correctos.</span>`, () =>
      save({ paid_at: null, paid_amount: null, paid_method: null, paid_ref: null, paid_proof: null }, "Pago quitado. Regístralo de nuevo."));
    if (act === "factura") return ask(b, `<input class="in" style="max-width:220px" placeholder="001-001-000000123" data-v>`, (box) => {
      const v = box.querySelector("[data-v]").value.trim(); if (!v) return fail(box, "Escribe el número de factura.");
      return save({ invoice_no: v }, "Factura guardada");
    });
    if (act === "fecha") return ask(b, `<input class="in" type="date" style="max-width:160px" value="${o.deliver_on}" min="${today()}" data-v><span class="small muted">Le llega un correo a la tienda con la nueva fecha.</span>`, async (box) => {
      const d = box.querySelector("[data-v]").value;
      if (!d || d === o.deliver_on) return fail(box, "Elige la nueva fecha.");
      if (A.orders.some((x) => x.id !== o.id && x.partner_id === o.partner_id && x.deliver_on === d && x.status !== "cancelado")) return fail(box, "Ya hay otro pedido para ese día.");
      const pp = A.list.find((x) => x.id === o.partner_id);
      // si se movió desde su día fijo, ese día ya no se le recuerda «pedir» (ya tiene su pedido en otra fecha)
      if (pp && dow(o.deliver_on) === pp.delivery_weekday && !A.orders.some((x) => x.id !== o.id && x.partner_id === o.partner_id && x.deliver_on === o.deliver_on && x.status !== "cancelado"))
        await sb.from("partner_events").insert(["24h", "3h"].map((kind) => ({ partner_id: o.partner_id, actor: "tbs", action: "aviso_cierre", detail: { day: o.deliver_on, kind, omitido: `pedido ${o.code} movido al ${dShort(d)}` } })));
      return save({ deliver_on: d, date_changed_from: o.date_changed_from || o.deliver_on }, `${o.code} movido al ${dLong(d)}. Ya aparece en Cocina.`);
    });
    if (act === "cancelar") return ask(b, `<input class="in" style="max-width:260px" placeholder="Motivo (se guarda en la bitácora)" data-v>`, (box) =>
      save({ status: "cancelado", cancelled_at: new Date().toISOString(), cancel_reason: "TBS: " + (box.querySelector("[data-v]").value.trim() || "sin motivo") }, `${o.code} cancelado`));
  }));
}

// ---------- alta de un cliente ----------
function newForm(box) {
  if (box.innerHTML) { box.innerHTML = ""; return; }
  const pilot = addDays(today(), 56);
  const cans = A.products.filter((p) => p.active && /alfajor de nutella|amaretto|caramel brownie/i.test(p.name));
  box.innerHTML = `<div class="panel" style="background:var(--surface-2);margin:14px 0 0">
    <h3 class="group-title" style="margin-top:0">Registrar cliente</h3>
    <p class="small muted" style="margin-top:0">Tú llenas los datos y los precios. Después le mandas la invitación por WhatsApp: la persona titular entra con su correo, crea su PIN, acepta los términos y sube el acuerdo firmado.</p>
    <div class="form-grid">
      ${fld("nTrade", "Nombre del local", "", "Tienda Dima's Fuel")}${fld("nLegal", "Razón social", "", "Como sale en el RUC")}
      ${fld("nRuc", "RUC", "", "13 números", 'inputmode="numeric" maxlength="13"')}${fld("nInv", "Correo para facturas <span class=\"hint\">(opcional)</span>", "", "")}
      ${fld("nOwner", "Nombre de la persona titular o representante", "", "Nombre y apellido")}${fld("nMail", "Su correo (con este entra)", "", "correo@ejemplo.com", 'type="email"')}
      ${fld("nPhone", "Su WhatsApp", "", "0991234567", 'type="tel"')}${fld("nRef", "Referencia <span class=\"hint\">(opcional)</span>", "", "Junto a…")}
      <div style="grid-column:1/-1"><label class="f" for="nAddr">Dirección de entrega</label><input class="in" id="nAddr" placeholder="Calle, número, sector, local"></div>
      <div><label class="f" for="nDay">Día de entrega</label><select class="in" id="nDay"><option value="">cualquier día (48 h antes)</option>${DOW.map((d, i) => `<option value="${i}" ${i === 5 ? "selected" : ""}>${d}</option>`).join("")}</select></div>
      ${fld("nTime", "Hora de entrega", "10:00", "", 'type="time"')}
      ${fld("nMin", "Mínimo en el piloto ($ sin IVA)", "40", "", 'type="number" step="0.01" inputmode="decimal"')}${fld("nMin2", "Mínimo después del piloto", "50", "", 'type="number" step="0.01" inputmode="decimal"')}
      ${fld("nPilot", "Fin del piloto", pilot, "", 'type="date"')}${fld("nShelf", "Vida útil (días)", "8", "", 'type="number" min="1"')}
    </div>
    <h4 style="margin:14px 0 4px">Productos y precios para este cliente</h4>
    <p class="small muted" style="margin:0 0 6px">Precio sin IVA. El PVP es el sugerido para su vitrina. Puedes cambiarlos después.</p>
    <div class="small muted" style="display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:6px;margin-bottom:4px"><span>Nombre que ve el cliente</span><span>Precio sin IVA</span><span>PVP sugerido</span><span style="width:60px"></span></div><div id="nItems">${(cans.length ? cans : A.products.filter((p) => p.active).slice(0, 3)).map((p) => itemRowNew(p)).join("")}</div>
    <div style="display:flex;gap:6px;align-items:center;margin-top:6px"><select class="in" id="nAddProd" style="max-width:300px"><option value="">＋ Agregar otro producto…</option>${A.products.filter((p) => p.active).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>
    <p class="err" id="nErr"></p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" type="button" id="nSave">Registrar y preparar invitación</button><button class="btn ghost" type="button" id="nCancel">Cancelar</button></div></div>`;
  const preset = { "alfajor de nutella": [2.55, 3.5], amaretto: [2.55, 3.5], "caramel brownie": [2.4, 3.25] };
  $$("[data-np]", box).forEach((r) => { const k = Object.keys(preset).find((x) => r.dataset.pname.toLowerCase().includes(x)); if (k) { r.querySelector("[data-price]").value = preset[k][0]; r.querySelector("[data-pvp]").value = preset[k][1]; } });
  $("#nAddProd").onchange = (e) => { const p = A.products.find((x) => String(x.id) === e.target.value); if (p) $("#nItems").insertAdjacentHTML("beforeend", itemRowNew(p)); e.target.value = ""; };
  $("#nItems").onclick = (e) => { if (e.target.closest("[data-rm]")) e.target.closest("[data-np]").remove(); };
  $("#nCancel").onclick = () => (box.innerHTML = "");
  $("#nSave").onclick = async () => {
    const v = (id) => $("#" + id).value.trim(), err = (t) => ($("#nErr").textContent = t);
    const ruc = v("nRuc").replace(/\D/g, "");
    if (!v("nTrade") || !v("nLegal")) return err("Pon el nombre del local y la razón social.");
    if (!/^\d{13}$/.test(ruc)) return err("El RUC debe tener 13 números.");
    if (!v("nOwner") || !/^\S+@\S+\.\S+$/.test(v("nMail"))) return err("Pon el nombre y el correo de la persona titular (con ese correo entra al portal).");
    if (v("nPhone").replace(/\D/g, "").length < 9) return err("Pon el WhatsApp de la persona titular.");
    if (v("nAddr").length < 6) return err("Pon la dirección de entrega.");
    const rows = $$("[data-np]", box).map((r, i) => ({ product_id: +r.dataset.np, name: r.querySelector("[data-name]").value.trim(), price: Number(r.querySelector("[data-price]").value), pvp: Number(r.querySelector("[data-pvp]").value) || null, image_url: r.dataset.img || null, sort: i }));
    if (!rows.length || rows.some((r) => !r.name || !(r.price > 0))) return err("Revisa los productos: cada uno necesita nombre y precio.");
    $("#nSave").disabled = true;
    const { data: p, error } = await sb.from("partners").insert({
      trade_name: v("nTrade"), legal_name: v("nLegal"), ruc, invoice_email: v("nInv") || null, owner_name: v("nOwner"), owner_email: v("nMail").toLowerCase(),
      owner_phone: v("nPhone"), address: v("nAddr"), reference: v("nRef") || null, delivery_weekday: v("nDay") === "" ? null : +v("nDay"), delivery_time: v("nTime") || "10:00",
      min_order: Number(v("nMin")) || 40, min_order_after: Number(v("nMin2")) || null, pilot_until: v("nPilot") || null, shelf_days: Number(v("nShelf")) || 8, created_by_tbs: true,
    }).select().single();
    if (error) { $("#nSave").disabled = false; return err(/ruc/.test(error.message) ? "Ese RUC ya está registrado." : /owner_email/.test(error.message) ? "Ese correo ya es de otro aliado." : error.message); }
    const ins = await sb.from("partner_items").insert(rows.map((r) => ({ ...r, partner_id: p.id })));
    if (ins.error) toast("El cliente se creó, pero no los productos: " + ins.error.message, 5000);
    await log(p.id, "alta_tbs", { trade_name: p.trade_name, ruc });
    toast(`${p.trade_name} registrado. Ahora mándale la invitación 🤎`, 4000);
    A.sel = p.id; renderAliados(box.closest("#view") || document.getElementById("view"));
  };
}
const fld = (id, label, val, ph, extra = "") => `<div><label class="f" for="${id}">${label}</label><input class="in" id="${id}" value="${esc(val)}" placeholder="${esc(ph)}" ${extra}></div>`;
const itemRowNew = (p) => `<div data-np="${p.id}" data-pname="${esc(p.name)}" data-img="${esc(p.image_url || "")}" style="display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:6px;margin-bottom:6px;align-items:center">
  <input class="in" data-name value="${esc("Lata mini " + p.name)}" aria-label="Nombre para el cliente"><input class="in" data-price type="number" step="0.01" placeholder="Precio" aria-label="Precio sin IVA"><input class="in" data-pvp type="number" step="0.01" placeholder="PVP" aria-label="PVP sugerido"><button class="btn small ghost" type="button" data-rm aria-label="Quitar">✕</button></div>`;

// ---------- detalle de un aliado ----------
async function detail(view, p) {
  await loadEvents(p.id);
  const I = info(p), [st, cls] = STATUS[p.status];
  const SK = stockOf(p);
  const orders = A.orders.filter((o) => o.partner_id === p.id);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today(), -13 + i));
  const sales = A.sales.filter((s) => s.partner_id === p.id);
  const link = `${SITE}/aliados?k=${p.employee_key}`;
  view.innerHTML = `
    <div class="panel"><button class="btn small ghost" type="button" id="aBack">‹ Todos los aliados</button>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px"><h2 class="display" style="margin:0">${esc(p.trade_name)}</h2>${chip(st, cls)}</div>
      <p class="small muted" style="margin:4px 0 0">${esc(p.legal_name)} · RUC ${esc(p.ruc)} · ${esc(p.owner_name)} · ${esc(p.owner_phone)} · ${esc(p.owner_email)}</p></div>

    <div class="panel"><h3 class="group-title" style="margin-top:0">${p.status === "activo" ? "Cuenta activa" : "Para activar la cuenta"}</h3>
      <ul style="list-style:none;padding:0;margin:0">${I.steps.map(([t, ok]) => `<li style="padding:5px 0">${ok ? "✅" : "⬜"} ${t}</li>`).join("")}</ul>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
        ${p.agreement_path ? `<button class="btn small" type="button" id="aDoc">📄 Ver acuerdo firmado</button>${!p.agreement_checked_at ? `<button class="btn small" type="button" id="aDocOk">Marcar acuerdo revisado</button>` : ""}` : ""}
        <label class="btn small ${p.agreement_path ? "ghost" : "primary"}" style="cursor:pointer">📎 ${p.agreement_path ? "Reemplazar acuerdo" : "Subir acuerdo firmado"}<input type="file" id="aDocUp" accept="application/pdf,image/*" hidden></label>
        ${!I.setup ? waBtn(p, MSG.invitar(p), "📩 Enviar invitación por WhatsApp", "btn small primary") : ""}
        ${p.status !== "activo" ? `<button class="btn small ${I.ready ? "primary" : ""}" type="button" id="aOn">Activar cuenta</button>` : `<button class="btn small ghost" type="button" id="aOff">Pausar despachos</button>`}
      </div><div class="confirm-host"><div class="oask"></div></div>
      ${p.status === "activo" ? `<p class="small" style="margin:10px 0 0">Enlace del equipo: <a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a></p>` : ""}</div>

    <div class="panel"><h3 class="group-title" style="margin-top:0">Mensajes por WhatsApp</h3>
      <p class="small muted" style="margin-top:0">Listos para enviar, de «usted» y firmados por ustedes. Puedes editarlos antes de mandarlos.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${waBtn(p, MSG.invitar(p), "📩 Invitación al portal")}${waBtn(p, MSG.cierre(p), "⏰ Recordar el cierre")}${waBtn(p, MSG.ventas(p, I.last), "📝 Recordar anotar ventas")}${waBtn(p, MSG.gracias(p), "🤎 Agradecer")}</div>
      <p class="small muted" style="margin:10px 0 0">Además, el portal le manda solo un correo a la persona titular cuando pide o cancela, cuando marcas el pedido entregado (con la foto), cuando registras el pago y cuando cambias la fecha; también 24 h y 3 h antes del cierre si aún no pide, y a las 10h00 si ayer no se anotó la venta. A ti te llega un aviso al celular con cada pedido.</p></div>

    ${p.status === "activo" && SK.rows.length ? `<div class="panel"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 class="group-title" style="margin:0;flex:1">Lo que les queda ${stockChip(p, I, SK)}</h3>${waBtn(p, MSG.pedir(p, SK), "🥫 Avisar cuánto les queda", `btn small ${SK.low.length || SK.soon.length ? "primary" : ""}`)}</div>
      <p class="small muted" style="margin:6px 0 8px">Entregado − vendido − botado, según lo que anotan en el portal${I.gap >= 2 ? ` <b style="color:#A33A2A">(no anotan hace ${I.gap} días: puede ser menos)</b>` : ""}. Venta diaria: promedio de ${SK.span || 0} día${SK.span === 1 ? "" : "s"}. Próxima entrega: ${dShort(SK.n.day)}.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Producto</th><th style="text-align:right">Quedan</th><th style="text-align:right">Venden al día</th><th>Alcanza hasta</th><th style="text-align:right">Al llegar la entrega</th></tr></thead><tbody>
        ${SK.rows.map((r) => `<tr><td class="small">${esc(r.name)}</td><td class="tabnum" style="text-align:right"><b>${r.stock}</b></td><td class="tabnum small" style="text-align:right">${r.avg ? r.avg.toFixed(1).replace(".", ",") : "—"}</td>
          <td class="small">${r.stock === 0 ? chip("agotado", "bad") : r.runOut ? `<span style="${SK.low.includes(r) ? "color:#A33A2A;font-weight:600" : ""}">${dShort(r.runOut)}</span>` : "—"}</td><td class="tabnum small" style="text-align:right">${r.avg ? r.atDelivery : "—"}</td></tr>`).join("")}
        <tr><td class="small"><b>Total</b></td><td class="tabnum" style="text-align:right"><b>${SK.total}</b></td><td colspan="3"></td></tr>
      </tbody></table></div></div>` : ""}

    <div class="panel"><h3 class="group-title" style="margin-top:0">Pedidos</h3>
      <p class="small" style="margin-top:0">Próxima entrega: <b>${dLong(I.n.day)} ${hm(p.delivery_time)}</b> · cierre ${I.n.cutoff ? when(I.n.cutoff) : "—"} · mínimo ${money(minFor(p, I.n.day))} + IVA</p>
      ${orders.length ? orders.map((o) => orderRow(p, o, false)).join("") : `<p class="muted small">Aún no hay pedidos.</p>`}</div>

    <div class="panel"><h3 class="group-title" style="margin-top:0">Ventas anotadas (últimos 14 días)</h3>
      ${I.items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Producto</th>${days.map((d) => `<th class="small" style="text-align:center">${dShort(d).split(" ").slice(0, 2).join(" ")}</th>`).join("")}<th>Total</th></tr></thead><tbody>
        ${I.items.map((it) => { let t = 0; return `<tr><td class="small">${esc(it.name)}</td>${days.map((d) => { const s = sales.find((x) => x.day === d && x.item_id === it.id); if (s) t += s.sold; return `<td class="tabnum small" style="text-align:center;${s ? "" : "color:#c9c2b4"}">${s ? s.sold + (s.waste ? `<sup style="color:#A33A2A">−${s.waste}</sup>` : "") : "·"}</td>`; }).join("")}<td class="tabnum"><b>${t}</b></td></tr>`; }).join("")}
      </tbody></table></div><p class="hint">· = no anotaron ese día · <span style="color:#A33A2A">−n</span> = se botaron</p>` : `<p class="muted small">Primero agrega productos.</p>`}</div>

    <div class="panel"><h3 class="group-title" style="margin-top:0">Productos y precios</h3>
      <p class="small muted" style="margin-top:0">Precio sin IVA. Un cambio vale para los pedidos nuevos; los ya hechos guardan su precio. Según los términos, avisa los cambios con 15 días.</p>
      <div class="small muted" style="display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:6px;margin-bottom:4px"><span>Nombre que ve el cliente</span><span>Precio sin IVA</span><span>PVP sugerido</span><span style="width:60px"></span></div><div id="aItems">${I.items.map((it) => `<div data-it="${it.id}" style="display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:6px;margin-bottom:6px;align-items:center">
        <input class="in" data-name value="${esc(it.name)}"><input class="in" data-price type="number" step="0.01" value="${it.price}"><input class="in" data-pvp type="number" step="0.01" value="${it.pvp ?? ""}" placeholder="PVP">
        <label class="small" style="white-space:nowrap"><input type="checkbox" data-act ${it.active ? "checked" : ""}> activo</label></div>`).join("")}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><select class="in" id="aAddProd" style="max-width:280px"><option value="">＋ Agregar producto…</option>${A.products.filter((x) => x.active).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>
        <button class="btn small primary" type="button" id="aItemsSave">Guardar precios</button></div></div>

    <div class="panel"><h3 class="group-title" style="margin-top:0">Datos y condiciones</h3>
      <div class="form-grid">
        ${fld("eTrade", "Nombre del local", p.trade_name, "")}${fld("eLegal", "Razón social", p.legal_name, "")}
        ${fld("eRuc", "RUC", p.ruc, "", 'inputmode="numeric" maxlength="13"')}${fld("eInv", "Correo de facturas", p.invoice_email || "", "")}
        ${fld("eOwner", "Titular o representante", p.owner_name, "")}${fld("eMail", "Correo de la persona titular (con este entra)", p.owner_email, "", `type="email" ${p.owner_user_id ? "disabled title=\"Ya entró con este correo\"" : ""}`)}
        ${fld("ePhone", "WhatsApp", p.owner_phone, "")}${fld("eRef", "Referencia", p.reference || "", "")}
        <div style="grid-column:1/-1"><label class="f" for="eAddr">Dirección de entrega</label><input class="in" id="eAddr" value="${esc(p.address)}"></div>
        <div><label class="f" for="eDay">Día de entrega</label><select class="in" id="eDay"><option value="" ${p.delivery_weekday == null ? "selected" : ""}>cualquier día (48 h antes)</option>${DOW.map((d, i) => `<option value="${i}" ${i === p.delivery_weekday ? "selected" : ""}>${d}</option>`).join("")}</select></div>
        ${fld("eTime", "Hora de entrega", String(p.delivery_time).slice(0, 5), "", 'type="time"')}
        ${fld("eMin", "Mínimo en el piloto ($ sin IVA)", p.min_order, "", 'type="number" step="0.01"')}${fld("eMin2", "Mínimo después del piloto", p.min_order_after ?? "", "", 'type="number" step="0.01"')}
        ${fld("ePilot", "Fin del piloto", p.pilot_until || "", "", 'type="date"')}${fld("eShelf", "Vida útil (días)", p.shelf_days, "", 'type="number" min="1"')}
        <div style="grid-column:1/-1"><label class="f" for="eNotes">Notas internas <span class="hint">(no las ve el cliente)</span></label><input class="in" id="eNotes" value="${esc(p.notes || "")}"></div>
      </div><button class="btn small primary" type="button" id="aSave" style="margin-top:10px">Guardar datos</button>
      ${p.terms_accepted_at ? `<p class="small muted" style="margin:10px 0 0">Aceptó los Términos para aliados v${esc(p.terms_version)} el ${when(p.terms_accepted_at)}.</p>` : ""}</div>

    <div class="panel"><h3 class="group-title" style="margin-top:0">Bitácora (respaldo)</h3>
      <p class="small muted" style="margin-top:0">Quién hizo qué y cuándo. No se puede borrar desde aquí.</p>
      ${A.events.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${A.events.map((e) => `<tr><td class="small tabnum" style="white-space:nowrap">${when(e.at)}</td><td class="small">${esc(e.actor)}</td><td class="small">${esc(evText(e))}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted small">Sin movimientos todavía.</p>`}</div>`;

  $("#aBack").onclick = () => { A.sel = null; renderAliados(view); scrollTo(0, 0); };
  bindOrders(view);
  if ($("#aDoc")) $("#aDoc").onclick = async () => {
    const w = window.open("", "_blank");
    const { data, error } = await sb.storage.from("aliados").createSignedUrl(p.agreement_path, 600);
    if (error) { w?.close(); return toast("No se pudo abrir: " + error.message); }
    if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
  };
  $("#aDocUp").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 10485760) return toast("El archivo pesa más de 10 MB.");
    toast("Subiendo acuerdo…");
    const path = `tbs/${p.id}/acuerdo-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 6)}.${(f.name.split(".").pop() || "pdf").toLowerCase()}`;
    const up = await sb.storage.from("aliados").upload(path, f, { contentType: f.type || "application/octet-stream" });
    if (up.error) return toast("No se pudo subir: " + up.error.message, 5000);
    const now = new Date().toISOString();
    const { error } = await sb.from("partners").update({ agreement_path: path, agreement_uploaded_at: now, agreement_checked_at: now, updated_at: now }).eq("id", p.id);
    if (error) return toast(error.message);
    await log(p.id, "acuerdo_tbs", { archivo: f.name, reemplaza: p.agreement_path || null });
    toast("Acuerdo firmado guardado ✅"); renderAliados(view);
  };
  if ($("#aDocOk")) $("#aDocOk").onclick = async () => {
    const { error } = await sb.from("partners").update({ agreement_checked_at: new Date().toISOString() }).eq("id", p.id);
    if (error) return toast(error.message);
    await log(p.id, "acuerdo_revisado", {}); toast("Acuerdo marcado como revisado"); renderAliados(view);
  };
  if ($("#aOn")) $("#aOn").onclick = (e) => {
    const go = async () => {
      const { error } = await sb.from("partners").update({ status: "activo", updated_at: new Date().toISOString() }).eq("id", p.id);
      if (error) return toast(error.message);
      await log(p.id, "activado", {}); toast(`¡${p.trade_name} está activo! Ya pueden anotar ventas y pedir 🎉`, 4000); renderAliados(view);
    };
    if (I.ready) return go();
    const host = e.target.closest(".panel").querySelector(".oask");
    host.innerHTML = `<div class="confirm-row" style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="small">Aún falta: ${I.steps.filter((s) => !s[1]).map((s) => s[0]).join(", ")}. ¿Activar igual?</span><button class="btn small primary" type="button" data-y>Sí, activar</button><button class="btn small ghost" type="button" data-n>No</button></div>`;
    host.querySelector("[data-y]").onclick = go; host.querySelector("[data-n]").onclick = () => (host.innerHTML = "");
  };
  if ($("#aOff")) $("#aOff").onclick = async () => {
    const { error } = await sb.from("partners").update({ status: "pausado", updated_at: new Date().toISOString() }).eq("id", p.id);
    if (error) return toast(error.message);
    await log(p.id, "pausado", {}); toast("Despachos en pausa"); renderAliados(view);
  };
  $("#aAddProd").onchange = (e) => {
    const x = A.products.find((q) => String(q.id) === e.target.value); e.target.value = ""; if (!x) return;
    $("#aItems").insertAdjacentHTML("beforeend", `<div data-new="${x.id}" data-img="${esc(x.image_url || "")}" style="display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:6px;margin-bottom:6px;align-items:center">
      <input class="in" data-name value="${esc("Lata mini " + x.name)}"><input class="in" data-price type="number" step="0.01" placeholder="Precio"><input class="in" data-pvp type="number" step="0.01" placeholder="PVP"><span class="small muted">nuevo</span></div>`);
  };
  $("#aItemsSave").onclick = async () => {
    const btn = $("#aItemsSave"); btn.disabled = true;
    for (const r of $$("[data-it]", view)) {
      const patch = { name: r.querySelector("[data-name]").value.trim(), price: Number(r.querySelector("[data-price]").value), pvp: Number(r.querySelector("[data-pvp]").value) || null, active: r.querySelector("[data-act]").checked };
      if (!patch.name || !(patch.price >= 0)) { btn.disabled = false; return toast("Revisa nombres y precios."); }
      const { error } = await sb.from("partner_items").update(patch).eq("id", +r.dataset.it);
      if (error) { btn.disabled = false; return toast(error.message); }
    }
    const news = $$("[data-new]", view).map((r, i) => ({ partner_id: p.id, product_id: +r.dataset.new, image_url: r.dataset.img || null, name: r.querySelector("[data-name]").value.trim(), price: Number(r.querySelector("[data-price]").value), pvp: Number(r.querySelector("[data-pvp]").value) || null, sort: 50 + i }));
    if (news.some((n) => !n.name || !(n.price > 0))) { btn.disabled = false; return toast("Pon el precio de los productos nuevos."); }
    if (news.length) { const { error } = await sb.from("partner_items").insert(news); if (error) { btn.disabled = false; return toast(error.message); } }
    await log(p.id, "precios", { items: $$("[data-it]", view).length + news.length });
    toast("Precios guardados"); renderAliados(view);
  };
  $("#aSave").onclick = async () => {
    const v = (id) => $("#" + id).value.trim();
    const ruc = v("eRuc").replace(/\D/g, "");
    if (!/^\d{13}$/.test(ruc)) return toast("El RUC debe tener 13 números.");
    const patch = { trade_name: v("eTrade"), legal_name: v("eLegal"), ruc, invoice_email: v("eInv") || null, owner_name: v("eOwner"), owner_phone: v("ePhone"),
      reference: v("eRef") || null, address: v("eAddr"), delivery_weekday: v("eDay") === "" ? null : +v("eDay"), delivery_time: v("eTime") || "10:00", min_order: Number(v("eMin")) || 40,
      min_order_after: Number(v("eMin2")) || null, pilot_until: v("ePilot") || null, shelf_days: Number(v("eShelf")) || 8, notes: v("eNotes") || null, updated_at: new Date().toISOString() };
    if (!p.owner_user_id) patch.owner_email = v("eMail").toLowerCase();
    const { error } = await sb.from("partners").update(patch).eq("id", p.id);
    if (error) return toast(error.message);
    await log(p.id, "datos_tbs", { campos: Object.keys(patch).filter((k) => String(patch[k] ?? "") !== String(p[k] ?? "") && k !== "updated_at") });
    toast("Datos guardados"); renderAliados(view);
  };
}
