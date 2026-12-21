/** Kleines, sicheres Template-System: alle eingesetzten Werte werden escaped, außer raw(). */

export class Raw { constructor(public s: string) {} toString() { return this.s; } }
export const raw = (s: string) => new Raw(s);

export const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function val(v: unknown): string {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(val).join("");
  if (v === false || v === null || v === undefined) return "";
  return esc(v);
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Raw {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += val(values[i]) + strings[i + 1];
  return new Raw(out);
}

let locale = "de-DE";
export const setLocale = (lang: string) => { locale = lang === "de" ? "de-DE" : "en-GB"; };

export const fmt = (n: number | undefined, d = 1) =>
  n === undefined || Number.isNaN(n) ? "–" : n.toLocaleString(locale, { maximumFractionDigits: d, minimumFractionDigits: d === 2 ? 2 : 0 });

export const when = (t: number, lang: string) =>
  new Date(t).toLocaleString(lang === "de" ? "de-DE" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
