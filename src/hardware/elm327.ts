import { l, tr, TextError, type L } from "../core/lang";
import { log } from "../ui/log";
/**
 * Treiber für ELM327-kompatible Adapter (auch STN11xx / OBDLink).
 * Liefert echte OBD-II-Daten. UDS nur eingeschränkt (Single-Frame-Anfragen auf CAN),
 * daher meldet der Treiber keine Schreib-, Routine- oder Flash-Fähigkeiten.
 */
import type { AdapterInfo, Capability, DiagnosticAdapter, EcuAddress, EcuResponse } from "../core/types";
import { appendLegacyFrame, bytesToHex, hexToBytes } from "../protocol/obd2";
import type { ByteTransport } from "./transport";

const TIMEOUT_MS = 6000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Funkstrecke oder Kabel weg. Nach dem Wiederverbinden darf eine Leseanfrage wiederholt werden. */
class LinkLost extends TextError {}
/** Befehl ohne Antwort. */
class NoReply extends TextError {}

/** Nur lesende Dienste dürfen automatisch wiederholt werden, nie Löschen oder Schreiben. */
const OBD_READ = new Set([0x01, 0x02, 0x03, 0x07, 0x09, 0x0a]);
const UDS_READ = new Set([0x19, 0x1a, 0x22]);
/** Fehlerspeicher: alle Abgas-Steuergeräte fragen, nicht nur den Motor. */
const OBD_FAULTS = new Set([0x03, 0x07, 0x0a]);
const ENGINE: EcuAddress = { tx: 0x7e0, rx: 0x7e8 };

const PROTOCOL_NAMES: Record<string, string> = {
  "3": "ISO 9141-2", "4": "ISO 14230-4 KWP (5 baud)", "5": "ISO 14230-4 KWP (fast)",
  "6": "ISO 15765-4 (CAN 11/500)", "7": "ISO 15765-4 (CAN 29/500)", "8": "ISO 15765-4 (CAN 11/250)", "9": "ISO 15765-4 (CAN 29/250)",
};

/**
 * Suchreihenfolge [ATSP-Nummer, Versuche]. CAN 11/500 zuerst, weil fast alle EU-Autos ab 2008 es nutzen und die
 * automatische Suche (0) mancher Klone nie etwas findet. Direkt nach einer gescheiterten Suche geht oft
 * die erste Anfrage verloren, darum danach noch einmal 6.
 */
const SEARCH: [string, number][] = [["6", 3], ["0", 1], ["6", 2], ["7", 2], ["5", 1], ["4", 1], ["3", 1], ["8", 2], ["9", 2]];
/** Zusätzliche Runde, wenn der Bus lebt, aber niemand geantwortet hat: verlustreiche Adapter brauchen viele Versuche. */
const SEARCH_AGAIN: [string, number][] = [["6", 12], ["7", 6], ["6", 12]];

/**
 * Betriebsarten für Adapter, bei denen viele Anfragen mit NO DATA enden. Veyra misst nach dem Verbinden,
 * welche am zuverlässigsten ist (tune). physical = Motorsteuergerät direkt (7E0) statt Rundruf (7DF).
 */
interface Variant { name: string; timing: string[]; gap: number; physical: boolean }
const SLOW = ["ATAT0", "ATST96"]; // feste 600 ms Wartezeit statt automatischer Anpassung
const VARIANTS: Variant[] = [
  { name: "Standard", timing: ["ATAT1"], gap: 25, physical: false },
  { name: "Motor direkt", timing: ["ATAT1"], gap: 25, physical: true },
  { name: "lange Wartezeit", timing: SLOW, gap: 25, physical: false },
  { name: "Motor direkt, lange Wartezeit", timing: SLOW, gap: 25, physical: true },
  { name: "lange Wartezeit, Pausen", timing: SLOW, gap: 300, physical: false },
];
const TUNE_TRIES = 6;
/** Verlustreiche Adapter: so viel öfter wird eine Leseanfrage wiederholt. */
const LOSSY_FACTOR = 3;
/** Vorläufige Absagen: „gerade beschäftigt, bitte wiederholen“ und „Antwort folgt“. */
const BUSY = 0x21, PENDING = 0x78;
const MAX_WAITS = 10;

