/**
 * OBD-II nach SAE J1979: PID-Definitionen, Dekodierung von Messwerten und Fehlercodes.
 * Reine Funktionen ohne Hardware-Bezug – testbar und wiederverwendbar für jeden Adapter.
 */
import { l } from "../core/lang";
import type { LiveParamDef } from "../core/types";

type Decoder = (b: number[]) => number;

interface PidDef extends LiveParamDef {
  pid: number;
  bytes: number;
  decode: Decoder;
}

const A = (b: number[]) => b[0];
const AB = (b: number[]) => b[0] * 256 + b[1];

/** Mode-01-PIDs, die fast jedes Fahrzeug ab 2001 (Benzin) / 2004 (Diesel) liefert. */
export const PIDS: PidDef[] = [
  { id: "load", pid: 0x04, bytes: 1, name: l("Motorlast", "Engine load"), unit: "%", min: 0, max: 100, decode: b => (A(b) * 100) / 255 },
  { id: "ect", pid: 0x05, bytes: 1, name: l("Kühlmitteltemperatur", "Coolant temp"), unit: "°C", min: -40, max: 130, decode: b => A(b) - 40 },
  { id: "stft1", pid: 0x06, bytes: 1, name: l("Kurzzeit-Gemischkorrektur B1", "Short term fuel trim B1"), unit: "%", min: -25, max: 25, decode: b => (A(b) - 128) * 100 / 128 },
  { id: "ltft1", pid: 0x07, bytes: 1, name: l("Langzeit-Gemischkorrektur B1", "Long term fuel trim B1"), unit: "%", min: -25, max: 25, decode: b => (A(b) - 128) * 100 / 128 },
  { id: "map", pid: 0x0b, bytes: 1, name: l("Saugrohrdruck", "Intake manifold pressure"), unit: "kPa", min: 0, max: 255, decode: A },
  { id: "rpm", pid: 0x0c, bytes: 2, name: l("Drehzahl", "Engine speed"), unit: "1/min", min: 0, max: 7000, decode: b => AB(b) / 4 },
  { id: "speed", pid: 0x0d, bytes: 1, name: l("Geschwindigkeit", "Vehicle speed"), unit: "km/h", min: 0, max: 250, decode: A },
  { id: "timing", pid: 0x0e, bytes: 1, name: l("Zündwinkel", "Timing advance"), unit: "°", min: -64, max: 64, decode: b => A(b) / 2 - 64 },
  { id: "iat", pid: 0x0f, bytes: 1, name: l("Ansauglufttemperatur", "Intake air temp"), unit: "°C", min: -40, max: 80, decode: b => A(b) - 40 },
  { id: "maf", pid: 0x10, bytes: 2, name: l("Luftmasse", "Mass air flow"), unit: "g/s", min: 0, max: 300, decode: b => AB(b) / 100 },
  { id: "tps", pid: 0x11, bytes: 1, name: l("Drosselklappe", "Throttle position"), unit: "%", min: 0, max: 100, decode: b => (A(b) * 100) / 255 },
  { id: "o2s1", pid: 0x14, bytes: 2, name: l("Lambdasonde B1S1", "O2 sensor B1S1"), unit: "V", min: 0, max: 1.275, decode: b => A(b) / 200 },
  { id: "rail", pid: 0x23, bytes: 2, name: l("Raildruck", "Fuel rail pressure"), unit: "bar", min: 0, max: 2500, decode: b => (AB(b) * 10) / 100 },
  { id: "egr", pid: 0x2c, bytes: 1, name: l("AGR-Sollwert", "Commanded EGR"), unit: "%", min: 0, max: 100, decode: b => (A(b) * 100) / 255 },
  { id: "baro", pid: 0x33, bytes: 1, name: l("Luftdruck", "Barometric pressure"), unit: "kPa", min: 70, max: 110, decode: A },
  { id: "volt", pid: 0x42, bytes: 2, name: l("Steuergerätespannung", "Control module voltage"), unit: "V", min: 10, max: 16, decode: b => AB(b) / 1000 },
  { id: "aat", pid: 0x46, bytes: 1, name: l("Außentemperatur", "Ambient air temp"), unit: "°C", min: -40, max: 60, decode: b => A(b) - 40 },
  { id: "oil", pid: 0x5c, bytes: 1, name: l("Öltemperatur", "Oil temperature"), unit: "°C", min: -40, max: 150, decode: b => A(b) - 40 },
];

