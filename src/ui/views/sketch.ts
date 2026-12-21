/**
 * Fahrzeugbezogene Draufsicht-Skizze (Fahrtrichtung rechts, Fahrerseite oben, Linkslenker).
 * Passt sich an Antrieb (Diesel/Benzin/Hybrid/Elektro) und Zylinderzahl an und markiert die Fehlerorte.
 */
import type { Vehicle } from "../../core/types";

type Part = { svg: string; x: number; y: number; label: { de: string; en: string } };

export function cylinders(v?: Partial<Vehicle>) {
  const e = (v?.engine ?? "").toLowerCase();
  const m = e.match(/\bv(6|8|10|12)\b|(\d)\s*-?\s*zyl|(\d)[- ]?cyl/);
  if (m) return +(m[1] ?? m[2] ?? m[3]);
  const l = parseFloat(e.replace(",", "."));
  return !l ? 4 : l < 1.25 ? 3 : l <= 2.6 ? 4 : l <= 4 ? 6 : 8;
}

const r = (x: number, y: number, w: number, h: number, rx = 4) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
const c = (x: number, y: number, rad: number) => `<circle cx="${x}" cy="${y}" r="${rad}"/>`;

function parts(v?: Partial<Vehicle>): Record<string, Part> {
  const fuel = v?.fuel ?? "petrol";
  const P: Record<string, Part> = {};
  const add = (id: string, svg: string, x: number, y: number, de: string, en: string) => (P[id] = { svg, x, y, label: { de, en } });
  if (fuel !== "ev") {
    const n = cylinders(v);
    add("engine", r(445, 95, 62, 112, 10), 476, 151, "Motor", "Engine");
    for (let i = 1; i <= n; i++) {
      const y = 195 - ((i - 1) * 90) / Math.max(1, n - 1);
      add(`cyl${i}`, c(476, y, Math.min(13, 44 / n + 2)), 476, y, `Zylinder ${i}`, `Cylinder ${i}`);
    }
    add("rail", `<path d="M494 100V202" class="line"/>`, 494, 151, fuel === "diesel" ? "Rail/Hochdruck" : "Kraftstoffleiste", "Fuel rail");
    add("gearbox", r(450, 54, 52, 36, 8), 476, 72, "Getriebe", "Gearbox");
    add("timing", r(449, 210, 54, 10, 4), 476, 215, "Steuertrieb", "Timing drive");
    add("alternator", c(522, 192, 10), 522, 192, "Lichtmaschine", "Alternator");
    add("turbo", c(429, 172, 12), 429, 172, "Turbolader", "Turbocharger");
    add("egr", r(418, 112, 18, 18, 4), 427, 121, "AGR-Ventil", "EGR valve");
    add("maf", r(540, 205, 48, 38, 8), 564, 224, "Luftfilter/Luftmasse", "Air filter/MAF");
    add("exhaust", `<path d="M429 184 C410 196 400 196 380 196 H60" class="line"/>`, 230, 196, "Abgasanlage", "Exhaust");
    add("lambda", c(412, 194, 5), 412, 194, "Lambdasonde", "O2 sensor");
    add("cat", r(384, 187, 22, 18, 6), 395, 196, "Katalysator", "Catalyst");
    if (fuel === "diesel") {
      add("dpf", r(330, 186, 46, 20, 8), 353, 196, "Partikelfilter", "DPF");
      add("scr", r(268, 187, 40, 18, 8), 288, 196, "SCR-Kat", "SCR catalyst");
      add("adblue", r(58, 206, 36, 34, 8), 76, 223, "AdBlue-Tank", "AdBlue tank");
    }
    add("fueltank", r(150, 92, 52, 100, 10), 176, 142, "Kraftstofftank", "Fuel tank");
    add("fuelpump", c(176, 142, 7), 176, 142, "Kraftstoffpumpe", "Fuel pump");
    add("cooling", r(593, 80, 8, 140, 3), 597, 150, "Kühler/Thermostat", "Radiator/thermostat");
  }
  if (fuel === "ev" || fuel === "hybrid") {
    add("hv", fuel === "ev" ? r(150, 78, 220, 144, 14) : r(80, 100, 56, 100, 10), fuel === "ev" ? 260 : 108, 150, "Hochvoltbatterie", "HV battery");
    if (fuel === "ev") { add("engine", r(108, 118, 58, 64, 10), 137, 150, "E-Motor", "E-motor"); add("cooling", r(593, 80, 8, 140, 3), 597, 150, "Kühler", "Radiator"); }
  }
  add("battery", r(540, 52, 46, 38, 6), 563, 71, "12-V-Batterie", "12 V battery");
  add("abs", r(414, 216, 28, 24, 6), 428, 228, "ABS/ESP-Einheit", "ABS/ESC unit");
  add("steering", `<path d="M436 58V242" class="line"/>`, 436, 150, "Lenkgetriebe", "Steering rack");
  add("radar", c(610, 150, 7), 610, 150, "Radar vorn", "Front radar");
  add("camera", r(392, 140, 10, 20, 3), 397, 150, "Frontkamera", "Front camera");
  add("cluster", r(368, 84, 12, 30, 3), 374, 99, "Kombiinstrument", "Instrument cluster");
  add("airbag", c(348, 99, 11), 348, 99, "Lenkrad-Airbag", "Driver airbag");
  add("bcm", r(352, 52, 22, 18, 4), 363, 61, "Bordnetzsteuergerät", "Body control module");
  add("climate", r(366, 136, 14, 28, 3), 373, 150, "Klimabedienteil", "Climate control");
  add("gateway", r(338, 168, 20, 18, 4), 348, 177, "Gateway", "Gateway");
  for (const [id, x, y, de, en] of [["wfl", 470, 33, "Raddrehzahl vorn links", "Wheel speed front left"], ["wfr", 470, 267, "Raddrehzahl vorn rechts", "Wheel speed front right"],
    ["wrl", 140, 33, "Raddrehzahl hinten links", "Wheel speed rear left"], ["wrr", 140, 267, "Raddrehzahl hinten rechts", "Wheel speed rear right"]] as const)
    add(id, r(x - 32, y - 10, 64, 20, 6), x, y, de, en);
  return P;
}

