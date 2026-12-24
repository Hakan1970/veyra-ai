/**
 * Anwendungszustand und Aktionen. Die Views lesen nur hieraus; alle Hardware-, KI- und Datenzugriffe
 * laufen über die Module in core/, hardware/, ai/, safety/ und store/.
 */
import type { AiProvider, ChatMessage, DiagnosisReport, DiagnosticAdapter, EcuNode, FunctionDef, Lang, Vehicle } from "../core/types";
import { clearDtcs, readLive, readVin, type VinSearch, scan, supportedPids } from "../core/diagnostics";
import { logError, logInfo, logWarn } from "./log";
import { BleTransport, SerialTransport, bleSupported, rankBleDevices, serialSupported, type BleFound } from "../hardware/transport";
import { Elm327Adapter } from "../hardware/elm327";
import { J2534Adapter, j2534Bridge, type J2534Device } from "../hardware/j2534";
import { SIM_VIN, SimulatorAdapter } from "../hardware/simulator";
import { RuleEngine } from "../ai/rules";
import { ClaudeProvider } from "../ai/claude";
import { LocalRepository, uid, type Db } from "../store/store";
import { UI, type Key } from "./i18n";
import { errorText, l, tr, TextError, type L } from "../core/lang";
import { decodeVin } from "../data/vin";
import { MAKES, MODELS } from "../data/vehicles";
import { ProcedureRunner, availability, newAudit, roleAllows, type StepState } from "../safety/guard";
import { SID, checkResponse, readDid, writeDid } from "../protocol/uds";
import { PIDS } from "../protocol/obd2";

export type Route = "home" | "vehicle" | "diag" | "ai" | "service" | "coding" | "history" | "settings";
export const ROUTES: Route[] = ["home", "vehicle", "diag", "ai", "service", "coding", "history", "settings"];

export interface RunState {
  fn: FunctionDef;
  inputs: Record<string, string>;
  steps: { state: StepState; note?: string }[];
  phase: "setup" | "running" | "done" | "failed";
  ack: boolean;
  confirmText?: string;
  confirmResolve?: (ok: boolean) => void;
  voltage?: number;
}

export type Modal =
  | { kind: "connect" }
  | { kind: "run"; run: RunState }
  | { kind: "confirm"; text: string; onOk: () => void }
  | { kind: "report"; sessionId: string };

export class Controller {
  repo = new LocalRepository();
  db: Db = this.repo.load();
  adapter?: DiagnosticAdapter;
  adapterState: "disconnected" | "connecting" | "connected" | "error" = "disconnected";
  adapterError = "";
  voltage?: number;
  vehicleId?: string;
  ecus: EcuNode[] = [];
  scanProgress?: { n: number; total: number; name: string };
  report?: DiagnosisReport;
  aiBusy = false;
  aiNote = "";
  symptom = "";
  live: Record<string, number[]> = {};
  /** Zeitpunkt des letzten Messwerts je Parameter. */
  liveAt: Record<string, number> = {};
  liveSel = ["rpm", "ect", "volt", "rail", "maf", "load"];
  liveOn = false;
  supported?: Set<number>;
  chat: ChatMessage[] = [];
  chatBusy = false;
  route: Route = "home";
  diagTab: "ecus" | "dtc" | "live" = "ecus";
  modal?: Modal;
  toast = "";
  coding?: { ecuId: string; bytes: number[]; original: number[]; did: number };
  vehicleDraft: Partial<Vehicle> = {};
  makeFilter: "all" | "eu" | "asia" | "usa" = "all";
  makeQuery = "";
  openFault = "";
  modelQuery = "";
  /** Modell-Leiste der zuletzt gezeigten Marke (Index → Modell). */
  modelStrip: { name: string; years: string; qid?: string; file?: string; category?: string }[] = [];
  historyTab: "sessions" | "audit" | "vehicles" = "sessions";
  /** Verbindung Adapter–Fahrzeug, unabhängig von der Verbindung zum Adapter. */
  link: "none" | "searching" | "ok" = "none";
  /** Funkverbindung unterbrochen, wird gerade neu aufgebaut. */
  reconnecting = false;
  /** Gefundene Bluetooth-Geräte, solange die Auswahl offen ist (nur Windows-App). */
  bleDevices?: BleFound[];
  /** FIN wird gerade gelesen. */
  vinBusy = false;
  /** Registrierte J2534-Treiber, solange die Auswahl offen ist (nur Windows-App). */
  j2534Devices?: J2534Device[];
  private opening?: DiagnosticAdapter;
  private attempt = 0;
  private timers: number[] = [];
  onChange: (scope?: "all" | "live" | "volt" | "modal") => void = () => {};

