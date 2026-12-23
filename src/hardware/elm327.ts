import { l, tr, TextError, type L } from "../core/lang";
import { log } from "../ui/log";
/**
 * Treiber für ELM327-kompatible Adapter (auch STN11xx / OBDLink).
 * Liefert echte OBD-II-Daten. UDS nur eingeschränkt (Single-Frame-Anfragen auf CAN),
 * daher meldet der Treiber keine Schreib-, Routine- oder Flash-Fähigkeiten.
 */
import type { AdapterInfo, Capability, DiagnosticAdapter, EcuAddress, EcuResponse } from "../core/types";
import { bytesToHex, hexToBytes } from "../protocol/obd2";
import type { ByteTransport } from "./transport";

const TIMEOUT_MS = 6000;

export class Elm327Adapter implements DiagnosticAdapter {
  info: AdapterInfo;
  capabilities = new Set<Capability>(["obd2", "obd2.clear", "voltage"]);
  private buffer = "";
  private pending?: { resolve: (s: string) => void; reject: (e: Error) => void; timer: number };
  private queue: Promise<unknown> = Promise.resolve();
  private isCan = true;
  private currentHeader = "";
  private resync = false;
  /** AT-Befehle, die der Adapter mit „?“ ablehnt (typisch für günstige „v2.1“-Klone). */
  readonly unsupported = new Set<string>();
  private lostCb: ((r: L) => void)[] = [];
  /** Verbindung abgerissen: Controller informieren. */
  onLost(cb: (r: L) => void) { this.lostCb.push(cb); }

  constructor(private transport: ByteTransport, kind: "elm327-ble" | "elm327-serial") {
    this.info = { kind, name: "ELM327", isDemo: false };
    transport.onData(t => this.onData(t));
    transport.onLost?.(r => { log("error", "Adapter", tr(r, "de")); this.pending?.reject(new TextError(r)); this.pending = undefined; this.lostCb.forEach(f => f(r)); });
  }

  private onData(text: string) {
    this.buffer += text;
    const i = this.buffer.indexOf(">");
    if (i >= 0 && this.pending) {
      const out = this.buffer.slice(0, i);
      this.buffer = this.buffer.slice(i + 1);
      clearTimeout(this.pending.timer);
      log("rx", "ELM327", out.replace(/\r+/g, " ⏎ ").trim() || "(leer)");
      this.pending.resolve(out);
      this.pending = undefined;
    }
  }

  /** Ein Kommando senden und auf den Prompt ">" warten. Kommandos laufen strikt nacheinander. */
  send(cmd: string, timeout = TIMEOUT_MS): Promise<string> {
    const run = async () => {
      // Nach einer Zeitüberschreitung kann noch eine alte Antwort unterwegs sein: abwarten und verwerfen.
      if (this.resync) {
        this.resync = false;
        await this.transport.write("\r").catch(() => {});
        await new Promise(r => setTimeout(r, 400));
      }
      return new Promise<string>((resolve, reject) => {
        this.buffer = "";
        log("tx", "ELM327", cmd);
        const timer = window.setTimeout(() => {
          this.pending = undefined;
          this.resync = true;
          log("error", "Adapter", `Zeitüberschreitung bei "${cmd}" nach ${timeout} ms`, this.buffer ? `(empfangen: ${JSON.stringify(this.buffer.slice(0, 120))})` : "(keine Antwort)");
          reject(new TextError(l("Zeitüberschreitung bei „{0}“", "Timeout on “{0}”", cmd)));
        }, timeout);
        this.pending = { resolve, reject, timer };
        this.transport.write(cmd + "\r").catch(reject);
      });
    };
    const runChecked = async () => {
      // Günstige Klone verschlucken Befehle, die zu dicht aufeinander folgen.
      await new Promise(r => setTimeout(r, 25));
      const out = await run();
      if (/^AT/i.test(cmd) && /^\s*\?\s*$/.test(out)) {
        const key = cmd.replace(/^AT([A-Z]+).*/i, "AT$1").toUpperCase();
        if (!this.unsupported.has(key)) { this.unsupported.add(key); log("warn", "Adapter", `Adapter kennt den Befehl ${key} nicht (häufig bei Klonen). Veyra arbeitet ohne ihn weiter.`); }
      }
      return out;
    };
    const p = this.queue.then(runChecked, runChecked);
    this.queue = p.catch(() => {});
    return p;
  }

  async connect() {
    await this.transport.open();
    // Antwortet der Adapter nicht verständlich, nacheinander die üblichen Baudraten probieren.
    let id = await this.send("ATZ", 4000).catch(() => "");
    const t = this.transport as any;
    while (!/ELM|OBD|STN|v\d/i.test(id) && typeof t.nextRate === "function" && await t.nextRate()) {
      id = await this.send("ATZ", 3000).catch(() => "");
    }
    if (!/ELM|OBD|STN|v\d/i.test(id)) throw new TextError(l("Adapter antwortet nicht wie ein ELM327. Ist es ein ELM327-, OBDLink- oder vLinker-Adapter?", "The adapter does not respond like an ELM327. Is it an ELM327, OBDLink or vLinker adapter?"));
    this.info.name = this.transport.label;
    this.info.firmware = id.replace(/[\r\n]+/g, " ").trim();
    const sti = await this.send("STI", 2000).catch(() => "");
    if (/STN|OBDLink/i.test(sti)) this.info.firmware += ` · ${sti.trim()}`;
    else if (/v2\.[1-9]/i.test(id)) log("info", "Adapter", "Adapter meldet „v2.1“: meist ein Klon mit eingeschränktem Befehlssatz. Veyra prüft jeden Befehl und weicht aus.");
    for (const c of ["ATE0", "ATL0", "ATS1", "ATH1", "ATAT1", "ATSP0"]) await this.send(c);
    // Erste Anfrage löst die automatische Protokollsuche aus.
    const first = await this.send("0100", 15000);
    if (/UNABLE TO CONNECT|BUS INIT:?\s*\.*\s*ERROR|CAN ERROR|NO DATA/i.test(first)) {
      throw new TextError(l("Adapter verbunden, aber kein Fahrzeug erreicht. Zündung an? Stecker fest in der OBD-Buchse?", "Adapter connected, but no vehicle found. Ignition on? Plug firmly in the OBD socket?"));
    }
    const dp = await this.send("ATDPN");
    const code = dp.trim().replace(/^A/, "");
    this.isCan = ["6", "7", "8", "9", "A", "B", "C"].includes(code);
    const name = await this.send("ATDP");
    this.info.protocol = name.trim();
    if (this.isCan) this.capabilities.add("uds.read");
  }

