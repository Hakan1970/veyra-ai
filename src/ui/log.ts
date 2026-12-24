/**
 * Protokoll für Testfahrten: sammelt Fehler, Warnungen, Adapter-Verkehr (ELM327 gesendet/empfangen)
 * und App-Ereignisse. Unten rechts zeigt eine Infoleiste die letzte Meldung; ein Klick öffnet das
 * Protokoll zum Filtern, Kopieren und Speichern. Die letzten Einträge überstehen einen Neustart
 * (localStorage). In der Windows-App schreibt der Hauptprozess zusätzlich eine Tagesdatei.
 */
import { l, tr, type Lang, type L } from "../core/lang";

export type Level = "error" | "warn" | "info" | "tx" | "rx";
export interface Entry { t: number; level: Level; src: string; msg: string }

const KEY = "veyra-log";
const MAX = 3000, KEEP = 600;
const entries: Entry[] = load();
/** Einträge früherer Läufe: im Protokoll sichtbar, aber nicht mitgezählt. */
const earlier = new Set(entries);
let bar: HTMLElement | undefined, panel: HTMLElement | undefined;
let filter: "all" | "error" | "adapter" | "app" = "all";
let open = false, dirty = false, seenErrors = 0;
/** Oberfläche des Protokolls in der App-Sprache. Die Einträge selbst und die Datei bleiben deutsch. */
let lang: Lang = "de";
const T = (x: L) => esc(tr(x, lang));
export function setLogLang(v: Lang) { if (v === lang) return; lang = v; if (panel) { buildPanel(); render(); } }
const desk = () => (window as any).veyraDesktop;

function load(): Entry[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as Entry[]).slice(-KEEP); } catch { return []; }
}
let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(entries.slice(-KEEP))); } catch { /* voll */ } }, 400);
}

const text = (v: unknown): string => {
  if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? "\n" + v.stack.split("\n").slice(1, 4).join("\n") : ""}`;
  if (typeof v === "string") return v;
  try { return JSON.stringify(v); } catch { return String(v); }
};

/** Laute Quellen (z. B. viele Fotos ohne Netz) nur begrenzt protokollieren, damit echte Fehler sichtbar bleiben. */
const NOISY: Record<string, number> = { Fotos: 3 };
const noisyCount: Record<string, number> = {};

export function log(level: Level, src: string, ...parts: unknown[]) {
  record(level, src, true, ...parts);
}

function record(level: Level, src: string, toFile: boolean, ...parts: unknown[]) {
  if (src in NOISY) {
    const n = (noisyCount[src] = (noisyCount[src] ?? 0) + 1);
    if (n === NOISY[src] + 1) { parts = [`Weitere Meldungen „${src}“ werden bis zum Neustart ausgeblendet.`]; level = "info"; }
    else if (n > NOISY[src]) return;
  }
  const e: Entry = { t: Date.now(), level, src, msg: parts.map(text).join(" ").slice(0, 4000) };
  entries.push(e);
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
  persist();
  if (toFile) try { desk()?.log?.(line(e)); } catch { /* egal */ }
  schedule();
}
export const logError = (src: string, ...p: unknown[]) => log("error", src, ...p);
export const logWarn = (src: string, ...p: unknown[]) => log("warn", src, ...p);
export const logInfo = (src: string, ...p: unknown[]) => log("info", src, ...p);

const pad = (n: number, l = 2) => String(n).padStart(l, "0");
const time = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`; };
const TAG: Record<Level, string> = { error: "FEHLER", warn: "WARNUNG", info: "INFO", tx: "→ ADAPTER", rx: "← ADAPTER" };
const TAG_UI: Record<Level, L> = { error: l("FEHLER", "ERROR"), warn: l("WARNUNG", "WARNING"), info: l("INFO", "INFO"), tx: l("→ ADAPTER", "→ ADAPTER"), rx: l("← ADAPTER", "← ADAPTER") };
const line = (e: Entry) => `${time(e.t)}  ${TAG[e.level].padEnd(9)}  [${e.src}]  ${e.msg}`;

function visible() {
  return entries.filter(e =>
    filter === "all" ? true :
    filter === "error" ? e.level === "error" || e.level === "warn" :
    filter === "adapter" ? e.level === "tx" || e.level === "rx" || e.src === "Adapter" :
    e.level !== "tx" && e.level !== "rx");
}

function report() {
  const d = new Date();
  const head = [
    `Veyra AI – Protokoll vom ${d.toLocaleString("de-DE")}`,
    `Umgebung: ${desk() ? "Windows-App" : "Browser"} · ${navigator.userAgent}`,
    `Bildschirm: ${screen.width}×${screen.height} · Sprache: ${navigator.language}`,
    "".padEnd(60, "-"),
  ];
  return head.concat(entries.map(line)).join("\r\n");
}

