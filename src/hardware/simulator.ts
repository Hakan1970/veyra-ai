/**
 * Demo-Fahrzeug: ein simulierter Golf 2.0 TDI mit mehreren Steuergeräten.
 * Spricht dieselbe Schnittstelle wie echte Adapter (OBD-II-Modi und UDS-Dienste),
 * damit alle Abläufe ohne Fahrzeug getestet werden können.
 * Die Oberfläche kennzeichnet diesen Modus überall als "Demo".
 */
import { l, TextError } from "../core/lang";
import type { AdapterInfo, Capability, DiagnosticAdapter, EcuAddress, EcuResponse } from "../core/types";
import { SID } from "../protocol/uds";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface SimEcu {
  name: string;
  addr: EcuAddress;
  dids: Record<number, number[]>;
  dtcs: { hi: number; lo: number; status: number }[];
}

const ascii = (s: string) => [...s].map(c => c.charCodeAt(0));

export const SIM_VIN = "WVWZZZCDZMW123456";

/** Fehlerbild: Injektor Zylinder 1 + schwache Batterie mit Folgefehlern in anderen Steuergeräten. */
function buildEcus(): SimEcu[] {
  return [
    { name: "Motorelektronik", addr: { tx: 0x7e0, rx: 0x7e8 }, dids: {
        0xf187: ascii("04L906056KP"), 0xf189: ascii("0007"), 0xf191: ascii("H09"), 0xf197: ascii("R4 2.0L EDC17"),
        0x0600: [0x00, 0x00, 0x08, 0x00, 0x11, 0x00, 0x00, 0x00], // Codierwort
        0x0610: ascii("AB12CD"), 0x0611: ascii("EF34GH"), 0x0612: ascii("IJ56KL"), 0x0613: ascii("MN78OP"), // Injektor-IMA Zyl. 1–4
      },
      dtcs: [
        { hi: 0x03, lo: 0x01, status: 0x2f }, // P0301 aktiv
        { hi: 0x02, lo: 0x01, status: 0x28 }, // P0201 gespeichert
        { hi: 0x02, lo: 0x63, status: 0x2c }, // P0263 Zylinder 1 Beitrag/Balance, ausstehend
      ] },
    { name: "Getriebeelektronik", addr: { tx: 0x7e1, rx: 0x7e9 }, dids: { 0xf187: ascii("0DD300012F"), 0xf189: ascii("4123"), 0xf197: ascii("DQ381") }, dtcs: [] },
    { name: "ABS / ESP", addr: { tx: 0x713, rx: 0x77d }, dids: { 0xf187: ascii("5Q0907379BL"), 0xf189: ascii("0230"), 0xf197: ascii("ESC MK100") },
      dtcs: [{ hi: 0xd5, lo: 0x62, status: 0x28 }] }, // U1562 Spannung Klemme 30 zu niedrig (sporadisch)
    { name: "Airbag", addr: { tx: 0x715, rx: 0x77f }, dids: { 0xf187: ascii("5Q0959655BJ"), 0xf189: ascii("0662"), 0xf197: ascii("AirbagVW20") }, dtcs: [] },
    { name: "Bordnetzsteuergerät", addr: { tx: 0x70e, rx: 0x778 }, dids: { 0xf187: ascii("5Q0937084CQ"), 0xf189: ascii("0458"), 0xf197: ascii("BCM PQ37"),
        0x0600: [0x2a, 0x1c, 0x04, 0x00, 0x8e, 0x00, 0x10, 0x02] },
      dtcs: [{ hi: 0x96, lo: 0x0b, status: 0x28 }] }, // B160B Batteriespannung zu niedrig
    { name: "Schalttafeleinsatz", addr: { tx: 0x714, rx: 0x77e }, dids: { 0xf187: ascii("5G1920790B"), 0xf189: ascii("0411"), 0xf197: ascii("KOMBI") }, dtcs: [] },
    { name: "Klimaanlage", addr: { tx: 0x746, rx: 0x7b0 }, dids: { 0xf187: ascii("5G0907044DE"), 0xf189: ascii("0910"), 0xf197: ascii("Climatronic") }, dtcs: [] },
    { name: "Gateway", addr: { tx: 0x710, rx: 0x77a }, dids: { 0xf187: ascii("5Q0907530AA"), 0xf189: ascii("2185"), 0xf197: ascii("GW MQB") },
      dtcs: [{ hi: 0xd0, lo: 0x01, status: 0x08 }] }, // U1001 sporadische Kommunikationsstörung
    { name: "Lenkhilfe", addr: { tx: 0x712, rx: 0x77c }, dids: { 0xf187: ascii("5Q1909144R"), 0xf189: ascii("3060"), 0xf197: ascii("EPS ZFLS") }, dtcs: [] },
    { name: "Fahrerassistenz Front", addr: { tx: 0x757, rx: 0x7c1 }, dids: { 0xf187: ascii("5Q0907572H"), 0xf189: ascii("0310"), 0xf197: ascii("ACC Radar") }, dtcs: [] },
  ];
}

