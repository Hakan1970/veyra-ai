/**
 * Fehlerort und Lösungsweg je Fehlercode.
 * `zone` verweist auf Bauteile der Fahrzeugskizze (ui/views/sketch.ts). Zuerst gilt der Eintrag zum Code,
 * sonst die Teilsystem-Tags aus der Fehlercode-Datenbank, sonst das Steuergerät.
 * Die Prüfschritte sind allgemeine Werkstattpraxis; verbindlich sind die Reparaturleitfäden des Herstellers.
 */
import type { EcuSystem } from "../core/types";

type L = { de: string; en: string };
export interface FaultGuide { zones: string[]; area: L; steps: { de: string[]; en: string[] } }

const g = (zones: string[], area: L, de: string[], en: string[]): FaultGuide => ({ zones, area, steps: { de, en } });

const misfire = (n: number) => g([`cyl${n}`], { de: `Zylinder ${n}`, en: `Cylinder ${n}` },
  [`Laufruhewerte im Leerlauf ablesen und mit den anderen Zylindern vergleichen.`, `Diesel: Injektor ${n} per Rücklaufmengen-Test prüfen. Benziner: Zündspule ${n} mit einem Nachbarzylinder tauschen und beobachten, ob der Fehler mitwandert.`, `Kompressionsdruck Zylinder ${n} messen, wenn Injektor bzw. Zündung in Ordnung sind.`, `Nach der Reparatur Fehlerspeicher löschen und Probefahrt mit Laufruhe-Messwerten machen.`],
  [`Read idle smoothness values and compare with the other cylinders.`, `Diesel: check injector ${n} with a leak-off test. Petrol: swap coil ${n} with a neighbour and see if the fault follows.`, `Measure compression on cylinder ${n} if injection and ignition are fine.`, `Clear faults after the repair and test drive while logging smoothness values.`]);

const injector = (n: number) => g([`cyl${n}`, "rail"], { de: `Einspritzventil Zylinder ${n}`, en: `Injector cylinder ${n}` },
  [`Stecker am Injektor ${n} auf Korrosion und festen Sitz prüfen.`, `Leitungen zum Motorsteuergerät auf Durchgang und Kurzschluss prüfen.`, `Spulenwiderstand des Injektors messen (Sollwert laut Herstellerdaten).`, `Bei Tausch: neuen IMA/IQA-Code mit „Injektor-Codierung“ schreiben.`],
  [`Check the connector on injector ${n} for corrosion and fit.`, `Check the wiring to the engine ECU for continuity and shorts.`, `Measure the injector coil resistance (spec from manufacturer data).`, `If replaced: write the new IMA/IQA code with “Injector coding”.`]);

const battery = g(["battery"], { de: "Starterbatterie, Klemme 30 und Masse", en: "Starter battery, terminal 30 and ground" },
  ["Batterie mit Batterietester prüfen (Kälteprüfstrom und Ladezustand), Ruhespannung muss über 12,4 V liegen.", "Polklemmen und Massepunkt Karosserie/Motor auf Übergangswiderstand prüfen.", "Ruhestrom messen (Fahrzeug im Schlaf, typisch unter 50 mA).", "Batterie laden oder tauschen und danach mit „Batterie anlernen“ registrieren."],
  ["Test the battery with a battery tester (cold cranking and state of charge); resting voltage must be above 12.4 V.", "Check terminals and body/engine ground for contact resistance.", "Measure quiescent current with the car asleep (typically below 50 mA).", "Charge or replace the battery, then register it with “Battery registration”."]);

const can = g(["gateway", "battery"], { de: "Datenbus (CAN) und Gateway", en: "Data bus (CAN) and gateway" },
  ["Zuerst Bordspannung prüfen: Unterspannung erzeugt oft sporadische Busfehler.", "Widerstand CAN-High/CAN-Low bei ausgeschalteter Zündung messen (Sollwert etwa 60 Ω).", "Steckverbindungen am Gateway und an den betroffenen Steuergeräten prüfen.", "Fehler löschen und prüfen, ob er nach einer Fahrt wiederkommt."],
  ["Check system voltage first: undervoltage often causes intermittent bus faults.", "Measure CAN-High/CAN-Low resistance with ignition off (about 60 Ω).", "Check connectors at the gateway and the affected modules.", "Clear the fault and check whether it returns after a drive."]);

