import type { Controller } from "../controller";
import { html, fmt, raw } from "../html";
import { carSvg } from "./car";
import { icon } from "../icons";
import { reportSheet } from "./history";

export function modalView(c: Controller) {
  const m = c.modal;
  if (!m) return html``;
  let inner;
  if (m.kind === "connect") {
    const opt = (kind: string, ic: string, title: string, hint: string, ok: boolean) =>
      html`<button class="opt" data-act="connect:${kind}" ${ok && c.adapterState !== "connecting" ? "" : "disabled"}>${icon(ic, "i lg")}<span><b>${title}</b><small>${ok ? hint : c.t("notSupportedHere")}</small></span></button>`;
    inner = html`<h2>${c.t("connect")}</h2>
      <div class="opts">
        ${opt("ble", "bt", c.t("adapterBle"), c.t("adapterBleHint"), c.canBle())}
        ${opt("usb", "usb", c.t("adapterUsb"), c.t("adapterUsbHint"), c.canSerial())}
        ${opt("demo", "plug", c.t("adapterDemo"), c.t("adapterDemoHint"), true)}
      </div>
      ${c.sandboxed ? html`<p class="note">${icon("alert")}${c.t("sandboxHint")}</p>` : ""}
      ${c.adapterState === "connecting" ? html`<div class="bar indet"><i></i></div>` : ""}
      ${c.adapterState === "error" ? html`<p class="note bad">${icon("alert")}${c.adapterError}</p>` : ""}
      <div class="actions">${c.adapter ? html`<button class="btn" data-act="disconnect">${c.t("disconnect")}</button>` : ""}<button class="btn" data-act="closeModal">${c.t("cancel")}</button></div>`;
  } else if (m.kind === "confirm") {
    inner = html`<h2>${c.t("clear")}</h2><p>${m.text}</p><div class="actions"><button class="btn" data-act="closeModal">${c.t("cancel")}</button><button class="btn danger" data-act="confirmOk">${c.t("clear")}</button></div>`;
  } else if (m.kind === "report") {
    const s = c.db.sessions.find(x => x.id === m.sessionId);
    inner = s ? html`${reportSheet(c, s)}<div class="actions no-print"><button class="btn" data-act="closeModal">${c.t("cancel")}</button></div>` : html``;
  } else if (m.kind === "viewer") {
    inner = viewer(c, m);
  } else {
    const r = m.run;
    const f = r.fn;
    const av = c.availabilityOf(f);
    const L = c.lang;
    const stepIc = (s: string) => s === "done" ? icon("check") : s === "failed" ? icon("x") : s === "running" || s === "waiting" ? html`<i class="spin"></i>` : html`<i class="dot0"></i>`;
    inner = html`
      <p class="label">${c.t("runTitle")}${f.safetyCritical ? html` · <span class="crit-t">${icon("shield")}${c.t("safetyCritical")}</span>` : ""}</p>
      <h2>${f.name[L]}</h2>
      <p class="muted">${f.summary[L]}</p>
      <div class="run-meta"><span>${c.t("minVoltage")} ${fmt(f.minVoltage, 1)} V</span><span class="volt ${r.voltage !== undefined && r.voltage < f.minVoltage ? "bad" : "good"}">${icon("bolt")}${fmt(r.voltage ?? c.voltage, 2)} V</span>
        ${c.isDemo ? html`<label class="tog"><input type="checkbox" id="charger" data-act="charger" ${(c.adapter as any)?.charger ? "checked" : ""}>${c.t("charger")}</label>` : ""}</div>
      ${!av.available ? html`<div class="note bad">${icon("lock")}<ul>${av.reasons.map(x => html`<li>${x[L]}</li>`)}</ul></div>` : ""}
      ${f.inputs?.length && r.phase === "setup" ? html`<div class="inputs">${f.inputs.flatMap(inp => (inp.perCylinder ? [1, 2, 3, 4] : [0]).map(n => {
        const k = inp.perCylinder ? `${inp.id}${n}` : inp.id;
        return html`<label class="field"><span>${inp.label[L]}${inp.perCylinder ? ` · ${c.t("cylinder")} ${n}` : ""}</span><input id="in-${k}" data-runinput="${k}" value="${r.inputs[k] ?? ""}" class="mono" autocapitalize="characters"></label>`;
      }))}</div>` : ""}
      <ol class="run-steps">${f.steps.map((s, i) => html`<li class="${r.steps[i].state}">${stepIc(r.steps[i].state)}<span>${s.text[L]}${r.steps[i].note ? html`<small>${r.steps[i].note}</small>` : ""}${s.uds ? html`<code>${s.uds}</code>` : ""}</span></li>`)}</ol>
      ${r.confirmText ? html`<div class="note">${icon("alert")}<span>${r.confirmText}</span><button class="btn primary" data-act="runConfirm:1">${c.t("continue")}</button><button class="btn" data-act="runConfirm:0">${c.t("cancel")}</button></div>` : ""}
      ${f.safetyCritical && r.phase === "setup" ? html`<label class="tog ack"><input type="checkbox" id="ack" data-act="ack" ${r.ack ? "checked" : ""}>${c.t("confirmCritical")}</label>` : ""}
      ${r.phase === "done" ? html`<p class="note good">${icon("check")}${c.t("done")}</p>` : r.phase === "failed" ? html`<p class="note bad">${icon("x")}${c.t("failed")}</p>` : ""}
      <div class="actions">
        <button class="btn" data-act="closeModal" ${r.phase === "running" ? "disabled" : ""}>${r.phase === "setup" ? c.t("cancel") : c.t("done")}</button>
        ${r.phase === "setup" ? html`<button class="btn primary" data-act="startRun" ${av.available && r.ack ? "" : "disabled"}>${icon("play")}${c.t("run")}</button>` : ""}
      </div>`;
  }
  return html`<div class="scrim" data-act="scrim"><div class="dlg ${m.kind === "report" ? "wide" : m.kind === "viewer" ? "wide view3d" : ""}" role="dialog" aria-modal="true">${inner}</div></div>`;
}

