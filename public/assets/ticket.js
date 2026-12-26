// Ticket de la cuenta como imagen (para mandar por WhatsApp): marca TBS, crema y tinta, Bebas Neue + Archivo.
// t = { code?, name?, lines: [{ q, name, note?, price, was? }], subtotal, ship: { label, amount?, was? }, total, deposit?, balance?, when? }
const C = { crema: "#F6F7DE", tinta: "#1C1714", tostado: "#C68A4E", gris: "#6E655C", linea: "#DCD8C2" };
const W = 1080, PAD = 72;
const moneyT = (n) => `$${Number(n || 0).toFixed(2)}`;

function img(src) {
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}
// corta el texto en líneas que caben en el ancho
function wrap(ctx, text, max) {
  const words = String(text).split(/\s+/), out = []; let cur = "";
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur); return out;
}

export async function ticketBlob(t) {
  try { await Promise.all([document.fonts.load('400 60px "Bebas Neue"'), document.fonts.load('400 34px "Archivo"'), document.fonts.load('700 34px "Archivo"')]); } catch {}
  const logo = await img("/assets/brand/tbs-crema.svg");
  const BEB = '"Bebas Neue", Impact, sans-serif', ARC = '"Archivo", system-ui, sans-serif';
  const meas = document.createElement("canvas").getContext("2d");
  const descW = W - PAD * 2 - 220;
  // primero medimos el alto
  meas.font = `400 36px ${ARC}`;
  const rows = t.lines.map((l) => ({ ...l, wrapped: wrap(meas, `${l.q} ${l.name}`, descW) }));
  const HEAD = 330, rowsH = rows.reduce((s, r) => s + 34 + r.wrapped.length * 46 + (r.note ? 38 : 0) + 34, 0);
  const extra = 2 + (t.iva ? 1 : 0) + (t.deposit != null ? 2 : 0);
  // ahorro: precios especiales de las líneas + lo que le regalamos del envío
  const shipSaved = t.ship.was > (t.ship.amount || 0) ? t.ship.was - (t.ship.amount || 0) : 0;
  const saved = t.lines.reduce((s, l) => s + (l.was > l.price ? l.was - l.price : 0), 0) + shipSaved;
  const H = HEAD + 150 + 110 + rowsH + extra * 76 + (shipSaved ? 40 : 0) + (saved > 0.005 ? 76 : 0) + 150 + (t.when ? 60 : 0) + (t.ship.amount === undefined ? 70 : 0) + 230;

  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  x.fillStyle = C.crema; x.fillRect(0, 0, W, H);

  // cabecera tinta con el logo
  x.fillStyle = C.tinta; x.fillRect(0, 0, W, HEAD);
  if (logo) { const lh = 120, lw = lh * 390.2 / 210.8; x.drawImage(logo, (W - lw) / 2, 62, lw, lh); }
  x.fillStyle = C.tostado; x.textAlign = "center"; x.font = `400 44px ${BEB}`;
  x.fillText("¡QUÉ DULCE!", W / 2, 240);
  x.fillStyle = "rgba(246,247,222,.7)"; x.font = `400 26px ${ARC}`;
  x.fillText("Postres y regalos a domicilio · Guayaquil y Samborondón", W / 2, 290);

  // título
  let y = HEAD + 96;
  x.textAlign = "left"; x.fillStyle = C.tinta; x.font = `400 64px ${BEB}`;
  x.fillText("DETALLE DE SU PEDIDO", PAD, y);
  x.textAlign = "right"; x.fillStyle = C.tostado; x.font = `400 44px ${BEB}`;
  if (t.code) x.fillText(t.code, W - PAD, y);
  y += 52;
  x.textAlign = "left"; x.fillStyle = C.gris; x.font = `400 30px ${ARC}`;
  const fecha = new Date().toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Guayaquil" });
  x.fillText(t.name ? `Para ${t.name} · ${fecha}` : fecha, PAD, y);

  // encabezado de la tabla
  y += 84;
  x.fillStyle = C.tostado; x.font = `400 36px ${BEB}`;
  x.fillText("DESCRIPCIÓN", PAD, y); x.textAlign = "right"; x.fillText("PRECIO", W - PAD, y);
  y += 26; x.fillStyle = C.tinta; x.fillRect(PAD, y, W - PAD * 2, 3);

  const dash = (yy) => { x.save(); x.strokeStyle = C.linea; x.lineWidth = 2; x.setLineDash([10, 8]); x.beginPath(); x.moveTo(PAD, yy); x.lineTo(W - PAD, yy); x.stroke(); x.restore(); };
  for (const r of rows) {
    y += 34;
    x.textAlign = "left"; x.fillStyle = C.tinta; x.font = `400 36px ${ARC}`;
    r.wrapped.forEach((ln, i) => { y += 46; if (i === 0) { x.font = `700 36px ${ARC}`; x.fillText(String(r.q), PAD, y); const qw = x.measureText(`${r.q} `).width; x.font = `400 36px ${ARC}`; x.fillText(ln.slice(String(r.q).length + 1), PAD + qw, y); } else x.fillText(ln, PAD, y); });
    const yl = y - (r.wrapped.length - 1) * 46;
    x.textAlign = "right"; x.font = `600 36px ${ARC}`; x.fillStyle = C.tinta; x.fillText(moneyT(r.price), W - PAD, yl);
    if (r.note) {
      y += 38; x.textAlign = "left"; x.font = `400 26px ${ARC}`; x.fillStyle = C.tostado; x.fillText(r.note, PAD, y);
      if (r.was) { x.textAlign = "right"; x.fillStyle = C.gris; const s = moneyT(r.was); x.fillText(s, W - PAD, y); const sw = x.measureText(s).width; x.fillRect(W - PAD - sw, y - 9, sw, 2); }
    }
    y += 34; dash(y);
  }

  // totales
  const row = (label, val, opt = {}) => {
    y += 76; x.textAlign = "left"; x.fillStyle = opt.color || C.tinta; x.font = opt.font || `400 34px ${ARC}`; x.fillText(label, PAD, y);
    x.textAlign = "right"; x.fillText(val, W - PAD, y);
  };
  row("Subtotal", moneyT(t.subtotal));
  row(t.ship.label, t.ship.amount === undefined ? "Por confirmar" : t.ship.amount == null ? "" : t.ship.amount === 0 ? "¡Gratis! 🎁" : moneyT(t.ship.amount));
  if (shipSaved) {
    // precio normal del envío tachado, a la izquierda del valor que paga
    const val = t.ship.amount === 0 ? "¡Gratis! 🎁" : moneyT(t.ship.amount);
    x.font = `400 34px ${ARC}`; const vw = x.measureText(val).width;
    x.font = `400 30px ${ARC}`; x.fillStyle = C.gris; x.textAlign = "right";
    const s = moneyT(t.ship.was), sw = x.measureText(s).width, sx = W - PAD - vw - 18;
    x.fillText(s, sx, y); x.fillRect(sx - sw, y - 10, sw, 2);
    y += 40; x.textAlign = "left"; x.fillStyle = C.tostado; x.font = `400 26px ${ARC}`;
    x.fillText(t.ship.amount === 0 ? "Le regalamos el envío 🎁" : `Le regalamos ${moneyT(shipSaved)} del envío 🎁`, PAD, y);
  }
  if (saved > 0.005) row("Usted ahorra", moneyT(saved), { color: C.tostado, font: `700 34px ${ARC}` });
  if (t.iva) row("IVA 15 %", moneyT(t.iva));
  if (t.deposit != null) { row("Anticipo para reservar", moneyT(t.deposit), { font: `700 34px ${ARC}` }); row("Saldo el día del evento", moneyT(t.balance)); }

  // total destacado
  y += 50;
  x.fillStyle = C.tinta; const bh = 120; x.beginPath(); x.roundRect(PAD - 20, y, W - (PAD - 20) * 2, bh, 22); x.fill();
  x.fillStyle = C.crema; x.textAlign = "left"; x.font = `400 56px ${BEB}`; x.fillText(t.ship.amount === undefined ? "PRODUCTOS" : "TOTAL A PAGAR", PAD + 16, y + 80);
  x.fillStyle = C.tostado; x.textAlign = "right"; x.font = `400 76px ${BEB}`; x.fillText(moneyT(t.deposit != null ? t.deposit : t.total), W - PAD - 16, y + 86);
  if (t.ship.amount === undefined) { y += bh + 44; x.textAlign = "center"; x.fillStyle = C.gris; x.font = `400 28px ${ARC}`; x.fillText("+ envío según su ubicación (envíenos su ubicación por WhatsApp)", W / 2, y); y -= bh + 44; }
  y += bh;
  if (t.ship.amount === undefined) y += 70;
  if (t.when) { y += 60; x.textAlign = "center"; x.fillStyle = C.tinta; x.font = `600 30px ${ARC}`; x.fillText(t.when, W / 2, y); }

  // pie con borde de ticket
  y += 92;
  x.textAlign = "center"; x.fillStyle = C.tinta; x.font = `400 32px ${ARC}`;
  x.fillText("Gracias por endulzar su día con nosotros 🤎", W / 2, y);
  y += 50; x.fillStyle = C.gris; x.font = `400 26px ${ARC}`;
  x.fillText("thebakeryside.com  ·  @thebakeryside", W / 2, y);
  // dientes de ticket abajo
  x.fillStyle = C.tinta; const z = 24;
  x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= W / z; i++) { x.lineTo(i * z + z / 2, H - 16); x.lineTo((i + 1) * z, H); } x.closePath(); x.fill();

  return new Promise((ok) => cv.toBlob(ok, "image/png"));
}

