// The Bakery Side — Facturación electrónica propia (SRI).
// Acciones: emitir_aliado, consultar, lista.
// Acceso: master (JWT con profiles.is_master) o la clave interna x-sri-key (sri_config.admin_key).
import { createClient } from "npm:@supabase/supabase-js@2";
import { facturaXml, EMISOR_TBS, type Ambiente, type Comprador } from "../_shared/sri/factura.ts";
import { abrirP12, firmarXml, type Certificado } from "../_shared/sri/firma.ts";
import { recepcion, autorizacion } from "../_shared/sri/soap.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sri-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
class UserError extends Error {}
const fail = (m: string): never => { throw new UserError(m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function config() {
  const { data } = await db.from("sri_config").select("*").single();
  return data as { admin_key: string | null; ambiente_activo: Ambiente; ruc_proveedor: string | null };
}

async function quien(req: Request, cfg: Awaited<ReturnType<typeof config>>) {
  const k = req.headers.get("x-sri-key");
  if (k && cfg.admin_key && k === cfg.admin_key) return "sistema";
  const t = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (t.split(".").length === 3) {
    const { data } = await db.auth.getUser(t);
    if (data?.user) {
      const { data: p } = await db.from("profiles").select("is_master,full_name").eq("user_id", data.user.id).maybeSingle();
      if (p?.is_master) return String(p.full_name || data.user.email || "master");
    }
  }
  return fail("Solo master puede facturar.");
}

let certCache: Certificado | null = null;
async function certificado() {
  if (certCache && new Date() < certCache.notAfter) return certCache;
  const pass = Deno.env.get("SRI_P12_PASSWORD") ?? fail("Falta la contraseña de la firma (SRI_P12_PASSWORD).");
  const { data: list } = await db.storage.from("firma-sri").list();
  const name = (list ?? []).filter((f) => /\.(p12|pfx)$/i.test(f.name)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]?.name
    ?? fail("No hay firma .p12 en el espacio firma-sri.");
  const { data: blob, error } = await db.storage.from("firma-sri").download(name);
  if (error) throw error;
  certCache = abrirP12(new Uint8Array(await blob.arrayBuffer()), pass);
  return certCache;
}

const fechaSriISO = (s: string | null) => (s ? new Date(s).toISOString() : null);

/** Firma, envía y espera la autorización (hasta ~12 s). Devuelve la fila actualizada. */
async function enviar(docId: string, ambiente: Ambiente, xmlFirmado: string, clave: string) {
  let rec;
  try { rec = await recepcion(ambiente, xmlFirmado); }
  catch (e) {
    await db.from("sri_documentos").update({ estado: "error", mensajes: [{ mensaje: `No se pudo contactar al SRI: ${(e as Error).message}` }], updated_at: new Date().toISOString() }).eq("id", docId);
    return await fila(docId);
  }
  if (rec.estado !== "RECIBIDA") {
    // "CLAVE ACCESO REGISTRADA" (43) = ya la tenían: se pasa a consultar la autorización
    const yaEstaba = rec.mensajes.some((m) => m.identificador === "43" || /REGISTRAD/i.test(m.mensaje ?? ""));
    if (!yaEstaba) {
      await db.from("sri_documentos").update({ estado: "devuelta", mensajes: rec.mensajes.length ? rec.mensajes : [{ mensaje: rec.raw }], updated_at: new Date().toISOString() }).eq("id", docId);
      return await fila(docId);
    }
  }
  await db.from("sri_documentos").update({ estado: "recibida", mensajes: rec.mensajes, updated_at: new Date().toISOString() }).eq("id", docId);
  return await consultarAut(docId, ambiente, clave, 4);
}

async function consultarAut(docId: string, ambiente: Ambiente, clave: string, intentos = 1) {
  for (let i = 0; i < intentos; i++) {
    if (i) await sleep(3000); else await sleep(1500);
    let a;
    try { a = await autorizacion(ambiente, clave); } catch { continue; }
    if (a.estado === "AUTORIZADO") {
      await db.from("sri_documentos").update({
        estado: "autorizado", numero_autorizacion: a.numeroAutorizacion, fecha_autorizacion: fechaSriISO(a.fechaAutorizacion),
        xml_autorizado: a.comprobante, mensajes: a.mensajes, updated_at: new Date().toISOString(),
      }).eq("id", docId);
      break;
    }
    if (a.estado === "NO AUTORIZADO") {
      await db.from("sri_documentos").update({ estado: "no_autorizado", mensajes: a.mensajes, updated_at: new Date().toISOString() }).eq("id", docId);
      break;
    }
  }
  return await fila(docId);
}

async function fila(id: string) {
  const { data } = await db.from("sri_documentos")
    .select("id,ambiente,numero,clave_acceso,origen,origen_id,comprador,totales,estado,mensajes,numero_autorizacion,fecha_autorizacion,created_at")
    .eq("id", id).single();
  return data;
}

const actions: Record<string, (b: any, by: string, cfg: Awaited<ReturnType<typeof config>>) => Promise<unknown>> = {
  // Factura de un pedido de aliado (precios + IVA)
  async emitir_aliado(b, by, cfg) {
    const ambiente: Ambiente = b.ambiente === "2" || b.ambiente === "1" ? b.ambiente : cfg.ambiente_activo;
    const { data: po } = await db.from("partner_orders").select("*, partners(*), partner_order_items(*)").eq("code", String(b.code ?? "")).maybeSingle();
    if (!po) fail("Pedido de aliado no encontrado.");
    if (po!.status === "cancelado") fail("Ese pedido está cancelado.");
    const { data: prev } = await db.from("sri_documentos").select("id,numero,estado").eq("origen", "aliado").eq("origen_id", po!.code).eq("ambiente", ambiente).in("estado", ["autorizado", "recibida", "firmado"]);
    if (prev?.length && !(ambiente === "1" && b.repetir)) fail(`Ese pedido ya tiene factura ${prev[0].numero} (${prev[0].estado}).`);
    const p = po!.partners;
    const ruc = String(p.ruc ?? "").replace(/\D/g, "");
    if (!/^\d{13}$/.test(ruc)) fail("El aliado no tiene un RUC válido de 13 dígitos.");
    const comprador: Comprador = { tipo: "04", identificacion: ruc, razonSocial: p.legal_name || p.trade_name, direccion: p.address || undefined, email: p.invoice_email || p.owner_email || undefined, telefono: p.owner_phone || undefined };
    const lineas = (po!.partner_order_items as any[]).map((i) => ({ codigo: `A${i.item_id}`, descripcion: i.name, cantidad: Number(i.qty), precioConIva: Number(i.price) }));
    const c = await certificado();
    const sec = (await db.rpc("sri_siguiente_secuencial", { p_ambiente: ambiente, p_cod_doc: "01" })).data as number;
    if (!sec) fail("No se pudo reservar el número de factura.");
    const emisor = { ...EMISOR_TBS, rucProveedor: cfg.ruc_proveedor };
    const f = facturaXml({
      ambiente, emisor, secuencial: sec, fecha: new Date(), comprador, lineas, preciosIncluyenIva: false,
      pagos: [{ formaPago: "20", total: Number(po!.total) }],
      infoAdicional: { Pedido: po!.code },
    });
    if (Math.abs(f.totales.total - Number(po!.total)) > 0.005) fail(`El total calculado (${f.totales.total}) no coincide con el pedido (${po!.total}).`);
    const signed = firmarXml(f.xml, c);
    const { data: ins, error } = await db.from("sri_documentos").insert({
      ambiente, cod_doc: "01", numero: f.numero, secuencial: sec, clave_acceso: f.claveAcceso, origen: "aliado", origen_id: po!.code,
      comprador, totales: { base: f.totales.base, iva: f.totales.iva, descuento: f.totales.descuento, total: f.totales.total, lineas: f.totales.lineas },
      xml_firmado: signed, created_by: by,
    }).select("id").single();
    if (error) throw error;
    const doc = await enviar(ins.id, ambiente, signed, f.claveAcceso);
    if (doc?.estado === "autorizado" && ambiente === "2") await db.from("partner_orders").update({ invoice_no: f.numero }).eq("id", po!.id);
    return doc;
  },

  async consultar(b) {
    const { data: d } = await db.from("sri_documentos").select("id,ambiente,clave_acceso,xml_firmado,estado").eq("clave_acceso", String(b.clave ?? "")).maybeSingle();
    if (!d) fail("Comprobante no encontrado.");
    if (d!.estado === "error" || d!.estado === "firmado") return await enviar(d!.id, d!.ambiente, d!.xml_firmado, d!.clave_acceso);
    return await consultarAut(d!.id, d!.ambiente, d!.clave_acceso, 2);
  },

  async lista(b) {
    const { data } = await db.from("sri_documentos").select("id,ambiente,numero,clave_acceso,origen,origen_id,comprador,totales->total,estado,mensajes,numero_autorizacion,fecha_autorizacion,created_at")
      .order("created_at", { ascending: false }).limit(Math.min(100, Number(b.limit) || 30));
    return data;
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const fn = actions[String(body.action)];
    if (!fn) return json({ error: "Acción desconocida" }, 400);
    const cfg = await config();
    const by = await quien(req, cfg);
    return json(await fn(body, by, cfg));
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Tuvimos un problema con la facturación.", detalle: String((e as Error).message).slice(0, 300) }, 500);
  }
});
