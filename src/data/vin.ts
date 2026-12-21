/**
 * FIN-Dekodierung nach ISO 3779 / ISO 3780.
 * Liefert Hersteller (WMI) und Modelljahr. Modell und Motor brauchen Herstellerdaten.
 */

const WMI: Record<string, string> = {
  WVW: "vw", WVG: "vw", WV1: "vw", WV2: "vw", WAU: "audi", WUA: "audi", TRU: "audi", VSS: "seat", TMB: "skoda",
  WP0: "porsche", WP1: "porsche", WBA: "bmw", WBS: "bmw", WBY: "bmw", WMW: "mini", WDD: "mercedes", WDB: "mercedes",
  W1K: "mercedes", W1N: "mercedes", WME: "smart", W0L: "opel", W0V: "opel", VF3: "peugeot", VF7: "citroen", VR1: "ds",
  VF1: "renault", UU1: "dacia", ZFA: "fiat", ZAR: "alfa", YV1: "volvo", SAJ: "jaguar", SAL: "landrover", WF0: "ford",
  "1FA": "ford", "1C4": "jeep", "1C3": "chrysler", "2C3": "dodge", "5YJ": "tesla", LRW: "tesla", XP7: "tesla",
  JTD: "toyota", JTN: "toyota", SB1: "toyota", JTH: "lexus", SHH: "honda", JHM: "honda", SJN: "nissan", JN1: "nissan",
  JMZ: "mazda", KMH: "hyundai", TMA: "hyundai", KNA: "kia", KNE: "kia", U5Y: "kia", KMU: "genesis", LGX: "byd",
  SDP: "mg", YSM: "polestar", LPS: "polestar",
};

const YEAR_CODES = "ABCDEFGHJKLMNPRSTVWXY123456789";

export interface VinInfo {
  valid: boolean;
  make?: string;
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
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return { valid: false, error: "FIN muss 17 Zeichen haben (ohne I, O, Q)." };
  const make = WMI[vin.slice(0, 3)];
  const yc = vin[9];
  const idx = YEAR_CODES.indexOf(yc);
  // Zyklus von 30 Jahren: bevorzuge den Jahrgang, der nicht in der Zukunft liegt.
  let year: number | undefined;
  if (idx >= 0) {
    const now = new Date().getFullYear() + 1;
    year = 2010 + idx;
    if (year > now) year -= 30;
  }
  // Prüfziffer ist nur in Nordamerika Pflicht, wird aber angezeigt.
  const sum = [...vin].reduce((s, c, i) => s + (/\d/.test(c) ? +c : TRANSLIT[c] ?? 0) * WEIGHTS[i], 0);
  const check = sum % 11 === 10 ? "X" : String(sum % 11);
  return { valid: true, make, year, checkDigitOk: vin[8] === check };
}
