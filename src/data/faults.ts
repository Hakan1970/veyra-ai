/**
 * Fehlerort und Lösungsweg je Fehlercode.
 * `zone` verweist auf Bauteile der Fahrzeugskizze (ui/views/sketch.ts). Zuerst gilt der Eintrag zum Code,
 * sonst die Teilsystem-Tags aus der Fehlercode-Datenbank, sonst das Steuergerät.
 * Die Prüfschritte sind allgemeine Werkstattpraxis; verbindlich sind die Reparaturleitfäden des Herstellers.
 */
import type { EcuSystem } from "../core/types";
import { l, type L } from "../core/lang";

export interface FaultGuide { zones: string[]; area: L; steps: L[] }

const g = (zones: string[], area: L, steps: L[]): FaultGuide => ({ zones, area, steps });

const misfire = (n: number) => g([`cyl${n}`], l("Zylinder {0}", "Cylinder {0}", n),
  [
      l("Laufruhewerte im Leerlauf ablesen und mit den anderen Zylindern vergleichen.", "Read idle smoothness values and compare with the other cylinders."),
      l("Diesel: Injektor {0} per Rücklaufmengen-Test prüfen. Benziner: Zündspule {0} mit einem Nachbarzylinder tauschen und beobachten, ob der Fehler mitwandert.", "Diesel: check injector {0} with a leak-off test. Petrol: swap coil {0} with a neighbour and see if the fault follows.", n),
      l("Kompressionsdruck Zylinder {0} messen, wenn Injektor bzw. Zündung in Ordnung sind.", "Measure compression on cylinder {0} if injection and ignition are fine.", n),
      l("Nach der Reparatur Fehlerspeicher löschen und Probefahrt mit Laufruhe-Messwerten machen.", "Clear faults after the repair and test drive while logging smoothness values."),
    ]);

const injector = (n: number) => g([`cyl${n}`, "rail"], l("Einspritzventil Zylinder {0}", "Injector cylinder {0}", n),
  [
      l("Stecker am Injektor {0} auf Korrosion und festen Sitz prüfen.", "Check the connector on injector {0} for corrosion and fit.", n),
      l("Leitungen zum Motorsteuergerät auf Durchgang und Kurzschluss prüfen.", "Check the wiring to the engine ECU for continuity and shorts."),
      l("Spulenwiderstand des Injektors messen (Sollwert laut Herstellerdaten).", "Measure the injector coil resistance (spec from manufacturer data)."),
      l("Bei Tausch: neuen IMA/IQA-Code mit „Injektor-Codierung“ schreiben.", "If replaced: write the new IMA/IQA code with “Injector coding”."),
    ]);

const battery = g(["battery"], l("Starterbatterie, Klemme 30 und Masse", "Starter battery, terminal 30 and ground"),
  [
      l("Batterie mit Batterietester prüfen (Kälteprüfstrom und Ladezustand), Ruhespannung muss über 12,4 V liegen.", "Test the battery with a battery tester (cold cranking and state of charge); resting voltage must be above 12.4 V."),
      l("Polklemmen und Massepunkt Karosserie/Motor auf Übergangswiderstand prüfen.", "Check terminals and body/engine ground for contact resistance."),
      l("Ruhestrom messen (Fahrzeug im Schlaf, typisch unter 50 mA).", "Measure quiescent current with the car asleep (typically below 50 mA)."),
      l("Batterie laden oder tauschen und danach mit „Batterie anlernen“ registrieren.", "Charge or replace the battery, then register it with “Battery registration”."),
    ]);

