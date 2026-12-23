// Baut die Fahrzeugdatenbank (Marken + Modelle) aus offenen Quellen.
//   node tools/vehicle-db/build.mjs            nutzt den Cache in tools/vehicle-db/cache
//   node tools/vehicle-db/build.mjs --refresh  lädt alles neu
// Quellen und Lizenzen: siehe SOURCES.md. Jeder Datensatz trägt Quelle + Quell-ID.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { MODELS_QUERY, brandsQuery, countryQuery, COUNTRY_PATHS } from "./queries.mjs";
import { CURATED, EU_COUNTRIES, ASIA_COUNTRIES, NAME_FIX, BRAND_BLOCKLIST, COUNTRY_FIX, CURATED_WMI, FORD_EU, FORD_NOT_EU } from "./mapping.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, "cache");
const out = join(here, "../../src/data/catalog/catalog.json");
const refresh = process.argv.includes("--refresh");
// Ergebnisse der Zusatz-Abrufe (sources/*/fetch-*.mjs). Fehlt eine Datei, wird der Teil übersprungen.
const ext = f => { const p = join(here, "sources", f); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : (console.warn("  fehlt: " + f), undefined); };
const UA = "veyra-vehicle-db/1.0 (open-data build script)";
mkdirSync(join(cache, "vpic"), { recursive: true });

