/**
 * Lokale Diagnose-Engine (ohne Internet).
 * Verknüpft Fehlercodes über Steuergeräte hinweg anhand von Teilsystem-Tags und Messwerten
 * und erzeugt einen Befund im selben Schema wie der Claude-Provider.
 */
import type { AiProvider, Cause, DiagnosisCase, DiagnosisReport, Dtc, DtcStatus, Lang } from "../core/types";
import { l, tr, type L } from "../core/lang";
import { UI } from "../ui/i18n";
import { lookupDtc } from "../data/dtc";
import { groupOf } from "../core/diagnostics";

export const NO_SOURCE = l("Keine lizenzierte Herstellerquelle hinterlegt", "No licensed OEM source on file");
const GENERAL = l("Allgemeiner Richtwert, nicht herstellerspezifisch", "General guide value, not OEM-specific");

const STATUS: Record<DtcStatus, L> = { active: UI.status_active, pending: UI.status_pending, stored: UI.status_stored, permanent: UI.status_permanent };

interface Step { step: L; tool?: L; expected?: L }
interface Ref { parameter: L; value: L; source: L }
interface Finding {
  weight: number;
  cause: L;
  why: L;
  tests: Step[];
  tools: L[];
  refs: Ref[];
  repair: L;
  verify: L;
  correlation?: L;
}

