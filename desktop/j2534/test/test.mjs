/**
 * Prüft den J2534-Weg von der Registrierung bis zum Treiber der App mit einem nachgebauten Adapter (fake-driver.c),
 * dazu Bluetooth-Kanalwahl und ELM327-Folgebotschaften.
 * Windows: `build.cmd test`, dann `node test\test.mjs` (als Administrator). Linux: `build-mingw.sh`, dann ebenso, mit Wine.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname, root = join(here, "../../..");
const require = createRequire(import.meta.url);
const { J2534Bridge } = require("../bridge.cjs");
const win = process.platform === "win32";
const bin = join(here, "../bin");

// Quelltext der App bündeln, damit Node ihn laden kann.
const esbuild = createRequire(join(root, "package.json"))("esbuild");
const outfile = join(mkdtempSync(join(tmpdir(), "veyra-")), "app.mjs");
esbuild.buildSync({
  stdin: { contents: 'export * from "./src/hardware/j2534"; export * from "./src/hardware/transport"; export * from "./src/hardware/elm327"; export { scan, readVin, readLive } from "./src/core/diagnostics"; export { errorText } from "./src/core/lang";', resolveDir: root, loader: "ts" },
  bundle: true, format: "esm", outfile, logLevel: "error",
});
globalThis.window = globalThis;
const app = await import(pathToFileURL(outfile).href);

const reg = (...a) => execFileSync(win ? "reg" : "wine", win ? a : ["reg", ...a], { stdio: "ignore" });
const KEY = "HKLM\\SOFTWARE\\PassThruSupport.04.04\\VeyraTest";
const dll = arch => win ? join(bin, `fake-${arch}.dll`) : "Z:" + join(bin, `fake-${arch}.dll`).replaceAll("/", "\\");
function register(arch, name) {
  for (const [k, v] of [["Name", name], ["Vendor", "Prüfstand"], ["FunctionLibrary", dll(arch)]])
    reg("add", KEY, "/v", k, "/t", "REG_SZ", "/d", v, "/f", arch === "x86" ? "/reg:32" : "/reg:64");
}

function bridge() {
  let gone = () => {};
  const b = new J2534Bridge(bin, { onGone: () => gone() });
  if (!win) b.command = arch => ["wine", join(bin, `veyra-j2534-${arch}.exe`)];
  return { list: () => b.list(), open: id => b.open(id), call: (c, ...a) => b.call(c, ...a), close: () => b.close(), onGone: cb => { gone = cb; }, raw: b };
}

async function session(car, name, fn) {
  process.env.FAKE_CAR = car;
  const b = bridge();
  const dev = (await b.list()).find(d => d.name === name);
  assert.ok(dev, `${name} nicht in der Liste`);
  const a = new app.J2534Adapter(b, dev);
  const lost = [];
  a.onLost(r => lost.push(r.de));
  try { await a.connect(); await fn(a, lost, b); } finally { await a.disconnect(); }
}

let failed = 0;
async function test(name, fn) {
  const t = Date.now();
  try { await fn(); console.log(`ok    ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; console.log(`FEHLER ${name}\n${e.stack}`); }
}

register("x86", "Test 32 Bit");
register("x64", "Test 64 Bit");
try {
  const codes = nodes => nodes.map(n => n.dtcs.map(d => d.code));
  for (const [car, name, proto] of [
    ["can11", "Test 32 Bit", "ISO 15765-4 (CAN 11/500)"], ["can11", "Test 64 Bit", "ISO 15765-4 (CAN 11/500)"],
    ["can29", "Test 32 Bit", "ISO 15765-4 (CAN 29/500)"], ["can11-250", "Test 32 Bit", "ISO 15765-4 (CAN 11/250)"],
  ]) await test(`${name}: ${car}`, () => session(car, name, async a => {
    assert.match(a.info.firmware, /Firmware 1\.0 · DLL 2\.0 · API 04\.04/);
    assert.equal(await a.readVoltage(), 14.1);
    assert.equal(await a.findVehicle(), true);
    assert.equal(a.info.protocol, proto);
    assert.equal(a.capabilities.has("uds.read"), car !== "can29");
    assert.equal(await app.readVin(a), "WDD2193231A000001");
    assert.deepEqual(await app.readLive(a, ["rpm"]), { rpm: 800 });
    const nodes = await app.scan(a, { id: "1", make: "", model: "" }, "de", () => {});
    assert.deepEqual(codes(nodes), [["P0301", "P0201", "P0263", "P0420"], []]);
    if (car === "can11") {
      // Mit „Antwort folgt“ und VAG-Adresse, bei der die Antwort-ID nicht +8 ist.
      for (const ecu of [{ tx: 0x7e0, rx: 0x7e8 }, { tx: 0x710, rx: 0x77a }])
        assert.equal(String.fromCharCode(...(await a.udsRequest(ecu, [0x22, 0xf1, 0x87])).slice(3)), "04L906056KP");
      await assert.rejects(a.udsRequest({ tx: 0x7e1, rx: 0x7e9 }, [0x22, 0xf1, 0x87]), /Keine Antwort/);
      assert.equal((await a.obdRequest([0x01, 0x00])).length, 2); // zurück auf OBD-Filter
    }
  }));

  for (const [car, proto] of [["kwp", "ISO 14230-4 KWP (fast)"], ["iso9141", "ISO 9141-2"]])
    await test(`K-Leitung: ${car}`, () => session(car, "Test 32 Bit", async a => {
      assert.equal(await a.findVehicle(), true);
      assert.equal(a.info.protocol, proto);
      assert.deepEqual(await app.readLive(a, ["rpm"]), { rpm: 800 });
      const nodes = await app.scan(a, { id: "1", make: "", model: "" }, "de", () => {});
      assert.deepEqual(codes(nodes), [["P0301", "P0201", "P0263", "P0420"]]);
    }));

  await test("Auto stumm: Adapter bleibt verbunden", () => session("silent", "Test 32 Bit", async (a, lost) => {
    assert.equal(await a.findVehicle(), false);
    assert.equal(await a.readVoltage(), 14.1);
    assert.deepEqual(lost, []);
  }));
  await test("Adapter abgezogen", () => session("unplug", "Test 32 Bit", async (a, lost) => {
    assert.equal(await a.findVehicle(), true);
    await assert.rejects((async () => { for (;;) await a.obdRequest([0x01, 0x0c]); })());
    assert.equal(lost.length, 1);
  }));
  await test("Hilfsprogramm stürzt ab", () => session("can11", "Test 32 Bit", async (a, lost, b) => {
    assert.equal(await a.findVehicle(), true);
    b.raw.helper.proc.kill("SIGKILL");
    await new Promise(r => setTimeout(r, 1000));
    assert.equal(lost.length, 1);
    await assert.rejects(a.obdRequest([0x01, 0x0c]));
  }));
  await test("Falsche Bitbreite wird gemeldet", async () => {
    const b = bridge();
    b.raw.devices = [{ name: "x", vendor: "", dll: dll("x64"), arch: "x86" }];
    const a = new app.J2534Adapter(b, { id: 0, name: "x", vendor: "" });
    await assert.rejects(a.connect(), /nicht laden/);
    await a.disconnect();
  });
  await test("Unerlaubte Befehle werden abgelehnt", async () => {
    const b = bridge();
    b.raw.devices = [{ name: "x", vendor: "", dll: dll("x86"), arch: "x86" }];
    assert.equal((await b.open(0)).code, 0);
    assert.equal((await b.call("load", "C:\\x.dll")).code, 1001);
    assert.equal((await b.call("read", "1\nload x")).code, 1001);
    await b.close();
  });
} finally {
  for (const v of ["/reg:32", "/reg:64"]) reg("delete", KEY, "/f", v);
}

// ---------- ohne J2534 ----------
await test("Bluetooth: Kanalwahl", () => {
  const c = (uuid, notify, write) => ({ uuid, properties: { notify, write, writeWithoutResponse: false } });
  const ids = s => app.serialChannels(s).map(x => [x.rx.uuid, x.tx.uuid]);
  assert.deepEqual(ids([[c("n1", true, true), c("w1", false, true)]]), [["n1", "w1"]]);
  assert.deepEqual(ids([[c("ffe1", true, true)]]), [["ffe1", "ffe1"]]);
  // Meldungen in einem fremden Dienst dürfen nicht mit dem Sendekanal eines anderen gemischt werden.
  assert.deepEqual(ids([[c("batt", true, false)], [c("fff2", false, true), c("fff1", true, false)]]), [["fff1", "fff2"]]);
  assert.deepEqual(ids([[c("n", true, false)], [c("w", false, true)]]), [["n", "w"]]);
  assert.deepEqual(ids([[c("n", true, false)]]), []);
});

/** Nachgebauter ELM327, der erst auf dem zweiten Kanal antwortet und ein Auto mit K-Leitung sieht. */
class FakeElm {
  label = "Test"; variant = 0; cbs = [];
  async open() {} async close() {}
  onData(cb) { this.cbs.push(cb); }
  async nextVariant() { return ++this.variant < 2; }
  async write(t) {
    if (!this.variant) return;
    const cmd = t.trim();
    const r = cmd === "ATZ" ? "ELM327 v1.5" : cmd === "ATDPN" ? "A5"
      : !this.k && /^ATSP/.test(cmd) ? (this.sp = cmd.slice(4), "OK") : /^AT|^STI/.test(cmd) ? "OK"
      : this.sp !== "0" && this.sp !== "5" ? "NO DATA"
      : cmd === "0100" ? "86 F1 10 41 00 18 18 00 00 F0"
      : cmd === "03" ? "87 F1 10 43 03 01 02 01 02 63 00\r87 F1 10 43 04 20 00 00 00 00 00" : "NO DATA";
    setTimeout(() => this.cbs.forEach(f => f(r + "\r\r>")), 1);
  }
}
await test("ELM327: zweiter Kanal, vier Fehler über K-Leitung", async () => {
  const a = new app.Elm327Adapter(new FakeElm(), "elm327-serial");
  await a.connect();
  assert.equal(await a.findVehicle(), true);
  const nodes = await app.scan(a, { id: "1", make: "", model: "" }, "de", () => {});
  assert.deepEqual(nodes.map(n => n.dtcs.map(d => d.code)), [["P0301", "P0201", "P0263", "P0420"]]);
  await a.disconnect();
});

console.log(failed ? `${failed} Tests fehlgeschlagen` : "Alle Tests bestanden");
process.exit(failed ? 1 : 0);
