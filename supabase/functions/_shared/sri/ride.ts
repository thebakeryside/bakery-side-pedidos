// The Bakery Side — RIDE (representación impresa del comprobante electrónico) de factura, en PDF.
// Contenido según la ficha técnica del SRI (offline): datos del emisor, número, autorización, ambiente, emisión,
// clave de acceso con código de barras, comprador, detalle, subtotales por tarifa, forma de pago e información adicional.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "npm:pdf-lib@1.17.1";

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
function drawBarcode(page: PDFPage, digits: string, x: number, y: number, w: number, h: number) {
  const widths = code128Digits(digits).split("").map(Number);
  const total = widths.reduce((a, b) => a + b, 0);
  const u = w / total;
  let cx = x;
  widths.forEach((wd, k) => { if (k % 2 === 0) page.drawRectangle({ x: cx, y, width: wd * u, height: h, color: rgb(0, 0, 0) }); cx += wd * u; });
}

// ---------- utilidades de dibujo ----------
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
// Helvetica estándar solo entiende WinAnsi: se cambian los caracteres que no tiene
const safe = (s: string) => String(s ?? "").replace(/[“”]/g, '"').replace(/[‘’´]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
function wrap(text: string, font: PDFFont, size: number, maxW: number) {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const t = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
      else { if (line) out.push(line); line = word; while (font.widthOfTextAtSize(line, size) > maxW) { let k = line.length; while (k > 1 && font.widthOfTextAtSize(line.slice(0, k), size) > maxW) k--; out.push(line.slice(0, k)); line = line.slice(k); } }
    }
    out.push(line);
  }
  return out;
}

export const FORMAS_PAGO: Record<string, string> = {
  "01": "SIN UTILIZACION DEL SISTEMA FINANCIERO", "15": "COMPENSACION DE DEUDAS", "16": "TARJETA DE DEBITO",
  "17": "DINERO ELECTRONICO", "18": "TARJETA PREPAGO", "19": "TARJETA DE CREDITO",
  "20": "OTROS CON UTILIZACION DEL SISTEMA FINANCIERO", "21": "ENDOSO DE TITULOS",
};
const TIPO_ID: Record<string, string> = { "04": "RUC", "05": "CEDULA", "06": "PASAPORTE", "07": "CONSUMIDOR FINAL", "08": "ID EXTERIOR" };

