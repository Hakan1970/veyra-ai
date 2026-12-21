/**
 * Lokale Diagnose-Engine (ohne Internet).
 * Verknüpft Fehlercodes über Steuergeräte hinweg anhand von Teilsystem-Tags und Messwerten
 * und erzeugt einen Befund im selben Schema wie der Claude-Provider.
 */
import type { AiProvider, Cause, DiagnosisCase, DiagnosisReport, Dtc, Lang, ReferenceValue, TestStep } from "../core/types";
import { lookupDtc } from "../data/dtc";
import { groupOf } from "../core/diagnostics";

const NO_SOURCE = { de: "Keine lizenzierte Herstellerquelle hinterlegt", en: "No licensed OEM source on file" };
const GENERAL = { de: "Allgemeiner Richtwert, nicht herstellerspezifisch", en: "General guide value, not OEM-specific" };

interface Finding {
  weight: number;
  cause: { de: string; en: string };
  why: { de: string; en: string };
  tests: { de: TestStep; en: TestStep }[];
  tools: { de: string; en: string }[];
  refs: { de: ReferenceValue; en: ReferenceValue }[];
  repair: { de: string; en: string };
  verify: { de: string; en: string };
  correlation?: { de: string; en: string };
}

const t = (de: string, en: string) => ({ de, en });
const step = (de: [string, string?, string?], en: [string, string?, string?]) => ({
  de: { step: de[0], tool: de[1], expected: de[2] }, en: { step: en[0], tool: en[1], expected: en[2] },
});
const ref = (p: [string, string], v: string, src: { de: string; en: string }) => ({
  de: { parameter: p[0], value: v, source: src.de }, en: { parameter: p[1], value: v, source: src.en },
});

export class RuleEngine implements AiProvider {
  readonly id = "rules" as const;

