import { log } from "../ui/log";
/**
 * Diagnose-Dienst: Steuergeräte-Scan, Fehlercodes, Freeze-Frame, Live-Daten, FIN.
 * Wählt automatisch den tiefsten Weg, den Adapter und Datenpaket erlauben:
 * UDS je Steuergerät (Herstellerdiagnose) oder generisches OBD-II.
 */
import { l, tr, TextError } from "./lang";
import type { DiagnosticAdapter, Dtc, DtcStatus, EcuNode, Lang, Vehicle } from "./types";
import { decodeDtc, decodePid, splitPids, parseDtcResponse, parseSupportedPids, parseVin, PIDS } from "../protocol/obd2";
import { DID, SID, UdsError, checkResponse, readDid } from "../protocol/uds";
import { decodeVin } from "../data/vin";
import { ECU_PACKAGES, MAKES, packageFor } from "../data/vehicles";
import { lookupDtc } from "../data/dtc";

const ascii = (b: number[]) => String.fromCharCode(...b.filter(x => x >= 0x20 && x < 0x7f)).trim();

const describe = (code: string, group: string | undefined, lang: Lang) => {
  const d = lookupDtc(code, group);
  return d && tr(d, lang);
};

export function groupOf(v?: Vehicle) {
  return v ? MAKES.find(m => m.id === v.make)?.group : undefined;
}

/** Fortschritt der FIN-Suche; über mehrere Aufrufe wiederverwendet, damit nichts doppelt gefragt wird. */
export interface VinSearch {
  /** Zeitbudget. Danach wird kein weiterer Weg mehr versucht. */
  ms?: number;
  /** Wege, die das Auto klar abgelehnt hat. */
  refused?: Set<string>;
  /** Ausgebliebene Antworten je Weg. */
  silent?: Map<string, number>;
  /** Abbrechen, z. B. weil ein Scan den Adapter braucht. */
  stop?: () => boolean;
}

/**
 * FIN lesen. Zuerst genormt über OBD-II (Modus 09), dann bei jedem Steuergerät, das sich gemeldet hat
 * (Motor zuerst), per UDS (22 F190) und per KWP2000 (1A 90), das ältere Fahrzeuge sprechen. Alles reine Lesedienste.
 * Manche älteren Autos geben die FIN auf keinem dieser Wege aus.
 */
export async function readVin(a: DiagnosticAdapter, search: VinSearch = {}): Promise<string | undefined> {
  const { ms = 20000, refused = new Set<string>(), silent = new Map<string, number>(), stop } = search;
  const pick = (data: number[]) => { const v = parseVin(data); return decodeVin(v).valid ? v : undefined; };
  const obd = "OBD-II 0902";
  const ways: { name: string; read: () => Promise<string | undefined> }[] = [
    { name: obd, read: async () => (await a.obdRequest([0x09, 0x02])).map(r => pick(r.data)).find(Boolean) },
  ];
  for (const ecu of a.udsRequest ? a.responding?.() ?? [] : []) {
    const id = ecu.tx.toString(16).toUpperCase();
    ways.push({ name: `UDS 22F190 an ${id}`, read: async () => pick(checkResponse(0x22, await a.udsRequest!(ecu, readDid(DID.vin))).slice(2)) });
    ways.push({ name: `KWP 1A90 an ${id}`, read: async () => pick(checkResponse(0x1a, await a.udsRequest!(ecu, [0x1a, 0x90])).slice(1)) });
  }
  const end = Date.now() + ms;
  let busy = false;
  for (let round = 0; ; round++) {
    // Bleibt der genormte Weg stumm, die Zeit für die Wege nutzen, die noch offen sind.
    const open = ways.filter(w => !refused.has(w.name));
    const useful = open.filter(w => w.name !== obd || (silent.get(obd) ?? 0) < 2);
    const next = useful.length ? useful : !round || a.lossy ? open : [];
    // Ein zuverlässiger Adapter braucht keine weiteren Durchgänge, wenn das Auto auf keinem Weg reagiert.
    if (!next.length || (round > 1 && !a.lossy && !busy)) return undefined;
    for (const w of next) {
      if (stop?.() || (round && Date.now() > end)) return undefined;
      try {
        const vin = await w.read();
        if (vin) { log("info", "Fahrzeug", `FIN gelesen über ${w.name}`); return vin; }
        silent.set(w.name, (silent.get(w.name) ?? 0) + 1);
        log("info", "Fahrzeug", `FIN über ${w.name}: keine Antwort`);
      } catch (e) {
        if (e instanceof UdsError && e.nrc === 0x21) busy = true; // beschäftigt: gleich noch einmal fragen
        else if (e instanceof UdsError) refused.add(w.name); // klar abgelehnt
        log("info", "Fahrzeug", `FIN über ${w.name}: ${(e as Error).message}`);
      }
    }
  }
}

