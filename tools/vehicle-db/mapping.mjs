// Handgepflegte Zuordnungen. Die IDs der kuratierten Marken bleiben stabil, weil Datenpakete,
// FIN-Dekoder und gespeicherte Fahrzeuge darauf verweisen.
// US-Marken sind auf Hakans Wunsch (21.12.2026) nicht enthalten: nur EU und Asien. Ausnahme: Ford Europa (Hakan, 21.12.2026).
export const CURATED = [
  { id: "audi", name: "Audi", cc: "DE", group: "VAG" }, { id: "vw", name: "Volkswagen", cc: "DE", group: "VAG" },
  { id: "seat", name: "SEAT", cc: "ES", group: "VAG" }, { id: "cupra", name: "Cupra", cc: "ES", group: "VAG" },
  { id: "skoda", name: "Škoda", cc: "CZ", group: "VAG" }, { id: "porsche", name: "Porsche", cc: "DE", group: "VAG" },
  { id: "bmw", name: "BMW", cc: "DE", group: "BMW" }, { id: "mini", name: "MINI", cc: "GB", group: "BMW" },
  { id: "mercedes", name: "Mercedes-Benz", cc: "DE", group: "Mercedes" }, { id: "smart", name: "smart", cc: "DE", group: "Mercedes" },
  { id: "opel", name: "Opel", cc: "DE", group: "Stellantis" }, { id: "peugeot", name: "Peugeot", cc: "FR", group: "Stellantis" },
  { id: "citroen", name: "Citroën", cc: "FR", group: "Stellantis" }, { id: "ds", name: "DS", cc: "FR", group: "Stellantis" },
  { id: "fiat", name: "Fiat", cc: "IT", group: "Stellantis" }, { id: "alfa", name: "Alfa Romeo", cc: "IT", group: "Stellantis" },
  { id: "abarth", name: "Abarth", cc: "IT", group: "Stellantis" }, { id: "renault", name: "Renault", cc: "FR", group: "Renault" },
  { id: "dacia", name: "Dacia", cc: "RO", group: "Renault" }, { id: "volvo", name: "Volvo", cc: "SE" },
  { id: "ford", name: "Ford", cc: "DE", group: "Ford Europa" }, { id: "jaguar", name: "Jaguar", cc: "GB", group: "JLR" }, { id: "landrover", name: "Land Rover", cc: "GB", group: "JLR" },
  { id: "toyota", name: "Toyota", cc: "JP", group: "Toyota" }, { id: "lexus", name: "Lexus", cc: "JP", group: "Toyota" },
  { id: "honda", name: "Honda", cc: "JP" }, { id: "nissan", name: "Nissan", cc: "JP" }, { id: "mazda", name: "Mazda", cc: "JP" },
  { id: "mitsubishi", name: "Mitsubishi", cc: "JP" }, { id: "subaru", name: "Subaru", cc: "JP" }, { id: "suzuki", name: "Suzuki", cc: "JP" },
  { id: "hyundai", name: "Hyundai", cc: "KR", group: "Hyundai" }, { id: "kia", name: "Kia", cc: "KR", group: "Hyundai" },
  { id: "genesis", name: "Genesis", cc: "KR", group: "Hyundai" }, { id: "byd", name: "BYD", cc: "CN" },
  { id: "mg", name: "MG", cc: "GB", group: "SAIC" }, { id: "polestar", name: "Polestar", cc: "SE" },
];

// Europa (EU, EFTA, UK und weitere europäische Länder).
export const EU_COUNTRIES = new Set("DD AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB NO CH IS LI MC SM AD RS BA ME MK AL UA BY MD TR RU GE AM".split(" "));
export const ASIA_COUNTRIES = new Set("JP KR KP CN TW HK IN MY ID TH VN PH SG IR PK UZ KZ AZ".split(" "));

// Namensvarianten, die auf eine Marke zusammengeführt werden.
export const NAME_FIX = {
  "VW": "Volkswagen", "Volkswagen Pkw": "Volkswagen", "Volkswagen Nutzfahrzeuge": "Volkswagen", "Volkswagen Commercial Vehicles": "Volkswagen",
  "Mercedes": "Mercedes-Benz", "Mercedes Benz": "Mercedes-Benz", "Daimler-Benz": "Mercedes-Benz", "Mercedes-AMG": "Mercedes-Benz",
  "Bayerische Motoren Werke": "BMW", "Skoda": "Škoda", "Škoda Auto": "Škoda", "Seat": "SEAT", "Citroen": "Citroën",
  "Land-Rover": "Land Rover", "Mini": "MINI", "Smart": "smart", "MG Motor": "MG", "Morris Garages": "MG",
  "Alfa-Romeo": "Alfa Romeo", "Rolls Royce": "Rolls-Royce", "Ram": "RAM",
  "Genesis Motor": "Genesis", "Tata Motors Limited": "Tata", "Tata Motors": "Tata", "Tata Motors Passenger Vehicles": "Tata",
  "Mahindra & Mahindra": "Mahindra", "Mahindra Electric": "Mahindra",
};
// Keine Automarken (Zulieferer, Karosseriebauer-Konzerne, Behörden …) werden über die Daten selbst ausgefiltert;
// hier nur offensichtliche Fehlzuordnungen.
export const BRAND_BLOCKLIST = new Set([]);

