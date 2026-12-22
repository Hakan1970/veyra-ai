import { logWarn } from "./log";
/**
 * Kennzeichen unkenntlich machen, bevor ein Fahrzeugfoto angezeigt wird.
 * Erkennung: RT-DETRv2-R18, feinjustiert auf Kennzeichen (Apache-2.0,
 * huggingface.co/Topurrra/rtdetr-license-plate-detection-onnx), läuft lokal mit ONNX Runtime Web
 * (WebGPU, sonst WebAssembly). Nichts verlässt das Gerät.
 * Bis ein Foto geprüft ist, zeigt die App es stark weichgezeichnet. Schlägt die Prüfung fehl
 * (offline, kein CORS), bleibt es weichgezeichnet: lieber kein Bild als ein lesbares Kennzeichen.
 */
const ORT_VERSION = "1.31.1";
// Windows-App: Modell liegt bei und läuft nativ. Scheitert das (z. B. fehlende Systembibliothek), Browser-Variante.
let local = !!(window as any).veyraDesktop?.detectPlates;
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const MODEL_URL = (window as any).veyraDesktop ? new URL("/models/plate_rtdetr.onnx", location.href).href
  : "https://huggingface.co/Topurrra/rtdetr-license-plate-detection-onnx/resolve/main/plate_rtdetr.onnx";
const SIZE = 640;

type Box = [number, number, number, number]; // x, y, w, h in Pixeln
let session: Promise<any> | undefined;
const done = new Map<string, string | null>(); // Quelle → Blob-URL (null = nicht prüfbar)
const queue: string[] = [];
let busy = false;
let onReady: () => void = () => {};

async function loadModel(): Promise<ArrayBuffer> {
  try {
    const cache = await caches.open("veyra-models");
    const hit = await cache.match(MODEL_URL);
    if (hit) return hit.arrayBuffer();
    const r = await fetch(MODEL_URL);
    if (!r.ok) throw new Error(String(r.status));
    await cache.put(MODEL_URL, r.clone()).catch(() => {});
    return r.arrayBuffer();
  } catch {
    const r = await fetch(MODEL_URL);
    return r.arrayBuffer();
  }
}

