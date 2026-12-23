/**
 * Fahrzeugdatenbank (Prototyp-Umfang).
 * Struktur: Hersteller → Modelle → Varianten. In Produktion kommt dies aus versionierten
 * Datenpaketen (TecDoc / Hersteller-RMI / ODX), nicht aus dem Code.
 */
import type { EcuAddress, EcuSystem } from "../core/types";
import { CATALOG_BRANDS, catalogModels, yearsLabel, type CatalogModel } from "./catalog/catalog";

export type Region = "eu" | "asia" | "usa" | "other";

export interface Make {
  id: string;
  name: string;
  region: Region;
  group?: string;
  /** Datenpaket für Herstellerdiagnose vorhanden (Steuergeräteliste, DIDs, Routinen). */
  dataPackage: boolean;
  /** Gängige Marke: steht ohne Suche in der Markenauswahl. */
  featured?: boolean;
  /** ISO-Land (aus der offenen Fahrzeugdatenbank). */
  country?: string;
}

// Nur EU- und Asien-Marken (Hakan, 21.12.2026). US-Marken sind entfernt, Ford Europa bleibt (Hakan, 21.12.2026).
const FEATURED: Make[] = [
  ["audi", "Audi", "eu", "VAG", true], ["vw", "Volkswagen", "eu", "VAG", true], ["seat", "Seat", "eu", "VAG", true],
  ["cupra", "Cupra", "eu", "VAG", true], ["skoda", "Škoda", "eu", "VAG", true], ["porsche", "Porsche", "eu", "VAG", false],
  ["bmw", "BMW", "eu", "BMW", false], ["mini", "MINI", "eu", "BMW", false], ["mercedes", "Mercedes-Benz", "eu", "Mercedes", false],
  ["smart", "smart", "eu", "Mercedes", false], ["opel", "Opel", "eu", "Stellantis", false], ["peugeot", "Peugeot", "eu", "Stellantis", false],
  ["citroen", "Citroën", "eu", "Stellantis", false], ["ds", "DS", "eu", "Stellantis", false], ["fiat", "Fiat", "eu", "Stellantis", false],
  ["alfa", "Alfa Romeo", "eu", "Stellantis", false], ["abarth", "Abarth", "eu", "Stellantis", false], ["renault", "Renault", "eu", "Renault", false],
  ["dacia", "Dacia", "eu", "Renault", false], ["volvo", "Volvo", "eu", undefined, false], ["jaguar", "Jaguar", "eu", "JLR", false],
  ["landrover", "Land Rover", "eu", "JLR", false], ["ford", "Ford", "eu", "Ford Europa", false], ["toyota", "Toyota", "asia", "Toyota", false], ["lexus", "Lexus", "asia", "Toyota", false],
  ["honda", "Honda", "asia", undefined, false], ["nissan", "Nissan", "asia", undefined, false], ["mazda", "Mazda", "asia", undefined, false],
  ["mitsubishi", "Mitsubishi", "asia", undefined, false], ["subaru", "Subaru", "asia", undefined, false], ["suzuki", "Suzuki", "asia", undefined, false],
  ["hyundai", "Hyundai", "asia", "Hyundai", false], ["kia", "Kia", "asia", "Hyundai", false], ["genesis", "Genesis", "asia", "Hyundai", false],
  ["byd", "BYD", "asia", undefined, false], ["mg", "MG", "asia", "SAIC", false], ["polestar", "Polestar", "eu", undefined, false],
].map(([id, name, region, group, dataPackage]) => ({ id, name, region, group, dataPackage, featured: true } as Make));

/** Alle Marken: gepflegte Marken zuerst, dann jede weitere Marke aus der offenen Fahrzeugdatenbank. */
export const MAKES: Make[] = [
  ...FEATURED.map(m => ({ ...m, country: CATALOG_BRANDS.find(b => b.id === m.id)?.country })),
  ...CATALOG_BRANDS.filter(b => !FEATURED.some(f => f.id === b.id))
    .map(b => ({ id: b.id, name: b.name, region: b.region, group: b.group, dataPackage: false, country: b.country || undefined })),
];

export interface ModelDef {
  make: string;
  name: string;
  years: [number, number];
  engines: { label: string; code: string; fuel: "petrol" | "diesel" | "hybrid" | "ev"; gearbox?: string }[];
}