export async function scan(a: DiagnosticAdapter, v: Vehicle, lang: Lang, progress: (n: number, total: number, name: string) => void): Promise<EcuNode[]> {
  const pkg = a.info.isDemo ? ECU_PACKAGES.VAG : packageFor(v.make);
  if (pkg && a.capabilities.has("uds.read") && a.udsRequest) {
    const out: EcuNode[] = [];
    for (let i = 0; i < pkg.length; i++) {
      const def = pkg[i];
      progress(i, pkg.length, tr(def.name, lang));
      const node: EcuNode = { id: def.id, name: tr(def.name, lang), system: def.system, address: def.addr, status: "no-response", dtcs: [] };
      try {
        const rd = async (did: number) => ascii(checkResponse(SID.ReadDataByIdentifier, await a.udsRequest!(def.addr, readDid(did))).slice(2));
        node.partNumber = await rd(DID.sparePartNumber);
        node.softwareVersion = await rd(DID.softwareVersion).catch(() => undefined);
        const sys = await rd(DID.systemName).catch(() => "");
        if (sys) node.name = `${tr(def.name, lang)} · ${sys}`;
        const resp = checkResponse(SID.ReadDTCInformation, await a.udsRequest!(def.addr, [SID.ReadDTCInformation, 0x02, 0xff]));
        const body = resp.slice(2);
        for (let j = 0; j + 3 < body.length; j += 4) {
          const code = decodeDtc(body[j], body[j + 1]);
          const st = body[j + 3];
          const status: DtcStatus = st & 0x01 ? "active" : st & 0x04 && !(st & 0x08) ? "pending" : "stored";
          node.dtcs.push({ code, ecuId: def.id, status, description: describe(code, "VAG", lang) });
        }
        node.status = node.dtcs.length ? "fault" : "ok";
      } catch (e) {
        node.status = "no-response";
        log("info", "Scan", `${tr(def.name, lang)} (${def.addr.tx.toString(16).toUpperCase()}): ${(e as Error).message}`);
      }
      out.push(node);
    }
    progress(pkg.length, pkg.length, "");
    // Antwortet das Motorsteuergerät nicht per UDS (z. B. Klon-Adapter), den gesetzlichen OBD-Fehlerspeicher dazunehmen.
    if (!out.some(n => n.system === "engine" && n.status !== "no-response")) {
      log("warn", "Scan", "Motorsteuergerät antwortet nicht per Herstellerdiagnose, lese OBD-II-Fehlerspeicher");
      out.unshift(...await scanObd(a, v, lang, progress).catch(() => []));
    }
    await enrichFreezeFrame(a, out);
    return out;
  }
  const out = await scanObd(a, v, lang, progress);
  await enrichFreezeFrame(a, out);
  return out;
}

/** Generischer OBD-II-Scan: Modus 03 (gespeichert), 07 (ausstehend), 0A (permanent). */
async function scanObd(a: DiagnosticAdapter, v: Vehicle, lang: Lang, progress: (n: number, t: number, s: string) => void): Promise<EcuNode[]> {
  const nodes = new Map<string, EcuNode>();
  const name = (h: string) =>
    h === "7E8" ? tr(l("Motorsteuergerät (OBD)", "Engine control (OBD)"), lang)
    : h === "7E9" ? tr(l("Getriebesteuergerät (OBD)", "Transmission control (OBD)"), lang)
    : `OBD ${h}`;
  const group = groupOf(v);
  const modes: [number, DtcStatus][] = [[0x03, "stored"], [0x07, "pending"], [0x0a, "permanent"]];
  for (let i = 0; i < modes.length; i++) {
    const [mode, status] = modes[i];
    progress(i, modes.length, `Mode ${mode.toString(16).padStart(2, "0")}`);
    const isCan = (a as any).can ?? true;
    const answers = await a.obdRequest([mode]);
    // Über CAN muss jedes Motorsteuergerät antworten, auch ohne Fehler. Schweigen darf nicht als „keine Fehler“ gelten.
    if (mode === 0x03 && isCan && !answers.length) throw new TextError(l("Das Auto hat die Abfrage des Fehlerspeichers nicht beantwortet. Bitte erneut scannen.", "The car did not answer the fault memory request. Please scan again."));
    for (const r of answers) {
      const n = nodes.get(r.header) ?? { id: r.header, name: name(r.header), system: r.header === "7E9" ? "transmission" : "engine", status: "ok", dtcs: [] } as EcuNode;
      for (const code of parseDtcResponse(r.data, isCan)) {
        const existing = n.dtcs.find(d => d.code === code);
        if (existing) { if (status === "stored" && existing.status === "pending") existing.status = "stored"; continue; }
        n.dtcs.push({ code, ecuId: r.header, status, description: describe(code, group, lang) });
      }
      n.status = n.dtcs.length ? "fault" : "ok";
      nodes.set(r.header, n);
    }
  }
  progress(modes.length, modes.length, "");
  return [...nodes.values()];
}

