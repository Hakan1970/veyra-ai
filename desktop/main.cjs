/**
 * Veyra AI – Windows-Desktop-App (Electron-Hülle um die Web-App).
 * - Die App liegt in ./app und wird über das eigene Protokoll app:// geladen (sicherer Ursprung,
 *   damit Web Serial, Web Bluetooth und localStorage wie im Browser funktionieren).
 * - Web Serial: USB-Adapter und gekoppelte klassische Bluetooth-Adapter (Windows legt dafür COM-Ports an).
 * - Kennzeichen-Erkennung läuft nativ mit ONNX Runtime im Hauptprozess (schnell, offline).
 */
const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell, session, Menu, screen } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const APP_DIR = path.join(__dirname, "app");
const MODEL = app.isPackaged
  ? path.join(process.resourcesPath, "models", "plate_rtdetr.onnx")
  : path.join(__dirname, "models", "plate_rtdetr.onnx");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();

let win;

// ---------- Kennzeichen-Erkennung ----------
let ortSession, ortFailed;
function plateSession() {
  if (ortFailed) return Promise.reject(ortFailed); // nicht bei jedem Foto neu versuchen
  if (!ortSession) {
    ortSession = (async () => {
      const ort = require("onnxruntime-node");
      const s = await ort.InferenceSession.create(MODEL, { graphOptimizationLevel: "all" });
      mainLog("INFO", "Kennzeichen-Erkennung bereit (ONNX Runtime nativ)");
      return { ort, s };
    })().catch(e => {
      ortFailed = e; ortSession = undefined;
      mainLog("FEHLER", "Kennzeichen-Modell nativ nicht ladbar, die App nutzt die Browser-Variante: " + e.message);
      throw e;
    });
  }
  return ortSession;
}
ipcMain.handle("plates:detect", async (_e, buf) => {
  const { ort, s } = await plateSession();
  const input = new ort.Tensor("float32", new Float32Array(buf), [1, 3, 640, 640]);
  const out = await s.run({ pixel_values: input });
  return { logits: Float32Array.from(out.logits.data), boxes: Float32Array.from(out.pred_boxes.data) };
});
ipcMain.handle("app:version", () => app.getVersion());

// ---------- Protokolldatei (Tagesdatei unter %APPDATA%\Veyra AI\logs) ----------
const fs = require("node:fs");
const LOG_DIR = path.join(app.getPath("userData"), "logs");
function logFile() {
  const d = new Date();
  return path.join(LOG_DIR, `veyra-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.log`);
}
function writeLog(line) {
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); fs.appendFileSync(logFile(), line + "\r\n"); } catch { /* Datenträger voll o. Ä. */ }
}
const mainBacklog = [];
const mainLog = (lvl, msg) => {
  writeLog(`${new Date().toTimeString().slice(0, 8)}  ${lvl.padEnd(9)}  [Hauptprozess]  ${msg}`);
  // Auch in der Infoleiste der App zeigen (Fehlerzähler).
  const e = { level: lvl === "FEHLER" ? "error" : lvl === "WARNUNG" ? "warn" : "info", msg };
  if (win && !win.isDestroyed() && win.webContents && !win.webContents.isLoading()) win.webContents.send("log:main", e);
  else mainBacklog.push(e);
};
ipcMain.handle("log:backlog", () => mainBacklog.splice(0));
ipcMain.on("log:write", (_e, line) => writeLog(String(line).slice(0, 8000)));
ipcMain.handle("log:folder", () => { fs.mkdirSync(LOG_DIR, { recursive: true }); return shell.openPath(LOG_DIR); });
process.on("uncaughtException", e => mainLog("FEHLER", e.stack || String(e)));
process.on("unhandledRejection", e => mainLog("FEHLER", (e && e.stack) || String(e)));
let lastReload = 0;
app.on("render-process-gone", (_e, wc, d) => {
  mainLog("FEHLER", `Fenster abgestürzt: ${d.reason} (${d.exitCode})`);
  // Einmal pro Minute automatisch neu laden; Daten liegen im localStorage und bleiben erhalten.
  if (d.reason !== "clean-exit" && Date.now() - lastReload > 60000 && !wc.isDestroyed()) { lastReload = Date.now(); wc.reload(); }
});
app.on("child-process-gone", (_e, d) => mainLog("WARNUNG", `Prozess beendet: ${d.type} ${d.reason}`));
mainLog("INFO", `Start Veyra AI ${app.getVersion()} · Windows ${process.getSystemVersion()} · Electron ${process.versions.electron}`);

// ---------- Dialogtexte (die App schickt sie in ihrer Sprache, siehe src/ui/desktop-texts.ts) ----------
const TEXTS = {
  noAdapter: "Kein Adapter gefunden.",
  cancel: "Abbrechen",
  serialTitle: "Diagnoseadapter wählen (USB / Bluetooth-COM)",
  serialPair: "Bluetooth-Adapter vorher in Windows koppeln (Einstellungen → Bluetooth). Windows legt dann einen COM-Port an.",
  serialSupported: "Unterstützt: ELM327-kompatible Adapter (vLinker, OBDLink, ELM327). Delphi/Autocom-Geräte (DS150E) sind nicht kompatibel.",
  updateTitle: "Update bereit",
  updateReady: "Veyra AI {0} ist bereit.",
  updateDetail: "Jetzt neu starten und installieren? Sonst wird das Update beim nächsten Beenden installiert.",
  updateNow: "Jetzt neu starten",
  updateLater: "Später",
};
ipcMain.on("texts", (_e, t) => { for (const k of Object.keys(TEXTS)) if (typeof t?.[k] === "string") TEXTS[k] = t[k].slice(0, 500); });

