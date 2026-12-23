import type { Controller, Route } from "../controller";
import { html, fmt, raw } from "../html";
import { icon } from "../icons";
import { MAKES } from "../../data/vehicles";
import { ROLE_NAME } from "../../safety/guard";

const NAV: [Route, string][] = [
  ["home", "home"], ["vehicle", "car"], ["diag", "scan"], ["ai", "spark"], ["service", "wrench"], ["coding", "code"], ["history", "clock"], ["settings", "gear"],
];

export function vehicleTitle(c: Controller) {
  const v = c.vehicle;
  if (!v) return c.t("noVehicle");
  return `${MAKES.find(m => m.id === v.make)?.name ?? v.make} ${v.model}`;
}

export const adapterName = (c: Controller) => c.isDemo ? c.t("adapterDemo") : c.adapter?.info.name ?? "";

export function statusPill(c: Controller) {
  const s = c.adapterState;
  const label = s === "connected" ? c.reconnecting ? c.t("reconnecting") : c.link === "searching" ? c.t("searchingVehicle") : c.link === "none" ? c.t("noVehicleLink") : adapterName(c) : s === "connecting" ? c.t("connecting") : c.t("notConnected");
  return html`<button class="pill ${s === "connected" && (c.reconnecting || c.link !== "ok") ? "connecting" : s}" data-act="openConnect">${icon(["elm327-serial", "j2534"].includes(c.adapter?.info.kind ?? "") ? "usb" : c.adapter?.info.isDemo ? "plug" : "bt")}<span>${label}</span>${c.isDemo ? html`<b class="tag demo">${c.t("demo")}</b>` : ""}</button>`;
}

export function voltReadout(c: Controller) {
  const v = c.voltage;
  const cls = v === undefined ? "" : v < 11.8 ? "bad" : v < 12.4 ? "warn" : v > 14.9 ? "bad" : "good";
  return html`<span id="volt" class="volt ${cls}" title="${c.t("voltage")}">${icon("bolt")}${v === undefined ? "–" : fmt(v, 2)} V</span>`;
}

export function shell(c: Controller, main: unknown) {
  const nav = (r: Route, ic: string, mobile = false) => html`<a href="#${r}" class="${c.route === r ? "on" : ""}" ${c.route === r ? raw('aria-current="page"') : ""}>${icon(ic)}<span>${c.t(("nav_" + r) as any)}</span>${!mobile && r === "diag" && c.faultCount ? html`<b class="count">${c.faultCount}</b>` : ""}</a>`;
  const more = ["vehicle", "coding", "history", "settings"].includes(c.route);
  const tab = (r: Route) => html`<a href="#${r}" aria-label="${c.t(("nav_" + r) as any)}" class="${c.route === r ? "on" : ""}" ${c.route === r ? raw('aria-current="page"') : ""}>${icon(NAV.find(n => n[0] === r)![1])}<span>${c.t(("nav_" + r) as any)}</span></a>`;
  return html`
  <aside class="side">
    <div class="brand"><span class="mark">${icon("scan")}</span><span>${c.t("appName")}</span></div>
    <nav>${NAV.map(([r, ic]) => nav(r, ic))}</nav>
    <div class="side-foot">${c.db.settings.user} · ${c.tr(ROLE_NAME[c.db.settings.role])}</div>
  </aside>
  <div class="body">
    <header class="top">
      <a href="#vehicle" class="veh">${icon("car")}<span><b>${vehicleTitle(c)}</b>${c.vehicle?.plate ? html`<small>${c.vehicle.plate}</small>` : ""}</span></a>
      <div class="top-r">${c.voltage !== undefined ? voltReadout(c) : html`<span id="volt"></span>`}${statusPill(c)}</div>
    </header>
    ${c.isDemo ? html`<div class="demo-bar">${icon("alert")}<span class="long">${c.t("demoNote")}</span><span class="short">${c.l("Demo · simulierte Daten", "Demo · simulated data")}</span></div>` : ""}
    ${c.adapterState === "connected" && c.link === "none" && !c.reconnecting && c.route !== "home" ? html`<div class="note warn link-note" role="status">${icon("alert")}<span>${c.t("vehicleSilent")}</span><button class="btn" data-act="searchVehicle">${icon("scan")}${c.t("searchAgain")}</button></div>` : ""}
    ${["vehicle", "coding", "history", "settings"].includes(c.route) ? html`<nav class="more-links">${(["vehicle", "coding", "history", "settings"] as Route[]).map(r => html`<a href="#${r}" class="${c.route === r ? "on" : ""}">${c.t(("nav_" + r) as any)}</a>`)}</nav>` : ""}
    <main id="main">${main}</main>
  </div>
  <nav class="tabbar" aria-label="Navigation">
    ${tab("home")}${tab("diag")}
    <a href="#ai" class="fab ${c.route === "ai" ? "on" : ""}" aria-label="${c.t("nav_ai")}" ${c.route === "ai" ? raw('aria-current="page"') : ""}>${icon("spark")}<span class="fab-l">${c.l("KI", "AI")}</span></a>
    ${tab("service")}
    <a href="#history" aria-label="${c.t("nav_more")}" class="${more ? "on" : ""}">${icon("more")}<span>${c.t("nav_more")}</span></a>
  </nav>
  ${c.toast ? html`<div class="toast" role="status">${c.toast}</div>` : ""}
  <div id="modal"></div>`;
}