export type RideData = {
  emisor: { ruc: string; razonSocial: string; nombreComercial?: string; dirMatriz: string; dirEstablecimiento?: string; obligadoContabilidad: boolean; contribuyenteEspecial?: string | null; rimpe?: string | null; agenteRetencion?: string | null };
  numero: string; claveAcceso: string; numeroAutorizacion?: string | null; fechaAutorizacion?: string | null;
  ambiente: "1" | "2"; fechaEmision: string; // dd/mm/aaaa
  comprador: { tipo: string; identificacion: string; razonSocial: string; direccion?: string };
  lineas: { codigo?: string; descripcion: string; cantidad: number; precioUnitario: number; descuento: number; base: number }[];
  base15: number; base0?: number; iva15: number; descuento: number; total: number; propina?: number;
  pagos: { formaPago: string; total: number }[];
  infoAdicional: Record<string, string>;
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
  const W = 595.28, H = 841.89, M = 28;
  let page = pdf.addPage([W, H]);
  const ink = rgb(0.11, 0.09, 0.08), grey = rgb(0.45, 0.45, 0.45), line = rgb(0.75, 0.75, 0.75);
  const text = (pg: PDFPage, s: string, x: number, y: number, size = 8, font = F, color = ink) => pg.drawText(safe(s), { x, y, size, font, color });
  const box = (pg: PDFPage, x: number, y: number, w: number, h: number) => pg.drawRectangle({ x, y, width: w, height: h, borderColor: line, borderWidth: 0.8, borderOpacity: 1 });
  const lines = (pg: PDFPage, arr: string[], x: number, y: number, size = 8, font = F, lh = 10.5) => { arr.forEach((s, i) => text(pg, s, x, y - i * lh, size, font)); return y - arr.length * lh; };

  // ----- Encabezado: emisor (izquierda) -----
  const colW = (W - 2 * M - 10) / 2;
  const top = H - M;
  const lw = 150, lh = lw * logo.height / logo.width;
  page.drawImage(logo, { x: M + (colW - lw) / 2, y: top - lh, width: lw, height: lh });
  const eTop = top - lh - 12;
  const eLines: [string, PDFFont, number][] = [];
  wrap(d.emisor.razonSocial, B, 9, colW - 16).forEach((s) => eLines.push([s, B, 9]));
  if (d.emisor.nombreComercial) wrap(d.emisor.nombreComercial, F, 8.5, colW - 16).forEach((s) => eLines.push([s, F, 8.5]));
  wrap("Dir. Matriz: " + d.emisor.dirMatriz, F, 7.5, colW - 16).forEach((s) => eLines.push([s, F, 7.5]));
  if (d.emisor.dirEstablecimiento) wrap("Dir. Sucursal: " + d.emisor.dirEstablecimiento, F, 7.5, colW - 16).forEach((s) => eLines.push([s, F, 7.5]));
  if (d.emisor.contribuyenteEspecial) eLines.push(["Contribuyente Especial Nro: " + d.emisor.contribuyenteEspecial, F, 7.5]);
  eLines.push(["OBLIGADO A LLEVAR CONTABILIDAD: " + (d.emisor.obligadoContabilidad ? "SI" : "NO"), F, 7.5]);
  if (d.emisor.agenteRetencion) eLines.push(["Agente de Retencion Resolucion No. " + d.emisor.agenteRetencion, F, 7.5]);
  if (d.emisor.rimpe) wrap(d.emisor.rimpe, B, 7.5, colW - 16).forEach((s) => eLines.push([s, B, 7.5]));
  const eH = eLines.length * 10.5 + 12;

  // ----- Encabezado: comprobante (derecha) -----
  const rx = M + colW + 10;
  const rLines: [string, PDFFont, number][] = [
    ["R.U.C.: " + d.emisor.ruc, B, 10], ["FACTURA", B, 13], ["No. " + d.numero, F, 9.5],
    ["NUMERO DE AUTORIZACION", B, 8], [d.numeroAutorizacion || "(pendiente)", F, 7.5],
    ["FECHA Y HORA DE AUTORIZACION: " + (fechaHora(d.fechaAutorizacion) || "(pendiente)"), F, 7.5],
    ["AMBIENTE: " + (d.ambiente === "2" ? "PRODUCCION" : "PRUEBAS"), F, 8], ["EMISION: NORMAL", F, 8], ["CLAVE DE ACCESO", B, 8],
  ];
  const rH = rLines.length * 12.5 + 70;
  const hTop = Math.min(eTop, top);
  const rTop = top;
  box(page, rx, rTop - rH, colW, rH);
  let yy = rTop - 16;
  for (const [s, f, sz] of rLines) { text(page, s, rx + 8, yy, sz, f); yy -= sz >= 12 ? 16 : 12.5; }
  drawBarcode(page, d.claveAcceso, rx + 8, yy - 30, colW - 16, 32);
  text(page, d.claveAcceso, rx + 8 + (colW - 16 - F.widthOfTextAtSize(d.claveAcceso, 7)) / 2, yy - 40, 7);

  box(page, M, eTop - eH + 6, colW, eH);
  let ey = eTop - 6;
  for (const [s, f, sz] of eLines) { text(page, s, M + 8, ey, sz, f); ey -= 10.5; }

  // ----- Comprador -----
  let y = Math.min(eTop - eH + 6, rTop - rH) - 10;
  const cH = d.comprador.direccion ? 42 : 30;
  box(page, M, y - cH, W - 2 * M, cH);
  text(page, "Razon Social / Nombres y Apellidos: ", M + 8, y - 12, 8, B);
  text(page, d.comprador.razonSocial, M + 8 + B.widthOfTextAtSize("Razon Social / Nombres y Apellidos: ", 8), y - 12, 8);
  text(page, `Identificacion (${TIPO_ID[d.comprador.tipo] ?? d.comprador.tipo}): `, W - M - 210, y - 12, 8, B);
  text(page, d.comprador.identificacion, W - M - 90, y - 12, 8);
  text(page, "Fecha Emision: ", M + 8, y - 24, 8, B); text(page, d.fechaEmision, M + 8 + B.widthOfTextAtSize("Fecha Emision: ", 8), y - 24, 8);
  text(page, "Guia de Remision: ", W - M - 210, y - 24, 8, B);
  if (d.comprador.direccion) { text(page, "Direccion: ", M + 8, y - 36, 8, B); text(page, wrap(d.comprador.direccion, F, 8, W - 2 * M - 70)[0], M + 8 + B.widthOfTextAtSize("Direccion: ", 8), y - 36, 8); }
  y -= cH + 10;

  // ----- Detalle -----
  const cols = [{ t: "Cod. Principal", w: 62 }, { t: "Cant.", w: 46, r: true }, { t: "Descripcion", w: 0 }, { t: "Precio Unitario", w: 70, r: true }, { t: "Descuento", w: 54, r: true }, { t: "Precio Total", w: 62, r: true }];
  const tw = W - 2 * M; cols[2].w = tw - cols.reduce((a, c) => a + c.w, 0);
  const header = (pg: PDFPage, yh: number) => {
    pg.drawRectangle({ x: M, y: yh - 16, width: tw, height: 16, color: rgb(0.93, 0.92, 0.9), borderColor: line, borderWidth: 0.8 });
    let x = M; for (const c of cols) { const s = safe(c.t); text(pg, s, c.r ? x + c.w - 4 - B.widthOfTextAtSize(s, 7.5) : x + 4, yh - 11, 7.5, B); x += c.w; }
    return yh - 16;
  };
  y = header(page, y);
  for (const l of d.lineas) {
    const desc = wrap(l.descripcion, F, 7.5, cols[2].w - 8);
    const rowH = Math.max(14, desc.length * 9.5 + 5);
    if (y - rowH < 200) { page = pdf.addPage([W, H]); y = header(page, H - M); }
    const vals = [l.codigo ?? "", l.cantidad.toFixed(2), "", l.precioUnitario.toFixed(Math.abs(Math.round(l.precioUnitario * 100) - l.precioUnitario * 100) > 1e-6 ? 4 : 2), money(l.descuento), money(l.base)];
    let x = M;
    cols.forEach((c, k) => {
      page.drawRectangle({ x, y: y - rowH, width: c.w, height: rowH, borderColor: line, borderWidth: 0.5 });
      if (k === 2) desc.forEach((s, i) => text(page, s, x + 4, y - 10 - i * 9.5, 7.5));
      else { const s = vals[k]; text(page, s, c.r ? x + c.w - 4 - F.widthOfTextAtSize(s, 7.5) : x + 4, y - 10, 7.5); }
      x += c.w;
    });
    y -= rowH;
  }
  y -= 10;

  // ----- Info adicional + forma de pago (izquierda) y totales (derecha) -----
  const leftW = tw * 0.56, rightW = tw - leftW - 10, rx2 = M + leftW + 10;
  const totals: [string, string, boolean?][] = [
    ["SUBTOTAL 15%", money(d.base15)], ["SUBTOTAL 0%", money(d.base0 ?? 0)], ["SUBTOTAL NO OBJETO DE IVA", "0.00"],
    ["SUBTOTAL EXENTO DE IVA", "0.00"], ["SUBTOTAL SIN IMPUESTOS", money(d.base15 + (d.base0 ?? 0))], ["TOTAL DESCUENTO", money(d.descuento)],
    ["ICE", "0.00"], ["IVA 15%", money(d.iva15)], ["IRBPNR", "0.00"], ["PROPINA", money(d.propina ?? 0)], ["VALOR TOTAL", money(d.total), true],
  ];
  if (y - totals.length * 13 < M + 20) { page = pdf.addPage([W, H]); y = H - M; }
  let ty = y;
  for (const [k, v, bold] of totals) {
    page.drawRectangle({ x: rx2, y: ty - 13, width: rightW * 0.64, height: 13, borderColor: line, borderWidth: 0.5 });
    page.drawRectangle({ x: rx2 + rightW * 0.64, y: ty - 13, width: rightW * 0.36, height: 13, borderColor: line, borderWidth: 0.5 });
    text(page, k, rx2 + 4, ty - 9.5, 7.5, bold ? B : F);
    text(page, v, rx2 + rightW - 4 - (bold ? B : F).widthOfTextAtSize(v, 7.5), ty - 9.5, 7.5, bold ? B : F);
    ty -= 13;
  }
  // Información adicional
  const ia = Object.entries(d.infoAdicional).filter(([, v]) => String(v ?? "").trim());
  const iaLines: [string, string][] = [];
  for (const [k, v] of ia) wrap(v, F, 7.5, leftW - 100).forEach((s, i) => iaLines.push([i ? "" : k, s]));
  const iaH = 18 + iaLines.length * 10.5 + 6;
  box(page, M, y - iaH, leftW, iaH);
  text(page, "Informacion Adicional", M + 8, y - 12, 8, B);
  iaLines.forEach(([k, v], i) => { if (k) text(page, k + ":", M + 8, y - 26 - i * 10.5, 7.5, B); text(page, v, M + 92, y - 26 - i * 10.5, 7.5); });
  let py = y - iaH - 8;
  // Forma de pago
  const fpH = 16 + d.pagos.length * 13;
  page.drawRectangle({ x: M, y: py - 16, width: leftW, height: 16, color: rgb(0.93, 0.92, 0.9), borderColor: line, borderWidth: 0.8 });
  text(page, "Forma de Pago", M + 6, py - 11, 7.5, B); text(page, "Valor", M + leftW - 6 - B.widthOfTextAtSize("Valor", 7.5), py - 11, 7.5, B);
  d.pagos.forEach((p, i) => {
    const yy2 = py - 16 - (i + 1) * 13;
    page.drawRectangle({ x: M, y: yy2, width: leftW, height: 13, borderColor: line, borderWidth: 0.5 });
    text(page, `${p.formaPago} - ${FORMAS_PAGO[p.formaPago] ?? ""}`, M + 6, yy2 + 3.5, 7);
    const v = money(p.total); text(page, v, M + leftW - 6 - F.widthOfTextAtSize(v, 7), yy2 + 3.5, 7);
  });
  void fpH; void hTop; void grey;
  return await pdf.save();
}
