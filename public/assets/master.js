import { markTest } from "./funnel.js";
markTest(); // este navegador es del equipo: no cuenta en el embudo de la web
import { sb, $, $$, money, esc, toast, parseBank, ALLERGENS, tableSearch, media, mediaPath } from "./common.js";
import { requireLogin, loginHTML } from "./auth.js";
import { renderManual } from "./manual.js?v=27";
import { abrirFactura } from "./factura.js?v=1";
import { costos } from "./costos.js";
import { renderQuotes } from "./cotizaciones.js?v=8";
import { renderGastos } from "./gastos.js?v=1";
import { renderAliados } from "./aliados-master.js?v=5";
import { renderMuro } from "./muro.js?v=2";
import { mobileTables } from "./mtables.js?v=4";
import { themePref, setTheme } from "./theme.js?v=2";

$("#loginSlot").innerHTML = loginHTML("Panel master");
const todayGye = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const S = { tab: matchMedia("(max-width: 700px)").matches ? "inicio" : "ventas", mode: "mes", month: todayGye().slice(0, 7), day: todayGye() };
const fmtDate = (d) => d ? new Date(d).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Guayaquil" }) : "";
const rpcErr = (e) => toast(/master/i.test(e.message) ? "Solo el master puede hacer esto." : e.message);

requireLogin(async (user) => {
  const { data: prof } = await sb.from("profiles").select("is_master").eq("user_id", user.id).maybeSingle();
  if (!prof?.is_master) {
    $(".tabs").hidden = true;
    $("#view").innerHTML = `<div class="panel"><h2 class="display" style="font-size:32px">Sin acceso</h2><p class="muted">Este panel es solo para la cuenta master. Si eres de cocina, entra en <a href="/cocina">/cocina</a>.</p></div>`;
    return;
  }
  render();
  sb.from("expenses").select("id", { count: "exact", head: true }).neq("status", "ok").then(({ count }) => { const c = $("#cntExp"); if (c && count) { c.hidden = false; c.textContent = count; } });
});
$$(".tabs [data-tab]").forEach((b) => b.addEventListener("click", () => { S.tab = b.dataset.tab; render(); }));

