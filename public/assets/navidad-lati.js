// Saludo de Navidad de Lati: ventanita corta al abrir la tienda el 24 y el 25 de diciembre (hora de Guayaquil).
// Sale una vez por visita, se cierra sola a los ~6 s (o con un toque) y se apaga sola el 26.
// Vista previa cualquier día: /?latito=24 o /?latito=25
(function () {
  "use strict";
  var q = new URLSearchParams(location.search), prev = q.get("latito");
  var day = /^2[45]$/.test(prev || "") ? "2026-12-" + prev : new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  if (day !== "2026-12-24" && day !== "2026-12-25") return;
  // quien vuelve directo a pagar, a su carrito o a armar un regalo no se interrumpe
  if (!prev && (q.has("checkout") || q.has("carrito") || q.has("regalo"))) return;
  var KEY = "tbs_lati_navidad_" + day;
  try { if (!prev && sessionStorage.getItem(KEY)) return; } catch (e) {}

  var eve = day === "2026-12-24";
  var MSG = eve ? "Que tu Nochebuena esté llena de abrazos, risas y cositas dulces." : "Que hoy te sobren los abrazos, las risas y las cositas dulces.";
  var REST = eve ? "Hoy y mañana descansamos en familia." : "Hoy descansamos en familia.";
  var STAY = 6500;

  var CSS = `
.ln{position:fixed;inset:0;z-index:10001;display:grid;place-items:center;padding:20px;background:rgb(28 23 20 / .55);cursor:pointer;font-family:Archivo,Arial,sans-serif;color:#1C1714;animation:lnFade .25s ease both}
.ln:focus{outline:0}
.ln.out{opacity:0;transition:opacity .3s ease}
.ln.out .ln-card{transform:scale(.94);transition:transform .3s ease}
.ln-card{position:relative;width:min(340px,100%);max-height:calc(100dvh - 40px);overflow:auto;border-radius:28px;background:#F6F7DE;text-align:center;box-shadow:0 24px 60px rgb(0 0 0 / .35);animation:lnCard .45s cubic-bezier(.2,1.3,.4,1) both}
.ln-sky{position:relative;height:270px;overflow:hidden;background:radial-gradient(75% 70% at 50% 62%,#8A3A2C 0%,#5E241D 55%,#43170F 100%)}
.ln-wire{position:absolute;inset:0 0 auto;width:100%;height:52px}
.ln-wire circle{animation:lnGlow 1.4s ease-in-out infinite alternate}
.ln-wire circle:nth-of-type(even){animation-delay:.7s}
.ln-hill{position:absolute;left:0;right:0;bottom:-1px;width:100%;height:58px}
.ln-flake{position:absolute;top:-10px;border-radius:50%;background:#FFFDF2;animation:lnSnow linear infinite}
.ln-lati{position:absolute;left:50%;bottom:16px;width:190px;height:190px;margin-left:-95px;animation:lnUp .7s cubic-bezier(.2,1.35,.4,1) .15s both}
.ln-shadow{position:absolute;left:24%;right:24%;bottom:-3px;height:11px;border-radius:50%;background:rgb(94 36 29 / .28)}
.ln-hop{position:absolute;inset:0;transform-origin:50% 100%;animation:lnHop .5s ease-in-out .95s 2}
.ln-sway{position:absolute;inset:0;transform-origin:50% 100%;animation:lnSway 2.6s ease-in-out 2s infinite}
.ln-sway>img{display:block;width:100%;height:100%;object-fit:contain}
.ln-hat{position:absolute;left:45%;top:-15%;width:43%;transform:rotate(13deg);transform-origin:40% 90%;filter:drop-shadow(0 3px 2px rgb(28 23 20 / .25))}
.ln-hat svg{display:block;width:100%;overflow:visible;animation:lnHat .5s cubic-bezier(.3,1.5,.5,1) .65s both}
.ln-blush{position:absolute;width:13%;height:10%;border-radius:50%;background:radial-gradient(closest-side,rgb(255 96 96 / .75),transparent);animation:lnBlush 1.3s ease-in-out 1.6s infinite alternate both}
.ln-heart{position:absolute;bottom:52%;width:20px;opacity:0;animation:lnHeart 2.3s ease-out both}
.ln-heart svg{display:block;width:100%}
.ln-txt{padding:14px 24px 20px}
.ln h2{margin:0;font-family:"Cormorant Garamond",Georgia,serif;font-style:italic;font-weight:700;font-size:39px;line-height:1.05;color:#A81F29;animation:lnText .45s ease .8s both}
.ln p{margin:8px 0 0;font-size:16px;line-height:1.4;text-wrap:balance;animation:lnText .45s ease .95s both}
.ln .ln-rest{margin-top:10px;font-size:14px;color:#5B554C;animation-delay:1.1s}
.ln-btn{position:relative;overflow:hidden;width:100%;min-height:48px;margin-top:14px;padding:12px 16px;border:0;border-radius:999px;background:#1C1714;color:#F6F7DE;font:600 15px/1.2 Archivo,Arial,sans-serif;cursor:pointer;animation:lnText .45s ease 1.2s both}
.ln-btn:focus-visible{outline:3px solid #C68A4E;outline-offset:2px}
.ln-btn i{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#F2C46D;transform-origin:0 50%;animation:lnBar ${STAY}ms linear both}
@keyframes lnFade{from{opacity:0}}
@keyframes lnCard{from{opacity:0;transform:translateY(24px) scale(.92)}}
@keyframes lnUp{from{transform:translateY(115%)}}
@keyframes lnHop{0%,100%{transform:none}15%{transform:scale(1.04,.95)}50%{transform:translateY(-15px) scale(.98,1.03)}85%{transform:scale(1.03,.97)}}
@keyframes lnSway{0%,100%{transform:none}25%{transform:rotate(-3.5deg)}75%{transform:rotate(3.5deg)}}
@keyframes lnHat{0%{opacity:0;transform:translateY(-110px) rotate(-30deg)}30%{opacity:1}100%{opacity:1;transform:none}}
@keyframes lnBlush{from{opacity:0}to{opacity:1}}
@keyframes lnHeart{0%{opacity:0;transform:translate(0,14px) scale(.3)}20%{opacity:1}65%{opacity:1}100%{opacity:0;transform:translate(var(--x),-110px) scale(1.15) rotate(var(--r))}}
@keyframes lnSnow{to{transform:translate(var(--x),290px)}}
@keyframes lnGlow{from{opacity:.45}to{opacity:1}}
@keyframes lnText{from{opacity:0;transform:translateY(8px)}}
@keyframes lnBar{from{transform:scaleX(0)}}
@media (max-height:560px){.ln-sky{height:200px}.ln-lati{width:140px;height:140px;margin-left:-70px}}
@media (prefers-reduced-motion:reduce){.ln,.ln *{animation:none!important;transition:none!important}.ln-heart,.ln-flake,.ln-btn i{display:none}}
`;
  var HAT = '<svg viewBox="0 0 100 78" aria-hidden="true"><defs>' +
    '<linearGradient id="lnR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#EE4B4F"/><stop offset=".55" stop-color="#C9252E"/><stop offset="1" stop-color="#8E1520"/></linearGradient>' +
    '<radialGradient id="lnW" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#FBF6EC"/><stop offset="1" stop-color="#DDD2C0"/></radialGradient>' +
    '<linearGradient id="lnB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#FBF6EC"/><stop offset="1" stop-color="#DDD2C0"/></linearGradient></defs>' +
    '<path d="M11 60C13 32 27 8 49 6C71 4 88 18 92 40C84 33 77 33 73 38C78 45 80 52 81 60Z" fill="url(#lnR)"/>' +
    '<path d="M73 38C68 29 61 24 53 23" stroke="#8E1520" stroke-opacity=".45" stroke-width="3" fill="none" stroke-linecap="round"/>' +
    '<path d="M24 40C28 26 36 16 46 13" stroke="#fff" stroke-opacity=".4" stroke-width="5" fill="none" stroke-linecap="round"/>' +
    '<rect x="4" y="54" width="84" height="20" rx="10" fill="url(#lnB)"/><circle cx="91" cy="45" r="10" fill="url(#lnW)"/></svg>';
  var HEART = function (c) { return '<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21C5 15.500 1 11.500 1 7a6 6 0 0 1 11-3.300A6 6 0 0 1 23 7c0 4.500-4 8.500-11 14Z" fill="' + c + '"/></svg>'; };
  var WIRE = (function () {
    var cols = ["#F2C46D", "#FF7A6B", "#9CC7A4", "#FFFDF2"], pts = [[18, 17], [58, 28], [100, 32], [142, 29], [182, 18], [222, 29], [264, 32], [306, 27], [340, 16]], s = "";
    pts.forEach(function (p, i) { s += '<circle cx="' + p[0] + '" cy="' + (p[1] + 5) + '" r="5" fill="' + cols[i % 4] + '"/>'; });
    return '<svg class="ln-wire" viewBox="0 0 360 52" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M-4 8Q90 52 180 14Q270 52 364 8" fill="none" stroke="#2B0F0A" stroke-width="2"/>' + s + "</svg>";
  })();

  function show() {
    // si ya hay otra ventana abierta o la persona ya está pagando, no se interrumpe
    var co = document.getElementById("checkout");
    if (document.querySelector(".ln,.cel,.modal:not([hidden])") || (co && !co.hidden)) return;
    try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    var el = document.createElement("div"), i, bits = "";
    el.className = "ln"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "lnT"); el.setAttribute("aria-describedby", "lnM");
    for (i = 0; i < 22; i++) {
      var z = 3 + Math.random() * 5, d = 3 + Math.random() * 3;
      bits += '<span class="ln-flake" style="left:' + (i * 4.6 + Math.random() * 3) + "%;width:" + z + "px;height:" + z + "px;opacity:" + (0.5 + Math.random() * 0.5) + ";--x:" + (Math.random() * 40 - 20) + "px;animation-duration:" + d + "s;animation-delay:-" + Math.random() * d + 's"></span>';
    }
    var hearts = [[20, "#FF7A6B", -22, 1.3], [73, "#F2C46D", 20, 1.7], [30, "#FFB3A8", -12, 2.5], [66, "#FF7A6B", 26, 3], [18, "#F2C46D", -18, 3.8], [75, "#FFB3A8", 14, 4.3]].map(function (h) {
      return '<span class="ln-heart" style="left:' + h[0] + "%;--x:" + h[2] + "px;--r:" + h[2] + "deg;animation-delay:" + h[3] + 's">' + HEART(h[1]) + "</span>";
    }).join("");
    el.innerHTML = '<div class="ln-card"><div class="ln-sky" aria-hidden="true">' + WIRE + bits +
      '<svg class="ln-hill" viewBox="0 0 340 58" preserveAspectRatio="none"><path d="M0 30Q80 4 170 16T340 22V58H0Z" fill="#FFFDF2"/><path d="M0 44Q100 26 190 38T340 36V58H0Z" fill="#F6F7DE"/></svg>' +
      '<div class="ln-lati"><span class="ln-shadow"></span><div class="ln-hop"><div class="ln-sway"><img alt="" width="190" height="190" src="' + img.src + '">' +
      '<span class="ln-blush" style="left:25.500%;top:33%"></span><span class="ln-blush" style="left:67%;top:36%"></span><span class="ln-hat">' + HAT + "</span></div></div></div>" + hearts +
      '</div><div class="ln-txt"><h2 id="lnT">¡Feliz Navidad!</h2><p id="lnM">' + MSG + '</p><p class="ln-rest">' + REST + ' Agenda tu antojo desde el <b>sábado 26</b>.</p><button type="button" class="ln-btn">Ver el menú<i></i></button></div></div>';
    var back = document.activeElement, done = false, timer;
    function close() {
      if (done) return; done = true; clearTimeout(timer);
      document.removeEventListener("keydown", key);
      el.classList.add("out");
      if (back && back.focus && back !== document.body) back.focus({ preventScroll: true });
      setTimeout(function () { el.remove(); st.remove(); }, 320);
    }
    function key(e) { if (e.key === "Escape") close(); else if (e.key === "Tab") { e.preventDefault(); btn.focus(); } }
    document.body.appendChild(el);
    var btn = el.querySelector(".ln-btn"); el.tabIndex = -1; el.focus({ preventScroll: true });
    el.addEventListener("click", close); document.addEventListener("keydown", key);
    timer = setTimeout(close, STAY);
  }

  // espera la imagen de Lati: si no carga, no sale nada y la tienda sigue normal
  var img = new Image();
  img.onload = function () {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show); else show();
  };
  img.src = "/assets/lati/lati.webp";
})();