  constructor() {
    (window as any).veyraDesktop?.onBleDevices?.((list: { id: string; name: string }[]) => this.setBleDevices(list));
  }

  get lang(): Lang { return this.db.settings.lang; }
  /** Feste Oberflächentexte per Schlüssel, Textpaare (tr) und Texte direkt an Ort und Stelle (l). */
  t = (k: Key) => tr(UI[k], this.lang);
  tr = (x: L) => tr(x, this.lang);
  l = (de: string, en: string, ...p: NonNullable<L["p"]>) => tr(l(de, en, ...p), this.lang);
  get vehicle() { return this.db.vehicles.find(v => v.id === this.vehicleId); }
  get isDemo() { return !!this.adapter?.info.isDemo; }
  get faultCount() { return this.ecus.reduce((s, e) => s + e.dtcs.length, 0); }
  get sandboxed() { try { return window.self !== window.top; } catch { return true; } }

  save() { this.repo.save(this.db); }
  set<K extends keyof this>(k: K, v: this[K], scope: "all" | "modal" = "all") { this[k] = v; this.onChange(scope); }
  notify(msg: string) { logInfo("Meldung", msg); this.toast = msg; this.onChange(); setTimeout(() => { if (this.toast === msg) { this.toast = ""; this.onChange(); } }, 3500); }

  // ---------- Fahrzeugfotos (Wikimedia Commons) ----------

  /** Modell aus der Leiste übernehmen (nur auswählen, keine Zusatzansicht). */
  pickModel(i: number) {
    const m = this.modelStrip[i];
    if (!m) return;
    this.vehicleDraft = { ...this.vehicleDraft, model: m.name, engine: undefined };
    this.onChange();
  }

  // ---------- Adapter ----------

  canBle() { return bleSupported(); }
  canSerial() { return serialSupported(); }
  canJ2534() { return !!j2534Bridge(); }

  /** Registrierte J2534-Treiber suchen: genau einen gleich verbinden, bei mehreren auswählen lassen. */
  async chooseJ2534(): Promise<void> {
    await this.disconnect();
    const my = this.attempt;
    this.adapterState = "connecting";
    this.adapterError = "";
    this.onChange("modal");
    const list = await j2534Bridge()!.list().catch(e => { logError("Adapter", "J2534-Treiberliste nicht lesbar:", e); return [] as J2534Device[]; });
    if (my !== this.attempt) return;
    logInfo("Adapter", `J2534-Treiber gefunden: ${list.map(d => d.name).join(", ") || "keiner"}`);
    if (list.length === 1) return this.connect("j2534", list[0]);
    if (list.length) {
      this.adapterState = "disconnected";
      this.j2534Devices = list;
    } else {
      this.adapterState = "error";
      this.adapterError = this.l("Auf diesem PC ist kein J2534-Treiber (API 04.04) installiert. Bitte zuerst den Treiber des Adapterherstellers installieren.", "No J2534 driver (API 04.04) is installed on this PC. Please install the adapter manufacturer's driver first.");
    }
    this.onChange("modal");
  }

  pickJ2534(id: string) {
    const d = this.j2534Devices?.find(x => String(x.id) === id);
    if (d) this.connect("j2534", d);
  }

