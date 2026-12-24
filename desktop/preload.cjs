const { contextBridge, ipcRenderer, webFrame } = require("electron");

let j2534Gone = () => {};
ipcRenderer.on("j2534:gone", () => j2534Gone());

contextBridge.exposeInMainWorld("veyraDesktop", {
  platform: "windows",
  /** Bild als Float32 [1,3,640,640] (RGB, 0..1); liefert Logits und Boxen des Kennzeichen-Detektors. */
  detectPlates: buf => ipcRenderer.invoke("plates:detect", buf),
  version: () => ipcRenderer.invoke("app:version"),
  /** Protokollzeile in die Tagesdatei schreiben. */
  log: line => ipcRenderer.send("log:write", line),
  /** Dialogtexte in der Sprache der App. */
  setTexts: texts => ipcRenderer.send("texts", texts),
  /** Laufend aktualisierte Liste der Bluetooth-LE-Geräte [{ id, name }] und die Antwort darauf (leer = abbrechen). */
  onBleDevices: cb => { ipcRenderer.on("ble:devices", (_e, list) => cb(list)); },
  pickBle: id => ipcRenderer.send("ble:pick", id),
  /** Profi-Adapter über J2534-Treiber (siehe j2534/bridge.cjs). */
  j2534: {
    list: () => ipcRenderer.invoke("j2534:list"),
    open: id => ipcRenderer.invoke("j2534:open", id),
    call: (cmd, ...args) => ipcRenderer.invoke("j2534:call", cmd, args),
    close: () => ipcRenderer.invoke("j2534:close"),
    onGone: cb => { j2534Gone = cb; },
  },
  /** Anzeigegröße, 1 = 100 %. */
  getZoom: () => webFrame.getZoomFactor(),
  setZoom: f => webFrame.setZoomFactor(f),
  openLogFolder: () => ipcRenderer.invoke("log:folder"),
  /** Meldungen des Hauptprozesses (frühere und neue) an die Infoleiste geben. */
  onMainLog: cb => { ipcRenderer.invoke("log:backlog").then(list => list.forEach(cb)); ipcRenderer.on("log:main", (_e, entry) => cb(entry)); },
});
