import type { Controller } from "../controller";
import type { Capability } from "../../core/types";
import { html, fmt } from "../html";
import { ROLE_NAME } from "../../safety/guard";
import { adapterName } from "./shell";
import { LANGS } from "../../core/lang";
import { FUNCTIONS } from "../../data/functions";
import { MAKES } from "../../data/vehicles";
import { CATALOG_META, CATALOG_MODELS } from "../../data/catalog/catalog";
import { ZOOM_STEPS, canZoom } from "../zoom";
import { dtcCount } from "../../data/dtc";

const CAPS: Capability[] = ["obd2", "obd2.clear", "voltage", "uds.read", "uds.write", "uds.routine", "uds.security", "uds.flash"];

export function settingsView(c: Controller) {
  const s = c.db.settings;
  const opt = (v: string, cur: string, label: string) => html`<option value="${v}" ${v === cur ? "selected" : ""}>${label}</option>`;
  return html`
  <div class="page-h"><h1>${c.t("nav_settings")}</h1></div>
  <form class="card fields" data-form="settings">
    <label class="field"><span>${c.t("language")}</span><select id="set-lang" name="lang" data-save>${Object.entries(LANGS).map(([id, x]) => opt(id, s.lang, x.name))}</select></label>
    <label class="field"><span>${c.t("theme")}</span><select id="set-theme" name="theme" data-save>${opt("dark", s.theme, c.t("dark"))}${opt("light", s.theme, c.t("light"))}${opt("system", s.theme, c.t("system"))}</select></label>
    ${canZoom() ? html`<label class="field"><span>${c.l("Anzeigegröße", "Display size")}</span><select id="set-zoom" name="zoom" data-save>${opt("auto", s.zoom, c.l("Automatisch", "Automatic"))}${ZOOM_STEPS.map(z => opt(String(z), s.zoom, `${Math.round(z * 100)} %`))}</select></label>` : ""}
    <label class="field"><span>${c.t("user")}</span><input id="set-user" name="user" value="${s.user}" data-save></label>
    <label class="field"><span>${c.t("role")}</span><select id="set-role" name="role" data-save>${(["mechanic", "technician", "master", "admin"] as const).map(r => opt(r, s.role, c.tr(ROLE_NAME[r])))}</select></label>
    <label class="field"><span>${c.t("aiEngine")}</span><select id="set-ai" name="ai" data-save>${opt("rules", s.ai, c.t("aiRules"))}${opt("claude", s.ai, "Claude (Opus 5.5)")}</select></label>
    <label class="field"><span>${c.t("apiKey")}</span><input id="set-key" name="apiKey" type="password" value="${s.apiKey}" autocomplete="off" data-save></label>
    <p class="hint wide">${c.t("apiKeyHint")}${c.sandboxed ? " " + (c.l("In der Vorschau sind Verbindungen zu fremden Servern gesperrt; Claude funktioniert in der direkt geöffneten Datei.", "In the preview, connections to other servers are blocked; Claude works in the file opened directly.")) : ""}</p>
  </form>

  <section class="card">
    <div class="card-h"><h2>${c.t("capabilities")}</h2><span class="muted">${c.adapter ? adapterName(c) : c.t("notConnected")}</span></div>
    ${c.adapter ? html`<dl class="kv"><div><dt>${c.t("protocol")}</dt><dd>${c.isDemo ? `${c.adapter.info.protocol} (${c.l("simuliert", "simulated")})` : c.adapter.info.protocol ?? "–"}</dd></div><div><dt>${c.t("firmware")}</dt><dd>${c.adapter.info.firmware ?? "–"}</dd></div>${c.adapter.lossy ? html`<div><dt>${c.l("Zuverlässigkeit", "Reliability")}</dt><dd>${c.l("gering, viele Abfragen gehen verloren", "low, many requests are lost")}</dd></div>` : ""}</dl>` : ""}
    <ul class="caps">${CAPS.map(cap => html`<li class="${c.adapter?.capabilities.has(cap) ? "on" : ""}"><i></i>${cap}</li>`)}</ul>
  </section>

  <section class="card">
    <div class="card-h"><h2>${c.t("about")}</h2></div>
    <dl class="kv">
      <div><dt>${c.t("make")}</dt><dd>${MAKES.length} (${MAKES.filter(m => m.dataPackage).length} ${c.t("dataPackage")})</dd></div>
      <div><dt>${c.t("model")}</dt><dd>${fmt(CATALOG_MODELS.length, 0)}</dd></div>
      <div><dt>${c.l("Fahrzeugdaten", "Vehicle data")}</dt><dd>${CATALOG_META.sources.map(s => `${s.name} (${s.license})`).join(", ")} · ${CATALOG_META.generated}</dd></div>
      <div><dt>${c.t("faults")}</dt><dd>${dtcCount()}</dd></div>
      <div><dt>${c.t("nav_service")}</dt><dd>${FUNCTIONS.length}</dd></div>
      <div><dt>Version</dt><dd>0.1 ${c.l("Prototyp", "Prototype")}</dd></div>
    </dl>
  </section>`;
}
