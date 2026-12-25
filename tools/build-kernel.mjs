// Compiles src/kernel.ts and stores the result as text in src/kernel.js,
// so that the page needs no extra download and no build step.
import asc from "assemblyscript/asc";
import { readFileSync, writeFileSync } from "node:fs";

const { error, stderr, binary } = await run();

async function run() {
  let binary;
  const r = await asc.main(
    ["kernel.ts", "--outFile", "kernel.wasm", "-O3", "--noAssert", "--runtime", "stub", "--enable", "simd", "--importMemory"],
    {
      readFile: (name) => (name === "kernel.ts" ? readFileSync(new URL("../src/kernel.ts", import.meta.url), "utf8") : null),
      writeFile: (name, data) => { if (name.endsWith(".wasm")) binary = data; },
      listFiles: () => [],
    });
  return { ...r, binary };
}
if (error) { console.error(stderr.toString()); process.exit(1); }
writeFileSync(new URL("../src/kernel.js", import.meta.url),
  `// Made from kernel.ts by "npm run build". Do not edit.\nexport default "${Buffer.from(binary).toString("base64")}";\n`);
console.log(`kernel.js: ${binary.length} bytes of WebAssembly`);