mobileTables($("#view"));
// Celular · Menú: cada producto en una fila corta (foto, nombre, precio, visible). Al tocarla se abre la edición completa.
function menuRows() {
  $$("#view tr[data-pid]").forEach((tr) => {
    let sum = tr.querySelector(":scope > td.msum");
    if (!sum) {
      sum = document.createElement("td"); sum.className = "msum"; sum.colSpan = 1; tr.prepend(sum);
      sum.addEventListener("click", (e) => {
        if (e.target.closest(".msw")) return;
        tr.classList.toggle("mopen");
        sum.querySelector(".mchev2").textContent = tr.classList.contains("mopen") ? "▴" : "›";
      });
      tr.addEventListener("input", () => fill());
      tr.addEventListener("change", () => fill());
    }
    function fill() {
      const v = (f) => tr.querySelector(`[data-f="${f}"]`);
      const img = tr.querySelector("td img"), on = v("active")?.checked;
      sum.innerHTML = `<div class="msum-in">
        ${img ? `<img src="${esc(img.getAttribute("src"))}" alt="">` : `<span class="msum-ph" aria-hidden="true">${esc((v("name")?.value || "?").trim().slice(0, 1).toUpperCase())}</span>`}
        <span class="msum-t"><b>${esc(v("name")?.value || "")}</b><small>${money(Number(v("price")?.value || 0))}${on ? "" : " · oculto"}</small></span>
        <label class="msw" title="Visible en la tienda"><input type="checkbox"${on ? " checked" : ""} aria-label="Visible en la tienda"><i aria-hidden="true"></i></label>
        <span class="mchev2">${tr.classList.contains("mopen") ? "▴" : "›"}</span></div>`;
      sum.querySelector(".msw input").onchange = (e) => { const c = v("active"); if (!c) return; c.checked = e.target.checked; tr.querySelector("[data-save]")?.click(); fill(); };
    }
    fill();
  });
}
new MutationObserver(() => { if (S.tab === "menu") requestAnimationFrame(menuRows); }).observe($("#view"), { childList: true });
// ---------- celular: barra fija abajo + hoja "Más" (en la computadora, las pestañas de siempre) ----------
const MOBILE = matchMedia("(max-width: 700px)");
const MAIN_TABS = ["inicio", "ventas", "nuevo", "menu"];
const MAS_ICO = { aliados: "🤝", gastos: "🧾", cotizaciones: "📝", costos: "🧮", motorizados: "🛵", accesos: "🔑", clientes: "⭐", mil: "🥫", muro: "📸", resenas: "💬", horarios: "🕘", ajustes: "⚙️" };
const MAS_SUB = { aliados: "Tiendas que venden TBS: pedidos y ventas", gastos: "Facturas, Uber y resultado del mes", cotizaciones: "Eventos y pedidos grandes", costos: "Recetas, insumos y márgenes", motorizados: "Pagos y entregas", accesos: "Quién entra a cocina", clientes: "Cuentas y sellos", mil: "Pedidos de latas", muro: "Fotos de clientes", resenas: "Aprobar reseñas", horarios: "Días, horas y feriados", ajustes: "Tienda, envíos y pagos" };
function mobileSetup() {
  const on = MOBILE.matches && !$("#app").hidden && !$(".tabs").hidden;
  document.body.classList.toggle("has-mnav", on);
  $("#mnav").hidden = !on;
  if (!on) closeSheet();
  $$("#mnav [data-m]").forEach((b) => {
    const cur = b.dataset.m === S.tab || (b.dataset.m === "mas" && !MAIN_TABS.includes(S.tab));
    if (cur) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  const cnt = (id) => { const c = $(id); return c && !c.hidden ? Number(c.textContent) || 0 : 0; };
  const m = cnt("#cntExp") + cnt("#cntMil") + cnt("#cntRev"), mm = $("#mCntMas"); mm.hidden = !m; mm.textContent = m;
}
MOBILE.addEventListener?.("change", mobileSetup);
new MutationObserver(mobileSetup).observe($(".tabs"), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
const SCROLL = {};
const saveTab = () => { try { localStorage.setItem("tbs_master_tab", S.tab); } catch {} };
function restoreScroll(tab) { const y = SCROLL[tab] || 0; window.scrollTo(0, y); if (y) setTimeout(() => window.scrollTo(0, y), 400); }
try { const t = localStorage.getItem("tbs_master_tab"); if (t && MOBILE.matches && t !== "nuevo") S.tab = t; } catch {}
$$("#mnav [data-m]").forEach((b) => b.addEventListener("click", () => {
  const m = b.dataset.m;
  if (m !== "mas") SCROLL[S.tab] = window.scrollY;
  if (m === "mas") { openSheet(); return; }
  if (m === S.tab) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  S.tab = m; closeSheet(); render(); saveTab(); restoreScroll(m);
}));
function openSheet() {
  const tabs = $$(".tabs [data-tab]").filter((b) => !MAIN_TABS.includes(b.dataset.tab) && !b.hidden);
  const label = (b) => esc([...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim());
  const count = (b) => { const c = b.querySelector(".count"); return c && !c.hidden && c.textContent ? `<i class="mbadge">${esc(c.textContent)}</i>` : ""; };
  const who = $("#whoami").textContent || "";
  $("#msheetBody").innerHTML = `
    <div class="msheet-list">${tabs.map((b) => `<button type="button" data-goto="${b.dataset.tab}"${S.tab === b.dataset.tab ? ' aria-current="page"' : ""}><span class="mi" aria-hidden="true">${MAS_ICO[b.dataset.tab] || "•"}</span><span class="mt"><b>${label(b)}</b><small>${MAS_SUB[b.dataset.tab] || ""}</small></span>${count(b)}<span class="mchev" aria-hidden="true">›</span></button>`).join("")}</div>
    <div class="msheet-list"><a href="/cocina"><span class="mi" aria-hidden="true">👩‍🍳</span><span class="mt"><b>Ir a cocina</b><small>Pedidos en curso y agenda</small></span><span class="mchev" aria-hidden="true">›</span></a>
      ${$("#bell") ? `<button type="button" data-proxy="bell"><span class="mi" aria-hidden="true">🔔</span><span class="mt"><b>Avisos en el celular</b><small>${esc($("#bell").textContent.replace(/^🔔\s*/, ""))}</small></span><span class="mchev" aria-hidden="true">›</span></button>` : ""}
      ${$("#installApp") && !$("#installApp").hidden ? `<button type="button" data-proxy="installApp"><span class="mi" aria-hidden="true">📲</span><span class="mt"><b>Instalar como app</b><small>Abre Master desde la pantalla de inicio</small></span><span class="mchev" aria-hidden="true">›</span></button>` : ""}</div>
    <div class="msheet-theme" role="radiogroup" aria-label="Tema"><span>Tema</span>${[["auto", "Automático"], ["claro", "Claro"], ["oscuro", "Oscuro"]].map(([k, l]) => `<button type="button" role="radio" data-theme="${k}" aria-checked="${themePref() === k}">${l}</button>`).join("")}</div>
    <div class="msheet-acct"><span class="mav" aria-hidden="true">${esc((who.trim()[0] || "?").toUpperCase())}</span><span class="mwho">${esc(who)}</span>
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
  if (g) { SCROLL[S.tab] = window.scrollY; S.tab = g.dataset.goto; closeSheet(); render(); saveTab(); restoreScroll(S.tab); return; }
  const th = e.target.closest("[data-theme]");
  if (th) { setTheme(th.dataset.theme); $$("#msheet [data-theme]").forEach((b) => b.setAttribute("aria-checked", b === th)); return; }
  const p = e.target.closest("[data-proxy]");
  if (p) { closeSheet(); $("#" + p.dataset.proxy).click(); if (p.dataset.proxy === "setPass") setTimeout(() => $("#passBox")?.scrollIntoView({ block: "center" }), 50); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

function render() {
  $$(".tabs [data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === S.tab));
  mobileSetup();
  ({ inicio, ventas, pedidos, nuevo: () => renderManual($("#view")), cotizaciones: () => renderQuotes($("#view")), aliados: () => renderAliados($("#view")), costos, gastos: () => renderGastos($("#view"), { loadSales, presetRange, prevRange, rangeLabel, todayGye, nDays, cap }), motorizados, accesos, menu, clientes, resenas, mil, muro: () => renderMuro($("#view")), horarios, ajustes })[S.tab]();
}

// Confirmación dentro de la página (el navegador no muestra ventanas de confirmar aquí)
function confirmRow(btn, text, onYes) {
  const row = btn.closest("tr, .confirm-host");
  const old = row.querySelector(".ask"); if (old) { old.remove(); return; }
  const box = document.createElement("div");
  box.className = "ask confirm-row"; box.style.marginTop = "8px";
  box.innerHTML = `<span class="small" style="flex:1;min-width:180px">${text}</span><button class="btn small primary" type="button">Sí, confirmar</button><button class="btn small ghost" type="button">Cancelar</button>`;
  const [yes, no] = box.querySelectorAll("button");
  yes.onclick = async () => { yes.disabled = true; await onYes(); };
  no.onclick = () => box.remove();
  (row.querySelector("td:last-child") || row).append(box);
}

// ---------- ventas ----------
// Todos los canales juntos (web, WhatsApp, PedidosYa y las apps que se sumen en channel_orders).
// Regla de Boris (20 nov): se cuenta por el día en que se HIZO el pedido (created_at / placed_at), nunca por entrega.
// Pedidos con anticipo (26 dic): cada pago suma el día en que entra el dinero (anticipo, saldo y diferencia). El pedido se cuenta una sola vez, con el anticipo.
// «Vendido» = productos con los descuentos del negocio. «Te queda» = vendido − comisión de la app (con IVA) − tarifa Payphone − envío gratis que puso el negocio.
const DAY = 86400000;
const ldMs = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const isoD = (ms) => new Date(ms).toISOString().slice(0, 10);
const addD = (s, k) => isoD(ldMs(s) + k * DAY);
const localDay = (t) => isoD(new Date(t).getTime() - 5 * 3600000);
const mondayOf = (s) => addD(s, -((new Date(ldMs(s)).getUTCDay() + 6) % 7));
const monthStartOf = (s) => s.slice(0, 7) + "-01";
const monthEndOf = (s) => { const d = new Date(ldMs(s)); return isoD(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)); };
const addMonths = (s, k) => { const d = new Date(ldMs(s)); return isoD(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1)); };
const utcStart = (s) => new Date(ldMs(s) + 5 * 3600000).toISOString();
const fmtL = (s, o) => new Date(s + "T12:00:00Z").toLocaleDateString("es-EC", { ...o, timeZone: "UTC" }).replace(/\./g, "");
const CH = { web: { n: "Web", c: "#C68A4E" }, whatsapp: { n: "WhatsApp", c: "#5E8C61" }, pedidosya: { n: "PedidosYa", c: "#D33A4C" }, vendedora: { n: "Mom", c: "#8C6BB1" }, aliados: { n: "Aliados", c: "#2F5C8C" } };
const CH_EXTRA = ["#2F5C8C", "#7A5BA6", "#3B8C8C", "#8C6A2F"];
const chInfo = (k) => CH[k] || (CH[k] = { n: k.charAt(0).toUpperCase() + k.slice(1), c: CH_EXTRA[(Object.keys(CH).length - 3) % CH_EXTRA.length] });
const PRESETS = [["hoy", "Hoy"], ["ayer", "Ayer"], ["semana", "Esta semana"], ["semana_pasada", "Semana pasada"], ["mes", "Este mes"], ["mes_pasado", "Mes pasado"], ["30d", "Últimos 30 días"], ["anio", "Este año"]];
function presetRange(p) {
  const t = todayGye(), mon = mondayOf(t);
  return ({
    hoy: [t, t], ayer: [addD(t, -1), addD(t, -1)], semana: [mon, t], semana_pasada: [addD(mon, -7), addD(mon, -1)],
    mes: [monthStartOf(t), t], mes_pasado: [addMonths(t, -1), monthEndOf(addMonths(t, -1))], "30d": [addD(t, -29), t], anio: [t.slice(0, 4) + "-01-01", t],
  })[p];
}
S.v ||= { preset: "mes", from: presetRange("mes")[0], to: presetRange("mes")[1], group: "auto", metric: "sold" };
const isMonthRange = (f, t) => f === monthStartOf(f) && (t === monthEndOf(f) || (t === todayGye() && t.slice(0, 7) === f.slice(0, 7)));
const isWeekRange = (f, t) => f === mondayOf(f) && (t === addD(f, 6) || (t === todayGye() && mondayOf(t) === f));
const nDays = (f, t) => Math.round((ldMs(t) - ldMs(f)) / DAY) + 1;
function rangeLabel(f, t) {
  const today = todayGye();
  if (f === t) return f === today ? `Hoy · ${fmtL(f, { weekday: "long", day: "numeric", month: "long" })}` : fmtL(f, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  if (isMonthRange(f, t)) return fmtL(f, { month: "long", year: "numeric" }) + (t === today && t !== monthEndOf(f) ? ` · hasta hoy` : "");
  const sameY = f.slice(0, 4) === t.slice(0, 4);
  return `${fmtL(f, { day: "numeric", month: "short", ...(sameY ? {} : { year: "numeric" }) })} – ${fmtL(t, { day: "numeric", month: "short", year: "numeric" })}`;
}
function prevRange(f, t) {
  const n = nDays(f, t);
  if (n === 1) return [addD(f, -7), addD(f, -7)]; // un día: el mismo día de la semana pasada (como Square)
  if (isMonthRange(f, t)) { const pf = addMonths(f, -1); const pt = addD(pf, n - 1); return [pf, pt > monthEndOf(pf) ? monthEndOf(pf) : pt]; }
  return [addD(f, -n), addD(f, -1)];
}
async function fetchAll(q) { // PostgREST devuelve máx. 1000 filas por consulta
  const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
}
const nOf = (rs) => rs.reduce((s, r) => s + (r.one ?? 1), 0); // pedidos: el saldo de un anticipo suma dinero, no otro pedido
// Pagos de un pedido con anticipo: cuánto fue a productos (sold) y cuánto a envío (ship). Primero productos, el envío al final.
function splitPayments(o) {
  const total = Math.max(Number(o.subtotal) - Number(o.discount || 0), 0); let left = total, iva = Number(o.iva_added || 0);
  return [["anticipo", o.deposit, o.paid_at], ["saldo", o.balance_due, o.balance_paid_at], ["diferencia", o.extra_paid, o.extra_paid_at]]
    .filter(([, v, at]) => at && Number(v) > 0)
    .map(([k, v, at]) => { const sold = Math.round(Math.min(Number(v), left) * 100) / 100; left -= sold;
      const rest = Math.round((Number(v) - sold) * 100) / 100, tax = Math.min(rest, iva); iva = Math.round((iva - tax) * 100) / 100; // el IVA sumado no es venta ni envío
      return { k, at, sold, amt: Number(v), ship: Math.round((rest - tax) * 100) / 100, part: total ? sold / total : 0 }; });
}
async function loadSales(from, to) {
  const a = utcStart(from), b = utcStart(addD(to, 1));
  const cols = "id,code,created_at,channel,subtotal,discount,delivery_fee,iva_added,rider_fee,total,payment_method,status,rider_id,riders(full_name),order_items(name,quantity,line_total)";
  const inR = (c) => `and(${c}.gte."${a}",${c}.lt."${b}")`;
  const [web, deps, apps, als] = await Promise.all([
    fetchAll(() => sb.from("orders").select(cols).or("deposit.is.null,deposit.lte.0")
      .eq("payment_status", "pagado").neq("status", "cancelado").gte("created_at", a).lt("created_at", b).order("created_at")),
    // con anticipo: los que tuvieron algún pago en el periodo, aunque se hayan pedido antes
    fetchAll(() => sb.from("orders").select(cols + ",deposit,balance_due,paid_at,balance_paid_at,extra_paid,extra_paid_at").gt("deposit", 0)
      .eq("payment_status", "pagado").neq("status", "cancelado").or([inR("paid_at"), inR("balance_paid_at"), inR("extra_paid_at")].join(",")).order("created_at")),
    fetchAll(() => sb.from("channel_orders").select("channel,external_id,placed_at,status,subtotal,local_discount,net,confirmed_at")
      .neq("status", "cancelado").gte("placed_at", a).lt("placed_at", b).order("placed_at")),
    // aliados (tiendas): por el día en que pidieron, sin IVA (el IVA no es venta)
    fetchAll(() => sb.from("partner_orders").select("code,placed_at,status,subtotal,paid_at,partners(trade_name),partner_order_items(name,qty,price)")
      .neq("status", "cancelado").gte("placed_at", a).lt("placed_at", b).order("placed_at")),
  ]);
  // productos de cada pedido de app (en tandas, para no armar URLs gigantes)
  const ids = [...new Set(apps.map((o) => o.external_id))], its = {};
  for (let i = 0; i < ids.length; i += 150) {
    const part = await fetchAll(() => sb.from("channel_order_items").select("channel,external_id,qty,name,amount").in("external_id", ids.slice(i, i + 150)).order("id"));
    part.forEach((it) => (its[it.channel + "|" + it.external_id] ||= []).push(it));
  }
  apps.forEach((o) => (o.channel_order_items = its[o.channel + "|" + o.external_id] || []));
  const rows = [];
  for (const o of web) {
    const sold = Number(o.subtotal) - Number(o.discount || 0);
    const card = o.payment_method === "tarjeta" ? Number(o.total) * 0.0575 : 0;
    const gift = Math.max(0, Number(o.rider_fee ?? o.delivery_fee) - Number(o.delivery_fee));
    rows.push({ ch: ["whatsapp", "vendedora"].includes(o.channel) ? o.channel : "web", at: o.created_at, day: localDay(o.created_at), code: o.code, sold, kept: sold - card - gift, disc: Number(o.discount || 0), gift, ship: Number(o.delivery_fee || 0),
      status: o.status, rider: o.status === "entregado" && o.rider_id ? (o.riders?.full_name || "Sin nombre") : null, riderFee: Number(o.rider_fee ?? o.delivery_fee),
      items: o.order_items.filter((i) => Number(i.line_total) > 0).map((i) => ({ n: i.name, q: i.quantity, v: Number(i.line_total) })) });
  }
  const ini = new Date(a), fin = new Date(b);
  for (const o of deps) for (const p of splitPayments(o)) {
    const at = new Date(p.at); if (at < ini || at >= fin) continue;
    const first = p.k === "anticipo"; // unidades, descuento, envío regalado y motorizado van una sola vez
    const card = o.payment_method === "tarjeta" ? p.amt * 0.0575 : 0;
    const gift = first ? Math.max(0, Number(o.rider_fee ?? o.delivery_fee) - Number(o.delivery_fee)) : 0;
    rows.push({ ch: ["whatsapp", "vendedora"].includes(o.channel) ? o.channel : "web", at: p.at, day: localDay(p.at), code: `${o.code} · ${p.k}`, one: first ? 1 : 0, sold: p.sold, kept: p.sold - card - gift, disc: first ? Number(o.discount || 0) : 0, gift, ship: p.ship,
      status: o.status, rider: first && o.status === "entregado" && o.rider_id ? (o.riders?.full_name || "Sin nombre") : null, riderFee: Number(o.rider_fee ?? o.delivery_fee),
      items: o.order_items.filter((i) => Number(i.line_total) > 0).map((i) => ({ n: i.name, q: first ? i.quantity : 0, v: Number(i.line_total) * p.part })) });
  }
  for (const o of apps) {
    const sold = Number(o.subtotal) - Number(o.local_discount || 0);
    const kept = o.net != null ? Number(o.net) : sold * 0.701;
    rows.push({ ch: o.channel, at: o.placed_at, day: localDay(o.placed_at), code: o.external_id, sold, kept, disc: Number(o.local_discount || 0), app: true, pending: !o.confirmed_at,
      items: (o.channel_order_items || []).map((i) => ({ n: i.name, q: i.qty, v: Number(i.amount) })) });
  }
  for (const o of als) {
    const sold = Number(o.subtotal);
    rows.push({ ch: "aliados", at: o.placed_at, day: localDay(o.placed_at), code: `${o.code}${o.partners?.trade_name ? " · " + o.partners.trade_name : ""}`, sold, kept: sold, disc: 0, pending: o.status === "recibido",
      items: (o.partner_order_items || []).map((i) => ({ n: i.name, q: i.qty, v: Number(i.qty) * Number(i.price) })) });
  }
  return rows;
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// Regla de Boris (15 dic): lo primero a la vista es el dinero TOTAL, con aliados incluidos. Los aliados (al por mayor) solo se dejan
// fuera de lo que distorsionan: ticket promedio, promedio por día y meta del día.
const isAl = (r) => r.ch === "aliados";
const noAl = (rs) => rs && rs.filter((r) => !isAl(r));
const alSplit = (total, al, fmt = money) => (al > 0.004 ? `<span class="valsplit small">Día a día ${fmt(total - al)} · Aliados ${fmt(al)}</span>` : "");
// ---------- Inicio (celular, estilo Square): lo importante de un vistazo ----------
S.home ||= "mes";
const HOME_P = [["hoy", "Hoy"], ["semana", "Semana"], ["mes", "Mes"], ["anio", "Año"]];
const mm = (v) => "$" + Number(v || 0).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const delta = (cur, prev) => {
  if (!prev) return cur ? `<span class="hdelta">nuevo</span>` : "";
  const c = Math.round((cur / prev - 1) * 100);
  return `<span class="hdelta ${c >= 0 ? "up" : "down"}">${c >= 0 ? "▲" : "▼"} ${Math.abs(c)} %</span>`;
};
async function inicio() {
  const [f, t] = presetRange(S.home), [pf, pt] = prevRange(f, t), today = todayGye();
  if (!$("#hroot")) $("#view").innerHTML = `<div id="hroot" class="home"><div class="hskel"></div><div class="hskel"></div><div class="hskel short"></div></div>`;
  let rows, prev;
  try { [rows, prev] = await Promise.all([loadSales(f, t), loadSales(pf, pt)]); } catch (e) { $("#view").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (S.tab !== "inicio") return;
  const sold = sumBy(rows, (r) => r.sold), kept = sumBy(rows, (r) => r.kept), n = nOf(rows);
  const pSold = sumBy(prev, (r) => r.sold), pN = nOf(prev);
  const dR = noAl(rows), dP = noAl(prev), hasAl = rows.some(isAl); // sin aliados: solo para el ticket
  const tk = nOf(dR) ? sumBy(dR, (r) => r.sold) / nOf(dR) : 0, pTk = nOf(dP) ? sumBy(dP, (r) => r.sold) / nOf(dP) : 0;
  // barras: por hora (hoy), por día (semana/mes) o por mes (año)
  let bars = [];
  if (S.home === "hoy") {
    const h = {}; rows.forEach((r) => { const k = new Date(new Date(r.at).getTime() - 5 * 3600000).getUTCHours(); h[k] = (h[k] || 0) + r.sold; });
    for (let k = 10; k <= 21; k++) bars.push({ l: k % 3 === 1 ? `${k}h` : "", v: h[k] || 0, now: k === new Date(Date.now() - 5 * 3600000).getUTCHours() });
  } else if (S.home === "anio") {
    const m = {}; rows.forEach((r) => { const k = r.day.slice(0, 7); m[k] = (m[k] || 0) + r.sold; });
    for (let i = 0; i < 12; i++) { const k = `${f.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`; if (k > today.slice(0, 7)) break; bars.push({ l: fmtL(k + "-01", { month: "narrow" }), v: m[k] || 0, now: k === today.slice(0, 7) }); }
  } else {
    const d = {}; rows.forEach((r) => (d[r.day] = (d[r.day] || 0) + r.sold));
    for (let k = f; k <= t; k = addD(k, 1)) bars.push({ l: S.home === "semana" ? fmtL(k, { weekday: "narrow" }) : (+k.slice(8) === 1 || +k.slice(8) % 5 === 0 ? String(+k.slice(8)) : ""), v: d[k] || 0, now: k === today });
  }
  const max = Math.max(...bars.map((b) => b.v), 1), W = 326, gap = bars.length > 20 ? 2 : 6, bw = (W - gap * (bars.length - 1)) / bars.length;
  const svg = `<svg viewBox="0 0 ${W} 96" class="hchart" role="img" aria-label="Vendido por ${S.home === "hoy" ? "hora" : S.home === "anio" ? "mes" : "día"}">
    <line x1="0" y1="92" x2="${W}" y2="92" stroke="#EBE6D9"/>
    ${bars.map((b, i) => { const h = Math.max(b.v ? 3 : 0, (b.v / max) * 86); return `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(92 - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(5, bw / 3).toFixed(1)}" fill="${b.now ? "#C68A4E" : "#1C1714"}"><title>${mm(b.v)}</title></rect>`; }).join("")}
  </svg><div class="hlabels" style="grid-template-columns:repeat(${bars.length},minmax(0,1fr))">${bars.map((b) => `<span${b.now ? ' class="now"' : ""}>${esc(b.l)}</span>`).join("")}</div>`;
  // canales
  const byCh = {}; rows.forEach((r) => { const c = (byCh[r.ch] ||= { v: 0, n: 0 }); c.v += r.sold; c.n += r.one ?? 1; });
  const chs = Object.entries(byCh).sort((a, b) => b[1].v - a[1].v);
  // más vendidos (sin las opciones entre paréntesis)
  const prod = {}; rows.forEach((r) => r.items.forEach((i) => { const k = String(i.n).replace(/\s*\(.*\)\s*$/, ""); const p = (prod[k] ||= { q: 0, v: 0 }); p.q += Number(i.q) || 0; p.v += i.v; }));
  const top = Object.entries(prod).sort((a, b) => b[1].v - a[1].v).slice(0, 5);
  const label = S.home === "hoy" ? "Hoy" : rangeLabel(f, t);
  $("#view").innerHTML = `<div id="hroot" class="home">
    <div class="hseg" role="tablist" aria-label="Periodo">${HOME_P.map(([k, l]) => `<button type="button" role="tab" data-home="${k}" aria-selected="${S.home === k}">${l}</button>`).join("")}</div>
    <section class="hcard hmain">
      <div class="hrow"><span class="hlabel">Vendido · ${esc(label)}</span>${delta(sold, pSold)}</div>
      <div class="hbig tabnum">${mm(sold)}</div>
      ${alSplit(sold, sumBy(rows.filter(isAl), (r) => r.sold), mm)}
      <div class="hsub">Te quedan <b>${mm(kept)}</b> después de comisiones${pSold ? ` · antes ${mm(pSold)}` : ""}</div>
      ${svg}
    </section>
    <section class="hgrid">
      <button type="button" class="hcard hmini" data-goto-tab="ventas"><span class="hlabel">Pedidos</span><b class="tabnum">${n}</b>${delta(n, pN)}</button>
      <button type="button" class="hcard hmini" data-goto-tab="ventas"><span class="hlabel">Ticket promedio${hasAl ? " · sin aliados" : ""}</span><b class="tabnum">${mm(tk)}</b>${delta(tk, pTk)}</button>
    </section>
    ${chs.length ? `<section class="hcard">
      <div class="htitle">Por canal</div>
      <div class="hstack">${chs.map(([k, c]) => `<span style="width:${(c.v / (sold || 1) * 100).toFixed(1)}%;background:${chInfo(k).c}"></span>`).join("")}</div>
      <div class="hchs">${chs.map(([k, c]) => `<div><span><i style="background:${chInfo(k).c}"></i>${esc(chInfo(k).n)}</span><b class="tabnum">${m0(c.v)}</b> <small>· ${c.n}</small></div>`).join("")}</div>
    </section>` : ""}
    <section class="hcard">
      <div class="hrow"><span class="htitle">Más vendidos</span><button type="button" class="hlink" data-goto-tab="ventas">Ver todo</button></div>
      ${top.length ? top.map(([k, p], i) => `<div class="htop"><span class="hn">${i + 1}</span><span class="hname">${esc(k)}</span><small>${p.q} u.</small><b class="tabnum">${mm(p.v)}</b></div>`).join("") : `<p class="muted small" style="margin:8px 0">Todavía no hay ventas en este periodo.</p>`}
    </section>
  </div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-home]"); if (b) { S.home = b.dataset.home; inicio(); return; }
  const g = e.target.closest("[data-goto-tab]"); if (g) { S.tab = g.dataset.gotoTab; if (S.tab === "ventas" && S.v) { S.v.preset = S.home === "anio" ? "anio" : S.home; } render(); window.scrollTo(0, 0); }
});
const sumBy = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
const m0 = (v) => "$" + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("es-EC") : Math.round(v));
const pctPill = (cur, prev, ok) => {
  if (!ok) return "";
  if (!prev) return `<span class="vpill">nuevo</span>`;
  const c = Math.round((cur / prev - 1) * 100);
  return `<span class="vpill ${c > 0 ? "up" : c < 0 ? "down" : ""}">${c > 0 ? "▲" : c < 0 ? "▼" : "="} ${Math.abs(c)} %</span>`;
};
const niceStep = (max, n = 3) => { const raw = max / n, p = 10 ** Math.floor(Math.log10(raw || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw) || p * 10; };
function spark(vals, color) { // línea mini para las tarjetas
  if (vals.length < 2) return "";
  const mx = Math.max(...vals, 0.01), W = 100, H = 30, st = W / (vals.length - 1);
  const pts = vals.map((v, i) => `${(i * st).toFixed(1)},${(H - 2 - (v / mx) * (H - 6)).toFixed(1)}`);
  return `<svg class="vspark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${H} ${pts.join(" ")} ${W},${H}" fill="${color}" opacity=".14"/><polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
function donut(parts, center, sub) {
  const r = 42, C = 2 * Math.PI * r, tot = parts.reduce((s, p) => s + p.v, 0) || 1; let off = 0;
  return `<svg viewBox="0 0 110 110" class="vdonut" role="img" aria-label="Parte de la venta por canal">
    <circle cx="55" cy="55" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="14"/>
    ${parts.filter((p) => p.v > 0).map((p) => { const len = p.v / tot * C; const s = `<circle cx="55" cy="55" r="${r}" fill="none" stroke="${p.c}" stroke-width="14" stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${(C - Math.max(0, len - 1.5)).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 55 55)"/>`; off += len; return s; }).join("")}
    <text x="55" y="54" text-anchor="middle" class="vdonut-n">${center}</text><text x="55" y="70" text-anchor="middle" class="vdonut-s">${sub}</text></svg>`;
}
const WD = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const hourTxt = (h) => `${((h + 11) % 12) + 1}${h < 12 ? " a. m." : " p. m."}`;
const localHour = (t) => new Date(new Date(t).getTime() - 5 * 3600000).getUTCHours();
const wdIdx = (day) => (new Date(ldMs(day)).getUTCDay() + 6) % 7;

async function ventas() {
  const V = S.v, today = todayGye();
  if (V.preset !== "custom") [V.from, V.to] = presetRange(V.preset);
  if (V.to > today) V.to = today;
  if (V.from > V.to) V.from = V.to;
  const n = nDays(V.from, V.to);
  const group = V.group !== "auto" ? V.group : n <= 1 ? "hora" : n <= 35 ? "dia" : n <= 120 ? "semana" : "mes";
  const gName = { hora: "hora", dia: "día", semana: "semana", mes: "mes" }[group];
  const [pf, pt] = prevRange(V.from, V.to);
  if (!$("#vroot")) $("#view").innerHTML = `<div id="vroot"><div class="panel vskel"><div></div><div></div><div></div></div></div>`;
  $("#vroot").classList.add("vloading");
  let rows, prev, chAll, lastApp, pmap, base;
  try {
    [rows, prev, { data: chAll }, { data: lastApp }, { data: pmap }, base] = await Promise.all([
      loadSales(V.from, V.to), loadSales(pf, pt),
      sb.from("channel_settlements").select("*").in("channel", ["pedidosya", "payphone"]).order("period_from", { ascending: false }),
      sb.from("channel_orders").select("channel,placed_at").order("placed_at", { ascending: false }).limit(200),
      sb.from("channel_product_map").select("channel,app_name,factor,products(name)"),
      n === 1 ? loadSales(addD(V.from, -28), addD(V.from, -1)) : Promise.resolve(null), // un día: su meta = promedio de las 4 semanas anteriores
    ]);
  } catch (e) { $("#view").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  base = noAl(base);
  const als = rows.filter(isAl), dR = noAl(rows), dP = noAl(prev), sinAl = als.length || dP.length < prev.length ? " · sin aliados" : ""; // sin aliados: ticket, promedio y meta
  const py = (chAll || []).filter((w) => w.channel === "pedidosya"), pp = (chAll || []).filter((w) => w.channel === "payphone");
  const ppLast = pp.filter((w) => w.balance_at).sort((a, b) => b.balance_at.localeCompare(a.balance_at))[0];
  const pyPending = py.filter((w) => w.status !== "pagado").reduce((s, w) => s + Number(w.net), 0);
  const lastBy = {}; (lastApp || []).forEach((r) => { if (!lastBy[r.channel]) lastBy[r.channel] = r.placed_at; });
  const chans = [...new Set(["web", "whatsapp", "pedidosya", ...Object.keys(lastBy), ...rows.map((r) => r.ch), ...prev.map((r) => r.ch)])]; // también los del periodo comparado (un canal que vendió antes y hoy no)
  chans.forEach(chInfo);
  const M = V.metric === "kept" ? "kept" : "sold", mName = M === "kept" ? "Te queda" : "Vendido";

  const sold = sumBy(rows, (r) => r.sold), kept = sumBy(rows, (r) => r.kept), nOrd = nOf(rows);
  const pSold = sumBy(prev, (r) => r.sold), pKept = sumBy(prev, (r) => r.kept), pN = nOf(prev);
  const prevLbl = n === 1 ? `el ${fmtL(pf, { weekday: "long", day: "numeric", month: "short" })}` : rangeLabel(pf, pt);
  const tk = nOf(dR) ? sumBy(dR, (r) => r.sold) / nOf(dR) : 0, pTk = nOf(dP) ? sumBy(dP, (r) => r.sold) / nOf(dP) : 0;
  const dayOnly = (b, m) => b[m] - (b.ch.aliados?.[m] || 0); // una barra o fila sin lo de aliados
  const cmpOk = pN >= (n === 1 ? 1 : 5); // con muy pocos pedidos antes (p. ej. antes del relanzamiento) el % no dice nada

  // cubetas (y las mismas del periodo anterior, alineadas por posición)
  const keyOf = (r) => group === "hora" ? localHour(r.at) : group === "dia" ? r.day : group === "semana" ? mondayOf(r.day) : r.day.slice(0, 7);
  const keysFor = (f, t, rs) => {
    const ks = [];
    if (group === "hora") { const hs = rs.map(keyOf); const lo = Math.min(9, ...hs), hi = Math.max(21, ...hs); for (let h = lo; h <= hi; h++) ks.push(h); }
    else if (group === "dia") for (let d = f; d <= t; d = addD(d, 1)) ks.push(d);
    else if (group === "semana") for (let d = mondayOf(f); d <= t; d = addD(d, 7)) ks.push(d);
    else for (let d = monthStartOf(f); d <= t; d = addMonths(d, 1)) ks.push(d.slice(0, 7));
    return ks;
  };
  const bucket = (ks, rs) => {
    const B = ks.map((k) => ({ k, n: 0, sold: 0, kept: 0, pend: 0, ch: Object.fromEntries(chans.map((c) => [c, { n: 0, sold: 0, kept: 0 }])) }));
    const idx = new Map(ks.map((k, i) => [k, i]));
    for (const r of rs) { const b = B[idx.get(keyOf(r))]; if (!b) continue; const k1 = r.one ?? 1; b.n += k1; b.sold += r.sold; b.kept += r.kept; if (r.pending) b.pend++; const c = b.ch[r.ch]; c.n += k1; c.sold += r.sold; c.kept += r.kept; }
    return B;
  };
  const keys = keysFor(V.from, V.to, rows), B = bucket(keys, rows);
  const PB = group === "hora" ? bucket(keys, prev) : bucket(keysFor(pf, pt, prev), prev);
  const bLabel = (k, long) => group === "hora" ? (long ? `${hourTxt(k)} – ${hourTxt((k + 1) % 24)}` : `${((k + 11) % 12) + 1}${k < 12 ? "a" : "p"}`)
    : group === "dia" ? (long ? fmtL(k, { weekday: "long", day: "numeric", month: "short" }) : fmtL(k, { day: "numeric" }))
    : group === "semana" ? (long ? `${fmtL(k, { day: "numeric", month: "short" })} – ${fmtL(addD(k, 6), { day: "numeric", month: "short" })}` : fmtL(k, { day: "numeric", month: "short" }))
    : fmtL(k + "-01", long ? { month: "long", year: "numeric" } : { month: "short" });
  const bRange = (k) => group === "dia" ? [k, k] : group === "semana" ? [k, addD(k, 6)] : group === "mes" ? [k + "-01", monthEndOf(k + "-01")] : null;

  // por canal
  const byCh = chans.map((k) => { const r = rows.filter((x) => x.ch === k), p = prev.filter((x) => x.ch === k);
    return { k, n: nOf(r), sold: sumBy(r, (x) => x.sold), kept: sumBy(r, (x) => x.kept), disc: sumBy(r, (x) => x.disc), pend: r.filter((x) => x.pending).length, pSold: sumBy(p, (x) => x.sold),
      spark: B.map((b) => b.ch[k][M]) }; });

  // productos (los nombres de la app se pasan al nombre del menú cuando el producto es uno solo)
  const appName = {}, cnt = {};
  (pmap || []).forEach((m) => { (cnt[m.channel + "|" + m.app_name.toLowerCase()] ||= []).push(m); });
  Object.entries(cnt).forEach(([key, ms]) => { if (ms.length === 1 && Number(ms[0].factor) === 1 && ms[0].products?.name) appName[key] = ms[0].products.name; });
  const aggProds = (rs) => {
    const out = {};
    for (const r of rs) for (const i of r.items) {
      const nm = r.app ? (appName[r.ch + "|" + i.n.toLowerCase()] || i.n) : i.n; const key = nm.toLowerCase().trim();
      const p = (out[key] ||= { n: nm, q: 0, v: 0, ch: {} }); p.q += i.q; p.v += i.v; p.ch[r.ch] = (p.ch[r.ch] || 0) + i.q;
    }
    return out;
  };
  const prods = aggProds(rows);
  const allProds = Object.values(prods), prodTotal = allProds.reduce((s, p) => s + p.v, 0);
  const top = allProds.sort((a, b) => b.v - a.v).slice(0, 10), topMax = Math.max(0.01, ...top.map((p) => p.v));

  // lo destacado
  const byDay = {}; rows.forEach((r) => (byDay[r.day] = (byDay[r.day] || 0) + r[M]));
  const bestDay = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
  const byHour = {}; rows.forEach((r) => { const h = localHour(r.at); byHour[h] = (byHour[h] || 0) + (r.one ?? 1); });
  const peak = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0];
  const grow = cmpOk ? byCh.filter((c) => c.k !== "aliados" && c.pSold > 0 && c.sold > 0).map((c) => ({ ...c, g: c.sold / c.pSold - 1 })).sort((a, b) => b.g - a.g)[0] : null;
  const mainCh = [...byCh].sort((a, b) => b.sold - a.sold)[0];
  const insights = nOrd ? [
    n > 1 && bestDay ? ["📅", "Mejor día", cap(fmtL(bestDay[0], { weekday: "long", day: "numeric", month: "short" })), money(bestDay[1]) + " " + mName.toLowerCase()] : null,
    peak ? ["⏰", "Hora pico", `${hourTxt(+peak[0])} – ${hourTxt((+peak[0] + 1) % 24)}`, `${peak[1]} pedidos (${Math.round(peak[1] / nOrd * 100)} %)`] : null,
    top[0] ? ["⭐", "Producto estrella", esc(top[0].n), `${top[0].q} unidades · ${money(top[0].v)}`] : null,
    grow && grow.g > 0 ? ["🚀", "El que más crece", esc(CH[grow.k].n), `▲ ${Math.round(grow.g * 100)} % vs. el periodo anterior`]
      : mainCh?.sold ? ["🏆", "Canal principal", esc(CH[mainCh.k].n), `${Math.round(mainCh.sold / sold * 100)} % de lo vendido`] : null,
  ].filter(Boolean) : [];

  // conclusiones del periodo frente al anterior: 3 a 5 puntos, los de más impacto en dinero primero
  const concl = (() => {
    if (!(n >= 7 && cmpOk && nOrd)) return [];
    const pct = (a, b) => (b ? Math.round((a / b - 1) * 100) : null);
    const up = (t) => `<b style="color:var(--st-ok)">${t}</b>`, down = (t) => `<b style="color:var(--st-error)">${t}</b>`;
    const arrow = (d) => (d >= 0 ? up(`▲ ${Math.abs(d)} %`) : down(`▼ ${Math.abs(d)} %`));
    const out = [];
    const dS = pct(sold, pSold);
    out.push({ w: 1e9, ic: dS >= 0 ? "📈" : "📉", t: `Vendió <b>${money(sold)}</b> en ${nOrd} pedidos, ${arrow(dS)} frente a ${esc(prevLbl)} (${money(pSold)} en ${pN}).` });
    // canales que más subieron y bajaron
    const chMov = byCh.filter((c) => c.sold || c.pSold).map((c) => ({ ...c, d: c.sold - c.pSold }));
    const chUp = chMov.filter((c) => c.d >= 15 && (!c.pSold || c.d / c.pSold >= 0.1)).sort((a, b) => b.d - a.d)[0];
    const chDn = chMov.filter((c) => c.d <= -15 && c.pSold && -c.d / c.pSold >= 0.1).sort((a, b) => a.d - b.d)[0];
    if (chUp) out.push({ w: chUp.d, ic: "🚀", t: `<b>${esc(CH[chUp.k].n)}</b> creció ${up("+" + money(chUp.d))}${chUp.pSold ? ` (${arrow(pct(chUp.sold, chUp.pSold))})` : ""}: ${money(chUp.sold)} contra ${money(chUp.pSold)}.` });
    if (chDn) out.push({ w: -chDn.d, ic: "⚠️", t: `<b>${esc(CH[chDn.k].n)}</b> bajó ${down("−" + money(-chDn.d))} (${arrow(pct(chDn.sold, chDn.pSold))}): ${money(chDn.sold)} contra ${money(chDn.pSold)}.` });
    // productos que más subieron y bajaron (en dinero), y lo nuevo que se vendió bien
    const pp = aggProds(prev), keys = new Set([...Object.keys(prods), ...Object.keys(pp)]);
    const pm = [...keys].map((k) => ({ n: (prods[k] || pp[k]).n, q: prods[k]?.q || 0, v: prods[k]?.v || 0, pq: pp[k]?.q || 0, pv: pp[k]?.v || 0 })).map((x) => ({ ...x, d: x.v - x.pv }));
    const pNew = pm.filter((x) => !x.pq && x.q >= 3).sort((a, b) => b.v - a.v)[0];
    const pUp = pm.filter((x) => x.pq && x.d >= 10 && x.q - x.pq >= 2).sort((a, b) => b.d - a.d)[0];
    const pDn = pm.filter((x) => x.d <= -10 && x.pq - x.q >= 2).sort((a, b) => a.d - b.d)[0];
    if (pNew) out.push({ w: pNew.v, ic: "✨", t: `<b>${esc(pNew.n)}</b> se estrenó con ${pNew.q} unidades (${money(pNew.v)}).` });
    if (pUp) out.push({ w: pUp.d, ic: "⭐", t: `<b>${esc(pUp.n)}</b> subió de ${pUp.pq} a ${pUp.q} unidades (${up("+" + money(pUp.d))}).` });
    if (pDn) out.push({ w: -pDn.d, ic: "🔻", t: `<b>${esc(pDn.n)}</b> bajó de ${pDn.pq} a ${pDn.q} unidades (${down("−" + money(-pDn.d))}).` });
    // ticket y lo que queda de cada dólar
    const ptk = pTk, dT = tk && ptk ? pct(tk, ptk) : 0;
    if (Math.abs(dT) >= 10) out.push({ w: Math.abs(tk - ptk) * nOrd * 0.5, ic: "🧾", t: `El ticket promedio ${dT > 0 ? "subió" : "bajó"} a <b>${money(tk)}</b> (${arrow(dT)}; antes ${money(ptk)}).` });
    const kr = sold ? kept / sold : 0, pkr = pSold ? pKept / pSold : 0;
    if (Math.abs(kr - pkr) >= 0.02) out.push({ w: Math.abs(kr - pkr) * sold, ic: kr >= pkr ? "💰" : "💸", t: `De cada $1 vendido le quedaron <b>${Math.round(kr * 100)} ¢</b> (antes ${Math.round(pkr * 100)} ¢)${kr < pkr ? ", por más comisiones o envíos gratis" : ""}.` });
    // mejor día de la semana del periodo
    if (bestDay && n <= 14) out.push({ w: 1, ic: "📅", t: `Su mejor día fue el <b>${esc(fmtL(bestDay[0], { weekday: "long", day: "numeric" }))}</b> con ${money(bestDay[1])}.` });
    return out.sort((a, b) => b.w - a.w).slice(0, 5);
  })();

  // ¿cuándo te compran? (día de la semana × hora)
  const heat = n >= 7 && nOrd >= 10 ? (() => {
    // la madrugada (0–5 h) va al final, como continuación de la noche
    const hx = (r) => { const h = localHour(r.at); return h < 6 ? h + 24 : h; };
    const hs = rows.map(hx), lo = Math.min(10, ...hs), hi = Math.max(22, ...hs), H = [];
    for (let h = lo; h <= hi; h++) H.push(h % 24);
    const g = WD.map(() => H.map(() => ({ n: 0, v: 0 })));
    rows.forEach((r) => { const c = g[wdIdx(r.day)][hx(r) - lo]; c.n += r.one ?? 1; c.v += r.sold; });
    const mx = Math.max(1, ...g.flat().map((c) => c.n));
    const dayTot = g.map((row) => row.reduce((s, c) => s + c.n, 0)), bestWd = dayTot.indexOf(Math.max(...dayTot));
    return `<div class="panel" style="margin-top:14px">
      <h3 class="group-title" style="margin:0 0 4px">¿Cuándo le compran?</h3>
      <p class="muted small" style="margin:0 0 12px">Pedidos por día de la semana y hora, todos los canales. Más oscuro = más pedidos. El día más fuerte es el <b>${["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"][bestWd]}</b>.</p>
      <div class="vheat" style="grid-template-columns:38px repeat(${H.length},minmax(0,1fr)) 34px">
        <span></span>${H.map((h) => `<span class="vh-h">${h % 2 === 0 ? ((h + 11) % 12) + 1 + (h < 12 ? "a" : "p") : ""}</span>`).join("")}<span class="vh-h">Total</span>
        ${g.map((row, d) => `<span class="vh-d">${WD[d]}</span>${row.map((c, i) => `<span class="vh-c" style="background:${c.n ? `rgb(198 138 78 / ${(0.15 + 0.85 * c.n / mx).toFixed(2)})` : "var(--surface-2)"}${c.n / mx > 0.6 ? ";color:#fff" : ""}" title="${WD[d]} ${hourTxt(H[i])}: ${c.n} pedidos · ${money(c.v)}">${c.n || ""}</span>`).join("")}<span class="vh-t">${dayTot[d]}</span>`).join("")}
      </div></div>`;
  })() : "";

  // motorizados
  const riders = {}; rows.filter((r) => r.rider).forEach((r) => { riders[r.rider] ||= { n: 0, fees: 0 }; riders[r.rider].n++; riders[r.rider].fees += r.riderFee; });

  // avisos de las apps: hasta cuándo están cargadas y cuántos pedidos faltan confirmar con la factura
  const whenTxt = (t) => new Date(t).toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Guayaquil" }).replace(/\./g, "");
  const appCh = chans.filter((c) => !["web", "whatsapp", "vendedora", "aliados"].includes(c));
  const notes = appCh.map((c) => {
    const last = lastBy[c], pend = rows.filter((r) => r.ch === c && r.pending).length, parts = [];
    if (!last) parts.push("aún no tiene pedidos cargados");
    else if (localDay(last) < V.to) parts.push(`está cargado hasta el ${esc(whenTxt(last))}${V.to === today ? " (los pedidos de ayer se cargan cada mañana)" : ""}`);
    if (pend) parts.push(`<b>${pend}</b> pedido${pend > 1 ? "s" : ""} por confirmar con la factura del viernes`);
    return parts.length ? `<b>${esc(CH[c].n)}</b>: ${parts.join(" · ")}` : "";
  }).filter(Boolean);

  const dot = (c) => `<span class="vdot" style="background:${CH[c].c}"></span>`;
  // gráfico
  const maxB = Math.max(0.01, ...B.map((b) => b[M]), ...(cmpOk ? PB.map((b) => b[M]) : [0]));
  const step = niceStep(maxB), top_ = Math.ceil(maxB / step) * step, ticks = []; for (let v = step; v <= top_ + 0.001; v += step) ticks.push(v);
  const labelEvery = B.length > 16 ? Math.ceil(B.length / 10) : 1, showVals = B.length <= 14;
  const bestI = B.reduce((bi, b, i) => (b[M] > (B[bi]?.[M] ?? -1) ? i : bi), 0);
  const ratio = (v) => (v / top_).toFixed(4);
  const chart = `<div class="vchart-wrap">
    <div class="vgrid">${ticks.map((v) => `<span style="bottom:calc(${ratio(v)} * 100%)"><i>${m0(v)}</i></span>`).join("")}</div>
    <div class="vchart" role="img" aria-label="${esc(mName)} por ${gName}">
      ${B.map((b, i) => `<button type="button" class="vcol${i === bestI && b[M] > 0 ? " best" : ""}" data-i="${i}" aria-label="${esc(bLabel(b.k, true))}: ${money(b[M])}, ${b.n} pedidos">
        <span class="vval">${b[M] > 0 ? (showVals ? (i === bestI ? "★ " : "") + m0(b[M]) : i === bestI ? "★" : "") : ""}</span>
        <span class="vstack" style="height:calc((100% - 38px) * ${ratio(b[M])})">${chans.filter((c) => b.ch[c][M] > 0).map((c) => `<span style="flex-grow:${b.ch[c][M].toFixed(2)};background:${CH[c].c}"></span>`).join("")}</span>
        ${cmpOk && PB[i] && PB[i][M] > 0 ? `<span class="vprev" style="bottom:calc(20px + (100% - 38px) * ${ratio(PB[i][M])})"></span>` : ""}
        <span class="vlab">${i % labelEvery === 0 ? esc(bLabel(b.k)) : ""}</span></button>`).join("")}
    </div>
    <div class="vtip" id="vtip" hidden></div>
  </div>`;

  const kpi = (lbl, val, pill, before, sp, extra = "") => `<div class="vkpi"><div class="vkpi-top"><span class="muted small">${lbl}</span>${pill}</div><b>${val}</b>
    <span class="muted small">${extra}${extra && before ? " · " : ""}${before}</span>${sp}</div>`;
  const groupOpts = [["auto", "Automático"], ["hora", "Hora"], ["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"]];
  const hora = (t) => new Date(t).toLocaleTimeString("es-EC", { hour: "numeric", minute: "2-digit", timeZone: "America/Guayaquil" });
  const ordersList = [...rows].sort((a, b) => b.at.localeCompare(a.at));
  const ordersTbl = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Cuándo</th><th>Canal</th><th>Pedido</th><th>Productos</th><th>Vendido</th><th>Te queda</th></tr></thead><tbody>
    ${ordersList.map((r) => `<tr><td class="tabnum small" style="white-space:nowrap">${n > 1 ? fmtL(r.day, { day: "numeric", month: "short" }) + " · " : ""}${hora(r.at)}</td><td class="small" style="white-space:nowrap">${dot(r.ch)}${esc(CH[r.ch].n)}${r.pending ? `<br><span class="vtag">por confirmar</span>` : ""}</td><td class="small">${esc(r.code || "")}</td>
      <td class="small">${r.items.map((i) => `${i.q ? i.q + "× " : ""}${esc(i.n)}`).join(", ")}</td><td class="tabnum">${money(r.sold)}</td><td class="tabnum"><b>${money(r.kept)}</b></td></tr>`).join("") || `<tr><td colspan="6" class="muted">Sin pedidos.</td></tr>`}
    </tbody></table></div>`;
  const totalSpark = B.map((b) => b[M]);
  // promedio por día (sin contar hoy, que sigue abierto) / meta del día
  let avgCard = "";
  if (n > 1) {
    const done = dR.filter((r) => r.day < today), days = V.to === today ? n - 1 : n;
    if (days > 0) {
      const avg = sumBy(done, (r) => r[M]) / days, pAvg = sumBy(dP, (r) => r[M]) / nDays(pf, pt);
      const dayVals = B.length && group === "dia" ? B.filter((b) => b.k < today).map((b) => dayOnly(b, M)) : [];
      avgCard = `<div class="vkpi vkpi-avg"><div class="vkpi-top"><span class="muted small">Promedio por día</span>${pctPill(avg, pAvg, cmpOk)}</div><b>${money(avg)}</b>
        <span class="muted small">${(nOf(done) / days).toFixed(1)} pedidos al día${cmpOk ? ` · antes ${money(pAvg)}` : ""}${V.to === today ? " · sin contar hoy" : ""}${sinAl}</span>${spark(dayVals, "#3E7A34")}</div>`;
    }
  } else if (base) {
    // solo cuenta los días desde la primera venta (antes del relanzamiento no había ventas)
    const first = base.reduce((m, r) => (r.day < m ? r.day : m), addD(V.from, -1)), days = nDays(first, addD(V.from, -1));
    const wd = wdIdx(V.from); let wdN = 0; for (let d = first; d < V.from; d = addD(d, 1)) if (wdIdx(d) === wd) wdN++;
    const avg = base.length ? sumBy(base, (r) => r[M]) / days : 0, wdAvg = wdN ? sumBy(base.filter((r) => wdIdx(r.day) === wd), (r) => r[M]) / wdN : 0;
    const cur = sumBy(dR, (r) => r[M]), pc = avg ? cur / avg : 0, isToday = V.from === today;
    const wdName = ["los lunes", "los martes", "los miércoles", "los jueves", "los viernes", "los sábados", "los domingos"][wd];
    const msg = !avg ? "Aún no hay suficientes días para calcular su promedio."
      : cur >= avg ? `🎉 ${isToday ? "¡Ya superó" : "Superó"} su promedio por <strong>${money(cur - avg)}</strong>`
      : isToday ? `Le faltan <strong>${money(avg - cur)}</strong> para llegar a su promedio` : `Llegó al ${Math.round(pc * 100)} % de su promedio`;
    avgCard = `<div class="vkpi vkpi-avg vgoal"><div class="vkpi-top"><span class="muted small">${isToday ? "Meta de hoy" : "Frente a su promedio"} · promedio diario de ${days < 28 ? `los últimos ${days} días` : "las 4 semanas anteriores"}${als.length ? " · sin aliados" : ""}</span><span class="vpill ${cur >= avg && avg ? "up" : ""}">${avg ? Math.round(pc * 100) : 0} %</span></div>
      <div class="vgoal-row"><b>${money(cur)}</b><span class="muted">de ${money(avg)}</span></div>
      <div class="vgoal-bar"><span style="width:${Math.min(100, pc * 100).toFixed(1)}%"></span>${wdAvg > 0 && avg ? `<i style="left:${Math.min(100, wdAvg / avg * 100).toFixed(1)}%" title="Promedio de ${wdName}: ${money(wdAvg)}"></i>` : ""}</div>
      <span class="small">${msg}${wdAvg > 0 ? ` <span class="muted">· ${wdName} suele vender ${money(wdAvg)}</span>` : ""}</span></div>`;
  }

  $("#view").innerHTML = `<div id="vroot">
    <div class="panel vhead">
      <div class="vhead-row">
        <h2 class="display" style="font-size:30px;margin:0">Ventas</h2>
        <div class="vseg" role="group" aria-label="Qué mostrar">
          <button type="button" data-metric="sold" aria-pressed="${M === "sold"}">Vendido</button>
          <button type="button" data-metric="kept" aria-pressed="${M === "kept"}">Te queda</button>
        </div>
      </div>
      <div class="ctabs vpresets">${PRESETS.map(([k, l]) => `<button type="button" class="chip-btn" data-preset="${k}" aria-pressed="${V.preset === k}">${l}</button>`).join("")}</div>
      <div class="vrange">
        <div><label class="f" for="vFrom" style="margin-top:0">Desde</label><input class="in" type="date" id="vFrom" value="${V.from}" max="${today}"></div>
        <div><label class="f" for="vTo" style="margin-top:0">Hasta</label><input class="in" type="date" id="vTo" value="${V.to}" max="${today}"></div>
        <div class="vgroup"><label class="f" for="vGroup" style="margin-top:0">Agrupar por</label><select class="in" id="vGroup">${groupOpts.map(([k, l]) => `<option value="${k}" ${V.group === k ? "selected" : ""}>${l}${k === "auto" && V.group === "auto" ? ` (${gName})` : ""}</option>`).join("")}</select></div>
      </div>
      <div class="vnav">
        <button class="btn small ghost" type="button" id="vPrev" aria-label="Periodo anterior">‹</button>
        <div><b>${esc(cap(rangeLabel(V.from, V.to)))}</b><span class="muted small">${cmpOk ? `comparado con ${esc(prevLbl)}` : `sin pedidos suficientes en ${esc(prevLbl)} para comparar`}</span></div>
        <button class="btn small ghost" type="button" id="vNext" aria-label="Periodo siguiente" ${V.to >= today ? "disabled" : ""}>›</button>
      </div>
      <div class="vkpis">
        ${kpi("Vendido", money(sold), pctPill(sold, pSold, cmpOk), cmpOk ? `antes ${money(pSold)}` : "", alSplit(sold, sumBy(als, (r) => r.sold)) + (M === "sold" ? spark(totalSpark, "#C68A4E") : ""))}
        ${kpi("Te queda", money(kept), pctPill(kept, pKept, cmpOk), cmpOk ? `antes ${money(pKept)}` : "", M === "kept" ? spark(totalSpark, "#C68A4E") : "", sold ? `${Math.round(kept / sold * 100)} % de lo vendido` : "")}
        ${kpi("Pedidos", String(nOrd), pctPill(nOrd, pN, cmpOk), cmpOk ? `antes ${pN}` : "", spark(B.map((b) => b.n), "#1C1714"))}
        ${kpi("Ticket promedio", tk ? money(tk) : "—", tk && pTk ? pctPill(tk, pTk, cmpOk) : "", ((cmpOk && pTk ? `antes ${money(pTk)}` : "") + sinAl).replace(/^ · /, ""), spark(B.filter((b) => b.n > (b.ch.aliados?.n || 0)).map((b) => dayOnly(b, "sold") / (b.n - (b.ch.aliados?.n || 0))), "#5C5049"))}
        ${avgCard}
      </div>
      ${notes.length ? `<p class="vnote">${notes.join("<br>")}</p>` : ""}
      ${concl.length ? `<div class="vconcl"><b class="vconcl-t">📝 Conclusiones${isWeekRange(V.from, V.to) ? " de la semana" : isMonthRange(V.from, V.to) ? " del mes" : ""}</b><ul>${concl.map((c) => `<li><span aria-hidden="true">${c.ic}</span><span>${c.t}</span></li>`).join("")}</ul></div>` : ""}
      ${insights.length ? `<div class="vins">${insights.map(([ic, t, v, s]) => `<div><span class="vins-ic" aria-hidden="true">${ic}</span><span class="muted small">${t}</span><b>${v}</b><span class="small">${s}</span></div>`).join("")}</div>` : ""}
      <div>
        <div class="vlegend small">${chans.map((c) => `<span>${dot(c)}${esc(CH[c].n)}</span>`).join("")}${cmpOk ? `<span><span class="vprev-key"></span>${n === 1 ? "mismo día semana pasada" : "periodo anterior"}</span>` : ""}<span class="muted">${mName} por ${gName}</span></div>
        ${chart}
      </div>
    </div>

    <div class="panel" style="margin-top:14px">
      <h3 class="group-title" style="margin:0 0 12px">Por canal</h3>
      <div class="vchs">
        <div class="vch vch-donut">${donut(byCh.map((c) => ({ v: c.sold, c: CH[c.k].c })), m0(sold), "vendido")}
          <div class="small">${byCh.filter((c) => c.sold > 0).map((c) => `<div>${dot(c.k)}${esc(CH[c.k].n)} <b>${Math.round(c.sold / (sold || 1) * 100)} %</b></div>`).join("") || `<span class="muted">Sin ventas</span>`}</div></div>
        ${byCh.map((c) => `<div class="vch" style="--c:${CH[c.k].c}">
          <div class="vch-top"><span>${dot(c.k)}<b>${esc(CH[c.k].n)}</b></span>${pctPill(c.sold, c.pSold, cmpOk)}</div>
          <b class="vch-big">${money(c.sold)}</b>
          <span class="muted small">${c.n} pedido${c.n === 1 ? "" : "s"} · ticket ${c.n ? money(c.sold / c.n) : "—"}${c.disc > 0.004 ? ` · descuentos −${money(c.disc)}` : ""}</span>
          <div class="vkeep" title="De ${money(c.sold)} vendidos le quedan ${money(c.kept)}"><span style="width:${c.sold ? (c.kept / c.sold * 100).toFixed(1) : 0}%"></span></div>
          <span class="small">Te queda <b>${money(c.kept)}</b>${c.sold - c.kept > 0.004 ? ` <span class="muted">· comisiones y envíos −${money(c.sold - c.kept)}</span>` : ""}</span>
          ${c.pend ? `<span class="vtag">${c.pend} por confirmar</span>` : ""}
          ${spark(c.spark, CH[c.k].c)}
        </div>`).join("")}
      </div>
      <details class="vhow"><summary class="small">¿Cómo se calcula?</summary>
        <p class="muted small">Se cuenta por el día en que se hizo el pedido; si tiene anticipo, cada pago suma el día en que entra el dinero (el saldo, cuando se marca cobrado en Cocina) y el pedido se cuenta una sola vez. Web y WhatsApp: pedidos pagados, sin cancelados. Apps: pedidos no cancelados. <b>Vendido</b> = productos con sus descuentos (en apps, precio de lista menos los descuentos que paga usted; los que pone la app no cuentan). <b>Te queda</b> = vendido menos la comisión de la app con IVA, la tarifa de Payphone (5,75 % aprox. en tarjeta) y el envío gratis que puso usted. Todavía no resta el costo de los productos ni el empaque. Los pedidos de apps salen <b>por confirmar</b> hasta que la tarea del viernes los cuadra con la factura. Los pedidos de <b>aliados</b> (al por mayor, sin IVA) suman en todo el dinero, pero no en el ticket promedio, el promedio por día ni la meta del día.</p></details>
      ${pyPending > 0.004 || (ppLast && Number(ppLast.balance_end) > 0.004) ? `<div class="vmoney">💰 Dinero por llegar: ${pyPending > 0.004 ? `<b>${money(pyPending)}</b> de PedidosYa por depositar` : ""}${pyPending > 0.004 && ppLast && Number(ppLast.balance_end) > 0.004 ? " · " : ""}${ppLast && Number(ppLast.balance_end) > 0.004 ? `<b>${money(Number(ppLast.balance_end))}</b> en Payphone sin retirar` : ""}</div>` : ""}
    </div>

    ${heat}

    ${group !== "hora" ? `<div class="panel" style="margin-top:14px">
      <h3 class="group-title" style="margin:0 0 4px">${mName} por ${gName}</h3>
      <p class="muted small" style="margin:0 0 10px">Toque una fila para ver ese ${gName}.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${cap(gName)}</th><th>Pedidos</th>${chans.map((c) => `<th style="white-space:nowrap">${dot(c)}${esc(CH[c].n)}</th>`).join("")}<th>Total</th><th>Ticket</th></tr></thead><tbody>
      ${[...B].map((b, i) => ({ b, p: PB[i] })).reverse().filter(({ b }) => b.n || b.sold || group !== "dia").map(({ b }) => `<tr data-drill="${bRange(b.k).join("|")}" style="cursor:pointer${(group === "dia" && b.k === today) || (group === "semana" && b.k === mondayOf(today)) || (group === "mes" && b.k === today.slice(0, 7)) ? ";background:var(--crema)" : ""}">
        <td style="text-transform:capitalize;white-space:nowrap">${esc(bLabel(b.k, true))}${b.pend ? ` <span class="vtag" title="${b.pend} pedidos de apps por confirmar">•</span>` : ""}</td><td class="tabnum">${b.n}</td>
        ${chans.map((c) => `<td class="tabnum">${b.ch[c].n || b.ch[c].sold ? money(b.ch[c][M]) + ` <span class="muted small">· ${b.ch[c].n}</span>` : `<span class="muted">—</span>`}</td>`).join("")}
        <td class="tabnum"><b>${money(b[M])}</b></td><td class="tabnum">${b.n > (b.ch.aliados?.n || 0) ? money(dayOnly(b, "sold") / (b.n - (b.ch.aliados?.n || 0))) : "—"}</td></tr>`).join("") || `<tr><td colspan="${chans.length + 4}" class="muted">Sin ventas en este periodo.</td></tr>`}
      </tbody></table></div>
      ${group === "dia" && B.some((b) => !b.n) ? `<p class="muted small" style="margin:8px 0 0">Los días sin pedidos no salen en la tabla (sí en el gráfico).</p>` : ""}
    </div>` : ""}

    <div class="cards" style="margin-top:14px">
      <div class="panel"><h3 class="group-title" style="margin-top:0">Productos más vendidos</h3>
        <div class="vprods">${top.map((p, i) => `<div class="vprod">
          <span class="vprod-n"><b>${i + 1}.</b> ${esc(p.n)}</span><span class="tabnum small"><b>${money(p.v)}</b> · ${p.q} u.</span>
          <div class="vprod-bar"><span style="width:${(p.v / topMax * 100).toFixed(1)}%"></span></div>
          <span class="muted small">${Math.round(p.v / (prodTotal || 1) * 100)} % de la venta · ${Object.entries(p.ch).map(([c, q]) => `${dot(c)}${q}`).join(" &nbsp;")}</span>
        </div>`).join("") || `<p class="muted">Sin ventas en este periodo.</p>`}</div>
        <p class="muted small" style="margin:10px 0 0">En apps se usa el precio de lista. Un combo cuenta como un producto.</p></div>
      <div class="panel"><h3 class="group-title" style="margin-top:0">Pago a motorizados</h3>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Motorizado</th><th>Entregas</th><th>Envíos a pagar</th></tr></thead><tbody>
        ${Object.entries(riders).map(([nm, r]) => `<tr><td>${esc(nm)}</td><td class="tabnum">${r.n}</td><td class="tabnum">${money(r.fees)}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">Sin entregas con motorizado en este periodo.</td></tr>`}
        </tbody></table></div></div>
    </div>

    <div class="panel" style="margin-top:14px">
      ${n <= 1 ? `<h3 class="group-title" style="margin:0 0 10px">Pedidos del día (${nOrd})</h3>${ordersTbl}` : `<details><summary class="group-title" style="cursor:pointer;margin:0">Ver los ${nOrd} pedidos</summary><div style="margin-top:10px">${ordersTbl}</div></details>`}
    </div>
    ${pyPanel(py, V.from, addD(V.to, 1))}
    ${ppPanel(pp, ppLast)}
  </div>`;

  const go = (patch) => { Object.assign(S.v, patch); ventas(); };
  $$("[data-metric]").forEach((b) => (b.onclick = () => go({ metric: b.dataset.metric })));
  $$("[data-preset]").forEach((b) => (b.onclick = () => go({ preset: b.dataset.preset, group: "auto" })));
  $("#vFrom").onchange = (e) => e.target.value && go({ preset: "custom", from: e.target.value, to: e.target.value > V.to ? e.target.value : V.to });
  $("#vTo").onchange = (e) => e.target.value && go({ preset: "custom", to: e.target.value, from: e.target.value < V.from ? e.target.value : V.from });
  $("#vGroup").onchange = (e) => go({ group: e.target.value });
  const shift = (k) => {
    let f, t;
    if (isMonthRange(V.from, V.to)) { f = addMonths(V.from, k); t = monthEndOf(f); }
    else if (isWeekRange(V.from, V.to)) { f = addD(V.from, 7 * k); t = addD(f, 6); }
    else { const len = nDays(V.from, V.to); f = addD(V.from, k * len); t = addD(V.to, k * len); }
    if (f > today) return;
    const p = f === today && t >= today ? "hoy" : f === addD(today, -1) && t === f ? "ayer" : f === monthStartOf(today) && t >= today ? "mes" : f === mondayOf(today) && t >= today ? "semana" : "custom";
    go({ preset: p, from: f, to: t > today ? today : t });
  };
  $("#vPrev").onclick = () => shift(-1);
  $("#vNext").onclick = () => shift(1);
  const drill = (f, t) => { go({ preset: "custom", from: f, to: t > today ? today : t, group: "auto" }); window.scrollTo({ top: 0, behavior: "smooth" }); };
  $$("tr[data-drill]").forEach((el) => (el.onclick = () => { const [f, t] = el.dataset.drill.split("|"); drill(f, t); }));
  // tooltip del gráfico: con mouse se ve al pasar y el clic abre el detalle; en el celular el toque muestra el detalle con un botón
  const tip = $("#vtip"), wrap = $(".vchart-wrap"), hover = matchMedia("(hover: hover)").matches;
  let tipI = -1;
  const showTip = (i, el) => {
    const b = B[i], p = PB[i], r = bRange(b.k);
    tip.innerHTML = `<b style="text-transform:capitalize">${esc(bLabel(b.k, true))}</b>
      <div class="vtip-big">${money(b[M])} <span class="muted small">${mName.toLowerCase()} · ${b.n} pedido${b.n === 1 ? "" : "s"}</span></div>
      ${chans.filter((c) => b.ch[c].n || b.ch[c].sold).map((c) => `<div class="vtip-row">${dot(c)}${esc(CH[c].n)}<span>${money(b.ch[c][M])} · ${b.ch[c].n}</span></div>`).join("")}
      ${cmpOk && p ? `<div class="vtip-row muted"><span class="vprev-key"></span>Antes<span>${money(p[M])} · ${p.n}</span></div>` : ""}
      ${b.pend ? `<div class="small" style="margin-top:4px">${b.pend} de apps por confirmar</div>` : ""}
      ${r && !hover ? `<button class="btn small primary block" type="button" id="vtipGo" style="margin-top:8px">Ver detalle →</button>` : ""}`;
    tip.hidden = false;
    const wr = wrap.getBoundingClientRect(), cr = el.getBoundingClientRect(), tw = tip.offsetWidth;
    // al lado de la barra (a la derecha, o a la izquierda si no cabe) para no taparla
    let x = cr.right - wr.left + 8; if (x + tw > wr.width) x = cr.left - wr.left - tw - 8; if (x < 0) x = Math.max(0, Math.min(cr.left - wr.left + cr.width / 2 - tw / 2, wr.width - tw));
    tip.style.left = x + "px"; tip.style.top = "0px"; tipI = i;
    $$(".vcol").forEach((c) => c.classList.toggle("on", c === el));
    const go2 = $("#vtipGo"); if (go2) go2.onclick = () => drill(r[0], r[1]);
  };
  const hideTip = () => { tip.hidden = true; tipI = -1; $$(".vcol").forEach((c) => c.classList.remove("on")); };
  $$(".vcol").forEach((el) => {
    const i = +el.dataset.i;
    if (hover) { el.onmouseenter = () => showTip(i, el); el.onfocus = () => showTip(i, el); }
    el.onclick = () => { const r = bRange(B[i].k); if (hover && r) return drill(r[0], r[1]); if (tipI === i) return hideTip(); showTip(i, el); };
  });
  if (hover) wrap.onmouseleave = hideTip;
  bindPyForm();
}

// PedidosYa: tabla de semanas liquidadas (de lunes a domingo; el estado de cuenta llega el jueves)
const dShort = (d) => d ? new Date(d + "T12:00:00Z").toLocaleDateString("es-EC", { day: "numeric", month: "short", timeZone: "UTC" }).replace(".", "") : "—";
const m2 = (v) => v == null ? "—" : money(Number(v));
// Payphone: cobros con tarjeta de la web. El dinero queda en la billetera de Payphone hasta que Boris lo retira al banco.
function ppPanel(pp, last) {
  const when = last?.balance_at ? new Date(last.balance_at).toLocaleString("es-EC", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Guayaquil" }) : "";
  return `<div class="panel" style="margin-top:14px">
    <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;justify-content:space-between">
      <h3 class="group-title" style="margin:0">Payphone · cobros con tarjeta por semana</h3>
      ${last ? `<span class="muted small">Saldo en Payphone sin retirar: <b>${money(Number(last.balance_end))}</b>${when ? ` · consultado ${esc(when)}` : ""}</span>` : ""}
    </div>
    <p class="muted small" style="margin:6px 0 10px">Lo cobrado con tarjeta queda en tu billetera de Payphone hasta que lo retiras a Pichincha (Payphone Business → Saldo → Retiro; hoy sin comisión). Claude lo revisa cada viernes y lo cuadra con los pedidos con tarjeta de la web.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Semana</th><th>Cobros</th><th>Cobrado</th><th>Tarifa</th><th>Anulaciones</th><th>Acreditado</th><th>Retirado</th><th>Saldo al cierre</th></tr></thead><tbody>
    ${pp.map((w) => `<tr title="${esc([w.notes, w.web_check != null ? `Pedidos con tarjeta en la web: ${money(Number(w.web_check))}` : "", w.source].filter(Boolean).join(" · "))}">
      <td>${dShort(w.period_from)} – ${dShort(w.period_to)}${w.web_check != null && w.gross != null && Math.abs(Number(w.web_check) - Number(w.gross)) > 0.05 ? ` <span class="st st-pendiente_pago">No cuadra con la web</span>` : ""}</td>
      <td class="tabnum">${w.orders ?? "—"}</td>
      <td class="tabnum">${m2(w.gross)}</td>
      <td class="tabnum">${w.commission == null ? "—" : "−" + money(Number(w.commission))}</td>
      <td class="tabnum">${Number(w.other_charges) ? "−" + money(Number(w.other_charges)) : "—"}</td>
      <td class="tabnum"><b>${money(Number(w.net))}</b></td>
      <td class="tabnum">${Number(w.withdrawn) ? money(Number(w.withdrawn)) : "—"}</td>
      <td class="tabnum">${m2(w.balance_end)}</td></tr>`).join("") || `<tr><td colspan="8" class="muted">Aún no hay semanas registradas.</td></tr>`}
    </tbody></table></div>
  </div>`;
}
function pyPanel(py, monthStart, monthEnd) {
  const total = py.reduce((s, w) => s + Number(w.net), 0);
  const inMonth = (w) => (w.settled_on || w.period_to) >= monthStart && (w.settled_on || w.period_to) < monthEnd;
  return `<div class="panel" style="margin-top:14px">
    <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;justify-content:space-between">
      <h3 class="group-title" style="margin:0">PedidosYa · liquidaciones semanales</h3>
      <span class="muted small">Total liquidado desde el inicio: <b>${money(total)}</b> · ya depositado: <b>${money(py.filter((w) => w.status === "pagado").reduce((s, w) => s + Number(w.net), 0))}</b></span>
    </div>
    <p class="muted small" style="margin:6px 0 10px">Semana de lunes a domingo. PedidosYa manda el estado de cuenta el jueves y Claude lo registra aquí cada viernes con el detalle del Partner Portal. Cuenta en el mes en que se liquida; «Pago» dice si ya llegó a tu cuenta. Resaltadas: las de este mes.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Semana</th><th>Pedidos</th><th>Precio de lista</th><th>Tus descuentos</th><th>Comisión + IVA</th><th>Otros cargos</th><th>A recibir</th><th>Pago</th></tr></thead><tbody>
    ${py.map((w) => `<tr${inMonth(w) ? ' style="background:var(--crema)"' : ""} title="${esc([w.notes, w.net_sales != null ? `Ventas netas ${money(Number(w.net_sales))}` : "", w.extra_income != null ? `Ingresos adicionales ${money(Number(w.extra_income))}` : "", w.app_discounts_paid != null ? `Descuentos de PedidosYa a cobrar ${money(Number(w.app_discounts_paid))}` : "", w.app_discounts != null ? `Descuentos que puso PedidosYa: ${money(Number(w.app_discounts))}` : "", w.bank, w.source].filter(Boolean).join(" · "))}">
      <td>${dShort(w.period_from)} – ${dShort(w.period_to)}</td>
      <td class="tabnum">${w.orders ?? "—"}</td>
      <td class="tabnum">${m2(w.gross)}</td>
      <td class="tabnum">${w.discounts == null ? "—" : "−" + money(Number(w.discounts))}</td>
      <td class="tabnum">${w.commission == null ? "—" : "−" + money(Number(w.commission) + Number(w.commission_tax || 0))}</td>
      <td class="tabnum">${Number(w.other_charges) ? "−" + money(Number(w.other_charges)) : "—"}</td>
      <td class="tabnum"><b>${money(Number(w.net))}</b></td>
      <td class="small">${w.status === "pagado" ? `<span class="st st-entregado">Pagado</span>${w.paid_on ? " " + dShort(w.paid_on) : ""}` : `<span class="st st-pendiente_pago">Por depositar</span>`}<br><span class="muted">Liquidado ${dShort(w.settled_on)}${w.invoice_no ? ` · fact. ${esc(w.invoice_no)}` : ""}</span></td></tr>`).join("") || `<tr><td colspan="8" class="muted">Aún no hay liquidaciones registradas.</td></tr>`}
    </tbody></table></div>
    <details style="margin-top:10px"><summary class="small" style="cursor:pointer">Registrar una semana a mano</summary>
      <form id="pyForm" class="form-grid" novalidate style="margin-top:8px">
        <div><label class="f" for="pyFrom">Lunes de la semana</label><input class="in" id="pyFrom" type="date" required></div>
        <div><label class="f" for="pyNet">Depositado ($)</label><input class="in" id="pyNet" inputmode="decimal" required></div>
        <div><label class="f" for="pyOrders">Pedidos</label><input class="in" id="pyOrders" inputmode="numeric"></div>
        <div><label class="f" for="pyGross">Precio de lista ($)</label><input class="in" id="pyGross" inputmode="decimal"></div>
        <div><label class="f" for="pyDisc">Tus descuentos ($)</label><input class="in" id="pyDisc" inputmode="decimal"></div>
        <div><label class="f" for="pyCom">Comisión ($)</label><input class="in" id="pyCom" inputmode="decimal"></div>
        <div><label class="f" for="pyTax">IVA de la comisión ($)</label><input class="in" id="pyTax" inputmode="decimal"></div>
        <div><label class="f" for="pySettled">Fecha del estado de cuenta</label><input class="in" id="pySettled" type="date"></div>
        <div style="align-self:end;padding-top:14px"><button class="btn primary block">Guardar semana</button></div>
      </form>
      <p class="muted small">Si la semana ya existe, se reemplaza con estos datos.</p>
    </details>
  </div>`;
}
function bindPyForm() {
  const f = $("#pyForm"); if (!f) return;
  const num = (id) => { const v = $(id).value.trim().replace(",", "."); return v === "" ? null : Number(v); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const from = $("#pyFrom").value, net = num("#pyNet");
    if (!from || net == null || isNaN(net)) return toast("Pon el lunes de la semana y lo depositado.");
    const mon = new Date(from + "T12:00:00Z"); if (mon.getUTCDay() !== 1) return toast("La semana empieza en lunes. Elige el lunes.");
    const to = new Date(mon.getTime() + 6 * 86400000).toISOString().slice(0, 10);
    const row = { channel: "pedidosya", period_from: from, period_to: to, net, orders: num("#pyOrders"), gross: num("#pyGross"), discounts: num("#pyDisc") ?? 0,
      commission: num("#pyCom"), commission_tax: num("#pyTax"), settled_on: $("#pySettled").value || null, source: "Registrada a mano en Master", updated_at: new Date().toISOString() };
    const { error } = await sb.from("channel_settlements").upsert(row, { onConflict: "channel,period_from" });
    if (error) return rpcErr(error);
    toast("Semana guardada"); ventas();
  };
}

// ---------- motorizados ----------
async function motorizados() {
  const [{ data: riders }, { data: counts }] = await Promise.all([
    sb.from("riders").select("*").order("archived_at", { nullsFirst: true }).order("full_name"),
    sb.from("orders").select("rider_id").not("rider_id", "is", null),
  ]);
  const n = {}; (counts || []).forEach((o) => (n[o.rider_id] = (n[o.rider_id] || 0) + 1));
  $("#view").innerHTML = `<div class="panel">
    <h2 class="display" style="font-size:30px">Motorizados</h2>
    <p class="muted small">Archivar quita el acceso al panel y lo oculta de cocina, pero el historial conserva quién entregó cada pedido. Solo se eliminan del todo los que nunca hicieron una entrega.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nombre</th><th>Contacto</th><th>Pedidos</th><th>Estado</th><th></th></tr></thead><tbody>
    ${(riders || []).map((r) => `<tr>
      <td><b>${esc(r.full_name)}</b><br><span class="muted small">${esc(r.plate || "")}</span></td>
      <td class="small">${esc(r.phone)}<br>${esc(r.email || "")}</td>
      <td class="tabnum">${n[r.id] || 0}</td>
      <td>${r.archived_at ? `<span class="st st-cancelado">Archivado</span><br><span class="muted small">${fmtDate(r.archived_at)}</span>` : r.active ? `<span class="st st-entregado">Activo</span>` : `<span class="st">Inactivo</span>`}</td>
      <td>${r.archived_at
        ? `<button class="btn small ghost" data-unarchive="${r.id}">Reactivar</button>`
        : `<div style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn small ghost" data-toggle-active="${r.id}" data-on="${r.active ? 1 : 0}">${r.active ? "Pausar" : "Activar"}</button><button class="btn small ghost" data-del="${r.id}" data-orders="${n[r.id] || 0}">${n[r.id] ? "Archivar" : "Eliminar"}</button></div>`}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">No hay motorizados.</td></tr>`}
    </tbody></table></div>
    <h3 class="group-title">Agregar motorizado</h3>
    <form id="riderForm" class="form-grid" novalidate>
      <div><label class="f" for="rfName">Nombre</label><input class="in" id="rfName" required></div>
      <div><label class="f" for="rfPhone">WhatsApp</label><input class="in" id="rfPhone" type="tel" required></div>
      <div><label class="f" for="rfPlate">Placa</label><input class="in" id="rfPlate"></div>
      <div><label class="f" for="rfEmail">Correo para entrar</label><input class="in" id="rfEmail" type="email" required></div>
      <div style="align-self:end;padding-top:14px"><button class="btn primary block">Agregar</button></div>
    </form>
    <p class="muted small">El motorizado entra en <b>thebakeryside.com/moto</b> con ese correo. La primera vez pide un enlace y luego crea su contraseña.</p></div>`;
  $("#riderForm").onsubmit = async (e) => {
    e.preventDefault();
    const row = { full_name: $("#rfName").value.trim(), phone: $("#rfPhone").value.trim(), plate: $("#rfPlate").value.trim() || null, email: $("#rfEmail").value.trim().toLowerCase() };
    if (!row.full_name || !row.phone || !/^\S+@\S+\.\S+$/.test(row.email)) return toast("Completa nombre, WhatsApp y un correo válido.");
    const { error } = await sb.from("riders").insert(row);
    if (error) return toast(/duplicate|unique/i.test(error.message) ? "Ese correo ya está registrado como motorizado." : error.message);
    toast("Motorizado agregado"); motorizados();
  };
  $$("[data-toggle-active]").forEach((b) => (b.onclick = async () => {
    const { error } = await sb.from("riders").update({ active: b.dataset.on !== "1" }).eq("id", Number(b.dataset.toggleActive));
    if (error) return rpcErr(error);
    toast(b.dataset.on === "1" ? "Motorizado pausado" : "Motorizado activo"); motorizados();
  }));
  $$("[data-del]").forEach((b) => (b.onclick = () => {
    const has = Number(b.dataset.orders) > 0;
    confirmRow(b, has ? "Se archivará: no podrá entrar ni recibir pedidos. Su historial se conserva." : "Se eliminará del todo. No tiene entregas registradas.", async () => {
      const { data, error } = await sb.rpc("master_delete_rider", { p_rider: Number(b.dataset.del) });
      if (error) return rpcErr(error);
      toast(data === "eliminado" ? "Motorizado eliminado" : "Motorizado archivado"); motorizados();
    });
  }));
  $$("[data-unarchive]").forEach((b) => (b.onclick = async () => {
    const { error } = await sb.from("riders").update({ archived_at: null, active: true }).eq("id", Number(b.dataset.unarchive));
    if (error) return rpcErr(error);
    toast("Motorizado reactivado"); motorizados();
  }));
}

// ---------- accesos ----------
async function accesos() {
  const { data, error } = await sb.rpc("master_list_admins");
  if (error) return ($("#view").innerHTML = `<p class="err">${esc(error.message)}</p>`);
  $("#view").innerHTML = `<div class="panel">
    <h2 class="display" style="font-size:30px">Accesos a cocina</h2>
    <p class="muted small">Quien esté en esta lista puede entrar a <b>/cocina</b> con su correo: ver pedidos, confirmar pagos, asignar motorizados y editar el menú. Solo tú puedes dar o quitar este acceso.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Correo</th><th>Estado</th><th></th></tr></thead><tbody>
    ${data.map((a) => `<tr><td>${esc(a.email)}</td><td>${a.is_master ? `<span class="st st-confirmado">Master</span>` : a.registered ? "Ya entró" : "Aún no entra"}</td>
      <td>${a.is_master ? "" : `<button class="btn small ghost" data-rm="${esc(a.email)}">Quitar acceso</button>`}</td></tr>`).join("")}
    </tbody></table></div>
    <form id="addForm" class="reflink" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap" novalidate>
      <input class="in" id="newAdmin" type="email" placeholder="correo@ejemplo.com" aria-label="Correo para dar acceso a cocina" style="flex:1;min-width:220px">
      <button class="btn primary">Dar acceso</button>
    </form></div>`;
  $("#addForm").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#newAdmin").value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Escribe un correo válido.");
    const { error } = await sb.rpc("master_add_admin", { p_email: email });
    if (error) return rpcErr(error);
    toast("Acceso dado. Ya puede entrar en /cocina con ese correo."); accesos();
  };
  $$("[data-rm]").forEach((b) => (b.onclick = () => confirmRow(b, `${esc(b.dataset.rm)} ya no podrá entrar a cocina.`, async () => {
    const { error } = await sb.rpc("master_remove_admin", { p_email: b.dataset.rm });
    if (error) return rpcErr(error);
    toast("Acceso quitado"); accesos();
  })));
}

// ---------- fotos livianas ----------
// Las fotos se guardan en WebP de máximo 1200 px: se ven igual en la tienda y pesan ~10 veces menos.
const STORE_PUB = sb.storage.from("productos").getPublicUrl("").data.publicUrl.replace(/\/?$/, "/");
const storePath = (u) => (typeof u === "string" && u.startsWith(STORE_PUB) ? decodeURIComponent(u.slice(STORE_PUB.length).split("?")[0]) : null);
const extOf = (b) => ({ "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" }[b.type] || "jpg");
const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
async function shrinkImage(file, max = 1200) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
    const g = c.getContext("2d");
    g.drawImage(bmp, 0, 0, c.width, c.height);
    let b = await toBlob(c, "image/webp", 0.82);
    if (!b || b.type !== "image/webp") { // navegadores sin WebP: JPEG sobre fondo blanco
      g.globalCompositeOperation = "destination-over"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      b = await toBlob(c, "image/jpeg", 0.85);
    }
    bmp.close?.();
    return b && b.size < file.size ? b : file;
  } catch { return file; }
}
// Fotos guardadas en Supabase que todavía no están en WebP
const heavyPhotos = (prods) => (prods || []).filter((p) => storePath(p.image_url) && !/\.webp$/i.test(storePath(p.image_url)));
async function shrinkAllPhotos(prods, btn) {
  const list = heavyPhotos(prods); let ok = 0, before = 0, after = 0;
  btn.disabled = true;
  for (const [i, p] of list.entries()) {
    btn.textContent = `Aligerando ${i + 1} de ${list.length}…`;
    try {
      const old = storePath(p.image_url);
      const src = await (await fetch(media(p.image_url))).blob();
      const b = await shrinkImage(src);
      if (b === src) continue;
      const path = `${p.id}-${Date.now()}.${extOf(b)}`;
      const up = await sb.storage.from("productos").upload(path, b, { contentType: b.type, cacheControl: "31536000" });
      if (up.error) throw up.error;
      const url = sb.storage.from("productos").getPublicUrl(path).data.publicUrl;
      const { error } = await sb.from("products").update({ image_url: url }).eq("id", p.id);
      if (error) throw error;
      // borra la versión pesada solo si ningún otro producto la usa
      if (!prods.some((q) => q.id !== p.id && storePath(q.image_url) === old)) await sb.storage.from("productos").remove([old]);
      ok++; before += src.size; after += b.size;
    } catch (e) { console.warn("foto", p.name, e); }
  }
  const mb = (n) => (n / 1048576).toFixed(1).replace(".", ",");
  toast(ok ? `Listo: ${ok} fotos pasaron de ${mb(before)} MB a ${mb(after)} MB` : "No se pudo aligerar las fotos. Intenta de nuevo.", 6000);
  menu();
}

// ---------- menú ----------
// Promos por día: el producto solo se vende los días marcados (hora de Guayaquil)
const PROMO_DAYS = [[1, "Lun"], [2, "Mar"], [3, "Mié"], [4, "Jue"], [5, "Vie"], [6, "Sáb"], [0, "Dom"]];
// Preparación: congelado (listo en 50 min) o al momento (2 h); más el trayecto del motorizado
const PREP = [[50, "Congelado · 50 min"], [120, "Al momento · 2 h"]];
const prepOpts = (v) => (PREP.some(([m]) => m === v) ? "" : `<option value="${v}" selected>Otro · ${v} min</option>`)
  + PREP.map(([m, n]) => `<option value="${m}" ${m === v ? "selected" : ""}>${n}</option>`).join("");
async function menu() {
  const [{ data: cats }, { data: prods }] = await Promise.all([
    sb.from("categories").select("*").order("sort"), sb.from("products").select("*").order("sort"),
  ]);
  const catOpts = (sel) => (cats || []).map((c) => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  $("#view").innerHTML = `<div class="panel">
    <h2 class="display" style="font-size:30px">Menú</h2>
    <p class="muted small">Los cambios se ven en la tienda al instante. <b>Preparación</b> = congelado (listo en 50 min) o al momento (2 h); a eso se suma el trayecto del envío. <b>Anticipación</b> = horas antes que hay que agendar ese producto (0 = se puede pedir para hoy). <b>Visible</b> lo oculta o muestra en la tienda. <b>Días que se vende</b> = promos por día: el producto solo aparece esos días (sin marcar = todos los días). Eliminar es definitivo; los pedidos anteriores conservan nombre y precio.</p>
    ${heavyPhotos(prods).length ? `<div class="reflink" style="margin:0 0 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn small" type="button" id="shrinkAll">Aligerar ${heavyPhotos(prods).length} fotos</button><span class="muted small">Las pasa a un formato más liviano (se ven igual). Así la tienda carga más rápido.</span></div>` : ""}
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Foto</th><th>Producto</th><th>Categoría</th><th>Precio $</th><th title="Precio normal antes del descuento. Se muestra tachado con la cinta −%. Vacío = sin descuento.">Antes $</th><th>Preparación</th><th>Anticip. h</th><th>Visible</th><th></th></tr></thead><tbody>
    ${(prods || []).map((p) => `<tr data-pid="${p.id}">
      <td>${p.image_url ? `<img src="${esc(media(p.image_url))}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px;margin-bottom:4px">` : ""}<label class="btn small ghost" style="cursor:pointer">${p.image_url ? "Cambiar" : "Subir"}<input type="file" accept="image/*" data-photo="${p.id}" hidden></label></td>
      <td><input class="in" data-f="name" value="${esc(p.name)}" style="min-width:170px" aria-label="Nombre"><input class="in" data-f="description" value="${esc(p.description)}" placeholder="Descripción" style="margin-top:4px;min-width:170px" aria-label="Descripción"><input class="in" data-f="servings" value="${esc(p.servings ?? "")}" placeholder="Porciones (ej.: 8 a 12)" style="margin-top:4px;min-width:170px" aria-label="Porciones"><fieldset class="alg-pick"><legend>Contiene</legend>${ALLERGENS.map(([k, i, n]) => `<label><input type="checkbox" data-alg="${k}" ${(p.allergens || []).includes(k) ? "checked" : ""}> ${i} ${n}</label>`).join("")}</fieldset><fieldset class="alg-pick"><legend>Días que se vende (ninguno = todos)</legend>${PROMO_DAYS.map(([d, n]) => `<label><input type="checkbox" data-day="${d}" ${(p.promo_days || []).map(Number).includes(d) ? "checked" : ""}> ${n}</label>`).join("")}</fieldset></td>
      <td><select class="in" data-f="category_id" aria-label="Categoría">${catOpts(p.category_id)}</select></td>
      <td><input class="in" data-f="price" type="number" step="0.01" min="0" value="${p.price}" style="width:90px" aria-label="Precio"></td>
      <td><input class="in" data-f="price_before" type="number" step="0.01" min="0" value="${p.price_before ?? ""}" placeholder="—" style="width:90px" aria-label="Precio antes del descuento (tachado)"></td>
      <td><select class="in" data-f="prep_minutes" aria-label="Preparación" style="min-width:150px">${prepOpts(p.prep_minutes)}</select></td>
      <td><input class="in" data-f="lead_hours" type="number" min="0" value="${p.lead_hours}" style="width:76px" aria-label="Horas de anticipación"></td>
      <td><input type="checkbox" data-f="active" ${p.active ? "checked" : ""} style="width:20px;height:20px;accent-color:var(--tostado)" aria-label="Visible"></td>
      <td><div style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn small" data-save="${p.id}">Guardar</button><button class="btn small ghost" data-delprod="${p.id}" data-name="${esc(p.name)}">Eliminar</button></div></td></tr>`).join("")}
    </tbody></table></div>
    <h3 class="group-title">Nuevo producto</h3>
    <form id="prodForm" class="form-grid" novalidate>
      <div><label class="f" for="pfName">Nombre</label><input class="in" id="pfName"></div>
      <div><label class="f" for="pfCat">Categoría</label><select class="in" id="pfCat">${catOpts()}</select></div>
      <div><label class="f" for="pfPrice">Precio $</label><input class="in" id="pfPrice" type="number" step="0.01" min="0"></div>
      <div style="align-self:end;padding-top:14px"><button class="btn primary block">Agregar producto</button></div>
    </form>
    <h3 class="group-title">Categorías</h3>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nombre</th><th>Orden</th><th></th></tr></thead><tbody>
    ${(cats || []).map((c) => `<tr><td><input class="in" data-cname="${c.id}" value="${esc(c.name)}" aria-label="Nombre de categoría"></td><td><input class="in" type="number" data-csort="${c.id}" value="${c.sort}" style="width:70px" aria-label="Orden"></td>
      <td><div style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn small" data-csave="${c.id}">Guardar</button><button class="btn small ghost" data-delcat="${c.id}">Eliminar</button></div></td></tr>`).join("")}
    </tbody></table></div>
    <form id="catForm" class="reflink" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap" novalidate>
      <input class="in" id="newCat" placeholder="Nueva categoría" aria-label="Nueva categoría" style="flex:1;min-width:200px"><button class="btn">Agregar categoría</button>
    </form>
  </div>
  <div class="panel" id="optAdmin" style="margin-top:14px"><p class="muted small">Cargando opciones…</p></div>`;
  tableSearch($("#view .panel"), "Buscar producto o categoría…");
  optionsAdmin(prods || []);
  $$("[data-save]").forEach((b) => (b.onclick = async () => {
    const tr = b.closest("tr"), v = (f) => tr.querySelector(`[data-f="${f}"]`);
    const patch = { name: v("name").value.trim(), description: v("description").value.trim(), servings: v("servings").value.trim() || null, category_id: Number(v("category_id").value), price: Number(v("price").value), price_before: Number(v("price_before").value) > Number(v("price").value) ? Number(v("price_before").value) : null, prep_minutes: Number(v("prep_minutes").value), lead_hours: Number(v("lead_hours").value), active: v("active").checked, allergens: [...tr.querySelectorAll("[data-alg]:checked")].map((c) => c.dataset.alg), promo_days: ((ds) => (ds.length && ds.length < 7 ? ds : null))([...tr.querySelectorAll("[data-day]:checked")].map((c) => Number(c.dataset.day))) };
    if (!patch.name || !(patch.price >= 0)) return toast("Revisa nombre y precio.");
    const { error } = await sb.from("products").update(patch).eq("id", Number(b.dataset.save));
    if (error) return rpcErr(error); toast("Producto guardado");
  }));
  $$("[data-photo]").forEach((inp) => (inp.onchange = async () => {
    const f0 = inp.files[0]; if (!f0) return;
    if (f0.size > 30 * 1024 * 1024) return toast("La foto pesa más de 30 MB. Usa una más liviana.");
    toast("Preparando la foto…");
    const f = await shrinkImage(f0);
    if (f.size > 5 * 1024 * 1024) return toast("La foto pesa más de 5 MB. Usa una más liviana.");
    const id = Number(inp.dataset.photo), path = `${id}-${Date.now()}.${extOf(f)}`;
    const { error } = await sb.storage.from("productos").upload(path, f, { contentType: f.type, cacheControl: "31536000" });
    if (error) return toast("No se pudo subir la foto: " + error.message);
    const url = sb.storage.from("productos").getPublicUrl(path).data.publicUrl;
    const { error: e2 } = await sb.from("products").update({ image_url: url }).eq("id", id);
    if (e2) return rpcErr(e2);
    toast("Foto actualizada"); menu();
  }));
  const sa = $("#shrinkAll");
  if (sa) sa.onclick = () => shrinkAllPhotos(prods, sa);
  $$("[data-delprod]").forEach((b) => (b.onclick = () => confirmRow(b, `Eliminar «${b.dataset.name}» del menú para siempre.`, async () => {
    const { error } = await sb.from("products").delete().eq("id", Number(b.dataset.delprod));
    if (error) return rpcErr(error);
    toast("Producto eliminado"); menu();
  })));
  $("#prodForm").onsubmit = async (e) => {
    e.preventDefault();
    const row = { name: $("#pfName").value.trim(), category_id: Number($("#pfCat").value), price: Number($("#pfPrice").value), prep_minutes: 120 };
    if (!row.name || !($("#pfPrice").value !== "" && row.price >= 0)) return toast("Escribe nombre y precio.");
    const { error } = await sb.from("products").insert(row);
    if (error) return rpcErr(error); toast("Producto agregado"); menu();
  };
  $$("[data-csave]").forEach((b) => (b.onclick = async () => {
    const id = Number(b.dataset.csave);
    const { error } = await sb.from("categories").update({ name: $(`[data-cname="${id}"]`).value.trim(), sort: Number($(`[data-csort="${id}"]`).value) }).eq("id", id);
    if (error) return rpcErr(error); toast("Categoría guardada"); menu();
  }));
  $$("[data-delcat]").forEach((b) => (b.onclick = () => confirmRow(b, "Eliminar la categoría. Sus productos quedarán sin categoría y no se verán en la tienda hasta asignarles otra.", async () => {
    const { error } = await sb.from("categories").delete().eq("id", Number(b.dataset.delcat));
    if (error) return rpcErr(error);
    toast("Categoría eliminada"); menu();
  })));
  $("#catForm").onsubmit = async (e) => {
    e.preventDefault();
    const name = $("#newCat").value.trim(); if (!name) return toast("Escribe el nombre de la categoría.");
    const { error } = await sb.from("categories").insert({ name, sort: (cats?.length || 0) + 1 });
    if (error) return rpcErr(error); toast("Categoría agregada"); menu();
  };
}

// ---------- opciones de productos (endulzante, etc.) ----------
async function optionsAdmin(prods) {
  const box = $("#optAdmin");
  const [{ data: groups, error }, { data: links }] = await Promise.all([
    sb.from("option_groups").select("id,name,required,sort,option_choices(id,name,price_delta,sort,active)").order("sort"),
    sb.from("product_option_groups").select("product_id,group_id"),
  ]);
  if (error) { box.innerHTML = `<h2 class="display" style="font-size:28px">Opciones de productos</h2><p class="muted small">Falta un paso en la base de datos: corre el archivo 011_opciones_producto.sql en Supabase.</p>`; return; }
  const has = (pid, gid) => (links || []).some((l) => l.product_id === pid && l.group_id === gid);
  box.innerHTML = `<h2 class="display" style="font-size:28px">Opciones de productos</h2>
    <p class="muted small" style="margin:4px 0 12px">Lo que el cliente elige al agregar un producto (por ejemplo, el endulzante). Aparece en el pedido de cocina junto al nombre.</p>
    ${(groups || []).map((g) => `<div class="optg confirm-host" data-g="${g.id}">
      <div class="row-btns" style="align-items:center"><input class="in" data-gname value="${esc(g.name)}" style="max-width:220px" aria-label="Nombre del grupo">
        <label class="check" style="margin:0"><input type="checkbox" data-greq ${g.required ? "checked" : ""}> El cliente debe elegir</label>
        <button class="btn small" type="button" data-gsave>Guardar</button><button class="btn small ghost" type="button" data-gdel>Eliminar grupo</button></div>
      <div class="optc">${(g.option_choices || []).sort((a, b) => a.sort - b.sort).map((c) => `<div class="row-btns confirm-host" data-c="${c.id}">
        <input class="in" data-cname value="${esc(c.name)}" style="max-width:220px" aria-label="Opción"><span class="muted small">+$</span><input class="in" data-cprice type="number" step="0.05" min="0" value="${Number(c.price_delta)}" style="width:80px" aria-label="Costo extra">
        <label class="check" style="margin:0"><input type="checkbox" data-cactive ${c.active ? "checked" : ""}> Disponible</label>
        <button class="btn small" type="button" data-csave>Guardar</button><button class="btn small ghost" type="button" data-cdel>Quitar</button></div>`).join("")}
        <form class="row-btns" data-cadd novalidate><input class="in" placeholder="Nueva opción" style="max-width:220px" aria-label="Nueva opción"><button class="btn small">Agregar opción</button></form></div>
      <p class="small" style="margin:10px 0 6px"><b>Se pregunta en:</b></p>
      <div class="optp">${prods.map((p) => `<label class="chip"><input type="checkbox" data-plink="${p.id}" ${has(p.id, g.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div>
    </div>`).join("")}
    <form id="gAdd" class="row-btns" style="margin-top:12px" novalidate><input class="in" id="gNew" placeholder="Nuevo grupo, por ejemplo «Sabor»" style="max-width:260px"><button class="btn">Agregar grupo</button></form>`;

  const ok = (e, msg) => (e ? rpcErr(e) : toast(msg));
  box.querySelectorAll("[data-g]").forEach((el) => {
    const gid = Number(el.dataset.g);
    el.querySelector("[data-gsave]").onclick = async () => ok((await sb.from("option_groups").update({ name: el.querySelector("[data-gname]").value.trim(), required: el.querySelector("[data-greq]").checked }).eq("id", gid)).error, "Grupo guardado");
    el.querySelector("[data-gdel]").onclick = (ev) => confirmRow(ev.target, "Se borra el grupo y sus opciones. Los pedidos anteriores no cambian.", async () => { const { error } = await sb.from("option_groups").delete().eq("id", gid); if (error) return rpcErr(error); toast("Grupo eliminado"); optionsAdmin(prods); });
    el.querySelectorAll("[data-c]").forEach((row) => {
      const cid = Number(row.dataset.c);
      row.querySelector("[data-csave]").onclick = async () => ok((await sb.from("option_choices").update({ name: row.querySelector("[data-cname]").value.trim(), price_delta: Number(row.querySelector("[data-cprice]").value || 0), active: row.querySelector("[data-cactive]").checked }).eq("id", cid)).error, "Opción guardada");
      row.querySelector("[data-cdel]").onclick = async () => { const { error } = await sb.from("option_choices").delete().eq("id", cid); if (error) return rpcErr(error); toast("Opción quitada"); optionsAdmin(prods); };
    });
    el.querySelector("[data-cadd]").onsubmit = async (ev) => {
      ev.preventDefault(); const name = ev.target.querySelector("input").value.trim(); if (!name) return;
      const { error } = await sb.from("option_choices").insert({ group_id: gid, name, sort: el.querySelectorAll("[data-c]").length + 1 });
      if (error) return rpcErr(error); toast("Opción agregada"); optionsAdmin(prods);
    };
    el.querySelectorAll("[data-plink]").forEach((cb) => (cb.onchange = async () => {
      const pid = Number(cb.dataset.plink);
      const { error } = cb.checked ? await sb.from("product_option_groups").insert({ product_id: pid, group_id: gid }) : await sb.from("product_option_groups").delete().eq("product_id", pid).eq("group_id", gid);
      if (error) { cb.checked = !cb.checked; return rpcErr(error); }
      toast(cb.checked ? "Ahora se pregunta en ese producto" : "Ya no se pregunta en ese producto");
    }));
  });
  $("#gAdd").onsubmit = async (e) => {
    e.preventDefault(); const name = $("#gNew").value.trim(); if (!name) return toast("Escribe el nombre del grupo.");
    const { error } = await sb.from("option_groups").insert({ name, required: true, sort: (groups?.length || 0) + 1 });
    if (error) return rpcErr(error); toast("Grupo agregado"); optionsAdmin(prods);
  };
}

// ---------- horarios: semana y días especiales ----------
const DAYS = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]];
// Feriados nacionales y de Guayaquil próximos. El Gobierno a veces los traslada: revisa la fecha antes de guardar.
const HOLIDAYS = [
  ["2026-10-09", "Independencia de Guayaquil"], ["2026-11-02", "Día de Difuntos"], ["2026-11-03", "Independencia de Cuenca"],
  ["2026-12-24", "Nochebuena"], ["2026-12-25", "Navidad"], ["2026-12-31", "Fin de año"], ["2027-01-01", "Año Nuevo"],
  ["2027-02-08", "Carnaval"], ["2027-02-09", "Carnaval"], ["2027-03-26", "Viernes Santo"], ["2027-05-01", "Día del Trabajo"],
  ["2027-05-24", "Batalla de Pichincha"], ["2027-07-25", "Fundación de Guayaquil"], ["2027-08-10", "Primer Grito de Independencia"],
];
const hm5 = (t) => (t ? String(t).slice(0, 5) : "");
const longDay = (d) => new Date(d + "T12:00:00-05:00").toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Guayaquil" });

async function horarios() {
  const today = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const [{ data: s, error }, ex] = await Promise.all([
    sb.from("settings").select("*").single(),
    sb.from("store_exceptions").select("*").gte("day", today).order("day"),
  ]);
  if (error) return ($("#view").innerHTML = `<p class="err">${esc(error.message)}</p>`);
  const ready = "weekly_hours" in s && !ex.error;
  const week = s.weekly_hours || Object.fromEntries(DAYS.map(([d]) => [d, { open: hm5(s.open_time), close: hm5(s.close_time) }]));
  const excs = ex.data || [];
  const taken = new Set(excs.map((e) => e.day));
  const chips = HOLIDAYS.filter(([d]) => d >= today && !taken.has(d)).slice(0, 8);

  $("#view").innerHTML = `
    ${ready ? "" : `<div class="panel" style="border-color:var(--aviso);margin-bottom:14px"><b>Falta un paso en la base de datos.</b><p class="muted small" style="margin:4px 0 0">Corre el archivo 008_horarios_y_pausa.sql en Supabase para poder guardar horarios por día y feriados.</p></div>`}
    <form class="panel" id="weekForm" novalidate>
      <h2 class="display" style="font-size:30px">Horario de cada semana</h2>
      <p class="muted small" style="margin:4px 0 12px">Es el horario en que la tienda recibe pedidos para entregar al momento y las horas en que se pueden agendar entregas.</p>
      <div class="week">${DAYS.map(([d, name]) => { const h = week[d]; return `
        <div class="wk ${h ? "" : "off"}" data-dow="${d}">
          <b>${name}</b>
          <label class="check" style="margin:0"><input type="checkbox" data-on ${h ? "checked" : ""}> Abierto</label>
          <div class="times"><input class="in" type="time" data-open value="${h?.open || "09:00"}" aria-label="${name}: abre"><span class="muted">a</span><input class="in" type="time" data-close value="${h?.close || "21:00"}" aria-label="${name}: cierra"></div>
          <div class="times brk"><label class="check" style="margin:0"><input type="checkbox" data-brk ${h?.break_from ? "checked" : ""}> Pausa</label><input class="in" type="time" data-bfrom value="${h?.break_from || "13:00"}" aria-label="${name}: pausa desde"><span class="muted">a</span><input class="in" type="time" data-bto value="${h?.break_to || "15:30"}" aria-label="${name}: pausa hasta"></div>
        </div>`; }).join("")}</div>
      <div class="row-btns" style="margin-top:12px"><button class="btn primary">Guardar horario</button><button class="btn ghost" type="button" id="copyMon">Copiar el lunes a todos los días abiertos</button></div>
    </form>

    <div class="panel" style="margin-top:14px">
      <h2 class="display" style="font-size:30px">Días especiales y feriados</h2>
      <p class="muted small" style="margin:4px 0 10px">Para un día puntual: cerrar todo el día o atender con otro horario. Manda sobre el horario de la semana.</p>
      ${chips.length ? `<p class="small" style="margin:0 0 6px">Feriados próximos <span class="muted">(toca uno para llenarlo; revisa la fecha por si la trasladan)</span></p>
        <div class="chips" style="margin-bottom:10px">${chips.map(([d, n]) => `<button class="chip" type="button" data-hol="${d}" data-name="${esc(n)}">${new Date(d + "T12:00:00-05:00").toLocaleDateString("es-EC", { day: "numeric", month: "short", timeZone: "America/Guayaquil" })} · ${esc(n)}</button>`).join("")}</div>` : ""}
      <form id="excForm" novalidate>
        <div class="form-grid">
          <div><label class="f" for="eDay">Fecha</label><input class="in" id="eDay" type="date" min="${today}"></div>
          <div><label class="f" for="eNote">Motivo <span class="hint">(opcional)</span></label><input class="in" id="eNote" maxlength="60" placeholder="Feriado, vacaciones, evento"></div>
        </div>
        <div class="chips" style="margin-top:12px" role="radiogroup" aria-label="Tipo">
          <label class="chip"><input type="radio" name="eType" value="closed" checked> Cerrado todo el día</label>
          <label class="chip"><input type="radio" name="eType" value="hours"> Otro horario</label>
        </div>
        <div class="times" id="eTimes" hidden style="display:flex;gap:6px;align-items:center;margin-top:10px">
          <input class="in" type="time" id="eOpen" value="10:00" style="width:150px" aria-label="Abre"><span class="muted">a</span><input class="in" type="time" id="eClose" value="18:00" style="width:150px" aria-label="Cierra">
        </div>
        <button class="btn primary" style="margin-top:12px">Guardar día especial</button>
      </form>
      <div class="exc-list">${excs.map((e) => `
        <div class="exc confirm-host"><b>${esc(longDay(e.day))}</b>
          <span class="st ${e.closed ? "st-cancelado" : "st-confirmado"}">${e.closed ? "Cerrado" : `${hm5(e.open_time)} a ${hm5(e.close_time)}`}</span>
          <span class="muted small" style="flex:1">${esc(e.note || "")}</span>
          <button class="btn small ghost" type="button" data-delexc="${e.day}">Quitar</button></div>`).join("") || `<p class="muted small">No hay días especiales próximos.</p>`}</div>
    </div>`;

  // semana
  $$(".wk [data-on]").forEach((c) => c.addEventListener("change", () => c.closest(".wk").classList.toggle("off", !c.checked)));
  $("#copyMon").onclick = () => {
    const mon = $('.wk[data-dow="1"]'), o = mon.querySelector("[data-open]").value, c = mon.querySelector("[data-close]").value;
    $$(".wk").forEach((r) => { if (r.querySelector("[data-on]").checked) { r.querySelector("[data-open]").value = o; r.querySelector("[data-close]").value = c; } });
    toast("Copiado. Recuerda guardar.");
  };
  $("#weekForm").onsubmit = async (e) => {
    e.preventDefault();
    const wh = {};
    for (const r of $$(".wk")) {
      const on = r.querySelector("[data-on]").checked, o = r.querySelector("[data-open]").value, c = r.querySelector("[data-close]").value;
      if (on && (!o || !c || o >= c)) return toast(`${r.querySelector("b").textContent}: la apertura debe ser antes del cierre.`);
      const brk = r.querySelector("[data-brk]").checked, bf = r.querySelector("[data-bfrom]").value, bt = r.querySelector("[data-bto]").value;
      if (on && brk && (!bf || !bt || bf >= bt || bf <= o || bt >= c)) return toast(`${r.querySelector("b").textContent}: la pausa debe quedar dentro del horario.`);
      wh[r.dataset.dow] = on ? { open: o, close: c, ...(brk ? { break_from: bf, break_to: bt } : {}) } : null;
    }
    if (!Object.values(wh).some(Boolean)) return toast("Deja al menos un día abierto.");
    const { error } = await sb.from("settings").update({ weekly_hours: wh, updated_at: new Date().toISOString() }).eq("id", true);
    if (error) return /weekly_hours/.test(error.message) ? toast("Primero corre el archivo 008 en Supabase.") : rpcErr(error);
    toast("Horario de la semana guardado");
  };

  // días especiales
  const syncType = () => { $("#eTimes").hidden = document.querySelector('input[name="eType"]:checked').value !== "hours"; };
  $$('input[name="eType"]').forEach((r) => r.addEventListener("change", syncType));
  $$("[data-hol]").forEach((b) => (b.onclick = () => { $("#eDay").value = b.dataset.hol; $("#eNote").value = b.dataset.name; $("#eDay").focus(); }));
  $("#excForm").onsubmit = async (e) => {
    e.preventDefault();
    const day = $("#eDay").value, closed = document.querySelector('input[name="eType"]:checked').value === "closed";
    if (!day) return toast("Elige la fecha.");
    const row = { day, closed, note: $("#eNote").value.trim() || null, open_time: closed ? null : $("#eOpen").value, close_time: closed ? null : $("#eClose").value };
    if (!closed && (!row.open_time || !row.close_time || row.open_time >= row.close_time)) return toast("La apertura debe ser antes del cierre.");
    const { error } = await sb.from("store_exceptions").upsert(row);
    if (error) return /store_exceptions/.test(error.message) ? toast("Primero corre el archivo 008 en Supabase.") : rpcErr(error);
    toast("Día especial guardado"); horarios();
  };
  $$("[data-delexc]").forEach((b) => (b.onclick = () => confirmRow(b, "Ese día vuelve al horario normal de la semana.", async () => {
    const { error } = await sb.from("store_exceptions").delete().eq("day", b.dataset.delexc);
    if (error) return rpcErr(error);
    toast("Día especial quitado"); horarios();
  })));
}

// ---------- ajustes ----------
async function ajustes() {
  const { data: s, error } = await sb.from("settings").select("*").single();
  if (error) return ($("#view").innerHTML = `<p class="err">${esc(error.message)}</p>`);
  const bankData = parseBank(s.bank_info);
  const { data: z, error: zErr } = await sb.from("pagos_privados").select("*").maybeSingle();
  const f = (id, label, val, type = "text", extra = "") => `<div><label class="f" for="${id}">${label}</label><input class="in" id="${id}" type="${type}" value="${esc(val ?? "")}" ${extra}></div>`;
  $("#view").innerHTML = `
    <form class="panel" id="setForm" novalidate>
      <h2 class="display" style="font-size:30px">Ajustes del negocio</h2>
      <h3 class="group-title">Pedidos agendados</h3>
      <div class="form-grid">
        ${f("sSlotCap", "Pedidos máximos por franja de 30 min", s.slot_capacity, "number", 'min="1"')}
      </div>
      <p class="muted small">Los horarios por día y los feriados están en la pestaña «Horarios».</p>
      <h3 class="group-title">Hora de entrega que ve el cliente</h3>
      <div class="form-grid">
        ${f("sWin", "Ancho del rango (min)", s.eta_window_minutes ?? 30, "number", 'min="10" max="120" step="5"')}
        ${f("sTrx", "Minutos extra en transferencias", s.transfer_extra_minutes ?? 5, "number", 'min="0" max="60"')}
        ${f("sOpenLead", "Si piden con la tienda cerrada, entregar desde (min después de abrir)", s.open_lead_minutes ?? 60, "number", 'min="0" max="240" step="15"')}
      </div>
      <h3 class="group-title">Uber</h3>
      <div class="form-grid">
        ${f("sUberWait", "Minutos que tarda el Uber en llegar a la cocina", s.uber_wait_minutes ?? 15, "number", 'min="0" max="90" step="1"')}
      </div>
      <p class="muted small">Cocina avisa a qué hora pedir el Uber: inicio de la hora de entrega − trayecto hasta el cliente − estos minutos.</p>
      <p class="muted small">Ejemplo: si el cálculo da 10h07, el cliente ve <b id="winEx"></b>.</p>
      <h3 class="group-title">Tarjeta de sellos</h3>
      <div class="form-grid">
        ${f("sReward", "Valor máximo del postre sorpresa $", s.reward_max_value ?? 4, "number", 'min="0" max="50" step="0.5"')}
      </div>
      <label class="check" style="margin-top:8px"><input type="checkbox" id="sRevStamp" ${s.review_stamp !== false ? "checked" : ""}> Campaña: 1 sello por pedido cuando el cliente califica todos sus productos</label>
      <h3 class="group-title">Envío</h3>
      <label class="check" style="margin:4px 0 12px;align-items:flex-start"><input type="checkbox" id="sNextDay" ${s.next_day_only ? "checked" : ""}> <span><b>Solo pedidos para el día siguiente</b><br><span class="muted small">Mientras no haya motorizado propio: la tienda no acepta pedidos para hoy, solo agendados desde mañana. Los pedidos por WhatsApp de cocina sí pueden ser para hoy.</span></span></label>
      <div class="form-grid">
        ${f("sBase", "Envío base $", s.fee_base, "number", 'step="0.05" min="0"')}
        ${f("sIncl", "Km incluidos en la base", s.fee_included_km, "number", 'step="0.5" min="0"')}
        ${f("sPerKm", "Precio por km adicional $", s.fee_per_km, "number", 'step="0.05" min="0"')}
        ${f("sBreak", "Desde qué km cambia el precio", s.fee_break_km ?? "", "number", 'step="0.5" min="0" placeholder="sin corte"')}
        ${f("sPerKmFar", "Precio por km después de ese corte $", s.fee_per_km_far ?? "", "number", 'step="0.05" min="0"')}
        ${f("sMaxKm", "Distancia máxima (km)", s.max_km, "number", 'step="1" min="1"')}
      </div>
      <p class="muted small">Con estos valores: <b id="feeEx"></b>. La distancia se mide ${s.map_provider === "google" ? "por calles con Google" : "en línea recta × 1,4"} desde la cocina (${esc(s.kitchen_address || "sin ubicación")}).</p>
      <h3 class="group-title">Envío gratis</h3>
      <div class="form-grid">
        ${f("sFreeMin", "Envío gratis desde $ en productos (0 = apagado)", s.free_ship_min ?? 0, "number", 'step="1" min="0"')}
        ${f("sFreeKm", "Gratis hasta (km)", s.free_ship_max_km ?? 10, "number", 'step="0.5" min="0"')}
        ${f("sWelcome", "Primer pedido con cuenta: gratis desde $ (0 = apagado)", s.welcome_ship_min ?? 0, "number", 'step="0.01" min="0"')}
        ${f("sWelcomeKm", "Primer pedido: gratis hasta (km) (vacío = igual que arriba)", s.welcome_ship_max_km ?? "", "number", 'step="0.5" min="0"')}
      </div>
      <p class="muted small">Más lejos de los km gratis, el cliente paga solo la diferencia. Con envío gratis, el motorizado igual recibe el envío completo y la diferencia sale del negocio (la ves en Ventas).</p>
      <h3 class="group-title">Pagos y contacto</h3>
      ${f("sWa", "WhatsApp del negocio", s.whatsapp_number, "tel")}
      <label class="f">Códigos QR de cobro</label>
      <p class="muted small" style="margin:0 0 8px">Sube la imagen del QR de tu negocio en DeUna y en PeiGo. El cliente lo ve solo después de hacer su pedido, y así no tienes que publicar tu cédula.</p>
      <div class="qr-admin" id="qrAdmin"><p class="muted small">Cargando…</p></div>
      <h3 class="group-title">Video de portada</h3>
      <p class="muted small" style="margin:0 0 8px">El video corto que se ve arriba en la tienda, sin sonido y en bucle. Sube el mismo archivo que publicaste en redes (mp4 o mov, vertical, idealmente de 5 a 15 segundos y menos de 20 MB). Puedes cambiarlo cuando quieras; el cambio se ve en 1 minuto.</p>
      <div id="heroAdmin"><p class="muted small">Cargando…</p></div>
      <h3 class="group-title">Temporada navideña</h3>
      <p class="muted small" style="margin:0 0 8px">Viste la tienda de Navidad (luces, ramita en el logo, azúcar glas cayendo y textos navideños) entre estas fechas y se apaga sola. No cambia precios ni pedidos. Los cambios se ven en 1 minuto.</p>
      <div id="seasonAdmin"><p class="muted small">Cargando…</p></div>
      <h3 class="group-title">Transferencia directa</h3>
      <p class="muted small" style="margin:0 0 8px">Cuentas para que el cliente transfiera desde su mismo banco: así no le pide cédula. Pon solo tu nombre y correo, sin cédula. Las ve únicamente quien ya hizo un pedido.</p>
      <div class="form-grid">
        ${f("sHolder", "A nombre de", bankData?.holder || "")}
        ${f("sBEmail", "Correo", bankData?.email || "", "email")}
      </div>
      <div id="bankRows" class="bank-rows"></div>
      <button class="btn small" type="button" id="addBank" style="margin-top:6px">+ Agregar cuenta</button>
      <h3 class="group-title">Zelle (clientes de Estados Unidos)</h3>
      <p class="muted small" style="margin:0 0 8px">Sale solo si el cliente pone un número +1 o entra desde Estados Unidos, y únicamente con un pedido sin pagar. Deja el número vacío para apagarlo.</p>
      <div class="form-grid">${f("sZNum", "Número de Zelle", z?.zelle_number, "tel")}${f("sZName", "Nombre que sale en Zelle", z?.zelle_name)}</div>
      <button class="btn primary" style="margin-top:14px">Guardar ajustes</button>
    </form>`;
  // Igual que el servidor: base + km hasta el corte + km lejanos, redondeado hacia arriba a $0,25
  const feeAt = (km) => {
    const base = Number($("#sBase").value), inc = Number($("#sIncl").value), per = Number($("#sPerKm").value);
    const br = Number($("#sBreak").value), far = $("#sPerKmFar").value === "" ? per : Number($("#sPerKmFar").value);
    const cut = br > 0 ? Math.max(br, inc) : Infinity;
    const raw = base + per * Math.max(Math.min(km, cut) - inc, 0) + far * Math.max(km - cut, 0);
    return money(Math.ceil(raw / 0.25 - 1e-9) * 0.25);
  };
  const ex = () => { $("#feeEx").textContent = [3, 6, 9, 12, 19].map((k) => `${k} km = ${feeAt(k)}`).join(" · "); };
  ["#sBase", "#sIncl", "#sPerKm", "#sBreak", "#sPerKmFar"].forEach((k) => $(k).addEventListener("input", ex)); ex();
  const winEx = () => { const w = Number($("#sWin").value) || 30, end = 10 * 60 + 15 + w; $("#winEx").textContent = `10h15 – ${Math.floor(end / 60)}h${String(end % 60).padStart(2, "0")}`; };
  $("#sWin").addEventListener("input", winEx); winEx();
  renderQrAdmin(); renderHeroAdmin(); renderSeasonAdmin();
  // cuentas bancarias: una fila por banco
  const rowHTML = (a = {}) => `<div class="bank-row">
    <input class="in" placeholder="Banco (ej.: Banco Pichincha)" value="${esc(a.bank || "")}" data-k="bank">
    <select class="in" data-k="type"><option ${a.type !== "Corriente" ? "selected" : ""}>Ahorros</option><option ${a.type === "Corriente" ? "selected" : ""}>Corriente</option></select>
    <input class="in" placeholder="Número de cuenta" inputmode="numeric" value="${esc(a.number || "")}" data-k="number">
    <button class="btn small ghost" type="button" data-delbank aria-label="Quitar esta cuenta">Quitar</button></div>`;
  $("#bankRows").innerHTML = (bankData?.accounts?.length ? bankData.accounts : [{}]).map(rowHTML).join("");
  $("#addBank").onclick = () => $("#bankRows").insertAdjacentHTML("beforeend", rowHTML());
  $("#bankRows").addEventListener("click", (e) => { const b = e.target.closest("[data-delbank]"); if (b) b.closest(".bank-row").remove(); });
  const bankJSON = () => {
    const accounts = [...document.querySelectorAll(".bank-row")].map((r) => ({ bank: r.querySelector('[data-k="bank"]').value.trim(), type: r.querySelector('[data-k="type"]').value, number: r.querySelector('[data-k="number"]').value.trim() })).filter((a) => a.bank && a.number);
    return accounts.length ? JSON.stringify({ holder: $("#sHolder").value.trim(), email: $("#sBEmail").value.trim(), accounts }) : null;
  };
  $("#setForm").onsubmit = async (e) => {
    e.preventDefault();
    const patch = {
      slot_capacity: Number($("#sSlotCap").value), fee_base: Number($("#sBase").value), fee_included_km: Number($("#sIncl").value),
      fee_per_km: Number($("#sPerKm").value), max_km: Number($("#sMaxKm").value),
      ...("fee_break_km" in s ? {
        fee_break_km: $("#sBreak").value === "" ? null : Number($("#sBreak").value),
        fee_per_km_far: $("#sPerKmFar").value === "" ? null : Number($("#sPerKmFar").value),
        free_ship_min: Number($("#sFreeMin").value) || 0, free_ship_max_km: Number($("#sFreeKm").value) || 0,
        welcome_ship_min: Number($("#sWelcome").value) || 0,
        welcome_ship_max_km: $("#sWelcomeKm").value === "" ? null : Number($("#sWelcomeKm").value),
      } : {}),
      eta_window_minutes: Number($("#sWin").value) || 30, transfer_extra_minutes: Number($("#sTrx").value) || 0,
      open_lead_minutes: Number($("#sOpenLead").value) || 0, ...("uber_wait_minutes" in s ? { uber_wait_minutes: Math.min(90, Math.max(0, Math.round(Number($("#sUberWait").value) || 0))) } : {}), reward_max_value: Number($("#sReward").value) || 0, next_day_only: $("#sNextDay").checked,
      ...("review_stamp" in s ? { review_stamp: $("#sRevStamp").checked } : {}),
      whatsapp_number: $("#sWa").value.trim() || null, bank_info: bankJSON(), updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from("settings").update(patch).eq("id", true);
    if (error) return rpcErr(error);
    if (!zErr) {
      const { error: ze } = await sb.from("pagos_privados").upsert({ id: true, zelle_number: $("#sZNum").value.replace(/\D/g, "") || null, zelle_name: $("#sZName").value.trim() || null, updated_at: new Date().toISOString() });
      if (ze) return rpcErr(ze);
    }
    toast("Ajustes guardados");
  };
}

// QR de DeUna y PeiGo (storage público productos/pagos/deuna y productos/pagos/peigo)
async function renderQrAdmin() {
  const box = $("#qrAdmin"); if (!box) return;
  const { data } = await sb.storage.from("productos").list("pagos");
  const has = Object.fromEntries((data ?? []).map((f) => [f.name, f.updated_at || f.created_at]));
  const url = (k) => `${sb.storage.from("productos").getPublicUrl(`pagos/${k}`).data.publicUrl}?v=${encodeURIComponent(has[k] || "")}`;
  box.innerHTML = [["deuna", "DeUna"], ["peigo", "PeiGo"]].map(([k, n]) => `
    <div class="qr-slot confirm-host">
      ${has[k] ? `<img src="${esc(url(k))}" alt="QR de ${n}">` : `<div class="qr-empty">Sin QR</div>`}
      <div style="display:grid;gap:6px"><b>${n}</b>
        <label class="btn small" style="cursor:pointer">${has[k] ? "Cambiar imagen" : "Subir imagen"}<input type="file" accept="image/*" data-qr="${k}" hidden></label>
        ${has[k] ? `<button class="btn small ghost" type="button" data-qrdel="${k}">Quitar</button>` : ""}</div>
    </div>`).join("");
  box.querySelectorAll("[data-qr]").forEach((inp) => (inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 4 * 1024 * 1024) return toast("La imagen pesa más de 4 MB.");
    const { error } = await sb.storage.from("productos").upload(`pagos/${inp.dataset.qr}`, f, { upsert: true, contentType: f.type || "image/png", cacheControl: "60" });
    if (error) return rpcErr(error);
    toast("QR guardado"); renderQrAdmin();
  }));
  box.querySelectorAll("[data-qrdel]").forEach((b) => (b.onclick = () => confirmRow(b, "El cliente ya no verá este QR para pagar.", async () => {
    const { error } = await sb.storage.from("productos").remove([`pagos/${b.dataset.qrdel}`]);
    if (error) return rpcErr(error);
    toast("QR quitado"); renderQrAdmin();
  })));
}

// Video de portada (storage público productos/portada/: hero.json + video + poster.jpg)
// Antes de subirlo se convierte a MP4 liviano (máx. 720 px de ancho, sin sonido): pesa ~4 veces menos
// y lo reproducen todos los navegadores. Si el navegador no puede convertirlo, se sube tal cual.
async function renderHeroAdmin() {
  const box = $("#heroAdmin"); if (!box) return;
  const pub = (k) => mediaPath(`portada/${k}`);
  // hero.json se lee directo de Supabase (la copia de Cloudflare tarda hasta 1 min en cambiar)
  const direct = sb.storage.from("productos").getPublicUrl("portada/hero.json").data.publicUrl;
  let meta = null;
  try { const r = await fetch(`${direct}?t=${Date.now()}`, { cache: "no-store" }); if (r.ok) meta = await r.json(); } catch {}
  const v = encodeURIComponent(meta?.v || "");
  const heavy = meta?.video && !meta.light;
  box.innerHTML = `<div class="qr-slot confirm-host">
      ${meta?.video ? `<video src="${esc(pub(meta.video))}?v=${v}" poster="${meta.poster ? esc(pub(meta.poster)) + "?v=" + v : ""}" muted loop playsinline autoplay style="width:96px;height:128px;object-fit:cover;border-radius:10px"></video>` : `<div class="qr-empty" style="height:128px">Foto fija</div>`}
      <div style="display:grid;gap:6px"><b>${meta?.video ? "Video actual" : "Sin video: se ve la foto"}</b>
        <label class="btn small" style="cursor:pointer"><span>${meta?.video ? "Cambiar video" : "Subir video"}</span><input type="file" accept="video/mp4,video/quicktime,video/*" id="heroFile" hidden></label>
        ${heavy ? `<button class="btn small" type="button" id="heroShrink">Aligerar video actual</button>` : ""}
        ${meta?.video ? `<button class="btn small ghost" type="button" id="heroDel">Quitar video</button>` : ""}
        <span class="muted small" id="heroMsg"></span></div>
    </div>`;
  const msg = (t) => { const m = $("#heroMsg"); if (m) m.textContent = t; };
  $("#heroFile").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 60 * 1024 * 1024) return toast("El video pesa más de 60 MB. Expórtalo más corto.");
    e.target.previousElementSibling.textContent = "Preparando…";
    try { await saveHero(f, msg); toast("Video de portada guardado"); } catch (err) { rpcErr(err); }
    renderHeroAdmin();
  };
  const sh = $("#heroShrink");
  if (sh) sh.onclick = async () => {
    sh.disabled = true; sh.textContent = "Aligerando…";
    try {
      const src = await (await fetch(`${pub(meta.video)}?v=${v}`)).blob();
      const file = new File([src], meta.video, { type: src.type || (/\.mov$/i.test(meta.video) ? "video/quicktime" : "video/mp4") });
      const r = await saveHero(file, msg, { requireLight: true });
      toast(`Listo: el video pasó de ${mb(src.size)} MB a ${mb(r.size)} MB`, 6000);
    } catch (err) { toast(err?.message || "No se pudo aligerar el video.", 7000); }
    renderHeroAdmin();
  };
  const del = $("#heroDel");
  if (del) del.onclick = () => confirmRow(del, "La tienda volverá a mostrar la foto fija.", async () => {
    const { data: all } = await sb.storage.from("productos").list("portada");
    const { error } = await sb.storage.from("productos").remove((all || []).map((o) => `portada/${o.name}`));
    if (error) return rpcErr(error);
    toast("Video quitado"); renderHeroAdmin();
  });
}
const mb = (n) => (n / 1048576).toFixed(1).replace(".", ",");

// Temporada navideña (storage público productos/temporada/navidad.json, lo lee assets/temporada.js)
const SEASON_DEF = { on: true, from: "2026-11-09", to: "2027-01-06", xmas_deadline: "2026-12-22", ny_deadline: "2026-12-29" };
async function renderSeasonAdmin() {
  const box = $("#seasonAdmin"); if (!box) return;
  const direct = sb.storage.from("productos").getPublicUrl("temporada/navidad.json").data.publicUrl;
  let c = null;
  try { const r = await fetch(`${direct}?t=${Date.now()}`, { cache: "no-store" }); if (r.ok) c = await r.json(); } catch {}
  c = { ...SEASON_DEF, ...(c || {}) };
  const today = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const live = c.on !== false && today >= c.from && today <= c.to;
  const d = (id, label, v) => `<div><label class="f" for="${id}">${label}</label><input class="in" id="${id}" type="date" value="${esc(v || "")}"></div>`;
  box.innerHTML = `
    <label class="check" style="margin:4px 0 10px"><input type="checkbox" id="seaOn" ${c.on !== false ? "checked" : ""}> <b>Encendida</b>&nbsp;<span class="muted small">${live ? "· se ve en la tienda ahora" : c.on === false ? "· apagada" : today < c.from ? "· empieza sola en la fecha de inicio" : "· ya terminó"}</span></label>
    <div class="form-grid">
      ${d("seaFrom", "Desde", c.from)}${d("seaTo", "Hasta (incluido)", c.to)}
      ${d("seaXmas", "Último día para pedir para Nochebuena", c.xmas_deadline)}${d("seaNy", "Último día para pedir para Fin de año", c.ny_deadline)}
    </div>
    <p class="muted small" style="margin:6px 0 0">Del inicio al 24 de diciembre: cuenta regresiva a Navidad. Del 25 al 31: Año Nuevo. Del 1 de enero al final: Reyes.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <button class="btn small" type="button" id="seaSave">Guardar temporada</button>
      <a class="btn small ghost" href="/?navidad=1" target="_blank" rel="noopener">Ver vista previa</a>
    </div>`;
  $("#seaSave").onclick = async () => {
    const j = { on: $("#seaOn").checked, from: $("#seaFrom").value, to: $("#seaTo").value, xmas_deadline: $("#seaXmas").value, ny_deadline: $("#seaNy").value, v: Date.now() };
    if (!j.from || !j.to || j.to < j.from) return toast("Revisa las fechas: «Hasta» debe ser igual o después de «Desde».");
    const blob = new Blob([JSON.stringify(j)], { type: "application/json" });
    const { error } = await sb.storage.from("productos").upload("temporada/navidad.json", blob, { upsert: true, contentType: "application/json", cacheControl: "60" });
    if (error) return rpcErr(error);
    toast("Temporada guardada. Se ve en la tienda en 1 minuto.");
    renderSeasonAdmin();
  };
}

// Convierte (si se puede), sube video + portada, actualiza hero.json y borra los anteriores
async function saveHero(f, msg = () => {}, { requireLight = false } = {}) {
  msg("Convirtiendo el video… deja esta pantalla abierta.");
  let light = null;
  try { light = await compressVideo(f, (p) => msg(`Convirtiendo el video… ${Math.round(p * 100)} %`)); } catch (e) { console.warn("video", e); }
  if (!light && requireLight) throw new Error("Este navegador no pudo convertir el video. Ábrelo desde el iPhone (Safari) o desde Chrome en la computadora.");
  const up = light || f;
  if (!light && up.size > 20 * 1024 * 1024) throw new Error("El video pesa más de 20 MB. Expórtalo más corto o en menor calidad.");
  msg("Subiendo…");
  const poster = await videoPoster(up);
  const ts = Date.now(), ext = light ? "mp4" : /quicktime|mov/i.test(f.type + f.name) ? "mov" : "mp4", name = `video-${ts}.${ext}`;
  let r = await sb.storage.from("productos").upload(`portada/${name}`, up, { contentType: light ? "video/mp4" : f.type || "video/mp4", cacheControl: "31536000" });
  if (r.error) throw r.error;
  if (poster) { r = await sb.storage.from("productos").upload(`portada/poster-${ts}.jpg`, poster, { contentType: "image/jpeg", cacheControl: "31536000" }); if (r.error) throw r.error; }
  const json = new Blob([JSON.stringify({ v: String(ts), video: name, poster: poster ? `poster-${ts}.jpg` : null, light: !!light })], { type: "application/json" });
  r = await sb.storage.from("productos").upload("portada/hero.json", json, { upsert: true, contentType: "application/json", cacheControl: "60" });
  if (r.error) throw r.error;
  // borra los videos anteriores para no acumular espacio
  const { data: old } = await sb.storage.from("productos").list("portada");
  const stale = (old || []).map((o) => o.name).filter((n) => n !== "hero.json" && !n.includes(String(ts)));
  if (stale.length) await sb.storage.from("productos").remove(stale.map((n) => `portada/${n}`));
  msg("");
  return up;
}

// MP4 H.264 liviano con WebCodecs: recorre el video cuadro por cuadro (sin sonido) y lo vuelve a codificar.
// Devuelve null si el navegador no puede (entonces se sube el original).
async function compressVideo(file, onProgress = () => {}) {
  if (!("VideoEncoder" in window) || !("VideoFrame" in window)) return null;
  const { Muxer, ArrayBufferTarget } = await import("./vendor/mp4-muxer.mjs");
  const url = URL.createObjectURL(file);
  const vid = document.createElement("video");
  vid.muted = true; vid.playsInline = true; vid.preload = "auto"; vid.loop = false; vid.src = url;
  // Safari solo decodifica videos que están en la página (aunque sean invisibles)
  Object.assign(vid.style, { position: "fixed", width: "2px", height: "2px", opacity: "0", pointerEvents: "none", left: "0", top: "0" });
  document.body.append(vid);
  const cleanup = () => { vid.pause(); vid.remove(); URL.revokeObjectURL(url); };
  try {
    await new Promise((ok, ko) => { vid.onloadedmetadata = ok; vid.onerror = () => ko(new Error("no se pudo leer el video")); setTimeout(() => ko(new Error("tiempo")), 20000); });
    const dur = vid.duration;
    if (!dur || !isFinite(dur) || dur > 90) return null;
    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    const s = Math.min(1, 720 / vid.videoWidth, 1280 / vid.videoHeight);
    const W = even(vid.videoWidth * s), H = even(vid.videoHeight * s);
    let config = null;
    for (const codec of ["avc1.4d001f", "avc1.42001f", "avc1.640028"]) {
      const c = { codec, width: W, height: H, bitrate: 1_000_000, framerate: 30, avc: { format: "avc" } };
      try { if ((await VideoEncoder.isConfigSupported(c)).supported) { config = c; break; } } catch {}
    }
    if (!config) return null;
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: "avc", width: W, height: H }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
    let fail = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (fail = e) });
    enc.configure(config);
    const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d");
    // Cuadro por cuadro saltando en el tiempo (no depende de que el video se vea en pantalla)
    const FPS = 30, total = Math.max(1, Math.floor(dur * FPS));
    let frames = 0;
    const seek = (t) => new Promise((ok) => { const done = () => { vid.removeEventListener("seeked", done); ok(); }; vid.addEventListener("seeked", done); vid.currentTime = t; setTimeout(done, 5000); });
    for (let i = 0; i < total; i++) {
      if (fail) throw fail;
      await seek(Math.min(dur - 0.001, i / FPS));
      g.drawImage(vid, 0, 0, W, H);
      const fr = new VideoFrame(c, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(fr, { keyFrame: i % (FPS * 2) === 0 }); fr.close();
      frames++;
      if (enc.encodeQueueSize > 10) await new Promise((r) => setTimeout(r, 0));
      onProgress((i + 1) / total);
    }
    await enc.flush(); enc.close();
    if (fail || frames < 10) return null;
    muxer.finalize();
    const out = new Blob([target.buffer], { type: "video/mp4" });
    return out.size < file.size ? new File([out], "portada.mp4", { type: "video/mp4" }) : null;
  } finally { cleanup(); }
}

// Portada del video (cuadro a 1 s, recortado 3:4) para que se vea algo mientras carga
function videoPoster(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file), vid = document.createElement("video");
    const done = (b) => { URL.revokeObjectURL(url); resolve(b); };
    vid.muted = true; vid.playsInline = true; vid.preload = "auto"; vid.src = url;
    vid.onerror = () => done(null);
    vid.onloadeddata = () => { vid.currentTime = Math.min(1, (vid.duration || 2) / 2); };
    vid.onseeked = () => {
      const W = 600, H = 800, c = Object.assign(document.createElement("canvas"), { width: W, height: H });
      const vw = vid.videoWidth, vh = vid.videoHeight, s = Math.max(W / vw, H / vh);
      c.getContext("2d").drawImage(vid, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s);
      c.toBlob((b) => done(b), "image/jpeg", 0.82);
    };
    setTimeout(() => done(null), 15000);
  });
}

