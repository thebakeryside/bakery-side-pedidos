// Animación de «¡Pedido confirmado!» (propuesta 14 dic, inspirada en la de PedidosYa):
// Lati (la mascota, imagen maestra tal cual) cae, da dos saltitos, se dibuja el check, caen grageas y pasa el trineo. Toca para seguir.
// Si la imagen no carga, vuelve la latita con lacito dibujada.
const CSS = `
.cel{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:radial-gradient(120% 80% at 50% 30%,#FFFDF2 0%,#F6F7DE 60%,#EFE9CF 100%);overflow:hidden;font-family:Archivo,Arial,sans-serif;color:#1C1714;cursor:pointer;animation:celIn .35s ease both}
.cel.out{animation:celOut .45s ease forwards}
.cel-in{display:grid;justify-items:center;gap:10px;text-align:center;padding:24px;position:relative;z-index:2}
.cel-can{width:120px;height:150px;animation:celDrop .9s cubic-bezier(.2,1.4,.4,1) .15s both}
.cel-lati{display:block;width:180px;height:180px;animation:celDrop .9s cubic-bezier(.2,1.4,.4,1) .15s both}
.cel-lati img{display:block;width:100%;height:100%;object-fit:contain;transform-origin:50% 100%;animation:celHop .5s ease-in-out 1.15s 2 both}
@keyframes celHop{0%,100%{transform:none}35%{transform:translateY(-16px) scale(.98,1.03)}70%{transform:translateY(0) scale(1.03,.97)}}
.cel-check{width:56px;height:56px;margin:-44px 0 0 120px;animation:celPop .4s cubic-bezier(.2,1.6,.4,1) 1s both}
.cel-check circle{fill:#2E7D4F}
.cel-check path{fill:none;stroke:#fff;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:40;stroke-dashoffset:40;animation:celDraw .45s ease 1.25s forwards}
.cel h2{margin:8px 0 0;font-family:"Bebas Neue",Impact,sans-serif;font-weight:400;font-size:42px;line-height:.95;letter-spacing:.5px;animation:celUp .5s ease 1.4s both}
.cel p{margin:0;font-size:15px;color:#5B554C;max-width:300px;animation:celUp .5s ease 1.6s both}
.cel .cel-code{font-weight:700;color:#5E241D}
.cel small{margin-top:14px;font-size:12px;color:#8A8377;animation:celUp .5s ease 2.4s both}
.cel-prog{display:block;width:120px;height:3px;margin:8px auto 0;border-radius:3px;background:rgb(28 23 20 / .1);overflow:hidden;animation:celUp .5s ease 2.4s both}
.cel-prog i{display:block;height:100%;width:0;background:#5E241D;border-radius:3px;animation:celProg 2.8s linear 2.4s forwards}
@keyframes celProg{to{width:100%}}
.cel-sled{position:absolute;bottom:12%;left:-140px;width:120px;z-index:1;animation:celSled 3.2s ease-in-out 1.7s forwards}
.cel-bit{position:absolute;top:-20px;width:8px;height:14px;border-radius:3px;z-index:1;animation:celFall linear forwards}
@keyframes celIn{from{opacity:0}to{opacity:1}}
@keyframes celOut{to{opacity:0;transform:scale(1.03)}}
@keyframes celDrop{0%{transform:translateY(-60vh) rotate(-12deg)}70%{transform:translateY(6px) rotate(3deg)}100%{transform:none}}
@keyframes celPop{from{transform:scale(0)}to{transform:scale(1)}}
@keyframes celDraw{to{stroke-dashoffset:0}}
@keyframes celUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes celSled{to{left:calc(100% + 140px)}}
@keyframes celFall{to{transform:translateY(110vh) rotate(540deg)}}
@media (prefers-reduced-motion:reduce){.cel *,.cel{animation:none!important}.cel-check path{stroke-dashoffset:0}.cel-bit,.cel-sled{display:none}}
`;
const CAN = `<svg class="cel-can" viewBox="0 0 120 150" aria-hidden="true">
  <rect x="26" y="20" width="68" height="18" rx="5" fill="#2B221D"/>
  <rect x="18" y="34" width="84" height="112" rx="16" fill="#EDE7DA"/>
  <rect x="22" y="58" width="76" height="30" fill="#F2E9D8"/><rect x="22" y="88" width="76" height="52" rx="10" fill="#C98F4B"/>
  <rect x="50" y="44" width="20" height="94" rx="3" fill="#F6F7DE"/>
  <text x="60" y="80" text-anchor="middle" font-family="Bebas Neue, Impact, sans-serif" font-size="18" fill="#1C1714">T</text>
  <text x="60" y="98" text-anchor="middle" font-family="Bebas Neue, Impact, sans-serif" font-size="18" fill="#1C1714">B</text>
  <text x="60" y="116" text-anchor="middle" font-family="Bebas Neue, Impact, sans-serif" font-size="18" fill="#1C1714">S</text>
  <path d="M60 22 C44 4 30 10 38 22 Z M60 22 C76 4 90 10 82 22 Z" fill="#B3202A"/><circle cx="60" cy="22" r="5" fill="#8E1C24"/>
  <path d="M57 25 L50 40 M63 25 L70 40" stroke="#B3202A" stroke-width="4" stroke-linecap="round"/></svg>`;
