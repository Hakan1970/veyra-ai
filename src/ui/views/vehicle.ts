import type { Controller } from "../controller";
import { html, fmt } from "../html";
import { icon } from "../icons";
import { MAKES, modelsForMake, periodRank } from "../../data/vehicles";
import { searchBrands } from "../../data/catalog/catalog";
import { commonsThumb, findCatalogModel, loadMedia, mediaFor, mediaReady } from "../../data/catalog/media";
import { carSvg } from "./car";
import { raw } from "../html";
import { decodeVin } from "../../data/vin";

export function vehicleView(c: Controller) {
  const d = c.vehicleDraft;
  const vinInfo = d.vin ? decodeVin(d.vin) : undefined;
  // Ohne Suche nur die gängigen Marken; mit Suche alle Marken der Fahrzeugdatenbank.
  const pool = c.makeQuery.trim() ? searchBrands(c.makeQuery).map(b => MAKES.find(m => m.id === b.id)!).filter(Boolean) : MAKES.filter(m => m.featured);
  const makes = pool.filter(m => c.makeFilter === "all" || m.region === c.makeFilter);
  if (d.make && !makes.some(m => m.id === d.make)) { const cur = MAKES.find(m => m.id === d.make); if (cur) makes.unshift(cur); }
  const models = d.make ? modelsForMake(d.make) : [];
  const model = models.find(m => m.name === d.model)?.def;
  const customer = d.customerId ? c.db.customers.find(x => x.id === d.customerId) : undefined;
  const make = MAKES.find(m => m.id === d.make);
  if (!mediaReady()) loadMedia().then(() => c.onChange());
  const strip = d.make ? modelStrip(d.make, models, c.modelQuery) : [];
  c.modelStrip = strip;
  const sel = d.model ? strip.find(m => m.name === d.model) ?? (d.make ? modelStrip(d.make, models, d.model).find(m => m.name === d.model) : undefined) : undefined;
  if (sel && !strip.includes(sel)) c.modelStrip = [...strip, sel];

  return html`
  <div class="page-h"><h1>${c.t("identify")}</h1></div>
  <form class="vform" data-form="vehicle" autocomplete="off">
    <section class="card">
      <div class="vin-row">
        <label class="field grow"><span>${c.t("vin")}</span><input id="vin" name="vin" value="${d.vin ?? ""}" maxlength="17" class="mono" data-input="vin" placeholder="WVWZZZ…"></label>
        <button type="button" class="btn" data-act="readVin" ${c.adapter ? "" : "disabled"}>${icon("scan")}${c.t("readVin")}</button>
      </div>
      ${!c.adapter ? html`<p class="hint">${c.lang === "de" ? "FIN eintippen oder erst den Adapter verbinden, dann liest Veyra sie aus dem Fahrzeug." : "Type the VIN, or connect the adapter first to read it from the car."}</p>` : ""}
      ${vinInfo ? html`<p class="hint ${vinInfo.valid ? "" : "bad"}">${vinInfo.valid
        ? html`${vinInfo.make ? MAKES.find(m => m.id === vinInfo.make)?.name : "?"} · ${vinInfo.year ?? "?"} · ${c.t("vinCheck")} ${vinInfo.checkDigitOk ? "✓" : "–"}`
        : c.t("vinInvalid")}</p>` : ""}
    </section>

    <section class="card">
      <div class="card-h"><h2>${c.t("make")}</h2>
        <div class="seg">${(["all", "eu", "asia"] as const).map(r => html`<button type="button" class="${c.makeFilter === r ? "on" : ""}" data-act="makeFilter:${r}">${c.t(r)}</button>`)}</div>
      </div>
      <label class="search">${icon("search")}<input id="makeq" value="${c.makeQuery}" data-input="makeq" placeholder="${c.lang === "de" ? `Alle ${MAKES.length} Marken durchsuchen` : `Search all ${MAKES.length} makes`}"></label>
      <div class="brands">${makes.slice(0, 48).map(m => html`<button type="button" class="brand-p ${d.make === m.id ? "on" : ""}" data-act="make:${m.id}">${m.name}${m.dataPackage ? html`<i title="${c.t("dataPackage")}"></i>` : ""}</button>`)}</div>
      <p class="legend"><i></i>${c.lang === "de" ? "Herstellerdiagnose verfügbar (Steuergeräte, Codierung). Alle anderen Marken: generisches OBD-II." : "Manufacturer diagnostics available. All other makes: generic OBD-II."}</p>
    </section>

    ${make ? html`<section class="card models">
      <div class="card-h"><h2>${c.lang === "de" ? `Modelle von ${make.name}` : `${make.name} models`}<span class="muted small"> · ${models.length}</span></h2>
        <label class="search sm">${icon("search")}<input id="modelq" value="${c.modelQuery}" data-input="modelq" placeholder="${c.lang === "de" ? "Modell suchen" : "Search model"}"></label></div>
      <div class="strip" role="list">${strip.length ? strip.map((m, i) => html`<button type="button" role="listitem" class="mcard ${d.model === m.name ? "on" : ""}" data-act="pickModel:${i}">
        <span class="mimg">${m.file ? html`<img class="mthumb anon-wait" src="${BLANK}" data-anon="${commonsThumb(m.file, 330)}" alt="" loading="lazy" draggable="false">` : raw(carSvg)}</span>
        <b>${m.name}</b><small>${m.years || (c.lang === "de" ? "Bauzeit unbekannt" : "Years unknown")}</small></button>`) : html`<p class="empty">${c.lang === "de" ? "Kein Modell gefunden. Unten frei eingeben." : "No model found. Enter it below."}</p>`}</div>
      <p class="legend">${c.lang === "de" ? "Antippen wählt das Modell. Fotos: Wikimedia Commons, Kennzeichen werden unkenntlich gemacht." : "Tap to select. Photos: Wikimedia Commons, number plates are blurred."}</p>
    </section>` : ""}

    ${sel ? html`<section class="card sel">
      <span class="mimg sel-photo">${sel.file ? html`<img class="mthumb anon-wait" src="${BLANK}" data-anon="${commonsThumb(sel.file, 330)}" alt="" draggable="false">` : raw(carSvg)}</span>
      <div><p class="label">${c.lang === "de" ? "Ausgewähltes Modell" : "Selected model"}</p><h2>${make?.name} ${sel.name}</h2><p class="muted small">${sel.years}</p></div>
    </section>` : ""}

    <section class="card fields">
      <label class="field"><span>${c.t("model")}${models.length ? ` (${models.length})` : ""}</span><input id="model" name="model" list="modelList" data-input="model" value="${d.model ?? ""}" placeholder="${c.t("freeModel")}" autocomplete="off">
        <datalist id="modelList">${models.map(m => html`<option value="${m.name}">${m.years}</option>`)}</datalist></label>
      ${model ? html`<label class="field"><span>${c.t("engine")}</span><select id="engine" name="engine">${model.engines.map(e => html`<option ${e.label === d.engine ? "selected" : ""}>${e.label}</option>`)}</select></label>`
        : html`<label class="field"><span>${c.t("engine")}</span><input id="engineFree" name="engineFree" value="${d.engine ?? ""}"></label>
               <label class="field"><span>${c.t("engineCode")}</span><input id="engineCode" name="engineCode" value="${d.engineCode ?? ""}"></label>
               <label class="field"><span>${c.lang === "de" ? "Kraftstoff" : "Fuel"}</span><select id="fuel" name="fuel">${(["petrol", "diesel", "hybrid", "ev"] as const).map(f => html`<option value="${f}" ${d.fuel === f ? "selected" : ""}>${FUEL[c.lang][f]}</option>`)}</select></label>`}
      <label class="field"><span>${c.t("year")}</span><input id="year" name="year" inputmode="numeric" value="${d.year ?? ""}"></label>
    </section>
    <details class="card more" ${d.mileageKm || d.plate || d.customerId ? "open" : ""}>
      <summary><b>${c.lang === "de" ? "Weitere Angaben" : "More details"}</b><span class="muted small">${c.lang === "de" ? "Kilometerstand, Kennzeichen, Kunde – optional" : "Mileage, plate, customer – optional"}</span></summary>
      <div class="fields">
      <label class="field"><span>${c.t("mileage")}</span><input id="mileage" name="mileage" inputmode="numeric" value="${d.mileageKm ?? ""}"></label>
      <label class="field"><span>${c.t("plate")}</span><input id="plate" name="plate" value="${d.plate ?? ""}"></label>
      <label class="field"><span>${c.t("customer")}</span><input id="customer" name="customer" list="customers" value="${customer?.name ?? ""}"><datalist id="customers">${c.db.customers.map(x => html`<option value="${x.name}">`)}</datalist></label>
      </div>
    </details>
    <div class="savebar">
      <span class="savebar-t">${make ? html`<b>${make.name} ${d.model ?? ""}</b><small>${[d.year, d.vin].filter(Boolean).join(" · ") || (c.lang === "de" ? "Modell wählen" : "Choose a model")}</small>` : html`<small>${c.lang === "de" ? "FIN eingeben oder Marke wählen" : "Enter VIN or choose a make"}</small>`}</span>
      <button class="btn primary" type="submit" ${make ? "" : "disabled"}>${icon("check")}${c.t("save")}</button>
    </div>
  </form>

  ${c.db.vehicles.length ? html`<section class="card"><div class="card-h"><h2>${c.t("vehicles")}</h2></div>
    <ul class="list">${c.db.vehicles.map(v => html`<li><button class="row ${v.id === c.vehicleId ? "sel" : ""}" data-act="selectVehicle:${v.id}">
      <span><b>${MAKES.find(m => m.id === v.make)?.name} ${v.model}</b><small>${[v.plate, v.vin, v.mileageKm ? fmt(v.mileageKm, 0) + " km" : ""].filter(Boolean).join(" · ")}</small></span>${icon("arrow")}</button></li>`)}</ul></section>` : ""}`;
}

