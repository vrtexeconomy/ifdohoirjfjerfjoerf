// Tiny zero-dependency static server for Render (start command: `node server.js`).
// Serves the built site from ./dist. If ./dist doesn't exist yet (e.g. the build
// command was only `npm install`), it builds the site first.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "dist");
const PORT = process.env.PORT || 3000;

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  console.log("dist/ not found - running `npm run build`...");
  execSync("npm install --include=dev && npm run build", {
    cwd: __dirname,
    stdio: "inherit",
  });
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function resolveFile(urlPath) {
  let pathname = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  if (pathname.endsWith("/")) pathname += "index.html";
  const filePath = path.normalize(path.join(DIST, pathname));
  if (!filePath.startsWith(DIST)) return null; // block path traversal
  const candidates = [filePath, filePath + ".html"];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

http
  .createServer((req, res) => {
    try {
      const file = resolveFile(req.url || "/");
      if (!file) {
        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        res.end(fs.readFileSync(path.join(DIST, "index.html")));
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        "Content-Type": TYPES[ext] || "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
      });
      fs.createReadStream(file).pipe(res);
    } catch (err) {
      console.error(err);
      res.writeHead(500);
      res.end("Server error");
    }
  })
  .listen(PORT, "0.0.0.0", () => console.log(`Serving dist/ on port ${PORT}`));
