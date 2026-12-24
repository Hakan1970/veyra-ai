import { l, tr, TextError, type L } from "../core/lang";
import { log } from "../ui/log";
/**
 * Treiber für Profi-Adapter mit J2534-Schnittstelle (PassThru, SAE J2534-1 API 04.04), nur in der Windows-App.
 * Der Hersteller des Adapters liefert eine Windows-DLL; angesprochen wird sie über desktop/j2534/.
 * Liest OBD-II über CAN und K-Leitung sowie UDS über 11-Bit-CAN, auch lange Antworten.
 * Wie beim ELM327-Treiber gibt es keine Schreib-, Routine- oder Flash-Fähigkeiten.
 */
import type { AdapterInfo, Capability, DiagnosticAdapter, EcuAddress, EcuResponse } from "../core/types";
import { appendLegacyFrame, bytesToHex, hexToBytes } from "../protocol/obd2";

export interface J2534Device { id: number; name: string; vendor: string }
interface Result { code: number; text: string }
export interface J2534Bridge {
  list(): Promise<J2534Device[]>;
  open(id: number): Promise<Result>;
  call(cmd: string, ...args: (string | number)[]): Promise<Result>;
  close(): Promise<void>;
  onGone(cb: () => void): void;
}
export const j2534Bridge = (): J2534Bridge | undefined => (globalThis as any).veyraDesktop?.j2534;

const PROTO = { ISO9141: "3", ISO14230: "4", CAN: "5", ISO15765: "6" } as const;
const FILTER = { pass: 1, flow: 3 } as const;
const CAN_29BIT = 0x100;
const FRAME_PAD = 0x40;
const RX = { txEcho: 0x01, firstFrame: 0x02, txDone: 0x08 } as const;
const ERR = { notConnected: 8, timeout: 9, helper: -1 } as const;

const hex = (n: number, w = 0) => n.toString(16).toUpperCase().padStart(w, "0");
const id4 = (id: number) => hex(id, 8);
const join = (b: number[]) => b.map(x => hex(x, 2)).join("");
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Nur lesende Dienste dürfen automatisch wiederholt werden. */
const OBD_READ = new Set([0x01, 0x02, 0x03, 0x07, 0x09, 0x0a]);

class DriverError extends TextError {
  constructor(public code: number, text: L) { super(text); }
}

interface Msg { status: number; data: number[] }
interface CanBus { kind: "can"; baud: number; ext: boolean; name: string }
interface KLine { kind: "k"; proto: string; fast: boolean; name: string }
type Bus = CanBus | KLine;

const CAN_BUSES: CanBus[] = [
  { kind: "can", baud: 500000, ext: false, name: "ISO 15765-4 (CAN 11/500)" },
  { kind: "can", baud: 500000, ext: true, name: "ISO 15765-4 (CAN 29/500)" },
  { kind: "can", baud: 250000, ext: false, name: "ISO 15765-4 (CAN 11/250)" },
  { kind: "can", baud: 250000, ext: true, name: "ISO 15765-4 (CAN 29/250)" },
];
const K_LINES: KLine[] = [
  { kind: "k", proto: PROTO.ISO14230, fast: true, name: "ISO 14230-4 KWP (fast)" },
  { kind: "k", proto: PROTO.ISO9141, fast: false, name: "ISO 9141-2" },
  { kind: "k", proto: PROTO.ISO14230, fast: false, name: "ISO 14230-4 KWP (5 baud)" },
];

export class J2534Adapter implements DiagnosticAdapter {
  info: AdapterInfo;
  capabilities = new Set<Capability>(["obd2", "obd2.clear", "voltage"]);
  private bus?: Bus;
  /** Steuergeräte, die auf die OBD-Sammelanfrage geantwortet haben (Antwort-IDs). */
  private responders: number[] = [];
  /** Eingerichtete Filter: "obd" oder Adresse eines Steuergeräts. */
  private filters = "";
  /** Höchste Zahl antwortender Steuergeräte je Anfrage: danach muss nicht weiter gewartet werden. */
  private expected = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastBus = 0;
  private keepAlive = 0;
  private closed = false;
  private lostCb: ((r: L) => void)[] = [];
  onLost(cb: (r: L) => void) { this.lostCb.push(cb); }

  constructor(private bridge: J2534Bridge, private device: J2534Device) {
    this.info = { kind: "j2534", name: device.name, isDemo: false };
    bridge.onGone(() => this.gone(l("Der J2534-Treiber wurde beendet", "The J2534 driver has stopped")));
  }

  get can() { return this.bus?.kind !== "k"; }

