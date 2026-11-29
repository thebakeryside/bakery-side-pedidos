// The Bakery Side · Cocina → Recetas (modo cocina, pensado para el celular)
// - Lista de recetas de Master → Costos, SIN costos (función kitchen_recipes).
// - Lote: ×½ ×1 ×2 ×3 o "quiero N latas" → recalcula todos los ingredientes.
// - Ingredientes con check (mise en place) y pasos uno por uno, con letra grande y botones abajo.
// - Temporizadores desde el paso ("18 min"), siempre visibles arriba, con alarma y vibración.
// - La pantalla no se apaga mientras la receta está abierta (Screen Wake Lock).
import { sb, $, $$, esc, toast, fold } from "./common.js";

const R = { list: [], root: null, q: "", cur: null, f: 1, step: -1, timers: [], wake: null, tick: null, ring: null };
const LS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });

// ---------- entrada ----------
export async function renderRecipes(view) {
  R.root = view;
  view.innerHTML = `<p class="muted">Cargando recetas…</p>`;
  const { data, error } = await sb.rpc("kitchen_recipes");
  if (error || !data) { view.innerHTML = `<div class="panel"><p class="err">No se pudieron cargar las recetas${error ? ": " + esc(error.message) : ""}.</p></div>`; return; }
  R.list = data;
  R.timers = (LS("tbs_rec_timers") || []).filter((t) => t.end > Date.now() - 10 * 60000);
  drawList();
  startTick();
}

function drawList() {
  const recent = LS("tbs_rec_recent") || [];
  const f = fold(R.q);
  const rows = R.list.filter((r) => !f || fold(r.name).includes(f))
    .sort((a, b) => ((recent.indexOf(a.id) + 1 || 99) - (recent.indexOf(b.id) + 1 || 99)) || a.name.localeCompare(b.name, "es"));
  R.root.innerHTML = `
    <div class="rk-head">
      <input class="in rk-search" id="rkSearch" type="search" placeholder="Buscar receta…" value="${esc(R.q)}" autocomplete="off">
    </div>
    <div class="rk-grid">${rows.map((r) => `
      <button type="button" class="rk-card" data-rid="${r.id}">
        <b>${esc(r.name)}</b>
        <span>Rinde ${esc(fmtNum(Number(r.yield_qty)))} ${esc(r.yield_unit)}</span>
        <small>${r.ingredients.length} ingredientes · ${r.steps?.length ? `${r.steps.length} pasos` : `<em>sin pasos</em>`}</small>
      </button>`).join("") || `<p class="muted">No hay recetas que coincidan.</p>`}</div>
    <p class="muted small" style="margin-top:12px">Las recetas e ingredientes salen de Master → Costos. Los pasos se escriben aquí.</p>`;
  const s = $("#rkSearch");
  s.oninput = () => { R.q = s.value; const p = s.selectionStart; drawList(); const n = $("#rkSearch"); n.focus(); n.setSelectionRange(p, p); };
  $$("[data-rid]", R.root).forEach((b) => (b.onclick = () => openRecipe(Number(b.dataset.rid))));
}

