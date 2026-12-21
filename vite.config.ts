import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Ein einzelnes HTML-File: läuft als Artifact, lokal per Doppelklick und auf jedem Webserver.
// Quelle ist dev.html (Entwicklung: npm run dev, dann /dev.html). Der Build schreibt die fertige App
// nach dist/index.html und zusätzlich nach ./index.html, damit GitHub Pages sie auch direkt aus dem Branch ausliefert.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: "es2022", minify: true, rollupOptions: { input: "dev.html" } },
});
