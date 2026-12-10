// The Bakery Side — RIDE (representación impresa del comprobante electrónico) de factura, en PDF.
// Contenido según la ficha técnica del SRI (offline): datos del emisor, número, autorización, ambiente, emisión,
// clave de acceso con código de barras, comprador, detalle, subtotales por tarifa, forma de pago e información adicional.
// Diseño con los colores de la marca (tinta, crema, tostado) y el logo.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "npm:pdf-lib@1.17.1";

// Logo TBS en crema sobre fondo tinta (PNG pequeño)
export const LOGO_PNG_B64 = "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";

// ---------- Code 128 (C para los pares de dígitos, B para el último si el total es impar) ----------
const P = "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(" ");
export function code128Digits(d: string) {
  const vals: number[] = [105];
  let i = 0;
  for (; i + 1 < d.length; i += 2) vals.push(Number(d.slice(i, i + 2)));
  if (i < d.length) { vals.push(100); vals.push(d.charCodeAt(i) - 32); }
  let sum = vals[0];
  for (let k = 1; k < vals.length; k++) sum += vals[k] * k;
  vals.push(sum % 103, 106);
  return vals.map((v) => P[v]).join("");
}

// ---------- colores de la marca ----------
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const TINTA = hex("#1C1714"), CACAO = hex("#554741"), CREMA = hex("#F6F7DE"), TOSTADO = hex("#C68A4E"), LINEA = hex("#E6E1D3"), CREMA2 = hex("#FBFBEF");

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const unit = (n: number) => n.toFixed(Math.abs(Math.round(n * 100) - n * 100) > 1e-6 ? 4 : 2);
// Helvetica estándar solo entiende WinAnsi: se cambian los caracteres que no tiene
const safe = (s: string) => String(s ?? "").replace(/[“”]/g, '"').replace(/[‘’´]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
function wrap(text: string, font: PDFFont, size: number, maxW: number) {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const t = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
      else {
        if (line) out.push(line);
        line = word;
        while (font.widthOfTextAtSize(line, size) > maxW) { let k = line.length; while (k > 1 && font.widthOfTextAtSize(line.slice(0, k), size) > maxW) k--; out.push(line.slice(0, k)); line = line.slice(k); }
      }
    }
    out.push(line);
  }
  return out;
}

export const FORMAS_PAGO: Record<string, string> = {
  "01": "Sin utilizacion del sistema financiero", "15": "Compensacion de deudas", "16": "Tarjeta de debito",
  "17": "Dinero electronico", "18": "Tarjeta prepago", "19": "Tarjeta de credito",
  "20": "Otros con utilizacion del sistema financiero", "21": "Endoso de titulos",
};
const TIPO_ID: Record<string, string> = { "04": "RUC", "05": "Cedula", "06": "Pasaporte", "07": "Consumidor final", "08": "ID exterior" };

export type RideData = {
  emisor: { ruc: string; razonSocial: string; nombreComercial?: string; dirMatriz: string; dirEstablecimiento?: string; obligadoContabilidad: boolean; contribuyenteEspecial?: string | null; rimpe?: string | null; agenteRetencion?: string | null };
  numero: string; claveAcceso: string; numeroAutorizacion?: string | null; fechaAutorizacion?: string | null;
  ambiente: "1" | "2"; fechaEmision: string; // dd/mm/aaaa
  comprador: { tipo: string; identificacion: string; razonSocial: string; direccion?: string };
  lineas: { codigo?: string; descripcion: string; cantidad: number; precioUnitario: number; descuento: number; base: number }[];
  base15: number; base0?: number; iva15: number; descuento: number; total: number; propina?: number;
  pagos: { formaPago: string; total: number }[];
  infoAdicional: Record<string, string>;
  gastoPersonal?: string | null; // rubro informativo para el cliente (p. ej. "Alimentacion")
};

