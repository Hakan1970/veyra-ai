/** Rendern, Routing und Ereignisse. Views sind reine Funktionen des Controller-Zustands. */
import { Controller, ROUTES, type Route } from "./controller";
import { shell, voltReadout } from "./views/shell";
import { apply as applyPlates } from "./plates";
import { logWarn, setLogLang } from "./log";
import { sendDesktopTexts } from "./desktop-texts";
import { voltArc, voltState } from "./views/home";
import { home } from "./views/home";
import { vehicleView } from "./views/vehicle";
import { diagView, liveCards } from "./views/diag";
import { aiView } from "./views/ai";
import { serviceView, codingView } from "./views/functions";
import { historyView, reportText } from "./views/history";
import { settingsView } from "./views/settings";
import { modalView } from "./views/modals";
import { functionById } from "../data/functions";
import { fmt, setLocale } from "./html";
import { applyZoom, bindZoom } from "./zoom";

export function mount(root: HTMLElement) {
  const c = new Controller();
  (window as any).__diag = c; // für Tests in der Konsole

  const view = () => {
    switch (c.route) {
      case "vehicle": return vehicleView(c);
      case "diag": return diagView(c);
      case "ai": return aiView(c);
      case "service": return serviceView(c);
      case "coding": return codingView(c);
      case "history": return historyView(c);
      case "settings": return settingsView(c);
      default: return home(c);
    }
  };

  const applyTheme = () => {
    const t = c.db.settings.theme;
    if (t === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
    document.documentElement.lang = c.lang;
    setLocale(c.lang);
    setLogLang(c.lang);
    sendDesktopTexts(c.lang);
    applyZoom(c.db.settings.zoom);
  };

  const renderModal = () => {
    const el = document.getElementById("modal");
    if (el) el.innerHTML = modalView(c).s;
  };

  const renderAll = () => {
    const a = document.activeElement as HTMLInputElement | null;
    const id = a?.id;
    const sel = a && "selectionStart" in a ? [a.selectionStart, a.selectionEnd] : null;
    const scrollY = window.scrollY;
    root.innerHTML = shell(c, view()).s;
    applyPlates(root);
    renderModal();
    // Tabellen auf dem Smartphone: Spaltenname an jede Zelle hängen
    root.querySelectorAll<HTMLTableElement>("table.stack").forEach(t => {
      const heads = [...t.querySelectorAll("thead th")].map(th => th.textContent ?? "");
      t.querySelectorAll("tbody tr").forEach(tr => [...tr.children].forEach((td, i) => ((td as HTMLElement).dataset.l = heads[i] ?? "")));
    });
    if (id) {
      const n = document.getElementById(id) as HTMLInputElement | null;
      if (n) { n.focus({ preventScroll: true }); if (sel && n.setSelectionRange) try { n.setSelectionRange(sel[0], sel[1]); } catch { /* */ } }
    }
    // Nur wenn nötig: scrollTo bricht ein laufendes Scrollen ab.
    if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
    const msgs = root.querySelector(".msgs");
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
  };

  const renderVolt = () => {
    const v = document.getElementById("volt");
    if (v) v.outerHTML = voltReadout(c).s;
    const big = document.getElementById("volt-big");
    const arc = document.getElementById("volt-arc");
    const st = document.getElementById("volt-state");
    if (big && c.voltage !== undefined) big.textContent = fmt(c.voltage, 2);
    if (arc) arc.setAttribute("stroke-dasharray", `${voltArc(c.voltage)} 100`);
    if (st) { const s = voltState(c.voltage); st.className = s.cls; st.textContent = c.t(s.key); st.closest(".gauge")?.setAttribute("class", `gauge ${s.cls}`); }
  };

  // Neu zeichnen ersetzt die Knöpfe. Geschieht das zwischen Drücken und Loslassen, geht der Klick verloren: so lange warten.
  type Scope = Parameters<typeof c.onChange>[0];
  let pressed = 0;
  const waiting = new Set<Scope>();
  const release = () => {
    clearTimeout(pressed);
    pressed = 0;
    const scopes = [...waiting];
    waiting.clear();
    (scopes.includes("all") ? ["all" as const] : scopes).forEach(draw);
  };
  addEventListener("pointerdown", () => { clearTimeout(pressed); pressed = window.setTimeout(release, 1500); }, true);
  for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => { if (pressed) setTimeout(release); }, true); // erst nach dem Klick

  c.onChange = (scope = "all") => { if (pressed) waiting.add(scope); else draw(scope); };
  const draw = (scope: Scope) => {
    if (scope === "live") { const l = document.getElementById("live"); if (l) l.innerHTML = liveCards(c).s; renderVolt(); return; }
    if (scope === "volt") return renderVolt();
    if (scope === "modal") return renderModal();
    renderAll();
  };

  const route = () => {
    const h = location.hash.slice(1) as Route;
    c.route = ROUTES.includes(h) ? h : "home";
    renderAll();
    window.scrollTo(0, 0);
  };
  addEventListener("hashchange", route);

  const actions: Record<string, (arg: string, el: HTMLElement) => void | Promise<void>> = {
    openConnect: () => c.set("modal", { kind: "connect" }),
    connect: k => c.connect(k as "ble" | "usb" | "demo" | "j2534"),
    disconnect: () => { c.disconnect(); c.set("modal", undefined); },
    pickBle: id => c.pickBle(id),
    pickJ2534: id => c.pickJ2534(id),
    searchVehicle: () => c.searchVehicle(),
    closeModal: () => {
      if (c.modal?.kind === "run" && c.modal.run.phase === "running") return;
      const abort = c.modal?.kind === "connect" && c.adapterState === "connecting";
      c.j2534Devices = undefined;
      c.set("modal", undefined);
      if (abort) c.disconnect();
    },
    // Ein Klick daneben soll einen laufenden Verbindungsversuch nicht abbrechen.
    scrim: (_, el) => { if (el === lastTarget && c.adapterState !== "connecting") actions.closeModal("", el); },
    confirmOk: () => { const m = c.modal; c.set("modal", undefined); if (m?.kind === "confirm") m.onOk(); },
    go: r => { location.hash = r; },
    scan: () => c.runScan(),
    analyze: () => c.analyze(),
    askClear: () => c.askClear(),
    diagTab: t => c.set("diagTab", t as any),
    liveParam: id => c.toggleLiveParam(id),
    toggleLive: () => c.toggleLive(),
    makeFilter: r => c.set("makeFilter", r as any),
    make: id => { c.vehicleDraft = { ...c.vehicleDraft, make: id, model: undefined, engine: undefined }; c.modelQuery = ""; c.onChange(); },
    selectVehicle: id => { c.selectVehicle(id); location.hash = "home"; },
    readVin: () => c.readVinIntoDraft(),
    run: id => { const f = functionById(id); if (f) c.openRun(f); },
    startRun: () => c.startRun(),
    runConfirm: v => c.answerConfirm(v === "1"),
    ack: (_, el) => { if (c.modal?.kind === "run") { c.modal.run.ack = (el as HTMLInputElement).checked; c.onChange("modal"); } },
    charger: (_, el) => c.setCharger((el as HTMLInputElement).checked),
    readCoding: id => c.readCoding(id),
    bit: v => { const [b, i] = v.split(".").map(Number); c.toggleBit(b, i); },
    writeCoding: () => c.writeCoding(),
    historyTab: t => c.set("historyTab", t as any),
    report: id => c.set("modal", { kind: "report", sessionId: id }),
    copyReport: async id => {
      const s = c.db.sessions.find(x => x.id === id);
      if (!s) return;
      try { await navigator.clipboard.writeText(reportText(c, s)); c.notify(c.t("copied")); } catch { c.notify(c.l("Kopieren nicht möglich", "Copying failed")); }
    },
    print: () => {
      if (c.sandboxed) return c.notify(c.t("printBlocked"));
      try { window.print(); } catch { c.notify(c.t("printBlocked")); }
    },
    pickModel: i => c.pickModel(+i),
    openFault: (code, el) => { const det = el.closest("details"); c.openFault = det?.open ? "" : code; },
  };

  // Foto nicht ladbar (offline, Vorschau): Skizze statt kaputtem Bild.
  root.addEventListener("error", e => { const t = e.target as HTMLElement; if (t.tagName === "IMG") { t.closest(".mimg")?.classList.add("failed"); logWarn("Fotos", "Foto nicht ladbar:", decodeURIComponent(((t as HTMLImageElement).dataset.anon ?? (t as HTMLImageElement).src).split("/").pop() ?? "")); } }, true);

  let lastTarget: EventTarget | null = null;
  root.addEventListener("click", e => {
    lastTarget = e.target;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el || (el as HTMLButtonElement).disabled) return;
    const [name, ...rest] = el.dataset.act!.split(":");
    const fn = actions[name];
    if (!fn) return;
    if (el.tagName === "A") e.preventDefault();
    fn(rest.join(":"), el);
  });

  root.addEventListener("input", e => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.runinput && c.modal?.kind === "run") { c.modal.run.inputs[el.dataset.runinput] = el.value.toUpperCase(); return; }
    if (el.dataset.input === "vin") { c.vehicleDraft.vin = el.value.toUpperCase(); c.onChange(); }
    else if (el.dataset.input === "makeq") { c.makeQuery = el.value; c.onChange(); }
    else if (el.dataset.input === "modelq") { c.modelQuery = el.value; c.onChange(); }
    else if (el.id === "symptom") c.symptom = el.value;
  });

  root.addEventListener("change", e => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.input === "model") { c.vehicleDraft.model = el.value; c.vehicleDraft.engine = undefined; c.onChange(); return; }
    if (el.hasAttribute("data-save")) {
      (c.db.settings as any)[el.name] = el.value;
      c.save();
      applyTheme();
      c.onChange();
    }
  });

  root.addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const data = new FormData(f);
    if (f.dataset.form === "vehicle") c.saveVehicle(data);
    else if (f.dataset.form === "analyze") { c.symptom = String(data.get("symptom") ?? ""); c.analyze(); }
    else if (f.dataset.form === "chat") { const q = String(data.get("q") ?? ""); c.sendChat(q); }
  });

  addEventListener("keydown", e => { if (e.key === "Escape" && c.modal) actions.closeModal("", root); });

  bindZoom(() => c.db.settings.zoom, z => {
    c.db.settings.zoom = z;
    c.save();
    applyZoom(z);
    c.notify(z === "auto" ? c.l("Anzeigegröße: automatisch", "Display size: automatic") : c.l("Anzeigegröße: {0} %", "Display size: {0}%", Math.round(+z * 100)));
  });
  applyTheme();
  route();
}
