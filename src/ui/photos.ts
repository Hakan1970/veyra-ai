/**
 * Lädt freie Fahrzeugfotos von Wikimedia Commons (API mit CORS, origin=*):
 * zuerst das Hauptbild des Modells, dann weitere Ansichten aus der Commons-Kategorie.
 * Je Foto werden Urheber, Lizenz und Quellseite übernommen und in der App angezeigt.
 */
import { commonsThumb } from "../data/catalog/media";

export interface Photo { title: string; src: string; thumb: string; width: number; height: number; artist: string; license: string; licenseUrl: string; page: string }

const API = "https://commons.wikimedia.org/w/api.php";
const cache = new Map<string, Promise<Photo[]>>();
const SKIP = /interior|innenraum|cockpit|dashboard|armaturen|engine|motor|badge|logo|emblem|wheel|felge|seat|sitz|trunk|kofferraum|detail|light|leuchte|scheinwerfer|steering|lenkrad|\.svg$|\.gif$|\.tif/i;

const strip = (h: string) => {
  try { return (new DOMParser().parseFromString(h, "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim(); }
  catch { return h.replace(/<[^>]*>/g, ""); }
};

function toPhotos(pages: any[]): Photo[] {
  return pages.filter(p => p.imageinfo?.[0]).map(p => {
    const ii = p.imageinfo[0], m = ii.extmetadata ?? {};
    return {
      title: p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " "),
      src: ii.thumburl ?? ii.url, thumb: commonsThumb(p.title.replace(/^File:/, ""), 240), width: ii.thumbwidth ?? ii.width, height: ii.thumbheight ?? ii.height,
      artist: strip(m.Artist?.value ?? "") || "Unbekannt", license: m.LicenseShortName?.value ?? "", licenseUrl: m.LicenseUrl?.value ?? "",
      page: ii.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}`,
    };
  });
}

async function query(params: Record<string, string>) {
  const u = new URL(API);
  Object.entries({ action: "query", format: "json", origin: "*", prop: "imageinfo", iiprop: "url|size|extmetadata|mime",
    iiurlwidth: "1600", iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl", ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Commons ${r.status}`);
  const j = await r.json();
  return Object.values(j.query?.pages ?? {}) as any[];
}

/** Bis zu `max` Fotos: Hauptbild zuerst, dann Querformat-Außenansichten aus der Kategorie. */
export function loadPhotos(file: string, category: string, max = 14): Promise<Photo[]> {
  const k = file + "|" + category;
  if (!cache.has(k)) cache.set(k, (async () => {
    const [main, cat] = await Promise.all([
      file ? query({ titles: "File:" + file }) : Promise.resolve([]),
      category ? query({ generator: "categorymembers", gcmtitle: "Category:" + category, gcmtype: "file", gcmlimit: "60" }).catch(() => []) : Promise.resolve([]),
    ]);
    const isGood = (p: any) => { const ii = p.imageinfo?.[0]; return ii && /jpeg|png/.test(ii.mime) && ii.width >= ii.height * 1.15 && !SKIP.test(p.title); };
    const seen = new Set<string>();
    const all = [...main, ...cat.filter(isGood)].filter(p => !seen.has(p.title) && seen.add(p.title));
    return toPhotos(all).slice(0, max);
  })().catch(e => { cache.delete(k); throw e; }));
  return cache.get(k)!;
}
