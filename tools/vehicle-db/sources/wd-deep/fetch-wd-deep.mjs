// Vertiefung der Wikidata-Fahrzeugdaten (CC0) für Veyra AI.
//   node fetch-wd-deep.mjs            nutzt den Cache in ./raw
//   node fetch-wd-deep.mjs --refresh  lädt alles neu
// Node 22, keine Abhängigkeiten. Liest den ersten Durchlauf (wd_models.json) nur lesend.
// Ausgaben: wd_extra_models.json, wd_extra_brands.json, wd_engines.json, wd_years.json, wd_aliases.json
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { sparql, qid, year, chunks, values, readJson, writeJson, here } from "./lib.mjs";

const FIRST_CACHE = process.env.WD_FIRST_CACHE ?? join(here, "../../cache");
const FIRST = join(FIRST_CACHE, "wd_models.json");
const CAR_MODEL = "Q3231690", CAR_SERIES = "Q59773381", TRUCK_MODEL = "Q21546143", VEHICLE_MODEL = "Q29048322";
const log = (...a) => console.log(...a);
const hash = s => createHash("sha1").update(s).digest("hex").slice(0, 8);
const ids = rows => rows.map(r => qid(r.c));

// ---------- erster Durchlauf ----------
const firstRows = readJson(FIRST).results.bindings;
const first = new Map();
for (const b of firstRows) {
  const id = qid(b.m);
  const m = first.get(id) ?? { start: false };
  if (b.start || b.end) m.start = true;
  first.set(id, m);
}
const firstOwners = new Set(firstRows.flatMap(b => [b.brand, b.mfr].filter(Boolean).map(qid)));
log(`Erster Durchlauf: ${first.size} Modelle, ${firstOwners.size} Marken/Hersteller`);

// ---------- 1. weitere Modelle ----------
// Klassenmengen (P279*) einmal holen; die Filter laufen lokal.
const sub = async (name, roots) => new Set(ids(await sparql(name.replace(".json", `_${hash(roots.join())}.json`),
  `SELECT DISTINCT ?c WHERE { VALUES ?r { ${values(roots)} } ?c wdt:P279* ?r }`)));
const modelSub = await sub("cls_sub_carmodel.json", [CAR_MODEL, CAR_SERIES]);
// "Auto" (Q1420), Transporter, Nutzfahrzeug, leichtes Nutzfahrzeug samt aller Unterklassen
// (Karosserieformen wie SUV, Kombi, Sportwagen; viele Modelle sind dort per P279 eingehängt).
const carSub = await sub("cls_sub_car.json", ["Q1420", "Q193468", "Q580939", "Q2666883"]);
// Ausschluss: Konzept-/Renn-/Fantasie-/Modellautos, Prototypen, Motorräder, Busse, Traktoren, Motoren, Listen.
const EXCL_ROOTS = ["Q850270", "Q673687", "Q90834785", "Q15707563", "Q207977", "Q1335161", "Q23866334", "Q34493",
  "Q5638", "Q23039057", "Q23034867", "Q42319471", "Q55725952", "Q39495", "Q44167", "Q15057021", "Q15057020",
  "Q208281", "Q4167410", "Q13406463", "Q15623926", "Q5", "Q100710213", "Q137188246", "Q15056995", "Q11436"];
const excl = await sub("cls_sub_excluded.json", EXCL_ROOTS);
for (const c of [CAR_MODEL, CAR_SERIES, "Q1420"]) excl.delete(c);
log(`Klassen: ${modelSub.size} Automodell-Unterklassen, ${carSub.size} Auto-Unterklassen, ${excl.size} ausgeschlossen`);

// Weitere Eigentümer: alle Automobil-/Lkw-Hersteller und Automarken.
const mfrRows = await sparql("owners_classes.json",
  `SELECT DISTINCT ?c WHERE { VALUES ?k { wd:Q786820 wd:Q10429667 wd:Q936518 } ?c wdt:P31 ?k }`);
const owners = [...new Set([...firstOwners, ...ids(mfrRows)])].sort();
log(`Eigentümer für Suche: ${owners.length}`);

