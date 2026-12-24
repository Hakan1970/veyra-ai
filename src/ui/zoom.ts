/**
 * Anzeigegröße der Windows-App. Im Browser übernimmt das der Browser selbst (Strg + Plus/Minus).
 * „Automatisch“ verkleinert die Oberfläche auf kleinen oder stark skalierten Bildschirmen, damit mehr hineinpasst.
 */
import type { Settings } from "../store/store";

interface ZoomBridge { getZoom(): number; setZoom(f: number): void }
const bridge = () => (window as any).veyraDesktop as ZoomBridge | undefined;

export const ZOOM_STEPS = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
export const canZoom = () => !!bridge()?.setZoom;

/** Größe, für die die Oberfläche entworfen ist. */
const FIT = { w: 1200, h: 800, min: 0.7 };

export function applyZoom(setting: Settings["zoom"]) {
  if (!canZoom()) return;
  const b = bridge()!, now = b.getZoom();
  const fit = Math.min(1, (innerWidth * now) / FIT.w, (innerHeight * now) / FIT.h);
  const f = setting === "auto" ? Math.max(FIT.min, Math.round(fit * 20) / 20) : Number(setting);
  if (Math.abs(f - now) > 0.001) b.setZoom(f);
}

/** Strg + Plus/Minus/0 und Strg + Mausrad. change liefert die neue Einstellung. */
export function bindZoom(current: () => Settings["zoom"], change: (z: Settings["zoom"]) => void) {
  if (!canZoom()) return;
  const step = (dir: 1 | -1) => {
    const now = bridge()!.getZoom();
    const next = dir > 0 ? ZOOM_STEPS.find(z => z > now + 0.01) : [...ZOOM_STEPS].reverse().find(z => z < now - 0.01);
    if (next) change(String(next));
  };
  addEventListener("keydown", e => {
    if (!e.ctrlKey || e.altKey) return;
    if (e.key === "+" || e.key === "=") step(1);
    else if (e.key === "-") step(-1);
    else if (e.key === "0") change("auto");
    else return;
    e.preventDefault();
  });
  let last = 0;
  addEventListener("wheel", e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    if (Date.now() - last < 120 || !e.deltaY) return;
    last = Date.now();
    step(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  addEventListener("resize", () => { if (current() === "auto") applyZoom("auto"); });
}
