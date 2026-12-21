import type { Controller } from "../controller";
import type { Session } from "../../core/types";
import { html, when, fmt } from "../html";
import { icon } from "../icons";
import { MAKES } from "../../data/vehicles";
import { ROLE_NAME } from "../../safety/guard";

const vname = (c: Controller, id?: string) => {
  const v = c.db.vehicles.find(x => x.id === id);
  return v ? `${MAKES.find(m => m.id === v.make)?.name ?? v.make} ${v.model}${v.plate ? " · " + v.plate : ""}` : "–";
};

export function historyView(c: Controller) {
  const tab = c.historyTab;
  let body;
  if (tab === "sessions") {
    body = c.db.sessions.length ? html`<ul class="list">${c.db.sessions.map(s => {
      const n = s.ecus.reduce((a, e) => a + e.dtcs.length, 0);
      return html`<li><button class="row" data-act="report:${s.id}"><span><b>${vname(c, s.vehicleId)}</b><small>${when(s.t, c.lang)}${s.demo ? " · Demo" : ""}${s.report ? " · " + s.report.mostLikelyCause : ""}</small></span><span class="badge ${n ? "bad" : "good"}">${n} ${c.t("faults")}</span></button></li>`;
    })}</ul>` : html`<p class="empty">${c.t("none")}</p>`;
  } else if (tab === "audit") {
    body = c.db.audit.length ? html`<div class="scroll"><table class="tbl stack"><thead><tr><th>${c.lang === "de" ? "Zeit" : "Time"}</th><th>${c.t("user")}</th><th>${c.lang === "de" ? "Fahrzeug" : "Vehicle"}</th><th>${c.lang === "de" ? "Aktion" : "Action"}</th><th>${c.lang === "de" ? "Vorher → Nachher" : "Before → after"}</th><th>${c.lang === "de" ? "Ergebnis" : "Result"}</th></tr></thead><tbody>
      ${c.db.audit.map(a => html`<tr><td>${when(a.t, c.lang)}</td><td>${a.user} (${ROLE_NAME[a.role][c.lang]})</td><td>${vname(c, a.vehicleId)}</td><td>${a.action}</td><td class="mono small">${a.before || "–"} → ${a.after || "–"}</td><td><span class="badge ${a.result === "ok" ? "good" : a.result === "aborted" ? "muted" : "bad"}">${a.result}</span></td></tr>`)}
    </tbody></table></div>` : html`<p class="empty">${c.t("none")}</p>`;
  } else {
    body = html`<ul class="list">${c.db.vehicles.map(v => {
      const cu = c.db.customers.find(x => x.id === v.customerId);
      const n = c.db.sessions.filter(s => s.vehicleId === v.id).length;
      return html`<li><button class="row" data-act="selectVehicle:${v.id}"><span><b>${vname(c, v.id)}</b><small>${[cu?.name, cu?.phone, v.vin, v.mileageKm ? fmt(v.mileageKm, 0) + " km" : ""].filter(Boolean).join(" · ")}</small></span><span class="badge muted">${n} ${c.t("sessions")}</span></button></li>`;
    })}</ul>`;
  }
  return html`
  <div class="page-h"><h1>${c.t("history")}</h1></div>
  <div class="tabs">${(["sessions", "audit", "vehicles"] as const).map(t => html`<button class="${tab === t ? "on" : ""}" data-act="historyTab:${t}">${c.t(t === "sessions" ? "sessions" : t === "audit" ? "audit" : "vehicles")}</button>`)}</div>
  ${body}`;
}

/** Textfassung des Diagnoseberichts (für Kopieren und Druck). */
export function reportText(c: Controller, s: Session) {
  const de = c.lang === "de";
  const lines = [
    `${de ? "Diagnosebericht" : "Diagnostic report"} · ${when(s.t, c.lang)}${s.demo ? " · DEMO" : ""}`,
    vname(c, s.vehicleId),
    c.db.vehicles.find(v => v.id === s.vehicleId)?.vin ?? "",
    "",
    ...s.ecus.map(e => `${e.name}: ${e.dtcs.length ? e.dtcs.map(d => `${d.code} (${d.status}) ${d.description ?? ""}`).join("; ") : "OK"}`),
  ];
  if (s.report) lines.push("", `${c.t("report_cause")}: ${s.report.mostLikelyCause}`, s.report.summary, "", `${c.t("report_repair")}: ${s.report.repair}`, `${c.t("report_verify")}: ${s.report.verification}`);
  return lines.join("\n");
}

export function reportSheet(c: Controller, s: Session) {
  const v = c.db.vehicles.find(x => x.id === s.vehicleId);
  const cu = v?.customerId ? c.db.customers.find(x => x.id === v.customerId) : undefined;
  return html`<article class="sheet" id="print">
    <header><div><p class="label">${c.lang === "de" ? "Diagnosebericht" : "Diagnostic report"}${s.demo ? " · Demo" : ""}</p><h2>${vname(c, s.vehicleId)}</h2></div><p class="muted">${when(s.t, c.lang)}</p></header>
    <dl class="kv"><div><dt>${c.t("vin")}</dt><dd class="mono">${v?.vin ?? "–"}</dd></div><div><dt>${c.t("mileage")}</dt><dd>${v?.mileageKm ? fmt(v.mileageKm, 0) + " km" : "–"}</dd></div><div><dt>${c.t("customer")}</dt><dd>${cu?.name ?? "–"}</dd></div><div><dt>${c.t("engine")}</dt><dd>${v?.engine ?? "–"}</dd></div></dl>
    <h3>${c.t("ecus")}</h3>
    <table class="tbl"><tbody>${s.ecus.map(e => html`<tr><td>${e.name}</td><td>${e.dtcs.length ? e.dtcs.map(d => html`<div><b class="mono">${d.code}</b> ${d.description ?? ""} <span class="muted">(${c.t(("status_" + d.status) as any)})</span></div>`) : c.t("ok")}</td></tr>`)}</tbody></table>
    ${s.report ? html`<h3>${c.t("report_cause")}</h3><p><b>${s.report.mostLikelyCause}</b></p><p>${s.report.summary}</p>
      <h3>${c.t("report_repair")}</h3><p>${s.report.repair}</p><h3>${c.t("report_verify")}</h3><p>${s.report.verification}</p>` : ""}
    <footer class="actions no-print"><button class="btn" data-act="copyReport:${s.id}">${icon("doc")}${c.t("copy")}</button><button class="btn primary" data-act="print">${icon("doc")}${c.t("printPdf")}</button></footer>
  </article>`;
}
