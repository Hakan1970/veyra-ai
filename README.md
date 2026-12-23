# Veyra AI – KI-Kfz-Diagnose (Prototyp)

Modulare Web-App (PWA-fähig) für Werkstattdiagnose. Läuft auf Windows, Android-Tablets und Smartphones.

## Module
- `src/core/types.ts` – alle Schnittstellen (Adapter, Fahrzeug, Steuergeräte, KI, Funktionen, Protokoll)
- `src/core/diagnostics.ts` – Scan (UDS je Steuergerät oder OBD-II), Freeze-Frame, Live-Daten, Löschen
- `src/hardware/` – Treiber: `elm327.ts` (echt, BLE/USB), `simulator.ts` (Demo-Fahrzeug), `transport.ts`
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
`dist/index.html` in Chrome/Edge öffnen (Android, Windows) bzw. über HTTPS hosten (z. B. GitHub Pages).
Klassische Bluetooth-Adapter (SPP) gehen im Browser nicht.

## Testseite
https://hakan1970.github.io/veyra-ai/ – `index.html` im Hauptverzeichnis ist die fertig gebaute App (wird von `npm run build` erzeugt und mit eingecheckt), die Quelle ist `dev.html`.
Fahrzeugfotos: Wikimedia Commons, Urheber und Lizenz werden bei jedem Foto angezeigt.

## Windows-App

`desktop/` enthält die Electron-Hülle. Bei jedem Push mit Codeänderung baut `.github/workflows/windows.yml`
Setup- und portable `.exe` und legt ein GitHub-Release an. Lokal: `npm run build`, `dist/index.html` nach
`desktop/app/` kopieren, Modell nach `desktop/models/plate_rtdetr.onnx`, dann `cd desktop && npm install && npm start`.
Protokoll: Infoleiste unten rechts bzw. Strg+Umschalt+L; die Windows-App schreibt zusätzlich nach
`%APPDATA%\Veyra AI\logs\`.
