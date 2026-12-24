/**
 * Zentrale Schnittstellen der Plattform.
 * UI, KI-Engine, Fahrzeugdatenbank und Hardware kennen sich nur über diese Typen.
 */
import type { L, Lang } from "./lang";

// ---------- Hardware ----------

/** Was ein Adapter-Treiber technisch kann. Funktionen werden danach freigeschaltet. */
export type Capability =
  | "obd2"            // SAE J1979 Modi 01–0A
  | "obd2.clear"      // Modus 04
  | "voltage"         // Bordspannung messen (AT RV o. ä.)
  | "uds.read"        // ISO 14229 ReadDataByIdentifier / ReadDTCInformation
  | "uds.write"       // WriteDataByIdentifier
  | "uds.routine"     // RoutineControl (Servicefunktionen, Anlernen)
  | "uds.security"    // SecurityAccess (Seed/Key)
  | "uds.flash"       // RequestDownload/TransferData (Programmierung)
  | "canfd"
  | "doip";

export type AdapterKind = "elm327-ble" | "elm327-serial" | "simulator" | "j2534" | "doip";

export type AdapterState = "disconnected" | "connecting" | "connected" | "error";

export interface AdapterInfo {
  kind: AdapterKind;
  name: string;
  firmware?: string;
  protocol?: string; // z. B. "ISO 15765-4 CAN 11/500"
  isDemo: boolean;   // true = Simulator, in der UI immer sichtbar gekennzeichnet
}

/** Ein Diagnose-Adapter. Jeder Treiber (ELM327, J2534, DoIP, Simulator) implementiert dies. */
export interface DiagnosticAdapter {
  readonly info: AdapterInfo;
  readonly capabilities: ReadonlySet<Capability>;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  /** Fahrzeug am Adapter suchen. Fehlt die Methode, ist das Fahrzeug nach connect() erreichbar. */
  findVehicle?(): Promise<boolean>;
  /** Rohe OBD-II-Anfrage, z. B. [0x01, 0x0C]. Antwort ohne Service-Echo, je Steuergerät. */
  obdRequest(payload: number[]): Promise<EcuResponse[]>;
  /** UDS-Anfrage an eine bestimmte Steuergeräte-Adresse. Nur wenn "uds.read" o. ä. vorhanden. */
  udsRequest?(ecu: EcuAddress, payload: number[]): Promise<number[]>;
  /** Steuergeräte, die bei der Fahrzeugsuche geantwortet haben und direkt gefragt werden können, Motor zuerst. */
  responding?(): EcuAddress[];
  readVoltage?(): Promise<number>;
  /** Der Adapter verliert viele Anfragen (gemessen); Lesen dauert länger. */
  readonly lossy?: boolean;
}

export interface EcuResponse {
  header: string; // z. B. "7E8"
  data: number[];
}

export interface EcuAddress {
  tx: number; // Anfrage-ID, z. B. 0x7E0
  rx: number; // Antwort-ID, z. B. 0x7E8
}

// ---------- Fahrzeug ----------

export interface Vehicle {
  id: string;
  vin?: string;
  make: string;
  model: string;
  year?: number;
  engine?: string;      // z. B. "2.0 TDI 110 kW"
  engineCode?: string;  // z. B. "DFGA"
  gearbox?: string;     // z. B. "DQ381"
  fuel?: "petrol" | "diesel" | "hybrid" | "ev" | "lpg";
  mileageKm?: number;
  plate?: string;
  customerId?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  email?: string;
}

// ---------- Steuergeräte & Fehler ----------

export type EcuSystem =
  | "engine" | "transmission" | "abs" | "airbag" | "body" | "comfort" | "climate"
  | "immobilizer" | "steering" | "battery" | "adas" | "hv" | "gateway" | "instrument" | "other";

export interface EcuNode {
  id: string;
  name: string;
  system: EcuSystem;
  address?: EcuAddress;
  partNumber?: string;
  softwareVersion?: string;
  hardwareVersion?: string;
  status: "ok" | "fault" | "no-response" | "not-scanned";
  dtcs: Dtc[];
}