const cand = new Map(); // id -> {cls:Set, via}
const addCand = (id, cls, via) => {
  if (first.has(id)) return;
  const c = cand.get(id) ?? { cls: new Set(), via };
  if (cls) c.cls.add(cls);
  cand.set(id, c);
};
// a) Instanzen aller Unterklassen von Automodell/-reihe sowie Lkw-Modell (ohne Eigentümerfilter).
const directCls = [...modelSub].filter(c => c !== CAR_MODEL && c !== CAR_SERIES).concat(TRUCK_MODEL);
for (const [i, part] of chunks(directCls, 100).entries()) {
  const rows = await sparql(`m_direct_${i}.json`, `SELECT ?m ?c WHERE { VALUES ?c { ${values(part)} } ?m wdt:P31 ?c }`);
  for (const r of rows) addCand(qid(r.m), qid(r.c), "P31 subclass");
}
// b) Über Eigentümer (P1716/P176): Dinge, die per P31 oder P279 in der Auto-Klassenhierarchie hängen.
const ownerTypes = new Map(); // m -> {p31:Set, p279:Set}
for (const [i, part] of chunks(owners, 150).entries()) {
  const rows = await sparql(`m_owner_${i}.json`, `SELECT DISTINCT ?m ?p ?c WHERE {
  VALUES ?o { ${values(part)} } { ?m wdt:P1716 ?o } UNION { ?m wdt:P176 ?o }
  { ?m wdt:P31 ?c BIND("31" AS ?p) } UNION { ?m wdt:P279 ?c BIND("279" AS ?p) } }`);
  for (const r of rows) {
    const m = qid(r.m);
    const t = ownerTypes.get(m) ?? { p31: new Set(), p279: new Set() };
    t[r.p.value === "31" ? "p31" : "p279"].add(qid(r.c));
    ownerTypes.set(m, t);
  }
}
for (const [m, t] of ownerTypes) {
  const all = [...t.p31, ...t.p279];
  if (all.some(c => excl.has(c)) || excl.has(m)) continue;
  const hit = [...t.p31].find(c => modelSub.has(c) || c === TRUCK_MODEL)
    ?? [...t.p31].find(c => carSub.has(c) || c === VEHICLE_MODEL)
    ?? [...t.p279].find(c => carSub.has(c) || modelSub.has(c));
  if (!hit) continue;
  addCand(m, hit, t.p31.has(hit) ? "P31 via owner" : "P279 via owner");
}
// Ausgeschlossene auch bei a) entfernen (z. B. Lkw-Modell, das zugleich Konzeptfahrzeug ist).
log(`Kandidaten: ${cand.size}`);

// Details wie im ersten Durchlauf.
const MODEL_FIELDS = (part) => `SELECT ?m ?en ?de ?brand ?mfr ?start ?end ?series ?t WHERE {
  VALUES ?m { ${values(part)} }
  OPTIONAL { ?m rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?m rdfs:label ?de FILTER(LANG(?de)="de") }
  OPTIONAL { ?m wdt:P1716 ?brand }
  OPTIONAL { ?m wdt:P176 ?mfr }
  OPTIONAL { ?m wdt:P571|wdt:P580|wdt:P729|wdt:P5204|wdt:P2754|wdt:P577 ?start }
  OPTIONAL { ?m wdt:P2669|wdt:P582|wdt:P730|wdt:P576 ?end }
  OPTIONAL { ?m wdt:P179 ?series }
  OPTIONAL { ?m wdt:P31|wdt:P279 ?t }
}`;
const extra = new Map();
for (const [i, part] of chunks([...cand.keys()].sort(), 200).entries()) {
  for (const r of await sparql(`m_detail_${i}.json`, MODEL_FIELDS(part))) {
    const id = qid(r.m);
    const m = extra.get(id) ?? { id, en: r.en?.value ?? null, de: r.de?.value ?? null, brands: new Set(), mfrs: new Set(), s: [], e: [], series: new Set(), types: new Set() };
    if (r.brand) m.brands.add(qid(r.brand));
    if (r.mfr) m.mfrs.add(qid(r.mfr));
    if (r.start) m.s.push(year(r.start));
    if (r.end) m.e.push(year(r.end));
    if (r.series) m.series.add(qid(r.series));
    if (r.t) m.types.add(qid(r.t));
    extra.set(id, m);
  }
}
const extraModels = [];
for (const m of extra.values()) {
  if ([...m.types].some(c => excl.has(c))) continue;
  if (!m.en && !m.de) continue;
  const s = m.s.filter(Number.isFinite), e = m.e.filter(Number.isFinite);
  extraModels.push({ id: m.id, en: m.en, de: m.de, brands: [...m.brands].sort(), mfrs: [...m.mfrs].sort(),
    start: s.length ? Math.min(...s) : null, end: e.length ? Math.max(...e) : null, series: [...m.series].sort(),
    cls: [...cand.get(m.id).cls][0] ?? null, via: cand.get(m.id).via });
}
extraModels.sort((a, b) => +a.id.slice(1) - +b.id.slice(1));
writeJson("wd_extra_models.json", extraModels);
log(`1. ${extraModels.length} neue Modelle`);