function getSession() {
  return (session ??= (async () => {
    const ort = await import(/* @vite-ignore */ ORT_BASE + "ort.webgpu.min.mjs");
    ort.env.wasm.wasmPaths = ORT_BASE;
    const model = new Uint8Array(await loadModel());
    const eps = (navigator as any).gpu ? ["webgpu", "wasm"] : ["wasm"];
    const s = await ort.InferenceSession.create(model, { executionProviders: eps, graphOptimizationLevel: "all" });
    return { ort, s };
  })().catch(e => { session = undefined; throw e; }));
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Foto per fetch laden (CORS), bei 429/5xx mit Pause erneut versuchen. */
async function loadImage(src: string): Promise<HTMLImageElement> {
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(1500 * 2 ** attempt);
    let r: Response;
    try { r = await fetch(src, { mode: "cors", credentials: "omit" }); }
    catch (e) { last = (e as Error).message; continue; }
    if (r.ok) {
      const url = URL.createObjectURL(await r.blob());
      try {
        const img = new Image();
        img.decoding = "async";
        img.src = url;
        await img.decode();
        return img;
      } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
    last = `HTTP ${r.status}`;
    if (r.status !== 429 && r.status < 500) break;
  }
  throw new Error(`Foto nicht ladbar (${last})`);
}

/** Windows-App: Inferenz im Hauptprozess mit ONNX Runtime (nativ, CPU), ~0,3 s statt mehrerer Sekunden. */
async function runDesktop(f: Float32Array): Promise<{ logits: Float32Array; boxes: Float32Array }> {
  const r = await (window as any).veyraDesktop.detectPlates(f.buffer);
  return { logits: new Float32Array(r.logits), boxes: new Float32Array(r.boxes) };
}

async function runWeb(f: Float32Array) {
  const { ort, s } = await getSession();
  const out = await s.run({ pixel_values: new ort.Tensor("float32", f, [1, 3, SIZE, SIZE]) });
  return { logits: out.logits.data as Float32Array, boxes: out.pred_boxes.data as Float32Array };
}

export async function detectPlates(img: HTMLImageElement): Promise<Box[]> {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const n = SIZE * SIZE, f = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { f[i] = px[i * 4] / 255; f[n + i] = px[i * 4 + 1] / 255; f[2 * n + i] = px[i * 4 + 2] / 255; }
  let res;
  if (local) {
    try { res = await runDesktop(f); }
    catch (e) { local = false; logWarn("Fotos", "Native Kennzeichen-Erkennung nicht verfügbar, nutze Browser-Variante:", e); }
  }
  const { logits, boxes } = res ?? await runWeb(f);
  const scored = Array.from(logits, (l, i) => ({ i, p: 1 / (1 + Math.exp(-l)) })).sort((a, b) => b.p - a.p);
  const top = scored[0]?.p ?? 0;
  // Modellkarte: Scores sind gestaucht (bester Treffer ~0,1–0,15), Rangfolge stimmt. Daher niedrige Schwelle.
  const keep = scored.filter(x => x.p >= 0.05 && x.p >= top * 0.45).slice(0, 4);
  const W = img.naturalWidth, H = img.naturalHeight;
  return keep.map(({ i }) => {
    const [cx, cy, w, h] = boxes.slice(i * 4, i * 4 + 4);
    return [(cx - w / 2) * W, (cy - h / 2) * H, w * W, h * H] as Box;
  });
}

/** Zeichnet das Foto mit verpixelten und abgedunkelten Kennzeichen; liefert eine Blob-URL. */
async function anonymize(src: string): Promise<string | null> {
  try {
    const img = await loadImage(src);
    const boxes = await detectPlates(img);
    const W = img.naturalWidth, H = img.naturalHeight;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    for (const [x, y, w, h] of boxes) {
      const pad = Math.max(w, h) * 0.18;
      const bx = Math.max(0, x - pad), by = Math.max(0, y - pad / 2), bw = Math.min(W - bx, w + pad * 2), bh = Math.min(H - by, h + pad);
      if (bw < 2 || bh < 2) continue;
      const t = document.createElement("canvas");
      t.width = Math.max(2, Math.round(bw / 10)); t.height = Math.max(2, Math.round(bh / 10));
      t.getContext("2d")!.drawImage(c, bx, by, bw, bh, 0, 0, t.width, t.height);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(t, 0, 0, t.width, t.height, bx, by, bw, bh);
      ctx.fillStyle = "rgba(20,21,24,.35)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.restore();
    }
    const blob: Blob = await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("blob"))), "image/jpeg", 0.88));
    return URL.createObjectURL(blob);
  } catch (e) { logWarn("Fotos", "Kennzeichen-Prüfung nicht möglich, Foto bleibt unscharf:", src.split("/").pop(), e); return null; }
}

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const src = queue.shift()!;
    if (done.has(src)) continue;
    done.set(src, await anonymize(src));
    apply(document);
    onReady();
  }
  busy = false;
}

/** Setzt geprüfte Fotos ein und reiht ungeprüfte ein. Nach jedem Rendern aufrufen. */
export function apply(root: ParentNode) {
  root.querySelectorAll<HTMLImageElement>("img[data-anon]").forEach(img => {
    const src = img.dataset.anon!;
    const r = done.get(src);
    if (r) { if (img.src !== r) img.src = r; img.classList.remove("anon-wait"); img.classList.add("anon-ok"); }
    else if (r === null) { img.classList.add("anon-fail"); img.closest(".mimg")?.classList.add("failed"); }
    else if (!queue.includes(src)) { queue.push(src); }
  });
  pump();
}
export const setPlateListener = (f: () => void) => { onReady = f; };
