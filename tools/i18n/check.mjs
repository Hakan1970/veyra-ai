/**
 * Prüft die Übersetzungen: sammelt alle Textpaare l("deutsch", "englisch") und { de: "…", en: "…" } aus src/
 * und vergleicht sie mit src/i18n/*.json. Meldet fehlende und verwaiste Einträge, abweichende Platzhalter
 * und englische Texte, die für verschiedene deutsche stehen (der englische Text ist der Schlüssel).
 *
 *   npm run i18n:check              Prüfung, Fehlercode 1 bei Lücken
 *   npm run i18n:check -- --list    alle Texte als JSON [{ en, de }] ausgeben (Vorlage für neue Sprachen)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const files = readdirSync(join(root, "src"), { recursive: true }).filter(f => f.endsWith(".ts") && !f.endsWith("lang.ts"));
const STR = String.raw`("(?:\\.|[^"\\])*")`;
const PAIRS = [new RegExp(String.raw`(?<![\w$])l\(\s*${STR},\s*${STR}`, "g"), new RegExp(String.raw`\{ de: ${STR}, en: ${STR}`, "g")];

const texts = new Map(); // englisch → Set(deutsch)
let problems = 0;
const fail = msg => { problems++; console.error(msg); };

for (const f of files) {
  const src = readFileSync(join(root, "src", f), "utf8");
  for (const re of PAIRS) for (const m of src.matchAll(re)) {
    const de = JSON.parse(m[1]), en = JSON.parse(m[2]);
    texts.set(en, (texts.get(en) ?? new Set()).add(de));
  }
}
if (process.argv.includes("--list")) {
  console.log(JSON.stringify([...texts].map(([en, de]) => ({ en, de: [...de] })), null, 1));
  process.exit(0);
}

const holes = s => [...s.matchAll(/\{\d+\}/g)].map(m => m[0]).sort().join();
for (const [en, de] of texts) for (const d of de) if (holes(d) !== holes(en)) fail(`Platzhalter de/en verschieden: ${en}`);
for (const f of readdirSync(join(root, "src/i18n")).filter(f => f.endsWith(".json"))) {
  const t = JSON.parse(readFileSync(join(root, "src/i18n", f), "utf8"));
  for (const en of texts.keys()) {
    if (!t[en]) fail(`${f}: fehlt: ${en}`);
    else if (new Set(holes(t[en]).split(",")).symmetricDifference(new Set(holes(en).split(","))).size) fail(`${f}: Platzhalter: ${en}`);
  }
  for (const k of Object.keys(t)) if (!texts.has(k)) fail(`${f}: verwaist: ${k}`);
}
console.log(`${texts.size} Texte geprüft, ${problems} Probleme`);
process.exit(problems ? 1 : 0);