  async disconnect() { await this.transport.close(); }

  async readVoltage() {
    const r = await this.send("ATRV");
    const v = parseFloat(r.replace(/[^0-9.]/g, ""));
    if (Number.isNaN(v)) throw new TextError(l("Spannung nicht lesbar", "Voltage not readable"));
    return v;
  }

  async obdRequest(payload: number[]): Promise<EcuResponse[]> {
    if (this.isCan && this.currentHeader !== "7DF") {
      await this.send("ATSH7DF");
      await this.send("ATAR");      // Empfangsfilter zurück auf automatisch
      await this.send("ATFCSM0");   // Standard-Flusskontrolle
      this.currentHeader = "7DF";
    }
    const raw = await this.send(bytesToHex(payload).replace(/ /g, ""));
    return this.parse(raw, payload[0] + 0x40);
  }

  async udsRequest(ecu: EcuAddress, payload: number[]): Promise<number[]> {
    if (!this.isCan) throw new TextError(l("UDS nur über CAN verfügbar", "UDS is only available over CAN"));
    const h = ecu.tx.toString(16).toUpperCase().padStart(3, "0");
    if (this.currentHeader !== h) {
      const rx = ecu.rx.toString(16).toUpperCase().padStart(3, "0");
      await this.send(`ATSH${h}`);
      await this.send(`ATCRA${rx}`); // nur Antworten dieses Steuergeräts
      // ELM schickt die Flusskontrolle sonst an (Antwort-ID − 8). Bei VAG-Adressen wie 710/77A wäre das falsch.
      if (ecu.rx - ecu.tx !== 8) {
        await this.send(`ATFCSH${h}`);
        await this.send("ATFCSD300000");
        await this.send("ATFCSM1");
        if (this.unsupported.has("ATFCSH") && !this.unsupported.has("FC-WARN")) {
          this.unsupported.add("FC-WARN");
          log("warn", "Adapter", "Adapter kann die Flusskontrolle nicht umstellen. Bei Steuergeräten mit VAG-Adressen (z. B. 710/77A) können lange Antworten fehlen. Motor-Fehlerspeicher über OBD-II funktioniert trotzdem.");
        }
      } else await this.send("ATFCSM0");
      this.currentHeader = h;
    }
    const req = bytesToHex(payload).replace(/ /g, "");
    // 7F xx 78 = „Antwort folgt“: Lesedienste dürfen wiederholt werden.
    for (let attempt = 0; attempt < 4; attempt++) {
      const raw = await this.send(req, attempt ? 8000 : TIMEOUT_MS);
      const all = this.parse(raw, -1).filter(r => parseInt(r.header, 16) === ecu.rx);
      const resp = all.find(r => !(r.data[0] === 0x7f && r.data[2] === 0x78)) ?? all[0];
      if (!resp) throw new TextError(l("Keine Antwort vom Steuergerät", "No response from the control unit"));
      if (resp.data[0] === 0x7f && resp.data[2] === 0x78) { log("info", "Adapter", "Steuergerät meldet „Antwort folgt“, frage erneut"); continue; }
      return resp.data;
    }
    throw new TextError(l("Steuergerät antwortet nicht rechtzeitig", "The control unit does not respond in time"));
  }

  /**
   * Antwortzeilen auswerten. Mit ATH1 beginnt jede Zeile mit dem Header.
   * CAN: Header (3 Zeichen) + ISO-TP-PCI. Mehrteilige Antworten (First/Consecutive Frames) werden zusammengesetzt.
   * Andere Protokolle: 3 Header-Bytes vorn, Prüfsumme hinten.
   */
  private parse(raw: string, expectSid: number): EcuResponse[] {
    const lines = raw.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
    if (lines.some(l => /NO DATA|UNABLE TO CONNECT|CAN ERROR|BUS INIT.*ERROR/.test(l))) return [];
    const byEcu = new Map<string, { data: number[]; len: number }>();
    for (const line of lines) {
      if (/SEARCHING|STOPPED|BUFFER FULL|DATA ERROR|^ERR\d*|^\?$|^OK$|^>$/i.test(line)) {
        if (/BUFFER FULL|DATA ERROR|ERR/i.test(line)) log("warn", "Adapter", `Adapter meldet: ${line}`);
        continue;
      }
      if (this.isCan) {
        const m = line.match(/^([0-9A-F]{3}|[0-9A-F]{8})\s+(.*)$/i);
        if (!m) continue;
        const header = m[1].toUpperCase();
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
        if (e) e.data.push(...data.slice(2)); // Folge-Frames wiederholen SID/PID
        else byEcu.set(header, { data, len: 0 });
      }
    }
    const out: EcuResponse[] = [];
    for (const [header, e] of byEcu) {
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
