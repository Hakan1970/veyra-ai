# Fahrzeugdatenbank – Quellen und Lizenzen

Ergebnis: `src/data/catalog/catalog.json` (Marken, Modelle, Generationen, Bauzeit soweit bekannt).
Jeder Datensatz trägt seine Quelle (`source`) und die ID im Quellsystem (`sourceRef`).

| Quelle | Inhalt | Lizenz | Abruf |
|---|---|---|---|
| Wikidata | Automodelle (Q3231690) und Modellreihen (Q59773381), Marke, Hersteller, Bauzeit, Modellreihe, Herkunftsland der Marke | CC0 1.0 (gemeinfrei, keine Namensnennung nötig) | SPARQL, query.wikidata.org |
| NHTSA vPIC | Marken und Modelle des US-Markts (Pkw, MPV, leichte Nutzfahrzeuge) | Public Domain (Werk der US-Regierung) | vpic.nhtsa.dot.gov/api |

Links zu einem Datensatz: `https://www.wikidata.org/wiki/<sourceRef>` bzw. vPIC-Model-ID.

## Bereinigung
- Marken mit gleichem Namen (ohne Rechtsform) werden zusammengeführt; Landesgesellschaften und Untermarken
  ("Kia Motors", "Ford of Europe", "Fiat Professional") landen bei der Hauptmarke.
- Gepflegte Marken (`mapping.mjs`, CURATED) behalten ihre IDs (vw, audi, mercedes …), weil Datenpakete,
  FIN-Dekoder und gespeicherte Fahrzeuge darauf verweisen.
- Konzeptstudien, Rennwagen und Baugruppen (Getriebe, Motoren) werden verworfen.
- vPIC-Modelle werden nur ergänzt, wenn Wikidata sie nicht schon kennt.

## Grenzen
- Bauzeiten: Wikidata führt sie nur bei rund 8 % der Modelle. Lücken bleiben leer statt geraten.
- Motoren, Motorkennbuchstaben, Getriebe und Steuergeräte sind nicht in offenen Quellen in brauchbarer
  Qualität verfügbar. Dafür braucht es lizenzierte Daten (TecDoc, Hersteller-RMI nach VO (EU) 2018/858).
- Herkunftsland fehlt bei rund 240 meist historischen Kleinherstellern.

## Neu bauen
```
node tools/vehicle-db/build.mjs            # nutzt Cache (tools/vehicle-db/cache)
node tools/vehicle-db/build.mjs --refresh  # lädt alle Quellen neu
```
Danach `npm run build`.
