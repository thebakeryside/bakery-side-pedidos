// The Bakery Side — Facturación electrónica propia (SRI Ecuador), paso 1: XML sin firmar.
// Arma la clave de acceso (49 dígitos, módulo 11) y el XML de factura v1.1.0 (ficha técnica offline del SRI).
// Sin dependencias ni APIs de Deno/Node: sirve igual en la función de Supabase y en pruebas locales.
// La firma XAdES-BES, el envío al SRI y el RIDE van en otros archivos.

export type Ambiente = "1" | "2"; // 1 = pruebas, 2 = producción

export type Emisor = {
  ruc: string;               // 13 dígitos
  razonSocial: string;       // como sale en el RUC
  nombreComercial?: string;
  dirMatriz: string;
  dirEstablecimiento?: string;
  estab: string;             // "001"
  ptoEmi: string;            // "001"
  obligadoContabilidad: boolean;
  contribuyenteEspecial?: string | null;
  rimpe?: string | null;     // leyenda RIMPE si aplica; régimen general = null
  rucProveedor?: string | null; // Res. NAC-DGERCGC26-00000027 art. 5 (pendiente del contador)
};

export type Comprador = {
  // 04 RUC · 05 cédula · 06 pasaporte · 07 consumidor final · 08 identificación del exterior
  tipo: "04" | "05" | "06" | "07" | "08";
  identificacion: string;
  razonSocial: string;
  direccion?: string;
  email?: string;
  telefono?: string;
};

// Precios CON IVA incluido (así están en la web). descuento = descuento de la línea, también con IVA.
export type Linea = { codigo?: string; descripcion: string; cantidad: number; precioConIva: number; descuentoConIva?: number };

export type Pago = { formaPago: string; total: number }; // 19 tarjeta de crédito · 16 débito · 20 otros con sistema financiero (transferencia)

export type FacturaInput = {
  ambiente: Ambiente;
  emisor: Emisor;
  secuencial: number;           // 1, 2, 3…
  fecha: Date;                  // fecha de emisión (se usa la hora de Guayaquil)
  comprador: Comprador;
  lineas: Linea[];
  pagos?: Pago[];               // si falta, un solo pago por el total con formaPago 20
  codigoNumerico?: string;      // 8 dígitos; si falta se arma uno al azar
  infoAdicional?: Record<string, string>;
  preciosIncluyenIva?: boolean; // true (por defecto) = tienda; false = aliados (precio + IVA)
};

export const IVA = { codigo: "2", codigoPorcentaje: "4", tarifa: 15 }; // IVA 15 %
export const CONSUMIDOR_FINAL: Comprador = { tipo: "07", identificacion: "9999999999999", razonSocial: "CONSUMIDOR FINAL" };
export const TOPE_CONSUMIDOR_FINAL = 50; // sobre $50 hay que identificar al comprador

// ---------- utilidades ----------
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r6 = (n: number) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;
const f2 = (n: number) => r2(n).toFixed(2);
const f6 = (n: number) => r6(n).toFixed(6);
const pad = (v: string | number, n: number) => String(v).padStart(n, "0");
// Escapado igual al de la canonicalización C14N: así el XML que guardamos es exactamente el que se firma
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
// El SRI rechaza saltos de línea y algunos caracteres; se deja texto limpio en una línea
const txt = (s: string, max = 300) => esc(String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max));

/** Fecha local de Guayaquil (UTC−5, sin horario de verano) como dd/mm/aaaa */
export function fechaSri(d: Date) {
  const l = new Date(d.getTime() - 5 * 3600_000);
  return `${pad(l.getUTCDate(), 2)}/${pad(l.getUTCMonth() + 1, 2)}/${l.getUTCFullYear()}`;
}

/** Dígito verificador módulo 11 con pesos 2..7 de derecha a izquierda (ficha técnica SRI) */
export function modulo11(digitos: string) {
  let suma = 0, peso = 2;
  for (let i = digitos.length - 1; i >= 0; i--) {
    suma += Number(digitos[i]) * peso;
    peso = peso === 7 ? 2 : peso + 1;
  }
  const dv = 11 - (suma % 11);
  return dv === 11 ? 0 : dv === 10 ? 1 : dv;
}

