// Nach dem Build: dist/dev.html → dist/index.html und ./index.html (GitHub Pages aus dem Branch).
// Ersetzt dabei literale U+FFFD-Zeichen durch ihre JS-Escape-Form (für Hosting-Prüfungen).
import { readFileSync, writeFileSync, rmSync } from "node:fs";
const out = readFileSync("dist/dev.html", "utf8").replaceAll("\uFFFD", "\\uFFFD");
writeFileSync("dist/index.html", out);
writeFileSync("index.html", out);
rmSync("dist/dev.html");
