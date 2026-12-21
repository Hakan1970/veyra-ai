// Gemeinsame Helfer: SPARQL mit Datei-Cache, Pausen und Retries.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
export const here = dirname(fileURLToPath(import.meta.url));
export const RAW = join(here, "raw");
mkdirSync(RAW, { recursive: true });
const UA = "veyra-vehicle-db/1.0 (open-data build script)";
const refresh = process.argv.includes("--refresh");
const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function sparql(name, query, { pause = 800 } = {}) {
  const f = join(RAW, name);
  if (!refresh && existsSync(f)) return JSON.parse(readFileSync(f, "utf8")).results.bindings;
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch("https://query.wikidata.org/sparql", {
        method: "POST", body: new URLSearchParams({ query }),
        headers: { "User-Agent": UA, Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" },
        signal: AbortSignal.timeout(75000),
      });
      const t = await r.text();
      if (r.ok && t.trimStart().startsWith("{")) {
        const j = JSON.parse(t); writeFileSync(f, t); await sleep(pause); return j.results.bindings;
      }
      const wait = r.status === 429 ? (+r.headers.get("retry-after") || 30) * 1000 : 5000 * (i + 1);
      console.warn(`  ${name}: HTTP ${r.status}, retry in ${wait / 1000}s`);
      await sleep(wait);
    } catch (e) { console.warn(`  ${name}: ${e.message}`); await sleep(5000 * (i + 1)); }
  }
  throw new Error("SPARQL fehlgeschlagen: " + name);
}
export const qid = v => v?.value.split("/").pop();
export const year = v => { if (!v) return undefined; const s = v.value; const y = +s.slice(0, s.startsWith("-") ? 5 : 4); return Number.isFinite(y) ? y : undefined; };
export const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
export const values = ids => ids.map(i => "wd:" + i).join(" ");
export const readJson = f => JSON.parse(readFileSync(f, "utf8"));
export const writeJson = (f, d) => writeFileSync(join(here, f), JSON.stringify(d, null, 1));
