// The Bakery Side · Master → Así llegan a casa (fotos y videos de clientes para el muro de la tienda)
// Fotos: se achican en el navegador a 900 px de alto en WebP (≈ 50 KB). Videos: se suben tal cual (máx. 25 MB)
// con una imagen fija sacada del primer segundo; en la tienda solo se descargan al llegar al muro.
import { sb, $, $$, esc, toast } from "./common.js";

const BUCKET = "productos", DIR = "bakers";
const W = { items: [] };

export async function renderMuro(view) {
  view.innerHTML = `<p class="muted">Cargando…</p>`;
  const { data, error } = await sb.from("bakers_wall").select("*").order("sort").order("created_at", { ascending: false });
  if (error) { view.innerHTML = `<div class="panel"><p class="err">${esc(error.message)}</p></div>`; return; }
  W.items = data;
  draw(view);
}

function draw(view) {
  view.innerHTML = `
    <div class="panel">
      <h2 style="margin-top:0">Así llegan a casa</h2>
      <p class="muted small" style="margin-top:-4px">Fotos y videos que mandan los clientes. Se ven al final de la tienda, mezclados con las reseñas, en una franja que pasa sola.
      Solo primer nombre y sector. Publica solo lo de miembros del Club Bakers (Términos → Fotos, videos y reseñas) o de quien te haya dado permiso.</p>
      <form id="mwForm" class="grid2" style="gap:10px;align-items:end">
        <div style="grid-column:1/-1"><label class="f" for="mwFile">Foto o video</label><input class="in" id="mwFile" type="file" accept="image/*,video/*" required></div>
        <div><label class="f" for="mwName">Primer nombre</label><input class="in" id="mwName" maxlength="20" placeholder="Gabriela"></div>
        <div><label class="f" for="mwPlace">Sector</label><input class="in" id="mwPlace" maxlength="24" placeholder="Urdesa"></div>
        <div><label class="f" for="mwCode">Pedido (opcional)</label><input class="in" id="mwCode" maxlength="12" placeholder="BS-1219"></div>
        <div><button class="btn primary" id="mwSave" type="submit">Subir al muro</button></div>
        <p class="muted small" id="mwInfo" style="grid-column:1/-1;margin:0"></p>
      </form>
    </div>
    <div class="panel">
      <h3 style="margin-top:0">En el muro (${W.items.filter((x) => x.active).length})</h3>
      <div class="mw-grid">${W.items.map(card).join("") || `<p class="muted">Todavía no hay fotos.</p>`}</div>
    </div>
    <style>
      .mw-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:12px; }
      .mw-card { border:1px solid var(--line); border-radius:14px; overflow:hidden; background:var(--surface); }
      .mw-card.off { opacity:.45; }
      .mw-card .mw-m { aspect-ratio:3/4; background:#ddd; display:block; width:100%; object-fit:cover; }
      .mw-card .mw-b { padding:8px; display:grid; gap:6px; font-size:13px; }
      .mw-card .mw-b .row { display:flex; gap:6px; flex-wrap:wrap; }
    </style>`;
  const f = $("#mwFile");
  f.onchange = () => {
    const x = f.files[0]; if (!x) return;
    $("#mwInfo").textContent = x.type.startsWith("video/")
      ? `Video de ${(x.size / 1048576).toFixed(1)} MB. Ideal: 6–10 segundos y menos de 8 MB.${x.size > 25 * 1048576 ? " Es muy pesado: recórtalo en el celular antes de subirlo." : ""}`
      : `Foto de ${(x.size / 1024).toFixed(0)} KB. Se achica sola antes de subirla.`;
  };
  $("#mwCode").onchange = fillFromOrder;
  $("#mwForm").onsubmit = (e) => { e.preventDefault(); upload(view); };
  $$("[data-mw]", view).forEach((b) => (b.onclick = () => act(view, b.dataset.mw, Number(b.dataset.id))));
}

function card(x) {
  const m = x.kind === "video"
    ? `<video class="mw-m" src="${esc(x.media_url)}" poster="${esc(x.poster_url || "")}" muted loop playsinline preload="none" onmouseenter="this.play()" onmouseleave="this.pause()"></video>`
    : `<img class="mw-m" src="${esc(x.media_url)}" alt="" loading="lazy">`;
  return `<div class="mw-card${x.active ? "" : " off"}">${m}<div class="mw-b">
    <b>${esc([x.name, x.place].filter(Boolean).join(" · ") || "Sin nombre")}</b>${x.order_code ? `<span class="muted">${esc(x.order_code)}</span>` : ""}
    <div class="row"><button class="btn small ghost" type="button" data-mw="toggle" data-id="${x.id}">${x.active ? "Ocultar" : "Mostrar"}</button>
    <button class="btn small ghost" type="button" data-mw="up" data-id="${x.id}" aria-label="Mover antes">↑</button>
    <button class="btn small ghost" type="button" data-mw="del" data-id="${x.id}">Quitar</button></div></div></div>`;
}

