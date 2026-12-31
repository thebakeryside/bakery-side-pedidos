// Saludo de Año Nuevo de Lati: ventanita corta al abrir la tienda el 31 de diciembre de 2026 y el 1 de enero de 2027 (hora de Guayaquil).
// Sale una vez por visita, se cierra sola a los ~7 s (o con un toque) y se apaga sola el 2 de enero.
// Vista previa cualquier día: /?latito=31 o /?latito=1
(function () {
  "use strict";
  var q = new URLSearchParams(location.search), prev = { "31": "2026-12-31", "1": "2027-01-01" }[q.get("latito")];
  var local = new Date(Date.now() - 5 * 3600000).toISOString(), day = prev || local.slice(0, 10);
  var hm = prev ? "12:00" : local.slice(11, 16);
  if (day !== "2026-12-31" && day !== "2027-01-01") return;
  // quien vuelve directo a pagar, a su carrito o a armar un regalo no se interrumpe
  if (!prev && (q.has("checkout") || q.has("carrito") || q.has("regalo"))) return;
  var KEY = "tbs_lati_anio_" + day;
  try { if (!prev && sessionStorage.getItem(KEY)) return; } catch (e) {}

  var eve = day === "2026-12-31";
  var MSG = eve ? "Gracias por endulzar nuestro 2026. Que el 2027 te llegue lleno de abrazos y sueños cumplidos." : "Que este 2027 te sobren los abrazos, los sueños cumplidos y las cositas dulces.";
  var REST = eve
    ? (hm < "16:00" ? "Hoy recibimos pedidos hasta las <b>16h00</b>.<br>Mañana abrimos de <b>10h30 a 22h30</b>." : "Mañana abrimos de <b>10h30 a 22h30</b>.")
    : (hm < "22:30" ? "Hoy abrimos de <b>10h30 a 22h30</b>." : "Mañana abrimos desde las <b>8h30</b>.");
  var STAY = 7500;

  var CSS = `
.la{position:fixed;inset:0;z-index:10001;display:grid;place-items:center;padding:20px;background:rgb(15 14 30 / .6);cursor:pointer;font-family:Archivo,Arial,sans-serif;color:#1C1714;animation:laFade .25s ease both}
.la:focus{outline:0}
.la.out{opacity:0;transition:opacity .3s ease}
.la.out .la-card{transform:scale(.94);transition:transform .3s ease}
.la-card{position:relative;width:min(340px,100%);max-height:calc(100dvh - 40px);overflow:auto;border-radius:28px;background:#F6F7DE;text-align:center;box-shadow:0 24px 60px rgb(0 0 0 / .4);animation:laCard .45s cubic-bezier(.2,1.3,.4,1) both}
.la-sky{position:relative;height:318px;overflow:hidden;background:linear-gradient(180deg,#141833 0%,#2C2450 52%,#7A4058 84%,#C6795A 100%)}
.la-star{position:absolute;border-radius:50%;background:#FFF6D8;animation:laStar 1.6s ease-in-out infinite alternate}
.la-fw{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;opacity:0;animation:laFw 2.4s cubic-bezier(.1,.7,.3,1) infinite}
.la-fw svg{display:block;width:100%}
.la-hill{position:absolute;left:0;right:0;bottom:-1px;width:100%;height:46px}
.la-year{position:absolute;left:50%;top:16px;width:212px;margin-left:-106px;overflow:visible}
.la-dg{animation:laBob 2.4s ease-in-out infinite alternate}
.la-in{transform-box:fill-box;transform-origin:50% 60%;animation:laPop .55s cubic-bezier(.2,1.6,.4,1) both}
.la-old{transform-box:fill-box;transform-origin:50% 50%;animation:laOld .4s ease-in 2s both}
.la-new{transform-box:fill-box;transform-origin:50% 60%;animation:laPop .6s cubic-bezier(.2,1.8,.4,1) 2.35s both}
.la-lati{position:absolute;left:50%;bottom:10px;width:172px;height:172px;margin-left:-86px;animation:laUp .7s cubic-bezier(.2,1.35,.4,1) .15s both}
.la-shadow{position:absolute;left:24%;right:24%;bottom:-3px;height:11px;border-radius:50%;background:rgb(60 30 40 / .28)}
.la-lati img{position:absolute;inset:0;width:100%;height:100%;max-width:none}
.la-hop{position:absolute;inset:0;transform-origin:50% 100%;animation:laJump .62s cubic-bezier(.3,.6,.4,1) 2.3s 2}
.la-body{position:absolute;inset:0;transform-origin:51% 82%;animation:laDance 1.1s ease-in-out .9s infinite}
.la-leg{animation:laLegI 1.1s ease-in-out .9s infinite}
.la-leg.d{animation-name:laLegD}
.la-leg.i{transform-origin:37% 80%}.la-leg.d{transform-origin:64% 80%}
.la-arm{position:absolute;inset:0;transform-origin:22% 57%;animation:laWave .55s ease-in-out .9s infinite alternate both}
.la-pala{position:absolute;inset:0;transform-origin:79% 53%;animation:laPala .55s ease-in-out .9s infinite alternate both}
.la-face{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.la-open{animation:laOpen 4.4s linear .15s infinite both}
.la-happy{animation:laHappy 4.4s linear .15s infinite both}
.la-lid{transform-box:fill-box;transform-origin:50% 50%;animation:laBlink 4.4s linear .15s infinite}
.la-mouth{transform-box:fill-box;transform-origin:50% 0;animation:laMouth .55s ease-in-out .9s infinite alternate}
.la-spark{transform-box:fill-box;transform-origin:50% 50%;animation:laSpark .28s linear infinite alternate}
.la-spark.b{animation-duration:.19s;animation-direction:alternate-reverse}
.la-hat{position:absolute;left:45%;top:-17%;width:24%;transform:rotate(11deg);transform-origin:50% 100%;filter:drop-shadow(0 3px 2px rgb(28 23 20 / .25))}
.la-hat svg{display:block;width:100%;overflow:visible;animation:laHat .5s cubic-bezier(.3,1.5,.5,1) .65s both}
.la-blush{position:absolute;width:13%;height:10%;border-radius:50%;background:radial-gradient(closest-side,rgb(255 96 96 / .75),transparent);animation:laBlush 1.3s ease-in-out 1.6s infinite alternate both}
.la-heart{position:absolute;bottom:42%;width:18px;opacity:0;animation:laHeart 2.3s ease-out both}
.la-heart svg{display:block;width:100%}
.la-conf{position:absolute;top:-14px;border-radius:2px;animation:laConf linear infinite both}
.la-txt{padding:14px 22px 20px}
.la h2{margin:0;font-family:"Cormorant Garamond",Georgia,serif;font-style:italic;font-weight:700;font-size:clamp(32px,9.6vw,38px);line-height:1.05;color:#2C2450;animation:laText .45s ease .8s both}
.la p{margin:8px 0 0;font-size:16px;line-height:1.4;text-wrap:balance;animation:laText .45s ease .95s both}
.la .la-rest{margin-top:10px;font-size:14px;color:#5B554C;animation-delay:1.1s}
.la-btn{position:relative;overflow:hidden;width:100%;min-height:48px;margin-top:14px;padding:12px 16px;border:0;border-radius:999px;background:#1C1714;color:#F6F7DE;font:600 15px/1.2 Archivo,Arial,sans-serif;cursor:pointer;animation:laText .45s ease 1.2s both}
.la-btn:focus-visible{outline:3px solid #C68A4E;outline-offset:2px}
.la-btn i{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#F2C46D;transform-origin:0 50%;animation:laBar ${STAY}ms linear both}
@keyframes laFade{from{opacity:0}}
@keyframes laCard{from{opacity:0;transform:translateY(24px) scale(.92)}}
@keyframes laStar{from{opacity:.25}to{opacity:.95}}
@keyframes laFw{0%{opacity:0;transform:scale(.08)}12%{opacity:1}55%{opacity:1;transform:scale(1)}85%,100%{opacity:0;transform:translateY(9px) scale(1.06)}}
@keyframes laBob{from{transform:translateY(-2px)}to{transform:translateY(3px)}}
@keyframes laPop{from{opacity:0;transform:scale(.1) rotate(-18deg)}40%{opacity:1}to{opacity:1;transform:none}}
@keyframes laOld{0%{opacity:1;transform:none}45%{opacity:1;transform:scale(1.25)}100%{opacity:0;transform:scale(.1) rotate(40deg)}}
@keyframes laUp{from{transform:translateY(115%)}}
@keyframes laJump{0%,100%{transform:none}14%{transform:scale(1.07,.9)}50%{transform:translateY(-24px) scale(.96,1.05)}86%{transform:scale(1.05,.93)}}
@keyframes laDance{0%,50%,100%{transform:none}25%{transform:translate(-5px,-4px) rotate(-6deg)}75%{transform:translate(5px,-4px) rotate(6deg)}}
@keyframes laLegI{0%,50%,100%{transform:none}25%{transform:translate(-2px,0) rotate(-2deg)}75%{transform:translate(3px,-9px) rotate(20deg)}}
@keyframes laLegD{0%,50%,100%{transform:none}25%{transform:translate(-3px,-9px) rotate(-20deg)}75%{transform:translate(2px,0) rotate(2deg)}}
@keyframes laWave{from{transform:translate(-2%,-8%) rotate(-82deg)}to{transform:translate(-2%,-8%) rotate(-48deg)}}
@keyframes laPala{from{transform:translate(1%,-4%) rotate(8deg)}to{transform:translate(1%,-13%) rotate(30deg)}}
@keyframes laOpen{0%,50%{opacity:1}50.1%,96%{opacity:0}96.1%,100%{opacity:1}}
@keyframes laHappy{0%,50%{opacity:0}50.1%,96%{opacity:1}96.1%,100%{opacity:0}}
@keyframes laBlink{0%,20%,25%,100%{transform:none}22.5%{transform:scaleY(.08)}}
@keyframes laMouth{from{transform:scale(.94,.86)}to{transform:scale(1.03,1.08)}}
@keyframes laSpark{from{transform:scale(.72) rotate(0)}to{transform:scale(1.12) rotate(38deg)}}
@keyframes laHat{0%{opacity:0;transform:translateY(-110px) rotate(-30deg)}30%{opacity:1}100%{opacity:1;transform:none}}
@keyframes laBlush{from{opacity:0}to{opacity:1}}
@keyframes laHeart{0%{opacity:0;transform:translate(0,14px) scale(.3)}20%{opacity:1}65%{opacity:1}100%{opacity:0;transform:translate(var(--x),-90px) scale(1.15) rotate(var(--r))}}
@keyframes laConf{to{transform:translate(var(--x),330px) rotate(var(--r)) rotateX(540deg)}}
@keyframes laText{from{opacity:0;transform:translateY(8px)}}
@keyframes laBar{from{transform:scaleX(0)}}
@media (max-height:600px){.la-sky{height:220px}.la-year{width:150px;margin-left:-75px;top:10px}.la-lati{width:112px;height:112px;margin-left:-56px}}
@media (prefers-reduced-motion:reduce){.la,.la *{animation:none!important;transition:none!important}.la-heart,.la-conf,.la-old,.la-happy,.la-btn i{display:none}.la-arm{transform:translate(-2%,-8%) rotate(-65deg)}.la-pala{transform:translate(1%,-8%) rotate(18deg)}.la-fw{opacity:.9}}
`;
  // gorrito de fiesta: cono dorado con rayitas y pompón
  var HAT = '<svg viewBox="0 0 70 86" aria-hidden="true"><defs>' +
    '<linearGradient id="laG" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFE3A0"/><stop offset=".45" stop-color="#F2C46D"/><stop offset="1" stop-color="#B9772F"/></linearGradient>' +
    '<radialGradient id="laP" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#FBF6EC"/><stop offset="1" stop-color="#DDD2C0"/></radialGradient>' +
    '<clipPath id="laC"><path d="M35 14Q38 14 39 18L61 73Q35 86 9 73L31 18Q32 14 35 14Z"/></clipPath></defs>' +
    '<g clip-path="url(#laC)"><rect width="70" height="86" fill="url(#laG)"/><path d="M8 44L60 24M4 63L66 39M10 80L70 57" stroke="#A81F29" stroke-width="7"/><path d="M31 24L17 66" stroke="#fff" stroke-opacity=".45" stroke-width="4" stroke-linecap="round"/></g>' +
    '<path d="M9 74Q35 87 61 74" fill="none" stroke="url(#laP)" stroke-width="8" stroke-linecap="round"/><path d="M9 74Q35 87 61 74" fill="none" stroke="#FBF6EC" stroke-width="7" stroke-linecap="round"/>' +
    '<circle cx="35" cy="12" r="10" fill="url(#laP)"/></svg>';
  var HEART = function (c) { return '<svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21C5 15.500 1 11.500 1 7a6 6 0 0 1 11-3.300A6 6 0 0 1 23 7c0 4.500-4 8.500-11 14Z" fill="' + c + '"/></svg>'; };
  // globos metálicos con el año; el 31, el 6 se convierte en 7
  var YEAR = (function () {
    var D = {
      2: "M8 17C8 3 32 3 32 17C32 28 8 35 8 49H33",
      0: "M20 6C9 6 7 17 7 27.500S9 49 20 49 33 38 33 27.500 31 6 20 6Z",
      6: "M28 7C14 12 7 23 7 35C7 44 13 49 20 49S33 44 33 36 27 25 20 25 8 29 7 36",
      7: "M7 7H33C25 20 19 34 17 49"
    };
    function dg(n) {
      var a = '<path d="' + D[n] + '" fill="none" stroke-linecap="round" stroke-linejoin="round" ';
      return a + 'stroke="#7A4A1C" stroke-width="14"/>' + a + 'stroke="url(#laY)" stroke-width="11.500"/>' + a + 'stroke="#FFF8DF" stroke-opacity=".85" stroke-width="2.200" transform="translate(-2.200 -2.200)"/>';
    }
    function slot(i, inner) { return '<g transform="translate(' + (i * 46 + 4) + ' 8)"><g class="la-dg" style="animation-delay:-' + i * .7 + 's"><path d="M20 55q-5 9 0 17t0 15" fill="none" stroke="#F2C46D" stroke-opacity=".6" stroke-width="1.200"/>' + inner + "</g></g>"; }
    function pop(i, n) { return slot(i, '<g class="la-in" style="animation-delay:' + (.35 + i * .14) + 's">' + dg(n) + "</g>"); }
    return '<svg class="la-year" viewBox="0 0 186 100" aria-hidden="true"><defs><linearGradient id="laY" gradientUnits="userSpaceOnUse" x1="4" y1="0" x2="34" y2="54"><stop offset="0" stop-color="#FFEDB5"/><stop offset=".5" stop-color="#F2C46D"/><stop offset="1" stop-color="#C98A3C"/></linearGradient></defs>' +
      pop(0, 2) + pop(1, 0) + pop(2, 2) + (eve ? slot(3, '<g class="la-old"><g class="la-in" style="animation-delay:.77s">' + dg(6) + '</g></g><g class="la-new">' + dg(7) + "</g>") : pop(3, 7)) + "</svg>";
  })();
  // Lati por partes (salen de la imagen maestra), para que baile de verdad
  var DIR = "/assets/lati/", PARTS = ["cuerpo", "brazo", "palita", "pierna-i", "pierna-d"];
  function pic(n, c) { return '<img alt="" class="' + (c || "") + '" src="' + DIR + n + '.webp">'; }
  // carita: ojos abiertos con brillo que pasan a ojitos felices, y sonrisa grande
  var FACE = (function () {
    function eye(x, y) {
      return '<g class="la-lid"><ellipse cx="' + x + '" cy="' + y + '" rx="13" ry="17" fill="url(#laE)"/><ellipse cx="' + (x + 4) + '" cy="' + (y - 7) + '" rx="5" ry="5.500" fill="#fff"/><circle cx="' + (x - 4.5) + '" cy="' + (y + 7) + '" r="2.600" fill="#fff" fill-opacity=".85"/></g>';
    }
    return '<svg class="la-face" viewBox="0 0 360 360"><defs><radialGradient id="laE" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#5A3423"/><stop offset=".6" stop-color="#2E1810"/><stop offset="1" stop-color="#1F0F09"/></radialGradient>' +
      '<radialGradient id="laK"><stop offset="0" stop-color="#FF8173"/><stop offset=".7" stop-color="#FF8F80"/><stop offset="1" stop-color="#FF9C8A" stop-opacity=".75"/></radialGradient>' +
      '<clipPath id="laM2"><path d="M165 117Q187 124 209 117Q212 147 187 148Q162 147 165 117Z"/></clipPath></defs>' +
      '<ellipse cx="112" cy="135" rx="16" ry="11" fill="url(#laK)"/><ellipse cx="262" cy="135" rx="16" ry="11" fill="url(#laK)"/>' +
      '<g class="la-open">' + eye(136, 107) + eye(238, 107) + '</g>' +
      '<g class="la-happy" fill="none" stroke="#2E1810" stroke-width="7.500" stroke-linecap="round"><path d="M116 115Q122 98 136 98T156 115"/><path d="M218 115Q224 98 238 98T258 115"/></g>' +
      '<g class="la-mouth"><path d="M165 117Q187 124 209 117Q212 147 187 148Q162 147 165 117Z" fill="#3A140E"/><g clip-path="url(#laM2)"><ellipse cx="187" cy="147" rx="17" ry="12" fill="#FF7468"/><ellipse cx="183" cy="142" rx="7" ry="3" fill="#FF9C8E"/></g><path d="M165 117Q187 124 209 117Q212 147 187 148Q162 147 165 117Z" fill="none" stroke="#2E1810" stroke-width="5" stroke-linejoin="round"/></g></svg>';
  })();
  // lucecita de bengala en la mano que saluda
  var SPARK = (function () {
    function star(n, r1, r2, c, w) { for (var s = "", i = 0; i < n; i++) s += '<path d="M0 -' + r1 + "V-" + (i % 2 ? r2 : r2 * .72) + '" transform="rotate(' + i * 360 / n + ')" stroke="' + c + '" stroke-width="' + w + '" stroke-linecap="round"/>'; return s; }
    return '<svg class="la-face" viewBox="0 0 360 360"><defs><radialGradient id="laL"><stop offset="0" stop-color="#FFF6D8"/><stop offset=".35" stop-color="#FFD988" stop-opacity=".75"/><stop offset="1" stop-color="#F2C46D" stop-opacity="0"/></radialGradient></defs>' +
      '<path d="M98 178L150 92" stroke="#D9D3C8" stroke-width="4" stroke-linecap="round"/><g transform="translate(152 88)"><circle r="42" fill="url(#laL)"/><g class="la-spark">' + star(12, 9, 36, "#FFE9AE", 3) + '</g><g class="la-spark b">' + star(9, 6, 24, "#FFFFFF", 2.4) + '</g><circle r="6" fill="#fff"/></g></svg>';
  })();
  function firework(x, y, c, s, delay) {
    var r = "", i;
    for (i = 0; i < 12; i++) r += '<g transform="rotate(' + i * 30 + ' 60 60)"><path d="M60 ' + (i % 2 ? 40 : 34) + "V" + (i % 2 ? 26 : 16) + '" stroke="' + c + '" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="' + (i % 2 ? 18 : 7) + '" r="2.300" fill="#FFF6D8"/></g>';
    return '<span class="la-fw" style="left:' + x + "%;top:" + y + "%;width:" + s + "px;height:" + s + "px;margin:-" + s / 2 + "px 0 0 -" + s / 2 + "px;animation-delay:" + delay + 's"><svg viewBox="0 0 120 120">' + r + "</svg></span>";
  }

  function show() {
    // si ya hay otra ventana abierta o la persona ya está pagando, no se interrumpe
    var co = document.getElementById("checkout");
    if (document.querySelector(".la,.cel,.modal:not([hidden])") || (co && !co.hidden)) return;
    try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    var el = document.createElement("div"), i, bits = "";
    el.className = "la"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "laT"); el.setAttribute("aria-describedby", "laM");
    for (i = 0; i < 24; i++) bits += '<span class="la-star" style="left:' + Math.random() * 98 + "%;top:" + Math.random() * 62 + "%;width:" + (i % 4 ? 2 : 3) + "px;height:" + (i % 4 ? 2 : 3) + "px;animation-delay:-" + Math.random() * 3 + 's"></span>';
    bits += firework(15, 47, "#FF8A7A", 96, .5) + firework(86, 43, "#9CD3C4", 104, 1.2) + firework(10, 17, "#F2C46D", 74, 1.8) + firework(92, 14, "#FFB3C7", 78, .1);
    var cols = ["#F2C46D", "#FF7A6B", "#9CD3C4", "#FFFDF2", "#FFB3C7"], conf = "";
    for (i = 0; i < 26; i++) {
      var d = 2.8 + Math.random() * 2.4;
      conf += '<span class="la-conf" style="left:' + (i * 3.9 + Math.random() * 2) + "%;width:" + (4 + Math.random() * 3) + "px;height:" + (7 + Math.random() * 4) + "px;background:" + cols[i % 5] + ";--x:" + (Math.random() * 50 - 25) + "px;--r:" + (Math.random() * 720 - 360) + "deg;animation-duration:" + d + "s;animation-delay:" + ((eve ? 2.3 : .8) + Math.random() * d) + 's"></span>';
    }
    var hearts = [[20, "#FF7A6B", -22, 1.3], [73, "#F2C46D", 20, 1.7], [28, "#FFB3A8", -12, 2.9], [68, "#FF7A6B", 26, 3.4], [18, "#F2C46D", -18, 4.4], [75, "#FFB3A8", 14, 5]].map(function (h) {
      return '<span class="la-heart" style="left:' + h[0] + "%;--x:" + h[2] + "px;--r:" + h[2] + "deg;animation-delay:" + h[3] + 's">' + HEART(h[1]) + "</span>";
    }).join("");
    el.innerHTML = '<div class="la-card"><div class="la-sky" aria-hidden="true">' + bits + YEAR +
      '<svg class="la-hill" viewBox="0 0 340 58" preserveAspectRatio="none"><path d="M0 30Q80 4 170 16T340 22V58H0Z" fill="#FFFDF2"/><path d="M0 44Q100 26 190 38T340 36V58H0Z" fill="#F6F7DE"/></svg>' +
      '<div class="la-lati"><span class="la-shadow"></span><div class="la-hop">' + pic("pierna-i", "la-leg i") + pic("pierna-d", "la-leg d") +
      '<div class="la-body">' + pic("cuerpo") + FACE + '<div class="la-arm">' + SPARK + pic("brazo") + "</div>" + '<div class="la-pala">' + pic("palita") + '</div><span class="la-hat">' + HAT + "</span></div></div></div>" + hearts + conf +
      '</div><div class="la-txt"><h2 id="laT">¡Feliz Año Nuevo!</h2><p id="laM">' + MSG + '</p><p class="la-rest">' + REST + '</p><button type="button" class="la-btn">Ver el menú<i></i></button></div></div>';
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
    var btn = el.querySelector(".la-btn"); el.tabIndex = -1; el.focus({ preventScroll: true });
    el.addEventListener("click", close); document.addEventListener("keydown", key);
    timer = setTimeout(close, STAY);
  }

  // espera las partes de Lati: si alguna no carga, no sale nada y la tienda sigue normal
  var left = PARTS.length;
  PARTS.forEach(function (n) {
    var im = new Image();
    im.onload = function () {
      if (--left) return;
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show); else show();
    };
    im.src = DIR + n + ".webp";
  });
})();
