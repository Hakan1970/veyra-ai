/**
 * Katalog der Service-, Anlern-, Codier- und Programmierfunktionen.
 * Jede Funktion beschreibt, was sie braucht (Adapter-Fähigkeiten, Rolle, Spannung, Datenpaket)
 * und aus welchen Schritten sie besteht. Ausgeführt wird sie vom ProcedureRunner.
 */
import type { Capability, EcuSystem, FunctionCategory, FunctionDef, ProcedureStep, Role } from "../core/types";

type L = { de: string; en: string };
const l = (de: string, en: string): L => ({ de, en });

const STD_STEPS = (exec: L, uds: string, verify: L): ProcedureStep[] => [
  { kind: "check", text: l("Zündung an, Motor aus, Bordspannung prüfen", "Ignition on, engine off, check supply voltage") },
  { kind: "backup", text: l("Aktuelle Werte des Steuergeräts sichern", "Back up current control unit values") },
  { kind: "execute", text: exec, uds },
  { kind: "verify", text: verify },
  { kind: "log", text: l("Eingriff protokollieren", "Log the operation") },
];

function fn(
  id: string, category: FunctionCategory, system: EcuSystem, name: L, summary: L,
  opts: { requires?: Capability[]; role?: Role; critical?: boolean; volt?: number; pkgs?: string[]; steps?: ProcedureStep[]; inputs?: FunctionDef["inputs"] } = {},
): FunctionDef {
  return {
    id, category, system, name, summary,
    requires: opts.requires ?? ["uds.routine"],
    minRole: opts.role ?? "mechanic",
    safetyCritical: opts.critical ?? false,
    minVoltage: opts.volt ?? 12.2,
    dataPackages: opts.pkgs ?? ["VAG"],
    steps: opts.steps ?? STD_STEPS(l("Routine im Steuergerät starten", "Start routine in control unit"), "31 01 {routine}", l("Ergebnis der Routine lesen", "Read routine result")),
    inputs: opts.inputs,
  };
}