// Solo el costo de envío (cuando el cliente pregunta "¿cuánto es el delivery?" antes de elegir)
// e = { fee, km, free?, place? }
export async function envioBlob(e) {
  try { await Promise.all([document.fonts.load('400 60px "Bebas Neue"'), document.fonts.load('400 34px "Archivo"'), document.fonts.load('700 34px "Archivo"')]); } catch {}
  const logo = await img("/assets/brand/tbs-crema.svg");
  const BEB = '"Bebas Neue", Impact, sans-serif', ARC = '"Archivo", system-ui, sans-serif';
  const H = 1080, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  x.fillStyle = C.crema; x.fillRect(0, 0, W, H);
  x.fillStyle = C.tinta; x.fillRect(0, 0, W, 300);
  if (logo) { const lh = 110, lw = lh * 390.2 / 210.8; x.drawImage(logo, (W - lw) / 2, 60, lw, lh); }
  x.fillStyle = "rgba(246,247,222,.7)"; x.textAlign = "center"; x.font = `400 26px ${ARC}`;
  x.fillText("Postres y regalos a domicilio · Guayaquil y Samborondón", W / 2, 240);
  x.fillStyle = C.tostado; x.font = `400 64px ${BEB}`; x.fillText("COSTO DE ENVÍO", W / 2, 420);
  x.fillStyle = C.tinta; x.font = `400 230px ${BEB}`;
  x.fillText(e.free ? "¡GRATIS!" : moneyT(e.fee), W / 2, 640);
  x.fillStyle = C.gris; x.font = `400 34px ${ARC}`;
  x.fillText(`Hasta su ubicación · ${Number(e.km || 0).toFixed(1)} km`, W / 2, 720);
  if (e.place) { x.font = `400 28px ${ARC}`; wrap(x, e.place, W - PAD * 2).slice(0, 2).forEach((l, i) => x.fillText(l, W / 2, 776 + i * 38)); }
  x.fillStyle = C.tinta; x.font = `400 32px ${ARC}`;
  x.fillText("Escríbanos qué postres desea y le pasamos el total 🤎", W / 2, 920);
  x.fillStyle = C.gris; x.font = `400 26px ${ARC}`; x.fillText("thebakeryside.com  ·  @thebakeryside", W / 2, 975);
  x.fillStyle = C.tinta; const z = 24;
  x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= W / z; i++) { x.lineTo(i * z + z / 2, H - 16); x.lineTo((i + 1) * z, H); } x.closePath(); x.fill();
  return new Promise((ok) => cv.toBlob(ok, "image/png"));
}

// Celular: abre el menú de compartir (WhatsApp → chat). Compu: copia la imagen para pegarla en WhatsApp Web; si no se puede, la descarga.
export async function shareTicket(blob, name = "cuenta-the-bakery-side.png", toast = () => {}) {
  const file = new File([blob], name, { type: "image/png" });
  const touch = matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "share"; } catch (e) { if (e.name === "AbortError") return "cancel"; }
  }
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); toast("Imagen copiada. En el chat de WhatsApp presione Ctrl + V (o Cmd + V)."); return "copy"; } catch {}
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast("Imagen descargada. Adjúntela en el chat de WhatsApp."); return "download";
}