interface Pending { resolve: (s: string) => void; reject: (e: Error) => void }

export class Elm327Adapter implements DiagnosticAdapter {
  info: AdapterInfo;
  capabilities = new Set<Capability>(["obd2", "obd2.clear", "voltage"]);
  private buffer = "";
  private lastRx = 0;
  private pending?: Pending;
  private queue: Promise<unknown> = Promise.resolve();
  private isCan = true;
  /** 29-Bit-CAN: vier Header-Bytes statt drei Zeichen. */
  private extended = false;
  /** Eingestellte Zieladresse; leer = Grundeinstellung des Adapters (Rundruf an alle). */
  private currentHeader = "";
  private variant = VARIANTS[0];
  /** In keiner Betriebsart zuverlässig: der Adapter selbst verliert Anfragen. */
  lossy = false;
  /** Anfragen, die schon einmal beantwortet wurden: dort ist NO DATA ein Ausfall, kein „kennt das Auto nicht“. */
  private answered = new Set<string>();
  /** Letzte Antwort hatte verlorene Folgeteile. */
  private incomplete = false;
  /** Bei der Suche gefundene Steuergeräte. K-Leitung: tx = rx = Adresse des Steuergeräts. */
  private found: EcuAddress[] = [];
  private lock: Promise<unknown> = Promise.resolve();
  private resync = false;
  /** Eingestelltes Protokoll (ATSP), wird nach einem Wiederverbinden erneut gesetzt. */
  private sp = "6";
  private identified = false;
  private closed = false;
  private dead?: L;
  private recovery?: Promise<boolean>;
  /** Zählt Verbindungsabrisse. Danach sind Header und Filter im Adapter nicht mehr gültig. */
  private gen = 0;
  /** Aufeinanderfolgende NO DATA je Anfrage; dauerhaft stumme PIDs werden nicht mehr wiederholt. */
  private silent = new Map<string, number>();
  /** AT-Befehle, die der Adapter mit „?“ ablehnt (typisch für günstige „v2.1“-Klone). */
  readonly unsupported = new Set<string>();
  private lostCb: ((r: L) => void)[] = [];
  private linkCb: ((up: boolean) => void)[] = [];
  /** Verbindung endgültig abgerissen: Controller informieren. */
  onLost(cb: (r: L) => void) { this.lostCb.push(cb); }
  /** false = Verbindung unterbrochen, wird neu aufgebaut; true = wieder da. */
  onLink(cb: (up: boolean) => void) { this.linkCb.push(cb); }

  constructor(private transport: ByteTransport, kind: "elm327-ble" | "elm327-serial") {
    this.info = { kind, name: "ELM327", isDemo: false };
    transport.onData(t => this.onData(t));
    transport.onLost?.(r => this.linkDown(r));
  }

  private onData(text: string) {
    this.buffer += text;
    this.lastRx = Date.now();
    const i = this.buffer.indexOf(">");
    if (i >= 0 && this.pending) {
      const out = this.buffer.slice(0, i);
      this.buffer = this.buffer.slice(i + 1);
      log("rx", "ELM327", out.replace(/\r+/g, " ⏎ ").trim() || "(leer)");
      this.pending.resolve(out);
    }
  }

  // ---------- Verbindung halten ----------

  private linkDown(reason: L) {
    if (this.closed || this.dead) return;
    log("error", "Adapter", tr(reason, "de"));
    if (!this.recovery) {
      if (this.identified && this.transport.reopen) this.recovery = this.recover(reason);
      else this.giveUp(reason);
    }
    this.pending?.reject(new LinkLost(reason));
  }

