/**
 * Fehlercode-Datenbank. Generische Codes (P0xxx, P2xxx, U0xxx) nach SAE J2012.
 * Herstellerspezifische Codes (P1xxx, B1xxx, U1xxx …) gelten nur je Datenpaket.
 * `tags` verknüpft Codes mit Teilsystemen – die KI-Engine nutzt sie für Zusammenhänge.
 */
export interface DtcInfo {
  de: string;
  en: string;
  tags: string[];
  severity: 1 | 2 | 3; // 3 = Weiterfahrt kritisch
}

const G: Record<string, DtcInfo> = {
  P0016: { de: "Kurbelwelle/Nockenwelle Zuordnung Bank 1 Sensor A", en: "Crankshaft/camshaft correlation bank 1 sensor A", tags: ["timing"], severity: 3 },
  P0087: { de: "Kraftstoffverteilerrohr/System – Druck zu niedrig", en: "Fuel rail/system pressure too low", tags: ["fuel", "rail"], severity: 3 },
  P0088: { de: "Kraftstoffverteilerrohr/System – Druck zu hoch", en: "Fuel rail/system pressure too high", tags: ["fuel", "rail"], severity: 3 },
  P0101: { de: "Luftmassenmesser – Bereich/Funktion", en: "Mass air flow circuit range/performance", tags: ["air", "maf"], severity: 2 },
  P0102: { de: "Luftmassenmesser – Signal zu niedrig", en: "Mass air flow circuit low", tags: ["air", "maf", "electrical"], severity: 2 },
  P0113: { de: "Ansauglufttemperatursensor – Signal zu hoch", en: "Intake air temperature sensor high", tags: ["air", "electrical"], severity: 1 },
  P0117: { de: "Kühlmitteltemperatursensor – Signal zu niedrig", en: "Engine coolant temperature circuit low", tags: ["cooling", "electrical"], severity: 2 },
  P0128: { de: "Kühlmitteltemperatur unter Regeltemperatur (Thermostat)", en: "Coolant temperature below thermostat regulating temperature", tags: ["cooling"], severity: 1 },
  P0130: { de: "Lambdasonde B1S1 – Fehlfunktion", en: "O2 sensor circuit B1S1", tags: ["exhaust", "lambda"], severity: 2 },
  P0171: { de: "System zu mager, Bank 1", en: "System too lean, bank 1", tags: ["fuel", "air", "mixture"], severity: 2 },
  P0172: { de: "System zu fett, Bank 1", en: "System too rich, bank 1", tags: ["fuel", "mixture"], severity: 2 },
  P0201: { de: "Einspritzventil Zylinder 1 – Stromkreis", en: "Injector circuit cylinder 1", tags: ["fuel", "injector", "cyl1", "electrical"], severity: 3 },
  P0202: { de: "Einspritzventil Zylinder 2 – Stromkreis", en: "Injector circuit cylinder 2", tags: ["fuel", "injector", "cyl2", "electrical"], severity: 3 },
  P0263: { de: "Zylinder 1 – Beitrag/Laufruhe", en: "Cylinder 1 contribution/balance", tags: ["fuel", "injector", "cyl1"], severity: 2 },
  P0299: { de: "Turbolader – Ladedruck zu niedrig", en: "Turbocharger underboost", tags: ["air", "boost"], severity: 2 },
  P0300: { de: "Zufällige/mehrere Zylinder – Verbrennungsaussetzer", en: "Random/multiple cylinder misfire", tags: ["misfire"], severity: 3 },
  P0301: { de: "Zylinder 1 – Verbrennungsaussetzer erkannt", en: "Cylinder 1 misfire detected", tags: ["misfire", "cyl1"], severity: 3 },
  P0302: { de: "Zylinder 2 – Verbrennungsaussetzer erkannt", en: "Cylinder 2 misfire detected", tags: ["misfire", "cyl2"], severity: 3 },
  P0303: { de: "Zylinder 3 – Verbrennungsaussetzer erkannt", en: "Cylinder 3 misfire detected", tags: ["misfire", "cyl3"], severity: 3 },
  P0304: { de: "Zylinder 4 – Verbrennungsaussetzer erkannt", en: "Cylinder 4 misfire detected", tags: ["misfire", "cyl4"], severity: 3 },
  P0335: { de: "Kurbelwellensensor A – Stromkreis", en: "Crankshaft position sensor A circuit", tags: ["timing", "electrical"], severity: 3 },
  P0380: { de: "Glühkerzen – Stromkreis", en: "Glow plug circuit", tags: ["glow", "electrical"], severity: 1 },
  P0401: { de: "AGR – Durchfluss zu gering", en: "EGR flow insufficient", tags: ["egr", "exhaust"], severity: 2 },
  P0420: { de: "Katalysator Wirkungsgrad unter Schwellwert, Bank 1", en: "Catalyst efficiency below threshold, bank 1", tags: ["exhaust", "cat"], severity: 1 },
  P0455: { de: "Kraftstoffverdunstungssystem – große Undichtheit", en: "EVAP system large leak", tags: ["evap"], severity: 1 },
  P0562: { de: "Systemspannung zu niedrig", en: "System voltage low", tags: ["voltage", "battery", "electrical"], severity: 2 },
  P0563: { de: "Systemspannung zu hoch", en: "System voltage high", tags: ["voltage", "charging", "electrical"], severity: 2 },
  P0700: { de: "Getriebesteuerung – Fehler gespeichert", en: "Transmission control system malfunction", tags: ["transmission"], severity: 2 },
  P2002: { de: "Dieselpartikelfilter Wirkungsgrad unter Schwellwert", en: "DPF efficiency below threshold", tags: ["dpf", "exhaust"], severity: 2 },
  P2463: { de: "Dieselpartikelfilter – Rußansammlung", en: "DPF soot accumulation", tags: ["dpf", "exhaust"], severity: 2 },
  P20EE: { de: "SCR-Katalysator Wirkungsgrad unter Schwellwert", en: "SCR NOx catalyst efficiency below threshold", tags: ["adblue", "exhaust"], severity: 2 },
  U0100: { de: "Kommunikation mit Motorsteuergerät gestört", en: "Lost communication with ECM/PCM", tags: ["can", "communication"], severity: 3 },
  U0121: { de: "Kommunikation mit ABS-Steuergerät gestört", en: "Lost communication with ABS module", tags: ["can", "communication"], severity: 2 },
  U0140: { de: "Kommunikation mit Bordnetzsteuergerät gestört", en: "Lost communication with body control module", tags: ["can", "communication"], severity: 1 },
};

