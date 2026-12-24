/**
 * Automatische Updates aus den GitHub-Releases (nur installierte Version, nicht die portable .exe).
 * Lädt eine neue Version im Hintergrund und fragt dann, ob jetzt neu gestartet werden soll.
 */
const { app, dialog } = require("electron");

function setupUpdates(getWin, log, TEXTS) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  let autoUpdater;
  try { ({ autoUpdater } = require("electron-updater")); } catch (e) { log("WARNUNG", "Update-Modul fehlt: " + e.message); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-available", i => log("INFO", `Update ${i.version} gefunden, wird geladen`));
  autoUpdater.on("update-not-available", () => log("INFO", "Keine neue Version"));
  autoUpdater.on("error", e => log("WARNUNG", "Update-Prüfung fehlgeschlagen: " + (e && e.message)));
  autoUpdater.on("update-downloaded", async i => {
    log("INFO", `Update ${i.version} bereit`);
    const r = await dialog.showMessageBox(getWin(), {
      type: "info", title: TEXTS.updateTitle, message: TEXTS.updateReady.replace("{0}", i.version),
      detail: TEXTS.updateDetail,
      buttons: [TEXTS.updateNow, TEXTS.updateLater], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (r.response === 0) autoUpdater.quitAndInstall(true, true);
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

module.exports = { setupUpdates };
