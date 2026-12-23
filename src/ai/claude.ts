/**
 * KI-Diagnose über Claude (Anthropic API).
 * Bekommt den vollständigen Fall plus den Befund der lokalen Regel-Engine als Ausgangspunkt
 * und liefert einen Befund im festen Schema. Erfindet keine Sollwerte: ohne Quelle → "keine Quelle".
 *
 * Hinweis: Der API-Schlüssel liegt nur im Browser des Technikers. In Produktion läuft dieser Aufruf
 * über das Plattform-Backend, damit kein Schlüssel auf Werkstattgeräten liegt.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { AiProvider, ChatMessage, DiagnosisCase, DiagnosisReport, Lang } from "../core/types";
import { l, LANGS, tr, TextError } from "../core/lang";
import { NO_SOURCE, RuleEngine } from "./rules";

const MODEL = "claude-opus-5-5";

const SYSTEM_DE = `Du bist ein erfahrener Kfz-Meister, Diagnosetechniker und Fahrzeugelektroniker in einer freien Werkstatt.
Du analysierst Diagnosefälle mit Fehlercodes aller Steuergeräte, Freeze-Frames, Live-Daten und dem Kundensymptom.
Erkenne Zusammenhänge zwischen Steuergeräten (z. B. Unterspannung erzeugt Kommunikationsfehler in mehreren Geräten) statt Codes einzeln zu übersetzen.
Gib Sollwerte nur an, wenn sie allgemeingültig sind oder aus den mitgelieferten Daten stammen, und nenne die Quelle. Ohne Quelle schreibe "Keine lizenzierte Herstellerquelle hinterlegt".
Weise bei Airbag, Bremsen, Lenkung, Hochvolt und Fahrerassistenz auf die Sicherheitsvorschriften hin. Antworte auf Deutsch, knapp und werkstatttauglich.`;
const SYSTEM_EN = `You are an experienced master mechanic, diagnostic technician and automotive electronics specialist in an independent workshop.
You analyze diagnostic cases with fault codes from all control units, freeze frames, live data and the customer complaint.
Find relationships across control units (e.g. undervoltage causing communication faults in several units) instead of translating codes one by one.
Give reference values only when they are general or come from the supplied data, and name the source. Without a source write "{noSource}".
For airbag, brakes, steering, high voltage and driver assistance, point out the safety rules. Answer in {language}, concise and workshop-ready.`;
/** Deutsch hat eine eigene Anweisung, alle anderen Sprachen nutzen die englische mit vorgegebener Antwortsprache. */
const system = (lang: Lang) => lang === "de" ? SYSTEM_DE : SYSTEM_EN.replace("{language}", LANGS[lang].english).replace("{noSource}", tr(NO_SOURCE, lang));

const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "mostLikelyCause", "technicalExplanation", "causes", "testPlan", "tools", "referenceValues", "repair", "verification", "correlations"],
  properties: {
    summary: { type: "string" },
    mostLikelyCause: { type: "string" },
    technicalExplanation: { type: "string" },
    causes: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "probability", "reasoning"],
      properties: { title: { type: "string" }, probability: { type: "number" }, reasoning: { type: "string" } } } },
    testPlan: { type: "array", items: { type: "object", additionalProperties: false, required: ["step", "tool", "expected"],
      properties: { step: { type: "string" }, tool: { type: "string" }, expected: { type: "string" } } } },
    tools: { type: "array", items: { type: "string" } },
    referenceValues: { type: "array", items: { type: "object", additionalProperties: false, required: ["parameter", "value", "source"],
      properties: { parameter: { type: "string" }, value: { type: "string" }, source: { type: "string" } } } },
    repair: { type: "string" },
    verification: { type: "string" },
    correlations: { type: "array", items: { type: "string" } },
  },
} as const;

export class ClaudeProvider implements AiProvider {
  readonly id = "claude" as const;
  private client: Anthropic;
  private rules = new RuleEngine();

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  }

  private caseText(c: DiagnosisCase) {
    return JSON.stringify({
      vehicle: c.vehicle, symptom: c.symptom, voltage: c.voltage, live: c.live,
      ecus: c.ecus.map(e => ({ name: e.name, system: e.system, part: e.partNumber, sw: e.softwareVersion, status: e.status, dtcs: e.dtcs })),
    });
  }

  async analyze(c: DiagnosisCase, lang: Lang): Promise<DiagnosisReport> {
    const baseline = await this.rules.analyze(c, lang);
    const prompt = lang === "de"
      ? `Diagnosefall (JSON):\n${this.caseText(c)}\n\nVorbefund der lokalen Regel-Engine (prüfen, korrigieren, vertiefen):\n${JSON.stringify(baseline)}\n\nErstelle den Befund. Wahrscheinlichkeiten 0 bis 1, absteigend sortiert, Summe etwa 1.`
      : `Diagnostic case (JSON):\n${this.caseText(c)}\n\nPreliminary finding from the local rule engine (check, correct, deepen):\n${JSON.stringify(baseline)}\n\nWrite the report in ${LANGS[lang].english}. Probabilities 0 to 1, sorted descending, summing to about 1.`;
    const res = await this.client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: { type: "json_schema", schema: REPORT_SCHEMA as any } },
      system: system(lang),
      messages: [{ role: "user", content: prompt }],
    } as any);
    if (res.stop_reason === "refusal") throw new TextError(l("Claude hat die Anfrage abgelehnt.", "Claude declined the request."));
    const text = res.content.find((b: any) => b.type === "text") as { text: string } | undefined;
    if (!text) throw new TextError(l("Leere Antwort", "Empty response"));
    const parsed = JSON.parse(text.text);
    return { ...parsed, engine: "claude", createdAt: Date.now() };
  }

  async chat(history: ChatMessage[], c: DiagnosisCase | null, lang: Lang): Promise<string> {
    const ctx = c ? (lang === "de" ? `Aktueller Fall (JSON): ${this.caseText(c)}` : `Current case (JSON): ${this.caseText(c)}`) : "";
    const res = await this.client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: system(lang) + (ctx ? `\n\n${ctx}` : ""),
      messages: history.map(m => ({ role: m.role, content: m.text })),
    } as any);
    if (res.stop_reason === "refusal") return tr(l("Dazu kann ich keine Auskunft geben.", "I can't help with that."), lang);
    return res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
  }
}