const CODES: Record<string, FaultGuide> = {
  P0300: g(["cyl1", "cyl2", "cyl3", "cyl4"], { de: "Mehrere Zylinder", en: "Several cylinders" },
    ["Laufruhewerte aller Zylinder vergleichen.", "Gemeinsame Ursachen prüfen: Kraftstoffdruck, Falschluft, Zündung.", "Kompression aller Zylinder messen."],
    ["Compare smoothness values of all cylinders.", "Check common causes: fuel pressure, vacuum leaks, ignition.", "Measure compression on all cylinders."]),
  P0301: misfire(1), P0302: misfire(2), P0303: misfire(3), P0304: misfire(4),
  P0201: injector(1), P0202: injector(2),
  P0263: g(["cyl1", "rail"], { de: "Zylinder 1, Einspritzmenge", en: "Cylinder 1, injection quantity" },
    ["Mengenabweichung je Zylinder ablesen.", "Rücklaufmengen-Test an Injektor 1.", "Bei Abweichung Injektor tauschen, IMA-Code schreiben und Mengenadaption zurücksetzen."],
    ["Read the quantity deviation per cylinder.", "Leak-off test on injector 1.", "If out of spec, replace the injector, write the IMA code and reset quantity adaptation."]),
  P0562: battery, U1562: battery, B160B: battery,
  P0563: g(["alternator", "battery"], { de: "Lichtmaschine und Laderegler", en: "Alternator and regulator" },
    ["Ladespannung bei 2000/min messen (Soll etwa 13,8–14,8 V).", "Laderegler und Steckverbindung an der Lichtmaschine prüfen.", "Batteriesensor am Minuspol prüfen."],
    ["Measure charging voltage at 2000 rpm (about 13.8–14.8 V).", "Check the regulator and alternator connector.", "Check the battery sensor on the negative terminal."]),
  U1001: can, U0100: can, U0121: { ...can, zones: ["gateway", "abs"] }, U0140: { ...can, zones: ["gateway", "bcm"] },
  P0087: g(["rail", "fuelpump"], { de: "Kraftstoff-Hochdruck (Rail)", en: "Fuel high pressure (rail)" },
    ["Raildruck Soll/Ist bei Leerlauf und unter Last vergleichen.", "Kraftstofffilter und Vorförderdruck prüfen.", "Rücklaufmengen der Injektoren prüfen, Hochdruckpumpe zuletzt."],
    ["Compare rail pressure target/actual at idle and under load.", "Check fuel filter and supply pressure.", "Check injector leak-off; high-pressure pump last."]),
  P0088: g(["rail"], { de: "Kraftstoff-Hochdruck (Rail)", en: "Fuel high pressure (rail)" },
    ["Druckregelventil und Raildrucksensor prüfen.", "Messwerte Soll/Ist vergleichen."], ["Check pressure control valve and rail pressure sensor.", "Compare target/actual values."]),
  P0101: g(["maf"], { de: "Luftmassenmesser, Ansaugtrakt", en: "Mass air flow sensor, intake" },
    ["Ansaugtrakt auf Undichtheit und Luftfilter prüfen.", "Luftmasse im Leerlauf mit Sollwert vergleichen.", "Stecker und Versorgung des Luftmassenmessers prüfen."],
    ["Check intake for leaks and the air filter.", "Compare idle air mass with spec.", "Check MAF connector and supply."]),
  P0299: g(["turbo"], { de: "Turbolader, Ladeluftstrecke", en: "Turbocharger, charge air path" },
    ["Ladeluftschläuche und Ladeluftkühler auf Risse prüfen.", "Ladedruck Soll/Ist unter Volllast loggen.", "Unterdrucksteller bzw. elektrischen Steller der Turbine prüfen."],
    ["Check charge air hoses and intercooler for cracks.", "Log boost target/actual at full load.", "Check the vacuum or electric turbine actuator."]),
  P0335: g(["timing"], { de: "Kurbelwellensensor", en: "Crankshaft sensor" },
    ["Sensor und Stecker prüfen, Signal mit Oszilloskop messen.", "Geberrad auf Beschädigung prüfen."], ["Check sensor and connector, scope the signal.", "Check the trigger wheel for damage."]),
  P0016: g(["timing"], { de: "Steuertrieb (Kurbel-/Nockenwelle)", en: "Timing drive (crank/camshaft)" },
    ["Steuerzeiten mechanisch prüfen (Zahnriemen/Kette).", "Nockenwellensensor und Versteller prüfen."], ["Check valve timing mechanically (belt/chain).", "Check camshaft sensor and phaser."]),
  P0380: g(["cyl1", "cyl2", "cyl3", "cyl4"], { de: "Glühkerzen", en: "Glow plugs" },
    ["Widerstand jeder Glühkerze messen.", "Glühzeitsteuergerät und Leitungen prüfen."], ["Measure resistance of each glow plug.", "Check glow control unit and wiring."]),
  P0401: g(["egr"], { de: "Abgasrückführung (AGR)", en: "Exhaust gas recirculation (EGR)" },
    ["AGR-Ventil mit Stellglieddiagnose prüfen.", "AGR-Kühler und Kanäle auf Verkokung prüfen."], ["Test the EGR valve with actuator diagnosis.", "Check EGR cooler and passages for carbon."]),
  P0420: g(["cat"], { de: "Katalysator", en: "Catalytic converter" },
    ["Lambdasonden-Signale vor/nach Kat vergleichen.", "Abgasanlage auf Undichtheit prüfen."], ["Compare O2 signals before/after the catalyst.", "Check the exhaust for leaks."]),
  P0130: g(["lambda"], { de: "Lambdasonde vor Kat", en: "Upstream O2 sensor" },
    ["Heizung und Signal der Sonde prüfen.", "Stecker und Leitungen prüfen."], ["Check sensor heater and signal.", "Check connector and wiring."]),
  P2002: g(["dpf"], { de: "Dieselpartikelfilter", en: "Diesel particulate filter" },
    ["Differenzdruck am DPF ablesen.", "Differenzdrucksensor und Schläuche prüfen.", "Bei hoher Beladung Service-Regeneration starten."], ["Read DPF differential pressure.", "Check the differential pressure sensor and hoses.", "If heavily loaded, run a service regeneration."]),
  P2463: g(["dpf"], { de: "Dieselpartikelfilter (Ruß)", en: "Diesel particulate filter (soot)" },
    ["Rußmasse ablesen.", "Service-Regeneration unter Aufsicht starten.", "Ursache für Rußeintrag suchen (Injektoren, AGR, Kurzstrecke)."], ["Read soot mass.", "Run a supervised service regeneration.", "Find the cause of soot (injectors, EGR, short trips)."]),
  P20EE: g(["adblue", "scr"], { de: "SCR-Katalysator und AdBlue", en: "SCR catalyst and AdBlue" },
    ["AdBlue-Qualität und Füllstand prüfen.", "Dosierventil auf Kristallisation prüfen.", "NOx-Sensoren vor und nach SCR vergleichen."], ["Check AdBlue quality and level.", "Check the dosing valve for crystals.", "Compare NOx sensors before and after SCR."]),
  P0455: g(["fueltank"], { de: "Tankentlüftung", en: "Evaporative system" },
    ["Tankdeckel und Dichtung prüfen.", "Rauchtest am Tankentlüftungssystem."], ["Check fuel cap and seal.", "Smoke test the EVAP system."]),
  P0117: g(["cooling"], { de: "Kühlmitteltemperatursensor", en: "Coolant temperature sensor" },
    ["Sensor und Stecker prüfen.", "Messwert mit tatsächlicher Temperatur vergleichen."], ["Check sensor and connector.", "Compare reading with actual temperature."]),
  P0128: g(["cooling"], { de: "Thermostat, Kühlkreislauf", en: "Thermostat, cooling circuit" },
    ["Aufwärmkurve aufzeichnen.", "Thermostat prüfen und ggf. tauschen."], ["Record warm-up curve.", "Check and replace the thermostat if needed."]),
  P0700: g(["gearbox"], { de: "Getriebe", en: "Transmission" },
    ["Fehlerspeicher des Getriebesteuergeräts auslesen.", "Ölstand und Ölzustand prüfen."], ["Read the transmission ECU fault memory.", "Check oil level and condition."]),
};