async function cached(name, url, init) {
  const f = join(cache, name);
  if (!refresh && existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...(init?.headers ?? {}) } });
    if (r.ok) { const t = await r.text(); writeFileSync(f, t); return JSON.parse(t); }
    await new Promise(s => setTimeout(s, 2000 * (i + 1)));
  }
  throw new Error("Download fehlgeschlagen: " + url);
}
const sparql = (name, q) => cached(name, "https://query.wikidata.org/sparql", {
  method: "POST", body: new URLSearchParams({ query: q }),
  headers: { Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" },
});
const h = ids => createHash("sha1").update(ids.join()).digest("hex").slice(0, 10);
const qid = v => v?.value.split("/").pop();
const year = v => (v ? +v.value.slice(0, v.value.startsWith("-") ? 5 : 4) : undefined);
const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Rechtsformen und generische Zusätze am Namensende ("Volvo Cars", "BYD Auto", "Škoda Auto a.s.").
const LEGAL = /(\s*,?\s+(ag|gmbh|s\.?p\.?a\.?|s\.?a\.?s?\.?|ltd\.?|limited|inc\.?|llc|co\.?|corp\.?|corporation|company|plc|a\.\s?s\.|ab|nv|bv|kg|group|holdings?|motor company|motor corporation|motor co\.?|automobiles?|automobili|automotive|auto|cars?|car company|werke))+$/i;
const brandKey = s => norm(s.replace(LEGAL, "")) || norm(s);
const slug = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const regionOf = cc => !cc ? "other" : EU_COUNTRIES.has(cc) ? "eu" : ASIA_COUNTRIES.has(cc) ? "asia" : cc === "US" ? "usa" : "other";

// ---------- Wikidata ----------
console.log("Wikidata: Modelle …");
const mrows = (await sparql("wd_models.json", MODELS_QUERY)).results.bindings;
const wd = new Map();
for (const b of mrows) {
  const id = qid(b.m);
  let m = wd.get(id);
  if (!m) wd.set(id, m = { id, series: qid(b.cls) === "Q59773381", en: b.en?.value ?? b.mul?.value, de: b.de?.value, brands: new Set(), mfrs: new Set(), start: [], end: [], parents: new Set() });
  if (b.brand) m.brands.add(qid(b.brand));
  if (b.mfr) m.mfrs.add(qid(b.mfr));
  if (b.start) m.start.push(year(b.start));
  if (b.end) m.end.push(year(b.end));
  if (b.series) m.parents.add(qid(b.series));
}
// Zusätzliche Modelle (Unterklassen, Lkw-Modelle, Transporter …), siehe sources/wd-deep/NOTES.md.
for (const x of ext("wd-deep/wd_extra_models.json") ?? []) {
  if (wd.has(x.id)) continue;
  wd.set(x.id, { id: x.id, series: false, en: x.en ?? undefined, de: x.de ?? undefined, brands: new Set(x.brands), mfrs: new Set(x.mfrs),
    start: x.start ? [x.start] : [], end: x.end ? [x.end] : [], parents: new Set(x.series) });
}
// Bauzeiten aus Qualifikatoren und Beschreibungen, nur wo die Hauptabfrage keine hatte.
for (const [id, y] of Object.entries(ext("wd-deep/wd_years.json") ?? {})) {
  const m = wd.get(id); if (!m) continue;
  if (!m.start.length && y.start) m.start.push(y.start);
  if (!m.end.length && y.end) m.end.push(y.end);
}
// Artikel, die ein anderes Modell mitbehandeln und deshalb falsche Jahre liefern (ix35/Tucson, C3 Aircross/Brasilien).
const DEWIKI_SKIP = new Set(["Q1807564", "Q5122860"]);
// Danach Produktionszeiträume aus den Infoboxen der deutschen Wikipedia, wieder nur wo noch nichts bekannt ist.
for (const [id, [from, to]] of Object.entries(ext("dewiki/years.json") ?? {})) {
  const m = wd.get(id); if (!m || DEWIKI_SKIP.has(id) || m.start.length || m.end.length) continue;
  m.start.push(from); if (to) m.end.push(to);
}
const ALIASES = ext("wd-deep/wd_aliases.json") ?? {};
const ENG = ext("wd-deep/wd_engines.json") ?? { engines: [], modelEngines: {} };
const entIds = [...new Set([...wd.values()].flatMap(m => [...m.brands, ...m.mfrs]))].sort();
console.log(`  ${wd.size} Modelle, ${entIds.length} Marken/Hersteller`);
const ent = new Map();
for (let i = 0; i < entIds.length; i += 150) {
  const rows = (await sparql(`wd_brands_${h(entIds.slice(i, i + 150))}.json`, brandsQuery(entIds.slice(i, i + 150)))).results.bindings;
  for (const b of rows) {
    const id = qid(b.e);
    const e = ent.get(id) ?? { id, en: b.en?.value ?? b.mul?.value, de: b.de?.value, cc: [], parent: new Set() };
    if (b.parentLabel) e.parent.add(b.parentLabel.value);
    ent.set(id, e);
  }
}
for (const e of ext("wd-deep/wd_extra_brands.json") ?? []) {
  const cur = ent.get(e.id);
  if (cur) { if (!cur.cc.length && e.country) cur.cc.push(e.country); continue; }
  ent.set(e.id, { id: e.id, en: e.en ?? undefined, de: e.de ?? undefined, cc: e.country ? [e.country] : [], parent: new Set() });
}
for (const [pi, path] of COUNTRY_PATHS.entries()) {
  const missing = entIds.filter(id => ent.get(id) && !ent.get(id).cc.length);
  for (let i = 0; i < missing.length; i += 300) {
    const rows = (await sparql(`wd_country_${pi}_${h(missing.slice(i, i + 300))}.json`, countryQuery(missing.slice(i, i + 300), path))).results.bindings;
    for (const b of rows) ent.get(qid(b.e)).cc.push(b.countryCode.value);
  }
}

// ---------- Marken zusammenführen ----------
const brands = new Map(); // key -> brand
const curatedByKey = new Map(CURATED.map(c => [brandKey(c.name), c]));
function brandFor(name, src, ref, cc, group) {
  name = NAME_FIX[name] ?? name;
  const key = brandKey(name);
  if (!key || BRAND_BLOCKLIST.has(key)) return undefined;
  let b = brands.get(key);
  if (!b) {
    const cur = curatedByKey.get(key);
    b = { key, id: cur?.id, name: cur?.name ?? (name.replace(LEGAL, "").replace(/\s+/g, " ").trim() || name), cc: cur?.cc ?? cc, group: cur?.group ?? group, src, ref, aliases: new Set(), models: new Map() };
    brands.set(key, b);
  }
  b.aliases.add(name);
  if (!b.cc && cc) b.cc = cc;
  if (!b.group && group) b.group = group;
  return b;
}
const mostCommon = list => { // häufigster Wert; bei Gleichstand der erste (Liste ist nach Verlässlichkeit sortiert)
  const c = new Map(); for (const x of list) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0];
};
const entBrand = new Map();
for (const e of ent.values()) {
  const name = e.en ?? e.de; // Marken: internationale Schreibweise (GAZ statt Gorkowski Awtomobilny Sawod)
  if (!name || /^Q\d+$/.test(name)) continue;
  const cc = mostCommon(e.cc);
  const b = brandFor(name, "wd", e.id, cc, [...e.parent][0]);
  if (b) { entBrand.set(e.id, b); if (e.de) b.aliases.add(e.de); }
}

