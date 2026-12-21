const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("veyraDesktop", {
  platform: "windows",
  /** Bild als Float32 [1,3,640,640] (RGB, 0..1); liefert Logits und Boxen des Kennzeichen-Detektors. */
  detectPlates: buf => ipcRenderer.invoke("plates:detect", buf),
  version: () => ipcRenderer.invoke("app:version"),
  /** Protokollzeile in die Tagesdatei schreiben. */
  log: line => ipcRenderer.send("log:write", line),
  openLogFolder: () => ipcRenderer.invoke("log:folder"),
});
