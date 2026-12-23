# Fahrzeugdatenbank – Quellen und Lizenzen

Ergebnis: `src/data/catalog/catalog.json` mit Marken, Modellen/Generationen, Bauzeiten (soweit bekannt),
Zusatznamen, Motorfamilien und FIN-Herstellercodes (WMI). Jeder Datensatz trägt Quelle und Quell-ID.

**Umfang: nur Marken aus Europa und Asien** (Hakan, 21.12.2026). US-Marken, ihre Landesgesellschaften
und reine US-Marktmodelle sind ausgeschlossen. Ausnahme **Ford Europa** (Hakan, 21.12.2026): nur Modelle des
europäischen Markts (Liste FORD_EU in `mapping.mjs`) und FIN-Codes der europäischen Werke (WF0, VS6, SFA, NM0).

| Quelle | Inhalt | Lizenz | Skript |
|---|---|---|---|
| Wikidata | Automodelle, Modellreihen, Lkw-/Transportermodelle, Marke, Hersteller, Bauzeit, Modellreihe, Aliase, Motorfamilien (P516), Herkunftsland | CC0 1.0 | `build.mjs`, `sources/wd-deep/fetch-wd-deep.mjs` |
| NHTSA vPIC | nur FIN-Herstellercodes (WMI) der EU-/Asien-Marken | Public Domain (US Government Work) | `sources/wmi/fetch-wmi.mjs` |
| Gepflegt | FIN-Herstellercodes, die im NHTSA-Register fehlen (ISO 3780), `mapping.mjs` CURATED_WMI | Fakten | – |
| Wikipedia (deutsch) | nur Produktionszeitraum (von/bis) aus der Modell-Infobox, gängige Marken, Stand 23.12.2026 | Fakten; Artikeltexte (CC BY-SA 4.0) werden nicht übernommen | `sources/dewiki/fetch-years.mjs` |
| EEA CO2-Monitoring (vorbereitet) | jede EU-Neuzulassung seit 2010 mit Hubraum, kW, Kraftstoff | CC BY 4.0, Quelle EEA | `sources/eea/fetch-eea.mjs` |

Die EEA-Schnittstelle war am 21.12.2026 von 20:39 bis 22:08 UTC durchgehend gestört (HTTP 503). Das Skript
ist fertig, aber noch nicht gegen die echte Schnittstelle gelaufen. Danach muss `build.mjs` die Ausgabe
`sources/eea/eu_variants.json` noch einlesen.
Bewusst nicht verwendet: eine Greenpeace-Aufbereitung der EEA-Daten auf GitHub (keine Lizenzangabe).

## Bereinigung
- Gleichnamige Marken werden zusammengeführt, Untermarken und Landesgesellschaften landen bei der Hauptmarke.
- Gepflegte Marken (`mapping.mjs`, CURATED) behalten ihre IDs (vw, audi, mercedes …).
- Konzeptstudien, Rennwagen und Baugruppen werden verworfen.
- Herkunftsland: Ursprungsland, Staat, Gründungsort, Hauptsitz (in dieser Reihenfolge), Korrekturen in COUNTRY_FIX.

## Grenzen
- Bauzeiten: Wikidata bei rund 14 % der Modelle, dazu 1822 aus Wikipedia-Infoboxen und 294 gepflegte in `src/data/catalog/years.ts` (Allgemeinwissen, ohne Quelle); Motorfamilien bei rund 4 % (Wikidata führt Familien wie EA888, keine Motorkennbuchstaben).
- Motorkennbuchstaben, Varianten, Steuergeräte: nur über lizenzierte Daten (TecDoc, Hersteller-RMI nach VO (EU) 2018/858).

## Neu bauen
```
node tools/vehicle-db/sources/wmi/fetch-wmi.mjs tools/vehicle-db/sources/wmi/raw tools/vehicle-db/sources/wmi/wmi.json
node tools/vehicle-db/build.mjs                      # einmal, legt den Wikidata-Cache an
node tools/vehicle-db/sources/wd-deep/fetch-wd-deep.mjs
node tools/vehicle-db/build.mjs                      # [--refresh] lädt alles neu
NODE_USE_ENV_PROXY=1 node tools/vehicle-db/sources/dewiki/fetch-years.mjs   # Bauzeiten, gedrosselt, rund 20 Minuten; danach build.mjs erneut
node tools/vehicle-db/media.mjs                      # Fotos-Index neu, falls gewünscht
npm run build
```