// Neue Marken/Hersteller.
const newOwners = [...new Set(extraModels.flatMap(m => [...m.brands, ...m.mfrs]))].filter(o => !firstOwners.has(o)).sort();
const brandMap = new Map();
for (const [i, part] of chunks(newOwners, 200).entries()) {
  for (const r of await sparql(`b_detail_${i}.json`, `SELECT ?e ?en ?de ?cc WHERE { VALUES ?e { ${values(part)} }
  OPTIONAL { ?e rdfs:label ?en FILTER(LANG(?en)="en") } OPTIONAL { ?e rdfs:label ?de FILTER(LANG(?de)="de") }
  OPTIONAL { { ?e wdt:P17 ?c } UNION { ?e wdt:P495 ?c } ?c wdt:P297 ?cc } }`)) {
    const id = qid(r.e);
    const b = brandMap.get(id) ?? { id, en: r.en?.value ?? null, de: r.de?.value ?? null, country: null };
    b.country ??= r.cc?.value ?? null;
    brandMap.set(id, b);
  }
}
writeJson("wd_extra_brands.json", [...brandMap.values()]);
log(`   ${brandMap.size} neue Marken/Hersteller`);

const allModels = [...new Set([...first.keys(), ...extraModels.map(m => m.id)])].sort();

// ---------- 2. Motoren ----------
// Verknüpfung Modell -> Motor: P516 (powered by) am Modell, P1535 (used by) am Motor.
const modelEngines = new Map();
const link = (m, e) => { const s = modelEngines.get(m) ?? new Set(); s.add(e); modelEngines.set(m, s); };
for (const [i, part] of chunks(allModels, 300).entries()) {
  for (const r of await sparql(`e_link_${i}.json`, `SELECT ?m ?e WHERE { VALUES ?m { ${values(part)} } { ?m wdt:P516 ?e } UNION { ?e wdt:P1535 ?m } }`))
    link(qid(r.m), qid(r.e));
}
// Motoren der Auto-Hersteller, auch ohne Modellverknüpfung (für Motorkennungen wie EA888, OM654, B47).
const engCls = await sub("cls_sub_engine.json", ["Q12757", "Q15057021", "Q15057020", "Q118017625", "Q114567014"]);
const aeroEng = await sub("cls_sub_aeroengine.json", ["Q743004", "Q15056995"]);
const engSet = new Set([...modelEngines.values()].flatMap(s => [...s]));
const ownerEngines = new Set();
for (const [i, part] of chunks([...firstOwners].sort(), 150).entries()) {
  for (const r of await sparql(`e_owner_${i}.json`, `SELECT DISTINCT ?e ?c WHERE { VALUES ?o { ${values(part)} } ?e wdt:P176 ?o . ?e wdt:P31|wdt:P279 ?c . }`)) {
    const c = qid(r.c);
    if (engCls.has(c)) ownerEngines.add(qid(r.e));
  }
}
for (const e of ownerEngines) engSet.add(e);
// Motoren ohne P176 (z. B. EA888 Q78605869): global nach Motorklasse suchen, nur mit Markenpräfix im Label behalten.
const brandFiles = readdirSync(FIRST_CACHE).filter(f => /^wd_brands_\d+\.json$/.test(f));
const brandNames = new Set(["VW"]);
const LEGAL = /\s+(ag|gmbh|group|motors?|motor company|motor corporation|corporation|company|automobiles?|automotive|cars|auto|s\.?p\.?a\.?|s\.?a\.?|ltd\.?|inc\.?|llc|plc)$/i;
for (const f of brandFiles) for (const b of readJson(join(FIRST_CACHE, f)).results.bindings) {
  if (!firstOwners.has(qid(b.e))) continue;
  for (const l of [b.en?.value, b.de?.value]) {
    if (!l) continue;
    let n = l; for (let k = 0; k < 3; k++) n = n.replace(LEGAL, "");
    if (n.length >= 3 && !/^Q\d+$/.test(n)) brandNames.add(n);
  }
}
const brandPrefixed = l => !!l && [...brandNames].some(b => l.startsWith(b + " ") || l.startsWith(b + "-"));
const CODE = /\b[A-Z]{1,4}-?\d{2,4}[A-Z]?\b/;
const GENERIC = /^(V|W|H|U|X)\d{1,2}(\s+(engine|motor))?$/i;
const unowned = new Set();
for (const [i, part] of chunks([...engCls].sort(), 200).entries()) {
  for (const r of await sparql(`e_unowned_${hash(part.join())}.json`, `SELECT ?e ?l WHERE { VALUES ?c { ${values(part)} } ?e wdt:P31 ?c .
  FILTER NOT EXISTS { ?e wdt:P176 [] } ?e rdfs:label ?l FILTER(LANG(?l)="en" || LANG(?l)="de") }`))
    if (brandPrefixed(r.l.value)) unowned.add(qid(r.e));
}
for (const e of unowned) engSet.add(e);
const linkedEngines = new Set([...modelEngines.values()].flatMap(s => [...s]));
const eng = new Map();
const engTypes = new Map();
const unitsSeen = new Map();
// Einheiten: Hubraum in cm³, Leistung in kW.
const DISP = { Q1022113: 1, Q11582: 1000, Q25517: 1e6, Q2140397: 16.387064 }; // cm³, l, m³, in³ (mm = Datenfehler, ignoriert)
const POW = { Q3320608: 1, Q25236: 0.001, Q6982035: 1000, Q2276380: 0.7457, Q160857: 0.7355 }; // kW, W, MW, hp, PS
const num = v => (v == null ? null : +v.value);
for (const [i, part] of chunks([...engSet].sort(), 150).entries()) {
  const rows = await sparql(`e_detail_${i}.json`, `SELECT ?e ?en ?de ?mfr ?cyl ?fuel ?fuelEn ?t ?dA ?dU ?pA ?pU WHERE {
  VALUES ?e { ${values(part)} }
  OPTIONAL { ?e rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?e rdfs:label ?de FILTER(LANG(?de)="de") }
  OPTIONAL { ?e wdt:P176 ?mfr }
  OPTIONAL { ?e wdt:P1100 ?cyl }
  OPTIONAL { ?e wdt:P618 ?fuel . ?fuel rdfs:label ?fuelEn FILTER(LANG(?fuelEn)="en") }
  OPTIONAL { ?e wdt:P31|wdt:P279 ?t }
  OPTIONAL { ?e p:P8628/psv:P8628 ?dv . ?dv wikibase:quantityAmount ?dA ; wikibase:quantityUnit ?dU }
  OPTIONAL { ?e p:P2109/psv:P2109 ?pv . ?pv wikibase:quantityAmount ?pA ; wikibase:quantityUnit ?pU }
}`);
  for (const r of rows) {
    const id = qid(r.e);
    const e = eng.get(id) ?? { id, en: r.en?.value ?? null, de: r.de?.value ?? null, aliases: [], mfr: null, ccm: null, kw: null, cyl: null, fuel: null };
    e.mfr ??= r.mfr ? qid(r.mfr) : null;
    e.cyl ??= num(r.cyl);
    e.fuel ??= r.fuelEn?.value ?? null;
    if (r.dA && e.ccm == null) {
      const u = qid(r.dU); unitsSeen.set("disp " + u, (unitsSeen.get("disp " + u) ?? 0) + 1);
      if (DISP[u]) e.ccm = Math.round(+r.dA.value * DISP[u]);
    }
    if (r.pA && e.kw == null) {
      const u = qid(r.pU); unitsSeen.set("pow " + u, (unitsSeen.get("pow " + u) ?? 0) + 1);
      if (POW[u]) e.kw = Math.round(+r.pA.value * POW[u]);
    }
    const t = engTypes.get(id) ?? new Set(); if (r.t) t.add(qid(r.t)); engTypes.set(id, t);
    eng.set(id, e);
  }
}
// Nur echte Motoren: Motorklasse oder Hersteller gesetzt; keine Flugmotoren, keine generischen Klassen ("Dieselmotor").
// Verwendung (P366 has use, P1535 used by): Flugzeug-, Schiffs-, Lok- und Rennmotoren aussortieren.
const nonCar = await sub("cls_sub_noncar.json", ["Q11436", "Q15056995", "Q15056993", "Q11446", "Q559026", "Q93301", "Q19832486",
  "Q90834785", "Q673687", "Q765633", "Q743004"]);
