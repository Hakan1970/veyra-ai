import type { Controller } from "../controller";
import { html, fmt, raw } from "../html";
import { icon } from "../icons";
import { PIDS, pidById } from "../../protocol/obd2";
import { faultDetail } from "./faultview";

function spark(vals: number[], min: number, max: number) {
  if (vals.length < 2) return "";
  const lo = Math.min(min, ...vals), hi = Math.max(max, ...vals);
  const pts = vals.map((v, i) => `${(i / 119) * 300},${56 - ((v - lo) / (hi - lo || 1)) * 52}`).join(" ");
  return `<svg viewBox="0 0 300 60" preserveAspectRatio="none" class="spark"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Ab diesem Alter in Sekunden gilt ein Live-Wert als veraltet und wird ausgegraut. */
const STALE_S = 3;

export function liveCards(c: Controller) {
  return html`${c.liveSel.map(id => {
    const p = pidById(id)!;
    const vals = c.live[id] ?? [];
    const v = vals[vals.length - 1];
    const age = v === undefined ? 0 : Math.round((Date.now() - (c.liveAt[id] ?? 0)) / 1000);
    const old = v !== undefined && (!c.liveOn || age > STALE_S);
    return html`<div class="live-card ${old ? "old" : ""}"><div class="live-h"><span>${c.tr(p.name)}</span><b>${fmt(v, p.unit === "V" ? 2 : 1)}<small>${p.unit}</small></b></div>${old ? html`<small class="live-age">${c.liveOn ? c.l("Alter Wert, vor {0} s gemessen", "Old value, measured {0} s ago", age) : c.l("Angehalten", "Paused")}</small>` : ""}${raw(spark(vals, p.min, p.max))}</div>`;
  })}`;
}

export function diagView(c: Controller) {
  const connected = c.adapterState === "connected";
  const tabs = (["ecus", "dtc", "live"] as const).map(t => html`<button class="${c.diagTab === t ? "on" : ""}" data-act="diagTab:${t}">${c.t(t === "ecus" ? "tabEcus" : t === "dtc" ? "tabDtc" : "tabLive")}${t === "dtc" && c.faultCount ? html` <b class="count">${c.faultCount}</b>` : ""}</button>`);

  let body;
  if (c.diagTab === "live") {
    body = html`
      <div class="live-grid" id="live">${liveCards(c)}</div>
      <div class="chips">${c.availablePids().map(p => html`<button class="chip ${c.liveSel.includes(p.id) ? "on" : ""}" data-act="liveParam:${p.id}">${c.tr(p.name)}</button>`)}</div>
      <p class="hint">${c.t("liveHint")}${c.isDemo ? " · " + c.t("demo") : ""}</p>`;
  } else if (!c.ecus.length) {
    body = html`<div class="empty-big">${icon("scan", "i xl")}<p>${connected ? (c.vehicle ? c.t("stepScan") : c.t("stepVehicle")) : c.t("stepConnect")}</p>
      ${connected && c.vehicle ? html`<button class="btn primary big" data-act="scan" ${c.scanProgress ? "disabled" : ""}>${icon("scan")}${c.scanProgress ? `${c.t("scanning")} ${c.scanProgress.name}` : c.t("startScan")}</button>`
        : !connected ? html`<button class="btn primary big" data-act="openConnect">${icon("plug")}${c.t("connect")}</button>` : html`<a class="btn primary big" href="#vehicle">${icon("car")}${c.t("identify")}</a>`}
      ${c.scanProgress ? html`<div class="bar"><i style="width:${(c.scanProgress.n / Math.max(1, c.scanProgress.total)) * 100}%"></i></div>` : ""}</div>`;
  } else if (c.diagTab === "ecus") {
    // Zustand zuerst (Fehler oben), Technikdaten erst beim Aufklappen.
    const rank = { fault: 0, ok: 1, "no-response": 2 } as Record<string, number>;
    const sorted = [...c.ecus].sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3));
    body = html`<ul class="ecus">${sorted.map(e => {
      const tech = [e.partNumber && `${c.t("part")} ${e.partNumber}`, e.softwareVersion && `${c.t("sw")} ${e.softwareVersion}`, e.address && `${c.l("Adresse", "Address")} 0x${e.address.tx.toString(16).toUpperCase()}`].filter(Boolean);
      return html`<li class="ecu ${e.status}">
      <i class="dot ${e.status}"></i>
      <div class="ecu-m"><b>${e.name}</b>${e.status === "fault" ? html`<small class="ecu-codes">${e.dtcs.slice(0, 4).map(d => d.code).join(" · ")}${e.dtcs.length > 4 ? " …" : ""}</small>` : ""}
        ${tech.length ? html`<details class="ecu-tech"><summary>${c.l("Technische Daten", "Technical data")}</summary><small class="mono">${tech.join(" · ")}</small></details>` : ""}</div>
      <span class="badge ${e.status === "fault" ? "bad" : e.status === "ok" ? "good" : "muted"}">${e.status === "fault" ? `${e.dtcs.length} ${c.t("faults")}` : e.status === "ok" ? c.t("ok") : c.t("noResponse")}</span>
    </li>`;
    })}</ul>`;
  } else {
    const groups = c.ecus.filter(e => e.dtcs.length);
    body = groups.length ? html`${groups.map(e => html`<section class="dtc-g"><h3>${e.name}</h3>
      ${e.dtcs.map(d => html`<article class="dtc">
        <div class="dtc-h"><span class="code">${d.code}</span><span class="badge ${d.status === "active" ? "bad" : d.status === "pending" ? "warn" : "muted"}">${c.t(("status_" + d.status) as any)}</span></div>
        <p>${d.description ?? (c.l("Keine Beschreibung im Datenpaket", "No description in data package"))}</p>
        ${d.freezeFrame ? html`<details><summary>${c.t("freezeFrame")}</summary><dl class="ff">${Object.entries(d.freezeFrame).map(([k, v]) => {
          const p = pidById(k); return html`<div><dt>${p ? c.tr(p.name) : k}</dt><dd>${typeof v === "number" ? fmt(v, 2) : v} ${p?.unit ?? ""}</dd></div>`;
        })}</dl></details>` : ""}
        <details class="where" ${c.openFault === d.code ? "open" : ""}><summary data-act="openFault:${d.code}">${c.l("Fehlerort und Lösung", "Location and fix")}</summary>${faultDetail(c, d, e)}</details>
      </article>`)}</section>`)}` : html`<div class="empty-big">${icon("check", "i xl")}<p>${c.l("Kein Fehler gespeichert", "No faults stored")}</p></div>`;
  }

  return html`
  <div class="page-h"><h1>${c.t("nav_diag")}</h1>
    <div class="page-a">
      ${c.ecus.length && c.diagTab !== "live" ? html`<button class="linkbtn danger" data-act="askClear">${icon("trash")}${c.t("clear")}</button><button class="btn" data-act="scan" ${c.scanProgress ? "disabled" : ""}>${icon("scan")}${c.t("rescan")}</button><button class="btn primary" data-act="analyze">${icon("spark")}${c.t("analyze")}</button>` : ""}
      ${c.diagTab === "live" && connected ? html`<button class="btn primary" data-act="toggleLive">${icon(c.liveOn ? "pause" : "play")}${c.liveOn ? c.t("pause") : c.t("record")}</button>` : ""}
    </div>
  </div>
  <div class="tabs">${tabs}</div>
  ${body}`;
}

export const ALL_PIDS = PIDS;
