import type { Controller } from "../controller";
import type { FunctionCategory } from "../../core/types";
import { html } from "../html";
import { icon } from "../icons";
import { l, type L } from "../../core/lang";
import { FUNCTIONS } from "../../data/functions";
import { ROLE_NAME } from "../../safety/guard";

const CATS: [FunctionCategory, string][] = [["service", "catService"], ["injection", "catInjection"], ["adaption", "catAdaption"], ["coding", "catCoding"], ["programming", "catProgramming"]];

export function serviceView(c: Controller) {
  return html`
  <div class="page-h"><h1>${c.t("nav_service")}</h1><div class="page-a"><span class="muted">${c.t("role")}: ${c.tr(ROLE_NAME[c.db.settings.role])}</span></div></div>
  ${CATS.map(([cat, key]) => {
    const fns = FUNCTIONS.filter(f => f.category === cat);
    return html`<section class="fn-g"><h2>${c.t(key as any)}</h2><ul class="fns">${fns.map(f => {
      const av = c.availabilityOf(f);
      return html`<li><button class="fn ${av.available ? "" : "locked"}" data-act="run:${f.id}">
        <span class="fn-m"><b>${c.tr(f.name)}${f.safetyCritical ? html` <i class="crit" title="${c.t("safetyCritical")}">${icon("shield")}</i>` : ""}</b>
        <small>${av.available ? c.tr(f.summary) : av.reasons.map(r => c.tr(r)).join(" · ")}</small></span>
        ${av.available ? icon("arrow") : icon("lock")}
      </button></li>`;
    })}</ul></section>`;
  })}`;
}

/** Codierwort als Bitraster. Bedeutungen kommen in Produktion aus dem Datenpaket (ODX). */
const DEMO_LABELS: Record<string, L> = {
  "0.1": l("Komfortblinken", "Comfort indicators"),
  "0.3": l("Tagfahrlicht", "Daytime running lights"),
  "0.5": l("Coming Home", "Coming home"),
  "1.2": l("Leaving Home", "Leaving home"),
  "1.3": l("Spiegel anklappen", "Fold mirrors"),
  "1.4": l("Fenster per Funk", "Windows by remote"),
  "4.1": l("Gurtwarnung", "Seat belt warning"),
  "4.7": l("Start-Stopp-Speicher", "Start-stop memory"),
  "6.4": l("Nebelscheinwerfer Abbiegelicht", "Fog lights as cornering lights"),
  "7.1": l("Hupe bei Verriegeln", "Horn on locking"),
};

export function codingView(c: Controller) {
  const list = c.codingEcus();
  const cd = c.coding;
  const can = c.canCode();
  const changed = cd ? cd.bytes.some((b, i) => b !== cd.original[i]) : false;
  return html`
  <div class="page-h"><h1>${c.t("nav_coding")}</h1></div>
  ${!list.length ? html`<p class="empty">${c.t("noScan")}</p>` : html`
  <div class="chips">${list.map(e => html`<button class="chip ${cd?.ecuId === e.id ? "on" : ""}" data-act="readCoding:${e.id}">${e.name.split(" · ")[0]}</button>`)}</div>`}
  ${!can && c.adapter ? html`<p class="note">${icon("lock")}${c.l("Schreiben gesperrt: Adapter ohne UDS-Schreibzugriff oder Rolle unter Techniker. Lesen ist möglich.", "Writing locked: adapter lacks UDS write access or role below technician. Reading works.")}</p>` : ""}
  ${cd ? html`
  <section class="card">
    <div class="card-h"><h2>${c.t("codingWord")} · DID 0x${cd.did.toString(16).padStart(4, "0")}</h2><span class="mono">${cd.bytes.map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(" ")}</span></div>
    <div class="bits">${cd.bytes.map((b, bi) => html`<div class="byte"><span class="bl">${c.t("byte")} ${bi}</span>${[7, 6, 5, 4, 3, 2, 1, 0].map(bit => {
      const on = !!(b & (1 << bit));
      const was = !!(cd.original[bi] & (1 << bit));
      const lbl = c.isDemo ? DEMO_LABELS[`${bi}.${bit}`] : undefined;
      return html`<button class="bit ${on ? "on" : ""} ${on !== was ? "chg" : ""}" data-act="bit:${bi}.${bit}" title="${lbl ? c.tr(lbl) : `Byte ${bi} Bit ${bit}`}" aria-pressed="${on}">${bit}</button>`;
    })}</div>`)}</div>
    ${c.isDemo ? html`<ul class="bit-legend">${Object.entries(DEMO_LABELS).map(([k, v]) => {
      const [bi, bit] = k.split(".").map(Number);
      return html`<li class="${cd.bytes[bi] & (1 << bit) ? "on" : ""}"><span class="mono">${bi}.${bit}</span>${c.tr(v)}</li>`;
    })}</ul><p class="muted small">${c.l("Bit-Bedeutungen: Demo-Datenpaket", "Bit meanings: demo data package")}</p>` : html`<p class="muted small">${c.l("Bit-Bedeutungen erscheinen, sobald ein Datenpaket für dieses Steuergerät lizenziert ist.", "Bit meanings appear once a data package for this unit is licensed.")}</p>`}
    <div class="actions">
      <button class="btn" data-act="readCoding:${cd.ecuId}">${c.t("readCoding")}</button>
      <button class="btn primary" data-act="writeCoding" ${can && changed ? "" : "disabled"}>${icon("check")}${c.t("writeCoding")}</button>
    </div>
  </section>` : ""}`;
}