const nonCarUse = new Set();
for (const [i, part] of chunks([...engSet].sort(), 200).entries()) {
  for (const r of await sparql(`e_use_${i}.json`, `SELECT ?e ?x ?xc WHERE { VALUES ?e { ${values(part)} }
  { ?e wdt:P366 ?x } UNION { ?e wdt:P1535 ?x } OPTIONAL { ?x wdt:P31|wdt:P279 ?xc } }`))
    if (nonCar.has(qid(r.x)) || (r.xc && nonCar.has(qid(r.xc)))) nonCarUse.add(qid(r.e));
}
const NONCAR_LABEL = /\b(aircraft|aero|flugmotor|marine|schiffs|locomotive|formula|formel|F1|grand prix|indy|nascar|outboard|helicopter)\b/i;
const isEngine = e => {
  const t = engTypes.get(e.id) ?? new Set();
  const label = e.en ?? e.de ?? "";
  if (!label) return false;
  if ([...t].some(c => aeroEng.has(c))) return false;
  if (![...t].some(c => engCls.has(c))) return false;
  if (!linkedEngines.has(e.id) && (nonCarUse.has(e.id) || NONCAR_LABEL.test(label))) return false;
  if (e.mfr || ownerEngines.has(e.id) || unowned.has(e.id)) return true;
  // an einem Automodell hängend, aber ohne Hersteller: nur echte Motorbezeichnungen, keine Gattungen ("V8-Motor").
  return linkedEngines.has(e.id) && !GENERIC.test(label) && (brandPrefixed(label) || CODE.test(label));
};
const engines = [...eng.values()].filter(isEngine);
const engIds = new Set(engines.map(e => e.id));
for (const [i, part] of chunks([...engIds].sort(), 300).entries()) {
  for (const r of await sparql(`e_alias_${i}.json`, `SELECT ?e ?a WHERE { VALUES ?e { ${values(part)} } ?e skos:altLabel ?a FILTER(LANG(?a)="en" || LANG(?a)="de") }`)) {
    const e = eng.get(qid(r.e)); if (!e.aliases.includes(r.a.value)) e.aliases.push(r.a.value);
  }
}
const me = {};
for (const [m, s] of [...modelEngines].sort()) { const l = [...s].filter(e => engIds.has(e)).sort(); if (l.length) me[m] = l; }
engines.sort((a, b) => +a.id.slice(1) - +b.id.slice(1));
writeJson("wd_engines.json", { engines, modelEngines: me });
log(`2. ${engines.length} Motoren, ${Object.keys(me).length} Modelle mit Motor; Einheiten: ${JSON.stringify(Object.fromEntries(unitsSeen))}`);