export class SimulatorAdapter implements DiagnosticAdapter {
  info: AdapterInfo = { kind: "simulator", name: "Demo-Fahrzeug", protocol: "ISO 15765-4 CAN 11/500", isDemo: true };
  capabilities = new Set<Capability>(["obd2", "obd2.clear", "voltage", "uds.read", "uds.write", "uds.routine", "uds.security", "uds.flash"]);
  ecus = buildEcus();
  charger = false;
  engineRunning = true;
  private t0 = Date.now();
  private unlocked = new Set<number>();

  async connect() { await sleep(600); }
  async disconnect() {}

  async readVoltage() {
    await sleep(40);
    const base = this.charger ? 13.7 : this.engineRunning ? 13.9 : 11.95;
    return Math.round((base + (Math.random() - 0.5) * 0.12) * 100) / 100;
  }

  /** Simulierte Messwerte mit realistischem Verlauf (Leerlauf mit Aussetzer auf Zylinder 1). */
  private live(pid: number): number[] | undefined {
    const t = (Date.now() - this.t0) / 1000;
    const miss = Math.sin(t * 3.1) > 0.92 ? -60 : 0;
    const rpm = this.engineRunning ? 820 + Math.sin(t * 1.7) * 25 + miss : 0;
    const enc2 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
    switch (pid) {
      case 0x00: return [0xbe, 0x3f, 0xb8, 0x13];
      case 0x20: return [0x80, 0x07, 0xb0, 0x11];
      case 0x40: return [0x7a, 0xdc, 0x80, 0x00];
      case 0x04: return [Math.round((22 + Math.sin(t) * 3) * 2.55)];
      case 0x05: return [Math.round(Math.min(90, 40 + t * 0.8)) + 40];
      case 0x0b: return [Math.round(102 + Math.sin(t * 2) * 3)];
      case 0x0c: return enc2(Math.round(rpm * 4));
      case 0x0d: return [0];
      case 0x0f: return [28 + 40];
      case 0x10: return enc2(Math.round((9.8 + Math.sin(t * 1.7) * 0.6) * 100));
      case 0x11: return [Math.round(0.8 * 2.55)];
      case 0x23: return enc2(Math.round((320 + Math.sin(t * 2.3) * 22 + miss * 0.5) * 10)); // bar*10 -> 10 kPa Einheiten
      case 0x2c: return [Math.round(35 * 2.55)];
      case 0x33: return [99];
      case 0x42: return enc2(Math.round(this.voltageNow() * 1000));
      case 0x46: return [6 + 40];
      case 0x5c: return [Math.round(Math.min(95, 35 + t * 0.7)) + 40];
      default: return undefined;
    }
  }

  private voltageNow() { return this.charger ? 13.7 : this.engineRunning ? 13.9 : 11.95; }

