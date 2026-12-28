// Zelle: solo para quien pone un número de Estados Unidos (+1) o entra desde allá.
// El número de Zelle NO está en el código: vive en la base y se entrega solo con un pedido sin pagar (zelle_info).

// Misma lectura del número que hace el servidor (normPhone): 10 dígitos sin 0 al inicio = +1
export function usPhone(v) {
  const raw = String(v || "").trim(); let d = raw.replace(/\D/g, "");
  const intl = raw.startsWith("+") || d.startsWith("00");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("593")) return false;
  return intl ? /^1[2-9]\d{9}$/.test(d) : /^1?[2-9]\d{9}$/.test(d);
}
let pais;
// ¿Está en Estados Unidos? (true/false). Si no se puede saber, false.
export const enUSA = () => (pais ||= fetch("/pais").then((r) => (r.ok ? r.json() : {})).then((j) => j.c === "US").catch(() => false));
export const fmtUS = (n) => { const d = String(n || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(n || ""); };