/** Clave de acceso de 49 dígitos */
export function claveAcceso(p: { fecha: Date; codDoc: string; ruc: string; ambiente: Ambiente; estab: string; ptoEmi: string; secuencial: number; codigoNumerico: string; tipoEmision?: string }) {
  const f = fechaSri(p.fecha).replace(/\//g, "");
  const base = f + p.codDoc + p.ruc + p.ambiente + p.estab + p.ptoEmi + pad(p.secuencial, 9) + p.codigoNumerico + (p.tipoEmision ?? "1");
  if (!/^\d{48}$/.test(base)) throw new Error(`Clave de acceso mal armada (${base.length} dígitos)`);
  return base + modulo11(base);
}

export function codigoNumericoAzar() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return pad(a[0] % 100_000_000, 8);
}

// ---------- validación de identificación ----------
/** Cédula ecuatoriana (módulo 10). También sirve para los 10 primeros dígitos del RUC de persona natural. */
export function cedulaValida(c: string) {
  if (!/^\d{10}$/.test(c)) return false;
  const prov = Number(c.slice(0, 2));
  if (!((prov >= 1 && prov <= 24) || prov === 30) || Number(c[2]) > 5) return false;
  let s = 0;
  for (let i = 0; i < 9; i++) { let v = Number(c[i]) * (i % 2 ? 1 : 2); if (v > 9) v -= 9; s += v; }
  return (10 - (s % 10)) % 10 === Number(c[9]);
}

/** Arma el comprador a partir de lo que dio el cliente: vacío → consumidor final (si el total lo permite) */
export function compradorDesde(datos: { id?: string | null; nombre?: string | null; email?: string | null; direccion?: string | null }, total: number): Comprador {
  const id = String(datos.id ?? "").replace(/\D/g, "");
  if (!id) {
    if (total > TOPE_CONSUMIDOR_FINAL) throw new Error(`Facturas de más de $${TOPE_CONSUMIDOR_FINAL} necesitan cédula o RUC del comprador.`);
    return { ...CONSUMIDOR_FINAL, email: datos.email ?? undefined };
  }
  const nombre = String(datos.nombre ?? "").trim() || "SIN NOMBRE";
  if (id.length === 13 && id.endsWith("001")) return { tipo: "04", identificacion: id, razonSocial: nombre, email: datos.email ?? undefined, direccion: datos.direccion ?? undefined };
  if (id.length === 10 && cedulaValida(id)) return { tipo: "05", identificacion: id, razonSocial: nombre, email: datos.email ?? undefined, direccion: datos.direccion ?? undefined };
  throw new Error("La cédula o RUC del comprador no es válido.");
}

// ---------- cálculo ----------
type LineaCalc = { codigo?: string; descripcion: string; cantidad: number; precioUnitario: number; descuento: number; base: number; iva: number };

/**
 * Pasa precios con IVA a base sin IVA. Cuadra al centavo: la suma base + IVA da exactamente
 * el total con IVA que pagó el cliente (lo que sobre o falte por redondeo va a la línea más grande).
 */
export function calcular(lineas: Linea[], incluyenIva = true) {
  const k = 1 + IVA.tarifa / 100;
  if (!incluyenIva) {
    // Precios de lista SIN IVA (aliados): base por línea y el IVA sobre el total de la base
    const ls = lineas.map((l) => {
      if (!(l.cantidad > 0)) throw new Error(`Cantidad inválida en ${l.descripcion}`);
      const precioUnitario = r6(l.precioConIva); // aquí el campo trae el precio sin IVA
      const descuento = r2(l.descuentoConIva ?? 0);
      const base = r2(precioUnitario * l.cantidad - descuento);
      return { codigo: l.codigo, descripcion: l.descripcion, cantidad: l.cantidad, precioUnitario, descuento, base, iva: r2(base * IVA.tarifa / 100) };
    });
    const base = r2(ls.reduce((s, l) => s + l.base, 0));
    const iva = r2(base * IVA.tarifa / 100);
    return { lineas: ls, base, iva, descuento: r2(ls.reduce((s, l) => s + l.descuento, 0)), total: r2(base + iva) };
  }
  const out: LineaCalc[] = lineas.map((l) => {
    if (!(l.cantidad > 0)) throw new Error(`Cantidad inválida en ${l.descripcion}`);
    const brutoConIva = l.precioConIva * l.cantidad;
    const descConIva = l.descuentoConIva ?? 0;
    const precioUnitario = r6(l.precioConIva / k);
    const descuento = r2(descConIva / k);
    const base = r2(precioUnitario * l.cantidad - descuento);
    return { codigo: l.codigo, descripcion: l.descripcion, cantidad: l.cantidad, precioUnitario, descuento, base, iva: 0, _total: r2(brutoConIva - descConIva) } as LineaCalc & { _total: number };
  });
  const totalConIva = r2(out.reduce((s, l: any) => s + l._total, 0));
  let base = r2(out.reduce((s, l) => s + l.base, 0));
  let iva = r2(base * IVA.tarifa / 100);
  // ajuste de centavos: el total de la factura tiene que ser lo que pagó el cliente
  const dif = r2(totalConIva - (base + iva));
  if (dif !== 0 && out.length) {
    const big = out.reduce((a, b) => (b.base > a.base ? b : a));
    big.base = r2(big.base + dif);
    big.precioUnitario = r6((big.base + big.descuento) / big.cantidad);
    base = r2(base + dif);
    iva = r2(totalConIva - base);
  }
  for (const l of out as any[]) { l.iva = r2(l.base * IVA.tarifa / 100); delete l._total; }
  const descuento = r2(out.reduce((s, l) => s + l.descuento, 0));
  return { lineas: out, base, iva, descuento, total: r2(base + iva) };
}