// Korrekturen, wo Wikidata kein oder ein irreführendes Herkunftsland liefert (Marken-ID → ISO-Land).
export const COUNTRY_FIX = {
  austin: "GB", daf: "NL", praga: "CZ", nsu: "DE", spyker: "NL", ram: "US", freightliner: "US", fuldamobil: "DE",
  pontiac: "US", wanderer: "DE", stoewer: "DE", perodua: "MY", haval: "CN", leapmotor: "CN", arcfox: "CN", kandi: "CN",
  walter: "CZ", "laurin-klement": "CZ", aeolus: "CN", holden: "AU",
};

// FIN-Herstellercodes (WMI, ISO 3780) der EU- und Asien-Marken, die im NHTSA-Register fehlen
// oder dort auf eine US-Gesellschaft zeigen. Werte = Marken-ID.
export const CURATED_WMI = {
  WVW: "vw", WVG: "vw", WV1: "vw", WV2: "vw", WV3: "vw", VWV: "vw", "3VW": "vw", "9BW": "vw", LSV: "vw", LFV: "vw",
  WAU: "audi", WUA: "audi", TRU: "audi", WA1: "audi", LFA: "audi",
  TMB: "skoda", TMP: "skoda", VSS: "seat", VSE: "seat", WP0: "porsche", WP1: "porsche",
  WBA: "bmw", WBS: "bmw", WBY: "bmw", WBX: "bmw", "4US": "bmw", "5UX": "bmw", WMW: "mini",
  WDB: "mercedes", WDC: "mercedes", WDD: "mercedes", WDF: "mercedes", W1K: "mercedes", W1N: "mercedes", W1V: "mercedes", W1W: "mercedes", VSA: "mercedes", WME: "smart",
  W0L: "opel", W0V: "opel", VF3: "peugeot", VR3: "peugeot", VF7: "citroen", VR7: "citroen", VR1: "ds",
  VF1: "renault", VF6: "renault", UU1: "dacia", UU3: "dacia",
  ZFA: "fiat", ZFC: "fiat", ZAR: "alfa", ZLA: "lancia", ZFF: "ferrari", ZHW: "lamborghini", ZAM: "maserati",
  YV1: "volvo", YV4: "volvo", LYV: "volvo", YS3: "saab", YSM: "polestar", LPS: "polestar",
  SAJ: "jaguar", SAL: "landrover", SAD: "jaguar", SCC: "lotus", SCB: "bentley", SCA: "rolls-royce", SCF: "aston-martin", SBM: "mclaren",
  XTA: "lada", "X7L": "renault",
  JTD: "toyota", JTN: "toyota", JTE: "toyota", JTM: "toyota", JT2: "toyota", SB1: "toyota", NMT: "toyota", VNK: "toyota", AHT: "toyota", JTH: "lexus", JTJ: "lexus",
  JHM: "honda", SHH: "honda", SHS: "honda", JHL: "honda", JN1: "nissan", JN8: "nissan", SJN: "nissan", VSK: "nissan", VWA: "nissan",
  JMZ: "mazda", JM1: "mazda", JMB: "mitsubishi", JA4: "mitsubishi", JF1: "subaru", JF2: "subaru", JSA: "suzuki", TSM: "suzuki", MA3: "suzuki",
  KMH: "hyundai", TMA: "hyundai", MAL: "hyundai", NLH: "hyundai", KNA: "kia", KNE: "kia", KND: "kia", U5Y: "kia", U6Y: "kia", KMU: "genesis",
  LGX: "byd", LC0: "byd", SDP: "mg", LSJ: "mg", L6T: "geely", LB3: "geely", LVV: "chery", MA1: "mahindra", MAT: "tata", JAL: "isuzu", JDA: "daihatsu",
};

// Ford-Modelle des europäischen Markts (Namensanfang). Generationen ("Focus IV") werden mit erfasst.
export const FORD_EU = [
  "Fiesta", "Focus", "Kuga", "Mondeo", "C-Max", "Grand C-Max", "S-Max", "Galaxy", "Puma", "Ka", "Ka+", "Street Ka", "SportKa", "B-Max",
  "EcoSport", "Fusion", "Escort", "Orion", "Sierra", "Scorpio", "Granada", "Taunus", "Cortina", "Capri", "Consul", "Anglia", "Zephyr",
  "Zodiac", "Corsair", "Prefect", "Popular", "Pilot", "Eifel", "Köln", "Rheinland", "Cougar", "Probe", "Maverick", "Edge", "Explorer",
  "Mustang Mach-E", "Mustang", "Ranger", "Transit", "Tourneo", "E-Transit", "Courier", "P100", "Streetka", "Puma Gen-E", "Bronco",
];
// Ausnahmen innerhalb der Namensliste: Ableger anderer Märkte.
export const FORD_NOT_EU = /north american|vereinigte staaten|amerika|australi|argentin|brasil|china|lightning|sport trac|bronco (ii|sport)|mustang (i|ii|iv|svo|svt|mach 1|rtr|ssp)\b|shelby|focus electric|fcv|energi|fusion hybrid|escape/i;
// FIN-Codes der europäischen Ford-Werke.
Object.assign(CURATED_WMI, { WF0: "ford", NM0: "ford", VS6: "ford", SFA: "ford" });