// ---------- formato ----------
function fmtNum(n, d = 2) { return Number(n).toLocaleString("es-EC", { maximumFractionDigits: d }); }
function frac(n) {
  const w = Math.floor(n + 1e-9), r = n - w;
  const map = [[0, ""], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"], [1, ""]];
  let best = map[0], bd = 9;
  for (const m of map) { const d = Math.abs(r - m[0]); if (d < bd) { bd = d; best = m; } }
  if (bd > 0.09) return fmtNum(n, 1);
  const whole = best[0] === 1 ? w + 1 : w;
  return `${whole || (best[1] ? "" : "0")}${best[1]}`;
}
function fmtQty(q, unit) {
  if (unit === "uni") return frac(q);
  const v = q < 10 ? Math.round(q * 10) / 10 : Math.round(q);
  return `${fmtNum(v, 1)} ${unit}`;
}
const UNIT_WORD = { uni: "" };

// ---------- receta ----------
function openRecipe(id) {
  const r = R.list.find((x) => x.id === id); if (!r) return;
  R.cur = r; R.step = -1;
  const saved = LS(`tbs_rec_f_${id}`); R.f = saved && saved > 0 ? saved : 1;
  const recent = (LS("tbs_rec_recent") || []).filter((x) => x !== id); recent.unshift(id); LS("tbs_rec_recent", recent.slice(0, 8));
  let ov = $("#rk");
  if (!ov) { ov = document.createElement("div"); ov.id = "rk"; ov.className = "rk"; document.body.appendChild(ov); }
  document.body.classList.add("rk-open");
  history.pushState({ rk: 1 }, "");
  wakeOn();
  drawRecipe();
}
function closeRecipe() {
  $("#rk")?.remove(); document.body.classList.remove("rk-open");
  wakeOff(); R.cur = null; drawList();
}
window.addEventListener("popstate", () => { if (R.cur) { if (R.step >= 0) { R.step = -1; history.pushState({ rk: 1 }, ""); drawRecipe(); } else closeRecipe(); } });

const checksKey = () => `tbs_rec_chk_${R.cur.id}_${today()}`;
const getChecks = () => new Set(LS(checksKey()) || []);
const setChecks = (s) => LS(checksKey(), [...s]);

function timersBar() {
  if (!R.timers.length) return "";
  return `<div class="rk-timers">${R.timers.map((t) => {
    const left = Math.max(0, Math.round((t.end - Date.now()) / 1000));
    return `<button type="button" class="rk-timer${left === 0 ? " done" : left <= 60 ? " soon" : ""}" data-tid="${t.id}" aria-label="Temporizador ${esc(t.label)}">
      <span class="rk-tt">${left === 0 ? "¡Listo!" : clock(left)}</span><span class="rk-tl">${esc(t.label)}</span><span class="rk-tx" aria-hidden="true">✕</span></button>`;
  }).join("")}</div>`;
}
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function drawRecipe() {
  const r = R.cur, ov = $("#rk"); if (!r || !ov) return;
  if (R.step >= 0 && r.steps?.length) return drawStep();
  const chk = getChecks();
  const target = Math.round(Number(r.yield_qty) * R.f * 100) / 100;
  ov.innerHTML = `
    <header class="rk-top">
      <button type="button" class="rk-x" id="rkClose" aria-label="Cerrar">‹ Recetas</button>
      <span class="rk-wake" id="rkWake">${R.wake ? "☀️ Pantalla encendida" : ""}</span>
    </header>
    ${timersBar()}
    <div class="rk-body">
      <h1 class="rk-title">${esc(r.name)}</h1>
      <div class="rk-batch">
        <div class="rk-mult">${[0.5, 1, 2, 3].map((m) => `<button type="button" data-mult="${m}" aria-pressed="${Math.abs(R.f - m) < 1e-6}">${m === 0.5 ? "½" : m}×</button>`).join("")}</div>
        <label class="rk-want">Quiero <input id="rkWant" inputmode="decimal" value="${esc(fmtNum(target))}"> ${esc(r.yield_unit)}</label>
      </div>
      <h2 class="rk-sub">Ingredientes <small>${chk.size ? `${chk.size} de ${r.ingredients.length} listos` : "toca cuando ya lo pesaste"}</small></h2>
      <ul class="rk-ing">${r.ingredients.map((i, k) => `
        <li><button type="button" data-ing="${k}" aria-pressed="${chk.has(k)}"><span class="rk-q">${esc(fmtQty(Number(i.qty) * R.f, i.unit))}</span><span class="rk-n">${esc(i.name)}</span></button></li>`).join("")}</ul>
      ${chk.size ? `<button type="button" class="rk-link" id="rkUncheck">Desmarcar todo</button>` : ""}
      ${r.notes ? `<details class="rk-notes"><summary>Notas de la receta</summary><p>${esc(r.notes)}</p></details>` : ""}
      <h2 class="rk-sub">Pasos</h2>
      ${r.steps?.length
        ? `<ol class="rk-steps">${r.steps.map((s, k) => `<li><button type="button" data-goto="${k}">${esc(s.t)}${s.min ? ` <em>⏱ ${fmtNum(s.min)} min</em>` : ""}</button></li>`).join("")}</ol>`
        : `<p class="rk-empty">Esta receta aún no tiene pasos. Escríbelos una vez y quedan para siempre.</p>`}
      <button type="button" class="rk-link" id="rkEdit">${r.steps?.length ? "✏️ Editar pasos" : "✏️ Escribir pasos"}</button>
    </div>
    <footer class="rk-bar">
      ${r.steps?.length ? `<button type="button" class="rk-go" id="rkStart">Empezar a cocinar ▶</button>` : `<button type="button" class="rk-go" id="rkEdit2">✏️ Escribir pasos</button>`}
    </footer>`;
  $("#rkClose").onclick = () => history.back();
  $$("[data-mult]", ov).forEach((b) => (b.onclick = () => setF(Number(b.dataset.mult))));
  const w = $("#rkWant");
  w.onchange = () => { const n = Number(String(w.value).replace(",", ".")); if (n > 0) setF(n / Number(r.yield_qty)); else w.value = fmtNum(target); };
  w.onfocus = () => w.select();
  $$("[data-ing]", ov).forEach((b) => (b.onclick = () => {
    const s = getChecks(), k = Number(b.dataset.ing); s.has(k) ? s.delete(k) : s.add(k); setChecks(s);
    if (navigator.vibrate) navigator.vibrate(15); drawRecipe();
  }));
  $("#rkUncheck")?.addEventListener("click", () => { setChecks(new Set()); drawRecipe(); });
  $$("[data-goto]", ov).forEach((b) => (b.onclick = () => { R.step = Number(b.dataset.goto); drawRecipe(); }));
  $("#rkStart")?.addEventListener("click", () => { unlockAudio(); R.step = 0; drawRecipe(); });
  $("#rkEdit").onclick = openEditor; $("#rkEdit2")?.addEventListener("click", openEditor);
  wireTimers(ov);
}
function setF(f) { R.f = Math.round(f * 10000) / 10000; LS(`tbs_rec_f_${R.cur.id}`, R.f); drawRecipe(); }

// ingredientes que se mencionan en el texto del paso
function stepIngredients(text) {
  const t = ` ${fold(text).replace(/[^a-z0-9ñ ]/g, " ")} `;
  const ings = R.cur.ingredients;
  const first = (n) => fold(n).split(/\s+/)[0];
  return ings.filter((i) => {
    const full = fold(i.name);
    if (t.includes(` ${full} `) || t.includes(` ${full}s `)) return true;
    const w = first(i.name);
    if (w.length < 4) return false;
    const unique = ings.filter((x) => first(x.name) === w).length === 1;
    return unique && (t.includes(` ${w} `) || t.includes(` ${w}s `) || t.includes(` ${w}es `));
  });
}
// tiempo del paso: el campo min o lo que diga el texto ("18 min", "1 hora", "20 a 25 minutos")
function stepMinutes(s) {
  if (Number(s.min) > 0) return Number(s.min);
  const m = String(s.t || "").match(/(\d+(?:[.,]\d+)?)\s*(?:(?:a|-|–)\s*\d+(?:[.,]\d+)?\s*)?(min|minutos?|h|horas?)\b/i);
  if (!m) return 0;
  const n = Number(m[1].replace(",", "."));
  return /^h/i.test(m[2]) ? n * 60 : n;
}

function drawStep() {
  const r = R.cur, ov = $("#rk"), n = r.steps.length, s = r.steps[R.step];
  const mins = stepMinutes(s), ings = stepIngredients(s.t);
  const label = `${r.name} · paso ${R.step + 1}`;
  const running = R.timers.find((t) => t.label === label);
  ov.innerHTML = `
    <header class="rk-top">
      <button type="button" class="rk-x" id="rkBack" aria-label="Ver receta completa">‹ Receta</button>
      <span class="rk-prog">Paso ${R.step + 1} de ${n}${R.f !== 1 ? ` · lote ${esc(fmtNum(R.f))}×` : ""}</span>
    </header>
    <div class="rk-dots" aria-hidden="true">${r.steps.map((_, k) => `<i class="${k < R.step ? "d" : k === R.step ? "on" : ""}"></i>`).join("")}</div>
    ${timersBar()}
    <div class="rk-stepbox" id="rkTap">
      <p class="rk-steptext">${esc(s.t)}</p>
      ${ings.length ? `<div class="rk-stepings">${ings.map((i) => `<span><b>${esc(fmtQty(Number(i.qty) * R.f, i.unit))}</b> ${esc(i.name)}</span>`).join("")}</div>` : ""}
      ${mins ? `<button type="button" class="rk-tstart${running ? " on" : ""}" id="rkTimer">${running ? `⏱ Corriendo · ${clock(Math.max(0, Math.round((running.end - Date.now()) / 1000)))}` : `⏱ Iniciar ${fmtNum(mins)} min`}</button>` : ""}
      ${R.step === n - 1 ? `<p class="rk-last">Último paso 🎉</p>` : ""}
    </div>
    <footer class="rk-bar two">
      <button type="button" class="rk-prev" id="rkPrev"${R.step === 0 ? " disabled" : ""}>◀ Anterior</button>
      <button type="button" class="rk-go" id="rkNext">${R.step === n - 1 ? "Terminar ✓" : "Siguiente ▶"}</button>
    </footer>
    <button type="button" class="rk-ingbtn" id="rkIngs">🥣 Ingredientes</button>`;
  $("#rkBack").onclick = () => { R.step = -1; drawRecipe(); };
  $("#rkPrev").onclick = () => go(-1);
  $("#rkNext").onclick = () => go(1);
  $("#rkTimer")?.addEventListener("click", (e) => { e.stopPropagation(); if (!running) addTimer(label, mins); });
  $("#rkIngs").onclick = showIngsSheet;
  // tocar el lado derecho del texto = siguiente; deslizar a los lados = cambiar paso
  const box = $("#rkTap");
  box.onclick = (e) => { if (e.target.closest("button")) return; const x = e.clientX / window.innerWidth; if (x > 0.6) go(1); else if (x < 0.25) go(-1); };
  let sx = null;
  box.ontouchstart = (e) => { sx = e.touches[0].clientX; };
  box.ontouchend = (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); };
  wireTimers(ov);
}
function go(d) {
  const n = R.cur.steps.length;
  if (d > 0 && R.step === n - 1) { R.step = -1; toast(`${R.cur.name}: ¡terminada! 🎉`); drawRecipe(); return; }
  R.step = Math.max(0, Math.min(n - 1, R.step + d));
  if (navigator.vibrate) navigator.vibrate(10);
  drawRecipe();
}
document.addEventListener("keydown", (e) => {
  if (!R.cur || R.step < 0 || /input|textarea/i.test(e.target.tagName)) return;
  if (["ArrowRight", " ", "PageDown"].includes(e.key)) { e.preventDefault(); go(1); }
  else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); go(-1); }
});

