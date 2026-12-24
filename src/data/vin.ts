/**
 * FIN-Dekodierung nach ISO 3779 / ISO 3780.
 * Liefert Hersteller (WMI) und Modelljahr. Modell und Motor brauchen Herstellerdaten.
 */
import { brandForVin } from "./catalog/catalog";

const WMI: Record<string, string> = {
  WVW: "vw", WVG: "vw", WV1: "vw", WV2: "vw", WAU: "audi", WUA: "audi", TRU: "audi", VSS: "seat", TMB: "skoda",
  WP0: "porsche", WP1: "porsche", WBA: "bmw", WBS: "bmw", WBY: "bmw", WMW: "mini", WDD: "mercedes", WDB: "mercedes",
  W1K: "mercedes", W1N: "mercedes", WME: "smart", W0L: "opel", W0V: "opel", VF3: "peugeot", VF7: "citroen", VR1: "ds",
  VF1: "renault", UU1: "dacia", ZFA: "fiat", ZAR: "alfa", YV1: "volvo", SAJ: "jaguar", SAL: "landrover", WF0: "ford",
  JTD: "toyota", JTN: "toyota", SB1: "toyota", JTH: "lexus", SHH: "honda", JHM: "honda", SJN: "nissan", JN1: "nissan",
  JMZ: "mazda", KMH: "hyundai", TMA: "hyundai", KNA: "kia", KNE: "kia", U5Y: "kia", KMU: "genesis", LGX: "byd",
  SDP: "mg", YSM: "polestar", LPS: "polestar",
};

/**
 * VAG schreibt den Modellcode in FIN-Stelle 7–8 (z. B. WVWZZZ**AU**ZFW…). Öffentlich dokumentiert,
 * deckt die häufigsten Baureihen ab dem Jahr 2000 ab. Andere Hersteller kodieren das Modell herstellerspezifisch.
 */
const VAG_MODEL: Record<string, Record<string, string>> = {
  vw: { "1J": "Golf IV", "1K": "Golf V", "5K": "Golf VI", AU: "Golf VII", "5G": "Golf VII", CD: "Golf VIII", "1T": "Touran", "5T": "Touran II",
    "3B": "Passat B5", "3C": "Passat B6/B7", "3G": "Passat B8", "5N": "Tiguan", AD: "Tiguan II", BW: "Tiguan II", "6R": "Polo V", "6C": "Polo V", AW: "Polo VI",
    "7N": "Sharan II", "7H": "Transporter T5", "7J": "Transporter T5", SG: "Transporter T6", "7E": "Transporter T6", "7P": "Touareg II", CR: "Touareg III",
    "2K": "Caddy III", SA: "Caddy V", "13": "Scirocco III", "16": "Jetta VI", A1: "T-Roc", C1: "T-Cross", E1: "ID.3", E2: "ID.4", "5C": "Beetle", "1Z": "Up!", AA: "Up!", "2H": "Amarok", "3H": "Arteon" },
  audi: { "8L": "A3 (8L)", "8P": "A3 (8P)", "8V": "A3 (8V)", GY: "A3 (8Y)", "8E": "A4 B6/B7", "8K": "A4 B8", "8W": "A4 B9", "8T": "A5 (8T)", F5: "A5 (F5)",
    "4F": "A6 C6", "4G": "A6 C7", "4A": "A6 C8", "4H": "A8 D4", "4N": "A8 D5", "8X": "A1 (8X)", GB: "A1 (GB)", "8U": "Q3 (8U)", F3: "Q3 (F3)", "8R": "Q5 (8R)", FY: "Q5 (FY)",
    "4L": "Q7 (4L)", "4M": "Q7 (4M)", "8J": "TT (8J)", FV: "TT (FV)", GE: "e-tron" },
  skoda: { "1Z": "Octavia II", "5E": "Octavia III", NX: "Octavia IV", "3U": "Superb I", "3T": "Superb II", "3V": "Superb III", "5J": "Fabia II/Roomster", NJ: "Fabia III", PJ: "Fabia IV",
    "5L": "Yeti", NS: "Kodiaq", NU: "Karoq", NW: "Scala", NH: "Rapid", AA: "Citigo", "60": "Enyaq" },
  seat: { "1P": "Leon II", "5F": "Leon III", KL: "Leon IV", "6J": "Ibiza IV", "6P": "Ibiza IV", KJ: "Ibiza V", "5P": "Altea/Toledo III", KH: "Arona", "5N": "Ateca", KN: "Tarraco", "3R": "Exeo" },
  cupra: { KL: "Leon", "5F": "Formentor", KM: "Formentor", K1: "Born" },
};

/** Mercedes (EU): Stellen 4–6 sind die Baureihe, z. B. WDD**219**322… = CLS C219. Mehrdeutige Reihen fehlen bewusst. */
const MB_SERIES: Record<string, string> = {
  "169": "A-Klasse (W169)", "245": "B-Klasse (W245)", "203": "C-Klasse (W203)", "204": "C-Klasse (W204)", "205": "C-Klasse (W205)",
  "209": "CLK-Klasse (C209)", "210": "E-Klasse (W210)", "211": "E-Klasse (W211)", "212": "E-Klasse (W212)", "213": "E-Klasse (W213)",
  "219": "CLS-Klasse (C219)", "220": "S-Klasse (W220)", "221": "S-Klasse (W221)", "222": "S-Klasse (W222)",
  "171": "SLK-Klasse (R171)", "172": "SLK-Klasse (R172)", "230": "SL-Klasse (R230)",
};

const YEAR_CODES = "ABCDEFGHJKLMNPRSTVWXY123456789";

export interface VinInfo {
  valid: boolean;
  make?: string;
  model?: string;
  year?: number;
  checkDigitOk?: boolean;
  error?: string;
}

const TRANSLIT: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

export function decodeVin(raw: string): VinInfo {
  const vin = raw.trim().toUpperCase();
  // Lauter gleiche Zeichen (z. B. Nullen) sind ein Platzhalter im Steuergerät, keine FIN.
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) || /^(.)\1+$/.test(vin)) return { valid: false, error: "FIN muss 17 Zeichen haben (ohne I, O, Q)." };
  // Zuerst die gepflegte Tabelle, dann alle FIN-Codes der Fahrzeugdatenbank (EU + Asien).
  const make = WMI[vin.slice(0, 3)] ?? brandForVin(vin)?.brand;
  const yc = vin[9];
  const idx = YEAR_CODES.indexOf(yc);
  // Zyklus von 30 Jahren: bevorzuge den Jahrgang, der nicht in der Zukunft liegt.
  let year: number | undefined;
  // Mercedes schreibt in Europa an Stelle 10 die Lenkung, nicht das Modelljahr.
  const mbEu = make === "mercedes" && vin[0] === "W";
  if (idx >= 0 && !mbEu) {
    const now = new Date().getFullYear() + 1;
    year = 2010 + idx;
    if (year > now) year -= 30;
  }
  // Prüfziffer ist nur in Nordamerika Pflicht, wird aber angezeigt.
  const sum = [...vin].reduce((s, c, i) => s + (/\d/.test(c) ? +c : TRANSLIT[c] ?? 0) * WEIGHTS[i], 0);
  const check = sum % 11 === 10 ? "X" : String(sum % 11);
  const model = mbEu ? MB_SERIES[vin.slice(3, 6)] : make ? VAG_MODEL[make]?.[vin.slice(6, 8)] : undefined;
  return { valid: true, make, model, year, checkDigitOk: vin[8] === check };
}
