/**
 * Offene Fahrzeugdatenbank: alle Marken und Modelle aus Wikidata (CC0) und NHTSA vPIC (gemeinfrei).
 * Erzeugt von tools/vehicle-db/build.mjs, nicht von Hand bearbeiten. Quellen: tools/vehicle-db/SOURCES.md.
 * Enthält Identifikation (Marke, Modell, Generation, Bauzeit). Diagnosedaten (Steuergeräte, Motoren)
 * kommen weiter aus den Datenpaketen in vehicles.ts.
 */
import raw from "./catalog.json";
import { CURATED_YEARS } from "./years";

export type CatalogRegion = "eu" | "asia" | "usa" | "other";

export interface CatalogSource { id: string; name: string; license: string; url: string }

export interface CatalogBrand {
  id: string;
  name: string;
  /** ISO 3166-1 alpha-2, leer wenn unbekannt. */
  country: string;
  region: CatalogRegion;
  group?: string;
  source: CatalogSource;
  /** ID im Quellsystem (Wikidata-QID oder vPIC-Make-ID). */
  sourceRef: string;
}

export interface CatalogModel {
  index: number;
  brand: string;
  name: string;
  /** Englischer Name, falls abweichend (für die Suche). */
  altName?: string;
  from?: number;
  to?: number;
  /** Übergeordnete Modellreihe (z. B. Golf → Golf VIII). */
  parent?: number;
  isSeries: boolean;
  source: CatalogSource;
  sourceRef: string;
  /** Weitere Bezeichnungen (z. B. "Golf 8", "Mk8"), für Suche und Erkennung. */
  aliases: string[];
  /** Motorfamilien (Index in CATALOG_ENGINES). */
  engines: number[];
}

export interface CatalogEngine { wikidata: string; name: string; aliases: string[]; ccm?: number; kw?: number; cylinders?: number; fuel?: string }

type BrandRow = [string, string, string, CatalogRegion, string, string, string];
type ModelRow = [number, string, number, number, number, 0 | 1, number, string, string, string, number[]];
type EngineRow = [string, string, string, number, number, number, string];
type WmiRow = [string, number, number];
const data = raw as unknown as { meta: { generated: string; sources: CatalogSource[] }; brands: BrandRow[]; models: ModelRow[]; engines: EngineRow[]; wmi: WmiRow[] };

const sources = data.meta.sources;
const srcById = (id: string) => sources.find(s => s.id === id) ?? sources[0];

export const CATALOG_META = { generated: data.meta.generated, sources };

export const CATALOG_BRANDS: CatalogBrand[] = data.brands.map(([id, name, country, region, group, src, sourceRef]) =>
  ({ id, name, country, region, group: group || undefined, source: srcById(src), sourceRef }));

export const CATALOG_MODELS: CatalogModel[] = data.models.map(([bi, name, from, to, parent, series, src, sourceRef, alt, aliases, engines], index) => ({
  index, brand: CATALOG_BRANDS[bi].id, name, altName: alt || undefined, from: from || undefined, to: to || undefined,
  parent: parent >= 0 ? parent : undefined, isSeries: series === 1, source: sources[src], sourceRef,
  aliases: aliases ? aliases.split("|") : [], engines: engines ?? [],
}));

export const CATALOG_ENGINES: CatalogEngine[] = (data.engines ?? []).map(([wikidata, name, aliases, ccm, kw, cylinders, fuel]) =>
  ({ wikidata, name, aliases: aliases ? aliases.split("|") : [], ccm: ccm || undefined, kw: kw || undefined, cylinders: cylinders || undefined, fuel: fuel || undefined }));

/** FIN-Herstellercode (Stelle 1–3, bei Kleinherstellern 1–3 + 12–14) → Marke. */
const WMI = new Map((data.wmi ?? []).map(([w, bi, src]) => [w, { brand: CATALOG_BRANDS[bi].id, source: sources[src] }]));
export const CATALOG_WMI_COUNT = WMI.size;
export function brandForVin(vin: string) {
  const v = vin.trim().toUpperCase();
  return (v[2] === "9" ? WMI.get(v.slice(0, 3) + v.slice(11, 14)) : undefined) ?? WMI.get(v.slice(0, 3));
}

// Fehlende Bauzeiten aus der gepflegten Liste ergänzen, Angaben aus Wikidata gehen vor.
for (const m of CATALOG_MODELS) {
  const y = m.from || m.to ? undefined : CURATED_YEARS.get(`${m.brand}/${m.name}`);
  if (y) [m.from, m.to] = y;
}

const byBrand = new Map<string, CatalogModel[]>();
for (const m of CATALOG_MODELS) (byBrand.get(m.brand) ?? byBrand.set(m.brand, []).get(m.brand)!).push(m);

export const catalogModels = (brandId: string) => byBrand.get(brandId) ?? [];

/** Link zum Quelldatensatz, damit jeder Eintrag nachprüfbar ist. */
export function sourceUrl(x: { source: CatalogSource; sourceRef: string }) {
  return x.source.id === "wd" ? `https://www.wikidata.org/wiki/${x.sourceRef}` : `https://vpic.nhtsa.dot.gov/api/`;
}

/** Bauzeit als Text, z. B. "2019–" oder "1974–1983". */
export const yearsLabel = (m: Pick<CatalogModel, "from" | "to">) =>
  m.from ? `${m.from}–${m.to ?? ""}` : m.to ? `–${m.to}` : "";

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Erkennt ein Modell aus freiem Text ("vw golf 8", "C-Klasse W206") innerhalb einer Marke.
 * Vergleicht Name, englischen Namen und Aliase; längster Treffer gewinnt.
 */
export function findModel(brandId: string, text: string): CatalogModel | undefined {
  const t = ` ${fold(text).replace(/[^a-z0-9]+/g, " ")} `;
  let best: CatalogModel | undefined, len = 0;
  for (const m of catalogModels(brandId)) {
    for (const n of [m.name, m.altName ?? "", ...m.aliases]) {
      const k = fold(n).replace(/[^a-z0-9]+/g, " ").trim();
      if (k.length > len && t.includes(` ${k} `)) { best = m; len = k.length; }
    }
  }
  return best;
}

/** Volltextsuche über Marken (Name, ID). */
export function searchBrands(q: string, limit = 60) {
  const f = fold(q.trim());
  if (!f) return [];
  const hits = CATALOG_BRANDS.filter(b => fold(b.name).includes(f) || b.id.includes(f));
  hits.sort((a, b) => +!fold(a.name).startsWith(f) - +!fold(b.name).startsWith(f) || a.name.localeCompare(b.name, "de"));
  return hits.slice(0, limit);
}
