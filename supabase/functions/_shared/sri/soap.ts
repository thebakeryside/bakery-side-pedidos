// The Bakery Side — Web services del SRI (esquema offline): recepción y autorización.
import type { Ambiente } from "./factura.ts";

const HOST: Record<Ambiente, string> = {
  "1": "https://celcer.sri.gob.ec/comprobantes-electronicos-ws", // pruebas
  "2": "https://cel.sri.gob.ec/comprobantes-electronicos-ws",    // producción
};

export type Mensaje = { identificador?: string; mensaje?: string; informacionAdicional?: string; tipo?: string };

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`));
  return m ? m[1].trim() : null;
};
const all = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "g"))].map((m) => m[1]);
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const mensajes = (xml: string): Mensaje[] => all(xml, "mensaje").filter((m) => m.includes("<")).map((m) => ({
  identificador: tag(m, "identificador") ?? undefined, mensaje: unesc(tag(m, "mensaje") ?? ""),
  informacionAdicional: unesc(tag(m, "informacionAdicional") ?? "") || undefined, tipo: tag(m, "tipo") ?? undefined,
}));

async function post(url: string, body: string, timeoutMs = 25000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "" }, body, signal: ctl.signal });
    const text = await r.text();
    if (!r.ok && !text.includes("Envelope")) throw new Error(`SRI respondió ${r.status}`);
    return text;
  } finally { clearTimeout(t); }
}

const utf8b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/** Envía el XML firmado. estado: RECIBIDA | DEVUELTA */
export async function recepcion(ambiente: Ambiente, xmlFirmado: string) {
  const env = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.recepcion"><soapenv:Header/><soapenv:Body><ec:validarComprobante><xml>${utf8b64(xmlFirmado)}</xml></ec:validarComprobante></soapenv:Body></soapenv:Envelope>`;
  const res = await post(`${HOST[ambiente]}/RecepcionComprobantesOffline`, env);
  return { estado: tag(res, "estado") ?? "SIN_RESPUESTA", mensajes: mensajes(res), raw: res.slice(0, 4000) };
}

/** Consulta la autorización. estado: AUTORIZADO | NO AUTORIZADO | EN PROCESO | (vacío si aún no está) */
export async function autorizacion(ambiente: Ambiente, claveAcceso: string) {
  const env = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.autorizacion"><soapenv:Header/><soapenv:Body><ec:autorizacionComprobante><claveAccesoComprobante>${claveAcceso}</claveAccesoComprobante></ec:autorizacionComprobante></soapenv:Body></soapenv:Envelope>`;
  const res = await post(`${HOST[ambiente]}/AutorizacionComprobantesOffline`, env);
  const aut = all(res, "autorizacion")[0] ?? "";
  // Si hay varias, el SRI pone primero la más reciente
  const comprobante = tag(aut, "comprobante");
  return {
    estado: tag(aut, "estado") ?? "",
    numeroAutorizacion: tag(aut, "numeroAutorizacion"),
    fechaAutorizacion: tag(aut, "fechaAutorizacion"),
    comprobante: comprobante ? unesc(comprobante.replace(/^<!\[CDATA\[|\]\]>$/g, "")) : null,
    mensajes: mensajes(aut),
    numeroComprobantes: Number(tag(res, "numeroComprobantes") ?? 0),
    raw: res.slice(0, 4000),
  };
}