  async connect(kind: "ble" | "usb" | "demo" | "j2534", device?: J2534Device): Promise<void> {
    if (kind === "j2534" && !device) return this.chooseJ2534();
    await this.disconnect();
    const my = this.attempt;
    this.adapterState = "connecting";
    this.adapterError = "";
    this.onChange("modal");
    const a = kind === "demo" ? new SimulatorAdapter()
      : kind === "j2534" ? new J2534Adapter(j2534Bridge()!, device!)
      : kind === "ble" ? new Elm327Adapter(new BleTransport(), "elm327-ble")
      : new Elm327Adapter(new SerialTransport(), "elm327-serial");
    this.opening = a;
    try {
      if (a instanceof J2534Adapter) a.onLost(r => this.lost(a, r));
      if (a instanceof Elm327Adapter) {
        a.onLost(r => this.lost(a, r));
        a.onLink(up => { if (this.adapter === a) { this.reconnecting = !up; this.onChange(); } });
      }
      await a.connect();
      if (my !== this.attempt) return;
      this.opening = undefined;
      this.adapter = a;
      this.adapterState = "connected";
      this.modal = undefined;
      logInfo("Adapter", `Verbunden: ${a.info.name}`, a.info.firmware ?? "");
    } catch (e) {
      await a.disconnect().catch(() => {}); // Port freigeben, sonst schlägt der nächste Versuch fehl
      if (my !== this.attempt) return; // inzwischen abgebrochen oder neu gestartet
      this.opening = undefined;
      this.bleDevices = undefined;
      const err = e as Error;
      if (/adapter not available/i.test(err.message)) {
        logError("Adapter", "Bluetooth nicht verfügbar:", e);
        this.adapterState = "error";
        this.adapterError = this.l("Bluetooth ist an diesem Gerät ausgeschaltet oder nicht vorhanden.", "Bluetooth is switched off or not available on this device.");
      } else if (err.name === "NotFoundError" || /No port selected|User cancelled/i.test(err.message)) {
        logInfo("Adapter", "Auswahl abgebrochen");
        this.adapterState = "disconnected";
      } else {
        logError("Adapter", "Verbindung fehlgeschlagen:", e);
        this.adapterState = "error";
        this.adapterError = errorText(e, this.lang);
      }
      this.onChange();
      return;
    }
    await this.searchVehicle();
  }

  /** Fahrzeug am verbundenen Adapter suchen. Bleibt es stumm, bleibt der Adapter trotzdem verbunden. */
  async searchVehicle() {
    const a = this.adapter;
    if (!a || this.link === "searching") return;
    this.stopTimers();
    this.liveOn = false;
    this.live = {}; // Werte eines anderen Fahrzeugs nicht weiter zeigen
    this.liveAt = {};
    this.link = "searching";
    this.onChange();
    let found = false;
    try {
      this.voltage = await a.readVoltage?.().catch(e => { logWarn("Adapter", "Spannung nicht lesbar:", e); return undefined; });
      if (this.adapter !== a) return;
      if (this.voltage !== undefined) logInfo("Adapter", `Bordspannung ${this.voltage} V`);
      this.onChange();
      found = a.findVehicle ? await a.findVehicle() : true;
    } catch (e) {
      logError("Adapter", "Fahrzeugsuche abgebrochen:", e);
    }
    if (this.adapter !== a) return; // getrennt oder endgültig abgerissen
    this.link = found ? "ok" : "none";
    this.supported = undefined;
    if (!found) logWarn("Adapter", "Adapter verbunden, Fahrzeug antwortet nicht");
    this.startVoltage();
    if (a.info.isDemo) this.ensureDemoVehicle();
    else if (found) await this.autoIdentify();
    if (this.adapter !== a) return;
    if (found) this.supported = await supportedPids(a).catch(e => { logWarn("Adapter", "Unterstützte PIDs nicht lesbar:", e); return undefined; });
    this.onChange();
  }

  /** Vor Scan und Live-Daten: ist das Fahrzeug erreichbar? */
  private vehicleReady() {
    if (this.link === "ok") return true;
    this.notify(this.link === "searching" ? this.t("searchingVehicle") : this.t("vehicleSilent"));
    return false;
  }

  /** Verbindung endgültig weg: aufräumen und deutlich melden. */
  private lost(a: DiagnosticAdapter, reason: L) {
    if (this.adapter !== a) return;
    this.reset();
    a.disconnect().catch(() => {});
    this.adapterState = "error";
    this.adapterError = this.tr(reason);
    this.notify(this.l("Adapter getrennt: {0}. Bitte neu verbinden.", "Adapter lost: {0}. Please reconnect.", reason));
  }

