# Wikidata deep pass (CC0) – notes

Run it with `node fetch-wd-deep.mjs` (Node 22, no dependencies). Add `--refresh` to download everything again. Helpers are in `lib.mjs`.
Downloads are cached in `raw/` (441 files, 61 MB, untrusted). The script reads the first pass (`tools/vehicle-db/cache/wd_models.json` plus `wd_brands_*.json`) and does not change it. You can set a different path with `WD_FIRST_CACHE`.
Class sets are cached under file names that include a hash of their root classes. If you change a root list, the set is downloaded again.
A full run without a cache takes about 10 minutes and sends about 440 SPARQL queries. Each query uses a VALUES list of at most 300 entries, and there is a pause of at least 0.8 s between queries.

## 1. More models: `wd_extra_models.json`, 1,846 items (none of them in the first pass)
- **a) Instances of all P279* subclasses of Q3231690/Q59773381:** this finds only 7 subclasses. The only one with relevant instances is Q55407666, "model year of a specific car model" (48 items). Truck model Q21546143 adds 971 more. These are taken without an owner filter.
- **b) Items found through their owner:** for 8,337 owners (the 1,282 first-pass brands and manufacturers, plus every P31 Q786820 automobile manufacturer, Q10429667 car brand and Q936518 truck manufacturer), the script takes items with P1716 or P176 = owner, and keeps those whose P31 or P279 is in the class tree of Q1420 car, Q193468 van, Q580939 commercial vehicle or Q2666883 LCV (11,537 classes, including body styles such as SUV Q192152 and coupé Q213853), or in Q29048322 vehicle model. Many models are attached only with **P279** (for example "subclass of sports car"): 521 items.
- **Excluded**, together with all their subclasses (32.7k classes): concept, racing, fictional and model cars, prototypes, motorcycles, buses and bus chassis, tractors, engines, aircraft, military vehicles, fire engines, disambiguation pages and lists.
- **Fields:** id, en, de, brands, mfrs, start, end, series, cls, plus `via` (how the item was found). For the years the script uses the same properties as the first pass.
- **Coverage:** brand or manufacturer 1,604 · German label 1,017 · start year 204 · series 38.
- **cls breakdown:** truck model 971 · car Q1420 372 · vehicle model 95 · truck Q43193 75 · model year 48 · LCV 24 · coupé 19 · SUV 17 · van 14 · electric car 13 · passenger car Q1144312 12 · …
- **Noise:** some one-off cars, coachwork specials and military trucks remain. Filter on `cls`/`via` and apply the build's JUNK regex.
- **`wd_extra_brands.json`:** 146 new brand or manufacturer ids (en, de, ISO country from P17 or P495 → P297; 107 have a country).

## 2. Engines: `wd_engines.json`, 1,079 engines, 473 models linked (784 links)
- **Model → engine links:** P516 (powered by) on the model, plus P1535 (used by) on the engine.
- **Other engines included:** every engine with P176 = a first-pass owner. Engines with no P176 are included only when their label starts with a brand name. Example: EA888 Q78605869 has no manufacturer.
- **Engine class tree:** P279* of Q12757 internal combustion engine, Q15057021 engine model, Q15057020 engine family, Q118017625 engine series and Q114567014 electric motor model.
- **Filters:** engines are dropped if they are in the aircraft-engine tree, or if they are not linked to a car model and either their P366/P1535 points to aircraft, ships, locomotives or racing cars, or their label says so. Generic classes linked by P516 ("V8 engine") are dropped unless the label has a brand prefix or an engine code.
- **Properties checked against the data:**

  | Field | Property | Engines with value |
  |---|---|---|
  | displacement (`ccm`) | **P8628** (not P2234 or P3092) | 270 |
  | power (`kw`) | P2109 | 61 |
  | cylinders (`cyl`) | P1100 | 573 |
  | fuel | **P618** source of energy, en label | 292 |
  | manufacturer (`mfr`) | P176 | 835 |
  | aliases | skos:altLabel en/de | 385 |

- **Unit handling:**
  - Displacement is converted from cm³ Q1022113, l Q11582 or in³ Q2140397.
  - 12 values in millimetres (Q174789) are data errors and are ignored.
  - Power is converted from kW Q3320608, PS Q160857, hp Q2276380, MW or W.
- **Other engine properties that exist but are not output:** P1002 configuration, P2556/P2557 bore/stroke, P1078 valves, P1211 fuel system, P1247 compression ratio.
- **Gaps:**
  - Power and displacement are sparse.
  - There are no variant-level codes (for example CJSA or CHHB). Wikidata models engine *families* (EA888, OM654, B47, N47, EA189, M54, JZ, K).
  - A few aircraft or industrial engines still slip through (for example BMW 132K).

## 3. Years: `wd_years.json`, 653 of 14,416 models that had no years (562 with both start and end)
Sources, by how many models they were chosen for:

| Source | Models |
|---|---|
| en/de description (regex "1997–2003", "since 2019") | 434 |
| label | 50 |
| P580/P582 qualifiers on P516 | 87 |
| … on P176 | 76 |
| … on P793 | 42 |
| … on P279 | 23 |
| … on P527 | 16 |
| … on P2043/P2048/P2049/P3039 | 28 |
| … on P1071 | 10 |
| … on P2348 | 8 |
| … on P31 | 4 |
| … on P144 | 3 |

- **Order of preference:** qualifiers on P31/P279/P179/P1716/P176, then description or label, then the other statements. Qualifiers on website, logo or social-media statements are ignored.
- **Gave nothing:** qualifiers on **P179**, P2031/P2032 and P7124/P7125. P729/P730 were already used in the first pass.
- **Gap:** about 13.8k models still have no years. The real source for these is the Wikipedia infobox ("Produktionszeitraum"), which this pass does not use.

## 4. Aliases: `wd_aliases.json`, 3,935 models, 8,014 aliases (skos:altLabel en+de, deduplicated case-insensitively, ≤ 80 characters)
- **Examples:** "Mercedes-Benz W639" / "V-Class" for the Viano, and rebadges such as Isuzu Trooper → "Acura SLX", "Holden Monterey".
- **Noise:** some aliases are generic ("Short Wheel Base") and should be filtered before they are used for matching.