/** Freeze-Frame (Modus 02, Rahmen 0) dem auslösenden Fehlercode zuordnen. */
async function enrichFreezeFrame(a: DiagnosticAdapter, nodes: EcuNode[]) {
  try {
    const trig = await a.obdRequest([0x02, 0x02, 0x00]);
    if (!trig.length) return;
    const d = trig[0].data;
    const code = decodeDtc(d[2], d[3]);
    const dtc: Dtc | undefined = nodes.flatMap(n => n.dtcs).find(x => x.code === code);
    if (!dtc) return;
    const ff: Record<string, number> = {};
    for (const p of PIDS.filter(p => [0x04, 0x05, 0x0c, 0x0d, 0x10, 0x23, 0x42].includes(p.pid))) {
      const r = await a.obdRequest([0x02, p.pid, 0x00]);
      const v = r.length ? decodePid(p.pid, r[0].data.slice(2)) : undefined;
      if (v !== undefined) ff[p.id] = v;
    }
    dtc.freezeFrame = ff;
  } catch { /* Freeze-Frame optional */ }
}

export async function clearDtcs(a: DiagnosticAdapter, nodes: EcuNode[]) {
  if (a.capabilities.has("uds.read") && a.udsRequest && nodes.some(n => n.address)) {
    for (const n of nodes.filter(n => n.address && n.dtcs.length))
      await a.udsRequest(n.address!, [SID.ClearDiagnosticInformation, 0xff, 0xff, 0xff]).catch(() => {});
  } else {
    // Löschen wird nie automatisch wiederholt. Ohne Bestätigung nicht als gelöscht melden.
    if (!(await a.obdRequest([0x04])).length) throw new TextError(l("Das Auto hat das Löschen nicht bestätigt. Bitte prüfe das Ergebnis des neuen Scans.", "The car did not confirm the clearing. Please check the result of the new scan."));
  }
}

/** Unterstützte Mode-01-PIDs ermitteln (Bitmasken 00, 20, 40). */
export async function supportedPids(a: DiagnosticAdapter): Promise<Set<number> | undefined> {
  const out = new Set<number>();
  for (const base of [0x00, 0x20, 0x40]) {
    const r = await a.obdRequest([0x01, base]);
    if (!r.length) break;
    parseSupportedPids(base, r[0].data.slice(1)).forEach(p => out.add(p));
    if (!out.has(base + 0x20)) break;
  }
  return out.size ? out : undefined; // nichts gelesen heißt unbekannt, nicht „keine“
}

/** Live-Werte einmal lesen. onValue meldet jeden Wert sofort, nicht erst am Ende des Durchgangs. */
export async function readLive(a: DiagnosticAdapter, ids: string[], onValue?: (id: string, v: number) => void): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const got = (id: string, v: number) => { out[id] = v; onValue?.(id, v); };
  const defs = ids.flatMap(id => PIDS.find(p => p.id === id) ?? []);
  // Bei verlustreichen Adaptern alle Werte mit einer Anfrage holen (über CAN bis zu sechs), sonst sind sie minutenalt.
  const fails = groupFails.get(a) ?? 0;
  if (a.lossy && defs.length > 1 && (fails < 3 || fails % 4 === 0)) {
    let any = false;
    for (let i = 0; i < defs.length; i += 6) {
      const r = await a.obdRequest([0x01, ...defs.slice(i, i + 6).map(p => p.pid)]);
      for (const [pid, data] of r.length ? splitPids(r[0].data) : []) {
        const v = decodePid(pid, data);
        const def = defs.find(p => p.pid === pid);
        if (def && v !== undefined) { any = true; got(def.id, v); }
      }
    }
    if (any) groupFails.set(a, -Infinity); // das Auto kann es: dabei bleiben
    else groupFails.set(a, fails + 1);
    if (fails < 2 || any) return out;
    if (fails === 2) log("info", "Diagnose", "Sammelabfrage ohne Antwort, frage die Live-Werte einzeln ab");
  } else if (a.lossy) groupFails.set(a, fails + 1);
  for (const p of defs) {
    const r = await a.obdRequest([0x01, p.pid]);
    const v = r.length ? decodePid(p.pid, r[0].data.slice(1)) : undefined;
    if (v !== undefined) got(p.id, v);
  }
  return out;
}

/** Durchgänge ohne beantwortete Sammelabfrage. Nicht jedes Auto beherrscht sie, darum danach nur noch gelegentlich versuchen. */
const groupFails = new WeakMap<DiagnosticAdapter, number>();
