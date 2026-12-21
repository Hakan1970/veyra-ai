/**
 * Sicherheits- und Berechtigungsschicht.
 * Entscheidet, ob eine Funktion ausführbar ist, und führt sie über den ProcedureRunner
 * mit Spannungsüberwachung, Sicherung, Verifikation, Wiederherstellung und Protokoll aus.
 */
import type { AuditEntry, Availability, DiagnosticAdapter, EcuAddress, FunctionDef, Lang, Role, Vehicle } from "../core/types";
import { MAKES, packageFor } from "../data/vehicles";
import { SID, checkResponse, readDid, writeDid, startRoutine } from "../protocol/uds";

const RANK: Record<Role, number> = { mechanic: 0, technician: 1, master: 2, admin: 3 };
export const roleAllows = (have: Role, need: Role) => RANK[have] >= RANK[need];

export interface GuardContext {
  adapter?: DiagnosticAdapter;
  vehicle?: Vehicle;
  role: Role;
  voltage?: number;
}

export function availability(f: FunctionDef, ctx: GuardContext): Availability {
  const reasons: Availability["reasons"] = [];
  if (!ctx.adapter) reasons.push({ de: "Kein Adapter verbunden", en: "No adapter connected" });
  else {
    const missing = f.requires.filter(c => !ctx.adapter!.capabilities.has(c));
    if (missing.length) reasons.push({ de: `Adapter unterstützt nicht: ${missing.join(", ")}`, en: `Adapter lacks: ${missing.join(", ")}` });
  }
  const group = ctx.vehicle ? MAKES.find(m => m.id === ctx.vehicle!.make)?.group : undefined;
  if (!f.dataPackages.length) reasons.push({ de: "Kein Herstellerdatenpaket lizenziert", en: "No OEM data package licensed" });
  else if (!f.dataPackages.includes("*") && (!group || !f.dataPackages.includes(group) || !packageFor(ctx.vehicle!.make)))
    reasons.push({ de: "Für diese Marke ist kein Datenpaket hinterlegt", en: "No data package for this make" });
  if (!roleAllows(ctx.role, f.minRole)) reasons.push({ de: `Erfordert Rolle ${ROLE_NAME[f.minRole].de}`, en: `Requires role ${ROLE_NAME[f.minRole].en}` });
  return { available: reasons.length === 0, reasons };
}

export const ROLE_NAME: Record<Role, { de: string; en: string }> = {
  mechanic: { de: "Mechaniker", en: "Mechanic" },
  technician: { de: "Techniker", en: "Technician" },
  master: { de: "Meister", en: "Master technician" },
  admin: { de: "Admin", en: "Admin" },
};

// ---------- Ablauf-Engine ----------

export type StepState = "pending" | "running" | "done" | "failed" | "waiting";

export interface RunEvents {
  onStep(i: number, state: StepState, note?: string): void;
  onVoltage(v: number): void;
  /** Für Schritte vom Typ "instruction" – liefert erst, wenn der Techniker bestätigt. */
  confirm(text: string): Promise<boolean>;
}

export interface RunResult {
  ok: boolean;
  audit: Omit<AuditEntry, "id" | "t" | "user" | "role">;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ascii = (b: number[]) => String.fromCharCode(...b);
const bytes = (s: string) => [...s].map(c => c.charCodeAt(0));

/** Routinen-IDs je Funktion stammen in Produktion aus dem ODX-Datenpaket. */
const ROUTINE_IDS: Record<string, number> = { "dpf-regen": 0x0203, throttle: 0x0110, egr: 0x0111, lambda: 0x0112, crank: 0x0113, "gearbox-adapt": 0x0201, clutch: 0x0202, tpms: 0x0310, sas: 0x0410, "coolant-bleed": 0x0120, adblue: 0x0130, "injector-learn": 0x0140, "adas-cal": 0x0510 };
const SERVICE_DIDS: Record<string, number> = { "oil-reset": 0x2203, "inspection-reset": 0x2204, battery: 0x2a2a, "start-stop": 0x0600 };

export class ProcedureRunner {
  constructor(private adapter: DiagnosticAdapter, private ecu: EcuAddress, private lang: Lang) {}

  private async uds(p: number[]) {
    if (!this.adapter.udsRequest) throw new Error("UDS nicht verfügbar");
    return checkResponse(p[0], await this.adapter.udsRequest(this.ecu, p));
  }

  private async voltageOk(min: number, ev: RunEvents) {
    if (!this.adapter.readVoltage) return true;
    const v = await this.adapter.readVoltage();
    ev.onVoltage(v);
    return v >= min;
  }

