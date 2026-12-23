/**
 * Mehrsprachigkeit. Jeder Text steht als Paar Deutsch/Englisch direkt an seiner Stelle im Code: l("Speichern", "Save").
 * Alle weiteren Sprachen liegen in src/i18n/<kürzel>.json und sind nach dem englischen Text geschlüsselt.
 * Fehlt dort ein Eintrag, erscheint der englische Text. `npm run i18n:check` meldet Lücken.
 *
 * Neue Sprache: Zeile in LANGS ergänzen, JSON-Datei anlegen, unten importieren, i18n:check laufen lassen.
 */
import tr_ from "../i18n/tr.json";
import fr from "../i18n/fr.json";
import es from "../i18n/es.json";
import it from "../i18n/it.json";
import pl from "../i18n/pl.json";
import nl from "../i18n/nl.json";
import pt from "../i18n/pt.json";
import ro from "../i18n/ro.json";
import cs from "../i18n/cs.json";

/** `name` steht in der Sprachauswahl, `english` in der Anweisung an Claude. */
export const LANGS = {
  de: { name: "Deutsch", english: "German", locale: "de-DE" },
  en: { name: "English", english: "English", locale: "en-GB" },
  tr: { name: "Türkçe", english: "Turkish", locale: "tr-TR" },
  fr: { name: "Français", english: "French", locale: "fr-FR" },
  es: { name: "Español", english: "Spanish", locale: "es-ES" },
  it: { name: "Italiano", english: "Italian", locale: "it-IT" },
  pl: { name: "Polski", english: "Polish", locale: "pl-PL" },
  nl: { name: "Nederlands", english: "Dutch", locale: "nl-NL" },
  pt: { name: "Português", english: "European Portuguese", locale: "pt-PT" },
  ro: { name: "Română", english: "Romanian", locale: "ro-RO" },
  cs: { name: "Čeština", english: "Czech", locale: "cs-CZ" },
} as const;
export type Lang = keyof typeof LANGS;

const TABLES: Partial<Record<Lang, Record<string, string>>> = { tr: tr_, fr, es, it, pl, nl, pt, ro, cs };

type Param = string | number | L;
/** Text in Deutsch und Englisch. `p` füllt die Platzhalter {0}, {1} …; Texte darin werden mit übersetzt. */
export interface L { de: string; en: string; p?: Param[] }

export const l = (de: string, en: string, ...p: Param[]): L => p.length ? { de, en, p } : { de, en };

export function tr(x: L, lang: Lang): string {
  const s = lang === "de" ? x.de : lang === "en" ? x.en : TABLES[lang]?.[x.en] ?? x.en;
  if (!x.p) return s;
  return s.replace(/\{(\d+)\}/g, (_, i) => {
    const v = x.p![+i];
    return typeof v === "object" ? tr(v, lang) : typeof v === "number" ? v.toLocaleString(LANGS[lang].locale) : v ?? "";
  });
}

/** Fehler mit übersetzbarem Text. `message` bleibt deutsch (Protokoll). */
export class TextError extends Error {
  constructor(public text: L) { super(tr(text, "de")); }
}
export const errorText = (e: unknown, lang: Lang) => e instanceof TextError ? tr(e.text, lang) : (e as Error).message;
