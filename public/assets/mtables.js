// En el celular, las tablas (.tbl) se ven como tarjetas: cada celda lleva el nombre de su columna (data-label).
// Solo pone etiquetas; el aspecto lo da panel.css dentro de @media (max-width: 700px).
function label(tbl) {
  const ths = [...tbl.querySelectorAll("thead th")].map((th) => th.textContent.replace(/\s+/g, " ").trim());
  tbl.classList.add("mcards");
  tbl.querySelectorAll("tbody tr").forEach((tr) => {
    let i = 0;
    [...tr.children].forEach((td) => {
      const span = Number(td.getAttribute("colspan") || 1);
      const l = span > 1 ? "" : ths[i] || "";
      if (td.dataset.label !== l) td.dataset.label = l;
      td.classList.toggle("mfull", span > 1 || !l);
      // celdas con varios campos (Menú: nombre, descripción, alérgenos…): la etiqueta va arriba y el contenido usa todo el ancho
      td.classList.toggle("mstack", td.querySelectorAll("input:not([type=hidden]), select, textarea").length > 1);
      i += span;
    });
  });
}
export function mobileTables(root) {
  let queued = false;
  const run = () => { queued = false; root.querySelectorAll("table.tbl").forEach(label); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(root, { childList: true, subtree: true });
  run();
}