const can = g(["gateway", "battery"], l("Datenbus (CAN) und Gateway", "Data bus (CAN) and gateway"),
  [
      l("Zuerst Bordspannung prüfen: Unterspannung erzeugt oft sporadische Busfehler.", "Check system voltage first: undervoltage often causes intermittent bus faults."),
      l("Widerstand CAN-High/CAN-Low bei ausgeschalteter Zündung messen (Sollwert etwa 60 Ω).", "Measure CAN-High/CAN-Low resistance with ignition off (about 60 Ω)."),
      l("Steckverbindungen am Gateway und an den betroffenen Steuergeräten prüfen.", "Check connectors at the gateway and the affected modules."),
      l("Fehler löschen und prüfen, ob er nach einer Fahrt wiederkommt.", "Clear the fault and check whether it returns after a drive."),
    ]);

const CODES: Record<string, FaultGuide> = {
  P0300: g(["cyl1", "cyl2", "cyl3", "cyl4"], l("Mehrere Zylinder", "Several cylinders"),
    [
      l("Laufruhewerte aller Zylinder vergleichen.", "Compare smoothness values of all cylinders."),
      l("Gemeinsame Ursachen prüfen: Kraftstoffdruck, Falschluft, Zündung.", "Check common causes: fuel pressure, vacuum leaks, ignition."),
      l("Kompression aller Zylinder messen.", "Measure compression on all cylinders."),
    ]),
  P0301: misfire(1), P0302: misfire(2), P0303: misfire(3), P0304: misfire(4),
  P0201: injector(1), P0202: injector(2),
  P0263: g(["cyl1", "rail"], l("Zylinder 1, Einspritzmenge", "Cylinder 1, injection quantity"),
    [
      l("Mengenabweichung je Zylinder ablesen.", "Read the quantity deviation per cylinder."),
      l("Rücklaufmengen-Test an Injektor 1.", "Leak-off test on injector 1."),
      l("Bei Abweichung Injektor tauschen, IMA-Code schreiben und Mengenadaption zurücksetzen.", "If out of spec, replace the injector, write the IMA code and reset quantity adaptation."),
    ]),
  P0562: battery, U1562: battery, B160B: battery,
  P0563: g(["alternator", "battery"], l("Lichtmaschine und Laderegler", "Alternator and regulator"),
    [
      l("Ladespannung bei 2000/min messen (Soll etwa 13,8–14,8 V).", "Measure charging voltage at 2000 rpm (about 13.8–14.8 V)."),
      l("Laderegler und Steckverbindung an der Lichtmaschine prüfen.", "Check the regulator and alternator connector."),
      l("Batteriesensor am Minuspol prüfen.", "Check the battery sensor on the negative terminal."),
    ]),
  U1001: can, U0100: can, U0121: { ...can, zones: ["gateway", "abs"] }, U0140: { ...can, zones: ["gateway", "bcm"] },
  P0087: g(["rail", "fuelpump"], l("Kraftstoff-Hochdruck (Rail)", "Fuel high pressure (rail)"),
    [
      l("Raildruck Soll/Ist bei Leerlauf und unter Last vergleichen.", "Compare rail pressure target/actual at idle and under load."),
      l("Kraftstofffilter und Vorförderdruck prüfen.", "Check fuel filter and supply pressure."),
      l("Rücklaufmengen der Injektoren prüfen, Hochdruckpumpe zuletzt.", "Check injector leak-off; high-pressure pump last."),
    ]),
  P0088: g(["rail"], l("Kraftstoff-Hochdruck (Rail)", "Fuel high pressure (rail)"),
    [
      l("Druckregelventil und Raildrucksensor prüfen.", "Check pressure control valve and rail pressure sensor."),
      l("Messwerte Soll/Ist vergleichen.", "Compare target/actual values."),
    ]),
  P0101: g(["maf"], l("Luftmassenmesser, Ansaugtrakt", "Mass air flow sensor, intake"),
    [
      l("Ansaugtrakt auf Undichtheit und Luftfilter prüfen.", "Check intake for leaks and the air filter."),
      l("Luftmasse im Leerlauf mit Sollwert vergleichen.", "Compare idle air mass with spec."),
      l("Stecker und Versorgung des Luftmassenmessers prüfen.", "Check MAF connector and supply."),
    ]),
  P0299: g(["turbo"], l("Turbolader, Ladeluftstrecke", "Turbocharger, charge air path"),
    [
      l("Ladeluftschläuche und Ladeluftkühler auf Risse prüfen.", "Check charge air hoses and intercooler for cracks."),
      l("Ladedruck Soll/Ist unter Volllast loggen.", "Log boost target/actual at full load."),
      l("Unterdrucksteller bzw. elektrischen Steller der Turbine prüfen.", "Check the vacuum or electric turbine actuator."),
    ]),
  P0335: g(["timing"], l("Kurbelwellensensor", "Crankshaft sensor"),
    [
      l("Sensor und Stecker prüfen, Signal mit Oszilloskop messen.", "Check sensor and connector, scope the signal."),
      l("Geberrad auf Beschädigung prüfen.", "Check the trigger wheel for damage."),
    ]),
  P0016: g(["timing"], l("Steuertrieb (Kurbel-/Nockenwelle)", "Timing drive (crank/camshaft)"),
    [
      l("Steuerzeiten mechanisch prüfen (Zahnriemen/Kette).", "Check valve timing mechanically (belt/chain)."),
      l("Nockenwellensensor und Versteller prüfen.", "Check camshaft sensor and phaser."),
    ]),
  P0380: g(["cyl1", "cyl2", "cyl3", "cyl4"], l("Glühkerzen", "Glow plugs"),
    [
      l("Widerstand jeder Glühkerze messen.", "Measure resistance of each glow plug."),
      l("Glühzeitsteuergerät und Leitungen prüfen.", "Check glow control unit and wiring."),
    ]),
  P0401: g(["egr"], l("Abgasrückführung (AGR)", "Exhaust gas recirculation (EGR)"),
    [
      l("AGR-Ventil mit Stellglieddiagnose prüfen.", "Test the EGR valve with actuator diagnosis."),
      l("AGR-Kühler und Kanäle auf Verkokung prüfen.", "Check EGR cooler and passages for carbon."),
    ]),
  P0420: g(["cat"], l("Katalysator", "Catalytic converter"),
    [
      l("Lambdasonden-Signale vor/nach Kat vergleichen.", "Compare O2 signals before/after the catalyst."),
      l("Abgasanlage auf Undichtheit prüfen.", "Check the exhaust for leaks."),
    ]),
  P0130: g(["lambda"], l("Lambdasonde vor Kat", "Upstream O2 sensor"),
    [
      l("Heizung und Signal der Sonde prüfen.", "Check sensor heater and signal."),
      l("Stecker und Leitungen prüfen.", "Check connector and wiring."),
    ]),
  P2002: g(["dpf"], l("Dieselpartikelfilter", "Diesel particulate filter"),
    [
      l("Differenzdruck am DPF ablesen.", "Read DPF differential pressure."),
      l("Differenzdrucksensor und Schläuche prüfen.", "Check the differential pressure sensor and hoses."),
      l("Bei hoher Beladung Service-Regeneration starten.", "If heavily loaded, run a service regeneration."),
    ]),
  P2463: g(["dpf"], l("Dieselpartikelfilter (Ruß)", "Diesel particulate filter (soot)"),
    [
      l("Rußmasse ablesen.", "Read soot mass."),
      l("Service-Regeneration unter Aufsicht starten.", "Run a supervised service regeneration."),
      l("Ursache für Rußeintrag suchen (Injektoren, AGR, Kurzstrecke).", "Find the cause of soot (injectors, EGR, short trips)."),
    ]),
  P20EE: g(["adblue", "scr"], l("SCR-Katalysator und AdBlue", "SCR catalyst and AdBlue"),
    [
      l("AdBlue-Qualität und Füllstand prüfen.", "Check AdBlue quality and level."),
      l("Dosierventil auf Kristallisation prüfen.", "Check the dosing valve for crystals."),
      l("NOx-Sensoren vor und nach SCR vergleichen.", "Compare NOx sensors before and after SCR."),
    ]),
  P0455: g(["fueltank"], l("Tankentlüftung", "Evaporative system"),
    [
      l("Tankdeckel und Dichtung prüfen.", "Check fuel cap and seal."),
      l("Rauchtest am Tankentlüftungssystem.", "Smoke test the EVAP system."),
    ]),
  P0117: g(["cooling"], l("Kühlmitteltemperatursensor", "Coolant temperature sensor"),
    [
      l("Sensor und Stecker prüfen.", "Check sensor and connector."),
      l("Messwert mit tatsächlicher Temperatur vergleichen.", "Compare reading with actual temperature."),
    ]),
  P0128: g(["cooling"], l("Thermostat, Kühlkreislauf", "Thermostat, cooling circuit"),
    [
      l("Aufwärmkurve aufzeichnen.", "Record warm-up curve."),
      l("Thermostat prüfen und ggf. tauschen.", "Check and replace the thermostat if needed."),
    ]),
  P0700: g(["gearbox"], l("Getriebe", "Transmission"),
    [
      l("Fehlerspeicher des Getriebesteuergeräts auslesen.", "Read the transmission ECU fault memory."),
      l("Ölstand und Ölzustand prüfen.", "Check oil level and condition."),
    ]),
};

