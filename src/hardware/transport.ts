import { l, TextError, type L } from "../core/lang";
import { log } from "../ui/log";
/**
 * Byte-Transporte für serielle Diagnoseadapter.
 * Web Bluetooth (BLE) läuft in Chrome/Edge auf Android, Windows, macOS, ChromeOS.
 * Web Serial (USB) läuft in Chrome/Edge auf dem Desktop.
 * Klassische Bluetooth-Adapter (SPP) sind im Browser nicht erreichbar – dafür später die native Android-Hülle.
 */

/* Minimale Typen, da Web Bluetooth / Web Serial nicht in lib.dom enthalten sind. */
interface BleCharacteristic extends EventTarget {
  uuid: string;
  properties: { write: boolean; writeWithoutResponse: boolean; notify: boolean };
  value?: DataView;
  startNotifications(): Promise<BleCharacteristic>;
  writeValue(v: BufferSource): Promise<void>;
  writeValueWithoutResponse?(v: BufferSource): Promise<void>;
}
interface BleService { getCharacteristics(): Promise<BleCharacteristic[]> }
interface BleServer { connected: boolean; getPrimaryServices(): Promise<BleService[]>; disconnect(): void }
interface BleDevice extends EventTarget { name?: string; gatt?: { connect(): Promise<BleServer> } }
interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

export interface ByteTransport {
  readonly label: string;
  /** Wird aufgerufen, wenn die Verbindung unerwartet abreißt (Kabel gezogen, Bluetooth weg). */
  onLost?(cb: (reason: L) => void): void;
  open(): Promise<void>;
  close(): Promise<void>;
  write(text: string): Promise<void>;
  onData(cb: (text: string) => void): void;
}

/** Bekannte GATT-Dienste von ELM327-BLE-Adaptern (Vgate iCar Pro, OBDLink CX, Veepeak BLE u. a.). */
const BLE_SERVICES = [
  0xfff0, 0xffe0, 0x18f0,
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];

export const bleSupported = () => typeof navigator !== "undefined" && "bluetooth" in navigator;
export const serialSupported = () => typeof navigator !== "undefined" && "serial" in navigator;

export class BleTransport implements ByteTransport {
  label = "Bluetooth LE";
  private server?: BleServer;
  private tx?: BleCharacteristic;
  private listeners: ((t: string) => void)[] = [];
  private dec = new TextDecoder();

  async open() {
    const bt = (navigator as any).bluetooth;
    const device: BleDevice = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
    log("info", "Adapter", `Bluetooth-Gerät gewählt: ${device.name ?? "ohne Namen"}`);
    this.label = device.name ?? "Bluetooth LE";
    device.addEventListener("gattserverdisconnected", () => { if (!this.closing) this.lost.forEach(f => f(l("Bluetooth-Verbindung getrennt", "Bluetooth connection lost"))); });
    this.server = await device.gatt!.connect();
    const services = await this.server.getPrimaryServices();
    let rx: BleCharacteristic | undefined;
    for (const s of services) {
      for (const c of await s.getCharacteristics()) {
        if (!rx && c.properties.notify) rx = c;
        if (!this.tx && (c.properties.write || c.properties.writeWithoutResponse)) this.tx = c;
      }
    }
    if (!rx || !this.tx) throw new TextError(l("Adapter bietet keinen seriellen BLE-Dienst an.", "The adapter does not offer a serial BLE service."));
    rx.addEventListener("characteristicvaluechanged", () => {
      const v = rx!.value;
      if (!v) return;
      const text = this.dec.decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
      this.listeners.forEach(f => f(text));
    });
    await rx.startNotifications();
  }

  private closing = false;
  private lost: ((r: L) => void)[] = [];
  onLost(cb: (r: L) => void) { this.lost.push(cb); }

  async close() { this.closing = true; this.server?.disconnect(); }

  async write(text: string) {
    const data = new TextEncoder().encode(text);
    // BLE-Pakete sind oft auf 20 Byte begrenzt.
    for (let i = 0; i < data.length; i += 20) {
      const chunk = data.slice(i, i + 20);
      if (this.tx!.properties.writeWithoutResponse && this.tx!.writeValueWithoutResponse) await this.tx!.writeValueWithoutResponse(chunk);
      else await this.tx!.writeValue(chunk);
    }
  }

  onData(cb: (t: string) => void) { this.listeners.push(cb); }
}

export class SerialTransport implements ByteTransport {
  label = "USB";
  private port?: SerialPortLike;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private listeners: ((t: string) => void)[] = [];

  private closing = false;
  private lost: ((r: L) => void)[] = [];
  onLost(cb: (r: L) => void) { this.lost.push(cb); }

  /** Übliche Werkseinstellungen: ELM327-Klone 38400, OBDLink/vLinker 115200, alte Klone 9600. */
  static readonly RATES = [38400, 115200, 9600, 230400, 500000];
  private rate = 0;
  private switching = false;

  constructor(private baudRate = 38400) {}

  async open() {
    this.port = await (navigator as any).serial.requestPort();
    (this.port as any).addEventListener?.("disconnect", () => { if (!this.closing) this.lost.forEach(f => f(l("Adapter abgezogen oder COM-Port getrennt", "Adapter unplugged or COM port disconnected"))); });
    await this.start(this.baudRate);
  }

  /** Nächste Baudrate am selben Port probieren; false, wenn alle durch sind. */
  async nextRate(): Promise<boolean> {
    const rates = SerialTransport.RATES.filter(r => r !== this.baudRate);
    if (this.rate >= rates.length) return false;
    this.switching = true;
    await this.reader?.cancel().catch(() => {});
    this.reader?.releaseLock();
    await this.port?.close().catch(() => {});
    await this.start(rates[this.rate++]);
    this.switching = false;
    return true;
  }

  private async start(baudRate: number) {
    log("info", "Adapter", `COM-Port öffnen mit ${baudRate} Baud`);
    this.label = `USB/COM · ${baudRate} Baud`;
    await this.port!.open({ baudRate });
    this.reader = this.port!.readable!.getReader();
    const dec = new TextDecoder();
    (async () => {
      try {
        for (;;) {
          const { value, done } = await this.reader!.read();
          if (done) break;
          const text = dec.decode(value);
          this.listeners.forEach(f => f(text));
        }
      } catch (e) {
        if (!this.closing && !this.switching) { log("error", "Adapter", "Lesen vom COM-Port abgebrochen:", e); this.lost.forEach(f => f(l("Verbindung zum COM-Port abgebrochen", "Connection to the COM port lost"))); }
      }
    })();
  }

  async close() {
    this.closing = true;
    await this.reader?.cancel().catch(() => {});
    await this.port?.close().catch(() => {});
  }

  async write(text: string) {
    const w = this.port!.writable!.getWriter();
    await w.write(new TextEncoder().encode(text));
    w.releaseLock();
  }

  onData(cb: (t: string) => void) { this.listeners.push(cb); }
}