  private giveUp(reason: L) {
    this.dead = reason;
    this.lostCb.forEach(f => f(reason));
  }

  /** Funkverbindung neu aufbauen und den Adapter wieder einrichten. Wirft nie. */
  private async recover(reason: L): Promise<boolean> {
    this.gen++;
    this.currentHeader = "";
    this.linkCb.forEach(f => f(false));
    const waits = [300, 1000, 2000, 4000, 8000, 8000];
    for (let i = 0; i < waits.length && !this.closed; i++) {
      await sleep(waits[i]);
      if (this.closed) break;
      try {
        log("info", "Adapter", `Verbinde neu (Versuch ${i + 1} von ${waits.length})`);
        await this.transport.reopen!();
        this.resync = false;
        for (const c of ["ATD", ...this.setup()]) await this.command(c, 3000);
        if (this.closed) break;
        log("info", "Adapter", "Verbindung wiederhergestellt");
        this.recovery = undefined;
        this.linkCb.forEach(f => f(true));
        return true;
      } catch (e) { log("warn", "Adapter", "Neu verbinden fehlgeschlagen:", e); }
    }
    this.recovery = undefined;
    if (!this.closed) this.giveUp(reason);
    return false;
  }

  private setup() { return ["ATE0", "ATL0", "ATS1", "ATH1", ...this.variant.timing, `ATSP${this.sp}`]; }

  /** Nach einer Zeitüberschreitung kann noch eine alte Antwort unterwegs sein: abwarten und verwerfen. */
  private async settle() {
    this.resync = false;
    this.buffer = "";
    this.lastRx = 0;
    // Kein leeres "\r" senden: das würde den letzten Befehl wiederholen.
    await this.transport.write("ATI\r").catch(() => {});
    const end = Date.now() + 3000;
    while (Date.now() < end && !this.recovery && !this.dead) {
      if (/(ELM|OBD|STN|\?)[^>]*>/i.test(this.buffer) && Date.now() - this.lastRx > 100) return;
      await sleep(50);
    }
    if (!this.lastRx && this.identified && this.transport.reopen) this.linkDown(l("Der Adapter antwortet nicht mehr", "The adapter has stopped responding"));
  }

  // ---------- Befehle ----------