export interface SketchMark { zones: string[]; n?: number; severity?: number }

/** SVG-Skizze; `marks` werden orange hervorgehoben und nummeriert. */
export function faultSketch(v: Partial<Vehicle> | undefined, marks: SketchMark[], lang: "de" | "en", title?: string) {
  const P = parts(v);
  const hit = new Map<string, number | undefined>();
  for (const m of marks) for (const z of m.zones) if (P[z] && !hit.has(z)) hit.set(z, m.n);
  const base = Object.entries(P).filter(([id]) => !hit.has(id)).map(([id, p]) => `<g class="pt" data-z="${id}">${p.svg}</g>`).join("");
  const hl = [...hit.keys()].map(id => `<g class="pt hit" data-z="${id}">${P[id].svg}</g>`).join("");
  const pins = [...hit.entries()].map(([id, n]) => {
    const p = P[id];
    return `<g class="pin" transform="translate(${p.x} ${p.y})"><circle class="pulse" r="14"/><circle class="dotc" r="${n ? 10 : 5}"/>${n ? `<text y="4">${n}</text>` : ""}</g>`;
  }).join("");
  const labels = [...hit.keys()].map(id => P[id].label[lang]);
  return {
    labels,
    svg: `<svg class="sketch" viewBox="0 0 640 300" role="img" aria-label="${(title ?? "") + ": " + labels.join(", ")}">
    <defs><filter id="sg" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter></defs>
    <path class="body" d="M78 36H512C566 36 604 72 608 112V188C604 228 566 264 512 264H78C52 264 36 246 36 214V86C36 54 52 36 78 36Z"/>
    <path class="glass" d="M150 60H392C400 60 404 66 404 74V226C404 234 400 240 392 240H150C142 240 138 234 138 226V74C138 66 142 60 150 60Z"/>
    <g class="seat">${r(290, 70, 56, 52, 10)}${r(290, 178, 56, 52, 10)}${r(196, 70, 56, 160, 12)}</g>
    <g class="wheel">${r(438, 22, 64, 22, 7)}${r(438, 256, 64, 22, 7)}${r(108, 22, 64, 22, 7)}${r(108, 256, 64, 22, 7)}</g>
    <text class="dir" x="620" y="20">${lang === "de" ? "Fahrtrichtung →" : "Front →"}</text>
    <text class="dir l" x="44" y="20">${lang === "de" ? "Fahrerseite" : "Driver side"}</text>
    ${base}${hl}${pins}</svg>`,
  };
}
