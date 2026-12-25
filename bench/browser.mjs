// Time per key press in a real Chrome, at full speed and slowed down four times.
//
//   node bench/browser.mjs vi
//
// Measured from the moment the letter arrives until the accents are calculated,
// written into the field and laid out on the page.
import { chrome, serve } from "../tools/chrome.mjs";

const lang = process.argv[2] ?? "vi";
const TEXT = { vi: "hom nay troi dep qua, minh di uong ca phe nhe. toi khong biet tieng Viet nhung toi muon hoc, ban co the giup toi khong? " }[lang]
  ?? "dekuji, uvidime se zitra vecer. prilis zlutoucky kun upel dabelske ody, muzes mi prosim rict, kde je tady nadrazi? ";
const server = await serve(), browser = await chrome();
const sorted = (a) => a.sort((x, y) => x - y);
try {
  for (const slow of [1, 4]) {
    const p = await browser.page({ width: 390, height: 800, scale: 2, phone: true });
    await p.cdp("Emulation.setCPUThrottlingRate", { rate: slow });
    // 10 Mbit/s and 40 ms: an ordinary mobile connection
    await p.cdp("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: 1.25e6, uploadThroughput: 5e5 });
    let bytes = 0;
    p.on("Network.loadingFinished", (e) => (bytes += e.encodedDataLength));
    const t0 = Date.now();
    await p.go(`http://127.0.0.1:8262/#${lang}`);
    await p.until(`/on your device/.test(document.querySelector("#state")?.textContent)`);
    const ready = Date.now() - t0;
    await p.evaluate(`(() => {
      const f = document.querySelector("#field");
      f.dispatchEvent(new Event("pointerdown")); f.value = ""; f.dispatchEvent(new Event("input")); f.focus();
      window.times = []; let t = 0;
      addEventListener("beforeinput", () => { t = performance.now(); }, true);
      addEventListener("input", () => { if (!t) return; document.querySelector(".mirror").getBoundingClientRect(); times.push(performance.now() - t); t = 0; });
    })()`);
    for (const ch of TEXT.repeat(3)) await p.key(ch);
    const t = sorted(await p.evaluate("times"));
    const back = await p.evaluate(`document.querySelector("#field").value.slice(0, 60)`);
    console.log(`${slow === 1 ? "full speed      " : "four times slower"}  ready after ${(ready / 1000).toFixed(1)} s (${(bytes / 1e6).toFixed(2)} MB at 10 Mbit/s)  ` +
      `per key press ${t[t.length >> 1].toFixed(1)} ms in the middle, ${t[Math.floor(t.length * 0.95)].toFixed(1)} ms for the slowest 5%  (${t.length} keys)`);
    if (slow === 1) console.log(`                  ${back}`);
  }
} finally { await browser.close(); server.close(); }
