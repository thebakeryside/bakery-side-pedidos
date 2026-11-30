// The Bakery Side · tienda → muro "Así llegan a casa"
// Franja que pasa sola hacia un lado sin detenerse: fotos y videos de clientes (bakers_wall) mezclados con reseñas.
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
    const [m, r] = await Promise.all([
      sb.from("bakers_wall").select("kind,media_url,poster_url,name,place").eq("active", true).order("sort").order("created_at", { ascending: false }).limit(30),
      sb.rpc("review_snippets"),
    ]);
    const media = m.data || [], revs = (r.data || []).filter((x) => x.comment && x.comment.length <= 90);
    let names = new Map();
    if (revs.length) {
      const { data } = await sb.from("products").select("id,name").in("id", revs.map((x) => x.product_id));
      names = new Map((data || []).map((p) => [p.id, p.name]));
    }
    // mezcla: dos fotos o videos, una reseña, y así; si hay pocas fotos, las reseñas llenan
    const tiles = []; let ri = 0;
    media.forEach((x, i) => { tiles.push(mediaTile(x)); if (i % 2 === 1 && ri < revs.length) tiles.push(revTile(revs[ri++], names)); });
    while (ri < revs.length && tiles.length < 10) tiles.push(revTile(revs[ri++], names));
    if (!media.length || tiles.length < 4) return;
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

const cap = (x) => [x.name, x.place].filter(Boolean).map(esc).join(" · ");
function mediaTile(x) {
  const inner = x.kind === "video"
    ? `<video src="${esc(x.media_url)}" ${x.poster_url ? `poster="${esc(x.poster_url)}"` : ""} muted loop playsinline preload="none" disablepictureinpicture></video>`
    : `<img src="${esc(x.media_url)}" alt="${cap(x) ? `Pedido de ${cap(x)}` : "Pedido de un cliente"}" loading="lazy" decoding="async">`;
  return `<figure class="wall-tile">${inner}${cap(x) ? `<figcaption>${cap(x)}</figcaption>` : ""}</figure>`;
}
function revTile(x, names) {
  const who = String(x.author || "Cliente").trim().split(/\s+/)[0];
  const stars = "★★★★★".slice(0, Math.max(1, Math.min(5, x.rating || 5)));
  return `<figure class="wall-tile wall-rev"><span class="wr-s" aria-label="${x.rating} de 5 estrellas">${stars}</span>
    <blockquote>“${esc(x.comment.trim())}”</blockquote><figcaption>${esc(who)}${names.get(x.product_id) ? ` · ${esc(names.get(x.product_id))}` : ""}</figcaption></figure>`;
}
function playWhenVisible(track) {
  const vids = track.querySelectorAll("video"); if (!vids.length) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting) { v.preload = "auto"; v.play().catch(() => {}); } else v.pause();
  }), { threshold: 0.2 });
  vids.forEach((v) => io.observe(v));
}
