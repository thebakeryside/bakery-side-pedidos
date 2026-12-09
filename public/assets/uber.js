// The Bakery Side · abrir Uber con la cocina como recogida y un punto como entrega (9 dic 2026).
// Mismo formato que el botón «Pedir» de Cocina (cocina.js): Android abre la app, iPhone el esquema uber://, computadora la web.
// Sirve para ver al instante cuánto cobra Uber antes de decidir el envío de un pedido de WhatsApp.
const PICKUP = { building: "Familia Cucalón Lucas", apt: "Mz63 V17", note: "Ingreso una cuadra antes de la gasolinera Terpel, por una garita azul" };
const UBER_TYPES = { courier: "20006119", bikes: "20036101", none: "" };
const vehicle = () => { try { return UBER_TYPES[localStorage.getItem("tbs_uber_type") || "courier"] ?? UBER_TYPES.courier; } catch { return UBER_TYPES.courier; } };

// kitchen: { lat, lng } · to: { lat, lng, name, address }
export function openUberTo(kitchen, to) {
  const name = to.name || "Cliente", addr = String(to.address || "").split(" · Ubicación del mapa: ")[0].slice(0, 120);
  const q = new URLSearchParams({
    action: "setPickup",
    "pickup[latitude]": kitchen.lat, "pickup[longitude]": kitchen.lng,
    "pickup[nickname]": `The Bakery Side · ${PICKUP.building} · ${PICKUP.apt}`,
    "pickup[formatted_address]": `${PICKUP.building} · ${PICKUP.apt} · ${PICKUP.note}`,
    "dropoff[latitude]": to.lat, "dropoff[longitude]": to.lng, "dropoff[nickname]": name,
    "dropoff[formatted_address]": addr,
  }).toString();
  const pickup = { latitude: Number(kitchen.lat), longitude: Number(kitchen.lng), addressLine1: `The Bakery Side · ${PICKUP.building} · ${PICKUP.apt}`, addressLine2: PICKUP.note };
  const drop = { latitude: Number(to.lat), longitude: Number(to.lng), addressLine1: name, addressLine2: addr };
  const v = vehicle();
  const web = `https://m.uber.com/go/product-selection?pickup=${encodeURIComponent(JSON.stringify(pickup))}&drop%5B0%5D=${encodeURIComponent(JSON.stringify(drop))}${v ? `&vehicle=${v}` : ""}`;
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) { location.href = `intent://?${q}#Intent;scheme=uber;package=com.ubercab;S.browser_fallback_url=${encodeURIComponent(web)};end`; return; }
  if (/iPhone|iPad|iPod/i.test(ua)) { location.href = "uber://?" + q; return; }
  window.open(web, "_blank", "noopener");
}
