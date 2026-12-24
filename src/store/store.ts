/**
 * Lokale Datenhaltung (Prototyp): Kunden, Fahrzeuge, Diagnosesitzungen, Protokoll, Einstellungen.
 * Gleiche Schnittstelle wie später das Cloud-Backend (Repository-Muster) – nur die Implementierung wechselt.
 */
import type { AuditEntry, Customer, Lang, Role, Session, Vehicle } from "../core/types";

export interface Settings {
  lang: Lang;
  theme: "dark" | "light" | "system";
  role: Role;
  user: string;
  ai: "rules" | "claude";
  apiKey: string;
  /** Anzeigegröße der Windows-App: "auto" oder Faktor, z. B. "0.8". */
  zoom: string;
}

export interface Db {
  settings: Settings;
  customers: Customer[];
  vehicles: Vehicle[];
  sessions: Session[];
  audit: AuditEntry[];
}

const KEY = "kfzdiag.v1";

const seed = (): Db => ({
  settings: { lang: "de", theme: "dark", role: "technician", user: "Werkstatt", ai: "rules", apiKey: "", zoom: "auto" },
  customers: [],
  vehicles: [],
  sessions: [],
  audit: [],
});

export interface Repository {
  load(): Db;
  save(db: Db): void;
}

export class LocalRepository implements Repository {
  load(): Db {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return seed();
      const db = JSON.parse(raw) as Db;
      return { ...seed(), ...db, settings: { ...seed().settings, ...db.settings } };
    } catch {
      return seed();
    }
  }
  save(db: Db) {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* Speicher nicht verfügbar */ }
  }
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