// ---------- Mil latitas para compartir: contador y mensajitos ----------
// Solo web y WhatsApp (sin PedidosYa). Los mensajitos se leen aquí antes de escribirlos a mano en las latitas del 24.
async function mil() {
  const [{ data: tot }, { data, error }] = await Promise.all([
    sb.rpc("mil_latitas"),
    sb.from("orders").select("code,customer_name,mil_note,created_at,channel,status,payment_status").not("mil_note", "is", null).neq("status", "cancelado").order("created_at"),
  ]);
  if (error) return ($("#view").innerHTML = `<p class="err">${esc(error.message)}</p>`);
  const notes = (data || []).filter((o) => o.status !== "pendiente_pago" || ["pagado", "en_revision"].includes(o.payment_status));
  const cnt = $("#cntMil"); if (cnt) { cnt.hidden = !notes.length; cnt.textContent = notes.length; }
  const n = tot?.sumadas || 0, meta = 800;
  const when = (t) => new Date(t).toLocaleString("es-EC", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Guayaquil" });
  $("#view").innerHTML = `<div class="panel"><h2 class="display" style="font-size:30px">Mil latitas para compartir</h2>
    <p class="muted small">Cuentan las latitas pedidas por la web y WhatsApp del 1 al 23 de diciembre (pagadas o en revisión). PedidosYa no suma. Meta ${meta}, sueño 1.000.</p>
    <div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="ocard"><span class="muted small">Latitas sumadas</span><b class="tabnum" style="font-size:28px">${n}</b><span class="muted small">${Math.round(n / meta * 100)} % de la meta</span></div>
      <div class="ocard"><span class="muted small">Compartiremos el 24</span><b class="tabnum" style="font-size:28px">${tot?.compartimos || 0}</b><span class="muted small">faltan ${Math.max(0, meta - n)} para la meta</span></div>
      <div class="ocard"><span class="muted small">Mensajitos</span><b class="tabnum" style="font-size:28px">${notes.length}</b><span class="muted small">para escribir a mano</span></div>
    </div></div>
    <div class="panel"><h2 class="group-title" style="margin-top:0">Mensajitos (${notes.length})</h2>
    <p class="muted small">Léelos antes de escribirlos en las latitas. En la latita va solo el mensaje, sin el apellido ni los datos del cliente.</p>
    ${notes.length ? `<div class="acts"><button class="btn small" type="button" id="milCopy">Copiar todos los mensajitos</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Mensajito</th><th>Pedido</th><th>Cliente</th><th>Fecha</th></tr></thead><tbody>
    ${notes.map((o) => `<tr><td style="font-size:16px">“${esc(o.mil_note)}”</td><td><b>${esc(o.code)}</b><br><span class="muted small">${o.channel === "whatsapp" ? "WhatsApp" : "Web"}</span></td><td>${esc(o.customer_name || "")}</td><td class="small">${when(o.created_at)}</td></tr>`).join("")}
    </tbody></table></div>` : `<p class="muted" style="margin:0">Todavía no hay mensajitos.</p>`}</div>`;
  $("#milCopy")?.addEventListener("click", () => navigator.clipboard?.writeText(notes.map((o) => o.mil_note).join("\n\n")).then(() => toast("Mensajitos copiados"), () => toast("No se pudo copiar.")));
}

// ---------- reseñas: se revisan antes de publicarse ----------
async function resenas() {
  const [{ data, error }, { data: prods }] = await Promise.all([
    sb.from("reviews").select("*").order("status").order("updated_at", { ascending: false }).limit(200),
    sb.from("products").select("id,name"),
  ]);
  if (error) return ($("#view").innerHTML = `<div class="panel"><p class="muted">Las reseñas se activan cuando corras el archivo 017_resenas.sql en Supabase.</p></div>`);
  const pn = new Map((prods || []).map((p) => [p.id, p.name]));
  const pend = data.filter((r) => r.status === "pendiente"), rest = data.filter((r) => r.status !== "pendiente");
  const cnt = $("#cntRev"); cnt.hidden = !pend.length; cnt.textContent = pend.length;
  const card = (r) => `<article class="ocard" data-s="${r.status === "publicada" ? "entregado" : r.status === "oculta" ? "cancelado" : "por_confirmar"}">
    <div class="ohead"><b>${esc(pn.get(r.product_id) || "Producto")}</b><span class="st">${r.status === "pendiente" ? "Por revisar" : r.status === "publicada" ? "Publicada" : "Oculta"}</span></div>
    <div><span style="color:var(--accent-ink);font-size:18px">${"★".repeat(r.rating)}</span><span style="opacity:.35;font-size:18px">${"★".repeat(5 - r.rating)}</span></div>
    <div class="meta"><span><b>${esc(r.author || "Cliente")}</b> · ${r.verified ? "✓ Compra comprobada" : "Sin compra comprobada"}</span>
      ${r.comment ? `<span style="color:var(--text)">“${esc(r.comment)}”</span>` : `<span class="muted">Sin comentario</span>`}</div>
    <div class="acts">${r.status !== "publicada" ? `<button class="btn small primary" data-rv="${r.id}" data-st="publicada">Publicar</button>` : ""}
      ${r.status !== "oculta" ? `<button class="btn small ghost" data-rv="${r.id}" data-st="oculta">Ocultar</button>` : ""}</div>
  </article>`;
  $("#view").innerHTML = `<div class="panel"><h2 class="display" style="font-size:30px">Reseñas</h2>
    <p class="muted small">Revisa cada reseña antes de publicarla (malas palabras, datos personales, etc.). Cuando todas las reseñas de un pedido entregado quedan publicadas, el cliente suma 1 sello (si la campaña está activa en Ajustes). Las estrellas de la tienda solo cuentan las comprobadas.</p></div>
    ${pend.length ? `<h2 class="group-title">Por revisar (${pend.length})</h2><div class="cards">${pend.map(card).join("")}</div>` : `<div class="panel"><p class="muted" style="margin:0">No hay reseñas por revisar.</p></div>`}
    ${rest.length ? `<h2 class="group-title">Revisadas</h2><div class="cards">${rest.map(card).join("")}</div>` : ""}`;
  $$("[data-rv]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const { error: e } = await sb.rpc("moderate_review", { p_id: Number(b.dataset.rv), p_status: b.dataset.st });
    if (e) { b.disabled = false; return rpcErr(e); }
    toast(b.dataset.st === "publicada" ? "Reseña publicada" : "Reseña oculta"); resenas();
  }));
}