  private gone(reason: L) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.keepAlive);
    log("error", "Adapter", tr(reason, "de"));
    this.lostCb.forEach(f => f(reason));
  }

  // ---------- Befehle ----------

  private check(cmd: string, r: Result): string {
    if (!r.code) return r.text;
    log(r.code === ERR.timeout ? "info" : "warn", "J2534", `${cmd}: Fehler ${r.code} ${r.text}`);
    if (r.code === ERR.notConnected) this.gone(l("Der J2534-Adapter ist nicht mehr angeschlossen", "The J2534 adapter is no longer connected"));
    throw new DriverError(r.code, l("J2534-Adapter meldet Fehler {0}", "J2534 adapter reports error {0}", `${r.code}${r.text ? ` (${r.text})` : ""}`));
  }

  private async call(cmd: string, ...args: (string | number)[]) {
    if (this.closed) throw new TextError(l("Verbindung beendet", "Connection closed"));
    return this.check(cmd, await this.bridge.call(cmd, ...args));
  }

  /** Vorgänge auf dem Bus laufen strikt nacheinander. */
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => {});
    return p;
  }

  private async write(data: string, flags: number, timeout = 250) {
    log("tx", "J2534", data);
    await this.call("write", hex(flags), data, timeout);
    this.lastBus = Date.now();
  }

  /** Empfangene Nachrichten ohne Echo der eigenen Sendung. */
  private async read(timeout: number): Promise<Msg[]> {
    const text = await this.call("read", Math.max(1, Math.round(timeout)));
    const out: Msg[] = [];
    for (const part of text.split(" ").filter(Boolean)) {
      const [status, data] = part.split(":");
      const m = { status: parseInt(status, 16), data: hexToBytes(data) };
      if (m.status & (RX.txEcho | RX.txDone)) continue;
      if (!(m.status & RX.firstFrame)) log("rx", "J2534", bytesToHex(m.data));
      out.push(m);
    }
    return out;
  }

  // ---------- Verbinden ----------

  async connect() {
    log("info", "Adapter", `J2534-Gerät öffnen: ${this.device.name} (${this.device.vendor})`);
    const r = await this.bridge.open(this.device.id);
    if (this.closed) throw new TextError(l("Verbindung beendet", "Connection closed"));
    if (r.code) {
      log("error", "J2534", `Öffnen: Fehler ${r.code} ${r.text}`);
      if (r.code >= 1000) throw new TextError(l("Der J2534-Treiber „{0}“ lässt sich nicht laden. Bitte die Software des Adapterherstellers neu installieren.", "The J2534 driver “{0}” cannot be loaded. Please reinstall the adapter manufacturer's software.", this.device.name));
      if (r.code === ERR.helper) throw new TextError(l("Der J2534-Treiber „{0}“ reagiert nicht.", "The J2534 driver “{0}” is not responding.", this.device.name));
      throw new TextError(l("„{0}“ antwortet nicht. Ist der Adapter angeschlossen und kein anderes Diagnoseprogramm offen?", "“{0}” is not responding. Is the adapter plugged in and no other diagnostic program open?", this.device.name));
    }
    const [fw, dll, api] = r.text.split("\t").map(s => s.trim());
    this.info.firmware = [fw && `Firmware ${fw}`, dll && `DLL ${dll}`, api && `API ${api}`].filter(Boolean).join(" · ");
  }

  async disconnect() {
    this.closed = true;
    clearInterval(this.keepAlive);
    await this.bridge.close();
  }

  async readVoltage() {
    const mv = Number(await this.locked(() => this.call("vbatt")));
    if (!mv) throw new TextError(l("Spannung nicht lesbar", "Voltage not readable"));
    return mv / 1000;
  }

  // ---------- Fahrzeugsuche ----------

  findVehicle(): Promise<boolean> { return this.locked(() => this.search()); }

  private async search() {
    clearInterval(this.keepAlive);
    this.capabilities.delete("uds.read");
    this.info.protocol = undefined;
    this.expected.clear();
    let busSpeed = 0;
    for (const bus of [...CAN_BUSES, ...K_LINES]) {
      // Auf einem laufenden Bus nicht mit falscher Geschwindigkeit senden.
      if (bus.kind === "can" && busSpeed && bus.baud !== busSpeed) continue;
      this.bus = undefined;
      try {
        await this.call("disconnect");
        let found: boolean;
        if (bus.kind === "can") {
          const p = await this.probeCan(bus);
          if (p.traffic) busSpeed = bus.baud;
          found = p.found;
        } else found = await this.startK(bus) && (await this.requestK(bus, [0x01, 0x00])).length > 0;
        if (found) {
          this.bus = bus;
          this.info.protocol = bus.name;
          if (bus.kind === "can" && !bus.ext) this.capabilities.add("uds.read");
          if (bus.kind === "k") this.keepAlive = window.setInterval(() => this.keepSession(bus), 1000);
          log("info", "Adapter", `Fahrzeug antwortet über ${bus.name}`);
          return true;
        }
      } catch (e) {
        // Nicht jeder Adapter kann jedes Protokoll: nächstes versuchen.
        if (this.closed || !(e instanceof DriverError) || e.code === ERR.helper) throw e;
      }
      log("info", "Adapter", `Keine Antwort vom Fahrzeug über ${bus.name}`);
    }
    return false;
  }

  /** Mit rohen CAN-Botschaften feststellen, welche Steuergeräte antworten, dann den ISO-TP-Kanal öffnen. */
  private async probeCan(bus: CanBus) {
    const flags = bus.ext ? CAN_29BIT : 0;
    await this.call("connect", PROTO.CAN, hex(flags), bus.baud);
    // Erst zuhören: Verkehr auf dem Bus bestätigt die Geschwindigkeit.
    await this.call("filter", FILTER.pass, hex(flags), id4(0), id4(0), "-");
    const traffic = (await this.read(150)).length > 0;
    await this.call("nofilter");
    await this.call("filter", FILTER.pass, hex(flags), bus.ext ? "FFFFFF00" : "FFFFFFF8", bus.ext ? "18DAF100" : "000007E8", "-");
    await this.call("clearrx");
    const found = new Set<number>();
    for (let attempt = 0; attempt < 3 && !found.size; attempt++) {
      try {
        await this.write((bus.ext ? "18DB33F1" : "000007DF") + "0201000000000000", flags);
      } catch (e) {
        if (!(e instanceof DriverError) || e.code !== ERR.timeout) throw e;
        break; // niemand bestätigt die Botschaft: falscher Bus
      }
      const end = Date.now() + 300;
      while (Date.now() < end) {
        for (const m of await this.read(end - Date.now())) {
          if (m.data[5] === 0x41 && m.data[6] === 0x00) found.add(canId(m.data));
        }
      }
    }
    await this.call("disconnect");
    if (!found.size) return { traffic, found: false };
    await this.call("connect", PROTO.ISO15765, hex(flags), bus.baud);
    this.responders = [...found].sort((a, b) => a - b).slice(0, 8);
    this.filters = "";
    return { traffic, found: true };
  }

  /** Flusskontrollfilter setzen; Adapter haben höchstens zehn, daher immer nur für die aktuelle Aufgabe. */
  private async useFilters(key: string, pairs: EcuAddress[], flags: number) {
    if (this.filters === key) return;
    this.filters = "";
    await this.call("nofilter");
    for (const p of pairs) await this.call("filter", FILTER.flow, hex(flags), "FFFFFFFF", id4(p.rx), id4(p.tx));
    this.filters = key;
  }

  // ---------- Anfragen ----------

  obdRequest(payload: number[]): Promise<EcuResponse[]> {
    return this.locked(async () => {
      const bus = this.bus;
      if (!bus) throw new TextError(l("Verbindung beendet", "Connection closed"));
      const tries = OBD_READ.has(payload[0]) ? 2 : 1;
      for (let i = 1; ; i++) {
        const out = bus.kind === "can" ? await this.requestCan(bus, payload) : await this.requestK(bus, payload);
        if (out.length || i >= tries) return out;
        // K-Leitung: Sitzung kann abgelaufen sein, neu anmelden.
        if (bus.kind === "k" && !await this.startK(bus)) return out;
      }
    });
  }

  private async requestCan(bus: CanBus, payload: number[]): Promise<EcuResponse[]> {
    const flags = FRAME_PAD | (bus.ext ? CAN_29BIT : 0);
    // 11 Bit: Antwort-ID − 8. 29 Bit: Sender und Empfänger in der ID vertauscht.
    const tx = (rx: number) => bus.ext ? 0x18da00f1 + ((rx & 0xff) << 8) : rx - 8;
    await this.useFilters("obd", this.responders.map(rx => ({ rx, tx: tx(rx) })), flags);
    await this.call("clearrx");
    await this.write((bus.ext ? "18DB33F1" : "000007DF") + join(payload), flags).catch(e => {
      if (!(e instanceof DriverError) || e.code !== ERR.timeout) throw e;
    });
    const key = payload.slice(0, 2).join();
    // Nur bei Messwerten: beim Fehlerspeicher darf kein Steuergerät fehlen.
    const want = (payload[0] === 0x01 && this.expected.get(key)) || this.responders.length;
    const out = new Map<number, number[]>();
    let end = Date.now() + 500;
    while (Date.now() < end && out.size < want) {
      for (const m of await this.read(end - Date.now())) {
        if (m.status & RX.firstFrame) { end = Math.max(end, Date.now() + 2000); continue; }
        const d = m.data.slice(4);
        if (d[0] === 0x7f && d[1] === payload[0] && d[2] === 0x78) end = Date.now() + 5000;
        else if (d[0] === payload[0] + 0x40) { out.set(canId(m.data), d.slice(1)); end = Math.min(end, Date.now() + 150); }
      }
    }
    if (out.size) this.expected.set(key, Math.max(out.size, this.expected.get(key) ?? 0));
    return [...out].sort((a, b) => a[0] - b[0]).map(([id, data]) => ({ header: hex(id, 3), data }));
  }

  responding(): EcuAddress[] {
    return this.bus?.kind === "can" && !this.bus.ext ? [...this.responders].sort((a, b) => a - b).map(rx => ({ tx: rx - 8, rx })) : [];
  }

  udsRequest(ecu: EcuAddress, payload: number[]): Promise<number[]> {
    return this.locked(async () => {
      const bus = this.bus;
      if (bus?.kind !== "can" || bus.ext) throw new TextError(l("UDS nur über CAN verfügbar", "UDS is only available over CAN"));
      await this.useFilters(`${ecu.tx}/${ecu.rx}`, [ecu], FRAME_PAD);
      await this.call("clearrx");
      await this.write(id4(ecu.tx) + join(payload), FRAME_PAD);
      let end = Date.now() + 1000;
      while (Date.now() < end) {
        for (const m of await this.read(end - Date.now())) {
          if (canId(m.data) !== ecu.rx) continue;
          if (m.status & RX.firstFrame) { end = Date.now() + 5000; continue; }
          const d = m.data.slice(4);
          if (d[0] === 0x7f && d[1] === payload[0] && d[2] === 0x78) { end = Date.now() + 5000; continue; }
          if (d[0] === payload[0] + 0x40 || (d[0] === 0x7f && d[1] === payload[0])) return d;
        }
      }
      throw new TextError(l("Keine Antwort vom Steuergerät", "No response from the control unit"));
    });
  }

  // ---------- K-Leitung ----------

  /** Kanal öffnen und Steuergerät wecken. false = keine Antwort. */
  private async startK(bus: KLine): Promise<boolean> {
    await this.call("disconnect");
    await this.call("connect", bus.proto, "0", 10400);
    await this.call("filter", FILTER.pass, "0", "00", "00", "-");
    await sleep(300); // Ruhezeit auf der Leitung vor dem Wecken
    try {
      const r = hexToBytes(await this.call(...(bus.fast ? ["fastinit", "C133F181"] : ["slowinit", "33"]) as [string, string]));
      this.lastBus = Date.now();
      if (bus.fast) return r.includes(0xc1);
      // Schlüsselbytes: 08 08 und 94 94 stehen für ISO 9141-2, alles andere für KWP.
      const iso9141 = (r[0] === 0x08 && r[1] === 0x08) || (r[0] === 0x94 && r[1] === 0x94);
      return iso9141 === (bus.proto === PROTO.ISO9141);
    } catch (e) {
      if (this.closed || !(e instanceof DriverError) || e.code === ERR.helper) throw e;
      return false;
    }
  }

  private async requestK(bus: KLine, payload: number[]): Promise<EcuResponse[]> {
    await this.call("clearrx");
    const kwp = bus.proto === PROTO.ISO14230;
    await this.write(join([...(kwp ? [0xc0 | payload.length, 0x33, 0xf1] : [0x68, 0x6a, 0xf1]), ...payload]), 0, 1000);
    const byEcu = new Map<string, number[]>();
    let end = Date.now() + 500;
    while (Date.now() < end) {
      for (const m of await this.read(end - Date.now())) {
        if (m.status & RX.firstFrame) continue; // nur Hinweis auf eine beginnende Nachricht
        const f = m.data;
        // Länge aus dem KWP-Kopf bzw. höchstens sieben Datenbytes: eine mitgelieferte Prüfsumme fällt weg.
        const d = f.slice(3, 3 + (kwp && f[0] & 0x3f ? f[0] & 0x3f : 7));
        if (d[0] !== payload[0] + 0x40) continue;
        this.lastBus = Date.now();
        const header = bytesToHex(f.slice(0, 3));
        const known = byEcu.get(header);
        if (known) appendLegacyFrame(known, d);
        else byEcu.set(header, d);
        end = Date.now() + 150;
      }
    }
    return [...byEcu].map(([header, d]) => ({ header, data: d.slice(1) }));
  }

  /** Ohne Anfrage innerhalb von fünf Sekunden beendet das Steuergerät die Sitzung. */
  private keepSession(bus: KLine) {
    if (this.closed || Date.now() - this.lastBus < 3000) return;
    this.lastBus = Date.now();
    this.locked(() => this.requestK(bus, [0x01, 0x00])).catch(e => log("warn", "Adapter", "Sitzung nicht gehalten:", e));
  }
}

const canId = (d: number[]) => ((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0;