// Con el código del pedido se llenan solos el primer nombre y el sector (lo de antes de la primera coma de la dirección)
async function fillFromOrder() {
  const code = $("#mwCode").value.trim().toUpperCase().replace(/^BS-?/, "BS-"); if (!/^BS-\d+$/.test(code)) return;
  $("#mwCode").value = code;
  const { data } = await sb.from("orders").select("customer_name,address").eq("code", code).maybeSingle();
  if (!data) return;
  if (!$("#mwName").value) $("#mwName").value = String(data.customer_name || "").trim().split(/\s+/)[0] || "";
  if (!$("#mwPlace").value) {
    const a = String(data.address || "");
    const known = ["Samborondón", "Urdesa", "Ceibos", "Kennedy", "Alborada", "Sauces", "Garzota", "Miraflores", "Centro", "Vía a la Costa", "Puerto Santa Ana", "Salinas", "Daule", "La Aurora", "Entre Ríos", "Los Olivos", "Bellavista", "Mapasingue", "Guayacanes", "Sur"];
    $("#mwPlace").value = known.find((k) => a.toLowerCase().includes(k.toLowerCase())) || "";
  }
}

const img = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const blobOf = (c, q = 0.8) => new Promise((ok) => c.toBlob(ok, "image/webp", q));
async function shrinkImage(file, maxH = 900) {
  const url = URL.createObjectURL(file); const i = await img(url); URL.revokeObjectURL(url);
  const k = Math.min(1, maxH / i.naturalHeight, 1200 / i.naturalWidth);
  const c = document.createElement("canvas"); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
  c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
  return blobOf(c, 0.78);
}
async function videoPoster(file) {
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto";
  v.src = URL.createObjectURL(file);
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; });
  v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
  await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 1500); });
  const k = Math.min(1, 900 / v.videoHeight);
  const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  URL.revokeObjectURL(v.src);
  return { poster: await blobOf(c, 0.72), seconds: v.duration };
}

async function put(blob, ext, type) {
  const path = `${DIR}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type, cacheControl: "31536000" });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function upload(view) {
  const file = $("#mwFile").files[0]; if (!file) return;
  const btn = $("#mwSave"); btn.disabled = true; btn.textContent = "Subiendo…";
  try {
    const isVideo = file.type.startsWith("video/");
    if (isVideo && file.size > 25 * 1048576) throw new Error("El video pesa más de 25 MB. Recórtalo en el celular (6–10 segundos) y vuelve a subirlo.");
    let media_url, poster_url = null;
    if (isVideo) {
      const { poster, seconds } = await videoPoster(file);
      if (seconds > 20) toast("El video dura más de 20 s: en el muro se repite completo. Mejor uno de 6–10 s.");
      poster_url = await put(poster, "webp", "image/webp");
      media_url = await put(file, (file.name.split(".").pop() || "mp4").toLowerCase(), file.type || "video/mp4");
    } else {
      media_url = await put(await shrinkImage(file), "webp", "image/webp");
    }
    const minSort = Math.min(0, ...W.items.map((x) => x.sort)) - 1;
    const { error } = await sb.from("bakers_wall").insert({
      kind: isVideo ? "video" : "foto", media_url, poster_url,
      name: $("#mwName").value.trim() || null, place: $("#mwPlace").value.trim() || null,
      order_code: $("#mwCode").value.trim() || null, sort: minSort,
    });
    if (error) throw error;
    toast("Listo, ya está en el muro");
    renderMuro(view);
  } catch (e) {
    toast(e.message || "No se pudo subir");
    btn.disabled = false; btn.textContent = "Subir al muro";
  }
}

async function act(view, what, id) {
  const x = W.items.find((i) => i.id === id); if (!x) return;
  let r;
  if (what === "toggle") r = await sb.from("bakers_wall").update({ active: !x.active }).eq("id", id);
  if (what === "del") r = await sb.from("bakers_wall").delete().eq("id", id);
  if (what === "up") {
    const i = W.items.indexOf(x); if (i <= 0) return;
    const prev = W.items[i - 1];
    await sb.from("bakers_wall").update({ sort: prev.sort }).eq("id", x.id);
    r = await sb.from("bakers_wall").update({ sort: x.sort === prev.sort ? prev.sort + 1 : x.sort }).eq("id", prev.id);
  }
  if (r?.error) return toast(r.error.message);
  renderMuro(view);
}
