#!/usr/bin/env node
// fetch-eea.mjs — Node 22, no deps.
// Pulls server-side aggregated passenger-car variants from the EEA DISCODATA SQL API
// ("Monitoring of CO2 emissions from passenger cars", Regulation (EU) 2019/631),
// caches every response under raw/cache/, and writes eu_variants.json.
//
// Usage: node fetch-eea.mjs [--min-reg 10] [--no-net]
// Tables are discovered in [CO2Emission].INFORMATION_SCHEMA (generic co2cars + per-year co2cars_YYYY{F|P}vNN).
// Aggregation is GROUP BY server-side per year; if the gateway refuses GROUP BY it falls back to SELECT DISTINCT
// (then registrations are null).
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const RAW = path.join(DIR, 'raw');
const CACHE = process.env.EEA_CACHE_DIR || path.join(RAW, 'cache');
const HOST = process.env.EEA_SQL_URL || 'https://discodata.eea.europa.eu/sql';
const PAGE = 10000;

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const MIN_REG = Number(opt('--min-reg', 10));
const NO_NET = args.includes('--no-net');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sql(query, page = 1, hits = PAGE) {
  const url = `${HOST}?query=${encodeURIComponent(query)}&p=${page}&nrOfHits=${hits}`;
  const key = createHash('sha1').update(url).digest('hex');
  const file = path.join(CACHE, key + '.json');
  if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  if (NO_NET) throw new Error('not cached: ' + query);
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith('{')) {
        const json = JSON.parse(text);
        if (json.errors) throw new Error('HTTP 400 discodata error: ' + JSON.stringify(json.errors).slice(0, 500));
        await writeFile(file, text);
        return json;
      }
      console.error(`HTTP ${res.status} (attempt ${attempt + 1}) ${text.slice(0, 200).replace(/\s+/g, ' ')}`);
      if (res.status >= 400 && res.status < 500) throw new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`);
    } catch (e) {
      if (String(e.message).startsWith('HTTP 4')) throw e;
      console.error('fetch error', e.message);
    }
    await sleep(Math.min(180000, 5000 * 2 ** attempt));
  }
  throw new Error('giving up: ' + query);
}

async function all(query) {
  const out = [];
  for (let p = 1; ; p++) {
    const j = await sql(query, p);
    const rows = j.results ?? [];
    out.push(...rows);
    console.error(`  page ${p}: ${rows.length} rows (total ${out.length})`);
    if (rows.length < PAGE) break;
  }
  return out;
}

// ---- normalisation -------------------------------------------------------
const MAKE_MAP = [
  [/^(VW|VOLKSWAGEN|VOLKSWAGEN,? ?VW|VOLKSWAGEN VW|VOLKSWAGEN AG)$/, 'VOLKSWAGEN'],
  [/^MERCEDES(-| |_)?BENZ$|^MERCEDES$|^MERCEDES-AMG$/, 'MERCEDES-BENZ'],
  [/^(SKODA|ŠKODA|SKODA AUTO)$/, 'SKODA'],
  [/^(CITROEN|CITROËN)$/, 'CITROEN'],
  [/^(BMW|BMW I|BMW AG)$/, 'BMW'],
  [/^(ALFA ROMEO|ALFA-ROMEO|ALFA)$/, 'ALFA ROMEO'],
  [/^(LAND ROVER|LANDROVER|LAND-ROVER)$/, 'LAND ROVER'],
  [/^(ROLLS ROYCE|ROLLS-ROYCE)$/, 'ROLLS-ROYCE'],
  [/^(ASTON MARTIN|ASTON-MARTIN|ASTON MARTIN LAGONDA)$/, 'ASTON MARTIN'],
  [/^(DS|DS AUTOMOBILES)$/, 'DS'],
  [/^(MG|MG ROEWE|MG MOTOR)$/, 'MG'],
  [/^(SSANGYONG|SSANG YONG|KGM|KG MOBILITY)$/, 'SSANGYONG'],
  [/^(CUPRA|SEAT CUPRA)$/, 'CUPRA'],
  [/^(LYNK & CO|LYNK&CO|LYNK AND CO|LYNK & CO\.)$/, 'LYNK & CO'],
  [/^(TESLA|TESLA MOTORS)$/, 'TESLA'],
  [/^VOLKSWAGEN ?(VW)+$/, 'VOLKSWAGEN'],
  [/^.{1,2}KODA$/, 'SKODA'],              // mojibake of ŠKODA (cp1250/cp1252)
  [/^FIAT ?- ?INNOCENTI$/, 'FIAT'],
  [/^LANCIA ?- ?AUTOBIANCHI$/, 'LANCIA'],
  [/^CITRO.{1,2}N$/, 'CITROEN'],          // mojibake of CITROËN
  [/^O?LKSWAGEN( VW)?$/, 'VOLKSWAGEN'],
  [/^(OPEL.*VAUXHALL)$/, 'OPEL'],
  [/^(LANDROVERR?|RANGE ROVER)$/, 'LAND ROVER'],
  [/^SSANGJONG$/, 'SSANGYONG'],
  [/^MAGYAR SUZUKI$/, 'SUZUKI'],
  [/^FORD[- ]CNG[- ]TECHNIK$|^FORD WERKE$/, 'FORD'],
  [/^HYUNDAI MOTOR$/, 'HYUNDAI'],
  [/^DR MOTOR( COMPANY)?$/, 'DR'],
  [/^.?ODA$/, 'SKODA'],
  [/^AUTOMOBILES (PEUGEOT|CITROEN)$/, '$1'],
  [/^AUTOMOBILI LAMBORGHINI$/, 'LAMBORGHINI'],
  [/^(KIA SLOVAKIA|KIA MOTORS)$/, 'KIA'],
  [/^FORD [DW]$/, 'FORD'],
  [/^MERCEDES ?-?AMG$/, 'MERCEDES-BENZ'],
  [/^VOLKSWAGEN ?VW ?VW$/, 'VOLKSWAGEN'],
  [/^CHEVROLE.Η.*$/, 'CHEVROLET'],
  [/^HONDA UK$/, 'HONDA'],
  [/^HYUNDAI ASSAN$/, 'HYUNDAI'],
  [/^JAGUAR CARS$/, 'JAGUAR'],
  [/^REULT$/, 'RENAULT'],
  [/^MC ?LAREN$/, 'MCLAREN'],
];
export function normMake(raw) {
  let s = String(raw ?? '').normalize('NFC').toUpperCase().trim().replace(/\s+/g, ' ');
  if (!/[A-Z0-9]/.test(s)) return '';     // placeholders like "°°" 
  s = s.replace(/[.,;]+$/, '');
  for (const [re, v] of MAKE_MAP) if (re.test(s)) return s.replace(re, v);
  // generic cleanup: "(D)", "(CZ)" origin suffixes, company suffixes, dotted acronyms (A.U.D.I, B.M.W)
  s = s.replace(/\s*\([A-Z]{1,3}\)$/, '').replace(/\s+(AUTOMOBILE )?(GMBH|LIMITED|LIMIT|LTD|AG|S\.?A|SPA|S\.P\.A|INC)$/, '').trim();
  if (/^([A-Z]\.)+[A-Z]?$/.test(s)) s = s.replace(/\./g, '');
  for (const [re, v] of MAKE_MAP) if (re.test(s)) return s.replace(re, v);
  // "VOLKSWAGEN, VW" style lists -> first element
  if (s.includes(',')) s = s.split(',')[0].trim();
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // Š->S, Ë->E
    .replace(/\s*-\s*/g, '-');
}
export function normModel(raw) {
  return String(raw ?? '').toUpperCase().trim().replace(/\s+/g, ' ');
}
export function normFuel(ft, fm) {
  const f = String(ft ?? '').toLowerCase().trim();
  const m = String(fm ?? '').toUpperCase().trim();
  if (!f) return 'other';
  if (f === 'electric') return 'ev';
  if (f === 'petrol phev' || f === 'diesel phev') return 'phev';
  if (f === 'hybrid/petrol/e') return 'petrol'; // EEA's own harmonisation maps this to petrol
  if (f === 'petrol-gas') return 'cng';         // ditto (EEA maps to ng)
  if (f.includes('electric')) return m === 'P' ? 'phev' : 'hybrid'; // petrol/electric, diesel/electric
  if (f.includes('hydrogen')) return 'other';
  if (f.startsWith('petrol') || f === 'e85') return 'petrol';
  if (f.startsWith('diesel')) return 'diesel';
  if (f === 'lpg') return 'lpg';
  if (f === 'ng' || f.includes('biomethane') || f.includes('cng') || f.includes('ng-')) return 'cng';
  return 'other';
}

// ---- main ----------------------------------------------------------------
const DEFAULT_TABLES = ['co2cars', 'co2cars_2022Fv26', 'co2cars_2023Fv28', 'co2cars_2024Fv30', 'co2cars_2025Pv31'];

async function listTables() {
  try {
    const j = await sql(`SELECT TABLE_NAME FROM [CO2Emission].INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA='latest' AND TABLE_NAME LIKE 'co2cars%'`, 1, 500);
    const t = (j.results ?? []).map((r) => r.TABLE_NAME).filter((n) => /^co2cars(_\d{4}[FP]v\d+)?$/i.test(n));
    if (t.length) return t;
  } catch (e) { console.error('table discovery failed:', e.message); }
  return DEFAULT_TABLES;
}

async function columnsOf(table) {
  const j = await sql(`SELECT COLUMN_NAME FROM [CO2Emission].INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA='latest' AND TABLE_NAME='${table}'`, 1, 500);
  let names = (j.results ?? []).map((c) => c.COLUMN_NAME);
  if (!names.length) names = Object.keys((await sql(`SELECT TOP 1 * FROM [CO2Emission].[latest].[${table}]`, 1, 1)).results?.[0] ?? {});
  const pick = (...cands) => {
    for (const c of cands) { const n = names.find((x) => x.toLowerCase() === c.toLowerCase()); if (n) return `[${n}]`; }
    return null;
  };
  return {
    names,
    mk: pick('Mk'), cn: pick('Cn'), ft: pick('Ft'), fm: pick('Fm'),
    ec: pick('ec (cm3)', 'ec'), ep: pick('ep (KW)', 'ep'), t: pick('T'),
    year: pick('year'), r: pick('r'), status: pick('Status'),
  };
}

const num = (c) => `TRY_CAST(ROUND(TRY_CAST(${c} AS float),0) AS int)`;

async function main() {
  await mkdir(CACHE, { recursive: true });
  const tables = await listTables();
  console.error('tables', tables);
  // Work plan: each (table, year, status) slice. Dedicated per-year tables win over the generic one;
  // final (F) wins over provisional (P).
  const slices = [];
  for (const table of tables) {
    const C = await columnsOf(table);
    await writeFile(path.join(RAW, `columns_${table}.json`), JSON.stringify(C.names));
    const yrs = (await sql(`SELECT DISTINCT ${C.year} AS y${C.status ? `, ${C.status} AS st` : ''} FROM [CO2Emission].[latest].[${table}]`, 1, 500)).results;
    for (const y of yrs) if (y.y != null) slices.push({ table, C, year: Number(y.y), st: String(y.st ?? (table.match(/\d{4}([FP])v/)?.[1] ?? '?')).toUpperCase(), dedicated: table !== 'co2cars' });
  }
  const best = new Map();
  const rank = (s) => (s.st === 'F' ? 2 : 0) + (s.dedicated ? 1 : 0) + (Number(s.table.match(/v(\d+)$/i)?.[1] ?? 0) / 1000);
  for (const s of slices) { const b = best.get(s.year); if (!b || rank(s) > rank(b)) best.set(s.year, s); }
  const plan = [...best.values()].sort((a, b) => a.year - b.year);
  await writeFile(path.join(RAW, 'plan.json'), JSON.stringify(plan.map(({ C, ...s }) => s), null, 1));
  console.error('plan', plan.map((s) => `${s.year}:${s.table}:${s.st}`).join(' '));

  const map = new Map();
  let aggRows = 0, mode = 'group-by';
  const perYear = [];
  for (const s of plan) {
    const { C } = s;
    const T = `[CO2Emission].[latest].[${s.table}]`;
    const where = `${C.year} = ${s.year}${C.status ? ` AND UPPER(${C.status}) = '${s.st}'` : ''}`;
    const dims = [C.mk, C.cn, C.ft, C.fm, num(C.ec), num(C.ep), C.t ?? 'NULL'];
    let rows;
    if (mode === 'group-by') {
      try {
        rows = await all(`SELECT ${C.mk} AS Mk, ${C.cn} AS Cn, ${C.ft} AS Ft, ${C.fm ?? 'NULL'} AS Fm, ${num(C.ec)} AS ec, ${num(C.ep)} AS ep, ${C.t ?? 'NULL'} AS T, ` +
          `SUM(TRY_CAST(TRY_CAST(${C.r} AS float) AS bigint)) AS r FROM ${T} WHERE ${where} ` +
          `GROUP BY ${dims.filter((d) => d !== 'NULL').join(', ')}`);
      } catch (e) {
        console.error('GROUP BY refused, switching to DISTINCT mode:', e.message.slice(0, 300));
        mode = 'distinct';
      }
    }
    if (mode === 'distinct') {
      rows = await all(`SELECT DISTINCT ${C.mk} AS Mk, ${C.cn} AS Cn, ${C.ft} AS Ft, ${C.fm ?? 'NULL'} AS Fm, ${num(C.ec)} AS ec, ${num(C.ep)} AS ep, ${C.t ?? 'NULL'} AS T FROM ${T} WHERE ${where}`);
    }
    perYear.push({ year: s.year, table: s.table, status: s.st, rows: rows.length, registrations: rows.reduce((a, x) => a + (Number(x.r) || 0), 0) });
    console.error(`${s.year} ${s.table} ${s.st}: ${rows.length} rows`);
    aggRows += rows.length;
    for (const x of rows) {
      const model = normModel(x.Cn);
      const rec = {
        make: normMake(x.Mk), makeRaw: String(x.Mk ?? '').trim(), model: model || null,
        fuel: normFuel(x.Ft, x.Fm), fuelRaw: x.Ft ?? null, fuelMode: x.Fm ?? null,
        ccm: x.ec == null ? null : Number(x.ec), kw: x.ep == null ? null : Number(x.ep),
        type: x.T ?? null, from: s.year, to: s.year,
        registrations: mode === 'distinct' ? null : (Number(x.r) || 0), src: 'eea',
      };
      if (!rec.make) continue; // empty or placeholder make
      const k = [rec.make, rec.model, rec.fuel, String(rec.fuelRaw).toLowerCase(), rec.fuelMode, rec.ccm, rec.kw, rec.type].join('|');
      const prev = map.get(k);
      if (prev) {
        if (rec.registrations != null) prev.registrations = (prev.registrations ?? 0) + rec.registrations;
        prev.from = Math.min(prev.from, rec.from); prev.to = Math.max(prev.to, rec.to);
        prev._raw[rec.makeRaw] = (prev._raw[rec.makeRaw] ?? 0) + (rec.registrations ?? 1);
      } else { rec._raw = { [rec.makeRaw]: rec.registrations ?? 1 }; map.set(k, rec); }
    }
  }

  const out = [];
  let dropped = 0, droppedReg = 0, noModel = 0;
  for (const rec of map.values()) {
    // makeRaw = the spelling with most registrations; makeRawAll keeps every spelling seen
    const raws = Object.entries(rec._raw).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    rec.makeRaw = raws[0]; if (raws.length > 1) rec.makeRawAll = raws; delete rec._raw;
    if (!rec.model) { noModel++; dropped++; droppedReg += rec.registrations ?? 0; continue; }
    if (rec.registrations != null && rec.registrations < MIN_REG) { dropped++; droppedReg += rec.registrations; continue; }
    out.push(rec);
  }
  out.sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model) || (a.ccm ?? 0) - (b.ccm ?? 0) || (a.kw ?? 0) - (b.kw ?? 0));
  await writeFile(path.join(DIR, 'eu_variants.json'), JSON.stringify(out));
  const stats = {
    mode, plan: perYear, aggregatedRows: aggRows, mergedRows: map.size, kept: out.length,
    dropped, droppedRegistrations: droppedReg, droppedWithoutModel: noModel,
    makes: new Set(out.map((r) => r.make)).size, makesRaw: new Set(out.map((r) => r.makeRaw)).size,
    models: new Set(out.map((r) => r.make + '|' + r.model)).size,
    keptRegistrations: out.reduce((s, r) => s + (r.registrations ?? 0), 0),
    fuel: out.reduce((m, r) => ((m[r.fuel] = (m[r.fuel] || 0) + 1), m), {}),
    generatedAt: new Date().toISOString(),
  };
  await writeFile(path.join(DIR, 'stats.json'), JSON.stringify(stats, null, 1));
  console.log(JSON.stringify(stats, null, 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
