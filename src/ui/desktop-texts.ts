import { l, tr, type Lang } from "../core/lang";

/** Texte der nativen Dialoge in der Windows-App. Schlüssel wie TEXTS in desktop/main.cjs, dort stehen die deutschen Vorgaben. */
const TEXTS = {
  noAdapter: l("Kein Adapter gefunden.", "No adapter found."),
  cancel: l("Abbrechen", "Cancel"),
  serialTitle: l("Diagnoseadapter wählen (USB / Bluetooth-COM)", "Choose diagnostic adapter (USB / Bluetooth COM)"),
  serialPair: l("Bluetooth-Adapter vorher in Windows koppeln (Einstellungen → Bluetooth). Windows legt dann einen COM-Port an.", "Pair Bluetooth adapters in Windows first (Settings → Bluetooth). Windows then creates a COM port."),
  serialSupported: l("Unterstützt: ELM327-kompatible Adapter (vLinker, OBDLink, ELM327). Delphi/Autocom-Geräte (DS150E) sind nicht kompatibel.", "Supported: ELM327-compatible adapters (vLinker, OBDLink, ELM327). Delphi/Autocom devices (DS150E) are not compatible."),
  bleTitle: l("Bluetooth-LE-Adapter wählen", "Choose Bluetooth LE adapter"),
  bleHint: l("Adapter einstecken, Zündung an. Wird er nicht gelistet, über „USB / COM“ verbinden.", "Plug in the adapter, ignition on. If it is not listed, connect via “USB / COM”."),
  updateTitle: l("Update bereit", "Update ready"),
  updateReady: l("Veyra AI {0} ist bereit.", "Veyra AI {0} is ready."),
  updateDetail: l("Jetzt neu starten und installieren? Sonst wird das Update beim nächsten Beenden installiert.", "Restart and install now? Otherwise the update is installed the next time you quit."),
  updateNow: l("Jetzt neu starten", "Restart now"),
  updateLater: l("Später", "Later"),
};

export function sendDesktopTexts(lang: Lang) {
  (window as any).veyraDesktop?.setTexts?.(Object.fromEntries(Object.entries(TEXTS).map(([k, x]) => [k, tr(x, lang)])));
}