// ---------- Geräteauswahl (Adapter) ----------
async function choose(title, items, detail) {
  if (!items.length) {
    await dialog.showMessageBox(win, { type: "info", title, message: TEXTS.noAdapter, detail, buttons: ["OK"] });
    return -1;
  }
  const r = await dialog.showMessageBox(win, {
    type: "question", title, message: title, detail,
    buttons: [...items.map(i => i.label), TEXTS.cancel], cancelId: items.length, noLink: true,
  });
  return r.response < items.length ? r.response : -1;
}

function setupDevices(ses) {
  ses.setPermissionCheckHandler((_wc, perm) => ["serial", "bluetooth", "clipboard-sanitized-write"].includes(perm));
  ses.setDevicePermissionHandler(d => d.deviceType === "serial" || d.deviceType === "bluetooth");

  ses.on("select-serial-port", async (event, ports, _wc, callback) => {
    event.preventDefault();
    const items = ports.map(p => ({ id: p.portId, label: `${p.portName ?? ""} ${p.displayName ? "– " + p.displayName : ""}`.trim() }));
    const i = await choose(TEXTS.serialTitle, items, `${TEXTS.serialPair}\n${TEXTS.serialSupported}`);
    callback(i >= 0 ? items[i].id : "");
  });
}

/**
 * Bluetooth LE: die App zeigt die Geräteliste selbst an (laufend aktualisiert) und meldet die Wahl zurück.
 * Electron ruft das Ereignis bei jedem neuen Gerät mit der ganzen Liste und einem neuen Callback auf.
 */
let answerBluetooth;
function setupBluetooth(wc) {
  wc.on("select-bluetooth-device", (event, devices, callback) => {
    event.preventDefault();
    answerBluetooth = callback;
    wc.send("ble:devices", devices.map(d => ({ id: d.deviceId, name: d.deviceName || "" })));
  });
}
ipcMain.on("ble:pick", (_e, id) => {
  const answer = answerBluetooth;
  answerBluetooth = undefined;
  if (answer) answer(String(id || "")); // leer = abgebrochen
});

// ---------- Profi-Adapter über J2534-Treiber ----------
const { J2534Bridge } = require("./j2534/bridge.cjs");
const j2534 = new J2534Bridge(
  app.isPackaged ? path.join(process.resourcesPath, "j2534") : path.join(__dirname, "j2534", "bin"),
  { onGone: () => { if (win && !win.isDestroyed()) win.webContents.send("j2534:gone"); }, log: msg => mainLog("INFO", msg) },
);
ipcMain.handle("j2534:list", () => j2534.list());
ipcMain.handle("j2534:open", (_e, id) => j2534.open(Number(id)));
ipcMain.handle("j2534:call", (_e, cmd, args) => j2534.call(String(cmd), ...(Array.isArray(args) ? args : [])));
ipcMain.handle("j2534:close", () => j2534.close());

function createWindow() {
  // Bei hoher Windows-Skalierung ist der Bildschirm kleiner als das Wunschfenster: dann den ganzen Platz nutzen.
  const area = screen.getPrimaryDisplay().workAreaSize;
  const small = area.width < 1400 || area.height < 900;
  win = new BrowserWindow({
    width: Math.min(1360, area.width), height: Math.min(860, area.height), minWidth: Math.min(700, area.width), minHeight: Math.min(480, area.height),
    backgroundColor: "#0e0f11", title: "Veyra AI", show: false,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true,
      backgroundThrottling: false }, // sonst laufen die Fristen der Adapterverbindung bei verdecktem Fenster stark verzögert
  });
  setupBluetooth(win.webContents);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("app://")) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
  });
  win.once("ready-to-show", () => { if (small) win.maximize(); win.show(); });
  win.on("unresponsive", () => mainLog("WARNUNG", "Fenster reagiert nicht"));
  win.on("responsive", () => mainLog("INFO", "Fenster reagiert wieder"));
  win.loadURL("app://veyra/index.html");
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle("app", req => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    if (p === "/models/plate_rtdetr.onnx") return net.fetch(pathToFileURL(MODEL).toString());
    const file = path.normalize(path.join(APP_DIR, p === "/" ? "index.html" : p));
    if (!file.startsWith(APP_DIR)) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  setupDevices(session.defaultSession);
  createWindow();
  require("./updater.cjs").setupUpdates(() => win, mainLog, TEXTS);
  // Modell im Hintergrund vorladen, damit das erste Foto schnell geprüft ist.
  plateSession().catch(() => {});
});

app.on("window-all-closed", () => app.quit());
