import "./ui/styles.css";
import { installLog, mountLog } from "./ui/log";
installLog();
import { mount } from "./ui/app";

mount(document.getElementById("app")!);
mountLog();

// Als App installierbar (Edge/Chrome: „App installieren“), nur auf der Testseite, nicht in der Windows-App.
if (location.protocol === "https:" && location.hostname.endsWith("github.io") && !(window as any).veyraDesktop) {
  const link = Object.assign(document.createElement("link"), { rel: "manifest", href: "manifest.webmanifest" });
  document.head.append(link);
  document.head.append(Object.assign(document.createElement("meta"), { name: "theme-color", content: "#0e0f11" }));
  navigator.serviceWorker?.register("sw.js").catch(e => console.warn("Offline-Modus nicht verfügbar:", e));
}