function showIngsSheet() {
  const r = R.cur, chk = getChecks();
  const sh = document.createElement("div"); sh.className = "rk-sheet";
  sh.innerHTML = `<div class="rk-sheet-in"><div class="rk-sheet-h"><b>Ingredientes${R.f !== 1 ? ` · ${esc(fmtNum(R.f))}×` : ""}</b><button type="button" class="rk-x" data-close>Cerrar</button></div>
    <ul class="rk-ing">${r.ingredients.map((i, k) => `<li><button type="button" data-ing="${k}" aria-pressed="${chk.has(k)}"><span class="rk-q">${esc(fmtQty(Number(i.qty) * R.f, i.unit))}</span><span class="rk-n">${esc(i.name)}</span></button></li>`).join("")}</ul></div>`;
  sh.onclick = (e) => {
    if (e.target === sh || e.target.closest("[data-close]")) return sh.remove();
    const b = e.target.closest("[data-ing]"); if (!b) return;
    const s = getChecks(), k = Number(b.dataset.ing); s.has(k) ? s.delete(k) : s.add(k); setChecks(s);
    b.setAttribute("aria-pressed", s.has(k));
  };
  $("#rk").appendChild(sh);
}

// ---------- temporizadores ----------
function addTimer(label, mins) {
  unlockAudio();
  R.timers.push({ id: String(Date.now()), label, end: Date.now() + mins * 60000, rung: false });
  LS("tbs_rec_timers", R.timers);
  toast(`⏱ ${fmtNum(mins)} min: ${label}`);
  drawRecipe();
}
function wireTimers(root) {
  $$("[data-tid]", root).forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const t = R.timers.find((x) => x.id === b.dataset.tid); if (!t) return;
    const left = t.end - Date.now();
    if (left > 0 && !confirm(`¿Quitar el temporizador "${t.label}"?`)) return;
    R.timers = R.timers.filter((x) => x !== t); LS("tbs_rec_timers", R.timers); stopRing(); drawRecipe();
  }));
}
function startTick() {
  clearInterval(R.tick);
  R.tick = setInterval(() => {
    if (!R.timers.length) return;
    let due = null;
    for (const t of R.timers) if (!t.rung && t.end <= Date.now()) { t.rung = true; due = t; }
    if (due) { LS("tbs_rec_timers", R.timers); ring(due); }
    // actualiza solo los números, sin redibujar la pantalla
    $$("[data-tid]").forEach((b) => {
      const t = R.timers.find((x) => x.id === b.dataset.tid); if (!t) return;
      const left = Math.max(0, Math.round((t.end - Date.now()) / 1000));
      b.querySelector(".rk-tt").textContent = left === 0 ? "¡Listo!" : clock(left);
      b.classList.toggle("done", left === 0); b.classList.toggle("soon", left > 0 && left <= 60);
    });
    const tb = $("#rkTimer.on"); if (tb && R.cur) {
      const t = R.timers.find((x) => x.label === `${R.cur.name} · paso ${R.step + 1}`);
      if (t) tb.textContent = `⏱ Corriendo · ${clock(Math.max(0, Math.round((t.end - Date.now()) / 1000)))}`;
    }
    if (!$("#rk") && R.timers.length) drawListTimers();
  }, 1000);
}
function drawListTimers() {
  // en la lista de recetas también se ven los temporizadores
  let bar = $("#rkListTimers", R.root);
  if (R.root?.dataset.on !== "recetas") return;
  if (!bar) { bar = document.createElement("div"); bar.id = "rkListTimers"; R.root.prepend(bar); }
  if (bar) { bar.innerHTML = timersBar(); wireTimers(bar); }
}
let AC = null;
function unlockAudio() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); AC.resume?.(); } catch {} }
function ring(t) {
  stopRing();
  const beep = () => {
    try {
      unlockAudio(); const o = AC.createOscillator(), g = AC.createGain();
      o.type = "square"; o.frequency.value = 880; g.gain.value = 0.2; o.connect(g); g.connect(AC.destination);
      o.start(); o.stop(AC.currentTime + 0.25);
    } catch {}
    if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  };
  beep(); R.ring = setInterval(beep, 1200);
  const al = document.createElement("div"); al.className = "rk-alarm"; al.id = "rkAlarm";
  al.innerHTML = `<div><b>⏰ ¡Tiempo!</b><p>${esc(t.label)}</p><button type="button" class="rk-go">Listo, apagar</button></div>`;
  al.onclick = () => { stopRing(); R.timers = R.timers.filter((x) => x !== t); LS("tbs_rec_timers", R.timers); if (R.cur) drawRecipe(); };
  document.body.appendChild(al);
  setTimeout(stopRing, 120000); // no suena para siempre
}
function stopRing() { clearInterval(R.ring); R.ring = null; $("#rkAlarm")?.remove(); }

