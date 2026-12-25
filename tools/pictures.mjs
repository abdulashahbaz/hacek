// Films the real page for the README: docs/demo.gif and docs/social.png.   node tools/pictures.mjs   (needs Chrome and ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome, serve } from "./chrome.mjs";

const docs = fileURLToPath(new URL("../docs/", import.meta.url));
const SCENES = [["vi", "toi khong biet tieng Viet, ban giup toi nhe"], ["cs", "dekuji, uvidime se zitra vecer"], ["tr", "bugun hava cok guzel"]];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = await serve(), browser = await chrome(), folder = mkdtempSync(join(tmpdir(), "hacek-film-"));
try {
  const p = await browser.page({ width: 1000, height: 470, scale: 1 });
  await p.go("http://127.0.0.1:8262/");
  await p.until(`/on your device/.test(document.querySelector("#state")?.textContent)`);
  await p.evaluate(`document.querySelector("#field").dispatchEvent(new Event("pointerdown"))`);
  const have = await p.evaluate(`[...document.querySelectorAll(".langs button")].map((b) => b.dataset.lang)`);
  const scenes = SCENES.filter(([l]) => have.includes(l));
  for (const [l] of scenes) {        // load them all before the film starts
    await p.evaluate(`document.querySelector('.langs [data-lang=${l}]').click()`);
    await p.until(`document.documentElement.dataset.lang === "${l}" && /on your device/.test(document.querySelector("#state").textContent)`);
    await p.evaluate(`document.querySelector("#field").dispatchEvent(new Event("pointerdown"))`);
  }
  const frames = [];
  p.on("Page.screencastFrame", (f) => {
    frames.push({ t: f.metadata.timestamp, data: f.data });
    p.cdp("Page.screencastFrameAck", { sessionId: f.sessionId });
  });
  const clear = `(() => { const f = document.querySelector("#field"); f.dispatchEvent(new Event("pointerdown")); f.value = ""; f.dispatchEvent(new Event("input")); f.focus(); })()`;
  let first = true;
  for (const [l, text] of scenes) {
    await p.evaluate(`document.querySelector('.langs [data-lang=${l}]').click()`);
    await wait(30);
    await p.evaluate(clear);
    if (first) { await p.cdp("Page.startScreencast", { format: "png", everyNthFrame: 1 }); first = false; }
    await wait(350);
    for (const ch of text) { await p.key(ch); await wait(ch === " " ? 95 : 58); }
    await wait(700);
    await p.evaluate(`document.querySelector("#field").blur()`);
    await wait(1500);
  }
  await p.cdp("Page.stopScreencast");
  // every picture with the time it stood on the screen
  let list = "";
  frames.forEach((f, i) => {
    const name = `${String(i).padStart(5, "0")}.png`;
    writeFileSync(join(folder, name), Buffer.from(f.data, "base64"));
    list += `file '${name}'\nduration ${Math.max(0.01, (frames[i + 1]?.t ?? f.t + 1.2) - f.t).toFixed(4)}\n`;
  });
  writeFileSync(join(folder, "list.txt"), `${list}file '${String(frames.length - 1).padStart(5, "0")}.png'\n`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-i", "list.txt", "-vf",
    "fps=20,split[a][b];[a]palettegen=max_colors=48:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", join(docs, "demo.gif")], { cwd: folder });
  console.log(frames.length, "pictures in docs/demo.gif");

  const s = await browser.page({ width: 1280, height: 640 });
  await s.go("http://127.0.0.1:8262/#vi");
  await s.until(`/on your device/.test(document.querySelector("#state")?.textContent)`);
  await s.evaluate(`(() => {
    const f = document.querySelector("#field"); f.dispatchEvent(new Event("pointerdown"));
    const css = document.createElement("style");
    css.textContent = ".code,.langs,.bar{display:none!important} header{padding:34px 0 18px} header .name{font-size:62px} header p{font-size:30px} .write{min-height:0} .sheet{font-size:132px!important;line-height:1.36;padding-top:.02em} .was{font-size:44px;font-weight:420;padding:26px 0 0;opacity:.75} body{height:640px;overflow:hidden;padding:0 64px} .say{display:none}";
    document.head.append(css);
    const was = document.createElement("p"); was.className = "was"; was.textContent = "toi khong biet tieng Viet";
    document.querySelector(".sheet").before(was);
    f.value = "toi khong biet tieng Viet"; f.dispatchEvent(new Event("input"));
  })()`);
  await wait(2500);
  await s.evaluate(`document.querySelector("#field").dispatchEvent(new Event("blur"))`);
  await wait(900);
  writeFileSync(join(docs, "social.png"), await s.picture());
  console.log("docs/social.png");
} finally { await browser.close(); server.close(); rmSync(folder, { recursive: true, force: true }); }
