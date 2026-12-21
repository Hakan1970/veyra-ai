/**
 * Automatische Updates aus den GitHub-Releases (nur installierte Version, nicht die portable .exe).
 * Lädt eine neue Version im Hintergrund und fragt dann, ob jetzt neu gestartet werden soll.
 */
const { app, dialog } = require("electron");

function setupUpdates(getWin, log) {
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
      type: "info", title: "Update bereit", message: `Veyra AI ${i.version} ist bereit.`,
      detail: "Jetzt neu starten und installieren? Sonst wird das Update beim nächsten Beenden installiert.",
      buttons: ["Jetzt neu starten", "Später"], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (r.response === 0) autoUpdater.quitAndInstall();
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

module.exports = { setupUpdates };