  async analyze(c: DiagnosisCase, lang: Lang): Promise<DiagnosisReport> {
    const group = groupOf(c.vehicle);
    const all: (Dtc & { ecuName: string; tags: string[] })[] = c.ecus.flatMap(e =>
      e.dtcs.map(d => ({ ...d, ecuName: e.name, tags: lookupDtc(d.code, group)?.tags ?? [] })));
    const has = (tag: string) => all.filter(d => d.tags.includes(tag));
    const diesel = c.vehicle.fuel === "diesel";
    const findings: Finding[] = [];

    // 1) Spannungsversorgung: mehrere Steuergeräte melden Unterspannung / Kommunikation
    const volt = [...new Map([...has("voltage"), ...has("communication")].map(d => [d.ecuId + d.code, d])).values()];
    const ecusWithVolt = new Set(volt.map(d => d.ecuId));
    const lowV = c.voltage !== undefined && c.voltage < 12.3 && !(c.live.rpm > 400);
    if (ecusWithVolt.size >= 2 || lowV) {
      findings.push({
        weight: 0.35 + Math.min(0.35, ecusWithVolt.size * 0.1) + (lowV ? 0.15 : 0),
        cause: t("Starterbatterie schwach oder Masseverbindung mangelhaft", "Weak starter battery or poor ground connection"),
        why: t(
          `${ecusWithVolt.size} Steuergeräte melden Unterspannung oder Kommunikationsstörungen (${volt.map(d => d.code).join(", ")}). Das deutet auf eine gemeinsame Ursache in der Spannungsversorgung, nicht auf ${ecusWithVolt.size} einzelne Defekte.`,
          `${ecusWithVolt.size} control units report undervoltage or communication faults (${volt.map(d => d.code).join(", ")}). This points to one shared supply cause, not ${ecusWithVolt.size} separate defects.`),
        tests: [
          step(["Ruhespannung nach mind. 2 h Standzeit messen", "Multimeter", "≥ 12,5 V"], ["Measure rest voltage after at least 2 h", "Multimeter", "≥ 12.5 V"]),
          step(["Batterietest mit Lasttester (CCA)", "Batterietester", "≥ 80 % Nenn-CCA"], ["Battery load test (CCA)", "Battery tester", "≥ 80 % rated CCA"]),
          step(["Ladespannung bei 2000 1/min messen", "Multimeter", "13,8–14,8 V"], ["Measure charging voltage at 2000 rpm", "Multimeter", "13.8–14.8 V"]),
          step(["Spannungsfall Masse Motor–Karosserie beim Start", "Multimeter", "< 0,3 V"], ["Voltage drop engine–body ground while cranking", "Multimeter", "< 0.3 V"]),
          step(["Ruhestrom messen nach Busruhe", "Stromzange", "< 50 mA"], ["Measure parasitic draw after bus sleep", "Clamp meter", "< 50 mA"]),
        ],
        tools: [t("Multimeter", "Multimeter"), t("Batterietester", "Battery tester"), t("Stromzange", "Clamp meter")],
        refs: [
          ref(["Ruhespannung voll geladen", "Rest voltage fully charged"], "12,6–12,8 V", GENERAL),
          ref(["Ladespannung", "Charging voltage"], "13,8–14,8 V", GENERAL),
          ref(["Ruhestrom", "Parasitic draw"], "< 50 mA", GENERAL),
        ],
        repair: t("Batterie laden bzw. ersetzen, Massepunkte reinigen; neue Batterie im Energiemanagement anlernen.", "Charge or replace the battery, clean ground points; register a new battery with energy management."),
        verify: t("Fehlerspeicher löschen, Fahrzeug 24 h ruhen lassen, erneut scannen: keine Unterspannungseinträge.", "Clear faults, let the vehicle rest 24 h, rescan: no undervoltage entries."),
        correlation: t(
          `Unterspannung erklärt die Folgefehler in ${[...new Set(volt.map(d => d.ecuName))].join(", ")}.`,
          `Undervoltage explains the follow-on faults in ${[...new Set(volt.map(d => d.ecuName))].join(", ")}.`),
      });
    }

    // 2) Aussetzer je Zylinder, mit oder ohne Injektor-Bezug
    for (let cyl = 1; cyl <= 8; cyl++) {
      const tag = `cyl${cyl}`;
      const mis = has(tag).filter(d => d.tags.includes("misfire"));
      const inj = has(tag).filter(d => d.tags.includes("injector"));
      if (!mis.length && !inj.length) continue;
      const elec = inj.some(d => d.tags.includes("electrical"));
      if (inj.length) {
        findings.push({
          weight: 0.5 + (mis.length ? 0.2 : 0) + (elec ? 0.1 : 0),
          cause: t(`Einspritzventil Zylinder ${cyl}${elec ? " (Ansteuerung oder Ventil)" : ""}`, `Injector cylinder ${cyl}${elec ? " (circuit or injector)" : ""}`),
          why: t(
            `Aussetzer und Injektor-Fehler betreffen denselben Zylinder ${cyl} (${[...mis, ...inj].map(d => d.code).join(", ")}). ${elec ? "Der Stromkreis-Eintrag spricht für Leitung, Stecker oder Spule des Ventils." : "Die Laufruhe-Abweichung spricht für eine Mengenabweichung des Ventils."}${c.live.rail ? ` Raildruck aktuell ${c.live.rail.toLocaleString("de-DE")} bar.` : ""}`,
            `Misfire and injector faults affect the same cylinder ${cyl} (${[...mis, ...inj].map(d => d.code).join(", ")}). ${elec ? "The circuit entry points to wiring, connector or the injector coil." : "The balance deviation points to a quantity deviation."}${c.live.rail ? ` Rail pressure currently ${c.live.rail} bar.` : ""}`),
          tests: [
            step([`Laufruhe-/Mengenkorrektur Zylinder ${cyl} mit den anderen vergleichen`, "Diagnose (Messwerte)", "Abweichung deutlich größer als bei übrigen Zylindern"], [`Compare balance/quantity correction of cylinder ${cyl} with the others`, "Diagnostics (live data)", "Deviation clearly larger than other cylinders"]),
            step(["Stecker und Leitung zum Injektor auf Korrosion und Scheuerstellen prüfen", "Sichtprüfung", "Keine Beschädigung"], ["Inspect injector connector and wiring for corrosion and chafing", "Visual", "No damage"]),
            step(["Widerstand/Kapazität des Injektors messen", "Multimeter", "Laut Herstellerwert"], ["Measure injector resistance/capacitance", "Multimeter", "Per OEM value"]),
            step([diesel ? "Rücklaufmengenmessung (Leak-off) aller Injektoren" : "Injektor mit Nachbarzylinder tauschen, prüfen ob Fehler wandert", diesel ? "Rücklaufmengen-Messset" : "Werkzeug", diesel ? "Zylinder 1 nicht deutlich über den anderen" : "Fehler wandert mit dem Injektor"],
                 [diesel ? "Leak-off test on all injectors" : "Swap injector with neighbour, check if fault follows", diesel ? "Leak-off test kit" : "Hand tools", diesel ? "Cylinder 1 not clearly above others" : "Fault follows the injector"]),
            step(["Kompression prüfen, falls Injektor in Ordnung", "Kompressionstester", "Abweichung zwischen Zylindern < 10 %"], ["Check compression if injector is fine", "Compression tester", "Deviation between cylinders < 10 %"]),
          ],
          tools: [t("Multimeter", "Multimeter"), t(diesel ? "Rücklaufmengen-Messset" : "Zündfunkenprüfer", diesel ? "Leak-off test kit" : "Spark tester"), t("Kompressionstester", "Compression tester")],
          refs: [
            ref(["Injektor-Widerstand / Kapazität", "Injector resistance / capacitance"], "–", NO_SOURCE),
            ref(["Raildruck Leerlauf", "Rail pressure at idle"], diesel ? "ca. 250–350 bar" : "–", diesel ? GENERAL : NO_SOURCE),
          ],
          repair: t(`Injektor Zylinder ${cyl} instand setzen oder ersetzen, Dichtring und Spannpratze erneuern, neuen IMA-Code codieren und Mengenadaption zurücksetzen.`,
                    `Repair or replace injector cylinder ${cyl}, renew seal and clamp, code the new IMA value and reset quantity adaption.`),
          verify: t("Fehler löschen, Probefahrt mit Leerlauf und Teillast, Laufruhewerte aller Zylinder im Toleranzband, kein erneuter Aussetzer.", "Clear faults, test drive at idle and part load, balance values of all cylinders within tolerance, no further misfire."),
          correlation: mis.length ? t(`Aussetzer Zylinder ${cyl} ist Folge des Injektor-Fehlers, kein eigenständiger Zündfehler.`, `Cylinder ${cyl} misfire is a consequence of the injector fault, not a separate ignition fault.`) : undefined,
        });
      } else {
        findings.push({
          weight: 0.45,
          cause: diesel ? t(`Einspritzung oder Kompression Zylinder ${cyl}`, `Injection or compression cylinder ${cyl}`) : t(`Zündspule oder Zündkerze Zylinder ${cyl}`, `Ignition coil or spark plug cylinder ${cyl}`),
          why: t(`Aussetzer nur auf Zylinder ${cyl} (${mis.map(d => d.code).join(", ")}) ohne weitere Einträge.`, `Misfire only on cylinder ${cyl} (${mis.map(d => d.code).join(", ")}) without other entries.`),
          tests: [
            step([diesel ? "Laufruhewerte vergleichen, Injektor prüfen" : "Zündspule mit Nachbarzylinder tauschen", undefined, diesel ? "Abweichung erkennbar" : "Fehler wandert mit"], [diesel ? "Compare balance values, test injector" : "Swap coil with neighbour", undefined, diesel ? "Deviation visible" : "Fault follows"]),
            step(["Kompression prüfen", "Kompressionstester", "< 10 % Abweichung"], ["Check compression", "Compression tester", "< 10 % deviation"]),
          ],
          tools: [t("Kompressionstester", "Compression tester")],
          refs: [ref(["Kompression", "Compression"], "–", NO_SOURCE)],
          repair: t("Defektes Bauteil ersetzen.", "Replace the defective part."),
          verify: t("Aussetzerzähler über 10 min Leerlauf und Probefahrt = 0.", "Misfire counter over 10 min idle and test drive = 0."),
        });
      }
    }

    // 3) Gemisch / Luft
    if (has("mixture").length || has("maf").length) {
      const ltft = c.live.ltft1;
      findings.push({
        weight: 0.4 + (ltft !== undefined && Math.abs(ltft) > 10 ? 0.2 : 0),
        cause: t("Falschluft oder Luftmassenmesser", "Vacuum leak or mass air flow sensor"),
        why: t(`Gemisch-/Luftmassen-Einträge${ltft !== undefined ? `, Langzeitkorrektur ${ltft} %` : ""}.`, `Mixture/airflow entries${ltft !== undefined ? `, long term trim ${ltft} %` : ""}.`),
        tests: [step(["Rauchtest Ansaugtrakt", "Rauchgenerator", "Kein Austritt"], ["Smoke test intake", "Smoke machine", "No leak"]),
                step(["Luftmasse bei Leerlauf mit Hubraum-Richtwert vergleichen", "Diagnose", "ca. 2–3 g/s je Liter"], ["Compare MAF at idle to displacement guide", "Diagnostics", "approx. 2–3 g/s per litre"])],
        tools: [t("Rauchgenerator", "Smoke machine")],
        refs: [ref(["Luftmasse Leerlauf", "MAF at idle"], "ca. 2–3 g/s je Liter Hubraum", GENERAL)],
        repair: t("Undichtigkeit beheben bzw. Luftmassenmesser ersetzen, Gemischadaption zurücksetzen.", "Fix leak or replace MAF, reset mixture adaption."),
        verify: t("Gemischkorrektur nach Probefahrt innerhalb ±10 %.", "Fuel trims within ±10 % after test drive."),
      });
    }

    // 4) Abgasnachbehandlung
    if (has("dpf").length) {
      findings.push({
        weight: 0.5,
        cause: t("Partikelfilter beladen oder Differenzdrucksensor fehlerhaft", "DPF loaded or differential pressure sensor faulty"),
        why: t("DPF-Einträge im Motorsteuergerät.", "DPF entries in engine control."),
        tests: [step(["Beladung, Differenzdruck und letzte Regeneration auslesen", "Diagnose", "Beladung unter Grenzwert"], ["Read soot load, differential pressure and last regeneration", "Diagnostics", "Load below limit"]),
                step(["Schläuche des Differenzdrucksensors prüfen", "Sichtprüfung", "Dicht, nicht vertauscht"], ["Check DPF pressure hoses", "Visual", "Tight, not swapped"])],
        tools: [t("Diagnosegerät", "Scan tool")],
        refs: [ref(["Rußbeladung Grenzwert", "Soot load limit"], "–", NO_SOURCE)],
        repair: t("Stand-Regeneration durchführen; bei zu hoher Beladung Filter tauschen.", "Run stationary regeneration; replace filter if load too high."),
        verify: t("Beladung nach Regeneration nahe 0 g, Fehler kehrt nicht zurück.", "Soot load near 0 g after regeneration, fault does not return."),
      });
    }

    // 5) Rest: Einzelcodes ohne Verknüpfung
    const explained = new Set(findings.flatMap(f => (f.why.de.match(/[PCBU][0-9A-F]{4}/g) ?? [])));
    for (const d of all.filter(d => !explained.has(d.code))) {
      const info = lookupDtc(d.code, group);
      findings.push({
        weight: info ? 0.15 + info.severity * 0.05 : 0.1,
        cause: info ? t(info.de, info.en) : t(`${d.code} – keine Beschreibung im Datenpaket`, `${d.code} – no description in data package`),
        why: t(`Einzeleintrag in ${d.ecuName}, Status ${d.status}.`, `Single entry in ${d.ecuName}, status ${d.status}.`),
        tests: [step([`Prüfplan für ${d.code} laut Herstellerunterlagen`, undefined, undefined], [`Test plan for ${d.code} per OEM documentation`, undefined, undefined])],
        tools: [], refs: [],
        repair: t("Nach Prüfplan.", "Per test plan."),
        verify: t("Fehler löschen und erneut scannen.", "Clear and rescan."),
      });
    }

    findings.sort((a, b) => b.weight - a.weight);
    const total = findings.reduce((s, f) => s + f.weight, 0) || 1;
    const causes: Cause[] = findings.map(f => ({ title: f.cause[lang], probability: Math.round((f.weight / total) * 100) / 100, reasoning: f.why[lang] }));
    const top = findings[0];
    const nDtc = all.length;

    if (!top) {
      return {
        summary: lang === "de" ? "Keine Fehlercodes gespeichert." : "No fault codes stored.",
        mostLikelyCause: lang === "de" ? "Kein Befund aus dem Fehlerspeicher" : "No finding from fault memory",
        technicalExplanation: lang === "de" ? "Alle erreichbaren Steuergeräte melden keine Einträge. Bei Beschwerden Live-Daten unter den Bedingungen des Symptoms aufzeichnen." : "All reachable control units report no entries. If there is a complaint, record live data under the symptom conditions.",
        causes: [], testPlan: [], tools: [], referenceValues: [], repair: "–", verification: "–", correlations: [], engine: "rules", createdAt: Date.now(),
      };
    }

    return {
      summary: lang === "de"
        ? `${nDtc} Fehlereinträge in ${new Set(all.map(d => d.ecuId)).size} Steuergeräten. Wahrscheinlich ${findings.length > 1 ? `${Math.min(findings.length, 2)} unabhängige Ursachen` : "eine Ursache"}${c.symptom ? `, passend zum Symptom „${c.symptom}“` : ""}.`
        : `${nDtc} fault entries in ${new Set(all.map(d => d.ecuId)).size} control units. Likely ${findings.length > 1 ? `${Math.min(findings.length, 2)} independent causes` : "one cause"}${c.symptom ? `, consistent with the complaint "${c.symptom}"` : ""}.`,
      mostLikelyCause: top.cause[lang],
      technicalExplanation: top.why[lang],
      causes,
      testPlan: top.tests.map(x => x[lang]),
      tools: [...new Set(findings.slice(0, 2).flatMap(f => f.tools.map(x => x[lang])))],
      referenceValues: findings.slice(0, 2).flatMap(f => f.refs.map(r => r[lang])),
      repair: top.repair[lang],
      verification: top.verify[lang],
      correlations: findings.map(f => f.correlation?.[lang]).filter((x): x is string => !!x),
      engine: "rules",
      createdAt: Date.now(),
    };
  }
}
