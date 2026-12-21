/** Rendern, Routing und Ereignisse. Views sind reine Funktionen des Controller-Zustands. */
import { Controller, ROUTES, type Route } from "./controller";
import { shell, voltReadout } from "./views/shell";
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
    window.scrollTo(0, scrollY);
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

  c.onChange = scope => {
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
    connect: k => c.connect(k as "ble" | "usb" | "demo"),
    disconnect: () => { c.disconnect(); c.set("modal", undefined); },
    closeModal: () => {
      if (c.modal?.kind === "run" && c.modal.run.phase === "running") return;
      c.stopSpin();
      c.set("modal", undefined);
    },
    scrim: (_, el) => { if (el === lastTarget) actions.closeModal("", el); },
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
      try { await navigator.clipboard.writeText(reportText(c, s)); c.notify(c.t("copied")); } catch { c.notify("Clipboard?"); }
    },
    print: () => {
      if (c.sandboxed) return c.notify(c.t("printBlocked"));
      try { window.print(); } catch { c.notify(c.t("printBlocked")); }
    },
    pickModel: i => c.pickModel(+i),
    viewModel: () => { const d = c.vehicleDraft; const m = c.modelStrip.find(x => x.name === d.model); if (m) c.openViewer(m); },
    viewerStep: d => c.viewerStep(+d),
    viewerGo: i => c.viewerGo(+i),
    viewerSpin: () => c.toggleSpin(),
    openFault: (code, el) => { const det = el.closest("details"); c.openFault = det?.open ? "" : code; },
  };

  // Foto nicht ladbar (offline, Vorschau): Skizze statt kaputtem Bild.
  root.addEventListener("error", e => { const t = e.target as HTMLElement; if (t.tagName === "IMG") t.closest(".mimg, .v-thumbs button, .sel-photo")?.classList.add("failed"); }, true);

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

  addEventListener("keydown", e => {
    if (e.key === "Escape" && c.modal) actions.closeModal("", root);
    if (c.modal?.kind === "viewer" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) c.viewerStep(e.key === "ArrowRight" ? 1 : -1);
  });

  // 3D-Ansicht: Neigen per Zeiger, Drehen per Ziehen (wechselt zur nächsten Perspektive).
  let drag: { x: number; moved: boolean } | undefined;
  root.addEventListener("pointermove", e => {
    const st = (e.target as HTMLElement).closest<HTMLElement>("[data-viewer]");
    if (!st) return;
    const b = st.getBoundingClientRect();
    const px = (e.clientX - b.left) / b.width - 0.5, py = (e.clientY - b.top) / b.height - 0.5;
    st.style.setProperty("--ry", `${(px * 16).toFixed(2)}deg`);
    st.style.setProperty("--rx", `${(-py * 10).toFixed(2)}deg`);
    st.style.setProperty("--gx", `${((px + 0.5) * 100).toFixed(1)}%`);
    if (drag && Math.abs(e.clientX - drag.x) > 48) { c.viewerStep(e.clientX < drag.x ? 1 : -1); drag = { x: e.clientX, moved: true }; }
  });
  root.addEventListener("pointerdown", e => {
    const st = (e.target as HTMLElement).closest<HTMLElement>("[data-viewer]");
    if (st && !(e.target as HTMLElement).closest("button")) drag = { x: e.clientX, moved: false };
  });
  addEventListener("pointerup", () => { drag = undefined; });
  root.addEventListener("pointerleave", e => {
    const st = (e.target as HTMLElement).closest?.<HTMLElement>("[data-viewer]");
    if (st) { st.style.setProperty("--ry", "0deg"); st.style.setProperty("--rx", "0deg"); }
  }, true);

  applyTheme();
  route();
}
