/**
 * App icons for the install prompt and the home screen. Renders the ARTHA mark
 * in a headless browser because that is the only rasteriser available here.
 *
 *   node scripts/generate-icons.mjs
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const ICONS = [
  { file: "icon-192.png", size: 192, pad: 0 },
  { file: "icon-512.png", size: 512, pad: 0 },
  { file: "icon-maskable-512.png", size: 512, pad: 0.22 },
  { file: "apple-touch-icon.png", size: 180, pad: 0 }
];

const page = `
<!doctype html><meta charset=utf-8>
<body style="margin:0;background:#080A09;display:grid;place-items:center;height:100vh">
<svg id="mark" viewBox="0 0 32 32" fill="none" width="70%" height="70%">
  <g stroke="#C0FF35" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 8.4h18" />
    <path d="M21 8.4v15.4" />
    <circle cx="13.2" cy="14.6" r="4.9" />
    <path d="M21 23.8c-3 0-5.2-1.6-5.2-4.2" />
  </g>
</svg>
</body>`;

mkdirSync("public/icons", { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
await tab.setContent(page);
for (const icon of ICONS) {
  await tab.setViewportSize({ width: icon.size, height: icon.size });
  await tab.evaluate((pad) => {
    const mark = document.getElementById("mark");
    mark.style.width = `${Math.round((1 - pad) * 100)}%`;
    mark.style.height = `${Math.round((1 - pad) * 100)}%`;
  }, icon.pad);
  await tab.screenshot({ path: `public/icons/${icon.file}`, clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
  console.log(`icons/${icon.file} ${icon.size}×${icon.size}`);
}
await browser.close();
