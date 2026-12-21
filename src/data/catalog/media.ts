import { md5 } from "./md5";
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
/**
 * Direkter Vorschaubild-Link auf upload.wikimedia.org. Nicht über Special:FilePath, weil dessen Weiterleitung
 * keinen CORS-Header hat (dann scheitert die Kennzeichen-Prüfung). Wikimedia liefert nur Standardbreiten
 * aus (u. a. 120, 250, 330, 500, 960); andere Breiten antworten mit 400.
 */
const WIDTHS = [120, 250, 330, 500, 960, 1280];
export function commonsThumb(file: string, width = 330) {
  const name = file.replace(/ /g, "_");
  const w = WIDTHS.find(x => x >= width) ?? 1280;
  const h = md5(name);
  const enc = encodeURIComponent(name).replace(/%2C/g, ",").replace(/%28/g, "(").replace(/%29/g, ")");
  const ext = /\.svg$/i.test(name) ? ".png" : "";
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${enc}/${w}px-${enc}${ext}`;
}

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
