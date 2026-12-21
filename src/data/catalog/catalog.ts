/**
 * Offene Fahrzeugdatenbank: alle Marken und Modelle aus Wikidata (CC0) und NHTSA vPIC (gemeinfrei).
 * Erzeugt von tools/vehicle-db/build.mjs, nicht von Hand bearbeiten. Quellen: tools/vehicle-db/SOURCES.md.
 * Enthält Identifikation (Marke, Modell, Generation, Bauzeit). Diagnosedaten (Steuergeräte, Motoren)
 * kommen weiter aus den Datenpaketen in vehicles.ts.
 */
import raw from "./catalog.json";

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
}

type BrandRow = [string, string, string, CatalogRegion, string, string, string];
type ModelRow = [number, string, number, number, number, 0 | 1, number, string, string];
const data = raw as unknown as { meta: { generated: string; sources: CatalogSource[] }; brands: BrandRow[]; models: ModelRow[] };

const sources = data.meta.sources;
const srcById = (id: string) => sources.find(s => s.id === id) ?? sources[0];

export const CATALOG_META = { generated: data.meta.generated, sources };

export const CATALOG_BRANDS: CatalogBrand[] = data.brands.map(([id, name, country, region, group, src, sourceRef]) =>
  ({ id, name, country, region, group: group || undefined, source: srcById(src), sourceRef }));

export const CATALOG_MODELS: CatalogModel[] = data.models.map(([bi, name, from, to, parent, series, src, sourceRef, alt], index) => ({
  index, brand: CATALOG_BRANDS[bi].id, name, altName: alt || undefined, from: from || undefined, to: to || undefined,
  parent: parent >= 0 ? parent : undefined, isSeries: series === 1, source: sources[src], sourceRef,
}));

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

/** Volltextsuche über Marken (Name, ID). */
export function searchBrands(q: string, limit = 60) {
  const f = fold(q.trim());
  if (!f) return [];
  const hits = CATALOG_BRANDS.filter(b => fold(b.name).includes(f) || b.id.includes(f));
  hits.sort((a, b) => +!fold(a.name).startsWith(f) - +!fold(b.name).startsWith(f) || a.name.localeCompare(b.name, "de"));
  return hits.slice(0, limit);
}
