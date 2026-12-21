/**
 * Holt je Modell (Wikidata) das Hauptbild (P18) und die Commons-Kategorie (P373).
 * Schreibt src/data/catalog/media.gz.ts (gzip+Base64 von { QID: [Dateiname, Kategorie] }).
 * Bilder selbst werden nicht kopiert: die App lädt sie zur Laufzeit von Wikimedia Commons
 * und zeigt Urheber und Lizenz je Bild aus den Commons-Metadaten an.
 * Aufruf: node tools/vehicle-db/media.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../", import.meta.url);
const cat = JSON.parse(readFileSync(new URL("src/data/catalog/catalog.json", root)));
const qids = [...new Set(cat.models.filter(m => m[6] === 0 && /^Q\d+$/.test(m[7])).map(m => m[7]))];
const UA = "VeyraPrototype/0.1 (vehicle catalog build; open data only)";
const out = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < qids.length; i += 400) {
  const batch = qids.slice(i, i + 400);
  const q = `SELECT ?m ?img ?cat WHERE { VALUES ?m { ${batch.map(x => "wd:" + x).join(" ")} } OPTIONAL{?m wdt:P18 ?img} OPTIONAL{?m wdt:P373 ?cat} FILTER(BOUND(?img) || BOUND(?cat)) }`;
  for (let attempt = 0; ; attempt++) {
    const r = await fetch("https://query.wikidata.org/sparql", { method: "POST", headers: { "User-Agent": UA, Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" }, body: "query=" + encodeURIComponent(q) });
    if (r.ok) {
      for (const b of (await r.json()).results.bindings) {
        const id = b.m.value.split("/").pop();
        const file = b.img ? decodeURIComponent(b.img.value.split("/Special:FilePath/")[1]) : "";
        if (!out[id]) out[id] = [file, b.cat?.value ?? ""];
        else { if (!out[id][0] && file) out[id][0] = file; if (!out[id][1] && b.cat) out[id][1] = b.cat.value; }
      }
      break;
    }
    if (attempt > 4) throw new Error(`SPARQL ${r.status}`);
    await sleep(5000 * (attempt + 1));
  }
  process.stdout.write(`\r${Math.min(i + 400, qids.length)}/${qids.length}`);
  await sleep(1200);
}
// Kategorie weglassen, wenn sie nur der Dateiname-Logik entspricht, um Platz zu sparen
// (keine unkomprimierte Kopie im Bundle)
console.log(`\n${Object.keys(out).length} Modelle mit Bild oder Commons-Kategorie`);
// Kompakt einbetten: gzip + Base64, entpackt zur Laufzeit per DecompressionStream.
import { gzipSync } from "node:zlib";
const gz = gzipSync(JSON.stringify(out), { level: 9 }).toString("base64");
writeFileSync(new URL("src/data/catalog/media.gz.ts", root), `// Erzeugt von tools/vehicle-db/media.mjs – nicht von Hand bearbeiten.\nexport default "${gz}";\n`);
console.log(`media.gz.ts: ${(gz.length / 1024).toFixed(0)} KB`);