function viewer(c: Controller, m: Extract<NonNullable<Controller["modal"]>, { kind: "viewer" }>) {
  const de = c.lang === "de";
  const p = m.photos[m.idx];
  const head = html`<div class="v-head"><div><p class="label">${de ? "3D-Ansicht · Echtfotos" : "3D view · real photos"}</p><h2>${m.title}</h2>${m.sub ? html`<p class="muted small">${m.sub}</p>` : ""}</div>
    <button class="icon-btn" data-act="closeModal" aria-label="${c.t("cancel")}">${icon("x")}</button></div>`;
  if (m.state !== "ok" || !p) {
    const msg = m.state === "loading" ? (de ? "Fotos werden von Wikimedia Commons geladen …" : "Loading photos from Wikimedia Commons …")
      : m.state === "none" ? (de ? "Für dieses Modell gibt es noch kein freies Foto. Die Skizze zeigt die Bauform." : "No free photo for this model yet.")
      : (de ? "Wikimedia Commons ist gerade nicht erreichbar (in der Vorschau gesperrt). Auf GitHub Pages oder direkt im Browser öffnen." : "Wikimedia Commons is not reachable right now (blocked in the preview). Open on GitHub Pages or directly in the browser.");
    return html`${head}<div class="v-stage empty">${m.state === "loading" ? html`<i class="spin"></i>` : raw(carSvg)}<p>${msg}</p></div>`;
  }
  return html`${head}
    <div class="v-stage" data-viewer>
      <div class="v-card"><img class="v-img" src="${p.src}" alt="${p.title}" draggable="false"><span class="v-shine"></span></div>
      <img class="v-refl" src="${p.src}" alt="" aria-hidden="true" draggable="false">
      <button class="v-nav prev" data-act="viewerStep:-1" aria-label="${de ? "Vorherige Ansicht" : "Previous view"}">${icon("arrow")}</button>
      <button class="v-nav next" data-act="viewerStep:1" aria-label="${de ? "Nächste Ansicht" : "Next view"}">${icon("arrow")}</button>
    </div>
    <div class="v-bar">
      <span class="muted small">${m.idx + 1} / ${m.photos.length} · ${de ? "Ziehen zum Drehen, Zeiger zum Neigen" : "Drag to rotate, move to tilt"}</span>
      <button class="btn ${m.spin ? "primary" : ""}" data-act="viewerSpin">${icon(m.spin ? "pause" : "play")}${de ? (m.spin ? "Stopp" : "Rundum-Ansicht") : (m.spin ? "Stop" : "Turntable")}</button>
    </div>
    <div class="v-thumbs">${m.photos.map((x, i) => html`<button class="${i === m.idx ? "on" : ""}" data-act="viewerGo:${i}" aria-label="${x.title}"><img src="${x.thumb}" alt="" loading="lazy" draggable="false"></button>`)}</div>
    <p class="credit">${de ? "Foto" : "Photo"}: ${p.artist} · ${p.licenseUrl ? html`<a href="${p.licenseUrl}" target="_blank" rel="noopener">${p.license}</a>` : p.license} · <a href="${p.page}" target="_blank" rel="noopener">Wikimedia Commons</a></p>`;
}