const LATI = `<span class="cel-lati" aria-hidden="true"><img src="/assets/lati/lati.webp" alt="" width="180" height="180" decoding="async"></span>`;
const CHECK = `<svg class="cel-check" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30"/><path d="M19 33 l9 9 l17 -19"/></svg>`;
const SLED = `<svg class="cel-sled" viewBox="0 0 120 60" aria-hidden="true"><path d="M8 48 h96 a8 8 0 0 0 8 -8" fill="none" stroke="#5E241D" stroke-width="4" stroke-linecap="round"/><path d="M22 48 v-6 M88 48 v-6" stroke="#5E241D" stroke-width="4"/><path d="M14 42 h82 l-8 -22 h-58 z" fill="#B3202A"/><rect x="40" y="6" width="22" height="16" rx="3" fill="#F2C46D"/><rect x="62" y="10" width="16" height="12" rx="3" fill="#3E6B4F"/><path d="M51 6v16M40 14h22" stroke="#B3202A" stroke-width="3"/></svg>`;

// Campanita al confirmar (14 dic): se sintetiza en el navegador (sin archivo), suave y corta.
// A: dos notas (Do6 → Sol6). B: tres notas (Mi6 → Sol#6 → Si6), la elegida por Boris (14 dic). ?sonido=a para oír la otra.
const NOTAS = { a: [[1046.5, 0, 0.9], [1568.0, 0.11, 0.75]], b: [[1318.5, 0, 0.8], [1661.2, 0.07, 0.7], [1975.5, 0.14, 0.65]],
  // «paso»: cuando el pedido avanza un paso. Las dos últimas notas de la B, más bajito (sutil)
  paso: [[1661.2, 0, 0.38], [1975.5, 0.08, 0.32]] };