// ---------- clientes y sellos ----------
async function clientes() {
  const [{ data, error }, { data: optRows }] = await Promise.all([sb.rpc("master_customers"), sb.from("customers").select("user_id,marketing_opt_in")]);
  if (error) return ($("#view").innerHTML = `<p class="err">${esc(error.message)}</p>`);
  const opt = new Map((optRows || []).map((r) => [r.user_id, r.marketing_opt_in]));
  const optList = data.filter((c) => opt.get(c.user_id));
  $("#view").innerHTML = `<div class="panel">
    <h2 class="display" style="font-size:30px">Clientes y sellos</h2>
    <p class="muted small">Clientes con cuenta de Google. Puedes sumar o quitar sellos, por ejemplo para compensar un reclamo. Al llegar a 8 se crea su postre sorpresa automáticamente.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Cliente</th><th>Pedidos</th><th>Gastado</th><th>Sellos</th><th>Postres</th><th>Promos</th><th>Ajustar</th></tr></thead><tbody>
    ${data.map((c) => `<tr><td><b>${esc(c.full_name || "Sin nombre")}</b><br><span class="muted small">${esc(c.email || "")}${c.phone ? " · " + esc(c.phone) : ""}</span></td>
      <td class="tabnum">${c.orders}</td><td class="tabnum">${money(c.spent)}</td><td class="tabnum"><b>${c.stamps}/8</b></td><td class="tabnum">${c.rewards}</td><td>${opt.get(c.user_id) ? `<span class="chip ok">Sí</span>` : `<span class="muted small">No</span>`}</td>
      <td><div style="display:flex;gap:4px"><button class="btn small ghost" data-adj="-1" data-u="${c.user_id}" aria-label="Quitar un sello">−1</button><button class="btn small" data-adj="1" data-u="${c.user_id}" aria-label="Sumar un sello">+1</button></div></td></tr>`).join("")
      || `<tr><td colspan="7" class="muted">Aún no hay clientes con cuenta.</td></tr>`}
    </tbody></table></div>
    <h3 class="group-title">Aceptan promociones (${optList.length})</h3>
    <p class="muted small">Solo a estos clientes puedes enviarles publicidad por WhatsApp o correo; los demás no dieron su permiso.</p>
    ${optList.length ? `<div class="acts"><button class="btn small" type="button" id="cpPhones">Copiar WhatsApp</button><button class="btn small" type="button" id="cpMails">Copiar correos</button></div>` : ""}
    </div>`;
  tableSearch($("#view .panel"), "Buscar cliente por nombre, correo o teléfono…");
  const copy = (txt, msg) => navigator.clipboard?.writeText(txt).then(() => toast(msg), () => toast("No se pudo copiar."));
  $("#cpPhones")?.addEventListener("click", () => copy(optList.map((c) => c.phone).filter(Boolean).join("\n"), "Números copiados"));
  $("#cpMails")?.addEventListener("click", () => copy(optList.map((c) => c.email).filter(Boolean).join(", "), "Correos copiados"));
  $$("[data-adj]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const { error } = await sb.rpc("master_adjust_stamps", { p_user: b.dataset.u, p_delta: Number(b.dataset.adj) });
    if (error) { b.disabled = false; return rpcErr(error); }
    toast(Number(b.dataset.adj) > 0 ? "Sello sumado" : "Sello quitado"); clientes();
  }));
}

