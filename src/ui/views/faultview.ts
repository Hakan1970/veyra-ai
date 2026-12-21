import type { Controller } from "../controller";
import type { Dtc, EcuNode } from "../../core/types";
import { html, raw } from "../html";
import { lookupDtc } from "../../data/dtc";
import { faultGuide } from "../../data/faults";
import { groupOf } from "../../core/diagnostics";
import { faultSketch } from "./sketch";
import { vehicleTitle } from "./shell";

export function guideFor(c: Controller, d: Dtc, e?: EcuNode) {
  const info = lookupDtc(d.code, groupOf(c.vehicle));
  return faultGuide(d.code, info?.tags ?? [], e?.system);
}

/** Fehlerort in der Fahrzeugskizze plus Lösungsweg für einen Fehlercode. */
export function faultDetail(c: Controller, d: Dtc, e?: EcuNode) {
  const gd = guideFor(c, d, e);
  const sk = faultSketch(c.vehicle, [{ zones: gd.zones }], c.lang, d.code);
  return html`<div class="fault-d">
    <figure class="sk">${raw(sk.svg)}<figcaption>${vehicleTitle(c)}${c.vehicle?.engine ? ` · ${c.vehicle.engine}` : ""} · ${c.lang === "de" ? "schematisch, Lage je nach Modell verschieden" : "schematic, location varies by model"}</figcaption></figure>
    <div class="fix">
      <p class="label">${c.lang === "de" ? "Fehlerbereich" : "Fault area"}</p>
      <p class="fix-area">${gd.area[c.lang]}</p>
      <p class="label">${c.lang === "de" ? "Lösungsweg" : "How to fix"}</p>
      <ol class="steps">${gd.steps[c.lang].map(s => html`<li>${s}</li>`)}</ol>
    </div>
  </div>`;
}

/** Übersicht aller Fehler eines Scans in einer Skizze, nummeriert. */
export function faultOverview(c: Controller) {
  const list = c.ecus.flatMap(e => e.dtcs.map(d => ({ d, e })));
  if (!list.length) return html``;
  const marks = list.map(({ d, e }, i) => ({ zones: guideFor(c, d, e).zones.slice(0, 2), n: i + 1 }));
  const sk = faultSketch(c.vehicle, marks, c.lang, c.lang === "de" ? "Fehlerbild" : "Fault map");
  return html`<section class="fmap">
    <h3>${c.lang === "de" ? "Fehlerbild am Fahrzeug" : "Faults on the vehicle"}</h3>
    <figure class="sk">${raw(sk.svg)}</figure>
    <ol class="fmap-l">${list.map(({ d, e }, i) => html`<li><b class="n">${i + 1}</b><span><b class="mono">${d.code}</b> ${guideFor(c, d, e).area[c.lang]}<small>${e.name.split(" · ")[0]}</small></span></li>`)}</ol>
  </section>`;
}
