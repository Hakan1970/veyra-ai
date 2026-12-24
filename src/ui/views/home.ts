import type { Controller } from "../controller";
import { html, fmt, when, raw } from "../html";
import { carSvg } from "./car";
import { icon } from "../icons";
import { vehicleTitle } from "./shell";
import { LANGS, type Lang } from "../../core/lang";
import { MAKES } from "../../data/vehicles";

/** Bordspannung: Zustand für Farbe und Text. */
export function voltState(v: number | undefined): { cls: string; key: "vNone" | "vCrit" | "vLow" | "vRest" | "vCharge" | "vHigh" } {
  if (v === undefined) return { cls: "", key: "vNone" };
  if (v < 11.8) return { cls: "bad", key: "vCrit" };
  if (v < 12.4) return { cls: "warn", key: "vLow" };
  if (v < 13.0) return { cls: "good", key: "vRest" };
  if (v <= 14.8) return { cls: "good", key: "vCharge" };
  return { cls: "bad", key: "vHigh" };
}
/** Anteil des 270°-Bogens (Skala 10–16 V) in pathLength-Einheiten 0–75. */
export const voltArc = (v: number | undefined) => v === undefined ? 0 : Math.max(0, Math.min(1, (v - 10) / 6)) * 75;

/** Bordspannung als Ringinstrument 10–16 V – das zentrale Instrument der Übersicht. */
export function voltGauge(c: Controller) {
  const v = c.voltage;
  const st = voltState(v);
  const seg = (a: number, b: number, cls: string) => {
    const s0 = ((a - 10) / 6) * 75, l = ((b - a) / 6) * 75;
    return `<circle class="gz ${cls}" cx="110" cy="110" r="101" pathLength="100" stroke-dasharray="${l - 0.4} 100" stroke-dashoffset="${-s0}"/>`;
  };
  const ticks = [10, 11, 12, 13, 14, 15, 16].map(t => {
    const a = ((135 + ((t - 10) / 6) * 270) * Math.PI) / 180;
    return `<text x="${110 + Math.cos(a) * 120}" y="${110 + Math.sin(a) * 120 + 4}">${t}</text>`;
  }).join("");
  return html`<div class="gauge ${st.cls}" aria-label="${c.t("voltage")}">
    <svg viewBox="-16 -16 252 252">
      <defs><linearGradient id="ga" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff8a3d"/><stop offset="1" stop-color="#ff3d00"/></linearGradient></defs>
      <g transform="rotate(135 110 110)">
        ${raw(seg(10, 11.8, "bad") + seg(11.8, 12.4, "warn") + seg(12.4, 14.8, "good") + seg(14.8, 16, "bad"))}
        <circle class="gt" cx="110" cy="110" r="88" pathLength="100" stroke-dasharray="75 100"/>
        <circle id="volt-arc" class="gv" cx="110" cy="110" r="88" pathLength="100" stroke-dasharray="${voltArc(v)} 100"/>
      </g>
      <g class="gl">${raw(ticks)}</g>
    </svg>
    <div class="gauge-c">
      ${icon("bolt")}
      <b id="volt-big">${v === undefined ? "–" : fmt(v, 2)}</b>
      <small>Volt</small>
    </div>
    <p class="gauge-s"><span>${c.t("voltage")}</span><b id="volt-state" class="${st.cls}">${c.t(st.key)}</b></p>
  </div>`;
}