export const FUNCTIONS: FunctionDef[] = [
  // --- Service ---
  fn("oil-reset", "service", "instrument", l("Ölservice zurücksetzen", "Oil service reset"), l("Serviceintervall nach Ölwechsel zurückstellen", "Reset the service interval after an oil change"), { requires: ["uds.write"] }),
  fn("inspection-reset", "service", "instrument", l("Inspektion zurücksetzen", "Inspection reset"), l("Inspektionsintervall zurückstellen", "Reset the inspection interval"), { requires: ["uds.write"] }),
  fn("epb", "service", "abs", l("Elektronische Parkbremse", "Electronic parking brake"), l("Bremsbeläge hinten wechseln: Service-Modus öffnen und schließen", "Rear pad change: open and close service mode"), { role: "technician", critical: true,
    steps: [
      { kind: "check", text: l("Fahrzeug gesichert, Zündung an, Bremse gelöst", "Vehicle secured, ignition on, brake released") },
      { kind: "execute", text: l("Bremssattel in Wechselposition fahren", "Retract calipers to service position"), uds: "31 01 {open}" },
      { kind: "instruction", text: l("Beläge wechseln, dann fortfahren", "Replace pads, then continue") },
      { kind: "execute", text: l("Bremssattel zustellen und Grundeinstellung", "Close calipers and run basic setting"), uds: "31 01 {close}" },
      { kind: "verify", text: l("Parkbremse dreimal betätigen, Fehlerspeicher prüfen", "Apply parking brake three times, check fault memory") },
      { kind: "log", text: l("Eingriff protokollieren", "Log the operation") },
    ] }),
  fn("sas", "service", "steering", l("Lenkwinkelsensor kalibrieren", "Steering angle sensor calibration"), l("Nach Achsvermessung oder Lenkungsarbeiten", "After alignment or steering work"), { role: "technician", critical: true }),
  fn("battery", "service", "battery", l("Batterie anlernen", "Battery registration"), l("Neue Batterie im Energiemanagement registrieren", "Register a new battery with energy management"), { requires: ["uds.write"] ,
    inputs: [{ id: "ah", label: l("Kapazität (Ah)", "Capacity (Ah)"), pattern: "^\\d{2,3}$" }, { id: "type", label: l("Typ (AGM/EFB)", "Type (AGM/EFB)"), pattern: "^(AGM|EFB|agm|efb)$" }] }),
  fn("dpf-regen", "service", "engine", l("DPF-Regeneration", "DPF regeneration"), l("Stand-Regeneration nach Herstellervorgabe", "Stationary regeneration per manufacturer procedure"), { role: "technician", volt: 12.5 }),
  fn("adblue", "service", "engine", l("AdBlue-Systemdiagnose", "AdBlue system check"), l("Dosierventil, Pumpe und NOx-Sensoren prüfen", "Test dosing valve, pump and NOx sensors")),
  fn("tpms", "service", "abs", l("Reifendruckkontrolle anlernen", "TPMS relearn"), l("Reifendrücke speichern bzw. Sensoren anlernen", "Store pressures or relearn sensors")),
  fn("coolant-bleed", "service", "engine", l("Kühlmittel entlüften", "Coolant bleeding"), l("Elektrische Wasserpumpe und Ventile ansteuern", "Drive electric pump and valves")),
  fn("throttle", "adaption", "engine", l("Drosselklappe anlernen", "Throttle body adaption"), l("Grundeinstellung nach Reinigung oder Tausch", "Basic setting after cleaning or replacement")),
  fn("hv-service", "service", "hv", l("Hochvolt-Service", "High-voltage service"), l("Spannungsfreiheit herstellen und prüfen", "De-energize and verify the HV system"), { role: "master", critical: true, pkgs: [] }),

  // --- Einspritzsystem ---
  fn("injector-coding", "injection", "engine", l("Injektor-Codierung", "Injector coding"), l("IMA/IQA-Korrekturwerte je Zylinder schreiben", "Write IMA/IQA correction codes per cylinder"), {
    requires: ["uds.write", "uds.security"], role: "technician", volt: 12.5,
    inputs: [{ id: "ima", label: l("IMA-Code", "IMA code"), pattern: "^[A-Z0-9]{6,7}$", perCylinder: true }],
    steps: [
      { kind: "check", text: l("Zündung an, Motor aus, Spannung ≥ 12,5 V", "Ignition on, engine off, voltage ≥ 12.5 V") },
      { kind: "backup", text: l("Bisherige IMA-Codes aller Zylinder sichern", "Back up existing IMA codes for all cylinders"), uds: "22 06 10..13" },
      { kind: "execute", text: l("Sicherheitszugang und neue Codes schreiben", "Security access and write new codes"), uds: "27 03 / 2E 06 1x" },
      { kind: "verify", text: l("Codes gegenlesen", "Read back codes"), uds: "22 06 1x" },
      { kind: "execute", text: l("Mengenadaption zurücksetzen", "Reset quantity adaption"), uds: "31 01 {reset}" },
      { kind: "log", text: l("Alte und neue Codes protokollieren", "Log old and new codes") },
    ] }),
  fn("injector-learn", "injection", "engine", l("Injektor-Anlernung", "Injector learning"), l("Nullmengenkalibrierung nach Tausch", "Zero quantity calibration after replacement"), { role: "technician" }),
  fn("hpp", "injection", "engine", l("Hochdruckpumpe prüfen", "High-pressure pump test"), l("Raildruck-Sollwert/Istwert unter Last", "Rail pressure setpoint vs. actual under load"), { requires: ["uds.read"] }),
  fn("quantity-correction", "injection", "engine", l("Mengenkorrektur anzeigen", "Show quantity correction"), l("Laufruhe- und Mengenkorrekturwerte je Zylinder", "Balance and quantity correction per cylinder"), { requires: ["uds.read"] }),

  // --- Anlernen / Adaption ---
  fn("egr", "adaption", "engine", l("AGR-Ventil anlernen", "EGR valve adaption"), l("Anschläge des AGR-Ventils lernen", "Learn EGR valve end stops")),
  fn("lambda", "adaption", "engine", l("Lambdasonde anlernen", "Oxygen sensor adaption"), l("Adaptionswerte nach Sondentausch zurücksetzen", "Reset adaption after sensor replacement")),
  fn("crank", "adaption", "engine", l("Kurbelwellengeber anlernen", "Crankshaft sensor relearn"), l("Zahnfehler des Geberrads lernen", "Learn tone wheel tooth errors")),
  fn("gearbox-adapt", "adaption", "transmission", l("Getriebe adaptieren", "Transmission adaption"), l("Schaltpunkte und Kupplungen neu lernen", "Relearn shift points and clutches"), { role: "technician" }),
  fn("clutch", "adaption", "transmission", l("Kupplung anlernen", "Clutch learning"), l("Kupplungsgreifpunkt lernen (DSG)", "Learn clutch bite point (DSG)"), { role: "technician" }),
  fn("gear-oil", "service", "transmission", l("Getriebeöl-Service", "Transmission oil service"), l("Ölstandsprüfung bei Solltemperatur", "Oil level check at target temperature")),

  // --- Codierung ---
  fn("coding-comfort", "coding", "body", l("Komfortfunktionen codieren", "Comfort coding"), l("Bits im Codierwort des Bordnetzsteuergeräts ändern", "Change bits in the body control coding word"), {
    requires: ["uds.read", "uds.write", "uds.security"], role: "technician" }),
  fn("start-stop", "coding", "engine", l("Start-Stopp Standard", "Start-stop default"), l("Speicherung des letzten Zustands", "Remember last state"), { requires: ["uds.write"], role: "technician" }),
  fn("airbag-coding", "coding", "airbag", l("Airbag codieren", "Airbag coding"), l("Beifahrerabschaltung, Seitenairbags", "Passenger deactivation, side airbags"), { requires: ["uds.write", "uds.security"], role: "master", critical: true }),
  fn("immo", "coding", "immobilizer", l("Wegfahrsperre / Schlüssel", "Immobilizer / keys"), l("Schlüssel anlernen – nur mit SERMI-Zulassung", "Key learning – SERMI approval required"), { requires: ["uds.write", "uds.security"], role: "master", critical: true, pkgs: [] }),
  fn("adas-cal", "adaption", "adas", l("Radar/Kamera kalibrieren", "Radar/camera calibration"), l("Statische Kalibrierung mit Justagetafel", "Static calibration with target board"), { role: "master", critical: true }),

  // --- Programmierung ---
  fn("flash", "programming", "engine", l("Steuergerät programmieren", "Control unit programming"), l("Software-Update mit Herstellerdatei", "Software update with OEM file"), {
    requires: ["uds.flash", "uds.security"], role: "master", critical: true, volt: 13.0, pkgs: [] }),
];

export const functionById = (id: string) => FUNCTIONS.find(f => f.id === id);