export const pidById = (id: string) => PIDS.find(p => p.id === id);

/** Antwort auf Mode 01 dekodieren. data = Bytes nach "41 <pid>". */
export function decodePid(pid: number, data: number[]): number | undefined {
  const def = PIDS.find(p => p.pid === pid);
  if (!def || data.length < def.bytes) return undefined;
  return Math.round(def.decode(data) * 100) / 100;
}

/** Antwort auf eine Sammelabfrage (Mode 01 mit mehreren PIDs) zerlegen. Endet beim ersten unbekannten PID, weil dessen Länge fehlt. */
export function splitPids(data: number[]): [number, number[]][] {
  const out: [number, number[]][] = [];
  for (let i = 0; i < data.length;) {
    const def = PIDS.find(p => p.pid === data[i]);
    if (!def || i + 1 + def.bytes > data.length) break;
    out.push([def.pid, data.slice(i + 1, i + 1 + def.bytes)]);
    i += 1 + def.bytes;
  }
  return out;
}

/** Bitmaske aus PID 00/20/40… in Liste unterstützter PIDs umwandeln. */
export function parseSupportedPids(base: number, data: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 32; i++) {
    const byte = data[Math.floor(i / 8)] ?? 0;
    if (byte & (0x80 >> (i % 8))) out.push(base + i + 1);
  }
  return out;
}

const DTC_PREFIX = ["P", "C", "B", "U"];

/** Zwei Bytes → "P0301" (SAE J2012). */
export function decodeDtc(hi: number, lo: number): string {
  const letter = DTC_PREFIX[(hi & 0xc0) >> 6];
  const d1 = (hi & 0x30) >> 4;
  const d2 = hi & 0x0f;
  return `${letter}${d1}${d2.toString(16).toUpperCase()}${lo.toString(16).toUpperCase().padStart(2, "0")}`;
}

/**
 * Antwort auf Mode 03/07/0A dekodieren.
 * Bei CAN steht vor den Codes ein Anzahl-Byte; bei älteren Protokollen nicht.
 */
export function parseDtcResponse(data: number[], isCan: boolean): string[] {
  const body = isCan ? data.slice(1) : data;
  const codes: string[] = [];
  for (let i = 0; i + 1 < body.length; i += 2) {
    if (body[i] === 0 && body[i + 1] === 0) continue;
    codes.push(decodeDtc(body[i], body[i + 1]));
  }
  return codes;
}

/** Mode 09 PID 02 → FIN. Bei CAN beginnt die Nutzlast mit einem Zählbyte. */
export function parseVin(data: number[]): string {
  const ascii = data.filter(b => b >= 0x30 && b <= 0x5a).map(b => String.fromCharCode(b)).join("");
  return ascii.slice(-17);
}

/**
 * Folgebotschaft auf K-Leitung und J1850 anhängen (Antworten kommen dort in Stücken zu höchstens sieben Bytes).
 * Fehlerspeicher (43, 47, 4A): wiederholt wird nur der Dienst, sonst Dienst und PID.
 */
export function appendLegacyFrame(known: number[], frame: number[]) {
  known.push(...frame.slice([0x43, 0x47, 0x4a].includes(frame[0]) ? 1 : 2));
}

/** "41 0C 1A F8" → [0x41,0x0C,0x1A,0xF8] */
export function hexToBytes(s: string): number[] {
  return (s.match(/[0-9A-Fa-f]{2}/g) ?? []).map(h => parseInt(h, 16));
}

export const bytesToHex = (b: number[]) => b.map(x => x.toString(16).toUpperCase().padStart(2, "0")).join(" ");
