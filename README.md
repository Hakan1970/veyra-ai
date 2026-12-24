# Veyra AI – KI-Kfz-Diagnose (Prototyp)

Modulare Web-App (PWA-fähig) für Werkstattdiagnose. Läuft auf Windows, Android-Tablets und Smartphones.

## Module
- `src/core/types.ts` – alle Schnittstellen (Adapter, Fahrzeug, Steuergeräte, KI, Funktionen, Protokoll)
- `src/core/diagnostics.ts` – Scan (UDS je Steuergerät oder OBD-II), Freeze-Frame, Live-Daten, Löschen
- `src/hardware/` – Treiber: `elm327.ts` (echt, BLE/USB), `j2534.ts` (Profi-Adapter, nur Windows-App), `simulator.ts` (Demo-Fahrzeug), `transport.ts`
- `src/protocol/` – `obd2.ts` (SAE J1979/J2012), `uds.ts` (ISO 14229)
- `src/data/` – Hersteller/Modelle/Steuergeräte-Pakete, FIN-Dekoder, Fehlercodes, Funktionskatalog
- `src/data/catalog/` – offene Fahrzeugdatenbank (alle Marken und Modelle, Wikidata CC0 + NHTSA vPIC gemeinfrei), erzeugt von `tools/vehicle-db/build.mjs`, Quellen in `tools/vehicle-db/SOURCES.md`
- `src/ai/` – `rules.ts` (lokal, steuergeräteübergreifend), `claude.ts` (Claude Opus 5.5 über API)
- `src/safety/guard.ts` – Freigabeprüfung, Rollen, ProcedureRunner (Spannung, Sicherung, Verifikation, Wiederherstellung)
- `src/store/` – Repository (lokal; später Cloud)
- `src/ui/` – Controller + Views, Design in `styles.css`

## Bauen
```
npm install
npm run build     # erzeugt dist/index.html (eine Datei)
npm run dev       # Entwicklungsserver, dann /dev.html öffnen
```

## Sprachen

Deutsch, Englisch, Türkisch, Französisch, Spanisch, Italienisch, Polnisch, Niederländisch, Portugiesisch, Rumänisch, Tschechisch (Einstellungen → Sprache).

- Texte stehen im Code als `l("Deutsch", "English")`, die übrigen Sprachen in `src/i18n/<Sprache>.json` mit dem englischen Text als Schlüssel. Fehlt ein Eintrag, erscheint Englisch.
- `npm run i18n:check` findet fehlende, überzählige und fehlerhafte Einträge; `npm run i18n:check -- --list` gibt alle Texte als Vorlage aus.
- Neue Sprache: in `src/core/lang.ts` eintragen und die JSON-Datei anlegen.
- Protokoll und Logdatei bleiben deutsch.

## Im Auto testen
ELM327 mit **Bluetooth LE** (z. B. Vgate iCar Pro BLE, OBDLink CX) oder USB.
Veyra sucht das Fahrzeug zuerst fest über CAN 11/500, dann automatisch und über die übrigen Protokolle. Bleibt das Auto stumm, bleibt der Adapter verbunden („Fahrzeug erneut suchen“).
Danach misst Veyra, mit welcher Betriebsart der Adapter am zuverlässigsten antwortet, und liest die FIN automatisch (OBD-II 0902, UDS 22F190, KWP 1A90). Manche älteren Autos geben sie auf keinem Weg aus.
`dist/index.html` in Chrome/Edge öffnen (Android, Windows) bzw. über HTTPS hosten (z. B. GitHub Pages).

### Welche Adapter gehen
| Adapter | Windows-App | Browser (Chrome/Edge) |
| --- | --- | --- |
| ELM327-kompatibel, Bluetooth LE (z. B. vLinker MC+, Vgate iCar Pro BLE, OBDLink CX) | ja | ja |
| ELM327-kompatibel, USB (z. B. vLinker FS, OBDLink SX/EX) | ja, als COM-Port | ja, am PC |
| ELM327-kompatibel, klassisches Bluetooth (z. B. OBDLink MX+) | ja, in Windows koppeln (COM-Port) | am PC, nach dem Koppeln |
| Profi-Adapter mit J2534-Treiber (API 04.04), USB, Bluetooth oder WLAN | ja, nur lesend | nein |
| Geräte mit eigenem, nicht veröffentlichtem Protokoll (Autocom CDP+, Delphi DS150E, reine Hersteller-Dongles) | nein | nein |

### J2534 (`desktop/j2534/`)
Treiber sind meist 32-Bit-DLLs. Darum lädt sie ein eigenes kleines Programm (`helper.c`, x86 und x64), das `bridge.cjs` steuert; das Protokoll liegt in `src/hardware/j2534.ts`.
Test mit nachgebautem Treiber: Windows `desktop\j2534\build.cmd test`, Linux `desktop/j2534/build-mingw.sh` (MinGW und Wine), danach `node desktop/j2534/test/test.mjs`.

## Testseite
https://hakan1970.github.io/veyra-ai/ – `index.html` im Hauptverzeichnis ist die fertig gebaute App (wird von `npm run build` erzeugt und mit eingecheckt), die Quelle ist `dev.html`.
Fahrzeugfotos: Wikimedia Commons, Urheber und Lizenz werden bei jedem Foto angezeigt.

## Windows-App

`desktop/` enthält die Electron-Hülle. Bei jedem Push mit Codeänderung baut `.github/workflows/windows.yml`
Setup- und portable `.exe` und legt ein GitHub-Release an. Lokal: `npm run build`, `dist/index.html` nach
`desktop/app/` kopieren, Modell nach `desktop/models/plate_rtdetr.onnx`, dann `cd desktop && npm install && npm start`.
Protokoll: Infoleiste unten rechts bzw. Strg+Umschalt+L; die Windows-App schreibt zusätzlich nach
`%APPDATA%\Veyra AI\logs\`.