/** Beispielhafte Modellabdeckung. Für alle anderen Marken: freie Eingabe + generische OBD-Diagnose. */
export const MODELS: ModelDef[] = [
  { make: "vw", name: "Golf VIII", years: [2019, 2026], engines: [
    { label: "2.0 TDI 110 kW", code: "DTTA", fuel: "diesel", gearbox: "DQ381" },
    { label: "1.5 eTSI 110 kW", code: "DPCA", fuel: "hybrid", gearbox: "DQ200" },
    { label: "1.4 eHybrid 150 kW", code: "DGEA", fuel: "hybrid", gearbox: "DQ400e" } ] },
  { make: "vw", name: "Golf VII", years: [2012, 2020], engines: [
    { label: "2.0 TDI 110 kW", code: "CRLB", fuel: "diesel", gearbox: "DQ250" },
    { label: "1.4 TSI 92 kW", code: "CZCA", fuel: "petrol", gearbox: "MQ200" } ] },
  { make: "vw", name: "Passat B8", years: [2014, 2023], engines: [
    { label: "2.0 TDI 140 kW", code: "DFHA", fuel: "diesel", gearbox: "DQ500" } ] },
  { make: "vw", name: "ID.3", years: [2020, 2026], engines: [{ label: "Pro 150 kW", code: "EBJA", fuel: "ev" }] },
  { make: "audi", name: "A4 B9", years: [2015, 2024], engines: [
    { label: "2.0 TDI 140 kW", code: "DETA", fuel: "diesel", gearbox: "DL382" },
    { label: "2.0 TFSI 185 kW", code: "DLVA", fuel: "petrol", gearbox: "DL382" } ] },
  { make: "skoda", name: "Octavia IV", years: [2020, 2026], engines: [
    { label: "2.0 TDI 110 kW", code: "DTTA", fuel: "diesel", gearbox: "DQ381" } ] },
  { make: "bmw", name: "3er G20", years: [2018, 2026], engines: [
    { label: "320d 140 kW", code: "B47D20", fuel: "diesel", gearbox: "ZF 8HP" } ] },
  { make: "mercedes", name: "C-Klasse W206", years: [2021, 2026], engines: [
    { label: "C 220 d 147 kW", code: "OM654M", fuel: "diesel", gearbox: "9G-Tronic" } ] },
  { make: "ford", name: "Focus IV", years: [2018, 2025], engines: [
    { label: "1.0 EcoBoost 92 kW", code: "M1DA", fuel: "petrol" } ] },
  { make: "toyota", name: "Corolla E21", years: [2019, 2026], engines: [
    { label: "1.8 Hybrid 103 kW", code: "2ZR-FXE", fuel: "hybrid", gearbox: "e-CVT" } ] },
  { make: "hyundai", name: "Tucson NX4", years: [2020, 2026], engines: [
    { label: "1.6 T-GDI 110 kW", code: "G4FP", fuel: "petrol", gearbox: "7DCT" } ] },
];

/** Auswahl im Formular: gepflegte Modelle (mit Motoren) plus alle Modelle/Generationen der Datenbank. */
export interface ModelOption { name: string; years: string; from?: number; to?: number; def?: ModelDef; catalog?: CatalogModel }

/** Baujahre, die in der Fahrzeugauswahl immer zuerst stehen (Hakan, 23.12.2026). */
export const PREFERRED_YEARS = [2000, 2016] as const;

/**
 * Rang in der Auswahl: 0 = Baubeginn im bevorzugten Zeitraum, 1 = vorher begonnen, aber bis in den Zeitraum gebaut,
 * 2 = neuer, 3 = älter, 4 = Baujahr unbekannt.
 */
export function periodRank({ from, to }: { from?: number; to?: number }) {
  const [a, b] = PREFERRED_YEARS;
  if (!from && !to) return 4;
  if (!from) return to! >= a ? 1 : 3;
  if (from > b) return 2;
  return from >= a ? 0 : to && to >= a ? 1 : 3;
}

const key = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function modelsForMake(makeId: string): ModelOption[] {
  const own = MODELS.filter(m => m.make === makeId).map(def => ({ name: def.name, years: `${def.years[0]}–${def.years[1]}`, from: def.years[0], to: def.years[1], def }));
  const seen = new Set(own.map(o => key(o.name)));
  const cat = catalogModels(makeId).filter(m => !seen.has(key(m.name))).map(m => ({ name: m.name, years: yearsLabel(m), from: m.from, to: m.to, catalog: m }));
  return [...own, ...cat].sort((a: ModelOption, b: ModelOption) => periodRank(a) - periodRank(b)
    || (a.from ?? 0) - (b.from ?? 0) || a.name.localeCompare(b.name, "de", { numeric: true }));
}

/** Steuergeräteliste je Datenpaket (hier: VAG MQB). Adressen = UDS über CAN. */
export interface EcuDef { id: string; name: { de: string; en: string }; system: EcuSystem; addr: EcuAddress }

export const ECU_PACKAGES: Record<string, EcuDef[]> = {
  VAG: [
    { id: "01", name: { de: "Motorelektronik", en: "Engine" }, system: "engine", addr: { tx: 0x7e0, rx: 0x7e8 } },
    { id: "02", name: { de: "Getriebeelektronik", en: "Transmission" }, system: "transmission", addr: { tx: 0x7e1, rx: 0x7e9 } },
    { id: "03", name: { de: "ABS / ESP", en: "ABS / ESC" }, system: "abs", addr: { tx: 0x713, rx: 0x77d } },
    { id: "15", name: { de: "Airbag", en: "Airbag" }, system: "airbag", addr: { tx: 0x715, rx: 0x77f } },
    { id: "09", name: { de: "Bordnetzsteuergerät", en: "Body control" }, system: "body", addr: { tx: 0x70e, rx: 0x778 } },
    { id: "17", name: { de: "Schalttafeleinsatz", en: "Instrument cluster" }, system: "instrument", addr: { tx: 0x714, rx: 0x77e } },
    { id: "08", name: { de: "Klimaanlage", en: "Climate control" }, system: "climate", addr: { tx: 0x746, rx: 0x7b0 } },
    { id: "19", name: { de: "Gateway", en: "Gateway" }, system: "gateway", addr: { tx: 0x710, rx: 0x77a } },
    { id: "44", name: { de: "Lenkhilfe", en: "Power steering" }, system: "steering", addr: { tx: 0x712, rx: 0x77c } },
    { id: "13", name: { de: "Fahrerassistenz Front", en: "Front assist" }, system: "adas", addr: { tx: 0x757, rx: 0x7c1 } },
  ],
};

export const packageFor = (makeId: string) => {
  const m = MAKES.find(x => x.id === makeId);
  return m?.dataPackage && m.group ? ECU_PACKAGES[m.group] : undefined;
};