  async obdRequest(payload: number[]): Promise<EcuResponse[]> {
    await sleep(25 + Math.random() * 30);
    const [mode, pid] = payload;
    const engine = this.ecus[0];
    if (mode === 0x01) {
      const d = this.live(pid);
      return d ? [{ header: "7E8", data: [pid, ...d] }] : [];
    }
    if (mode === 0x02) {
      // Freeze-Frame 0: eingefroren beim ersten Aussetzer auf Zylinder 1
      if (pid === 0x02) return [{ header: "7E8", data: [0x02, 0x00, 0x03, 0x01] }];
      const frozen: Record<number, number[]> = { 0x04: [87], 0x05: [124], 0x0c: [0x0d, 0x48], 0x0d: [0], 0x10: [0x04, 0x10], 0x23: [0x0c, 0x80], 0x42: [0x2e, 0xe0] };
      return frozen[pid] ? [{ header: "7E8", data: [pid, 0x00, ...frozen[pid]] }] : [];
    }
    if (mode === 0x03 || mode === 0x07 || mode === 0x0a) {
      const want = mode === 0x03 ? 0x08 : mode === 0x07 ? 0x04 : 0x08;
      const out: EcuResponse[] = [];
      for (const ecu of this.ecus.slice(0, 2)) {
        const codes = ecu.dtcs.filter(d => (d.status & want) && (d.hi & 0xc0) === 0);
        if (mode === 0x0a && ecu !== engine) continue;
        out.push({ header: ecu.addr.rx.toString(16).toUpperCase(), data: [codes.length, ...codes.flatMap(d => [d.hi, d.lo])] });
      }
      return out;
    }
    if (mode === 0x04) {
      for (const ecu of this.ecus.slice(0, 2)) ecu.dtcs = ecu.dtcs.filter(d => d.status & 0x01 && d.hi === 0x03); // aktiver Aussetzer kehrt zurück
      return [{ header: "7E8", data: [] }];
    }
    if (mode === 0x09 && pid === 0x02) return [{ header: "7E8", data: [0x02, 0x01, ...ascii(SIM_VIN)] }];
    return [];
  }

  async udsRequest(addr: EcuAddress, p: number[]): Promise<number[]> {
    await sleep(30 + Math.random() * 40);
    const ecu = this.ecus.find(e => e.addr.tx === addr.tx);
    if (!ecu) throw new TextError(l("Keine Antwort vom Steuergerät", "No response from the control unit"));
    const neg = (nrc: number) => [0x7f, p[0], nrc];
    switch (p[0]) {
      case SID.DiagnosticSessionControl: return [0x50, p[1], 0x00, 0x32, 0x01, 0xf4];
      case SID.TesterPresent: return [0x7e, 0x00];
      case SID.ReadDataByIdentifier: {
        const did = (p[1] << 8) | p[2];
        const v = ecu.dids[did];
        return v ? [0x62, p[1], p[2], ...v] : neg(0x31);
      }
      case SID.ReadDTCInformation:
        return [0x59, 0x02, 0xff, ...ecu.dtcs.flatMap(d => [d.hi, d.lo, 0x00, d.status])];
      case SID.ClearDiagnosticInformation:
        ecu.dtcs = ecu.dtcs.filter(d => d.hi === 0x03 && d.lo === 0x01 && this.engineRunning);
        return [0x54];
      case SID.SecurityAccess:
        if (p[1] % 2 === 1) return [0x67, p[1], 0x12, 0x34, 0x56, 0x78];
        this.unlocked.add(addr.tx);
        return [0x67, p[1]];
      case SID.WriteDataByIdentifier: {
        if (!this.unlocked.has(addr.tx)) return neg(0x33);
        const did = (p[1] << 8) | p[2];
        ecu.dids[did] = p.slice(3);
        return [0x6e, p[1], p[2]];
      }
      case SID.RoutineControl:
        await sleep(900);
        return [0x71, p[1], p[2], p[3], 0x00];
      default:
        return neg(0x11);
    }
  }
}
