// Handgepflegte Zuordnungen. Die IDs der kuratierten Marken bleiben stabil, weil Datenpakete,
// FIN-Dekoder und gespeicherte Fahrzeuge darauf verweisen.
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
  { id: "jaguar", name: "Jaguar", cc: "GB", group: "JLR" }, { id: "landrover", name: "Land Rover", cc: "GB", group: "JLR" },
  { id: "ford", name: "Ford", cc: "US" }, { id: "jeep", name: "Jeep", cc: "US", group: "Stellantis" },
  { id: "dodge", name: "Dodge", cc: "US", group: "Stellantis" }, { id: "chrysler", name: "Chrysler", cc: "US", group: "Stellantis" },
  { id: "tesla", name: "Tesla", cc: "US" }, { id: "chevrolet", name: "Chevrolet", cc: "US", group: "GM" },
  { id: "toyota", name: "Toyota", cc: "JP", group: "Toyota" }, { id: "lexus", name: "Lexus", cc: "JP", group: "Toyota" },
  { id: "honda", name: "Honda", cc: "JP" }, { id: "nissan", name: "Nissan", cc: "JP" }, { id: "mazda", name: "Mazda", cc: "JP" },
  { id: "mitsubishi", name: "Mitsubishi", cc: "JP" }, { id: "subaru", name: "Subaru", cc: "JP" }, { id: "suzuki", name: "Suzuki", cc: "JP" },
  { id: "hyundai", name: "Hyundai", cc: "KR", group: "Hyundai" }, { id: "kia", name: "Kia", cc: "KR", group: "Hyundai" },
  { id: "genesis", name: "Genesis", cc: "KR", group: "Hyundai" }, { id: "byd", name: "BYD", cc: "CN" },
  { id: "mg", name: "MG", cc: "GB", group: "SAIC" }, { id: "polestar", name: "Polestar", cc: "SE" },
];

// Europa (EU, EFTA, UK und weitere europäische Länder).
export const EU_COUNTRIES = new Set("DD AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB NO CH IS LI MC SM AD RS BA ME MK AL UA BY MD TR".split(" "));
export const ASIA_COUNTRIES = new Set("JP KR KP CN TW HK IN MY ID TH VN PH SG IR PK UZ KZ AZ".split(" "));

// Namensvarianten, die auf eine Marke zusammengeführt werden.
export const NAME_FIX = {
  "VW": "Volkswagen", "Volkswagen Pkw": "Volkswagen", "Volkswagen Nutzfahrzeuge": "Volkswagen", "Volkswagen Commercial Vehicles": "Volkswagen",
  "Mercedes": "Mercedes-Benz", "Mercedes Benz": "Mercedes-Benz", "Daimler-Benz": "Mercedes-Benz", "Mercedes-AMG": "Mercedes-Benz",
  "Bayerische Motoren Werke": "BMW", "Skoda": "Škoda", "Škoda Auto": "Škoda", "Seat": "SEAT", "Citroen": "Citroën",
  "Land-Rover": "Land Rover", "Mini": "MINI", "Smart": "smart", "MG Motor": "MG", "Morris Garages": "MG",
  "Alfa-Romeo": "Alfa Romeo", "Rolls Royce": "Rolls-Royce", "Ram": "RAM",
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