// Kurzformen als Präfix-Aliase ("VW Golf VIII" → "Golf VIII").
for (const [from, to] of Object.entries(NAME_FIX)) brands.get(brandKey(to))?.aliases.add(from);

// ---------- Modelle ----------
const strip = (label, b) => {
  for (const p of [...b.aliases, b.name].sort((x, y) => y.length - x.length)) {
    if (label.toLowerCase().startsWith(p.toLowerCase() + " ")) return label.slice(p.length + 1).trim();
  }
  return label;
};
// Keine Werkstattfahrzeuge: Konzeptstudien, Rennwagen, Baugruppen.
const JUNK = /\b(concept|prototyp\w*|vision|studie|show ?car|transmission|getriebe|engine|motor\b|dtm|imsa|rally\d?|wrc|r5|gt3|gte|gt1|lmp\d?|trans-am|le mans|formula|formel)\b/i;
const cleanModel = n => {
  n = n.replace(/\s+/g, " ").replace(/-Class\b/g, "-Klasse").trim();
  if (n.length > 4 && n === n.toUpperCase() && /[A-Z]{4}/.test(n)) n = n.toLowerCase().replace(/(^|[\s-])\p{L}/gu, s => s.toUpperCase());
  return n;
};
let nModels = 0;
for (const m of wd.values()) {
  const label = m.de ?? m.en;
  if (!label || /^Q\d+$/.test(label)) continue;
  const owners = [...(m.brands.size ? m.brands : m.mfrs)].map(i => entBrand.get(i)).filter(Boolean);
  for (const b of new Set(owners)) {
    const name = cleanModel(strip(label, b));
    if (JUNK.test(name)) continue;
    const k = norm(name);
    if (!k) continue;
    const prev = b.models.get(k);
    const start = m.start.length ? Math.min(...m.start) : undefined;
    const end = m.end.length ? Math.max(...m.end) : undefined;
    const altRaw = m.de && m.en ? cleanModel(strip(m.en, b)) : "";
    const alt = altRaw && norm(altRaw) !== k ? altRaw : "";
    if (prev) { prev.start ??= start; prev.end ??= end; continue; }
    const aliases = (ALIASES[m.id] ?? []).map(a => cleanModel(strip(a, b))).filter(a => { const n = norm(a); return n && n !== k && n !== norm(alt); });
    b.models.set(k, { name, alt, aliases: [...new Set(aliases)].slice(0, 6), start, end, series: m.series, parents: [...m.parents], src: "wd", ref: m.id });
    nModels++;
  }
}
// Untermarken/Landesgesellschaften auf die Hauptmarke legen ("Kia Motors", "Ford of Europe", "BMW 2er").
const MOTORS = /\s+(motors?|motor works|motor company of \w+|of \w+|deutschland|france|romania|india|sport|professional|n)$/i;
for (const b of [...brands.values()]) {
  if (b.id) continue;
  const short = b.name.replace(MOTORS, "");
  const firstWord = b.name.split(" ")[0];
  const target = brands.get(brandKey(short)) ?? (CURATED.some(c => c.name === firstWord) ? brands.get(brandKey(firstWord)) : undefined);
  if (!target || target === b || (!target.id && short === b.name)) continue;
  for (const [k, m] of b.models) if (!target.models.has(k)) target.models.set(k, m);
  for (const a of b.aliases) target.aliases.add(a);
  target.cc ??= b.cc;
  brands.delete(b.key);
  for (const [eid, eb] of entBrand) if (eb === b) entBrand.set(eid, target);
}
console.log(`  ${brands.size} Marken, ${nModels} Modelle aus Wikidata`);