  async run(f: FunctionDef, inputs: Record<string, string>, ev: RunEvents): Promise<RunResult> {
    let before = "";
    let after = "";
    const fail = (i: number, note: string): RunResult => {
      ev.onStep(i, "failed", note);
      return { ok: false, audit: { action: f.id, detail: note, before, after, result: "failed" } };
    };
    for (let i = 0; i < f.steps.length; i++) {
      const s = f.steps[i];
      ev.onStep(i, "running");
      // Spannung vor jedem Schritt prüfen – Abbruch, bevor etwas geschrieben wird.
      if (!(await this.voltageOk(f.minVoltage, ev))) {
        return fail(i, this.lang === "de" ? `Spannung unter ${f.minVoltage} V – Ladegerät anschließen` : `Voltage below ${f.minVoltage} V – connect a charger`);
      }
      try {
        if (s.kind === "check") {
          await this.uds([SID.DiagnosticSessionControl, 0x03]);
          await sleep(300);
        } else if (s.kind === "backup") {
          before = await this.backup(f);
        } else if (s.kind === "instruction") {
          ev.onStep(i, "waiting");
          if (!(await ev.confirm(s.text[this.lang]))) {
            ev.onStep(i, "failed", this.lang === "de" ? "Abgebrochen" : "Cancelled");
            return { ok: false, audit: { action: f.id, detail: "aborted by user", before, after, result: "aborted" } };
          }
        } else if (s.kind === "execute") {
          await this.execute(f, inputs, s.uds ?? "");
        } else if (s.kind === "verify") {
          after = await this.backup(f);
          if (f.id === "injector-coding") {
            const want = Object.keys(inputs).sort().map(k => inputs[k].toUpperCase()).join(",");
            if (after !== want) {
              await this.restore(f, before);
              return fail(i, this.lang === "de" ? "Gegenlesen abweichend – Sicherung wiederhergestellt" : "Read-back mismatch – backup restored");
            }
          }
        }
        ev.onStep(i, "done");
      } catch (e) {
        if (before && s.kind === "execute") await this.restore(f, before).catch(() => {});
        return fail(i, (e as Error).message);
      }
    }
    return { ok: true, audit: { action: f.id, detail: JSON.stringify(inputs), before, after, result: "ok" } };
  }

  private async backup(f: FunctionDef): Promise<string> {
    if (f.id === "injector-coding") {
      const codes: string[] = [];
      for (let c = 0; c < 4; c++) codes.push(ascii((await this.uds(readDid(0x0610 + c))).slice(2)));
      return codes.join(",");
    }
    const did = SERVICE_DIDS[f.id] ?? 0xf189;
    try { return (await this.uds(readDid(did))).slice(2).map(b => b.toString(16).padStart(2, "0")).join(" "); }
    catch { return ""; }
  }

  private async restore(f: FunctionDef, before: string) {
    if (f.id !== "injector-coding" || !before) return;
    await this.unlock();
    const codes = before.split(",");
    for (let c = 0; c < codes.length; c++) await this.uds(writeDid(0x0610 + c, bytes(codes[c])));
  }

  private async unlock() {
    const seed = (await this.uds([SID.SecurityAccess, 0x03])).slice(1);
    // Schlüsselberechnung ist herstellerspezifisch und kommt aus dem Datenpaket bzw. dem Herstellerserver.
    const key = seed.map(b => (b ^ 0x5a) & 0xff);
    await this.uds([SID.SecurityAccess, 0x04, ...key]);
  }

  private async execute(f: FunctionDef, inputs: Record<string, string>, tpl: string) {
    if (f.id === "injector-coding") {
      await this.unlock();
      const keys = Object.keys(inputs).sort();
      for (let c = 0; c < keys.length; c++) await this.uds(writeDid(0x0610 + c, bytes(inputs[keys[c]].toUpperCase())));
      if (tpl.startsWith("31")) await this.uds(startRoutine(0x0141));
      return;
    }
    if (f.id in SERVICE_DIDS) {
      await this.unlock();
      await this.uds(writeDid(SERVICE_DIDS[f.id], [0x00, 0x00]));
      return;
    }
    await this.uds(startRoutine(ROUTINE_IDS[f.id] ?? 0x0100));
  }
}

// ---------- Protokoll ----------

export function newAudit(e: Omit<AuditEntry, "id" | "t">): AuditEntry {
  return { ...e, id: crypto.randomUUID(), t: Date.now() };
}
