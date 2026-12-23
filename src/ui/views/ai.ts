import type { Controller } from "../controller";
import { html } from "../html";
import { icon } from "../icons";
import { LANGS } from "../../core/lang";
import { faultOverview } from "./faultview";

export function aiView(c: Controller) {
  const r = c.report;
  const T = c.t;
  return html`
  <div class="page-h"><h1>${T("nav_ai")}</h1>
    <div class="page-a"><span class="muted">${T("aiEngine")}: ${c.db.settings.ai === "claude" && c.db.settings.apiKey ? T("aiClaude") : T("aiRules")}</span></div>
  </div>
  <form class="card symptom" data-form="analyze">
    <label class="field grow"><span>${T("symptom")}</span><input id="symptom" name="symptom" value="${c.symptom}" placeholder="${T("symptomPh")}"></label>
    <button class="btn primary" type="submit" ${c.aiBusy || !c.ecus.length ? "disabled" : ""}>${icon("spark")}${c.aiBusy ? "…" : T("analyze")}</button>
  </form>
  ${!c.ecus.length ? html`<p class="empty">${T("noScan")}</p>` : ""}
  ${c.aiNote ? html`<p class="note warn">${icon("alert")}${c.aiNote}</p>` : ""}
  ${c.aiBusy ? html`<div class="card loading"><div class="bar indet"><i></i></div><p>${c.l("Steuergeräte, Fehlercodes und Messwerte werden zusammen ausgewertet …", "Evaluating control units, fault codes and live data together …")}</p></div>` : ""}
  ${r && !c.aiBusy ? html`
  <article class="report">
    <section class="rep-top">
      <p class="label">${T("report_cause")}</p>
      <h2>${r.mostLikelyCause}</h2>
      <p class="lead">${r.summary}</p>
    </section>
    ${faultOverview(c)}
    <section class="rep-causes">
      <h3>${T("report_causes")}</h3>
      ${r.causes.map((x, i) => html`<div class="cause ${i === 0 ? "first" : ""}"><div class="cause-h"><b>${x.title}</b><span>${Math.round(x.probability * 100)} %</span></div><div class="bar"><i style="width:${Math.round(x.probability * 100)}%"></i></div><p>${x.reasoning}</p></div>`)}
    </section>
    ${r.correlations.length ? html`<section><h3>${T("report_corr")}</h3><ul class="bul">${r.correlations.map(x => html`<li>${x}</li>`)}</ul></section>` : ""}
    <section><h3>${T("report_expl")}</h3><p>${r.technicalExplanation}</p></section>
    <section><h3>${T("report_tests")}</h3><ol class="steps">${r.testPlan.map(s => html`<li><b>${s.step}</b>${s.tool || s.expected ? html`<small>${[s.tool, s.expected && "→ " + s.expected].filter(Boolean).join(" ")}</small>` : ""}</li>`)}</ol></section>
    <div class="grid2">
      <section><h3>${T("report_tools")}</h3><ul class="bul">${r.tools.map(x => html`<li>${x}</li>`)}</ul></section>
      <section><h3>${T("report_refs")}</h3><table class="refs"><tbody>${r.referenceValues.map(v => html`<tr><td>${v.parameter}</td><td class="mono">${v.value}</td><td class="muted">${v.source}</td></tr>`)}</tbody></table></section>
    </div>
    <section class="rep-fix"><h3>${T("report_repair")}</h3><p>${r.repair}</p><h3>${T("report_verify")}</h3><p>${r.verification}</p></section>
    <p class="muted small">${r.engine === "claude" ? "Claude" : T("aiRules")} · ${new Date(r.createdAt).toLocaleString(LANGS[c.lang].locale)}</p>
  </article>` : ""}

  <section class="card chat">
    <div class="card-h"><h2>${T("chat")}</h2></div>
    <div class="msgs">${c.chat.map(m => html`<div class="msg ${m.role}">${m.text}</div>`)}${c.chatBusy ? html`<div class="msg assistant">…</div>` : ""}</div>
    <form class="chat-f" data-form="chat"><input id="chatq" name="q" placeholder="${T("chatPh")}" autocomplete="off"><button class="btn primary" type="submit" aria-label="${T("send")}">${icon("send")}</button></form>
  </section>`;
}
