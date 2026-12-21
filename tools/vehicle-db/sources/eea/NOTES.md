# EU passenger-car variants — EEA CO2 monitoring data (Veyra AI vehicle DB, part `eu-eea`)

## Status (2026-12-21, 22:10 UTC)

**The EEA DISCODATA API was unavailable for the whole run.** `discodata.eea.europa.eu/sql` answered HTTP 503
("Temporary disruption to European Environment Agency online services", saved in `raw/eea-503-page.html`) on every
try from 20:39 to at least 22:06 UTC (retries every 2 min, log in `retry.log`). So:

- `eu_variants.json` (EEA, variant level) **has not been produced yet**. Run `node fetch-eea.mjs` when the EEA is back;
  it writes `eu_variants.json` + `stats.json` and caches every response in `raw/cache/` (rerun = offline).
- A **stop-gap** built from a third-party aggregation of the same EEA data is in `eu_models_gp_2012_2019.json`
  (model level only, see below).

## fetch-eea.mjs (Node 22, no deps)

1. Discovers tables `[CO2Emission].[latest].co2cars*` via INFORMATION_SCHEMA (falls back to `co2cars`,
   `co2cars_2022Fv26`, `co2cars_2023Fv28`, `co2cars_2024Fv30`, `co2cars_2025Pv31` — names taken from other projects'
   code, not verified live). The generic `co2cars` table holds older years; newer years have one table per release.
2. Per year picks one slice: final (`Status='F'`) over provisional, dedicated table over the generic one, newest
   version. Prevents double counting of P + F releases of the same year.
3. Per year: `SELECT Mk, Cn, Ft, Fm, ec, ep, T, SUM(r) ... GROUP BY ...` server-side, paged (`p`, `nrOfHits=10000`).
   Another project (github.com/michael11albrecht/mitlio, docs/car-catalog.md) reports the gateway **refuses GROUP BY /
   ORDER BY**. If so, the script switches automatically to `SELECT DISTINCT` (then `registrations` = null and the
   `< 10` filter can't be applied — stats.json says `"mode": "distinct"`). Not verifiable while the API is down.
4. Merges years client-side → `from`/`to`; normalises makes (`normMake`: VW / VOLKSWAGEN, VW / VOLKSWAGENVWVW →
   VOLKSWAGEN; MERCEDES BENZ / MERCEDES / MERCEDES-AMG → MERCEDES-BENZ; ŠKODA incl. mojibake `Ĺ KODA`, `\x8aKODA`,
   `` `ODA`` → SKODA; A.U.D.I → AUDI; "FORD (D)", "… GMBH/LIMITED" suffixes stripped; etc.). `makeRaw` = most frequent
   raw spelling, `makeRawAll` lists all when several. Fuel: electric→ev; */electric with Fm=P→phev, else hybrid;
   petrol/E85→petrol; diesel; lpg; NG/NG-biomethane/CNG→cng; hydrogen/unknown→other (follows EEA's own `FtTrim`
   harmonisation in github.com/eea/eea.esbootstrap.configs CO2_passenger_cars/query.sql). Extra fields kept:
   `fuelRaw`, `fuelMode`.
5. Drops rows with registrations < 10 and rows without commercial name; counts in `stats.json`.
   Tested against a local mock server only.

## Stop-gap: eu_models_gp_2012_2019.json (build-fallback-gp.mjs)

Source: `aggregated-classified.tsv` from github.com/gpinvestigativ/EEA-CO2-emissions-passenger-cars (Greenpeace
investigative unit; aggregation of the EEA dataset 2012–2019 **provisional**, EU-28 + IS/NO; one row per
year × country × Mk × Cn × Ft with registration count and average power). Only EEA-derived fields are used
(year, Mk, Cn, Ft, count, avg ep). **The repo has no licence file**; the underlying data is EEA (CC BY 4.0), the
derived numbers (sums, averages) are facts, but treat it as provisional and replace with the EEA run.

| | value |
|---|---|
| rows in TSV | 273 776 |
| kept records (make × model × fuel) | 29 842 |
| makes (normalised) | 163 |
| models (make+model) | 27 549 |
| registrations covered | 109 768 352 |
| years | 2012–2019 |
| dropped (< 10 registrations) | 21 545 records, 59 366 registrations |
| skipped (no/placeholder make or model, e.g. "°°") | 142 005 registrations |
| fuel | diesel 14 533, petrol 13 686, hybrid 562, ev 349, other 334, lpg 274, cng 103, phev 1 |

Limits: `ccm` = null, `type` = null, `kw` = registration-weighted **average** power of the model+fuel
(`kwIsAverage: true`), not a real variant. No fuel mode → plug-in hybrids mostly appear as `hybrid`.
`src` = `"eea-via-gpinvestigativ"`. Model names are raw national spellings ("GOLF", "GOLF VARIANT", "CLASSE A",
"SERIE 3" …) — no model normalisation done.

## Licence / attribution

Could not re-read the EEA pages (whole EEA site down). As cited by other projects, the dataset page is
https://www.eea.europa.eu/en/datahub/datahubitem-view/fa8b1229-3db6-495d-b18e-9c9b3267c02b and the EEA legal notice
https://www.eea.europa.eu/en/legal-notice: EEA content is CC BY 4.0 — free re-use incl. commercial, the EEA must be
acknowledged as source, the meaning must not be distorted. Suggested attribution:
"Source: European Environment Agency (EEA), Monitoring of CO2 emissions from passenger cars – Regulation (EU)
2019/631, CC BY 4.0." For the stop-gap add: "aggregated by Greenpeace investigative
(github.com/gpinvestigativ/EEA-CO2-emissions-passenger-cars)". **Verify the exact licence text on the EEA site
when it is back.**

## Gaps

- No EEA live data: 2020–2025 completely missing, no engine capacity, no type-approval type, no per-variant power.
- Mirrors searched: Hugging Face datasets API (≈30 queries: co2, eea, cars, discodata, …) — none of the EEA dataset;
  GitHub code/repo search — only partial copies (Italy-only openvehicle-data, BE/FR/DE 2022–24 PierreMrt, sample
  JSONs, mitlio's 11k-row consumption asset 2021–25 without registrations), the gpinvestigativ aggregate was the
  only EU-wide one; npm — nothing. github.com repo pages/releases are blocked by the proxy (only raw.* works).
- Raw files (untrusted) in `raw/`; `raw/mirror/gp-aggregated-classified.tsv` (31.7 MB).
