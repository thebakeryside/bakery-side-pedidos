// En el celular, las tablas (.tbl) se ven como tarjetas: cada celda lleva el nombre de su columna (data-label).
// Solo pone etiquetas; el aspecto lo da panel.css dentro de @media (max-width: 700px).
function label(tbl) {
  const ths = [...tbl.querySelectorAll("thead th")].map((th) => th.textContent.replace(/\s+/g, " ").trim());
  tbl.classList.add("mcards");
  tbl.querySelectorAll("tbody tr").forEach((tr) => {
    let i = 0;
    [...tr.children].filter((td) => !td.classList.contains("msum")).forEach((td) => {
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
// Tablas que se ordenan tocando el título (Costos): en el celular los títulos no se ven, así que va un selector arriba
function sorter(tbl) {
  const btns = [...tbl.querySelectorAll("thead .sortbtn")];
  const wrap = tbl.closest(".tbl-wrap") || tbl;
  if (!btns.length) return;
  const prev = wrap.previousElementSibling;
  if (prev?.classList.contains("msort")) { if (prev._tbl === tbl) return; prev.remove(); }
  const box = document.createElement("div"); box.className = "msort"; box._tbl = tbl;
  const cur = btns.find((b) => b.closest("th")?.getAttribute("aria-sort") !== "none");
  box.innerHTML = `<label>Ordenar por <select>${btns.map((b, i) => `<option value="${i}"${b === cur ? " selected" : ""}>${b.textContent.trim()}</option>`).join("")}</select></label><button type="button" aria-label="Invertir el orden">⇅</button>`;
  box.querySelector("select").onchange = (e) => btns[+e.target.value].click();
  box.querySelector("button").onclick = () => btns[+box.querySelector("select").value].click();
  wrap.before(box);
}
export function mobileTables(root) {
  let queued = false;
  const run = () => { queued = false; root.querySelectorAll("table.tbl").forEach((t) => { label(t); sorter(t); }); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(root, { childList: true, subtree: true });
  run();
}
