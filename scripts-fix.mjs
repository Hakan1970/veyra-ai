// Ersetzt literale U+FFFD-Zeichen im Bundle durch ihre JS-Escape-Form (für Hosting-Prüfungen).
import { readFileSync, writeFileSync } from "node:fs";
const f = "dist/index.html";
writeFileSync(f, readFileSync(f, "utf8").replaceAll("\uFFFD", "\\uFFFD"));