// ---------- XML ----------
export function facturaXml(input: FacturaInput) {
  const e = input.emisor;
  const codigoNumerico = input.codigoNumerico ?? codigoNumericoAzar();
  const clave = claveAcceso({ fecha: input.fecha, codDoc: "01", ruc: e.ruc, ambiente: input.ambiente, estab: e.estab, ptoEmi: e.ptoEmi, secuencial: input.secuencial, codigoNumerico });
  const c = calcular(input.lineas, input.preciosIncluyenIva !== false);
  const comp = input.comprador;
  if (comp.tipo === "07" && c.total > TOPE_CONSUMIDOR_FINAL) throw new Error(`Consumidor final solo hasta $${TOPE_CONSUMIDOR_FINAL}.`);
  const pagos = input.pagos?.length ? input.pagos : [{ formaPago: "20", total: c.total }];
  if (r2(pagos.reduce((s, p) => s + p.total, 0)) !== c.total) throw new Error("Los pagos no suman el total de la factura.");

  const adic: Record<string, string> = {};
  if (comp.email) adic["Email"] = comp.email;
  if (comp.telefono) adic["Telefono"] = comp.telefono;
  Object.assign(adic, input.infoAdicional ?? {});
  if (e.rucProveedor) adic["RUC proveedor sistema"] = e.rucProveedor;
  const adicXml = Object.entries(adic).filter(([, v]) => String(v ?? "").trim()).slice(0, 15)
    .map(([k, v]) => `<campoAdicional nombre="${escAttr(String(k).replace(/\s+/g, " ").trim().slice(0, 300))}">${txt(v, 300)}</campoAdicional>`).join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<factura id="comprobante" version="1.1.0">
<infoTributaria>
<ambiente>${input.ambiente}</ambiente>
<tipoEmision>1</tipoEmision>
<razonSocial>${txt(e.razonSocial)}</razonSocial>
${e.nombreComercial ? `<nombreComercial>${txt(e.nombreComercial)}</nombreComercial>\n` : ""}<ruc>${e.ruc}</ruc>
<claveAcceso>${clave}</claveAcceso>
<codDoc>01</codDoc>
<estab>${e.estab}</estab>
<ptoEmi>${e.ptoEmi}</ptoEmi>
<secuencial>${pad(input.secuencial, 9)}</secuencial>
<dirMatriz>${txt(e.dirMatriz)}</dirMatriz>
${e.rimpe ? `<contribuyenteRimpe>${txt(e.rimpe)}</contribuyenteRimpe>\n` : ""}</infoTributaria>
<infoFactura>
<fechaEmision>${fechaSri(input.fecha)}</fechaEmision>
${e.dirEstablecimiento ? `<dirEstablecimiento>${txt(e.dirEstablecimiento)}</dirEstablecimiento>\n` : ""}${e.contribuyenteEspecial ? `<contribuyenteEspecial>${e.contribuyenteEspecial}</contribuyenteEspecial>\n` : ""}<obligadoContabilidad>${e.obligadoContabilidad ? "SI" : "NO"}</obligadoContabilidad>
<tipoIdentificacionComprador>${comp.tipo}</tipoIdentificacionComprador>
<razonSocialComprador>${txt(comp.razonSocial)}</razonSocialComprador>
<identificacionComprador>${comp.identificacion}</identificacionComprador>
${comp.direccion ? `<direccionComprador>${txt(comp.direccion)}</direccionComprador>\n` : ""}<totalSinImpuestos>${f2(c.base)}</totalSinImpuestos>
<totalDescuento>${f2(c.descuento)}</totalDescuento>
<totalConImpuestos>
<totalImpuesto>
<codigo>${IVA.codigo}</codigo>
<codigoPorcentaje>${IVA.codigoPorcentaje}</codigoPorcentaje>
<baseImponible>${f2(c.base)}</baseImponible>
<tarifa>${IVA.tarifa}</tarifa>
<valor>${f2(c.iva)}</valor>
</totalImpuesto>
</totalConImpuestos>
<propina>0.00</propina>
<importeTotal>${f2(c.total)}</importeTotal>
<moneda>DOLAR</moneda>
<pagos>
${pagos.map((p) => `<pago>\n<formaPago>${p.formaPago}</formaPago>\n<total>${f2(p.total)}</total>\n</pago>`).join("\n")}
</pagos>
</infoFactura>
<detalles>
${c.lineas.map((l) => `<detalle>
${l.codigo ? `<codigoPrincipal>${txt(l.codigo, 25)}</codigoPrincipal>\n` : ""}<descripcion>${txt(l.descripcion)}</descripcion>
<cantidad>${f6(l.cantidad)}</cantidad>
<precioUnitario>${f6(l.precioUnitario)}</precioUnitario>
<descuento>${f2(l.descuento)}</descuento>
<precioTotalSinImpuesto>${f2(l.base)}</precioTotalSinImpuesto>
<impuestos>
<impuesto>
<codigo>${IVA.codigo}</codigo>
<codigoPorcentaje>${IVA.codigoPorcentaje}</codigoPorcentaje>
<tarifa>${IVA.tarifa}</tarifa>
<baseImponible>${f2(l.base)}</baseImponible>
<valor>${f2(l.iva)}</valor>
</impuesto>
</impuestos>
</detalle>`).join("\n")}
</detalles>
${adicXml ? `<infoAdicional>${adicXml}</infoAdicional>\n` : ""}</factura>`;
  return { xml, claveAcceso: clave, totales: c, numero: `${e.estab}-${e.ptoEmi}-${pad(input.secuencial, 9)}` };
}

// Datos del emisor (certificado de RUC del 20 jun 2023; confirmar con uno actualizado antes de producción)
export const EMISOR_TBS: Emisor = {
  ruc: "0925372997001",
  razonSocial: "CUCALON LUCAS BORIS ALEJANDRO",
  nombreComercial: "THE BAKERY SIDE",
  dirMatriz: "GUAYAS / GUAYAQUIL / TARQUI / URB. BELLAVISTA SOL 17 MZ. 63, A 100 METROS DEL TIA",
  dirEstablecimiento: "GUAYAS / GUAYAQUIL / TARQUI / URB. BELLAVISTA SOL 17 MZ. 63, A 100 METROS DEL TIA",
  estab: "001",
  ptoEmi: "001",
  obligadoContabilidad: false,
  contribuyenteEspecial: null,
  rimpe: null,
  rucProveedor: null, // pendiente: qué poner con sistema propio (consultar al contador)
};

/**
 * Líneas de la factura a partir de un pedido de la web/WhatsApp.
 * El descuento del pedido (cumpleaños, etc.) se reparte entre los productos según su peso;
 * el envío va como una línea de servicio (cómo facturarlo: pendiente del contador).
 */
export function lineasDesdePedido(o: { items: { product_id?: number | null; name: string; quantity: number; unit_price: number; line_total: number }[]; discount?: number | null; delivery_fee?: number | null }): Linea[] {
  const items = o.items.filter((i) => Number(i.line_total) > 0); // regalos a $0 no van en la factura
  const sub = r2(items.reduce((s, i) => s + Number(i.line_total), 0));
  let desc = Math.min(r2(Number(o.discount ?? 0)), sub);
  const out: Linea[] = items.map((i) => ({ codigo: i.product_id != null ? `P${i.product_id}` : undefined, descripcion: i.name, cantidad: Number(i.quantity), precioConIva: Number(i.unit_price), descuentoConIva: 0 }));
  if (desc > 0 && sub > 0) {
    let left = desc;
    out.forEach((l, k) => {
      const d = k === out.length - 1 ? left : Math.min(left, r2(desc * Number(items[k].line_total) / sub));
      l.descuentoConIva = r2(d); left = r2(left - d);
    });
  }
  const fee = r2(Number(o.delivery_fee ?? 0));
  if (fee > 0) out.push({ codigo: "ENVIO", descripcion: "Servicio de entrega a domicilio", cantidad: 1, precioConIva: fee });
  return out;
}