  private stopTimers() {
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];
  }

  private reset() {
    this.stopTimers();
    this.liveOn = false;
    this.adapter = undefined;
    this.opening = undefined;
    this.link = "none";
    this.reconnecting = false;
    this.voltage = undefined;
  }

  /** Trennen; bricht auch einen laufenden Verbindungsversuch ab. */
  async disconnect() {
    this.attempt++;
    if (this.bleDevices) this.pickBle("");
    this.j2534Devices = undefined;
    const open = [this.adapter, this.opening];
    this.reset();
    this.adapterState = "disconnected";
    for (const a of open) await a?.disconnect().catch(() => {});
    this.onChange();
  }

  // ---------- Bluetooth-Auswahl der Windows-App ----------

  private setBleDevices(list: { id: string; name: string }[]) {
    if (this.adapterState !== "connecting") return;
    const next = rankBleDevices(list);
    // Nur bei echter Änderung neu zeichnen, sonst geht ein Klick auf die Liste verloren.
    if (this.bleDevices && JSON.stringify(next) === JSON.stringify(this.bleDevices)) return;
    this.bleDevices = next;
    this.modal = { kind: "connect" };
    this.onChange("modal");
  }

  /** Leere id = Auswahl abbrechen. */
  pickBle(id: string) {
    this.bleDevices = undefined;
    (window as any).veyraDesktop?.pickBle?.(id);
    this.onChange("modal");
  }

  private startVoltage() {
    let busy = false;
    const tick = async () => {
      const a = this.adapter;
      if (!a?.readVoltage || this.liveOn || busy || this.reconnecting) return;
      busy = true;
      try {
        const v = await a.readVoltage();
        if (this.adapter === a) { this.voltage = v; this.onChange("volt"); }
      } catch (e) { logWarn("Adapter", "Spannung nicht lesbar:", e); }
      busy = false;
    };
    tick();
    this.timers.push(window.setInterval(tick, 2500));
  }

  setCharger(on: boolean) {
    if (this.adapter instanceof SimulatorAdapter) { this.adapter.charger = on; this.onChange("modal"); }
  }

  // ---------- Fahrzeug ----------

  private ensureDemoVehicle() {
    let v = this.db.vehicles.find(x => x.vin === SIM_VIN);
    if (!v) {
      let c = this.db.customers.find(x => x.name === "Demo-Kunde");
      if (!c) { c = { id: uid(), name: "Demo-Kunde", phone: "0711 555 0100" }; this.db.customers.push(c); }
      v = { id: uid(), vin: SIM_VIN, make: "vw", model: "Golf VIII", year: 2021, engine: "2.0 TDI 110 kW", engineCode: "DTTA", gearbox: "DQ381", fuel: "diesel", mileageKm: 84210, plate: "S-KD 2021", customerId: c.id };
      this.db.vehicles.push(v);
      this.save();
    }
    this.selectVehicle(v.id);
  }

  /** FIN nach dem Verbinden lesen. Klappt es nicht gleich, im Hintergrund noch einige Male versuchen. */
  private async autoIdentify() {
    const a = this.adapter;
    if (!a) return;
    const from = this.route;
    const search: VinSearch = { refused: new Set(), silent: new Map(), stop: () => this.adapter !== a || this.liveOn || !!this.scanProgress };
    const vin = await this.fetchVin({ ...search, ms: 40000 });
    if (this.adapter !== a) return;
    // Wer inzwischen selbst weitergemacht hat, wird nicht auf eine andere Seite geholt.
    const mayMove = this.route === from && !this.modal && !this.vehicle && !this.vehicleDraft.make;
    if (vin) return this.applyVin(vin, mayMove);
    if (mayMove) this.go("vehicle");
    let left = 8;
    const timer = window.setInterval(async () => {
      if (this.adapter !== a || left <= 0) return clearInterval(timer);
      if (this.liveOn || this.scanProgress || this.vinBusy || this.reconnecting || this.link !== "ok" || this.modal) return;
      if (this.vehicle?.vin || this.vehicleDraft.vin) return clearInterval(timer);
      left--;
      // Ab und zu auch abgelehnte und stumme Wege neu versuchen, z. B. weil die Zündung inzwischen an ist.
      if (left % 3 === 0) { search.refused!.clear(); search.silent!.clear(); }
      const v = await this.fetchVin({ ...search, ms: 15000 });
      if (!v || this.adapter !== a) return;
      clearInterval(timer);
      this.applyVin(v, false);
    }, 10000);
    this.timers.push(timer);
  }

  private async fetchVin(search?: VinSearch) {
    this.vinBusy = true;
    this.onChange();
    try { return await readVin(this.adapter!, search); }
    catch (e) { logWarn("Adapter", "FIN nicht lesbar:", e); return undefined; }
    finally { this.vinBusy = false; this.onChange(); }
  }

  /** Ausgelesene FIN übernehmen: bekanntes Fahrzeug wählen, sonst anlegen oder das Formular vorbereiten. */
  private applyVin(vin: string, mayMove: boolean) {
    const info = decodeVin(vin);
    logInfo("Fahrzeug", `FIN ${vin}`, JSON.stringify(info));
    const existing = this.db.vehicles.find(v => v.vin === vin);
    if (existing) { this.selectVehicle(existing.id); return; }
    const family = (m: string) => m.split(" (")[0].toLowerCase();
    const cur = this.vehicle;
    if (cur && !cur.vin && cur.make === info.make && info.model && family(cur.model) === family(info.model)) {
      cur.vin = vin;
      this.save();
      this.vehicleDraft = { ...cur };
      this.notify(this.l("FIN ausgelesen: {0}", "VIN read: {0}", vin));
      return;
    }
    // Marke und Baureihe aus der FIN erkannt: Fahrzeug sofort anlegen und auswählen.
    if (info.make && info.model && !this.vehicle && !this.vehicleDraft.make) {
      const v: Vehicle = { id: uid(), vin, make: info.make, model: info.model, year: info.year };
      this.db.vehicles.push(v);
      this.save();
      this.selectVehicle(v.id);
      this.notify(this.l("Erkannt: {0}. Motor und Kennzeichen kannst du ergänzen.", "Detected: {0}. You can add engine and plate.", `${info.model}${info.year ? ` (${info.year})` : ""}`));
      if (mayMove) this.go("diag");
      return;
    }
    // Ein anderes, schon gespeichertes Fahrzeug nicht überschreiben: neues Formular beginnen.
    const d = this.vehicleDraft.id ? {} : this.vehicleDraft;
    this.vehicleDraft = { ...d, vin, make: d.make ?? info.make, model: d.model ?? info.model, year: d.year ?? info.year };
    this.notify(this.l("FIN ausgelesen: {0}", "VIN read: {0}", vin));
    if (mayMove) this.go("vehicle");
  }

  /** Seite wechseln. Die Adresse muss mit, sonst reagiert der Menüpunkt der alten Seite nicht mehr. */
  go(r: Route) {
    this.route = r;
    location.hash = r;
  }

  selectVehicle(id: string) {
    if (this.vehicleId !== id) { this.ecus = []; this.report = undefined; this.chat = []; }
    this.vehicleId = id;
    const v = this.vehicle;
    this.vehicleDraft = v ? { ...v } : {};
    this.onChange();
  }

  async readVinIntoDraft() {
    if (!this.adapter) return this.notify(this.t("notConnected"));
    if (!this.vehicleReady()) return;
    if (this.vinBusy) return;
    const vin = await this.fetchVin();
    if (!vin) return this.notify(this.l("Das Auto hat die FIN nicht geliefert. Du kannst es noch einmal versuchen oder sie eintippen.", "The car did not return the VIN. You can try again or type it in."));
    const info = decodeVin(vin);
    this.vehicleDraft = { ...this.vehicleDraft, vin, make: info.make ?? this.vehicleDraft.make, model: info.model ?? this.vehicleDraft.model, year: info.year ?? this.vehicleDraft.year };
    this.onChange();
  }

  saveVehicle(form: FormData) {
    const d = this.vehicleDraft;
    const g = (k: string) => String(form.get(k) ?? "").trim();
    const model = MODELS.find(m => m.make === d.make && m.name === g("model"));
    const eng = model?.engines.find(e => e.label === g("engine"));
    const v: Vehicle = {
      id: d.id ?? uid(),
      vin: g("vin").toUpperCase() || undefined,
      make: d.make ?? "",
      model: g("model") || g("modelFree"),
      year: Number(g("year")) || undefined,
      engine: g("engine") || g("engineFree") || undefined,
      engineCode: eng?.code ?? (g("engineCode") || undefined),
      gearbox: eng?.gearbox ?? (g("gearbox") || undefined),
      fuel: (eng?.fuel ?? (g("fuel") || undefined)) as Vehicle["fuel"],
      mileageKm: Number(g("mileage")) || undefined,
      plate: g("plate") || undefined,
    };
    if (v.vin && !decodeVin(v.vin).valid) return this.notify(this.t("vinInvalid"));
    if (!v.make || !v.model) return this.notify(this.l("Marke und Modell angeben", "Enter make and model"));
    const cname = g("customer");
    if (cname) {
      let c = this.db.customers.find(x => x.name === cname);
      if (!c) { c = { id: uid(), name: cname, phone: g("phone") || undefined }; this.db.customers.push(c); }
      v.customerId = c.id;
    }
    const i = this.db.vehicles.findIndex(x => x.id === v.id);
    if (i >= 0) this.db.vehicles[i] = v; else this.db.vehicles.push(v);
    this.save();
    this.selectVehicle(v.id);
    this.go("home");
    this.onChange();
  }

  // ---------- Diagnose ----------

  async runScan() {
    if (!this.adapter || !this.vehicle || !this.vehicleReady()) return;
    this.report = undefined;
    this.scanProgress = { n: 0, total: 1, name: "" };
    this.onChange();
    try {
      this.ecus = await scan(this.adapter, this.vehicle, this.lang, (n, total, name) => { this.scanProgress = { n, total, name }; this.onChange(); });
      const session = { id: uid(), vehicleId: this.vehicle.id, t: Date.now(), ecus: this.ecus, demo: this.isDemo };
      this.db.sessions.unshift(session);
      this.save();
    } catch (e) {
      logError("Diagnose", e);
      this.notify(errorText(e, this.lang));
    }
    this.scanProgress = undefined;
    this.onChange();
  }

  askClear() {
    this.modal = { kind: "confirm", text: this.t("clearConfirm"), onOk: () => this.clear() };
    this.onChange();
  }

  private async clear() {
    if (!this.adapter || !this.vehicle || !this.vehicleReady()) return;
    const before = this.ecus.flatMap(e => e.dtcs.map(d => d.code)).join(", ");
    try {
      await clearDtcs(this.adapter, this.ecus);
      this.log("clear-dtc", before, before, "", "ok");
    } catch (e) {
      logError("Diagnose", "Löschen nicht bestätigt:", e);
      this.log("clear-dtc", errorText(e, this.lang), before, "", "failed");
      this.notify(errorText(e, this.lang));
    }
    await this.runScan();
  }

  toggleLive() {
    if (!this.adapter || (!this.liveOn && !this.vehicleReady())) return;
    this.liveOn = !this.liveOn;
    if (this.liveOn) {
      const loop = async () => {
        while (this.liveOn && this.adapter) {
          await readLive(this.adapter, this.liveSel, (k, v) => {
            const arr = (this.live[k] ??= []);
            arr.push(v);
            if (arr.length > 120) arr.shift();
            this.liveAt[k] = Date.now();
            if (k === "volt" && v) this.voltage = v;
            this.onChange("live");
          }).catch(e => logWarn("Diagnose", "Live-Werte nicht lesbar:", e));
          await new Promise(r => setTimeout(r, 120));
        }
      };
      loop();
      // Auch ohne neue Werte auffrischen, damit das Alter der angezeigten stimmt.
      const age = window.setInterval(() => { if (this.liveOn) this.onChange("live"); else clearInterval(age); }, 1000);
    }
    this.onChange();
  }

  toggleLiveParam(id: string) {
    this.liveSel = this.liveSel.includes(id) ? this.liveSel.filter(x => x !== id) : [...this.liveSel, id];
    this.onChange();
  }

  availablePids() {
    return PIDS.filter(p => !this.supported || this.supported.has(p.pid));
  }

  // ---------- KI ----------

  private provider(): AiProvider {
    return this.db.settings.ai === "claude" && this.db.settings.apiKey ? new ClaudeProvider(this.db.settings.apiKey) : new RuleEngine();
  }

  private caseNow() {
    const live: Record<string, number> = {};
    for (const [k, arr] of Object.entries(this.live)) if (arr.length) live[k] = arr[arr.length - 1];
    return { vehicle: this.vehicle!, symptom: this.symptom || undefined, ecus: this.ecus, live, voltage: this.voltage };
  }

  async analyze() {
    if (!this.vehicle || !this.ecus.length) return this.notify(this.t("noScan"));
    this.aiBusy = true; this.aiNote = ""; this.go("ai"); this.onChange();
    const c = this.caseNow();
    try {
      this.report = await this.provider().analyze(c, this.lang);
    } catch (e) {
      logError("KI", "Analyse fehlgeschlagen, nutze Regelwerk:", e);
      this.aiNote = this.t("aiFailed");
      this.report = await new RuleEngine().analyze(c, this.lang);
    }
    const s = this.db.sessions.find(x => x.vehicleId === this.vehicleId);
    if (s) { s.report = this.report; s.notes = this.symptom; this.save(); }
    this.aiBusy = false;
    this.onChange();
  }

  async sendChat(text: string) {
    if (!text.trim()) return;
    this.chat.push({ role: "user", text });
    this.chatBusy = true; this.onChange();
    const p = this.provider();
    let answer: string;
    try {
      answer = p.chat ? await p.chat(this.chat, this.vehicle && this.ecus.length ? this.caseNow() : null, this.lang) : this.localAnswer(text);
    } catch (e) {
      logError("KI", "Chat fehlgeschlagen:", e);
      answer = this.t("aiFailed") + "\n\n" + this.localAnswer(text);
    }
    this.chat.push({ role: "assistant", text: answer });
    this.chatBusy = false;
    this.onChange();
  }

  /** Ohne Claude: Antwort aus Fehlercode-Datenbank und Befund. */
  private localAnswer(q: string) {
    const code = q.toUpperCase().match(/[PCBU][0-9A-F]{4}/)?.[0];
    if (code) {
      const hit = this.ecus.flatMap(e => e.dtcs).find(d => d.code === code);
      return hit?.description ? `${code}: ${hit.description}` : this.l("{0} ist im aktuellen Scan nicht enthalten oder im Datenpaket nicht beschrieben.", "{0} is not in the current scan or not described in the data package.", code);
    }
    if (this.report) return `${this.l("Laut aktuellem Befund:", "Per the current finding:")} ${this.report.mostLikelyCause}. ${this.report.repair}`;
    return this.l("Freie Fragen beantwortet Claude. In den Einstellungen Claude als Engine wählen und einen API-Schlüssel hinterlegen.", "Free questions are answered by Claude. Choose Claude as the engine in Settings and add an API key.");
  }

  // ---------- Funktionen ----------

  availabilityOf(f: FunctionDef) {
    return availability(f, { adapter: this.adapter, vehicle: this.vehicle, role: this.db.settings.role, voltage: this.voltage });
  }

  ecuFor(f: FunctionDef) {
    return this.ecus.find(e => e.system === f.system && e.address)?.address
      ?? (f.system === "engine" ? { tx: 0x7e0, rx: 0x7e8 } : this.ecus.find(e => e.address)?.address);
  }

  async openRun(f: FunctionDef) {
    const run: RunState = { fn: f, inputs: {}, steps: f.steps.map(() => ({ state: "pending" as StepState })), phase: "setup", ack: !f.safetyCritical };
    if (f.id === "injector-coding" && this.adapter?.udsRequest) {
      for (let c = 0; c < 4; c++) {
        try {
          const r = checkResponse(SID.ReadDataByIdentifier, await this.adapter.udsRequest(this.ecuFor(f)!, readDid(0x0610 + c)));
          run.inputs[`ima${c + 1}`] = String.fromCharCode(...r.slice(2));
        } catch { run.inputs[`ima${c + 1}`] = ""; }
      }
    }
    this.modal = { kind: "run", run };
    this.onChange();
  }

  async startRun() {
    if (this.modal?.kind !== "run" || !this.adapter) return;
    const run = this.modal.run;
    const f = run.fn;
    const av = this.availabilityOf(f);
    if (!av.available || !run.ack) return;
    const ecu = this.ecuFor(f);
    if (!ecu) return this.notify(this.t("noScan"));
    for (const inp of f.inputs ?? []) {
      const keys = inp.perCylinder ? [1, 2, 3, 4].map(n => `${inp.id}${n}`) : [inp.id];
      for (const k of keys) {
        if (inp.pattern && !new RegExp(inp.pattern).test(run.inputs[k] ?? "")) {
          return this.notify(`${this.tr(inp.label)}${inp.perCylinder ? " " + k.slice(-1) : ""}: ${this.l("Format ungültig", "invalid format")}`);
        }
      }
    }
    run.phase = "running";
    this.onChange("modal");
    const runner = new ProcedureRunner(this.adapter, ecu, this.lang);
    const res = await runner.run(f, run.inputs, {
      onStep: (i, state, note) => { run.steps[i] = { state, note }; this.onChange("modal"); },
      onVoltage: v => { run.voltage = v; this.voltage = v; this.onChange("modal"); },
      confirm: text => new Promise<boolean>(resolve => { run.confirmText = text; run.confirmResolve = resolve; this.onChange("modal"); }),
    });
    run.phase = res.ok ? "done" : "failed";
    this.log(res.audit.action, res.audit.detail, res.audit.before ?? "", res.audit.after ?? "", res.audit.result);
    this.onChange("modal");
  }

  answerConfirm(ok: boolean) {
    if (this.modal?.kind !== "run") return;
    const r = this.modal.run;
    r.confirmResolve?.(ok);
    r.confirmText = undefined; r.confirmResolve = undefined;
    this.onChange("modal");
  }

  // ---------- Codierung ----------

  codingEcus() { return this.ecus.filter(e => e.address && ["body", "engine", "comfort", "instrument"].includes(e.system)); }

  canCode() {
    const a = this.adapter;
    return !!a && a.capabilities.has("uds.write") && a.capabilities.has("uds.security") && roleAllows(this.db.settings.role, "technician");
  }

  async readCoding(ecuId: string) {
    const e = this.ecus.find(x => x.id === ecuId);
    if (!e?.address || !this.adapter?.udsRequest) return;
    try {
      const r = checkResponse(SID.ReadDataByIdentifier, await this.adapter.udsRequest(e.address, readDid(0x0600)));
      const bytes = r.slice(2);
      this.coding = { ecuId, bytes: [...bytes], original: [...bytes], did: 0x0600 };
    } catch (err) {
      logError("Codierung", err);
      this.notify(errorText(err, this.lang));
    }
    this.onChange();
  }

  toggleBit(byte: number, bit: number) {
    if (!this.coding) return;
    this.coding.bytes[byte] ^= 1 << bit;
    this.onChange();
  }

  async writeCoding() {
    const c = this.coding;
    const e = this.ecus.find(x => x.id === c?.ecuId);
    if (!c || !e?.address || !this.adapter?.udsRequest || !this.canCode()) return;
    const hex = (b: number[]) => b.map(x => x.toString(16).padStart(2, "0")).join(" ");
    const v = this.adapter.readVoltage ? await this.adapter.readVoltage() : 13;
    if (v < 12.2) return this.notify(this.l("Spannung unter 12,2 V – Ladegerät anschließen", "Voltage below 12.2 V – connect a charger"));
    const a = this.adapter;
    const u = async (p: number[]) => checkResponse(p[0], await a.udsRequest!(e.address!, p));
    try {
      await u([SID.DiagnosticSessionControl, 0x03]);
      const seed = (await u([SID.SecurityAccess, 0x03])).slice(1);
      await u([SID.SecurityAccess, 0x04, ...seed.map(b => b ^ 0x5a)]);
      await u(writeDid(c.did, c.bytes));
      const back = (await u(readDid(c.did))).slice(2);
      if (hex(back) !== hex(c.bytes)) {
        await u(writeDid(c.did, c.original));
        throw new TextError(l("Gegenlesen abweichend – Original wiederhergestellt", "Read-back mismatch – original restored"));
      }
      this.log(`coding ${e.name}`, `DID 0x${c.did.toString(16)}`, hex(c.original), hex(c.bytes), "ok");
      c.original = [...c.bytes];
      this.notify(this.l("Codierung geschrieben und geprüft", "Coding written and verified"));
    } catch (err) {
      logError("Codierung", err);
      this.log(`coding ${e.name}`, errorText(err, this.lang), hex(c.original), hex(c.bytes), "failed");
      this.notify(errorText(err, this.lang));
    }
    this.onChange();
  }

  // ---------- Protokoll ----------

  log(action: string, detail: string, before: string, after: string, result: "ok" | "aborted" | "failed" | "blocked") {
    this.db.audit.unshift(newAudit({ user: this.db.settings.user, role: this.db.settings.role, vehicleId: this.vehicleId, action, detail, before, after, result }));
    this.save();
  }
}
