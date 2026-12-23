/**
 * J2534 in der Windows-App: startet das Hilfsprogramm (helper.c) und reicht Befehle der Reihe nach durch.
 * Fast alle Treiber sind 32 Bit, daher zwei Fassungen: x86 und x64. Jede liest ihre eigene Registrierungssicht.
 */
const { spawn } = require("node:child_process");
const path = require("node:path");

/** Erlaubte Befehle aus der Oberfläche; der DLL-Pfad kommt nur aus der Registrierung. */
const COMMANDS = new Set(["open", "connect", "disconnect", "filter", "nofilter", "clearrx", "write", "read", "fastinit", "slowinit", "vbatt"]);
const CALL_MS = 15000;
/** Öffnen kann dauern, etwa wenn der Treiber das Gerät erst per Bluetooth oder WLAN sucht. */
const OPEN_MS = 40000;

/** Ein laufendes Hilfsprogramm. Antworten kommen in der Reihenfolge der Befehle. */
class Helper {
  constructor([exe, ...args], onExit = () => {}) {
    this.queue = [];
    this.rows = [];
    this.buffer = "";
    this.dead = false;
    this.proc = spawn(exe, args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", t => this.feed(t));
    this.proc.stdin.on("error", () => {}); // Ende wird über "exit" gemeldet
    const gone = () => {
      if (this.dead) return;
      this.dead = true;
      for (const q of this.queue.splice(0)) { clearTimeout(q.timer); q.resolve({ code: -1, text: "helper exited" }); }
      onExit();
    };
    this.proc.on("error", gone);
    this.proc.on("exit", gone);
  }

  feed(t) {
    this.buffer += t;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop();
    for (const line of lines) {
      if (line.startsWith("@dev ")) this.rows.push(line.slice(5).split("\t"));
      else if (/^@(ok|err)\b/.test(line)) {
        const q = this.queue.shift();
        if (!q) continue;
        clearTimeout(q.timer);
        const m = line.match(/^@err (-?\d+) ?(.*)$/);
        q.resolve(m ? { code: Number(m[1]), text: m[2] } : { code: 0, text: line.slice(4) });
      }
    }
  }

  /** Ergebnis { code, text }: code 0 = in Ordnung, sonst J2534-Fehlercode, -1 = Programm beendet oder hängt. */
  call(line, ms = CALL_MS) {
    if (this.dead) return Promise.resolve({ code: -1, text: "helper exited" });
    return new Promise(resolve => {
      const q = { resolve };
      q.timer = setTimeout(() => this.proc.kill(), ms); // hängender Treiber: "exit" beantwortet alle offenen Befehle
      this.queue.push(q);
      this.proc.stdin.write(line + "\n");
    });
  }

  /** Eingabe schließen, damit der Treiber sauber beendet wird; notfalls abbrechen. */
  stop() {
    this.proc.stdin.end();
    const t = setTimeout(() => this.proc.kill(), 3000);
    return new Promise(r => { if (this.dead) { clearTimeout(t); r(); } else this.proc.once("exit", () => { clearTimeout(t); r(); }); });
  }
}

class J2534Bridge {
  /** onGone: Hilfsprogramm unerwartet beendet. */
  constructor(dir, { onGone = () => {}, log = () => {} } = {}) {
    this.dir = dir;
    this.onGone = onGone;
    this.log = log;
    this.devices = [];
  }

  command(arch) { return [path.join(this.dir, `veyra-j2534-${arch}.exe`)]; }

  /** Registrierte Treiber [{ id, name, vendor }]. */
  async list() {
    const found = [];
    for (const arch of ["x86", "x64"]) {
      const h = new Helper(this.command(arch));
      const r = await h.call("list");
      if (r.code) this.log(`J2534-Treiberliste (${arch}) nicht lesbar: ${r.text}`);
      for (const [name, vendor, dll] of h.rows) {
        // Manche Treiber sind in beiden Sichten eingetragen: der erste (32 Bit) genügt.
        if (dll && !found.some(d => d.name === name && d.vendor === vendor)) found.push({ name, vendor, dll, arch });
      }
      await h.stop();
    }
    this.devices = found;
    return found.map((d, id) => ({ id, name: d.name, vendor: d.vendor }));
  }

  /** Treiber laden und Gerät öffnen. */
  async open(id) {
    await this.close();
    const d = this.devices[id];
    if (!d) return { code: 1001, text: "unknown device" };
    this.log(`J2534-Treiber laden: ${d.name} (${d.arch}) ${d.dll}`);
    const h = new Helper(this.command(d.arch), () => { if (this.helper === h) { this.helper = undefined; this.onGone(); } });
    this.helper = h;
    const r = await h.call(`load ${d.dll.replace(/[\r\n]/g, "")}`, OPEN_MS);
    return r.code ? r : h.call("open", OPEN_MS);
  }

  call(cmd, ...args) {
    if (!this.helper) return Promise.resolve({ code: -1, text: "helper exited" });
    if (!COMMANDS.has(cmd) || !args.every(a => /^[0-9A-Za-z-]+$/.test(String(a)))) return Promise.resolve({ code: 1001, text: "invalid command" });
    return this.helper.call([cmd, ...args].join(" "));
  }

  async close() {
    const h = this.helper;
    this.helper = undefined;
    await h?.stop();
  }
}

module.exports = { J2534Bridge };
