import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Ein einzelnes HTML-File: läuft als Artifact, lokal per Doppelklick und auf jedem Webserver.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: "es2022", minify: true },
});
