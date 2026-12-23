import type { Controller } from "../controller";
import { html, fmt } from "../html";
import { icon } from "../icons";
import { reportSheet } from "./history";

export function modalView(c: Controller) {
  const m = c.modal;
  if (!m) return html``;
  let inner;
  if (m.kind === "connect" && c.bleDevices) {
    inner = html`<h2>${c.t("bleTitle")}</h2>
      <p class="muted">${c.t("bleHint")}</p>
      <div class="opts ble-list">${c.bleDevices.map(d => html`<button class="opt" data-act="pickBle:${d.id}">${icon("bt", "i lg")}<span><b>${d.name}</b>${d.obd ? html`<small>${c.t("bleObd")}</small>` : ""}</span></button>`)}</div>
      <p class="muted" role="status">${c.t("bleSearching")}</p>
      <div class="bar indet"><i></i></div>
      <div class="actions"><button class="btn" data-act="closeModal">${c.t("cancel")}</button></div>`;
  } else if (m.kind === "connect" && c.j2534Devices) {
    inner = html`<h2>${c.t("j2534Title")}</h2>
      <div class="opts ble-list">${c.j2534Devices.map(d => html`<button class="opt" data-act="pickJ2534:${d.id}">${icon("usb", "i lg")}<span><b>${d.name}</b><small>${d.vendor}</small></span></button>`)}</div>
      <div class="actions"><button class="btn" data-act="closeModal">${c.t("cancel")}</button></div>`;
  } else if (m.kind === "connect") {
    const opt = (kind: string, ic: string, title: string, hint: string, ok: boolean, missing = c.t("notSupportedHere")) =>
      html`<button class="opt" data-act="connect:${kind}" ${ok && c.adapterState !== "connecting" ? "" : "disabled"}>${icon(ic, "i lg")}<span><b>${title}</b><small>${ok ? hint : missing}</small></span></button>`;
    inner = html`<h2>${c.t("connect")}</h2>
      <div class="opts">
        ${opt("ble", "bt", c.t("adapterBle"), c.t("adapterBleHint"), c.canBle())}
        ${opt("usb", "usb", c.t("adapterUsb"), c.t("adapterUsbHint"), c.canSerial())}
        ${opt("j2534", "usb", c.t("adapterJ2534"), c.t("adapterJ2534Hint"), c.canJ2534(), c.t("onlyWindowsApp"))}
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
  } else {
    const r = m.run;
    const f = r.fn;
    const av = c.availabilityOf(f);
    const L = c.lang;
    const stepIc = (s: string) => s === "done" ? icon("check") : s === "failed" ? icon("x") : s === "running" || s === "waiting" ? html`<i class="spin"></i>` : html`<i class="dot0"></i>`;
    inner = html`
      <p class="label">${c.t("runTitle")}${f.safetyCritical ? html` · <span class="crit-t">${icon("shield")}${c.t("safetyCritical")}</span>` : ""}</p>
      <h2>${c.tr(f.name)}</h2>
      <p class="muted">${c.tr(f.summary)}</p>
      <div class="run-meta"><span>${c.t("minVoltage")} ${fmt(f.minVoltage, 1)} V</span><span class="volt ${r.voltage !== undefined && r.voltage < f.minVoltage ? "bad" : "good"}">${icon("bolt")}${fmt(r.voltage ?? c.voltage, 2)} V</span>
        ${c.isDemo ? html`<label class="tog"><input type="checkbox" id="charger" data-act="charger" ${(c.adapter as any)?.charger ? "checked" : ""}>${c.t("charger")}</label>` : ""}</div>
      ${!av.available ? html`<div class="note bad">${icon("lock")}<ul>${av.reasons.map(x => html`<li>${c.tr(x)}</li>`)}</ul></div>` : ""}
      ${f.inputs?.length && r.phase === "setup" ? html`<div class="inputs">${f.inputs.flatMap(inp => (inp.perCylinder ? [1, 2, 3, 4] : [0]).map(n => {
        const k = inp.perCylinder ? `${inp.id}${n}` : inp.id;
        return html`<label class="field"><span>${c.tr(inp.label)}${inp.perCylinder ? ` · ${c.t("cylinder")} ${n}` : ""}</span><input id="in-${k}" data-runinput="${k}" value="${r.inputs[k] ?? ""}" class="mono" autocapitalize="characters"></label>`;
      }))}</div>` : ""}
      <ol class="run-steps">${f.steps.map((s, i) => html`<li class="${r.steps[i].state}">${stepIc(r.steps[i].state)}<span>${c.tr(s.text)}${r.steps[i].note ? html`<small>${r.steps[i].note}</small>` : ""}${s.uds ? html`<code>${s.uds}</code>` : ""}</span></li>`)}</ol>
      ${r.confirmText ? html`<div class="note">${icon("alert")}<span>${r.confirmText}</span><button class="btn primary" data-act="runConfirm:1">${c.t("continue")}</button><button class="btn" data-act="runConfirm:0">${c.t("cancel")}</button></div>` : ""}
      ${f.safetyCritical && r.phase === "setup" ? html`<label class="tog ack"><input type="checkbox" id="ack" data-act="ack" ${r.ack ? "checked" : ""}>${c.t("confirmCritical")}</label>` : ""}
      ${r.phase === "done" ? html`<p class="note good">${icon("check")}${c.t("done")}</p>` : r.phase === "failed" ? html`<p class="note bad">${icon("x")}${c.t("failed")}</p>` : ""}
      <div class="actions">
        <button class="btn" data-act="closeModal" ${r.phase === "running" ? "disabled" : ""}>${r.phase === "setup" ? c.t("cancel") : c.t("done")}</button>
        ${r.phase === "setup" ? html`<button class="btn primary" data-act="startRun" ${av.available && r.ack ? "" : "disabled"}>${icon("play")}${c.t("run")}</button>` : ""}
      </div>`;
  }
  return html`<div class="scrim" data-act="scrim"><div class="dlg ${m.kind === "report" ? "wide" : ""}" role="dialog" aria-modal="true">${inner}</div></div>`;
}

