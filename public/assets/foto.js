// The Bakery Side · fotos de entrega de aliados (9 dic 2026).
// Achica la foto del celular (máx. 1600 px, JPEG) y la sube al bucket público «aliados-entregas». Devuelve la URL pública.
import { sb } from "./common.js";

export async function shrink(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob || file;
  } catch { return file; } // HEIC u otro formato que el navegador no abre: se sube tal cual
}

export async function uploadDeliveryPhoto(file, partnerId, code) {
  const img = await shrink(file);
  const ext = img.type === "image/jpeg" ? "jpg" : (file.name.split(".").pop() || "jpg").toLowerCase();
  const path = `${partnerId}/${code}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { error } = await sb.storage.from("aliados-entregas").upload(path, img, { contentType: img.type || "image/jpeg", upsert: false });
  if (error) throw new Error("No se pudo subir la foto: " + error.message);
  return sb.storage.from("aliados-entregas").getPublicUrl(path).data.publicUrl;
}
