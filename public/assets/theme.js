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
