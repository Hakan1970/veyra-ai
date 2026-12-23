// Liest Produktionszeiträume aus den Infoboxen der deutschen Wikipedia (nur Jahreszahlen, keine Texte).
//   node tools/vehicle-db/sources/dewiki/fetch-years.mjs
// Ergebnis: years.json { QID: [von, bis(0 = läuft/unbekannt)] }. Zwischenspeicher in raw/ (nicht eingecheckt).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const raw = join(here, "raw");
mkdirSync(raw, { recursive: true });
const cat = JSON.parse(readFileSync(join(here, "../../../../src/data/catalog/catalog.json"), "utf8"));
const UA = "vehicle-catalog-builder/1.0 (open data build script)";
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function post(url, params, name) {
  const f = join(raw, name);
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  for (let i = 0; i < 25; i++) {
    const r = await fetch(url, { method: "POST", headers: { "User-Agent": UA, Accept: "application/json" }, body: new URLSearchParams(params) });
    if (r.ok) { const t = await r.text(); const j = JSON.parse(t); if (!j.error) { writeFileSync(f, t); await sleep(1000); return j; } }
    await sleep(1000 * (+r.headers.get("retry-after") || 5) + 500);
  }
  throw new Error("Abruf fehlgeschlagen: " + name);
}
// Nur gängige Marken (stehen ohne Suche in der Auswahl) und nur Modelle, zu denen Wikidata keine Jahre führt:
// Wikipedia drosselt Abrufe aus Rechenzentren stark. Mit --all alle Marken.
const src = readFileSync(join(here, "../../../../src/data/vehicles.ts"), "utf8").split("const FEATURED")[1].split("].map(")[0];
const featured = new Set([...src.matchAll(/\["([a-z]+)", "/g)].map(m => m[1]));
const all = process.argv.includes("--all");
const qids = [...new Set(cat.models.filter(m => !m[2] && !m[3] && (all || featured.has(cat.brands[m[0]][0]))).map(m => m[7]).filter(q => /^Q\d+$/.test(q)))].sort();
const title = new Map(); // QID -> Artikel
for (let i = 0; i < qids.length; i += 1000) {
  const part = qids.slice(i, i + 1000);
  const q = `SELECT ?m ?t WHERE { VALUES ?m { ${part.map(x => "wd:" + x).join(" ")} } ?a schema:about ?m ; schema:isPartOf <https://de.wikipedia.org/> ; schema:name ?t }`;
  for (const b of (await post("https://query.wikidata.org/sparql", { query: q, format: "json" }, `links_${part[0]}_${part.length}.json`)).results.bindings)
    title.set(b.m.value.split("/").pop(), b.t.value);
}
console.log(`${qids.length} Modelle, ${title.size} mit deutschem Artikel`);

/** Felder "von" und "bis" der ersten Modell-Infobox (Pkw, Lkw, Transporter); keine Rennwagen und Studien. */
export function parseYears(text) {
  const start = text.search(/\{\{Infobox (PKW-Modell|Lkw-Modell|Nutzfahrzeug|Transporter)/i);
  if (start < 0) return;
  const end = text.indexOf("\n}}", start), box = text.slice(start, end < 0 ? undefined : end);
  const get = k => box.match(new RegExp(`\\|[ \\t]*${k}[ \\t]*=([^\\n|]*)`, "i"))?.[1].replace(/<ref[\s\S]*/, "").trim() ?? "";
  const year = v => +(v.match(/(?<!\d)(1[89]\d\d|20[0-3]\d)(?!\d)/)?.[1] ?? 0);
  const from = year(get("von")), to = year(get("bis"));
  if (!from || (to && to < from)) return;
  return [from, to];
}

const byTitle = new Map();
for (const [q, t] of title) (byTitle.get(t) ?? byTitle.set(t, []).get(t)).push(q);
const titles = [...byTitle.keys()].sort();
// Frühere Ergebnisse behalten: Nach einem Neubau haben diese Modelle Jahre im Katalog und werden nicht mehr abgefragt.
const target = join(here, "years.json");
const out = existsSync(target) ? JSON.parse(readFileSync(target, "utf8")) : {};
for (let i = 0; i < titles.length; i += 50) {
  const part = titles.slice(i, i + 50);
  const j = await post("https://de.wikipedia.org/w/api.php", { action: "query", prop: "revisions", rvprop: "content", rvslots: "main", rvsection: "0", format: "json", formatversion: "2", maxlag: "5", titles: part.join("|") }, `text_${String(i).padStart(5, "0")}_${byTitle.get(part[0])[0]}.json`);
  for (const p of j.query.pages) {
    const y = parseYears(p.revisions?.[0]?.slots.main.content ?? "");
    if (!y) continue;
    for (const q of byTitle.get(p.title) ?? []) out[q] = y;
  }
}
writeFileSync(target, "{\n" + Object.keys(out).sort().map(q => ` "${q}": [${out[q]}]`).join(",\n") + "\n}\n");
console.log(`${Object.keys(out).length} Modelle mit Produktionszeitraum`);
