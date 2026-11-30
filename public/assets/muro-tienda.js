// The Bakery Side · tienda → muro "Así llegan a casa"
// Franja que pasa sola hacia un lado sin detenerse: fotos y videos de clientes (bakers_wall) con la reseña del mismo cliente si la dejó.
// No descarga nada hasta que la persona baja cerca del final; los videos solo corren mientras se ven.
import { sb, esc } from "./common.js";

const box = document.getElementById("wall");
if (box) {
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "900px 0px" });
  // el muro empieza escondido (un elemento escondido nunca "se ve"): se vigila lo que viene después, las preguntas frecuentes
  io.observe(document.getElementById("faq") || document.querySelector("footer") || document.body);
}

async function load() {
  try {
    // solo fotos y videos; la reseña aparece únicamente si ese mismo cliente la dejó (va sobre su foto). Sin sector.
    const { data } = await sb.rpc("wall_items");
    const media = data || [];
    if (!media.length) return;
    let tiles = media.map(mediaTile);
    while (tiles.length < 6) tiles = tiles.concat(media.map(mediaTile)); // con pocas fotos, se repiten para llenar la franja
    const track = box.querySelector(".wall-track");
    // la franja se repite dos veces para que el giro sea continuo (la animación va de 0 a −50 %)
    track.innerHTML = tiles.join("") + tiles.map((t) => t.replace("<figure", '<figure aria-hidden="true"')).join("");
    track.style.setProperty("--dur", `${Math.max(24, tiles.length * 4.5)}s`);
    const wa = document.getElementById("waFab")?.href;
    const cta = box.querySelector(".wall-cta a");
    if (wa && cta) { const u = new URL(wa); u.searchParams.set("text", "¡Hola! Les mando la foto de mi pedido 🤎"); cta.href = u.toString(); }
    box.hidden = false;
    playWhenVisible(track);
  } catch {}
}

function mediaTile(x) {
  const who = x.name ? esc(x.name) : "";
  const inner = x.kind === "video"
    ? `<video src="${esc(x.media_url)}" ${x.poster_url ? `poster="${esc(x.poster_url)}"` : ""} muted loop playsinline preload="none" disablepictureinpicture></video>`
    : `<img src="${esc(x.media_url)}" alt="${who ? `Pedido de ${who}` : "Pedido de un cliente"}" loading="lazy" decoding="async" onload="if(this.naturalWidth>this.naturalHeight)this.parentNode.classList.add('wide')">`;
  const rev = x.comment
    ? `<span class="wr-s" aria-label="${x.rating} de 5 estrellas">${"★★★★★".slice(0, Math.max(1, Math.min(5, x.rating || 5)))}</span><q>${esc(x.comment)}</q>`
    : "";
  const cap = who || rev ? `<figcaption${rev ? ' class="has-rev"' : ""}>${rev}${who ? `<b>${who}</b>` : ""}</figcaption>` : "";
  return `<figure class="wall-tile">${inner}${cap}</figure>`;
}
function playWhenVisible(track) {
  const vids = track.querySelectorAll("video"); if (!vids.length) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting) { v.preload = "auto"; v.play().catch(() => {}); } else v.pause();
  }), { threshold: 0.2 });
  vids.forEach((v) => io.observe(v));
}