const TAGS: [string, FaultGuide][] = [
  ["battery", battery], ["voltage", battery], ["can", can], ["communication", can],
  ["rail", CODES.P0087], ["maf", CODES.P0101], ["boost", CODES.P0299], ["egr", CODES.P0401], ["dpf", CODES.P2463], ["adblue", CODES.P20EE],
  ["cat", CODES.P0420], ["lambda", CODES.P0130], ["cooling", CODES.P0128], ["evap", CODES.P0455], ["timing", CODES.P0016], ["transmission", CODES.P0700],
];

const ECU_ZONE: Partial<Record<EcuSystem, [string, L]>> = {
  engine: ["engine", { de: "Motor", en: "Engine" }], transmission: ["gearbox", { de: "Getriebe", en: "Transmission" }],
  abs: ["abs", { de: "ABS/ESP-Hydraulikeinheit", en: "ABS/ESC unit" }], airbag: ["airbag", { de: "Airbag-Steuergerät", en: "Airbag module" }],
  body: ["bcm", { de: "Bordnetzsteuergerät", en: "Body control module" }], instrument: ["cluster", { de: "Kombiinstrument", en: "Instrument cluster" }],
  climate: ["climate", { de: "Klimabedienteil", en: "Climate control" }], gateway: ["gateway", { de: "Gateway", en: "Gateway" }],
  steering: ["steering", { de: "Lenkung", en: "Steering" }], adas: ["radar", { de: "Radarsensor vorn", en: "Front radar" }],
};

export function faultGuide(code: string, tags: string[] = [], system?: EcuSystem): FaultGuide {
  if (CODES[code]) return CODES[code];
  const cyl = tags.find(t => /^cyl\d$/.test(t));
  if (cyl && tags.includes("misfire")) return misfire(+cyl.slice(3));
  if (cyl && tags.includes("injector")) return injector(+cyl.slice(3));
  for (const [t, gd] of TAGS) if (tags.includes(t)) return gd;
  const z = system ? ECU_ZONE[system] : undefined;
  return g([z?.[0] ?? "engine"], z?.[1] ?? { de: "Motorraum", en: "Engine bay" },
    ["Fehlerbeschreibung im Reparaturleitfaden des Herstellers nachschlagen.", "Stecker, Leitungen und Versorgung des Bauteils prüfen.", "Fehler löschen und nach Probefahrt erneut auslesen."],
    ["Look up the fault in the manufacturer's repair manual.", "Check connectors, wiring and supply of the component.", "Clear the fault and re-read it after a test drive."]);
}