const TAGS: [string, FaultGuide][] = [
  ["battery", battery], ["voltage", battery], ["can", can], ["communication", can],
  ["rail", CODES.P0087], ["maf", CODES.P0101], ["boost", CODES.P0299], ["egr", CODES.P0401], ["dpf", CODES.P2463], ["adblue", CODES.P20EE],
  ["cat", CODES.P0420], ["lambda", CODES.P0130], ["cooling", CODES.P0128], ["evap", CODES.P0455], ["timing", CODES.P0016], ["transmission", CODES.P0700],
];

const ECU_ZONE: Partial<Record<EcuSystem, [string, L]>> = {
  engine: ["engine", l("Motor", "Engine")], transmission: ["gearbox", l("Getriebe", "Transmission")],
  abs: ["abs", l("ABS/ESP-Hydraulikeinheit", "ABS/ESC unit")], airbag: ["airbag", l("Airbag-Steuergerät", "Airbag module")],
  body: ["bcm", l("Bordnetzsteuergerät", "Body control module")], instrument: ["cluster", l("Kombiinstrument", "Instrument cluster")],
  climate: ["climate", l("Klimabedienteil", "Climate control")], gateway: ["gateway", l("Gateway", "Gateway")],
  steering: ["steering", l("Lenkung", "Steering")], adas: ["radar", l("Radarsensor vorn", "Front radar")],
};

export function faultGuide(code: string, tags: string[] = [], system?: EcuSystem): FaultGuide {
  if (CODES[code]) return CODES[code];
  const cyl = tags.find(t => /^cyl\d$/.test(t));
  if (cyl && tags.includes("misfire")) return misfire(+cyl.slice(3));
  if (cyl && tags.includes("injector")) return injector(+cyl.slice(3));
  for (const [t, gd] of TAGS) if (tags.includes(t)) return gd;
  const z = system ? ECU_ZONE[system] : undefined;
  return g([z?.[0] ?? "engine"], z?.[1] ?? l("Motorraum", "Engine bay"),
    [
      l("Fehlerbeschreibung im Reparaturleitfaden des Herstellers nachschlagen.", "Look up the fault in the manufacturer's repair manual."),
      l("Stecker, Leitungen und Versorgung des Bauteils prüfen.", "Check connectors, wiring and supply of the component."),
      l("Fehler löschen und nach Probefahrt erneut auslesen.", "Clear the fault and re-read it after a test drive."),
    ]);
}
