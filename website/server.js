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
  ".mjs": "text/javascript; charset=utf-8",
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
  if (filePath !== DIST && !filePath.startsWith(DIST + path.sep)) return null; // block path traversal
  const candidates = [filePath, filePath + ".html"];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

http
  .createServer((req, res) => {
    try {
      const rawUrl = req.url || "/";
      const qIdx = rawUrl.indexOf("?");
      const rawPath = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
      const search = qIdx === -1 ? "" : rawUrl.slice(qIdx);
      const pathname = decodeURIComponent(rawPath);

      if (pathname === "/index.html" || pathname === "/home") {
        res.writeHead(301, { Location: "/" + search });
        res.end();
        return;
      }
      if (pathname === "/how-to-join") {
        res.writeHead(301, { Location: "/join" + search });
        res.end();
        return;
      }
      if (pathname.endsWith(".html")) {
        const target = path.normalize(path.join(DIST, pathname));
        if (target.startsWith(DIST + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) {
          const clean = pathname.slice(0, -5) || "/";
          res.writeHead(301, { Location: clean + search });
          res.end();
          return;
        }
      }
      if (pathname.length > 1 && pathname.endsWith("/")) {
        const noSlash = pathname.replace(/\/+$/, "") || "/";
        const htmlTarget = path.normalize(path.join(DIST, noSlash + ".html"));
        if (htmlTarget.startsWith(DIST + path.sep) && fs.existsSync(htmlTarget) && fs.statSync(htmlTarget).isFile()) {
          res.writeHead(301, { Location: noSlash + search });
          res.end();
          return;
        }
      }

      const file = resolveFile(rawUrl);
      if (!file) {
        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        res.end(fs.readFileSync(path.join(DIST, "index.html")));
        return;
      }
      const ext = path.extname(file).toLowerCase();
      const revalidate = ext === ".html" || ext === ".js" || ext === ".mjs" || ext === ".css";
      res.writeHead(200, {
        "Content-Type": TYPES[ext] || "application/octet-stream",
        "Cache-Control": revalidate ? "no-cache, must-revalidate" : "public, max-age=3600",
      });
      fs.createReadStream(file).pipe(res);
    } catch (err) {
      console.error(err);
      res.writeHead(500);
      res.end("Server error");
    }
  })
  .listen(PORT, "0.0.0.0", () => console.log(`Serving dist/ on port ${PORT}`));
