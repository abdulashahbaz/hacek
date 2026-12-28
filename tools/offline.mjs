// Does the page open without a connection after a first visit on a slow line? Drives the installed Chrome.   node tools/offline.mjs
import { chrome, serve } from "./chrome.mjs";
const port = 8279; let server = await serve(port); const b = await chrome(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
const text = `document.querySelector("#state")?.textContent`, done = `/on your device/.test(${text})`;
try {
  const p = await b.page({ width: 390, height: 844, phone: true });
  await p.cdp("Network.enable"); await p.cdp("Network.emulateNetworkConditions", { offline: false, latency: 60, downloadThroughput: 500000, uploadThroughput: 200000 });
  await p.go(`http://127.0.0.1:${port}/`); await p.until(done, 30000);
  await p.evaluate(`document.querySelector('.langs [data-lang=cs]').click()`); await p.until(`document.querySelector("#field").lang === "cs" && ${done}`, 30000);
  await p.until(`document.documentElement.dataset.kept === "yes"`, 30000); await nap(1500);
  await p.cdp("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  server.closeAllConnections(); await new Promise((r) => server.close(r)); server = null;
  for (const l of ["vi", "cs"]) { await p.go(`http://127.0.0.1:${port}/?${l}#${l}`); await nap(4000); const ok = await p.evaluate(done); console.log(ok ? "ok  " : "FAIL", l, await p.evaluate(text)); if (!ok) process.exitCode = 1; }
} finally { await b.close(); server?.close(); }