/** Platzhalter: Das echte Foto erscheint erst, wenn die Kennzeichen geprüft sind. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const FUEL = { de: { petrol: "Benzin", diesel: "Diesel", hybrid: "Hybrid", ev: "Elektro" }, en: { petrol: "Petrol", diesel: "Diesel", hybrid: "Hybrid", ev: "Electric" } };

const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Modell-Leiste in der Reihenfolge von modelsForMake (2000–2016 zuerst, darin älteste zuerst); je Gruppe Modelle mit
 * Foto vor denen ohne. Die Fotos werden in derselben Reihenfolge geladen.
 */
function modelStrip(makeId: string, models: ReturnType<typeof modelsForMake>, q: string) {
  const f = fold(q.trim());
  const items = models.filter(m => !f || fold(m.name).includes(f) || fold(m.catalog?.altName ?? "").includes(f)).map(m => {
    const qid = m.catalog?.source.id === "wd" ? m.catalog.sourceRef : findCatalogModel(makeId, m.name)?.sourceRef;
    const md = mediaFor(qid);
    return { name: m.name, years: m.years, qid, file: md?.file || undefined, category: md?.category || undefined, rank: periodRank(m) };
  });
  items.sort((a, b) => a.rank - b.rank || +!!b.file - +!!a.file); // stabil: Jahresfolge bleibt erhalten
  // Alle Modelle, die im bevorzugten Zeitraum gebaut wurden, zeigen, dazu mindestens ein paar der übrigen.
  const preferred = items.filter(m => m.rank <= 1).length;
  return items.slice(0, Math.max(f ? 60 : 36, preferred + 12));
}