// ---------- 3. Baujahre für Modelle ohne Jahre ----------
const noYear = [...first].filter(([, m]) => !m.start).map(([id]) => id)
  .concat(extraModels.filter(m => m.start == null && m.end == null).map(m => m.id)).sort();
const yrs = new Map(); // m -> {start:[{y,via}], end:[...]}
const addY = (m, kind, y, via) => {
  if (!Number.isFinite(y)) return;
  const r = yrs.get(m) ?? { start: [], end: [] }; r[kind].push({ y, via }); yrs.set(m, r);
};
const START_Q = new Set(["P580", "P571", "P729", "P2031", "P7124", "P5204"]);
for (const [i, part] of chunks(noYear, 250).entries()) {
  // Qualifikatoren P580/P582 (+ P571/P729/P730/P2669) an beliebigen Aussagen, dazu P2031/P2032/P7124/P7125 direkt.
  const rows = await sparql(`yq_${i}.json`, `SELECT ?m ?ps ?pq ?v WHERE { VALUES ?m { ${values(part)} }
  VALUES ?pq { pq:P580 pq:P582 pq:P571 pq:P729 pq:P730 pq:P2669 } ?m ?ps ?st . ?st ?pq ?v . }`);
  for (const r of rows) {
    const q = r.pq.value.split("/").pop(), p = r.ps.value.split("/").pop();
    addY(qid(r.m), START_Q.has(q) ? "start" : "end", year(r.v), `${q} on ${p}`);
  }
  const rows2 = await sparql(`yd_${i}.json`, `SELECT ?m ?wd ?v WHERE { VALUES ?m { ${values(part)} }
  VALUES ?wd { wdt:P2031 wdt:P2032 wdt:P7124 wdt:P7125 } ?m ?wd ?v . }`);
  for (const r of rows2) {
    const q = r.wd.value.split("/").pop();
    addY(qid(r.m), START_Q.has(q) ? "start" : "end", year(r.v), q);
  }
}
// Jahresangaben aus Beschreibung/Label ("automobile model produced 1997–2003", "seit 2019").
const Y = "(1[89]\\d\\d|20[0-4]\\d)";
const RANGE = new RegExp(`\\b${Y}\\s*(?:–|—|-|to|until|bis)\\s*(?:${Y}\\b|(present|heute|today|now)\\b)`, "i");
const SINCE = new RegExp(`\\b(?:since|seit|from|ab|produced (?:from|since)|gebaut (?:ab|seit))\\s+${Y}\\b`, "i");
for (const [i, part] of chunks(noYear, 250).entries()) {
  const rows = await sparql(`ydesc_${i}.json`, `SELECT ?m ?t ?kind WHERE { VALUES ?m { ${values(part)} }
  { ?m schema:description ?t BIND("description" AS ?kind) } UNION { ?m rdfs:label ?t BIND("label" AS ?kind) }
  FILTER(LANG(?t)="en" || LANG(?t)="de") }`);
  for (const r of rows) {
    const t = r.t.value, m = qid(r.m), via = r.kind.value;
    const g = t.match(RANGE);
    if (g) { const s0 = +g[1], e0 = g[2] ? +g[2] : null; if (e0 == null || e0 >= s0) { addY(m, "start", s0, via); if (e0) addY(m, "end", e0, via); } continue; }
    const h = t.match(SINCE);
    if (h) addY(m, "start", +h[1], via);
  }
}
// Rangfolge: Qualifikatoren an P31/P279/P179/P1716/P176, dann Beschreibung/Label, dann Qualifikatoren an
// produktionsnahen Aussagen (Werk, Motor, Maße, Ereignis …). Qualifikatoren an Website, Logo, Social Media usw. zählen nicht.
const MAIN = ["P31", "P279", "P179", "P1716", "P176"];
const SIDE = new Set(["P1071", "P516", "P793", "P2043", "P2048", "P2049", "P3039", "P2348", "P527", "P144", "P2283", "P17"]);
const rank = via => {
  if (via === "description" || via === "label") return 6;
  const p = via.split(" on ")[1];
  if (!p) return 6; // P2031/P2032/P7124/P7125 direkt
  const i = MAIN.indexOf(p); if (i >= 0) return i + 1;
  return SIDE.has(p) ? 7 : 99;
};
const pick = (list, fn) => {
  list = list.filter(x => rank(x.via) < 99);
  if (!list.length) return null;
  const best = Math.min(...list.map(x => rank(x.via)));
  const sel = list.filter(x => rank(x.via) === best);
  const y = fn(...sel.map(x => x.y));
  return sel.find(x => x.y === y);
};
const years = {};
const viaStats = {};
for (const [m, r] of [...yrs].sort()) {
  const s = pick(r.start, Math.min), e = pick(r.end, Math.max);
  if (!s && !e) continue;
  if (s && e && e.y < s.y) continue; // widersprüchlich
  const via = [...new Set([s?.via, e?.via].filter(Boolean))].join(", ");
  years[m] = { start: s?.y ?? null, end: e?.y ?? null, via };
  for (const v of [s?.via, e?.via].filter(Boolean)) viaStats[v] = (viaStats[v] ?? 0) + 1;
}
writeJson("wd_years.json", years);
log(`3. ${Object.keys(years).length} von ${noYear.length} Modellen ohne Jahre ergänzt`, JSON.stringify(viaStats));

// ---------- 4. Aliasse ----------
const aliases = {};
for (const [i, part] of chunks(allModels, 300).entries()) {
  for (const r of await sparql(`a_${i}.json`, `SELECT ?m ?a WHERE { VALUES ?m { ${values(part)} } ?m skos:altLabel ?a FILTER(LANG(?a)="en" || LANG(?a)="de") }`)) {
    const m = qid(r.m), a = r.a.value.trim();
    if (!a || a.length > 80) continue;
    (aliases[m] ??= []);
    if (!aliases[m].some(x => x.toLowerCase() === a.toLowerCase())) aliases[m].push(a);
  }
}
writeJson("wd_aliases.json", aliases);
log(`4. Aliasse für ${Object.keys(aliases).length} Modelle, ${Object.values(aliases).reduce((n, l) => n + l.length, 0)} gesamt`);
