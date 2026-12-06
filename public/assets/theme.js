// Tema de los paneles: automático (según el celular), claro u oscuro. Se recuerda en este equipo.
const KEY = "tbs_tema";
const sys = matchMedia("(prefers-color-scheme: dark)"), phone = matchMedia("(max-width: 700px)"); // la computadora queda siempre clara
export const themePref = () => { try { return localStorage.getItem(KEY) || "auto"; } catch { return "auto"; } };
export function applyTheme() {
  const p = themePref(), dark = phone.matches && (p === "oscuro" || (p === "auto" && sys.matches));
  document.documentElement.classList.toggle("tbs-dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#1C1714");
}
export function setTheme(p) { try { localStorage.setItem(KEY, p); } catch {} applyTheme(); }
sys.addEventListener?.("change", applyTheme); phone.addEventListener?.("change", applyTheme);
applyTheme();

// Botón de arriba: cambia entre claro y oscuro (en «Más → Tema» se puede volver a Automático)
const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
function paintBtn() {
  const b = document.getElementById("themeBtn"); if (!b) return;
  const dark = document.documentElement.classList.contains("tbs-dark");
  b.innerHTML = dark ? SUN : MOON;
  b.setAttribute("aria-label", dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
}
document.getElementById("themeBtn")?.addEventListener("click", () => {
  setTheme(document.documentElement.classList.contains("tbs-dark") ? "claro" : "oscuro");
  document.querySelectorAll("#msheet [data-theme]").forEach((x) => x.setAttribute("aria-checked", x.dataset.theme === themePref()));
});
new MutationObserver(paintBtn).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
paintBtn();
