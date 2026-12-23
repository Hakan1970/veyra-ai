const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("veyraDesktop", {
  platform: "windows",
  /** Bild als Float32 [1,3,640,640] (RGB, 0..1); liefert Logits und Boxen des Kennzeichen-Detektors. */
  detectPlates: buf => ipcRenderer.invoke("plates:detect", buf),
  version: () => ipcRenderer.invoke("app:version"),
  /** Protokollzeile in die Tagesdatei schreiben. */
  log: line => ipcRenderer.send("log:write", line),
  /** Dialogtexte in der Sprache der App. */
  setTexts: texts => ipcRenderer.send("texts", texts),
  openLogFolder: () => ipcRenderer.invoke("log:folder"),
  /** Meldungen des Hauptprozesses (frühere und neue) an die Infoleiste geben. */
  onMainLog: cb => { ipcRenderer.invoke("log:backlog").then(list => list.forEach(cb)); ipcRenderer.on("log:main", (_e, entry) => cb(entry)); },
});