function fechaHora(iso?: string | null) {
  if (!iso) return "";
  const l = new Date(new Date(iso).getTime() - 5 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(l.getUTCDate())}/${p(l.getUTCMonth() + 1)}/${l.getUTCFullYear()} ${p(l.getUTCHours())}:${p(l.getUTCMinutes())}:${p(l.getUTCSeconds())}`;
}

export async function rideFactura(d: RideData) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Factura ${d.numero}`); pdf.setAuthor(d.emisor.nombreComercial || d.emisor.razonSocial); pdf.setCreator("The Bakery Side");
  const F = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(Uint8Array.from(atob(LOGO_PNG_B64), (c) => c.charCodeAt(0)));
  const W = 595.28, H = 841.89, M = 30, TW = W - 2 * M;
  let page = pdf.addPage([W, H]);

  const T = (pg: PDFPage, s: string, x: number, y: number, size = 8, font: PDFFont = F, color: RGB = TINTA) => pg.drawText(safe(s), { x, y, size, font, color });
  const TR = (pg: PDFPage, s: string, xr: number, y: number, size = 8, font: PDFFont = F, color: RGB = TINTA) => T(pg, s, xr - font.widthOfTextAtSize(safe(s), size), y, size, font, color);
  const rect = (pg: PDFPage, x: number, y: number, w: number, h: number, fill?: RGB, border?: RGB, bw = 0.8) =>
    pg.drawRectangle({ x, y, width: w, height: h, ...(fill ? { color: fill } : {}), ...(border ? { borderColor: border, borderWidth: bw } : {}) });
  const label = (pg: PDFPage, s: string, x: number, y: number) => T(pg, s.toUpperCase(), x, y, 6.5, B, CACAO);

  // Marca de agua en pruebas (sin validez tributaria)
  const marca = (pg: PDFPage) => {
    if (d.ambiente !== "1") return;
    pg.drawText("PRUEBAS - SIN VALIDEZ TRIBUTARIA", { x: 70, y: 260, size: 34, font: B, color: TOSTADO, opacity: 0.12, rotate: { type: "degrees" as any, angle: 35 } as any });
  };

  // ----- Banda superior: logo + tipo y número del comprobante -----
  const bandH = 86;
  rect(page, 0, H - bandH, W, bandH, TINTA);
  const lw = 112, lh = lw * logo.height / logo.width;
  page.drawImage(logo, { x: M, y: H - bandH / 2 - lh / 2, width: lw, height: lh });
  TR(page, "FACTURA", W - M, H - 38, 24, B, CREMA);
  TR(page, `No. ${d.numero}`, W - M, H - 56, 11, B, TOSTADO);
  TR(page, `R.U.C. ${d.emisor.ruc}`, W - M, H - 72, 9, F, CREMA);
  rect(page, 0, H - bandH - 3, W, 3, TOSTADO);

  // ----- Tarjetas: emisor (izquierda) y autorización (derecha) -----
  const gap = 10, colW = (TW - gap) / 2, cardTop = H - bandH - 16;
  const eRows: [string, string[]][] = [];
  const iw = colW - 26;
  eRows.push(["Razon social", wrap(d.emisor.razonSocial, B, 8.5, iw)]);
  if (d.emisor.nombreComercial) eRows.push(["Nombre comercial", wrap(d.emisor.nombreComercial, F, 8, iw)]);
  eRows.push(["Direccion matriz", wrap(d.emisor.dirMatriz, F, 7.5, iw)]);
  if (d.emisor.dirEstablecimiento) eRows.push(["Direccion establecimiento", wrap(d.emisor.dirEstablecimiento, F, 7.5, iw)]);
  if (d.emisor.contribuyenteEspecial) eRows.push(["Contribuyente especial Nro.", [d.emisor.contribuyenteEspecial]]);
  eRows.push(["Obligado a llevar contabilidad", [d.emisor.obligadoContabilidad ? "SI" : "NO"]]);
  if (d.emisor.agenteRetencion) eRows.push(["Agente de retencion Resolucion No.", [d.emisor.agenteRetencion]]);
  if (d.emisor.rimpe) eRows.push(["Regimen", wrap(d.emisor.rimpe, B, 7.5, iw)]);
  const rowsH = (rows: [string, string[]][]) => rows.reduce((h, [, v]) => h + 9 + v.length * 10 + 4, 0);
  const aRows: [string, string[]][] = [
    ["Numero de autorizacion", wrap(d.numeroAutorizacion || "(pendiente)", F, 7.2, iw)],
    ["Fecha y hora de autorizacion", [fechaHora(d.fechaAutorizacion) || "(pendiente)"]],
    ["Ambiente", [d.ambiente === "2" ? "PRODUCCION" : "PRUEBAS"]],
    ["Emision", ["NORMAL"]],
    ["Clave de acceso", []],
  ];
  const cardH = Math.max(rowsH(eRows), rowsH(aRows) + 52) + 14;
  const drawRows = (rows: [string, string[]][], x: number, yTop: number) => {
    let y = yTop - 14;
    for (const [k, v] of rows) {
      label(page, k, x + 10, y); y -= 10;
      v.forEach((s, i) => T(page, s, x + 10, y - i * 10, k === "Razon social" ? 8.5 : 7.8, k === "Razon social" ? B : F));
      y -= v.length * 10 + 4;
    }
    return y;
  };
  rect(page, M, cardTop - cardH, colW, cardH, CREMA2, LINEA);
  drawRows(eRows, M, cardTop);
  const ax = M + colW + gap;
  rect(page, ax, cardTop - cardH, colW, cardH, undefined, LINEA);
  const yb = drawRows(aRows, ax, cardTop);
  // código de barras de la clave de acceso
  const bars = code128Digits(d.claveAcceso).split("").map(Number);
  const unitW = (colW - 20) / bars.reduce((a, b) => a + b, 0);
  let bx = ax + 10;
  bars.forEach((wd, k) => { if (k % 2 === 0) page.drawRectangle({ x: bx, y: yb - 26, width: wd * unitW, height: 30, color: TINTA }); bx += wd * unitW; });
  T(page, d.claveAcceso, ax + 10 + (colW - 20 - F.widthOfTextAtSize(d.claveAcceso, 6.8)) / 2, yb - 36, 6.8);

  // ----- Cliente -----
  let y = cardTop - cardH - 12;
  const dir = d.comprador.direccion ? wrap(d.comprador.direccion, F, 7.8, TW - 130) : [];
  const cH = 44 + (dir.length ? dir.length * 10 + 2 : 0);
  rect(page, M, y - cH, TW, cH, undefined, LINEA);
  rect(page, M, y - cH, 3, cH, TOSTADO);
  label(page, "Cliente - Razon social / Nombres y apellidos", M + 12, y - 12);
  T(page, d.comprador.razonSocial, M + 12, y - 23, 9, B);
  label(page, `Identificacion (${TIPO_ID[d.comprador.tipo] ?? d.comprador.tipo})`, M + TW * 0.58, y - 12);
  T(page, d.comprador.identificacion, M + TW * 0.58, y - 23, 8.5);
  label(page, "Fecha de emision", M + TW * 0.82, y - 12);
  T(page, d.fechaEmision, M + TW * 0.82, y - 23, 8.5);
  if (dir.length) { label(page, "Direccion", M + 12, y - 36); dir.forEach((s, i) => T(page, s, M + 70, y - 36 - i * 10, 7.8)); }
  T(page, "Guia de remision: -", M + TW * 0.58, y - 36, 7, F, CACAO);
  y -= cH + 12;

  // ----- Detalle -----
  const cols = [{ t: "Cod.", w: 46 }, { t: "Cant.", w: 40, r: true }, { t: "Descripcion", w: 0 }, { t: "P. unitario", w: 64, r: true }, { t: "Descuento", w: 56, r: true }, { t: "Precio total", w: 64, r: true }];
  cols[2].w = TW - cols.reduce((a, c) => a + c.w, 0);
  const header = (pg: PDFPage, yh: number) => {
    rect(pg, M, yh - 18, TW, 18, TINTA);
    let x = M; for (const c of cols) { c.r ? TR(pg, c.t, x + c.w - 6, yh - 12, 7.5, B, CREMA) : T(pg, c.t, x + 6, yh - 12, 7.5, B, CREMA); x += c.w; }
    return yh - 18;
  };
  y = header(page, y);
  d.lineas.forEach((l, idx) => {
    const desc = wrap(l.descripcion, F, 8, cols[2].w - 12);
    const rowH = Math.max(17, desc.length * 10 + 7);
    if (y - rowH < 230) { page = pdf.addPage([W, H]); y = header(page, H - M); }
    if (idx % 2 === 1) rect(page, M, y - rowH, TW, rowH, CREMA2);
    const vals = [l.codigo ?? "", l.cantidad % 1 ? l.cantidad.toFixed(2) : String(l.cantidad), "", unit(l.precioUnitario), money(l.descuento), money(l.base)];
    let x = M;
    cols.forEach((c, k) => {
      if (k === 2) desc.forEach((s, i) => T(page, s, x + 6, y - 11.5 - i * 10, 8));
      else c.r ? TR(page, vals[k], x + c.w - 6, y - 11.5, 8, k === 5 ? B : F) : T(page, vals[k], x + 6, y - 11.5, 7.5, F, CACAO);
      x += c.w;
    });
    page.drawLine({ start: { x: M, y: y - rowH }, end: { x: M + TW, y: y - rowH }, thickness: 0.5, color: LINEA });
    y -= rowH;
  });
  y -= 14;

  // ----- Totales (derecha) -----
  const rightW = 212, rx = M + TW - rightW, leftW = TW - rightW - 14;
  const totals: [string, number][] = [
    ["Subtotal 15%", d.base15], ["Subtotal 0%", d.base0 ?? 0], ["Subtotal no objeto de IVA", 0], ["Subtotal exento de IVA", 0],
    ["Subtotal sin impuestos", d.base15 + (d.base0 ?? 0)], ["Total descuento", d.descuento], ["ICE", 0], ["IVA 15%", d.iva15], ["IRBPNR", 0], ["Propina", d.propina ?? 0],
  ];
  const needH = totals.length * 13 + 30;
  if (y - needH < M + 40) { page = pdf.addPage([W, H]); y = H - M; }
  let ty = y;
  rect(page, rx, ty - totals.length * 13 - 6, rightW, totals.length * 13 + 6, undefined, LINEA);
  ty -= 3;
  for (const [k, v] of totals) { T(page, k, rx + 10, ty - 9.5, 7.8, F, CACAO); TR(page, money(v), rx + rightW - 10, ty - 9.5, 7.8); ty -= 13; }
  ty -= 3;
  rect(page, rx, ty - 24, rightW, 24, TINTA);
  T(page, "VALOR TOTAL", rx + 10, ty - 15.5, 9, B, CREMA);
  TR(page, `$ ${money(d.total)}`, rx + rightW - 10, ty - 16, 12, B, TOSTADO);
  const totalsBottom = ty - 24;

  // ----- Información adicional y forma de pago (izquierda) -----
  let ly = y;
  const ia = Object.entries(d.infoAdicional).filter(([, v]) => String(v ?? "").trim());
  const iaLines: [string, string][] = [];
  for (const [k, v] of ia) wrap(v, F, 7.8, leftW - 104).forEach((s, i) => iaLines.push([i ? "" : k, s]));
  const iaH = 22 + iaLines.length * 11 + 4;
  rect(page, M, ly - iaH, leftW, iaH, CREMA2, LINEA);
  label(page, "Informacion adicional", M + 10, ly - 13);
  iaLines.forEach(([k, v], i) => { if (k) T(page, k, M + 10, ly - 26 - i * 11, 7.8, B); T(page, v, M + 96, ly - 26 - i * 11, 7.8); });
  ly -= iaH + 10;
  rect(page, M, ly - 16, leftW, 16, TINTA);
  T(page, "Forma de pago", M + 10, ly - 11, 7.5, B, CREMA); TR(page, "Valor", M + leftW - 10, ly - 11, 7.5, B, CREMA);
  ly -= 16;
  for (const p of d.pagos) {
    rect(page, M, ly - 15, leftW, 15, undefined, LINEA, 0.5);
    T(page, `${p.formaPago} - ${FORMAS_PAGO[p.formaPago] ?? ""}`, M + 10, ly - 10.5, 7.5);
    TR(page, money(p.total), M + leftW - 10, ly - 10.5, 7.5, B);
    ly -= 15;
  }
  if (d.gastoPersonal) {
    ly -= 8;
    T(page, `Gasto personal: ${d.gastoPersonal} - $ ${money(d.base15 + (d.base0 ?? 0))} (sin IVA)`, M + 10, ly - 8, 7.5, B, CACAO);
    ly -= 12;
  }

  // ----- Pie -----
  const fy = Math.min(ly, totalsBottom) - 26;
  const pieY = Math.max(M + 10, Math.min(fy, M + 30));
  page.drawLine({ start: { x: M, y: pieY + 14 }, end: { x: W - M, y: pieY + 14 }, thickness: 1, color: TOSTADO });
  T(page, "Gracias por tu compra  -  thebakeryside.com  -  pedidos@thebakeryside.com", M, pieY, 7.5, B, CACAO);
  TR(page, "Documento generado electronicamente y autorizado por el SRI", W - M, pieY, 6.8, F, CACAO);
  // la marca de agua va al final, encima de todo (muy transparente)
  for (const pg of pdf.getPages()) marca(pg);
  return await pdf.save();
}
