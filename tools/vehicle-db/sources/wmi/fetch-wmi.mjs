#!/usr/bin/env node
// fetch-wmi.mjs — build a worldwide WMI -> make table from NHTSA vPIC (public domain).
// Usage: node fetch-wmi.mjs [cacheDir=./raw] [outFile=./wmi.json]
// Node 22+, no dependencies. Responses are cached as JSON files in cacheDir,
// so re-runs are offline/fast; delete the cache to refresh.
//
// Strategy (verified 2026-12): GetWMIsForManufacturer/?vehicleType=<T> with no
// manufacturer returns every WMI of that vehicle type. The sum over all 9 types
// equals the union of name-substring queries a..z (13,095 WMIs), so it is complete.
// Make names are not in that listing -> DecodeWMI/<wmi> per relevant WMI.
// Missing countries are filled from GetManufacturerDetails/<id>.

import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://vpic.nhtsa.dot.gov/api/vehicles';
const cacheDir = path.resolve(process.argv[2] ?? './raw');
const outFile = path.resolve(process.argv[3] ?? './wmi.json');
const PARALLEL = 6;

const ALL_TYPES = [
  'Passenger Car', 'Multipurpose Passenger Vehicle (MPV)', 'Truck', 'Incomplete Vehicle',
  'Bus', 'Motorcycle', 'Trailer', 'Low Speed Vehicle (LSV)', 'Off-Road Vehicle',
];
// Workshop-relevant types (cars, MPV/SUV/vans, light+heavy trucks, chassis cabs).
const KEEP = new Set(['Passenger Car', 'Multipurpose Passenger Vehicle (MPV)', 'Truck', 'Incomplete Vehicle']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (s) => s.replace(/[^A-Za-z0-9]+/g, '_');

async function getJSON(url, cacheName) {
  const file = path.join(cacheDir, cacheName);
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch {}
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const data = JSON.parse(text);
      if (!Array.isArray(data.Results)) throw new Error('no Results array');
      await fs.writeFile(file, text);
      return data;
    } catch (e) {
      lastErr = e;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw new Error(`${url}: ${lastErr}`);
}

async function pool(items, fn, n = PARALLEL) {
  const out = new Array(items.length);
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
      if (++done % 200 === 0) console.error(`  ${done}/${items.length}`);
    }
  }));
  return out;
}

const norm = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');

await fs.mkdir(cacheDir, { recursive: true });

// 1. All WMIs, per vehicle type
console.error('listing WMIs by vehicle type');
const listing = new Map(); // wmi -> record
const typeCounts = {};
for (const t of ALL_TYPES) {
  const url = `${BASE}/GetWMIsForManufacturer/?vehicleType=${encodeURIComponent(t)}&format=json`;
  const d = await getJSON(url, `vt_${safe(t)}.json`);
  typeCounts[t] = d.Results.length;
  for (const r of d.Results) {
    const wmi = norm(r.WMI).toUpperCase();
    if (!/^[A-Z0-9]{3}([A-Z0-9]{3})?$/.test(wmi)) continue;
    listing.set(wmi, r);
  }
}
const relevant = [...listing.entries()].filter(([, r]) => KEEP.has(norm(r.VehicleType)));
console.error(`total ${listing.size} WMIs; relevant ${relevant.length}`, typeCounts);

// 2. Country fallback for manufacturers without a country on the WMI record
const needCountry = [...new Set(relevant.filter(([, r]) => !norm(r.Country)).map(([, r]) => r.Id))];
console.error(`manufacturer details for ${needCountry.length} ids`);
const mfrCountry = new Map();
await pool(needCountry, async (id) => {
  const d = await getJSON(`${BASE}/GetManufacturerDetails/${encodeURIComponent(id)}?format=json`, `mfr_${safe(String(id))}.json`);
  const c = norm(d.Results[0]?.Country);
  if (c) mfrCountry.set(id, c);
});

// 3. Make(s) per WMI
console.error(`decoding ${relevant.length} WMIs`);
const out = [];
const decoded = await pool(relevant, async ([wmi]) =>
  getJSON(`${BASE}/DecodeWMI/${encodeURIComponent(wmi)}?format=json`, `dec_${safe(wmi)}.json`));
relevant.forEach(([wmi, r], k) => {
  const rows = decoded[k].Results.length ? decoded[k].Results : [{}];
  const seen = new Set();
  for (const row of rows) {
    // a Make field may hold several comma-separated makes
    const makes = norm(row.Make).split(/\s*,\s*/).filter(Boolean);
    if (!makes.length) makes.push(norm(row.CommonName).toUpperCase() || norm(r.Name));
    for (const make of makes) {
      const m = make.toUpperCase();
      if (seen.has(m)) continue;
      seen.add(m);
      out.push({
        wmi,
        make: m,
        manufacturer: norm(row.ManufacturerName) || norm(r.Name),
        country: norm(r.Country) || mfrCountry.get(r.Id) || null,
        vehicleType: norm(r.VehicleType) || norm(row.VehicleType),
        src: 'nhtsa',
        ref: String(r.Id),
      });
    }
  }
});
out.sort((a, b) => a.wmi.localeCompare(b.wmi) || a.make.localeCompare(b.make));
await fs.writeFile(outFile, JSON.stringify(out, null, 1) + '\n');

// stats
const by = (f) => Object.entries(out.reduce((m, e) => ((m[f(e)] = (m[f(e)] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
const stats = {
  totalWmisAllTypes: listing.size, typeCounts, entries: out.length,
  distinctWmis: new Set(out.map((e) => e.wmi)).size,
  wmi3: new Set(out.filter((e) => e.wmi.length === 3).map((e) => e.wmi)).size,
  wmi6: new Set(out.filter((e) => e.wmi.length === 6).map((e) => e.wmi)).size,
  distinctMakes: new Set(out.map((e) => e.make)).size,
  noCountry: out.filter((e) => !e.country).length,
  byVehicleType: by((e) => e.vehicleType), topCountries: by((e) => e.country ?? '(none)').slice(0, 15),
};
console.log(JSON.stringify(stats, null, 1));
