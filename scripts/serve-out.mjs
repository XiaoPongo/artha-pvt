// Tiny static file server for the exported build. Zero dependencies.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = join(process.cwd(), "out");
const PORT = Number(process.env.PORT ?? 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json"
};

async function resolveFile(pathname) {
  // Next static export serves /app/home from app/home.html, and nested routes
  // from folder/index.html when the folder has content.
  const candidates = pathname.endsWith("/")
    ? [join(pathname, "index.html")]
    : [pathname, `${pathname}.html`, join(pathname, "index.html"), join(pathname, "__PAGE.html")];
  for (const candidate of candidates) {
    const file = normalize(join(ROOT, candidate));
    if (!file.startsWith(ROOT)) continue;
    try {
      const info = await stat(file);
      if (info.isFile()) return file;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

createServer(async (request, response) => {
  try {
    let path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    if (path.endsWith("/")) path = path.slice(0, -1);
    const file = await resolveFile(path || "/index.html");
    if (!file) {
      response.writeHead(404).end("Not found");
      return;
    }
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
    response.end(body);
  } catch (error) {
    response.writeHead(500).end(String(error));
  }
}).listen(PORT, () => console.log(`serving out/ at http://localhost:${PORT}`));