function shortTime(t: number, lang: Lang) {
  const d = new Date(t), loc = LANGS[lang].locale;
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(loc, { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function stat(ic: string, label: string, value: string, cls: string, href: string, unit = "") {
  return html`<a class="stat" href="${href}"><span class="stat-i ${cls}">${icon(ic)}</span><span class="stat-l">${label}</span><b class="stat-v ${cls}">${value}${unit ? html`<small>${unit}</small>` : ""}</b></a>`;
}

export function home(c: Controller) {
  const v = c.vehicle;
  const connected = c.adapterState === "connected";
  const step = !connected ? { text: c.t("stepConnect"), act: "openConnect", btn: c.t("connect"), ic: "plug" }
    : c.reconnecting ? { text: c.t("reconnecting"), act: "", btn: "", ic: "bt" }
    : c.link === "searching" ? { text: c.t("searchingVehicle"), act: "", btn: "", ic: "scan" }
    : c.link === "none" ? { text: c.t("vehicleSilent"), act: "searchVehicle", btn: c.t("searchAgain"), ic: "scan" }
    : !v && c.vinBusy ? { text: c.t("readingVin"), act: "", btn: "", ic: "car" }
    : !v ? { text: c.t("stepVehicle"), act: "go:vehicle", btn: c.t("identify"), ic: "car" }
    : c.scanProgress ? { text: `${c.t("scanning")} ${c.scanProgress.name}`, act: "", btn: "", ic: "scan" }
    : !c.ecus.length ? { text: c.t("stepScan"), act: "scan", btn: c.t("startScan"), ic: "scan" }
    : !c.report ? { text: c.t("stepAnalyze"), act: "analyze", btn: c.t("analyze"), ic: "spark" }
    : { text: c.report.mostLikelyCause, act: "go:ai", btn: c.t("openReport"), ic: "doc" };
  const sessions = c.db.sessions.slice(0, 5);
  const customer = v?.customerId ? c.db.customers.find(x => x.id === v.customerId) : undefined;

  return html`
  <section class="hero">
    <div class="hero-l">
      <div class="hero-t">
        <p class="eyebrow">${v ? [v.year, v.engine, v.engineCode].filter(Boolean).join(" · ") : c.t("chooseVehicle")}</p>
        <h1>${vehicleTitle(c)}</h1>
        ${v ? html`<p class="meta">${v.vin ? html`<span class="mono">${v.vin}</span>` : ""}${customer ? html`<span>${customer.name}</span>` : ""}</p>` : ""}
      </div>
      <div class="car-wrap">${raw(carSvg)}</div>
      <div class="next">
        <div><p class="label">${c.t("nextStep")}</p><p class="next-t">${step.text}</p></div>
        ${connected && (c.reconnecting || c.link === "searching" || (!v && c.vinBusy)) ? html`<div class="bar indet"><i></i></div>` : ""}
        ${c.scanProgress ? html`<div class="bar"><i style="width:${(c.scanProgress.n / Math.max(1, c.scanProgress.total)) * 100}%"></i></div>` : ""}
        <div class="next-a">
          ${c.report ? html`<button class="btn ghost" data-act="scan">${icon("scan")}${c.t("rescan")}</button>` : ""}
          ${step.act ? html`<button class="btn primary big" data-act="${step.act}">${icon(step.ic)}${step.btn}</button>` : ""}
        </div>
      </div>
    </div>
    <div class="card gauge-card">${voltGauge(c)}</div>
  </section>

  <section class="stats">
    ${stat("alert", c.t("faults"), c.ecus.length ? String(c.faultCount) : "–", c.faultCount ? "bad" : c.ecus.length ? "good" : "", "#diag")}
    ${stat("scan", c.t("ecus"), c.ecus.length ? String(c.ecus.length) : "–", "", "#diag")}
    ${stat("car", c.t("mileage"), v?.mileageKm ? fmt(v.mileageKm, 0) : "–", "", "#vehicle", v?.mileageKm ? "km" : "")}
    ${stat("clock", c.t("lastScan"), sessions[0] ? shortTime(sessions[0].t, c.lang) : "–", "", "#history")}
  </section>

  <section class="grid2">
    <div class="card">
      <div class="card-h"><h2>${c.t("ecus")}</h2>${c.ecus.length ? html`<a href="#diag" class="link">${c.ecus.length} · ${c.faultCount} ${c.t("faults")}</a>` : ""}</div>
      ${c.ecus.length ? html`<ul class="ecu-mini">${c.ecus.map(e => html`<li><i class="dot ${e.status}"></i><span>${e.name.split(" · ")[0]}</span>${e.dtcs.length ? html`<b>${e.dtcs.length}</b>` : ""}</li>`)}</ul>`
        : html`<p class="empty">${connected ? c.t("stepScan") : c.t("stepConnect")}</p>`}
    </div>
    <div class="card">
      <div class="card-h"><h2>${c.t("recent")}</h2><a href="#history" class="link">${c.t("history")}</a></div>
      ${sessions.length ? html`<ul class="list">${sessions.map(s => {
        const veh = c.db.vehicles.find(x => x.id === s.vehicleId);
        const n = s.ecus.reduce((a, e) => a + e.dtcs.length, 0);
        return html`<li><button class="row" data-act="report:${s.id}"><span><b>${veh ? `${MAKES.find(m => m.id === veh.make)?.name ?? ""} ${veh.model}` : "–"}</b><small>${when(s.t, c.lang)}${s.demo ? " · Demo" : ""}</small></span><span class="badge ${n ? "bad" : "good"}">${n} ${c.t("faults")}</span></button></li>`;
      })}</ul>` : html`<p class="empty">${c.t("none")}</p>`}
    </div>
  </section>`;
}