const step = (text: L, tool?: L, expected?: L): Step => ({ step: text, tool, expected });
const ref = (parameter: L, value: L, source: L): Ref => ({ parameter, value, source });
/** Werte ohne Wörter, die in jeder Sprache gleich aussehen. */
const same = (v: string) => l(v, v);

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
        cause: l("Starterbatterie schwach oder Masseverbindung mangelhaft", "Weak starter battery or poor ground connection"),
        why: l(
          "{0} Steuergeräte melden Unterspannung oder Kommunikationsstörungen ({1}). Das deutet auf eine gemeinsame Ursache in der Spannungsversorgung, nicht auf {0} einzelne Defekte.",
          "{0} control units report undervoltage or communication faults ({1}). This points to one shared supply cause, not {0} separate defects.",
          ecusWithVolt.size, volt.map(d => d.code).join(", ")),
        tests: [
          step(l("Ruhespannung nach mind. 2 h Standzeit messen", "Measure rest voltage after at least 2 h"), l("Multimeter", "Multimeter"), l("≥ 12,5 V", "≥ 12.5 V")),
          step(l("Batterietest mit Lasttester (CCA)", "Battery load test (CCA)"), l("Batterietester", "Battery tester"), l("≥ 80 % Nenn-CCA", "≥ 80 % rated CCA")),
          step(l("Ladespannung bei 2000 1/min messen", "Measure charging voltage at 2000 rpm"), l("Multimeter", "Multimeter"), l("13,8–14,8 V", "13.8–14.8 V")),
          step(l("Spannungsfall Masse Motor–Karosserie beim Start", "Voltage drop engine–body ground while cranking"), l("Multimeter", "Multimeter"), l("< 0,3 V", "< 0.3 V")),
          step(l("Ruhestrom messen nach Busruhe", "Measure parasitic draw after bus sleep"), l("Stromzange", "Clamp meter"), l("< 50 mA", "< 50 mA")),
        ],
        tools: [l("Multimeter", "Multimeter"), l("Batterietester", "Battery tester"), l("Stromzange", "Clamp meter")],
        refs: [
          ref(l("Ruhespannung voll geladen", "Rest voltage fully charged"), l("12,6–12,8 V", "12.6–12.8 V"), GENERAL),
          ref(l("Ladespannung", "Charging voltage"), l("13,8–14,8 V", "13.8–14.8 V"), GENERAL),
          ref(l("Ruhestrom", "Parasitic draw"), same("< 50 mA"), GENERAL),
        ],
        repair: l("Batterie laden bzw. ersetzen, Massepunkte reinigen; neue Batterie im Energiemanagement anlernen.", "Charge or replace the battery, clean ground points; register a new battery with energy management."),
        verify: l("Fehlerspeicher löschen, Fahrzeug 24 h ruhen lassen, erneut scannen: keine Unterspannungseinträge.", "Clear faults, let the vehicle rest 24 h, rescan: no undervoltage entries."),
        correlation: l("Unterspannung erklärt die Folgefehler in {0}.", "Undervoltage explains the follow-on faults in {0}.",
          [...new Set(volt.map(d => d.ecuName))].join(", ")),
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
          cause: elec
            ? l("Einspritzventil Zylinder {0} (Ansteuerung oder Ventil)", "Injector cylinder {0} (circuit or injector)", cyl)
            : l("Einspritzventil Zylinder {0}", "Injector cylinder {0}", cyl),
          why: l(
            "Aussetzer und Injektor-Fehler betreffen denselben Zylinder {0} ({1}). {2} {3}",
            "Misfire and injector faults affect the same cylinder {0} ({1}). {2} {3}",
            cyl, [...mis, ...inj].map(d => d.code).join(", "),
            elec ? l("Der Stromkreis-Eintrag spricht für Leitung, Stecker oder Spule des Ventils.", "The circuit entry points to wiring, connector or the injector coil.")
              : l("Die Laufruhe-Abweichung spricht für eine Mengenabweichung des Ventils.", "The balance deviation points to a quantity deviation."),
            c.live.rail ? l("Raildruck aktuell {0} bar.", "Rail pressure currently {0} bar.", c.live.rail) : ""),
          tests: [
            step(l("Laufruhe-/Mengenkorrektur Zylinder {0} mit den anderen vergleichen", "Compare balance/quantity correction of cylinder {0} with the others", cyl),
              l("Diagnose (Messwerte)", "Diagnostics (live data)"),
              l("Abweichung deutlich größer als bei übrigen Zylindern", "Deviation clearly larger than other cylinders")),
            step(l("Stecker und Leitung zum Injektor auf Korrosion und Scheuerstellen prüfen", "Inspect injector connector and wiring for corrosion and chafing"), l("Sichtprüfung", "Visual"), l("Keine Beschädigung", "No damage")),
            step(l("Widerstand/Kapazität des Injektors messen", "Measure injector resistance/capacitance"), l("Multimeter", "Multimeter"), l("Laut Herstellerwert", "Per OEM value")),
            diesel
              ? step(l("Rücklaufmengenmessung (Leak-off) aller Injektoren", "Leak-off test on all injectors"), l("Rücklaufmengen-Messset", "Leak-off test kit"),
                  l("Zylinder {0} nicht deutlich über den anderen", "Cylinder {0} not clearly above the others", cyl))
              : step(l("Injektor mit Nachbarzylinder tauschen, prüfen ob Fehler wandert", "Swap injector with neighbour, check if fault follows"), l("Werkzeug", "Hand tools"),
                  l("Fehler wandert mit dem Injektor", "Fault follows the injector")),
            step(l("Kompression prüfen, falls Injektor in Ordnung", "Check compression if injector is fine"), l("Kompressionstester", "Compression tester"), l("Abweichung zwischen Zylindern < 10 %", "Deviation between cylinders < 10 %")),
          ],
          tools: [l("Multimeter", "Multimeter"), diesel ? l("Rücklaufmengen-Messset", "Leak-off test kit") : l("Zündfunkenprüfer", "Spark tester"), l("Kompressionstester", "Compression tester")],
          refs: [
            ref(l("Injektor-Widerstand / Kapazität", "Injector resistance / capacitance"), same("–"), NO_SOURCE),
            ref(l("Raildruck Leerlauf", "Rail pressure at idle"), diesel ? l("ca. 250–350 bar", "approx. 250–350 bar") : same("–"), diesel ? GENERAL : NO_SOURCE),
          ],
          repair: l("Injektor Zylinder {0} instand setzen oder ersetzen, Dichtring und Spannpratze erneuern, neuen IMA-Code codieren und Mengenadaption zurücksetzen.",
                    "Repair or replace injector cylinder {0}, renew seal and clamp, code the new IMA value and reset quantity adaption.", cyl),
          verify: l("Fehler löschen, Probefahrt mit Leerlauf und Teillast, Laufruhewerte aller Zylinder im Toleranzband, kein erneuter Aussetzer.", "Clear faults, test drive at idle and part load, balance values of all cylinders within tolerance, no further misfire."),
          correlation: mis.length ? l("Aussetzer Zylinder {0} ist Folge des Injektor-Fehlers, kein eigenständiger Zündfehler.", "Cylinder {0} misfire is a consequence of the injector fault, not a separate ignition fault.", cyl) : undefined,
        });
      } else {
        findings.push({
          weight: 0.45,
          cause: diesel
            ? l("Einspritzung oder Kompression Zylinder {0}", "Injection or compression cylinder {0}", cyl)
            : l("Zündspule oder Zündkerze Zylinder {0}", "Ignition coil or spark plug cylinder {0}", cyl),
          why: l("Aussetzer nur auf Zylinder {0} ({1}) ohne weitere Einträge.", "Misfire only on cylinder {0} ({1}) without other entries.", cyl, mis.map(d => d.code).join(", ")),
          tests: [
            diesel
              ? step(l("Laufruhewerte vergleichen, Injektor prüfen", "Compare balance values, test injector"), undefined, l("Abweichung erkennbar", "Deviation visible"))
              : step(l("Zündspule mit Nachbarzylinder tauschen", "Swap coil with neighbour"), undefined, l("Fehler wandert mit", "Fault follows")),
            step(l("Kompression prüfen", "Check compression"), l("Kompressionstester", "Compression tester"), l("< 10 % Abweichung", "< 10 % deviation")),
          ],
          tools: [l("Kompressionstester", "Compression tester")],
          refs: [ref(l("Kompression", "Compression"), same("–"), NO_SOURCE)],
          repair: l("Defektes Bauteil ersetzen.", "Replace the defective part."),
          verify: l("Aussetzerzähler über 10 min Leerlauf und Probefahrt = 0.", "Misfire counter over 10 min idle and test drive = 0."),
        });
      }
    }

    // 3) Gemisch / Luft
    if (has("mixture").length || has("maf").length) {
      const ltft = c.live.ltft1;
      findings.push({
        weight: 0.4 + (ltft !== undefined && Math.abs(ltft) > 10 ? 0.2 : 0),
        cause: l("Falschluft oder Luftmassenmesser", "Vacuum leak or mass air flow sensor"),
        why: ltft !== undefined
          ? l("Gemisch-/Luftmassen-Einträge, Langzeitkorrektur {0} %.", "Mixture/airflow entries, long term trim {0} %.", ltft)
          : l("Gemisch-/Luftmassen-Einträge.", "Mixture/airflow entries."),
        tests: [step(l("Rauchtest Ansaugtrakt", "Smoke test intake"), l("Rauchgenerator", "Smoke machine"), l("Kein Austritt", "No leak")),
                step(l("Luftmasse bei Leerlauf mit Hubraum-Richtwert vergleichen", "Compare MAF at idle to displacement guide"), l("Diagnose", "Diagnostics"), l("ca. 2–3 g/s je Liter", "approx. 2–3 g/s per litre"))],
        tools: [l("Rauchgenerator", "Smoke machine")],
        refs: [ref(l("Luftmasse Leerlauf", "MAF at idle"), l("ca. 2–3 g/s je Liter Hubraum", "approx. 2–3 g/s per litre of displacement"), GENERAL)],
        repair: l("Undichtigkeit beheben bzw. Luftmassenmesser ersetzen, Gemischadaption zurücksetzen.", "Fix leak or replace MAF, reset mixture adaption."),
        verify: l("Gemischkorrektur nach Probefahrt innerhalb ±10 %.", "Fuel trims within ±10 % after test drive."),
      });
    }

    // 4) Abgasnachbehandlung
    if (has("dpf").length) {
      findings.push({
        weight: 0.5,
        cause: l("Partikelfilter beladen oder Differenzdrucksensor fehlerhaft", "DPF loaded or differential pressure sensor faulty"),
        why: l("DPF-Einträge im Motorsteuergerät.", "DPF entries in engine control."),
        tests: [step(l("Beladung, Differenzdruck und letzte Regeneration auslesen", "Read soot load, differential pressure and last regeneration"), l("Diagnose", "Diagnostics"), l("Beladung unter Grenzwert", "Load below limit")),
                step(l("Schläuche des Differenzdrucksensors prüfen", "Check DPF pressure hoses"), l("Sichtprüfung", "Visual"), l("Dicht, nicht vertauscht", "Tight, not swapped"))],
        tools: [l("Diagnosegerät", "Scan tool")],
        refs: [ref(l("Rußbeladung Grenzwert", "Soot load limit"), same("–"), NO_SOURCE)],
        repair: l("Stand-Regeneration durchführen; bei zu hoher Beladung Filter tauschen.", "Run stationary regeneration; replace filter if load too high."),
        verify: l("Beladung nach Regeneration nahe 0 g, Fehler kehrt nicht zurück.", "Soot load near 0 g after regeneration, fault does not return."),
      });
    }

    // 5) Rest: Einzelcodes ohne Verknüpfung
    const explained = new Set(findings.flatMap(f => (tr(f.why, "de").match(/[PCBU][0-9A-F]{4}/g) ?? [])));
    for (const d of all.filter(d => !explained.has(d.code))) {
      const info = lookupDtc(d.code, group);
      findings.push({
        weight: info ? 0.15 + info.severity * 0.05 : 0.1,
        cause: info ? l(info.de, info.en) : l("{0} – keine Beschreibung im Datenpaket", "{0} – no description in data package", d.code),
        why: l("Einzeleintrag in {0}, Status: {1}.", "Single entry in {0}, status: {1}.", d.ecuName, STATUS[d.status]),
        tests: [step(l("Prüfplan für {0} laut Herstellerunterlagen", "Test plan for {0} per OEM documentation", d.code))],
        tools: [], refs: [],
        repair: l("Nach Prüfplan.", "Per test plan."),
        verify: l("Fehler löschen und erneut scannen.", "Clear and rescan."),
      });
    }

    findings.sort((a, b) => b.weight - a.weight);
    const total = findings.reduce((s, f) => s + f.weight, 0) || 1;
    const causes: Cause[] = findings.map(f => ({ title: tr(f.cause, lang), probability: Math.round((f.weight / total) * 100) / 100, reasoning: tr(f.why, lang) }));
    const top = findings[0];
    const nDtc = all.length;

    if (!top) {
      return {
        summary: tr(l("Keine Fehlercodes gespeichert.", "No fault codes stored."), lang),
        mostLikelyCause: tr(l("Kein Befund aus dem Fehlerspeicher", "No finding from fault memory"), lang),
        technicalExplanation: tr(l("Alle erreichbaren Steuergeräte melden keine Einträge. Bei Beschwerden Live-Daten unter den Bedingungen des Symptoms aufzeichnen.", "All reachable control units report no entries. If there is a complaint, record live data under the symptom conditions."), lang),
        causes: [], testPlan: [], tools: [], referenceValues: [], repair: "–", verification: "–", correlations: [], engine: "rules", createdAt: Date.now(),
      };
    }

    const counts = [nDtc, new Set(all.map(d => d.ecuId)).size, findings.length > 1 ? l("2 unabhängige Ursachen", "2 independent causes") : l("eine Ursache", "one cause")];
    return {
      summary: tr(c.symptom
        ? l("{0} Fehlereinträge in {1} Steuergeräten. Wahrscheinlich {2}, passend zum Symptom „{3}“.", "{0} fault entries in {1} control units. Likely {2}, consistent with the complaint “{3}”.", ...counts, c.symptom)
        : l("{0} Fehlereinträge in {1} Steuergeräten. Wahrscheinlich {2}.", "{0} fault entries in {1} control units. Likely {2}.", ...counts), lang),
      mostLikelyCause: tr(top.cause, lang),
      technicalExplanation: tr(top.why, lang),
      causes,
      testPlan: top.tests.map(x => ({ step: tr(x.step, lang), tool: x.tool && tr(x.tool, lang), expected: x.expected && tr(x.expected, lang) })),
      tools: [...new Set(findings.slice(0, 2).flatMap(f => f.tools.map(x => tr(x, lang))))],
      referenceValues: findings.slice(0, 2).flatMap(f => f.refs.map(r => ({ parameter: tr(r.parameter, lang), value: tr(r.value, lang), source: tr(r.source, lang) }))),
      repair: tr(top.repair, lang),
      verification: tr(top.verify, lang),
      correlations: findings.map(f => f.correlation && tr(f.correlation, lang)).filter((x): x is string => !!x),
      engine: "rules",
      createdAt: Date.now(),
    };
  }
}