/** Datenpaket VAG (Auszug). */
const VAG: Record<string, DtcInfo> = {
  U1562: { de: "Spannung Klemme 30 zu niedrig (sporadisch)", en: "Terminal 30 voltage too low (intermittent)", tags: ["voltage", "battery", "electrical"], severity: 1 },
  B160B: { de: "Batteriespannung zu niedrig", en: "Battery voltage too low", tags: ["voltage", "battery", "electrical"], severity: 1 },
  U1001: { de: "Datenbus Antrieb – Kommunikationsstörung (sporadisch)", en: "Powertrain CAN bus communication fault (intermittent)", tags: ["can", "communication", "voltage"], severity: 1 },
};

/** Mercedes veröffentlicht seine Herstellercodes nicht. Hier nur Zuordnungen aus mehreren Werkstattquellen, als unbestätigt gekennzeichnet. */
const MERCEDES: Record<string, DtcInfo> = {
  P1408: { de: "Vermutlich Abgasrückführung (AGR): Ventil, Stellung oder Durchfluss. Herstellercode, Bedeutung nicht von Mercedes bestätigt", en: "Probably exhaust gas recirculation (EGR): valve, position or flow. Manufacturer code, meaning not confirmed by Mercedes", tags: ["egr", "exhaust"], severity: 2 },
};

export function lookupDtc(code: string, group?: string): DtcInfo | undefined {
  return G[code] ?? (group === "VAG" ? VAG[code] : group === "Mercedes" ? MERCEDES[code] : undefined);
}

export const dtcCount = () => Object.keys(G).length + Object.keys(VAG).length + Object.keys(MERCEDES).length;