// US-Fahrzeuge (NHTSA-Modelllisten, EPA) werden bewusst nicht übernommen: Hakan, 21.12.2026, nur EU und Asien.

// ---------- Ausgabe ----------
// Ford Europa (Hakan, 21.12.2026): Ford bleibt als europäische Marke, aber nur mit Modellen für den
// europäischen Markt. Europäische Ford-Gesellschaften bringen alle ihre Modelle mit, die Mutter nur FORD_EU.
{
  const fordRe = /^ford\b/i, euPrefix = new RegExp(`^(${FORD_EU.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(\\b|$)`, "i");
  const parts = [...brands.values()].filter(b => fordRe.test(b.name) && !/lio ho|vietnam|argentina|brasil|south africa|canada|australia|performance/i.test(b.name));
  const ford = { key: "ford", id: "ford", name: "Ford", cc: "DE", group: "Ford Europa", src: "wd", ref: "Q44294", aliases: new Set(["Ford"]), models: new Map() };
  for (const b of parts) {
    const eu = /germany|of europe|of britain|otosan|romania|france|trucks|vairogs/i.test(b.name);
    for (const [k, m] of b.models) if ((eu || euPrefix.test(m.name)) && !FORD_NOT_EU.test(m.name) && !ford.models.has(k)) ford.models.set(k, m);
    brands.delete(b.key);
  }
  brands.set("ford", ford);
  console.log(`  Ford Europa: ${ford.models.size} Modelle aus ${parts.map(p => p.name).join(", ")}`);
}
for (const b of brands.values()) if (b.id && COUNTRY_FIX[b.id]) b.cc = COUNTRY_FIX[b.id];
const curatedIds = new Set(CURATED.map(c => c.id));
const list = [...brands.values()].filter(b => (b.models.size || b.id) && ["eu", "asia"].includes(regionOf(COUNTRY_FIX[b.id ?? ""] ?? b.cc)));
const used = new Set(CURATED.map(c => c.id));
for (const b of list) {
  if (b.id) continue;
  let id = slug(b.name) || b.ref.toLowerCase();
  if (used.has(id)) id = `${id}-${b.ref.toLowerCase()}`;
  used.add(id); b.id = id;
}
for (const b of list) if (COUNTRY_FIX[b.id]) b.cc = COUNTRY_FIX[b.id];
// Landesgesellschaften und Joint Ventures von US-Marken (Ford Germany, Changan Ford …) ebenfalls raus.
const US_BRAND = /^ford\s|^(chevrolet|chrysler|jeep|dodge|tesla|general motors|gm|cadillac|buick|lincoln)\b|(?<!^)\bford$/i;
for (let i = list.length - 1; i >= 0; i--) if (US_BRAND.test(list[i].name)) list.splice(i, 1);
const before = list.length;
for (let i = list.length - 1; i >= 0; i--) if (!["eu", "asia"].includes(regionOf(list[i].cc))) list.splice(i, 1);
if (list.length !== before) console.log(`  ${before - list.length} Marken nach Länderkorrektur entfernt`);
list.sort((a, b) => a.name.localeCompare(b.name, "de"));
const brandRows = list.map(b => [b.id, b.name, b.cc ?? "", regionOf(b.cc), b.group ?? "", b.src, b.ref]);
// Motoren (Wikidata-Motorfamilien, z. B. EA888, OM654) je Modell.
const engineRows = [], engineIdx = new Map();
const engineOf = id => {
  if (engineIdx.has(id)) return engineIdx.get(id);
  const e = ENG.engines.find(x => x.id === id);
  if (!e || !(e.en || e.de)) return engineIdx.set(id, -1), -1;
  engineIdx.set(id, engineRows.length);
  engineRows.push([id, e.de ?? e.en, (e.aliases ?? []).slice(0, 6).join("|"), e.ccm ?? 0, e.kw ?? 0, e.cyl ?? 0, e.fuel ?? ""]);
  return engineRows.length - 1;
};
const modelRows = [];
const refIndex = new Map();
list.forEach((b, bi) => {
  const ms = [...b.models.values()].sort((x, y) => x.name.localeCompare(y.name, "de", { numeric: true }));
  for (const m of ms) { refIndex.set(`${bi}:${m.ref}`, modelRows.length); const engs = (ENG.modelEngines[m.ref] ?? []).map(engineOf).filter(i => i >= 0);
    modelRows.push([bi, m.name, m.start ?? 0, m.end ?? 0, -1, m.series ? 1 : 0, m.src === "wd" ? 0 : 1, m.ref, m.alt ?? "", (m.aliases ?? []).join("|"), engs, m.parents]); }
});
for (const r of modelRows) { // Generation -> Modellreihe (gleiche Marke)
  const p = r[11].map(ref => refIndex.get(`${r[0]}:${ref}`)).find(x => x !== undefined);
  r[4] = p ?? -1; r.length = 11;
}
// FIN-Herstellercodes: gepflegte Liste (ISO 3780) plus NHTSA-vPIC-Register, nur für Marken in der Datenbank.
const brandIdx = new Map(list.map((b, i) => [b.key, i]));
const byId = new Map(list.map((b, i) => [b.id, i]));
const wmiRows = new Map();
for (const [wmi, id] of Object.entries(CURATED_WMI)) if (byId.has(id)) wmiRows.set(wmi, [wmi, byId.get(id), 2]);
for (const w of ext("wmi/wmi.json") ?? []) {
  if (wmiRows.has(w.wmi) || /^ford/i.test(w.make)) continue; // Ford: nur die europäischen Werke (CURATED_WMI)
  const pretty = w.make.length <= 4 ? w.make : w.make.toLowerCase().replace(/(^|[\s-])\p{L}/gu, s => s.toUpperCase());
  const bi = brandIdx.get(brandKey(NAME_FIX[pretty] ?? pretty));
  if (bi !== undefined) wmiRows.set(w.wmi, [w.wmi, bi, 1]);
}
const data = {
  meta: {
    generated: new Date().toISOString().slice(0, 10),
    sources: [
      { id: "wd", name: "Wikidata", license: "CC0 1.0", url: "https://www.wikidata.org/wiki/" },
      { id: "nhtsa", name: "NHTSA vPIC (nur FIN-Herstellercodes)", license: "Public Domain (US Government Work)", url: "https://vpic.nhtsa.dot.gov/api/" },
      { id: "iso", name: "FIN-Herstellercodes, gepflegt (ISO 3780)", license: "Fakten, eigene Zusammenstellung", url: "" },
    ],
    format: {
      brands: ["id", "name", "countryIso2", "region", "group", "source", "sourceRef"],
      models: ["brandIndex", "name", "startYear(0=unbekannt)", "endYear(0=läuft/unbekannt)", "parentModelIndex(-1)", "isSeries(0/1)", "sourceIndex", "sourceRef", "altName(en)", "aliases(|)", "engineIndexes"],
      engines: ["wikidataId", "name", "aliases(|)", "ccm(0=unbekannt)", "kw(0)", "cylinders(0)", "fuel"],
      wmi: ["wmi(3 oder 6 Zeichen)", "brandIndex", "sourceIndex"],
    },
  },
  brands: brandRows,
  models: modelRows,
  engines: engineRows,
  wmi: [...wmiRows.values()].sort((a, b) => a[0].localeCompare(b[0])),
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(data));
console.log(`Fertig: ${brandRows.length} Marken, ${modelRows.length} Modelle, ${engineRows.length} Motoren, ${data.wmi.length} FIN-Codes → ${out}`);
