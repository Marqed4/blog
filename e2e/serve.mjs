// A tiny static server for the tests: serves the build folder and falls back to index.html,
// so a deep link like /Details works the same way it does on the live site.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "build");
const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".wav": "audio/wav", ".mp4": "video/mp4", ".pdf": "application/pdf",
};

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
  const file = async (p) => readFile(join(ROOT, p));
  try {
    const name = path === "/" || path === "\\" ? "index.html" : path;
    const body = await file(name);
    res.writeHead(200, { "Content-Type": TYPES[extname(name)] || "application/octet-stream" });
    res.end(body);
  } catch {
    // Not a file, so it is a page route: let the app handle it
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(await file("index.html"));
  }
}).listen(4173, () => console.log("serving build on http://localhost:4173"));
