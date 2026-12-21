/**
 * Fahrzeugfotos: Zuordnung Modell (Wikidata-QID) → Hauptbild (P18) und Commons-Kategorie (P373).
 * Erzeugt von tools/vehicle-db/media.mjs. Die Fotos selbst liegen auf Wikimedia Commons und werden
 * zur Laufzeit geladen; Urheber und Lizenz kommen je Bild aus den Commons-Metadaten.
 */
import packed from "./media.gz";
import { catalogModels, type CatalogModel } from "./catalog";

export interface ModelMedia { file: string; category: string }

let index: Record<string, [string, string]> | undefined;
let loading: Promise<void> | undefined;

/** Entpackt den Index einmalig (gzip + Base64, ~280 KB statt ~600 KB). */
export function loadMedia(): Promise<void> {
  if (index) return Promise.resolve();
  return (loading ??= (async () => {
    try {
      const bytes = Uint8Array.from(atob(packed), ch => ch.charCodeAt(0));
      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      index = JSON.parse(text);
    } catch { index = {}; }
  })());
}
export const mediaReady = () => !!index;

export function mediaFor(qid?: string): ModelMedia | undefined {
  const r = qid && index?.[qid];
  return r ? { file: r[0], category: r[1] } : undefined;
}

/** Vorschaubild über Commons (leitet auf den passenden Thumbnail-Server um). */
export const commonsThumb = (file: string, width = 480) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`;

const key = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Findet zum Modellnamen (z. B. "Golf VIII") den Wikidata-Eintrag der Marke ("VW Golf VIII"). */
export function findCatalogModel(makeId: string, name: string): CatalogModel | undefined {
  const k = key(name);
  if (!k) return;
  const list = catalogModels(makeId).filter(m => m.source.id === "wd");
  return list.find(m => key(m.name) === k || key(m.altName ?? "") === k)
    ?? list.find(m => key(m.name).endsWith(k))
    ?? list.find(m => k.endsWith(key(m.name)) && key(m.name).length > 3);
}