export type DtcStatus = "active" | "pending" | "stored" | "permanent";

export interface Dtc {
  code: string;          // z. B. "P0301"
  ecuId: string;
  status: DtcStatus;
  description?: string;
  freezeFrame?: Record<string, number | string>;
  occurrences?: number;
}

// ---------- Live-Daten ----------

export interface LiveParamDef {
  id: string;       // z. B. "rpm"
  pid?: number;     // Mode-01-PID
  name: L;
  unit: string;
  min: number;
  max: number;
}

export interface LiveSample {
  id: string;
  value: number;
  t: number; // ms
}

// ---------- Funktionen (Service / Codierung / Anlernen) ----------

export type FunctionCategory = "service" | "injection" | "adaption" | "coding" | "programming";

/** Wer darf was. Sicherheitsrelevante Systeme erfordern "master". */
export type Role = "mechanic" | "technician" | "master" | "admin";

export interface FunctionDef {
  id: string;
  category: FunctionCategory;
  system: EcuSystem;
  name: L;
  summary: L;
  requires: Capability[];
  minRole: Role;
  safetyCritical: boolean;
  minVoltage: number;
  /** Für welche Hersteller ein Datenpaket vorliegt. "*" = generisch über OBD. */
  dataPackages: string[];
  steps: ProcedureStep[];
  inputs?: FunctionInput[];
}

export interface FunctionInput {
  id: string;
  label: L;
  pattern?: string;       // Regex als String, z. B. für IMA-Codes
  perCylinder?: boolean;
}

export type ProcedureStepKind = "check" | "backup" | "instruction" | "execute" | "verify" | "log";

export interface ProcedureStep {
  kind: ProcedureStepKind;
  text: L;
  /** UDS-Nutzlast als Hex-Vorlage, z. B. "31 01 {routine}" – wird vom Datenpaket gefüllt. */
  uds?: string;
}

/** Ergebnis der Freigabeprüfung: warum etwas (nicht) ausführbar ist. */
export interface Availability {
  available: boolean;
  reasons: L[];
}

// ---------- KI ----------

export interface DiagnosisCase {
  vehicle: Vehicle;
  symptom?: string;
  ecus: EcuNode[];
  live: Record<string, number>;
  voltage?: number;
}

export interface Cause {
  title: string;
  probability: number; // 0..1
  reasoning: string;
}

export interface TestStep {
  step: string;
  tool?: string;
  expected?: string;
}

export interface ReferenceValue {
  parameter: string;
  value: string;
  source: string; // "Keine lizenzierte Quelle hinterlegt" wenn unbekannt
}

/** Die neun Teile des Befunds aus dem Auftrag. */
export interface DiagnosisReport {
  summary: string;
  mostLikelyCause: string;
  technicalExplanation: string;
  causes: Cause[];
  testPlan: TestStep[];
  tools: string[];
  referenceValues: ReferenceValue[];
  repair: string;
  verification: string;
  correlations: string[]; // Zusammenhänge über Steuergeräte hinweg
  engine: "rules" | "claude";
  createdAt: number;
}

export interface AiProvider {
  readonly id: "rules" | "claude";
  analyze(c: DiagnosisCase, lang: Lang): Promise<DiagnosisReport>;
  chat?(history: ChatMessage[], c: DiagnosisCase | null, lang: Lang): Promise<string>;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

// ---------- Protokoll & Historie ----------

export interface AuditEntry {
  id: string;
  t: number;
  user: string;
  role: Role;
  vehicleId?: string;
  action: string;
  detail: string;
  before?: string;
  after?: string;
  result: "ok" | "aborted" | "failed" | "blocked";
}

export interface Session {
  id: string;
  vehicleId: string;
  t: number;
  ecus: EcuNode[];
  report?: DiagnosisReport;
  notes?: string;
  demo: boolean;
}

export type { Lang };
