// Ambiente de pruebas: todo lo que no es thebakeryside.com (vistas previas de Cloudflare por rama).
// Pone una franja fija arriba, marca el navegador como "de prueba" para el embudo y la tienda NO crea pedidos.
(function () {
  var h = location.hostname;
  var prod = h === "thebakeryside.com" || h === "www.thebakeryside.com";
  if (prod) return;
  window.TBS_PRUEBAS = true;
  try { localStorage.setItem("tbs_prueba", "1"); } catch (e) {}
  var css = document.createElement("style");
  css.textContent = ".tbs-pruebas{position:sticky;top:0;z-index:9999;background:#1C1714;color:#F2C46D;font:600 12px/1.3 Archivo,Arial,sans-serif;text-align:center;padding:7px 12px;letter-spacing:.3px}.tbs-pruebas b{color:#fff}";
  document.head.appendChild(css);
  function put() {
    if (document.querySelector(".tbs-pruebas")) return;
    var d = document.createElement("div");
    d.className = "tbs-pruebas"; d.setAttribute("role", "status");
    d.innerHTML = "<b>AMBIENTE DE PRUEBAS</b> · los clientes no ven esto y aquí no se crean pedidos";
    document.body.insertBefore(d, document.body.firstChild);
  }
  if (document.body) put(); else document.addEventListener("DOMContentLoaded", put);
  // ?celebra=1 → muestra la animación de «¡Pedido confirmado!» sin llenar el pedido
  if (/[?&]celebra=1/.test(location.search)) addEventListener("load", function () { import("/assets/celebra.js").then(function (m) { m.celebrar({ name: "Boris", code: "BS-PRUEBA" }); }); });
})();