// Buscar pedido: por código (BS-1349, BS1349 o 1349), nombre, teléfono o dirección. Web y WhatsApp.
const ST = { pendiente_pago: "Esperando pago", pendiente: "Pendiente", confirmado: "Confirmado", preparando: "Preparando", listo: "Listo", en_camino: "En camino", entregado: "Entregado", cancelado: "Cancelado" };
const fmtDT = (d) => d ? new Date(d).toLocaleString("es-EC", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Guayaquil" }) : "";
let pedQ = "", pedT = 0, pedN = 0;
async function pedidos() {
  $("#view").innerHTML = `<div class="panel">
    <h2 class="display" style="font-size:30px">Buscar pedido</h2>
    <input id="pedQ" class="in" type="search" style="width:100%;font-size:16px" placeholder="Código, nombre, teléfono o dirección (ej. 1349)" aria-label="Buscar pedido" autocomplete="off">
    <p class="muted small" id="pedInfo" style="margin:8px 0"></p>
    <div id="pedList"></div></div>`;
  const box = $("#pedQ"); box.value = pedQ; box.focus();
  box.addEventListener("input", () => { clearTimeout(pedT); pedT = setTimeout(() => { pedQ = box.value.trim(); pedRun(); }, 300); });
  pedRun();
}
async function pedRun() {
  const n = ++pedN, q = pedQ.replace(/[%,()*]/g, " ").trim();
  let qb = sb.from("orders").select("code,created_at,scheduled_for,delivered_at,channel,status,payment_status,payment_method,fulfillment,total,delivery_fee,distance_km,customer_name,customer_phone,recipient_name,recipient_phone,address,reference,delivery_note,gift_message,gift_from,lat,lng,invoice_no,riders(full_name),order_items(name,quantity,line_total,options)")
    .order("created_at", { ascending: false }).limit(q ? 30 : 15);
  if (q) {
    const dig = q.replace(/\D/g, "");
    const f = [`customer_name.ilike.*${q}*`, `recipient_name.ilike.*${q}*`, `address.ilike.*${q}*`];
    if (/^(bs)?[\s-]*\d{2,5}$/i.test(q)) f.unshift(`code.ilike.*${dig}`);
    else if (dig.length >= 4) f.push(`customer_phone.ilike.*${dig}*`, `recipient_phone.ilike.*${dig}*`);
    qb = qb.or(f.join(","));
  }
  const { data, error } = await qb;
  if (n !== pedN || !$("#pedList")) return;
  if (error) return ($("#pedList").innerHTML = `<p class="err">${esc(error.message)}</p>`);
  $("#pedInfo").textContent = q ? (data.length ? `${data.length === 30 ? "Primeros 30" : data.length} resultado${data.length === 1 ? "" : "s"}` : "No encontré pedidos con eso.") : "Últimos 15 pedidos. Escribe para buscar.";
  $("#pedList").innerHTML = data.map((o) => {
    const map = o.lat && o.lng ? `https://www.google.com/maps?q=${o.lat},${o.lng}` : "";
    const items = (o.order_items || []).map((i) => `${i.quantity} × ${esc(i.name)}`).join(" · ");
    const when = o.delivered_at ? `Entregado ${fmtDT(o.delivered_at)}` : o.scheduled_for ? `Para ${fmtDT(o.scheduled_for)}` : "";
    return `<div class="panel" style="margin:10px 0;padding:14px">
      <div style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:baseline;justify-content:space-between">
        <b style="font-size:18px">${esc(o.code)}</b>
        <span class="small">${esc(ST[o.status] || o.status)} · ${o.payment_status === "pagado" ? "Pagado" : "Sin pagar"} · <b>${money(o.total)}</b></span></div>
      <div class="muted small">${fmtDT(o.created_at)} · ${o.channel === "whatsapp" ? "WhatsApp" : "Web"}${when ? " · " + when : ""}</div>
      <p style="margin:8px 0 4px"><b>${esc(o.customer_name || "Sin nombre")}</b>${o.customer_phone ? ` · <a href="https://wa.me/593${esc(o.customer_phone.replace(/\D/g, "").replace(/^0/, ""))}">${esc(o.customer_phone)}</a>` : ""}</p>
      ${o.recipient_name ? `<p class="small" style="margin:2px 0">Recibe: <b>${esc(o.recipient_name)}</b>${o.recipient_phone ? " · " + esc(o.recipient_phone) : ""}</p>` : ""}
      <p class="small" style="margin:2px 0">${o.fulfillment === "pickup" ? "Retira en cocina" : `${esc(o.address || "Sin dirección")}${o.reference ? " · " + esc(o.reference) : ""}${o.distance_km ? ` · ${Number(o.distance_km).toFixed(1)} km` : ""}${map ? ` · <a href="${map}" target="_blank" rel="noopener">Ver en el mapa</a>` : ""}`}</p>
      ${o.delivery_note ? `<p class="small muted" style="margin:2px 0">Nota: ${esc(o.delivery_note)}${o.riders?.full_name ? " · Motorizado: " + esc(o.riders.full_name) : ""}</p>` : o.riders?.full_name ? `<p class="small muted" style="margin:2px 0">Motorizado: ${esc(o.riders.full_name)}</p>` : ""}
      ${o.gift_message ? `<p class="small" style="margin:2px 0">🎁 «${esc(o.gift_message)}»${o.gift_from ? " · de " + esc(o.gift_from) : ""}</p>` : ""}
      <p class="small" style="margin:6px 0 0">${items}</p>
      ${o.status !== "cancelado" || o.invoice_no ? `<button type="button" class="btn small" data-fac="${esc(o.code)}" style="margin-top:8px">🧾 ${o.invoice_no ? `Factura ${esc(o.invoice_no)}` : "Factura"}</button>` : ""}</div>`;
  }).join("");
  $$("#pedList [data-fac]").forEach((b) => (b.onclick = () => abrirFactura(b.dataset.fac, pedRun)));
}