// ---------- pantalla encendida ----------
async function wakeOn() {
  try { if ("wakeLock" in navigator) { R.wake = await navigator.wakeLock.request("screen"); R.wake.addEventListener?.("release", () => { R.wake = null; const w = $("#rkWake"); if (w) w.textContent = ""; }); } } catch { R.wake = null; }
  const w = $("#rkWake"); if (w) w.textContent = R.wake ? "☀️ Pantalla encendida" : "";
}
function wakeOff() { try { R.wake?.release(); } catch {} R.wake = null; }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && R.cur && !R.wake) wakeOn(); });

// ---------- editor de pasos ----------
function openEditor() {
  const r = R.cur, ov = $("#rk");
  const text = (r.steps || []).map((s) => s.t).join("\n");
  ov.innerHTML = `
    <header class="rk-top"><button type="button" class="rk-x" id="rkCancel">‹ Cancelar</button><span class="rk-prog">${esc(r.name)}</span></header>
    <div class="rk-body">
      <h1 class="rk-title" style="font-size:26px">Pasos</h1>
      <p class="muted">Un paso por línea. Si el paso tiene tiempo, escríbelo (por ejemplo <b>"Hornear a 180 °C por 18 min"</b>) y sale el botón del temporizador. Si nombras un ingrediente (harina, mantequilla…), el paso muestra su cantidad.</p>
      <textarea class="in rk-ta" id="rkTa" rows="12" placeholder="Precalentar el horno a 180 °C&#10;Cremar la mantequilla con el azúcar morena 3 min&#10;Agregar los huevos de uno en uno&#10;Hornear 12 min">${esc(text)}</textarea>
      <p class="err" id="rkErr"></p>
    </div>
    <footer class="rk-bar"><button type="button" class="rk-go" id="rkSave">Guardar pasos</button></footer>`;
  $("#rkCancel").onclick = () => drawRecipe();
  $("#rkSave").onclick = async () => {
    const steps = $("#rkTa").value.split("\n").map((l) => l.replace(/^\s*(\d+[.)-]|[-•*])\s*/, "").trim()).filter(Boolean)
      .map((t) => { const m = stepMinutes({ t }); return m ? { t, min: m } : { t }; });
    const b = $("#rkSave"); b.disabled = true;
    const { error } = await sb.rpc("save_recipe_steps", { rid: r.id, s: steps });
    b.disabled = false;
    if (error) { $("#rkErr").textContent = "No se pudo guardar: " + error.message; return; }
    r.steps = steps; toast(`${steps.length} pasos guardados`); drawRecipe();
  };
}