  /** Einen Befehl senden und auf den Prompt ">" warten. */
  private exchange(cmd: string, timeout: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      this.buffer = "";
      log("tx", "ELM327", cmd);
      const done = () => { clearTimeout(timer); if (this.pending === p) this.pending = undefined; };
      const p: Pending = { resolve: s => { done(); resolve(s); }, reject: e => { done(); reject(e); } };
      const timer = window.setTimeout(() => {
        this.resync = true;
        log("error", "Adapter", `Zeitüberschreitung bei "${cmd}" nach ${timeout} ms`, this.buffer ? `(empfangen: ${JSON.stringify(this.buffer.slice(0, 120))})` : "(keine Antwort)");
        p.reject(new NoReply(l("Zeitüberschreitung bei „{0}“", "Timeout on “{0}”", cmd)));
      }, timeout);
      this.pending = p;
      this.transport.write(cmd + "\r").catch(e => {
        if (this.pending !== p) return; // Abriss wurde schon gemeldet
        log("error", "Adapter", "Senden fehlgeschlagen:", e);
        this.linkDown(l("Verbindung zum Adapter unterbrochen", "Connection to the adapter interrupted"));
        p.reject(e);
      });
    });
  }

  private async command(cmd: string, timeout: number) {
    // Günstige Klone verschlucken Befehle, die zu dicht aufeinander folgen.
    await sleep(/^AT/i.test(cmd) ? 25 : this.variant.gap);
    const out = await this.exchange(cmd, timeout);
    if (/^AT/i.test(cmd) && /^\s*\?\s*$/.test(out)) {
      const key = cmd.replace(/^AT([A-Z]+).*/i, "AT$1").toUpperCase();
      if (!this.unsupported.has(key)) { this.unsupported.add(key); log("warn", "Adapter", `Adapter kennt den Befehl ${key} nicht (häufig bei Klonen). Veyra arbeitet ohne ihn weiter.`); }
    }
    return out;
  }

  private async ready() {
    if (this.recovery) await this.recovery;
    if (this.closed || this.dead) throw new LinkLost(this.dead ?? l("Verbindung beendet", "Connection closed"));
  }

  /**
   * Ein Kommando senden. Kommandos laufen strikt nacheinander und warten, solange neu verbunden wird.
   * Mit `gen` schlägt es fehl, wenn die Verbindung seitdem abgerissen war (Header wären falsch).
   */
  send(cmd: string, timeout = TIMEOUT_MS, gen?: number): Promise<string> {
    const run = async () => {
      await this.ready();
      if (this.resync) { await this.settle(); await this.ready(); }
      if (gen !== undefined && gen !== this.gen) throw new LinkLost(l("Verbindung zum Adapter unterbrochen", "Connection to the adapter interrupted"));
      return this.command(cmd, timeout);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  /** Leseanfrage nach Abriss (zweimal) oder ausgebliebener Antwort (einmal) wiederholen. */
  private async retrying<T>(repeatable: boolean, fn: (gen: number) => Promise<T>): Promise<T> {
    for (let drops = 0, misses = 0; ;) {
      try {
        if (this.recovery) await this.recovery;
        return await fn(this.gen);
      } catch (e) {
        const again = e instanceof LinkLost ? drops++ < 2 : e instanceof NoReply ? misses++ < 1 : false;
        if (!repeatable || !again || this.closed || this.dead) throw e;
      }
    }
  }

  /** Nur den Adapter ansprechen. Das Fahrzeug sucht danach findVehicle(). */
  async connect() {
    await this.transport.open();
    const isElm = (s: string) => /ELM|OBD|STN|v\d/i.test(s);
    // Antwortet der Adapter nicht verständlich, die übrigen Baudraten bzw. Bluetooth-Dienste probieren.
    let id = await this.send("ATZ", 4000).catch(() => "");
    if (!isElm(id) && this.info.kind === "elm327-ble") id = await this.send("ATI", 4000).catch(() => "");
    while (!isElm(id) && !this.closed && !this.dead && await this.transport.nextVariant?.()) {
      id = await this.send("ATZ", 3000).catch(() => "");
    }
    await this.ready();
    if (!isElm(id)) throw new TextError(l("Der Adapter antwortet nicht wie ein ELM327. Geräte von Autocom und Delphi (DS150E, CDP+) werden nicht unterstützt. Geeignet sind ELM327-, OBDLink- und vLinker-Adapter.", "The adapter does not respond like an ELM327. Autocom and Delphi devices (DS150E, CDP+) are not supported. Suitable adapters are ELM327, OBDLink and vLinker."));
    this.identified = true;
    this.info.name = this.transport.label;
    this.info.firmware = id.replace(/[\r\n]+/g, " ").trim();
    const sti = await this.send("STI", 2000).catch(() => "");
    if (/STN|OBDLink/i.test(sti)) this.info.firmware += ` · ${sti.trim()}`;
    else if (/v2\.[1-9]/i.test(id)) log("info", "Adapter", "Adapter meldet „v2.1“: meist ein Klon mit eingeschränktem Befehlssatz. Veyra prüft jeden Befehl und weicht aus.");
    for (const c of this.setup()) await this.retrying(true, () => this.send(c));
  }

  /** Protokolle durchprobieren, bis ein Steuergerät antwortet. false = Adapter in Ordnung, Auto stumm. */
  findVehicle(): Promise<boolean> { return this.exclusive(() => this.search()); }

  /** Zieladresse und Anfrage gehören zusammen: Abläufe nicht ineinander verschachteln. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.lock.then(fn, fn);
    this.lock = p.catch(() => {});
    return p;
  }

  private async search(): Promise<boolean> {
    this.capabilities.delete("uds.read");
    this.info.protocol = undefined;
    this.silent.clear();
    this.answered.clear();
    this.found = [];
    this.lossy = false;
    if (this.currentHeader || this.variant !== VARIANTS[0]) { // erneute Suche: alte Einstellungen löschen
      this.variant = VARIANTS[0];
      await this.retrying(true, g => this.defaults(g));
    }
    let bus500 = false;
    for (const [n, [sp, tries]] of [...SEARCH, ...SEARCH_AGAIN].entries()) {
      if (n >= SEARCH.length && !bus500) break;
      // Auf einem laufenden 500er-Bus nicht mit 250 kbit/s senden, das stört nur.
      if (bus500 && (sp === "8" || sp === "9")) continue;
      this.sp = sp;
      this.useProtocol(sp);
      try {
        await this.retrying(true, () => this.send(`ATSP${sp}`));
        for (let i = 0; i < tries; i++) {
          const raw = await this.retrying(true, g => this.send("0100", "034".includes(sp) ? 15000 : TIMEOUT_MS, g));
          if ("67".includes(sp) && /NO DATA/i.test(raw)) bus500 = true;
          const code = sp === "0" ? await this.detected(raw) : sp;
          if (!code) continue;
          this.useProtocol(code);
          const answers = this.parse(raw, 0x41);
          if (!answers.length) continue;
          this.sp = code;
          this.found = answers.flatMap(r => this.addressOf(r.header)).sort((a, b) => a.tx - b.tx);
          if (sp === "0" && this.isCan) await this.retrying(true, () => this.send(`ATSP${code}`));
          this.info.protocol = PROTOCOL_NAMES[code] ?? (await this.send("ATDP").catch(() => "")).trim();
          if (this.isCan && !this.extended) this.capabilities.add("uds.read");
          log("info", "Adapter", `Fahrzeug antwortet über ${this.info.protocol}`);
          this.answered.add("0100");
          if (this.isCan) await this.tune();
          return true;
        }
      } catch (e) {
        if (!(e instanceof NoReply)) throw e;
      }
      log("info", "Adapter", `Keine Antwort vom Fahrzeug über ${sp === "0" ? "automatische Suche" : PROTOCOL_NAMES[sp]}`);
    }
    this.sp = "6";
    this.useProtocol("6");
    return false;
  }

  responding() { return this.found; }

  /** Antwort-Header → Adresse für direkte Anfragen. ISO 9141 kennt keine Herstellerdienste. */
  private addressOf(header: string): EcuAddress[] {
    if (this.extended) {
      const m = header.match(/^18DAF1([0-9A-F]{2})$/);
      return m ? [{ tx: parseInt(`18DA${m[1]}F1`, 16), rx: parseInt(header, 16) }] : [];
    }
    if (this.isCan) { const rx = parseInt(header, 16); return [{ tx: rx - 8, rx }]; }
    if (this.sp === "3") return [];
    const ecu = parseInt(header.split(" ")[2], 16);
    return [{ tx: ecu, rx: ecu }];
  }

  /** Adapter auf Grundeinstellung: Rundruf an alle Steuergeräte, keine Filter. */
  private async defaults(gen: number) {
    this.currentHeader = "?"; // bis alles gesetzt ist
    for (const c of ["ATD", ...this.setup()]) await this.send(c, TIMEOUT_MS, gen);
    this.currentHeader = "";
  }

  /** Zuverlässigste Betriebsart messen. Antwortet der Adapter gleich lückenlos, bleibt es bei „Standard“. */
  private async tune() {
    let best = VARIANTS[0], bestHits = -1;
    for (const [i, v] of VARIANTS.entries()) {
      if (v.physical && this.extended) continue;
      // Direkte Adresse und lange Wartezeit helfen beide nicht: weiteres Messen kostet nur Zeit.
      if (i > 2 && bestHits <= TUNE_TRIES / 3) break;
      this.variant = v;
      let hits = 0;
      try {
        await this.retrying(true, async g => { await this.defaults(g); if (v.physical) await this.address(ENGINE, g); });
        for (let i = 0; i < TUNE_TRIES && hits + TUNE_TRIES - i > bestHits; i++) {
          if (this.parse(await this.send("0100"), 0x41).length) hits++;
          if (hits === 4 && i === 3) { hits = TUNE_TRIES; break; } // viermal in Folge reicht
        }
      } catch (e) {
        if (this.closed || this.dead) throw e;
        log("warn", "Adapter", `Betriebsart „${v.name}“ abgebrochen:`, e);
      }
      log("info", "Adapter", `Betriebsart „${v.name}“: ${hits} von ${TUNE_TRIES} Antworten`);
      if (hits > bestHits) { best = v; bestHits = hits; }
      if (hits === TUNE_TRIES) break;
    }
    this.lossy = bestHits <= TUNE_TRIES / 2;
    if (this.lossy) log("warn", "Adapter", "Der Adapter verliert in jeder Betriebsart viele Anfragen. Veyra wiederholt sie öfter.");
    if (this.variant !== best) {
      this.variant = best;
      await this.retrying(true, g => this.defaults(g));
    }
    log("info", "Adapter", `Nutze Betriebsart „${best.name}“`);
  }

  /** Von der automatischen Suche gefundenes Protokoll. */
  private async detected(raw: string) {
    if (!/41\s*00/.test(raw)) return "";
    return (await this.send("ATDPN")).trim().replace(/^A(?=.)/i, "").toUpperCase();
  }

  private useProtocol(code: string) {
    this.isCan = "6789ABC".includes(code);
    this.extended = code === "7" || code === "9";
  }

  async disconnect() {
    this.closed = true;
    this.pending?.reject(new LinkLost(l("Verbindung beendet", "Connection closed")));
    await this.transport.close();
  }

  async readVoltage() {
    const r = await this.send("ATRV");
    const v = parseFloat(r.replace(/[^0-9.]/g, ""));
    if (Number.isNaN(v)) throw new TextError(l("Spannung nicht lesbar", "Voltage not readable"));
    return v;
  }

  async obdRequest(payload: number[]): Promise<EcuResponse[]> {
    return this.exclusive(async () => {
      const mode = payload[0];
      const direct = this.isCan && this.variant.physical && OBD_READ.has(mode);
      const out = await this.obdOnce(payload, direct);
      if (!direct || !OBD_FAULTS.has(mode)) return out;
      // Fehlerspeicher zusätzlich per Rundruf, sonst fehlt z. B. das Getriebe.
      const others = (await this.obdOnce(payload, false)).filter(r => !out.some(o => o.header === r.header));
      return [...out, ...others];
    });
  }

  private obdOnce(payload: number[], direct: boolean): Promise<EcuResponse[]> {
    const cmd = bytesToHex(payload).replace(/ /g, "");
    const mode = payload[0];
    const read = OBD_READ.has(mode);
    return this.retrying(read, async gen => {
      if (direct) await this.address(ENGINE, gen);
      else if (this.currentHeader) await this.defaults(gen);
      // Bei Klonen gehen Anfragen verloren: NO DATA wiederholen, am längsten beim Fehlerspeicher.
      const factor = this.lossy ? LOSSY_FACTOR : 1;
      const tries = factor * (mode === 0x03 ? 8 : this.answered.has(cmd) ? 5 : 3);
      for (let attempt = 1; ; attempt++) {
        const raw = await this.send(cmd, TIMEOUT_MS, gen);
        const out = this.parse(raw, mode + 0x40);
        if (out.length) { this.silent.delete(cmd); this.answered.add(cmd); return out; }
        if (!read || !(this.incomplete || /NO DATA|CAN ERROR|STOPPED|BUFFER FULL|DATA ERROR/i.test(raw))) return out;
        const n = (this.silent.get(cmd) ?? 0) + 1;
        this.silent.set(cmd, n);
        if (attempt >= tries || (n > 6 * factor && mode === 0x01 && !this.answered.has(cmd))) return out;
      }
    });
  }

  async udsRequest(ecu: EcuAddress, payload: number[]): Promise<number[]> {
    if (this.extended !== ecu.tx > 0x7ff || (!this.isCan && !this.found.includes(ecu))) throw new TextError(l("UDS nur über CAN verfügbar", "UDS is only available over CAN"));
    return this.exclusive(() => this.retrying(UDS_READ.has(payload[0]), gen => this.udsOnce(ecu, payload, gen)));
  }

  /** Nur ein Steuergerät ansprechen. */
  private async address(ecu: EcuAddress, gen: number) {
    const h = ecu.tx.toString(16).toUpperCase().padStart(3, "0");
    if (!this.isCan || this.extended) {
      if (this.currentHeader === h) return;
      this.currentHeader = "?"; // bis alles gesetzt ist
      const own = this.extended
        ? ["ATCP18", `ATSH${h.slice(2)}`, `ATCRA${ecu.rx.toString(16).toUpperCase()}`]
        : ["ATAL", `ATSH81${h.slice(-2).padStart(2, "0")}F1`]; // KWP2000: Länge trägt der Adapter ein
      for (const c of own) await this.send(c, TIMEOUT_MS, gen);
      this.currentHeader = h;
      return;
    }
    if (this.currentHeader !== h) {
      const rx = ecu.rx.toString(16).toUpperCase().padStart(3, "0");
      this.currentHeader = "?"; // bis alles gesetzt ist
      await this.send(`ATSH${h}`, TIMEOUT_MS, gen);
      await this.send(`ATCRA${rx}`, TIMEOUT_MS, gen); // nur Antworten dieses Steuergeräts
      // ELM schickt die Flusskontrolle sonst an (Antwort-ID − 8). Bei VAG-Adressen wie 710/77A wäre das falsch.
      if (ecu.rx - ecu.tx !== 8) {
        await this.send(`ATFCSH${h}`, TIMEOUT_MS, gen);
        await this.send("ATFCSD300000", TIMEOUT_MS, gen);
        await this.send("ATFCSM1", TIMEOUT_MS, gen);
        if (this.unsupported.has("ATFCSH") && !this.unsupported.has("FC-WARN")) {
          this.unsupported.add("FC-WARN");
          log("warn", "Adapter", "Adapter kann die Flusskontrolle nicht umstellen. Bei Steuergeräten mit VAG-Adressen (z. B. 710/77A) können lange Antworten fehlen. Motor-Fehlerspeicher über OBD-II funktioniert trotzdem.");
        }
      } else await this.send("ATFCSM0", TIMEOUT_MS, gen);
      this.currentHeader = h;
    }
  }

  private async udsOnce(ecu: EcuAddress, payload: number[], gen: number): Promise<number[]> {
    await this.address(ecu, gen);
    const req = bytesToHex(payload).replace(/ /g, "");
    const read = UDS_READ.has(payload[0]);
    // Lesen darf bei einem Ausfall wiederholt werden; beim Motor öfter, weil er sicher vorhanden ist.
    const maxMisses = read ? (this.found.some(f => f.tx === ecu.tx) ? 4 : 2) * (this.lossy ? LOSSY_FACTOR : 1) : 1;
    for (let misses = 0, waits = 0; ;) {
      const raw = await this.send(req, misses + waits ? 8000 : TIMEOUT_MS, gen);
      const all = this.parse(raw, -1).filter(r => parseInt(this.isCan ? r.header : r.header.split(" ")[2], 16) === ecu.rx);
      const nrc = (r: EcuResponse) => r.data[0] === 0x7f ? r.data[2] : 0;
      const resp = all.find(r => nrc(r) !== PENDING) ?? all[0];
      if (!resp) {
        if (++misses < maxMisses) continue;
        throw new TextError(l("Keine Antwort vom Steuergerät", "No response from the control unit"));
      }
      if (nrc(resp) !== PENDING && nrc(resp) !== BUSY) return resp.data;
      // Nur eine vorläufige Absage: kurz warten und eine Leseanfrage wiederholen. Zählt nicht als Ausfall.
      if (!read || ++waits > MAX_WAITS) throw new TextError(l("Steuergerät antwortet nicht rechtzeitig", "The control unit does not respond in time"));
      log("info", "Adapter", nrc(resp) === BUSY ? "Steuergerät ist beschäftigt, frage erneut" : "Steuergerät meldet „Antwort folgt“, frage erneut");
      await sleep(Math.min(200 * waits, 1000));
    }
  }

  /**
   * Antwortzeilen auswerten. Mit ATH1 beginnt jede Zeile mit dem Header.
   * CAN: Header (3 Zeichen, bei 29 Bit vier Bytes) + ISO-TP-PCI. Mehrteilige Antworten (First/Consecutive Frames) werden zusammengesetzt.
   * Andere Protokolle: 3 Header-Bytes vorn, Prüfsumme hinten.
   */
  private parse(raw: string, expectSid: number): EcuResponse[] {
    this.incomplete = false;
    const lines = raw.replace(/SEARCHING\.*|BUS INIT:[\s.]*OK/gi, "\r").split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
    if (lines.some(l => /NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS INIT.*ERROR/.test(l))) return [];
    const byEcu = new Map<string, { data: number[]; len: number }>();
    for (const line of lines) {
      if (/SEARCHING|STOPPED|BUFFER FULL|DATA ERROR|^ERR\d*|^\?$|^OK$|^>$/i.test(line)) {
        if (/BUFFER FULL|DATA ERROR|ERR/i.test(line)) log("warn", "Adapter", `Adapter meldet: ${line}`);
        continue;
      }
      if (this.isCan) {
        const m = line.match(this.extended ? /^((?:[0-9A-F]{2}\s*){4})((?:[0-9A-F]{2}\s*)+)$/i : /^([0-9A-F]{3})\s*((?:[0-9A-F]{2}\s*)+)$/i);
        if (!m) continue;
        const header = m[1].replace(/\s/g, "").toUpperCase();
        const bytes = hexToBytes(m[2]);
        const pci = bytes[0] >> 4;
        let e = byEcu.get(header);
        if (pci === 0) byEcu.set(header, { data: bytes.slice(1, 1 + (bytes[0] & 0x0f)), len: bytes[0] & 0x0f });
        else if (pci === 1) byEcu.set(header, { data: bytes.slice(2), len: ((bytes[0] & 0x0f) << 8) | bytes[1] });
        else if (pci === 2 && e) e.data.push(...bytes.slice(1));
      } else {
        const bytes = hexToBytes(line);
        if (bytes.length < 5) continue;
        const header = bytesToHex(bytes.slice(0, 3));
        const data = bytes.slice(3, -1);
        const e = byEcu.get(header);
        if (e) appendLegacyFrame(e.data, data);
        else byEcu.set(header, { data, len: 0 });
      }
    }
    const out: EcuResponse[] = [];
    for (const [header, e] of byEcu) {
      if (e.data.length < e.len) { // Folgeteil verloren gegangen: nicht als Antwort werten
        this.incomplete = true;
        log("warn", "Adapter", `Antwort von ${header} unvollständig (${e.data.length} von ${e.len} Byte)`);
        continue;
      }
      const data = e.len ? e.data.slice(0, e.len) : e.data;
      if (expectSid < 0) { out.push({ header, data }); continue; }
      if (data[0] === 0x7f) continue;
      if (data[0] !== expectSid) continue;
      out.push({ header, data: data.slice(1) });
    }
    return out;
  }

  get can() { return this.isCan; }
}
