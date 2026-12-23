/**
 * Anwendungszustand und Aktionen. Die Views lesen nur hieraus; alle Hardware-, KI- und Datenzugriffe
 * laufen über die Module in core/, hardware/, ai/, safety/ und store/.
 */
import type { AiProvider, ChatMessage, DiagnosisReport, DiagnosticAdapter, EcuNode, FunctionDef, Lang, Vehicle } from "../core/types";
import { clearDtcs, readLive, readVin, scan, supportedPids } from "../core/diagnostics";
import { logError, logInfo, logWarn } from "./log";
import { BleTransport, SerialTransport, bleSupported, serialSupported } from "../hardware/transport";
import { Elm327Adapter } from "../hardware/elm327";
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
  private timers: number[] = [];
  onChange: (scope?: "all" | "live" | "volt" | "modal") => void = () => {};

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

  async connect(kind: "ble" | "usb" | "demo") {
    await this.disconnect();
    this.adapterState = "connecting";
    this.adapterError = "";
    this.onChange("modal");
    const a = kind === "demo" ? new SimulatorAdapter()
      : kind === "ble" ? new Elm327Adapter(new BleTransport(), "elm327-ble")
      : new Elm327Adapter(new SerialTransport(), "elm327-serial");
    try {
      if (a instanceof Elm327Adapter) a.onLost(r => this.lost(r));
      await a.connect();
      this.adapter = a;
      this.adapterState = "connected";
      this.modal = undefined;
      logInfo("Adapter", `Verbunden: ${a.info.name}`, a.info.firmware ?? "", a.info.protocol ?? "");
      this.supported = await supportedPids(a).catch(e => { logWarn("Adapter", "Unterstützte PIDs nicht lesbar:", e); return undefined; });
      this.startVoltage();
      if (kind === "demo") this.ensureDemoVehicle();
      else await this.autoIdentify();
    } catch (e) {
      await a.disconnect().catch(() => {}); // Port freigeben, sonst schlägt der nächste Versuch fehl
      this.adapter = undefined;
      const err = e as Error;
      if (err.name === "NotFoundError" || /No port selected|User cancelled/i.test(err.message)) {
        logInfo("Adapter", "Auswahl abgebrochen");
        this.adapterState = "disconnected";
      } else {
        logError("Adapter", "Verbindung fehlgeschlagen:", e);
        this.adapterState = "error";
        this.adapterError = errorText(e, this.lang);
      }
    }
    this.onChange();
  }

  /** Verbindung unerwartet weg: aufräumen und deutlich melden. */
  private lost(reason: L) {
    if (this.adapterState !== "connected") return;
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];
    this.liveOn = false;
    this.adapter?.disconnect().catch(() => {});
    this.adapter = undefined;
    this.adapterState = "error";
    this.adapterError = this.tr(reason);
    this.voltage = undefined;
    this.notify(this.l("Adapter getrennt: {0}. Bitte neu verbinden.", "Adapter lost: {0}. Please reconnect.", reason));
  }

  async disconnect() {
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];
    this.liveOn = false;
    await this.adapter?.disconnect().catch(() => {});
    this.adapter = undefined;
    this.adapterState = "disconnected";
    this.voltage = undefined;
    this.onChange();
  }

  private startVoltage() {
    const tick = async () => {
      if (!this.adapter?.readVoltage || this.liveOn) return;
      try { this.voltage = await this.adapter.readVoltage(); this.onChange("volt"); } catch (e) { logWarn("Adapter", "Spannung nicht lesbar:", e); }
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

  private async autoIdentify() {
    if (!this.adapter) return;
    const vin = await readVin(this.adapter).catch(e => { logWarn("Adapter", "FIN nicht lesbar:", e); return undefined; });
    if (!vin) { this.route = "vehicle"; return; }
    logInfo("Fahrzeug", `FIN ${vin}`, JSON.stringify(decodeVin(vin)));
    const existing = this.db.vehicles.find(v => v.vin === vin);
    if (existing) { this.selectVehicle(existing.id); return; }
    const info = decodeVin(vin);
    // Marke und Baureihe aus der FIN erkannt: Fahrzeug sofort anlegen und auswählen.
    if (info.make && info.model) {
      const v: Vehicle = { id: uid(), vin, make: info.make, model: info.model, year: info.year };
      this.db.vehicles.push(v);
      this.save();
      this.selectVehicle(v.id);
      this.notify(this.l("Erkannt: {0}. Motor und Kennzeichen kannst du ergänzen.", "Detected: {0}. You can add engine and plate.", `${info.model}${info.year ? ` (${info.year})` : ""}`));
      this.route = "diag";
      return;
    }
    this.vehicleDraft = { vin, make: info.make, model: info.model, year: info.year };
    this.route = "vehicle";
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
    const vin = await readVin(this.adapter).catch(() => undefined);
    if (!vin) return this.notify(this.l("FIN nicht lesbar (Modus 09 nicht unterstützt)", "VIN not readable (mode 09 not supported)"));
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
    this.route = "home";
    this.onChange();
  }

  // ---------- Diagnose ----------

  async runScan() {
    if (!this.adapter || !this.vehicle) return;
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
    if (!this.adapter || !this.vehicle) return;
    const before = this.ecus.flatMap(e => e.dtcs.map(d => d.code)).join(", ");
    await clearDtcs(this.adapter, this.ecus);
    this.log("clear-dtc", before, before, "", "ok");
    await this.runScan();
  }

  toggleLive() {
    if (!this.adapter) return;
    this.liveOn = !this.liveOn;
    if (this.liveOn) {
      const loop = async () => {
        while (this.liveOn && this.adapter) {
          const vals = await readLive(this.adapter, this.liveSel).catch(() => ({} as Record<string, number>));
          for (const [k, v] of Object.entries(vals)) {
            const arr = (this.live[k] ??= []);
            arr.push(v);
            if (arr.length > 120) arr.shift();
          }
          if (vals.volt) this.voltage = vals.volt;
          this.onChange("live");
          await new Promise(r => setTimeout(r, 120));
        }
      };
      loop();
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
    this.aiBusy = true; this.aiNote = ""; this.route = "ai"; this.onChange();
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
