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
  // ?celebra=1 → botón para ver la animación con sonido (el celular solo deja sonar después de un toque). &sonido=b prueba la otra campanita.
  if (/[?&]celebra=1/.test(location.search)) addEventListener("load", function () {
    var b = document.createElement("button");
    b.type = "button"; b.textContent = "▶ Ver la animación con sonido";
    b.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;border:0;border-radius:999px;padding:14px 22px;background:#1C1714;color:#F6F7DE;font:600 15px system-ui,sans-serif;box-shadow:0 6px 20px rgb(0 0 0 / .25)";
    b.onclick = function () {
      try { var AC = window.AudioContext || window.webkitAudioContext; if (AC && !window.__tbsAC) window.__tbsAC = new AC(); window.__tbsAC && window.__tbsAC.resume && window.__tbsAC.resume(); } catch (e) {}
      b.remove();
      import("/assets/celebra.js?v=6").then(function (m) { m.celebrar({ name: "Boris", code: "BS-PRUEBA" }).then(function () { document.body.append(b); }); });
    };
    document.body.append(b);
  });
})();