// Desbloquea el audio con el primer toque en la página (el celular solo deja sonar después de un toque)
export function desbloquearSonido() {
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC && !window.__tbsAC) window.__tbsAC = new AC(); window.__tbsAC?.resume?.(); } catch {}
  return window.__tbsAC?.state === "running";
}
export const sonidoListo = () => window.__tbsAC?.state === "running";
export function campanita(cual, delay = 0) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    // si la página ya "desbloqueó" el audio con un toque (tienda.js al tocar Pagar), se usa ese
    const own = !window.__tbsAC, ctx = window.__tbsAC || new AC(); if (ctx.state === "suspended") ctx.resume?.();
    const master = ctx.createGain(); master.gain.value = 0.16;
    // eco suave
    const dl = ctx.createDelay(1); dl.delayTime.value = 0.19; const fb = ctx.createGain(); fb.gain.value = 0.22; const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3200;
    master.connect(ctx.destination); master.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(ctx.destination);
    const t0 = ctx.currentTime + delay + 0.02;
    for (const [f, at, amp] of NOTAS[cual] || NOTAS.b) {
      for (const [m, a, tau] of [[1, 1, 0.42], [2, 0.16, 0.22], [3, 0.05, 0.12], [4.2, 0.02, 0.06]]) {
        const o = ctx.createOscillator(), g = ctx.createGain(), s = t0 + at;
        o.type = "sine"; o.frequency.value = f * m;
        g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(amp * a, s + 0.004); g.gain.setTargetAtTime(0, s + 0.004, tau);
        o.connect(g); g.connect(master); o.start(s); o.stop(s + 2);
      }
    }
    if (own) setTimeout(() => ctx.close?.(), (delay + 3) * 1000);
  } catch {}
}
// «Crack» al agregar la Cracked Franuí (14 dic, v3, como el cracked latte en lata de plástico):
// la cucharita golpea la capa («tok» hueco de plástico, sin brillo de vidrio) y la capa de chocolate cruje en granitos.
// Todo filtrado entre 250 Hz y 3,8 kHz para que no suene a vidrio.
export function crack() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = window.__tbsAC || (window.__tbsAC = new AC()); ctx.resume?.();
    const sr = ctx.sampleRate, len = Math.floor(sr * 0.32), buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    const T0 = Math.floor(sr * 0.005);
    // 1) tok de plástico
    for (let i = 0; i < sr * 0.08 && T0 + i < len; i++) {
      const t = i / sr;
      d[T0 + i] += ((Math.sin(2 * Math.PI * 420 * t) * 0.8 + Math.sin(2 * Math.PI * 930 * t) * 0.35) * Math.exp(-t / 0.014) + (Math.random() * 2 - 1) * Math.exp(-t / 0.004) * 0.9) * 0.7;
    }
    // 2) la capa cruje: ~70 granitos en 0–160 ms, cada vez más suaves
    const beta = () => { const u = Math.random(), v = Math.random(); return Math.min(u ** (1 / 1.2) / (u ** (1 / 1.2) + v ** (1 / 3.5)), 1); };
    for (let k = 0; k < 70; k++) {
      const tt = 0.004 + beta() * 0.16, a = Math.max(0, 1 - tt / 0.2) ** 1.5 * (0.25 + Math.random() * 0.75);
      const L = Math.floor(sr * (0.0015 + Math.random() * 0.0045)), j0 = T0 + Math.floor(tt * sr);
      for (let i = 0; i < L && j0 + i < len; i++) d[j0 + i] += (Math.random() * 2 - 1) * Math.exp(-i / (L / 3)) * a;
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 250;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3800;
    const g = ctx.createGain(); g.gain.value = 0.28;
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination); src.start();
  } catch {}
}
export function celebrar({ name = "", code = "", line = "Ya lo estamos preparando con mucho cariño." } = {}) {
  if (document.querySelector(".cel")) return Promise.resolve();
  if (!document.getElementById("celCss")) { const st = document.createElement("style"); st.id = "celCss"; st.textContent = CSS; document.head.append(st); }
  const el = document.createElement("div");
  el.className = "cel"; el.setAttribute("role", "dialog"); el.setAttribute("aria-live", "assertive");
  el.setAttribute("aria-label", "Pedido confirmado");
  const first = String(name).trim().split(/\s+/)[0];
  el.innerHTML = `<div class="cel-in">${LATI}${CHECK}<h2>¡Pedido confirmado${first ? `,<br>${first.replace(/[<>&]/g, "")}` : ""}!</h2><p>${line}${code ? `<br><span class="cel-code">Pedido ${String(code).replace(/[<>&]/g, "")}</span>` : ""}</p><small>Te llevamos al estado de tu pedido…</small><span class="cel-prog" aria-hidden="true"><i></i></span></div>${SLED}`;
  const cols = ["#B3202A", "#F2C46D", "#3E6B4F", "#C68A4E", "#fff"];
  for (let i = 0; i < 46; i++) {
    const b = document.createElement("span"); b.className = "cel-bit";
    b.style.cssText = `left:${Math.random() * 100}%;background:${cols[i % cols.length]};animation-duration:${2.2 + Math.random() * 2.2}s;animation-delay:${0.9 + Math.random() * 1.2}s;transform:rotate(${Math.random() * 180}deg)`;
    el.append(b);
  }
  // sin la imagen de Lati (no cargó), vuelve la latita dibujada
  const li = el.querySelector(".cel-lati img");
  if (li) li.onerror = () => { li.parentElement.outerHTML = CAN; };
  document.body.append(el);
  try { navigator.vibrate?.([30, 60, 30]); } catch {}
  // suena cuando aparece el check (≈ 1 s)
  campanita(new URLSearchParams(location.search).get("sonido") === "a" ? "a" : "b", 1.0);
  return new Promise((resolve) => {
    let done = false;
    const close = () => { if (done) return; done = true; el.classList.add("out"); setTimeout(() => { el.remove(); resolve(); }, 450); };
    el.addEventListener("click", close);
    setTimeout(close, 5200);
  });
}
