# WMI table (wmi.json) — notes

Built 2026-12-21 by `node fetch-wmi.mjs [cacheDir] [outFile]` (Node 22, no deps, ≤6 parallel requests, 5 retries with backoff, all responses cached).

## Source & license
NHTSA vPIC API (https://vpic.nhtsa.dot.gov/api/), US government work, public domain (cite "Source: NHTSA vPIC").
Endpoints used:
- `GetWMIsForManufacturer/?vehicleType=<T>`: lists every WMI of a vehicle type (9 calls). Checked as complete: the sum over the 9 types (13,095) equals the union of name-substring queries a–z (13,095 distinct WMIs, 11,703 manufacturer IDs).
- `DecodeWMI/<wmi>`: make name(s) per WMI (1,128 calls; a WMI can map to several makes).
- `GetManufacturerDetails/<id>`: country fallback for 58 manufacturers with no country on the WMI record.

## Filter
Kept vehicle types Passenger Car, Multipurpose Passenger Vehicle (MPV) (includes SUVs and vans), Truck (light + heavy), and Incomplete Vehicle (chassis cabs).
Dropped by their NHTSA label: Trailer 9,706, Motorcycle 1,587, Low Speed Vehicle 490, Bus 165, Off-Road Vehicle 19 WMIs. Each WMI has exactly one vehicle type in vPIC. The raw lists of dropped types are in the cache (`vt_*.json`) if they are needed later.

## Counts
- 1,432 entries, one per (wmi, make)
- 1,128 distinct WMIs: 864 with 3 characters, 264 with 6 characters (small makers: position 3 = '9' plus VIN positions 12–14, kept as given)
- 466 distinct makes; every entry has a country
- Entries by type: Truck 426, Passenger Car 384, Incomplete 324, MPV 298
- Top countries (entries): USA 801, Mexico 158, Canada 141, Japan 96, Germany 58, UK 33, China 26, South Korea 21, Italy 19, Brazil 13, Sweden 8, France 5
- Most makes on one WMI: 4T9072 (9, bus/truck chassis); 10T, 2C7 and 4P1 (8 each)

## Known gaps / caveats
- vPIC only has WMIs that manufacturers registered for the US market. Many European and Asian domestic-market WMIs are missing, for example TMB (Škoda), VSS (SEAT/Cupra), UU1 (Dacia), VF7 (Citroën), VR3/VR1 (Peugeot/DS, newer codes), SJN (Nissan UK), JMZ (Mazda Europe), LRW (Tesla Shanghai), LVS/LFV/LB3 (Chinese JVs), MA1/MAL (India), 8AJ (Toyota Argentina), VWV, XTA (Lada) and Z8T. These need a second source, such as ISO 3780 lists or Wikipedia's WMI table, which is CC BY-SA.
- `country` is copied from the vPIC WMI record and is sometimes odd. For example, W0L (Opel) says USA because GM registered it. Treat it as the registrant's country, not always the plant's.
- The country spelling follows vPIC (e.g. "UNITED KINGDOM (UK)" and "ENGLAND" both appear).
- `manufacturer` is the name DecodeWMI gives. `ref` is the vPIC Mfr_ID of the WMI holder.
- Manufacturer names made only of digits or symbols could not be cross-checked by substring. This does not affect completeness, because the listing comes from the vehicle-type queries.
