// The little that is needed to drive an installed Chrome: a file server and a line to the browser.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

export function serve(port = 8262, headers = {}) {
  const server = createServer(async (q, r) => {
    const path = normalize(join(root, decodeURIComponent(new URL(q.url, "http://x").pathname)));
    const file = path.endsWith("\\") || path.endsWith("/") ? join(path, "index.html") : path;
    try {
      if (!file.startsWith(normalize(root))) throw 0;
      const body = await readFile(file);
      r.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", ...headers }).end(body);
    } catch { r.writeHead(404).end("not found"); }
  });
  return new Promise((ok, no) => server.on("error", no).listen(port, "127.0.0.1", () => ok(server)));
}

/** Where the browser is, or undefined. */
export function find() {
  const list = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return list.find((p) => p && existsSync(p));
}

export async function chrome() {
  const program = find();
  if (!program) throw new Error("Chrome was not found. Set CHROME to the path of the program.");
  const profile = mkdtempSync(join(tmpdir(), "hacek-"));
  const child = spawn(program, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars",
    "--force-color-profile=srgb", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((ok, no) => {
    let seen = "";
    child.stderr.on("data", (d) => { seen += d; const m = seen.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    child.on("exit", () => no(new Error("Chrome stopped before it was ready")));
  });
  const socket = new WebSocket(url), open = new Map(), heard = [];
  await new Promise((ok) => (socket.onopen = ok));
  let id = 0;
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const [ok, no] = open.get(m.id); open.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } else heard.forEach((f) => f(m));
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { open.set(++id, [ok, no]); socket.send(JSON.stringify({ id, method, params, sessionId })); });

  async function page({ width, height, scale = 1, phone = false }) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (m, p) => send(m, p, sessionId);
    await cdp("Page.enable"); await cdp("Runtime.enable"); await cdp("Network.enable");
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });          // every page believes it is in front
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: phone });
    heard.push((m) => { if (m.sessionId === sessionId && m.method === "Runtime.exceptionThrown") console.error("page error:", m.params.exceptionDetails.exception?.description); });
    const evaluate = async (expression) => {
      const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      cdp, evaluate,
      go: (u) => cdp("Page.navigate", { url: u }),
      async until(expression, ms = 60000) {
        for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (await evaluate(expression).catch(() => false)) return;
        throw new Error(`waited too long for ${expression}`);
      },
      async key(ch) {
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch, unmodifiedText: ch });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
      },
      async picture(clip) {
        const r = await cdp("Page.captureScreenshot", { format: "png", ...(clip && { clip: { ...clip, scale: 1 } }) });
        return Buffer.from(r.data, "base64");
      },
      on: (method, f) => heard.push((m) => { if (m.sessionId === sessionId && m.method === method) f(m.params); }),
    };
  }
  async function close() {
    await Promise.race([send("Browser.close").catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    await new Promise((r) => setTimeout(r, 500));
    child.kill();
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows lets go of it later */ }
  }
  return { page, close };
}