// ---------- Oberfläche ----------
let raf = 0;
function schedule() {
  if (!bar) return;
  dirty = true;
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (dirty) render(); });
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function render() {
  dirty = false;
  if (!bar || !panel) return;
  const count = (level: Level) => entries.filter(e => e.level === level && !earlier.has(e)).length;
  const errors = count("error"), warns = count("warn");
  const last = [...entries].reverse().find(e => e.level !== "tx" && e.level !== "rx") ?? entries[entries.length - 1];
  const fresh = errors > seenErrors;
  bar.className = `logbar${fresh ? " bad" : warns ? " warn" : ""}${open ? " on" : ""}`;
  bar.innerHTML = `<span class="lb-dot"></span><span class="lb-n">${errors ? T(l("Fehler: {0}", "Errors: {0}", errors)) : T(l("Keine Fehler", "No errors"))}${warns ? ` · ${T(l("Warnungen: {0}", "Warnings: {0}", warns))}` : ""}</span>`
    + `<span class="lb-msg">${last ? esc(`${time(last.t).slice(0, 8)} ${last.msg.split("\n")[0]}`) : T(l("Protokoll bereit", "Log ready"))}</span>`;
  panel.hidden = !open;
  if (!open) return;
  seenErrors = errors;
  const rows = visible().slice(-800);
  const list = panel.querySelector<HTMLElement>(".lp-list")!;
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 30;
  list.innerHTML = rows.length
    ? rows.map(e => `<div class="lp-row ${e.level}"><time>${time(e.t)}</time><b>${esc(tr(TAG_UI[e.level], lang))}</b><i>${esc(e.src)}</i><span>${esc(e.msg)}</span></div>`).join("")
    : `<p class="lp-empty">${T(l("Keine Einträge.", "No entries."))}</p>`;
  if (atEnd) list.scrollTop = list.scrollHeight;
  panel.querySelectorAll<HTMLButtonElement>("[data-f]").forEach(b => b.classList.toggle("on", b.dataset.f === filter));
}

async function save() {
  const name = `veyra-protokoll-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
  const blob = new Blob(["\ufeff" + report()], { type: "text/plain;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  logInfo("Protokoll", `Gespeichert als ${name}`);
}

function toggle(v = !open) { open = v; render(); }

function buildPanel() {
  if (!bar || !panel) return;
  bar.title = tr(l("Protokoll öffnen (Strg+Umschalt+L)", "Open log (Ctrl+Shift+L)"), lang);
  panel.setAttribute("aria-label", tr(l("Protokoll", "Log"), lang));
  panel.innerHTML = `<header>
      <strong>${T(l("Protokoll", "Log"))}</strong>
      <nav>${([["all", l("Alle", "All")], ["error", l("Nur Fehler", "Errors only")], ["adapter", l("Adapter", "Adapter")], ["app", l("App", "App")]] as const).map(([k, x]) => `<button type="button" data-f="${k}">${T(x)}</button>`).join("")}</nav>
      <span class="lp-sp"></span>
      <button type="button" data-a="copy">${T(l("Kopieren", "Copy"))}</button>
      <button type="button" data-a="save">${T(l("Speichern", "Save"))}</button>
      ${desk()?.openLogFolder ? `<button type="button" data-a="folder">${T(l("Ordner", "Folder"))}</button>` : ""}
      <button type="button" data-a="clear">${T(l("Leeren", "Clear log"))}</button>
      <button type="button" data-a="close" aria-label="${T(l("Schließen", "Close"))}">✕</button>
    </header><div class="lp-list" role="log"></div>`;
}

export function mountLog() {
  bar = Object.assign(document.createElement("button"), { type: "button" });
  bar.addEventListener("click", () => toggle());
  panel = document.createElement("section");
  panel.className = "logpanel";
  panel.hidden = true;
  buildPanel();
  panel.addEventListener("click", async ev => {
    const b = (ev.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.dataset.f) { filter = b.dataset.f as typeof filter; render(); return; }
    switch (b.dataset.a) {
      case "copy":
        try { await navigator.clipboard.writeText(report()); const old = b.textContent; b.textContent = `${tr(l("Kopiert", "Copied"), lang)} ✓`; setTimeout(() => (b.textContent = old), 1500); }
        catch { save(); }
        break;
      case "save": save(); break;
      case "folder": desk().openLogFolder(); break;
      case "clear": entries.length = 0; seenErrors = 0; persist(); render(); break;
      case "close": toggle(false); break;
    }
  });
  document.body.append(panel, bar);
  document.addEventListener("keydown", e => { if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "l") { e.preventDefault(); toggle(); } });
  render();
}

/** Globale Fehler und Konsolenausgaben mitschneiden. Früh aufrufen. */
export function installLog() {
  window.addEventListener("error", e => {
    const t = e.target as HTMLElement | null;
    if (t && t !== (window as any) && (t as HTMLImageElement).src) return; // Bildfehler meldet die App selbst
    logError("App", e.error ?? e.message, e.filename ? `(${e.filename.split("/").pop()}:${e.lineno})` : "");
  });
  window.addEventListener("unhandledrejection", e => logError("App", e.reason ?? "Unbehandelter Fehler"));
  const ce = console.error.bind(console), cw = console.warn.bind(console);
  console.error = (...a: unknown[]) => { ce(...a); logError("Konsole", ...a); };
  console.warn = (...a: unknown[]) => { cw(...a); logWarn("Konsole", ...a); };
  window.addEventListener("online", () => logInfo("Netz", "Wieder online"));
  window.addEventListener("offline", () => logWarn("Netz", "Keine Internetverbindung"));
  logInfo("App", `Start (${desk() ? "Windows-App" : "Browser"})`);
  // Hauptprozess schreibt selbst in die Datei; hier nur anzeigen.
  desk()?.onMainLog?.((e: { level: Level; msg: string }) => record(e.level, "Hauptprozess", false, e.msg));
  desk()?.version?.().then((v: string) => logInfo("App", `Version ${v}`)).catch(() => {});
}
