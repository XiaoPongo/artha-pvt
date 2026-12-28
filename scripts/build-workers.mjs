// Bundles the two AI runtimes into separate worker files and copies the ONNX
// runtime next to them. Neither is part of the app shell: a worker file is
// fetched only when the user asks to load a model, and the model itself is
// downloaded only with consent.
import { build } from "esbuild";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const publicDir = join(root, "public");
const workersDir = join(publicDir, "workers");
const ortDir = join(publicDir, "ort");
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

await rm(workersDir, { recursive: true, force: true });
await mkdir(workersDir, { recursive: true });

const targets = [
  ["transformers", "src/lib/ai/runtime/worker/transformers-worker.ts"],
  ["webllm", "src/lib/ai/runtime/worker/webllm-worker.ts"]
];

for (const [name, entry] of targets) {
  const outfile = join(workersDir, `${name}.js`);
  await build({
    absWorkingDir: root,
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    legalComments: "none",
    define: { "process.env.NEXT_PUBLIC_BASE_PATH": JSON.stringify(basePath) },
    banner: { js: '"use strict";' },
    logLevel: "warning"
  });
  const { size } = await stat(outfile);
  console.log(`workers/${name}.js  ${(size / 1024).toFixed(0)} KB`);
}

// Transformers.js loads these by name at runtime from wasmPaths.
await mkdir(ortDir, { recursive: true });
for (const file of ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"]) {
  await copyFile(join(root, "node_modules", "onnxruntime-web", "dist", file), join(ortDir, file));
  const { size } = await stat(join(ortDir, file));
  console.log(`ort/${file}  ${(size / 1048576).toFixed(1)} MB`);
}
